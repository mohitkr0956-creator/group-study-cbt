/* =========================================================
   PHASE 2 AI TURBO & TESTBOOK-STYLE SHORT-LINE PATCH v4.4 (js/phase2-patch.js)
   Loaded right after js/core-patch.js
   - Strictly Top-3 Elite Models ONLY: 4-Hydrogen -> 3.8-Flash -> 3.6-Flash
     (Zero Lite Models, Zero gemini-3-flash-preview!)
   - 5-Key Parallel Scaling (4 Parallel Page-Sliced Workers + 5th Key Instant Spare!)
   - MEDIUM Thinking on SSC/Railway Mix & Hard Tier-2 (LOW on Fast Revision)
   - Testbook-Style High-Yield Exam Notes (Same-Topic PYQ Key Points, Zero "पाठ्यपुस्तक के अनुसार")
   - Zero-Broken-Negative-Question Self-Check (stops "all 4 pairs correct" errors)
   - 900 KB Firestore Pre-Save Guard + Upgraded Indian Bulk Parser
========================================================= */

/* =========================================================
   0. CORE HELPERS + TESTBOOK-STYLE EXAM SHORT-LINE ENGINE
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
  if (kLen >= 5) return isFastTask ? 250 : 450;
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
  return `EXAM NOTES / SHORT-LINE ("explanation") RULES — TESTBOOK KEY-POINTS STYLE (SSC / RRB NTPC / GROUP D / BPSC):
- Format strictly as 3 crisp newline-separated bullets starting with "• " (42–62 words total — ultra high-yield exam revision notes).
- STRICTLY FORBIDDEN PHRASES: NEVER write "पाठ्यपुस्तक के अनुसार", "किताब के अनुसार", "दिए गए पृष्ठ के अनुसार", "प्रश्न के अनुसार", or "Option A/B/C/D" / "विकल्प A/B/C/D". Write like official Testbook / SSC / Railway exam solutions!
- Bullet 1 (सटीक कारण / Exact Answer Proof): Directly confirm WHY the correct answer is right using the exact term/concept. If the question asks "कौन-सा गलत है / NOT / असत्य / गलत युग्म", explicitly state WHY that answer is wrong AND give its TRUE factual pair!
- Bullet 2 & Bullet 3 (उसी टॉपिक के Exam-Repeated Key Points): Give 2 DIRECTLY RELATED sibling facts from the EXACT SAME sub-topic that SSC/NTPC/Group D/BPSC repeatedly asks (e.g., if the Q is on Himalayan Faults, list the exact remaining faults MCT/MBF/HFF/ITSZ; if on an Article/Amendment, give the 2 key linked Articles/Years; if on a Battle/Dynasty/Science law, give the exact Year, Founder/Scientist, SI Unit, Formula, or Exam-Trap contrast). NEVER write random unrelated trivia!
- For Maths / Reasoning numericals: Write ONLY the direct formula + crisp 2-step exam shortcut.
- ZERO LaTeX ($...$, \\frac, \\times). Use clean plain Unicode symbols only (×, ², °, θ, √, H₂O, →). Include ONLY 100% verified NCERT/Standard GK facts.`;
};

window.buildGenerationPrompts = function (batchSize, lang, levelKey, avoidLines, forProCopy = false) {
  const langRule = buildLanguageDirective(lang);
  const patternRule = buildPatternBlueprint(levelKey);

  const systemPrompt = `You are a senior Indian competitive exam (Testbook / SSC CGL, CHSL, RRB NTPC, Group D, BPSC) paper setter.
${langRule}
You strictly follow the requested exam pattern, verify every answer key mathematically and factually before writing, NEVER use LaTeX or $...$ (use plain Unicode symbols like ×, ², °, θ, √, H₂O, →), NEVER write "पाठ्यपुस्तक के अनुसार" or "पेज के अनुसार", and ALWAYS return ONLY a valid JSON array.`;

  const userPrompt = `Carefully read EVERY paragraph, line, table, date, article, name, and box from top to bottom of the attached study page image(s).
Generate EXACTLY ${batchSize} distinct, high-value MCQs strictly grounded in the facts on these page(s).

${patternRule}

ZERO-BROKEN-QUESTION SELF-CHECK (MANDATORY — NEVER VIOLATE):
- For EVERY "NOT / नहीं है / गलत / असत्य / गलत युग्म / सुमेलित नहीं है" question: You MUST verify that 3 options are 100% factually TRUE and deliberately alter 1 specific fact in the 1 remaining option so it is 100% undeniably FALSE! NEVER make all 4 options true. In Bullet 1 of "explanation", explicitly state the true correction for that false option.
- Every question must have ONE and ONLY ONE 100% undeniably correct option among A, B, C, D.

REAL CBT EXAM LAYOUT & LINE-BREAK RULES (MANDATORY):
- Statement / Assertion-Reason Questions: ALWAYS put "\\n" before EVERY statement and before the final question line.
- Match-the-Pairs Questions: NEVER squash pairs into a single paragraph! ALWAYS use clean List-I / List-II (या सूची-I / सूची-II) with "\\n" before every item.
- Chronological / Numbered Lists: ALWAYS put "\\n" before 1., 2., 3., 4. and before the closing question line.

ANTI-REPETITION & QUALITY RULES:
1. Scan the attached page(s) evenly from top to bottom so EVERY question tests a DIFFERENT fact/line — NEVER ask two questions on the same fact.
2. Vary your sentence openings (Who / When / What / Under which / Identify the incorrect pair / Consider the following statements / Arrange in chronological order).
3. Make the 3 wrong options realistic, close exam-trap distractors.
4. Distribute correct answers evenly across A, B, C, and D.
5. ${lang === "English" ? "REMINDER: Output 100% pure ENGLISH only — translate all Hindi text from the photo into English." : lang === "Hindi" ? "REMINDER: Output 100% pure HINDI (Devanagari) only." : "REMINDER: Match the photo's language."}${avoidLines || ""}

${window.cbtBuildExamNotesPromptRule()}${forProCopy ? `

Return ONLY a valid JSON array with exact keys:
[{"text":"Question text (use \\n for statements/lists)","options":{"A":"...","B":"...","C":"...","D":"..."},"correct":"B","topic":"short specific topic","explanation":"• Direct verified concept proof\\n• Same-topic exam-repeated key point 1\\n• Same-topic exam-repeated key point 2"}]` : ""}
Use \\n inside "text" for statements/lists and "• " separated by \\n inside "explanation".`;

  return { systemPrompt, userPrompt };
};

window.buildPyqShortLineOnlyPrompts = function (lang, items) {
  const langRule =
    lang === "English"
      ? "Write ALL explanations in crisp, exam-standard Indian competitive-exam English only."
      : lang === "Hindi"
      ? "Write ALL explanations in pure, clear, easy-to-remember Hindi (Devanagari script) only."
      : "Match the exact language of each question.";

  const sysPrompt = `You are a top Indian competitive exam faculty (Testbook / SSC CGL, CHSL, RRB NTPC, Group D, BPSC) writing Testbook-style Exam Revision Key Points.
${langRule}
${window.cbtBuildExamNotesPromptRule()}
RULES:
1. Do NOT alter SavedAns — prove WHY SavedAns is right in Bullet 1, then add 2 closely linked exam-asked facts from the EXACT SAME sub-topic in Bullets 2–3.
2. Make every single bullet high-value for SSC / NTPC / Group D / BPSC revision (zero filler, zero "पाठ्यपुस्तक के अनुसार").
Return ONLY a valid JSON array (no markdown fences) with exact keys:
[{"idx":0,"explanation":"• Direct answer proof\\n• Same-topic exam-repeated key point 1 (Article/Year/Unit/Fault/Founder)\\n• Same-topic exam-repeated key point 2 / Exam-trap contrast"}]`;

  const payloadText = items
    .map(({ idx, q }) => {
      const o = q.options || {};
      return `idx:${idx} | Q: ${String(q.text || "").replace(/\n/g, " \\n ")} | A) ${o.A || ""} | B) ${o.B || ""} | C) ${o.C || ""} | D) ${o.D || ""} | SavedAns: ${q.correct} (${o[q.correct] || ""})`;
    })
    .join("\n");

  const usrPrompt = `Write crisp Testbook-style 3-bullet Exam Notes ("• " separated by \\n, 42–62 words total) in "explanation" strictly on each question's exact topic:\n${payloadText}`;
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
   2. TURBO MULTI-KEY PARALLEL QUESTION GENERATOR (UP TO 4 PARALLEL + 5th SPARE)
========================================================= */
function cbtPlanParallelGenJobs(targetCount, keyCount, mediaParts = []) {
  const k = Math.max(1, keyCount || 1);
  const pages = Array.isArray(mediaParts) ? mediaParts : [];
  const allImagePages = pages.length >= 2 && pages.every((p) => p && p.mimeType !== "application/pdf");

  // CASE A: Multiple photo pages OR rendered PDF pages (2–12 pages) -> EXACT PAGE-SLICE!
  // With 4–5 keys & 4 photos: 4 parallel workers (1 page per key!) + 5th key stays ready as instant 429 spare!
  if (allImagePages && k >= 2 && targetCount >= 15) {
    const maxWorkers = targetCount >= 25 ? (k >= 4 ? 4 : 3) : 2;
    const workerCount = Math.min(k, pages.length, maxWorkers, 4);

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

  /* --- A. PYQ EXTRACTOR MODE (SUPPORTS 4 PHOTOS & 10-PAGE PDF UP TO 4 KEYS PARALLEL) --- */
  if (isExtract) {
    const langRule = buildLanguageDirective(lang);
    const notesRule = typeof cbtBuildExamNotesPromptRule === "function" ? cbtBuildExamNotesPromptRule() : "";
    const sysPrompt = `You are an expert Indian Competitive Exam MCQ digitizer (Testbook / SSC / RRB standard). ${langRule} NEVER use LaTeX ($...$, \\frac, \\times). Use plain Unicode symbols (×, ², °, θ, √, H₂O, →). Return ONLY a valid JSON array.`;
    const usrPrompt = `Extract EVERY printed objective MCQ from the attached book/test page image(s) in exact top-to-bottom order.
Keep exact 4 options (A, B, C, D), provide the 100% factually verified correct option in "correct", ${includeExamTag ? 'include exam year tag if printed in "examTag", ' : ""}and write Testbook-style 3-bullet Exam Notes in "explanation".
${notesRule}
${lang === "English" ? "Translate all Hindi questions and options into 100% pure English." : ""}
Return ONLY a valid JSON array: [{"text":"...","options":{"A":"...","B":"...","C":"...","D":"..."},"correct":"A",${includeExamTag ? '"examTag":"NTPC 2022",' : '"topic":"short topic",'},"explanation":"• Direct concept confirming answer\\n• Same-topic exam-repeated key point 1\\n• Same-topic exam-repeated key point 2"}]`;

    if (!hasPdf && mediaParts.length >= 2 && (apiKeys.length >= 2 || mediaParts.length >= 5)) {
      const pagesPerBatch = mediaParts.length >= 5 ? 2 : 1;
      const pageJobs = [];
      for (let i = 0; i < mediaParts.length; i += pagesPerBatch) {
        pageJobs.push({ parts: mediaParts.slice(i, i + pagesPerBatch), jIdx: pageJobs.length });
      }

      const batchCounts = new Array(pageJobs.length).fill(0);
      const batchResults = new Array(pageJobs.length).fill(null);
      const workerCnt = Math.min(apiKeys.length, pageJobs.length, 4);
      let nextPtr = 0;
      let firstErr = null;

      const reportExtractProgress = (model, tag, phase) => {
        const sum = batchCounts.reduce((a, b) => a + b, 0);
        if (sum > 0) {
          onStatus(`🎯 ${model} (${mediaParts.length}p • ${workerCnt} Keys) • ${sum} MCQs extracted...`);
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

  /* --- B. BOOK / NOTES QUESTION GENERATOR (MEDIUM THINKING FOR SSC & HARD + EXACT PAGE-SLICING) --- */
  const genThinkLevel = levelKey === "fast" ? "LOW" : "MEDIUM";
  const genThinkBudget = genThinkLevel === "MEDIUM" ? 2048 : 1024;
  const jobs = cbtPlanParallelGenJobs(targetCount, apiKeys.length, mediaParts);
  const canParallel = jobs.length > 1 && apiKeys.length >= 2;
  const collected = [];

  if (canParallel) {
    const chunkProgress = new Array(jobs.length).fill(0);
    const chunkResults = new Array(jobs.length).fill(null);
    const workerCnt = Math.min(apiKeys.length, jobs.length, 4);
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
              chunkResults[jIdx] = resObj.questions || [];
              chunkProgress[jIdx] = Math.min(job.size, chunkResults[jIdx].length);
              reportGenProgress(lastUsedModel, "", "writing");
            } catch (err) {
              if (!firstErr) firstErr = err;
            }
          }
        })()
      )
    );

    chunkResults.forEach((arr) => {
      if (!Array.isArray(arr)) return;
      arr.forEach((q) => {
        const sig = cbtP2NormalizeQSignature(q.text);
        if (sig && !seen.has(sig)) {
          seen.add(sig);
          collected.push(q);
        }
      });
    });

    if (!collected.length && firstErr) throw firstErr;
    if (collected.length && typeof onPartialReady === "function") onPartialReady(collected.slice());

    const shortfall = targetCount - collected.length;
    if (shortfall >= 3 && shortfall <= 20) {
      const topMedia =
        mediaParts.length <= 4
          ? mediaParts
          : [0, 1, 2, 3].map((idx) => mediaParts[Math.min(mediaParts.length - 1, Math.floor((idx * mediaParts.length) / 4))]);
      const avoidLines = `\n\nALREADY GENERATED — DO NOT REPEAT ANY OF THESE FACTS OR QUESTIONS:\n${collected
        .slice(-30)
        .map((q, i) => `${i + 1}. ${q.text.slice(0, 80)}`)
        .join("\n")}`;
      const { systemPrompt, userPrompt } = buildGenerationPrompts(shortfall, lang, levelKey, avoidLines);
      try {
        onStatus(`⚡ ${lastUsedModel} • Bache hue ${shortfall} unique Qs poore kar raha hai (${collected.length}/${targetCount})...`);
        const topRes = await callGeminiVisionBatch(
          apiKeys,
          topMedia,
          systemPrompt,
          userPrompt,
          modelPref,
          (model, tag) => onStatus(`⚡ ${model} (${tag}) • +${shortfall} Qs top-up...`),
          workerCnt % Math.max(1, apiKeys.length), // Uses 5th spare key first if 5 keys exist!
          {
            thinkingLevel: genThinkLevel,
            thinkingBudget: genThinkBudget,
            timeoutMs: 35000,
            stream: true,
            onStreamProgress: (cnt, model) => {
              const totalNow = Math.min(targetCount, collected.length + cnt);
              onStatus(`⚡ ${model} • ${totalNow}/${targetCount} Qs ban rahe hain...`);
            }
          }
        );
        lastUsedModel = topRes.usedModel || lastUsedModel;
        (topRes.questions || []).forEach((q) => {
          const sig = cbtP2NormalizeQSignature(q.text);
          if (sig && !seen.has(sig) && collected.length < targetCount) {
            seen.add(sig);
            collected.push(q);
          }
        });
      } catch (_) {}
    }
  } else {
    for (let b = 0; b < jobs.length; b++) {
      const batchSize = jobs[b].size;
      const avoidLines =
        (jobs[b].focus || "") +
        (collected.length
          ? `\n\nALREADY GENERATED — DO NOT REPEAT ANY OF THESE FACTS OR QUESTIONS:\n${collected
              .map((q, i) => `${i + 1}. ${q.text.slice(0, 80)}`)
              .join("\n")}`
          : "");
      const { systemPrompt, userPrompt } = buildGenerationPrompts(batchSize, lang, levelKey, avoidLines);

      try {
        const resObj = await callGeminiVisionBatch(
          apiKeys,
          jobs[b].media,
          systemPrompt,
          userPrompt,
          modelPref,
          (model, tag) => {
            const bTag = jobs.length > 1 ? ` [${b + 1}/${jobs.length}]` : "";
            onStatus(`🧠 ${model} (${tag})${bTag} • ${batchSize} Qs bana raha hai...`);
          },
          b % Math.max(1, apiKeys.length),
          {
            thinkingLevel: genThinkLevel,
            thinkingBudget: genThinkBudget,
            timeoutMs: 35000,
            stream: true,
            onStreamProgress: (cnt, model, phase) => {
              const doneAll = Math.min(targetCount, collected.length + Math.min(cnt, batchSize));
              onStatus(
                cnt > 0
                  ? `🧠 ${model} • ${doneAll}/${targetCount} Qs ban rahe hain...`
                  : `🧠 ${model} • ${phase === "thinking" ? "Notes padh raha hai..." : `${batchSize} Qs bana raha hai...`}`
              );
            }
          }
        );
        lastUsedModel = resObj.usedModel || lastUsedModel;
        (resObj.questions || []).forEach((q) => {
          const sig = cbtP2NormalizeQSignature(q.text);
          if (sig && !seen.has(sig)) {
            seen.add(sig);
            collected.push(q);
          }
        });
        if (collected.length && typeof onPartialReady === "function") onPartialReady(collected.slice());
      } catch (batchErr) {
        if (collected.length > 0) break;
        throw batchErr;
      }
    }
  }

  return { questions: collected.slice(0, targetCount), usedModel: lastUsedModel };
}

