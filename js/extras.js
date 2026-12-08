/* =========================================================
   EXTRAS ADD-ON MODULE (js/extras.js)
   100% Client-Side • Zero External Libraries • Zero New API Calls
   1. Compact Dark Mode Toggle (Mobile Topbar Safe — No A-/A+)
   2. Active Exam Keyboard Shortcuts (Live, PYQ, Personal, Blitz)
   3. WhatsApp Scorecard PNG Generator (HTML5 Canvas + Web Share)
   4. Daily 10-Q Blitz Timed Mini-Quiz (6 Min + Streak Credit)
========================================================= */

const CBT_PREF_THEME_KEY = "cbt_pref_theme_v1";
const CBT_PREF_FONT_KEY = "cbt_pref_font_scale_v1";

let cbtExTheme = "light";

// Daily 10-Q Blitz State
let cbtBlitzActive = false;
let cbtBlitzRun = null;
let cbtBlitzTimer = null;

// Scorecard Payload Cache
let cbtScLastPayload = null;
let cbtScLastBlob = null;
let cbtScLastFilename = "GapShap_Scorecard.png";

/* =========================================================
   1. DARK MODE TOGGLE (MOBILE FIT — NO A-/A+ OVERFLOW)
========================================================= */
function cbtExLoadPrefs() {
  try {
    // Purana saved font scale reset kar do taaki layout 100% normal rahe
    localStorage.removeItem(CBT_PREF_FONT_KEY);
    document.documentElement.style.removeProperty("--cbt-font-scale");

    const savedTheme = localStorage.getItem(CBT_PREF_THEME_KEY);
    if (savedTheme === "dark" || savedTheme === "light") {
      cbtExTheme = savedTheme;
    }
  } catch (_) {}
  cbtExApplyTheme(cbtExTheme, false);
}

function cbtExApplyTheme(mode, persist = true) {
  cbtExTheme = mode === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", cbtExTheme);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", cbtExTheme === "dark" ? "#090d16" : "#0b1120");
  }
  if (persist) {
    try { localStorage.setItem(CBT_PREF_THEME_KEY, cbtExTheme); } catch (_) {}
  }
  const btn = document.getElementById("btn-cbt-theme");
  if (btn) {
    btn.textContent = cbtExTheme === "dark" ? "☀️" : "🌙";
    btn.title = cbtExTheme === "dark" ? "Light Mode" : "Dark Mode";
  }
}

function cbtExToggleTheme() {
  if (typeof haptic === "function") haptic(10);
  const next = cbtExTheme === "dark" ? "light" : "dark";
  cbtExApplyTheme(next, true);
  if (typeof showToast === "function") {
    showToast(next === "dark" ? "🌙 Dark Mode ON" : "☀️ Light Mode ON");
  }
}

function cbtExInjectTopbarControls() {
  const actions = document.querySelector("#app-topbar .topbar-actions");
  if (!actions) return;

  // Agar purana A-/A+ wrapper kahin dikhe to hata do
  const oldWrap = actions.querySelector(".cbt-comfort-group");
  if (oldWrap) oldWrap.remove();

  if (document.getElementById("btn-cbt-theme")) return;

  const themeBtn = document.createElement("button");
  themeBtn.type = "button";
  themeBtn.id = "btn-cbt-theme";
  themeBtn.className = "btn btn-sm btn-glass cbt-theme-btn";
  themeBtn.title = cbtExTheme === "dark" ? "Light Mode" : "Dark Mode";
  themeBtn.textContent = cbtExTheme === "dark" ? "☀️" : "🌙";
  themeBtn.onclick = cbtExToggleTheme;

  actions.insertBefore(themeBtn, actions.firstChild);
}

/* =========================================================
   2. ACTIVE EXAM KEYBOARD SHORTCUTS
   - 1/2/3/4 or A/B/C/D -> Select Option
   - ArrowRight / Enter -> Next Question
   - ArrowLeft          -> Previous Question
   - S                  -> Star / Mark for Review
   - X / Backspace      -> Clear Selected Answer
   - Strictly ignored inside inputs/textareas/selects/modals
========================================================= */
function cbtExIsTypingOrOverlayOpen() {
  const active = document.activeElement;
  if (active) {
    const tag = (active.tagName || "").toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || active.isContentEditable) {
      return true;
    }
  }
  const modal = document.getElementById("modal-overlay");
  if (modal && !modal.classList.contains("hidden")) return true;
  const pal = document.getElementById("palette-overlay");
  if (pal && !pal.classList.contains("hidden")) return true;
  const loader = document.getElementById("loader-overlay");
  if (loader && !loader.classList.contains("hidden")) return true;
  return false;
}

function cbtExGetActiveExamContext() {
  // 1. Daily 10-Q Blitz
  if (cbtBlitzActive && cbtBlitzRun && !cbtBlitzRun.finished) {
    const q = cbtBlitzRun.questions[cbtBlitzRun.qIdx];
    if (q) return { kind: "blitz", qId: q.id };
  }

  // 2. Live Group / Admin Exam
  if (
    typeof examSubjectId !== "undefined" &&
    examSubjectId &&
    typeof examScreenMode !== "undefined" &&
    (examScreenMode === "runner" || examScreenMode === "filtered") &&
    typeof activeQuestionId !== "undefined" &&
    activeQuestionId
  ) {
    return { kind: "live", qId: activeQuestionId, isFiltered: examScreenMode === "filtered" };
  }

  // 3. PYQ Exam
  if (
    typeof pyqActiveMeta !== "undefined" &&
    pyqActiveMeta &&
    typeof pyqRun !== "undefined" &&
    pyqRun &&
    (pyqRun.screenMode === "runner" || pyqRun.screenMode === "filtered")
  ) {
    const q =
      pyqRun.screenMode === "filtered"
        ? pyqRun.filteredQueue[pyqRun.filteredIdx] && pyqRun.filteredQueue[pyqRun.filteredIdx].q
        : pyqRun.sections[pyqRun.activeSecIdx] && pyqRun.sections[pyqRun.activeSecIdx].questions[pyqRun.qIdx];
    if (q) return { kind: "pyq", qId: q.id };
  }

  // 4. Personal Self-Quiz
  if (
    typeof pqActiveQuiz !== "undefined" &&
    pqActiveQuiz &&
    typeof pqRun !== "undefined" &&
    pqRun &&
    (pqRun.screenMode === "runner" || pqRun.screenMode === "filtered")
  ) {
    const q =
      pqRun.screenMode === "filtered"
        ? pqRun.filteredQueue[pqRun.filteredIdx] && pqRun.filteredQueue[pqRun.filteredIdx].q
        : pqActiveQuiz.questions[pqRun.qIdx];
    if (q) return { kind: "pq", qId: q.id };
  }

  return null;
}

