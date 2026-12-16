/**
 * NPC Life · 活世界 — Evidence-Driven Local Relationship Engine
 * Code-first behavioral relationship tracking & attribution (0 extra sub-API calls; prompts act only as soft fallback).
 */

import { NPC_BOND_KINDS, NPC_STANCES } from "./constants.js";
import { fastHash } from "./text.js";

const BOND_ROMANTIC_RE =
  /(恋人|伴侣|妻子|太太|老婆|丈夫|老公|未婚妻|女友|男友|爱人|暗恋|爱慕|倾心|心悦|暧昧|情愫|心动)/;
const BOND_PLAYER_SUB_RE =
  /(?:主角(?:的|麾下|身边)(?:随从|部下|手下|下属|护卫|侍卫|亲卫|管家|女仆|弟子|跟班|门客|亲信)|(?:效忠|归顺|归降|追随|听命于|认)主角|贴身(?:随从|侍卫|护卫|丫鬟|女仆|管家))/;
const BOND_COOP_RE = /(合作|同路|临时搭档|交易伙伴|共同目标|利益一致)/;
const BOND_MENTOR_FAM_RE =
  /(师父|师尊|导师|老师|长辈|父亲|母亲|爸爸|妈妈|姐姐|哥哥|妹妹|弟弟|兄长|家人|亲人|叔父|姑姑|义父|义母)/;
const BOND_FRIEND_RE =
  /(挚友|死党|好友|战友|搭档|同袍|兄弟|闺蜜|伙伴|同伴|队友|同学|同事)/;

const COMBAT_CONTEXT_RE =
  /(交手|拔刀|挥剑|攻击|刺杀|偷袭|打斗|厮杀|搏斗|格挡|剑气|拳脚|刀刃|武器|怪物|魔物|击飞|压制|制伏|擒拿|锁喉|搏杀|敌军|敌人|反击|格斗)/;
const REJECTION_NEG_RE =
  /(推开|甩开|拒绝|躲开|避开|冷冷抽回|厌恶|滚开|别碰我|并不爱|没有兴趣|只是利用|冷哼|不领情|扇了一巴掌|打掉.{0,4}手|不想理|绝不低头|岂会听你)/;
const ROMANCE_STRONG_RE =
  /(亲吻|拥吻|轻吻|吻了|吻住|吻上|亲了|耳鬓厮磨|温存|缠绵|同床|同眠|告白|表白|爱意|倾心|爱慕|情愫|心动|十指相扣|靠在怀里|依偎|相拥|爱抚|调情|亲昵|脸红心跳|含情脉脉)/;
const ROMANCE_SOFT_RE =
  /(拥抱|抱紧|怀里|牵手|贴近|撒娇|吃醋|占有欲|心疼|轻抚|摸头|靠在肩上|牵起.{0,4}手)/;
const CAMARADERIE_RE =
  /(并肩|掩护|挡刀|挡下|救了|相救|救命|托付|把后背交给|信任|配合默契|一起扛|联手|共患难|拉了一把|护在身后|帮了大忙|解围|雪中送炭|肝胆相照|兄弟|哥们|战友|搭档|一起喝酒|碰杯|勾肩搭背)/;
const COOP_GOAL_RE =
  /(暂时合作|临时合作|统一目标|目标一致|达成一致|暂且同行|互相配合|按计划|先合作|共同目标|各取所需|暂时听.{0,4}安排|先按.{0,4}说的|一起查|合作一次|暂且联手|同行一段|联手对付)/;
const DEFERENCE_OATH_RE =
  /(单膝跪|叩拜|俯首称臣|自称属下|属下遵命|属下领命|愿效犬马|誓死效忠|正式归顺|正式归降|认主|拜见主|主公|主上|少主|鞍前马后|甘愿追随)/;
const DEFERENCE_SOFT_RE =
  /(听令|遵命|领命|行礼|拱手|鞠躬|听从吩咐|请罪|护主|效忠|归顺|归降)/;
const MENTOR_KIN_RE =
  /(教导|指点|传授|叮嘱|嘱咐|管教|照顾周全|操心|挂念|护短|家常|像家人|视如己出)/;
