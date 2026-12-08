/* =========================================================
   UNIFIED AI ENGINE (js/ai-engine.js)
   - Active Gemini 4, 3.x & 2.5-Flash Stack + High Thinking Auto-Adapt
   - Per-(Model, Key) Cooldown & Daily-Quota Skip Tracker
   - Strict responseSchema Enforcement (Zero JSON Parse Crash)
   - Multi-Key Parallel Worker Pool + Adaptive Token Batching
   - Auto-Bisect Recovery on Timeout / MAX_TOKENS
   - Direct PDF + High-Clarity Image Upload Support
   - Unlimited-Size Pro App Prompt (.txt Download + Safe Chunk Copy)
   - 2-Stage Deep Verification (Pass 1 Scan -> Pass 2 Strict Re-Analysis)
========================================================= */

const CBT_AI_PRO_SESSION_KEY = "cbt_pro_audit_session_v2";

// Live model discovery cache & per-(model::keyIdx) health maps
let aiLiveModelsCache = { key: "", tier1: [], judge: [], tier2: [] };
let aiLastGoodMainModel = "";
let aiModelCooldown = {};        // backward-compat map
let aiModelKeyCooldown = {};     // `${model}::${keyIdx}` -> timestamp ms
let aiModelKeyDailyDead = {};    // `${model}::${keyIdx}` -> true (skip rest of session)
let aiThinkLevelModels = {};     // model -> true if thinkingLevel:"HIGH" preferred over thinkingBudget
let aiNoThinkCfgModels = {};     // model -> true if thinkingConfig rejected completely
let aiNoSchemaModels = {};       // model -> true if responseSchema rejected
let aiNoSearchModels = {};       // model -> true if google_search tool rejected

