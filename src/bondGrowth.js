/**
 * NPC Life · 活世界 (by muzi9277 / 木子)
 * 核心角色关系隐性成长系统（纯函数、零 DOM、零网络、0 次额外 API 请求）
 */

import { NPC_STANCES } from "./constants.js";
import { normalizeBondGrowth } from "./storage.js";
import { isDeceased } from "./clocks.js";
import {
  BOND_ROMANTIC_RE,
  DARK_SIDE_CUE_RE,
  DIARY_WARM_RE,
  DIARY_WARY_RE,
  EXPLICIT_CONFESSION_OR_COMMIT_RE,
  hasActiveDarkSideForBond,
  isRomanticBondLabel,
  reconcileSubApiBondKind
} from "./relationship.js";
import { getActiveDirectionTargetNpcs, isDirectionStanceLocked } from "./directions.js";
import { getActiveDirectorPlotContext } from "./director.js";
import { recordDiagnostic } from "./api.js";

export const BOND_GROWTH_COOLDOWN_FLOORS = 12;

const BOND_GROWTH_DIR_LABELS = {
  warm: "升温",
  cool: "降温",
  bend: "拧巴/转向"
};

const WARM_SIGNALS = new Set(["亲密升温", "并肩相助", "照拂关怀", "缓和破冰"]);
const COOL_SIGNALS = new Set(["冷淡拒斥", "冲突敌对"]);
const BEND_SIGNALS = new Set(["正式归顺", "暂且合作"]);

const COOL_GROWTH_CUE_RE =
  /(疏离|冷淡|防备|戒备|嫌恶|厌恶|反感|失望|寒心|裂痕|隔阂|决裂|敌意|疏远|冷漠|怨恨|忌惮|生分|厌烦)/;
const WARM_GROWTH_CUE_RE =
  /(依恋|倾心|心动|爱慕|暗恋|心悦|恋人|伴侣|暧昧|情愫|眷恋|信赖|亲近|温暖|交心|离不开|护短|甜|宠溺|温柔|软化|偏爱|纵容)/;

export function isBondGrowthEnabled(settings) {
  if (!settings || typeof settings !== "object") return true;
  if (settings.livingWorld?.enabled === false) return false;
  return (settings.livingWorld?.bondGrowthMode || "show") !== "off";
}

export function getBondGrowthThreshold(settings, stage = 0) {
  const pace = settings?.livingWorld?.traitEvolutionPace || "standard";
  const base = pace === "slow" ? 140 : pace === "fast" ? 70 : 100;
  return (Number(stage) || 0) >= 4 ? Math.round(base * 1.5) : base;
}

export function extractProtectedPhrases(text = "") {
  const matches = String(text || "").match(/【[^【】]+】/g);
  return matches ? Array.from(new Set(matches)) : [];
}

function stripProtectedPhrases(text = "", baseText = "") {
  let out = String(text || "");
  for (const p of extractProtectedPhrases(baseText)) {
    out = out.split(p).join("");
  }
  return out;
}

function isCoreCardForGrowth(card) {
  if (!card || typeof card !== "object") return false;
  if (card.tierLocked) return card.tier === "core";
  if (card.tier === "core") return true;
  if (card.tier === "minor") return false;
  return card["对主角立场"] === "亲密" && (Number(card.intimateTurns) || 0) >= 3;
}

export function isBondGrowthEligible(card, chatState, name, { settings = null } = {}) {
  if (settings && !isBondGrowthEnabled(settings)) return false;
  if (!card || typeof card !== "object") return false;
  if (card.tracked === false) return false;
  if (card.entityKind === "animal") return false;
  if (name && isDeceased(chatState, name)) return false;
  if (card.bondGrowth?.mode === "lock") return false;
  // In experimental llmFirstMode, bondGrowth is the SOLE automatic relationship outlet for ALL important NPCs (core + normal, excluding minor)
  if (settings?.livingWorld?.llmFirstMode === true) {
    return card.tier !== "minor";
  }
  return isCoreCardForGrowth(card);
}

