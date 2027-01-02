export const VERSION = "4.7.1";
export const PLUGIN_NAME = "NPC Life · 活世界";

// Brand-new independent storage keys (zero collision with legacy Bifa)
export const KEYS = {
  SETTINGS: "npclife_v4_settings",
  CHAT_STATE: "npclife_v4_chat",
  FLOOR_SNAP: "npclife_v4_snap",
  ROLL_GUARD: "npclife_v4_roll_guard",
  EXT_SETTINGS_SLOT: "npc_life_v4",
  PROMPT_INJECT_ID: "npc_life_v4_world",
  STAGE_INJECT_ID: "npc_life_v4_stage",
  WORLDBOOK_ENTRY_NAME: "【NPC Life】NPC幕后生活",
  WORLDBOOK_MARKER: "<!-- NPCLIFE_V4_WB -->"
};

export const MAX_FLOOR_SNAPSHOTS = 10;
export const MAX_FLOOR_ROLL_VERSIONS = 3;
export const MAX_HEARD_RUMORS_PER_NPC = 4;
export const HEARD_RUMOR_FADE_FLOORS = 6;
export const DETAIL_STATUS_FIELDS = ["生活状态", "衣物/随身物", "伤势/体力"];
export const MAX_DIAGNOSTIC_LOGS = 5;
export const MAX_TERMINAL_LEDGER = 25;
export const MAX_RUMORS = 20;
export const MAX_QUEUE = 12;
export const MAX_WORLD_TRENDS = 5;
export const MAX_ACTIVE_WORLD_EVENTS = 3;
export const MAX_L3_ACTIVE_EVENTS = 1;
export const MAX_L1_L2_ACTIVE_EVENTS = 5;
export const MAX_DESIRE_ACTIVE_EVENTS = 1;
export const MAX_DESIRE_HISTORY = 10;
export const EVENT_TIERS = ["L1", "L2", "L3"];
export const EVENT_TRACKS = ["world", "desire"];
export const DESIRE_GROUP_MODES = ["solo", "clash", "coop", "overpower"];
export const TRIGGER_WINDOWS = ["standard", "sleep_intercept", "location_bust", "sealed_ambush"];
export const DESIRE_TRACK_MODES = ["auto", "allow", "block"];
export const EVENT_RADII = ["local", "network", "city"];
export const EVENT_EXPOSURES = ["covert", "overt", "silent"];
export const SCENE_PERMEABILITIES = ["sealed", "semi_open", "open"];
export const DELIVERY_STATES = ["pending", "in_progress", "consumed"];
export const PACK_OVERRIDE_MODES = ["auto", "off"];
export const WORKSHOP_STORAGE_KEY = "st_npc_life_workshop_v1";
export const MAX_INTERACTIONS = 15;
export const MAX_ARCS = 20;
export const MAX_RELATIONS = 30;
export const MAX_SUBJECTIVE_NOTES = 4;
export const MAX_NPC_CIRCLES = 2;
export const MAX_NPC_HABITS = 3;
export const HABIT_STAGES = ["seed", "forming", "wavering", "formed"];
export const HABIT_SOURCES = ["worldbook", "prose", "panel"];
export const TRAIT_EVOLUTION_PACES = ["slow", "standard", "fast"];
export const BOND_GROWTH_MODES = ["off", "silent", "show"];
export const INTIMACY_PACES = ["restrained", "normal", "active"];
export const ADULT_INTIMACY_BOUNDARIES = ["strict", "harem", "open"];
export const INTIMACY_PACE_MULT = { restrained: 0.7, normal: 1.0, active: 1.4 };
export const MASK_VISIBILITIES = ["open", "blindspot", "private"];
export const MASK_INHIBITION_GATES = ["private", "blindspot", "open"];
export const TENSION_SIGNALS = ["none", "mild", "strong", "opportunity", "cooldown", "rejected", "released"];
export const BOUNDARY_FEEDBACKS = ["unnoticed", "condoned", "reprimanded"];

