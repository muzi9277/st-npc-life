import { CLOCK_FACTIONS, CLOCK_OUTCOMES, GENERIC_TITLES, MAX_RUMORS, MAX_WORLD_TRENDS, PLACEHOLDER_NPC_NAMES } from "./constants.js";
import { callSubApi, parseJsonRobust } from "./api.js";
import {
  computeTextSimilarity,
  extractNarrativeForPresence,
  extractStoryDate,
  extractStoryDayNumber,
  fastHash,
  normalizeLocationCore,
  parseElapsedDays,
  stripEjsTemplates,
  textMentionsNpc
} from "./text.js";

export { normalizeLocationCore };

const RISK_KEYWORDS = [
  "囚禁", "软禁", "饿死", "断粮", "绝食", "重伤", "毒发", "剧毒", "病危", "绝症",
  "失踪", "被捕", "处决", "斩首", "死刑", "流放", "叛变", "背叛", "远行", "离开",
  "期限", "最后期限", "活不过", "撑不过", "没人照料", "无人照顾", "倒计时"
];

const PLACEHOLDER_LOC_RE = /^(?:未明确指定|未指定|未知|未知地点|无|暂无|不详|待定|N\/A)$/i;
const GENERIC_CLOCK_NPC_RE = /(?:与|和|及)(?:胎儿|孩子|村民|路人|百姓|众人|侍卫|手下)|^(?:某|一名|一群|数名|无名|神秘|陌生|未知|孕妇|婴儿|村民|流民|伤员|俘虏|奴隶|囚犯)|(?:城中|全城|全村|村中|镇上|街头|普通|广大|无辜)?(?:百姓|民众|市民|居民|群众|众人|人群|难民|流民|平民|商贩|路人)$/;

function sanitizeClockLocation(rawLoc) {
  const s = String(rawLoc || "").trim();
  return PLACEHOLDER_LOC_RE.test(s) ? "" : s;
}

export function isDeceased(chatState, npcName) {
  return Boolean(chatState?.world?.deceased?.[npcName]);
}

/**
 * Collect legacy items & unfinished promises from a dying NPC into tangible scene traces.
 */
function extractDeathTraces(card) {
  if (!card || typeof card !== "object") return [];
  const traces = [];
  const items = Array.isArray(card["未完成事项"]) ? card["未完成事项"] : [];
  for (const item of items) {
    if (item && item["状态"] === "进行中" && item["内容"]) {
      traces.push(`未竟遗愿/约定：${item["内容"]}`);
    }
  }
  const belongings = String(card["衣物/随身物"] || "").trim();
  if (belongings) {
    traces.push(`随身遗物：${belongings}`);
  }
  const plan = String(card["藏起来的打算"] || "").trim();
  if (plan) {
    traces.push(`生前未说出口的盘算（仅线索可察）：${plan}`);
  }
  return traces.slice(0, 6);
}

/**
 * Unified death archival for BOTH fate-clock expiration AND prose-triggered deaths.
 * Converts unfinished promises/belongings into scene traces and seeds an info-gap rumor if unwitnessed.
 */
export function recordDeath(chatState, { npc, reason = "", location = "", clockId = "", revealed = false, storyTime = "" }) {
  const name = String(npc || "").trim();
  if (!name) return null;
  const world = chatState.world;
  const card = chatState.npcs?.[name];
  const rawLoc = String(location || card?.["位置"] || "").trim();
  const loc = sanitizeClockLocation(rawLoc);
  const traces = extractDeathTraces(card);

  const info = {
    at: String(storyTime || chatState.storyTime || "未知时间"),
    reason: String(reason || "意外离世").trim(),
    clockId: String(clockId || ""),
    location: loc,
    revealed: Boolean(revealed),
    revealedAt: revealed ? String(storyTime || chatState.storyTime || "") : "",
    traces
  };
  world.deceased[name] = info;

  if (card) {
    card["当前状态"] = `已故（${info.reason}）`;
    card["当前在做"] = "已离世";
    if (Array.isArray(card["未完成事项"])) {
      for (const item of card["未完成事项"]) {
        if (item && item["状态"] === "进行中") {
          item["状态"] = "已作废";
          item["结果"] = `当事人已故（转为现场遗留痕迹）`;
        }
      }
    }
  }

  // Remove dead NPC from active approach queue
  world.queue = (world.queue || []).filter((q) => q && q.npc !== name);

  // If unwitnessed off-stage death, seed a subtle info-gap rumor instead of instant omniscience
  if (!revealed) {
    const clue = loc
      ? `有人留意到「${loc}」一带多日不见${name}露面，隐约觉得出了变故`
      : `附近有人隐约议论，说已好些日子没见到${name}的踪影`;
    if (!world.rumors.some((r) => r.originNpc === name && r.content === clue)) {
      world.rumors.push({
        id: `rm_dead_${Date.now().toString(36)}`,
        originNpc: name,
        location: loc,
        content: clue,
        isSecret: false,
        originType: "clock",
        hops: 0,
        heardBy: [name],
        createdAt: Date.now()
      });
    }
  }
  return info;
}