export function ensureBondGrowth(card) {
  if (!card || typeof card !== "object") return null;
  if (card.bondGrowth && typeof card.bondGrowth === "object") {
    const norm = normalizeBondGrowth(card.bondGrowth);
    if (norm) {
      card.bondGrowth = norm;
      return norm;
    }
  }
  const curText = String(card["关系性质"] || "").trim().slice(0, 80);
  card.bondGrowth = normalizeBondGrowth({
    baseText: curText,
    baseSource: card.bondKindLocked && curText ? "player" : "auto",
    mode: "grow",
    stage: 0,
    pressure: 0,
    direction: "",
    evidence: [],
    lastShiftFloor: -1,
    pendingSinceFloor: -1,
    pendingMissed: 0,
    surfaceLeft: 0,
    lastSurfacedFloor: -1,
    history: [],
    unseen: false
  });
  return card.bondGrowth;
}

export function resetBondGrowthBase(card, newText = "", { source = "player" } = {}) {
  if (!card || typeof card !== "object") return null;
  const clean = String(newText || "").trim().slice(0, 80);
  if (!clean && !card.bondGrowth) return null;
  const keepMode = card.bondGrowth?.mode === "lock" ? "lock" : "grow";
  card.bondGrowth = normalizeBondGrowth({
    baseText: clean,
    baseSource: clean && source === "player" ? "player" : "auto",
    mode: keepMode,
    stage: 0,
    pressure: 0,
    direction: "",
    evidence: [],
    lastShiftFloor: -1,
    pendingSinceFloor: -1,
    pendingMissed: 0,
    surfaceLeft: 0,
    lastSurfacedFloor: -1,
    history: [],
    unseen: false
  });
  return card.bondGrowth;
}

/**
 * Accumulate local zero-token growth pressure for an eligible core NPC.
 * Conflicting direction evidence deducts at 2x; idle turns decay by -4.
 */
