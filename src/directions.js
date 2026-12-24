/**
 * NPC Life · 活世界 (by muzi9277 / 木子)
 * 顶部万能「🧭 剧情大方向」有机慢炖引擎（单一入口 · 三档周期 · 随机火候 · 5 种变数 · 防偷跑锁）
 */

import { DIRECTION_HORIZONS, MAX_WORLD_DIRECTIONS } from "./constants.js";
import { normalizeDirection } from "./storage.js";

const STANCE_SHIFT_RE =
  /(顺从|听话|随从|臣服|归顺|服从|信任|爱上|动心|倒贴|喜欢|原谅|和好|改观|反水|背叛|黑化|反目|决裂|依赖|倾心|驯服|效忠|死心塌地|追随|投靠)/;
const STAY_CLOSE_DIRECTION_RE =
  /(留住|挽留|留下|留下来|别走|不许走|别离开|不离开|不许离开|陪着|亲近|靠近|黏着|粘着|贴近|拉近|在一起|同居|贴身)/;
const REST_CALM_RE =
  /(轻松|日常|歇一歇|喘口气|治愈|别出大事|少危机|和平|安稳|休整|慢生活|放松)/;

export const TWIST_LABELS = {
  seed: "初埋缝隙",
  steady: "顺水暗推",
  pullback: "拉扯反复",
  assist: "外部助攻",
  bystander: "旁人察觉",
  detour: "半路波折",
  climax_door: "临门一脚"
};