function cbtExHandleExamKeydown(ev) {
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
  if (cbtExIsTypingOrOverlayOpen()) return;

  const ctx = cbtExGetActiveExamContext();
  if (!ctx) return;

  const key = ev.key;
  const optMap = {
    "1": "A", a: "A", A: "A",
    "2": "B", b: "B", B: "B",
    "3": "C", c: "C", C: "C",
    "4": "D", d: "D", D: "D"
  };

  // 'x' / 'X' or 'Backspace' clears selected answer (keeps 'C' free for Option C!)
  if (key === "x" || key === "X" || key === "Backspace") {
    ev.preventDefault();
    if (ctx.kind === "live" && typeof clearAnswer === "function") clearAnswer(ctx.qId);
    else if (ctx.kind === "pyq" && typeof clearPyqAnswer === "function") clearPyqAnswer(ctx.qId);
    else if (ctx.kind === "pq" && typeof clearPqAnswer === "function") clearPqAnswer(ctx.qId);
    else if (ctx.kind === "blitz") cbtBlitzClearAnswer(ctx.qId);
    return;
  }

  if (key === "s" || key === "S") {
    ev.preventDefault();
    if (ctx.kind === "live" && typeof toggleMarkReview === "function") toggleMarkReview(ctx.qId);
    else if (ctx.kind === "pyq" && typeof togglePyqMark === "function") togglePyqMark(ctx.qId);
    else if (ctx.kind === "pq" && typeof togglePqMark === "function") togglePqMark(ctx.qId);
    return;
  }

  if (key === "ArrowRight" || key === "Enter") {
    ev.preventDefault();
    if (ctx.kind === "live") {
      if (ctx.isFiltered && typeof nextReviewQ === "function") nextReviewQ();
      else if (typeof nextExamQ === "function") nextExamQ();
    } else if (ctx.kind === "pyq" && typeof pyqNextQ === "function") {
      pyqNextQ();
    } else if (ctx.kind === "pq" && typeof pqNextQ === "function") {
      pqNextQ();
    } else if (ctx.kind === "blitz") {
      cbtBlitzNext();
    }
    return;
  }

  if (key === "ArrowLeft") {
    ev.preventDefault();
    if (ctx.kind === "live") {
      if (ctx.isFiltered && typeof prevReviewQ === "function") prevReviewQ();
      else if (typeof prevExamQ === "function") prevExamQ();
    } else if (ctx.kind === "pyq" && typeof pyqPrevQ === "function") {
      pyqPrevQ();
    } else if (ctx.kind === "pq" && typeof pqPrevQ === "function") {
      pqPrevQ();
    } else if (ctx.kind === "blitz") {
      cbtBlitzPrev();
    }
    return;
  }

  const chosenOpt = optMap[key];
  if (chosenOpt) {
    ev.preventDefault();
    if (ctx.kind === "live" && typeof selectAnswer === "function") selectAnswer(ctx.qId, chosenOpt);
    else if (ctx.kind === "pyq" && typeof selectPyqAnswer === "function") selectPyqAnswer(ctx.qId, chosenOpt);
    else if (ctx.kind === "pq" && typeof selectPqAnswer === "function") selectPqAnswer(ctx.qId, chosenOpt);
    else if (ctx.kind === "blitz") cbtBlitzSelectAnswer(ctx.qId, chosenOpt);
  }
}

document.addEventListener("keydown", cbtExHandleExamKeydown);

/* =========================================================
   3. WHATSAPP SCORECARD PNG GENERATOR (HTML5 CANVAS)
========================================================= */
function cbtScRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function cbtScWrapLines(ctx, text, maxWidth, maxLines = 2) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [""];
  const lines = [];
  let cur = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = cur + " " + words[i];
    if (ctx.measureText(candidate).width <= maxWidth) {
      cur = candidate;
    } else {
      lines.push(cur);
      cur = words[i];
      if (lines.length === maxLines - 1) break;
    }
  }
  lines.push(cur);
  if (lines.length > maxLines) lines.length = maxLines;
  const lastIdx = lines.length - 1;
  while (ctx.measureText(lines[lastIdx]).width > maxWidth && lines[lastIdx].length > 4) {
    lines[lastIdx] = lines[lastIdx].slice(0, -2) + "…";
  }
  return lines;
}