/* --- 2A. GROUP / ADMIN TEST BUILDER AI GENERATOR --- */
window.runAiPhotoGeneration = async function () {
  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    const kb = document.getElementById("ai-key-box");
    if (kb) kb.classList.remove("hidden");
    showToast("Pehle apni free Gemini API Key save karo!", "warn");
    return;
  }
  if (!aiSelectedFiles.length) {
    showToast("Pehle book ya notes ka kam se kam 1 photo chuno!", "warn");
    return;
  }

  const targetCount = parseInt(document.getElementById("ai-q-count").value, 10) || 25;
  const lang = document.getElementById("ai-q-lang").value;
  const levelKey = document.getElementById("ai-q-level").value;
  const modelPref = document.getElementById("ai-model-pref").value || "smart";
  const commonTopic = document.getElementById("ai-q-topic").value.trim();

  const noteEl = document.getElementById("ai-progress-note");
  const btn = document.getElementById("btn-run-ai-gen");
  btn.disabled = true;
  noteEl.classList.remove("hidden");
  aiGeneratedPool = [];

  const startedMs = Date.now();
  let statusText = "⏳ Photo ready ho rahi hai...";
  noteEl.innerHTML = `<div class="chip" style="width:100%;text-align:center;"><span id="ai-live-msg"></span> (<span id="ai-live-sec">0</span>s)</div>`;
  const updateLiveBanner = () => {
    const sec = Math.floor((Date.now() - startedMs) / 1000);
    const msgEl = document.getElementById("ai-live-msg");
    const secEl = document.getElementById("ai-live-sec");
    if (msgEl && secEl) {
      msgEl.textContent = statusText;
      secEl.textContent = String(sec);
    }
  };
  updateLiveBanner();
  const liveClock = setInterval(updateLiveBanner, 1000);

  try {
    const { questions, usedModel } = await cbtRunTurboVisionGeneration({
      apiKeys,
      files: aiSelectedFiles,
      mode: aiMode,
      targetCount,
      lang,
      levelKey,
      modelPref,
      includeExamTag: false,
      onStatus: (txt) => { statusText = txt; updateLiveBanner(); },
      onPartialReady: (partialQs) => {
        if (commonTopic) partialQs.forEach((q) => { q.topic = commonTopic; });
        aiGeneratedPool = partialQs;
        renderAiPreviewList();
      }
    });

    if (!questions.length) {
      throw new Error("Photo clear nahi padh paya. Saaf/seedhi photo upload karke dobara try karo.");
    }
    if (commonTopic) questions.forEach((q) => { q.topic = commonTopic; });

    aiGeneratedPool =
      aiMode === "generate" && typeof cbtRandomizeGeneratedQuiz === "function"
        ? cbtRandomizeGeneratedQuiz(questions, { shuffleOrder: true, balanceOptions: true })
        : questions;

    const totalSec = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
    noteEl.innerHTML = `<div class="chip ready" style="width:100%;text-align:center;">🚀 ${aiGeneratedPool.length} Qs Ready via <b>${esc(usedModel)}</b> (${totalSec}s)! Neeche Save dabao.</div>`;
    haptic(20);
    renderAiPreviewList();
  } catch (err) {
    console.error(err);
    noteEl.innerHTML = `<div class="bulk-error-box">${esc(err.message || "AI generation fail ho gaya.")}</div>`;
    const fb = document.getElementById("ai-pro-fallback");
    if (fb) fb.classList.remove("hidden");
    showToast(err.message || "AI fail ho gaya.", "warn");
  } finally {
    clearInterval(liveClock);
    btn.disabled = false;
  }
};

/* --- 2B. PERSONAL SELF-QUIZ AI GENERATOR --- */
window.runPersonalAiQuizGen = async function () {
  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    const kb = document.getElementById("pq-key-box");
    if (kb) kb.classList.remove("hidden");
    showToast("Pehle AI API Key set karo (ya Admin se bolo save kare).", "warn");
    return;
  }
  if (!pqFiles.length) {
    showToast("Pehle book ya notes ka kam se kam 1 photo chuno!", "warn");
    return;
  }

  const targetCount = parseInt(document.getElementById("pq-q-count").value, 10) || 25;
  const lang = document.getElementById("pq-q-lang").value;
  const levelKey = document.getElementById("pq-q-level").value;
  const modelPref = document.getElementById("pq-model-pref").value || "smart";

  const noteEl = document.getElementById("pq-progress-note");
  const btn = document.getElementById("btn-pq-generate");
  btn.disabled = true;
  noteEl.classList.remove("hidden");

  const startedMs = Date.now();
  let statusText = "⏳ Photo ready ho rahi hai...";
  noteEl.innerHTML = `<div class="chip" style="width:100%;text-align:center;"><span id="pq-live-msg"></span> (<span id="pq-live-sec">0</span>s)</div>`;
  const updateBanner = () => {
    const sec = Math.floor((Date.now() - startedMs) / 1000);
    const msgEl = document.getElementById("pq-live-msg");
    const secEl = document.getElementById("pq-live-sec");
    if (msgEl && secEl) {
      msgEl.textContent = statusText;
      secEl.textContent = String(sec);
    }
  };
  updateBanner();
  const clock = setInterval(updateBanner, 1000);

  try {
    const { questions, usedModel } = await cbtRunTurboVisionGeneration({
      apiKeys,
      files: pqFiles,
      mode: pqCreatorMode,
      targetCount,
      lang,
      levelKey,
      modelPref,
      includeExamTag: false,
      onStatus: (txt) => { statusText = txt; updateBanner(); }
    });

    if (!questions.length) {
      throw new Error("Photo clear nahi padh paya. Saaf photo ke saath dobara try karo.");
    }

    const finalQs =
      pqCreatorMode === "generate" && typeof cbtRandomizeGeneratedQuiz === "function"
        ? cbtRandomizeGeneratedQuiz(questions, { shuffleOrder: true, balanceOptions: true })
        : questions;

    statusText = "☁️ Private cloud me save ho raha hai...";
    updateBanner();
    await saveGeneratedPersonalQuiz(finalQs, `AI (${usedModel || "Gemini"})`);

    const totalSec = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
    noteEl.innerHTML = `<div class="chip ready" style="width:100%;text-align:center;">🚀 ${finalQs.length} Qs Ready via <b>${esc(usedModel)}</b> (${totalSec}s)</div>`;
    haptic(22);
  } catch (err) {
    console.error(err);
    noteEl.innerHTML = `<div class="bulk-error-box">${esc(err.message || "AI generation fail ho gaya.")}</div>`;
    showToast(err.message || "AI fail ho gaya.", "warn");
  } finally {
    clearInterval(clock);
    btn.disabled = false;
  }
};

/* --- 2C. ADMIN PYQ UPLOAD STUDIO AI GENERATOR --- */
window.runPyqStudioAiImport = async function () {
  syncPyqStudioFormFields();
  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    const kb = document.getElementById("ps-ai-key-box");
    if (kb) kb.classList.remove("hidden");
    return showToast("Pehle apni free Gemini API Key save karo!", "warn");
  }
  if (!pyqStudioFiles.length) return showToast("Pehle book ya notes ka kam se kam 1 photo chuno!", "warn");

  const isExt = pyqStudio.aiMode !== "generate";
  const targetCount = pyqStudio.aiCount || 25;
  const lang = pyqStudio.aiLang || "Hindi";
  const levelKey = pyqStudio.aiLevel || "ssc";
  const modelPref = pyqStudio.aiModelPref || "smart";

  const noteEl = document.getElementById("ps-ai-status");
  const btn = document.getElementById("btn-ps-ai-run");
  btn.disabled = true;
  noteEl.classList.remove("hidden");

  const startedMs = Date.now();
  let statusText = "⏳ Photo ready ho rahi hai...";
  noteEl.innerHTML = `<div class="chip" style="width:100%;text-align:center;"><span id="ps-ai-live-msg"></span> (<span id="ps-ai-live-sec">0</span>s)</div>`;
  const updateLiveBanner = () => {
    const sec = Math.floor((Date.now() - startedMs) / 1000);
    const mEl = document.getElementById("ps-ai-live-msg");
    const sEl = document.getElementById("ps-ai-live-sec");
    if (mEl && sEl) {
      mEl.textContent = statusText;
      sEl.textContent = String(sec);
    }
  };
  updateLiveBanner();
  const liveClock = setInterval(updateLiveBanner, 1000);

  try {
    const existingSigs = new Set(pyqStudio.questions.map((q) => cbtP2NormalizeQSignature(q.text)));
    const { questions, usedModel } = await cbtRunTurboVisionGeneration({
      apiKeys,
      files: pyqStudioFiles,
      mode: isExt ? "extract" : "generate",
      targetCount,
      lang,
      levelKey,
      modelPref,
      existingSignatures: existingSigs,
      includeExamTag: true,
      onStatus: (txt) => { statusText = txt; updateLiveBanner(); }
    });

    let normalized = normalizeImportedPyqList(questions);
    if (!normalized.length) throw new Error("Photo clear nahi padh paya. Saaf/seedhi photo upload karke dobara try karo.");
    if (!isExt && typeof cbtRandomizeGeneratedQuiz === "function") {
      normalized = cbtRandomizeGeneratedQuiz(normalized, { shuffleOrder: true, balanceOptions: true });
    }

    pyqStudio.questions.push(...normalized);
    pyqStudioFiles = [];
    const totalSec = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
    haptic(22);
    showToast(`🚀 ${normalized.length} PYQs Ready via ${usedModel || "Gemini"} (${totalSec}s)!`, "success");
    renderPyqUploadStudio();
  } catch (err) {
    console.error(err);
    noteEl.innerHTML = `<div class="bulk-error-box">${esc(err.message || "AI generation fail ho gaya.")}</div>`;
    const fb = document.getElementById("ps-pro-fallback");
    if (fb) fb.classList.remove("hidden");
    showToast(err.message || "AI fail ho gaya.", "warn");
  } finally {
    clearInterval(liveClock);
    if (btn) btn.disabled = false;
  }
};