export const WORLD_FLAVOR_DEFS = [
  {
    key: "daily",
    label: "人间烟火",
    hint: "以柴米油盐、本职生计与街坊琐事为底色；风平浪静是常态，小事完结就散，不硬扯阴谋或围着主角转。"
  },
  {
    key: "adventure",
    label: "轻喜冒险",
    hint: "轻松明快带点翻车笑料：抢委托、分赃拌嘴、赶路小插曲与同伴互相吐槽，少苦大仇深。"
  },
  {
    key: "intrigue",
    label: "暗流权谋",
    hint: "表面体面客套、私下利益试探；消息常分公开口径与私下实情，但仍受信息边界与筹码约束。"
  },
  {
    key: "factions",
    label: "势力争霸",
    hint: "侧重地盘资源、拉拢结盟、试探底线与声势消长；每次扩张与交锋都计较实际代价。"
  },
  {
    key: "survival",
    label: "乱世求生",
    hint: "物资紧缺、秩序松动、信任昂贵；小人物先顾温饱与退路，承诺与人情都很值钱。"
  },
  {
    key: "mystery",
    label: "怪谈秘史",
    hint: "旧事余波、口耳相传的蹊跷细节与禁忌线索暗中浮现，但保持克制留白，不神神叨叨剧透。"
  }
];

export const WB_FIELD_DEFS = [
  { key: "身份锚点", label: "身份锚点", group: "core" },
  { key: "位置", label: "位置", group: "minimal" },
  { key: "当前在做", label: "当前在做", group: "minimal" },
  { key: "当前状态", label: "当前状态", group: "minimal" },
  { key: "生活状态", label: "生活状态", group: "core" },
  { key: "近期关键事件", label: "近期关键事件", group: "memory" },
  { key: "未完成事项", label: "未完成事项 / 承诺", group: "promises" },
  { key: "心事", label: "心事", group: "inner" },
  { key: "藏起来的打算", label: "藏起来的打算", group: "inner" },
  { key: "当前目标", label: "当前目标", group: "inner" },
  { key: "接下来想做", label: "接下来想做", group: "inner" },
  { key: "衣物/随身物", label: "衣着 / 随身物", group: "detail" },
  { key: "伤势/体力", label: "伤势 / 体力", group: "detail" }
];

export const WB_ENTRY_POSITIONS = [
  "at_depth",
  "after_character_definition",
  "before_character_definition",
  "after_author_note",
  "before_author_note",
  "after_example_messages",
  "before_example_messages",
  "preserve"
];
export const WB_ENTRY_ROLES = ["system", "user", "assistant"];

const DETAIL_STATUS_SET_CONST = new Set(DETAIL_STATUS_FIELDS);
export const WB_PRESETS = {
  // Default full excludes 藏起来的打算 (anti-spoiler) and optional detail status fields (opt-in via custom checkboxes or detailStatusFields)
  full: WB_FIELD_DEFS.filter((f) => f.key !== "藏起来的打算" && !DETAIL_STATUS_SET_CONST.has(f.key)).map((f) => f.key),
  minimal: ["位置", "当前在做", "当前状态"]
};

export function getEnabledDetailFields(settings) {
  const wb = settings?.worldbook || {};
  const mode = wb.injectMode || "full";
  if (mode === "custom") {
    const list = Array.isArray(wb.customFields) ? wb.customFields : [];
    return DETAIL_STATUS_FIELDS.filter((f) => list.includes(f));
  }
  if (settings?.livingWorld?.detailStatusFields === true) {
    return [...DETAIL_STATUS_FIELDS];
  }
  return [];
}

