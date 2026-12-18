import {
  ARBITER_MODES,
  ECHO_STAGES,
  ISOLATED_MODES,
  KEYS,
  MAX_ARCS,
  MAX_FLOOR_ROLL_VERSIONS,
  MAX_FLOOR_SNAPSHOTS,
  MAX_NPC_CIRCLES,
  MAX_RELATIONS,
  MAX_SUBJECTIVE_NOTES,
  NPC_ACTIVITY_MODES,
  NPC_BOND_KINDS,
  NPC_ENTITY_KINDS,
  NPC_STANCES,
  NPC_TIERS,
  REASONING_EFFORT_LEVELS,
  STAGE_INJECT_PACES,
  WB_PRESETS,
  WORLD_EVENT_PACES,
  WORLD_EVENT_STAGES,
  WORLD_EVENT_VISIBILITIES,
  WORLD_FLAVOR_DEFS,
  createBlankNpcCard,
  createDefaultSettings,
  createEmptyChatState
} from "./constants.js";
import { normalizeAliases } from "./text.js";
import { sanitizeRelProfile } from "./relationship.js";

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function sanitizeApiProfile(raw = {}, fallbackIdx = 0) {
  const src = raw && typeof raw === "object" ? raw : {};
  const id = String(src.id || `prof_${Date.now().toString(36)}_${fallbackIdx}`).trim();
  const model = String(src.model || "").trim();
  const apiurl = String(src.apiurl || "").trim();
  const name = String(src.name || model || apiurl || `配置 ${fallbackIdx + 1}`).trim();
  const temp = Number(src.temperature);
  const maxTok = Number(src.maxTokens);
  const timeout = Number(src.timeoutSec);
  const rawEffort = String(src.reasoningEffort || "default").trim().toLowerCase();
  const reasoningEffort = REASONING_EFFORT_LEVELS.includes(rawEffort) ? rawEffort : "default";
  return {
    id,
    name,
    apiurl,
    key: String(src.key || "").trim(),
    model,
    direct: src.direct !== false,
    temperature: Number.isFinite(temp) ? Math.max(0, Math.min(2, temp)) : 0.5,
    sendTemperature: src.sendTemperature !== false,
    reasoningEffort,
    extraBody: String(src.extraBody || "").trim(),
    maxTokens: Number.isFinite(maxTok) && maxTok > 0 ? Math.round(maxTok) : 4096,
    timeoutSec: Number.isFinite(timeout) ? Math.max(15, Math.min(300, Math.round(timeout))) : 180
  };
}

function mergeSettings(raw) {
  const base = createDefaultSettings();
  if (!raw || typeof raw !== "object") return base;
  const lwRaw = raw.livingWorld || {};
  const validFriction =
    lwRaw.worldFriction === "realistic" || lwRaw.worldFriction === "hardcore" ? lwRaw.worldFriction : "gentle";
  const validFreq =
    lwRaw.encounterFrequency === "off" ||
    lwRaw.encounterFrequency === "low" ||
    lwRaw.encounterFrequency === "high"
      ? lwRaw.encounterFrequency
      : "normal";
  const validArcIntensity =
    lwRaw.arcIntensity === "off" || lwRaw.arcIntensity === "lively" ? lwRaw.arcIntensity : "normal";
  const validPlayerRole = lwRaw.playerRole === "villain" ? "villain" : "auto";
  const validArbiterMode = ARBITER_MODES.includes(lwRaw.arbiterMode) ? lwRaw.arbiterMode : "off";
  const rawMaxDynClk = Number(lwRaw.maxDynamicWorldClocks);
  const maxDynamicWorldClocks = Number.isFinite(rawMaxDynClk)
    ? Math.max(0, Math.min(5, Math.round(rawMaxDynClk)))
    : base.livingWorld.maxDynamicWorldClocks;
  const rawDepth = Number(lwRaw.stageInjectDepth);
  const stageInjectDepth = Number.isFinite(rawDepth) ? Math.max(0, Math.min(5, Math.round(rawDepth))) : 1;
  const stageInjectRole = lwRaw.stageInjectRole === "user" ? "user" : "system";
  const rawInterval = Number(raw.autoUpdateInterval);
  const autoUpdateInterval = Number.isFinite(rawInterval) ? Math.max(1, Math.min(5, Math.round(rawInterval))) : 1;

  const profiles = Array.isArray(raw.apiProfiles)
    ? raw.apiProfiles.filter((p) => p && typeof p === "object").map((p, idx) => sanitizeApiProfile(p, idx))
    : [];
  const activeId = String(raw.activeApiProfileId || "").trim();
  const activeApiProfileId = profiles.some((p) => p.id === activeId) ? activeId : "";
  const rawApiEffort = String(raw.api?.reasoningEffort || "default").trim().toLowerCase();
  const validApiEffort = REASONING_EFFORT_LEVELS.includes(rawApiEffort) ? rawApiEffort : "default";
  const validIsolatedMode = ISOLATED_MODES.includes(lwRaw.isolatedMode)
    ? lwRaw.isolatedMode
    : lwRaw.isolatedNpcCalls === true
      ? "all"
      : "off";
  const rawIsolatedMax = Number(lwRaw.isolatedMaxNpcs);
  const isolatedMaxNpcs = Number.isFinite(rawIsolatedMax)
    ? Math.max(1, Math.min(10, Math.round(rawIsolatedMax)))
    : base.livingWorld.isolatedMaxNpcs;
  const validFlavorSet = new Set(WORLD_FLAVOR_DEFS.map((f) => f.key));
  const worldFlavors = Array.isArray(lwRaw.worldFlavors)
    ? Array.from(new Set(lwRaw.worldFlavors.map((x) => String(x || "").trim()).filter((x) => validFlavorSet.has(x)))).slice(0, 2)
    : [];
  const rawMaxSubCalls = Number(raw.cost?.maxSubApiCallsPerTurn);
  const maxSubApiCallsPerTurn = Number.isFinite(rawMaxSubCalls)
    ? Math.max(0, Math.min(20, Math.round(rawMaxSubCalls)))
    : base.cost.maxSubApiCallsPerTurn;
  const validEventPace = WORLD_EVENT_PACES.includes(lwRaw.worldEventPace) ? lwRaw.worldEventPace : "normal";
  const validStagePace = STAGE_INJECT_PACES.includes(lwRaw.stageInjectPace)
    ? lwRaw.stageInjectPace
    : lwRaw.stageInjectEnabled === false
      ? "off"
      : "normal";
  const rawMaxEvents = Number(lwRaw.maxActiveWorldEvents);
  const maxActiveWorldEvents = Number.isFinite(rawMaxEvents)
    ? Math.max(1, Math.min(5, Math.round(rawMaxEvents)))
    : base.livingWorld.maxActiveWorldEvents;

  return {
    ...base,
    ...raw,
    showOrbPulse: raw.showOrbPulse !== false,
    autoUpdateInterval,
    apiProfiles: profiles,
    activeApiProfileId,
    api: {
      ...base.api,
      ...(raw.api || {}),
      sendTemperature: raw.api?.sendTemperature !== false,
      reasoningEffort: validApiEffort,
      extraBody: String(raw.api?.extraBody || "").trim()
    },
    worldbook: {
      ...base.worldbook,
      ...(raw.worldbook || {}),
      excludeKeywords: Array.isArray(raw.worldbook?.excludeKeywords)
        ? raw.worldbook.excludeKeywords
        : base.worldbook.excludeKeywords,
      customFields: Array.isArray(raw.worldbook?.customFields) && raw.worldbook.customFields.length
        ? raw.worldbook.customFields
        : [...WB_PRESETS.full]
    },
    livingWorld: {
      ...base.livingWorld,
      ...lwRaw,
      enabled: lwRaw.enabled !== false,
      worldTrendsEnabled: lwRaw.worldTrendsEnabled !== false,
      worldEventsEnabled: lwRaw.worldEventsEnabled !== false,
      worldEventPace: validEventPace,
      maxActiveWorldEvents,
      stageInjectEnabled: lwRaw.stageInjectEnabled !== false && validStagePace !== "off",
      stageInjectPace: validStagePace,
      stageInjectDepth,
      stageInjectRole,
      npcInteractionsEnabled: lwRaw.npcInteractionsEnabled !== false,
      arcIntensity: validArcIntensity,
      encounterFrequency: validFreq,
      worldFriction: validFriction,
      playerRole: validPlayerRole,
      proseSurfacingEnabled: lwRaw.proseSurfacingEnabled !== false,
      arbiterMode: validArbiterMode,
      maxDynamicWorldClocks,
      isolatedMode: validIsolatedMode,
      isolatedNpcCalls: validIsolatedMode !== "off",
      isolatedMaxNpcs,
      worldFlavors,
      breezeEnabled: lwRaw.breezeEnabled !== false,
      subjectiveMemoryEnabled: lwRaw.subjectiveMemoryEnabled !== false,
      naturalLeaveEnabled: lwRaw.naturalLeaveEnabled !== false,
      echoesEnabled: lwRaw.echoesEnabled !== false,
      detailStatusFields: lwRaw.detailStatusFields === true
    },
    cost: {
      ...base.cost,
      ...(raw.cost || {}),
      maxSubApiCallsPerTurn,
      maxNpcsPerUpdate: Number.isFinite(Number(raw.cost?.maxNpcsPerUpdate))
        ? Math.max(0, Math.min(20, Math.round(Number(raw.cost.maxNpcsPerUpdate))))
        : base.cost.maxNpcsPerUpdate
    },
    customSegments: Array.isArray(raw.customSegments) ? raw.customSegments : []
  };
}