/* =========================================================
   3. TRUE BLIND PASS 1 + ZERO-FALSE-ALARM PASS 2 PROMPTS
========================================================= */
window.buildPyqBlindVerifyPrompts = function (lang, mode = "audit_and_exp") {
  const langRule =
    lang === "English"
      ? "Write all analysis, whyWrong, and explanation fields in crisp, clear Indian competitive-exam English only."
      : lang === "Hindi"
      ? "Write all analysis, whyWrong, and explanation fields in pure, clear, easy-to-understand Hindi (Devanagari script) only."
      : "Match the language of each question.";

  const expRule =
    mode === "audit_only"
      ? `6. FAST AUDIT MODE: Always set "explanation" to "" (empty string) to maximize speed.`
      : `6. SMART EXAM NOTES: Write Testbook-style 3-bullet Exam Notes ("• " separated by \\n, 42–62 words total: direct concept proof + 2 same-topic SSC/NTPC/Group D exam-repeated facts, NEVER writing "पाठ्यपुस्तक के अनुसार" or citing Option A/B/C/D) ONLY for questions marked [needExp:1]. If marked [needExp:0], set "explanation" to "".`;

  const sysPrompt = `You are a senior Indian competitive exam (SSC CGL, CHSL, RRB NTPC, Group D, BPSC) subject expert solving MCQs BLIND from scratch (no answer key is given).
${langRule}
TRUE BLIND AUDIT RULES:
1. Solve EVERY question independently using verified NCERT, Standard GK, and official Indian exam facts.
2. READ EVERY WORD carefully — especially negative words ("नहीं है", "असत्य", "गलत", "NOT", "EXCEPT", "सिवाय"), exact years, units, and qualifiers.
3. Write a concise factual proof in "analysis" (10–20 words) BEFORE picking "status", "correct", and "confidence" (0–100).
4. CHOOSE STATUS ACCURATELY:
   - "ok": Question is valid and one option in A/B/C/D is clearly correct. Set "correct" to your verified answer and give an honest "confidence" (0–100). If unsure, set confidence < 78 so Pass 2 double-checks it.
   - "bad_question": Question text itself is incomplete, garbled/printing-error, or factually broken. Explain in "whyWrong".
   - "bad_options": NONE of the 4 options has the real answer, OR 2+ options are equally right/duplicate (e.g., an "incorrect pair" question where all 4 pairs are actually correct!). Explain in "whyWrong".
   - "outdated": Time-sensitive current-affairs question without a specific year whose answer has definitely changed. Explain in "whyWrong".
   - "verify_web": Recent Current Affairs (2023–2026 appointments, awards, sports, indices, schemes, budgets) or a tricky fact needing deeper verification.
5. FORMATTING RULE: STRICTLY NEVER use LaTeX, $...$, \\text{}, \\times, \\theta, or \\frac. Use clean plain Unicode symbols (×, ², °, θ, √, H₂O, →, 1/2 mv²).
${expRule}
Return ONLY a valid JSON array (no markdown fences) with exact keys:
[{"idx":0,"analysis":"10-20 word independent proof","status":"ok"|"bad_question"|"bad_options"|"outdated"|"verify_web","correct":"A"|"B"|"C"|"D"|"", "confidence":94,"whyWrong":"","explanation":""}]`;

  return { sysPrompt };
};

window.buildPyqBlindVerifyUserPrompt = function (items, mode = "audit_and_exp") {
  const payloadText = items
    .map(({ idx, q }) => {
      const o = q.options || {};
      const qTxt = String(q.text || "").replace(/\n/g, " \\n ");
      const needExpTag =
        mode === "audit_only"
          ? ""
          : ` | [needExp:${!q.explanation || !String(q.explanation).trim() ? 1 : 0}]`;
      return `idx:${idx}${needExpTag} | Q: ${qTxt} | A) ${o.A || ""} | B) ${o.B || ""} | C) ${o.C || ""} | D) ${o.D || ""}`;
    })
    .join("\n");

  const expHint =
    mode === "audit_only"
      ? `Set "explanation":"" for all items.`
      : `Write Testbook-style 3-bullet same-topic Exam Notes ("• " separated by \\n, 42–62 words) in "explanation" ONLY when [needExp:1], else set "".`;

  return `Solve each MCQ independently from scratch (watch carefully for NOT / नहीं / गलत / असत्य).
Write concise verified "analysis" first, then "status", "correct" ("A"|"B"|"C"|"D" or ""), "confidence" (0–100), and "whyWrong" (empty if ok). ${expHint}

Questions:
${payloadText}`;
};

window.buildPyqStrictJudgePrompts = function (lang, suspects) {
  const langRule =
    lang === "English"
      ? "Write all reasoning, issueNote, and explanation fields in crisp Indian competitive-exam English only."
      : lang === "Hindi"
      ? "Write all reasoning, issueNote, and explanation fields in pure, clear Hindi (Devanagari script) only."
      : "Match the language of each question.";

  const hasWebTool = Boolean(aiLiveModelsCache && aiLiveModelsCache.searchFree && aiLiveModelsCache.searchFree.length);
  const searchDirective = hasWebTool
    ? "If the Google Search tool is available in this request, use it to fact-check recent Current Affairs (2023–2026), exact dates, awards, appointments, and tricky GK/Science facts before deciding."
    : "Judge strictly from verified NCERT, Standard GK, and official SSC/RRB exam standards. For unverified recent Current Affairs where you cannot be 100% certain, keep confidence < 90 so valid keys are never falsely overturned.";

  const sysPrompt = `You are the FINAL Chief-Examiner Judge performing a 2ND-TIME DEEP RE-ANALYSIS ONLY on flagged questions where Blind Pass 1 disagreed with the Saved Answer Key or flagged an issue.
${langRule}
${searchDirective}

STRICT ZERO-FALSE-ALARM JUDGING RULES:
1. Re-read the question word-by-word from scratch — check carefully for "नहीं है / NOT / गलत / असत्य / EXCEPT / सिवाय", exact years, units, and qualifiers.
2. Verify against NCERT, Standard GK, and official SSC/RRB/BPSC answer-key conventions inside "reasoning" BEFORE picking "verdict".
3. INNOCENT UNTIL 100% PROVEN WRONG: Do NOT blindly trust either Pass 1 AI or Saved Key — judge purely on verified facts. Set honest "confidence" (0–100). If NCERT/Standard GK/official exam standards do NOT prove with >= 90% certainty that Saved Key is undeniably wrong, ALWAYS choose "old_correct".
4. Choose ONE exact "verdict":
   - "old_correct": Saved Key is CORRECT or standard/acceptable in Indian SSC/RRB exams (Pass 1 was a false alarm or textbook ambiguity). Set "issueNote": "" and write Testbook-style 3-bullet Exam Notes in "explanation" proving Saved Key.
   - "ai_correct": Saved Key is DEFINITELY FACTUALLY WRONG and one option in A/B/C/D is 100% undeniably correct. Set "correct" to that option, explain clearly in "issueNote" WHY the old Saved Key is wrong, and write Testbook-style 3-bullet Exam Notes in "explanation".
   - "bad_question": Question text itself is incomplete, has a printing error, or is factually wrong/unanswerable. Clearly explain WHY and how to fix it in "issueNote".
   - "bad_options": NONE of the 4 options is right, OR 2+ options are equally right/duplicate (e.g., a "which pair is wrong?" question where all 4 pairs are actually correct). Clearly explain WHY and state the actual real answer in "issueNote".
   - "outdated": Outdated current-affairs question without a specific year. Explain in "issueNote".
5. NEVER use LaTeX ($...$, \\text{}, \\frac). Use clean plain Unicode symbols only (×, ², °, θ, √, H₂O, →).
6. ${window.cbtBuildExamNotesPromptRule()}
Return ONLY a valid JSON array (no markdown fences) with exact keys:
[{"idx":0,"reasoning":"verified factual proof","verdict":"old_correct"|"ai_correct"|"bad_question"|"bad_options"|"outdated","correct":"A"|"B"|"C"|"D"|"", "confidence":95,"issueNote":"exact reason why wrong (empty if old_correct)","explanation":"• Direct verified answer proof\\n• Same-topic exam-repeated key point 1\\n• Same-topic exam-repeated key point 2"}]`;

  const payloadText = suspects
    .map((s, i) => {
      const o = s.options || {};
      return `idx:${i}
Q: ${s.text}
A) ${o.A || ""} | B) ${o.B || ""} | C) ${o.C || ""} | D) ${o.D || ""}
Saved Key: ${s.oldCorrect} (${o[s.oldCorrect] || ""})
Blind Pass-1 Result: status=${s.firstStatus}, aiAns=${s.firstAiAns || "none"}, note=${s.firstAnalysis || ""}`;
    })
    .join("\n---\n");

  const usrPrompt = `Do a strict 2nd-time deep re-analysis ONLY on these ${suspects.length} flagged questions. Judge purely on verified facts with ZERO false alarms!

${payloadText}`;

  return { sysPrompt, usrPrompt };
};

