/**
 * NPC Life · 活世界 — Structured Interaction Signal + Code-Led Relationship Engine
 * Sub-API returns a compact semantic enum ("互动信号"); local code handles cumulative axes,
 * cross-system fusion (promises / delayed echoes / diary), and anti-sycophancy stance hysteresis.
 */

import {
  NPC_BOND_KINDS,
  NPC_INTERACTION_SIGNALS,
  NPC_REL_POOL_DARK,
  NPC_REL_POOL_ROMANTIC,
  NPC_STANCES
} from "./constants.js";
import { fastHash, textMentionsNpc } from "./text.js";

export const BOND_ROMANTIC_RE =
  /(恋人|伴侣|妻子|太太|老婆|丈夫|老公|未婚妻|未婚夫|女友|男友|爱人|暗恋|爱慕|倾心|心悦|暧昧|情愫|心动|恋心)/;
const ROMANTIC_LABEL_EXACT = new Set([...NPC_REL_POOL_ROMANTIC, "暧昧恋人"]);
const DARK_LABEL_EXACT = new Set(NPC_REL_POOL_DARK);
export const DARK_SIDE_CUE_RE = /(占有|控制欲|偏执|病态|病娇|依存|执念|执着|缺乏安全感|独占|监视|扭曲|囚禁|不放手|强迫)/;
const EXPLICIT_ROMANCE_PROSE_RE =
  /(?:调情|撩拨|暧昧|亲吻|接吻|吻住|吻了|吻上|轻吻|深吻|表白|告白|喜欢你|爱你|心悦|成为恋人|确认关系|在一起吧|做我(?:的)?(?:女友|男友|恋人|伴侣|妻子|丈夫)|恋人|伴侣|吃醋|醋意|拥吻|十指相扣|贴耳|耳鬓厮磨|床第|温存|缠绵|占有欲|心动|情愫|相拥而眠|同床|求婚|结婚)/;
export const EXPLICIT_CONFESSION_OR_COMMIT_RE =
  /(?:表白|告白|确认关系|成为恋人|在一起|做我(?:的)?(?:女友|男友|恋人|伴侣|妻子|丈夫)|求婚|结婚|互诉衷肠|两情相悦)/;

/**
 * Check whether a relationship label belongs to the strong romantic pool (or legacy 暧昧恋人 / spouse terms).
 */
export function isRomanticBondLabel(label) {
  const clean = String(label || "").trim();
  if (!clean) return false;
  if (ROMANTIC_LABEL_EXACT.has(clean)) return true;
  return BOND_ROMANTIC_RE.test(clean);
}

/**
 * Check whether a relationship label belongs to the dark-side coupled specialty pool.
 */
export function isDarkBondLabel(label) {
  const clean = String(label || "").trim();
  return Boolean(clean && DARK_LABEL_EXACT.has(clean));
}

/**
 * Dark-side specialty labels require BOTH an active dark side AND meaningful bond depth.
 */
export function hasActiveDarkSideForBond(card) {
  if (!card || typeof card !== "object") return false;
  const rp = card.relProfile && typeof card.relProfile === "object" ? card.relProfile : {};
  const deepBond =
    (Number(card.bondScore) || 0) >= 25 ||
    (Number(rp.trust) || 0) >= 20 ||
    (Number(card.privateMask?.arousal) || 0) >= 35 ||
    (Number(rp.seenTurns) || 0) >= 2;
  if (!deepBond) return false;
  if (String(card.privateMask?.facet || "").trim()) return true;
  if (DARK_SIDE_CUE_RE.test(String(card.backstageTendencyHint || ""))) return true;
  if (DARK_SIDE_CUE_RE.test(`${card["身份锚点"] || ""} ${card["心事"] || ""}`)) return true;
  if (Array.isArray(card.habits) && card.habits.some((h) => h && DARK_SIDE_CUE_RE.test(String(h.label || "")))) {
    return true;
  }
  return false;
}

/**
 * Gender-neutral prose evidence gate for entering the romantic pool or increasing relProfile.romance.
 */
export function hasExplicitRomanceProseEvidence(proseText = "", npcName = "", aliases = []) {
  const text = String(proseText || "").trim();
  if (!text) return false;
  if (!EXPLICIT_ROMANCE_PROSE_RE.test(text)) return false;
  if (!npcName) return true;
  return textMentionsNpc(text, npcName, aliases);
}

