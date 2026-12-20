/**
 * NPC Life · 活世界 (by muzi9277 / 木子)
 * 跨插件解耦适配层（与「GM 调度引擎」双向互通 · 零强依赖 · 只读深拷贝）
 *
 * 通信约定（v1）：
 * - 双方统一挂在酒馆顶层窗口 `HOST_WIN`（兼容原扩展与酒馆助手 iframe）
 * - 只读接口：`HOST_WIN.NpcLifeAPI` / `HOST_WIN.GMEngineAPI`（均带 `protocolVersion: 1`）
 * - 广播事件：`npclife:state-updated` / `gm:dispatch-ready`（浏览器原生 `CustomEvent`）
 * - 严禁互写存档、严禁泄露隐藏打算/暗流/单向偷听、拔掉对方零报错
 */

import { isDeceased } from "./clocks.js";
import { resolveEffectiveInScene } from "./livingWorld.js";
import { extractStoryDate } from "./text.js";

export const GM_BRIDGE_PROTOCOL_VERSION = 1;

function cloneSafe(val) {
  try {
    if (typeof structuredClone === "function") return structuredClone(val);
  } catch {}
  try {
    return JSON.parse(JSON.stringify(val));
  } catch {
    return val;
  }
}

export function getBridgeHostWindow(explicitWin = null) {
  if (explicitWin && typeof explicitWin === "object") return explicitWin;
  try {
    if (typeof window !== "undefined" && window.parent && window.parent !== window) {
      return window.parent;
    }
  } catch {}
  if (typeof window !== "undefined") return window;
  return globalThis;
}

function getNpcShortLoc(card) {
  return String(card?.["位置"] || "").trim();
}

function getNpcShortDoing(card) {
  return String(card?.["当前在做"] || "").trim().slice(0, 28);
}

/**
 * Pick at most ONE ripe, strictly public backstage beat to offer to GM Engine's soft intake slot.
 * NEVER exposes 藏起来的打算, 暗流, oneway stealth, or private 心事.
 */
