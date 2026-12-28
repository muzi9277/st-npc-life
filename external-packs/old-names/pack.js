/**
 * Standalone External Card Pack for NPC Life · 活世界
 * Pack ID: old-names (compatible with 《旧名之下》 v1.8.3)
 * Zero relative imports — safe to load directly via Blob URL dynamic import() in the Workshop.
 */

const PACK_ID = "old-names";
const HOST_CARD_KEYWORD = "旧名之下";
const DESK_BTN_ATTR = "data-st-npc-life-desk-btn";
const STYLE_EL_ID = "st-npc-life-pack-old-names-style";
const BASE_PANEL_Z_INDEX = 3300;

const DARK_SIDE_TAGS = [
  "清规越界欲",
  "独宠占有欲",
  "圣徒受难癖",
  "借教立威",
  "窥伺藏物",
  "神格移情",
  "暗中串供",
  "离心观望"
];

const CLEAN_PATTERNS = [
  /<\s*行动[^>]*>[\s\S]*?<\s*\/\s*行动\s*>/gi,
  /<\s*提议[^>]*>[\s\S]*?<\s*\/\s*提议\s*>/gi,
  /<\s*底子[^>]*>[\s\S]*?<\s*\/\s*底子\s*>/gi,
  /<\s*小克[^>]*>[\s\S]*?<\s*\/\s*小克\s*>/gi,
  /<\s*起名[^>]*>[\s\S]*?<\s*\/\s*起名\s*>/gi,
  /<\s*离教[^>]*>[\s\S]*?<\s*\/\s*离教\s*>/gi,
  /<\s*谈话结果[^>]*>[\s\S]*?<\s*\/\s*谈话结果\s*>/gi,
  /<\s*互动[^>]*\/?>/gi,
  /<\s*献产[^>]*>[\s\S]*?<\s*\/\s*献产\s*>/gi,
  /<\s*变法风波[^>]*>[\s\S]*?<\s*\/\s*变法风波\s*>/gi,
  /<\s*事件卡[^>]*>[\s\S]*?<\s*\/\s*事件卡\s*>/gi,
  /<\s*报刊[^>]*>[\s\S]*?<\s*\/\s*报刊\s*>/gi
];

const OVERREACH_OFFICIAL_RE =
  /(搜查|突击检查|破门|抓捕|逮捕|拘留|带走调查|查封|封门|查扣|没收|罚款|处罚决定|正式定性|非法组织定性|立案抓人)/g;

const DOMAIN_OR_URL_ENTRY_RE = /^(?:https?:\/\/|[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:\/|$))/i;

const PACK_CSS = `
.nl4-onb-desk-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  gap: 5px;
  min-height: 32px;
  padding: 4px 11px;
  border-radius: 6px;
  border: 1px solid #8a7654;
  background: rgba(20, 14, 12, 0.72);
  color: #f4ecd8;
  font-family: Georgia, "Noto Serif SC", "Songti SC", serif;
  font-size: 12.5px;
  line-height: 1.2;
  letter-spacing: 0.04em;
  white-space: nowrap;
  cursor: pointer;
  pointer-events: auto !important;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.65);
  transition: border-color 0.14s ease, background 0.14s ease, box-shadow 0.14s ease;
}
.nl4-onb-desk-btn--compact {
  padding: 4px 8px;
  font-size: 11.5px;
  letter-spacing: 0.02em;
  gap: 3px;
}
.nl4-onb-desk-btn:hover {
  border-color: #c8ab72;
  background: rgba(34, 24, 19, 0.86);
}
.nl4-onb-desk-btn.is-open {
  border-color: #e5c37e;
  background: rgba(46, 33, 24, 0.92);
  box-shadow: 0 0 0 1px rgba(229, 195, 126, 0.45);
}
.nl4-onb-desk-badge {
  color: #e5c37e;
  font-size: 11px;
  font-weight: 600;
  opacity: 0.95;
}
.nl4-onb-desk-btn--floating {
  position: absolute;
  top: 52px;
  right: 10px;
  bottom: auto;
  z-index: 45;
  min-height: 32px;
  border-radius: 999px;
  padding: 5px 12px;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
}
.ond--tall .nl4-onb-desk-btn--floating {
  top: 90px;
  right: 10px;
}
.nl4-ext-persp-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 8px;
}
.nl4-ext-persp-card {
  border: 1px solid var(--SmartThemeBorderColor, var(--nl4-line, rgba(255,255,255,0.12)));
  border-radius: 8px;
  padding: 8px 10px;
  background: var(--SmartThemeBlurTintColor, var(--nl4-input-bg, rgba(0,0,0,0.12)));
  min-width: 0;
}
@media (max-width: 680px) {
  .nl4-ext-persp-grid {
    grid-template-columns: 1fr;
  }
}
`;

function escHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function createDefaultExternalPerspectives() {
  return {
    landlord: { label: "房东 / 物业街坊", namedRef: "", status: "无感", view: "" },
    reporter: { label: "记者 / 外界舆论", namedRef: "", status: "无关注", view: "" },
    investigator: { label: "调查者 / 公职经办", namedRef: "", status: "未入视野", view: "" },
    updatedFloor: 0
  };
}

function normalizeExternalPerspectives(raw) {
  const base = createDefaultExternalPerspectives();
  if (!raw || typeof raw !== "object") return base;
  for (const key of ["landlord", "reporter", "investigator"]) {
    const slot = raw[key];
    if (!slot || typeof slot !== "object") continue;
    base[key] = {
      label: base[key].label,
      namedRef: String(slot.namedRef || "").trim().slice(0, 24),
      status: String(slot.status || base[key].status).trim().slice(0, 20) || base[key].status,
      view: String(slot.view || "").trim().slice(0, 180)
    };
  }
  const fl = Number(raw.updatedFloor);
  base.updatedFloor = Number.isSafeInteger(fl) && fl >= 0 ? fl : 0;
  return base;
}