/* =========================================================
   4. STUDIO AUDIT + EXAM NOTES WRITER (UP TO 4 PARALLEL + 5th SPARE)
========================================================= */
window.generateMissingPyqExplanations = async function (mode = "audit_and_exp") {
  if (!pyqStudio || !pyqStudio.questions.length) return;
  syncPyqStudioFormFields();

  if (mode === "all") mode = "audit_and_exp";
  if (mode === "missing") mode = "exp_only";

  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    showToast("Set up your ⚙️ API Key in the Photo → AI tab first!", "warn");
    return;
  }

  const targetIndices = [];
  pyqStudio.questions.forEach((q, idx) => {
    if (mode === "exp_only") {
      if (!q.explanation || !q.explanation.trim()) targetIndices.push(idx);
    } else {
      targetIndices.push(idx);
    }
  });

  if (!targetIndices.length) {
    showToast("All questions already have exam notes!", "success");
    return;
  }

  const lang = pyqStudio.expLang || "Hindi";
  const modelPref = pyqStudio.expModelPref || "smart";
  const statusEl = document.getElementById("ps-exp-status");
  const btnAll = document.getElementById("btn-ps-fill-exp");
  if (btnAll) btnAll.disabled = true;
  if (statusEl) statusEl.classList.remove("hidden");

  const startedMs = Date.now();
  let statusText =
    mode === "exp_only"
      ? "✨ Testbook-style Exam Notes ban rahe hain..."
      : "🛡️ Pass 1/2: Blind Audit shuru ho raha hai...";
  let lastUsedModel = "";

  if (statusEl) {
    statusEl.innerHTML = `<div class="chip" style="width:100%;text-align:center;"><span id="ps-exp-live-msg"></span> (<span id="ps-exp-live-sec">0</span>s)</div>`;
  }
  const updateLiveBanner = () => {
    const sec = Math.floor((Date.now() - startedMs) / 1000);
    const mEl = document.getElementById("ps-exp-live-msg");
    const sEl = document.getElementById("ps-exp-live-sec");
    if (mEl && sEl) {
      mEl.textContent = statusText;
      sEl.textContent = String(sec);
    }
  };
  updateLiveBanner();
  const liveClock = setInterval(updateLiveBanner, 1000);

  let checkedTotal = 0;
  let expAddedTotal = 0;
  const suspects = [];

  try {
    await getLiveGeminiModels(apiKeys);
    const allItems = targetIndices.map((qIdx) => ({ idx: qIdx, q: pyqStudio.questions[qIdx] }));
    const concurrency = Math.min(apiKeys.length, 4);

    if (mode === "exp_only") {
      const expBatches = cbtBuildAdaptiveBatches(
        allItems,
        (x) => (x.q.text || "").length + JSON.stringify(x.q.options || {}).length + 80,
        9000,
        20
      );
      const streamCounts = new Array(expBatches.length).fill(0);

      const expBatchRes = await cbtRunParallelBatches({
        batches: expBatches,
        concurrency,
        paceMs: cbtP2GetPaceMs(apiKeys, true),
        shouldAbort: () => !pyqStudio,
        bisectBatchFn: true,
        processBatch: async (batchItems, bIdx, wIdx) => {
          const { sysPrompt, usrPrompt } = buildPyqShortLineOnlyPrompts(lang, batchItems);
          const resObj = await callGeminiTextJsonBatch(
            apiKeys,
            sysPrompt,
            usrPrompt,
            modelPref,
            (model, tag) => {
              const est = Math.min(targetIndices.length, Math.max(checkedTotal, streamCounts.reduce((a, b) => a + b, 0)));
              statusText = `✨ Notes (${model} ${tag}) • ${est}/${targetIndices.length}`;
              updateLiveBanner();
            },
            wIdx,
            {
              useJudgeTier: false,
              preferLite: false,
              responseSchema: CBT_AI_SCHEMAS.shortLineOnly,
              thinkingLevel: "LOW",
              thinkingBudget: 1024,
              maxOutputTokens: 65536,
              timeoutMs: 35000,
              stream: true,
              onStreamProgress: (cnt, model) => {
                streamCounts[bIdx] = Math.min(batchItems.length, cnt);
                const est = Math.min(targetIndices.length, Math.max(checkedTotal, streamCounts.reduce((a, b) => a + b, 0)));
                statusText = `✨ ${model} • ${est}/${targetIndices.length} Exam Notes...`;
                updateLiveBanner();
              }
            }
          );
          lastUsedModel = resObj.usedModel || lastUsedModel;
          const byIdx = new Map(batchItems.map((x) => [x.idx, x]));
          resObj.items.forEach((item, pos) => {
            let idxNum = item.idx !== undefined && item.idx !== null ? parseInt(item.idx, 10) : NaN;
            if (isNaN(idxNum) && pos < batchItems.length) idxNum = batchItems[pos].idx;
            if (!byIdx.has(idxNum) || !pyqStudio || !pyqStudio.questions[idxNum]) return;
            const expText = String(item.explanation || item.trick || item.exp || "").trim();
            if (expText) {
              pyqStudio.questions[idxNum].explanation = expText;
              expAddedTotal++;
            }
            checkedTotal++;
          });
          streamCounts[bIdx] = batchItems.length;
        }
      });

      const totalSec = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
      haptic(22);
      if (expBatchRes.failedItems && expBatchRes.failedItems.length > 0) {
        showToast(`⚠️ Generated ${expAddedTotal} exam notes; ${expBatchRes.failedItems.length} paused — tap again to finish.`, "warn");
      } else {
        showToast(`✨ ${expAddedTotal} Exam Notes ready (${totalSec}s via ${lastUsedModel || "Gemini"})!`, "success");
      }
      renderPyqUploadStudio();
      return;
    }

    // PASS 1: TRUE BLIND SCAN (15 Qs / batch, up to 4 Parallel Workers, Live Stream Counter)
    const p1Batches = cbtBuildAdaptiveBatches(
      allItems,
      (x) => (x.q.text || "").length + JSON.stringify(x.q.options || {}).length + 80,
      7500,
      15
    );
    const streamCounts = new Array(p1Batches.length).fill(0);
    const { sysPrompt } = buildPyqBlindVerifyPrompts(lang, mode);
    const p1ThinkLvl = mode === "audit_only" ? "LOW" : "MEDIUM";

    const p1BatchRes = await cbtRunParallelBatches({
      batches: p1Batches,
      concurrency,
      paceMs: cbtP2GetPaceMs(apiKeys, mode === "audit_only"),
      shouldAbort: () => !pyqStudio,
      bisectBatchFn: true,
      processBatch: async (batchItems, bIdx, wIdx) => {
        const usrPrompt = buildPyqBlindVerifyUserPrompt(batchItems, mode);
        const resObj = await callGeminiTextJsonBatch(
          apiKeys,
          sysPrompt,
          usrPrompt,
          modelPref,
          (model, tag) => {
            const est = Math.min(targetIndices.length, Math.max(checkedTotal, streamCounts.reduce((a, b) => a + b, 0)));
            statusText = `🛡️ Pass 1 (${model} ${tag}) • ${est}/${targetIndices.length} Qs`;
            updateLiveBanner();
          },
          wIdx,
          {
            useJudgeTier: false,
            responseSchema: CBT_AI_SCHEMAS.pass1Audit,
            thinkingLevel: p1ThinkLvl,
            thinkingBudget: p1ThinkLvl === "LOW" ? 1024 : 2048,
            maxOutputTokens: 65536,
            timeoutMs: 35000,
            stream: true,
            onStreamProgress: (cnt, model) => {
              streamCounts[bIdx] = Math.min(batchItems.length, cnt);
              const est = Math.min(targetIndices.length, Math.max(checkedTotal, streamCounts.reduce((a, b) => a + b, 0)));
              statusText = `🛡️ Pass 1 (${model}) • ${est}/${targetIndices.length} Qs checked...`;
              updateLiveBanner();
            }
          }
        );

        lastUsedModel = resObj.usedModel || lastUsedModel;
        const studioHandled = new Set();
        resObj.items.forEach((item, pos) => {
          let idxNum = item.idx !== undefined && item.idx !== null ? parseInt(item.idx, 10) : NaN;
          if (isNaN(idxNum) && pos < batchItems.length) idxNum = batchItems[pos].idx;
          if (isNaN(idxNum) || studioHandled.has(idxNum) || !pyqStudio || !pyqStudio.questions[idxNum]) return;
          studioHandled.add(idxNum);

          const q = pyqStudio.questions[idxNum];
          const stFlag = String(item.status || "ok").trim().toLowerCase();
          const aiAns = String(item.correct || item.answer || item.ans || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
          const expText = String(item.explanation || item.trick || item.exp || "").trim();
          const whyWrongText = String(item.whyWrong || item.analysis || "").trim();
          const confNum = item.confidence !== undefined && item.confidence !== null ? parseInt(item.confidence, 10) : 90;

          checkedTotal++;
          const isFault = ["bad_question", "bad_options", "outdated"].includes(stFlag) && confNum >= 70;
          const needsWeb = stFlag === "verify_web";
          const isMismatch = !aiAns || aiAns !== q.correct;
          const isLowConf = confNum < 78;

          if (isFault || needsWeb || isMismatch || isLowConf) {
            suspects.push({
              qIdx: idxNum,
              text: q.text,
              options: q.options,
              oldCorrect: q.correct,
              firstStatus: needsWeb ? "verify_web" : isFault ? stFlag : isLowConf && !isMismatch ? "low_confidence" : "mismatch",
              firstAiAns: aiAns,
              firstAnalysis: whyWrongText || expText,
              firstExp: expText
            });
          } else {
            delete q._aiMismatch;
            q._aiVerified = true;
            if (mode === "audit_and_exp" && expText && (!q.explanation || !q.explanation.trim())) {
              q.explanation = expText;
              expAddedTotal++;
            }
          }
        });
        streamCounts[bIdx] = batchItems.length;
      }
    });

    // PASS 2: CHIEF-EXAMINER JUDGE ONLY ON FLAGGED Qs
    let confirmedIssues = 0;
    let clearedFalseAlarms = 0;
    let studioPass2Skipped = 0;
    let sawWebGrounded = false;

    if (suspects.length > 0 && pyqStudio) {
      statusText = `⚖️ Pass 1 done (${suspects.length} flagged) • Pass 2 Judge shuru...`;
      updateLiveBanner();

      const judgeBatches = cbtBuildAdaptiveBatches(suspects, (s) => (s.text || "").length + 260, 5500, 6);
      let judgedCount = 0;

      await cbtRunParallelBatches({
        batches: judgeBatches,
        concurrency: Math.min(apiKeys.length, judgeBatches.length, 4),
        paceMs: cbtP2GetPaceMs(apiKeys, false),
        shouldAbort: () => !pyqStudio,
        bisectBatchFn: true,
        processBatch: async (jChunk, jbIdx, wIdx) => {
          const { sysPrompt: jSys, usrPrompt: jUsr } = buildPyqStrictJudgePrompts(lang, jChunk);
          try {
            const jRes = await callGeminiTextJsonBatch(
              apiKeys,
              jSys,
              jUsr,
              modelPref,
              (model, tag) => {
                statusText = `⚖️ Pass 2 Judge (${model} ${tag}) • ${judgedCount}/${suspects.length} flagged Qs`;
                updateLiveBanner();
              },
              wIdx,
              {
                useJudgeTier: true,
                useGoogleSearch: false,
                responseSchema: CBT_AI_SCHEMAS.pass2Judge,
                thinkingLevel: "HIGH",
                thinkingBudget: 8192,
                maxOutputTokens: 65536,
                timeoutMs: 40000,
                stream: true
              }
            );
            if (cbtP2IsWebGrounded(jRes)) sawWebGrounded = true;

            jRes.items.forEach((jItem, pos) => {
              const localI = jItem.idx !== undefined && jItem.idx !== null ? parseInt(jItem.idx, 10) : pos;
              const sup = jChunk[localI] || jChunk[pos];
              if (!sup || !pyqStudio || !pyqStudio.questions[sup.qIdx]) return;

              judgedCount++;
              const q = pyqStudio.questions[sup.qIdx];
              const verdict = String(jItem.verdict || "").trim().toLowerCase();
              const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
              const jExp = String(jItem.explanation || "").trim();
              const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
              const jConf = jItem.confidence !== undefined && jItem.confidence !== null ? parseInt(jItem.confidence, 10) : 95;

              if (verdict === "old_correct" || jConf < 90 || (verdict === "ai_correct" && jAns === q.correct)) {
                delete q._aiMismatch;
                q._aiVerified = true;
                if (mode === "audit_and_exp" && jExp && (!q.explanation || !q.explanation.trim())) {
                  q.explanation = jExp;
                  expAddedTotal++;
                }
                clearedFalseAlarms++;
              } else if (["bad_question", "bad_options", "outdated"].includes(verdict)) {
                q._aiMismatch = {
                  issueType: verdict,
                  aiCorrect: ["A", "B", "C", "D"].includes(jAns) ? jAns : "",
                  aiExp: jExp,
                  issueNote: jNote || jExp,
                  sources: jRes.groundingSources || []
                };
                q._aiVerified = false;
                confirmedIssues++;
              } else if (["A", "B", "C", "D"].includes(jAns) && jAns !== q.correct) {
                q._aiMismatch = {
                  issueType: "wrong_answer",
                  aiCorrect: jAns,
                  aiExp: jExp || sup.firstExp,
                  issueNote: jNote,
                  sources: jRes.groundingSources || []
                };
                q._aiVerified = false;
                confirmedIssues++;
              } else {
                delete q._aiMismatch;
                q._aiVerified = true;
              }
            });
          } catch (jErr) {
            console.warn("Studio Pass-2 Judge skipped batch:", jErr);
            studioPass2Skipped += jChunk.length;
            showToast(`⚠️ Pass 2 paused (${jChunk.length} Qs pending) — retry in 15s.`, "warn");
          }
        }
      });
    }

    const totalSec = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
    const stSkippedCount = (p1BatchRes && p1BatchRes.failedItems ? p1BatchRes.failedItems.length : 0) + studioPass2Skipped;
    const modeTag = sawWebGrounded ? "🌐 Web" : `🧠 ${lastUsedModel || "AI"}`;
    haptic(22);

    if (stSkippedCount > 0) {
      showToast(`⚠️ Partial Check: ${checkedTotal}/${targetIndices.length} Qs verified (${stSkippedCount} remaining).`, "warn");
    } else if (confirmedIssues > 0) {
      showToast(
        `🚨 ${modeTag}: ${confirmedIssues} Confirmed Issues!${clearedFalseAlarms ? ` (${clearedFalseAlarms} false alarms cleared)` : ""} • ${totalSec}s`,
        "warn"
      );
    } else {
      showToast(
        `✅ ${modeTag}: All ${checkedTotal} Qs Verified Correct!${clearedFalseAlarms ? ` (${clearedFalseAlarms} flagged cleared)` : ""}${expAddedTotal ? ` (+${expAddedTotal} Exam Notes)` : ""} • ${totalSec}s`,
        "success"
      );
    }
    renderPyqUploadStudio();
  } catch (err) {
    console.error(err);
    if (checkedTotal > 0) {
      showToast(`✓ Checked ${checkedTotal} Qs! Tap retry for the remaining items.`, "warn");
      renderPyqUploadStudio();
    } else {
      if (statusEl) statusEl.innerHTML = `<div class="bulk-error-box">${esc(err.message || "AI request failed.")}</div>`;
      if (btnAll) btnAll.disabled = false;
      showToast(err.message || "Verification failed.", "warn");
    }
  } finally {
    clearInterval(liveClock);
  }
};