function cbtScRenderCanvas(data) {
  const W = 900;
  const H = 1120;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  // Background Gradient
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#0b1120");
  bg.addColorStop(0.55, "#162044");
  bg.addColorStop(1, "#0f172a");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Decorative Soft Orbs
  const orb1 = ctx.createRadialGradient(140, 120, 10, 140, 120, 260);
  orb1.addColorStop(0, "rgba(99, 102, 241, 0.30)");
  orb1.addColorStop(1, "rgba(99, 102, 241, 0)");
  ctx.fillStyle = orb1;
  ctx.fillRect(0, 0, W, H);

  const orb2 = ctx.createRadialGradient(780, 960, 10, 780, 960, 280);
  orb2.addColorStop(0, "rgba(16, 185, 129, 0.22)");
  orb2.addColorStop(1, "rgba(16, 185, 129, 0)");
  ctx.fillStyle = orb2;
  ctx.fillRect(0, 0, W, H);

  // Outer Card Border
  cbtScRoundRect(ctx, 42, 42, W - 84, H - 84, 34);
  ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
  ctx.stroke();

  // Brand Pill
  cbtScRoundRect(ctx, 76, 78, 320, 44, 22);
  ctx.fillStyle = "rgba(99, 102, 241, 0.24)";
  ctx.fill();
  ctx.strokeStyle = "rgba(165, 180, 252, 0.4)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = "#c7d2fe";
  ctx.font = "700 20px 'Plus Jakarta Sans', system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("GAPSHAP CBT • SCORECARD", 98, 107);

  // Date / Tag on Top Right
  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 20px 'Plus Jakarta Sans', system-ui, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(String(data.dateLabel || new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })), W - 78, 107);

  // User Name
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 44px 'Plus Jakarta Sans', system-ui, sans-serif";
  ctx.fillText(String(data.userName || "Student").slice(0, 26), 78, 190);

  // Test Title (up to 2 wrapped lines)
  ctx.fillStyle = "#cbd5e1";
  ctx.font = "600 26px 'Plus Jakarta Sans', system-ui, sans-serif";
  const titleLines = cbtScWrapLines(ctx, data.testTitle || "CBT Exam", W - 160, 2);
  titleLines.forEach((line, i) => {
    ctx.fillText(line, 78, 234 + i * 34);
  });

  // Subtitle / Scope
  if (data.subtitle) {
    ctx.fillStyle = "#818cf8";
    ctx.font = "700 21px 'Plus Jakarta Sans', system-ui, sans-serif";
    ctx.fillText(String(data.subtitle).slice(0, 56), 78, 234 + titleLines.length * 34 + 12);
  }

  // Score Ring Section
  const cx = W / 2;
  const cy = 468;
  const radius = 122;
  const pct = Math.max(0, Math.min(100, Number(data.percent) || 0));

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.lineWidth = 22;
  ctx.strokeStyle = "rgba(148, 163, 184, 0.2)";
  ctx.stroke();

  const ringGrad = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  ringGrad.addColorStop(0, "#38bdf8");
  ringGrad.addColorStop(0.5, "#818cf8");
  ringGrad.addColorStop(1, "#34d399");
  ctx.beginPath();
  ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * pct) / 100);
  ctx.lineWidth = 22;
  ctx.lineCap = "round";
  ctx.strokeStyle = ringGrad;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 58px 'Plus Jakarta Sans', system-ui, sans-serif";
  ctx.fillText(`${data.percent}%`, cx, cy + 12);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "700 22px 'Plus Jakarta Sans', system-ui, sans-serif";
  ctx.fillText("OVERALL SCORE", cx, cy + 48);

  // Score & Accuracy Highlight Row (2 Big Cards)
  const topBoxes = [
    { label: "MARKS OBTAINED", val: `${data.marks} / ${data.maxMarks}`, color: "#a5b4fc" },
    { label: "ACCURACY", val: `${data.accuracy}%`, color: "#38bdf8" }
  ];
  const boxW2 = (W - 156 - 24) / 2;
  topBoxes.forEach((b, idx) => {
    const bx = 78 + idx * (boxW2 + 24);
    const by = 642;
    cbtScRoundRect(ctx, bx, by, boxW2, 128, 22);
    ctx.fillStyle = "rgba(30, 41, 59, 0.85)";
    ctx.fill();
    ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = b.color;
    ctx.font = "800 40px 'Plus Jakarta Sans', system-ui, sans-serif";
    ctx.fillText(b.val, bx + boxW2 / 2, by + 64);

    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 18px 'Plus Jakarta Sans', system-ui, sans-serif";
    ctx.fillText(b.label, bx + boxW2 / 2, by + 102);
  });

  // Right / Wrong / Skip Row (3 Stat Cards)
  const statBoxes = [
    { label: "RIGHT", val: String(data.correct), color: "#34d399", bg: "rgba(16, 185, 129, 0.14)", bd: "rgba(52, 211, 153, 0.35)" },
    { label: "WRONG", val: String(data.wrong), color: "#fb7185", bg: "rgba(244, 63, 94, 0.14)", bd: "rgba(251, 113, 133, 0.35)" },
    { label: "SKIPPED", val: String(data.skipped), color: "#fbbf24", bg: "rgba(245, 158, 11, 0.14)", bd: "rgba(251, 191, 36, 0.35)" }
  ];
  const boxW3 = (W - 156 - 40) / 3;
  statBoxes.forEach((b, idx) => {
    const bx = 78 + idx * (boxW3 + 20);
    const by = 796;
    cbtScRoundRect(ctx, bx, by, boxW3, 132, 22);
    ctx.fillStyle = b.bg;
    ctx.fill();
    ctx.strokeStyle = b.bd;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = b.color;
    ctx.font = "800 44px 'Plus Jakarta Sans', system-ui, sans-serif";
    ctx.fillText(b.val, bx + boxW3 / 2, by + 68);

    ctx.fillStyle = "#e2e8f0";
    ctx.font = "700 19px 'Plus Jakarta Sans', system-ui, sans-serif";
    ctx.fillText(b.label, bx + boxW3 / 2, by + 106);
  });

  // Footer
  ctx.textAlign = "center";
  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 20px 'Plus Jakarta Sans', system-ui, sans-serif";
  const footerLine = `Attempted: ${data.attempted}/${data.totalQ}${data.timeText ? `  •  Time: ${data.timeText}` : ""}  •  GapShap CBT Exam Center`;
  ctx.fillText(footerLine, cx, 1018);

  return canvas;
}

function cbtOpenScorecardModal(payload) {
  if (!payload) return;
  if (typeof haptic === "function") haptic(12);
  cbtScLastPayload = payload;
  const safeName = String(payload.testTitle || "Scorecard")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 28);
  cbtScLastFilename = `GapShap_${safeName || "Scorecard"}.png`;

  const canvas = cbtScRenderCanvas(payload);
  const dataUrl = canvas.toDataURL("image/png");
  cbtScLastBlob = null;
  canvas.toBlob((blob) => {
    cbtScLastBlob = blob;
  }, "image/png");

  const canNativeShare = Boolean(navigator.share && typeof File !== "undefined");

  openModal(
    "📤 WhatsApp Scorecard Ready",
    `<div style="text-align:center;margin-bottom:12px;">
       <img src="${dataUrl}" alt="Scorecard Preview" style="width:100%;max-width:320px;border-radius:16px;border:1px solid var(--border);box-shadow:0 10px 26px rgba(15,23,42,0.22);" />
     </div>
     <div class="btn-row" style="margin-top:0;">
       ${canNativeShare ? `<button type="button" class="btn btn-success" style="flex:1;" onclick="cbtShareScorecardNative()">📲 Share on WhatsApp</button>` : ""}
       <button type="button" class="btn ${canNativeShare ? "btn-primary" : "btn-success"}" style="flex:1;" onclick="cbtDownloadScorecardPng()">⬇️ Download PNG</button>
     </div>`
  );
}

