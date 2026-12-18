/* =========================================================
   PYQ 2-STAGE AI AUDIT ENGINE MODULE (js/pyq-audit.js)
   Split from js/pyq.js — Load right AFTER js/pyq-studio.js
========================================================= */

/* =========================================================
   9. 2-STAGE DEEP AI AUDIT & SHORT LINE ENGINE (PARALLEL + AUTO-BISECT)
   - Uses unified js/ai-engine.js (Active Gemini 4/3.x, Per-Key Cooldown,
     Strict responseSchema, Multi-Key Parallel Pool, Auto-Bisect)
   - Pass 1: Reason-First Deep Scan across all questions
   - Pass 2: Chief-Examiner Strict Re-Analysis ONLY on Flagged Questions
========================================================= */
function renderAdminGoogleSourcesHtml(sources) {
  if (!currentUser || currentUser.role !== "admin") return "";
  if (!Array.isArray(sources) || !sources.length) return "";
  const links = sources
    .slice(0, 4)
    .filter((s) => s && /^https?:\/\//i.test(String(s.uri || "").trim()))
    .map((s) => {
      const safeTitle = esc(String(s.title || "Source").slice(0, 32));
      const safeUri = esc(String(s.uri || "").trim());
      return `<a href="${safeUri}" target="_blank" rel="noopener noreferrer" class="q-meta-pill" style="text-decoration:none;background:#eff6ff;color:#1d4ed8;border-color:#bfdbfe;font-size:10.5px;padding:3px 8px;">🌐 ${safeTitle} ↗</a>`;
    })
    .join("");
  if (!links) return "";
  return `<div style="display:flex;flex-wrap:wrap;gap:5px;align-items:center;margin-top:6px;"><span class="muted" style="font-size:10.5px;font-weight:700;">Google Proof:</span>${links}</div>`;
}

function buildPyqBlindVerifyPrompts(lang) {
  const langRule =
    lang === "English"
      ? "Write all analysis, whyWrong, and explanation fields in crisp, clear Indian competitive-exam English only."
      : lang === "Hindi"
      ? "Write all analysis, whyWrong, and explanation fields in pure, clear, easy-to-understand Hindi (Devanagari script) only."
      : "Match the language of each question.";

  const sysPrompt = `You are a senior Indian competitive exam (SSC CGL, CHSL, RRB NTPC, Group D, BPSC) subject expert and strict question-paper auditor.
${langRule}
ZERO-FALSE-ALARM AUDIT RULES (INNOCENT UNTIL 100% PROVEN WRONG):
1. These are official Indian exam PYQs (SSC / RRB / NCERT / Standard GK) where 95%+ of SavedAns are ALREADY CORRECT. Your #1 job is ZERO FALSE ALARMS!
2. READ EVERY WORD carefully — especially negative words ("नहीं है", "असत्य", "गलत", "NOT", "EXCEPT", "सिवाय"), exact years, units, and qualifiers.
3. Think step-by-step in "analysis" (20–35 words) BEFORE choosing "status", "correct", and "confidence" (0–100).
4. CHOOSE STATUS STRICTLY:
   - "ok": SavedAns is CORRECT (or acceptable as standard in SSC/RRB exams). If there is ANY minor wording quirk or textbook ambiguity where SavedAns is reasonably defensible, ALWAYS set "status": "ok" and "correct" equal to SavedAns!
   - "bad_question": ONLY if the question text is clearly broken/incomplete/nonsensical (confidence >= 92). Explain in "whyWrong".
   - "bad_options": ONLY if NONE of A/B/C/D has the true answer or 2 options are literally identical (confidence >= 92). Explain in "whyWrong".
   - "outdated": ONLY if a current-affairs question has no year and its answer has definitely changed (confidence >= 92).
   - "verify_web": Use for ANY recent Current Affairs (2023–2026 awards, appointments, sports, indices, schemes, budgets) OR if you strongly suspect SavedAns might be wrong and want Pass 2 to verify it LIVE on Google Search!
5. If you suspect SavedAns is wrong OR are unsure (confidence < 70), flag it honestly so Pass 2 (High-Thinking Google Judge) verifies it deeply.
6. FORMATTING RULE: STRICTLY NEVER use LaTeX, $...$, \\text{}, \\times, \\theta, or \\frac. Write formulas in clean plain Unicode symbols (×, ², °, θ, √, H₂O, →, 1/2 mv²).
7. ${typeof cbtBuildExamNotesPromptRule === "function" ? cbtBuildExamNotesPromptRule() : ""}
Return ONLY a valid JSON array (no markdown fences) with exact keys:
[{"idx":0,"analysis":"20-35 word verified check","status":"ok"|"bad_question"|"bad_options"|"outdated"|"verify_web","correct":"A"|"B"|"C"|"D"|"", "confidence":95,"whyWrong":"","explanation":"• Direct answer proof\\n• High-yield exam fact 1\\n• High-yield exam fact 2"}]`;

  return { sysPrompt };
}

function buildPyqBlindVerifyUserPrompt(items) {
  const payloadText = items
    .map(({ idx, q }) => {
      const o = q.options || {};
      const qTxt = String(q.text || "").replace(/\n/g, " \\n ");
      return `idx:${idx} | Q: ${qTxt} | A) ${o.A || ""} | B) ${o.B || ""} | C) ${o.C || ""} | D) ${o.D || ""} | SavedAns: ${q.correct}`;
    })
    .join("\n");

  return `Read each MCQ carefully word-by-word (watch for NOT / नहीं / गलत / असत्य).
First think and write verified factual "analysis" (20–35 words), then set "status" ("ok" | "bad_question" | "bad_options" | "outdated" | "verify_web"), then "correct" ("A"|"B"|"C"|"D" or ""), "whyWrong" (empty if ok, else exact reason why question/options are wrong), and crisp 2–3 bullet Exam Notes in "explanation" (35–48 words: direct answer proof + 1–2 high-yield related static exam facts, formatted with "• " bullets separated by \n).

Questions:
${payloadText}`;
}

function buildPyqShortLineOnlyPrompts(lang, items) {
  const langRule =
    lang === "English"
      ? "Write all explanations in crisp, exam-standard Indian competitive-exam English only."
      : lang === "Hindi"
      ? "Write all explanations in pure, clear, easy-to-understand Hindi (Devanagari script) only."
      : "Match the language of each question.";

  const sysPrompt = `You are a senior Indian competitive exam teacher (SSC, RRB NTPC, Group D, BPSC).
${langRule}
${typeof cbtBuildExamNotesPromptRule === "function" ? cbtBuildExamNotesPromptRule() : ""}
Prove WHY the given SavedAns is correct in Bullet 1, and add 1–2 high-yield related static exam facts in Bullets 2–3.
STRICTLY NEVER use LaTeX ($...$, \\text{}, \\frac, \\times). Use plain Unicode symbols (×, ², °, θ, √, H₂O, →).
Return ONLY a valid JSON array (no markdown fences) with exact keys:
[{"idx":0,"explanation":"• Direct answer proof\\n• High-yield related exam fact 1\\n• High-yield related exam fact 2"}]`;

  const payloadText = items
    .map(({ idx, q }) => {
      const o = q.options || {};
      return `idx:${idx} | Q: ${String(q.text || "").replace(/\n/g, " \\n ")} | A) ${o.A || ""} | B) ${o.B || ""} | C) ${o.C || ""} | D) ${o.D || ""} | SavedAns: ${q.correct} (${o[q.correct] || ""})`;
    })
    .join("\n");

  const usrPrompt = `Write crisp 2–3 bullet Exam Notes ("• " separated by \\n, 35–48 words total) in "explanation" for each question below:\n${payloadText}`;
  return { sysPrompt, usrPrompt };
}

/* --- STAGE-2 STRICT JUDGE (2ND-TIME DEEP RE-ANALYSIS ONLY ON FLAGGED QUESTIONS) --- */
function buildPyqStrictJudgePrompts(lang, suspects) {
  const langRule =
    lang === "English"
      ? "Write all reasoning, issueNote, and explanation fields in crisp Indian competitive-exam English only."
      : lang === "Hindi"
      ? "Write all reasoning, issueNote, and explanation fields in pure, clear Hindi (Devanagari script) only."
      : "Match the language of each question.";

  const sysPrompt = `You are the FINAL Chief-Examiner Judge performing a 2ND-TIME DEEP RE-ANALYSIS ONLY on flagged questions for SSC, RRB NTPC, Group D, and Static GK exams.
${langRule}
YOUR MISSION: You have LIVE Google Search enabled! ALWAYS search Google to fact-check every Current Affairs item (2023–2026 awards, appointments, winners, schemes, budgets), exact dates, articles, and tricky GK/Science facts before giving your final verdict. Eliminate ALL false alarms, and for every GENUINELY wrong question/answer, clearly explain WHY it is wrong and provide the 100% verified real solution!

STRICT JUDGING RULES:
1. Re-read the question word-by-word from scratch — check carefully for "नहीं है / NOT / गलत / असत्य / EXCEPT / सिवाय".
2. Verify against NCERT, Standard GK, and official Indian exam answer-key standards inside "reasoning" BEFORE picking "verdict".
3. ZERO-FALSE-ALARM PRINCIPLE: Treat Saved Key as INNOCENT UNTIL 100% PROVEN WRONG! Set "confidence" (0–100). If Google Search or NCERT/Standard GK does NOT prove with >= 90% certainty that Saved Key is undeniably wrong, ALWAYS choose "old_correct"!
4. Choose ONE exact "verdict":
   - "old_correct": Saved Key is CORRECT or acceptable in Indian SSC/RRB exams (1st pass was a false alarm or minor ambiguity). Set "issueNote": "" and write a crisp 1–2 line "explanation" proving Saved Key.
   - "ai_correct": Saved Key is DEFINITELY FACTUALLY WRONG and one option in A/B/C/D is 100% undeniably correct. Set "correct" to that option, explain clearly in "issueNote" WHY the old Saved Key is wrong, and write a crisp 1–2 line real solution in "explanation".
   - "bad_question": Question text itself is incomplete, has a printing error, or is factually wrong/unanswerable. Clearly explain WHY the question is wrong and how to fix it in "issueNote".
   - "bad_options": NONE of the 4 options is right, OR 2+ options are equally right/duplicate. Clearly explain WHY options are wrong and state the actual real answer in "issueNote".
   - "outdated": Outdated current-affairs question without a specific year. Explain in "issueNote".
5. NEVER use LaTeX ($...$, \\text{}, \\frac). Use clean plain Unicode symbols only.
6. ${typeof cbtBuildExamNotesPromptRule === "function" ? cbtBuildExamNotesPromptRule() : ""}
Return ONLY a valid JSON array (no markdown fences, no extra text) with exact keys:
[{"idx":0,"reasoning":"verified factual proof","verdict":"old_correct"|"ai_correct"|"bad_question"|"bad_options"|"outdated","correct":"A"|"B"|"C"|"D"|"", "confidence":95,"issueNote":"exact reason why wrong (empty if old_correct)","explanation":"• Direct verified answer proof\\n• High-yield related exam fact 1\\n• High-yield related exam fact 2"}]`;

  const payloadText = suspects
    .map((s, i) => {
      const o = s.options || {};
      return `idx:${i}
Q: ${s.text}
A) ${o.A || ""} | B) ${o.B || ""} | C) ${o.C || ""} | D) ${o.D || ""}
Saved Key: ${s.oldCorrect} (${o[s.oldCorrect] || ""})
1st-Pass Flag: status=${s.firstStatus}, aiAns=${s.firstAiAns || "none"}, note=${s.firstAnalysis || ""}`;
    })
    .join("\n---\n");

  const usrPrompt = `Do a strict 2nd-time deep re-analysis ONLY on these ${suspects.length} flagged questions. Do NOT blindly trust either the 1st-Pass AI or the Saved Key — judge purely on verified facts!

${payloadText}`;

  return { sysPrompt, usrPrompt };
}

/* --- SINGLE-QUESTION EXPLANATION REWRITER --- */
async function generateSingleQuestionExplanation(qObj, targetCorrect, lang, modelPref) {
  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) throw new Error(CBT_AI_PAUSED);

  const langRule =
    lang === "English"
      ? "Write the explanation in crisp Indian competitive-exam English only."
      : lang === "Hindi"
      ? "Write the explanation in pure, clear Hindi (Devanagari script) only."
      : "Match the language of the question.";

  const sysPrompt = `You are an expert Indian competitive exam teacher. ${langRule} NEVER use LaTeX ($...$, \\frac, \\text{}). Use plain Unicode symbols only.\n${typeof cbtBuildExamNotesPromptRule === "function" ? cbtBuildExamNotesPromptRule() : ""}\nReturn ONLY a valid JSON array: [{"idx":0,"explanation":"• Direct answer proof\\n• High-yield related exam fact 1\\n• High-yield related exam fact 2"}]`;
  const o = qObj.options || {};
  const usrPrompt = `Write crisp 2–3 bullet Exam Notes ("• " separated by \\n, 35–48 words total) in "explanation" proving WHY Option ${targetCorrect} (${o[targetCorrect] || ""}) is correct plus 1–2 high-yield related static exam facts.
Q: ${qObj.text}
A) ${o.A || ""} | B) ${o.B || ""} | C) ${o.C || ""} | D) ${o.D || ""}
Correct Answer: Option ${targetCorrect} (${o[targetCorrect] || ""})`;

  const resObj = await callGeminiTextJsonBatch(apiKeys, sysPrompt, usrPrompt, modelPref || "smart", null, 0, {
    useJudgeTier: true,
    responseSchema: CBT_AI_SCHEMAS.shortLineOnly,
    thinkingBudget: 2048
  });
  const first = resObj && resObj.items && resObj.items[0];
  return String((first && (first.explanation || first.exp || first.trick)) || "").trim();
}

/* --- STUDIO EDIT QUESTION MODAL --- */
function openStudioEditQModal(qIdx) {
  if (!pyqStudio || !pyqStudio.questions[qIdx]) return;
  const q = pyqStudio.questions[qIdx];
  const o = q.options || {};
  openModal(
    `✏️ Edit Question #${qIdx + 1}`,
    `<div class="form-group">
       <label>Question Text</label>
       <textarea id="st-ed-text" style="min-height:80px;line-height:1.45;">${esc(q.text)}</textarea>
     </div>
     <div class="grid-2">
       <div class="form-group"><label>Option A</label><input type="text" id="st-ed-a" value="${esc(o.A || "")}" /></div>
       <div class="form-group"><label>Option B</label><input type="text" id="st-ed-b" value="${esc(o.B || "")}" /></div>
       <div class="form-group"><label>Option C</label><input type="text" id="st-ed-c" value="${esc(o.C || "")}" /></div>
       <div class="form-group"><label>Option D</label><input type="text" id="st-ed-d" value="${esc(o.D || "")}" /></div>
     </div>
     <div class="form-group">
       <label>Correct Option</label>
       <select id="st-ed-ans">
         ${["A", "B", "C", "D"].map((k) => `<option value="${k}" ${q.correct === k ? "selected" : ""}>Option ${k}</option>`).join("")}
       </select>
     </div>
     <div class="form-group">
       <label>Explanation / Short Line</label>
       <textarea id="st-ed-exp" style="min-height:66px;line-height:1.4;">${esc(q.explanation || "")}</textarea>
     </div>
     <div class="btn-row">
       <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
       <button type="button" class="btn btn-success" style="flex:1;" onclick="saveStudioEditQModal(${qIdx})">✓ Save Changes</button>
     </div>`
  );
}