export const NPC_STANCES = ["亲密", "友善", "中立", "戒备", "敌对"];
export const NPC_BOND_KINDS = ["暧昧恋人", "挚友同袍", "师长亲人", "随从部下", "合作同路"];
export const NPC_REL_POOL_NEGATIVE = ["陌生", "疏离", "忌惮", "厌恶", "敌视", "对抗"];
export const NPC_REL_POOL_POSITIVE = ["熟人", "兴趣", "亲近感", "友情", "信赖", "挚友", "搭档", "过命交情"];
export const NPC_REL_POOL_ASYMMETRIC = ["尊敬", "敬畏", "憧憬", "庇护", "怜悯", "愧疚", "师徒情"];
export const NPC_REL_POOL_DARK = ["依存", "执着", "独占", "病态纠葛"];
export const NPC_REL_POOL_ROMANTIC = ["恋心", "暧昧", "恋人", "伴侣"];
export const NPC_REL_QUICK_PICKS = ["熟人", "亲近感", "友情", "信赖", "挚友", "搭档", "尊敬", "师徒情", "疏离", "敌视"];
export const NPC_INTERACTION_SIGNALS = [
  "亲密升温",
  "并肩相助",
  "照拂关怀",
  "暂且合作",
  "正式归顺",
  "缓和破冰",
  "冷淡拒斥",
  "冲突敌对",
  "心理击穿/彻底折服",
  "彻底决裂"
];
export const NPC_BREAKTHROUGH_SIGNALS = ["心理击穿/彻底折服", "彻底决裂"];
export const RELATION_JUDGMENT_MODES = ["independent", "follow_prose"];
export const NPC_TIERS = ["core", "normal", "minor"];
export const NPC_ENTITY_KINDS = ["normal", "animal"];
export const PLAYER_ROLES = ["auto", "villain"];
export const NPC_ACTIVITY_MODES = ["坐镇幕后", "一线奔走", "受制/边缘"];
export const ARBITER_MODES = ["off", "auto", "slow"];
export const CLOCK_FACTIONS = ["正义", "中立", "反派"];
export const REASONING_EFFORT_LEVELS = ["default", "off", "low", "medium", "high", "max"];
export const WORLD_EVENT_STAGES = ["萌芽", "发酵", "高潮", "尾声"];
export const WORLD_EVENT_VISIBILITIES = ["暗流", "传闻", "公开"];
export const WORLD_EVENT_PACES = ["calm", "normal", "lively"];
export const STAGE_INJECT_PACES = ["normal", "restrained", "off"];
export const SETTINGS_PRESET_DEFS = [
  {
    key: "coexist",
    icon: "🌿",
    label: "轻量共存",
    tag: "多插件推荐",
    desc: "极简字段防撞车 · 隔 2 轮更新 · 仅关键时刻出牌"
  },
  {
    key: "balanced",
    icon: "⚖️",
    label: "标准平衡",
    tag: "单插件默认",
    desc: "全量档案 · 每轮更新 · 活世界与省流兼顾"
  },
  {
    key: "ensemble",
    icon: "🎭",
    label: "群像大戏",
    tag: "强后台生态",
    desc: "高频活世界 · 自动离场群像 · 支线更热闹"
  },
  {
    key: "silent",
    icon: "🧊",
    label: "静默后台",
    tag: "零打扰正文",
    desc: "纯面板记录与后台演活世界，不往正文插嘴"
  }
];
export const MAX_WORLD_ECHOES = 4;
export const MAX_NPC_ECHOES_PER_NPC = 2;
export const ECHO_STAGES = ["dormant", "ripe", "surfaced", "healed", "resolved"];
export const MAX_WORLD_DIRECTIONS = 3;
export const MAX_DIRECTOR_NOTES = 12;
export const DIRECTOR_KINDS = ["plot", "rule"];
export const DIRECTOR_SCOPES = ["both", "backstage", "main"];
export const DIRECTOR_INTENSITIES = ["gentle", "natural", "urgent"];
export const DIRECTION_HORIZONS = {
  near: { key: "near", label: "近期", icon: "🔥", rangeLabel: "约3~6轮", minTurns: 3, maxTurns: 6 },
  mid: { key: "mid", label: "中期", icon: "🌊", rangeLabel: "约7~14轮", minTurns: 7, maxTurns: 14 },
  long: { key: "long", label: "长线", icon: "🕯️", rangeLabel: "约15~30轮", minTurns: 15, maxTurns: 30 }
};

export const CLOCK_OUTCOMES = {
  dead: { label: "死亡", icon: "💀", fatal: true },
  critical: { label: "危急", icon: "⚠️", fatal: false },
  missing: { label: "失踪", icon: "🌫️", fatal: false },
  leave: { label: "离开 / 远行", icon: "🧳", fatal: false },
  betray: { label: "反目 / 背叛", icon: "🗡️", fatal: false },
  world_event: { label: "全局大事件", icon: "🌍", fatal: false }
};

