/* =========================================================
   UNIFIED AI ENGINE v4.0 (js/ai-engine.js) — Hydrogen Turbo Free-Tier Stack
   - Live Verified Priority Stack (Dec 2026):
     Tier-1 / Judge: gemini-4-hydrogen (ALWAYS #1) -> gemini-3.8-flash -> gemini-3.6-flash
     Backup Lite:    gemini-3.5-flash-lite -> gemini-3.1-flash-lite
     Legacy Search:  gemini-2.5-flash-lite (only if supported by key)
   - Fixed Multi-Key Collision Bug (true worker-to-key pinning for 3+ keys)
   - Live SSE Streaming + Thinking Heartbeat (eliminates mobile idle drops!)
   - Fast Smart Timeouts & Session Model Discovery Cache (0ms warm boot)
   - Zero Key-Killer Bug on Free-Tier 429 / 400 / 403
   - Safe PDF Upload Cap (Max 1 PDF <= 25 MB) + Tuned Image Compression
   - Anti-Guess Randomizer with Explanation Option-Letter Guard
========================================================= */

const CBT_AI_PRO_SESSION_KEY = "cbt_pro_audit_session_v2";
const CBT_AI_MODELS_SESS_KEY = "cbt_ai_models_cache_v4";

// Live model discovery cache & per-(model::keyIdx) health maps
let aiLiveModelsCache = { key: "", tier1: [], judge: [], tier2: [], searchFree: [] };
let aiLiveModelsByKey = {};      // key -> Set(modelNames)
let aiKeyModelSupport = {};      // model -> Set(keyIdx)
let aiLastGoodMainModel = "";
let aiGlobalKeyCursor = 0;
let aiModelCooldown = {};        // backward-compat map
let aiModelKeyCooldown = {};     // `${model}::${keyIdx}` -> timestamp ms
let aiModelKeyDailyDead = {};    // `${model}::${keyIdx}` -> true (skip rest of session)
let aiThinkLevelModels = {};     // dynamic override map
let aiNoThinkCfgModels = {};     // model -> true if thinkingConfig rejected completely
let aiNoIncludeThoughts = {};    // model -> true if includeThoughts rejected
let aiNoSchemaModels = {};       // model -> true if responseSchema rejected
let aiNoSearchModels = {};       // `${model}::${keyIdx}` -> true if google_search rejected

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
        explanation: { type: "STRING" }
      },
      required: ["text", "options", "correct", "explanation"]
    }
  },

  // Pass 1: Reason-First True Blind Audit (analysis MUST come before status & correct)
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

/* =========================================================
   2. LIVE MULTI-KEY MODEL DISCOVERY (WITH 30-MIN SESSION CACHE)
========================================================= */
function cbtIsPaidOnlyGeminiModel(name) {
  return /(4-neon|4-carbon|3\.1-pro|3-pro|pro-preview)/i.test(String(name || ""));
}

function cbtHashKeySig(keys) {
  let h = 2166136261;
  const s = (keys || []).join("|");
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  }
  return `free_v4_${(h >>> 0).toString(36)}_${(keys || []).length}`;
}

function cbtReadModelsSessionCache(cacheSig) {
  try {
    const raw = sessionStorage.getItem(CBT_AI_MODELS_SESS_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || obj.key !== cacheSig) return null;
    if (Date.now() - (obj.savedAt || 0) > 30 * 60 * 1000) return null;
    if (!Array.isArray(obj.tier1) || !obj.tier1.length) return null;
    return obj;
  } catch (_) {
    return null;
  }
}

function cbtWriteModelsSessionCache(cacheObj) {
  try {
    sessionStorage.setItem(
      CBT_AI_MODELS_SESS_KEY,
      JSON.stringify({
        key: cacheObj.key,
        tier1: cacheObj.tier1,
        judge: cacheObj.judge,
        tier2: cacheObj.tier2,
        searchFree: cacheObj.searchFree,
        savedAt: Date.now()
      })
    );
  } catch (_) {}
}