const EMPTY_CARD_SENTINEL_RE = /^(无|没有|暂无|已清空|已解决|已放弃|已暴露|已恢复|痊愈|无伤)$/i;

export function normalizeSubjectiveNotes(rawList, { storyTime = "", floor = 0 } = {}) {
  const arr = Array.isArray(rawList)
    ? rawList
    : typeof rawList === "string" && rawList.trim()
      ? rawList.split(/\n+/)
      : [];
  const out = [];
  const seen = new Set();
  const safeFloor = Number.isSafeInteger(Number(floor)) ? Number(floor) : 0;
  for (const item of arr) {
    let rawText = "";
    let core = false;
    let itemFloor = safeFloor;
    let itemTime = String(storyTime || "").trim();
    if (typeof item === "string") {
      rawText = item;
    } else if (item && typeof item === "object") {
      rawText = String(item.text || item["内容"] || "");
      core = Boolean(item.core || item["核心"]);
      if (Number.isSafeInteger(Number(item.floor))) itemFloor = Number(item.floor);
      if (typeof item.storyTime === "string" && item.storyTime.trim()) itemTime = item.storyTime.trim();
    }
    let clean = rawText.trim().replace(/^[-•\d.)、\s]+/, "").trim();
    if (clean.startsWith("★") || clean.startsWith("⭐")) {
      core = true;
      clean = clean.replace(/^[★⭐\s]+/, "").trim();
    }
    if (!clean || EMPTY_CARD_SENTINEL_RE.test(clean)) continue;
    clean = clean.slice(0, 48);
    const sig = clean.toLowerCase();
    const existingIdx = seen.has(sig) ? out.findIndex((x) => x.text.toLowerCase() === sig) : -1;
    if (existingIdx >= 0) {
      if (core) out[existingIdx].core = true;
      continue;
    }
    seen.add(sig);
    out.push({ text: clean, core, floor: itemFloor, storyTime: itemTime });
  }
  while (out.length > MAX_SUBJECTIVE_NOTES) {
    const dropIdx = out.findIndex((n) => !n.core);
    out.splice(dropIdx >= 0 ? dropIdx : 0, 1);
  }
  return out;
}

export function normalizeNpcCircles(rawList) {
  const arr = Array.isArray(rawList)
    ? rawList
    : typeof rawList === "string" && rawList.trim()
      ? rawList.split(/[,，、;；|\n]+/)
      : [];
  const out = [];
  const seen = new Set();
  for (const item of arr) {
    const clean = String(item || "").trim().slice(0, 12);
    if (!clean || EMPTY_CARD_SENTINEL_RE.test(clean)) continue;
    const sig = clean.toLowerCase();
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(clean);
    if (out.length >= MAX_NPC_CIRCLES) break;
  }
  return out;
}

/**
 * Sanitize an NPC card (strips legacy physio/romance bloat during migration or model merge).
 */
