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