async function cbtFetchModelsForSingleKey(apiKey) {
  if (!apiKey) return [];
  if (aiLiveModelsByKey[apiKey]) return Array.from(aiLiveModelsByKey[apiKey]);

  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
      { signal: ctrl.signal }
    );
    clearTimeout(tid);
    if (!res.ok) return [];
    const data = await res.json();
    const rawModels = Array.isArray(data.models) ? data.models : [];

    const usable = rawModels
      .filter((m) => {
        const name = (m.name || "").replace(/^models\//, "");
        const methods = m.supportedGenerationMethods || [];
        if (!methods.includes("generateContent")) return false;
        if (!name.startsWith("gemini-")) return false;
        if (/(embedding|imagen|veo|tts|audio|live|robotics|computer-use|aqa|image|nano|transcribe|omni|decision|argon|lyria|genie)/i.test(name)) {
          return false;
        }
        // Exclude deprecated/legacy models & auto-routing aliases (3.7->3.8, 3.5->3.6) so quota isn't double-hit
        if (/^gemini-(1\.|2\.0|2\.5-pro)/i.test(name)) return false;
        if (/^gemini-2\.5-flash(?!-lite)/i.test(name)) return false;
        if (/^gemini-3\.7-flash$/i.test(name)) return false;
        if (/^gemini-3\.5-flash$/i.test(name)) return false;
        return name.includes("hydrogen") || name.includes("flash");
      })
      .map((m) => (m.name || "").replace(/^models\//, ""));

    const unique = Array.from(new Set(usable));
    aiLiveModelsByKey[apiKey] = new Set(unique);
    return unique;
  } catch (_) {
    clearTimeout(tid);
    return [];
  }
}

async function getLiveGeminiModels(apiKeyOrKeys, opts = {}) {
  const keys = Array.isArray(apiKeyOrKeys)
    ? apiKeyOrKeys.map((k) => String(k || "").trim()).filter(Boolean)
    : apiKeyOrKeys
    ? [String(apiKeyOrKeys).trim()]
    : [];

  const cacheSig = cbtHashKeySig(keys);

  if (!aiLiveModelsCache.key || opts.force) {
    aiLiveModelsByKey = {};
    aiKeyModelSupport = {};
  }

  if (
    !opts.force &&
    aiLiveModelsCache.key === cacheSig &&
    (aiLiveModelsCache.tier1.length || aiLiveModelsCache.tier2.length)
  ) {
    return aiLiveModelsCache;
  }

  if (!opts.force && keys.length) {
    const sessCached = cbtReadModelsSessionCache(cacheSig);
    if (sessCached) {
      aiLiveModelsCache = {
        key: cacheSig,
        tier1: sessCached.tier1,
        judge: sessCached.judge,
        tier2: sessCached.tier2,
        searchFree: sessCached.searchFree || []
      };
      return aiLiveModelsCache;
    }
  }

  const fallback = {
    key: cacheSig,
    tier1: ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.6-flash"],
    judge: ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.6-flash"],
    tier2: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
    searchFree: []
  };

  if (!keys.length) return fallback;

  try {
    const perKeyLists = await Promise.all(
      keys.map((k) => cbtFetchModelsForSingleKey(k).catch(() => []))
    );

    aiKeyModelSupport = {};
    const allDiscovered = new Set();
    perKeyLists.forEach((list, kIdx) => {
      list.forEach((mName) => {
        allDiscovered.add(mName);
        if (!aiKeyModelSupport[mName]) aiKeyModelSupport[mName] = new Set();
        aiKeyModelSupport[mName].add(kIdx);
      });
    });

    const unique = Array.from(allDiscovered);
    if (!unique.length) return fallback;

    const allowedForTier = unique.filter((n) => !cbtIsPaidOnlyGeminiModel(n));

    const tier1 = allowedForTier
      .filter((n) => !n.includes("lite"))
      .sort((a, b) => {
        const rank = (x) => {
          let s = 0;
          if (x === "gemini-4-hydrogen") s += 300;
          else if (x.includes("4-hydrogen")) s += 280;
          else if (x === "gemini-3.8-flash") s += 230;
          else if (x.includes("3.8-flash")) s += 215;
          else if (x === "gemini-3.6-flash") s += 200;
          else if (x.includes("3.6-flash")) s += 185;
          else if (x.includes("3-flash")) s += 160;
          else s += 110;
          if (x.includes("preview") || x.includes("exp")) s -= 20;
          return s;
        };
        return rank(b) - rank(a);
      })
      .slice(0, 4);

    // Always ensure gemini-4-hydrogen stays #1 even if discovery omitted it transiently
    if (tier1.length && !tier1.includes("gemini-4-hydrogen")) {
      tier1.unshift("gemini-4-hydrogen");
    }

    const judge = tier1.slice();

    const tier2 = allowedForTier
      .filter((n) => n.includes("lite") && !n.includes("2.5-flash-lite"))
      .sort((a, b) => {
        const rank = (x) =>
          (x === "gemini-3.5-flash-lite" ? 170 : x.includes("3.5") ? 155 : x.includes("3.1") ? 130 : 100) -
          (x.includes("preview") ? 10 : 0);
        return rank(b) - rank(a);
      })
      .slice(0, 3);

    const searchFree = unique.filter((n) => n === "gemini-2.5-flash-lite");

    aiLiveModelsCache = {
      key: cacheSig,
      tier1: tier1.length ? tier1 : fallback.tier1,
      judge: judge.length ? judge : fallback.judge,
      tier2: tier2.length ? tier2 : fallback.tier2,
      searchFree
    };
    cbtWriteModelsSessionCache(aiLiveModelsCache);
    return aiLiveModelsCache;
  } catch (_) {
    return fallback;
  }
}

/* =========================================================
   3. ROBUST JSON UNWRAPPER & PARTIAL RECOVERY
========================================================= */
function cbtRecoverPartialJsonObjects(str) {
  if (typeof recoverPartialJsonObjects === "function") {
    const rec = recoverPartialJsonObjects(str);
    if (Array.isArray(rec) && rec.length) return rec;
  }
  const items = [];
  let depth = 0;
  let start = -1;
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0 && start !== -1) {
        try {
          const obj = JSON.parse(str.slice(start, i + 1));
          if (obj && typeof obj === "object") items.push(obj);
        } catch (_) {}
        start = -1;
      }
    }
  }
  return items;
}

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

  const sliceForRecovery = s !== -1 ? cleaned.slice(s) : cleaned;
  const rec = cbtRecoverPartialJsonObjects(sliceForRecovery);
  return Array.isArray(rec) && rec.length ? rec : [];
}