export function preScreenClockCandidate(text) {
  const s = String(text || "");
  if (s.length < 15) return false;
  return RISK_KEYWORDS.some((kw) => s.includes(kw));
}

export function createClock(input = {}) {
  const rawScope = String(input.scope || input["类型"] || input["类别"] || "").trim().toLowerCase();
  const rawNpc = String(input.npc || input["角色"] || input["发起人"] || "").trim();
  const rawOutcome = String(input.outcome || input["后果"] || "").trim();
  const isWorld =
    rawScope === "world" ||
    /^(世界|全局|大势|世界级)$/.test(rawScope) ||
    rawOutcome === "world_event" ||
    /^(全域|全城|世界|全局|主线)$/.test(rawNpc) ||
    (!rawNpc && Boolean(String(input.title || input["原因"] || input["事件"] || "").trim()));

  const scope = isWorld ? "world" : "npc";
  const rawOrigin = String(input.origin || input["来源"] || "").trim().toLowerCase();
  const origin = rawOrigin === "dynamic" || /^(动态|支线|npc|arbiter|判官)$/.test(rawOrigin) ? "dynamic" : "main";
  const rawFaction = String(input.faction || input["阵营"] || "").trim();
  const faction = CLOCK_FACTIONS.includes(rawFaction) ? rawFaction : "";
  const outcome = scope === "world" ? "world_event" : CLOCK_OUTCOMES[rawOutcome] ? rawOutcome : "dead";
  const deadlineDays = Math.max(1, Math.round(Number(input.deadlineDays || input["天数"]) || 14));
  const title = String(input.title || input["原因"] || input["事件"] || "危机倒计时").trim();
  const location = sanitizeClockLocation(input.location || input["地点"] || "");

  return {
    id: String(input.id || `clk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`),
    scope, // "world" | "npc"
    origin, // "main" | "dynamic"
    faction, // "" | "正义" | "中立" | "反派"
    npc: scope === "world" && /^(全域|全城|世界|全局|主线)$/.test(rawNpc) ? "" : rawNpc,
    location,
    title,
    deadlineDays,
    elapsedDays: Math.max(0, Math.round(Number(input.elapsedDays) || 0)),
    outcome,
    status: String(input.status || "active"), // "active" | "paused" | "triggered" | "resolved"
    revealed: Boolean(input.revealed),
    triggerDetail: String(input.triggerDetail || "").trim(),
    triggeredFloor: Number.isSafeInteger(Number(input.triggeredFloor)) ? Number(input.triggeredFloor) : -1,
    revealedFloor: Number.isSafeInteger(Number(input.revealedFloor)) ? Number(input.revealedFloor) : -1,
    sourceHash: String(input.sourceHash || ""),
    createdAt: Number(input.createdAt) || Date.now()
  };
}