export function accumulateBondGrowth(
  chatState,
  name,
  card,
  {
    floorId = 0,
    interactionSignal = "",
    stanceShift = "",
    echoEvents = [],
    newHabit = null,
    newNote = "",
    settings = null
  } = {}
) {
  if (!isBondGrowthEligible(card, chatState, name, { settings })) {
    return { changed: false, pressure: Number(card?.bondGrowth?.pressure) || 0, direction: card?.bondGrowth?.direction || "" };
  }
  const safeFloor = Number.isSafeInteger(Number(floorId)) ? Number(floorId) : 0;
  const signals = [];

  const sig = String(interactionSignal || "").trim();
  if (sig === "心理击穿/彻底折服") {
    signals.push({ dir: "warm", delta: 65, tag: "强转折豁免", note: "心理防线崩塌/彻底折服" });
  } else if (sig === "彻底决裂") {
    signals.push({ dir: "cool", delta: 70, tag: "强转折豁免", note: "彻底决裂翻脸" });
  } else if (WARM_SIGNALS.has(sig)) {
    signals.push({ dir: "warm", delta: 12, tag: sig, note: sig });
  } else if (COOL_SIGNALS.has(sig)) {
    signals.push({ dir: "cool", delta: 14, tag: sig, note: sig });
  } else if (BEND_SIGNALS.has(sig)) {
    signals.push({ dir: "bend", delta: 10, tag: sig, note: sig });
  }

  const shiftStr = String(stanceShift || "").trim();
  if (shiftStr && shiftStr.includes("->")) {
    const [fromSt, toSt] = shiftStr.split("->").map((x) => x.trim());
    const fromIdx = NPC_STANCES.indexOf(fromSt);
    const toIdx = NPC_STANCES.indexOf(toSt);
    if (fromIdx >= 0 && toIdx >= 0 && fromIdx !== toIdx) {
      signals.push({
        dir: toIdx < fromIdx ? "warm" : "cool",
        delta: 30,
        tag: "立场变化",
        note: `对主角立场转为${toSt}`
      });
    }
  }

  if (Array.isArray(echoEvents)) {
    for (const ev of echoEvents) {
      if (!ev || typeof ev !== "object") continue;
      const act = String(ev.action || "").trim().toLowerCase();
      const note = String(ev.text || "").trim().slice(0, 40);
      if (act === "heal" || act === "healed") {
        signals.push({ dir: "warm", delta: 20, tag: "旧印松动", note: note || "解开心底旧结" });
      } else if (act === "deepen") {
        signals.push({ dir: "cool", delta: 20, tag: "旧印加深", note: note || "心底旧印加深" });
      } else if (act === "skew") {
        signals.push({ dir: "bend", delta: 20, tag: "旧印走偏", note: note || "心底旧印偏移" });
      }
    }
  }

  if (newHabit) {
    const hLabel = typeof newHabit === "string" ? newHabit.trim() : String(newHabit.label || "").trim();
    if (hLabel) {
      const hDir = DIARY_WARY_RE.test(hLabel)
        ? "cool"
        : card.bondGrowth?.direction || "warm";
      signals.push({ dir: hDir, delta: 15, tag: "习惯成型", note: hLabel.slice(0, 40) });
    }
  }

  const llmFirstMode = settings?.livingWorld?.llmFirstMode === true;
  const noteList = Array.isArray(newNote) ? newNote : newNote ? [newNote] : [];
  for (const rawN of noteList) {
    const nTxt = typeof rawN === "string" ? rawN.trim() : String(rawN?.text || "").trim();
    if (!nTxt) continue;
    if (DIARY_WARM_RE.test(nTxt)) {
      signals.push({ dir: "warm", delta: 8, tag: "主观小记", note: nTxt.slice(0, 40) });
    } else if (DIARY_WARY_RE.test(nTxt)) {
      signals.push({ dir: "cool", delta: 8, tag: "主观小记", note: nTxt.slice(0, 40) });
    } else if (llmFirstMode) {
      // In llmFirstMode, do NOT drop subtle/cross-genre subjective notes that don't hit modern keyword regexes
      const inferredDir = WARM_SIGNALS.has(sig)
        ? "warm"
        : COOL_SIGNALS.has(sig)
          ? "cool"
          : card.bondGrowth?.direction || "bend";
      signals.push({ dir: inferredDir, delta: 8, tag: "主观小记", note: nTxt.slice(0, 40) });
    }
  }

  if (signals.length === 0) {
    if (!card.bondGrowth) return { changed: false, pressure: 0, direction: "" };
    const bg = ensureBondGrowth(card);
    const nextP = Math.max(0, (Number(bg.pressure) || 0) - 4);
    const changed = nextP !== bg.pressure;
    bg.pressure = nextP;
    if (bg.pressure === 0) bg.direction = "";
    return { changed, pressure: bg.pressure, direction: bg.direction };
  }

  const bg = ensureBondGrowth(card);
  for (const s of signals) {
    if (!bg.direction || bg.pressure <= 0) {
      bg.direction = s.dir;
      bg.pressure = Math.min(200, (Number(bg.pressure) || 0) + s.delta);
    } else if (bg.direction === s.dir) {
      bg.pressure = Math.min(200, (Number(bg.pressure) || 0) + s.delta);
    } else {
      bg.pressure = Math.max(0, (Number(bg.pressure) || 0) - s.delta * 2);
      if (bg.pressure === 0) bg.direction = "";
    }
    const evList = Array.isArray(bg.evidence) ? [...bg.evidence] : [];
    const dup = evList.some((e) => e && e.floor === safeFloor && e.tag === s.tag && e.note === s.note);
    if (!dup) {
      evList.push({ floor: safeFloor, tag: s.tag, note: s.note.slice(0, 48) });
      bg.evidence = evList.slice(-4);
    }
  }

  return { changed: true, pressure: bg.pressure, direction: bg.direction };
}

/**
 * Pick at most 1 eligible core NPC whose accumulated pressure crossed threshold and cooldown elapsed.
 * Strictly read-only: does not mutate chatState.
 */
