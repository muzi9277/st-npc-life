/**
 * Generic Dynamic Card Pack Registry (zero card-specific hardcoding in core!).
 * External single-file packs export `export default function createPack(sdk) { ... }`
 * and are dynamically imported via Blob URL (with UTF-8 data-URL fallback for Node test runtimes).
 */

const loadedPackEntries = new Map(); // id -> { id, codeHash, displayName, pack, sourceUrl }

function hashCodeFast(str) {
  const s = String(str || "");
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function toDataModuleUrl(code) {
  const src = String(code || "");
  if (typeof TextEncoder !== "undefined" && typeof btoa === "function") {
    const bytes = new TextEncoder().encode(src);
    let bin = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return `data:text/javascript;base64,${btoa(bin)}`;
  }
  if (typeof Buffer !== "undefined") {
    return `data:text/javascript;base64,${Buffer.from(src, "utf8").toString("base64")}`;
  }
  return `data:text/javascript;charset=utf-8,${encodeURIComponent(src)}`;
}

/**
 * Dynamically import an external single-file ES module card pack from JS source code.
 * Uses Blob URL in browsers (immediately revoked after import) with data-URL fallback in Node.
 */
export async function loadPackModuleFromCode(code, sdk = {}) {
  const source = String(code || "").trim();
  if (!source) throw new Error("卡包脚本内容为空");
  let mod = null;
  let blobUrl = "";
  const canUseBlobUrl =
    typeof Blob !== "undefined" &&
    typeof URL !== "undefined" &&
    typeof URL.createObjectURL === "function" &&
    typeof URL.revokeObjectURL === "function";

  if (canUseBlobUrl) {
    try {
      const blob = new Blob([source], { type: "text/javascript" });
      blobUrl = URL.createObjectURL(blob);
      mod = await import(blobUrl);
    } catch (blobErr) {
      // Node.js runtimes do not support dynamic import() of blob: URLs; fall back to UTF-8 data: URL
      if (typeof process !== "undefined" && process.versions?.node) {
        mod = await import(toDataModuleUrl(source));
      } else {
        throw blobErr;
      }
    } finally {
      if (blobUrl) {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {}
      }
    }
  } else {
    mod = await import(toDataModuleUrl(source));
  }

  const factory = mod?.default;
  if (typeof factory !== "function") {
    throw new Error("外挂卡包必须提供 `export default function createPack(sdk)` 默认导出");
  }
  const instance = factory(sdk);
  if (!instance || typeof instance !== "object" || !instance.id || typeof instance.detect !== "function") {
    throw new Error("外挂卡包返回值缺少必要字段（id / detect）");
  }
  return instance;
}

/**
 * Normalize a pack's `lockedSlots` declaration into `{ [slotId]: { slotId, reason, text } }`.
 * Accepts either an object map `{ slotId: { reason, text } | string | true }` or an array of slot IDs.
 */
export function normalizePackLockedSlots(pack) {
  const out = {};
  const raw = pack?.lockedSlots;
  if (!raw) return out;
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const id = String(item || "").trim();
      if (!id) continue;
      out[id] = { slotId: id, reason: "由当前联动包红线锁定", text: "" };
    }
    return out;
  }
  if (typeof raw === "object") {
    for (const [rawId, val] of Object.entries(raw)) {
      const id = String(rawId || "").trim();
      if (!id || !val) continue;
      if (val === true) {
        out[id] = { slotId: id, reason: "由当前联动包红线锁定", text: "" };
      } else if (typeof val === "string") {
        out[id] = { slotId: id, reason: val.trim().slice(0, 160) || "由当前联动包红线锁定", text: "" };
      } else if (typeof val === "object") {
        out[id] = {
          slotId: id,
          reason: String(val.reason || val.help || "由当前联动包红线锁定").trim().slice(0, 160),
          text: String(val.text || "").trim().slice(0, 320)
        };
      }
    }
  }
  return out;
}

/**
 * Resolve a pack's declared `featureToggles` against saved boolean preferences.
 */
