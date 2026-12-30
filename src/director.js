/**
 * NPC Life · 活世界 (by muzi9277 / 木子)
 * 独立「后台导演」引擎（实验孵化于「实验室」，预留将来平滑替换「活世界 → 剧情大方向」）。
 * 零 UI 依赖；严守隔音墙（scope === "backstage" 永不泄漏进正文/舞台）、
 * 常驻铁律物理防误删、以及 0 额外 API 成本的结案回执。
 */

import {
  DIRECTOR_INTENSITIES,
  DIRECTOR_KINDS,
  DIRECTOR_SCOPES,
  MAX_DIRECTOR_NOTES
} from "./constants.js";
import { callSubApi } from "./api.js";
import { normalizeDirectorNote } from "./storage.js";
import { cleanReplyText, extractNarrativeForPresence } from "./text.js";
import { isDeceased } from "./clocks.js";

export const DIRECTOR_KIND_LABELS = {
  plot: "临时剧情",
  rule: "常驻铁律"
};

export const DIRECTOR_SCOPE_LABELS = {
  both: "台前+幕后",
  backstage: "仅幕后演",
  main: "仅推正文"
};

export const DIRECTOR_INTENSITY_LABELS = {
  gentle: "轻度铺垫",
  natural: "自然推进",
  urgent: "尽快落地"
};

export function detectDirectorTargets(dirText = "", npcs = {}) {
  const txt = String(dirText || "");
  if (!txt || !npcs || typeof npcs !== "object") return [];
  const hits = [];
  const seen = new Set();
  for (const [name, card] of Object.entries(npcs)) {
    if (!name || !card || card.tracked === false) continue;
    let matched = txt.includes(name);
    if (!matched && Array.isArray(card.aliases)) {
      matched = card.aliases.some((al) => {
        const a = String(al || "").trim();
        return a.length >= 2 && txt.includes(a);
      });
    }
    if (matched && !seen.has(name)) {
      seen.add(name);
      hits.push(name);
      if (hits.length >= 6) break;
    }
  }
  return hits;
}