/* =========================================================
   5. BULK AI AUDIT SCANNER + RESUME + RE-VERIFY (UP TO 4 PARALLEL + 5th SPARE)
========================================================= */
window.runPyqBulkAuditScan = async function () {
  const st = pyqAuditState;
  if (!st || st.running) return;

  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    showToast("Save your ⚙️ Gemini API Key in PYQ Studio → Photo / PDF AI first!", "warn");
    return;
  }

  const picked = st.chapters.filter((m) => st.selectedIds[m.id]);
  if (!picked.length) {
    showToast("Select at least 1 chapter!", "warn");
    return;
  }

  const mode = st.auditMode || "audit_and_exp";
  st.running = true;
  st.abortRequested = false;
  st.scannedDone = false;
  st.scannedChaptersCount = 0;
  st.scannedQsCount = 0;
  st.clearedFalseAlarms = 0;
  st.totalTargetQs = picked.reduce((s, m) => s + (m.totalQ || 0), 0);
  st.loadedBanks = {};
  st.expFilledByChapter = {};
  st.dirtyEditedChapters = {};
  st.lastError = "";
  st.pendingPass1Work = [];
  st.pendingPass2Suspects = [];
  st.mismatches = [];

  renderPyqBulkAuditScreen();

  const startedMs = Date.now();
  let statusText = "⏳ Loading chapters from cloud...";
  let progressPct = 4;

  const updateBanner = () => {
    const sec = Math.floor((Date.now() - startedMs) / 1000);
    const el = document.getElementById("audit-live-banner");
    if (el) el.textContent = `${statusText} (${sec}s)`;
    const bar = document.getElementById("audit-prog-bar");
    if (bar) bar.style.width = `${Math.max(4, Math.min(100, progressPct))}%`;
  };
  updateBanner();
  const liveClock = setInterval(updateBanner, 1000);

  const concurrency = Math.min(apiKeys.length, 4);
  const pass1Suspects = [];

  try {
    await Promise.all([
      getLiveGeminiModels(apiKeys),
      ...picked.map(async (meta) => {
        const origQs = await fetchPyqQuestions(meta.id, false);
        if (origQs.length) {
          st.loadedBanks[meta.id] = origQs.map((q) => ({ ...q, options: { ...(q.options || {}) } }));
        }
      })
    ]);

    const flatWork = [];
    picked.forEach((meta) => {
      const bank = st.loadedBanks[meta.id];
      if (!bank) return;
      bank.forEach((q, qIdx) => {
        if (mode === "exp_only" && q.explanation && q.explanation.trim()) return;
        flatWork.push({ idx: flatWork.length, pyqId: meta.id, chapterTitle: meta.title, qIdx, q });
      });
    });

    st.totalTargetQs = flatWork.length;
    if (!flatWork.length) {
      st.scannedDone = true;
      showToast("All selected questions already have exam notes!", "success");
      return;
    }

    if (mode === "exp_only") {
      const expBatches = cbtBuildAdaptiveBatches(
        flatWork,
        (x) => (x.q.text || "").length + JSON.stringify(x.q.options || {}).length + 80,
        9000,
        20
      );
      const streamCounts = new Array(expBatches.length).fill(0);

      const blkExpRes = await cbtRunParallelBatches({
        batches: expBatches,
        concurrency,
        paceMs: cbtP2GetPaceMs(apiKeys, true),
        shouldAbort: () => !pyqAuditState || st.abortRequested,
        bisectBatchFn: true,
        processBatch: async (batchItems, bIdx, wIdx) => {
          const { sysPrompt, usrPrompt } = buildPyqShortLineOnlyPrompts(st.lang, batchItems);
          const resObj = await callGeminiTextJsonBatch(
            apiKeys,
            sysPrompt,
            usrPrompt,
            st.modelPref,
            (model, tag) => {
              const est = Math.min(st.totalTargetQs, Math.max(st.scannedQsCount, streamCounts.reduce((a, b) => a + b, 0)));
              statusText = `✨ Notes (${model} ${tag}) • ${est}/${st.totalTargetQs} Qs`;
              updateBanner();
            },
            wIdx,
            {
              useJudgeTier: false,
              preferLite: false,
              responseSchema: CBT_AI_SCHEMAS.shortLineOnly,
              thinkingLevel: "LOW",
              thinkingBudget: 1024,
              maxOutputTokens: 65536,
              timeoutMs: 35000,
              stream: true,
              onStreamProgress: (cnt, model) => {
                streamCounts[bIdx] = Math.min(batchItems.length, cnt);
                const est = Math.min(st.totalTargetQs, Math.max(st.scannedQsCount, streamCounts.reduce((a, b) => a + b, 0)));
                progressPct = Math.round((est / Math.max(1, st.totalTargetQs)) * 96);
                statusText = `✨ ${model} • ${est}/${st.totalTargetQs} Exam Notes...`;
                updateBanner();
              }
            }
          );
          st.usedModel = resObj.usedModel || st.usedModel;
          const byGlobalIdx = new Map(batchItems.map((x) => [x.idx, x]));
          const handled = new Set();
          resObj.items.forEach((item, pos) => {
            const idxNum = item.idx !== undefined && item.idx !== null ? parseInt(item.idx, 10) : NaN;
            const work = byGlobalIdx.get(idxNum) || batchItems[pos];
            if (!work || handled.has(work.idx)) return;
            handled.add(work.idx);
            const expText = String(item.explanation || item.trick || item.exp || "").trim();
            if (expText) {
              work.q.explanation = expText;
              st.expFilledByChapter[work.pyqId] = (st.expFilledByChapter[work.pyqId] || 0) + 1;
            }
            st.scannedQsCount++;
          });
          batchItems.forEach((w) => {
            if (!handled.has(w.idx)) st.pendingPass1Work.push(w);
          });
          streamCounts[bIdx] = batchItems.length;
          progressPct = Math.round((st.scannedQsCount / Math.max(1, st.totalTargetQs)) * 98);
          updateBanner();
        }
      });

      st.scannedChaptersCount = picked.length;
      st.scannedDone = true;
      if (blkExpRes.failedItems && blkExpRes.failedItems.length > 0) {
        st.pendingPass1Work.push(...blkExpRes.failedItems);
      }
      const totalExp = Object.values(st.expFilledByChapter).reduce((a, b) => a + b, 0);
      if (st.pendingPass1Work.length > 0) {
        st.lastError = `Generated notes for ${st.scannedQsCount}/${st.totalTargetQs} Qs (${st.pendingPass1Work.length} remaining).`;
        showToast(`⚠️ Generated ${totalExp} exam notes; ${st.pendingPass1Work.length} remaining!`, "warn");
      } else {
        showToast(`✨ ${totalExp} Exam Notes ready (${st.usedModel || "Gemini"})! Tap Cloud Save below.`, "success");
      }
      return;
    }

    // PASS 1: TRUE BLIND SCAN (15 Qs / batch, up to 4 Parallel Workers, Live Stream Counter)
    const p1Batches = cbtBuildAdaptiveBatches(
      flatWork,
      (x) => (x.q.text || "").length + JSON.stringify(x.q.options || {}).length + 80,
      7500,
      15
    );
    const streamCounts = new Array(p1Batches.length).fill(0);
    const { sysPrompt } = buildPyqBlindVerifyPrompts(st.lang, mode);
    const p1ThinkLvl = mode === "audit_only" ? "LOW" : "MEDIUM";

    const blkP1Res = await cbtRunParallelBatches({
      batches: p1Batches,
      concurrency,
      paceMs: cbtP2GetPaceMs(apiKeys, mode === "audit_only"),
      shouldAbort: () => !pyqAuditState || st.abortRequested,
      bisectBatchFn: true,
      processBatch: async (batchItems, bIdx, wIdx) => {
        const usrPrompt = buildPyqBlindVerifyUserPrompt(batchItems, mode);
        const resObj = await callGeminiTextJsonBatch(
          apiKeys,
          sysPrompt,
          usrPrompt,
          st.modelPref,
          (model, tag) => {
            const est = Math.min(st.totalTargetQs, Math.max(st.scannedQsCount, streamCounts.reduce((a, b) => a + b, 0)));
            statusText = `🛡️ Pass 1 (${model} ${tag}) • ${est}/${st.totalTargetQs} Qs`;
            updateBanner();
          },
          wIdx,
          {
            useJudgeTier: false,
            responseSchema: CBT_AI_SCHEMAS.pass1Audit,
            thinkingLevel: p1ThinkLvl,
            thinkingBudget: p1ThinkLvl === "LOW" ? 1024 : 2048,
            maxOutputTokens: 65536,
            timeoutMs: 35000,
            stream: true,
            onStreamProgress: (cnt, model) => {
              streamCounts[bIdx] = Math.min(batchItems.length, cnt);
              const est = Math.min(st.totalTargetQs, Math.max(st.scannedQsCount, streamCounts.reduce((a, b) => a + b, 0)));
              progressPct = Math.round((est / Math.max(1, st.totalTargetQs)) * 74);
              statusText = `🛡️ Pass 1 (${model}) • ${est}/${st.totalTargetQs} Qs checking...`;
              updateBanner();
            }
          }
        );

        st.usedModel = resObj.usedModel || st.usedModel;
        const byGlobalIdx = new Map(batchItems.map((x) => [x.idx, x]));
        const handledSet = new Set();

        resObj.items.forEach((item, pos) => {
          const idxNum = item.idx !== undefined && item.idx !== null ? parseInt(item.idx, 10) : NaN;
          const work = byGlobalIdx.get(idxNum) || batchItems[pos];
          if (!work || handledSet.has(work.idx)) return;
          handledSet.add(work.idx);

          const q = work.q;
          const stFlag = String(item.status || "ok").trim().toLowerCase();
          const aiAns = String(item.correct || item.answer || item.ans || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
          const expText = String(item.explanation || item.trick || item.exp || "").trim();
          const whyWrongText = String(item.whyWrong || item.analysis || "").trim();
          const confNum = item.confidence !== undefined && item.confidence !== null ? parseInt(item.confidence, 10) : 90;

          st.scannedQsCount++;
          const isFault = ["bad_question", "bad_options", "outdated"].includes(stFlag) && confNum >= 70;
          const needsWeb = stFlag === "verify_web";
          const isMismatch = !aiAns || aiAns !== q.correct;
          const isLowConf = confNum < 78;

          if (isFault || needsWeb || isMismatch || isLowConf) {
            pass1Suspects.push({
              uid: `${work.pyqId}_${work.qIdx}`,
              pyqId: work.pyqId,
              chapterTitle: work.chapterTitle,
              qIndex: work.qIdx,
              qId: q.id,
              text: q.text,
              options: q.options,
              oldCorrect: q.correct,
              firstStatus: needsWeb ? "verify_web" : isFault ? stFlag : isLowConf && !isMismatch ? "low_confidence" : "mismatch",
              firstAiAns: aiAns,
              firstAnalysis: whyWrongText || expText,
              firstExp: expText
            });
          } else if (mode === "audit_and_exp" && expText && (!q.explanation || !q.explanation.trim())) {
            q.explanation = expText;
            st.expFilledByChapter[work.pyqId] = (st.expFilledByChapter[work.pyqId] || 0) + 1;
          }
        });

        batchItems.forEach((w) => {
          if (!handledSet.has(w.idx)) st.pendingPass1Work.push(w);
        });
        streamCounts[bIdx] = batchItems.length;
        progressPct = Math.round((st.scannedQsCount / Math.max(1, st.totalTargetQs)) * 75);
        updateBanner();
      }
    });

    st.scannedChaptersCount = picked.length;
    if (blkP1Res.failedItems && blkP1Res.failedItems.length > 0) {
      st.pendingPass1Work.push(...blkP1Res.failedItems);
    }
    if (st.pendingPass1Work.length > 0) {
      st.lastError = `Pass 1 checked ${st.scannedQsCount}/${st.totalTargetQs} Qs (${st.pendingPass1Work.length} remaining). Tap 'Resume Remaining' below.`;
    }

    // PASS 2: CHIEF-EXAMINER JUDGE ONLY ON FLAGGED Qs
    let sawWebGrounded = false;
    if (pass1Suspects.length > 0 && pyqAuditState && !st.abortRequested) {
      statusText = `⚖️ Pass 1 done (${pass1Suspects.length} flagged) • Pass 2 Judge shuru...`;
      updateBanner();

      const judgeBatches = cbtBuildAdaptiveBatches(pass1Suspects, (s) => (s.text || "").length + 260, 5500, 6);
      let judgedSoFar = 0;

      await cbtRunParallelBatches({
        batches: judgeBatches,
        concurrency: Math.min(apiKeys.length, judgeBatches.length, 4),
        paceMs: cbtP2GetPaceMs(apiKeys, false),
        shouldAbort: () => !pyqAuditState || st.abortRequested,
        bisectBatchFn: true,
        processBatch: async (jChunk, jbIdx, wIdx) => {
          const { sysPrompt: jSys, usrPrompt: jUsr } = buildPyqStrictJudgePrompts(st.lang, jChunk);
          try {
            const jRes = await callGeminiTextJsonBatch(
              apiKeys,
              jSys,
              jUsr,
              st.modelPref,
              (model, tag) => {
                statusText = `⚖️ Pass 2 Judge (${model} ${tag}) • ${judgedSoFar}/${pass1Suspects.length} flagged Qs`;
                updateBanner();
              },
              wIdx,
              {
                useJudgeTier: true,
                useGoogleSearch: false,
                responseSchema: CBT_AI_SCHEMAS.pass2Judge,
                thinkingLevel: "HIGH",
                thinkingBudget: 8192,
                maxOutputTokens: 65536,
                timeoutMs: 40000,
                stream: true
              }
            );
            if (cbtP2IsWebGrounded(jRes)) sawWebGrounded = true;

            jRes.items.forEach((jItem, pos) => {
              const localI = jItem.idx !== undefined && jItem.idx !== null ? parseInt(jItem.idx, 10) : pos;
              const sup = jChunk[localI] || jChunk[pos];
              if (!sup) return;

              judgedSoFar++;
              const verdict = String(jItem.verdict || "").trim().toLowerCase();
              const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
              const jExp = String(jItem.explanation || "").trim();
              const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
              const jConf = jItem.confidence !== undefined && jItem.confidence !== null ? parseInt(jItem.confidence, 10) : 95;

              if (verdict === "old_correct" || jConf < 90 || (verdict === "ai_correct" && jAns === sup.oldCorrect)) {
                st.clearedFalseAlarms++;
                const bank = st.loadedBanks[sup.pyqId];
                const qRef = bank && bank[sup.qIndex];
                if (mode === "audit_and_exp" && qRef && jExp && (!qRef.explanation || !qRef.explanation.trim())) {
                  qRef.explanation = jExp;
                  st.expFilledByChapter[sup.pyqId] = (st.expFilledByChapter[sup.pyqId] || 0) + 1;
                }
              } else if (["bad_question", "bad_options", "outdated"].includes(verdict)) {
                st.mismatches.push({
                  uid: sup.uid,
                  pyqId: sup.pyqId,
                  chapterTitle: sup.chapterTitle,
                  qIndex: sup.qIndex,
                  qId: sup.qId,
                  text: sup.text,
                  options: sup.options,
                  oldCorrect: sup.oldCorrect,
                  issueType: verdict,
                  issueNote: jNote || jExp,
                  aiCorrect: ["A", "B", "C", "D"].includes(jAns) ? jAns : "",
                  aiExp: jExp,
                  sources: jRes.groundingSources || [],
                  chosenAction: "keep"
                });
              } else if (["A", "B", "C", "D"].includes(jAns) && jAns !== sup.oldCorrect) {
                st.mismatches.push({
                  uid: sup.uid,
                  pyqId: sup.pyqId,
                  chapterTitle: sup.chapterTitle,
                  qIndex: sup.qIndex,
                  qId: sup.qId,
                  text: sup.text,
                  options: sup.options,
                  oldCorrect: sup.oldCorrect,
                  issueType: "wrong_answer",
                  issueNote: jNote,
                  aiCorrect: jAns,
                  aiExp: jExp || sup.firstExp,
                  sources: jRes.groundingSources || [],
                  chosenAction: "ai"
                });
              }
            });
          } catch (jErr) {
            console.warn("Bulk Pass-2 Judge skipped batch:", jErr);
            st.pendingPass2Suspects.push(...jChunk);
            st.lastError = "Pass 2 Judge paused: " + ((jErr && jErr.message) || "limit") + " — tap 'Retry Pass 2 Only' below.";
          }

          progressPct = Math.min(99, 75 + Math.round((judgedSoFar / Math.max(1, pass1Suspects.length)) * 24));
          updateBanner();
        }
      });
    }

    st.scannedDone = true;
    progressPct = 100;
    const totalSec = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
    const viaLbl = sawWebGrounded ? "🌐 Web" : `🧠 ${st.usedModel || "AI"}`;
    haptic(25);

    if (st.pendingPass2Suspects && st.pendingPass2Suspects.length > 0) {
      showToast(`⏸️ Pass 2 Pending: ${st.pendingPass2Suspects.length} Qs remaining (tap 'Retry Pass 2 Only' in 15s).`, "warn");
    } else if (st.mismatches.length > 0) {
      showToast(
        `🚨 ${viaLbl}: ${st.mismatches.length} Confirmed Issues!${st.clearedFalseAlarms ? ` (${st.clearedFalseAlarms} false alarms cleared)` : ""} • ${totalSec}s`,
        "warn"
      );
    } else {
      showToast(
        `✅ ${viaLbl}: All ${st.scannedQsCount} Qs Verified 100% Correct!${st.clearedFalseAlarms ? ` (${st.clearedFalseAlarms} false alarms cleared)` : ""} • ${totalSec}s`,
        "success"
      );
    }
  } catch (err) {
    console.error(err);
    st.lastError = (err && err.message) || "Network or rate-limit issue during AI Audit.";
    st.scannedDone = st.scannedQsCount > 0;
    showToast(
      st.mismatches.length > 0
        ? `Audit paused, but ${st.mismatches.length} verified issues are saved safely.`
        : st.lastError,
      "warn"
    );
  } finally {
    clearInterval(liveClock);
    if (pyqAuditState) {
      pyqAuditState.running = false;
      renderPyqBulkAuditScreen();
    }
  }
};

