/* =========================================================
   CORE P0/P1 STABILITY & PERFORMANCE PATCH (js/core-patch.js)
   Loaded right after js/pyq.js — zero manual edits in js/app.js
========================================================= */

/* =========================================================
   1. SAFE HTML ESCAPING + FIXED LATEX-TO-UNICODE CLEANER
========================================================= */
function escRaw(str = "") {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

if (typeof window.escJs !== "function") {
  window.escJs = function (str = "") {
    return String(str == null ? "" : str)
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
      .replace(/"/g, "&quot;");
  };
}

function cbtConvertLatexChunkSafe(expr, stripBraces = true) {
  let s = String(expr || "");
  for (let i = 0; i < 3; i++) {
    s = s.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname|rm|bf|vec|bar|hat|underline)\s*\{([^{}]*)\}/g, "$1");
  }
  s = s.replace(/\\(?:left|right)(?![a-zA-Z])/g, "");
  s = s.replace(/\\(?:quad|qquad|,|;|:|!| )/g, " ");
  s = s.replace(/\\%/g, "%");
  s = s.replace(/\^\s*\{?\s*\\circ\s*\}?/g, "°");

  s = s.replace(/\^\s*\{([^{}]+)\}/g, (_, g1) => cbtToSup(g1));
  s = s.replace(/\^([0-9n])/g, (_, g1) => cbtToSup(g1));
  s = s.replace(/_\s*\{([^{}]+)\}/g, (_, g1) => cbtToSub(g1));

  if (stripBraces) {
    s = s.replace(/(^|[^a-zA-Z0-9])([a-zA-Z])_([0-9a-zA-Z])(?![a-zA-Z0-9])/g, (_, p1, p2, p3) => p1 + p2 + cbtToSub(p3));
    s = s.replace(/([A-Z][a-z]?)_([0-9]+)/g, (_, p1, p2) => p1 + cbtToSub(p2));
  }

  for (let i = 0; i < 3; i++) {
    s = s.replace(/\\sqrt\s*\{([^{}]*)\}/g, (_, inner) => {
      const t = inner.trim();
      return t.length <= 3 && !/\s/.test(t) ? `√${t}` : `√(${t})`;
    });
  }

  for (let i = 0; i < 3; i++) {
    s = s.replace(/\\(?:d|t)?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (_, aRaw, bRaw) => {
      const a = aRaw.trim();
      const b = bRaw.trim();
      const aOk = a.length <= 4 && !/[\s+\-]/.test(a);
      const bOk = b.length <= 4 && !/[\s+\-]/.test(b);
      return `${aOk ? a : `(${a})`}/${bOk ? b : `(${b})`}`;
    });
  }

  s = s.replace(/\\(sin|cos|tan|cot|sec|csc|log|ln|lim)(?![a-zA-Z])/g, "$1 ");

  const syms = [
    ["times", "×"], ["cdot", "·"], ["div", "÷"], ["pm", "±"], ["mp", "∓"],
    ["neq", "≠"], ["ne", "≠"], ["leq", "≤"], ["le", "≤"], ["geq", "≥"], ["ge", "≥"],
    ["approx", "≈"], ["equiv", "≡"], ["propto", "∝"], ["infty", "∞"],
    ["circ", "°"], ["degree", "°"], ["rightarrow", "→"], ["to", "→"], ["leftarrow", "←"],
    ["leftrightarrow", "⇌"], ["rightleftharpoons", "⇌"], ["Rightarrow", "⇒"],
    ["theta", "θ"], ["Theta", "Θ"], ["alpha", "α"], ["beta", "β"], ["gamma", "γ"],
    ["delta", "δ"], ["Delta", "Δ"], ["pi", "π"], ["omega", "ω"], ["Omega", "Ω"],
    ["mu", "μ"], ["lambda", "λ"], ["sigma", "σ"], ["Sigma", "Σ"], ["rho", "ρ"],
    ["phi", "φ"], ["eta", "η"], ["tau", "τ"], ["epsilon", "ε"], ["varepsilon", "ε"],
    ["angle", "∠"], ["perp", "⊥"], ["parallel", "∥"], ["triangle", "△"],
    ["therefore", "∴"], ["because", "∵"], ["sum", "∑"], ["int", "∫"],
    ["cup", "∪"], ["cap", "∩"], ["subseteq", "⊆"], ["subset", "⊂"],
    ["notin", "∉"], ["in", "∈"], ["forall", "∀"], ["exists", "∃"]
  ];
  for (let i = 0; i < syms.length; i++) {
    s = s.replace(new RegExp(`\\\\${syms[i][0]}(?![a-zA-Z])`, "g"), syms[i][1]);
  }

  if (stripBraces) {
    s = s.replace(/\\\{/g, "\u0000LB\u0000").replace(/\\\}/g, "\u0000RB\u0000");
    s = s.replace(/[{}]/g, "");
    s = s.replace(/\u0000LB\u0000/g, "{").replace(/\u0000RB\u0000/g, "}");
  }

  s = s.replace(/[ \t]+/g, " ").trim();
  s = s.replace(/[ \t]+([°²³¹⁰⁴⁵⁶⁷⁸⁹⁺⁻])/g, "$1");
  return s;
}