function makeBlankMemberCard(overrides = {}) {
  return {
    身份锚点: "",
    对主角立场: "",
    关系性质: "",
    活动模式: "",
    aliases: [],
    tracked: true,
    tier: "normal",
    tierLocked: false,
    位置: "",
    当前在做: "",
    当前状态: "",
    生活状态: "",
    心事: "",
    藏起来的打算: "",
    当前目标: "",
    接下来想做: "",
    近期关键事件: "",
    未完成事项: [],
    主观小记: [],
    圈子: [],
    habits: [],
    scenePressure: null,
    relationalStance: null,
    privateMask: null,
    backstageTendencyHint: "",
    desireTrackMode: "auto",
    affiliationTag: "",
    hostStanding: "",
    archivedByPack: false,
    "衣物/随身物": "",
    "伤势/体力": "",
    ...overrides
  };
}

function resolveHostWindow(context) {
  if (context?.hostWindow && typeof context.hostWindow === "object") return context.hostWindow;
  try {
    if (typeof window !== "undefined") {
      return window.parent && window.parent !== window ? window.parent : window;
    }
  } catch {}
  return typeof globalThis !== "undefined" ? globalThis : null;
}

function safeCallView(hostWin) {
  try {
    const fn = hostWin?.OldNamesM1?.view;
    if (typeof fn !== "function") return null;
    const res = fn();
    return res && typeof res === "object" ? res : null;
  } catch {
    return null;
  }
}

function safeCallFounding(hostWin) {
  try {
    const fn = hostWin?.OldNamesFounding?.load;
    if (typeof fn !== "function") return null;
    const res = fn();
    return res && typeof res === "object" ? res : null;
  } catch {
    return null;
  }
}

function safeGetSubApiBridge(hostWin) {
  try {
    const br = hostWin?.OldNamesFounding?.subApi;
    return br && typeof br === "object" ? br : null;
  } catch {
    return null;
  }
}

function safeReadHostSubApiConfig(hostWin) {
  try {
    const br = safeGetSubApiBridge(hostWin);
    if (!br || typeof br.readSubApi !== "function") return null;
    const cfg = br.readSubApi();
    if (!cfg || typeof cfg !== "object") return null;
    return {
      on: Boolean(cfg.on),
      url: String(cfg.url || "").trim(),
      key: String(cfg.key || "").trim(),
      model: String(cfg.model || "").trim()
    };
  } catch {
    return null;
  }
}

function resolveAlertRank(alertTier) {
  const s = String(alertTier || "").trim();
  if (/取缔|官方调查/.test(s)) return 3;
  if (/媒体关注/.test(s)) return 2;
  if (/邻里议论/.test(s)) return 1;
  return 0;
}

function sanitizeOfficialView(text) {
  const s = String(text || "").trim();
  if (!s) return "";
  return s.replace(OVERREACH_OFFICIAL_RE, "合规复核");
}

function resolveExplicitAllowed(founding, view) {
  const candidates = [
    founding?.["涉性内容"],
    founding?.["内容"]?.["涉性内容"],
    founding?.["设定"]?.["涉性内容"],
    founding?.explicit,
    founding?.nsfw,
    founding?.allowNsfw,
    view?.["涉性内容"],
    view?.["尺度"]?.["涉性内容"]
  ];
  for (const v of candidates) {
    if (v === false || v === "关" || v === "关闭" || v === "off") return false;
  }
  return true;
}

