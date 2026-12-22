
/* GapShap CBT AI v5.3 | classic script, load before phase2-patch.js.
   Requests are isolated by actual key, including after key reordering.
   Configuration is a strict allowlist. Model listing is diagnostic only. */
const CBT_AI_PRO_SESSION_KEY = "cbt_pro_audit_session_v2";
const CBT_AI_MODELS_SESS_KEY = "cbt_ai_models_cache_v49";
const CBT_AI_MODEL_CB_SESS_KEY = "cbt_ai_model_cb_v49";
const CBT_AI_TOP3 = Object.freeze(["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.6-flash"]);
let aiLiveModelsCache = { key: "", tier1: [], judge: [], tier2: [], searchFree: [] };
let aiLastGoodMainModel = "";
let aiGlobalKeyCursor = 0;
let aiModelCooldown = {}; // premium.js resets this legacy slot on key save. Requests use per-key state.
let aiPdfJsLoadPromise = null;
const cbtAiKeyState = new Map();
const cbtAiBusyKeys = new Set();
const cbtAiListed = new Map();

function cbtAiKeys(keys) {
  return [...new Set((Array.isArray(keys) ? keys : [keys]).map(k => String(k || "").trim()).filter(Boolean))];
}
function cbtAiState(key) {
  if (!cbtAiKeyState.has(key)) {
    cbtAiKeyState.set(key, { cooldown: {}, cause: {}, blockedUntil: 0, blockedCode: "", features: {} });
  }
  return cbtAiKeyState.get(key);
}
function cbtClearAiHealthCache() {
  cbtAiKeyState.clear();
  cbtAiListed.clear();
  aiLastGoodMainModel = "";
  aiLiveModelsCache = { key: "", tier1: [], judge: [], tier2: [], searchFree: [] };
  // Do not drop locks held by running requests.
  try {
    sessionStorage.removeItem(CBT_AI_MODEL_CB_SESS_KEY);
    sessionStorage.removeItem(CBT_AI_MODELS_SESS_KEY); // v4.9 embedded raw keys in the cache signature
  } catch (_) {}
}
cbtClearAiHealthCache();

function cbtAiTimeout() {
  return Object.assign(new Error("AI time limit reached"), { name: "AbortError", code: "TIMEOUT" });
}

function cbtAiStopped() {
  return cbtAiError("STOPPED", "AI का काम रोक दिया गया। कोई अधूरा सेट सेव नहीं हुआ।");
}

// A live stream may keep running. Only an idle read or a stalled request needs a watchdog.
async function cbtAiUntil(promise, deadline, controller, signal = controller?.cbtParentSignal) {
  let timer;
  const abort = () => { if (controller) controller.abort(); };
  let cancel;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      cancel = () => { reject(cbtAiStopped()); abort(); };
      if (signal?.aborted) return cancel();
      signal?.addEventListener("abort", cancel, {once:true});
      if (Number.isFinite(deadline)) {
        timer = setTimeout(() => { reject(cbtAiTimeout()); abort(); }, Math.max(0, deadline - Date.now()));
      }
    })]);
  } finally {
    if (timer != null) clearTimeout(timer);
    if (cancel) signal?.removeEventListener("abort", cancel);
  }
}

function cbtAiSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(cbtAiStopped());
    const cancel = () => { clearTimeout(timer); reject(cbtAiStopped()); };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", cancel);
      resolve();
    }, Math.min(2147483647, Math.max(1, Math.ceil(ms))));
    signal?.addEventListener("abort", cancel, {once:true});
  });
}

function cbtAiRetryable(code) {
  return /^(?:HTTP_(?:408|429|500|502|503|504)|TIMEOUT|STREAM|NETWORK|KEY_BUSY|EMPTY)$/.test(code);
}

function cbtAiRetryDelay(res, body) {
  const header = String(res?.headers?.get?.("Retry-After") || "").trim();
  const details = Array.isArray(body?.error?.details) ? body.error.details : [];
  const retry = details.find(d => d?.retryDelay)?.retryDelay;
  const message = String(body?.error?.message || "");
  const secs = String(retry || message).match(/(?:retry in\s+|^)(\d+(?:\.\d+)?)\s*s/i);
  const headerMs = !header ? 0 : /^\d+(\.\d+)?$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  const structured = Number(retry?.seconds || 0) * 1000 + Number(retry?.nanos || 0) / 1e6;
  return Math.ceil(Math.max(0, Number.isFinite(headerMs) ? headerMs : 0,
    Number.isFinite(structured) ? structured : 0, Number(secs?.[1] || 0) * 1000));
}

// The documented daily reset uses Pacific civil time. Compute local midnight
// using the zone database, including weeks with a daylight-saving transition.
function cbtAiDailyReset(now) {
  try {
    const pacific = new Intl.DateTimeFormat("en-US", {
      timeZone:"America/Los_Angeles",year:"numeric",month:"numeric",day:"numeric",
      hour:"numeric",minute:"numeric",second:"numeric",hourCycle:"h23"
    });
    const civil = instant => {
      const p = Object.fromEntries(pacific.formatToParts(instant).map(t => [t.type,Number(t.value)]));
      return Date.UTC(p.year,p.month-1,p.day,p.hour%24,p.minute,p.second);
    };
    const midnight = (Math.floor(civil(now)/86400000)+1)*86400000;
    let guess = midnight + 8*3600000;
    for (let i=0; i<2; i++) guess += midnight - civil(guess);
    if (Number.isFinite(guess) && guess > now) return guess + 5000;
  } catch (_) { /* Older browsers may lack the Pacific zone. */ }
  return now + 86400000;
}

function cbtAiSetHold(state,code,retryMs) {
  state.blockedCode = code;
  const now = Date.now(), defaultMs = code === "HTTP_429" ? 30000 : 15000;
  state.blockedUntil = Math.max(state.blockedUntil, now + (retryMs || defaultMs),
    code === "DAILY_QUOTA" ? cbtAiDailyReset(now) : 0);
}


function cbtAiQuotaCode(info) {
  const msg = String(info?.error?.message || "");
  const details = Array.isArray(info?.error?.details) ? info.error.details : [];
  const violations = details.flatMap(d => Array.isArray(d?.violations) ? d.violations : []);
  const metrics = violations.map(x => [x.quotaId,x.quotaMetric,x.description].join(" ")).join(" ");
  if (/\blimit\s*[:=]\s*0(?:[^\d.]|$)/i.test(msg) || violations.some(v => String(v.quotaValue) === "0")) return "NO_QUOTA";
  if (/per[\s_-]*day|daily|requests?\/day|\bRPD\b/i.test(metrics + " " + msg)) return "DAILY_QUOTA";
  return "HTTP_429";
}

// Return an absolute time. Retry-After is a lower bound, including when the tab is suspended.
function cbtAiNextTry(key, error, failures) {
  const now = Date.now(), state = cbtAiState(key);
  const base = error.code === "KEY_BUSY" ? 1200 : error.code === "HTTP_429" ? 10000 : 4000;
  const delay = Math.min(180000, base * 2 ** Math.min(8, Math.max(0, failures - 1)));
  const earliest = error.code === "HTTP_429" || error.code === "KEY_BUSY" ? 0 : Math.min(...CBT_AI_TOP3.map(m => state.cooldown[m] || 0));
  return Math.max(now + delay, state.blockedUntil, earliest, error.retryAt || 0) + Math.floor(Math.random() * 900);
}

function cbtAiWaitLabel(code, at) {
  if (code === "DAILY_QUOTA") {
    const mins = Math.max(1,Math.ceil((at-Date.now())/60000));
    return "429 • दैनिक कोटा समाप्त • " + Math.floor(mins/60) + " घंटे " + mins%60 + " मिनट बाद अपने आप कोशिश होगी";
  }
  const why = code === "HTTP_429" ? "429 • quota" : code === "HTTP_503" ? "503 • सर्वर व्यस्त" :
    code === "TIMEOUT" ? "जवाब रुक गया" : code === "NETWORK" ? "नेटवर्क" : code.replace("HTTP_", "HTTP ");
  return why + " • " + Math.max(1, Math.ceil((at - Date.now()) / 1000)) + "s में अपने आप दोबारा कोशिश";
}


function cbtAiNotify(fn, ...args) {
  if (typeof fn === "function") {
    try { fn(...args); } catch (_) { /* Rendering cannot turn a successful call into a retry. */ }
  }
}
function cbtAiError(code, message) {
  return Object.assign(new Error(message), { code });
}

