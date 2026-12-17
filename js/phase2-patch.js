/* =========================================================
   PHASE 2 UPGRADES (js/phase2-patch.js)
   Loaded right after js/core-patch.js
   1. 900 KB Firestore Pre-Save Guard (Hindi UTF-8 Safe)
   2. True Blind Pass 1 Audit (Zero Confirmation Bias)
   3. 25-Q / 8-Q Smart Batching + 3.5-Flash-Lite Short-Line Routing
   4. Fixed resumePendingBulkPass1() Misrouting
   5. Honest "Google Verified" vs "Offline AI Verified" Badges
   6. Upgraded Indian Bulk Parser (Single-Space, Hindi अ-द / क-घ, Inline Ans)
========================================================= */

/* =========================================================
   HELPERS (PAID CHECK + HONEST WEB GROUNDING CHECK)
========================================================= */
function cbtP2IsPaidMode() {
  return Boolean(
    (typeof cbtIsPaidAiMode === "function" && cbtIsPaidAiMode()) ||
    (typeof cbtIsPaidAiTier === "function" && cbtIsPaidAiTier())
  );
}

function cbtP2IsWebGrounded(resObj) {
  if (!resObj) return false;
  return Boolean(
    resObj.searchGrounded ||
    resObj.webVerified ||
    (Array.isArray(resObj.groundingSources) && resObj.groundingSources.length > 0) ||
    (Array.isArray(resObj.webSearchQueries) && resObj.webSearchQueries.length > 0)
  );
}

function cbtP2GetPaceMs(apiKeys, isLiteTask = false) {
  const kLen = Array.isArray(apiKeys) ? apiKeys.length : 1;
  if (isLiteTask) return kLen === 1 ? 1200 : 700;
  return kLen === 1 ? 2500 : 1200;
}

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
  // ~10% buffer for Firestore field-name & map metadata overhead
  return Math.ceil(utf8Bytes * 1.1);
}