export function sanitizeNpcCard(name, raw = {}) {
  const card = createBlankNpcCard();
  const src = raw && typeof raw === "object" ? raw : {};
  const strFields = [
    "身份锚点", "位置", "当前在做", "当前状态", "生活状态",
    "心事", "藏起来的打算", "当前目标", "接下来想做", "近期关键事件",
    "衣物/随身物", "伤势/体力"
  ];
  for (const k of strFields) {
    if (src[k] != null) {
      const cleaned = String(src[k]).trim();
      card[k] = (k === "藏起来的打算" || k === "伤势/体力") && EMPTY_CARD_SENTINEL_RE.test(cleaned) ? "" : cleaned;
    }
  }
  const rawStance = String(src["对主角立场"] || src["对主角态度"] || src.stance || "").trim();
  card["对主角立场"] = NPC_STANCES.includes(rawStance) ? rawStance : "";
  const rawBondKind = String(src["关系性质"] || src.bondKind || "").trim();
  card["关系性质"] = NPC_BOND_KINDS.includes(rawBondKind) ? rawBondKind : "";
  if (src.bondKindLocked) card.bondKindLocked = true;
  const rawActivityMode = String(src["活动模式"] || src.activityMode || "").trim();
  card["活动模式"] = NPC_ACTIVITY_MODES.includes(rawActivityMode) ? rawActivityMode : "";
  if (src.activityModeLocked) card.activityModeLocked = true;
  if (src.stanceSoftenStreak != null && Number.isFinite(Number(src.stanceSoftenStreak)) && Number(src.stanceSoftenStreak) > 0) {
    card.stanceSoftenStreak = Math.max(0, Math.round(Number(src.stanceSoftenStreak)));
  }
  const extraAliases = [];
  if (src["曾用名"]) extraAliases.push(String(src["曾用名"]));
  if (Array.isArray(src.aliases)) extraAliases.push(...src.aliases);
  if (Array.isArray(src["别名"])) extraAliases.push(...src["别名"]);
  card.aliases = normalizeAliases(extraAliases, name);
  card.tracked = src.tracked !== false;
  const rawTier = String(src.tier || "").trim();
  card.tier = NPC_TIERS.includes(rawTier) ? rawTier : "normal";
  card.tierLocked = Boolean(src.tierLocked);
  const rawEntityKind = String(src.entityKind || "").trim();
  if (
    rawEntityKind === "animal" ||
    src["动物伙伴"] === true ||
    String(src["角色类型"] || "").trim() === "动物"
  ) {
    card.entityKind = "animal";
  } else {
    card.entityKind = NPC_ENTITY_KINDS.includes(rawEntityKind) ? rawEntityKind : "normal";
  }
  if (src.entityKindLocked) card.entityKindLocked = true;
  if (src.lastUpdatedFloor != null && Number.isSafeInteger(Number(src.lastUpdatedFloor))) {
    card.lastUpdatedFloor = Number(src.lastUpdatedFloor);
  }

  if (Array.isArray(src["未完成事项"])) {
    card["未完成事项"] = src["未完成事项"]
      .filter((x) => x && typeof x === "object" && (x["内容"] || x.content))
      .slice(-12)
      .map((x, idx) => ({
        编号: String(x["编号"] || idx + 1),
        状态: String(x["状态"] || "进行中"),
        时间: String(x["时间"] || ""),
        内容: String(x["内容"] || x.content || "").trim(),
        结果: String(x["结果"] || "").trim()
      }));
  }
  card["主观小记"] = normalizeSubjectiveNotes(src["主观小记"]);
  card["圈子"] = normalizeNpcCircles(src["圈子"]);
  if (typeof src.stanceShiftHint === "string" && src.stanceShiftHint.trim()) {
    card.stanceShiftHint = src.stanceShiftHint.trim().slice(0, 40);
  }

  if (src.lastSeenFloor != null && Number.isSafeInteger(Number(src.lastSeenFloor))) {
    card.lastSeenFloor = Number(src.lastSeenFloor);
  }
  if (typeof src.lastSeenTime === "string" && src.lastSeenTime.trim()) {
    card.lastSeenTime = src.lastSeenTime.trim();
  }
  if (src.leaveSnapshot && typeof src.leaveSnapshot === "object") {
    const snap = src.leaveSnapshot;
    card.leaveSnapshot = {
      floor: Number.isSafeInteger(Number(snap.floor)) ? Number(snap.floor) : -1,
      storyTime: String(snap.storyTime || "").trim(),
      位置: String(snap["位置"] || "").trim(),
      当前状态: String(snap["当前状态"] || "").trim(),
      "衣物/随身物": String(snap["衣物/随身物"] || "").trim(),
      "伤势/体力": String(snap["伤势/体力"] || "").trim(),
      未完成数: Math.max(0, Math.round(Number(snap["未完成数"]) || 0))
    };
  }
  if (src.bondScore != null && Number.isFinite(Number(src.bondScore)) && Number(src.bondScore) > 0) {
    card.bondScore = Math.max(0, Math.min(100, Math.round(Number(src.bondScore))));
  }
  if (src.intimateTurns != null && Number.isFinite(Number(src.intimateTurns)) && Number(src.intimateTurns) > 0) {
    card.intimateTurns = Math.max(0, Math.round(Number(src.intimateTurns)));
  }
  if (src.hostilityScore != null && Number.isFinite(Number(src.hostilityScore)) && Number(src.hostilityScore) > 0) {
    card.hostilityScore = Math.max(0, Math.min(100, Math.round(Number(src.hostilityScore))));
  }
  if (src.bossPressure != null && Number.isFinite(Number(src.bossPressure)) && Number(src.bossPressure) > 0) {
    card.bossPressure = Math.max(0, Math.min(100, Math.round(Number(src.bossPressure))));
  }
  if (src.bossLastDispatchFloor != null && Number.isSafeInteger(Number(src.bossLastDispatchFloor))) {
    card.bossLastDispatchFloor = Number(src.bossLastDispatchFloor);
  }
  if (src.bossPeakFloor != null && Number.isSafeInteger(Number(src.bossPeakFloor))) {
    card.bossPeakFloor = Number(src.bossPeakFloor);
  }
  if (src.seekingSinceFloor != null && Number.isSafeInteger(Number(src.seekingSinceFloor))) {
    card.seekingSinceFloor = Number(src.seekingSinceFloor);
  }
  if (src.userEditedAtFloor != null && Number.isSafeInteger(Number(src.userEditedAtFloor)) && Number(src.userEditedAtFloor) >= 0) {
    card.userEditedAtFloor = Number(src.userEditedAtFloor);
  }
  if (Array.isArray(src.userEditedFields) && src.userEditedFields.length) {
    const deduped = [];
    for (const f of src.userEditedFields) {
      const clean = String(f || "").trim();
      if (clean && !deduped.includes(clean)) deduped.push(clean);
      if (deduped.length >= 10) break;
    }
    if (deduped.length) card.userEditedFields = deduped;
  }
  if (typeof src.playerDirective === "string" && src.playerDirective.trim()) {
    card.playerDirective = src.playerDirective.trim().slice(0, 240);
  }
  if (src.relProfile && typeof src.relProfile === "object") {
    card.relProfile = sanitizeRelProfile(src.relProfile);
  }
  return card;
}

/**
 * Load global v4 settings; on first launch perform one-way non-destructive migration from legacy 3.6 Bifa.
 */