export function resolvePackFeatureToggles(pack, savedValues = {}) {
  const rawList = Array.isArray(pack?.featureToggles) ? pack.featureToggles : [];
  const saved = savedValues && typeof savedValues === "object" ? savedValues : {};
  const items = [];
  const values = {};
  const seen = new Set();
  for (const raw of rawList) {
    if (!raw || typeof raw !== "object") continue;
    const id = String(raw.id || "").trim().slice(0, 48);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const defaultEnabled = raw.defaultEnabled !== false;
    const enabled = typeof saved[id] === "boolean" ? saved[id] : defaultEnabled;
    const item = {
      id,
      label: String(raw.label || id).trim().slice(0, 40),
      desc: String(raw.desc || "").trim().slice(0, 120),
      defaultEnabled,
      enabled,
      overrideKey: String(raw.overrideKey || "").trim().slice(0, 48),
      invertOverride: Boolean(raw.invertOverride)
    };
    items.push(item);
    values[id] = enabled;
  }
  return { items, values };
}

function shallowEqualBoolMap(a, b) {
  const ak = Object.keys(a || {});
  const bk = Object.keys(b || {});
  if (ak.length !== bk.length) return false;
  return ak.every((k) => Boolean(a[k]) === Boolean(b[k]));
}

/**
 * Hot-sync installed workshop packs against the live registry.
 * Unmounts disabled/removed/updated packs cleanly so changes apply with zero page reload.
 */
export async function syncLoadedWorkshopPacks(installedPacks = [], sdkFactory = () => ({})) {
  const desired = Array.isArray(installedPacks) ? installedPacks.filter((p) => p && p.enabled !== false && p.code) : [];
  const desiredIds = new Set(desired.map((p) => String(p.id)));
  const errors = [];

  for (const [id, entry] of Array.from(loadedPackEntries.entries())) {
    if (!desiredIds.has(id)) {
      try {
        entry.pack?.onUnmount?.();
      } catch {}
      loadedPackEntries.delete(id);
    }
  }

  for (const meta of desired) {
    const id = String(meta.id);
    const nextHash = hashCodeFast(meta.code);
    const nextToggles = meta.featureToggles && typeof meta.featureToggles === "object" ? { ...meta.featureToggles } : {};
    const prev = loadedPackEntries.get(id);
    if (prev && prev.codeHash === nextHash) {
      if (meta.name) prev.displayName = String(meta.name);
      const prevToggleResolved = resolvePackFeatureToggles(prev.pack, prev.featureToggles).values;
      const nextToggleResolved = resolvePackFeatureToggles(prev.pack, nextToggles).values;
      prev.featureToggles = nextToggles;
      if (!shallowEqualBoolMap(prevToggleResolved, nextToggleResolved)) {
        try {
          prev.pack?.onFeatureTogglesChanged?.(nextToggleResolved, sdkFactory(id));
        } catch {}
      }
      continue;
    }
    if (prev) {
      try {
        prev.pack?.onUnmount?.();
      } catch {}
      loadedPackEntries.delete(id);
    }
    try {
      const sdk = sdkFactory(id);
      const pack = await loadPackModuleFromCode(meta.code, sdk);
      const finalId = String(pack.id || id);
      if (finalId !== id && loadedPackEntries.has(finalId)) {
        try {
          loadedPackEntries.get(finalId).pack?.onUnmount?.();
        } catch {}
      }
      loadedPackEntries.set(finalId, {
        id: finalId,
        codeHash: nextHash,
        displayName: String(meta.name || pack.name || finalId),
        pack,
        featureToggles: nextToggles,
        sourceUrl: String(meta.sourceUrl || "")
      });
    } catch (err) {
      errors.push({ id, error: String(err?.message || err) });
    }
  }

  return {
    loadedCount: loadedPackEntries.size,
    errors
  };
}

export function getLoadedPacks() {
  return Array.from(loadedPackEntries.values()).map((e) => ({
    ...e,
    effectiveName: e.displayName || e.pack?.name || e.id
  }));
}

export function getLoadedPackById(id) {
  return loadedPackEntries.get(String(id || ""))?.pack || null;
}

export function clearLoadedPacks() {
  for (const entry of loadedPackEntries.values()) {
    try {
      entry.pack?.onUnmount?.();
    } catch {}
  }
  loadedPackEntries.clear();
}

/**
 * Resolve active Card Pack for the current chat/host context.
 * Returns zero-overhead null result when no external pack matches or user switched packOverrideMode to "off".
 */