/* =========================================================
   1. STRICT JSON SCHEMAS (OPENAPI / GEMINI STRUCTURED OUTPUT)
   - Avoid empty string "" inside enum to prevent HTTP 400
========================================================= */
const CBT_AI_SCHEMAS = {
  mcqArray: {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        text: { type: "STRING" },
        options: {
          type: "OBJECT",
          properties: {
            A: { type: "STRING" },
            B: { type: "STRING" },
            C: { type: "STRING" },
            D: { type: "STRING" }
          },
          required: ["A", "B", "C", "D"]
        },
        correct: { type: "STRING", enum: ["A", "B", "C", "D"] },
        topic: { type: "STRING" },
        examTag: { type: "STRING" },
        explanation: { type: "STRING" },
        priority: { type: "INTEGER" }
      },
      required: ["text", "options", "correct", "explanation"]
    }
  },

  // Pass 1: Reason-First Audit (analysis MUST come before status & correct)
  pass1Audit: {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        idx: { type: "INTEGER" },
        analysis: { type: "STRING" },
        status: { type: "STRING", enum: ["ok", "bad_question", "bad_options", "outdated", "verify_web"] },
        correct: { type: "STRING" },
        confidence: { type: "INTEGER" },
        whyWrong: { type: "STRING" },
        explanation: { type: "STRING" }
      },
      required: ["idx", "analysis", "status", "correct", "confidence", "explanation"]
    }
  },

  // Pass 2: Chief-Examiner Strict Re-Analysis ONLY on Flagged Questions
  pass2Judge: {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        idx: { type: "INTEGER" },
        reasoning: { type: "STRING" },
        verdict: {
          type: "STRING",
          enum: ["old_correct", "ai_correct", "bad_question", "bad_options", "outdated"]
        },
        correct: { type: "STRING" },
        confidence: { type: "INTEGER" },
        issueNote: { type: "STRING" },
        explanation: { type: "STRING" }
      },
      required: ["idx", "reasoning", "verdict", "correct", "confidence", "issueNote", "explanation"]
    }
  },

  // Short-Line / Exam Notes Writer Only
  shortLineOnly: {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        idx: { type: "INTEGER" },
        explanation: { type: "STRING" }
      },
      required: ["idx", "explanation"]
    }
  }
};

// Generated rows carry an option-by-option check for negative stems. OCR keeps its original schema.
CBT_AI_SCHEMAS.generated = JSON.parse(JSON.stringify(CBT_AI_SCHEMAS.mcqArray));
CBT_AI_SCHEMAS.generated.items.properties.optionTruth = { type: "STRING" };
CBT_AI_SCHEMAS.generated.items.required.push("optionTruth", "priority");

/* Explicit diagnostics. Listing models is not a prerequisite to sending a page. */
function cbtIsPaidOnlyGeminiModel(name) {
  return /(4-neon|4-carbon|4-argon|3\.1-pro|3-pro|pro-preview)/i.test(String(name || ""));
}
function cbtIsBlockedWeakGeminiModel(name) {
  return !CBT_AI_TOP3.includes(String(name || "").replace(/^models\//, ""));
}
async function cbtFetchModelsForSingleKey(apiKey) {
  if (!apiKey) return [];
  const cached = cbtAiListed.get(apiKey);
  if (cached && cached.until > Date.now()) return cached.models.slice();
  const ctrl = new AbortController();
  const until = Date.now() + 5000;
  const names = new Set();
  let token = "";
  do {
    if (Date.now() >= until) throw cbtAiTimeout();
    const url = "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000" +
      (token ? "&pageToken=" + encodeURIComponent(token) : "");
    const res = await cbtAiUntil(fetch(url, { headers: { "x-goog-api-key": apiKey }, signal: ctrl.signal }), until, ctrl);
    if (!res.ok) {
      ctrl.abort();
      throw cbtAiError("LIST", "HTTP " + res.status);
    }
    const body = await cbtAiUntil(res.json(), until, ctrl);
    for (const m of body.models || []) {
      if ((m.supportedGenerationMethods || []).includes("generateContent")) names.add(String(m.name).replace(/^models\//, ""));
    }
    token = body.nextPageToken;
  } while (token && !CBT_AI_TOP3.every(m => names.has(m)));
  const models = CBT_AI_TOP3.filter(m => names.has(m));
  cbtAiListed.set(apiKey, { models, until: Date.now() + 300000 });
  return models.slice();
}
async function getLiveGeminiModels(apiKeyOrKeys, opts = {}) {
  const keys = cbtAiKeys(apiKeyOrKeys);
  if (opts.force) keys.forEach(key => cbtAiListed.delete(key));
  const perKey = await Promise.all(keys.map(async key => {
    try { return await cbtFetchModelsForSingleKey(key); } catch (_) { return null; }
  }));
  const available = CBT_AI_TOP3.filter(m => perKey.some(list => list && list.includes(m)));
  const order = available.length ? available : CBT_AI_TOP3.slice();
  aiLiveModelsCache = { key: "top3", tier1: order, judge: order.slice(), tier2: [], searchFree: [], perKey };
  return aiLiveModelsCache;
}

// Only closed top-level objects can be recovered. Ignore braces inside escaped strings.
function cbtAiClosedRows(text) {
  const rows = [];
  let depth = 0, quote = false, escape = false, start = -1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (escape) escape = false;
      else if (ch === "\\") escape = true;
      else if (ch === '"') quote = false;
      continue;
    }
    if (ch === '"') quote = true;
    if (ch === "{" && depth++ === 0) start = i;
    if (ch === "}" && depth > 0 && --depth === 0) {
      try { rows.push(JSON.parse(text.slice(start, i + 1))); } catch (_) {}
    }
  }
  return rows;
}

/* =========================================================
   3. ROBUST JSON UNWRAPPER & PARTIAL RECOVERY
========================================================= */
function cbtUnwrapJsonArray(rawText) {
  const cleaned = String(rawText || "").replace(/```json/gi, "").replace(/```/g, "").trim();
  if (!cleaned) return [];
  if (cleaned === "[]") return [];

  const unwrap = (val) => {
    if (Array.isArray(val)) return val;
    if (val && typeof val === "object") {
      const arrVal = Object.values(val).find((v) => Array.isArray(v));
      if (arrVal) return arrVal;
      if (
        val.idx !== undefined ||
        val.q !== undefined ||
        val.correct !== undefined ||
        val.verdict !== undefined ||
        val.explanation !== undefined ||
        val.text !== undefined
      ) {
        return [val];
      }
    }
    return [];
  };

  try {
    const p = JSON.parse(cleaned);
    const u = unwrap(p);
    if (u.length || Array.isArray(p)) return u;
  } catch (_) {}

  const s = cleaned.indexOf("[");
  const e = cleaned.lastIndexOf("]");
  if (s !== -1 && e > s) {
    try {
      const p = JSON.parse(cleaned.slice(s, e + 1));
      const u = unwrap(p);
      if (u.length || Array.isArray(p)) return u;
    } catch (__) {}
  }

  return cbtAiClosedRows(cleaned);
}

/* =========================================================
   4. SMART PDF.JS PAGE SPLITTER (UP TO 12 PAGES) + IMAGE PREPARER
========================================================= */
function cbtEnsurePdfJsLoaded() {
  const existing = window.pdfjsLib || window["pdfjs-dist/build/pdf"];
  if (existing) {
    if (existing.GlobalWorkerOptions && !existing.GlobalWorkerOptions.workerSrc) {
      existing.GlobalWorkerOptions.workerSrc =
        "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    }
    return Promise.resolve(existing);
  }
  if (aiPdfJsLoadPromise) return aiPdfJsLoadPromise;

  aiPdfJsLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
    script.async = true;
    script.onload = () => {
      const lib = window.pdfjsLib || window["pdfjs-dist/build/pdf"];
      if (!lib) {
        aiPdfJsLoadPromise = null;
        reject(new Error("PDF engine load nahi ho paya."));
        return;
      }
      if (lib.GlobalWorkerOptions) {
        lib.GlobalWorkerOptions.workerSrc =
          "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
      }
      resolve(lib);
    };
    script.onerror = () => {
      aiPdfJsLoadPromise = null;
      reject(new Error("PDF engine load error — internet check karo."));
    };
    document.head.appendChild(script);
  });
  return aiPdfJsLoadPromise;
}

async function cbtRenderPdfToPageJpegs(file, opts = {}) {
  const maxPages = Math.max(1, Math.min(12, Number(opts.maxPdfPages) || 12));
  const maxDim = Number(opts.maxDim) || 1000;
  const quality = Number(opts.quality) || 0.72;
  const onProgress = typeof opts.onProgress === "function" ? opts.onProgress : null;

  const pdfjs = await cbtEnsurePdfJsLoaded();
  const arrayBuf = await file.arrayBuffer();
  const pdfDoc = await pdfjs.getDocument({ data: arrayBuf }).promise;
  const totalPages = pdfDoc.numPages || 1;
  const renderCount = Math.min(totalPages, maxPages);

  if (totalPages > maxPages && typeof showToast === "function") {
    showToast(`PDF me ${totalPages} pages hain — fast speed ke liye pehle ${maxPages} pages process ho rahe hain.`, "warn");
  }

  const parts = [];
  try {
    for (let p = 1; p <= renderCount; p++) {
      if (onProgress) onProgress(`📄 PDF Page ${p}/${renderCount} taiyaar ho raha hai...`);
      if (opts.signal?.aborted) throw cbtAiStopped();
      if (opts.deadlineMs && Date.now() >= opts.deadlineMs) throw cbtAiTimeout();
      const page = await pdfDoc.getPage(p);
      const vp0 = page.getViewport({ scale: 1 });
      const baseMax = Math.max(vp0.width || 1, vp0.height || 1);
      const scale = Math.min(1.8, maxDim / baseMax);
      const vp = page.getViewport({ scale });

      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(vp.width));
      canvas.height = Math.max(1, Math.round(vp.height));
      const ctx = canvas.getContext("2d");
      await page.render({ canvasContext: ctx, viewport: vp }).promise;

      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      parts.push({ mimeType: "image/jpeg", data: dataUrl.split(",")[1], pageNum: p });

      canvas.width = 0;
      canvas.height = 0;
    }

  } finally { try { await pdfDoc.destroy(); } catch (_) {} }
  return parts;
}