/* =========================================================
   4. SAFE PDF (MAX 1 PDF <= 25 MB) + TUNED IMAGE PREPARER
========================================================= */
function readPdfAsBase64ForAi(file) {
  return new Promise((resolve, reject) => {
    const maxRawBytes = 25 * 1024 * 1024;
    if (file.size > maxRawBytes) {
      reject(new Error(`PDF "${file.name}" exceeds 25 MB. Please select a smaller PDF (<= 25 MB).`));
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
    throw new Error("Select only 1 PDF at a time (multiple PDFs exceed upload memory limits on mobile).");
  }

  const totalRawBytes = list.reduce((sum, f) => sum + ((f && f.size) || 0), 0);
  if (pdfFiles.length === 1 && totalRawBytes > 28 * 1024 * 1024) {
    throw new Error("Total selected files exceed 28 MB. Please select a smaller PDF or fewer pages.");
  }

  const maxDim = Number(opts.maxDim) || 1080;
  const quality = Number(opts.quality) || 0.75;

  return Promise.all(
    list.map((f) => {
      const isPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name || "");
      if (isPdf) return readPdfAsBase64ForAi(f);
      return compressImageForAi(f, maxDim, quality);
    })
  );
}

/* =========================================================
   5. CORE UNIFIED GEMINI CALLER (HYDROGEN FIRST + STREAM HEARTBEAT)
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

async function cbtCallGeminiUnified({
  apiKeys,
  mediaParts = [],
  systemPrompt,
  userPrompt,
  modelPref = "smart",
  useJudgeTier = false,
  preferLite = false,
  useGoogleSearch = false,
  responseSchema = null,
  thinkingLevel = "",
  thinkingBudget = 2048,
  temperature = 0.15,
  maxOutputTokens = 65536,
  timeoutMs = 55000,
  keyStartOffset = -1,
  stream = true,
  onStreamProgress = null,
  onModelSwitch = null
}) {
  const { tier1, judge, tier2, searchFree } = await getLiveGeminiModels(apiKeys);

  const isShortLineTask = Boolean(
    preferLite && !useGoogleSearch && !useJudgeTier
  );
  const resolvedLevel = cbtResolveThinkingLevel(
    thinkingLevel || (isShortLineTask ? "LOW" : ""),
    thinkingBudget
  );

  // STRICT QUALITY PRIORITY: gemini-4-hydrogen is ALWAYS tried #1 across all healthy keys
  const primaryPool = (useJudgeTier || useGoogleSearch) ? judge : tier1;
  const mainOrdered = primaryPool.slice();

  // FIXED MULTI-KEY PINNING: keyStartOffset === 0 now properly pins to Key 1 (no collision with Key 2!)
  const startOff =
    typeof keyStartOffset === "number" && keyStartOffset >= 0
      ? keyStartOffset % Math.max(1, apiKeys.length)
      : aiGlobalKeyCursor++ % Math.max(1, apiKeys.length);
  const keyOrder = apiKeys.map((_, i) => (i + startOff) % apiKeys.length);

  const isPairHealthy = (model, kIdx) => {
    const pk = `${model}::${kIdx}`;
    if (aiModelKeyDailyDead[pk]) return false;
    if (aiModelKeyCooldown[pk] && aiModelKeyCooldown[pk] > Date.now()) return false;
    if (model === "gemini-2.5-flash-lite" && aiKeyModelSupport[model] && !aiKeyModelSupport[model].has(kIdx)) {
      return false;
    }
    return true;
  };

  const waitWithCountdown = async (totalSec, reasonLabel, nextModel) => {
    const secs = Math.max(2, Math.round(totalSec));
    for (let left = secs; left > 0; left--) {
      if (typeof onModelSwitch === "function") {
        onModelSwitch(nextModel || "gemini-4-hydrogen", `${reasonLabel} • ${left}s`);
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
  };

  let saw429 = false;
  let sawMinute429 = false;
  let saw503 = false;
  let sawTimeout = false;
  let sawMaxTokens = false;
  let skippedByCooldown = 0;
  let suggestedWaitSec = 0;
  const attemptLogs = [];

  const sendRequest = async (model, apiKey, useThinkCap, useSchema, useSearch, includeThoughtsOpt = true) => {
    const isGemini4 = /^gemini-4/i.test(model);
    const isGemini3 = /^gemini-3/i.test(model);
    const isGemini25 = /^gemini-2\.5/i.test(model);

    const safeMaxOut = Math.min(65536, Math.max(Number(maxOutputTokens) || 65536, isGemini4 ? 65536 : 32768));
    const genCfg = { maxOutputTokens: safeMaxOut };

    // Gemini 4 rejects/ignores sampling params; keep clean for 4-Hydrogen
    if (!isGemini4 && typeof temperature === "number") {
      genCfg.temperature = temperature;
    }

    if (useSchema && responseSchema && !aiNoSchemaModels[model]) {
      genCfg.responseMimeType = "application/json";
      genCfg.responseSchema = responseSchema;
    } else if (!useSearch) {
      genCfg.responseMimeType = "application/json";
    }

    const useStreamNow = Boolean(stream && typeof TextDecoder !== "undefined");

    if (useThinkCap && !aiNoThinkCfgModels[model]) {
      if (isGemini4 || isGemini3 || aiThinkLevelModels[model]) {
        let lvl = resolvedLevel;
        if (lvl === "XHIGH" && !/^gemini-4-hydrogen/i.test(model)) {
          lvl = "HIGH";
        }
        if (lvl) {
          genCfg.thinkingConfig = { thinkingLevel: lvl };
          // HEARTBEAT TRICK: includeThoughts:true ONLY during SSE streaming keeps mobile networks alive!
          if (includeThoughtsOpt && !aiNoIncludeThoughts[model]) {
            genCfg.thinkingConfig.includeThoughts = useStreamNow;
          }
        }
      } else if (isGemini25 && thinkingBudget > 0) {
        genCfg.thinkingConfig = { thinkingBudget };
      }
    }

    const reqParts = [
      ...mediaParts.map((p) => ({ inline_data: { mime_type: p.mimeType, data: p.data } })),
      { text: userPrompt }
    ];

    const bodyPayload = {
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ parts: reqParts }],
      generationConfig: genCfg
    };

    if (useSearch) {
      bodyPayload.tools = [{ google_search: {} }];
    }

    const controller = new AbortController();
    // Fast header timeout: with SSE + thought heartbeat, headers arrive in 2-8s
    const headerTimeout = useStreamNow ? Math.max(45000, Math.min(timeoutMs, 65000)) : Math.max(timeoutMs, 75000);
    const tId = setTimeout(() => controller.abort(), headerTimeout);
    try {
      const endpoint = useStreamNow ? "streamGenerateContent?alt=sse&" : "generateContent?";
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:${endpoint}key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload)
      });
      clearTimeout(tId);
      res._cbtStreamed = useStreamNow;
      res._cbtAbortCtrl = controller;
      return res;
    } catch (err) {
      clearTimeout(tId);
      throw err;
    }
  };

  const readGeminiSuccessResponse = async (res, model) => {
    if (res._cbtStreamed && res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let sseBuf = "";
      let nonThoughtOut = "";
      let allOut = "";
      let finReason = "";
      const seenUris = new Set();
      const groundingSources = [];
      const webSearchQueries = [];
      let lastReportedCnt = 0;
      let reportedThinking = false;

      const ctrl = res._cbtAbortCtrl;
      let idleTimer = null;
      const hardTimer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 135000) : null;
      const bumpIdle = () => {
        if (idleTimer) clearTimeout(idleTimer);
        if (ctrl) idleTimer = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 38000);
      };
      bumpIdle();

      const processPayloadLine = (jsonLine) => {
        if (!jsonLine || jsonLine === "[DONE]") return;
        let obj;
        try { obj = JSON.parse(jsonLine); } catch (_) { return; }
        const cand = obj && obj.candidates && obj.candidates[0];
        if (!cand) return;
        if (cand.finishReason) finReason = cand.finishReason;

        const chunks = (cand.groundingMetadata && cand.groundingMetadata.groundingChunks) || [];
        chunks.forEach((ch) => {
          const uri = ch && ch.web && ch.web.uri ? String(ch.web.uri).trim() : "";
          if (!uri || seenUris.has(uri)) return;
          seenUris.add(uri);
          groundingSources.push({ title: String((ch.web && ch.web.title) || "Google Source").trim(), uri });
        });
        const wq = (cand.groundingMetadata && cand.groundingMetadata.webSearchQueries) || [];
        wq.forEach((q) => { if (q && !webSearchQueries.includes(q)) webSearchQueries.push(q); });

        const parts = (cand.content && cand.content.parts) || [];
        let sawThoughtChunk = false;
        parts.forEach((p) => {
          if (!p || !p.text) return;
          if (p.thought) {
            sawThoughtChunk = true;
          } else {
            nonThoughtOut += p.text;
          }
          allOut += p.text;
        });

        if (typeof onStreamProgress === "function") {
          if (sawThoughtChunk && !nonThoughtOut && !reportedThinking) {
            reportedThinking = true;
            onStreamProgress(0, model, "thinking");
          }
          if (nonThoughtOut) {
            const matches = nonThoughtOut.match(/"text"\s*:/g) || nonThoughtOut.match(/"idx"\s*:/g);
            const estCnt = matches ? matches.length : 0;
            if (estCnt > lastReportedCnt) {
              lastReportedCnt = estCnt;
              onStreamProgress(estCnt, model, "writing");
            }
          }
        }
      };

      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          bumpIdle();
          sseBuf += decoder.decode(value, { stream: true });
          const lines = sseBuf.split(/\r?\n/);
          sseBuf = lines.pop() || "";
          for (let i = 0; i < lines.length; i++) {
            const ln = lines[i].trim();
            if (ln.startsWith("data:")) processPayloadLine(ln.slice(5).trim());
          }
        }
        sseBuf += decoder.decode();
        sseBuf.split(/\r?\n/).forEach((l) => {
          const ln = l.trim();
          if (ln.startsWith("data:")) processPayloadLine(ln.slice(5).trim());
        });
      } catch (streamErr) {
        // Salvage any completed items already streamed before network drop
        const partialRaw = nonThoughtOut.trim();
        if (!partialRaw) throw streamErr;
      } finally {
        if (idleTimer) clearTimeout(idleTimer);
        if (hardTimer) clearTimeout(hardTimer);
      }

      const rawOut = (nonThoughtOut || allOut).trim();
      return { rawOut, finReason, groundingSources, webSearchQueries };
    }

    const json = await res.json();
    const cand = json.candidates && json.candidates[0];
    const finReason = (cand && cand.finishReason) || "";
    const rawChunks = (cand && cand.groundingMetadata && cand.groundingMetadata.groundingChunks) || [];
    const seenUris = new Set();
    const groundingSources = [];
    rawChunks.forEach((ch) => {
      const uri = ch && ch.web && ch.web.uri ? String(ch.web.uri).trim() : "";
      if (!uri || seenUris.has(uri)) return;
      seenUris.add(uri);
      groundingSources.push({ title: String((ch.web && ch.web.title) || "Google Source").trim(), uri });
    });
    const webSearchQueries = (cand && cand.groundingMetadata && cand.groundingMetadata.webSearchQueries) || [];
    const parts = (cand && cand.content && cand.content.parts) || [];
    const nonThoughtText = parts.filter((p) => !p.thought).map((p) => p.text || "").join("\n").trim();
    const rawOut = nonThoughtText || parts.map((p) => p.text || "").join("\n").trim();
    return { rawOut, finReason, groundingSources, webSearchQueries };
  };

  const tryModelsPass = async (modelList, passTag, skipCooldownCheck = false, allowSearchInPass = false) => {
    for (let mIdx = 0; mIdx < modelList.length; mIdx++) {
      const model = modelList[mIdx];
      const isLite = model.includes("lite");
      let modelTimeouts = 0;

      for (let pos = 0; pos < keyOrder.length; pos++) {
        const kIdx = keyOrder[pos];
        const pk = `${model}::${kIdx}`;
        if (aiModelKeyDailyDead[pk]) continue;
        if (!skipCooldownCheck && !isPairHealthy(model, kIdx)) {
          skippedByCooldown++;
          continue;
        }

        const apiKey = apiKeys[kIdx];
        const wantSearch = Boolean(allowSearchInPass && !aiNoSearchModels[pk]);
        const initialSchema = Boolean(responseSchema && !aiNoSchemaModels[model] && !wantSearch);

        if (typeof onModelSwitch === "function") {
          const keyNote = apiKeys.length > 1 ? ` K${kIdx + 1}` : "";
          const searchNote = wantSearch ? " 🌐" : "";
          onModelSwitch(model, `${isLite ? "Lite" : passTag}${searchNote}${keyNote}`);
        }

        try {
          let activeSearch = wantSearch;
          let activeSchema = initialSchema;
          let res = await sendRequest(model, apiKey, true, activeSchema, activeSearch, true);

          // 1. Recover cleanly from HTTP 400 parameter incompatibilities
          if (!res.ok && res.status === 400) {
            const chkErr = await res.clone().json().catch(() => ({}));
            const chkMsg = (chkErr.error && chkErr.error.message) || "";

            if (/includeThoughts|include_thoughts/i.test(chkMsg) && !aiNoIncludeThoughts[model]) {
              aiNoIncludeThoughts[model] = true;
              res = await sendRequest(model, apiKey, true, activeSchema, activeSearch, false);
            }
            if (!res.ok && res.status === 400) {
              const e2 = await res.clone().json().catch(() => ({}));
              const m2 = (e2.error && e2.error.message) || "";
              if (/think|budget|level/i.test(m2) && !aiNoThinkCfgModels[model]) {
                if (!aiThinkLevelModels[model] && !/^gemini-2\.5/i.test(model)) {
                  aiThinkLevelModels[model] = true;
                  res = await sendRequest(model, apiKey, true, activeSchema, activeSearch, false);
                }
                if (!res.ok && res.status === 400) {
                  aiNoThinkCfgModels[model] = true;
                  res = await sendRequest(model, apiKey, false, activeSchema, activeSearch, false);
                }
              }
            }
            if (!res.ok && res.status === 400 && activeSearch) {
              aiNoSearchModels[pk] = true;
              activeSearch = false;
              if (model !== "gemini-2.5-flash-lite") {
                activeSchema = Boolean(responseSchema && !aiNoSchemaModels[model]);
                res = await sendRequest(model, apiKey, !aiNoThinkCfgModels[model], activeSchema, false, false);
              }
            }
            if (!res.ok && res.status === 400 && activeSchema) {
              aiNoSchemaModels[model] = true;
              activeSchema = false;
              res = await sendRequest(model, apiKey, !aiNoThinkCfgModels[model], false, activeSearch, false);
            }
            if (!res.ok && res.status === 400 && !/api[\s_-]?key/i.test(chkMsg)) {
              res = await sendRequest(model, apiKey, false, false, false, false);
            }
          }

          // 2. Never let Google Search 429/403 kill a healthy API key
          if (!res.ok && activeSearch && (res.status === 429 || res.status === 403)) {
            aiNoSearchModels[pk] = true;
            activeSearch = false;
            if (model === "gemini-2.5-flash-lite") {
              attemptLogs.push(`${model} K${kIdx + 1}: Search N/A (${res.status})`);
              continue;
            }
            activeSchema = Boolean(responseSchema && !aiNoSchemaModels[model]);
            res = await sendRequest(model, apiKey, !aiNoThinkCfgModels[model], activeSchema, false, false);
          }

          if (res.ok) {
            const { rawOut, finReason, groundingSources, webSearchQueries } = await readGeminiSuccessResponse(res, model);
            if (finReason === "MAX_TOKENS") sawMaxTokens = true;
            const searchGrounded = Boolean(groundingSources.length > 0 || webSearchQueries.length > 0);
            const items = cbtUnwrapJsonArray(rawOut);

            if (items.length > 0 || rawOut === "[]") {
              if (!isLite && !useJudgeTier) aiLastGoodMainModel = model;
              delete aiModelKeyCooldown[pk];
              return {
                items,
                rawOut,
                usedModel: model,
                finishReason: finReason,
                groundingSources: groundingSources.slice(0, 6),
                webSearchQueries,
                searchGrounded,
                searchFallbackOffline: Boolean(useGoogleSearch && !searchGrounded)
              };
            }

            attemptLogs.push(`${model} K${kIdx + 1}: Empty (${finReason || "NO_JSON"})`);
            aiModelKeyCooldown[pk] = Date.now() + 12000;
            continue;
          }

          const errData = await res.json().catch(() => ({}));
          const rawMsg = (errData.error && errData.error.message) || "";

          if (res.status === 400 && /api[\s_-]?key/i.test(rawMsg)) {
            aiModelKeyDailyDead[pk] = true;
            attemptLogs.push(`${model} K${kIdx + 1}: Invalid Key`);
            continue;
          }

          if (res.status === 403) {
            aiModelKeyDailyDead[pk] = true;
            const label = /free tier|billing|paid|restricted|permission/i.test(rawMsg)
              ? "Paid/Restricted"
              : "403 Denied";
            attemptLogs.push(`${model} K${kIdx + 1}: ${label}`);
            continue;
          }

          if (res.status === 429) {
            saw429 = true;
            const isDaily = /perday|daily|requestsperday|limit:\s*0/i.test(rawMsg);
            if (isDaily) {
              aiModelKeyDailyDead[pk] = true;
              attemptLogs.push(`${model} K${kIdx + 1}: 429 Daily`);
            } else {
              sawMinute429 = true;
              const mWait = rawMsg.match(/retry in\s+([\d.]+)s/i);
              const parsedWait = mWait ? Math.ceil(parseFloat(mWait[1])) : 16;
              const coolSec = Math.min(35, Math.max(8, parsedWait));
              aiModelKeyCooldown[pk] = Date.now() + coolSec * 1000;
              attemptLogs.push(`${model} K${kIdx + 1}: 429 Min`);
              if (parsedWait > 0 && (suggestedWaitSec === 0 || parsedWait < suggestedWaitSec)) {
                suggestedWaitSec = parsedWait;
              }
            }
            continue;
          }

          const errDetail = res.status === 400 && rawMsg ? ` (${rawMsg.slice(0, 70)})` : "";
          attemptLogs.push(`${model} K${kIdx + 1}: HTTP ${res.status}${errDetail}`);
          if (res.status === 404) {
            aiModelKeyCooldown[pk] = Date.now() + 60000;
            break;
          }
          if (res.status === 503 || res.status === 500 || res.status === 400) {
            if (res.status === 503) saw503 = true;
            aiModelKeyCooldown[pk] = Date.now() + 15000;
            if (res.status === 400) break;
            continue;
          }
        } catch (err) {
          if (err && err.name === "AbortError") {
            sawTimeout = true;
            modelTimeouts++;
            attemptLogs.push(`${model} K${kIdx + 1}: Timeout`);
            aiModelKeyCooldown[pk] = Date.now() + 18000;
            // Fast failover: max 1 retry on another key of same model, then switch immediately to next fast model!
            if (modelTimeouts < 2 && pos + 1 < keyOrder.length) continue;
          } else {
            attemptLogs.push(`${model} K${kIdx + 1}: ${(err && err.message) || "NetErr"}`);
            if (pos + 1 < keyOrder.length) continue;
          }
          break;
        }
      }
    }
    return null;
  };

  let result = null;

  // Optional Free Web Search (only when explicitly requested AND a key supports legacy free search)
  if (useGoogleSearch && searchFree.length) {
    result = await tryModelsPass(searchFree, "Free Web Search", false, true);
    if (result) return result;
  }

  // Optional Lite-First (only when caller explicitly sets preferLite: true)
  if (isShortLineTask && modelPref !== "strict" && tier2.length) {
    result = await tryModelsPass(tier2, "Fast Lite", false, false);
    if (result) return result;
  }

  // PRIMARY PASS: Always gemini-4-hydrogen #1 across all healthy keys, then 3.8-flash -> 3.6-flash
  result = await tryModelsPass(
    mainOrdered,
    useJudgeTier ? "Judge AI" : "Hydrogen AI",
    false,
    false
  );
  if (result) return result;

  // COOL-DOWN RETRY on Tier-1 (only if minute-429 / 503 / cooldown skipped keys)
  if (sawMinute429 || saw503 || skippedByCooldown > 0) {
    const waitSec = sawMinute429 ? Math.min(14, Math.max(4, (suggestedWaitSec || 6) + 1)) : 3;
    await waitWithCountdown(waitSec, sawMinute429 ? "⏳ RPM cool-down" : "⏳ Quick retry", mainOrdered[0]);
    result = await tryModelsPass(mainOrdered, useJudgeTier ? "Judge Retry" : "Hydrogen Retry", true, false);
    if (result) return result;
  }

  // LAST-RESORT BACKUP LITE (keeps app 100% working even if all 3 keys exhausted daily Hydrogen/Flash quota)
  if ((modelPref !== "strict" || useGoogleSearch) && tier2.length) {
    result = await tryModelsPass(tier2, "Backup Lite", true, false);
    if (result) return result;
  }

  const diag = attemptLogs.length ? ` [${attemptLogs.slice(-3).join(" | ")}]` : "";
  const errObj = new Error(
    sawTimeout
      ? `Request timed out${diag}`
      : sawMaxTokens
      ? `Output truncated at MAX_TOKENS${diag}`
      : saw429
      ? `Free API limit reached${diag}. 15–20s me retry karo ya Pro App Plan B use karo.`
      : `AI did not respond${diag}`
  );
  errObj.isRetryableSplit = Boolean(sawTimeout || sawMaxTokens);
  throw errObj;
}

/* =========================================================
   6. ADAPTIVE BATCHING + TRUE 3-KEY PARALLEL WORKER POOL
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
  paceMs = 1200
}) {
  const queue = batches.map((b, i) => ({ items: b, batchIdx: i, depth: 0 }));
  const workerCount = Math.max(1, Math.min(concurrency, queue.length, 4));
  let firstFatalErr = null;
  let completedJobs = 0;
  const failedItems = [];

  const worker = async (wIdx) => {
    let workerDoneCount = 0;
    while (queue.length > 0 && !shouldAbort()) {
      const job = queue.shift();
      if (!job) break;
      try {
        // Zero wait on each worker's FIRST job (all 3 keys fire simultaneously at t=0!)
        if (workerDoneCount > 0 && paceMs > 0) {
          await new Promise((r) => setTimeout(r, paceMs));
        }
        await processBatch(job.items, job.batchIdx, wIdx);
        workerDoneCount++;
        completedJobs++;
      } catch (err) {
        const errMsg = String((err && err.message) || "");
        const isRateLimit = /429|limit|quota/i.test(errMsg);
        if (!isRateLimit && bisectBatchFn && job.items.length > 2 && job.depth < 2) {
          const mid = Math.ceil(job.items.length / 2);
          queue.unshift(
            { items: job.items.slice(mid), batchIdx: job.batchIdx, depth: job.depth + 1 },
            { items: job.items.slice(0, mid), batchIdx: job.batchIdx, depth: job.depth + 1 }
          );
          continue;
        }
        failedItems.push(...job.items);
        if (!firstFatalErr) firstFatalErr = err;
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, (_, i) => worker(i)));
  while (queue.length > 0) {
    const rem = queue.shift();
    if (rem && Array.isArray(rem.items)) failedItems.push(...rem.items);
  }
  if (firstFatalErr && completedJobs === 0) throw firstFatalErr;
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
    return `You are a senior Indian competitive exam teacher (SSC CGL, CHSL, RRB NTPC, Group D, BPSC).
${langRule}

TASK: Write crisp, 100% verified 2–3 bullet Exam Notes in "explanation" ("• " separated by \\n, 35–48 words total: direct answer proof + 1–2 high-yield related static exam facts) for EVERY ONE of the ${totalQs} MCQs below${partNote}.
RULES:
1. Do NOT change the SavedAns — explain clearly WHY the SavedAns is right.
2. NEVER use LaTeX ($...$, \\text{}, \\frac, \\times). Always use clean plain Unicode symbols (×, ², °, θ, √, H₂O, →).
3. Keep exact "c" and "q" index numbers from [c:X,q:Y]. Do NOT skip any question.

Return ONLY a valid JSON array:
[{"c":0,"q":0,"verdict":"ok","explanation":"• Direct answer proof\\n• High-yield related exam fact 1\\n• High-yield related exam fact 2"}]

QUESTIONS:`;
  }

  const includeOkRule =
    mode === "audit_and_exp"
      ? `3. ALSO FOR CORRECT QUESTIONS: If a question's SavedAns is ALREADY CORRECT, STILL include it with "verdict":"ok" and crisp 2–3 bullet Exam Notes in "explanation" ("• " separated by \\n, 35–48 words total).`
      : `3. SKIP CORRECT QUESTIONS: Do NOT include questions where SavedAns is already 100% correct. If ALL questions are correct, return [].`;

  return `You are the Chief Answer-Key Auditor for Indian competitive exams (SSC CGL, CHSL, RRB NTPC, Group D, Static GK, Science).
${langRule}

TASK: Carefully think through and deeply audit ALL ${totalQs} MCQs below${partNote} using verified NCERT, Standard GK, and official Indian exam answer-key standards.

STRICT ZERO-MISTAKE RULES:
1. Read EVERY word carefully — especially negative words like "नहीं है / NOT / गलत / असत्य / EXCEPT / सिवाय", exact years, units, and qualifiers. Zero false alarms!
2. For EVERY problematic question, classify accurately:
   - "ai_correct": SavedAns is DEFINITELY factually WRONG, and another option (A/B/C/D) is 100% undeniably right. Put exact reason why old answer is wrong in "issueNote", set "correct" to the right option, and write crisp 2–3 bullet Exam Notes in "explanation".
   - "bad_question": Question text itself is incomplete, printing-error/garbled, or factually wrong/nonsensical. Clearly explain in "issueNote" WHY the question is wrong and how to fix it.
   - "bad_options": NONE of the 4 options has the real answer, OR 2+ options are equally right/duplicate. Clearly explain in "issueNote" WHY options are wrong and what the real answer should be.
   - "outdated": Time-sensitive current-affairs question without a specific year whose answer has changed. Explain in "issueNote".
${includeOkRule}
4. DOUBLE-CHECK EVERY FLAGGED QUESTION TWICE internally before writing JSON so there are ZERO false alarms.
5. NEVER use LaTeX ($...$, \\text{}, \\frac, \\times). Use clean plain Unicode symbols only (×, ², °, θ, √, H₂O, →).
6. Keep exact "c" and "q" numbers from [c:X,q:Y].

Return ONLY a valid JSON array:
[{"c":0,"q":4,"verdict":"ai_correct"|"bad_question"|"bad_options"|"outdated"${mode === "audit_and_exp" ? '|"ok"' : ""},"correct":"A"|"B"|"C"|"D"|"", "issueNote":"exact reason WHY question/options/old answer is wrong (empty if ok)","explanation":"• Direct verified answer proof\\n• High-yield related exam fact 1\\n• High-yield related exam fact 2"}]

QUESTIONS:`;
}

function cbtBuildUnlimitedProPrompts(lang, mode, chapterBlocks, maxCharsPerChunk = 8200) {
  const flatEntries = [];
  chapterBlocks.forEach((blk, cIdx) => {
    blk.questions.forEach((q, qIdx) => {
      const textBlock = cbtFormatQuestionBlockForProPrompt(cIdx, qIdx, q, true);
      flatEntries.push({
        cIdx,
        qIdx,
        chapterTitle: blk.title,
        textBlock
      });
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

  return {
    totalQs,
    totalChars: fullText.length,
    fullText,
    parts: partList
  };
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
- "old_correct": SavedAns is ACTUALLY CORRECT (1st pass was a false alarm). Give crisp 2–3 bullet Exam Notes proving SavedAns.
- "ai_correct": SavedAns is DEFINITELY WRONG and one option in A/B/C/D is 100% right. Explain WHY SavedAns is wrong in "issueNote", set "correct", and give crisp 2–3 bullet Exam Notes in "explanation".
- "bad_question": Question itself is incomplete/garbled/factually broken. Explain exact flaw in "issueNote".
- "bad_options": None of the 4 options is right OR 2+ options are equally right. Explain exact flaw & real answer in "issueNote".
- "outdated": Outdated current affairs without year. Explain in "issueNote".

NEVER use LaTeX ($...$, \\frac, \\text{}). Use clean plain Unicode only.

Return ONLY a valid JSON array for ALL ${flaggedItems.length} items:
[{"idx":0,"verdict":"old_correct"|"ai_correct"|"bad_question"|"bad_options"|"outdated","correct":"A"|"B"|"C"|"D"|"", "issueNote":"exact reason why wrong (empty if old_correct)","explanation":"• Direct verified answer proof\\n• High-yield related exam fact 1\\n• High-yield related exam fact 2"}]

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
    responseSchema: CBT_AI_SCHEMAS.mcqArray,
    thinkingLevel: tLevel,
    thinkingBudget: tBudget,
    temperature: 0.4,
    maxOutputTokens: 65536,
    timeoutMs: (opts && opts.timeoutMs) || 55000,
    keyStartOffset,
    stream: opts && opts.stream === false ? false : true,
    onStreamProgress: (opts && opts.onStreamProgress) || null,
    onModelSwitch
  });

  const questions = (res.items || [])
    .map((item) => {
      const text = String(item.text || item.question || item.q || "").trim();
      const o = item.options || item.opts || {};
      const A = String(o.A || item.A || "").trim();
      const B = String(o.B || item.B || "").trim();
      const C = String(o.C || item.C || "").trim();
      const D = String(o.D || item.D || "").trim();
      const correct = String(item.correct || item.answer || item.ans || "")
        .trim()
        .toUpperCase()
        .replace(/[^A-D]/g, "")
        .slice(0, 1);
      const explanation = String(item.explanation || item.trick || item.exp || "").trim();
      const topic = String(item.topic || "").trim();
      const examTag = String(item.examTag || "").trim();

      if (!text || !A || !B || !C || !D || !["A", "B", "C", "D"].includes(correct)) return null;
      return {
        id: uid("q"),
        text,
        options: { A, B, C, D },
        correct,
        ...(topic ? { topic } : {}),
        ...(examTag ? { examTag } : {}),
        ...(explanation ? { explanation } : {}),
        _checked: true
      };
    })
    .filter(Boolean);

  return { questions, usedModel: res.usedModel };
}

async function callGeminiTextJsonBatch(apiKeys, systemPrompt, userPrompt, modelPref, onModelSwitch, keyStartOffset = -1, opts = {}) {
  const res = await cbtCallGeminiUnified({
    apiKeys,
    mediaParts: [],
    systemPrompt,
    userPrompt,
    modelPref: modelPref || "smart",
    useJudgeTier: Boolean(opts.useJudgeTier),
    preferLite: Boolean(opts.preferLite),
    useGoogleSearch: Boolean(opts.useGoogleSearch),
    responseSchema: opts.responseSchema || null,
    thinkingLevel: opts.thinkingLevel || "",
    thinkingBudget: typeof opts.thinkingBudget === "number" ? opts.thinkingBudget : 4096,
    temperature: typeof opts.temperature === "number" ? opts.temperature : 0.1,
    maxOutputTokens: opts.maxOutputTokens || 65536,
    timeoutMs: opts.timeoutMs || 55000,
    keyStartOffset,
    stream: opts.stream === false ? false : true,
    onStreamProgress: opts.onStreamProgress || null,
    onModelSwitch
  });
  return {
    items: res.items,
    usedModel: res.usedModel,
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
