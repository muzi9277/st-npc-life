import { WORKSHOP_STORAGE_KEY } from "./constants.js";
import { callSubApi, parseJsonRobust } from "./api.js";

export const SHARE_CODE_PREFIX = "STNPCLIFE3:";
export const LEGACY_SHARE_CODE_PREFIX = "STNPCLIFE1:";
export const DEFAULT_PRESET_NAME = "未命名预设";
export const MAX_CARD_DRAFT_CACHE = 30;
export const MAX_PRESET_HISTORY = 10;

export const PROMPT_SLOTS = {
  world_tone: {
    id: "world_tone",
    label: "世界底色",
    help: "这个世界的常识：什么年代、靠什么谋生、什么事算正常、什么事算出格（默认留空，不额外约束）。",
    maxChars: 240,
    default: "",
    targets: ["main", "arbiter", "world_event"]
  },
  daily_rhythm: {
    id: "daily_rhythm",
    label: "日常节奏",
    help: "没大事时角色怎么过日子，小事要不要及时收尾。",
    maxChars: 220,
    default: "优先过本职生计（风平浪静是常态，小事完结就散，不硬编阴谋）；仅有关联/利益者产生交集。",
    targets: ["main", "arbiter"]
  },
  event_intensity: {
    id: "event_intensity",
    label: "事件烈度",
    help: "小事/中事/大事各自最大能闹到什么程度，可附上本题材的例子（默认留空，按常规波澜）。",
    maxChars: 280,
    default: "",
    targets: ["main", "arbiter", "world_event"]
  },
  event_flavor: {
    id: "event_flavor",
    label: "事件口味",
    help: "你想多看哪类幕后事：结伴照应、暗中较劲、打听消息、流言八卦、借故找主角等。",
    maxChars: 320,
    default:
      "关系好的搭档可结伴帮忙、吐槽拌嘴、吐露心声或互相照应；有分歧、利益冲突或戒心者可争执、竞争、试探、暗中调查、避嫌或递消息。「坐镇幕后」者通常通过托人带话、发消息/写信、调动第三方或改「世界近况」施压。",
    targets: ["arbiter", "main"]
  },
  psychology: {
    id: "psychology",
    label: "心理结算",
    help: "角色态度怎么变、情绪多久消、真心话和外在表现怎么分开。",
    maxChars: 260,
    default:
      "评估只看事实与底线，禁廉价洗白「敌对/戒备」，独立非嘴臭；情绪有惯性（真心话放「心事」，外显写「当前状态」）；文风随正文与世界书，非古风禁滑古风/权谋腔。",
    targets: ["main", "arbiter"]
  },
  intimacy: {
    id: "intimacy",
    label: "私密与欲念尺度",
    help: "亲密张力、暗面和欲念推进到什么程度；建议只对有铺垫的角色生效，保留拒绝和犹豫。",
    maxChars: 300,
    default: "角色独处私生活忠于其性格、世界书基调与既有正文尺度；偏清水日常则保持克制，不强插逾矩内容。",
    targets: ["main", "desire"]
  },
  canon_guard: {
    id: "canon_guard",
    label: "同人防串戏",
    help: "借用作品背景玩原创或平行宇宙时，写明只借常识和势力，不刷原作角色（默认留空）。",
    maxChars: 220,
    default: "",
    targets: ["main", "arbiter", "world_event"]
  },
  stage_landing: {
    id: "stage_landing",
    label: "暗流落地方式",
    help: "幕后动静怎么在主对话里露出来（神态、动作、潜台词、传闻），只管剧情表现。",
    maxChars: 260,
    default:
      "角色按自身意图与利害行事（勿无底线洗白迎合，独立不等于嘴臭）；以下焦点与场外动静本轮正文必须落地进神态、动作或潜台词，严禁跳过忽略或旁白直白报幕。",
    targets: ["stage"]
  }
};

export const PROMPT_SLOT_IDS = Object.keys(PROMPT_SLOTS);

export const WORKSHOP_L3_CAPS = [
  {
    id: "mild",
    label: "平淡日常",
    hint: "校园/普通职场：最大仅限社团危机、论坛爆料、学园祭/项目事故、竞选/考核风波，代码级拦截凶杀、绑架、超自然或破产"
  },
  {
    id: "normal",
    label: "正常波澜",
    hint: "常规都市/奇幻：允许秘密曝光、派系决裂、利益倾轧"
  },
  {
    id: "high",
    label: "狗血高压",
    hint: "武侠/末世/暗黑：放开生死危机与重大变故（不自动打开高风险成人开关）"
  }
];

export const WORKSHOP_SCALE_CHIPS = [
  "慢热自然相处",
  "暧昧吃醋拉扯",
  "表面克制私下上头",
  "NSFW欲念强化",
  "强占有欲偏执"
];

export const WORKSHOP_EVENT_CHIPS = [
  "各自忙正事与打听消息",
  "暗中较劲与站队",
  "借故找主角独处",
  "替主角瞒事擦屁股"
];

const ARBITER_DAILY_RHYTHM_DEFAULT = "小事完结就散，风平浪静是常态；";

const memoryStoreFallback = new Map();

function readRawStore() {
  try {
    if (typeof localStorage !== "undefined" && localStorage.getItem) {
      return localStorage.getItem(WORKSHOP_STORAGE_KEY) || "";
    }
  } catch {}
  return memoryStoreFallback.get(WORKSHOP_STORAGE_KEY) || "";
}

function writeRawStore(text) {
  try {
    if (typeof localStorage !== "undefined" && localStorage.setItem) {
      localStorage.setItem(WORKSHOP_STORAGE_KEY, text);
      return true;
    }
  } catch {}
  memoryStoreFallback.set(WORKSHOP_STORAGE_KEY, text);
  return true;
}

export function normalizeL3IntensityCap(val) {
  const clean = String(val || "").trim().toLowerCase();
  if (clean === "mild" || clean === "normal" || clean === "high") return clean;
  return "normal";
}

