import { KEYS, PLUGIN_NAME } from "./constants.js";

/**
 * Unified host adapter for SillyTavern native extensions + optional TavernHelper (JS-Slash-Runner).
 * Designed so core features (chat reading, prompt injection, direct-fetch sub-API, settings)
 * work natively on SillyTavern.getContext(), while worldbook & ST relay seamlessly use TavernHelper when present.
 */
export function createHostAdapter(overrides = {}) {
  const getST = () => {
    if (overrides.st) return overrides.st;
    try {
      return globalThis.SillyTavern?.getContext?.() || null;
    } catch {
      return null;
    }
  };

  const getTH = () => {
    if (overrides.th) return overrides.th;
    return globalThis.TavernHelper || globalThis.window?.TavernHelper || null;
  };

  const toast = {
    info(msg) {
      try {
        globalThis.toastr?.info?.(msg, PLUGIN_NAME);
      } catch {}
    },
    success(msg) {
      try {
        globalThis.toastr?.success?.(msg, PLUGIN_NAME);
      } catch {}
    },
    warn(msg) {
      try {
        globalThis.toastr?.warning?.(msg, PLUGIN_NAME);
      } catch {}
    },
    error(msg) {
      try {
        globalThis.toastr?.error?.(msg, PLUGIN_NAME);
      } catch {}
    }
  };

  const chat = {
    currentChatId() {
      const st = getST();
      if (st && typeof st.getCurrentChatId === "function") {
        try {
          return String(st.getCurrentChatId() || "");
        } catch {}
      }
      if (st?.chatId) return String(st.chatId);
      try {
        if (typeof globalThis.SillyTavern?.getCurrentChatId === "function") {
          return String(globalThis.SillyTavern.getCurrentChatId() || "");
        }
      } catch {}
      return "";
    },

    isGroupChat() {
      const st = getST();
      return Boolean(st?.groupId);
    },

    getRawChat() {
      const st = getST();
      return Array.isArray(st?.chat) ? st.chat : [];
    },

    lastMessageId() {
      const th = getTH();
      if (th && typeof th.getLastMessageId === "function") {
        try {
          const id = Number(th.getLastMessageId());
          if (Number.isFinite(id)) return id;
        } catch {}
      }
      const list = chat.getRawChat();
      return list.length - 1;
    },

    getMessages(fromIdx = 0, toIdx = null) {
      const list = chat.getRawChat();
      if (list.length > 0) {
        const end = toIdx == null ? list.length - 1 : Math.min(list.length - 1, toIdx);
        const start = Math.max(0, fromIdx);
        const out = [];
        for (let i = start; i <= end; i++) {
          const m = list[i];
          if (!m) continue;
          out.push({
            message_id: i,
            role: m.is_user ? "user" : (m.is_system ? "system" : "assistant"),
            name: String(m.name || ""),
            message: String(m.mes ?? m.message ?? ""),
            is_hidden: Boolean(m.is_system),
            swipe_id: Number(m.swipe_id ?? 0)
          });
        }
        return out;
      }
      const th = getTH();
      if (th && typeof th.getChatMessages === "function") {
        try {
          const range = toIdx == null ? `${Math.max(0, fromIdx)}-${Math.max(0, chat.lastMessageId())}` : `${Math.max(0, fromIdx)}-${Math.max(0, toIdx)}`;
          const arr = th.getChatMessages(range) || [];
          return arr.map((m) => ({
            message_id: Number(m.message_id),
            role: m.role || (m.is_user ? "user" : "assistant"),
            name: String(m.name || ""),
            message: String(m.message ?? m.mes ?? ""),
            is_hidden: Boolean(m.is_hidden)
          }));
        } catch {}
      }
      return [];
    },

    getRecentAssistantMessages(count = 2) {
      const all = chat.getMessages(0);
      const filtered = all.filter((m) => m.role === "assistant" && !m.is_hidden && m.message.trim());
      return filtered.slice(-Math.max(1, count));
    },

    getLatestUserMessage() {
      const all = chat.getMessages(0);
      for (let i = all.length - 1; i >= 0; i--) {
        if (all[i].role === "user" && !all[i].is_hidden && all[i].message.trim()) {
          return all[i].message;
        }
      }
      return "";
    },

    getPlayerInfo() {
      const st = getST();
      const th = getTH();
      let name = String(st?.name1 || "");
      let description = "";
      try {
        if (!name && th?.getCurrentPersonaName) name = String(th.getCurrentPersonaName() || "");
      } catch {}
      try {
        if (st?.powerUserSettings?.persona_description) {
          description = String(st.powerUserSettings.persona_description);
        } else if (th?.getPersona) {
          const p = th.getPersona();
          if (typeof p === "string") description = p;
          else if (p && typeof p === "object") description = String(p.description || "");
        }
      } catch {}
      return { name: name.trim(), description: description.trim() };
    },

    getCharacterCardInfo() {
      const st = getST();
      const th = getTH();
      let name = "";
      let description = "";
      let personality = "";
      let scenario = "";
      try {
        if (!st?.groupId && Array.isArray(st?.characters) && st.characterId != null) {
          const ch = st.characters[st.characterId];
          const data = ch?.data && typeof ch.data === "object" ? ch.data : ch;
          if (data) {
            name = String(ch?.name || data.name || st?.name2 || "");
            description = String(data.description || ch?.description || "");
            personality = String(data.personality || ch?.personality || "");
            scenario = String(data.scenario || ch?.scenario || "");
          }
        }
      } catch {}
      try {
        if (!description && !scenario && typeof th?.getCharData === "function") {
          const chData = th.getCharData();
          if (chData && typeof chData === "object") {
            const inner = chData.data && typeof chData.data === "object" ? chData.data : chData;
            name = name || String(chData.name || inner.name || "");
            description = description || String(inner.description || "");
            personality = personality || String(inner.personality || "");
            scenario = scenario || String(inner.scenario || "");
          }
        }
      } catch {}
      return {
        name: name.trim(),
        description: description.trim(),
        personality: personality.trim(),
        scenario: scenario.trim()
      };
    }
  };

  const storage = {
    readGlobal(key) {
      const st = getST();
      if (st?.extensionSettings?.[KEYS.EXT_SETTINGS_SLOT]?.[key] !== undefined) {
        return st.extensionSettings[KEYS.EXT_SETTINGS_SLOT][key];
      }
      try {
        if (typeof localStorage !== "undefined") {
          const raw = localStorage.getItem(key);
          if (raw) return JSON.parse(raw);
        }
      } catch {}
      return null;
    },

    writeGlobal(key, value) {
      const st = getST();
      if (st?.extensionSettings) {
        if (!st.extensionSettings[KEYS.EXT_SETTINGS_SLOT]) {
          st.extensionSettings[KEYS.EXT_SETTINGS_SLOT] = {};
        }
        st.extensionSettings[KEYS.EXT_SETTINGS_SLOT][key] = value;
        try {
          st.saveSettingsDebounced?.();
        } catch {}
      }
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem(key, JSON.stringify(value));
        }
      } catch {}
      return true;
    },

    readChatMeta(key) {
      const st = getST();
      if (st?.chatMetadata && st.chatMetadata[key] !== undefined) {
        return st.chatMetadata[key];
      }
      const th = getTH();
      if (th?.getVariables) {
        try {
          const vars = th.getVariables({ type: "chat" }) || {};
          if (vars[key] !== undefined) return vars[key];
        } catch {}
      }
      const cid = chat.currentChatId();
      if (cid) {
        try {
          const raw = localStorage.getItem(`${key}:${cid}`);
          if (raw) return JSON.parse(raw);
        } catch {}
      }
      return null;
    },

    writeChatMeta(key, value) {
      const st = getST();
      if (st?.chatMetadata) {
        st.chatMetadata[key] = value;
        try {
          st.saveMetadata?.();
        } catch {}
        return true;
      }
      const th = getTH();
      if (th?.updateVariablesWith) {
        try {
          th.updateVariablesWith((vars) => {
            vars[key] = value;
            return vars;
          }, { type: "chat" });
          return true;
        } catch {}
      }
      const cid = chat.currentChatId();
      if (cid) {
        try {
          localStorage.setItem(`${key}:${cid}`, JSON.stringify(value));
        } catch {}
      }
      return true;
    },

    readMessageMeta(floorId, key) {
      const list = chat.getRawChat();
      const msg = list[floorId];
      if (msg?.extra?.[key] !== undefined) return msg.extra[key];
      const th = getTH();
      if (th?.getVariables) {
        try {
          const vars = th.getVariables({ type: "message", message_id: floorId }) || {};
          if (vars[key] !== undefined) return vars[key];
        } catch {}
      }
      return null;
    },

    writeMessageMeta(floorId, key, value, opts = {}) {
      const list = chat.getRawChat();
      const msg = list[floorId];
      if (msg) {
        if (!msg.extra || typeof msg.extra !== "object") msg.extra = {};
        msg.extra[key] = value;
        if (!opts?.deferSave) {
          try {
            getST()?.saveChat?.();
          } catch {}
        }
        return true;
      }
      const th = getTH();
      if (th?.updateVariablesWith) {
        try {
          th.updateVariablesWith((vars) => {
            vars[key] = value;
            return vars;
          }, { type: "message", message_id: floorId });
          return true;
        } catch {}
      }
      return false;
    },

    deleteMessageMeta(floorId, key, opts = {}) {
      const list = chat.getRawChat();
      const msg = list[floorId];
      if (msg?.extra && key in msg.extra) {
        delete msg.extra[key];
        if (!opts?.deferSave) {
          try {
            getST()?.saveChat?.();
          } catch {}
        }
      }
      const th = getTH();
      if (th?.deleteVariable) {
        try {
          th.deleteVariable(key, { type: "message", message_id: floorId });
        } catch {}
      }
    },

    flushChatSave() {
      try {
        getST()?.saveChat?.();
      } catch {}
    },

    // Read-only helpers for one-way legacy 3.6 Bifa migration
    readLegacyGlobal() {
      const result = { bifaSettings: null, npcLifeSettings: null };
      const th = getTH();
      if (th?.getVariables) {
        try {
          const g = th.getVariables({ type: "global" }) || {};
          if (g["彼方_settings"] && typeof g["彼方_settings"] === "object") {
            result.bifaSettings = g["彼方_settings"];
            if (g["彼方_settings"].npcLife) result.npcLifeSettings = g["彼方_settings"].npcLife;
          }
        } catch {}
      }
      try {
        const raw = localStorage.getItem("npc_life_settings");
        if (raw && !result.npcLifeSettings) result.npcLifeSettings = JSON.parse(raw);
      } catch {}
      return result;
    },

    readLegacyChat() {
      const th = getTH();
      if (!th?.getVariables) return null;
      try {
        const chatVars = th.getVariables({ type: "chat" }) || {};
        const bifaMeta = chatVars["彼方"];
        const floors = Array.isArray(bifaMeta?.["快照楼层"])
          ? [...bifaMeta["快照楼层"]].filter((x) => Number.isSafeInteger(x)).sort((a, b) => b - a)
          : [];
        let latestSnap = null;
        for (const f of floors) {
          const mv = th.getVariables({ type: "message", message_id: f }) || {};
          if (mv["彼方"] && typeof mv["彼方"] === "object") {
            latestSnap = mv["彼方"];
            break;
          }
        }
        const worldData = bifaMeta?.npcLife || latestSnap?.npcLife || null;
        if (!latestSnap && !worldData) return null;
        return { bifaSnap: latestSnap, worldData };
      } catch {
        return null;
      }
    }
  };

  const worldbook = {
    isAvailable() {
      const th = getTH();
      return Boolean(th && typeof th.getWorldbook === "function");
    },

    getBoundNames() {
      const th = getTH();
      if (!th?.getCharWorldbookNames) return { primary: null, additional: [] };
      try {
        const res = th.getCharWorldbookNames("current");
        return {
          primary: res?.primary || null,
          additional: Array.isArray(res?.additional) ? res.additional : []
        };
      } catch {
        return { primary: null, additional: [] };
      }
    },

    getChatWorldbookName() {
      const th = getTH();
      if (!th?.getChatWorldbookName) return null;
      try {
        return th.getChatWorldbookName("current") || null;
      } catch {
        return null;
      }
    },

    async getOrCreateChatWorldbook() {
      const th = getTH();
      if (!th?.getOrCreateChatWorldbook) {
        throw new Error("需要启用「酒馆助手（JS-Slash-Runner）」才能自动读写聊天世界书");
      }
      return await th.getOrCreateChatWorldbook("current");
    },

    async getEntries(bookName) {
      const th = getTH();
      if (!th?.getWorldbook || !bookName) return [];
      try {
        const list = await th.getWorldbook(bookName);
        return Array.isArray(list) ? list : [];
      } catch {
        return [];
      }
    },

    async upsertEntry(bookName, matcher, entryData, opts = {}) {
      const th = getTH();
      if (!th?.updateWorldbookWith || !th?.createWorldbookEntries) {
        throw new Error("缺少世界书写入接口（请确保已安装并启用酒馆助手）");
      }
      const existing = await worldbook.getEntries(bookName);
      const found = existing.find(matcher);
      if (found) {
        const mergeExisting = typeof opts?.mergeExisting === "function" ? opts.mergeExisting : null;
        await th.updateWorldbookWith(bookName, (entries) =>
          entries.map((e) => (matcher(e) ? (mergeExisting ? mergeExisting(e, entryData) : { ...e, ...entryData }) : e))
        );
      } else {
        await th.createWorldbookEntries(bookName, [entryData]);
      }
    },

    async removeEntries(bookName, matcher) {
      const th = getTH();
      if (!th?.deleteWorldbookEntries || !bookName) return;
      try {
        await th.deleteWorldbookEntries(bookName, matcher);
      } catch {}
    },

    listAllNames() {
      const th = getTH();
      if (typeof th?.getWorldbookNames !== "function") return [];
      try {
        const list = th.getWorldbookNames();
        if (!Array.isArray(list)) return [];
        return Array.from(new Set(list.map((n) => String(n || "").trim()).filter(Boolean)));
      } catch {
        return [];
      }
    },

    getGlobalNames() {
      const th = getTH();
      if (typeof th?.getGlobalWorldbookNames !== "function") return [];
      try {
        const list = th.getGlobalWorldbookNames();
        if (!Array.isArray(list)) return [];
        return Array.from(new Set(list.map((n) => String(n || "").trim()).filter(Boolean)));
      } catch {
        return [];
      }
    },

    getAllCharacterBoundNames() {
      const out = new Set();
      const add = (name) => {
        const clean = String(name || "").trim();
        if (clean) out.add(clean);
      };
      try {
        const cur = worldbook.getBoundNames();
        if (cur?.primary) add(cur.primary);
        for (const extra of cur?.additional || []) add(extra);
      } catch {}
      const st = getST();
      const th = getTH();
      const chars = Array.isArray(st?.characters) ? st.characters : [];
      for (const ch of chars) {
        if (!ch || typeof ch !== "object") continue;
        add(ch?.data?.extensions?.world);
        add(ch?.data?.character_book?.name);
        add(ch?.extensions?.world);
        if (typeof th?.getCharWorldbookNames === "function") {
          const ref = String(ch.avatar || ch.name || "").trim();
          if (ref) {
            try {
              const res = th.getCharWorldbookNames(ref);
              if (res?.primary) add(res.primary);
              for (const extra of res?.additional || []) add(extra);
            } catch {}
          }
        }
      }
      return Array.from(out);
    },

    async deleteBook(bookName) {
      const clean = String(bookName || "").trim();
      const th = getTH();
      if (!clean || typeof th?.deleteWorldbook !== "function") return false;
      try {
        return Boolean(await th.deleteWorldbook(clean));
      } catch {
        return false;
      }
    }
  };

  const prompt = {
    async setInjection(content, depth = 3) {
      const st = getST();
      if (!st || typeof st.setExtensionPrompt !== "function") return false;
      const types = st.extension_prompt_types || { IN_CHAT: 1 };
      const roles = st.extension_prompt_roles || { SYSTEM: 0 };
      const safeDepth = Number.isFinite(Number(depth)) ? Math.max(0, Math.min(10, Math.round(Number(depth)))) : 3;
      const res = st.setExtensionPrompt(
        KEYS.PROMPT_INJECT_ID,
        String(content || ""),
        types.IN_CHAT ?? 1,
        safeDepth,
        false,
        roles.SYSTEM ?? 0
      );
      if (res && typeof res.then === "function") await res;
      return true;
    },

    async setStageInjection(content, depth = 1, role = "system") {
      const st = getST();
      if (!st || typeof st.setExtensionPrompt !== "function") return false;
      const types = st.extension_prompt_types || { IN_CHAT: 1 };
      const roles = st.extension_prompt_roles || { SYSTEM: 0, USER: 1 };
      const safeDepth = Number.isFinite(Number(depth)) ? Math.max(0, Math.min(10, Math.round(Number(depth)))) : 1;
      const targetRole = role === "user" ? (roles.USER ?? 1) : (roles.SYSTEM ?? 0);
      const res = st.setExtensionPrompt(
        KEYS.STAGE_INJECT_ID,
        String(content || ""),
        types.IN_CHAT ?? 1,
        safeDepth,
        false,
        targetRole
      );
      if (res && typeof res.then === "function") await res;
      return true;
    },

    expandMacros(text) {
      const str = String(text || "");
      const th = getTH();
      if (th?.substitudeMacros) {
        try {
          return String(th.substitudeMacros(str));
        } catch {}
      }
      const st = getST();
      if (st?.substituteParams) {
        try {
          return String(st.substituteParams(str));
        } catch {}
      }
      return str;
    },

    getExternalExtensionPrompts(excludeIds = []) {
      const st = getST();
      const map = st?.extension_prompts;
      if (!map || typeof map !== "object") return [];
      const blocked = new Set([
        KEYS.PROMPT_INJECT_ID,
        KEYS.STAGE_INJECT_ID,
        ...(Array.isArray(excludeIds) ? excludeIds.map((x) => String(x || "").trim()).filter(Boolean) : [])
      ]);
      const out = [];
      for (const [id, raw] of Object.entries(map)) {
        const cleanId = String(id || "").trim();
        if (!cleanId || blocked.has(cleanId)) continue;
        if (/^npc_?life/i.test(cleanId)) continue;
        const val =
          typeof raw === "string"
            ? raw
            : raw && typeof raw === "object"
              ? String(raw.value ?? raw.content ?? "")
              : "";
        const trimmed = val.trim();
        if (!trimmed) continue;
        out.push({ id: cleanId, value: trimmed });
      }
      return out;
    }
  };

  const events = {
    on(eventName, handler) {
      const st = getST();
      if (st?.eventSource?.on && eventName) {
        st.eventSource.on(eventName, handler);
        return () => st.eventSource.removeListener?.(eventName, handler);
      }
      return () => {};
    },
    types() {
      const st = getST();
      return st?.event_types || {
        MESSAGE_RECEIVED: "message_received",
        GENERATION_STARTED: "generation_started",
        MESSAGE_SWIPED: "message_swiped",
        MESSAGE_DELETED: "message_deleted",
        MESSAGE_EDITED: "message_edited",
        CHAT_CHANGED: "chat_changed"
      };
    }
  };

  const llm = {
    isMainQuietAvailable() {
      const st = getST();
      return Boolean(st && typeof st.generateQuietPrompt === "function");
    },
    async generateQuiet(quietPrompt, { quietName = PLUGIN_NAME, responseLength = 420 } = {}) {
      const st = getST();
      if (!st || typeof st.generateQuietPrompt !== "function") {
        throw new Error("当前酒馆版本不支持主 API 静默扩写（缺少 generateQuietPrompt），请改用「副 API 扩写」");
      }
      const promptStr = String(quietPrompt || "").trim();
      if (!promptStr) throw new Error("扩写提示词为空");
      const safeLen = Number.isFinite(Number(responseLength))
        ? Math.max(120, Math.min(1200, Math.round(Number(responseLength))))
        : 420;
      let raw = "";
      try {
        raw = await st.generateQuietPrompt({
          quietPrompt: promptStr,
          quietToLoud: false,
          skipWIAN: false,
          quietName: String(quietName || PLUGIN_NAME),
          responseLength: safeLen
        });
      } catch (err) {
        // Fallback for older ST builds accepting positional args (quietPrompt, quietToLoud, skipWIAN, quietImage, quietName, responseLength)
        const msg = String(err?.message || err || "");
        if (/prompt|string|typeerror/i.test(msg)) {
          raw = await st.generateQuietPrompt(promptStr, false, false, null, String(quietName || PLUGIN_NAME), safeLen);
        } else {
          throw err;
        }
      }
      return String(raw ?? "").trim();
    }
  };

  return {
    getST,
    getTH,
    toast,
    chat,
    storage,
    worldbook,
    prompt,
    events,
    llm
  };
}