const RECONCILE_RE =
  /(道歉|赔罪|和解|原谅|冰释|挺身而出|信守承诺|说到做到|坦诚相告|交心|致谢|感激|欠.{0,4}人情|还清|不再追究)/;
const HOSTILE_TARGETED_RE =
  /(拔刀相向|挥剑砍|刺杀|暗算|下毒|背叛|出卖|威胁|逼问|怒斥|翻脸|结仇|抢夺|截杀|追杀|冷笑嘲讽|恶狠狠|陷阱|扇耳光|敌意|杀意|决裂|恨意|冲.{0,6}砍|朝.{0,6}刺)/;
const INTERPERSONAL_BETRAYAL_RE =
  /(背叛|出卖|翻脸|决裂|逼问|威胁|下毒|暗算|杀意|敌意|怒斥|恶狠狠|扇耳光|冷笑嘲讽|刺向你|砍向你|拔刀相向)/;

const DIARY_WARM_RE = /(感激|可靠|放心|顺眼|喜欢|在乎|真好|护着|仗义|信任|帮了我|值得托付|暖心|动心|牵挂)/;
const DIARY_WARY_RE = /(防备|提防|记仇|可恨|利用|虚伪|靠不住|别有用心|算计|怨恨|厌恶|讨厌|警惕|怀恨)/;
const PRONOUN_CONT_RE = /(她|他|对方|那人|此人)/;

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
 * Anchor seeds stay strictly gentle (<= 12) so they give a head start without overriding explicit user/sub-API choices.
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

  if (bondKind === "暧昧恋人" || BOND_ROMANTIC_RE.test(anchor)) {
    rp.romance = Math.max(rp.romance, 12);
  } else if (bondKind === "随从部下" || BOND_PLAYER_SUB_RE.test(anchor)) {
    rp.deference = Math.max(rp.deference, 12);
  } else if (bondKind === "挚友同袍" || BOND_FRIEND_RE.test(anchor)) {
    rp.camaraderie = Math.max(rp.camaraderie, 12);
  } else if (bondKind === "师长亲人" || BOND_MENTOR_FAM_RE.test(anchor)) {
    rp.trust = Math.max(rp.trust, 16);
  }

  // Only carry legacy intimateTurns into romance if the NPC is NOT explicitly platonic/subordinate/kin/coop
  const isNonRomanticKind =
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