window.savePyqToCloud = async function (metaObj, questionsArr, review) {
  const saveOwner = cbtSession();
  if (!cbtValid(saveOwner)) throw Error("Session changed");
  const cleanQuestions = cbtQuestions(questionsArr);
  const bankDoc = {
    id: metaObj.id,
    updatedAt: Date.now(),
    questions: cleanQuestions
  };

  const estBytes = cbtEstimateFirestoreBytes(bankDoc);
  const maxSafeBytes = 900 * 1024; // 900 KB safety ceiling (Firestore hard cap = 1 MiB / 1024 KiB)
  if (estBytes > maxSafeBytes) {
    const estKb = Math.round(estBytes / 1024);
    const msg = `⚠️ "${metaObj.title || "PYQ"}" is ~${estKb} KB (above the 900 KB safe limit!). Turn ON Auto-Split (50-Q parts) or split this set into 2 smaller uploads.`;
    showToast(msg, "warn");
    throw new Error(msg);
  }

  const metaRef = fs.collection("pyqMeta").doc(metaObj.id);
  const bankRef = fs.collection("pyqBank").doc(metaObj.id);
  const edit = pyqStudio?.isEdit && pyqStudio.id === metaObj.id;
  const expected = review ? review.expected : edit ? pyqStudio.baseRevision : undefined;
  if (expected != null) bankDoc.previousRevision = expected;
  bankDoc.revision = uid("rev");
  metaObj.revision = bankDoc.revision;
  if ((review || edit) && typeof fs.runTransaction === "function") {
    await fs.runTransaction(async tx => {
      const snap = await tx.get(bankRef);
      const data = snap.exists && snap.data();
      if (!data || expected == null || (data.revision ?? data.updatedAt ?? 0) !== expected) {
        if (cbtValid(saveOwner)) {
          if (edit) savePyqStudioDraft(true);
          showToast("Revision conflict. Keep this tab open. Compare your draft with the latest bank.", "warn");
        }
        throw Error("Bank changed. Local changes retained. Reopen and compare before saving.");
      }
      if (!cbtValid(saveOwner)) throw Error("Session changed");
      tx.set(metaRef,metaObj);
      tx.set(bankRef,bankDoc);
    });
  } else {
    if (expected != null || edit) throw Error("Revision checking unavailable");
    const batch = fs.batch();
    batch.set(metaRef, metaObj);
    batch.set(bankRef, bankDoc);
    await batch.commit();
  }
  if (!cbtValid(saveOwner)) return;
  cbtBankRevisions.set(metaObj.id,bankDoc.revision);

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
   2. TRUE BLIND PASS 1 + HONEST PASS 2 JUDGE PROMPTS
========================================================= */
window.buildPyqBlindVerifyPrompts = function (lang) {
  const langRule =
    lang === "English"
      ? "Write all analysis, whyWrong, and explanation fields in crisp, clear Indian competitive-exam English only."
      : lang === "Hindi"
      ? "Write all analysis, whyWrong, and explanation fields in pure, clear, easy-to-understand Hindi (Devanagari script) only."
      : "Match the language of each question.";

  const sysPrompt = `You are a senior Indian competitive exam (SSC CGL, CHSL, RRB NTPC, Group D, BPSC) subject expert solving MCQs BLIND from scratch (no answer key is given).
${langRule}
TRUE BLIND AUDIT RULES:
1. Solve EVERY question independently using verified NCERT, Standard GK, and official Indian exam facts.
2. READ EVERY WORD carefully — especially negative words ("नहीं है", "असत्य", "गलत", "NOT", "EXCEPT", "सिवाय"), exact years, units, and qualifiers.
3. Think step-by-step inside "analysis" (18–32 words) BEFORE choosing "status", "correct", and "confidence" (0–100).
4. CHOOSE STATUS ACCURATELY:
   - "ok": Question is valid and one option in A/B/C/D is clearly correct. Set "correct" to your verified answer and give an honest "confidence" score (0–100). If you are unsure, set confidence < 75 so Pass 2 double-checks it.
   - "bad_question": Question text itself is incomplete, garbled/printing-error, or factually broken. Explain in "whyWrong".
   - "bad_options": NONE of the 4 options has the real answer, OR 2+ options are equally right/duplicate. Explain in "whyWrong".
   - "outdated": Time-sensitive current-affairs question without a specific year whose answer has definitely changed. Explain in "whyWrong".
   - "verify_web": Recent Current Affairs (2023–2026 appointments, awards, sports, indices, schemes, budgets) or a fact where live web verification is needed.
5. FORMATTING RULE: STRICTLY NEVER use LaTeX, $...$, \\text{}, \\times, \\theta, or \\frac. Write formulas in clean plain Unicode symbols (×, ², °, θ, √, H₂O, →, 1/2 mv²).
6. ${typeof cbtBuildExamNotesPromptRule === "function" ? cbtBuildExamNotesPromptRule() : "Write crisp 2–3 bullet Exam Notes (35–48 words) in explanation without citing option letters."}
Return ONLY a valid JSON array (no markdown fences) with exact keys:
[{"idx":0,"analysis":"18-32 word independent proof","status":"ok"|"bad_question"|"bad_options"|"outdated"|"verify_web","correct":"A"|"B"|"C"|"D"|"", "confidence":92,"whyWrong":"","explanation":"• Direct answer proof\\n• High-yield related exam fact 1\\n• High-yield related exam fact 2"}]`;

  return { sysPrompt };
};

window.buildPyqBlindVerifyUserPrompt = function (items) {
  // TRUE BLIND: Do NOT pass SavedAns here — eliminates confirmation bias!
  const payloadText = items
    .map(({ idx, q }) => {
      const o = q.options || {};
      const qTxt = String(q.text || "").replace(/\n/g, " \\n ");
      return `idx:${idx} | Q: ${qTxt} | A) ${o.A || ""} | B) ${o.B || ""} | C) ${o.C || ""} | D) ${o.D || ""}`;
    })
    .join("\n");

  return `Solve each MCQ independently from scratch (watch carefully for NOT / नहीं / गलत / असत्य).
Write verified "analysis" first, then "status", "correct" ("A"|"B"|"C"|"D" or ""), "confidence" (0–100), "whyWrong" (empty if ok), and crisp 2–3 bullet Exam Notes ("• " separated by \\n, 35–48 words total) in "explanation".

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

  const hasWebTool = cbtP2IsPaidMode() || Boolean(aiLiveModelsCache && aiLiveModelsCache.searchFree && aiLiveModelsCache.searchFree.length);
  const searchDirective = hasWebTool
    ? "If the Google Search tool is available in this request, use it to fact-check recent Current Affairs (2023–2026), exact dates, awards, appointments, and tricky GK/Science facts before deciding."
    : "You are judging from verified NCERT, Standard GK, and official SSC/RRB exam standards (no live web tool). For post-March-2026 Current Affairs where you cannot be 100% certain, keep confidence < 90 so valid recent keys are not falsely overturned.";

  const sysPrompt = `You are the FINAL Chief-Examiner Judge performing a 2ND-TIME DEEP RE-ANALYSIS ONLY on flagged questions where Blind Pass 1 disagreed with the Saved Answer Key or flagged an issue.
${langRule}
${searchDirective}

STRICT JUDGING RULES:
1. Re-read the question word-by-word from scratch — check carefully for "नहीं है / NOT / गलत / असत्य / EXCEPT / सिवाय".
2. Verify against NCERT, Standard GK, and official Indian exam answer-key standards inside "reasoning" BEFORE picking "verdict".
3. ZERO-FALSE-ALARM PRINCIPLE: Do NOT blindly trust either Pass 1 AI or Saved Key — judge purely on verified facts. Set "confidence" (0–100). If NCERT/Standard GK/official exam standards do NOT prove with >= 90% certainty that Saved Key is undeniably wrong, choose "old_correct".
4. Choose ONE exact "verdict":
   - "old_correct": Saved Key is CORRECT or standard/acceptable in Indian SSC/RRB exams (Pass 1 was a false alarm or textbook ambiguity). Set "issueNote": "" and write a crisp 1–2 line "explanation" proving Saved Key.
   - "ai_correct": Saved Key is DEFINITELY FACTUALLY WRONG and one option in A/B/C/D is 100% undeniably correct. Set "correct" to that option, explain clearly in "issueNote" WHY the old Saved Key is wrong, and write a crisp 1–2 line real solution in "explanation".
   - "bad_question": Question text itself is incomplete, has a printing error, or is factually wrong/unanswerable. Clearly explain WHY and how to fix it in "issueNote".
   - "bad_options": NONE of the 4 options is right, OR 2+ options are equally right/duplicate. Clearly explain WHY and state the actual real answer in "issueNote".
   - "outdated": Outdated current-affairs question without a specific year. Explain in "issueNote".
5. NEVER use LaTeX ($...$, \\text{}, \\frac). Use clean plain Unicode symbols only.
6. ${typeof cbtBuildExamNotesPromptRule === "function" ? cbtBuildExamNotesPromptRule() : "Write crisp 2–3 bullet Exam Notes (35–48 words) in explanation."}
Return ONLY a valid JSON array (no markdown fences) with exact keys:
[{"idx":0,"reasoning":"verified factual proof","verdict":"old_correct"|"ai_correct"|"bad_question"|"bad_options"|"outdated","correct":"A"|"B"|"C"|"D"|"", "confidence":95,"issueNote":"exact reason why wrong (empty if old_correct)","explanation":"• Direct verified answer proof\\n• High-yield related exam fact 1\\n• High-yield related exam fact 2"}]`;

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

  const usrPrompt = `Do a strict 2nd-time deep re-analysis ONLY on these ${suspects.length} flagged questions. Judge purely on verified facts!

${payloadText}`;

  return { sysPrompt, usrPrompt };
};

/* =========================================================
   3. STUDIO AUDIT + SHORT-LINE WRITER (25-Q BATCH + LITE ROUTE)
========================================================= */
window.generateMissingPyqExplanations = async function (mode = "audit_and_exp") {
  if (!pyqStudio || !pyqStudio.questions.length) return;
  syncPyqStudioFormFields();

  if (mode === "all") mode = "audit_and_exp";
  if (mode === "missing") mode = "exp_only";

  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    showToast(CBT_AI_PAUSED, "warn");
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
      ? "✨ Fast Lite (3.5-Flash-Lite) generating exam notes..."
      : "⏳ Pass 1/2: Starting Blind Audit...";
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
    const allItems = targetIndices.map((qIdx) => ({ idx: qIdx, q: pyqStudio.questions[qIdx] }));
    const adaptiveBatches = cbtBuildAdaptiveBatches(
      allItems,
      (x) => (x.q.text || "").length + JSON.stringify(x.q.options || {}).length + 80,
      11000,
      25
    );
    const concurrency = Math.min(apiKeys.length, 2);

    if (mode === "exp_only") {
      const expBatchRes = await cbtRunParallelBatches({
        batches: adaptiveBatches,
        concurrency,
        paceMs: cbtP2GetPaceMs(apiKeys, true),
        shouldAbort: () => !pyqStudio,
        bisectBatchFn: true,
        processBatch: async (batchItems, bIdx) => {
          const { sysPrompt, usrPrompt } = buildPyqShortLineOnlyPrompts(lang, batchItems);
          const resObj = await callGeminiTextJsonBatch(
            apiKeys,
            sysPrompt,
            usrPrompt,
            modelPref,
            (model, tag) => {
              statusText = `✨ Short Lines (${model} ${tag}) • ${checkedTotal}/${targetIndices.length} done...`;
              updateLiveBanner();
            },
            bIdx,
            {
              useJudgeTier: false,
              preferLite: true,
              responseSchema: CBT_AI_SCHEMAS.shortLineOnly,
              thinkingLevel: "MEDIUM",
              thinkingBudget: 2048,
              maxOutputTokens: 65536,
              timeoutMs: 90000
            }
          );
          lastUsedModel = resObj.usedModel || lastUsedModel;
          const byIdx = new Map(batchItems.map((x) => [x.idx, x]));
          resObj.items.forEach((item, pos) => {
            const idxNum = item?.idx;
            if (!Number.isInteger(idxNum) || resObj.items.filter(x => x?.idx === idxNum).length !== 1 || !batchItems.some(w => w.idx === idxNum)) return;
            if (!byIdx.has(idxNum) || !pyqStudio || !pyqStudio.questions[idxNum]) return;
            const expText = String(item.explanation || item.trick || item.exp || "").trim();
            if (expText) {
              pyqStudio.questions[idxNum].explanation = expText;
              expAddedTotal++;
            }
            checkedTotal++;
          });
        }
      });

      const totalSec = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
      haptic(22);
      if (expBatchRes.failedItems && expBatchRes.failedItems.length > 0) {
        showToast(`⚠️ Generated ${expAddedTotal} exam notes; ${expBatchRes.failedItems.length} paused by rate limit — tap again to finish.`, "warn");
      } else {
        showToast(`✨ ${expAddedTotal} Short Lines ready (${totalSec}s via ${lastUsedModel || "3.5-Flash-Lite"})!`, "success");
      }
      renderPyqUploadStudio();
      return;
    }

    // PASS 1: TRUE BLIND SCAN (25 Qs / batch, zero SavedAns bias)
    const { sysPrompt } = buildPyqBlindVerifyPrompts(lang);
    const p1BatchRes = await cbtRunParallelBatches({
      batches: adaptiveBatches,
      concurrency,
      paceMs: cbtP2GetPaceMs(apiKeys, false),
      shouldAbort: () => !pyqStudio,
      bisectBatchFn: true,
      processBatch: async (batchItems, bIdx) => {
        const usrPrompt = buildPyqBlindVerifyUserPrompt(batchItems);
        const resObj = await callGeminiTextJsonBatch(
          apiKeys,
          sysPrompt,
          usrPrompt,
          modelPref,
          (model, tag) => {
            statusText = `🛡️ Pass 1/2 Blind (${model} ${tag}) • ${checkedTotal}/${targetIndices.length} checked...`;
            updateLiveBanner();
          },
          bIdx,
          {
            useJudgeTier: false,
            responseSchema: CBT_AI_SCHEMAS.pass1Audit,
            thinkingLevel: "HIGH",
            thinkingBudget: 4096,
            maxOutputTokens: 65536,
            timeoutMs: 120000
          }
        );

        lastUsedModel = resObj.usedModel || lastUsedModel;
        const studioHandled = new Set();
        resObj.items.forEach((item, pos) => {
          const idxNum = item?.idx;
          if (!Number.isInteger(idxNum) || resObj.items.filter(x => x?.idx === idxNum).length !== 1 || !batchItems.some(w => w.idx === idxNum)) return;
          if (isNaN(idxNum) || studioHandled.has(idxNum) || !pyqStudio || !pyqStudio.questions[idxNum]) return;
          if (!cbtConfidence(item.confidence) || !["ok","bad_question","bad_options","outdated","verify_web"].includes(item.status) ||
              (item.status === "ok" && !cbtAnswer(item.correct)) || !cbtScalar(item.explanation)) return;
          studioHandled.add(idxNum);

          const q = pyqStudio.questions[idxNum];
          const stFlag = String(item.status || "ok").trim().toLowerCase();
          const aiAns = cbtAnswer(item.correct || item.answer || item.ans);
          const expText = String(item.explanation || item.trick || item.exp || "").trim();
          const whyWrongText = String(item.whyWrong || item.analysis || "").trim();
          const confNum = item.confidence;

          checkedTotal++;
          const isFault = ["bad_question", "bad_options", "outdated"].includes(stFlag) && confNum >= 70;
          const needsWeb = stFlag === "verify_web";
          const isMismatch = !aiAns || aiAns !== q.correct;
          const isLowConf = confNum < 75;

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
      }
    });

    // PASS 2: STRICT JUDGE ONLY ON FLAGGED QUESTIONS (8 Qs / batch)
    let confirmedIssues = 0;
    let clearedFalseAlarms = 0;
    let studioPass2Skipped = 0;
    let sawWebGrounded = false;

    if (suspects.length > 0 && pyqStudio) {
      statusText = `⏳ Pass 1 done (${suspects.length} flagged) • Starting Pass 2 Judge in 3s...`;
      updateLiveBanner();
      await new Promise((r) => setTimeout(r, 3000));

      const judgeBatches = cbtBuildAdaptiveBatches(suspects, (s) => (s.text || "").length + 260, 7000, 8);
      let judgedCount = 0;

      await cbtRunParallelBatches({
        batches: judgeBatches,
        concurrency: 1,
        paceMs: cbtP2GetPaceMs(apiKeys, false),
        shouldAbort: () => !pyqStudio,
        bisectBatchFn: true,
        processBatch: async (jChunk, jbIdx) => {
          const { sysPrompt: jSys, usrPrompt: jUsr } = buildPyqStrictJudgePrompts(lang, jChunk);
          try {
            const jRes = await callGeminiTextJsonBatch(
              apiKeys,
              jSys,
              jUsr,
              modelPref,
              (model, tag) => {
                statusText = `⚖️ Pass 2/2 Judge (${model} ${tag}) • ${judgedCount}/${suspects.length} flagged Qs...`;
                updateLiveBanner();
              },
              jbIdx,
              {
                useJudgeTier: true,
                useGoogleSearch: cbtP2IsPaidMode(),
                responseSchema: CBT_AI_SCHEMAS.pass2Judge,
                thinkingLevel: "HIGH",
                thinkingBudget: 8192,
                maxOutputTokens: 65536,
                timeoutMs: 120000
              }
            );
            if (cbtP2IsWebGrounded(jRes)) sawWebGrounded = true;

            const judged = cbtJudgeRows(jChunk,jRes.items);
          if (judged.pending.length) throw Error("Incomplete studio decisions");
          judged.accepted.forEach((jItem) => {
              const localI = jItem.idx;
              const sup = jChunk[localI];
              if (!sup || !pyqStudio || !pyqStudio.questions[sup.qIdx]) return;

              judgedCount++;
              const q = pyqStudio.questions[sup.qIdx];
              const verdict = String(jItem.verdict || "").trim().toLowerCase();
              const jAns = cbtAnswer(jItem.correct);
              const jExp = String(jItem.explanation || "").trim();
              const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
              const jConf = jItem.confidence;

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
            showToast(`⚠️ Pass 2 paused by rate limit (${jChunk.length} Qs pending) — retry in 20s.`, "warn");
          }
        }
      });
    }

    const totalSec = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
    const stSkippedCount = (p1BatchRes && p1BatchRes.failedItems ? p1BatchRes.failedItems.length : 0) + studioPass2Skipped;
    const modeTag = sawWebGrounded ? "🌐 Web" : "🧠 AI Judge";
    haptic(22);

    if (stSkippedCount > 0) {
      showToast(`⚠️ Partial Check: ${checkedTotal}/${targetIndices.length} Qs verified (${stSkippedCount} remaining due to rate limit).`, "warn");
    } else if (confirmedIssues > 0) {
      showToast(
        `🚨 ${modeTag}: ${confirmedIssues} Flagged items!${clearedFalseAlarms ? ` (${clearedFalseAlarms} false alarms cleared)` : ""} • ${totalSec}s`,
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
   4. BULK AI AUDIT SCANNER + RESUME + RE-VERIFY (OPTIMIZED)
========================================================= */
window.runPyqBulkAuditScan = async function () {
  const st = pyqAuditState;
  if (!st || st.running) return;

  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    showToast(CBT_AI_PAUSED, "warn");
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

  const concurrency = Math.min(apiKeys.length, 2);
  const pass1Suspects = [];

  try {
    await Promise.all(
      picked.map(async (meta) => {
        const origQs = await fetchPyqQuestions(meta.id, false);
        if (origQs.length) {
          (st.baseRevisions ||= {})[meta.id] = cbtBankRevisions.get(meta.id);
          st.loadedBanks[meta.id] = origQs.map((q) => ({ ...q, options: { ...(q.options || {}) } }));
        }
      })
    );

    const flatWork = [];
    picked.forEach((meta) => {
      const bank = st.loadedBanks[meta.id];
      if (!bank) return;
      bank.forEach((q, qIdx) => {
        if (mode === "exp_only" && q.explanation && q.explanation.trim()) return;
        flatWork.push({ idx: flatWork.length, pyqId: meta.id, chapterTitle: meta.title, qIdx, q });
      });
    });

    st.missingBanks = picked.filter(m => !st.loadedBanks[m.id]?.length).map(m => m.id);
    st.totalTargetQs = flatWork.length;
    st.inFlight = flatWork;
    cbtSavePyqAuditSessionSnap();
    if (!flatWork.length) {
      st.scannedDone = cbtAuditComplete(st);
      showToast("No reviewable rows. Check banks and existing notes.", "warn");
      return;
    }

    // Smart 25-Q batching (~60% fewer API calls!)
    const batches = cbtBuildAdaptiveBatches(
      flatWork,
      (x) => (x.q.text || "").length + JSON.stringify(x.q.options || {}).length + 80,
      11000,
      25
    );

    if (mode === "exp_only") {
      const blkExpRes = await cbtRunParallelBatches({
        batches,
        concurrency,
        paceMs: cbtP2GetPaceMs(apiKeys, true),
        shouldAbort: () => !pyqAuditState || st.abortRequested,
        bisectBatchFn: true,
        processBatch: async (batchItems, bIdx) => {
          const { sysPrompt, usrPrompt } = buildPyqShortLineOnlyPrompts(st.lang, batchItems);
          const resObj = await callGeminiTextJsonBatch(
            apiKeys,
            sysPrompt,
            usrPrompt,
            st.modelPref,
            (model, tag) => {
              statusText = `✨ Short Lines (${model} ${tag}) • ${st.scannedQsCount}/${st.totalTargetQs} Qs`;
              updateBanner();
            },
            bIdx,
            {
              useJudgeTier: false,
              preferLite: true,
              responseSchema: CBT_AI_SCHEMAS.shortLineOnly,
              thinkingLevel: "MEDIUM",
              thinkingBudget: 2048,
              maxOutputTokens: 65536,
              timeoutMs: 90000
            }
          );
          st.usedModel = resObj.usedModel || st.usedModel;
          const byGlobalIdx = new Map(batchItems.map((x) => [x.idx, x]));
          const handled = new Set();
          resObj.items.forEach((item, pos) => {
            const idxNum = item?.idx;
            if (!Number.isInteger(idxNum) || resObj.items.filter(x => x?.idx === idxNum).length !== 1 || !batchItems.some(w => w.idx === idxNum)) return;
            const work = byGlobalIdx.get(idxNum);
            if (!work || handled.has(work.idx)) return;
            if (!cbtScalar(item.explanation ?? item.trick ?? item.exp)) return;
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
          progressPct = Math.round((st.scannedQsCount / Math.max(1, st.totalTargetQs)) * 98);
          updateBanner();
        }
      });

      st.scannedChaptersCount = picked.length;
      st.scannedDone = cbtAuditComplete(st);
      if (blkExpRes.failedItems && blkExpRes.failedItems.length > 0) {
        st.pendingPass1Work.push(...blkExpRes.failedItems);
      }
      const totalExp = Object.values(st.expFilledByChapter).reduce((a, b) => a + b, 0);
      st.scannedDone = cbtAuditComplete(st);
      if (!st.scannedDone) {
        st.lastError = `Generated notes for ${st.scannedQsCount}/${st.totalTargetQs} Qs (${st.pendingPass1Work.length} remaining).`;
        showToast(`⚠️ Generated ${totalExp} exam notes; ${st.pendingPass1Work.length} remaining!`, "warn");
      } else {
        showToast(`✨ ${totalExp} exam notes ready (${st.usedModel || "Lite"})! Tap Cloud Save below.`, "success");
      }
      return;
    }

    // PASS 1: TRUE BLIND SCAN (25 Qs / batch)
    const { sysPrompt } = buildPyqBlindVerifyPrompts(st.lang);
    const blkP1Res = await cbtRunParallelBatches({
      batches,
      concurrency,
      paceMs: cbtP2GetPaceMs(apiKeys, false),
      shouldAbort: () => !pyqAuditState || st.abortRequested,
      bisectBatchFn: true,
      processBatch: async (batchItems, bIdx) => {
        const usrPrompt = buildPyqBlindVerifyUserPrompt(batchItems);
        const resObj = await callGeminiTextJsonBatch(
          apiKeys,
          sysPrompt,
          usrPrompt,
          st.modelPref,
          (model, tag) => {
            statusText = `🛡️ Pass 1/2 Blind (${model} ${tag}) • ${st.scannedQsCount}/${st.totalTargetQs} Qs`;
            updateBanner();
          },
          bIdx,
          {
            useJudgeTier: false,
            responseSchema: CBT_AI_SCHEMAS.pass1Audit,
            thinkingLevel: "HIGH",
            thinkingBudget: 4096,
            maxOutputTokens: 65536,
            timeoutMs: 120000
          }
        );

        st.usedModel = resObj.usedModel || st.usedModel;
        const byGlobalIdx = new Map(batchItems.map((x) => [x.idx, x]));
        const handledSet = new Set();

        resObj.items.forEach((item, pos) => {
          const idxNum = item?.idx;
          if (!Number.isInteger(idxNum) || resObj.items.filter(x => x?.idx === idxNum).length !== 1 || !batchItems.some(w => w.idx === idxNum)) return;
          const work = byGlobalIdx.get(idxNum);
          if (!work || handledSet.has(work.idx)) return;
          if (!cbtConfidence(item.confidence) || !["ok","bad_question","bad_options","outdated","verify_web"].includes(item.status) ||
              (item.status === "ok" && !cbtAnswer(item.correct)) || !cbtScalar(item.explanation)) return;
          handledSet.add(work.idx);

          const q = work.q;
          const stFlag = String(item.status || "ok").trim().toLowerCase();
          const aiAns = cbtAnswer(item.correct || item.answer || item.ans);
          const expText = String(item.explanation || item.trick || item.exp || "").trim();
          const whyWrongText = String(item.whyWrong || item.analysis || "").trim();
          const confNum = item.confidence;

          st.scannedQsCount++;
          const isFault = ["bad_question", "bad_options", "outdated"].includes(stFlag) && confNum >= 70;
          const needsWeb = stFlag === "verify_web";
          const isMismatch = !aiAns || aiAns !== q.correct;
          const isLowConf = confNum < 75;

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

    // PASS 2: STRICT JUDGE ONLY ON FLAGGED QUESTIONS (8 Qs / batch)
    let sawWebGrounded = false;
    if (pass1Suspects.length > 0 && pyqAuditState && !st.abortRequested) {
      statusText = `⏳ Pass 1 complete (${pass1Suspects.length} flagged) • Starting Pass 2 Judge in 3s...`;
      updateBanner();
      await new Promise((r) => setTimeout(r, 3000));

      const judgeBatches = cbtBuildAdaptiveBatches(pass1Suspects, (s) => (s.text || "").length + 260, 7000, 8);
      let judgedSoFar = 0;

      await cbtRunParallelBatches({
        batches: judgeBatches,
        concurrency: 1,
        paceMs: cbtP2GetPaceMs(apiKeys, false),
        shouldAbort: () => !pyqAuditState || st.abortRequested,
        bisectBatchFn: true,
        processBatch: async (jChunk, jbIdx) => {
          const { sysPrompt: jSys, usrPrompt: jUsr } = buildPyqStrictJudgePrompts(st.lang, jChunk);
          try {
            const jRes = await callGeminiTextJsonBatch(
              apiKeys,
              jSys,
              jUsr,
              st.modelPref,
              (model, tag) => {
                statusText = `⚖️ Pass 2/2 Judge (${model} ${tag}) • ${judgedSoFar}/${pass1Suspects.length} flagged Qs...`;
                updateBanner();
              },
              jbIdx,
              {
                useJudgeTier: true,
                useGoogleSearch: cbtP2IsPaidMode(),
                responseSchema: CBT_AI_SCHEMAS.pass2Judge,
                thinkingLevel: "HIGH",
                thinkingBudget: 8192,
                maxOutputTokens: 65536,
                timeoutMs: 120000
              }
            );
            if (cbtP2IsWebGrounded(jRes)) sawWebGrounded = true;

            const judged = cbtJudgeRows(jChunk,jRes.items);
          st.pendingPass2Suspects.push(...judged.pending);
          judged.accepted.forEach((jItem) => {
              const localI = jItem.idx;
              const sup = jChunk[localI];
              if (!sup) return;

              judgedSoFar++;
              const verdict = String(jItem.verdict || "").trim().toLowerCase();
              const jAns = cbtAnswer(jItem.correct);
              const jExp = String(jItem.explanation || "").trim();
              const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
              const jConf = jItem.confidence;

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
            st.lastError = "Pass 2 Judge paused by rate limit: " + ((jErr && jErr.message) || "429") + " — tap 'Retry Pass 2 Only' below.";
          }

          progressPct = Math.min(99, 75 + Math.round((judgedSoFar / Math.max(1, pass1Suspects.length)) * 24));
          updateBanner();
        }
      });
    }

    st.scannedDone = cbtAuditComplete(st);
    progressPct = st.scannedDone ? 100 : Math.min(progressPct,99);
    if (!st.scannedDone) {
      showToast("Incomplete review. Check pending rows and decisions.", "warn");
      return;
    }
    const totalSec = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
    const viaLbl = sawWebGrounded ? "🌐 Web" : "🧠 AI Judge";
    haptic(25);

    if (st.pendingPass2Suspects && st.pendingPass2Suspects.length > 0) {
      showToast(`⏸️ Pass 2 Pending: ${st.pendingPass2Suspects.length} Qs remaining (tap 'Retry Pass 2 Only' in 20s).`, "warn");
    } else if (st.mismatches.length > 0) {
      showToast(
        `🚨 ${viaLbl}: ${st.mismatches.length} Flagged items!${st.clearedFalseAlarms ? ` (${st.clearedFalseAlarms} false alarms cleared)` : ""} • ${totalSec}s`,
        "warn"
      );
    } else {
      showToast(
        `✅ ${viaLbl}: All ${st.scannedQsCount} Qs reviewed. Check suggestions manually.${st.clearedFalseAlarms ? ` (${st.clearedFalseAlarms} false alarms cleared)` : ""} • ${totalSec}s`,
        "success"
      );
    }
  } catch (err) {
    console.error(err);
    st.lastError = (err && err.message) || "Network or rate-limit issue during AI Audit.";
    st.scannedDone = false;
    showToast(
      st.mismatches.length > 0
        ? `Audit paused, but ${st.mismatches.length} verified issues are saved safely.`
        : st.lastError,
      "warn"
    );
  } finally {
    clearInterval(liveClock);
    if (pyqAuditState) {
      pyqAuditState.inFlight = [];
      pyqAuditState.running = false;
      renderPyqBulkAuditScreen();
    }
  }
};

/* --- FIXED resumePendingBulkPass1 (exp_only -> Fast Lite, NOT Judge!) --- */
window.resumePendingBulkPass1 = async function () {
  const st = pyqAuditState;
  if (!st || st.running || !Array.isArray(st.pendingPass1Work) || !st.pendingPass1Work.length) return;

  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    showToast(CBT_AI_PAUSED, "warn");
    return;
  }

  if (typeof aiModelKeyCooldown !== "undefined") aiModelKeyCooldown = {};
  const workQueue = st.pendingPass1Work.slice();
  st.pendingPass1Work = [];
  st.lastError = "";
  const mode = st.auditMode || "audit_and_exp";
  const concurrency = Math.min(apiKeys.length, 2);

  setLoading(true, `🔄 Resuming ${workQueue.length} remaining questions...`);
  const pass1Suspects = [];
  try {
    const batches = cbtBuildAdaptiveBatches(
      workQueue,
      (x) => (x.q.text || "").length + JSON.stringify(x.q.options || {}).length + 80,
      11000,
      25
    );

    if (mode === "exp_only") {
      const res = await cbtRunParallelBatches({
        batches,
        concurrency,
        paceMs: cbtP2GetPaceMs(apiKeys, true),
        bisectBatchFn: true,
        processBatch: async (batchItems, bIdx) => {
          const { sysPrompt, usrPrompt } = buildPyqShortLineOnlyPrompts(st.lang, batchItems);
          const resObj = await callGeminiTextJsonBatch(apiKeys, sysPrompt, usrPrompt, st.modelPref, null, bIdx, {
            useJudgeTier: false,
            preferLite: true,
            responseSchema: CBT_AI_SCHEMAS.shortLineOnly,
            thinkingLevel: "MEDIUM",
            thinkingBudget: 2048,
            maxOutputTokens: 65536,
            timeoutMs: 90000
          });
          st.usedModel = resObj.usedModel || st.usedModel;
          const byIdx = new Map(batchItems.map((x) => [x.idx, x]));
          const handled = new Set();
          resObj.items.forEach((item, pos) => {
            const idxNum = item?.idx;
            if (!Number.isInteger(idxNum) || resObj.items.filter(x => x?.idx === idxNum).length !== 1 || !batchItems.some(w => w.idx === idxNum)) return;
            const work = byIdx.get(idxNum);
            if (!work || handled.has(work.idx)) return;
            if (!cbtScalar(item.explanation ?? item.trick ?? item.exp)) return;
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
      if (res.failedItems && res.failedItems.length) {
        st.pendingPass1Work.push(...res.failedItems);
      }
      if (st.pendingPass1Work.length) {
        st.lastError = `${st.pendingPass1Work.length} Qs are still remaining.`;
      } else {
        showToast(`✅ All remaining exam notes complete (${st.usedModel || "Lite"})!`, "success");
      }
      renderPyqBulkAuditScreen();
      return;
    }

    const { sysPrompt } = buildPyqBlindVerifyPrompts(st.lang);
    const p1Res = await cbtRunParallelBatches({
      batches,
      concurrency,
      paceMs: cbtP2GetPaceMs(apiKeys, false),
      bisectBatchFn: true,
      processBatch: async (batchItems, bIdx) => {
        const usrPrompt = buildPyqBlindVerifyUserPrompt(batchItems);
        const resObj = await callGeminiTextJsonBatch(apiKeys, sysPrompt, usrPrompt, st.modelPref, null, bIdx, {
          useJudgeTier: false,
          responseSchema: CBT_AI_SCHEMAS.pass1Audit,
          thinkingLevel: "HIGH",
          thinkingBudget: 4096,
          maxOutputTokens: 65536,
          timeoutMs: 120000
        });
        st.usedModel = resObj.usedModel || st.usedModel;
        const byIdx = new Map(batchItems.map((x) => [x.idx, x]));
        const resHandled = new Set();
        resObj.items.forEach((item, pos) => {
          const idxNum = item?.idx;
          if (!Number.isInteger(idxNum) || resObj.items.filter(x => x?.idx === idxNum).length !== 1 || !batchItems.some(w => w.idx === idxNum)) return;
          const work = byIdx.get(idxNum);
          if (!work || resHandled.has(work.idx)) return;
          if (!cbtConfidence(item.confidence) || !["ok","bad_question","bad_options","outdated","verify_web"].includes(item.status) ||
              (item.status === "ok" && !cbtAnswer(item.correct)) || !cbtScalar(item.explanation)) return;
          resHandled.add(work.idx);

          const q = work.q;
          const stFlag = String(item.status || "ok").trim().toLowerCase();
          const aiAns = cbtAnswer(item.correct || item.answer || item.ans);
          const expText = String(item.explanation || item.trick || item.exp || "").trim();
          const whyWrongText = String(item.whyWrong || item.analysis || "").trim();
          const confNum = item.confidence;

          st.scannedQsCount++;
          const isFault = ["bad_question", "bad_options", "outdated"].includes(stFlag) && confNum >= 70;
          const needsWeb = stFlag === "verify_web";
          const isMismatch = !aiAns || aiAns !== q.correct;
          const isLowConf = confNum < 75;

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

    if (p1Res.failedItems && p1Res.failedItems.length) {
      st.pendingPass1Work.push(...p1Res.failedItems);
    }
    if (st.pendingPass1Work.length) {
      st.lastError = `${st.pendingPass1Work.length} Qs are still pending due to rate limits.`;
    }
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

/* --- OPTIMIZED 8-Q PASS-2 RE-VERIFY & RETRY --- */
window.retryPendingBulkPass2 = async function () {
  const st = pyqAuditState;
  if (!st || st.running || !Array.isArray(st.pendingPass2Suspects) || !st.pendingPass2Suspects.length) return;

  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    showToast(CBT_AI_PAUSED, "warn");
    return;
  }

  if (typeof aiModelKeyCooldown !== "undefined") aiModelKeyCooldown = {};
  const queue = st.pendingPass2Suspects.slice();
  st.pendingPass2Suspects = [];
  st.lastError = "";
  const mode = st.auditMode || "audit_and_exp";

  setLoading(true, `⚖️ Retrying Pass 2 Judge (${queue.length} Qs)...`);
  try {
    const judgeBatches = cbtBuildAdaptiveBatches(queue, (s) => (s.text || "").length + 260, 7000, 8);
    const existingUids = new Set(st.mismatches.map((x) => x.uid));
    let sawWeb = false;

    await cbtRunParallelBatches({
      batches: judgeBatches,
      concurrency: 1,
      paceMs: cbtP2GetPaceMs(apiKeys, false),
      bisectBatchFn: true,
      processBatch: async (jChunk, jbIdx) => {
        const { sysPrompt: jSys, usrPrompt: jUsr } = buildPyqStrictJudgePrompts(st.lang || "Hindi", jChunk);
        try {
          const jRes = await callGeminiTextJsonBatch(apiKeys, jSys, jUsr, st.modelPref || "smart", null, jbIdx, {
            useJudgeTier: true,
            useGoogleSearch: cbtP2IsPaidMode(),
            responseSchema: CBT_AI_SCHEMAS.pass2Judge,
            thinkingLevel: "HIGH",
            thinkingBudget: 8192,
            maxOutputTokens: 65536,
            timeoutMs: 120000
          });
          st.usedModel = jRes.usedModel || st.usedModel;
          if (cbtP2IsWebGrounded(jRes)) sawWeb = true;

          const judged = cbtJudgeRows(jChunk,jRes.items);
          st.pendingPass2Suspects.push(...judged.pending);
          judged.accepted.forEach((jItem) => {
            const localI = jItem.idx;
            const sup = jChunk[localI];
            if (!sup) return;

            const verdict = String(jItem.verdict || "").trim().toLowerCase();
            const jAns = cbtAnswer(jItem.correct);
            const jExp = String(jItem.explanation || "").trim();
            const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
            const jConf = jItem.confidence;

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
          st.lastError = "Pass 2 retry paused by rate limit: " + ((jErr && jErr.message) || "429");
        }
      }
    });

    st.scannedDone = cbtAuditComplete(st);
    const viaLbl = sawWeb ? "🌐 Google Judge" : "🧠 AI Judge";
    haptic(22);
    if (st.pendingPass2Suspects.length > 0) {
      showToast(`⏸️ ${st.pendingPass2Suspects.length} Qs still pending — retry in 20s.`, "warn");
    } else if (st.mismatches.length > 0) {
      showToast(`⚖️ ${viaLbl} (${st.usedModel || "AI"}): ${st.mismatches.length} Flagged items!`, "warn");
    } else {
      showToast(`✅ ${viaLbl} (${st.usedModel || "AI"}): All Questions Verified Correct!`, "success");
    }
    renderPyqBulkAuditScreen();
  } finally {
    setLoading(false);
  }
};

/* =========================================================
   5. HONEST SINGLE-Q VERIFY ("Google Verified" vs "Offline AI")
========================================================= */
window.verifySingleStudioQWithGoogle = async function (qIdx) {
  if (!currentUser || currentUser.role !== "admin" || !pyqStudio || !pyqStudio.questions[qIdx]) return;
  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    showToast(CBT_AI_PAUSED, "warn");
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
    const jRes = await callGeminiTextJsonBatch(apiKeys, sysPrompt, usrPrompt, "smart", null, 0, {
      useJudgeTier: true,
      useGoogleSearch: true,
      preferWebSearch: true,
      responseSchema: CBT_AI_SCHEMAS.pass2Judge,
      thinkingLevel: "HIGH",
      thinkingBudget: 8192,
      maxOutputTokens: 16384,
      timeoutMs: 110000
    });

    const jItem = cbtJudgeRows([{}],jRes?.items).accepted[0];
    if (!jItem) throw new Error("Received an empty verification response.");

    const verdict = String(jItem.verdict || "").trim().toLowerCase();
    const jAns = cbtAnswer(jItem.correct);
    const jExp = String(jItem.explanation || "").trim();
    const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
    const sources = jRes.groundingSources || [];
    const webOk = cbtP2IsWebGrounded(jRes);
    const viaTag = webOk ? "🌐 Google Verified" : "🧠 AI Knowledge Verified";
    const extraNote = webOk
      ? sources.length
        ? ` (${sources.length} sources)`
        : ""
      : " (Free Tier: Live Search N/A)";

    const jConf = jItem.confidence;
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
        issueNote: `${webOk ? "" : "[AI Knowledge] "}${jNote || jExp}`,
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
        issueNote: `${webOk ? "" : "[AI Knowledge] "}${jNote}`,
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
    showToast(CBT_AI_PAUSED, "warn");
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
    const jRes = await callGeminiTextJsonBatch(apiKeys, sysPrompt, usrPrompt, "smart", null, 0, {
      useJudgeTier: true,
      useGoogleSearch: true,
      preferWebSearch: true,
      responseSchema: CBT_AI_SCHEMAS.pass2Judge,
      thinkingLevel: "HIGH",
      thinkingBudget: 8192,
      maxOutputTokens: 16384,
      timeoutMs: 110000
    });

    const jItem = cbtJudgeRows([{}],jRes?.items).accepted[0];
    if (!jItem) throw new Error("Received an empty verification response.");

    const verdict = String(jItem.verdict || "").trim().toLowerCase();
    const jAns = cbtAnswer(jItem.correct);
    const jExp = String(jItem.explanation || "").trim();
    const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
    const sources = jRes.groundingSources || [];
    const webOk = cbtP2IsWebGrounded(jRes);
    const viaTag = webOk ? "🌐 Google Verified" : "🧠 AI Knowledge Verified";
    const extraNote = webOk
      ? sources.length
        ? ` (${sources.length} proof links)`
        : ""
      : " (Free Tier: Live Search N/A)";

    const jConf = jItem.confidence;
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
      showToast(`${viaTag} (${jRes.usedModel || "AI"}): Q${mm.qIndex + 1} Saved Answer (${mm.oldCorrect}) is CORRECT — cleared from list!${extraNote}`, "success");
    } else if (["bad_question", "bad_options", "outdated"].includes(verdict)) {
      st.mismatches[mmIdx] = {
        ...mm,
        issueType: verdict,
        issueNote: `${webOk ? "" : "[AI Knowledge] "}${jNote || jExp}`,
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
        issueNote: `${webOk ? "" : "[AI Knowledge] "}${jNote}`,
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
   6. UPGRADED INDIAN BULK QUESTION PARSER (parseBulkText)
   - Supports single-space inline options: A) ... B) ... C) ... D) ...
   - Supports Hindi options: (अ)/(ब)/(स)/(द) and (क)/(ख)/(ग)/(घ)
   - Supports same-line Ans:/उत्तर: at end of Option D
   - Supports multi-line Exp:/व्याख्या:/Trick: blocks
   - Ordered A->B->C->D matching avoids false splits on "A.P.J."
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
    all.push({
      key: mapped,
      index: m.index,
      contentStart: m.index + m[0].length
    });
  }

  // Pick the LAST valid ordered A -> B -> C -> D sequence (skips "(a)/(b)" inside question stem)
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

window.parseBulkText = function (rawText, defaultTopic = "", inspect=false) {
  const cleaned = String(rawText || "")
    .replace(/\r\n/g, "\n")
    .replace(/\u00a0/g, " ")
    .trim();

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

  const valid = [], inspection=[], seen=new Set();
  const errors = [];

  blocks.forEach((blk, bIdx) => {
    let correct = "",revisionLine="";
    if(inspect)inspection[bIdx]={text:blk.slice(0,140)};
    const expParts = [];
    const bodyLines = [];
    let inExpBlock = false;

    blk.split("\n").forEach((l) => {
      const t = l.trim();
      if (!t) return;

      const rev=t.match(/^(?:revision(?: line)?|short line|पुनरावृत्ति)\s*[:\-]\s*(.+)/i);
      if(rev){revisionLine=rev[1].trim();inExpBlock=false;return;}
      const ansMatch = t.replace(inlineExpRegex,"").trim().match(ansLineRegex);
      if (ansMatch) {
        correct = correct || t.replace(inlineExpRegex,"").slice(ansMatch[0].length).trim() ? "invalid" : cbtMapBulkOptKey(ansMatch[1]);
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

    // Handle inline "Ans: B" or "Exp: ..." pasted on the same line at the end of Option D
    if (options.D) {
      const dExpMatch = options.D.match(inlineExpRegex);
      if (dExpMatch && dExpMatch[1]) {
        expParts.push(dExpMatch[1].trim());
        options.D = options.D.slice(0, dExpMatch.index).trim();
      }
      {
        const dAnsMatch = options.D.match(inlineAnsRegex);
        if (dAnsMatch && dAnsMatch[1]) {
          correct = correct || String(dAnsMatch[2] || "").trim() ? "invalid" : cbtMapBulkOptKey(dAnsMatch[1]);
          const trailing = String(dAnsMatch[2] || "").trim();
          const tExp = trailing.match(expLineRegex);
          if (tExp && tExp[1]) expParts.push(tExp[1].trim());
          options.D = options.D.slice(0, dAnsMatch.index).trim();
        }
      }
    }

    if(inspect){
      const ambiguous=Object.values(options).some(v=>/(?:^|\n)\s*(?:\([a-e]\)|[a-e][.):])\s+/i.test(v)) || /\s+(?:\(E\)|E[.):])\s+/i.test(options.D);
      inspection[bIdx]={text:qTextRaw,options,correct:ambiguous?"invalid":correct,explanation:expParts.join(" ").trim(),revisionLine};
      return;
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
    const qObj = {
      id: uid("q"),
      text: qTextRaw,
      options,
      correct
    };
    if(revisionLine)qObj.revisionLine=revisionLine;
    if (defaultTopic) qObj.topic = defaultTopic;
    if (explanation) qObj.explanation = explanation;

    try { cbtQuestion(qObj); } catch (e) { errors.push("Block " + (bIdx+1) + " · " + e.message); return; }
    if (seen.has(cbtComparable(qObj.text))) showToast("Repeated question text. Review both variants.", "warn");
    seen.add(cbtComparable(qObj.text));
    valid.push(qObj);
  });

  return inspect?{inspection}:{ valid, errors };
};

/* =========================================================
   7. PATCHED 2ND-PASS RE-VERIFY (STUDIO + BULK) — FREE/PAID SAFE
========================================================= */
window.reverifyStudioFlaggedOnly = async function () {
  if (!pyqStudio) return;
  syncPyqStudioFormFields();
  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    showToast(CBT_AI_PAUSED, "warn");
    return;
  }

  const suspects = [];
  pyqStudio.questions.forEach((q, idx) => {
    if (q._aiMismatch) {
      suspects.push({
        qIdx: idx,
        text: q.text,
        options: q.options,
        oldCorrect: q.correct,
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
  let cleared = 0;
  let confirmed = 0;
  let sawWeb = false;

  try {
    const lang = pyqStudio.expLang || "Hindi";
    const modelPref = pyqStudio.expModelPref || "smart";
    const judgeBatches = cbtBuildAdaptiveBatches(suspects, (s) => (s.text || "").length + 250, 7000, 8);

    await cbtRunParallelBatches({
      batches: judgeBatches,
      concurrency: 1,
      paceMs: cbtP2GetPaceMs(apiKeys, false),
      bisectBatchFn: true,
      processBatch: async (jChunk, jbIdx) => {
        const { sysPrompt: jSys, usrPrompt: jUsr } = buildPyqStrictJudgePrompts(lang, jChunk);
        const jRes = await callGeminiTextJsonBatch(apiKeys, jSys, jUsr, modelPref, null, jbIdx, {
          useJudgeTier: true,
          useGoogleSearch: cbtP2IsPaidMode(),
          responseSchema: CBT_AI_SCHEMAS.pass2Judge,
          thinkingLevel: "HIGH",
          thinkingBudget: 8192,
          maxOutputTokens: 65536,
          timeoutMs: 120000
        });
        if (cbtP2IsWebGrounded(jRes)) sawWeb = true;

        const judged = cbtJudgeRows(jChunk,jRes.items);
          if (judged.pending.length) throw Error("Incomplete studio decisions");
          judged.accepted.forEach((jItem) => {
          const localI = jItem.idx;
          const sup = jChunk[localI];
          if (!sup || !pyqStudio || !pyqStudio.questions[sup.qIdx]) return;

          const q = pyqStudio.questions[sup.qIdx];
          const verdict = String(jItem.verdict || "").trim().toLowerCase();
          const jAns = cbtAnswer(jItem.correct);
          const jExp = String(jItem.explanation || "").trim();
          const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
          const jConf = jItem.confidence;

          if (verdict === "old_correct" || jConf < 90 || (verdict === "ai_correct" && jAns === q.correct)) {
            delete q._aiMismatch;
            q._aiVerified = true;
            if (jExp && (!q.explanation || !q.explanation.trim())) q.explanation = jExp;
            cleared++;
          } else if (["bad_question", "bad_options", "outdated"].includes(verdict)) {
            q._aiMismatch = {
              issueType: verdict,
              aiCorrect: ["A", "B", "C", "D"].includes(jAns) ? jAns : "",
              aiExp: jExp,
              issueNote: jNote || jExp,
              sources: jRes.groundingSources || []
            };
            confirmed++;
          } else if (["A", "B", "C", "D"].includes(jAns) && jAns !== q.correct) {
            q._aiMismatch = {
              issueType: "wrong_answer",
              aiCorrect: jAns,
              aiExp: jExp || sup.firstExp,
              issueNote: jNote,
              sources: jRes.groundingSources || []
            };
            confirmed++;
          }
        });
      }
    });

    const viaLbl = sawWeb ? "🌐 Google Judge" : "🧠 AI Judge";
    haptic(20);
    savePyqStudioDraft(true);
    showToast(`⚖️ ${viaLbl}: ${confirmed} Flagged items • ${cleared} previous flags cleared!`, confirmed ? "warn" : "success");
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
    showToast(CBT_AI_PAUSED, "warn");
    return;
  }

  const suspects = st.mismatches.map((mm) => ({
    uid: mm.uid,
    pyqId: mm.pyqId,
    chapterTitle: mm.chapterTitle,
    qIndex: mm.qIndex,
    qId: mm.qId,
    text: mm.text,
    options: mm.options,
    oldCorrect: mm.oldCorrect,
    firstStatus: mm.issueType || "mismatch",
    firstAiAns: mm.aiCorrect || "",
    firstAnalysis: mm.issueNote || mm.aiExp || "",
    firstExp: mm.aiExp || ""
  }));

  setLoading(true, `⚖️ 2nd-Pass Strict Judge (${suspects.length} flagged Qs)...`);
  const nextMismatches = [];
  let cleared = 0;
  let sawWeb = false;

  try {
    const judgeBatches = cbtBuildAdaptiveBatches(suspects, (s) => (s.text || "").length + 260, 7000, 8);
    await cbtRunParallelBatches({
      batches: judgeBatches,
      concurrency: 1,
      paceMs: cbtP2GetPaceMs(apiKeys, false),
      bisectBatchFn: true,
      processBatch: async (jChunk, jbIdx) => {
        const { sysPrompt: jSys, usrPrompt: jUsr } = buildPyqStrictJudgePrompts(st.lang || "Hindi", jChunk);
        const jRes = await callGeminiTextJsonBatch(apiKeys, jSys, jUsr, st.modelPref || "smart", null, jbIdx, {
          useJudgeTier: true,
          useGoogleSearch: cbtP2IsPaidMode(),
          responseSchema: CBT_AI_SCHEMAS.pass2Judge,
          thinkingLevel: "HIGH",
          thinkingBudget: 8192,
          maxOutputTokens: 65536,
          timeoutMs: 120000
        });
        if (cbtP2IsWebGrounded(jRes)) sawWeb = true;

        const judged = cbtJudgeRows(jChunk,jRes.items);
          nextMismatches.push(...judged.pending);
          judged.accepted.forEach((jItem) => {
          const localI = jItem.idx;
          const sup = jChunk[localI];
          if (!sup) return;

          const verdict = String(jItem.verdict || "").trim().toLowerCase();
          const jAns = cbtAnswer(jItem.correct);
          const jExp = String(jItem.explanation || "").trim();
          const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
          const jConf = jItem.confidence;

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
    showToast(`⚖️ ${viaLbl}: ${nextMismatches.length} Flagged items • ${cleared} previous flags cleared!`, nextMismatches.length ? "warn" : "success");
    renderPyqBulkAuditScreen();
  } catch (err) {
    showToast(err.message || "2nd-pass re-verification failed.", "warn");
  } finally {
    setLoading(false);
  }
};