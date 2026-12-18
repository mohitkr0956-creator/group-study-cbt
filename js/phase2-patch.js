
/* =========================================================
   PHASE 2 AI TURBO & HIGH-YIELD SHORT-LINE PATCH v4.3 (js/phase2-patch.js)
   Loaded right after js/core-patch.js
   - 100% Full Tier-1 Models Only (4-Hydrogen -> 3.8-Flash -> 3.6-Flash — Zero Lite!)
   - Exact Page-Slicing across 3 Free Keys (100% middle-page coverage!)
   - High-Yield SSC / NTPC / Group D / BPSC Exam Short Lines
   - 3-Key Parallel True Blind Pass-1 + Pass-2 Chief-Examiner Audit
   - 900 KB Firestore Pre-Save Guard + Upgraded Indian Bulk Parser
========================================================= */

/* =========================================================
   0. CORE HELPERS + HIGH-YIELD EXAM SHORT-LINE ENGINE
========================================================= */
function cbtP2IsWebGrounded(resObj) {
  if (!resObj) return false;
  return Boolean(
    resObj.searchGrounded ||
    resObj.webVerified ||
    (Array.isArray(resObj.groundingSources) && resObj.groundingSources.length > 0) ||
    (Array.isArray(resObj.webSearchQueries) && resObj.webSearchQueries.length > 0)
  );
}

function cbtP2GetPaceMs(apiKeys, isFastTask = false) {
  const kLen = Array.isArray(apiKeys) ? apiKeys.length : 1;
  if (kLen >= 3) return isFastTask ? 400 : 700;
  if (kLen === 2) return isFastTask ? 750 : 1200;
  return isFastTask ? 1200 : 2200;
}

function cbtP2NormalizeQSignature(str = "") {
  return String(str || "")
    .toLowerCase()
    .replace(/[^\w\u0900-\u097F]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 110);
}

window.cbtBuildExamNotesPromptRule = function () {
  return `EXAM NOTES / SHORT-LINE ("explanation") RULES (ULTRA HIGH-YIELD SSC / RRB NTPC / GROUP D / BPSC):
- Format as 2–3 tight newline-separated bullets starting with "• " (STRICTLY 32–45 words total — crisp, punchy, zero filler).
- Bullet 1 (Direct Proof): Confirm WHY the answer is right using the exact concept/date/rule/name (NEVER write "Option A/B/C/D" or repeat the question).
- Bullet 2 & 3 (Exam-Repeated Bonus Facts): Give 1–2 MOST-ASKED SSC/NTPC/Group D/BPSC PYQ facts directly linked to this exact topic — prioritize exact Year, Constitutional Article/Amendment, Founder/Author, SI Unit/Chemical Formula, River/Pass/State, Headquarter, or a commonly confused Exam-Trap contrast.
- For Maths / Reasoning numericals: Give ONLY the exact formula + crisp 2-step exam shortcut.
- ZERO LaTeX ($...$, \\frac, \\times). Use clean plain Unicode only (×, ², °, θ, √, H₂O, →). Include ONLY 100% verified textbook/NCERT static facts.`;
};

window.buildPyqShortLineOnlyPrompts = function (lang, items) {
  const langRule =
    lang === "English"
      ? "Write ALL explanations in crisp, exam-standard Indian competitive-exam English only."
      : lang === "Hindi"
      ? "Write ALL explanations in pure, clear, easy-to-remember Hindi (Devanagari script) only."
      : "Match the exact language of each question.";

  const sysPrompt = `You are a top Indian competitive exam faculty (SSC CGL, CHSL, RRB NTPC, Group D, BPSC) writing ultra-high-yield Exam Revision Short Lines.
${langRule}
${window.cbtBuildExamNotesPromptRule()}
RULES:
1. Do NOT alter SavedAns — prove WHY SavedAns is right in Bullet 1, then add 1–2 high-frequency exam-asked related static facts in Bullets 2–3.
2. Make every single word revision-worthy for Indian government exams (no generic filler sentences).
Return ONLY a valid JSON array (no markdown fences) with exact keys:
[{"idx":0,"explanation":"• Direct answer fact\\n• Exam-asked static fact 1 (Article/Year/Unit/Founder)\\n• Exam-asked static fact 2 / Exam-trap contrast"}]`;

  const payloadText = items
    .map(({ idx, q }) => {
      const o = q.options || {};
      return `idx:${idx} | Q: ${String(q.text || "").replace(/\n/g, " \\n ")} | A) ${o.A || ""} | B) ${o.B || ""} | C) ${o.C || ""} | D) ${o.D || ""} | SavedAns: ${q.correct} (${o[q.correct] || ""})`;
    })
    .join("\n");

  const usrPrompt = `Write crisp, high-yield 2–3 bullet SSC/NTPC Exam Short Lines ("• " separated by \\n, 32–45 words total) in "explanation" for each question below:\n${payloadText}`;
  return { sysPrompt, usrPrompt };
};