window.cbtConvertLatexChunk = cbtConvertLatexChunkSafe;

window.cbtCleanMathText = function (str) {
  const s0 = String(str == null ? "" : str);
  if (!s0.includes("$") && !s0.includes("\\")) return s0;
  if (/^https?:\/\//i.test(s0.trim())) return s0;

  let s = s0.replace(/\$\$([^$]+)\$\$/g, (_, g1) => cbtConvertLatexChunkSafe(g1, true));
  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_, g1) => cbtConvertLatexChunkSafe(g1, true));
  s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_, g1) => cbtConvertLatexChunkSafe(g1, true));

  s = s.replace(/(^|[^\\])\$([^$\n]{1,220})\$/g, (full, prefix, inner) => {
    if (!inner || inner.endsWith("\\")) return full;
    const trimmed = inner.trim();
    if (!trimmed) return full;

    // Currency guards: "$100 billion to $200", "$50 or $75", "($10 + $20)"
    if (/^\d[\d,.]*\s+[a-zA-Z\u0900-\u097F]/.test(trimmed)) return full;
    if (inner !== trimmed && /^\d/.test(trimmed)) return full;
    if (/[+\-*/]$/.test(trimmed)) return full;

    const hasMathOp = /[\\^_=<>+*/]/.test(trimmed) || /\S\s*-\s*\S/.test(trimmed);
    const isShortSym = /^[a-zA-Z][a-zA-Z0-9\s.,°()-]{0,16}$/.test(trimmed);
    const isSignedNum = /^[+-]?\d+(?:\.\d+)?$/.test(trimmed);
    if (hasMathOp || isShortSym || isSignedNum) {
      return prefix + cbtConvertLatexChunkSafe(trimmed, true);
    }
    return full;
  });

  if (/\\(?:text|mathrm|times|div|theta|circ|frac|dfrac|tfrac|sqrt|alpha|beta|gamma|pi|Omega|Delta|mu|pm|leq|geq|neq|approx|rightarrow|cos|sin|tan|cup|cap)/.test(s)) {
    s = cbtConvertLatexChunkSafe(s, false);
  }
  return s;
};

window.escRaw = escRaw;
window.escMath = function (str = "") {
  return escRaw(window.cbtCleanMathText(str));
};
window.esc = function (str = "") {
  return escRaw(window.cbtCleanMathText(str));
};
window.esc.__cbtMathWrapped = true;