function pushClockWorldTrend(world, { location = "全域", content = "", storyTime = "" }) {
  const clean = String(content || "").trim();
  if (!clean) return;
  if (!Array.isArray(world.trends)) world.trends = [];
  const loc = String(location || "全域").trim() || "全域";
  if (world.trends.some((t) => t && t.status === "active" && t.content === clean)) return;
  world.trends.unshift({
    id: `tr_clk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    location: loc,
    content: clean,
    scope: "公开",
    status: "active",
    storyTime: String(storyTime || ""),
    createdAt: Date.now()
  });
  const active = world.trends.filter((t) => t && t.status === "active").slice(0, MAX_WORLD_TRENDS);
  const settled = world.trends.filter((t) => t && t.status !== "active").slice(0, 5);
  world.trends = [...active, ...settled];
}

/**
 * Add a fate clock enforcing:
 * - Main world clocks: unlimited (respects character card / worldbook / manual setup)
 * - Dynamic world clocks (faction/NPC-driven): capped by settings.livingWorld.maxDynamicWorldClocks (default 1)
 * - Single-NPC crisis clocks: capped at 6 active
 * - Fuzzy title deduplication across non-resolved clocks
 */
export function addClockWithRules(chatState, rawInput, settings = null, { defaultOrigin = "main", forceAdd = false, playerName = "" } = {}) {
  const world = chatState?.world;
  if (!world || !rawInput || typeof rawInput !== "object") return { added: false, reason: "invalid" };
  if (!Array.isArray(world.clocks)) world.clocks = [];

  const mergedInput = {
    origin: rawInput.origin || rawInput["来源"] || defaultOrigin,
    ...rawInput
  };
  const next = createClock(mergedInput);
  if (!next.title || next.title.length < 2) return { added: false, reason: "empty_title" };
  if (next.scope === "npc") {
    const cleanPlayer = String(playerName || "").trim();
    const aliasSet = new Set(Array.isArray(chatState?.playerAliases) ? chatState.playerAliases : []);
    if (
      !next.npc ||
      isDeceased(chatState, next.npc) ||
      (cleanPlayer && next.npc === cleanPlayer) ||
      aliasSet.has(next.npc) ||
      GENERIC_TITLES.has(next.npc) ||
      PLACEHOLDER_NPC_NAMES.has(next.npc) ||
      GENERIC_CLOCK_NPC_RE.test(next.npc)
    ) {
      return { added: false, reason: "invalid_npc" };
    }
  }

  const dup = world.clocks.some((c) => {
    if (!c || c.status === "resolved") return false;
    if (c.title === next.title) return true;
    return c.scope === next.scope && computeTextSimilarity(c.title, next.title) >= 0.55;
  });
  if (dup) return { added: false, reason: "duplicate" };

  if (!forceAdd) {
    if (next.scope === "world" && next.origin === "dynamic") {
      const rawCap = Number(settings?.livingWorld?.maxDynamicWorldClocks);
      const maxDyn = Number.isFinite(rawCap) ? Math.max(0, Math.min(5, Math.round(rawCap))) : 1;
      const activeDyn = world.clocks.filter(
        (c) => c && c.scope === "world" && c.origin === "dynamic" && c.status !== "resolved" && c.status !== "triggered"
      ).length;
      if (activeDyn >= maxDyn) return { added: false, reason: "dynamic_cap" };
    } else if (next.scope === "npc") {
      const activeNpcClocks = world.clocks.filter(
        (c) => c && c.scope !== "world" && c.status !== "resolved" && c.status !== "triggered"
      ).length;
      if (activeNpcClocks >= 6) return { added: false, reason: "npc_cap" };
    }
  }

  world.clocks.unshift(next);

  if (next.scope === "world" && next.origin === "dynamic") {
    if (!Array.isArray(world.rumors)) world.rumors = [];
    const locLabel = next.location || "当地";
    const clue = `${locLabel}最近传出动静，似乎有人正在准备「${next.title}」`;
    if (!world.rumors.some((r) => r && r.content === clue)) {
      world.rumors.push({
        id: `rm_clk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        originNpc: next.npc || "",
        location: next.location || "",
        content: clue,
        isSecret: false,
        originType: "clock",
        hops: 0,
        heardBy: next.npc ? [next.npc] : [],
        createdAt: Date.now()
      });
      if (world.rumors.length > MAX_RUMORS) world.rumors = world.rumors.slice(-MAX_RUMORS);
    }
  }
  return { added: true, clock: next };
}

/**
 * Resolve active/paused clocks broken/prevented in story prose or backstage arbiter maneuvers.
 */
export function resolveClocksByHints(chatState, rawHints = []) {
  const clocks = chatState?.world?.clocks;
  if (!Array.isArray(clocks) || !Array.isArray(rawHints) || !rawHints.length) return 0;
  let resolvedCount = 0;
  for (const item of rawHints) {
    const id = typeof item === "object" ? String(item?.id || "").trim() : String(item || "").trim();
    const title = typeof item === "object" ? String(item?.title || item?.["标题"] || "").trim() : id;
    if (!id && !title) continue;
    const target = clocks.find((c) => {
      if (!c || c.status === "resolved") return false;
      if (id && c.id === id) return true;
      if (!title || !c.title) return false;
      return c.title === title || c.title.includes(title) || title.includes(c.title) || computeTextSimilarity(c.title, title) >= 0.5;
    });
    if (target) {
      target.status = "resolved";
      resolvedCount++;
    }
  }
  return resolvedCount;
}