/* =========================================================
   1. FIRESTORE 900 KB PRE-SAVE GUARD (savePyqToCloud)
========================================================= */
function cbtEstimateFirestoreBytes(obj) {
  const jsonStr = JSON.stringify(obj || {});
  let utf8Bytes = 0;
  if (typeof TextEncoder !== "undefined") {
    utf8Bytes = new TextEncoder().encode(jsonStr).length;
  } else {
    utf8Bytes = unescape(encodeURIComponent(jsonStr)).length;
  }
  return Math.ceil(utf8Bytes * 1.1);
}

window.savePyqToCloud = async function (metaObj, questionsArr) {
  const cleanQuestions = (Array.isArray(questionsArr) ? questionsArr : []).map(sanitizePyqQuestionForSave);
  const bankDoc = {
    id: metaObj.id,
    updatedAt: Date.now(),
    questions: cleanQuestions
  };

  const estBytes = cbtEstimateFirestoreBytes(bankDoc);
  const maxSafeBytes = 900 * 1024;
  if (estBytes > maxSafeBytes) {
    const estKb = Math.round(estBytes / 1024);
    const msg = `⚠️ "${metaObj.title || "PYQ"}" is ~${estKb} KB (above the 900 KB safe limit!). Turn ON Auto-Split (50-Q parts) or split this set into 2 smaller uploads.`;
    showToast(msg, "warn");
    throw new Error(msg);
  }

  const metaRef = fs.collection("pyqMeta").doc(metaObj.id);
  const bankRef = fs.collection("pyqBank").doc(metaObj.id);
  bankDoc.revision = uid("rev");
  metaObj.revision = bankDoc.revision;

  if (typeof fs.runTransaction === "function") {
    await fs.runTransaction(async (tx) => {
      const snap = await tx.get(bankRef);
      if (snap.exists) {
        const prev = snap.data() || {};
        bankDoc.previousRevision = prev.revision !== undefined ? prev.revision : (prev.updatedAt !== undefined ? prev.updatedAt : 0);
      }
      tx.set(metaRef, metaObj);
      tx.set(bankRef, bankDoc);
    });
  } else {
    const batch = fs.batch();
    batch.set(metaRef, metaObj);
    batch.set(bankRef, bankDoc);
    await batch.commit();
  }

  if (typeof cbtBankRevisions !== "undefined" && cbtBankRevisions) {
    cbtBankRevisions.set(metaObj.id, bankDoc.revision);
  }
  pyqBankCache[metaObj.id] = cleanQuestions;
  if (typeof pyqBankCacheMetaTs !== "undefined") {
    pyqBankCacheMetaTs[metaObj.id] = Number(metaObj.updatedAt) || Date.now();
  }
  if (pyqIndexCache.uid === currentUser.id) {
    const idx = pyqIndexCache.metas.findIndex((m) => m.id === metaObj.id);
    if (idx !== -1) pyqIndexCache.metas[idx] = metaObj;
    else pyqIndexCache.metas.push(metaObj);
    if (typeof cbtSavePyqIndexSessionCache === "function") cbtSavePyqIndexSessionCache();
  }
};