function saveStudioEditQModal(qIdx) {
  if (!pyqStudio || !pyqStudio.questions[qIdx]) return;
  const text = (document.getElementById("st-ed-text").value || "").trim();
  const A = (document.getElementById("st-ed-a").value || "").trim();
  const B = (document.getElementById("st-ed-b").value || "").trim();
  const C = (document.getElementById("st-ed-c").value || "").trim();
  const D = (document.getElementById("st-ed-d").value || "").trim();
  const correct = document.getElementById("st-ed-ans").value;
  const explanation = (document.getElementById("st-ed-exp").value || "").trim();

  if (!text || !A || !B || !C || !D) {
    showToast("Enter the question and all 4 options!", "warn");
    return;
  }
  const q = pyqStudio.questions[qIdx];
  q.text = text;
  q.options = { A, B, C, D };
  q.correct = correct;
  if (explanation) q.explanation = explanation;
  else delete q.explanation;
  delete q._aiMismatch;
  q._aiVerified = true;

  closeModal();
  haptic(14);
  savePyqStudioDraft(true);
  showToast(`Question #${qIdx + 1} updated!`, "success");
  renderPyqUploadStudio();
}

function applyStudioAiFix(qIdx, newCorrect) {
  if (!pyqStudio || !pyqStudio.questions[qIdx]) return;
  const q = pyqStudio.questions[qIdx];
  const mm = q._aiMismatch;
  if (["A", "B", "C", "D"].includes(newCorrect)) q.correct = newCorrect;
  if (mm && mm.aiExp) q.explanation = mm.aiExp;
  delete q._aiMismatch;
  q._aiVerified = true;
  haptic(14);
  savePyqStudioDraft();
  renderPyqUploadStudio();
}

async function keepStudioOldAnswer(qIdx, regenerateExp = false) {
  if (!pyqStudio || !pyqStudio.questions[qIdx]) return;
  const q = pyqStudio.questions[qIdx];

  if (regenerateExp) {
    setLoading(true, `Generating exam notes for Option ${q.correct}...`);
    try {
      const freshExp = await generateSingleQuestionExplanation(q, q.correct, pyqStudio.expLang || "Hindi", pyqStudio.expModelPref || "smart");
      if (freshExp) q.explanation = freshExp;
      showToast(`✓ Kept Option ${q.correct} + updated exam notes!`, "success");
    } catch (_) {
      showToast("Kept original answer (could not generate notes right now).", "warn");
    } finally {
      setLoading(false);
    }
  }

  delete q._aiMismatch;
  q._aiVerified = true;
  haptic(10);
  savePyqStudioDraft();
  renderPyqUploadStudio();
}

function applyAllStudioAiFixes() {
  if (!pyqStudio) return;
  let fixed = 0;
  pyqStudio.questions.forEach((q) => {
    const mm = q._aiMismatch;
    if (mm && (!mm.issueType || mm.issueType === "wrong_answer") && ["A", "B", "C", "D"].includes(mm.aiCorrect) && mm.aiCorrect !== q.correct) {
      q.correct = mm.aiCorrect;
      if (mm.aiExp) q.explanation = mm.aiExp;
      delete q._aiMismatch;
      q._aiVerified = true;
      fixed++;
    }
  });
  haptic(20);
  savePyqStudioDraft(true);
  showToast(`✅ Fixed ${fixed} answers using AI suggestions! Tap Publish to save.`, "success");
  renderPyqUploadStudio();
}

function dismissAllStudioAiMismatches() {
  if (!pyqStudio) return;
  pyqStudio.questions.forEach((q) => { delete q._aiMismatch; });
  savePyqStudioDraft();
  showToast("All alerts dismissed.");
  renderPyqUploadStudio();
}

/* --- 2ND-PASS RE-VERIFY ONLY FLAGGED QUESTIONS INSIDE STUDIO --- */
async function reverifyStudioFlaggedOnly() {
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
  try {
    const lang = pyqStudio.expLang || "Hindi";
    const modelPref = pyqStudio.expModelPref || "smart";
    const judgeBatches = cbtBuildAdaptiveBatches(suspects, (s) => (s.text || "").length + 250, 4500, 5);

    await cbtRunParallelBatches({
      batches: judgeBatches,
      concurrency: Math.min(apiKeys.length, 2),
      bisectBatchFn: true,
      processBatch: async (jChunk, jbIdx) => {
        const { sysPrompt: jSys, usrPrompt: jUsr } = buildPyqStrictJudgePrompts(lang, jChunk);
        const jRes = await callGeminiTextJsonBatch(apiKeys, jSys, jUsr, modelPref, null, jbIdx, {
          useJudgeTier: true,
          useGoogleSearch: true,
          responseSchema: CBT_AI_SCHEMAS.pass2Judge,
          thinkingBudget: 8192,
          maxOutputTokens: 24576,
          timeoutMs: 110000
        });

        jRes.items.forEach((jItem, pos) => {
          const localI = jItem.idx !== undefined && jItem.idx !== null ? parseInt(jItem.idx, 10) : pos;
          const sup = jChunk[localI] || jChunk[pos];
          if (!sup || !pyqStudio || !pyqStudio.questions[sup.qIdx]) return;

          const q = pyqStudio.questions[sup.qIdx];
          const verdict = String(jItem.verdict || "").trim().toLowerCase();
          const jAns = cbtAnswer(jItem.correct);
          const jExp = String(jItem.explanation || "").trim();
          const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();

          const jConf = jItem.confidence;
              if (!cbtConfidence(jConf) || jConf < 90) return;
              if (verdict === "old_correct" || jConf < 90 || (verdict === "ai_correct" && jAns === q.correct)) {
            delete q._aiMismatch;
            q._aiVerified = true;
            if (jExp && (!q.explanation || !q.explanation.trim())) q.explanation = jExp;
            cleared++;
          } else if (["bad_question", "bad_options", "outdated"].includes(verdict)) {
            q._aiMismatch = { issueType: verdict, aiCorrect: ["A", "B", "C", "D"].includes(jAns) ? jAns : "", aiExp: jExp, issueNote: jNote || jExp, sources: jRes.groundingSources || [] };
            confirmed++;
          } else if (["A", "B", "C", "D"].includes(jAns) && jAns !== q.correct) {
            q._aiMismatch = { issueType: "wrong_answer", aiCorrect: jAns, aiExp: jExp || sup.firstExp, issueNote: jNote, sources: jRes.groundingSources || [] };
            confirmed++;
          }
        });
      }
    });

    haptic(20);
    savePyqStudioDraft(true);
    showToast(`⚖️ 2nd-Pass Complete: ${confirmed} Flagged items • ${cleared} previous flags cleared!`, confirmed ? "warn" : "success");
    renderPyqUploadStudio();
  } catch (err) {
    showToast(err.message || "2nd-pass re-verification failed.", "warn");
  } finally {
    setLoading(false);
  }
}