export function pickBondGrowthCue(
  chatState,
  settings,
  { floorId = 0, inSceneNames = [], isDreamTurn = false, isTinyTimeGap = false, candidateNames = null } = {}
) {
  if (!isBondGrowthEnabled(settings)) return null;
  if (isDreamTurn || isTinyTimeGap) return null;
  const npcs = chatState?.npcs || {};
  const safeFloor = Number.isFinite(Number(floorId)) ? Number(floorId) : 0;
  const inSceneSet = new Set(Array.isArray(inSceneNames) ? inSceneNames : []);
  const candidateSet = Array.isArray(candidateNames) ? new Set(candidateNames) : null;
  const dirTargets = getActiveDirectionTargetNpcs(chatState);
  const directorTargets = getActiveDirectorPlotContext(chatState, { includeMainOnly: true }).targetNpcs;

  // Respect global 1-active-pending constraint: if any eligible NPC already has an unexpired pending cue, do not emit another
  let best = null;
  for (const [name, card] of Object.entries(npcs)) {
    if (candidateSet && !candidateSet.has(name)) continue;
    if (!isBondGrowthEligible(card, chatState, name, { settings })) continue;
    const bg = card.bondGrowth;
    if (!bg) continue;
    if (String(card.playerDirective || "").trim()) continue;
    if (Number(bg.pendingSinceFloor) >= 0) continue;
    if (Number(bg.lastShiftFloor) >= 0 && safeFloor - Number(bg.lastShiftFloor) < BOND_GROWTH_COOLDOWN_FLOORS) {
      continue;
    }
    if (!bg.direction) continue;
    if (isDirectionStanceLocked(chatState, name) && !directorTargets.has(name)) continue;
    const threshold = getBondGrowthThreshold(settings, bg.stage);
    const pressure = Number(bg.pressure) || 0;
    if (pressure < threshold) continue;

    const inScene = inSceneSet.has(name) ? 1 : 0;
    if (
      !best ||
      pressure > best.pressure ||
      (pressure === best.pressure && inScene > best.inScene) ||
      (pressure === best.pressure && inScene === best.inScene && name.localeCompare(best.npc) < 0)
    ) {
      const curText = String(card["关系性质"] || "").trim();
      const recentNotes = (Array.isArray(card["主观小记"]) ? card["主观小记"] : [])
        .slice(-3)
        .map((n) => (typeof n === "string" ? n.trim() : String(n?.text || "").trim()))
        .filter(Boolean);
      best = {
        npc: name,
        stage: (Number(bg.stage) || 0) + 1,
        direction: bg.direction,
        pressure,
        threshold,
        inScene,
        baseText: bg.baseText || curText,
        currentText: curText || bg.baseText || "",
        evidence: Array.isArray(bg.evidence) ? bg.evidence.slice(-4) : [],
        recentNotes,
        alignDirectionHint: Boolean(dirTargets.has(name) || directorTargets.has(name))
      };
    }
  }
  return best;
}

export function markBondGrowthCueSent(card, floorId = 0) {
  if (!card || typeof card !== "object") return;
  const bg = ensureBondGrowth(card);
  const safeFloor = Number.isSafeInteger(Number(floorId)) ? Number(floorId) : 0;
  bg.pendingSinceFloor = safeFloor;
  bg.pendingMissed = 0;
}