function validateHostSubApiWhitelist(rawUrl, whitelist = null) {
  const cleanUrl = String(rawUrl || "").trim();
  if (!cleanUrl) return { allowed: false, reason: "请先在本插件填写副 API 地址", mode: "empty" };
  let parsed;
  try {
    parsed = new URL(cleanUrl);
  } catch {
    return { allowed: false, reason: "当前副 API 地址不是合法的 http(s) 地址", mode: "invalid_url" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { allowed: false, reason: "当前副 API 地址不是合法的 http(s) 地址", mode: "invalid_protocol" };
  }
  const list = Array.isArray(whitelist) ? whitelist.map((x) => String(x || "").trim()).filter(Boolean) : [];
  const urlRules = list.filter((entry) => DOMAIN_OR_URL_ENTRY_RE.test(entry));
  if (urlRules.length > 0) {
    const targetHost = parsed.hostname.toLowerCase();
    const targetOrigin = parsed.origin.toLowerCase();
    const targetHref = parsed.href.toLowerCase();
    const matched = urlRules.some((rule) => {
      const r = rule.toLowerCase();
      if (r.startsWith("http://") || r.startsWith("https://")) {
        return targetHref.startsWith(r) || targetOrigin === r.replace(/\/+$/, "");
      }
      const ruleHost = r.split("/")[0].split(":")[0];
      return targetHost === ruleHost || targetHost.endsWith(`.${ruleHost}`);
    });
    if (!matched) {
      return { allowed: false, reason: "当前中转地址不在原卡副 API 白名单内", mode: "domain_whitelist" };
    }
    return { allowed: true, reason: "", mode: "domain_whitelist" };
  }
  return { allowed: true, reason: "", mode: list.length ? "task_whitelist" : "open" };
}

function createDeskBridge({
  doc = typeof document !== "undefined" ? document : null,
  win = typeof window !== "undefined" ? window : null,
  getStateInfo,
  onToggle,
  getPanelEl,
  debounceMs = 60
} = {}) {
  let bodyObserver = null;
  let deskObserver = null;
  let observedDeskEl = null;
  let resizeBound = false;
  let debounceTimer = null;
  let isMutating = false;
  let panelLifted = false;

  const isDeskVisible = (desk) => {
    if (!desk || desk.isConnected === false) return false;
    try {
      const style = win?.getComputedStyle?.(desk);
      if (style && (style.display === "none" || style.visibility === "hidden")) return false;
    } catch {}
    if (desk.style && (desk.style.display === "none" || desk.style.visibility === "hidden")) return false;
    return true;
  };

  const getDeskZIndex = (desk) => {
    if (!desk) return 2999;
    let parsed = NaN;
    try {
      const cs = win?.getComputedStyle?.(desk);
      if (cs?.zIndex) parsed = parseInt(cs.zIndex, 10);
    } catch {}
    if (!Number.isFinite(parsed) && desk.style?.zIndex) parsed = parseInt(desk.style.zIndex, 10);
    return Number.isFinite(parsed) ? parsed : 2999;
  };

  const removeAllButtons = () => {
    if (!doc?.querySelectorAll) return;
    for (const el of doc.querySelectorAll(`[${DESK_BTN_ATTR}="1"]`)) {
      try {
        el.remove?.();
      } catch {}
    }
  };

  const restorePanelLayer = () => {
    const panel = typeof getPanelEl === "function" ? getPanelEl() : null;
    if (!panel) {
      panelLifted = false;
      return;
    }
    if (panel.style) panel.style.zIndex = "";
    try {
      if (panel.hasAttribute?.("popover")) {
        let isPopOpen = false;
        try {
          isPopOpen = Boolean(panel.matches?.(":popover-open"));
        } catch {}
        if (isPopOpen && typeof panel.hidePopover === "function") panel.hidePopover();
        panel.removeAttribute("popover");
      }
    } catch {}
    panelLifted = false;
  };

  const syncPanelLayer = (desk, info) => {
    const panel = typeof getPanelEl === "function" ? getPanelEl() : null;
    if (!panel) return;
    if (info?.isOpen && desk && isDeskVisible(desk)) {
      const deskZ = getDeskZIndex(desk);
      if (panel.style) panel.style.zIndex = String(Math.max(BASE_PANEL_Z_INDEX, deskZ + 20));
      if (desk.hasAttribute?.("popover") && typeof panel.showPopover === "function") {
        try {
          if (!panel.hasAttribute?.("popover")) panel.setAttribute("popover", "manual");
          let isPopOpen = false;
          try {
            isPopOpen = Boolean(panel.matches?.(":popover-open"));
          } catch {}
          if (!isPopOpen) panel.showPopover();
        } catch {}
      }
      panelLifted = true;
    } else if (panelLifted || (panel.style && panel.style.zIndex) || panel.hasAttribute?.("popover")) {
      restorePanelLayer();
    }
  };

  const disconnectDeskObserver = () => {
    if (deskObserver) {
      try { deskObserver.disconnect(); } catch {}
      deskObserver = null;
    }
    observedDeskEl = null;
  };

  const disconnectBodyObserver = () => {
    if (bodyObserver) {
      try { bodyObserver.disconnect(); } catch {}
      bodyObserver = null;
    }
  };

  const unbindResize = () => {
    if (resizeBound && win?.removeEventListener) {
      try { win.removeEventListener("resize", scheduleSync); } catch {}
      resizeBound = false;
    }
  };

  const teardown = () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    unbindResize();
    disconnectDeskObserver();
    disconnectBodyObserver();
    removeAllButtons();
    restorePanelLayer();
  };

  const scheduleSync = () => {
    if (isMutating) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      sync();
    }, debounceMs);
  };

  const ensureObservers = (desk) => {
    if (!resizeBound && win?.addEventListener) {
      try {
        win.addEventListener("resize", scheduleSync);
        resizeBound = true;
      } catch {}
    }
    const MO = win?.MutationObserver || (typeof MutationObserver !== "undefined" ? MutationObserver : null);
    if (!MO) return;
    if (!bodyObserver && doc?.body) {
      try {
        bodyObserver = new MO(() => scheduleSync());
        bodyObserver.observe(doc.body, { childList: true });
      } catch {
        bodyObserver = null;
      }
    }
    if (desk !== observedDeskEl) {
      disconnectDeskObserver();
      if (desk) {
        try {
          deskObserver = new MO(() => scheduleSync());
          deskObserver.observe(desk, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ["class", "style", "popover"]
          });
          observedDeskEl = desk;
        } catch {
          deskObserver = null;
          observedDeskEl = null;
        }
      }
    }
  };

  const isHeadSqueezed = (head, desk, btn, foldBtn) => {
    if (!head) return false;
    if (Number(head.clientWidth) > 0 && Number(head.scrollWidth) > Number(head.clientWidth) + 2) return true;
    if (typeof head.getBoundingClientRect !== "function") return false;
    try {
      const headRect = head.getBoundingClientRect();
      const deskRect = typeof desk?.getBoundingClientRect === "function" ? desk.getBoundingClientRect() : headRect;
      const btnRect = typeof btn?.getBoundingClientRect === "function" ? btn.getBoundingClientRect() : null;
      const foldRect = typeof foldBtn?.getBoundingClientRect === "function" ? foldBtn.getBoundingClientRect() : null;
      if (foldRect && (foldRect.width > 0 || foldRect.height > 0)) {
        if (deskRect && deskRect.right > 0 && foldRect.right > deskRect.right + 1) return true;
        if (headRect && headRect.right > 0 && foldRect.right > headRect.right + 2) return true;
        if (btnRect && btnRect.height > 0 && Math.abs(foldRect.top - btnRect.top) > Math.max(12, foldRect.height * 0.6)) return true;
        if (headRect && headRect.top > 0 && foldRect.top - headRect.top > 18) return true;
      }
    } catch {}
    return false;
  };

  const renderButtonContent = (btn, info) => {
    const isDormant = Boolean(info?.dormant);
    const isActive = Boolean(info?.active && !isDormant);
    const pending = isActive ? Math.max(0, Math.round(Number(info?.pendingCount) || 0)) : 0;
    const html = isDormant
      ? "活世界 · 休眠"
      : pending > 0
        ? `活世界<span class="nl4-onb-desk-badge">· ${pending}</span>`
        : "活世界";
    if (btn.innerHTML !== html) btn.innerHTML = html;
    btn.title = isDormant
      ? "《旧名之下》建教期休眠中，点击打开面板查看状态"
      : info?.overriddenOff
        ? "当前为普通模式，点击开关活世界面板"
        : "开关 NPC Life · 活世界面板";
    btn.setAttribute("aria-pressed", info?.isOpen ? "true" : "false");
    btn.classList?.toggle?.("is-open", Boolean(info?.isOpen));
  };

  const sync = () => {
    if (!doc || isMutating) return { mounted: false, floating: false };
    const info = (typeof getStateInfo === "function" ? getStateInfo() : null) || { detected: false };
    if (!info.detected) {
      teardown();
      return { mounted: false, floating: false, reason: "not_detected" };
    }
    const desk = doc.getElementById?.("onb-desk") || null;
    ensureObservers(desk);
    if (!desk || !isDeskVisible(desk)) {
      isMutating = true;
      try {
        removeAllButtons();
        restorePanelLayer();
      } finally {
        isMutating = false;
      }
      return { mounted: false, floating: false, reason: "desk_hidden" };
    }

    const ond = desk.querySelector?.(".ond") || null;
    const isTall = Boolean(ond?.classList?.contains?.("ond--tall"));
    const isNarrow = Number.isFinite(Number(win?.innerWidth)) && Number(win.innerWidth) > 0 && Number(win.innerWidth) <= 768;
    const head = desk.querySelector?.(".ond-head") || null;
    const anchor = head ? head.querySelector?.(".ond-head-sub") || head.querySelector?.(".ond-head-fold") || null : null;
    const foldBtn = head ? head.querySelector?.(".ond-head-fold") || null : null;

    isMutating = true;
    try {
      const existingList = Array.from(doc.querySelectorAll?.(`[${DESK_BTN_ATTR}="1"]`) || []);
      let btn = existingList[0] || null;
      for (let i = 1; i < existingList.length; i++) {
        try { existingList[i].remove?.(); } catch {}
      }
      if (!btn) {
        btn = doc.createElement("button");
        btn.type = "button";
        btn.setAttribute(DESK_BTN_ATTR, "1");
        btn.className = "nl4-onb-desk-btn";
        btn.addEventListener("click", (e) => {
          e?.stopPropagation?.();
          e?.preventDefault?.();
          onToggle?.();
        });
      }
      renderButtonContent(btn, info);
      let useFloating = !head;
      if (head) {
        btn.classList?.toggle?.("nl4-onb-desk-btn--floating", false);
        btn.classList?.toggle?.("nl4-onb-desk-btn--compact", isTall || isNarrow);
        if (anchor && anchor.parentNode === head) {
          if (btn.parentNode !== head || btn.nextSibling !== anchor) head.insertBefore(btn, anchor);
        } else if (btn.parentNode !== head) {
          head.appendChild(btn);
        }
        if (isHeadSqueezed(head, desk, btn, foldBtn)) useFloating = true;
      }
      if (useFloating) {
        const floatHost = ond || desk;
        btn.classList?.toggle?.("nl4-onb-desk-btn--compact", false);
        btn.classList?.toggle?.("nl4-onb-desk-btn--floating", true);
        if (btn.parentNode !== floatHost) floatHost.appendChild(btn);
      }
      syncPanelLayer(desk, info);
      return { mounted: true, floating: useFloating, squeezedFallback: Boolean(head && useFloating) };
    } finally {
      isMutating = false;
    }
  };

  return {
    sync,
    scheduleSync,
    teardown,
    isObserving: () => Boolean(bodyObserver || deskObserver || resizeBound),
    isPanelLifted: () => panelLifted
  };
}

