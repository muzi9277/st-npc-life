import {
  GENERIC_TITLES,
  NPC_ACTIVITY_MODES,
  NPC_BOND_KINDS,
  NPC_STANCES,
  PLACEHOLDER_NPC_NAMES,
  createBlankNpcCard
} from "./constants.js";
import { callSubApi, parseJsonRobust, sleepWithAbort } from "./api.js";
import { isDeceased } from "./clocks.js";
import { recordKnows, syncInitialRelationsFromCards, upsertWorldTrend } from "./livingWorld.js";
import { ensureRelProfile, reconcileSubApiStance } from "./relationship.js";
import { normalizeChatState, sanitizeNpcCard } from "./storage.js";
import {
  buildEntityMatchKeys,
  cleanReplyText,
  computeProseIdempotencyHash,
  extractGmMetaFromReply,
  extractNarrativeForPresence,
  fastHash,
  findExistingNpcByNameOrAlias,
  hasIdentityGenderConflict,
  normalizeAliases,
  stripEjsTemplates
} from "./text.js";
import { collectAllRelevantBooks, isLegacyBifaEntry, isOwnWorldbookEntry } from "./worldbook.js";

const DEFAULT_COLD_CHUNK_SIZE = 25;
const DEFAULT_INC_SLICE_SIZE = 20;
const COLD_RECENT_WINDOW = 14;
const REDUCE_RECENT_WINDOW = 12;
const MAX_EXTERNAL_PROMPT_CHARS = 6000;
const MAX_HISTORY_ANCHORS = 8;

const MEMORY_SUMMARY_RE = /总结|摘要|记忆|大事记|剧情回顾|前情|概要|summary|memory|recap/i;
const SYSTEM_OR_LORE_ENTRY_RE =
  /^(?:规则|世界观|设定|地理|势力|术语|系统|格式|指令|状态栏|文风|禁词|写法|背景|年表|时间线|地图|名词|道具|装备|技能|功法|魔法|法术|货币|等级|境界|种族|历史|制度|总结|摘要|记忆|大事记|剧情回顾)/i;

function getEntryKeys(entry) {
  const keys = [];
  if (Array.isArray(entry?.key)) keys.push(...entry.key);
  if (Array.isArray(entry?.keys)) keys.push(...entry.keys);
  if (Array.isArray(entry?.strategy?.keys)) keys.push(...entry.strategy.keys);
  return Array.from(new Set(keys.map((k) => String(k || "").trim()).filter(Boolean)));
}

function isEntryConstant(entry) {
  return Boolean(entry?.constant || entry?.strategy?.type === "constant");
}

function isEntryEnabled(entry) {
  if (!entry || typeof entry !== "object") return false;
  if (entry.enabled === false || entry.disable === true) return false;
  return true;
}

function isExcludedEntry(entry, excludeKeywords = []) {
  if (!isEntryEnabled(entry)) return true;
  if (isOwnWorldbookEntry(entry) || isLegacyBifaEntry(entry)) return true;
  const title = String(entry.name || entry.comment || "").trim();
  for (const kw of excludeKeywords || []) {
    const clean = String(kw || "").trim();
    if (clean && title.includes(clean)) return true;
  }
  return false;
}

function keyMatchesCorpus(corpusLower, rawCorpus, key) {
  const clean = String(key || "").trim();
  if (!clean) return false;
  if (clean.length >= 2) {
    return corpusLower.includes(clean.toLowerCase());
  }
  if (/[\u4e00-\u9fff]/.test(clean)) {
    return rawCorpus.includes(clean);
  }
  if (/^[A-Za-z0-9]$/.test(clean)) {
    return new RegExp(`\\b${clean}\\b`, "i").test(rawCorpus);
  }
  return false;
}

function isNoiseName(name, playerName = "", playerAliases = []) {
  const clean = String(name || "").trim();
  if (!clean) return true;
  if (PLACEHOLDER_NPC_NAMES.has(clean) || GENERIC_TITLES.has(clean)) return true;
  if (/^(你|我|主角|玩家|旁白|系统|GM|旁人|路人[甲乙丙丁\d]*|无|暂无)$/i.test(clean)) return true;
  if (playerName && clean === String(playerName).trim()) return true;
  for (const pa of playerAliases || []) {
    const pClean = String(pa || "").trim();
    if (pClean && clean === pClean) return true;
  }
  return false;
}

function isNonCanonMessage(msg) {
  if (!msg || msg.is_hidden) return true;
  const text = String(msg.message ?? msg.mes ?? "");
  if (!text.trim()) return true;
  return Boolean(extractGmMetaFromReply(text).isNonCanonSideFloor);
}

function formatMessageForCatchUp(msg, charCap = 0) {
  const roleLabel = msg.role === "user" ? "玩家" : (msg.name ? `${msg.name}` : "正文");
  const cleaned = cleanReplyText(msg.message || "", charCap);
  const body = extractNarrativeForPresence(cleaned) || cleaned;
  return body ? `[#${msg.message_id} ${roleLabel}]\n${body}` : "";
}

function computeFloorFingerprint(msg) {
  if (!msg) return { targetFloor: -1, targetSwipe: -1, targetHash: "" };
  const targetFloor = Number.isSafeInteger(Number(msg.message_id)) ? Number(msg.message_id) : -1;
  const targetSwipe = Number.isSafeInteger(Number(msg.swipe_id)) ? Number(msg.swipe_id) : 0;
  return {
    targetFloor,
    targetSwipe,
    targetHash: computeProseIdempotencyHash(msg.message || "")
  };
}

function isLikelyDormantCharacterEntry(entry) {
  const name = String(entry?.name || "").trim();
  const content = String(entry?.content || "").trim();
  if (!name || !content) return false;
  if (MEMORY_SUMMARY_RE.test(name)) return false;
  if (SYSTEM_OR_LORE_ENTRY_RE.test(name)) return false;
  if (/[|｜]/.test(name) && /规则|设定|世界观|系统/.test(name)) return false;
  if (name.length > 24) return false;
  const charHint = /(性格|外貌|年龄|性别|身份|职业|出身|关系|喜好|厌恶|习惯|口吻|说话|角色|人物|背景|姓名|名字)/.test(content);
  const shortCleanTitle = name.length <= 12 && !/(设定|规则|世界|地理|系统|列表|总览|指南|说明)/.test(name);
  return charHint || shortCleanTitle;
}

function deriveDormantDisplayName(entry) {
  const rawName = String(entry?.name || "").trim();
  const firstKey = (entry?.keys || []).find((k) => {
    const clean = String(k || "").trim();
    return clean.length >= 2 && clean.length <= 12 && !SYSTEM_OR_LORE_ENTRY_RE.test(clean);
  });
  if (firstKey && rawName && /[-·—/|:：]/.test(rawName) && rawName.includes(firstKey)) {
    return firstKey;
  }
  const stripped = rawName
    .replace(/^[【\[（(]([^】\]）)]+)[】\]）)].*$/, "$1")
    .replace(/\s*(?:[-·—/|:：].*|角色设定|人物设定|人设|档案|简介|卡)$/i, "")
    .trim();
  if (firstKey && (!stripped || stripped.length > 10)) return firstKey;
  return stripped || firstKey || rawName.slice(0, 12);
}