export function selectBridgeCandidateEvent(
  chatState,
  settings,
  { floorId = 0, recentReply = "", latestUserText = "" } = {}
) {
  if (!settings?.enabled || settings?.livingWorld?.enabled === false) return null;
  if (!chatState || typeof chatState !== "object") return null;

  const npcs = chatState.npcs || {};
  const w = chatState.world || {};
  const meta = w.encounterMeta || {};
  const safeFloor = Number.isFinite(Number(floorId)) ? Number(floorId) : 0;
  const inScene = resolveEffectiveInScene(chatState, recentReply, {
    latestUserText,
    currentFloor: safeFloor,
    includeUserMention: true
  });
  const inSceneSet = new Set(inScene);

  // 1. Player-pinned encounter NPC (alive, tracked, currently off-stage)
  const pinnedNpc = String(meta.pinnedNpc || "").trim();
  if (
    pinnedNpc &&
    npcs[pinnedNpc] &&
    npcs[pinnedNpc].tracked !== false &&
    !isDeceased(chatState, pinnedNpc) &&
    !inSceneSet.has(pinnedNpc)
  ) {
    const loc = getNpcShortLoc(npcs[pinnedNpc]) || "附近";
    const doing = getNpcShortDoing(npcs[pinnedNpc]);
    return {
      id: `nl_pin_${safeFloor}_${pinnedNpc}`,
      kind: "pinned_encounter",
      title: `${pinnedNpc}将自然现身`,
      text: `${pinnedNpc}（当前位于${loc}）正准备顺着当前剧情自然现身或与主角照面${doing ? `，手头正忙：${doing}` : ""}`,
      scale: "中·角色登场",
      land: 2,
      urgent: true
    };
  }

  // 2. Urgent active world clock (<= 2 days remaining)
  if (settings?.livingWorld?.fateClocks !== false) {
    const urgentClk = (Array.isArray(w.clocks) ? w.clocks : []).find(
      (c) =>
        c &&
        (c.scope === "world" || c.outcome === "world_event") &&
        c.status === "active" &&
        (Number(c.deadlineDays) || 14) - (Number(c.elapsedDays) || 0) <= 2 &&
        String(c.title || "").trim()
    );
    if (urgentClk) {
      const title = String(urgentClk.title || "").trim();
      const loc = String(urgentClk.location || "").trim();
      return {
        id: `nl_clk_${urgentClk.id || title}`,
        kind: "fatal_clock",
        title,
        text: `限时大事逼近：${title}${loc ? `（@${loc}）` : ""}`,
        scale: "高·限时紧迫",
        land: 2,
        urgent: true
      };
    }
  }

  // 3. Active public climax World Event (not yet surfaced)
  if (settings?.livingWorld?.worldTrendsEnabled !== false) {
    const surfacedEvents = new Set(Array.isArray(meta.surfacedEventIds) ? meta.surfacedEventIds : []);
    const climaxEv = (Array.isArray(w.trends) ? w.trends : []).find(
      (t) =>
        t &&
        t.status === "active" &&
        t.visibility === "公开" &&
        t.stage === "高潮" &&
        t.id &&
        !surfacedEvents.has(t.id)
    );
    if (climaxEv) {
      const title = String(climaxEv.title || "局势高潮").trim();
      const loc = String(climaxEv.location || "").trim();
      const body = String(climaxEv.content || title).trim().slice(0, 140);
      return {
        id: `nl_we_${climaxEv.id}`,
        kind: "world_climax",
        title,
        text: `${loc ? `@${loc}：` : ""}${body}`,
        scale: "中·局势高潮",
        land: 2,
        urgent: false
      };
    }
  }

  // 4. Active arc handover (final beat OR player explicitly mentions arc location)
  if (settings?.livingWorld?.arcIntensity !== "off") {
    const userTxt = String(latestUserText || "");
    const handoverArc = (Array.isArray(w.arcs) ? w.arcs : []).find((arc) => {
      if (!arc || arc.status !== "active" || !arc.npc || !npcs[arc.npc] || isDeceased(chatState, arc.npc)) {
        return false;
      }
      const step = Number(arc.step) || 0;
      const total = Number(arc.totalSteps) || 3;
      const arcLoc = String(arc.location || "").trim();
      const locHit = Boolean(userTxt && arcLoc.length >= 2 && userTxt.includes(arcLoc));
      return step >= total || locHit;
    });
    if (handoverArc) {
      const arcTitle = String(handoverArc.title || handoverArc.motif || "支线推进").trim();
      const beat = String(handoverArc.lastBeatSummary || "正值紧要关头").trim().slice(0, 120);
      return {
        id: `nl_arc_${handoverArc.id || handoverArc.npc}_${Number(handoverArc.step) || 1}`,
        kind: "arc_handover",
        title: arcTitle,
        text: `${handoverArc.npc}的「${arcTitle}」进入关键节点：${beat}`,
        scale: "中·支线收官",
        land: 2,
        urgent: false
      };
    }
  }

  // 5. Ripe world-scope delayed echo (NPC private psychological imprints stay strictly in-scene)
  if (settings?.livingWorld?.echoesEnabled !== false) {
    const ripeEcho = (Array.isArray(w.echoes) ? w.echoes : []).find(
      (ec) => ec && ec.kind === "world" && ec.stage === "ripe" && (ec.currentForm || ec.originCause || ec.origin)
    );
    if (ripeEcho) {
      const title = String(ripeEcho.originCause || ripeEcho.origin || "延时因果").trim().slice(0, 20);
      const body = String(ripeEcho.currentForm || ripeEcho.originCause || ripeEcho.origin || "").trim().slice(0, 120);
      return {
        id: `nl_echo_${ripeEcho.id || title}`,
        kind: "delayed_echo",
        title,
        text: body,
        scale: "中·因果回响",
        land: 2,
        urgent: false
      };
    }
  }

  return null;
}

/**
 * Build the minimal, strictly public, read-only bridge snapshot (v1 protocol).
 * Always returns a fresh deep clone.
 */
