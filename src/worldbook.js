import {
  DETAIL_STATUS_FIELDS,
  KEYS,
  WB_ENTRY_POSITIONS,
  WB_ENTRY_ROLES,
  WB_FIELD_DEFS,
  WB_PRESETS,
  getEnabledDetailFields
} from "./constants.js";
import { slimWorldbookEntries, stripEjsTemplates, textMentionsNpc } from "./text.js";

export function isOwnWorldbookEntry(entry) {
  if (!entry || typeof entry !== "object") return false;
  const content = String(entry.content || "").trim();
  if (content.startsWith(KEYS.WORLDBOOK_MARKER)) return true;
  if (entry.extra?.npcLifeV4 === true) return true;
  if (entry.name === KEYS.WORLDBOOK_ENTRY_NAME || entry.comment === KEYS.WORLDBOOK_ENTRY_NAME) return true;
  return false;
}

export function isLegacyBifaEntry(entry) {
  if (!entry || typeof entry !== "object") return false;
  const name = String(entry.name || entry.comment || "");
  return name === "【彼方】NPC幕后生活" || entry.extra?.bifang === true;
}

function getEntryKeys(entry) {
  const keys = [];
  if (Array.isArray(entry.key)) keys.push(...entry.key);
  if (Array.isArray(entry.keys)) keys.push(...entry.keys);
  if (Array.isArray(entry.strategy?.keys)) keys.push(...entry.strategy.keys);
  return keys.map((k) => String(k || "").trim()).filter(Boolean);
}

function isEntryConstant(entry) {
  return Boolean(entry.constant || entry.strategy?.type === "constant");
}

function isEntryEnabled(entry) {
  if (entry.enabled === false || entry.disable === true) return false;
  return true;
}

function shouldExcludeEntry(entry, excludeKeywords = []) {
  if (!isEntryEnabled(entry)) return true;
  if (isOwnWorldbookEntry(entry) || isLegacyBifaEntry(entry)) return true;
  const title = String(entry.name || entry.comment || "");
  for (const kw of excludeKeywords) {
    const clean = String(kw || "").trim();
    if (clean && title.includes(clean)) return true;
  }
  return false;
}

export async function collectAllRelevantBooks(host) {
  const names = [];
  const bound = host.worldbook.getBoundNames();
  if (bound.primary) names.push(bound.primary);
  for (const extra of bound.additional || []) {
    if (extra && !names.includes(extra)) names.push(extra);
  }
  const chatBook = host.worldbook.getChatWorldbookName();
  if (chatBook && !names.includes(chatBook)) names.push(chatBook);
  return names;
}

/**
 * Read activated & constant worldbook entries relevant to context, then apply token-slim ranking & cap.
 */
export async function readRelevantWorldbook(host, settings, contextText, focusNames = [], trackedNames = []) {
  if (!settings.worldbook?.readEnabled || !host.worldbook.isAvailable()) {
    return { text: "", count: 0, origCount: 0, origChars: 0, keptChars: 0, trimmed: false, rawEntries: [] };
  }
  const books = await collectAllRelevantBooks(host);
  if (!books.length) {
    return { text: "", count: 0, origCount: 0, origChars: 0, keptChars: 0, trimmed: false, rawEntries: [] };
  }

  const hay = String(contextText || "");
  const excludes = settings.worldbook.excludeKeywords || [];
  const activatedTexts = [];
  const rawEntries = [];

  for (const bookName of books) {
    const entries = await host.worldbook.getEntries(bookName);
    for (const entry of entries) {
      if (shouldExcludeEntry(entry, excludes)) continue;
      const content = stripEjsTemplates(entry.content || "").trim();
      if (!content) continue;
      const keys = getEntryKeys(entry);
      const constant = isEntryConstant(entry);
      const matched = constant || keys.some((k) => hay.includes(k));
      rawEntries.push({ bookName, name: String(entry.name || entry.comment || ""), keys, content, constant });
      if (matched) {
        const title = String(entry.name || entry.comment || "").trim();
        activatedTexts.push(title ? `【${title}】\n${content}` : content);
      }
    }
  }

  const slimmed = slimWorldbookEntries(activatedTexts, focusNames, trackedNames, {
    enabled: settings.cost?.tokenSlimMode !== false,
    worldbookCharCap: settings.cost?.worldbookCharCap || 6000
  });
  return { ...slimmed, rawEntries };
}