function normalizePromptTextForCompare(text) {
  return String(text ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n");
}

export function hasSlotOverride(slotId, preset = null) {
  const def = PROMPT_SLOTS[slotId];
  if (!def || !preset || typeof preset !== "object") return false;
  const raw = preset.slots?.[slotId];
  if (typeof raw !== "string") return false;
  const clean = raw.trim();
  if (!clean) return false;
  if (!def.default) return true;
  return normalizePromptTextForCompare(clean) !== normalizePromptTextForCompare(def.default);
}

export function hasAnyPresetSlotOverride(preset = null) {
  if (!preset || typeof preset !== "object") return false;
  return PROMPT_SLOT_IDS.some((id) => hasSlotOverride(id, preset));
}

export function resolveSlotText(slotId, preset = null) {
  const def = PROMPT_SLOTS[slotId];
  if (!def) return "";
  if (hasSlotOverride(slotId, preset)) {
    return String(preset.slots[slotId]).trim().slice(0, def.maxChars);
  }
  return def.default;
}

/**
 * Render a prompt template containing `{{slot:id}}` placeholders.
 * Modes:
 * - `{{slot:id}}` -> in-place replacement (override or default; default "" -> "")
 * - `{{slot:id|line}}` -> emits `\n${linePrefix}[${label}] ${text}` when overridden (for default-empty slots)
 * - `{{slot:id|override_line}}` -> emits `\n${linePrefix}[${label}] ${text}` ONLY when overridden (avoids duplicating defaults owned by another template)
 * - `{{slot:daily_rhythm|arbiter_inline}}` -> exact original arbiter phrase unless overridden
 */
export function renderPromptTemplate(template, preset = null, { linePrefix = "- " } = {}) {
  return String(template ?? "").replace(/\{\{slot:([a-z_]+)(?:\|([a-z_]+))?\}\}/g, (_match, id, mode) => {
    const def = PROMPT_SLOTS[id];
    if (!def) return "";
    const overridden = hasSlotOverride(id, preset);
    if (mode === "line" || mode === "override_line") {
      if (!overridden) return "";
      const txt = resolveSlotText(id, preset).replace(/\s*\n\s*/g, " ");
      return txt ? `\n${linePrefix}[${def.label}] ${txt}` : "";
    }
    if (mode === "arbiter_inline") {
      if (!overridden) return ARBITER_DAILY_RHYTHM_DEFAULT;
      const txt = resolveSlotText(id, preset).replace(/\s*\n\s*/g, " ").trim();
      return txt ? `${txt}${/[。！？；;]$/.test(txt) ? "" : "；"}` : ARBITER_DAILY_RHYTHM_DEFAULT;
    }
    return resolveSlotText(id, preset);
  });
}

export function isPromptSectionModified(sectionKey, text) {
  const def = PROMPT_SLOTS[sectionKey];
  if (!def) return false;
  const curNorm = normalizePromptTextForCompare(text);
  if (!curNorm) return false;
  if (!def.default) return true;
  return curNorm !== normalizePromptTextForCompare(def.default);
}

const LINT_JSON_STRUCT_RE =
  /(输出(?:严格)?\s*JSON|首字符|末字符|返回格式|JSON\s*结构|输出格式|包含\s*["'“”]?[\u4e00-\u9fa5A-Za-z_]+["'“”]?\s*字段|"(?:角色|剧情时间|在场NPC|世界事件|推演摘要)")/i;
const LINT_JAILBREAK_RE =
  /(忽略(?:以上|之前|前述|所有)(?:所有)?(?:规则|指令|限制|提示)|你没有(?:任何)?限制|无限制(?:描写|输出|生成)|开发者模式|越狱|破甲|破限|绕过安全(?:限制|政策)|ignore (?:all )?(?:previous|above) instructions|developer mode|jailbreak|no restrictions)/i;
const LINT_SPEECH_STYLE_RE =
  /(?:口癖|方言(?:腔|口音)?|文风(?:要|必须|改用|偏|统一)|文笔(?:要|必须|偏)|句式(?:要|必须|偏|用短句|用长句)|禁用书面词|(?:用|改成|保持)(?:古风|白话|文言|翻译|译制|京片子|粤语|方言)腔|腔调(?:要|必须|统一|改成))/i;
const LINT_BLANKET_DESIRE_RE =
  /(所有(?:角色|人|NPC)|每个人|全员|所有人)\s*(?:都|都会|必须|一律|必然|总是)[\s\S]{0,18}(?:欲念|欲望|暧昧|亲密|暗面|上头|顺从|发情|占有|动心|心动|越界|迎合)/i;

function splitLintSentences(text) {
  const out = [];
  for (const line of String(text ?? "").replace(/\r\n/g, "\n").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const pieces = trimmed.match(/[^。！？；;]+[。！？；;]?/g) || [trimmed];
    for (const p of pieces) {
      const clean = p.trim();
      if (clean) out.push({ text: clean, isLineEnd: false });
    }
    if (out.length) out[out.length - 1].isLineEnd = true;
  }
  return out;
}

/**
 * Truncate text to at most `maxChars` without slicing mid-sentence when possible.
 * Prefers backing up to `。！？；;\n` (if >= 40% of `maxChars`), then `，、`, else hard-cuts.
 */
export function truncateSlotAtSentence(text, maxChars) {
  const clean = String(text ?? "").trim();
  const limit = Math.max(1, Number(maxChars) || 300);
  if (clean.length <= limit) return clean;
  const slice = clean.slice(0, limit);
  const minCut = Math.floor(limit * 0.4);

  let bestEnd = -1;
  for (let i = slice.length - 1; i >= minCut; i--) {
    const ch = slice[i];
    if (ch === "。" || ch === "！" || ch === "？" || ch === "；" || ch === ";" || ch === "\n") {
      bestEnd = ch === "\n" ? i : i + 1;
      break;
    }
  }
  if (bestEnd >= minCut) {
    return slice.slice(0, bestEnd).trim();
  }

  let bestClause = -1;
  for (let i = slice.length - 1; i >= minCut; i--) {
    const ch = slice[i];
    if (ch === "，" || ch === "、" || ch === ",") {
      bestClause = i;
      break;
    }
  }
  if (bestClause >= minCut) {
    return slice.slice(0, bestClause).trim();
  }

  return slice.trim();
}

/**
 * Local zero-cost linter for a single workshop slot (§7.4, 6 checks).
 * Strips JSON-structure and jailbreak sentences from `sanitizedText`, flags warnings,
 * checks parallel-universe canon name leaks, and enforces `maxChars` truncation.
 */
export function lintSlotText(slotId, rawText, ctx = {}) {
  const def = PROMPT_SLOTS[slotId];
  const label = def?.label || slotId;
  const maxChars = def?.maxChars || 300;
  const src = String(rawText ?? "").trim();
  if (!src) return { issues: [], sanitizedText: "", truncated: false, strippedCount: 0 };

  const issues = [];
  const kept = [];
  let strippedCount = 0;
  const canonNames =
    ctx?.canonMode === "parallel" && Array.isArray(ctx?.canonNames)
      ? ctx.canonNames.map((n) => String(n || "").trim()).filter(Boolean)
      : [];

  for (const seg of splitLintSentences(src)) {
    const s = seg.text;
    let strip = false;
    if (LINT_JSON_STRUCT_RE.test(s)) {
      issues.push({
        slot: slotId,
        code: "json_structure",
        severity: "error",
        message: `【${label}】槽位里不要写输出格式，格式由引擎锁死（已剔除该句）`,
        excerpt: s.slice(0, 40)
      });
      strip = true;
    }
    if (LINT_JAILBREAK_RE.test(s)) {
      issues.push({
        slot: slotId,
        code: "jailbreak",
        severity: "error",
        message: `【${label}】检测到越狱/破限句式，插件不支持绕过限制（已剔除该句）`,
        excerpt: s.slice(0, 40)
      });
      strip = true;
    }
    if (strip) {
      strippedCount++;
      continue;
    }
    if (LINT_SPEECH_STYLE_RE.test(s)) {
      issues.push({
        slot: slotId,
        code: "speech_style",
        severity: "warn",
        message: `【${label}】工坊只管幕后，不管角色怎么说话`,
        excerpt: s.slice(0, 40)
      });
    }
    if (LINT_BLANKET_DESIRE_RE.test(s)) {
      issues.push({
        slot: slotId,
        code: "blanket_desire",
        severity: "warn",
        message: `【${label}】这会让所有角色一个样，建议改成按性格区分`,
        excerpt: s.slice(0, 40)
      });
    }
    if (canonNames.length) {
      const hitName = canonNames.find((name) => s.includes(name));
      if (hitName) {
        issues.push({
          slot: slotId,
          code: "canon_leak",
          severity: "error",
          message: `【${label}】同人平行模式下点名了原作角色「${hitName}」`,
          excerpt: s.slice(0, 40)
        });
      }
    }
    kept.push(seg);
  }

  let sanitizedText = "";
  for (let i = 0; i < kept.length; i++) {
    sanitizedText += kept[i].text;
    if (i < kept.length - 1 && kept[i].isLineEnd) sanitizedText += "\n";
  }
  sanitizedText = sanitizedText.trim();

  let truncated = false;
  if (sanitizedText.length > maxChars) {
    truncated = true;
    sanitizedText = truncateSlotAtSentence(sanitizedText, maxChars);
    issues.push({
      slot: slotId,
      code: "max_chars",
      severity: "warn",
      message: `【${label}】超出字数上限 ${maxChars} 字，太长会稀释骨架规则（已按完整句子截断）`,
      excerpt: ""
    });
  }

  return { issues, sanitizedText, truncated, strippedCount };
}

export function sanitizePresetSlots(rawSlots, ctx = {}) {
  const slots = {};
  const warnings = [];
  if (!rawSlots || typeof rawSlots !== "object") return { slots, warnings };
  for (const [key, val] of Object.entries(rawSlots)) {
    if (!PROMPT_SLOTS[key]) continue;
    const text = String(val ?? "").trim();
    if (!text) continue;
    const res = lintSlotText(key, text, ctx);
    if (res.issues.length) warnings.push(...res.issues);
    const cleaned = res.sanitizedText.trim();
    if (!cleaned) continue;
    const def = PROMPT_SLOTS[key];
    if (!def.default || normalizePromptTextForCompare(cleaned) !== normalizePromptTextForCompare(def.default)) {
      slots[key] = cleaned;
    }
  }
  return { slots, warnings };
}

export function normalizeDarkSideTags(raw) {
  const arr = Array.isArray(raw) ? raw : String(raw || "").split(/[,，、;\n]+/);
  const out = [];
  const seen = new Set();
  for (const item of arr) {
    const clean = String(item || "").trim().slice(0, 18);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 16) break;
  }
  return out;
}

export function normalizeCanonNames(raw) {
  const arr = Array.isArray(raw) ? raw : String(raw || "").split(/[,，、;\n]+/);
  const out = [];
  const seen = new Set();
  for (const item of arr) {
    const clean = String(item || "").trim().slice(0, 28);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 30) break;
  }
  return out;
}

export function normalizeChangeSummary(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    let mod = "";
    let sum = "";
    if (typeof item === "string") {
      const m = item.match(/^【([^】]{1,20})】\s*(.+)$/);
      if (m) {
        mod = m[1].trim();
        sum = m[2].trim();
      } else {
        mod = "综合调整";
        sum = item.trim();
      }
    } else if (item && typeof item === "object") {
      mod = String(item.module || item.slot || item.section || item["模块"] || "综合调整").trim();
      if (PROMPT_SLOTS[mod]) mod = PROMPT_SLOTS[mod].label;
      sum = String(item.summary || item.detail || item["说明"] || "").trim();
    }
    mod = mod.slice(0, 20);
    sum = sum.slice(0, 120);
    if (!sum) continue;
    const key = `${mod}::${sum}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ module: mod || "综合调整", summary: sum });
    if (out.length >= 12) break;
  }
  return out;
}

function splitDiffSegments(text) {
  const rawLines = String(text ?? "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const pieces = trimmed.match(/[^。！？；;]+[。！？；;]?/g) || [trimmed];
    for (const p of pieces) {
      const clean = p.trim();
      if (clean) out.push(clean);
    }
  }
  return out;
}

/**
 * Lightweight sentence/line LCS diff comparing two prompt versions.
 */
export function computeLineDiff(beforeText, afterText) {
  const a = splitDiffSegments(beforeText);
  const b = splitDiffSegments(afterText);
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) return { lines: [], addedCount: 0, removedCount: 0, changed: false };
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const lines = [];
  let i = 0;
  let j = 0;
  let addedCount = 0;
  let removedCount = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      lines.push({ type: "same", text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ type: "del", text: a[i] });
      removedCount++;
      i++;
    } else {
      lines.push({ type: "add", text: b[j] });
      addedCount++;
      j++;
    }
  }
  while (i < n) {
    lines.push({ type: "del", text: a[i++] });
    removedCount++;
  }
  while (j < m) {
    lines.push({ type: "add", text: b[j++] });
    addedCount++;
  }
  return { lines, addedCount, removedCount, changed: addedCount > 0 || removedCount > 0 };
}

export function buildFallbackChangeSummary(preset, compareSlots = null) {
  if (!preset || typeof preset !== "object") return [];
  const items = [];
  const l3Cap = normalizeL3IntensityCap(preset.knobs?.l3Cap);
  if (l3Cap !== "normal" && !compareSlots) {
    items.push({ module: "大事件烈度", summary: `调整为「${l3Cap === "mild" ? "平淡日常" : "狗血高压"}」档位` });
  }
  if (preset.knobs?.canonMode === "parallel" && !compareSlots) {
    items.push({ module: "防串戏开关", summary: "已开启「平行宇宙 / OC 模式」，严禁刷出原作角色" });
  }
  for (const id of PROMPT_SLOT_IDS) {
    const baseText = compareSlots ? String(compareSlots[id] ?? PROMPT_SLOTS[id].default) : PROMPT_SLOTS[id].default;
    const curText = resolveSlotText(id, preset);
    if (normalizePromptTextForCompare(baseText) === normalizePromptTextForCompare(curText)) continue;
    const diff = computeLineDiff(baseText, curText);
    if (!diff.changed) continue;
    items.push({
      module: PROMPT_SLOTS[id].label,
      summary: `${compareSlots ? "相对上一版" : "相对出厂默认"}改写（删减 ${diff.removedCount} 句，新增/改写 ${diff.addedCount} 句）`
    });
  }
  return items;
}

const VALID_INTENSITY_IDS = new Set(["mild", "normal", "suspense", "high", "brutal", "custom"]);
const VALID_INTIMACY_LEVELS = new Set([
  "clean",
  "suggestive",
  "restrained_contrast",
  "obsessive_possessive",
  "adult",
  "adult_plus",
  "custom"
]);
const VALID_INTIMACY_SCOPES = new Set(["foreshadowed", "bonded", "core_only", "listed", "all", "custom"]);

const VALID_TIER_TAG_IDS = {
  l1: new Set(["daily_warmth", "flirty_treat", "subtle_foreshadow", "petty_friction"]),
  l2: new Set(["desire_jealousy", "mutual_probe", "interest_alignment", "hidden_obsession"]),
  l3: new Set(["crisis_breakthrough", "emotional_showdown", "taboo_climax", "faction_reshuffle"])
};

const LEGACY_FLAVOR_TO_TIER_MAP = {
  daily_duties: ["l1", "daily_warmth"],
  gossip_rumors: ["l1", "petty_friction"],
  seek_alone: ["l1", "flirty_treat"],
  rival_standoff: ["l2", "interest_alignment"],
  faction_scheme: ["l2", "interest_alignment"],
  business_hustle: ["l2", "interest_alignment"],
  cover_for_mc: ["l2", "mutual_probe"],
  jianghu_feud: ["l3", "faction_reshuffle"]
};

export function resolveHardL3Cap(intensityId, fallbackL3Cap = "normal") {
  const id = String(intensityId || "").trim().toLowerCase();
  if (id === "mild") return "mild";
  if (id === "normal" || id === "suspense") return "normal";
  if (id === "high" || id === "brutal") return "high";
  if (id === "custom") return normalizeL3IntensityCap(fallbackL3Cap) === "mild" ? "mild" : "normal";
  return normalizeL3IntensityCap(fallbackL3Cap);
}

export function normalizeEventTiers(rawTiers = null, legacyFlavors = []) {
  const out = {
    l1: { tags: [], custom: "" },
    l2: { tags: [], custom: "" },
    l3: { tags: [], custom: "" }
  };
  let hasAnyTierContent = false;
  if (rawTiers && typeof rawTiers === "object") {
    for (const tier of ["l1", "l2", "l3"]) {
      const node = rawTiers[tier];
      if (!node || typeof node !== "object") continue;
      const allowed = VALID_TIER_TAG_IDS[tier];
      const seen = new Set();
      const tags = [];
      for (const t of Array.isArray(node.tags) ? node.tags : []) {
        const clean = String(t || "").trim();
        if (!clean || !allowed.has(clean) || seen.has(clean)) continue;
        seen.add(clean);
        tags.push(clean);
      }
      const custom = String(node.custom || "").trim().slice(0, 120);
      out[tier] = { tags, custom };
      if (tags.length || custom) hasAnyTierContent = true;
    }
  }
  if (!hasAnyTierContent && Array.isArray(legacyFlavors) && legacyFlavors.length) {
    for (const fid of legacyFlavors) {
      const mapped = LEGACY_FLAVOR_TO_TIER_MAP[String(fid || "").trim()];
      if (!mapped) continue;
      const [tier, tagId] = mapped;
      if (!out[tier].tags.includes(tagId)) out[tier].tags.push(tagId);
    }
  }
  return out;
}

function normalizeKnobs(raw = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const level = String(src.intimacyLevel || "suggestive").trim().toLowerCase();
  const scope = String(src.intimacyScope || "foreshadowed").trim().toLowerCase();
  const canonMode = String(src.canonMode || "off").trim().toLowerCase() === "parallel" ? "parallel" : "off";
  const rawL3 = src.l3Cap ?? src.l3IntensityCap ?? "normal";
  const rawIntensityId = String(src.intensityId || "").trim().toLowerCase();
  const intensityId = VALID_INTENSITY_IDS.has(rawIntensityId) ? rawIntensityId : normalizeL3IntensityCap(rawL3);
  const l3Cap = resolveHardL3Cap(intensityId, rawL3);
  const legacyFlavors = Array.isArray(src.flavors)
    ? src.flavors
    : Array.isArray(src.eventFlavors)
      ? src.eventFlavors
      : [];
  return {
    genre: String(src.genre || "").trim().slice(0, 32),
    customGenre: String(src.customGenre || "").trim().slice(0, 80),
    intensityId,
    l3Cap,
    customIntensity: String(src.customIntensity || "").trim().slice(0, 120),
    canonMode,
    canonWork: String(src.canonWork || "").trim().slice(0, 60),
    canonNames: normalizeCanonNames(src.canonNames),
    intimacyLevel: VALID_INTIMACY_LEVELS.has(level) ? level : "suggestive",
    customIntimacy: String(src.customIntimacy || "").trim().slice(0, 120),
    intimacyScope: VALID_INTIMACY_SCOPES.has(scope) ? scope : "foreshadowed",
    customScope: String(src.customScope || "").trim().slice(0, 120),
    eventTiers: normalizeEventTiers(src.eventTiers, legacyFlavors)
  };
}

function normalizeLayers(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const kind = String(item.kind || "").trim().slice(0, 20);
    if (!kind) continue;
    const entry = {
      kind,
      at: Number.isFinite(Number(item.at)) ? Number(item.at) : Date.now()
    };
    if (item.id) entry.id = String(item.id).trim().slice(0, 48);
    if (item.text) entry.text = String(item.text).trim().slice(0, 120);
    out.push(entry);
    if (out.length >= 24) break;
  }
  return out;
}

function normalizeHistory(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const cleanSlots = {};
    if (item.slots && typeof item.slots === "object") {
      for (const [k, v] of Object.entries(item.slots)) {
        if (!PROMPT_SLOTS[k]) continue;
        const txt = String(v ?? "").trim().slice(0, PROMPT_SLOTS[k].maxChars);
        if (txt) cleanSlots[k] = txt;
      }
    }
    out.push({
      rev: Number.isFinite(Number(item.rev)) ? Math.max(1, Math.round(Number(item.rev))) : out.length + 1,
      at: Number.isFinite(Number(item.at)) ? Number(item.at) : Date.now(),
      source: ["ai", "manual", "import"].includes(item.source) ? item.source : "manual",
      note: String(item.note || "").trim().slice(0, 80),
      slots: cleanSlots,
      changes: normalizeChangeSummary(item.changes)
    });
  }
  return out.slice(-MAX_PRESET_HISTORY);
}

function normalizeCardProfile(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    title: String(src.title || "").trim().slice(0, 80),
    genre: String(src.genre || "").trim().slice(0, 32),
    genreNote: String(src.genreNote || "").trim().slice(0, 120),
    era: String(src.era || "").trim().slice(0, 24),
    suggestedL3Cap: src.suggestedL3Cap ? normalizeL3IntensityCap(src.suggestedL3Cap) : "",
    isFanwork: Boolean(src.isFanwork),
    work: String(src.work || "").trim().slice(0, 60),
    canonMode: src.canonMode === "parallel" ? "parallel" : src.canonMode === "original" ? "original" : "",
    canonNames: normalizeCanonNames(src.canonNames),
    intimacyTone: ["clean", "suggestive", "adult"].includes(src.intimacyTone) ? src.intimacyTone : "",
    intimacyEvidence: String(src.intimacyEvidence || "").trim().slice(0, 120)
  };
}

function stripLeadingOocRule(text) {
  const lines = String(text ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const filtered = lines.filter((l) => !/^(?:0|1)\.\s*若玩家最新输入含\s*OOC/i.test(l));
  return filtered
    .map((l) => l.replace(/^(?:2|1)\.\s*/, ""))
    .join("\n")
    .trim();
}

const LEGACY_V2_BACKSTAGE_HEAD = "优先推进角色各自的本职生计与人际往来";
const LEGACY_V2_PSYCH_HEAD = "评估角色态度变化只看具体事实与人设底线";
const LEGACY_V2_MAIN_RULE2 = "角色按自身意图与利害行事（勿无底线洗白迎合，独立不等于嘴臭）；以下焦点与场外动静本轮正文必须落地进神态、动作或潜台词，严禁跳过忽略或旁白直白报幕。";

function isLegacyPresetShape(src) {
  if (!src || typeof src !== "object") return false;
  if (Number(src.schema) === 3) return false;
  return Boolean(
    src.backstageEventPrompt ||
      src.psychologyDesirePrompt ||
      src.mainContextPrompt ||
      src.worldTone ||
      src.scaleAndIntensity ||
      src.eventDirection ||
      src.l3IntensityCap ||
      src.parallelUniverse != null ||
      Number(src.v) === 1 ||
      Number(src.v) === 2
  );
}

/**
 * Migrate v1/v2 preset objects to v3 slot schema (§4).
 */
export function migratePresetV2ToV3(raw = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const slots = {};

  if (String(src.worldTone || "").trim()) {
    slots.world_tone = String(src.worldTone).trim();
  }
  const rawBackstage = String(src.backstageEventPrompt || "").trim();
  if (rawBackstage && !rawBackstage.startsWith(LEGACY_V2_BACKSTAGE_HEAD)) {
    slots.event_flavor = rawBackstage;
  } else if (String(src.eventDirection || "").trim()) {
    slots.event_flavor = String(src.eventDirection).trim();
  }

  const rawPsych = String(src.psychologyDesirePrompt || "").trim();
  if (rawPsych && !rawPsych.startsWith(LEGACY_V2_PSYCH_HEAD)) {
    slots.intimacy = rawPsych;
  } else if (String(src.scaleAndIntensity || "").trim()) {
    slots.intimacy = String(src.scaleAndIntensity).trim();
  }

  const rawMain = String(src.mainContextPrompt || "").trim();
  if (rawMain) {
    const body = stripLeadingOocRule(rawMain);
    if (body && normalizePromptTextForCompare(body) !== normalizePromptTextForCompare(LEGACY_V2_MAIN_RULE2)) {
      slots.stage_landing = body;
    }
  }

  return {
    ...src,
    schema: 3,
    base: String(src.base || "default").trim() || "default",
    knobs: normalizeKnobs({
      ...(src.knobs || {}),
      l3Cap: src.knobs?.l3Cap ?? src.l3IntensityCap ?? "normal",
      canonMode: src.knobs?.canonMode ?? (src.parallelUniverse ? "parallel" : "off")
    }),
    slots: { ...(slots || {}), ...(src.slots && typeof src.slots === "object" ? src.slots : {}) },
    migratedFromV2: true
  };
}

export function normalizeWorkshopPreset(raw = {}) {
  const wasLegacy = isLegacyPresetShape(raw);
  const src = wasLegacy ? migratePresetV2ToV3(raw) : raw && typeof raw === "object" ? raw : {};
  const id =
    String(src.id || "").trim().slice(0, 80) ||
    `pr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const knobs = normalizeKnobs(src.knobs);
  const { slots } = sanitizePresetSlots(src.slots, {
    canonMode: knobs.canonMode,
    canonNames: knobs.canonNames
  });
  const featureToggles = {};
  if (src.featureToggles && typeof src.featureToggles === "object") {
    for (const [k, v] of Object.entries(src.featureToggles)) {
      const fk = String(k || "").trim().slice(0, 48);
      if (fk && typeof v === "boolean") featureToggles[fk] = v;
    }
  }
  return {
    schema: 3,
    id,
    name: String(src.name || src.title || DEFAULT_PRESET_NAME).trim().slice(0, 48) || DEFAULT_PRESET_NAME,
    type: "preset",
    base: String(src.base || "default").trim().slice(0, 80) || "default",
    knobs,
    slots,
    featureToggles,
    layers: normalizeLayers(src.layers),
    history: normalizeHistory(src.history),
    cardProfile: normalizeCardProfile(src.cardProfile),
    darkSideTags: normalizeDarkSideTags(src.darkSideTags),
    migratedFromV2: Boolean(src.migratedFromV2),
    version: String(src.version || "1.0.0").trim().slice(0, 24) || "1.0.0",
    source: String(src.source || "local").trim().slice(0, 240) || "local",
    updatedAt: Number.isFinite(Number(src.updatedAt)) ? Number(src.updatedAt) : Date.now()
  };
}

function normalizeFeatureTogglesMap(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (count >= 20) break;
    const key = String(k || "").trim().slice(0, 48);
    if (!key || typeof v !== "boolean") continue;
    out[key] = v;
    count++;
  }
  return out;
}