export function buildBondGrowthPromptBlock(cueInfo, { llmFirstMode = false } = {}) {
  if (!cueInfo || !cueInfo.npc) return "";
  const dirLabel = BOND_GROWTH_DIR_LABELS[cueInfo.direction] || "演变";
  const evText = (Array.isArray(cueInfo.evidence) ? cueInfo.evidence : [])
    .slice(-3)
    .map((e) => e.note || e.tag)
    .filter(Boolean)
    .join("、") || "近期多次互动积累";
  const recentNotesText = (Array.isArray(cueInfo.recentNotes) ? cueInfo.recentNotes : [])
    .slice(-3)
    .map((x) => `「${x}」`)
    .join(" / ");
  const stageRule =
    (Number(cueInfo.stage) || 1) <= 1
      ? "第1次仅允许微调语气与程度，严禁推翻底稿核心"
      : "可顺势加入新的情感层次，仍严禁推翻底稿核心";
  const protectedList = extractProtectedPhrases(cueInfo.baseText || "");
  const protectedHint = protectedList.length
    ? `，底稿中 ${protectedList.join("、")} 必须一字不改原样保留`
    : "，底稿中【】内原句必须原样保留";
  const alignHint = cueInfo.alignDirectionHint ? "（请与当前大方向/后台导演保持一致）" : "";
  const baseDisplay = cueInfo.baseText || "（尚未确立关系描写）";
  const curDisplay = cueInfo.currentText || baseDisplay;

  if (llmFirstMode) {
    return [
      "【关系悄然演变（唯一关系出口 · 低频结算）】",
      `- ${cueInfo.npc} · 第${cueInfo.stage}次 · 方向[${dirLabel}] · 近期事实依据：${evText}${alignHint}`,
      recentNotesText ? `  近期主观小记：${recentNotesText}` : "",
      `  底稿：「${baseDisplay}」`,
      `  当前：「${curDisplay}」`,
      `请结合以上事实与主观小记，若确有真实推进，在顶层返回 "关系演变":{"${cueInfo.npc}":{"新描述":"≤80字，用一句自然人话把关系往前挪半步，禁套模板词库或一步登天，${stageRule}${protectedHint}","依据":"≤30字，引用正文或小记里的真实事件"}}；若仍不到火候就整段省略。`
    ]
      .filter(Boolean)
      .join("\n");
  }

  return [
    "【关系悄然演变（可选 · 仅下列核心角色）】",
    `- ${cueInfo.npc} · 第${cueInfo.stage}次 · 方向[${dirLabel}] · 近期依据：${evText}${alignHint}`,
    `  底稿：「${baseDisplay}」`,
    `  当前：「${curDisplay}」`,
    `若本轮及近期正文确有支撑，在顶层返回 "关系演变":{"${cueInfo.npc}":{"新描述":"≤80字，${stageRule}${protectedHint}，只写细微而真实的偏移","依据":"≤30字，引用正文里实际发生的事"}}；正文无支撑就整段省略，下次再看。`
  ].join("\n");
}

/**
 * Code-level gatekeeper for incoming "关系演变" from sub-API or arbiter.
 */