/**
 * Find persona entry for a specific NPC from loaded worldbook entries (skipping content already included in wbText).
 */
export function findNpcPersonaRef(rawEntries, npcName, aliases = [], alreadyIncludedText = "") {
  const chunks = [];
  for (const e of rawEntries || []) {
    const titleAndKeys = `${e.name} ${(e.keys || []).join(" ")}`;
    if (!textMentionsNpc(titleAndKeys, npcName, aliases)) continue;
    if (alreadyIncludedText && alreadyIncludedText.includes(e.content.slice(0, 80))) continue;
    chunks.push(e.content);
  }
  return chunks.join("\n\n").trim();
}

export function getActiveWorldbookFields(settings) {
  const mode = settings.worldbook?.injectMode || "full";
  if (mode === "minimal") return [...WB_PRESETS.minimal];
  if (mode === "custom") {
    const list = Array.isArray(settings.worldbook?.customFields) ? settings.worldbook.customFields : [];
    return list.length ? list : [...WB_PRESETS.minimal];
  }
  const enabledDetails = getEnabledDetailFields(settings);
  return enabledDetails.length ? [...WB_PRESETS.full, ...enabledDetails] : [...WB_PRESETS.full];
}

/**
 * Format a strictly privacy-filtered public digest of living-world activity
 * (0 藏起来的打算, 0 暗流 events, 0 oneway stealth interactions, 0 unrevealed echoes/deaths)
 * for external database / phone plugins that read worldbook entries.
 */
export function formatPublicLivingWorldDigest(chatState, settings, { currentFloor = -1 } = {}) {
  if (!chatState || typeof chatState !== "object") return "";
  const w = chatState.world || {};
  const lines = [];
  const safeFloor = Number.isFinite(Number(currentFloor)) ? Number(currentFloor) : Number(chatState.lastProcessedFloor ?? -1);

  if (settings?.livingWorld?.worldTrendsEnabled !== false) {
    const allTrends = Array.isArray(w.trends) ? w.trends : [];
    const pubActive = allTrends
      .filter((t) => t && t.status === "active" && t.visibility !== "暗流" && t.scope !== "暗流" && t.isPrivate !== true && t.track !== "desire")
      .slice(0, 3);
    const recentSettled = allTrends
      .filter(
        (t) =>
          t &&
          t.status === "settled" &&
          t.visibility !== "暗流" &&
          t.scope !== "暗流" &&
          t.isPrivate !== true &&
          t.track !== "desire" &&
          Number.isSafeInteger(Number(t.settledFloor)) &&
          t.settledFloor >= 0 &&
          safeFloor >= 0 &&
          safeFloor - Number(t.settledFloor) <= 3
      )
      .slice(0, 1);
    for (const t of [...pubActive, ...recentSettled]) {
      const stage = t.status === "settled" ? "已平息" : (t.stage || "发酵");
      const loc = t.location ? `·${t.location}` : "";
      const title = t.title ? `「${t.title}」` : "";
      const body = String(t.status === "settled" ? (t.fallout || t.content || "") : (t.content || "")).trim();
      if (title || body) lines.push(`- [世界事件·${stage}${loc}] ${title}${body}`);
    }
  }

  const pubIx = (Array.isArray(w.interactions) ? w.interactions : [])
    .filter((ix) => ix && ix.visibility !== "oneway" && Array.isArray(ix.npcs) && ix.npcs.length >= 2 && ix.summary)
    .slice(0, 4);
  for (const ix of pubIx) {
    const loc = ix.location ? `${ix.location} · ` : "";
    const fo = ix.fallout ? `（${String(ix.fallout).trim()}）` : "";
    lines.push(`- [幕后交集] ${loc}${ix.npcs.join("×")}：${String(ix.summary).trim()}${fo}`);
  }

  const pubArcs = (Array.isArray(w.arcs) ? w.arcs : [])
    .filter((a) => a && (a.status === "active" || a.status === "done") && (a.lastBeatSummary || a.fallout))
    .slice(0, 3);
  for (const a of pubArcs) {
    const stLabel = a.status === "done" ? "已完成" : "进行中";
    const note = String(a.status === "done" ? (a.fallout || a.lastBeatSummary || "") : (a.lastBeatSummary || "")).trim();
    lines.push(`- [人物支线·${stLabel}] ${a.npc || ""}${a.title ? `「${a.title}」` : ""}：${note}`);
  }

  const pubRumors = (Array.isArray(w.rumors) ? w.rumors : [])
    .filter((r) => r && !r.isSecret && !r.faded && r.content)
    .slice(-4);
  for (const r of pubRumors) {
    const loc = r.location ? `@${r.location} ` : "";
    lines.push(`- [街巷传闻] ${loc}${String(r.content).trim()}`);
  }

  if (!lines.length) return "";
  return [
    "【活世界公开实况（仅含已公开动向，未公开暗流与隐藏打算已隔离；供外部数据库与剧情参考，未在正文发生之事勿当主角亲历）】",
    ...lines
  ].join("\n");
}