function makeShortSummary(text, maxLen = 72) {
  const oneLine = String(text || "").replace(/\s+/g, " ").trim();
  return oneLine.length > maxLen ? `${oneLine.slice(0, maxLen)}…` : oneLine;
}

/**
 * Compute unified Catch-Up & Cold-Start button status from current chatState and chat messages.
 * Priority avoids false incremental triggers on single-turn user+assistant exchanges:
 *   synced | cold_start | manual | incremental
 */
export function computeCatchUpStatus(chatState, messages = []) {
  const list = Array.isArray(messages) ? messages : [];
  const chatLength = list.length;
  const npcCount = Object.keys(chatState?.npcs || {}).length;
  const rawProcessed = Number(chatState?.lastProcessedFloor);
  const lastProcessedFloor = Number.isSafeInteger(rawProcessed) && rawProcessed >= -1 ? rawProcessed : -1;

  const assistantMsgs = list.filter(
    (m) => m && m.role === "assistant" && !m.is_hidden && String(m.message ?? m.mes ?? "").trim()
  );
  if (!assistantMsgs.length) {
    return {
      mode: "synced",
      behindCount: 0,
      chatLength,
      npcCount,
      latestAssistantFloor: -1,
      lastProcessedFloor
    };
  }

  const latestAssistant = assistantMsgs[assistantMsgs.length - 1];
  const latestAssistantFloor = Number.isSafeInteger(Number(latestAssistant.message_id))
    ? Number(latestAssistant.message_id)
    : -1;
  const behindAssistantFloors = assistantMsgs.filter((m) => Number(m.message_id) > lastProcessedFloor).length;

  let mode = "synced";
  let behindCount = 0;

  if (npcCount === 0 && chatLength >= 4 && lastProcessedFloor < latestAssistantFloor) {
    mode = "cold_start";
    behindCount = behindAssistantFloors;
  } else if (behindAssistantFloors <= 0) {
    mode = "synced";
    behindCount = 0;
  } else if (behindAssistantFloors >= 2) {
    mode = "incremental";
    behindCount = behindAssistantFloors;
  } else {
    mode = "manual";
    behindCount = 1;
  }

  return {
    mode,
    behindCount,
    chatLength,
    npcCount,
    latestAssistantFloor,
    lastProcessedFloor
  };
}

/**
 * Pure local JS Truth Probe (0 tokens):
 * Collides all enabled worldbook keys against full cleaned chat[] text.
 * - Hit -> verifiedEntries (safe to send to sub-API)
 * - Zero hit -> dormantEntries (physically quarantined away from extraction prompt)
 * Also collects non-empty external extension_prompts (excluding st-npc-life's own slots).
 */
export async function runLocalTruthProbe(host, settings, messages = []) {
  const safeMsgs = Array.isArray(messages) ? messages : [];
  const corpusParts = [];
  for (const m of safeMsgs) {
    if (isNonCanonMessage(m)) continue;
    const cleaned = cleanReplyText(m.message || "", 0);
    const body = extractNarrativeForPresence(cleaned) || cleaned;
    if (body) corpusParts.push(body);
  }
  const rawCorpus = corpusParts.join("\n");
  const corpusLower = rawCorpus.toLowerCase();

  const verifiedEntries = [];
  const dormantEntries = [];
  const excludes = settings?.worldbook?.excludeKeywords || [];

  if (host?.worldbook?.isAvailable?.()) {
    const books = await collectAllRelevantBooks(host);
    for (const bookName of books) {
      const entries = await host.worldbook.getEntries(bookName);
      for (const entry of entries || []) {
        if (isExcludedEntry(entry, excludes)) continue;
        const content = stripEjsTemplates(entry.content || "").trim();
        if (!content) continue;
        const keys = getEntryKeys(entry);
        const constant = isEntryConstant(entry);
        const title = String(entry.name || entry.comment || "").trim();
        const item = {
          bookName,
          name: title,
          keys,
          content,
          constant
        };

        if (keys.length > 0) {
          const hit = keys.some((k) => keyMatchesCorpus(corpusLower, rawCorpus, k));
          if (hit) {
            verifiedEntries.push(item);
          } else if (constant && MEMORY_SUMMARY_RE.test(`${title}\n${content.slice(0, 120)}`)) {
            verifiedEntries.push(item);
          } else {
            dormantEntries.push(item);
          }
        } else if (constant) {
          verifiedEntries.push(item);
        } else {
          dormantEntries.push(item);
        }
      }
    }
  }

  const rawExt = host?.prompt?.getExternalExtensionPrompts?.() || [];
  const externalPrompts = [];
  for (const p of rawExt) {
    const id = String(p?.id || "").trim();
    const value = stripEjsTemplates(p?.value || "").trim();
    if (!id || !value) continue;
    if (/^npc_?life/i.test(id)) continue;
    externalPrompts.push({ id, value });
  }

  const dormantCandidates = [];
  const seenDormant = new Set();
  for (let i = 0; i < dormantEntries.length; i++) {
    const e = dormantEntries[i];
    if (!isLikelyDormantCharacterEntry(e)) continue;
    const displayName = deriveDormantDisplayName(e);
    if (!displayName || isNoiseName(displayName)) continue;
    const sig = displayName.toLowerCase();
    if (seenDormant.has(sig)) continue;
    seenDormant.add(sig);
    const aliases = normalizeAliases(
      (e.keys || []).filter((k) => k !== displayName && k.length >= 2 && k.length <= 16),
      displayName
    );
    dormantCandidates.push({
      id: `dorm_${fastHash(`${e.bookName}|${e.name}|${displayName}|${i}`)}`,
      name: displayName,
      aliases,
      summary: makeShortSummary(e.content, 68),
      bookName: e.bookName,
      contentPreview: e.content.slice(0, 160)
    });
  }

  return {
    verifiedEntries,
    dormantEntries,
    dormantCandidates,
    externalPrompts,
    hasExternalMemory: verifiedEntries.length > 0 || externalPrompts.length > 0
  };
}