async function cbtShareScorecardNative() {
  if (!cbtScLastPayload) return;
  try {
    let blob = cbtScLastBlob;
    if (!blob) {
      const canvas = cbtScRenderCanvas(cbtScLastPayload);
      blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    }
    if (!blob) throw new Error("Blob failed");
    const file = new File([blob], cbtScLastFilename, { type: "image/png" });
    const shareText = `${cbtScLastPayload.userName} scored ${cbtScLastPayload.percent}% (${cbtScLastPayload.marks}/${cbtScLastPayload.maxMarks}) in ${cbtScLastPayload.testTitle}!`;

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: "GapShap CBT Scorecard",
        text: shareText,
        files: [file]
      });
      return;
    }
    cbtDownloadScorecardPng();
  } catch (err) {
    if (err && err.name === "AbortError") return;
    cbtDownloadScorecardPng();
  }
}

function cbtDownloadScorecardPng() {
  if (!cbtScLastPayload) return;
  const canvas = cbtScRenderCanvas(cbtScLastPayload);
  const url = canvas.toDataURL("image/png");
  const a = document.createElement("a");
  a.href = url;
  a.download = cbtScLastFilename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  if (typeof showToast === "function") {
    showToast("📸 Scorecard PNG download ho gaya! WhatsApp par share karo.", "success");
  }
}

function cbtTriggerScorecard(source) {
  if (source === "history" && typeof historySubjectId !== "undefined" && historySubjectId) {
    const sub = db.subjects.find((s) => s.id === historySubjectId);
    const targetUser = getUser(historyInspectUserId);
    const att = sub && getAttempt(sub.id, targetUser.id);
    if (!sub || !att || !att.result) return;
    const r = att.result;
    const acc = r.attempted > 0 ? Math.round((r.correct / r.attempted) * 100) : 0;
    cbtOpenScorecardModal({
      userName: targetUser.name,
      testTitle: getTestDisplayTitle(sub),
      subtitle: isSingleTest(sub) ? `Admin Direct • ${getTestSubjectKey(sub)}` : "Group CBT Test",
      dateLabel: formatExamDate(sub),
      percent: r.percent,
      marks: r.marks,
      maxMarks: r.maxMarks,
      accuracy: acc,
      correct: r.correct,
      wrong: r.wrong,
      skipped: r.skipped,
      attempted: r.attempted,
      totalQ: r.totalQ
    });
    return;
  }

  if (source === "pyq" && typeof pyqReviewId !== "undefined" && pyqReviewId) {
    const meta = pyqIndexCache.metas.find((m) => m.id === pyqReviewId);
    const attDoc = pyqIndexCache.attempts[pyqReviewId];
    if (!meta || !attDoc || !attDoc.lastAttempt || !attDoc.lastAttempt.result) return;
    const r = attDoc.lastAttempt.result;
    cbtOpenScorecardModal({
      userName: currentUser ? currentUser.name : "Student",
      testTitle: meta.title,
      subtitle: `PYQ • ${meta.type === "full" ? meta.examType : meta.subject}`,
      percent: r.percent,
      marks: r.marks,
      maxMarks: r.maxMarks,
      accuracy: r.accuracy,
      correct: r.correct,
      wrong: r.wrong,
      skipped: r.skipped,
      attempted: r.attempted,
      totalQ: r.totalQ,
      timeText: r.totalTimeSec ? formatQTime(r.totalTimeSec) : ""
    });
    return;
  }

  if (source === "personal" && typeof pqReviewQuizId !== "undefined" && pqReviewQuizId) {
    const quiz = pqCache.list.find((x) => x.id === pqReviewQuizId);
    if (!quiz || !quiz.attempt || !quiz.attempt.result) return;
    const r = quiz.attempt.result;
    const acc = r.attempted > 0 ? Math.round((r.correct / r.attempted) * 100) : 0;
    cbtOpenScorecardModal({
      userName: currentUser ? currentUser.name : "Student",
      testTitle: quiz.title,
      subtitle: `Self Revision • ${quiz.category || "Quiz"}`,
      dateLabel: formatExamDate(quiz),
      percent: r.percent,
      marks: r.marks,
      maxMarks: r.maxMarks,
      accuracy: acc,
      correct: r.correct,
      wrong: r.wrong,
      skipped: r.skipped,
      attempted: r.attempted,
      totalQ: r.totalQ,
      timeText: r.totalTimeSec ? formatQTime(r.totalTimeSec) : ""
    });
    return;
  }

  if (source === "blitz" && cbtBlitzRun && cbtBlitzRun.result) {
    const r = cbtBlitzRun.result;
    cbtOpenScorecardModal({
      userName: currentUser ? currentUser.name : "Student",
      testTitle: "Daily 10-Q Blitz",
      subtitle: cbtBlitzRun.sourceLabel || "Fast Revision Sprint",
      percent: r.percent,
      marks: r.correct,
      maxMarks: r.totalQ,
      accuracy: r.accuracy,
      correct: r.correct,
      wrong: r.wrong,
      skipped: r.skipped,
      attempted: r.attempted,
      totalQ: r.totalQ,
      timeText: formatQTime(r.timeSec)
    });
  }
}

function cbtInjectShareScorecardBtn(source) {
  const hero = document.querySelector("#main-view .hero-result-card");
  if (!hero || hero.querySelector(".cbt-share-scorecard-btn")) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn btn-sm btn-primary btn-full cbt-share-scorecard-btn";
  btn.style.marginTop = "11px";
  btn.textContent = "📤 Share Scorecard (PNG)";
  btn.onclick = () => cbtTriggerScorecard(source);
  hero.appendChild(btn);
}

/* =========================================================
   4. DAILY 10-Q BLITZ (FAST 6-MIN TIMED MINI-QUIZ)
========================================================= */
function cbtStopBlitzMode() {
  if (cbtBlitzTimer) {
    clearInterval(cbtBlitzTimer);
    cbtBlitzTimer = null;
  }
  cbtBlitzActive = false;
  cbtBlitzRun = null;
}

function cbtRenderBlitzLauncherHtml() {
  if (!currentUser) return "";
  return `
    <div class="card cbt-blitz-card" style="background:linear-gradient(135deg,#0f172a,#1e1b4b);border-color:#4338ca;color:#fff;padding:14px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
        <div style="min-width:0;flex:1;">
          <span class="cat-mini-pill" style="background:rgba(56,189,248,0.2);color:#7dd3fc;">⚡ 6 Min • 10 Random Qs</span>
          <h3 style="color:#fff;font-size:15.5px;margin-top:6px;">Daily 10-Q Blitz</h3>
          <div style="font-size:12px;color:#cbd5e1;margin-top:2px;">
            Sirf tumhare attempted PYQ chapters aur tests se 10 fast random questions — seedha daily streak credit!
          </div>
        </div>
        <button type="button" class="btn btn-sm btn-warn" onclick="cbtStartDailyBlitz()" style="flex-shrink:0;">
          ⚡ Start Blitz
        </button>
      </div>
    </div>`;
}

