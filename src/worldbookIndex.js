/**
 * NPC Life · 活世界 — 世界书探索索引模块 (Phase 2)
 * 负责：JS 预筛选（排除蓝灯/禁用/自写/meta规则与纯词典杂项）、按核心名合并拆分条目、
 * 仅对静态候选集算哈希（与已出场 NPC/别名彻底脱钩，避免新增角色触发反复重扫）、
 * 分批限额异步索引（默认后台最多 3 批、禁自动重试放大、连续失败/限流熔断与冷却）、
 * 防并发重入锁、跨聊天/手动中止防串档丢弃、未见实体反向引流候选挑选与初见交接（metEntities）。
 */

import { callSubApi, parseJsonRobust, recordDiagnostic, sleepWithAbort } from "./api.js";
import { buildEntityMatchKeys, fastHash, normalizeEntityNameKey, stripEjsTemplates, extractLocationAnchors } from "./text.js";
import { isLegacyBifaEntry, isOwnWorldbookEntry } from "./worldbook.js";

export const WB_INDEX_BATCH_SIZE = 30;
export const WB_INDEX_AUTO_MAX_BATCHES = 3;
export const WB_INDEX_MANUAL_MAX_BATCHES = 12;
const SNIPPET_MAX_CHARS = 150;
const MAX_CONSECUTIVE_FAILURES = 2;
const FAILURE_COOLDOWN_MS = 15 * 60 * 1000;
const INTER_BATCH_DELAY_MS = 350;

const META_RULE_RE =
  /(系统指令|规则说明|格式要求|文风|输出格式|状态栏|思维链|禁令|OOC|Prompt|System|CoT|模板|说明书|前言|导演|变量说明|格式规范|写作指南|使用说明|更新日志|免责声明|词条库|术语表|名器|体位|敏感带|性癖|情色描写|色情描写|R18|NSFW|穿搭风格|服饰风格|性格原型|性格标签|人设标签|萌属性|属性词典|娇喘|语气词)/i;
const NSFW_GLOSSARY_CONTENT_RE =
  /(名器|阴道|肉壁|阴唇|嫩穴|花径|体位|敏感带|抽插|潮吹|高潮描写|交合姿势|秘穴|子宫口|阴茎|龟头)/;
const STYLE_TROPE_TITLE_RE =
  /(少女风|御姐风|病娇风|哥特风|洛丽塔风|纯欲风|甜妹风|辣妹风|清冷风|穿搭|服饰|妆容|发饰|鞋袜|性格模板|属性词条|口癖模板)$/;
const STORY_ENTITY_CUE_RE =
  /(姓名|年龄|性别|身高|职业|身份|隶属|所属|阵营|势力|组织|家族|地点|位于|坐落|建筑|店铺|学院|警视厅|侦探|黑衣|背景|经历|关系|人际)/;
