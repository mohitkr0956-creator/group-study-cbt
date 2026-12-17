/* =========================================================
   UNIFIED AI ENGINE v2.2 (js/ai-engine.js)
   - Live Verified Stack:
     Tier-1/Judge: gemini-4-hydrogen -> gemini-3.8-flash -> gemini-3.6-flash
     Lite/Short-Line: gemini-3.5-flash-lite -> gemini-3.1-flash-lite
     Optional Paid Mode: Unlocks gemini-4-neon, gemini-4-carbon & Paid Search
     Legacy Free Search: gemini-2.5-flash-lite (only if supported by key)
   - Native thinkingLevel + includeThoughts:false + 65,536 Output Cap
   - Fixed HTTP 400 Bad Request (removed empty enum "", clean schema/search retry)
   - Zero Key-Killer Bug on Free-Tier Google Search 429/400/403
   - Multi-Key Parallel Discovery + Per-(Model, Key) Health Maps
   - Safe PDF Upload Cap (Max 1 PDF <= 25 MB raw)
   - Anti-Guess Randomizer with Explanation Option-Letter Guard
========================================================= */

const CBT_AI_PRO_SESSION_KEY = "cbt_pro_audit_session_v2";
const CBT_AI_PAID_MODE_KEY = "cbt_ai_paid_mode_v1";

// Live model discovery cache & per-(model::keyIdx) health maps
let aiLiveModelsCache = { key: "", tier1: [], judge: [], tier2: [], searchFree: [] };
let aiLiveModelsByKey = {};      // key -> Set(modelNames)
let aiKeyModelSupport = {};      // model -> Set(keyIdx)
let aiLastGoodMainModel = "";
let aiModelCooldown = {};        // backward-compat map
let aiModelKeyCooldown = {};     // `${model}::${keyIdx}` -> timestamp ms
let aiModelKeyDailyDead = {};    // `${model}::${keyIdx}` -> true (skip rest of session)
let aiThinkLevelModels = {};     // dynamic override map
let aiNoThinkCfgModels = {};     // model -> true if thinkingConfig rejected completely
let aiNoIncludeThoughts = {};    // model -> true if includeThoughts rejected
let aiNoSchemaModels = {};       // model -> true if responseSchema rejected
let aiNoSearchModels = {};       // `${model}::${keyIdx}` -> true if google_search rejected

function cbtIsPaidAiMode() {
  try {
    return localStorage.getItem(CBT_AI_PAID_MODE_KEY) === "1";
  } catch (_) {
    return false;
  }
}

function cbtSetPaidAiMode(enabled) {
  try {
    localStorage.setItem(CBT_AI_PAID_MODE_KEY, enabled ? "1" : "0");
  } catch (_) {}
  aiLiveModelsCache = { key: "", tier1: [], judge: [], tier2: [], searchFree: [] };
  aiLiveModelsByKey = {};
  aiKeyModelSupport = {};
  aiLastGoodMainModel = "";
  aiModelKeyCooldown = {};
  aiModelKeyDailyDead = {};
  aiNoSearchModels = {};
}

/* =========================================================
   1. STRICT JSON SCHEMAS (OPENAPI / GEMINI STRUCTURED OUTPUT)
   - Note: Avoid empty string "" inside enum to prevent HTTP 400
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

  // Short-Line / Trick Writer Only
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
   2. LIVE MULTI-KEY MODEL DISCOVERY
========================================================= */
function cbtIsPaidOnlyGeminiModel(name) {
  return /(4-neon|4-carbon|3\.1-pro|3-pro|pro-preview)/i.test(String(name || ""));
}