function buildColdStartSystemPrompt() {
  return `你是「NPC Life · 活世界」存档冷启动初始化引擎。
任务：只依据提供的【已验证记忆/设定】【外部提示词总结】与【剧情正文】，整理当前时刻已经实际登场过的具名 NPC 与历史事件锚点。
铁律：
1. 只输出严格 JSON（首字符 {，末字符 }；禁 <think>/代码围栏/JSON 外文本）。
2. 严禁给主角及其化名建档，严禁把纯路人甲/背景杂兵写入。
3. 严禁编造未在所给材料里出现过的角色、秘密或未来剧情。
4. isPresent 严格以【最新几楼正文】结尾为准：此刻确实同场者填 true，其余已登场但不在场者填 false。
5. historyAnchors 提取 3~8 条关键已发生历史事件，只标真实涉事角色。
6. 命名规范：角色有中文译名时主名统一用中文，外文名/罗马音一律收入 aliases，严禁同一角色重复建档；情绪波动写进 status，严禁在 anchor 后追加临时括号备注。

输出 JSON 结构：
{
  "storyTime": "YYYY-MM-DD HH:mm（材料无明确时间则留空）",
  "playerLocation": "最新正文结尾主角所在地点",
  "playerAliases": ["主角化名，无则空数组"],
  "sceneSnapshot": "一句话概括当前现场气氛与处境",
  "historyAnchors": [
    { "title": "短标题", "location": "地点", "summary": "已发生事实简述", "involvedNpcs": ["涉事角色名"] }
  ],
  "characters": [
    {
      "name": "正式名",
      "aliases": ["昵称"],
      "summary": "一句简述其身份与性格",
      "anchor": "用一句简短自然的中文概括其性格底色、常去地与行为底线，严禁用 + 号拼接关键词",
      "activityMode": "坐镇幕后|一线奔走|受制/边缘",
      "stance": "亲密|友善|中立|戒备|敌对",
      "bondKind": "暧昧恋人|挚友同袍|师长亲人|随从部下|合作同路（无明确则留空）",
      "isPresent": true,
      "location": "当前或最后出现位置",
      "doing": "当前正在做的事",
      "status": "神态情绪"
    }
  ]
}`;
}

function buildMapSystemPrompt() {
  return `你是长存档分片速读引擎。只从本片正文中提取实际登场/被明确提及参与事件的具名角色与关键事件流水账。
铁律：只输出严格 JSON（首字符 {，末字符 }；禁 <think>/代码围栏/JSON 外文本）。严禁脑补，严禁把主角/路人写入。

输出 JSON 结构：
{
  "storyTime": "本片最新明确时间，无则留空",
  "characters": [{ "name": "正式名", "aliases": ["昵称"], "note": "本片中的身份/关系/去向简述" }],
  "events": ["关键事件短句（<=36字）"]
}`;
}

function buildIncrementalSystemPrompt() {
  return `你是「NPC Life · 活世界」增量追平引擎。
任务：只依据【现有 NPC 基准】与【漏更区间正文】，按时间顺序汇总本区间内的新进展。
铁律：
1. 只输出严格 JSON（首字符 {，末字符 }；禁 <think>/代码围栏/JSON 外文本）。
2. 严禁给主角及其化名建档，严禁把纯路人甲写入。
3. 严禁覆写已有角色未发生变化的属性，只返回本区间确实发生变化的角色与字段。
4. 在场NPC 严格以本区间最后一楼正文结尾为准，无人填 []。
5. 命名规范：角色有中文译名时主名统一用中文，外文名/罗马音一律收入 aliases；已有角色必须复用原主名，严禁重复建档。
6. 隐私隔离：主角与 NPC 独处卧房/私密亲热/不外泄的隐秘动向请不要写入公开 newEvents；确需记录时必须将 visibility 标为 "暗流"。

输出 JSON 结构：
{
  "storyTime": "本区间最新明确时间（无变化可留空）",
  "playerLocation": "本区间结尾主角位置（无变化可留空）",
  "在场NPC": ["仅实际同场正式名"],
  "updatedCharacters": [
    {
      "name": "已有角色正式名",
      "location": "变化时填",
      "doing": "变化时填",
      "status": "变化时填",
      "goal": "变化时填",
      "stance": "亲密|友善|中立|戒备|敌对（明确变化时填，否则留空）",
      "bondKind": "明确变化时填，否则留空",
      "recentEvent": "YYYY-MM-DD 新经历简述（无重大新事留空）"
    }
  ],
  "newCharacters": [
    {
      "name": "新出场正式名",
      "aliases": ["昵称"],
      "anchor": "用一句简短自然的中文概括其性格底色、常去地与行为底线，严禁用 + 号拼接关键词",
      "activityMode": "坐镇幕后|一线奔走|受制/边缘",
      "stance": "亲密|友善|中立|戒备|敌对",
      "bondKind": "",
      "location": "",
      "doing": "",
      "status": ""
    }
  ],
  "newEvents": [
    { "title": "短标题", "location": "地点", "summary": "事件简述", "visibility": "公开|传闻|暗流", "involvedNpcs": ["涉事角色名"] }
  ]
}`;
}

function packVerifiedWorldbookText(verifiedEntries, charCap = 6000) {
  const cap = Math.max(1200, Math.min(20000, Number(charCap) || 6000));
  const out = [];
  let used = 0;
  for (const e of verifiedEntries || []) {
    const block = e.name ? `【${e.name}】\n${e.content}` : e.content;
    if (!block) continue;
    if (used + block.length > cap) {
      const remain = cap - used;
      if (remain > 200) out.push(block.slice(0, remain) + "…");
      break;
    }
    out.push(block);
    used += block.length + 2;
  }
  return out.join("\n\n");
}

function packExternalPromptsText(externalPrompts, charCap = MAX_EXTERNAL_PROMPT_CHARS) {
  const out = [];
  let used = 0;
  for (const p of externalPrompts || []) {
    const block = `【外部提示词槽位：${p.id}】\n${p.value}`;
    if (used + block.length > charCap) {
      const remain = charCap - used;
      if (remain > 200) out.push(block.slice(0, remain) + "…");
      break;
    }
    out.push(block);
    used += block.length + 2;
  }
  return out.join("\n\n");
}

function normalizeExtractedCharacters(rawChars, { playerName = "", playerAliases = [], reportedInScene = [] } = {}) {
  const out = [];
  const hasCjk = (s) => /[\u4e00-\u9fff]/.test(String(s || ""));
  const inSceneSet = new Set((reportedInScene || []).map((x) => String(x || "").trim()).filter(Boolean));
  for (const item of Array.isArray(rawChars) ? rawChars : []) {
    if (!item || typeof item !== "object") continue;
    const name = String(item.name || item["姓名"] || item["角色"] || "").trim();
    if (isNoiseName(name, playerName, playerAliases)) continue;
    const aliases = normalizeAliases(item.aliases || item["别名"] || [], name);
    const stance = NPC_STANCES.includes(String(item.stance || item["对主角立场"] || "").trim())
      ? String(item.stance || item["对主角立场"]).trim()
      : "中立";
    const bondKind = NPC_BOND_KINDS.includes(String(item.bondKind || item["关系性质"] || "").trim())
      ? String(item.bondKind || item["关系性质"]).trim()
      : "";
    const activityMode = NPC_ACTIVITY_MODES.includes(String(item.activityMode || item["活动模式"] || "").trim())
      ? String(item.activityMode || item["活动模式"]).trim()
      : "一线奔走";
    const explicitPresent =
      item.isPresent !== undefined
        ? Boolean(item.isPresent)
        : item["在场"] !== undefined
          ? Boolean(item["在场"])
          : inSceneSet.has(name);
    const rec = {
      name,
      aliases,
      summary: makeShortSummary(item.summary || item["简述"] || item.anchor || item["身份锚点"] || "", 72),
      anchor: String(item.anchor || item["身份锚点"] || item.summary || "").trim().slice(0, 120),
      activityMode,
      stance,
      bondKind,
      isPresent: explicitPresent,
      location: String(item.location || item["位置"] || "").trim().slice(0, 60),
      doing: String(item.doing || item["当前在做"] || "").trim().slice(0, 80),
      status: String(item.status || item["当前状态"] || "").trim().slice(0, 60)
    };
    const recKeys = buildEntityMatchKeys(rec.name, rec.aliases);
    const existing = out.find((prev) => {
      const prevKeys = buildEntityMatchKeys(prev.name, prev.aliases);
      let collided = false;
      for (const rk of recKeys) {
        if (prevKeys.has(rk)) {
          collided = true;
          break;
        }
      }
      if (!collided) return false;
      return !hasIdentityGenderConflict(prev.anchor || prev.summary, rec.anchor || rec.summary);
    });
    if (existing) {
      const oldName = existing.name;
      const preferIncomingName = !hasCjk(oldName) && hasCjk(rec.name);
      if (preferIncomingName) {
        existing.name = rec.name;
        existing.aliases = normalizeAliases([...existing.aliases, oldName, ...rec.aliases], rec.name);
      } else {
        existing.aliases = normalizeAliases(
          [...existing.aliases, ...(rec.name !== oldName ? [rec.name] : []), ...rec.aliases],
          oldName
        );
      }
      existing.isPresent = existing.isPresent || rec.isPresent;
      if (!existing.summary && rec.summary) existing.summary = rec.summary;
      if (!existing.anchor && rec.anchor) existing.anchor = rec.anchor;
      if (!existing.location && rec.location) existing.location = rec.location;
      if (!existing.doing && rec.doing) existing.doing = rec.doing;
      if (!existing.status && rec.status) existing.status = rec.status;
    } else {
      out.push(rec);
    }
  }
  return out;
}