function formatUnfinishedItems(items) {
  if (!Array.isArray(items) || !items.length) return "";
  const active = items.filter((x) => x && x["状态"] === "进行中");
  const done = items.filter((x) => x && x["状态"] === "已完成").slice(-3);
  const parts = [];
  for (const item of active) {
    const time = item["时间"] ? `（${item["时间"]}）` : "";
    parts.push(`${item["编号"] || "#"} 进行中${time}：${item["内容"]}`);
  }
  if (done.length) {
    parts.push(`已办：${done.map((x) => x["结果"] || x["内容"]).join("；")}`);
  }
  return parts.join("; ");
}

const OFFSTAGE_PUBLIC_FIELDS = new Set(["位置", "当前在做", "当前状态"]);

/**
 * Format the worldbook entry injected to the main AI.
 * Supports:
 * - Full mode (default): all NPC core fields (with optional off-stage privacy masking via opts.focusNames)
 * - Minimal mode: ONLY 位置 / 当前在做 / 当前状态 (clean header, zero promise/summary clutter!)
 * - Custom mode: user-selected columns
 */
export function formatWorldbookEntry(chatState, settings, opts = {}) {
  const activeFields = getActiveWorldbookFields(settings);
  const fieldDefs = WB_FIELD_DEFS.filter((f) => activeFields.includes(f.key));
  const npcs = chatState?.npcs || {};
  const deceased = chatState?.world?.deceased || {};
  const mode = settings.worldbook?.injectMode || "full";
  const useOffstageMask = mode === "full" && opts?.focusNames != null;
  const focusSet = useOffstageMask ? new Set(opts.focusNames) : null;

  const entries = Object.entries(npcs).filter(([name, card]) => {
    if (!card || card.tracked === false) return false;
    if (deceased[name]) return false;
    return true;
  });

  const includeDigest = settings.worldbook?.syncLivingWorldPublic === true;
  const digestText = includeDigest
    ? formatPublicLivingWorldDigest(chatState, settings, {
        currentFloor: opts?.currentFloor ?? chatState?.lastProcessedFloor ?? -1
      })
    : "";

  if (!entries.length && !digestText) return "";

  const hasPromises = activeFields.includes("未完成事项");
  const headerLines = [KEYS.WORLDBOOK_MARKER];
  if (chatState.storyTime) {
    headerLines.push(`【当前剧情时间】${chatState.storyTime}`);
  }

  if (entries.length) {
    if (hasPromises) {
      headerLines.push(
        '以下为 NPC 的幕后生活状态（"—" 表示无内容或离场暂隐），供保持世界真实感与场景一致性。**严禁全知**：未在当前正文中出场的 NPC 不知道主角刚刚发生的事；仅当剧情需要时自然带出其幕后动态与进行中的约定。'
      );
    } else {
      headerLines.push(
        '以下为 NPC 当前所在位置与正在做的事，供保持世界真实感。**严禁全知**：未在当前正文中出场的 NPC 不知道正文正在发生的事，提及他们时只体现其自然日常状态。'
      );
    }

    const suppressSectStatic = Boolean(
      opts?.packOverrides?.suppressStaticRosterInjection ||
        settings?._packOverrides?.suppressStaticRosterInjection
    );
    const STATIC_SECT_FIELDS = new Set(["身份锚点", "衣物/随身物", "生活状态"]);
    const rows = entries.map(([name, card]) => {
      const isFocused = !focusSet || focusSet.has(name);
      const isSectRosterMember = suppressSectStatic && card.affiliationTag === "在册信徒";
      const vals = fieldDefs.map((f) => {
        if (!isFocused && !OFFSTAGE_PUBLIC_FIELDS.has(f.key)) return "";
        if (isSectRosterMember && STATIC_SECT_FIELDS.has(f.key)) return "";
        if (f.key === "未完成事项") return formatUnfinishedItems(card["未完成事项"]);
        return String(card[f.key] || "").trim();
      });
      return { name, vals };
    });

    const nonEmptyCols = fieldDefs
      .map((f, idx) => ({ f, idx }))
      .filter(({ idx }) => rows.some((r) => Boolean(r.vals[idx])));

    if (!nonEmptyCols.length) {
      headerLines.push(...rows.map((r) => `- ${r.name} | 暂无状态`));
    } else {
      headerLines.push(["名字", ...nonEmptyCols.map((c) => c.f.label)].join(" | "));
      for (const r of rows) {
        headerLines.push([r.name, ...nonEmptyCols.map((c) => r.vals[c.idx] || "—")].join(" | "));
      }
    }

    const evolvedLines = [];
    for (const [name, card] of entries) {
      if (focusSet && !focusSet.has(name)) continue;
      const formed = (Array.isArray(card.habits) ? card.habits : []).filter(
        (h) => h && h.stage === "formed" && h.label
      );
      if (!formed.length) continue;
      const parts = formed.map((h) => `${h.label}${h.trigger ? `（场合：${h.trigger}）` : ""}`);
      evolvedLines.push(`- ${name}：${parts.join("；")}`);
    }
    if (evolvedLines.length) {
      headerLines.push("");
      headerLines.push("【现状演化特质（以已成型为准）】");
      headerLines.push(...evolvedLines);
    }
  }

  if (digestText) {
    if (entries.length) headerLines.push("");
    headerLines.push(digestText);
  }

  return stripEjsTemplates(headerLines.join("\n"));
}