/* --- RESUME PASS 1 --- */
window.resumePendingBulkPass1 = async function () {
  const st = pyqAuditState;
  if (!st || st.running || !Array.isArray(st.pendingPass1Work) || !st.pendingPass1Work.length) return;

  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    showToast("No API key found!", "warn");
    return;
  }

  if (typeof aiModelKeyCooldown !== "undefined") aiModelKeyCooldown = {};
  const workQueue = st.pendingPass1Work.slice();
  st.pendingPass1Work = [];
  st.lastError = "";
  const mode = st.auditMode || "audit_and_exp";
  const concurrency = Math.min(apiKeys.length, 4);

  setLoading(true, `🔄 Resuming ${workQueue.length} remaining questions...`);
  const pass1Suspects = [];
  try {
    if (mode === "exp_only") {
      const batches = cbtBuildAdaptiveBatches(
        workQueue,
        (x) => (x.q.text || "").length + JSON.stringify(x.q.options || {}).length + 80,
        9000,
        20
      );
      const res = await cbtRunParallelBatches({
        batches,
        concurrency,
        paceMs: cbtP2GetPaceMs(apiKeys, true),
        bisectBatchFn: true,
        processBatch: async (batchItems, bIdx, wIdx) => {
          const { sysPrompt, usrPrompt } = buildPyqShortLineOnlyPrompts(st.lang, batchItems);
          const resObj = await callGeminiTextJsonBatch(apiKeys, sysPrompt, usrPrompt, st.modelPref, null, wIdx, {
            useJudgeTier: false,
            preferLite: false,
            responseSchema: CBT_AI_SCHEMAS.shortLineOnly,
            thinkingLevel: "LOW",
            thinkingBudget: 1024,
            maxOutputTokens: 65536,
            timeoutMs: 35000,
            stream: true
          });
          st.usedModel = resObj.usedModel || st.usedModel;
          const byIdx = new Map(batchItems.map((x) => [x.idx, x]));
          const handled = new Set();
          resObj.items.forEach((item, pos) => {
            const idxNum = item.idx !== undefined && item.idx !== null ? parseInt(item.idx, 10) : NaN;
            const work = byIdx.get(idxNum) || batchItems[pos];
            if (!work || handled.has(work.idx)) return;
            handled.add(work.idx);
            const expText = String(item.explanation || item.trick || item.exp || "").trim();
            if (expText) {
              work.q.explanation = expText;
              st.expFilledByChapter[work.pyqId] = (st.expFilledByChapter[work.pyqId] || 0) + 1;
            }
            st.scannedQsCount++;
          });
          batchItems.forEach((w) => {
            if (!handled.has(w.idx)) st.pendingPass1Work.push(w);
          });
        }
      });
      if (res.failedItems && res.failedItems.length) st.pendingPass1Work.push(...res.failedItems);
      if (st.pendingPass1Work.length) {
        st.lastError = `${st.pendingPass1Work.length} Qs are still remaining.`;
      } else {
        showToast(`✅ All remaining exam notes complete (${st.usedModel || "Gemini"})!`, "success");
      }
      renderPyqBulkAuditScreen();
      return;
    }

    const batches = cbtBuildAdaptiveBatches(
      workQueue,
      (x) => (x.q.text || "").length + JSON.stringify(x.q.options || {}).length + 80,
      7500,
      15
    );
    const { sysPrompt } = buildPyqBlindVerifyPrompts(st.lang, mode);
    const p1ThinkLvl = mode === "audit_only" ? "LOW" : "MEDIUM";

    const p1Res = await cbtRunParallelBatches({
      batches,
      concurrency,
      paceMs: cbtP2GetPaceMs(apiKeys, mode === "audit_only"),
      bisectBatchFn: true,
      processBatch: async (batchItems, bIdx, wIdx) => {
        const usrPrompt = buildPyqBlindVerifyUserPrompt(batchItems, mode);
        const resObj = await callGeminiTextJsonBatch(apiKeys, sysPrompt, usrPrompt, st.modelPref, null, wIdx, {
          useJudgeTier: false,
          responseSchema: CBT_AI_SCHEMAS.pass1Audit,
          thinkingLevel: p1ThinkLvl,
          thinkingBudget: p1ThinkLvl === "LOW" ? 1024 : 2048,
          maxOutputTokens: 65536,
          timeoutMs: 35000,
          stream: true
        });
        st.usedModel = resObj.usedModel || st.usedModel;
        const byIdx = new Map(batchItems.map((x) => [x.idx, x]));
        const resHandled = new Set();
        resObj.items.forEach((item, pos) => {
          const idxNum = item.idx !== undefined && item.idx !== null ? parseInt(item.idx, 10) : NaN;
          const work = byIdx.get(idxNum) || batchItems[pos];
          if (!work || resHandled.has(work.idx)) return;
          resHandled.add(work.idx);

          const q = work.q;
          const stFlag = String(item.status || "ok").trim().toLowerCase();
          const aiAns = String(item.correct || item.answer || item.ans || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
          const expText = String(item.explanation || item.trick || item.exp || "").trim();
          const whyWrongText = String(item.whyWrong || item.analysis || "").trim();
          const confNum = item.confidence !== undefined && item.confidence !== null ? parseInt(item.confidence, 10) : 90;

          st.scannedQsCount++;
          const isFault = ["bad_question", "bad_options", "outdated"].includes(stFlag) && confNum >= 70;
          const needsWeb = stFlag === "verify_web";
          const isMismatch = !aiAns || aiAns !== q.correct;
          const isLowConf = confNum < 78;

          if (isFault || needsWeb || isMismatch || isLowConf) {
            pass1Suspects.push({
              uid: `${work.pyqId}_${work.qIdx}`,
              pyqId: work.pyqId,
              chapterTitle: work.chapterTitle,
              qIndex: work.qIdx,
              qId: q.id,
              text: q.text,
              options: q.options,
              oldCorrect: q.correct,
              firstStatus: needsWeb ? "verify_web" : isFault ? stFlag : isLowConf && !isMismatch ? "low_confidence" : "mismatch",
              firstAiAns: aiAns,
              firstAnalysis: whyWrongText || expText,
              firstExp: expText
            });
          } else if (mode === "audit_and_exp" && expText && (!q.explanation || !q.explanation.trim())) {
            q.explanation = expText;
            st.expFilledByChapter[work.pyqId] = (st.expFilledByChapter[work.pyqId] || 0) + 1;
          }
        });
        batchItems.forEach((w) => {
          if (!resHandled.has(w.idx)) st.pendingPass1Work.push(w);
        });
      }
    });

    if (p1Res.failedItems && p1Res.failedItems.length) st.pendingPass1Work.push(...p1Res.failedItems);
    if (st.pendingPass1Work.length) st.lastError = `${st.pendingPass1Work.length} Qs are still pending.`;
    if (pass1Suspects.length > 0) {
      st.pendingPass2Suspects.push(...pass1Suspects);
      await retryPendingBulkPass2();
      return;
    }
    renderPyqBulkAuditScreen();
  } catch (err) {
    st.pendingPass1Work = workQueue;
    st.lastError = (err && err.message) || "Resume failed.";
    showToast(st.lastError, "warn");
    renderPyqBulkAuditScreen();
  } finally {
    setLoading(false);
  }
};

/* --- RETRY PASS 2 --- */
window.retryPendingBulkPass2 = async function () {
  const st = pyqAuditState;
  if (!st || st.running || !Array.isArray(st.pendingPass2Suspects) || !st.pendingPass2Suspects.length) return;

  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    showToast("No API key found!", "warn");
    return;
  }

  if (typeof aiModelKeyCooldown !== "undefined") aiModelKeyCooldown = {};
  const queue = st.pendingPass2Suspects.slice();
  st.pendingPass2Suspects = [];
  st.lastError = "";
  const mode = st.auditMode || "audit_and_exp";

  setLoading(true, `⚖️ Retrying Pass 2 Judge (${queue.length} Qs)...`);
  try {
    const judgeBatches = cbtBuildAdaptiveBatches(queue, (s) => (s.text || "").length + 260, 5500, 6);
    const existingUids = new Set(st.mismatches.map((x) => x.uid));
    let sawWeb = false;

    await cbtRunParallelBatches({
      batches: judgeBatches,
      concurrency: Math.min(apiKeys.length, judgeBatches.length, 4),
      paceMs: cbtP2GetPaceMs(apiKeys, false),
      bisectBatchFn: true,
      processBatch: async (jChunk, jbIdx, wIdx) => {
        const { sysPrompt: jSys, usrPrompt: jUsr } = buildPyqStrictJudgePrompts(st.lang || "Hindi", jChunk);
        try {
          const jRes = await callGeminiTextJsonBatch(apiKeys, jSys, jUsr, st.modelPref || "smart", null, wIdx, {
            useJudgeTier: true,
            useGoogleSearch: false,
            responseSchema: CBT_AI_SCHEMAS.pass2Judge,
            thinkingLevel: "HIGH",
            thinkingBudget: 8192,
            maxOutputTokens: 65536,
            timeoutMs: 40000,
            stream: true
          });
          st.usedModel = jRes.usedModel || st.usedModel;
          if (cbtP2IsWebGrounded(jRes)) sawWeb = true;

          jRes.items.forEach((jItem, pos) => {
            const localI = jItem.idx !== undefined && jItem.idx !== null ? parseInt(jItem.idx, 10) : pos;
            const sup = jChunk[localI] || jChunk[pos];
            if (!sup) return;

            const verdict = String(jItem.verdict || "").trim().toLowerCase();
            const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
            const jExp = String(jItem.explanation || "").trim();
            const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
            const jConf = jItem.confidence !== undefined && jItem.confidence !== null ? parseInt(jItem.confidence, 10) : 95;

            if (verdict === "old_correct" || jConf < 90 || (verdict === "ai_correct" && jAns === sup.oldCorrect)) {
              st.clearedFalseAlarms = (st.clearedFalseAlarms || 0) + 1;
              const bank = st.loadedBanks[sup.pyqId];
              const qRef = bank && bank[sup.qIndex];
              if (mode === "audit_and_exp" && qRef && jExp && (!qRef.explanation || !qRef.explanation.trim())) {
                qRef.explanation = jExp;
                st.expFilledByChapter[sup.pyqId] = (st.expFilledByChapter[sup.pyqId] || 0) + 1;
              }
            } else if (["bad_question", "bad_options", "outdated"].includes(verdict)) {
              if (!existingUids.has(sup.uid)) {
                existingUids.add(sup.uid);
                st.mismatches.push({
                  uid: sup.uid, pyqId: sup.pyqId, chapterTitle: sup.chapterTitle, qIndex: sup.qIndex, qId: sup.qId,
                  text: sup.text, options: sup.options, oldCorrect: sup.oldCorrect,
                  issueType: verdict, issueNote: jNote || jExp,
                  aiCorrect: ["A", "B", "C", "D"].includes(jAns) ? jAns : "", aiExp: jExp,
                  sources: jRes.groundingSources || [], chosenAction: "keep"
                });
              }
            } else if (["A", "B", "C", "D"].includes(jAns) && jAns !== sup.oldCorrect) {
              if (!existingUids.has(sup.uid)) {
                existingUids.add(sup.uid);
                st.mismatches.push({
                  uid: sup.uid, pyqId: sup.pyqId, chapterTitle: sup.chapterTitle, qIndex: sup.qIndex, qId: sup.qId,
                  text: sup.text, options: sup.options, oldCorrect: sup.oldCorrect,
                  issueType: "wrong_answer", issueNote: jNote,
                  aiCorrect: jAns, aiExp: jExp || sup.firstExp,
                  sources: jRes.groundingSources || [], chosenAction: "ai"
                });
              }
            }
          });
        } catch (jErr) {
          st.pendingPass2Suspects.push(...jChunk);
          st.lastError = "Pass 2 retry paused: " + ((jErr && jErr.message) || "limit");
        }
      }
    });

    const viaLbl = sawWeb ? "🌐 Google Judge" : "🧠 AI Judge";
    haptic(22);
    if (st.pendingPass2Suspects.length > 0) {
      showToast(`⏸️ ${st.pendingPass2Suspects.length} Qs still pending — retry in 15s.`, "warn");
    } else if (st.mismatches.length > 0) {
      showToast(`⚖️ ${viaLbl} (${st.usedModel || "AI"}): ${st.mismatches.length} Confirmed Issues!`, "warn");
    } else {
      showToast(`✅ ${viaLbl} (${st.usedModel || "AI"}): All Questions Verified Correct!`, "success");
    }
    renderPyqBulkAuditScreen();
  } finally {
    setLoading(false);
  }
};