export function detectDirectionTargets(dirText = "", npcs = {}) {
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

export function inferDirectionSignals(dirText = "") {
  const txt = String(dirText || "");
  return {
    isStanceShift: STANCE_SHIFT_RE.test(txt),
    isStayClose: STAY_CLOSE_DIRECTION_RE.test(txt),
    isRestCalm: REST_CALM_RE.test(txt)
  };
}

export function getActiveDirectionTargetNpcs(chatState) {
  const out = new Set();
  const dirs = Array.isArray(chatState?.world?.directions) ? chatState.world.directions : [];
  const npcs = chatState?.npcs || {};
  for (const d of dirs) {
    if (!d || d.status !== "active" || !d.text) continue;
    for (const n of Array.isArray(d.targetNpcs) ? d.targetNpcs : []) {
      const clean = String(n || "").trim();
      if (clean && npcs[clean] && npcs[clean].tracked !== false) out.add(clean);
    }
    for (const n of detectDirectionTargets(d.text, npcs)) {
      out.add(n);
    }
  }
  return out;
}

export function hasCalmDirectionActive(chatState) {
  const dirs = Array.isArray(chatState?.world?.directions) ? chatState.world.directions : [];
  return dirs.some((d) => d && d.status === "active" && inferDirectionSignals(d.text).isRestCalm);
}

export function createWorldDirection(
  text,
  horizon = "mid",
  { floor = 0, npcs = {}, rng = Math.random } = {}
) {
  const cleanText = String(text || "").trim().slice(0, 160);
  if (!cleanText) return null;
  const hKey = DIRECTION_HORIZONS[horizon] ? horizon : "mid";
  const def = DIRECTION_HORIZONS[hKey];
  const r = Math.max(0, Math.min(0.9999, Number(typeof rng === "function" ? rng() : Math.random()) || 0));
  const span = Math.max(1, def.maxTurns - def.minTurns + 1);
  const targetTurns = def.minTurns + Math.floor(r * span);
  const safeFloor = Number.isFinite(Number(floor)) ? Number(floor) : 0;
  return normalizeDirection(
    {
      id: `dir_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      text: cleanText,
      horizon: hKey,
      status: "active",
      progress: 0,
      targetTurns,
      elapsedTurns: 0,
      createdFloor: safeFloor,
      lastTickFloor: -1,
      lastTwist: "seed",
      lastNote: "",
      targetNpcs: detectDirectionTargets(cleanText, npcs),
      doneFloor: -1,
      createdAt: Date.now()
    },
    { floor: safeFloor }
  );
}

export function getDirectionPhaseMeta(dir) {
  if (!dir || typeof dir !== "object") {
    return { phaseKey: "seed", phaseLabel: "初埋缝隙", pct: 0, twistLabel: "" };
  }
  const pct = Math.max(0, Math.min(100, Math.round(Number(dir.progress) || 0)));
  const twistLabel = dir.lastTwist ? TWIST_LABELS[dir.lastTwist] || "" : "";
  if (dir.status === "done") return { phaseKey: "done", phaseLabel: "已达成", pct: 100, twistLabel };
  if (dir.status === "paused") return { phaseKey: "paused", phaseLabel: "已暂停", pct, twistLabel };
  if (pct < 25) return { phaseKey: "seed", phaseLabel: "初埋缝隙", pct, twistLabel };
  if (pct < 60) return { phaseKey: "tug", phaseLabel: "拉扯酝酿", pct, twistLabel };
  if (pct < 84) return { phaseKey: "tilt", phaseLabel: "渐趋成型", pct, twistLabel };
  return { phaseKey: "door", phaseLabel: "临门一脚", pct, twistLabel };
}

/**
 * Advance all active directions with organic random heat, resonance boost,
 * 5 emergent twists, and a hard minimum-turn cap preventing premature rush.
 */
export function tickWorldDirections(
  chatState,
  { floorId = 0, narrativeText = "", inSceneNames = [], rng = Math.random } = {}
) {
  const dirs = chatState?.world?.directions;
  if (!Array.isArray(dirs) || !dirs.length) return [];
  const rand = typeof rng === "function" ? rng : Math.random;
  const safeFloor = Number.isFinite(Number(floorId)) ? Number(floorId) : 0;
  const inSceneSet = new Set(Array.isArray(inSceneNames) ? inSceneNames : []);
  const narrative = String(narrativeText || "");
  const ticked = [];

  for (const dir of dirs) {
    if (!dir || dir.status !== "active") continue;
    if (dir.lastTickFloor === safeFloor) continue;

    dir.targetNpcs = detectDirectionTargets(dir.text, chatState?.npcs || {});
    dir.elapsedTurns = (Number(dir.elapsedTurns) || 0) + 1;
    dir.lastTickFloor = safeFloor;

    const def = DIRECTION_HORIZONS[dir.horizon] || DIRECTION_HORIZONS.mid;
    const baseStep = 100 / Math.max(def.minTurns, Number(dir.targetTurns) || def.minTurns);

    const hasResonance = (dir.targetNpcs || []).some(
      (n) => inSceneSet.has(n) || (narrative && narrative.includes(n))
    );
    const resonance = hasResonance ? 2 + Math.floor(rand() * 4) : 0;

    const p = Number(dir.progress) || 0;
    const r = rand();
    let twist = "steady";
    let delta = 0;

    if (p < 24) {
      if (r < 0.65) twist = "seed";
      else if (r < 0.85) twist = "steady";
      else twist = "detour";
      delta = baseStep * (0.65 + rand() * 0.55) + resonance;
    } else if (p < 78) {
      const dirSignals = inferDirectionSignals(dir.text);
      const pullbackCut = dirSignals.isStayClose ? 0 : (dir.horizon === "near" ? 0.12 : 0.22);
      if (pullbackCut > 0 && r < pullbackCut) {
        twist = "pullback";
        delta = -3 + Math.floor(rand() * 6);
      } else if (r < pullbackCut + 0.2) {
        twist = "assist";
        delta = baseStep * (1.05 + rand() * 0.45) + resonance;
      } else if (r < pullbackCut + 0.38) {
        twist = "bystander";
        delta = baseStep * (0.8 + rand() * 0.4) + resonance;
      } else if (r < pullbackCut + 0.58) {
        twist = "detour";
        delta = baseStep * (0.45 + rand() * 0.55) + resonance;
      } else {
        twist = "steady";
        delta = baseStep * (0.8 + rand() * 0.45) + resonance;
      }
    } else {
      twist = "climax_door";
      delta = baseStep * (0.6 + rand() * 0.5) + resonance;
    }

    let nextP = p + delta;
    if (twist === "pullback") {
      nextP = Math.max(12, nextP);
    }
    if (dir.elapsedTurns < def.minTurns) {
      nextP = Math.min(68, nextP);
    } else {
      nextP = Math.min(99, nextP);
    }
    dir.progress = Math.max(0, Math.min(100, Math.round(nextP)));
    dir.lastTwist = twist;

    if (dir.elapsedTurns >= def.maxTurns + 2 && dir.progress >= 96) {
      dir.progress = 100;
      dir.status = "done";
      dir.doneFloor = safeFloor;
    }
    ticked.push({ id: dir.id, twist, progress: dir.progress, elapsedTurns: dir.elapsedTurns });
  }
  return ticked;
}

/**
 * Code-level anti-rush guard: blocks jumping stance straight to 亲密 or 随从部下 / 暧昧恋人
 * while a slow-burn direction targeting this NPC is still early.
 */
export function isDirectionStanceLocked(chatState, npcName) {
  const target = String(npcName || "").trim();
  if (!target) return false;
  const dirs = Array.isArray(chatState?.world?.directions) ? chatState.world.directions : [];
  return dirs.some((d) => {
    if (!d || d.status !== "active") return false;
    if (!inferDirectionSignals(d.text).isStanceShift) return false;
    const targets = Array.isArray(d.targetNpcs) ? d.targetNpcs : [];
    const hit = targets.includes(target) || String(d.text || "").includes(target);
    if (!hit) return false;
    const def = DIRECTION_HORIZONS[d.horizon] || DIRECTION_HORIZONS.mid;
    return (Number(d.progress) || 0) < 55 || (Number(d.elapsedTurns) || 0) < def.minTurns - 1;
  });
}

function getTwistSubApiRule(twist) {
  switch (twist) {
    case "seed":
      return "【本轮变数：初埋缝隙】严禁改动目标立场或直接达成结果！只允许在心事、观察、传闻或处境里埋下一丝细微松动由头。";
    case "pullback":
      return "【本轮变数：拉扯反复（进两步退一步）】对方拉不下脸或生出抵触，本轮允许嘴硬、刻意保持距离或小小唱反调，禁止顺滑妥协。";
    case "assist":
      return "【本轮变数：外部助攻（歪打正着）】可借第三方摩擦、外头吃瘪、环境不便或意外处境，让局势顺理成章朝目标倾斜一小步。";
    case "bystander":
      return "【本轮变数：旁人察觉（连锁溅射）】可让熟悉目标的第三方角色隐约留意到异常变化，生出好奇、试探或新小圈子议论（严守防全知）。";
    case "detour":
      return "【本轮变数：半路波折（绕路化解）】办事或演变途中遇到真实小阻碍（误会、耽搁、消息半真半假或条件不够），须按角色性格迂回推进。";
    case "climax_door":
      return "【本轮变数：临门一脚】铺垫已充分，请把局面推到只差主角自然推一把就能落定的位置；只有正文确实已完成收束时才把「达成」标为 true。";
    default:
      return "【本轮变数：顺水暗推】贴合当前剧情流逝时长与人设自然往前挪一小步，严禁跨步秒变。";
  }
}

export function buildDirectionSubApiBlock(chatState) {
  const dirs = (Array.isArray(chatState?.world?.directions) ? chatState.world.directions : []).filter(
    (d) => d && d.status === "active" && d.text
  );
  if (!dirs.length) return "";
  const lines = dirs.slice(0, MAX_WORLD_DIRECTIONS).map((d) => {
    const def = DIRECTION_HORIZONS[d.horizon] || DIRECTION_HORIZONS.mid;
    const meta = getDirectionPhaseMeta(d);
    const noteLine = d.lastNote ? `｜上次痕迹：${d.lastNote}` : "";
    return `- [${d.id}]（${def.icon}${def.label}·${meta.phaseLabel} ${meta.pct}%·已走${d.elapsedTurns || 0}轮）目标：${d.text}${noteLine}\n  ${getTwistSubApiRule(d.lastTwist)}`;
  });
  return [
    "【🧭 玩家挂出的剧情大方向（长线自动操盘 · 严禁一步到位 OOC）】",
    "请按每条的「本轮变数」自行挑选最合适的载体协同推进（心事/藏起来的打算/当前目标/幕后支线/幕后交集/传闻/公开世界事件/命运钟均可；离场角色严格守防全知，不可凭空知道主角所做之事）。",
    "如需记录进展，在返回 JSON 顶层可选附加 \"大方向进展\": [{\"id\":\"原id\",\"痕迹\":\"<=30字本轮自然进展\",\"达成\":false}]（未进入「临门一脚」且正文未落实前必须保持 false）。",
    ...lines
  ].join("\n");
}

export function applyDirectionUpdatesFromSubApi(chatState, rawUpdates, { floorId = 0 } = {}) {
  if (!Array.isArray(rawUpdates) || !rawUpdates.length) return 0;
  const dirs = chatState?.world?.directions;
  if (!Array.isArray(dirs) || !dirs.length) return 0;
  const safeFloor = Number.isFinite(Number(floorId)) ? Number(floorId) : 0;
  let updated = 0;

  for (const item of rawUpdates) {
    if (!item || typeof item !== "object") continue;
    const id = String(item.id || "").trim();
    const dir = dirs.find((d) => d && d.id === id && d.status === "active");
    if (!dir) continue;
    const note = String(item["痕迹"] || item.note || "").trim().slice(0, 60);
    if (note) {
      dir.lastNote = note;
      updated++;
    }
    const def = DIRECTION_HORIZONS[dir.horizon] || DIRECTION_HORIZONS.mid;
    const canFinish =
      (Number(dir.elapsedTurns) || 0) >= def.minTurns &&
      ((Number(dir.progress) || 0) >= 84 || (Number(dir.elapsedTurns) || 0) >= def.maxTurns);
    if ((item["达成"] === true || item.done === true) && canFinish) {
      dir.status = "done";
      dir.progress = 100;
      dir.doneFloor = safeFloor;
      updated++;
    }
  }
  return updated;
}

/**
 * Only emits a gentle climax doorway hint when a direction is ready to land ("door" phase).
 * Early/mid phases deliberately emit NO per-turn micro-behavior cue to avoid abrupt OOC acting;
 * active directions steer naturally via conflict suppression and background encounter bias instead.
 */
export function buildDirectionStageHints(
  chatState,
  { inSceneNames = [], gmBusyYield = false } = {}
) {
  const dirs = (Array.isArray(chatState?.world?.directions) ? chatState.world.directions : []).filter(
    (d) => d && d.status === "active" && d.text
  );
  if (!dirs.length) return { inSceneLines: [], doorwayLine: "" };

  const inSceneSet = new Set(Array.isArray(inSceneNames) ? inSceneNames : []);
  let doorwayLine = "";

  for (const d of dirs) {
    const meta = getDirectionPhaseMeta(d);
    if (meta.phaseKey !== "door") continue;
    if (!gmBusyYield && !doorwayLine) {
      const targets = Array.isArray(d.targetNpcs) ? d.targetNpcs : [];
      const hitNpc = targets.find((n) => inSceneSet.has(n)) || "";
      const who = hitNpc || targets[0] || "";
      const hintTrace = d.lastNote || (who ? `${who}这边积攒已久的伏笔与铺垫已到火候` : "近期暗中酝酿的局势已到火候");
      doorwayLine = `【水到渠成的剧情契机】${hintTrace}。若本轮气氛顺当，可自然留出一个由主角亲手推动或见证收尾的口子，勿用旁白强行跳结果。`;
    }
  }

  return { inSceneLines: [], doorwayLine };
}