function escapeRegExp(s) {
  return String(s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildTermsForNpc(name, card) {
  const set = new Set();
  const clean = String(name || "").trim();
  if (clean) set.add(clean);
  for (const al of Array.isArray(card?.aliases) ? card.aliases : []) {
    const a = String(al || "").trim();
    if (a.length >= 2) set.add(a);
  }
  return Array.from(set).sort((a, b) => b.length - a.length);
}

function hasAnyTerm(text, terms) {
  if (!text || !terms.length) return false;
  return terms.some((t) => text.includes(t));
}

function extractLocalWindows(clause, selfTerms, otherTerms, radius = 18) {
  const chunks = [];
  for (const term of selfTerms) {
    let idx = clause.indexOf(term);
    while (idx !== -1) {
      let start = Math.max(0, idx - radius);
      let end = Math.min(clause.length, idx + term.length + radius);
      // Clip window if another NPC's name appears closer on either side
      for (const ot of otherTerms) {
        const prevOther = clause.lastIndexOf(ot, idx - 1);
        if (prevOther !== -1 && prevOther + ot.length > start) {
          start = prevOther + ot.length;
        }
        const nextOther = clause.indexOf(ot, idx + term.length);
        if (nextOther !== -1 && nextOther < end) {
          end = nextOther;
        }
      }
      const slice = clause.slice(start, end).trim();
      if (slice) chunks.push(slice);
      idx = clause.indexOf(term, idx + term.length);
    }
  }
  return chunks;
}

/**
 * Clause-level targeted interaction attribution so kissing Alice never splashes romance onto bystander Bob,
 * and combat/rejection clauses never trigger false romantic scoring.
 */
export function analyzeTurnInteractionsForNpc({
  sceneText = "",
  narrativeText = "",
  latestUserText = "",
  npcName = "",
  card = null,
  inSceneNames = [],
  allNpcs = {},
  stance = "中立"
} = {}) {
  const out = {
    romanceStrong: false,
    romanceSoft: false,
    camaraderie: false,
    cooperation: false,
    deferenceOath: false,
    deferenceSoft: false,
    warmCare: false,
    reconcile: false,
    hostile: false,
    explicitBetrayal: false,
    rejected: false,
    attributedClauses: 0
  };
  const narStr = String(narrativeText || "").trim();
  const usrStr = String(latestUserText || "").trim();
  const cleanText = String(sceneText || [narStr, usrStr].filter(Boolean).join("\n")).trim();
  if (!cleanText || !npcName) return out;

  const selfTerms = buildTermsForNpc(npcName, card);
  const otherTerms = [];
  for (const other of inSceneNames || []) {
    if (!other || other === npcName) continue;
    otherTerms.push(...buildTermsForNpc(other, allNpcs?.[other]));
  }
  const isMultiNpc = (inSceneNames || []).filter((n) => n && n !== npcName).length > 0;

  const extractAttributed = (rawSource) => {
    const src = String(rawSource || "").trim();
    if (!src) return [];
    const rawSentences = src
      .split(/[。！？!?\n；;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const segs = [];
    let prevOwnedBySelf = false;

    for (const sent of rawSentences) {
      const mentionsSelf = hasAnyTerm(sent, selfTerms);
      const mentionsOther = hasAnyTerm(sent, otherTerms);

      if (!isMultiNpc) {
        segs.push(sent);
        prevOwnedBySelf = true;
        continue;
      }

      if (mentionsSelf && !mentionsOther) {
        segs.push(sent);
        prevOwnedBySelf = true;
        continue;
      }

      if (mentionsSelf && mentionsOther) {
        const subClauses = sent
          .split(/[，,]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        let subOwnerSelf = false;
        for (const sub of subClauses) {
          const subSelf = hasAnyTerm(sub, selfTerms);
          const subOther = hasAnyTerm(sub, otherTerms);
          if (subSelf && !subOther) {
            segs.push(sub);
            subOwnerSelf = true;
          } else if (subSelf && subOther) {
            const wins = extractLocalWindows(sub, selfTerms, otherTerms, 16);
            for (const w of wins) segs.push(w);
            subOwnerSelf = false;
          } else if (!subSelf && !subOther && subOwnerSelf && PRONOUN_CONT_RE.test(sub)) {
            segs.push(sub);
          } else {
            subOwnerSelf = false;
          }
        }
        prevOwnedBySelf = subOwnerSelf;
        continue;
      }

      if (!mentionsSelf && !mentionsOther) {
        if (prevOwnedBySelf && PRONOUN_CONT_RE.test(sent)) {
          segs.push(sent);
        } else {
          prevOwnedBySelf = false;
        }
        continue;
      }

      prevOwnedBySelf = false;
    }
    return segs;
  };

  // Deference MUST come strictly from the NPC's own narrative actions/words — NEVER from a dominant protagonist's orders in latestUserText!
  const npcOwnedSource = narStr || (usrStr ? "" : cleanText);
  const npcActionSegs = extractAttributed(npcOwnedSource);
  const userSegs = usrStr ? extractAttributed(usrStr) : [];
  const attributedSegments = [...npcActionSegs, ...userSegs];

  out.attributedClauses = attributedSegments.length;
  if (!attributedSegments.length) return out;

  const anchorBlob = `${card?.["身份锚点"] || ""} ${card?.["关系性质"] || ""}`;
  const isPlatonicOrKin =
    card?.["关系性质"] === "挚友同袍" ||
    card?.["关系性质"] === "师长亲人" ||
    BOND_MENTOR_FAM_RE.test(anchorBlob) ||
    BOND_FRIEND_RE.test(anchorBlob);

  for (const seg of attributedSegments) {
    const inCombat = COMBAT_CONTEXT_RE.test(seg);
    const isRejected = REJECTION_NEG_RE.test(seg);
    if (isRejected) out.rejected = true;

    if (!inCombat && !isRejected) {
      if (ROMANCE_STRONG_RE.test(seg)) {
        out.romanceStrong = true;
      } else if (ROMANCE_SOFT_RE.test(seg)) {
        if (isPlatonicOrKin) out.warmCare = true;
        else out.romanceSoft = true;
      }
    }

    if (COOP_GOAL_RE.test(seg)) out.cooperation = true;
    if (CAMARADERIE_RE.test(seg)) out.camaraderie = true;
    if (MENTOR_KIN_RE.test(seg)) out.warmCare = true;
    if (RECONCILE_RE.test(seg)) out.reconcile = true;

    if (HOSTILE_TARGETED_RE.test(seg)) {
      const explicitBetray = INTERPERSONAL_BETRAYAL_RE.test(seg);
      if (explicitBetray) out.explicitBetrayal = true;
      if (stance === "敌对" || stance === "戒备" || explicitBetray) {
        if (!out.camaraderie || explicitBetray) {
          out.hostile = true;
        }
      }
    }
  }

  // Evaluate deference ONLY on NPC-owned narrative segments (and suppress soft deference if it's purely temporary cooperation or rejection)
  for (const seg of npcActionSegs) {
    if (REJECTION_NEG_RE.test(seg)) continue;
    if (DEFERENCE_OATH_RE.test(seg)) {
      out.deferenceOath = true;
    } else if (!COOP_GOAL_RE.test(seg) && DEFERENCE_SOFT_RE.test(seg)) {
      out.deferenceSoft = true;
    }
  }

  return out;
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
 * Resolve NPC relationship kind purely code-first (manual lock > real behavioral vector > sub-API fallback > anchor fallback).
 */
export function resolveNpcBondKindSmart(card) {
  if (!card || typeof card !== "object") return "";
  const explicit = NPC_BOND_KINDS.includes(card["关系性质"]) ? card["关系性质"] : "";
  if (card.bondKindLocked && explicit) return explicit;

  const anchorBlob = `${card["身份锚点"] || ""} ${card["心事"] || ""}`;
  const stance = String(card["对主角立场"] || "").trim();
  const rp = card.relProfile && typeof card.relProfile === "object" ? card.relProfile : null;

  if (rp) {
    const rom = Number(rp.romance) || 0;
    const cam = Number(rp.camaraderie) || 0;
    const def = Number(rp.deference) || 0;
    const tru = Number(rp.trust) || 0;
    const ten = Number(rp.tension) || 0;
    const seen = Number(rp.seenTurns) || 0;
    const tags = Array.isArray(rp.evidenceTags) ? rp.evidenceTags : [];
    const hasFormalOath = tags.includes("正式归顺");
    const hasCoopTag = tags.includes("暂且合作");

    if (rom >= 22 && rom >= cam - 4 && rom >= def - 4 && stance !== "敌对") {
      return "暧昧恋人";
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

  // Soft fallback to sub-API tag before generic anchor guessing
  // Guard: ignore premature sub-API "随从部下" on a 1st-meeting guarded NPC with no formal oath or explicit player-sub anchor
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
  if (BOND_ROMANTIC_RE.test(anchorBlob)) return "暧昧恋人";
  if (BOND_MENTOR_FAM_RE.test(anchorBlob)) return "师长亲人";
  if (BOND_FRIEND_RE.test(anchorBlob)) return "挚友同袍";
  if (BOND_COOP_RE.test(anchorBlob)) return "合作同路";

  // Only infer 暧昧恋人 from legacy intimateTurns if stance is explicitly 亲密 (no bystander false positives!)
  if ((Number(card.intimateTurns) || 0) >= 2 && stance === "亲密") {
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
 * Fuse targeted turn interactions + promises + causal echoes + diary notes into card.relProfile,
 * and organically nudge stance when code evidence is decisive (even if sub-API omitted stance).
 */
export function updateNpcRelationshipProfile(
  chatState,
  name,
  card,
  {
    inScene = false,
    inSceneNames = [],
    sceneText = "",
    narrativeText = "",
    latestUserText = "",
    currentFloor = 0,
    effectiveStance = "中立",
    effectiveBond = 0
  } = {}
) {
  if (!card || typeof card !== "object") return null;
  const rp = ensureRelProfile(card);
  const prevStance = card["对主角立场"] || effectiveStance;

  // 1. Targeted turn interaction evidence (ONLY for in-scene NPCs, zero bystander splash!)
  let turnSignals = null;
  if (inScene) {
    rp.seenTurns = Math.min(999, (Number(rp.seenTurns) || 0) + 1);
    turnSignals = analyzeTurnInteractionsForNpc({
      sceneText,
      narrativeText,
      latestUserText,
      npcName: name,
      card,
      inSceneNames,
      allNpcs: chatState?.npcs || {},
      stance: effectiveStance
    });

    const anyAction =
      turnSignals.romanceStrong ||
      turnSignals.romanceSoft ||
      turnSignals.camaraderie ||
      turnSignals.cooperation ||
      turnSignals.deferenceOath ||
      turnSignals.deferenceSoft ||
      turnSignals.warmCare ||
      turnSignals.reconcile ||
      turnSignals.hostile ||
      turnSignals.rejected;

    if (turnSignals.romanceStrong && effectiveStance !== "敌对") {
      rp.romance = clamp100(rp.romance + 16);
      rp.trust = clamp100(rp.trust + 4);
      rp.tension = clamp100(rp.tension - 4);
      card.bondScore = clamp100((Number(card.bondScore) || 0) + 10);
      card.intimateTurns = (Number(card.intimateTurns) || 0) + 1;
      pushEvidenceTag(rp, "亲密互动");
    } else if (turnSignals.romanceSoft && effectiveStance !== "敌对") {
      rp.romance = clamp100(rp.romance + 8);
      rp.trust = clamp100(rp.trust + 3);
      card.bondScore = clamp100((Number(card.bondScore) || 0) + 6);
      if (rp.romance >= 22) {
        card.intimateTurns = (Number(card.intimateTurns) || 0) + 1;
      }
      pushEvidenceTag(rp, "温情亲近");
    }

    if (turnSignals.cooperation && !turnSignals.deferenceOath) {
      rp.trust = clamp100(rp.trust + 6);
      rp.camaraderie = clamp100(rp.camaraderie + 6);
      if (effectiveStance !== "敌对") {
        card.bondScore = clamp100((Number(card.bondScore) || 0) + 4);
      }
      pushEvidenceTag(rp, "暂且合作");
    }

    if (turnSignals.camaraderie && effectiveStance !== "敌对") {
      rp.camaraderie = clamp100(rp.camaraderie + 14);
      rp.trust = clamp100(rp.trust + 10);
      rp.tension = clamp100(rp.tension - 5);
      card.bondScore = clamp100((Number(card.bondScore) || 0) + 8);
      pushEvidenceTag(rp, "并肩相助");
    }

    if (turnSignals.deferenceOath) {
      rp.deference = clamp100(rp.deference + 22);
      if (effectiveStance !== "敌对") {
        rp.trust = clamp100(rp.trust + 6);
        card.bondScore = clamp100((Number(card.bondScore) || 0) + 6);
      }
      pushEvidenceTag(rp, "正式归顺");
    } else if (turnSignals.deferenceSoft) {
      rp.deference = clamp100(rp.deference + 8);
      if (effectiveStance !== "敌对") {
        rp.trust = clamp100(rp.trust + 3);
        card.bondScore = clamp100((Number(card.bondScore) || 0) + 3);
      }
      pushEvidenceTag(rp, "敬重礼遇");
    }

    if (turnSignals.warmCare && effectiveStance !== "敌对") {
      rp.trust = clamp100(rp.trust + 8);
      rp.camaraderie = clamp100(rp.camaraderie + 6);
      card.bondScore = clamp100((Number(card.bondScore) || 0) + 6);
      pushEvidenceTag(rp, "照拂关怀");
    }

    if (turnSignals.reconcile) {
      rp.trust = clamp100(rp.trust + 10);
      rp.tension = clamp100(rp.tension - 10);
      pushEvidenceTag(rp, "破冰偿情");
    }

    if (turnSignals.hostile) {
      if (
        effectiveStance === "敌对" ||
        effectiveStance === "戒备" ||
        (effectiveStance === "中立" && effectiveBond < 24) ||
        turnSignals.explicitBetrayal
      ) {
        rp.tension = clamp100(rp.tension + 16);
        rp.trust = clamp100(rp.trust - 12);
        rp.romance = clamp100(rp.romance - 6);
        card.hostilityScore = clamp100((Number(card.hostilityScore) || 0) + 10);
        pushEvidenceTag(rp, "正面冲突");
      }
    }

    if (turnSignals.rejected) {
      rp.tension = clamp100(rp.tension + 6);
      rp.romance = clamp100(rp.romance - 4);
    }

    // Pure peaceful hanging out: gentle passive bond cap at 20 (preserves P5 coworker cap) & mild cooling of light tension
    if (!anyAction && effectiveStance !== "敌对" && effectiveStance !== "戒备") {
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

  // 5. Organic Code-Led Stance Nudge (works even when cheap sub-API forgets to return 对主角立场; strictly respects manual edits)
  if (!isStanceManuallyLockedRecently(card, currentFloor)) {
    const curStance = NPC_STANCES.includes(card["对主角立场"]) ? card["对主角立场"] : "";
    let nudged = "";
    if (curStance === "中立" || !curStance) {
      if ((rp.trust >= 24 || rp.camaraderie >= 24 || rp.romance >= 20 || rp.deference >= 24) && rp.tension < 18) {
        nudged = "友善";
      } else if (rp.tension >= 42 && rp.trust < 18) {
        nudged = "戒备";
      }
    } else if (curStance === "友善") {
      if (rp.trust >= 40 && (rp.romance >= 30 || rp.camaraderie >= 36 || rp.deference >= 36) && rp.tension < 15) {
        nudged = "亲密";
      } else if (rp.tension >= 42 && rp.trust < 18) {
        nudged = "戒备";
      }
    } else if (curStance === "戒备") {
      if (rp.trust >= 32 && rp.tension < 20) {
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

  return { relProfile: rp, turnSignals };
}

/**
 * Reconcile a sub-API's proposed stance against manual-edit locks, code behavioral evidence, and 2-turn hostile hysteresis.
 */
export function reconcileSubApiStance(card, proposedStance, currentFloor = 0, { allowDirectiveShift = false } = {}) {
  if (!card || typeof card !== "object") return;
  const nextStance = String(proposedStance || "").trim();
  if (!NPC_STANCES.includes(nextStance)) return;
  if (!allowDirectiveShift && isStanceManuallyLockedRecently(card, currentFloor)) return;

  const rp = card.relProfile && typeof card.relProfile === "object" ? card.relProfile : null;
  const prevStance = card["对主角立场"] || "";
  const curIdx = NPC_STANCES.indexOf(card["对主角立场"]);
  const nextIdx = NPC_STANCES.indexOf(nextStance);

  if (curIdx === -1 || allowDirectiveShift) {
    card["对主角立场"] = nextStance;
    delete card.stanceSoftenStreak;
  } else if (nextIdx > curIdx) {
    // Worsening applies immediately
    card["对主角立场"] = nextStance;
    delete card.stanceSoftenStreak;
  } else if (nextIdx < curIdx) {
    // Softening clamps to 1 step max; hostile requires 2-turn streak unless overwhelming reconciliation evidence exists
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
      // Never skip 友善 -> 亲密 in a single jump
      card["对主角立场"] = "友善";
      delete card.stanceSoftenStreak;
    } else if (curStance === "友善" && nextStance === "亲密") {
      // Guard cheap-model instant sycophancy if we have a profile showing tension or zero real closeness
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