function cbtInjectBlitzLauncherIfNeeded() {
  if (!currentUser) return;
  const view = document.getElementById("main-view");
  if (!view || view.querySelector(".cbt-blitz-card")) return;

  const isAllTestsHome = activeTab === "history" && !historyFolder && !historySubjectId && !(typeof pyqViewActive !== "undefined" && pyqViewActive);
  const isStatsHome = activeTab === "stats" && !(typeof revQuizActive !== "undefined" && revQuizActive);

  if (!isAllTestsHome && !isStatsHome) return;

  const wrapper = document.createElement("div");
  wrapper.innerHTML = cbtRenderBlitzLauncherHtml();
  const card = wrapper.firstElementChild;
  if (!card) return;

  const pyqWidget = document.getElementById("pyq-stats-widget");
  if (isStatsHome && pyqWidget && pyqWidget.parentNode) {
    pyqWidget.parentNode.insertBefore(card, pyqWidget.nextSibling);
  } else if (isAllTestsHome) {
    // Keep original All Test top layout intact (Group -> Self Quiz -> PYQ Full Mocks -> Blitz -> Subjects)
    const pyqFullSlot = document.getElementById("alltests-pyq-full-slot");
    if (pyqFullSlot && pyqFullSlot.parentNode) {
      pyqFullSlot.parentNode.insertBefore(card, pyqFullSlot.nextSibling);
    } else {
      view.appendChild(card);
    }
  } else {
    view.appendChild(card);
  }
}

function cbtCollectLocalBlitzPool() {
  if (!currentUser) return [];
  const seen = new Set();
  const pool = [];
  const pushQ = (q, tag) => {
    if (!q || !q.text || !q.options || !["A", "B", "C", "D"].includes(q.correct)) return;
    const sig = String(q.text).trim().toLowerCase().slice(0, 90);
    if (!sig || seen.has(sig)) return;
    seen.add(sig);
    pool.push({
      id: q.id || uid("bz"),
      text: q.text,
      options: q.options,
      correct: q.correct,
      explanation: q.explanation || "",
      tag: tag || q.topic || q.examTag || ""
    });
  };

  // 1. STRICTLY ATTEMPTED PYQ Chapters & Full Mocks ONLY (never unattempted or Read-only chapters!)
  if (typeof pyqIndexCache !== "undefined" && pyqIndexCache && pyqIndexCache.attempts && typeof pyqBankCache !== "undefined" && pyqBankCache) {
    const metaById = new Map((pyqIndexCache.metas || []).map((m) => [m.id, m]));
    Object.values(pyqIndexCache.attempts).forEach((attDoc) => {
      if (!attDoc || !attDoc.pyqId) return;
      const wasAttempted = Boolean((attDoc.attemptCount || 0) > 0 || (attDoc.lastAttempt && attDoc.lastAttempt.submittedAt));
      if (!wasAttempted) return;
      const qs = pyqBankCache[attDoc.pyqId];
      if (!Array.isArray(qs) || !qs.length) return;
      const meta = metaById.get(attDoc.pyqId);
      const isFull = (attDoc.type || (meta && meta.type)) === "full";
      const lbl = isFull
        ? `🎯 ${attDoc.examType || (meta && meta.examType) || "Full Mock"}`
        : `📚 ${attDoc.subject || (meta && meta.subject) || "PYQ"}`;
      qs.forEach((q) => pushQ(q, lbl));
    });
  }

  // 2. STRICTLY ATTEMPTED Group / Admin Tests ONLY (excludes unattempted & own authored sets; excludes Personal Self-Quiz)
  if (typeof db !== "undefined" && Array.isArray(db.subjects) && typeof hasSubmittedStatus === "function" && typeof getEligibleSetsForUser === "function") {
    db.subjects.forEach((sub) => {
      if (!sub || sub.status === "draft") return;
      if (!hasSubmittedStatus(sub.id, currentUser.id)) return;
      const sets = getEligibleSetsForUser(sub.id, currentUser.id);
      sets.forEach(({ set }) => {
        if (!set || !Array.isArray(set.questions)) return;
        set.questions.forEach((q) => pushQ(q, `👥 ${sub.title}`));
      });
    });
  }

  return pool;
}

