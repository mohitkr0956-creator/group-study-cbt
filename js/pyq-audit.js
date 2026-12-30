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
    .map((s) => {
      const safeTitle = esc(String(s.title || "Source").slice(0, 32));
      const safeUri = esc(String(s.uri || ""));
      return `<a href="${safeUri}" target="_blank" rel="noopener noreferrer" class="q-meta-pill" style="text-decoration:none;background:#eff6ff;color:#1d4ed8;border-color:#bfdbfe;font-size:10.5px;padding:3px 8px;">🌐 ${safeTitle} ↗</a>`;
    })
    .join("");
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
First think and write verified factual "analysis" (20–35 words), then set "status" ("ok" | "bad_question" | "bad_options" | "outdated" | "verify_web"), then "correct" ("A"|"B"|"C"|"D" or ""), "whyWrong" (empty if ok, else exact reason why question/options are wrong), and crisp 2–3 bullet Exam Notes in "explanation" (30–45 words: direct answer proof + 1–2 high-yield related static exam facts, formatted with "• " bullets separated by \n).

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

  const usrPrompt = `Write crisp 2–3 bullet Exam Notes ("• " separated by \\n, 30–45 words total) in "explanation" for each question below:\n${payloadText}`;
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
   - "old_correct": Saved Key is CORRECT or acceptable in Indian SSC/RRB exams (1st pass was a false alarm or minor ambiguity). Set "issueNote": "" and write 2–3 Exam Notes in "explanation" proving Saved Key.
   - "ai_correct": Saved Key is DEFINITELY FACTUALLY WRONG and one option in A/B/C/D is 100% undeniably correct. Set "correct" to that option, explain clearly in "issueNote" WHY the old Saved Key is wrong, and write 2–3 Exam Notes in "explanation".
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
  if (!apiKeys.length) throw new Error("API Key set nahi hai.");

  const langRule =
    lang === "English"
      ? "Write the explanation in crisp Indian competitive-exam English only."
      : lang === "Hindi"
      ? "Write the explanation in pure, clear Hindi (Devanagari script) only."
      : "Match the language of the question.";

  const sysPrompt = `You are an expert Indian competitive exam teacher. ${langRule} NEVER use LaTeX ($...$, \\frac, \\text{}). Use plain Unicode symbols only.\n${typeof cbtBuildExamNotesPromptRule === "function" ? cbtBuildExamNotesPromptRule() : ""}\nReturn ONLY a valid JSON array: [{"idx":0,"explanation":"• Direct answer proof\\n• High-yield related exam fact 1\\n• High-yield related exam fact 2"}]`;
  const o = qObj.options || {};
  const usrPrompt = `Write crisp 2–3 bullet Exam Notes ("• " separated by \\n, 30–45 words total) in "explanation" proving WHY Option ${targetCorrect} (${o[targetCorrect] || ""}) is correct following the subject-specific Exam Notes rules. Do not invent a proof.
Q: ${qObj.text}
A) ${o.A || ""} | B) ${o.B || ""} | C) ${o.C || ""} | D) ${o.D || ""}
Correct Answer: Option ${targetCorrect} (${o[targetCorrect] || ""})`;

  const resObj = await callGeminiTextJsonBatch(apiKeys, sysPrompt, usrPrompt, modelPref || "smart", null, 0, {
    useJudgeTier: true,
    responseSchema: CBT_AI_SCHEMAS.shortLineOnly,
    thinkingBudget: 2048
  });
  const first = resObj && resObj.items && resObj.items[0];
  const notes=cbtAiNotes(first?.explanation||first?.exp||first?.trick);
  if(!notes)throw Error("2–3 valid exam points nahi mile.");
  return notes;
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
       <textarea id="st-ed-text" style="min-height:80px;line-height:1.45;">${escRaw(q.text)}</textarea>
     </div>
     <div class="grid-2">
       <div class="form-group"><label>Option A</label><input type="text" id="st-ed-a" value="${escRaw(o.A || "")}" /></div>
       <div class="form-group"><label>Option B</label><input type="text" id="st-ed-b" value="${escRaw(o.B || "")}" /></div>
       <div class="form-group"><label>Option C</label><input type="text" id="st-ed-c" value="${escRaw(o.C || "")}" /></div>
       <div class="form-group"><label>Option D</label><input type="text" id="st-ed-d" value="${escRaw(o.D || "")}" /></div>
     </div>
     <div class="form-group">
       <label>Correct Option</label>
       <select id="st-ed-ans">
         ${["A", "B", "C", "D"].map((k) => `<option value="${k}" ${q.correct === k ? "selected" : ""}>Option ${k}</option>`).join("")}
       </select>
     </div>
     <div class="form-group">
       <label>Explanation / Short Line</label>
       <textarea id="st-ed-exp" style="min-height:66px;line-height:1.4;">${escRaw(q.explanation || "")}</textarea>
     </div>
     <div class="btn-row">
       <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
       <button type="button" class="btn btn-success" style="flex:1;" onclick="saveStudioEditQModal(${qIdx})">✓ Save Changes</button>
     </div>`
  );
}

function saveStudioEditQModal(qIdx) {
  if (!pyqStudio || !pyqStudio.questions[qIdx]) return;
  const fresh=gsReadEditor("st-ed",pyqStudio.questions[qIdx]);if(!fresh)return;
  const {text,options:{A,B,C,D},correct}=fresh;
  const explanation = document.getElementById("st-ed-exp").value.trim();
  gsApplyEditor(pyqStudio.questions[qIdx],fresh);
  const q = pyqStudio.questions[qIdx];
  q.text = text;
  q.options = { A, B, C, D };
  q.correct = correct;
  if (explanation) q.explanation = explanation;
  else delete q.explanation;
  delete q._aiMismatch;
  q._aiVerified = !gsHasImages(q);

  closeModal();
  haptic(14);
  savePyqStudioDraft(true);
  showToast(`Question #${qIdx + 1} update ho gaya!`, "success");
  renderPyqUploadStudio();
}

function applyStudioAiFix(qIdx, newCorrect) {
  if (!pyqStudio || !pyqStudio.questions[qIdx]) return;
  const q = pyqStudio.questions[qIdx];
  const mm = q._aiMismatch;
  if (["A", "B", "C", "D"].includes(newCorrect)){
    if(q.correct!==newCorrect)delete q.explanation;
    q.correct = newCorrect;
  }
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
    setLoading(true, `Option ${q.correct} ke liye short line ban rahi hai...`);
    try {
      const freshExp = await generateSingleQuestionExplanation(q, q.correct, pyqStudio.expLang || "Hindi", pyqStudio.expModelPref || "smart");
      if (freshExp) q.explanation = freshExp;
      showToast(`✓ Purana Option (${q.correct}) rakha + nayi short line update ho gayi!`, "success");
    } catch (_) {
      showToast("Purana answer safe rakha (Exp abhi nahi ban payi).", "warn");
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
      delete q.explanation;
      if (mm.aiExp) q.explanation = mm.aiExp;
      delete q._aiMismatch;
      q._aiVerified = true;
      fixed++;
    }
  });
  haptic(20);
  savePyqStudioDraft(true);
  showToast(`✅ ${fixed} Galat answers AI ke hisaab se sahi ho gaye! Ab Publish dabao.`, "success");
  renderPyqUploadStudio();
}

function dismissAllStudioAiMismatches() {
  if (!pyqStudio) return;
  pyqStudio.questions.forEach((q) => { delete q._aiMismatch; });
  savePyqStudioDraft();
  showToast("Saare alerts hata diye gaye.");
  renderPyqUploadStudio();
}