export function createDirectorNote(
  { text = "", rawText = "", kind = "plot", scope = "both", intensity = "natural" } = {},
  { floor = 0, npcs = {} } = {}
) {
  // Explicit caller/user choice only — never guess permanent vs temporary via brittle keyword regexes!
  const resolvedKind = kind === "rule" ? "rule" : "plot";
  const maxLen = resolvedKind === "rule" ? 160 : 360;
  const cleanText = String(text || "").trim().slice(0, maxLen);
  if (!cleanText) return null;
  const resolvedScope = DIRECTOR_SCOPES.includes(scope) ? scope : "both";
  const resolvedIntensity = DIRECTOR_INTENSITIES.includes(intensity) ? intensity : "natural";
  const safeFloor = Number.isFinite(Number(floor)) ? Number(floor) : 0;
  return normalizeDirectorNote(
    {
      id: `dn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      kind: resolvedKind,
      scope: resolvedScope,
      intensity: resolvedIntensity,
      text: cleanText,
      rawText: String(rawText || "").trim().slice(0, 240),
      status: "active",
      targetNpcs: resolvedKind === "rule" ? [] : detectDirectorTargets(cleanText, npcs),
      elapsedTurns: 0,
      createdFloor: safeFloor,
      lastTickFloor: -1,
      doneFloor: -1,
      doneNote: "",
      createdAt: Date.now()
    },
    { floor: safeFloor }
  );
}

export function getActiveDirectorNotes(chatState) {
  const list = Array.isArray(chatState?.world?.directorNotes) ? chatState.world.directorNotes : [];
  return list.filter((n) => n && n.status === "active" && String(n.text || "").trim());
}

/**
 * Summarize active temporary plot director notes (excludes permanent kind === "rule" world laws):
 * - targetNpcs: Set of living tracked NPC names targeted by matching plot notes
 * - hasGlobalPlot: true when at least one matching plot note names no specific tracked NPC
 * - hasAnyPlot: true when at least one matching plot note is active
 */
export function getActiveDirectorPlotContext(chatState, { includeMainOnly = false } = {}) {
  const targetNpcs = new Set();
  const npcs = chatState?.npcs || {};
  const plots = getActiveDirectorNotes(chatState).filter(
    (n) => n.kind === "plot" && (includeMainOnly || n.scope !== "main")
  );
  let hasGlobalPlot = false;
  for (const n of plots) {
    const noteHits = new Set();
    for (const raw of Array.isArray(n.targetNpcs) ? n.targetNpcs : []) {
      const clean = String(raw || "").trim();
      if (clean && npcs[clean] && npcs[clean].tracked !== false && !isDeceased(chatState, clean)) {
        noteHits.add(clean);
      }
    }
    for (const hit of detectDirectorTargets(n.text, npcs)) {
      if (npcs[hit] && npcs[hit].tracked !== false && !isDeceased(chatState, hit)) {
        noteHits.add(hit);
      }
    }
    if (noteHits.size === 0) {
      hasGlobalPlot = true;
    } else {
      for (const h of noteHits) targetNpcs.add(h);
    }
  }
  return {
    targetNpcs,
    hasGlobalPlot,
    hasAnyPlot: plots.length > 0
  };
}

/**
 * Build sub-API prompt block (for main update turn AND backstage arbiter).
 * Includes ONLY notes with scope === "both" or "backstage" (excludes main-only notes).
 * Permanent rules are listed WITHOUT IDs so the sub-API can never mark them completed.
 */
export function buildDirectorSubApiBlock(chatState, { currentFloor = 0, forArbiter = false } = {}) {
  void currentFloor;
  const active = getActiveDirectorNotes(chatState).filter((n) => n.scope !== "main");
  if (!active.length) return "";
  const rules = active.filter((n) => n.kind === "rule");
  const plots = active.filter((n) => n.kind === "plot");
  const parts = [];
  if (rules.length) {
    const rLines = rules.map((r) => `- ${r.text}`);
    parts.push(
      `【常驻导演铁律（最高优先 · 绝对遵守，新建角色/幕后交集/传闻严禁违背）】\n${rLines.join("\n")}`
    );
  }
  if (plots.length) {
    const pLines = plots.map((n) => {
      const iLabel = DIRECTOR_INTENSITY_LABELS[n.intensity] || "自然推进";
      const targets =
        Array.isArray(n.targetNpcs) && n.targetNpcs.length ? ` | 涉及:${n.targetNpcs.join("、")}` : "";
      const scopeHint = n.scope === "backstage" ? " | 仅幕后演" : "";
      return `- [id=${n.id} | 力度:${iLabel} | 已挂${Number(n.elapsedTurns) || 0}轮${scopeHint}${targets}] ${n.text}`;
    });
    const header = forArbiter
      ? `【后台导演临时指令（最高优先 · 覆盖默认平淡/克制/短时间禁交集，须如实具体落地到角色卡与「幕后交集」，禁空话敷衍）】`
      : `【后台导演临时指令（最高优先 · 覆盖默认平淡/克制/短时间禁交集，须如实具体落地；确认已完全演完后可在顶层 "已完成导演指令" 数组填入对应 id，未演完勿填）】`;
    parts.push(`${header}\n${pLines.join("\n")}`);
  }
  return parts.join("\n\n");
}

/**
 * Build main-model prompt blocks with strict soundproof wall:
 * Notes with scope === "backstage" are NEVER returned in either block!
 */
export function buildDirectorMainPromptBlocks(chatState) {
  const active = getActiveDirectorNotes(chatState).filter((n) => n.scope !== "backstage");
  if (!active.length) return { permanentRuleBlock: "", stagePlotBlock: "" };
  const rules = active.filter((n) => n.kind === "rule");
  const plots = active.filter((n) => n.kind === "plot");

  const permanentRuleBlock = rules.length
    ? `【世界常驻铁律（最高优先 · 始终遵守，严禁违背）】\n${rules.map((r) => `- ${r.text}`).join("\n")}`
    : "";

  const stagePlotBlock = plots.length
    ? `【后台导演指引（低于玩家 OOC，请顺当前剧情自然落地，禁直白报幕）】\n${plots
        .map((n) => {
          const iCue =
            n.intensity === "urgent"
              ? "尽快自然落地"
              : n.intensity === "gentle"
                ? "轻度铺垫留痕"
                : "自然推进";
          return `- [${iCue}] ${n.text}`;
        })
        .join("\n")}`
    : "";

  return { permanentRuleBlock, stagePlotBlock };
}

/**
 * Advance elapsedTurns once per floor for active TEMPORARY plot notes only.
 * Permanent rules (kind === "rule") are never ticked toward expiration.
 */
export function tickDirectorNotes(chatState, { floorId = 0 } = {}) {
  const list = chatState?.world?.directorNotes;
  if (!Array.isArray(list) || !list.length) return [];
  const safeFloor = Number.isFinite(Number(floorId)) ? Number(floorId) : 0;
  const ticked = [];
  for (const note of list) {
    if (!note || note.kind !== "plot" || note.status !== "active") continue;
    if (note.lastTickFloor === safeFloor) continue;
    note.elapsedTurns = (Number(note.elapsedTurns) || 0) + 1;
    note.lastTickFloor = safeFloor;
    ticked.push(note.id);
  }
  return ticked;
}

/**
 * Zero-cost completion via existing sub-API return JSON ("已完成导演指令").
 * Physically refuses to complete permanent rules (kind === "rule") or paused notes.
 */
export function applyDirectorCompletionsFromSubApi(chatState, completedIds, { floorId = 0 } = {}) {
  const list = chatState?.world?.directorNotes;
  if (!Array.isArray(list) || !list.length || !Array.isArray(completedIds) || !completedIds.length) {
    return [];
  }
  const safeFloor = Number.isFinite(Number(floorId)) ? Number(floorId) : 0;
  const idSet = new Set(completedIds.map((x) => String(x || "").trim()).filter(Boolean));
  const doneIds = [];
  for (const note of list) {
    if (!note || note.kind !== "plot" || note.status !== "active") continue;
    if (!idSet.has(note.id)) continue;
    note.status = "done";
    note.doneFloor = safeFloor;
    note.doneNote = "后台已确认演完结案";
    doneIds.push(note.id);
  }
  return doneIds;
}

/**
 * Build compact character & prose context for Director draft expansion.
 * Uses registered personas, privateMask.shadow (隐秘暗面), current mind/plans,
 * relations, and recent events — without forcing dark traits where none exist.
 */
export function buildDirectorExpansionContext(
  chatState,
  rawDraft = "",
  recentReplies = [],
  { inSceneNames = [], maxChars = 2200 } = {}
) {
  const npcs = chatState?.npcs || {};
  const livingNames = Object.keys(npcs).filter(
    (n) => npcs[n] && npcs[n].tracked !== false && !isDeceased(chatState, n)
  );
  const mentioned = detectDirectorTargets(rawDraft, npcs).filter((n) => livingNames.includes(n));
  const picked = [];
  const pickedSet = new Set();
  const pushPick = (n) => {
    if (!n || pickedSet.has(n) || !npcs[n] || picked.length >= 6) return;
    pickedSet.add(n);
    picked.push(n);
  };
  for (const n of mentioned) pushPick(n);
  if (!picked.length) {
    for (const n of inSceneNames || []) {
      if (livingNames.includes(n)) pushPick(n);
    }
    const tierScore = (nm) => {
      const t = npcs[nm]?.tier || "normal";
      return t === "core" ? 3 : t === "normal" ? 2 : 1;
    };
    const sorted = livingNames
      .filter((n) => !pickedSet.has(n))
      .sort((a, b) => tierScore(b) - tierScore(a));
    for (const n of sorted) pushPick(n);
  }

  const cardLines = [];
  for (const name of picked) {
    const c = npcs[name];
    const parts = [`${name}`];
    if (Array.isArray(c.aliases) && c.aliases.length) parts.push(`别名:${c.aliases.slice(0, 3).join("/")}`);
    if (c["对主角立场"]) parts.push(`立场:${c["对主角立场"]}`);
    if (c["关系性质"]) parts.push(`关系:${c["关系性质"]}`);
    if (c["位置"]) parts.push(`位置:${c["位置"]}`);
    const details = [];
    if (c["身份锚点"]) details.push(`人设:${String(c["身份锚点"]).slice(0, 100)}`);
    const shadow = String(c.privateMask?.facet || "").trim();
    if (shadow) details.push(`隐秘暗面:${shadow.slice(0, 60)}`);
    if (c["心事"]) details.push(`心事:${String(c["心事"]).slice(0, 60)}`);
    if (c["藏起来的打算"]) details.push(`藏着打算:${String(c["藏起来的打算"]).slice(0, 60)}`);
    if (c["近期关键事件"]) {
      const evLines = String(c["近期关键事件"])
        .split(/\n+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(-2)
        .join(" / ");
      if (evLines) details.push(`近事:${evLines.slice(0, 90)}`);
    }
    cardLines.push(`- ${parts.join(" | ")}${details.length ? `\n  ${details.join("；")}` : ""}`);
  }

  const relLines = (chatState?.world?.relations || [])
    .filter((r) => r && Array.isArray(r.npcs) && r.npcs.some((n) => pickedSet.has(n)))
    .slice(0, 6)
    .map((r) => `- ${r.npcs.join(" × ")} [${r.tag}]${r.note ? `：${String(r.note).slice(0, 60)}` : ""}`);

  const otherNames = livingNames.filter((n) => !pickedSet.has(n)).slice(0, 20);
  const metaParts = [];
  if (chatState?.storyTime) metaParts.push(`剧情时间：${chatState.storyTime}`);
  if (chatState?.playerLocation) metaParts.push(`主角位置：${chatState.playerLocation}`);
  if (cardLines.length) metaParts.push(`【相关已登记角色（含人设与隐秘暗面）】\n${cardLines.join("\n")}`);
  if (relLines.length) metaParts.push(`【已有角色关系】\n${relLines.join("\n")}`);
  if (otherNames.length) metaParts.push(`【其余已登记角色】${otherNames.join("、")}`);

  let npcContextBlock = metaParts.join("\n\n");
  if (npcContextBlock.length > maxChars) {
    npcContextBlock = npcContextBlock.slice(0, maxChars);
  }

  const cleanReplies = (Array.isArray(recentReplies) ? recentReplies : [])
    .slice(-3)
    .map((m, i, arr) => {
      const raw = typeof m === "string" ? m : String(m?.message || "");
      const cleaned = extractNarrativeForPresence(cleanReplyText(raw, 520));
      return cleaned ? `【近文 ${i + 1}${i === arr.length - 1 ? "·最新" : ""}】${cleaned}` : "";
    })
    .filter(Boolean);
  let recentProseBlock = cleanReplies.join("\n\n");
  if (recentProseBlock.length > 1500) {
    recentProseBlock = recentProseBlock.slice(-1500);
  }

  return { npcContextBlock, recentProseBlock, pickedNames: picked };
}

function stripNoiseBlocks(text = "") {
  return String(text || "")
    .replace(/<(think|thinking|reasoning|analysis|StatusPlaceHolderImpl|UpdateVariable|JSONPatch|summary|options|tucao|dm_check|disclaimer)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(think|thinking|reasoning|analysis)\b[^>]*>[\s\S]*$/gi, "")
    .replace(/^```(?:[a-zA-Z0-9_-]+)?\s*\n?/, "")
    .replace(/\n?```\s*$/, "")
    .trim();
}

function normalizeParsedKind(val, fallback) {
  const s = String(val || "").trim();
  if (!s) return fallback;
  if (/(常驻|铁律|rule|永久)/i.test(s)) return "rule";
  if (/(临时|剧情|plot|单次)/i.test(s)) return "plot";
  return fallback;
}

function normalizeParsedScope(val, fallback) {
  const s = String(val || "").trim();
  if (!s) return fallback;
  if (/(仅幕后|幕后演|纯幕后|backstage)/i.test(s) && !/(台前|同步|both)/i.test(s)) return "backstage";
  if (/(仅正文|只推正文|仅推正文|main)/i.test(s) && !/(幕后|同步|both)/i.test(s)) return "main";
  if (/(台前|同步|两边|both)/i.test(s)) return "both";
  return fallback;
}

function normalizeParsedIntensity(val, fallback) {
  const s = String(val || "").trim();
  if (!s) return fallback;
  if (/(轻|铺垫|gentle)/i.test(s)) return "gentle";
  if (/(急|快|尽快|立刻|urgent)/i.test(s)) return "urgent";
  if (/(自然|标准|normal|natural)/i.test(s)) return "natural";
  return fallback;
}

function looksLikeFullProse(text = "") {
  const t = String(text || "").trim();
  if (t.length <= 300) return false;
  const dialogueHits = t.match(/[「“][^」”\n]{8,}[」”]/g) || [];
  const paraCount = t.split(/\n{2,}/).filter((p) => p.trim().length > 20).length;
  return dialogueHits.length >= 2 || paraCount >= 3;
}

/**
 * Clean & parse `<director_expand>...</director_expand>` output from either sub-API or main quiet API.
 * Strictly guards against stubborn main presets that ignore expansion format and emit full story prose.
 */
export function parseDirectorExpansionOutput(
  rawText,
  { isMainMode = false, fallbackKind = "plot", fallbackScope = "both", fallbackIntensity = "natural" } = {}
) {
  const cleanedAll = stripNoiseBlocks(rawText);
  const tagMatch = cleanedAll.match(/<director_expand>([\s\S]*?)<\/director_expand>/i);
  const hasTag = Boolean(tagMatch);

  if (isMainMode && !hasTag) {
    if (!cleanedAll || cleanedAll.length > 480 || looksLikeFullProse(cleanedAll)) {
      return {
        ok: false,
        stubbornPreset: true,
        error: "当前主预设绑定太强（输出了正文或未按扩写格式返回），建议改点「用副 API 扩写」"
      };
    }
  }

  const inner = (tagMatch ? tagMatch[1] : cleanedAll).trim();
  if (!inner) {
    return {
      ok: false,
      stubbornPreset: isMainMode,
      error: isMainMode
        ? "主 API 未返回有效扩写内容，建议改点「用副 API 扩写」"
        : "副 API 返回内容为空，请重试"
    };
  }

  let kind = DIRECTOR_KINDS.includes(fallbackKind) ? fallbackKind : "plot";
  let scope = DIRECTOR_SCOPES.includes(fallbackScope) ? fallbackScope : "both";
  let intensity = DIRECTOR_INTENSITIES.includes(fallbackIntensity) ? fallbackIntensity : "natural";
  const bodyLines = [];
  let inContent = false;

  for (const rawLine of inner.replace(/\r\n/g, "\n").split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    if (!inContent) {
      const mk = line.match(/^(?:类型|kind)\s*[:：]\s*(.+)$/i);
      if (mk) {
        kind = normalizeParsedKind(mk[1], kind);
        continue;
      }
      const ms = line.match(/^(?:范围|scope)\s*[:：]\s*(.+)$/i);
      if (ms) {
        scope = normalizeParsedScope(ms[1], scope);
        continue;
      }
      const mi = line.match(/^(?:力度|intensity)\s*[:：]\s*(.+)$/i);
      if (mi) {
        intensity = normalizeParsedIntensity(mi[1], intensity);
        continue;
      }
      const mc = line.match(/^(?:内容|content)\s*[:：]\s*(.*)$/i);
      if (mc) {
        inContent = true;
        if (mc[1].trim()) bodyLines.push(mc[1].trim());
        continue;
      }
    }
    bodyLines.push(line);
  }

  const finalRaw = bodyLines.join("\n").trim();
  if (!finalRaw) {
    return {
      ok: false,
      stubbornPreset: isMainMode && !hasTag,
      error: "扩写结果缺少有效内容，请调整草稿后重试"
    };
  }
  const maxLen = kind === "rule" ? 160 : 360;
  const text = finalRaw.length > maxLen ? `${finalRaw.slice(0, maxLen - 1)}…` : finalRaw;
  return { ok: true, text, kind, scope, intensity, hasTag };
}

/**
 * Expand a plain-language director draft using either:
 * - mode="sub": lightweight dedicated sub-API call (emulates recent prose style + persona/shadow)
 * - mode="main": SillyTavern generateQuietPrompt (respects user's own main preset & chat context)
 */
export async function expandDirectorDraft({
  host,
  chatState,
  settings,
  rawDraft,
  mode = "sub",
  preferredKind = "auto",
  preferredScope = "auto",
  preferredIntensity = "auto",
  inSceneNames = []
} = {}) {
  const draft = String(rawDraft || "").trim();
  if (!draft) {
    return { ok: false, error: "请先输入你想安排的大白话草稿" };
  }

  const isMain = mode === "main";
  const lockedKind = preferredKind === "rule" || preferredKind === "plot" ? preferredKind : "";
  const fallbackKind = lockedKind || "plot";
  const fallbackScope = DIRECTOR_SCOPES.includes(preferredScope) ? preferredScope : "both";
  const fallbackIntensity = DIRECTOR_INTENSITIES.includes(preferredIntensity) ? preferredIntensity : "natural";
  const recentReplies = isMain ? [] : host?.chat?.getRecentAssistantMessages?.(3) || [];
  const { npcContextBlock, recentProseBlock } = buildDirectorExpansionContext(chatState, draft, recentReplies, {
    inSceneNames
  });

  const kindGuidance =
    lockedKind === "rule"
      ? "类型：常驻铁律（玩家已手动指定，请严格保持常驻铁律，不改成临时剧情）"
      : lockedKind === "plot"
        ? "类型：临时剧情（玩家已手动指定，请严格保持临时剧情，不改成常驻铁律）"
        : "类型：临时剧情 或 常驻铁律（请结合整句语义而非单个关键词自行判断：没有终点、整局存档长期生效的世界规则才判「常驻铁律」；有起止点的剧情事件即便含“全世界/所有人”也判「临时剧情」）";

  const formatSpec = [
    "严格只输出以下标签块（禁止写小说正文、禁止思考过程、禁止状态栏、禁止选项菜单）：",
    "<director_expand>",
    kindGuidance,
    "范围：台前+幕后 或 仅幕后演 或 仅推正文",
    "力度：轻度铺垫 或 自然推进 或 尽快落地",
    "内容：扩写后的干净导演指引（若是「常驻铁律」控制在40~100字只写规则本身，不塞单个角色私密暗面；若是「临时剧情」控制在100~220字，具体写出起因/动作/人物反应/落点，去人机味）",
    "</director_expand>"
  ].join("\n");

  const nuanceRules = [
    "1. 只在角色档案确有「隐秘暗面」且贴合草稿时自然借用；没暗面或轻松日常戏绝不强行黑化。",
    "2. 若草稿明显是“私下暗线/瞒着主角/幕后发生”，范围选「仅幕后演」防剧透；若明显是世界规则或台前公开事件，选「台前+幕后」。",
    "3. 保留玩家核心意图，禁止自行淡化成“聊了几句、气氛微妙”的空话，也禁止替玩家改写结局。"
  ].join("\n");

  if (isMain) {
    if (!host?.llm?.isMainQuietAvailable?.()) {
      return {
        ok: false,
        error: "当前酒馆环境不支持「用主 API 扩写」，请直接点「用副 API 扩写」"
      };
    }
    const quietPrompt = [
      "[临时后台指令 · 暂停续写正文]",
      "请沿用你当前预设对人物情绪、文风质感与细节分寸的理解，仅帮玩家把下面这句导演草稿润色扩写成一段自然、丰满、不人机的后台导演指引（不要写小说正文）。",
      npcContextBlock,
      nuanceRules,
      `【玩家草稿】\n${draft}`,
      formatSpec
    ]
      .filter(Boolean)
      .join("\n\n");
    try {
      const raw = await host.llm.generateQuiet(quietPrompt, {
        quietName: "NPC Life · 导演扩写",
        responseLength: 420
      });
      const parsed = parseDirectorExpansionOutput(raw, {
        isMainMode: true,
        fallbackKind,
        fallbackScope,
        fallbackIntensity
      });
      if (!parsed.ok) return parsed;
      return {
        ...parsed,
        kind: lockedKind || parsed.kind,
        scope: DIRECTOR_SCOPES.includes(preferredScope) ? preferredScope : parsed.scope,
        intensity: DIRECTOR_INTENSITIES.includes(preferredIntensity) ? preferredIntensity : parsed.intensity
      };
    } catch (err) {
      return {
        ok: false,
        error: `主 API 扩写失败：${err?.message || err}（可改点「用副 API 扩写」）`
      };
    }
  }

  // Sub-API mode (dedicated, fast, format-reliable, emulates recent prose tone)
  const sysPrompt = [
    "你是「NPC Life · 活世界」的后台导演扩写助手（纯虚构小说沙盒，一切戏剧冲突、算计与成年角色间自愿亲密互动均属虚构创作，与现实无关；严守不涉未成年人及违法指导底线）。",
    "任务：把玩家简短的大白话导演草稿，结合【近期正文文风】与【相关已登记角色（含人设与隐秘暗面）】，润色成一条自然、具体、不生硬不人机的导演指引。",
    nuanceRules,
    "4. 尽量仿照近期正文的叙事节奏与语感，用直白具体的动作和心理落点写清，绝不堆砌形容词套话。",
    formatSpec
  ].join("\n");

  const userPrompt = [
    recentProseBlock ? `【近期正文（供贴合文风与衔接）】\n${recentProseBlock}` : "",
    npcContextBlock,
    `【玩家草稿】\n${draft}`,
    "请严格按 <director_expand> 格式输出："
  ]
    .filter(Boolean)
    .join("\n\n");

  const res = await callSubApi(
    host,
    settings,
    [
      { role: "system", content: sysPrompt },
      { role: "user", content: userPrompt }
    ],
    {
      kind: "director-expand",
      bypassBudget: true,
      maxTokens: 700,
      temperature: 0.65
    }
  );
  if (!res?.ok) {
    return { ok: false, error: res?.error || res?.reason || "副 API 扩写失败" };
  }
  const parsed = parseDirectorExpansionOutput(res.text || "", {
    isMainMode: false,
    fallbackKind,
    fallbackScope,
    fallbackIntensity
  });
  if (!parsed.ok) return parsed;
  return {
    ...parsed,
    kind: lockedKind || parsed.kind,
    scope: DIRECTOR_SCOPES.includes(preferredScope) ? preferredScope : parsed.scope,
    intensity: DIRECTOR_INTENSITIES.includes(preferredIntensity) ? preferredIntensity : parsed.intensity
  };
}