async function cbtStartDailyBlitz() {
  if (!currentUser) return;
  if (typeof haptic === "function") haptic(14);

  // Ensure attempted PYQ index & attempted test banks are loaded (NEVER fetches unattempted chapters!)
  const needPyqIdx = typeof loadPyqIndex === "function" && (typeof pyqIndexCache === "undefined" || pyqIndexCache.uid !== currentUser.id);
  let attemptedPyqIds = [];
  let attemptedGroupSubs = [];

  setLoading(true, "⚡ Tumhare attempted chapters load ho rahe hain...");
  try {
    if (needPyqIdx) {
      await loadPyqIndex(false);
    }

    if (typeof pyqIndexCache !== "undefined" && pyqIndexCache && pyqIndexCache.attempts) {
      attemptedPyqIds = Object.values(pyqIndexCache.attempts)
        .filter((a) => a && a.pyqId && ((a.attemptCount || 0) > 0 || (a.lastAttempt && a.lastAttempt.submittedAt)))
        .map((a) => a.pyqId);
    }

    if (typeof db !== "undefined" && Array.isArray(db.subjects) && typeof hasSubmittedStatus === "function") {
      attemptedGroupSubs = db.subjects.filter((s) => s && s.status !== "draft" && hasSubmittedStatus(s.id, currentUser.id));
    }

    if (!attemptedPyqIds.length && !attemptedGroupSubs.length) {
      showToast("Pehle kam se kam 1 PYQ chapter ya test attempt karo — Blitz me sirf tumhare attempted chapters ke sawal aayenge!", "warn");
      return;
    }

    // Fetch missing banks ONLY from user's attempted PYQ chapters (up to 6 random attempted ones per session)
    if (attemptedPyqIds.length && typeof fetchPyqQuestions === "function") {
      const missingPyqs = attemptedPyqIds
        .filter((pid) => !(typeof pyqBankCache !== "undefined" && Array.isArray(pyqBankCache[pid]) && pyqBankCache[pid].length))
        .sort(() => Math.random() - 0.5)
        .slice(0, 6);
      if (missingPyqs.length) {
        await Promise.all(missingPyqs.map((pid) => fetchPyqQuestions(pid, false).catch(() => [])));
      }
    }

    // Fetch missing sets ONLY from user's attempted Group/Admin tests (up to 4)
    if (attemptedGroupSubs.length && typeof getEligibleAuthorIdsForUser === "function") {
      const missingSetFetches = [];
      attemptedGroupSubs.slice(-4).forEach((sub) => {
        const authorIds = getEligibleAuthorIdsForUser(sub, currentUser.id);
        authorIds.forEach((aid) => {
          const sKey = `${sub.id}_${aid}`;
          if (!db.sets[sKey]) {
            missingSetFetches.push(
              fs.collection("sets").doc(sKey).get().then((sd) => {
                if (sd.exists) db.sets[sKey] = sd.data();
              }).catch(() => {})
            );
          }
        });
      });
      if (missingSetFetches.length) await Promise.all(missingSetFetches);
    }
  } finally {
    setLoading(false);
  }

  const pool = cbtCollectLocalBlitzPool();
  if (!pool.length) {
    showToast("Tumhare attempted tests ke questions abhi load nahi ho paye. Ek baar Sync karke dobara try karo.", "warn");
    return;
  }

  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const picked = pool.slice(0, 10);

  if (typeof stopAllTimers === "function") stopAllTimers();
  if (typeof stopPersonalQuizMode === "function") stopPersonalQuizMode();
  if (typeof stopPyqMode === "function") stopPyqMode();
  cbtStopBlitzMode();

  cbtBlitzActive = true;
  cbtBlitzRun = {
    questions: picked,
    qIdx: 0,
    answers: {},
    startedAt: Date.now(),
    durationSec: 360,
    finished: false,
    result: null,
    sourceLabel: "Attempted Chapters & Tests Mix"
  };

  if (typeof cbtNavRecord === "function") {
    cbtNavRecord({ type: "revQuiz" });
  } else {
    try { window.history.pushState({ cbtBlitz: true }, "", "#blitz"); } catch (_) {}
  }
  setExamChrome(true);
  cbtRenderBlitzScreen();

  cbtBlitzTimer = setInterval(() => {
    if (!cbtBlitzActive || !cbtBlitzRun || cbtBlitzRun.finished) {
      if (cbtBlitzTimer) { clearInterval(cbtBlitzTimer); cbtBlitzTimer = null; }
      return;
    }
    const elapsed = Math.floor((Date.now() - cbtBlitzRun.startedAt) / 1000);
    const left = Math.max(0, cbtBlitzRun.durationSec - elapsed);
    const el = document.getElementById("blitz-live-timer");
    if (el) {
      el.textContent = formatClock(left);
      el.classList.toggle("low", left <= 60);
    }
    if (left <= 0) {
      cbtFinishDailyBlitz(true);
    }
  }, 1000);
}

function cbtBlitzSelectAnswer(qId, opt) {
  if (!cbtBlitzActive || !cbtBlitzRun || cbtBlitzRun.finished) return;
  if (typeof haptic === "function") haptic(12);
  if (cbtBlitzRun.answers[qId] === opt) delete cbtBlitzRun.answers[qId];
  else cbtBlitzRun.answers[qId] = opt;

  const btns = document.querySelectorAll("#main-view .option-btn");
  const sel = cbtBlitzRun.answers[qId] || null;
  btns.forEach((b) => {
    const kEl = b.querySelector(".opt-key");
    b.classList.toggle("selected", Boolean(sel && kEl && kEl.textContent.trim() === sel));
  });
  const doneCnt = Object.keys(cbtBlitzRun.answers).length;
  const total = cbtBlitzRun.questions.length;
  const fill = document.querySelector("#main-view .exam-progress-fill");
  if (fill) fill.style.width = `${Math.round((doneCnt / Math.max(1, total)) * 100)}%`;
  const metaEl = document.querySelector("#main-view .exam-sub-meta");
  if (metaEl) metaEl.textContent = `6 Min Sprint • ${doneCnt}/${total} Solved`;
}

function cbtBlitzClearAnswer(qId) {
  if (!cbtBlitzActive || !cbtBlitzRun || cbtBlitzRun.finished) return;
  if (cbtBlitzRun.answers[qId]) {
    delete cbtBlitzRun.answers[qId];
    cbtRenderBlitzScreen();
  }
}

function cbtBlitzPrev() {
  if (!cbtBlitzActive || !cbtBlitzRun || cbtBlitzRun.qIdx <= 0) return;
  cbtBlitzRun.qIdx--;
  window.scrollTo({ top: 0, behavior: "instant" });
  cbtRenderBlitzScreen();
}

function cbtBlitzNext() {
  if (!cbtBlitzActive || !cbtBlitzRun) return;
  if (cbtBlitzRun.qIdx < cbtBlitzRun.questions.length - 1) {
    cbtBlitzRun.qIdx++;
    window.scrollTo({ top: 0, behavior: "instant" });
    cbtRenderBlitzScreen();
  } else {
    cbtFinishDailyBlitz(false);
  }
}

function cbtExitDailyBlitz() {
  cbtStopBlitzMode();
  setExamChrome(false);
  switchTab(activeTab || "stats");
}

function cbtFinishDailyBlitz(isAuto = false) {
  if (!cbtBlitzRun || cbtBlitzRun.finished) return;
  if (cbtBlitzTimer) {
    clearInterval(cbtBlitzTimer);
    cbtBlitzTimer = null;
  }

  let attempted = 0, correct = 0, wrong = 0;
  cbtBlitzRun.questions.forEach((q) => {
    const ch = cbtBlitzRun.answers[q.id];
    if (ch) {
      attempted++;
      if (ch === q.correct) correct++;
      else wrong++;
    }
  });
  const totalQ = cbtBlitzRun.questions.length;
  const skipped = totalQ - attempted;
  const percent = totalQ > 0 ? Math.round((correct / totalQ) * 100) : 0;
  const accuracy = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;
  const timeSec = Math.min(cbtBlitzRun.durationSec, Math.max(1, Math.floor((Date.now() - cbtBlitzRun.startedAt) / 1000)));

  cbtBlitzRun.finished = true;
  cbtBlitzRun.result = { totalQ, attempted, correct, wrong, skipped, percent, accuracy, timeSec };

  if (typeof recordDailyPracticeProgress === "function" && attempted > 0) {
    recordDailyPracticeProgress(attempted);
  }

  setExamChrome(false);
  if (typeof haptic === "function") haptic(22);
  if (typeof showToast === "function") {
    showToast(isAuto ? "⏱ Time up! Blitz complete." : `⚡ Blitz Done! +${attempted} Qs daily streak me jude.`, "success");
  }
  cbtRenderBlitzScreen();
}