/* --- 2ND-PASS RE-VERIFY ONLY FLAGGED QUESTIONS INSIDE STUDIO --- */
async function reverifyStudioFlaggedOnly() {
  if (!pyqStudio) return;
  syncPyqStudioFormFields();
  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    showToast("Pehle Photo / PDF → AI tab me ⚙️ API Key setup karo!", "warn");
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
    showToast("Re-verify karne ke liye koi flagged question nahi hai.", "success");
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
          const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
          const jExp = st.auditMode==="audit_only"?"":cbtAiNotes(jItem.explanation);
          const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();

          const jConf = jItem.confidence !== undefined ? parseInt(jItem.confidence, 10) : 95;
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
    showToast(`⚖️ 2nd-Pass Complete: ${confirmed} Pakke Issues • ${cleared} False Alarms Auto-Clear!`, confirmed ? "warn" : "success");
    renderPyqUploadStudio();
  } catch (err) {
    showToast(err.message || "2nd-pass re-verify fail ho gaya.", "warn");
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
    showToast("Pehle Photo / PDF → AI tab me ⚙️ API Key setup karo!", "warn");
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
    showToast("Sabhi questions me short line / explanation pehle se hai!", "success");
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
    ? "✨ Short lines / tricks generate ho rahi hain..."
    : "⏳ Pass 1/2: Parallel Deep Audit shuru ho raha hai...";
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
        showToast(`⚠️ ${expAddedTotal} Short Lines bani, par ${expBatchRes.failedItems.length} Qs limit par ruk gaye — dubara button dabao (sirf bache hue banenge).`, "warn");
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
          const aiAns = String(item.correct || item.answer || item.ans || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
          const expText = String(item.explanation || item.trick || item.exp || "").trim();
          const whyWrongText = String(item.whyWrong || item.analysis || "").trim();

          checkedTotal++;
          const confNum = item.confidence !== undefined ? parseInt(item.confidence, 10) : 95;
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
      statusText = `⏳ Pass 1 done (${suspects.length} doubtful) • 4s me Pass 2 (Google Judge) shuru...`;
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
              const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
              const jExp = st.auditMode==="audit_only"?"":cbtAiNotes(jItem.explanation);
              const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();

              const jConf = jItem.confidence !== undefined ? parseInt(jItem.confidence, 10) : 95;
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
            showToast(`⚠️ Pass 2 limit par ruk gaya (${jChunk.length} Qs pending) — 20s baad retry karo.`, "warn");
          }
        }
      });
    }

    const totalSec = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
    const stSkippedCount = (p1BatchRes && p1BatchRes.failedItems ? p1BatchRes.failedItems.length : 0) + studioPass2Skipped;
    haptic(22);
    if (stSkippedCount > 0) {
      showToast(`⚠️ Partial Check: ${checkedTotal}/${targetIndices.length} Qs check hue (${stSkippedCount} Qs limit par baki hain).`, "warn");
    } else if (confirmedIssues > 0) {
      showToast(
        `🚨 2-Stage Confirmed: ${confirmedIssues} Pakke Issues!${clearedFalseAlarms ? ` (${clearedFalseAlarms} false alarms auto-clear)` : ""} • ${totalSec}s`,
        "warn"
      );
    } else {
      showToast(
        `✅ Sabhi ${checkedTotal} Qs 100% Sahi Hain!${clearedFalseAlarms ? ` (${clearedFalseAlarms} doubtful auto-verified)` : ""}${expAddedTotal ? ` (+${expAddedTotal} Short Lines)` : ""} • ${totalSec}s`,
        "success"
      );
    }
    renderPyqUploadStudio();
  } catch (err) {
    console.error(err);
    if (checkedTotal > 0) {
      showToast(`✓ ${checkedTotal} Qs check ho gaye! Bache hue par retry karo.`, "warn");
      renderPyqUploadStudio();
    } else {
      if (statusEl) statusEl.innerHTML = `<div class="bulk-error-box">${esc(err.message || "AI fail ho gaya.")}</div>`;
      if (btnAll) btnAll.disabled = false;
      showToast(err.message || "Verification fail ho gaya.", "warn");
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
   - Gemini App Pro Prompt (.txt + Safe Chunk Copy + Merge)
========================================================= */
async function openPyqBulkAudit(scopeType = "chapter", scopeKey = "") {
  if (!currentUser || currentUser.role !== "admin") {
    showToast("Sirf Admin AI Audit chala sakta hai.", "warn");
    return;
  }

  stopAllTimers();
  pyqStopTimer();
  setExamChrome(false);
  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("history");
  pyqViewActive = true;

  setLoading(true, "Loading chapters for AI Audit...");
  try {
    await loadPyqIndex(false);
    const items =
      scopeType === "full"
        ? pyqIndexCache.metas.filter(
            (m) =>
              m.type === "full" &&
              (!scopeKey || scopeKey === "all" || String(m.examType || "").trim().toLowerCase() === String(scopeKey).trim().toLowerCase())
          )
        : pyqIndexCache.metas.filter((m) => m.type === "chapter" && m.subject === scopeKey);

    if (!items.length) {
      showToast("Audit karne ke liye koi uploaded chapter/set nahi mila.", "warn");
      return;
    }

    const defaultLimit = items.length <= 5 ? items.length : 3;
    const selectedIds = {};
    items.forEach((m, idx) => { selectedIds[m.id] = idx < defaultLimit; });

    pyqAuditState = {
      scopeType,
      scopeKey,
      chapters: items,
      selectedIds,
      auditMode: "audit_and_exp", // 'audit_and_exp' | 'audit_only' | 'exp_only'
      lang: "Hindi",
      modelPref: "smart",
      fillMissingExp: true,
      running: false,
      abortRequested: false,
      scannedDone: false,
      scannedChaptersCount: 0,
      scannedQsCount: 0,
      clearedFalseAlarms: 0,
      totalTargetQs: 0,
      usedModel: "",
      loadedBanks: {},
      expFilledByChapter: {},
      dirtyEditedChapters: {},
      lastError: "",
      proBoxOpen: false,
      proPack: null,
      proCopiedParts: {},
      proMergedBatches: 0,
      proPass2Source: "",
      pendingPass1Work: [],
      pendingPass2Suspects: [],
      mismatches: []
    };

    window.scrollTo({ top: 0, behavior: "instant" });
    renderPyqBulkAuditScreen();
  } finally {
    setLoading(false);
  }
}

function exitPyqBulkAudit() {
  if (pyqAuditState && pyqAuditState.running) {
    if (!confirm("AI Audit abhi chal raha hai. Kya ise rok kar bahar nikalna hai?")) return;
    pyqAuditState.abortRequested = true;
  }
  const st = pyqAuditState;
  pyqAuditState = null;
  if (st && st.scopeType === "full") openPyqFullMocksView(st.scopeKey || "all");
  else if (st && st.scopeKey) openPyqSubjectView(st.scopeKey);
  else switchTab("history");
}

function toggleAuditChapterCheck(pyqId, checked) {
  if (!pyqAuditState || pyqAuditState.running) return;
  pyqAuditState.selectedIds[pyqId] = Boolean(checked);
  pyqAuditState.proPack = null;
  pyqAuditState.selectionChanged=true;
  pyqAuditState.proCopiedParts = {};
  if(document.querySelector(".gs-manual"))renderPyqBulkAuditScreen();else updatePyqAuditSelectionHeader();
}

function toggleAllAuditChapters(selectAll) {
  if (!pyqAuditState || pyqAuditState.running) return;
  pyqAuditState.chapters.forEach((m) => { pyqAuditState.selectedIds[m.id] = Boolean(selectAll); });
  pyqAuditState.proPack = null;
  pyqAuditState.selectionChanged=true;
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
    pBtn.textContent = `⚡ Prepare Prompt (${picked.length} Ch • ${totalQs} Qs)`;
    pBtn.disabled = picked.length === 0;
  }
  const cntEl = document.getElementById("audit-sel-summary");
  if (cntEl) cntEl.textContent = `${picked.length}/${pyqAuditState.chapters.length} Selected (${totalQs} Qs)`;
}

function setAuditMismatchAction(uidVal, action) {
  if (!pyqAuditState) return;
  const item = pyqAuditState.mismatches.find((x) => x.uid === uidVal);
  if (!item) return;
  item.chosenAction = action;
  haptic(10);
  renderPyqBulkAuditScreen();
}

function setAllAuditMismatchesAction(action) {
  if (!pyqAuditState) return;
  pyqAuditState.mismatches.forEach((x) => {
    if (action === "ai" && x.issueType && x.issueType !== "wrong_answer") return;
    x.chosenAction = action;
  });
  haptic(12);
  renderPyqBulkAuditScreen();
}

async function rewriteAuditExpForChosenOption(uidVal) {
  const st = pyqAuditState;
  if (!st) return;
  const mm = st.mismatches.find((x) => x.uid === uidVal);
  if (!mm) return;
  const bank = st.loadedBanks[mm.pyqId];
  const qObj = bank && bank.find((q) => q.id === mm.qId);
  if (!qObj) return;

  const targetOpt = mm.chosenAction === "keep" ? mm.oldCorrect : mm.chosenAction === "ai" ? mm.aiCorrect : mm.chosenAction;
  if (!["A", "B", "C", "D"].includes(targetOpt)) {
    showToast("Pehle koi valid option (A-D) select karo.", "warn");
    return;
  }

  setLoading(true, `Option ${targetOpt} ke liye nayi short line ban rahi hai...`);
  try {
    const freshExp = await generateSingleQuestionExplanation(qObj, targetOpt, st.lang || "Hindi", st.modelPref || "strict");
    if (!freshExp) throw new Error("Explanation generate nahi ho payi.");
    mm.customExp = freshExp;
    mm.customExpForOpt = targetOpt;
    qObj.explanation = freshExp;
    st.dirtyEditedChapters[mm.pyqId] = true;
    haptic(16);
    showToast(`✓ Option ${targetOpt} ke hisaab se nayi short line ready! Save dabao.`, "success");
    renderPyqBulkAuditScreen();
  } catch (err) {
    showToast(err.message || "Explanation rewrite fail ho gaya.", "warn");
  } finally {
    setLoading(false);
  }
}

function openAuditEditQuestionModal(uidVal) {
  const st = pyqAuditState;
  if (!st) return;
  const mm = st.mismatches.find((x) => x.uid === uidVal);
  if (!mm) return;
  const bank = st.loadedBanks[mm.pyqId];
  const qObj = bank && bank.find((q) => q.id === mm.qId);
  if (!qObj) return;

  const o = qObj.options || {};
  openModal(
    `✏️ Edit Sawal • ${esc(mm.chapterTitle)} (Q${mm.qIndex + 1})`,
    `${mm.issueNote ? `<div class="bulk-error-box" style="background:#fffbeb;border-color:#fcd34d;color:#92400e;"><b>⚠️ AI Note:</b> ${gsMathText(mm.issueNote)}</div>` : ""}
     <div class="form-group">
       <label>Question Text</label>
       <textarea id="au-ed-text" style="min-height:80px;line-height:1.45;">${escRaw(qObj.text)}</textarea>
     </div>
     <div class="grid-2">
       <div class="form-group"><label>Option A</label><input type="text" id="au-ed-a" value="${escRaw(o.A || "")}" /></div>
       <div class="form-group"><label>Option B</label><input type="text" id="au-ed-b" value="${escRaw(o.B || "")}" /></div>
       <div class="form-group"><label>Option C</label><input type="text" id="au-ed-c" value="${escRaw(o.C || "")}" /></div>
       <div class="form-group"><label>Option D</label><input type="text" id="au-ed-d" value="${escRaw(o.D || "")}" /></div>
     </div>
     <div class="form-group">
       <label>Correct Option</label>
       <select id="au-ed-ans">
         ${["A", "B", "C", "D"].map((k) => `<option value="${k}" ${qObj.correct === k ? "selected" : ""}>Option ${k}</option>`).join("")}
       </select>
     </div>
     <div class="form-group">
       <label>Explanation / Short Line</label>
       <textarea id="au-ed-exp" style="min-height:66px;line-height:1.4;">${escRaw(qObj.explanation || "")}</textarea>
     </div>
     <div class="btn-row">
       <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
       <button type="button" class="btn btn-success" style="flex:1;" onclick="saveAuditEditQuestionModal('${uidVal}')">✓ Update & Mark Ready</button>
     </div>`
  );
}

function saveAuditEditQuestionModal(uidVal) {
  const st = pyqAuditState;
  if (!st) return;
  const mm = st.mismatches.find((x) => x.uid === uidVal);
  if (!mm) return;
  const bank = st.loadedBanks[mm.pyqId];
  const qObj = bank && bank.find((q) => q.id === mm.qId);
  if (!qObj) return;

  const fresh=gsReadEditor("au-ed",qObj);if(!fresh)return;
  const {text,options:{A,B,C,D},correct}=fresh;
  const explanation = document.getElementById("au-ed-exp").value.trim();
  gsApplyEditor(qObj,fresh);
  qObj.text = text;
  qObj.options = { A, B, C, D };
  qObj.correct = correct;
  if (explanation) qObj.explanation = explanation;
  else delete qObj.explanation;

  mm.text = text;
  mm.options = { A, B, C, D };
  mm.oldCorrect = correct;
  mm.chosenAction = "edited";
  st.dirtyEditedChapters[mm.pyqId] = true;

  closeModal();
  haptic(16);
  showToast("Sawal edit ho gaya! Neeche Cloud Save button dabao.", "success");
  renderPyqBulkAuditScreen();
}

function markAuditQuestionDeleted(uidVal) {
  const st = pyqAuditState;
  if (!st) return;
  const mm = st.mismatches.find((x) => x.uid === uidVal);
  if (!mm) return;
  mm.chosenAction = mm.chosenAction === "delete" ? "keep" : "delete";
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
    showToast("API Key nahi mili! Neeche '📋 Copy 2nd-Pass Prompt' se Gemini App me re-check kar lo.", "warn");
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
          const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
          const jExp = st.auditMode==="audit_only"?"":cbtAiNotes(jItem.explanation);
          const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();

          const jConf = jItem.confidence !== undefined ? parseInt(jItem.confidence, 10) : 95;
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
    showToast(`⚖️ 2nd-Pass Final Result: ${nextMismatches.length} Pakke Issues • ${cleared} False Alarms Clear!`, nextMismatches.length ? "warn" : "success");
    renderPyqBulkAuditScreen();
  } catch (err) {
    showToast(err.message || "2nd-pass re-verify fail ho gaya.", "warn");
  } finally {
    setLoading(false);
  }
}