export function loadSettings(host) {
  const saved = host.storage.readGlobal(KEYS.SETTINGS);
  if (saved && typeof saved === "object") {
    return mergeSettings(saved);
  }

  const settings = createDefaultSettings();
  const legacy = host.storage.readLegacyGlobal?.();
  if (legacy && (legacy.bifaSettings || legacy.npcLifeSettings)) {
    const bf = legacy.bifaSettings || {};
    const nl = legacy.npcLifeSettings || {};
    const api = bf["接口"] || {};

    if (api.apiurl) settings.api.apiurl = String(api.apiurl).trim();
    if (api.key) settings.api.key = String(api.key).trim();
    if (api.model) settings.api.model = String(api.model).trim();
    if (typeof api["直连"] === "boolean") settings.api.direct = api["直连"];
    if (Number.isFinite(Number(api["温度"]))) settings.api.temperature = Number(api["温度"]);
    if (Number.isFinite(Number(api["最大令牌"])) && Number(api["最大令牌"]) > 0) {
      settings.api.maxTokens = Number(api["最大令牌"]);
    }

    const legacySegs = Array.isArray(bf["提示词"]?.["自定义段"])
      ? bf["提示词"]["自定义段"]
      : Array.isArray(bf["自定义段"])
        ? bf["自定义段"]
        : [];
    if (legacySegs.length) {
      settings.customSegments = legacySegs
        .filter((s) => s && typeof s === "object" && (s["内容"] || s.content))
        .map((s, idx) => ({
          id: String(s.id || `seg_${idx + 1}`),
          name: String(s["名称"] || s.name || `自定义段 ${idx + 1}`),
          role: String(s.role || s["角色"] || "system"),
          position: String(s["锚点"] || s["位置"] || s.position || "最前"),
          enabled: s["启用"] !== false && s.enabled !== false,
          content: String(s["内容"] || s.content || "")
        }));
    }

    if (bf["更新"]?.["世界书写入"] === "角色卡主世界书") settings.worldbook.writeTarget = "primary";
    else if (bf["更新"]?.["世界书写入"] === "关闭") settings.worldbook.writeTarget = "off";
    else settings.worldbook.writeTarget = "chat";
    if (typeof bf["更新"]?.["预填充"] === "boolean") settings.prefillJson = bf["更新"]["预填充"];

    if (typeof nl.enabled === "boolean") settings.enabled = nl.enabled;
    if (typeof nl.compactPrompt === "boolean") settings.compactPrompt = nl.compactPrompt;
    if (typeof nl.isolatedNpcCalls === "boolean") {
      settings.livingWorld.isolatedNpcCalls = nl.isolatedNpcCalls;
      if (nl.isolatedNpcCalls) settings.livingWorld.isolatedMode = "all";
    }
    if (Number.isFinite(Number(nl.isolatedMaxNpcs))) {
      settings.livingWorld.isolatedMaxNpcs = Math.max(1, Math.min(10, Math.round(Number(nl.isolatedMaxNpcs))));
    }
    if (typeof nl.fateClocks === "boolean") settings.livingWorld.fateClocks = nl.fateClocks;
    if (typeof nl.godView === "boolean") settings.livingWorld.godView = nl.godView;
    if (typeof nl.autoScanWorldbook === "boolean") settings.livingWorld.autoScanWorldbook = nl.autoScanWorldbook;
    if (Number.isFinite(Number(nl.maxSubApiCallsPerTurn))) {
      settings.cost.maxSubApiCallsPerTurn = Math.max(0, Math.min(20, Math.round(Number(nl.maxSubApiCallsPerTurn))));
    }
    if (Number.isFinite(Number(nl.worldbookCharCap))) {
      settings.cost.worldbookCharCap = Math.max(1000, Math.min(30000, Number(nl.worldbookCharCap)));
    }
    if (typeof nl.tokenSlimMode === "boolean") settings.cost.tokenSlimMode = nl.tokenSlimMode;

    settings._migratedFromLegacy = true;
    saveSettings(host, settings);
  }
  return settings;
}

export function saveSettings(host, settings) {
  const merged = mergeSettings(settings);
  host.storage.writeGlobal(KEYS.SETTINGS, merged);
  return merged;
}

/**
 * Normalize a world event / trend entry while remaining 100% compatible with legacy world.trends saves.
 */
export function normalizeWorldTrend(raw = {}, { storyTime = "", floor = 0 } = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const safeFloor = Number.isSafeInteger(Number(floor)) ? Number(floor) : 0;
  const rawStatus = String(src.status || src["状态"] || "").trim().toLowerCase();
  const status = rawStatus === "settled" || rawStatus === "已平息" || rawStatus === "done" ? "settled" : "active";
  const content = String(src.content || src["进展"] || src["内容"] || "").trim().slice(0, 120);
  let title = String(src.title || src["标题"] || "").trim().slice(0, 24);
  if (!title && content) {
    title = content.replace(/[，。！？；：、\s]+$/, "").slice(0, 16);
  }
  const location = String(src.location || src["地点"] || "全域").trim() || "全域";
  const rawStage = String(src.stage || src["阶段"] || "").trim();
  const stage = WORLD_EVENT_STAGES.includes(rawStage)
    ? rawStage
    : status === "settled"
      ? "尾声"
      : "发酵";
  const rawVis = String(src.visibility || src["可见"] || src["可见度"] || "").trim();
  const rawScope = String(src.scope || src["范围"] || "").trim();
  const visibility = WORLD_EVENT_VISIBILITIES.includes(rawVis)
    ? rawVis
    : rawScope === "传闻"
      ? "传闻"
      : stage === "萌芽" && rawScope !== "公开"
        ? "暗流"
        : "公开";
  const scope = visibility === "公开" ? "公开" : "传闻";
  const rawOrigin = String(src.origin || src["来源"] || "").trim();
  const origin = ["prose", "near", "distant", "npc", "clock", "manual"].includes(rawOrigin) ? rawOrigin : "prose";
  const rawInvolved = Array.isArray(src.involvedNpcs)
    ? src.involvedNpcs
    : Array.isArray(src["涉事"])
      ? src["涉事"]
      : [];
  const involvedNpcs = Array.from(new Set(rawInvolved.map((n) => String(n || "").trim()).filter(Boolean))).slice(0, 3);
  const fallout = String(src.fallout || src["余波"] || "").trim().slice(0, 80);

  return {
    id: String(src.id || `tr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`),
    title,
    location,
    content,
    stage,
    visibility,
    scope,
    origin,
    involvedNpcs,
    fallout,
    status,
    stageRounds: Math.max(0, Math.round(Number(src.stageRounds) || 0)),
    lastStageFloor: Number.isSafeInteger(Number(src.lastStageFloor)) ? Number(src.lastStageFloor) : safeFloor,
    createdFloor: Number.isSafeInteger(Number(src.createdFloor)) ? Number(src.createdFloor) : safeFloor,
    settledFloor:
      status === "settled"
        ? Number.isSafeInteger(Number(src.settledFloor))
          ? Number(src.settledFloor)
          : safeFloor
        : -1,
    storyTime: String(src.storyTime || storyTime || "").trim(),
    createdAt: Number(src.createdAt) || Date.now()
  };
}

/**
 * Normalize a delayed causal echo ("world") or triggerable psychological imprint ("npc").
 */
export function normalizeEcho(raw = {}, { storyTime = "", floor = 0 } = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const safeFloor = Number.isSafeInteger(Number(floor)) ? Number(floor) : 0;
  const rawKind = String(src.kind || src["类"] || "").trim().toLowerCase();
  const rawOwner = String(src.owner || src["主"] || "").trim();
  const kind = rawKind === "npc" && rawOwner ? "npc" : "world";
  const owner = kind === "npc" ? rawOwner : "";

  const originCause = String(src.originCause || src["因"] || "").trim().slice(0, 48);
  const currentForm = (String(src.currentForm || src["态"] || "").trim() || originCause).slice(0, 56);
  const finalOrigin = originCause || currentForm.slice(0, 48);

  const rawStage = String(src.stage || "").trim().toLowerCase();
  const stage = ECHO_STAGES.includes(rawStage) ? rawStage : "dormant";
  const createdFloor = Number.isSafeInteger(Number(src.createdFloor)) ? Number(src.createdFloor) : safeFloor;
  const readyFloor = Number.isSafeInteger(Number(src.readyFloor)) ? Number(src.readyFloor) : createdFloor + 5;
  const lastTriggeredFloor = Number.isSafeInteger(Number(src.lastTriggeredFloor)) ? Number(src.lastTriggeredFloor) : -1;
  const triggerCount = Math.max(0, Math.round(Number(src.triggerCount) || 0));
  const revealed =
    stage === "surfaced" || stage === "healed" || stage === "resolved" ? true : Boolean(src.revealed);

  const rawTriggers = Array.isArray(src.triggers)
    ? src.triggers
    : Array.isArray(src["钥"])
      ? src["钥"]
      : typeof (src.triggers || src["钥"]) === "string"
        ? String(src.triggers || src["钥"]).split(/[,，、;；\s]+/)
        : [];
  const triggers = Array.from(
    new Set(rawTriggers.map((t) => String(t || "").trim().slice(0, 10)).filter((t) => t.length >= 2))
  ).slice(0, 4);

  const evolutionLog = Array.isArray(src.evolutionLog)
    ? src.evolutionLog.map((x) => String(x || "").trim().slice(0, 64)).filter(Boolean).slice(-4)
    : [];

  return {
    id: String(src.id || `ec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`),
    kind,
    owner,
    originCause: finalOrigin,
    currentForm,
    evolutionLog,
    triggers,
    location: String(src.location || src["地"] || "").trim().slice(0, 24),
    stage,
    createdFloor,
    readyFloor,
    lastTriggeredFloor,
    triggerCount,
    revealed,
    storyTime: String(src.storyTime || storyTime || "").trim(),
    createdAt: Number(src.createdAt) || Date.now()
  };
}

