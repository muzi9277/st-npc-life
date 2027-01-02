/**
 * NPC Life · 活世界 — 实验室：串行专职防全知与认知精审模块
 * 设计原则：
 * 1. 严格串行（轮流在主更新与双锅结束后单独发 1 次极轻量副 API，绝不并行撞限流）；
 * 2. 开关纯强弱关系：关闭时 0 额外请求、不影响任何正常功能；开启失败/超时静默降级、绝不破坏主存档；
 * 3. 语义必须看完整上下文 + 现有档案/事件账本 + 玩家手动编辑与导演指令（玩家编辑为最高真相基准，绝不误判玩家亲手改定的设定）。
 */

import { callSubApi, parseJsonRobust, recordDiagnostic } from "./api.js";
import { isDeceased } from "./clocks.js";
import { buildDirectorSubApiBlock } from "./director.js";
import {
  buildEditedTruthAnchor,
  getEventAwareNpcs,
  isRecentlyStoryEdited,
  recordKnows
} from "./livingWorld.js";
import {
  extractUserInnerThoughts,
  findExistingNpcByNameOrAlias,
  stripEjsTemplates
} from "./text.js";

export const EPISTEMIC_AUDIT_SYSTEM_PROMPT = `你是「NPC Life · 活世界」的专职防全知与认知精审器。
你只专注核对“结合近期多轮上下文、角色档案、事件知情账本与玩家手动编辑，本轮正文里究竟谁在场、谁合法知情、谁出现越权泄密或读心”。
只输出严格 JSON（首字符 {，末字符 }；禁 <think>/代码围栏/JSON 外文本）。

核对铁律：
1. 上下文与玩家编辑优先：必须通读【近期多轮上下文】与【玩家手动编辑/导演指令】。凡是前几楼已公开谈及、同场亲见、或玩家在角色卡/导演指令里明确改定知情的内容，均属合法知情，绝不误判泄密。
2. 严查三类真实穿帮：
   - secret_leak：处于盲区或未获知情权的角色，自己直接说出、影射或基于私密/暗流真相采取了越权行动（若是合法知情者先当面说破、旁听者随后反应，则属合法披露，写入 disclosures 而非 leaks）。
   - mind_reading：在场角色直接回应、点破或利用了【玩家未公开内心独白】中未说出口的想法。
   - absent_knowledge：明确不在场的角色，表现得像是亲眼看见了主角本轮私下言行。
3. 精准校准知情变动：结合上下文如实区分本轮经合法渠道新得知的 newlyAware 与仍被蒙在鼓里的 stillBlind；无变动则留空数组。

输出 JSON 结构（未触发项留 [] 或 ""）：
{
  "verifiedInScene": ["结合上下文确认本轮真正在物理现场的已建档角色正式名"],
  "leaks": [
    {
      "npc": "越权角色正式名",
      "kind": "secret_leak|mind_reading|absent_knowledge",
      "eventId": "相关事件id，无则留空",
      "detail": "<=36字客观说明哪里穿帮",
      "severity": "minor|severe",
      "correctionHint": "<=48字给刷卡或下轮的极简客观纠偏（勿向未知者泄露真相原文）"
    }
  ],
  "disclosures": [
    {
      "eventId": "相关事件id",
      "newlyAware": ["本轮经合法渠道真正得知的角色正式名"],
      "stillBlind": ["本轮仍不知情或信了掩盖说法的角色正式名"]
    }
  ],
  "landedIds": ["本轮正文确实自然落地的待结算事件或线索id"],
  "summary": "<=28字本轮防全知精审结论"
}`;