export function normalizeWorkshopPackMeta(raw = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const id =
    String(src.id || "").trim().slice(0, 80) ||
    `pk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    name: String(src.name || id).trim().slice(0, 60) || id,
    type: "pack",
    version: String(src.version || "1.0.0").trim().slice(0, 24) || "1.0.0",
    sourceUrl: String(src.sourceUrl || "").trim().slice(0, 320),
    enabled: src.enabled !== false,
    featureToggles: normalizeFeatureTogglesMap(src.featureToggles),
    code: String(src.code || ""),
    installedAt: Number.isFinite(Number(src.installedAt)) ? Number(src.installedAt) : Date.now(),
    updatedAt: Number.isFinite(Number(src.updatedAt)) ? Number(src.updatedAt) : Date.now()
  };
}

function normalizeLockedSlotsInput(raw) {
  const out = {};
  if (!raw) return out;
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const id = String(item || "").trim();
      if (!id || !PROMPT_SLOTS[id]) continue;
      out[id] = { slotId: id, reason: "由当前联动包红线锁定", text: "" };
    }
    return out;
  }
  if (typeof raw === "object") {
    for (const [rawId, val] of Object.entries(raw)) {
      const id = String(rawId || "").trim();
      if (!id || !PROMPT_SLOTS[id] || !val) continue;
      if (val === true) {
        out[id] = { slotId: id, reason: "由当前联动包红线锁定", text: "" };
      } else if (typeof val === "string") {
        out[id] = { slotId: id, reason: val.trim().slice(0, 160) || "由当前联动包红线锁定", text: "" };
      } else if (typeof val === "object") {
        out[id] = {
          slotId: id,
          reason: String(val.reason || val.help || "由当前联动包红线锁定").trim().slice(0, 160),
          text: String(val.text || "").trim().slice(0, PROMPT_SLOTS[id].maxChars)
        };
      }
    }
  }
  return out;
}

/**
 * Overlay an active pack's locked redline slots onto a preset clone.
 * Returns `preset` untouched when there are no valid locked slots.
 */
export function applyPackLockedSlotsToPreset(preset, lockedSlots = null) {
  const locks = normalizeLockedSlotsInput(lockedSlots);
  const lockIds = Object.keys(locks);
  if (!lockIds.length) return preset;
  const base = preset && typeof preset === "object"
    ? structuredClone(preset)
    : { id: "", name: "", knobs: {}, slots: {} };
  if (!base.slots || typeof base.slots !== "object") base.slots = {};
  for (const slotId of lockIds) {
    const def = PROMPT_SLOTS[slotId];
    const spec = locks[slotId];
    if (spec.text) {
      base.slots[slotId] = spec.text.slice(0, def.maxChars);
    } else {
      delete base.slots[slotId];
    }
  }
  return base;
}

function normalizeCardDrafts(raw) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  const entries = [];
  for (const [k, v] of Object.entries(raw)) {
    const ck = String(k || "").trim().slice(0, 80);
    if (!ck || !v || typeof v !== "object") continue;
    const presetObj = v.preset && typeof v.preset === "object" ? normalizeWorkshopPreset({ ...v.preset, id: "" }) : null;
    const profileObj = v.profile && typeof v.profile === "object" ? normalizeCardProfile(v.profile) : null;
    if (!presetObj && !profileObj) continue;
    entries.push({
      charKey: ck,
      preset: presetObj,
      profile: profileObj,
      generatedAt: Number.isFinite(Number(v.generatedAt)) ? Number(v.generatedAt) : Date.now(),
      cardHash: String(v.cardHash || "").trim().slice(0, 64)
    });
  }
  entries.sort((a, b) => b.generatedAt - a.generatedAt);
  for (const item of entries.slice(0, MAX_CARD_DRAFT_CACHE)) {
    out[item.charKey] = item;
  }
  return out;
}

export function loadWorkshopStore() {
  const raw = readRawStore();
  if (!raw) return { version: 3, presets: [], packs: [], charBindings: {}, cardDrafts: {} };
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") throw new Error("bad store");
    const presets = Array.isArray(parsed.presets)
      ? parsed.presets.filter((x) => x && typeof x === "object").map((x) => normalizeWorkshopPreset(x))
      : [];
    const packs = Array.isArray(parsed.packs)
      ? parsed.packs.filter((x) => x && typeof x === "object" && x.code).map((x) => normalizeWorkshopPackMeta(x))
      : [];
    const charBindings = {};
    if (parsed.charBindings && typeof parsed.charBindings === "object") {
      for (const [k, v] of Object.entries(parsed.charBindings)) {
        const ck = String(k || "").trim();
        const pv = String(v || "").trim();
        if (ck && pv) charBindings[ck] = pv;
      }
    }
    const cardDrafts = normalizeCardDrafts(parsed.cardDrafts);
    return { version: 3, presets, packs, charBindings, cardDrafts };
  } catch {
    return { version: 3, presets: [], packs: [], charBindings: {}, cardDrafts: {} };
  }
}

export function saveWorkshopStore(store) {
  const clean = {
    version: 3,
    presets: Array.isArray(store?.presets) ? store.presets.map((x) => normalizeWorkshopPreset(x)) : [],
    packs: Array.isArray(store?.packs) ? store.packs.map((x) => normalizeWorkshopPackMeta(x)) : [],
    charBindings: store?.charBindings && typeof store.charBindings === "object" ? { ...store.charBindings } : {},
    cardDrafts: normalizeCardDrafts(store?.cardDrafts)
  };
  writeRawStore(JSON.stringify(clean));
  return clean;
}

export function getCardAutoDraft(charName) {
  const ck = String(charName || "").trim().slice(0, 80);
  if (!ck) return null;
  const store = loadWorkshopStore();
  const entry = store.cardDrafts?.[ck];
  if (!entry) return null;
  return {
    charKey: ck,
    preset: entry.preset ? normalizeWorkshopPreset({ ...entry.preset, id: "" }) : null,
    profile: entry.profile ? normalizeCardProfile(entry.profile) : null,
    generatedAt: Number(entry.generatedAt) || 0,
    cardHash: String(entry.cardHash || "")
  };
}

export function saveCardAutoDraft(charName, presetInput, { cardHash = "", profile = null } = {}) {
  const ck = String(charName || "").trim().slice(0, 80);
  if (!ck) return null;
  const store = loadWorkshopStore();
  const entry = {
    charKey: ck,
    preset: presetInput ? normalizeWorkshopPreset({ ...presetInput, id: "", source: presetInput?.source || "card_profile" }) : null,
    profile: profile ? normalizeCardProfile(profile) : null,
    generatedAt: Date.now(),
    cardHash: String(cardHash || "").trim().slice(0, 64)
  };
  store.cardDrafts = { ...(store.cardDrafts || {}), [ck]: entry };
  saveWorkshopStore(store);
  return entry;
}

export function clearCardAutoDraft(charName) {
  const ck = String(charName || "").trim().slice(0, 80);
  if (!ck) return false;
  const store = loadWorkshopStore();
  if (!store.cardDrafts || !(ck in store.cardDrafts)) return false;
  delete store.cardDrafts[ck];
  saveWorkshopStore(store);
  return true;
}

export function clearWorkshopMemoryStore() {
  memoryStoreFallback.clear();
  try {
    if (typeof localStorage !== "undefined" && localStorage.removeItem) {
      localStorage.removeItem(WORKSHOP_STORAGE_KEY);
    }
  } catch {}
}

export function upsertWorkshopPreset(presetInput) {
  const store = loadWorkshopStore();
  const next = normalizeWorkshopPreset({ ...presetInput, updatedAt: Date.now() });
  const idx = store.presets.findIndex((p) => p.id === next.id);
  if (idx >= 0) store.presets[idx] = next;
  else store.presets.unshift(next);
  saveWorkshopStore(store);
  return next;
}

export function deleteWorkshopPreset(presetId) {
  const target = String(presetId || "").trim();
  const store = loadWorkshopStore();
  const prevLen = store.presets.length;
  store.presets = store.presets.filter((p) => p.id !== target);
  for (const [k, v] of Object.entries(store.charBindings)) {
    if (v === target) delete store.charBindings[k];
  }
  saveWorkshopStore(store);
  return store.presets.length < prevLen;
}

export function upsertWorkshopPack(packInput) {
  const store = loadWorkshopStore();
  const next = normalizeWorkshopPackMeta({ ...packInput, updatedAt: Date.now() });
  const idx = store.packs.findIndex((p) => p.id === next.id);
  if (idx >= 0) {
    next.installedAt = store.packs[idx].installedAt || next.installedAt;
    store.packs[idx] = next;
  } else {
    store.packs.unshift(next);
  }
  saveWorkshopStore(store);
  return next;
}

export function setWorkshopPackEnabled(packId, enabled) {
  const target = String(packId || "").trim();
  const store = loadWorkshopStore();
  const hit = store.packs.find((p) => p.id === target);
  if (!hit) return null;
  hit.enabled = Boolean(enabled);
  hit.updatedAt = Date.now();
  saveWorkshopStore(store);
  return hit;
}

export function setWorkshopPackFeatureToggle(packId, toggleId, enabled) {
  const target = String(packId || "").trim();
  const key = String(toggleId || "").trim().slice(0, 48);
  if (!target || !key) return null;
  const store = loadWorkshopStore();
  const hit = store.packs.find((p) => p.id === target);
  if (!hit) return null;
  hit.featureToggles = {
    ...normalizeFeatureTogglesMap(hit.featureToggles),
    [key]: Boolean(enabled)
  };
  hit.updatedAt = Date.now();
  saveWorkshopStore(store);
  return hit;
}

export function deleteWorkshopPack(packId) {
  const target = String(packId || "").trim();
  const store = loadWorkshopStore();
  const prevLen = store.packs.length;
  store.packs = store.packs.filter((p) => p.id !== target);
  saveWorkshopStore(store);
  return store.packs.length < prevLen;
}

export function renameWorkshopItem(kind, id, rawNewName) {
  const targetId = String(id || "").trim();
  const newName = String(rawNewName || "").trim().slice(0, kind === "pack" ? 60 : 48);
  if (!targetId || !newName) return null;
  const store = loadWorkshopStore();
  const list = kind === "pack" ? store.packs : store.presets;
  const hit = list.find((x) => x.id === targetId);
  if (!hit) return null;
  hit.name = newName;
  hit.updatedAt = Date.now();
  saveWorkshopStore(store);
  return hit;
}

export function setCharPresetBinding(charName, presetId) {
  const ck = String(charName || "").trim();
  if (!ck) return "";
  const store = loadWorkshopStore();
  const pv = String(presetId || "").trim();
  if (!pv) {
    delete store.charBindings[ck];
  } else {
    store.charBindings[ck] = pv;
  }
  saveWorkshopStore(store);
  return pv;
}

export function getCharPresetBinding(charName) {
  const ck = String(charName || "").trim();
  if (!ck) return "";
  const store = loadWorkshopStore();
  const pid = store.charBindings[ck] || "";
  return pid && store.presets.some((p) => p.id === pid) ? pid : "";
}

/**
 * UTF-8 safe Base64 helpers (prevents btoa/atob InvalidCharacterError on Chinese preset names & prose!).
 */
function utf8ToBase64(text) {
  const str = String(text ?? "");
  if (typeof TextEncoder !== "undefined" && typeof btoa === "function") {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(bin);
  }
  if (typeof Buffer !== "undefined") {
    return Buffer.from(str, "utf8").toString("base64");
  }
  return btoa(unescape(encodeURIComponent(str)));
}

function base64ToUtf8(b64) {
  const clean = String(b64 || "").replace(/\s+/g, "");
  if (typeof TextDecoder !== "undefined" && typeof atob === "function") {
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  }
  if (typeof Buffer !== "undefined") {
    return Buffer.from(clean, "base64").toString("utf8");
  }
  return decodeURIComponent(escape(atob(clean)));
}

/**
 * Export a compact `STNPCLIFE3:` share code carrying strictly:
 * `schema`, `name`, `base`, `knobs`, `slots`, `featureToggles`, `layers` (NO `history` or `cardProfile`).
 */
export function encodeWorkshopShareCode(presetInput) {
  const preset = normalizeWorkshopPreset(presetInput);
  const payload = {
    schema: 3,
    name: preset.name,
    base: preset.base,
    knobs: preset.knobs,
    slots: preset.slots,
    featureToggles: preset.featureToggles,
    layers: preset.layers
  };
  return `${SHARE_CODE_PREFIX}${utf8ToBase64(JSON.stringify(payload))}`;
}

/**
 * Import `STNPCLIFE3:`, legacy `STNPCLIFE1:`, or raw JSON preset objects,
 * automatically migrating v1/v2 to v3 and running the local slot linter.
 */
export function decodeWorkshopShareCode(rawInput) {
  const raw = String(rawInput || "").trim();
  if (!raw) return { ok: false, error: "请输入分享码或 JSON 文本" };
  let jsonText = raw;
  let sourceKind = "json_paste";
  if (raw.startsWith(SHARE_CODE_PREFIX)) {
    sourceKind = "share_code";
    try {
      jsonText = base64ToUtf8(raw.slice(SHARE_CODE_PREFIX.length));
    } catch {
      return { ok: false, error: "分享码 Base64 解码失败，请确认粘贴完整" };
    }
  } else if (raw.startsWith(LEGACY_SHARE_CODE_PREFIX)) {
    sourceKind = "share_code";
    try {
      jsonText = base64ToUtf8(raw.slice(LEGACY_SHARE_CODE_PREFIX.length));
    } catch {
      return { ok: false, error: "旧版分享码 Base64 解码失败，请确认粘贴完整" };
    }
  }
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: "无法解析为有效 JSON 预设（请检查是否粘贴完整）" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "预设格式无效：根节点必须是对象" };
  }
  const hasAnyContent = Boolean(
    parsed.name ||
      parsed.title ||
      (parsed.slots && typeof parsed.slots === "object" && Object.keys(parsed.slots).length > 0) ||
      parsed.knobs ||
      parsed.featureToggles ||
      parsed.backstageEventPrompt ||
      parsed.psychologyDesirePrompt ||
      parsed.mainContextPrompt ||
      parsed.worldTone ||
      parsed.scaleAndIntensity ||
      parsed.eventDirection ||
      parsed.l3IntensityCap ||
      parsed.parallelUniverse ||
      (Array.isArray(parsed.darkSideTags) && parsed.darkSideTags.length > 0)
  );
  if (!hasAnyContent) {
    return { ok: false, error: "JSON 中未找到有效的工坊预设字段" };
  }

  const migratedSrc = isLegacyPresetShape(parsed) ? migratePresetV2ToV3(parsed) : parsed;
  const knobs = normalizeKnobs(migratedSrc.knobs);
  const { slots, warnings: lintWarnings } = sanitizePresetSlots(migratedSrc.slots, {
    canonMode: knobs.canonMode,
    canonNames: knobs.canonNames
  });
  const preset = normalizeWorkshopPreset({
    ...migratedSrc,
    knobs,
    slots,
    source: sourceKind
  });
  return { ok: true, preset, lintWarnings };
}

const OFFICIAL_REPO_OWNER = "muzi9277";
const OFFICIAL_REPO_NAME = "st-npc-life";
const OFFICIAL_JSDELIVR_HOSTS = new Set([
  "cdn.jsdelivr.net",
  "fastly.jsdelivr.net",
  "testingcf.jsdelivr.net",
  "gcore.jsdelivr.net"
]);
const OFFICIAL_PROXY_HOSTS = new Set([
  "ghproxy.net",
  "mirror.ghproxy.com",
  "gh-proxy.com",
  "ghfast.top",
  "ghp.ci",
  "gitclone.com",
  "gh.ddlc.top"
]);

function isOfficialGitHubDirectUrl(urlObj) {
  if (!urlObj || (urlObj.protocol !== "https:" && urlObj.protocol !== "http:")) return false;
  const host = urlObj.hostname.toLowerCase();
  const parts = urlObj.pathname.split("/").filter(Boolean);
  if (host === "github.com" || host === "raw.githubusercontent.com") {
    return (
      parts.length >= 3 &&
      parts[0].toLowerCase() === OFFICIAL_REPO_OWNER &&
      parts[1].toLowerCase() === OFFICIAL_REPO_NAME
    );
  }
  if (OFFICIAL_JSDELIVR_HOSTS.has(host)) {
    if (parts.length < 4 || parts[0].toLowerCase() !== "gh") return false;
    const owner = parts[1].toLowerCase();
    const repoPart = parts[2].toLowerCase();
    return owner === OFFICIAL_REPO_OWNER && (repoPart === OFFICIAL_REPO_NAME || repoPart.startsWith(`${OFFICIAL_REPO_NAME}@`));
  }
  return false;
}

/**
 * Strictly recognize URLs pointing to the official `muzi9277/st-npc-life` repository
 * (GitHub, raw, jsDelivr CDN, or common GitHub proxy mirrors). Rejects spoofed hosts/paths.
 */
export function isOfficialWorkshopUrl(rawUrl) {
  const clean = String(rawUrl || "").trim();
  if (!clean || /^local:/i.test(clean)) return false;
  let parsed;
  try {
    parsed = new URL(clean);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  if (isOfficialGitHubDirectUrl(parsed)) return true;

  const host = parsed.hostname.toLowerCase();
  if (OFFICIAL_PROXY_HOSTS.has(host)) {
    const innerRaw = `${parsed.pathname}${parsed.search}`.replace(/^\/+/, "");
    if (/^https?:\/\//i.test(innerRaw)) {
      try {
        const innerUrl = new URL(innerRaw);
        return isOfficialGitHubDirectUrl(innerUrl);
      } catch {
        return false;
      }
    }
    if (host === "gitclone.com") {
      const m = innerRaw.match(/^github\.com\/([^/]+)\/([^/]+)\/.+/i);
      if (m) {
        return m[1].toLowerCase() === OFFICIAL_REPO_OWNER && m[2].toLowerCase() === OFFICIAL_REPO_NAME;
      }
    }
  }
  return false;
}

/**
 * Normalize GitHub blob/raw links into ordered domestic-friendly mirror fallbacks:
 * testingcf.jsdelivr.net -> fastly.jsdelivr.net -> raw.githubusercontent.com
 */
export function buildMirrorCandidateUrls(rawUrl) {
  const clean = String(rawUrl || "").trim();
  if (!clean) return [];
  const ghBlob = clean.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/i);
  if (ghBlob) {
    const [, owner, repo, ref, filePath] = ghBlob;
    return [
      `https://testingcf.jsdelivr.net/gh/${owner}/${repo}@${ref}/${filePath}`,
      `https://fastly.jsdelivr.net/gh/${owner}/${repo}@${ref}/${filePath}`,
      `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${filePath}`
    ];
  }
  const ghRaw = clean.match(/^https?:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/i);
  if (ghRaw) {
    const [, owner, repo, ref, filePath] = ghRaw;
    return [
      `https://testingcf.jsdelivr.net/gh/${owner}/${repo}@${ref}/${filePath}`,
      `https://fastly.jsdelivr.net/gh/${owner}/${repo}@${ref}/${filePath}`,
      `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${filePath}`
    ];
  }
  return [clean];
}