async function copyBulkPass2ReverifyPrompt() {
  const st = pyqAuditState;
  if (!st || !st.mismatches.length) return;
  st.proPass2Source = "mismatches";
  st.proBoxOpen = true;
  const flagged=st.mismatches.map(m=>{
    const e=st.proPack?.entries.find(v=>v.pid===m.pyqId&&v.i===m.qIndex);
    return e?.figures.length ? {...m,figureRef:e.ref}:m;
  });
  const promptText = cbtBuildProPass2ReverifyPrompt(st.lang || "Hindi",flagged,st.auditMode);
  try {
    await navigator.clipboard.writeText(promptText);
    haptic(16);
    showToast(`📋 ${st.mismatches.length} Flagged Qs ka 2nd-Pass Prompt copy ho gaya! Gemini App me bhej kar neeche paste karo.`, "success");
  } catch (_) {
    cbtDownloadTextFile(`2nd_pass_reverify_${st.mismatches.length}Qs.txt`, promptText);
    showToast("📁 2nd-Pass Prompt .txt file download ho gayi!", "success");
  }
  renderPyqBulkAuditScreen();
}

function renderPyqBulkAuditScreen() {
  const st = pyqAuditState;
  if (!st) return switchTab("history");

  const pickedChapters = st.chapters.filter((m) => st.selectedIds[m.id]);
  const pickedQs = pickedChapters.reduce((s, m) => s + (m.totalQ || 0), 0);
  const scopeTitle = st.scopeType === "full" ? (st.scopeKey && st.scopeKey !== "all" ? st.scopeKey : "PYQ Full Mocks") : st.scopeKey;
  const mode = st.auditMode || "audit_and_exp";

  const activeFixesCount = st.mismatches.filter((x) => !["keep"].includes(x.chosenAction)).length;
  const dirtyManualCount = Object.keys(st.dirtyEditedChapters || {}).length;
  const totalExpFilled = Object.values(st.expFilledByChapter || {}).reduce((a, b) => a + b, 0);

  const proPackHtml = cbtProPanel(st.proPack);

  const pickerHtml = !st.running
    ? `<div class="card anim-in" style="padding:13px;">
         <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
           <div>
             <strong style="font-size:13.5px;">1. Chapters Chuno (Sets ya chapters)</strong>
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
             <option value="audit_and_exp" ${mode === "audit_and_exp" ? "selected" : ""}>🛡️ Deep Audit + 2–3 Short Lines</option>
             <option value="audit_only" ${mode === "audit_only" ? "selected" : ""}>🔍 Only Mistake Check (Fast)</option>
             <option value="exp_only" ${mode === "exp_only" ? "selected" : ""}>✨ Only Short Line / Trick Writer (Answers Untouched)</option>
           </select>
         </div>

         <div class="grid-2" style="margin-bottom:10px;">
           <select id="audit-lang" style="padding:7px 10px;font-size:12.5px;" onchange="if(pyqAuditState){ pyqAuditState.lang=this.value; pyqAuditState.proPack=null; renderPyqBulkAuditScreen(); }">
             <option value="Hindi" ${st.lang === "Hindi" ? "selected" : ""}>Hindi (Devanagari)</option>
             <option value="English" ${st.lang === "English" ? "selected" : ""}>English (Pure)</option>
             <option value="Same as question" ${st.lang === "Same as question" ? "selected" : ""}>Same as Question</option>
           </select>
           <select id="audit-model" style="padding:7px 10px;font-size:12.5px;" onchange="if(pyqAuditState) pyqAuditState.modelPref=this.value;">
             <option value="smart" ${st.modelPref !== "strict" ? "selected" : ""}>Auto: 4 Hydrogen + 4 Neon + 2.5 Flash (Backup ON)</option>
             <option value="strict" ${st.modelPref === "strict" ? "selected" : ""}>Strict: Sirf Tier-1 / Judge (No Lite)</option>
           </select>
         </div>

         <button type="button" id="btn-audit-start" class="btn btn-ai-magic btn-full" ${pickedChapters.length === 0 ? "disabled" : ""} onclick="runPyqBulkAuditScan()">
           ${mode === "exp_only" ? `✨ Write Short Lines (${pickedChapters.length} Ch • ${pickedQs} Qs)` : `🛡️ Start 2-Stage Strict Audit (${pickedChapters.length} Ch • ${pickedQs} Qs)`}
         </button>

         <div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--border);">
           <button type="button" class="btn btn-sm btn-primary btn-full" onclick="document.getElementById('audit-pro-box').classList.toggle('hidden')">
             ⚡ Gemini App · TXT / Parts + Exam Notes
           </button>
           <div id="audit-pro-box" class="ai-key-box ${st.lastError || st.proBoxOpen || st.proPack ? "" : "hidden"}" style="margin-top:9px;margin-bottom:0;background:#f8fafc;">
             <div style="font-size:12.5px;font-weight:800;color:var(--navy);margin-bottom:4px;">⚡ Gemini App · Manual Audit</div>
             <p class="muted" style="font-size:11.5px;margin-bottom:8px;line-height:1.45;">
               1) <b>Prepare Prompt</b> dabao → <b>.txt Download</b> karke Gemini App me attach karo, ya <b>Safe Parts</b> ek-ek karke copy karo<br/>
               2) Gemini App ka JSON reply neeche paste karke <b>Merge / Load</b> dabao (multiple parts sab auto-merge honge!)<br/>
               3) Suggestions check karo. Upar <b>Cloud Par Save Karo</b> dabao. Review ke liye <b>2nd-Pass Prompt (App)</b> use kar sakte ho.
             </p>
             <button type="button" id="btn-audit-pro-prep" class="btn btn-sm btn-primary btn-full" style="margin-bottom:8px;" ${pickedChapters.length === 0 ? "disabled" : ""} onclick="prepareBulkAuditProPack()">
               ⚡ Prepare Prompt (${pickedChapters.length} Ch • ${pickedQs} Qs)
             </button>
             ${proPackHtml}
             <textarea id="audit-pro-paste-in" style="min-height:88px;font-size:12px;line-height:1.4;" placeholder="Gemini App se aaya hua JSON reply yahan paste karo (Part 1, Part 2, ya 2nd-Pass reply)..."></textarea>
             <div class="btn-row" style="margin-top:6px;">
               <button type="button" class="btn btn-sm btn-success" style="flex:1;" onclick="importBulkAuditProResult(true)">
                 ✓ Merge / Load JSON${st.proMergedBatches > 0 ? ` (${st.proMergedBatches} Loaded)` : ""}
               </button>

             </div>
           </div>
         </div>
       </div>`
    : "";

  const runningHtml = st.running
    ? `<div class="card anim-in" style="background:linear-gradient(135deg,#eef2ff,#f5f3ff);border-color:#a5b4fc;padding:14px;">
         <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
           <strong style="font-size:14px;color:#312e81;">🛡️ 2-Stage Parallel AI Engine Chal Raha Hai...</strong>
           <button type="button" class="btn btn-sm btn-danger-outline" onclick="stopPyqBulkAuditEarly()">⏹ Stop & Review</button>
         </div>
         <div class="mastery-bar-track" style="height:8px;margin-bottom:8px;">
           <div id="audit-prog-bar" class="mastery-bar-fill" style="width:4%;background:linear-gradient(90deg,#4f46e5,#06b6d4);"></div>
         </div>
         <div id="audit-live-banner" class="chip" style="width:100%;text-align:center;">⏳ Shuru ho raha hai...</div>
       </div>`
    : "";

  let resultsHtml = "";
  if (!st.running && (st.scannedDone || st.mismatches.length > 0 || totalExpFilled > 0 || dirtyManualCount > 0)) {
    const hasAnythingToSave = activeFixesCount > 0 || totalExpFilled > 0 || dirtyManualCount > 0;
    const affectedChapSet = new Set([
      ...st.mismatches.filter((x) => x.chosenAction !== "keep").map((x) => x.pyqId),
      ...Object.keys(st.dirtyEditedChapters || {}),
      ...Object.entries(st.expFilledByChapter || {}).filter(([, c]) => c > 0).map(([k]) => k)
    ]);
    const saveBtnLabel = hasAnythingToSave
      ? `☁️ Sabhi Changes (${affectedChapSet.size || 1} Ch${activeFixesCount ? ` • ${activeFixesCount} Fixes` : ""}${totalExpFilled ? ` • +${totalExpFilled} Short Lines` : ""}) Cloud Par Save Karo`
      : "";

    const pendingP1Count = Array.isArray(st.pendingPass1Work) ? st.pendingPass1Work.length : 0;
    const pendingP1CardHtml = pendingP1Count > 0
      ? `<div class="card anim-in" style="border:1.5px solid #f59e0b;background:#fffbeb;padding:14px;">
           <h3 style="color:#92400e;font-size:15px;">⏸️ ${pendingP1Count} questions pending</h3>
           <div class="muted" style="font-size:12px;color:#b45309;margin-top:4px;">
             App se resume karo ya sirf bache hue sawal Gemini App mein bhejo.
           </div>
           <div class="btn-row" style="margin-top:10px;">
             <button type="button" class="btn btn-warn btn-sm" style="flex:1;" onclick="resumePendingBulkPass1()">Resume in app</button>
             <button type="button" class="btn btn-primary btn-sm" style="flex:1" onclick="prepareBulkAuditProPack(true).then(()=>document.querySelector('.gs-manual')?.scrollIntoView({block:'center'}))">Gemini · Pending only</button>
           </div>
         </div>`
      : "";
    const pendingP2Count = Array.isArray(st.pendingPass2Suspects) ? st.pendingPass2Suspects.length : 0;
    const pendingP2CardHtml = pendingP2Count > 0
      ? `<div class="card anim-in" style="border:1.5px solid #f59e0b;background:#fffbeb;padding:14px;">
           <h3 style="color:#92400e;font-size:15px;">⏸️ Pass 2 Pending (${pendingP2Count} Doubtful Qs Baki Hain)</h3>
           <div class="muted" style="font-size:12px;color:#b45309;margin-top:4px;">
             Pass 1 (${st.scannedQsCount} Qs) complete ho gaya tha, par API 1-min limit ki wajah se in <b>${pendingP2Count} sawalon</b> ka Google Judge check baki hai. 20s ruk kar neeche button dabao — Pass 1 dubara nahi chalega!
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
          <h3 style="color:#065f46;font-size:15.5px;">${st.proPack ? (st.scannedQsCount < st.totalTargetQs ? "Replies pending · Pending TXT neeche hai" : "Sabhi replies mil gaye") : "Audit progress"}</h3>
          <div class="muted" style="font-size:12.5px;color:#047857;margin-top:4px;">
            Total <b>${st.scannedQsCount} Questions</b> (${st.scannedChaptersCount} Chapters) process hue${st.usedModel ? ` via <b>${esc(st.usedModel)}</b>` : ""}.
            ${st.clearedFalseAlarms > 0 ? `<br/>⚖️ 2nd-Pass Judge ne <b>${st.clearedFalseAlarms}</b> false alarms khud clear kar diye.` : ""}
            ${totalExpFilled > 0 ? `<br/>✨ <b>${totalExpFilled}</b> short lines / explanations ready hain save karne ke liye.` : ""}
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
          const pictureRow=st.loadedBanks[mm.pyqId]?.[mm.qIndex];
          const isFault = mm.issueType && mm.issueType !== "wrong_answer";
          const isKeep = mm.chosenAction === "keep";
          const isDelete = mm.chosenAction === "delete";
          const isEdited = mm.chosenAction === "edited";
          const targetOpt = mm.chosenAction === "ai" ? mm.aiCorrect : ["A", "B", "C", "D"].includes(mm.chosenAction) ? mm.chosenAction : mm.oldCorrect;

          const faultLabel =
            mm.issueType === "bad_question"
              ? "⚠️ Sawal Galat / Adhura Hai"
              : mm.issueType === "bad_options"
              ? "⚠️ Options Galat Hain"
              : mm.issueType === "outdated"
              ? "⏳ Outdated Sawal"
              : "";

          const optsHtml = ["A", "B", "C", "D"]
            .map((k) => {
              const isOld = k === mm.oldCorrect;
              const isAi = !isFault && k === mm.aiCorrect;
              const isManualSel = !isKeep && !isDelete && !isEdited && k === targetOpt && !isAi;
              const bg = isAi ? "#ecfdf5" : isManualSel ? "#eef2ff" : isOld ? "#ffe4e6" : "#fff";
              const bd = isAi ? "#6ee7b7" : isManualSel ? "#818cf8" : isOld ? "#fda4af" : "var(--border)";
              const lbl = isAi
                ? ` <b style="color:var(--success);">(AI suggestion)</b>`
                : isOld
                ? ` <b style="color:var(--danger);">(Purana${isEdited ? " Updated" : ""})</b>`
                : "";
              return `<div style="font-size:12px;padding:5px 8px;border-radius:8px;border:1px solid ${bd};background:${bg};margin-bottom:4px;"><b>${k}:</b> ${gsMathText(mm.options[k])}${lbl}</div>`;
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
                         <span class="badge badge-live">⚖️ AI suggestion: ${mm.aiCorrect}</span>`
                  }
                </div>
              </div>
              <div style="font-size:13.5px;font-weight:700;line-height:1.45;margin-bottom:8px;white-space:pre-wrap;">${gsMathText(mm.text)}</div>
              ${pictureRow && pictureRow.id===mm.qId ? gsFigure(pictureRow.img,"Diagram",true)+gsMiniOptions(pictureRow):""}
              ${optsHtml}
              ${mm.issueNote ? `<div class="bulk-error-box" style="margin-top:6px;margin-bottom:4px;background:#fffbeb;border-color:#fcd34d;color:#92400e;"><b>⚠️ Review reason</b> ${gsMathText(mm.issueNote)}</div>` : ""}
              ${mm.aiExp && !mm.customExp ? `<div class="exp-box" style="margin-top:6px;padding:7px 10px;font-size:12px;"><b>💡 Suggested notes (${mm.aiCorrect || "Note"}):</b> ${gsMathText(mm.aiExp)}</div>` : ""}
              ${mm.customExp ? `<div class="vault-ans-box" style="margin-top:6px;padding:7px 10px;font-size:12px;"><b>✨ Updated Short Line (Option ${mm.customExpForOpt}):</b> ${gsMathText(mm.customExp)}</div>` : ""}
              ${renderAdminGoogleSourcesHtml(mm.sources)}
              <div class="btn-row" style="margin-top:8px;align-items:center;">
                <button type="button" class="btn btn-sm btn-primary" onclick="verifySingleAuditQWithGoogle('${mm.uid}')">🌐 Google Verify</button>
                ${
                  !isFault && mm.aiCorrect
                    ? `<button type="button" class="btn btn-sm ${mm.chosenAction === "ai" ? "btn-success" : "btn-outline"}" style="flex:1;" onclick="setAuditMismatchAction('${mm.uid}', 'ai')">
                         ${mm.chosenAction === "ai" ? "✓ " : ""}AI Wala (${mm.aiCorrect})
                       </button>`
                    : ""
                }
                <button type="button" class="btn btn-sm ${isKeep ? "btn-warn" : "btn-outline"}" onclick="setAuditMismatchAction('${mm.uid}', 'keep')">
                  ${isKeep ? "✓ " : ""}Purana (${mm.oldCorrect}) Rakho
                </button>
                <button type="button" class="btn btn-sm btn-outline" onclick="openAuditEditQuestionModal('${mm.uid}')">✏️ Edit Q</button>
                ${
                  isKeep || ["A", "B", "C", "D"].includes(mm.chosenAction)
                    ? `<button type="button" class="btn btn-sm btn-primary" onclick="rewriteAuditExpForChosenOption('${mm.uid}')">✨ Opt ${targetOpt} Exp</button>`
                    : ""
                }
                ${
                  isFault
                    ? `<button type="button" class="btn btn-sm ${isDelete ? "btn-warn" : "btn-danger-outline"}" onclick="markAuditQuestionDeleted('${mm.uid}')">${isDelete ? "↩ Undo Del" : "🗑️ Del Q"}</button>`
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
              <strong style="font-size:14.5px;color:#be123c;">🚨 ${st.mismatches.length} sawal review ke liye</strong>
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
              ⚖️ 2nd-Pass Re-Verify Sirf In ${st.mismatches.length} Par (API)
            </button>
            <button type="button" class="btn btn-sm btn-outline" onclick="copyBulkPass2ReverifyPrompt()">
              📋 2nd-Pass Prompt (App)
            </button>
          </div>
          <div id="audit-save-status" class="hidden" style="margin-bottom:8px;"></div>
          ${
            saveBtnLabel
              ? `<button type="button" id="btn-audit-save" class="btn btn-success btn-full" onclick="savePyqBulkAuditFixes()">${saveBtnLabel}</button>`
              : `<div class="muted" style="font-size:12px;">Koi fix, edit ya explanation select karo save karne ke liye.</div>`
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
      <span class="ai-status-pill ai-ready">⚖️ In-app + Gemini</span>
    </div>

    <div class="card hero-result-card anim-in" style="padding:15px;">
      <h3 style="font-size:16.5px;">🛡️ ${esc(scopeTitle)} — Smart 2-Stage AI Audit</h3>
      <div class="hero-sub">Pass 1 Parallel Scan + Pass 2 Deep Re-Analysis ONLY on Flagged Qs • Gemini App · TXT + Parts</div>
    </div>

    ${runningHtml}
    ${!st.running && st.lastError ? `<div class="bulk-error-box anim-in" style="margin-bottom:12px;"><b>⚠️ Error Details:</b> ${esc(st.lastError)}</div>` : ""}
    ${resultsHtml}
    ${pickerHtml}
  `;
}

function stopPyqBulkAuditEarly() {
  if (!pyqAuditState || !pyqAuditState.running) return;
  pyqAuditState.abortRequested = true;
  showToast("Current batch complete hote hi ruk jayega aur ab tak ke results dikhenge.");
}

async function runPyqBulkAuditScan() {
  const st = pyqAuditState;
  if (!st || st.running) return;

  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    showToast("Pehle PYQ Studio → Photo / PDF AI me ⚙️ Gemini API Key save karo!", "warn");
    return;
  }

  const picked = st.chapters.filter((m) => st.selectedIds[m.id]);
  if (!picked.length) {
    showToast("Kam se kam 1 chapter select karo!", "warn");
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
  let statusText = "⏳ Chapters cloud se load ho rahe hain...";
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
        const origQs = await fetchPyqQuestions(meta.id, false);
        if (origQs.length) {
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
      st.scannedDone = true;
      showToast("Sabhi selected questions me short lines pehle se hain!", "success");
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
      st.scannedDone = true;
      const totalExp = Object.values(st.expFilledByChapter).reduce((a, b) => a + b, 0);
      if (blkExpRes.failedItems && blkExpRes.failedItems.length > 0) {
        st.pendingPass1Work = blkExpRes.failedItems;
        st.lastError = `Sirf ${st.scannedQsCount}/${st.totalTargetQs} Qs ki short line ban payi (${blkExpRes.failedItems.length} Qs API limit par ruk gaye).`;
        showToast(`⚠️ ${totalExp} Short Lines bani, ${blkExpRes.failedItems.length} baki hain!`, "warn");
      } else {
        showToast(`✨ ${totalExp} Short Lines ready! Neeche Cloud Save button dabao.`, "success");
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
          const aiAns = String(item.correct || item.answer || item.ans || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
          const expText = String(item.explanation || item.trick || item.exp || "").trim();
          const whyWrongText = String(item.whyWrong || item.analysis || "").trim();

          st.scannedQsCount++;
          const confNum = item.confidence !== undefined ? parseInt(item.confidence, 10) : 95;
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
      st.lastError = `Pass 1 me ${st.scannedQsCount}/${st.totalTargetQs} Qs check hue (${st.pendingPass1Work.length} Qs baki hain). Neeche 'Resume Remaining' dabao.`;
    }

    // PASS 2: 2ND-TIME DEEP RE-ANALYSIS ONLY ON FLAGGED QUESTIONS!
    if (pass1Suspects.length > 0 && pyqAuditState && !st.abortRequested) {
      statusText = `⏳ Pass 1 complete (${pass1Suspects.length} doubtful) • 4s cool-down ke baad Pass 2 (Google Judge)...`;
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
              const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
              const jExp = st.auditMode==="audit_only"?"":cbtAiNotes(jItem.explanation);
              const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();

              const jConf = jItem.confidence !== undefined ? parseInt(jItem.confidence, 10) : 95;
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
            st.lastError = "Pass 2 (Google Judge) API limit par ruk gaya: " + ((jErr && jErr.message) || "429") + " — neeche 1-Click 'Retry Pass 2 Only' se sirf bache hue sawal verify kar lo.";
          }

          progressPct = Math.min(99, 75 + Math.round((judgedSoFar / Math.max(1, pass1Suspects.length)) * 24));
          updateBanner();
        }
      });
    }

    st.scannedDone = true;
    progressPct = 100;
    const totalSec = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
    haptic(25);
    if (st.pendingPass2Suspects && st.pendingPass2Suspects.length > 0) {
      showToast(
        `⏸️ Pass 2 Pending: ${st.pendingPass2Suspects.length} Qs baki hain (20s baad 'Retry Pass 2 Only' dabao).`,
        "warn"
      );
    } else if (st.mismatches.length > 0) {
      showToast(
        `🚨 2-Stage Final: ${st.mismatches.length} Pakke Issues!${st.clearedFalseAlarms ? ` (${st.clearedFalseAlarms} false alarms clear)` : ""} • ${totalSec}s`,
        "warn"
      );
    } else {
      showToast(
        `✅ Sabhi ${st.scannedQsCount} Qs 100% Sahi Hain!${st.clearedFalseAlarms ? ` (${st.clearedFalseAlarms} false alarms clear)` : ""} • ${totalSec}s`,
        "success"
      );
    }
  } catch (err) {
    console.error(err);
    st.lastError = (err && err.message) || "AI Audit me network/limit issue aaya.";
    st.scannedDone = st.scannedQsCount > 0;
    showToast(
      st.mismatches.length > 0
        ? `Audit ruk gaya par ab tak ${st.mismatches.length} verified issues safe hain.`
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

async function savePyqBulkAuditFixes() {
  const st = pyqAuditState;
  if (!st || st.running || st.saving || st.preparing)return;
  if(st.proVersions){
    const changed=Object.keys(st.proVersions).some(id=>{
      const meta=pyqIndexCache.metas.find(m=>m.id===id);
      return !meta || (Number(meta.updatedAt)||0)!==st.proVersions[id];
    });
    if(changed){showToast("Set update/delete ho gaya. Naye set par audit dobara karo.","warn");return;}
  }
  const dirtyIds = new Set(Object.keys(st.dirtyEditedChapters || {}));
  const deleteIdsByChap = {};
  const activeFixes = st.mismatches.filter((x) => !["keep", "edited"].includes(x.chosenAction));

  activeFixes.forEach((mm) => {
    const bank = st.loadedBanks[mm.pyqId];
    if (!bank) return;

    if (mm.chosenAction === "delete") {
      if (!deleteIdsByChap[mm.pyqId]) deleteIdsByChap[mm.pyqId] = new Set();
      deleteIdsByChap[mm.pyqId].add(mm.qId);
      dirtyIds.add(mm.pyqId);
      return;
    }

    const qObj = bank.find((q) => q.id === mm.qId);
    if (!qObj) return;
    const newAns = mm.chosenAction === "ai" ? mm.aiCorrect : mm.chosenAction;
    if (["A", "B", "C", "D"].includes(newAns)) {
      if(qObj.correct!==newAns)delete qObj.explanation;
      qObj.correct = newAns;
      if (mm.customExp && mm.customExpForOpt === newAns) {
        qObj.explanation = mm.customExp;
      } else if (mm.chosenAction === "ai" && mm.aiExp) {
        qObj.explanation = mm.aiExp;
      }
      dirtyIds.add(mm.pyqId);
    }
  });

  Object.entries(st.expFilledByChapter || {}).forEach(([pid, cnt]) => {
    if (cnt > 0 && st.loadedBanks[pid]) dirtyIds.add(pid);
  });

  if(Object.keys(deleteIdsByChap).length && st.proPack && cbtManualRun(st,st.proPack).done.size<st.proPack.totalQs){
    showToast("Delete se question numbers badlenge. Pehle parts complete karo ya delete unselect karo.","warn");
    return;
  }
  const idsToSave = Array.from(dirtyIds);
  if (!idsToSave.length) {
    showToast("Save karne ke liye koi change select nahi hai.", "warn");
    return;
  }

  const btn = document.getElementById("btn-audit-save");
  const statusEl = document.getElementById("audit-save-status");
  if (btn) btn.disabled = true;
  if (statusEl) statusEl.classList.remove("hidden");

  let savedChapters = 0;
  st.saving=true;
  try {
    for (let i = 0; i < idsToSave.length; i++) {
      const pid = idsToSave[i];
      const meta = pyqIndexCache.metas.find((m) => m.id === pid);
      let bank = st.loadedBanks[pid];
      if (!meta || !bank) throw Object.assign(Error("Test no longer available"),{code:"gs-stale"});

      if (deleteIdsByChap[pid] && deleteIdsByChap[pid].size > 0) {
        bank = bank.filter((q) => !deleteIdsByChap[pid].has(q.id));
        st.loadedBanks[pid] = bank;
      }

      if (statusEl) {
        statusEl.innerHTML = `<div class="chip" style="width:100%;text-align:center;">☁️ Saving Chapter ${i + 1}/${idsToSave.length}: <b>${esc(meta.title)}</b>...</div>`;
      }

      const updatedMeta = { ...meta, totalQ: bank.length, updatedAt: Date.now() };
      await savePyqToCloud(updatedMeta,bank,{expectedRevision:st.proRevisions?.[pid]});
      if(st.proVersions)st.proVersions[pid]=updatedMeta.updatedAt;
      if(st.proRevisions)st.proRevisions[pid]=updatedMeta.revision;
      const original=st.chapters.find(m=>m.id===pid);
      if(original)Object.assign(original,updatedMeta);
      savedChapters++;
    }

    const savedSet = new Set(idsToSave);
    st.mismatches = st.mismatches.filter((x) => x.chosenAction === "keep" || !savedSet.has(x.pyqId));
    idsToSave.forEach((pid) => {
      delete st.expFilledByChapter[pid];
      delete st.dirtyEditedChapters[pid];
    });

    haptic(28);
    showToast(`🔥 Changes (${savedChapters} Chapters) Cloud Par Save Ho Gaye!`, "success");
    renderPyqBulkAuditScreen();
  } catch (err) {
    console.error(err);
    if (statusEl) {
      const why=err.code==="gs-stale"?"Set badal gaya. Dobara sync karo.":/900/.test(err.message||"")?"Set 900 KiB se bada hai. Images ka size check karo.":"Connection check karke dobara dabao.";
      statusEl.innerHTML = `<div class="bulk-error-box">Save ${savedChapters}/${idsToSave.length} par ruk gaya. ${why}</div>`;
    }
    if (btn) btn.disabled = false;
    showToast(err.code==="gs-stale"?"Set badal gaya. Dobara sync karo.":"Cloud save me error aaya!", "warn");
  }finally{st.saving=false;}
}

/* =========================================================
   11. UNLIMITED-SIZE PRO APP AUDIT (ZERO 70-Q CUTOFF!)
   - .txt File Download (All 100/200/500+ Qs intact)
   - Safe Chunk Copy (Part 1, Part 2, ...) + Append/Merge Import
   - Reload-Safe localStorage Session Mapping
   - Handles both Mistake Reports + "ok" Short-Line Explanations + 2nd-Pass Re-Verify
========================================================= */
function parseProAuditJsonArray(rawText) {
  const cleaned = String(rawText || "").trim().replace(/^```(?:json)?/i,"").replace(/```$/,"").trim();
  if (!cleaned) return null;
  if (cleaned === "[]") return [];
  try{
    const arr=JSON.parse(cleaned);
    return Array.isArray(arr)&&arr.every(row=>row&&typeof row==="object"&&!Array.isArray(row))?arr:null;
  }catch(_){return null;}
}

async function prepareBulkAuditProPack(onlyPending=false) {
  const st = pyqAuditState;
  if (!st || st.running) return;
  const picked = st.chapters.filter((m) => st.selectedIds[m.id]);
  if (!picked.length) {
    showToast("Kam se kam 1 chapter select karo!", "warn");
    return;
  }

  if(st.preparing || st.saving)return;
  if(st.proPack && !onlyPending){document.querySelector(".gs-manual")?.scrollIntoView({block:"center"});return;}
  st.preparing=true;
  setLoading(true, "Prompt taiyaar ho raha hai...");
  try {
    const blocks = [];
    const loaded={};
    const prior=st.loadedBanks;
    let cursor=0;
    await Promise.all(Array.from({length:Math.min(4,picked.length)},async()=>{
      while(cursor<picked.length && pyqAuditState===st){
        const meta=picked[cursor++];
        const bank=prior[meta.id]||await fetchPyqQuestions(meta.id,false);
        if(!bank?.length || (Number(meta.totalQ)>0 && bank.length!==Number(meta.totalQ)))throw Error("Incomplete set");
        loaded[meta.id]=prior[meta.id]||bank.map(q=>({...q,options:{...q.options}}));
      }
    }));
    if(pyqAuditState!==st || st.running)return;
    Object.assign(st.loadedBanks,loaded);
    st.proPickedIds=picked.map(m=>m.id);
    picked.forEach(meta=>blocks.push({id:meta.id,questions:loaded[meta.id]}));
    const mode = st.auditMode || "audit_and_exp";
    const subset=onlyPending?new Set(st.pendingPass1Work.map(w=>st.proPickedIds.indexOf(w.pyqId)+"."+w.qIdx)):null;
    const next=cbtBuildUnlimitedProPrompts(st.lang||"Hindi",mode,blocks,8200,subset);
    if(!next.totalQs){showToast("Bache hue sawalon wale sets select karo.","warn");return;}
    st.proPack=next;
    st.selectionChanged=false;
    st.proMergedBatches=0;
    st.scannedDone=!!(st.pendingPass1Work.length || st.pendingPass2Suspects.length);
    st.scannedQsCount=0;
    st.totalTargetQs=st.proPack.totalQs;
    st.lastError="";
    st.proVersions??={};
    st.proRevisions??={};
    for(const m of picked){
      st.proVersions[m.id]??=Number(m.updatedAt)||0;
      st.proRevisions[m.id]??=cbtBankRevisions.get(m.id);
    }
    st.proCopiedParts = {};
    st.proBoxOpen = true;
    cbtSaveProAuditSession({
      scopeType: st.scopeType,
      scopeKey: st.scopeKey,
      uid:currentUser.id, lang:st.lang, proPickedIds: st.proPickedIds,
      auditMode: mode
    });

    haptic(16);
    showToast(`✅ ${st.proPack.totalQs} Qs ready (${st.proPack.parts.length} Safe Parts + .txt Download)!`, "success");
    renderPyqBulkAuditScreen();
  } catch (err) {
    console.error(err);
    showToast("Chapters load karne me dikkat aayi.", "warn");
  } finally {
    st.preparing=false;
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
      await navigator.clipboard.writeText("Attached TXT ke har c, q, ref ka ek JSON record do. Notes aur validation ke rules file mein hain. Sirf valid JSON array do.");
      copiedNote = " + short prompt copy ho gaya!";
    } catch (_) {}
  }
  haptic(16);
  showToast(
    ok
      ? `📁 ${fname} download ho gayi${copiedNote} Gemini App me file attach karke paste & send karo.`
      : "Download fail hua — neeche ke Safe Parts copy kar lo.",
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
    showToast(`📋 ${part.label} (${Math.round(part.charCount / 1000)}K chars) copy ho gaya!`, "success");
  } catch (_) {
    cbtDownloadTextFile(`GapShap_Part${part.partNum}_${part.qCount}Qs.txt`, part.promptText);
    showToast("Clipboard block hua — Part .txt file download kar di hai!", "warn");
  }
}

async function importBulkAuditProResult(mergeMode = true) {
  const st = pyqAuditState;
  if (!st || st.running || st.preparing || st.saving) return;
  const box = document.getElementById("audit-pro-paste-in");
  const raw = ((box && box.value) || "").trim();
  if (!raw) {
    showToast("Pehle Gemini App ka JSON reply yahan paste karo!", "warn");
    return;
  }

  const arr = parseProAuditJsonArray(raw);
  if (arr === null) {
    showToast("Valid JSON nahi mila — Gemini App ka [...] wala reply poora copy karke paste karo.", "warn");
    return;
  }

  // Detect if user pasted a 2nd-Pass Re-Verify / Pending Pass-2 reply (items have `idx` instead of `c`/`q`)
  const isIdxOnlyReply = arr.length > 0 && arr.every((it) => it && it.idx !== undefined && it.c === undefined && it.q === undefined);
  if (isIdxOnlyReply) {
    const occurrences=new Map();
    arr.forEach(row=>{const i=cbtProNumber(row.idx);occurrences.set(i,(occurrences.get(i)||0)+1);});
    let attachedSecond=null;
    const validSecond=(row,prior,i)=>{
      if(occurrences.get(i)!==1 || !prior || row.ref!==cbtPass2Ref(prior,i))return false;
      const q=st.loadedBanks[prior.pyqId]?.[prior.qIndex];
      if(!q||q.id!==prior.qId||q.correct!==prior.oldCorrect)return false;
      if(gsHasImages(q)){
        if(attachedSecond===null)attachedSecond=confirm("Kya Pass 2 ke saath bhi sahi PNG Gemini ko diya? Cancel se diagram review mein rahenge.");
        if(!attachedSecond)return false;
      }
      const v=String(row.verdict||"").toLowerCase().trim();
      if(["bad_options","bad_question","outdated"].includes(v))return !row.correct && !!String(row.issueNote||"").trim();
      const a=String(row.correct||"").trim().toUpperCase();
      if(!/^[ABCD]$/.test(a) || (a===prior.oldCorrect?"old_correct":"ai_correct")!==v)return false;
      return st.auditMode==="audit_only"||!!cbtAiNotes(row.explanation);
    };
    const hasPendingP2 = Array.isArray(st.pendingPass2Suspects) && st.pendingPass2Suspects.length > 0;
    const usePendingList = (st.proPass2Source === "pending" && hasPendingP2) || (st.mismatches.length === 0 && hasPendingP2);

    if (usePendingList) {
      const handledIndices = new Set();
      const existingByUid = new Map(st.mismatches.map((x) => [x.uid, x]));
      let cleared = 0;
      let confirmedNew = 0;

      arr.forEach((jItem) => {
        const i = parseInt(jItem.idx, 10);
        const sup = !isNaN(i) ? st.pendingPass2Suspects[i] : null;
        if (!sup || handledIndices.has(i) || !validSecond(jItem,sup,i)) return;
        handledIndices.add(i);

        const verdict = String(jItem.verdict || "").trim().toLowerCase();
        const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
        const jExp = st.auditMode==="audit_only"?"":cbtAiNotes(jItem.explanation);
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
            chosenAction: "keep"
          });
          confirmedNew++;
        }
      });

      if(!handledIndices.size){showToast("Pass 2 ka valid reply nahi mila. List safe hai.","warn");return;}
      st.pendingPass2Suspects = st.pendingPass2Suspects.filter((_, idx) => !handledIndices.has(idx));
      st.mismatches = Array.from(existingByUid.values());
      st.clearedFalseAlarms = (st.clearedFalseAlarms || 0) + cleared;
      st.lastError = "";
      st.proPass2Source = "";
      if (box) box.value = "";
      haptic(22);
      showToast(`⚖️ Pending Pass-2 Applied: ${confirmedNew} Review pending • ${cleared} False Alarms Clear!`, confirmedNew ? "warn" : "success");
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
        if (!oldMm || handledIndices.has(i) || !validSecond(jItem,oldMm,i)) return;
        handledIndices.add(i);

        const verdict = String(jItem.verdict || "").trim().toLowerCase();
        const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
        const jExp = st.auditMode==="audit_only"?"":cbtAiNotes(jItem.explanation);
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
          nextMismatches.push({ ...oldMm, issueType: "wrong_answer", issueNote: jNote, aiCorrect: jAns, aiExp: jExp || oldMm.aiExp, chosenAction: "keep" });
        }
      });
      if(!handledIndices.size){showToast("Pass 2 ka valid reply nahi mila. List safe hai.","warn");return;}
      // Preserve any item skipped by Gemini so it doesn't silently vanish
      st.mismatches.forEach((oldMm, idx) => {
        if (!handledIndices.has(idx)) nextMismatches.push(oldMm);
      });
      st.mismatches = nextMismatches;
      st.clearedFalseAlarms = (st.clearedFalseAlarms || 0) + cleared;
      st.proPass2Source = "";
      if (box) box.value = "";
      haptic(22);
      showToast(`⚖️ 2nd-Pass Applied: ${nextMismatches.length} Review pending • ${cleared} False Alarms Clear!`, "success");
      renderPyqBulkAuditScreen();
      return;
    }

    showToast("⚠️ Is JSON me sirf 'idx' hai ('c'/'q' nahi) aur koi pending Pass-2 list nahi mili — galat overwrite rok diya gaya.", "warn");
    return;
  }

  if(!st.proPack){
    const sess=st.selectionChanged?null:cbtLoadProAuditSession();
    if(sess && sess.uid===currentUser?.id && sess.scopeType===st.scopeType && sess.scopeKey===st.scopeKey &&
        sess.lang===st.lang && sess.auditMode===st.auditMode && Array.isArray(sess.proPickedIds) &&
        sess.proPickedIds.every(pid=>st.chapters.some(m=>m.id===pid))){
      const ids=new Set(sess.proPickedIds);
      st.selectedIds=Object.fromEntries(st.chapters.map(m=>[m.id,ids.has(m.id)]));
      await prepareBulkAuditProPack();
    }
    if(!st.proPack || st!==pyqAuditState){showToast("Wahi sets aur mode chuno, phir Prepare Prompt dabao.","warn");return;}
  }
  if(!arr.length){showToast("Reply khaali hai. Sabhi sawalon ke records chahiye.","warn");return;}
  const matched=cbtAcceptProRows(st,st.proPack,arr);
  const rawText=matched?"":raw;
  renderPyqBulkAuditScreen();
  const input=document.getElementById("audit-pro-paste-in");
  if(input)input.value=rawText;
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
      await navigator.clipboard.writeText("Attached TXT ke har c, q, ref ka ek JSON record do. Notes aur validation ke rules file mein hain. Sirf valid JSON array do.");
      copiedNote = " + short prompt copy ho gaya!";
    } catch (_) {}
  }
  haptic(16);
  showToast(
    ok ? `📁 ${fname} download ho gayi${copiedNote} Gemini App me attach karke paste & send karo.` : "Download fail hua.",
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
    showToast(`📋 ${part.label} copy ho gaya!`, "success");
  } catch (_) {
    cbtDownloadTextFile(`Studio_Part${part.partNum}_${part.qCount}Qs.txt`, part.promptText);
    showToast("Clipboard block hua — Part .txt file download ho gayi!", "warn");
  }
}

function importStudioProAuditResult(mergeMode = true) {
  if (!pyqStudio || !pyqStudio.questions.length) return;
  const box = document.getElementById("ps-studio-pro-audit-in");
  const raw = ((box && box.value) || "").trim();
  if (!raw) {
    showToast("Pehle Gemini App ka JSON reply yahan paste karo!", "warn");
    return;
  }

  const arr = parseProAuditJsonArray(raw);
  if (arr === null) {
    showToast("Valid JSON nahi mila — Gemini App ka [...] reply paste karo.", "warn");
    return;
  }

  const pk=getStudioProPack();
  const matched=cbtAcceptProRows(pyqStudio,pk,arr,true);
  if(matched)savePyqStudioDraft(true);
  renderPyqUploadStudio();
  document.getElementById("ps-studio-pro-audit")?.classList.remove("hidden");
  const input=document.getElementById("ps-studio-pro-audit-in");
  if(input&&!matched)input.value=raw;
}

/* =========================================================
   12. ADMIN-ONLY 1-CLICK LIVE GOOGLE SEARCH VERIFY (SINGLE Q)
========================================================= */
async function verifySingleStudioQWithGoogle(qIdx) {
  if (!currentUser || currentUser.role !== "admin" || !pyqStudio || !pyqStudio.questions[qIdx]) return;
  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    showToast("Pehle Photo / PDF → AI tab me ⚙️ API Key setup karo!", "warn");
    return;
  }

  const q = pyqStudio.questions[qIdx];
  setLoading(true, `🌐 Q#${qIdx + 1} Live Google Search par verify ho raha hai...`);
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
    if (!jItem) throw new Error("Google Verify response khaali mila.");

    const verdict = String(jItem.verdict || "").trim().toLowerCase();
    const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
    const jExp = st.auditMode==="audit_only"?"":cbtAiNotes(jItem.explanation);
    const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
    const sources = jRes.groundingSources || [];

    const jConf = jItem.confidence !== undefined ? parseInt(jItem.confidence, 10) : 95;
              if (verdict === "old_correct" || jConf < 90 || (verdict === "ai_correct" && jAns === q.correct)) {
      delete q._aiMismatch;
      q._aiVerified = true;
      if (jExp) q.explanation = jExp;
      haptic(18);
      showToast(`🌐 Google Verified (${jRes.usedModel || "AI"}): Q#${qIdx + 1} ka Saved Answer (${q.correct}) 100% SAHI hai!${sources.length ? ` (${sources.length} sources)` : ""}`, "success");
    } else if (["bad_question", "bad_options", "outdated"].includes(verdict)) {
      q._aiMismatch = { issueType: verdict, aiCorrect: ["A", "B", "C", "D"].includes(jAns) ? jAns : "", aiExp: jExp, issueNote: jNote || jExp, sources };
      q._aiVerified = false;
      haptic(20);
      showToast(`🌐 Google Check: Q#${qIdx + 1} me issue mila (${verdict})!`, "warn");
    } else if (["A", "B", "C", "D"].includes(jAns) && jAns !== q.correct) {
      q._aiMismatch = { issueType: "wrong_answer", aiCorrect: jAns, aiExp: jExp, issueNote: jNote, sources };
      q._aiVerified = false;
      haptic(20);
      showToast(`🌐 Google Check: Q#${qIdx + 1} ka sahi answer Option ${jAns} hai!`, "warn");
    }
    savePyqStudioDraft(true);
    renderPyqUploadStudio();
  } catch (err) {
    showToast(err.message || "Google Verify fail ho gaya.", "warn");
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
    showToast("Pehle PYQ Studio → Photo / PDF AI me ⚙️ API Key setup karo!", "warn");
    return;
  }

  setLoading(true, `🌐 Q${mm.qIndex + 1} Live Google Search par verify ho raha hai...`);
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
    if (!jItem) throw new Error("Google Verify response khaali mila.");

    const verdict = String(jItem.verdict || "").trim().toLowerCase();
    const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
    const jExp = st.auditMode==="audit_only"?"":cbtAiNotes(jItem.explanation);
    const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
    const sources = jRes.groundingSources || [];

    const jConf = jItem.confidence !== undefined ? parseInt(jItem.confidence, 10) : 95;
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
      showToast(`🌐 Google Verified (${jRes.usedModel || "AI"}): Q${mm.qIndex + 1} ka Purana Answer (${mm.oldCorrect}) SAHI tha — list se hata diya!`, "success");
    } else if (["bad_question", "bad_options", "outdated"].includes(verdict)) {
      st.mismatches[mmIdx] = { ...mm, issueType: verdict, issueNote: jNote || jExp, aiCorrect: ["A", "B", "C", "D"].includes(jAns) ? jAns : "", aiExp: jExp, sources, chosenAction: "keep" };
      haptic(18);
      showToast(`🌐 Google Confirmed (${verdict})${sources.length ? ` • ${sources.length} proof links` : ""}!`, "warn");
    } else if (["A", "B", "C", "D"].includes(jAns) && jAns !== mm.oldCorrect) {
      st.mismatches[mmIdx] = { ...mm, issueType: "wrong_answer", issueNote: jNote, aiCorrect: jAns, aiExp: jExp || mm.aiExp, sources, chosenAction: "ai" };
      haptic(18);
      showToast(`🌐 Google Confirmed: Option ${jAns} sahi hai${sources.length ? ` (${sources.length} proof links)` : ""}!`, "success");
    }
    renderPyqBulkAuditScreen();
  } catch (err) {
    showToast(err.message || "Google Verify fail ho gaya.", "warn");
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
    showToast("API Key nahi mili!", "warn");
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
            const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
            const jExp = st.auditMode==="audit_only"?"":cbtAiNotes(jItem.explanation);
            const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
            const jConf = jItem.confidence !== undefined ? parseInt(jItem.confidence, 10) : 95;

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
          st.lastError = "Pass 2 retry limit par ruk gaya: " + ((jErr && jErr.message) || "429");
        }
      }
    });

    haptic(22);
    if (st.pendingPass2Suspects.length > 0) {
      showToast(`⏸️ ${st.pendingPass2Suspects.length} Qs abhi bhi pending hain — 20s baad retry karo.`, "warn");
    } else if (st.mismatches.length > 0) {
      showToast(`⚖️ Pass 2 Complete (${st.usedModel || "AI"}): ${st.mismatches.length} Pakke Issues!`, "warn");
    } else {
      showToast(`✅ Pass 2 Complete (${st.usedModel || "AI"}): Sabhi Questions 100% Sahi Hain!`, "success");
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
    text: s.text,
    options: s.options,
    oldCorrect: s.oldCorrect,
    issueType: s.firstStatus || "verify_web",
    aiCorrect: s.firstAiAns || "",
    issueNote: s.firstAnalysis || ""
  }));
  const txt = cbtBuildProPass2ReverifyPrompt(st.lang || "Hindi", formatted,st.auditMode);
  try {
    await navigator.clipboard.writeText(txt);
    haptic(16);
    showToast(`📋 ${formatted.length} Pending Qs ka Pass-2 Prompt copy ho gaya! Gemini App ka reply neeche Pro Box me paste karo.`, "success");
  } catch (_) {
    cbtDownloadTextFile(`Pending_Pass2_${formatted.length}Qs.txt`, txt);
    showToast("📁 Pending Qs ki .txt file download ho gayi! Gemini App ka reply neeche paste karo.", "success");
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
    showToast("API Key nahi mili!", "warn");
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
        st.lastError = `${res.failedItems.length} Qs abhi bhi baki hain.`;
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
          const aiAns = String(item.correct || item.answer || item.ans || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
          const expText = String(item.explanation || item.trick || item.exp || "").trim();
          const whyWrongText = String(item.whyWrong || item.analysis || "").trim();
          const confNum = item.confidence !== undefined ? parseInt(item.confidence, 10) : 95;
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
      st.lastError = `${p1Res.failedItems.length} Qs abhi bhi limit se baki hain.`;
    }
    if (pass1Suspects.length > 0) {
      st.pendingPass2Suspects.push(...pass1Suspects);
      await retryPendingBulkPass2();
      return;
    }
    renderPyqBulkAuditScreen();
  } catch (err) {
    st.pendingPass1Work = workQueue;
    st.lastError = (err && err.message) || "Resume fail hua.";
    showToast(st.lastError, "warn");
    renderPyqBulkAuditScreen();
  } finally {
    setLoading(false);
  }
}