export default function createPack(sdk = {}) {
  let deskBridge = null;
  let injectedStyleEl = null;

  const ensureStyle = () => {
    if (typeof document === "undefined" || !document.head) return;
    const exist = document.getElementById(STYLE_EL_ID);
    if (exist) {
      injectedStyleEl = exist;
      return;
    }
    const st = document.createElement("style");
    st.id = STYLE_EL_ID;
    st.textContent = PACK_CSS;
    document.head.appendChild(st);
    injectedStyleEl = st;
  };

  const removeStyle = () => {
    try {
      injectedStyleEl?.remove?.();
      if (typeof document !== "undefined") document.getElementById(STYLE_EL_ID)?.remove?.();
    } catch {}
    injectedStyleEl = null;
  };

  const getPerspectivesFromSdk = (activeSdk) => {
    const data = activeSdk?.getPackData?.(PACK_ID);
    return normalizeExternalPerspectives(data?.externalPerspectives);
  };

  const applyExternalPerspectivesUpdate = (targetSdk, rawUpdate, snapshot, { floorId = 0, inSceneNames = [] } = {}) => {
    const prevAll = targetSdk?.getPackData?.(PACK_ID);
    const current = normalizeExternalPerspectives(prevAll?.externalPerspectives);
    const defaults = createDefaultExternalPerspectives();
    const alertTier = snapshot?.alertTier || "无人在意";
    const alertRank = resolveAlertRank(alertTier);
    const alertAlmost = Boolean(snapshot?.alertAlmost);
    const inSceneSet = new Set(Array.isArray(inSceneNames) ? inSceneNames : []);
    const src = rawUpdate && typeof rawUpdate === "object" ? rawUpdate : null;
    let changed = false;

    const mergeSlot = (key, { allow, sanitizeFn = null }) => {
      if (!allow) {
        const prev = current[key];
        const lockedStatus = defaults[key].status;
        if (prev.status !== lockedStatus || prev.view !== "") {
          current[key] = { ...prev, label: defaults[key].label, status: lockedStatus, view: "" };
          changed = true;
        }
        return;
      }
      const patch = src?.[key];
      if (!patch || typeof patch !== "object") return;
      const nextNamed = patch.namedRef !== undefined ? String(patch.namedRef || "").trim().slice(0, 24) : current[key].namedRef;
      let nextStatus = patch.status !== undefined ? String(patch.status || "").trim().slice(0, 20) : current[key].status;
      let nextView = patch.view !== undefined ? String(patch.view || "").trim().slice(0, 180) : current[key].view;
      if (sanitizeFn) {
        nextStatus = sanitizeFn(nextStatus);
        nextView = sanitizeFn(nextView);
      }
      if (!nextStatus) nextStatus = current[key].status || defaults[key].status;
      if (
        nextNamed !== current[key].namedRef ||
        nextStatus !== current[key].status ||
        nextView !== current[key].view
      ) {
        current[key] = { label: defaults[key].label, namedRef: nextNamed, status: nextStatus, view: nextView };
        changed = true;
      }
    };

    const invCandidateRef = String(src?.investigator?.namedRef || current.investigator.namedRef || "").trim();
    const investigatorAtTable = Boolean(invCandidateRef && inSceneSet.has(invCandidateRef));
    const allowReporter = alertRank >= 2;
    const allowInvestigator = alertRank >= 3 || (alertRank === 2 && (alertAlmost || investigatorAtTable));

    mergeSlot("landlord", {
      allow: true,
      sanitizeFn: alertRank === 0 ? (t) => String(t || "").replace(/(调查|报警|举报|查封|取缔|邪教)/g, "日常留意") : null
    });
    mergeSlot("reporter", { allow: allowReporter });
    mergeSlot("investigator", { allow: allowInvestigator, sanitizeFn: sanitizeOfficialView });

    if (changed) {
      current.updatedFloor = Number.isSafeInteger(Number(floorId)) && Number(floorId) >= 0 ? Number(floorId) : current.updatedFloor;
    }
    const nextPackData = { ...(prevAll && typeof prevAll === "object" ? prevAll : {}), externalPerspectives: current };
    targetSdk?.setPackData?.(PACK_ID, nextPackData);
    return { changed, alertRank, alertTier, allowReporter, allowInvestigator, externalPerspectives: current };
  };

  const readHostSubApiStatus = (context = {}, pluginSettings = null) => {
    const hostWin = resolveHostWindow(context);
    const subApi = safeGetSubApiBridge(hostWin);
    if (!subApi) {
      return {
        available: false,
        hostConfigured: false,
        showSyncButton: false,
        whitelistAllowed: false,
        whitelistReason: "",
        hasCustomHeadersNote: false
      };
    }
    const hostCfg = safeReadHostSubApiConfig(hostWin);
    const hostConfigured = Boolean(hostCfg?.on && hostCfg?.url);
    const canSave = typeof subApi.saveSubApi === "function";
    const api = pluginSettings?.api || {};
    const cleanUrl = String(api.apiurl || "").trim();
    const cleanKey = String(api.key || "").trim();
    const cleanModel = String(api.model || "").trim();
    const pluginReady = Boolean(cleanUrl && cleanKey && cleanModel);
    const wl = pluginReady ? validateHostSubApiWhitelist(cleanUrl, subApi["白名单"]) : { allowed: false, reason: "" };
    return {
      available: true,
      hostConfigured,
      showSyncButton: Boolean(canSave && !hostConfigured && pluginReady),
      whitelistAllowed: wl.allowed,
      whitelistReason: wl.reason,
      hasCustomHeadersNote: Boolean(String(api.customHeaders || "").trim())
    };
  };

  const syncPluginSubApiToHost = (context = {}, pluginSettings = null) => {
    const hostWin = resolveHostWindow(context);
    const status = readHostSubApiStatus(context, pluginSettings);
    if (!status.available) return { ok: false, error: "未检测到原卡副 API 接口（OldNamesFounding.subApi）" };
    if (status.hostConfigured) return { ok: false, alreadyConfigured: true, error: "原卡副 API 已开启，已保持原配置不动" };
    const subApi = safeGetSubApiBridge(hostWin);
    if (typeof subApi?.saveSubApi !== "function") return { ok: false, error: "原卡未暴露 saveSubApi 写入方法" };
    const api = pluginSettings?.api || {};
    const url = String(api.apiurl || "").trim();
    const key = String(api.key || "").trim();
    const model = String(api.model || "").trim();
    if (!url || !key || !model) return { ok: false, error: "请先在本插件「接口」页填全地址、Key 和模型名称" };
    const wl = validateHostSubApiWhitelist(url, subApi["白名单"]);
    if (!wl.allowed) return { ok: false, whitelistBlocked: true, error: wl.reason || "当前中转地址不在原卡副 API 白名单内" };
    try {
      const saved = subApi.saveSubApi({ on: true, url, key, model });
      const verified = safeReadHostSubApiConfig(hostWin) || saved;
      if (!verified?.on || !verified?.url) return { ok: false, error: "写入原卡副 API 后回读未生效" };
      return { ok: true, config: verified, hasCustomHeadersNote: status.hasCustomHeadersNote };
    } catch (err) {
      return { ok: false, error: String(err?.message || err) };
    }
  };

  const isToggleOn = (toggleId, explicitMap = null, targetSdk = sdk) => {
    if (explicitMap && typeof explicitMap[toggleId] === "boolean") return explicitMap[toggleId];
    if (typeof targetSdk?.isFeatureEnabled === "function") return Boolean(targetSdk.isFeatureEnabled(toggleId, true));
    return true;
  };

  const pack = {
    id: PACK_ID,
    name: "《旧名之下》门内生态模式",
    shortName: "旧名之下",
    type: "pack",
    version: "1.8.4",
    compatVersion: "v1.8.3",
    v3Compat: true,
    dormantReason: "等待完成《立教之书》后自动激活",

    lockedSlots: {
      event_intensity: {
        reason: "原卡红线锁定：禁止越权触发 L3 变故、改动数值或让信徒死亡/离教。",
        text: "保持门内日常与中低烈度暗流推进；禁止制造超出原卡节奏的 L3 巨变，禁止擅自改动人数/资金/警惕/名声/债务，禁止写信徒离教或死亡。"
      },
      canon_guard: {
        reason: "原卡红线锁定：禁止冒充“祂”现身、私造神迹、直念机制词或模仿原卡标签。",
        text: "严禁冒充“祂”现身或私造神迹；严禁在正文或对白直念原卡机制词（渗透、向背、离心、掂量、狂热等档位名）；严禁输出或模仿原卡系统标签。"
      }
    },

    featureToggles: [
      {
        id: "deskButton",
        label: "桌面「活世界」快捷按钮",
        desc: "在《旧名之下》展开的桌面右上角挂载快捷开关按钮",
        defaultEnabled: true
      },
      {
        id: "externalPerspectives",
        label: "外界视线三栏看板",
        desc: "随原卡警惕档增量推演并展示房东/记者/调查者视角",
        defaultEnabled: true
      },
      {
        id: "autoRosterSync",
        label: "自动同步原卡在册名册",
        desc: "自动将原卡在册信徒建档，并在离教时可逆归档暂停",
        defaultEnabled: true
      },
      {
        id: "innerSectDesire",
        label: "门内专属欲念事件引导",
        desc: "关闭后保留门内暗流与红线，仅不再引导教团专属欲念事件",
        defaultEnabled: true
      }
    ],

    featureOverrides: {
      disableWorldbookIndex: true,
      disableL3: true,
      disableHighRiskNsfw: true,
      disableSleepIntercept: true,
      disableOvernightBackfill: true,
      allowedDesireTriggerWindows: ["standard", "location_bust", "sealed_ambush"],
      suppressStaticRosterInjection: true,
      compactContextCharCap: 900,
      outsiderAutoDesireStrict: true,
      narrowTrendsToInnerSect: true
    },

    extraCleanPatterns: CLEAN_PATTERNS,
    darkSideTags: DARK_SIDE_TAGS,
    validateHostSubApiWhitelist,
    readHostSubApiStatus,
    syncPluginSubApiToHost,
    applyExternalPerspectivesUpdate,
    createDeskBridge,
    DESK_BTN_ATTR,

    detect(context = {}) {
      const hostWin = resolveHostWindow(context);
      if (typeof hostWin?.OldNamesM1?.view === "function") return true;
      const charName = String(context?.charName || "");
      if (charName.includes(HOST_CARD_KEYWORD)) return true;
      const bookNames = Array.isArray(context?.bookNames) ? context.bookNames : [];
      return bookNames.some((b) => String(b || "").includes(HOST_CARD_KEYWORD));
    },

    isDormant(context = {}) {
      const view = safeCallView(resolveHostWindow(context));
      if (!view) return false;
      return view["已立教"] === false;
    },

    readHostSnapshot(context = {}) {
      const hostWin = resolveHostWindow(context);
      const view = safeCallView(hostWin);
      const founding = safeCallFounding(hostWin);
      if (!view && !founding) {
        return {
          available: false,
          founded: true,
          time: "",
          zealTier: "",
          alertTier: "无人在意",
          alertAlmost: false,
          infiltrationTier: "",
          reputation: "",
          emblem: "",
          mouthpieceStrategy: "",
          conflicts: [],
          dispute: "",
          roster: [],
          explicitAllowed: true,
          hostSubApiActive: false
        };
      }
      const rawRoster = Array.isArray(view?.["名册"]) ? view["名册"] : [];
      const roster = rawRoster
        .map((m) => {
          if (!m || typeof m !== "object") return null;
          const name = String(m["姓名"] || m.name || "").trim();
          if (!name) return null;
          return {
            name,
            active: m["在"] !== false && m.active !== false,
            standing: String(m["向背"] || m.standing || "").trim().slice(0, 20),
            topPriority: String(m["最重要"] || m.topPriority || "").trim().slice(0, 40)
          };
        })
        .filter(Boolean);
      const rawConflicts = Array.isArray(view?.["矛盾"]) ? view["矛盾"] : view?.["矛盾"] ? [view["矛盾"]] : [];
      const conflicts = rawConflicts
        .map((c) => (typeof c === "string" ? c.trim() : String(c?.["说明"] || c?.["标题"] || c?.title || "").trim()))
        .filter(Boolean)
        .slice(0, 6);
      const rawDispute = view?.["争执"];
      const dispute =
        typeof rawDispute === "string"
          ? rawDispute.trim()
          : rawDispute && typeof rawDispute === "object"
            ? String(rawDispute["状态"] || rawDispute["内容"] || rawDispute["主题"] || (rawDispute["有"] ? "存在门内争执" : "")).trim()
            : "";
      const hostSubApiCfg = safeReadHostSubApiConfig(hostWin);
      return {
        available: Boolean(view),
        founded: view?.["已立教"] !== false,
        time: String(view?.["时间"] || "").trim(),
        zealTier: String(view?.["狂热"]?.["档"] || "").trim(),
        alertTier: String(view?.["警惕"]?.["档"] || "").trim() || "无人在意",
        alertAlmost: Boolean(view?.["警惕"]?.["快到"]),
        infiltrationTier: String(view?.["渗透"]?.["档"] || "").trim(),
        reputation: String(view?.["名声"] ?? "").trim(),
        emblem: String(view?.["圣徽"] || "").trim(),
        mouthpieceStrategy: String(view?.["喉舌"]?.["策略"] || "").trim(),
        conflicts,
        dispute,
        roster,
        explicitAllowed: resolveExplicitAllowed(founding, view),
        hostSubApiActive: Boolean(hostSubApiCfg?.on && hostSubApiCfg?.url)
      };
    },

    syncHostRosterToState(chatState, snapshot, { floorId = -1, featureToggles = null } = {}) {
      if (!isToggleOn("autoRosterSync", featureToggles, sdk)) {
        return { synced: 0, archived: 0, restored: 0, skipped: true, floorId };
      }
      if (!chatState || typeof chatState !== "object") return { synced: 0, archived: 0, restored: 0 };
      if (!chatState.npcs || typeof chatState.npcs !== "object") chatState.npcs = {};
      const roster = Array.isArray(snapshot?.roster) ? snapshot.roster : [];
      const rosterNameSet = new Set(roster.map((r) => r.name));
      let synced = 0;
      let archived = 0;
      let restored = 0;
      for (const m of roster) {
        if (!m?.name) continue;
        let card = chatState.npcs[m.name];
        if (m.active) {
          if (!card) {
            card = makeBlankMemberCard({
              affiliationTag: "在册信徒",
              hostStanding: m.standing || "",
              身份锚点: m.topPriority ? `在册门人；平日最在意：${m.topPriority}` : "在册门人",
              tracked: true,
              archivedByPack: false
            });
            chatState.npcs[m.name] = card;
            synced++;
          } else {
            if (card.archivedByPack === true) {
              card.tracked = true;
              card.archivedByPack = false;
              restored++;
            }
            card.affiliationTag = "在册信徒";
            card.hostStanding = m.standing || card.hostStanding || "";
            synced++;
          }
        } else if (card) {
          card.affiliationTag = "在册信徒";
          card.hostStanding = m.standing || "已离教";
          if (card.tracked !== false || !card.archivedByPack) {
            card.tracked = false;
            card.archivedByPack = true;
            archived++;
          }
        }
      }
      if (roster.length > 0) {
        for (const [nm, card] of Object.entries(chatState.npcs)) {
          if (!card || rosterNameSet.has(nm)) continue;
          if (!card.affiliationTag) card.affiliationTag = "门外人";
        }
      }
      return { synced, archived, restored, floorId };
    },

    buildDirectorPromptAddon(snapshot = {}, opts = {}) {
      const alertTier = snapshot?.alertTier || "无人在意";
      const explicitOff = snapshot?.explicitAllowed === false;
      const desireOn = isToggleOn("innerSectDesire", opts?.featureToggles, sdk);
      const lines = [
        "- [《旧名之下》专属红线] 严禁改动人数/资金/警惕/名声/债务，严禁写信徒离教或死亡，严禁冒充“祂”现身或私造神迹，严禁在正文或对白直念原卡机制词（渗透、向背、离心、掂量、狂热等档位名），严禁输出或模仿原卡系统标签。",
        `- [门内暗流 L1/L2] 仅围绕信徒两两关系演进：死忠派暗中盯防离心派、守原文派私下串联施压、老元老排挤新人、替教主私下遮掩小疏漏、因外界风声（警惕:${alertTier}）或内部疑心私下串供/互相猜疑。`
      ];
      if (desireOn) {
        lines.push(
          explicitOff
            ? "- [教团欲念事件（纯心理降级 · 涉性已关）] 仅使用 standard/location_bust/sealed_ambush，严禁写肉体情欲或露骨性描写！改为纯心理执念、独占欲、守规与越界的暗中拉扯（solo=偷留私物/整理圣坛独处执念；clash=偏厅借教规争宠；coop=一人挡外客一人靠近试探；overpower=密室“叫来谈话”锁门以教条施压控场）。"
            : "- [教团欲念事件] 仅使用 standard/location_bust/sealed_ambush（禁 sleep_intercept/过夜倒补）。结合戒律与教主权威制造反差：solo=整理圣坛/呈送账本偷触教主私物宣泄；clash=守原文严厉派与热切派偏厅撞车拿教规压人争宠；coop=两位心腹一人挡外客一人贴身越界；overpower=密室独处/“叫来谈话”借“验证教条/赐罚”锁门联手控场。"
        );
      }
      lines.push(`- [专属暗面词条参考] ${DARK_SIDE_TAGS.join("、")}。`);
      if (snapshot?.hostSubApiActive) {
        lines.push("- [防撞戏避让] 检测到原卡副 API 已开启（同城外教生成活跃）：请降低外部竞争教团摩擦的推演权重，专注门内暗流与外界视线。");
      }
      return lines.join("\n");
    },

    buildUpdatePromptAddon(snapshot = {}, opts = {}) {
      if (!snapshot) return "";
      if (!isToggleOn("externalPerspectives", opts?.featureToggles, sdk)) return "";
      const statusParts = [];
      if (snapshot.time) statusParts.push(`时间=${snapshot.time}`);
      if (snapshot.zealTier) statusParts.push(`狂热=${snapshot.zealTier}`);
      if (snapshot.alertTier) statusParts.push(`警惕=${snapshot.alertTier}${snapshot.alertAlmost ? "(快到下一档)" : ""}`);
      if (snapshot.infiltrationTier) statusParts.push(`渗透=${snapshot.infiltrationTier}`);
      if (snapshot.reputation) statusParts.push(`名声=${snapshot.reputation}`);
      if (snapshot.emblem) statusParts.push(`圣徽=${snapshot.emblem}`);
      if (snapshot.mouthpieceStrategy) statusParts.push(`喉舌=${snapshot.mouthpieceStrategy}`);
      if (snapshot.dispute) statusParts.push(`争执=${snapshot.dispute}`);
      if (Array.isArray(snapshot.conflicts) && snapshot.conflicts.length) statusParts.push(`矛盾=${snapshot.conflicts.slice(0, 3).join("/")}`);
      const alertRank = resolveAlertRank(snapshot.alertTier);
      const gateNote =
        alertRank === 0
          ? "当前警惕=无人在意：仅允许房东保持日常租客印象；记者与调查者必须保持“无关注/未入视野”，严禁编造已展开调查。"
          : alertRank === 1
            ? "当前警惕=邻里议论：可更新房东/物业/街坊疑心与吐槽；记者与调查者仍不得越界。"
            : alertRank === 2
              ? `当前警惕=媒体关注：可更新房东与记者视角；调查者${snapshot.alertAlmost ? "因警惕快到下一档可轻微留意" : "仍未正式介入（除非正文已在桌）"}。`
              : "当前警惕=官方调查/取缔：可更新三方视角，但调查者严守最轻度官方尺度（仅材料登记、合规疑点、复查进度，禁写搜查/抓捕/查封/罚款/定性）。";
      return [
        "【《旧名之下》只读状态与外界视线增量回写（可选，无变化省略）】",
        statusParts.length ? `原卡只读状态：${statusParts.join(" | ")}` : "",
        gateNote,
        `若局势变化或出现对应外人互动，请在 JSON 顶层按需返回："externalPerspectives":{"landlord":{"namedRef":"","status":"","view":""},"reporter":{"namedRef":"","status":"","view":""},"investigator":{"namedRef":"","status":"","view":""}}（有具名人物优先填 namedRef 并用其口吻写 1~2 句直观内心看法）。`
      ].filter(Boolean).join("\n");
    },

    onAfterUpdate(workingState, parsed, ctx = {}) {
      if (ctx?.dreamMode) return;
      const runSdk = ctx?.sdk || sdk;
      if (!isToggleOn("externalPerspectives", ctx?.featureToggles, runSdk)) return;
      const snap = ctx?.snapshot || pack.readHostSnapshot(ctx?.envCtx || {});
      return applyExternalPerspectivesUpdate(runSdk, parsed?.externalPerspectives, snap, {
        floorId: ctx?.floorId ?? 0,
        inSceneNames: ctx?.inSceneNames || []
      });
    },

    renderLiveWidgets(container, widgetSdk = sdk) {
      if (!container) return;
      ensureStyle();
      const showExtPersp = isToggleOn("externalPerspectives", null, widgetSdk);
      const ep = getPerspectivesFromSdk(widgetSdk);
      const envCtx = widgetSdk?.getEnvContext?.() || {};
      const pluginSettings = widgetSdk?.getSettings?.() || {};
      const subSt = readHostSubApiStatus(envCtx, pluginSettings);
      if (!showExtPersp && !subSt.showSyncButton) {
        container.innerHTML = "";
        if (container.style) container.style.display = "none";
        return;
      }
      if (container.style) container.style.display = "";
      const subRowHtml = subSt.showSyncButton
        ? subSt.whitelistAllowed
          ? `<button type="button" class="nl4-btn nl4-btn-sm nl4-btn-primary" data-on-act="sync-subapi" title="${escHtml(subSt.hasCustomHeadersNote ? "仅同步地址/Key/模型（原卡不支持自定义请求头）" : "将本插件副 API 写入原卡并开启")}">同步副 API 给《旧名之下》</button>`
          : `<button type="button" class="nl4-btn nl4-btn-sm" disabled title="${escHtml(subSt.whitelistReason)}">同步副 API 给《旧名之下》</button><span class="nl4-muted" style="font-size:11px">${escHtml(subSt.whitelistReason)}</span>`
        : "";
      if (!showExtPersp) {
        container.innerHTML = `<div class="nl4-box"><div class="nl4-card-head"><span class="nl4-muted" style="font-size:12px">已关闭「外界视线三栏看板」</span><div class="nl4-row-gap">${subRowHtml}</div></div></div>`;
      } else {
        const cols = [
          { title: "房东 / 物业街坊", slot: ep.landlord },
          { title: "记者 / 外界舆论", slot: ep.reporter },
          { title: "调查者 / 公职经办", slot: ep.investigator }
        ];
        container.innerHTML = `<details class="nl4-box" open data-details-id="old-names-ext-persp">
        <summary class="nl4-card-head" style="cursor:pointer;list-style:none">
          <h3 class="nl4-h3">👁️ 外界视线（随原卡警惕档锁边界）</h3>
          <div class="nl4-row-gap">
            ${subRowHtml}
            ${ep.updatedFloor > 0 ? `<span class="nl4-muted" style="font-size:11px">#${ep.updatedFloor} 更新</span>` : ""}
            <button type="button" class="nl4-btn nl4-btn-sm" data-on-act="reset-ep">清空重置</button>
          </div>
        </summary>
        <div class="nl4-ext-persp-grid">
          ${cols
            .map(
              (c) => `<div class="nl4-ext-persp-card">
                <div class="nl4-card-head">
                  <b style="font-size:12px">${escHtml(c.title)}</b>
                  <span class="nl4-badge">${escHtml(c.slot?.status || "—")}</span>
                </div>
                ${c.slot?.namedRef ? `<div class="nl4-muted" style="font-size:11px;margin-top:3px">具名：${escHtml(c.slot.namedRef)}</div>` : ""}
                <div style="font-size:12px;margin-top:4px;line-height:1.45">${c.slot?.view ? escHtml(c.slot.view) : '<span class="nl4-muted">暂无额外动静</span>'}</div>
              </div>`
            )
            .join("")}
        </div>
      </details>`;
      }
      container.onclick = (e) => {
        const btn = e.target?.closest?.("[data-on-act]");
        if (!btn) return;
        e.preventDefault?.();
        e.stopPropagation?.();
        const act = btn.dataset.onAct;
        if (act === "reset-ep") {
          const prev = widgetSdk?.getPackData?.(PACK_ID) || {};
          widgetSdk?.setPackData?.(PACK_ID, { ...prev, externalPerspectives: createDefaultExternalPerspectives() });
          widgetSdk?.notify?.("info", "已清空重置外界视线看板");
        } else if (act === "sync-subapi") {
          const res = syncPluginSubApiToHost(widgetSdk?.getEnvContext?.() || {}, widgetSdk?.getSettings?.() || {});
          if (res?.ok) {
            widgetSdk?.notify?.(
              "success",
              res.hasCustomHeadersNote
                ? "已同步副 API 给《旧名之下》并启用（注：自定义请求头不会写入原卡）"
                : "已同步副 API 给《旧名之下》并启用"
            );
            widgetSdk?.emitChange?.();
          } else {
            widgetSdk?.notify?.("warn", res?.error || "同步副 API 失败");
          }
        }
      };
    },

    onFeatureTogglesChanged(values, toggleSdk = sdk) {
      if (!isToggleOn("deskButton", values, toggleSdk)) {
        try { deskBridge?.teardown?.(); } catch {}
        deskBridge = null;
      } else {
        pack.onMount(toggleSdk);
      }
    },

    onMount(mountSdk = sdk) {
      if (!isToggleOn("deskButton", null, mountSdk)) {
        try { deskBridge?.teardown?.(); } catch {}
        deskBridge = null;
        return;
      }
      ensureStyle();
      if (deskBridge) {
        deskBridge.sync();
        return;
      }
      if (typeof document === "undefined") return;
      deskBridge = createDeskBridge({
        doc: document,
        win: typeof window !== "undefined" ? window : null,
        getStateInfo: () => {
          const ws = mountSdk?.getWorkshopStatus?.();
          if (!ws || ws.id !== PACK_ID) {
            return { detected: false, active: false, dormant: false, overriddenOff: false, isOpen: false, pendingCount: 0 };
          }
          const cs = mountSdk?.getChatState?.();
          const trends = Array.isArray(cs?.world?.trends) ? cs.world.trends : [];
          const pendingCount = ws.active && !ws.dormant
            ? trends.filter((t) => t && t.status === "active" && !t.mutedInMainChat).length
            : 0;
          return {
            detected: true,
            active: Boolean(ws.active),
            dormant: Boolean(ws.dormant),
            overriddenOff: Boolean(ws.overriddenOff),
            isOpen: Boolean(mountSdk?.isPanelOpen?.()),
            pendingCount
          };
        },
        onToggle: () => mountSdk?.togglePanel?.(),
        getPanelEl: () => mountSdk?.getPanelEl?.() || null
      });
      deskBridge.sync();
    },

    onSyncDom() {
      if (!isToggleOn("deskButton", null, sdk)) {
        try { deskBridge?.teardown?.(); } catch {}
        deskBridge = null;
        return;
      }
      deskBridge?.sync?.();
    },

    onUnmount() {
      try { deskBridge?.teardown?.(); } catch {}
      deskBridge = null;
      removeStyle();
    }
  };

  return pack;
}