function buildCompactRecentContext(recentMessages = [], latestNarrative = "", latestUserText = "") {
  const historyParts = [];
  const list = Array.isArray(recentMessages) ? recentMessages : [];
  // Keep up to 4 prior messages (excluding the very latest assistant reply which is shown in full below)
  const prior = list.slice(0, -1).slice(-4);
  let remain = 1500;
  for (const m of prior) {
    if (!m || remain <= 80) break;
    const roleLabel = m.is_user ? "玩家" : "正文";
    const text = String(m.text || m.message || "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const take = Math.min(remain, 420);
    const clip = text.length > take ? `${text.slice(0, take)}…` : text;
    historyParts.push(`[${roleLabel}#${m.floor ?? "?"}] ${clip}`);
    remain -= clip.length;
  }
  const latestClean = String(latestNarrative || "").trim();
  const latestClip =
    latestClean.length <= 3200
      ? latestClean
      : `${latestClean.slice(0, 1400)}\n...(中段略)...\n${latestClean.slice(-1600)}`;
  const userClean = String(latestUserText || "").trim().slice(0, 800);
  return {
    priorBlock: historyParts.length ? historyParts.join("\n") : "",
    userBlock: userClean,
    latestBlock: latestClip
  };
}

export function hasEpistemicAuditTargets(chatState, { latestUserText = "", pendingDeliveredItems = [] } = {}) {
  const activeNpcs = Object.entries(chatState?.npcs || {}).filter(
    ([name, card]) => card && card.tracked !== false && !isDeceased(chatState, name)
  );
  const inner = extractUserInnerThoughts(latestUserText);
  if (inner.hasInner && activeNpcs.length > 0) return true;
  const privateOrDarkTrends = (chatState?.world?.trends || []).filter(
    (t) =>
      t &&
      t.status === "active" &&
      (t.isPrivate === true ||
        t.visibility === "暗流" ||
        t.exposure === "covert" ||
        (Array.isArray(t.blindTargets) && t.blindTargets.length > 0))
  );
  if (privateOrDarkTrends.length > 0) return true;
  const oneWayIx = (chatState?.world?.interactions || []).filter(
    (ix) => ix && ix.visibility === "oneway" && Array.isArray(ix.npcs) && ix.npcs.length >= 2
  );
  if (oneWayIx.length > 0) return true;
  if (Array.isArray(pendingDeliveredItems) && pendingDeliveredItems.length > 0) return true;
  // Also audit multi-NPC presence/offstage boundaries whenever >= 2 active tracked NPCs exist
  return activeNpcs.length >= 2;
}

export function buildEpistemicAuditMessages({
  chatState,
  recentMessages = [],
  latestNarrative = "",
  latestUserText = "",
  inSceneNames = [],
  floorId = 0,
  playerName = "",
  pendingDeliveredItems = []
}) {
  const npcs = chatState?.npcs || {};
  const inSceneSet = new Set(Array.isArray(inSceneNames) ? inSceneNames : []);
  const activeNpcEntries = Object.entries(npcs).filter(
    ([name, card]) => card && card.tracked !== false && !isDeceased(chatState, name)
  );
  const activeNames = activeNpcEntries.map(([name]) => name);

  const rosterLines = activeNpcEntries.slice(0, 24).map(([name, card]) => {
    const aliases = Array.isArray(card.aliases) && card.aliases.length ? `（别名:${card.aliases.slice(0, 3).join("/")}）` : "";
    const loc = String(card["位置"] || "未知").trim();
    const stance = String(card["对主角立场"] || "中立").trim();
    const tag = inSceneSet.has(name) ? "当前判在场" : "当前判离场";
    const edited = isRecentlyStoryEdited(card, floorId, 10) ? " [玩家近期手动改定]" : "";
    const dir = String(card.playerDirective || "").trim() ? ` [玩家嘱咐:${String(card.playerDirective).trim().slice(0, 40)}]` : "";
    return `- ${name}${aliases} | ${tag} | 位置:${loc} | 立场:${stance}${edited}${dir}`;
  });

  const activeTrends = (chatState?.world?.trends || []).filter(
    (t) =>
      t &&
      t.status === "active" &&
      (t.isPrivate === true ||
        t.visibility === "暗流" ||
        t.exposure === "covert" ||
        (Array.isArray(t.blindTargets) && t.blindTargets.length > 0))
  );
  const trendLines = activeTrends.slice(0, 8).map((t) => {
    const id = t.eventId || t.id;
    const aware = getEventAwareNpcs(t);
    const blind = Array.isArray(t.blindTargets) ? t.blindTargets : [];
    const truth = String(t.panelRecord || t.content || "").trim().slice(0, 120);
    return `- [${id}]「${t.title || "未命名事件"}」(${t.isPrivate ? "私密" : t.visibility || "暗流"}@${t.location || "未知"})｜合法知情:${aware.length ? aware.join("、") : "暂无NPC"}｜盲区/不知情:${blind.length ? blind.join("、") : "其余未列NPC"}｜内情:${truth}`;
  });

  const oneWayLines = (chatState?.world?.interactions || [])
    .filter((ix) => ix && ix.visibility === "oneway" && Array.isArray(ix.npcs) && ix.npcs.length >= 2)
    .slice(-5)
    .map((ix) => {
      const aware = Array.isArray(ix.awareNpcs) && ix.awareNpcs.length ? ix.awareNpcs : [ix.npcs[0]];
      const blind = ix.npcs.filter((n) => !aware.includes(n));
      return `- [单向交集] 仅${aware.join("、")}知情，${blind.join("、") || "对方"}不知情：${String(ix.summary || "").slice(0, 80)}`;
    });

  const innerRes = extractUserInnerThoughts(latestUserText);
  const editedAnchor = buildEditedTruthAnchor(activeNames, npcs, floorId);
  const directorBlock = buildDirectorSubApiBlock(chatState, { currentFloor: floorId, forArbiter: false });
  const deliveredBlock =
    Array.isArray(pendingDeliveredItems) && pendingDeliveredItems.length
      ? pendingDeliveredItems
          .map((it) => `- [${it.id}] (${it.kind}) ${String(it.summary || it.title || "").slice(0, 60)}`)
          .join("\n")
      : "";

  const ctx = buildCompactRecentContext(recentMessages, latestNarrative, latestUserText);
  const userSections = [
    playerName ? `【主角名】${playerName}${chatState?.playerLocation ? `｜当前位置：${chatState.playerLocation}` : ""}` : "",
    ctx.priorBlock ? `【近期前置上下文（理解连贯语境，勿孤立断章）】\n${ctx.priorBlock}` : "",
    ctx.userBlock ? `【本轮玩家输入】\n${ctx.userBlock}` : "",
    innerRes.hasInner
      ? `【玩家未公开内心独白（未说出口，在场角色听不见）】\n${innerRes.snippets.map((s) => `- ${s}`).join("\n")}`
      : "",
    `【本轮最新 AI 正文回复（待核对对象）】\n${ctx.latestBlock}`,
    rosterLines.length ? `【已建档角色与当前在场/位置状态】\n${rosterLines.join("\n")}` : "",
    trendLines.length ? `【需严格防泄密的活跃事件与知情账本】\n${trendLines.join("\n")}` : "",
    oneWayLines.length ? `【近期单向隐秘交集】\n${oneWayLines.join("\n")}` : "",
    editedAnchor ? `【玩家手动编辑锚点（最高真相基准，不得误判为泄密）】\n${editedAnchor}` : "",
    directorBlock ? `【玩家后台导演指令（最高剧情基准）】\n${directorBlock}` : "",
    deliveredBlock ? `【本轮曾投放给主模型的场外线索（若正文自然落地填入 landedIds）】\n${deliveredBlock}` : "",
    "请结合以上完整上下文、知情账本与玩家编辑，输出本轮专职防全知精审 JSON："
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    messages: [
      { role: "system", content: EPISTEMIC_AUDIT_SYSTEM_PROMPT },
      { role: "user", content: stripEjsTemplates(userSections) }
    ],
    innerThoughts: innerRes
  };
}

/**
 * Apply dedicated epistemic audit output onto chatState cleanly and conservatively:
 * - Never overrides player-recently-edited cards.
 * - Blocks tainted witness spillover for severe leaks & writes sanitized next-turn/swipe correction guards.
 * - Applies verified disclosures & accurate presence calibration.
 */
export function applyEpistemicAuditResult(
  chatState,
  parsedData,
  { floorId = 0, storyTime = "" } = {}
) {
  if (!chatState?.world) {
    return { applied: false, leakCount: 0, severeLeaks: 0, disclosureCount: 0, landedIds: [] };
  }
  const safeFloor = Number.isSafeInteger(Number(floorId)) ? Number(floorId) : 0;
  const npcs = chatState.npcs || {};
  const trends = Array.isArray(chatState.world.trends) ? chatState.world.trends : [];
  const data = parsedData && typeof parsedData === "object" ? parsedData : {};

  const resolveTrackedNpc = (rawName) => {
    const clean = String(rawName || "").trim();
    if (!clean) return "";
    const formal = findExistingNpcByNameOrAlias(npcs, clean) || (npcs[clean] ? clean : "");
    if (!formal || !npcs[formal] || npcs[formal].tracked === false || isDeceased(chatState, formal)) return "";
    return formal;
  };

  const findTrendById = (eid) => {
    const id = String(eid || "").trim();
    if (!id) return null;
    return trends.find((t) => t && (t.eventId === id || t.id === id)) || null;
  };

  // 1. Calibrate authoritative in-scene presence if audit returned a valid array
  let presenceUpdated = false;
  if (Array.isArray(data.verifiedInScene)) {
    const verified = Array.from(new Set(data.verifiedInScene.map(resolveTrackedNpc).filter(Boolean)));
    if (!chatState.world.encounterMeta || typeof chatState.world.encounterMeta !== "object") {
      chatState.world.encounterMeta = {};
    }
    chatState.world.encounterMeta.lastInScene = verified;
    chatState.world.encounterMeta.lastInSceneFloor = safeFloor;
    presenceUpdated = true;
  }

  // 2. Process leaks: quarantine tainted severe leaks & build sanitized swipe/next-turn correction guards
  const rawLeaks = Array.isArray(data.leaks) ? data.leaks : [];
  const taintedEventIds = new Set();
  const leakedPairs = new Set();
  const correctionRules = [];
  let leakCount = 0;
  let severeLeaks = 0;

  for (const item of rawLeaks.slice(0, 6)) {
    if (!item || typeof item !== "object") continue;
    const npc = resolveTrackedNpc(item.npc);
    const kind = ["secret_leak", "mind_reading", "absent_knowledge"].includes(String(item.kind || "").trim())
      ? String(item.kind).trim()
      : "secret_leak";
    const severity = String(item.severity || "").trim().toLowerCase() === "severe" ? "severe" : "minor";
    const detail = String(item.detail || "").trim().slice(0, 60);
    if (!npc && kind !== "mind_reading") continue;
    // Respect player's fresh manual edits: never quarantine an NPC the player explicitly steered on this/previous turn
    if (npc && isRecentlyStoryEdited(npcs[npc], safeFloor, 2)) continue;

    leakCount++;
    if (severity === "severe") severeLeaks++;
    const ev = findTrendById(item.eventId);

    if (severity === "severe" && ev && npc) {
      const evId = ev.eventId || ev.id;
      taintedEventIds.add(evId);
      leakedPairs.add(`${npc}::${evId}`);
      // Roll back accidental same-floor witness promotion on the unauthorized character
      if (Array.isArray(ev.awareNpcs)) {
        ev.awareNpcs = ev.awareNpcs.filter((n) => n !== npc);
      }
      if (!Array.isArray(ev.blindTargets)) ev.blindTargets = [];
      if (!ev.blindTargets.includes(npc)) ev.blindTargets.push(npc);
      if (Array.isArray(ev.beats)) {
        for (const b of ev.beats) {
          if (b && Number(b.floor) === safeFloor && Array.isArray(b.witnesses)) {
            b.witnesses = b.witnesses.filter((n) => n !== npc);
          }
        }
      }
      if (Array.isArray(chatState.world?.ledger?.knows)) {
        chatState.world.ledger.knows = chatState.world.ledger.knows.filter(
          (k) => !(k && k.npc === npc && k.eventId === evId && Number(k.lastFloor) === safeFloor)
        );
      }
    }

    if (severity === "severe" && correctionRules.length < 3) {
      const hint = String(item.correctionHint || "").trim().slice(0, 80);
      if (hint) {
        correctionRules.push(hint);
      } else if (kind === "mind_reading") {
        correctionRules.push(`${npc || "在场角色"}无法听见玩家未说出口的内心独白，回复中不可对此作出回应。`);
      } else if (kind === "absent_knowledge") {
        correctionRules.push(`「${npc}」此前并未在场，不可表现得像是亲眼看见主角的私下举动。`);
      } else {
        correctionRules.push(`「${npc}」当前仍不知晓未公开内情，回复中不可令其提前点破或影射。`);
      }
    }
  }

  // 3. Process verified disclosures (skip tainted events unless not leaked)
  const rawDisclosures = Array.isArray(data.disclosures) ? data.disclosures : [];
  let disclosureCount = 0;
  for (const disc of rawDisclosures.slice(0, 8)) {
    if (!disc || typeof disc !== "object") continue;
    const ev = findTrendById(disc.eventId);
    if (!ev) continue;
    const evId = ev.eventId || ev.id;
    const awareSet = new Set(getEventAwareNpcs(ev));
    const blindSet = new Set(Array.isArray(ev.blindTargets) ? ev.blindTargets : []);

    if (!taintedEventIds.has(evId) && Array.isArray(disc.newlyAware)) {
      for (const rawNm of disc.newlyAware) {
        const npc = resolveTrackedNpc(rawNm);
        if (!npc || leakedPairs.has(`${npc}::${evId}`)) continue;
        if (!awareSet.has(npc)) {
          awareSet.add(npc);
          blindSet.delete(npc);
          disclosureCount++;
          recordKnows(chatState, {
            npc,
            fact: `经本轮知情：「${ev.title || "相关动向"}」：${String(ev.panelRecord || ev.content || "").slice(0, 80)}`,
            source: "peer",
            storyTime: storyTime || chatState.storyTime || "",
            floorId: safeFloor,
            eventId: evId,
            isPrivate: Boolean(ev.isPrivate || ev.visibility === "暗流")
          });
        }
      }
    }

    if (Array.isArray(disc.stillBlind)) {
      for (const rawNm of disc.stillBlind) {
        const npc = resolveTrackedNpc(rawNm);
        if (!npc || isRecentlyStoryEdited(npcs[npc], safeFloor, 2)) continue;
        // Only pull back if promoted on this same floor or never previously aware
        const promotedThisFloor =
          Array.isArray(chatState.world?.ledger?.knows) &&
          chatState.world.ledger.knows.some(
            (k) => k && k.npc === npc && k.eventId === evId && Number(k.lastFloor) === safeFloor
          );
        if (promotedThisFloor || !awareSet.has(npc)) {
          awareSet.delete(npc);
          blindSet.add(npc);
          if (promotedThisFloor && Array.isArray(chatState.world?.ledger?.knows)) {
            chatState.world.ledger.knows = chatState.world.ledger.knows.filter(
              (k) => !(k && k.npc === npc && k.eventId === evId && Number(k.lastFloor) === safeFloor)
            );
          }
        }
      }
    }

    ev.awareNpcs = Array.from(awareSet);
    ev.blindTargets = Array.from(blindSet);
    ev.epistemicMode = "v2";
  }

  // 4. Record audit status & correction guard cleanly onto rollback-safe world.epistemicGuard
  const summary = String(data.summary || "").trim().slice(0, 80) || (severeLeaks > 0 ? `检出 ${severeLeaks} 处严重越权，已挂纠偏` : "未发现越权泄密");
  chatState.world.epistemicGuard = {
    lastAuditFloor: safeFloor,
    lastStatus: severeLeaks > 0 ? "leak_detected" : "clean",
    lastSummary: summary,
    correctionFloor: correctionRules.length > 0 ? safeFloor : -1,
    correctionRules
  };

  const landedIds = Array.isArray(data.landedIds)
    ? Array.from(new Set(data.landedIds.map((x) => String(x || "").trim()).filter(Boolean))).slice(0, 6)
    : [];

  return {
    applied: true,
    presenceUpdated,
    leakCount,
    severeLeaks,
    disclosureCount,
    correctionRules,
    landedIds,
    summary
  };
}

/**
 * Run the dedicated serial anti-omniscience & cognitive audit (1 lightweight sub-API call).
 * Gracefully skips or degrades without ever corrupting the main update turn.
 */
export async function runDedicatedEpistemicAudit(
  host,
  chatState,
  settings,
  {
    recentMessages = [],
    latestNarrative = "",
    latestUserText = "",
    inSceneNames = [],
    floorId = 0,
    playerName = "",
    pendingDeliveredItems = [],
    budget = null,
    bypassBudget = false,
    signal = null
  } = {}
) {
  if (!settings?.livingWorld?.dedicatedEpistemicAudit) {
    return { ok: true, skipped: true, reason: "disabled" };
  }
  if (!hasEpistemicAuditTargets(chatState, { latestUserText, pendingDeliveredItems })) {
    return { ok: true, skipped: true, reason: "no_audit_targets" };
  }

  const { messages } = buildEpistemicAuditMessages({
    chatState,
    recentMessages,
    latestNarrative,
    latestUserText,
    inSceneNames,
    floorId,
    playerName,
    pendingDeliveredItems
  });

  const res = await callSubApi(host, settings, messages, {
    kind: "epistemic-audit",
    budget,
    bypassBudget: Boolean(bypassBudget),
    noRetry: true,
    noRetry429: true,
    maxTokens: Math.min(Number(settings?.api?.maxTokens) || 2048, 2048),
    signal
  });

  if (res?.aborted) {
    return { ok: false, aborted: true, skipped: true, reason: "aborted" };
  }
  if (!res?.ok) {
    return {
      ok: false,
      skipped: Boolean(res?.skipped),
      reason: res?.reason || res?.error || "专职防全知精审未执行（已静默降级）"
    };
  }

  const parsed = parseJsonRobust(res.text || "");
  if (!parsed.ok || !parsed.data || typeof parsed.data !== "object") {
    recordDiagnostic({
      kind: "epistemic-audit",
      status: "error",
      tokens: res.tokens || 0,
      model: settings?.api?.model || "",
      detail: `专职防全知精审 JSON 解析失败（已静默跳过，不影响主存档）`
    });
    return { ok: false, reason: "JSON 解析失败（已静默跳过）", tokens: res.tokens || 0 };
  }

  const applied = applyEpistemicAuditResult(chatState, parsed.data, {
    floorId,
    storyTime: chatState.storyTime || ""
  });
  return {
    ok: true,
    tokens: res.tokens || 0,
    ...applied
  };
}
