import {
  CLOCK_FACTIONS,
  CLOCK_OUTCOMES,
  DETAIL_STATUS_FIELDS,
  DIRECTION_HORIZONS,
  MAX_INTERACTIONS,
  MAX_NPC_HABITS,
  MAX_RELATIONS,
  MAX_RUMORS,
  MAX_WORLD_DIRECTIONS,
  NPC_ACTIVITY_MODES,
  NPC_BOND_KINDS,
  NPC_REL_QUICK_PICKS,
  NPC_STANCES,
  NPC_TIERS,
  PLUGIN_NAME,
  SETTINGS_PRESET_DEFS,
  VERSION,
  WB_FIELD_DEFS,
  WB_PRESETS,
  WORLD_EVENT_STAGES,
  WORLD_EVENT_VISIBILITIES,
  WORLD_FLAVOR_DEFS,
  getEnabledDetailFields
} from "./constants.js";
import { normalizeEcho, normalizeNpcCircles, normalizeSubjectiveNotes, normalizeWorldTrend } from "./storage.js";
import {
  fetchModelList,
  getDiagnosticLogs,
  getLastTokenStats,
  isSubApiConfigured,
  testSubApiConnection
} from "./api.js";
import { addClockWithRules, createClock, isDeceased, reviveOrUndoClock } from "./clocks.js";
import { getDirectionPhaseMeta } from "./directions.js";
import { getEffectiveSystemPrompt } from "./engine.js";
import {
  diagnoseEncounterStatus,
  resolveEffectiveInScene,
  resolveNpcBondKind,
  resolveNpcStance,
  resolveNpcTier,
  trimLedger,
  upsertWorldTrend
} from "./livingWorld.js";
import { describeRelationshipNuance, isRomanticBondLabel } from "./relationship.js";
import {
  DEFAULT_PRESET_NAME,
  PROMPT_SLOTS,
  PROMPT_SLOT_IDS,
  WORKSHOP_GUIDES,
  WORKSHOP_L3_CAPS,
  WORKSHOP_WANT_GUIDES,
  comparePresetSlots,
  decodeWorkshopShareCode,
  deleteWorkshopPack,
  deleteWorkshopPreset,
  detectPreferenceConflicts,
  encodeWorkshopShareCode,
  fetchWorkshopResource,
  fuseWorkshopPreset,
  getCardAutoDraft,
  getCharPresetBinding,
  getPreviousRevisionSlots,
  hasSlotOverride,
  identifyCardProfile,
  isOfficialWorkshopUrl,
  lintSlotText,
  loadWorkshopStore,
  normalizeCanonNames,
  normalizeEventTiers,
  normalizeL3IntensityCap,
  normalizeWorkshopPreset,
  renameWorkshopItem,
  resolveHardL3Cap,
  resolveSlotText,
  restorePresetRevision,
  revertSingleSlotToPrev,
  setWorkshopPackEnabled,
  upsertWorkshopPack,
  upsertWorkshopPreset
} from "./workshop.js";
import {
  getActiveMaskCapsules,
  getArousalTier,
  getTraitEvolutionPaceConfig,
  normalizePrivateMask
} from "./maskModulator.js";
import { fastHash, normalizeAliases } from "./text.js";
import { getActiveWorldbookFields, syncWorldbook } from "./worldbook.js";
import { applyPluginUpdate, checkPluginUpdate } from "./host.js";

const POS_ORB_KEY = "npclife_v4_orb_pos";
const POS_WIN_KEY = "npclife_v4_win_rect";
const THEME_KEY = "npclife_v4_theme";
const UPDATE_CHECK_KEY = "npclife_v4_update_check";
const AUTO_CHECK_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const DISMISS_MUTE_MS = 24 * 60 * 60 * 1000;
const DEFAULT_PLUGIN_REPO_URL = "https://github.com/muzi9277/st-npc-life";

const ENCOUNTER_FREQ_LEVELS = [
  { key: "off", label: "关", desc: "仅手动指定优先偶遇，不自动插队" },
  { key: "low", label: "低", desc: "约 10~15 回合不规则喘息 · 高亲密慢热寻觅 / Boss 慢速攒压" },
  { key: "normal", label: "中（推荐）", desc: "约 7~11 回合不规则喘息 · 贴合高亲密三性格递进 / 反派派兵" },
  { key: "high", label: "高", desc: "约 4~7 回合不规则喘息 · 更活跃的重逢、寻觅与敌对试探" }
];

function renderGlobeSvg(gradId = "nl4GlobeBg") {
  return `<svg class="nl4-globe-svg" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <radialGradient id="${gradId}" cx="35%" cy="30%" r="70%">
      <stop offset="0%" stop-color="#8be0ff"/>
      <stop offset="52%" stop-color="#2c84b8"/>
      <stop offset="100%" stop-color="#173a5e"/>
    </radialGradient>
  </defs>
  <circle cx="16" cy="16" r="13" fill="url(#${gradId})" stroke="#f3c57a" stroke-width="1.4"/>
  <path d="M16 3C19.6 6.8 21.3 11.2 21.3 16C21.3 20.8 19.6 25.2 16 29M16 3C12.4 6.8 10.7 11.2 10.7 16C10.7 20.8 12.4 25.2 16 29" stroke="#e9f7ff" stroke-opacity="0.72" stroke-width="1.15"/>
  <path d="M3.6 16H28.4M5.4 10.2C9.2 11.5 22.8 11.5 26.6 10.2M5.4 21.8C9.2 20.5 22.8 20.5 26.6 21.8" stroke="#e9f7ff" stroke-opacity="0.72" stroke-width="1.15"/>
  <path d="M10.5 8.5C12.3 9.2 13.6 10.8 12.8 12.6C12 14.3 9.4 14.2 8.7 12.5C8.1 11 9.2 9.1 10.5 8.5ZM18.4 14.3C20.5 13.8 23.2 15.2 23.4 17.6C23.5 19.6 21.4 21.6 19.5 21.2C17.8 20.8 17.1 18.8 17.4 17.1C17.6 15.8 17.4 14.6 18.4 14.3Z" fill="#7ee0a8" fill-opacity="0.72"/>
</svg>`;
}

function esc(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtTime(ts) {
  if (!ts) return "-";
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function readJsonLS(key, fallback = null) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonLS(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {}
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function renderToggleRow({ title, desc = "", attrs = "", checked = false }) {
  return `
    <div class="nl4-setting-row">
      <div class="nl4-setting-info">
        <div class="nl4-setting-title">${esc(title)}</div>
        ${desc ? `<div class="nl4-setting-desc">${esc(desc)}</div>` : ""}
      </div>
      <div class="nl4-setting-ctrl">
        <label class="nl4-switch">
          <input type="checkbox" ${attrs} ${checked ? "checked" : ""}>
          <span class="nl4-slider"></span>
        </label>
      </div>
    </div>`;
}

function renderControlRow({ title, desc = "", controlHtml = "" }) {
  return `
    <div class="nl4-setting-row">
      <div class="nl4-setting-info">
        <div class="nl4-setting-title">${esc(title)}</div>
        ${desc ? `<div class="nl4-setting-desc">${esc(desc)}</div>` : ""}
      </div>
      <div class="nl4-setting-ctrl">${controlHtml}</div>
    </div>`;
}

export function mountUi(host, engine) {
  if (typeof document === "undefined") {
    return { open() {}, close() {}, toggle() {}, render() {}, destroy() {} };
  }

  let activeTab = "npcs";
  let isOpen = false;
  let selectedNpc = null;
  let editingNpc = null;
  let editingEntry = null;
  let peekedSecretNpc = null;
  let dirSelectedHorizon = "mid";
  let editingDirId = null;
  let editingDirHorizon = "mid";
  let busyText = "";
  let fetchedModels = [];
  let rosterFilter = "";
  let dockSide = "right";
  let dockTimer = null;
  let bootRevealActive = true;
  let bootRevealTimer = null;
  let suppressSubRender = false;
  let pendingDeferredRender = false;
  let focusOutTimer = null;
  let panelNotice = null;
  let noticeTimer = null;
  let pulseTimer = null;
  let deferredPersistTimer = null;
  let lastShownPulseId = "";
  const healTimers = [];
  let isOrbDragging = false;
  let clearArmedUntil = 0;
  let clearArmTimer = null;
  let updatePrompt = null;
  let updateCheckInFlight = false;
  let sessionDismissedUpdate = false;
  let catchUpModal = null;
  let wsDraft = null;
  let wsStagedPresetId = "";
  let wsDraftDirty = false;
  let wsDraftOrigin = "blank"; // "blank" | "saved" | "card_cache" | "ai_fused" | "import"
  let wsDraftBoundChatKey = "";
  let wsStep = 1; // 1 | 2 | 3 | 4
  let wsCustomCache = {
    customGenre: "",
    customIntensity: "",
    customIntimacy: "",
    customScope: ""
  };
  let wsSelection = {
    genre: "",
    customGenre: "",
    intensityId: "normal",
    l3Cap: "normal",
    customIntensity: "",
    customIntensityMildGate: false,
    eventTiers: {
      l1: { tags: [], custom: "" },
      l2: { tags: [], custom: "" },
      l3: { tags: [], custom: "" }
    },
    intimacyLevel: "suggestive",
    customIntimacy: "",
    intimacyScope: "foreshadowed",
    customScope: "",
    canonMode: "off",
    canonWork: "",
    canonNames: []
  };
  let wsNote = "";
  let wsCardProfile = null;
  let wsCardProfileMeta = { generatedAt: 0, fromCache: false };
  let wsIdentifyInFlight = false;
  let wsFuseInFlight = false;
  let wsAsyncReqSeq = 0;
  let wsLastFuseResult = null;
  let wsStep4View = "changes"; // "changes" | "full"
  let wsDiffMode = "prev"; // "prev" | "default"
  let wsEditingSlots = new Set();
  let wsExpandedGuideIds = new Set();
  let wsImportModalOpen = false;
  let wsConfirmModalOpen = false;
  let wsConfirmBindChar = false;
  let wsHistoryModalOpen = false;
  let wsAppliedFlashUntil = 0;
  let wsAppliedFlashTimer = null;
  let wsUrlVal = "";
  let wsPasteVal = "";
  let wsHelpOpen = false;
  let wsPendingScript = null; // { name, code, sourceUrl }
  let wsRenaming = null; // { kind: "preset"|"pack", id, name }
  const persistedOpenDetails = new Set();
  let theme = readJsonLS(THEME_KEY, "dark") === "light" ? "light" : "dark";

  const getSafeViewport = () => ({
    vw: Math.max(320, window.innerWidth || document.documentElement?.clientWidth || 390),
    vh: Math.max(480, window.visualViewport?.height || window.innerHeight || document.documentElement?.clientHeight || 700)
  });

  const resolveLayout = () => {
    const pref = engine.getSettings().uiLayout || "auto";
    if (pref === "mobile" || pref === "desktop") return pref;
    return getSafeViewport().vw <= 760 ? "mobile" : "desktop";
  };

  let root = document.getElementById("nl4-root");
  if (root) root.remove();
  root = document.createElement("div");
  root.id = "nl4-root";
  root.className = "nl4-root";
  root.dataset.theme = theme;
  root.dataset.layout = resolveLayout();
  document.body.appendChild(root);

  // 1. Draggable Floating Globe Orb
  const orb = document.createElement("button");
  orb.id = "nl4-orb";
  orb.type = "button";
  orb.className = "nl4-orb";
  orb.title = `拖动移动 · 轻点开关 ${PLUGIN_NAME}`;
  orb.innerHTML = `${renderGlobeSvg("nl4GlobeOrb")}<span class="nl4-orb-dot" id="nl4-orb-dot"></span>`;
  root.appendChild(orb);

  // 1.5 Brief 3s Floating World Pulse Toast beside the Orb
  const orbPulse = document.createElement("div");
  orbPulse.id = "nl4-orb-pulse";
  orbPulse.className = "nl4-orb-pulse nl4-hidden";
  orbPulse.title = "点击查看活世界动态";
  root.appendChild(orbPulse);

  // 2. Draggable & Resizable Book-Ledger Floating Panel
  const panel = document.createElement("div");
  panel.id = "nl4-panel";
  panel.className = "nl4-panel nl4-hidden";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", PLUGIN_NAME);
  root.appendChild(panel);

  engine.bindUiHooks?.({
    togglePanel: () => {
      if (isOpen) close();
      else {
        activeTab = "world";
        open();
      }
    },
    openPanel: (tab = "world") => {
      if (tab) activeTab = tab;
      open();
    },
    isPanelOpen: () => isOpen,
    notify: (type, text) => notify(type, text),
    getPanelEl: () => panel
  });

  const applyEdgeDockState = (side) => {
    orb.classList.remove("docked-left", "docked-right");
    const autoHide = engine.getSettings().orbAutoHideEdge !== false;
    if (!autoHide || !side || isOrbDragging || bootRevealActive) return;
    const { vw } = getSafeViewport();
    const orbW = 48;
    orb.style.left = side === "left" ? "0px" : `${Math.max(0, vw - orbW)}px`;
    orb.classList.add(side === "left" ? "docked-left" : "docked-right");
  };

  const scheduleEdgeDock = (delayMs = 1200) => {
    if (dockTimer) {
      clearTimeout(dockTimer);
      dockTimer = null;
    }
    if (engine.getSettings().orbAutoHideEdge === false || !dockSide) return;
    dockTimer = setTimeout(() => {
      dockTimer = null;
      applyEdgeDockState(dockSide);
    }, delayMs);
  };

  const applyOrbPos = (pos, snapEdge = false) => {
    const { vw, vh } = getSafeViewport();
    const autoHide = engine.getSettings().orbAutoHideEdge !== false;
    const margin = autoHide ? 0 : 10;
    const orbW = 48;
    const isMobile = vw <= 760;
    const defaultTop = isMobile ? Math.round(vh * 0.38) : vh - 128;
    let left = clamp(pos?.left ?? (autoHide ? vw - orbW : vw - orbW - 14), margin, Math.max(margin, vw - orbW - margin));
    const top = clamp(pos?.top ?? defaultTop, 10, Math.max(10, vh - orbW - 10));

    if (autoHide) {
      const edgeThreshold = snapEdge ? 44 : 24;
      if (!pos) {
        dockSide = left + orbW / 2 < vw / 2 ? "left" : "right";
        left = dockSide === "left" ? 0 : Math.max(0, vw - orbW);
      } else if (left <= edgeThreshold) {
        dockSide = "left";
        left = 0;
      } else if (left + orbW >= vw - edgeThreshold) {
        dockSide = "right";
        left = Math.max(0, vw - orbW);
      } else {
        dockSide = "";
      }
      orb.style.left = `${Math.round(left)}px`;
      orb.style.top = `${Math.round(top)}px`;
      if (dockSide) applyEdgeDockState(dockSide);
      else orb.classList.remove("docked-left", "docked-right");
    } else {
      dockSide = "";
      orb.classList.remove("docked-left", "docked-right");
      if (snapEdge) {
        if (left <= 44) left = 10;
        else if (vw - (left + orbW) <= 44) left = vw - orbW - 10;
      }
      orb.style.left = `${Math.round(left)}px`;
      orb.style.top = `${Math.round(top)}px`;
    }
    return { left: Math.round(left), top: Math.round(top) };
  };
  applyOrbPos(readJsonLS(POS_ORB_KEY), false);

  const centerPanel = () => {
    const { vw, vh } = getSafeViewport();
    const w = Math.min(1040, Math.round(vw * 0.92));
    const h = Math.min(720, Math.round(vh - 64));
    const left = Math.max(10, Math.round((vw - w) / 2));
    const top = Math.max(16, Math.round((vh - h) / 2));
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
    panel.style.width = `${w}px`;
    panel.style.height = `${h}px`;
  };

  const applyWinRect = (rect) => {
    if (!rect || !Number.isFinite(rect.left) || !Number.isFinite(rect.top)) {
      centerPanel();
      return;
    }
    const { vw, vh } = getSafeViewport();
    const w = clamp(rect.width || 980, 560, Math.max(560, vw - 24));
    const h = clamp(rect.height || 680, 420, Math.max(420, vh - 24));
    const left = clamp(rect.left, 6, Math.max(6, vw - 140));
    const top = clamp(rect.top, 6, Math.max(6, vh - 80));
    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(top)}px`;
    panel.style.width = `${Math.round(w)}px`;
    panel.style.height = `${Math.round(h)}px`;
  };
  applyWinRect(readJsonLS(POS_WIN_KEY));

  // Keep orb & panel visible when viewport resizes, keyboard opens, or phone rotates
  const onViewportResize = () => {
    const prevLayout = root.dataset.layout;
    const nextLayout = resolveLayout();
    const layoutChanged = nextLayout !== prevLayout;
    root.dataset.layout = nextLayout;

    // Never wipe panel DOM or thrash geometry while user is typing (mobile soft keyboard triggers resize!)
    if (isPanelTextInputFocused()) {
      return;
    }

    const curLeft = parseFloat(orb.style.left);
    const curTop = parseFloat(orb.style.top);
    if (Number.isFinite(curLeft) && Number.isFinite(curTop)) {
      applyOrbPos({ left: curLeft, top: curTop }, false);
    }
    if (isOpen && nextLayout === "desktop") {
      const pr = panel.getBoundingClientRect();
      applyWinRect({ left: pr.left, top: pr.top, width: pr.width, height: pr.height });
    }
    if (isOpen && layoutChanged) {
      render();
    }
  };
  window.addEventListener("resize", onViewportResize);
  window.addEventListener("orientationchange", onViewportResize);
  window.visualViewport?.addEventListener("resize", onViewportResize);

  // --- Silky GPU-Accelerated Orb Drag (rAF + translate3d + Edge-Tucking) ---
  {
    let drag = null;
    let rafId = 0;
    let pendingDx = 0;
    let pendingDy = 0;

    orb.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      if (dockTimer) {
        clearTimeout(dockTimer);
        dockTimer = null;
      }
      isOrbDragging = true;
      // Remove edge tuck before measuring origLeft so drag never jumps
      orb.classList.remove("docked-left", "docked-right");
      const r = orb.getBoundingClientRect();
      const origLeft = Number.isFinite(parseFloat(orb.style.left)) ? parseFloat(orb.style.left) : r.left;
      const origTop = Number.isFinite(parseFloat(orb.style.top)) ? parseFloat(orb.style.top) : r.top;
      drag = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        origLeft,
        origTop,
        moved: false
      };
      pendingDx = 0;
      pendingDy = 0;
      orb.setPointerCapture?.(e.pointerId);
    });

    orb.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) > 5) {
        drag.moved = true;
        orb.classList.add("dragging");
      }
      if (!drag.moved) return;
      const { vw, vh } = getSafeViewport();
      pendingDx = clamp(drag.origLeft + dx, 0, Math.max(0, vw - 48)) - drag.origLeft;
      pendingDy = clamp(drag.origTop + dy, 8, Math.max(8, vh - 56)) - drag.origTop;
      if (!rafId) {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          if (drag?.moved) {
            orb.style.transform = `translate3d(${pendingDx}px, ${pendingDy}px, 0) scale(0.95)`;
          }
        });
      }
    });

    const finishOrb = (e) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      const wasMoved = drag.moved;
      const finalLeft = drag.origLeft + pendingDx;
      const finalTop = drag.origTop + pendingDy;
      drag = null;
      isOrbDragging = false;
      orb.style.transform = "";
      orb.classList.remove("dragging");
      if (wasMoved) {
        const snapped = applyOrbPos({ left: finalLeft, top: finalTop }, true);
        writeJsonLS(POS_ORB_KEY, snapped);
        scheduleEdgeDock(1100);
      } else {
        toggle();
        scheduleEdgeDock(1400);
      }
    };
    orb.addEventListener("pointerup", finishOrb);
    orb.addEventListener("pointercancel", finishOrb);
  }

  // --- Silky GPU-Accelerated Window Drag (translate3d + rAF + Pointer Capture) & Resize ---
  {
    let winDrag = null;
    let winResize = null;
    let rafId = 0;
    let dx = 0;
    let dy = 0;

    panel.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      if (resolveLayout() === "mobile") return;

      const resizeHandle = e.target.closest(".nl4-resize");
      if (resizeHandle) {
        const r = panel.getBoundingClientRect();
        winResize = { pointerId: e.pointerId, el: resizeHandle, startX: e.clientX, startY: e.clientY, w: r.width, h: r.height };
        resizeHandle.setPointerCapture?.(e.pointerId);
        panel.classList.add("dragging");
        e.preventDefault();
        return;
      }

      const bar = e.target.closest(".nl4-topbar");
      if (bar && !e.target.closest("button, input, select, a")) {
        const r = panel.getBoundingClientRect();
        winDrag = { pointerId: e.pointerId, bar, startX: e.clientX, startY: e.clientY, left: r.left, top: r.top };
        dx = 0;
        dy = 0;
        bar.setPointerCapture?.(e.pointerId);
        bar.classList.add("dragging");
        panel.classList.add("dragging");
        e.preventDefault();
      }
    });

    panel.addEventListener("pointermove", (e) => {
      if (winDrag && e.pointerId === winDrag.pointerId) {
        const { vw, vh } = getSafeViewport();
        dx = clamp(winDrag.left + (e.clientX - winDrag.startX), -220, vw - 140) - winDrag.left;
        dy = clamp(winDrag.top + (e.clientY - winDrag.startY), 0, vh - 60) - winDrag.top;
        if (!rafId) {
          rafId = requestAnimationFrame(() => {
            rafId = 0;
            if (winDrag) panel.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
          });
        }
      } else if (winResize && e.pointerId === winResize.pointerId) {
        const { vw, vh } = getSafeViewport();
        const nextW = clamp(winResize.w + (e.clientX - winResize.startX), 560, vw - 20);
        const nextH = clamp(winResize.h + (e.clientY - winResize.startY), 420, vh - 20);
        if (!rafId) {
          rafId = requestAnimationFrame(() => {
            rafId = 0;
            if (winResize) {
              panel.style.width = `${Math.round(nextW)}px`;
              panel.style.height = `${Math.round(nextH)}px`;
            }
          });
        }
      }
    });

    const endWinAction = (e) => {
      if (winDrag && e.pointerId === winDrag.pointerId) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        const finalLeft = Math.round(winDrag.left + dx);
        const finalTop = Math.round(winDrag.top + dy);
        winDrag.bar.classList.remove("dragging");
        panel.classList.remove("dragging");
        panel.style.transform = "";
        panel.style.left = `${finalLeft}px`;
        panel.style.top = `${finalTop}px`;
        const r = panel.getBoundingClientRect();
        writeJsonLS(POS_WIN_KEY, { left: finalLeft, top: finalTop, width: Math.round(r.width), height: Math.round(r.height) });
        winDrag = null;
      } else if (winResize && e.pointerId === winResize.pointerId) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        panel.classList.remove("dragging");
        const r = panel.getBoundingClientRect();
        writeJsonLS(POS_WIN_KEY, { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) });
        winResize = null;
      }
    };
    panel.addEventListener("pointerup", endWinAction);
    panel.addEventListener("pointercancel", endWinAction);
  }

  const hideOrbPulse = () => {
    orbPulse.classList.add("nl4-hidden");
    if (pulseTimer) {
      clearTimeout(pulseTimer);
      pulseTimer = null;
    }
  };

  const showOrbPulseIfFresh = () => {
    const s = engine.getSettings();
    if (s.showFloatingButton === false || s.showOrbPulse === false || isOpen) {
      hideOrbPulse();
      return;
    }
    const p = engine.getLatestWorldPulse?.();
    if (!p || !p.id || p.id === lastShownPulseId || !p.text) return;
    lastShownPulseId = p.id;
    orbPulse.textContent = p.text;
    const { vw, vh } = getSafeViewport();
    const orbLeft = parseFloat(orb.style.left);
    const orbTop = parseFloat(orb.style.top);
    const leftVal = Number.isFinite(orbLeft) ? orbLeft : Math.max(0, vw - 48);
    const topVal = Number.isFinite(orbTop) ? orbTop : Math.round(vh * 0.4);
    const onLeftSide = dockSide === "left" || (!dockSide && leftVal < vw / 2);
    orbPulse.style.top = `${clamp(topVal + 8, 12, Math.max(12, vh - 46))}px`;
    if (onLeftSide) {
      orbPulse.style.left = `${clamp(leftVal + 54, 10, Math.max(10, vw - 250))}px`;
      orbPulse.style.right = "";
    } else {
      orbPulse.style.left = "";
      orbPulse.style.right = `${clamp(vw - leftVal + 8, 56, Math.max(56, vw - 20))}px`;
    }
    orbPulse.classList.remove("nl4-hidden");
    if (pulseTimer) clearTimeout(pulseTimer);
    pulseTimer = setTimeout(() => {
      pulseTimer = null;
      orbPulse.classList.add("nl4-hidden");
    }, 3500);
  };

  orbPulse.addEventListener("click", () => {
    hideOrbPulse();
    activeTab = "world";
    open();
  });

  const syncOrbStatus = () => {
    const s = engine.getSettings();
    const sync = engine.getUpdateSyncStatus?.() || { state: "idle", latestAssistantFloor: -1, lastProcessedFloor: -1, hasError: false, error: "" };
    const apiOk = isSubApiConfigured(s);
    root.dataset.layout = resolveLayout();
    orb.classList.toggle("nl4-hidden", s.showFloatingButton === false);
    orb.classList.toggle("busy", Boolean(busyText) || Boolean(engine.isBusy?.()));
    orb.classList.toggle("error", Boolean(sync.hasError));
    orb.classList.toggle("outdated", !sync.hasError && sync.state === "outdated");

    const dot = orb.querySelector("#nl4-orb-dot");
    if (dot) {
      dot.classList.remove("warn", "error", "outdated");
      if (sync.hasError) dot.classList.add("error");
      else if (!apiOk) dot.classList.add("warn");
      else if (sync.state === "outdated") dot.classList.add("outdated");
    }

    if (sync.hasError) {
      const flLabel = sync.latestAssistantFloor >= 0 ? `第 ${sync.latestAssistantFloor} 楼` : "当前楼层";
      orb.title = `❌ ${flLabel}更新失败（${sync.error || "点击查看详情"}）· 轻点打开 ${PLUGIN_NAME}`;
    } else if (!apiOk) {
      orb.title = `⚠️ 未配置副 API · 轻点打开 ${PLUGIN_NAME}`;
    } else if (sync.state === "outdated") {
      orb.title = `🟠 最新第 ${sync.latestAssistantFloor} 楼尚未更新（当前停在第 ${sync.lastProcessedFloor >= 0 ? sync.lastProcessedFloor : "—"} 楼）· 轻点打开 ${PLUGIN_NAME}`;
    } else if (sync.state === "ok") {
      orb.title = `✅ 已同步至最新第 ${sync.latestAssistantFloor} 楼 · 拖动移动 · 轻点开关 ${PLUGIN_NAME}`;
    } else {
      orb.title = `拖动移动 · 轻点开关 ${PLUGIN_NAME}`;
    }

    if (s.orbAutoHideEdge === false) {
      dockSide = "";
      orb.classList.remove("docked-left", "docked-right");
    } else if (!isOrbDragging) {
      if (dockSide === "left" || dockSide === "right") {
        applyEdgeDockState(dockSide);
      } else {
        orb.classList.remove("docked-left", "docked-right");
      }
    }
    showOrbPulseIfFresh();
  };

  const maybeAutoCheckUpdate = () => {
    if (engine.getSettings().autoCheckUpdate === false) return;
    if (updateCheckInFlight || sessionDismissedUpdate || updatePrompt) return;
    if (typeof host?.getST !== "function" || !host.getST()) return;
    const rec = readJsonLS(UPDATE_CHECK_KEY, {}) || {};
    const now = Date.now();
    if (now - (Number(rec.lastCheckedAt) || 0) < AUTO_CHECK_COOLDOWN_MS) return;
    if (now < (Number(rec.dismissedUntil) || 0)) return;
    updateCheckInFlight = true;
    Promise.resolve(checkPluginUpdate(host, { currentVersion: VERSION }))
      .then((res) => {
        const latestRec = readJsonLS(UPDATE_CHECK_KEY, {}) || {};
        writeJsonLS(UPDATE_CHECK_KEY, { ...latestRec, lastCheckedAt: Date.now() });
        if (!res?.ok || !res.hasUpdate) return;
        if (res.mode === "manual" && res.remoteVersion && latestRec.dismissedVersion === res.remoteVersion) return;
        if (sessionDismissedUpdate || updatePrompt) return;
        updatePrompt = { stage: "available", info: res, error: "", shortCommitHash: "" };
        if (isOpen) render();
      })
      .catch(() => {
        const latestRec = readJsonLS(UPDATE_CHECK_KEY, {}) || {};
        writeJsonLS(UPDATE_CHECK_KEY, { ...latestRec, lastCheckedAt: Date.now() });
      })
      .finally(() => {
        updateCheckInFlight = false;
      });
  };

  const open = () => {
    isOpen = true;
    hideOrbPulse();
    panel.classList.remove("nl4-hidden");
    render();
    engine.syncActivePackDom?.();
    engine.ensureOfficialPackCatalog?.().catch(() => {});
    maybeAutoCheckUpdate();
  };

  const close = () => {
    isOpen = false;
    editingNpc = null;
    editingEntry = null;
    peekedSecretNpc = null;
    panelNotice = null;
    if (updatePrompt && updatePrompt.stage !== "updating") {
      updatePrompt = null;
    }
    if (catchUpModal && !catchUpModal.committing) {
      catchUpModal = null;
    }
    wsImportModalOpen = false;
    wsConfirmModalOpen = false;
    wsHistoryModalOpen = false;
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    panel.classList.add("nl4-hidden");
    engine.syncActivePackDom?.();
  };

  const toggle = () => (isOpen ? close() : open());

  const mountStEntryPoints = () => {
    const menu = document.getElementById("extensionsMenu");
    if (menu && !document.getElementById("nl4-ext-menu-item")) {
      const item = document.createElement("div");
      item.id = "nl4-ext-menu-item";
      item.className = "list-group-item flex-container flexGap5 interactable";
      item.innerHTML = `<i class="fa-solid fa-earth-asia"></i><span>${esc(PLUGIN_NAME)}</span>`;
      item.addEventListener("click", open);
      menu.appendChild(item);
    }

    const drawer = document.getElementById("extensions_settings2") || document.getElementById("extensions_settings");
    if (drawer && !document.getElementById("nl4-st-drawer-box")) {
      const box = document.createElement("div");
      box.id = "nl4-st-drawer-box";
      box.innerHTML = `
        <div class="inline-drawer">
          <div class="inline-drawer-toggle inline-drawer-header">
            <b>${esc(PLUGIN_NAME)} <small>v${esc(VERSION)}</small></b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
          </div>
          <div class="inline-drawer-content">
            <p style="margin:6px 0;opacity:.8;font-size:12px">轻点屏幕上的「小地球」悬浮球或下方按钮打开可拖动浮窗。</p>
            <button type="button" class="menu_button menu_button_icon" id="nl4-open-from-drawer" style="display:inline-flex;align-items:center;justify-content:center;width:auto;min-width:fit-content;max-width:100%;height:auto;aspect-ratio:auto;padding:6px 14px;white-space:nowrap;writing-mode:horizontal-tb;">打开「活世界」浮窗</button>
          </div>
        </div>`;
      box.querySelector("#nl4-open-from-drawer")?.addEventListener("click", open);
      drawer.appendChild(box);
    }
  };

  const renderTopbar = (_settings, chatState) => {
    const isMob = resolveLayout() === "mobile";
    const isEngineRunning = Boolean(engine.isBusy?.());
    const isAnyBusy = Boolean(busyText) || isEngineRunning;
    const sync = engine.getUpdateSyncStatus?.();
    const cu = engine.getCatchUpStatus?.() || { mode: "manual", behindCount: 1 };
    let syncBadgeHtml = "";
    if (isEngineRunning && busyText) {
      syncBadgeHtml = ` · <span class="nl4-sync-outdated">⏳ ${esc(busyText)}</span>`;
    } else if (!isEngineRunning && sync && sync.latestAssistantFloor >= 0) {
      if (sync.hasError) {
        syncBadgeHtml = ` · <span class="nl4-sync-error" title="${esc(sync.error || "更新失败")}">🔴 #${esc(sync.latestAssistantFloor)}失败</span>`;
      } else if (sync.state === "outdated") {
        syncBadgeHtml = ` · <span class="nl4-sync-outdated" title="已记录到第 ${esc(sync.lastProcessedFloor >= 0 ? sync.lastProcessedFloor : "—")} 楼，最新为第 ${esc(sync.latestAssistantFloor)} 楼">🟠 #${esc(sync.latestAssistantFloor)}未更</span>`;
      } else if (sync.state === "ok") {
        syncBadgeHtml = ` · <span class="nl4-sync-ok" title="已同步至最新第 ${esc(sync.latestAssistantFloor)} 楼">✅ #${esc(sync.latestAssistantFloor)}已更</span>`;
      }
    }
    let primaryBtnHtml = "";
    if (isEngineRunning) {
      primaryBtnHtml = `<button type="button" class="nl4-btn nl4-btn-danger ${isMob ? "nl4-btn-sm" : ""}" data-act="stop-update" title="立即终止正在运行的更新或追平（下轮会自动补齐）">${isMob ? "⏹ 停止" : "⏹ 停止更新"}</button>`;
    } else if (cu.mode === "cold_start") {
      primaryBtnHtml = `<button type="button" class="nl4-btn nl4-btn-catchup ${isMob ? "nl4-btn-sm" : ""}" data-act="run-catchup-cold" title="老存档中途空降：零剧透真值探针 + 自动建档确认单" ${isAnyBusy ? "disabled" : ""}>${isMob ? "追平初始化" : "追平剧情 (中途初始化)"}</button>`;
    } else if (cu.mode === "incremental") {
      primaryBtnHtml = `<button type="button" class="nl4-btn nl4-btn-catchup ${isMob ? "nl4-btn-sm" : ""}" data-act="run-catchup-inc" title="严格不读旧世界书，仅用漏更楼层非破坏性追平至最新" ${isAnyBusy ? "disabled" : ""}>${isMob ? `追平(+${esc(cu.behindCount)}楼)` : `追平剧情 (+${esc(cu.behindCount)}楼)`}</button>`;
    } else if (cu.mode === "synced") {
      primaryBtnHtml = `<button type="button" class="nl4-btn nl4-btn-synced ${isMob ? "nl4-btn-sm" : ""}" disabled title="当前已同步至最新楼层">已同步</button>`;
    } else {
      primaryBtnHtml = `<button type="button" class="nl4-btn nl4-btn-primary ${isMob ? "nl4-btn-sm" : ""}" data-act="run-now" ${isAnyBusy ? "disabled" : ""}>${isMob ? "更新" : "手动更新"}</button>`;
    }
    const ws = engine.getActiveWorkshopStatus?.() || { hasActive: false, activeName: "", autoPaused: false };
    const wsFlashCls = Date.now() < wsAppliedFlashUntil ? " is-flash" : "";
    let wsTopPillHtml = "";
    if (ws.autoPaused) {
      wsTopPillHtml = `<button type="button" class="nl4-ws-top-pill is-warn" data-act="ws-jump-workshop" title="当前预设已触发托底保护暂停，点此去工坊查看">⚠ 托底中</button>`;
    } else if (ws.hasActive) {
      wsTopPillHtml = `<span class="nl4-ws-top-pill is-active${wsFlashCls}" title="当前聊天正在使用：${esc(ws.activeName)}">🧪 ${esc(ws.activeName)}<button type="button" class="nl4-ws-top-x" data-act="ws-topbar-clear" title="切回默认模式" aria-label="切回默认模式">✕</button></span>`;
    } else if (!isMob) {
      wsTopPillHtml = `<span class="nl4-ws-top-pill">活世界 · 默认</span>`;
    }
    return `
      <div class="nl4-topbar" title="按住标题栏自由拖动，双击居中复位">
        <div class="nl4-brand">
          <div class="nl4-brand-globe">${renderGlobeSvg("nl4GlobeTop")}</div>
          <div class="nl4-brand-text">
            <div class="nl4-title-row">
              <h2 class="nl4-title">${esc(PLUGIN_NAME)}</h2>
              ${wsTopPillHtml}
            </div>
            <p class="nl4-subtitle">v${esc(VERSION)}${syncBadgeHtml}${chatState.storyTime ? ` · ${isMob ? "" : "剧情时间 "}${esc(chatState.storyTime)}` : isMob ? "" : " · 独立活世界引擎"}</p>
          </div>
        </div>
        <div class="nl4-top-actions">
          ${primaryBtnHtml}
          <button type="button" class="nl4-btn nl4-btn-sm" data-act="run-core" title="只更新标为 ⭐ 核心的角色" ${isAnyBusy ? "disabled" : ""}>
            ${isMob ? "仅核心" : "⭐ 仅更核心"}
          </button>
          <button type="button" class="nl4-btn nl4-btn-sm" data-act="toggle-theme" title="切换墨砚/宣纸主题">${isMob ? (theme === "dark" ? "☀" : "🌙") : theme === "dark" ? "☀ 宣纸" : "🌙 墨砚"}</button>
          <button type="button" class="nl4-btn nl4-btn-sm nl4-help-btn" data-act="toggle-wiki" title="常见问答与上手指引（内置离线，不耗 Token）" aria-label="帮助">?</button>
          <button type="button" class="nl4-btn nl4-btn-sm nl4-desktop-only" data-act="center-win" title="窗口居中复位">复位</button>
          <button type="button" class="nl4-btn nl4-btn-sm" data-act="close" aria-label="关闭">✕</button>
        </div>
      </div>`;
  };

  const renderRightBookTabs = (chatState) => {
    const livingCount = Object.keys(chatState.npcs || {}).filter((n) => !isDeceased(chatState, n)).length;
    const activeClocks = (chatState.world?.clocks || []).filter((c) => c.status === "active" || c.status === "triggered").length;
    const tabs = [
      { id: "npcs", label: "人物", badge: livingCount || "" },
      { id: "world", label: "活世界", badge: activeClocks || "" },
      { id: "workshop", label: "工坊", badge: "" },
      { id: "api", label: "接口", badge: "" },
      { id: "settings", label: "设置", badge: "" }
    ];
    return `
      <nav class="nl4-nav" aria-label="主导航">
        ${tabs
          .map(
            (t) => `
          <button type="button" class="nl4-nav-item ${activeTab === t.id ? "active" : ""}" data-tab="${t.id}">
            ${t.badge ? `<span class="nl4-nav-badge">${esc(t.badge)}</span>` : ""}
            <span class="nl4-nav-label">${esc(t.label)}</span>
          </button>`
          )
          .join("")}
      </nav>`;
  };

  const renderFoot = (settings, budgetSnap) => {
    const apiOk = isSubApiConfigured(settings);
    const routeText = !apiOk
      ? "未配置副 API（绝不调主模型）"
      : `${settings.api.direct !== false ? "直连" : "转发"} · ${settings.api.model}`;
    const lastTok = getLastTokenStats();
    return `
      <div class="nl4-foot">
        <span class="nl4-foot-item"><span class="nl4-dot ${apiOk ? "" : "warn"}"></span>${esc(routeText)}</span>
        <span class="nl4-foot-item">本轮请求：${esc(budgetSnap.used)} / ${esc(budgetSnap.cap)}</span>
        ${
          lastTok
            ? `<span class="nl4-foot-right">上次约 ${esc(lastTok.tokens)} Token<span class="nl4-desktop-only">（世界书 ${esc(lastTok.worldbookChars)} 字 · 卡片 ${esc(lastTok.cardChars)} 字）</span></span>`
            : `<span class="nl4-foot-right nl4-desktop-only">拖动标题栏可移动 · 右下角可缩放</span>`
        }
      </div>`;
  };

  const isPanelTextInputFocused = () => {
    const ae = typeof document !== "undefined" ? document.activeElement : null;
    return Boolean(
      ae &&
        panel.contains(ae) &&
        (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA" || ae.tagName === "SELECT" || ae.isContentEditable)
    );
  };

  const renderDirectionsSection = (chatState) => {
    const allDirs = Array.isArray(chatState?.world?.directions) ? chatState.world.directions : [];
    const openDirs = allDirs.filter((d) => d && d.status !== "done" && d.text);
    const doneDirs = allDirs.filter((d) => d && d.status === "done" && d.text).slice(-4).reverse();

    const listHtml = openDirs.length
      ? `<div class="nl4-dir-list">
          ${openDirs
            .map((d) => {
              const hKey = DIRECTION_HORIZONS[d.horizon] ? d.horizon : "mid";
              const meta = getDirectionPhaseMeta(d);
              if (editingDirId === d.id) {
                const editHorizonBtns = ["near", "mid", "long"]
                  .map((hk) => {
                    const hd = DIRECTION_HORIZONS[hk];
                    return `<button type="button" class="nl4-dir-hbtn nl4-dir-edit-hbtn${editingDirHorizon === hk ? " active" : ""}" data-act="pick-edit-dir-horizon" data-horizon="${hk}">${esc(hd.icon)} ${esc(hd.label)} <span class="nl4-muted">${esc(hd.rangeLabel)}</span></button>`;
                  })
                  .join("");
                return `<div class="nl4-dir-item nl4-dir-item-editing">
                  <textarea id="nl4-dir-edit-input" class="nl4-textarea" rows="2" placeholder="修改大方向内容">${esc(d.text)}</textarea>
                  <div class="nl4-dir-compose-row" style="margin-top:6px">
                    <div class="nl4-dir-horizons" role="group" aria-label="修改预计轮数">${editHorizonBtns}</div>
                    <div class="nl4-dir-item-actions">
                      <button type="button" class="nl4-btn nl4-btn-primary nl4-btn-sm" data-act="save-direction" data-id="${esc(d.id)}">保存</button>
                      <button type="button" class="nl4-btn nl4-btn-sm" data-act="cancel-edit-direction">取消</button>
                    </div>
                  </div>
                </div>`;
              }
              const twistTag =
                meta.twistLabel && d.status === "active"
                  ? `<span class="nl4-badge">${esc(meta.twistLabel)}</span>`
                  : "";
              const quickHorizonPills = ["near", "mid", "long"]
                .map((hk) => {
                  const hd = DIRECTION_HORIZONS[hk];
                  return `<button type="button" class="nl4-dir-mhbtn${hKey === hk ? " active" : ""}" data-act="switch-dir-horizon" data-id="${esc(d.id)}" data-horizon="${hk}" title="点击随时切换为「${esc(hd.label)}（${esc(hd.rangeLabel)}）」">${esc(hd.icon)}${esc(hd.label)}</button>`;
                })
                .join("");
              const noteHtml = d.lastNote
                ? `<div class="nl4-dir-note">${esc(d.lastNote)}</div>`
                : `<div class="nl4-dir-note nl4-muted">随机火候发酵中（已走 ${esc(d.elapsedTurns || 0)} 轮 · 可随时点上面切换周期或点「改」改字）</div>`;
              return `<div class="nl4-dir-item${d.status === "paused" ? " paused" : ""}">
                <div class="nl4-dir-item-head">
                  <div class="nl4-dir-item-title">
                    <span class="nl4-dir-mini-horizons" role="group" aria-label="切换周期">${quickHorizonPills}</span>
                    ${twistTag}
                    <span>${esc(d.text)}</span>
                  </div>
                  <div class="nl4-dir-item-actions">
                    <button type="button" class="nl4-btn nl4-btn-sm" data-act="edit-direction" data-id="${esc(d.id)}">改</button>
                    <button type="button" class="nl4-btn nl4-btn-sm" data-act="nudge-direction" data-id="${esc(d.id)}" title="手动加一点火候">推一把</button>
                    <button type="button" class="nl4-btn nl4-btn-sm" data-act="toggle-direction" data-id="${esc(d.id)}">${d.status === "paused" ? "继续" : "暂停"}</button>
                    <button type="button" class="nl4-btn nl4-btn-sm" data-act="complete-direction" data-id="${esc(d.id)}" title="标记为已完成">达成</button>
                    <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-danger" data-act="del-direction" data-id="${esc(d.id)}">删</button>
                  </div>
                </div>
                <div class="nl4-dir-prog-row">
                  <div class="nl4-dir-prog"><div class="nl4-dir-prog-fill" style="width:${esc(meta.pct)}%"></div></div>
                  <span class="nl4-dir-prog-text">${esc(meta.phaseLabel)} · ${esc(meta.pct)}%</span>
                </div>
                ${noteHtml}
              </div>`;
            })
            .join("")}
        </div>`
      : "";

    const doneHtml = doneDirs.length
      ? `<details class="nl4-dir-done" data-details-id="dir-done-list"><summary class="nl4-muted" style="cursor:pointer">已达成的大方向（${doneDirs.length} 条）</summary><div class="nl4-dir-list" style="margin-top:6px">${doneDirs
          .map(
            (d) => `<div class="nl4-dir-item done"><div class="nl4-dir-item-head"><span>✅ ${esc(d.text)}${d.lastNote ? ` <span class="nl4-muted">（${esc(d.lastNote)}）</span>` : ""}</span><button type="button" class="nl4-btn nl4-btn-sm nl4-btn-danger" data-act="del-direction" data-id="${esc(d.id)}">删</button></div></div>`
          )
          .join("")}</div></details>`
      : "";

    const horizonBtns = ["near", "mid", "long"]
      .map((hk) => {
        const hDef = DIRECTION_HORIZONS[hk];
        return `<button type="button" class="nl4-dir-hbtn${dirSelectedHorizon === hk ? " active" : ""}" data-act="pick-dir-horizon" data-horizon="${hk}">${esc(hDef.icon)} ${esc(hDef.label)} <span class="nl4-muted">${esc(hDef.rangeLabel)}</span></button>`;
      })
      .join("");

    const canAdd = openDirs.length < MAX_WORLD_DIRECTIONS;
    return `<div class="nl4-box nl4-dir-box" id="nl4-sec-directions">
      <div class="nl4-card-head" style="margin-bottom:6px">
        <h3 class="nl4-h3">🧭 剧情大方向${openDirs.length ? ` <span class="nl4-dir-count">${openDirs.length}/${MAX_WORLD_DIRECTIONS}</span>` : ""}</h3>
        <span class="nl4-muted" style="font-size:11.5px">写入后随时可改内容或点切换周期</span>
      </div>
      ${listHtml}
      <div class="nl4-dir-compose">
        <textarea id="nl4-dir-input" class="nl4-textarea" rows="2" placeholder="用一句大白话写下想慢慢发生的结果或后台行动（如：让不服我的A慢慢变成最听话的随从 / 让离场的B悄悄去查匿名信 / 让这阵子轻松过几天日常）" ${canAdd ? "" : "disabled"}></textarea>
        <div class="nl4-dir-compose-row">
          <div class="nl4-dir-horizons" role="group" aria-label="多久看到最终结果">
            ${horizonBtns}
          </div>
          <button type="button" class="nl4-btn nl4-btn-primary nl4-btn-sm" data-act="add-direction" ${canAdd ? "" : "disabled"}>${canAdd ? "＋ 挂入大方向" : `已满 ${MAX_WORLD_DIRECTIONS} 条`}</button>
        </div>
        <div class="nl4-muted" style="font-size:11px">不用自己分类——插件会自动识别涉及谁、联动哪些后台模块，并按所选区间随机酝酿与加入波折，绝不下一轮秒变。</div>
      </div>
      ${doneHtml}
    </div>`;
  };

  const hasUnsavedPanelDraft = () => {
    if (editingNpc != null || editingEntry != null || editingDirId != null) return true;
    if (activeTab === "workshop" && (wsDraftDirty || wsIdentifyInFlight || wsFuseInFlight)) return true;
    const dirInp = panel.querySelector("#nl4-dir-input");
    if (dirInp && String(dirInp.value || "").trim()) return true;
    for (const d of panel.querySelectorAll("details[data-details-id][open]")) {
      for (const inp of d.querySelectorAll("input, textarea")) {
        if (inp.type === "checkbox" || inp.type === "radio" || inp.type === "hidden" || inp.type === "number") continue;
        if (inp.id === "nl4-sys-prompt-edit" && inp.dataset.dirty !== "true") continue;
        if (String(inp.value || "").trim()) return true;
      }
    }
    return false;
  };

  const refreshFootAndOrb = () => {
    syncOrbStatus();
    if (!isOpen) return;
    const footEl = panel.querySelector(".nl4-foot");
    if (footEl) {
      footEl.outerHTML = renderFoot(engine.getSettings(), engine.getBudget().snapshot());
    }
  };

  const updateSettingsSilently = (updater) => {
    suppressSubRender = true;
    try {
      engine.updateSettings(updater);
    } finally {
      suppressSubRender = false;
    }
    refreshFootAndOrb();
  };

  const FREQ_SLIDER_GRADS = [
    "linear-gradient(90deg, #6b7280, #94a3b8)",
    "linear-gradient(90deg, #4b86b4, #7cc4e8)",
    "linear-gradient(90deg, #cf8e38, #f0c26b)",
    "linear-gradient(90deg, #d6623d, #f49b56)"
  ];
  const FREQ_RAIL_GRAD = "linear-gradient(90deg, #64748b 0%, #4b86b4 34%, #e5a857 68%, #e06d44 100%)";
  const FREQ_KNOB_COLORS = ["#94a3b8", "#6cb8e6", "#e5a857", "#e8764c"];
  const INTERVAL_SLIDER_GRADS = [
    "linear-gradient(90deg, #d89b48, #f0c26b)",
    "linear-gradient(90deg, #7fb069, #a8d08d)",
    "linear-gradient(90deg, #4b9c8e, #79cbb8)",
    "linear-gradient(90deg, #4b86b4, #7cc4e8)",
    "linear-gradient(90deg, #4b86b4, #7cc4e8)"
  ];
  const INTERVAL_RAIL_GRAD = "linear-gradient(90deg, #e5a857 0%, #82b366 34%, #4b9c8e 68%, #5b9bd5 100%)";
  const INTERVAL_KNOB_COLORS = ["#e5a857", "#82b366", "#4b9c8e", "#5b9bd5", "#4b86b4"];
  const INTERVAL_LABELS = [
    "每 1 轮自动更新（实时跟进）",
    "每 2 轮自动更新（省流防撞车）",
    "每 3 轮自动更新（轻量慢推）",
    "每 4 轮自动更新（低频省流）",
    "每 5 轮自动更新（极简省流）"
  ];

  const syncRangeTrackVisual = (inputEl, val, minVal, maxVal, grads, knobColors = []) => {
    if (!inputEl) return;
    const span = Math.max(1, maxVal - minVal);
    const idx = Math.max(0, Math.min(grads.length - 1, Math.round(val - minVal)));
    const pct = Math.max(0, Math.min(100, Math.round(((val - minVal) / span) * 100)));
    const grad = grads[idx] || grads[0];
    const knobColor = knobColors[idx] || "";
    if (inputEl.style?.setProperty) {
      inputEl.style.setProperty("--nl4-pct", `${pct}%`);
      inputEl.style.setProperty("--nl4-grad", grad);
    }
    const box = inputEl.closest?.(".nl4-range-box");
    const fillEl = box?.querySelector?.(".nl4-range-fill");
    if (fillEl?.style) {
      const clipVal = `inset(0 ${100 - pct}% 0 0 round 999px)`;
      fillEl.style.clipPath = clipVal;
      fillEl.style.webkitClipPath = clipVal;
    }
    const knobEl = box?.querySelector?.(".nl4-range-knob");
    if (knobEl?.style) {
      knobEl.style.left = `${pct}%`;
      if (knobColor) knobEl.style.borderColor = knobColor;
    }
  };

  const detectActiveSettingsPreset = (s) => {
    if (!s || typeof s !== "object") return "";
    const lw = s.livingWorld || {};
    const wb = s.worldbook || {};
    const pace = lw.stageInjectPace || (lw.stageInjectEnabled === false ? "off" : "normal");
    if ((!lw.stageInjectEnabled || pace === "off") && wb.writeTarget === "off") return "silent";
    if (wb.injectMode === "minimal" && pace === "restrained") return "coexist";
    if ((lw.arbiterMode || "off") !== "off" && lw.arcIntensity === "lively") return "ensemble";
    if (
      wb.injectMode === "full" &&
      pace === "normal" &&
      (lw.arbiterMode || "off") === "off" &&
      (s.autoUpdateInterval ?? 1) === 1
    ) {
      return "balanced";
    }
    return "";
  };

  const refreshPresetCardHighlight = () => {
    if (!isOpen) return;
    const activePreset = detectActiveSettingsPreset(engine.getSettings());
    for (const cardBtn of panel.querySelectorAll('[data-act="apply-settings-preset"]')) {
      cardBtn.classList.toggle("active", cardBtn.dataset.preset === activePreset);
    }
  };

  const scheduleDeferredPersist = (syncWb = false) => {
    if (deferredPersistTimer) clearTimeout(deferredPersistTimer);
    deferredPersistTimer = setTimeout(() => {
      deferredPersistTimer = null;
      suppressSubRender = true;
      Promise.resolve(engine.persistState(null, syncWb))
        .catch(() => {})
        .finally(() => {
          suppressSubRender = false;
          refreshFootAndOrb();
        });
    }, 180);
  };

  const applySettingsPreset = async (key) => {
    const def = SETTINGS_PRESET_DEFS.find((x) => x.key === key);
    if (!def) return;
    engine.updateSettings((s) => {
      s.enabled = true;
      s.autoUpdate = true;
      if (key === "coexist") {
        s.autoUpdateInterval = 2;
        s.livingWorld.enabled = true;
        s.livingWorld.stageInjectEnabled = true;
        s.livingWorld.stageInjectPace = "restrained";
        s.livingWorld.encounterFrequency = "low";
        s.livingWorld.arbiterMode = "off";
        s.livingWorld.arcIntensity = "normal";
        s.worldbook.writeTarget = "chat";
        s.worldbook.nativeInjectFallback = true;
        s.worldbook.injectMode = "minimal";
        s.worldbook.customFields = [...WB_PRESETS.minimal];
      } else if (key === "balanced") {
        s.autoUpdateInterval = 1;
        s.livingWorld.enabled = true;
        s.livingWorld.stageInjectEnabled = true;
        s.livingWorld.stageInjectPace = "normal";
        s.livingWorld.encounterFrequency = "normal";
        s.livingWorld.arbiterMode = "off";
        s.livingWorld.arcIntensity = "normal";
        s.livingWorld.worldEventPace = "normal";
        s.worldbook.writeTarget = "chat";
        s.worldbook.nativeInjectFallback = true;
        s.worldbook.injectMode = "full";
        s.worldbook.customFields = [...WB_PRESETS.full];
      } else if (key === "ensemble") {
        s.autoUpdateInterval = 1;
        s.livingWorld.enabled = true;
        s.livingWorld.stageInjectEnabled = true;
        s.livingWorld.stageInjectPace = "normal";
        s.livingWorld.encounterFrequency = "high";
        s.livingWorld.arbiterMode = "auto";
        s.livingWorld.arcIntensity = "lively";
        s.livingWorld.worldEventPace = "lively";
        s.worldbook.writeTarget = "chat";
        s.worldbook.nativeInjectFallback = true;
        s.worldbook.injectMode = "full";
        s.worldbook.customFields = [...WB_PRESETS.full];
      } else if (key === "silent") {
        s.autoUpdateInterval = 2;
        s.livingWorld.enabled = true;
        s.livingWorld.stageInjectEnabled = false;
        s.livingWorld.stageInjectPace = "off";
        s.livingWorld.encounterFrequency = "off";
        s.livingWorld.arbiterMode = "off";
        s.worldbook.writeTarget = "off";
        s.worldbook.nativeInjectFallback = false;
      }
      return s;
    });
    await engine.persistState(null, true).catch(() => {});
    notify("success", `已切换为「${def.icon} ${def.label}」方案`);
  };

  const flushApiInputs = () => {
    const els = panel.querySelectorAll("[data-api]");
    if (!els.length) return;
    updateSettingsSilently((s) => {
      for (const el of els) {
        if (el.tagName === "SELECT") continue;
        const k = el.dataset.api;
        if (!k) continue;
        if (el.type === "checkbox") s.api[k] = el.checked;
        else if (el.type === "number") s.api[k] = Number(el.value);
        else s.api[k] = el.value.trim();
      }
      return s;
    });
  };

  const renderNoticeHtml = () => {
    if (!panelNotice) return "";
    const actHtml = panelNotice.action
      ? ` <button type="button" class="nl4-notice-act" data-act="${esc(panelNotice.action.act)}">${esc(panelNotice.action.label)}</button>`
      : "";
    return `<div id="nl4-panel-notice" class="nl4-notice nl4-notice-${esc(panelNotice.type)}" data-act="dismiss-notice" title="点击关闭提示"><span>${esc(panelNotice.text)}</span>${actHtml}</div>`;
  };

  const renderCatchUpModalHtml = () => {
    if (!catchUpModal?.proposal) return "";
    const p = catchUpModal.proposal;
    const chars = Array.isArray(p.characters) ? p.characters : [];
    const dorms = Array.isArray(p.dormantCandidates) ? p.dormantCandidates : [];
    const selApp = catchUpModal.selectedAppeared || new Set();
    const selDorm = catchUpModal.selectedDormant || new Set();
    const srcParts = [];
    if (p.usedMapReduce) srcParts.push(`裸奔分片速读 ${p.chunkCount || 1} 片`);
    if (p.verifiedWbCount > 0) srcParts.push(`已验证世界书 ${p.verifiedWbCount} 条`);
    if (p.externalPromptCount > 0) srcParts.push(`外部提示词 ${p.externalPromptCount} 槽`);
    if (!srcParts.length) srcParts.push("纯正文直接初始化");
    if (p.targetFloor >= 0) srcParts.push(`至 #${p.targetFloor} 楼`);

    const appearedRows = chars.length
      ? chars
          .map((ch) => {
            const checked = selApp.has(ch.name) ? "checked" : "";
            const presenceBadge = ch.isPresent
              ? `<span class="nl4-badge nl4-badge-scene">在场</span>`
              : `<span class="nl4-badge">离场</span>`;
            const stanceBadge = ch.stance ? `<span class="nl4-badge">${esc(ch.stance)}</span>` : "";
            const bondBadge = ch.bondKind ? `<span class="nl4-badge">${esc(ch.bondKind)}</span>` : "";
            return `
              <label class="nl4-catchup-row">
                <input type="checkbox" data-catchup-appeared="${esc(ch.name)}" ${checked}>
                <div class="nl4-catchup-info">
                  <div class="nl4-catchup-head">
                    <b>${esc(ch.name)}</b>
                    ${presenceBadge}
                    ${stanceBadge}
                    ${bondBadge}
                  </div>
                  ${ch.summary ? `<div class="nl4-catchup-desc">${esc(ch.summary)}</div>` : ""}
                </div>
              </label>`;
          })
          .join("")
      : `<div class="nl4-muted" style="padding:8px 2px">未识别到已登场的具名角色。</div>`;

    const dormantSection = dorms.length
      ? `
        <details class="nl4-catchup-dormant" data-details-id="catchup-dormant">
          <summary>发现 ${esc(dorms.length)} 位未登场的设定角色（已防剧透隔离，默认不勾选）</summary>
          <div class="nl4-catchup-dormant-note">勾选后将强制锁死为「未照面 / 幕后潜伏」（离场、中立），仅允许幕后演进，禁止空降当前现场。</div>
          <div class="nl4-catchup-list">
            ${dorms
              .map((d) => {
                const checked = selDorm.has(d.id) ? "checked" : "";
                return `
                  <label class="nl4-catchup-row">
                    <input type="checkbox" data-catchup-dormant="${esc(d.id)}" ${checked}>
                    <div class="nl4-catchup-info">
                      <div class="nl4-catchup-head">
                        <b>${esc(d.name)}</b>
                        <span class="nl4-badge">未照面 / 幕后潜伏</span>
                      </div>
                      ${d.summary ? `<div class="nl4-catchup-desc">${esc(d.summary)}</div>` : ""}
                    </div>
                  </label>`;
              })
              .join("")}
          </div>
        </details>`
      : "";

    const totalPicked = selApp.size + selDorm.size;
    return `
      <div class="nl4-modal-backdrop" role="dialog" aria-modal="true" aria-label="角色入库确认单">
        <div class="nl4-catchup-modal">
          <div class="nl4-update-modal-head">
            <span>📋 角色入库确认单</span>
            <button type="button" class="nl4-modal-close" data-act="catchup-cancel" aria-label="取消">✕</button>
          </div>
          <div class="nl4-catchup-meta">
            <div>${esc(srcParts.join(" · "))}${p.tokens ? ` · 约 ${esc(p.tokens)} Token` : ""}</div>
            ${p.sceneSnapshot ? `<div class="nl4-catchup-scene">当前现场：${esc(p.sceneSnapshot)}</div>` : ""}
          </div>
          <div class="nl4-catchup-toolbar">
            <span>已登场角色（${esc(selApp.size)} / ${esc(chars.length)}）</span>
            <div class="nl4-row-gap">
              <button type="button" class="nl4-btn nl4-btn-sm" data-act="catchup-select-all">全选</button>
              <button type="button" class="nl4-btn nl4-btn-sm" data-act="catchup-select-none">全不选</button>
            </div>
          </div>
          <div class="nl4-catchup-list">${appearedRows}</div>
          ${dormantSection}
          <div class="nl4-update-modal-actions">
            <button type="button" class="nl4-btn nl4-btn-sm" data-act="catchup-cancel" ${catchUpModal.committing ? "disabled" : ""}>取消</button>
            <button type="button" class="nl4-btn nl4-btn-primary nl4-btn-sm" data-act="catchup-confirm" ${catchUpModal.committing ? "disabled" : ""}>
              ${catchUpModal.committing ? "写入中…" : `确认写入 (${esc(totalPicked)} 人)`}
            </button>
          </div>
        </div>
      </div>`;
  };

  const renderUpdateModalHtml = () => {
    if (!updatePrompt) return "";
    const info = updatePrompt.info || {};
    const repoUrl = info.remoteUrl || DEFAULT_PLUGIN_REPO_URL;
    if (updatePrompt.stage === "updating") {
      return `
        <div class="nl4-modal-backdrop" role="dialog" aria-modal="true" aria-label="插件更新提示">
          <div class="nl4-update-modal">
            <div class="nl4-update-modal-head"><span>⏳ 正在拉取更新…</span></div>
            <div class="nl4-update-modal-body">正在通过酒馆拉取最新插件文件，请稍候几秒，暂时不要关闭页面。</div>
          </div>
        </div>`;
    }
    if (updatePrompt.stage === "done") {
      const hashNote = updatePrompt.shortCommitHash ? `（${esc(updatePrompt.shortCommitHash)}）` : "";
      return `
        <div class="nl4-modal-backdrop" role="dialog" aria-modal="true" aria-label="插件更新完成">
          <div class="nl4-update-modal">
            <div class="nl4-update-modal-head">
              <span>✅ 更新完成</span>
              <button type="button" class="nl4-modal-close" data-act="update-modal-close" aria-label="关闭">✕</button>
            </div>
            <div class="nl4-update-modal-body">已成功拉取最新版本${hashNote}，刷新酒馆页面后即可生效！</div>
            <div class="nl4-update-modal-actions">
              <button type="button" class="nl4-btn nl4-btn-primary nl4-btn-sm" data-act="update-modal-reload">🔄 立即刷新页面</button>
              <button type="button" class="nl4-btn nl4-btn-sm" data-act="update-modal-close">稍后自己刷新</button>
            </div>
          </div>
        </div>`;
    }
    if (updatePrompt.stage === "error") {
      return `
        <div class="nl4-modal-backdrop" role="dialog" aria-modal="true" aria-label="插件更新失败">
          <div class="nl4-update-modal">
            <div class="nl4-update-modal-head">
              <span>⚠️ 更新未能完成</span>
              <button type="button" class="nl4-modal-close" data-act="update-modal-close" aria-label="关闭">✕</button>
            </div>
            <div class="nl4-update-modal-body">${esc(updatePrompt.error || "更新失败，请稍后重试")}</div>
            <div class="nl4-update-modal-actions">
              <a class="nl4-btn nl4-btn-sm" href="${esc(repoUrl)}" target="_blank" rel="noopener noreferrer">前往仓库</a>
              <button type="button" class="nl4-btn nl4-btn-sm" data-act="update-modal-close">知道了</button>
            </div>
          </div>
        </div>`;
    }
    const bodyText = info.canAutoUpdate
      ? `作者已在 Git 仓库推送了新版本（当前 v${esc(VERSION)}${info.branch ? ` · ${esc(info.branch)}` : ""}），是否现在一键拉取更新？`
      : `检测到新版本 v${esc(info.remoteVersion || "")}（当前 v${esc(VERSION)}）。当前为手动解压安装，请前往仓库下载覆盖。`;
    return `
      <div class="nl4-modal-backdrop" role="dialog" aria-modal="true" aria-label="发现插件新版本">
        <div class="nl4-update-modal">
          <div class="nl4-update-modal-head">
            <span>✨ 发现插件新版本</span>
            <button type="button" class="nl4-modal-close" data-act="update-modal-dismiss" aria-label="关闭">✕</button>
          </div>
          <div class="nl4-update-modal-body">${bodyText}</div>
          <div class="nl4-update-modal-actions">
            ${info.canAutoUpdate ? `<button type="button" class="nl4-btn nl4-btn-primary nl4-btn-sm" data-act="update-modal-confirm">⬇️ 立即更新</button>` : ""}
            <a class="nl4-btn nl4-btn-sm" href="${esc(repoUrl)}" target="_blank" rel="noopener noreferrer">查看仓库</a>
            <button type="button" class="nl4-btn nl4-btn-sm" data-act="update-modal-dismiss">暂不更新</button>
          </div>
        </div>
      </div>`;
  };

  const notify = (type, msg, opts = {}) => {
    const text = String(msg || "");
    if (!text) return;
    host.toast?.[type]?.(text);
    if (!isOpen) return;
    const action = opts?.action && opts.action.label && opts.action.act ? { label: String(opts.action.label), act: String(opts.action.act) } : null;
    panelNotice = { type: type || "info", text, action };
    let noticeEl = panel.querySelector("#nl4-panel-notice");
    if (!noticeEl) {
      noticeEl = document.createElement("div");
      noticeEl.id = "nl4-panel-notice";
      noticeEl.setAttribute("data-act", "dismiss-notice");
      noticeEl.title = "点击关闭提示";
      panel.appendChild(noticeEl);
    }
    noticeEl.className = `nl4-notice nl4-notice-${panelNotice.type}`;
    noticeEl.innerHTML = action
      ? `<span>${esc(text)}</span> <button type="button" class="nl4-notice-act" data-act="${esc(action.act)}">${esc(action.label)}</button>`
      : esc(text);
    if (noticeTimer) clearTimeout(noticeTimer);
    const waitMs = Number.isFinite(Number(opts?.durationMs))
      ? Math.max(1500, Number(opts.durationMs))
      : action
        ? 9000
        : 4500;
    noticeTimer = setTimeout(() => {
      noticeTimer = null;
      panelNotice = null;
      panel.querySelector("#nl4-panel-notice")?.remove();
    }, waitMs);
  };

  const isEditingEntry = (kind, id) =>
    Boolean(editingEntry && editingEntry.kind === kind && String(editingEntry.id) === String(id));

  const ensureEntryId = (item, prefix, idx) => {
    if (item && !item.id) {
      let sig = String(idx);
      try {
        sig = fastHash(JSON.stringify(item));
      } catch {}
      item.id = `${prefix}_leg_${idx}_${sig}`;
    }
    return String(item?.id || "");
  };

  const splitList = (raw, sepRe = /[,，、;\n]+/) =>
    Array.from(
      new Set(
        String(raw || "")
          .split(sepRe)
          .map((x) => x.trim())
          .filter(Boolean)
      )
    );

  const renderOpts = (items, selected) =>
    items
      .map((it) => {
        const [val, label] = Array.isArray(it) ? it : [it, it];
        return `<option value="${esc(val)}" ${String(selected ?? "") === String(val) ? "selected" : ""}>${esc(label)}</option>`;
      })
      .join("");

  const renderInlineForm = (kind, id, fieldsHtml) => `
    <div class="nl4-inline-edit" data-entry-editor="${esc(kind)}" data-entry-id="${esc(id)}">
      <div class="nl4-form-grid">${fieldsHtml}</div>
      <div class="nl4-row-gap" style="margin-top:8px">
        <button type="button" class="nl4-btn nl4-btn-primary nl4-btn-sm" data-act="save-entry" data-kind="${esc(kind)}" data-id="${esc(id)}">保存</button>
        <button type="button" class="nl4-btn nl4-btn-sm" data-act="cancel-entry-edit">取消</button>
      </div>
    </div>`;

  const renderAddDrawer = (summary, act, btnLabel, fieldsHtml, detailsId) => `
    <details style="margin-top:8px" data-details-id="${esc(detailsId)}">
      <summary class="nl4-muted" style="cursor:pointer">${esc(summary)}</summary>
      <div class="nl4-form-grid" style="margin:8px 0">${fieldsHtml}</div>
      <button type="button" class="nl4-btn nl4-btn-primary nl4-btn-sm" data-act="${esc(act)}">${esc(btnLabel)}</button>
    </details>`;

  const focusFirstField = (selector) => {
    try {
      const box = panel.querySelector(selector);
      const el =
        [...(box?.querySelectorAll?.("input") || [])].find((x) => x.type !== "checkbox") ||
        box?.querySelector?.("textarea") ||
        box?.querySelector?.("select");
      el?.focus?.();
    } catch {}
  };

  const ENTRY_SAVERS = {
    meta: ({ chatState, vals }) => {
      chatState.storyTime = String(vals.storyTime || "").trim();
      chatState.playerLocation = String(vals.playerLocation || "").trim();
      chatState.playerAliases = normalizeAliases(splitList(vals.playerAliases));
      return { syncWb: true, msg: "已更新剧情时间与主角坐标" };
    },
    trend: ({ chatState, w, id, vals }) => {
      const idx = (w.trends || []).findIndex((x) => x && x.id === id);
      if (idx < 0) return null;
      const prev = w.trends[idx];
      const cleanContent = String(vals.content || "").trim();
      if (!cleanContent) return { warn: "事件进展内容不能为空" };
      const nextStatus = vals.status === "settled" ? "settled" : "active";
      w.trends[idx] = normalizeWorldTrend(
        {
          ...prev,
          title: vals.title ?? prev.title,
          location: String(vals.location || "").trim() || "全域",
          stage: vals.stage || prev.stage,
          visibility: vals.visibility || prev.visibility,
          status: nextStatus,
          content: cleanContent,
          fallout: vals.fallout ?? prev.fallout,
          settledFloor: nextStatus === "settled" ? (prev.settledFloor >= 0 ? prev.settledFloor : 0) : -1
        },
        { storyTime: prev.storyTime || chatState?.storyTime || "" }
      );
      return { syncWb: false, msg: "已保存活世界事件" };
    },
    clock: ({ w, id, vals }) => {
      const idx = (w.clocks || []).findIndex((x) => x && x.id === id);
      if (idx < 0) return null;
      const prev = w.clocks[idx];
      const cleanTitle = String(vals.title || "").trim();
      if (!cleanTitle) return { warn: "命运钟标题不能为空" };
      const nextScope = vals.scope === "world" ? "world" : "npc";
      const cleanNpc = String(vals.npc || "").trim();
      if (nextScope === "npc" && !cleanNpc) return { warn: "单人危机命运钟请填写关联角色" };
      w.clocks[idx] = createClock({
        ...prev,
        scope: nextScope,
        origin: vals.origin === "dynamic" ? "dynamic" : "main",
        faction: CLOCK_FACTIONS.includes(vals.faction) ? vals.faction : "",
        npc: cleanNpc,
        location: String(vals.location || "").trim(),
        title: cleanTitle,
        elapsedDays: Math.max(0, Math.round(Number(vals.elapsedDays) || 0)),
        deadlineDays: Math.max(1, Math.round(Number(vals.deadlineDays) || 14)),
        outcome: nextScope === "world" ? "world_event" : vals.outcome || prev.outcome || "dead",
        status: ["active", "paused", "resolved", "triggered"].includes(vals.status) ? vals.status : prev.status
      });
      return { syncWb: true, msg: `已保存命运钟「${cleanTitle}」` };
    },
    knows: ({ w, id, vals }) => {
      const item = (w.ledger?.knows || []).find((x) => x && x.id === id);
      if (!item) return null;
      const cleanNpc = String(vals.npc || "").trim();
      const cleanFact = String(vals.fact || "").trim();
      if (!cleanNpc || !cleanFact) return { warn: "角色名与已知事实不能为空" };
      item.npc = cleanNpc;
      item.source = ["witness", "rumor", "peer", "self"].includes(vals.source) ? vals.source : "witness";
      item.fact = cleanFact;
      return { syncWb: false, msg: "已保存知情记录" };
    },
    arc: ({ chatState, w, id, vals }) => {
      const item = (w.arcs || []).find((x) => x && x.id === id);
      if (!item) return null;
      const cleanNpc = String(vals.npc || "").trim();
      if (!cleanNpc) return { warn: "主角 NPC 不能为空" };
      const total = Math.max(1, Math.round(Number(vals.totalSteps) || item.totalSteps || 3));
      const step = Math.max(1, Math.min(total, Math.round(Number(vals.step) || item.step || 1)));
      item.npc = cleanNpc;
      item.partner = String(vals.partner || "").trim();
      item.title = String(vals.title || "").trim();
      item.motif = String(vals.motif || "").trim();
      item.location = String(vals.location || "").trim();
      item.status = ["active", "done", "handover"].includes(vals.status) ? vals.status : "active";
      item.step = step;
      item.totalSteps = total;
      item.lastBeatSummary = String(vals.lastBeatSummary || "").trim();
      item.fallout = String(vals.fallout || "").trim();
      if (item.status !== "active" && !item.completedFloor) {
        item.completedFloor = Math.max(0, chatState.lastProcessedFloor || 0);
      }
      return { syncWb: false, msg: "已保存支线记录" };
    },
    rumor: ({ w, id, vals }) => {
      const item = (w.rumors || []).find((x) => x && x.id === id);
      if (!item) return null;
      const cleanContent = String(vals.content || "").trim();
      if (!cleanContent) return { warn: "传闻内容不能为空" };
      item.location = String(vals.location || "").trim();
      item.originNpc = String(vals.originNpc || "").trim();
      item.isSecret = Boolean(vals.isSecret);
      item.content = cleanContent;
      return { syncWb: false, msg: "已保存传闻" };
    },
    relation: ({ w, id, vals }) => {
      const item = (w.relations || []).find((x) => x && x.id === id);
      if (!item) return null;
      const npcA = String(vals.npcA || "").trim();
      const npcB = String(vals.npcB || "").trim();
      if (!npcA || !npcB || npcA === npcB) return { warn: "请填写两位不同的角色名" };
      item.npcs = [npcA, npcB];
      item.tag = String(vals.tag || "").trim().slice(0, 12) || "关联";
      item.secretTo = String(vals.secretTo || "").trim();
      item.note = String(vals.note || "").trim().slice(0, 160);
      return { syncWb: false, msg: "已保存人物关系" };
    },
    interaction: ({ w, id, vals }) => {
      const item = (w.interactions || []).find((x) => x && x.id === id);
      if (!item) return null;
      const npcsList = splitList(vals.npcs, /[,，、;；×\s]+/);
      const cleanSummary = String(vals.summary || "").trim();
      if (npcsList.length < 2) return { warn: "请至少填写 2 位参与角色（用顿号或逗号分隔）" };
      if (!cleanSummary) return { warn: "事件经过不能为空" };
      item.kind = String(vals.kind || "互动").trim();
      item.npcs = npcsList;
      item.location = String(vals.location || "").trim();
      item.visibility = vals.visibility === "oneway" ? "oneway" : "mutual";
      item.awareNpcs = item.visibility === "oneway" ? [npcsList[0]] : [...npcsList];
      item.summary = cleanSummary;
      item.fallout = String(vals.fallout || "").trim();
      return { syncWb: false, msg: "已保存幕后交互" };
    },
    seg: ({ id, vals }) => {
      const idx = Number(id);
      const cleanContent = String(vals.content || "").trim();
      if (!cleanContent) return { warn: "提示词内容不能为空" };
      editingEntry = null;
      engine.updateSettings((s) => {
        if (s.customSegments?.[idx]) {
          s.customSegments[idx].name = String(vals.name || "").trim() || `自定义段 ${idx + 1}`;
          s.customSegments[idx].role = ["system", "user", "assistant"].includes(vals.role) ? vals.role : "system";
          s.customSegments[idx].position = vals.position || "最前";
          s.customSegments[idx].content = cleanContent;
        }
        return s;
      });
      return { skipPersist: true, msg: "已保存附加提示词段" };
    },
    echo: ({ chatState, w, id, vals }) => {
      const idx = (w.echoes || []).findIndex((x) => x && x.id === id);
      if (idx < 0) return null;
      const prev = w.echoes[idx];
      const cleanCause = String(vals.originCause || "").trim();
      const cleanForm = String(vals.currentForm || "").trim();
      if (!cleanCause || !cleanForm) return { warn: "原事与如今形态不能为空" };
      w.echoes[idx] = normalizeEcho(
        {
          ...prev,
          kind: vals.kind === "npc" && String(vals.owner || "").trim() ? "npc" : "world",
          owner: vals.kind === "npc" ? String(vals.owner || "").trim() : "",
          location: String(vals.location || "").trim(),
          originCause: cleanCause,
          currentForm: cleanForm,
          triggers: vals.triggers || "",
          stage: vals.stage || prev.stage,
          revealed: vals.stage === "surfaced" || vals.stage === "healed" || vals.stage === "resolved" ? true : prev.revealed
        },
        { storyTime: prev.storyTime || chatState?.storyTime || "" }
      );
      return { syncWb: false, msg: "已保存因果余响 / 心底旧印" };
    }
  };

  const WORLD_DELETERS = {
    "del-trend": ["trend", (w, id) => { w.trends = (w.trends || []).filter((x) => x.id !== id); }],
    "del-echo": [
      "echo",
      (w, id, _extraIds = [], extraSig = "") => {
        const list = w.echoes || [];
        const victim = list.find((x) => x && x.id === id);
        const sig = String(extraSig || victim?.originCause || "").trim();
        if (sig) {
          if (!Array.isArray(w.deletedEchoSigs)) w.deletedEchoSigs = [];
          if (!w.deletedEchoSigs.includes(sig)) {
            w.deletedEchoSigs.push(sig);
            if (w.deletedEchoSigs.length > 16) w.deletedEchoSigs = w.deletedEchoSigs.slice(-16);
          }
        }
        w.echoes = list.filter((x) => x && x.id !== id && (!sig || x.originCause !== sig));
      }
    ],
    "del-knows": [
      "knows",
      (w, id, extraIds = []) => {
        const dropSet = new Set([id, ...(Array.isArray(extraIds) ? extraIds : [])].filter(Boolean));
        if (w.ledger?.knows) w.ledger.knows = w.ledger.knows.filter((k) => k && !dropSet.has(k.id));
      }
    ],
    "del-rumor": ["rumor", (w, id) => { w.rumors = (w.rumors || []).filter((r) => r && r.id !== id); }],
    "del-clock": ["clock", (w, id) => { w.clocks = (w.clocks || []).filter((c) => c.id !== id); }],
    "del-interaction": ["interaction", (w, id) => { w.interactions = (w.interactions || []).filter((x) => x.id !== id); }],
    "del-arc": ["arc", (w, id) => { w.arcs = (w.arcs || []).filter((a) => a && a.id !== id); }],
    "del-relation": ["relation", (w, id) => { w.relations = (w.relations || []).filter((r) => r && r.id !== id); }]
  };

  const renderPromiseRowHtml = (p = {}) => `
    <div class="nl4-promise-row" data-promise-id="${esc(p["编号"] || "")}">
      <select class="nl4-input nl4-promise-status" data-p-field="状态">
        ${renderOpts(["进行中", "已完成", "已作废"], p["状态"] || "进行中")}
      </select>
      <input class="nl4-input nl4-promise-time" data-p-field="时间" value="${esc(p["时间"] || "")}" placeholder="时间（选填）">
      <input class="nl4-input nl4-promise-content" data-p-field="内容" value="${esc(p["内容"] || "")}" placeholder="具体约定 / 待办事项 *">
      <input class="nl4-input nl4-promise-result" data-p-field="结果" value="${esc(p["结果"] || "")}" placeholder="完成结果（选填）">
      <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-danger" data-act="remove-promise-row" title="删除此事项">删</button>
    </div>`;

  const TIER_RANK = { core: 0, normal: 1, minor: 2 };
  const TIER_DEFS = [
    { key: "core", label: "⭐ 核心" },
    { key: "normal", label: "🔹 常驻" },
    { key: "minor", label: "▫️ 边缘" }
  ];
  const sortLivingRoster = (names, chatState, inSceneSet) =>
    [...names].sort((a, b) => {
      const aScene = inSceneSet.has(a) ? 0 : 1;
      const bScene = inSceneSet.has(b) ? 0 : 1;
      if (aScene !== bScene) return aScene - bScene;
      const aRank = TIER_RANK[resolveNpcTier(chatState.npcs?.[a])] ?? 1;
      const bRank = TIER_RANK[resolveNpcTier(chatState.npcs?.[b])] ?? 1;
      return aRank - bRank;
    });
  const renderTierBadge = (card, isDeadRow) => {
    if (isDeadRow) return "";
    const tier = resolveNpcTier(card);
    if (tier === "core") return '<span class="nl4-badge nl4-ix-trade">⭐</span>';
    if (tier === "minor") return '<span class="nl4-badge">边缘</span>';
    return "";
  };

  const renderRosterListHtml = (chatState, settings, inScene, filterStr = "") => {
    const godView = settings.livingWorld?.godView === true;
    const allNames = Object.keys(chatState.npcs || {});
    const q = String(filterStr || "").trim().toLowerCase();
    const matchesFilter = (name) => {
      if (!q) return true;
      const c = chatState.npcs[name];
      return `${name} ${(c?.aliases || []).join(" ")} ${c?.["位置"] || ""} ${c?.["身份锚点"] || ""}`.toLowerCase().includes(q);
    };
    const livingNames = sortLivingRoster(
      allNames.filter((n) => !isDeceased(chatState, n) && matchesFilter(n)),
      chatState,
      inScene
    );
    const deadNames = allNames.filter((n) => isDeceased(chatState, n) && matchesFilter(n));

    const renderAffiliationBadge = (card) => {
      if (!card?.affiliationTag) return "";
      if (card.affiliationTag === "在册信徒") {
        const stLabel = card.hostStanding ? ` · ${card.hostStanding}` : "";
        return `<span class="nl4-badge nl4-pack-badge-sect">🏛️ 在册信徒${esc(stLabel)}</span>`;
      }
      if (card.affiliationTag === "门外人") {
        return `<span class="nl4-badge nl4-pack-badge-outsider">🚪 门外人</span>`;
      }
      return "";
    };

    const renderRosterItem = (name, isDeadRow) => {
      const card = chatState.npcs[name];
      const deadInfo = chatState.world?.deceased?.[name];
      const hideSpoiler = isDeadRow && deadInfo && !deadInfo.revealed && !godView;
      const subText = hideSpoiler
        ? "暂无最新动向（沉浸防剧透中）"
        : `${card["位置"] || "未知"} · ${card["当前在做"] || "—"}`;
      return `
        <button type="button" class="nl4-roster-item ${selectedNpc === name ? "active" : ""} ${isDeadRow && !hideSpoiler ? "dead" : ""}" data-select-npc="${esc(name)}">
          <div class="nl4-roster-top">
            <span class="nl4-roster-name">${esc(name)}</span>
            <span>
              ${inScene.has(name) && !isDeadRow ? '<span class="nl4-badge nl4-badge-scene">在场</span>' : ""}
              ${renderAffiliationBadge(card)}
              ${renderTierBadge(card, isDeadRow)}
              ${isDeadRow && !hideSpoiler ? '<span class="nl4-badge nl4-badge-dead">已故</span>' : ""}
              ${card.tracked === false ? '<span class="nl4-badge">暂停</span>' : ""}
            </span>
          </div>
          <div class="nl4-roster-sub">${esc(subText)}</div>
        </button>`;
    };

    return (
      (livingNames.length
        ? livingNames.map((n) => renderRosterItem(n, false)).join("")
        : `<div class="nl4-muted" style="padding:8px 4px">${q ? "无匹配角色" : "暂无在世角色"}</div>`) +
      (deadNames.length
        ? `<details class="nl4-roster-group" data-details-id="roster-deceased" ${deadNames.includes(selectedNpc) || q ? "open" : ""}>
            <summary>🕊️ 已故归档（${deadNames.length}）</summary>
            <div style="display:flex;flex-direction:column;gap:6px">
              ${deadNames.map((n) => renderRosterItem(n, true)).join("")}
            </div>
          </details>`
        : "")
    );
  };

  // Tab 1: Master/Detail Characters + Dedicated Deceased Memorial Archive
  const renderNpcsTab = (settings, chatState) => {
    const latestAssist = host.chat.getRecentAssistantMessages(1)[0];
    const inScene = new Set(
      resolveEffectiveInScene(chatState, latestAssist?.message || "", {
        currentFloor: latestAssist?.message_id ?? null
      })
    );
    const godView = settings.livingWorld?.godView === true;
    const allNames = Object.keys(chatState.npcs || {});
    const livingNames = sortLivingRoster(
      allNames.filter((n) => !isDeceased(chatState, n)),
      chatState,
      inScene
    );
    const deadNames = allNames.filter((n) => isDeceased(chatState, n));

    if (!selectedNpc || !chatState.npcs[selectedNpc]) {
      selectedNpc = livingNames[0] || deadNames[0] || null;
    }

    const isMob = resolveLayout() === "mobile";
    const rosterSearchHtml =
      allNames.length > 5
        ? `<input class="nl4-input" id="nl4-roster-search" type="search" value="${esc(rosterFilter)}" placeholder="${isMob ? "🔍 筛选" : "🔍 筛选角色名 / 别名 / 地点…"}" style="margin-bottom:6px">`
        : "";
    const rosterHtml = `${rosterSearchHtml}<div id="nl4-roster-items" style="display:flex;flex-direction:column;gap:6px">${renderRosterListHtml(chatState, settings, inScene, rosterFilter)}</div>`;

    let detailHtml = `<div class="nl4-empty">点击左侧角色查看幕后详情，或在上方手动添加追踪角色。</div>`;
    if (selectedNpc && chatState.npcs[selectedNpc]) {
      const name = selectedNpc;
      const card = chatState.npcs[name];
      const deadInfo = chatState.world?.deceased?.[name] || null;
      const hideSpoiler = Boolean(deadInfo && !deadInfo.revealed && !godView);
      const tracked = card.tracked !== false;
      const aliasesStr = (card.aliases || []).join("、");
      const promises = Array.isArray(card["未完成事项"]) ? card["未完成事项"] : [];

      if (editingNpc === name) {
        detailHtml = `
          <div class="nl4-box nl4-card-editing">
            <div class="nl4-card-head">
              <h3 class="nl4-h3">编辑角色：${esc(name)}</h3>
              <div class="nl4-row-gap">
                <button type="button" class="nl4-btn nl4-btn-primary nl4-btn-sm" data-act="save-npc" data-npc="${esc(name)}">保存</button>
                <button type="button" class="nl4-btn nl4-btn-sm" data-act="cancel-edit">取消</button>
              </div>
            </div>
            <div class="nl4-form-grid" style="margin-top:10px">
              <label class="nl4-span-2" style="padding:8px 10px;border:1px dashed var(--nl4-accent,#7c9cff);border-radius:8px;background:rgba(124,156,255,.06)">✨ 顺手嘱咐 AI（隐藏项 · 选填，下一轮优先照此演绎并帮你联动填顺下方各栏，消化后自动清空）
                <textarea class="nl4-textarea" rows="2" data-edit="playerDirective" placeholder="例：希望她接下来慢慢变得傲娇嘴硬心软，嘴上嫌弃但暗中护着主角；或：今晚趁主角睡着偷偷摸走钥匙（下方各栏可不填，直接保存）">${esc(card.playerDirective || "")}</textarea>
              </label>
              <label>正式名（修改自动留旧名为别名）<input class="nl4-input" data-edit="newName" value="${esc(name)}"></label>
              <label>别名（顿号/逗号分隔）<input class="nl4-input" data-edit="aliases" value="${esc(aliasesStr)}"></label>
              <label class="nl4-span-2">身份锚点<input class="nl4-input" data-edit="身份锚点" value="${esc(card["身份锚点"])}"></label>
              <label>对主角立场
                <select class="nl4-input" data-edit="对主角立场">
                  <option value="">自动识别（当前：${esc(resolveNpcStance(card))}）</option>
                  ${NPC_STANCES.map((st) => `<option value="${esc(st)}" ${card["对主角立场"] === st ? "selected" : ""}>${esc(st)}</option>`).join("")}
                </select>
              </label>
              <label>重要度
                <select class="nl4-input" data-edit="tier">
                  ${TIER_DEFS.map((t) => `<option value="${esc(t.key)}" ${resolveNpcTier(card) === t.key ? "selected" : ""}>${esc(t.label)}</option>`).join("")}
                </select>
              </label>
              <label>活动模式
                <select class="nl4-input" data-edit="活动模式">
                  <option value="">自动识别</option>
                  ${NPC_ACTIVITY_MODES.map((m) => `<option value="${esc(m)}" ${card["活动模式"] === m ? "selected" : ""}>${esc(m)}</option>`).join("")}
                </select>
              </label>
              <label class="nl4-span-2">关系性质
                <input class="nl4-input" data-edit="关系性质" maxlength="16" value="${esc(card["关系性质"] || "")}" placeholder="自由输入（选填，留空自动识别${resolveNpcBondKind(card) ? `；当前：${esc(resolveNpcBondKind(card))}` : ""}）">
                <div class="nl4-habit-chips" style="margin-top:4px" aria-label="关系性质快捷标签">
                  ${NPC_REL_QUICK_PICKS.map((b) => `<button type="button" class="nl4-habit-chip" data-act="pick-rel-chip" data-val="${esc(b)}">${esc(b)}</button>`).join("")}
                </div>
              </label>
              <label class="nl4-span-2" style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:12px">
                <input type="checkbox" data-edit="nonRomanticLock" ${card.nonRomanticLock ? "checked" : ""}>
                <span>🔒 锁定非恋爱线（清零浪漫值、禁止自动判恋与进入欲念轨）</span>
              </label>
              <label>角色形态
                <select class="nl4-input" data-edit="entityKind" title="普通背景宠物不建档；重要但不会说人话的动物伙伴可切为动物模式防串台">
                  <option value="normal" ${card.entityKind !== "animal" ? "selected" : ""}>正常人物（默认）</option>
                  <option value="animal" ${card.entityKind === "animal" ? "selected" : ""}>🐾 动物伙伴（不会说人话）</option>
                </select>
              </label>
              <label>欲念轨准入
                <select class="nl4-input" data-edit="desireTrackMode" title="控制该角色是否可进入暗面欲念轨（自动判定会排除普通工具人与动物）">
                  <option value="auto" ${(card.desireTrackMode || "auto") === "auto" ? "selected" : ""}>自动判定（推荐）</option>
                  <option value="allow" ${card.desireTrackMode === "allow" ? "selected" : ""}>强制允许</option>
                  <option value="block" ${card.desireTrackMode === "block" ? "selected" : ""}>禁止入池</option>
                </select>
              </label>
              <label>位置<input class="nl4-input" data-edit="位置" value="${esc(card["位置"])}"></label>
              <label>当前状态<input class="nl4-input" data-edit="当前状态" value="${esc(card["当前状态"])}"></label>
              <label class="nl4-span-2">当前在做<input class="nl4-input" data-edit="当前在做" value="${esc(card["当前在做"])}"></label>
              <label class="nl4-span-2">生活状态<input class="nl4-input" data-edit="生活状态" value="${esc(card["生活状态"])}"></label>
              <label class="nl4-span-2">心事<input class="nl4-input" data-edit="心事" value="${esc(card["心事"])}"></label>
              <label class="nl4-span-2">藏起来的打算<input class="nl4-input" data-edit="藏起来的打算" value="${esc(card["藏起来的打算"])}"></label>
              <label>当前目标<input class="nl4-input" data-edit="当前目标" value="${esc(card["当前目标"])}"></label>
              <label>接下来想做<input class="nl4-input" data-edit="接下来想做" value="${esc(card["接下来想做"])}"></label>
              <label class="nl4-span-2">近期关键事件<textarea class="nl4-textarea" rows="2" data-edit="近期关键事件">${esc(card["近期关键事件"])}</textarea></label>
              <label class="nl4-span-2">日常小圈子（最多2个，顿号/逗号分隔）<input class="nl4-input" data-edit="圈子" value="${esc((card["圈子"] || []).join("、"))}" placeholder="如：酒馆常客、码头班组"></label>
              <label class="nl4-span-2">TA 心里怎么记的（每行1条，★开头=极难忘核心记忆，最多4条）<textarea class="nl4-textarea" rows="3" data-edit="主观小记">${esc((card["主观小记"] || []).map((n) => (n.core ? `★${n.text}` : n.text)).join("\n"))}</textarea></label>
              <label class="nl4-span-2">🎬 后台导演倾向备注（仅喂后台导演，永不注入正文）<textarea class="nl4-textarea" rows="2" data-edit="backstageTendencyHint" maxlength="120" placeholder="选填：给后台导演参考的剧情推进倾向，绝不会直漏给主对话">${esc(card.backstageTendencyHint || "")}</textarea></label>
              ${(() => {
                const tags = engine.getActiveDarkSideTags?.() || [];
                if (!tags.length) return "";
                return `<div class="nl4-span-2 nl4-habit-chips" aria-label="专属暗面快捷词条">
                  <span class="nl4-muted" style="font-size:10.5px">专属暗面词条（点击追加）：</span>
                  ${tags.map((tg) => `<button type="button" class="nl4-habit-chip" data-act="append-dark-tag" data-val="${esc(tg)}">＋${esc(tg)}</button>`).join("")}
                </div>`;
              })()}
              ${getEnabledDetailFields(settings).length === 0 ? `<div class="nl4-span-2 nl4-muted" style="font-size:11.5px">💡 细碎状态栏（作息 / 衣着 / 伤势）当前未开后台自动采写；如需随正文自动更新，请在「设置 → 送入正文的档案详略 → 自定义勾选列」勾上对应项。</div>` : ""}
              <label>衣着/随身物<input class="nl4-input" data-edit="衣物/随身物" value="${esc(card["衣物/随身物"])}"></label>
              <label>伤势/体力<input class="nl4-input" data-edit="伤势/体力" value="${esc(card["伤势/体力"])}"></label>
              ${(() => {
                const pm = normalizePrivateMask(card.privateMask);
                const paceCfg = getTraitEvolutionPaceConfig(settings.livingWorld?.traitEvolutionPace || "standard");
                const arInfo = getArousalTier(pm.arousal);
                const gateLabel = pm.inhibitionGate === "open" ? "无刹车" : pm.inhibitionGate === "blindspot" ? "人前盲区" : "仅独处";
                const gateTarget =
                  pm.inhibitionGate === "open"
                    ? "已完全放开"
                    : pm.inhibitionGate === "blindspot"
                      ? `${pm.boldness}/${paceCfg.toOpen}`
                      : `${pm.boldness}/${paceCfg.toBlindspot}`;
                const summaryHint = [pm.facet ? "已设暗面" : "", gateLabel, arInfo.tier > 0 ? arInfo.uiLabel : ""].filter(Boolean).join(" · ");
                const barLevel = arInfo.tier === 0 ? 0 : arInfo.tier === 3 ? 3 : 2;
                return `<details class="nl4-span-2 nl4-mask-drawer" data-details-id="npc-mask-drawer">
                  <summary>🎭 表里反差与暗面 <span class="nl4-muted" style="font-size:11px;font-weight:400">${esc(summaryHint)}</span></summary>
                  <div class="nl4-mask-drawer-body">
                    <label style="display:block">里人格 / 隐秘暗面 ${pm.locked ? '<span class="nl4-badge">🔒 已锁定</span>' : ""}
                      <input class="nl4-input" data-edit="privateFacet" value="${esc(pm.facet)}" maxlength="60" placeholder="留空由副 API 自动提炼，手填则锁定">
                    </label>
                    <div class="nl4-mask-row">
                      <span class="nl4-muted" style="font-size:12px">社交刹车门槛</span>
                      <div class="nl4-seg-group" role="group" aria-label="社交刹车门槛">
                        ${[
                          ["private", "仅独处"],
                          ["blindspot", "人前盲区"],
                          ["open", "无刹车"]
                        ]
                          .map(
                            ([k, lbl]) =>
                              `<button type="button" class="nl4-seg-btn ${pm.inhibitionGate === k ? "active" : ""}" data-act="set-mask-gate" data-npc="${esc(name)}" data-gate="${k}">${lbl}</button>`
                          )
                          .join("")}
                      </div>
                    </div>
                    <div class="nl4-mask-row">
                      <span class="nl4-muted" style="font-size:12px">当前张力：<b>${esc(arInfo.uiLabel)}</b></span>
                      <div class="nl4-row-gap" style="align-items:center">
                        <div class="nl4-arousal-bars" aria-label="张力阶段">
                          <span class="${barLevel >= 1 ? "on" : ""}"></span>
                          <span class="${barLevel >= 2 ? "on" : ""}"></span>
                          <span class="${barLevel >= 3 ? "on critical" : ""}"></span>
                        </div>
                        <button type="button" class="nl4-btn nl4-btn-sm" data-act="reset-mask-calm" data-npc="${esc(name)}">重置冷静</button>
                      </div>
                    </div>
                    <div class="nl4-muted" style="font-size:11px">越界胆量：${esc(gateTarget)}${pm.cooldown > 0 ? ` · 冷却剩余 ${pm.cooldown} 轮` : ""}</div>
                  </div>
                </details>`;
              })()}
              <div class="nl4-span-2 nl4-promise-editor">
                <div class="nl4-card-head" style="margin-bottom:6px">
                  <span class="nl4-muted" style="font-size:12px">未完成事项 / 约定（可增改删）</span>
                  <button type="button" class="nl4-btn nl4-btn-sm" data-act="add-promise-row">＋ 新增事项</button>
                </div>
                <div id="nl4-promise-list" class="nl4-promise-list">
                  ${promises.map((p) => renderPromiseRowHtml(p)).join("")}
                </div>
              </div>
            </div>
          </div>`;
      } else {
        const deathBannerHtml = deadInfo
          ? hideSpoiler
            ? `<div class="nl4-now-banner" style="margin:10px 0">
                <div><b>状态遮罩中（沉浸防剧透）</b></div>
                <div class="nl4-muted" style="margin-top:2px">主角暂未获知该角色最新遭遇，亲临现场或开启「上帝视角」后可见。</div>
              </div>`
            : `<div class="nl4-death-banner">
                <div class="nl4-card-head">
                  <b>🕊️ 已故档案 · ${esc(deadInfo.reason || "已离世")}</b>
                  <button type="button" class="nl4-btn nl4-btn-primary nl4-btn-sm" data-act="revive-npc" data-npc="${esc(name)}">🕊️ 复活 / 撤销死亡</button>
                </div>
                <div class="nl4-muted" style="margin-top:4px">
                  时间：${esc(deadInfo.at || "未知")} · 地点：${esc(deadInfo.location || "未知")} · ${deadInfo.revealed ? "主角已知晓" : "尚未揭晓（上帝视角可见）"}
                </div>
                ${
                  Array.isArray(deadInfo.traces) && deadInfo.traces.length
                    ? `<div style="margin-top:6px;font-size:12.5px"><b>现场遗留痕迹：</b><ul class="nl4-trace-list">${deadInfo.traces.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div>`
                    : ""
                }
              </div>`
          : `<div class="nl4-now-banner" style="margin:10px 0">
              <div><b>此刻正在：</b>${esc(card["当前在做"] || "暂无记录")}</div>
              <div class="nl4-muted" style="margin-top:2px">位置：${esc(card["位置"] || "未知")} · 状态：${esc(card["当前状态"] || "—")}</div>
            </div>`;

        detailHtml = `
          <div class="nl4-box">
            <div class="nl4-card-head">
              <div class="nl4-row-gap">
                <h3 class="nl4-h3">${esc(name)}</h3>
                ${inScene.has(name) && !deadInfo ? '<span class="nl4-badge nl4-badge-scene">在场</span>' : ""}
                ${card.affiliationTag === "在册信徒" ? `<span class="nl4-badge nl4-pack-badge-sect">🏛️ 在册信徒${card.hostStanding ? ` · ${esc(card.hostStanding)}` : ""}</span>` : card.affiliationTag === "门外人" ? '<span class="nl4-badge nl4-pack-badge-outsider">🚪 门外人</span>' : ""}
                ${card.entityKind === "animal" ? '<span class="nl4-badge">🐾 动物伙伴</span>' : ""}
                ${card.nonRomanticLock ? '<span class="nl4-badge">🔒 非恋爱线</span>' : ""}
                ${deadInfo && !hideSpoiler ? '<span class="nl4-badge nl4-badge-dead">已故</span>' : ""}
                ${!tracked ? '<span class="nl4-badge">已暂停</span>' : ""}
                ${(card["圈子"] || []).map((c) => `<span class="nl4-badge nl4-circle-tag">🫧 ${esc(c)}</span>`).join("")}
                ${aliasesStr ? `<span class="nl4-muted">别名：${esc(aliasesStr)}</span>` : ""}
              </div>
              <div class="nl4-row-gap">
                <button type="button" class="nl4-btn nl4-btn-sm" data-act="edit-npc" data-npc="${esc(name)}">编辑</button>
                <button type="button" class="nl4-btn nl4-btn-sm" data-act="toggle-npc" data-npc="${esc(name)}">${tracked ? "暂停" : "恢复"}</button>
                <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-danger" data-act="del-npc" data-npc="${esc(name)}">删除</button>
              </div>
            </div>

            ${deathBannerHtml}
            ${(() => {
              const capsules = getActiveMaskCapsules(card, settings);
              if (!capsules.length) return "";
              return `<div class="nl4-mask-capsules" aria-label="动态面具状态">
                ${capsules
                  .map(
                    (cap) => `<span class="nl4-mask-pill nl4-mask-${esc(cap.tone)}">${esc(cap.label)}<button type="button" class="nl4-mask-x" data-act="clear-mask" data-npc="${esc(name)}" data-kind="${esc(cap.kind)}" title="手动清除此状态" aria-label="清除${esc(cap.label)}">×</button></span>`
                  )
                  .join("")}
              </div>`;
            })()}

            <div class="nl4-stance-bar" title="点选锁定该角色对主角的真实立场（戒备/敌对将在 Depth 1 强制防洗白）">
              <span class="nl4-muted">立场：</span>
              ${NPC_STANCES.map((st) => {
                const curStance = resolveNpcStance(card);
                const cls =
                  st === "亲密"
                    ? "nl4-st-intimate"
                    : st === "友善"
                      ? "nl4-st-friendly"
                      : st === "戒备"
                        ? "nl4-st-guarded"
                        : st === "敌对"
                          ? "nl4-st-hostile"
                          : "nl4-st-neutral";
                return `<button type="button" class="nl4-stance-pill ${cls} ${curStance === st ? "active" : ""}" data-act="set-stance" data-npc="${esc(name)}" data-stance="${esc(st)}">${esc(st)}</button>`;
              }).join("")}
            </div>
            ${(() => {
              const bk = resolveNpcBondKind(card);
              const nu = describeRelationshipNuance(card);
              if (!bk && !nu.label) return "";
              const parts = [bk, nu.label].filter(Boolean).join(" · ");
              return `<div class="nl4-muted" style="font-size:12px;margin:4px 0 6px" title="${esc(nu.reason)}">🤝 关系判断：<b>${esc(parts)}</b>${nu.reason ? ` <span style="opacity:.8">（${esc(nu.reason)}）</span>` : ""}</div>`;
            })()}
            <div class="nl4-stance-bar" title="核心角色每轮必更且可用顶栏「⭐ 仅更核心」精修；常驻与边缘按轮换间隔节省 Token 防偷懒">
              <span class="nl4-muted">重要度：</span>
              ${TIER_DEFS.map((t) => {
                const curTier = resolveNpcTier(card);
                return `<button type="button" class="nl4-stance-pill ${curTier === t.key ? "active" : ""}" data-act="set-tier" data-npc="${esc(name)}" data-tier="${esc(t.key)}">${esc(t.label)}</button>`;
              }).join("")}
            </div>
            <div class="nl4-stance-bar" title="不会说人话的动物伙伴切换为「🐾 动物伙伴」后，将自动清除并永久屏蔽人类传闻与生意交集">
              <span class="nl4-muted">形态：</span>
              <button type="button" class="nl4-stance-pill ${card.entityKind !== "animal" ? "active" : ""}" data-act="set-entity-kind" data-npc="${esc(name)}" data-kind="normal">🧑 正常人物</button>
              <button type="button" class="nl4-stance-pill ${card.entityKind === "animal" ? "active" : ""}" data-act="set-entity-kind" data-npc="${esc(name)}" data-kind="animal">🐾 动物伙伴</button>
            </div>

            <dl class="nl4-dl">
              <dt>身份锚点</dt><dd>${esc(card["身份锚点"] || "—")}</dd>
              <dt>活动模式</dt><dd>${esc(card["活动模式"] || "自动识别")}</dd>
              ${(() => {
                const det = new Set(getEnabledDetailFields(settings));
                return det.has("生活状态") ? `<dt>生活状态</dt><dd>${esc(card["生活状态"] || "—")}</dd>` : "";
              })()}
              <dt>心事</dt><dd>${esc(card["心事"] || "—")}</dd>
              <dt>藏起来的打算</dt><dd>${(() => {
                const secretPlan = String(card["藏起来的打算"] || "").trim();
                if (!secretPlan) return "—";
                if (godView || peekedSecretNpc === name) {
                  return `${esc(secretPlan)}${!godView ? ' <button type="button" class="nl4-btn nl4-btn-sm nl4-peek-hide" data-act="hide-secret">重新隐藏</button>' : ""}`;
                }
                return `<button type="button" class="nl4-secret-mask" data-act="peek-secret" data-npc="${esc(name)}">🔒 暗中意图已隐藏 · 点击临时偷看</button>`;
              })()}</dd>
              <dt>当前目标</dt><dd>${esc(card["当前目标"] || "—")}</dd>
              <dt>接下来想做</dt><dd>${esc(card["接下来想做"] || "—")}</dd>
              <dt>近期关键事件</dt><dd>${esc(card["近期关键事件"] || "—")}</dd>
              ${(() => {
                const det = new Set(getEnabledDetailFields(settings));
                return `${det.has("衣物/随身物") ? `<dt>衣着 / 随身物</dt><dd>${esc(card["衣物/随身物"] || "—")}</dd>` : ""}${det.has("伤势/体力") ? `<dt>伤势 / 体力</dt><dd>${esc(card["伤势/体力"] || "—")}</dd>` : ""}`;
              })()}
              <dt>未完成事项</dt>
              <dd>${
                promises.length
                  ? promises
                      .map((p) => `<div>[${esc(p["状态"])}] ${esc(p["内容"])}${p["结果"] ? ` → ${esc(p["结果"])}` : ""}</div>`)
                      .join("")
                  : "—"
              }</dd>
            </dl>
            ${(() => {
              const notes = Array.isArray(card["主观小记"]) ? card["主观小记"] : [];
              if (!notes.length) return "";
              return `<div class="nl4-diary-box">
                <div class="nl4-muted" style="font-size:11.5px;margin-bottom:4px"><b>📝 TA 心里怎么记的（第一人称主观印象 · 会随立场变化改口）</b></div>
                ${notes
                  .map(
                    (n) =>
                      `<div class="nl4-diary-line">${n.core ? '<span class="nl4-badge nl4-ix-trade">★ 铭记</span> ' : ""}${esc(n.text)}</div>`
                  )
                  .join("")}
              </div>`;
            })()}
            ${(() => {
              const habits = Array.isArray(card.habits) ? card.habits : [];
              const stageMeta = {
                seed: { icon: "🌱", label: "萌芽" },
                forming: { icon: "🌀", label: "养成中" },
                wavering: { icon: "🌗", label: "动摇中" },
                formed: { icon: "🔒", label: "已成型" }
              };
              const srcLabel = { worldbook: "世界书", prose: "剧情养成", panel: "手动定型" };
              const rowsHtml = habits.length
                ? habits
                    .map((h) => {
                      const sm = stageMeta[h.stage] || stageMeta.seed;
                      const src = srcLabel[h.source] || "剧情养成";
                      const canLock = !(h.stage === "formed" && h.locked);
                      const badgeCls =
                        h.stage === "formed"
                          ? "nl4-ix-trade"
                          : h.stage === "wavering"
                            ? "nl4-badge-wavering"
                            : "";
                      return `<div class="nl4-habit-row">
                        <span class="nl4-badge ${badgeCls}">${sm.icon} ${sm.label}</span>
                        <span class="nl4-habit-label">${esc(h.label)}${h.trigger ? ` <span class="nl4-muted">（${esc(h.trigger)}）</span>` : ""}</span>
                        <span class="nl4-muted nl4-habit-meta">${esc(src)}${h.source === "prose" && h.stage !== "formed" ? ` · ${h.hits || 0}次` : ""}</span>
                        <span class="nl4-habit-acts">
                          ${canLock ? `<button type="button" class="nl4-btn nl4-btn-sm" data-act="lock-habit" data-npc="${esc(name)}" data-id="${esc(h.id)}">锁定成型</button>` : ""}
                          <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-danger" data-act="del-habit" data-npc="${esc(name)}" data-id="${esc(h.id)}">删</button>
                        </span>
                      </div>`;
                    })
                    .join("")
                : `<div class="nl4-muted" style="font-size:11.5px">暂无已记录习惯；剧情反复强化或手动添加后，成型特质将覆写初始人设。</div>`;
              const addForm =
                habits.length < MAX_NPC_HABITS
                  ? `<div class="nl4-habit-add">
                      <input class="nl4-input" data-habit-input="label" placeholder="手动添加成型习惯/特质（≤28字）" maxlength="28">
                      <input class="nl4-input nl4-habit-trigger-in" data-habit-input="trigger" placeholder="触发场合（选填，如：被人搭话或独处时）" maxlength="20">
                      <button type="button" class="nl4-btn nl4-btn-primary nl4-btn-sm" data-act="add-habit" data-npc="${esc(name)}">＋ 定型</button>
                    </div>
                    <div class="nl4-habit-chips">
                      <span class="nl4-muted" style="font-size:10.5px">快捷填入：</span>
                      <button type="button" class="nl4-habit-chip" data-act="fill-habit-trigger" data-val="紧张时">紧张时</button>
                      <button type="button" class="nl4-habit-chip" data-act="fill-habit-trigger" data-val="独处时">独处时</button>
                      <button type="button" class="nl4-habit-chip" data-act="fill-habit-trigger" data-val="被追问时">被追问时</button>
                      <button type="button" class="nl4-habit-chip" data-act="fill-habit-trigger" data-val="见到主角时">见到主角时</button>
                      <button type="button" class="nl4-habit-chip" data-act="fill-habit-trigger" data-val="亲密时">亲密时</button>
                    </div>`
                  : `<div class="nl4-muted" style="font-size:11px;margin-top:4px">已满 ${MAX_NPC_HABITS} 条上限，删除后可继续添加。</div>`;
              return `<div class="nl4-habit-box">
                <div class="nl4-muted" style="font-size:11.5px;margin-bottom:5px"><b>🧬 习惯与演化特质（${habits.length}/${MAX_NPC_HABITS} · 成型后覆写初始人设）</b></div>
                ${rowsHtml}
                ${addForm}
              </div>`;
            })()}
          </div>`;
      }
    }

    return `
      <div class="nl4-section">
        <div class="nl4-npc-split">
          <div class="nl4-npc-roster">${rosterHtml}</div>
          <div class="nl4-npc-detail">${detailHtml}</div>
        </div>

        <details class="nl4-box nl4-add-drawer" data-details-id="add-npc" ${allNames.length === 0 ? "open" : ""}>
          <summary>＋ 手动添加角色</summary>
          <div class="nl4-form-grid" style="margin-top:8px">
            <label>角色名 *<input class="nl4-input" id="nl4-add-name" placeholder="如：林霜"></label>
            <label>别名（选填）<input class="nl4-input" id="nl4-add-aliases" placeholder="如：霜姐、林铁匠"></label>
            <label class="nl4-span-2">身份锚点<input class="nl4-input" id="nl4-add-anchor" placeholder="一句定型：身份/性格底色/典型一天作息"></label>
            <label>初始位置<input class="nl4-input" id="nl4-add-loc" placeholder="如：商业街 / 冒险者公会 / 宿舍"></label>
            <label>当前在做<input class="nl4-input" id="nl4-add-doing" placeholder="如：清点物品 / 整理资料"></label>
          </div>
          <div style="margin-top:8px"><button type="button" class="nl4-btn nl4-btn-primary nl4-btn-sm" data-act="add-npc">添加角色</button></div>
        </details>
      </div>`;
  };

  // Tab 2: Living World, World Trends (0-cost), & Fate Clocks
  const renderWorldTab = (settings, chatState) => {
    const lw = settings.livingWorld;
    const w = chatState.world;
    const clocks = w.clocks || [];
    const allTrends = Array.isArray(w.trends) ? w.trends : [];
    const trends = allTrends.filter((t) => t && t.status === "active");
    const settledTrends = allTrends.filter((t) => t && t.status !== "active");
    const activeKnowsAll = (w.ledger?.knows || []).filter((k) => k && k.status !== "done");
    const knows = [];
    const seenPeerPairs = new Map();
    for (const k of [...activeKnowsAll].reverse()) {
      const kid = ensureEntryId(k, "kn", activeKnowsAll.indexOf(k));
      if (k.source === "peer" && !Array.isArray(k.npcs)) {
        const m = String(k.fact || "").match(/^(\[[^\]]+\])\s*对([^：]+)：([\s\S]+)$/);
        if (m && !m[1].includes("(暗中)")) {
          const pairKey = `${[k.npc, m[2]].sort().join("|")}|${m[1]}|${m[3]}`;
          const prev = seenPeerPairs.get(pairKey);
          if (prev) {
            if (!prev.mergedIds.includes(kid)) prev.mergedIds.push(kid);
            if (!prev.displayNpcs.includes(k.npc)) prev.displayNpcs.push(k.npc);
            continue;
          }
          if (knows.length >= 15) continue;
          const wrapped = { ...k, id: kid, _body: `${m[1]} ${m[3]}`, displayNpcs: [k.npc], mergedIds: [kid] };
          seenPeerPairs.set(pairKey, wrapped);
          knows.push(wrapped);
          continue;
        }
      }
      if (knows.length >= 15) continue;
      knows.push(k);
    }
    const queue = (w.queue || []).filter((q) => q.status === "pending");
    const allArcs = Array.isArray(w.arcs) ? w.arcs : [];
    const echoesAll = Array.isArray(w.echoes) ? w.echoes : [];
    const rumorsAll = Array.isArray(w.rumors) ? w.rumors : [];
    const interactionsAll = Array.isArray(w.interactions) ? w.interactions : [];

    const metaBoxHtml = isEditingEntry("meta", "global")
      ? `<div class="nl4-box">
          <div class="nl4-card-head"><h3 class="nl4-h3">⏱️ 编辑剧情时间与主角坐标</h3></div>
          ${renderInlineForm(
            "meta",
            "global",
            `<label>剧情时间<input class="nl4-input" data-entry-field="storyTime" value="${esc(chatState.storyTime || "")}" placeholder="如：YYYY-MM-DD HH:mm 或 第3天 午后"></label>
             <label>主角位置<input class="nl4-input" data-entry-field="playerLocation" value="${esc(chatState.playerLocation || "")}" placeholder="如：冒险者公会大厅"></label>
             <label class="nl4-span-2">主角化名 / 马甲（顿号或逗号分隔）<input class="nl4-input" data-entry-field="playerAliases" value="${esc((chatState.playerAliases || []).join("、"))}" placeholder="无化名可留空"></label>`
          )}
        </div>`
      : `<div class="nl4-box">
          <div class="nl4-card-head">
            <div class="nl4-row-gap">
              <b>⏱️ 剧情坐标：</b>
              <span>${esc(chatState.storyTime || "时间未记录")}</span>
              <span class="nl4-muted">·</span>
              <span>主角位置：${esc(chatState.playerLocation || "未记录")}</span>
              ${(chatState.playerAliases || []).length ? `<span class="nl4-muted">· 化名：${esc(chatState.playerAliases.join("、"))}</span>` : ""}
            </div>
            <button type="button" class="nl4-btn nl4-btn-sm" data-act="edit-entry" data-kind="meta" data-id="global">改</button>
          </div>
          <div class="nl4-jump-bar" aria-label="快捷直达">
            <button type="button" class="nl4-jump-pill" data-act="jump-sec" data-jump="nl4-sec-trends">🌍 事件 ${trends.length}</button>
            <button type="button" class="nl4-jump-pill" data-act="jump-sec" data-jump="nl4-sec-echoes">🌒 因果 ${echoesAll.length}</button>
            <button type="button" class="nl4-jump-pill" data-act="jump-sec" data-jump="nl4-sec-clocks">⏳ 命运钟 ${clocks.length}</button>
            <button type="button" class="nl4-jump-pill" data-act="jump-sec" data-jump="nl4-sec-knows">📒 知情 ${activeKnowsAll.length}</button>
            <button type="button" class="nl4-jump-pill" data-act="jump-sec" data-jump="nl4-sec-arcs">🎬 支线 ${allArcs.length}</button>
            <button type="button" class="nl4-jump-pill" data-act="jump-sec" data-jump="nl4-sec-rumors">📣 传闻 ${rumorsAll.length}</button>
            <button type="button" class="nl4-jump-pill" data-act="jump-sec" data-jump="nl4-sec-interactions">📜 交互 ${interactionsAll.length}</button>
          </div>
        </div>`;

    const stageIcons = { 萌芽: "🌱", 发酵: "🔥", 高潮: "⚡", 尾声: "🌤️" };
    const renderTrendCard = (t, idx) => {
      const tid = ensureEntryId(t, "tr", idx);
      const curStage = WORLD_EVENT_STAGES.includes(t.stage) ? t.stage : t.status === "settled" ? "尾声" : "发酵";
      const curVis = WORLD_EVENT_VISIBILITIES.includes(t.visibility) ? t.visibility : t.scope === "传闻" ? "传闻" : "公开";
      if (isEditingEntry("trend", tid)) {
        return `<div class="nl4-card">${renderInlineForm(
          "trend",
          tid,
          `<label>事件标题<input class="nl4-input" data-entry-field="title" value="${esc(t.title || "")}" placeholder="简短标题"></label>
           <label>影响区域<input class="nl4-input" data-entry-field="location" value="${esc(t.location || "全域")}"></label>
           <label>当前阶段<select class="nl4-input" data-entry-field="stage">${renderOpts(WORLD_EVENT_STAGES, curStage)}</select></label>
           <label>可见范围<select class="nl4-input" data-entry-field="visibility">${renderOpts([["暗流", "暗流（仅涉事方知情）"], ["传闻", "传闻（外头悄声议论）"], ["公开", "公开（众人皆知）"]], curVis)}</select></label>
           <label>状态<select class="nl4-input" data-entry-field="status">${renderOpts([["active", "进行中"], ["settled", "已平息"]], t.status === "active" ? "active" : "settled")}</select></label>
           <label class="nl4-span-2">当前进展 *<textarea class="nl4-textarea" rows="2" data-entry-field="content">${esc(t.content || "")}</textarea></label>
           <label class="nl4-span-2">收尾余波（选填）<input class="nl4-input" data-entry-field="fallout" value="${esc(t.fallout || "")}" placeholder="事件结束后留下的影响或传闻"></label>`
        )}</div>`;
      }
      const stIcon = stageIcons[curStage] || "🌍";
      const invLine = Array.isArray(t.involvedNpcs) && t.involvedNpcs.length ? ` · 涉事：${esc(t.involvedNpcs.join("、"))}` : "";
      const stallLine = t.status === "active" && Number(t.stageRounds) > 0 ? ` · 停驻 ${t.stageRounds} 轮` : "";
      const tierBadge = `<span class="nl4-badge">${esc(t.tierCap || "L2")}</span>`;
      const expLabel = t.exposure === "covert" ? "隐蔽" : t.exposure === "silent" ? "静默" : "明牌";
      const expBadge = `<span class="nl4-badge">${expLabel}</span>`;
      const privBadge = t.isPrivate === true ? `<span class="nl4-badge">🔒 私密</span>` : "";
      const isDesire = t.track === "desire";
      const desireGroupLabels = { solo: "独处偷窥", clash: "修罗场", coop: "姐妹齐心", overpower: "合力控场" };
      const trackBadge = isDesire
        ? `<span class="nl4-badge" style="background:rgba(217,70,138,.2);border-color:rgba(217,70,138,.45)">🔥 ${esc(desireGroupLabels[t.groupMode] || "欲念轨")}</span>`
        : "";
      const unreadBadge = t.unreadDot
        ? `<button type="button" class="nl4-badge" data-act="clear-trend-unread" data-id="${esc(tid)}" title="点击清除未读标记" style="background:rgba(239,68,68,.22);color:#f87171;cursor:pointer;border:1px solid rgba(239,68,68,.4)">● 未读</button>`
        : "";
      const delivLabel =
        t.deliveryState === "in_progress"
          ? `进行中 ${Number(t.inProgressRounds) || 1}/6`
          : t.deliveryState === "consumed"
            ? "已投递完"
            : `待投递 ${Number(t.deliveredCount) || 0}/2`;
      const delivBadge = `<span class="nl4-badge">${delivLabel}</span>`;
      const muteBtnLabel = t.mutedInMainChat ? "🔊 已静音" : "🔇 静音";
      return `
        <div class="nl4-card">
          <div class="nl4-card-head">
            <div><span class="nl4-badge">${stIcon} ${esc(curStage)}</span> ${trackBadge} ${unreadBadge} ${tierBadge} ${expBadge} ${privBadge} ${delivBadge} <span class="nl4-badge">${esc(curVis)}</span> <b>${esc(t.title || t.location || "世界事件")}</b> <span class="nl4-muted">@${esc(t.location || "全域")}${invLine}${stallLine}</span></div>
            <div class="nl4-row-gap">
              <button type="button" class="nl4-btn nl4-btn-sm" data-act="toggle-trend-mute" data-id="${esc(tid)}" title="${t.mutedInMainChat ? "取消静音，恢复向主对话投递" : "静音：仅保留面板记录，不向主对话投递"}">${muteBtnLabel}</button>
              ${t.status === "active" ? `<button type="button" class="nl4-btn nl4-btn-sm nl4-btn-primary" data-act="advance-trend" data-id="${esc(tid)}" title="推进到下一阶段或收尾">${curStage === "尾声" ? "收尾" : "推进"}</button>` : ""}
              <button type="button" class="nl4-btn nl4-btn-sm" data-act="edit-entry" data-kind="trend" data-id="${esc(tid)}">改</button>
              <button type="button" class="nl4-btn nl4-btn-sm" data-act="settle-trend" data-id="${esc(tid)}">${t.status === "active" ? "已平息" : "重新激活"}</button>
              <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-danger" data-act="del-trend" data-id="${esc(tid)}">删</button>
            </div>
          </div>
          <div style="margin-top:4px">${esc(t.content)}</div>
          ${t.fallout ? `<div class="nl4-muted" style="margin-top:2px;font-size:12px">余波：${esc(t.fallout)}</div>` : ""}
        </div>`;
    };

    const trendsHtml = trends.length
      ? trends.map((t, idx) => renderTrendCard(t, idx)).join("")
      : `<div class="nl4-muted">当前无进行中的世界事件。续写剧情时会自动顺水衍生或远方自生（0 额外请求），也可手动添加。</div>`;
    const settledTrendsHtml = settledTrends.length
      ? `<details style="margin-top:6px" data-details-id="world-settled-trends"><summary class="nl4-muted" style="cursor:pointer">📜 已平息世界事件（${settledTrends.length} 条）</summary><div class="nl4-card-list" style="margin-top:6px">${settledTrends.map((t, idx) => renderTrendCard(t, idx + 100)).join("")}</div></details>`
      : "";

    const clocksHtml = clocks.length
      ? clocks
          .map((c, idx) => {
            const cid = ensureEntryId(c, "clk", idx);
            if (isEditingEntry("clock", cid)) {
              const curScope = c.scope === "world" || c.outcome === "world_event" ? "world" : "npc";
              return `<div class="nl4-card">${renderInlineForm(
                "clock",
                cid,
                `<label>类型<select class="nl4-input" data-entry-field="scope">${renderOpts([["npc", "⏳ 单人危机"], ["world", "🌍 世界倒计时"]], curScope)}</select></label>
                 <label>来源<select class="nl4-input" data-entry-field="origin">${renderOpts([["main", "主线/手动"], ["dynamic", "动态大事（占槽）"]], c.origin || "main")}</select></label>
                 <label>状态<select class="nl4-input" data-entry-field="status">${renderOpts([["active", "进行中"], ["paused", "已暂停"], ["resolved", "已解除"], ["triggered", "已触发"]], c.status)}</select></label>
                 <label>阵营（可选）<select class="nl4-input" data-entry-field="faction">${renderOpts([["", "不限"], ...CLOCK_FACTIONS], c.faction || "")}</select></label>
                 <label>关联角色<input class="nl4-input" data-entry-field="npc" value="${esc(c.npc || "")}" placeholder="世界钟可留空"></label>
                 <label>地点<input class="nl4-input" data-entry-field="location" value="${esc(c.location || "")}" placeholder="选填"></label>
                 <label>已过天数<input class="nl4-input" type="number" min="0" data-entry-field="elapsedDays" value="${esc(c.elapsedDays ?? 0)}"></label>
                 <label>期限天数<input class="nl4-input" type="number" min="1" data-entry-field="deadlineDays" value="${esc(c.deadlineDays ?? 14)}"></label>
                 <label class="nl4-span-2">标题 *<input class="nl4-input" data-entry-field="title" value="${esc(c.title || "")}"></label>
                 <label class="nl4-span-2">到期后果（单人危机）<select class="nl4-input" data-entry-field="outcome">${renderOpts(Object.entries(CLOCK_OUTCOMES).map(([k, v]) => [k, `${v.icon} ${v.label}`]), c.outcome)}</select></label>`
              )}</div>`;
            }

            const isWorld = c.scope === "world" || c.outcome === "world_event";
            const meta = CLOCK_OUTCOMES[c.outcome] || CLOCK_OUTCOMES.dead;
            const hiddenSpoiler = !isWorld && c.status === "triggered" && !c.revealed && !lw.godView;
            const remDays = Math.max(0, (Number(c.deadlineDays) || 14) - (Number(c.elapsedDays) || 0));
            const statusText = hiddenSpoiler
              ? "状态未知（沉浸防剧透中，开启上帝视角或回现场揭晓）"
              : c.status === "triggered"
                ? `已触发：${meta.icon} ${meta.label}（${c.revealed ? "已揭晓" : "未揭晓"}）`
                : c.status === "paused"
                  ? "已暂停"
                  : c.status === "resolved"
                    ? "已解除"
                    : `已过 ${c.elapsedDays} / ${c.deadlineDays} 天（剩余 ${remDays} 天 · 后果：${meta.icon}${meta.label}）`;
            const scopeBadge = isWorld
              ? c.origin === "dynamic"
                ? `<span class="nl4-badge nl4-ix-trade">🌍 动态大事${c.faction ? `·${esc(c.faction)}` : ""}</span>`
                : '<span class="nl4-badge nl4-badge-scene">🌍 主线倒计时</span>'
              : '<span class="nl4-badge">⏳ 单人危机</span>';

            return `
              <div class="nl4-card">
                <div class="nl4-card-head">
                  <div class="nl4-row-gap">${scopeBadge}${c.npc ? `<b>${esc(c.npc)}</b> · ` : ""}${esc(c.title)}${c.location ? ` <span class="nl4-muted">@${esc(c.location)}</span>` : ""}</div>
                  <div class="nl4-row-gap">
                    <button type="button" class="nl4-btn nl4-btn-sm" data-act="edit-entry" data-kind="clock" data-id="${esc(cid)}">改</button>
                    ${c.status === "triggered" ? `<button type="button" class="nl4-btn nl4-btn-sm nl4-btn-primary" data-act="revive-clock" data-id="${esc(cid)}">复活 / 撤销</button>` : ""}
                    ${c.status === "active" || c.status === "paused" ? `<button type="button" class="nl4-btn nl4-btn-sm" data-act="toggle-clock" data-id="${esc(cid)}">${c.status === "paused" ? "恢复" : "暂停"}</button>` : ""}
                    ${c.status !== "resolved" ? `<button type="button" class="nl4-btn nl4-btn-sm" data-act="resolve-clock" data-id="${esc(cid)}">解除</button>` : ""}
                    <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-danger" data-act="del-clock" data-id="${esc(cid)}">删</button>
                  </div>
                </div>
                <div class="nl4-muted">${esc(statusText)}</div>
              </div>`;
          })
          .join("")
      : `<div class="nl4-muted">暂无命运钟。可手动添加（支持主线/动态世界钟与单人危机）、扫描世界书，或开启自动挂钟。</div>`;

    const activeDynCount = clocks.filter(
      (c) => c && (c.scope === "world" || c.outcome === "world_event") && c.origin === "dynamic" && c.status !== "resolved" && c.status !== "triggered"
    ).length;
    const maxDynCap = Number.isFinite(Number(lw.maxDynamicWorldClocks)) ? Number(lw.maxDynamicWorldClocks) : 1;
    const arbSummary = w.arbiterMeta?.lastSummary || "";
    const knowsSourceOpts = [["witness", "亲见"], ["rumor", "传闻"], ["peer", "交集"], ["self", "自身"]];

    const selectedFlavors = new Set(Array.isArray(lw.worldFlavors) ? lw.worldFlavors : []);
    const flavorPanelHtml = `
      <div class="nl4-box">
        <div class="nl4-card-head">
          <h3 class="nl4-h3">🎨 世界风味偏好与活人感（0 额外请求）</h3>
          <span class="nl4-muted" style="font-size:11.5px">风味最多选 2 个（不选 = 跟随原卡正文）</span>
        </div>
        <div class="nl4-flavor-chips" style="margin-top:8px">
          ${WORLD_FLAVOR_DEFS.map(
            (f) => `<button type="button" class="nl4-flavor-chip ${selectedFlavors.has(f.key) ? "active" : ""}" data-act="toggle-flavor" data-flavor="${esc(f.key)}" title="${esc(f.hint)}">${esc(f.label)}</button>`
          ).join("")}
        </div>
        <div class="nl4-setting-list" style="margin-top:8px">
          ${renderToggleRow({ title: "自动创造与推演活世界事件", desc: "0 额外请求：世界会顺水衍生或远方自生事态并分阶段演进与收尾（与设置页联动，默认开）", attrs: 'data-lw="worldTrendsEnabled"', checked: lw.worldTrendsEnabled !== false })}
          ${renderToggleRow({ title: "延时因果与心底旧印（默认盲盒防剧透）", desc: "0 额外请求：记录大事伏笔并沉睡数轮，撞绳才唤醒演进（支持加深/走偏/治愈；未显露前默认藏起来防剧透）", attrs: 'data-lw="echoesEnabled"', checked: lw.echoesEnabled !== false })}
          ${renderControlRow({
            title: "活世界事件推演节奏",
            desc: "控制后台催推防停滞与自动新起事件的频度（克制最省字数，均衡最稳，热闹更活跃）",
            controlHtml: `<select class="nl4-input nl4-select-sm" data-lw="worldEventPace">
              <option value="calm" ${lw.worldEventPace === "calm" ? "selected" : ""}>克制（不抢戏 · 约 4 轮起风）</option>
              <option value="normal" ${(lw.worldEventPace || "normal") === "normal" ? "selected" : ""}>均衡（推荐 · 约 2 轮推演）</option>
              <option value="lively" ${lw.worldEventPace === "lively" ? "selected" : ""}>热闹（积极推进与起风）</option>
            </select>`
          })}
          ${renderToggleRow({ title: "本地灵感微风签", desc: "每轮零成本随出一缕天时、闲话与生活小质感，专治后台复读（默认开）", attrs: 'data-lw="breezeEnabled"', checked: lw.breezeEnabled !== false })}
          ${renderToggleRow({ title: "核心/常驻第一人称主观小记", desc: "记下 TA 带有个人偏见的心里话，支持陈年印象闪回与立场改口（默认开）", attrs: 'data-lw="subjectiveMemoryEnabled"', checked: lw.subjectiveMemoryEnabled !== false })}
          ${renderToggleRow({ title: "自然离返场生活节奏", desc: "聊够几轮且自己有事办时提醒自然告辞，重逢时带回离场后的小变化（默认开）", attrs: 'data-lw="naturalLeaveEnabled"', checked: lw.naturalLeaveEnabled !== false })}
        </div>
      </div>`;

    const wbIdxStats = engine.getWorldbookIndexStatus?.() || { total: 0, unmet: 0, met: 0, anchoredCount: 0, hash: "", indexing: false };
    const wbIdxStatusText = wbIdxStats.indexing
      ? "索引构建中…"
      : wbIdxStats.total > 0 || wbIdxStats.hash
        ? `已缓存 ${wbIdxStats.total} 个实体（未见锚点 ${wbIdxStats.unmet} · 已初见 ${wbIdxStats.met}${wbIdxStats.anchoredCount ? ` · 反向引流 ${wbIdxStats.anchoredCount}` : ""}）`
        : "尚未建立探索索引（回合保存后会自动后台异步建索，也可点右侧手动重建）";
    const wbIndexBoxHtml = `
      <div class="nl4-box" id="nl4-sec-wb-index">
        <div class="nl4-card-head">
          <div>
            <h3 class="nl4-h3">📚 世界书探索索引</h3>
            <div class="nl4-muted" style="font-size:11.5px;margin-top:2px">${esc(wbIdxStatusText)}</div>
          </div>
          <button type="button" class="nl4-btn nl4-btn-sm" data-act="rebuild-wb-index" ${wbIdxStats.indexing || busyText ? "disabled" : ""}>🔄 重建世界书探索索引</button>
        </div>
      </div>`;

    const ws = engine.getActiveWorkshopStatus?.() || { hasActive: false, dormant: false, overriddenOff: false, activeName: "", lastPausedName: "", autoPaused: false, lastFallback: "" };
    let packBannerHtml = "";
    if (ws.hasActive) {
      const label = ws.dormant
        ? `💤 「${ws.activeName || ws.shortName}」休眠中 · ${ws.dormantReason || "等待前置条件完成"}`
        : `🧩 已启用「${ws.activeName}」模式`;
      packBannerHtml = `<div class="nl4-pack-banner ${ws.dormant ? "nl4-pack-banner-dormant" : ""}">
        <span>${esc(label)}</span>
        <div class="nl4-row-gap">
          <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-normal-mode">切回普通模式</button>
        </div>
      </div>`;
    } else if (ws.lastPausedName || ws.overriddenOff) {
      const rName = ws.lastPausedName || ws.name || "专属";
      packBannerHtml = `<div class="nl4-pack-banner nl4-pack-banner-off">
        <span>已切回普通模式</span>
        <div class="nl4-row-gap">
          <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-primary" data-act="ws-restore-mode">恢复「${esc(rName)}」模式</button>
        </div>
      </div>`;
    }
    const wsFallbackHtml =
      ws.lastFallback || ws.autoPaused
        ? `<div class="nl4-pack-banner nl4-pack-banner-warn">
            <span>⚠️ ${esc(ws.lastFallback || "当前预设已触发托底保护暂停")}</span>
            ${ws.autoPaused ? `<button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-resume-paused">恢复预设</button>` : ""}
          </div>`
        : "";

    return `
      <div class="nl4-section">
        ${packBannerHtml}
        ${wsFallbackHtml}
        ${renderDirectionsSection(chatState)}
        ${metaBoxHtml}
        ${wbIndexBoxHtml}
        ${flavorPanelHtml}
        <div id="nl4-pack-live-widgets" class="nl4-pack-live-widgets"></div>
        <div class="nl4-box" id="nl4-sec-trends">
          <div class="nl4-card-head">
            <h3 class="nl4-h3">🌍 活世界事件（自动创造 & 推演 · 0 额外请求）</h3>
            <div class="nl4-row-gap">
              <select class="nl4-input nl4-select-sm" data-lw="playerRole" title="切换主角定位（自动/常规 或 反派/恶役）" style="width:auto">
                ${renderOpts([["auto", "常规视角"], ["villain", "反派 / 恶役视角"]], lw.playerRole || "auto")}
              </select>
              <span class="nl4-muted">上帝视角</span>
              <label class="nl4-switch" title="临时切换是否显示未揭晓的死亡/变故剧透">
                <input type="checkbox" data-lw="godView" ${lw.godView ? "checked" : ""}>
                <span class="nl4-slider"></span>
              </label>
            </div>
          </div>
          <div class="nl4-card-list" style="margin-top:8px">${trendsHtml}</div>
          ${settledTrendsHtml}
          ${renderAddDrawer(
            "＋ 手动添加活世界事件",
            "add-trend",
            "添加事件",
            `<label>事件标题<input class="nl4-input" id="nl4-tr-title" placeholder="如：集市限量抢购"></label>
             <label>影响区域<input class="nl4-input" id="nl4-tr-loc" placeholder="如：商业区 / 王都 / 全域"></label>
             <label>初始阶段<select class="nl4-input" id="nl4-tr-stage">${renderOpts(WORLD_EVENT_STAGES, "发酵")}</select></label>
             <label>可见范围<select class="nl4-input" id="nl4-tr-vis">${renderOpts([["公开", "公开（众人皆知）"], ["传闻", "传闻（小道消息）"], ["暗流", "暗流（仅涉事方知情）"]], "公开")}</select></label>
             <label class="nl4-span-2">事件内容 *<input class="nl4-input" id="nl4-tr-content" placeholder="如：公会发布讨伐悬赏 / 学院宣布休课整修"></label>`,
            "add-trend"
          )}
        </div>

        <div class="nl4-box" id="nl4-sec-echoes">
          <div class="nl4-card-head">
            <h3 class="nl4-h3">🌒 延时因果与心底旧印（0 额外请求 · 撞绳才醒）</h3>
            <span class="nl4-muted" style="font-size:11.5px">${lw.godView ? "上帝视角已开：可预览未醒潜伏项" : "默认盲盒防剧透（显露后解锁详情）"}</span>
          </div>
          ${(() => {
            const hiddenWorldCount = echoesAll.filter((e) => e && !e.revealed && e.kind !== "npc").length;
            const hiddenNpcCount = echoesAll.filter((e) => e && !e.revealed && e.kind === "npc").length;
            const visibleEchoes = echoesAll.filter((e) => e && (e.revealed || lw.godView));
            const stageLabels = { dormant: "潜伏中", ripe: "待撞绳", surfaced: "已浮现", healed: "已释怀", resolved: "已翻篇" };
            const hiddenBanner =
              !lw.godView && (hiddenWorldCount > 0 || hiddenNpcCount > 0)
                ? `<div class="nl4-muted" style="margin-top:6px;padding:6px 8px;border-radius:6px;background:rgba(255,255,255,0.03)">🌒 暗中潜伏 <b>${hiddenWorldCount}</b> 道世界因果 · <b>${hiddenNpcCount}</b> 道角色心底旧印（时机成熟会在正文自然浮现，开「上帝视角」可提前查看）</div>`
                : "";
            const cardsHtml = visibleEchoes.length
              ? visibleEchoes
                  .map((e, idx) => {
                    const eid = ensureEntryId(e, "ec", idx);
                    if (isEditingEntry("echo", eid)) {
                      return `<div class="nl4-card">${renderInlineForm(
                        "echo",
                        eid,
                        `<label>类型<select class="nl4-input" data-entry-field="kind">${renderOpts([["world", "🌍 世界余响（外人滤镜/回旋镖）"], ["npc", "💭 角色心底旧印"]], e.kind || "world")}</select></label>
                         <label>归属角色（旧印填）<input class="nl4-input" data-entry-field="owner" value="${esc(e.owner || "")}" placeholder="世界余响留空"></label>
                         <label>阶段<select class="nl4-input" data-entry-field="stage">${renderOpts([["dormant", "潜伏中"], ["ripe", "待撞绳"], ["surfaced", "已浮现"], ["healed", "已释怀"], ["resolved", "已翻篇"]], e.stage || "dormant")}</select></label>
                         <label>关联地点<input class="nl4-input" data-entry-field="location" value="${esc(e.location || "")}"></label>
                         <label class="nl4-span-2">触发钥匙（顿号分隔）<input class="nl4-input" data-entry-field="triggers" value="${esc((e.triggers || []).join("、"))}"></label>
                         <label class="nl4-span-2">当年原事 *<input class="nl4-input" data-entry-field="originCause" value="${esc(e.originCause || "")}"></label>
                         <label class="nl4-span-2">如今形态 / 演进结果 *<textarea class="nl4-textarea" rows="2" data-entry-field="currentForm">${esc(e.currentForm || "")}</textarea></label>`
                      )}</div>`;
                    }
                    const badge = e.kind === "npc" ? `💭 ${esc(e.owner)}·旧印` : "🌍 世界余响";
                    const stText = stageLabels[e.stage] || "潜伏中";
                    const isDone = e.stage === "healed" || e.stage === "resolved";
                    const evoHtml =
                      Array.isArray(e.evolutionLog) && e.evolutionLog.length
                        ? `<div class="nl4-muted" style="font-size:11.5px;margin-top:3px">演进：${esc(e.evolutionLog.join(" → "))}</div>`
                        : "";
                    const trigLine =
                      lw.godView && Array.isArray(e.triggers) && e.triggers.length
                        ? `<span class="nl4-muted">（钥匙：${esc(e.triggers.join(" / "))}）</span>`
                        : "";
                    return `<div class="nl4-card">
                      <div class="nl4-card-head">
                        <div><span class="nl4-badge">${badge}</span> <span class="nl4-badge">${esc(stText)}</span>${e.location ? ` <span class="nl4-muted">@${esc(e.location)}</span>` : ""} ${trigLine}</div>
                        <div class="nl4-row-gap">
                          ${!isDone ? `<button type="button" class="nl4-btn nl4-btn-sm" data-act="resolve-echo" data-id="${esc(eid)}">翻篇</button>` : ""}
                          <button type="button" class="nl4-btn nl4-btn-sm" data-act="edit-entry" data-kind="echo" data-id="${esc(eid)}">改</button>
                          <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-danger" data-act="del-echo" data-id="${esc(eid)}">删</button>
                        </div>
                      </div>
                      <div style="margin-top:4px"><span class="nl4-muted">因：</span>${esc(e.originCause)} → <b>现：</b>${esc(e.currentForm)}</div>
                      ${evoHtml}
                    </div>`;
                  })
                  .join("")
              : !hiddenBanner
                ? `<div class="nl4-muted" style="margin-top:6px">暂无因果余响或心底旧印。当剧情出现重大抉择或冲击时会自动埋下，静候十来轮后拐着弯兑现。</div>`
                : "";
            return `${hiddenBanner}<div class="nl4-card-list" style="margin-top:6px">${cardsHtml}</div>`;
          })()}
          ${renderAddDrawer(
            "＋ 手动埋下因果 / 旧印",
            "add-echo",
            "埋下余响",
            `<label>类型<select class="nl4-input" id="nl4-ec-kind"><option value="world">🌍 世界余响（外人滤镜/回旋镖）</option><option value="npc">💭 角色心底旧印</option></select></label>
             <label>归属角色（旧印填）<input class="nl4-input" id="nl4-ec-owner" placeholder="世界余响留空"></label>
             <label>触发钥匙（顿号分隔）<input class="nl4-input" id="nl4-ec-triggers" placeholder="如：帮忙、货款、商业街"></label>
             <label>关联地点<input class="nl4-input" id="nl4-ec-loc" placeholder="选填"></label>
             <label class="nl4-span-2">当年原事 *<input class="nl4-input" id="nl4-ec-cause" placeholder="如：在集市当众揭穿了摊主的短斤少两"></label>
             <label class="nl4-span-2">潜伏/初始心态（选填）<input class="nl4-input" id="nl4-ec-form" placeholder="留空则沿用原事"></label>`,
            "add-echo"
          )}
        </div>

        <div class="nl4-box" id="nl4-sec-clocks">
          <div class="nl4-card-head">
            <h3 class="nl4-h3">⏳ 命运钟 & 🎭 幕后群像推演</h3>
            <div class="nl4-row-gap">
              <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-primary" data-act="run-arbiter" ${busyText || engine.isBusy?.() ? "disabled" : ""} title="物理隔离主角正文，推演一幕离场人物生活与互动">🎭 推演一幕群像</button>
              <button type="button" class="nl4-btn nl4-btn-sm" data-act="scan-clocks" ${busyText || engine.isBusy?.() ? "disabled" : ""}>扫描世界书危机</button>
            </div>
          </div>
          <div class="nl4-muted" style="margin-top:4px;font-size:12px">动态大事钟活跃槽位：${esc(activeDynCount)} / ${esc(maxDynCap)}（主线倒计时不限数量）${arbSummary ? ` ｜ 最近群像推演：${esc(arbSummary)}` : ""}</div>
          <div class="nl4-card-list" style="margin-top:8px">${clocksHtml}</div>
          ${renderAddDrawer(
            "＋ 手动添加命运钟",
            "add-clock",
            "添加命运钟",
            `<label>命运钟类型<select class="nl4-input" id="nl4-clk-scope">${renderOpts([["npc", "⏳ 单人危机（需填角色）"], ["world_main", "🌍 主线倒计时（不限数·不受安抚重置）"], ["world_dynamic", "🌍 动态大事钟（占动态槽）"]], "npc")}</select></label>
             <label>阵营（世界钟可选）<select class="nl4-input" id="nl4-clk-faction">${renderOpts([["", "无 / 未指定"], ...CLOCK_FACTIONS.map((f) => [f, f])], "")}</select></label>
             <label>角色 / 发起方（世界钟可留空）<input class="nl4-input" id="nl4-clk-npc" placeholder="如：林霜"></label>
             <label>地点<input class="nl4-input" id="nl4-clk-loc" placeholder="如：公会大厅 / 地下室 / 医院"></label>
             <label>期限天数<input class="nl4-input" id="nl4-clk-days" type="number" min="1" value="14"></label>
             <label>到期后果（单人危机）<select class="nl4-input" id="nl4-clk-outcome">${renderOpts(Object.entries(CLOCK_OUTCOMES).map(([k, v]) => [k, `${v.icon} ${v.label}`]), "dead")}</select></label>
             <label class="nl4-span-2">危机 / 大事标题 *<input class="nl4-input" id="nl4-clk-title" placeholder="如：三日后讨伐出发 / 欠款到期"></label>`,
            "add-clock"
          )}
        </div>

        <div class="nl4-grid-2">
          <div class="nl4-box" id="nl4-sec-knows">
            <b>📒 知情账本（最近 ${knows.length} 条 · 可增改删）</b>
            <div class="nl4-list-mini" style="margin-top:6px">
              ${
                knows.length
                  ? knows
                      .map((k, idx) => {
                        const kid = ensureEntryId(k, "kn", idx);
                        if (isEditingEntry("knows", kid)) {
                          return renderInlineForm(
                            "knows",
                            kid,
                            `<label>知情角色 *<input class="nl4-input" data-entry-field="npc" value="${esc(k.npc || "")}"></label>
                             <label>来源<select class="nl4-input" data-entry-field="source">${renderOpts(knowsSourceOpts, k.source || "witness")}</select></label>
                             <label class="nl4-span-2">已知事实 *<textarea class="nl4-textarea" rows="2" data-entry-field="fact">${esc(k.fact || "")}</textarea></label>`
                          );
                        }
                        const srcLabel = k.source === "rumor" ? "传闻" : k.source === "peer" ? "交集" : k.source === "self" ? "自身" : "亲见";
                        const dispNpc = Array.isArray(k.displayNpcs) && k.displayNpcs.length ? k.displayNpcs.join(" × ") : k.npc;
                        const dispFact = k._body || k.fact;
                        const extraIds = Array.isArray(k.mergedIds) ? k.mergedIds.filter((x) => x !== kid) : [];
                        return `<div class="nl4-mini-item">
                          <div class="nl4-mini-body"><b>${esc(dispNpc)}</b> [${srcLabel}]：${esc(dispFact)}</div>
                          <div class="nl4-mini-actions">
                            <button type="button" class="nl4-btn nl4-btn-sm" data-act="edit-entry" data-kind="knows" data-id="${esc(kid)}">改</button>
                            <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-danger" data-act="del-knows" data-id="${esc(kid)}" ${extraIds.length ? `data-extra-ids="${esc(extraIds.join(","))}"` : ""}>删</button>
                          </div>
                        </div>`;
                      })
                      .join("")
                  : '<div class="nl4-muted">暂无记录</div>'
              }
            </div>
            ${renderAddDrawer(
              "＋ 手动添加知情记录",
              "add-knows",
              "添加记录",
              `<label>知情角色 *<input class="nl4-input" id="nl4-kn-npc" placeholder="角色正式名"></label>
               <label>来源<select class="nl4-input" id="nl4-kn-source">${renderOpts(knowsSourceOpts, "witness")}</select></label>
               <label class="nl4-span-2">已知事实 *<input class="nl4-input" id="nl4-kn-fact" placeholder="如：目击对方在酒馆签了欠条"></label>`,
              "add-knows"
            )}
          </div>
          <div class="nl4-box">
            <b>🚶 偶遇与重逢调度（每轮最多 1 位）</b>
            ${(() => {
              const em = w.encounterMeta || {};
              const blockedSet = new Set(em.blockedNpcs || []);
              const latestAssist = host.chat.getRecentAssistantMessages(1)[0];
              const recent = latestAssist?.message || "";
              const latestUser = host.chat.getLatestUserMessage?.() || "";
              const currentFloor = Math.max(0, host.chat.lastMessageId?.() ?? 0);
              const inScene = resolveEffectiveInScene(chatState, recent, {
                currentFloor: latestAssist?.message_id ?? currentFloor
              });
              const diag = diagnoseEncounterStatus(chatState, settings, {
                recentReply: recent,
                latestUserText: latestUser,
                inSceneNames: inScene,
                currentFloor,
                playerName: host.chat.getPlayerInfo?.().name || "",
                playerLocation: chatState.playerLocation || ""
              });
              const previewCand = diag.candidate;
              const livingTracked = Object.keys(chatState.npcs || {}).filter(
                (n) => chatState.npcs[n]?.tracked !== false && !isDeceased(chatState, n)
              );
              return `
                <div class="nl4-list-mini">
                  ${chatState.playerLocation ? `<div><b>当前主角位置：</b>${esc(chatState.playerLocation)}</div>` : ""}
                  ${
                    em.pinnedNpc
                      ? `<div><span class="nl4-badge nl4-badge-scene">下轮优先</span> <b>${esc(em.pinnedNpc)}</b> <button type="button" class="nl4-btn nl4-btn-sm" data-act="pin-encounter" data-npc="${esc(em.pinnedNpc)}">取消</button></div>`
                      : ""
                  }
                  ${
                    previewCand
                      ? `<div><b>当前命中：</b>${esc(previewCand.npc)}（${esc(previewCand.reason)}${previewCand.location ? ` · @${esc(previewCand.location)}` : ""}）</div>`
                      : `<div class="nl4-muted">${esc(diag.statusText)}</div>`
                  }
                  ${
                    diag.seekingAlerts?.length
                      ? `<div><span class="nl4-badge nl4-ix-trade">赶路寻人</span> <b>${esc(diag.seekingAlerts.join("、"))}</b> 正动身前往寻找主角</div>`
                      : ""
                  }
                  ${
                    diag.bossAlerts.length
                      ? diag.bossAlerts
                          .slice(0, 3)
                          .map((b) => `<div><span class="nl4-badge nl4-ix-danger">对立关注</span> <b>${esc(b.npc)}</b>：势力关注度 ${esc(b.pressure)} / ${esc(b.threshold)}</div>`)
                          .join("")
                      : ""
                  }
                  ${queue.length ? queue.map((q) => `<div><b>[队列] ${esc(q.npc)}</b>：${esc(q.action)}</div>`).join("") : ""}
                </div>
                ${
                  livingTracked.length
                    ? `<details style="margin-top:8px" data-details-id="world-encounter-ctrl">
                        <summary class="nl4-muted" style="cursor:pointer">🎛️ 手动指定 / 屏蔽偶遇（${livingTracked.length} 名在世角色）</summary>
                        <div class="nl4-encounter-ctrl">
                          ${livingTracked
                            .map((n) => {
                              const isPin = em.pinnedNpc === n;
                              const isBlk = blockedSet.has(n);
                              return `<div class="nl4-encounter-row">
                                <span><b>${esc(n)}</b> <span class="nl4-muted">${esc(chatState.npcs[n]?.["位置"] || "位置未知")}</span></span>
                                <span class="nl4-row-gap">
                                  <button type="button" class="nl4-btn nl4-btn-sm ${isPin ? "nl4-btn-primary" : ""}" data-act="pin-encounter" data-npc="${esc(n)}">${isPin ? "已优先" : "下轮偶遇"}</button>
                                  <button type="button" class="nl4-btn nl4-btn-sm ${isBlk ? "nl4-btn-danger" : ""}" data-act="block-encounter" data-npc="${esc(n)}">${isBlk ? "已屏蔽" : "暂不偶遇"}</button>
                                </span>
                              </div>`;
                            })
                            .join("")}
                        </div>
                      </details>`
                    : ""
                }`;
            })()}
          </div>
        </div>

        <div class="nl4-box" id="nl4-sec-arcs">
          <b>🎬 幕后支线导演（⭐ 核心主导 · 近期大事件）</b>
          <div class="nl4-card-list" style="margin-top:8px">
            ${(() => {
              const activeArcs = allArcs.filter((a) => a && a.status === "active");
              const finishedArcs = allArcs.filter((a) => a && a.status !== "active");
              const recentDone = finishedArcs.slice(0, 3);
              const olderDone = finishedArcs.slice(3, 15);
              if (!activeArcs.length && !recentDone.length) {
                return '<div class="nl4-muted">暂无幕后支线。开启后由 ⭐ 核心角色优先展开多拍个人大事件，🔹 常驻角色可结伴/帮忙联动，完结余韵会长期保留并渗入正文。</div>';
              }
              const renderArcCard = (a, isActive, idx) => {
                const aid = ensureEntryId(a, "arc", idx);
                if (isEditingEntry("arc", aid)) {
                  return `<div class="nl4-card">${renderInlineForm(
                    "arc",
                    aid,
                    `<label>主角 NPC *<input class="nl4-input" data-entry-field="npc" value="${esc(a.npc || "")}"></label>
                     <label>搭档/牵涉角色<input class="nl4-input" data-entry-field="partner" value="${esc(a.partner || "")}"></label>
                     <label>支线标题<input class="nl4-input" data-entry-field="title" value="${esc(a.title || "")}"></label>
                     <label>主题/母题<input class="nl4-input" data-entry-field="motif" value="${esc(a.motif || "")}"></label>
                     <label>地点<input class="nl4-input" data-entry-field="location" value="${esc(a.location || "")}"></label>
                     <label>状态<select class="nl4-input" data-entry-field="status">${renderOpts([["active", "进行中"], ["done", "已落幕"], ["handover", "已交棒"]], a.status)}</select></label>
                     <label>当前拍数<input class="nl4-input" type="number" min="1" data-entry-field="step" value="${esc(a.step ?? 1)}"></label>
                     <label>总拍数<input class="nl4-input" type="number" min="1" data-entry-field="totalSteps" value="${esc(a.totalSteps ?? 3)}"></label>
                     <label class="nl4-span-2">最新进展<textarea class="nl4-textarea" rows="2" data-entry-field="lastBeatSummary">${esc(a.lastBeatSummary || "")}</textarea></label>
                     <label class="nl4-span-2">余波（选填）<input class="nl4-input" data-entry-field="fallout" value="${esc(a.fallout || "")}"></label>`
                  )}</div>`;
                }
                const statusBadge = isActive
                  ? `<span class="nl4-badge nl4-badge-scene">第 ${esc(a.step)}/${esc(a.totalSteps)} 拍</span>`
                  : `<span class="nl4-badge">${a.status === "handover" ? "已交棒" : a.surfacedOnStage ? "已落幕·已消化" : "余韵保留中"}</span>`;
                return `<div class="nl4-card">
                  <div class="nl4-card-head">
                    <div class="nl4-row-gap">${statusBadge}<b>${esc(a.npc)}${a.partner ? ` × ${esc(a.partner)}` : ""}</b>${a.motif ? `<span class="nl4-badge">${esc(a.motif)}</span>` : ""}${a.title ? `<span>「${esc(a.title)}」</span>` : ""}${a.location ? ` <span class="nl4-muted">@${esc(a.location)}</span>` : ""}</div>
                    <div class="nl4-row-gap">${a.outcomeTone ? `<span class="nl4-badge nl4-ix-trade">${esc(a.outcomeTone)}</span>` : ""}<button type="button" class="nl4-btn nl4-btn-sm" data-act="edit-entry" data-kind="arc" data-id="${esc(aid)}">改</button>${isActive ? `<button type="button" class="nl4-btn nl4-btn-sm" data-act="close-arc" data-id="${esc(aid)}">结束</button>` : ""}<button type="button" class="nl4-btn nl4-btn-sm nl4-btn-danger" data-act="del-arc" data-id="${esc(aid)}">删</button></div>
                  </div>
                  ${a.lastBeatSummary ? `<div>${esc(a.lastBeatSummary)}</div>` : ""}
                  ${a.fallout ? `<div class="nl4-ix-fallout"><b>余波：</b>${esc(a.fallout)}</div>` : ""}
                </div>`;
              };
              const olderHtml = olderDone.length
                ? `<details style="margin-top:6px" data-details-id="world-older-arcs"><summary class="nl4-muted" style="cursor:pointer">📜 更多已落幕支线档案（${olderDone.length} 条）</summary><div class="nl4-card-list" style="margin-top:6px">${olderDone.map((a, idx) => renderArcCard(a, false, idx + 200)).join("")}</div></details>`
                : "";
              return [...activeArcs.map((a, idx) => renderArcCard(a, true, idx)), ...recentDone.map((a, idx) => renderArcCard(a, false, idx + 100)), olderHtml].join("");
            })()}
          </div>
          ${renderAddDrawer(
            "＋ 手动添加幕后支线",
            "add-arc",
            "添加支线",
            `<label>核心角色 *<input class="nl4-input" id="nl4-arc-npc" placeholder="角色正式名"></label>
             <label>搭档/牵涉（选填）<input class="nl4-input" id="nl4-arc-partner" placeholder="选填"></label>
             <label>支线标题 *<input class="nl4-input" id="nl4-arc-title" placeholder="如：筹钱还酒馆欠账"></label>
             <label>地点 / 拍数<div class="nl4-row-gap" style="flex-wrap:nowrap"><input class="nl4-input" id="nl4-arc-loc" placeholder="地点"><input class="nl4-input nl4-num" id="nl4-arc-steps" type="number" min="2" max="6" value="3"></div></label>
             <label class="nl4-span-2">起势进展<input class="nl4-input" id="nl4-arc-summary" placeholder="第 1 拍正在发生什么"></label>`,
            "add-arc"
          )}
        </div>

        <div class="nl4-box" id="nl4-sec-rumors">
          <b>📣 传闻与消息（自动扩散 · 自然渗入正文）</b>
          <div class="nl4-list-mini" style="margin-top:8px">
            ${(() => {
              const rumors = [...rumorsAll].reverse().slice(0, 12);
              const surfacedSet = new Set(w.encounterMeta?.surfacedRumorIds || []);
              if (!rumors.length) {
                return '<div class="nl4-muted">暂无传闻。支线动态、公开事件或角色主动散布的消息会按区域与关系网扩散，并在合适时机渗入正文。</div>';
              }
              return rumors
                .map((r, idx) => {
                  const rid = ensureEntryId(r, "rm", idx);
                  if (isEditingEntry("rumor", rid)) {
                    return renderInlineForm(
                      "rumor",
                      rid,
                      `<label>发生地点<input class="nl4-input" data-entry-field="location" value="${esc(r.location || "")}"></label>
                       <label>来源角色<input class="nl4-input" data-entry-field="originNpc" value="${esc(r.originNpc || "")}"></label>
                       <label class="nl4-span-2"><span class="nl4-row-gap"><input type="checkbox" data-entry-field="isSecret" ${r.isSecret ? "checked" : ""}> 设为暗中消息（不直接剧透具体细节）</span></label>
                       <label class="nl4-span-2">传闻内容 *<textarea class="nl4-textarea" rows="2" data-entry-field="content">${esc(r.content || "")}</textarea></label>`
                    );
                  }
                  const tag = r.faded ? "已淡" : r.isSecret ? "暗消息" : surfacedSet.has(rid) ? "已入正文" : "待渗入";
                  const tierLabel = r.tier || ((Number(r.hops) || 0) >= 2 ? "街巷热议" : Number(r.hops) === 1 ? "圈内谈资" : "耳语");
                  const heardCount = Array.isArray(r.heardBy) ? r.heardBy.length : 0;
                  const rawLine =
                    r.rawFact && r.rawFact !== r.content
                      ? `<div class="nl4-muted" style="font-size:11.5px;margin-top:2px">原事：${esc(r.rawFact)}</div>`
                      : "";
                  return `<div class="nl4-mini-item"${r.faded ? ' style="opacity:0.65"' : ""}>
                    <div class="nl4-mini-body"><span class="nl4-badge">${esc(tag)}</span> <span class="nl4-badge nl4-rumor-tier">${esc(tierLabel)}</span> ${r.location ? `<b>@${esc(r.location)}</b> ` : ""}${esc(r.content)} <span class="nl4-muted">（已传 ${esc(r.hops || 0)} 跳 / ${esc(heardCount)} 人知晓）</span>${rawLine}</div>
                    <div class="nl4-mini-actions">
                      <button type="button" class="nl4-btn nl4-btn-sm" data-act="edit-entry" data-kind="rumor" data-id="${esc(rid)}">改</button>
                      <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-danger" data-act="del-rumor" data-id="${esc(rid)}">删</button>
                    </div>
                  </div>`;
                })
                .join("");
            })()}
          </div>
          ${renderAddDrawer(
            "＋ 手动添加传闻",
            "add-rumor",
            "添加传闻",
            `<label>地点<input class="nl4-input" id="nl4-rm-loc" placeholder="如：冒险者公会"></label>
             <label>传出角色（选填）<input class="nl4-input" id="nl4-rm-origin" placeholder="选填"></label>
             <label class="nl4-span-2"><span class="nl4-row-gap"><input type="checkbox" id="nl4-rm-secret"> 设为暗中消息</span></label>
             <label class="nl4-span-2">传闻内容 *<input class="nl4-input" id="nl4-rm-content" placeholder="如：听说昨天有人把公会的悬赏板拆去劈柴了"></label>`,
            "add-rumor"
          )}
        </div>

        <div class="nl4-box" id="nl4-sec-interactions">
          <b>📜 NPC 幕后交互簿与关系网（非聊天 · 动作/交易/冲突/赠物与余波 · 0 额外请求）</b>
          ${(() => {
            const rels = Array.isArray(w.relations) ? w.relations : [];
            const circleGroups = new Map();
            for (const [nName, nCard] of Object.entries(chatState.npcs || {})) {
              for (const cName of nCard?.["圈子"] || []) {
                if (!circleGroups.has(cName)) circleGroups.set(cName, []);
                circleGroups.get(cName).push(nName);
              }
            }
            const circlesHtml = circleGroups.size
              ? `<div class="nl4-card" style="margin-bottom:6px"><div class="nl4-muted" style="font-size:11.5px;margin-bottom:3px"><b>🫧 活跃日常小圈子</b></div>${Array.from(circleGroups.entries()).map(([cName, members]) => `<div><span class="nl4-badge nl4-circle-tag">${esc(cName)}</span> ${esc(members.join("、"))}</div>`).join("")}</div>`
              : "";
            const hasEditingRel = Boolean(editingEntry && editingEntry.kind === "relation");
            return `<details style="margin-top:8px" data-details-id="world-relations" ${hasEditingRel ? "open" : ""}>
              <summary class="nl4-muted" style="cursor:pointer">🕸️ 人物关系网与小圈子（${rels.length} 对关系 · ${circleGroups.size} 个圈子 · 可增改删）</summary>
              <div class="nl4-card-list" style="margin-top:6px">
                ${circlesHtml}
                ${
                  rels.length
                    ? rels
                        .slice(0, 20)
                        .map((r, idx) => {
                          const rid = ensureEntryId(r, "rel", idx);
                          if (isEditingEntry("relation", rid)) {
                            return `<div class="nl4-card">${renderInlineForm(
                              "relation",
                              rid,
                              `<label>角色 A *<input class="nl4-input" data-entry-field="npcA" value="${esc(r.npcs?.[0] || "")}"></label>
                               <label>角色 B *<input class="nl4-input" data-entry-field="npcB" value="${esc(r.npcs?.[1] || "")}"></label>
                               <label>关系标签<input class="nl4-input" data-entry-field="tag" value="${esc(r.tag || "关联")}" placeholder="如：盟友 / 搭档 / 结怨"></label>
                               <label>仅单方知情（选填）<input class="nl4-input" data-entry-field="secretTo" value="${esc(r.secretTo || "")}" placeholder="留空表示双方都知道"></label>
                               <label class="nl4-span-2">关系备注<input class="nl4-input" data-entry-field="note" value="${esc(r.note || "")}"></label>`
                            )}</div>`;
                          }
                          const toneClass = /^(结怨|情敌|掌握把柄|暗中掌握\/盯梢)$/.test(r.tag || "")
                            ? "nl4-ix-danger"
                            : /^(盟友|亲属\/同门|人情|暗中照拂)$/.test(r.tag || "")
                              ? "nl4-ix-ally"
                              : /^(小摩擦\/拌嘴)$/.test(r.tag || "")
                                ? "nl4-ix-trade"
                                : "";
                          return `<div class="nl4-card">
                            <div class="nl4-card-head">
                              <div class="nl4-row-gap"><span class="nl4-badge nl4-ix-badge ${toneClass}">${esc(r.tag || "关联")}</span><b>${esc((r.npcs || []).join(" × "))}</b>${r.secretTo ? `<span class="nl4-badge">单向:${esc(r.secretTo)}</span>` : ""}</div>
                              <div class="nl4-row-gap">
                                <button type="button" class="nl4-btn nl4-btn-sm" data-act="edit-entry" data-kind="relation" data-id="${esc(rid)}">改</button>
                                <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-danger" data-act="del-relation" data-id="${esc(rid)}">删</button>
                              </div>
                            </div>
                            ${r.note ? `<div class="nl4-muted">${esc(r.note)}</div>` : ""}
                          </div>`;
                        })
                        .join("")
                    : '<div class="nl4-muted">暂无关系记录。</div>'
                }
              </div>
              ${renderAddDrawer(
                "＋ 手动添加人物关系",
                "add-relation",
                "添加关系",
                `<label>角色 A *<input class="nl4-input" id="nl4-rel-a" placeholder="角色名"></label>
                 <label>角色 B *<input class="nl4-input" id="nl4-rel-b" placeholder="另一角色名"></label>
                 <label>关系标签<input class="nl4-input" id="nl4-rel-tag" value="关联" placeholder="如：搭档 / 盟友 / 债主"></label>
                 <label>仅单方知情（选填）<input class="nl4-input" id="nl4-rel-secret" placeholder="留空表示双方知情"></label>
                 <label class="nl4-span-2">备注<input class="nl4-input" id="nl4-rel-note" placeholder="简述这段关系的原因或状态"></label>`,
                "add-relation"
              )}
            </details>`;
          })()}
          <div class="nl4-card-list" style="margin-top:8px">
            ${(() => {
              if (!interactionsAll.length) {
                return '<div class="nl4-muted">暂无幕后交互。当两位离场或关联角色在剧情外发生交易、赠物、合作、争执或暗算等实事时，会连同实质余波记录于此（仅知情方可见，出场后自然留痕）。</div>';
              }
              return interactionsAll
                .slice(0, 15)
                .map((it, idx) => {
                  const iid = ensureEntryId(it, "ix", idx);
                  if (isEditingEntry("interaction", iid)) {
                    return `<div class="nl4-card">${renderInlineForm(
                      "interaction",
                      iid,
                      `<label>类型<select class="nl4-input" data-entry-field="kind">${renderOpts(["交易", "赠物", "合作", "争执", "暗算", "求助", "结盟", "撞破", "传信", "互动"], it.kind || "互动")}</select></label>
                       <label>可见性<select class="nl4-input" data-entry-field="visibility">${renderOpts([["mutual", "双方知情"], ["oneway", "单向（暗中）"]], it.visibility === "oneway" ? "oneway" : "mutual")}</select></label>
                       <label>参与角色（顿号/逗号分隔）*<input class="nl4-input" data-entry-field="npcs" value="${esc((it.npcs || []).join("、"))}"></label>
                       <label>地点<input class="nl4-input" data-entry-field="location" value="${esc(it.location || "")}"></label>
                       <label class="nl4-span-2">事件经过 *<textarea class="nl4-textarea" rows="2" data-entry-field="summary">${esc(it.summary || "")}</textarea></label>
                       <label class="nl4-span-2">实质余波（选填）<input class="nl4-input" data-entry-field="fallout" value="${esc(it.fallout || "")}"></label>`
                    )}</div>`;
                  }
                  const kind = String(it.kind || "互动");
                  const toneClass = /^(争执|暗算|撞破)$/.test(kind)
                    ? "nl4-ix-danger"
                    : /^(交易|赠物)$/.test(kind)
                      ? "nl4-ix-trade"
                      : /^(合作|结盟|求助)$/.test(kind)
                        ? "nl4-ix-ally"
                        : "";
                  const oneWayBadge = it.visibility === "oneway" ? '<span class="nl4-badge">单向</span>' : "";
                  return `<div class="nl4-card">
                    <div class="nl4-card-head">
                      <div class="nl4-row-gap"><span class="nl4-badge nl4-ix-badge ${toneClass}">${esc(kind)}</span>${oneWayBadge}<b>${esc((it.npcs || []).join(" × "))}</b>${it.location ? ` <span class="nl4-muted">@${esc(it.location)}</span>` : ""}${it.storyTime ? ` <span class="nl4-muted">· ${esc(it.storyTime)}</span>` : ""}</div>
                      <div class="nl4-row-gap">
                        <button type="button" class="nl4-btn nl4-btn-sm" data-act="edit-entry" data-kind="interaction" data-id="${esc(iid)}">改</button>
                        <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-danger" data-act="del-interaction" data-id="${esc(iid)}">删</button>
                      </div>
                    </div>
                    <div>${esc(it.summary)}</div>
                    ${it.fallout ? `<div class="nl4-ix-fallout"><b>余波：</b>${esc(it.fallout)}</div>` : ""}
                  </div>`;
                })
                .join("");
            })()}
          </div>
          ${renderAddDrawer(
            "＋ 手动添加幕后交互",
            "add-interaction",
            "添加交互",
            `<label>类型<select class="nl4-input" id="nl4-ix-kind">${renderOpts(["合作", "交易", "赠物", "争执", "求助", "结盟", "撞破", "暗算", "传信", "互动"], "合作")}</select></label>
             <label>可见性<select class="nl4-input" id="nl4-ix-vis">${renderOpts([["mutual", "双方知情"], ["oneway", "单向（暗中）"]], "mutual")}</select></label>
             <label>参与角色（顿号/逗号分隔）*<input class="nl4-input" id="nl4-ix-npcs" placeholder="如：阿克娅、惠惠"></label>
             <label>地点<input class="nl4-input" id="nl4-ix-loc" placeholder="选填"></label>
             <label class="nl4-span-2">事件经过 *<input class="nl4-input" id="nl4-ix-summary" placeholder="两位角色在幕后一起做了什么"></label>
             <label class="nl4-span-2">实质余波（选填）<input class="nl4-input" id="nl4-ix-fallout" placeholder="造成了什么结果"></label>`,
            "add-interaction"
          )}
        </div>
      </div>`;
  };

  // Tab 3: Sub-API & Prompt Controls (One-per-row Toggles + Multi-Profile Presets)
  const renderApiTab = (settings) => {
    const api = settings.api;
    const profiles = Array.isArray(settings.apiProfiles) ? settings.apiProfiles : [];
    const activeProfile = profiles.find((p) => p.id === settings.activeApiProfileId) || null;
    const segs = settings.customSegments || [];

    const segsHtml = segs.length
      ? segs
          .map((s, idx) => {
            if (isEditingEntry("seg", String(idx))) {
              return `<div class="nl4-card">${renderInlineForm(
                "seg",
                String(idx),
                `<label>段落名称<input class="nl4-input" data-entry-field="name" value="${esc(s.name || "")}"></label>
                 <label>角色<select class="nl4-input" data-entry-field="role">${renderOpts(["system", "user", "assistant"], s.role)}</select></label>
                 <label class="nl4-span-2">插入位置<select class="nl4-input" data-entry-field="position">${renderOpts(["最前", "主提示词之后", "任务之前", "任务之后", "最后"], s.position)}</select></label>
                 <label class="nl4-span-2">内容 *<textarea class="nl4-textarea" rows="3" data-entry-field="content">${esc(s.content || "")}</textarea></label>`
              )}</div>`;
            }
            return `
          <div class="nl4-card">
            <div class="nl4-card-head">
              <div class="nl4-row-gap">
                <label class="nl4-switch" style="transform:scale(0.84)">
                  <input type="checkbox" data-seg-toggle="${idx}" ${s.enabled !== false ? "checked" : ""}>
                  <span class="nl4-slider"></span>
                </label>
                <b>${esc(s.name || `段 ${idx + 1}`)}</b>
              </div>
              <div class="nl4-row-gap">
                <span class="nl4-badge">${esc(s.role)}</span>
                <span class="nl4-badge">${esc(s.position)}</span>
                <button type="button" class="nl4-btn nl4-btn-sm" data-act="edit-entry" data-kind="seg" data-id="${idx}">改</button>
                <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-danger" data-seg-del="${idx}">删除</button>
              </div>
            </div>
            <div class="nl4-muted nl4-pre">${esc(s.content.slice(0, 220))}${s.content.length > 220 ? "…" : ""}</div>
          </div>`;
          })
          .join("")
      : `<div class="nl4-muted">暂无自定义附加提示词段。</div>`;

    return `
      <div class="nl4-section">
        <div class="nl4-box">
          <div class="nl4-card-head">
            <h3 class="nl4-h3">🔌 独立副 API（严格隔离，绝不偷调主模型）</h3>
            <button type="button" class="nl4-btn nl4-btn-primary nl4-btn-sm" data-act="test-api" ${busyText || engine.isBusy?.() ? "disabled" : ""}>一键测试连通</button>
          </div>
          <div class="nl4-profile-bar">
            <select class="nl4-input" data-api-profile-select aria-label="已保存接口配置">
              <option value="">-- 临时配置 / 选择已存预设（共 ${profiles.length} 套） --</option>
              ${profiles
                .map(
                  (p) =>
                    `<option value="${esc(p.id)}" ${p.id === settings.activeApiProfileId ? "selected" : ""}>${esc(p.name)}${p.model ? ` (${esc(p.model)})` : ""}</option>`
                )
                .join("")}
            </select>
            <input class="nl4-input" id="nl4-api-profile-name" value="${esc(activeProfile?.name || "")}" placeholder="配置名称（如：火山-豆包 / DeepSeek）">
            <div class="nl4-row-gap">
              <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-primary" data-act="save-api-profile">${activeProfile ? "更新预设" : "保存预设"}</button>
              ${activeProfile ? '<button type="button" class="nl4-btn nl4-btn-sm" data-act="save-as-api-profile">另存新预设</button>' : ""}
              ${activeProfile ? `<button type="button" class="nl4-btn nl4-btn-sm nl4-btn-danger" data-act="del-api-profile">删</button>` : ""}
            </div>
          </div>
          <div class="nl4-form-grid" style="margin-top:10px">
            <label class="nl4-span-2">API 地址（OpenAI 兼容端点，如 https://api.deepseek.com/v1）
              <input class="nl4-input" data-api="apiurl" value="${esc(api.apiurl)}" placeholder="https://.../v1">
            </label>
            <label>API Key<input class="nl4-input" type="password" data-api="key" value="${esc(api.key)}" placeholder="sk-..."></label>
            <label>模型名称 *
              <div class="nl4-row-gap" style="flex-wrap:nowrap">
                <input class="nl4-input" list="nl4-model-datalist" data-api="model" value="${esc(api.model)}" placeholder="如：deepseek-chat / gemini-2.5-flash">
                <button type="button" class="nl4-btn nl4-btn-sm" style="white-space:nowrap" data-act="fetch-models" ${busyText || engine.isBusy?.() ? "disabled" : ""}>获取模型</button>
              </div>
              <datalist id="nl4-model-datalist">
                ${fetchedModels.map((m) => `<option value="${esc(m)}"></option>`).join("")}
              </datalist>
            </label>
            ${
              fetchedModels.length
                ? `<label class="nl4-span-2">从已获取的模型列表快速选择（共 ${fetchedModels.length} 个）
                    <select class="nl4-input" data-api="model">
                      <option value="">-- 请选择模型 --</option>
                      ${fetchedModels.map((m) => `<option value="${esc(m)}" ${api.model === m ? "selected" : ""}>${esc(m)}</option>`).join("")}
                    </select>
                  </label>`
                : ""
            }
            <label>温度<input class="nl4-input" type="number" step="0.1" min="0" max="2" data-api="temperature" value="${esc(api.temperature)}"></label>
            <label>最大输出 Token（多角色建议 ≥ 4096）<input class="nl4-input" type="number" min="512" max="32768" step="512" data-api="maxTokens" value="${esc(api.maxTokens)}"></label>
          </div>
          <div class="nl4-setting-list" style="margin-top:8px">
            ${renderControlRow({
              title: "思考程度（DeepSeek / 推理模型）",
              desc: "仅浏览器直连生效；选低/中/高/极高建议把最大输出 Token 调至 8192+，不兼容的中转会自动回退",
              controlHtml: `<select class="nl4-input nl4-select-sm" data-api="reasoningEffort">
                <option value="default" ${(api.reasoningEffort || "default") === "default" ? "selected" : ""}>默认（不传参数）</option>
                <option value="off" ${api.reasoningEffort === "off" ? "selected" : ""}>关闭思考（极速/省钱）</option>
                <option value="low" ${api.reasoningEffort === "low" ? "selected" : ""}>低（Low · 轻量思考）</option>
                <option value="medium" ${api.reasoningEffort === "medium" ? "selected" : ""}>中（Medium · 均衡）</option>
                <option value="high" ${api.reasoningEffort === "high" ? "selected" : ""}>高（High · 深度）</option>
                <option value="max" ${api.reasoningEffort === "max" ? "selected" : ""}>极高（Max · 满血）</option>
              </select>`
            })}
            ${renderControlRow({ title: "请求超时秒数", desc: "超过设定秒数自动中止，避免后台卡死（15~300 秒，默认 180 秒）", controlHtml: `<input class="nl4-input nl4-num" type="number" min="15" max="300" data-api="timeoutSec" value="${esc(api.timeoutSec)}">` })}
            ${renderControlRow({
              title: "失败自动重试次数",
              desc: "遇到网络波动、429/5xx、400 偶发误杀或 JSON 截断时自动重试（点「停止更新」立即中止；401/403 鉴权错误不重试）",
              controlHtml: `<select class="nl4-input nl4-select-sm" data-api="apiRetryCount">
                <option value="0" ${Number(api.apiRetryCount ?? 1) === 0 ? "selected" : ""}>不重试 (0)</option>
                <option value="1" ${Number(api.apiRetryCount ?? 1) === 1 ? "selected" : ""}>1 次（默认）</option>
                <option value="2" ${Number(api.apiRetryCount ?? 1) === 2 ? "selected" : ""}>2 次</option>
                <option value="3" ${Number(api.apiRetryCount ?? 1) === 3 ? "selected" : ""}>3 次</option>
              </select>`
            })}
            ${renderToggleRow({ title: "浏览器直连副 API（推荐）", desc: "开启后直接请求上述端点（绝不经过酒馆主接口）；若遇跨域 CORS 拦截再关闭改走酒馆转发，且需新版酒馆助手支持 custom_api（旧版可能静默走主接口）", attrs: 'data-api="direct"', checked: api.direct !== false })}
          </div>
          <label style="display:block;margin-top:8px">自定义请求头（选填）
            <textarea class="nl4-textarea" id="nl4-api-custom-headers" rows="2" data-api="customHeaders" placeholder="每行一条 Key: Value，或填 JSON；支持 {{chatId}} 自动生成会话标识。示例：x-opencode-session: st-{{chatId}}">${esc(api.customHeaders || "")}</textarea>
            <div class="nl4-muted" style="font-size:11px;margin-top:3px">留空不生效；浏览器直连模式需接口服务端支持该请求头的 CORS 跨域。</div>
          </label>
          <details style="margin-top:8px" data-details-id="api-compat">
            <summary class="nl4-muted" style="cursor:pointer">🛠️ 进阶兼容（关深度思考 / 附加请求体参数 / 温度开关）</summary>
            <div class="nl4-setting-list" style="margin-top:8px">
              ${renderToggleRow({ title: "发送温度参数（temperature）", desc: "遇推理模型或特殊中转站一发 temperature 就报 400 时可关闭", attrs: 'data-api="sendTemperature"', checked: api.sendTemperature !== false })}
            </div>
            <label style="display:block;margin-top:8px">附加请求体 JSON 参数（直连与酒馆转发均合并进请求 Body；留空照旧）
              <textarea class="nl4-textarea" id="nl4-api-extra-body" rows="2" data-api="extraBody" placeholder='例如：{"enable_thinking":false}'>${esc(api.extraBody || "")}</textarea>
            </label>
            <div class="nl4-row-gap" style="margin-top:6px">
              <button type="button" class="nl4-btn nl4-btn-sm" data-act="fill-extra-body" data-preset="qwen">DeepSeek/Qwen 关思考</button>
              <button type="button" class="nl4-btn nl4-btn-sm" data-act="fill-extra-body" data-preset="ark">火山方舟关思考</button>
              <button type="button" class="nl4-btn nl4-btn-sm" data-act="fill-extra-body" data-preset="effort">reasoning_effort: none</button>
              <button type="button" class="nl4-btn nl4-btn-sm" data-act="fill-extra-body" data-preset="clear">清空</button>
            </div>
          </details>
        </div>

        <div class="nl4-box">
          <div class="nl4-card-head">
            <h3 class="nl4-h3">🧩 默认系统提示词（保留去中心化 / 防全知 / 反雷同核心规则）</h3>
            <div class="nl4-row-gap">
              <button type="button" class="nl4-btn nl4-btn-sm" data-act="copy-sys-prompt">📋 复制当前提示词</button>
              ${settings.customSystemPrompt ? '<button type="button" class="nl4-btn nl4-btn-sm" data-act="reset-sys-prompt">恢复内置默认</button>' : ""}
            </div>
          </div>
          <div class="nl4-setting-list" style="margin-top:6px">
            ${renderToggleRow({ title: "精简快跑提示词", desc: "约 1100 字高信噪比核心规则，更快更省 Token；关闭可切完整经典详规", attrs: 'data-setting="compactPrompt"', checked: settings.compactPrompt !== false })}
            ${renderToggleRow({ title: "启用 JSON 预填充（Prefill）", desc: "在请求末尾预填 { 引导模型直接出纯 JSON，减少废话与拒答", attrs: 'data-setting="prefillJson"', checked: settings.prefillJson === true })}
          </div>
          <div class="nl4-muted" style="font-size:11.5px;margin-top:8px">日常题材与口味调整请去「工坊」页；如需整段替换系统提示词（专家项），请前往「设置 → 高级专家项」。</div>
        </div>

        <div class="nl4-box">
          <h3 class="nl4-h3">📌 自定义附加提示词段</h3>
          <div class="nl4-muted" style="font-size:11.5px;margin-top:4px">选「system + 最后」时系统会自动并入末尾高权重规则栏以防中转吞掉；屏蔽动物伙伴传闻请同时在角色页把形态切为「🐾 动物伙伴」。</div>
          <div class="nl4-form-grid" style="margin:10px 0">
            <label>段落名称<input class="nl4-input" id="nl4-seg-name" placeholder="如：自定义破限 / 文风"></label>
            <label>角色
              <select class="nl4-input" id="nl4-seg-role">
                <option value="system">system</option>
                <option value="user">user</option>
                <option value="assistant">assistant</option>
              </select>
            </label>
            <label>插入位置
              <select class="nl4-input" id="nl4-seg-pos">
                <option value="最前">最前</option>
                <option value="主提示词之后">主提示词之后</option>
                <option value="任务之前">任务之前</option>
                <option value="任务之后">任务之后</option>
                <option value="最后">最后</option>
              </select>
            </label>
            <div style="display:flex;align-items:flex-end">
              <button type="button" class="nl4-btn nl4-btn-primary nl4-btn-sm" data-act="add-seg">添加段落</button>
            </div>
            <label class="nl4-span-2">内容<textarea class="nl4-textarea" id="nl4-seg-content" rows="2" placeholder="填写要插入副 API 的附加提示词..."></textarea></label>
          </div>
          <div class="nl4-card-list">${segsHtml}</div>
        </div>
      </div>`;
  };

  // Tab 4: One-Click Presets, Clean Common Controls, & Collapsible Advanced Drawers
  const renderSettingsTab = (settings) => {
    const wb = settings.worldbook;
    const cost = settings.cost;
    const lw = settings.livingWorld;
    const logs = getDiagnosticLogs();
    const preview = engine.getMainInjectionPreview();
    const activeFields = getActiveWorldbookFields(settings);
    const detailFieldSet = new Set(DETAIL_STATUS_FIELDS);
    const renderFieldChipsHtml = () =>
      WB_FIELD_DEFS.map(
        (f) => `<label class="nl4-chip"><input type="checkbox" data-wb-field="${esc(f.key)}" ${activeFields.includes(f.key) ? "checked" : ""}> ${esc(f.label)}${detailFieldSet.has(f.key) ? '<span class="nl4-chip-tag">按需采写</span>' : ""}</label>`
      ).join("");
    const hasExternalDb = Boolean(
      globalThis.AutoCardUpdaterAPI ||
        globalThis.window?.AutoCardUpdaterAPI ||
        document.getElementById("yuzi-phone-root") ||
        document.querySelector?.("[data-yuzi-phone]")
    );
    const dbBridgeReady = Boolean(wb.syncLivingWorldPublic === true && wb.writeTarget === "primary");
    const activePreset = detectActiveSettingsPreset(settings);
    const stagePace = lw.stageInjectPace || (lw.stageInjectEnabled === false ? "off" : "normal");

    const freqIdx = Math.max(
      0,
      ENCOUNTER_FREQ_LEVELS.findIndex((x) => x.key === (lw.encounterFrequency || "normal"))
    );
    const curFreq = ENCOUNTER_FREQ_LEVELS[freqIdx] || ENCOUNTER_FREQ_LEVELS[2];
    const freqPct = Math.round((freqIdx / 3) * 100);
    const freqGrad = FREQ_SLIDER_GRADS[freqIdx] || FREQ_SLIDER_GRADS[2];
    const freqKnobColor = FREQ_KNOB_COLORS[freqIdx] || FREQ_KNOB_COLORS[2];

    const ivVal = Math.max(1, Math.min(5, Math.round(Number(settings.autoUpdateInterval) || 1)));
    const ivPct = Math.round(((ivVal - 1) / 4) * 100);
    const ivGrad = INTERVAL_SLIDER_GRADS[ivVal - 1] || INTERVAL_SLIDER_GRADS[0];
    const ivKnobColor = INTERVAL_KNOB_COLORS[ivVal - 1] || INTERVAL_KNOB_COLORS[0];
    const ivDesc = INTERVAL_LABELS[ivVal - 1] || INTERVAL_LABELS[0];

    const logsHtml = logs.length
      ? logs
          .map(
            (l) => `
          <div class="nl4-log-row">
            <span class="nl4-badge ${l.status === "ok" ? "nl4-badge-scene" : l.status === "error" ? "nl4-badge-dead" : ""}">${esc(l.status)}</span>
            <span>${esc(fmtTime(l.at))}</span>
            <span>${esc(l.kind)}</span>
            <span>${l.tokens ? `~${esc(l.tokens)} tok` : "-"}</span>
            <span>${l.durationMs ? `${(l.durationMs / 1000).toFixed(1)}s` : "-"}</span>
            <span class="nl4-muted">${esc(l.detail)}</span>
          </div>`
          )
          .join("")
      : `<div class="nl4-muted">暂无请求记录。</div>`;

    return `
      <div class="nl4-section">
        <div class="nl4-box">
          <div class="nl4-card-head">
            <h3 class="nl4-h3">🎯 一键场景方案</h3>
            <span class="nl4-muted" style="font-size:11.5px">${activePreset ? "当前使用预设方案" : "当前为自定义细调"}</span>
          </div>
          <div class="nl4-preset-grid" style="margin-top:8px">
            ${SETTINGS_PRESET_DEFS.map(
              (p) => `
              <button type="button" class="nl4-preset-card ${activePreset === p.key ? "active" : ""}" data-act="apply-settings-preset" data-preset="${esc(p.key)}">
                <div class="nl4-preset-head">
                  <span><b>${esc(p.icon)} ${esc(p.label)}</b></span>
                  <span class="nl4-badge">${esc(p.tag)}</span>
                </div>
                <div class="nl4-muted" style="font-size:11.5px;margin-top:4px;line-height:1.35">${esc(p.desc)}</div>
              </button>`
            ).join("")}
          </div>
        </div>

        <div class="nl4-box">
          <h3 class="nl4-h3">⚙️ 日常常用设置</h3>
          <div class="nl4-setting-list" style="margin-top:6px">
            ${renderToggleRow({ title: "启用 NPC Life 后台引擎", desc: "总开关；关闭后不再自动请求后台或向正文送入提醒", attrs: 'data-setting="enabled"', checked: settings.enabled })}
            ${renderToggleRow({ title: "AI 回复后自动更新角色", desc: "每轮新剧情结束后自动推进在场与幕后角色状态", attrs: 'data-setting="autoUpdate"', checked: settings.autoUpdate })}
            ${renderControlRow({
              title: "自动更新间隔（攒批省流）",
              desc: "装了其他插件或想省流时可调成隔 2~5 轮更新一次（手动点「立即更新」不受限）",
              controlHtml: `<div class="nl4-slider-wrap">
                <div class="nl4-range-box">
                  <input class="nl4-range" type="range" min="1" max="5" step="1" data-interval-slider value="${ivVal}" style="--nl4-pct:${ivPct}%;--nl4-grad:${ivGrad}" aria-label="自动更新间隔">
                  <div class="nl4-range-rail"><div class="nl4-range-fill" style="background:${INTERVAL_RAIL_GRAD};clip-path:inset(0 ${100 - ivPct}% 0 0 round 999px)"></div></div>
                  <div class="nl4-range-knob-track"><div class="nl4-range-knob" style="left:${ivPct}%;border-color:${ivKnobColor}"></div></div>
                </div>
                <div class="nl4-range-ticks">
                  ${[1, 2, 3, 4, 5].map((n) => `<span class="${n === ivVal ? "active" : ""}" data-tick-target="interval" data-tick-val="${n}">${n}轮</span>`).join("")}
                </div>
                <div class="nl4-muted" id="nl4-interval-desc" style="font-size:11.5px">${esc(ivDesc)}</div>
              </div>`
            })}
            ${renderControlRow({
              title: "偶遇与重逢频率",
              desc: "不规则冷却防机械卡点；回家与同地地标照面不受全局冷却限制",
              controlHtml: `<div class="nl4-slider-wrap">
                <div class="nl4-range-box">
                  <input class="nl4-range" type="range" min="0" max="3" step="1" data-lw-freq-slider value="${freqIdx}" style="--nl4-pct:${freqPct}%;--nl4-grad:${freqGrad}" aria-label="偶遇与重逢频率">
                  <div class="nl4-range-rail"><div class="nl4-range-fill" style="background:${FREQ_RAIL_GRAD};clip-path:inset(0 ${100 - freqPct}% 0 0 round 999px)"></div></div>
                  <div class="nl4-range-knob-track"><div class="nl4-range-knob" style="left:${freqPct}%;border-color:${freqKnobColor}"></div></div>
                </div>
                <div class="nl4-range-ticks">
                  ${ENCOUNTER_FREQ_LEVELS.map((lv, i) => `<span class="${i === freqIdx ? "active" : ""}" data-tick-target="freq" data-tick-val="${i}">${esc(lv.label.replace("（推荐）", ""))}</span>`).join("")}
                </div>
                <div class="nl4-muted" id="nl4-freq-desc" style="font-size:11.5px">${esc(curFreq.label)}：${esc(curFreq.desc)}</div>
              </div>`
            })}
            ${renderControlRow({
              title: "正文演出通道节奏",
              desc: "觉得平时插嘴太频繁，或装了其他剧情插件，推荐选「克制 · 仅关键时刻出手」",
              controlHtml: `<select class="nl4-input nl4-select-sm" data-lw="stageInjectPace">
                <option value="normal" ${stagePace === "normal" ? "selected" : ""}>标准（每轮照顾在场心事与局势）</option>
                <option value="restrained" ${stagePace === "restrained" ? "selected" : ""}>克制（仅偶遇·嘱咐·旧印·高潮出手，推荐多插件）</option>
                <option value="off" ${stagePace === "off" ? "selected" : ""}>关闭（仅靠角色表，不插嘴正文）</option>
              </select>`
            })}
            ${renderControlRow({
              title: "活世界动态注入深度 (Depth)",
              desc: "控制本轮活世界动态（双槽事件、传闻、破绽、绿灯热加载与演出指令）插入深度（默认 1）",
              controlHtml: `<input class="nl4-input nl4-num" type="number" min="0" max="5" data-lw-depth="stageInjectDepth" value="${esc(lw.stageInjectDepth ?? 1)}">`
            })}
            ${renderControlRow({
              title: "基础状态表 / 命运钟注入深度 (Depth)",
              desc: "控制基础 NPC 状态表（无世界书时）、命运钟与世界阻力准则插入深度（默认 3）",
              controlHtml: `<input class="nl4-input nl4-num" type="number" min="0" max="10" data-wb-num="injectDepth" value="${esc(wb.injectDepth ?? 3)}">`
            })}
            ${renderToggleRow({ title: "向正文注入世界事件", desc: "控制活世界事件槽、外显破绽与绿灯热加载是否送入主对话（关闭仍保留面板记录）", attrs: 'data-lw="injectWorldEventsInMain"', checked: lw.injectWorldEventsInMain !== false })}
            ${renderToggleRow({ title: "向正文注入传闻", desc: "控制外部传闻是否通过外部动态槽送入主对话（私密事件始终物理隔离）", attrs: 'data-lw="injectRumorsInMain"', checked: lw.injectRumorsInMain !== false })}
            ${renderToggleRow({ title: "向正文注入在场知情账本", desc: "仅注入当前在场 NPC 的知情条目，降低无关 Token 干扰", attrs: 'data-lw="injectKnowsInMain"', checked: lw.injectKnowsInMain !== false })}
            ${renderToggleRow({ title: "允许高危成人分支（实验 · 默认关）", desc: "关闭时后台导演绝不主动派发高危 NSFW 支线；开启后仍受冷静白描与冷却锁约束", attrs: 'data-lw="allowHighRiskNsfw"', checked: lw.allowHighRiskNsfw === true })}
            ${renderToggleRow({ title: "🔥 暗面欲念轨（NSFW 专属 · 强制私密）", desc: "默认开启：复用事件表与隐私硬锁，筛选符合张力/好感/备注的角色演绎独处、修罗场、共谋或特殊窗口截停", attrs: 'data-lw="desireTrackEnabled"', checked: lw.desireTrackEnabled !== false })}
            ${
              lw.desireTrackEnabled !== false
                ? `${renderToggleRow({ title: "允许合力控场强吃（overpower）", desc: "开启后执念拉满或 clash/coop 升级时允许反客为主锁门堵路强吃分支", attrs: 'data-lw="desireAllowOverpower"', checked: lw.desireAllowOverpower !== false })}
                   ${renderControlRow({ title: "欲念轨结案冷却回合", desc: "欲念轨事件结案后隔几轮才允许生成下一条（0~20，默认 5）", controlHtml: `<input class="nl4-input nl4-num" type="number" min="0" max="20" data-lw="desireCooldownTurns" value="${esc(lw.desireCooldownTurns ?? 5)}">` })}`
                : ""
            }
            ${
              hasExternalDb && !dbBridgeReady
                ? `<div class="nl4-db-banner">
                    <div class="nl4-db-banner-text">🔗 检测到数据库 / 手机插件：开启联动可把「公开、不剧透的活世界实况」同步进角色卡主世界书，避免两套故事打架。</div>
                    <button type="button" class="nl4-btn nl4-btn-primary nl4-btn-sm" data-act="setup-db-bridge">⚡ 一键配好联动</button>
                  </div>`
                : ""
            }
            ${renderControlRow({
              title: "送入正文的档案详略",
              desc: "衣着 / 伤势体力 / 作息默认关闭防与角色卡撞车；选「自定义勾选列」勾哪项，后台才只采哪项",
              controlHtml: `<select class="nl4-input nl4-select-sm" data-wb="injectMode">
                <option value="full" ${wb.injectMode === "full" ? "selected" : ""}>全量档案（默认）</option>
                <option value="minimal" ${wb.injectMode === "minimal" ? "selected" : ""}>极简动态（仅位置/在做/状态 · 多插件推荐）</option>
                <option value="custom" ${wb.injectMode === "custom" ? "selected" : ""}>自定义勾选列</option>
              </select>`
            })}
            ${
              wb.injectMode === "custom"
                ? `<div class="nl4-inline-fields">
                    <div class="nl4-field-chips">${renderFieldChipsHtml()}</div>
                    <div class="nl4-muted" style="font-size:11.5px;margin-top:6px">✅ 标有「按需采写」的细碎项：勾上=后台自动记录并送入正文，取消=彻底不采也不漏旧档。</div>
                  </div>`
                : ""
            }
          </div>
          <details style="margin-top:10px" data-details-id="settings-inj-preview">
            <summary class="nl4-muted" style="cursor:pointer">👁️ 预览当前注入给主模型的内容（总计约 ${esc(preview?.totalTokens || 0)} Token）</summary>
            <div style="margin-top:6px;display:flex;flex-direction:column;gap:6px">
              <div class="nl4-muted"><b>通道 A · 世界书条目：</b>${preview?.worldbookActive ? "已启用" : "未启用（已走通道 B1 原生兜底）"}</div>
              <pre class="nl4-card nl4-pre" style="margin:0;max-height:130px;overflow:auto;font-size:11.5px">${esc(preview?.worldbookText || "（当前无世界书条目输出）")}</pre>
              <div class="nl4-muted"><b>通道 B1 · 背景直注（Depth ${esc(wb.injectDepth ?? 3)}）：</b></div>
              <pre class="nl4-card nl4-pre" style="margin:0;max-height:130px;overflow:auto;font-size:11.5px">${esc(preview?.nativeInjectionText || "（当前无额外背景注入内容）")}</pre>
              <div class="nl4-muted"><b>通道 B2 · 本轮演出直注（Depth ${esc(preview?.stageDepth ?? 1)}${preview?.stageActive ? "" : " · 已关闭"}）：</b></div>
              <pre class="nl4-card nl4-pre" style="margin:0;max-height:130px;overflow:auto;font-size:11.5px">${esc(preview?.stageInjectionText || "（当前无在场暗剧本或命中偶遇）")}</pre>
            </div>
          </details>
          ${(() => {
            const diag = preview && typeof preview === "object" ? preview.stageDiagnostics : null;
            if (!diag) return "";
            const inSceneStr = diag.inScene?.length ? diag.inScene.join("、") : "暂无";
            const cardsHtml = diag.disabledReason
              ? `<div class="nl4-muted">${esc(diag.disabledReason)}</div>`
              : diag.activeCards?.length
                ? `<ul style="margin:4px 0 0 18px;padding:0;font-size:12px">${diag.activeCards.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>`
                : `<div class="nl4-muted" style="font-size:12px">本轮无额外演出提醒，按角色档案正常推进</div>`;
            const deferredHtml = diag.deferredItems?.length
              ? `<ul style="margin:4px 0 0 18px;padding:0;font-size:12px">${diag.deferredItems.map((d) => `<li><b>${esc(d.npc)}</b>：${esc(d.reason)}</li>`).join("")}</ul>`
              : `<div class="nl4-muted" style="font-size:12px">暂无被暂缓的角色</div>`;
            const relSummaryHtml = diag.relationshipSummary?.length
              ? `<ul style="margin:4px 0 0 18px;padding:0;font-size:12px">${diag.relationshipSummary.map((r) => `<li><b>${esc(r.npc)}</b>：${esc(r.stance)} · ${esc(r.bondKind)}${r.nuance ? `（${esc(r.nuance)}）` : ""}<span class="nl4-muted"> — ${esc(r.reason)}</span></li>`).join("")}</ul>`
              : `<div class="nl4-muted" style="font-size:12px">暂无已追踪角色</div>`;
            const landing = preview && typeof preview === "object" ? preview.lastTurnLanding : null;
            const landingHtml = landing
              ? `<div style="font-size:12px"><b>上轮正文接牌核对（第 ${esc(landing.floor)} 楼）：</b>${landing.landed?.length ? `✅ 已体现：${esc(landing.landed.join("、"))}` : ""}${landing.landed?.length && landing.missed?.length ? " ｜ " : ""}${landing.missed?.length ? `⚠️ 正文未提：${esc(landing.missed.join("、"))}` : ""}</div>`
              : "";
            return `
            <details data-details-id="stage-diag" style="margin-top:8px" ${persistedOpenDetails.has("stage-diag") ? "open" : ""}>
              <summary class="nl4-muted" style="cursor:pointer">🔍 下轮出牌透明板（看清插件准备递什么、拦了谁）</summary>
              <div class="nl4-card" style="margin-top:6px;display:flex;flex-direction:column;gap:8px;font-size:12px">
                <div><b>当前场景：</b>${esc(diag.sceneLabel)}（${esc(diag.sceneSource)}）${diag.doorLocked ? " · 🔒 房门反锁" : ""} ｜ <b>演出：</b>${esc(diag.stagePaceLabel || "标准")} ｜ <b>同场：</b>${esc(inSceneStr)}</div>
                ${landingHtml}
                <div><b>下一轮准备递给正文的牌：</b>${cardsHtml}</div>
                <div><b>本轮暂缓 / 未触发的角色：</b>${deferredHtml}</div>
                <div><b>角色关系自动判定依据：</b>${relSummaryHtml}</div>
              </div>
            </details>`;
          })()}
        </div>

        <div class="nl4-box">
          <div class="nl4-card-head">
            <h3 class="nl4-h3">🛠️ 进阶细调</h3>
            <span class="nl4-muted" style="font-size:11.5px">老手精调都在这里，平时可收起</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px">
            <details class="nl4-adv-group" data-details-id="set-adv-lw" ${persistedOpenDetails.has("set-adv-lw") ? "open" : ""}>
              <summary>🌍 活世界与命运钟细调</summary>
              <div class="nl4-setting-list" style="margin-top:8px">
                ${renderToggleRow({ title: "启用活世界引擎", desc: "开启防全知知情账本、本地传闻扩散与主动偶遇队列", attrs: 'data-lw="enabled"', checked: lw.enabled })}
                ${renderToggleRow({ title: "自动识别并建档新 NPC", desc: "关闭后仅更新已追踪名单中的角色，不再为新出场人物建卡", attrs: 'data-setting="autoTrack"', checked: settings.autoTrack })}
                ${renderToggleRow({ title: "记录细碎状态栏（衣着 / 伤势体力 / 作息）", desc: "默认关闭，防副模型脑补乱改衣物或无视人设写体力见底，也避免与角色卡自带状态栏冲突；开启后在场变动仍须正文有据可查", attrs: 'data-lw="detailStatusFields"', checked: lw.detailStatusFields === true })}
                ${renderToggleRow({ title: "在场 NPC 暗剧本（只演行动不剧透）", desc: "把在场角色的「藏起来的打算」以分步演出注给主模型（最多 3 人，防复读）", attrs: 'data-lw="secretScriptEnabled"', checked: lw.secretScriptEnabled !== false })}
                ${renderToggleRow({ title: "启用独立即时演出通道（Depth 1）", desc: "关闭后等同于将上方正文演出节奏切为「关闭」", attrs: 'data-lw="stageInjectEnabled"', checked: lw.stageInjectEnabled !== false })}
                ${renderControlRow({
                  title: "即时演出通道注入角色",
                  desc: "默认 system；若所用中转站会吞中段 system，可切换为 user",
                  controlHtml: `<select class="nl4-input nl4-select-sm" data-lw="stageInjectRole">
                    <option value="system" ${(lw.stageInjectRole || "system") === "system" ? "selected" : ""}>system（默认）</option>
                    <option value="user" ${lw.stageInjectRole === "user" ? "selected" : ""}>user（兼容易吞 system 中转）</option>
                  </select>`
                })}
                ${renderToggleRow({ title: "启用 NPC 幕后交集（0 额外请求）", desc: "允许离场或关联 NPC 私下碰面/传信/交易，并仅写入参与者知情账本", attrs: 'data-lw="npcInteractionsEnabled"', checked: lw.npcInteractionsEnabled !== false })}
                ${renderControlRow({
                  title: "幕后支线导演（三层生态驱动）",
                  desc: "⭐ 核心角色主导 2~4 拍个人大事件，🔹 常驻角色结伴联动，▫️ 边缘角色低频活动",
                  controlHtml: `<select class="nl4-input nl4-select-sm" data-lw="arcIntensity">
                    <option value="off" ${lw.arcIntensity === "off" ? "selected" : ""}>关闭 · 纯生活流</option>
                    <option value="normal" ${(lw.arcIntensity || "normal") === "normal" ? "selected" : ""}>标准 · 推荐（同时最多 1 条）</option>
                    <option value="lively" ${lw.arcIntensity === "lively" ? "selected" : ""}>群像大戏（同时最多 2 条）</option>
                  </select>`
                })}
                ${renderControlRow({
                  title: "主角定位（叙事视角）",
                  desc: "反派/恶役视角下，弱势角色懂畏惧顺从与求援，对立正道会派探子搜证",
                  controlHtml: `<select class="nl4-input nl4-select-sm" data-lw="playerRole">
                    <option value="auto" ${(lw.playerRole || "auto") === "auto" ? "selected" : ""}>自动 / 常规（阵营中立）</option>
                    <option value="villain" ${lw.playerRole === "villain" ? "selected" : ""}>反派 / 恶役 / 幕后黑手</option>
                  </select>`
                })}
                ${renderToggleRow({ title: "场外传闻与隔空动态透入正文", desc: "在公共场合/闲聊间隙把传闻、熟人提及与隔空传信自然揉进正文", attrs: 'data-lw="proseSurfacingEnabled"', checked: lw.proseSurfacingEnabled !== false })}
                ${renderControlRow({
                  title: "世界阻力 / 真实度",
                  desc: "柔和几乎 0 额外消耗；写实/硬核让 NPC 按利益算计、拒绝或设局",
                  controlHtml: `<select class="nl4-input nl4-select-sm" data-lw="worldFriction">
                    <option value="gentle" ${(lw.worldFriction || "gentle") === "gentle" ? "selected" : ""}>柔和（默认 · 0 额外消耗）</option>
                    <option value="realistic" ${lw.worldFriction === "realistic" ? "selected" : ""}>写实（推荐 · 灰度算计与合理拒绝）</option>
                    <option value="hardcore" ${lw.worldFriction === "hardcore" ? "selected" : ""}>硬核（高阻力 · 主动布局与代价）</option>
                  </select>`
                })}
                ${renderToggleRow({ title: "启用活世界事件与公共局势（0 额外请求）", desc: "支持世界事件自动创造、分阶段推演、余波转传闻及环境判词注入", attrs: 'data-lw="worldTrendsEnabled"', checked: lw.worldTrendsEnabled !== false })}
                ${renderToggleRow({
                  title: "🧪 双锅物理防全知（串行 · 实验性）",
                  desc: "主更新只管在场角色，隔 1 秒再零正文推进离场角色；物理根治说漏嘴、避免并发 429，请求数变为每轮 2 次（公益站慎开）",
                  attrs: 'data-lw="serialDualPotIsolation"',
                  checked: lw.serialDualPotIsolation === true
                })}
                ${renderControlRow({
                  title: "🎭 离场群像自动推演（0 正文防全知）",
                  desc: "满足离场人数门槛时，离场角色交由独立无正文群像推演，绝不偷窥主角正文",
                  controlHtml: `<select class="nl4-input nl4-select-sm" data-lw="arbiterMode">
                    <option value="off" ${(lw.arbiterMode || "off") === "off" ? "selected" : ""}>关闭（默认 · 0 额外请求，可手动点推演）</option>
                    <option value="auto" ${lw.arbiterMode === "auto" ? "selected" : ""}>智能自动（隔 3 轮 · 满足离场门槛）</option>
                    <option value="slow" ${lw.arbiterMode === "slow" ? "selected" : ""}>慢节奏自动（隔 5 轮 · 满足离场门槛）</option>
                  </select>`
                })}
                ${renderToggleRow({ title: "启用命运钟与真实死亡后果", desc: "支持公历与「第 X 天」推进；死亡自动生成现场遗留痕迹", attrs: 'data-lw="fateClocks"', checked: lw.fateClocks })}
                ${renderToggleRow({ title: "正文危机自动挂命运钟（0 额外请求）", desc: "正文出现限时危机或全局倒计时时由主更新顺带收录", attrs: 'data-lw="autoCreateClocksFromProse"', checked: lw.autoCreateClocksFromProse !== false })}
                ${renderControlRow({ title: "动态大事钟同时活跃上限", desc: "世界书/手动主线倒计时不限数；此项限制角色自主产出的动态大事钟上限", controlHtml: `<input class="nl4-input nl4-num" type="number" min="0" max="5" data-lw="maxDynamicWorldClocks" value="${esc(lw.maxDynamicWorldClocks ?? 1)}">` })}
                ${renderToggleRow({ title: "自动增量扫描世界书危机", desc: "增量提取世界书里的潜伏命运钟（默认关，可去活世界页手动扫）", attrs: 'data-lw="autoScanWorldbook"', checked: lw.autoScanWorldbook })}
                ${renderControlRow({
                  title: "性格与心防演化节奏",
                  desc: "调节习惯演化速度与社交刹车松动门槛",
                  controlHtml: `<div class="nl4-seg-group" role="group" aria-label="性格与心防演化节奏">
                    ${[
                      ["slow", "慢热"],
                      ["standard", "标准"],
                      ["fast", "极速"]
                    ]
                      .map(
                        ([k, lbl]) =>
                          `<button type="button" class="nl4-seg-btn ${(lw.traitEvolutionPace || "standard") === k ? "active" : ""}" data-act="set-lw-seg" data-lw-key="traitEvolutionPace" data-val="${k}">${lbl}</button>`
                      )
                      .join("")}
                  </div>`
                })}
                ${renderToggleRow({
                  title: "启用隐秘暗面与主动亲密",
                  desc: "默认开启：支持里人格暗面、私密/盲区社交刹车与张力自然升温",
                  attrs: 'data-lw="privateFacetEnabled"',
                  checked: lw.privateFacetEnabled !== false
                })}
                ${
                  lw.privateFacetEnabled !== false
                    ? renderControlRow({
                        title: "张力推进频率",
                        desc: "控制暧昧/亲密信号累积张力的倍率（克制 0.7× · 正常 1.0× · 积极 1.4×）",
                        controlHtml: `<div class="nl4-seg-group" role="group" aria-label="张力推进频率">
                          ${[
                            ["restrained", "克制"],
                            ["normal", "正常"],
                            ["active", "积极"]
                          ]
                            .map(
                              ([k, lbl]) =>
                                `<button type="button" class="nl4-seg-btn ${(lw.intimacyPace || "normal") === k ? "active" : ""}" data-act="set-lw-seg" data-lw-key="intimacyPace" data-val="${k}">${lbl}</button>`
                            )
                            .join("")}
                        </div>`
                      })
                    : ""
                }
                ${renderToggleRow({
                  title: "放开幕后写实成人尺度",
                  desc: "默认保持冷静档案白描以保省流与格式稳定；官方接口可能触发审核，如需更详尽描写或自定义口径，请前往「自定义提示词段」自行添加并适当调大 maxTokens",
                  attrs: 'data-lw="adultBackstageEnabled"',
                  checked: lw.adultBackstageEnabled !== false
                })}
                ${
                  lw.adultBackstageEnabled !== false
                    ? renderControlRow({
                        title: "幕后亲密边界",
                        desc: "代码级硬拦截配对范围（严格守贞：亲密角色仅单人思念主角；仅限圈内互通：亲密圈可互配禁配外人；完全放开：按人设与处境自由配对）",
                        controlHtml: `<div class="nl4-seg-group" role="group" aria-label="幕后亲密边界">
                          ${[
                            ["strict", "严格守贞"],
                            ["harem", "仅限圈内互通"],
                            ["open", "完全放开"]
                          ]
                            .map(
                              ([k, lbl]) =>
                                `<button type="button" class="nl4-seg-btn ${(lw.adultIntimacyBoundary || "strict") === k ? "active" : ""}" data-act="set-lw-seg" data-lw-key="adultIntimacyBoundary" data-val="${k}">${lbl}</button>`
                            )
                            .join("")}
                        </div>`
                      })
                    : ""
                }
              </div>
            </details>

            <details class="nl4-adv-group" data-details-id="set-adv-wb" ${persistedOpenDetails.has("set-adv-wb") ? "open" : ""}>
              <summary>📚 世界书读写与字段勾选</summary>
              <div style="margin-top:8px">
                <div class="nl4-card-head" style="margin-bottom:6px">
                  <span class="nl4-muted" style="font-size:12px">世界书同步与注入通道</span>
                  <button type="button" class="nl4-btn nl4-btn-sm" data-act="sync-wb">立即同步世界书</button>
                </div>
                <div class="nl4-setting-list">
                  ${renderToggleRow({ title: "后台更新时读取世界书参考", desc: "按与当前 NPC 的相关度筛选设定条目喂给副 API", attrs: 'data-wb="readEnabled"', checked: wb.readEnabled !== false })}
                  ${renderControlRow({
                    title: "世界书写入目标",
                    desc: "群聊选主世界书时会自动平滑回退到聊天世界书",
                    controlHtml: `<select class="nl4-input nl4-select-sm" data-wb="writeTarget">
                      <option value="chat" ${wb.writeTarget === "chat" ? "selected" : ""}>聊天世界书（推荐）</option>
                      <option value="primary" ${wb.writeTarget === "primary" ? "selected" : ""}>角色卡主世界书</option>
                      <option value="off" ${wb.writeTarget === "off" ? "selected" : ""}>关闭写入</option>
                    </select>`
                  })}
                  ${renderToggleRow({
                    title: "无世界书时原生直注 NPC 状态表",
                    desc: "关闭世界书写入或未安装酒馆助手时，自动通过酒馆原生扩展提示词注入状态表",
                    attrs: 'data-wb="nativeInjectFallback"',
                    checked: wb.nativeInjectFallback !== false
                  })}
                  ${renderToggleRow({
                    title: "对外同步活世界公开简报（适配数据库 / 玉子手机）",
                    desc: "把公开世界事件、已落地的公开幕后交集/支线与传闻一并写入世界书（自动过滤暗流与隐藏打算，主模型不吃双份；建议写入目标选「角色卡主世界书」）",
                    attrs: 'data-wb="syncLivingWorldPublic"',
                    checked: wb.syncLivingWorldPublic === true
                  })}
                </div>
                <div class="nl4-field-chips" style="margin-top:10px">${renderFieldChipsHtml()}</div>
              </div>
            </details>

            <details class="nl4-adv-group" data-details-id="set-adv-cost" ${persistedOpenDetails.has("set-adv-cost") ? "open" : ""}>
              <summary>💰 省流限额与外观布局</summary>
              <div class="nl4-setting-list" style="margin-top:8px">
                ${renderToggleRow({ title: "智能省 Token 瘦身", desc: "世界书相关度上限 + 人设一次性注入 + 紧凑 JSON + 缓存前缀", attrs: 'data-cost="tokenSlimMode"', checked: cost.tokenSlimMode !== false })}
                ${renderToggleRow({ title: "跳过无变化空转轮（可选省钱）", desc: "无在场 NPC 且剧情时间未推进时省 1 次请求；默认关以保持幕后活跃", attrs: 'data-cost="skipIdleTurns"', checked: cost.skipIdleTurns === true })}
                ${renderControlRow({ title: "每轮副 API 请求硬上限", desc: "设为 0 即纯本地零消耗模式，彻底防止意外刷爆额度（0~20 次）", controlHtml: `<input class="nl4-input nl4-num" type="number" min="0" max="20" data-cost="maxSubApiCallsPerTurn" value="${esc(cost.maxSubApiCallsPerTurn)}">` })}
                ${renderControlRow({ title: "单轮最多更新 NPC 数（0 = 不限）", desc: "优先更新在场、支线与 ⭐ 核心角色，其余常驻/边缘角色按间隔轮换", controlHtml: `<input class="nl4-input nl4-num" type="number" min="0" max="20" data-cost="maxNpcsPerUpdate" value="${esc(cost.maxNpcsPerUpdate ?? 6)}">` })}
                ${renderControlRow({ title: "世界书读取字数上限", desc: "控制单次喂给副 API 的世界书总量（1,000 ~ 30,000 字）", controlHtml: `<input class="nl4-input nl4-num" type="number" min="1000" max="30000" step="500" data-cost="worldbookCharCap" value="${esc(cost.worldbookCharCap)}">` })}
                ${renderControlRow({ title: "单条正文字数上限（0 = 不截断）", desc: "默认 0 完整保留全部正文与状态栏，仅清思维链噪音", controlHtml: `<input class="nl4-input nl4-num" type="number" min="0" max="20000" step="500" data-cost="replyCharCap" value="${esc(cost.replyCharCap)}">` })}
                ${renderControlRow({ title: "读取最近回复条数", desc: "每次后台更新附带最近几楼 AI 回复作为上下文（1~6 条）", controlHtml: `<input class="nl4-input nl4-num" type="number" min="1" max="6" data-setting-num="recentReplyCount" value="${esc(settings.recentReplyCount)}">` })}
                ${renderToggleRow({ title: "显示屏幕悬浮「小地球」图标", desc: "关闭后仍可从酒馆魔法棒菜单或扩展设置里打开浮窗", attrs: 'data-setting="showFloatingButton"', checked: settings.showFloatingButton !== false })}
                ${renderToggleRow({ title: "悬浮「小地球」贴边半隐藏", desc: "闲置时自动半隐藏在屏幕左右边缘只露出一点不挡正文", attrs: 'data-setting="orbAutoHideEdge"', checked: settings.orbAutoHideEdge !== false })}
                ${renderToggleRow({ title: "悬浮球旁飘过极轻世界快报", desc: "后台刚生出世界事件或场外交集时，在悬浮球旁闪过 1 行 3 秒小提示", attrs: 'data-setting="showOrbPulse"', checked: settings.showOrbPulse !== false })}
                ${renderToggleRow({ title: "打开浮窗时自动检查插件更新", desc: "检测到 Git 仓库有新提交时弹出小确认框提醒一键更新（每 6 小时最多静默查一次）", attrs: 'data-setting="autoCheckUpdate"', checked: settings.autoCheckUpdate !== false })}
                ${renderControlRow({
                  title: "面板布局模式",
                  desc: "自动模式在手机窄屏下启用「左人右信息」紧凑双栏，电脑端保持完整手账布局",
                  controlHtml: `<select class="nl4-input nl4-select-sm" data-setting="uiLayout">
                    <option value="auto" ${(settings.uiLayout || "auto") === "auto" ? "selected" : ""}>自动识别电脑 / 手机端（推荐）</option>
                    <option value="mobile" ${settings.uiLayout === "mobile" ? "selected" : ""}>强制手机端（左人右信息）</option>
                    <option value="desktop" ${settings.uiLayout === "desktop" ? "selected" : ""}>强制电脑端手账布局</option>
                  </select>`
                })}
              </div>
            </details>
            <details class="nl4-adv-group" data-details-id="set-adv-expert" ${persistedOpenDetails.has("set-adv-expert") ? "open" : ""}>
              <summary>🧪 高级专家项（整段替换主系统提示词）${settings.customSystemPrompt ? ' <span class="nl4-badge nl4-badge-warn">已启用</span>' : ""}</summary>
              <div style="margin-top:8px">
                <div class="nl4-ws-custom-warn" style="margin-bottom:8px">
                  ⚠️ <b>专家功能：</b>填写后将整段替换主推演系统提示词，工坊槽位对主推演将不再生效，且改坏协议可能导致解析失败。日常调教请优先使用「工坊」页。
                </div>
                <textarea class="nl4-textarea" id="nl4-sys-prompt-edit" rows="8" placeholder="留空使用内置模板（当前若已填写则原样保留）">${esc(settings.customSystemPrompt ? settings.customSystemPrompt : getEffectiveSystemPrompt(settings))}</textarea>
                <div class="nl4-row-gap" style="margin-top:6px;flex-wrap:wrap">
                  <button type="button" class="nl4-btn nl4-btn-primary nl4-btn-sm" data-act="save-sys-prompt">保存为主系统提示词</button>
                  <button type="button" class="nl4-btn nl4-btn-sm" data-act="copy-sys-prompt">📋 复制当前提示词</button>
                  <button type="button" class="nl4-btn nl4-btn-sm" data-act="reset-sys-prompt">恢复内置默认</button>
                </div>
              </div>
            </details>
          </div>
        </div>

        <div class="nl4-box">
          <h3 class="nl4-h3">🩺 最近 5 次副 API 请求诊断</h3>
          <div class="nl4-logs">${logsHtml}</div>
        </div>

        <div class="nl4-box">
          <div class="nl4-bar">
            <button type="button" class="nl4-btn nl4-btn-sm" data-act="export-chat">导出当前聊天档案 JSON</button>
            <button type="button" class="nl4-btn nl4-btn-sm" data-act="import-chat">导入聊天档案 JSON</button>
            <button type="button" class="nl4-btn nl4-btn-sm" data-act="check-update" ${busyText || engine.isBusy?.() ? "disabled" : ""}>检查线上新版</button>
            <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-danger" data-act="clear-chat">${Date.now() <= clearArmedUntil ? "再点一次确认清空（4秒内）" : "清空当前聊天 NPC 数据"}</button>
          </div>
          <input type="file" id="nl4-import-file" accept=".json,application/json" class="nl4-hidden">
        </div>
      </div>`;
  };

  const buildWsUrlTrustHtml = (rawUrl) => {
    const clean = String(rawUrl || "").trim();
    if (!clean) return "";
    if (isOfficialWorkshopUrl(clean)) {
      return `<div class="nl4-ws-official-badge">🛡️ 官方维护联动包（来自 muzi9277/st-npc-life 仓库，可放心导入）</div>`;
    }
    if (/\.m?js(?:[?#]|$)/i.test(clean)) {
      return `<div class="nl4-ws-script-warn">⚠️ 第三方未知来源的 <code>.js</code> 脚本会执行代码，请仅安装信任作者发布的版本。</div>`;
    }
    return "";
  };

  const renderWorkshopSecurityModalHtml = () => {
    if (!wsPendingScript) return "";
    const isOfficial =
      isOfficialWorkshopUrl(wsPendingScript.sourceUrl) || isOfficialWorkshopUrl(wsPendingScript.originalUrl);
    if (isOfficial) {
      return `<div class="nl4-modal-backdrop" role="dialog" aria-label="官方联动包安装确认">
      <div class="nl4-box nl4-ws-security-modal">
        <h3 class="nl4-h3">🛡️ 安装官方维护联动包</h3>
        <div class="nl4-ws-official-badge" style="margin:8px 0">官方维护联动包 · muzi9277/st-npc-life</div>
        <p class="nl4-muted" style="font-size:12.5px;margin:8px 0">
          即将安装并启用 <b>${esc(wsPendingScript.name || "官方联动包")}</b>${wsPendingScript.sourceUrl ? `（来源：${esc(wsPendingScript.sourceUrl)}）` : ""}。该文件来自官方维护仓库，安装后热生效且不会改动插件本体。
        </p>
        <div class="nl4-row-gap" style="justify-content:flex-end;margin-top:12px">
          <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-cancel-script">取消</button>
          <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-primary" data-act="ws-confirm-script">确认安装并热生效</button>
        </div>
      </div>
    </div>`;
    }
    return `<div class="nl4-modal-backdrop" role="dialog" aria-label="外挂脚本安全确认">
      <div class="nl4-box nl4-ws-security-modal">
        <h3 class="nl4-h3">⚠️ 安装可执行外挂脚本（.js）</h3>
        <div class="nl4-ws-script-warn" style="margin:8px 0">⚠️ 第三方未知来源的 <code>.js</code> 脚本具有与网页同等的执行权限，请谨慎核实作者与代码来源。</div>
        <p class="nl4-muted" style="font-size:12.5px;margin:8px 0">
          即将导入并动态执行脚本 <b>${esc(wsPendingScript.name || "外部卡包")}</b>${wsPendingScript.sourceUrl ? `（来源：${esc(wsPendingScript.sourceUrl)}）` : ""}。仅在确认来源完全可信时继续安装。
        </p>
        <div class="nl4-row-gap" style="justify-content:flex-end;margin-top:12px">
          <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-cancel-script">取消</button>
          <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-primary" data-act="ws-confirm-script">我信任此来源，安装并热生效</button>
        </div>
      </div>
    </div>`;
  };

  const renderWikiDrawerHtml = () => {
    if (!wsHelpOpen) return "";
    const items = [
      {
        q: "怎么调校园日常、都市、奇幻或 NSFW 等不同题材与尺度？",
        a: "打开「工坊」页，可直接点击「🔍 识别当前角色卡」按卡生成建议底子，或在输入框写一句话/同人作品名点击「✨ AI 改写以上提示词」整段改写，也可以点选口味胶囊叠加。改完先看「本次提示词改动检查」和默认原文对比，满意再点确定生效。",
        tab: "workshop",
        btn: "前往工坊调整 →"
      },
      {
        q: "为什么在工坊点选、起草或导入预设后没有立刻生效？",
        a: "为了防止误触改乱当前存档，打开工坊不会自动发请求；点击「🔍 识别当前角色卡」、AI 改写、载入缓存草稿、点选列表或导入分享码都只会进入「待确认预览态」。你核对无误后点击底部的「确定并应用到当前聊天 / 保存修改并确定应用」，才会真正写入当前聊天生效。",
        tab: "workshop",
        btn: "前往工坊确认应用 →"
      },
      {
        q: "「平行宇宙 / OC 模式」和「大事件烈度上限」怎么选？",
        a: "如果只是借某作品的世界观背景、但卡里没有原著角色，请勾上「平行宇宙 / OC 模式」，防止后台乱刷出原作角色；校园或日常卡建议把「大事件烈度上限」选成「平淡日常」，硬性禁止凶杀、绑架、超自然或破产等出戏大事件。",
        tab: "workshop",
        btn: "前往工坊配置 →"
      },
      {
        q: "副 API 报错、乱码或触发安全拒答怎么办？",
        a: "只有在你确认启用了工坊预设时，遇到接口报错、返回格式损坏或常见软拒答套话（如「抱歉/无法生成」），本轮会自动剥离自定义规则用内置中性默认重跑 1 次；如果同一聊天连续 2 轮触发兜底，会自动暂停该预设防止双倍扣费。",
        tab: "api",
        btn: "前往接口页检查 →"
      },
      {
        q: "切回普通模式或切换角色卡时会串味吗？",
        a: "预设按当前聊天隔离。点活世界页顶部的「切回普通模式」即可立刻恢复默认（原地留有恢复按钮）；切到其他没有勾选记住偏好的角色卡时，也会自动恢复纯净默认设置，不会串味。",
        tab: "world",
        btn: "前往活世界查看状态条 →"
      }
    ];
    return `<div class="nl4-modal-backdrop" role="dialog" aria-label="使用指引与常见问答">
      <div class="nl4-box nl4-wiki-modal">
        <div class="nl4-card-head">
          <h3 class="nl4-h3">❓ 使用指引与常见问答（内置离线 · 0 Token）</h3>
          <button type="button" class="nl4-btn nl4-btn-sm" data-act="close-wiki" aria-label="关闭帮助">✕</button>
        </div>
        <div class="nl4-wiki-list">
          ${items
            .map(
              (it, i) => `<details class="nl4-wiki-item" ${i === 0 ? "open" : ""}>
                <summary>${esc(it.q)}</summary>
                <p class="nl4-muted">${esc(it.a)}</p>
                <button type="button" class="nl4-btn nl4-btn-sm nl4-wiki-jump" data-act="wiki-jump" data-jump-tab="${esc(it.tab)}">${esc(it.btn)}</button>
              </details>`
            )
            .join("")}
        </div>
      </div>
    </div>`;
  };

  const cloneWsPreset = (p) => {
    const rawTiers = p?.knobs?.eventTiers;
    const clonedTiers = normalizeEventTiers(rawTiers, p?.knobs?.flavors || p?.knobs?.eventFlavors || []);
    return normalizeWorkshopPreset({
      ...p,
      darkSideTags: Array.isArray(p?.darkSideTags) ? [...p.darkSideTags] : [],
      slots: p?.slots && typeof p.slots === "object" ? { ...p.slots } : {},
      knobs:
        p?.knobs && typeof p.knobs === "object"
          ? {
              ...p.knobs,
              canonNames: Array.isArray(p.knobs.canonNames) ? [...p.knobs.canonNames] : [],
              eventTiers: {
                l1: { tags: [...clonedTiers.l1.tags], custom: clonedTiers.l1.custom },
                l2: { tags: [...clonedTiers.l2.tags], custom: clonedTiers.l2.custom },
                l3: { tags: [...clonedTiers.l3.tags], custom: clonedTiers.l3.custom }
              }
            }
          : {},
      layers: Array.isArray(p?.layers) ? p.layers.map((x) => ({ ...x })) : [],
      history: Array.isArray(p?.history) ? p.history.map((h) => ({ ...h, slots: { ...(h.slots || {}) }, changes: Array.isArray(h.changes) ? h.changes.map((c) => ({ ...c })) : [] })) : [],
      cardProfile: p?.cardProfile && typeof p.cardProfile === "object" ? { ...p.cardProfile, canonNames: Array.isArray(p.cardProfile.canonNames) ? [...p.cardProfile.canonNames] : [] } : undefined
    });
  };

  const makeDefaultWsSelection = (preset = null, { preserveCustomCache = false } = {}) => {
    const k = preset?.knobs || {};
    const intensityId = String(k.intensityId || normalizeL3IntensityCap(k.l3Cap || "normal")).trim();
    const l3Cap = resolveHardL3Cap(intensityId, k.l3Cap || "normal");
    const tiers = normalizeEventTiers(k.eventTiers, k.flavors || k.eventFlavors || []);
    const pickCustom = (presetVal, cacheKey) => {
      const pv = String(presetVal || "").trim();
      if (pv) return pv;
      return preserveCustomCache ? String(wsCustomCache[cacheKey] || "") : "";
    };
    return {
      genre: String(k.genre || "").trim(),
      customGenre: pickCustom(k.customGenre, "customGenre"),
      intensityId,
      l3Cap,
      customIntensity: pickCustom(k.customIntensity, "customIntensity"),
      customIntensityMildGate: intensityId === "custom" && l3Cap === "mild",
      eventTiers: {
        l1: { tags: [...tiers.l1.tags], custom: tiers.l1.custom },
        l2: { tags: [...tiers.l2.tags], custom: tiers.l2.custom },
        l3: { tags: [...tiers.l3.tags], custom: tiers.l3.custom }
      },
      intimacyLevel: String(k.intimacyLevel || "suggestive").trim() || "suggestive",
      customIntimacy: pickCustom(k.customIntimacy, "customIntimacy"),
      intimacyScope: String(k.intimacyScope || "foreshadowed").trim() || "foreshadowed",
      customScope: pickCustom(k.customScope, "customScope"),
      canonMode: k.canonMode === "parallel" ? "parallel" : "off",
      canonWork: String(k.canonWork || "").trim(),
      canonNames: normalizeCanonNames(k.canonNames || [])
    };
  };

  const getWsContextKey = () => {
    const cid = String(host.chat.currentChatId?.() || "");
    const cname = String(host.chat.getCharacterCardInfo?.()?.name || "");
    return `${cid}::${cname}`;
  };

  const loadBaselineWsDraft = (chatState) => {
    const store = loadWorkshopStore();
    const activePresetId = String(chatState?.world?.activePresetId || "");
    if (activePresetId) {
      const hit = store.presets.find((p) => p.id === activePresetId);
      if (hit) {
        wsStagedPresetId = hit.id;
        wsDraft = cloneWsPreset(hit);
        wsSelection = makeDefaultWsSelection(wsDraft, { preserveCustomCache: true });
        wsDraftOrigin = "saved";
        wsDraftDirty = false;
        return;
      }
    }
    wsStagedPresetId = "";
    wsDraft = normalizeWorkshopPreset({
      id: "",
      name: "默认自定义方案",
      knobs: { l3Cap: "normal", canonMode: "off" },
      slots: {}
    });
    wsSelection = makeDefaultWsSelection(wsDraft);
    wsDraftOrigin = "blank";
    wsDraftDirty = false;
  };

  const syncWorkshopPreviewContext = (chatState) => {
    const nextKey = getWsContextKey();
    if (nextKey !== wsDraftBoundChatKey) {
      wsDraftBoundChatKey = nextKey;
      // Invalidate any in-flight async workshop requests from the previous chat/card
      wsAsyncReqSeq++;
      wsIdentifyInFlight = false;
      wsFuseInFlight = false;
      wsDraft = null;
      wsStagedPresetId = "";
      wsDraftDirty = false;
      wsDraftOrigin = "blank";
      wsStep = 1;
      wsNote = "";
      wsCustomCache = { customGenre: "", customIntensity: "", customIntimacy: "", customScope: "" };
      wsCardProfile = null;
      wsCardProfileMeta = { generatedAt: 0, fromCache: false };
      wsLastFuseResult = null;
      wsStep4View = "changes";
      wsDiffMode = "prev";
      wsEditingSlots = new Set();
      wsImportModalOpen = false;
      wsConfirmModalOpen = false;
      wsConfirmBindChar = false;
      wsHistoryModalOpen = false;
    }
    if (!wsDraft) {
      loadBaselineWsDraft(chatState);
    }
  };

  const getWsDraftObj = () => {
    if (!wsDraft) {
      loadBaselineWsDraft(engine.getChatState());
    }
    return wsDraft;
  };

  const countWsOverriddenSlots = (draft) =>
    PROMPT_SLOT_IDS.filter((id) => hasSlotOverride(id, draft)).length;

  const isWsDraftSyncedWithActive = (chatState) => {
    const activePresetId = String(chatState?.world?.activePresetId || "");
    return Boolean(activePresetId && wsStagedPresetId === activePresetId && !wsDraftDirty);
  };

  const refreshWsStickyLabelsInDom = () => {
    const chatState = engine.getChatState();
    const draft = getWsDraftObj();
    const ovCount = countWsOverriddenSlots(draft);
    const isSynced = isWsDraftSyncedWithActive(chatState);
    const nameEl = panel.querySelector("#nl4-ws-sticky-name");
    if (nameEl) nameEl.textContent = draft.name || DEFAULT_PRESET_NAME;
    const metaEl = panel.querySelector("#nl4-ws-sticky-meta");
    if (metaEl) {
      const parts = [];
      if (wsDraftDirty) parts.push("未保存改动");
      else if (isSynced) parts.push("已与当前聊天同步");
      parts.push(`已改 ${ovCount} 个槽位`);
      metaEl.textContent = parts.join(" · ");
    }
    const confirmBtn = panel.querySelector("#nl4-ws-confirm-btn");
    if (confirmBtn) {
      if (Date.now() < wsAppliedFlashUntil) {
        confirmBtn.textContent = "✅ 已启用";
        confirmBtn.disabled = false;
        confirmBtn.classList.add("is-flash");
      } else if (isSynced) {
        confirmBtn.textContent = "当前已生效";
        confirmBtn.disabled = true;
        confirmBtn.classList.remove("is-flash");
      } else {
        confirmBtn.textContent = "✅ 确定启用";
        confirmBtn.disabled = false;
        confirmBtn.classList.remove("is-flash");
      }
    }
  };

  const triggerAppliedFlash = () => {
    wsAppliedFlashUntil = Date.now() + 2600;
    if (wsAppliedFlashTimer) clearTimeout(wsAppliedFlashTimer);
    wsAppliedFlashTimer = setTimeout(() => {
      wsAppliedFlashTimer = null;
      if (isOpen) render();
    }, 2650);
  };

  const runManualCardIdentify = async () => {
    if (wsIdentifyInFlight || wsFuseInFlight) return;
    const reqId = ++wsAsyncReqSeq;
    const startKey = getWsContextKey();
    wsIdentifyInFlight = true;
    render();
    try {
      const cardCtx = (await engine.collectCardContextForWorkshop?.()) || {};
      if (reqId !== wsAsyncReqSeq || getWsContextKey() !== startKey) return;
      const res = await identifyCardProfile(host, engine.getSettings(), cardCtx);
      if (reqId !== wsAsyncReqSeq || getWsContextKey() !== startKey) return;
      if (!res?.ok) {
        notify(res?.refused ? "warn" : "error", res?.error || "识别失败，请稍后再试");
        return;
      }
      wsCardProfile = { ...res.profile, canonNames: normalizeCanonNames(res.profile.canonNames || []) };
      wsCardProfileMeta = { generatedAt: Date.now(), fromCache: false };
      wsStep = 1;
      notify("success", "已整理出卡面档案（仅写入预览，尚未生效），请核对后进入下一步");
    } catch (err) {
      if (reqId !== wsAsyncReqSeq || getWsContextKey() !== startKey) return;
      notify("error", `识别出错：${err?.message || err}`);
    } finally {
      if (reqId === wsAsyncReqSeq) {
        wsIdentifyInFlight = false;
        render();
      }
    }
  };

  const runWorkshopFusion = async () => {
    if (wsFuseInFlight || wsIdentifyInFlight) return;
    const reqId = ++wsAsyncReqSeq;
    const startKey = getWsContextKey();
    const baseDraft = cloneWsPreset(getWsDraftObj());
    const tiersSnap = normalizeEventTiers(wsSelection.eventTiers);
    const selSnap = {
      ...wsSelection,
      eventTiers: {
        l1: { tags: [...tiersSnap.l1.tags], custom: tiersSnap.l1.custom },
        l2: { tags: [...tiersSnap.l2.tags], custom: tiersSnap.l2.custom },
        l3: { tags: [...tiersSnap.l3.tags], custom: tiersSnap.l3.custom }
      },
      l3Cap: resolveHardL3Cap(wsSelection.intensityId, wsSelection.customIntensityMildGate ? "mild" : wsSelection.l3Cap),
      canonNames: normalizeCanonNames(wsSelection.canonNames || [])
    };
    const noteSnap = String(wsNote || "").trim();
    const profileSnap = wsCardProfile ? { ...wsCardProfile, canonNames: [...(wsCardProfile.canonNames || [])] } : null;

    wsFuseInFlight = true;
    wsLastFuseResult = null;
    wsStep = 3;
    render();
    try {
      const activeLockedSlots = engine.getActiveWorkshopStatus?.()?.lockedSlots || null;
      const res = await fuseWorkshopPreset(host, engine.getSettings(), {
        preset: baseDraft,
        selection: selSnap,
        note: noteSnap,
        cardProfile: profileSnap,
        lockedSlots: activeLockedSlots
      });
      if (reqId !== wsAsyncReqSeq || getWsContextKey() !== startKey) return;
      wsLastFuseResult = res;
      if (!res?.ok) {
        notify(res?.refused ? "warn" : "error", res?.error || "AI 融写失败，原草稿未改动");
        wsStep = 3;
        return;
      }
      wsDraft = cloneWsPreset(res.preset);
      wsDraftDirty = true;
      wsDraftOrigin = "ai_fused";
      wsDiffMode = "prev";
      wsStep4View = "changes";
      wsStep = 4;
      wsEditingSlots = new Set();
      notify("success", `融写完成（改动 ${res.updatedSlotIds?.length || 0} 个槽位，尚未生效），请逐条检查后点「确定启用」`);
    } catch (err) {
      if (reqId !== wsAsyncReqSeq || getWsContextKey() !== startKey) return;
      wsLastFuseResult = { ok: false, refused: false, error: `AI 融写异常：${err?.message || err}。当前草稿与历史记录未受影响。` };
      notify("error", wsLastFuseResult.error);
      wsStep = 3;
    } finally {
      if (reqId === wsAsyncReqSeq) {
        wsFuseInFlight = false;
        render();
      }
    }
  };

  const renderWorkshopImportModalHtml = () => {
    if (!wsImportModalOpen) return "";
    return `<div class="nl4-modal-backdrop" role="dialog" aria-label="导入预设或强化包">
      <div class="nl4-box nl4-ws-modal">
        <div class="nl4-card-head">
          <h3 class="nl4-h3">📥 导入预设 / 强化包</h3>
          <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-close-import" aria-label="关闭">✕</button>
        </div>
        <div class="nl4-muted" style="font-size:11.5px;margin:4px 0 8px">所有导入都会先载入预览草稿，点击「确定启用」后才会在当前聊天生效。</div>

        <div class="nl4-ws-import-sec">
          <div class="nl4-ws-import-title">方式 1：选择本地文件（.json 预设 / .js 强化包）</div>
          <div class="nl4-ws-script-warn">⚠️ <code>.js</code> 是会执行代码的扩展包，只装你信任的作者发布的。</div>
          <label class="nl4-btn nl4-btn-sm" style="cursor:pointer;margin-top:6px;display:inline-flex">
            📂 选择 .json / .js 文件
            <input type="file" id="nl4-ws-file" accept=".json,.js" style="display:none">
          </label>
        </div>

        <div class="nl4-ws-import-sec">
          <div class="nl4-ws-import-title">方式 2：粘贴分享码或 JSON 文本（支持 STNPCLIFE3: 与旧版 STNPCLIFE1:）</div>
          <textarea class="nl4-textarea" id="nl4-ws-paste" rows="3" placeholder="粘贴 STNPCLIFE3:... 分享码或 JSON 预设文本">${esc(wsPasteVal)}</textarea>
          <div class="nl4-row-gap" style="justify-content:flex-end;margin-top:6px">
            <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-primary" data-act="ws-import-paste">导入到预览</button>
          </div>
        </div>

        <div class="nl4-ws-import-sec">
          <div class="nl4-ws-import-title">方式 3：链接下载（GitHub 自动走国内镜像降级）</div>
          <div class="nl4-row-gap" style="flex-wrap:wrap">
            <input class="nl4-input" style="flex:1 1 180px" id="nl4-ws-url" value="${esc(wsUrlVal)}" placeholder="GitHub / jsDelivr / 直链（.json 或 .js）">
            <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-primary" data-act="ws-fetch-url" ${busyText ? "disabled" : ""}>${busyText ? esc(busyText) : "下载并导入"}</button>
          </div>
          <div id="nl4-ws-url-trust" style="margin-top:6px">${buildWsUrlTrustHtml(wsUrlVal)}</div>
        </div>
      </div>
    </div>`;
  };

  const renderWorkshopConfirmModalHtml = () => {
    if (!wsConfirmModalOpen) return "";
    const draft = getWsDraftObj();
    const curCharName = String(host.chat.getCharacterCardInfo?.()?.name || "").trim();
    const modSlotLabels = PROMPT_SLOT_IDS.filter((id) => hasSlotOverride(id, draft)).map((id) => PROMPT_SLOTS[id].label);
    const intenMeta =
      WORKSHOP_GUIDES.intensities.find((c) => c.id === (draft.knobs?.intensityId || normalizeL3IntensityCap(draft.knobs?.l3Cap))) ||
      WORKSHOP_GUIDES.intensities[1];
    const intenLabel =
      draft.knobs?.intensityId === "custom"
        ? `自定义（${draft.knobs?.l3Cap === "mild" ? "已开防暴力硬闸" : "常规兜底"}）`
        : intenMeta.label;
    const intObj = WORKSHOP_GUIDES.intimacyLevels.find((x) => x.id === draft.knobs?.intimacyLevel);
    const intLabel = draft.knobs?.intimacyLevel === "custom" ? `自定义${draft.knobs?.customIntimacy ? `：${draft.knobs.customIntimacy.slice(0, 14)}` : ""}` : (intObj?.label || "暧昧拉扯");
    const scopeObj = WORKSHOP_GUIDES.intimacyScopes.find((x) => x.id === draft.knobs?.intimacyScope);
    const scopeLabel = draft.knobs?.intimacyScope === "custom" ? `自定义${draft.knobs?.customScope ? `：${draft.knobs.customScope.slice(0, 14)}` : ""}` : (scopeObj?.label || "只对有铺垫的角色");
    let lintWarnCount = 0;
    const lintCtx = { canonMode: draft.knobs?.canonMode, canonNames: draft.knobs?.canonNames || [] };
    for (const id of PROMPT_SLOT_IDS) {
      if (hasSlotOverride(id, draft)) lintWarnCount += lintSlotText(id, resolveSlotText(id, draft), lintCtx).issues.length;
    }
    return `<div class="nl4-modal-backdrop" role="dialog" aria-label="确认启用工坊版本">
      <div class="nl4-box nl4-ws-modal">
        <div class="nl4-card-head">
          <h3 class="nl4-h3">✅ 确认启用到当前聊天</h3>
          <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-close-confirm" aria-label="关闭">✕</button>
        </div>
        <div class="nl4-ws-confirm-summary">
          <div><b>版本名称：</b>${esc(draft.name || DEFAULT_PRESET_NAME)}</div>
          <div><b>改动槽位：</b>${modSlotLabels.length ? esc(modSlotLabels.join("、")) : "无（等同出厂默认）"}</div>
          <div><b>事件烈度：</b>${esc(intenLabel)}</div>
          <div><b>私密尺度：</b>${esc(intLabel)}（范围：${esc(scopeLabel)}）</div>
          <div><b>同人防串戏：</b>${draft.knobs?.canonMode === "parallel" ? `开启（拦截 ${draft.knobs?.canonNames?.length || 0} 人）` : "关闭"}</div>
          <div><b>检查器提醒：</b>${lintWarnCount > 0 ? `<span style="color:var(--nl4-warn,#e5a857)">${lintWarnCount} 条</span>` : "0 条"}</div>
        </div>
        <label class="nl4-ws-parallel-row" style="margin-top:10px">
          <input type="checkbox" id="nl4-ws-confirm-bind" ${wsConfirmBindChar ? "checked" : ""} ${curCharName ? "" : "disabled"}>
          <span>记住：这张卡默认用此版本${curCharName ? `（${esc(curCharName)}）` : ""}（默认不勾）</span>
        </label>
        <div class="nl4-row-gap" style="justify-content:flex-end;margin-top:12px">
          <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-close-confirm">取消</button>
          <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-primary" data-act="ws-confirm-apply">确认启用到当前聊天</button>
        </div>
      </div>
    </div>`;
  };

  const renderWorkshopHistoryModalHtml = () => {
    if (!wsHistoryModalOpen) return "";
    const draft = getWsDraftObj();
    const hist = Array.isArray(draft.history) ? [...draft.history].reverse() : [];
    const srcLabel = (s) => (s === "ai" ? "AI 融写" : s === "import" ? "导入" : "手动修改");
    return `<div class="nl4-modal-backdrop" role="dialog" aria-label="修订历史">
      <div class="nl4-box nl4-ws-modal">
        <div class="nl4-card-head">
          <h3 class="nl4-h3">🕒 修订历史（最多保留 10 版）</h3>
          <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-close-history" aria-label="关闭">✕</button>
        </div>
        <div class="nl4-muted" style="font-size:11.5px;margin:4px 0 8px">回退只改变当前草稿，不会自动改动正在生效的聊天设置。</div>
        <div class="nl4-ws-list" style="max-height:55vh;overflow-y:auto">
          ${
            hist.length
              ? hist
                  .map(
                    (h) => `<div class="nl4-ws-hist-row">
                      <div style="min-width:0;flex:1">
                        <div class="nl4-row-gap" style="flex-wrap:wrap">
                          <b>第 ${esc(h.rev)} 版</b>
                          <span class="nl4-badge">${esc(srcLabel(h.source))}</span>
                          <span class="nl4-muted" style="font-size:11px">${esc(fmtTime(h.at))}</span>
                        </div>
                        <div class="nl4-muted" style="font-size:11.5px;margin-top:2px">${esc(h.note || "无备注")} · ${Array.isArray(h.changes) ? h.changes.length : 0} 条变动记录</div>
                      </div>
                      <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-restore-rev" data-rev="${esc(h.rev)}">回退到此版</button>
                    </div>`
                  )
                  .join("")
              : `<div class="nl4-muted" style="font-size:12px">暂无修订记录。做一次 AI 融写或回退操作后会自动记录。</div>`
          }
        </div>
      </div>
    </div>`;
  };

  const renderWsStep1Html = (curCharName, store, cachedCardDraft) => {
    const prof = wsCardProfile;
    const profileHtml = prof
      ? `<div class="nl4-ws-profile-card">
          <div class="nl4-card-head" style="flex-wrap:wrap;gap:6px">
            <b style="font-size:12.5px">📋 卡面档案（事实层 · 可直接修改）</b>
            <span class="nl4-muted" style="font-size:11px">${wsCardProfileMeta.fromCache ? "来自上次缓存" : "刚刚识别"}${wsCardProfileMeta.generatedAt ? ` · ${esc(fmtTime(wsCardProfileMeta.generatedAt))}` : ""}</span>
          </div>
          <div class="nl4-ws-profile-grid">
            <label>题材
              <select class="nl4-input nl4-input-sm" id="nl4-ws-prof-genre">
                ${WORKSHOP_GUIDES.genres.map((g) => `<option value="${esc(g.id)}" ${prof.genre === g.id ? "selected" : ""}>${esc(g.label)}</option>`).join("")}
                <option value="other" ${!WORKSHOP_GUIDES.genres.some((g) => g.id === prof.genre) ? "selected" : ""}>其他</option>
              </select>
            </label>
            <label>时代
              <input class="nl4-input nl4-input-sm" id="nl4-ws-prof-era" value="${esc(prof.era || "")}" placeholder="如：现代 / 古代 / 架空">
            </label>
            <label>建议烈度
              <select class="nl4-input nl4-input-sm" id="nl4-ws-prof-l3">
                ${WORKSHOP_L3_CAPS.map((c) => `<option value="${esc(c.id)}" ${(prof.suggestedL3Cap || "normal") === c.id ? "selected" : ""}>${esc(c.label)}</option>`).join("")}
              </select>
            </label>
            <label>私密基调
              <select class="nl4-input nl4-input-sm" id="nl4-ws-prof-tone">
                <option value="clean" ${prof.intimacyTone === "clean" ? "selected" : ""}>清水</option>
                <option value="suggestive" ${!prof.intimacyTone || prof.intimacyTone === "suggestive" ? "selected" : ""}>暧昧向</option>
                <option value="adult" ${prof.intimacyTone === "adult" ? "selected" : ""}>成人向</option>
              </select>
            </label>
          </div>
          <label class="nl4-ws-parallel-row">
            <input type="checkbox" id="nl4-ws-prof-fanwork" ${prof.isFanwork ? "checked" : ""}>
            <span>借用已有作品背景（同人）</span>
          </label>
          ${
            prof.isFanwork
              ? `<div class="nl4-ws-profile-grid" style="margin-top:6px">
                  <label>作品名<input class="nl4-input nl4-input-sm" id="nl4-ws-prof-work" value="${esc(prof.work || "")}" placeholder="作品名称"></label>
                  <label>模式
                    <select class="nl4-input nl4-input-sm" id="nl4-ws-prof-canonmode">
                      <option value="original" ${prof.canonMode === "original" ? "selected" : ""}>原作角色卡</option>
                      <option value="parallel" ${prof.canonMode === "parallel" ? "selected" : ""}>平行宇宙 / OC</option>
                    </select>
                  </label>
                </div>
                <div style="margin-top:8px">
                  <div class="nl4-muted" style="font-size:11.5px;margin-bottom:4px">原作角色拦截名单（平行宇宙模式下落账拦截，点 × 移除）</div>
                  <div class="nl4-ws-pill-row">
                    ${(prof.canonNames || [])
                      .map(
                        (nm) => `<span class="nl4-mask-pill">${esc(nm)}<button type="button" class="nl4-mask-x" data-act="ws-profile-del-canon" data-val="${esc(nm)}" aria-label="移除">×</button></span>`
                      )
                      .join("") || '<span class="nl4-muted" style="font-size:11px">暂无名单</span>'}
                  </div>
                  <div class="nl4-row-gap" style="margin-top:5px;flex-wrap:wrap">
                    <input class="nl4-input nl4-input-sm" style="flex:1 1 130px" id="nl4-ws-prof-canon-add" placeholder="手动添加原作角色名">
                    <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-profile-add-canon">＋ 添加</button>
                  </div>
                </div>`
              : ""
          }
          ${prof.genreNote ? `<div class="nl4-muted" style="font-size:11px;margin-top:6px">题材依据：${esc(prof.genreNote)}</div>` : ""}
          ${prof.intimacyEvidence ? `<div class="nl4-muted" style="font-size:11px;margin-top:2px">尺度依据：${esc(prof.intimacyEvidence)}</div>` : ""}
          <div class="nl4-row-gap" style="justify-content:flex-end;margin-top:10px">
            <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-primary" data-act="ws-apply-profile-next">这些没问题，下一步 →</button>
          </div>
        </div>`
      : "";

    const cacheHint =
      cachedCardDraft?.profile && !wsCardProfile
        ? `<div class="nl4-ws-auto-hint nl4-card-head" style="gap:8px;flex-wrap:wrap;margin-top:8px">
            <span>💾 上次为「${esc(curCharName)}」识别于 ${esc(fmtTime(cachedCardDraft.generatedAt))}（未自动载入）</span>
            <div class="nl4-row-gap">
              <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-load-card-cache">载入档案</button>
              <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-detect-card" ${wsIdentifyInFlight || wsFuseInFlight ? "disabled" : ""}>${wsIdentifyInFlight ? "识别中…" : "重新识别"}</button>
            </div>
          </div>`
        : "";

    return `<div class="nl4-ws-step-body">
      <label class="nl4-ws-field-label">版本名称（会显示在顶栏、分享码和导出文件中）
        <input class="nl4-input" id="nl4-ws-name" value="${esc(getWsDraftObj().name || DEFAULT_PRESET_NAME)}" maxlength="48" placeholder="例如：我的江湖夜话 / 校园清水版">
      </label>

      <div class="nl4-ws-base-grid">
        <button type="button" class="nl4-ws-base-card" data-act="ws-base-default">
          <b>从默认开始</b>
          <span class="nl4-muted">插件出厂的中性设定，什么题材都能跑，但不会特别贴合你的卡。</span>
        </button>
        <button type="button" class="nl4-ws-base-card" data-act="ws-detect-card" ${wsIdentifyInFlight || wsFuseInFlight ? "disabled" : ""}>
          <b>${wsIdentifyInFlight ? "⏳ 识别中…" : "🔍 识别当前角色卡"}</b>
          <span class="nl4-muted">会调用 1 次副 API，读取角色卡、核心世界书与最近几楼。只在点击时调用。</span>
        </button>
        ${
          store.presets.length
            ? `<button type="button" class="nl4-ws-base-card" data-act="ws-base-saved">
                <b>从我的版本继续</b>
                <span class="nl4-muted">当前已保存 ${store.presets.length} 个版本，可直接进入叠偏好。</span>
              </button>`
            : ""
        }
      </div>

      ${cacheHint}
      ${profileHtml}
    </div>`;
  };

  const buildWsSummaryParts = (sel, noteText) => {
    const parts = [];
    if (sel.genre === "custom") {
      parts.push(sel.customGenre ? `题材「${sel.customGenre.slice(0, 12)}」` : "自定义题材");
    } else {
      const g = WORKSHOP_GUIDES.genres.find((x) => x.id === sel.genre);
      if (g) parts.push(`${g.label}底色`);
    }
    if (sel.intensityId === "custom") {
      parts.push(`自定义烈度${sel.customIntensityMildGate ? "（开防暴力硬闸）" : ""}`);
    } else {
      const inten = WORKSHOP_GUIDES.intensities.find((x) => x.id === (sel.intensityId || normalizeL3IntensityCap(sel.l3Cap)));
      if (inten) parts.push(inten.label);
    }
    const tiers = normalizeEventTiers(sel.eventTiers);
    for (const tk of ["l1", "l2", "l3"]) {
      const def = WORKSHOP_GUIDES.eventTiers[tk];
      const node = tiers[tk];
      const labels = node.tags.map((tid) => def.tags.find((t) => t.id === tid)?.label).filter(Boolean);
      if (labels.length || node.custom) {
        parts.push(`${tk.toUpperCase()}:${[...labels, node.custom ? "自定义XP" : ""].filter(Boolean).join("/")}`);
      }
    }
    const intLabel =
      sel.intimacyLevel === "custom"
        ? (sel.customIntimacy ? `自定义尺度「${sel.customIntimacy.slice(0, 10)}」` : "自定义尺度")
        : (WORKSHOP_GUIDES.intimacyLevels.find((x) => x.id === sel.intimacyLevel)?.label || "");
    const scopeLabel =
      sel.intimacyScope === "custom"
        ? "自定义范围"
        : (WORKSHOP_GUIDES.intimacyScopes.find((x) => x.id === sel.intimacyScope)?.label || "");
    if (intLabel) parts.push(scopeLabel ? `${intLabel}（${scopeLabel}）` : intLabel);
    if (sel.canonMode === "parallel") parts.push("同人平行/OC");
    if (String(noteText || "").trim()) parts.push("补充 1 句");
    return parts;
  };

  const renderWsStep2Html = () => {
    const sel = wsSelection;
    const genreObj = WORKSHOP_GUIDES.genres.find((g) => g.id === sel.genre) || null;
    const curIntensityId = sel.intensityId || normalizeL3IntensityCap(sel.l3Cap);
    const l3Obj = WORKSHOP_GUIDES.intensities.find((x) => x.id === curIntensityId) || null;
    const exText = l3Obj ? (l3Obj.examplesByGenre?.[genreObj?.id || "urban"] || l3Obj.examplesByGenre?.urban || "") : "";
    const intObj = WORKSHOP_GUIDES.intimacyLevels.find((x) => x.id === sel.intimacyLevel) || null;
    const scopeObj = WORKSHOP_GUIDES.intimacyScopes.find((x) => x.id === sel.intimacyScope) || null;
    const tiers = normalizeEventTiers(sel.eventTiers);
    const conflicts = detectPreferenceConflicts({
      knobs: getWsDraftObj().knobs,
      cardProfile: wsCardProfile,
      selection: {
        ...sel,
        eventTiers: tiers,
        l3Cap: resolveHardL3Cap(curIntensityId, sel.customIntensityMildGate ? "mild" : sel.l3Cap)
      }
    });
    const summaryParts = buildWsSummaryParts(sel, wsNote);

    const toggleGuideHtml = (gid, text) => {
      const open = wsExpandedGuideIds.has(gid);
      return `<button type="button" class="nl4-ws-info-btn" data-act="ws-toggle-guide" data-guide-id="${esc(gid)}">${open ? "收起指导语" : "查看指导语"}</button>` +
        (open ? `<div class="nl4-ws-guide-preview">${esc(text)}</div>` : "");
    };

    const tierRowsHtml = ["l1", "l2", "l3"]
      .map((tk) => {
        const def = WORKSHOP_GUIDES.eventTiers[tk];
        const node = tiers[tk];
        return `<div class="nl4-ws-tier-row">
          <div class="nl4-ws-tier-head">
            <b>${esc(def.title)}</b>
            <span class="nl4-muted">${esc(def.subtitle)}</span>
          </div>
          <div class="nl4-ws-tier-controls">
            <div class="nl4-ws-pill-row">
              ${def.tags
                .map(
                  (tag) => `<button type="button" class="nl4-ws-pill ${node.tags.includes(tag.id) ? "active" : ""}" data-act="ws-sel-tier-tag" data-tier="${esc(tk)}" data-val="${esc(tag.id)}">${esc(tag.label)}</button>`
                )
                .join("")}
            </div>
            <input class="nl4-input nl4-input-sm nl4-ws-tier-input" data-ws-tier-custom="${esc(tk)}" value="${esc(node.custom || "")}" maxlength="120" placeholder="${esc(def.placeholder)}">
          </div>
        </div>`;
      })
      .join("");

    return `<div class="nl4-ws-step-body">
      <div class="nl4-ws-group">
        <div class="nl4-ws-group-head">
          <b>题材底色（单选 · 17 项）</b>
          ${genreObj ? toggleGuideHtml(`g:${genreObj.id}`, genreObj.guide) : ""}
        </div>
        <div class="nl4-muted nl4-ws-group-help">影响世界的日常常识与冲突来源；不会改动任何角色卡原文。</div>
        <div class="nl4-ws-pill-row">
          ${WORKSHOP_GUIDES.genres
            .map(
              (g) => `<button type="button" class="nl4-ws-pill ${sel.genre === g.id ? "active" : ""}" data-act="ws-sel-genre" data-val="${esc(g.id)}">${esc(g.label)}</button>`
            )
            .join("")}
          <button type="button" class="nl4-ws-pill nl4-ws-pill-custom ${sel.genre === "custom" ? "active" : ""}" data-act="ws-sel-genre" data-val="custom">+ 自定义</button>
        </div>
        ${
          sel.genre === "custom"
            ? `<div class="nl4-ws-custom-box">
                <input class="nl4-input nl4-input-sm" id="nl4-ws-custom-genre" value="${esc(sel.customGenre || "")}" maxlength="80" placeholder="自定义题材，如：蒸汽朋克、星际歌剧、种田基建">
              </div>`
            : ""
        }
      </div>

      <div class="nl4-ws-group">
        <div class="nl4-ws-group-head">
          <b>事件烈度（单选 · 5 档）</b>
          ${l3Obj ? toggleGuideHtml(`i:${l3Obj.id}`, l3Obj.guide) : ""}
        </div>
        <div class="nl4-ws-pill-row">
          ${WORKSHOP_GUIDES.intensities
            .map(
              (it) => `<button type="button" class="nl4-ws-pill ${curIntensityId === it.id ? "active" : ""}" data-act="ws-sel-l3cap" data-val="${esc(it.id)}">${esc(it.label)}</button>`
            )
            .join("")}
          <button type="button" class="nl4-ws-pill nl4-ws-pill-custom ${curIntensityId === "custom" ? "active" : ""}" data-act="ws-sel-l3cap" data-val="custom">+ 自定义</button>
        </div>
        ${
          curIntensityId === "custom"
            ? `<div class="nl4-ws-custom-box">
                <input class="nl4-input nl4-input-sm" id="nl4-ws-custom-intensity" value="${esc(sel.customIntensity || "")}" maxlength="120" placeholder="自定义大事件上限与禁区，如：允许商战破产，禁止黑帮枪战">
                <label class="nl4-ws-parallel-row" style="margin-top:6px">
                  <input type="checkbox" id="nl4-ws-custom-mild-gate" ${sel.customIntensityMildGate ? "checked" : ""}>
                  <span>同时开启日常防暴力硬闸（L3 降级并拦截强暴力犯罪）</span>
                </label>
              </div>`
            : `<div class="nl4-muted" style="font-size:11.5px;margin-top:5px;line-height:1.45">本题材示例：${esc(exText)}</div>`
        }
      </div>

      <div class="nl4-ws-group">
        <div class="nl4-ws-group-head">
          <b>各层级事件倾向与 XP（L1 / L2 / L3 · 可多选）</b>
        </div>
        <div class="nl4-muted nl4-ws-group-help">只提供叙事引力与演化方向，绝不写死具体桥段或强制每轮触发；具体发生什么交给角色自己长出来。</div>
        <div class="nl4-ws-tier-list">${tierRowsHtml}</div>
      </div>

      <div class="nl4-ws-group">
        <div class="nl4-ws-group-head">
          <b>心理与私密尺度（单选 · 6 级）</b>
          ${intObj ? toggleGuideHtml(`m:${intObj.id}`, intObj.guide) : ""}
        </div>
        <div class="nl4-ws-pill-row">
          ${WORKSHOP_GUIDES.intimacyLevels
            .map(
              (m) => `<button type="button" class="nl4-ws-pill ${sel.intimacyLevel === m.id ? "active" : ""}" data-act="ws-sel-intimacy" data-val="${esc(m.id)}">${esc(m.label)}</button>`
            )
            .join("")}
          <button type="button" class="nl4-ws-pill nl4-ws-pill-custom ${sel.intimacyLevel === "custom" ? "active" : ""}" data-act="ws-sel-intimacy" data-val="custom">+ 自定义</button>
        </div>
        ${
          sel.intimacyLevel === "custom"
            ? `<div class="nl4-ws-custom-box">
                <input class="nl4-input nl4-input-sm" id="nl4-ws-custom-intimacy" value="${esc(sel.customIntimacy || "")}" maxlength="120" placeholder="自定义心理暗流或亲密尺度倾向（不含破限词）">
              </div>`
            : ""
        }
        <div class="nl4-muted" style="font-size:11.5px;margin:8px 0 4px">作用范围（默认只对有铺垫的角色，防 OOC）：</div>
        <div class="nl4-ws-pill-row">
          ${WORKSHOP_GUIDES.intimacyScopes
            .map(
              (sc) => `<button type="button" class="nl4-ws-pill ${sel.intimacyScope === sc.id ? "active" : ""}" data-act="ws-sel-scope" data-val="${esc(sc.id)}">${esc(sc.label)}</button>`
            )
            .join("")}
          <button type="button" class="nl4-ws-pill nl4-ws-pill-custom ${sel.intimacyScope === "custom" ? "active" : ""}" data-act="ws-sel-scope" data-val="custom">+ 自定义</button>
        </div>
        ${
          sel.intimacyScope === "custom"
            ? `<div class="nl4-ws-custom-box">
                <input class="nl4-input nl4-input-sm" id="nl4-ws-custom-scope" value="${esc(sel.customScope || "")}" maxlength="120" placeholder="自定义作用对象，如：仅反派阵营、仅同门师姐弟、排除特定角色">
              </div>`
            : scopeObj?.warn
              ? `<div class="nl4-ws-inline-warn">⚠️ ${esc(scopeObj.warn)}</div>`
              : ""
        }
      </div>

      <details class="nl4-ws-group-details" data-details-id="ws-canon-box" ${sel.genre === "fanwork" || sel.canonMode === "parallel" || persistedOpenDetails.has("ws-canon-box") ? "open" : ""}>
        <summary>同人防串戏设置（选填 · 当前：${sel.canonMode === "parallel" ? `平行宇宙，拦截 ${sel.canonNames?.length || 0} 人` : "关闭"}）</summary>
        <div style="margin-top:6px">
          <label class="nl4-ws-parallel-row">
            <input type="checkbox" id="nl4-ws-sel-parallel" ${sel.canonMode === "parallel" ? "checked" : ""}>
            <span>启用平行宇宙 / OC 模式（只借常识与势力，落账拦截未登场原作角色）</span>
          </label>
          <input class="nl4-input nl4-input-sm" style="margin-top:6px" id="nl4-ws-sel-work" value="${esc(sel.canonWork || "")}" placeholder="借用的作品名（选填）">
          <div class="nl4-ws-pill-row" style="margin-top:6px">
            ${(sel.canonNames || [])
              .map(
                (nm) => `<span class="nl4-mask-pill">${esc(nm)}<button type="button" class="nl4-mask-x" data-act="ws-sel-del-canon" data-val="${esc(nm)}" aria-label="移除">×</button></span>`
              )
              .join("")}
          </div>
          <div class="nl4-row-gap" style="margin-top:5px;flex-wrap:wrap">
            <input class="nl4-input nl4-input-sm" style="flex:1 1 130px" id="nl4-ws-sel-canon-add" placeholder="添加要拦截的原作角色名">
            <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-sel-add-canon">＋ 添加</button>
          </div>
        </div>
      </details>

      <div class="nl4-ws-group">
        <label class="nl4-ws-field-label">一句话补充（选填）
          <input class="nl4-input" id="nl4-ws-note" value="${esc(wsNote)}" maxlength="240" placeholder="如：门派之间多点暗中较劲，但别动不动死人">
        </label>
      </div>

      ${
        conflicts.length
          ? `<div class="nl4-ws-conflict-box">${conflicts.map((c) => `<div>⚠️ ${esc(c.message)}</div>`).join("")}</div>`
          : ""
      }

      <div class="nl4-ws-fuse-summary">
        <div class="nl4-muted" style="font-size:12px">这次会加上：<b id="nl4-ws-fuse-summary-text">${esc(summaryParts.join("、") || "暂未选择偏好")}</b></div>
        <div class="nl4-row-gap" style="flex-wrap:wrap;margin-top:8px">
          <button type="button" class="nl4-btn nl4-btn-primary" data-act="ws-fuse-run" ${wsFuseInFlight || wsIdentifyInFlight ? "disabled" : ""}>${wsFuseInFlight ? "⏳ 融写中…" : "✨ 让 AI 融写进提示词"}</button>
          <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-goto-step" data-step="4">跳过融写，直接手改槽位 →</button>
        </div>
      </div>
    </div>`;
  };

  const renderWsStep3Html = () => {
    if (wsFuseInFlight) {
      return `<div class="nl4-ws-step-body nl4-ws-center-card">
        <div style="font-size:14px;font-weight:700">⏳ 正在执行 AI 融写…</div>
        <div class="nl4-muted" style="font-size:12px;margin-top:6px">只调用 1 次副 API，不会修改当前聊天或覆盖原有历史。请稍候…</div>
      </div>`;
    }
    if (wsLastFuseResult && !wsLastFuseResult.ok) {
      return `<div class="nl4-ws-step-body nl4-ws-error-card">
        <div style="font-size:13.5px;font-weight:700">${wsLastFuseResult.refused ? "⚠️ 副 API 拒绝了本次改写" : "⚠️ 本次融写未成功"}</div>
        <div style="font-size:12px;margin-top:6px;line-height:1.5">${esc(wsLastFuseResult.error || "请求失败，当前草稿与历史记录未受影响。")}</div>
        <div class="nl4-row-gap" style="flex-wrap:wrap;margin-top:10px">
          <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-primary" data-act="ws-fuse-run">重试融写</button>
          <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-goto-step" data-step="2">返回第 2 步调温和一点</button>
        </div>
      </div>`;
    }
    return `<div class="nl4-ws-step-body nl4-ws-center-card">
      <div class="nl4-muted" style="font-size:12.5px">尚未执行 AI 融写。先在第 2 步选好偏好再点「让 AI 融写进提示词」。</div>
      <div class="nl4-row-gap" style="justify-content:center;margin-top:10px">
        <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-primary" data-act="ws-goto-step" data-step="2">去第 2 步叠偏好</button>
        <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-goto-step" data-step="4">直接去第 4 步检查</button>
      </div>
    </div>`;
  };

  const renderWsSlotLintHtml = (slotId, draft) => {
    const text = resolveSlotText(slotId, draft);
    if (!text) return "";
    const lintRes = lintSlotText(slotId, text, {
      canonMode: draft.knobs?.canonMode,
      canonNames: draft.knobs?.canonNames || []
    });
    if (!lintRes.issues.length) return `<div class="nl4-ws-lint-ok">✓ 检查通过</div>`;
    return `<div class="nl4-ws-lint-list">${lintRes.issues
      .map((it) => `<div class="nl4-ws-lint-item is-${esc(it.severity)}">${it.severity === "error" ? "⛔" : "⚠"} ${esc(it.message)}</div>`)
      .join("")}</div>`;
  };

  const renderWsStep4Html = (draft) => {
    const activeLockedSlots = engine.getActiveWorkshopStatus?.()?.lockedSlots || {};
    const cmp = comparePresetSlots(draft, { mode: wsDiffMode });
    const modifiedIds = [];
    const untouchedIds = [];
    for (const id of PROMPT_SLOT_IDS) {
      if (activeLockedSlots[id] || hasSlotOverride(id, draft) || cmp.perSlot[id]?.changed || wsEditingSlots.has(id)) {
        modifiedIds.push(id);
      } else {
        untouchedIds.push(id);
      }
    }

    const changeNoteBySlot = new Map();
    if (wsLastFuseResult?.ok && Array.isArray(wsLastFuseResult.changes)) {
      for (const ch of wsLastFuseResult.changes) {
        if (ch?.module && ch?.summary) changeNoteBySlot.set(ch.module, ch.summary);
      }
    }

    const renderSlotCard = (slotId, { compact = false } = {}) => {
      const def = PROMPT_SLOTS[slotId];
      const lockInfo = activeLockedSlots[slotId] || null;
      const entry = cmp.perSlot[slotId];
      const isEditing = !lockInfo && wsEditingSlots.has(slotId);
      const curText = lockInfo ? (lockInfo.text || def.default || "") : resolveSlotText(slotId, draft);
      const overridden = !lockInfo && hasSlotOverride(slotId, draft);
      const aiNote = !lockInfo ? (changeNoteBySlot.get(def.label) || changeNoteBySlot.get(slotId) || "") : "";
      const diffLinesHtml = entry?.diff?.changed
        ? `<div class="nl4-diff-lines">${entry.diff.lines
            .map((ln) => {
              const cls = ln.type === "del" ? "nl4-diff-del" : ln.type === "add" ? "nl4-diff-add" : "nl4-diff-same";
              const prefix = ln.type === "del" ? "－ " : ln.type === "add" ? "＋ " : "   ";
              return `<div class="nl4-diff-line ${cls}">${esc(prefix + ln.text)}</div>`;
            })
            .join("")}</div>`
        : `<div class="nl4-muted" style="font-size:11.5px">与${wsDiffMode === "default" ? "出厂默认" : "上一版"}一致。</div>`;

      if (lockInfo) {
        return `<div class="nl4-ws-slot-card is-locked" data-slot-card="${esc(slotId)}">
          <div class="nl4-card-head" style="flex-wrap:wrap;gap:6px">
            <div class="nl4-row-gap" style="flex-wrap:wrap">
              <b style="font-size:12.5px">${esc(def.label)}</b>
              <span class="nl4-badge">🔒 联动包已锁定</span>
              <span class="nl4-muted" style="font-size:11px">${curText.length}/${def.maxChars} 字</span>
            </div>
          </div>
          <div class="nl4-muted" style="font-size:11px;margin:3px 0">${esc(lockInfo.reason || "该槽位涉及联动包硬红线，不可手动修改或被 AI 融写覆盖。")}</div>
          <div class="nl4-ws-locked-preview" aria-readonly="true">${esc(curText || "（锁定为出厂默认留空）")}</div>
        </div>`;
      }

      return `<div class="nl4-ws-slot-card ${overridden ? "is-modified" : ""}" data-slot-card="${esc(slotId)}">
        <div class="nl4-card-head" style="flex-wrap:wrap;gap:6px">
          <div class="nl4-row-gap" style="flex-wrap:wrap">
            <b style="font-size:12.5px">${esc(def.label)}</b>
            <span class="nl4-badge ${overridden ? "nl4-badge-warn" : ""}">${overridden ? "已改动" : "出厂默认"}</span>
            <span class="nl4-muted" style="font-size:11px" id="nl4-ws-cnt-${esc(slotId)}">${curText.length}/${def.maxChars} 字</span>
            ${entry?.changed ? `<span class="nl4-muted" style="font-size:11px">+${entry.addedCount} / -${entry.removedCount}</span>` : ""}
          </div>
          <div class="nl4-row-gap" style="flex-wrap:wrap">
            ${!compact && entry?.changed ? `<button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-revert-slot" data-slot="${esc(slotId)}">↶ 撤回</button>` : ""}
            ${overridden ? `<button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-reset-slot" data-slot="${esc(slotId)}">恢复默认</button>` : ""}
            <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-toggle-edit-slot" data-slot="${esc(slotId)}">${isEditing ? "完成编辑" : "✎ 手改"}</button>
          </div>
        </div>
        <div class="nl4-muted" style="font-size:11px;margin:3px 0">${esc(def.help)}</div>
        ${aiNote ? `<div class="nl4-ws-ai-note">AI 说明：${esc(aiNote)}</div>` : ""}
        ${!compact && !isEditing ? diffLinesHtml : ""}
        ${
          isEditing
            ? `<textarea class="nl4-textarea nl4-ws-slot-ta" data-ws-slot-edit="${esc(slotId)}" rows="4" maxlength="${def.maxChars + 40}" placeholder="留空表示恢复出厂默认">${esc(curText)}</textarea>`
            : ""
        }
        <div id="nl4-ws-lint-${esc(slotId)}">${overridden || isEditing ? renderWsSlotLintHtml(slotId, draft) : ""}</div>
      </div>`;
    };

    const fuseBannerHtml =
      wsLastFuseResult?.ok &&
      (wsLastFuseResult.droppedKeys?.length || wsLastFuseResult.warnings?.length || wsLastFuseResult.lintWarnings?.length)
        ? `<div class="nl4-ws-changes-card" style="margin-bottom:8px">
            <b style="font-size:12px">📋 本次融写检查摘要</b>
            <div class="nl4-muted" style="font-size:11.5px;margin-top:3px">已更新 ${wsLastFuseResult.updatedSlotIds?.length || 0} 个槽位${wsLastFuseResult.droppedKeys?.length ? ` · 已自动丢弃越权字段 ${esc(wsLastFuseResult.droppedKeys.join("、"))}` : ""}。</div>
            ${(wsLastFuseResult.warnings || []).map((w) => `<div style="font-size:11.5px;margin-top:2px;color:var(--nl4-warn,#e5a857)">⚠️ ${esc(w)}</div>`).join("")}
          </div>`
        : "";

    const assembly = engine.getWorkshopPromptAssemblyPreview
      ? engine.getWorkshopPromptAssemblyPreview(draft)
      : { sections: [] };

    const viewAHtml = `
      <div class="nl4-card-head" style="flex-wrap:wrap;gap:6px;margin-bottom:8px">
        <span class="nl4-muted" style="font-size:11.5px">默认只展开改过的槽位（${modifiedIds.length} 项）</span>
        <div class="nl4-seg-group" role="group" aria-label="对比基准">
          <button type="button" class="nl4-seg-btn ${wsDiffMode === "prev" ? "active" : ""}" data-act="ws-diff-mode" data-val="prev">对比上一版</button>
          <button type="button" class="nl4-seg-btn ${wsDiffMode === "default" ? "active" : ""}" data-act="ws-diff-mode" data-val="default">对比出厂默认</button>
        </div>
      </div>
      ${fuseBannerHtml}
      <div class="nl4-ws-sections">
        ${
          modifiedIds.length
            ? modifiedIds.map((id) => renderSlotCard(id)).join("")
            : `<div class="nl4-muted" style="font-size:12px;padding:8px;text-align:center">当前没有任何改动，等同于出厂默认模式。可以回第 2 步叠偏好，或展开下方未改动项手改。</div>`
        }
      </div>
      ${
        untouchedIds.length
          ? `<details class="nl4-ws-untouched" data-details-id="ws-untouched-slots" ${persistedOpenDetails.has("ws-untouched-slots") ? "open" : ""}>
              <summary>未改动的 ${untouchedIds.length} 项（点此展开查看或手改）</summary>
              <div class="nl4-ws-sections" style="margin-top:8px">
                ${untouchedIds.map((id) => renderSlotCard(id, { compact: true })).join("")}
              </div>
            </details>`
          : ""
      }
      <details class="nl4-ws-untouched" data-details-id="ws-tags-box" ${persistedOpenDetails.has("ws-tags-box") ? "open" : ""}>
        <summary>角色私心快捷标签（选填）</summary>
        <div style="margin-top:6px">
          <div class="nl4-muted" style="font-size:11px;margin-bottom:4px">逗号分隔，启用后同步至人物编辑页供一键点选</div>
          <textarea class="nl4-textarea" id="nl4-ws-tags" rows="2" placeholder="如：嘴硬护短、暗中记账、试探底线、吃醋不直说">${esc((draft.darkSideTags || []).join("、"))}</textarea>
        </div>
      </details>`;

    const viewBHtml = `
      <div class="nl4-muted" style="font-size:11.5px;margin-bottom:8px">灰底表示引擎锁死的骨架规则（不可改）；高亮块为可改槽位，<b>点击任意高亮块可直接跳去手改</b>。</div>
      <div class="nl4-ws-full-prompt-wrap">
        ${(assembly.sections || [])
          .map(
            (sec) => `<div class="nl4-ws-full-sec">
              <div class="nl4-ws-full-sec-title">${esc(sec.title)}</div>
              <div class="nl4-ws-full-prompt-box">${(sec.segments || [])
                .map((seg) =>
                  seg.kind === "slot"
                    ? seg.locked
                      ? `<span class="nl4-ws-slot-span is-locked" title="🔒 ${esc(seg.lockReason || "联动包红线锁定")}">${esc(seg.text)}</span>`
                      : `<span class="nl4-ws-slot-span ${seg.overridden ? "is-overridden" : ""}" data-act="ws-jump-slot" data-slot="${esc(seg.slotId)}" title="点击编辑「${esc(seg.label)}」槽位">${esc(seg.text)}</span>`
                    : `<span class="nl4-ws-skel-span" title="🔒 骨架锁定">${esc(seg.text)}</span>`
                )
                .join("")}</div>
            </div>`
          )
          .join("")}
      </div>`;

    return `<div class="nl4-ws-step-body">
      <div class="nl4-card-head" style="flex-wrap:wrap;gap:6px;margin-bottom:8px">
        <div class="nl4-seg-group" role="group" aria-label="检查视图">
          <button type="button" class="nl4-seg-btn ${wsStep4View === "changes" ? "active" : ""}" data-act="ws-step4-view" data-val="changes">📋 改动清单</button>
          <button type="button" class="nl4-seg-btn ${wsStep4View === "full" ? "active" : ""}" data-act="ws-step4-view" data-val="full">🔎 完整提示词视图</button>
        </div>
        <div class="nl4-row-gap" style="flex-wrap:wrap">
          <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-goto-step" data-step="2">← 继续叠偏好</button>
          <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-open-history">🕒 修订历史 (${Array.isArray(draft.history) ? draft.history.length : 0})</button>
        </div>
      </div>
      ${wsStep4View === "full" ? viewBHtml : viewAHtml}
    </div>`;
  };

  const renderWorkshopTab = (settings, chatState) => {
    syncWorkshopPreviewContext(chatState);
    const store = loadWorkshopStore();
    const ws = engine.getActiveWorkshopStatus?.() || { hasActive: false, activeName: "", autoPaused: false, lastFallback: "" };
    const curCharName = String(host.chat.getCharacterCardInfo?.()?.name || "").trim();
    const activePresetId = String(chatState.world?.activePresetId || "");
    const draft = getWsDraftObj();
    const isSynced = isWsDraftSyncedWithActive(chatState);
    const ovCount = countWsOverriddenSlots(draft);
    const cachedCardDraft = curCharName ? getCardAutoDraft(curCharName) : null;
    const hasCustomSysPrompt = Boolean(String(settings?.customSystemPrompt || "").trim());
    const wsFlashCls = Date.now() < wsAppliedFlashUntil ? " is-flash" : "";

    const sortedPresets = [...store.presets].sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
    const versionCardsHtml = sortedPresets.length
      ? `<div class="nl4-ws-version-grid">${sortedPresets
          .map((p) => {
            const isAct = activePresetId === p.id;
            const isStaged = wsStagedPresetId === p.id;
            const isRen = wsRenaming && wsRenaming.kind === "preset" && wsRenaming.id === p.id;
            const capMeta =
              WORKSHOP_GUIDES.intensities.find((c) => c.id === (p.knobs?.intensityId || normalizeL3IntensityCap(p.knobs?.l3Cap))) ||
              WORKSHOP_GUIDES.intensities[1];
            const capLabel = p.knobs?.intensityId === "custom" ? "自定义烈度" : capMeta.label;
            const genreMeta = WORKSHOP_GUIDES.genres.find((g) => g.id === p.knobs?.genre);
            const genreLabel = p.knobs?.genre === "custom" ? (p.knobs?.customGenre || "自定义题材") : (genreMeta?.label || "");
            return `<div class="nl4-ws-ver-card ${isStaged ? "is-staged" : ""} ${isAct ? "is-active" : ""}" ${isRen ? "" : `data-act="ws-stage-preset" data-id="${esc(p.id)}"`}>
              <div class="nl4-card-head" style="gap:4px">
                ${
                  isRen
                    ? `<input class="nl4-input nl4-ws-rename-in" id="nl4-ws-rename-input" value="${esc(wsRenaming.name)}" maxlength="48">`
                    : `<b class="nl4-ws-ver-name">${esc(p.name)}</b>`
                }
                ${isAct ? '<span class="nl4-badge nl4-badge-scene">● 生效</span>' : ""}
              </div>
              <div class="nl4-row-gap" style="flex-wrap:wrap;margin-top:4px;gap:4px">
                ${genreLabel ? `<span class="nl4-badge">${esc(genreLabel)}</span>` : ""}
                <span class="nl4-badge">${esc(capLabel)}</span>
                ${isStaged && (!isAct || wsDraftDirty) ? '<span class="nl4-badge nl4-badge-warn">预览中</span>' : ""}
              </div>
              <div class="nl4-muted" style="font-size:10.5px;margin-top:4px">改 ${countWsOverriddenSlots(p)} 项 · ${esc(fmtTime(p.updatedAt))}</div>
              <div class="nl4-ws-ver-actions">
                ${
                  isRen
                    ? `<button type="button" class="nl4-btn nl4-btn-sm nl4-btn-primary" data-act="ws-rename-save">保存</button>
                       <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-rename-cancel">取消</button>`
                    : `<button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-dup-preset" data-id="${esc(p.id)}">复制</button>
                       <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-copy-share-id" data-id="${esc(p.id)}">分享码</button>
                       <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-export-preset" data-id="${esc(p.id)}">导出</button>
                       <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-rename-start" data-kind="preset" data-id="${esc(p.id)}">改名</button>
                       <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-danger" data-act="ws-del-preset" data-id="${esc(p.id)}">删</button>`
                }
              </div>
            </div>`;
          })
          .join("")}</div>`
      : `<div class="nl4-muted" style="font-size:12px;margin-top:6px">暂无已保存版本。点下方「选底子 → 叠偏好 → AI 融写」调好后保存即可。</div>`;

    const renderPackToggleListHtml = (packId, items = []) => {
      if (!packId || !Array.isArray(items) || !items.length) return "";
      return `<div class="nl4-ws-pack-toggles" aria-label="联动包功能开关">
        ${items
          .map(
            (tg) => `<label class="nl4-ws-pack-toggle-row">
              <input type="checkbox" data-pack-toggle="1" data-pack-id="${esc(packId)}" data-toggle-id="${esc(tg.id)}" data-toggle-label="${esc(tg.label)}" ${tg.enabled ? "checked" : ""}>
              <span><b>${esc(tg.label)}</b>${tg.desc ? `<span class="nl4-muted" style="display:block;font-size:11px">${esc(tg.desc)}</span>` : ""}</span>
            </label>`
          )
          .join("")}
      </div>`;
    };

    const packsHtml = store.packs.length
      ? `<details class="nl4-ws-untouched" style="margin-top:8px" data-details-id="ws-packs-list" ${persistedOpenDetails.has("ws-packs-list") ? "open" : ""}>
          <summary>已安装外挂强化包（${store.packs.length}）</summary>
          <div class="nl4-ws-list" style="margin-top:6px">
            ${store.packs
              .map((pk) => {
                const isRen = wsRenaming && wsRenaming.kind === "pack" && wsRenaming.id === pk.id;
                const toggleItems = pk.enabled ? (engine.getLoadedPackFeatureToggles?.(pk.id) || []) : [];
                return `<div class="nl4-ws-item">
                  <div class="nl4-card-head" style="flex-wrap:wrap;gap:6px">
                    <div class="nl4-row-gap">
                      ${isRen ? `<input class="nl4-input nl4-ws-rename-in" id="nl4-ws-rename-input" value="${esc(wsRenaming.name)}" maxlength="60">` : `<b>${esc(pk.name)}</b>`}
                      <span class="nl4-badge">v${esc(pk.version || "1.0.0")}</span>
                      ${pk.enabled ? '<span class="nl4-badge nl4-badge-scene">已启用</span>' : '<span class="nl4-badge">已禁用</span>'}
                    </div>
                    <div class="nl4-row-gap">
                      ${
                        isRen
                          ? `<button type="button" class="nl4-btn nl4-btn-sm nl4-btn-primary" data-act="ws-rename-save">保存</button>
                             <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-rename-cancel">取消</button>`
                          : `<button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-toggle-pack" data-id="${esc(pk.id)}">${pk.enabled ? "禁用" : "启用"}</button>
                             <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-rename-start" data-kind="pack" data-id="${esc(pk.id)}">改名</button>
                             <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-danger" data-act="ws-del-pack" data-id="${esc(pk.id)}">删</button>`
                      }
                    </div>
                  </div>
                  ${toggleItems.length ? renderPackToggleListHtml(pk.id, toggleItems) : ""}
                </div>`;
              })
              .join("")}
          </div>
        </details>`
      : "";

    const catalogHtml = (() => {
      const catStatus = engine.getOfficialPackCatalogStatus?.(chatState);
      if (!catStatus?.packs?.length) return "";
      return `<div class="nl4-ws-catalog-box">
        <div class="nl4-card-head" style="margin-bottom:5px">
          <b style="font-size:12px">🧩 官方联动适配包（${catStatus.source === "local" ? "本地清单" : "在线清单"}）</b>
          <span class="nl4-muted" style="font-size:10.5px">命中自动提示，点击才启用</span>
        </div>
        <div class="nl4-ws-list">
          ${catStatus.packs
            .map(
              (pk) => `<div class="nl4-ws-catalog-item ${pk.matched ? "is-matched" : ""}">
                <div class="nl4-card-head" style="flex-wrap:wrap;gap:6px">
                  <div class="nl4-row-gap" style="flex-wrap:wrap;gap:4px">
                    <b style="font-size:12px">${esc(pk.name)}</b>
                    <span class="nl4-badge">v${esc(pk.version)}</span>
                    ${pk.matched ? '<span class="nl4-badge nl4-badge-scene">命中当前卡</span>' : ""}
                    ${pk.active ? '<span class="nl4-badge nl4-badge-scene">● 已启用</span>' : pk.dormant ? '<span class="nl4-badge nl4-badge-warn">休眠中</span>' : '<span class="nl4-badge">未启用</span>'}
                  </div>
                  <div class="nl4-row-gap">
                    ${
                      pk.active || pk.dormant
                        ? `<button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-goto-step" data-step="2">去微调</button>`
                        : `<button type="button" class="nl4-btn nl4-btn-sm nl4-btn-primary" data-act="ws-catalog-enable" data-pack-id="${esc(pk.id)}" ${busyText ? "disabled" : ""}>${busyText ? esc(busyText) : "一键启用"}</button>`
                    }
                  </div>
                </div>
                ${pk.description ? `<div class="nl4-muted" style="font-size:11px;margin-top:4px;line-height:1.45">${esc(pk.description)}</div>` : ""}
              </div>`
            )
            .join("")}
        </div>
      </div>`;
    })();

    let stepHtml = "";
    if (wsStep === 1) stepHtml = renderWsStep1Html(curCharName, store, cachedCardDraft);
    else if (wsStep === 2) stepHtml = renderWsStep2Html();
    else if (wsStep === 3) stepHtml = renderWsStep3Html();
    else stepHtml = renderWsStep4Html(draft);

    const stepDefs = [
      [1, "1 选底子"],
      [2, "2 叠偏好"],
      [3, "3 AI 融写"],
      [4, "4 检查手改"]
    ];

    return `
      <div class="nl4-section nl4-ws-root">
        <div class="nl4-box nl4-ws-status-bar${wsFlashCls}">
          <div class="nl4-card-head" style="flex-wrap:wrap;gap:6px">
            <div style="font-size:12.5px">
              当前聊天正在生效：<b>${ws.hasActive ? `● 「${esc(ws.activeName)}」` : "● 默认模式"}</b>${ws.dormant ? `（休眠中：${esc(ws.dormantReason)}）` : ""}
            </div>
            <div class="nl4-row-gap">
              ${
                ws.hasActive
                  ? `<button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-normal-mode">切回默认</button>`
                  : ws.lastPausedName || ws.overriddenOff
                    ? `<button type="button" class="nl4-btn nl4-btn-sm nl4-btn-primary" data-act="ws-restore-mode">恢复「${esc(ws.lastPausedName || ws.name || "专属")}」</button>`
                    : ""
              }
            </div>
          </div>
          ${ws.autoPaused ? `<div class="nl4-ws-custom-warn">⚠️ 当前预设已触发托底保护暂停，已临时退回默认。${ws.lastFallback ? `原因：${esc(ws.lastFallback)}` : ""} <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-resume-paused" style="margin-left:6px">恢复启用</button></div>` : ""}
          ${ws.lastFallback && !ws.autoPaused ? `<div class="nl4-muted" style="font-size:11.5px;color:var(--nl4-warn,#e5a857)">⚠️ ${esc(ws.lastFallback)}</div>` : ""}
          ${hasCustomSysPrompt ? `<div class="nl4-ws-custom-warn">⚠️ 当前已启用高级自定义系统提示词，主推演槽位暂不生效（群像推演和主对话注入仍生效）。</div>` : ""}
          ${draft.migratedFromV2 ? `<div class="nl4-ws-auto-hint">ℹ️ 此预设已从旧版自动迁移到 v3 槽位，可到第 2 步点「AI 融写」重新梳理以更贴合新结构。</div>` : ""}
          ${ws.active && ws.featureToggles?.length ? renderPackToggleListHtml(ws.id, ws.featureToggles) : ""}
        </div>

        <div class="nl4-box">
          <div class="nl4-card-head" style="flex-wrap:wrap;gap:6px">
            <h3 class="nl4-h3">① 我的版本</h3>
            <div class="nl4-row-gap" style="flex-wrap:wrap">
              <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-open-import">📥 导入预设/强化包</button>
              <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-new-preset">＋ 新建</button>
            </div>
          </div>
          <div class="nl4-muted" style="font-size:11px;margin-top:3px">点卡片只载入下方调教台预览，不会改变当前聊天生效设置。</div>
          ${versionCardsHtml}
          ${catalogHtml}
          ${packsHtml}
        </div>

        <div class="nl4-box nl4-ws-workbench">
          <div class="nl4-card-head" style="flex-wrap:wrap;gap:6px;margin-bottom:8px">
            <h3 class="nl4-h3">② 调教台</h3>
            <span class="nl4-muted" style="font-size:11.5px">预览中：<b>${esc(draft.name || DEFAULT_PRESET_NAME)}</b></span>
          </div>
          <div class="nl4-ws-stepper" role="tablist" aria-label="工坊四步流程">
            ${stepDefs
              .map(
                ([num, lbl]) => `<button type="button" class="nl4-ws-step-btn ${wsStep === num ? "active" : ""}" data-act="ws-goto-step" data-step="${num}">${esc(lbl)}</button>`
              )
              .join("")}
          </div>
          ${stepHtml}
        </div>

        <details class="nl4-box nl4-ws-guides-box" data-details-id="ws-want-guides" ${persistedOpenDetails.has("ws-want-guides") ? "open" : ""}>
          <summary class="nl4-h3" style="cursor:pointer">③ 我想要…（离线指南 · 0 Token）</summary>
          <div class="nl4-ws-guides-grid">
            ${WORKSHOP_WANT_GUIDES.map(
              (g) => `<div class="nl4-ws-guide-card">
                <b style="font-size:12px">${esc(g.title)}</b>
                <div class="nl4-muted" style="font-size:11.5px;line-height:1.45;margin:4px 0 6px">${esc(g.summary)}</div>
                <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-guide-go" data-guide="${esc(g.id)}">${esc(g.btnLabel)} →</button>
              </div>`
            ).join("")}
          </div>
        </details>

        <div class="nl4-ws-sticky-bar">
          <div class="nl4-ws-sticky-info">
            <div style="font-size:12px">草稿：<b id="nl4-ws-sticky-name">${esc(draft.name || DEFAULT_PRESET_NAME)}</b></div>
            <div class="nl4-muted" style="font-size:11px" id="nl4-ws-sticky-meta">${wsDraftDirty ? "未保存改动" : isSynced ? "已与当前聊天同步" : "预览中（未生效）"} · 已改 ${ovCount} 个槽位</div>
          </div>
          <div class="nl4-ws-sticky-actions">
            <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-save-only">保存版本</button>
            <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-revert-preview">还原</button>
            <button type="button" id="nl4-ws-confirm-btn" class="nl4-btn nl4-btn-sm nl4-btn-primary${wsFlashCls}" data-act="ws-open-confirm" ${isSynced && !wsFlashCls ? "disabled" : ""}>${wsFlashCls ? "✅ 已启用" : isSynced ? "当前已生效" : "✅ 确定启用"}</button>
          </div>
        </div>
      </div>`;
  };

  const renderCatalogSuggestionBannerHtml = (chatState) => {
    if (activeTab !== "npcs" && activeTab !== "world" && activeTab !== "workshop") return "";
    const sp = engine.getOfficialPackCatalogStatus?.(chatState)?.suggestedPack;
    if (!sp) return "";
    return `<div class="nl4-catalog-banner" role="region" aria-label="官方联动适配包提示">
      <div class="nl4-catalog-banner-info">
        <b>🧩 检测到官方联动适配包「${esc(sp.name)}」</b>
        <span class="nl4-muted" style="margin-left:6px;font-size:11px">本地一键启用，不改动插件本体</span>
      </div>
      <div class="nl4-row-gap">
        <button type="button" class="nl4-btn nl4-btn-sm nl4-btn-primary" data-act="ws-catalog-enable" data-pack-id="${esc(sp.id)}" ${busyText ? "disabled" : ""}>${busyText ? esc(busyText) : "一键启用"}</button>
        <button type="button" class="nl4-btn nl4-btn-sm" data-act="ws-catalog-dismiss" data-pack-id="${esc(sp.id)}">暂不需要</button>
      </div>
    </div>`;
  };

  const render = () => {
    syncOrbStatus();
    mountStEntryPoints();
    if (!isOpen) return;
    pendingDeferredRender = false;
    for (const d of panel.querySelectorAll("details[data-details-id]")) {
      const did = d.dataset?.detailsId;
      if (!did) continue;
      if (d.open) persistedOpenDetails.add(did);
      else persistedOpenDetails.delete(did);
    }
    const prevMainScroll = panel.querySelector(".nl4-main")?.scrollTop ?? 0;
    const prevRosterScroll = panel.querySelector(".nl4-npc-roster")?.scrollTop ?? 0;
    const prevDetailScroll = panel.querySelector(".nl4-npc-detail")?.scrollTop ?? 0;

    const settings = engine.getSettings();
    const chatState = engine.getChatState();
    const budgetSnap = engine.getBudget().snapshot();

    let body = "";
    if (activeTab === "npcs") body = renderNpcsTab(settings, chatState);
    else if (activeTab === "world") body = renderWorldTab(settings, chatState);
    else if (activeTab === "workshop") body = renderWorkshopTab(settings, chatState);
    else if (activeTab === "api") body = renderApiTab(settings);
    else body = renderSettingsTab(settings);

    const mainClass = activeTab === "npcs" ? "nl4-main nl4-main-npcs" : "nl4-main";
    panel.innerHTML =
      renderTopbar(settings, chatState) +
      renderCatalogSuggestionBannerHtml(chatState) +
      `<div class="${mainClass}">${body}</div>` +
      renderFoot(settings, budgetSnap) +
      renderRightBookTabs(chatState) +
      `<div class="nl4-resize" title="拖拽缩放窗口"></div>` +
      renderNoticeHtml() +
      renderUpdateModalHtml() +
      renderCatchUpModalHtml() +
      renderWorkshopSecurityModalHtml() +
      renderWorkshopImportModalHtml() +
      renderWorkshopConfirmModalHtml() +
      renderWorkshopHistoryModalHtml() +
      renderWikiDrawerHtml();

    if (activeTab === "world") {
      engine.mountActivePackWidgets?.(panel.querySelector("#nl4-pack-live-widgets"));
    }

    for (const d of panel.querySelectorAll("details[data-details-id]")) {
      const did = d.dataset?.detailsId;
      if (did && persistedOpenDetails.has(did)) {
        d.open = true;
        d.setAttribute("open", "");
      }
    }

    const nextMain = panel.querySelector(".nl4-main");
    if (nextMain && prevMainScroll > 0) nextMain.scrollTop = prevMainScroll;
    const nextRoster = panel.querySelector(".nl4-npc-roster");
    if (nextRoster && prevRosterScroll > 0) nextRoster.scrollTop = prevRosterScroll;
    const nextDetail = panel.querySelector(".nl4-npc-detail");
    if (nextDetail && prevDetailScroll > 0) nextDetail.scrollTop = prevDetailScroll;
  };

  panel.addEventListener("dblclick", (e) => {
    if (resolveLayout() === "mobile") return;
    if (e.target.closest(".nl4-topbar") && !e.target.closest("button")) {
      centerPanel();
    }
  });

  panel.addEventListener("click", async (e) => {
    const tabBtn = e.target.closest("[data-tab]");
    if (tabBtn) {
      if (isPanelTextInputFocused()) document.activeElement?.blur?.();
      activeTab = tabBtn.dataset.tab;
      editingNpc = null;
      editingEntry = null;
      editingDirId = null;
      peekedSecretNpc = null;
      render();
      return;
    }

    const rosterBtn = e.target.closest("[data-select-npc]");
    if (rosterBtn) {
      if (isPanelTextInputFocused()) document.activeElement?.blur?.();
      selectedNpc = rosterBtn.dataset.selectNpc;
      editingNpc = null;
      editingEntry = null;
      editingDirId = null;
      peekedSecretNpc = null;
      render();
      return;
    }

    const segDel = e.target.closest("[data-seg-del]");
    if (segDel) {
      if (isPanelTextInputFocused()) document.activeElement?.blur?.();
      const idx = Number(segDel.dataset.segDel);
      engine.updateSettings((s) => {
        s.customSegments.splice(idx, 1);
        return s;
      });
      return;
    }

    const tickEl = e.target.closest("[data-tick-target]");
    if (tickEl) {
      if (isPanelTextInputFocused()) document.activeElement?.blur?.();
      const targetKind = tickEl.dataset.tickTarget;
      const wrap = tickEl.closest(".nl4-slider-wrap");
      if (targetKind === "interval") {
        const iv = Math.max(1, Math.min(5, Math.round(Number(tickEl.dataset.tickVal) || 1)));
        const slider = wrap?.querySelector("input[data-interval-slider]");
        if (slider) {
          slider.value = String(iv);
          syncRangeTrackVisual(slider, iv, 1, 5, INTERVAL_SLIDER_GRADS, INTERVAL_KNOB_COLORS);
        }
        const descEl = wrap?.querySelector("#nl4-interval-desc");
        if (descEl) descEl.textContent = INTERVAL_LABELS[iv - 1] || INTERVAL_LABELS[0];
        wrap?.querySelectorAll(".nl4-range-ticks span").forEach((sp, i) => sp.classList.toggle("active", i + 1 === iv));
        updateSettingsSilently((s) => {
          s.autoUpdateInterval = iv;
          return s;
        });
        refreshPresetCardHighlight();
        scheduleDeferredPersist(false);
      } else if (targetKind === "freq") {
        const idx = Math.max(0, Math.min(3, Math.round(Number(tickEl.dataset.tickVal) || 0)));
        const slider = wrap?.querySelector("input[data-lw-freq-slider]");
        if (slider) {
          slider.value = String(idx);
          syncRangeTrackVisual(slider, idx, 0, 3, FREQ_SLIDER_GRADS, FREQ_KNOB_COLORS);
        }
        const cur = ENCOUNTER_FREQ_LEVELS[idx] || ENCOUNTER_FREQ_LEVELS[2];
        const descEl = wrap?.querySelector("#nl4-freq-desc");
        if (descEl) descEl.textContent = `${cur.label}：${cur.desc}`;
        wrap?.querySelectorAll(".nl4-range-ticks span").forEach((sp, i) => sp.classList.toggle("active", i === idx));
        updateSettingsSilently((s) => {
          s.livingWorld.encounterFrequency = cur.key;
          return s;
        });
        refreshPresetCardHighlight();
        scheduleDeferredPersist(false);
      }
      return;
    }

    const actBtn = e.target.closest("[data-act]");
    if (!actBtn) return;
    const act = actBtn.dataset.act;
    if (act !== "dismiss-notice" && isPanelTextInputFocused()) {
      document.activeElement?.blur?.();
    }

    if (act === "close") return close();
    if (act === "dismiss-notice") {
      if (noticeTimer) {
        clearTimeout(noticeTimer);
        noticeTimer = null;
      }
      panelNotice = null;
      panel.querySelector("#nl4-panel-notice")?.remove();
      return;
    }
    if (act === "center-win") return centerPanel();
    if (act === "peek-secret") {
      peekedSecretNpc = actBtn.dataset.npc || null;
      render();
      return;
    }
    if (act === "hide-secret") {
      peekedSecretNpc = null;
      render();
      return;
    }
    if (act === "toggle-theme") {
      theme = theme === "dark" ? "light" : "dark";
      root.dataset.theme = theme;
      writeJsonLS(THEME_KEY, theme);
      render();
      return;
    }

    if (act === "stop-update") {
      const stopped = engine.abortCurrentUpdate?.();
      busyText = "";
      if (stopped) {
        notify("info", "已终止本次更新（下轮更新会自动连同本楼一起补齐）");
      }
      render();
      return;
    }

    if (act === "run-catchup-cold") {
      flushApiInputs();
      busyText = "分析存档中…";
      render();
      try {
        const res = await engine.runColdStartCatchUp({
          onProgress: (p) => {
            busyText = p?.label || "分析存档中…";
            const sub = panel.querySelector(".nl4-subtitle");
            if (sub) {
              sub.textContent = `v${VERSION} · ⏳ ${busyText}`;
            }
          }
        });
        if (res?.aborted) {
          // Stopped notice already shown
        } else if (res?.ok) {
          catchUpModal = {
            proposal: res,
            selectedAppeared: new Set((res.characters || []).map((c) => c.name)),
            selectedDormant: new Set(),
            committing: false
          };
        } else {
          notify("warn", res?.error || res?.reason || "初始化分析失败");
        }
      } finally {
        busyText = "";
        render();
      }
      return;
    }

    if (act === "run-catchup-inc") {
      flushApiInputs();
      busyText = "增量追平中…";
      render();
      try {
        const res = await engine.runIncrementalCatchUp({
          onProgress: (p) => {
            busyText = p?.label || "增量追平中…";
            const sub = panel.querySelector(".nl4-subtitle");
            if (sub) {
              sub.textContent = `v${VERSION} · ⏳ ${busyText}`;
            }
          }
        });
        if (res?.aborted) {
          // Stopped notice already shown
        } else if (res?.ok) {
          notify(
            "success",
            `已追平 ${res.behindCount} 楼：更新 ${res.updatedCount} 人状态，新出场 ${res.addedCount} 人`,
            { action: { label: "撤回本次追平", act: "undo-catchup" } }
          );
        } else {
          notify("warn", res?.error || res?.reason || "增量追平未完成");
        }
      } finally {
        busyText = "";
        render();
      }
      return;
    }

    if (act === "undo-catchup") {
      const res = await engine.undoLastCatchUp();
      if (res?.ok) {
        notify("info", res.mode === "cold_start" ? "已撤回本次初始化并恢复原状态" : "已撤回本次增量追平并恢复原快照");
      } else {
        notify("warn", res?.reason || "暂无可撤回的追平记录");
      }
      render();
      return;
    }

    if (act === "catchup-select-all" && catchUpModal?.proposal) {
      catchUpModal.selectedAppeared = new Set((catchUpModal.proposal.characters || []).map((c) => c.name));
      render();
      return;
    }

    if (act === "catchup-select-none" && catchUpModal) {
      catchUpModal.selectedAppeared = new Set();
      render();
      return;
    }

    if (act === "catchup-cancel") {
      if (catchUpModal?.committing) return;
      catchUpModal = null;
      render();
      return;
    }

    if (act === "catchup-confirm" && catchUpModal?.proposal && !catchUpModal.committing) {
      catchUpModal.committing = true;
      render();
      try {
        const res = await engine.commitColdStartCatchUp(catchUpModal.proposal, {
          appearedNames: Array.from(catchUpModal.selectedAppeared || []),
          dormantIds: Array.from(catchUpModal.selectedDormant || [])
        });
        catchUpModal = null;
        if (res?.ok) {
          activeTab = "npcs";
          selectedNpc = null;
          notify(
            "success",
            `已完成初始化：已入库 ${res.addedAppeared} 位登场角色${res.addedDormant ? `、${res.addedDormant} 位潜伏角色` : ""}`,
            { action: { label: "撤回本次初始化", act: "undo-catchup" } }
          );
        } else {
          notify("warn", res?.error || "写入失败");
        }
      } finally {
        render();
      }
      return;
    }

    if (act === "pick-dir-horizon") {
      const h = actBtn.dataset.horizon;
      if (DIRECTION_HORIZONS[h]) {
        dirSelectedHorizon = h;
        for (const el of panel.querySelectorAll(".nl4-dir-hbtn:not(.nl4-dir-edit-hbtn)")) {
          el.classList.toggle("active", el.dataset.horizon === h);
        }
      }
      return;
    }

    if (act === "add-direction") {
      const inp = panel.querySelector("#nl4-dir-input");
      const rawTxt = inp?.value?.trim() || "";
      if (!rawTxt) return notify("warn", "请先写一句大方向内容");
      const res = await engine.addDirection(rawTxt, dirSelectedHorizon);
      if (res?.ok) {
        if (inp) inp.value = "";
        const hDef = DIRECTION_HORIZONS[res.direction?.horizon] || DIRECTION_HORIZONS.mid;
        notify("success", `已挂入「${hDef.label}」大方向（${hDef.rangeLabel}随机发酵）`);
        render();
      } else {
        notify("warn", res?.reason || "添加失败");
      }
      return;
    }

    if (act === "switch-dir-horizon") {
      const h = actBtn.dataset.horizon;
      const res = await engine.updateDirection(actBtn.dataset.id, { horizon: h });
      if (res?.ok) {
        const hDef = DIRECTION_HORIZONS[h] || DIRECTION_HORIZONS.mid;
        notify("success", `已切换为「${hDef.label}（${hDef.rangeLabel}）」`);
        render();
      } else {
        notify("warn", res?.reason || "切换失败");
      }
      return;
    }

    if (act === "edit-direction") {
      const targetId = actBtn.dataset.id || "";
      const curDir = (engine.getChatState()?.world?.directions || []).find((d) => d && d.id === targetId);
      if (!curDir) return;
      editingDirId = targetId;
      editingDirHorizon = DIRECTION_HORIZONS[curDir.horizon] ? curDir.horizon : "mid";
      render();
      return;
    }

    if (act === "pick-edit-dir-horizon") {
      const h = actBtn.dataset.horizon;
      if (DIRECTION_HORIZONS[h]) {
        editingDirHorizon = h;
        for (const el of panel.querySelectorAll(".nl4-dir-edit-hbtn")) {
          el.classList.toggle("active", el.dataset.horizon === h);
        }
      }
      return;
    }

    if (act === "save-direction") {
      const inp = panel.querySelector("#nl4-dir-edit-input");
      const rawTxt = inp?.value?.trim() || "";
      const res = await engine.updateDirection(actBtn.dataset.id, {
        text: rawTxt,
        horizon: editingDirHorizon
      });
      if (res?.ok) {
        editingDirId = null;
        notify("success", "已保存大方向修改");
        render();
      } else {
        notify("warn", res?.reason || "保存失败");
      }
      return;
    }

    if (act === "cancel-edit-direction") {
      editingDirId = null;
      render();
      return;
    }

    if (act === "nudge-direction") {
      await engine.nudgeDirection(actBtn.dataset.id);
      notify("info", "已加了一点火候");
      render();
      return;
    }

    if (act === "toggle-direction") {
      await engine.toggleDirectionPause(actBtn.dataset.id);
      render();
      return;
    }

    if (act === "complete-direction") {
      await engine.completeDirection(actBtn.dataset.id);
      if (editingDirId === actBtn.dataset.id) editingDirId = null;
      notify("success", "已将该大方向标记为达成");
      render();
      return;
    }

    if (act === "del-direction") {
      await engine.deleteDirection(actBtn.dataset.id);
      if (editingDirId === actBtn.dataset.id) editingDirId = null;
      notify("info", "已删除该条大方向");
      render();
      return;
    }

    if (act === "run-now" || act === "run-core") {
      const coreOnly = act === "run-core";
      flushApiInputs();
      busyText = coreOnly ? "核心更新…" : "更新中…";
      render();
      try {
        const res = await engine.runUpdateTurn({ force: true, bypassBudget: true, coreOnly });
        if (res.aborted) {
          // Notice already shown by stop-update
        } else if (res.ok) {
          const prefix = coreOnly ? "⭐ 核心更新完成" : "更新完成";
          if (res.truncated) {
            notify("warn", `${prefix}（变动 ${res.changedNpcs.length} 人），但输出被 maxTokens 截断，请在「接口」调大最大输出 Token`);
          } else {
            notify("success", `${prefix}（变动 ${res.changedNpcs.length} 人，约 ${res.tokens} Token）`);
          }
        } else notify("warn", res.error || res.reason || "本次未更新");
      } finally {
        busyText = "";
        render();
      }
      return;
    }

    if (act === "add-npc") {
      const name = panel.querySelector("#nl4-add-name")?.value?.trim();
      if (!name) return notify("warn", "请填写角色名");
      await engine.addNpc(name, {
        aliases: normalizeAliases(panel.querySelector("#nl4-add-aliases")?.value || "", name),
        身份锚点: panel.querySelector("#nl4-add-anchor")?.value || "",
        位置: panel.querySelector("#nl4-add-loc")?.value || "",
        当前在做: panel.querySelector("#nl4-add-doing")?.value || ""
      });
      selectedNpc = name;
      notify("success", `已添加角色「${name}」`);
      render();
      return;
    }

    if (act === "edit-npc") {
      editingEntry = null;
      editingNpc = actBtn.dataset.npc;
      render();
      focusFirstField(".nl4-card-editing");
      return;
    }

    if (act === "jump-sec") {
      const targetId = actBtn.dataset.jump || "";
      if (targetId) panel.querySelector(`#${targetId}`)?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      return;
    }
    if (act === "cancel-edit") {
      editingNpc = null;
      render();
      return;
    }
    if (act === "add-promise-row") {
      const listEl = panel.querySelector("#nl4-promise-list");
      if (listEl) {
        listEl.insertAdjacentHTML("afterbegin", renderPromiseRowHtml({ 状态: "进行中" }));
        listEl.querySelector('.nl4-promise-row [data-p-field="内容"]')?.focus?.();
      }
      return;
    }
    if (act === "remove-promise-row") {
      actBtn.closest(".nl4-promise-row")?.remove();
      return;
    }
    if (act === "save-npc") {
      const oldName = actBtn.dataset.npc;
      const box = panel.querySelector(".nl4-card-editing");
      if (!box) return;
      const prevCard = engine.getChatState().npcs?.[oldName];
      const prevTier = resolveNpcTier(prevCard);
      const fields = {};
      let newName = oldName;
      for (const el of box.querySelectorAll("[data-edit]")) {
        const k = el.dataset.edit;
        if (k === "newName") newName = el.value.trim() || oldName;
        else if (el.type === "checkbox") fields[k] = Boolean(el.checked);
        else fields[k] = el.value;
      }
      const promiseList = [];
      let maxExistingPId = 0;
      for (const row of box.querySelectorAll(".nl4-promise-row")) {
        const rawPid = Number(String(row.dataset.promiseId || "").trim());
        if (Number.isSafeInteger(rawPid) && rawPid > maxExistingPId) maxExistingPId = rawPid;
      }
      let nextPId = maxExistingPId + 1;
      for (const row of box.querySelectorAll(".nl4-promise-row")) {
        const content = row.querySelector('[data-p-field="内容"]')?.value?.trim() || "";
        if (!content) continue;
        let pid = String(row.dataset.promiseId || "").trim();
        if (!pid) {
          pid = String(nextPId);
          nextPId++;
        }
        promiseList.push({
          编号: pid,
          状态: row.querySelector('[data-p-field="状态"]')?.value || "进行中",
          时间: row.querySelector('[data-p-field="时间"]')?.value?.trim() || "",
          内容: content,
          结果: row.querySelector('[data-p-field="结果"]')?.value?.trim() || ""
        });
      }
      fields["未完成事项"] = promiseList;
      if (fields.aliases !== undefined) {
        fields.aliases = normalizeAliases(fields.aliases, newName);
      }
      if (fields["圈子"] !== undefined) {
        fields["圈子"] = normalizeNpcCircles(fields["圈子"]);
      }
      if (fields["主观小记"] !== undefined) {
        const st = engine.getChatState();
        fields["主观小记"] = normalizeSubjectiveNotes(fields["主观小记"], {
          storyTime: st.storyTime || "",
          floor: st.lastProcessedFloor || 0
        });
      }
      const nextFacetRaw = fields.privateFacet;
      delete fields.privateFacet;
      if (fields.tier && fields.tier !== prevTier) {
        fields.tierLocked = true;
      }
      const prevBondWasRomantic = isRomanticBondLabel(prevCard?.["关系性质"] || resolveNpcBondKind(prevCard));
      const nextBondIsNonRomantic =
        fields["关系性质"] !== undefined &&
        Boolean(String(fields["关系性质"] || "").trim()) &&
        !isRomanticBondLabel(fields["关系性质"]);
      const savedState = await engine.updateNpc(oldName, fields);
      const romanceReset = Boolean(
        savedState?._lastRomanceReset ||
          (prevBondWasRomantic && nextBondIsNonRomantic) ||
          (fields.nonRomanticLock && !prevCard?.nonRomanticLock)
      );
      if (nextFacetRaw !== undefined) {
        const cleanFacet = String(nextFacetRaw || "").trim().slice(0, 60);
        const prevPm = normalizePrivateMask(prevCard?.privateMask);
        if (cleanFacet !== prevPm.facet || (Boolean(cleanFacet) !== prevPm.locked && cleanFacet)) {
          await engine.updateNpcPrivateMask(oldName, { facet: cleanFacet, locked: Boolean(cleanFacet) });
        } else if (!cleanFacet && prevPm.locked) {
          await engine.updateNpcPrivateMask(oldName, { facet: "", locked: false });
        }
      }
      if (newName !== oldName) await engine.renameNpc(oldName, newName);
      selectedNpc = newName;
      editingNpc = null;
      notify(
        "success",
        romanceReset
          ? `已保存「${newName}」（已同步归零浪漫值以防下轮反弹）`
          : `已保存「${newName}」`
      );
      render();
      return;
    }

    if (act === "toggle-npc") return await engine.toggleNpcTracked(actBtn.dataset.npc);
    if (act === "toggle-flavor") {
      const fKey = String(actBtn.dataset.flavor || "").trim();
      if (!fKey) return;
      const curList = Array.isArray(engine.getSettings().livingWorld?.worldFlavors)
        ? [...engine.getSettings().livingWorld.worldFlavors]
        : [];
      if (curList.includes(fKey)) {
        engine.updateSettings((s) => {
          s.livingWorld.worldFlavors = (s.livingWorld.worldFlavors || []).filter((k) => k !== fKey);
          return s;
        });
      } else if (curList.length >= 2) {
        notify("warn", "最多同时选择 2 种世界风味，请先取消 1 个");
        return;
      } else {
        engine.updateSettings((s) => {
          s.livingWorld.worldFlavors = [...(s.livingWorld.worldFlavors || []), fKey].slice(0, 2);
          return s;
        });
      }
      await engine.persistState(null, false).catch(() => {});
      return;
    }
    if (act === "set-stance") {
      const targetNpc = actBtn.dataset.npc || "";
      const nextStance = actBtn.dataset.stance || "";
      await engine.setNpcStance(targetNpc, nextStance);
      notify("info", `已将「${targetNpc}」对主角立场设为：${nextStance}`);
      return;
    }
    if (act === "set-tier") {
      const targetNpc = actBtn.dataset.npc || "";
      const nextTier = actBtn.dataset.tier || "";
      const label = nextTier === "core" ? "⭐ 核心" : nextTier === "minor" ? "▫️ 边缘" : "🔹 常驻";
      await engine.setNpcTier(targetNpc, nextTier);
      notify("info", `已将「${targetNpc}」重要度设为：${label}`);
      return;
    }
    if (act === "set-entity-kind") {
      const targetNpc = actBtn.dataset.npc || "";
      const nextKind = actBtn.dataset.kind === "animal" ? "animal" : "normal";
      await engine.updateNpc(targetNpc, { entityKind: nextKind });
      notify(
        "success",
        nextKind === "animal"
          ? `已将「${targetNpc}」设为🐾 动物伙伴（已清理旧传闻并启用屏蔽罩）`
          : `已将「${targetNpc}」切回🧑 正常人物`
      );
      return;
    }
    if (act === "fill-habit-trigger") {
      const val = String(actBtn.dataset.val || "").trim();
      const box = actBtn.closest?.(".nl4-habit-box") || panel;
      const trigEl = box?.querySelector?.('[data-habit-input="trigger"]');
      if (trigEl) {
        trigEl.value = val;
        trigEl.focus?.();
      }
      return;
    }
    if (act === "add-habit") {
      const targetNpc = actBtn.dataset.npc || "";
      const box = actBtn.closest?.(".nl4-habit-box") || panel;
      const labelEl = box?.querySelector?.('[data-habit-input="label"]');
      const trigEl = box?.querySelector?.('[data-habit-input="trigger"]');
      const label = String(labelEl?.value || "").trim();
      const trigger = String(trigEl?.value || "").trim();
      if (!label) {
        notify("warn", "请先输入习惯/特质描述");
        return;
      }
      const created = await engine.addNpcHabit(targetNpc, { label, trigger });
      if (created) notify("success", `已为「${targetNpc}」锁定成型特质：${created.label}`);
      return;
    }
    if (act === "lock-habit") {
      const targetNpc = actBtn.dataset.npc || "";
      const habitId = actBtn.dataset.id || "";
      const ok = await engine.lockNpcHabit(targetNpc, habitId);
      if (ok) notify("success", `已锁定成型并同步至快照`);
      return;
    }
    if (act === "del-habit") {
      const targetNpc = actBtn.dataset.npc || "";
      const habitId = actBtn.dataset.id || "";
      const ok = await engine.deleteNpcHabit(targetNpc, habitId);
      if (ok) notify("info", `已删除习惯特质（已同步快照防复活）`);
      return;
    }
    if (act === "clear-mask") {
      const targetNpc = actBtn.dataset.npc || "";
      const kind = actBtn.dataset.kind || "";
      const ok = await engine.clearNpcMaskState(targetNpc, kind);
      if (ok) notify("info", `已清除「${targetNpc}」的调制状态`);
      return;
    }
    if (act === "set-mask-gate") {
      const targetNpc = actBtn.dataset.npc || "";
      const gate = actBtn.dataset.gate || "private";
      await engine.updateNpcPrivateMask(targetNpc, { inhibitionGate: gate, prevGateBeforeDrop: "" });
      const label = gate === "open" ? "无刹车" : gate === "blindspot" ? "人前盲区" : "仅独处";
      notify("info", `已将「${targetNpc}」社交刹车设为：${label}`);
      return;
    }
    if (act === "reset-mask-calm") {
      const targetNpc = actBtn.dataset.npc || "";
      await engine.clearNpcMaskState(targetNpc, "arousal");
      notify("info", `已将「${targetNpc}」重置为平静状态`);
      return;
    }
    if (act === "set-lw-seg") {
      const lwKey = actBtn.dataset.lwKey || "";
      const val = actBtn.dataset.val || "";
      if (lwKey && val) {
        engine.updateSettings((s) => {
          s.livingWorld[lwKey] = val;
          return s;
        });
        await engine.persistState(null, false).catch(() => {});
      }
      return;
    }
    if (act === "revive-npc") {
      await engine.reviveNpc(actBtn.dataset.npc);
      notify("success", `已复活「${actBtn.dataset.npc}」`);
      return;
    }
    if (act === "del-npc") {
      const target = actBtn.dataset.npc;
      await engine.deleteNpc(target);
      if (selectedNpc === target) selectedNpc = null;
      notify("info", `已删除「${target}」`);
      render();
      return;
    }

    if (act === "edit-entry") {
      editingNpc = null;
      if (actBtn.dataset.kind === "trend" && actBtn.dataset.id) {
        engine.clearTrendUnreadDot?.(actBtn.dataset.id).catch(() => {});
      }
      editingEntry = { kind: actBtn.dataset.kind || "", id: actBtn.dataset.id || "" };
      render();
      focusFirstField(".nl4-inline-edit");
      return;
    }
    if (act === "cancel-entry-edit") {
      editingEntry = null;
      render();
      return;
    }
    if (act === "save-entry") {
      const kind = actBtn.dataset.kind || "";
      const id = actBtn.dataset.id || "";
      const editor = actBtn.closest(".nl4-inline-edit");
      if (!editor) return;
      const vals = {};
      for (const el of editor.querySelectorAll("[data-entry-field]")) {
        const fk = el.dataset.entryField;
        vals[fk] = el.type === "checkbox" ? el.checked : el.value;
      }
      const chatState = engine.getChatState();
      const saver = ENTRY_SAVERS[kind];
      if (!saver) return;
      const res = saver({ chatState, w: chatState.world, id, vals });
      if (!res) return;
      if (res.warn) return notify("warn", res.warn);
      editingEntry = null;
      if (!res.skipPersist) {
        if (kind !== "meta" && engine.mutateWorldAndSync) {
          await engine.mutateWorldAndSync(
            (cs) => {
              if (cs !== chatState && cs?.world) saver({ chatState: cs, w: cs.world, id, vals });
            },
            { syncWb: Boolean(res.syncWb) }
          );
        } else {
          await engine.persistState(null, Boolean(res.syncWb));
        }
      }
      notify("success", res.msg);
      render();
      return;
    }

    const deleter = WORLD_DELETERS[act];
    if (deleter) {
      const [entryKind, removeFn] = deleter;
      const id = actBtn.dataset.id;
      const extraIds = String(actBtn.dataset.extraIds || "").split(",").filter(Boolean);
      let extraSig = "";
      if (entryKind === "echo") {
        const targetEcho = (engine.getChatState().world?.echoes || []).find((x) => x && x.id === id);
        extraSig = String(targetEcho?.originCause || "").trim();
      }
      if (isEditingEntry(entryKind, id)) editingEntry = null;
      if (engine.mutateWorldAndSync) {
        await engine.mutateWorldAndSync((cs) => {
          if (cs?.world) removeFn(cs.world, id, extraIds, extraSig);
        }, { syncWb: false });
      } else {
        removeFn(engine.getChatState().world, id, extraIds, extraSig);
        await engine.persistState(null, false);
      }
      return;
    }

    if (act === "add-echo") {
      const originCause = panel.querySelector("#nl4-ec-cause")?.value?.trim();
      if (!originCause) return notify("warn", "请填写当年原事");
      const kind = panel.querySelector("#nl4-ec-kind")?.value === "npc" ? "npc" : "world";
      const owner = panel.querySelector("#nl4-ec-owner")?.value?.trim() || "";
      if (kind === "npc" && !owner) return notify("warn", "角色心底旧印请填写归属角色名");
      const chatState = engine.getChatState();
      const newEcho = normalizeEcho(
        {
          kind,
          owner,
          originCause,
          currentForm: panel.querySelector("#nl4-ec-form")?.value?.trim() || originCause,
          triggers: panel.querySelector("#nl4-ec-triggers")?.value?.trim() || "",
          location: panel.querySelector("#nl4-ec-loc")?.value?.trim() || "",
          stage: "dormant",
          revealed: false
        },
        { storyTime: chatState.storyTime || "", floor: Math.max(0, chatState.lastProcessedFloor || 0) }
      );
      await engine.mutateWorldAndSync((cs) => {
        if (!Array.isArray(cs.world.echoes)) cs.world.echoes = [];
        cs.world.echoes.unshift(structuredClone(newEcho));
      }, { syncWb: false });
      notify("success", "已埋下延时因果 / 心底旧印");
      return;
    }
    if (act === "resolve-echo") {
      const echoId = actBtn.dataset.id;
      await engine.mutateWorldAndSync((cs) => {
        const e = (cs.world.echoes || []).find((x) => x && x.id === echoId);
        if (e) {
          e.stage = "resolved";
          e.revealed = true;
        }
      }, { syncWb: false });
      return;
    }

    if (act === "add-trend") {
      const content = panel.querySelector("#nl4-tr-content")?.value?.trim();
      if (!content) return notify("warn", "请填写活世界事件内容");
      const trendId = `tr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
      const trendInput = {
        id: trendId,
        title: panel.querySelector("#nl4-tr-title")?.value?.trim() || "",
        location: panel.querySelector("#nl4-tr-loc")?.value?.trim() || "全域",
        stage: panel.querySelector("#nl4-tr-stage")?.value || "发酵",
        visibility: panel.querySelector("#nl4-tr-vis")?.value || "公开",
        origin: "manual",
        content
      };
      await engine.mutateWorldAndSync((cs) => {
        upsertWorldTrend(cs, trendInput);
      }, { syncWb: false });
      notify("success", "已添加活世界事件");
      return;
    }
    if (act === "rebuild-wb-index") {
      busyText = "索引中…";
      render();
      try {
        const res = await engine.rebuildWorldbookIndexNow();
        if (res?.ok && !res.skipped) notify("success", `世界书探索索引已更新：共 ${res.total} 个实体`);
        else if (res?.skipped) notify("info", res.reason === "hash_unchanged" ? "世界书候选无变化，无需重跑" : res.reason === "already_indexing" ? "正在后台建索中，请稍候" : (res.reason || "暂无可索引的世界书条目"));
        else notify("warn", res?.reason || res?.error || "重建索引失败");
      } finally {
        busyText = "";
        render();
      }
      return;
    }
    if (act === "toggle-wiki") {
      wsHelpOpen = !wsHelpOpen;
      render();
      return;
    }
    if (act === "close-wiki") {
      wsHelpOpen = false;
      render();
      return;
    }
    if (act === "wiki-jump") {
      const targetTab = actBtn.dataset.jumpTab || "workshop";
      wsHelpOpen = false;
      activeTab = targetTab;
      editingNpc = null;
      editingEntry = null;
      editingDirId = null;
      peekedSecretNpc = null;
      render();
      return;
    }
    if (act === "ws-jump-workshop") {
      activeTab = "workshop";
      render();
      return;
    }
    if (act === "ws-topbar-clear") {
      await engine.switchToNormalMode();
      notify("info", "已切回默认模式", { action: { label: "撤销", act: "ws-restore-mode" } });
      render();
      return;
    }
    if (act === "ws-normal-mode") {
      await engine.switchToNormalMode();
      notify("info", "已切回默认模式（当前聊天生效）", { action: { label: "撤销", act: "ws-restore-mode" } });
      return;
    }
    if (act === "ws-restore-mode") {
      await engine.restoreWorkshopMode();
      notify("success", "已恢复工坊模式");
      return;
    }
    if (act === "ws-resume-paused") {
      await engine.resumeAutoPausedPreset();
      notify("success", "已恢复预设启用（托底计数已重置）");
      return;
    }
    if (act === "ws-goto-step") {
      const nextStep = Number(actBtn.dataset.step);
      if (nextStep >= 1 && nextStep <= 4) {
        wsStep = nextStep;
        render();
      }
      return;
    }
    if (act === "ws-base-default") {
      wsStagedPresetId = "";
      wsDraft = normalizeWorkshopPreset({
        id: "",
        name: getWsDraftObj().name || "新风格预设",
        knobs: { l3Cap: "normal", canonMode: "off" },
        slots: {}
      });
      wsSelection = makeDefaultWsSelection(wsDraft, { preserveCustomCache: true });
      wsDraftOrigin = "blank";
      wsDraftDirty = true;
      wsStep = 2;
      render();
      return;
    }
    if (act === "ws-base-saved") {
      wsStep = 2;
      render();
      return;
    }
    if (act === "ws-detect-card") {
      await runManualCardIdentify();
      return;
    }
    if (act === "ws-load-card-cache") {
      const curCharName = String(host.chat.getCharacterCardInfo?.()?.name || "").trim();
      const cached = curCharName ? getCardAutoDraft(curCharName) : null;
      if (cached?.profile) {
        wsCardProfile = { ...cached.profile, canonNames: normalizeCanonNames(cached.profile.canonNames || []) };
        wsCardProfileMeta = { generatedAt: cached.generatedAt || 0, fromCache: true };
        wsStep = 1;
        render();
        notify("info", "已载入上次识别的卡面档案（尚未生效），核对后点下一步");
      } else if (cached?.preset) {
        wsStagedPresetId = "";
        wsDraft = cloneWsPreset({ ...cached.preset, id: "" });
        wsSelection = makeDefaultWsSelection(wsDraft, { preserveCustomCache: true });
        wsDraftOrigin = "card_cache";
        wsDraftDirty = true;
        wsStep = 4;
        render();
        notify("info", `已载入上次识别草稿「${cached.preset.name}」（尚未生效）`);
      }
      return;
    }
    if (act === "ws-profile-del-canon") {
      const val = String(actBtn.dataset.val || "").trim();
      if (wsCardProfile && val) {
        wsCardProfile.canonNames = (wsCardProfile.canonNames || []).filter((n) => n !== val);
        render();
      }
      return;
    }
    if (act === "ws-profile-add-canon") {
      const inp = panel.querySelector("#nl4-ws-prof-canon-add");
      const val = String(inp?.value || "").trim();
      if (wsCardProfile && val) {
        wsCardProfile.canonNames = normalizeCanonNames([...(wsCardProfile.canonNames || []), val]);
        render();
      }
      return;
    }
    if (act === "ws-apply-profile-next") {
      if (wsCardProfile) {
        const draftNow = getWsDraftObj();
        draftNow.cardProfile = { ...wsCardProfile, canonNames: normalizeCanonNames(wsCardProfile.canonNames || []) };
        const validGenre = WORKSHOP_GUIDES.genres.some((g) => g.id === wsCardProfile.genre) ? wsCardProfile.genre : "";
        wsSelection = {
          ...wsSelection,
          genre: validGenre || (wsCardProfile.isFanwork ? "fanwork" : wsSelection.genre),
          l3Cap: wsCardProfile.suggestedL3Cap ? normalizeL3IntensityCap(wsCardProfile.suggestedL3Cap) : wsSelection.l3Cap,
          canonMode: wsCardProfile.canonMode === "parallel" ? "parallel" : "off",
          canonWork: wsCardProfile.work || "",
          canonNames: normalizeCanonNames(wsCardProfile.canonNames || [])
        };
        if (wsCardProfile.intimacyTone === "clean") wsSelection.intimacyLevel = "clean";
        else if (wsCardProfile.intimacyTone === "adult") wsSelection.intimacyLevel = "adult";
        else if (wsCardProfile.intimacyTone === "suggestive") wsSelection.intimacyLevel = "suggestive";
        wsDraft = draftNow;
        wsDraftDirty = true;
      }
      wsStep = 2;
      render();
      return;
    }
    if (act === "ws-sel-genre") {
      const val = String(actBtn.dataset.val || "").trim();
      wsSelection.genre = wsSelection.genre === val ? "" : val;
      if (wsSelection.genre === "fanwork") wsSelection.canonMode = "parallel";
      if (wsSelection.genre === "custom" && !wsSelection.customGenre && wsCustomCache.customGenre) {
        wsSelection.customGenre = wsCustomCache.customGenre;
      }
      render();
      return;
    }
    if (act === "ws-sel-l3cap") {
      const val = String(actBtn.dataset.val || "normal").trim();
      wsSelection.intensityId = val;
      if (val === "custom") {
        wsSelection.l3Cap = wsSelection.customIntensityMildGate ? "mild" : "normal";
        if (!wsSelection.customIntensity && wsCustomCache.customIntensity) {
          wsSelection.customIntensity = wsCustomCache.customIntensity;
        }
      } else {
        wsSelection.l3Cap = resolveHardL3Cap(val, "normal");
      }
      render();
      return;
    }
    if (act === "ws-sel-tier-tag") {
      const tier = String(actBtn.dataset.tier || "").trim();
      const val = String(actBtn.dataset.val || "").trim();
      if (!tier || !val || !WORKSHOP_GUIDES.eventTiers[tier]) return;
      const tiers = normalizeEventTiers(wsSelection.eventTiers);
      const list = tiers[tier].tags;
      const idx = list.indexOf(val);
      if (idx >= 0) list.splice(idx, 1);
      else list.push(val);
      wsSelection.eventTiers = tiers;
      render();
      return;
    }
    if (act === "ws-sel-intimacy") {
      const val = String(actBtn.dataset.val || "suggestive").trim();
      wsSelection.intimacyLevel = val;
      if (val === "custom" && !wsSelection.customIntimacy && wsCustomCache.customIntimacy) {
        wsSelection.customIntimacy = wsCustomCache.customIntimacy;
      }
      render();
      return;
    }
    if (act === "ws-sel-scope") {
      const val = String(actBtn.dataset.val || "foreshadowed").trim();
      wsSelection.intimacyScope = val;
      if (val === "custom" && !wsSelection.customScope && wsCustomCache.customScope) {
        wsSelection.customScope = wsCustomCache.customScope;
      }
      render();
      return;
    }
    if (act === "ws-toggle-guide") {
      const gid = String(actBtn.dataset.guideId || "").trim();
      if (gid) {
        if (wsExpandedGuideIds.has(gid)) wsExpandedGuideIds.delete(gid);
        else wsExpandedGuideIds.add(gid);
        render();
      }
      return;
    }
    if (act === "ws-sel-del-canon") {
      const val = String(actBtn.dataset.val || "").trim();
      if (val) {
        wsSelection.canonNames = (wsSelection.canonNames || []).filter((n) => n !== val);
        render();
      }
      return;
    }
    if (act === "ws-sel-add-canon") {
      const inp = panel.querySelector("#nl4-ws-sel-canon-add");
      const val = String(inp?.value || "").trim();
      if (val) {
        wsSelection.canonNames = normalizeCanonNames([...(wsSelection.canonNames || []), val]);
        render();
      }
      return;
    }
    if (act === "ws-fuse-run") {
      await runWorkshopFusion();
      return;
    }
    if (act === "ws-step4-view") {
      wsStep4View = actBtn.dataset.val === "full" ? "full" : "changes";
      render();
      return;
    }
    if (act === "ws-diff-mode") {
      wsDiffMode = actBtn.dataset.val === "default" ? "default" : "prev";
      render();
      return;
    }
    if (act === "ws-toggle-edit-slot") {
      const slotId = String(actBtn.dataset.slot || "").trim();
      const lockedSlots = engine.getActiveWorkshopStatus?.()?.lockedSlots || {};
      if (slotId && lockedSlots[slotId]) {
        notify("info", `「${PROMPT_SLOTS[slotId]?.label || slotId}」已由联动包红线锁定，不可修改`);
        return;
      }
      if (slotId && PROMPT_SLOTS[slotId]) {
        if (wsEditingSlots.has(slotId)) {
          wsEditingSlots.delete(slotId);
        } else {
          wsEditingSlots.add(slotId);
        }
        render();
      }
      return;
    }
    if (act === "ws-jump-slot") {
      const slotId = String(actBtn.dataset.slot || "").trim();
      const lockedSlots = engine.getActiveWorkshopStatus?.()?.lockedSlots || {};
      if (slotId && lockedSlots[slotId]) {
        notify("info", `「${PROMPT_SLOTS[slotId]?.label || slotId}」已由联动包红线锁定，不可修改`);
        return;
      }
      if (slotId && PROMPT_SLOTS[slotId]) {
        wsStep4View = "changes";
        wsEditingSlots.add(slotId);
        render();
        panel.querySelector(`textarea[data-ws-slot-edit="${slotId}"]`)?.focus?.();
      }
      return;
    }
    if (act === "ws-revert-slot") {
      const slotId = String(actBtn.dataset.slot || "").trim();
      const lockedSlots = engine.getActiveWorkshopStatus?.()?.lockedSlots || {};
      if (slotId && lockedSlots[slotId]) {
        notify("info", `「${PROMPT_SLOTS[slotId]?.label || slotId}」已由联动包红线锁定，不可修改`);
        return;
      }
      if (slotId && PROMPT_SLOTS[slotId]) {
        const prevSlots = wsDiffMode === "default" ? {} : getPreviousRevisionSlots(getWsDraftObj());
        wsDraft = revertSingleSlotToPrev(getWsDraftObj(), slotId, wsDiffMode === "default" ? {} : prevSlots);
        wsDraftDirty = true;
        render();
        notify("info", `已撤回「${PROMPT_SLOTS[slotId].label}」槽位改动（仅草稿）`);
      }
      return;
    }
    if (act === "ws-reset-slot") {
      const slotId = String(actBtn.dataset.slot || "").trim();
      const lockedSlots = engine.getActiveWorkshopStatus?.()?.lockedSlots || {};
      if (slotId && lockedSlots[slotId]) {
        notify("info", `「${PROMPT_SLOTS[slotId]?.label || slotId}」已由联动包红线锁定，不可修改`);
        return;
      }
      if (slotId && PROMPT_SLOTS[slotId]) {
        const next = cloneWsPreset(getWsDraftObj());
        delete next.slots[slotId];
        wsDraft = normalizeWorkshopPreset(next);
        wsDraftDirty = true;
        wsEditingSlots.delete(slotId);
        render();
        notify("info", `已恢复「${PROMPT_SLOTS[slotId].label}」为出厂默认（仅草稿）`);
      }
      return;
    }
    if (act === "ws-new-preset") {
      wsStagedPresetId = "";
      wsDraft = normalizeWorkshopPreset({
        id: "",
        name: "新风格预设",
        knobs: { l3Cap: "normal", canonMode: "off" },
        slots: {}
      });
      wsSelection = makeDefaultWsSelection(wsDraft, { preserveCustomCache: true });
      wsNote = "";
      wsDraftOrigin = "blank";
      wsDraftDirty = true;
      wsStep = 1;
      wsLastFuseResult = null;
      wsEditingSlots = new Set();
      render();
      return;
    }
    if (act === "ws-stage-preset") {
      const pid = actBtn.dataset.id || "";
      const store = loadWorkshopStore();
      const found = store.presets.find((p) => p.id === pid);
      if (found) {
        wsStagedPresetId = found.id;
        wsDraft = cloneWsPreset(found);
        wsSelection = makeDefaultWsSelection(wsDraft, { preserveCustomCache: true });
        wsDraftOrigin = "saved";
        wsDraftDirty = false;
        wsStep = 4;
        wsStep4View = "changes";
        wsEditingSlots = new Set();
        render();
        const activeId = String(engine.getChatState()?.world?.activePresetId || "");
        if (activeId !== found.id) {
          notify("info", `已载入预览「${found.name}」（尚未生效，点击「确定启用」后应用）`);
        }
      }
      return;
    }
    if (act === "ws-dup-preset") {
      const pid = actBtn.dataset.id || "";
      const found = loadWorkshopStore().presets.find((p) => p.id === pid);
      if (found) {
        const copy = upsertWorkshopPreset({ ...cloneWsPreset(found), id: "", name: `${found.name} 副本` });
        wsStagedPresetId = copy.id;
        wsDraft = cloneWsPreset(copy);
        wsSelection = makeDefaultWsSelection(wsDraft, { preserveCustomCache: true });
        wsDraftOrigin = "saved";
        wsDraftDirty = false;
        wsStep = 4;
        render();
        notify("success", `已复制为「${copy.name}」（仅载入预览）`);
      }
      return;
    }
    if (act === "ws-save-only") {
      const draftNow = cloneWsPreset(getWsDraftObj());
      const next = upsertWorkshopPreset(draftNow);
      wsStagedPresetId = next.id;
      wsDraft = cloneWsPreset(next);
      wsDraftOrigin = "saved";
      wsDraftDirty = false;
      render();
      notify("success", `已保存「${next.name}」到我的版本（尚未应用到当前聊天）`);
      return;
    }
    if (act === "ws-revert-preview") {
      loadBaselineWsDraft(engine.getChatState());
      wsEditingSlots = new Set();
      wsLastFuseResult = null;
      render();
      notify("info", "已还原工坊预览区，当前聊天配置未改动");
      return;
    }
    if (act === "ws-open-import") {
      wsImportModalOpen = true;
      render();
      return;
    }
    if (act === "ws-close-import") {
      wsImportModalOpen = false;
      render();
      return;
    }
    if (act === "ws-open-history") {
      wsHistoryModalOpen = true;
      render();
      return;
    }
    if (act === "ws-close-history") {
      wsHistoryModalOpen = false;
      render();
      return;
    }
    if (act === "ws-restore-rev") {
      const rev = Number(actBtn.dataset.rev);
      const next = restorePresetRevision(getWsDraftObj(), rev);
      if (next) {
        wsDraft = next;
        wsDraftDirty = true;
        wsHistoryModalOpen = false;
        wsStep = 4;
        wsStep4View = "changes";
        wsEditingSlots = new Set();
        render();
        notify("info", `已将草稿回退至第 ${rev} 版（尚未生效，点「确定启用」后应用）`);
      }
      return;
    }
    if (act === "ws-open-confirm") {
      wsConfirmBindChar = false; // §7.3 default ALWAYS unchecked
      wsConfirmModalOpen = true;
      render();
      return;
    }
    if (act === "ws-close-confirm") {
      wsConfirmModalOpen = false;
      render();
      return;
    }
    if (act === "ws-confirm-apply") {
      const current = cloneWsPreset(getWsDraftObj());
      const store = loadWorkshopStore();
      const existing = wsStagedPresetId ? store.presets.find((p) => p.id === wsStagedPresetId) : null;
      const saved = wsDraftDirty || !existing ? upsertWorkshopPreset(current) : existing;
      const shouldBind = Boolean(wsConfirmBindChar);
      wsConfirmModalOpen = false;
      wsConfirmBindChar = false;
      wsStagedPresetId = saved.id;
      wsDraft = cloneWsPreset(saved);
      wsDraftOrigin = "saved";
      wsDraftDirty = false;
      await engine.applyChatPreset(saved.id);
      if (shouldBind) {
        engine.setCharPresetPreference(true);
      }
      await engine.reloadActiveWorkshop();
      triggerAppliedFlash();
      notify("success", `已对当前聊天启用「${saved.name}」，从下一轮幕后推演开始生效。`);
      render();
      return;
    }
    if (act === "ws-deactivate-preset") {
      await engine.applyChatPreset("");
      await engine.reloadActiveWorkshop();
      notify("info", "已停用当前聊天预设，恢复默认模式");
      render();
      return;
    }
    if (act === "ws-del-preset") {
      const pid = actBtn.dataset.id || "";
      deleteWorkshopPreset(pid);
      if (wsStagedPresetId === pid) wsStagedPresetId = "";
      if (wsDraft?.id === pid) {
        wsDraft = null;
        wsDraftDirty = false;
      }
      await engine.reloadActiveWorkshop();
      notify("info", "已删除预设");
      return;
    }
    if (act === "ws-export-json" || act === "ws-export-preset") {
      const target =
        act === "ws-export-preset"
          ? loadWorkshopStore().presets.find((p) => p.id === actBtn.dataset.id)
          : getWsDraftObj();
      if (!target) return;
      const blob = new Blob([JSON.stringify(target, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${String(target.name || DEFAULT_PRESET_NAME).replace(/[\\/:*?"<>|]+/g, "_")}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify("success", `已导出「${target.name}」.json`);
      return;
    }
    if (act === "ws-copy-share" || act === "ws-copy-share-id") {
      const target =
        act === "ws-copy-share-id"
          ? loadWorkshopStore().presets.find((p) => p.id === actBtn.dataset.id)
          : getWsDraftObj();
      if (!target) return;
      const code = encodeWorkshopShareCode(target);
      try {
        await navigator.clipboard?.writeText?.(code);
        notify("success", `已复制「${target.name}」分享码（STNPCLIFE3:）`);
      } catch {
        wsPasteVal = code;
        wsImportModalOpen = true;
        render();
        notify("info", "已将分享码填入导入弹窗，请手动复制");
      }
      return;
    }
    if (act === "ws-import-paste") {
      const raw = (panel.querySelector("#nl4-ws-paste")?.value ?? wsPasteVal).trim();
      const res = decodeWorkshopShareCode(raw);
      if (!res.ok) return notify("warn", res.error);
      const saved = upsertWorkshopPreset(res.preset);
      wsStagedPresetId = saved.id;
      wsDraft = cloneWsPreset(saved);
      wsSelection = makeDefaultWsSelection(wsDraft, { preserveCustomCache: true });
      wsDraftOrigin = "import";
      wsDraftDirty = false;
      wsPasteVal = "";
      wsImportModalOpen = false;
      wsStep = 4;
      wsStep4View = "changes";
      wsEditingSlots = new Set();
      render();
      const warnNote = res.lintWarnings?.length ? `（检查器提醒 ${res.lintWarnings.length} 条）` : "";
      notify("info", `已导入「${saved.name}」到预览区${warnNote}（尚未生效），请检查后点「确定启用」`);
      return;
    }
    if (act === "ws-fetch-url") {
      const url = (panel.querySelector("#nl4-ws-url")?.value ?? wsUrlVal).trim();
      if (!url) return notify("warn", "请先填入下载链接");
      wsUrlVal = url;
      busyText = "下载中…";
      render();
      try {
        const res = await fetchWorkshopResource(url);
        if (!res.ok) return notify("warn", res.error);
        if (res.isScript) {
          const idGuess = url.split("/").slice(-2, -1)[0] || `pack_${Date.now().toString(36)}`;
          wsImportModalOpen = false;
          wsPendingScript = { name: idGuess, code: res.text, sourceUrl: res.url, originalUrl: url };
          render();
          return;
        }
        const dec = decodeWorkshopShareCode(res.text);
        if (!dec.ok) return notify("warn", dec.error);
        const saved = upsertWorkshopPreset({ ...dec.preset, source: res.url });
        wsStagedPresetId = saved.id;
        wsDraft = cloneWsPreset(saved);
        wsSelection = makeDefaultWsSelection(wsDraft, { preserveCustomCache: true });
        wsDraftOrigin = "import";
        wsDraftDirty = false;
        wsUrlVal = "";
        wsImportModalOpen = false;
        wsStep = 4;
        wsStep4View = "changes";
        wsEditingSlots = new Set();
        notify("info", `已下载导入「${saved.name}」到预览区（尚未生效），请检查后点「确定启用」`);
      } finally {
        busyText = "";
        render();
      }
      return;
    }
    if (act === "ws-guide-go") {
      const gid = String(actBtn.dataset.guide || "").trim();
      const guide = WORKSHOP_WANT_GUIDES.find((g) => g.id === gid);
      if (!guide) return;
      const a = guide.action || {};
      if (a.type === "open_history") {
        wsHistoryModalOpen = true;
        render();
        return;
      }
      if (a.type === "open_import") {
        wsImportModalOpen = true;
        render();
        return;
      }
      if (a.selection) {
        const nextSel = { ...wsSelection, ...a.selection };
        if (a.selection.intensityId) {
          nextSel.l3Cap = resolveHardL3Cap(a.selection.intensityId, a.selection.l3Cap || "normal");
        }
        if (a.selection.eventTiers) {
          const curTiers = normalizeEventTiers(wsSelection.eventTiers);
          for (const tk of ["l1", "l2", "l3"]) {
            const add = a.selection.eventTiers[tk];
            if (!add) continue;
            const mergedTags = Array.from(new Set([...curTiers[tk].tags, ...(Array.isArray(add.tags) ? add.tags : [])]));
            curTiers[tk] = { tags: mergedTags, custom: add.custom ? add.custom : curTiers[tk].custom };
          }
          nextSel.eventTiers = curTiers;
        }
        wsSelection = nextSel;
      }
      if (a.type === "edit_slot" && a.slotId) {
        const lockedSlots = engine.getActiveWorkshopStatus?.()?.lockedSlots || {};
        wsStep = 4;
        wsStep4View = "changes";
        if (!lockedSlots[a.slotId]) {
          wsEditingSlots.add(a.slotId);
        } else {
          notify("info", `「${PROMPT_SLOTS[a.slotId]?.label || a.slotId}」已由联动包红线锁定，不可修改`);
        }
        render();
        if (!lockedSlots[a.slotId]) {
          panel.querySelector(`textarea[data-ws-slot-edit="${a.slotId}"]`)?.focus?.();
        }
        return;
      }
      wsStep = a.step || 2;
      render();
      notify("info", `已定位并预选「${guide.title}」（仅调整草稿，未启用）`);
      return;
    }
    if (act === "ws-cancel-script") {
      wsPendingScript = null;
      render();
      return;
    }
    if (act === "ws-confirm-script") {
      const pending = wsPendingScript;
      wsPendingScript = null;
      if (!pending) return;
      const saved = upsertWorkshopPack({
        id: pending.name,
        name: pending.name,
        code: pending.code,
        sourceUrl: pending.sourceUrl,
        enabled: true
      });
      const reloadRes = await engine.reloadActiveWorkshop();
      if (reloadRes.errors?.length) {
        notify("warn", `脚本加载报错：${reloadRes.errors[0].error}`);
      } else {
        notify("success", `已安装外挂卡包「${saved.name}」并热生效（免刷新）`);
      }
      render();
      return;
    }
    if (act === "ws-catalog-dismiss") {
      const pkId = String(actBtn.dataset.packId || "").trim();
      if (pkId) engine.dismissCatalogSuggestion?.(pkId);
      render();
      return;
    }
    if (act === "ws-catalog-enable") {
      const pkId = String(actBtn.dataset.packId || "").trim();
      if (!pkId) return;
      busyText = "启用中…";
      render();
      try {
        const res = await engine.enableCatalogPack?.(pkId);
        if (!res?.ok) {
          notify("warn", res?.error || "启用联动包失败");
        } else {
          triggerAppliedFlash();
          notify("success", `已启用官方联动包「${res.pack?.name || pkId}」（当前聊天生效）`);
        }
      } finally {
        busyText = "";
        render();
      }
      return;
    }
    if (act === "ws-toggle-pack") {
      const pkId = actBtn.dataset.id || "";
      const hit = loadWorkshopStore().packs.find((p) => p.id === pkId);
      if (!hit) return;
      setWorkshopPackEnabled(pkId, !hit.enabled);
      await engine.reloadActiveWorkshop();
      notify("info", hit.enabled ? `已禁用「${hit.name}」` : `已启用「${hit.name}」并热加载`);
      return;
    }
    if (act === "ws-del-pack") {
      deleteWorkshopPack(actBtn.dataset.id || "");
      await engine.reloadActiveWorkshop();
      notify("info", "已卸载并移除外挂卡包");
      return;
    }
    if (act === "ws-rename-start") {
      const kind = actBtn.dataset.kind === "pack" ? "pack" : "preset";
      const id = actBtn.dataset.id || "";
      const store = loadWorkshopStore();
      const hit = (kind === "pack" ? store.packs : store.presets).find((x) => x.id === id);
      if (hit) {
        wsRenaming = { kind, id, name: hit.name };
        render();
        panel.querySelector("#nl4-ws-rename-input")?.focus?.();
      }
      return;
    }
    if (act === "ws-rename-cancel") {
      wsRenaming = null;
      render();
      return;
    }
    if (act === "ws-rename-save") {
      const newName = panel.querySelector("#nl4-ws-rename-input")?.value?.trim() || "";
      if (wsRenaming && newName) {
        const updated = renameWorkshopItem(wsRenaming.kind, wsRenaming.id, newName);
        if (updated && wsRenaming.kind === "preset" && wsDraft?.id === updated.id) wsDraft.name = updated.name;
        await engine.reloadActiveWorkshop();
        notify("success", `已改名为「${newName}」`);
      }
      wsRenaming = null;
      render();
      return;
    }
    if (act === "pick-rel-chip") {
      const val = String(actBtn.dataset.val || "").trim();
      const box = actBtn.closest?.(".nl4-card-editing") || panel;
      const inp = box?.querySelector?.('input[data-edit="关系性质"]');
      if (inp && val) {
        inp.value = val;
        inp.focus?.();
      }
      return;
    }
    if (act === "append-dark-tag") {
      const tag = String(actBtn.dataset.val || "").trim();
      const box = actBtn.closest?.(".nl4-card-editing") || panel;
      const ta = box?.querySelector?.('textarea[data-edit="backstageTendencyHint"]');
      if (ta && tag) {
        const cur = String(ta.value || "").trim();
        if (!cur.includes(tag)) {
          const next = cur ? `${cur}、${tag}` : tag;
          ta.value = next.slice(0, 120);
        }
        ta.focus?.();
      }
      return;
    }
    if (act === "clear-trend-unread") {
      await engine.clearTrendUnreadDot(actBtn.dataset.id);
      return;
    }
    if (act === "toggle-trend-mute") {
      const trendId = actBtn.dataset.id;
      const muted = await engine.toggleTrendMute(trendId);
      notify("info", muted ? "已静音该事件（不再向主对话投递）" : "已取消静音，恢复投递");
      return;
    }
    if (act === "advance-trend") {
      const trendId = actBtn.dataset.id;
      await engine.mutateWorldAndSync((cs) => {
        const t = (cs.world.trends || []).find((x) => x && x.id === trendId);
        if (t && t.status !== "settled") {
          const curIdx = WORLD_EVENT_STAGES.indexOf(t.stage || "发酵");
          if (curIdx >= WORLD_EVENT_STAGES.length - 1) {
            t.status = "settled";
            t.stage = "尾声";
            if (!t.fallout) t.fallout = "此事已顺势收尾";
          } else {
            t.stage = WORLD_EVENT_STAGES[Math.max(0, curIdx) + 1];
          }
          t.stageRounds = 0;
        }
      }, { syncWb: false });
      return;
    }
    if (act === "settle-trend") {
      const trendId = actBtn.dataset.id;
      await engine.mutateWorldAndSync((cs) => {
        const t = (cs.world.trends || []).find((x) => x && x.id === trendId);
        if (t) {
          t.status = t.status === "active" ? "settled" : "active";
          if (t.status === "settled") t.stage = "尾声";
          t.stageRounds = 0;
        }
      }, { syncWb: false });
      return;
    }

    if (act === "add-knows") {
      const npc = panel.querySelector("#nl4-kn-npc")?.value?.trim();
      const fact = panel.querySelector("#nl4-kn-fact")?.value?.trim();
      const source = panel.querySelector("#nl4-kn-source")?.value || "witness";
      if (!npc || !fact) return notify("warn", "请填写知情角色与已知事实");
      const knowEntry = {
        id: `kn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        npc,
        fact,
        source,
        status: "active",
        storyTime: engine.getChatState().storyTime || ""
      };
      await engine.mutateWorldAndSync((cs) => {
        if (!cs.world.ledger) cs.world.ledger = { knows: [], events: [] };
        if (!Array.isArray(cs.world.ledger.knows)) cs.world.ledger.knows = [];
        cs.world.ledger.knows.push({ ...knowEntry });
        trimLedger(cs);
      }, { syncWb: false });
      notify("success", `已为「${npc}」添加知情记录`);
      return;
    }

    if (act === "add-rumor") {
      const content = panel.querySelector("#nl4-rm-content")?.value?.trim();
      if (!content) return notify("warn", "请填写传闻内容");
      const originNpc = panel.querySelector("#nl4-rm-origin")?.value?.trim() || "";
      const location = panel.querySelector("#nl4-rm-loc")?.value?.trim() || "";
      const isSecret = Boolean(panel.querySelector("#nl4-rm-secret")?.checked);
      const rumorEntry = {
        id: `rm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        originNpc,
        location,
        content,
        isSecret,
        originType: "npc",
        hops: 0,
        heardBy: originNpc ? [originNpc] : [],
        createdAt: Date.now()
      };
      await engine.mutateWorldAndSync((cs) => {
        if (!Array.isArray(cs.world.rumors)) cs.world.rumors = [];
        cs.world.rumors.push({ ...rumorEntry, heardBy: [...rumorEntry.heardBy] });
        if (cs.world.rumors.length > MAX_RUMORS) {
          cs.world.rumors = cs.world.rumors.slice(-MAX_RUMORS);
        }
      }, { syncWb: false });
      notify("success", "已添加传闻");
      return;
    }

    if (act === "add-arc") {
      const npc = panel.querySelector("#nl4-arc-npc")?.value?.trim();
      const title = panel.querySelector("#nl4-arc-title")?.value?.trim();
      if (!npc || !title) return notify("warn", "请填写核心角色与支线标题");
      const chatState = engine.getChatState();
      const totalSteps = Math.max(1, Math.min(8, Math.round(Number(panel.querySelector("#nl4-arc-steps")?.value) || 3)));
      const newArc = {
        id: `arc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        npc,
        partner: panel.querySelector("#nl4-arc-partner")?.value?.trim() || "",
        title,
        motif: "手动",
        status: "active",
        step: 1,
        totalSteps,
        outcomeTone: "",
        lastBeatSummary: panel.querySelector("#nl4-arc-summary")?.value?.trim() || "",
        fallout: "",
        location: panel.querySelector("#nl4-arc-loc")?.value?.trim() || "",
        surfacedOnStage: false,
        startedFloor: Math.max(0, chatState.lastProcessedFloor || 0),
        lastStepFloor: Math.max(0, chatState.lastProcessedFloor || 0),
        lastStoryTime: chatState.storyTime || ""
      };
      await engine.mutateWorldAndSync((cs) => {
        if (!Array.isArray(cs.world.arcs)) cs.world.arcs = [];
        cs.world.arcs.unshift({ ...newArc });
      }, { syncWb: false });
      notify("success", `已添加支线「${title}」`);
      return;
    }

    if (act === "add-relation") {
      const npcA = panel.querySelector("#nl4-rel-a")?.value?.trim();
      const npcB = panel.querySelector("#nl4-rel-b")?.value?.trim();
      if (!npcA || !npcB || npcA === npcB) return notify("warn", "请填写两位不同的角色名");
      const chatState = engine.getChatState();
      const newRel = {
        id: `rel_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        npcs: [npcA, npcB],
        tag: panel.querySelector("#nl4-rel-tag")?.value?.trim().slice(0, 12) || "关联",
        note: panel.querySelector("#nl4-rel-note")?.value?.trim().slice(0, 160) || "",
        secretTo: panel.querySelector("#nl4-rel-secret")?.value?.trim() || "",
        updatedFloor: Math.max(0, chatState.lastProcessedFloor || 0),
        storyTime: chatState.storyTime || ""
      };
      await engine.mutateWorldAndSync((cs) => {
        if (!Array.isArray(cs.world.relations)) cs.world.relations = [];
        cs.world.relations.unshift({ ...newRel, npcs: [...newRel.npcs] });
        if (cs.world.relations.length > MAX_RELATIONS) {
          cs.world.relations = cs.world.relations.slice(0, MAX_RELATIONS);
        }
      }, { syncWb: false });
      notify("success", `已添加关系「${npcA} × ${npcB}」`);
      return;
    }

    if (act === "add-interaction") {
      const npcsList = Array.from(
        new Set(
          String(panel.querySelector("#nl4-ix-npcs")?.value || "")
            .split(/[,，、;；×\s]+/)
            .map((x) => x.trim())
            .filter(Boolean)
        )
      );
      const summary = panel.querySelector("#nl4-ix-summary")?.value?.trim();
      if (npcsList.length < 2) return notify("warn", "请至少填写 2 位参与角色（用顿号或逗号分隔）");
      if (!summary) return notify("warn", "请填写事件经过");
      const chatState = engine.getChatState();
      const vis = panel.querySelector("#nl4-ix-vis")?.value === "oneway" ? "oneway" : "mutual";
      const newIx = {
        id: `ix_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        kind: panel.querySelector("#nl4-ix-kind")?.value || "互动",
        npcs: npcsList,
        location: panel.querySelector("#nl4-ix-loc")?.value?.trim() || "",
        summary,
        fallout: panel.querySelector("#nl4-ix-fallout")?.value?.trim() || "",
        surfacedBy: [],
        visibility: vis,
        awareNpcs: vis === "oneway" ? [npcsList[0]] : [...npcsList],
        storyTime: chatState.storyTime || "",
        createdAt: Date.now()
      };
      await engine.mutateWorldAndSync((cs) => {
        if (!Array.isArray(cs.world.interactions)) cs.world.interactions = [];
        cs.world.interactions.unshift({ ...newIx, npcs: [...newIx.npcs], awareNpcs: [...newIx.awareNpcs], surfacedBy: [] });
        if (cs.world.interactions.length > MAX_INTERACTIONS) {
          cs.world.interactions = cs.world.interactions.slice(0, MAX_INTERACTIONS);
        }
      }, { syncWb: false });
      notify("success", "已添加幕后交互");
      return;
    }

    if (act === "add-clock") {
      const scopeChoice = panel.querySelector("#nl4-clk-scope")?.value || "npc";
      const isWorld = scopeChoice === "world_main" || scopeChoice === "world_dynamic";
      const origin = scopeChoice === "world_dynamic" ? "dynamic" : "main";
      const faction = panel.querySelector("#nl4-clk-faction")?.value || "";
      const npc = panel.querySelector("#nl4-clk-npc")?.value?.trim() || "";
      const title = panel.querySelector("#nl4-clk-title")?.value?.trim();
      if (!title) return notify("warn", "请填写危机或事件标题");
      if (!isWorld && !npc) return notify("warn", "单人危机命运钟请填写角色名");
      const clkPayload = {
        id: `clk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        scope: isWorld ? "world" : "npc",
        origin,
        faction,
        npc,
        location: panel.querySelector("#nl4-clk-loc")?.value?.trim() || "",
        title,
        deadlineDays: Number(panel.querySelector("#nl4-clk-days")?.value) || 14,
        outcome: isWorld ? "world_event" : panel.querySelector("#nl4-clk-outcome")?.value || "dead"
      };
      const curSettings = engine.getSettings();
      let addedOk = false;
      await engine.mutateWorldAndSync((cs) => {
        const res = addClockWithRules(cs, clkPayload, curSettings, { defaultOrigin: origin, forceAdd: true });
        if (res.added) addedOk = true;
      }, { syncWb: false });
      if (!addedOk) return notify("warn", "未能添加命运钟（可能与现有钟重名）");
      notify("success", isWorld ? `已添加世界命运钟「${title}」` : `已为「${npc}」添加命运钟`);
      return;
    }

    if (act === "run-arbiter") {
      busyText = "群像推演中…";
      render();
      try {
        const res = await engine.runArbiterNow();
        if (res.ok) notify("success", `幕后群像推演完成：${res.summary}`);
        else notify("warn", res.error || res.reason || "幕后群像推演未触发");
      } finally {
        busyText = "";
        render();
      }
      return;
    }

    if (act === "scan-clocks") {
      busyText = "扫描中…";
      render();
      try {
        const res = await engine.scanClocksNow();
        if (res.error) notify("warn", res.error);
        else notify("success", `扫描 ${res.scanned} 条设定，新增 ${res.added} 个命运钟`);
      } finally {
        busyText = "";
        render();
      }
      return;
    }

    if (act === "revive-clock") {
      const clkId = actBtn.dataset.id;
      await engine.mutateWorldAndSync((cs) => {
        reviveOrUndoClock(cs, clkId);
      }, { syncWb: true });
      notify("success", "已复活并重置该命运钟");
      return;
    }
    if (act === "toggle-clock") {
      const clkId = actBtn.dataset.id;
      const curClk = (engine.getChatState().world?.clocks || []).find((c) => c && c.id === clkId);
      if (!curClk) return;
      const nextStatus = curClk.status === "paused" ? "active" : "paused";
      await engine.mutateWorldAndSync((cs) => {
        const clk = (cs.world?.clocks || []).find((c) => c && c.id === clkId);
        if (clk) clk.status = nextStatus;
      }, { syncWb: false });
      return;
    }
    if (act === "resolve-clock") {
      const clkId = actBtn.dataset.id;
      await engine.mutateWorldAndSync((cs) => {
        const clk = (cs.world?.clocks || []).find((c) => c && c.id === clkId);
        if (clk) clk.status = "resolved";
      }, { syncWb: false });
      return;
    }

    if (act === "pin-encounter") {
      const targetNpc = actBtn.dataset.npc || "";
      await engine.pinEncounterNpc(targetNpc);
      const nowPinned = engine.getChatState().world?.encounterMeta?.pinnedNpc;
      notify("success", nowPinned === targetNpc ? `已指定「${targetNpc}」下轮优先偶遇` : "已取消优先偶遇指定");
      return;
    }

    if (act === "block-encounter") {
      const targetNpc = actBtn.dataset.npc || "";
      await engine.toggleBlockEncounterNpc(targetNpc);
      const blocked = (engine.getChatState().world?.encounterMeta?.blockedNpcs || []).includes(targetNpc);
      notify("info", blocked ? `已暂停「${targetNpc}」的自动偶遇` : `已恢复「${targetNpc}」的自动偶遇`);
      return;
    }

    if (act === "close-arc") {
      const arcId = actBtn.dataset.id;
      let arcLabel = "";
      await engine.mutateWorldAndSync((cs) => {
        const target = (cs.world?.arcs || []).find((a) => a && a.id === arcId);
        if (target) {
          target.status = "done";
          target.surfacedOnStage = true;
          arcLabel = target.title || target.npc || "";
        }
      }, { syncWb: false });
      if (arcLabel) notify("info", `已结束支线「${arcLabel}」`);
      return;
    }

    if (act === "fill-extra-body") {
      const presets = {
        qwen: '{"enable_thinking":false}',
        ark: '{"thinking":{"type":"disabled"}}',
        effort: '{"reasoning_effort":"none"}',
        clear: ""
      };
      const val = presets[actBtn.dataset.preset] ?? "";
      const ta = panel.querySelector("#nl4-api-extra-body");
      if (ta) ta.value = val;
      updateSettingsSilently((s) => {
        s.api.extraBody = val;
        return s;
      });
      notify("info", val ? `已填入附加参数：${val}` : "已清空附加请求参数");
      return;
    }

    if (act === "save-api-profile" || act === "save-as-api-profile") {
      flushApiInputs();
      const s = engine.getSettings();
      const nameInput = panel.querySelector("#nl4-api-profile-name")?.value?.trim() || "";
      const targetId = act === "save-api-profile" ? s.activeApiProfileId : "";
      if (!s.api.apiurl && !s.api.model) return notify("warn", "请先填写 API 地址或模型名");
      const savedId = engine.saveApiProfile(nameInput, targetId);
      const savedProf = engine.getSettings().apiProfiles?.find((p) => p.id === savedId);
      notify("success", `已保存接口预设「${savedProf?.name || "新配置"}」`);
      return;
    }

    if (act === "del-api-profile") {
      const id = engine.getSettings().activeApiProfileId;
      if (!id) return;
      engine.deleteApiProfile(id);
      notify("info", "已删除该接口预设");
      return;
    }

    if (act === "fetch-models") {
      flushApiInputs();
      busyText = "拉取中…";
      render();
      try {
        const res = await fetchModelList(host, engine.getSettings());
        if (res.ok) {
          fetchedModels = res.models;
          notify("success", `已获取 ${res.models.length} 个模型，可在下拉框直接选择`);
        } else {
          notify("warn", `获取模型失败：${res.error}`);
        }
      } finally {
        busyText = "";
        render();
      }
      return;
    }

    if (act === "test-api") {
      flushApiInputs();
      busyText = "测试中…";
      render();
      try {
        const res = await testSubApiConnection(host, engine.getSettings());
        if (res.ok) {
          notify(
            "success",
            res.reasoningOnly
              ? `连通成功（${res.route}，检测到思考模型，建议最大输出设 8192~16384 或关闭深度思考）`
              : `连通成功（${res.route}，耗时 ${(res.durationMs / 1000).toFixed(1)}s）`
          );
        } else notify("error", `连通失败：${res.error || res.reason}`);
      } finally {
        busyText = "";
        render();
      }
      return;
    }

    if (act === "copy-sys-prompt") {
      const text = getEffectiveSystemPrompt(engine.getSettings());
      try {
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
        else {
          const ta = document.createElement("textarea");
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
        }
        notify("success", `已复制当前默认提示词（共 ${text.length} 字）`);
      } catch {
        notify("warn", "复制失败，请展开下方文本框手动全选复制");
      }
      return;
    }

    if (act === "save-sys-prompt") {
      const val = panel.querySelector("#nl4-sys-prompt-edit")?.value?.trim() || "";
      engine.updateSettings((s) => {
        s.customSystemPrompt = val;
        return s;
      });
      notify("success", "已保存自定义主系统提示词");
      return;
    }

    if (act === "reset-sys-prompt") {
      engine.updateSettings((s) => {
        s.customSystemPrompt = "";
        return s;
      });
      notify("info", "已恢复内置默认提示词");
      return;
    }

    if (act === "add-seg") {
      const content = panel.querySelector("#nl4-seg-content")?.value?.trim();
      if (!content) return notify("warn", "请填写提示词内容");
      engine.updateSettings((s) => {
        s.customSegments.push({
          id: `seg_${Date.now().toString(36)}`,
          name: panel.querySelector("#nl4-seg-name")?.value?.trim() || `自定义段 ${s.customSegments.length + 1}`,
          role: panel.querySelector("#nl4-seg-role")?.value || "system",
          position: panel.querySelector("#nl4-seg-pos")?.value || "最前",
          enabled: true,
          content
        });
        return s;
      });
      return;
    }

    if (act === "apply-settings-preset") {
      await applySettingsPreset(actBtn.dataset.preset || "");
      return;
    }

    if (act === "sync-wb") {
      const res = await syncWorldbook(host, engine.getChatState(), engine.getSettings());
      if (res.ok) notify("success", res.removed ? "已移除世界书条目" : `已同步到「${res.bookName || "世界书"}」`);
      else notify("warn", res.reason || "同步失败");
      return;
    }

    if (act === "export-chat") {
      const json = JSON.stringify(engine.getChatState(), null, 2);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `npc-life-chat-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }

    if (act === "import-chat") {
      panel.querySelector("#nl4-import-file")?.click();
      return;
    }

    if (act === "update-modal-confirm") {
      if (!updatePrompt || updatePrompt.stage !== "available" || !updatePrompt.info?.canAutoUpdate) return;
      const targetInfo = updatePrompt.info;
      updatePrompt = { ...updatePrompt, stage: "updating", error: "" };
      render();
      const res = await applyPluginUpdate(host, targetInfo);
      if (res?.ok) {
        const rec = readJsonLS(UPDATE_CHECK_KEY, {}) || {};
        delete rec.dismissedUntil;
        delete rec.dismissedVersion;
        writeJsonLS(UPDATE_CHECK_KEY, { ...rec, lastCheckedAt: Date.now() });
        updatePrompt = { ...updatePrompt, stage: "done", shortCommitHash: res.shortCommitHash || "" };
      } else {
        updatePrompt = { ...updatePrompt, stage: "error", error: res?.error || "更新失败，请稍后重试" };
      }
      render();
      return;
    }

    if (act === "update-modal-dismiss") {
      sessionDismissedUpdate = true;
      const prevRec = readJsonLS(UPDATE_CHECK_KEY, {}) || {};
      const nextRec = {
        ...prevRec,
        lastCheckedAt: Date.now(),
        dismissedUntil: Date.now() + DISMISS_MUTE_MS
      };
      if (updatePrompt?.info?.mode === "manual" && updatePrompt.info.remoteVersion) {
        nextRec.dismissedVersion = updatePrompt.info.remoteVersion;
      }
      writeJsonLS(UPDATE_CHECK_KEY, nextRec);
      updatePrompt = null;
      render();
      return;
    }

    if (act === "update-modal-close") {
      updatePrompt = null;
      render();
      return;
    }

    if (act === "update-modal-reload") {
      try {
        window.location?.reload?.();
      } catch {}
      return;
    }

    if (act === "setup-db-bridge") {
      engine.updateSettings((s) => {
        s.worldbook.syncLivingWorldPublic = true;
        s.worldbook.writeTarget = "primary";
        if (s.livingWorld.stageInjectPace === "normal") {
          s.livingWorld.stageInjectPace = "restrained";
        }
        return s;
      });
      await engine.persistState(null, true).catch(() => {});
      notify("success", "已开启活世界公开简报同步并切到「角色卡主世界书」，数据库与手机插件下次读取即可对齐！");
      render();
      return;
    }

    if (act === "check-update") {
      busyText = "检查中…";
      render();
      try {
        const res = await checkPluginUpdate(host, { currentVersion: VERSION });
        const prevRec = readJsonLS(UPDATE_CHECK_KEY, {}) || {};
        writeJsonLS(UPDATE_CHECK_KEY, { ...prevRec, lastCheckedAt: Date.now() });
        if (!res?.ok) {
          notify("warn", res?.error || "未能连接仓库检查更新（请检查网络/代理）");
        } else if (res.hasUpdate) {
          updatePrompt = { stage: "available", info: res, error: "", shortCommitHash: "" };
        } else {
          notify("success", `当前已是最新版本 v${VERSION}`);
        }
      } finally {
        busyText = "";
        render();
      }
      return;
    }

    if (act === "clear-chat") {
      if (Date.now() > clearArmedUntil) {
        clearArmedUntil = Date.now() + 4000;
        actBtn.textContent = "再点一次确认清空（4秒内）";
        if (clearArmTimer) clearTimeout(clearArmTimer);
        clearArmTimer = setTimeout(() => {
          clearArmTimer = null;
          if (Date.now() >= clearArmedUntil) {
            clearArmedUntil = 0;
            const btn = panel.querySelector('[data-act="clear-chat"]');
            if (btn) btn.textContent = "清空当前聊天 NPC 数据";
          }
        }, 4050);
        notify("warn", "再点一次才会清空当前聊天的全部 NPC 档案（4 秒内有效）");
        return;
      }
      if (clearArmTimer) {
        clearTimeout(clearArmTimer);
        clearArmTimer = null;
      }
      if (wsAppliedFlashTimer) {
        clearTimeout(wsAppliedFlashTimer);
        wsAppliedFlashTimer = null;
      }
      clearArmedUntil = 0;
      await engine.clearCurrentChat();
      selectedNpc = null;
      editingNpc = null;
      editingEntry = null;
      notify("info", "已清空当前聊天的 NPC Life 数据");
      render();
    }
  });

  // Live roster search filter & gradient slider preview without losing focus or breaking transition
  panel.addEventListener("input", (e) => {
    if (e.target.id === "nl4-sys-prompt-edit") {
      e.target.dataset.dirty = "true";
    }
    if (e.target.dataset?.wsSlotEdit) {
      const slotId = e.target.dataset.wsSlotEdit;
      const lockedSlots = engine.getActiveWorkshopStatus?.()?.lockedSlots || {};
      if (lockedSlots[slotId]) {
        notify("info", `「${PROMPT_SLOTS[slotId]?.label || slotId}」已由联动包红线锁定，不可修改`);
        return;
      }
      const def = PROMPT_SLOTS[slotId];
      if (!def) return;
      const draft = getWsDraftObj();
      const val = String(e.target.value ?? "");
      if (!draft.slots || typeof draft.slots !== "object") draft.slots = {};
      if (!val.trim() || (def.default && val.trim() === def.default.trim())) {
        delete draft.slots[slotId];
      } else {
        draft.slots[slotId] = val;
      }
      wsDraftDirty = true;
      const cntEl = panel.querySelector(`#nl4-ws-cnt-${slotId}`);
      if (cntEl) cntEl.textContent = `${val.trim().length}/${def.maxChars} 字`;
      const lintEl = panel.querySelector(`#nl4-ws-lint-${slotId}`);
      if (lintEl) lintEl.innerHTML = renderWsSlotLintHtml(slotId, draft);
      refreshWsStickyLabelsInDom();
      return;
    }
    if (e.target.id === "nl4-ws-name") {
      getWsDraftObj().name = e.target.value;
      wsDraftDirty = true;
      refreshWsStickyLabelsInDom();
      return;
    }
    if (e.target.id === "nl4-ws-note") {
      wsNote = e.target.value;
      const sumEl = panel.querySelector("#nl4-ws-fuse-summary-text");
      if (sumEl) sumEl.textContent = buildWsSummaryParts(wsSelection, wsNote).join("、") || "暂未选择偏好";
      return;
    }
    if (e.target.id === "nl4-ws-custom-genre") {
      wsSelection.customGenre = e.target.value;
      wsCustomCache.customGenre = e.target.value;
      const sumEl = panel.querySelector("#nl4-ws-fuse-summary-text");
      if (sumEl) sumEl.textContent = buildWsSummaryParts(wsSelection, wsNote).join("、") || "暂未选择偏好";
      return;
    }
    if (e.target.id === "nl4-ws-custom-intensity") {
      wsSelection.customIntensity = e.target.value;
      wsCustomCache.customIntensity = e.target.value;
      const sumEl = panel.querySelector("#nl4-ws-fuse-summary-text");
      if (sumEl) sumEl.textContent = buildWsSummaryParts(wsSelection, wsNote).join("、") || "暂未选择偏好";
      return;
    }
    if (e.target.id === "nl4-ws-custom-intimacy") {
      wsSelection.customIntimacy = e.target.value;
      wsCustomCache.customIntimacy = e.target.value;
      const sumEl = panel.querySelector("#nl4-ws-fuse-summary-text");
      if (sumEl) sumEl.textContent = buildWsSummaryParts(wsSelection, wsNote).join("、") || "暂未选择偏好";
      return;
    }
    if (e.target.id === "nl4-ws-custom-scope") {
      wsSelection.customScope = e.target.value;
      wsCustomCache.customScope = e.target.value;
      const sumEl = panel.querySelector("#nl4-ws-fuse-summary-text");
      if (sumEl) sumEl.textContent = buildWsSummaryParts(wsSelection, wsNote).join("、") || "暂未选择偏好";
      return;
    }
    if (e.target.dataset?.wsTierCustom) {
      const tk = e.target.dataset.wsTierCustom;
      if (tk === "l1" || tk === "l2" || tk === "l3") {
        const tiers = normalizeEventTiers(wsSelection.eventTiers);
        tiers[tk].custom = String(e.target.value || "").slice(0, 120);
        wsSelection.eventTiers = tiers;
        const sumEl = panel.querySelector("#nl4-ws-fuse-summary-text");
        if (sumEl) sumEl.textContent = buildWsSummaryParts(wsSelection, wsNote).join("、") || "暂未选择偏好";
      }
      return;
    }
    if (e.target.id === "nl4-ws-tags") {
      const draft = getWsDraftObj();
      draft.darkSideTags = String(e.target.value || "").split(/[,，、;\n]+/).map((s) => s.trim()).filter(Boolean).slice(0, 16);
      wsDraftDirty = true;
      refreshWsStickyLabelsInDom();
      return;
    }
    if (e.target.id === "nl4-ws-paste") {
      wsPasteVal = e.target.value;
      return;
    }
    if (e.target.id === "nl4-ws-url") {
      wsUrlVal = e.target.value;
      const trustEl = panel.querySelector("#nl4-ws-url-trust");
      if (trustEl) trustEl.innerHTML = buildWsUrlTrustHtml(wsUrlVal);
      return;
    }
    if (e.target.id === "nl4-ws-sel-work") {
      wsSelection.canonWork = e.target.value;
      return;
    }
    if (wsCardProfile && e.target.id === "nl4-ws-prof-era") {
      wsCardProfile.era = e.target.value;
      return;
    }
    if (wsCardProfile && e.target.id === "nl4-ws-prof-work") {
      wsCardProfile.work = e.target.value;
      return;
    }
    if (e.target.dataset?.lwFreqSlider != null) {
      const idx = Math.max(0, Math.min(3, Math.round(Number(e.target.value) || 0)));
      syncRangeTrackVisual(e.target, idx, 0, 3, FREQ_SLIDER_GRADS, FREQ_KNOB_COLORS);
      const cur = ENCOUNTER_FREQ_LEVELS[idx] || ENCOUNTER_FREQ_LEVELS[2];
      const wrap = e.target.closest(".nl4-slider-wrap");
      const descEl = wrap?.querySelector("#nl4-freq-desc");
      if (descEl) descEl.textContent = `${cur.label}：${cur.desc}`;
      wrap?.querySelectorAll(".nl4-range-ticks span").forEach((sp, i) => sp.classList.toggle("active", i === idx));
      return;
    }
    if (e.target.dataset?.intervalSlider != null) {
      const iv = Math.max(1, Math.min(5, Math.round(Number(e.target.value) || 1)));
      syncRangeTrackVisual(e.target, iv, 1, 5, INTERVAL_SLIDER_GRADS, INTERVAL_KNOB_COLORS);
      const wrap = e.target.closest(".nl4-slider-wrap");
      const descEl = wrap?.querySelector("#nl4-interval-desc");
      if (descEl) descEl.textContent = INTERVAL_LABELS[iv - 1] || INTERVAL_LABELS[0];
      wrap?.querySelectorAll(".nl4-range-ticks span").forEach((sp, i) => sp.classList.toggle("active", i + 1 === iv));
      return;
    }
    if (e.target.id === "nl4-roster-search") {
      rosterFilter = e.target.value;
      const box = panel.querySelector("#nl4-roster-items");
      if (box) {
        const chatState = engine.getChatState();
        const latestAssist = host.chat.getRecentAssistantMessages(1)[0];
        const inScene = new Set(
          resolveEffectiveInScene(chatState, latestAssist?.message || "", {
            currentFloor: latestAssist?.message_id ?? null
          })
        );
        box.innerHTML = renderRosterListHtml(chatState, engine.getSettings(), inScene, rosterFilter);
      }
    }
  });

  panel.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && (editingEntry || editingNpc)) {
      editingEntry = null;
      editingNpc = null;
      e.preventDefault?.();
      render();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      const box = e.target?.closest?.(".nl4-inline-edit") || e.target?.closest?.(".nl4-card-editing");
      const saveBtn =
        box?.querySelector?.('[data-act="save-entry"]') ||
        box?.querySelector?.('[data-act="save-npc"]');
      if (saveBtn) {
        e.preventDefault?.();
        saveBtn.click?.();
      }
    }
  });

  panel.addEventListener("change", async (e) => {
    const el = e.target;
    if (el.dataset?.catchupAppeared != null && catchUpModal) {
      const nm = String(el.dataset.catchupAppeared || "");
      if (nm) {
        if (el.checked) catchUpModal.selectedAppeared.add(nm);
        else catchUpModal.selectedAppeared.delete(nm);
        const btn = panel.querySelector('[data-act="catchup-confirm"]');
        if (btn) {
          const total = catchUpModal.selectedAppeared.size + catchUpModal.selectedDormant.size;
          btn.textContent = `确认写入 (${total} 人)`;
        }
      }
      return;
    }
    if (el.dataset?.catchupDormant != null && catchUpModal) {
      const did = String(el.dataset.catchupDormant || "");
      if (did) {
        if (el.checked) catchUpModal.selectedDormant.add(did);
        else catchUpModal.selectedDormant.delete(did);
        const btn = panel.querySelector('[data-act="catchup-confirm"]');
        if (btn) {
          const total = catchUpModal.selectedAppeared.size + catchUpModal.selectedDormant.size;
          btn.textContent = `确认写入 (${total} 人)`;
        }
      }
      return;
    }
    if (el.id === "nl4-import-file" && el.files?.[0]) {
      try {
        const text = await el.files[0].text();
        const parsed = JSON.parse(text);
        await engine.importChatState(parsed);
        selectedNpc = null;
        notify("success", "成功导入聊天档案！");
        render();
      } catch (err) {
        notify("error", `导入失败：${err?.message || err}`);
      } finally {
        el.value = "";
      }
      return;
    }
    if (el.dataset.setting) {
      const k = el.dataset.setting;
      const fn = (s) => {
        s[k] = el.type === "checkbox" ? el.checked : el.value;
        return s;
      };
      if (el.type === "checkbox") {
        if (k === "compactPrompt") {
          engine.updateSettings(fn);
        } else {
          updateSettingsSilently(fn);
          refreshPresetCardHighlight();
        }
      } else {
        engine.updateSettings(fn);
      }
      if (k === "orbAutoHideEdge") {
        const curLeft = parseFloat(orb.style.left);
        const curTop = parseFloat(orb.style.top);
        if (Number.isFinite(curLeft) && Number.isFinite(curTop)) {
          applyOrbPos({ left: curLeft, top: curTop }, false);
        }
        syncOrbStatus();
      }
      if (k === "enabled") scheduleDeferredPersist(false);
      return;
    }
    if (el.dataset.intervalSlider != null) {
      const iv = Math.max(1, Math.min(5, Math.round(Number(el.value) || 1)));
      syncRangeTrackVisual(el, iv, 1, 5, INTERVAL_SLIDER_GRADS, INTERVAL_KNOB_COLORS);
      updateSettingsSilently((s) => {
        s.autoUpdateInterval = iv;
        return s;
      });
      refreshPresetCardHighlight();
      scheduleDeferredPersist(false);
      return;
    }
    if (el.dataset.settingNum) {
      const k = el.dataset.settingNum;
      updateSettingsSilently((s) => {
        if (k === "autoUpdateInterval") {
          s[k] = Math.max(1, Math.min(5, Math.round(Number(el.value) || 1)));
        } else {
          s[k] = Math.max(1, Math.min(6, Math.round(Number(el.value) || 2)));
        }
        return s;
      });
      return;
    }
    if (el.dataset.apiProfileSelect != null) {
      fetchedModels = [];
      const profId = el.value;
      if (!profId) {
        engine.selectApiProfile("");
        notify("info", "已切回未绑定预设的临时编辑状态");
      } else {
        const picked = engine.selectApiProfile(profId);
        if (picked) notify("success", `已切换至预设「${picked.name}」`);
      }
      return;
    }
    if (el.dataset.lwFreqSlider != null) {
      const idx = Math.max(0, Math.min(3, Math.round(Number(el.value) || 0)));
      syncRangeTrackVisual(el, idx, 0, 3, FREQ_SLIDER_GRADS, FREQ_KNOB_COLORS);
      const picked = ENCOUNTER_FREQ_LEVELS[idx] || ENCOUNTER_FREQ_LEVELS[2];
      updateSettingsSilently((s) => {
        s.livingWorld.encounterFrequency = picked.key;
        return s;
      });
      refreshPresetCardHighlight();
      scheduleDeferredPersist(false);
      return;
    }
    if (el.dataset.lwDepth) {
      const k = el.dataset.lwDepth;
      updateSettingsSilently((s) => {
        const val = Number(el.value);
        s.livingWorld[k] = Number.isFinite(val) ? Math.max(0, Math.min(5, Math.round(val))) : 1;
        return s;
      });
      await engine.persistState(null, false).catch(() => {});
      return;
    }
    if (el.dataset.lw) {
      const k = el.dataset.lw;
      const fn = (s) => {
        if (el.type === "checkbox") {
          s.livingWorld[k] = el.checked;
          if (k === "stageInjectEnabled") {
            s.livingWorld.stageInjectPace = el.checked ? (s.livingWorld.stageInjectPace === "off" ? "normal" : s.livingWorld.stageInjectPace || "normal") : "off";
          } else if (k === "detailStatusFields" && s.worldbook.injectMode === "custom") {
            const cur = new Set(Array.isArray(s.worldbook.customFields) ? s.worldbook.customFields : []);
            for (const df of DETAIL_STATUS_FIELDS) {
              if (el.checked) cur.add(df);
              else cur.delete(df);
            }
            s.worldbook.customFields = Array.from(cur);
          }
        } else if (k === "stageInjectPace") {
          s.livingWorld.stageInjectPace = el.value;
          s.livingWorld.stageInjectEnabled = el.value !== "off";
        } else if (k === "maxDynamicWorldClocks") {
          const val = Number(el.value);
          s.livingWorld.maxDynamicWorldClocks = Number.isFinite(val) ? Math.max(0, Math.min(5, Math.round(val))) : 1;
        } else if (k === "desireCooldownTurns") {
          const val = Number(el.value);
          s.livingWorld.desireCooldownTurns = Number.isFinite(val) ? Math.max(0, Math.min(20, Math.round(val))) : 5;
        } else if (el.tagName === "SELECT") s.livingWorld[k] = el.value;
        else s.livingWorld[k] = Math.max(1, Math.min(10, Math.round(Number(el.value) || 3)));
        return s;
      };
      if (el.type === "checkbox") {
        if (k === "godView" || k === "stageInjectEnabled" || k === "privateFacetEnabled" || k === "desireTrackEnabled") {
          engine.updateSettings(fn);
          scheduleDeferredPersist(false);
        } else {
          updateSettingsSilently(fn);
          refreshPresetCardHighlight();
          scheduleDeferredPersist(k === "detailStatusFields");
        }
      } else if (el.tagName === "SELECT") {
        engine.updateSettings(fn);
        await engine.persistState(null, false).catch(() => {});
      } else {
        updateSettingsSilently(fn);
        await engine.persistState(null, false).catch(() => {});
      }
      return;
    }
    if (el.dataset.api) {
      const k = el.dataset.api;
      if (el.tagName === "SELECT" && k === "model") {
        if (!el.value) return;
        const textModelInput = panel.querySelector('input[data-api="model"]');
        if (textModelInput) textModelInput.value = el.value;
      }
      updateSettingsSilently((s) => {
        if (k === "apiRetryCount") {
          const rv = Number(el.value);
          s.api.apiRetryCount = Number.isFinite(rv) ? Math.max(0, Math.min(3, Math.round(rv))) : 1;
        } else if (el.type === "checkbox") s.api[k] = el.checked;
        else if (el.type === "number") s.api[k] = Number(el.value);
        else s.api[k] = el.value.trim();
        return s;
      });
      return;
    }
    if (el.dataset.wb) {
      const k = el.dataset.wb;
      const fn = (s) => {
        s.worldbook[k] = el.type === "checkbox" ? el.checked : el.value;
        if (k === "injectMode" && el.value === "minimal") s.worldbook.customFields = [...WB_PRESETS.minimal];
        else if (k === "injectMode" && el.value === "full") {
          s.worldbook.customFields = getActiveWorldbookFields({
            ...s,
            worldbook: { ...s.worldbook, injectMode: "full" }
          });
        }
        return s;
      };
      if (el.type === "checkbox") {
        updateSettingsSilently(fn);
        refreshPresetCardHighlight();
        scheduleDeferredPersist(true);
      } else {
        engine.updateSettings(fn);
        await engine.persistState(null, true).catch(() => {});
      }
      return;
    }
    if (el.dataset.wbNum) {
      const k = el.dataset.wbNum;
      updateSettingsSilently((s) => {
        s.worldbook[k] = Math.max(0, Math.min(10, Math.round(Number(el.value) || 0)));
        return s;
      });
      await engine.persistState(null, false).catch(() => {});
      return;
    }
    if (el.dataset.wbField) {
      const fieldKey = el.dataset.wbField;
      engine.updateSettings((s) => {
        const cur = new Set(getActiveWorldbookFields(s));
        if (el.checked) cur.add(fieldKey);
        else cur.delete(fieldKey);
        s.worldbook.injectMode = "custom";
        s.worldbook.customFields = Array.from(cur);
        s.livingWorld.detailStatusFields = DETAIL_STATUS_FIELDS.some((df) => cur.has(df));
        return s;
      });
      scheduleDeferredPersist(true);
      return;
    }
    if (el.dataset.cost) {
      const k = el.dataset.cost;
      const fn = (s) => {
        if (el.type === "checkbox") s.cost[k] = el.checked;
        else if (k === "maxSubApiCallsPerTurn") s.cost[k] = Math.max(0, Math.min(20, Math.round(Number(el.value) || 0)));
        else if (k === "maxNpcsPerUpdate") s.cost[k] = Math.max(0, Math.min(20, Math.round(Number(el.value) || 0)));
        else if (k === "worldbookCharCap") s.cost[k] = Math.max(1000, Math.min(30000, Math.round(Number(el.value) || 6000)));
        else if (k === "replyCharCap") {
          const v = Number(el.value);
          s.cost[k] = Number.isFinite(v) && v > 0 ? Math.max(800, Math.min(20000, Math.round(v))) : 0;
        }
        return s;
      };
      updateSettingsSilently(fn);
      return;
    }
    if (el.dataset.segToggle != null) {
      const idx = Number(el.dataset.segToggle);
      updateSettingsSilently((s) => {
        if (s.customSegments[idx]) s.customSegments[idx].enabled = el.checked;
        return s;
      });
      return;
    }
    if (el.id === "nl4-ws-custom-mild-gate") {
      wsSelection.customIntensityMildGate = Boolean(el.checked);
      if (wsSelection.intensityId === "custom") {
        wsSelection.l3Cap = el.checked ? "mild" : "normal";
      }
      render();
      return;
    }
    if (el.dataset?.packToggle === "1") {
      const pkId = String(el.dataset.packId || "").trim();
      const tgId = String(el.dataset.toggleId || "").trim();
      const tgLabel = String(el.dataset.toggleLabel || tgId).trim();
      const nextOn = Boolean(el.checked);
      if (pkId && tgId) {
        await engine.setWorkshopPackFeatureToggle?.(pkId, tgId, nextOn);
        notify("info", `已${nextOn ? "开启" : "关闭"}联动包功能「${tgLabel}」`);
        render();
      }
      return;
    }
    if (el.id === "nl4-ws-confirm-bind") {
      wsConfirmBindChar = Boolean(el.checked);
      return;
    }
    if (el.id === "nl4-ws-sel-parallel") {
      wsSelection.canonMode = el.checked ? "parallel" : "off";
      render();
      return;
    }
    if (wsCardProfile && el.id === "nl4-ws-prof-genre") {
      wsCardProfile.genre = el.value;
      return;
    }
    if (wsCardProfile && el.id === "nl4-ws-prof-l3") {
      wsCardProfile.suggestedL3Cap = normalizeL3IntensityCap(el.value);
      return;
    }
    if (wsCardProfile && el.id === "nl4-ws-prof-tone") {
      wsCardProfile.intimacyTone = el.value;
      return;
    }
    if (wsCardProfile && el.id === "nl4-ws-prof-fanwork") {
      wsCardProfile.isFanwork = Boolean(el.checked);
      render();
      return;
    }
    if (wsCardProfile && el.id === "nl4-ws-prof-canonmode") {
      wsCardProfile.canonMode = el.value === "parallel" ? "parallel" : "original";
      render();
      return;
    }
    if (el.id === "nl4-ws-file") {
      const file = el.files?.[0];
      el.value = "";
      if (!file) return;
      const text = await file.text().catch(() => "");
      if (!text.trim()) return notify("warn", "所选文件内容为空");
      if (/\.m?js$/i.test(file.name)) {
        const cleanId = String(file.name).replace(/\.m?js$/i, "").replace(/[^a-zA-Z0-9_-]/g, "_") || `pack_${Date.now().toString(36)}`;
        wsImportModalOpen = false;
        wsPendingScript = { name: cleanId, code: text, sourceUrl: `local:${file.name}` };
        render();
        return;
      }
      const dec = decodeWorkshopShareCode(text);
      if (!dec.ok) return notify("warn", dec.error);
      const saved = upsertWorkshopPreset({ ...dec.preset, source: `local:${file.name}` });
      wsStagedPresetId = saved.id;
      wsDraft = cloneWsPreset(saved);
      wsSelection = makeDefaultWsSelection(wsDraft, { preserveCustomCache: true });
      wsDraftOrigin = "import";
      wsDraftDirty = false;
      wsImportModalOpen = false;
      wsStep = 4;
      wsStep4View = "changes";
      wsEditingSlots = new Set();
      render();
      notify("info", `已从本地导入「${saved.name}」到预览区（尚未生效），请检查后点「确定启用」`);
    }
  });

  const ensureMounted = () => {
    if (document.body && !document.body.contains(root)) {
      document.body.appendChild(root);
    }
    mountStEntryPoints();
    if (!isOrbDragging) {
      const curLeft = parseFloat(orb.style.left);
      const curTop = parseFloat(orb.style.top);
      if (Number.isFinite(curLeft) && Number.isFinite(curTop)) {
        applyOrbPos({ left: curLeft, top: curTop }, false);
      } else {
        applyOrbPos(readJsonLS(POS_ORB_KEY), false);
      }
    }
    syncOrbStatus();
    engine.syncActivePackDom?.();
  };

  const onVisibleOrShow = () => {
    if (document.visibilityState !== "hidden") {
      ensureMounted();
    }
  };
  window.addEventListener("pageshow", onVisibleOrShow);
  document.addEventListener("visibilitychange", onVisibleOrShow);

  const unsub = engine.subscribe(() => {
    if (suppressSubRender) return;
    if (isOpen && (isPanelTextInputFocused() || hasUnsavedPanelDraft())) {
      pendingDeferredRender = true;
      refreshFootAndOrb();
      engine.syncActivePackDom?.();
      return;
    }
    render();
    engine.syncActivePackDom?.();
  });

  panel.addEventListener("focusout", () => {
    if (!pendingDeferredRender) return;
    if (focusOutTimer) clearTimeout(focusOutTimer);
    focusOutTimer = setTimeout(() => {
      focusOutTimer = null;
      if (pendingDeferredRender && !isPanelTextInputFocused() && !hasUnsavedPanelDraft()) {
        pendingDeferredRender = false;
        render();
      }
    }, 150);
  });

  ensureMounted();

  // Show orb fully for 3s on cold boot so mobile users immediately spot it before gentle edge-tuck
  bootRevealTimer = setTimeout(() => {
    bootRevealTimer = null;
    bootRevealActive = false;
    if (dockSide) applyEdgeDockState(dockSide);
  }, 3000);

  // Staggered cold-start self-healing for #extensionsMenu / #extensions_settings2 on slow mobile devices
  for (const ms of [1500, 4000, 8000]) {
    healTimers.push(setTimeout(() => ensureMounted(), ms));
  }

  return {
    open,
    close,
    toggle,
    render,
    ensureMounted,
    syncOrbStatus,
    destroy() {
      unsub();
      if (dockTimer) {
        clearTimeout(dockTimer);
        dockTimer = null;
      }
      if (bootRevealTimer) {
        clearTimeout(bootRevealTimer);
        bootRevealTimer = null;
      }
      if (focusOutTimer) {
        clearTimeout(focusOutTimer);
        focusOutTimer = null;
      }
      if (noticeTimer) {
        clearTimeout(noticeTimer);
        noticeTimer = null;
      }
      if (pulseTimer) {
        clearTimeout(pulseTimer);
        pulseTimer = null;
      }
      if (deferredPersistTimer) {
        clearTimeout(deferredPersistTimer);
        deferredPersistTimer = null;
      }
      if (clearArmTimer) {
        clearTimeout(clearArmTimer);
        clearArmTimer = null;
      }
      if (wsAppliedFlashTimer) {
        clearTimeout(wsAppliedFlashTimer);
        wsAppliedFlashTimer = null;
      }
      while (healTimers.length) {
        clearTimeout(healTimers.pop());
      }
      window.removeEventListener("pageshow", onVisibleOrShow);
      document.removeEventListener("visibilitychange", onVisibleOrShow);
      window.removeEventListener("resize", onViewportResize);
      window.removeEventListener("orientationchange", onViewportResize);
      window.visualViewport?.removeEventListener("resize", onViewportResize);
      engine.unmountAllActivePackDom?.();
      root.remove();
      document.getElementById("nl4-ext-menu-item")?.remove();
      document.getElementById("nl4-st-drawer-box")?.remove();
    }
  };
}