function normalizeHistoryAnchors(rawAnchors) {
  const out = [];
  for (const item of Array.isArray(rawAnchors) ? rawAnchors : []) {
    if (!item) continue;
    if (typeof item === "string") {
      const s = item.trim().slice(0, 120);
      if (s) out.push({ title: s.slice(0, 18), location: "全域", summary: s, involvedNpcs: [] });
    } else if (typeof item === "object") {
      const summary = String(item.summary || item.content || item["内容"] || item.title || "").trim().slice(0, 140);
      if (!summary) continue;
      const title = String(item.title || item["标题"] || summary.slice(0, 18)).trim().slice(0, 24);
      const location = String(item.location || item["地点"] || "全域").trim().slice(0, 32) || "全域";
      const involvedNpcs = Array.isArray(item.involvedNpcs || item["涉事"])
        ? Array.from(new Set((item.involvedNpcs || item["涉事"]).map((x) => String(x || "").trim()).filter(Boolean)))
        : [];
      out.push({ title, location, summary, involvedNpcs });
    }
    if (out.length >= MAX_HISTORY_ANCHORS) break;
  }
  return out;
}

async function callAndParseJson(host, settings, messages, { kind, signal, maxTokens } = {}) {
  const maxRetries = Number.isFinite(Number(settings?.api?.apiRetryCount))
    ? Math.max(0, Math.min(3, Math.round(Number(settings.api.apiRetryCount))))
    : 1;
  let totalTokens = 0;
  let lastError = "";
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (signal?.aborted) {
      return { ok: false, aborted: true, reason: "已手动终止", tokens: totalTokens };
    }
    const res = await callSubApi(host, settings, messages, {
      kind,
      bypassBudget: true,
      signal,
      maxTokens
    });
    totalTokens += Number(res.tokens) || 0;
    if (res.aborted) {
      return { ok: false, aborted: true, reason: res.reason || "已手动终止", tokens: totalTokens };
    }
    if (!res.ok) {
      return { ok: false, error: res.error || res.reason || "副 API 请求失败", tokens: totalTokens };
    }
    const parsed = parseJsonRobust(res.text);
    if (parsed.ok && parsed.data && typeof parsed.data === "object") {
      return { ok: true, data: parsed.data, tokens: totalTokens, truncated: Boolean(res.truncated) };
    }
    lastError = parsed.truncatedThinking
      ? "副 API 输出在思考阶段截断，请调大最大输出 Token 或关闭深度思考"
      : parsed.error || "副 API 返回 JSON 解析失败";
    if (attempt < maxRetries) {
      try {
        await sleepWithAbort(700, signal);
      } catch {
        return { ok: false, aborted: true, reason: "已手动终止", tokens: totalTokens };
      }
    }
  }
  return { ok: false, error: lastError || "副 API 返回 JSON 解析失败", tokens: totalTokens };
}

/**
 * Cold-Start Extract Pipeline (Track A):
 * Runs local Truth Probe first (0 tokens).
 * - If external memory exists (verified worldbook entries or external extension_prompts) OR canonMsgs <= chunkSize:
 *   Single-call extraction with verified pool + external prompts + recent 12~15 floors.
 * - Else (bare long save > chunkSize):
 *   Silent frontend Map-Reduce (25 floors/chunk) -> final Reduce summary JSON.
 * Does NOT mutate chatState. Returns a proposal object for the confirmation modal.
 */