/* =========================================================
   1. STRICT JSON SCHEMAS (OPENAPI / GEMINI STRUCTURED OUTPUT)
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

  // Pass 1: Reason-First Blind Audit (analysis MUST come before status & correct)
  pass1Audit: {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        idx: { type: "INTEGER" },
        analysis: { type: "STRING" },
        status: { type: "STRING", enum: ["ok", "bad_question", "bad_options", "outdated", "verify_web"] },
        correct: { type: "STRING", enum: ["A", "B", "C", "D", ""] },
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
        correct: { type: "STRING", enum: ["A", "B", "C", "D", ""] },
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
   2. ACTIVE MODEL DISCOVERY (GEMINI 4 & 3.x STACK)
========================================================= */
async function getLiveGeminiModels(apiKey) {
  if (aiLiveModelsCache.key === apiKey && (aiLiveModelsCache.tier1.length || aiLiveModelsCache.tier2.length)) {
    return aiLiveModelsCache;
  }

  const fallback = {
    key: apiKey,
    tier1: ["gemini-4-hydrogen", "gemini-4-neon", "gemini-3.8-flash", "gemini-2.5-flash", "gemini-3.6-flash"],
    judge: ["gemini-4-neon", "gemini-4-hydrogen", "gemini-3.8-flash", "gemini-2.5-flash", "gemini-3.6-flash"],
    tier2: ["gemini-3.5-flash-lite", "gemini-2.5-flash-lite", "gemini-3.1-flash-lite"]
  };

  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
    if (!res.ok) return fallback;
    const data = await res.json();
    const rawModels = Array.isArray(data.models) ? data.models : [];

    const usable = rawModels
      .filter((m) => {
        const name = (m.name || "").replace(/^models\//, "");
        const methods = m.supportedGenerationMethods || [];
        if (!methods.includes("generateContent")) return false;
        if (!name.startsWith("gemini-")) return false;
        if (/(embedding|imagen|veo|tts|audio|live|robotics|computer-use|aqa|image|nano|transcribe|omni|decision|argon)/i.test(name)) {
          return false;
        }
        // Exclude retired 1.x / 2.0 models (keep active 2.5-flash, 3.x, 4-hydrogen, 4-neon)
        if (/^gemini-(1\.|2\.0)/i.test(name)) return false;
        return name.includes("hydrogen") || name.includes("neon") || name.includes("carbon") || name.includes("flash");
      })
      .map((m) => (m.name || "").replace(/^models\//, ""));

    if (!usable.length) return fallback;
    const unique = Array.from(new Set(usable));

    // Tier 1 (Pass-1 & Generation): 4-hydrogen -> 4-neon -> 3.8-flash -> 2.5-flash -> 3.6-flash
    const tier1 = unique
      .filter((n) => !n.includes("lite") && !n.includes("carbon"))
      .sort((a, b) => {
        const rank = (x) => {
          let s = 0;
          if (x === "gemini-4-hydrogen") s += 245;
          else if (x.includes("4-hydrogen")) s += 235;
          else if (x === "gemini-4-neon") s += 225;
          else if (x.includes("4-neon")) s += 215;
          else if (x === "gemini-3.8-flash") s += 200;
          else if (x === "gemini-2.5-flash") s += 192;
          else if (x.includes("3.8-flash")) s += 185;
          else if (x.includes("2.5-flash")) s += 178;
          else if (x === "gemini-3.6-flash") s += 170;
          else if (x.includes("3.6-flash")) s += 160;
          else s += 110;
          if (x.includes("preview") || x.includes("exp")) s -= 10;
          return s;
        };
        return rank(b) - rank(a);
      })
      .slice(0, 5);

    // Judge Tier (Pass-2 Deep Re-Analysis): 4-neon -> 4-hydrogen -> 3.8-flash -> 2.5-flash -> 3.6-flash
    const judge = unique
      .filter((n) => !n.includes("lite"))
      .sort((a, b) => {
        const rank = (x) => {
          let s = 0;
          if (x === "gemini-4-neon") s += 245;
          else if (x === "gemini-4-hydrogen") s += 230;
          else if (x === "gemini-3.8-flash") s += 205;
          else if (x === "gemini-2.5-flash") s += 195;
          else if (x === "gemini-3.6-flash") s += 180;
          else if (x === "gemini-4-carbon") s += 155;
          else s += 100;
          if (x.includes("preview") || x.includes("exp")) s -= 10;
          return s;
        };
        return rank(b) - rank(a);
      })
      .slice(0, 5);

    // Tier 2 (Backup Flash-Lite): 3.5-flash-lite -> 2.5-flash-lite -> 3.1-flash-lite
    const tier2 = unique
      .filter((n) => n.includes("lite"))
      .sort((a, b) => {
        const rank = (x) => (x.includes("3.5") ? 135 : x.includes("2.5") ? 128 : x.includes("3.1") ? 120 : 100) - (x.includes("preview") ? 8 : 0);
        return rank(b) - rank(a);
      })
      .slice(0, 3);

    aiLiveModelsCache = {
      key: apiKey,
      tier1: tier1.length ? tier1 : fallback.tier1,
      judge: judge.length ? judge : fallback.judge,
      tier2: tier2.length ? tier2 : fallback.tier2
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
      if (val.idx !== undefined || val.q !== undefined || val.correct !== undefined || val.verdict !== undefined || val.explanation !== undefined || val.text !== undefined) {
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
   4. DIRECT PDF + HIGH-CLARITY IMAGE MEDIA PREPARER
========================================================= */
function readPdfAsBase64ForAi(file) {
  return new Promise((resolve, reject) => {
    if (file.size > 20 * 1024 * 1024) {
      reject(new Error(`PDF "${file.name}" 20 MB se badi hai. Chhoti PDF (<=20 MB) select karo.`));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`PDF "${file.name}" read nahi ho payi.`));
    reader.onload = (ev) => {
      const dataUrl = String(ev.target.result || "");
      const b64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
      resolve({ mimeType: "application/pdf", data: b64 });
    };
    reader.readAsDataURL(file);
  });
}

async function prepareMediaPartsForAi(files) {
  return Promise.all(
    files.map((f) => {
      const isPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name || "");
      if (isPdf) return readPdfAsBase64ForAi(f);
      // Higher resolution (1350px, 0.82 quality) for crisp Hindi matra & small PYQ print OCR
      return compressImageForAi(f, 1350, 0.82);
    })
  );
}

/* =========================================================
   5. CORE UNIFIED GEMINI CALLER (TEXT + VISION + PDF + SCHEMA)
========================================================= */
async function cbtCallGeminiUnified({
  apiKeys,
  mediaParts = [],
  systemPrompt,
  userPrompt,
  modelPref = "smart",
  useJudgeTier = false,
  useGoogleSearch = false,
  responseSchema = null,
  thinkingBudget = 2048,
  temperature = 0.15,
  maxOutputTokens = 32768,
  timeoutMs = 75000,
  keyStartOffset = 0,
  onModelSwitch = null
}) {
  const { tier1, judge, tier2 } = await getLiveGeminiModels(apiKeys[0]);
  const primaryPool = (useJudgeTier || useGoogleSearch) ? judge : tier1;
  const now = Date.now();

  const mainOrdered = [];
  if (!useJudgeTier && aiLastGoodMainModel && primaryPool.includes(aiLastGoodMainModel)) {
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
    return true;
  };

  const waitWithCountdown = async (totalSec, reasonLabel, nextModel) => {
    const secs = Math.max(2, Math.round(totalSec));
    for (let left = secs; left > 0; left--) {
      if (typeof onModelSwitch === "function") {
        onModelSwitch(nextModel || "gemini", `${reasonLabel} • ${left}s me retry`);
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

  const sendRequest = async (model, apiKey, useThinkCap, useSchema, useSearch) => {
    const genCfg = {
      temperature,
      maxOutputTokens
    };
    if (useSchema || !useSearch) {
      genCfg.responseMimeType = "application/json";
    }
    if (useSchema && responseSchema && !aiNoSchemaModels[model]) {
      genCfg.responseSchema = responseSchema;
    }
    if (useThinkCap && thinkingBudget > 0 && !aiNoThinkCfgModels[model]) {
      if (aiThinkLevelModels[model]) {
        genCfg.thinkingConfig = { thinkingLevel: thinkingBudget >= 4096 ? "HIGH" : "MEDIUM" };
      } else {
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
    if (useSearch && !aiNoSearchModels[model]) {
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

  const tryModelsPass = async (modelList, passTag, skipCooldownCheck = false) => {
    for (let mIdx = 0; mIdx < modelList.length; mIdx++) {
      const model = modelList[mIdx];
      const isLite = model.includes("lite");

      for (let pos = 0; pos < keyOrder.length; pos++) {
        const kIdx = keyOrder[pos];
        const pk = `${model}::${kIdx}`;
        if (aiModelKeyDailyDead[pk]) continue;
        if (!skipCooldownCheck && !isPairHealthy(model, kIdx)) { skippedByCooldown++; continue; }

        const apiKey = apiKeys[kIdx];
        if (typeof onModelSwitch === "function") {
          const keyNote = apiKeys.length > 1 ? ` Key ${kIdx + 1}` : "";
          onModelSwitch(model, `${isLite ? "Backup Lite" : passTag}${keyNote}`);
        }

        try {
          const wantSearch = Boolean(useGoogleSearch && !aiNoSearchModels[model]);
          let res = await sendRequest(model, apiKey, true, true, wantSearch);

          // Auto-recover if model rejects thinkingConfig, schema+search combo, or google_search with 400
          if (!res.ok && res.status === 400) {
            const chkErr = await res.clone().json().catch(() => ({}));
            const chkMsg = (chkErr.error && chkErr.error.message) || "";
            if (/think|budget|level/i.test(chkMsg) && !aiNoThinkCfgModels[model]) {
              if (!aiThinkLevelModels[model]) {
                // First try switching to thinkingLevel:"HIGH" before turning off thinking!
                aiThinkLevelModels[model] = true;
                res = await sendRequest(model, apiKey, true, true, wantSearch);
              }
              if (!res.ok && res.status === 400) {
                const chkThinkErr = await res.clone().json().catch(() => ({}));
                const chkThinkMsg = (chkThinkErr.error && chkThinkErr.error.message) || "";
                if (/think|budget|level/i.test(chkThinkMsg)) {
                  aiNoThinkCfgModels[model] = true;
                  res = await sendRequest(model, apiKey, false, true, wantSearch);
                }
              }
            }
            if (!res.ok && res.status === 400 && wantSearch) {
              const chkErr2 = await res.clone().json().catch(() => ({}));
              const chkMsg2 = (chkErr2.error && chkErr2.error.message) || "";
              // Try keeping Google Search ON without responseSchema first
              if (/schema|mime|json|tool|controlled/i.test(chkMsg2)) {
                res = await sendRequest(model, apiKey, !aiNoThinkCfgModels[model], false, true);
              }
              // If Google Search itself is unsupported on this model/key, gracefully fall back to offline Judge
              if (!res.ok && (res.status === 400 || res.status === 403)) {
                aiNoSearchModels[model] = true;
                res = await sendRequest(model, apiKey, !aiNoThinkCfgModels[model], !aiNoSchemaModels[model], false);
              }
            } else if (!res.ok && res.status === 400 && /schema|property|enum/i.test(chkMsg) && !aiNoSchemaModels[model]) {
              aiNoSchemaModels[model] = true;
              res = await sendRequest(model, apiKey, !aiNoThinkCfgModels[model], false, wantSearch);
            }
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

            const parts = (cand && cand.content && cand.content.parts) || [];
            const nonThoughtText = parts.filter((p) => !p.thought).map((p) => p.text || "").join("\n").trim();
            const rawOut = nonThoughtText || parts.map((p) => p.text || "").join("\n").trim();
            const items = cbtUnwrapJsonArray(rawOut);

            if (items.length > 0 || rawOut === "[]") {
              if (!isLite && !useJudgeTier) aiLastGoodMainModel = model;
              delete aiModelKeyCooldown[pk];
              return { items, rawOut, usedModel: model, finishReason: finReason, groundingSources: groundingSources.slice(0, 6), webSearchQueries };
            }

            attemptLogs.push(`${model}: Empty (${finReason || "NO_JSON"})`);
            aiModelKeyCooldown[pk] = Date.now() + 18000;
            break;
          }

          const errData = await res.json().catch(() => ({}));
          const rawMsg = (errData.error && errData.error.message) || "";

          if (res.status === 403 || (res.status === 400 && /api[\s_-]?key/i.test(rawMsg))) {
            aiModelKeyDailyDead[pk] = true;
            attemptLogs.push(`${model} K${kIdx + 1}: Invalid Key`);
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
            continue; // Try next healthy key immediately!
          }

          attemptLogs.push(`${model}: HTTP ${res.status}`);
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

  // Pass 1: Healthy Tier-1 / Judge models
  let result = await tryModelsPass(mainOrdered, useJudgeTier ? "Judge AI" : "Tier-1 AI", false);
  if (result) return result;

  // Pass 2: Try cooled pairs after smart wait if minute-429, 503, OR if all pairs were locally cooled down
  if (sawMinute429 || saw503 || skippedByCooldown > 0) {
    const waitSec = sawMinute429 ? Math.min(16, Math.max(5, (suggestedWaitSec || 7) + 1)) : 4;
    await waitWithCountdown(waitSec, sawMinute429 ? "⏳ Free limit cool-down" : "⏳ Cool-down retry", mainOrdered[0]);
    result = await tryModelsPass(mainOrdered, useJudgeTier ? "Judge Retry" : "Tier-1 Retry", true);
    if (result) return result;
  }

  // Pass 3: Auto Backup Lite (skip if strict mode)
  if ((modelPref !== "strict" || useGoogleSearch) && tier2.length) {
    result = await tryModelsPass(tier2, "Backup Lite", true);
    if (result) return result;
  }

  const diag = attemptLogs.length ? ` [${attemptLogs.slice(-3).join(" | ")}]` : "";
  const errObj = new Error(
    sawTimeout
      ? `Timeout ho gaya${diag}`
      : sawMaxTokens
      ? `Output MAX_TOKENS kat gaya${diag}`
      : saw429
      ? `Free API limit full ho gayi${diag}. 20s baad retry karo ya Pro App Audit use karo.`
      : `AI respond nahi kar paya${diag}`
  );
  errObj.isRetryableSplit = Boolean(sawTimeout || sawMaxTokens);
  throw errObj;
}

/* =========================================================
   6. ADAPTIVE BATCHING + PARALLEL WORKER POOL + AUTO-BISECT
========================================================= */
function cbtBuildAdaptiveBatches(items, getCharLenFn, maxChars = 6500, maxItems = 16) {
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
        // Auto-bisect only on timeout/MAX_TOKENS/parse issues (NOT on 429 rate-limit, which would only spam more requests!)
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
  // Any unstarted items left if aborted
  while (queue.length > 0) {
    const rem = queue.shift();
    if (rem && Array.isArray(rem.items)) failedItems.push(...rem.items);
  }
  if (firstFatalErr && completedJobs === 0) throw firstFatalErr;
  return { completedJobs, partialError: firstFatalErr, failedItems };
}

/* =========================================================
   7. UNLIMITED-SIZE PRO APP PROMPT BUILDER & SAFE CHUNKER
   - Supports 3 Modes: 'audit_only' | 'audit_and_exp' | 'exp_only'
   - Zero character limit via .txt download OR Safe 45-50 Q Chunks
   - Clean text preservation (zero broken newlines/pipes)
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

TASK: Write a crisp, 100% factually accurate 1–2 line "explanation" (short solution + 1 high-yield exam trick/fact, 20–38 words) for EVERY ONE of the ${totalQs} MCQs below${partNote}.
RULES:
1. Do NOT change the SavedAns — explain clearly WHY the SavedAns is right.
2. NEVER use LaTeX ($...$, \\text{}, \\frac, \\times). Always use clean plain Unicode symbols (×, ², °, θ, √, H₂O, →).
3. Keep exact "c" and "q" index numbers from [c:X,q:Y]. Do NOT skip any question.

Return ONLY a valid JSON array:
[{"c":0,"q":0,"verdict":"ok","explanation":"crisp 1-2 line real solution + extra fact"}]

QUESTIONS:`;
  }

  const includeOkRule =
    mode === "audit_and_exp"
      ? `3. ALSO FOR CORRECT QUESTIONS: If a question's SavedAns is ALREADY CORRECT, STILL include it with "verdict":"ok" and a crisp 1–2 line "explanation" (short solution + extra exam fact).`
      : `3. SKIP CORRECT QUESTIONS: Do NOT include questions where SavedAns is already 100% correct. If ALL questions are correct, return [].`;

  return `You are the Chief Answer-Key Auditor for Indian competitive exams (SSC CGL, CHSL, RRB NTPC, Group D, Static GK, Science).
${langRule}

TASK: Carefully think through and deeply audit ALL ${totalQs} MCQs below${partNote} using verified NCERT, Lucent GK, and official Indian exam answer-key standards.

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
[{"c":0,"q":4,"verdict":"ai_correct"|"bad_question"|"bad_options"|"outdated"${mode === "audit_and_exp" ? '|"ok"' : ""},"correct":"A"|"B"|"C"|"D"|"", "issueNote":"exact reason WHY question/options/old answer is wrong (empty if ok)","explanation":"crisp 1-2 line real solution + 1 extra exam fact"}]

QUESTIONS:`;
}

function cbtBuildUnlimitedProPrompts(lang, mode, chapterBlocks, maxCharsPerChunk = 8200) {
  const flatEntries = [];
  chapterBlocks.forEach((blk, cIdx) => {
    blk.questions.forEach((q, qIdx) => {
      // In exp_only mode, optionally skip Qs that already have explanations? No—let caller filter or pass all.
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

  // Build Full Single Text (for .txt file download — ZERO limit!)
  const fullBody = flatEntries.map((e) => e.textBlock).join("\n\n");
  const fullText = `${cbtBuildProPromptHeader(lang, mode, totalQs, "")}\n\n${fullBody}`;

  // Build Safe Copy Chunks (so mobile clipboard / Gemini App box NEVER cuts text!)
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

TASK: Re-verify EACH question from scratch with deep thinking (NCERT / Lucent / Official SSC-RRB answer keys). Eliminate ANY false alarm!
Check carefully for "नहीं है / NOT / असत्य / गलत / EXCEPT / सिवाय".

Choose ONE exact "verdict" for every [idx:N]:
- "old_correct": SavedAns is ACTUALLY CORRECT (1st pass was a false alarm). Give 1–2 line explanation proving SavedAns.
- "ai_correct": SavedAns is DEFINITELY WRONG and one option in A/B/C/D is 100% right. Explain WHY SavedAns is wrong in "issueNote", set "correct", and give 1–2 line real solution in "explanation".
- "bad_question": Question itself is incomplete/garbled/factually broken. Explain exact flaw in "issueNote".
- "bad_options": None of the 4 options is right OR 2+ options are equally right. Explain exact flaw & real answer in "issueNote".
- "outdated": Outdated current affairs without year. Explain in "issueNote".

NEVER use LaTeX ($...$, \\frac, \\text{}). Use clean plain Unicode only.

Return ONLY a valid JSON array for ALL ${flaggedItems.length} items:
[{"idx":0,"verdict":"old_correct"|"ai_correct"|"bad_question"|"bad_options"|"outdated","correct":"A"|"B"|"C"|"D"|"", "issueNote":"exact reason why wrong (empty if old_correct)","explanation":"crisp 1-2 line real solution + extra fact"}]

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
async function callGeminiVisionBatch(apiKeys, mediaParts, systemPrompt, userPrompt, modelPref, onModelSwitch) {
  const res = await cbtCallGeminiUnified({
    apiKeys,
    mediaParts,
    systemPrompt,
    userPrompt,
    modelPref: modelPref || "smart",
    useJudgeTier: false,
    responseSchema: CBT_AI_SCHEMAS.mcqArray,
    thinkingBudget: 4096,
    temperature: 0.45,
    maxOutputTokens: 32768,
    timeoutMs: 120000,
    onModelSwitch
  });

  const questions = (res.items || [])
    .map((item) => {
      const text = String(item.text || item.question || item.q || "").trim();
      const opts = item.options || item.opts || {};
      const A = String(opts.A || item.A || "").trim();
      const B = String(opts.B || item.B || "").trim();
      const C = String(opts.C || item.C || "").trim();
      const D = String(opts.D || item.D || "").trim();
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

async function callGeminiTextJsonBatch(apiKeys, systemPrompt, userPrompt, modelPref, onModelSwitch, keyStartOffset = 0, opts = {}) {
  const res = await cbtCallGeminiUnified({
    apiKeys,
    mediaParts: [],
    systemPrompt,
    userPrompt,
    modelPref: modelPref || "smart",
    useJudgeTier: Boolean(opts.useJudgeTier),
    useGoogleSearch: Boolean(opts.useGoogleSearch),
    responseSchema: opts.responseSchema || null,
    thinkingBudget: typeof opts.thinkingBudget === "number" ? opts.thinkingBudget : 4096,
    temperature: typeof opts.temperature === "number" ? opts.temperature : 0.1,
    maxOutputTokens: opts.maxOutputTokens || 32768,
    timeoutMs: opts.timeoutMs || 70000,
    keyStartOffset,
    onModelSwitch
  });
  return {
    items: res.items,
    usedModel: res.usedModel,
    finishReason: res.finishReason,
    groundingSources: res.groundingSources || [],
    webSearchQueries: res.webSearchQueries || []
  };
}

/* =========================================================
   9. ANTI-GUESS RANDOMIZER (BALANCED A/B/C/D + QUESTION ORDER)
   - Stops AI's B/C answer bias & top-to-bottom page sequence
   - Protects "All/None of the above" & "Both A and B" options
   - Guarantees even A/B/C/D spread with zero 3-in-a-row streaks
========================================================= */
function cbtHasLetterRefOption(opts) {
  const vals = [opts.A, opts.B, opts.C, opts.D].map((v) => String(v || ""));
  return vals.some((v) =>
    /(?:\bboth\s*\(?[a-d]\)?|\beither\s*\(?[a-d]\)?|\bneither\s*\(?[a-d]\)?|\boption\s*[a-d]\b|\b[a-d]\s*(?:and|&|or)\s*[a-d]\b|[a-d]\s*(?:और|तथा|एवं|या)\s*[a-d]|उपर्युक्त\s*दोनों|उपरोक्त\s*दोनों)/i.test(v)
  );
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
  // Prevent 3 identical answer letters in a row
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

  // 1. Shuffle question order so Q1..Q25 don't follow top-to-bottom book sequence
  const list = shuffleOrder ? cbtFisherYates(questions) : questions.slice();
  if (!balanceOptions) return list;

  // 2. Balanced A/B/C/D option placement
  const targetKeys = cbtBuildBalancedKeys(list.length);
  const allKeys = ["A", "B", "C", "D"];

  return list.map((q, idx) => {
    if (!q || !q.options || !allKeys.includes(q.correct)) return q;
    const o = q.options;
    if (cbtHasLetterRefOption(o)) return q; // Keep "Both A and B" intact

    const tailFixedD = cbtIsFixedTailOption(o.D);
    if (tailFixedD && q.correct === "D") {
      // Keep D fixed as "All/None of the above", shuffle A/B/C among themselves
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