/* =========================================================
   2. PROTECT RAW VALUES IN ALL EDIT FORMS & MODALS
========================================================= */
(function patchRawEditForms() {
  if (typeof window.renderBuilderView === "function" && !window.renderBuilderView.__cbtRawPatched) {
    const origBuilder = window.renderBuilderView;
    window.renderBuilderView = function (...args) {
      const res = origBuilder.apply(this, args);
      if (editingQuestionId && builderSubjectId && currentUser) {
        const mySet = getSet(builderSubjectId, currentUser.id);
        const editQ = mySet && mySet.questions && mySet.questions.find((q) => q.id === editingQuestionId);
        if (editQ) {
          const map = {
            "q-text": editQ.text || "",
            "opt-A": (editQ.options && editQ.options.A) || "",
            "opt-B": (editQ.options && editQ.options.B) || "",
            "opt-C": (editQ.options && editQ.options.C) || "",
            "opt-D": (editQ.options && editQ.options.D) || "",
            "q-topic": editQ.topic || "",
            "q-exp": editQ.explanation || ""
          };
          Object.entries(map).forEach(([id, val]) => {
            const el = document.getElementById(id);
            if (el) {
              el.value = val;
              el.dispatchEvent(new Event("input"));
            }
          });
        }
      }
      return res;
    };
    window.renderBuilderView.__cbtRawPatched = true;
  }

  if (typeof window.openStudioEditQModal === "function" && !window.openStudioEditQModal.__cbtRawPatched) {
    const origStEdit = window.openStudioEditQModal;
    window.openStudioEditQModal = function (qIdx, ...rest) {
      const res = origStEdit.apply(this, [qIdx, ...rest]);
      const q = typeof pyqStudio !== "undefined" && pyqStudio && pyqStudio.questions[qIdx];
      if (q) {
        const o = q.options || {};
        [
          ["st-ed-text", q.text || ""],
          ["st-ed-a", o.A || ""],
          ["st-ed-b", o.B || ""],
          ["st-ed-c", o.C || ""],
          ["st-ed-d", o.D || ""],
          ["st-ed-exp", q.explanation || ""]
        ].forEach(([id, val]) => {
          const el = document.getElementById(id);
          if (el) el.value = val;
        });
      }
      return res;
    };
    window.openStudioEditQModal.__cbtRawPatched = true;
  }

  if (typeof window.openAuditEditQuestionModal === "function" && !window.openAuditEditQuestionModal.__cbtRawPatched) {
    const origAuEdit = window.openAuditEditQuestionModal;
    window.openAuditEditQuestionModal = function (uidVal, ...rest) {
      const res = origAuEdit.apply(this, [uidVal, ...rest]);
      const st = typeof pyqAuditState !== "undefined" && pyqAuditState;
      const mm = st && st.mismatches && st.mismatches.find((x) => x.uid === uidVal);
      const bank = mm && st.loadedBanks && st.loadedBanks[mm.pyqId];
      const qObj = bank && bank.find((q) => q.id === mm.qId);
      if (qObj) {
        const o = qObj.options || {};
        [
          ["au-ed-text", qObj.text || ""],
          ["au-ed-a", o.A || ""],
          ["au-ed-b", o.B || ""],
          ["au-ed-c", o.C || ""],
          ["au-ed-d", o.D || ""],
          ["au-ed-exp", qObj.explanation || ""]
        ].forEach(([id, val]) => {
          const el = document.getElementById(id);
          if (el) el.value = val;
        });
      }
      return res;
    };
    window.openAuditEditQuestionModal.__cbtRawPatched = true;
  }

  if (typeof window.openFixAnswerKeyModal === "function" && !window.openFixAnswerKeyModal.__cbtRawPatched) {
    const origFix = window.openFixAnswerKeyModal;
    window.openFixAnswerKeyModal = function (subId, authorId, qId, ...rest) {
      const res = origFix.apply(this, [subId, authorId, qId, ...rest]);
      const setObj = db.sets[`${subId}_${authorId}`];
      const q = setObj && setObj.questions && setObj.questions.find((x) => x.id === qId);
      const expEl = document.getElementById("fix-ans-exp");
      if (q && expEl) expEl.value = q.explanation || "";
      return res;
    };
    window.openFixAnswerKeyModal.__cbtRawPatched = true;
  }
})();

/* =========================================================
   3. ZERO-FLICKER FAST OPTION / CLEAR / STAR DOM UPDATES
========================================================= */
function cbtTextChanged(el,text) {
  if (el.textContent !== text) el.textContent = text;
}
function cbtPressed(el,on) {
  if (el.getAttribute("aria-pressed") !== String(on)) el.setAttribute("aria-pressed",String(on));
}
function cbtPatchOptionAndStarButtons(selectedOpt, isMarked) {
  const optBtns = document.querySelectorAll("#main-view .option-btn");
  if (!optBtns.length) return false;

  optBtns.forEach((btn) => {
    const keyEl = btn.querySelector(".opt-key");
    const k = keyEl ? keyEl.textContent.trim() : "";
    btn.classList.toggle("selected", k === selectedOpt);
    cbtPressed(btn,k === selectedOpt);
  });

  const markBtn = document.querySelector("#main-view .mark-toggle");
  if (markBtn) {
    markBtn.classList.toggle("active", Boolean(isMarked));
    cbtPressed(markBtn,!!isMarked);
    cbtTextChanged(markBtn,isMarked ? "★ Starred" : "☆ Star");
  }
  return true;
}