export function resolveActivePack(context = {}, _settings = null, chatState = null) {
  let matchedEntry = null;
  for (const entry of loadedPackEntries.values()) {
    const pack = entry?.pack;
    if (!pack || typeof pack.detect !== "function") continue;
    try {
      if (pack.detect(context)) {
        matchedEntry = entry;
        break;
      }
    } catch {}
  }
  if (!matchedEntry) {
    return {
      pack: null,
      detectedPack: null,
      displayName: "",
      overriddenOff: false,
      dormant: false,
      snapshot: null,
      lockedSlots: {},
      featureToggles: { items: [], values: {} }
    };
  }
  const detectedPack = matchedEntry.pack;
  const displayName = matchedEntry.displayName || detectedPack.name || detectedPack.shortName || detectedPack.id;
  const featureToggles = resolvePackFeatureToggles(detectedPack, matchedEntry.featureToggles);
  const overrideMode = String(chatState?.world?.packOverrideMode || "auto").trim().toLowerCase();
  if (overrideMode === "off") {
    return {
      pack: null,
      detectedPack,
      displayName,
      overriddenOff: true,
      dormant: false,
      snapshot: null,
      lockedSlots: {},
      featureToggles
    };
  }
  let dormant = false;
  try {
    dormant = Boolean(detectedPack.isDormant?.(context));
  } catch {
    dormant = false;
  }
  let snapshot = null;
  if (!dormant && typeof detectedPack.readHostSnapshot === "function") {
    try {
      snapshot = detectedPack.readHostSnapshot(context) || null;
    } catch {
      snapshot = null;
    }
  }
  return {
    pack: detectedPack,
    detectedPack,
    displayName,
    overriddenOff: false,
    dormant,
    snapshot,
    lockedSlots: !dormant ? normalizePackLockedSlots(detectedPack) : {},
    featureToggles
  };
}

/**
 * Produce a NON-DESTRUCTIVE derived runtime settings object with pack featureOverrides & featureToggles applied.
 * Never mutates the caller's persisted settings object!
 */
export function applyPackFeatureOverrides(settings, pack, toggleValues = null) {
  if (!settings || !pack) return settings;
  const hasBase = Boolean(pack.featureOverrides && typeof pack.featureOverrides === "object");
  const resolved = resolvePackFeatureToggles(pack, toggleValues);
  if (!hasBase && !resolved.items.length) return settings;
  const ov = { ...(hasBase ? pack.featureOverrides : {}) };
  for (const item of resolved.items) {
    if (item.overrideKey) {
      ov[item.overrideKey] = item.invertOverride ? !item.enabled : item.enabled;
    }
  }
  ov._packFeatureToggles = { ...resolved.values };
  const derivedLw = { ...(settings.livingWorld || {}) };
  if (ov.disableHighRiskNsfw) {
    derivedLw.allowHighRiskNsfw = false;
  }
  return {
    ...settings,
    livingWorld: derivedLw,
    _packOverrides: ov
  };
}

export function getPackCleanPatterns(pack) {
  return Array.isArray(pack?.extraCleanPatterns) ? pack.extraCleanPatterns : [];
}

// --- Generic Official External Pack Catalog (local-first, 0-Token matching) ---

export const OFFICIAL_CATALOG_REL_PATH = "external-packs/catalog.json";
export const OFFICIAL_CATALOG_FALLBACK_URL =
  "https://cdn.jsdelivr.net/gh/muzi9277/st-npc-life@main/external-packs/catalog.json";
const OFFICIAL_CDN_BASES = [
  "https://cdn.jsdelivr.net/gh/muzi9277/st-npc-life@main/",
  "https://fastly.jsdelivr.net/gh/muzi9277/st-npc-life@main/",
  "https://raw.githubusercontent.com/muzi9277/st-npc-life/main/"
];

let cachedCatalog = null; // { ok, source, packs, loadedAt }
let inflightCatalogPromise = null;

function getDefaultPluginRootUrl() {
  try {
    return new URL("../../", import.meta.url).href;
  } catch {
    return "";
  }
}

function normalizeStrList(raw, maxLen = 24, maxChars = 60) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const clean = String(item || "").trim().slice(0, maxChars);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= maxLen) break;
  }
  return out;
}

function sanitizeCatalogEntryPath(rawEntry) {
  const clean = String(rawEntry || "").trim().replace(/\\/g, "/");
  if (!clean || /^https?:\/\//i.test(clean) || /^data:/i.test(clean) || /^javascript:/i.test(clean)) {
    return "";
  }
  const stripped = clean.replace(/^\.\/+/, "").replace(/^\/+/, "");
  if (!stripped || stripped.includes("..") || !/^external-packs\/[a-zA-Z0-9_./-]+\.m?js$/i.test(stripped)) {
    return "";
  }
  return `./${stripped}`;
}