/**
 * Choose a fitting non-romantic weak-directional high-bond label (Pool ①).
 */
export function pickWeakHighBondLabel(card) {
  if (!card || typeof card !== "object") return "熟人";
  const rp = card.relProfile && typeof card.relProfile === "object" ? card.relProfile : {};
  const tru = Number(rp.trust) || 0;
  const cam = Number(rp.camaraderie) || 0;
  const bond = Number(card.bondScore) || 0;
  const anchor = String(card["身份锚点"] || "");
  if (BOND_MENTOR_FAM_RE.test(anchor)) return "师徒情";
  if (cam >= 38 && tru >= 35) return "过命交情";
  if (cam >= 24 && tru >= 20) return "挚友";
  if (tru >= 24 || bond >= 40) return "信赖";
  if (tru >= 12 || bond >= 20) return "亲近感";
  return "熟人";
}

/**
 * Code-level guard when sub-API proposes a new "关系性质" label.
 * Enforces nonRomanticLock, explicit romantic prose evidence, step-capping to 暧昧, and dark-side gate.
 */
export function reconcileSubApiBondKind(
  card,
  proposedRaw,
  { interactionSignal = "", proseText = "", npcName = "" } = {}
) {
  const proposed = String(proposedRaw || "").trim().slice(0, 80);
  const prev = String(card?.["关系性质"] || "").trim();
  if (!card || !proposed) return { label: prev, intercepted: false, reason: "" };
  if (card.bondKindLocked) return { label: prev, intercepted: false, reason: "user_locked" };

  if (card.nonRomanticLock && isRomanticBondLabel(proposed)) {
    const safeLabel = prev && !isRomanticBondLabel(prev) ? prev : pickWeakHighBondLabel(card);
    card["关系性质"] = safeLabel;
    return { label: safeLabel, intercepted: true, reason: "non_romantic_lock" };
  }

  if (isRomanticBondLabel(proposed)) {
    const rp = card.relProfile && typeof card.relProfile === "object" ? card.relProfile : {};
    const rom = Number(rp.romance) || 0;
    const prevWasRomantic = isRomanticBondLabel(prev);
    const hasProseEvidence = hasExplicitRomanceProseEvidence(proseText, npcName, card.aliases);
    const allowNoProseLegacy = !String(proseText || "").trim() && interactionSignal === "亲密升温";

    if (!prevWasRomantic && rom < 20 && !hasProseEvidence && !allowNoProseLegacy) {
      const safeLabel = prev && !isRomanticBondLabel(prev) ? prev : pickWeakHighBondLabel(card);
      card["关系性质"] = safeLabel;
      return { label: safeLabel, intercepted: true, reason: "no_romance_evidence" };
    }

    if (
      (proposed === "恋人" || proposed === "伴侣") &&
      !prevWasRomantic &&
      rom < 20 &&
      !EXPLICIT_CONFESSION_OR_COMMIT_RE.test(String(proseText || ""))
    ) {
      card["关系性质"] = "暧昧";
      return { label: "暧昧", intercepted: true, reason: "step_cap_to_ambiguous" };
    }
  }

  if (isDarkBondLabel(proposed) && !hasActiveDarkSideForBond(card)) {
    const safeLabel = prev && !isDarkBondLabel(prev) ? prev : pickWeakHighBondLabel(card);
    card["关系性质"] = safeLabel;
    return { label: safeLabel, intercepted: true, reason: "no_dark_side" };
  }

  card["关系性质"] = proposed;
  return { label: proposed, intercepted: false, reason: "" };
}
const BOND_PLAYER_SUB_RE =
  /(?:主角(?:的|麾下|身边)(?:随从|部下|手下|下属|护卫|侍卫|亲卫|管家|女仆|弟子|跟班|门客|亲信)|(?:效忠|归顺|归降|追随|听命于|认)主角|贴身(?:随从|侍卫|护卫|丫鬟|女仆|管家))/;
const BOND_COOP_RE = /(合作|同路|临时搭档|交易伙伴|共同目标|利益一致)/;
const BOND_MENTOR_FAM_RE =
  /(师父|师尊|导师|老师|长辈|父亲|母亲|爸爸|妈妈|姐姐|哥哥|妹妹|弟弟|兄长|家人|亲人|叔父|姑姑|义父|义母)/;
const BOND_FRIEND_RE =
  /(挚友|死党|好友|战友|搭档|同袍|兄弟|闺蜜|伙伴|同伴|队友|同学|同事)/;