function cbtRenderBlitzScreen() {
  if (!cbtBlitzActive || !cbtBlitzRun) return;
  const view = document.getElementById("main-view");

  if (cbtBlitzRun.finished && cbtBlitzRun.result) {
    const r = cbtBlitzRun.result;
    const reviewHtml = cbtBlitzRun.questions
      .map((q, idx) => {
        const ch = cbtBlitzRun.answers[q.id] || null;
        const st = !ch ? "skipped" : ch === q.correct ? "correct" : "wrong";
        const badge =
          st === "correct"
            ? `<span class="badge badge-live">Right</span>`
            : st === "wrong"
            ? `<span class="badge" style="background:var(--danger-bg);color:var(--danger);">Wrong (${ch})</span>`
            : `<span class="badge badge-skip">Skipped</span>`;
        return `
          <div class="card" style="padding:13px;">
            <div class="card-header" style="margin-bottom:6px;">
              <span class="q-num-badge">Q${idx + 1}</span>
              ${badge}
            </div>
            <div class="q-text" style="font-size:14.5px;margin-bottom:8px;">${esc(q.text)}</div>
            <div class="vault-ans-box">
              <div><b>✓ Sahi Answer (${q.correct}):</b> ${esc(q.options[q.correct])}</div>
              ${q.explanation ? `<div style="margin-top:4px;"><b>💡 Trick:</b> ${esc(q.explanation)}</div>` : ""}
            </div>
          </div>`;
      })
      .join("");

    view.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
        <button type="button" class="btn btn-sm btn-outline" onclick="cbtExitDailyBlitz()">&larr; Back</button>
        <button type="button" class="btn btn-sm btn-warn" onclick="cbtStartDailyBlitz()">⚡ Play Again</button>
      </div>

      <div class="card hero-result-card anim-in">
        <h3 style="font-size:18px;">⚡ Daily 10-Q Blitz Complete!</h3>
        <div class="hero-sub">⏱ Time: ${formatQTime(r.timeSec)} • Streak Updated (+${r.attempted} Qs)</div>
        <div class="stat-grid-3" style="margin-top:12px;">
          <div class="stat-box"><div class="stat-val" style="color:#a5b4fc">${r.correct}/${r.totalQ}</div><div class="stat-lbl">Score (${r.percent}%)</div></div>
          <div class="stat-box"><div class="stat-val" style="color:#38bdf8">${r.accuracy}%</div><div class="stat-lbl">Accuracy</div></div>
          <div class="stat-box"><div class="stat-val" style="color:#34d399">${r.correct}</div><div class="stat-lbl">Right</div></div>
          <div class="stat-box"><div class="stat-val" style="color:#fb7185">${r.wrong}</div><div class="stat-lbl">Wrong</div></div>
          <div class="stat-box"><div class="stat-val" style="color:#fbbf24">${r.skipped}</div><div class="stat-lbl">Skipped</div></div>
          <div class="stat-box"><div class="stat-val">${formatQTime(r.timeSec)}</div><div class="stat-lbl">Duration</div></div>
        </div>
        <button type="button" class="btn btn-sm btn-primary btn-full" style="margin-top:11px;" onclick="cbtTriggerScorecard('blitz')">
          📤 Share Blitz Scorecard (PNG)
        </button>
      </div>

      <div class="section-title">Quick Solution Review</div>
      ${reviewHtml}
    `;
    return;
  }

  const q = cbtBlitzRun.questions[cbtBlitzRun.qIdx];
  const total = cbtBlitzRun.questions.length;
  const done = Object.keys(cbtBlitzRun.answers).length;
  const elapsed = Math.floor((Date.now() - cbtBlitzRun.startedAt) / 1000);
  const left = Math.max(0, cbtBlitzRun.durationSec - elapsed);
  const pct = Math.round((done / Math.max(1, total)) * 100);
  const sel = cbtBlitzRun.answers[q.id] || null;
  const isFirst = cbtBlitzRun.qIdx === 0;
  const isLast = cbtBlitzRun.qIdx === total - 1;

  const optsHtml = ["A", "B", "C", "D"]
    .map(
      (k) => `
      <button type="button" class="option-btn ${sel === k ? "selected" : ""}" onclick="cbtBlitzSelectAnswer('${q.id}', '${k}')">
        <span class="opt-key">${k}</span>
        <span class="opt-text">${esc(q.options[k])}</span>
      </button>`
    )
    .join("");

  view.innerHTML = `
    <div class="exam-protected">
      <div class="exam-header">
        <div class="exam-title-wrap">
          <div class="exam-sub-name">⚡ Daily 10-Q Blitz</div>
          <div class="exam-sub-meta">6 Min Sprint • ${done}/${total} Solved</div>
        </div>
        <div class="exam-right-controls">
          <div id="blitz-live-timer" class="timer-pill ${left <= 60 ? "low" : ""}">${formatClock(left)}</div>
          <button type="button" class="btn btn-sm btn-glass" onclick="cbtExitDailyBlitz()">Exit</button>
          <button type="button" class="btn btn-sm btn-success" onclick="cbtFinishDailyBlitz(false)">Finish</button>
        </div>
      </div>
      <div class="exam-progress-track">
        <div class="exam-progress-fill" style="width:${pct}%"></div>
      </div>

      <div class="exam-body">
        <div class="card anim-in">
          <div class="q-topbar">
            <span class="q-num-badge">Q ${cbtBlitzRun.qIdx + 1} of ${total}</span>
            ${q.tag ? `<span class="badge badge-completed">${esc(q.tag)}</span>` : ""}
          </div>
          <div class="q-text">${esc(q.text)}</div>
          ${optsHtml}
        </div>
      </div>

      <div class="exam-footer">
        <button type="button" class="btn btn-sm btn-outline" onclick="cbtBlitzClearAnswer('${q.id}')">Clear</button>
        <button type="button" class="btn btn-sm btn-outline" ${isFirst ? "disabled" : ""} onclick="cbtBlitzPrev()">&larr; Prev</button>
        <div class="exam-footer-right">
          <button type="button" class="btn ${isLast ? "btn-success" : "btn-primary"}" style="flex:1;max-width:210px;" onclick="cbtBlitzNext()">
            ${isLast ? "Finish Blitz ✓" : "Save & Next &rarr;"}
          </button>
        </div>
      </div>
    </div>`;
}

/* =========================================================
   5. NON-INVASIVE HOOKS INTO EXISTING SCREENS
========================================================= */
function cbtExBindHooks() {
  cbtExInjectTopbarControls();

  // Scorecard button hooks
  if (typeof window.renderHistoryReview === "function" && !window.renderHistoryReview.__cbtExWrapped) {
    const orig = window.renderHistoryReview;
    window.renderHistoryReview = function (...args) {
      const res = orig.apply(this, args);
      cbtInjectShareScorecardBtn("history");
      return res;
    };
    window.renderHistoryReview.__cbtExWrapped = true;
  }

  if (typeof window.renderPyqReviewScreen === "function" && !window.renderPyqReviewScreen.__cbtExWrapped) {
    const orig = window.renderPyqReviewScreen;
    window.renderPyqReviewScreen = function (...args) {
      const res = orig.apply(this, args);
      cbtInjectShareScorecardBtn("pyq");
      return res;
    };
    window.renderPyqReviewScreen.__cbtExWrapped = true;
  }

  if (typeof window.renderPersonalQuizReview === "function" && !window.renderPersonalQuizReview.__cbtExWrapped) {
    const orig = window.renderPersonalQuizReview;
    window.renderPersonalQuizReview = function (...args) {
      const res = orig.apply(this, args);
      cbtInjectShareScorecardBtn("personal");
      return res;
    };
    window.renderPersonalQuizReview.__cbtExWrapped = true;
  }

  // Daily 10-Q Blitz launcher hooks
  if (typeof window.renderHistoryTab === "function" && !window.renderHistoryTab.__cbtExWrapped) {
    const orig = window.renderHistoryTab;
    window.renderHistoryTab = function (...args) {
      const res = orig.apply(this, args);
      cbtInjectBlitzLauncherIfNeeded();
      return res;
    };
    window.renderHistoryTab.__cbtExWrapped = true;
  }

  if (typeof window.renderStatsDashboard === "function" && !window.renderStatsDashboard.__cbtExWrapped) {
    const orig = window.renderStatsDashboard;
    window.renderStatsDashboard = function (...args) {
      const res = orig.apply(this, args);
      cbtInjectBlitzLauncherIfNeeded();
      return res;
    };
    window.renderStatsDashboard.__cbtExWrapped = true;
  }

  // Re-arm Blitz history guard if user closes back-confirm modal via X or backdrop
  if (typeof window.closeModal === "function" && !window.closeModal.__cbtBlitzWrapped) {
    const prevClose = window.closeModal;
    window.closeModal = function (...args) {
      if (cbtBlitzBackConfirmOpen) {
        cbtBlitzResumeFromBackConfirm();
        return;
      }
      return prevClose.apply(this, args);
    };
    window.closeModal.__cbtWrapped = prevClose.__cbtWrapped;
    window.closeModal.__cbtBlitzWrapped = true;
  }

  // Stop Blitz timer cleanly on tab switch or global timer stop
  if (typeof window.stopAllTimers === "function" && !window.stopAllTimers.__cbtExWrapped) {
    const orig = window.stopAllTimers;
    window.stopAllTimers = function (...args) {
      cbtStopBlitzMode();
      return orig.apply(this, args);
    };
    window.stopAllTimers.__cbtExWrapped = true;
  }
}

// Capture-phase Back-Button Protection for Daily 10-Q Blitz (Synced with app.js router)
let cbtBlitzBackConfirmOpen = false;

function cbtBlitzResumeFromBackConfirm() {
  cbtBlitzBackConfirmOpen = false;
  if (typeof cbtOrigCloseModal === "function") cbtOrigCloseModal();
  else if (typeof closeModal === "function") closeModal();
  if (typeof cbtSyncBodyModalLock === "function") cbtSyncBodyModalLock();
  try {
    const idxVal = typeof cbtNavIdx === "number" ? cbtNavIdx : 1;
    window.history.pushState({ cbtNav: true, idx: idxVal, route: { type: "revQuiz" } }, "", `#s${idxVal}`);
  } catch (_) {}
}