export function buildNpcLifeBridgeSnapshot(
  chatState,
  settings,
  { chatId = "", floorId = -1, recentReply = "", latestUserText = "" } = {}
) {
  const safeState = chatState && typeof chatState === "object" ? chatState : {};
  const npcs = safeState.npcs || {};
  const deceasedMap = safeState.world?.deceased || {};
  const safeFloor = Number.isFinite(Number(floorId)) ? Number(floorId) : Number(safeState.lastProcessedFloor ?? -1);

  const tracked = Object.keys(npcs).filter((n) => npcs[n] && npcs[n].tracked !== false && !deceasedMap[n]);
  const deceased = Object.keys(deceasedMap).filter((n) => Boolean(deceasedMap[n]));
  const inScene = resolveEffectiveInScene(safeState, recentReply, {
    latestUserText,
    currentFloor: safeFloor >= 0 ? safeFloor : 0,
    includeUserMention: true
  }).filter((n) => !deceasedMap[n]);

  const publicEvents = (Array.isArray(safeState.world?.trends) ? safeState.world.trends : [])
    .filter((t) => t && t.status === "active" && t.visibility !== "暗流" && t.scope !== "暗流")
    .slice(0, 5)
    .map((t) => ({
      id: String(t.id || ""),
      title: String(t.title || ""),
      stage: String(t.stage || "发酵"),
      location: String(t.location || "")
    }));

  const echoTitles = (Array.isArray(safeState.world?.echoes) ? safeState.world.echoes : [])
    .filter((ec) => ec && ec.stage !== "resolved" && ec.stage !== "healed")
    .slice(0, 6)
    .map((ec) => String(ec.originCause || ec.origin || ec.currentForm || "").trim().slice(0, 24))
    .filter(Boolean);

  const candidateEvent = selectBridgeCandidateEvent(safeState, settings, {
    floorId: safeFloor >= 0 ? safeFloor : 0,
    recentReply,
    latestUserText
  });

  const storyTime = String(safeState.storyTime || "");
  const snap = {
    protocolVersion: GM_BRIDGE_PROTOCOL_VERSION,
    chatId: String(chatId || ""),
    floorId: Number.isFinite(safeFloor) ? safeFloor : -1,
    storyDate: extractStoryDate(storyTime) || "",
    storyTime,
    playerLocation: String(safeState.playerLocation || ""),
    inScene,
    tracked,
    deceased,
    candidateEvent,
    publicEvents,
    echoTitles
  };
  return cloneSafe(snap);
}

/**
 * Safely read GM Engine's read-only bridge snapshot.
 * Returns null if GM Engine is absent, disabled, wrong protocolVersion, or mismatched chatId.
 */
export function readGmBridgeSnapshot(expectedChatId = "", explicitWin = null) {
  try {
    const win = getBridgeHostWindow(explicitWin);
    const api = win?.GMEngineAPI;
    if (!api || typeof api.getBridgeSnapshot !== "function") return null;
    if (Number(api.protocolVersion) !== GM_BRIDGE_PROTOCOL_VERSION) return null;
    const snap = api.getBridgeSnapshot();
    if (!snap || typeof snap !== "object") return null;
    if (Number(snap.protocolVersion) !== GM_BRIDGE_PROTOCOL_VERSION) return null;
    const expChat = String(expectedChatId || "").trim();
    const gotChat = String(snap.chatId || "").trim();
    if (expChat && gotChat && expChat !== gotChat) return null;
    return cloneSafe(snap);
  } catch {
    return null;
  }
}

/**
 * Decide whether NPC Life's depth-1 stage should yield external beats to GM Engine this turn.
 * In-scene character psychology (心绪层次 / 玩家嘱咐 / 暗中打算 / 重逢细节 / 关系暗流) stays active.
 */
export function evaluateGmYield(gmSnap) {
  if (!gmSnap || typeof gmSnap !== "object" || gmSnap.enabled === false) {
    return { yieldExternalStage: false, acceptedEventId: "", turnMode: "idle" };
  }
  const turnMode = String(gmSnap.turnMode || "idle");
  const acceptedEventId = String(gmSnap.acceptedNpcLifeEventId || "").trim();
  const yieldExternalStage = Boolean(
    gmSnap.busy === true || turnMode === "active_event" || turnMode === "quiet_period" || acceptedEventId
  );
  return { yieldExternalStage, acceptedEventId, turnMode };
}

/**
 * Format a compact context block ONLY for NPC Life's background sub-API (NEVER main model).
 * - Feeds GM calendar holidays/birthdays so off-stage NPCs prepare gifts/festivals behind the scenes.
 * - Feeds GM's last landed public event so off-stage NPCs can ripple consequences later (with anti-omniscience guard).
 */