/**
 * Build TavernHelper WorldbookEntry.position payload from settings.
 * Defaults to cache-friendly at_depth (system, depth 3, order 100).
 */
export function buildWorldbookPosition(settings) {
  const wb = settings?.worldbook || {};
  const rawType = String(wb.entryPosition || "at_depth").trim();
  const type =
    rawType === "preserve" || !WB_ENTRY_POSITIONS.includes(rawType)
      ? "at_depth"
      : rawType;
  const rawOrder = Number(wb.entryOrder);
  const order = Number.isFinite(rawOrder) ? Math.max(0, Math.min(9999, Math.round(rawOrder))) : 100;
  if (type === "at_depth") {
    const rawDepth = Number(wb.entryDepth);
    const depth = Number.isFinite(rawDepth) ? Math.max(0, Math.min(999, Math.round(rawDepth))) : 3;
    const rawRole = String(wb.entryRole || "system").trim();
    const role = WB_ENTRY_ROLES.includes(rawRole) ? rawRole : "system";
    return { type: "at_depth", role, depth, order };
  }
  return { type, order };
}

/**
 * Sync formatted NPC status table into the configured worldbook (chat / primary / off).
 */
export async function syncWorldbook(host, chatState, settings, opts = {}) {
  if (!host.worldbook.isAvailable()) {
    return { ok: false, skipped: true, reason: "未启用酒馆助手，跳过世界书写入" };
  }

  const target = settings.worldbook?.writeTarget || "chat";
  if (target === "off") {
    const books = await collectAllRelevantBooks(host);
    for (const b of books) {
      await host.worldbook.removeEntries(b, isOwnWorldbookEntry);
    }
    return { ok: true, removed: true };
  }

  let bookName = null;
  if (target === "primary") {
    if (host.chat.isGroupChat()) {
      // Friendly fallback for group chat: auto-use chat worldbook
      bookName = await host.worldbook.getOrCreateChatWorldbook();
    } else {
      bookName = host.worldbook.getBoundNames().primary;
      if (!bookName) {
        bookName = await host.worldbook.getOrCreateChatWorldbook();
      }
    }
  } else {
    bookName = await host.worldbook.getOrCreateChatWorldbook();
  }

  // Clean up any stale NPC Life entries from other books when user switched writeTarget
  const allBooks = await collectAllRelevantBooks(host);
  for (const b of allBooks) {
    if (b && b !== bookName) {
      await host.worldbook.removeEntries(b, isOwnWorldbookEntry);
    }
  }

  const content = formatWorldbookEntry(chatState, settings, opts);
  if (!content) {
    await host.worldbook.removeEntries(bookName, isOwnWorldbookEntry);
    return { ok: true, empty: true, bookName };
  }

  const configuredPos = buildWorldbookPosition(settings);
  const preserveMode = settings.worldbook?.entryPosition === "preserve";
  const forceApplyPos = Boolean(opts?.applyPosition) && !preserveMode;

  await host.worldbook.upsertEntry(
    bookName,
    isOwnWorldbookEntry,
    {
      name: KEYS.WORLDBOOK_ENTRY_NAME,
      comment: KEYS.WORLDBOOK_ENTRY_NAME,
      content,
      enabled: true,
      constant: true,
      strategy: { type: "constant", keys: [] },
      position: configuredPos,
      recursion: { prevent_incoming: true, prevent_outgoing: true, delay_until: null },
      extra: { npcLifeV4: true, wbPosV2: true }
    },
    {
      mergeExisting(existing, nextData) {
        const prevExtra = existing?.extra && typeof existing.extra === "object" ? existing.extra : {};
        const prevPosType =
          typeof existing?.position === "object" && existing.position !== null
            ? String(existing.position.type || "")
            : existing?.position === 0
              ? "before_character_definition"
              : "";
        const prevOrder = Number(existing?.position?.order ?? existing?.order ?? 100);
        const isLegacyHardcodedPos =
          !preserveMode &&
          prevExtra.wbPosV2 !== true &&
          prevPosType === "before_character_definition" &&
          prevOrder === 100;
        const shouldWritePosition = forceApplyPos || isLegacyHardcodedPos;

        const merged = {
          ...existing,
          name: existing?.name || nextData.name,
          comment: existing?.comment || nextData.comment,
          content: nextData.content,
          extra: { ...prevExtra, npcLifeV4: true, wbPosV2: true }
        };
        if (shouldWritePosition) {
          merged.position = nextData.position;
        }
        return merged;
      }
    }
  );

  return { ok: true, bookName, chars: content.length };
}