function cbtPatchExamCountersBar(counts, metaPrefix, starLabelPrefix) {
  const pct = counts.total > 0 ? Math.round((counts.answered / counts.total) * 100) : 0;
  const fillEl = document.querySelector("#main-view .exam-progress-fill");
  if (fillEl && fillEl.style.width !== `${pct}%`) fillEl.style.width = `${pct}%`;

  const metaEl = document.querySelector("#main-view .exam-sub-meta");
  if (metaEl && metaPrefix) {
    cbtTextChanged(metaEl,`${metaPrefix} • ${counts.answered}/${counts.total} Solved`);
  }

  const doneBtn = document.querySelector("#main-view .qp-done");
  if (doneBtn) cbtTextChanged(doneBtn,`✓ Done: ${counts.answered}/${counts.total}`);

  const unattBtn = document.querySelector("#main-view .qp-unatt");
  if (unattBtn) cbtTextChanged(unattBtn,`⏭ Skip: ${counts.unattempted}`);

  const starBtn = document.querySelector("#main-view .qp-star");
  if (starBtn) cbtTextChanged(starBtn,`${starLabelPrefix}: ${counts.marked}`);
}

// 3A. Live Group / Admin Exam Fast Tap
function cbtPatchLiveExamDom(qId) {
  const sub = db.subjects.find((s) => s.id === examSubjectId);
  const attempt = getAttempt(examSubjectId, currentUser.id);
  if (!sub || !attempt) return false;

  const ok = cbtPatchOptionAndStarButtons(attempt.answers[qId] || null, Boolean(attempt.marked[qId]));
  if (!ok) return false;

  const c = getExamCounts(sub.id, currentUser.id);
  cbtPatchExamCountersBar(c, `+${sub.marksPerQ} / -${sub.negMark}`, "★ Star List");

  const activePillCnt = document.querySelector("#main-view .friend-pill.active .cnt");
  if (activePillCnt && examAuthorId) {
    const sets = getEligibleSetsForUser(examSubjectId, currentUser.id);
    const curSetObj = sets.find((x) => x.user.id === examAuthorId);
    if (curSetObj) {
      const done = curSetObj.set.questions.filter((q) => attempt.answers[q.id]).length;
      cbtTextChanged(activePillCnt,`${done}/${curSetObj.set.questions.length}`);
    }
  }
  if (typeof cbtSaveExamShieldNow === "function") cbtSaveExamShieldNow(false);
  return true;
}

window.selectAnswer = function (qId, opt) {
  if (typeof isLiveExamTimeUp === "function" && isLiveExamTimeUp()) return;
  const attempt = getAttempt(examSubjectId, currentUser.id);
  if (!attempt) return;
  haptic(12);
  if (attempt.answers[qId] === opt) {
    delete attempt.answers[qId];
    showToast("Answer cleared");
  } else {
    attempt.answers[qId] = opt;
  }
  attempt.visited[qId] = true;
  scheduleAttemptCloudSave(examSubjectId);
  if (!cbtPatchLiveExamDom(qId)) renderExamScreen();
};

window.clearAnswer = function (qId) {
  if (typeof isLiveExamTimeUp === "function" && isLiveExamTimeUp()) return;
  const attempt = getAttempt(examSubjectId, currentUser.id);
  if (attempt && attempt.answers[qId]) {
    haptic(12);
    delete attempt.answers[qId];
    scheduleAttemptCloudSave(examSubjectId);
    showToast("Answer cleared");
    if (!cbtPatchLiveExamDom(qId)) renderExamScreen();
  }
};

window.toggleMarkReview = function (qId) {
  if (typeof isLiveExamTimeUp === "function" && isLiveExamTimeUp()) return;
  const attempt = getAttempt(examSubjectId, currentUser.id);
  if (!attempt) return;
  haptic(14);
  if (attempt.marked[qId]) {
    delete attempt.marked[qId];
    showToast("☆ Star removed");
  } else {
    attempt.marked[qId] = true;
    showToast("★ Added to Starred list");
  }
  scheduleAttemptCloudSave(examSubjectId);
  if (!cbtPatchLiveExamDom(qId)) renderExamScreen();
};

// 3B. PYQ Exam Fast Tap
function cbtPatchPyqExamDom(qId) {
  if (typeof pyqActiveMeta === "undefined" || !pyqActiveMeta || typeof pyqRun === "undefined" || !pyqRun) return false;
  const ok = cbtPatchOptionAndStarButtons(pyqRun.answers[qId] || null, Boolean(pyqRun.marked[qId]));
  if (!ok) {
    if(cbtOffline())cbtSaveExamShieldNow(false);
    return false;
  }

  const c = getPyqCounts();
  cbtPatchExamCountersBar(c, `+${pyqActiveMeta.marksPerQ} / -${pyqActiveMeta.negMark}`, "★ Star");

  const activePillCnt = document.querySelector("#main-view .friend-pill.active .cnt");
  const curSec = pyqRun.sections && pyqRun.sections[pyqRun.activeSecIdx];
  if (activePillCnt && curSec) {
    const done = curSec.questions.filter((q) => pyqRun.answers[q.id]).length;
    activePillCnt.textContent = `${done}/${curSec.questions.length}`;
  }
  if (typeof cbtSaveExamShieldNow === "function") cbtSaveExamShieldNow(false);
  return true;
}