/* =========================================================
   6. HONEST SINGLE-Q DEEP VERIFY
========================================================= */
window.verifySingleStudioQWithGoogle = async function (qIdx) {
  if (!currentUser || currentUser.role !== "admin" || !pyqStudio || !pyqStudio.questions[qIdx]) return;
  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    showToast("Set up your ⚙️ API Key in the Photo → AI tab first!", "warn");
    return;
  }

  const q = pyqStudio.questions[qIdx];
  setLoading(true, `🔎 Deep verifying Q#${qIdx + 1}...`);
  try {
    const sup = {
      qIdx,
      text: q.text,
      options: q.options,
      oldCorrect: q.correct,
      firstStatus: (q._aiMismatch && q._aiMismatch.issueType) || "verify_web",
      firstAiAns: (q._aiMismatch && q._aiMismatch.aiCorrect) || "",
      firstAnalysis: "Admin requested single-question fact-check"
    };
    const { sysPrompt, usrPrompt } = buildPyqStrictJudgePrompts(pyqStudio.expLang || "Hindi", [sup]);
    const jRes = await callGeminiTextJsonBatch(apiKeys, sysPrompt, usrPrompt, "smart", null, -1, {
      useJudgeTier: true,
      useGoogleSearch: true,
      responseSchema: CBT_AI_SCHEMAS.pass2Judge,
      thinkingLevel: "HIGH",
      thinkingBudget: 8192,
      maxOutputTokens: 16384,
      timeoutMs: 40000,
      stream: true
    });

    const jItem = jRes && jRes.items && jRes.items[0];
    if (!jItem) throw new Error("Received an empty verification response.");

    const verdict = String(jItem.verdict || "").trim().toLowerCase();
    const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
    const jExp = String(jItem.explanation || "").trim();
    const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
    const sources = jRes.groundingSources || [];
    const webOk = cbtP2IsWebGrounded(jRes);
    const viaTag = webOk ? "🌐 Google Verified" : "🧠 AI Verified";
    const extraNote = webOk ? (sources.length ? ` (${sources.length} sources)` : "") : " (Free Tier)";

    const jConf = jItem.confidence !== undefined && jItem.confidence !== null ? parseInt(jItem.confidence, 10) : 95;
    if (verdict === "old_correct" || jConf < 90 || (verdict === "ai_correct" && jAns === q.correct)) {
      delete q._aiMismatch;
      q._aiVerified = true;
      if (jExp) q.explanation = jExp;
      haptic(18);
      showToast(`${viaTag} (${jRes.usedModel || "AI"}): Q#${qIdx + 1} Saved Answer (${q.correct}) is CORRECT!${extraNote}`, "success");
    } else if (["bad_question", "bad_options", "outdated"].includes(verdict)) {
      q._aiMismatch = {
        issueType: verdict,
        aiCorrect: ["A", "B", "C", "D"].includes(jAns) ? jAns : "",
        aiExp: jExp,
        issueNote: `${webOk ? "" : "[AI Judge] "}${jNote || jExp}`,
        sources
      };
      q._aiVerified = false;
      haptic(20);
      showToast(`${viaTag}: Issue found in Q#${qIdx + 1} (${verdict})!${extraNote}`, "warn");
    } else if (["A", "B", "C", "D"].includes(jAns) && jAns !== q.correct) {
      q._aiMismatch = {
        issueType: "wrong_answer",
        aiCorrect: jAns,
        aiExp: jExp,
        issueNote: `${webOk ? "" : "[AI Judge] "}${jNote}`,
        sources
      };
      q._aiVerified = false;
      haptic(20);
      showToast(`${viaTag}: Correct answer for Q#${qIdx + 1} is Option ${jAns}!${extraNote}`, "warn");
    }
    savePyqStudioDraft(true);
    renderPyqUploadStudio();
  } catch (err) {
    showToast(err.message || "Verification failed.", "warn");
  } finally {
    setLoading(false);
  }
};

window.verifySingleAuditQWithGoogle = async function (uidVal) {
  if (!currentUser || currentUser.role !== "admin" || !pyqAuditState) return;
  const st = pyqAuditState;
  const mmIdx = st.mismatches.findIndex((x) => x.uid === uidVal);
  if (mmIdx === -1) return;
  const mm = st.mismatches[mmIdx];

  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    showToast("Set up your ⚙️ API Key in PYQ Studio → Photo / PDF AI first!", "warn");
    return;
  }

  setLoading(true, `🔎 Deep verifying Q${mm.qIndex + 1}...`);
  try {
    const sup = {
      text: mm.text,
      options: mm.options,
      oldCorrect: mm.oldCorrect,
      firstStatus: mm.issueType || "verify_web",
      firstAiAns: mm.aiCorrect || "",
      firstAnalysis: mm.issueNote || mm.aiExp || "Admin requested single-question fact-check"
    };
    const { sysPrompt, usrPrompt } = buildPyqStrictJudgePrompts(st.lang || "Hindi", [sup]);
    const jRes = await callGeminiTextJsonBatch(apiKeys, sysPrompt, usrPrompt, "smart", null, -1, {
      useJudgeTier: true,
      useGoogleSearch: true,
      responseSchema: CBT_AI_SCHEMAS.pass2Judge,
      thinkingLevel: "HIGH",
      thinkingBudget: 8192,
      maxOutputTokens: 16384,
      timeoutMs: 40000,
      stream: true
    });

    const jItem = jRes && jRes.items && jRes.items[0];
    if (!jItem) throw new Error("Received an empty verification response.");

    const verdict = String(jItem.verdict || "").trim().toLowerCase();
    const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
    const jExp = String(jItem.explanation || "").trim();
    const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
    const sources = jRes.groundingSources || [];
    const webOk = cbtP2IsWebGrounded(jRes);
    const viaTag = webOk ? "🌐 Google Verified" : "🧠 AI Verified";
    const extraNote = webOk ? (sources.length ? ` (${sources.length} proof links)` : "") : " (Free Tier)";

    const jConf = jItem.confidence !== undefined && jItem.confidence !== null ? parseInt(jItem.confidence, 10) : 95;
    if (verdict === "old_correct" || jConf < 90 || (verdict === "ai_correct" && jAns === mm.oldCorrect)) {
      const bank = st.loadedBanks[mm.pyqId];
      const qRef = bank && bank[mm.qIndex];
      if (qRef && jExp) {
        qRef.explanation = jExp;
        st.dirtyEditedChapters[mm.pyqId] = true;
      }
      st.mismatches.splice(mmIdx, 1);
      st.clearedFalseAlarms = (st.clearedFalseAlarms || 0) + 1;
      haptic(18);
      showToast(`${viaTag} (${jRes.usedModel || "AI"}): Q${mm.qIndex + 1} Saved Answer (${mm.oldCorrect}) is CORRECT — cleared!${extraNote}`, "success");
    } else if (["bad_question", "bad_options", "outdated"].includes(verdict)) {
      st.mismatches[mmIdx] = {
        ...mm,
        issueType: verdict,
        issueNote: `${webOk ? "" : "[AI Judge] "}${jNote || jExp}`,
        aiCorrect: ["A", "B", "C", "D"].includes(jAns) ? jAns : "",
        aiExp: jExp,
        sources,
        chosenAction: "keep"
      };
      haptic(18);
      showToast(`${viaTag}: Confirmed (${verdict})${extraNote}`, "warn");
    } else if (["A", "B", "C", "D"].includes(jAns) && jAns !== mm.oldCorrect) {
      st.mismatches[mmIdx] = {
        ...mm,
        issueType: "wrong_answer",
        issueNote: `${webOk ? "" : "[AI Judge] "}${jNote}`,
        aiCorrect: jAns,
        aiExp: jExp || mm.aiExp,
        sources,
        chosenAction: "ai"
      };
      haptic(18);
      showToast(`${viaTag}: Option ${jAns} is correct${extraNote}`, "success");
    }
    renderPyqBulkAuditScreen();
  } catch (err) {
    showToast(err.message || "Verification failed.", "warn");
  } finally {
    setLoading(false);
  }
};

/* =========================================================
   7. UPGRADED LIVE DIAGNOSTIC (TOP-3 MODELS + ALL KEYS CHECK)
========================================================= */
window.cbtRunLiveModelDiagnostic = async function (outBoxId) {
  const outEl = document.getElementById(outBoxId);
  if (!outEl) return;
  const rawKey = typeof getSharedAiKeyRaw === "function" ? await getSharedAiKeyRaw() : "";
  const apiKeys = typeof parseAiKeysList === "function" ? parseAiKeysList(rawKey) : [];
  if (!apiKeys.length) {
    outEl.innerHTML = `<div class="bulk-error-box" style="margin-top:6px;">Please save at least 1 Gemini API key first!</div>`;
    return;
  }

  if (typeof cbtClearAiHealthCache === "function") cbtClearAiHealthCache();
  outEl.innerHTML = `<div class="chip" style="width:100%;text-align:center;margin-top:6px;">🧪 Testing Top-3 Elite models across ${apiKeys.length} key(s)...</div>`;

  try {
    const info = await getLiveGeminiModels(apiKeys, { force: true });
    const probeList = Array.from(new Set((info.tier1 || []).slice(0, 3)));

    const probeOne = async (model, keyStr) => {
      const t0 = Date.now();
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 14000);
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(keyStr)}`,
          {
            method: "POST",
            signal: ctrl.signal,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: "Reply OK" }] }],
              generationConfig: { maxOutputTokens: 24, thinkingConfig: { thinkingLevel: "LOW", includeThoughts: false } }
            })
          }
        );
        clearTimeout(tid);
        const sec = ((Date.now() - t0) / 1000).toFixed(1);
        if (res.ok) return { model, ok: true, msg: `✅ Live (${sec}s)` };
        const ed = await res.json().catch(() => ({}));
        const shortErr = String((ed.error && ed.error.message) || "").slice(0, 50);
        if (res.status === 503) return { model, ok: false, msg: `🔴 503 Server Busy (${sec}s)` };
        if (res.status === 429) return { model, ok: false, msg: `🟡 429 Quota Limit (${sec}s)` };
        return { model, ok: false, msg: `⚠️ HTTP ${res.status} ${shortErr}` };
      } catch (e) {
        clearTimeout(tid);
        const sec = ((Date.now() - t0) / 1000).toFixed(1);
        return { model, ok: false, msg: e && e.name === "AbortError" ? `🔴 Slow/Stalled (>${sec}s)` : `⚠️ NetErr` };
      }
    };

    const [modelResults, keyValidList] = await Promise.all([
      Promise.all(probeList.map((m) => probeOne(m, apiKeys[0]))),
      Promise.all(
        apiKeys.map(async (k, idx) => {
          const list = await cbtFetchModelsForSingleKey(k).catch(() => []);
          return { idx: idx + 1, ok: list.length > 0 };
        })
      )
    ]);

    const rowsHtml = modelResults
      .map(
        (r) =>
          `<div><b>${escRaw(r.model)}:</b> <span style="color:${r.ok ? "var(--success)" : "var(--danger)"};font-weight:700;">${escRaw(r.msg)}</span></div>`
      )
      .join("");

    const keysBadgeHtml = keyValidList
      .map((kv) => `<span style="margin-right:6px;font-weight:700;color:${kv.ok ? "var(--success)" : "var(--danger)"};">K${kv.idx}${kv.ok ? "✅" : "❌"}</span>`)
      .join("");

    outEl.innerHTML = `
      <div class="vault-ans-box" style="margin-top:7px;font-size:11.5px;line-height:1.55;">
        <div><b>⚡ Engine v4.4:</b> Top-3 Elite Only (${apiKeys.length} ${apiKeys.length > 1 ? "Keys" : "Key"})</div>
        <div><b>🔑 Keys:</b> ${keysBadgeHtml}</div>
        ${rowsHtml}
        <div class="muted" style="font-size:10.5px;margin-top:4px;">Priority: 4-Hydrogen → 3.8-Flash → 3.6-Flash (3-Flash-Preview & Lite removed).</div>
      </div>`;
  } catch (err) {
    outEl.innerHTML = `<div class="bulk-error-box" style="margin-top:6px;">Check failed: ${escRaw((err && err.message) || "Network error")}</div>`;
  }
};

/* =========================================================
   8. UPGRADED INDIAN BULK QUESTION PARSER (parseBulkText)
========================================================= */
const CBT_BULK_OPT_MAP = {
  A: "A", B: "B", C: "C", D: "D",
  a: "A", b: "B", c: "C", d: "D",
  "अ": "A", "ब": "B", "स": "C", "द": "D",
  "क": "A", "ख": "B", "ग": "C", "घ": "D"
};

function cbtMapBulkOptKey(ch) {
  return CBT_BULK_OPT_MAP[String(ch || "").trim()] || "";
}

function cbtFindOrderedOptionMarkers(fullBody) {
  const optRegex = /(?:^|[\n\r\t ])(?:[\(\[]\s*([A-Da-dअबसदकखगघ])\s*[\)\]](?:[\.\:\-]?)[\t ]*|([A-Da-dअबसदकखगघ])\s*\)[\t ]*|([A-Da-dअबसदकखगघ])[\.\:][\t ]+)/g;
  const all = [];
  let m;
  while ((m = optRegex.exec(fullBody)) !== null) {
    const rawKey = m[1] || m[2] || m[3] || "";
    const mapped = cbtMapBulkOptKey(rawKey);
    if (!mapped) continue;
    all.push({ key: mapped, index: m.index, contentStart: m.index + m[0].length });
  }

  for (let dIdx = all.length - 1; dIdx >= 0; dIdx--) {
    if (all[dIdx].key !== "D") continue;
    let cFound = null, bFound = null, aFound = null;
    for (let i = dIdx - 1; i >= 0; i--) {
      if (!cFound && all[i].key === "C") cFound = all[i];
      else if (cFound && !bFound && all[i].key === "B") bFound = all[i];
      else if (cFound && bFound && !aFound && all[i].key === "A") {
        aFound = all[i];
        break;
      }
    }
    if (aFound && bFound && cFound) {
      return [aFound, bFound, cFound, all[dIdx]];
    }
  }
  return null;
}

window.parseBulkText = function (rawText, defaultTopic = "") {
  const cleaned = String(rawText || "").replace(/\r\n/g, "\n").replace(/\u00a0/g, " ").trim();
  if (!cleaned) return { valid: [], errors: ["Please paste question text first."] };

  const lines = cleaned.split("\n");
  const blocks = [];
  let currentBlock = [];
  const qStartRegex = /^(?:Q(?:uestion)?\s*[\.\-]?\s*\d*[\.\)\:\-]|प्रश्न\s*\d*[\.\)\:\-]|प्र\.?\s*\d+[\.\)\:\-]|\d+[\.\)])\s+/i;

  lines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) {
      if (currentBlock.length) currentBlock.push("");
      return;
    }
    if (qStartRegex.test(trimmed) && currentBlock.length > 0) {
      blocks.push(currentBlock.join("\n"));
      currentBlock = [trimmed];
    } else {
      currentBlock.push(trimmed);
    }
  });
  if (currentBlock.length) blocks.push(currentBlock.join("\n"));

  const ansLineRegex = /^(?:[✅✓✔👉*•\-]*\s*)?(?:Ans(?:wer)?|Correct(?:\s*(?:Option|Ans(?:wer)?))?|उत्तर|सही\s*उत्तर)\s*[:\-\.\)]?\s*[\(\[]?\s*([A-Da-dअबसदकखगघ])\s*[\)\]]?(?:\s|$|[\.\,\-\:])/i;
  const expLineRegex = /^(?:[💡📝*•\-]*\s*)?(?:Exp(?:lanation)?|Sol(?:ution)?|Trick|Note|व्याख्या|हल|विवरण)\s*[:\-\.]\s*(.+)/i;
  const inlineAnsRegex = /(?:\s+)(?:[✅✓✔👉]*\s*)?(?:Ans(?:wer)?|Correct(?:\s*Option)?|उत्तर|सही\s*उत्तर)\s*[:\-\.\)]?\s*[\(\[]?\s*([A-Da-dअबसदकखगघ])\s*[\)\]]?(.*)$/i;
  const inlineExpRegex = /(?:\s+)(?:[💡]*\s*)?(?:Exp(?:lanation)?|Sol(?:ution)?|Trick|व्याख्या|हल)\s*[:\-\.]\s*(.+)$/i;

  const valid = [];
  const errors = [];

  blocks.forEach((blk, bIdx) => {
    let correct = "";
    const expParts = [];
    const bodyLines = [];
    let inExpBlock = false;

    blk.split("\n").forEach((l) => {
      const t = l.trim();
      if (!t) return;
      const ansMatch = t.match(ansLineRegex);
      if (ansMatch) {
        correct = cbtMapBulkOptKey(ansMatch[1]);
        inExpBlock = false;
        const inlineExp = t.match(inlineExpRegex);
        if (inlineExp && inlineExp[1]) expParts.push(inlineExp[1].trim());
        return;
      }
      const expMatch = t.match(expLineRegex);
      if (expMatch) {
        expParts.push(expMatch[1].trim());
        inExpBlock = true;
        return;
      }
      if (inExpBlock) {
        expParts.push(t);
        return;
      }
      bodyLines.push(t);
    });

    const fullBody = bodyLines.join("\n");
    const optMarkers = cbtFindOrderedOptionMarkers(fullBody);
    if (!optMarkers) {
      errors.push(`Block #${bIdx + 1}: Could not find all 4 options (A–D or अ–द / क–घ).`);
      return;
    }

    const qTextRaw = fullBody.slice(0, optMarkers[0].index).replace(qStartRegex, "").trim();
    const options = { A: "", B: "", C: "", D: "" };
    for (let i = 0; i < 4; i++) {
      const start = optMarkers[i].contentStart;
      const end = i < 3 ? optMarkers[i + 1].index : fullBody.length;
      options[optMarkers[i].key] = fullBody.slice(start, end).trim();
    }

    if (options.D) {
      const dExpMatch = options.D.match(inlineExpRegex);
      if (dExpMatch && dExpMatch[1]) {
        expParts.push(dExpMatch[1].trim());
        options.D = options.D.slice(0, dExpMatch.index).trim();
      }
      if (!correct) {
        const dAnsMatch = options.D.match(inlineAnsRegex);
        if (dAnsMatch && dAnsMatch[1]) {
          correct = cbtMapBulkOptKey(dAnsMatch[1]);
          const trailing = String(dAnsMatch[2] || "").trim();
          const tExp = trailing.match(expLineRegex);
          if (tExp && tExp[1]) expParts.push(tExp[1].trim());
          options.D = options.D.slice(0, dAnsMatch.index).trim();
        }
      }
    }

    if (!qTextRaw || !options.A || !options.B || !options.C || !options.D) {
      errors.push(`Block #${bIdx + 1}: Question or one of the options is empty.`);
      return;
    }
    if (!["A", "B", "C", "D"].includes(correct)) {
      errors.push(`Block #${bIdx + 1} ("${qTextRaw.slice(0, 28)}..."): Missing 'Ans: A/B/C/D' or 'उत्तर: अ-द'.`);
      return;
    }

    const explanation = expParts.join(" ").trim();
    const qObj = { id: uid("q"), text: qTextRaw, options, correct };
    if (defaultTopic) qObj.topic = defaultTopic;
    if (explanation) qObj.explanation = explanation;
    valid.push(qObj);
  });

  return { valid, errors };
};