export function normalizeCatalogEntry(raw = {}) {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id || "").trim().slice(0, 80);
  const entry = sanitizeCatalogEntryPath(raw.entry);
  if (!id || !entry) return null;
  const m = raw.match && typeof raw.match === "object" ? raw.match : {};
  return {
    id,
    name: String(raw.name || id).trim().slice(0, 60) || id,
    version: String(raw.version || "1.0.0").trim().slice(0, 24) || "1.0.0",
    compatVersion: String(raw.compatVersion || "").trim().slice(0, 24),
    description: String(raw.description || "").trim().slice(0, 240),
    entry,
    match: {
      cardNames: normalizeStrList(m.cardNames),
      nameKeywords: normalizeStrList(m.nameKeywords),
      descriptionKeywords: normalizeStrList(m.descriptionKeywords),
      worldbookKeywords: normalizeStrList(m.worldbookKeywords),
      windowGlobals: normalizeStrList(m.windowGlobals)
    },
    tags: normalizeStrList(raw.tags, 8, 24)
  };
}

export function resolvePackEntryUrls(entryPath, { sourceOrigin = "local", pluginRootUrl = null } = {}) {
  const safeEntry = sanitizeCatalogEntryPath(entryPath);
  if (!safeEntry) return [];
  const cleanRel = safeEntry.replace(/^\.\/+/, "");
  const remoteUrls = OFFICIAL_CDN_BASES.map((base) => `${base}${cleanRel}`);
  if (sourceOrigin === "remote") return remoteUrls;
  const root = String(pluginRootUrl || getDefaultPluginRootUrl() || "").trim();
  if (!root) return remoteUrls;
  try {
    const localUrl = new URL(cleanRel, root).href;
    return [localUrl, ...remoteUrls];
  } catch {
    return remoteUrls;
  }
}