export const GENERIC_TITLES = new Set([
  "店员", "小二", "伙计", "服务员", "侍者", "保安", "守卫", "卫兵", "士兵",
  "司机", "车夫", "船夫", "路人", "行人", "市民", "村民", "陌生人", "男人", "女人",
  "老人", "老头", "老太", "小孩", "黑衣人", "神秘人", "摊主", "老板"
]);

export const PLACEHOLDER_NPC_NAMES = new Set([
  "角色名", "正式名", "NPC名", "npc名", "角色姓名", "人物名", "姓名", "名字",
  "角色A", "角色B", "角色C", "人物A", "人物B", "某角色", "示例角色",
  "在场NPC状态更新", "离场NPC状态更新", "NPC状态更新", "角色状态更新", "状态更新",
  "NPC列表", "角色列表", "离场NPC", "在场NPC"
]);

export function createDefaultSettings() {
  return {
    version: 4,
    enabled: true,
    autoUpdate: true,
    autoUpdateInterval: 1, // 1..5: update every N assistant replies
    skipLatestFloors: 0, // 0..3: skip latest N unstable assistant replies on auto-update (anti-reroll waste)
    autoTrack: true,
    minReplyChars: 120,
    recentReplyCount: 2,
    showFloatingButton: true,
    orbAutoHideEdge: true,
    showOrbPulse: true,
    autoCheckUpdate: true,
    uiLayout: "auto", // "auto" | "desktop" | "mobile"

    // Sub-API config (STRICTLY secondary API only, 0 main-model fallback)
    apiProfiles: [], // [{ id, name, apiurl, key, model, direct, temperature, sendTemperature, reasoningEffort, extraBody, customHeaders, maxTokens, timeoutSec }]
    activeApiProfileId: "",
    api: {
      apiurl: "",
      key: "",
      model: "",
      direct: true,
      temperature: 0.5,
      sendTemperature: true,
      reasoningEffort: "default",
      extraBody: "",
      customHeaders: "",
      maxTokens: 4096,
      timeoutSec: 180,
      apiRetryCount: 1
    },

    // Prompt & custom segments
    compactPrompt: true,
    prefillJson: false,
    customSystemPrompt: "",
    customSegments: [],

    // Worldbook read/write & export filtering (Default: full per user preference; 1-click minimal)
    worldbook: {
      readEnabled: true,
      autoExploreIndex: true, // Auto background worldbook exploration indexing (static hash, capped batches, circuit-breaker protected)
      writeTarget: "chat", // "chat" | "primary" | "off"
      entryPosition: "at_depth", // "at_depth" | "after_character_definition" | "before_character_definition" | ... | "preserve"
      entryRole: "system", // "system" | "user" | "assistant" (when entryPosition === "at_depth")
      entryDepth: 3, // 0..999 (when entryPosition === "at_depth")
      entryOrder: 100, // 0..9999
      nativeInjectFallback: true, // If worldbook write is off or TavernHelper unavailable, inject NPC table via ST native setExtensionPrompt
      injectDepth: 3, // IN_CHAT depth for ST native setExtensionPrompt (0..10)
      excludeKeywords: [],
      syncLivingWorldPublic: false,
      injectMode: "full", // "full" | "minimal" | "custom"
      customFields: [...WB_PRESETS.full]
    },

    // Living world & fate clocks
    livingWorld: {
      enabled: true,
      worldTrendsEnabled: true,
      injectWorldEventsInMain: true,
      injectRumorsInMain: true,
      injectKnowsInMain: true,
      allowHighRiskNsfw: false,
      worldEventPace: "normal", // "calm" | "normal" | "lively"
      maxActiveWorldEvents: 3, // 1..5 active auto-created/tracked world events
      secretScriptEnabled: true, // Inject in-scene NPCs' hidden plans as actor subtext (max 3, Show Don't Tell)
      stageInjectEnabled: true, // Dedicated depth=1 stage channel for OOC-subordinate actor subtext & encounters
      stageInjectPace: "normal", // "normal" | "restrained" | "off"
      stageInjectDepth: 1,
      stageInjectRole: "system", // "system" | "user"
      npcInteractionsEnabled: true, // 0-extra-request off-stage NPC-to-NPC interactions
      arcIntensity: "normal", // "off" | "normal" | "lively": off-stage multi-beat arc director
      encounterFrequency: "normal", // "off" | "low" | "normal" | "high"
      worldFriction: "gentle", // "gentle" | "realistic" | "hardcore"
      playerRole: "auto", // "auto" | "villain"
      proseSurfacingEnabled: true,
      fateClocks: true,
      autoCreateClocksFromProse: true,
      maxDynamicWorldClocks: 1, // 0..5 active dynamic world clocks; main clocks remain unlimited
      arbiterMode: "off", // "off" | "auto" | "slow"
      serialDualPotIsolation: false, // Experimental serial dual-pot: pot 1 on-stage w/ prose, 1s gap, pot 2 off-stage 0-prose
      godView: false,
      autoScanWorldbook: false,
      worldFlavors: [], // 0..2 keys from WORLD_FLAVOR_DEFS (empty = auto-follow prose)
      breezeEnabled: true, // 0-cost local breeze draw + thread convergence
      subjectiveMemoryEnabled: true, // Core/normal 1st-person subjective diary + stance re-eval
      naturalLeaveEnabled: true, // Natural leave rhythm after long stay + return-with-traces
      echoesEnabled: true, // Delayed consequences (world) & triggerable psychological imprints (NPC)
      detailStatusFields: false, // Default OFF: prevents sub-API from inventing outfit/stamina/routine conflicts with card status bars
      traitEvolutionPace: "standard", // "slow" | "standard" | "fast"
      bondGrowthMode: "show", // "off" | "silent" | "show" (core NPCs only, 0 extra API calls)
      privateFacetEnabled: true, // Dynamic Mask Modulator: private facet & active intimacy
      intimacyPace: "normal", // "restrained" | "normal" | "active" (0.7 / 1.0 / 1.4)
      adultBackstageEnabled: true, // Realistic adult backstage ledger (default ON per user request)
      adultIntimacyBoundary: "strict", // "strict" | "harem" | "open"
      desireTrackEnabled: true, // Unified desire track inside world.trends[] (default ON, forced isPrivate=true)
      desireCooldownTurns: 5, // Cooldown turns after a desire event settles
      desireAllowOverpower: true, // Allow clash/coop escalation or overpower ambush
      llmFirstMode: false, // Lab experimental: pure LLM-driven mode (skip redundant post-turn regexes, unified bondGrowth relation output, cold-fact Depth 1 stage)
      relationJudgmentMode: "independent", // Lab llmFirstMode sub-mode: "independent" (hysteresis + breakthrough valve) | "follow_prose" (defer to prose & card status bar)
      dedicatedEpistemicAudit: false // Lab experimental: +1 serial lightweight sub-API call strictly for anti-omniscience & cognitive auditing (OFF = normal, ON = stronger)
    },

    // Cost control & token slimming
    cost: {
      maxSubApiCallsPerTurn: 3,
      maxNpcsPerUpdate: 6, // Max NPCs refined per update request (0 = unlimited)
      tokenSlimMode: true,
      worldbookCharCap: 6000,
      replyCharCap: 0, // 0 = do not truncate prose (default)
      skipIdleTurns: false // false = off-stage NPCs update every turn (default)
    },

    _migratedFromLegacy: false
  };
}