// Compat helpers for js/app.js, js/app-engine.js & js/pyq.js
function cbtAuditKey(type, key) {
  return "cbt_pyq_audit_" + String(type || "chapter") + "_" + String(key || "all");
}
function cbtSavePyqAuditSessionSnap() {}
function cbtClearPyqAuditSessionSnap() {}

// Nothing here writes to the cloud. Only the existing review/save buttons do.
const cbtManualRuns = new WeakMap();
function cbtManualRun(owner,pack) {
  let run=cbtManualRuns.get(owner);
  const signature=pack.mode+"|"+pack.lang+"|"+pack.entries.map(e=>e.key+":"+e.ref).join(",");
  if (!run || run.signature!==signature) {
    run={signature,done:new Set(),message:""};
    cbtManualRuns.set(owner,run);
  }
  return run;
}

function cbtProBlocks(st){
  return (st.proPickedIds||[]).map(id=>({id,questions:st.loadedBanks[id]||[]}));
}

function cbtProPanel(pk,studio=false) {
  if(!pk)return "";
  const owner=studio?pyqStudio:pyqAuditState;
  const run=cbtManualRun(owner,pk);
  const left=pk.totalQs-run.done.size;
  const visual=pk.entries.filter(e=>e.figures.length).length;
  const buttons=pk.parts.map((p,i)=>{
    const n=p.rows.filter(e=>run.done.has(e.key)).length;
    const click=studio?"copyStudioProChunk":"copyBulkProChunk";
    const fig=p.visual?`<button type="button" class="btn btn-sm btn-outline" onclick="cbtProImages(${studio},${i})">PNG · ${p.visual}</button>`:"";
    return `<div style="display:flex;gap:6px;margin:6px 0">
      <button type="button" id="ps-st-chunk-btn-${i}" class="btn btn-sm ${n===p.qCount?"btn-success":"btn-outline"}" style="flex:1;white-space:normal" onclick="${click}(${i})">${n===p.qCount?"✓":"Copy"} ${esc(p.label)} (${n}/${p.qCount})</button>${fig}</div>`;
  }).join("");
  return `<div class="gs-manual" style="margin:8px 0;font-size:13px">
    <div role="status" aria-live="polite"><strong>${run.done.size}/${pk.totalQs} replies matched · ${left} pending</strong>
    ${run.message?`<div style="margin:6px 0">${esc(run.message)}</div>`:""}</div>
    <div class="mastery-bar-track" style="height:6px;margin:8px 0"><div class="mastery-bar-fill" style="height:100%;background:#4f46e5;width:${100*run.done.size/Math.max(1,pk.totalQs)}%"></div></div>
    ${pk.mode==="audit_only"?"Answers only.":'Har naye sawal ke 2–3 exam points. Purane notes safe rahenge.'}
    ${visual?`<p><b>${visual} diagram Qs</b> · Part copy karke uska PNG bhi Gemini mein attach karo. Bina diagram ke sawal pending rakho.</p>`:""}
    <button type="button" class="btn btn-sm btn-primary btn-full" style="margin:8px 0" onclick="${studio?'downloadStudioProAuditTxt':'downloadBulkProAuditTxt'}()">Full prompt TXT · ${pk.totalQs} Qs</button>
    ${left && run.message?`<button type="button" class="btn btn-sm btn-warn btn-full" style="margin-bottom:8px" onclick="cbtRetryProTxt(${studio})">Pending TXT · ${left} Qs</button>`:""}
    <div class="muted">Bade sets ke liye ek baar mein ek part bhejo. Har JSON reply Merge karo.</div>
    <div style="max-height:205px;overflow:auto">${buttons}</div>
  </div>`;
}

