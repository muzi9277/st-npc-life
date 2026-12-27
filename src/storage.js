import {
  ADULT_INTIMACY_BOUNDARIES,
  ARBITER_MODES,
  DIRECTION_HORIZONS,
  ECHO_STAGES,
  HABIT_SOURCES,
  HABIT_STAGES,
  INTIMACY_PACES,
  KEYS,
  MASK_VISIBILITIES,
  MAX_ARCS,
  MAX_FLOOR_ROLL_VERSIONS,
  MAX_FLOOR_SNAPSHOTS,
  MAX_NPC_CIRCLES,
  MAX_NPC_HABITS,
  MAX_RELATIONS,
  MAX_SUBJECTIVE_NOTES,
  NPC_ACTIVITY_MODES,
  NPC_BOND_KINDS,
  NPC_ENTITY_KINDS,
  NPC_STANCES,
  NPC_TIERS,
  REASONING_EFFORT_LEVELS,
  STAGE_INJECT_PACES,
  TRAIT_EVOLUTION_PACES,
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
import { normalizePrivateMask, normalizeRelationalStance, normalizeScenePressure } from "./maskModulator.js";

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function toFiniteNumber(v) {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") return NaN;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

function toSafeInt(v) {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") return NaN;
  const n = Number(v);
  return Number.isSafeInteger(n) ? n : NaN;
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
  const rawRetry = toFiniteNumber(src.apiRetryCount);
  const apiRetryCount = Number.isFinite(rawRetry) ? Math.max(0, Math.min(3, Math.round(rawRetry))) : 1;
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
    timeoutSec: Number.isFinite(timeout) ? Math.max(15, Math.min(300, Math.round(timeout))) : 180,
    apiRetryCount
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
  const rawMaxDynClk = toFiniteNumber(lwRaw.maxDynamicWorldClocks);
  const maxDynamicWorldClocks = Number.isFinite(rawMaxDynClk)
    ? Math.max(0, Math.min(5, Math.round(rawMaxDynClk)))
    : base.livingWorld.maxDynamicWorldClocks;
  const rawDepth = toFiniteNumber(lwRaw.stageInjectDepth);
  const stageInjectDepth = Number.isFinite(rawDepth) ? Math.max(0, Math.min(5, Math.round(rawDepth))) : 1;
  const stageInjectRole = lwRaw.stageInjectRole === "user" ? "user" : "system";
  const rawInterval = toFiniteNumber(raw.autoUpdateInterval);
  const autoUpdateInterval = Number.isFinite(rawInterval) ? Math.max(1, Math.min(5, Math.round(rawInterval))) : 1;

  const profiles = Array.isArray(raw.apiProfiles)
    ? raw.apiProfiles.filter((p) => p && typeof p === "object").map((p, idx) => sanitizeApiProfile(p, idx))
    : [];
  const activeId = String(raw.activeApiProfileId || "").trim();
  const activeApiProfileId = profiles.some((p) => p.id === activeId) ? activeId : "";
  const rawApiEffort = String(raw.api?.reasoningEffort || "default").trim().toLowerCase();
  const validApiEffort = REASONING_EFFORT_LEVELS.includes(rawApiEffort) ? rawApiEffort : "default";
  const legacyIsolatedOn =
    lwRaw.isolatedNpcCalls === true ||
    (typeof lwRaw.isolatedMode === "string" && lwRaw.isolatedMode !== "off");
  const serialDualPotIsolation =
    typeof lwRaw.serialDualPotIsolation === "boolean"
      ? lwRaw.serialDualPotIsolation
      : legacyIsolatedOn;
  const validFlavorSet = new Set(WORLD_FLAVOR_DEFS.map((f) => f.key));
  const worldFlavors = Array.isArray(lwRaw.worldFlavors)
    ? Array.from(new Set(lwRaw.worldFlavors.map((x) => String(x || "").trim()).filter((x) => validFlavorSet.has(x)))).slice(0, 2)
    : [];
  const rawMaxSubCalls = toFiniteNumber(raw.cost?.maxSubApiCallsPerTurn);
  const maxSubApiCallsPerTurn = Number.isFinite(rawMaxSubCalls)
    ? Math.max(0, Math.min(20, Math.round(rawMaxSubCalls)))
    : base.cost.maxSubApiCallsPerTurn;
  const validEventPace = WORLD_EVENT_PACES.includes(lwRaw.worldEventPace) ? lwRaw.worldEventPace : "normal";
  const validStagePace = STAGE_INJECT_PACES.includes(lwRaw.stageInjectPace)
    ? lwRaw.stageInjectPace
    : lwRaw.stageInjectEnabled === false
      ? "off"
      : "normal";
  const rawMaxEvents = toFiniteNumber(lwRaw.maxActiveWorldEvents);
  const maxActiveWorldEvents = Number.isFinite(rawMaxEvents)
    ? Math.max(1, Math.min(5, Math.round(rawMaxEvents)))
    : base.livingWorld.maxActiveWorldEvents;
  const rawApiTemp = toFiniteNumber(raw.api?.temperature);
  const rawApiMaxTok = toFiniteNumber(raw.api?.maxTokens);
  const rawApiTimeout = toFiniteNumber(raw.api?.timeoutSec);
  const rawApiRetry = toFiniteNumber(raw.api?.apiRetryCount);
  const apiRetryCount = Number.isFinite(rawApiRetry) ? Math.max(0, Math.min(3, Math.round(rawApiRetry))) : 1;
  const rawMaxNpcs = toFiniteNumber(raw.cost?.maxNpcsPerUpdate);

  const mergedLivingWorld = {
    ...base.livingWorld,
    ...lwRaw,
    enabled: lwRaw.enabled !== false,
    worldTrendsEnabled: lwRaw.worldTrendsEnabled !== false && lwRaw.worldEventsEnabled !== false,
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
    serialDualPotIsolation,
    maxDynamicWorldClocks,
    worldFlavors,
    breezeEnabled: lwRaw.breezeEnabled !== false,
    subjectiveMemoryEnabled: lwRaw.subjectiveMemoryEnabled !== false,
    naturalLeaveEnabled: lwRaw.naturalLeaveEnabled !== false,
    echoesEnabled: lwRaw.echoesEnabled !== false,
    detailStatusFields: lwRaw.detailStatusFields === true,
    traitEvolutionPace: TRAIT_EVOLUTION_PACES.includes(lwRaw.traitEvolutionPace) ? lwRaw.traitEvolutionPace : "standard",
    privateFacetEnabled: lwRaw.privateFacetEnabled !== false,
    intimacyPace: INTIMACY_PACES.includes(lwRaw.intimacyPace) ? lwRaw.intimacyPace : "normal",
    adultBackstageEnabled: lwRaw.adultBackstageEnabled !== false,
    adultIntimacyBoundary: ADULT_INTIMACY_BOUNDARIES.includes(lwRaw.adultIntimacyBoundary)
      ? lwRaw.adultIntimacyBoundary
      : "strict"
  };
  delete mergedLivingWorld.worldEventsEnabled;
  delete mergedLivingWorld.isolatedMode;
  delete mergedLivingWorld.isolatedNpcCalls;
  delete mergedLivingWorld.isolatedMaxNpcs;

  return {
    ...base,
    ...raw,
    showOrbPulse: raw.showOrbPulse !== false,
    autoCheckUpdate: raw.autoCheckUpdate !== false,
    autoUpdateInterval,
    apiProfiles: profiles,
    activeApiProfileId,
    api: {
      ...base.api,
      ...(raw.api || {}),
      temperature: Number.isFinite(rawApiTemp) ? Math.max(0, Math.min(2, rawApiTemp)) : base.api.temperature,
      maxTokens: Number.isFinite(rawApiMaxTok) && rawApiMaxTok > 0 ? Math.round(rawApiMaxTok) : base.api.maxTokens,
      timeoutSec: Number.isFinite(rawApiTimeout) ? Math.max(15, Math.min(300, Math.round(rawApiTimeout))) : base.api.timeoutSec,
      apiRetryCount,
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
      syncLivingWorldPublic: raw.worldbook?.syncLivingWorldPublic === true,
      customFields: Array.isArray(raw.worldbook?.customFields) && raw.worldbook.customFields.length
        ? raw.worldbook.customFields
        : [...WB_PRESETS.full]
    },
    livingWorld: mergedLivingWorld,
    cost: {
      ...base.cost,
      ...(raw.cost || {}),
      maxSubApiCallsPerTurn,
      maxNpcsPerUpdate: Number.isFinite(rawMaxNpcs)
        ? Math.max(0, Math.min(20, Math.round(rawMaxNpcs)))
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

export function normalizeNpcHabits(rawList, { floor = -1 } = {}) {
  const arr = Array.isArray(rawList) ? rawList : [];
  const safeFloor = Number.isSafeInteger(toSafeInt(floor)) ? toSafeInt(floor) : -1;
  const out = [];
  const byLabel = new Map();
  for (const item of arr) {
    let label = "";
    let trigger = "";
    let source = "prose";
    let stage = "";
    let hits = 0;
    let progress = -1;
    let lastHitFloor = -999;
    let lastHitSceneFloor = -999;
    let locked = false;
    let id = "";
    if (typeof item === "string") {
      label = item.trim();
    } else if (item && typeof item === "object") {
      id = String(item.id || "").trim();
      label = String(item.label || item["描述"] || item["内容"] || item.text || "").trim();
      trigger = String(item.trigger || item["场合"] || item["触发场合"] || "").trim();
      const rawSrc = String(item.source || item["来源"] || "prose").trim().toLowerCase();
      source = HABIT_SOURCES.includes(rawSrc) ? rawSrc : "prose";
      const rawStage = String(item.stage || item["阶段"] || "").trim().toLowerCase();
      stage = HABIT_STAGES.includes(rawStage) ? rawStage : "";
      hits = Math.max(0, Math.round(toFiniteNumber(item.hits) || 0));
      const rawProg = toFiniteNumber(item.progress);
      progress = Number.isFinite(rawProg) ? Math.max(0, Math.min(100, Math.round(rawProg))) : -1;
      const lf = toSafeInt(item.lastHitFloor);
      lastHitFloor = Number.isSafeInteger(lf) ? lf : safeFloor >= 0 ? safeFloor : -999;
      const lsf = toSafeInt(item.lastHitSceneFloor);
      lastHitSceneFloor = Number.isSafeInteger(lsf) ? lsf : -999;
      locked = Boolean(item.locked);
    }
    label = label.slice(0, 28);
    trigger = trigger.slice(0, 20);
    if (!label || EMPTY_CARD_SENTINEL_RE.test(label)) continue;
    if (source === "panel" || locked) {
      locked = true;
      stage = "formed";
    } else if (source === "worldbook" && !stage) {
      stage = "formed";
    } else if (!HABIT_STAGES.includes(stage)) {
      stage = progress >= 50 ? "wavering" : hits >= 2 ? "forming" : "seed";
    }
    const resolvedProgress =
      progress >= 0
        ? stage === "formed" ? 100 : progress
        : stage === "formed"
          ? 100
          : stage === "wavering"
            ? 55
            : Math.min(49, hits * 18);
    const sig = label.toLowerCase();
    if (byLabel.has(sig)) {
      const idx = byLabel.get(sig);
      const prev = out[idx];
      const rank = { seed: 1, forming: 2, wavering: 3, formed: 4 };
      if (locked || prev.locked) {
        prev.locked = true;
        prev.stage = "formed";
        prev.progress = 100;
      } else if ((rank[stage] || 1) > (rank[prev.stage] || 1)) {
        prev.stage = stage;
      }
      prev.hits = Math.max(prev.hits, hits);
      prev.progress = Math.max(prev.progress || 0, resolvedProgress);
      if (lastHitFloor > prev.lastHitFloor) prev.lastHitFloor = lastHitFloor;
      if (lastHitSceneFloor > prev.lastHitSceneFloor) prev.lastHitSceneFloor = lastHitSceneFloor;
      if (!prev.trigger && trigger) prev.trigger = trigger;
      if (source === "panel" || (source === "worldbook" && prev.source === "prose")) prev.source = source;
      continue;
    }
    const entry = {
      id: id || `hb_${Math.abs(out.length + 1)}_${Date.now().toString(36).slice(-4)}_${Math.random().toString(36).slice(2, 5)}`,
      label,
      trigger,
      stage,
      hits: Math.max(stage === "formed" && hits === 0 ? 1 : 0, hits),
      progress: resolvedProgress,
      lastHitFloor,
      lastHitSceneFloor,
      source,
      locked
    };
    byLabel.set(sig, out.length);
    out.push(entry);
  }
  while (out.length > MAX_NPC_HABITS) {
    const dropSeedIdx = out.findIndex((h) => !h.locked && h.stage === "seed");
    const dropFormingIdx = dropSeedIdx >= 0 ? dropSeedIdx : out.findIndex((h) => !h.locked && h.stage === "forming");
    const dropUnlockedIdx = dropFormingIdx >= 0 ? dropFormingIdx : out.findIndex((h) => !h.locked);
    out.splice(dropUnlockedIdx >= 0 ? dropUnlockedIdx : 0, 1);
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
  else if (typeof src.aliases === "string" && src.aliases.trim()) extraAliases.push(src.aliases);
  if (Array.isArray(src["别名"])) extraAliases.push(...src["别名"]);
  else if (typeof src["别名"] === "string" && src["别名"].trim()) extraAliases.push(src["别名"]);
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
  card.habits = normalizeNpcHabits(src.habits);
  card.scenePressure = normalizeScenePressure(src.scenePressure);
  card.relationalStance = normalizeRelationalStance(src.relationalStance);
  card.privateMask = src.privateMask && typeof src.privateMask === "object" ? normalizePrivateMask(src.privateMask) : null;
  if (typeof src.stanceShiftHint === "string" && src.stanceShiftHint.trim()) {
    card.stanceShiftHint = src.stanceShiftHint.trim().slice(0, 40);
  }

  if (src.lastSeenFloor != null && Number.isSafeInteger(Number(src.lastSeenFloor))) {
    card.lastSeenFloor = Number(src.lastSeenFloor);
  }
  if (src.lastLeftFloor != null && Number.isSafeInteger(Number(src.lastLeftFloor))) {
    card.lastLeftFloor = Number(src.lastLeftFloor);
  }
  if (typeof src.lastSeenTime === "string" && src.lastSeenTime.trim()) {
    card.lastSeenTime = src.lastSeenTime.trim();
  }
  if (src.leaveSnapshot && typeof src.leaveSnapshot === "object") {
    const snap = src.leaveSnapshot;
    const snapFl = toSafeInt(snap.floor);
    card.leaveSnapshot = {
      floor: Number.isSafeInteger(snapFl) ? snapFl : -1,
      storyTime: String(snap.storyTime || "").trim(),
      位置: String(snap["位置"] || "").trim(),
      当前状态: String(snap["当前状态"] || "").trim(),
      "衣物/随身物": String(snap["衣物/随身物"] || "").trim(),
      "伤势/体力": String(snap["伤势/体力"] || "").trim(),
      未完成数: Math.max(0, Math.round(toFiniteNumber(snap["未完成数"]) || 0)),
      小记数: Math.max(0, Math.round(toFiniteNumber(snap["小记数"]) || 0)),
      最新小记: String(snap["最新小记"] || "").trim()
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
  if (Number.isSafeInteger(toSafeInt(src.userEditedAtFloor)) && toSafeInt(src.userEditedAtFloor) >= 0) {
    card.userEditedAtFloor = toSafeInt(src.userEditedAtFloor);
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
    const legacyTemp = toFiniteNumber(api["温度"]);
    if (Number.isFinite(legacyTemp)) settings.api.temperature = Math.max(0, Math.min(2, legacyTemp));
    const legacyMaxTok = toFiniteNumber(api["最大令牌"]);
    if (Number.isFinite(legacyMaxTok) && legacyMaxTok > 0) {
      settings.api.maxTokens = Math.round(legacyMaxTok);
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
    if (nl.isolatedNpcCalls === true) {
      settings.livingWorld.serialDualPotIsolation = true;
    }
    if (typeof nl.fateClocks === "boolean") settings.livingWorld.fateClocks = nl.fateClocks;
    if (typeof nl.godView === "boolean") settings.livingWorld.godView = nl.godView;
    if (typeof nl.autoScanWorldbook === "boolean") settings.livingWorld.autoScanWorldbook = nl.autoScanWorldbook;
    const legacyMaxSub = toFiniteNumber(nl.maxSubApiCallsPerTurn);
    if (Number.isFinite(legacyMaxSub)) {
      settings.cost.maxSubApiCallsPerTurn = Math.max(0, Math.min(20, Math.round(legacyMaxSub)));
    }
    const legacyWbCap = toFiniteNumber(nl.worldbookCharCap);
    if (Number.isFinite(legacyWbCap)) {
      settings.cost.worldbookCharCap = Math.max(1000, Math.min(30000, legacyWbCap));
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
    lastStageFloor: Number.isSafeInteger(toSafeInt(src.lastStageFloor)) ? toSafeInt(src.lastStageFloor) : safeFloor,
    createdFloor: Number.isSafeInteger(toSafeInt(src.createdFloor)) ? toSafeInt(src.createdFloor) : safeFloor,
    settledFloor:
      status === "settled"
        ? Number.isSafeInteger(toSafeInt(src.settledFloor))
          ? toSafeInt(src.settledFloor)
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
  const createdFloor = Number.isSafeInteger(toSafeInt(src.createdFloor)) ? toSafeInt(src.createdFloor) : safeFloor;
  const readyFloor = Number.isSafeInteger(toSafeInt(src.readyFloor)) ? toSafeInt(src.readyFloor) : createdFloor + 5;
  const lastTriggeredFloor = Number.isSafeInteger(toSafeInt(src.lastTriggeredFloor)) ? toSafeInt(src.lastTriggeredFloor) : -1;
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

export function normalizeDirection(raw = {}, { floor = 0 } = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const safeFloor = Number.isSafeInteger(toSafeInt(floor)) ? toSafeInt(floor) : 0;
  const text = String(src.text || "").trim().slice(0, 160);
  const hKey = DIRECTION_HORIZONS[src.horizon] ? src.horizon : "mid";
  const def = DIRECTION_HORIZONS[hKey];
  const rawStatus = String(src.status || "").trim();
  const status = rawStatus === "paused" || rawStatus === "done" ? rawStatus : "active";
  const rawTarget = Math.round(Number(src.targetTurns) || def.minTurns);
  const targetTurns = Math.max(def.minTurns, Math.min(def.maxTurns, rawTarget));
  const rawProg = Math.round(Number(src.progress) || 0);
  const progress = status === "done" ? 100 : Math.max(0, Math.min(100, rawProg));
  return {
    id: String(src.id || `dir_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`),
    text,
    horizon: hKey,
    status,
    progress,
    targetTurns,
    elapsedTurns: Math.max(0, Math.round(Number(src.elapsedTurns) || 0)),
    createdFloor: Number.isSafeInteger(toSafeInt(src.createdFloor)) ? toSafeInt(src.createdFloor) : safeFloor,
    lastTickFloor: Number.isSafeInteger(toSafeInt(src.lastTickFloor)) ? toSafeInt(src.lastTickFloor) : -1,
    lastTwist: String(src.lastTwist || "").trim().slice(0, 20),
    lastNote: String(src.lastNote || "").trim().slice(0, 80),
    targetNpcs: Array.isArray(src.targetNpcs)
      ? Array.from(new Set(src.targetNpcs.map((x) => String(x || "").trim()).filter(Boolean))).slice(0, 6)
      : [],
    doneFloor: Number.isSafeInteger(toSafeInt(src.doneFloor)) ? toSafeInt(src.doneFloor) : -1,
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
  const cleanLeaveDefer = {};
  if (em.naturalLeaveDeferUntil && typeof em.naturalLeaveDeferUntil === "object") {
    for (const [k, v] of Object.entries(em.naturalLeaveDeferUntil)) {
      const fv = toSafeInt(v);
      if (k && Number.isSafeInteger(fv) && fv >= 0) {
        cleanLeaveDefer[k] = fv;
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
    lastProcessedFloor: Number.isSafeInteger(toSafeInt(raw.lastProcessedFloor)) ? toSafeInt(raw.lastProcessedFloor) : -1,
    lastProcessedSwipe: Number.isSafeInteger(toSafeInt(raw.lastProcessedSwipe)) ? toSafeInt(raw.lastProcessedSwipe) : -1,
    lastProcessedHash: String(raw.lastProcessedHash || ""),
    updateCount: Number(raw.updateCount) || 0,
    lastUpdateAt: Number(raw.lastUpdateAt) || 0,
    snapshotFloors: Array.isArray(raw.snapshotFloors)
      ? raw.snapshotFloors.filter((x) => Number.isSafeInteger(x))
      : [],
    npcs,
    world: {
      ledger: {
        knows: Array.isArray(w.ledger?.knows) ? w.ledger.knows : []
      },
      rumors: Array.isArray(w.rumors) ? w.rumors.filter((r) => r && typeof r === "object") : [],
      queue: Array.isArray(w.queue) ? w.queue : [],
      trends: Array.isArray(w.trends)
        ? w.trends.map((t) => normalizeWorldTrend(t)).filter((t) => t.content)
        : [],
      worldEventMeta: {
        lastCreateFloor: Number.isSafeInteger(toSafeInt(w.worldEventMeta?.lastCreateFloor))
          ? toSafeInt(w.worldEventMeta.lastCreateFloor)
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
              id: String(it.id || `ix_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`),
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
                    id: String(r.id || `rel_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`),
                    npcs: pair,
                    tag: String(r.tag || "关联").trim().slice(0, 12) || "关联",
                    note: String(r.note || "").trim().slice(0, 160),
                    secretTo: String(r.secretTo || "").trim(),
                    updatedFloor: Number.isSafeInteger(toSafeInt(r.updatedFloor)) ? toSafeInt(r.updatedFloor) : -1,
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
              faction: ["正义", "中立", "反派"].includes(c.faction) ? c.faction : "",
              triggeredFloor: Number.isSafeInteger(toSafeInt(c.triggeredFloor)) ? toSafeInt(c.triggeredFloor) : -1,
              revealedFloor: Number.isSafeInteger(toSafeInt(c.revealedFloor)) ? toSafeInt(c.revealedFloor) : -1
            }))
        : [],
      echoes: Array.isArray(w.echoes)
        ? w.echoes.map((e) => normalizeEcho(e)).filter((e) => e.originCause && e.currentForm)
        : [],
      directions: Array.isArray(w.directions)
        ? (() => {
            const norm = w.directions
              .map((d) => normalizeDirection(d))
              .filter((d) => d.text);
            const open = norm.filter((d) => d.status !== "done");
            const done = norm.filter((d) => d.status === "done").slice(-6);
            return [...open, ...done];
          })()
        : [],
      deletedEchoSigs: Array.isArray(w.deletedEchoSigs)
        ? Array.from(new Set(w.deletedEchoSigs.map((x) => String(x || "").trim().slice(0, 48)).filter(Boolean))).slice(-16)
        : [],
      deceased: w.deceased && typeof w.deceased === "object" ? w.deceased : {},
      clockScanHashes: Array.isArray(w.clockScanHashes) ? w.clockScanHashes : [],
      lastStoryDate: String(w.lastStoryDate || ""),
      lastStoryDayNum: Math.max(0, Math.round(Number(w.lastStoryDayNum) || 0)),
      arbiterMeta: {
        lastRunFloor: Number.isSafeInteger(toSafeInt(w.arbiterMeta?.lastRunFloor)) ? toSafeInt(w.arbiterMeta.lastRunFloor) : -1,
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
        naturalLeaveDeferUntil: cleanLeaveDefer,
        lastInScene: Array.isArray(em.lastInScene)
          ? Array.from(new Set(em.lastInScene.map((n) => String(n || "").trim()).filter(Boolean)))
          : [],
        lastInSceneFloor: Number.isSafeInteger(toSafeInt(em.lastInSceneFloor)) ? toSafeInt(em.lastInSceneFloor) : -1,
        secretRepeat: cleanSecretRepeat,
        mindRepeat: cleanMindRepeat,
        lastGlobalEncounterFloor: Number.isSafeInteger(toSafeInt(em.lastGlobalEncounterFloor))
          ? toSafeInt(em.lastGlobalEncounterFloor)
          : -1,
        lastAmbientSurfaceFloor: Number.isSafeInteger(toSafeInt(em.lastAmbientSurfaceFloor))
          ? toSafeInt(em.lastAmbientSurfaceFloor)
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
              id: String(a.id || `arc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`),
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
              completedFloor: Number.isSafeInteger(toSafeInt(a.completedFloor)) ? toSafeInt(a.completedFloor) : -1,
              outreachSent: Boolean(a.outreachSent),
              startedFloor: Number.isSafeInteger(toSafeInt(a.startedFloor)) ? toSafeInt(a.startedFloor) : -1,
              lastStepFloor: Number.isSafeInteger(toSafeInt(a.lastStepFloor)) ? toSafeInt(a.lastStepFloor) : -1,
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
          nextArcFloor: Number.isSafeInteger(toSafeInt(am.nextArcFloor)) ? toSafeInt(am.nextArcFloor) : -1,
          recentMotifs: Array.isArray(am.recentMotifs)
            ? am.recentMotifs.map((x) => String(x || "").trim()).filter(Boolean).slice(-6)
            : [],
          npcRecentTitles: cleanTitles,
          npcActivityTrack: cleanTrack,
          recentCoop: {
            sig: String(am.recentCoop?.sig || "").trim(),
            streak: Math.max(0, Math.round(Number(am.recentCoop?.streak) || 0)),
            lastFloor: Number.isSafeInteger(toSafeInt(am.recentCoop?.lastFloor)) ? toSafeInt(am.recentCoop.lastFloor) : -1
          }
        };
      })(),
      sceneState: (() => {
        const ss = w.sceneState && typeof w.sceneState === "object" ? w.sceneState : {};
        const vis = String(ss.visibility || "").trim().toLowerCase();
        return {
          mode: ["open", "crowded", "intimate_or_sleep", "high_tension"].includes(ss.mode) ? ss.mode : "",
          doorLocked: Boolean(ss.doorLocked),
          visibility: MASK_VISIBILITIES.includes(vis) ? vis : "",
          floor: Number.isSafeInteger(toSafeInt(ss.floor)) ? toSafeInt(ss.floor) : -1,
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
      if (Array.isArray(wd.rumors)) state.world.rumors = deepClone(wd.rumors);
      if (Array.isArray(wd.queue)) state.world.queue = deepClone(wd.queue);
    }
    return saveChatState(host, state);
  }
  return state;
}

export function saveChatState(host, state) {
  const clean = normalizeChatState(state);
  host.storage.writeChatMeta(KEYS.CHAT_STATE, clean);
  return clean;
}

export function buildStateSnapPayload(state, floorId = -1, { alreadyNormalized = false } = {}) {
  const clean = alreadyNormalized ? state : normalizeChatState(state);
  const fl = toSafeInt(floorId);
  return {
    floor: Number.isSafeInteger(fl) ? fl : clean.lastProcessedFloor,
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
  const snapProcessed = toSafeInt(snap.lastProcessedFloor);
  const snapFloor = toSafeInt(snap.floor);
  const restoredFloor = Number.isSafeInteger(snapProcessed)
    ? snapProcessed
    : Number.isSafeInteger(snapFloor)
      ? snapFloor
      : -1;
  state.lastProcessedFloor = restoredFloor;
  const snapSwipe = toSafeInt(snap.lastProcessedSwipe);
  state.lastProcessedSwipe = Number.isSafeInteger(snapSwipe) ? snapSwipe : -1;
  state.lastProcessedHash = String(snap.lastProcessedHash || "");
  const maxSnapFl = toSafeInt(maxSnapshotFloor);
  if (Number.isSafeInteger(maxSnapFl)) {
    state.snapshotFloors = state.snapshotFloors.filter((f) => f <= maxSnapFl);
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

export function pruneRollGuardAfterFloor(host, maxValidFloor) {
  const guard = loadRollGuard(host);
  const maxFl = toSafeInt(maxValidFloor);
  if (!Number.isSafeInteger(maxFl) || maxFl < 0) {
    if (guard.floors.length) clearRollGuard(host);
    return { floors: [] };
  }
  const kept = guard.floors.filter((x) => x.floor <= maxFl);
  if (kept.length !== guard.floors.length) {
    return saveRollGuard(host, { floors: kept });
  }
  return guard;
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
  let msgMetaChanged = false;
  for (const fl of floorCandidates) {
    const snap = host.storage.readMessageMeta?.(fl, KEYS.FLOOR_SNAP);
    if (snap && typeof snap === "object" && snap.npcs && applySafe(snap)) {
      host.storage.writeMessageMeta?.(fl, KEYS.FLOOR_SNAP, snap, { deferSave: true });
      msgMetaChanged = true;
    }
  }
  if (msgMetaChanged) {
    host.storage.flushChatSave?.();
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

  const payload = buildStateSnapPayload(clean, floorId, { alreadyNormalized: true });
  payload.floor = floorId;
  payload.lastProcessedFloor = floorId;
  host.storage.writeMessageMeta(floorId, KEYS.FLOOR_SNAP, payload, { deferSave: true });

  const floors = clean.snapshotFloors.filter((f) => f !== floorId);
  floors.push(floorId);
  floors.sort((a, b) => a - b);

  while (floors.length > MAX_FLOOR_SNAPSHOTS) {
    const oldest = floors.shift();
    host.storage.deleteMessageMeta(oldest, KEYS.FLOOR_SNAP, { deferSave: true });
  }
  host.storage.flushChatSave?.();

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
  pruneRollGuardAfterFloor(host, lastId);

  // Remove any snapshot pointers beyond current lastId
  const validFloors = state.snapshotFloors
    .filter((f) => f <= lastId)
    .sort((a, b) => b - a);

  for (const f of validFloors) {
    const snap = host.storage.readMessageMeta(f, KEYS.FLOOR_SNAP);
    if (snap && typeof snap === "object" && snap.npcs) {
      const restored = restoreStateFromSnap(state, { ...snap, lastProcessedFloor: f }, lastId);
      restored.snapshotFloors = validFloors.filter((x) => x <= f).sort((a, b) => a - b);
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