/**
 * Scan worldbook entries incrementally (deduped by hash) for latent NPC & main world fate clocks via sub-API.
 */
export async function scanWorldbookForClocks(host, chatState, settings, rawEntries = [], opts = {}) {
  const world = chatState.world;
  if (!Array.isArray(world.clockScanHashes)) world.clockScanHashes = [];
  const seen = new Set(world.clockScanHashes);

  const candidates = [];
  for (const e of rawEntries || []) {
    const hash = fastHash(`${e.name}|${e.content}`);
    if (seen.has(hash)) continue;
    if (!preScreenClockCandidate(e.content)) {
      world.clockScanHashes.push(hash);
      continue;
    }
    candidates.push({ ...e, hash });
  }

  if (!candidates.length) return { added: 0, scanned: 0 };

  const batch = candidates.slice(0, 6);
  const promptText = batch
    .map((c, idx) => `[${idx + 1}] ${c.name || "条目"}\n${stripEjsTemplates(c.content).slice(0, 800)}`)
    .join("\n\n");

  const res = await callSubApi(
    host,
    settings,
    [
      {
        role: "system",
        content:
          '从设定片段中提取两类限时事件：① 个人定时危机（scope:"npc"，必须是具体具名角色，严禁对主角或“孕妇与胎儿/村民”等泛称人群建钟）；② 全局/多人级硬性倒计时（scope:"world"）。只输出严格 JSON：{"clocks":[{"scope":"npc|world","npc":"角色名(世界钟留空)","location":"具名地点(不明确请留空\"\"，禁写未明确指定)","title":"简短危机或大事","deadlineDays":14,"outcome":"dead|critical|missing|leave|betray|world_event"}]}。没有明确限时倒计时则返回 {"clocks":[]}。'
      },
      { role: "user", content: promptText }
    ],
    {
      kind: "clock-scan",
      budget: opts.budget,
      bypassBudget: Boolean(opts.bypassBudget),
      signal: opts.signal || null,
      maxTokens: 600
    }
  );

  if (!res.ok) return { added: 0, scanned: batch.length, error: res.error || res.reason };
  const parsed = parseJsonRobust(res.text);
  if (!parsed.ok || !Array.isArray(parsed.data?.clocks)) {
    return { added: 0, scanned: batch.length };
  }

  for (const c of batch) world.clockScanHashes.push(c.hash);
  if (world.clockScanHashes.length > 300) {
    world.clockScanHashes = world.clockScanHashes.slice(-300);
  }

  let added = 0;
  for (const raw of parsed.data.clocks) {
    const addRes = addClockWithRules(chatState, raw, settings, { defaultOrigin: "main", playerName: opts.playerName || "" });
    if (addRes.added) added++;
  }
  return { added, scanned: batch.length };
}

/**
 * Advance all active fate clocks using elapsed story days (supports YYYY-MM-DD & "第 X 天");
 * World clocks are strictly immune to NPC care-word resets!
 */
