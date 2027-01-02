import { GENERIC_TITLES } from "./constants.js";

export function fastHash(input) {
  const str = String(input || "");
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function estimateTokens(input) {
  const str = typeof input === "string" ? input : JSON.stringify(input || "");
  if (!str) return 0;
  let cjk = 0;
  for (let i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) > 255) cjk++;
  }
  const ascii = str.length - cjk;
  return Math.ceil(cjk * 0.72 + ascii * 0.3);
}

/**
 * Normalize entity name/alias for strict bidirectional equality matching:
 * lowercase, strip whitespace and CJK/ASCII punctuation. Never splits surnames/titles/single chars.
 */
export function normalizeEntityNameKey(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/[\s·•・．.。，,、；;：:！!？?'"“”‘’()（）\[\]【】《》<>—\-_~/\\]+/g, "");
}

function stripRelationalGenderPhrases(anchor) {
  return String(anchor || "")
    // Strip phrases like "某人的妻子/丈夫/父亲/母亲/儿子/女儿/哥哥/妹妹" where the noun describes a relative
    .replace(/(?:某人|主角|他|她|其|[\u4e00-\u9fa5]{1,6})的(?:丈夫|老公|妻子|老婆|太太|未婚夫|未婚妻|父亲|爸爸|母亲|妈妈|儿子|女儿|哥哥|弟弟|姐姐|妹妹|女友|男友|恋人|伴侣|师父|徒弟)/g, "")
    .replace(/(?:育有|生有|带着|有个|有一)(?:一?个?)?(?:儿子|女儿|男孩|女孩|妹妹|弟弟|哥哥|姐姐)/g, "");
}

/**
 * Reject merging two NPC entries if their core identity anchors clearly conflict on gender or species.
 */
export function hasIdentityGenderConflict(anchorA, anchorB) {
  const cleanA = stripRelationalGenderPhrases(anchorA);
  const cleanB = stripRelationalGenderPhrases(anchorB);
  if (!cleanA || !cleanB) return false;
  const detectGender = (s) => {
    const isFemale = /(女性|女演员|女生|少女|女孩|女子|少妇|女人|女仆|女警|女医|女教师|女巫|女神|大小姐|千金|夫人|主妇|皇后|公主|王妃|修女|御姐|萝莉|母女|姐妹|娇妻|她)/.test(s);
    const isMale = /(男性|男演员|男生|少年|男孩|男子|男人|大叔|老翁|少爷|公子|国王|王子|神父|兄长|父子|兄弟|他)/.test(s);
    if (isFemale && !isMale) return "female";
    if (isMale && !isFemale) return "male";
    return "";
  };
  const gA = detectGender(cleanA);
  const gB = detectGender(cleanB);
  if (gA && gB && gA !== gB) return true;
  const isAnimalOnly = (s) => /(不会说话的|普通|野生)?(老虎|猛虎|狼|犬|猫|马|鹰|熊|兽|宠物)(?!耳|娘|人|族|系)/.test(s) && !/(人类|少女|少年|男子|女子)/.test(s);
  if (isAnimalOnly(cleanA) !== isAnimalOnly(cleanB) && (/(人类|少女|少年|男子|女子)/.test(cleanA) || /(人类|少女|少年|男子|女子)/.test(cleanB))) {
    return true;
  }
  return false;
}

/**
 * Collect strict full-name / full-alias normalized keys (length >= 2, excludes generic titles).
 * Never splits surnames, titles, or single characters.
 */
export function buildEntityMatchKeys(rawName, aliases = []) {
  const rawList = [rawName, ...normalizeAliases(aliases, "")];
  const keys = new Set();
  for (const item of rawList) {
    const clean = String(item || "").trim();
    if (!clean || GENERIC_TITLES.has(clean)) continue;
    const norm = normalizeEntityNameKey(clean);
    if (!norm || norm.length < 2) continue;
    keys.add(norm);
  }
  return keys;
}

/**
 * Bidirectional full-name / full-alias collision matcher with identity/gender conflict guard.
 * Solves "工藤有希子" <-> "Kudo Yukiko" deduplication without merging same-surname relatives.
 */
export function findExistingNpcByNameOrAlias(npcs, rawName, incomingAliases = [], incomingAnchor = "") {
  if (!npcs || typeof npcs !== "object") return null;
  const target = String(rawName || "").trim();
  if (!target && (!incomingAliases || (Array.isArray(incomingAliases) && !incomingAliases.length))) {
    return null;
  }
  if (target && npcs[target]) {
    if (!hasIdentityGenderConflict(npcs[target]?.["身份锚点"], incomingAnchor)) {
      return target;
    }
    return null;
  }
  const incomingKeys = buildEntityMatchKeys(target, incomingAliases);
  if (!incomingKeys.size) return null;

  for (const [formal, card] of Object.entries(npcs)) {
    if (!card || typeof card !== "object") continue;
    const existingKeys = buildEntityMatchKeys(formal, card.aliases || []);
    let collided = false;
    for (const ik of incomingKeys) {
      if (existingKeys.has(ik)) {
        collided = true;
        break;
      }
    }
    if (!collided) continue;
    if (hasIdentityGenderConflict(card["身份锚点"], incomingAnchor)) continue;
    return formal;
  }
  return null;
}

/**
 * Normalize aliases: trim, deduplicate, remove formal name, single-char strings, and generic titles.
 */
export function normalizeAliases(aliases, formalName = "") {
  const formal = String(formalName || "").trim();
  const raw = Array.isArray(aliases)
    ? aliases.flatMap((s) => (typeof s === "string" ? s.split(/[、,，;；/|\n]+/) : [s]))
    : String(aliases || "")
        .split(/[、,，;；/|\n]+/)
        .map((s) => s.trim());
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const clean = String(item || "").trim();
    if (!clean || clean.length < 2) continue;
    if (clean === formal) continue;
    if (GENERIC_TITLES.has(clean)) continue;
    if (seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

/**
 * Check if an NPC (formal name or any alias) appears in text without swallowing unrelated longer words.
 */
export function textMentionsNpc(text, formalName, aliases = []) {
  const hay = String(text || "");
  if (!hay) return false;
  const formal = String(formalName || "").trim();
  if (formal) {
    if (formal.length >= 2 && hay.includes(formal)) return true;
    if (formal.length === 1) {
      if (/[\u4e00-\u9fff]/.test(formal) && hay.includes(formal)) return true;
      if (/^[A-Za-z0-9]$/.test(formal) && new RegExp(`\\b${formal}\\b`).test(hay)) return true;
    }
  }
  const norm = normalizeAliases(aliases, formal);
  for (const al of norm) {
    if (hay.includes(al)) return true;
  }
  return false;
}

export function detectInSceneNpcs(text, npcsMap = {}) {
  const inScene = [];
  for (const [name, card] of Object.entries(npcsMap || {})) {
    if (!card || card.tracked === false) continue;
    if (textMentionsNpc(text, name, card.aliases)) {
      inScene.push(name);
    }
  }
  return inScene;
}

const COT_TAG_GROUP =
  "think_nya|think|thinking|thought|thoughts|thought_process|cot|cot_block|chain_of_thought|reasoning|analysis|reflection|scratchpad|scratch|draft|drafting|pre_thought|inner_thought|inner_monologue|monologue|planning|plan|director_think|director_note|思考|思考过程|思维链|推理|推理过程|构思|构思草稿|草稿|起草|剧情规划|导演思考|npc_life_parallel|npc_life_stage";
const COT_CLOSED_RE = new RegExp(`<\\s*(${COT_TAG_GROUP})(?=[\\s>/])[^>]*>[\\s\\S]*?<\\s*\\/\\s*\\1\\s*>`, "gi");
const COT_ORPHAN_CLOSE_RE = new RegExp(`^([\\s\\S]*?)<\\s*\\/\\s*(?:${COT_TAG_GROUP})\\s*>`, "i");
const COT_COMMENT_RE = /<!--\s*(?:cot|think|thinking|thought|reasoning|思考|思考过程|思维链|推理)[\s\S]*?-->/gi;

const GM_MISE_RE = /<\s*mise-en-scene(?=[\s>/])[^>]*>([\s\S]*?)<\s*\/\s*mise-en-scene\s*>/gi;
const GM_VAR_RE = /<\s*GM变量(?=[\s>/])[^>]*>[\s\S]*?<\s*\/\s*GM变量\s*>/gi;
const GM_LEGACY_MEMO_RE = /<\s*GM_memo(?=[\s>/])[^>]*>[\s\S]*?<\s*\/\s*GM_memo\s*>/gi;
const GM_DISPATCH_RE = /<\s*gm_dispatch(?=[\s>/])[^>]*>[\s\S]*?<\s*\/\s*gm_dispatch\s*>/gi;

function isEmptyGmMetaValue(val) {
  const s = String(val || "").trim();
  return !s || /^[—\-–－]+$/.test(s) || /^(无|暂无|none)$/i.test(s);
}

/**
 * Extract lightweight scene/calendar metadata and non-canon / dream flags from a reply
 * BEFORE stripping GM's <mise-en-scene> and <GM变量> blocks.
 */
export function extractGmMetaFromReply(rawText = "") {
  const raw = String(rawText || "");
  let nowLine = "";
  let calLine = "";
  if (raw) {
    GM_MISE_RE.lastIndex = 0;
    let m;
    let lastMise = "";
    while ((m = GM_MISE_RE.exec(raw)) !== null) {
      lastMise = String(m[1] || "");
    }
    if (lastMise) {
      const nowMatch = lastMise.match(/^\s*NOW\s*[｜|：:]\s*(.+)$/m);
      if (nowMatch && !isEmptyGmMetaValue(nowMatch[1])) {
        nowLine = String(nowMatch[1]).trim().slice(0, 140);
      }
      const calMatch = lastMise.match(/^\s*CAL\s*[｜|：:]\s*(.+)$/m);
      if (calMatch && !isEmptyGmMetaValue(calMatch[1])) {
        calLine = String(calMatch[1]).trim().slice(0, 160);
      }
    }
  }

  const storyBody = cleanReplyText(raw, 0);
  let isNonCanonSideFloor = false;
  let nonCanonTag = "";
  if (/【\s*IF(?:\s*完)?\s*】/i.test(storyBody)) {
    isNonCanonSideFloor = true;
    nonCanonTag = "IF平行线";
  } else if (/^\s*【\s*小剧场\s*】/.test(storyBody.slice(0, 120))) {
    isNonCanonSideFloor = true;
    nonCanonTag = "小剧场";
  } else if (/【\s*画外\s*】/.test(storyBody)) {
    isNonCanonSideFloor = true;
    nonCanonTag = "画外番外";
  }

  const isDreamFloor =
    !isNonCanonSideFloor &&
    (/【\s*(?:梦境|夜梦|入梦|梦中|幻境)[^】]{0,12}】/.test(storyBody) ||
      /(?:梦境|夜梦|梦中|幻梦|虚幻梦境)/.test(nowLine));

  return { nowLine, calLine, isNonCanonSideFloor, nonCanonTag, isDreamFloor };
}

/**
 * Strip reasoning/CoT tags (including common SillyTavern preset thinking blocks & prefill-orphan closings),
 * our own parallel/stage blocks, and GM Engine <mise-en-scene> / <GM变量> / <GM_memo> / <gm_dispatch> blocks;
 * PRESERVE full story prose AND <status> / <状态栏> / <time_loc> / <details> by default!
 * Only truncates if cap > 0 (opt-in by user).
 */
export function cleanReplyText(text, replyCharCap = 0) {
  let out = String(text || "");
  for (let i = 0; i < 2; i++) {
    out = out.replace(COT_CLOSED_RE, "");
  }
  out = out.replace(COT_COMMENT_RE, "");
  const orphanMatch = out.match(COT_ORPHAN_CLOSE_RE);
  if (orphanMatch) {
    const rest = out.slice(orphanMatch[0].length).trim();
    if (rest.length >= 20) {
      out = rest;
    }
  }
  out = out
    .replace(GM_MISE_RE, "")
    .replace(GM_VAR_RE, "")
    .replace(GM_LEGACY_MEMO_RE, "")
    .replace(GM_DISPATCH_RE, "");
  out = out.replace(/\n{3,}/g, "\n\n").trim();

  const limitNum = Number(replyCharCap);
  if (!Number.isFinite(limitNum) || limitNum <= 0) return out;
  const limit = Math.max(800, Math.round(limitNum));
  if (out.length <= limit) return out;
  const head = Math.floor(limit * 0.35);
  const tail = Math.floor(limit * 0.65);
  return `${out.slice(0, head).trimEnd()}\n…[中间段落已省略]…\n${out.slice(out.length - tail).trimStart()}`;
}

/**
 * Strip raw or truncated EJS template tags (<% ... %>) so TavernHelper/ST-Prompt-Template
 * never tries to compile broken script fragments inside worldbook, relay prompts, or injections.
 */
export function stripEjsTemplates(text) {
  const s = String(text || "");
  if (!s || (!s.includes("<%") && !s.includes("%>"))) return s;
  return s
    .replace(/<%[\s\S]*?%>/g, "")
    .replace(/<%/g, "< %")
    .replace(/%>/g, "% >")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const IMAGE_PLUGIN_TAG_GROUP =
  "pic|picture|image|img|image_prompt|img_prompt|imagegen|image_gen|img_gen|draw|drawing|paint|painting|illust|illustration|cg|sd|sd_prompt|comfy|comfyui|novelai|nai|photo|media_img|zhihuiji|生图|配图|插图|画图|图像|图片";
const IMAGE_PLUGIN_PAIRED_RE = new RegExp(
  `<\\s*(${IMAGE_PLUGIN_TAG_GROUP})(?=[\\s>/])[^>]*>[\\s\\S]*?<\\s*\\/\\s*\\1\\s*>`,
  "gi"
);
const IMAGE_PLUGIN_VOID_RE = /<\s*(?:img|source|picture|pic|image)(?=[\s>/])[^>]*\/?>/gi;
const IMAGE_PLUGIN_ORPHAN_CLOSE_RE = /<\s*\/\s*(?:img|source|picture|pic|image)\s*>/gi;
const STYLE_SCRIPT_PAIRED_RE = /<\s*(style|script)(?=[\s>/])[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
const MD_CLICKABLE_IMAGE_RE =
  /\[\s*!\[[^\]]*\]\((?:[^()\s]|\([^()]*\))*(?:\s+(?:"[^"]*"|'[^']*'))?\)\s*\]\([^)]*\)/g;
const MD_INLINE_IMAGE_RE =
  /!\[[^\]]*\]\((?:[^()\s]|\([^()]*\))*(?:\s+(?:"[^"]*"|'[^']*'))?\)/g;
const MD_REF_IMAGE_RE = /!\[[^\]]*\]\[[^\]]*\]/g;
const BBCODE_IMAGE_BLOCK_RE =
  /\[\s*(img|image|pic|draw|paint|cg|sd|illust)(?:\s*=[^\]]*|\s+[^\]]*)?\][\s\S]*?\[\s*\/\s*\1\s*\]/gi;
const BRACKET_IMAGE_DIRECTIVE_RE =
  /\[\s*(?:img|image|pic|draw|paint|cg|sd|illust|image_prompt|img_prompt|生图|配图|插图)\s*[:：=][^\]]*\]/gi;
const CURLY_IMAGE_DIRECTIVE_RE =
  /\{\{\s*(?:img|image|pic|draw|paint|cg|sd|illust|image_prompt|生图|配图)\s*::[\s\S]*?\}\}/gi;
const GENERIC_HTML_TAG_SHELL_RE =
  /<\/?[a-zA-Z\u4e00-\u9fff][a-zA-Z0-9_\-:\u4e00-\u9fff]*(?:\s+[^<>]*)?\/?>/g;

/**
 * Strip ONLY image / image-gen plugin tags, HTML comments, and inline style/script blocks.
 * Never strips inner prose of generic HTML/XML container tags (<details>, <content>, <div>, <p>, <section>, etc.).
 */
export function stripImageAndPluginMediaTags(rawText, extraCleanPatterns = []) {
  let out = String(rawText || "");
  if (!out) return "";
  if (Array.isArray(extraCleanPatterns) && extraCleanPatterns.length) {
    for (const pat of extraCleanPatterns) {
      if (!(pat instanceof RegExp)) continue;
      const flags = pat.flags.includes("g") ? pat.flags : `${pat.flags}g`;
      const re = new RegExp(pat.source, flags);
      out = out.replace(re, " ");
    }
  }
  out = out.replace(HTML_COMMENT_RE, " ").replace(STYLE_SCRIPT_PAIRED_RE, " ");
  for (let i = 0; i < 2; i++) {
    out = out.replace(IMAGE_PLUGIN_PAIRED_RE, " ");
  }
  out = out
    .replace(IMAGE_PLUGIN_VOID_RE, " ")
    .replace(IMAGE_PLUGIN_ORPHAN_CLOSE_RE, " ")
    .replace(MD_CLICKABLE_IMAGE_RE, " ")
    .replace(MD_INLINE_IMAGE_RE, " ")
    .replace(MD_REF_IMAGE_RE, " ")
    .replace(BBCODE_IMAGE_BLOCK_RE, " ")
    .replace(BRACKET_IMAGE_DIRECTIVE_RE, " ")
    .replace(CURLY_IMAGE_DIRECTIVE_RE, " ");
  return out;
}

/**
 * Extract normalized pure prose for the (floor, swipeId, cleanedProseHash) idempotency lock.
 * Strips CoT/GM tags, EJS, optional card-pack system tags, image/image-gen plugin blocks, and HTML tag shells ONLY —
 * preserving all inner prose text inside <details>, <content>, <div>, <p>, etc.
 */
export function extractProseForIdempotencyHash(rawText, opts = {}) {
  const cleaned = cleanReplyText(rawText, 0);
  if (!cleaned) return "";
  let out = stripEjsTemplates(cleaned);
  out = stripImageAndPluginMediaTags(out, opts?.extraCleanPatterns || []);
  out = out.replace(GENERIC_HTML_TAG_SHELL_RE, " ");
  return out.replace(/\s+/g, " ").trim();
}

/**
 * Compute deterministic idempotency hash of pure story prose, invariant under third-party image injections
 * and optional active card-pack tags, while remaining sensitive to genuine prose edits or Continue expansions.
 */
export function computeProseIdempotencyHash(rawText, opts = {}) {
  const prose = extractProseForIdempotencyHash(rawText, opts);
  if (!prose || prose === "...") return "";
  return fastHash(prose);
}

/**
 * Strip status bars, MVU/variable blocks, custom system tags, details, code blocks, and HTML comments
 * for local in-scene & location detection so off-stage cards listed inside UI panels never cause false-positive presence.
 */
export function extractNarrativeForPresence(text) {
  let out = stripImageAndPluginMediaTags(stripEjsTemplates(cleanReplyText(text, 0)));
  if (!out) return "";
  out = out
    .replace(/```[\s\S]*?```/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  for (let i = 0; i < 2; i++) {
    out = out
      .replace(
        /<\s*(status|statusblock|状态栏|time_loc|details|summary|hud|panel|updatevariable|variables|variable|stat|stats|info|memory|memories|world_state|worldstate|npc_status|character_status|char_status|calendar|table|script|style|iframe|div)(?=[\s>/])[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
        ""
      )
      .replace(
        /<\s*([^>\s/]{1,24}(?:系统|状态|变量|面板|日志|数据|属性|关系|好感|档案|备忘|记录|总结|栏))(?=[\s>/])[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
        ""
      );
  }
  out = out
    .replace(/^\s*_\.(?:set|assign|add|remove|delete|insert)\s*\([^)]*\);?\s*$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return out;
}

export function detectExplicitOoc(text) {
  const s = String(text || "");
  if (!s.trim()) return false;
  return /(\(\s*ooc\b|（\s*ooc\b|\[\s*ooc\b|【\s*ooc\b|(?:^|\n)\s*ooc\s*[:：])/i.test(s);
}

const LOC_SUFFIX_RE =
  /(?:大门口|正门口|后门口|门口|门外|门前|里面|内部|旁边|附近|周边|大厅|大堂|广场|一楼|二楼|三楼|楼上|楼下|室内|室外|屋外|屋内|外头|里头|里|外|内|处)$/u;

/**
 * Strip trailing spatial qualifiers so e.g. "图书馆门口" can still match "图书馆".
 */
export function normalizeLocationCore(loc) {
  let s = String(loc || "").trim();
  if (s.length < 3) return s;
  for (let i = 0; i < 2; i++) {
    const stripped = s.replace(LOC_SUFFIX_RE, "").trim();
    if (stripped.length >= 2 && stripped !== s) s = stripped;
    else break;
  }
  return s;
}

const OWNERLESS_LOCATIONS = new Set([
  "房间", "屋内", "室内", "室外", "屋外", "路上", "路边", "走廊", "楼道",
  "门口", "附近", "这里", "那里", "原处", "某处", "床上", "浴室", "洗手间",
  "厕所", "外面", "里面", "街上", "街道"
]);

const GENERIC_ANCHOR_STOP = new Set([
  ...OWNERLESS_LOCATIONS,
  "外", "内", "里", "上", "下", "中", "东", "西", "南", "北",
  "东侧", "西侧", "南侧", "北侧", "东边", "西边", "南边", "北边",
  "附近", "旁边", "周边", "一带", "一角", "角落", "深处", "外围",
  "边缘", "里面", "外面", "主角", "自己", "自家", "这里", "那里"
]);

const LANDMARK_SCAN_RE =
  /(荒山|破庙|茶楼|茶馆|酒馆|酒楼|客栈|药铺|医馆|诊所|医院|集市|市集|夜市|商业街|步行街|街道|广场|公园|商场|超市|咖啡馆|咖啡厅|书店|图书馆|学校|校园|教学楼|食堂|操场|宿舍楼|后山|山门|大殿|竹林|湖畔|河边|码头|车站|机场|教会|商行|酒吧|书院|府邸|庄园|古镇|城外|城北|城南|城东|城西|城区|郊外|山脚|山谷|林间|暗巷|巷口)/gu;

/**
 * Extract meaningful area / landmark anchors from a descriptive location string.
 */
export function extractLocationAnchors(loc) {
  const core = normalizeLocationCore(loc);
  if (!core || core.length < 2 || OWNERLESS_LOCATIONS.has(core)) return [];
  const out = [];
  const push = (token) => {
    const t = String(token || "").trim();
    if (t.length >= 2 && !GENERIC_ANCHOR_STOP.has(t) && !out.includes(t)) {
      out.push(t);
    }
  };
  for (const seg of core.split(/(?:北侧|南侧|东侧|西侧|北边|南边|东边|西边|附近|旁边|周边|一带|之|的|外|内|、|\/|·|—|-|\s+)/u)) {
    push(seg);
  }
  const matches = core.match(LANDMARK_SCAN_RE) || [];
  for (const m of matches) push(m);
  return out;
}

const HOME_LOC_RE = /(家里|家中|客厅|厨房|玄关|卧室|公寓|宿舍|家门口|住宅|屋里)/;
const HOMECOMING_ACTION_RE = /(回家|到家|回到家|推开家门|进家门|回公寓|回宿舍|回到公寓|回到宿舍|回到客厅|回到卧室|回卧室|进客厅)/;
const COHABIT_ANCHOR_RE = /(同居|共住|妻子|太太|老婆|丈夫|老公|未婚妻|室友|合租|女仆|管家|妹妹|姐姐|弟弟|哥哥|家人|住在一起|同住)/;

/**
 * Match NPC location against end-of-reply playerLocation + recent narrative tail + player's latest input using ownership clarity:
 * 1) Ownerless generic words never match;
 * 2) Residence words distinguish shared/player home vs other-person home;
 * 3) Named landmarks match exact core or extracted fuzzy area/landmark anchors.
 */
export function matchNpcLocationCollision(
  npcName,
  card,
  recentNarrative = "",
  latestUserText = "",
  playerName = "",
  playerLocation = ""
) {
  const loc = String(card?.["位置"] || "").trim();
  if (!loc || loc.length < 2) return { matched: false, kind: null, location: "" };
  const core = normalizeLocationCore(loc);
  if (OWNERLESS_LOCATIONS.has(loc) || OWNERLESS_LOCATIONS.has(core)) {
    return { matched: false, kind: null, location: "" };
  }

  const cleanPlayerLoc = String(playerLocation || "").trim();
  const narrTail = extractNarrativeForPresence(recentNarrative).slice(-450);
  const focusText = [cleanPlayerLoc, narrTail, String(latestUserText || "").trim()].filter(Boolean).join("\n");
  if (!focusText) return { matched: false, kind: null, location: "" };

  if (HOME_LOC_RE.test(loc)) {
    const cleanPlayer = String(playerName || "").trim();
    const playerHomeOwned =
      /主角|同居|共同|共住|一起住/.test(loc) ||
      (cleanPlayer.length >= 2 && loc.includes(cleanPlayer));
    const cohabitAnchor = COHABIT_ANCHOR_RE.test(String(card?.["身份锚点"] || ""));
    const explicitOtherOwner = Boolean(
      (npcName && loc.includes(npcName)) ||
        /自家|她家|他家/.test(loc) ||
        (!playerHomeOwned && /[\u4e00-\u9fff]{1,4}(?:家|府|宅|宿舍|公寓)/.test(loc) && !/^(?:我|咱|主角)/.test(loc))
    );

    if (playerHomeOwned || (cohabitAnchor && !explicitOtherOwner)) {
      if (HOMECOMING_ACTION_RE.test(focusText) || (core.length >= 3 && focusText.includes(core))) {
        return { matched: true, kind: "homecoming", location: loc, matchedAnchor: core };
      }
      return { matched: false, kind: null, location: "" };
    }

    if (explicitOtherOwner) {
      const ownerPrefixMatch = loc.match(/([\u4e00-\u9fff]{1,4}(?:家|府|宅|宿舍|公寓))/);
      const ownerPlace = ownerPrefixMatch ? ownerPrefixMatch[1] : "";
      if (
        focusText.includes(loc) ||
        (core.length >= 3 && focusText.includes(core)) ||
        (ownerPlace.length >= 3 && focusText.includes(ownerPlace))
      ) {
        return { matched: true, kind: "same_place", location: loc, matchedAnchor: core || ownerPlace };
      }
    }
    return { matched: false, kind: null, location: "" };
  }

  if (core.length >= 2 && !OWNERLESS_LOCATIONS.has(core) && (focusText.includes(loc) || focusText.includes(core))) {
    return { matched: true, kind: "same_place", location: loc, matchedAnchor: core };
  }

  const npcAnchors = extractLocationAnchors(loc);
  if (npcAnchors.length) {
    const playerLocAnchors = cleanPlayerLoc ? extractLocationAnchors(cleanPlayerLoc) : [];
    const hit = npcAnchors.find((a) => focusText.includes(a) || playerLocAnchors.includes(a));
    if (hit) {
      return { matched: true, kind: "same_area", location: loc, matchedAnchor: hit };
    }
  }
  return { matched: false, kind: null, location: "" };
}

/**
 * Score & trim worldbook entries by relevance to in-scene & tracked NPCs.
 */
export function slimWorldbookEntries(entries, focusNames = [], trackedNames = [], opts = {}) {
  const list = Array.isArray(entries)
    ? entries.map((x) => String(x || "").trim()).filter(Boolean)
    : [];
  const origChars = list.reduce((acc, s) => acc + s.length, 0);
  const enabled = opts.enabled !== false;
  if (!enabled || !list.length) {
    return {
      text: list.join("\n\n"),
      count: list.length,
      trimmed: false,
      origCount: list.length,
      origChars,
      keptChars: origChars
    };
  }
  const focus = (Array.isArray(focusNames) ? focusNames : []).filter((x) => String(x || "").length >= 2);
  const tracked = (Array.isArray(trackedNames) ? trackedNames : []).filter((x) => String(x || "").length >= 2);
  const singleCap = Math.max(400, Number(opts.singleCap) || 1200);
  const totalCap = Math.max(1000, Math.min(30000, Number(opts.worldbookCharCap) || 6000));

  const scored = list.map((text, idx) => {
    let score = 0;
    for (const n of focus) if (text.includes(n)) score += 10;
    for (const n of tracked) if (text.includes(n)) score += 3;
    return { text, idx, score };
  });
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);

  const kept = [];
  let used = 0;
  let trimmed = false;
  for (const item of scored) {
    let chunk = item.text;
    if (chunk.length > singleCap) {
      chunk = `${chunk.slice(0, singleCap)}…(已截断)`;
      trimmed = true;
    }
    if (kept.length > 0 && used + chunk.length + 2 > totalCap) {
      trimmed = true;
      continue;
    }
    if (kept.length === 0 && chunk.length > totalCap) {
      chunk = `${chunk.slice(0, totalCap)}…(已截断)`;
      trimmed = true;
    }
    kept.push(chunk);
    used += chunk.length + (kept.length > 1 ? 2 : 0);
  }
  return {
    text: kept.join("\n\n"),
    count: kept.length,
    trimmed,
    origCount: list.length,
    origChars,
    keptChars: used
  };
}

const personaRefCache = new Map();

export function resetPersonaRefCache() {
  personaRefCache.clear();
}

const SOUL_KW_RE =
  /(性格|脾气|原则|底线|禁忌|执念|目标|动机|背景|经历|人际|关系|秘密|弱点|习惯|喜好|厌恶|势力|身份|立场|心理|擅长|做事)/;
const APPEAR_HEAD_RE =
  /^(?:#{1,4}\s*|【)?(?:外貌|长相|身材|三围|穿搭|衣着|服饰|声音|尺寸|外在|容貌)/;
const APPEAR_SENT_RE =
  /(身高|体重|三围|胸围|腰围|臀围|发色|瞳色|肌肤|皮肤|睫毛|穿着|身穿|长发|短发|黑发|白发|金发|银发|唇色)/;

/**
 * Extract behavior-driving "soul" (personality, bottom-lines, background, goals, ties) while pushing appearance fluff aside.
 */
export function extractPersonaSoul(rawText, npcName = "", cap = 420) {
  const clean = extractNarrativeForPresence(stripEjsTemplates(String(rawText || ""))).trim();
  if (!clean) return "";
  const safeCap = Math.max(80, Number(cap) || 420);
  if (clean.length <= safeCap) return clean;

  const rawBlocks = clean
    .split(/\n(?=#{1,4}\s|【[^】]{1,16}】|(?:性格|脾气|外貌|长相|身材|穿搭|衣着|服饰|背景|经历|人际|关系|目标|底线|禁忌|秘密|习惯|喜好|厌恶|势力|身份|弱点|特点)[:：])|\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  let units = [];
  if (rawBlocks.length > 1) {
    units = rawBlocks.map((text, idx) => {
      const bodyAfterHead = text.slice(Math.min(text.length, 16));
      const isAppearOnly = APPEAR_HEAD_RE.test(text) && !SOUL_KW_RE.test(bodyAfterHead);
      let score = 0;
      if (isAppearOnly) score -= 12;
      else if (SOUL_KW_RE.test(text)) score += 10;
      if (npcName && text.includes(npcName)) score += 6;
      if (idx === 0 && !isAppearOnly) score += 3;
      return { idx, text, score };
    });
  } else {
    const sents = clean
      .split(/(?<=[。！？\n]+)/)
      .map((s) => s.trim())
      .filter(Boolean);
    units = sents.map((text, idx) => {
      const hasSoul = SOUL_KW_RE.test(text);
      const isAppear = !hasSoul && APPEAR_SENT_RE.test(text);
      let score = 0;
      if (isAppear) score -= 10;
      else if (hasSoul) score += 10;
      if (idx === 0 && !isAppear) score += 4;
      return { idx, text, score };
    });
  }

  const ranked = [...units].sort((a, b) => b.score - a.score || a.idx - b.idx);
  const picked = [];
  let used = 0;
  for (const item of ranked) {
    if (picked.length > 0 && item.score < 0) continue;
    const sep = picked.length > 0 ? 1 : 0;
    if (used + sep + item.text.length <= safeCap) {
      picked.push(item);
      used += sep + item.text.length;
    } else if (picked.length === 0) {
      picked.push({ idx: item.idx, text: `${item.text.slice(0, Math.max(40, safeCap - 6))}…(已精简)` });
      break;
    }
  }
  picked.sort((a, b) => a.idx - b.idx);
  return picked.map((p) => p.text).join(rawBlocks.length > 1 ? "\n" : "");
}

/**
 * Extract a specific NPC's persona snippet from the SillyTavern character card without leaking unintroduced characters.
 */
export function extractNpcSnippetFromCard(cardInfo, npcName, aliases = [], cap = 420) {
  if (!cardInfo || typeof cardInfo !== "object" || !npcName) return "";
  const safeCap = Math.max(80, Number(cap) || 420);
  const cardName = String(cardInfo.name || "").trim();
  const isSingleCard = Boolean(cardName && textMentionsNpc(cardName, npcName, aliases));
  if (isSingleCard) {
    const merged = [cardInfo.personality, cardInfo.description].filter(Boolean).join("\n\n");
    return extractPersonaSoul(merged, npcName, safeCap);
  }

  const descClean = extractNarrativeForPresence(stripEjsTemplates(String(cardInfo.description || ""))).trim();
  const matchedBlocks = [];
  if (descClean) {
    const blocks = descClean
      .split(/\n(?=#{1,4}\s|【[^】]{1,16}】)|\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean);
    for (const blk of blocks) {
      if (textMentionsNpc(blk, npcName, aliases)) {
        matchedBlocks.push(blk);
      }
    }
  }
  if (!matchedBlocks.length && cardInfo.personality) {
    const persClean = extractNarrativeForPresence(stripEjsTemplates(String(cardInfo.personality))).trim();
    if (persClean && textMentionsNpc(persClean, npcName, aliases)) {
      matchedBlocks.push(persClean);
    }
  }
  if (!matchedBlocks.length) return "";
  return extractPersonaSoul(matchedBlocks.join("\n\n"), npcName, safeCap);
}

/**
 * Attach persona reference ONCE on initial card creation or when worldbook persona text changes.
 * Skips re-sending once card already has a stable 身份锚点 (>= 8 chars) and hash matches.
 */
export function attachPersonaRefSmart(card, npcName, rawRef, opts = {}) {
  const clean = String(rawRef || "").trim();
  if (!card || !clean) return 0;
  if (opts.slim === false) {
    card["人设参考"] = clean;
    return clean.length;
  }
  const key = `${String(opts.chatId || "")}|${String(npcName || "")}`;
  const hash = fastHash(clean);
  const hasAnchor = String(card["身份锚点"] || "").trim().length >= 8;
  if (!opts.forceRefresh && hasAnchor && personaRefCache.get(key) === hash) return 0;

  const budget = Number.isFinite(Number(opts.remainingBudget)) ? Math.max(0, Number(opts.remainingBudget)) : 600;
  const maxCap = Number.isFinite(Number(opts.cap)) && Number(opts.cap) > 0 ? Math.round(Number(opts.cap)) : 600;
  const cap = Math.min(maxCap, budget);
  if (cap < 60) return 0;

  const soul = extractPersonaSoul(clean, npcName, cap);
  const clipped = soul || (clean.length > cap ? `${clean.slice(0, cap)}…(已精简)` : clean);
  card["人设参考"] = clipped;
  personaRefCache.set(key, hash);
  return clipped.length;
}

/**
 * Extract the LATEST date string YYYY-MM-DD from story prose / status bar (handles date ranges crossing midnight).
 */
export function extractStoryDate(text) {
  const s = String(text || "");
  const matches = [...s.matchAll(/(\d{3,4})[-年/.](\d{1,2})[-月/.](\d{1,2})/g)];
  for (let i = matches.length - 1; i >= 0; i--) {
    const cur = matches[i];
    const mm = Number(cur[2]);
    const dd = Number(cur[3]);
    if (mm < 1 || mm > 12 || dd < 1 || dd > 31) continue;
    const y = cur[1].padStart(4, "0");
    const m = cur[2].padStart(2, "0");
    const d = cur[3].padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return "";
}

function parseChineseNum(raw) {
  if (!raw) return NaN;
  const s = String(raw).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s === "半") return 0.5;
  const map = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  if (s.length === 1 && s in map) return map[s];
  if (s.includes("百")) {
    const [h, rest] = s.split("百");
    const hundreds = h ? (map[h] ?? 1) : 1;
    const rem = rest ? parseChineseNum(rest.replace(/^零/, "")) : 0;
    return Number.isFinite(rem) ? hundreds * 100 + rem : NaN;
  }
  if (s.includes("十")) {
    const [a, b] = s.split("十");
    const tens = a ? (map[a] ?? 1) : 1;
    const ones = b ? (map[b] ?? 0) : 0;
    return tens * 10 + ones;
  }
  return NaN;
}

/**
 * Extract the LATEST explicit narrative day index (e.g. "第 5 天", "第十四日", "Day 12").
 */
export function extractStoryDayNumber(text) {
  const s = String(text || "")
    .replace(/[「『“"][^」』”"\n]{1,240}[」』”"]/g, " ")
    .trim();
  if (!s) return 0;
  let lastDay = 0;
  const cnRe = /第\s*([一二两三四五六七八九十百\d]{1,4})\s*[天日]/g;
  let m;
  while ((m = cnRe.exec(s)) !== null) {
    const n = parseChineseNum(m[1]);
    if (Number.isFinite(n) && n >= 1 && n <= 999) {
      lastDay = Math.round(n);
    }
  }
  const enRe = /\bDay\s*#?\s*(\d{1,3})\b/gi;
  while ((m = enRe.exec(s)) !== null) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n >= 1 && n <= 999) {
      lastDay = Math.round(n);
    }
  }
  return lastDay;
}

/**
 * Parse elapsed days from story date difference, day-number difference ("第 X 天"), OR explicit time-skip phrases.
 */
export function parseElapsedDays(prevDateStr, nextDateStr, text = "", prevDayNum = 0, nextDayNum = 0) {
  const prevDate = extractStoryDate(prevDateStr) || String(prevDateStr || "").trim();
  const nextDate = extractStoryDate(nextDateStr) || String(nextDateStr || "").trim();
  const p = prevDate ? Date.parse(prevDate) : NaN;
  const n = nextDate ? Date.parse(nextDate) : NaN;
  const hasBothDates = Number.isFinite(p) && Number.isFinite(n);
  const dateDiff = hasBothDates && n > p ? Math.round((n - p) / 86400000) : 0;

  const hasBothDayNums = prevDayNum > 0 && nextDayNum > 0;
  const dayNumDiff = hasBothDayNums && nextDayNum > prevDayNum ? nextDayNum - prevDayNum : 0;
  if (dateDiff > 0 || dayNumDiff > 0) {
    return Math.max(dateDiff, dayNumDiff);
  }
  // Authoritative calendar/day-number lock: same day or baseline setup never gets warped by dialogue mentions like "十三天后"
  if (hasBothDates || hasBothDayNums) return 0;
  if ((!prevDate && Number.isFinite(n)) || (prevDayNum <= 0 && nextDayNum > 0)) return 0;

  const s = String(text || "")
    .replace(/[「『“"][^」』”"\n]{1,240}[」』”"]/g, " ")
    .trim();
  if (!s) return 0;

  let maxDays = 0;
  const futureLeadRe = /(?:还有|只剩|再过|距离|预计|约定|限期|将在|将于|赶在|等到|直至|离)\s*$/;
  const patterns = [
    { re: /半年(?:后|过去|之后)/g, mult: 180, fixed: 1 },
    { re: /([一二两三四五六七八九十\d]+)\s*年(?:后|过去|之后)/g, mult: 365 },
    { re: /([一二两三四五六七八九十\d]+)\s*个?月(?:后|过去|之后)/g, mult: 30 },
    { re: /([一二两三四五六七八九十\d]+)\s*(?:周|星期|礼拜)(?:后|过去|之后)/g, mult: 7 },
    { re: /([一二两三四五六七八九十\d]+)\s*(?:天|日)(?:后|过去|之后)/g, mult: 1 },
    { re: /(?:次日|第二天|翌日|隔天|一觉醒来)/g, mult: 1, fixed: 1 }
  ];

  for (const { re, mult, fixed } of patterns) {
    let m;
    while ((m = re.exec(s)) !== null) {
      const lead = s.slice(Math.max(0, m.index - 8), m.index);
      if (fixed == null && futureLeadRe.test(lead)) continue;
      const val = fixed != null ? fixed : parseChineseNum(m[1]);
      if (Number.isFinite(val) && val > 0) {
        maxDays = Math.max(maxDays, Math.round(val * mult));
      }
    }
  }
  return maxDays;
}

/**
 * Compute character-bigram Jaccard similarity in [0, 1] after stripping punctuation & whitespace.
 */
export function computeTextSimilarity(a, b) {
  const norm = (s) =>
    String(s || "")
      .toLowerCase()
      .replace(/[\s，。！？、；：“”‘’（）()【】\[\]{}<>《》—\-·.,!?;:'"~`@#$%^&*+=|\\\/_]+/g, "");
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.length < 2 || nb.length < 2) {
    return na.includes(nb) || nb.includes(na) ? 0.5 : 0;
  }
  const bigrams = (str) => {
    const set = new Set();
    for (let i = 0; i < str.length - 1; i++) {
      set.add(str.slice(i, i + 2));
    }
    return set;
  };
  const setA = bigrams(na);
  const setB = bigrams(nb);
  let inter = 0;
  for (const bg of setA) {
    if (setB.has(bg)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

function parseStoryTimestampMinutes(str) {
  const s = String(str || "").trim();
  if (!s) return null;
  const dt = s.match(/(\d{3,4})[-年/.](\d{1,2})[-月/.](\d{1,2})(?:[T\s,，]*(\d{1,2})[:：时点](\d{1,2})?)?/);
  if (dt) {
    const ms = Date.UTC(
      Number(dt[1]),
      Number(dt[2]) - 1,
      Number(dt[3]),
      dt[4] != null ? Number(dt[4]) : 0,
      dt[5] != null ? Number(dt[5]) : 0
    );
    return Number.isFinite(ms) ? Math.round(ms / 60000) : null;
  }
  return null;
}

function parseClockOnlyMinutes(str) {
  const m = String(str || "").match(/\b(\d{1,2})[:：](\d{2})\b/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

/**
 * Estimate non-negative story time gap in minutes from prevTime/nextTime stamps and narrative prose cues.
 */
export function estimateStoryTimeGapMinutes(prevTime, nextTime, prose = "") {
  return measureExplicitStoryTimeGap(prevTime, nextTime, prose).minutes;
}

/**
 * Measure story time gap in minutes and report whether an explicit time progression/timestamp pair was observed.
 */
export function measureExplicitStoryTimeGap(prevTime, nextTime, prose = "") {
  let maxMin = Math.max(0, parseElapsedDays(prevTime, nextTime, prose) * 1440);
  let explicit = maxMin > 0;

  const pMin = parseStoryTimestampMinutes(prevTime);
  const nMin = parseStoryTimestampMinutes(nextTime);
  if (pMin != null && nMin != null && nMin >= pMin) {
    explicit = true;
    maxMin = Math.max(maxMin, nMin - pMin);
  } else if (pMin == null && nMin == null) {
    const pc = parseClockOnlyMinutes(prevTime);
    const nc = parseClockOnlyMinutes(nextTime);
    if (pc != null && nc != null && nc >= pc) {
      explicit = true;
      maxMin = Math.max(maxMin, nc - pc);
    }
  }

  const s = String(prose || "");
  if (s) {
    const minRe = /([一二两三四五六七八九十\d]+)\s*分钟/g;
    let mm;
    while ((mm = minRe.exec(s)) !== null) {
      const val = parseChineseNum(mm[1]);
      if (Number.isFinite(val) && val > 0) {
        explicit = true;
        maxMin = Math.max(maxMin, Math.round(val));
      }
    }
    if (/(?:半小时|半个钟头|半个时辰)/.test(s)) {
      explicit = true;
      maxMin = Math.max(maxMin, 30);
    }
    const hourRe = /([一二两三四五六七八九十\d]+)\s*(个?(?:小时|钟头|时辰))/g;
    let hm;
    while ((hm = hourRe.exec(s)) !== null) {
      const val = parseChineseNum(hm[1]);
      if (Number.isFinite(val) && val > 0) {
        explicit = true;
        const unit = hm[2].includes("时辰") ? 120 : 60;
        maxMin = Math.max(maxMin, Math.round(val * unit));
      }
    }
    if (/(?:几个小时|数小时|几个时辰|数个时辰)/.test(s)) {
      explicit = true;
      maxMin = Math.max(maxMin, 120);
    }
    if (
      /(?:到了|已是|已近|转眼|渐近|临近|直到|待到)[\u4e00-\u9fff]{0,4}(?:午后|下午|傍晚|黄昏|入夜|夜里|深夜|半夜|凌晨|清晨|次日|第二天|翌日)/.test(s) ||
      /(?:^|[\n。！？…，\s])(?:午后|傍晚|黄昏|入夜|深夜|凌晨|清晨|次日|第二天|翌日)/.test(s)
    ) {
      explicit = true;
      maxMin = Math.max(maxMin, 120);
    }
    if (!explicit && /(?:片刻|一会儿|一会|转瞬|眨眼|几分钟后)/.test(s)) {
      explicit = true;
      maxMin = Math.max(maxMin, 2);
    }
  }
  return { minutes: maxMin, explicit };
}

const USER_INNER_THOUGHT_HINT_RE =
  /(?:心中暗想|心想|心里想|心里暗暗|心里暗想|心里默念|心里却|暗自思忖|暗暗想到|内心独白|心道|腹诽|默念道|暗忖|心下盘算|thought to (?:myself|himself|herself)|mentally)/i;
const USER_SPOKEN_RESUME_RE =
  /(?:随后|接着|然后|随即|又|转头|抬头|开口|连忙|故意|大声|低声|冷笑|微笑)?(?:说道|说|喊道|喊|道|问道|问|答道|回道|叫道|低语|笑说|冷声说|开口说)\s*[:：]?\s*(?=[“"「『])/;

/**
 * Quote-aware zero-cost extractor for unspoken player inner thoughts inside user input.
 * Avoids slicing inside spoken dialogue quotes so only genuinely unspoken thoughts are flagged.
 */
export function extractUserInnerThoughts(rawText = "") {
  const text = String(rawText || "").trim();
  if (!text || text.length < 4) return { hasInner: false, snippets: [] };

  const openToClose = { "“": "”", "「": "」", "『": "』" };
  const closeSet = new Set(["”", "」", "』"]);
  const findOutsideQuotes = (str, re, startFrom = 0) => {
    const outside = new Uint8Array(str.length);
    const stack = [];
    let asciiOpen = false;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      outside[i] = stack.length === 0 && !asciiOpen ? 1 : 0;
      if (ch === '"') asciiOpen = !asciiOpen;
      else if (openToClose[ch]) stack.push(openToClose[ch]);
      else if (closeSet.has(ch) && stack.length > 0 && stack[stack.length - 1] === ch) stack.pop();
    }
    const gRe = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
    gRe.lastIndex = Math.max(0, startFrom);
    let m;
    while ((m = gRe.exec(str)) !== null) {
      if (outside[m.index] === 1) return m;
      if (m.index === gRe.lastIndex) gRe.lastIndex += 1;
    }
    return null;
  };

  const skipQuotedSpan = (str, startIdx) => {
    let i = startIdx;
    while (i < str.length && /[\s:：]/.test(str[i])) i++;
    const ch = str[i];
    if (!ch) return startIdx;
    if (ch === '"') {
      const end = str.indexOf('"', i + 1);
      return end >= 0 ? end + 1 : str.length;
    }
    if (openToClose[ch]) {
      const closeCh = openToClose[ch];
      let depth = 1;
      for (let k = i + 1; k < str.length; k++) {
        if (str[k] === ch) depth++;
        else if (str[k] === closeCh) {
          depth--;
          if (depth === 0) return k + 1;
        }
      }
      return str.length;
    }
    return startIdx;
  };

  const snippets = [];
  const lines = text.split(/\r?\n+/).map((x) => x.trim()).filter(Boolean);
  for (const line of lines) {
    if (/^\s*(?:\(|\[|（)?\s*OOC\b/i.test(line)) continue;
    const hit = findOutsideQuotes(line, USER_INNER_THOUGHT_HINT_RE, 0);
    if (!hit) continue;
    const afterHint = hit.index + hit[0].length;
    const afterInnerQuote = skipQuotedSpan(line, afterHint);
    const resume = findOutsideQuotes(line, USER_SPOKEN_RESUME_RE, Math.max(afterHint, afterInnerQuote));
    const endIdx = resume && resume.index > hit.index ? resume.index : line.length;
    const frag = line.slice(hit.index, endIdx).replace(/[，,；;\s]+$/, "").trim();
    if (frag.length >= 4) {
      snippets.push(frag.slice(0, 120));
      if (snippets.length >= 4) break;
    }
  }
  return { hasInner: snippets.length > 0, snippets };
}