if (typeof window.selectPyqAnswer === "function") {
  window.selectPyqAnswer = function (qId, opt) {
    if (typeof isPyqExamTimeUp === "function" && isPyqExamTimeUp()) return;
    haptic(12);
    if (pyqRun.answers[qId] === opt) delete pyqRun.answers[qId];
    else pyqRun.answers[qId] = opt;
    if (!cbtPatchPyqExamDom(qId)) renderPyqExamScreen();
  };
  window.clearPyqAnswer = function (qId) {
    if (typeof isPyqExamTimeUp === "function" && isPyqExamTimeUp()) return;
    if (pyqRun.answers[qId]) {
      haptic(10);
      delete pyqRun.answers[qId];
      if (!cbtPatchPyqExamDom(qId)) renderPyqExamScreen();
    }
  };
  window.togglePyqMark = function (qId) {
    if (typeof isPyqExamTimeUp === "function" && isPyqExamTimeUp()) return;
    haptic(12);
    if (pyqRun.marked[qId]) delete pyqRun.marked[qId];
    else pyqRun.marked[qId] = true;
    if (!cbtPatchPyqExamDom(qId)) renderPyqExamScreen();
  };
}

// 3C. Personal Self-Quiz Fast Tap (Anti-Cheat Protected)
function cbtPatchPqExamDom(qId) {
  if (typeof pqActiveQuiz === "undefined" || !pqActiveQuiz || typeof pqRun === "undefined" || !pqRun) return false;
  const ok = cbtPatchOptionAndStarButtons(pqRun.answers[qId] || null, Boolean(pqRun.marked[qId]));
  if (!ok) {
    if(cbtOffline())cbtSaveExamShieldNow(false);
    return false;
  }

  const c = getPqCounts();
  cbtPatchExamCountersBar(
    c,
    `${pqActiveQuiz.category} • +${pqActiveQuiz.marksPerQ} / -${pqActiveQuiz.negMark}`,
    "★ Star"
  );
  if (typeof cbtSaveExamShieldNow === "function") cbtSaveExamShieldNow(false);
  return true;
}

function cbtIsPqTimeUpSafe() {
  if(cbtNet.pending)return true;
  if (typeof pqActiveQuiz === "undefined" || !pqActiveQuiz || typeof pqRun === "undefined" || !pqRun || pqRun._submitting) return true;
  if (typeof getPqRemainingSec === "function" && getPqRemainingSec() <= 0) {
    if (typeof finalizePersonalExam === "function") finalizePersonalExam(true);
    return true;
  }
  return false;
}

if (typeof window.selectPqAnswer === "function") {
  window.selectPqAnswer = function (qId, opt) {
    if (cbtIsPqTimeUpSafe()) return;
    haptic(12);
    if (pqRun.answers[qId] === opt) delete pqRun.answers[qId];
    else pqRun.answers[qId] = opt;
    if (!cbtPatchPqExamDom(qId)) renderPersonalExamScreen();
  };
  window.selectPqAnswer.__cbtClockWrapped = true;

  window.clearPqAnswer = function (qId) {
    if (cbtIsPqTimeUpSafe()) return;
    if (pqRun.answers[qId]) {
      haptic(10);
      delete pqRun.answers[qId];
      if (!cbtPatchPqExamDom(qId)) renderPersonalExamScreen();
    }
  };
  window.clearPqAnswer.__cbtClockWrapped = true;

  window.togglePqMark = function (qId) {
    if (cbtIsPqTimeUpSafe()) return;
    haptic(12);
    if (pqRun.marked[qId]) delete pqRun.marked[qId];
    else pqRun.marked[qId] = true;
    if (!cbtPatchPqExamDom(qId)) renderPersonalExamScreen();
  };
  window.togglePqMark.__cbtClockWrapped = true;
}