const SPLIT_TITLE_SEP_RE = /[-—–·・/|:：（(【\[]/;

// Concurrency re-entrancy locks keyed by chatId
const activeIndexLocks = new Set();
// Per-chat failure cooldowns keyed by chatId -> { hash, until, reason }
const failureCooldowns = new Map();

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

function isLikelyNonStoryGlossary(rawTitle, cleanedContent) {
  if (META_RULE_RE.test(rawTitle) || META_RULE_RE.test(cleanedContent.slice(0, 80))) {
    return true;
  }
  if (STYLE_TROPE_TITLE_RE.test(rawTitle) && !STORY_ENTITY_CUE_RE.test(cleanedContent.slice(0, 220))) {
    return true;
  }
  const headText = cleanedContent.slice(0, 260);
  if (NSFW_GLOSSARY_CONTENT_RE.test(headText) && !STORY_ENTITY_CUE_RE.test(headText)) {
    return true;
  }
  return false;
}

/**
 * Build normalized key set of already-tracked NPCs (names + aliases) and player aliases.
 * Used ONLY at runtime filtering / met-sync time — NEVER inside static candidate hashing!
 */
export function buildTrackedEntityKeys(chatState = null) {
  const tracked = new Set();
  for (const [name, card] of Object.entries(chatState?.npcs || {})) {
    for (const k of buildEntityMatchKeys(name, card?.aliases || [])) {
      if (k) tracked.add(k);
    }
  }
  if (Array.isArray(chatState?.playerAliases)) {
    for (const pa of chatState.playerAliases) {
      const pk = normalizeEntityNameKey(pa);
      if (pk) tracked.add(pk);
    }
  }
  return tracked;
}

function matchesTrackedKeys(keys, coreTitle, trackedKeys) {
  if (!trackedKeys || trackedKeys.size === 0) return false;
  const titleKey = normalizeEntityNameKey(coreTitle);
  if (titleKey && trackedKeys.has(titleKey)) return true;
  for (const k of Array.isArray(keys) ? keys : []) {
    const nk = normalizeEntityNameKey(k);
    if (nk && trackedKeys.has(nk)) return true;
  }
  return false;
}

function isFatalOrRateLimitFailure(res) {
  const status = Number(res?.status);
  if (status === 401 || status === 403 || status === 404 || status === 429) return true;
  const msg = String(res?.error || res?.reason || "");
  return /(401|403|404|429|rate[\s_-]*limit|too many requests|quota|unauthorized|forbidden|未配置|缺少副 API|已达本轮上限)/i.test(
    msg
  );
}

/**
 * Pre-filter raw worldbook entries for exploration indexing.
 * Excludes blue-light constant entries, disabled entries, own/legacy plugin entries,
 * and meta/rule/non-story glossary entries.
 * Merges split entries by normalized core entity name, truncates snippets to 150 chars,
 * and computes a deterministic hash STRICTLY over the static pre-filtered candidate array
 * (completely decoupled from mutable chatState.npcs & playerAliases so new NPC debuts
 * NEVER invalidate the hash or trigger re-indexing storms).
 */
export function preFilterWorldbookCandidates(rawEntries = [], chatStateOrSettings = null, maybeSettings = null) {
  const settings =
    maybeSettings && typeof maybeSettings === "object"
      ? maybeSettings
      : chatStateOrSettings && typeof chatStateOrSettings === "object" && chatStateOrSettings.worldbook
        ? chatStateOrSettings
        : null;

  const excludes = Array.isArray(settings?.worldbook?.excludeKeywords)
    ? settings.worldbook.excludeKeywords.map((x) => String(x || "").trim()).filter(Boolean)
    : [];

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

    // Skip meta / prompt / formatting rules and non-story anatomy/style glossaries
    if (isLikelyNonStoryGlossary(rawTitle, cleanedContent)) continue;

    const keys = getEntryKeys(entry);
    const coreTitle = deriveCoreEntityTitle(entry);
    if (!coreTitle) continue;
    const coreKey = normalizeEntityNameKey(coreTitle);
    if (!coreKey) continue;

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
  const hash = candidates.length ? `wbi2_${fastHash(hashPayload)}` : "";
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

export function clearWorldbookIndexCooldown(chatId = "") {
  if (!chatId) {
    failureCooldowns.clear();
    return;
  }
  failureCooldowns.delete(String(chatId));
}

export function getWorldbookIndexCooldown(chatId = "") {
  if (!chatId) return null;
  const cd = failureCooldowns.get(String(chatId));
  if (!cd) return null;
  if (Date.now() >= cd.until) {
    failureCooldowns.delete(String(chatId));
    return null;
  }
  return { ...cd };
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
 * Prioritize which candidates to send first when a giant worldbook exceeds the batch cap.
 * NOTE: Never affects `hash` — purely chooses the highest-value slice to scan within budget.
 */
function selectScanSlice(candidates, maxCandidates, trackedKeys) {
  if (candidates.length <= maxCandidates) {
    return { scanList: candidates, truncatedByCap: false };
  }
  const scored = candidates.map((c, idx) => {
    const isTracked = matchesTrackedKeys(c.keys, c.title, trackedKeys);
    const hasStoryCue = STORY_ENTITY_CUE_RE.test(c.snippet);
    const multiKeys = c.keys.length >= 2 ? 1 : 0;
    const score = (isTracked ? -10 : 5) + (hasStoryCue ? 3 : 0) + multiKeys;
    return { c, score, idx };
  });
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return {
    scanList: scored.slice(0, maxCandidates).map((x) => x.c),
    truncatedByCap: true
  };
}

/**
 * Safely merge a newly committed worldbookIndex into a live or in-flight chatState
 * without losing any `met` flags updated concurrently during the background scan.
 */
export function mergeCommittedWorldbookIndex(targetState, nextIndex) {
  const safeNext = nextIndex && typeof nextIndex === "object" ? nextIndex : { hash: "", entities: [], updatedAt: 0 };
  const livePrev = Array.isArray(targetState?.world?.worldbookIndex?.entities)
    ? targetState.world.worldbookIndex.entities
    : [];
  const liveMetByKey = new Map();
  for (const pe of livePrev) {
    if (!pe || !pe.name || pe.met !== true) continue;
    liveMetByKey.set(normalizeEntityNameKey(pe.name), pe);
  }
  const trackedKeys = buildTrackedEntityKeys(targetState);
  const fallbackFloor = Number.isSafeInteger(Number(targetState?.lastProcessedFloor))
    ? Number(targetState.lastProcessedFloor)
    : -1;

  const mergedMap = new Map();
  for (const rawEnt of Array.isArray(safeNext.entities) ? safeNext.entities : []) {
    if (!rawEnt || !rawEnt.name) continue;
    const ek = normalizeEntityNameKey(rawEnt.name);
    if (!ek) continue;
    const liveMet = liveMetByKey.get(ek);
    const isTracked = matchesTrackedKeys(rawEnt.keys || [], rawEnt.name, trackedKeys);
    const met = Boolean(rawEnt.met || liveMet?.met || isTracked);
    const metFloor = liveMet?.met && Number.isSafeInteger(Number(liveMet.metFloor)) && Number(liveMet.metFloor) >= 0
      ? Number(liveMet.metFloor)
      : rawEnt.met && Number.isSafeInteger(Number(rawEnt.metFloor)) && Number(rawEnt.metFloor) >= 0
        ? Number(rawEnt.metFloor)
        : met
          ? fallbackFloor
          : -1;
    mergedMap.set(ek, {
      ...rawEnt,
      met,
      metFloor
    });
  }
  for (const [pk, pe] of liveMetByKey.entries()) {
    if (!mergedMap.has(pk)) {
      mergedMap.set(pk, { ...pe });
    }
  }

  return {
    hash: String(safeNext.hash || ""),
    entities: Array.from(mergedMap.values()),
    updatedAt: Number.isFinite(Number(safeNext.updatedAt)) ? Number(safeNext.updatedAt) : Date.now(),
    partial: Boolean(safeNext.partial),
    totalCandidates: Math.max(0, Number(safeNext.totalCandidates) || 0),
    scannedCandidates: Math.max(0, Number(safeNext.scannedCandidates) || 0)
  };
}

/**
 * Run batched async worldbook exploration indexing (30 candidates/batch).
 * - Static hash decoupled from mutable chatState.npcs & playerAliases.
 * - Hard batch cap (3 batches auto / 12 batches manual) + noRetry to stop API storms.
 * - Immediate circuit breaker on 401/403/404/429 or 2 consecutive failures + 15-min cooldown.
 * - Never wipes existing cached entities when batches fail.
 * - Respects AbortSignal and checks chatId + isStillCurrent() inside every iteration.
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
    maxBatches = null,
    interBatchDelayMs = INTER_BATCH_DELAY_MS,
    isStillCurrent = null,
    onIndexingStateChange = null,
    commitIndex = null
  } = {}
) {
  const startChatId = String(host?.chat?.currentChatId?.() || "");
  if (!startChatId) return { ok: false, skipped: true, reason: "no_chat" };
  if (!force && settings?.worldbook?.autoExploreIndex === false) {
    return { ok: true, skipped: true, reason: "auto_index_disabled" };
  }
  if (!force && Number(settings?.cost?.maxSubApiCallsPerTurn) === 0) {
    return { ok: true, skipped: true, reason: "budget_zero" };
  }
  if (activeIndexLocks.has(startChatId)) {
    return { ok: false, skipped: true, reason: "already_indexing" };
  }

  const { hash, candidates } = preFilterWorldbookCandidates(rawEntries, settings);
  if (!candidates.length) {
    return { ok: true, skipped: true, reason: "no_candidates", hash: "", total: 0 };
  }
  if (!shouldRunWorldbookIndex(chatState, hash, { force })) {
    return { ok: true, skipped: true, reason: "hash_unchanged", hash };
  }

  if (force) {
    failureCooldowns.delete(startChatId);
  } else {
    const cd = getWorldbookIndexCooldown(startChatId);
    if (cd && cd.hash === hash) {
      return { ok: true, skipped: true, reason: "failure_cooldown", hash };
    }
  }

  const batchCap =
    Number.isFinite(Number(maxBatches)) && Number(maxBatches) > 0
      ? Math.round(Number(maxBatches))
      : force
        ? WB_INDEX_MANUAL_MAX_BATCHES
        : WB_INDEX_AUTO_MAX_BATCHES;
  const maxCandidates = Math.max(WB_INDEX_BATCH_SIZE, batchCap * WB_INDEX_BATCH_SIZE);
  const trackedKeys = buildTrackedEntityKeys(chatState);
  const { scanList, truncatedByCap } = selectScanSlice(candidates, maxCandidates, trackedKeys);

  activeIndexLocks.add(startChatId);
  try {
    onIndexingStateChange?.(true);
  } catch {}

  const extracted = [];
  let batchesRun = 0;
  let batchesSucceeded = 0;
  let batchesFailed = 0;
  let consecutiveFailures = 0;
  let circuitBroken = false;
  let circuitReason = "";

  const isContextValid = () =>
    String(host?.chat?.currentChatId?.() || "") === startChatId &&
    (typeof isStillCurrent !== "function" || Boolean(isStillCurrent()));

  try {
    for (let i = 0; i < scanList.length; i += WB_INDEX_BATCH_SIZE) {
      if (signal?.aborted) {
        return { ok: false, aborted: true, reason: "aborted" };
      }
      if (!isContextValid()) {
        return { ok: false, discarded: true, reason: "chat_changed" };
      }
      if (batchesRun > 0 && interBatchDelayMs > 0) {
        try {
          await sleepWithAbort(interBatchDelayMs, signal);
        } catch {
          return { ok: false, aborted: true, reason: "aborted" };
        }
        if (!isContextValid()) {
          return { ok: false, discarded: true, reason: "chat_changed" };
        }
      }

      const batch = scanList.slice(i, i + WB_INDEX_BATCH_SIZE);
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
          noRetry: true,
          noRetry429: true,
          signal
        });
        if (res?.aborted || signal?.aborted) {
          return { ok: false, aborted: true, reason: "aborted" };
        }
        if (!res?.ok) {
          batchesFailed++;
          consecutiveFailures++;
          const errDetail = res?.error || res?.reason || "请求失败";
          recordDiagnostic({
            kind: "wb-index",
            status: "error",
            model: settings?.api?.model || "",
            detail: `批次 ${batchesRun} 失败：${errDetail}`
          });
          if (isFatalOrRateLimitFailure(res) || consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
            circuitBroken = true;
            circuitReason = errDetail;
            recordDiagnostic({
              kind: "wb-index",
              status: "error",
              model: settings?.api?.model || "",
              detail: `世界书索引已熔断停止（${errDetail}），15 分钟内不再自动重扫`
            });
            break;
          }
          continue;
        }
        const parsed = parseJsonRobust(res.text || "");
        if (!parsed.ok || !Array.isArray(parsed.data?.entities)) {
          batchesFailed++;
          consecutiveFailures++;
          recordDiagnostic({
            kind: "wb-index",
            status: "error",
            model: settings?.api?.model || "",
            detail: `批次 ${batchesRun} JSON 解析失败`
          });
          if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
            circuitBroken = true;
            circuitReason = "连续 JSON 解析失败";
            recordDiagnostic({
              kind: "wb-index",
              status: "error",
              model: settings?.api?.model || "",
              detail: "世界书索引连续解析失败已熔断，15 分钟内不再自动重扫"
            });
            break;
          }
          continue;
        }
        consecutiveFailures = 0;
        batchesSucceeded++;
        for (const item of parsed.data.entities) {
          const norm = normalizeIndexedEntity(item);
          if (norm) extracted.push(norm);
        }
      } catch (err) {
        if (err?.isUserAbort || err?.name === "AbortError" || signal?.aborted) {
          return { ok: false, aborted: true, reason: "aborted" };
        }
        batchesFailed++;
        consecutiveFailures++;
        const errMsg = String(err?.message || err || "未知异常");
        recordDiagnostic({
          kind: "wb-index",
          status: "error",
          model: settings?.api?.model || "",
          detail: `批次 ${batchesRun} 异常：${errMsg}`
        });
        if (isFatalOrRateLimitFailure({ error: errMsg }) || consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
          circuitBroken = true;
          circuitReason = errMsg;
          break;
        }
      }
    }

    if (signal?.aborted) {
      return { ok: false, aborted: true, reason: "aborted" };
    }
    if (!isContextValid()) {
      return { ok: false, discarded: true, reason: "chat_changed" };
    }

    // Zero-success guard: NEVER wipe existing valid entities on total failure; enter cooldown instead.
    if (batchesSucceeded === 0 && batchesFailed > 0) {
      failureCooldowns.set(startChatId, {
        hash,
        until: Date.now() + FAILURE_COOLDOWN_MS,
        reason: circuitReason || "索引批次全部失败"
      });
      return {
        ok: false,
        circuitBroken: true,
        batchesRun,
        batchesFailed,
        reason: circuitReason || "世界书索引批次全部失败，已进入冷却保护"
      };
    }

    if (circuitBroken) {
      failureCooldowns.set(startChatId, {
        hash,
        until: Date.now() + FAILURE_COOLDOWN_MS,
        reason: circuitReason || "索引中断熔断"
      });
    } else {
      failureCooldowns.delete(startChatId);
    }

    // Merge with existing entities so met states (and pre-existing entries on partial circuit-break) are never lost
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
      const isTracked = matchesTrackedKeys(ent.keys, ent.name, trackedKeys);
      const existing = mergedMap.get(ek);
      if (existing) {
        existing.keys = Array.from(new Set([...existing.keys, ...ent.keys])).slice(0, 8);
        existing.hooks = Array.from(new Set([...existing.hooks, ...ent.hooks])).slice(0, 3);
        if (!existing.debutLocation && ent.debutLocation) existing.debutLocation = ent.debutLocation;
        if (!existing.summary && ent.summary) existing.summary = ent.summary;
        if (isTracked) existing.met = true;
      } else {
        const isMet = Boolean(prev?.met || ent.met || isTracked);
        mergedMap.set(ek, {
          ...ent,
          met: isMet,
          metFloor: prev?.met
            ? (Number.isSafeInteger(Number(prev.metFloor)) ? Number(prev.metFloor) : -1)
            : ent.metFloor
        });
      }
    }
    for (const [pk, pe] of prevByKey.entries()) {
      if ((pe?.met || circuitBroken) && !mergedMap.has(pk)) {
        mergedMap.set(pk, pe);
      }
    }

    const nextIndex = {
      // Keep prior hash if circuit-broken so manual rebuild still knows it's incomplete,
      // while cooldown protects automatic runs from spamming for 15 minutes.
      hash: circuitBroken ? String(chatState?.world?.worldbookIndex?.hash || "") : hash,
      entities: Array.from(mergedMap.values()),
      updatedAt: Date.now(),
      partial: Boolean(truncatedByCap || circuitBroken),
      totalCandidates: candidates.length,
      scannedCandidates: circuitBroken ? Math.min(scanList.length, batchesSucceeded * WB_INDEX_BATCH_SIZE) : scanList.length
    };
    if (typeof commitIndex === "function") {
      await commitIndex(nextIndex);
    }
    return {
      ok: !circuitBroken,
      circuitBroken,
      reason: circuitBroken ? `部分批次成功，已触发熔断：${circuitReason}` : "",
      hash: nextIndex.hash,
      total: nextIndex.entities.length,
      partial: nextIndex.partial,
      totalCandidates: nextIndex.totalCandidates,
      scannedCandidates: nextIndex.scannedCandidates,
      batchesRun,
      batchesSucceeded,
      batchesFailed,
      index: nextIndex
    };
  } finally {
    activeIndexLocks.delete(startChatId);
    try {
      onIndexingStateChange?.(false);
    } catch {}
  }
}

/**
 * Select unmet NPC worldbook candidates for backstage director reverse-lead anchoring.
 * Dynamically excludes already-tracked NPCs & aliases at 0 API cost.
 */
export function selectUnmetWorldbookCandidates(chatState, { playerLocation = "", limit = 3 } = {}) {
  const entities = Array.isArray(chatState?.world?.worldbookIndex?.entities)
    ? chatState.world.worldbookIndex.entities
    : [];
  const trackedKeys = buildTrackedEntityKeys(chatState);
  const unmet = entities.filter(
    (e) => e && e.met !== true && e.kind === "npc" && e.name && !matchesTrackedKeys(e.keys || [], e.name, trackedKeys)
  );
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
    : { hash: "", entities: [], updatedAt: 0, partial: false, totalCandidates: 0, scannedCandidates: 0 };
  const entities = Array.isArray(idx.entities) ? idx.entities : [];
  const trackedKeys = buildTrackedEntityKeys(chatState);
  let met = 0;
  let unmet = 0;
  for (const e of entities) {
    if (!e || !e.name) continue;
    if (e.met === true || matchesTrackedKeys(e.keys || [], e.name, trackedKeys)) {
      met++;
    } else {
      unmet++;
    }
  }
  const anchoredCount = (chatState?.world?.trends || []).filter((t) => t && t.status === "active" && t.anchoredUnmetTarget).length;
  return {
    total: entities.length,
    unmet,
    met,
    anchoredCount,
    hash: String(idx.hash || ""),
    updatedAt: Number(idx.updatedAt) || 0,
    partial: Boolean(idx.partial),
    totalCandidates: Math.max(0, Number(idx.totalCandidates) || 0),
    scannedCandidates: Math.max(0, Number(idx.scannedCandidates) || 0),
    indexing: Boolean(indexing)
  };
}
