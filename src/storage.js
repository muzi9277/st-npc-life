import {
  ADULT_INTIMACY_BOUNDARIES,
  ARBITER_MODES,
  BOND_GROWTH_MODES,
  DELIVERY_STATES,
  DESIRE_GROUP_MODES,
  DESIRE_TRACK_MODES,
  DIRECTOR_INTENSITIES,
  DIRECTOR_KINDS,
  DIRECTOR_SCOPES,
  DIRECTION_HORIZONS,
  ECHO_STAGES,
  EVENT_EXPOSURES,
  EVENT_RADII,
  EVENT_TIERS,
  EVENT_TRACKS,
  HABIT_SOURCES,
  HABIT_STAGES,
  INTIMACY_PACES,
  KEYS,
  MASK_VISIBILITIES,
  MAX_ARCS,
  MAX_DESIRE_HISTORY,
  MAX_DIRECTOR_NOTES,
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
  PACK_OVERRIDE_MODES,
  REASONING_EFFORT_LEVELS,
  RELATION_JUDGMENT_MODES,
  SCENE_PERMEABILITIES,
  STAGE_INJECT_PACES,
  TRAIT_EVOLUTION_PACES,
  TRIGGER_WINDOWS,
  WB_ENTRY_POSITIONS,
  WB_ENTRY_ROLES,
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
    customHeaders: String(src.customHeaders || "").trim(),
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
  const rawSkipLatest = toFiniteNumber(raw.skipLatestFloors);
  const skipLatestFloors = Number.isFinite(rawSkipLatest) ? Math.max(0, Math.min(3, Math.round(rawSkipLatest))) : 0;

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
    injectWorldEventsInMain:
      typeof lwRaw.injectWorldEventsInMain === "boolean"
        ? lwRaw.injectWorldEventsInMain
        : lwRaw.worldTrendsEnabled !== false && lwRaw.worldEventsEnabled !== false,
    injectRumorsInMain:
      typeof lwRaw.injectRumorsInMain === "boolean"
        ? lwRaw.injectRumorsInMain
        : lwRaw.proseSurfacingEnabled !== false,
    injectKnowsInMain: lwRaw.injectKnowsInMain !== false,
    allowHighRiskNsfw: lwRaw.allowHighRiskNsfw === true,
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
    bondGrowthMode: BOND_GROWTH_MODES.includes(lwRaw.bondGrowthMode) ? lwRaw.bondGrowthMode : "show",
    privateFacetEnabled: lwRaw.privateFacetEnabled !== false,
    intimacyPace: INTIMACY_PACES.includes(lwRaw.intimacyPace) ? lwRaw.intimacyPace : "normal",
    adultBackstageEnabled: lwRaw.adultBackstageEnabled !== false,
    adultIntimacyBoundary: ADULT_INTIMACY_BOUNDARIES.includes(lwRaw.adultIntimacyBoundary)
      ? lwRaw.adultIntimacyBoundary
      : "strict",
    desireTrackEnabled: lwRaw.desireTrackEnabled !== false,
    desireCooldownTurns: (() => {
      const dc = toFiniteNumber(lwRaw.desireCooldownTurns);
      return Number.isFinite(dc) ? Math.max(0, Math.min(20, Math.round(dc))) : 5;
    })(),
    desireAllowOverpower: lwRaw.desireAllowOverpower !== false,
    llmFirstMode: lwRaw.llmFirstMode === true,
    relationJudgmentMode: RELATION_JUDGMENT_MODES.includes(lwRaw.relationJudgmentMode)
      ? lwRaw.relationJudgmentMode
      : "independent",
    dedicatedEpistemicAudit: lwRaw.dedicatedEpistemicAudit === true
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
    skipLatestFloors,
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
      extraBody: String(raw.api?.extraBody || "").trim(),
      customHeaders: String(raw.api?.customHeaders || "").trim()
    },
    worldbook: {
      ...base.worldbook,
      ...(raw.worldbook || {}),
      autoExploreIndex: raw.worldbook?.autoExploreIndex !== false,
      entryPosition: WB_ENTRY_POSITIONS.includes(String(raw.worldbook?.entryPosition || "").trim())
        ? String(raw.worldbook.entryPosition).trim()
        : base.worldbook.entryPosition,
      entryRole: WB_ENTRY_ROLES.includes(String(raw.worldbook?.entryRole || "").trim())
        ? String(raw.worldbook.entryRole).trim()
        : base.worldbook.entryRole,
      entryDepth: (() => {
        const d = toFiniteNumber(raw.worldbook?.entryDepth);
        return Number.isFinite(d) ? Math.max(0, Math.min(999, Math.round(d))) : base.worldbook.entryDepth;
      })(),
      entryOrder: (() => {
        const o = toFiniteNumber(raw.worldbook?.entryOrder);
        return Number.isFinite(o) ? Math.max(0, Math.min(9999, Math.round(o))) : base.worldbook.entryOrder;
      })(),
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
  const rawBondKind = String(src["关系性质"] || src.bondKind || "").trim().slice(0, 80);
  card["关系性质"] = rawBondKind;
  if (src.bondKindLocked) card.bondKindLocked = true;
  if (src.nonRomanticLock) card.nonRomanticLock = true;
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
  card.backstageTendencyHint = String(src.backstageTendencyHint || "").trim().slice(0, 120);
  const rawDesireMode = String(src.desireTrackMode || "").trim().toLowerCase();
  card.desireTrackMode = DESIRE_TRACK_MODES.includes(rawDesireMode) ? rawDesireMode : "auto";
  const rawAff = String(src.affiliationTag || "").trim();
  card.affiliationTag = rawAff === "在册信徒" || rawAff === "门外人" ? rawAff : "";
  card.hostStanding = String(src.hostStanding || "").trim().slice(0, 20);
  card.archivedByPack = Boolean(src.archivedByPack);
  if (typeof src.stanceShiftHint === "string" && src.stanceShiftHint.trim()) {
    card.stanceShiftHint = src.stanceShiftHint.trim().slice(0, 40);
  }

  if (src.lastSeenFloor != null && Number.isSafeInteger(Number(src.lastSeenFloor))) {
    card.lastSeenFloor = Number(src.lastSeenFloor);
  }
  if (src.lastContactFloor != null && Number.isSafeInteger(Number(src.lastContactFloor))) {
    card.lastContactFloor = Number(src.lastContactFloor);
  }
  if (typeof src.lastContactTime === "string" && src.lastContactTime.trim()) {
    card.lastContactTime = src.lastContactTime.trim();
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
  if (src.bondGrowth && typeof src.bondGrowth === "object") {
    const normBg = normalizeBondGrowth(src.bondGrowth);
    if (normBg) card.bondGrowth = normBg;
  }
  if (card.nonRomanticLock) {
    if (card.relProfile) card.relProfile.romance = 0;
    delete card.intimateTurns;
  }
  return card;
}

export function normalizeBondGrowth(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const baseText = String(raw.baseText || "").trim().slice(0, 80);
  const baseSource = raw.baseSource === "player" ? "player" : "auto";
  const mode = raw.mode === "lock" ? "lock" : "grow";
  const stage = Math.max(0, Math.min(20, Math.round(Number(raw.stage) || 0)));
  const pressure = Math.max(0, Math.min(200, Math.round(Number(raw.pressure) || 0)));
  const rawDir = String(raw.direction || "").trim().toLowerCase();
  const direction = rawDir === "warm" || rawDir === "cool" || rawDir === "bend" ? rawDir : "";
  const evidence = Array.isArray(raw.evidence)
    ? raw.evidence
        .filter((e) => e && typeof e === "object" && String(e.note || e.tag || "").trim())
        .slice(-4)
        .map((e) => ({
          floor: Number.isSafeInteger(toSafeInt(e.floor)) ? toSafeInt(e.floor) : 0,
          tag: String(e.tag || "").trim().slice(0, 16),
          note: String(e.note || "").trim().slice(0, 48)
        }))
    : [];
  const lastShiftFloor = Number.isSafeInteger(toSafeInt(raw.lastShiftFloor)) ? toSafeInt(raw.lastShiftFloor) : -1;
  const pendingSinceFloor = Number.isSafeInteger(toSafeInt(raw.pendingSinceFloor)) ? toSafeInt(raw.pendingSinceFloor) : -1;
  const pendingMissed = Math.max(0, Math.min(5, Math.round(Number(raw.pendingMissed) || 0)));
  const surfaceLeft = Math.max(0, Math.min(2, Math.round(Number(raw.surfaceLeft) || 0)));
  const lastSurfacedFloor = Number.isSafeInteger(toSafeInt(raw.lastSurfacedFloor)) ? toSafeInt(raw.lastSurfacedFloor) : -1;
  const history = Array.isArray(raw.history)
    ? raw.history
        .filter((h) => h && typeof h === "object" && String(h.to || "").trim())
        .slice(-5)
        .map((h) => ({
          floor: Number.isSafeInteger(toSafeInt(h.floor)) ? toSafeInt(h.floor) : 0,
          storyTime: String(h.storyTime || "").trim().slice(0, 32),
          from: String(h.from || "").trim().slice(0, 80),
          to: String(h.to || "").trim().slice(0, 80),
          reason: String(h.reason || "").trim().slice(0, 40)
        }))
    : [];
  const unseen = Boolean(raw.unseen);
  return {
    baseText,
    baseSource,
    mode,
    stage,
    pressure,
    direction,
    evidence,
    lastShiftFloor,
    pendingSinceFloor,
    pendingMissed,
    surfaceLeft,
    lastSurfacedFloor,
    history,
    unseen
  };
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
  const involvedNpcs = Array.from(new Set(rawInvolved.map((n) => String(n || "").trim()).filter(Boolean))).slice(0, 6);
  const rawAware = Array.isArray(src.awareNpcs)
    ? src.awareNpcs
    : Array.isArray(src["知情者"])
      ? src["知情者"]
      : Array.isArray(src["亲历"])
        ? src["亲历"]
        : Array.isArray(src.witnesses)
          ? src.witnesses
          : [];
  const awareNpcs = Array.from(new Set(rawAware.map((n) => String(n || "").trim()).filter(Boolean))).slice(0, 6);
  const awareSet = new Set(awareNpcs);
  const rawBlind = Array.isArray(src.blindTargets)
    ? src.blindTargets
    : Array.isArray(src["盲区"])
      ? src["盲区"]
      : Array.isArray(src["盲区目标"])
        ? src["盲区目标"]
        : Array.isArray(src["不知情"])
          ? src["不知情"]
          : [];
  const blindTargets = Array.from(
    new Set(rawBlind.map((n) => String(n || "").trim()).filter((n) => n && !awareSet.has(n)))
  ).slice(0, 6);
  const rawBeats = Array.isArray(src.beats) ? src.beats : [];
  const beats = rawBeats
    .filter((b) => b && typeof b === "object" && String(b.summary || b.content || "").trim())
    .map((b) => ({
      floor: Number.isSafeInteger(toSafeInt(b.floor)) ? toSafeInt(b.floor) : safeFloor,
      storyTime: String(b.storyTime || "").trim(),
      location: String(b.location || "").trim().slice(0, 48),
      summary: String(b.summary || b.content || "").trim().slice(0, 140),
      witnesses: Array.isArray(b.witnesses)
        ? Array.from(new Set(b.witnesses.map((n) => String(n || "").trim()).filter(Boolean))).slice(0, 6)
        : []
    }))
    .slice(-4);
  const epistemicMode =
    src.epistemicMode === "v2" || awareNpcs.length > 0 || blindTargets.length > 0 || beats.length > 0
      ? "v2"
      : "";
  const fallout = String(src.fallout || src["余波"] || "").trim().slice(0, 80);

  const id = String(src.eventId || src.id || `tr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`).trim();
  const eventLocation = String(src.eventLocation || src.location || src["地点"] || "全域").trim() || "全域";
  const rawTierCap = String(src.tierCap || src["烈度上限"] || "").trim().toUpperCase();
  const tierCap = EVENT_TIERS.includes(rawTierCap) ? rawTierCap : "L2";
  const rawRadius = String(src.radius || src["半径"] || "").trim().toLowerCase();
  const radius = EVENT_RADII.includes(rawRadius) ? rawRadius : tierCap === "L1" ? "local" : tierCap === "L3" ? "city" : "network";
  const rawTrack = String(src.track || "").trim().toLowerCase();
  const track = EVENT_TRACKS.includes(rawTrack) ? rawTrack : "world";
  // Conservative migration: legacy visibility === "暗流" MUST NOT auto-map to isPrivate = true.
  // Phase 3 hard lock: track === "desire" ALWAYS forces isPrivate = true.
  const isPrivate = track === "desire" ? true : src.isPrivate === true;
  const rawGroupMode = String(src.groupMode || "").trim().toLowerCase();
  const groupMode = DESIRE_GROUP_MODES.includes(rawGroupMode) ? rawGroupMode : "solo";
  const rawWindow = String(src.triggerWindow || "").trim().toLowerCase();
  const triggerWindow = TRIGGER_WINDOWS.includes(rawWindow) ? rawWindow : "standard";
  const sceneDirective = String(src.sceneDirective || src["场景引导"] || "").trim().slice(0, 160);
  const morningEvidence = String(src.morningEvidence || src["清晨物证"] || "").trim().slice(0, 80);
  const backfilledOvernight = Boolean(src.backfilledOvernight);
  const unreadDot = Boolean(src.unreadDot);
  const inProgressRounds = Math.max(0, Math.round(toFiniteNumber(src.inProgressRounds) || 0));
  const rawExposure = String(src.exposure || src["暴露策略"] || "").trim().toLowerCase();
  const exposure = EVENT_EXPOSURES.includes(rawExposure)
    ? rawExposure
    : isPrivate
      ? "covert"
      : visibility === "暗流"
        ? "silent"
        : "overt";
  const visibleSymptom = String(src.visibleSymptom || src["外显破绽"] || "").trim().slice(0, 24);
  const overtAction = String(src.overtAction || src["明牌动作"] || "").trim().slice(0, 60);
  const panelRecord = String(src.panelRecord || src["后台实录"] || content).trim().slice(0, 240);
  const rawTriggers = Array.isArray(src.triggers)
    ? src.triggers
    : typeof src.triggers === "string" && src.triggers.trim()
      ? src.triggers.split(/[,，、;；|\n]+/)
      : [];
  const triggers = Array.from(
    new Set(rawTriggers.map((t) => String(t || "").trim().slice(0, 14)).filter((t) => t.length >= 2))
  ).slice(0, 8);
  const revealAnchor = String(src.revealAnchor || src["戳穿锚点"] || "").trim().slice(0, 80);
  const passiveDrift = String(src.passiveDrift || src["自主滑坡"] || "").trim().slice(0, 80);
  const npcAvailability = src.npcAvailability === "temporarily_away" ? "temporarily_away" : "present";
  const anchoredUnmetTarget = src.anchoredUnmetTarget ? String(src.anchoredUnmetTarget).trim().slice(0, 28) : null;
  const rawDeliv = String(src.deliveryState || "").trim().toLowerCase();
  const deliveryState = DELIVERY_STATES.includes(rawDeliv) ? rawDeliv : "pending";
  const deliveredCount = Math.max(0, Math.round(toFiniteNumber(src.deliveredCount) || 0));
  const mutedInMainChat = Boolean(src.mutedInMainChat);

  return {
    id,
    eventId: id,
    title,
    location: eventLocation,
    eventLocation,
    content,
    stage,
    visibility,
    scope,
    origin,
    involvedNpcs,
    awareNpcs,
    blindTargets,
    beats,
    ...(epistemicMode ? { epistemicMode } : {}),
    fallout,
    status,
    tierCap,
    radius,
    isPrivate,
    exposure,
    visibleSymptom,
    overtAction,
    panelRecord,
    triggers,
    revealAnchor,
    passiveDrift,
    npcAvailability,
    anchoredUnmetTarget,
    deliveryState,
    deliveredCount,
    mutedInMainChat,
    track,
    groupMode,
    triggerWindow,
    sceneDirective,
    morningEvidence,
    backfilledOvernight,
    unreadDot,
    inProgressRounds,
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

export function normalizeDirectorNote(raw = {}, { floor = 0 } = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const safeFloor = Number.isSafeInteger(toSafeInt(floor)) ? toSafeInt(floor) : 0;
  const rawKind = String(src.kind || "").trim().toLowerCase();
  const kind = DIRECTOR_KINDS.includes(rawKind) ? rawKind : "plot";
  const rawScope = String(src.scope || "").trim().toLowerCase();
  const scope = DIRECTOR_SCOPES.includes(rawScope) ? rawScope : "both";
  const rawIntensity = String(src.intensity || "").trim().toLowerCase();
  const intensity = DIRECTOR_INTENSITIES.includes(rawIntensity) ? rawIntensity : "natural";
  const maxLen = kind === "rule" ? 160 : 360;
  const text = String(src.text || "").trim().slice(0, maxLen);
  const rawText = String(src.rawText || "").trim().slice(0, 240);
  const rawStatus = String(src.status || "").trim().toLowerCase();
  // Physical lock: permanent rules ("rule") can NEVER transition to "done"
  const status =
    kind === "rule"
      ? rawStatus === "paused"
        ? "paused"
        : "active"
      : rawStatus === "paused" || rawStatus === "done"
        ? rawStatus
        : "active";
  return {
    id: String(src.id || `dn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`).trim(),
    kind,
    scope,
    intensity,
    text,
    rawText,
    status,
    targetNpcs: Array.isArray(src.targetNpcs)
      ? Array.from(new Set(src.targetNpcs.map((x) => String(x || "").trim()).filter(Boolean))).slice(0, 6)
      : [],
    elapsedTurns: kind === "rule" ? 0 : Math.max(0, Math.round(Number(src.elapsedTurns) || 0)),
    createdFloor: Number.isSafeInteger(toSafeInt(src.createdFloor)) ? toSafeInt(src.createdFloor) : safeFloor,
    lastTickFloor: Number.isSafeInteger(toSafeInt(src.lastTickFloor)) ? toSafeInt(src.lastTickFloor) : -1,
    doneFloor: status === "done" && Number.isSafeInteger(toSafeInt(src.doneFloor)) ? toSafeInt(src.doneFloor) : -1,
    doneNote: String(src.doneNote || "").trim().slice(0, 80),
    createdAt: Number(src.createdAt) || Date.now()
  };
}

/**
 * Idempotent cleanup for legacy rumors & knows:
 * - Backfills eventId onto matching rumors when unique trend/arc title matches
 * - Deduplicates world.rumors by eventId (keeps the latest entry per event)
 * - Removes rumors linked to isPrivate === true events
 * - Strips originNpc and involvedNpcs from rumor.heardBy and rumor-sourced knows
 */
export function sanitizeLegacyRumorsAndKnows(state) {
  if (!state || typeof state !== "object" || !state.world) return state;
  const trends = Array.isArray(state.world.trends) ? state.world.trends : [];
  const arcs = Array.isArray(state.world.arcs) ? state.world.arcs : [];
  const eventById = new Map();
  const titleMatches = [];

  for (const t of trends) {
    if (!t) continue;
    const eid = String(t.eventId || t.id || "").trim();
    if (!eid) continue;
    const involved = Array.isArray(t.involvedNpcs) ? t.involvedNpcs.filter(Boolean) : [];
    const info = { id: eid, title: String(t.title || "").trim(), involved, isPrivate: t.isPrivate === true };
    eventById.set(eid, info);
    if (info.title.length >= 2) titleMatches.push(info);
  }
  for (const a of arcs) {
    if (!a || !a.id) continue;
    const involved = [a.npc, a.partner].filter(Boolean);
    const info = { id: String(a.id).trim(), title: String(a.title || "").trim(), involved, isPrivate: a.isPrivate === true };
    if (!eventById.has(info.id)) eventById.set(info.id, info);
    if (info.title.length >= 2) titleMatches.push(info);
  }

  const rawRumors = Array.isArray(state.world.rumors) ? state.world.rumors : [];
  const privateRumorIds = new Set();
  const rumorMetaById = new Map();
  const byEventId = new Map();
  const cleanedOrder = [];

  for (let i = 0; i < rawRumors.length; i++) {
    const r = rawRumors[i];
    if (!r || typeof r !== "object") continue;
    let eid = String(r.eventId || "").trim();
    if (!eid) {
      const hay = `${r.rawFact || ""} ${r.content || ""}`;
      const hits = titleMatches.filter((m) => m.title && hay.includes(m.title));
      if (hits.length === 1) eid = hits[0].id;
    }
    if (eid) r.eventId = eid;
    const linked = eid ? eventById.get(eid) : null;
    if (r.isPrivate === true || linked?.isPrivate === true) {
      if (r.id) privateRumorIds.add(String(r.id));
      continue;
    }
    const involved = new Set([
      ...(Array.isArray(r.involvedNpcs) ? r.involvedNpcs.filter(Boolean) : []),
      ...(linked?.involved || [])
    ]);
    const origin = String(r.originNpc || "").trim();
    const excludeSet = new Set(involved);
    if (origin) excludeSet.add(origin);
    r.involvedNpcs = Array.from(involved);
    r.heardBy = Array.isArray(r.heardBy)
      ? Array.from(new Set(r.heardBy.map((n) => String(n || "").trim()).filter((n) => n && !excludeSet.has(n))))
      : [];

    if (eid) {
      const prevIdx = byEventId.get(eid);
      if (prevIdx !== undefined) {
        const prev = cleanedOrder[prevIdx];
        const prevTs = Number(prev?.updatedAt || prev?.createdAt) || 0;
        const curTs = Number(r.updatedAt || r.createdAt) || 0;
        if (curTs >= prevTs) {
          if (prev?.id && r.id && prev.id !== r.id) {
            rumorMetaById.set(String(prev.id), { excludeSet, eventId: eid });
          }
          cleanedOrder[prevIdx] = r;
        }
      } else {
        byEventId.set(eid, cleanedOrder.length);
        cleanedOrder.push(r);
      }
    } else {
      cleanedOrder.push(r);
    }
    if (r.id) rumorMetaById.set(String(r.id), { excludeSet, eventId: eid });
  }
  state.world.rumors = cleanedOrder;

  if (Array.isArray(state.world.ledger?.knows)) {
    state.world.ledger.knows = state.world.ledger.knows.filter((k) => {
      if (!k || typeof k !== "object") return false;
      if (k.source !== "rumor") return true;
      const npcName = String(k.npc || "").trim();
      const linkedEvt = k.eventId ? eventById.get(String(k.eventId).trim()) : null;
      if (linkedEvt?.isPrivate === true) return false;
      if (linkedEvt && npcName && linkedEvt.involved.includes(npcName)) return false;
      if (k.rumorId) {
        const rid = String(k.rumorId);
        if (privateRumorIds.has(rid)) return false;
        const rm = rumorMetaById.get(rid);
        if (rm && npcName && rm.excludeSet.has(npcName)) return false;
      }
      const factStr = String(k.fact || "");
      for (const m of titleMatches) {
        if (m.title && factStr.includes(m.title)) {
          if (m.isPrivate) return false;
          if (npcName && m.involved.includes(npcName)) return false;
        }
      }
      return true;
    });
  }
  return state;
}

function normalizePackData(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  try {
    return JSON.parse(JSON.stringify(raw));
  } catch {
    return {};
  }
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
  const cleanCooldownTimes = {};
  if (em.cooldownTimes && typeof em.cooldownTimes === "object") {
    for (const [k, v] of Object.entries(em.cooldownTimes)) {
      const sv = String(v || "").trim();
      if (k && sv) cleanCooldownTimes[k] = sv;
    }
  }
  const cleanDoorRejects = {};
  if (em.doorRejects && typeof em.doorRejects === "object") {
    for (const [k, v] of Object.entries(em.doorRejects)) {
      if (!k || !v || typeof v !== "object") continue;
      const fl = toSafeInt(v.floor);
      const cnt = Math.max(0, Math.round(toFiniteNumber(v.count) || 0));
      if (Number.isSafeInteger(fl) && cnt > 0) {
        cleanDoorRejects[k] = {
          floor: fl,
          storyTime: String(v.storyTime || "").trim(),
          count: cnt
        };
      }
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
  const normalized = {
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
      rumors: Array.isArray(w.rumors)
        ? w.rumors
            .filter((r) => r && typeof r === "object")
            .map((r) => {
              const deliv = String(r.deliveryState || "").trim().toLowerCase();
              return {
                ...r,
                eventId: String(r.eventId || "").trim(),
                involvedNpcs: Array.isArray(r.involvedNpcs)
                  ? Array.from(new Set(r.involvedNpcs.map((n) => String(n || "").trim()).filter(Boolean)))
                  : [],
                isPrivate: r.isPrivate === true,
                deliveryState: DELIVERY_STATES.includes(deliv) ? deliv : "pending",
                deliveredCount: Math.max(0, Math.round(toFiniteNumber(r.deliveredCount) || 0)),
                mutedInMainChat: Boolean(r.mutedInMainChat)
              };
            })
        : [],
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
      directorNotes: Array.isArray(w.directorNotes)
        ? (() => {
            const norm = w.directorNotes
              .map((n) => normalizeDirectorNote(n))
              .filter((n) => n.text);
            const open = norm.filter((n) => n.status !== "done").slice(0, MAX_DIRECTOR_NOTES);
            const done = norm.filter((n) => n.kind === "plot" && n.status === "done").slice(-6);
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
        cooldownTimes: cleanCooldownTimes,
        doorRejects: cleanDoorRejects,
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
              lastStoryTime: String(a.lastStoryTime || "").trim(),
              deliveryState: DELIVERY_STATES.includes(String(a.deliveryState || "").trim().toLowerCase())
                ? String(a.deliveryState).trim().toLowerCase()
                : "pending",
              deliveredCount: Math.max(0, Math.round(toFiniteNumber(a.deliveredCount) || 0)),
              mutedInMainChat: Boolean(a.mutedInMainChat),
              isPrivate: a.isPrivate === true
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
      scenePermeability: SCENE_PERMEABILITIES.includes(String(w.scenePermeability || "").trim().toLowerCase())
        ? String(w.scenePermeability).trim().toLowerCase()
        : "semi_open",
      l3Cooldown: (() => {
        const lc = w.l3Cooldown && typeof w.l3Cooldown === "object" ? w.l3Cooldown : {};
        const rem = toFiniteNumber(lc.remainingTurns);
        const prob = toFiniteNumber(lc.currentProb);
        return {
          remainingTurns: Number.isFinite(rem) ? Math.max(0, Math.round(rem)) : 0,
          currentProb: Number.isFinite(prob) ? Math.max(0, Math.min(1, prob)) : 0.12,
          awaitingMajorRoll: Boolean(lc.awaitingMajorRoll)
        };
      })(),
      highRiskNsfwCooldown: (() => {
        const hr = toFiniteNumber(w.highRiskNsfwCooldown);
        return Number.isFinite(hr) ? Math.max(0, Math.round(hr)) : 0;
      })(),
      desireCooldown: (() => {
        const dc = toFiniteNumber(w.desireCooldown);
        return Number.isFinite(dc) ? Math.max(0, Math.round(dc)) : 0;
      })(),
      desireHistory: Array.isArray(w.desireHistory)
        ? Array.from(new Set(w.desireHistory.map((x) => String(x || "").trim().slice(0, 48)).filter(Boolean))).slice(-MAX_DESIRE_HISTORY)
        : [],
      packOverrideMode: PACK_OVERRIDE_MODES.includes(String(w.packOverrideMode || "").trim().toLowerCase())
        ? String(w.packOverrideMode).trim().toLowerCase()
        : "auto",
      packData: normalizePackData(w.packData),
      activePresetId: String(w.activePresetId || "").trim().slice(0, 80),
      lastPresetId: String(w.lastPresetId || "").trim().slice(0, 80),
      workshopAutoPaused: Boolean(w.workshopAutoPaused),
      workshopFailStreak: Math.max(0, Math.round(toFiniteNumber(w.workshopFailStreak) || 0)),
      workshopLastFallback: String(w.workshopLastFallback || "").trim().slice(0, 160),
      worldbookIndex: (() => {
        const wi = w.worldbookIndex && typeof w.worldbookIndex === "object" ? w.worldbookIndex : {};
        return {
          hash: String(wi.hash || "").trim(),
          entities: Array.isArray(wi.entities) ? wi.entities : [],
          updatedAt: Number.isFinite(Number(wi.updatedAt)) ? Number(wi.updatedAt) : 0,
          partial: Boolean(wi.partial),
          totalCandidates: Math.max(0, Math.round(toFiniteNumber(wi.totalCandidates) || 0)),
          scannedCandidates: Math.max(0, Math.round(toFiniteNumber(wi.scannedCandidates) || 0))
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
      })(),
      epistemicGuard: (() => {
        const eg = w.epistemicGuard && typeof w.epistemicGuard === "object" ? w.epistemicGuard : {};
        const rules = Array.isArray(eg.correctionRules)
          ? eg.correctionRules.map((x) => String(x || "").trim().slice(0, 120)).filter(Boolean).slice(0, 3)
          : [];
        return {
          lastAuditFloor: Number.isSafeInteger(toSafeInt(eg.lastAuditFloor)) ? toSafeInt(eg.lastAuditFloor) : -1,
          lastStatus: String(eg.lastStatus || "").trim().slice(0, 24),
          lastSummary: String(eg.lastSummary || "").trim().slice(0, 80),
          correctionFloor: Number.isSafeInteger(toSafeInt(eg.correctionFloor)) ? toSafeInt(eg.correctionFloor) : -1,
          correctionRules: rules
        };
      })()
    }
  };
  return sanitizeLegacyRumorsAndKnows(normalized);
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
  const worldClone = deepClone(clean.world || {});
  // Exclude large rebuildable worldbook index cache from per-floor snapshots.
  delete worldClone.worldbookIndex;
  return {
    floor: Number.isSafeInteger(fl) ? fl : clean.lastProcessedFloor,
    storyTime: clean.storyTime,
    playerLocation: clean.playerLocation,
    playerAliases: [...clean.playerAliases],
    lastProcessedFloor: clean.lastProcessedFloor,
    lastProcessedSwipe: clean.lastProcessedSwipe,
    lastProcessedHash: clean.lastProcessedHash,
    npcs: deepClone(clean.npcs),
    world: worldClone
  };
}

export function restoreStateFromSnap(currentState, snap, maxSnapshotFloor = null) {
  const state = normalizeChatState(currentState);
  if (!snap || typeof snap !== "object" || !snap.npcs) return state;
  const preservedWbIndex = state.world?.worldbookIndex
    ? deepClone(state.world.worldbookIndex)
    : { hash: "", entities: [], updatedAt: 0 };
  const snapHasDirectorNotes = Boolean(snap.world && Array.isArray(snap.world.directorNotes));
  const preservedRuleNotes =
    !snapHasDirectorNotes && Array.isArray(state.world?.directorNotes)
      ? state.world.directorNotes.filter((n) => n && n.kind === "rule").map((n) => deepClone(n))
      : [];
  state.npcs = normalizeChatState({ npcs: snap.npcs }).npcs;
  state.world = normalizeChatState({ world: snap.world }).world;
  if (!snapHasDirectorNotes && preservedRuleNotes.length) {
    state.world.directorNotes = preservedRuleNotes;
  }
  if (!state.world.worldbookIndex?.hash && preservedWbIndex.hash) {
    state.world.worldbookIndex = preservedWbIndex;
  } else if (preservedWbIndex.entities?.length && !state.world.worldbookIndex?.entities?.length) {
    state.world.worldbookIndex = preservedWbIndex;
  }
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
 * Sync a user's manual NPC card edit or playerDirective onto the latest settled baseline FLOOR_SNAP
 * and any pending ROLL_GUARD preSnap entries for future/current floors so rerolling or swiping the
 * next AI reply NEVER erases the user's edit or directive (while explicit withdrawal clears it too).
 */
export function syncManualNpcEditToBaselineSnapshots(
  host,
  name,
  updatedCard,
  { settledFloor = -1, changedKeys = [], clearedDirective = false, switchedToAnimal = false } = {}
) {
  if (!host?.storage || !name || !updatedCard || typeof updatedCard !== "object") return;
  const safeSettled = toSafeInt(settledFloor);
  const keysToCopy = new Set([
    ...(Array.isArray(changedKeys) ? changedKeys : []),
    "tierLocked",
    "tier",
    "activityModeLocked",
    "bondKindLocked",
    "entityKindLocked",
    "entityKind",
    "nonRomanticLock",
    "relProfile",
    "privateMask",
    "habits",
    "intimateTurns",
    "bondScore",
    "hostilityScore"
  ]);
  if (Array.isArray(changedKeys) && (changedKeys.includes("关系性质") || changedKeys.includes("bondGrowth"))) {
    keysToCopy.add("bondGrowth");
  }

  const applyToSnap = (snap) => {
    if (!snap || typeof snap !== "object" || !snap.npcs || !snap.npcs[name]) return false;
    const dst = snap.npcs[name];
    for (const k of keysToCopy) {
      if (updatedCard[k] !== undefined) {
        dst[k] = deepClone(updatedCard[k]);
      }
    }
    if (Array.isArray(changedKeys) && changedKeys.length > 0) {
      if (updatedCard.userEditedAtFloor != null) dst.userEditedAtFloor = updatedCard.userEditedAtFloor;
      if (Array.isArray(updatedCard.userEditedFields)) dst.userEditedFields = [...updatedCard.userEditedFields];
      dst.lastUpdatedFloor = -1;
    }
    const dirTxt = String(updatedCard.playerDirective || "").trim();
    if (dirTxt) {
      dst.playerDirective = dirTxt;
    } else if (clearedDirective) {
      delete dst.playerDirective;
    }
    if (switchedToAnimal && Array.isArray(snap.world?.ledger?.knows)) {
      const targetLower = String(name).trim().toLowerCase();
      snap.world.ledger.knows = snap.world.ledger.knows.filter((k) => {
        if (!k || k.source !== "rumor") return true;
        if (Array.isArray(k.npcs) && k.npcs.some((n) => String(n || "").trim().toLowerCase() === targetLower)) return false;
        const owner = String(k.npc || "").trim().toLowerCase();
        if (owner === targetLower) return false;
        if (owner.includes(" × ") && owner.split(" × ").some((p) => p.trim() === targetLower)) return false;
        return true;
      });
    }
    return true;
  };

  // 1. Update preSnap entries in ROLL_GUARD for floors >= settledFloor (when settledFloor >= 0) or all pending preSnaps
  const guard = loadRollGuard(host);
  let guardChanged = false;
  for (const entry of guard.floors || []) {
    if (!entry || typeof entry !== "object" || !entry.preSnap) continue;
    const entryFloor = toSafeInt(entry.floor);
    const shouldSyncPre =
      Number.isSafeInteger(safeSettled) && safeSettled >= 0
        ? Number.isSafeInteger(entryFloor) && entryFloor >= safeSettled
        : true;
    if (shouldSyncPre && applyToSnap(entry.preSnap)) {
      guardChanged = true;
    }
  }
  if (guardChanged) {
    saveRollGuard(host, guard);
  }

  // 2. Update FLOOR_SNAP at the latest settled floor so DELETE/ROLLBACK/REGENERATE restores user's edits & directive
  if (Number.isSafeInteger(safeSettled) && safeSettled >= 0) {
    const snap = host.storage.readMessageMeta?.(safeSettled, KEYS.FLOOR_SNAP);
    if (snap && typeof snap === "object" && snap.npcs && applyToSnap(snap)) {
      host.storage.writeMessageMeta?.(safeSettled, KEYS.FLOOR_SNAP, snap, { deferSave: true });
      host.storage.flushChatSave?.();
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