/**
 * Returns true ONLY for entries written by NPC Life v4 or legacy Bifa 3.x.
 * User-authored and third-party (e.g. RUBY) entries always return false.
 */
export function isPluginManagedWorldbookEntry(entry) {
  return Boolean(isOwnWorldbookEntry(entry) || isLegacyBifaEntry(entry));
}

/**
 * Read-only scan across SillyTavern worldbooks for plugin-managed leftover entries.
 * Strictly skips books used by the current chat / current character.
 * Separates pure orphan books (0 external entries, unbound, non-global) from mixed/bound books.
 */
export async function scanOrphanPluginWorldbooks(host) {
  if (!host?.worldbook?.isAvailable?.() || typeof host.worldbook.listAllNames !== "function") {
    return {
      ok: false,
      unavailable: true,
      error: "需要启用「酒馆助手（JS-Slash-Runner）」才能扫描世界书",
      orphanBooks: [],
      otherBooks: [],
      skippedCurrentBooks: [],
      scannedCount: 0
    };
  }
  const allNames = Array.from(
    new Set((host.worldbook.listAllNames() || []).map((n) => String(n || "").trim()).filter(Boolean))
  );
  const currentBooks = new Set((await collectAllRelevantBooks(host)).filter(Boolean));
  const charBoundBooks = new Set((host.worldbook.getAllCharacterBoundNames?.() || []).map((n) => String(n || "").trim()).filter(Boolean));
  const globalBooks = new Set((host.worldbook.getGlobalNames?.() || []).map((n) => String(n || "").trim()).filter(Boolean));

  const orphanBooks = [];
  const otherBooks = [];
  const skippedCurrentBooks = [];
  let scannedCount = 0;

  for (const bookName of allNames) {
    if (currentBooks.has(bookName)) {
      skippedCurrentBooks.push(bookName);
      continue;
    }
    scannedCount++;
    const entries = await host.worldbook.getEntries(bookName);
    if (!Array.isArray(entries) || !entries.length) continue;
    const pluginCount = entries.filter(isPluginManagedWorldbookEntry).length;
    if (pluginCount === 0) continue;
    const externalCount = entries.length - pluginCount;
    const isBoundToChar = charBoundBooks.has(bookName);
    const isGlobal = globalBooks.has(bookName);
    const isOrphanBook = !isBoundToChar && !isGlobal && externalCount === 0;
    const reasons = [];
    if (isGlobal) reasons.push("已全局启用");
    if (isBoundToChar) reasons.push("已绑定角色卡");
    if (externalCount > 0) reasons.push(`含 ${externalCount} 条外部条目`);
    const item = {
      bookName,
      totalCount: entries.length,
      pluginCount,
      externalCount,
      isBoundToChar,
      isGlobal,
      isOrphanBook,
      canDeleteEmptyBook: isOrphanBook,
      reason: isOrphanBook ? "未绑定且仅含本插件条目" : reasons.join(" · ")
    };
    if (isOrphanBook) orphanBooks.push(item);
    else otherBooks.push(item);
  }

  return {
    ok: true,
    unavailable: false,
    error: "",
    orphanBooks,
    otherBooks,
    skippedCurrentBooks,
    scannedCount
  };
}