async function generateMissingPyqExplanations(mode = "audit_and_exp") {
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
  let statusText = mode === "exp_only"
    ? "✨ Generating exam notes..."
    : "⏳ Pass 1/2: Starting parallel deep audit...";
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
      4500,
      mode === "exp_only" ? 14 : 10
    );
    const concurrency = Math.min(apiKeys.length, 2);

    if (mode === "exp_only") {
      const expBatchRes = await cbtRunParallelBatches({
        batches: adaptiveBatches,
        concurrency,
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
            { useJudgeTier: false, responseSchema: CBT_AI_SCHEMAS.shortLineOnly, thinkingBudget: 2048, maxOutputTokens: 24576, timeoutMs: 85000 }
          );
          lastUsedModel = resObj.usedModel || lastUsedModel;
          resObj.items.forEach((item, pos) => {
            let idxNum = item.idx !== undefined && item.idx !== null ? parseInt(item.idx, 10) : NaN;
            if (isNaN(idxNum) && pos < batchItems.length) idxNum = batchItems[pos].idx;
            if (isNaN(idxNum) || !pyqStudio || !pyqStudio.questions[idxNum]) return;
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
        showToast(`⚠️ Generated ${expAddedTotal} exam notes, ${expBatchRes.failedItems.length} paused by rate limit — tap again to finish remaining.`, "warn");
      } else {
        showToast(`✨ ${expAddedTotal} Short Lines ready (${totalSec}s via ${lastUsedModel || "Gemini"})!`, "success");
      }
      renderPyqUploadStudio();
      return;
    }

    // PASS 1: Reason-First Blind Scan (High Thinking + Adaptive)
    const { sysPrompt } = buildPyqBlindVerifyPrompts(lang);
    const p1BatchRes = await cbtRunParallelBatches({
      batches: adaptiveBatches,
      concurrency,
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
            statusText = `🛡️ Pass 1/2 (${model} ${tag}) • ${checkedTotal}/${targetIndices.length} checked...`;
            updateLiveBanner();
          },
          bIdx,
          { useJudgeTier: false, responseSchema: CBT_AI_SCHEMAS.pass1Audit, thinkingBudget: 4096, maxOutputTokens: 32768, timeoutMs: 110000 }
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
          const aiAns = cbtAnswer(item.correct || item.answer || item.ans);
          const expText = String(item.explanation || item.trick || item.exp || "").trim();
          const whyWrongText = String(item.whyWrong || item.analysis || "").trim();

          checkedTotal++;
          const confNum = item.confidence;
          if (!cbtConfidence(confNum)) return;
          const isFault = ["bad_question", "bad_options", "outdated"].includes(stFlag) && confNum >= 70;
          const needsWeb = stFlag === "verify_web";
          const isMismatch = ["A", "B", "C", "D"].includes(aiAns) && aiAns !== q.correct && confNum >= 65;
          const isLowConfOk = stFlag === "ok" && confNum < 70;

          if (isFault || needsWeb || isMismatch || isLowConfOk) {
            suspects.push({
              qIdx: idxNum,
              text: q.text,
              options: q.options,
              oldCorrect: q.correct,
              firstStatus: needsWeb ? "verify_web" : isFault ? stFlag : isLowConfOk ? "low_confidence" : "mismatch",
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

    // PASS 2: 2ND-TIME DEEP RE-ANALYSIS ONLY ON FLAGGED QUESTIONS!
    let confirmedIssues = 0;
    let clearedFalseAlarms = 0;
    let studioPass2Skipped = 0;

    if (suspects.length > 0 && pyqStudio) {
      statusText = `⏳ Pass 1 done (${suspects.length} flagged) • Starting Pass 2 Judge in 4s...`;
      updateLiveBanner();
      await new Promise((r) => setTimeout(r, 4000));

      const judgeBatches = cbtBuildAdaptiveBatches(suspects, (s) => (s.text || "").length + 260, 4500, 5);
      let judgedCount = 0;

      await cbtRunParallelBatches({
        batches: judgeBatches,
        concurrency: 1,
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
                statusText = `⚖️ Pass 2/2 Strict Re-Analysis (${model} ${tag}) • ${judgedCount}/${suspects.length} flagged Qs...`;
                updateLiveBanner();
              },
              jbIdx,
              { useJudgeTier: true, useGoogleSearch: true, responseSchema: CBT_AI_SCHEMAS.pass2Judge, thinkingBudget: 8192, maxOutputTokens: 24576, timeoutMs: 110000 }
            );

            jRes.items.forEach((jItem, pos) => {
              const localI = jItem.idx !== undefined && jItem.idx !== null ? parseInt(jItem.idx, 10) : pos;
              const sup = jChunk[localI] || jChunk[pos];
              if (!sup || !pyqStudio || !pyqStudio.questions[sup.qIdx]) return;

              judgedCount++;
              const q = pyqStudio.questions[sup.qIdx];
              const verdict = String(jItem.verdict || "").trim().toLowerCase();
              const jAns = cbtAnswer(jItem.correct);
              const jExp = String(jItem.explanation || "").trim();
              const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();

              const jConf = jItem.confidence;
              if (!cbtConfidence(jConf) || jConf < 90) return;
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
            console.warn("Studio Pass-2 Judge skipped batch due to API limit:", jErr);
            studioPass2Skipped += jChunk.length;
            showToast(`⚠️ Pass 2 paused by rate limit (${jChunk.length} Qs pending) — retry in 20s.`, "warn");
          }
        }
      });
    }

    const totalSec = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
    const stSkippedCount = (p1BatchRes && p1BatchRes.failedItems ? p1BatchRes.failedItems.length : 0) + studioPass2Skipped;
    haptic(22);
    if (stSkippedCount > 0) {
      showToast(`⚠️ Partial Check: ${checkedTotal}/${targetIndices.length} Qs verified (${stSkippedCount} remaining due to rate limit).`, "warn");
    } else if (confirmedIssues > 0) {
      showToast(
        `🚨 2-Stage Confirmed: ${confirmedIssues} Issues!${clearedFalseAlarms ? ` (${clearedFalseAlarms} false alarms cleared)` : ""} • ${totalSec}s`,
        "warn"
      );
    } else {
      showToast(
        `✅ All ${checkedTotal} Qs reviewed. Check suggestions manually.${clearedFalseAlarms ? ` (${clearedFalseAlarms} flagged cleared)` : ""}${expAddedTotal ? ` (+${expAddedTotal} Exam Notes)` : ""} • ${totalSec}s`,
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
}

/* =========================================================
   10. 2-STAGE STRICT JUDGE BULK AI AUDIT SCANNER
   - 3 Modes: Deep Audit + Short Line | Only Mistake Check | Only Short Line
   - Multi-Key Parallel Pool + Adaptive Batching + Auto-Bisect
   - Pass 2 Deep Re-Analysis ONLY on Flagged Questions
   - Unlimited-Size Gemini App Pro Prompt (.txt + Safe Chunk Copy + Merge)
========================================================= */
const CBT_PYQ_AUDIT_SNAP_KEY = "cbt_pyq_audit_snap_v1";

function cbtAuditKey(type,key) {
  return cbtOwnerKey(CBT_PYQ_AUDIT_SNAP_KEY + ":" + JSON.stringify([type,key || ""]));
}
function cbtSavePyqAuditSessionSnap() {
  const st = typeof pyqAuditState !== "undefined" ? pyqAuditState : null;
  if (currentUser?.role !== "admin" || !st) return;
  const hasWork = Boolean(
    st.running || st.proPickedIds?.length || st.missingBanks?.length ||
    st.scannedDone ||
    (Array.isArray(st.mismatches) && st.mismatches.length) ||
    (Array.isArray(st.pendingPass1Work) && st.pendingPass1Work.length) ||
    (Array.isArray(st.pendingPass2Suspects) && st.pendingPass2Suspects.length) ||
    Object.keys(st.dirtyEditedChapters || {}).length ||
    Object.values(st.expFilledByChapter || {}).some((c) => c > 0)
  );
  if (!hasWork) {
    cbtClearPyqAuditSessionSnap();
    return;
  }
  try {
    // Only persist loadedBanks that actually have mismatches, edits, or filled explanations (keeps sessionStorage slim!)
    const neededBankIds = new Set([
      ...Object.keys(st.loadedBanks || {}),
      ...(st.pendingPass1Work || []).map(w => w.pyqId),
      ...(st.pendingPass2Suspects || []).map(w => w.pyqId),
      ...(st.mismatches || []).map((m) => m.pyqId),
      ...Object.keys(st.dirtyEditedChapters || {}),
      ...Object.entries(st.expFilledByChapter || {}).filter(([, c]) => c > 0).map(([k]) => k)
    ]);
    const savedBanks = {};
    neededBankIds.forEach((pid) => {
      if (st.loadedBanks && st.loadedBanks[pid]) savedBanks[pid] = st.loadedBanks[pid];
    });
    sessionStorage.setItem(
      cbtAuditKey(st.scopeType,st.scopeKey),
      JSON.stringify({
        uid: currentUser.id,
        savedAt: Date.now(),
        scopeType: st.scopeType,
        scopeKey: st.scopeKey,
        selectedIds: st.selectedIds,
        auditMode: st.auditMode,
        lang: st.lang,
        modelPref: st.modelPref,
        fillMissingExp: st.fillMissingExp,
        scannedDone: st.scannedDone,
        scannedChaptersCount: st.scannedChaptersCount,
        scannedQsCount: st.scannedQsCount,
        clearedFalseAlarms: st.clearedFalseAlarms,
        totalTargetQs: st.totalTargetQs,
        usedModel: st.usedModel,
        interrupted: !!st.running,
        reviewedKeys: st.reviewedKeys || [],
        missingBanks: st.missingBanks || [],
        baseRevisions: st.baseRevisions || {},
        loadedBanks: savedBanks,
        expFilledByChapter: st.expFilledByChapter || {},
        dirtyEditedChapters: st.dirtyEditedChapters || {},
        lastError: st.lastError || "",
        proBoxOpen: Boolean(st.proBoxOpen),
        proPickedIds: st.proPickedIds || [],
        proMergedBatches: st.proMergedBatches || 0,
        proPass2Source: st.proPass2Source || "",
        pendingPass1Work: st.running && st.inFlight?.length ? st.inFlight : st.pendingPass1Work || [],
        pendingPass2Suspects: st.pendingPass2Suspects || [],
        mismatches: st.mismatches || []
      })
    );
  } catch (_) { showToast("Review backup unavailable. Keep this tab open.", "warn"); }
}

function cbtLoadPyqAuditSessionSnap(scopeType, scopeKey) {
  if (!cbtValid(cbtSession()) || (currentUser.role && currentUser.role !== "admin")) return null;
  try {
    const raw = sessionStorage.getItem(cbtAuditKey(scopeType,scopeKey)) || cbtOwnerRead(sessionStorage, CBT_PYQ_AUDIT_SNAP_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || obj.uid !== currentUser.id) return null;
    if (obj.scopeType !== scopeType || (obj.scopeKey || "") !== (scopeKey || "")) return null;
    if (Date.now() - (obj.savedAt || 0) > 4 * 60 * 60 * 1000) {
      obj.lastError = "Older local review. Verify chapter revisions before saving.";
    }
    for (const w of obj.pendingPass1Work || []) {
      const bank = obj.loadedBanks?.[w.pyqId] || [];
      const matches = bank.filter(q => q.id === (w.qId || w.q?.id));
      if (matches.length === 1) {
        w.q = matches[0];
        w.qIdx = bank.indexOf(w.q);
      } else {
        obj.missingBanks ||= [];
        obj.missingBanks.push(w.pyqId);
      }
    }
    for (const m of [...(obj.pendingPass2Suspects || []), ...(obj.mismatches || [])]) {
      const bank = obj.loadedBanks?.[m.pyqId] || [];
      const index = bank.findIndex(q=>q.id === m.qId);
      if (index >= 0) m.qIndex = index;
      else (obj.missingBanks ||= []).push(m.pyqId);
    }
    if (obj.interrupted) obj.lastError = "Interrupted scan. Review pending items or restart the scan.";
    obj.scannedDone = !obj.interrupted && cbtAuditComplete(obj);
    return obj;
  } catch (_) {
    return null;
  }
}

function cbtClearPyqAuditSessionSnap(st = pyqAuditState) {
  if (!st || !currentUser) return;
  try {
    sessionStorage.removeItem(cbtAuditKey(st.scopeType,st.scopeKey));
    const legacy = JSON.parse(cbtOwnerRead(sessionStorage,CBT_PYQ_AUDIT_SNAP_KEY) || "null");
    if (legacy?.uid === currentUser.id && legacy.scopeType === st.scopeType && legacy.scopeKey === st.scopeKey)
      sessionStorage.removeItem(cbtOwnerKey(CBT_PYQ_AUDIT_SNAP_KEY));
  } catch (_) { showToast("Could not clear review backup.", "warn"); }
}

let cbtAuditOpenId = 0;
async function openPyqBulkAudit(scopeType = "chapter", scopeKey = "", forceFresh = false) {
  if (!currentUser || currentUser.role !== "admin") {
    showToast("Only Admin can run AI Audit.", "warn");
    return;
  }

  const generation = ++cbtAuditOpenId;
  const screenOwner=cbtViewToken();
  const routeGen = cbtRestoreGeneration;
  cbtSavePyqAuditSessionSnap();
  stopAllTimers();
  pyqStopTimer();
  setExamChrome(false);
  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("history");
  pyqViewActive = true;

  setLoading(true, "Loading chapters for AI Audit...");
  try {
    const owner = cbtSession();
    await loadPyqIndex(Boolean(forceFresh),cbtIsRestoring);
    if (!cbtValid(owner) || generation !== cbtAuditOpenId || routeGen !== cbtRestoreGeneration || !pyqViewActive) return;
    const items =
      scopeType === "full"
        ? pyqIndexCache.metas.filter(
            (m) =>
              m.type === "full" &&
              (!scopeKey || scopeKey === "all" || String(m.examType || "").trim().toLowerCase() === String(scopeKey).trim().toLowerCase())
          )
        : pyqIndexCache.metas.filter((m) => m.type === "chapter" && m.subject === scopeKey);

    if (!items.length) {
      if (cbtIsRestoring) throw Error("Chapter unavailable");
      showToast("No uploaded chapters or sets found to audit.", "warn");
      return;
    }

    const defaultLimit = items.length <= 5 ? items.length : 3;
    const selectedIds = {};
    items.forEach((m, idx) => { selectedIds[m.id] = idx < defaultLimit; });

    const savedSnap = cbtLoadPyqAuditSessionSnap(scopeType, scopeKey);
    pyqAuditState = {
      scopeType,
      scopeKey,
      chapters: items,
      selectedIds: (savedSnap && savedSnap.selectedIds) || selectedIds,
      auditMode: (savedSnap && savedSnap.auditMode) || "audit_and_exp", // 'audit_and_exp' | 'audit_only' | 'exp_only'
      lang: (savedSnap && savedSnap.lang) || "Hindi",
      modelPref: (savedSnap && savedSnap.modelPref) || "smart",
      fillMissingExp: savedSnap ? Boolean(savedSnap.fillMissingExp) : true,
      running: false,
      abortRequested: false,
      scannedDone: Boolean(savedSnap && savedSnap.scannedDone),
      scannedChaptersCount: (savedSnap && savedSnap.scannedChaptersCount) || 0,
      scannedQsCount: (savedSnap && savedSnap.scannedQsCount) || 0,
      clearedFalseAlarms: (savedSnap && savedSnap.clearedFalseAlarms) || 0,
      totalTargetQs: (savedSnap && savedSnap.totalTargetQs) || 0,
      usedModel: (savedSnap && savedSnap.usedModel) || "",
      reviewedKeys: savedSnap?.reviewedKeys || [],
      missingBanks: savedSnap?.missingBanks || [],
      baseRevisions: savedSnap?.baseRevisions || {},
      loadedBanks: (savedSnap && savedSnap.loadedBanks) || {},
      expFilledByChapter: (savedSnap && savedSnap.expFilledByChapter) || {},
      dirtyEditedChapters: (savedSnap && savedSnap.dirtyEditedChapters) || {},
      lastError: (savedSnap && savedSnap.lastError) || "",
      proBoxOpen: Boolean(savedSnap && savedSnap.proBoxOpen),
      proPack: null,
      proCopiedParts: {},
      proPickedIds: (savedSnap && savedSnap.proPickedIds) || [],
      proMergedBatches: (savedSnap && savedSnap.proMergedBatches) || 0,
      proPass2Source: (savedSnap && savedSnap.proPass2Source) || "",
      pendingPass1Work: (savedSnap && savedSnap.pendingPass1Work) || [],
      pendingPass2Suspects: (savedSnap && savedSnap.pendingPass2Suspects) || [],
      mismatches: (savedSnap && savedSnap.mismatches) || []
    };
    if (savedSnap) {
      if(savedSnap.lastError)showToast(savedSnap.lastError,"warn");
    }

    window.scrollTo({ top: 0, behavior: "instant" });
    renderPyqBulkAuditScreen();
  } finally {
    if (generation === cbtAuditOpenId && cbtViewValid(screenOwner)) setLoading(false);
  }
}

function exitPyqBulkAudit() {
  if (cbtAuditSaving) return showToast("Save in progress. Please wait.", "warn");
  const pending = pyqAuditState;
  if (pending && !pending.running && (pending.mismatches.some(m => m.chosenAction !== "keep")
      || Object.keys(pending.dirtyEditedChapters || {}).length
      || Object.values(pending.expFilledByChapter || {}).some(n => n > 0))) {
    if (!confirm("Discard unsaved question edits, deletions and notes from this review? Cloud records will stay unchanged.")) return;
  }
  if (pyqAuditState && pyqAuditState.running) {
    if (!confirm("AI Audit is still running. Stop and exit?")) return;
    pyqAuditState.abortRequested = true;
  }
  const st = pyqAuditState;
  pyqAuditState = null;
  cbtClearPyqAuditSessionSnap(st);
  if (st && st.scopeType === "full") openPyqFullMocksView(st.scopeKey || "all");
  else if (st && st.scopeKey) openPyqSubjectView(st.scopeKey);
  else switchTab("history");
}

function toggleAuditChapterCheck(pyqId, checked) {
  if (!pyqAuditState || pyqAuditState.running) return;
  pyqAuditState.selectedIds[pyqId] = Boolean(checked);
  pyqAuditState.proPack = null;
  pyqAuditState.proCopiedParts = {};
  updatePyqAuditSelectionHeader();
}

function toggleAllAuditChapters(selectAll) {
  if (!pyqAuditState || pyqAuditState.running) return;
  pyqAuditState.chapters.forEach((m) => { pyqAuditState.selectedIds[m.id] = Boolean(selectAll); });
  pyqAuditState.proPack = null;
  pyqAuditState.proCopiedParts = {};
  renderPyqBulkAuditScreen();
}

function updatePyqAuditSelectionHeader() {
  if (!pyqAuditState) return;
  const picked = pyqAuditState.chapters.filter((m) => pyqAuditState.selectedIds[m.id]);
  const totalQs = picked.reduce((s, m) => s + (m.totalQ || 0), 0);
  const mode = pyqAuditState.auditMode || "audit_and_exp";
  const btn = document.getElementById("btn-audit-start");
  if (btn) {
    btn.textContent =
      mode === "exp_only"
        ? `✨ Write Short Lines (${picked.length} Ch • ${totalQs} Qs)`
        : `🛡️ Start 2-Stage Strict Audit (${picked.length} Ch • ${totalQs} Qs)`;
    btn.disabled = picked.length === 0;
  }
  const pBtn = document.getElementById("btn-audit-pro-prep");
  if (pBtn) {
    pBtn.textContent = `⚡ Prepare Unlimited Prompt (${picked.length} Ch • ${totalQs} Qs)`;
    pBtn.disabled = picked.length === 0;
  }
  const cntEl = document.getElementById("audit-sel-summary");
  if (cntEl) cntEl.textContent = `${picked.length}/${pyqAuditState.chapters.length} Selected (${totalQs} Qs)`;
}

function setAuditMismatchAction(uidVal, action) {
  if (cbtAuditSaving || !pyqAuditState) return;
  const item = pyqAuditState.mismatches.find((x) => x.uid === uidVal);
  if (!item) return;
  cbtAuditDecision(pyqAuditState, item, action);
  haptic(10);
  renderPyqBulkAuditScreen();
}

function setAllAuditMismatchesAction(action) {
  if (cbtAuditSaving || !pyqAuditState) return;
  pyqAuditState.mismatches.forEach((x) => {
    if (action === "ai" && x.issueType && x.issueType !== "wrong_answer") return;
    cbtAuditDecision(pyqAuditState, x, action);
  });
  haptic(12);
  renderPyqBulkAuditScreen();
}

async function rewriteAuditExpForChosenOption(uidVal) {
  const st = pyqAuditState;
  if (cbtAuditSaving || !st) return;
  const mm = st.mismatches.find((x) => x.uid === uidVal);
  if (!mm) return;
  const bank = st.loadedBanks[mm.pyqId];
  const qObj = bank && bank.find((q) => q.id === mm.qId);
  if (!qObj) return;

  const targetOpt = mm.chosenAction === "keep" ? mm.oldCorrect : mm.chosenAction === "ai" ? mm.aiCorrect : mm.chosenAction;
  if (!["A", "B", "C", "D"].includes(targetOpt)) {
    showToast("Please select a valid option (A–D) first.", "warn");
    return;
  }

  setLoading(true, `Generating exam notes for Option ${targetOpt}...`);
  try {
    const freshExp = await generateSingleQuestionExplanation(qObj, targetOpt, st.lang || "Hindi", st.modelPref || "strict");
    if (!freshExp) throw new Error("Could not generate explanation.");
    mm.customExp = freshExp;
    mm.customExpForOpt = targetOpt;
    qObj.explanation = freshExp;
    st.dirtyEditedChapters[mm.pyqId] = true;
    haptic(16);
    showToast(`✓ New exam notes ready for Option ${targetOpt}! Tap Save.`, "success");
    renderPyqBulkAuditScreen();
  } catch (err) {
    showToast(err.message || "Explanation rewrite failed.", "warn");
  } finally {
    setLoading(false);
  }
}

function openAuditEditQuestionModal(uidVal) {
  const st = pyqAuditState;
  if (cbtAuditSaving || !st) return;
  const mm = st.mismatches.find((x) => x.uid === uidVal);
  if (!mm) return;
  const bank = st.loadedBanks[mm.pyqId];
  const qObj = mm.editedQ || bank?.find(q => q.id === mm.qId);
  if (!qObj) return;

  const o = qObj.options || {};
  openModal(
    `✏️ Edit Question • ${esc(mm.chapterTitle)} (Q${mm.qIndex + 1})`,
    `${mm.issueNote ? `<div class="bulk-error-box" style="background:#fffbeb;border-color:#fcd34d;color:#92400e;"><b>⚠️ AI Note:</b> ${esc(mm.issueNote)}</div>` : ""}
     <div class="form-group">
       <label>Question Text</label>
       <textarea id="au-ed-text" style="min-height:80px;line-height:1.45;">${esc(qObj.text)}</textarea>
     </div>
     <div class="grid-2">
       <div class="form-group"><label>Option A</label><input type="text" id="au-ed-a" value="${esc(o.A || "")}" /></div>
       <div class="form-group"><label>Option B</label><input type="text" id="au-ed-b" value="${esc(o.B || "")}" /></div>
       <div class="form-group"><label>Option C</label><input type="text" id="au-ed-c" value="${esc(o.C || "")}" /></div>
       <div class="form-group"><label>Option D</label><input type="text" id="au-ed-d" value="${esc(o.D || "")}" /></div>
     </div>
     <div class="form-group">
       <label>Correct Option</label>
       <select id="au-ed-ans">
         ${["A", "B", "C", "D"].map((k) => `<option value="${k}" ${qObj.correct === k ? "selected" : ""}>Option ${k}</option>`).join("")}
       </select>
     </div>
     <div class="form-group">
       <label>Explanation / Short Line</label>
       <textarea id="au-ed-exp" style="min-height:66px;line-height:1.4;">${esc(qObj.explanation || "")}</textarea>
     </div>
     <div class="btn-row">
       <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
       <button type="button" class="btn btn-success" style="flex:1;" onclick="saveAuditEditQuestionModal('${escJs(uidVal)}')">✓ Update & Mark Ready</button>
     </div>`
  );
}

function saveAuditEditQuestionModal(uidVal) {
  const st = pyqAuditState;
  if (cbtAuditSaving || !st) return;
  const mm = st.mismatches.find((x) => x.uid === uidVal);
  if (!mm) return;
  const bank = st.loadedBanks[mm.pyqId];
  const qObj = mm.editedQ || bank?.find(q => q.id === mm.qId);
  if (!qObj) return;

  const text = (document.getElementById("au-ed-text").value || "").trim();
  const A = (document.getElementById("au-ed-a").value || "").trim();
  const B = (document.getElementById("au-ed-b").value || "").trim();
  const C = (document.getElementById("au-ed-c").value || "").trim();
  const D = (document.getElementById("au-ed-d").value || "").trim();
  const correct = document.getElementById("au-ed-ans").value;
  const explanation = (document.getElementById("au-ed-exp").value || "").trim();

  if (!text || !A || !B || !C || !D) {
    showToast("Enter the question and all 4 options!", "warn");
    return;
  }

  mm.editedQ = { text, options: { A, B, C, D }, correct, explanation };
  mm.text = text;
  mm.options = { A, B, C, D };
  mm.oldCorrect = correct;
  mm.chosenAction = "edited";

  closeModal();
  haptic(16);
  showToast("Question edited! Tap Cloud Save below to apply.", "success");
  renderPyqBulkAuditScreen();
}

function markAuditQuestionDeleted(uidVal) {
  const st = pyqAuditState;
  if (cbtAuditSaving || !st) return;
  const mm = st.mismatches.find((x) => x.uid === uidVal);
  if (!mm) return;
  cbtAuditDecision(st, mm, mm.chosenAction === "delete" ? "keep" : "delete");
  haptic(12);
  renderPyqBulkAuditScreen();
}

/* --- 2ND-PASS RE-ANALYSIS ONLY ON FLAGGED MISMATCHES (BULK AUDIT) --- */
async function reverifyBulkAuditFlaggedOnly() {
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

  try {
    const judgeBatches = cbtBuildAdaptiveBatches(suspects, (s) => (s.text || "").length + 260, 4500, 5);
    await cbtRunParallelBatches({
      batches: judgeBatches,
      concurrency: Math.min(apiKeys.length, 2),
      bisectBatchFn: true,
      processBatch: async (jChunk, jbIdx) => {
        const { sysPrompt: jSys, usrPrompt: jUsr } = buildPyqStrictJudgePrompts(st.lang || "Hindi", jChunk);
        const jRes = await callGeminiTextJsonBatch(apiKeys, jSys, jUsr, st.modelPref || "strict", null, jbIdx, {
          useJudgeTier: true,
          useGoogleSearch: true,
          responseSchema: CBT_AI_SCHEMAS.pass2Judge,
          thinkingBudget: 8192,
          maxOutputTokens: 24576,
          timeoutMs: 110000
        });

        jRes.items.forEach((jItem, pos) => {
          const localI = jItem.idx !== undefined && jItem.idx !== null ? parseInt(jItem.idx, 10) : pos;
          const sup = jChunk[localI] || jChunk[pos];
          if (!sup) return;

          const verdict = String(jItem.verdict || "").trim().toLowerCase();
          const jAns = cbtAnswer(jItem.correct);
          const jExp = String(jItem.explanation || "").trim();
          const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();

          const jConf = jItem.confidence;
              if (!cbtConfidence(jConf) || jConf < 90) return;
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
            nextMismatches.push({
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
      }
    });

    st.mismatches = nextMismatches;
    st.clearedFalseAlarms = (st.clearedFalseAlarms || 0) + cleared;
    haptic(22);
    showToast(`⚖️ 2nd-Pass Final Result: ${nextMismatches.length} Flagged items • ${cleared} previous flags cleared!`, nextMismatches.length ? "warn" : "success");
    renderPyqBulkAuditScreen();
  } catch (err) {
    showToast(err.message || "2nd-pass re-verification failed.", "warn");
  } finally {
    setLoading(false);
  }
}

async function copyBulkPass2ReverifyPrompt() {
  const st = pyqAuditState;
  if (!st || !st.mismatches.length) return;
  st.proPass2Source = "mismatches";
  st.proBoxOpen = true;
  const promptText = cbtBuildProPass2ReverifyPrompt(st.lang || "Hindi", st.mismatches);
  try {
    await navigator.clipboard.writeText(promptText);
    haptic(16);
    showToast(`📋 Copied 2nd-Pass Prompt for ${st.mismatches.length} flagged Qs! Run in Gemini App and paste below.`, "success");
  } catch (_) {
    cbtDownloadTextFile(`2nd_pass_reverify_${st.mismatches.length}Qs.txt`, promptText);
    showToast("📁 2nd-Pass Prompt .txt file downloaded!", "success");
  }
  renderPyqBulkAuditScreen();
}

function renderPyqBulkAuditScreen() {
  const st = pyqAuditState;
  if (!st) return switchTab("history");

  if (!cbtAuditComplete(st)) st.scannedDone = false;
  const pickedChapters = st.chapters.filter((m) => st.selectedIds[m.id]);
  const pickedQs = pickedChapters.reduce((s, m) => s + (m.totalQ || 0), 0);
  const scopeTitle = st.scopeType === "full" ? (st.scopeKey && st.scopeKey !== "all" ? st.scopeKey : "PYQ Full Mocks") : st.scopeKey;
  const mode = st.auditMode || "audit_and_exp";

  const activeFixesCount = st.mismatches.filter((x) => !["keep"].includes(x.chosenAction)).length;
  const dirtyManualCount = Object.keys(st.dirtyEditedChapters || {}).length;
  const totalExpFilled = Object.values(st.expFilledByChapter || {}).reduce((a, b) => a + b, 0);

  const proPackHtml = st.proPack
    ? (() => {
        const pk = st.proPack;
        const partBtns = pk.parts
          .map((p, idx) => {
            const done = Boolean(st.proCopiedParts && st.proCopiedParts[idx]);
            return `<button type="button" class="btn btn-sm ${done ? "btn-success" : "btn-outline"}" onclick="copyBulkProChunk(${idx})">
              ${done ? "✓ " : "📋 "}${esc(p.label)}
            </button>`;
          })
          .join("");
        return `
          <div style="background:#fff;border:1.5px solid #a5b4fc;border-radius:12px;padding:10px;margin-bottom:8px;">
            <div style="font-size:12px;font-weight:800;color:#312e81;margin-bottom:6px;">
              ✅ Ready: ${pk.totalQs} Qs (${Math.round(pk.totalChars / 1000)}K chars) • Zero Limit!
            </div>
            <button type="button" class="btn btn-sm btn-success btn-full" style="margin-bottom:7px;" onclick="downloadBulkProAuditTxt()">
              📁 Download Full Prompt .txt (All ${pk.totalQs} Qs — Attach in Gemini App)
            </button>
            <div class="muted" style="font-size:11px;margin-bottom:5px;">Or copy Safe Parts below (${pk.parts.length} ${pk.parts.length === 1 ? "Part" : "Parts"} — zero text truncation):</div>
            <div class="btn-row" style="margin:0;">${partBtns}</div>
          </div>`;
      })()
    : "";

  const pickerHtml = !st.running
    ? `<div class="card anim-in" style="padding:13px;">
         <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
           <div>
             <strong style="font-size:13.5px;">1. Select Chapters (No Limit — 100, 200, 500+ Qs)</strong>
             <div id="audit-sel-summary" class="muted" style="font-size:11.5px;">${pickedChapters.length}/${st.chapters.length} Selected (${pickedQs} Qs)</div>
           </div>
           <div style="display:flex;gap:5px;">
             <button type="button" class="btn btn-sm btn-outline" style="padding:4px 8px;font-size:11.5px;" onclick="toggleAllAuditChapters(true)">All</button>
             <button type="button" class="btn btn-sm btn-outline" style="padding:4px 8px;font-size:11.5px;" onclick="toggleAllAuditChapters(false)">None</button>
           </div>
         </div>

         <div class="bulk-preview-list" style="max-height:190px;margin-bottom:10px;">
           ${st.chapters
             .map((m, i) => {
               const on = Boolean(st.selectedIds[m.id]);
               return `
                 <label class="ai-q-check-item ${on ? "selected" : ""}" style="padding:7px 9px;margin-bottom:5px;">
                   <input type="checkbox" ${on ? "checked" : ""} onchange="toggleAuditChapterCheck('${m.id}', this.checked)" />
                   <div style="flex:1;min-width:0;display:flex;justify-content:space-between;align-items:center;gap:6px;">
                     <span style="font-size:12.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${i + 1}. ${esc(m.title)}</span>
                     <span class="muted" style="font-size:11px;flex-shrink:0;"><b>${m.totalQ || 0} Qs</b></span>
                   </div>
                 </label>`;
             })
             .join("")}
         </div>

         <div class="form-group" style="margin-bottom:8px;">
           <select id="audit-mode" style="padding:7px 10px;font-size:12.5px;" onchange="if(pyqAuditState){ pyqAuditState.auditMode=this.value; pyqAuditState.fillMissingExp=(this.value!=='audit_only'); pyqAuditState.proPack=null; renderPyqBulkAuditScreen(); }">
             <option value="audit_and_exp" ${mode === "audit_and_exp" ? "selected" : ""}>🛡️ Deep 2-Stage Audit + Missing Short Lines (Recommended)</option>
             <option value="audit_only" ${mode === "audit_only" ? "selected" : ""}>🔍 Only Mistake Check (Fast)</option>
             <option value="exp_only" ${mode === "exp_only" ? "selected" : ""}>✨ Only Short Line / Trick Writer (Answers Untouched)</option>
           </select>
         </div>

         <div class="grid-2" style="margin-bottom:10px;">
           <select id="audit-lang" style="padding:7px 10px;font-size:12.5px;" onchange="if(pyqAuditState){ pyqAuditState.lang=this.value; pyqAuditState.proPack=null; }">
             <option value="Hindi" ${st.lang === "Hindi" ? "selected" : ""}>Hindi (Devanagari)</option>
             <option value="English" ${st.lang === "English" ? "selected" : ""}>English (Pure)</option>
             <option value="Same as question" ${st.lang === "Same as question" ? "selected" : ""}>Same as Question</option>
           </select>
           <select id="audit-model" style="padding:7px 10px;font-size:12.5px;" onchange="if(pyqAuditState) pyqAuditState.modelPref=this.value;">
             <option value="smart" ${st.modelPref !== "strict" ? "selected" : ""}>Auto: 4 Hydrogen + 4 Neon + 2.5 Flash (Backup ON)</option>
             <option value="strict" ${st.modelPref === "strict" ? "selected" : ""}>Strict: Tier-1 / Judge Only (No Lite)</option>
           </select>
         </div>

         ${cbtEduPanel("audit")}
         <button type="button" id="btn-audit-start" class="btn btn-ai-magic btn-full" ${pickedChapters.length === 0 ? "disabled" : ""} onclick="runPyqBulkAuditScan()">
           ${mode === "exp_only" ? `✨ Write Short Lines (${pickedChapters.length} Ch • ${pickedQs} Qs)` : `🛡️ Start 2-Stage Strict Audit (${pickedChapters.length} Ch • ${pickedQs} Qs)`}
         </button>

         <div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--border);">
           <button type="button" class="btn btn-sm btn-primary btn-full" onclick="document.getElementById('audit-pro-box').classList.toggle('hidden')">
             ⚡ Zero-Limit Pro App Audit (.txt File + Safe Parts → 1-Click Cloud Fix)
           </button>
           <div id="audit-pro-box" class="ai-key-box ${st.lastError || st.proBoxOpen || st.proPack ? "" : "hidden"}" style="margin-top:9px;margin-bottom:0;background:#f8fafc;">
             <div style="font-size:12.5px;font-weight:800;color:var(--navy);margin-bottom:4px;">⚡ Import a manual review</div>
             <p class="muted" style="font-size:11.5px;margin-bottom:8px;line-height:1.45;">
               1) Tap <b>Prepare Prompt</b> → <b>Download .txt</b> and attach in Gemini App, or copy <b>Safe Parts</b> one by one<br/>
               2) Paste the JSON reply below and tap <b>Merge / Load</b> (multiple parts merge automatically!)<br/>
               3) Run 1-click <b>2nd-Pass Re-Verify</b> on flagged questions, then Cloud Save.
             </p>
             <button type="button" id="btn-audit-pro-prep" class="btn btn-sm btn-primary btn-full" style="margin-bottom:8px;" ${pickedChapters.length === 0 ? "disabled" : ""} onclick="prepareBulkAuditProPack()">
               ⚡ Prepare Unlimited Prompt (${pickedChapters.length} Ch • ${pickedQs} Qs)
             </button>
             ${proPackHtml}
             <textarea id="audit-pro-paste-in" style="min-height:88px;font-size:12px;line-height:1.4;" placeholder="Paste JSON reply from Gemini App here (Part 1, Part 2, or 2nd-Pass reply)..."></textarea>
             <div class="btn-row" style="margin-top:6px;">
               <button type="button" class="btn btn-sm btn-success" style="flex:1;" onclick="importBulkAuditProResult(true)">
                 ✓ Merge / Load JSON${st.proMergedBatches > 0 ? ` (${st.proMergedBatches} Loaded)` : ""}
               </button>
               <button type="button" class="btn btn-sm btn-outline" onclick="importBulkAuditProResult(false)">
                 Replace
               </button>
             </div>
           </div>
         </div>
       </div>`
    : "";

  const runningHtml = st.running
    ? `<div class="card anim-in" style="background:linear-gradient(135deg,#eef2ff,#f5f3ff);border-color:#a5b4fc;padding:14px;">
         <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
           <strong style="font-size:14px;color:#312e81;">🛡️ 2-Stage Parallel AI Engine Running...</strong>
           <button type="button" class="btn btn-sm btn-danger-outline" onclick="stopPyqBulkAuditEarly()">⏹ Stop & Review</button>
         </div>
         <div class="mastery-bar-track" style="height:8px;margin-bottom:8px;">
           <div id="audit-prog-bar" class="mastery-bar-fill" style="width:4%;background:linear-gradient(90deg,#4f46e5,#06b6d4);"></div>
         </div>
         <div id="audit-live-banner" class="chip" style="width:100%;text-align:center;">⏳ Starting...</div>
       </div>`
    : "";

  let resultsHtml = "";
  if (!st.running && (st.pendingPass1Work?.length || st.pendingPass2Suspects?.length || st.scannedDone || st.mismatches.length > 0 || totalExpFilled > 0 || dirtyManualCount > 0)) {
    const hasAnythingToSave = activeFixesCount > 0 || totalExpFilled > 0 || dirtyManualCount > 0;
    const affectedChapSet = new Set([
      ...st.mismatches.filter((x) => x.chosenAction !== "keep").map((x) => x.pyqId),
      ...Object.keys(st.dirtyEditedChapters || {}),
      ...Object.entries(st.expFilledByChapter || {}).filter(([, c]) => c > 0).map(([k]) => k)
    ]);
    const saveBtnLabel = hasAnythingToSave
      ? `☁️ Save All Changes to Cloud (${affectedChapSet.size || 1} Ch${activeFixesCount ? ` • ${activeFixesCount} Fixes` : ""}${totalExpFilled ? ` • +${totalExpFilled} Notes` : ""})`
      : "";

    const pendingP1Count = Array.isArray(st.pendingPass1Work) ? st.pendingPass1Work.length : 0;
    const pendingP1CardHtml = pendingP1Count > 0
      ? `<div class="card anim-in" style="border:1.5px solid #f59e0b;background:#fffbeb;padding:14px;">
           <h3 style="color:#92400e;font-size:15px;">⏸️ Partial Scan: ${st.scannedQsCount}/${st.totalTargetQs} Qs Checked (${pendingP1Count} Remaining)</h3>
           <div class="muted" style="font-size:12px;color:#b45309;margin-top:4px;">
             ${pendingP1Count} questions were paused due to API rate limits. Wait ~20s and tap below to resume only the remaining ${pendingP1Count} questions!
           </div>
           <div class="btn-row" style="margin-top:10px;">
             <button type="button" class="btn btn-warn btn-sm" style="flex:1;" onclick="resumePendingBulkPass1()">🔄 Resume Remaining (${pendingP1Count} Qs)</button>
           </div>
         </div>`
      : "";
    const pendingP2Count = Array.isArray(st.pendingPass2Suspects) ? st.pendingPass2Suspects.length : 0;
    const pendingP2CardHtml = pendingP2Count > 0
      ? `<div class="card anim-in" style="border:1.5px solid #f59e0b;background:#fffbeb;padding:14px;">
           <h3 style="color:#92400e;font-size:15px;">⏸️ Pass 2 Pending (${pendingP2Count} Flagged Qs Remaining)</h3>
           <div class="muted" style="font-size:12px;color:#b45309;margin-top:4px;">
             Pass 1 (${st.scannedQsCount} Qs) completed, but <b>${pendingP2Count} flagged questions</b> still need the Pass 2 Judge check due to rate limits. Wait ~20s and tap below — Pass 1 will not re-run!
           </div>
           <div class="btn-row" style="margin-top:10px;">
             <button type="button" class="btn btn-warn btn-sm" style="flex:1;" onclick="retryPendingBulkPass2()">🔄 Retry Pass 2 Only (${pendingP2Count} Qs)</button>
             <button type="button" class="btn btn-outline btn-sm" onclick="copyPendingPass2Prompt()">📋 Copy for Gemini App</button>
           </div>
         </div>`
      : "";

    if (!st.mismatches.length && (pendingP1Count > 0 || pendingP2Count > 0)) {
      resultsHtml = pendingP1CardHtml + pendingP2CardHtml + (saveBtnLabel
        ? `<div class="card anim-in" style="padding:12px;">
             <div id="audit-save-status" class="hidden" style="margin-bottom:8px;"></div>
             <button type="button" id="btn-audit-save" class="btn btn-success btn-full" onclick="savePyqBulkAuditFixes()">${saveBtnLabel}</button>
           </div>`
        : "");
    } else if (!st.mismatches.length && !st.lastError) {
      resultsHtml = `
        <div class="card anim-in" style="border-color:#6ee7b7;background:#ecfdf5;padding:15px;">
          <h3 style="color:#065f46;font-size:15.5px;">No issues flagged in reviewed rows</h3>
          <div class="muted" style="font-size:12.5px;color:#047857;margin-top:4px;">
            Reviewed <b>${st.scannedQsCount} Questions</b> (${st.scannedChaptersCount} Chapters)${st.usedModel ? ` via <b>${esc(st.usedModel)}</b>` : ""}.
            ${st.clearedFalseAlarms > 0 ? `<br/>⚖️ 2nd-Pass Judge automatically cleared <b>${st.clearedFalseAlarms}</b> false alarms.` : ""}
            ${totalExpFilled > 0 ? `<br/>✨ <b>${totalExpFilled}</b> new exam notes are ready to save.` : ""}
          </div>
          ${
            saveBtnLabel
              ? `<div id="audit-save-status" class="hidden" style="margin-top:8px;"></div>
                 <button type="button" id="btn-audit-save" class="btn btn-success btn-full" style="margin-top:10px;" onclick="savePyqBulkAuditFixes()">${saveBtnLabel}</button>`
              : ""
          }
        </div>`;
    } else {
      const cards = st.mismatches
        .map((mm, i) => {
          const isFault = mm.issueType && mm.issueType !== "wrong_answer";
          const isKeep = mm.chosenAction === "keep";
          const isDelete = mm.chosenAction === "delete";
          const isEdited = mm.chosenAction === "edited";
          const targetOpt = mm.chosenAction === "ai" ? mm.aiCorrect : ["A", "B", "C", "D"].includes(mm.chosenAction) ? mm.chosenAction : mm.oldCorrect;

          const faultLabel =
            mm.issueType === "bad_question"
              ? "⚠️ Faulty / Incomplete Question"
              : mm.issueType === "bad_options"
              ? "⚠️ Faulty Options"
              : mm.issueType === "outdated"
              ? "⏳ Outdated Question"
              : "";

          const optsHtml = ["A", "B", "C", "D"]
            .map((k) => {
              const isOld = k === mm.oldCorrect;
              const isAi = !isFault && k === mm.aiCorrect;
              const isManualSel = !isKeep && !isDelete && !isEdited && k === targetOpt && !isAi;
              const bg = isAi ? "#ecfdf5" : isManualSel ? "#eef2ff" : isOld ? "#ffe4e6" : "#fff";
              const bd = isAi ? "#6ee7b7" : isManualSel ? "#818cf8" : isOld ? "#fda4af" : "var(--border)";
              const lbl = isAi
                ? ` <b style="color:var(--success);">(Suggested)</b>`
                : isOld
                ? ` <b style="color:var(--danger);">(Old${isEdited ? " Updated" : ""})</b>`
                : "";
              return `<div style="font-size:12px;padding:5px 8px;border-radius:8px;border:1px solid ${bd};background:${bg};margin-bottom:4px;"><b>${k}:</b> ${esc(mm.options[k])}${lbl}</div>`;
            })
            .join("");

          const borderCol = isDelete ? "#e11d48" : isEdited ? "#10b981" : isKeep ? "var(--border)" : isFault ? "#f59e0b" : "#fda4af";
          const cardBg = isDelete ? "#fff1f2" : isEdited ? "#ecfdf5" : isKeep ? "#f8fafc" : "#fff";

          return `
            <div class="card perf-card" style="padding:12px;margin-bottom:9px;border:1.5px solid ${borderCol};background:${cardBg};opacity:${isKeep ? "0.8" : "1"};">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
                <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
                  <span class="q-num-badge" style="background:${isFault ? "#fef3c7" : "#ffe4e6"};color:${isFault ? "#b45309" : "#be123c"};">#${i + 1}</span>
                  <span class="badge badge-completed">${esc(mm.chapterTitle)} • Q${mm.qIndex + 1}</span>
                </div>
                <div style="display:flex;gap:5px;flex-wrap:wrap;">
                  ${
                    isDelete
                      ? `<span class="badge" style="background:var(--danger);color:#fff;">🗑️ Marked For Delete</span>`
                      : isEdited
                      ? `<span class="badge badge-live">✓ Manually Edited</span>`
                      : isFault
                      ? `<span class="badge badge-draft">${faultLabel}</span>`
                      : `<span class="badge" style="background:var(--danger-bg);color:var(--danger);">Old: ${mm.oldCorrect}</span>
                         <span class="badge badge-live">⚖️ Judge AI: ${mm.aiCorrect}</span>`
                  }
                </div>
              </div>
              <div style="font-size:13.5px;font-weight:700;line-height:1.45;margin-bottom:8px;white-space:pre-wrap;">${esc(mm.text)}</div>
              ${optsHtml}
              ${mm.issueNote ? `<div class="bulk-error-box" style="margin-top:6px;margin-bottom:4px;background:#fffbeb;border-color:#fcd34d;color:#92400e;"><b>⚠️ Why Flagged:</b> ${esc(mm.issueNote)}</div>` : ""}
              ${mm.aiExp && !mm.customExp ? `<div class="exp-box" style="margin-top:6px;padding:7px 10px;font-size:12px;"><b>💡 Real Solution / Short Line (${mm.aiCorrect || "Note"}):</b> ${esc(mm.aiExp)}</div>` : ""}
              ${mm.customExp ? `<div class="vault-ans-box" style="margin-top:6px;padding:7px 10px;font-size:12px;"><b>✨ Updated Short Line (Option ${mm.customExpForOpt}):</b> ${esc(mm.customExp)}</div>` : ""}
              ${renderAdminGoogleSourcesHtml(mm.sources)}
              <div class="btn-row" style="margin-top:8px;align-items:center;">
                <button type="button" class="btn btn-sm btn-primary" onclick="verifySingleAuditQWithGoogle('${escJs(mm.uid)}')">🌐 Google Verify</button>
                ${
                  !isFault && mm.aiCorrect
                    ? `<button type="button" class="btn btn-sm ${mm.chosenAction === "ai" ? "btn-success" : "btn-outline"}" style="flex:1;" onclick="setAuditMismatchAction('${escJs(mm.uid)}', 'ai')">
                         ${mm.chosenAction === "ai" ? "✓ " : ""}Use AI (${mm.aiCorrect})
                       </button>`
                    : ""
                }
                <button type="button" class="btn btn-sm ${isKeep ? "btn-warn" : "btn-outline"}" onclick="setAuditMismatchAction('${escJs(mm.uid)}', 'keep')">
                  ${isKeep ? "✓ " : ""}Keep (${mm.editedQ ? st.loadedBanks[mm.pyqId]?.find(q => q.id === mm.qId)?.correct || mm.oldCorrect : mm.oldCorrect})
                </button>
                <button type="button" class="btn btn-sm btn-outline" onclick="openAuditEditQuestionModal('${escJs(mm.uid)}')">✏️ Edit Q</button>
                ${
                  isKeep || ["A", "B", "C", "D"].includes(mm.chosenAction)
                    ? `<button type="button" class="btn btn-sm btn-primary" onclick="rewriteAuditExpForChosenOption('${escJs(mm.uid)}')">✨ Opt ${targetOpt} Exp</button>`
                    : ""
                }
                ${
                  isFault
                    ? `<button type="button" class="btn btn-sm ${isDelete ? "btn-warn" : "btn-danger-outline"}" onclick="markAuditQuestionDeleted('${escJs(mm.uid)}')">${isDelete ? "↩ Undo Del" : "🗑️ Del Q"}</button>`
                    : `<select style="width:auto;padding:6px 8px;font-size:12px;border-radius:10px;" onchange="setAuditMismatchAction('${mm.uid}', this.value)">
                         <option value="ai" ${mm.chosenAction === "ai" ? "selected" : ""}>Fix: ${mm.aiCorrect}</option>
                         ${["A", "B", "C", "D"]
                           .filter((k) => k !== mm.aiCorrect && k !== mm.oldCorrect)
                           .map((k) => `<option value="${k}" ${mm.chosenAction === k ? "selected" : ""}>Manual: ${k}</option>`)
                           .join("")}
                         <option value="keep" ${isKeep ? "selected" : ""}>Skip (${mm.oldCorrect})</option>
                       </select>`
                }
              </div>
            </div>`;
        })
        .join("");

      resultsHtml = pendingP1CardHtml + pendingP2CardHtml + `
        <div class="card anim-in" style="border:1.5px solid #fda4af;background:#fff5f7;padding:13px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
            <div>
              <strong style="font-size:14.5px;color:#be123c;">🚨 ${st.mismatches.length} Suggestions to review</strong>
              <div class="muted" style="font-size:11.5px;color:#9f1239;">
                Scanned: ${st.scannedQsCount} Qs (${st.scannedChaptersCount} Ch)${st.clearedFalseAlarms ? ` • ⚖️ ${st.clearedFalseAlarms} false alarms auto-removed` : ""}${totalExpFilled ? ` • ✨ +${totalExpFilled} Short Lines` : ""}${st.usedModel ? ` • ${esc(st.usedModel)}` : ""}
              </div>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              <button type="button" class="btn btn-sm btn-outline" style="padding:4px 8px;font-size:11.5px;" onclick="setAllAuditMismatchesAction('ai')">All AI ✓</button>
              <button type="button" class="btn btn-sm btn-outline" style="padding:4px 8px;font-size:11.5px;" onclick="setAllAuditMismatchesAction('keep')">Unselect</button>
            </div>
          </div>
          <div class="btn-row" style="margin:6px 0 8px;">
            <button type="button" class="btn btn-sm btn-primary" style="flex:1;" onclick="reverifyBulkAuditFlaggedOnly()">
              ⚖️ 2nd-Pass Re-Verify These ${st.mismatches.length} Only (API)
            </button>
            <button type="button" class="btn btn-sm btn-outline" onclick="copyBulkPass2ReverifyPrompt()">
              📋 2nd-Pass Prompt (App)
            </button>
          </div>
          <div id="audit-save-status" class="hidden" style="margin-bottom:8px;"></div>
          ${
            saveBtnLabel
              ? `<button type="button" id="btn-audit-save" class="btn btn-success btn-full" onclick="savePyqBulkAuditFixes()">${saveBtnLabel}</button>`
              : `<div class="muted" style="font-size:12px;">Select at least one fix, edit, or note to save.</div>`
          }
        </div>
        ${cards}
        ${
          saveBtnLabel
            ? `<div class="card" style="background:#ecfdf5;border-color:#6ee7b7;padding:12px;">
                 <button type="button" class="btn btn-success btn-full" onclick="savePyqBulkAuditFixes()">${saveBtnLabel}</button>
               </div>`
            : ""
        }`;
    }
  }

  document.getElementById("main-view").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
      <button class="btn btn-sm btn-outline" onclick="exitPyqBulkAudit()">&larr; Back</button>
      <span class="ai-status-pill ai-ready">⚖️ 2-Stage Judge Ready</span>
    </div>

    <div class="card hero-result-card anim-in" style="padding:15px;">
      <h3 style="font-size:16.5px;">🛡️ ${esc(scopeTitle)} — Smart 2-Stage AI Audit</h3>
      <div class="hero-sub">Pass 1 Parallel Scan + Pass 2 Deep Re-Analysis ONLY on Flagged Qs • Unlimited Pro Prompt (.txt + Safe Parts)</div>
    </div>

    ${runningHtml}
    ${!st.running && st.lastError ? `<div class="bulk-error-box anim-in" style="margin-bottom:12px;"><b>⚠️ Error Details:</b> ${esc(st.lastError)}</div>` : ""}
    ${resultsHtml}
    ${pickerHtml}
  `;
  cbtSavePyqAuditSessionSnap();
}

function stopPyqBulkAuditEarly() {
  if (!pyqAuditState || !pyqAuditState.running) return;
  pyqAuditState.abortRequested = true;
  showToast("Will pause after the current batch finishes and show all results so far.");
}

async function runPyqBulkAuditScan() {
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
    // Load all selected chapter banks in parallel
    await Promise.all(
      picked.map(async (meta) => {
        if (st.loadedBanks[meta.id]?.length) return;
        const origQs = await fetchPyqQuestions(meta.id, false);
        if (origQs.length) {
          (st.baseRevisions ||= {})[meta.id] = cbtBankRevisions.get(meta.id);
          st.loadedBanks[meta.id] = origQs.map((q) => ({ ...q, options: { ...(q.options || {}) } }));
        }
      })
    );

    // Flatten all questions across selected chapters for smart adaptive parallel batching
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
      st.scannedDone = cbtAuditComplete(st);
      showToast("All selected questions already have exam notes!", "success");
      return;
    }

    const batches = cbtBuildAdaptiveBatches(
      flatWork,
      (x) => (x.q.text || "").length + JSON.stringify(x.q.options || {}).length + 80,
      4500,
      mode === "exp_only" ? 14 : 10
    );

    if (mode === "exp_only") {
      const blkExpRes = await cbtRunParallelBatches({
        batches,
        concurrency,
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
            { useJudgeTier: false, responseSchema: CBT_AI_SCHEMAS.shortLineOnly, thinkingBudget: 2048, maxOutputTokens: 24576, timeoutMs: 85000 }
          );
          st.usedModel = resObj.usedModel || st.usedModel;
          const byGlobalIdx = new Map(batchItems.map((x) => [x.idx, x]));
          resObj.items.forEach((item, pos) => {
            const idxNum = item.idx !== undefined && item.idx !== null ? parseInt(item.idx, 10) : NaN;
            const work = byGlobalIdx.get(idxNum) || batchItems[pos];
            if (!work) return;
            const expText = String(item.explanation || item.trick || item.exp || "").trim();
            if (expText) {
              work.q.explanation = expText;
              st.expFilledByChapter[work.pyqId] = (st.expFilledByChapter[work.pyqId] || 0) + 1;
            }
            st.scannedQsCount++;
          });
          progressPct = Math.round((st.scannedQsCount / Math.max(1, st.totalTargetQs)) * 98);
          updateBanner();
        }
      });

      st.scannedChaptersCount = picked.length;
      st.scannedDone = cbtAuditComplete(st);
      const totalExp = Object.values(st.expFilledByChapter).reduce((a, b) => a + b, 0);
      if (blkExpRes.failedItems && blkExpRes.failedItems.length > 0) {
        st.pendingPass1Work = blkExpRes.failedItems;
        st.lastError = `Generated notes for ${st.scannedQsCount}/${st.totalTargetQs} Qs (${blkExpRes.failedItems.length} paused by API rate limit).`;
        showToast(`⚠️ Generated ${totalExp} exam notes; ${blkExpRes.failedItems.length} remaining!`, "warn");
      } else {
        showToast(`✨ ${totalExp} exam notes ready! Tap Cloud Save below.`, "success");
      }
      return;
    }

    // PASS 1: Reason-First Blind Scan (High Thinking + Adaptive)
    const { sysPrompt } = buildPyqBlindVerifyPrompts(st.lang);
    const blkP1Res = await cbtRunParallelBatches({
      batches,
      concurrency,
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
            statusText = `🛡️ Pass 1/2 (${model} ${tag}) • ${st.scannedQsCount}/${st.totalTargetQs} Qs`;
            updateBanner();
          },
          bIdx,
          { useJudgeTier: false, responseSchema: CBT_AI_SCHEMAS.pass1Audit, thinkingBudget: 4096, maxOutputTokens: 32768, timeoutMs: 110000 }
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
          const aiAns = cbtAnswer(item.correct || item.answer || item.ans);
          const expText = String(item.explanation || item.trick || item.exp || "").trim();
          const whyWrongText = String(item.whyWrong || item.analysis || "").trim();

          st.scannedQsCount++;
          const confNum = item.confidence;
          if (!cbtConfidence(confNum)) return;
          const isFault = ["bad_question", "bad_options", "outdated"].includes(stFlag) && confNum >= 70;
          const needsWeb = stFlag === "verify_web";
          const isMismatch = ["A", "B", "C", "D"].includes(aiAns) && aiAns !== q.correct && confNum >= 65;
          const isLowConfOk = stFlag === "ok" && confNum < 70;

          if (isFault || needsWeb || isMismatch || isLowConfOk) {
            pass1Suspects.push({
              uid: `${work.pyqId}_${work.qIdx}`,
              pyqId: work.pyqId,
              chapterTitle: work.chapterTitle,
              qIndex: work.qIdx,
              qId: q.id,
              text: q.text,
              options: q.options,
              oldCorrect: q.correct,
              firstStatus: needsWeb ? "verify_web" : isFault ? stFlag : isLowConfOk ? "low_confidence" : "mismatch",
              firstAiAns: aiAns,
              firstAnalysis: whyWrongText || expText,
              firstExp: expText
            });
          } else if (mode === "audit_and_exp" && expText && (!q.explanation || !q.explanation.trim())) {
            q.explanation = expText;
            st.expFilledByChapter[work.pyqId] = (st.expFilledByChapter[work.pyqId] || 0) + 1;
          }
        });

        // If AI skipped any question in this batch, queue it into pendingPass1Work so 100/100 are guaranteed!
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

    // PASS 2: 2ND-TIME DEEP RE-ANALYSIS ONLY ON FLAGGED QUESTIONS!
    if (pass1Suspects.length > 0 && pyqAuditState && !st.abortRequested) {
      statusText = `⏳ Pass 1 complete (${pass1Suspects.length} flagged) • Starting Pass 2 Judge after 4s cooldown...`;
      updateBanner();
      await new Promise((r) => setTimeout(r, 4000));

      const judgeBatches = cbtBuildAdaptiveBatches(pass1Suspects, (s) => (s.text || "").length + 260, 4500, 5);
      let judgedSoFar = 0;

      await cbtRunParallelBatches({
        batches: judgeBatches,
        concurrency: 1,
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
                statusText = `⚖️ Pass 2/2 Deep Re-Analysis (${model} ${tag}) • ${judgedSoFar}/${pass1Suspects.length} flagged Qs...`;
                updateBanner();
              },
              jbIdx,
              { useJudgeTier: true, useGoogleSearch: true, responseSchema: CBT_AI_SCHEMAS.pass2Judge, thinkingBudget: 8192, maxOutputTokens: 24576, timeoutMs: 110000 }
            );

            jRes.items.forEach((jItem, pos) => {
              const localI = jItem.idx !== undefined && jItem.idx !== null ? parseInt(jItem.idx, 10) : pos;
              const sup = jChunk[localI] || jChunk[pos];
              if (!sup) return;

              judgedSoFar++;
              const verdict = String(jItem.verdict || "").trim().toLowerCase();
              const jAns = cbtAnswer(jItem.correct);
              const jExp = String(jItem.explanation || "").trim();
              const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();

              const jConf = jItem.confidence;
              if (!cbtConfidence(jConf) || jConf < 90) return;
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
            console.warn("Bulk Pass-2 Judge skipped batch due to API limit:", jErr);
            st.pendingPass2Suspects.push(...jChunk);
            st.lastError = "Pass 2 Judge paused by API rate limit: " + ((jErr && jErr.message) || "429") + " — tap 'Retry Pass 2 Only' below to verify remaining items.";
          }

          progressPct = Math.min(99, 75 + Math.round((judgedSoFar / Math.max(1, pass1Suspects.length)) * 24));
          updateBanner();
        }
      });
    }

    st.scannedDone = cbtAuditComplete(st);
    progressPct = 100;
    const totalSec = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
    haptic(25);
    if (st.pendingPass2Suspects && st.pendingPass2Suspects.length > 0) {
      showToast(
        `⏸️ Pass 2 Pending: ${st.pendingPass2Suspects.length} Qs remaining (tap 'Retry Pass 2 Only' in 20s).`,
        "warn"
      );
    } else if (st.mismatches.length > 0) {
      showToast(
        `🚨 2-Stage Final: ${st.mismatches.length} Flagged items!${st.clearedFalseAlarms ? ` (${st.clearedFalseAlarms} false alarms cleared)` : ""} • ${totalSec}s`,
        "warn"
      );
    } else {
      showToast(
        `✅ All ${st.scannedQsCount} Qs reviewed. Check suggestions manually.${st.clearedFalseAlarms ? ` (${st.clearedFalseAlarms} false alarms cleared)` : ""} • ${totalSec}s`,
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
      pyqAuditState.running = false;
      renderPyqBulkAuditScreen();
    }
  }
}

// A decision belongs to the review, never to the source question.
function cbtAuditDecision(st, mm, action) {
  if (action === "keep" && mm.editedQ) {
    const original = st.loadedBanks[mm.pyqId]?.find(q => q.id === mm.qId);
    if (original) {
      mm.text = original.text;
      mm.options = { ...original.options };
      mm.oldCorrect = original.correct;
    }
    delete mm.editedQ;
  }
  mm.chosenAction = action;
}

function cbtAuditCandidate(st, pid) {
  const base = st.loadedBanks[pid];
  if (!Array.isArray(base) || !base.length) throw Error("Bank missing");
  const rows = new Map();
  for (const q of base) {
    if (!q.id || rows.has(q.id)) throw Error("Question ID ambiguous");
    rows.set(q.id, { ...q, options: { ...q.options } });
  }
  const seen = new Set();
  for (const mm of st.mismatches) {
    if (mm.pyqId !== pid || mm.chosenAction === "keep") continue;
    if (seen.has(mm.qId) || !rows.has(mm.qId)) throw Error("Review no longer matches");
    seen.add(mm.qId);
    if (mm.chosenAction === "delete") {
      rows.delete(mm.qId);
      continue;
    }
    // Pre-v16 manual edits are already embedded in the recovered draft.
    const q = rows.get(mm.qId);
    if (mm.editedQ) Object.assign(q, mm.editedQ, { id: mm.qId, options: { ...mm.editedQ.options } });
    const answer = mm.chosenAction === "edited" ? q.correct :
      mm.chosenAction === "ai" ? mm.aiCorrect : mm.chosenAction;
    if (!["A","B","C","D"].includes(answer)) throw Error("Invalid selection");
    q.correct = answer;
    if (mm.customExp && mm.customExpForOpt === answer) q.explanation = mm.customExp;
    else if (mm.chosenAction === "ai" && mm.aiExp) q.explanation = mm.aiExp;
  }
  return [...rows.values()];
}

let cbtAuditSaving = false;
async function savePyqBulkAuditFixes() {
  const st = pyqAuditState, owner = cbtSession();
  if (cbtAuditSaving || !st || st.running || !cbtValid(owner) || currentUser.role !== "admin") return;
  const ids = new Set(Object.keys(st.dirtyEditedChapters || {}));
  for (const mm of st.mismatches) if (mm.chosenAction !== "keep") ids.add(mm.pyqId);
  for (const [id, count] of Object.entries(st.expFilledByChapter || {})) if (count > 0) ids.add(id);
  if (!ids.size) return showToast("No changes selected to save.", "warn");
  const removed = st.mismatches.filter(mm => mm.chosenAction === "delete");
  if (removed.length && !confirm(`Remove ${removed.length} question(s) from these shared banks? Existing attempt records are retained, but review content may change.\n${removed.map(m => (m.chapterTitle || m.pyqId) + " / " + m.qId).join("\n")}`)) return;

  const active = () => cbtValid(owner) && pyqAuditState === st;
  const view = document.getElementById("main-view");
  const status = document.getElementById("audit-save-status");
  const wasInert = view?.inert;
  cbtAuditSaving = true;
  if (view) view.inert = true;
  let saved = 0;
  const failed = [];
  try {
    cbtSavePyqAuditSessionSnap();
    for (const pid of ids) {
      if (!active()) return;
      const meta = pyqIndexCache.metas.find(m => m.id === pid);
      let bank;
      try {
        if (!meta) throw Error("Metadata missing");
        bank = cbtAuditCandidate(st, pid);
        if (status) {
          status.classList.remove("hidden");
          status.textContent = "Saving " + meta.title + "...";
        }
        let nextSectionsMeta = Array.isArray(meta.sectionsMeta) ? meta.sectionsMeta : [];
        if (meta.type === "full" && !meta.isMixed) {
          const secOrder = [];
          const secCounts = new Map();
          nextSectionsMeta.forEach((s) => {
            if (s && s.name && !secCounts.has(s.name)) {
              secOrder.push(s.name);
              secCounts.set(s.name, 0);
            }
          });
          const fallbackSec = secOrder[0] || "General";
          bank.forEach((q) => {
            const sName = String((q && q.section) || fallbackSec).trim() || fallbackSec;
            if (!secCounts.has(sName)) {
              secOrder.push(sName);
              secCounts.set(sName, 0);
            }
            secCounts.set(sName, (secCounts.get(sName) || 0) + 1);
          });
          nextSectionsMeta = secOrder
            .map((name) => ({ name, count: secCounts.get(name) || 0 }))
            .filter((s) => s.count > 0);
        }
        const updatedMeta = { ...meta, totalQ: bank.length, sectionsMeta: nextSectionsMeta, updatedAt: Date.now() };
        await savePyqToCloud(updatedMeta, bank, { expected: st.baseRevisions?.[pid] });
      } catch (err) {
        failed.push(meta?.title || pid);
        continue;
      }
      if (!active()) return;
      saved++;
      st.loadedBanks[pid] = bank;
      for (const field of ["pendingPass1Work","pendingPass2Suspects"]) {
        if (!st[field]) continue;
        st[field] = st[field].filter(w=>{
          if (w.pyqId !== pid) return true;
          const index = bank.findIndex(q=>q.id === (w.qId || w.q?.id));
          if (index < 0) return false; // deletion acknowledged
          if (field === "pendingPass1Work") { w.q = bank[index]; w.qIdx = index; }
          else w.qIndex = index;
          return true;
        });
      }
      (st.baseRevisions ||= {})[pid] = cbtBankRevisions.get(pid);
      st.mismatches = st.mismatches.filter(mm => mm.pyqId !== pid || mm.chosenAction === "keep");
      for (const mm of st.mismatches) {
        if (mm.pyqId === pid) mm.qIndex = bank.findIndex(q => q.id === mm.qId);
      }
      delete st.expFilledByChapter?.[pid];
      delete st.dirtyEditedChapters?.[pid];
      cbtSavePyqAuditSessionSnap();
    }
  } finally {
    cbtAuditSaving = false;
    if (view) view.inert = wasInert;
    if (status) status.classList.add("hidden");
  }
  if (!active()) return;
  if (failed.length) showToast(`Saved ${saved}/${ids.size}. Pending retry: ${failed.join(", ")}`, "warn");
  else showToast(`Saved ${saved} chapter(s) to cloud.`, "success");
  renderPyqBulkAuditScreen();
  if (!failed.length && !st.missingBanks?.length && !st.mismatches.length && !st.pendingPass1Work?.length && !st.pendingPass2Suspects?.length) {
    cbtClearPyqAuditSessionSnap();
  }
}

/* =========================================================
   11. UNLIMITED-SIZE PRO APP AUDIT (ZERO 70-Q CUTOFF!)
   - .txt File Download (All 100/200/500+ Qs intact)
   - Safe Chunk Copy (Part 1, Part 2, ...) + Append/Merge Import
   - Reload-Safe localStorage Session Mapping
   - Handles both Mistake Reports + "ok" Short-Line Explanations + 2nd-Pass Re-Verify
========================================================= */
function parseProAuditJsonArray(rawText) {
  const cleaned = String(rawText || "").replace(/```json/gi, "").replace(/```/g, "").trim();
  if (!cleaned) return null;
  if (cleaned === "[]") return [];
  return cbtStrictReply(cleaned);
}

async function prepareBulkAuditProPack() {
  const st = pyqAuditState;
  if (!st || st.running) return;
  const picked = st.chapters.filter((m) => st.selectedIds[m.id]);
  if (!picked.length) {
    showToast("Select at least 1 chapter!", "warn");
    return;
  }

  setLoading(true, "Preparing Unlimited Prompt...");
  try {
    const blocks = [];
    st.proPickedIds = [];
    await Promise.all(
      picked.map(async (meta) => {
        if (st.loadedBanks[meta.id]?.length) return;
        const origQs = await fetchPyqQuestions(meta.id, false);
        if (origQs.length) {
          (st.baseRevisions ||= {})[meta.id] = cbtBankRevisions.get(meta.id);
          st.loadedBanks[meta.id] = origQs.map((q) => ({ ...q, options: { ...(q.options || {}) } }));
        }
      })
    );

    picked.forEach((meta) => {
      const bank = st.loadedBanks[meta.id];
      if (bank && bank.length) {
        st.proPickedIds.push(meta.id);
        blocks.push({ id: meta.id, title: meta.title, questions: bank });
      }
    });

    if (blocks.length !== picked.length) {
      st.scannedDone = false;
      st.missingBanks = picked.filter(m=>!st.loadedBanks[m.id]?.length).map(m=>m.id);
      showToast("Missing chapter banks. Reload before preparing the review.", "warn");
      return;
    }
    if (!blocks.length) {
      showToast("No questions found in selected chapters.", "warn");
      return;
    }

    const mode = st.auditMode || "audit_and_exp";
    st.proPack = cbtBuildUnlimitedProPrompts(st.lang || "Hindi", mode, blocks);
    st.proCopiedParts = {};
    st.proBoxOpen = true;
    cbtSaveProAuditSession({
      scopeType: st.scopeType,
      scopeKey: st.scopeKey,
      proPickedIds: st.proPickedIds,
      auditMode: mode
    });

    haptic(16);
    showToast(`✅ ${st.proPack.totalQs} Qs ready (${st.proPack.parts.length} Safe Parts + .txt Download)!`, "success");
    renderPyqBulkAuditScreen();
  } catch (err) {
    console.error(err);
    showToast("Could not load chapters.", "warn");
  } finally {
    setLoading(false);
  }
}

async function downloadBulkProAuditTxt() {
  const st = pyqAuditState;
  if (!st || !st.proPack) return;
  const fname = `GapShap_Audit_${st.proPack.totalQs}Qs.txt`;
  const ok = cbtDownloadTextFile(fname, st.proPack.fullText);
  let copiedNote = "";
  if (ok && navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText("Deeply audit all MCQs in the attached .txt file following every rule inside the file, and return ONLY a valid JSON array.");
      copiedNote = " + short prompt copied!";
    } catch (_) {}
  }
  haptic(16);
  showToast(
    ok
      ? `📁 ${fname} downloaded${copiedNote} Attach the file in Gemini App, paste & send.`
      : "Download failed — copy the Safe Parts below instead.",
    ok ? "success" : "warn"
  );
}

async function copyBulkProChunk(partIdx) {
  const st = pyqAuditState;
  if (!st || !st.proPack || !st.proPack.parts[partIdx]) return;
  const part = st.proPack.parts[partIdx];
  try {
    await navigator.clipboard.writeText(part.promptText);
    st.proCopiedParts[partIdx] = true;
    haptic(16);
    showToast(`📋 Copied ${part.label} (${Math.round(part.charCount / 1000)}K chars)!`, "success");
    renderPyqBulkAuditScreen();
  } catch (_) {
    cbtDownloadTextFile(`GapShap_Part${part.partNum}_${part.qCount}Qs.txt`, part.promptText);
    showToast("Clipboard blocked — downloaded Part .txt file instead!", "warn");
  }
}

async function importBulkAuditProResult(mergeMode = true) {
  const st = pyqAuditState;
  if (!st) return;
  const box = document.getElementById("audit-pro-paste-in");
  const raw = ((box && box.value) || "").trim();
  if (!raw) {
    showToast("Paste the JSON reply from Gemini App here first!", "warn");
    return;
  }

  let arr = parseProAuditJsonArray(raw);
  if (arr === null) {
    showToast("No valid JSON found — copy and paste the full [...] reply from Gemini App.", "warn");
    return;
  }

  // Detect if user pasted a 2nd-Pass Re-Verify / Pending Pass-2 reply (items have `idx` instead of `c`/`q`)
  if (arr.some(r=>r?.idx != null && (r.c != null || r.q != null))) return showToast("Mixed response identities. Check the review.", "warn");
  const isIdxOnlyReply = arr.length > 0 && arr.every((it) => it && it.idx !== undefined && it.c === undefined && it.q === undefined);
  if (isIdxOnlyReply) {
    const hasPendingP2 = Array.isArray(st.pendingPass2Suspects) && st.pendingPass2Suspects.length > 0;
    const usePendingList = (st.proPass2Source === "pending" && hasPendingP2) || (st.mismatches.length === 0 && hasPendingP2);

    const source = usePendingList ? st.pendingPass2Suspects : st.mismatches;
    if (source.some(m => st.loadedBanks[m.pyqId]?.[m.qIndex]?.id !== m.qId))
      return showToast("Question changed. Refresh the review.", "warn");
    const judged = cbtJudgeRows(source,arr,true);
    if (!judged.accepted.length) return showToast("No matching complete decisions. Review pending items.", "warn");
    if ((judged.pending.length || judged.accepted.length !== arr.length) && !confirm("Partial decisions. Apply only matched rows and keep pending items?")) return;
    arr = judged.accepted;
    if (usePendingList) {
      const handledIndices = new Set();
      const existingByUid = new Map(st.mismatches.map((x) => [x.uid, x]));
      let cleared = 0;
      let confirmedNew = 0;

      arr.forEach((jItem) => {
        const i = parseInt(jItem.idx, 10);
        const sup = !isNaN(i) ? st.pendingPass2Suspects[i] : null;
        if (!sup || handledIndices.has(i)) return;
        handledIndices.add(i);

        const verdict = String(jItem.verdict || "").trim().toLowerCase();
        const jAns = cbtAnswer(jItem.correct);
        const jExp = String(jItem.explanation || "").trim();
        const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();

        if (verdict === "old_correct" || (verdict === "ai_correct" && jAns === sup.oldCorrect)) {
          cleared++;
          const bank = st.loadedBanks[sup.pyqId];
          const qRef = bank && bank[sup.qIndex];
          if (qRef && jExp && (!qRef.explanation || !qRef.explanation.trim())) {
            qRef.explanation = jExp;
            st.expFilledByChapter[sup.pyqId] = (st.expFilledByChapter[sup.pyqId] || 0) + 1;
          }
        } else if (["bad_question", "bad_options", "outdated"].includes(verdict)) {
          existingByUid.set(sup.uid, {
            uid: sup.uid, pyqId: sup.pyqId, chapterTitle: sup.chapterTitle, qIndex: sup.qIndex, qId: sup.qId,
            text: sup.text, options: sup.options, oldCorrect: sup.oldCorrect,
            issueType: verdict, issueNote: jNote || jExp,
            aiCorrect: ["A", "B", "C", "D"].includes(jAns) ? jAns : "", aiExp: jExp,
            chosenAction: "keep"
          });
          confirmedNew++;
        } else if (["A", "B", "C", "D"].includes(jAns) && jAns !== sup.oldCorrect) {
          existingByUid.set(sup.uid, {
            uid: sup.uid, pyqId: sup.pyqId, chapterTitle: sup.chapterTitle, qIndex: sup.qIndex, qId: sup.qId,
            text: sup.text, options: sup.options, oldCorrect: sup.oldCorrect,
            issueType: "wrong_answer", issueNote: jNote,
            aiCorrect: jAns, aiExp: jExp || sup.firstExp,
            chosenAction: "ai"
          });
          confirmedNew++;
        }
      });

      st.pendingPass2Suspects = judged.pending;
      st.scannedDone = cbtAuditComplete(st);
      st.mismatches = Array.from(existingByUid.values());
      st.clearedFalseAlarms = (st.clearedFalseAlarms || 0) + cleared;
      st.lastError = "";
      st.proPass2Source = "";
      if (box) box.value = "";
      haptic(22);
      showToast(`⚖️ Pending Pass-2 Applied: ${confirmedNew} Flagged items • ${cleared} previous flags cleared!`, confirmedNew ? "warn" : "success");
      renderPyqBulkAuditScreen();
      return;
    }

    if (st.mismatches.length > 0) {
      const handledIndices = new Set();
      const nextMismatches = [];
      let cleared = 0;
      arr.forEach((jItem) => {
        const i = parseInt(jItem.idx, 10);
        const oldMm = !isNaN(i) ? st.mismatches[i] : null;
        if (!oldMm || handledIndices.has(i)) return;
        handledIndices.add(i);

        const verdict = String(jItem.verdict || "").trim().toLowerCase();
        const jAns = cbtAnswer(jItem.correct);
        const jExp = String(jItem.explanation || "").trim();
        const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();

        if (verdict === "old_correct" || (verdict === "ai_correct" && jAns === oldMm.oldCorrect)) {
          cleared++;
          const bank = st.loadedBanks[oldMm.pyqId];
          const qRef = bank && bank[oldMm.qIndex];
          if (qRef && jExp && (!qRef.explanation || !qRef.explanation.trim())) {
            qRef.explanation = jExp;
            st.expFilledByChapter[oldMm.pyqId] = (st.expFilledByChapter[oldMm.pyqId] || 0) + 1;
          }
        } else if (["bad_question", "bad_options", "outdated"].includes(verdict)) {
          nextMismatches.push({ ...oldMm, issueType: verdict, issueNote: jNote || jExp, aiCorrect: ["A", "B", "C", "D"].includes(jAns) ? jAns : "", aiExp: jExp, chosenAction: "keep" });
        } else if (["A", "B", "C", "D"].includes(jAns) && jAns !== oldMm.oldCorrect) {
          nextMismatches.push({ ...oldMm, issueType: "wrong_answer", issueNote: jNote, aiCorrect: jAns, aiExp: jExp || oldMm.aiExp, chosenAction: "ai" });
        }
      });
      // Preserve any item skipped by Gemini so it doesn't silently vanish
      st.mismatches.forEach((oldMm, idx) => {
        if (!handledIndices.has(idx)) nextMismatches.push(oldMm);
      });
      st.mismatches = nextMismatches;
      st.clearedFalseAlarms = (st.clearedFalseAlarms || 0) + cleared;
      st.proPass2Source = "";
      if (box) box.value = "";
      haptic(22);
      showToast(`⚖️ 2nd-Pass Applied: ${nextMismatches.length} Flagged items • ${cleared} previous flags cleared!`, "success");
      renderPyqBulkAuditScreen();
      return;
    }

    showToast("⚠️ This JSON only has 'idx' (missing 'c'/'q') and no pending Pass-2 list exists — prevented accidental overwrite.", "warn");
    return;
  }

  // Restore pickedIds from localStorage session if mobile tab reloaded
  let pickedIds = Array.isArray(st.proPickedIds) && st.proPickedIds.length
    ? st.proPickedIds
    : st.chapters.filter((m) => st.selectedIds[m.id]).map((m) => m.id);

  if (!pickedIds.length) {
    const savedSess = cbtLoadProAuditSession();
    if (savedSess && Array.isArray(savedSess.proPickedIds) && savedSess.proPickedIds.length) {
      pickedIds = savedSess.proPickedIds;
      st.proPickedIds = pickedIds;
    }
  }

  if (!pickedIds.length) {
    showToast("Select chapters and tap 'Prepare Unlimited Prompt' first!", "warn");
    return;
  }

  // Ensure banks are loaded (even after reload)
  const missingIds = pickedIds.filter((pid) => !st.loadedBanks[pid]);
  if (missingIds.length) {
    setLoading(true, "Syncing chapters...");
    try {
      await Promise.all(
        missingIds.map(async (pid) => {
          const origQs = await fetchPyqQuestions(pid, false);
          if (origQs.length) (st.baseRevisions ||= {})[pid] = cbtBankRevisions.get(pid);
          if (origQs.length) st.loadedBanks[pid] = origQs.map((q) => ({ ...q, options: { ...(q.options || {}) } }));
        })
      );
    } finally {
      setLoading(false);
    }
  }

  if (pyqAuditState !== st || cbtAuditSaving) return;
  arr = cbtReviewRows(st,pickedIds,arr,mergeMode);
  if (!arr) return;
  if (!arr.length) {
    showToast("No new matched rows. Check pending questions, IDs and confidence.", "warn");
    renderPyqBulkAuditScreen();
    return;
  }
  if (!mergeMode) {
    st.mismatches = [];
    st.proMergedBatches = 0;
  }
  st.lastError = "";
  st.usedModel = "Imported review";

  const existingByUid = new Map(st.mismatches.map((x) => [x.uid, x]));
  let newIssues = 0;
  let newExps = 0;

  arr.forEach((item) => {
    const cIdx = item.c !== undefined ? parseInt(item.c, 10) : 0;
    const qIdx = item.q !== undefined ? parseInt(item.q, 10) : item.idx !== undefined ? parseInt(item.idx, 10) : NaN;
    const pid = pickedIds[cIdx];
    const bank = pid && st.loadedBanks[pid];
    const meta = pid && pyqIndexCache.metas.find((m) => m.id === pid);
    if (!bank || isNaN(qIdx) || !bank[qIdx]) return;

    const q = bank[qIdx];
    const uidKey = encodeURIComponent(pid) + ":" + encodeURIComponent(q.id);
    const verdict = String(item.verdict || "").trim().toLowerCase();
    const aiAns = cbtAnswer(item.correct || item.answer || item.ans);
    const aiExp = String(item.explanation || item.exp || item.trick || "").trim();
    const issueNote = String(item.issueNote || item.whyWrong || item.note || item.reason || "").trim();

    if (verdict === "ok" || verdict === "old_correct") {
      if (aiExp) {
        q.explanation = aiExp;
        st.expFilledByChapter[pid] = (st.expFilledByChapter[pid] || 0) + 1;
        newExps++;
      }
      return;
    }

    if (["bad_question", "bad_options", "outdated"].includes(verdict)) {
      const entry = {
        uid: uidKey,
        pyqId: pid,
        chapterTitle: (meta && meta.title) || "Chapter",
        qIndex: qIdx,
        qId: q.id,
        text: q.text,
        options: q.options,
        oldCorrect: q.correct,
        issueType: verdict,
        issueNote: issueNote || aiExp,
        aiCorrect: ["A", "B", "C", "D"].includes(aiAns) ? aiAns : "",
        aiExp,
        chosenAction: "keep"
      };
      if (!existingByUid.has(uidKey)) newIssues++;
      existingByUid.set(uidKey, entry);
    } else if (["A", "B", "C", "D"].includes(aiAns) && aiAns !== q.correct) {
      const entry = {
        uid: uidKey,
        pyqId: pid,
        chapterTitle: (meta && meta.title) || "Chapter",
        qIndex: qIdx,
        qId: q.id,
        text: q.text,
        options: q.options,
        oldCorrect: q.correct,
        issueType: "wrong_answer",
        issueNote,
        aiCorrect: aiAns,
        aiExp,
        chosenAction: "ai"
      };
      if (!existingByUid.has(uidKey)) newIssues++;
      existingByUid.set(uidKey, entry);
    }
  });

  st.mismatches = Array.from(existingByUid.values());
  st.proMergedBatches = (st.proMergedBatches || 0) + 1;
  if (box) box.value = "";
  haptic(22);

  if (st.mismatches.length > 0 || newExps > 0) {
    showToast(`🚀 Merged! ${st.mismatches.length} Issues${newExps ? ` • +${newExps} Short Lines` : ""} ready!`, "success");
  } else {
    showToast(`Reviewed ${st.scannedQsCount}/${st.totalTargetQs}. Check pending rows.`, st.scannedDone ? "success" : "warn");
  }
  renderPyqBulkAuditScreen();
}

/* --- STUDIO PRO APP UNLIMITED PROMPT (.txt + Safe Chunks + Merge) --- */
function getStudioProPack() {
  if (!pyqStudio || !pyqStudio.questions.length) return null;
  syncPyqStudioFormFields();
  return cbtBuildUnlimitedProPrompts(
    pyqStudio.expLang || "Hindi",
    pyqStudio.expMode || "audit_and_exp",
    [{ id: pyqStudio.id, title: pyqStudio.title || "Current Chapter", questions: pyqStudio.questions }]
  );
}

async function downloadStudioProAuditTxt() {
  const pack = getStudioProPack();
  if (!pack) return;
  const safeName = String(pyqStudio.title || "Studio_Chapter").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 30);
  const fname = `${safeName}_${pack.totalQs}Qs_Audit.txt`;
  const ok = cbtDownloadTextFile(fname, pack.fullText);
  let copiedNote = "";
  if (ok && navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText("Deeply audit all MCQs in the attached .txt file following every rule inside the file, and return ONLY a valid JSON array.");
      copiedNote = " + short prompt copied!";
    } catch (_) {}
  }
  haptic(16);
  showToast(
    ok ? `📁 ${fname} downloaded${copiedNote} Attach in Gemini App, paste & send.` : "Download failed.",
    ok ? "success" : "warn"
  );
}

async function copyStudioProChunk(partIdx = 0) {
  const pack = getStudioProPack();
  if (!pack || !pack.parts[partIdx]) return;
  const part = pack.parts[partIdx];
  try {
    await navigator.clipboard.writeText(part.promptText);
    const btn = document.getElementById(`ps-st-chunk-btn-${partIdx}`);
    if (btn) {
      btn.classList.remove("btn-outline");
      btn.classList.add("btn-success");
      btn.textContent = `✓ ${part.label}`;
    }
    haptic(16);
    showToast(`📋 Copied ${part.label}!`, "success");
  } catch (_) {
    cbtDownloadTextFile(`Studio_Part${part.partNum}_${part.qCount}Qs.txt`, part.promptText);
    showToast("Clipboard blocked — downloaded Part .txt file instead!", "warn");
  }
}

function importStudioProAuditResult(mergeMode = true) {
  if (!pyqStudio || !pyqStudio.questions.length) return;
  const box = document.getElementById("ps-studio-pro-audit-in");
  const raw = ((box && box.value) || "").trim();
  if (!raw) {
    showToast("Paste the JSON reply from Gemini App here first!", "warn");
    return;
  }

  let arr = parseProAuditJsonArray(raw);
  if (arr === null) {
    showToast("No valid JSON found — paste the [...] reply from Gemini App.", "warn");
    return;
  }

  const review = {loadedBanks:{studio:pyqStudio.questions}, auditMode:pyqStudio.expMode || "audit_and_exp",
    reviewedKeys:pyqStudio.reviewedKeys || []};
  arr = cbtReviewRows(review,["studio"],arr,mergeMode);
  if (!arr?.length) return showToast("No matching complete rows. Review the original output.", "warn");
  pyqStudio.reviewedKeys = review.reviewedKeys;
  pyqStudio.pendingReview = review.pendingPass1Work.map(w => w.q.id);
  if (!mergeMode) {
    pyqStudio.questions.forEach((q) => {
      delete q._aiMismatch;
      q._aiVerified = false;
    });
  }

  let flagged = 0;
  let expAdded = 0;
  arr.forEach((item) => {
    const qIdx = item.q !== undefined ? parseInt(item.q, 10) : item.idx !== undefined ? parseInt(item.idx, 10) : NaN;
    if (isNaN(qIdx) || !pyqStudio.questions[qIdx]) return;
    const q = pyqStudio.questions[qIdx];
    const verdict = String(item.verdict || "").trim().toLowerCase();
    const aiAns = cbtAnswer(item.correct || item.answer || item.ans);
    const aiExp = String(item.explanation || item.exp || item.trick || "").trim();
    const issueNote = String(item.issueNote || item.whyWrong || item.note || item.reason || "").trim();

    if (verdict === "ok" || verdict === "old_correct") {
      delete q._aiMismatch;
      q._aiVerified = true;
      if (aiExp) {
        q.explanation = aiExp;
        expAdded++;
      }
      return;
    }

    if (["bad_question", "bad_options", "outdated"].includes(verdict)) {
      q._aiMismatch = { issueType: verdict, aiCorrect: ["A", "B", "C", "D"].includes(aiAns) ? aiAns : "", aiExp, issueNote: issueNote || aiExp };
      q._aiVerified = false;
      flagged++;
    } else if (["A", "B", "C", "D"].includes(aiAns) && aiAns !== q.correct) {
      q._aiMismatch = { issueType: "wrong_answer", aiCorrect: aiAns, aiExp, issueNote };
      q._aiVerified = false;
      flagged++;
    }
  });

  if (box) box.value = "";
  haptic(20);
  savePyqStudioDraft(true);
  if (flagged > 0 || expAdded > 0) {
    showToast(`🚨 Highlighted ${flagged} issues${expAdded ? ` • +${expAdded} exam notes added` : ""}!`, flagged ? "warn" : "success");
  } else {
    showToast(`Review imported. Pending: ${pyqStudio.pendingReview.length}`);
  }
  renderPyqUploadStudio();
}


/* =========================================================
   12. ADMIN-ONLY 1-CLICK LIVE GOOGLE SEARCH VERIFY (SINGLE Q)
========================================================= */
async function verifySingleStudioQWithGoogle(qIdx) {
  if (!currentUser || currentUser.role !== "admin" || !pyqStudio || !pyqStudio.questions[qIdx]) return;
  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    showToast(CBT_AI_PAUSED, "warn");
    return;
  }

  const q = pyqStudio.questions[qIdx];
  setLoading(true, `🌐 Verifying Q#${qIdx + 1} with Live Google Search...`);
  try {
    const sup = {
      qIdx,
      text: q.text,
      options: q.options,
      oldCorrect: q.correct,
      firstStatus: (q._aiMismatch && q._aiMismatch.issueType) || "verify_web",
      firstAiAns: (q._aiMismatch && q._aiMismatch.aiCorrect) || "",
      firstAnalysis: "Admin requested live Google Search fact-check"
    };
    const { sysPrompt, usrPrompt } = buildPyqStrictJudgePrompts(pyqStudio.expLang || "Hindi", [sup]);
    const jRes = await callGeminiTextJsonBatch(apiKeys, sysPrompt, usrPrompt, "smart", null, 0, {
      useJudgeTier: true,
      useGoogleSearch: true,
      responseSchema: CBT_AI_SCHEMAS.pass2Judge,
      thinkingBudget: 8192,
      maxOutputTokens: 16384,
      timeoutMs: 110000
    });

    const jItem = jRes && jRes.items && jRes.items[0];
    if (!jItem) throw new Error("Received an empty verification response.");

    const verdict = String(jItem.verdict || "").trim().toLowerCase();
    const jAns = cbtAnswer(jItem.correct);
    const jExp = String(jItem.explanation || "").trim();
    const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
    const sources = jRes.groundingSources || [];

    const jConf = jItem.confidence;
              if (!cbtConfidence(jConf) || jConf < 90) return;
              if (verdict === "old_correct" || jConf < 90 || (verdict === "ai_correct" && jAns === q.correct)) {
      delete q._aiMismatch;
      q._aiVerified = true;
      if (jExp) q.explanation = jExp;
      haptic(18);
      showToast(`🌐 Verified (${jRes.usedModel || "AI"}): Q#${qIdx + 1} Saved Answer (${q.correct}) was supported in this reply.${sources.length ? ` (${sources.length} sources)` : ""}`, "success");
    } else if (["bad_question", "bad_options", "outdated"].includes(verdict)) {
      q._aiMismatch = { issueType: verdict, aiCorrect: ["A", "B", "C", "D"].includes(jAns) ? jAns : "", aiExp: jExp, issueNote: jNote || jExp, sources };
      q._aiVerified = false;
      haptic(20);
      showToast(`🌐 Verify Check: Issue found in Q#${qIdx + 1} (${verdict})!`, "warn");
    } else if (["A", "B", "C", "D"].includes(jAns) && jAns !== q.correct) {
      q._aiMismatch = { issueType: "wrong_answer", aiCorrect: jAns, aiExp: jExp, issueNote: jNote, sources };
      q._aiVerified = false;
      haptic(20);
      showToast(`🌐 Verify Check: Correct answer for Q#${qIdx + 1} is Option ${jAns}!`, "warn");
    }
    savePyqStudioDraft(true);
    renderPyqUploadStudio();
  } catch (err) {
    showToast(err.message || "Verification failed.", "warn");
  } finally {
    setLoading(false);
  }
}

async function verifySingleAuditQWithGoogle(uidVal) {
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

  setLoading(true, `🌐 Verifying Q${mm.qIndex + 1} with Live Google Search...`);
  try {
    const sup = {
      text: mm.text,
      options: mm.options,
      oldCorrect: mm.oldCorrect,
      firstStatus: mm.issueType || "verify_web",
      firstAiAns: mm.aiCorrect || "",
      firstAnalysis: mm.issueNote || mm.aiExp || "Admin requested live Google Search fact-check"
    };
    const { sysPrompt, usrPrompt } = buildPyqStrictJudgePrompts(st.lang || "Hindi", [sup]);
    const jRes = await callGeminiTextJsonBatch(apiKeys, sysPrompt, usrPrompt, "smart", null, 0, {
      useJudgeTier: true,
      useGoogleSearch: true,
      responseSchema: CBT_AI_SCHEMAS.pass2Judge,
      thinkingBudget: 8192,
      maxOutputTokens: 16384,
      timeoutMs: 110000
    });

    const jItem = jRes && jRes.items && jRes.items[0];
    if (!jItem) throw new Error("Received an empty verification response.");

    const verdict = String(jItem.verdict || "").trim().toLowerCase();
    const jAns = cbtAnswer(jItem.correct);
    const jExp = String(jItem.explanation || "").trim();
    const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
    const sources = jRes.groundingSources || [];

    const jConf = jItem.confidence;
              if (!cbtConfidence(jConf) || jConf < 90) return;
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
      showToast(`🌐 Verified (${jRes.usedModel || "AI"}): Q${mm.qIndex + 1} Saved Answer (${mm.oldCorrect}) is CORRECT — cleared from list!`, "success");
    } else if (["bad_question", "bad_options", "outdated"].includes(verdict)) {
      st.mismatches[mmIdx] = { ...mm, issueType: verdict, issueNote: jNote || jExp, aiCorrect: ["A", "B", "C", "D"].includes(jAns) ? jAns : "", aiExp: jExp, sources, chosenAction: "keep" };
      haptic(18);
      showToast(`🌐 Google Confirmed (${verdict})${sources.length ? ` • ${sources.length} proof links` : ""}!`, "warn");
    } else if (["A", "B", "C", "D"].includes(jAns) && jAns !== mm.oldCorrect) {
      st.mismatches[mmIdx] = { ...mm, issueType: "wrong_answer", issueNote: jNote, aiCorrect: jAns, aiExp: jExp || mm.aiExp, sources, chosenAction: "ai" };
      haptic(18);
      showToast(`🌐 Confirmed: Option ${jAns} is correct${sources.length ? ` (${sources.length} proof links)` : ""}!`, "success");
    }
    renderPyqBulkAuditScreen();
  } catch (err) {
    showToast(err.message || "Verification failed.", "warn");
  } finally {
    setLoading(false);
  }
}


/* =========================================================
   13. 1-CLICK RETRY PASS 2 ONLY (NO NEED TO RE-RUN PASS 1!)
========================================================= */
async function retryPendingBulkPass2() {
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

  setLoading(true, `⚖️ Retrying Pass 2 Google Judge (${queue.length} Qs)...`);
  try {
    const judgeBatches = cbtBuildAdaptiveBatches(queue, (s) => (s.text || "").length + 260, 4500, 5);
    const existingUids = new Set(st.mismatches.map((x) => x.uid));

    await cbtRunParallelBatches({
      batches: judgeBatches,
      concurrency: 1,
      bisectBatchFn: true,
      processBatch: async (jChunk, jbIdx) => {
        if (jbIdx > 0) await new Promise((r) => setTimeout(r, 1500));
        const { sysPrompt: jSys, usrPrompt: jUsr } = buildPyqStrictJudgePrompts(st.lang || "Hindi", jChunk);
        try {
          const jRes = await callGeminiTextJsonBatch(apiKeys, jSys, jUsr, "smart", null, jbIdx, {
            useJudgeTier: true,
            useGoogleSearch: true,
            responseSchema: CBT_AI_SCHEMAS.pass2Judge,
            thinkingBudget: 8192,
            maxOutputTokens: 24576,
            timeoutMs: 110000
          });
          st.usedModel = jRes.usedModel || st.usedModel;

          jRes.items.forEach((jItem, pos) => {
            const localI = jItem.idx !== undefined && jItem.idx !== null ? parseInt(jItem.idx, 10) : pos;
            const sup = jChunk[localI] || jChunk[pos];
            if (!sup) return;

            const verdict = String(jItem.verdict || "").trim().toLowerCase();
            const jAns = cbtAnswer(jItem.correct);
            const jExp = String(jItem.explanation || "").trim();
            const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
            const jConf = jItem.confidence;
              if (!cbtConfidence(jConf) || jConf < 90) return;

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

    haptic(22);
    if (st.pendingPass2Suspects.length > 0) {
      showToast(`⏸️ ${st.pendingPass2Suspects.length} Qs still pending — retry in 20s.`, "warn");
    } else if (st.mismatches.length > 0) {
      showToast(`⚖️ Pass 2 Complete (${st.usedModel || "AI"}): ${st.mismatches.length} Flagged items!`, "warn");
    } else {
      showToast(`✅ Pass 2 Complete (${st.usedModel || "AI"}): Review returned. Check pending items.`, "success");
    }
    renderPyqBulkAuditScreen();
  } finally {
    setLoading(false);
  }
}

async function copyPendingPass2Prompt() {
  const st = pyqAuditState;
  if (!st || !Array.isArray(st.pendingPass2Suspects) || !st.pendingPass2Suspects.length) return;
  st.proPass2Source = "pending";
  st.proBoxOpen = true;
  const formatted = st.pendingPass2Suspects.map((s) => ({
    qId: s.qId,
    text: s.text,
    options: s.options,
    oldCorrect: s.oldCorrect,
    issueType: s.firstStatus || "verify_web",
    aiCorrect: s.firstAiAns || "",
    issueNote: s.firstAnalysis || ""
  }));
  const txt = cbtBuildProPass2ReverifyPrompt(st.lang || "Hindi", formatted);
  try {
    await navigator.clipboard.writeText(txt);
    haptic(16);
    showToast(`📋 Copied Pass-2 Prompt for ${formatted.length} pending Qs! Paste the Gemini App reply in the Pro Box below.`, "success");
  } catch (_) {
    cbtDownloadTextFile(`Pending_Pass2_${formatted.length}Qs.txt`, txt);
    showToast("📁 Downloaded .txt file for pending Qs! Paste the Gemini App reply below.", "success");
  }
  renderPyqBulkAuditScreen();
  const pasteBox = document.getElementById("audit-pro-paste-in");
  if (pasteBox) pasteBox.scrollIntoView({ behavior: "smooth", block: "center" });
}


async function resumePendingBulkPass1() {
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
  const concurrency = Math.min(apiKeys.length, 2); // Gentler concurrency to avoid instant 429

  setLoading(true, `🔄 Resuming ${workQueue.length} remaining questions...`);
  const pass1Suspects = [];
  try {
    const batches = cbtBuildAdaptiveBatches(
      workQueue,
      (x) => (x.q.text || "").length + JSON.stringify(x.q.options || {}).length + 80,
      4500,
      mode === "exp_only" ? 14 : 10
    );

    if (mode === "exp_only") {
      const res = await cbtRunParallelBatches({
        batches, concurrency, bisectBatchFn: true,
        processBatch: async (batchItems, bIdx) => {
          const { sysPrompt, usrPrompt } = buildPyqShortLineOnlyPrompts(st.lang, batchItems);
          const resObj = await callGeminiTextJsonBatch(apiKeys, sysPrompt, usrPrompt, st.modelPref, null, bIdx, {
            useJudgeTier: true, responseSchema: CBT_AI_SCHEMAS.shortLineOnly, thinkingBudget: 2048, maxOutputTokens: 24576, timeoutMs: 85000
          });
          st.usedModel = resObj.usedModel || st.usedModel;
          const byIdx = new Map(batchItems.map((x) => [x.idx, x]));
          resObj.items.forEach((item, pos) => {
            const idxNum = item.idx !== undefined && item.idx !== null ? parseInt(item.idx, 10) : NaN;
            const work = byIdx.get(idxNum) || batchItems[pos];
            if (!work) return;
            const expText = String(item.explanation || item.trick || item.exp || "").trim();
            if (expText) {
              work.q.explanation = expText;
              st.expFilledByChapter[work.pyqId] = (st.expFilledByChapter[work.pyqId] || 0) + 1;
            }
            st.scannedQsCount++;
          });
        }
      });
      if (res.failedItems && res.failedItems.length) {
        st.pendingPass1Work = res.failedItems;
        st.lastError = `${res.failedItems.length} Qs are still remaining.`;
      }
      renderPyqBulkAuditScreen();
      return;
    }

    const { sysPrompt } = buildPyqBlindVerifyPrompts(st.lang);
    const p1Res = await cbtRunParallelBatches({
      batches, concurrency, bisectBatchFn: true,
      processBatch: async (batchItems, bIdx) => {
        const usrPrompt = buildPyqBlindVerifyUserPrompt(batchItems);
        const resObj = await callGeminiTextJsonBatch(apiKeys, sysPrompt, usrPrompt, st.modelPref, null, bIdx, {
          useJudgeTier: false, responseSchema: CBT_AI_SCHEMAS.pass1Audit, thinkingBudget: 4096, maxOutputTokens: 32768, timeoutMs: 110000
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
          const aiAns = cbtAnswer(item.correct || item.answer || item.ans);
          const expText = String(item.explanation || item.trick || item.exp || "").trim();
          const whyWrongText = String(item.whyWrong || item.analysis || "").trim();
          const confNum = item.confidence;
          if (!cbtConfidence(confNum)) return;
          st.scannedQsCount++;
          const isFault = ["bad_question", "bad_options", "outdated"].includes(stFlag) && confNum >= 70;
          const needsWeb = stFlag === "verify_web";
          const isMismatch = ["A", "B", "C", "D"].includes(aiAns) && aiAns !== q.correct && confNum >= 65;
          const isLowConfOk = stFlag === "ok" && confNum < 70;
          if (isFault || needsWeb || isMismatch || isLowConfOk) {
            pass1Suspects.push({
              uid: `${work.pyqId}_${work.qIdx}`, pyqId: work.pyqId, chapterTitle: work.chapterTitle,
              qIndex: work.qIdx, qId: q.id, text: q.text, options: q.options, oldCorrect: q.correct,
              firstStatus: needsWeb ? "verify_web" : isFault ? stFlag : isLowConfOk ? "low_confidence" : "mismatch", firstAiAns: aiAns, firstAnalysis: whyWrongText || expText, firstExp: expText
            });
          } else if (mode === "audit_and_exp" && expText && (!q.explanation || !q.explanation.trim())) {
            q.explanation = expText;
            st.expFilledByChapter[work.pyqId] = (st.expFilledByChapter[work.pyqId] || 0) + 1;
          }
        });
      }
    });

    if (p1Res.failedItems && p1Res.failedItems.length) {
      st.pendingPass1Work = p1Res.failedItems;
      st.lastError = `${p1Res.failedItems.length} Qs are still pending due to rate limits.`;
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
}