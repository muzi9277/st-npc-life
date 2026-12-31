import { MAX_DIAGNOSTIC_LOGS } from "./constants.js";
import { estimateTokens, stripEjsTemplates } from "./text.js";

const diagnosticLogs = [];

export function recordDiagnostic(entry) {
  const row = {
    at: Date.now(),
    kind: String(entry.kind || "update"),
    status: String(entry.status || "ok"), // "ok" | "error" | "skipped" | "budget"
    durationMs: Number(entry.durationMs) || 0,
    tokens: Number(entry.tokens) || 0,
    worldbookChars: Number(entry.worldbookChars) || 0,
    cardChars: Number(entry.cardChars) || 0,
    replyChars: Number(entry.replyChars) || 0,
    model: String(entry.model || ""),
    route: String(entry.route || ""),
    detail: String(entry.detail || "")
  };
  diagnosticLogs.unshift(row);
  if (diagnosticLogs.length > MAX_DIAGNOSTIC_LOGS) diagnosticLogs.length = MAX_DIAGNOSTIC_LOGS;
  return row;
}

export function updateLatestDiagnostic(kind, patch = {}) {
  const k = String(kind || "update");
  const target = diagnosticLogs.find((x) => x && x.kind === k);
  if (!target || !patch || typeof patch !== "object") return null;
  if (patch.status != null) target.status = String(patch.status);
  if (patch.detail != null) target.detail = String(patch.detail);
  return target;
}

export function getDiagnosticLogs() {
  return [...diagnosticLogs];
}

export function getLastTokenStats() {
  const found = diagnosticLogs.find((x) => x.tokens > 0 && x.status === "ok");
  return found || diagnosticLogs.find((x) => x.tokens > 0) || null;
}

export function clearDiagnosticLogs() {
  diagnosticLogs.length = 0;
}

/**
 * Per-turn hard budget fuse to guarantee sub-API calls never spiral out of control.
 */
export function createTurnBudget(cap = 3) {
  let state = { turnKey: "", used: 0, cap: Math.max(0, Math.round(Number(cap) || 0)) };
  return {
    reset(turnKey, nextCap) {
      const cleanCap = Number.isFinite(Number(nextCap)) ? Math.max(0, Math.round(Number(nextCap))) : state.cap;
      if (state.turnKey === turnKey) {
        state.cap = cleanCap;
        return;
      }
      state = { turnKey: String(turnKey || ""), used: 0, cap: cleanCap };
    },
    take(bypass = false) {
      if (bypass) return { allowed: true, used: state.used, cap: state.cap };
      if (state.cap <= 0 || state.used >= state.cap) {
        return { allowed: false, used: state.used, cap: state.cap };
      }
      state.used += 1;
      return { allowed: true, used: state.used, cap: state.cap };
    },
    snapshot() {
      return { ...state };
    }
  };
}

export function isSubApiConfigured(settings) {
  const api = settings?.api || {};
  return Boolean(String(api.apiurl || "").trim() && String(api.model || "").trim());
}

function normalizeEndpoint(rawUrl) {
  const u = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!u) return "";
  if (/\/chat\/completions$/i.test(u)) return u;
  return `${u}/chat/completions`;
}

function normalizeModelsEndpoint(rawUrl) {
  const u = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!u) return "";
  if (/\/models$/i.test(u)) return u;
  if (/\/chat\/completions$/i.test(u)) return u.replace(/\/chat\/completions$/i, "/models");
  return `${u}/models`;
}

function normalizeRelayBaseUrl(rawUrl) {
  return String(rawUrl || "")
    .trim()
    .replace(/\/chat\/completions\/?$/i, "")
    .replace(/\/+$/, "");
}

function extractTextContent(rawContent) {
  if (typeof rawContent === "string") return rawContent;
  if (Array.isArray(rawContent)) {
    return rawContent.map((p) => (typeof p === "string" ? p : String(p?.text || ""))).join("");
  }
  return "";
}

function isMaxTokensConflict(msg) {
  const s = String(msg || "").toLowerCase();
  return (
    (s.includes("max_tokens") && s.includes("max_completion_tokens")) ||
    s.includes("cannot be set at the same time") ||
    s.includes("unsupported parameter: 'max_tokens'")
  );
}

function isMaxTokensRangeErr(msg) {
  const s = String(msg || "").toLowerCase();
  return (
    s.includes("max_tokens") &&
    (s.includes("range") ||
      s.includes("exceed") ||
      s.includes("too large") ||
      s.includes("invalid") ||
      s.includes("less than") ||
      s.includes("<=") ||
      s.includes("maximum") ||
      s.includes("between") ||
      s.includes("limit") ||
      s.includes("上限") ||
      s.includes("范围") ||
      s.includes("超出") ||
      s.includes("不能超过") ||
      s.includes("大于"))
  );
}

function isErrorTextPayload(text) {
  const s = String(text || "").trim();
  return s.startsWith("[API 错误]") || s.startsWith("[API Error]") || /^API Error:/i.test(s);
}

export function buildReasoningPayload(api, variant = "primary") {
  const level = String(api?.reasoningEffort || "default").trim().toLowerCase();
  if (!level || level === "default" || variant === "strip") return {};
  const hint = `${api?.model || ""} ${api?.apiurl || ""}`.toLowerCase();
  const isDeepSeekOrArk = /deepseek|volces|ark\.|doubao/i.test(hint);
  const isQwenOrSilicon = /qwen|dashscope|aliyuncs|siliconflow/i.test(hint);
  if (level === "off") {
    if (variant === "alt_off") {
      return isDeepSeekOrArk
        ? { enable_thinking: false }
        : isQwenOrSilicon
          ? { reasoning_effort: "none" }
          : { enable_thinking: false };
    }
    return isDeepSeekOrArk
      ? { thinking: { type: "disabled" } }
      : isQwenOrSilicon
        ? { enable_thinking: false }
        : { reasoning_effort: "none" };
  }
  if (level === "low" || level === "medium" || level === "high" || level === "max") {
    return { reasoning_effort: level };
  }
  return {};
}