const DEFAULT_REPO_URL = "https://github.com/muzi9277/st-npc-life";

/**
 * Compare dotted numeric version strings ("4.6.4" vs "4.6.3"). Returns 1, -1, or 0.
 */
export function compareSemver(a, b) {
  const pa = String(a || "").trim().replace(/^v/i, "").split(".").map((x) => Math.max(0, parseInt(x, 10) || 0));
  const pb = String(b || "").trim().replace(/^v/i, "").split(".").map((x) => Math.max(0, parseInt(x, 10) || 0));
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

/**
 * Detect installed extension folder name from module URL (handles renamed clones cleanly).
 */
export function detectExtensionFolderName(moduleUrl = import.meta.url) {
  try {
    const m = String(moduleUrl || "").match(/\/third-party\/([^/?#]+)\//);
    if (m && m[1]) return decodeURIComponent(m[1]);
  } catch {}
  return "st-npc-life";
}

async function fetchWithTimeout(url, init = {}, timeoutMs = 8000) {
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    return await fetch(url, { ...init, signal: ctrl?.signal });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Check whether a newer plugin version exists:
 * 1) SillyTavern native Git check (/api/extensions/discover + /api/extensions/version) — catches ANY new commit!
 * 2) Fallback online manifest.json semver check (for manual ZIP installs or when ST Git check is unavailable).
 */
export async function checkPluginUpdate(
  host,
  { currentVersion = "", timeoutMs = 8000, repoUrl = DEFAULT_REPO_URL } = {}
) {
  const st = host?.getST?.();
  const reqHeaders = typeof st?.getRequestHeaders === "function" ? st.getRequestHeaders() : null;
  if (reqHeaders && typeof fetch === "function") {
    const folderName = detectExtensionFolderName();
    let knownGlobal = null;
    try {
      const discRes = await fetchWithTimeout(
        "/api/extensions/discover",
        { method: "GET", headers: reqHeaders, cache: "no-store" },
        Math.min(timeoutMs, 5000)
      );
      if (discRes && discRes.ok) {
        const list = await discRes.json();
        if (Array.isArray(list)) {
          const hit = list.find(
            (e) =>
              e &&
              (e.name === `third-party/${folderName}` ||
                String(e.name || "").endsWith(`/${folderName}`))
          );
          if (hit) knownGlobal = hit.type === "global";
        }
      }
    } catch {}

    const candidates = knownGlobal !== null ? [knownGlobal] : [false, true];
    let fellOutNonGit = false;
    for (const isGlobal of candidates) {
      try {
        const vRes = await fetchWithTimeout(
          "/api/extensions/version",
          {
            method: "POST",
            headers: { ...reqHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ extensionName: folderName, global: isGlobal })
          },
          timeoutMs
        );
        if (!vRes) continue;
        if (vRes.status === 404) continue;
        if (!vRes.ok) break;
        const data = await vRes.json();
        const commitHash = String(data?.currentCommitHash || "").trim();
        if (commitHash) {
          return {
            ok: true,
            hasUpdate: data?.isUpToDate === false,
            mode: "git",
            canAutoUpdate: true,
            extensionName: folderName,
            global: Boolean(isGlobal),
            branch: String(data?.currentBranchName || "main"),
            currentCommit: commitHash.slice(0, 7),
            remoteUrl: String(data?.remoteUrl || repoUrl).replace(/\.git$/i, ""),
            currentVersion
          };
        }
        fellOutNonGit = true;
        break;
      } catch {}
    }
    if (fellOutNonGit) {
      // Directory exists without Git metadata -> fall through to manifest semver check
    }
  }

  const urls = [
    `https://cdn.jsdelivr.net/gh/muzi9277/st-npc-life@main/manifest.json?t=${Date.now()}`,
    `https://raw.githubusercontent.com/muzi9277/st-npc-life/main/manifest.json?t=${Date.now()}`
  ];
  for (const u of urls) {
    try {
      const r = await fetchWithTimeout(u, { cache: "no-store" }, Math.min(timeoutMs, 6000));
      if (r && r.ok) {
        const j = await r.json();
        if (j?.version) {
          const remoteVersion = String(j.version).trim();
          const hasUpdate = currentVersion ? compareSemver(remoteVersion, currentVersion) > 0 : false;
          return {
            ok: true,
            hasUpdate,
            mode: "manual",
            canAutoUpdate: false,
            remoteVersion,
            currentVersion,
            remoteUrl: repoUrl
          };
        }
      }
    } catch {}
  }

  return { ok: false, hasUpdate: false, error: "未能连接仓库检查更新（请检查网络或代理）" };
}

/**
 * Pull the latest Git commit using SillyTavern's native /api/extensions/update endpoint.
 */
export async function applyPluginUpdate(
  host,
  { extensionName = "st-npc-life", global = false, timeoutMs = 30000, repoUrl = DEFAULT_REPO_URL } = {}
) {
  const st = host?.getST?.();
  const reqHeaders = typeof st?.getRequestHeaders === "function" ? st.getRequestHeaders() : null;
  if (!reqHeaders || typeof fetch !== "function") {
    return { ok: false, error: "当前环境不支持一键拉取更新，请前往酒馆「扩展 → 管理扩展」手动更新" };
  }
  try {
    const res = await fetchWithTimeout(
      "/api/extensions/update",
      {
        method: "POST",
        headers: { ...reqHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ extensionName, global: Boolean(global) })
      },
      timeoutMs
    );
    if (res.status === 403) {
      return { ok: false, error: "当前账号无权更新全局扩展，请使用管理员账号或在酒馆「管理扩展」中更新" };
    }
    if (!res.ok) {
      return { ok: false, error: "拉取更新失败（可能是本地修改过插件文件产生冲突或网络中断），请到酒馆「扩展 → 管理扩展」查看" };
    }
    const data = await res.json();
    return {
      ok: true,
      shortCommitHash: String(data?.shortCommitHash || ""),
      isUpToDate: Boolean(data?.isUpToDate),
      remoteUrl: String(data?.remoteUrl || repoUrl).replace(/\.git$/i, "")
    };
  } catch {
    return { ok: false, error: "拉取更新超时或网络中断，请稍后重试" };
  }
}