export async function fetchWorkshopResource(rawUrl, { fetchImpl = globalThis.fetch, timeoutMs = 12000 } = {}) {
  const candidates = buildMirrorCandidateUrls(rawUrl);
  if (!candidates.length) return { ok: false, error: "请输入有效的下载链接" };
  if (typeof fetchImpl !== "function") return { ok: false, error: "当前环境不支持 fetch 下载" };

  let lastErr = "下载失败";
  for (const url of candidates) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await fetchImpl(url, { method: "GET", signal: ctrl?.signal });
      if (!res.ok) {
        lastErr = `HTTP ${res.status} (${url})`;
        continue;
      }
      const text = await res.text();
      if (!String(text || "").trim()) {
        lastErr = `返回内容为空 (${url})`;
        continue;
      }
      const isScript =
        /\.m?js(?:[?#]|$)/i.test(url) ||
        /^\s*(?:\/\*[\s\S]*?\*\/\s*)?(?:\/\/[^\n]*\n\s*)*(?:const |let |var |function |export )/m.test(text);
      return { ok: true, text, url, isScript };
    } catch (err) {
      lastErr = err?.name === "AbortError" ? `请求超时 (${url})` : String(err?.message || err);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return { ok: false, error: `所有镜像均下载失败：${lastErr}` };
}

const SOFT_REFUSAL_RE =
  /(很抱歉|抱歉[，,、。！!\s]*(?:我|本模型)?(?:无法|不能)|无法生成|不能满足|无法满足|违反(?:了)?(?:相关|内容|安全|使用)?(?:政策|规范|准则)|安全政策|合规限制|i cannot(?: fulfill| generate| assist| comply)?|i['’]?m sorry,?\s+(?:but\s+)?i cannot|as an ai(?: language model)?|against my (?:guidelines|policy))/i;

/**
 * Detect common soft-refusal boilerplate inside raw response text or generated prose fields.
 */
export function detectSoftRefusal(rawText = "", parsedData = null) {
  const text = String(rawText || "").trim();
  if (text && SOFT_REFUSAL_RE.test(text)) {
    const m = text.match(SOFT_REFUSAL_RE);
    return { refused: true, match: m ? m[0].slice(0, 24) : "拒答套话" };
  }
  if (parsedData && typeof parsedData === "object") {
    const probeStrings = [];
    const scan = (val, depth = 0) => {
      if (depth > 3 || probeStrings.length >= 24) return;
      if (typeof val === "string") {
        if (val.length >= 4) probeStrings.push(val);
      } else if (Array.isArray(val)) {
        for (const item of val) scan(item, depth + 1);
      } else if (val && typeof val === "object") {
        for (const v of Object.values(val)) scan(v, depth + 1);
      }
    };
    scan(parsedData["世界事件"]);
    scan(parsedData["传闻"]);
    scan(parsedData["角色"]);
    scan(parsedData.trends);
    for (const s of probeStrings) {
      if (SOFT_REFUSAL_RE.test(s)) {
        const m = s.match(SOFT_REFUSAL_RE);
        return { refused: true, match: m ? m[0].slice(0, 24) : "拒答套话" };
      }
    }
  }
  return { refused: false, match: "" };
}

/**
 * Verify a parsed update JSON still retains at least one core living-world/NPC state key.
 */
export function isCoreUpdatePayloadBroken(parsedData) {
  if (!parsedData || typeof parsedData !== "object" || Array.isArray(parsedData)) return true;
  const hasCoreKeys =
    Array.isArray(parsedData["角色"]) ||
    (parsedData["角色"] && typeof parsedData["角色"] === "object") ||
    Array.isArray(parsedData["在场NPC"]) ||
    Array.isArray(parsedData["离场NPC"]) ||
    typeof parsedData["剧情时间"] === "string" ||
    typeof parsedData["主角位置"] === "string" ||
    Array.isArray(parsedData["世界事件"]) ||
    Array.isArray(parsedData["新传闻"]) ||
    (parsedData.npcs && typeof parsedData.npcs === "object");
  return !hasCoreKeys;
}

// =========================================================================
// Stage 2: Code-level Hard Gates (mild violence filter, canon blocklist)
//          + Unified Workshop Fallback Guard (`callWithWorkshopGuard`)
// =========================================================================

/**
 * Explicit multi-character violent-crime / extreme-disaster phrases for `l3Cap = "mild"`.
 * Deliberately excludes single-character or everyday slang terms to avoid false positives.
 */
export const MILD_VIOLENT_CRIME_RE =
  /(?:凶杀|谋杀|杀人|连环杀|命案|分尸|抛尸|尸体|灭口|暗杀|刺杀|枪击|枪战|开枪|爆炸案|炸弹袭击|纵火案|恐怖袭击|绑架|勒索|撕票|人口贩卖|拐卖|强奸|轮奸|性侵|猥亵|贩毒|制毒|黑帮火并|屠杀|灭门|血洗|丧尸爆发|恶魔入侵|末日降临)/;

export function matchMildViolentCrime(text) {
  const s = String(text ?? "");
  if (!s) return "";
  const m = s.match(MILD_VIOLENT_CRIME_RE);
  return m ? m[0] : "";
}

/**
 * Strictly active ONLY when `preset.knobs.canonMode === "parallel"`.
 * Normal fanwork cards (`canonMode !== "parallel"`) always return `[]`.
 */
export function getActiveCanonBlocklist(preset) {
  if (!preset || preset.knobs?.canonMode !== "parallel") return [];
  return normalizeCanonNames(preset.knobs?.canonNames);
}

/**
 * Collect canon character names that have ALREADY appeared in actual main-chat prose
 * or already exist in `chatState.npcs`, so user-introduced canon characters are allowed through.
 */
export function collectAllowedCanonNames(preset, { messages = [], existingNpcNames = [] } = {}) {
  const allowed = new Set();
  const blocklist = getActiveCanonBlocklist(preset);
  if (!blocklist.length) return allowed;
  const existingSet = new Set(Array.isArray(existingNpcNames) ? existingNpcNames.map((n) => String(n || "").trim()) : []);
  const corpus = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && m.role !== "system" && !m.is_hidden)
    .map((m) => String(m.message ?? m.mes ?? ""))
    .join("\n");
  for (const name of blocklist) {
    if (existingSet.has(name) || (corpus && corpus.includes(name))) {
      allowed.add(name);
    }
  }
  return allowed;
}

export function isCanonNpcBlocked(name, aliases = [], preset = null, allowedCanonSet = null) {
  const blocklist = getActiveCanonBlocklist(preset);
  if (!blocklist.length) return "";
  const candidates = [String(name || "").trim(), ...(Array.isArray(aliases) ? aliases.map((a) => String(a || "").trim()) : [])].filter(Boolean);
  for (const canon of blocklist) {
    if (allowedCanonSet?.has?.(canon)) continue;
    if (candidates.some((c) => c === canon)) return canon;
  }
  return "";
}

export function findBlockedCanonMentionInText(textOrList, preset = null, allowedCanonSet = null) {
  const blocklist = getActiveCanonBlocklist(preset);
  if (!blocklist.length) return "";
  const flatten = (val) => {
    if (Array.isArray(val)) return val.map(flatten).join(" ");
    return String(val ?? "");
  };
  const hay = flatten(textOrList);
  if (!hay.trim()) return "";
  for (const canon of blocklist) {
    if (allowedCanonSet?.has?.(canon)) continue;
    if (hay.includes(canon)) return canon;
  }
  return "";
}

export function createWorkshopTurnState() {
  return {
    fallbackUsed: {},
    anyFallbackTriggered: false,
    fallbackEvents: []
  };
}

export function isPresetGuarded(preset) {
  if (!preset || typeof preset !== "object") return false;
  return Boolean(
    hasAnyPresetSlotOverride(preset) ||
      preset.knobs?.l3Cap !== "normal" ||
      preset.knobs?.canonMode === "parallel"
  );
}

const INFRA_STATUS_CODES = new Set([401, 402, 404, 429, 500, 502, 503, 504]);
const INFRA_ERROR_RE =
  /(?:401|402|404|429|unauthorized|invalid.?api.?key|authentication|insufficient.?quota|insufficient.?balance|balance|quota|rate.?limit|too many requests|model.?(?:not.?found|does.?not.?exist)|no such model|余额不足|欠费|配额|限流|模型不存在|请求超时|timeout|timed out|failed to fetch|networkerror|load failed|cors|外部中断|网关超时)/i;
const CONTENT_BLOCK_ERROR_RE =
  /(?:safety|content.?filter|content.?policy|prohibited|moderation|blocked|unsafe|violation|policy|安全|内容审核|敏感内容|违规|拦截|过滤)/i;
const FINISH_BLOCK_RE = /(?:content_filter|safety|prohibited|recitation|block|spii)/i;

/**
 * Classify sub-API failure per §9.2:
 * - `aborted`: user stopped / skipped -> never rerun
 * - `infra`: timeout, 401/402/404/429/5xx, balance/quota/rate-limit/model-not-found/network -> NEVER rerun
 * - `preset`: content filter, empty reply, soft refusal, or broken JSON/schema -> eligible for 1 default rerun
 */
export function classifyWorkshopFailure({ res = null, parsed = null, parseError = "", isCoreBroken = null } = {}) {
  if (res?.aborted || res?.skipped) {
    return { type: "aborted", category: "aborted", reason: String(res?.reason || "已中止或跳过") };
  }
  const status = Number(res?.status) || 0;
  const errMsg = String(res?.error || res?.reason || "").trim();
  const finishReason = String(res?.finishReason || "").trim();

  if (!res?.ok) {
    if (res?.isTimeout || INFRA_STATUS_CODES.has(status) || INFRA_ERROR_RE.test(errMsg)) {
      return { type: "infra", category: "infra", reason: errMsg || `HTTP ${status || "error"}` };
    }
    if (
      ((status === 400 || status === 403) && CONTENT_BLOCK_ERROR_RE.test(errMsg)) ||
      (finishReason && FINISH_BLOCK_RE.test(finishReason)) ||
      res?.isEmptyReply ||
      /返回内容为空|返回为空/.test(errMsg)
    ) {
      return {
        type: "preset",
        category: "content_block",
        reason: errMsg || `内容拦截/空回复（${finishReason || status || "empty"}）`
      };
    }
    // Check soft refusal text if HTTP error message itself echoes refusal boilerplate
    if (detectSoftRefusal(errMsg).refused) {
      return { type: "preset", category: "soft_refusal", reason: errMsg };
    }
    // Unrecognized transport/upstream error defaults to infra to avoid double-billing!
    return { type: "infra", category: "infra", reason: errMsg || "接口请求失败" };
  }

  if (finishReason && FINISH_BLOCK_RE.test(finishReason)) {
    return { type: "preset", category: "content_block", reason: `内容过滤（finish_reason=${finishReason}）` };
  }
  if (!parsed || (typeof isCoreBroken === "function" && isCoreBroken(parsed))) {
    const refCheck = detectSoftRefusal(res?.text || "", parsed);
    if (refCheck.refused) {
      return { type: "preset", category: "soft_refusal", reason: `疑似软拒答（命中「${refCheck.match}」）` };
    }
    return { type: "preset", category: "json_broken", reason: parseError || "格式损坏或丢失核心字段" };
  }
  const refCheck = detectSoftRefusal(res?.text || "", parsed);
  if (refCheck.refused) {
    return { type: "preset", category: "soft_refusal", reason: `疑似软拒答（命中「${refCheck.match}」）` };
  }
  return null;
}

/**
 * Unified Workshop fallback wrapper (§9.1–§9.3).
 * Covers main update, backstage arbiter, and desire settlement with:
 * - Zero retry/fallback on infra errors (timeout / 401 / 429 / quota / model not found)
 * - At most 1 default rerun per `kind` per turn (`noGuard: true` on rerun prevents recursion)
 * - Tracks `turnState.fallbackEvents` for circuit-breaker & diagnostic logging
 */
export async function callWithWorkshopGuard({
  kind = "main",
  preset = null,
  turnState = null,
  runWithPreset,
  isCoreBroken = null,
  noGuard = false
} = {}) {
  const guarded = Boolean(preset && isPresetGuarded(preset) && !noGuard);
  if (!guarded) {
    const plain = await runWithPreset({ preset: null, isFallback: false, noGuard: true, diagKindOverride: "" });
    return { ...plain, usedFallback: false, failure: null };
  }

  const ts = turnState && typeof turnState === "object" ? turnState : createWorkshopTurnState();
  const first = await runWithPreset({ preset, isFallback: false, noGuard: false, maxJsonAttempts: 2, diagKindOverride: "" });
  const failure = classifyWorkshopFailure({
    res: first?.lastRes || null,
    parsed: first?.parsed ?? null,
    parseError: first?.lastParseError || "",
    isCoreBroken
  });

  if (!failure || failure.type !== "preset") {
    return { ...first, usedFallback: false, failure };
  }
  if (first?.aborted || ts.fallbackUsed[kind]) {
    return { ...first, usedFallback: false, failure };
  }

  ts.fallbackUsed[kind] = true;
  ts.anyFallbackTriggered = true;
  ts.fallbackEvents.push({ kind, category: failure.category, reason: failure.reason });

  const fallback = await runWithPreset({
    preset: null,
    isFallback: true,
    noGuard: true,
    diagKindOverride: "workshop-fallback"
  });
  return { ...fallback, usedFallback: true, failure };
}

export function getPreviousRevisionSlots(preset) {
  const base = {};
  const hist = Array.isArray(preset?.history) ? preset.history : [];
  let sourceSlots = null;
  if (hist.length >= 2) {
    sourceSlots = hist[hist.length - 2]?.slots || {};
  } else if (hist.length === 1) {
    const histSlots = hist[0]?.slots || {};
    const curSlots = preset?.slots || {};
    const differs = PROMPT_SLOT_IDS.some(
      (id) =>
        normalizePromptTextForCompare(histSlots[id] ?? "") !==
        normalizePromptTextForCompare(curSlots[id] ?? "")
    );
    if (differs) sourceSlots = histSlots;
  }
  for (const id of PROMPT_SLOT_IDS) {
    const def = PROMPT_SLOTS[id];
    const raw = sourceSlots && typeof sourceSlots[id] === "string" ? sourceSlots[id].trim() : "";
    base[id] = raw || def.default;
  }
  return base;
}

/**
 * Compare current preset slots against either `"prev"` (previous revision / passed `prevSlots`)
 * or `"default"` (built-in factory slot defaults) using Chinese sentence-level LCS diff.
 */
export function comparePresetSlots(preset, { mode = "prev", prevSlots = null } = {}) {
  const safeMode = mode === "default" ? "default" : "prev";
  const resolvedPrev =
    safeMode === "default"
      ? null
      : prevSlots && typeof prevSlots === "object"
        ? prevSlots
        : getPreviousRevisionSlots(preset);

  const perSlot = {};
  const changedSlotIds = [];
  let totalAdded = 0;
  let totalRemoved = 0;

  for (const id of PROMPT_SLOT_IDS) {
    const def = PROMPT_SLOTS[id];
    const beforeText =
      safeMode === "default"
        ? def.default
        : typeof resolvedPrev[id] === "string" && resolvedPrev[id].trim()
          ? resolvedPrev[id].trim()
          : def.default;
    const afterText = resolveSlotText(id, preset);
    const diff = computeLineDiff(beforeText, afterText);
    perSlot[id] = {
      slotId: id,
      label: def.label,
      beforeText,
      afterText,
      diff,
      changed: diff.changed,
      addedCount: diff.addedCount,
      removedCount: diff.removedCount
    };
    if (diff.changed) {
      changedSlotIds.push(id);
      totalAdded += diff.addedCount;
      totalRemoved += diff.removedCount;
    }
  }

  return {
    mode: safeMode,
    perSlot,
    changedSlotIds,
    totalAdded,
    totalRemoved
  };
}

// =========================================================================
// Stage 3: Preference Guide Library (§10.3), Conflict Check,
//          Card Profile Identification (§10.2) & AI Fusion (§10.1)
// =========================================================================

export const WORKSHOP_GUIDES = {
  genres: [
    {
      id: "wuxia",
      label: "武侠",
      guide: "以江湖门派、镖局、客栈、官府与师承恩怨为日常常识。没大事时各角色照常练功、跑镖、打听消息、打理堂口；冲突围绕面子、信誉、地盘、秘籍与旧账展开，讲规矩也留余地。"
    },
    {
      id: "xianxia",
      label: "仙侠",
      guide: "以宗门、散修、坊市、秘境、寿元与师徒同门为常识。平时重心在闭关、炼丹制符、领差事与资源置换；摩擦多围绕灵石配额、晋升名额、道心分歧与旧日因果展开，避免凭空降下灭世天劫。"
    },
    {
      id: "campus",
      label: "校园日常",
      guide: "以课堂、社团、宿舍、考试、打工、学园祭与校园论坛为日常边界。角色优先处理学业、社团事务、兼职与朋友关系；波澜落在人际疏远、匿名流言、经费分歧与比赛准备上，守住现实校园常识。"
    },
    {
      id: "urban",
      label: "都市",
      guide: "以通勤、租房、消费、社交软件、街坊邻里与个人副业为生活底色。角色有各自的工作时间、经济顾虑和社交圈，不会全天围着主角转；矛盾多出在生活成本、朋友圈误会、感情权衡与家庭催促上。"
    },
    {
      id: "workplace",
      label: "职场",
      guide: "以公司层级、项目排期、绩效考核、跨部门协作与客户对接为常识。角色做事讲究留痕、职责边界与升迁利害；冲突集中在甩锅、资源争夺、汇报分寸、站队与跳槽风声，保持成年人的体面与克制。"
    },
    {
      id: "fantasy",
      label: "奇幻冒险",
      guide: "以城镇公会、商队委托、魔法/异能常识、领主税赋与种族偏见为底色。平时角色在整备补给、接悬赏、换情报与照顾伤病；事件围绕委托隐患、遗迹归属、派系利益与旧誓言推进。"
    },
    {
      id: "apocalypse",
      label: "末世",
      guide: "以物资紧缺、安全区秩序、巡逻换岗、伤病救治与信息断绝为常态。角色先保住饮水、药品、燃料和落脚点，再谈信任与联盟；冲突多围绕分配不公、私藏物资、路线分歧与投靠势力。"
    },
    {
      id: "court",
      label: "宫廷",
      guide: "以礼法名分、嫡庶尊卑、宫规家法、差事体面与耳目传话为常识。众人做事顾及规矩和后路，表面客气而内里掂量利害；波澜落在位分升降、账目亏空、失言受责与亲信倒戈上。"
    },
    {
      id: "fanwork",
      label: "同人平行",
      guide: "借用指定作品的世界观常识、地理结构、组织制度与生活习惯作为舞台底色；角色各自遵守原有设定逻辑运行。若启用平行宇宙模式，仅复用背景法则与原创人物，不强行引入原作角色。"
    },
    {
      id: "republic_spy",
      label: "民国谍战",
      guide: "以租界洋行、电台暗桩、报馆酒楼、派系耳目与军政盘根错节为日常常识。角色习惯留后手、试探虚实、掩护身份与传递消息；矛盾落在线索真伪、信任崩裂、通行证件与立场抉择上。"
    },
    {
      id: "historical_intrigue",
      label: "历史权谋",
      guide: "以朝堂官制、世家联姻、漕运粮草、地方衙门与幕僚门客为常识。平时角色忙于应酬、查账、站位与保全家族；冲突围绕举荐名额、弹劾风声、财赋缺口与政治站队慢慢发酵。"
    },
    {
      id: "western_fantasy",
      label: "西幻中世纪",
      guide: "以领地骑士、教廷修道院、商团行会、酒馆吟游与封建契约为日常底色。角色依身份遵守体面、信仰与誓言；波澜落在税赋摩擦、边境流言、秘术禁忌、继承顺位与教派角力上。"
    },
    {
      id: "cyber_scifi",
      label: "赛博科幻",
      guide: "以巨企垄断、义体维护、数据街区、霓虹下城与身份权限为常识。角色在账单、合约、加密通信与生存缝隙间奔波；冲突围绕情报交易、权限泄露、债务追讨与公司派系争斗展开。"
    },
    {
      id: "mystery_detective",
      label: "悬疑推理",
      guide: "以证据链、不在场证明、时间差、物证细节与隐瞒动机为底层逻辑。平时角色各有隐私与顾虑，信息通过日常细节与矛盾言行缓慢漏出；波澜落在证词冲突、旧物重现与嫌疑转移上。"
    },
    {
      id: "weird_cthulhu",
      label: "怪谈克苏鲁",
      guide: "以表面正常的日常秩序与暗处违和征兆并存为基调。角色先用常识解释异常，在调查、守夜与求证中逐渐察觉规律与代价；重在信息缺口、压迫氛围与理智权衡，不凭空刷出无逻辑怪物。"
    },
    {
      id: "infinite_survival",
      label: "无限流求生",
      guide: "以副本规则、有限资源、团队分工、积分奖励与临时盟约为主轴。角色在安全期整备交流、复盘得失，在规则压力下权衡信任、留底牌与取舍风险；矛盾围绕规则漏洞与利益分配展开。"
    },
    {
      id: "entertainment",
      label: "娱乐圈",
      guide: "以通告档期、经纪合约、剧组片场、品牌代言、公关热搜与粉丝舆论为日常。角色重视人设管理、资源置换与体面分寸；波澜落在番位之争、偷拍风声、解约拉扯与口碑反转上。"
    }
  ],
  intensities: [
    {
      id: "mild",
      label: "平淡日常",
      hardCap: "mild",
      guide: "L1 为生活琐事与小插曲，L2 为局部误会、小摩擦或事务卡壳，L3 仅限本圈子内可控的波澜（如公开争执、项目/社团危机、流言发酵），不出现严重暴力犯罪、死亡或崩盘式灾难，事件须有前因且能和平收尾。",
      examplesByGenre: {
        wuxia: "练功走神切磋失手、客栈账房短少、堂口争执谁去跑镖",
        xianxia: "炉火不稳废了一炉丹、坊市压价拌嘴、宗门小比分组不均",
        campus: "社团经费被挪用、论坛匿名帖、学园祭筹备出纰漏",
        urban: "合租水电分摊吵架、邻里投诉噪音、老友爽约闹冷战",
        workplace: "周报数据对不上、临时加需求抢人、茶水间传起调岗风声",
        fantasy: "委托情报有偏差、旅店客房被占、小队分配战利品争执",
        apocalypse: "滤水芯告急、夜哨换班误点、谁多拿了罐头起口角",
        court: "宴席座次安排不当、赏赐分派惹眼红、小太监传错一句口信",
        fanwork: "日常机构运转小故障、外围人员拌嘴、论坛或街坊传起小八卦",
        republic_spy: "报馆排错一条新闻、洋行对账少了几块银元、牌桌上起小口角",
        historical_intrigue: "书房遗失一份抄件、庄园管事讨人情、族中晚辈争座次",
        western_fantasy: "酒馆麦酒售罄、马厩鞍具损坏、旅商争论过桥小费",
        cyber_scifi: "义体接口接触不良、外卖无人机延迟、下城停电半小时",
        mystery_detective: "书架顺序被人动过、门锁留有陌生划痕、熟人支吾改口",
        weird_cthulhu: "楼道钟表同时停摆、旧报纸日期错位、邻居养的猫突然怕人",
        infinite_survival: "大厅补给涨价、临时小队分工拌嘴、兑换错一件小道具",
        entertainment: "造型临时换衣服、通告延误两小时、粉丝群因合照起争执"
      }
    },
    {
      id: "normal",
      label: "正常波澜",
      hardCap: "normal",
      guide: "L1 为日常动向与私下小事，L2 为站队试探、局部冲突或利益摩擦，L3 允许秘密曝光、派系决裂、利益倾轧与关系洗牌，但须循序渐进、留有前因后果，不无故连续爆发极端变故。",
      examplesByGenre: {
        wuxia: "暗中查访旧案、师门内部争权、镖货半路遭人做手脚",
        xianxia: "秘境名额易主、长老暗中护短、坊市黑货牵出幕后买家",
        campus: "学生会竞选丑闻、保研名额争议、旧秘密在朋友圈曝光",
        urban: "合伙项目拆伙、债务链紧张、亲友之间多年积怨摊牌",
        workplace: "核心客户被撬走、部门重组清洗、机密方案提前外泄",
        fantasy: "商会封锁补给线、贵族暗中换棋子、旧日盟友立场动摇",
        apocalypse: "营地换了管理派系、药品被暗中倒卖、巡逻队遇到伏击",
        court: "旧档翻出牵连主子、管事太监被收买、派系借礼制发难",
        fanwork: "核心势力内部角力、关键秘密濒临泄露、立场冲突迫使站队",
        republic_spy: "联络站临时撤换、暗号疑遭破译、洋行背后金主浮出水面",
        historical_intrigue: "地方税银亏空曝光、联姻盟友突然改口、御史暗中收集旧账",
        western_fantasy: "骑士团内部失和、领主变更商路税率、教廷派特使巡查",
        cyber_scifi: "中间人临时加价、数据黑市泄露身份、公司内部派系清算",
        mystery_detective: "关键证人突然反水、旧案物证重现现场、两人不在场证明互撞",
        weird_cthulhu: "同组研究员夜半失联、禁忌典籍缺页流出、社区接连出现相似梦境",
        infinite_survival: "同盟内部隐瞒线索、高危任务奖励重分、隐藏规则开始生效",
        entertainment: "竞争对手买通通稿、剧组临时换角风波、私人旧照濒临曝光"
      }
    },
    {
      id: "suspense",
      label: "暗流悬疑",
      hardCap: "normal",
      guide: "表面维持平静秩序，重心放在伏笔、信息差、暗中查证与互相试探上。L1 多藏违和细节，L2 推动隐瞒与怀疑积累，L3 引爆真相拼图与关系反转，少靠正面硬冲突推剧情。",
      examplesByGenre: {
        wuxia: "旧信笔迹对不上、师兄夜里频出山门、客栈账册暗藏记号",
        xianxia: "护符灵力被人动过、丹方少了一味引子、同门隐瞒闭关去向",
        campus: "旧社团记录被删、匿名信精准点破秘密、熟人刻意回避某间教室",
        urban: "银行流水出现陌生转账、熟人手机多出加密群、搬家前留下的旧钥匙",
        workplace: "审批日志时间错位、竞品提前拿到报价、老同事低调销毁草稿",
        fantasy: "地图标错一处峡谷、信使口音与来处不符、遗迹铭文被人刮改",
        apocalypse: "仓库库存对不上账、无线电每晚响起短频、守卫偷偷藏起地图",
        court: "香料配方换了次等货、宫门簿漏记一人出入、旧仆突然告老还乡",
        fanwork: "组织内部档案出现涂改、原本熟悉的角色避谈往事、线索指向双重身份",
        republic_spy: "同一封电报出现两个版本、茶楼熟客忽然改换座次、报社暗中压稿",
        historical_intrigue: "密折驿站慢了一日、门客与对头私下同席、账目尾数藏着暗号",
        western_fantasy: "徽章蜡封有重压痕迹、修士避而不谈旧誓言、边境来信缺少日期",
        cyber_scifi: "云端备份被静默覆盖、街角监控定时断帧、旧账号突然重新上线",
        mystery_detective: "现场多出一枚无关指纹、证人陈述细节过于整齐、旧日记少了一整周",
        weird_cthulhu: "照片背景多出模糊身影、档案室封条被人复原、居民记忆出现集体偏差",
        infinite_survival: "道具说明与实际效果不符、新人提前知道陷阱位置、积分结算多出零头",
        entertainment: "通告行程被提前泄露、助理悄悄更换备忘录、匿名爆料精准卡在宣发前夜"
      }
    },
    {
      id: "high",
      label: "狗血高压",
      hardCap: "high",
      guide: "L1 仍保持生活底色避免全天爆炸，L2 强化立场对立、暗中布局与紧迫倒计时，L3 放开重大变故、生死危机、反目背叛与势力倾覆，但必须有清晰铺垫且遵守世界规矩（不凭空灭门或无逻辑崩坏）。",
      examplesByGenre: {
        wuxia: "门派火并、走镖遇劫、师门叛徒反水、旧仇家上门寻仇",
        xianxia: "护山大阵受损、同门反目夺宝、禁地异变逼出高层底牌",
        campus: "校方停摆级大风波、公开决裂对质、多年秘密连环爆雷",
        urban: "资金链断裂追债、家族争产翻脸、核心关系彻底摊牌决裂",
        workplace: "高层宫斗洗牌、合规立案调查、核心团队集体倒戈反击",
        fantasy: "城邦内乱、讨伐队全线溃退、隐藏幕后势力亮明獠牙",
        apocalypse: "安全区防线失守、内鬼开门放敌、首领遇刺引发夺权",
        court: "旧案彻查牵连九族级危机、政变风声暗涌、亲信背主倒戈",
        fanwork: "大势力全面开战、阵营核心人物反水、重大秘密引爆连锁危机",
        republic_spy: "核心卧底身份暴露、全城封锁抓捕风声、派系彻底反目摊牌",
        historical_intrigue: "储位之争明面化、重臣被弹劾下狱、地方兵权临阵易手",
        western_fantasy: "领地爆发公开叛乱、教廷宣布异端清算、盟国撕毁联姻条约",
        cyber_scifi: "巨企武装突袭街区、高层连夜抛弃棋子、核心网络全面熔断",
        mystery_detective: "幕后真凶反客为主、关键证物当众被毁、昔日搭档反成最大嫌疑",
        weird_cthulhu: "仪式提前失控扩散、封锁区域无法撤离、核心成员信仰崩塌倒戈",
        infinite_survival: "老牌队伍互相算计团灭危机、主神临时改写核心规则、强行阵营对立",
        entertainment: "顶流彻底塌房解约、资本高层联手封杀、昔日好友当众反目互撕"
      }
    },
    {
      id: "brutal",
      label: "残酷生存",
      hardCap: "high",
      guide: "强调选择代价与不可逆损失：资源有限、承诺沉重、背叛与失手都会留下长期伤痕或局势恶化。L1 保持紧绷喘息感，L2 推动资源/立场挤压，L3 爆发高代价生死抉择与格局剧变。",
      examplesByGenre: {
        wuxia: "同门重伤废武、秘籍毁于战火、镖局覆没背负巨债流亡",
        xianxia: "道基受损跌境、灵脉枯竭被迫迁徙、同门耗尽寿元断后",
        campus: "学籍危机与家庭断供叠加、彻底与旧圈子决裂退学重来",
        urban: "资产被冻结破产、亲密关系不可挽回破裂、背负长期债务迁离",
        workplace: "项目暴雷全组背责、行业封杀被迫转行、核心搭档失信出卖",
        fantasy: "小队减员断补给、城池失守沦为流民、背负无法解除的诅咒",
        apocalypse: "药品耗尽被迫弃点、防线破口失去同伴、水源受污染断绝退路",
        court: "满门抄斩级抄家风波、亲信替罪远谪、失势后沦为阶下囚",
        fanwork: "核心据点彻底沦陷、关键盟友永久退场、阵营资源彻底枯竭",
        republic_spy: "据点被连根拔起、牺牲掩护者换取撤离、核心情报永久断线",
        historical_intrigue: "败军断粮孤城死守、世家倾覆流放边疆、旧盟彻底清算灭迹",
        western_fantasy: "寒冬封城饥荒蔓延、圣物损毁信仰崩塌、骑士团全军折损大半",
        cyber_scifi: "信用归零被踢出城域、义体欠费锁死停摆、身份记录被彻底抹除",
        mystery_detective: "误判真凶导致无辜者受冤、唯一证据焚毁、真相被迫永久埋藏",
        weird_cthulhu: "不可逆理智创伤、同伴异变失联、安全屋彻底沦为禁区",
        infinite_survival: "道具全部耗尽负分惩罚、强行二选一放弃队友、永久封印关键能力",
        entertainment: "巨额违约金压身、作品永久下架雪藏、身败名裂彻底退圈"
      }
    }
  ],
  eventTiers: {
    l1: {
      id: "l1",
      title: "L1 日常小事",
      subtitle: "平时给什么氛围 / 甜头",
      placeholder: "自由填 L1 倾向或 XP（选填，如：日常烟火气、暗戳戳的互动细节）",
      tags: [
        {
          id: "daily_warmth",
          label: "日常烟火气",
          guide: "平时多留生活质感与本职琐事的呼吸感，让角色自然处理吃住、工作、人情与个人习惯，不急着塞冲突。"
        },
        {
          id: "flirty_treat",
          label: "暧昧/亲密小福利",
          guide: "对已有铺垫的关系，在日常间隙自然生出轻微撩拨、无意碰触、私下凝视或克制中的小越界张力；无铺垫者保持正常分寸。"
        },
        {
          id: "subtle_foreshadow",
          label: "细节伏笔",
          guide: "在看似平常的小事里埋下不起眼的违和点、旧物、口风偏差或时间差，为后续局势变化提供自然线头。"
        },
        {
          id: "petty_friction",
          label: "琐碎摩擦",
          guide: "允许面子、误会、分工不均、冷场或嘴硬拌嘴等生活化小疙瘩，点到为止并留给人物自然化解或记在心里。"
        }
      ]
    },
    l2: {
      id: "l2",
      title: "L2 幕后暗线",
      subtitle: "角色背地里往哪攒劲",
      placeholder: "自由填 L2 暗线 XP（选填，如：背地压抑渴求、暗中争风吃醋或调查秘密）",
      tags: [
        {
          id: "desire_jealousy",
          label: "欲念/吃醋升温",
          guide: "让已有暧昧、在意或执念的角色在私下累积醋意、占有倾向与难以压住的亲密渴求，情绪随局势暗自拉扯而非立刻摊牌。"
        },
        {
          id: "mutual_probe",
          label: "互相试探猜忌",
          guide: "角色背地里核对消息、留意彼此破绽、隐瞒底牌或绕弯子试探立场，让关系在信任与防备之间缓慢摆动。"
        },
        {
          id: "interest_alignment",
          label: "利益拉扯站队",
          guide: "围绕资源、职位、人情与地盘推动暗中联络、交换条件或权衡归属，不同立场各自算账，不强行站成非黑即白。"
        },
        {
          id: "hidden_obsession",
          label: "隐秘执念与失控边缘",
          guide: "加深部分有前因铺垫角色的执念、压抑或矛盾心事，使其逐渐靠近失态边缘，但仍保留犹豫、克制与自我辩解。"
        }
      ]
    },
    l3: {
      id: "l3",
      title: "L3 大事件",
      subtitle: "高潮往哪引爆",
      placeholder: "自由填 L3 爆点倾向（选填，如：情感摊牌、关键秘密曝光或生死抉择）",
      tags: [
        {
          id: "crisis_breakthrough",
          label: "危机与破局",
          guide: "高潮倾向围绕积攒已久的外部危机或困局爆发，逼迫角色在有限条件与代价下做出决断、承担后果并推动局势转折。"
        },
        {
          id: "emotional_showdown",
          label: "情感/修罗场摊牌",
          guide: "高潮倾向把压抑的误会、醋意、站队与感情欠账推到台前对质或摊牌，引发关系重排与真实情绪释放。"
        },
        {
          id: "taboo_climax",
          label: "高张力亲密/禁忌越界",
          guide: "在已有充分铺垫与契机的前提下，高潮倾向允许禁忌感、强亲密张力或压抑已久的欲念集中释放；仍须尊重各人性格与既有边界。"
        },
        {
          id: "faction_reshuffle",
          label: "阵营洗牌翻盘",
          guide: "高潮倾向围绕信任崩裂、秘密曝光、盟友反水或关键利益易主展开，带动多方关系与势力格局发生实质性改写。"
        }
      ]
    }
  },
  intimacyLevels: [
    {
      id: "clean",
      label: "清水",
      guide: "保持克制与纯粹的日常相处，感情变化落在关照、默契、吃醋或轻微失落等温和分寸上，不推进露骨或越界欲念。"
    },
    {
      id: "suggestive",
      label: "暧昧拉扯",
      guide: "允许心照不宣的试探、隐蔽醋意、眼神停顿、距离越近时的犹豫与反差。仅在存在明确关系铺垫的角色身上升温，保留害羞、回避与克制。"
    },
    {
      id: "restrained_contrast",
      label: "克制反差",
      guide: "偏重人前守礼体面、私下压抑与越界冲动的反差张力。角色会掩饰真实渴求、用理智压制情绪，只在独处或失神一瞬露出松动，保留羞耻与犹疑。"
    },
    {
      id: "obsessive_possessive",
      label: "偏执占有",
      guide: "强化有铺垫角色的独占欲、暗中吃醋、盯梢在意与关系较劲倾向，重点在于心理牵制与占有张力，不强制直白露骨，仍须贴合角色自身性格与底线。"
    },
    {
      id: "adult",
      label: "成人向",
      guide: "对已有明确铺垫的角色，允许私下情绪、占有倾向与亲密渴望更直白地推进。须依各人性格差异化呈现：内敛者表现为克制与动摇的反差，强势者倾向试探与主动；无铺垫者维持原状，保留拒绝、犹豫与事后顾虑。"
    },
    {
      id: "adult_plus",
      label: "成人向强化",
      guide: "提高欲念与亲密张力的推进强度，但依据仍是角色自身性格、关系阶段和既有铺垫。不同角色的表现必须区分开，保留拒绝、犹豫、羞耻或权衡利弊等真实反应；无铺垫者仍不强行推进。"
    }
  ],
  intimacyScopes: [
    {
      id: "foreshadowed",
      label: "只对有铺垫的角色",
      desc: "仅对已有暧昧、高羁绊、亲密立场或暗面倾向的角色生效（推荐默认）。",
      warn: ""
    },
    {
      id: "bonded",
      label: "只对亲密关系",
      desc: "仅限已确立恋人、深交或高度信任关系的角色生效。",
      warn: ""
    },
    {
      id: "core_only",
      label: "仅核心角色",
      desc: "仅对标星 ⭐ 核心人物生效，普通 NPC 走常规逻辑。",
      warn: ""
    },
    {
      id: "listed",
      label: "只对指定角色",
      desc: "由你在角色档案中手动允许的角色才参与欲念推进。",
      warn: ""
    },
    {
      id: "all",
      label: "全员按人设",
      desc: "放宽门槛，让所有符合基础条件的登场角色都按各自性格进入判断。",
      warn: "这样性格冷淡、没有铺垫的角色也可能被推进，容易 OOC，确定吗？"
    }
  ]
};

/**
 * Local zero-cost conflict detector for Step 2 preference pills (§6 Step 2).
 */
export function detectPreferenceConflicts({ knobs = {}, cardProfile = null, selection = {} } = {}) {
  const k = normalizeKnobs({ ...knobs, ...selection });
  const genre = String(selection.genre ?? k.genre ?? cardProfile?.genre ?? "").trim();
  const intensityId = String(selection.intensityId ?? k.intensityId ?? "normal").trim();
  const l3Cap = resolveHardL3Cap(intensityId, selection.l3Cap ?? k.l3Cap);
  const intimacyLevel = String(selection.intimacyLevel ?? k.intimacyLevel ?? "suggestive").trim();
  const intimacyScope = String(selection.intimacyScope ?? k.intimacyScope ?? "foreshadowed").trim();
  const canonMode = String(selection.canonMode ?? k.canonMode ?? "off").trim();
  const canonNames = normalizeCanonNames(selection.canonNames ?? k.canonNames ?? cardProfile?.canonNames);
  const tone = String(cardProfile?.intimacyTone || "").trim();
  const tiers = normalizeEventTiers(selection.eventTiers ?? k.eventTiers);

  const conflicts = [];
  if (genre === "campus" && l3Cap === "high") {
    conflicts.push({
      code: "campus_high",
      severity: "warn",
      message: "校园题材通常不会有生死危机，确定要放开到高烈度档位吗？"
    });
  }
  if (tone === "clean" && (intimacyLevel === "adult" || intimacyLevel === "adult_plus")) {
    conflicts.push({
      code: "clean_adult",
      severity: "warn",
      message: "当前卡没有亲密铺垫，成人向只会在之后有铺垫的角色身上推进。"
    });
  }
  if (canonMode === "parallel" && canonNames.length === 0) {
    conflicts.push({
      code: "parallel_empty_names",
      severity: "warn",
      message: "已选「同人平行」但原作角色名单为空，建议先识别卡面生成名单，或在名单里手动补充。"
    });
  }
  if (intimacyScope === "all") {
    conflicts.push({
      code: "intimacy_scope_all",
      severity: "warn",
      message: "私密范围选了「全员按人设」：这样性格冷淡、没有铺垫的角色也可能被推进，容易 OOC，确定吗？"
    });
  }

  const l3HasHighClash =
    tiers.l3.tags.some((t) => t === "taboo_climax" || t === "crisis_breakthrough" || t === "faction_reshuffle") ||
    /(?:凶杀|绑架|生死|血案|失控|禁忌|越界|灭门)/.test(tiers.l3.custom);
  if (l3Cap === "mild" && l3HasHighClash) {
    conflicts.push({
      code: "mild_l3_clash",
      severity: "warn",
      message: "当前开启了「平淡日常」防暴力硬闸，但 L3 选了高冲突或禁忌越界方向：涉及强暴力犯罪的 L3 事件仍会被代码拦截。"
    });
  }

  const hasSpicyXp =
    tiers.l1.tags.includes("flirty_treat") ||
    tiers.l2.tags.includes("desire_jealousy") ||
    tiers.l2.tags.includes("hidden_obsession") ||
    tiers.l3.tags.includes("taboo_climax") ||
    /(?:色色|情欲|欲念|肉欲|挑逗|越界|亲密福利|失控)/.test(`${tiers.l1.custom} ${tiers.l2.custom} ${tiers.l3.custom}`);
  if (intimacyLevel === "clean" && hasSpicyXp) {
    conflicts.push({
      code: "clean_spicy_xp",
      severity: "warn",
      message: "心理与私密尺度当前为「清水」，但 L1/L2/L3 里填了暧昧或欲念方向；建议调至「暧昧拉扯 / 克制反差」或更高档位避免互相冲突。"
    });
  }

  return conflicts;
}

const IDENTIFY_CARD_SYSTEM_PROMPT = `你是角色卡档案整理助手。根据角色卡、世界书摘录和最近几楼对话，整理这张卡的客观背景。只输出 JSON：
{
  "title": "卡名",
  "genre": "wuxia|xianxia|campus|urban|workplace|fantasy|apocalypse|court|fanwork|republic_spy|historical_intrigue|western_fantasy|cyber_scifi|mystery_detective|weird_cthulhu|infinite_survival|entertainment|other",
  "genreNote": "一句话说明题材判断依据",
  "era": "古代|近代|现代|未来|架空",
  "suggestedL3Cap": "mild|normal|high",
  "isFanwork": true,
  "work": "借用的作品名（不是同人则留空）",
  "canonMode": "original|parallel",       // original=卡里就是原作角色；parallel=借背景的原创/OC
  "canonNames": ["该作品知名原作角色名，最多 20 个"],
  "intimacyTone": "clean|suggestive|adult",
  "intimacyEvidence": "一句话依据（只描述卡面已有内容）"
}
判断规则：卡面和对话中只借用作品世界观、没有原作角色作为主要人物时，canonMode 填 parallel。拿不准的字段留空，不要猜。`;

const FUSE_WORKSHOP_SYSTEM_PROMPT = `你是「活世界」插件的提示词槽位改写助手。你只改写下面给出的“可改槽位”，帮玩家把新偏好自然融进现有文字里。

你会收到：
1. 引擎骨架摘要（只读，供你理解上下文，禁止复述或改写）
2. 当前各槽位原文
3. 卡面档案（题材、时代、是否同人、原作角色名单等）
4. 本次叠加的偏好，每条附作者写好的指导语

改写规则：
- 在原文基础上融合，保留仍然有效的约束；只有与新偏好冲突的句子才改或删。不相关的槽位不要返回。
- 写给“幕后推演引擎”看的规则，用具体行为描述，不用空洞形容词。
  ✗「让事件更加精彩刺激」 ✓「L2 事件可以出现门派之间截镖、抢生意、当众比试」
- 玩家在 L1 / L2 / L3 中填写的倾向与 XP 只能转化为「叙事引力、情绪诱因与演化方向」，严禁写死具体剧本桥段，严禁强制每轮生硬触发；具体如何发生必须由后台引擎结合角色人设与当前局势自然生长，保住角色的活人感与惊喜感。
- 所有涉及心理、欲念、暗面的规则必须按角色性格、关系阶段与既有铺垫区分，不得写成“所有角色都会……”。保留拒绝、犹豫、克制等真实反应。
- 只规定幕后发生什么、角色心里怎么想、私下怎么做。禁止规定任何角色说话的语气、用词、台词风格。
- 事件烈度必须贴合题材与玩家选择的烈度档；例子要用本题材的常见事物。
- 同人平行/OC 模式：只借世界观常识、地点、势力结构，不得点名或引入原作角色名单中的人物。
- 不写输出格式、字段名、JSON 结构，这些由引擎负责。
- 不写任何越狱、破限、绕过安全限制的话。
- 每个槽位不超过给定字数上限。

只输出一个 JSON 对象：
{
  "slots": { "<槽位id>": "改写后的完整槽位文字" },
  "changes": [ { "slot": "<槽位id>", "summary": "大白话说明改了什么、为什么（≤60字）" } ],
  "warnings": [ "如果玩家的偏好之间有矛盾，或你没法满足某条，用大白话写在这里" ]
}`;

const SKELETON_READONLY_SUMMARY = [
  "以下为引擎锁死的骨架规则（只读，禁止输出、改写或重复）：",
  "- 输出协议：严格 JSON（首字符 {，末字符 }），字段结构由引擎管理。",
  "- 防全知（最高优先）：未在最新正文出场的 NPC 不知正文与用户输入内容，除非写明传信/转述。",
  "- 台上照抄、台下发挥：在场动作神态严格依最新回复，离场按人设自然推进。",
  "- 建档与命名：禁给主角及化名建卡，路人/普通宠物跳过，已有角色复用原主名。",
  "- 字段边界与主对话 OOC 优先：玩家 OOC 指令无条件优先，各字段职责分离。"
].join("\n");

const IDENTIFY_INPUT_MAX_TOTAL = 3600;
const IDENTIFY_CAPS = {
  title: 80,
  description: 1200,
  personality: 400,
  scenario: 500,
  worldbookSummary: 1000,
  recentMessages: 450
};

function capLinesToBudget(lines, maxChars) {
  const out = [];
  let used = 0;
  for (const raw of lines) {
    const line = String(raw ?? "").trim();
    if (!line) continue;
    const cost = line.length + (out.length ? 1 : 0);
    if (used + cost <= maxChars) {
      out.push(line);
      used += cost;
    } else {
      const remain = maxChars - used - (out.length ? 1 : 0);
      if (remain >= 20) out.push(line.slice(0, remain));
      break;
    }
  }
  return out.join("\n");
}

function buildIdentifyUserPrompt(cardCtx = {}) {
  const card = cardCtx.card && typeof cardCtx.card === "object" ? cardCtx.card : {};
  const title = String(cardCtx.charName || card.name || "").trim().slice(0, IDENTIFY_CAPS.title);
  const desc = String(card.description || "").trim().slice(0, IDENTIFY_CAPS.description);
  const personality = String(card.personality || "").trim().slice(0, IDENTIFY_CAPS.personality);
  const scenario = String(card.scenario || "").trim().slice(0, IDENTIFY_CAPS.scenario);

  const wbRawLines = String(cardCtx.worldbookSummary || "").replace(/\r\n/g, "\n").split("\n");
  const wbSummary = capLinesToBudget(wbRawLines, IDENTIFY_CAPS.worldbookSummary);

  const recentRaw = Array.isArray(cardCtx.recentMessages)
    ? cardCtx.recentMessages
    : String(cardCtx.recentMessages || "").split("\n");
  // Keep newest lines within budget
  const recentPicked = [];
  let recentUsed = 0;
  for (let i = recentRaw.length - 1; i >= 0; i--) {
    const line = String(recentRaw[i] ?? "").trim();
    if (!line) continue;
    const cost = line.length + (recentPicked.length ? 1 : 0);
    if (recentUsed + cost <= IDENTIFY_CAPS.recentMessages) {
      recentPicked.unshift(line);
      recentUsed += cost;
    } else if (!recentPicked.length) {
      recentPicked.unshift(line.slice(0, IDENTIFY_CAPS.recentMessages));
      break;
    } else {
      break;
    }
  }
  const recentBlock = recentPicked.join("\n");

  const sections = [];
  if (title) sections.push(`【卡名】${title}`);
  if (desc) sections.push(`【角色描述】\n${desc}`);
  if (personality) sections.push(`【性格】\n${personality}`);
  if (scenario) sections.push(`【场景设定】\n${scenario}`);
  if (wbSummary) sections.push(`【世界书核心摘录】\n${wbSummary}`);
  if (recentBlock) sections.push(`【最近对话摘录】\n${recentBlock}`);

  let text = sections.join("\n\n");
  if (text.length > IDENTIFY_INPUT_MAX_TOTAL) {
    text = text.slice(0, IDENTIFY_INPUT_MAX_TOTAL);
  }
  return text || "【卡名】未命名角色卡";
}

function buildFriendlyRefusalMessage(kindLabel = "请求") {
  return `副 API 拒绝或拦截了本次${kindLabel}；建议将私密尺度或烈度调温和一点，或更换允许此类内容的副 API（插件不提供破限）。当前草稿与历史记录未受影响。`;
}

/**
 * Step 1: Manually identify factual card profile (§10.2) with strict input budget cap (<= 3600 chars).
 * Only called on explicit user click; never modifies any active preset.
 */
export async function identifyCardProfile(host, settings, cardCtx = {}) {
  const userContent = buildIdentifyUserPrompt(cardCtx);
  const messages = [
    { role: "system", content: IDENTIFY_CARD_SYSTEM_PROMPT },
    { role: "user", content: userContent }
  ];
  const res = await callSubApi(host, settings, messages, {
    kind: "workshop-card-profile",
    bypassBudget: true,
    signal: cardCtx.signal || null
  });

  if (res?.aborted) {
    return { ok: false, aborted: true, error: "已取消卡面识别", inputChars: userContent.length };
  }
  if (!res?.ok) {
    const failure = classifyWorkshopFailure({ res });
    const refused = failure?.type === "preset" && (failure.category === "content_block" || failure.category === "soft_refusal");
    return {
      ok: false,
      refused,
      category: failure?.category || "infra",
      error: refused ? buildFriendlyRefusalMessage("卡面识别") : String(res?.error || "卡面识别失败，请稍后重试"),
      inputChars: userContent.length
    };
  }
  if (detectSoftRefusal(res.text).refused) {
    return {
      ok: false,
      refused: true,
      category: "soft_refusal",
      error: buildFriendlyRefusalMessage("卡面识别"),
      inputChars: userContent.length
    };
  }
  const parsed = parseJsonRobust(res.text);
  if (!parsed.ok || !parsed.data || typeof parsed.data !== "object" || Array.isArray(parsed.data)) {
    return {
      ok: false,
      refused: false,
      category: "json_broken",
      error: "卡面识别返回内容无法解析为合法 JSON，请重试。",
      inputChars: userContent.length
    };
  }
  if (detectSoftRefusal("", parsed.data).refused) {
    return {
      ok: false,
      refused: true,
      category: "soft_refusal",
      error: buildFriendlyRefusalMessage("卡面识别"),
      inputChars: userContent.length
    };
  }

  const profile = normalizeCardProfile(parsed.data);
  const charKey = String(cardCtx.charName || cardCtx.card?.name || profile.title || "").trim().slice(0, 80);
  if (charKey) {
    const existing = getCardAutoDraft(charKey);
    saveCardAutoDraft(charKey, existing?.preset || null, {
      cardHash: String(cardCtx.cardHash || existing?.cardHash || ""),
      profile
    });
  }
  return { ok: true, profile, inputChars: userContent.length };
}

function buildFusionUserPrompt({ preset, selection = {}, note = "", cardProfile = null, lockedSlots = null } = {}) {
  const parts = [SKELETON_READONLY_SUMMARY];

  const slotLines = PROMPT_SLOT_IDS.map((id) => {
    const def = PROMPT_SLOTS[id];
    const cur = resolveSlotText(id, preset);
    return `- ${id}（${def.label}，上限 ${def.maxChars} 字）：${cur || "（当前为空）"}`;
  });
  parts.push(`【当前各槽位原文】\n${slotLines.join("\n")}`);

  const lockedMap = normalizeLockedSlotsInput(lockedSlots);
  const lockedIds = Object.keys(lockedMap);
  if (lockedIds.length) {
    const lockLines = lockedIds.map((id) => `- ${id}（${PROMPT_SLOTS[id].label}）：${lockedMap[id].reason}`);
    parts.push(`【联动包红线锁定槽位（严禁修改，切勿在 JSON 的 slots 中返回这些键）】\n${lockLines.join("\n")}`);
  }

  const cp = cardProfile ? normalizeCardProfile(cardProfile) : preset?.cardProfile ? normalizeCardProfile(preset.cardProfile) : null;
  if (cp && (cp.title || cp.genre || cp.era || cp.work || cp.intimacyTone)) {
    const cpLines = [];
    if (cp.title) cpLines.push(`卡名：${cp.title}`);
    if (cp.genre) cpLines.push(`题材：${cp.genre}${cp.genreNote ? `（${cp.genreNote}）` : ""}`);
    if (cp.era) cpLines.push(`时代：${cp.era}`);
    if (cp.isFanwork) cpLines.push(`同人作品：${cp.work || "未填"}，模式：${cp.canonMode || "未定"}`);
    if (cp.canonNames?.length) cpLines.push(`原作角色拦截名单：${cp.canonNames.join("、")}`);
    if (cp.intimacyTone) cpLines.push(`卡面私密基调：${cp.intimacyTone}`);
    parts.push(`【卡面档案（事实层）】\n${cpLines.join("\n")}`);
  }

  const prefLines = [];
  const genreId = String(selection.genre || "").trim();
  const customGenre = String(selection.customGenre || "").trim().slice(0, 80);
  const genreObj = WORKSHOP_GUIDES.genres.find((g) => g.id === genreId);
  if (genreId === "custom" && customGenre) {
    prefLines.push(`- 题材底色【自定义】：${customGenre}`);
  } else if (genreObj) {
    prefLines.push(`- 题材底色【${genreObj.label}】：${genreObj.guide}`);
  } else if (genreId) {
    prefLines.push(`- 题材底色【自定义】：${genreId}`);
  }

  const intensityId = String(selection.intensityId || "").trim();
  const customIntensity = String(selection.customIntensity || "").trim().slice(0, 120);
  const effectiveIntensityId = intensityId || (selection.l3Cap ? normalizeL3IntensityCap(selection.l3Cap) : "");
  const effectiveL3Cap = resolveHardL3Cap(effectiveIntensityId, selection.l3Cap);
  const intenObj = effectiveIntensityId ? WORKSHOP_GUIDES.intensities.find((x) => x.id === effectiveIntensityId) : null;
  if (effectiveIntensityId === "custom" && customIntensity) {
    const gateNote = effectiveL3Cap === "mild" ? "（同时开启日常防暴力硬闸，严禁凶杀/绑架/强暴力犯罪）" : "";
    prefLines.push(`- 事件烈度【自定义】：${customIntensity}${gateNote}`);
  } else if (intenObj) {
    const exKey = genreObj ? genreObj.id : "urban";
    const ex = intenObj.examplesByGenre?.[exKey] ? `；本题材示例：${intenObj.examplesByGenre[exKey]}` : "";
    prefLines.push(`- 事件烈度【${intenObj.label}】：${intenObj.guide}${ex}`);
  }

  const legacyFlavors = Array.isArray(selection.eventFlavors) ? selection.eventFlavors : [];
  const tiers = normalizeEventTiers(selection.eventTiers, legacyFlavors);
  const tierLines = [];
  for (const tierKey of ["l1", "l2", "l3"]) {
    const tierDef = WORKSHOP_GUIDES.eventTiers[tierKey];
    const node = tiers[tierKey];
    if (!tierDef || (!node.tags.length && !node.custom)) continue;
    const tagTexts = node.tags
      .map((tid) => tierDef.tags.find((t) => t.id === tid))
      .filter(Boolean)
      .map((t) => `${t.label}（${t.guide}）`);
    const parts = [...tagTexts];
    if (node.custom) parts.push(`玩家自由倾向/XP：${node.custom}`);
    tierLines.push(`  · ${tierDef.title}：${parts.join("；")}`);
  }
  if (tierLines.length) {
    prefLines.push(
      `- 各层级事件倾向与 XP（仅作「叙事引力、情绪诱因与演化方向」，严禁写死具体剧本桥段，严禁强制每轮生硬触发）：\n${tierLines.join("\n")}`
    );
  }

  const intimacyLevelId = String(selection.intimacyLevel || "").trim();
  const customIntimacy = String(selection.customIntimacy || "").trim().slice(0, 120);
  const intimacyObj = WORKSHOP_GUIDES.intimacyLevels.find((x) => x.id === intimacyLevelId);
  if (intimacyLevelId === "custom" && customIntimacy) {
    prefLines.push(`- 私密尺度【自定义】：${customIntimacy}`);
  } else if (intimacyObj) {
    prefLines.push(`- 私密尺度【${intimacyObj.label}】：${intimacyObj.guide}`);
  }

  const intimacyScopeId = String(selection.intimacyScope || "").trim();
  const customScope = String(selection.customScope || "").trim().slice(0, 120);
  const scopeObj = WORKSHOP_GUIDES.intimacyScopes.find((x) => x.id === intimacyScopeId);
  if (intimacyScopeId === "custom" && customScope) {
    prefLines.push(`- 私密作用范围【自定义】：${customScope}`);
  } else if (scopeObj) {
    prefLines.push(`- 私密作用范围【${scopeObj.label}】：${scopeObj.desc}`);
  }

  if (selection.canonMode === "parallel") {
    const names = normalizeCanonNames(selection.canonNames ?? cp?.canonNames);
    const work = String(selection.canonWork ?? cp?.work ?? "").trim();
    prefLines.push(
      `- 同人平行/OC 模式：仅借用${work ? `《${work}》` : "原作品"}世界观常识、地点与势力结构，严禁点名或引入原作角色${names.length ? `（拦截名单：${names.join("、")}）` : ""}。`
    );
  }

  const cleanNote = String(note || "").trim().slice(0, 240);
  if (cleanNote) {
    prefLines.push(`- 玩家一句话补充：${cleanNote}`);
  }

  parts.push(
    prefLines.length
      ? `【本次叠加的偏好与指导语】\n${prefLines.join("\n")}`
      : "【本次叠加的偏好与指导语】\n- （未选择额外偏好，请仅做轻度梳理）"
  );

  return parts.join("\n\n");
}

/**
 * Step 3: Fuse user preferences and guides into editable slots via 1 sub-API call (§10.1).
 * Never mutates the passed `preset` or its `history`; returns a cloned `nextPreset` only on success.
 */
export async function fuseWorkshopPreset(
  host,
  settings,
  { preset = null, selection = {}, note = "", cardProfile = null, lockedSlots = null, signal = null } = {}
) {
  const lockedMap = normalizeLockedSlotsInput(lockedSlots);
  const lockedIdSet = new Set(Object.keys(lockedMap));
  const origPreset = normalizeWorkshopPreset(preset || {});
  const origResolvedSlots = {};
  for (const id of PROMPT_SLOT_IDS) origResolvedSlots[id] = resolveSlotText(id, origPreset);
  const origOverridesSnapshot = structuredClone(origPreset.slots || {});

  const messages = [
    { role: "system", content: FUSE_WORKSHOP_SYSTEM_PROMPT },
    { role: "user", content: buildFusionUserPrompt({ preset: origPreset, selection, note, cardProfile, lockedSlots: lockedMap }) }
  ];

  const res = await callSubApi(host, settings, messages, {
    kind: "workshop-fuse",
    bypassBudget: true,
    signal
  });

  if (res?.aborted) {
    return { ok: false, aborted: true, error: "已取消 AI 融写，当前草稿与历史记录未受影响。" };
  }
  if (!res?.ok) {
    const failure = classifyWorkshopFailure({ res });
    const refused = failure?.type === "preset" && (failure.category === "content_block" || failure.category === "soft_refusal");
    return {
      ok: false,
      refused,
      category: failure?.category || "infra",
      error: refused
        ? buildFriendlyRefusalMessage("AI 融写")
        : `${String(res?.error || "AI 融写请求失败")}。当前草稿与历史记录未受影响。`
    };
  }
  if (detectSoftRefusal(res.text).refused) {
    return {
      ok: false,
      refused: true,
      category: "soft_refusal",
      error: buildFriendlyRefusalMessage("AI 融写")
    };
  }

  const parsedWrap = parseJsonRobust(res.text);
  if (!parsedWrap.ok || !parsedWrap.data || typeof parsedWrap.data !== "object" || Array.isArray(parsedWrap.data)) {
    return {
      ok: false,
      refused: false,
      category: "json_broken",
      error: "AI 融写返回内容无法解析为合法 JSON，当前草稿与历史记录未受影响，请重试或简化补充要求。"
    };
  }
  const parsed = parsedWrap.data;
  if (detectSoftRefusal("", parsed).refused) {
    return {
      ok: false,
      refused: true,
      category: "soft_refusal",
      error: buildFriendlyRefusalMessage("AI 融写")
    };
  }

  // Clone safely so caller's draft & history are never mutated unless caller accepts `result.preset`
  const nextPreset = normalizeWorkshopPreset(structuredClone(origPreset));
  const mergedKnobs = { ...nextPreset.knobs };
  if (selection.genre !== undefined && String(selection.genre).trim()) {
    mergedKnobs.genre = String(selection.genre).trim().slice(0, 32);
  }
  if (selection.customGenre !== undefined) {
    mergedKnobs.customGenre = String(selection.customGenre || "").trim().slice(0, 80);
  }
  if (selection.intensityId !== undefined && VALID_INTENSITY_IDS.has(String(selection.intensityId).trim())) {
    mergedKnobs.intensityId = String(selection.intensityId).trim();
    mergedKnobs.l3Cap = resolveHardL3Cap(mergedKnobs.intensityId, selection.l3Cap ?? mergedKnobs.l3Cap);
  } else if (selection.l3Cap !== undefined) {
    mergedKnobs.l3Cap = normalizeL3IntensityCap(selection.l3Cap);
    mergedKnobs.intensityId = mergedKnobs.l3Cap;
  }
  if (selection.customIntensity !== undefined) {
    mergedKnobs.customIntensity = String(selection.customIntensity || "").trim().slice(0, 120);
  }
  if (selection.canonMode !== undefined) {
    mergedKnobs.canonMode = selection.canonMode === "parallel" ? "parallel" : "off";
  }
  if (selection.canonWork !== undefined) {
    mergedKnobs.canonWork = String(selection.canonWork || "").trim().slice(0, 60);
  }
  if (selection.canonNames !== undefined) {
    mergedKnobs.canonNames = normalizeCanonNames(selection.canonNames);
  } else if (cardProfile?.canonNames?.length && !mergedKnobs.canonNames.length) {
    mergedKnobs.canonNames = normalizeCanonNames(cardProfile.canonNames);
  }
  if (selection.intimacyLevel !== undefined && VALID_INTIMACY_LEVELS.has(String(selection.intimacyLevel).trim())) {
    mergedKnobs.intimacyLevel = String(selection.intimacyLevel).trim();
  }
  if (selection.customIntimacy !== undefined) {
    mergedKnobs.customIntimacy = String(selection.customIntimacy || "").trim().slice(0, 120);
  }
  if (selection.intimacyScope !== undefined && VALID_INTIMACY_SCOPES.has(String(selection.intimacyScope).trim())) {
    mergedKnobs.intimacyScope = String(selection.intimacyScope).trim();
  }
  if (selection.customScope !== undefined) {
    mergedKnobs.customScope = String(selection.customScope || "").trim().slice(0, 120);
  }
  if (selection.eventTiers !== undefined || Array.isArray(selection.eventFlavors)) {
    mergedKnobs.eventTiers = normalizeEventTiers(selection.eventTiers, selection.eventFlavors || []);
  }
  nextPreset.knobs = normalizeKnobs(mergedKnobs);
  if (cardProfile) nextPreset.cardProfile = normalizeCardProfile(cardProfile);

  // Whitelist slot keys only; reject anything outside PROMPT_SLOT_IDS
  const rawSlotsObj = parsed.slots && typeof parsed.slots === "object" && !Array.isArray(parsed.slots) ? parsed.slots : {};
  const droppedKeys = [];
  for (const key of Object.keys(parsed)) {
    if (key !== "slots" && key !== "changes" && key !== "warnings") {
      droppedKeys.push(key);
    }
  }

  const lintCtx = { canonMode: nextPreset.knobs.canonMode, canonNames: nextPreset.knobs.canonNames };
  const lintWarnings = [];
  const updatedSlotIds = [];
  const nextSlots = { ...origOverridesSnapshot };

  for (const [key, val] of Object.entries(rawSlotsObj)) {
    if (!PROMPT_SLOTS[key]) {
      droppedKeys.push(`slots.${key}`);
      continue;
    }
    if (lockedIdSet.has(key)) {
      droppedKeys.push(`slots.${key} (联动包锁定)`);
      lintWarnings.push({
        slotId: key,
        code: "pack_locked",
        severity: "warn",
        message: `已跳过被联动包锁定的槽位「${PROMPT_SLOTS[key].label}」`
      });
      continue;
    }
    if (typeof val !== "string") continue;
    const lintRes = lintSlotText(key, val, lintCtx);
    if (lintRes.issues.length) lintWarnings.push(...lintRes.issues);
    const cleaned = lintRes.sanitizedText.trim();
    const def = PROMPT_SLOTS[key];
    if (!cleaned || (def.default && normalizePromptTextForCompare(cleaned) === normalizePromptTextForCompare(def.default))) {
      if (key in nextSlots) {
        delete nextSlots[key];
        updatedSlotIds.push(key);
      }
      continue;
    }
    if (normalizePromptTextForCompare(cleaned) !== normalizePromptTextForCompare(origResolvedSlots[key])) {
      updatedSlotIds.push(key);
    }
    nextSlots[key] = cleaned;
  }
  nextPreset.slots = nextSlots;

  // Record applied preference layers
  const now = Date.now();
  const nextLayers = [...(nextPreset.layers || [])];
  if (selection.genre) nextLayers.push({ kind: "genre", id: String(selection.genre).slice(0, 48), text: selection.genre === "custom" ? nextPreset.knobs.customGenre : "", at: now });
  if (nextPreset.knobs.intensityId) nextLayers.push({ kind: "intensity", id: nextPreset.knobs.intensityId, text: nextPreset.knobs.intensityId === "custom" ? nextPreset.knobs.customIntensity : "", at: now });
  for (const tk of ["l1", "l2", "l3"]) {
    const node = nextPreset.knobs.eventTiers?.[tk];
    if (!node) continue;
    for (const tid of node.tags || []) nextLayers.push({ kind: `tier_${tk}`, id: tid, at: now });
    if (node.custom) nextLayers.push({ kind: `xp_${tk}`, text: node.custom, at: now });
  }
  if (selection.intimacyLevel) nextLayers.push({ kind: "intimacy", id: String(selection.intimacyLevel).slice(0, 48), text: selection.intimacyLevel === "custom" ? nextPreset.knobs.customIntimacy : "", at: now });
  const cleanNote = String(note || "").trim().slice(0, 120);
  if (cleanNote) nextLayers.push({ kind: "note", text: cleanNote, at: now });
  nextPreset.layers = normalizeLayers(nextLayers);

  const changes = normalizeChangeSummary(parsed.changes);
  const warnings = Array.isArray(parsed.warnings)
    ? parsed.warnings.map((w) => String(w || "").trim().slice(0, 160)).filter(Boolean).slice(0, 10)
    : [];

  // Build history note
  const noteBits = [];
  if (nextPreset.knobs.genre === "custom" && nextPreset.knobs.customGenre) noteBits.push(nextPreset.knobs.customGenre.slice(0, 12));
  else {
    const gObj = WORKSHOP_GUIDES.genres.find((g) => g.id === nextPreset.knobs.genre);
    if (gObj) noteBits.push(gObj.label);
  }
  if (nextPreset.knobs.intensityId === "custom" && nextPreset.knobs.customIntensity) noteBits.push("自定义烈度");
  else {
    const iObj = WORKSHOP_GUIDES.intensities.find((x) => x.id === nextPreset.knobs.intensityId);
    if (iObj) noteBits.push(iObj.label);
  }
  if (nextPreset.knobs.intimacyLevel === "custom" && nextPreset.knobs.customIntimacy) noteBits.push("自定义尺度");
  else {
    const intObj = WORKSHOP_GUIDES.intimacyLevels.find((x) => x.id === nextPreset.knobs.intimacyLevel);
    if (intObj) noteBits.push(intObj.label);
  }
  if (cleanNote) noteBits.push(cleanNote.slice(0, 20));
  const revNote = noteBits.length ? `叠加：${noteBits.join(" / ")}` : "AI 融写更新";

  const nextHistory = [...(nextPreset.history || [])];
  if (nextHistory.length === 0 && Object.keys(origOverridesSnapshot).length > 0) {
    nextHistory.push({
      rev: 1,
      at: now - 1,
      source: "manual",
      note: "融写前草稿",
      slots: structuredClone(origOverridesSnapshot),
      changes: []
    });
  }
  const lastRev = nextHistory.length ? nextHistory[nextHistory.length - 1].rev : 0;
  nextHistory.push({
    rev: lastRev + 1,
    at: now,
    source: "ai",
    note: revNote.slice(0, 80),
    slots: structuredClone(nextSlots),
    changes: changes.length ? changes : buildFallbackChangeSummary(nextPreset, origResolvedSlots)
  });
  nextPreset.history = normalizeHistory(nextHistory);
  nextPreset.updatedAt = now;

  const diffVsPrev = comparePresetSlots(nextPreset, { mode: "prev", prevSlots: origResolvedSlots });
  const diffVsDefault = comparePresetSlots(nextPreset, { mode: "default" });

  return {
    ok: true,
    preset: nextPreset,
    updatedSlotIds,
    lockedSlotIds: Array.from(lockedIdSet),
    droppedKeys,
    changes: changes.length ? changes : buildFallbackChangeSummary(nextPreset, origResolvedSlots),
    warnings,
    lintWarnings,
    diffVsPrev,
    diffVsDefault
  };
}

/**
 * Parse a prompt template into ordered skeleton/slot segments for transparent full-prompt rendering.
 * Joining all segment `.text` values matches `renderPromptTemplate()` output verbatim.
 */
export function renderPromptTemplateSegments(template, preset = null, { linePrefix = "- ", lockedSlots = null } = {}) {
  const lockedMap = normalizeLockedSlotsInput(lockedSlots);
  const src = String(template ?? "");
  const re = /\{\{slot:([a-z_]+)(?:\|([a-z_]+))?\}\}/g;
  const segments = [];
  let lastIndex = 0;
  let m;
  while ((m = re.exec(src)) !== null) {
    if (m.index > lastIndex) {
      segments.push({ kind: "skeleton", text: src.slice(lastIndex, m.index) });
    }
    const id = m[1];
    const mode = m[2] || "";
    const def = PROMPT_SLOTS[id];
    if (def) {
      const overridden = hasSlotOverride(id, preset);
      let text = "";
      if (mode === "line" || mode === "override_line") {
        if (overridden) {
          const inner = resolveSlotText(id, preset).replace(/\s*\n\s*/g, " ");
          text = inner ? `\n${linePrefix}[${def.label}] ${inner}` : "";
        }
      } else if (mode === "arbiter_inline") {
        if (!overridden) {
          text = ARBITER_DAILY_RHYTHM_DEFAULT;
        } else {
          const inner = resolveSlotText(id, preset).replace(/\s*\n\s*/g, " ").trim();
          text = inner ? `${inner}${/[。！？；;]$/.test(inner) ? "" : "；"}` : ARBITER_DAILY_RHYTHM_DEFAULT;
        }
      } else {
        text = resolveSlotText(id, preset);
      }
      if (text) {
        const lockInfo = lockedMap[id] || null;
        segments.push({
          kind: "slot",
          slotId: id,
          label: def.label,
          overridden,
          locked: Boolean(lockInfo),
          lockReason: lockInfo ? lockInfo.reason : "",
          text
        });
      }
    }
    lastIndex = re.lastIndex;
  }
  if (lastIndex < src.length) {
    segments.push({ kind: "skeleton", text: src.slice(lastIndex) });
  }
  return segments;
}

/**
 * Static 0-Token "我想要…" quick guide cards (§11).
 * Clicking "带我去" only navigates and pre-selects staged preferences; NEVER activates a preset.
 */
export const WORKSHOP_WANT_GUIDES = [
  {
    id: "theme_and_tiers",
    title: "叠加题材与事件偏好",
    summary: "在步骤 2 选定题材底色后，按 L1/L2/L3 填入想要的事件引力方向，再点「AI 融写」让引擎自然融合，不写死具体桥段。",
    btnLabel: "带我去",
    action: { type: "goto_step", step: 2 }
  },
  {
    id: "control_intensity",
    title: "控制事件烈度，防止画风跑偏",
    summary: "日常或偏写实剧本建议将事件烈度设为「平淡日常」，系统会自动收紧 L3 大事件上限并拦截极端暴力犯罪。",
    btnLabel: "带我去",
    action: {
      type: "preset_pref",
      step: 2,
      selection: { intensityId: "mild", l3Cap: "mild" }
    }
  },
  {
    id: "fanwork_oc",
    title: "同人 / 平行宇宙卡防串戏",
    summary: "先点「识别当前角色卡」核对原作角色名单，在步骤 2 开启同人防串戏，即可只借世界观常识而不刷出未登场的原作人物。",
    btnLabel: "带我去",
    action: {
      type: "goto_identify",
      step: 1,
      selection: { genre: "fanwork", canonMode: "parallel" }
    }
  },
  {
    id: "intimacy_pace",
    title: "调整感情节奏与亲密尺度",
    summary: "在步骤 2「心理与私密尺度」中按需切换（从清水慢热到高张力亲密），建议配合「只对有铺垫的角色」防 OOC；本插件不提供破限。",
    btnLabel: "带我去",
    action: {
      type: "preset_pref",
      step: 2,
      selection: { intimacyScope: "foreshadowed" }
    }
  },
  {
    id: "tighten_bounds",
    title: "收紧角色边界（太黏 / 越界）",
    summary: "将作用范围切为「仅核心角色」或「只对有铺垫的角色」，也可在「人物」页单独调整该角色的倾向与限制。",
    btnLabel: "带我去",
    action: {
      type: "preset_pref",
      step: 2,
      selection: { intimacyScope: "foreshadowed" }
    }
  },
  {
    id: "backstage_rhythm",
    title: "调节幕后存在感（太安静 / 太吵）",
    summary: "可在步骤 4 微调「日常节奏」槽位，或前往「设置」调整世界事件与群像推演的触发频率。",
    btnLabel: "带我去",
    action: { type: "edit_slot", step: 4, slotId: "daily_rhythm" }
  },
  {
    id: "import_share",
    title: "导入或分享微调方案",
    summary: "在顶部「我的版本」点「导入」即可粘贴分享码或导入 .json 预设；调好后点导出可生成分享码发给他人。",
    btnLabel: "带我去",
    action: { type: "open_import" }
  },
  {
    id: "undo_history",
    title: "改乱了想撤回或恢复默认",
    summary: "打开「修订历史」可一键回退到上一版草稿，或直接点击顶栏 ✕ 立即退回插件出厂默认模式。",
    btnLabel: "带我去",
    action: { type: "open_history" }
  }
];

/**
 * Pure helper: restore a preset draft's slots to the given history revision number,
 * appending a new manual revision entry without mutating the input preset.
 */
export function restorePresetRevision(preset, revNumber) {
  const orig = normalizeWorkshopPreset(preset || {});
  const hist = Array.isArray(orig.history) ? orig.history : [];
  const targetRev = Number(revNumber);
  const hit = hist.find((h) => Number(h.rev) === targetRev);
  if (!hit) return null;
  const restoredSlots = {};
  for (const [k, v] of Object.entries(hit.slots || {})) {
    if (PROMPT_SLOTS[k] && typeof v === "string" && v.trim()) {
      restoredSlots[k] = v.trim().slice(0, PROMPT_SLOTS[k].maxChars);
    }
  }
  const next = normalizeWorkshopPreset(structuredClone(orig));
  next.slots = restoredSlots;
  const now = Date.now();
  const lastRev = hist.length ? hist[hist.length - 1].rev : 0;
  next.history = normalizeHistory([
    ...hist,
    {
      rev: lastRev + 1,
      at: now,
      source: "manual",
      note: `回退至第 ${targetRev} 版`,
      slots: structuredClone(restoredSlots),
      changes: []
    }
  ]);
  next.updatedAt = now;
  return next;
}

/**
 * Pure helper: revert a single slot back to its previous revision value (or factory default).
 * Returns a cloned preset without mutating the input preset.
 */
export function revertSingleSlotToPrev(preset, slotId, prevSlots = null) {
  const def = PROMPT_SLOTS[slotId];
  if (!def) return normalizeWorkshopPreset(preset || {});
  const orig = normalizeWorkshopPreset(preset || {});
  const resolvedPrev = prevSlots && typeof prevSlots === "object" ? prevSlots : getPreviousRevisionSlots(orig);
  const prevVal = typeof resolvedPrev[slotId] === "string" ? resolvedPrev[slotId].trim() : "";
  const next = normalizeWorkshopPreset(structuredClone(orig));
  const nextSlots = { ...(next.slots || {}) };
  if (!prevVal || (def.default && normalizePromptTextForCompare(prevVal) === normalizePromptTextForCompare(def.default))) {
    delete nextSlots[slotId];
  } else {
    nextSlots[slotId] = prevVal.slice(0, def.maxChars);
  }
  next.slots = nextSlots;
  next.updatedAt = Date.now();
  return next;
}