export async function runColdStartExtract(
  host,
  chatState,
  settings,
  { signal = null, onProgress = null, chunkSize = DEFAULT_COLD_CHUNK_SIZE, chunkDelayMs = 350 } = {}
) {
  const allMsgs = host?.chat?.getMessages?.(0) || [];
  const canonMsgs = allMsgs.filter((m) => !isNonCanonMessage(m));
  const assistantMsgs = canonMsgs.filter((m) => m.role === "assistant");
  if (!assistantMsgs.length) {
    return { ok: false, error: "当前存档没有可分析的正文楼层" };
  }

  const latestAssistant = assistantMsgs[assistantMsgs.length - 1];
  const fp = computeFloorFingerprint(latestAssistant);
  const playerInfo = host?.chat?.getPlayerInfo?.() || { name: "", description: "" };
  const probe = await runLocalTruthProbe(host, settings, allMsgs);
  if (signal?.aborted) return { ok: false, aborted: true, reason: "已手动终止" };

  const safeChunkSize = Math.max(5, Math.round(Number(chunkSize) || DEFAULT_COLD_CHUNK_SIZE));
  const usedMapReduce = !probe.hasExternalMemory && canonMsgs.length > safeChunkSize;
  const replyCap = Number(settings?.cost?.replyCharCap) || 0;
  let totalTokens = 0;
  let chunkCount = 0;
  let finalData = null;

  if (usedMapReduce) {
    const chunks = [];
    for (let i = 0; i < canonMsgs.length; i += safeChunkSize) {
      chunks.push(canonMsgs.slice(i, i + safeChunkSize));
    }
    chunkCount = chunks.length;
    const mapSummaries = [];
    for (let idx = 0; idx < chunks.length; idx++) {
      if (signal?.aborted) return { ok: false, aborted: true, reason: "已手动终止", tokens: totalTokens };
      const ch = chunks[idx];
      const startId = ch[0]?.message_id ?? idx * safeChunkSize;
      const endId = ch[ch.length - 1]?.message_id ?? startId;
      onProgress?.({ phase: "map", current: idx + 1, total: chunks.length, label: `分片速读 ${idx + 1}/${chunks.length}（#${startId}~#${endId}）` });

      const chText = ch.map((m) => formatMessageForCatchUp(m, replyCap || 1200)).filter(Boolean).join("\n\n");
      const mapMessages = [
        { role: "system", content: buildMapSystemPrompt() },
        {
          role: "user",
          content: `主角名：${playerInfo.name || "未命名"}\n【分片 ${idx + 1}/${chunks.length}（第 ${startId}~${endId} 楼）】\n${chText}`
        }
      ];
      const res = await callAndParseJson(host, settings, mapMessages, { kind: "catchup_map", signal });
      totalTokens += res.tokens || 0;
      if (!res.ok) return { ok: false, aborted: res.aborted, error: res.error || res.reason, tokens: totalTokens };
      mapSummaries.push({
        range: `#${startId}~#${endId}`,
        storyTime: String(res.data.storyTime || "").trim(),
        characters: Array.isArray(res.data.characters) ? res.data.characters : [],
        events: Array.isArray(res.data.events) ? res.data.events : []
      });
      if (idx < chunks.length - 1 && chunkDelayMs > 0) {
        try {
          await sleepWithAbort(chunkDelayMs, signal);
        } catch {
          return { ok: false, aborted: true, reason: "已手动终止", tokens: totalTokens };
        }
      }
    }

    onProgress?.({ phase: "reduce", current: chunks.length, total: chunks.length, label: "汇总生成建档提案…" });
    const recentTail = canonMsgs.slice(-REDUCE_RECENT_WINDOW).map((m) => formatMessageForCatchUp(m, replyCap)).filter(Boolean).join("\n\n");
    const digestText = mapSummaries
      .map((s) => {
        const chars = s.characters.map((c) => `${c.name || ""}${c.note ? `(${c.note})` : ""}`).filter(Boolean).join("；");
        const evs = s.events.filter(Boolean).join(" / ");
        return `【${s.range}${s.storyTime ? ` · ${s.storyTime}` : ""}】\n人物：${chars || "无"}\n事件：${evs || "无"}`;
      })
      .join("\n\n");
    const reduceMessages = [
      { role: "system", content: buildColdStartSystemPrompt() },
      {
        role: "user",
        content: [
          `主角名：${playerInfo.name || "未命名"}`,
          playerInfo.description ? `主角简介：${playerInfo.description.slice(0, 300)}` : "",
          `【全存档分片流水账（共 ${chunks.length} 片）】\n${digestText}`,
          `【最新 ${Math.min(REDUCE_RECENT_WINDOW, canonMsgs.length)} 楼正文（用于校准 isPresent 与现场快照）】\n${recentTail}`
        ].filter(Boolean).join("\n\n")
      }
    ];
    const redRes = await callAndParseJson(host, settings, reduceMessages, { kind: "catchup_reduce", signal });
    totalTokens += redRes.tokens || 0;
    if (!redRes.ok) return { ok: false, aborted: redRes.aborted, error: redRes.error || redRes.reason, tokens: totalTokens };
    finalData = redRes.data;
  } else {
    onProgress?.({ phase: "extract", current: 1, total: 1, label: "提取已登场角色与历史锚点…" });
    const wbText = packVerifiedWorldbookText(probe.verifiedEntries, settings?.cost?.worldbookCharCap || 6000);
    const extText = packExternalPromptsText(probe.externalPrompts, MAX_EXTERNAL_PROMPT_CHARS);
    const recentSlice = probe.hasExternalMemory ? canonMsgs.slice(-COLD_RECENT_WINDOW) : canonMsgs;
    const recentText = recentSlice.map((m) => formatMessageForCatchUp(m, replyCap)).filter(Boolean).join("\n\n");

    const userSections = [
      `主角名：${playerInfo.name || "未命名"}`,
      playerInfo.description ? `主角简介：${playerInfo.description.slice(0, 300)}` : ""
    ];
    if (wbText) userSections.push(`【已验证世界书设定（仅含正文已命中条目）】\n${wbText}`);
    if (extText) userSections.push(`【外部提示词总结】\n${extText}`);
    userSections.push(`【近期正文（共 ${recentSlice.length} 条）】\n${recentText}`);

    const messages = [
      { role: "system", content: buildColdStartSystemPrompt() },
      { role: "user", content: userSections.filter(Boolean).join("\n\n") }
    ];
    const res = await callAndParseJson(host, settings, messages, { kind: "catchup_cold", signal });
    totalTokens += res.tokens || 0;
    if (!res.ok) return { ok: false, aborted: res.aborted, error: res.error || res.reason, tokens: totalTokens };
    finalData = res.data;
    chunkCount = 1;
  }

  const playerAliases = normalizeAliases(
    [...(Array.isArray(chatState?.playerAliases) ? chatState.playerAliases : []), ...(Array.isArray(finalData.playerAliases) ? finalData.playerAliases : [])],
    playerInfo.name || ""
  );
  const characters = normalizeExtractedCharacters(finalData.characters || finalData["角色"] || [], {
    playerName: playerInfo.name || "",
    playerAliases,
    reportedInScene: finalData["在场NPC"] || finalData.inScene || []
  });
  const historyAnchors = normalizeHistoryAnchors(finalData.historyAnchors || finalData["历史事件"] || []);

  // Remove any dormant candidate whose full name/alias bidirectionally collides with the extracted appeared roster
  const appearedMatch = (cand) => {
    const candKeys = buildEntityMatchKeys(cand.name, cand.aliases || []);
    return characters.some((ch) => {
      const chKeys = buildEntityMatchKeys(ch.name, ch.aliases || []);
      let collided = false;
      for (const ck of candKeys) {
        if (chKeys.has(ck)) {
          collided = true;
          break;
        }
      }
      if (!collided) return false;
      return !hasIdentityGenderConflict(ch.anchor || ch.summary, cand.summary || cand.contentPreview || "");
    });
  };
  const dormantCandidates = probe.dormantCandidates.filter((c) => !appearedMatch(c));

  return {
    ok: true,
    mode: "cold_start",
    usedMapReduce,
    chunkCount,
    verifiedWbCount: probe.verifiedEntries.length,
    externalPromptCount: probe.externalPrompts.length,
    dormantTotalEntries: probe.dormantEntries.length,
    targetFloor: fp.targetFloor,
    targetSwipe: fp.targetSwipe,
    targetHash: fp.targetHash,
    storyTime: String(finalData.storyTime || finalData["剧情时间"] || "").trim(),
    playerLocation: String(finalData.playerLocation || finalData["主角位置"] || "").trim(),
    playerAliases,
    sceneSnapshot: String(finalData.sceneSnapshot || finalData["现场快照"] || "").trim().slice(0, 140),
    historyAnchors,
    characters,
    dormantCandidates,
    tokens: totalTokens
  };
}

/**
 * Commit user-approved cold-start proposal into targetState.
 * Dormant candidates checked by the user are HARD-LOCKED to:
 *   isPresent = false, stance = "中立", status = "未照面 / 幕后潜伏"
 */