/* =========================================================
   2. TURBO 3-KEY PARALLEL QUESTION GENERATOR (EXACT PAGE-SLICING)
========================================================= */
function cbtPlanParallelGenJobs(targetCount, keyCount, mediaParts = []) {
  const k = Math.max(1, keyCount || 1);
  const pages = Array.isArray(mediaParts) ? mediaParts : [];
  const allImagePages = pages.length >= 2 && pages.every((p) => p && p.mimeType !== "application/pdf");

  // CASE A: Multiple photo pages OR rendered PDF pages (2–12 pages) -> EXACT PAGE-SLICE!
  if (allImagePages && k >= 2 && targetCount >= 15) {
    const maxWorkers = targetCount >= 25 ? 3 : 2;
    const workerCount = Math.min(k, pages.length, maxWorkers, 3);

    const basePages = Math.floor(pages.length / workerCount);
    const remPages = pages.length % workerCount;
    const pageSlices = [];
    let cursor = 0;
    for (let i = 0; i < workerCount; i++) {
      const take = basePages + (i < remPages ? 1 : 0);
      pageSlices.push(pages.slice(cursor, cursor + take));
      cursor += take;
    }

    const counts = pageSlices.map((sl) => Math.max(4, Math.round((targetCount * sl.length) / pages.length)));
    let diff = targetCount - counts.reduce((a, b) => a + b, 0);
    let adjustIdx = 0;
    while (diff !== 0) {
      if (diff > 0) {
        counts[adjustIdx % counts.length]++;
        diff--;
      } else {
        const i = adjustIdx % counts.length;
        if (counts[i] > 4) {
          counts[i]--;
          diff++;
        }
      }
      adjustIdx++;
      if (adjustIdx > 60) break;
    }

    return pageSlices.map((sl, idx) => ({
      size: counts[idx],
      media: sl,
      focus: `\n\nPAGE COVERAGE RULE (STRICT): You are given ${sl.length} specific page(s) of the chapter. Scan EVERY attached page evenly from top to bottom so EVERY page contributes balanced SSC/NTPC exam-level questions with zero gaps.`
    }));
  }

  // CASE B: Single photo OR native PDF fallback -> Prompt-level half/third split
  const wrapAll = (arr) => arr.map((j) => ({ ...j, media: pages }));
  if (targetCount <= 15) {
    return wrapAll([{ size: targetCount, focus: "" }]);
  }
  if (targetCount <= 25) {
    if (k >= 2) {
      const first = Math.ceil(targetCount / 2);
      const second = targetCount - first;
      return wrapAll([
        {
          size: first,
          focus: "\n\nSECTION PARTITION (STRICT — NO OVERLAP): Focus ONLY on the FIRST HALF (top half / earlier pages) of the attached study material."
        },
        {
          size: second,
          focus: "\n\nSECTION PARTITION (STRICT — NO OVERLAP): Focus ONLY on the SECOND HALF (bottom half / later pages) of the attached study material."
        }
      ]);
    }
    return wrapAll([
      { size: 15, focus: "\n\nSECTION PARTITION: Focus primarily on the FIRST HALF (top/earlier pages) of the study material." },
      { size: targetCount - 15, focus: "" }
    ]);
  }
  if (targetCount <= 35) {
    if (k >= 3) {
      return wrapAll([
        { size: 12, focus: "\n\nSECTION PARTITION (STRICT): Focus ONLY on the FIRST 1/3 (beginning/top) of the attached study material." },
        { size: 12, focus: "\n\nSECTION PARTITION (STRICT): Focus ONLY on the MIDDLE 1/3 of the attached study material." },
        { size: targetCount - 24, focus: "\n\nSECTION PARTITION (STRICT): Focus ONLY on the FINAL 1/3 (bottom/end) of the attached study material." }
      ]);
    }
    const a = Math.ceil(targetCount / 2);
    return wrapAll([
      { size: a, focus: "\n\nSECTION PARTITION (STRICT): Focus ONLY on the FIRST HALF (top/earlier pages) of the attached study material." },
      { size: targetCount - a, focus: "\n\nSECTION PARTITION (STRICT): Focus ONLY on the SECOND HALF (bottom/later pages) of the attached study material." }
    ]);
  }
  if (k >= 3) {
    const a = Math.ceil(targetCount / 3);
    const b = Math.ceil((targetCount - a) / 2);
    const c = targetCount - a - b;
    return wrapAll([
      { size: a, focus: "\n\nSECTION PARTITION (STRICT): Focus ONLY on the FIRST 1/3 (beginning/top) of the attached study material." },
      { size: b, focus: "\n\nSECTION PARTITION (STRICT): Focus ONLY on the MIDDLE 1/3 of the attached study material." },
      { size: c, focus: "\n\nSECTION PARTITION (STRICT): Focus ONLY on the FINAL 1/3 (end/later pages) of the attached study material." }
    ]);
  }
  const a = 17;
  const b = 17;
  const c = Math.max(1, targetCount - a - b);
  return wrapAll([
    { size: a, focus: "\n\nSECTION PARTITION (STRICT): Focus ONLY on the FIRST 1/3 of the attached study material." },
    { size: b, focus: "\n\nSECTION PARTITION (STRICT): Focus ONLY on the MIDDLE 1/3 of the attached study material." },
    { size: c, focus: "\n\nSECTION PARTITION (STRICT): Focus ONLY on the FINAL 1/3 of the attached study material." }
  ]);
}

