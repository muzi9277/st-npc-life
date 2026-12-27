/**
 * NPC Life · 活世界 — 世界书探索索引模块 (Phase 2)
 * 负责：JS 预筛选（排除蓝灯/禁用/自写/meta规则）、按核心名合并拆分条目、
 * 仅对预筛后候选集算哈希、25 条/批异步分批索引、防并发重入锁、跨聊天防串档丢弃、
 * 未见实体反向引流候选挑选与初见交接（metEntities）。
 */

import { callSubApi, parseJsonRobust, recordDiagnostic } from "./api.js";
import { buildEntityMatchKeys, fastHash, normalizeEntityNameKey, stripEjsTemplates, extractLocationAnchors } from "./text.js";
import { isLegacyBifaEntry, isOwnWorldbookEntry } from "./worldbook.js";

const BATCH_SIZE = 25;
const SNIPPET_MAX_CHARS = 150;
const META_RULE_RE =
  /(系统指令|规则说明|格式要求|文风|输出格式|状态栏|思维链|禁令|OOC|Prompt|System|CoT|模板|说明书|前言|导演|变量说明|格式规范)/i;
const SPLIT_TITLE_SEP_RE = /[-—–·・/|:：（(【\[]/;

// Concurrency re-entrancy locks keyed by chatId
const activeIndexLocks = new Set();

function getEntryKeys(entry) {
  const keys = [];
  if (Array.isArray(entry?.key)) keys.push(...entry.key);
  if (Array.isArray(entry?.keys)) keys.push(...entry.keys);
  if (Array.isArray(entry?.strategy?.keys)) keys.push(...entry.strategy.keys);
  return Array.from(new Set(keys.map((k) => String(k || "").trim()).filter((k) => k.length >= 2)));
}

function isEntryConstant(entry) {
  return Boolean(entry?.constant === true || entry?.strategy?.type === "constant");
}

function isEntryDisabled(entry) {
  return Boolean(entry?.enabled === false || entry?.disable === true);
}

function deriveCoreEntityTitle(entry) {
  const rawTitle = String(entry?.name || entry?.comment || "").trim();
  const keys = getEntryKeys(entry);
  if (rawTitle) {
    const head = rawTitle.split(SPLIT_TITLE_SEP_RE)[0]?.trim() || rawTitle;
    if (head.length >= 2 && head.length <= 20) return head;
    return rawTitle.slice(0, 20);
  }
  return keys[0] ? keys[0].slice(0, 20) : "";
}

function matchesKnownNpc(keys, coreTitle, knownNpcKeys) {
  if (!knownNpcKeys || knownNpcKeys.size === 0) return false;
  const titleKey = normalizeEntityNameKey(coreTitle);
  if (titleKey && knownNpcKeys.has(titleKey)) return true;
  if (keys.length > 0 && keys.every((k) => knownNpcKeys.has(normalizeEntityNameKey(k)))) {
    return true;
  }
  return false;
}

/**
 * Pre-filter raw worldbook entries for exploration indexing.
 * Excludes blue-light constant entries, disabled entries, own/legacy plugin entries,
 * meta/rule entries, and entries matching already-tracked NPCs.
 * Merges split entries by normalized core entity name, truncates snippets to 150 chars,
 * and computes a hash STRICTLY over the pre-filtered candidate array.
 */
export function preFilterWorldbookCandidates(rawEntries = [], chatState = null, settings = null) {
  const excludes = Array.isArray(settings?.worldbook?.excludeKeywords)
    ? settings.worldbook.excludeKeywords.map((x) => String(x || "").trim()).filter(Boolean)
    : [];

  const knownNpcKeys = new Set();
  for (const [name, card] of Object.entries(chatState?.npcs || {})) {
    for (const k of buildEntityMatchKeys(name, card?.aliases || [])) {
      if (k) knownNpcKeys.add(k);
    }
  }
  if (Array.isArray(chatState?.playerAliases)) {
    for (const pa of chatState.playerAliases) {
      const pk = normalizeEntityNameKey(pa);
      if (pk) knownNpcKeys.add(pk);
    }
  }

  const mergedByCore = new Map();

  for (const entry of Array.isArray(rawEntries) ? rawEntries : []) {
    if (!entry || typeof entry !== "object") continue;
    if (isEntryDisabled(entry)) continue;
    if (isEntryConstant(entry)) continue;
    if (isOwnWorldbookEntry(entry) || isLegacyBifaEntry(entry)) continue;

    const rawTitle = String(entry.name || entry.comment || "").trim();
    if (excludes.some((kw) => rawTitle.includes(kw))) continue;

    const cleanedContent = stripEjsTemplates(String(entry.content || "")).replace(/\s+/g, " ").trim();
    if (!cleanedContent) continue;

    // Skip meta / prompt / formatting rule entries
    if (META_RULE_RE.test(rawTitle) || META_RULE_RE.test(cleanedContent.slice(0, 60))) continue;

    const keys = getEntryKeys(entry);
    const coreTitle = deriveCoreEntityTitle(entry);
    if (!coreTitle) continue;
    const coreKey = normalizeEntityNameKey(coreTitle);
    if (!coreKey) continue;

    // Deduplicate against already-known NPCs/aliases
    if (matchesKnownNpc(keys, coreTitle, knownNpcKeys)) continue;

    const prev = mergedByCore.get(coreKey);
    if (prev) {
      prev.keys = Array.from(new Set([...prev.keys, ...keys])).slice(0, 10);
      if (!prev.snippet.includes(cleanedContent.slice(0, 24)) && prev.snippet.length < SNIPPET_MAX_CHARS) {
        prev.snippet = `${prev.snippet} / ${cleanedContent}`.slice(0, SNIPPET_MAX_CHARS);
      }
    } else {
      mergedByCore.set(coreKey, {
        coreKey,
        title: coreTitle,
        keys: keys.slice(0, 10),
        snippet: cleanedContent.slice(0, SNIPPET_MAX_CHARS)
      });
    }
  }

  const candidates = Array.from(mergedByCore.values()).sort((a, b) => a.coreKey.localeCompare(b.coreKey));
  const hashPayload = candidates.map((c) => `${c.coreKey}|${c.keys.join(",")}|${c.snippet}`).join("\n");
  const hash = candidates.length ? `wbi_${fastHash(hashPayload)}` : "";
  return { hash, candidates };
}

export function shouldRunWorldbookIndex(chatState, candidateHash, { force = false } = {}) {
  if (!candidateHash) return false;
  if (force) return true;
  return String(chatState?.world?.worldbookIndex?.hash || "") !== String(candidateHash);
}

export function isWorldbookIndexing(chatId = "") {
  if (!chatId) return activeIndexLocks.size > 0;
  return activeIndexLocks.has(String(chatId));
}

function normalizeIndexedEntity(raw, fallbackKeys = []) {
  if (!raw || typeof raw !== "object") return null;
  const name = String(raw.name || raw["名称"] || raw["实体"] || "").trim().slice(0, 24);
  if (!name || name.length < 2) return null;
  const rawKind = String(raw.kind || raw["类型"] || "npc").trim().toLowerCase();
  const kind = rawKind === "location" || rawKind === "地点"
    ? "location"
    : rawKind === "faction" || rawKind === "势力"
      ? "faction"
      : "npc";
  const debutLocation = String(raw.debutLocation || raw["初见地点"] || raw["常驻地点"] || "").trim().slice(0, 28);
  const summary = String(raw.summary || raw["简述"] || "").trim().slice(0, 48);
  const rawHooks = Array.isArray(raw.hooks) ? raw.hooks : Array.isArray(raw["钩子"]) ? raw["钩子"] : [];
  const hooks = Array.from(new Set(rawHooks.map((h) => String(h || "").trim().slice(0, 18)).filter(Boolean))).slice(0, 3);
  const rawKeys = Array.isArray(raw.keys) ? raw.keys : Array.isArray(raw["关键词"]) ? raw["关键词"] : [];
  const keys = Array.from(
    new Set([name, ...rawKeys, ...fallbackKeys].map((k) => String(k || "").trim()).filter((k) => k.length >= 2))
  ).slice(0, 8);
  return {
    name,
    kind,
    debutLocation,
    summary,
    hooks,
    keys,
    met: Boolean(raw.met),
    metFloor: Number.isSafeInteger(Number(raw.metFloor)) ? Number(raw.metFloor) : -1
  };
}

/**
 * Run batched async worldbook exploration indexing (25 candidates/batch).
 * - Uses per-chat concurrency re-entrancy lock.
 * - Tolerates single-batch errors without blocking remaining batches or main update flow.
 * - Verifies chatId + optional isStillCurrent() before calling commitIndex() to avoid cross-chat corruption.
 */
export async function runWorldbookIndexAsync(
  host,
  chatState,
  settings,
  rawEntries = [],
  {
    force = false,
    budget = null,
    signal = null,
    isStillCurrent = null,
    commitIndex = null
  } = {}
) {
  const startChatId = String(host?.chat?.currentChatId?.() || "");
  if (!startChatId) return { ok: false, skipped: true, reason: "no_chat" };
  if (activeIndexLocks.has(startChatId)) {
    return { ok: false, skipped: true, reason: "already_indexing" };
  }

  const { hash, candidates } = preFilterWorldbookCandidates(rawEntries, chatState, settings);
  if (!candidates.length) {
    return { ok: true, skipped: true, reason: "no_candidates", hash: "", total: 0 };
  }
  if (!shouldRunWorldbookIndex(chatState, hash, { force })) {
    return { ok: true, skipped: true, reason: "hash_unchanged", hash };
  }

  activeIndexLocks.add(startChatId);
  const extracted = [];
  let batchesRun = 0;
  let batchesFailed = 0;

  try {
    for (let i = 0; i < candidates.length; i += BATCH_SIZE) {
      if (signal?.aborted) {
        return { ok: false, aborted: true, reason: "aborted" };
      }
      if (String(host?.chat?.currentChatId?.() || "") !== startChatId) {
        return { ok: false, discarded: true, reason: "chat_changed" };
      }
      const batch = candidates.slice(i, i + BATCH_SIZE);
      batchesRun++;
      const lines = batch.map((c, idx) => `${idx + 1}. 【${c.title}】(keys:${c.keys.join("/")}) ${c.snippet}`);
      const messages = [
        {
          role: "system",
          content:
            '你是世界书探索索引器。只输出严格 JSON（禁代码围栏与思考文本）：{"entities":[{"name":"实体名","kind":"npc|location|faction","debutLocation":"可能初见地点","summary":"<=35字简述","hooks":["<=12字可引流线索"],"keys":["别名/关键词"]}]}。仅提取有具体剧情价值的实体，忽略纯背景杂谈。'
        },
        {
          role: "user",
          content: `请索引以下世界书候选条目（共 ${batch.length} 条）：\n${lines.join("\n")}`
        }
      ];

      try {
        const res = await callSubApi(host, settings, messages, {
          kind: "wb-index",
          budget,
          bypassBudget: true,
          signal
        });
        if (res?.aborted) {
          return { ok: false, aborted: true, reason: "aborted" };
        }
        if (!res?.ok) {
          batchesFailed++;
          recordDiagnostic({
            kind: "wb-index",
            status: "error",
            model: settings?.api?.model || "",
            detail: `批次 ${batchesRun} 失败：${res?.error || res?.reason || "请求失败"}`
          });
          continue;
        }
        const parsed = parseJsonRobust(res.text || "");
        if (!parsed.ok || !Array.isArray(parsed.data?.entities)) {
          batchesFailed++;
          recordDiagnostic({
            kind: "wb-index",
            status: "error",
            model: settings?.api?.model || "",
            detail: `批次 ${batchesRun} JSON 解析失败`
          });
          continue;
        }
        for (const item of parsed.data.entities) {
          const norm = normalizeIndexedEntity(item);
          if (norm) extracted.push(norm);
        }
      } catch (err) {
        batchesFailed++;
        recordDiagnostic({
          kind: "wb-index",
          status: "error",
          model: settings?.api?.model || "",
          detail: `批次 ${batchesRun} 异常：${err?.message || err}`
        });
      }
    }

    // Strict cross-chat guard before writing back!
    const currentNow = String(host?.chat?.currentChatId?.() || "");
    if (currentNow !== startChatId || (typeof isStillCurrent === "function" && !isStillCurrent())) {
      return { ok: false, discarded: true, reason: "chat_changed" };
    }

    // Merge with existing met states so previously met entities never revert to unmet
    const prevList = Array.isArray(chatState?.world?.worldbookIndex?.entities)
      ? chatState.world.worldbookIndex.entities
      : [];
    const prevByKey = new Map();
    for (const pe of prevList) {
      if (!pe || !pe.name) continue;
      prevByKey.set(normalizeEntityNameKey(pe.name), pe);
    }
    const mergedMap = new Map();
    for (const ent of extracted) {
      const ek = normalizeEntityNameKey(ent.name);
      if (!ek) continue;
      const prev = prevByKey.get(ek);
      const existing = mergedMap.get(ek);
      if (existing) {
        existing.keys = Array.from(new Set([...existing.keys, ...ent.keys])).slice(0, 8);
        existing.hooks = Array.from(new Set([...existing.hooks, ...ent.hooks])).slice(0, 3);
        if (!existing.debutLocation && ent.debutLocation) existing.debutLocation = ent.debutLocation;
        if (!existing.summary && ent.summary) existing.summary = ent.summary;
      } else {
        mergedMap.set(ek, {
          ...ent,
          met: Boolean(prev?.met || ent.met),
          metFloor: prev?.met ? (Number.isSafeInteger(Number(prev.metFloor)) ? Number(prev.metFloor) : -1) : ent.metFloor
        });
      }
    }
    for (const [pk, pe] of prevByKey.entries()) {
      if (pe?.met && !mergedMap.has(pk)) {
        mergedMap.set(pk, pe);
      }
    }

    const nextIndex = {
      hash,
      entities: Array.from(mergedMap.values()),
      updatedAt: Date.now()
    };
    if (typeof commitIndex === "function") {
      await commitIndex(nextIndex);
    }
    return {
      ok: true,
      hash,
      total: nextIndex.entities.length,
      batchesRun,
      batchesFailed,
      index: nextIndex
    };
  } finally {
    activeIndexLocks.delete(startChatId);
  }
}

/**
 * Select unmet NPC worldbook candidates for backstage director reverse-lead anchoring.
 */
export function selectUnmetWorldbookCandidates(chatState, { playerLocation = "", limit = 3 } = {}) {
  const entities = Array.isArray(chatState?.world?.worldbookIndex?.entities)
    ? chatState.world.worldbookIndex.entities
    : [];
  const unmet = entities.filter((e) => e && e.met !== true && e.kind === "npc" && e.name);
  if (!unmet.length) return [];

  const pAnchors = playerLocation ? extractLocationAnchors(String(playerLocation)) : [];
  const scored = unmet.map((e) => {
    const dLoc = String(e.debutLocation || "").trim();
    const dAnchors = dLoc ? extractLocationAnchors(dLoc) : [];
    const locMatch = dLoc && playerLocation && (playerLocation.includes(dLoc) || dLoc.includes(playerLocation) || dAnchors.some((a) => pAnchors.includes(a)));
    const score = (locMatch ? 5 : 0) + (dLoc ? 2 : 0) + (Array.isArray(e.hooks) && e.hooks.length ? 1 : 0);
    return { e, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.max(1, limit)).map((x) => x.e);
}

/**
 * Mark indexed entities as met when encountered in prose (`metEntities`),
 * and release any `anchoredUnmetTarget` lock on active world trends pointing to them.
 */
export function markWorldbookEntitiesMet(chatState, metNames = [], { floorId = 0 } = {}) {
  const list = Array.isArray(metNames)
    ? metNames.map((n) => String(n || "").trim()).filter(Boolean)
    : [];
  if (!list.length || !chatState?.world) return [];
  const entities = Array.isArray(chatState.world.worldbookIndex?.entities)
    ? chatState.world.worldbookIndex.entities
    : [];
  const safeFloor = Number.isSafeInteger(Number(floorId)) ? Number(floorId) : 0;
  const queryKeys = new Set(list.map((n) => normalizeEntityNameKey(n)).filter(Boolean));
  const newlyMet = [];

  for (const ent of entities) {
    if (!ent || !ent.name) continue;
    const entKeys = buildEntityMatchKeys(ent.name, ent.keys || []);
    let hit = false;
    for (const k of entKeys) {
      if (queryKeys.has(k)) {
        hit = true;
        break;
      }
    }
    if (!hit) continue;
    if (ent.met !== true) {
      ent.met = true;
      ent.metFloor = safeFloor;
      newlyMet.push(ent.name);
    }
    queryKeys.add(normalizeEntityNameKey(ent.name));
  }

  // Release anchoredUnmetTarget on trends anchored to any met entity
  if (Array.isArray(chatState.world.trends)) {
    for (const tr of chatState.world.trends) {
      if (!tr || !tr.anchoredUnmetTarget) continue;
      const targetKey = normalizeEntityNameKey(tr.anchoredUnmetTarget);
      if (targetKey && queryKeys.has(targetKey)) {
        tr.anchoredUnmetTarget = null;
      }
    }
  }
  return newlyMet;
}

export function getWorldbookIndexStats(chatState, { indexing = false } = {}) {
  const idx = chatState?.world?.worldbookIndex && typeof chatState.world.worldbookIndex === "object"
    ? chatState.world.worldbookIndex
    : { hash: "", entities: [], updatedAt: 0 };
  const entities = Array.isArray(idx.entities) ? idx.entities : [];
  const met = entities.filter((e) => e && e.met === true).length;
  const unmet = entities.filter((e) => e && e.met !== true).length;
  const anchoredCount = (chatState?.world?.trends || []).filter((t) => t && t.status === "active" && t.anchoredUnmetTarget).length;
  return {
    total: entities.length,
    unmet,
    met,
    anchoredCount,
    hash: String(idx.hash || ""),
    updatedAt: Number(idx.updatedAt) || 0,
    indexing: Boolean(indexing)
  };
}