export function formatGmSubApiContextBlock(gmSnap) {
  if (!gmSnap || typeof gmSnap !== "object" || gmSnap.enabled === false) return "";
  const blocks = [];

  const todayList = Array.isArray(gmSnap.calendar?.today)
    ? gmSnap.calendar.today.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 4)
    : [];
  const upcomingList = Array.isArray(gmSnap.calendar?.upcoming)
    ? gmSnap.calendar.upcoming.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 4)
    : [];
  if (todayList.length || upcomingList.length) {
    const parts = [];
    if (todayList.length) parts.push(`今日：${todayList.join("、")}`);
    if (upcomingList.length) parts.push(`临近：${upcomingList.join("、")}`);
    blocks.push(
      `【外部日历节庆参考（仅作离场 NPC 后台备礼/过节氛围参考，严禁重复播报）】${parts.join("；")}`
    );
  }

  const landed = gmSnap.lastLandedPublic;
  const landedSummary = String(landed?.summary || "").trim();
  if (landedSummary) {
    const landedTitle = String(landed?.title || "").trim();
    const label = landedTitle ? `「${landedTitle}」` : "";
    blocks.push(
      `【主舞台刚落地的公开事态（仅作后台后续传闻与余波参考，未在场 NPC 仍须严格遵守防全知，不可立刻凭空知晓）】${label}${landedSummary.slice(0, 140)}`
    );
  }

  return blocks.join("\n\n");
}

export function dispatchNpcLifeStateEvent(snapshot, explicitWin = null) {
  try {
    const win = getBridgeHostWindow(explicitWin);
    if (!win || typeof win.dispatchEvent !== "function" || typeof CustomEvent !== "function") return false;
    win.dispatchEvent(new CustomEvent("npclife:state-updated", { detail: cloneSafe(snapshot) }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Mount the decoupled bridge listener/broadcaster on HOST_WIN.
 * Completely safe in environments without window / CustomEvent / GM Engine.
 */
export function mountGmBridge({ host, engine, hostWin = null } = {}) {
  const win = getBridgeHostWindow(hostWin);
  let lastEmitSig = "";

  const emitNow = () => {
    try {
      const snap = engine?.getBridgeSnapshot?.();
      if (!snap || typeof snap !== "object") return false;
      const sig = JSON.stringify(snap);
      if (sig === lastEmitSig) return false;
      lastEmitSig = sig;
      return dispatchNpcLifeStateEvent(snap, win);
    } catch {
      return false;
    }
  };

  const onGmDispatchReady = (ev) => {
    try {
      const detail = ev?.detail;
      if (!detail || typeof detail !== "object") return;
      if (Number(detail.protocolVersion) !== GM_BRIDGE_PROTOCOL_VERSION) return;
      if (detail.enabled === false) {
        engine?.setGmBridgeSnapshot?.(null);
        engine?.refreshPromptInjections?.().catch?.(() => {});
        return;
      }
      const curChatId = String(host?.chat?.currentChatId?.() || "").trim();
      const gotChatId = String(detail.chatId || "").trim();
      if (curChatId && gotChatId && curChatId !== gotChatId) return;
      engine?.setGmBridgeSnapshot?.(cloneSafe(detail));
      engine?.refreshPromptInjections?.().catch?.(() => {});
    } catch {}
  };

  const unsubEngine = typeof engine?.subscribe === "function" ? engine.subscribe(() => emitNow()) : () => {};
  const canListen = typeof win?.addEventListener === "function" && typeof win?.removeEventListener === "function";
  if (canListen) {
    try {
      win.addEventListener("gm:dispatch-ready", onGmDispatchReady);
    } catch {}
  }

  // Initial read if GM Engine already mounted before NPC Life booted
  try {
    const initialGm = readGmBridgeSnapshot(host?.chat?.currentChatId?.() || "", win);
    if (initialGm) engine?.setGmBridgeSnapshot?.(initialGm);
  } catch {}
  emitNow();

  return {
    emitNow,
    unmount() {
      try {
        unsubEngine();
      } catch {}
      if (canListen) {
        try {
          win.removeEventListener("gm:dispatch-ready", onGmDispatchReady);
        } catch {}
      }
    }
  };
}