function cbtBlitzConfirmExitFromBack() {
  cbtBlitzBackConfirmOpen = false;
  if (typeof cbtOrigCloseModal === "function") cbtOrigCloseModal();
  else if (typeof closeModal === "function") closeModal();
  if (typeof cbtSyncBodyModalLock === "function") cbtSyncBodyModalLock();
  cbtExitDailyBlitz();
}

window.addEventListener(
  "popstate",
  (ev) => {
    if (!cbtBlitzActive || !cbtBlitzRun) return;
    const modOv = document.getElementById("modal-overlay");
    if (modOv && !modOv.classList.contains("hidden")) {
      if (cbtBlitzBackConfirmOpen) {
        ev.stopImmediatePropagation();
        cbtBlitzConfirmExitFromBack();
      }
      return;
    }
    if (!cbtBlitzRun.finished) {
      ev.stopImmediatePropagation();
      cbtBlitzBackConfirmOpen = true;
      const openFn = typeof cbtOrigOpenModal === "function" ? cbtOrigOpenModal : openModal;
      if (typeof openFn === "function") {
        openFn(
          "⚡ Daily Blitz Chal Raha Hai!",
          `<p class="muted" style="margin-bottom:14px;">Kya tum bina finish kiye Daily 10-Q Blitz se bahar nikalna chahte ho?</p>
           <div class="btn-row">
             <button type="button" class="btn btn-primary" style="flex:1;" onclick="cbtBlitzResumeFromBackConfirm()">Blitz Jari Rakho</button>
             <button type="button" class="btn btn-danger-outline" onclick="cbtBlitzConfirmExitFromBack()">Exit Blitz</button>
           </div>`
        );
        if (typeof cbtSyncBodyModalLock === "function") cbtSyncBodyModalLock();
      } else {
        cbtBlitzConfirmExitFromBack();
      }
      return;
    }
    cbtStopBlitzMode();
    setExamChrome(false);
  },
  true
);

cbtExLoadPrefs();
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", cbtExBindHooks);
} else {
  cbtExBindHooks();
}
window.addEventListener("load", cbtExBindHooks);