function readPdfAsBase64ForAi(file) {
  return new Promise((resolve, reject) => {
    const maxRawBytes = 14 * 1024 * 1024;
    if (file.size > maxRawBytes) {
      reject(new Error(`PDF "${file.name}" > 14 MB hai aur PDF splitter load nahi ho paya. Chhoti PDF ya photo chuno.`));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Could not read PDF "${file.name}".`));
    reader.onload = (ev) => {
      const dataUrl = String(ev.target.result || "");
      const b64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
      resolve({ mimeType: "application/pdf", data: b64 });
    };
    reader.readAsDataURL(file);
  });
}

async function prepareMediaPartsForAi(files, opts = {}) {
  const list = Array.isArray(files) ? files : [];
  const pdfFiles = list.filter((f) => f && (f.type === "application/pdf" || /\.pdf$/i.test(f.name || "")));

  if (pdfFiles.length > 1) {
    throw new Error("Ek baar me sirf 1 PDF select karo (multiple PDFs mobile memory bhar dete hain).");
  }

  if (pdfFiles.length === 1 && pdfFiles[0].size > 30 * 1024 * 1024) {
    throw new Error(`PDF "${pdfFiles[0].name}" 30 MB se badi hai. 30 MB se chhoti PDF select karo.`);
  }

  const maxDim = Number(opts.maxDim) || 1000;
  const quality = Number(opts.quality) || 0.72;
  const outParts = [];

  for (let i = 0; i < list.length; i++) {
    if (opts.signal?.aborted) throw cbtAiStopped();
    if (opts.deadlineMs && Date.now() >= opts.deadlineMs) throw cbtAiTimeout();
    const f = list[i];
    if (!f) continue;
    const isPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name || "");
    if (isPdf) {
      try {
        const renderedPages = await cbtRenderPdfToPageJpegs(f, {
          maxDim,
          quality,
          maxPdfPages: opts.maxPdfPages || 12,
          deadlineMs: opts.deadlineMs, signal:opts.signal,
          onProgress: opts.onProgress
        });
        outParts.push(...renderedPages);
      } catch (pdfErr) {
        if (opts.signal?.aborted) throw cbtAiStopped();
        if (pdfErr.name === "AbortError" || (opts.deadlineMs && Date.now() >= opts.deadlineMs)) throw pdfErr;
        if (f.size <= 12 * 1024 * 1024) {
          outParts.push(await readPdfAsBase64ForAi(f));
        } else {
          throw pdfErr;
        }
      }
    } else {
      const imgPart = await compressImageForAi(f, maxDim, quality);
      outParts.push({ ...imgPart, pageNum: outParts.length + 1 });
    }
  }
  return outParts;
}

/* =========================================================
   5. CORE UNIFIED GEMINI CALLER (SAFE TIMEOUTS + IN-FLIGHT KEY LOCK)
========================================================= */
function cbtResolveThinkingLevel(thinkingLevel, thinkingBudget) {
  if (thinkingLevel) {
    const up = String(thinkingLevel).trim().toUpperCase();
    if (["LOW", "MEDIUM", "HIGH", "XHIGH"].includes(up)) return up;
    if (up === "MINIMAL") return "LOW";
  }
  if (typeof thinkingBudget !== "number" || thinkingBudget <= 0) return "";
  if (thinkingBudget <= 1024) return "LOW";
  if (thinkingBudget <= 2500) return "MEDIUM";
  return "HIGH";
}

function cbtGetThinkingForTier1Model(model, baseLevel) {
  let lvl = baseLevel || "LOW";
  if (lvl === "XHIGH" && !/^gemini-4-hydrogen/i.test(model)) {
    lvl = "HIGH";
  }
  return lvl;
}

// Consume only complete objects in the root JSON array. Quote, escape and nesting
// state carry over between SSE packets, even if a JSON string spans many packets.
function cbtAiStreamRows() {
  let i = 0, opened = false, ended = false, start = -1;
  let braces = 0, arrays = 0, quote = false, escape = false;
  return text => {
    const rows = [];
    if (ended) return rows;
    if (!opened) {
      const first = text.indexOf("[");
      if (first < 0) return rows;
      if (!/^(?:\x60{3}(?:json)?)?$/i.test(text.slice(0,first).trim())) {
        ended = true;
        return rows; // Legacy object wrappers are handled by the final decoder.
      }
      opened = true;
      arrays = 1;
      i = first + 1;
    }
    for (; i < text.length; i++) {
      const c = text[i];
      if (quote) {
        if (escape) escape = false;
        else if (c === "\\") escape = true;
        else if (c === '"') quote = false;
      } else if (c === '"') quote = true;
      else if (c === "[") arrays++;
      else if (c === "]") {
        if (--arrays === 0) { ended = true; break; }
      } else if (c === "{") {
        if (!braces && arrays === 1) start = i;
        braces++;
      } else if (c === "}" && braces && !--braces && start !== -1) {
        if (arrays === 1) {
          try { rows.push(JSON.parse(text.slice(start,i+1))); } catch (_) {}
        }
        start = -1;
      }
    }
    return rows;
  };
}

async function cbtAiReadReply(res, ctrl, deadline, idleMs, streamed, model, onProgress, trace, onRows) {
  const scan = typeof onRows === "function" ? cbtAiStreamRows() : null;
  let enough = false;
  if (scan) cbtAiNotify(onProgress,0,model,"connected");
  let rawOut = "", finReason = "", streamError = null;
  const groundingSources = [], webSearchQueries = [];
  let reported = 0, streamRetryMs = 0;
  function accept(obj) {
    if (obj && obj.error) {
      const code = Number(obj.error.code) || 500;
      const kind = code === 429 ? cbtAiQuotaCode(obj) : "HTTP_" + code;
      throw Object.assign(cbtAiError(kind, "HTTP " + code), {retryMs:cbtAiRetryDelay(res, obj)});
    }
    if (obj?.promptFeedback?.blockReason) throw cbtAiError("BLOCKED", "Content blocked");
    const cand = obj?.candidates?.[0];
    if (!cand) return;
    if (cand.finishReason) finReason = cand.finishReason;
    if (finReason && !["STOP", "MAX_TOKENS", "FINISH_REASON_UNSPECIFIED"].includes(finReason)) {
      throw cbtAiError("BLOCKED", "Incomplete or blocked response");
    }
    for (const ch of cand.groundingMetadata?.groundingChunks || []) {
      const uri = String(ch?.web?.uri || "").trim();
      if (/^https?:\/\//i.test(uri) && !groundingSources.some(x => x.uri === uri)) {
        groundingSources.push({ title: String(ch.web.title || "Google Source"), uri });
      }
    }
    for (const query of cand.groundingMetadata?.webSearchQueries || []) {
      if (query && !webSearchQueries.includes(query)) webSearchQueries.push(query);
    }
    let added = "";
    for (const p of cand.content?.parts || []) {
      if (p?.text && !p.thought) added += p.text;
    }
    if (!added) return;
    if (!rawOut) trace.firstTextMs = Date.now() - trace.start;
    const suffix = rawOut.slice(-20);
    rawOut += added;
    // Count newly emitted field names, even if split across network chunks.
    const count = s => (s.match(/"(?:text|idx)"\s*:/g) || []).length;
    const delta = count(suffix + added) - count(suffix);
    if (delta > 0 || scan) cbtAiNotify(onProgress, reported += delta, model, "writing");
  }
  if (streamed && res.body?.getReader && !/application\/json/i.test(res.headers?.get?.("content-type") || "")) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buf = "", doneSignal = false;
    const line = s => {
      if (!s.startsWith("data:")) return;
      s = s.slice(5).trim();
      if (s === "[DONE]") { doneSignal = true; return; }
      if (s) accept(JSON.parse(s));
    };
    try {
      while (!doneSignal) {
        if (Date.now() >= deadline) throw cbtAiTimeout();
        const n = await cbtAiUntil(reader.read(), Math.min(deadline, Date.now() + idleMs), ctrl);
        buf += n.done ? decoder.decode() : decoder.decode(n.value, { stream: true });
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() || "";
        for (const s of lines) line(s.trim());
        if (n.done) { line(buf.trim()); break; }
        // Process all SSE events in this read first, including any safety decision.
        if (scan && !doneSignal && !["STOP","MAX_TOKENS"].includes(finReason)) {
          const batch = scan(rawOut);
          if (batch.length && onRows(batch,model)) { enough = true; break; }
        }
        if (["STOP", "MAX_TOKENS"].includes(finReason) && rawOut) break;
      }
    } catch (err) {
      if (err.code === "BLOCKED" || err.code === "STOPPED" || !rawOut.trim()) throw err;
      streamRetryMs = err.retryMs || 0;
      streamError = err.code || "STREAM";
    } finally {
      try { reader.cancel().catch(() => {}); } catch (_) {}
    }
  } else {
    const obj = await cbtAiUntil(res.json(), Math.min(deadline, Date.now() + Math.max(90000, idleMs)), ctrl);
    if (Array.isArray(obj)) obj.forEach(accept);
    else accept(obj);
  }
  const searchGrounded = groundingSources.length > 0 || webSearchQueries.length > 0;
  return { rawOut: rawOut.trim(), finishReason: enough ? "TARGET" : finReason, streamError, streamRetryMs, groundingSources: groundingSources.slice(0, 6), webSearchQueries, searchGrounded };
}

async function cbtCallGeminiUnified({
  apiKeys, mediaParts = [], systemPrompt, userPrompt, modelPref = "smart",
  useJudgeTier = false, preferLite = false, useGoogleSearch = false, responseSchema = null,
  thinkingLevel = "", thinkingBudget = 1024, temperature = 0.15, maxOutputTokens = 65536,
  timeoutMs = 55000, keyStartOffset = -1, isolateKey = true, stream = true,
  onStreamProgress = null, onModelSwitch = null, deadlineMs = 0, idleMs = 50000,
  onAttempt = null, stage = "batch", page = 0, signal = null, continuation = null, onRows = null
}) {
  // modelPref, preferLite, isolateKey & temperature are legacy arguments.
  // No caller can widen the allowlist or borrow another worker's key.
  const keys = cbtAiKeys(apiKeys);
  if (!keys.length) throw cbtAiError("NO_KEY", "Koi valid Gemini API key nahi mili.");
  const keyIdx = (Number.isInteger(keyStartOffset) && keyStartOffset >= 0 ? keyStartOffset : aiGlobalKeyCursor++) % keys.length;
  const key = keys[keyIdx];
  const state = cbtAiState(key);
  const started = Date.now();
  const deadline = Number(deadlineMs) || Infinity;
  if (signal?.aborted) throw cbtAiStopped();
  // Fresh requests always start at Hydrogen. A rate-limited attempt resumes where it stopped.
  const first = continuation?.next === 1 || continuation?.next === 2 ? continuation.next : 0;
  const order = CBT_AI_TOP3.slice(first);
  const headerMs = Math.max(1, Number(timeoutMs) || 55000);
  const streamNow = Boolean(stream && typeof TextDecoder !== "undefined");
  const level = cbtResolveThinkingLevel(thinkingLevel, thinkingBudget);
  const reqParts = [...mediaParts.map(p => ({ inline_data: { mime_type: p.mimeType, data: p.data } })), { text: userPrompt }];
  if (cbtAiBusyKeys.has(key)) throw cbtAiError("KEY_BUSY", "K" + (keyIdx + 1) + " already in use.");
  if (state.blockedUntil > started) throw cbtAiError(state.blockedCode, state.blockedCode === "HTTP_429" ? "429 quota • retry later" : "API key unavailable");
  cbtAiBusyKeys.add(key);
  let last = "", lastLabel = "", repairs = 0, transient = "";
  try {
    for (const model of order) {
      if (signal?.aborted) throw cbtAiStopped();
      if (Date.now() >= deadline) { last = "TIMEOUT"; break; }
      // Cooldowns from older requests never reorder a new page's model chain.
      const flags = state.features[model] || (state.features[model] = {});
      // Only one documented-parameter repair per logical batch, never a repeated busy attempt.
      for (;;) {
        if (Date.now() >= deadline) { last = "TIMEOUT"; break; }
        const search = Boolean(useGoogleSearch && !flags.noSearch);
        const cfg = { maxOutputTokens: Math.min(65536, Math.max(1, Math.floor(Number(maxOutputTokens) || 65536))) };
        if (!search) {
          cfg.responseMimeType = "application/json";
          if (responseSchema && !flags.noSchema) cfg.responseSchema = responseSchema;
        }
        if (level && !flags.noThink) {
          cfg.thinkingConfig = { thinkingLevel: cbtGetThinkingForTier1Model(model, level) };
          if (!flags.noInclude) cfg.thinkingConfig.includeThoughts = false;
        }
        const payload = {
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ parts: reqParts }], generationConfig: cfg,
          ...(search ? { tools: [{ google_search: {} }] } : {})
        };
        const url = "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":" +
          (streamNow ? "streamGenerateContent?alt=sse" : "generateContent");
        const ctrl = new AbortController();
        ctrl.cbtParentSignal = signal;
        const trace = { stage, page, keyNo: keyIdx + 1, model, start: Date.now(), status: 0 };
        const tag = (useJudgeTier ? "Judge" : "AI") + " K" + (keyIdx + 1) + (lastLabel ? " • " + lastLabel : "");
        cbtAiNotify(onModelSwitch, model, tag);
        try {
          const body = JSON.stringify(payload);
          if (signal?.aborted) throw cbtAiStopped();
          if (Date.now() >= deadline) throw cbtAiTimeout();
          const res = await cbtAiUntil(fetch(url, {
            method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
            signal: ctrl.signal, body
          }), Math.min(deadline, Date.now() + headerMs), ctrl);
          trace.headerMs = Date.now() - trace.start;
          trace.status = res.status;
          if (res.ok) {
            const reply = await cbtAiReadReply(res, ctrl, deadline, idleMs, streamNow, model, onStreamProgress, trace, onRows);
            const items = cbtUnwrapJsonArray(reply.rawOut);
            if (items.length && reply.finishReason !== "TARGET" && !reply.streamError && !/[\]}]$/.test(reply.rawOut.replace(/```/g, "").trim())) reply.streamError = "STREAM";
            if (!items.length && !/^\[\s*\]$/.test(reply.rawOut)) {
              throw Object.assign(cbtAiError(reply.streamError || (reply.finishReason === "MAX_TOKENS" ? "MAX_TOKENS" : "EMPTY"), "No complete rows"), {retryMs:reply.streamRetryMs});
            }
            if (["HTTP_429","NO_QUOTA","DAILY_QUOTA"].includes(reply.streamError) || reply.streamRetryMs) {
              cbtAiSetHold(state,reply.streamError,reply.streamRetryMs);
            }
            if (continuation) continuation.next = reply.streamError ? (CBT_AI_TOP3.indexOf(model)+1)%3 : 0;
            trace.rows = items.length;
            trace.outcome = reply.streamError || reply.finishReason || "OK";
            if (!useJudgeTier) aiLastGoodMainModel = model;
            return { ...reply, items, usedModel: model, usedKeyIdx: keyIdx, searchFallbackOffline: Boolean(useGoogleSearch && !reply.searchGrounded) };
          }

          // A 503 can have a stalled error body. Its status is sufficient for immediate fallback.
          let info = {};
          if (res.status === 400 || res.status === 429) {
            try { info = await cbtAiUntil(res.json(), Math.min(deadline, Date.now() + 1200), ctrl); } catch (_) {}
          }
          const msg = String(info?.error?.message || "");
          if (res.status === 400 && /api[\s_-]?key/i.test(msg)) throw cbtAiError("BAD_KEY", "Invalid key");
          if (res.status === 400 && repairs < 1) {
            if (search && /search|tool|grounding/i.test(msg)) flags.noSearch = true;
            else if (cfg.thinkingConfig && /include_?thoughts/i.test(msg)) flags.noInclude = true;
            else if (cfg.thinkingConfig && /thinking|budget/i.test(msg)) flags.noThink = true;
            else if (cfg.responseSchema && /schema/i.test(msg)) flags.noSchema = true;
            else throw cbtAiError("HTTP_400", "Bad request");
            repairs++;
            trace.outcome = "CONFIG";
            continue;
          }
          const code = res.status === 429 ? cbtAiQuotaCode(info) : "HTTP_" + res.status;
          throw Object.assign(cbtAiError(code, "HTTP " + res.status), {retryMs:cbtAiRetryDelay(res, info)});
        } catch (err) {
          if (signal?.aborted || err?.code === "STOPPED") {
            trace.outcome = "STOPPED";
            throw cbtAiStopped();
          }
          last = err?.name === "AbortError" ? "TIMEOUT" : typeof err?.code === "string" ? err.code : "NETWORK";
          if (continuation) continuation.next = (CBT_AI_TOP3.indexOf(model)+1)%3;
          trace.outcome = last;
          if (cbtAiRetryable(last)) transient = last;
          lastLabel = model.replace(/^gemini-/, "") + " " + last.replace("HTTP_", "HTTP ");
          if (["HTTP_429", "BAD_KEY", "HTTP_401", "DAILY_QUOTA", "NO_QUOTA"].includes(last) ||
              (cbtAiRetryable(last) && err.retryMs > 0)) {
            cbtAiSetHold(state,last,err.retryMs);
            trace.retryAfterMs = state.blockedUntil - Date.now();
          }
          if (["HTTP_503", "HTTP_500", "HTTP_502", "HTTP_504", "HTTP_404", "TIMEOUT", "HTTP_403"].includes(last)) {
            state.cooldown[model] = Date.now() + (last === "HTTP_404" ? 300000 : 15000);
            state.cause[model] = last;
          }
          break;
        } finally {
          ctrl.abort();
          trace.durationMs = Date.now() - trace.start;
          cbtAiNotify(onAttempt, trace);
        }
      }
      if (state.blockedUntil > Date.now() || ["NO_QUOTA", "DAILY_QUOTA", "HTTP_429", "BAD_KEY", "HTTP_401", "HTTP_400", "BLOCKED", "NETWORK"].includes(last)) break;
    }
  } finally {
    cbtAiBusyKeys.delete(key);
  }
  if (Date.now() >= deadline) last = "TIMEOUT";
  if (transient && ["HTTP_404","HTTP_403"].includes(last)) last = transient;
  const reason = {
    DAILY_QUOTA: "429 • दैनिक कोटा समाप्त", NO_QUOTA: "429 • इस प्रोजेक्ट के लिए कोटा उपलब्ध नहीं है",
    HTTP_503: "HTTP 503 • Gemini busy", TIMEOUT: "AI time limit reached", HTTP_429: "HTTP 429 • quota limit",
    HTTP_404: "HTTP 404 • model unavailable", HTTP_403: "HTTP 403 • access denied",
    BAD_KEY: "Invalid API key", NETWORK: "Network error", BLOCKED: "Response blocked", EMPTY: "No complete JSON returned"
  }[last] || last.replace("_", " ") || "AI unavailable";
  const error = cbtAiError(last, reason + " (K" + (keyIdx + 1) + ")");
  error.isRetryableSplit = ["TIMEOUT", "MAX_TOKENS"].includes(last);
  throw error;
}