/* =========================================================
   4. HARDENED finalizeSubjectExam
========================================================= */
window.finalizeSubjectExam = async function (subId, isAuto) {
  const owner = cbtSession();
  if (!cbtValid(owner)) return;
  stopAllTimers();
  if (attemptSaveTimer) clearTimeout(attemptSaveTimer);

  const sub = db.subjects.find((s) => s.id === subId);
  const attempt = getAttempt(subId, currentUser.id);
  if (sub && attempt && !attempt.submittedAt && typeof flushLiveQTime === "function") {
    flushLiveQTime(subId, attempt, true);
  }
  activeQuestionId = null;
  if (typeof activeQMonoStart !== "undefined") activeQMonoStart = 0;
  if (typeof activeQWallStart !== "undefined") activeQWallStart = 0;
  if (!sub || !attempt || attempt.submittedAt || attempt._submitting) return;
  if ((sub.status && !["live","completed"].includes(sub.status)) || sub.archived || isSubjectTimeLocked(sub) ||
      !Number.isFinite(attempt.startedAt) || attempt.startedAt > cbtNowMs() || attempt.startedAt < (sub.startTimeMs || 0)) {
    showToast("Exam status or clock mismatch. Reconnect and reload.", "warn");
    return;
  }
  if(cbtParkExam("live",attempt,isAuto))return;
  attempt._submitting = true;

  const sets = getEligibleSetsForUser(subId, currentUser.id);
  if (!sets.length || !cbtCheckPaper(sub,sets)) {
    attempt._submitting = false;
    showToast("Question identity conflict. Answers retained. Reload or contact admin.", "warn");
    return;
  }
  let totalQ = 0, attempted = 0, correct = 0, wrong = 0;
  const byAuthor = [];

  sets.forEach(({ user, set }) => {
    let aTotal = set.questions.length, aAtt = 0, aCor = 0, aWrg = 0;
    set.questions.forEach((q) => {
      const chosen = attempt.answers[q.id];
      if (chosen) {
        aAtt++;
        if (chosen === q.correct) aCor++;
        else aWrg++;
      }
    });
    const aMax = round2(aTotal * sub.marksPerQ);
    const aDeduct = typeof cbtCalcNegDeduction === "function" ? cbtCalcNegDeduction(aWrg, sub.negMark) : (Math.abs(sub.negMark - 0.33) < 0.005 ? aWrg / 3 : aWrg * sub.negMark);
    const aMarks = round2(aCor * sub.marksPerQ - aDeduct);
    byAuthor.push({
      authorId: user.id,
      authorName: user.name,
      total: aTotal,
      attempted: aAtt,
      correct: aCor,
      wrong: aWrg,
      skipped: aTotal - aAtt,
      marks: aMarks,
      maxMarks: aMax,
      percent: aMax > 0 ? round2((aMarks / aMax) * 100) : 0
    });
    totalQ += aTotal;
    attempted += aAtt;
    correct += aCor;
    wrong += aWrg;
  });

  const maxMarks = round2(totalQ * sub.marksPerQ);
  const totalDeduct = typeof cbtCalcNegDeduction === "function" ? cbtCalcNegDeduction(wrong, sub.negMark) : (Math.abs(sub.negMark - 0.33) < 0.005 ? wrong / 3 : wrong * sub.negMark);
  const marks = round2(correct * sub.marksPerQ - totalDeduct);
  const percent = maxMarks > 0 ? round2((marks / maxMarks) * 100) : 0;

  attempt.submittedAt = typeof cbtNowMs === "function" ? cbtNowMs() : Date.now();
  attempt.result = {
    totalQ,
    attempted,
    correct,
    wrong,
    skipped: totalQ - attempted,
    marks,
    maxMarks,
    percent,
    byAuthor
  };

  let persisted = false;
  setLoading(true, isAuto ? "Time up! Auto-submitting exam..." : "Submitting exam to cloud...");
  try {
    const key = `${subId}_${currentUser.id}`;
    attempt.subjectId = subId;
    attempt.userId = owner.uid;
    await cbtWriteAttempt(key,attempt,true);
    persisted = true;
    if(cbtValid(owner))cbtDeliveryAck("live");
    if (!cbtValid(owner)) return;

    db.attemptStatuses[key] = { subjectId: subId, userId: currentUser.id, submitted: true };
    try {
      if (typeof statsLoadedForUid !== "undefined") statsLoadedForUid = null;
    } catch (_) {}
    if (typeof recordDailyPracticeProgress === "function") recordDailyPracticeProgress(attempted);
    if (typeof cbtClearExamShield === "function") cbtClearExamShield("live");
    if (typeof cbtClearClockHighWater === "function") cbtClearClockHighWater(`live_${subId}`);

    setExamChrome(false);
    haptic(25);
    showToast(isAuto ? "Time up! Exam auto-submitted." : "Exam submitted successfully!", "success");
    await jumpToMyResult(subId);
  } catch (err) {
    if (!cbtValid(owner)) return;
    console.error(err);
    if (persisted) {
      showToast("Submission saved. Open History to retry loading the result.", "warn");
      return;
    }
    attempt.submittedAt = null;
    attempt.result = null;
    attempt._submitting = false;
    if(cbtNet.pending || (cbtOffline() && cbtParkExam("live",attempt,isAuto)))return;
    showToast(attempt._remoteConflict || "Submission failed! Check your internet and try again.", "warn");
    if (typeof examSubjectId !== "undefined" && examSubjectId === subId && sub && typeof getRemainingSeconds === "function" && getRemainingSeconds(sub, attempt) > 0) {
      if (typeof startExamTimerLoop === "function") startExamTimerLoop(sub);
      if (typeof renderExamScreen === "function") renderExamScreen();
    }
  } finally {
    if (cbtValid(owner)) setLoading(false);
  }
};
window.finalizeSubjectExam.__cbtShieldWrapped = true;