export function advanceFateClocks(
  chatState,
  latestText,
  settings,
  { dateOnly = false, alreadyAdvancedDays = 0, floorId = -1 } = {}
) {
  if (!settings?.livingWorld?.fateClocks) {
    return { elapsedDays: 0, newlyTriggered: [], newlyRevealed: [], resetClocks: [] };
  }

  const world = chatState.world;
  const rawNextDate = dateOnly
    ? extractStoryDate(chatState.storyTime) || extractStoryDate(latestText)
    : extractStoryDate(latestText) || extractStoryDate(chatState.storyTime);
  const rawNextDayNum = dateOnly
    ? extractStoryDayNumber(chatState.storyTime) || extractStoryDayNumber(latestText)
    : extractStoryDayNumber(latestText) || extractStoryDayNumber(chatState.storyTime);

  const prevDate = String(world.lastStoryDate || "").trim();
  const prevMs = prevDate ? Date.parse(prevDate) : NaN;
  const nextMs = rawNextDate ? Date.parse(rawNextDate) : NaN;
  const nextDate =
    rawNextDate && Number.isFinite(nextMs) && (!Number.isFinite(prevMs) || nextMs >= prevMs) ? rawNextDate : "";

  const prevDayNum = Number(world.lastStoryDayNum) || 0;
  const nextDayNum = rawNextDayNum > 0 && rawNextDayNum >= prevDayNum ? rawNextDayNum : 0;

  const rawElapsed = parseElapsedDays(
    prevDate,
    nextDate,
    dateOnly ? "" : latestText,
    prevDayNum,
    nextDayNum
  );
  const elapsedDays = Math.max(0, rawElapsed - Math.max(0, Number(alreadyAdvancedDays) || 0));
  if (nextDate) world.lastStoryDate = nextDate;
  if (nextDayNum > prevDayNum) world.lastStoryDayNum = nextDayNum;
  const effectiveStoryTime =
    nextDate || (nextDayNum > 0 ? `第 ${nextDayNum} 天` : "") || chatState.storyTime || "";

  const text = String(latestText || "");
  const narrativeText = extractNarrativeForPresence(text);
  const careWords = /(照顾|喂食|送饭|救治|包扎|解毒|释放|放出来|探望|看望|陪伴|安抚|给水|送药)/;
  const negCareRe = /(不|没|未|拒绝|懒得|无暇|无法|不会|不想).{0,4}(照顾|喂食|送饭|救治|包扎|解毒|释放|放出来|探望|看望|陪伴|安抚|给水|送药)/;
  const newlyTriggered = [];
  const newlyRevealed = [];
  const resetClocks = [];

  for (const clk of world.clocks) {
    if (!clk || clk.status === "paused" || clk.status === "resolved") continue;
    const isWorld = clk.scope === "world" || clk.outcome === "world_event";
    const card = clk.npc ? chatState.npcs?.[clk.npc] : null;
    const mentionsNpc = clk.npc ? textMentionsNpc(narrativeText, clk.npc, card?.aliases || []) : false;
    const locFull = String(clk.location || "").trim();
    const locCore = normalizeLocationCore(locFull);
    const mentionsLoc = Boolean(
      (locFull.length >= 2 && narrativeText.includes(locFull)) ||
        (locCore.length >= 2 && narrativeText.includes(locCore))
    );

    if (clk.status === "active") {
      // ONLY single-NPC crisis clocks can be reset by player care/visit (NEVER reset world-level countdowns!)
      if (!isWorld && (mentionsNpc || mentionsLoc) && careWords.test(narrativeText) && !negCareRe.test(narrativeText)) {
        clk.elapsedDays = 0;
        resetClocks.push(clk);
        continue;
      }

      if (elapsedDays > 0) {
        clk.elapsedDays += elapsedDays;
      }

      if (clk.elapsedDays >= clk.deadlineDays) {
        clk.status = "triggered";
        if (Number.isSafeInteger(Number(floorId)) && Number(floorId) >= 0) {
          clk.triggeredFloor = Number(floorId);
        }
        const meta = CLOCK_OUTCOMES[clk.outcome] || CLOCK_OUTCOMES.dead;
        clk.triggerDetail = isWorld
          ? `世界倒计时「${clk.title}」（${clk.deadlineDays} 天期限）已到点触发！`
          : `${clk.npc}因「${clk.title}」已超过 ${clk.deadlineDays} 天无人干预，触发结果：${meta.label}`;
        newlyTriggered.push(clk);

        if (isWorld) {
          clk.revealed = true;
          newlyRevealed.push(clk);
          pushClockWorldTrend(world, {
            location: clk.location || "全域",
            content: `【倒计时落幕】${clk.title}${clk.npc ? `（牵涉：${clk.npc}）` : ""}期限已到，局势骤变！`,
            storyTime: effectiveStoryTime
          });
        } else if (clk.outcome === "dead") {
          recordDeath(chatState, {
            npc: clk.npc,
            reason: clk.title,
            location: clk.location || card?.["位置"] || "",
            clockId: clk.id,
            revealed: false,
            storyTime: effectiveStoryTime
          });
        } else if (card) {
          card["当前状态"] = `${meta.label}（${clk.title}）`;
        }
      }
    }

    // Delayed reveal: triggered single-NPC clock revealed when player returns to location or mentions NPC
    if (!isWorld && clk.status === "triggered" && !clk.revealed && (mentionsNpc || mentionsLoc)) {
      clk.revealed = true;
      if (Number.isSafeInteger(Number(floorId)) && Number(floorId) >= 0) {
        clk.revealedFloor = Number(floorId);
      }
      if (world.deceased[clk.npc]) {
        world.deceased[clk.npc].revealed = true;
        world.deceased[clk.npc].revealedAt = effectiveStoryTime;
      }
      newlyRevealed.push(clk);
    }
  }

  return { elapsedDays, newlyTriggered, newlyRevealed, resetClocks };
}