/* =========================================================
   6. ADAPTIVE BATCHING + TRUE MULTI-KEY PARALLEL POOL (UP TO 5 KEYS)
========================================================= */
function cbtBuildAdaptiveBatches(items, getCharLenFn, maxChars = 7500, maxItems = 15) {
  const batches = [];
  let cur = [];
  let curChars = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const len = Math.max(80, Number(getCharLenFn(item)) || 220);
    if (cur.length > 0 && (cur.length >= maxItems || curChars + len > maxChars)) {
      batches.push(cur);
      cur = [];
      curChars = 0;
    }
    cur.push(item);
    curChars += len;
  }
  if (cur.length) batches.push(cur);
  return batches;
}

async function cbtRunParallelBatches({
  batches,
  concurrency = 1,
  shouldAbort = () => false,
  processBatch,
  bisectBatchFn = null,
  paceMs = 600
}) {
  const queue = batches.map((b, i) => ({ items: b, batchIdx: i, depth: 0 }));
  const workerCount = Math.max(1, Math.min(concurrency, queue.length, 5));
  let firstFatalErr = null;
  let completedJobs = 0;
  const failedItems = [];

  const worker = async (wIdx) => {
    let workerDoneCount = 0;
    while (queue.length > 0 && !shouldAbort()) {
      const job = queue.shift();
      if (!job) break;
      try {
        if (workerDoneCount > 0 && paceMs > 0) {
          await new Promise((r) => setTimeout(r, paceMs));
        }
        if (shouldAbort()) { failedItems.push(...job.items); break; }
        await processBatch(job.items, job.batchIdx, wIdx);
        workerDoneCount++;
        completedJobs++;
      } catch (err) {
        const errMsg = String((err && err.message) || "");
        const isRateLimit = /429|limit|quota|503/i.test(errMsg);
        if (!isRateLimit && (!err.code || err.code === "MAX_TOKENS") && bisectBatchFn && job.items.length > 2 && job.depth < 2) {
          const mid = Math.ceil(job.items.length / 2);
          queue.unshift(
            { items: job.items.slice(mid), batchIdx: job.batchIdx, depth: job.depth + 1 },
            { items: job.items.slice(0, mid), batchIdx: job.batchIdx, depth: job.depth + 1 }
          );
          continue;
        }
        failedItems.push(...job.items);
        if (!firstFatalErr) firstFatalErr = err;
        if (["DAILY_QUOTA","NO_QUOTA","BAD_KEY","HTTP_401","HTTP_403","HTTP_404","STOPPED"].includes(err.code) ||
            cbtAiRetryable(err.code)) break;
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, (_, i) => worker(i)));
  while (queue.length > 0) {
    const rem = queue.shift();
    if (rem && Array.isArray(rem.items)) failedItems.push(...rem.items);
  }
  if (firstFatalErr && completedJobs === 0) { firstFatalErr.failedItems = failedItems; throw firstFatalErr; }
  return { completedJobs, partialError: firstFatalErr, failedItems };
}

/* =========================================================
   7. UNLIMITED-SIZE PRO APP PROMPT BUILDER & SAFE CHUNKER
========================================================= */
function cbtSanitizePromptField(str = "") {
  return String(str || "")
    .replace(/\r\n/g, "\n")
    .replace(/\t/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function cbtFormatQuestionBlockForProPrompt(cIdx, qIdx, q, includeSaved = true) {
  const o = q.options || {};
  const qText = cbtSanitizePromptField(q.text).replace(/\n/g, " \\n ");
  const optA = cbtSanitizePromptField(o.A).replace(/\n/g, " ");
  const optB = cbtSanitizePromptField(o.B).replace(/\n/g, " ");
  const optC = cbtSanitizePromptField(o.C).replace(/\n/g, " ");
  const optD = cbtSanitizePromptField(o.D).replace(/\n/g, " ");
  return `[c:${cIdx},q:${qIdx}] Q: ${qText}\n  A) ${optA}\n  B) ${optB}\n  C) ${optC}\n  D) ${optD}${includeSaved ? `\n  SavedAns: ${q.correct}` : ""}`;
}

function cbtBuildProPromptHeader(lang, mode, totalQs, partLabel = "") {
  const langRule =
    lang === "English"
      ? "Write ALL issueNote and explanation fields in crisp, exam-standard Indian competitive-exam English only."
      : lang === "Hindi"
      ? "Write ALL issueNote and explanation fields in pure, clear Hindi (Devanagari script) only."
      : "Match the exact language of each question.";

  const partNote = partLabel ? ` (${partLabel})` : "";

  if (mode === "exp_only") {
    return `You are a senior Indian competitive exam teacher (Testbook / SSC CGL, CHSL, RRB NTPC, Group D, BPSC).
${langRule}

TASK: Write crisp Testbook-style 2–3 bullet Exam Notes in "explanation" ("• " separated by \\n, 30–45 words total: exact concept proof + 1–2 same-topic exam-repeated key points) for EVERY ONE of the ${totalQs} MCQs below${partNote}.
RULES:
1. Do NOT change SavedAns — prove WHY SavedAns is right without writing "Option A/B/C/D" or "पाठ्यपुस्तक के अनुसार".
2. NEVER use LaTeX ($...$, \\text{}, \\frac, \\times). Use clean plain Unicode symbols (×, ², °, θ, √, H₂O, →).
3. Keep exact "c" and "q" index numbers from [c:X,q:Y]. Do NOT skip any question.

Return ONLY a valid JSON array:
[{"c":0,"q":0,"verdict":"ok","explanation":"• Direct verified answer proof\\n• Same-topic exam-repeated key point 1\\n• Same-topic exam-repeated key point 2"}]

QUESTIONS:`;
  }

  const includeOkRule =
    mode === "audit_and_exp"
      ? `3. ALSO FOR CORRECT QUESTIONS: If a question's SavedAns is ALREADY CORRECT, STILL include it with "verdict":"ok" and crisp Testbook-style 2–3 bullet Exam Notes in "explanation" ("• " separated by \\n, 30–45 words total).`
      : `3. SKIP CORRECT QUESTIONS: Do NOT include questions where SavedAns is already 100% correct. If ALL questions are correct, return [].`;

  return `You are the Chief Answer-Key Auditor for Indian competitive exams (SSC CGL, CHSL, RRB NTPC, Group D, Static GK, Science).
${langRule}

TASK: Carefully think through and deeply audit ALL ${totalQs} MCQs below${partNote} using verified NCERT, Standard GK, and official Indian exam answer-key standards.

STRICT ZERO-MISTAKE RULES:
1. Read EVERY word carefully — especially negative words like "नहीं है / NOT / गलत / असत्य / EXCEPT / सिवाय", exact years, units, and qualifiers. Zero false alarms!
2. For EVERY problematic question, classify accurately:
   - "ai_correct": SavedAns is DEFINITELY factually WRONG, and another option (A/B/C/D) is 100% undeniably right. Put exact reason why old answer is wrong in "issueNote", set "correct" to the right option, and write crisp Testbook-style 2–3 bullet Exam Notes in "explanation".
   - "bad_question": Question text itself is incomplete, printing-error/garbled, or factually wrong/nonsensical. Clearly explain in "issueNote" WHY the question is wrong and how to fix it.
   - "bad_options": NONE of the 4 options has the real answer, OR 2+ options are equally right/duplicate. Clearly explain in "issueNote" WHY options are wrong and what the real answer should be.
   - "outdated": Time-sensitive current-affairs question without a specific year whose answer has changed. Explain in "issueNote".
${includeOkRule}
4. DOUBLE-CHECK EVERY FLAGGED QUESTION TWICE internally before writing JSON so there are ZERO false alarms.
5. NEVER use LaTeX ($...$, \\text{}, \\frac, \\times). Use clean plain Unicode symbols only (×, ², °, θ, √, H₂O, →). NEVER write "पाठ्यपुस्तक के अनुसार".
6. Keep exact "c" and "q" numbers from [c:X,q:Y].

Return ONLY a valid JSON array:
[{"c":0,"q":4,"verdict":"ai_correct"|"bad_question"|"bad_options"|"outdated"${mode === "audit_and_exp" ? '|"ok"' : ""},"correct":"A"|"B"|"C"|"D"|"", "issueNote":"exact reason WHY question/options/old answer is wrong (empty if ok)","explanation":"• Direct verified answer proof\\n• Same-topic exam-repeated key point 1\\n• Same-topic exam-repeated key point 2"}]

QUESTIONS:`;
}

function cbtBuildUnlimitedProPrompts(lang, mode, chapterBlocks, maxCharsPerChunk = 8200) {
  const flatEntries = [];
  chapterBlocks.forEach((blk, cIdx) => {
    blk.questions.forEach((q, qIdx) => {
      const textBlock = cbtFormatQuestionBlockForProPrompt(cIdx, qIdx, q, true);
      flatEntries.push({ cIdx, qIdx, chapterTitle: blk.title, textBlock });
    });
  });

  const totalQs = flatEntries.length;
  const fullBody = flatEntries.map((e) => e.textBlock).join("\n\n");
  const fullText = `${cbtBuildProPromptHeader(lang, mode, totalQs, "")}\n\n${fullBody}`;

  const chunks = [];
  let cur = [];
  let curLen = 0;
  const maxQsPerChunk = mode === "audit_only" ? 28 : 20;

  for (let i = 0; i < flatEntries.length; i++) {
    const entry = flatEntries[i];
    const addLen = entry.textBlock.length + 2;
    if (cur.length > 0 && (cur.length >= maxQsPerChunk || curLen + addLen > maxCharsPerChunk)) {
      chunks.push(cur);
      cur = [];
      curLen = 0;
    }
    cur.push(entry);
    curLen += addLen;
  }
  if (cur.length) chunks.push(cur);

  const partList = chunks.map((arr, idx) => {
    const startNum = flatEntries.indexOf(arr[0]) + 1;
    const endNum = startNum + arr.length - 1;
    const label = chunks.length > 1 ? `Part ${idx + 1}/${chunks.length} • Q${startNum}–Q${endNum}` : `All ${arr.length} Qs`;
    const body = arr.map((e) => e.textBlock).join("\n\n");
    const promptText = `${cbtBuildProPromptHeader(lang, mode, arr.length, label)}\n\n${body}`;
    return {
      partNum: idx + 1,
      totalParts: chunks.length,
      startNum,
      endNum,
      qCount: arr.length,
      charCount: promptText.length,
      label,
      promptText
    };
  });

  return { totalQs, totalChars: fullText.length, fullText, parts: partList };
}

function cbtBuildProPass2ReverifyPrompt(lang, flaggedItems) {
  const langRule =
    lang === "English"
      ? "Write ALL issueNote and explanation fields in crisp Indian competitive-exam English only."
      : lang === "Hindi"
      ? "Write ALL issueNote and explanation fields in pure, clear Hindi (Devanagari script) only."
      : "Match the language of each question.";

  const blocks = flaggedItems
    .map((m, idx) => {
      const o = m.options || {};
      const qText = cbtSanitizePromptField(m.text).replace(/\n/g, " \\n ");
      return `[idx:${idx}] Q: ${qText}
  A) ${cbtSanitizePromptField(o.A)}
  B) ${cbtSanitizePromptField(o.B)}
  C) ${cbtSanitizePromptField(o.C)}
  D) ${cbtSanitizePromptField(o.D)}
  SavedAns: ${m.oldCorrect}
  1st-Pass Flag: type=${m.issueType || "wrong_answer"}, aiAns=${m.aiCorrect || "none"}, note=${cbtSanitizePromptField(m.issueNote || m.aiExp || "")}`;
    })
    .join("\n\n");

  return `You are the FINAL Chief-Examiner Judge doing a 2ND-TIME DEEP RE-ANALYSIS ONLY on ${flaggedItems.length} previously flagged questions.
${langRule}

TASK: Re-verify EACH question from scratch with deep thinking (NCERT / Standard GK / Official SSC-RRB answer keys). Eliminate ANY false alarm!
Check carefully for "नहीं है / NOT / असत्य / गलत / EXCEPT / सिवाय".

Choose ONE exact "verdict" for every [idx:N]:
- "old_correct": SavedAns is ACTUALLY CORRECT (1st pass was a false alarm). Give crisp Testbook-style 2–3 bullet Exam Notes proving SavedAns.
- "ai_correct": SavedAns is DEFINITELY WRONG and one option in A/B/C/D is 100% right. Explain WHY SavedAns is wrong in "issueNote", set "correct", and give crisp Testbook-style 2–3 bullet Exam Notes in "explanation".
- "bad_question": Question itself is incomplete/garbled/factually broken. Explain exact flaw in "issueNote".
- "bad_options": None of the 4 options is right OR 2+ options are equally right. Explain exact flaw & real answer in "issueNote".
- "outdated": Outdated current affairs without year. Explain in "issueNote".

NEVER use LaTeX ($...$, \\frac, \\text{}). Use clean plain Unicode only. NEVER write "पाठ्यपुस्तक के अनुसार".

Return ONLY a valid JSON array for ALL ${flaggedItems.length} items:
[{"idx":0,"verdict":"old_correct"|"ai_correct"|"bad_question"|"bad_options"|"outdated","correct":"A"|"B"|"C"|"D"|"", "issueNote":"exact reason why wrong (empty if old_correct)","explanation":"• Direct verified answer proof\\n• Same-topic exam-repeated key point 1\\n• Same-topic exam-repeated key point 2"}]

FLAGGED QUESTIONS FOR 2ND-PASS FINAL CHECK:

${blocks}`;
}

function cbtDownloadTextFile(filename, textContent) {
  try {
    const blob = new Blob(["\uFEFF" + String(textContent || "")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch (_) {
    return false;
  }
}

function cbtSaveProAuditSession(payload) {
  try {
    localStorage.setItem(CBT_AI_PRO_SESSION_KEY, JSON.stringify({ ...payload, savedAt: Date.now() }));
  } catch (_) {}
}

function cbtLoadProAuditSession() {
  try {
    const raw = localStorage.getItem(CBT_AI_PRO_SESSION_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || Date.now() - (obj.savedAt || 0) > 6 * 60 * 60 * 1000) return null;
    return obj;
  } catch (_) {
    return null;
  }
}

/* =========================================================
   8. BACKWARD-COMPATIBLE WRAPPERS FOR premium.js & pyq.js
========================================================= */
function cbtAiAnswer(value) {
  if (typeof cbtAnswer === "function") {
    const clean = cbtAnswer(value);
    if (clean) return clean;
  }
  const match = String(value ?? "").trim().match(/^(?:(?:option|विकल्प)\s*[:.-]?\s*)?\(?([A-D])\)?[.]?$/i);
  return match ? match[1].toUpperCase() : "";
}

function cbtAiBadFormatting(s) {
  return /\\(?:[a-zA-Z]+|[()[\]{}])|\$\$?[^$\n]+\$|(?:पाठ्य\s*पुस्तक|किताब|पुस्तक|(?:दिए गए|इस|उपरोक्त)\s*(?:पृष्ठ|पेज|पाठ|अध्याय))\s*के\s*अनुसार|ऊपर दिए गए पाठ|according to (?:the |this )?(?:textbook|book|page|passage|chapter)|(?:\boption|विकल्प)\s*[:.-]?\s*\(?[a-d]\b/i.test(String(s || ""));
}

function cbtAiNotes(raw) {
  const s = String(raw || "").replace(/\\n/g, "\n").replace(/\s*•\s*/g, "\n• ").trim();
  if (!s || cbtAiBadFormatting(s)) return "";
  const lines = s.split(/\n+/).map(v => v.trim()).filter(Boolean);
  if (lines.length < 2 || lines.length > 3 || !lines.every(v => /^(?:[•●▪*-]|\d[.)])\s*\S/.test(v))) return "";
  const notes = lines.map(v => v.replace(/^(?:[•●▪*-]|\d[.)])\s*/, "").trim());
  if (notes.some(v => v.length < 5) || new Set(notes).size !== notes.length) return "";
  return notes.map(v => "• " + v).join("\n");
}

// App audit calls pass the expected row IDs. Never guess which question a broken row belongs to.
function cbtAiAuditRows(rows, opts) {
  if (!Array.isArray(opts.expectedIndices)) return rows;
  const allowed = new Set(opts.expectedIndices);
  const indexed = new Map();
  const notesOnly = opts.responseSchema === CBT_AI_SCHEMAS.shortLineOnly;
  const judge = opts.responseSchema === CBT_AI_SCHEMAS.pass2Judge;
  for (const row of rows) {
    const idx = ["string","number"].includes(typeof row?.idx) && /^\d+$/.test(String(row.idx)) ? Number(row.idx) : -1;
    if (!allowed.has(idx)) continue;
    if (indexed.has(idx)) { indexed.set(idx, null); continue; }
    const explanation = cbtAiNotes(row.explanation || row.trick || row.exp);
    const answers = [row.correct,row.answer,row.ans].filter(x => x != null && x !== "").map(cbtAiAnswer);
    const correct = answers[0] || "";
    if (!notesOnly && answers.some(x => !x || x !== correct)) { indexed.set(idx, null); continue; }
    const value = { ...row, idx, correct, explanation, answer: correct, ans: correct, trick: "", exp: "" };
    let valid = Boolean(explanation);
    if (!notesOnly) {
      const conf = Number(row.confidence);
      const code = String(judge ? row.verdict : row.status).trim().toLowerCase();
      valid = /^\d{1,3}$/.test(String(row.confidence)) && conf <= 100 &&
        (judge ? ["old_correct", "ai_correct", "bad_question", "bad_options", "outdated"] :
          ["ok", "bad_question", "bad_options", "outdated", "verify_web"]).includes(code) &&
        (code !== "ai_correct" || Boolean(correct)) &&
        (code !== "ok" || Boolean(correct) || opts.diagramIndices?.includes(idx));
      // A confident agreement which requested missing notes is incomplete without valid notes.
      // The comparison is local. Neither the saved key nor hints about it enter the blind prompt.
      if (!judge && code === "ok" && correct && opts.notesFor?.get(idx) === correct && conf >= 90 && !explanation) valid = false;
      if (judge && code === "ai_correct" && opts.savedAnswers?.[idx] === correct) valid = false;
      if (judge && (conf < 90 || (code === "old_correct" && correct && opts.savedAnswers?.[idx] && opts.savedAnswers[idx] !== correct))) valid = false;
    }
    indexed.set(idx, valid ? value : null);
  }
  const safe = [...indexed.values()].filter(Boolean);
  if (judge && safe.length !== allowed.size) {
    throw cbtAiError("JUDGE_PENDING", "Judge response incomplete or uncertain. Review pending.");
  }
  return safe;
}

function cbtAiVisionQuestion(item, opts) {
  if (!item || typeof item !== "object") return null;
  const text = String(item.text || item.question || item.q || "").trim();
  const o = item.options || item.opts || {};
  const A = String(o.A ?? item.A ?? "").trim();
  const B = String(o.B ?? item.B ?? "").trim();
  const C = String(o.C ?? item.C ?? "").trim();
  const D = String(o.D ?? item.D ?? "").trim();
  const answers = [item.correct, item.answer, item.ans].filter(v => v != null).map(cbtAiAnswer);
  const correct = answers[0];
  if (answers.some(k => k !== correct)) return null;
  if ([o.A ?? item.A, o.B ?? item.B, o.C ?? item.C, o.D ?? item.D].some(v => typeof v !== "string" && !Number.isFinite(v))) return null;
  const explanation = String(item.explanation || item.trick || item.exp || "").trim();
  const topic = String(item.topic || "").trim();
  const examTag = String(item.examTag || "").trim();
  const rawPri = Number(item.priority);
  const examPriority = Number.isInteger(rawPri) && rawPri >= 1 && rawPri <= 10 ? rawPri : 0;

  if (!text || !A || !B || !C || !D || !["A", "B", "C", "D"].includes(correct)) return null;
  return {
    id: uid("q"),
    text,
    options: { A, B, C, D },
    correct,
    ...(topic ? { topic } : {}),
    ...(examTag ? { examTag } : {}),
    ...(explanation ? { explanation } : {}),
    ...(opts?.validateGenerated ? { _optionTruth: String(item.optionTruth || "").trim().toUpperCase() } : {}),
    ...(examPriority ? { _examPriority: examPriority } : {}),
    _checked: true
  };
}

async function callGeminiVisionBatch(apiKeys, mediaParts, systemPrompt, userPrompt, modelPref, onModelSwitch, keyStartOffset = -1, opts = {}) {
  const tLevel = (opts && opts.thinkingLevel) || "LOW";
  const tBudget = opts && typeof opts.thinkingBudget === "number" ? opts.thinkingBudget : (tLevel === "LOW" ? 1024 : tLevel === "HIGH" ? 4096 : 2048);
  const res = await cbtCallGeminiUnified({
    apiKeys,
    mediaParts,
    systemPrompt,
    userPrompt,
    modelPref: modelPref || "smart",
    useJudgeTier: false,
    onRows: opts?.validateGenerated && typeof opts.onRows === "function" ?
      (items,model) => opts.onRows(items.map(item=>cbtAiVisionQuestion(item,opts)).filter(Boolean),model) : null,
    // Keep shared schemas immutable. A fill request may use fewer slots when the page is exhausted.
    responseSchema: !opts?.validateGenerated ? CBT_AI_SCHEMAS.mcqArray :
      Number.isSafeInteger(opts.maxNewQuestions) && opts.maxNewQuestions > 0 ?
        { ...CBT_AI_SCHEMAS.generated, maxItems: opts.maxNewQuestions } : CBT_AI_SCHEMAS.generated,
    thinkingLevel: tLevel,
    thinkingBudget: tBudget,
    temperature: 0.4,
    maxOutputTokens: 65536,
    timeoutMs: (opts && opts.timeoutMs) || 55000,
    keyStartOffset,
    deadlineMs: opts?.deadlineMs,
    signal: opts?.signal,
    continuation: opts?.continuation,
    idleMs: opts?.idleMs,
    onAttempt: opts?.onAttempt,
    stage: opts?.stage,
    page: opts?.page,
    isolateKey: opts && opts.isolateKey === false ? false : true,
    stream: opts && opts.stream === false ? false : true,
    onStreamProgress: (opts && opts.onStreamProgress) || null,
    onModelSwitch
  });

  const questions = (res.items || []).map(item=>cbtAiVisionQuestion(item,opts)).filter(Boolean);

  return { questions, usedModel: res.usedModel, usedKeyIdx: res.usedKeyIdx,
    finishReason: res.finishReason, streamError: res.streamError, rawCount: res.items.length };
}

// Audit batches retry the same key. Only absent row IDs are requested again.
// Keep the legacy raw text API single-shot for callers without an audit schema.
async function callGeminiTextJsonBatch(apiKeys, systemPrompt, userPrompt, modelPref, onModelSwitch, keyStartOffset = -1, opts = {}) {
  if (!Array.isArray(opts.expectedIndices)) {
    return cbtAiTextOnce(apiKeys, systemPrompt, userPrompt, modelPref, onModelSwitch, keyStartOffset, opts);
  }
  const keys = cbtAiKeys(apiKeys);
  if (!keys.length) throw cbtAiError("NO_KEY", "API key missing");
  const worker = (keyStartOffset >= 0 ? keyStartOffset : aiGlobalKeyCursor++) % keys.length;
  const judge = opts.responseSchema === CBT_AI_SCHEMAS.pass2Judge;
  const continuation = {next:0};
  const session = typeof cbtSession === "function" ? cbtSession() : null;
  const check = () => {
    if (opts.signal?.aborted || opts.shouldAbort?.() || (session && typeof cbtValid === "function" && !cbtValid(session))) {
      throw cbtAiStopped();
    }
  };
  const completed = new Map();
  let prompt = userPrompt, ids = opts.expectedIndices.slice(), result;
  for (let pass = 0; pass < 2; pass++) {
    let current;
    for (let attempt = 0; ; attempt++) {
      check();
      try {
        current = await cbtAiTextOnce(keys, systemPrompt, prompt, modelPref, onModelSwitch, worker, {
          ...opts, expectedIndices:ids, continuation
        });
        check();
        break;
      } catch (e) {
        check();
        if (!cbtAiRetryable(e.code) || attempt >= 4 || opts.deadlineMs) {
          if (pass && result) return {...result, items:[...completed.values()]};
          throw e;
        }
        const at = cbtAiNextTry(keys[worker], e, attempt + 1);
        cbtAiNotify(onModelSwitch, "K" + (worker+1), cbtAiWaitLabel(e.code, at));
        do {
          await cbtAiSleep(Math.min(opts.shouldAbort ? 2000 : 60000, at-Date.now()), opts.signal);
          check();
        } while (Date.now() < at);
      }
    }
    result = current;
    for (const item of current.items) completed.set(item.idx, item);
    ids = ids.filter(idx => !completed.has(idx));
    if (judge || !ids.length || !opts.retryPrompt || pass) break;
    prompt = opts.retryPrompt(new Set(ids));
    if (!prompt) break;
  }
  return {...result, items:[...completed.values()]};
}


async function cbtAiTextOnce(apiKeys, systemPrompt, userPrompt, modelPref, onModelSwitch, keyStartOffset = -1, opts = {}) {
  const res = await cbtCallGeminiUnified({
    apiKeys,
    mediaParts: [],
    systemPrompt,
    userPrompt,
    modelPref: modelPref || "smart",
    useJudgeTier: Boolean(opts.useJudgeTier),
    preferLite: false,
    useGoogleSearch: Boolean(opts.useGoogleSearch),
    responseSchema: opts.responseSchema || null,
    thinkingLevel: opts.thinkingLevel || "",
    thinkingBudget: typeof opts.thinkingBudget === "number" ? opts.thinkingBudget : 4096,
    temperature: typeof opts.temperature === "number" ? opts.temperature : 0.1,
    maxOutputTokens: opts.maxOutputTokens || 65536,
    timeoutMs: opts.timeoutMs || 55000,
    keyStartOffset,
    deadlineMs: opts?.deadlineMs,
    signal: opts?.signal,
    continuation: opts?.continuation,
    idleMs: opts?.idleMs,
    onAttempt: opts?.onAttempt,
    stage: opts?.stage,
    page: opts?.page,
    isolateKey: opts && opts.isolateKey === false ? false : true,
    stream: opts.stream === false ? false : true,
    onStreamProgress: opts.onStreamProgress || null,
    onModelSwitch
  });
  return {
    items: cbtAiAuditRows(res.items, opts),
    usedModel: res.usedModel,
    usedKeyIdx: res.usedKeyIdx,
    finishReason: res.finishReason,
    groundingSources: res.groundingSources || [],
    webSearchQueries: res.webSearchQueries || [],
    searchGrounded: Boolean(res.searchGrounded),
    searchFallbackOffline: Boolean(res.searchFallbackOffline)
  };
}

/* =========================================================
   9. ANTI-GUESS RANDOMIZER (BALANCED A/B/C/D + EXPLANATION GUARD)
========================================================= */
function cbtHasLetterRefOption(opts) {
  const vals = [opts.A, opts.B, opts.C, opts.D].map((v) => String(v || ""));
  return vals.some((v) =>
    /(?:\bboth\s*\(?[a-d]\)?|\beither\s*\(?[a-d]\)?|\bneither\s*\(?[a-d]\)?|\boption\s*[a-d]\b|\b[a-d]\s*(?:and|&|or)\s*[a-d]\b|[a-d]\s*(?:और|तथा|एवं|या)\s*[a-d]|उपर्युक्त\s*दोनों|उपरोक्त\s*दोनों)/i.test(v)
  );
}

function cbtHasExplanationLetterRef(expText) {
  const s = String(expText || "");
  if (!s) return false;
  return /(?:\b(?:option|opt\.?|choice|answer)\s*[\(\[]?[A-D][\)\]]?\b|(?:विकल्प|ऑप्शन|उत्तर)\s*[\(\[]?[A-D][\)\]]?)/i.test(s);
}

function cbtIsFixedTailOption(val) {
  return /(?:all of the above|none of the above|all of these|none of these|उपर्युक्त\s*सभी|उपरोक्त\s*सभी|इनमें\s*से\s*कोई\s*नहीं|उपरोक्त\s*में\s*से\s*कोई\s*नहीं|उपर्युक्त\s*में\s*से\s*कोई\s*नहीं|इनमें\s*से\s*सभी)/i.test(
    String(val || "")
  );
}

function cbtFisherYates(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function cbtBuildBalancedKeys(count) {
  const keys = ["A", "B", "C", "D"];
  const pool = [];
  while (pool.length < count) {
    pool.push(...cbtFisherYates(keys));
  }
  const result = pool.slice(0, count);
  for (let i = 2; i < result.length; i++) {
    if (result[i] === result[i - 1] && result[i] === result[i - 2]) {
      const alt = keys.find((k) => k !== result[i] && k !== result[i + 1]);
      if (alt) result[i] = alt;
    }
  }
  return result;
}

function cbtRandomizeGeneratedQuiz(questions, opts = {}) {
  if (!Array.isArray(questions) || !questions.length) return questions;
  const shuffleOrder = opts.shuffleOrder !== false;
  const balanceOptions = opts.balanceOptions !== false;

  const list = shuffleOrder ? cbtFisherYates(questions) : questions.slice();
  if (!balanceOptions) return list;

  const targetKeys = cbtBuildBalancedKeys(list.length);
  const allKeys = ["A", "B", "C", "D"];

  return list.map((q, idx) => {
    if (!q || !q.options || !allKeys.includes(q.correct)) return q;
    const o = q.options;
    if (cbtHasLetterRefOption(o) || cbtHasExplanationLetterRef(q.explanation)) return q;

    const tailFixedD = cbtIsFixedTailOption(o.D);
    if (tailFixedD && q.correct === "D") {
      const abc = cbtFisherYates([o.A, o.B, o.C]);
      return { ...q, options: { A: abc[0], B: abc[1], C: abc[2], D: o.D }, correct: "D" };
    }

    const movableKeys = tailFixedD ? ["A", "B", "C"] : ["A", "B", "C", "D"];
    let desiredKey = targetKeys[idx];
    if (!movableKeys.includes(desiredKey)) {
      desiredKey = movableKeys[Math.floor(Math.random() * movableKeys.length)];
    }

    const correctText = o[q.correct];
    const wrongTexts = cbtFisherYates(
      movableKeys.filter((k) => k !== q.correct).map((k) => o[k])
    );

    const nextOpts = tailFixedD ? { D: o.D } : {};
    let wPtr = 0;
    movableKeys.forEach((k) => {
      if (k === desiredKey) nextOpts[k] = correctText;
      else nextOpts[k] = wrongTexts[wPtr++];
    });

    return {
      ...q,
      options: { A: nextOpts.A, B: nextOpts.B, C: nextOpts.C, D: nextOpts.D },
      correct: desiredKey
    };
  });
}

// Required by js/app.js live exam paper integrity check
function cbtReviewToken(q) {
  let hash = 2166136261;
  for (const ch of JSON.stringify([q.id, q.text, ...["A", "B", "C", "D"].map((k) => q.options?.[k]), q.correct])) {
    hash = Math.imul(hash ^ ch.codePointAt(0), 16777619);
  }
  return (hash >>> 0).toString(36);
}