export function applyColdStartProposalToState(targetState, proposal, selection = {}) {
  if (!targetState || !proposal) return { addedAppeared: 0, addedDormant: 0 };
  const safeFloor = Number.isSafeInteger(Number(proposal.targetFloor)) ? Number(proposal.targetFloor) : -1;
  const selAppearedNames = Array.isArray(selection.appearedNames) ? new Set(selection.appearedNames) : null;
  const selAppearedIdx = Array.isArray(selection.appearedIndices) ? new Set(selection.appearedIndices) : null;
  const selDormantIds = Array.isArray(selection.dormantIds) ? new Set(selection.dormantIds) : new Set();

  if (!targetState.npcs) targetState.npcs = {};
  if (!targetState.world) targetState.world = {};
  if (!targetState.world.encounterMeta) {
    targetState.world.encounterMeta = { pinnedNpc: "", blockedNpcs: [], cooldowns: {}, lastInScene: [], secretRepeat: {} };
  }

  const inSceneNames = [];
  let addedAppeared = 0;
  let addedDormant = 0;
  const nowTime = String(proposal.storyTime || targetState.storyTime || "").trim();

  (proposal.characters || []).forEach((ch, idx) => {
    const keep = selAppearedNames
      ? selAppearedNames.has(ch.name)
      : selAppearedIdx
        ? selAppearedIdx.has(idx)
        : true;
    if (!keep) return;

    const card = sanitizeNpcCard(ch.name, {
      ...createBlankNpcCard(),
      aliases: ch.aliases || [],
      身份锚点: ch.anchor || ch.summary || "",
      活动模式: ch.activityMode || "一线奔走",
      对主角立场: ch.stance || "中立",
      关系性质: ch.bondKind || "",
      位置: ch.location || (ch.isPresent ? proposal.playerLocation || "" : ""),
      当前在做: ch.doing || "",
      当前状态: ch.status || "",
      lastSeenFloor: ch.isPresent ? safeFloor : -1,
      lastLeftFloor: ch.isPresent ? -1 : Math.max(0, safeFloor),
      lastUpdatedFloor: safeFloor
    });
    const rp = ensureRelProfile(card);
    if (ch.stance === "亲密") {
      card.bondScore = Math.max(24, card.bondScore || 0);
      rp.trust = Math.max(rp.trust, 28);
    } else if (ch.stance === "敌对") {
      card.hostilityScore = Math.max(24, card.hostilityScore || 0);
      rp.tension = Math.max(rp.tension, 55);
    } else if (ch.stance === "戒备") {
      rp.tension = Math.max(rp.tension, 28);
    }
    targetState.npcs[ch.name] = card;
    if (ch.isPresent) inSceneNames.push(ch.name);
    addedAppeared++;
  });

  // Dormant worldbook characters checked by user -> strictly background/unmet!
  for (const cand of proposal.dormantCandidates || []) {
    if (!selDormantIds.has(cand.id)) continue;
    if (targetState.npcs[cand.name]) continue;
    targetState.npcs[cand.name] = sanitizeNpcCard(cand.name, {
      ...createBlankNpcCard(),
      aliases: cand.aliases || [],
      身份锚点: cand.summary || "",
      活动模式: "坐镇幕后",
      对主角立场: "中立",
      关系性质: "",
      位置: "",
      当前在做: "按既定轨迹在幕后活动",
      当前状态: "未照面 / 幕后潜伏",
      lastSeenFloor: -1,
      lastLeftFloor: Math.max(0, safeFloor),
      lastUpdatedFloor: safeFloor
    });
    addedDormant++;
  }

  // Write history anchors to public world trends & knows ONLY for appeared involved NPCs
  const appearedSet = new Set(Object.keys(targetState.npcs).filter((n) => !selDormantIds.has(n)));
  const dormantNameSet = new Set(
    (proposal.dormantCandidates || []).filter((c) => selDormantIds.has(c.id)).map((c) => c.name)
  );
  for (const anc of proposal.historyAnchors || []) {
    const involved = (anc.involvedNpcs || []).filter((n) => targetState.npcs[n] && !dormantNameSet.has(n));
    upsertWorldTrend(targetState, {
      id: `tr_init_${fastHash(`${anc.title}|${anc.summary}`).slice(0, 8)}`,
      title: anc.title,
      location: anc.location || "全域",
      stage: "尾声",
      visibility: "公开",
      origin: "cold_start",
      status: "settled",
      content: anc.summary,
      fallout: anc.summary,
      involvedNpcs: involved,
      settledFloor: Math.max(0, safeFloor),
      storyTime: nowTime
    });
    for (const nm of involved) {
      if (appearedSet.has(nm) && !dormantNameSet.has(nm)) {
        recordKnows(targetState, nm, anc.summary, {
          source: "witness",
          floorId: safeFloor,
          storyTime: nowTime
        });
      }
    }
  }

  const em = targetState.world.encounterMeta;
  em.lastInScene = inSceneNames;
  em.lastInSceneFloor = safeFloor;
  em.inSceneStreak = {};
  for (const n of inSceneNames) em.inSceneStreak[n] = 1;

  if (proposal.storyTime) targetState.storyTime = proposal.storyTime;
  if (proposal.playerLocation) targetState.playerLocation = proposal.playerLocation;
  if (Array.isArray(proposal.playerAliases) && proposal.playerAliases.length) {
    targetState.playerAliases = normalizeAliases([
      ...(targetState.playerAliases || []),
      ...proposal.playerAliases
    ]);
  }
  targetState.lastProcessedFloor = safeFloor;
  targetState.lastProcessedSwipe = Number.isSafeInteger(Number(proposal.targetSwipe)) ? Number(proposal.targetSwipe) : 0;
  targetState.lastProcessedHash = String(proposal.targetHash || "");

  syncInitialRelationsFromCards(targetState);
  return { addedAppeared, addedDormant, inSceneNames };
}

function buildIncrementalBaselineText(workingState) {
  const rows = [];
  for (const [name, card] of Object.entries(workingState?.npcs || {})) {
    if (!card || card.tracked === false || isDeceased(workingState, name)) continue;
    const aliases = (card.aliases || []).length ? `(别名:${card.aliases.join("/")})` : "";
    const stance = card["对主角立场"] || "中立";
    const bond = card["关系性质"] ? `·${card["关系性质"]}` : "";
    const loc = card["位置"] || "未知";
    const doing = card["当前在做"] || "";
    rows.push(`- ${name}${aliases} | 立场:${stance}${bond} | 位置:${loc}${doing ? ` | 在做:${doing}` : ""}`);
  }
  return rows.length ? rows.join("\n") : "（当前无已建档在世 NPC）";
}

function appendRecentKeyEvent(card, text) {
  const line = String(text || "").trim();
  if (!line) return false;
  const prev = String(card["近期关键事件"] || "").trim();
  const lines = prev ? prev.split(/\n+/).map((x) => x.trim()).filter(Boolean) : [];
  if (lines.some((l) => l === line || l.includes(line))) return false;
  lines.push(line);
  card["近期关键事件"] = lines.slice(-6).join("\n");
  return true;
}