export function reviveDeceasedNpc(chatState, npcName) {
  const name = String(npcName || "").trim();
  if (!name) return false;
  const world = chatState.world;
  const info = world.deceased?.[name];
  if (info?.clockId) {
    const clk = (world.clocks || []).find((c) => c.id === info.clockId);
    if (clk) {
      clk.status = "active";
      clk.elapsedDays = 0;
      clk.revealed = false;
      clk.triggerDetail = "";
    }
  }
  delete world.deceased[name];
  const card = chatState.npcs?.[name];
  if (card) {
    if (String(card["当前状态"] || "").startsWith("已故")) card["当前状态"] = "恢复正常";
    if (card["当前在做"] === "已离世") card["当前在做"] = "休养中";
    if (Array.isArray(card["未完成事项"])) {
      for (const item of card["未完成事项"]) {
        if (item && item["结果"] === "当事人已故（转为现场遗留痕迹）") {
          item["状态"] = "进行中";
          item["结果"] = "";
        }
      }
    }
  }
  return true;
}

export function reviveOrUndoClock(chatState, clockId) {
  const world = chatState.world;
  const clk = world.clocks.find((c) => c.id === clockId);
  if (!clk) return false;
  clk.status = "active";
  clk.elapsedDays = 0;
  clk.revealed = false;
  clk.triggerDetail = "";
  if (world.deceased[clk.npc]) {
    reviveDeceasedNpc(chatState, clk.npc);
  }
  return true;
}

/**
 * Format active world-level countdowns for sub-API & backstage arbiter prompts.
 */
export function formatActiveWorldClocksForContext(chatState) {
  const clocks = (chatState?.world?.clocks || []).filter(
    (c) => c && (c.scope === "world" || c.outcome === "world_event") && c.status === "active"
  );
  if (!clocks.length) return "";
  return clocks
    .map((c) => {
      const rem = Math.max(0, (Number(c.deadlineDays) || 14) - (Number(c.elapsedDays) || 0));
      const tag = c.origin === "dynamic" ? `动态大事${c.faction ? `·${c.faction}` : ""}` : "主线倒计时";
      const actor = c.npc ? ` · 牵涉：${c.npc}` : "";
      const loc = c.location ? ` @${c.location}` : "";
      return `- [${tag}] ${c.title}${actor}${loc}：已过 ${c.elapsedDays}/${c.deadlineDays} 天（剩余 ${rem} 天）`;
    })
    .join("\n");
}

/**
 * Urgent Depth-1 reminders for world clocks near deadline (<= 3 days remaining) or freshly triggered.
 */
export function buildUrgentWorldClockStageLines(chatState) {
  const clocks = (chatState?.world?.clocks || []).filter(
    (c) => c && (c.scope === "world" || c.outcome === "world_event")
  );
  const lines = [];
  for (const c of clocks) {
    if (c.status === "active") {
      const rem = Math.max(0, (Number(c.deadlineDays) || 14) - (Number(c.elapsedDays) || 0));
      if (rem <= 3) {
        const tag = c.origin === "dynamic" ? `动态大事${c.faction ? `·${c.faction}` : ""}` : "主线倒计时";
        lines.push(
          `- [${tag}临近] 「${c.title}」仅剩 ${rem} 天（已过 ${c.elapsedDays}/${c.deadlineDays} 天）${c.location ? ` @${c.location}` : ""}：期限将近，局势逼近节点，请顺着人物处境与氛围细节自然带出时间紧迫感。`
        );
      }
    }
  }
  return lines;
}

/**
 * Build anti-resurrection + delayed reveal + active world countdown + scene traces directives for the main model.
 */