async function cbtFetchModelsForSingleKey(apiKey) {
  if (!apiKey) return [];
  if (aiLiveModelsByKey[apiKey]) return Array.from(aiLiveModelsByKey[apiKey]);

  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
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
      if (/^gemini-(1\.|2\.0|2\.5-pro)/i.test(name)) return false;
      if (/^gemini-2\.5-flash(?!-lite)/i.test(name)) return false;
      return name.includes("hydrogen") || name.includes("neon") || name.includes("carbon") || name.includes("flash");
    })
    .map((m) => (m.name || "").replace(/^models\//, ""));

  const unique = Array.from(new Set(usable));
  aiLiveModelsByKey[apiKey] = new Set(unique);
  return unique;
}

async function getLiveGeminiModels(apiKeyOrKeys, opts = {}) {
  const keys = Array.isArray(apiKeyOrKeys)
    ? apiKeyOrKeys.map((k) => String(k || "").trim()).filter(Boolean)
    : apiKeyOrKeys
    ? [String(apiKeyOrKeys).trim()]
    : [];

  const isPaid = typeof opts.allowPaid === "boolean" ? opts.allowPaid : cbtIsPaidAiMode();
  const cacheSig = `${isPaid ? "paid" : "free"}::${keys.join("|")}`;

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

  const fallback = isPaid
    ? {
        key: cacheSig,
        tier1: ["gemini-4-hydrogen", "gemini-4-neon", "gemini-3.8-flash", "gemini-3.6-flash"],
        judge: ["gemini-4-neon", "gemini-4-hydrogen", "gemini-4-carbon", "gemini-3.8-flash", "gemini-3.6-flash"],
        tier2: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
        searchFree: []
      }
    : {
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

    const allowedForTier = unique.filter((n) => (isPaid ? true : !cbtIsPaidOnlyGeminiModel(n)));

    const tier1 = allowedForTier
      .filter((n) => !n.includes("lite") && !n.includes("carbon"))
      .sort((a, b) => {
        const rank = (x) => {
          let s = 0;
          if (x === "gemini-4-hydrogen") s += 260;
          else if (x.includes("4-hydrogen")) s += 250;
          else if (x === "gemini-4-neon") s += 240;
          else if (x.includes("4-neon")) s += 230;
          else if (x === "gemini-3.8-flash") s += 220;
          else if (x.includes("3.8-flash")) s += 210;
          else if (x === "gemini-3.6-flash") s += 200;
          else if (x.includes("3.6-flash")) s += 190;
          else if (x.includes("3-flash")) s += 170;
          else s += 120;
          if (x.includes("preview") || x.includes("exp")) s -= 12;
          return s;
        };
        return rank(b) - rank(a);
      })
      .slice(0, 5);

    const judge = allowedForTier
      .filter((n) => !n.includes("lite"))
      .sort((a, b) => {
        const rank = (x) => {
          let s = 0;
          if (x === "gemini-4-neon") s += 270;
          else if (x === "gemini-4-hydrogen") s += 255;
          else if (x === "gemini-4-carbon") s += 240;
          else if (x === "gemini-3.8-flash") s += 220;
          else if (x === "gemini-3.6-flash") s += 200;
          else if (x.includes("3-flash")) s += 170;
          else s += 110;
          if (x.includes("preview") || x.includes("exp")) s -= 12;
          return s;
        };
        return rank(b) - rank(a);
      })
      .slice(0, 5);

    const tier2 = allowedForTier
      .filter((n) => n.includes("lite") && !n.includes("2.5-flash-lite"))
      .sort((a, b) => {
        const rank = (x) =>
          (x === "gemini-3.5-flash-lite" ? 160 : x.includes("3.5") ? 150 : x.includes("3.1") ? 130 : 100) -
          (x.includes("preview") ? 8 : 0);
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
    return aiLiveModelsCache;
  } catch (_) {
    return fallback;
  }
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

  if (typeof recoverPartialJsonObjects === "function") {
    const rec = recoverPartialJsonObjects(cleaned);
    if (Array.isArray(rec) && rec.length) return rec;
  }
  return [];
}

/* =========================================================
   4. SAFE PDF (MAX 1 PDF <= 25 MB) + HIGH-CLARITY IMAGE PREPARER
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

async function prepareMediaPartsForAi(files) {
  const list = Array.isArray(files) ? files : [];
  const pdfFiles = list.filter((f) => f && (f.type === "application/pdf" || /\.pdf$/i.test(f.name || "")));

  if (pdfFiles.length > 1) {
    throw new Error("Select only 1 PDF at a time (multiple PDFs exceed upload memory limits on mobile).");
  }

  const totalRawBytes = list.reduce((sum, f) => sum + ((f && f.size) || 0), 0);
  if (pdfFiles.length === 1 && totalRawBytes > 28 * 1024 * 1024) {
    throw new Error("Total selected files exceed 28 MB. Please select a smaller PDF or fewer pages.");
  }

  return Promise.all(
    list.map((f) => {
      const isPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name || "");
      if (isPdf) return readPdfAsBase64ForAi(f);
      return compressImageForAi(f, 1350, 0.82);
    })
  );
}

/* =========================================================
   5. CORE UNIFIED GEMINI CALLER (400-SAFE + ZERO KEY-KILL)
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
  timeoutMs = 85000,
  keyStartOffset = 0,
  onModelSwitch = null
}) {
  const isPaid = cbtIsPaidAiMode();
  const { tier1, judge, tier2, searchFree } = await getLiveGeminiModels(apiKeys, { allowPaid: isPaid });

  const isShortLineTask = Boolean(
    preferLite ||
    (responseSchema && responseSchema === CBT_AI_SCHEMAS.shortLineOnly && !useGoogleSearch && !useJudgeTier)
  );
  const resolvedLevel = cbtResolveThinkingLevel(
    thinkingLevel || (isShortLineTask ? "MEDIUM" : ""),
    thinkingBudget
  );

  const primaryPool = (useJudgeTier || useGoogleSearch) ? judge : tier1;

  const mainOrdered = [];
  if (!useJudgeTier && !isShortLineTask && aiLastGoodMainModel && primaryPool.includes(aiLastGoodMainModel)) {
    mainOrdered.push(aiLastGoodMainModel);
  }
  primaryPool.forEach((m) => {
    if (!mainOrdered.includes(m)) mainOrdered.push(m);
  });

  const keyOrder = apiKeys.map((_, i) => (i + keyStartOffset) % apiKeys.length);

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
        onModelSwitch(nextModel || "gemini", `${reasonLabel} • Retrying in ${left}s`);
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

    if (!isGemini4 && typeof temperature === "number") {
      genCfg.temperature = temperature;
    }

    if (useSchema && responseSchema && !aiNoSchemaModels[model]) {
      genCfg.responseMimeType = "application/json";
      genCfg.responseSchema = responseSchema;
    } else if (!useSearch) {
      genCfg.responseMimeType = "application/json";
    }

    if (useThinkCap && !aiNoThinkCfgModels[model]) {
      if (isGemini4 || isGemini3 || aiThinkLevelModels[model]) {
        let lvl = resolvedLevel;
        if (lvl === "XHIGH" && !/^gemini-4-(hydrogen|neon)/i.test(model)) {
          lvl = "HIGH";
        }
        if (lvl) {
          genCfg.thinkingConfig = { thinkingLevel: lvl };
          if (includeThoughtsOpt && !aiNoIncludeThoughts[model]) {
            genCfg.thinkingConfig.includeThoughts = false;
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
    const tId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload)
      });
      clearTimeout(tId);
      return res;
    } catch (err) {
      clearTimeout(tId);
      throw err;
    }
  };

  const tryModelsPass = async (modelList, passTag, skipCooldownCheck = false, allowSearchInPass = false) => {
    for (let mIdx = 0; mIdx < modelList.length; mIdx++) {
      const model = modelList[mIdx];
      const isLite = model.includes("lite");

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
          const keyNote = apiKeys.length > 1 ? ` Key ${kIdx + 1}` : "";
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
            // Final ultra-safe fallback on 400: plain JSON without thinkingConfig or schema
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
            const json = await res.json();
            const cand = json.candidates && json.candidates[0];
            const finReason = (cand && cand.finishReason) || "";
            if (finReason === "MAX_TOKENS") sawMaxTokens = true;

            const rawChunks = (cand && cand.groundingMetadata && cand.groundingMetadata.groundingChunks) || [];
            const seenUris = new Set();
            const groundingSources = [];
            rawChunks.forEach((ch) => {
              const uri = ch && ch.web && ch.web.uri ? String(ch.web.uri).trim() : "";
              if (!uri || seenUris.has(uri)) return;
              seenUris.add(uri);
              groundingSources.push({
                title: String((ch.web && ch.web.title) || "Google Source").trim(),
                uri
              });
            });
            const webSearchQueries = (cand && cand.groundingMetadata && cand.groundingMetadata.webSearchQueries) || [];
            const searchGrounded = Boolean(groundingSources.length > 0 || webSearchQueries.length > 0);

            const parts = (cand && cand.content && cand.content.parts) || [];
            const nonThoughtText = parts.filter((p) => !p.thought).map((p) => p.text || "").join("\n").trim();
            const rawOut = nonThoughtText || parts.map((p) => p.text || "").join("\n").trim();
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

            attemptLogs.push(`${model}: Empty (${finReason || "NO_JSON"})`);
            aiModelKeyCooldown[pk] = Date.now() + 18000;
            break;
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
              attemptLogs.push(`${model} K${kIdx + 1}: 429 Daily/Zero`);
            } else {
              sawMinute429 = true;
              aiModelKeyCooldown[pk] = Date.now() + 22000;
              attemptLogs.push(`${model} K${kIdx + 1}: 429 Min`);
              const mWait = rawMsg.match(/retry in\s+([\d.]+)s/i);
              if (mWait) {
                const secVal = Math.ceil(parseFloat(mWait[1]));
                if (secVal > 0 && (suggestedWaitSec === 0 || secVal < suggestedWaitSec)) {
                  suggestedWaitSec = secVal;
                }
              }
            }
            continue;
          }

          const errDetail = res.status === 400 && rawMsg ? ` (${rawMsg.slice(0, 70)})` : "";
          attemptLogs.push(`${model}: HTTP ${res.status}${errDetail}`);
          if (res.status === 503 || res.status === 500 || res.status === 404 || res.status === 400) {
            if (res.status === 503) saw503 = true;
            aiModelKeyCooldown[pk] = Date.now() + 25000;
            if (aiLastGoodMainModel === model) aiLastGoodMainModel = "";
            break;
          }
        } catch (err) {
          if (err && err.name === "AbortError") {
            sawTimeout = true;
            attemptLogs.push(`${model}: Timeout`);
            aiModelKeyCooldown[pk] = Date.now() + 30000;
          } else {
            attemptLogs.push(`${model}: ${(err && err.message) || "NetErr"}`);
          }
          break;
        }
      }
    }
    return null;
  };

  let result = null;

  if (isShortLineTask && modelPref !== "strict" && tier2.length) {
    result = await tryModelsPass(tier2, "Fast Lite", false, false);
    if (result) return result;
  }

  if (useGoogleSearch && !isPaid && searchFree.length) {
    result = await tryModelsPass(searchFree, "Free Web Search", false, true);
    if (result) return result;
  }

  const allowPrimarySearch = Boolean(useGoogleSearch && isPaid);
  result = await tryModelsPass(
    mainOrdered,
    useJudgeTier ? (allowPrimarySearch ? "Judge AI" : "Judge AI (Offline)") : "Tier-1 AI",
    false,
    allowPrimarySearch
  );
  if (result) return result;

  if (sawMinute429 || saw503 || skippedByCooldown > 0) {
    const waitSec = sawMinute429 ? Math.min(18, Math.max(5, (suggestedWaitSec || 7) + 1)) : 4;
    await waitWithCountdown(waitSec, sawMinute429 ? "⏳ Free limit cool-down" : "⏳ Cool-down retry", mainOrdered[0]);
    result = await tryModelsPass(mainOrdered, useJudgeTier ? "Judge Retry" : "Tier-1 Retry", true, allowPrimarySearch);
    if (result) return result;
  }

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
      ? `Free API rate limit reached${diag}. Retry in 20s or use Pro App Audit.`
      : `AI did not respond${diag}`
  );
  errObj.isRetryableSplit = Boolean(sawTimeout || sawMaxTokens);
  throw errObj;
}

/* =========================================================
   6. ADAPTIVE BATCHING + PARALLEL WORKER POOL + AUTO-BISECT
========================================================= */
function cbtBuildAdaptiveBatches(items, getCharLenFn, maxChars = 11000, maxItems = 25) {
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
  paceMs = 1500
}) {
  const queue = batches.map((b, i) => ({ items: b, batchIdx: i, depth: 0 }));
  const workerCount = Math.max(1, Math.min(concurrency, queue.length, 3));
  let firstFatalErr = null;
  let completedJobs = 0;
  const failedItems = [];

  const worker = async (wIdx) => {
    while (queue.length > 0 && !shouldAbort()) {
      const job = queue.shift();
      if (!job) break;
      try {
        if (completedJobs > 0 && paceMs > 0) {
          await new Promise((r) => setTimeout(r, paceMs));
        }
        await processBatch(job.items, job.batchIdx, wIdx);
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

// Identity is scoped to a chapter and its current question content.
function cbtReviewToken(q) {
  let hash = 2166136261;
  for (const ch of JSON.stringify([q.id,q.text,...["A","B","C","D"].map(k=>q.options?.[k]),q.correct]))
    hash = Math.imul(hash ^ ch.codePointAt(0),16777619);
  return (hash >>> 0).toString(36);
}
function cbtConfidence(v) { return Number.isInteger(v) && v >= 0 && v <= 100; }
function cbtJudgeRows(expected, rows, manual = false) {
  const accepted = [], pending = [];
  const grouped = new Map();
  for (const row of rows || []) {
    if (!Number.isInteger(row?.idx) || !expected[row.idx]) continue;
    grouped.set(row.idx,grouped.has(row.idx) ? null : row);
  }
  expected.forEach((sup,i) => {
    const row = grouped.get(i), answer = cbtAnswer(row?.correct);
    const verdict = row?.verdict;
    if (!row || ((manual || row.qId != null) && row.qId !== sup.qId) ||
        !cbtConfidence(row.confidence) || row.confidence < 90 ||
        !["old_correct","ai_correct","bad_question","bad_options","outdated"].includes(verdict) ||
        (verdict === "ai_correct" && (!answer || answer === sup.oldCorrect)) ||
        (verdict === "old_correct" && row.correct && answer !== sup.oldCorrect) ||
        !cbtScalar(row.explanation)) pending.push(sup);
    else accepted.push({...row,correct:answer});
  });
  return {accepted,pending};
}
function cbtAuditComplete(st) {
  return !!st.totalTargetQs && st.scannedQsCount === st.totalTargetQs &&
    !st.pendingPass1Work?.length && !st.pendingPass2Suspects?.length && !st.missingBanks?.length;
}
function cbtReviewRows(st, ids, rows, merge) {
  const expected = new Map(), replies = new Map(), missing = [];
  ids.forEach((pid,c) => {
    const bank = st.loadedBanks[pid];
    if (!bank?.length || bank.some(q=>!q.id) || new Set(bank.map(q=>q.id)).size !== bank.length) {
      missing.push(pid);
      return;
    }
    bank.forEach((q,qIdx) => {
      const key = JSON.stringify([pid,q.id,cbtReviewToken(q)]);
      expected.set(c + "/" + qIdx,{key,q,pyqId:pid,qIdx,idx:expected.size});
    });
  });
  for (const row of rows) {
    if (!Number.isInteger(row?.c) || !Number.isInteger(row.q)) continue;
    const key = row.c + "/" + row.q;
    replies.set(key,replies.has(key) ? null : row);
  }
  const done = new Set(merge ? st.reviewedKeys : []), accepted = [], pending = [];
  let reviewed = 0;
  for (const [pos,w] of expected) {
    if (done.has(w.key)) { reviewed++; continue; }
    const r = replies.get(pos);
    const ans = cbtAnswer(r?.correct);
    const exp = cbtScalar(r?.explanation ?? r?.exp);
    const fault = ["bad_question","bad_options","outdated"].includes(r?.verdict);
    const ok = ["ok","old_correct"].includes(r?.verdict);
    if (!r || r.qId !== w.q.id || r.ref !== cbtReviewToken(w.q) ||
        !cbtConfidence(r.confidence) || r.confidence < 90 ||
        (st.auditMode !== "audit_only" && !exp) ||
        (st.auditMode === "exp_only" && !ok) ||
        (ok && r.correct && ans !== w.q.correct) ||
        (!ok && !fault && !(r.verdict === "ai_correct" && ans && ans !== w.q.correct))) {
      pending.push(w);
      continue;
    }
    done.add(w.key);
    reviewed++;
    accepted.push({...r,correct:ans,explanation:exp});
  }
  const partial = missing.length || pending.length || accepted.length !== rows.length;
  if (partial && accepted.length && !confirm("Partial reply. Review " + accepted.length +
      " matched rows? Unmatched and incomplete items will stay pending.")) return null;
  Object.assign(st,{reviewedKeys:[...done], missingBanks:missing, pendingPass1Work:pending,
    totalTargetQs:expected.size, scannedQsCount:reviewed, scannedChaptersCount:ids.length-missing.length});
  st.scannedDone = cbtAuditComplete(st);
  return accepted;
}
function cbtStrictReply(raw,onPartial) {
  try {
    const parsed = JSON.parse(raw);
    const rows = Array.isArray(parsed) ? parsed : parsed?.items ?? parsed?.questions;
    if (!Array.isArray(rows)) return null;
    if (parsed.finishReason && parsed.finishReason !== "STOP") {
      onPartial?.(rows);
      if (!confirm("Incomplete output. Review the recovered rows before using them?")) return null;
    }
    return rows;
  } catch (_) {
    const rows = recoverPartialJsonObjects(raw);
    onPartial?.(rows);
    return rows.length && confirm("Malformed JSON. Review only the recovered complete objects?") ? rows : null;
  }
}
function cbtSavedOutput(res) {
  const questions = [], quarantine = [], ids = new Set();
  for (const row of res?.items || []) {
    try {
      const q = cbtQuestion(row);
      if (ids.has(q.id) || !q.explanation || (res.finishReason && res.finishReason !== "STOP")) throw Error();
      ids.add(q.id);
      questions.push({...q,_checked:false});
    } catch (_) { quarantine.push(row); }
  }
  if (quarantine.length) {
    const saved = cbtHoldRows(quarantine);
    showToast(quarantine.length + " incomplete or invalid rows. " + (saved ? "Check Account → Incomplete imports." : "Local backup incomplete. Keep original output."), "warn");
    if (questions.length && !confirm("Review just the complete subset?")) quarantine.push(...questions.splice(0));
  }
  return { questions,quarantine,usedModel:res?.usedModel };
}

function cbtFormatQuestionBlockForProPrompt(cIdx, qIdx, q, includeSaved = true) {
  const o = q.options || {};
  const qText = cbtSanitizePromptField(q.text).replace(/\n/g, " \\n ");
  const optA = cbtSanitizePromptField(o.A).replace(/\n/g, " ");
  const optB = cbtSanitizePromptField(o.B).replace(/\n/g, " ");
  const optC = cbtSanitizePromptField(o.C).replace(/\n/g, " ");
  const optD = cbtSanitizePromptField(o.D).replace(/\n/g, " ");
  return `[c:${cIdx},q:${qIdx},qId:${q.id},ref:${cbtReviewToken(q)}] Q: ${qText}\n  A) ${optA}\n  B) ${optB}\n  C) ${optC}\n  D) ${optD}${includeSaved ? `\n  SavedAns: ${q.correct}` : ""}`;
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

TASK: Write crisp, 100% verified 2–3 bullet Exam Notes in "explanation" ("• " separated by \n, 35–48 words total: direct answer proof + 1–2 high-yield related static exam facts) for EVERY ONE of the ${totalQs} MCQs below${partNote}.
RULES:
1. Do NOT change the SavedAns — explain clearly WHY the SavedAns is right.
2. NEVER use LaTeX ($...$, \\text{}, \\frac, \\times). Always use clean plain Unicode symbols (×, ², °, θ, √, H₂O, →).
3. Keep exact "c" and "q" index numbers from [c:X,q:Y]. Do NOT skip any question.

Return ONLY a valid JSON array:
Copy qId and ref exactly. Include an integer confidence from 0 to 100 for each row.
[{"qId":"...","ref":"...","confidence":0,"c":0,"q":0,"verdict":"ok","explanation":"• Direct answer proof\n• High-yield related exam fact 1\n• High-yield related exam fact 2"}]

QUESTIONS:`;
  }

  const includeOkRule =
    mode === "audit_and_exp"
      ? `3. ALSO FOR CORRECT QUESTIONS: If a question's SavedAns is ALREADY CORRECT, STILL include it with "verdict":"ok" and crisp 2–3 bullet Exam Notes in "explanation" ("• " separated by \n, 35–48 words total).`
      : `3. Include every row, even correct ones with verdict "ok".`;

  return `You are the Chief Answer-Key Auditor for Indian competitive exams (SSC CGL, CHSL, RRB NTPC, Group D, Static GK, Science).
${langRule}

TASK: Carefully think through and deeply audit ALL ${totalQs} MCQs below${partNote} using verified NCERT, Standard GK, and official Indian exam answer-key standards.

STRICT ZERO-MISTAKE RULES:
1. Read EVERY word carefully — especially negative words like "नहीं है / NOT / गलत / असत्य / EXCEPT / सिवाय", exact years, units, and qualifiers. Zero false alarms!
2. For EVERY problematic question, classify accurately:
   - "ai_correct": SavedAns is DEFINITELY factually WRONG, and another option (A/B/C/D) is 100% undeniably right. Put exact reason why old answer is wrong in "issueNote", set "correct" to the right option, and write crisp 1–2 line real solution in "explanation".
   - "bad_question": Question text itself is incomplete, printing-error/garbled, or factually wrong/nonsensical. Clearly explain in "issueNote" WHY the question is wrong and how to fix it.
   - "bad_options": NONE of the 4 options has the real answer, OR 2+ options are equally right/duplicate. Clearly explain in "issueNote" WHY options are wrong and what the real answer should be.
   - "outdated": Time-sensitive current-affairs question without a specific year whose answer has changed. Explain in "issueNote".
${includeOkRule}
4. DOUBLE-CHECK EVERY FLAGGED QUESTION TWICE internally before writing JSON so there are ZERO false alarms.
5. NEVER use LaTeX ($...$, \\text{}, \\frac, \\times). Use clean plain Unicode symbols only (×, ², °, θ, √, H₂O, →).
6. Keep exact "c" and "q" numbers from [c:X,q:Y].

Return ONLY a valid JSON array:
Copy qId and ref exactly. Include an integer confidence from 0 to 100 for each row.
[{"qId":"...","ref":"...","confidence":0,"c":0,"q":4,"verdict":"ai_correct"|"bad_question"|"bad_options"|"outdated"|"ok","correct":"A"|"B"|"C"|"D"|"", "issueNote":"exact reason WHY question/options/old answer is wrong (empty if ok)","explanation":"• Direct verified answer proof\n• High-yield related exam fact 1\n• High-yield related exam fact 2"}]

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
      return `[idx:${idx},qId:${m.qId}] Q: ${qText}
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
- "old_correct": SavedAns is ACTUALLY CORRECT (1st pass was a false alarm). Give 1–2 line explanation proving SavedAns.
- "ai_correct": SavedAns is DEFINITELY WRONG and one option in A/B/C/D is 100% right. Explain WHY SavedAns is wrong in "issueNote", set "correct", and give 1–2 line real solution in "explanation".
- "bad_question": Question itself is incomplete/garbled/factually broken. Explain exact flaw in "issueNote".
- "bad_options": None of the 4 options is right OR 2+ options are equally right. Explain exact flaw & real answer in "issueNote".
- "outdated": Outdated current affairs without year. Explain in "issueNote".

NEVER use LaTeX ($...$, \\frac, \\text{}). Use clean plain Unicode only.

Return ONLY a valid JSON array for ALL ${flaggedItems.length} items:
Copy qId exactly and include integer confidence from 0 to 100.
[{"idx":0,"qId":"...","confidence":0,"verdict":"old_correct"|"ai_correct"|"bad_question"|"bad_options"|"outdated","correct":"A"|"B"|"C"|"D"|"", "issueNote":"exact reason why wrong (empty if old_correct)","explanation":"• Direct verified answer proof\n• High-yield related exam fact 1\n• High-yield related exam fact 2"}]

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
    if (!currentUser) return;
    localStorage.setItem(cbtOwnerKey(CBT_AI_PRO_SESSION_KEY), JSON.stringify({ ...payload, uid: currentUser.id, savedAt: Date.now() }));
  } catch (_) {}
}

function cbtLoadProAuditSession() {
  try {
    const raw = localStorage.getItem(cbtOwnerKey(CBT_AI_PRO_SESSION_KEY));
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || !currentUser || obj.uid !== currentUser.id || Date.now() - (obj.savedAt || 0) > 6 * 60 * 60 * 1000) return null;
    return obj;
  } catch (_) {
    return null;
  }
}

/* =========================================================
   8. BACKWARD-COMPATIBLE WRAPPERS FOR premium.js & pyq.js
========================================================= */
async function callGeminiVisionBatch(apiKeys, mediaParts, systemPrompt, userPrompt, modelPref, onModelSwitch) {
  const res = await cbtCallGeminiUnified({
    apiKeys,
    mediaParts,
    systemPrompt,
    userPrompt,
    modelPref: modelPref || "smart",
    useJudgeTier: false,
    responseSchema: CBT_AI_SCHEMAS.mcqArray,
    thinkingLevel: "HIGH",
    thinkingBudget: 4096,
    temperature: 0.45,
    maxOutputTokens: 65536,
    timeoutMs: 120000,
    onModelSwitch
  });

  return cbtSavedOutput(res);
}

async function callGeminiTextJsonBatch(apiKeys, systemPrompt, userPrompt, modelPref, onModelSwitch, keyStartOffset = 0, opts = {}) {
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
    timeoutMs: opts.timeoutMs || 85000,
    keyStartOffset,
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

// DEV-B10 • offline maths and read-only inspection. These pure functions are
// also used inside the dedicated worker. Imported text is always data.
function cbtEduGenerate(topic, count, random=Math.random) {
  const labels={sum:"Addition",product:"Multiplication",percent:"Percentage",mean:"Average",linear:"Linear equations"};
  if (!Object.hasOwn(labels,topic) || !Number.isInteger(count) || count<1 || count>50)
    throw Error("Choose a topic and 1–50 questions.");
  const out=[], seen=new Set(), pick=n=>Math.floor(random()*n);
  // Unique operand pairs, even if the random source repeats.
  const start=pick(600);
  for(let i=0;i<count;i++){
    const n=(start+137*i)%600, a=2+n%20,b=2+Math.floor(n/20);
    let text,v,explanation,revisionLine;
    if(topic==="sum"){
      v=a*10+b;text=`${a*10} + ${b} = ?`;
      explanation=`${a*10} + ${b-b%10} + ${b%10} = ${v}.`;
      revisionLine="Add tens first, then units.";
    } else if(topic==="product"){
      text=`${a} × ${b} = ?`;v=a*b;
      explanation=`${a} × (${b-1} + 1) = ${a*(b-1)} + ${a} = ${v}.`;
      revisionLine="Distribute multiplication over addition.";
    } else if(topic==="percent"){
      text=`${5*a}% of ${20*b} = ?`;v=a*b;
      explanation=`(${5*a} × ${20*b}) ÷ 100 = ${v}.`;
      revisionLine="p% of N = p × N ÷ 100.";
    } else if(topic==="mean"){
      text=`Mean of ${a}, ${b} and ${2*a+2*b} = ?`;v=a+b;
      explanation=`(${a} + ${b} + ${2*a+2*b}) ÷ 3 = ${v}.`;
      revisionLine="Mean = sum ÷ number of values.";
    } else {
      text=`Solve for x: ${a}x + ${b} = ${a*b+b}`;v=b;
      explanation=`Subtract ${b} from both sides. ${a}x = ${a*b}, so x = ${v}.`;
      revisionLine="Undo addition, then divide by the coefficient.";
    }
    if(seen.has(text))throw Error("Duplicate template.");
    seen.add(text);
    const opts=[v,v+1,v-1,v+a];
    for(let j=3;j>0;j--){const k=pick(j+1);[opts[k],opts[j]]=[opts[j],opts[k]];}
    out.push({text,options:Object.fromEntries(opts.map((x,k)=>["ABCD"[k],String(x)])),
      correct:"ABCD"[opts.indexOf(v)],explanation,revisionLine,topic:labels[topic]});
  }
  return out;
}

// Exact rationals prevent rounding errors. Only complete, bounded expressions
// match. Units, approximations, mixed prose and ambiguous syntax stay manual.
function cbtEduNumber(value){
  const s=cbtScalar(value).replace(/[०-९]/g,k=>String(k.charCodeAt(0)-2406)).replace(/−/g,"-");
  const m=s.match(/^([+-]?\d{1,12})(?:\.(\d{1,9})|\/(\d{1,12}))?$/);
  if(!m)return null;
  const den=m[3]?BigInt(m[3]):10n**BigInt((m[2]||"").length);
  return den?[BigInt(m[1]+(m[2]||"")),den]:null;
}
function cbtEduMath(text){
  const s=text.replace(/[०-९]/g,k=>String(k.charCodeAt(0)-2406)).replace(/−/g,"-")
    .replace(/^(?:what is|calculate|evaluate|find|solve for x|हल करें)\s*:?\s+/i,"")
    .replace(/\s*=?\s*\?\s*$/,"").trim();
  if(s.length>140)return null;
  let m=s.match(/^([+-]?\d{1,12}(?:\.\d{1,9})?)\s*([+\-×*/÷x])\s*([+-]?\d{1,12}(?:\.\d{1,9})?)$/i);
  if(m){
    const [a,b]=cbtEduNumber(m[1]), [c,d]=cbtEduNumber(m[3]);
    switch(m[2]){
      case "+":return [a*d+c*b,b*d];
      case "-":return [a*d-c*b,b*d];
      case "/":case "÷":return c?[a*d,b*c]:null;
      default:return [a*c,b*d];
    }
  }
  m=s.match(/^(\d+)\s*%\s*of\s*(\d+)$/i);
  if(m)return [BigInt(m[1])*BigInt(m[2]),100n];
  m=s.match(/^(\d+)\s*का\s*(\d+)\s*%$/);
  if(m)return [BigInt(m[1])*BigInt(m[2]),100n];
  m=s.match(/^(?:mean|average) of (\d+),\s*(\d+)(?:,|\s+and)\s*(\d+)$/i);
  if(m)return [BigInt(m[1])+BigInt(m[2])+BigInt(m[3]),3n];
  m=s.match(/^(\d+)x\s*([+-])\s*(\d+)\s*=\s*(-?\d+)$/i);
  if(m && BigInt(m[1]))return [BigInt(m[4])+(m[2]==="+"?-1n:1n)*BigInt(m[3]),BigInt(m[1])];
  return null;
}
function cbtEduGroups(input) {
  if(input.generate)return [{rows:cbtEduGenerate(input.generate,input.count),title:"Maths"}];
  const groups=[];
  for(const src of input.sources){
    const push=(rows,title,examTag,multi,partial)=>groups.push({
      rows:Array.isArray(rows)&&rows.length?rows:[null], title:cbtScalar(title)||src.title||"",
      examTag:cbtScalar(examTag),multi,partial,problem:src.problem});
    if(src.rows || src.problem){push(src.rows);continue;}
    const raw=(src.raw||"").trim().replace(/^```(?:json|text)?\s*/i,"").replace(/\s*```$/,"").trim();
    if(!raw)throw Error("Paste questions first.");
    let parsed,partial=false;
    try{parsed=JSON.parse(raw);}
    catch(_){
      const first=raw.indexOf("["),last=raw.lastIndexOf("]");
      if(!/^[\[{]/.test(raw) && first>=0 && last>first)try{parsed=JSON.parse(raw.slice(first,last+1));partial=true;}catch(_){}
      if(!parsed && (/^[\[{]/.test(raw)||raw.includes('{"'))){
        parsed=recoverPartialJsonObjects(raw);partial=true;
      }
      if(!parsed){push(parseBulkText(raw,"",true).inspection);continue;}
    }
    partial ||= !!parsed?.finishReason && parsed.finishReason!=="STOP";
    const chapters=parsed?.chapters || (Array.isArray(parsed)&&parsed.some(c=>Array.isArray(c?.questions))?parsed:null);
    if(Array.isArray(chapters)&&chapters.length){
      chapters.forEach((c,i)=>push(c?.questions??(c?.text?[c]:null),c?.title||c?.chapter||c?.name||("Chapter "+(i+1)),c?.examTag||parsed.examTag,true,partial));
    }else push(Array.isArray(parsed)?parsed:parsed?.items??parsed?.questions??[parsed],parsed?.title||parsed?.chapter||parsed?.name,parsed?.examTag,false,partial);
  }
  return groups;
}
async function cbtEduInspect(input,progress=()=>{},yieldUI=async()=>{}){
  const groups=cbtEduGroups(input), total=groups.reduce((n,g)=>n+g.rows.length,0);
  const queue=input.queue && (groups.length>1||groups.some(g=>g.multi));
  const names=new Map(),ids=new Set(), rows=[];
  const same=(a,b)=>a[0]*b[1]===b[0]*a[1];
  if(!queue)for(const prev of input.existing||[]){
    ids.add(prev.id);names.set(cbtComparable(prev.text),"existing bank");
  }
  let blocked=0,manual=0,verified=0,partial=false;
  progress(0,total);
  for(const [g,group] of groups.entries()){
    if(queue || input.audit) ids.clear();
    partial ||= !!group.partial;
    for(const entry of group.rows){
      const i=rows.length+1,raw=entry&&typeof entry==="object"?entry:{};
      const bad=[],notes=[];
      const text=cbtScalar(raw.text??raw.q??raw.question);
      if(group.problem)bad.push(group.problem);
      if(!text)bad.push("Missing question");
      const key=cbtComparable(text);
      if(text && names.has(key))notes.push("Duplicate question · "+names.get(key));
      else if(text)names.set(key,"#"+i);
      const keys=[raw.correct,raw.answer,raw.ans].filter(k=>k!=null).map(cbtAnswer);
      if(!keys.length || !keys[0])bad.push("Missing or invalid answer");
      else if(new Set(keys).size!==1)bad.push("Conflicting answers");
      const opts=raw.options??raw.opts??raw;
      const values=Array.from("ABCD",(k,j)=>cbtScalar(Array.isArray(opts)?opts[j]:opts[k]));
      if(values.includes("") || (Array.isArray(opts)?opts.length!==4:
        (opts!==raw && Object.keys(opts).length!==4)||Object.hasOwn(opts,"E")))bad.push("Need exactly four options A–D");
      const nums=values.map(cbtEduNumber);
      if(new Set(values.map(cbtComparable)).size<4 || nums.some((v,j)=>v&&nums.slice(0,j).some(w=>w&&same(v,w))))bad.push("Duplicate options");
      const id=raw.id==null?uid("edu")+"_"+i:cbtScalar(raw.id);
      if(ids.has(id))bad.push("Duplicate question ID");
      ids.add(id);
      if(!cbtScalar(raw.revisionLine??raw.shortLine??raw.revision))notes.push("Missing revision line");
      if(!cbtScalar(raw.explanation??raw.trick??raw.exp??raw.solution??raw.sol??raw.description??raw.desc??raw.definition??raw.detail??raw.details??raw.note))notes.push("Missing explanation");
      let q=null,checked=false;
      if(!bad.length){
        try{q=cbtQuestion({...raw,id,options:Object.fromEntries(values.map((v,j)=>["ABCD"[j],v]))});}
        catch(_){bad.push("Invalid question ID or format");}
      }
      if(q){
        if(input.topic)q.topic=input.topic;
        const expected=cbtEduMath(text);
        if(expected && nums.every(Boolean)){
          if(same(expected,nums["ABCD".indexOf(q.correct)])){checked=true;verified++;}
          else bad.push("Maths answer mismatch · recheck the key and options");
        }else notes.push("Answer needs manual verification");
      }
      if(bad.length)blocked++;else if(notes.length)manual++;
      rows.push({g,text,q,notes,bad,checked,rejected:bad.length?entry:null});
      if(i%100===0 || i===total){progress(i,total);if(i!==total)await yieldUI();}
    }
    delete group.rows;
  }
  return {rows,groups,partial,blocked,verified,manual,queue};
}
function cbtEduWorkerSource(){
  return ["const CBT_BULK_OPT_MAP="+JSON.stringify(CBT_BULK_OPT_MAP)+";",
    uid,cbtMapBulkOptKey,cbtFindOrderedOptionMarkers,cbtScalar,cbtAnswer,cbtComparable,cbtQuestion,
    "const parseBulkText="+window.parseBulkText.toString()+";",recoverPartialJsonObjects,
    cbtEduGenerate,cbtEduNumber,cbtEduMath,cbtEduGroups,cbtEduInspect,
    `self.onmessage=async e=>{
      try{const result=await cbtEduInspect(e.data,(done,total)=>self.postMessage({done,total}));
        // Limit each UI-side structured clone, including for very large banks.
        const rows=result.rows;
        for(let i=0;i<rows.length;i+=200)self.postMessage({batch:rows.slice(i,i+200)});
        result.rows=[];
        self.postMessage({result});}
      catch(err){self.postMessage({error:err.message});}
    };`].join("\n");
}


// One short-lived, owner- and view-bound review. The worker cannot save.
let cbtEduJob=null;
const cbtEduEl=id=>document.getElementById(id);
function cbtEduPanel(target,generate=false){
  const id="edu-"+target;
  return `<div class="edu-panel">
    ${generate?`<details><summary>Maths practice · offline</summary>
      <div class="edu-controls"><label>Topic<select id="${id}-topic">
      <option value="sum">Addition</option><option value="product">Multiplication</option>
      <option value="percent">Percentage</option><option value="mean">Average</option>
      <option value="linear">Linear equations</option></select></label>
      <label>Questions<input type="number" min="1" max="50" value="10" id="${id}-count"></label></div>
      <button type="button" class="btn btn-primary btn-full" onclick="cbtEduStart('${target}','generate')">Generate for review</button></details>`:""}
    ${target==="group"?'<button type="button" class="btn btn-purple btn-full" onclick="previewBulkQuestions()">Check pasted questions</button>':""}
    ${["audit","studio","group"].includes(target)?`<button type="button" class="btn btn-outline btn-full" onclick="cbtEduStart('${target}','check')">${target==="audit"?"Check selected chapters":target==="studio"?"Check current bank":"Check my current set"} · offline audit</button>`:""}
    <div id="${id}-review"></div>
  </div>`;
}
function cbtEduCurrent(j){
  return !!j && j===cbtEduJob && cbtViewValid(j.token) && cbtEduEl(j.id+"-review")===j.host &&
    (!j.subject || j.subject===builderSubjectId) && (!j.studio || j.studio===pyqStudio) &&
    (!j.audit || j.audit===pyqAuditState);
}
function cbtEduCancel(message="",target=null){
  const j=cbtEduJob;
  if(!j || (target && j.target!==target) || (message && j.saving))return;
  cbtEduJob=null;
  j.worker?.terminate();
  j.interrupt?.();
  j.host.textContent=message;
}
async function cbtEduRun(j,input,progress){
  if(typeof Worker!=="undefined"){
    let url;
    try{
      url=URL.createObjectURL(new Blob([cbtEduWorkerSource()],{type:"text/javascript"}));
      j.worker=new Worker(url);
    }catch(_){j.worker=null;}
    finally{if(url)URL.revokeObjectURL(url);}
  }
  if(j.worker){
    try{
      return await new Promise((resolve,reject)=>{
        const received=[];
        j.interrupt=()=>reject(Error("Cancelled"));
        j.worker.onerror=e=>{e.preventDefault();reject(Error("Local worker unavailable. Try a smaller file in Chrome."));};
        j.worker.onmessage=({data})=>{
          if(!cbtEduCurrent(j)){j.interrupt();return;}
          if(data.error)reject(Error(data.error));
          else if(data.batch)received.push(...data.batch);
          else if(data.result)resolve({...data.result,rows:received});
          else progress(data.done,data.total);
        };
        j.worker.postMessage(input);
      });
    }finally{j.worker.terminate();j.worker=j.interrupt=null;}
  }
  // No worker support. Avoid an unbounded synchronous JSON parse.
  if(input.sources.reduce((n,s)=>n+(s.raw?.length||0),0)>262144)
    throw Error("Large imports require a browser with Web Workers. Split the file or use Chrome.");
  return cbtEduInspect(input,progress,()=>new Promise((resolve,reject)=>
    setTimeout(()=>cbtEduCurrent(j)?resolve():reject(Error("Cancelled")),0)));
}
async function cbtEduStart(target,mode,files=[]){
  if(cbtEduJob?.saving || !cbtValid(cbtSession()))return;
  const id="edu-"+target,host=cbtEduEl(id+"-review");
  if(!host)return;
  cbtEduCancel();
  const j=cbtEduJob={target,id,host,mode,token:cbtViewToken(),readOnly:mode==="check",page:0,
    subject:["group","pro"].includes(target)?builderSubjectId:null,
    studio:target==="studio"?pyqStudio:null,audit:target==="audit"?pyqAuditState:null};
  host.innerHTML=`<p role="status" id="${id}-progress">Preparing local check…</p>
     <progress id="${id}-bar" aria-label="Questions checked"></progress>
     <button type="button" class="btn btn-outline" onclick="cbtEduCancel('Cancelled. No changes saved.')">Cancel</button>`;
  host.scrollIntoView?.({block:"nearest"});
  const note=cbtEduEl(id+"-progress"),bar=cbtEduEl(id+"-bar");
  const progress=(n,t,label="questions")=>{
    if(!cbtEduCurrent(j))return;
    bar.max=t;bar.value=n;note.textContent=n+" / "+t+" "+label;
  };
  const input={sources:[]};
  try{
    if(j.studio){syncPyqStudioFormFields();j.section=j.studio.activeSection;}
    const existing=j.studio?.questions || (j.subject?getSet(j.subject,currentUser.id).questions:[]);
    if(j.readOnly){
      input.audit=true;
      if(j.audit){
        const picked=j.audit.chapters.filter(m=>j.audit.selectedIds[m.id]);
        j.selection=picked.map(m=>m.id).join("|");
        if(!picked.length)throw Error("Select a chapter first.");
        for(const meta of picked){
          if(!cbtEduCurrent(j))return;
          progress(input.sources.length,picked.length,"chapters loaded");
          const title=meta.title||meta.name||"Chapter";
          try{
            const rows=j.audit.loadedBanks?.[meta.id] || await fetchPyqQuestions(meta.id,false);
            if(!cbtEduCurrent(j))return;
            if(!rows?.length)throw Error();
            input.sources.push({title,rows});
          }catch(_){input.sources.push({title,problem:"Bank unavailable · retry this chapter"});}
        }
      }else{
        if(!existing.length)throw Error("No questions to inspect.");
        input.sources.push({rows:existing});
      }
    }else{
      j.bank=existing;j.size=existing.length;
      input.existing=existing.map(({id,text})=>({id,text}));
      input.queue=!!j.studio && j.studio.type!=="full" && !j.studio.isEdit;
      if(mode==="generate"){
        input.generate=cbtEduEl(id+"-topic").value;input.count=Number(cbtEduEl(id+"-count").value);
      }else if(mode==="files"){
        for(const file of files){
          if(!cbtEduCurrent(j))return;
          progress(input.sources.length,files.length,"files read");
          const raw=await readFileAsTextPromise(file);
          input.sources.push({raw,title:cleanFileNameToTitle(file.name)});
        }
      }else{
        j.field=cbtEduEl(mode);j.source=j.field.value;
        input.sources.push({raw:j.source});
        const tag={pro:"ai-q-topic",group:"bulk-topic-in"}[target];
        if(tag)input.topic=cbtEduEl(tag).value.trim();
      }
    }
    if(!cbtEduCurrent(j))return;
    const result=await cbtEduRun(j,input,progress);
    if(!cbtEduCurrent(j))return;
    if(j.audit && j.audit.chapters.filter(m=>j.audit.selectedIds[m.id]).map(m=>m.id).join("|")!==j.selection)
      throw Error("Selection changed. Check the selected chapters again.");
    j.result=result;
    if(!j.readOnly && (result.blocked||result.partial)){
      const rejects=result.rows.filter(r=>r.bad.length||result.groups[r.g].partial).map(r=>r.bad.length?r.rejected:r.q);
      j.held=rejects.length<=500 && cbtHoldRows(rejects);
    }
    cbtEduPage(0);
  }catch(e){
    if(cbtEduCurrent(j))host.textContent=e.message||"Check failed. Keep the source and retry.";
  }finally{
    if(cbtEduJob===j && (!j.result||!cbtEduCurrent(j)))cbtEduJob=null;
  }
}
function cbtEduPage(delta){
  const j=cbtEduJob;
  if(!cbtEduCurrent(j)||!j.result||j.saving)return;
  const {rows,groups,partial,blocked,verified,manual,queue}=j.result;
  const pages=Math.ceil(rows.length/10);
  j.page=Math.max(0,Math.min(pages-1,j.page+delta));
  const start=j.page*10, can=rows.length-blocked;
  const action={group:"Save to my draft",personal:"Save private quiz",studio:queue?"Add to queue":"Add to Studio",pro:"Add to preview"}[j.target];
  j.host.innerHTML=`<p role="status"><b>${partial||groups.some(g=>g.problem)?"Incomplete input · ":""}${rows.length} rows inspected</b>
     · ${verified} maths keys verified · ${manual} need review · ${blocked} blocked</p>
    ${partial?"<p>Only recovered rows are shown. Check the original for missing items.</p>":""}
    ${(blocked||partial)&&!j.readOnly?`<p>${j.held?"Blocked or partial rows held in Incomplete imports.":"Keep your source. Some rows could not be held locally."}</p>`:""}
    <div class="edu-rows">${rows.slice(start,start+10).map((r,k)=>{
      const q=r.q, title=groups[r.g].title;
      return `<article><b>#${start+k+1} ${esc(title)} · ${esc(r.text||"Missing question")}</b>
       <p>${esc([...r.bad,...r.notes].join(" · ")||(r.checked?"Maths answer verified":"Check manually"))}</p>
       ${q?`<div>${Object.entries(q.options).map(([key,v])=>key+") "+esc(v)).join(" · ")}</div>
       <details ${j.target==="personal"&&j.mode!=="generate"?"":"open"}><summary>Answer &amp; notes</summary>
       <b>${q.correct}</b> · ${esc(q.explanation||"—")}<br>Revision · ${esc(q.revisionLine||"—")}</details>`:""}</article>`;
    }).join("")}</div>
    ${pages>1?`<div class="edu-controls"><button type="button" class="btn btn-outline" ${start?"":"disabled"} onclick="cbtEduPage(-1)">Previous</button>
    ${j.page+1} / ${pages}<button type="button" class="btn btn-outline" ${j.page+1===pages?"disabled":""} onclick="cbtEduPage(1)">Next</button></div>`:""}
    ${!j.readOnly&&can?`<label><input type="checkbox" id="${j.id}-accept"> I reviewed the questions and any warnings. Use only the ${can} eligible rows.</label>
    <button type="button" class="btn btn-success btn-full" onclick="cbtEduAccept()">${action} (${can})</button>`:""}
    <button type="button" class="btn btn-outline btn-full" onclick="cbtEduCancel()">Close review</button>`;
}
async function cbtEduAccept(){
  const j=cbtEduJob;
  if(!cbtEduCurrent(j)||j.saving||!j.result||j.readOnly)return;
  if(!cbtEduEl(j.id+"-accept")?.checked)return showToast("Review the questions and confirm first.","warn");
  const entries=j.result.rows.filter(r=>r.q&&!r.bad.length);
  if(!entries.length)return;
  const list=entries.map(r=>r.q), st=j.studio;
  const set=j.subject?getSet(j.subject,currentUser.id):null;
  const bank=st?.questions||set?.questions;
  if((st && j.section!==st.activeSection) || (j.field && j.field.value!==j.source) || (bank && (j.bank!==bank || j.size!==bank.length)))
    return showToast("Source or draft changed. Run the check again.","warn");
  if(set && (set.status!=="draft" || !db.subjects.some(s=>s.id===j.subject && s.status==="draft"&&!s.archived)))
    return showToast("This draft is closed.","warn");
  j.saving=true;
  try{
    if(j.target==="group"){
      const candidate={...set,questions:set.questions.concat(list)};
      await saveMySetToCloud(j.subject,candidate);
      if(!cbtValid(j.token))return;
      if(set.questions===j.bank && set.questions.length===j.size)set.questions=candidate.questions;
      else return showToast("Draft changed while saving. Reopen to verify.","warn");
      if(cbtEduCurrent(j)){closeModal();renderBuilderView();showToast("Questions saved to draft.","success");}
    }else if(j.target==="personal"){
      await saveGeneratedPersonalQuiz(list,j.mode==="generate"?"Offline maths":"Bulk Paste",()=>cbtEduCurrent(j));
      if(cbtEduCurrent(j))cbtEduEl("pq-ready-box").scrollIntoView?.({block:"nearest"});
    }else if(j.target==="pro"){
      aiGeneratedPool=list.map(q=>({...q,_checked:false}));
      renderAiPreviewList();
    }else if(st){
      syncPyqStudioFormFields();
      const parts=j.result.groups.map(({title,examTag})=>({title,examTag,questions:[]}));
      for(const r of entries)parts[r.g].questions.push(r.q);
      if(j.result.queue){
        for(const part of parts)if(part.questions.length)pyqBulkQueue.push(part);
      }else{
        if(!st.title&&parts.length===1)st.title=parts[0].title;
        if(parts.length===1&&parts[0].examTag&&(!st.examTag||st.examTag==="NTPC / SSC PYQ"))st.examTag=parts[0].examTag;
        if(st.type==="full"&&st.fullPattern!=="mixed")for(const q of list){
          q.section ||= st.activeSection||st.sections[0];
          if(!st.sections.includes(q.section))st.sections.push(q.section);
        }
        st.questions=st.questions.concat(list);
      }
      if(j.field)j.field.value="";
      if(j.mode==="ps-json-paste")st.jsonPasteDraft="";
      if(j.mode==="ps-bulk-paste")st.bulkPasteDraft="";
      renderPyqUploadStudio();savePyqStudioDraft(true);
    }
    if(cbtEduJob===j)cbtEduCancel();
  }catch(_){
    if(cbtEduCurrent(j))showToast("Could not save. Keep this review and retry.","warn");
  }finally{j.saving=false;}
}