function isReasoningParamErr(msg) {
  const s = String(msg || "");
  return (
    /(reasoning_effort|enable_thinking|thinking)/i.test(s) &&
    /(unsupported|unknown|unrecognized|invalid|unexpected|not allowed|extra_forbidden|does not support|不支持|无效|未知)/i.test(s)
  );
}

function isAutoRetryableFailure(err, opts = {}) {
  if (!err || opts?.noRetry === true || opts?.kind === "test") return false;
  if (err.isUserAbort || err.isTimeout || err.name === "AbortError") return false;
  const status = Number(err.status);
  if (status === 401 || status === 403 || status === 404 || status === 422) return false;
  if (status === 429 && opts?.noRetry429) return false;
  const msg = String(err.message || err);
  if (isMaxTokensConflict(msg) || isMaxTokensRangeErr(msg) || isReasoningParamErr(msg)) return false;
  if (/未配置|缺少副 API|附加请求体参数|网页 HTML|reasoning_content|failed to fetch|networkerror|load failed|cors/i.test(msg)) {
    return false;
  }
  if (status === 400 || status === 429) return true;
  if (status >= 500 && status <= 599) return true;
  if (/副 API (?:转发)?返回(?:内容)?为空/.test(msg)) return true;
  if (!Number.isFinite(status) || status === 0) {
    if (/\b(400|429|500|502|503|504)\b|prohibited_content|sensitive words|inappropriate content|econnreset|socket hang up/i.test(msg)) {
      return true;
    }
  }
  return false;
}

export function sleepWithAbort(ms, signal = null) {
  return new Promise((resolve, reject) => {
    const abortNow = () => {
      const err = new Error("已手动终止本次更新");
      err.name = "AbortError";
      err.isUserAbort = true;
      reject(err);
    };
    if (signal?.aborted) {
      abortNow();
      return;
    }
    const waitMs = Math.max(0, Number(ms) || 0);
    if (waitMs === 0) {
      resolve();
      return;
    }
    let timer = null;
    const onAbort = () => {
      if (timer) clearTimeout(timer);
      abortNow();
    };
    if (signal) {
      signal.addEventListener?.("abort", onAbort, { once: true });
    }
    timer = setTimeout(() => {
      if (signal) signal.removeEventListener?.("abort", onAbort);
      resolve();
    }, waitMs);
  });
}

const HTTP_HEADER_TOKEN_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const HTTP_HEADER_VALUE_RE = /^[\x20-\x7E\xA0-\xFF]*$/;
const FORBIDDEN_CUSTOM_HEADERS = new Set([
  "host",
  "content-length",
  "origin",
  "referer",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "upgrade",
  "te",
  "trailer",
  "cookie",
  "cookie2",
  "date",
  "dnt",
  "expect",
  "via",
  "accept-encoding",
  "access-control-request-headers",
  "access-control-request-method"
]);

function hashChatIdToHex(chatId) {
  const s = String(chatId ?? "").trim();
  if (!s) return "default";
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

function mergeHttpHeaders(baseHeaders = {}, customHeaders = {}) {
  const out = {};
  const keyMap = new Map();
  const assign = (src) => {
    if (!src || typeof src !== "object") return;
    for (const [k, v] of Object.entries(src)) {
      const lower = String(k).toLowerCase();
      if (keyMap.has(lower)) {
        delete out[keyMap.get(lower)];
      }
      keyMap.set(lower, k);
      out[k] = String(v);
    }
  };
  assign(baseHeaders);
  assign(customHeaders);
  return out;
}

/**
 * Safely parse user-supplied custom HTTP headers (JSON object or multiline Key: Value).
 * - Replaces {{chatId}} with a stable pure-ASCII 16-char hex digest (or "default" when empty).
 * - Rejects invalid HTTP tokens, browser-forbidden headers, and non-Latin-1 values to prevent fetch TypeError.
 * - Never throws; logs console.warn and skips malformed entries.
 */
export function parseCustomHeaders(rawText, context = {}) {
  const trimmed = String(rawText ?? "").trim();
  if (!trimmed) return {};
  const safeChatToken = hashChatIdToHex(context?.chatId);
  const out = {};
  const lowerKeys = new Map();

  const pushHeader = (rawKey, rawVal, sourceLabel) => {
    const key = String(rawKey ?? "").trim();
    if (!key) {
      console.warn(`[NPCLife v4] 自定义请求头已忽略（键为空）: ${sourceLabel}`);
      return;
    }
    const lower = key.toLowerCase();
    if (!HTTP_HEADER_TOKEN_RE.test(key)) {
      console.warn(`[NPCLife v4] 自定义请求头已忽略（非法 Header 名称）: ${key}`);
      return;
    }
    if (FORBIDDEN_CUSTOM_HEADERS.has(lower) || lower.startsWith("proxy-") || lower.startsWith("sec-")) {
      console.warn(`[NPCLife v4] 自定义请求头已忽略（受限请求头）: ${key}`);
      return;
    }
    if (rawVal === undefined || rawVal === null || typeof rawVal === "object") {
      console.warn(`[NPCLife v4] 自定义请求头已忽略（值不是文本）: ${key}`);
      return;
    }
    const val = String(rawVal)
      .replace(/\{\{\s*chatId\s*\}\}/gi, safeChatToken)
      .replace(/[\r\n]+/g, "")
      .trim();
    if (!HTTP_HEADER_VALUE_RE.test(val)) {
      console.warn(`[NPCLife v4] 自定义请求头已忽略（值含非 ASCII/Latin-1 或控制字符）: ${key}`);
      return;
    }
    if (lowerKeys.has(lower)) {
      delete out[lowerKeys.get(lower)];
    }
    lowerKeys.set(lower, key);
    out[key] = val;
  };

  let parsedJson = null;
  let jsonTried = false;
  try {
    parsedJson = JSON.parse(trimmed);
    jsonTried = true;
  } catch {
    if (trimmed.startsWith("{")) {
      console.warn("[NPCLife v4] 自定义请求头 JSON 解析失败，已安全忽略本次自定义请求头");
      return {};
    }
  }
  if (jsonTried) {
    if (!parsedJson || typeof parsedJson !== "object" || Array.isArray(parsedJson)) {
      console.warn("[NPCLife v4] 自定义请求头 JSON 必须是键值对象，已安全忽略");
      return {};
    }
    for (const [k, v] of Object.entries(parsedJson)) {
      pushHeader(k, v, `JSON.${k}`);
    }
    return out;
  }

  const lines = trimmed.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("#") || line.startsWith("//")) continue;
    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) {
      console.warn(`[NPCLife v4] 自定义请求头第 ${i + 1} 行缺少冒号或键为空，已跳过`);
      continue;
    }
    const key = line.slice(0, colonIdx);
    const val = line.slice(colonIdx + 1);
    pushHeader(key, val, `第 ${i + 1} 行`);
  }
  return out;
}