async function cbtRunTurboVisionGeneration({
  apiKeys,
  files,
  mode,
  targetCount,
  lang,
  levelKey,
  modelPref,
  existingSignatures = null,
  includeExamTag = false,
  onStatus = () => {},
  onPartialReady = null
}) {
  const isExtract = mode === "extract";
  onStatus(isExtract ? "⏳ Pages OCR ke liye ready ho rahe hain..." : "⏳ Photo / PDF optimize ho rahi hai...");

  const mediaParts =
    typeof prepareMediaPartsForAi === "function"
      ? await prepareMediaPartsForAi(files, {
          maxDim: isExtract ? 1180 : 1050,
          quality: isExtract ? 0.78 : 0.74,
          maxPdfPages: 12,
          onProgress: (msg) => onStatus(msg)
        })
      : await Promise.all(files.map((f) => compressImageForAi(f, isExtract ? 1180 : 1050, isExtract ? 0.78 : 0.74)));

  const hasPdf = mediaParts.some((p) => p && p.mimeType === "application/pdf");
  const seen = new Set(existingSignatures ? Array.from(existingSignatures) : []);
  let lastUsedModel = "gemini-4-hydrogen";

  await getLiveGeminiModels(apiKeys);

  /* --- A. PYQ EXTRACTOR MODE (SUPPORTS 4 PHOTOS & 10-PAGE RENDERED PDF IN PARALLEL!) --- */
  if (isExtract) {
    const langRule = buildLanguageDirective(lang);
    const notesRule = typeof cbtBuildExamNotesPromptRule === "function" ? cbtBuildExamNotesPromptRule() : "";
    const sysPrompt = `You are an expert Indian Competitive Exam MCQ digitizer. ${langRule} NEVER use LaTeX ($...$, \\frac, \\times). Use plain Unicode symbols (×, ², °, θ, √, H₂O, →). Return ONLY a valid JSON array.`;
    const usrPrompt = `Extract EVERY printed objective MCQ from the attached book/test page image(s) in exact top-to-bottom order.
Keep exact 4 options (A, B, C, D), provide the 100% factually verified correct option in "correct", ${includeExamTag ? 'include exam year tag if printed in "examTag", ' : ""}and write crisp 2–3 bullet Exam Notes in "explanation".
${notesRule}
${lang === "English" ? "Translate all Hindi questions and options into 100% pure English." : ""}
Return ONLY a valid JSON array: [{"text":"...","options":{"A":"...","B":"...","C":"...","D":"..."},"correct":"A",${includeExamTag ? '"examTag":"NTPC 2022",' : '"topic":"short topic",'},"explanation":"• Direct concept confirming answer\\n• High-yield related exam fact 1\\n• High-yield related exam fact 2"}]`;

    if (!hasPdf && mediaParts.length >= 2 && (apiKeys.length >= 2 || mediaParts.length >= 5)) {
      const pagesPerBatch = mediaParts.length >= 5 ? 2 : 1;
      const pageJobs = [];
      for (let i = 0; i < mediaParts.length; i += pagesPerBatch) {
        pageJobs.push({ parts: mediaParts.slice(i, i + pagesPerBatch), jIdx: pageJobs.length });
      }

      const batchCounts = new Array(pageJobs.length).fill(0);
      const batchResults = new Array(pageJobs.length).fill(null);
      const workerCnt = Math.min(apiKeys.length, pageJobs.length, 3);
      let nextPtr = 0;
      let firstErr = null;

      const reportExtractProgress = (model, tag, phase) => {
        const sum = batchCounts.reduce((a, b) => a + b, 0);
        if (sum > 0) {
          onStatus(`🎯 ${model} (${mediaParts.length} Pages • ${workerCnt} Keys) • ${sum} MCQs extracted...`);
        } else {
          const t = tag ? ` (${tag})` : "";
          onStatus(`🎯 ${model}${t} • ${phase === "thinking" ? "Pages padh raha hai..." : "Extracting..."}`);
        }
      };

      await Promise.all(
        Array.from({ length: workerCnt }, (_, wIdx) =>
          (async () => {
            while (nextPtr < pageJobs.length) {
              const job = pageJobs[nextPtr++];
              try {
                const res = await callGeminiVisionBatch(
                  apiKeys,
                  job.parts,
                  sysPrompt,
                  usrPrompt,
                  modelPref,
                  (model, tag) => reportExtractProgress(model, tag, "connect"),
                  wIdx,
                  {
                    thinkingLevel: "LOW",
                    thinkingBudget: 1024,
                    timeoutMs: 35000,
                    stream: true,
                    onStreamProgress: (cnt, model, phase) => {
                      if (cnt > batchCounts[job.jIdx]) batchCounts[job.jIdx] = cnt;
                      reportExtractProgress(model, "", phase);
                    }
                  }
                );
                lastUsedModel = res.usedModel || lastUsedModel;
                batchResults[job.jIdx] = res.questions || [];
                batchCounts[job.jIdx] = batchResults[job.jIdx].length;
                reportExtractProgress(lastUsedModel, "", "writing");
              } catch (err) {
                if (!firstErr) firstErr = err;
              }
            }
          })()
        )
      );

      const merged = [];
      batchResults.forEach((arr) => {
        if (!Array.isArray(arr)) return;
        arr.forEach((q) => {
          const sig = cbtP2NormalizeQSignature(q.text);
          if (sig && !seen.has(sig)) {
            seen.add(sig);
            merged.push(q);
          }
        });
      });

      if (!merged.length && firstErr) throw firstErr;
      return { questions: merged, usedModel: lastUsedModel };
    }

    const resObj = await callGeminiVisionBatch(
      apiKeys,
      mediaParts,
      sysPrompt,
      usrPrompt,
      modelPref,
      (model, tag) => onStatus(`🎯 ${model} (${tag}) MCQs extract kar raha hai...`),
      -1,
      {
        thinkingLevel: "LOW",
        thinkingBudget: 1024,
        timeoutMs: 35000,
        stream: true,
        onStreamProgress: (cnt, model, phase) => {
          onStatus(
            cnt > 0
              ? `🎯 ${model} • ${cnt} MCQs extract ho gaye...`
              : `🎯 ${model} • ${phase === "thinking" ? "Page scan ho raha hai..." : "Extracting..."}`
          );
        }
      }
    );
    const out = [];
    (resObj.questions || []).forEach((q) => {
      const sig = cbtP2NormalizeQSignature(q.text);
      if (sig && !seen.has(sig)) {
        seen.add(sig);
        out.push(q);
      }
    });
    return { questions: out, usedModel: resObj.usedModel || lastUsedModel };
  }

  /* --- B. BOOK / NOTES QUESTION GENERATOR (EXACT PAGE-SLICING + PARALLEL) --- */
  const genThinkLevel = levelKey === "hard" ? "MEDIUM" : "LOW";
  const genThinkBudget = genThinkLevel === "MEDIUM" ? 2048 : 1024;
  const jobs = cbtPlanParallelGenJobs(targetCount, apiKeys.length, mediaParts);
  const canParallel = jobs.length > 1 && apiKeys.length >= 2;
  const collected = [];

  if (canParallel) {
    const chunkProgress = new Array(jobs.length).fill(0);
    const chunkResults = new Array(jobs.length).fill(null);
    const workerCnt = Math.min(apiKeys.length, jobs.length, 3);
    let nextJobPtr = 0;
    let firstErr = null;

    const reportGenProgress = (model, tag, phase) => {
      const estDone = Math.min(targetCount, chunkProgress.reduce((a, b) => a + b, 0));
      if (estDone > 0) {
        onStatus(`⚡ ${model} (${mediaParts.length}p • ${workerCnt} Keys) • ${estDone}/${targetCount} Qs ban rahe hain...`);
      } else {
        const t = tag ? ` (${tag})` : "";
        onStatus(`🧠 ${model}${t} • ${phase === "thinking" ? "Pages samajh raha hai..." : `${targetCount} Qs bana raha hai...`}`);
      }
    };

    await Promise.all(
      Array.from({ length: workerCnt }, (_, wIdx) =>
        (async () => {
          while (nextJobPtr < jobs.length) {
            const jIdx = nextJobPtr++;
            const job = jobs[jIdx];
            const { systemPrompt, userPrompt } = buildGenerationPrompts(job.size, lang, levelKey, job.focus);
            try {
              const resObj = await callGeminiVisionBatch(
                apiKeys,
                job.media,
                systemPrompt,
                userPrompt,
                modelPref,
                (model, tag) => reportGenProgress(model, tag, "connect"),
                wIdx,
                {
                  thinkingLevel: genThinkLevel,
                  thinkingBudget: genThinkBudget,
                  timeoutMs: 35000,
                  stream: true,
                  onStreamProgress: (cnt, model, phase) => {
                    const capped = Math.min(cnt, job.size);
                    if (capped > chunkProgress[jIdx]) chunkProgress[jIdx] = capped;
                    reportGenProgress(model, "", phase);
                  }
                }
              );
              lastUsedModel = resObj.usedModel || lastUsedModel;
              chunkResults[