/**
 * Safely remove ONLY plugin-managed entries from selected non-current worldbooks.
 * Whole-book deletion is physically gated by 5 live checks: explicit opt-in, 0 external entries before delete,
 * unbound & non-global & non-current, live re-read confirms 0 entries left, and deleteBook API present.
 */
export async function cleanupSelectedPluginWorldbooks(host, selections = [], { deleteEmptyOrphanBooks = false } = {}) {
  if (!host?.worldbook?.isAvailable?.()) {
    return {
      ok: false,
      error: "需要启用「酒馆助手（JS-Slash-Runner）」才能清理世界书",
      processedBooks: 0,
      removedEntries: 0,
      deletedBooks: [],
      skipped: [],
      errors: []
    };
  }
  const currentBooks = new Set((await collectAllRelevantBooks(host)).filter(Boolean));
  const charBoundBooks = new Set((host.worldbook.getAllCharacterBoundNames?.() || []).map((n) => String(n || "").trim()).filter(Boolean));
  const globalBooks = new Set((host.worldbook.getGlobalNames?.() || []).map((n) => String(n || "").trim()).filter(Boolean));

  const seen = new Set();
  const normalized = [];
  for (const raw of Array.isArray(selections) ? selections : []) {
    const bookName = String(typeof raw === "string" ? raw : raw?.bookName || "").trim();
    if (!bookName || seen.has(bookName)) continue;
    seen.add(bookName);
    const deleteIfEmpty = typeof raw === "object" && raw !== null && raw.deleteIfEmpty !== undefined
      ? Boolean(raw.deleteIfEmpty)
      : Boolean(deleteEmptyOrphanBooks);
    normalized.push({ bookName, deleteIfEmpty });
  }

  let processedBooks = 0;
  let removedEntries = 0;
  const deletedBooks = [];
  const skipped = [];
  const errors = [];

  for (const { bookName, deleteIfEmpty } of normalized) {
    if (currentBooks.has(bookName)) {
      skipped.push({ bookName, reason: "当前聊天正在使用，已跳过" });
      continue;
    }
    try {
      const beforeEntries = await host.worldbook.getEntries(bookName);
      if (!Array.isArray(beforeEntries) || !beforeEntries.length) {
        skipped.push({ bookName, reason: "世界书为空或不可读取" });
        continue;
      }
      const pluginBefore = beforeEntries.filter(isPluginManagedWorldbookEntry).length;
      const extBefore = beforeEntries.length - pluginBefore;
      if (pluginBefore === 0) {
        skipped.push({ bookName, reason: "不含本插件条目" });
        continue;
      }

      await host.worldbook.removeEntries(bookName, isPluginManagedWorldbookEntry);
      processedBooks++;
      removedEntries += pluginBefore;

      // 5-guard whole-book deletion gate
      const isProtected = currentBooks.has(bookName) || charBoundBooks.has(bookName) || globalBooks.has(bookName);
      if (deleteIfEmpty && extBefore === 0 && !isProtected && typeof host.worldbook.deleteBook === "function") {
        const afterEntries = await host.worldbook.getEntries(bookName);
        if (Array.isArray(afterEntries) && afterEntries.length === 0) {
          const okDel = await host.worldbook.deleteBook(bookName);
          if (okDel) deletedBooks.push(bookName);
        }
      }
    } catch (err) {
      errors.push({ bookName, error: String(err?.message || err) });
    }
  }

  return {
    ok: errors.length === 0,
    processedBooks,
    removedEntries,
    deletedBooks,
    skipped,
    errors
  };
}