// Use the reversible draft archive in app.js.

/* =========================================================
   5. PAID API MODE TOGGLE + 1-CLICK LIVE MODEL DIAGNOSTIC
========================================================= */
function cbtHandlePaidModeToggle(chkEl) {
  const on = Boolean(chkEl && chkEl.checked);
  if (typeof cbtSetPaidAiMode === "function") cbtSetPaidAiMode(on);
  haptic(12);
  showToast(
    on
      ? "💎 Paid API Mode ON: Gemini 4 Neon/Carbon + Paid Search active!"
      : "⚡ Free API Mode ON: Only Free-Tier models (Hydrogen / 3.8 Flash / 3.5 Lite) will be used.",
    "success"
  );
}

async function cbtRunLiveModelDiagnostic(outBoxId) {
  const outEl = document.getElementById(outBoxId);
  if (!outEl) return;
  const rawKey = typeof getSharedAiKeyRaw === "function" ? await getSharedAiKeyRaw() : "";
  const apiKeys = typeof parseAiKeysList === "function" ? parseAiKeysList(rawKey) : [];
  if (!apiKeys.length) {
    outEl.innerHTML = `<div class="bulk-error-box" style="margin-top:6px;">Please paste and save your Gemini API Key first.</div>`;
    return;
  }

  outEl.innerHTML = `<div class="chip" style="width:100%;text-align:center;margin-top:6px;">🧪 Checking live models across ${apiKeys.length} key(s)...</div>`;
  try {
    const info = await getLiveGeminiModels(apiKeys, { force: true });
    const paidOn = typeof cbtIsPaidAiMode === "function" && cbtIsPaidAiMode();
    const searchLabel = paidOn
      ? "Paid Search ON (5,000/mo free on Paid Tier)"
      : info.searchFree && info.searchFree.length
      ? `Legacy Free Search OK (${info.searchFree.join(", ")})`
      : "AI Knowledge Judge (Live Search N/A on Free Tier)";

    // Live 1-token ping on #1 Tier-1 model (gemini-4-hydrogen) to verify real API response
    const topModel = (info.tier1 && info.tier1[0]) || "gemini-4-hydrogen";
    let pingHtml = `<div><b>🔬 ${escRaw(topModel)} Ping:</b> Checking...</div>`;
    const renderDiag = () => {
      outEl.innerHTML = `
        <div class="vault-ans-box" style="margin-top:7px;font-size:11.5px;line-height:1.5;">
          <div><b>✅ Mode:</b> ${paidOn ? "💎 Paid Tier" : "⚡ Free Tier"} (${apiKeys.length} ${apiKeys.length > 1 ? "Keys" : "Key"})</div>
          <div><b>🧠 Tier-1:</b> ${escRaw((info.tier1 || []).join(" → "))}</div>
          <div><b>⚖️ Judge:</b> ${escRaw((info.judge || []).join(" → "))}</div>
          <div><b>⚡ Lite:</b> ${escRaw((info.tier2 || []).join(" → "))}</div>
          <div><b>🌐 Search:</b> ${escRaw(searchLabel)}</div>
          ${pingHtml}
        </div>`;
    };
    renderDiag();

    let pingOk = false;
    let pingMsg = "";
    for (let kIdx = 0; kIdx < apiKeys.length; kIdx++) {
      const t0 = Date.now();
      try {
        const pRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${topModel}:generateContent?key=${encodeURIComponent(apiKeys[kIdx])}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: "Reply OK" }] }],
              generationConfig: { maxOutputTokens: 32, thinkingConfig: { thinkingLevel: "LOW", includeThoughts: false } }
            })
          }
        );
        const ms = ((Date.now() - t0) / 1000).toFixed(1);
        if (pRes.ok) {
          pingOk = true;
          pingMsg = `✅ Working (${ms}s on Key ${kIdx + 1})`;
          break;
        }
        const ed = await pRes.json().catch(() => ({}));
        pingMsg = `⚠️ Key ${kIdx + 1}: HTTP ${pRes.status} ${String((ed.error && ed.error.message) || "").slice(0, 75)}`;
      } catch (pe) {
        pingMsg = `⚠️ Key ${kIdx + 1}: ${(pe && pe.message) || "NetErr"}`;
      }
    }
    pingHtml = `<div><b>🔬 ${escRaw(topModel)} Live:</b> <span style="color:${pingOk ? "var(--success)" : "var(--danger)"};font-weight:700;">${escRaw(pingMsg)}</span></div>`;
    renderDiag();
  } catch (err) {
    outEl.innerHTML = `<div class="bulk-error-box" style="margin-top:6px;">Check failed: ${escRaw((err && err.message) || "Network error")}</div>`;
  }
}