/**
 * Non-destructive merge of one incremental catch-up slice into workingState.
 * STRICTLY PRESERVES locked privateMask fields, formed habits, boldness, subjective notes,
 * locked tiers/modes/bonds/entityKind, playerDirective, existing promises, and world clocks/directions/echoes.
 */
export function mergeIncrementalSliceToState(workingState, parsed, sliceEndFloor, { playerName = "" } = {}) {
  const safeFloor = Number.isSafeInteger(Number(sliceEndFloor)) ? Number(sliceEndFloor) : -1;
  const updatedSet = new Set();
  const addedSet = new Set();
  const playerAliases = workingState?.playerAliases || [];

  const nextTime = String(parsed?.storyTime || parsed?.["剧情时间"] || "").trim();
  if (nextTime) workingState.storyTime = nextTime;
  const nextLoc = String(parsed?.playerLocation || parsed?.["主角位置"] || "").trim();
  if (nextLoc) workingState.playerLocation = nextLoc;

  const findExistingKey = (rawName, rawAliases = [], rawAnchor = "") =>
    findExistingNpcByNameOrAlias(workingState.npcs, rawName, rawAliases, rawAnchor);

  for (const upd of Array.isArray(parsed?.updatedCharacters) ? parsed.updatedCharacters : []) {
    if (!upd || typeof upd !== "object") continue;
    const rawUpdName = String(upd.name || upd["姓名"] || "").trim();
    const rawUpdAliases = upd.aliases || upd["别名"] || [];
    const key = findExistingKey(rawUpdName, rawUpdAliases, upd.anchor || upd["身份锚点"] || "");
    if (!key) continue;
    const card = workingState.npcs[key];
    if (!card || card.tracked === false || isDeceased(workingState, key)) continue;
    let touched = false;
    const prevAliasList = [...(card.aliases || [])];
    const nextAliasList = normalizeAliases(
      [...prevAliasList, ...(rawUpdName && rawUpdName !== key ? [rawUpdName] : []), ...(Array.isArray(rawUpdAliases) ? rawUpdAliases : rawUpdAliases ? [rawUpdAliases] : [])],
      key
    );
    if (nextAliasList.length !== prevAliasList.length || nextAliasList.some((a, idx) => a !== prevAliasList[idx])) {
      card.aliases = nextAliasList;
      touched = true;
    }

    const loc = String(upd.location || upd["位置"] || "").trim();
    if (loc && loc !== card["位置"]) {
      card["位置"] = loc;
      touched = true;
    }
    const doing = String(upd.doing || upd["当前在做"] || "").trim();
    if (doing && doing !== card["当前在做"]) {
      card["当前在做"] = doing;
      touched = true;
    }
    const status = String(upd.status || upd["当前状态"] || "").trim();
    if (status && status !== card["当前状态"]) {
      card["当前状态"] = status;
      touched = true;
    }
    const goal = String(upd.goal || upd["当前目标"] || "").trim();
    if (goal && goal !== card["当前目标"]) {
      card["当前目标"] = goal;
      touched = true;
    }
    const stanceRaw = String(upd.stance || upd["对主角立场"] || "").trim();
    if (stanceRaw && NPC_STANCES.includes(stanceRaw)) {
      const prevStance = card["对主角立场"];
      reconcileSubApiStance(card, stanceRaw, { currentFloor: safeFloor });
      if (card["对主角立场"] !== prevStance) touched = true;
    }
    const bondRaw = String(upd.bondKind || upd["关系性质"] || "").trim();
    if (bondRaw && NPC_BOND_KINDS.includes(bondRaw) && !card.bondKindLocked && bondRaw !== card["关系性质"]) {
      card["关系性质"] = bondRaw;
      touched = true;
    }
    const recentEv = String(upd.recentEvent || upd["近期关键事件"] || "").trim();
    if (recentEv && appendRecentKeyEvent(card, recentEv)) {
      touched = true;
    }
    if (touched) {
      card.lastUpdatedFloor = safeFloor;
      updatedSet.add(key);
    }
  }

  for (const nc of Array.isArray(parsed?.newCharacters) ? parsed.newCharacters : []) {
    if (!nc || typeof nc !== "object") continue;
    const rawName = String(nc.name || nc["姓名"] || "").trim();
    if (isNoiseName(rawName, playerName, playerAliases)) continue;
    const rawAliases = nc.aliases || nc["别名"] || [];
    const rawAnchor = String(nc.anchor || nc["身份锚点"] || "").trim().slice(0, 120);
    const dupKey = findExistingKey(rawName, rawAliases, rawAnchor);
    if (dupKey) {
      const existingCard = workingState.npcs[dupKey];
      if (existingCard) {
        const mergedAliases = normalizeAliases(
          [...(existingCard.aliases || []), ...(rawName !== dupKey ? [rawName] : []), ...(Array.isArray(rawAliases) ? rawAliases : rawAliases ? [rawAliases] : [])],
          dupKey
        );
        existingCard.aliases = mergedAliases;
      }
      continue;
    }
    const stance = NPC_STANCES.includes(String(nc.stance || "").trim()) ? String(nc.stance).trim() : "中立";
    const bondKind = NPC_BOND_KINDS.includes(String(nc.bondKind || "").trim()) ? String(nc.bondKind).trim() : "";
    const activityMode = NPC_ACTIVITY_MODES.includes(String(nc.activityMode || "").trim())
      ? String(nc.activityMode).trim()
      : "一线奔走";
    const card = sanitizeNpcCard(rawName, {
      ...createBlankNpcCard(),
      aliases: normalizeAliases(rawAliases, rawName),
      身份锚点: rawAnchor,
      活动模式: activityMode,
      对主角立场: stance,
      关系性质: bondKind,
      位置: String(nc.location || nc["位置"] || "").trim(),
      当前在做: String(nc.doing || nc["当前在做"] || "").trim(),
      当前状态: String(nc.status || nc["当前状态"] || "").trim(),
      lastUpdatedFloor: safeFloor
    });
    workingState.npcs[rawName] = card;
    addedSet.add(rawName);
  }

  const CATCHUP_PRIVATE_EVENT_RE =
    /(破身|破膜|初夜|房事|欢好|交欢|云雨|床笫|抽送|深磨|顶入|绝顶|口舌侍奉|揉乳|穴口|柱身|龟头|高潮|私密亲热|亲密越界|独处亲昵)/;
  for (const ev of Array.isArray(parsed?.newEvents) ? parsed.newEvents : []) {
    if (!ev || typeof ev !== "object") continue;
    const summary = String(ev.summary || ev.content || ev["内容"] || "").trim();
    if (!summary) continue;
    const title = String(ev.title || ev["标题"] || summary.slice(0, 18)).trim();
    const location = String(ev.location || ev["地点"] || "全域").trim() || "全域";
    const involved = Array.isArray(ev.involvedNpcs)
      ? ev.involvedNpcs.map((n) => findExistingKey(n)).filter(Boolean)
      : [];
    const rawVis = String(ev.visibility || ev["可见"] || ev["可见度"] || "").trim();
    const isPrivateEvent =
      ev.isPrivate === true ||
      rawVis === "暗流" ||
      CATCHUP_PRIVATE_EVENT_RE.test(`${title} ${summary}`);
    const visibility = isPrivateEvent
      ? "暗流"
      : rawVis === "传闻"
        ? "传闻"
        : "公开";
    upsertWorldTrend(workingState, {
      id: `tr_inc_${fastHash(`${title}|${summary}|${safeFloor}`).slice(0, 8)}`,
      title,
      location,
      stage: "尾声",
      visibility,
      isPrivate: isPrivateEvent,
      exposure: isPrivateEvent ? "silent" : "overt",
      origin: "catchup_inc",
      status: "settled",
      content: summary,
      fallout: summary,
      involvedNpcs: involved,
      settledFloor: Math.max(0, safeFloor),
      storyTime: workingState.storyTime || ""
    });
    for (const nm of involved) {
      recordKnows(workingState, nm, summary, {
        source: "witness",
        floorId: safeFloor,
        storyTime: workingState.storyTime || ""
      });
    }
  }

  const rawInScene = Array.isArray(parsed?.["在场NPC"]) ? parsed["在场NPC"] : Array.isArray(parsed?.inScene) ? parsed.inScene : null;
  if (rawInScene) {
    const validInScene = Array.from(new Set(rawInScene.map((n) => findExistingKey(n)).filter(Boolean)));
    if (!workingState.world.encounterMeta) {
      workingState.world.encounterMeta = { pinnedNpc: "", blockedNpcs: [], cooldowns: {}, lastInScene: [], secretRepeat: {} };
    }
    const em = workingState.world.encounterMeta;
    em.lastInScene = validInScene;
    em.lastInSceneFloor = safeFloor;
    for (const nm of validInScene) {
      if (workingState.npcs[nm]) workingState.npcs[nm].lastSeenFloor = safeFloor;
    }
  }

  workingState.lastProcessedFloor = safeFloor;
  return {
    updatedNames: Array.from(updatedSet),
    addedNames: Array.from(addedSet)
  };
}