export function createEmptyChatState() {
  return {
    version: 4,
    storyTime: "",
    playerLocation: "",
    playerAliases: [],
    lastProcessedFloor: -1,
    lastProcessedSwipe: -1,
    lastProcessedHash: "",
    updateCount: 0,
    lastUpdateAt: 0,
    npcs: {}, // { [name]: NpcCard }
    world: {
      ledger: { knows: [] },
      rumors: [],
      queue: [],
      trends: [], // [{ id, title, location, content, stage, visibility, scope, origin, involvedNpcs, fallout, status, stageRounds, lastStageFloor, createdFloor, settledFloor, storyTime, createdAt }]
      worldEventMeta: {
        lastCreateFloor: -1,
        recentSeeds: [],
        quietTurns: 0
      },
      interactions: [], // [{ id, npcs, location, summary, storyTime, createdAt }]
      relations: [], // [{ id, npcs, tag, note, secretTo, updatedFloor, storyTime }]
      arcs: [], // [{ id, npc, partner, title, motif, status, step, totalSteps, outcomeTone, lastBeatSummary, fallout, location, surfacedOnStage, startedFloor, lastStepFloor, lastStoryTime }]
      arcMeta: {
        nextArcFloor: -1,
        recentMotifs: [],
        npcRecentTitles: {},
        npcActivityTrack: {},
        recentCoop: { sig: "", streak: 0, lastFloor: -1 }
      },
      clocks: [],
      directions: [], // [{ id, text, horizon, status, progress, targetTurns, elapsedTurns, createdFloor, lastTickFloor, lastTwist, lastNote, targetNpcs, doneFloor, createdAt }]
      directorNotes: [], // [{ id, kind, scope, intensity, text, rawText, status, targetNpcs, elapsedTurns, createdFloor, lastTickFloor, doneFloor, doneNote, createdAt }]
      echoes: [], // [{ id, kind, owner, originCause, currentForm, evolutionLog, triggers, location, stage, createdFloor, readyFloor, lastTriggeredFloor, triggerCount, revealed, storyTime, createdAt }]
      deletedEchoSigs: [],
      deceased: {}, // { [name]: { at, reason, clockId, revealed, revealedAt, location, traces } }
      clockScanHashes: [],
      lastStoryDate: "",
      lastStoryDayNum: 0,
      arbiterMeta: {
        lastRunFloor: -1,
        lastSummary: "",
        runCount: 0
      },
      encounterMeta: {
        pinnedNpc: "",
        blockedNpcs: [],
        cooldowns: {},
        cooldownTimes: {},
        doorRejects: {},
        inSceneStreak: {},
        naturalLeaveDeferUntil: {},
        lastInScene: [],
        lastInSceneFloor: -1,
        secretRepeat: {},
        mindRepeat: {},
        lastGlobalEncounterFloor: -1,
        lastAmbientSurfaceFloor: -1,
        surfacedRumorIds: [],
        surfacedOutreachIds: [],
        surfacedEventIds: []
      },
      scenePermeability: "semi_open", // "sealed" | "semi_open" | "open"
      l3Cooldown: { remainingTurns: 0, currentProb: 0.12 },
      highRiskNsfwCooldown: 0,
      desireCooldown: 0,
      desireHistory: [],
      worldbookIndex: { hash: "", entities: [], updatedAt: 0, partial: false, totalCandidates: 0, scannedCandidates: 0 },
      packOverrideMode: "auto",
      packData: {},
      activePresetId: "",
      lastPresetId: "",
      workshopAutoPaused: false,
      workshopFailStreak: 0,
      workshopLastFallback: "",
      sceneState: {
        mode: "",
        doorLocked: false,
        floor: -1,
        raw: ""
      },
      epistemicGuard: {
        lastAuditFloor: -1,
        lastStatus: "",
        lastSummary: "",
        correctionFloor: -1,
        correctionRules: []
      }
    }
  };
}

export function createBlankNpcCard(overrides = {}) {
  return {
    身份锚点: "",
    对主角立场: "",
    关系性质: "",
    活动模式: "",
    aliases: [],
    tracked: true,
    tier: "normal",
    tierLocked: false,
    位置: "",
    当前在做: "",
    当前状态: "",
    生活状态: "",
    心事: "",
    藏起来的打算: "",
    当前目标: "",
    接下来想做: "",
    近期关键事件: "",
    未完成事项: [],
    主观小记: [],
    圈子: [],
    habits: [],
    scenePressure: null,
    relationalStance: null,
    privateMask: null,
    backstageTendencyHint: "",
    desireTrackMode: "auto",
    affiliationTag: "",
    hostStanding: "",
    archivedByPack: false,
    "衣物/随身物": "",
    "伤势/体力": "",
    ...overrides
  };
}