export function applyBondGrowthResult(
  chatState,
  name,
  card,
  raw,
  { floorId = 0, proseText = "", settings = null } = {}
) {
  const reject = (reason, detail) => {
    recordDiagnostic({
      kind: "bond-growth",
      status: "skipped",
      tokens: 0,
      detail: `已拦截「${name}」关系演变（${detail}）`
    });
    return { applied: false, reason, detail };
  };

  if (!isBondGrowthEligible(card, chatState, name, { settings })) {
    return reject("ineligible", "非核心角色或已锁定/停用");
  }
  const bg = card.bondGrowth;
  if (!bg || Number(bg.pendingSinceFloor) < 0) {
    return reject("not_pending", "当前未处于待回填演变窗口");
  }

  const safeFloor = Number.isSafeInteger(Number(floorId)) ? Number(floorId) : 0;
  const src = raw && typeof raw === "object" ? raw : {};
  const nextDesc = String(src["新描述"] ?? src.newText ?? src.text ?? "").trim();
  const reasonText = String(src["依据"] ?? src.reason ?? "").trim().slice(0, 40);

  if (!nextDesc) return reject("empty_desc", "缺少新描述");
  if (nextDesc.length > 80) return reject("too_long", `新描述超过80字（${nextDesc.length}字）`);
  const curText = String(card["关系性质"] || "").trim();
  if (nextDesc === curText) return reject("unchanged", "新描述与当前版本完全一致");
  if (!reasonText) return reject("missing_reason", "缺少正文依据");

  // Gate 3: Protected 【...】 phrases from baseText must appear verbatim
  const protectedPhrases = extractProtectedPhrases(bg.baseText || "");
  for (const phrase of protectedPhrases) {
    if (!nextDesc.includes(phrase)) {
      return reject("missing_protected_phrase", `丢失底稿保护词 ${phrase}`);
    }
  }

  // Gate 4: Hard nonRomanticLock always applies; modern prose-keyword regex gates are skipped in experimental llmFirstMode
  const llmFirstMode = settings?.livingWorld?.llmFirstMode === true;
  if (card.nonRomanticLock && isRomanticBondLabel(nextDesc)) {
    return reject("non_romantic_lock", "已锁定非恋爱线，禁止出现恋爱词");
  }
  if (!llmFirstMode) {
    const probeCard = {
      ...card,
      bondKindLocked: false,
      relProfile: card.relProfile ? { ...card.relProfile } : undefined
    };
    const guardRes = reconcileSubApiBondKind(probeCard, nextDesc, {
      interactionSignal: "",
      proseText: String(proseText || ""),
      npcName: name
    });
    if (guardRes.intercepted) {
      return reject(guardRes.reason || "bond_guard", `触发关系门禁（${guardRes.reason}）`);
    }
    const romVal = Number(card.relProfile?.romance) || 0;
    if (
      /(?:恋人|伴侣)/.test(nextDesc) &&
      !isRomanticBondLabel(curText) &&
      romVal < 20 &&
      !EXPLICIT_CONFESSION_OR_COMMIT_RE.test(String(proseText || ""))
    ) {
      return reject("step_cap_to_ambiguous", "正文无明确表白或确认关系证据，禁止直接跳到恋人/伴侣");
    }
    if (
      DARK_SIDE_CUE_RE.test(nextDesc) &&
      !DARK_SIDE_CUE_RE.test(curText) &&
      !DARK_SIDE_CUE_RE.test(bg.baseText || "") &&
      !hasActiveDarkSideForBond(card)
    ) {
      return reject("no_dark_side", "缺乏深羁绊与活跃暗面，禁止写入暗面纠葛描写");
    }
  }

  // Gate 5: Direction consistency
  const strippedNew = stripProtectedPhrases(nextDesc, bg.baseText || "");
  if (bg.direction === "cool") {
    const hasWarm = BOND_ROMANTIC_RE.test(strippedNew) || WARM_GROWTH_CUE_RE.test(strippedNew);
    if (hasWarm && (BOND_ROMANTIC_RE.test(strippedNew) || !COOL_GROWTH_CUE_RE.test(strippedNew))) {
      return reject("direction_mismatch", "降温方向不得出现明显升温/恋爱词");
    }
  } else if (bg.direction === "warm") {
    if (
      COOL_GROWTH_CUE_RE.test(strippedNew) &&
      !COOL_GROWTH_CUE_RE.test(curText) &&
      !WARM_GROWTH_CUE_RE.test(strippedNew)
    ) {
      return reject("direction_mismatch", "升温方向不得写成纯粹降温/敌意描写");
    }
  }

  // Commit accepted growth
  const prevDesc = curText || bg.baseText || "";
  if (!bg.baseText && prevDesc) bg.baseText = prevDesc;
  card["关系性质"] = nextDesc;
  bg.stage = (Number(bg.stage) || 0) + 1;
  bg.pressure = 0;
  bg.direction = "";
  bg.lastShiftFloor = safeFloor;
  bg.pendingSinceFloor = -1;
  bg.pendingMissed = 0;
  bg.surfaceLeft = 2;
  bg.lastSurfacedFloor = -1;
  bg.unseen = true;
  bg.history = [
    ...(Array.isArray(bg.history) ? bg.history : []),
    {
      floor: safeFloor,
      storyTime: String(chatState?.storyTime || "").trim().slice(0, 32),
      from: prevDesc.slice(0, 80),
      to: nextDesc.slice(0, 80),
      reason: reasonText
    }
  ].slice(-5);

  recordDiagnostic({
    kind: "bond-growth",
    status: "ok",
    tokens: 0,
    detail: `「${name}」关系第 ${bg.stage} 次悄悄变化：${prevDesc || "（初设）"} → ${nextDesc}（${reasonText}）`
  });

  return { applied: true, stage: bg.stage, from: prevDesc, to: nextDesc, reason: reasonText };
}

/**
 * Expire pending bond-growth cue after > 2 updates without a valid reply; retains 70% pressure.
 */
export function expireBondGrowthCue(card, floorId = 0) {
  void floorId;
  const bg = card?.bondGrowth;
  if (!bg || Number(bg.pendingSinceFloor) < 0) return { expired: false };
  bg.pendingMissed = (Number(bg.pendingMissed) || 0) + 1;
  if (bg.pendingMissed > 2) {
    bg.pendingSinceFloor = -1;
    bg.pendingMissed = 0;
    bg.pressure = Math.max(0, Math.min(200, Math.round((Number(bg.pressure) || 0) * 0.7)));
    return { expired: true, pressure: bg.pressure };
  }
  return { expired: false, missed: bg.pendingMissed };
}