function cbtInjectPaidToggleInto(boxId) {
  const box = document.getElementById(boxId);
  if (!box || box.querySelector(".cbt-ai-diag-wrap")) return;

  const isPaid = typeof cbtIsPaidAiMode === "function" && cbtIsPaidAiMode();
  const diagId = `${boxId}_diag_out`;
  const wrap = document.createElement("div");
  wrap.className = "cbt-ai-diag-wrap";
  wrap.style.cssText = "margin-top:9px;padding-top:8px;border-top:1px dashed var(--border);";
  wrap.innerHTML = `
    <div class="muted" style="font-size:11px;margin-bottom:6px;">
      💡 <b>Multi-Key Tip:</b> Use keys from separate Google accounts/projects (2 keys from the same project share one quota).
    </div>
    <label style="display:flex;align-items:center;gap:7px;font-size:11.5px;font-weight:700;cursor:pointer;margin-bottom:7px;">
      <input type="checkbox" ${isPaid ? "checked" : ""} onchange="cbtHandlePaidModeToggle(this)" style="width:auto;" />
      <span>💎 Paid Billing API Key ON (Gemini 4 Neon/Carbon + Paid Search)</span>
    </label>
    <button type="button" class="btn btn-sm btn-outline btn-full" onclick="cbtRunLiveModelDiagnostic('${diagId}')">
      🧪 Test Live Models & Search
    </button>
    <div id="${diagId}"></div>
  `;
  box.appendChild(wrap);
}

if (typeof window.openAiPhotoQuizModal === "function" && !window.openAiPhotoQuizModal.__cbtDiagWrapped) {
  const origOpenAiModal = window.openAiPhotoQuizModal;
  window.openAiPhotoQuizModal = async function (...args) {
    const res = await origOpenAiModal.apply(this, args);
    cbtInjectPaidToggleInto("ai-key-box");
    return res;
  };
  window.openAiPhotoQuizModal.__cbtDiagWrapped = true;
}

if (typeof window.openPersonalQuizCreator === "function" && !window.openPersonalQuizCreator.__cbtDiagWrapped) {
  const origOpenPqCreator = window.openPersonalQuizCreator;
  window.openPersonalQuizCreator = async function (...args) {
    const res = await origOpenPqCreator.apply(this, args);
    cbtInjectPaidToggleInto("pq-key-box");
    return res;
  };
  window.openPersonalQuizCreator.__cbtDiagWrapped = true;
}

if (typeof window.renderPyqUploadStudio === "function" && !window.renderPyqUploadStudio.__cbtDiagWrapped) {
  const origRenderStudio = window.renderPyqUploadStudio;
  window.renderPyqUploadStudio = function (...args) {
    const res = origRenderStudio.apply(this, args);
    cbtInjectPaidToggleInto("ps-ai-key-box");
    return res;
  };
  window.renderPyqUploadStudio.__cbtDiagWrapped = true;
}