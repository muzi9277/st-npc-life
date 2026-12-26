/**
 * NPC Life · 活世界 (by muzi9277 / 木子)
 * 动态面具调制器（Dynamic Mask Modulator）
 * 纯确定性状态机：零 DOM、零网络、零循环依赖。
 */

import {
  BOUNDARY_FEEDBACKS,
  INTIMACY_PACE_MULT,
  MASK_INHIBITION_GATES,
  MASK_VISIBILITIES,
  TENSION_SIGNALS
} from "./constants.js";

function clampInt(n, min, max, fallback = 0) {
  const num = Number(n);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function createDefaultPrivateMask() {
  return {
    facet: "",
    locked: false,
    inhibitionGate: "private",
    arousal: 0,
    cooldown: 0,
    boldness: 0,
    condonedInPublicOrBlindspot: false,
    lastVisibility: "open",
    wasCrossingLastTurn: false,
    needsMaskReset: false,
    prevGateBeforeDrop: ""
  };
}

export function normalizeScenePressure(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const label = String(raw.label ?? raw["标签"] ?? raw["压力"] ?? "").trim().slice(0, 24);
  const triggerFact = String(raw.triggerFact ?? raw["依据"] ?? raw["触发事实"] ?? "").trim().slice(0, 60);
  if (!label || !triggerFact) return null;
  const rawTtl = raw.ttl != null ? Number(raw.ttl) : 2;
  const ttl = Number.isFinite(rawTtl) ? Math.max(0, Math.min(4, Math.round(rawTtl))) : 2;
  if (ttl <= 0) return null;
  const rawSev = String(raw.severity ?? raw["级别"] ?? "").trim().toLowerCase();
  const severity =
    rawSev === "critical" || rawSev === "危急" || rawSev === "高危" || raw["危急"] === true
      ? "critical"
      : "normal";
  return { label, triggerFact, severity, ttl };
}

export function normalizeRelationalStance(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const target = String(raw.target ?? raw["对象"] ?? "").trim().slice(0, 20);
  const stance = String(raw.stance ?? raw["姿态"] ?? raw["态度"] ?? "").trim().slice(0, 24);
  const triggerFact = String(raw.triggerFact ?? raw["依据"] ?? raw["触发事实"] ?? "").trim().slice(0, 60);
  if (!target || !stance || !triggerFact) return null;
  const rawTtl = raw.ttl != null ? Number(raw.ttl) : 2;
  const ttl = Number.isFinite(rawTtl) ? Math.max(0, Math.min(4, Math.round(rawTtl))) : 2;
  if (ttl <= 0) return null;
  return { target, stance, triggerFact, ttl };
}

export function normalizePrivateMask(raw) {
  const base = createDefaultPrivateMask();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const gate = String(raw.inhibitionGate || "private").trim().toLowerCase();
  const lastVis = String(raw.lastVisibility || "open").trim().toLowerCase();
  const prevGate = String(raw.prevGateBeforeDrop || "").trim().toLowerCase();
  return {
    facet: String(raw.facet || "").trim().slice(0, 60),
    locked: Boolean(raw.locked),
    inhibitionGate: MASK_INHIBITION_GATES.includes(gate) ? gate : "private",
    arousal: clampInt(raw.arousal, 0, 100, 0),
    cooldown: clampInt(raw.cooldown, 0, 10, 0),
    boldness: clampInt(raw.boldness, 0, 12, 0),
    condonedInPublicOrBlindspot: Boolean(raw.condonedInPublicOrBlindspot),
    lastVisibility: MASK_VISIBILITIES.includes(lastVis) ? lastVis : "open",
    wasCrossingLastTurn: Boolean(raw.wasCrossingLastTurn),
    needsMaskReset: Boolean(raw.needsMaskReset),
    prevGateBeforeDrop: MASK_INHIBITION_GATES.includes(prevGate) ? prevGate : ""
  };
}

export function getTraitEvolutionPaceConfig(pace = "standard") {
  if (pace === "slow") return { progressMult: 0.7, toBlindspot: 4, toOpen: 8 };
  if (pace === "fast") return { progressMult: 1.5, toBlindspot: 2, toOpen: 4 };
  return { progressMult: 1.0, toBlindspot: 3, toOpen: 6 };
}

export function getIntimacyPaceMultiplier(pace = "normal") {
  return INTIMACY_PACE_MULT[pace] ?? 1.0;
}

export function getArousalTier(arousal = 0) {
  const a = clampInt(arousal, 0, 100, 0);
  if (a >= 85) return { tier: 3, label: "冲动压过克制", uiLabel: "临界" };
  if (a >= 65) return { tier: 2, label: "明显暗示 / 半推半就", uiLabel: "升温" };
  if (a >= 40) return { tier: 1, label: "微醺试探", uiLabel: "升温" };
  return { tier: 0, label: "平静", uiLabel: "平静" };
}

export function doesGatePassVisibility(gate = "private", visibility = "open") {
  if (gate === "open") return true;
  if (gate === "blindspot") return visibility === "blindspot" || visibility === "private";
  return visibility === "private";
}

export function normalizeVisibility(raw, sceneStateMode = "") {
  const s = String(raw || "").trim().toLowerCase();
  if (MASK_VISIBILITIES.includes(s)) return s;
  if (/^(独处|私密|密室|无人|卧室独处)$/.test(s)) return "private";
  if (/^(盲区|半遮掩|视线死角|角落|遮挡)$/.test(s)) return "blindspot";
  if (/^(公开|公共|人多|大厅|街头)$/.test(s)) return "open";
  return sceneStateMode === "intimate_or_sleep" ? "private" : "open";
}

/**
 * Update global scene pressure & target-bound relational stance with 2-turn TTL decay.
 * Incoming objects MUST include triggerFact to take effect (prevents hallucinated jitter).
 */
export function stepPressureAndStance(card, incomingPressure = null, incomingStance = null) {
  if (!card || typeof card !== "object") return { pressureChanged: false, stanceChanged: false };
  let pressureChanged = false;
  let stanceChanged = false;

  const nextP = incomingPressure
    ? normalizeScenePressure({ ...incomingPressure, ttl: 2 })
    : null;
  if (nextP) {
    card.scenePressure = nextP;
    pressureChanged = true;
  } else if (card.scenePressure) {
    const curP = normalizeScenePressure(card.scenePressure);
    if (!curP || curP.ttl <= 1) {
      card.scenePressure = null;
    } else {
      card.scenePressure = { ...curP, ttl: curP.ttl - 1 };
    }
    pressureChanged = true;
  } else {
    card.scenePressure = null;
  }

  const nextS = incomingStance
    ? normalizeRelationalStance({ ...incomingStance, ttl: 2 })
    : null;
  if (nextS) {
    card.relationalStance = nextS;
    stanceChanged = true;
  } else if (card.relationalStance) {
    const curS = normalizeRelationalStance(card.relationalStance);
    if (!curS || curS.ttl <= 1) {
      card.relationalStance = null;
    } else {
      card.relationalStance = { ...curS, ttl: curS.ttl - 1 };
    }
    stanceChanged = true;
  } else {
    card.relationalStance = null;
  }

  return { pressureChanged, stanceChanged };
}

/**
 * Deterministic private-mask / arousal / dynamic inhibition-gate state machine.
 */
export function stepPrivateMask(
  card,
  {
    settings = null,
    visibility = "open",
    tensionSignal = "none",
    boundaryFeedback = "",
    incomingFacet = "",
    isHighBond = false,
    isAnimal = false,
    dreamMode = false
  } = {}
) {
  if (!card || typeof card !== "object") return { active: false, crossing: false };
  const pm = normalizePrivateMask(card.privateMask);
  card.privateMask = pm;

  if (dreamMode || isAnimal || settings?.livingWorld?.privateFacetEnabled === false) {
    pm.needsMaskReset = false;
    return { active: false, crossing: false, needsMaskReset: false, arousal: pm.arousal, gate: pm.inhibitionGate };
  }

  const cleanFacet = String(incomingFacet || "").trim().slice(0, 60);
  if (!pm.locked && cleanFacet && !/^(无|没有|暂无|略|空)$/i.test(cleanFacet)) {
    pm.facet = cleanFacet;
  }

  const vis = normalizeVisibility(visibility);
  const rawSig = String(tensionSignal || "none").trim().toLowerCase();
  const sig = TENSION_SIGNALS.includes(rawSig) ? rawSig : "none";
  const rawFb = String(boundaryFeedback || "").trim().toLowerCase();
  const fb = BOUNDARY_FEEDBACKS.includes(rawFb) ? rawFb : "";

  const wasCrossing = Boolean(pm.wasCrossingLastTurn);
  const prevVis = pm.lastVisibility;
  const inCooldown = pm.cooldown > 0;
  if (inCooldown) {
    pm.cooldown = Math.max(0, pm.cooldown - 1);
  }

  const isCritical = card.scenePressure?.severity === "critical";
  const mult = getIntimacyPaceMultiplier(settings?.livingWorld?.intimacyPace || "normal");

  if (isCritical) {
    pm.arousal = Math.max(0, pm.arousal - 20);
  } else if (sig === "released") {
    pm.arousal = 0;
    pm.cooldown = 6;
  } else if (sig === "rejected") {
    pm.arousal = Math.min(pm.arousal, 15);
    pm.cooldown = 3;
  } else if (sig === "cooldown") {
    pm.arousal = Math.max(0, pm.arousal - 25);
  } else if (sig === "mild") {
    if (!inCooldown) pm.arousal = clampInt(pm.arousal + Math.round(18 * mult), 0, 100, 0);
  } else if (sig === "strong") {
    if (!inCooldown) pm.arousal = clampInt(pm.arousal + Math.round(32 * mult), 0, 100, 0);
  } else if (sig === "opportunity") {
    if (!inCooldown && (vis === "private" || vis === "blindspot")) {
      pm.arousal = clampInt(pm.arousal + Math.round(35 * mult), 0, 100, 0);
    }
  } else {
    // sig === "none"
    if (isHighBond && vis === "private" && !isCritical && !inCooldown) {
      pm.arousal = clampInt(pm.arousal + 8, 0, 100, 0);
    } else {
      pm.arousal = Math.max(0, pm.arousal - 12);
    }
  }

  const paceCfg = getTraitEvolutionPaceConfig(settings?.livingWorld?.traitEvolutionPace || "standard");
  if (wasCrossing && fb) {
    if (fb === "unnoticed") {
      pm.boldness = clampInt(pm.boldness + 1, 0, 12, 0);
    } else if (fb === "condoned") {
      pm.boldness = clampInt(pm.boldness + 2, 0, 12, 0);
      if (prevVis === "blindspot" || prevVis === "open" || vis === "blindspot" || vis === "open") {
        pm.condonedInPublicOrBlindspot = true;
      }
    } else if (fb === "reprimanded") {
      pm.boldness = clampInt(pm.boldness - 2, 0, 12, 0);
      if (
        pm.prevGateBeforeDrop &&
        ((pm.inhibitionGate === "blindspot" && pm.boldness < paceCfg.toBlindspot) ||
          (pm.inhibitionGate === "open" && pm.boldness < paceCfg.toOpen))
      ) {
        pm.inhibitionGate = pm.prevGateBeforeDrop;
        pm.prevGateBeforeDrop = "";
      }
    }

    if (fb !== "reprimanded") {
      if (pm.inhibitionGate === "private" && pm.boldness >= paceCfg.toBlindspot) {
        pm.prevGateBeforeDrop = "private";
        pm.inhibitionGate = "blindspot";
      } else if (
        pm.inhibitionGate === "blindspot" &&
        pm.boldness >= paceCfg.toOpen &&
        pm.condonedInPublicOrBlindspot
      ) {
        pm.prevGateBeforeDrop = "blindspot";
        pm.inhibitionGate = "open";
      }
    }
  }

  const gatePasses = doesGatePassVisibility(pm.inhibitionGate, vis);
  const crossingNow =
    !isCritical &&
    !inCooldown &&
    sig !== "released" &&
    sig !== "rejected" &&
    gatePasses &&
    pm.arousal >= 40;

  // Strictly 1-turn mask reset flag when retreating from crossing to open OR right after release
  pm.needsMaskReset = false;
  if (pm.inhibitionGate !== "open" && wasCrossing && (vis === "open" || sig === "released")) {
    pm.needsMaskReset = true;
  }

  pm.wasCrossingLastTurn = crossingNow;
  pm.lastVisibility = vis;

  return {
    active: true,
    crossing: crossingNow,
    needsMaskReset: pm.needsMaskReset,
    arousal: pm.arousal,
    gate: pm.inhibitionGate,
    boldness: pm.boldness
  };
}

/**
 * Resolve AT MOST ONE highest-priority Depth 1 modulator directive for an in-scene NPC:
 * 1. critical scenePressure (priority 98)
 * 2. private/blindspot/open dark-facet crossing (priority 93)
 * 3. mask reset (priority 91)
 * 4. normal scenePressure (81) -> relationalStance (79) -> wavering habit (77)
 */
export function resolveNpcMaskDirective(
  name,
  card,
  settings = null,
  { visibility = "", sceneStateMode = "", isAnimal = false } = {}
) {
  if (!card || typeof card !== "object") return null;
  const sp = normalizeScenePressure(card.scenePressure);
  if (sp && sp.severity === "critical") {
    return {
      kind: "pressure_critical",
      priority: 98,
      text: `- [极端高压] ${name}（${sp.label}｜依据：${sp.triggerFact}）：保留原有性格底色，但在高压下出现变形（强撑、判断失误或生理僵硬），严禁抹除原设变模板人。`
    };
  }

  const privateEnabled = settings?.livingWorld?.privateFacetEnabled !== false;
  const pm = normalizePrivateMask(card.privateMask);
  const effectiveVis = normalizeVisibility(visibility || pm.lastVisibility, sceneStateMode);

  if (
    privateEnabled &&
    !isAnimal &&
    pm.cooldown === 0 &&
    pm.arousal >= 40 &&
    doesGatePassVisibility(pm.inhibitionGate, effectiveVis)
  ) {
    const tierInfo = getArousalTier(pm.arousal);
    const facetNote = pm.facet ? `隐秘暗面「${pm.facet}」` : "压在底下的真实冲动与欲望";
    const tierGuide =
      tierInfo.tier === 3
        ? "三档（冲动压过克制，主动实质推进，但仍保留自身性格腔调与手段）"
        : tierInfo.tier === 2
          ? "二档（明显暗示/半推半就，试探越界边缘）"
          : "一档（微醺试探，留有进退余地）";
    if (effectiveVis === "blindspot" && pm.inhibitionGate === "blindspot") {
      return {
        kind: "blindspot_crossing",
        priority: 93,
        text: `- [盲区试探 · 半遮掩] ${name}（${tierInfo.label}）：表面维持日常体面，暗中借视线死角释放${facetNote}——${tierGuide}；刻画随时可能被发现的紧绷与隐秘兴奋，旁人视线转回立刻伪装，禁止写成模板化发情。`
      };
    }
    return {
      kind: "private_crossing",
      priority: 93,
      text: `- [暗面浮现 · 刹车松开] ${name}（${tierInfo.label}）：由${facetNote}主导——${tierGuide}；务必贴合原本性格底色自然推进，禁止写成千篇一律的模板发情。`
    };
  }

  if (privateEnabled && !isAnimal && pm.needsMaskReset) {
    return {
      kind: "mask_reset",
      priority: 91,
      text: `- [面具复位] ${name}：已回到公开场合/事态收束，立刻恢复日常表象，对外表现得仿佛刚才的一切只是正常公事或从未发生。`
    };
  }

  if (sp) {
    return {
      kind: "pressure_normal",
      priority: 83,
      text: `- [处境压力] ${name}（${sp.label}｜依据：${sp.triggerFact}）：保留性格底色，语气与节奏自然透出这份外压带来的紧绷或疲态。`
    };
  }

  const rs = normalizeRelationalStance(card.relationalStance);
  if (rs) {
    return {
      kind: "relational_stance",
      priority: 82,
      text: `- [对人姿态] ${name} 仅对「${rs.target}」呈「${rs.stance}」（依据：${rs.triggerFact}）；对其他在场角色仍维持常态，切勿串台。`
    };
  }

  const wavering = (Array.isArray(card.habits) ? card.habits : []).find(
    (h) => h && h.stage === "wavering" && h.label
  );
  if (wavering) {
    return {
      kind: "habit_wavering",
      priority: 81,
      text: `- [演化动摇] ${name} 正处于「${wavering.label}」的动摇拉扯期：旧惯性仍在，新倾向已在冒头，自然写出这种犹豫与反差。`
    };
  }

  return null;
}

/**
 * Concise, low-saturation capsule descriptors for NPC card top status bar (empty when idle = 0 space).
 */
export function getActiveMaskCapsules(card, settings = null) {
  if (!card || typeof card !== "object") return [];
  const out = [];
  const sp = normalizeScenePressure(card.scenePressure);
  if (sp) {
    out.push({
      kind: "pressure",
      label: sp.severity === "critical" ? `高压·${sp.label}` : `处境·${sp.label}`,
      tone: sp.severity === "critical" ? "critical" : "pressure"
    });
  }
  const rs = normalizeRelationalStance(card.relationalStance);
  if (rs) {
    out.push({
      kind: "stance",
      label: `对${rs.target}·${rs.stance}`,
      tone: "stance"
    });
  }
  if (settings?.livingWorld?.privateFacetEnabled !== false && card.entityKind !== "animal") {
    const pm = normalizePrivateMask(card.privateMask);
    if (pm.needsMaskReset) {
      out.push({ kind: "reset", label: "面具复位", tone: "reset" });
    } else if (pm.wasCrossingLastTurn && pm.arousal >= 40) {
      out.push({
        kind: "arousal",
        label: pm.inhibitionGate === "blindspot" && pm.lastVisibility === "blindspot" ? "盲区试探" : "暗面浮现",
        tone: "facet"
      });
    } else if (pm.cooldown === 0 && pm.arousal >= 40) {
      out.push({
        kind: "arousal",
        label: pm.arousal >= 85 ? "张力临界" : "暗面升温",
        tone: "facet"
      });
    }
  }
  return out;
}