function cbtRetryProTxt(studio){
  const owner=studio?pyqStudio:pyqAuditState;
  const pk=studio?getStudioProPack():owner.proPack;
  if(!pk)return;
  const run=cbtManualRun(owner,pk);
  const pending=new Set(pk.entries.filter(e=>!run.done.has(e.key)).map(e=>e.key));
  if(!pending.size)return;
  const blocks=studio?[{id:owner.id,questions:owner.questions}]:cbtProBlocks(owner);
  const retry=cbtBuildUnlimitedProPrompts(pk.lang,pk.mode,blocks,8200,pending);
  const pages=pk.parts.filter(p=>p.rows.some(e=>pending.has(e.key)&&e.figures.length)).map(p=>p.partNum);
  const msg=pages.length?"Attach the original PNGs for parts "+pages.join(", ")+".\n":"";
  if(!cbtDownloadTextFile("GapShap_Pending_"+retry.totalQs+"Qs.txt",msg+retry.fullText))showToast("TXT download fail hua.","warn");
}

async function cbtProImages(studio,index){
  const pk=studio?getStudioProPack():pyqAuditState?.proPack;
  const part=pk?.parts[index];
  if(!part?.visual)return;
  // Four questions maximum per sheet. Never include keys, user data, or student answers.
  const rows=part.rows.filter(e=>e.figures.length);
  const canvas=document.createElement("canvas");
  canvas.width=1280;canvas.height=rows.length*840;
  const ctx=canvas.getContext("2d");
  try{
    if(!ctx)throw Error("Canvas unavailable");
    ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
    for(let r=0;r<rows.length;r++){
      const e=rows[r],y=840*r;
      ctx.fillStyle="#151f3a";ctx.fillRect(0,y,1280,60);ctx.fillStyle="#fff";ctx.font="bold 30px sans-serif";
      ctx.fillText(`Part ${part.partNum}      c:${e.c}     q:${e.i}     ref:${e.ref}`,24,y+40);
      const hasQ=e.figures.some(([k])=>k==="Q"),hasOpt=e.figures.some(([k])=>k!=="Q");
      for(const [k,raw] of e.figures){
        const src=cbtSafeImgSrc(raw);
        if(!src || (!src.startsWith("data:image/") && new URL(src,location.href).origin!==location.origin))throw Error("Nonlocal image");
        const image=new Image();image.src=src;await image.decode();
        const width=k==="Q"?1280:320,height=hasQ&&hasOpt?385:770;
        const x=k==="Q"?0:"ABCD".indexOf(k)*320,top=y+62+(hasQ&&k!=="Q"?385:0);
        ctx.fillStyle="#23304c";ctx.font="bold 26px sans-serif";ctx.fillText(k,x+18,top+30);
        const scale=Math.min((width-24)/image.naturalWidth,(height-50)/image.naturalHeight,3);
        const w=image.naturalWidth*scale,h=image.naturalHeight*scale;
        ctx.drawImage(image,x+(width-w)/2,top+38+(height-42-h)/2,w,h);
      }
    }
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
    if(!blob)throw Error("Empty image");
    const a=document.createElement("a");
    a.href=URL.createObjectURL(blob);a.download=`GapShap_Part${part.partNum}_Figures.png`;
    document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  }catch(_){showToast("PNG nahi bana. Diagram manually check karo.","warn");}
}