function parseExtraBodyJson(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  let parsed;
  try {
    parsed = JSON.parse(s);
  } catch {
    throw new Error('附加请求体参数（extraBody）必须是合法的 JSON 对象，例如 {"enable_thinking":false}');
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error('附加请求体参数（extraBody）必须是 JSON 对象，例如 {"enable_thinking":false}');
  }
  return parsed;
}

function parseChatCompletionResponse(rawText, res, opts = {}) {
  let data = null;
  try {
    data = JSON.parse(rawText);
  } catch {}

  if (!res.ok) {
    const arrErrMsg = Array.isArray(data) ? data[0]?.error?.message : "";
    const errMsg = data?.error?.message || arrErrMsg || data?.message || rawText.slice(0, 260) || `HTTP ${res.status}`;
    const err = new Error(errMsg);
    err.status = res.status;
    throw err;
  }

  if (!data && /^\s*</.test(rawText)) {
    throw new Error("副 API 返回了网页 HTML 而非 JSON，请检查 API 地址末尾是否缺少 /v1");
  }

  const choice = data?.choices?.[0];
  const content = extractTextContent(choice?.message?.content ?? choice?.text ?? "");
  const reasoning = extractTextContent(choice?.message?.reasoning_content ?? choice?.message?.reasoning ?? "");
  const finishReason = String(choice?.finish_reason || "");
  const str = content.trim();
  if (!str) {
    if (reasoning.trim()) {
      if (opts.kind === "test") {
        return { text: '{"ok":true}', truncated: finishReason === "length", reasoningOnly: true, finishReason };
      }
      const rErr = new Error(
        "副 API 仅输出了思考过程（reasoning_content），正文为空——请将最大输出 Token 调至 8192~16384 或关闭模型的深度思考"
      );
      rErr.finishReason = finishReason;
      throw rErr;
    }
    const emptyErr = new Error("副 API 返回内容为空");
    emptyErr.isEmptyReply = true;
    emptyErr.finishReason = finishReason;
    throw emptyErr;
  }
  if (isErrorTextPayload(str)) {
    const pErr = new Error(`接口返回错误: ${str}`);
    pErr.finishReason = finishReason;
    throw pErr;
  }
  return { text: str, truncated: finishReason === "length", reasoningOnly: false, finishReason };
}

async function fetchDirectOnce(api, messages, maxTokens, signal, opts = {}) {
  const url = normalizeEndpoint(api.apiurl);
  const baseHeaders = { "Content-Type": "application/json" };
  if (api.key && String(api.key).trim()) {
    baseHeaders.Authorization = `Bearer ${String(api.key).trim()}`;
  }
  const headers = mergeHttpHeaders(baseHeaders, opts.customHeaders);
  const body = {
    model: String(api.model).trim(),
    messages,
    stream: false
  };
  if (api.sendTemperature !== false) {
    body.temperature = Number.isFinite(Number(api.temperature)) ? Number(api.temperature) : 0.5;
  }
  if (maxTokens != null && Number(maxTokens) > 0) {
    body.max_tokens = Math.round(Number(maxTokens));
  }
  Object.assign(body, buildReasoningPayload(api, opts.reasoningVariant || "primary"));
  const extra = parseExtraBodyJson(api.extraBody);
  if (extra) {
    Object.assign(body, extra);
  }

  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal
  });
  const rawText = await res.text();
  return parseChatCompletionResponse(rawText, res, opts);
}