/* =========================================================
   9. 2ND-PASS RE-VERIFY (STUDIO + BULK)
========================================================= */
window.reverifyStudioFlaggedOnly = async function () {
  if (!pyqStudio) return;
  syncPyqStudioFormFields();
  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    showToast("Set up your ⚙️ API Key in the Photo → AI tab first!", "warn");
    return;
  }

  const suspects = [];
  pyqStudio.questions.forEach((q, idx) => {
    if (q._aiMismatch) {
      suspects.push({
        qIdx: idx, text: q.text, options: q.options, oldCorrect: q.correct,
        firstStatus: q._aiMismatch.issueType || "mismatch",
        firstAiAns: q._aiMismatch.aiCorrect || "",
        firstAnalysis: q._aiMismatch.issueNote || q._aiMismatch.aiExp || "",
        firstExp: q._aiMismatch.aiExp || ""
      });
    }
  });
  if (!suspects.length) {
    showToast("No flagged questions left to re-verify.", "success");
    return;
  }

  setLoading(true, `⚖️ 2nd-Pass Strict Judge (${suspects.length} flagged Qs)...`);
  let cleared = 0, confirmed = 0, sawWeb = false;

  try {
    const lang = pyqStudio.expLang || "Hindi";
    const modelPref = pyqStudio.expModelPref || "smart";
    const judgeBatches = cbtBuildAdaptiveBatches(suspects, (s) => (s.text || "").length + 250, 5500, 6);

    await cbtRunParallelBatches({
      batches: judgeBatches,
      concurrency: Math.min(apiKeys.length, judgeBatches.length, 4),
      paceMs: cbtP2GetPaceMs(apiKeys, false),
      bisectBatchFn: true,
      processBatch: async (jChunk, jbIdx, wIdx) => {
        const { sysPrompt: jSys, usrPrompt: jUsr } = buildPyqStrictJudgePrompts(lang, jChunk);
        const jRes = await callGeminiTextJsonBatch(apiKeys, jSys, jUsr, modelPref, null, wIdx, {
          useJudgeTier: true,
          useGoogleSearch: false,
          responseSchema: CBT_AI_SCHEMAS.pass2Judge,
          thinkingLevel: "HIGH",
          thinkingBudget: 8192,
          maxOutputTokens: 65536,
          timeoutMs: 40000,
          stream: true
        });
        if (cbtP2IsWebGrounded(jRes)) sawWeb = true;

        jRes.items.forEach((jItem, pos) => {
          const localI = jItem.idx !== undefined && jItem.idx !== null ? parseInt(jItem.idx, 10) : pos;
          const sup = jChunk[localI] || jChunk[pos];
          if (!sup || !pyqStudio || !pyqStudio.questions[sup.qIdx]) return;

          const q = pyqStudio.questions[sup.qIdx];
          const verdict = String(jItem.verdict || "").trim().toLowerCase();
          const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
          const jExp = String(jItem.explanation || "").trim();
          const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
          const jConf = jItem.confidence !== undefined && jItem.confidence !== null ? parseInt(jItem.confidence, 10) : 95;

          if (verdict === "old_correct" || jConf < 90 || (verdict === "ai_correct" && jAns === q.correct)) {
            delete q._aiMismatch;
            q._aiVerified = true;
            if (jExp && (!q.explanation || !q.explanation.trim())) q.explanation = jExp;
            cleared++;
          } else if (["bad_question", "bad_options", "outdated"].includes(verdict)) {
            q._aiMismatch = {
              issueType: verdict, aiCorrect: ["A", "B", "C", "D"].includes(jAns) ? jAns : "",
              aiExp: jExp, issueNote: jNote || jExp, sources: jRes.groundingSources || []
            };
            confirmed++;
          } else if (["A", "B", "C", "D"].includes(jAns) && jAns !== q.correct) {
            q._aiMismatch = {
              issueType: "wrong_answer", aiCorrect: jAns,
              aiExp: jExp || sup.firstExp, issueNote: jNote, sources: jRes.groundingSources || []
            };
            confirmed++;
          }
        });
      }
    });

    const viaLbl = sawWeb ? "🌐 Google Judge" : "🧠 AI Judge";
    haptic(20);
    savePyqStudioDraft(true);
    showToast(`⚖️ ${viaLbl}: ${confirmed} Confirmed Issues • ${cleared} False Alarms Cleared!`, confirmed ? "warn" : "success");
    renderPyqUploadStudio();
  } catch (err) {
    showToast(err.message || "2nd-pass re-verification failed.", "warn");
  } finally {
    setLoading(false);
  }
};

window.reverifyBulkAuditFlaggedOnly = async function () {
  const st = pyqAuditState;
  if (!st || st.running || !st.mismatches.length) return;

  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    showToast("No API key found! Use '📋 2nd-Pass Prompt (App)' below.", "warn");
    return;
  }

  const suspects = st.mismatches.map((mm) => ({
    uid: mm.uid, pyqId: mm.pyqId, chapterTitle: mm.chapterTitle, qIndex: mm.qIndex, qId: mm.qId,
    text: mm.text, options: mm.options, oldCorrect: mm.oldCorrect,
    firstStatus: mm.issueType || "mismatch", firstAiAns: mm.aiCorrect || "",
    firstAnalysis: mm.issueNote || mm.aiExp || "", firstExp: mm.aiExp || ""
  }));

  setLoading(true, `⚖️ 2nd-Pass Strict Judge (${suspects.length} flagged Qs)...`);
  const nextMismatches = [];
  let cleared = 0, sawWeb = false;

  try {
    const judgeBatches = cbtBuildAdaptiveBatches(suspects, (s) => (s.text || "").length + 260, 5500, 6);
    await cbtRunParallelBatches({
      batches: judgeBatches,
      concurrency: Math.min(apiKeys.length, judgeBatches.length, 4),
      paceMs: cbtP2GetPaceMs(apiKeys, false),
      bisectBatchFn: true,
      processBatch: async (jChunk, jbIdx, wIdx) => {
        const { sysPrompt: jSys, usrPrompt: jUsr } = buildPyqStrictJudgePrompts(st.lang || "Hindi", jChunk);
        const jRes = await callGeminiTextJsonBatch(apiKeys, jSys, jUsr, st.modelPref || "smart", null, wIdx, {
          useJudgeTier: true,
          useGoogleSearch: false,
          responseSchema: CBT_AI_SCHEMAS.pass2Judge,
          thinkingLevel: "HIGH",
          thinkingBudget: 8192,
          maxOutputTokens: 65536,
          timeoutMs: 40000,
          stream: true
        });
        if (cbtP2IsWebGrounded(jRes)) sawWeb = true;

        jRes.items.forEach((jItem, pos) => {
          const localI = jItem.idx !== undefined && jItem.idx !== null ? parseInt(jItem.idx, 10) : pos;
          const sup = jChunk[localI] || jChunk[pos];
          if (!sup) return;

          const verdict = String(jItem.verdict || "").trim().toLowerCase();
          const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
          const jExp = String(jItem.explanation || "").trim();
          const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
          const jConf = jItem.confidence !== undefined && jItem.confidence !== null ? parseInt(jItem.confidence, 10) : 95;

          if (verdict === "old_correct" || jConf < 90 || (verdict === "ai_correct" && jAns === sup.oldCorrect)) {
            cleared++;
            const bank = st.loadedBanks[sup.pyqId];
            const qRef = bank && bank[sup.qIndex];
            if (qRef && jExp && (!qRef.explanation || !qRef.explanation.trim())) {
              qRef.explanation = jExp;
              st.expFilledByChapter[sup.pyqId] = (st.expFilledByChapter[sup.pyqId] || 0) + 1;
            }
          } else if (["bad_question", "bad_options", "outdated"].includes(verdict)) {
            nextMismatches.push({
              uid: sup.uid, pyqId: sup.pyqId, chapterTitle: sup.chapterTitle, qIndex: sup.qIndex, qId: sup.qId,
              text: sup.text, options: sup.options, oldCorrect: sup.oldCorrect,
              issueType: verdict, issueNote: jNote || jExp,
              aiCorrect: ["A", "B", "C", "D"].includes(jAns) ? jAns : "", aiExp: jExp,
              sources: jRes.groundingSources || [], chosenAction: "keep"
            });
          } else if (["A", "B", "C", "D"].includes(jAns) && jAns !== sup.oldCorrect) {
            nextMismatches.push({
              uid: sup.uid, pyqId: sup.pyqId, chapterTitle: sup.chapterTitle, qIndex: sup.qIndex, qId: sup.qId,
              text: sup.text, options: sup.options, oldCorrect: sup.oldCorrect,
              issueType: "wrong_answer", issueNote: jNote,
              aiCorrect: jAns, aiExp: jExp || sup.firstExp,
              sources: jRes.groundingSources || [], chosenAction: "ai"
            });
          }
        });
      }
    });

    const viaLbl = sawWeb ? "🌐 Google Judge" : "🧠 AI Judge";
    st.mismatches = nextMismatches;
    st.clearedFalseAlarms = (st.clearedFalseAlarms || 0) + cleared;
    haptic(22);
    showToast(`⚖️ ${viaLbl}: ${nextMismatches.length} Confirmed Issues • ${cleared} False Alarms Cleared!`, nextMismatches.length ? "warn" : "success");
    renderPyqBulkAuditScreen();
  } catch (err) {
    showToast(err.message || "2nd-pass re-verification failed.", "warn");
  } finally {
    setLoading(false);
  }
};