export const DIARY_WARM_RE = /(感激|可靠|放心|顺眼|喜欢|在乎|真好|护着|仗义|信任|帮了我|值得托付|暖心|动心|牵挂)/;
export const DIARY_WARY_RE = /(防备|提防|记仇|可恨|利用|虚伪|靠不住|别有用心|算计|怨恨|厌恶|讨厌|警惕|怀恨)/;

function clamp100(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function pushEvidenceTag(rp, tag) {
  const clean = String(tag || "").trim().slice(0, 12);
  if (!clean) return;
  const list = Array.isArray(rp.evidenceTags) ? rp.evidenceTags.filter((t) => t !== clean) : [];
  list.unshift(clean);
  rp.evidenceTags = list.slice(0, 4);
}

/**
 * Normalize sub-API "互动信号" enum (or short semantic alias) into a canonical signal or "".
 */
export function normalizeInteractionSignal(raw) {
  const clean = String(raw || "").trim();
  if (!clean || /^(无|未变|没有|普通|日常|暂无|none|neutral|null)$/i.test(clean)) return "";
  if (NPC_INTERACTION_SIGNALS.includes(clean)) return clean;
  if (/(心理击穿|彻底折服|防线崩塌|心理防线崩塌|彻底臣服|彻底屈服|完全折服|生死相托|死心塌地)/.test(clean)) {
    return "心理击穿/彻底折服";
  }
  if (/(彻底决裂|彻底翻脸|不死不休|反目成仇|恩断义绝|撕破脸决裂)/.test(clean)) {
    return "彻底决裂";
  }
  if (/(冲突|敌对|背叛|交恶|翻脸|敌意|威胁|决裂|撕破脸)/.test(clean)) return "冲突敌对";
  if (/(拒斥|冷淡|疏离|拒绝|推开|冷漠|回避|厌烦)/.test(clean)) return "冷淡拒斥";
  if (/(亲密|升温|暧昧|心动|告白|表白|亲吻|依偎|情愫)/.test(clean)) return "亲密升温";
  if (/(归顺|效忠|臣服|认主|归降|顺从|听命|叩拜)/.test(clean)) return "正式归顺";
  if (/(并肩|相助|互助|救命|挡刀|掩护|同袍|默契|联手击退)/.test(clean)) return "并肩相助";
  if (/(照拂|关怀|关心|温情|照顾|护短|师长|安抚|宽慰)/.test(clean)) return "照拂关怀";
  if (/(合作|同路|同行|联手|搭档|共事|交易)/.test(clean)) return "暂且合作";
  if (/(缓和|破冰|和解|道歉|偿情|致谢|原谅|冰释)/.test(clean)) return "缓和破冰";
  return "";
}

export function sanitizeRelProfile(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const tags = Array.isArray(src.evidenceTags)
    ? Array.from(new Set(src.evidenceTags.map((t) => String(t || "").trim().slice(0, 12)).filter(Boolean))).slice(0, 4)
    : [];
  return {
    trust: clamp100(src.trust),
    romance: clamp100(src.romance),
    camaraderie: clamp100(src.camaraderie),
    deference: clamp100(src.deference),
    tension: clamp100(src.tension),
    seenTurns: Math.max(0, Math.min(999, Math.round(Number(src.seenTurns) || 0))),
    evidenceTags: tags,
    syncedPromiseSig: String(src.syncedPromiseSig || "").trim().slice(0, 32),
    syncedEchoSig: String(src.syncedEchoSig || "").trim().slice(0, 64),
    syncedNoteSig: String(src.syncedNoteSig || "").trim().slice(0, 32)
  };
}

/**
 * Lazily bootstrap a 5-axis relationship profile from legacy card fields so existing saves work seamlessly.
 * Anchor seeds stay strictly gentle (<= 16) so they give a head start without overriding explicit user/sub-API choices.
 */
export function ensureRelProfile(card) {
  if (!card || typeof card !== "object") return sanitizeRelProfile({});
  if (card.relProfile && typeof card.relProfile === "object") {
    card.relProfile = sanitizeRelProfile(card.relProfile);
    return card.relProfile;
  }
  const anchor = `${card["身份锚点"] || ""} ${card["心事"] || ""}`;
  const stance = String(card["对主角立场"] || "").trim();
  const bondKind = String(card["关系性质"] || "").trim();
  const bond = clamp100(card.bondScore);
  const host = clamp100(card.hostilityScore);
  const it = Math.max(0, Math.round(Number(card.intimateTurns) || 0));

  const rp = sanitizeRelProfile({});
  if (stance === "亲密") rp.trust = Math.max(rp.trust, 24);
  else if (stance === "友善") rp.trust = Math.max(rp.trust, 14);
  else if (stance === "戒备") rp.tension = Math.max(rp.tension, 26);
  else if (stance === "敌对") rp.tension = Math.max(rp.tension, 55);

  if (host > 0) rp.tension = Math.max(rp.tension, Math.min(85, host));

  if (card.nonRomanticLock) {
    rp.romance = 0;
  } else if (isRomanticBondLabel(bondKind) || BOND_ROMANTIC_RE.test(anchor)) {
    rp.romance = Math.max(rp.romance, 12);
  } else if (bondKind === "随从部下" || BOND_PLAYER_SUB_RE.test(anchor)) {
    rp.deference = Math.max(rp.deference, 12);
  } else if (bondKind === "挚友同袍" || BOND_FRIEND_RE.test(anchor)) {
    rp.camaraderie = Math.max(rp.camaraderie, 12);
  } else if (bondKind === "师长亲人" || BOND_MENTOR_FAM_RE.test(anchor)) {
    rp.trust = Math.max(rp.trust, 16);
  }

  const isNonRomanticKind =
    Boolean(card.nonRomanticLock) ||
    bondKind === "挚友同袍" ||
    bondKind === "随从部下" ||
    bondKind === "师长亲人" ||
    bondKind === "合作同路" ||
    BOND_PLAYER_SUB_RE.test(anchor) ||
    BOND_MENTOR_FAM_RE.test(anchor);
  if (it >= 2 && !isNonRomanticKind && stance !== "敌对" && stance !== "戒备") {
    rp.romance = Math.max(rp.romance, Math.min(48, it * 10));
  }
  if (bond >= 24 && rp.trust < 18 && stance !== "敌对") {
    rp.trust = 18;
  }

  card.relProfile = rp;
  return rp;
}

function isStanceManuallyLockedRecently(card, currentFloor) {
  if (!card || typeof card !== "object") return false;
  const editedAt = Number(card.userEditedAtFloor);
  if (!Number.isSafeInteger(editedAt) || editedAt < 0) return false;
  const delta = (Number.isFinite(Number(currentFloor)) ? Number(currentFloor) : 0) - editedAt;
  if (delta < -1 || delta > 10) return false;
  const fields = Array.isArray(card.userEditedFields) ? card.userEditedFields : [];
  return fields.includes("对主角立场");
}

/**
 * Resolve NPC relationship kind (manual lock > accumulated behavioral axes > sub-API tag > anchor fallback).
 */
export function resolveNpcBondKindSmart(card) {
  if (!card || typeof card !== "object") return "";
  const explicitRaw = String(card["关系性质"] || "").trim();
  const explicit = card.nonRomanticLock && isRomanticBondLabel(explicitRaw) ? "" : explicitRaw;
  if (card.bondKindLocked && explicit) return explicit;

  const anchorBlob = `${card["身份锚点"] || ""} ${card["心事"] || ""}`;
  const stance = String(card["对主角立场"] || "").trim();
  const rp = card.relProfile && typeof card.relProfile === "object" ? card.relProfile : null;

  if (explicit && !NPC_BOND_KINDS.includes(explicit)) {
    return explicit;
  }

  if (rp) {
    const rom = card.nonRomanticLock ? 0 : (Number(rp.romance) || 0);
    const cam = Number(rp.camaraderie) || 0;
    const def = Number(rp.deference) || 0;
    const tru = Number(rp.trust) || 0;
    const ten = Number(rp.tension) || 0;
    const seen = Number(rp.seenTurns) || 0;
    const tags = Array.isArray(rp.evidenceTags) ? rp.evidenceTags : [];
    const hasFormalOath = tags.includes("正式归顺");
    const hasCoopTag = tags.includes("暂且合作");

    if (!card.nonRomanticLock && rom >= 22 && rom >= cam - 4 && rom >= def - 4 && stance !== "敌对") {
      return explicit && isRomanticBondLabel(explicit) ? explicit : "暧昧恋人";
    }
    if (
      def >= 22 &&
      (BOND_PLAYER_SUB_RE.test(anchorBlob) || def > cam + 6) &&
      (hasFormalOath || seen >= 2)
    ) {
      return "随从部下";
    }
    if (BOND_MENTOR_FAM_RE.test(anchorBlob) && rom < 28 && (tru >= 18 || cam >= 14)) {
      return "师长亲人";
    }
    if (cam >= 18 && tru >= 16 && rom < 20) {
      return "挚友同袍";
    }
    if (hasCoopTag || (tru >= 6 && ten >= 18 && def < 22 && rom < 18 && cam < 18)) {
      return "合作同路";
    }
  }

  // Soft fallback to sub-API tag (guard premature 随从部下 on guarded 1st-meeting NPCs)
  if (explicit) {
    const isPrematureSub =
      explicit === "随从部下" &&
      !BOND_PLAYER_SUB_RE.test(anchorBlob) &&
      (stance === "戒备" || stance === "敌对") &&
      (!rp || ((Number(rp.seenTurns) || 0) <= 1 && !(rp.evidenceTags || []).includes("正式归顺") && (Number(rp.deference) || 0) < 22));
    if (!isPrematureSub) return explicit;
    return "合作同路";
  }

  if (BOND_PLAYER_SUB_RE.test(anchorBlob)) return "随从部下";
  if (!card.nonRomanticLock && BOND_ROMANTIC_RE.test(anchorBlob)) return "暧昧恋人";
  if (BOND_MENTOR_FAM_RE.test(anchorBlob)) return "师长亲人";
  if (BOND_FRIEND_RE.test(anchorBlob)) return "挚友同袍";
  if (BOND_COOP_RE.test(anchorBlob)) return "合作同路";

  if (!card.nonRomanticLock && (Number(card.intimateTurns) || 0) >= 2 && stance === "亲密") {
    return "暧昧恋人";
  }
  return "";
}

/**
 * Produce a concise, 100% factual plain-Chinese relationship nuance readout (zero acting stereotypes).
 */
export function describeRelationshipNuance(card) {
  if (!card || typeof card !== "object") return { label: "", reason: "" };
  const rp = card.relProfile && typeof card.relProfile === "object" ? card.relProfile : ensureRelProfile({ ...card });
  const tru = Number(rp.trust) || 0;
  const rom = Number(rp.romance) || 0;
  const cam = Number(rp.camaraderie) || 0;
  const def = Number(rp.deference) || 0;
  const ten = Number(rp.tension) || 0;
  const seen = Number(rp.seenTurns) || 0;
  const tags = Array.isArray(rp.evidenceTags) ? rp.evidenceTags : [];
  const hasFormalOath = tags.includes("正式归顺");
  const hasCoop = tags.includes("暂且合作");

  let label = "";
  if (ten >= 35 && def >= 22 && (hasFormalOath || seen >= 2)) label = "面上听命、心里留防";
  else if (ten >= 35 && rom >= 22) label = "拉扯试探、爱恨交织";
  else if (ten >= 35 && tru >= 24) label = "戒心未消但渐生信任";
  else if (ten >= 20 && hasCoop) label = "暂且合作、仍存戒心";
  else if (rom >= 36 && tru >= 25 && ten < 20) label = "情意笃定、彼此交心";
  else if (tru >= 40 && cam >= 28 && ten < 20) label = "并肩过命、信任深厚";
  else if (def >= 28 && tru >= 22 && ten < 20) label = "忠心追随、敬重有加";
  else if (tru >= 26 && ten < 15) label = "信赖有加";
  else if (ten >= 45 && tru < 15) label = "敌意深重、高度防备";
  else if (ten >= 22 && ten < 45 && tru < 20) label = "心存顾虑、尚在观察";

  const reason = tags.length ? `依据：${tags.slice(0, 3).join("、")}` : "依据：档案底色与相处积累";
  return { label, reason };
}

/**
 * Apply sub-API structured interaction signal + promises + causal echoes + diary notes into card.relProfile,
 * and organically nudge stance when accumulated evidence is decisive.
 */
export function updateNpcRelationshipProfile(
  chatState,
  name,
  card,
  {
    inScene = false,
    currentFloor = 0,
    effectiveStance = "中立",
    interactionSignal = "",
    proseText = "",
    llmFirstMode = false,
    followProseRelation = false
  } = {}
) {
  if (!card || typeof card !== "object") return null;
  const rp = ensureRelProfile(card);
  if (card.nonRomanticLock) {
    rp.romance = 0;
    card.intimateTurns = 0;
  }
  const prevStance = card["对主角立场"] || effectiveStance;
  const sig = inScene ? normalizeInteractionSignal(interactionSignal) : "";

  // 1. Sub-API structured interaction signal (ONLY for in-scene NPCs, zero bystander splash!)
  if (inScene) {
    rp.seenTurns = Math.min(999, (Number(rp.seenTurns) || 0) + 1);
    const anchorBlob = `${card["身份锚点"] || ""} ${card["关系性质"] || ""}`;
    const isPlatonicOrKin =
      Boolean(card.nonRomanticLock) ||
      card["关系性质"] === "挚友同袍" ||
      card["关系性质"] === "师长亲人" ||
      BOND_MENTOR_FAM_RE.test(anchorBlob);
    const proseProvided = Boolean(String(proseText || "").trim());
    const hasProseRomance = hasExplicitRomanceProseEvidence(proseText, name, card.aliases);
    const gateBlockedByProse =
      !llmFirstMode && proseProvided && !isRomanticBondLabel(card["关系性质"]) && rp.romance < 18 && !hasProseRomance;

    if (sig === "亲密升温" && effectiveStance !== "敌对") {
      if ((isPlatonicOrKin && !BOND_ROMANTIC_RE.test(anchorBlob)) || card.nonRomanticLock || gateBlockedByProse) {
        rp.trust = clamp100(rp.trust + 8);
        rp.camaraderie = clamp100(rp.camaraderie + 6);
        card.bondScore = clamp100((Number(card.bondScore) || 0) + 6);
        pushEvidenceTag(rp, "温情亲近");
      } else {
        rp.romance = clamp100(rp.romance + 16);
        rp.trust = clamp100(rp.trust + 4);
        rp.tension = clamp100(rp.tension - 4);
        card.bondScore = clamp100((Number(card.bondScore) || 0) + 10);
        card.intimateTurns = (Number(card.intimateTurns) || 0) + 1;
        pushEvidenceTag(rp, "亲密互动");
      }
    } else if (sig === "并肩相助" && effectiveStance !== "敌对") {
      rp.camaraderie = clamp100(rp.camaraderie + 14);
      rp.trust = clamp100(rp.trust + 10);
      rp.tension = clamp100(rp.tension - 5);
      card.bondScore = clamp100((Number(card.bondScore) || 0) + 8);
      pushEvidenceTag(rp, "并肩相助");
    } else if (sig === "照拂关怀" && effectiveStance !== "敌对") {
      rp.trust = clamp100(rp.trust + 8);
      rp.camaraderie = clamp100(rp.camaraderie + 6);
      card.bondScore = clamp100((Number(card.bondScore) || 0) + 6);
      pushEvidenceTag(rp, "照拂关怀");
    } else if (sig === "暂且合作") {
      rp.trust = clamp100(rp.trust + 6);
      rp.camaraderie = clamp100(rp.camaraderie + 6);
      if (effectiveStance !== "敌对") {
        card.bondScore = clamp100((Number(card.bondScore) || 0) + 4);
      }
      pushEvidenceTag(rp, "暂且合作");
    } else if (sig === "正式归顺") {
      rp.deference = clamp100(rp.deference + 22);
      if (effectiveStance !== "敌对") {
        rp.trust = clamp100(rp.trust + 6);
        card.bondScore = clamp100((Number(card.bondScore) || 0) + 6);
      }
      pushEvidenceTag(rp, "正式归顺");
    } else if (sig === "缓和破冰") {
      rp.trust = clamp100(rp.trust + 10);
      rp.tension = clamp100(rp.tension - 10);
      pushEvidenceTag(rp, "破冰偿情");
    } else if (sig === "冷淡拒斥") {
      rp.tension = clamp100(rp.tension + 6);
      rp.romance = clamp100(rp.romance - 4);
      pushEvidenceTag(rp, "冷淡疏离");
    } else if (sig === "心理击穿/彻底折服") {
      rp.trust = clamp100(rp.trust + 24);
      rp.deference = clamp100(rp.deference + 20);
      rp.tension = clamp100(rp.tension - 35);
      card.bondScore = clamp100((Number(card.bondScore) || 0) + 18);
      card.hostilityScore = clamp100((Number(card.hostilityScore) || 0) - 30);
      pushEvidenceTag(rp, "防线崩塌");
    } else if (sig === "彻底决裂") {
      rp.tension = clamp100(rp.tension + 45);
      rp.trust = clamp100(rp.trust - 30);
      rp.romance = clamp100(rp.romance - 20);
      card.hostilityScore = clamp100((Number(card.hostilityScore) || 0) + 30);
      pushEvidenceTag(rp, "彻底决裂");
    } else if (sig === "冲突敌对") {
      rp.tension = clamp100(rp.tension + 16);
      rp.trust = clamp100(rp.trust - 12);
      rp.romance = clamp100(rp.romance - 6);
      card.hostilityScore = clamp100((Number(card.hostilityScore) || 0) + 10);
      pushEvidenceTag(rp, "正面冲突");
    } else if (effectiveStance !== "敌对" && effectiveStance !== "戒备") {
      // Pure peaceful hanging out: gentle passive bond cap at 20 (preserves P5 coworker cap) & mild cooling of light tension
      const curBond = Number(card.bondScore) || 0;
      if (curBond < 20) {
        card.bondScore = Math.min(20, curBond + 4);
      }
      if (rp.tension > 0 && rp.tension < 45) {
        rp.tension = clamp100(rp.tension - 2);
      }
    }
  }

  // 2. Cross-System Fusion A: Promises ledger (未完成事项) — deduped by completed/void counts
  const promises = Array.isArray(card["未完成事项"]) ? card["未完成事项"] : [];
  const doneCount = promises.filter((p) => p && p["状态"] === "已完成").length;
  const voidCount = promises.filter((p) => p && p["状态"] === "已作废").length;
  const promSig = `${doneCount}|${voidCount}`;
  if (promSig !== rp.syncedPromiseSig) {
    const [prevDone, prevVoid] = rp.syncedPromiseSig
      ? rp.syncedPromiseSig.split("|").map((n) => Math.max(0, Number(n) || 0))
      : [0, 0];
    const doneDelta = Math.max(0, doneCount - prevDone);
    const voidDelta = Math.max(0, voidCount - prevVoid);
    if (doneDelta > 0) {
      rp.trust = clamp100(rp.trust + 12 * doneDelta);
      rp.camaraderie = clamp100(rp.camaraderie + 4 * doneDelta);
      rp.tension = clamp100(rp.tension - 5 * doneDelta);
      pushEvidenceTag(rp, "履约守信");
    }
    if (voidDelta > 0) {
      rp.trust = clamp100(rp.trust - 12 * voidDelta);
      rp.tension = clamp100(rp.tension + 10 * voidDelta);
      pushEvidenceTag(rp, "失约食言");
    }
    rp.syncedPromiseSig = promSig;
  }

  // 3. Cross-System Fusion B: Delayed Causal Echoes (world.echoes) — trauma floor & healing release
  const myEchoes = (chatState?.world?.echoes || []).filter(
    (e) => e && e.kind === "npc" && e.owner === name
  );
  const echoSig = myEchoes
    .map((e) => `${e.id}:${e.stage}`)
    .sort()
    .join("|")
    .slice(0, 64);
  if (echoSig !== rp.syncedEchoSig) {
    const hasActiveTrauma = myEchoes.some((e) => e.stage === "ripe" || e.stage === "surfaced");
    const newlyHealed = myEchoes.some(
      (e) => e.stage === "healed" && !rp.syncedEchoSig.includes(`${e.id}:healed`)
    );
    if (hasActiveTrauma && rp.tension < 28) {
      rp.tension = 28;
      pushEvidenceTag(rp, "心存旧印");
    }
    if (newlyHealed) {
      rp.tension = clamp100(rp.tension - 15);
      rp.trust = clamp100(rp.trust + 12);
      pushEvidenceTag(rp, "旧印渐愈");
    }
    rp.syncedEchoSig = echoSig;
  }

  // 4. Cross-System Fusion C: Subjective Diary polarity (主观小记) — deduped by latest note hash
  const notes = Array.isArray(card["主观小记"]) ? card["主观小记"] : [];
  if (notes.length) {
    const latest = notes[notes.length - 1];
    const nText = String(latest?.text || latest || "").trim();
    if (nText) {
      const nSig = fastHash(nText);
      if (nSig !== rp.syncedNoteSig) {
        if (DIARY_WARM_RE.test(nText)) rp.trust = clamp100(rp.trust + 4);
        if (DIARY_WARY_RE.test(nText)) rp.tension = clamp100(rp.tension + 6);
        rp.syncedNoteSig = nSig;
      }
    }
  }

  // 5. Organic Code-Led Stance Nudge (respects manual edits; skipped in followProseRelation; in llmFirstMode acts strictly as hostile/wary brake pad)
  if (!followProseRelation && !isStanceManuallyLockedRecently(card, currentFloor)) {
    const curStance = NPC_STANCES.includes(card["对主角立场"]) ? card["对主角立场"] : "";
    let nudged = "";
    if (curStance === "中立" || !curStance) {
      if (!llmFirstMode && (rp.trust >= 24 || rp.camaraderie >= 24 || rp.romance >= 20 || rp.deference >= 24) && rp.tension < 18) {
        nudged = "友善";
      } else if (rp.tension >= 42 && rp.trust < 18) {
        nudged = "戒备";
      }
    } else if (curStance === "友善") {
      if (!llmFirstMode && rp.trust >= 40 && (rp.romance >= 30 || rp.camaraderie >= 36 || rp.deference >= 36) && rp.tension < 15) {
        nudged = "亲密";
      } else if (rp.tension >= 42 && rp.trust < 18) {
        nudged = "戒备";
      }
    } else if (curStance === "戒备") {
      if (!llmFirstMode && rp.trust >= 32 && rp.tension < 20) {
        nudged = "中立";
      } else if (rp.tension >= 65 && rp.trust < 10) {
        nudged = "敌对";
      }
    }
    if (nudged && nudged !== curStance) {
      card["对主角立场"] = nudged;
      card.stanceShiftHint = `${prevStance}->${nudged}`;
    }
  }

  return { relProfile: rp, interactionSignal: sig };
}

/**
 * Reconcile a sub-API's proposed stance against manual-edit locks, accumulated behavioral profile, and 2-turn hostile hysteresis.
 */
export function reconcileSubApiStance(
  card,
  proposedStance,
  currentFloor = 0,
  { allowDirectiveShift = false, allowBreakthroughExempt = false, bypassAllGuards = false } = {}
) {
  if (!card || typeof card !== "object") return;
  const nextStance = String(proposedStance || "").trim();
  if (!NPC_STANCES.includes(nextStance)) return;
  if (!allowDirectiveShift && isStanceManuallyLockedRecently(card, currentFloor)) return;

  const rp = card.relProfile && typeof card.relProfile === "object" ? card.relProfile : null;
  const prevStance = card["对主角立场"] || "";
  const curIdx = NPC_STANCES.indexOf(card["对主角立场"]);
  const nextIdx = NPC_STANCES.indexOf(nextStance);

  if (curIdx === -1 || allowDirectiveShift || allowBreakthroughExempt || bypassAllGuards) {
    card["对主角立场"] = nextStance;
    delete card.stanceSoftenStreak;
  } else if (nextIdx > curIdx) {
    // Worsening applies immediately
    card["对主角立场"] = nextStance;
    delete card.stanceSoftenStreak;
  } else if (nextIdx < curIdx) {
    // Softening clamps to 1 step max; hostile requires 2-turn streak unless strong reconciliation evidence exists
    const curStance = NPC_STANCES[curIdx];
    const clampedTarget = NPC_STANCES[curIdx - 1];
    if (curStance === "敌对") {
      const strongReconcile = Boolean(rp && rp.trust >= 34 && rp.tension < 30);
      const streak = (Number(card.stanceSoftenStreak) || 0) + 1;
      if (streak >= 2 || strongReconcile) {
        card["对主角立场"] = clampedTarget;
        delete card.stanceSoftenStreak;
      } else {
        card.stanceSoftenStreak = streak;
      }
    } else if (curStance === "中立" && nextStance === "亲密") {
      card["对主角立场"] = "友善";
      delete card.stanceSoftenStreak;
    } else if (curStance === "友善" && nextStance === "亲密") {
      if (rp && rp.tension >= 28 && rp.trust < 25) {
        // Hold at 友善 while tension is still elevated
      } else {
        card["对主角立场"] = clampedTarget;
        delete card.stanceSoftenStreak;
      }
    } else {
      card["对主角立场"] = clampedTarget;
      delete card.stanceSoftenStreak;
    }
  } else {
    delete card.stanceSoftenStreak;
  }

  if (card["对主角立场"] && prevStance && card["对主角立场"] !== prevStance) {
    card.stanceShiftHint = `${prevStance}->${card["对主角立场"]}`;
  }
}