function cbtProNumber(v){
  return (typeof v==="string"||typeof v==="number") && /^(0|[1-9]\d*)$/.test(String(v)) && Number.isSafeInteger(Number(v))?Number(v):-1;
}

function cbtAcceptProRows(owner,pk,arr,studio=false) {
  const run=cbtManualRun(owner,pk);
  const lookup=new Map(pk.entries.map(e=>[e.key,e]));
  const keyOf=x=>cbtProNumber(x?.c)+"."+cbtProNumber(x?.q);
  const counts=new Map();
  for(const row of arr){const k=keyOf(row);counts.set(k,(counts.get(k)||0)+1);}
  const mismatch=new Map((owner.mismatches||[]).map(e=>[e.uid,e]));
  let added=0,flags=0,rejected=0,repeat=0,matched=0;
  let attached=null;
  for(const row of arr){
    const key=keyOf(row),e=lookup.get(key);
    if(!e || String(row.ref??"")!==e.ref || counts.get(key)!==1){rejected++;continue;}
    if(run.done.has(key)){repeat++;continue;}
    const q=studio?owner.questions[e.i]:owner.loadedBanks[e.pid]?.[e.i];
    if(!q || cbtProRowRef(e.pid,q,pk.lang,pk.mode)!==e.ref){rejected++;continue;}
    const verdict=String(row.verdict||"").trim().toLowerCase();
    const reason=typeof row.issueNote==="string"?row.issueNote.trim():"";
    const fault=["bad_question","bad_options","outdated"].includes(verdict);
    const answer=typeof row.correct==="string"?row.correct.trim().toUpperCase():"";
    const wrong=answer!==q.correct;
    const need=pk.mode!=="audit_only"&&(wrong||!String(q.explanation||"").trim());
    const notes=typeof row.explanation==="string" && pk.mode!=="audit_only"?cbtAiNotes(row.explanation):"";
    if(fault ? (!reason || answer || pk.mode==="exp_only") :
      (verdict!=="ok" || !/^[ABCD]$/.test(answer) || (pk.mode==="exp_only"&&wrong) || (need&&!notes))){
      rejected++;continue;
    }
    if(e.figures.length){
      if(attached===null)attached=confirm("Kya is reply ke diagram Gemini ko bhi bheje the? Cancel se sirf diagram wale sawal pending rahenge.");
      if(!attached){rejected++;continue;}
    }
    const uidKey=e.pid+"_"+e.i;
    if(fault || wrong){
      const detail={issueType:fault?verdict:"wrong_answer",issueNote:reason||notes||"Answer mismatch. Verify before changing.",aiCorrect:answer,aiExp:fault?"":notes};
      if(studio){q._aiMismatch=detail;q._aiVerified=false;}
      else mismatch.set(uidKey,{...detail,uid:uidKey,pyqId:e.pid,chapterTitle:owner.chapters.find(m=>m.id===e.pid)?.title||"Set",qIndex:e.i,qId:q.id,text:q.text,options:q.options,oldCorrect:q.correct,chosenAction:"keep"});
      flags++;
    }else{
      if(studio && pk.mode!=="exp_only"){delete q._aiMismatch;q._aiVerified=true;}
      if(need && notes){
        q.explanation=notes;added++;
        if(!studio)owner.expFilledByChapter[e.pid]=(owner.expFilledByChapter[e.pid]||0)+1;
      }
    }
    run.done.add(key);matched++;
  }
  run.message=`${added} naye notes · ${flags} review · ${rejected} invalid ya adhure · ${repeat} pehle se loaded`;
  if(!studio){
    owner.mismatches=[...mismatch.values()];
    // A manual answer also resolves the same item left by an interrupted API pass.
    if(owner.pendingPass1Work?.length){
      const received=new Set(pk.entries.filter(e=>run.done.has(e.key)).map(e=>e.pid+"_"+e.i));
      owner.pendingPass1Work=owner.pendingPass1Work.filter(w=>!received.has(w.pyqId+"_"+w.qIdx));
    }
    owner.scannedQsCount=run.done.size;
    owner.totalTargetQs=pk.totalQs;
    owner.scannedChaptersCount=new Set(pk.entries.filter(e=>run.done.has(e.key)).map(e=>e.pid)).size;
    owner.scannedDone=run.done.size>0;
    owner.usedModel="Gemini App (Pro)";
    owner.lastError="";
    owner.proBoxOpen=true;
    if(matched)owner.proMergedBatches++;
  }
  showToast(run.message,rejected||flags||!matched?"warn":"success");
  return matched;
}