export function buildClockMainDirectives(chatState, opts = {}) {
  const world = chatState.world;
  const lines = [];
  const excludeWorldSet = new Set(Array.isArray(opts?.excludeWorldClockIds) ? opts.excludeWorldClockIds.filter(Boolean) : []);
  const safeFloor =
    opts?.currentFloor != null && Number.isSafeInteger(Number(opts.currentFloor)) ? Number(opts.currentFloor) : -1;

  const activeWorldClocks = (world.clocks || []).filter(
    (c) =>
      c &&
      (c.scope === "world" || c.outcome === "world_event") &&
      c.status === "active" &&
      !(c.id && excludeWorldSet.has(c.id))
  );
  if (activeWorldClocks.length) {
    lines.push("【进行中的世界命运钟（依剩余天数自然体现局势紧迫感）】");
    for (const c of activeWorldClocks) {
      const rem = Math.max(0, (Number(c.deadlineDays) || 14) - (Number(c.elapsedDays) || 0));
      const tag = c.origin === "dynamic" ? `动态大事${c.faction ? `·${c.faction}` : ""}` : "主线倒计时";
      const tension = rem <= 3 ? "（临近到期，空气已濒临节点）" : c.elapsedDays * 2 >= c.deadlineDays ? "（时间过半，暗流渐显）" : "";
      lines.push(`- [${tag}] ${c.title}${c.location ? `（@${c.location}）` : ""}：剩余 ${rem}/${c.deadlineDays} 天${tension}`);
    }
  }

  const worldTrends = Array.isArray(world.trends) ? world.trends : [];
  const triggeredWorldClocks = (world.clocks || []).filter((c) => {
    if (!c || (c.scope !== "world" && c.outcome !== "world_event") || c.status !== "triggered") return false;
    const hasTrendCopy =
      c.title &&
      worldTrends.some((t) => t && (t.title === c.title || String(t.content || "").includes(c.title)));
    if (hasTrendCopy) return false;
    const trFl = c.triggeredFloor != null && c.triggeredFloor !== "" ? Number(c.triggeredFloor) : NaN;
    if (Number.isSafeInteger(trFl) && trFl >= 0 && safeFloor >= 0 && safeFloor - trFl > 5) return false;
    if ((!Number.isSafeInteger(trFl) || trFl < 0) && c.revealed === true && safeFloor >= 8) return false;
    return true;
  });
  if (triggeredWorldClocks.length) {
    lines.push("【已到期的世界级大事件】");
    for (const c of triggeredWorldClocks) {
      lines.push(`- 🌍 ${c.title}${c.location ? `（@${c.location}）` : ""}：${c.deadlineDays} 天期限已到，大局已按该事件推进！`);
    }
  }

  const deadEntries = Object.entries(world.deceased || {});
  if (deadEntries.length) {
    lines.push("【已故人物铁律（严禁诈尸）】");
    for (const [name, info] of deadEntries) {
      const traceText =
        Array.isArray(info.traces) && info.traces.length
          ? ` 现场遗留痕迹：${info.traces.join("；")}。`
          : "";
      if (info.revealed) {
        lines.push(
          `- ${name} 已死亡（原因：${info.reason || "危机到期"}），严禁让其作为活人出场、对话或发消息。${traceText}`
        );
      } else {
        lines.push(
          `- ${name} 在幕后已于「${info.location || "原处"}」因「${info.reason || "长期无人干预"}」死亡，但主角**尚未得知**。严禁让其作为活人出现；只有当主角亲临现场、派人打听或触发相关线索时，再自然揭露死讯。${traceText}`
        );
      }
    }
  }

  const triggeredNonDead = (world.clocks || []).filter((c) => {
    if (!c || c.scope === "world" || c.outcome === "world_event" || c.status !== "triggered" || c.outcome === "dead") {
      return false;
    }
    if (!c.revealed) return true;
    const revFl = c.revealedFloor != null && c.revealedFloor !== "" ? Number(c.revealedFloor) : NaN;
    if (Number.isSafeInteger(revFl) && revFl >= 0 && safeFloor >= 0 && safeFloor - revFl > 3) return false;
    const curStateStr = String(chatState.npcs?.[c.npc]?.["当前状态"] || "");
    if (!Number.isSafeInteger(revFl) && c.title && curStateStr.includes(c.title)) return false;
    return true;
  });
  if (triggeredNonDead.length) {
    lines.push("【已触发的幕后变故】");
    for (const c of triggeredNonDead) {
      const meta = CLOCK_OUTCOMES[c.outcome] || CLOCK_OUTCOMES.missing;
      const visibility = c.revealed
        ? "主角已可感知此变故，请自然衔接。"
        : "主角暂未亲眼见到，严禁直接旁白剧透，等主角前往相关地点或联系对方时再揭晓。";
      lines.push(`- ${c.npc}（${c.location || "某处"}）：${meta.label}——${c.title}。${visibility}`);
    }
  }

  return lines.join("\n");
}