export function normalizeChatState(raw) {
  const base = createEmptyChatState();
  if (!raw || typeof raw !== "object") return base;
  const npcs = {};
  if (raw.npcs && typeof raw.npcs === "object") {
    for (const [name, card] of Object.entries(raw.npcs)) {
      const cleanName = String(name || "").trim();
      if (!cleanName) continue;
      npcs[cleanName] = sanitizeNpcCard(cleanName, card);
    }
  }
  const w = raw.world && typeof raw.world === "object" ? raw.world : {};
  const em = w.encounterMeta && typeof w.encounterMeta === "object" ? w.encounterMeta : {};
  const cleanCooldowns = {};
  if (em.cooldowns && typeof em.cooldowns === "object") {
    for (const [k, v] of Object.entries(em.cooldowns)) {
      if (k && Number.isFinite(Number(v))) cleanCooldowns[k] = Number(v);
    }
  }
  const cleanStreak = {};
  if (em.inSceneStreak && typeof em.inSceneStreak === "object") {
    for (const [k, v] of Object.entries(em.inSceneStreak)) {
      if (k && Number.isFinite(Number(v)) && Number(v) > 0) {
        cleanStreak[k] = Math.max(1, Math.round(Number(v)));
      }
    }
  }
  const cleanSecretRepeat = {};
  if (em.secretRepeat && typeof em.secretRepeat === "object") {
    for (const [k, v] of Object.entries(em.secretRepeat)) {
      if (k && v && typeof v === "object" && v.hash) {
        cleanSecretRepeat[k] = {
          hash: String(v.hash),
          count: Math.max(1, Math.round(Number(v.count) || 1))
        };
      }
    }
  }
  const cleanMindRepeat = {};
  if (em.mindRepeat && typeof em.mindRepeat === "object") {
    for (const [k, v] of Object.entries(em.mindRepeat)) {
      if (k && v && typeof v === "object" && v.hash) {
        cleanMindRepeat[k] = {
          hash: String(v.hash),
          count: Math.max(1, Math.round(Number(v.count) || 1))
        };
      }
    }
  }
  return {
    ...base,
    storyTime: String(raw.storyTime || ""),
    playerLocation: String(raw.playerLocation || "").trim(),
    playerAliases: Array.isArray(raw.playerAliases)
      ? Array.from(new Set(raw.playerAliases.map((x) => String(x || "").trim()).filter((x) => x.length >= 2))).slice(0, 12)
      : [],
    lastProcessedFloor: Number.isFinite(Number(raw.lastProcessedFloor)) ? Number(raw.lastProcessedFloor) : -1,
    lastProcessedSwipe: Number.isSafeInteger(Number(raw.lastProcessedSwipe)) ? Number(raw.lastProcessedSwipe) : -1,
    lastProcessedHash: String(raw.lastProcessedHash || ""),
    updateCount: Number(raw.updateCount) || 0,
    lastUpdateAt: Number(raw.lastUpdateAt) || 0,
    snapshotFloors: Array.isArray(raw.snapshotFloors)
      ? raw.snapshotFloors.filter((x) => Number.isSafeInteger(x))
      : [],
    npcs,
    world: {
      ledger: {
        knows: Array.isArray(w.ledger?.knows) ? w.ledger.knows : [],
        events: Array.isArray(w.ledger?.events) ? w.ledger.events : []
      },
      rumors: Array.isArray(w.rumors) ? w.rumors.filter((r) => r && typeof r === "object") : [],
      queue: Array.isArray(w.queue) ? w.queue : [],
      trends: Array.isArray(w.trends)
        ? w.trends.map((t) => normalizeWorldTrend(t)).filter((t) => t.content)
        : [],
      worldEventMeta: {
        lastCreateFloor: Number.isSafeInteger(Number(w.worldEventMeta?.lastCreateFloor))
          ? Number(w.worldEventMeta.lastCreateFloor)
          : -1,
        recentSeeds: Array.isArray(w.worldEventMeta?.recentSeeds)
          ? Array.from(new Set(w.worldEventMeta.recentSeeds.map((x) => String(x || "").trim()).filter(Boolean))).slice(-10)
          : [],
        quietTurns: Math.max(0, Math.round(Number(w.worldEventMeta?.quietTurns) || 0))
      },
      interactions: Array.isArray(w.interactions)
        ? w.interactions
            .filter((it) => it && typeof it === "object" && Array.isArray(it.npcs) && it.npcs.length >= 2 && it.summary)
            .map((it) => ({
              id: String(it.id || `ix_${Date.now().toString(36)}`),
              kind: String(it.kind || "互动").trim().slice(0, 8) || "互动",
              npcs: Array.from(new Set(it.npcs.map((n) => String(n || "").trim()).filter(Boolean))),
              location: String(it.location || "").trim(),
              summary: String(it.summary || "").trim(),
              fallout: String(it.fallout || "").trim(),
              surfacedBy: Array.isArray(it.surfacedBy)
                ? Array.from(new Set(it.surfacedBy.map((n) => String(n || "").trim()).filter(Boolean)))
                : [],
              visibility: it.visibility === "oneway" ? "oneway" : "mutual",
              awareNpcs: Array.isArray(it.awareNpcs)
                ? Array.from(new Set(it.awareNpcs.map((n) => String(n || "").trim()).filter(Boolean)))
                : [],
              storyTime: String(it.storyTime || "").trim(),
              createdAt: Number(it.createdAt) || Date.now()
            }))
        : [],
      relations: Array.isArray(w.relations)
        ? w.relations
            .filter((r) => r && typeof r === "object" && Array.isArray(r.npcs) && r.npcs.length >= 2)
            .slice(0, MAX_RELATIONS)
            .map((r) => {
              const pair = Array.from(new Set(r.npcs.map((n) => String(n || "").trim()).filter(Boolean))).slice(0, 2);
              return pair.length >= 2
                ? {
                    id: String(r.id || `rel_${Date.now().toString(36)}`),
                    npcs: pair,
                    tag: String(r.tag || "关联").trim().slice(0, 12) || "关联",
                    note: String(r.note || "").trim().slice(0, 160),
                    secretTo: String(r.secretTo || "").trim(),
                    updatedFloor: Number.isSafeInteger(Number(r.updatedFloor)) ? Number(r.updatedFloor) : -1,
                    storyTime: String(r.storyTime || "").trim()
                  }
                : null;
            })
            .filter(Boolean)
        : [],
      clocks: Array.isArray(w.clocks)
        ? w.clocks
            .filter((c) => c && typeof c === "object" && (c.title || c.npc))
            .map((c) => ({
              ...c,
              scope: c.scope === "world" || c.outcome === "world_event" ? "world" : "npc",
              origin: c.origin === "dynamic" ? "dynamic" : "main",
              faction: ["正义", "中立", "反派"].includes(c.faction) ? c.faction : ""
            }))
        : [],
      echoes: Array.isArray(w.echoes)
        ? w.echoes.map((e) => normalizeEcho(e)).filter((e) => e.originCause && e.currentForm)
        : [],
      deletedEchoSigs: Array.isArray(w.deletedEchoSigs)
        ? Array.from(new Set(w.deletedEchoSigs.map((x) => String(x || "").trim().slice(0, 48)).filter(Boolean))).slice(-16)
        : [],
      deceased: w.deceased && typeof w.deceased === "object" ? w.deceased : {},
      clockScanHashes: Array.isArray(w.clockScanHashes) ? w.clockScanHashes : [],
      lastStoryDate: String(w.lastStoryDate || ""),
      lastStoryDayNum: Math.max(0, Math.round(Number(w.lastStoryDayNum) || 0)),
      arbiterMeta: {
        lastRunFloor: Number.isSafeInteger(Number(w.arbiterMeta?.lastRunFloor)) ? Number(w.arbiterMeta.lastRunFloor) : -1,
        lastSummary: String(w.arbiterMeta?.lastSummary || "").trim().slice(0, 180),
        runCount: Math.max(0, Math.round(Number(w.arbiterMeta?.runCount) || 0))
      },
      encounterMeta: {
        pinnedNpc: String(em.pinnedNpc || "").trim(),
        blockedNpcs: Array.isArray(em.blockedNpcs)
          ? Array.from(new Set(em.blockedNpcs.map((n) => String(n || "").trim()).filter(Boolean)))
          : [],
        cooldowns: cleanCooldowns,
        inSceneStreak: cleanStreak,
        lastInScene: Array.isArray(em.lastInScene)
          ? Array.from(new Set(em.lastInScene.map((n) => String(n || "").trim()).filter(Boolean)))
          : [],
        lastInSceneFloor: Number.isSafeInteger(Number(em.lastInSceneFloor)) ? Number(em.lastInSceneFloor) : -1,
        secretRepeat: cleanSecretRepeat,
        mindRepeat: cleanMindRepeat,
        lastGlobalEncounterFloor: Number.isSafeInteger(Number(em.lastGlobalEncounterFloor))
          ? Number(em.lastGlobalEncounterFloor)
          : -1,
        lastAmbientSurfaceFloor: Number.isSafeInteger(Number(em.lastAmbientSurfaceFloor))
          ? Number(em.lastAmbientSurfaceFloor)
          : -1,
        surfacedRumorIds: Array.isArray(em.surfacedRumorIds)
          ? Array.from(new Set(em.surfacedRumorIds.map((x) => String(x || "").trim()).filter(Boolean))).slice(-40)
          : [],
        surfacedOutreachIds: Array.isArray(em.surfacedOutreachIds)
          ? Array.from(new Set(em.surfacedOutreachIds.map((x) => String(x || "").trim()).filter(Boolean))).slice(-30)
          : [],
        surfacedEventIds: Array.isArray(em.surfacedEventIds)
          ? Array.from(new Set(em.surfacedEventIds.map((x) => String(x || "").trim()).filter(Boolean))).slice(-40)
          : []
      },
      arcs: Array.isArray(w.arcs)
        ? w.arcs
            .filter((a) => a && typeof a === "object" && (a.npc || a.title))
            .slice(0, MAX_ARCS)
            .map((a) => ({
              id: String(a.id || `arc_${Date.now().toString(36)}`),
              npc: String(a.npc || "").trim(),
              partner: String(a.partner || "").trim(),
              title: String(a.title || "").trim(),
              motif: String(a.motif || "").trim(),
              status: a.status === "done" || a.status === "handover" ? a.status : "active",
              step: Math.max(1, Math.min(6, Math.round(Number(a.step) || 1))),
              totalSteps: Math.max(2, Math.min(4, Math.round(Number(a.totalSteps) || 3))),
              outcomeTone: String(a.outcomeTone || "").trim(),
              lastBeatSummary: String(a.lastBeatSummary || "").trim(),
              fallout: String(a.fallout || "").trim(),
              location: String(a.location || "").trim(),
              surfacedOnStage: Boolean(a.surfacedOnStage),
              surfaceCount: Math.max(0, Math.round(Number(a.surfaceCount) || 0)),
              completedFloor: Number.isSafeInteger(Number(a.completedFloor)) ? Number(a.completedFloor) : -1,
              outreachSent: Boolean(a.outreachSent),
              startedFloor: Number.isSafeInteger(Number(a.startedFloor)) ? Number(a.startedFloor) : -1,
              lastStepFloor: Number.isSafeInteger(Number(a.lastStepFloor)) ? Number(a.lastStepFloor) : -1,
              lastStoryTime: String(a.lastStoryTime || "").trim()
            }))
        : [],
      arcMeta: (() => {
        const am = w.arcMeta && typeof w.arcMeta === "object" ? w.arcMeta : {};
        const cleanTitles = {};
        if (am.npcRecentTitles && typeof am.npcRecentTitles === "object") {
          for (const [k, list] of Object.entries(am.npcRecentTitles)) {
            if (!k || !Array.isArray(list)) continue;
            cleanTitles[k] = list.map((x) => String(x || "").trim()).filter(Boolean).slice(-3);
          }
        }
        const cleanTrack = {};
        if (am.npcActivityTrack && typeof am.npcActivityTrack === "object") {
          for (const [k, tr] of Object.entries(am.npcActivityTrack)) {
            if (!k || !tr || typeof tr !== "object") continue;
            cleanTrack[k] = {
              lastLoc: String(tr.lastLoc || "").trim(),
              staleCount: Math.max(0, Math.round(Number(tr.staleCount) || 0)),
              locStaleCount: Math.max(0, Math.round(Number(tr.locStaleCount) || 0)),
              passiveStallCount: Math.max(0, Math.round(Number(tr.passiveStallCount) || 0)),
              recent: Array.isArray(tr.recent)
                ? tr.recent.map((x) => String(x || "").trim()).filter(Boolean).slice(-3)
                : [],
              lastStoryTime: String(tr.lastStoryTime || "").trim()
            };
          }
        }
        return {
          nextArcFloor: Number.isSafeInteger(Number(am.nextArcFloor)) ? Number(am.nextArcFloor) : -1,
          recentMotifs: Array.isArray(am.recentMotifs)
            ? am.recentMotifs.map((x) => String(x || "").trim()).filter(Boolean).slice(-6)
            : [],
          npcRecentTitles: cleanTitles,
          npcActivityTrack: cleanTrack,
          recentCoop: {
            sig: String(am.recentCoop?.sig || "").trim(),
            streak: Math.max(0, Math.round(Number(am.recentCoop?.streak) || 0)),
            lastFloor: Number.isSafeInteger(Number(am.recentCoop?.lastFloor)) ? Number(am.recentCoop.lastFloor) : -1
          }
        };
      })(),
      sceneState: (() => {
        const ss = w.sceneState && typeof w.sceneState === "object" ? w.sceneState : {};
        return {
          mode: ["open", "crowded", "intimate_or_sleep", "high_tension"].includes(ss.mode) ? ss.mode : "",
          doorLocked: Boolean(ss.doorLocked),
          floor: Number.isSafeInteger(Number(ss.floor)) ? Number(ss.floor) : -1,
          raw: String(ss.raw || "").trim().slice(0, 24)
        };
      })()
    }
  };
}