/**
 * Manual-Update Incremental Fast-Lane (Track B):
 * STRICTLY does NOT read worldbooks or external extension_prompts!
 * Slices delta messages (> lastProcessedFloor) into chunks of `sliceSize` assistant floors (default 20),
 * rolling sequentially forward on a workingState copy with non-destructive merge.
 */
export async function runIncrementalCatchUp(
  host,
  chatState,
  settings,
  { signal = null, onProgress = null, sliceSize = DEFAULT_INC_SLICE_SIZE, sliceDelayMs = 350 } = {}
) {
  const rawLast = Number(chatState?.lastProcessedFloor);
  const lastProcessedFloor = Number.isSafeInteger(rawLast) && rawLast >= -1 ? rawLast : -1;
  const allMsgs = host?.chat?.getMessages?.(0) || [];
  const deltaMsgs = allMsgs.filter((m) => !isNonCanonMessage(m) && Number(m.message_id) > lastProcessedFloor);
  const deltaAssistants = deltaMsgs.filter((m) => m.role === "assistant");
  if (!deltaAssistants.length) {
    return { ok: false, skipped: true, reason: "当前已是最新楼层，无需追平" };
  }

  const safeSliceSize = Math.max(2, Math.round(Number(sliceSize) || DEFAULT_INC_SLICE_SIZE));
  const slices = [];
  let curSlice = [];
  let curAssistCount = 0;
  for (const m of deltaMsgs) {
    curSlice.push(m);
    if (m.role === "assistant") {
      curAssistCount++;
      if (curAssistCount >= safeSliceSize) {
        slices.push(curSlice);
        curSlice = [];
        curAssistCount = 0;
      }
    }
  }
  if (curSlice.length && curSlice.some((m) => m.role === "assistant")) {
    slices.push(curSlice);
  }

  const latestAssistant = deltaAssistants[deltaAssistants.length - 1];
  const fp = computeFloorFingerprint(latestAssistant);
  const playerInfo = host?.chat?.getPlayerInfo?.() || { name: "" };
  const replyCap = Number(settings?.cost?.replyCharCap) || 0;
  const workingState = structuredClone(normalizeChatState(chatState));
  const updatedAll = new Set();
  const addedAll = new Set();
  let totalTokens = 0;

  for (let i = 0; i < slices.length; i++) {
    if (signal?.aborted) return { ok: false, aborted: true, reason: "已手动终止", tokens: totalTokens };
    const sl = slices[i];
    const slAssistants = sl.filter((m) => m.role === "assistant");
    const slStart = sl[0]?.message_id ?? 0;
    const slEnd = slAssistants[slAssistants.length - 1]?.message_id ?? fp.targetFloor;

    onProgress?.({
      phase: "slice",
      current: i + 1,
      total: slices.length,
      label: `增量追平 ${i + 1}/${slices.length}（#${slStart}~#${slEnd}）`
    });

    const baseline = buildIncrementalBaselineText(workingState);
    const bodyText = sl.map((m) => formatMessageForCatchUp(m, replyCap)).filter(Boolean).join("\n\n");
    const messages = [
      { role: "system", content: buildIncrementalSystemPrompt() },
      {
        role: "user",
        content: [
          `主角名：${playerInfo.name || "未命名"}`,
          `当前剧情时间：${workingState.storyTime || "未知"} | 当前主角位置：${workingState.playerLocation || "未知"}`,
          `【现有 NPC 基准（禁止篡改未变动项）】\n${baseline}`,
          `【漏更区间正文（#${slStart}~#${slEnd}）】\n${bodyText}`
        ].join("\n\n")
      }
    ];

    const res = await callAndParseJson(host, settings, messages, { kind: "catchup_inc", signal });
    totalTokens += res.tokens || 0;
    if (!res.ok) return { ok: false, aborted: res.aborted, error: res.error || res.reason, tokens: totalTokens };

    const merged = mergeIncrementalSliceToState(workingState, res.data, slEnd, {
      playerName: playerInfo.name || ""
    });
    for (const nm of merged.updatedNames) updatedAll.add(nm);
    for (const nm of merged.addedNames) addedAll.add(nm);

    if (i < slices.length - 1 && sliceDelayMs > 0) {
      try {
        await sleepWithAbort(sliceDelayMs, signal);
      } catch {
        return { ok: false, aborted: true, reason: "已手动终止", tokens: totalTokens };
      }
    }
  }

  workingState.lastProcessedFloor = fp.targetFloor;
  workingState.lastProcessedSwipe = fp.targetSwipe;
  workingState.lastProcessedHash = fp.targetHash;

  return {
    ok: true,
    mode: "incremental",
    nextState: workingState,
    targetFloor: fp.targetFloor,
    targetSwipe: fp.targetSwipe,
    targetHash: fp.targetHash,
    behindCount: deltaAssistants.length,
    sliceCount: slices.length,
    updatedCount: updatedAll.size,
    addedCount: addedAll.size,
    updatedNames: Array.from(updatedAll),
    addedNames: Array.from(addedAll),
    tokens: totalTokens
  };
}