async function fetchTextWithTimeout(url, { fetchImpl, timeoutMs = 8000 } = {}) {
  if (typeof fetchImpl !== "function") throw new Error("fetch unavailable");
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(url, { method: "GET", signal: ctrl?.signal });
    if (!res?.ok) throw new Error(`HTTP ${res?.status || 0}`);
    const text = await res.text();
    if (!String(text || "").trim()) throw new Error("empty response");
    return text;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function parseCatalogJsonText(text) {
  const parsed = JSON.parse(text);
  const rawList = Array.isArray(parsed?.packs) ? parsed.packs : [];
  const packs = [];
  const seen = new Set();
  for (const item of rawList) {
    const norm = normalizeCatalogEntry(item);
    if (!norm || seen.has(norm.id)) continue;
    seen.add(norm.id);
    packs.push(norm);
  }
  return packs;
}

/**
 * Load official external pack catalog: tries local `external-packs/catalog.json` first,
 * then falls back to jsDelivr CDN. Single-flight & cached; never throws.
 */
export async function loadOfficialPackCatalog({
  force = false,
  fetchImpl = globalThis.fetch,
  pluginRootUrl = null,
  fallbackUrl = OFFICIAL_CATALOG_FALLBACK_URL,
  timeoutMs = 8000
} = {}) {
  if (!force && cachedCatalog && cachedCatalog.ok) return cachedCatalog;
  if (!force && inflightCatalogPromise) return inflightCatalogPromise;

  const task = (async () => {
    const root = String(pluginRootUrl || getDefaultPluginRootUrl() || "").trim();
    const candidates = [];
    if (root) {
      try {
        candidates.push({ url: new URL(OFFICIAL_CATALOG_REL_PATH, root).href, source: "local" });
      } catch {}
    }
    if (fallbackUrl) {
      candidates.push({ url: String(fallbackUrl), source: "remote" });
    }
    for (const c of candidates) {
      try {
        const text = await fetchTextWithTimeout(c.url, { fetchImpl, timeoutMs });
        const packs = parseCatalogJsonText(text);
        cachedCatalog = { ok: true, source: c.source, packs, loadedAt: Date.now() };
        return cachedCatalog;
      } catch {}
    }
    const empty = { ok: false, source: "none", packs: [], loadedAt: Date.now() };
    if (!cachedCatalog) cachedCatalog = empty;
    return empty;
  })();

  inflightCatalogPromise = task;
  try {
    return await task;
  } finally {
    if (inflightCatalogPromise === task) inflightCatalogPromise = null;
  }
}

export function getCachedOfficialPackCatalog() {
  return cachedCatalog || { ok: false, source: "none", packs: [], loadedAt: 0 };
}

export function clearOfficialPackCatalogCache() {
  cachedCatalog = null;
  inflightCatalogPromise = null;
}

export function setOfficialPackCatalogCache(catalogObj) {
  if (!catalogObj || typeof catalogObj !== "object") {
    cachedCatalog = null;
    return;
  }
  const packs = Array.isArray(catalogObj.packs)
    ? catalogObj.packs.map((x) => normalizeCatalogEntry(x)).filter(Boolean)
    : [];
  cachedCatalog = {
    ok: catalogObj.ok !== false,
    source: catalogObj.source === "remote" ? "remote" : catalogObj.source === "none" ? "none" : "local",
    packs,
    loadedAt: Number(catalogObj.loadedAt) || Date.now()
  };
}

/**
 * Pure 0-Token local matcher between catalog entries and the current host/card context.
 */
export function matchCatalogPacksForContext(catalogPacks = [], context = {}) {
  const list = Array.isArray(catalogPacks) ? catalogPacks : [];
  if (!list.length) return [];
  const charName = String(context?.charName || "").trim();
  const charNameLower = charName.toLowerCase();
  const descBlob = `${context?.charDescription || ""}\n${context?.charScenario || ""}`.toLowerCase();
  const bookBlob = (Array.isArray(context?.bookNames) ? context.bookNames : []).join("\n").toLowerCase();
  const hostWin = context?.hostWindow && typeof context.hostWindow === "object" ? context.hostWindow : null;

  const matched = [];
  const seen = new Set();
  for (const entry of list) {
    if (!entry || !entry.id || seen.has(entry.id)) continue;
    const m = entry.match || {};
    let hit = false;
    if (hostWin && Array.isArray(m.windowGlobals) && m.windowGlobals.some((g) => Boolean(g && hostWin[g]))) {
      hit = true;
    }
    if (!hit && charName && Array.isArray(m.cardNames)) {
      hit = m.cardNames.some((n) => {
        const clean = String(n || "").trim().toLowerCase();
        return Boolean(clean && (charNameLower === clean || charNameLower.includes(clean)));
      });
    }
    if (!hit && charName && Array.isArray(m.nameKeywords)) {
      hit = m.nameKeywords.some((k) => {
        const clean = String(k || "").trim().toLowerCase();
        return Boolean(clean && charNameLower.includes(clean));
      });
    }
    if (!hit && descBlob && Array.isArray(m.descriptionKeywords)) {
      hit = m.descriptionKeywords.some((k) => {
        const clean = String(k || "").trim().toLowerCase();
        return Boolean(clean && descBlob.includes(clean));
      });
    }
    if (!hit && bookBlob && Array.isArray(m.worldbookKeywords)) {
      hit = m.worldbookKeywords.some((k) => {
        const clean = String(k || "").trim().toLowerCase();
        return Boolean(clean && bookBlob.includes(clean));
      });
    }
    if (hit) {
      seen.add(entry.id);
      matched.push(entry);
    }
  }
  return matched;
}

/**
 * Fetch an official pack JS module from local plugin directory first, then CDN fallbacks.
 */
export async function fetchOfficialPackCode(
  catalogEntry,
  { sourceOrigin = "local", fetchImpl = globalThis.fetch, pluginRootUrl = null, timeoutMs = 12000 } = {}
) {
  const entry = catalogEntry?.entry || "";
  const urls = resolvePackEntryUrls(entry, { sourceOrigin, pluginRootUrl });
  if (!urls.length) return { ok: false, error: "清单中的联动包脚本路径无效" };
  let lastErr = "下载失败";
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    const isLocal = sourceOrigin === "local" && i === 0 && !/^https:\/\/(?:cdn|fastly)\.jsdelivr\.net|^https:\/\/raw\.githubusercontent\.com/i.test(url);
    try {
      const code = await fetchTextWithTimeout(url, { fetchImpl, timeoutMs });
      return { ok: true, code, url, source: isLocal ? "local" : "remote" };
    } catch (err) {
      lastErr = `${err?.message || err} (${url})`;
    }
  }
  return { ok: false, error: `未能加载官方联动包「${catalogEntry?.name || catalogEntry?.id || ""}」：${lastErr}` };
}