/**
 * Load current chat state (with automatic one-way migration from legacy 3.6 chat snapshot if v4 chat state is empty).
 */
export function loadChatState(host) {
  const saved = host.storage.readChatMeta(KEYS.CHAT_STATE);
  if (saved && typeof saved === "object") {
    return normalizeChatState(saved);
  }

  const state = createEmptyChatState();
  state.snapshotFloors = [];

  const legacy = host.storage.readLegacyChat?.();
  if (legacy) {
    const snap = legacy.bifaSnap;
    if (snap?.NPC && typeof snap.NPC === "object") {
      for (const [name, card] of Object.entries(snap.NPC)) {
        state.npcs[name] = sanitizeNpcCard(name, card);
      }
      state.storyTime = String(snap["剧情时间"] || "");
      state.lastProcessedFloor = Number.isFinite(Number(snap["楼层"])) ? Number(snap["楼层"]) : -1;
    }
    const wd = legacy.worldData;
    if (wd && typeof wd === "object") {
      if (Array.isArray(wd.clocks)) state.world.clocks = deepClone(wd.clocks);
      if (wd.deceased && typeof wd.deceased === "object") state.world.deceased = deepClone(wd.deceased);
      if (Array.isArray(wd.clockScanHashes)) state.world.clockScanHashes = [...wd.clockScanHashes];
      if (wd.lastStoryDate) state.world.lastStoryDate = String(wd.lastStoryDate);
      if (Array.isArray(wd.ledger?.knows)) state.world.ledger.knows = deepClone(wd.ledger.knows);
      if (Array.isArray(wd.ledger?.events)) state.world.ledger.events = deepClone(wd.ledger.events);
      if (Array.isArray(wd.rumors)) state.world.rumors = deepClone(wd.rumors);
      if (Array.isArray(wd.queue)) state.world.queue = deepClone(wd.queue);
    }
    saveChatState(host, state);
  }
  return state;
}