async function fetchViaStBackendOnce(host, api, messages, maxTokens, signal, opts = {}) {
  const st = host?.getST?.();
  const reqHeaders = typeof st?.getRequestHeaders === "function" ? st.getRequestHeaders() : null;
  const reverseProxy = normalizeRelayBaseUrl(api.apiurl);
  const proxyKey = String(api.key || "").trim();
  const model = String(api.model || "").trim();
  if (!reverseProxy || !model) {
    throw new Error("酒馆转发模式缺少副 API 地址或模型名称，已中止请求以防误走主接口");
  }
  const cleanMessages = messages.map((m) => ({
    role: m.role || "user",
    content: stripEjsTemplates(String(m.content || ""))
  }));
  const customHeaders = opts.customHeaders && typeof opts.customHeaders === "object" ? opts.customHeaders : {};
  const hasCustomHeaders = Object.keys(customHeaders).length > 0;
  const reasoningExtra = buildReasoningPayload(api, opts.reasoningVariant || "primary");
  const extra = parseExtraBodyJson(api.extraBody);
  const body = {
    chat_completion_source: hasCustomHeaders ? "custom" : "openai",
    model,
    messages: cleanMessages,
    stream: false
  };
  if (hasCustomHeaders) {
    body.custom_url = reverseProxy;
    const relayHeaders = mergeHttpHeaders(proxyKey ? { Authorization: `Bearer ${proxyKey}` } : {}, customHeaders);
    body.custom_include_headers = JSON.stringify(relayHeaders);
    const includeBody = {
      ...(reasoningExtra && typeof reasoningExtra === "object" ? reasoningExtra : {}),
      ...(extra || {})
    };
    if (Object.keys(includeBody).length > 0) {
      body.custom_include_body = JSON.stringify(includeBody);
    }
  } else {
    body.reverse_proxy = reverseProxy;
    body.proxy_password = proxyKey;
  }
  if (api.sendTemperature !== false) {
    body.temperature = Number.isFinite(Number(api.temperature)) ? Number(api.temperature) : 0.5;
  }
  if (maxTokens != null && Number(maxTokens) > 0) {
    body.max_tokens = Math.round(Number(maxTokens));
  }
  if (reasoningExtra && typeof reasoningExtra === "object") {
    Object.assign(body, reasoningExtra);
  }
  if (extra) {
    Object.assign(body, extra);
  }

  const res = await fetch("/api/backends/chat-completions/generate", {
    method: "POST",
    headers: { ...(reqHeaders || {}), "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal
  });
  const rawText = await res.text();
  return parseChatCompletionResponse(rawText, res, opts);
}

async function callViaTavernRelayOnce(host, api, messages, maxTokens, timeoutMs = 180000, externalSignal = null) {
  const th = host.getTH?.();
  if (!th || typeof th.generateRaw !== "function") {
    throw new Error("未检测到酒馆转发接口（TavernHelper.generateRaw），请在「接口」开启直连模式");
  }
  if (externalSignal?.aborted) {
    const err = new Error("已手动终止本次更新");
    err.name = "AbortError";
    err.isUserAbort = true;
    throw err;
  }
  // CRITICAL: Pass non-empty ordered_prompts + max_chat_history: 0 so ST NEVER injects main chat history!
  // Strip raw EJS tags (<% ... %>) so TavernHelper/ST-Prompt-Template never compiles broken worldbook/prose scripts!
  const orderedPrompts = messages.map((m) => ({
    role: m.role || "user",
    content: stripEjsTemplates(String(m.content || ""))
  }));
  const customApi = {
    apiurl: normalizeRelayBaseUrl(api.apiurl),
    key: String(api.key || "").trim(),
    model: String(api.model).trim()
  };
  if (!customApi.apiurl || !customApi.model) {
    throw new Error("酒馆转发模式缺少副 API 地址或模型名称，已中止请求以防误走主接口");
  }
  if (api.sendTemperature !== false) {
    customApi.temperature = Number.isFinite(Number(api.temperature)) ? Number(api.temperature) : 0.5;
  }
  if (maxTokens != null && Number(maxTokens) > 0) {
    customApi.max_tokens = Math.round(Number(maxTokens));
  }

  const genId = `nl4_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  let timer = null;
  let onExternalAbort = null;
  let raw;
  try {
    raw = await Promise.race([
      th.generateRaw({
        generation_id: genId,
        ordered_prompts: orderedPrompts,
        custom_api: customApi,
        max_chat_history: 0,
        should_stream: false,
        should_silence: true
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error(`请求超时（>${Math.round(timeoutMs / 1000)}s）`);
          err.name = "AbortError";
          err.isTimeout = true;
          reject(err);
        }, timeoutMs);
        if (externalSignal) {
          onExternalAbort = () => {
            // Do NOT call th.stopGenerationById here: TavernHelper emits global GENERATION_STOPPED, which kills other plugins' ST requests.
            const err = new Error("已手动终止本次更新");
            err.name = "AbortError";
            err.isUserAbort = true;
            reject(err);
          };
          externalSignal.addEventListener("abort", onExternalAbort, { once: true });
        }
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    if (externalSignal && onExternalAbort) {
      externalSignal.removeEventListener?.("abort", onExternalAbort);
    }
  }
  const str = String(raw || "").trim();
  if (!str) throw new Error("副 API 转发返回为空");
  if (/^\s*</.test(str)) {
    throw new Error("副 API 转发返回了网页 HTML 而非 JSON，请检查 API 地址是否正确");
  }
  if (isErrorTextPayload(str)) throw new Error(`接口返回错误: ${str}`);
  return { text: str, truncated: false, reasoningOnly: false };
}

/**
 * Call secondary API ONLY. NEVER falls back to SillyTavern's main chat model!
 */
export async function callSubApi(host, settings, messages, opts = {}) {
  const started = Date.now();
  const kind = opts.kind || "update";
  const tokens = estimateTokens(messages);

  if (!isSubApiConfigured(settings)) {
    recordDiagnostic({
      kind,
      status: "skipped",
      tokens: 0,
      detail: "未配置副 API（已跳过，绝不调用主模型）"
    });
    return { ok: false, skipped: true, reason: "未配置副 API（请在「接口」填写接口地址与模型）" };
  }

  if (opts.budget) {
    const gate = opts.budget.take(Boolean(opts.bypassBudget));
    if (!gate.allowed) {
      recordDiagnostic({
        kind,
        status: "budget",
        tokens: 0,
        detail: `已达本轮上限 ${gate.used}/${gate.cap} 次，已熔断`
      });
      return { ok: false, skipped: true, budgetBlocked: true, reason: `已达本轮上限 ${gate.used}/${gate.cap}` };
    }
  }

  const api = settings.api;
  const route = api.direct !== false ? "直连" : "酒馆转发";
  const timeoutMs = Math.max(15, Math.min(300, Number(api.timeoutSec) || 180)) * 1000;
  let maxTokens = opts.maxTokens != null ? opts.maxTokens : Number(api.maxTokens) || 4096;
  const chatId = host?.chat?.currentChatId?.() || "";
  const customHeaders = parseCustomHeaders(api.customHeaders, { chatId });
  const hasCustomHeaders = Object.keys(customHeaders).length > 0;

  const externalSignal = opts.signal || null;
  const execOnce = async (mt, reasoningVariant = "primary") => {
    if (externalSignal?.aborted) {
      const err = new Error("已手动终止本次更新");
      err.name = "AbortError";
      err.isUserAbort = true;
      throw err;
    }
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    let abortedByUser = false;
    let timedOutByTimer = false;
    const onExtAbort = () => {
      abortedByUser = true;
      try {
        controller?.abort();
      } catch {}
    };
    if (externalSignal) {
      externalSignal.addEventListener?.("abort", onExtAbort, { once: true });
    }
    const timer = controller
      ? setTimeout(() => {
          timedOutByTimer = true;
          controller.abort();
        }, timeoutMs)
      : null;
    try {
      if (api.direct !== false) {
        return await fetchDirectOnce(api, messages, mt, controller?.signal, { kind, reasoningVariant, customHeaders });
      }
      const st = host?.getST?.();
      if (typeof st?.getRequestHeaders === "function" && typeof fetch === "function") {
        return await fetchViaStBackendOnce(host, api, messages, mt, controller?.signal, { kind, reasoningVariant, customHeaders });
      }
      return await callViaTavernRelayOnce(host, api, messages, mt, timeoutMs, externalSignal);
    } catch (err) {
      if (abortedByUser || externalSignal?.aborted || err?.isUserAbort) {
        const abortErr = new Error("已手动终止本次更新");
        abortErr.name = "AbortError";
        abortErr.isUserAbort = true;
        throw abortErr;
      }
      if (timedOutByTimer && err && typeof err === "object") {
        err.isTimeout = true;
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener?.("abort", onExtAbort);
      }
    }
  };

  const runWithParamFallbacks = async () => {
    try {
      return await execOnce(maxTokens, "primary");
    } catch (err) {
      if (err?.isUserAbort || externalSignal?.aborted) throw err;
      const msg = String(err?.message || err);
      if (isMaxTokensConflict(msg)) {
        return await execOnce(null, "primary");
      }
      if (isMaxTokensRangeErr(msg) && maxTokens != null) {
        try {
          return await execOnce(null, "primary");
        } catch (omitErr) {
          if (maxTokens > 8192) {
            return await execOnce(8192, "primary");
          }
          throw omitErr;
        }
      }
      if (
        api.reasoningEffort &&
        api.reasoningEffort !== "default" &&
        isReasoningParamErr(msg)
      ) {
        if (api.reasoningEffort === "off") {
          try {
            return await execOnce(maxTokens, "alt_off");
          } catch (altErr) {
            if (isReasoningParamErr(altErr?.message || altErr)) {
              return await execOnce(maxTokens, "strip");
            }
            throw altErr;
          }
        }
        return await execOnce(maxTokens, "strip");
      }
      throw err;
    }
  };

  const rawCfgRetry = opts.retryCount != null ? Number(opts.retryCount) : Number(api?.apiRetryCount);
  const maxRetries =
    opts.noRetry === true || opts.kind === "test"
      ? 0
      : Number.isFinite(rawCfgRetry)
        ? Math.max(0, Math.min(3, Math.round(rawCfgRetry)))
        : 1;
  const delayMs = Number.isFinite(Number(opts.retryDelayMs))
    ? Math.max(0, Number(opts.retryDelayMs))
    : 1200;

  let retryUsed = 0;
  try {
    let result;
    for (;;) {
      try {
        result = await runWithParamFallbacks();
        break;
      } catch (err) {
        if (
          retryUsed >= maxRetries ||
          err?.isUserAbort ||
          externalSignal?.aborted ||
          !isAutoRetryableFailure(err, opts)
        ) {
          throw err;
        }
        await sleepWithAbort(delayMs, externalSignal);
        retryUsed += 1;
      }
    }

    const text = result.text;
    const truncated = Boolean(result.truncated);
    const reasoningOnly = Boolean(result.reasoningOnly);
    const durationMs = Date.now() - started;
    const baseDetail = truncated
      ? `成功但输出被截断（返回 ${text.length} 字，建议在「接口」调大最大输出 Token）`
      : `成功（返回 ${text.length} 字）`;
    recordDiagnostic({
      kind,
      status: "ok",
      durationMs,
      tokens,
      worldbookChars: opts.worldbookChars || 0,
      cardChars: opts.cardChars || 0,
      replyChars: opts.replyChars || 0,
      model: api.model,
      route,
      detail: retryUsed > 0 ? `${baseDetail}（失败自动重试 ${retryUsed} 次后成功）` : baseDetail
    });
    return {
      ok: true,
      text,
      truncated,
      reasoningOnly,
      finishReason: String(result.finishReason || ""),
      tokens,
      durationMs,
      route,
      retried: retryUsed > 0,
      retryCount: retryUsed
    };
  } catch (err) {
    const durationMs = Date.now() - started;
    if (err?.isUserAbort || externalSignal?.aborted) {
      const abortDetail =
        api.direct === false
          ? "已手动终止（酒馆转发模式已发送停止信号并作废返回；下轮将连同本楼一并补齐）"
          : "已手动终止本次请求（已切断网络，下轮更新会自动连同本楼一起补齐）";
      recordDiagnostic({
        kind,
        status: "skipped",
        durationMs,
        tokens,
        worldbookChars: opts.worldbookChars || 0,
        cardChars: opts.cardChars || 0,
        replyChars: opts.replyChars || 0,
        model: api.model,
        route,
        detail: abortDetail
      });
      return { ok: false, aborted: true, skipped: true, reason: "已手动终止本次更新", tokens, durationMs, route };
    }
    let reason =
      err?.isTimeout === true
        ? `请求超时（>${Math.round(timeoutMs / 1000)}s）`
        : err?.name === "AbortError"
          ? `请求被外部中断（耗时 ${(durationMs / 1000).toFixed(1)}s，非超时；如正使用酒馆转发或并发扩展，建议切「浏览器直连」或稍后重试）`
          : String(err?.message || err);
    if (reason.trim() === "<none>" && durationMs >= 100000) {
      reason += "（疑似上游/反代约 120s 网关超时断流，建议压低输入 Token 或调低思考程度）";
    }
    if (api.direct === false && /abort|cancel|interrupt|stop|中止|中断/i.test(reason)) {
      reason += "（酒馆转发模式在开始新一轮正文时可能被酒馆中断；建议在「接口」开启「浏览器直连」实现与主正文真正并行续跑）";
    }
    if (api.direct !== false && /failed to fetch|networkerror|load failed|cors/i.test(reason)) {
      reason += hasCustomHeaders
        ? "（疑似浏览器跨域 CORS 拦截，可能因接口服务端未放行自定义请求头的 CORS 跨域；请在「接口」关闭「浏览器直连」改走酒馆转发）"
        : "（疑似浏览器跨域 CORS 拦截，请在「接口」关闭「浏览器直连」改走酒馆转发）";
    }
    if (retryUsed > 0) {
      reason += `（已自动重试 ${retryUsed} 次仍失败）`;
    }
    recordDiagnostic({
      kind,
      status: "error",
      durationMs,
      tokens,
      worldbookChars: opts.worldbookChars || 0,
      cardChars: opts.cardChars || 0,
      replyChars: opts.replyChars || 0,
      model: api.model,
      route,
      detail: reason
    });
    return {
      ok: false,
      error: reason,
      status: Number(err?.status) || 0,
      isTimeout: Boolean(err?.isTimeout),
      finishReason: String(err?.finishReason || ""),
      isEmptyReply: Boolean(err?.isEmptyReply),
      tokens,
      durationMs,
      route,
      retried: retryUsed > 0,
      retryCount: retryUsed
    };
  }
}

export async function testSubApiConnection(host, settings) {
  return await callSubApi(
    host,
    settings,
    [
      { role: "system", content: "You are a connectivity test. Reply with a single JSON object: {\"ok\":true}" },
      { role: "user", content: "ping" }
    ],
    { kind: "test", bypassBudget: true, maxTokens: 1024, noRetry429: true }
  );
}

/**
 * Fetch available model IDs from GET {apiurl}/models (or TavernHelper.getModelList when relay mode is used).
 */
export async function fetchModelList(host, settings) {
  const api = settings?.api || {};
  const rawUrl = String(api.apiurl || "").trim();
  if (!rawUrl) {
    return { ok: false, models: [], error: "请先填写 API 地址" };
  }
  const chatId = host?.chat?.currentChatId?.() || "";
  const customHeaders = parseCustomHeaders(api.customHeaders, { chatId });
  const hasCustomHeaders = Object.keys(customHeaders).length > 0;

  // Relay mode: when custom headers are set, use ST backend status endpoint to forward custom_include_headers
  if (api.direct === false) {
    const st = host?.getST?.();
    if (hasCustomHeaders && typeof st?.getRequestHeaders === "function" && typeof fetch === "function") {
      try {
        const proxyKey = String(api.key || "").trim();
        const relayHeaders = mergeHttpHeaders(proxyKey ? { Authorization: `Bearer ${proxyKey}` } : {}, customHeaders);
        const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 20000) : null;
        try {
          const res = await fetch("/api/backends/chat-completions/status", {
            method: "POST",
            headers: { ...(st.getRequestHeaders() || {}), "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_completion_source: "custom",
              custom_url: normalizeRelayBaseUrl(rawUrl),
              custom_include_headers: JSON.stringify(relayHeaders)
            }),
            signal: controller?.signal
          });
          const text = await res.text();
          if (!res.ok) {
            return { ok: false, models: [], error: `HTTP ${res.status}: ${text.slice(0, 160)}` };
          }
          const data = JSON.parse(text);
          const rawList = Array.isArray(data?.data)
            ? data.data
            : Array.isArray(data?.models)
              ? data.models
              : Array.isArray(data)
                ? data
                : [];
          const ids = rawList
            .map((m) => (typeof m === "string" ? m : String(m?.id || m?.name || "").replace(/^models\//, "")))
            .filter(Boolean)
            .sort();
          const unique = Array.from(new Set(ids));
          if (!unique.length) return { ok: false, models: [], error: "接口返回的模型列表为空" };
          return { ok: true, models: unique };
        } finally {
          if (timer) clearTimeout(timer);
        }
      } catch (err) {
        return { ok: false, models: [], error: err?.name === "AbortError" ? "获取模型列表超时" : String(err?.message || err) };
      }
    }
    const th = host?.getTH?.();
    if (th && typeof th.getModelList === "function") {
      try {
        const list = await th.getModelList({ apiurl: rawUrl, key: String(api.key || "").trim() });
        if (Array.isArray(list) && list.length) {
          const ids = list
            .map((x) => (typeof x === "string" ? x : x?.id || x?.name || ""))
            .filter(Boolean)
            .sort();
          if (ids.length) return { ok: true, models: Array.from(new Set(ids)) };
        }
      } catch {}
    }
  }

  const url = normalizeModelsEndpoint(rawUrl);
  const baseHeaders = {};
  if (api.key && String(api.key).trim()) {
    baseHeaders.Authorization = `Bearer ${String(api.key).trim()}`;
  }
  const headers = mergeHttpHeaders(baseHeaders, customHeaders);

  try {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 20000) : null;
    try {
      const res = await fetch(url, { method: "GET", headers, signal: controller?.signal });
      const text = await res.text();
      if (!res.ok) {
        return { ok: false, models: [], error: `HTTP ${res.status}: ${text.slice(0, 160)}` };
      }
      const data = JSON.parse(text);
      const rawList = Array.isArray(data?.data)
        ? data.data
        : Array.isArray(data?.models)
          ? data.models
          : Array.isArray(data)
            ? data
            : [];
      const ids = rawList
        .map((m) => (typeof m === "string" ? m : String(m?.id || m?.name || "").replace(/^models\//, "")))
        .filter(Boolean)
        .sort();
      const unique = Array.from(new Set(ids));
      if (!unique.length) return { ok: false, models: [], error: "接口返回的模型列表为空" };
      return { ok: true, models: unique };
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch (err) {
    let errMsg = err?.name === "AbortError" ? "获取模型列表超时" : String(err?.message || err);
    if (api.direct !== false && /failed to fetch|networkerror|load failed|cors/i.test(errMsg)) {
      errMsg += hasCustomHeaders
        ? "（疑似浏览器跨域 CORS 拦截，可能因接口服务端未放行自定义请求头的 CORS 跨域；请在「接口」关闭「浏览器直连」改走酒馆转发）"
        : "（疑似浏览器跨域 CORS 拦截，请在「接口」关闭「浏览器直连」改走酒馆转发）";
    }
    return {
      ok: false,
      models: [],
      error: errMsg
    };
  }
}

/**
 * Strip markdown fences, prose wrappers, and repair truncated JSON (Gemini 3.8f / Flash friendly).
 */
export function repairTruncatedJson(raw) {
  let s = String(raw || "").trim();
  if (!s) return "";
  // Remove trailing incomplete escape
  if (s.endsWith("\\")) s = s.slice(0, -1);

  let inStr = false;
  let esc = false;
  const stack = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) {
        esc = false;
      } else if (ch === "\\") {
        esc = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
    } else if (ch === "{") {
      stack.push("}");
    } else if (ch === "[") {
      stack.push("]");
    } else if (ch === "}" || ch === "]") {
      if (stack.length && stack[stack.length - 1] === ch) stack.pop();
    }
  }

  let fixed = s;
  if (inStr) fixed += '"';
  fixed = fixed.replace(/,\s*$/, "");
  // If ending right after a colon (e.g., `"key":`), append null
  if (/:\s*$/.test(fixed)) fixed += "null";
  while (stack.length) {
    fixed = fixed.replace(/,\s*$/, "");
    fixed += stack.pop();
  }
  return fixed;
}

const JSON_COT_TAGS =
  "think_nya|think|thinking|thought|thoughts|thought_process|cot|cot_block|chain_of_thought|reasoning|analysis|reflection|scratchpad|scratch|draft|drafting|pre_thought|inner_thought|inner_monologue|monologue|planning|plan|director_think|director_note|思考|思考过程|思维链|推理|推理过程|构思|构思草稿|草稿|起草|剧情规划|导演思考";
const JSON_COT_CLOSED_RE = new RegExp(`<\\s*(${JSON_COT_TAGS})(?=[\\s>/])[^>]*>[\\s\\S]*?<\\s*\\/\\s*\\1\\s*>`, "gi");
const JSON_COT_ORPHAN_RE = new RegExp(`^([\\s\\S]*?)<\\s*\\/\\s*(?:${JSON_COT_TAGS})\\s*>`, "i");

function escapeRawNewlinesInJsonStrings(str) {
  let out = "";
  let inStr = false;
  let esc = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inStr) {
      if (esc) {
        out += ch;
        esc = false;
      } else if (ch === "\\") {
        out += ch;
        esc = true;
      } else if (ch === '"') {
        out += ch;
        inStr = false;
      } else if (ch === "\r") {
        // drop raw CR inside JSON string
      } else if (ch === "\n") {
        out += "\\n";
      } else {
        out += ch;
      }
      continue;
    }
    if (ch === '"') inStr = true;
    out += ch;
  }
  return out;
}

function tryParseJsonSlice(rawSlice) {
  const base = String(rawSlice || "").trim();
  if (!base) return null;
  const candidateVariants = [base];
  if (/^\{\{\s*"/.test(base)) {
    candidateVariants.push(base.slice(1));
  }
  const attempts = [];
  for (const cand of candidateVariants) {
    const lastBrace = cand.lastIndexOf("}");
    const lastBracket = cand.lastIndexOf("]");
    const end = Math.max(lastBrace, lastBracket);
    const trimmed = end > 0 ? cand.slice(0, end + 1) : cand;
    const escapedTrimmed = escapeRawNewlinesInJsonStrings(trimmed);
    const escapedFull = escapeRawNewlinesInJsonStrings(cand);
    attempts.push(
      trimmed,
      trimmed.replace(/,\s*([}\]])/g, "$1"),
      escapedTrimmed,
      escapedTrimmed.replace(/,\s*([}\]])/g, "$1"),
      repairTruncatedJson(escapedFull.replace(/,\s*([}\]])/g, "$1"))
    );
  }
  for (const attempt of attempts) {
    if (!attempt) continue;
    try {
      const parsed = JSON.parse(attempt);
      if (parsed && typeof parsed === "object") {
        return parsed;
      }
    } catch {}
  }
  return null;
}

/**
 * Linear string-aware scan extracting balanced top-level `{...}` blocks.
 * Recovers valid JSON when unknown preset/CoT prose before the JSON contains stray `[` or `{`.
 */
function extractBalancedJsonObjects(str) {
  const out = [];
  let depth = 0;
  let start = -1;
  let inStr = false;
  let esc = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"' && depth > 0) {
      inStr = true;
    } else if (ch === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === "}") {
      if (depth > 0) {
        depth--;
        if (depth === 0 && start >= 0) {
          out.push(str.slice(start, i + 1));
          start = -1;
        }
      }
    }
  }
  return out;
}

export function parseJsonRobust(raw) {
  let text = String(raw || "").trim();
  if (!text) return { ok: false, error: "空响应" };

  // Strip reasoning/CoT tags (including <draft>, Chinese preset tags & prefill-orphan closings)
  for (let i = 0; i < 2; i++) {
    text = text.replace(JSON_COT_CLOSED_RE, "");
  }
  const orphanClose = text.match(JSON_COT_ORPHAN_RE);
  if (orphanClose) {
    const afterClose = text.slice(orphanClose[0].length).trim();
    if (afterClose.includes("{") || afterClose.includes("[")) {
      text = afterClose;
    }
  }
  text = text.trim();

  // Reject unclosed opening CoT/thinking tags so JSON fragments inside truncated thoughts are never parsed!
  const JSON_COT_OPEN_RE = new RegExp(`<\\s*(?:${JSON_COT_TAGS})(?=[\\s>/])[^>]*>`, "i");
  if (JSON_COT_OPEN_RE.test(text)) {
    return {
      ok: false,
      error: "思考过程被截断，未输出正文 JSON（请调大最大输出 Token 或关闭深度思考）",
      truncatedThinking: true
    };
  }

  const fullCleanText = text;

  // Scan ALL closed fenced blocks and prefer the last valid JSON-like fence
  const closedFences = [...text.matchAll(/```([^\n`]*)\s*([\s\S]*?)```/gi)];
  let pickedFence = "";
  for (const m of closedFences) {
    const lang = String(m[1] || "").trim().toLowerCase();
    const body = String(m[2] || "").trim();
    if (!body) continue;
    if (lang === "json" || body.startsWith("{") || body.startsWith("[")) {
      pickedFence = body;
    }
  }
  if (pickedFence) {
    text = pickedFence;
  } else {
    const fenceOpen = text.match(/```(?:json)?\s*([\s\S]*)$/i);
    if (fenceOpen) text = fenceOpen[1].trim();
  }

  if (!fullCleanText.includes("{") && !fullCleanText.includes("[")) {
    return { ok: false, error: "未找到 JSON 起始符号" };
  }

  const firstBrace = text.indexOf("{");
  const firstBracket = text.indexOf("[");
  let start = -1;
  if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) start = firstBrace;
  else if (firstBracket !== -1) start = firstBracket;

  // Fast path: standard extraction from first `{` or `[`
  if (start !== -1) {
    const fastParsed = tryParseJsonSlice(text.slice(start));
    if (fastParsed) {
      return { ok: true, data: fastParsed };
    }
  }

  // Fallback A: unknown preset/CoT XML wrapper (e.g. <custom_cot>...</custom_cot>{...})
  const closeTagMatches = [...fullCleanText.matchAll(/<\s*\/\s*[a-zA-Z\u4e00-\u9fff][a-zA-Z0-9_\-:\u4e00-\u9fff]*\s*>/g)];
  for (let i = closeTagMatches.length - 1; i >= 0; i--) {
    const m = closeTagMatches[i];
    const tail = fullCleanText.slice(m.index + m[0].length).trim();
    if (!tail) continue;
    const tb = tail.indexOf("{");
    const tbr = tail.indexOf("[");
    const tStart = tb !== -1 && (tbr === -1 || tb < tbr) ? tb : tbr;
    if (tStart === -1) continue;
    const tailParsed = tryParseJsonSlice(tail.slice(tStart));
    if (tailParsed) {
      return { ok: true, data: tailParsed };
    }
  }

  // Fallback B: stray `[` or `{` inside preamble prose before the real JSON object
  const balanced = extractBalancedJsonObjects(fullCleanText);
  if (balanced.length) {
    // Prefer the longest valid top-level object (ties broken by last occurrence)
    const ranked = balanced
      .map((chunk, idx) => ({ chunk, idx }))
      .sort((a, b) => b.chunk.length - a.chunk.length || b.idx - a.idx);
    for (const item of ranked) {
      const parsed = tryParseJsonSlice(item.chunk);
      if (parsed && !Array.isArray(parsed)) {
        return { ok: true, data: parsed };
      }
    }
  }

  // Fallback C: unmatched `{` in preamble broke brace balance, or trailing JSON is truncated — probe `{"` starts
  const keyStarts = [...fullCleanText.matchAll(/\{\s*"/g)];
  let bestFallback = null;
  let bestScore = -1;
  const probeList =
    keyStarts.length <= 12
      ? keyStarts
      : [...keyStarts.slice(0, 6), ...keyStarts.slice(-6)];
  for (const m of probeList) {
    const slice = fullCleanText.slice(m.index);
    const parsed = tryParseJsonSlice(slice);
    if (parsed && !Array.isArray(parsed)) {
      const score = Object.keys(parsed).length * 1000 + JSON.stringify(parsed).length;
      if (score > bestScore) {
        bestScore = score;
        bestFallback = parsed;
      }
    }
  }
  if (bestFallback) {
    return { ok: true, data: bestFallback };
  }

  return { ok: false, error: "JSON 解析失败（含截断修复）" };
}