export function saveChatState(host, state) {
  const clean = normalizeChatState(state);
  host.storage.writeChatMeta(KEYS.CHAT_STATE, clean);
  return clean;
}

export function buildStateSnapPayload(state, floorId = -1) {
  const clean = normalizeChatState(state);
  return {
    floor: Number.isSafeInteger(Number(floorId)) ? Number(floorId) : clean.lastProcessedFloor,
    storyTime: clean.storyTime,
    playerLocation: clean.playerLocation,
    playerAliases: [...clean.playerAliases],
    lastProcessedFloor: clean.lastProcessedFloor,
    lastProcessedSwipe: clean.lastProcessedSwipe,
    lastProcessedHash: clean.lastProcessedHash,
    npcs: deepClone(clean.npcs),
    world: deepClone(clean.world)
  };
}

export function restoreStateFromSnap(currentState, snap, maxSnapshotFloor = null) {
  const state = normalizeChatState(currentState);
  if (!snap || typeof snap !== "object" || !snap.npcs) return state;
  state.npcs = normalizeChatState({ npcs: snap.npcs }).npcs;
  state.world = normalizeChatState({ world: snap.world }).world;
  state.storyTime = String(snap.storyTime || "");
  state.playerLocation = String(snap.playerLocation || "").trim();
  state.playerAliases = Array.isArray(snap.playerAliases) ? [...snap.playerAliases] : [];
  const restoredFloor = Number.isSafeInteger(Number(snap.lastProcessedFloor))
    ? Number(snap.lastProcessedFloor)
    : Number.isSafeInteger(Number(snap.floor))
      ? Number(snap.floor)
      : -1;
  state.lastProcessedFloor = restoredFloor;
  state.lastProcessedSwipe = Number.isSafeInteger(Number(snap.lastProcessedSwipe))
    ? Number(snap.lastProcessedSwipe)
    : -1;
  state.lastProcessedHash = String(snap.lastProcessedHash || "");
  if (maxSnapshotFloor != null && Number.isSafeInteger(Number(maxSnapshotFloor))) {
    state.snapshotFloors = state.snapshotFloors.filter((f) => f <= Number(maxSnapshotFloor));
  }
  return state;
}

const MAX_GUARD_FLOORS = 2;

function sanitizeRollGuard(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.floors)) {
    return { floors: [] };
  }
  const byFloor = new Map();
  for (const item of raw.floors) {
    if (!item || typeof item !== "object") continue;
    const fl = Number(item.floor);
    if (!Number.isSafeInteger(fl) || fl < 0) continue;
    const preSnap = item.preSnap && typeof item.preSnap === "object" && item.preSnap.npcs ? item.preSnap : null;
    const cleanByHash = {};
    if (item.byHash && typeof item.byHash === "object") {
      const entries = Object.entries(item.byHash)
        .filter(([h, v]) => h && v && typeof v === "object" && v.snap && typeof v.snap === "object" && v.snap.npcs)
        .sort((a, b) => (Number(a[1].savedAt) || 0) - (Number(b[1].savedAt) || 0))
        .slice(-MAX_FLOOR_ROLL_VERSIONS);
      for (const [h, v] of entries) {
        cleanByHash[h] = {
          swipeId: Number.isSafeInteger(Number(v.swipeId)) ? Number(v.swipeId) : 0,
          savedAt: Number(v.savedAt) || 0,
          snap: v.snap
        };
      }
    }
    if (preSnap || Object.keys(cleanByHash).length) {
      byFloor.set(fl, { floor: fl, preSnap, byHash: cleanByHash });
    }
  }
  const floors = Array.from(byFloor.values())
    .sort((a, b) => a.floor - b.floor)
    .slice(-MAX_GUARD_FLOORS);
  return { floors };
}

export function loadRollGuard(host) {
  try {
    return sanitizeRollGuard(host?.storage?.readChatMeta?.(KEYS.ROLL_GUARD));
  } catch {
    return { floors: [] };
  }
}

export function saveRollGuard(host, guard) {
  const clean = sanitizeRollGuard(guard);
  try {
    host?.storage?.writeChatMeta?.(KEYS.ROLL_GUARD, clean);
  } catch {}
  return clean;
}

export function clearRollGuard(host) {
  return saveRollGuard(host, { floors: [] });
}

export function getFloorRollEntry(host, floorId) {
  const fl = Number(floorId);
  if (!Number.isSafeInteger(fl) || fl < 0) return null;
  const guard = loadRollGuard(host);
  return guard.floors.find((x) => x.floor === fl) || null;
}

export function ensureFloorPreSnap(host, floorId, currentState) {
  const fl = Number(floorId);
  if (!Number.isSafeInteger(fl) || fl < 0) return null;
  const guard = loadRollGuard(host);
  const kept = guard.floors.filter((x) => x.floor <= fl);
  let entry = kept.find((x) => x.floor === fl);
  if (entry && entry.preSnap) {
    if (kept.length !== guard.floors.length) saveRollGuard(host, { floors: kept });
    return entry;
  }
  const preSnap = buildStateSnapPayload(currentState, currentState?.lastProcessedFloor ?? -1);
  if (entry) {
    entry.preSnap = preSnap;
  } else {
    entry = { floor: fl, preSnap, byHash: {} };
    kept.push(entry);
  }
  saveRollGuard(host, { floors: kept });
  return entry;
}

export function recordFloorHashSnap(host, floorId, contentHash, swipeId, postState) {
  const fl = Number(floorId);
  const hash = String(contentHash || "").trim();
  if (!Number.isSafeInteger(fl) || fl < 0 || !hash) return null;
  const guard = loadRollGuard(host);
  const kept = guard.floors.filter((x) => x.floor <= fl);
  let entry = kept.find((x) => x.floor === fl);
  if (!entry) {
    entry = { floor: fl, preSnap: null, byHash: {} };
    kept.push(entry);
  }
  entry.byHash[hash] = {
    swipeId: Number.isSafeInteger(Number(swipeId)) ? Number(swipeId) : 0,
    savedAt: Date.now(),
    snap: buildStateSnapPayload(postState, fl)
  };
  saveRollGuard(host, { floors: kept });
  return entry;
}

/**
 * Propagate manual deletions/edits (e.g. deleted echoes, scrubbed rumors, entityKind switches)
 * into ROLL_GUARD preSnap/byHash and 10-floor FLOOR_SNAP payloads so rerolls/swipes never resurrect them.
 */
export function syncManualMutationToSnapshots(host, mutatorFn) {
  if (!host?.storage || typeof mutatorFn !== "function") return;
  const applySafe = (snap) => {
    if (!snap || typeof snap !== "object" || !snap.npcs) return false;
    try {
      mutatorFn(snap);
      return true;
    } catch {
      return false;
    }
  };

  const guard = loadRollGuard(host);
  let guardChanged = false;
  for (const entry of guard.floors || []) {
    if (!entry || typeof entry !== "object") continue;
    if (entry.preSnap && applySafe(entry.preSnap)) guardChanged = true;
    if (entry.byHash && typeof entry.byHash === "object") {
      for (const v of Object.values(entry.byHash)) {
        if (v?.snap && applySafe(v.snap)) guardChanged = true;
      }
    }
  }
  if (guardChanged) {
    saveRollGuard(host, guard);
  }

  const savedChat = host.storage.readChatMeta?.(KEYS.CHAT_STATE);
  const floorCandidates = new Set();
  if (Array.isArray(savedChat?.snapshotFloors)) {
    for (const f of savedChat.snapshotFloors) {
      if (Number.isSafeInteger(Number(f)) && Number(f) >= 0) floorCandidates.add(Number(f));
    }
  }
  if (Number.isSafeInteger(Number(savedChat?.lastProcessedFloor)) && Number(savedChat.lastProcessedFloor) >= 0) {
    floorCandidates.add(Number(savedChat.lastProcessedFloor));
  }
  for (const fl of floorCandidates) {
    const snap = host.storage.readMessageMeta?.(fl, KEYS.FLOOR_SNAP);
    if (snap && typeof snap === "object" && snap.npcs && applySafe(snap)) {
      host.storage.writeMessageMeta?.(fl, KEYS.FLOOR_SNAP, snap);
    }
  }
}

/**
 * Save a unified per-floor snapshot (NPCs + living world + clocks) with a strict 10-floor rolling window.
 * Deletes snapshots older than the last 10 floors so chat .jsonl never bloats!
 */
export function saveFloorSnapshot(host, state, floorId) {
  const clean = normalizeChatState(state);
  if (!Number.isSafeInteger(floorId) || floorId < 0) {
    return saveChatState(host, clean);
  }

  const payload = buildStateSnapPayload(clean, floorId);
  payload.floor = floorId;
  payload.lastProcessedFloor = floorId;
  host.storage.writeMessageMeta(floorId, KEYS.FLOOR_SNAP, payload);

  const floors = clean.snapshotFloors.filter((f) => f !== floorId);
  floors.push(floorId);
  floors.sort((a, b) => a - b);

  while (floors.length > MAX_FLOOR_SNAPSHOTS) {
    const oldest = floors.shift();
    host.storage.deleteMessageMeta(oldest, KEYS.FLOOR_SNAP);
  }

  clean.snapshotFloors = floors;
  clean.lastProcessedFloor = floorId;
  return saveChatState(host, clean);
}

/**
 * Roll back BOTH NPC cards AND living world / fate clocks cleanly on message deletion or swipe!
 */
export function rollbackToLatestValidFloor(host, currentState, maxValidFloor = null) {
  const state = normalizeChatState(currentState);
  const lastId = maxValidFloor != null ? maxValidFloor : host.chat.lastMessageId();

  // Remove any snapshot pointers beyond current lastId
  const validFloors = state.snapshotFloors
    .filter((f) => f <= lastId)
    .sort((a, b) => b - a);

  for (const f of validFloors) {
    const snap = host.storage.readMessageMeta(f, KEYS.FLOOR_SNAP);
    if (snap && typeof snap === "object" && snap.npcs) {
      const restored = restoreStateFromSnap(state, { ...snap, lastProcessedFloor: f }, lastId);
      restored.snapshotFloors = validFloors.slice().sort((a, b) => a - b);
      return { rolledBack: true, floor: f, state: saveChatState(host, restored) };
    }
  }

  // No valid snapshot left at or below lastId -> protect long-running / imported chats from accidental wipe
  if (lastId < 0 || state.lastProcessedFloor > lastId) {
    if (lastId > 0 && state.snapshotFloors.length >= MAX_FLOOR_SNAPSHOTS) {
      state.snapshotFloors = [];
      state.lastProcessedFloor = lastId;
      state.lastProcessedSwipe = -1;
      state.lastProcessedHash = "";
      return { rolledBack: true, floor: lastId, state: saveChatState(host, state), windowEvicted: true };
    }
    if (lastId > 0 && Object.keys(state.npcs || {}).length > 0) {
      state.snapshotFloors = [];
      state.lastProcessedFloor = lastId;
      state.lastProcessedSwipe = -1;
      state.lastProcessedHash = "";
      return { rolledBack: true, floor: lastId, state: saveChatState(host, state), preservedWithoutSnap: true };
    }
    const empty = createEmptyChatState();
    empty.snapshotFloors = [];
    return { rolledBack: true, floor: -1, state: saveChatState(host, empty) };
  }
  return { rolledBack: false, floor: state.lastProcessedFloor, state };
}
