/* =========================================================
   EXTRAS ADD-ON MODULE (js/extras.js)
   100% Client-Side • Zero External Libraries • Zero New API Calls
   1. Compact Dark Mode Toggle (Mobile Topbar Safe — No A-/A+)
   2. Active Exam Keyboard Shortcuts (Live, PYQ, Personal, Blitz)
   3. Shareable Scorecard PNG Generator (HTML5 Canvas + Web Share)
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
    localStorage.removeItem(CBT_PREF_FONT_KEY);
    document.documentElement.style.removeProperty("--cbt-font-scale");
  } catch (_) {}

  if (typeof cbtCloudSyncGet === "function" && currentUser) {
    const cloudTheme = (cbtCloudSyncGet() || {}).theme;
    if (cloudTheme === "dark" || cloudTheme === "light") {
      cbtExTheme = cloudTheme;
    }
  }
  cbtExApplyTheme(cbtExTheme, false);
}

function cbtExApplyTheme(mode, persist = true) {
  cbtExTheme = mode === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", cbtExTheme);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", cbtExTheme === "dark" ? "#090d16" : "#0b1120");
  }
  if (persist && typeof cbtCloudSyncSave === "function" && currentUser) {
    cbtCloudSyncSave({ theme: cbtExTheme }, true);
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

  // Universal 1-by-1 Viewer keyboard navigation
  if (cbtUvActive && cbtUvState && !cbtUvState.finished) {
    const k = ev.key;
    if (k === "ArrowRight") { ev.preventDefault(); cbtUvNext(); return; }
    if (k === "ArrowLeft") { ev.preventDefault(); cbtUvPrev(); return; }
    if (k === "s" || k === "S") { ev.preventDefault(); cbtUvToggleCurrentStar(); return; }
    if (cbtUvState.mode === "practice") {
      const uvOptMap = { "1": "A", a: "A", A: "A", "2": "B", b: "B", B: "B", "3": "C", c: "C", C: "C", "4": "D", d: "D", D: "D" };
      const pickedOpt = uvOptMap[k];
      if (pickedOpt) {
        const list = cbtUvGetActiveItems();
        const curIt = list[cbtUvState.idx];
        if (curIt) {
          ev.preventDefault();
          cbtUvPickOption(curIt.uidKey, pickedOpt);
        }
        return;
      }
    }
    return;
  }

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
    else if (ctx.kind === "blitz" && cbtBlitzRun) cbtBlitzToggleStar(cbtBlitzRun.qIdx);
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
   3. SHAREABLE SCORECARD PNG GENERATOR (HTML5 CANVAS)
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
    "📤 Scorecard Ready",
    `<div style="text-align:center;margin-bottom:12px;">
       <img src="${dataUrl}" alt="Scorecard Preview" style="width:100%;max-width:320px;border-radius:16px;border:1px solid var(--border);box-shadow:0 10px 26px rgba(15,23,42,0.22);" />
     </div>
     <div class="btn-row" style="margin-top:0;">
       ${canNativeShare ? `<button type="button" class="btn btn-success" style="flex:1;" onclick="cbtShareScorecardNative()">📲 Share Scorecard</button>` : ""}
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
    showToast("📸 Scorecard PNG downloaded! Share it with friends.", "success");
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
  const wasActive = Boolean(cbtBlitzActive);
  if (cbtBlitzTimer) {
    clearInterval(cbtBlitzTimer);
    cbtBlitzTimer = null;
  }
  cbtBlitzActive = false;
  cbtBlitzRun = null;
  if (wasActive) {
    try { sessionStorage.removeItem("cbt_blitz_reload_v1"); } catch (_) {}
  }
}

function cbtSaveBlitzReloadSnap() {
  if (!currentUser || !cbtBlitzActive || !cbtBlitzRun || cbtBlitzRun.finished) {
    try { sessionStorage.removeItem("cbt_blitz_reload_v1"); } catch (_) {}
    return;
  }
  try {
    sessionStorage.setItem(
      "cbt_blitz_reload_v1",
      JSON.stringify({
        uid: currentUser.id,
        savedAt: Date.now(),
        questions: cbtBlitzRun.questions,
        qIdx: cbtBlitzRun.qIdx || 0,
        answers: cbtBlitzRun.answers || {},
        startedAt: cbtBlitzRun.startedAt,
        durationSec: cbtBlitzRun.durationSec || 360,
        sourceLabel: cbtBlitzRun.sourceLabel || "Smart Mix"
      })
    );
  } catch (_) {}
}

function cbtRestoreBlitzFromReload() {
  if (!currentUser) return false;
  try {
    const raw = sessionStorage.getItem("cbt_blitz_reload_v1");
    if (!raw) return false;
    const snap = JSON.parse(raw);
    if (!snap || snap.uid !== currentUser.id || !Array.isArray(snap.questions) || !snap.questions.length) {
      sessionStorage.removeItem("cbt_blitz_reload_v1");
      return false;
    }
    if (typeof stopAllTimers === "function") stopAllTimers();
    if (typeof stopPersonalQuizMode === "function") stopPersonalQuizMode();
    if (typeof stopPyqMode === "function") stopPyqMode();

    cbtBlitzActive = true;
    cbtBlitzRun = {
      questions: snap.questions,
      qIdx: Math.max(0, Math.min(Number(snap.qIdx) || 0, snap.questions.length - 1)),
      answers: { ...(snap.answers || {}) },
      startedAt: snap.startedAt || Date.now(),
      durationSec: snap.durationSec || 360,
      finished: false,
      result: null,
      sourceLabel: snap.sourceLabel || "Smart Mix"
    };

    const elapsed = Math.floor((Date.now() - cbtBlitzRun.startedAt) / 1000);
    if (elapsed >= cbtBlitzRun.durationSec) {
      cbtFinishDailyBlitz(true);
      return true;
    }

    cbtSaveBlitzReloadSnap();
    setExamChrome(true);
    cbtRenderBlitzScreen();
    cbtBlitzTimer = setInterval(() => {
      if (!cbtBlitzActive || !cbtBlitzRun || cbtBlitzRun.finished) {
        if (cbtBlitzTimer) { clearInterval(cbtBlitzTimer); cbtBlitzTimer = null; }
        return;
      }
      const elp = Math.floor((Date.now() - cbtBlitzRun.startedAt) / 1000);
      const left = Math.max(0, cbtBlitzRun.durationSec - elp);
      const el = document.getElementById("blitz-live-timer");
      if (el) {
        el.textContent = formatClock(left);
        el.classList.toggle("low", left <= 60);
      }
      if (left <= 0) cbtFinishDailyBlitz(true);
    }, 1000);
    return true;
  } catch (_) {
    return false;
  }
}

function cbtRenderBlitzLauncherHtml() {
  if (!currentUser) return "";
  return `
    <div class="card cbt-blitz-card" style="background:linear-gradient(135deg,#0f172a,#1e1b4b);border-color:#4338ca;color:#fff;padding:14px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
        <div style="min-width:0;flex:1;">
          <span class="cat-mini-pill" style="background:rgba(56,189,248,0.2);color:#7dd3fc;">⚡ 6 Min • 6 New + 4 Repeat</span>
          <h3 style="color:#fff;font-size:15.5px;margin-top:6px;">Smart 10-Q Blitz</h3>
          <div style="font-size:12px;color:#cbd5e1;margin-top:2px;">
            6 new + 4 weak/repeat questions from your attempted chapters — 100% Cloud Synced!
          </div>
        </div>
        <button type="button" class="btn btn-sm btn-warn cbt-blitz-start-btn" onclick="cbtStartDailyBlitz(this)" style="flex-shrink:0;">
          ⚡ Start Blitz
        </button>
      </div>
    </div>`;
}

function cbtInjectBlitzLauncherIfNeeded() {
  if (!currentUser) return;
  const view = document.getElementById("main-view");
  if (!view || view.querySelector(".cbt-blitz-card")) return;

  const isAllTestsHome =
    activeTab === "history" &&
    !historyFolder &&
    !historySubjectId &&
    !(typeof pyqViewActive !== "undefined" && pyqViewActive) &&
    Boolean(document.getElementById("alltests-pyq-full-slot"));
  const isStatsHome =
    activeTab === "stats" &&
    !(typeof revQuizActive !== "undefined" && revQuizActive) &&
    !historyFolder &&
    !historySubjectId &&
    !(typeof pyqViewActive !== "undefined" && pyqViewActive) &&
    Boolean(document.getElementById("pyq-stats-widget"));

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

function cbtShuffleCopy(arr) {
  const a = Array.isArray(arr) ? arr.slice() : [];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function cbtCollectLocalBlitzPool() {
  if (!currentUser) return [];
  const seen = new Set();
  const pool = [];
  const pushQ = (q, tag, qKey, chapKey, isExamWrong, starKey, examMarked) => {
    if (!q || !q.text || !q.options || !["A", "B", "C", "D"].includes(q.correct)) return;
    const sig = String(q.text).trim().toLowerCase().slice(0, 90);
    if (!sig || seen.has(sig)) return;
    seen.add(sig);
    pool.push({
      id: q.id || uid("bz"),
      qKey: qKey || `bz_${sig.slice(0, 32)}`,
      starKey: starKey || qKey || "",
      examMarked: Boolean(examMarked),
      chapKey: chapKey || "mix",
      isExamWrong: Boolean(isExamWrong),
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
      const ansMap = (attDoc.lastAttempt && attDoc.lastAttempt.answers) || {};
      const markedMap = (attDoc.lastAttempt && attDoc.lastAttempt.marked) || {};
      const chapKey = `pyq_${attDoc.pyqId}`;
      qs.forEach((q) => {
        const ch = ansMap[q.id];
        const isWrong = Boolean(ch && ch !== q.correct);
        const sk = `pyq_${attDoc.pyqId}_${q.id}`;
        pushQ(q, lbl, sk, chapKey, isWrong, sk, Boolean(markedMap[q.id]));
      });
    });
  }

  // 2. STRICTLY ATTEMPTED Group / Admin Tests ONLY (excludes unattempted, own authored sets & Personal Self-Quiz)
  if (typeof db !== "undefined" && Array.isArray(db.subjects) && typeof hasSubmittedStatus === "function" && typeof getEligibleSetsForUser === "function") {
    db.subjects.forEach((sub) => {
      if (!sub || sub.status === "draft") return;
      if (!hasSubmittedStatus(sub.id, currentUser.id)) return;
      const att = typeof getAttempt === "function" ? getAttempt(sub.id, currentUser.id) : null;
      const ansMap = (att && att.answers) || {};
      const markedMap = (att && att.marked) || {};
      const sets = getEligibleSetsForUser(sub.id, currentUser.id);
      const chapKey = `grp_${sub.id}`;
      sets.forEach(({ set }) => {
        if (!set || !Array.isArray(set.questions)) return;
        set.questions.forEach((q) => {
          const ch = ansMap[q.id];
          const isWrong = Boolean(ch && ch !== q.correct);
          pushQ(q, `👥 ${sub.title}`, `grp_${sub.id}_${q.id}`, chapKey, isWrong, `${sub.id}_${q.id}`, Boolean(markedMap[q.id]));
        });
      });
    });
  }

  return pool;
}

function cbtPickSmartBlitzQuestions(pool, blitzState) {
  if (!Array.isArray(pool) || !pool.length) return [];
  const targetTotal = Math.min(10, pool.length);
  const targetNew = Math.min(6, targetTotal);
  const targetRepeat = targetTotal - targetNew;

  const sessionNo = (blitzState && Number(blitzState.sessionNo)) || 0;
  const history = (blitzState && blitzState.history && typeof blitzState.history === "object") ? blitzState.history : {};

  const uniqueChaps = new Set(pool.map((q) => q.chapKey)).size;
  const chapCap = uniqueChaps >= 6 ? 2 : uniqueChaps >= 4 ? 3 : 10;

  const isOnCooldown = (q) => {
    const h = history[q.qKey];
    if (!h || !h.lastSession) return false;
    return sessionNo - Number(h.lastSession) < 2;
  };

  const unseen = [];
  const weakReady = [];
  const repeatReady = [];
  const cooldownList = [];

  pool.forEach((q) => {
    const h = history[q.qKey];
    const seenCnt = (h && Number(h.count)) || 0;
    const wrongCnt = (h && Number(h.wrong)) || 0;
    const onCool = isOnCooldown(q);

    if (seenCnt === 0) {
      unseen.push(q);
      if (q.isExamWrong) weakReady.push({ q, score: 1, lastSession: 0 });
    } else if (onCool) {
      cooldownList.push({ q, lastSession: Number(h.lastSession) || 0, wrongCnt });
    } else if (wrongCnt > 0 || q.isExamWrong) {
      weakReady.push({ q, score: wrongCnt * 3 + (q.isExamWrong ? 1 : 0), lastSession: Number(h.lastSession) || 0 });
    } else {
      repeatReady.push({ q, lastSession: Number(h.lastSession) || 0, seenCnt });
    }
  });

  // Sort weak (most wrong first, then oldest seen) and repeat (oldest seen first)
  weakReady.sort((a, b) => (b.score - a.score) || (a.lastSession - b.lastSession) || (Math.random() - 0.5));
  repeatReady.sort((a, b) => (a.lastSession - b.lastSession) || (a.seenCnt - b.seenCnt) || (Math.random() - 0.5));
  cooldownList.sort((a, b) => (a.lastSession - b.lastSession) || (b.wrongCnt - a.wrongCnt));

  const picked = [];
  const pickedKeys = new Set();
  const pickedByChap = {};

  const tryPickFrom = (list, needCount, badgeKind, enforceCap) => {
    let added = 0;
    for (let i = 0; i < list.length && added < needCount && picked.length < targetTotal; i++) {
      const q = list[i].q || list[i];
      if (!q || pickedKeys.has(q.qKey)) continue;
      if (enforceCap && (pickedByChap[q.chapKey] || 0) >= chapCap) continue;
      pickedKeys.add(q.qKey);
      pickedByChap[q.chapKey] = (pickedByChap[q.chapKey] || 0) + 1;
      picked.push({ ...q, blitzKind: badgeKind });
      added++;
    }
    return added;
  };

  // Step 1: Fill 4 Smart Repeat slots (Weak first -> Older Seen Repeat)
  let repGot = 0;
  repGot += tryPickFrom(weakReady, targetRepeat - repGot, "weak", true);
  repGot += tryPickFrom(repeatReady, targetRepeat - repGot, "repeat", true);

  // Step 2: Fill 6 New slots from unseen (shuffled for freshness across chapters)
  const unseenShuffled = cbtShuffleCopy(unseen);
  let newGot = tryPickFrom(unseenShuffled, targetNew, "new", true);
  if (newGot < targetNew) {
    newGot += tryPickFrom(unseenShuffled, targetNew - newGot, "new", false);
  }

  // Step 3: Backfill remaining slots RESPECTING chapter cap first, then relaxing only if pool requires it
  if (picked.length < targetTotal) {
    tryPickFrom(unseenShuffled, targetTotal - picked.length, "new", true);
  }
  if (picked.length < targetTotal) {
    tryPickFrom(weakReady, targetTotal - picked.length, "weak", false);
  }
  if (picked.length < targetTotal) {
    tryPickFrom(repeatReady, targetTotal - picked.length, "repeat", false);
  }
  if (picked.length < targetTotal) {
    tryPickFrom(unseenShuffled, targetTotal - picked.length, "new", false);
  }
  if (picked.length < targetTotal) {
    tryPickFrom(cooldownList, targetTotal - picked.length, "repeat", true);
  }
  if (picked.length < targetTotal) {
    tryPickFrom(cooldownList, targetTotal - picked.length, "repeat", false);
  }

  return cbtShuffleCopy(picked);
}

let cbtBlitzLaunching = false;

async function cbtStartDailyBlitz(triggerBtn = null) {
  if (!currentUser || cbtBlitzLaunching) return;
  if (typeof haptic === "function") haptic(14);
  cbtBlitzLaunching = true;

  let attemptedPyqIds = [];
  let attemptedGroupSubs = [];
  let blitzState = { sessionNo: 0, history: {}, chapCounts: {} };

  const btnEl = triggerBtn || document.querySelector(".cbt-blitz-start-btn");
  const origBtnHtml = btnEl ? btnEl.innerHTML : "";
  const setBtnBusy = (busy) => {
    if (!btnEl) return;
    btnEl.disabled = busy;
    btnEl.innerHTML = busy ? "Loading..." : origBtnHtml;
  };

  try {
    const needCloudSync =
      typeof cbtCloudSyncLoad === "function" &&
      (typeof cbtCloudSync === "undefined" || !cbtCloudSync.loaded || cbtCloudSync.uid !== currentUser.id);
    const needPyqIdx =
      typeof loadPyqIndex === "function" &&
      (typeof pyqIndexCache === "undefined" || pyqIndexCache.uid !== currentUser.id);

    if (needCloudSync || needPyqIdx) {
      setBtnBusy(true);
      const initTasks = [];
      if (needCloudSync) initTasks.push(cbtCloudSyncLoad(false));
      if (needPyqIdx) initTasks.push(loadPyqIndex(false));
      if (initTasks.length) await Promise.all(initTasks);
    }

    if (typeof cbtCloudSyncGet === "function") {
      const sd = cbtCloudSyncGet();
      if (sd && sd.blitz) blitzState = sd.blitz;
    }
    const chapCounts = (blitzState && blitzState.chapCounts) || {};

    if (typeof pyqIndexCache !== "undefined" && pyqIndexCache && pyqIndexCache.attempts) {
      attemptedPyqIds = Object.values(pyqIndexCache.attempts)
        .filter((a) => a && a.pyqId && ((a.attemptCount || 0) > 0 || (a.lastAttempt && a.lastAttempt.submittedAt)))
        .map((a) => a.pyqId);
    }

    if (typeof db !== "undefined" && Array.isArray(db.subjects) && typeof hasSubmittedStatus === "function") {
      attemptedGroupSubs = db.subjects.filter((s) => s && s.status !== "draft" && hasSubmittedStatus(s.id, currentUser.id));
    }

    if (!attemptedPyqIds.length && !attemptedGroupSubs.length) {
      showToast("Attempt at least 1 PYQ chapter or test first — Blitz uses questions from your attempted chapters!", "warn");
      return;
    }

    // Smart Chapter Loading: fetch only genuinely uncached attempted PYQ chapters (up to 8)
    const missingPyqs =
      attemptedPyqIds.length && typeof fetchPyqQuestions === "function"
        ? attemptedPyqIds
            .filter((pid) => !(typeof pyqBankCache !== "undefined" && Object.prototype.hasOwnProperty.call(pyqBankCache, pid)))
            .sort((a, b) => ((chapCounts[`pyq_${a}`] || 0) - (chapCounts[`pyq_${b}`] || 0)) || (Math.random() - 0.5))
            .slice(0, 8)
        : [];

    // Smart Group Loading: fetch only genuinely uncached attempted Group/Admin tests (up to 6)
    const missingGroupFetches = [];
    if (attemptedGroupSubs.length && typeof getEligibleAuthorIdsForUser === "function") {
      const sortedGroupSubs = attemptedGroupSubs
        .slice()
        .sort((a, b) => ((chapCounts[`grp_${a.id}`] || 0) - (chapCounts[`grp_${b.id}`] || 0)) || (Math.random() - 0.5))
        .slice(0, 6);

      sortedGroupSubs.forEach((sub) => {
        const attKey = `${sub.id}_${currentUser.id}`;
        if (!db.attempts[attKey]) {
          missingGroupFetches.push(() =>
            fs.collection("attempts").doc(attKey).get().then((d) => {
              if (d.exists) db.attempts[attKey] = d.data();
            }).catch(() => {})
          );
        }
        const authorIds = getEligibleAuthorIdsForUser(sub, currentUser.id);
        authorIds.forEach((aid) => {
          const sKey = `${sub.id}_${aid}`;
          if (!db.sets[sKey]) {
            missingGroupFetches.push(() =>
              fs.collection("sets").doc(sKey).get().then((sd) => {
                if (sd.exists) db.sets[sKey] = sd.data();
              }).catch(() => {})
            );
          }
        });
      });
    }

    if (missingPyqs.length || missingGroupFetches.length) {
      setBtnBusy(true);
      await Promise.all([
        ...missingPyqs.map((pid) => fetchPyqQuestions(pid, false).catch(() => [])),
        ...missingGroupFetches.map((fn) => fn())
      ]);
    }
  } finally {
    setBtnBusy(false);
    cbtBlitzLaunching = false;
  }

  const pool = cbtCollectLocalBlitzPool();
  if (!pool.length) {
    showToast("Could not load questions from your attempted tests. Tap Sync and try again.", "warn");
    return;
  }

  const picked = cbtPickSmartBlitzQuestions(pool, blitzState);
  const newCnt = picked.filter((q) => q.blitzKind === "new").length;
  const repCnt = picked.length - newCnt;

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
    sourceLabel: `Smart Mix (${newCnt} New + ${repCnt} Repeat)`
  };

  cbtSaveBlitzReloadSnap();
  if (typeof cbtNavRecord === "function") {
    cbtNavRecord({ type: "blitz" });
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
  cbtSaveBlitzReloadSnap();
}

function cbtBlitzClearAnswer(qId) {
  if (!cbtBlitzActive || !cbtBlitzRun || cbtBlitzRun.finished) return;
  if (cbtBlitzRun.answers[qId]) {
    delete cbtBlitzRun.answers[qId];
    cbtSaveBlitzReloadSnap();
    cbtRenderBlitzScreen();
  }
}

function cbtBlitzPrev() {
  if (!cbtBlitzActive || !cbtBlitzRun || cbtBlitzRun.qIdx <= 0) return;
  cbtBlitzRun.qIdx--;
  cbtSaveBlitzReloadSnap();
  if ((window.scrollY || 0) > 10) window.scrollTo({ top: 0, behavior: "instant" });
  cbtRenderBlitzScreen();
}

function cbtBlitzNext() {
  if (!cbtBlitzActive || !cbtBlitzRun) return;
  if (cbtBlitzRun.qIdx < cbtBlitzRun.questions.length - 1) {
    cbtBlitzRun.qIdx++;
    cbtSaveBlitzReloadSnap();
    window.scrollTo({ top: 0, behavior: "instant" });
    cbtRenderBlitzScreen();
  } else {
    cbtFinishDailyBlitz(false);
  }
}

function cbtBlitzToggleStar(qIdx, btnEl = null) {
  if (!cbtBlitzActive || !cbtBlitzRun || !cbtBlitzRun.questions[qIdx]) return;
  const q = cbtBlitzRun.questions[qIdx];
  if (!q.starKey || typeof cbtToggleQuestionStar !== "function") return;
  const nextVal = cbtToggleQuestionStar(q.starKey, q.examMarked);
  const targetBtn = btnEl || document.getElementById(`cbt-blitz-star-${qIdx}`);
  if (targetBtn) {
    targetBtn.classList.toggle("active", nextVal);
    const isFullLabel = targetBtn.dataset.fullLabel === "1";
    targetBtn.textContent = nextVal ? "★ Starred" : (isFullLabel ? "☆ Star" : "☆ Star");
  }
  if (typeof showToast === "function") {
    showToast(nextVal ? "★ Saved to Star Vault" : "☆ Removed from Star Vault");
  }
}

function cbtExitDailyBlitz(fromBackConfirm = false) {
  if (typeof cbtCloudSyncFlushNow === "function") cbtCloudSyncFlushNow();
  cbtStopBlitzMode();
  if (typeof setExamChrome === "function") setExamChrome(false);

  if (fromBackConfirm) {
    const targetRoute =
      typeof cbtNavStack !== "undefined" && Array.isArray(cbtNavStack) && cbtNavStack[cbtNavIdx]
        ? cbtNavStack[cbtNavIdx]
        : { type: "tab", tab: activeTab || "stats" };
    if (typeof cbtPersistSessionRoute === "function") cbtPersistSessionRoute(targetRoute);
    if (typeof cbtPersistNavStack === "function") cbtPersistNavStack();
    if (typeof cbtRestoreRouteFast === "function") {
      cbtRestoreRouteFast(targetRoute);
    } else if (typeof switchTab === "function") {
      switchTab(targetRoute.tab || activeTab || "stats");
    }
    return;
  }

  if (typeof cbtNavIdx === "number" && cbtNavIdx > 0 && typeof cbtNavStack !== "undefined" && cbtNavStack[cbtNavIdx - 1]) {
    cbtNavIdx--;
    cbtNavStack = cbtNavStack.slice(0, cbtNavIdx + 1);
    const prevRoute = cbtNavStack[cbtNavIdx];
    if (typeof cbtIgnoreNextPop === "number") cbtIgnoreNextPop++;
    try { window.history.back(); } catch (_) {}
    if (typeof cbtPersistSessionRoute === "function") cbtPersistSessionRoute(prevRoute);
    if (typeof cbtPersistNavStack === "function") cbtPersistNavStack();
    if (typeof cbtRestoreRouteFast === "function") {
      cbtRestoreRouteFast(prevRoute);
      return;
    }
  }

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
  try { sessionStorage.removeItem("cbt_blitz_reload_v1"); } catch (_) {}

  // Save Smart Blitz session history to Firebase Cloud Sync (1 single write)
  if (typeof cbtCloudSyncGet === "function" && typeof cbtCloudSyncSave === "function") {
    const syncObj = cbtCloudSyncGet();
    const prevB = (syncObj && syncObj.blitz) || { sessionNo: 0, history: {}, chapCounts: {} };
    const nextSessionNo = (Number(prevB.sessionNo) || 0) + 1;
    const nextHist = { ...(prevB.history || {}) };
    const nextChaps = { ...(prevB.chapCounts || {}) };
    const nowMs = Date.now();

    cbtBlitzRun.questions.forEach((q) => {
      const ch = cbtBlitzRun.answers[q.id];
      const prevH = nextHist[q.qKey] || { count: 0, wrong: 0, lastSession: 0, lastAt: 0 };
      let nextWrong = Number(prevH.wrong) || 0;
      if (ch && ch !== q.correct) nextWrong++;
      else if (ch && ch === q.correct && nextWrong > 0) nextWrong--;

      nextHist[q.qKey] = {
        count: (Number(prevH.count) || 0) + 1,
        wrong: nextWrong,
        lastSession: nextSessionNo,
        lastAt: nowMs
      };
      if (q.chapKey) {
        nextChaps[q.chapKey] = (Number(nextChaps[q.chapKey]) || 0) + 1;
      }
    });

    cbtCloudSyncSave({
      blitz: { sessionNo: nextSessionNo, history: nextHist, chapCounts: nextChaps }
    }, true);
  }

  if (typeof recordDailyPracticeProgress === "function" && attempted > 0) {
    recordDailyPracticeProgress(attempted);
  }

  setExamChrome(false);
  if (typeof haptic === "function") haptic(22);
  if (typeof showToast === "function") {
    showToast(isAuto ? "⏱ Time up! Blitz complete." : `⚡ Blitz Done! +${attempted} Qs added to your daily streak.`, "success");
  }
  cbtRenderBlitzScreen();
}

function cbtBlitzBuildCardHtml(qIdx, isPreview = false) {
  if (!cbtBlitzRun || !cbtBlitzRun.questions[qIdx]) return "";
  const q = cbtBlitzRun.questions[qIdx];
  const total = cbtBlitzRun.questions.length;
  const sel = cbtBlitzRun.answers[q.id] || null;
  const optsHtml = ["A", "B", "C", "D"]
    .map(
      (k) => `
      <button type="button" class="option-btn ${sel === k ? "selected" : ""}" onclick="cbtBlitzSelectAnswer('${q.id}', '${k}')">
        <span class="opt-key">${k}</span>
        <span class="opt-text">${esc(q.options[k])}</span>
      </button>`
    )
    .join("");
  const isStBlitz = q.starKey && typeof cbtIsQuestionStarred === "function"
    ? cbtIsQuestionStarred(q.starKey, q.examMarked)
    : Boolean(q.examMarked);
  return `
    <div class="card">
      <div class="q-topbar">
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
          <span class="q-num-badge">Q ${qIdx + 1} of ${total}</span>
          ${
            q.blitzKind === "weak"
              ? `<span class="badge cbt-blitz-badge-weak">🔥 Weak</span>`
              : q.blitzKind === "repeat"
              ? `<span class="badge cbt-blitz-badge-repeat">🔁 Repeat</span>`
              : `<span class="badge cbt-blitz-badge-new">🆕 New</span>`
          }
          ${q.tag ? `<span class="badge badge-completed">${esc(q.tag)}</span>` : ""}
        </div>
        <button type="button" ${isPreview ? "" : `id="cbt-blitz-star-${qIdx}"`} data-full-label="1" class="mark-toggle ${isStBlitz ? "active" : ""}" onclick="cbtBlitzToggleStar(${qIdx}, this)">${isStBlitz ? "★ Starred" : "☆ Star"}</button>
      </div>
      <div class="q-text" data-cbt-fmt="1">${cbtFormatQuestionHtml(q.text)}</div>
      ${optsHtml}
    </div>`;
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
        const isStarRev = q.starKey && typeof cbtIsQuestionStarred === "function"
          ? cbtIsQuestionStarred(q.starKey, q.examMarked)
          : Boolean(q.examMarked);
        return `
          <div class="card" style="padding:13px;">
            <div class="card-header" style="margin-bottom:6px;align-items:center;">
              <span class="q-num-badge">Q${idx + 1}</span>
              <div style="display:flex;align-items:center;gap:6px;">
                <button type="button" id="cbt-blitz-star-${idx}" class="mark-toggle cbt-star-pill ${isStarRev ? "active" : ""}" onclick="cbtBlitzToggleStar(${idx}, this)">${isStarRev ? "★ Starred" : "☆ Star"}</button>
                ${badge}
              </div>
            </div>
            <div class="q-text" data-cbt-fmt="1" style="font-size:14.5px;margin-bottom:8px;">${cbtFormatQuestionHtml(q.text)}</div>
            <div class="vault-ans-box">
              <div><b>✓ Correct Answer (${q.correct}):</b> ${esc(q.options[q.correct])}</div>
              ${q.explanation ? `<div class="cbt-vault-exp-wrap">${cbtFormatExpHtml(q.explanation)}</div>` : ""}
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
  const isFirst = cbtBlitzRun.qIdx === 0;
  const isLast = cbtBlitzRun.qIdx === total - 1;
  const blitzCardHtml = cbtBlitzBuildCardHtml(cbtBlitzRun.qIdx);

  const blitzFooterHtml = `
    <button type="button" class="btn btn-sm btn-outline" onclick="cbtBlitzClearAnswer('${q.id}')">Clear</button>
    <button type="button" class="btn btn-sm btn-outline" ${isFirst ? "disabled" : ""} onclick="cbtBlitzPrev()">&larr; Prev</button>
    <div class="exam-footer-right">
      <button type="button" class="btn ${isLast ? "btn-success" : "btn-primary"}" style="flex:1;max-width:210px;" onclick="cbtBlitzNext()">
        ${isLast ? "Finish Blitz ✓" : "Save & Next &rarr;"}
      </button>
    </div>`;

  const existingStage = document.getElementById("cbt-blitz-stage");
  const existingFooter = document.getElementById("cbt-blitz-footer");
  if (existingStage && existingFooter) {
    existingStage.innerHTML = blitzCardHtml;
    existingFooter.innerHTML = blitzFooterHtml;
    const fill = view.querySelector(".exam-progress-fill");
    if (fill) fill.style.width = `${pct}%`;
    const metaEl = view.querySelector(".exam-sub-meta");
    if (metaEl) metaEl.textContent = `6 Min Sprint • ${done}/${total} Solved`;
    return;
  }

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
        <div id="cbt-blitz-stage" class="cbt-card-stage">${blitzCardHtml}</div>
      </div>

      <div id="cbt-blitz-footer" class="exam-footer">${blitzFooterHtml}</div>
    </div>`;
}

/* =========================================================
   5. NON-INVASIVE HOOKS INTO EXISTING SCREENS
========================================================= */
function cbtExBindHooks() {
  cbtExInjectTopbarControls();

  // Route AI Paid Mode preference to Firebase Cloud Sync (clean localStorage!)
  if (typeof window.cbtIsPaidAiMode === "function" && !window.cbtIsPaidAiMode.__cbtCloudSynced) {
    window.cbtIsPaidAiMode = function () {
      return Boolean(typeof cbtCloudSyncGet === "function" && currentUser && (cbtCloudSyncGet() || {}).paidAiMode);
    };
    window.cbtIsPaidAiMode.__cbtCloudSynced = true;
  }
  if (typeof window.cbtSetPaidAiMode === "function" && !window.cbtSetPaidAiMode.__cbtCloudSynced) {
    const origSetPaid = window.cbtSetPaidAiMode;
    window.cbtSetPaidAiMode = function (enabled) {
      const on = Boolean(enabled);
      if (typeof cbtCloudSyncSave === "function" && currentUser) {
        cbtCloudSyncSave({ paidAiMode: on }, true);
      }
      if (typeof origSetPaid === "function") {
        // Reset model caches cleanly without polluting localStorage
        try {
          if (typeof aiLiveModelsCache !== "undefined") aiLiveModelsCache = { key: "", tier1: [], judge: [], tier2: [], searchFree: [] };
          if (typeof aiLiveModelsByKey !== "undefined") aiLiveModelsByKey = {};
          if (typeof aiKeyModelSupport !== "undefined") aiKeyModelSupport = {};
          if (typeof aiLastGoodMainModel !== "undefined") aiLastGoodMainModel = "";
          if (typeof aiModelKeyCooldown !== "undefined") aiModelKeyCooldown = {};
          if (typeof aiModelKeyDailyDead !== "undefined") aiModelKeyDailyDead = {};
          if (typeof aiNoSearchModels !== "undefined") aiNoSearchModels = {};
        } catch (_) {}
      }
    };
    window.cbtSetPaidAiMode.__cbtCloudSynced = true;
  }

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

  // Stop Blitz, Direct Quick Practice & Universal Viewer cleanly on tab switch or global timer stop
  if (typeof window.stopAllTimers === "function" && !window.stopAllTimers.__cbtExWrapped) {
    const orig = window.stopAllTimers;
    window.stopAllTimers = function (...args) {
      const wasOverlayExam = cbtBlitzActive || cbtTbActive || cbtUvActive;
      if (typeof cbtFinishPendingSwipeNow === "function") cbtFinishPendingSwipeNow();
      cbtStopBlitzMode();
      cbtTbActive = false;
      if (cbtUvActive) {
        cbtUvFlushCloudIfNeeded();
        cbtUvActive = false;
        cbtUvState = null;
      }
      if (wasOverlayExam && typeof setExamChrome === "function") setExamChrome(false);
      return orig.apply(this, args);
    };
    window.stopAllTimers.__cbtExWrapped = true;
  }

  // Rename "Palette" -> "▦ All Qs" + Format statements/match tables across all exam & review screens
  ["renderExamScreen", "renderPyqExamScreen", "renderPersonalExamScreen"].forEach((fnName) => {
    if (typeof window[fnName] === "function" && !window[fnName].__cbtPalRenamed) {
      const orig = window[fnName];
      window[fnName] = function (...args) {
        const res = orig.apply(this, args);
        cbtExRenamePaletteButtons();
        cbtEnhanceQuestionNodes(document.getElementById("main-view"));
        return res;
      };
      window[fnName].__cbtPalRenamed = true;
    }
  });

  ["renderPyqReadMode", "renderRevisionQuiz", "renderVaultFlashcardScreen"].forEach((fnName) => {
    if (typeof window[fnName] === "function" && !window[fnName].__cbtQFmtWrapped) {
      const orig = window[fnName];
      window[fnName] = function (...args) {
        const res = orig.apply(this, args);
        cbtEnhanceQuestionNodes(document.getElementById("main-view"));
        return res;
      };
      window[fnName].__cbtQFmtWrapped = true;
    }
  });



  cbtExInitSmartSwipe();
}

// Capture-phase Back-Button Protection for Daily 10-Q Blitz (Synced with app.js router)
let cbtBlitzBackConfirmOpen = false;

function cbtBlitzResumeFromBackConfirm() {
  cbtBlitzBackConfirmOpen = false;
  if (typeof cbtOrigCloseModal === "function") cbtOrigCloseModal();
  else if (typeof closeModal === "function") closeModal();
  if (typeof cbtSyncBodyModalLock === "function") cbtSyncBodyModalLock();
  const blitzRoute = { type: "blitz", scrollY: 0 };
  if (typeof cbtNavIdx === "number" && typeof cbtNavStack !== "undefined" && Array.isArray(cbtNavStack)) {
    cbtNavIdx++;
    cbtNavStack = cbtNavStack.slice(0, cbtNavIdx);
    cbtNavStack.push(blitzRoute);
    try {
      window.history.pushState({ cbtNav: true, idx: cbtNavIdx, route: blitzRoute }, "", `#s${cbtNavIdx}`);
    } catch (_) {}
    if (typeof cbtPersistNavStack === "function") cbtPersistNavStack();
    if (typeof cbtPersistSessionRoute === "function") cbtPersistSessionRoute(blitzRoute);
  }
}

function cbtBlitzConfirmExitFromBack() {
  cbtBlitzBackConfirmOpen = false;
  if (typeof cbtOrigCloseModal === "function") cbtOrigCloseModal();
  else if (typeof closeModal === "function") closeModal();
  if (typeof cbtSyncBodyModalLock === "function") cbtSyncBodyModalLock();
  cbtExitDailyBlitz(true);
}

window.addEventListener(
  "popstate",
  (ev) => {
    if (!cbtBlitzActive || !cbtBlitzRun) return;
    if (typeof cbtIgnoreNextPop === "number" && cbtIgnoreNextPop > 0) return;
    const modOv = document.getElementById("modal-overlay");
    if (modOv && !modOv.classList.contains("hidden")) {
      if (cbtBlitzBackConfirmOpen) {
        ev.stopImmediatePropagation();
        const st2 = ev.state;
        if (typeof cbtNavIdx === "number" && typeof cbtNavStack !== "undefined" && Array.isArray(cbtNavStack)) {
          if (st2 && st2.cbtNav && typeof st2.idx === "number") {
            cbtNavIdx = st2.idx;
            cbtNavStack = cbtNavStack.slice(0, cbtNavIdx + 1);
            if (st2.route) cbtNavStack[cbtNavIdx] = st2.route;
          } else if (cbtNavIdx > 0) {
            cbtNavIdx--;
            cbtNavStack = cbtNavStack.slice(0, cbtNavIdx + 1);
          }
        }
        cbtBlitzConfirmExitFromBack();
      }
      return;
    }
    if (!cbtBlitzRun.finished) {
      ev.stopImmediatePropagation();
      const st = ev.state;
      if (typeof cbtNavIdx === "number" && typeof cbtNavStack !== "undefined" && Array.isArray(cbtNavStack)) {
        if (st && st.cbtNav && typeof st.idx === "number") {
          cbtNavIdx = st.idx;
          cbtNavStack = cbtNavStack.slice(0, cbtNavIdx + 1);
          if (st.route) cbtNavStack[cbtNavIdx] = st.route;
        } else if (cbtNavIdx > 0) {
          cbtNavIdx--;
          cbtNavStack = cbtNavStack.slice(0, cbtNavIdx + 1);
        }
      }
      cbtBlitzBackConfirmOpen = true;
      const openFn = typeof cbtOrigOpenModal === "function" ? cbtOrigOpenModal : openModal;
      if (typeof openFn === "function") {
        openFn(
          "⚡ Daily Blitz in Progress",
          `<p class="muted" style="margin-bottom:14px;">Exit Daily 10-Q Blitz without finishing?</p>
           <div class="btn-row">
             <button type="button" class="btn btn-primary" style="flex:1;" onclick="cbtBlitzResumeFromBackConfirm()">Continue Blitz</button>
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


/* =========================================================
   6. CLEAN "▦ All Qs" LABEL (NO HORIZONTAL STRIP IN LIVE EXAM)
========================================================= */
function cbtExRenamePaletteButtons() {
  const btns = document.querySelectorAll("#main-view .exam-right-controls .btn-glass");
  btns.forEach((b) => {
    if (b.textContent.trim() === "Palette") {
      b.textContent = "▦ All Qs";
      b.title = "Open Question Map";
    }
  });
}

/* =========================================================
   7. DIRECT-TAP QUICK PRACTICE EXPERIENCE (ATTEMPTED PYQ CARDS)
   - Tap directly on any completed PYQ Chapter / Full Mock card
   - Top horizontal ROUND numbers: Right = Green, Wrong = Red, Skip = Normal
   - All 4 options start BLANK -> 1 tap shows Right/Wrong + Short Line
   - 0% impact on official exam score, attempts, or My Stats
========================================================= */
let cbtTbActive = false;
let cbtTbState = {
  pyqId: "",
  title: "",
  backType: "chapter", // 'chapter' | 'full'
  backKey: "",
  items: [],
  idx: 0,
  localPicks: {} // qId -> 'A'|'B'|'C'|'D' (local only, never saved to cloud)
};

function cbtTbScrollChipIntoView(barEl, smooth = false) {
  if (!barEl) return;
  requestAnimationFrame(() => {
    const activeChip = barEl.querySelector(".cbt-qchip.is-current");
    if (!activeChip) return;
    const targetLeft = Math.max(0, activeChip.offsetLeft - barEl.clientWidth / 2 + activeChip.clientWidth / 2);
    if (Math.abs(barEl.scrollLeft - targetLeft) < 6) return;
    if (smooth && typeof barEl.scrollTo === "function") {
      try {
        barEl.scrollTo({ left: targetLeft, behavior: "smooth" });
        return;
      } catch (_) {}
    }
    barEl.scrollLeft = targetLeft;
  });
}

let cbtDeskDragState = { el: null, startX: 0, startScroll: 0, didDrag: false, globalBound: false };

function cbtTbBindDesktopStripScroll(barEl) {
  if (!barEl || barEl.__cbtDeskScrollBound) return;
  barEl.__cbtDeskScrollBound = true;

  // Bind global mousemove/mouseup once (zero listener leaks across renders)
  if (!cbtDeskDragState.globalBound) {
    cbtDeskDragState.globalBound = true;
    window.addEventListener("mousemove", (ev) => {
      const el = cbtDeskDragState.el;
      if (!el) return;
      const dx = ev.clientX - cbtDeskDragState.startX;
      if (Math.abs(dx) > 5) cbtDeskDragState.didDrag = true;
      el.scrollLeft = cbtDeskDragState.startScroll - dx;
    });
    window.addEventListener("mouseup", () => {
      const el = cbtDeskDragState.el;
      if (!el) return;
      el.classList.remove("is-dragging");
      cbtDeskDragState.el = null;
      if (cbtDeskDragState.didDrag) {
        setTimeout(() => { cbtDeskDragState.didDrag = false; }, 0);
      }
    });
  }

  // 1. Mouse wheel vertical scroll -> smooth horizontal scroll on PC
  barEl.addEventListener(
    "wheel",
    (ev) => {
      if (barEl.scrollWidth <= barEl.clientWidth) return;
      if (Math.abs(ev.deltaY) >= Math.abs(ev.deltaX) && ev.deltaY !== 0) {
        ev.preventDefault();
        barEl.scrollLeft += ev.deltaY;
      }
    },
    { passive: false }
  );

  // 2. Mouse click-and-drag horizontal scroll on PC (with click protection)
  barEl.addEventListener("mousedown", (ev) => {
    if (ev.button !== 0 || barEl.scrollWidth <= barEl.clientWidth) return;
    cbtDeskDragState.el = barEl;
    cbtDeskDragState.didDrag = false;
    cbtDeskDragState.startX = ev.clientX;
    cbtDeskDragState.startScroll = barEl.scrollLeft;
    barEl.classList.add("is-dragging");
  });

  barEl.addEventListener(
    "click",
    (ev) => {
      if (cbtDeskDragState.didDrag) {
        ev.preventDefault();
        ev.stopPropagation();
        cbtDeskDragState.didDrag = false;
      }
    },
    true
  );
}

function cbtTbBindAttemptedPyqCards() {
  const view = document.getElementById("main-view");
  if (!view) return;

  const cards = view.querySelectorAll(".card.perf-card");
  cards.forEach((card) => {
    if (card.__cbtTbBound) return;
    const analysisBtn = card.querySelector('button[onclick^="openPyqReview("]');
    if (!analysisBtn) return;

    const m = String(analysisBtn.getAttribute("onclick") || "").match(/openPyqReview\('([^']+)'\)/);
    if (!m || !m[1]) return;
    const pyqId = m[1];

    card.__cbtTbBound = true;
    card.classList.add("cbt-tb-tap-card");
    card.addEventListener("click", (ev) => {
      if (ev.target && ev.target.closest && ev.target.closest("button, a, input, select, textarea")) {
        return;
      }
      cbtOpenPyqDirectPractice(pyqId);
    });
  });
}

async function cbtOpenPyqDirectPractice(pyqId, restoreOpts = null) {
  if (!currentUser || !pyqId) return;
  if (typeof haptic === "function") haptic(12);

  const needNetwork =
    (typeof pyqIndexCache === "undefined" || !pyqIndexCache || pyqIndexCache.uid !== currentUser.id) ||
    !(typeof pyqBankCache !== "undefined" && Object.prototype.hasOwnProperty.call(pyqBankCache, pyqId));
  if (needNetwork) setLoading(true, "Loading questions...");
  try {
    const forceFresh = Boolean(restoreOpts && restoreOpts.forceFresh);
    if (typeof loadPyqIndex === "function") await loadPyqIndex(forceFresh);
    const meta = typeof pyqIndexCache !== "undefined" && pyqIndexCache.metas.find((m) => m.id === pyqId);
    const attDoc = typeof pyqIndexCache !== "undefined" && pyqIndexCache.attempts[pyqId];
    if (!meta || !attDoc || !attDoc.lastAttempt) {
      showToast("Attempt this chapter exam first.", "warn");
      return;
    }

    const rawQs = typeof fetchPyqQuestions === "function" ? await fetchPyqQuestions(pyqId, forceFresh) : [];
    const questions =
      typeof getOrderedPyqQuestions === "function"
        ? getOrderedPyqQuestions(meta, rawQs)
        : rawQs;

    if (!questions.length) {
      showToast("Could not load questions.", "warn");
      return;
    }

    const answers = attDoc.lastAttempt.answers || {};
    const marked = attDoc.lastAttempt.marked || {};

    const items = questions.map((q, idx) => {
      const origChosen = answers[q.id] || null;
      const origStatus = !origChosen ? "skipped" : origChosen === q.correct ? "right" : "wrong";
      const sk = `pyq_${pyqId}_${q.id}`;
      const exMk = Boolean(marked[q.id]);
      const effStar = typeof cbtIsQuestionStarred === "function" ? cbtIsQuestionStarred(sk, exMk) : exMk;
      return {
        qNum: idx + 1,
        starKey: sk,
        examMarked: exMk,
        q,
        origStatus,
        isStar: effStar,
        metaLabel: q.section || q.examTag || ""
      };
    });

    cbtTbActive = true;
    cbtTbState = {
      pyqId,
      title: meta.title || "Practice",
      backType: meta.type === "full" ? "full" : "chapter",
      backKey: meta.type === "full" ? (typeof pyqCurrentFullFilter !== "undefined" ? pyqCurrentFullFilter : meta.examType || "all") : (meta.subject || (typeof pyqCurrentSubject !== "undefined" ? pyqCurrentSubject : "")),
      items,
      idx: restoreOpts ? Math.max(0, Math.min(Number(restoreOpts.idx) || 0, items.length - 1)) : 0,
      localPicks: restoreOpts && restoreOpts.localPicks && typeof restoreOpts.localPicks === "object" ? { ...restoreOpts.localPicks } : {}
    };

    const tbFromRefresh = Boolean(restoreOpts && restoreOpts.fromRefresh);
    const alreadyTbState = Boolean(window.history.state && window.history.state.cbtTbDirect);
    if (!alreadyTbState) {
      if (tbFromRefresh) {
        if (typeof cbtDirectOverlayNeedsRearm !== "undefined") cbtDirectOverlayNeedsRearm = { kind: "tb", pyqId };
      } else {
        try {
          window.history.pushState({ cbtTbDirect: true, pyqId }, "", `#tb_${pyqId}`);
        } catch (_) {}
      }
    }

    if (typeof setExamChrome === "function") setExamChrome(true);
    window.scrollTo({ top: 0, behavior: "instant" });
    cbtTbRenderDirectScreen();
  } catch (err) {
    console.error(err);
    showToast("Failed to load. Please try again.", "warn");
  } finally {
    if (needNetwork) setLoading(false);
  }
}

function cbtClosePyqDirectPractice(fromPopstate = false) {
  if (!cbtTbActive) return;
  const backType = cbtTbState.backType;
  const backKey = cbtTbState.backKey;
  cbtTbActive = false;
  if (typeof setExamChrome === "function") setExamChrome(false);

  if (!fromPopstate && window.history.state && window.history.state.cbtTbDirect) {
    try {
      if (typeof cbtIgnoreNextPop === "number") cbtIgnoreNextPop++;
      window.history.back();
    } catch (_) {}
  }

  window.scrollTo({ top: 0, behavior: "instant" });
  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("history");
  if (backType === "full" && typeof renderPyqFullMocksList === "function") {
    if (typeof pyqViewActive !== "undefined") pyqViewActive = true;
    if (typeof pyqCurrentFullFilter !== "undefined" && backKey) pyqCurrentFullFilter = backKey;
    renderPyqFullMocksList();
  } else if (typeof renderPyqSubjectChapterList === "function") {
    if (typeof pyqViewActive !== "undefined") pyqViewActive = true;
    if (typeof pyqCurrentSubject !== "undefined" && backKey) pyqCurrentSubject = backKey;
    renderPyqSubjectChapterList();
  } else if (typeof switchTab === "function") {
    switchTab("history");
  }
  if (typeof cbtPersistSessionRoute === "function" && typeof cbtGetCurrentRenderedRoute === "function") {
    cbtPersistSessionRoute(cbtGetCurrentRenderedRoute());
  }
}

function cbtTbJumpTo(idx) {
  if (!cbtTbActive || !cbtTbState.items.length) return;
  if (idx < 0 || idx >= cbtTbState.items.length) return;
  if (typeof haptic === "function") haptic(8);
  cbtTbState.idx = idx;
  cbtTbRenderDirectScreen();
}

function cbtTbPrev() {
  if (!cbtTbActive || cbtTbState.idx <= 0) return;
  cbtTbState.idx--;
  if ((window.scrollY || 0) > 10) window.scrollTo({ top: 0, behavior: "instant" });
  cbtTbRenderDirectScreen();
}

function cbtTbNext() {
  if (!cbtTbActive || cbtTbState.idx >= cbtTbState.items.length - 1) return;
  cbtTbState.idx++;
  if ((window.scrollY || 0) > 10) window.scrollTo({ top: 0, behavior: "instant" });
  cbtTbRenderDirectScreen();
}

function cbtTbToggleCurrentStar(btnEl = null) {
  if (!cbtTbActive || !cbtTbState.items.length) return;
  const item = cbtTbState.items[cbtTbState.idx];
  if (!item || !item.starKey || typeof cbtToggleQuestionStar !== "function") return;
  const nextVal = cbtToggleQuestionStar(item.starKey, Boolean(item.examMarked));
  item.isStar = nextVal;
  if (btnEl) {
    btnEl.classList.toggle("active", nextVal);
    btnEl.textContent = nextVal ? "★ Starred" : "☆ Star";
  }
  if (typeof showToast === "function") {
    showToast(nextVal ? "★ Saved to Star Vault" : "☆ Removed from Star Vault");
  }
}

function cbtTbPickOption(qId, opt) {
  if (!cbtTbActive || !qId) return;
  if (cbtTbState.localPicks[qId]) return;
  if (typeof haptic === "function") haptic(12);
  cbtTbState.localPicks[qId] = opt;

  const item = cbtTbState.items[cbtTbState.idx];
  const card = document.querySelector("#main-view .cbt-tb-card");
  if (!item || !item.q || item.q.id !== qId || !card) {
    cbtTbRenderDirectScreen();
    return;
  }

  const q = item.q;
  card.querySelectorAll(".option-btn").forEach((btn) => {
    const kEl = btn.querySelector(".opt-key");
    const k = kEl ? kEl.textContent.trim() : "";
    btn.classList.remove("opt-correct", "opt-wrong", "selected");
    if (k === q.correct) btn.classList.add("opt-correct");
    else if (k === opt && opt !== q.correct) btn.classList.add("opt-wrong");
  });

  const expText = q.explanation ? String(q.explanation).trim() : "";
  if (expText && !card.querySelector(".cbt-tb-exp")) {
    const navRow = card.querySelector(".cbt-tb-nav-row");
    const expDiv = document.createElement("div");
    expDiv.className = "exp-box cbt-tb-exp";
    expDiv.innerHTML = cbtFormatExpHtml(expText);
    if (navRow && navRow.parentNode) navRow.parentNode.insertBefore(expDiv, navRow);
    else card.appendChild(expDiv);
  }
}

function cbtTbBuildCardHtml(idx) {
  if (!cbtTbState || !cbtTbState.items[idx]) return "";
  const item = cbtTbState.items[idx];
  const q = item.q;
  const picked = cbtTbState.localPicks[q.id] || null;
  const recPill =
    item.origStatus === "right"
      ? `<span class="cbt-tb-record-pill rec-right">✓ Exam: Right</span>`
      : item.origStatus === "wrong"
      ? `<span class="cbt-tb-record-pill rec-wrong">✕ Exam: Wrong</span>`
      : `<span class="cbt-tb-record-pill rec-skip">⏭ Exam: Skip</span>`;
  const optsHtml = ["A", "B", "C", "D"]
    .map((k) => {
      let cls = "option-btn";
      if (picked) {
        if (k === q.correct) cls += " opt-correct";
        else if (k === picked && picked !== q.correct) cls += " opt-wrong";
      }
      return `<button type="button" class="${cls}" onclick="cbtTbPickOption('${q.id}', '${k}')">
        <span class="opt-key">${k}</span>
        <span class="opt-text">${esc(q.options[k])}</span>
      </button>`;
    })
    .join("");
  const expText = q.explanation ? String(q.explanation).trim() : "";
  const feedbackHtml = picked && expText
    ? `<div class="exp-box cbt-tb-exp">${cbtFormatExpHtml(expText)}</div>`
    : "";
  const isSt = item.starKey && typeof cbtIsQuestionStarred === "function"
    ? cbtIsQuestionStarred(item.starKey, Boolean(item.examMarked))
    : Boolean(item.isStar);
  item.isStar = isSt;
  return `
    <div class="card cbt-tb-card">
      <div class="card-header cbt-tb-card-head">
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0;flex:1 1 auto;">
          <span class="q-num-badge">Q${item.qNum}</span>
          ${item.metaLabel ? `<span class="badge badge-completed">${esc(item.metaLabel)}</span>` : ""}
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
          <button type="button" class="mark-toggle cbt-star-pill ${isSt ? "active" : ""}" onclick="cbtTbToggleCurrentStar(this)">${isSt ? "★ Starred" : "☆ Star"}</button>
          ${recPill}
        </div>
      </div>

      <div class="q-text cbt-tb-qtext" data-cbt-fmt="1">${cbtFormatQuestionHtml(q.text)}</div>
      ${optsHtml}
      ${feedbackHtml}
    </div>`;
}

function cbtTbRenderDirectScreen() {
  if (!cbtTbActive || !cbtTbState.items.length) return;
  const view = document.getElementById("main-view");
  if (!view) return;

  if (typeof setExamChrome === "function") setExamChrome(true);

  const item = cbtTbState.items[cbtTbState.idx] || cbtTbState.items[0];
  const total = cbtTbState.items.length;
  const isFirst = cbtTbState.idx === 0;
  const isLast = cbtTbState.idx === total - 1;
  const cardHtml = cbtTbBuildCardHtml(cbtTbState.idx);

  const footerHtml = `
    <button type="button" class="btn btn-outline" ${isFirst ? "disabled" : ""} onclick="cbtTbPrev()">&larr; Prev</button>
    <button type="button" class="btn btn-primary" ${isLast ? "disabled" : ""} onclick="cbtTbNext()">Next &rarr;</button>`;

  const existingStage = document.getElementById("cbt-tb-stage");
  const existingStrip = document.getElementById("cbt-tb-strip");
  const existingFooter = document.getElementById("cbt-tb-footer");
  if (existingStage && existingStrip && existingFooter && existingStage.dataset.pyqId === cbtTbState.pyqId) {
    existingStage.innerHTML = cardHtml;
    existingFooter.innerHTML = footerHtml;
    const countEl = document.getElementById("cbt-tb-top-count");
    if (countEl) countEl.textContent = `Q ${item.qNum}/${total}`;
    const prevCur = existingStrip.querySelector(".cbt-qchip.is-current");
    if (prevCur) prevCur.classList.remove("is-current");
    const nextCur = existingStrip.children[cbtTbState.idx];
    if (nextCur) nextCur.classList.add("is-current");
    cbtTbScrollChipIntoView(existingStrip, true);
    return;
  }

  const stripHtml = cbtTbState.items
    .map((it, i) => {
      const cls = it.origStatus === "right" ? "st-right" : it.origStatus === "wrong" ? "st-wrong" : "";
      const cur = i === cbtTbState.idx ? "is-current" : "";
      return `<button type="button" class="cbt-qchip ${cls} ${cur}" onclick="cbtTbJumpTo(${i})">${it.qNum}</button>`;
    })
    .join("");

  view.innerHTML = `
    <div class="exam-header">
      <div class="exam-head-left">
        <button type="button" class="btn btn-sm btn-glass" onclick="cbtClosePyqDirectPractice(false)">&larr; Back</button>
        <div class="exam-title-wrap">
          <div class="exam-sub-name">${esc(cbtTbState.title)}</div>
          <div class="exam-sub-meta">🎯 Quick Practice • Score Safe</div>
        </div>
      </div>
      <div class="exam-right-controls">
        <span id="cbt-tb-top-count" class="timer-pill">Q ${item.qNum}/${total}</span>
      </div>
    </div>

    <div class="cbt-uv-strip-wrap">
      <div id="cbt-tb-strip" class="cbt-qstrip-bar">${stripHtml}</div>
    </div>

    <div class="exam-body">
      <div id="cbt-tb-stage" class="cbt-card-stage" data-pyq-id="${esc(cbtTbState.pyqId)}">${cardHtml}</div>
    </div>

    <div id="cbt-tb-footer" class="exam-footer exam-footer-2">${footerHtml}</div>`;

  const tbStripEl = document.getElementById("cbt-tb-strip");
  cbtTbScrollChipIntoView(tbStripEl, false);
  cbtTbBindDesktopStripScroll(tbStripEl);
}

/* =========================================================
   8. UNIVERSAL NATIVE-FEEL QUESTION SLIDER (ALL 7 EXAM MODES)
   - Zero page/card layout break (never drags card off margins!)
   - Effortless light-touch swipe (30px or fast 20px flick)
   - Non-passive horizontal lock prevents diagonal scroll fight
   - Silky 2-phase slide-out -> synchronous slide-in (0 flash!)
   - Stray-click guard prevents accidental option tap on swipe
========================================================= */
let cbtSwipeState = {
  active: false,
  horizontalLocked: false,
  verticalLocked: false,
  startX: 0,
  startY: 0,
  lastDx: 0,
  lastDy: 0,
  lastMoveX: 0,
  lastMoveTime: 0,
  vx: 0,
  visualDx: 0,
  startTime: 0,
  target: null,
  stageEl: null,
  neighborEl: null,
  neighborDir: null,
  stride: 360,
  prevStageMinH: ""
};
let cbtSwipeAnimating = false;
let cbtSwipeSuppressClickUntil = 0;
let cbtSwipeDragRaf = 0;
let cbtActiveSlideFinish = null;

function cbtFinishPendingSwipeNow() {
  if (cbtSwipeDragRaf) {
    cancelAnimationFrame(cbtSwipeDragRaf);
    cbtSwipeDragRaf = 0;
  }
  if (typeof cbtActiveSlideFinish === "function") {
    const fn = cbtActiveSlideFinish;
    cbtActiveSlideFinish = null;
    try { fn(); } catch (_) {}
  }
  cbtSwipeAnimating = false;
}

function cbtBuildExamCardPreviewHtml(opts) {
  const { qLabel, qSpentSec, rightMetaText, isMarked, examTag, q, selected, hintText } = opts;
  if (!q) return "";
  const optsHtml = ["A", "B", "C", "D"]
    .map(
      (k) => `
      <button type="button" class="option-btn ${selected === k ? "selected" : ""}">
        <span class="opt-key">${k}</span>
        <span class="opt-text">${esc((q.options && q.options[k]) || "")}</span>
      </button>`
    )
    .join("");
  return `
    <div class="card">
      <div class="q-topbar">
        <div>
          <span class="q-num-badge">${qLabel}</span>
          <span class="q-num-badge" style="margin-left:6px;">⏱ ${formatClock(qSpentSec || 0)}</span>
          ${rightMetaText ? `<span class="muted" style="margin-left:8px;font-size:12px;">${esc(rightMetaText)}</span>` : ""}
        </div>
        <button type="button" class="mark-toggle ${isMarked ? "active" : ""}">
          ${isMarked ? "★ Starred" : "☆ Star"}
        </button>
      </div>
      ${examTag ? `<div style="margin-bottom:8px;"><span class="badge badge-completed">${esc(examTag)}</span></div>` : ""}
      <div class="q-text" data-cbt-fmt="1">${cbtFormatQuestionHtml(q.text)}</div>
      ${optsHtml}
      ${hintText ? `<div class="tap-hint">${esc(hintText)}</div>` : ""}
    </div>`;
}

function cbtGetActiveSliderTarget() {
  const mainView = document.getElementById("main-view");
  if (!mainView) return null;

  // 1. Daily 10-Q Blitz
  if (cbtBlitzActive && cbtBlitzRun && !cbtBlitzRun.finished) {
    const total = cbtBlitzRun.questions.length;
    return {
      cardEl: mainView.querySelector("#cbt-blitz-stage > .card") || mainView.querySelector(".exam-body > .card"),
      canPrev: cbtBlitzRun.qIdx > 0,
      canNext: cbtBlitzRun.qIdx < total - 1,
      goPrev: () => cbtBlitzPrev(),
      goNext: () => cbtBlitzNext(),
      getNeighborHtml: (dir) => {
        const nextIdx = cbtBlitzRun.qIdx + (dir === "next" ? 1 : -1);
        return cbtBlitzBuildCardHtml(nextIdx, true);
      }
    };
  }

  // 2. Live Group / Admin Exam
  if (typeof examSubjectId !== "undefined" && examSubjectId && typeof examScreenMode !== "undefined" && (examScreenMode === "runner" || examScreenMode === "filtered")) {
    const isFilt = examScreenMode === "filtered";
    const sub = typeof db !== "undefined" && db.subjects.find((s) => s.id === examSubjectId);
    const attempt = typeof getAttempt === "function" && currentUser ? getAttempt(examSubjectId, currentUser.id) : null;
    const sets = !isFilt && typeof getEligibleSetsForUser === "function" && currentUser ? getEligibleSetsForUser(examSubjectId, currentUser.id) : [];
    const fIdx = !isFilt ? sets.findIndex((x) => x.user.id === examAuthorId) : -1;
    const curLen = fIdx >= 0 ? sets[fIdx].set.questions.length : 0;

    let canPrev = isFilt ? (typeof filteredIdx === "number" && filteredIdx > 0) : !(fIdx <= 0 && examQIndex <= 0);
    let canNext = isFilt ? (typeof filteredQueue !== "undefined" && filteredIdx < filteredQueue.length - 1) : !(fIdx === sets.length - 1 && examQIndex >= curLen - 1);

    return {
      cardEl: mainView.querySelector(".exam-body > .card"),
      canPrev,
      canNext,
      goPrev: () => (isFilt ? (typeof prevReviewQ === "function" && prevReviewQ()) : (typeof prevExamQ === "function" && prevExamQ())),
      goNext: () => (isFilt ? (typeof nextReviewQ === "function" && nextReviewQ()) : (typeof nextExamQ === "function" && nextExamQ())),
      getNeighborHtml: (dir) => {
        if (!sub || !attempt) return "";
        const single = (typeof isSingleTest === "function" && isSingleTest(sub)) || sets.length === 1;
        let q = null, qLabel = "", rightMeta = "";
        if (isFilt) {
          const ni = filteredIdx + (dir === "next" ? 1 : -1);
          const item = filteredQueue[ni];
          if (!item) return "";
          q = item.q;
          const aUser = typeof getUser === "function" ? getUser(item.authorId) : { name: "" };
          qLabel = `${filteredMode === "unattempted" ? "Unattempted" : "★ Starred"} ${ni + 1} / ${filteredQueue.length}`;
          rightMeta = single ? (sub.category || "Test") : `By ${aUser.name}`;
        } else {
          let nf = fIdx, nq = examQIndex + (dir === "next" ? 1 : -1);
          if (nq < 0) { nf--; if (nf < 0) return ""; nq = sets[nf].set.questions.length - 1; }
          else if (nq >= curLen) { nf++; if (nf >= sets.length) return ""; nq = 0; }
          const obj = sets[nf];
          if (!obj || !obj.set.questions[nq]) return "";
          q = obj.set.questions[nq];
          qLabel = `Q ${nq + 1} of ${obj.set.questions.length}`;
          rightMeta = single ? (sub.category || "Test") : `By ${obj.user.name}`;
        }
        return cbtBuildExamCardPreviewHtml({
          qLabel,
          qSpentSec: (attempt.qTimes && attempt.qTimes[q.id]) || 0,
          rightMetaText: rightMeta,
          isMarked: Boolean(attempt.marked && attempt.marked[q.id]),
          q,
          selected: (attempt.answers && attempt.answers[q.id]) || null,
          hintText: single ? "Tip: Tap All Qs above to jump directly to any question number." : "Tip: Tap the active member pill again to open the full question map."
        });
      }
    };
  }

  // 3. PYQ Chapter / Full Mock Exam
  if (typeof pyqActiveMeta !== "undefined" && pyqActiveMeta && typeof pyqRun !== "undefined" && pyqRun && (pyqRun.screenMode === "runner" || pyqRun.screenMode === "filtered")) {
    const isFilt = pyqRun.screenMode === "filtered";
    const curSec = pyqRun.sections && pyqRun.sections[pyqRun.activeSecIdx];
    const isSectional = pyqRun.sections && pyqRun.sections.length > 1;
    let canPrev = isFilt ? pyqRun.filteredIdx > 0 : !(pyqRun.activeSecIdx === 0 && pyqRun.qIdx === 0);
    let canNext = isFilt ? pyqRun.filteredIdx < pyqRun.filteredQueue.length - 1 : !(pyqRun.activeSecIdx === pyqRun.sections.length - 1 && curSec && pyqRun.qIdx >= curSec.questions.length - 1);

    return {
      cardEl: mainView.querySelector(".exam-body > .card"),
      canPrev,
      canNext,
      goPrev: () => typeof pyqPrevQ === "function" && pyqPrevQ(),
      goNext: () => typeof pyqNextQ === "function" && pyqNextQ(),
      getNeighborHtml: (dir) => {
        let q = null, qLabel = "", secName = "";
        if (isFilt) {
          const ni = pyqRun.filteredIdx + (dir === "next" ? 1 : -1);
          const item = pyqRun.filteredQueue[ni];
          if (!item) return "";
          q = item.q;
          secName = item.secName;
          qLabel = `Q${item.globalNum} • ${pyqRun.filteredMode === "unattempted" ? "Skip" : "★ Star"} ${ni + 1}/${pyqRun.filteredQueue.length}`;
        } else {
          let ns = pyqRun.activeSecIdx, nq = pyqRun.qIdx + (dir === "next" ? 1 : -1);
          if (nq < 0) { ns--; if (ns < 0) return ""; nq = pyqRun.sections[ns].questions.length - 1; }
          else if (nq >= curSec.questions.length) { ns++; if (ns >= pyqRun.sections.length) return ""; nq = 0; }
          const sec = pyqRun.sections[ns];
          if (!sec || !sec.questions[nq]) return "";
          q = sec.questions[nq];
          secName = sec.name;
          const totalQ = pyqRun.sections.reduce((acc, s) => acc + s.questions.length, 0);
          const off = typeof getPyqSectionOffset === "function" ? getPyqSectionOffset(ns) : 0;
          qLabel = `Q ${off + nq + 1} of ${totalQ}`;
        }
        return cbtBuildExamCardPreviewHtml({
          qLabel,
          qSpentSec: (pyqRun.qTimes && pyqRun.qTimes[q.id]) || 0,
          rightMetaText: isSectional ? secName : "",
          isMarked: Boolean(pyqRun.marked && pyqRun.marked[q.id]),
          examTag: q.examTag || "",
          q,
          selected: (pyqRun.answers && pyqRun.answers[q.id]) || null,
          hintText: isSectional ? "Tip: Tap any section tab above (Maths / Science / Reasoning / GK) to switch." : "Tip: Tap All Qs above to jump directly to any question number."
        });
      }
    };
  }

  // 4. Personal Self-Quiz Exam
  if (typeof pqActiveQuiz !== "undefined" && pqActiveQuiz && typeof pqRun !== "undefined" && pqRun && (pqRun.screenMode === "runner" || pqRun.screenMode === "filtered")) {
    const isFilt = pqRun.screenMode === "filtered";
    const canPrev = isFilt ? pqRun.filteredIdx > 0 : pqRun.qIdx > 0;
    const canNext = isFilt ? pqRun.filteredIdx < pqRun.filteredQueue.length - 1 : pqRun.qIdx < pqActiveQuiz.questions.length - 1;
    return {
      cardEl: mainView.querySelector(".exam-body > .card"),
      canPrev,
      canNext,
      goPrev: () => typeof pqPrevQ === "function" && pqPrevQ(),
      goNext: () => typeof pqNextQ === "function" && pqNextQ(),
      getNeighborHtml: (dir) => {
        let q = null, qLabel = "";
        if (isFilt) {
          const ni = pqRun.filteredIdx + (dir === "next" ? 1 : -1);
          const item = pqRun.filteredQueue[ni];
          if (!item) return "";
          q = item.q;
          qLabel = `${pqRun.filteredMode === "unattempted" ? "Skip" : "★ Star"} ${ni + 1}/${pqRun.filteredQueue.length}`;
        } else {
          const ni = pqRun.qIdx + (dir === "next" ? 1 : -1);
          q = pqActiveQuiz.questions[ni];
          if (!q) return "";
          qLabel = `Q ${ni + 1} of ${pqActiveQuiz.questions.length}`;
        }
        return cbtBuildExamCardPreviewHtml({
          qLabel,
          qSpentSec: (pqRun.qTimes && pqRun.qTimes[q.id]) || 0,
          isMarked: Boolean(pqRun.marked && pqRun.marked[q.id]),
          q,
          selected: (pqRun.answers && pqRun.answers[q.id]) || null
        });
      }
    };
  }

  // 4B. Universal 1-by-1 Viewer (Solution & Practice Modes)
  if (cbtUvActive && cbtUvState && !cbtUvState.finished) {
    const uvList = cbtUvGetActiveItems();
    if (uvList.length) {
      return {
        cardEl: mainView.querySelector(".cbt-uv-card") || mainView.querySelector(":scope > .card"),
        canPrev: cbtUvState.idx > 0,
        canNext: cbtUvState.idx < uvList.length - 1,
        goPrev: () => cbtUvPrev(),
        goNext: () => cbtUvNext(),
        getNeighborHtml: (dir) => {
          const nextIdx = cbtUvState.idx + (dir === "next" ? 1 : -1);
          return cbtUvBuildCardHtml(nextIdx, true);
        }
      };
    }
  }

  // 5. Direct-Tap Quick Practice
  if (cbtTbActive && cbtTbState.items.length) {
    return {
      cardEl: mainView.querySelector(".cbt-card-stage > .card") || mainView.querySelector(":scope > .card"),
      canPrev: cbtTbState.idx > 0,
      canNext: cbtTbState.idx < cbtTbState.items.length - 1,
      goPrev: () => cbtTbPrev(),
      goNext: () => cbtTbNext(),
      getNeighborHtml: (dir) => {
        const nextIdx = cbtTbState.idx + (dir === "next" ? 1 : -1);
        return cbtTbBuildCardHtml(nextIdx);
      }
    };
  }

  // 6 & 7. Mistake Vault Revision Quiz & Flashcard Flip Mode
  if (typeof revQuizActive !== "undefined" && revQuizActive && typeof revQuizFinished !== "undefined" && !revQuizFinished && Array.isArray(revQuizItems) && revQuizItems.length) {
    const isFlash = typeof revFlashMode !== "undefined" && revFlashMode;
    return {
      cardEl: mainView.querySelector(".exam-body > .card") || mainView.querySelector(":scope > .card"),
      canPrev: revQuizIdx > 0,
      canNext: revQuizIdx < revQuizItems.length - 1,
      goPrev: () => {
        if (isFlash && typeof cbtFlashPrevCard === "function") cbtFlashPrevCard();
        else if (typeof cbtRevQuizPrev === "function") cbtRevQuizPrev();
      },
      goNext: () => {
        if (isFlash && typeof cbtFlashNextCard === "function") cbtFlashNextCard();
        else if (typeof cbtRevQuizNext === "function") cbtRevQuizNext();
      },
      getNeighborHtml: (dir) => {
        const ni = revQuizIdx + (dir === "next" ? 1 : -1);
        const it = revQuizItems[ni];
        if (!it || !it.q) return "";
        if (isFlash) {
          return `<div class="card" style="padding:16px;">
            <div class="q-topbar">
              <span class="q-num-badge">⚡ ${ni + 1}/${revQuizItems.length}</span>
            </div>
            <div class="q-text" data-cbt-fmt="1" style="font-size:16px;line-height:1.55;margin-bottom:6px;">${cbtFormatQuestionHtml(it.q.text)}</div>
            <div style="margin-top:14px;padding:18px 14px;border:1.5px dashed var(--border);border-radius:14px;background:var(--surface-alt);text-align:center;">
              <div style="font-size:12.5px;font-weight:700;color:var(--muted);margin-bottom:8px;">🧠 Recall the correct answer before flipping...</div>
              <span class="btn btn-purple btn-sm">👁 Tap to Flip (Show Answer)</span>
            </div>
          </div>`;
        }
        const chosen = (typeof revQuizAnswers !== "undefined" && revQuizAnswers[it.uidKey]) || null;
        const optsHtml = ["A", "B", "C", "D"]
          .map((k) => {
            let cls = "option-btn";
            if (chosen) {
              if (k === it.q.correct) cls += " opt-correct";
              else if (k === chosen && chosen !== it.q.correct) cls += " opt-wrong";
            }
            return `<button type="button" class="${cls}"><span class="opt-key">${k}</span><span class="opt-text">${esc(it.q.options[k])}</span></button>`;
          })
          .join("");
        return `<div class="card">
          <div class="q-topbar"><span class="q-num-badge">Q ${ni + 1} / ${revQuizItems.length}</span></div>
          <div class="muted" style="font-size:12px;margin-bottom:8px;"><b>${esc(it.subTitle || "")}</b></div>
          <div class="q-text" data-cbt-fmt="1">${cbtFormatQuestionHtml(it.q.text)}</div>
          ${optsHtml}
        </div>`;
      }
    };
  }

  return null;
}

function cbtRemoveNeighborElement() {
  if (cbtSwipeState.neighborEl && cbtSwipeState.neighborEl.parentNode) {
    cbtSwipeState.neighborEl.parentNode.removeChild(cbtSwipeState.neighborEl);
  }
  cbtSwipeState.neighborEl = null;
  cbtSwipeState.neighborDir = null;
}

function cbtMountLiveNeighbor(dir) {
  const t = cbtSwipeState.target;
  const card = t && t.cardEl;
  const stage = card && card.parentElement;
  if (!t || !card || !stage) return null;

  const allowed = dir === "next" ? t.canNext : t.canPrev;
  if (!allowed) {
    cbtRemoveNeighborElement();
    return null;
  }

  if (cbtSwipeState.neighborEl && cbtSwipeState.neighborDir === dir) {
    return cbtSwipeState.neighborEl;
  }

  cbtRemoveNeighborElement();
  if (typeof t.getNeighborHtml !== "function") return null;

  const html = t.getNeighborHtml(dir);
  if (!html) return null;

  const tmp = document.createElement("div");
  tmp.innerHTML = html.trim();
  const neighborEl = tmp.firstElementChild;
  if (!neighborEl) return null;

  neighborEl.classList.remove("anim-in", "cbt-slide-in-next", "cbt-slide-in-prev");
  neighborEl.classList.add("cbt-swipe-neighbor");

  const cardW = card.offsetWidth || stage.clientWidth || window.innerWidth || 360;
  const stride = cardW + 14;
  cbtSwipeState.stride = stride;
  cbtSwipeState.stageEl = stage;
  if (!stage.classList.contains("cbt-swipe-stage-live")) {
    cbtSwipeState.prevStageMinH = stage.style.minHeight;
    stage.classList.add("cbt-swipe-stage-live");
  }

  neighborEl.style.position = "absolute";
  neighborEl.style.top = `${card.offsetTop}px`;
  neighborEl.style.left = `${card.offsetLeft}px`;
  neighborEl.style.width = `${cardW}px`;
  neighborEl.style.margin = "0";
  neighborEl.style.pointerEvents = "none";
  neighborEl.style.transition = "none";
  neighborEl.style.opacity = "1";
  neighborEl.style.zIndex = "2";
  neighborEl.style.transform = `translate3d(${dir === "next" ? stride : -stride}px, 0, 0)`;

  stage.appendChild(neighborEl);

  // Lock stage minHeight to the taller card so nothing below shifts while gliding
  const maxH = Math.max(card.offsetHeight || 0, neighborEl.offsetHeight || 0);
  if (maxH > 0) stage.style.minHeight = `${maxH}px`;

  cbtSwipeState.neighborEl = neighborEl;
  cbtSwipeState.neighborDir = dir;
  return neighborEl;
}

function cbtRunSmoothSlideTransition(target, direction, releaseDx = 0, existingNeighbor = null, existingStage = null, existingStride = 0, prevStageMinH = "") {
  if (!target) return;
  const mainView = document.getElementById("main-view");
  if (!mainView) return;

  cbtSwipeAnimating = true;

  const curCard = target.cardEl;
  const stage = existingStage || (curCard && curCard.parentElement);
  const cardW = (curCard && curCard.offsetWidth) || (stage && stage.clientWidth) || window.innerWidth || 360;
  const stride = existingStride || cardW + 14;
  const isNext = direction === "next";
  const goFn = isNext ? target.goNext : target.goPrev;

  // Mount neighbor right now if user did a super-fast tap-flick before touchmove mounted it
  let neighbor = existingNeighbor;
  if (!neighbor && curCard && stage && typeof target.getNeighborHtml === "function") {
    const html = target.getNeighborHtml(direction);
    if (html) {
      const tmp = document.createElement("div");
      tmp.innerHTML = html.trim();
      neighbor = tmp.firstElementChild;
      if (neighbor) {
        neighbor.classList.remove("anim-in", "cbt-slide-in-next", "cbt-slide-in-prev");
        neighbor.classList.add("cbt-swipe-neighbor");
        if (!stage.classList.contains("cbt-swipe-stage-live")) {
          prevStageMinH = stage.style.minHeight;
          stage.classList.add("cbt-swipe-stage-live");
        }
        neighbor.style.position = "absolute";
        neighbor.style.top = `${curCard.offsetTop}px`;
        neighbor.style.left = `${curCard.offsetLeft}px`;
        neighbor.style.width = `${cardW}px`;
        neighbor.style.margin = "0";
        neighbor.style.pointerEvents = "none";
        neighbor.style.transition = "none";
        neighbor.style.opacity = "1";
        neighbor.style.zIndex = "2";
        const startOff = isNext ? stride + Math.min(0, releaseDx) : -stride + Math.max(0, releaseDx);
        neighbor.style.transform = `translate3d(${startOff.toFixed(1)}px, 0, 0)`;
        stage.appendChild(neighbor);
        const maxH = Math.max(curCard.offsetHeight || 0, neighbor.offsetHeight || 0);
        if (maxH > 0) stage.style.minHeight = `${maxH}px`;
        void neighbor.offsetWidth;
      }
    }
  }

  // Fallback if no neighbor could be built: immediate clean switch
  if (!curCard || !neighbor || !stage) {
    if (neighbor && neighbor.parentNode) neighbor.parentNode.removeChild(neighbor);
    if (stage) {
      stage.classList.remove("cbt-swipe-stage-live");
      stage.style.minHeight = prevStageMinH || "";
    }
    try { goFn(); } finally { cbtSwipeAnimating = false; }
    return;
  }

  // Dynamic duration based on remaining distance (exact native ViewPager physics!)
  const remainingRatio = Math.max(0.25, Math.min(1, (stride - Math.abs(releaseDx || 0)) / stride));
  const durMs = Math.round(145 + remainingRatio * 105); // 170ms - 250ms silky glide
  cbtSwipeSuppressClickUntil = Date.now() + durMs + 25;
  const curve = `transform ${durMs}ms cubic-bezier(0.22, 1, 0.36, 1)`;

  const curEndX = isNext ? -stride : stride;
  curCard.style.transition = curve;
  curCard.style.transform = `translate3d(${curEndX}px, 0, 0)`;

  neighbor.style.transition = curve;
  neighbor.style.transform = "translate3d(0, 0, 0)";

  let committed = false;
  let timerId = 0;

  const commitNow = () => {
    if (committed) return;
    committed = true;
    if (timerId) { clearTimeout(timerId); timerId = 0; }
    if (cbtActiveSlideFinish === commitNow) cbtActiveSlideFinish = null;

    if (neighbor && neighbor.parentNode) neighbor.parentNode.removeChild(neighbor);
    if (stage) {
      stage.classList.remove("cbt-swipe-stage-live");
      stage.style.minHeight = prevStageMinH || "";
    }

    try {
      goFn();
      // Strip .anim-in on freshly rendered card so zero extra bounce/fade replays after landing!
      const landed =
        mainView.querySelector(".cbt-card-stage > .card") ||
        mainView.querySelector(".exam-body > .card") ||
        mainView.querySelector(".cbt-uv-card") ||
        mainView.querySelector(":scope > .card");
      if (landed) {
        landed.classList.remove("anim-in", "cbt-slide-in-next", "cbt-slide-in-prev");
      }
    } finally {
      cbtSwipeAnimating = false;
      cbtSwipeSuppressClickUntil = Date.now() + 30;
    }
  };

  cbtActiveSlideFinish = commitNow;
  timerId = setTimeout(commitNow, durMs + 15);
}

function cbtSnapBackCards(curCard, neighbor, dir, stage, stride, prevStageMinH) {
  if (!curCard) {
    if (neighbor && neighbor.parentNode) neighbor.parentNode.removeChild(neighbor);
    if (stage) {
      stage.classList.remove("cbt-swipe-stage-live");
      stage.style.minHeight = prevStageMinH || "";
    }
    return;
  }

  cbtSwipeAnimating = true;
  const durMs = 210;
  const curve = `transform ${durMs}ms cubic-bezier(0.22, 1, 0.36, 1)`;
  curCard.style.transition = curve;
  curCard.style.transform = "translate3d(0, 0, 0)";

  if (neighbor) {
    neighbor.style.transition = curve;
    neighbor.style.transform = `translate3d(${dir === "next" ? stride : -stride}px, 0, 0)`;
  }

  let done = false;
  let timerId = 0;

  const cleanup = () => {
    if (done) return;
    done = true;
    if (timerId) { clearTimeout(timerId); timerId = 0; }
    if (cbtActiveSlideFinish === cleanup) cbtActiveSlideFinish = null;
    if (neighbor && neighbor.parentNode) neighbor.parentNode.removeChild(neighbor);
    if (curCard) {
      curCard.style.transition = "";
      curCard.style.transform = "";
    }
    if (stage) {
      stage.classList.remove("cbt-swipe-stage-live");
      stage.style.minHeight = prevStageMinH || "";
    }
    cbtSwipeAnimating = false;
  };

  cbtActiveSlideFinish = cleanup;
  timerId = setTimeout(cleanup, durMs + 15);
}

function cbtExInitSmartSwipe() {
  const mainView = document.getElementById("main-view");
  if (!mainView || mainView.__cbtSwipeBound) return;
  mainView.__cbtSwipeBound = true;

  const ignoreSelector = ".cbt-qstrip-bar, .friend-strip, .quick-bar, .result-switcher, .stats-chart-wrap, .pyq-exam-chip-row, input, textarea, select";

  // Capture-phase stray-click guard right after a horizontal swipe
  mainView.addEventListener(
    "click",
    (ev) => {
      if (Date.now() < cbtSwipeSuppressClickUntil) {
        ev.preventDefault();
        ev.stopPropagation();
      }
    },
    true
  );

  mainView.addEventListener(
    "touchstart",
    (ev) => {
      cbtSwipeState.active = false;
      cbtSwipeState.horizontalLocked = false;
      cbtSwipeState.verticalLocked = false;
      cbtSwipeState.lastDx = 0;
      cbtSwipeState.lastDy = 0;
      cbtSwipeState.vx = 0;
      cbtSwipeState.visualDx = 0;
      cbtSwipeState.target = null;
      cbtSwipeState.neighborEl = null;
      cbtSwipeState.neighborDir = null;
      cbtSwipeState.stageEl = null;

      if (!ev.touches || ev.touches.length !== 1) return;
      if (cbtExIsTypingOrOverlayOpen()) return;

      const x0 = ev.touches[0].clientX;
      // Leave 16px edge zone for Android system back gesture
      if (x0 < 16 || x0 > (window.innerWidth || 9999) - 16) return;

      const el = ev.target;
      if (el && el.closest && el.closest(ignoreSelector)) return;

      // Instantly commit any finishing glide so continuous rapid swipes feel 100% seamless
      if (cbtSwipeAnimating) {
        cbtFinishPendingSwipeNow();
      }

      const target = cbtGetActiveSliderTarget();
      if (!target) return;

      const now = Date.now();
      cbtSwipeState.active = true;
      cbtSwipeState.startX = x0;
      cbtSwipeState.startY = ev.touches[0].clientY;
      cbtSwipeState.lastMoveX = x0;
      cbtSwipeState.lastMoveTime = now;
      cbtSwipeState.startTime = now;
      cbtSwipeState.target = target;
    },
    { passive: true }
  );

  // 100% passive touchmove -> native 60fps vertical scroll + true 1:1 live-neighbor ViewPager drag!
  mainView.addEventListener(
    "touchmove",
    (ev) => {
      if (!cbtSwipeState.active || cbtSwipeState.verticalLocked || !ev.touches || ev.touches.length !== 1) return;
      const curX = ev.touches[0].clientX;
      const curY = ev.touches[0].clientY;
      const dx = curX - cbtSwipeState.startX;
      const dy = curY - cbtSwipeState.startY;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);

      if (!cbtSwipeState.horizontalLocked) {
        if (absY > 12 && absY > absX * 1.15) {
          cbtSwipeState.verticalLocked = true;
          return;
        }
        if (absX > 7 && absX > absY * 1.05) {
          cbtSwipeState.horizontalLocked = true;
        } else {
          return;
        }
      }

      const now = Date.now();
      const stepDt = now - cbtSwipeState.lastMoveTime;
      if (stepDt > 0) {
        cbtSwipeState.vx = (curX - cbtSwipeState.lastMoveX) / stepDt;
        cbtSwipeState.lastMoveX = curX;
        cbtSwipeState.lastMoveTime = now;
      }

      cbtSwipeState.lastDx = dx;
      cbtSwipeState.lastDy = dy;

      const card = cbtSwipeState.target && cbtSwipeState.target.cardEl;
      if (card && !cbtSwipeDragRaf) {
        cbtSwipeDragRaf = requestAnimationFrame(() => {
          cbtSwipeDragRaf = 0;
          if (!cbtSwipeState.active || !cbtSwipeState.horizontalLocked || !cbtSwipeState.target) return;
          const t = cbtSwipeState.target;
          const curDx = cbtSwipeState.lastDx;
          const dir = curDx < 0 ? "next" : "prev";
          const allowed = dir === "next" ? t.canNext : t.canPrev;

          const neighbor = allowed ? cbtMountLiveNeighbor(dir) : (cbtRemoveNeighborElement(), null);
          const stride = cbtSwipeState.stride || ((card.offsetWidth || window.innerWidth || 360) + 14);
          const moveX = allowed
            ? Math.max(-stride, Math.min(stride, curDx))
            : Math.max(-26, Math.min(26, curDx * 0.2));

          cbtSwipeState.visualDx = moveX;
          card.style.transition = "none";
          card.style.transform = `translate3d(${moveX.toFixed(1)}px, 0, 0)`;

          if (neighbor) {
            const nX = dir === "next" ? moveX + stride : moveX - stride;
            neighbor.style.transition = "none";
            neighbor.style.transform = `translate3d(${nX.toFixed(1)}px, 0, 0)`;
          }
        });
      }
    },
    { passive: true }
  );

  const handleSwipeEnd = (ev, cancelled = false) => {
    if (!cbtSwipeState.active) return;
    if (cbtSwipeDragRaf) {
      cancelAnimationFrame(cbtSwipeDragRaf);
      cbtSwipeDragRaf = 0;
    }

    const t = cbtSwipeState.target;
    const wasHoriz = cbtSwipeState.horizontalLocked;
    const dt = Date.now() - cbtSwipeState.startTime;
    let dx = cbtSwipeState.lastDx;
    let dy = cbtSwipeState.lastDy;
    const releaseVisualDx = cbtSwipeState.visualDx;
    const vx = cbtSwipeState.vx;
    const neighbor = cbtSwipeState.neighborEl;
    const neighborDir = cbtSwipeState.neighborDir;
    const stage = cbtSwipeState.stageEl;
    const stride = cbtSwipeState.stride || ((t && t.cardEl && t.cardEl.offsetWidth) || window.innerWidth || 360) + 14;
    const prevStageMinH = cbtSwipeState.prevStageMinH;

    if (!cancelled && ev && ev.changedTouches && ev.changedTouches.length === 1) {
      dx = ev.changedTouches[0].clientX - cbtSwipeState.startX;
      dy = ev.changedTouches[0].clientY - cbtSwipeState.startY;
    }

    cbtSwipeState.active = false;
    cbtSwipeState.horizontalLocked = false;
    cbtSwipeState.verticalLocked = false;
    cbtSwipeState.visualDx = 0;
    cbtSwipeState.target = null;
    cbtSwipeState.neighborEl = null;
    cbtSwipeState.neighborDir = null;
    cbtSwipeState.stageEl = null;

    if (!t) {
      if (neighbor && neighbor.parentNode) neighbor.parentNode.removeChild(neighbor);
      return;
    }

    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    const dir = dx < 0 ? "next" : "prev";
    const allowed = dir === "next" ? t.canNext : t.canPrev;

    const passedDistance = absX >= Math.min(72, stride * 0.18) && absX > absY * 1.05;
    const passedFlick = absX >= 20 && absX > absY * 1.05 && (dt < 280 || Math.abs(vx) >= 0.32);
    const passedCancelled = cancelled && wasHoriz && absX >= 28 && absX > absY * 1.1;

    if (allowed && (passedDistance || passedFlick || passedCancelled)) {
      const startX = wasHoriz ? releaseVisualDx : (dir === "next" ? -Math.min(28, absX) : Math.min(28, absX));
      const matchedNeighbor = neighbor && neighborDir === dir ? neighbor : null;
      if (neighbor && !matchedNeighbor && neighbor.parentNode) neighbor.parentNode.removeChild(neighbor);
      cbtRunSmoothSlideTransition(t, dir, startX, matchedNeighbor, stage, stride, prevStageMinH);
      return;
    }

    if (wasHoriz) {
      cbtSwipeSuppressClickUntil = Date.now() + 160;
      cbtSnapBackCards(t.cardEl, neighbor, neighborDir || dir, stage, stride, prevStageMinH);
    } else if (neighbor && neighbor.parentNode) {
      neighbor.parentNode.removeChild(neighbor);
      if (stage) {
        stage.classList.remove("cbt-swipe-stage-live");
        stage.style.minHeight = prevStageMinH || "";
      }
    }
  };

  mainView.addEventListener("touchend", (ev) => handleSwipeEnd(ev, false), { passive: true });
  mainView.addEventListener("touchcancel", (ev) => handleSwipeEnd(ev, true), { passive: true });
}

// Capture-phase Hardware Back Button support for Direct-Tap Quick Practice
window.addEventListener(
  "popstate",
  (ev) => {
    if (!cbtTbActive) return;
    if (typeof cbtIgnoreNextPop === "number" && cbtIgnoreNextPop > 0) return;
    if (ev.state && ev.state.cbtTbDirect) return;
    const modOv = document.getElementById("modal-overlay");
    if (modOv && !modOv.classList.contains("hidden")) return;
    ev.stopImmediatePropagation();
    cbtClosePyqDirectPractice(true);
  },
  true
);

/* =========================================================
   9. UNIVERSAL 1-BY-1 QUESTION VIEWER (ULTRA-CLEAN)
   - Exact same clean compact layout as PYQ Subject Direct Practice
   - Zero extra mode/filter/slot bars — Prev & Next always visible cleanly
   - Single smooth scrollable round number bar + in-place option updates
   - Top-right Finish button in Practice mode (zero vertical bloat)
========================================================= */
let cbtUvActive = false;
let cbtUvState = null;

function cbtUvFlushCloudIfNeeded() {
  if (!cbtUvState) return;
  if (cbtUvState.source === "vault" && cbtUvState.mode === "practice" && !cbtUvState.streakCredited) {
    const solved = Object.keys(cbtUvState.localPicks || {}).length;
    if (solved > 0 && typeof recordDailyPracticeProgress === "function") {
      recordDailyPracticeProgress(solved);
      cbtUvState.streakCredited = true;
    }
  }
  if ((cbtUvState.leitnerTouched || cbtUvState.starTouched) && typeof cbtCloudSyncFlushNow === "function") {
    cbtCloudSyncFlushNow();
    cbtUvState.leitnerTouched = false;
    cbtUvState.starTouched = false;
  }
}

function cbtUvGetActiveItems() {
  if (!cbtUvState || !Array.isArray(cbtUvState.items)) return [];
  return cbtUvState.items;
}

function cbtOpenUniversalViewer(opts = {}) {
  if (!opts || !Array.isArray(opts.items) || !opts.items.length) {
    if (typeof showToast === "function") showToast("No questions found for this filter.", "warn");
    return false;
  }

  const initialFilter = opts.initialStatusFilter || "all";
  let items = opts.items.slice();
  if (initialFilter !== "all") {
    items = items.filter((it) => {
      if (initialFilter === "right") return it.examStatus === "right";
      if (initialFilter === "wrong") return it.examStatus === "wrong";
      if (initialFilter === "skipped") return it.examStatus === "skipped";
      if (initialFilter === "starred") return Boolean(it.isStar);
      return true;
    });
    if (!items.length) {
      if (typeof showToast === "function") showToast("No questions found in this category.", "warn");
      return false;
    }
  }

  if (typeof haptic === "function") haptic(12);
  cbtTbActive = false;
  cbtStopBlitzMode();

  cbtUvActive = true;
  cbtUvState = {
    source: opts.source || "generic", // 'personal' | 'vault' | 'group' | 'pyq'
    title: opts.title || "Questions",
    mode: opts.mode === "practice" ? "practice" : "solution",
    initialFilter,
    preserveOrigChips: opts.preserveOrigChips !== false,
    showFinishSummary: Boolean(opts.showFinishSummary),
    items,
    idx: Math.max(0, Math.min(Number(opts.startIdx) || 0, items.length - 1)),
    localPicks: opts.initialLocalPicks && typeof opts.initialLocalPicks === "object" ? { ...opts.initialLocalPicks } : {},
    finished: false,
    streakCredited: false,
    leitnerTouched: false,
    starTouched: false,
    onBack: typeof opts.onBack === "function" ? opts.onBack : null
  };

  const uvFromRefresh = Boolean(opts.fromRefresh || window.__cbtUvFromRefresh);
  const alreadyUvState = Boolean(window.history.state && window.history.state.cbtUvDirect);
  if (!alreadyUvState) {
    if (uvFromRefresh) {
      if (typeof cbtDirectOverlayNeedsRearm !== "undefined") cbtDirectOverlayNeedsRearm = { kind: "uv", src: cbtUvState.source };
    } else {
      try {
        window.history.pushState({ cbtUvDirect: true, src: cbtUvState.source }, "", `#uv_${Date.now()}`);
      } catch (_) {}
    }
  }

  window.scrollTo({ top: 0, behavior: "instant" });
  cbtUvRenderScreen();
  return true;
}

function cbtCloseUniversalViewer(fromPopstate = false) {
  if (!cbtUvActive || !cbtUvState) return;
  const st = cbtUvState;
  cbtUvFlushCloudIfNeeded();
  cbtUvActive = false;
  cbtUvState = null;
  if (typeof setExamChrome === "function") setExamChrome(false);

  if (!fromPopstate && window.history.state && window.history.state.cbtUvDirect) {
    try {
      if (typeof cbtIgnoreNextPop === "number") cbtIgnoreNextPop++;
      window.history.back();
    } catch (_) {}
  }

  if (typeof st.onBack === "function") {
    st.onBack(st);
  } else if (typeof switchTab === "function") {
    switchTab(activeTab || "history");
  }
  if (typeof cbtPersistSessionRoute === "function" && typeof cbtGetCurrentRenderedRoute === "function") {
    cbtPersistSessionRoute(cbtGetCurrentRenderedRoute());
  }
}

function cbtUvJumpTo(idx) {
  if (!cbtUvActive || !cbtUvState) return;
  if (idx < 0 || idx >= cbtUvState.items.length) return;
  if (typeof haptic === "function") haptic(8);
  cbtUvState.idx = idx;
  cbtUvState.finished = false;
  cbtUvRenderScreen();
}

function cbtUvPrev() {
  if (!cbtUvActive || !cbtUvState || cbtUvState.finished) return;
  if (cbtUvState.idx <= 0) return;
  cbtUvState.idx--;
  if ((window.scrollY || 0) > 12) window.scrollTo({ top: 0, behavior: "instant" });
  cbtUvRenderScreen();
}

function cbtUvNext() {
  if (!cbtUvActive || !cbtUvState || cbtUvState.finished) return;
  if (cbtUvState.idx < cbtUvState.items.length - 1) {
    cbtUvState.idx++;
    if ((window.scrollY || 0) > 12) window.scrollTo({ top: 0, behavior: "instant" });
    cbtUvRenderScreen();
  } else if (cbtUvState.mode === "practice" && cbtUvState.showFinishSummary) {
    cbtUvFinishPractice();
  }
}

function cbtUvPickOption(uidKey, opt) {
  if (!cbtUvActive || !cbtUvState || cbtUvState.mode !== "practice" || cbtUvState.finished) return;
  if (!uidKey || cbtUvState.localPicks[uidKey]) return;
  if (typeof haptic === "function") haptic(12);

  cbtUvState.localPicks[uidKey] = opt;

  const item = cbtUvState.items[cbtUvState.idx];
  // Vault Practice ONLY: safely update Leitner Box if card is currently Due (locked cards stay untouched!)
  if (cbtUvState.source === "vault" && item && item.uidKey === uidKey && item.leitnerEligible && item.q && typeof cbtLeitnerRecordOutcome === "function") {
    const updated = cbtLeitnerRecordOutcome(uidKey, opt === item.q.correct);
    if (updated) cbtUvState.leitnerTouched = true;
  }

  // In-place DOM update -> ZERO strip flicker, ZERO scroll jhatka!
  const card = document.querySelector("#main-view .cbt-uv-card");
  if (!item || item.uidKey !== uidKey || !card) {
    cbtUvRenderScreen();
    return;
  }

  const q = item.q;
  card.querySelectorAll(".option-btn").forEach((btn) => {
    const kEl = btn.querySelector(".opt-key");
    const k = kEl ? kEl.textContent.trim() : "";
    btn.classList.remove("opt-correct", "opt-wrong", "selected");
    if (k === q.correct) btn.classList.add("opt-correct");
    else if (k === opt && opt !== q.correct) btn.classList.add("opt-wrong");
  });

  // Update active round chip color in-place for Vault practice (non-preserved chips)
  if (!cbtUvState.preserveOrigChips) {
    const curChip = document.querySelector("#cbt-uv-strip .cbt-qchip.is-current");
    if (curChip) {
      curChip.classList.remove("st-right", "st-wrong");
      curChip.classList.add(opt === q.correct ? "st-right" : "st-wrong");
    }
  }

  // Show Short Line cleanly in-place
  const expText = q.explanation ? String(q.explanation).trim() : "";
  if (expText && !card.querySelector(".cbt-tb-exp")) {
    const navRow = card.querySelector(".cbt-tb-nav-row");
    const expDiv = document.createElement("div");
    expDiv.className = "exp-box cbt-tb-exp";
    expDiv.innerHTML = cbtFormatExpHtml(expText);
    if (navRow && navRow.parentNode) navRow.parentNode.insertBefore(expDiv, navRow);
    else card.appendChild(expDiv);
  }
}

function cbtUvToggleCurrentStar(btnEl = null) {
  if (!cbtUvActive || !cbtUvState || cbtUvState.finished) return;
  const item = cbtUvState.items[cbtUvState.idx];
  if (!item) return;
  const starKey = item.starKey || item.uidKey;
  if (!starKey || typeof cbtToggleQuestionStar !== "function") return;

  const nextVal = cbtToggleQuestionStar(starKey, Boolean(item.examMarked));
  item.isStar = nextVal;
  cbtUvState.starTouched = true;

  const btn = btnEl || document.getElementById("cbt-uv-star-btn");
  if (btn) {
    btn.classList.toggle("active", nextVal);
    btn.textContent = nextVal ? "★ Starred" : "☆ Star";
  }
  if (typeof showToast === "function") {
    showToast(nextVal ? "★ Saved to Star Vault" : "☆ Removed from Star Vault");
  }
}

function cbtUvFinishPractice() {
  if (!cbtUvActive || !cbtUvState) return;
  cbtUvState.finished = true;
  cbtUvFlushCloudIfNeeded();
  if (typeof haptic === "function") haptic(18);
  window.scrollTo({ top: 0, behavior: "instant" });
  cbtUvRenderScreen();
}

function cbtUvRetryPracticeWrong() {
  if (!cbtUvActive || !cbtUvState) return;
  const wrongItems = cbtUvState.items.filter((it) => {
    const ch = cbtUvState.localPicks[it.uidKey];
    return ch && ch !== it.q.correct;
  });
  if (!wrongItems.length) return;
  if (typeof haptic === "function") haptic(14);
  cbtUvState.items = wrongItems;
  cbtUvState.idx = 0;
  cbtUvState.localPicks = {};
  cbtUvState.finished = false;
  cbtUvState.streakCredited = false;
  window.scrollTo({ top: 0, behavior: "instant" });
  cbtUvRenderScreen();
}

function cbtUvOpenSolutionsFromSummary() {
  if (!cbtUvActive || !cbtUvState) return;
  if (typeof haptic === "function") haptic(10);
  cbtUvState.mode = "solution";
  cbtUvState.finished = false;
  cbtUvState.idx = 0;
  window.scrollTo({ top: 0, behavior: "instant" });
  cbtUvRenderScreen();
}

function cbtUvBuildCardHtml(idx, isPreview = false) {
  if (!cbtUvState || !Array.isArray(cbtUvState.items) || !cbtUvState.items[idx]) return "";
  const st = cbtUvState;
  const list = st.items;
  const item = list[idx];
  const q = item.q;
  const total = list.length;
  const isPractice = st.mode === "practice";
  const showTopFinish = isPractice && st.showFinishSummary;
  const qDisplayNum = st.preserveOrigChips ? item.qNum : idx + 1;
  const picked = isPractice ? (st.localPicks[item.uidKey] || null) : item.examChosen;

  let rightPillHtml = "";
  if (st.source === "vault" && isPractice) {
    if (item.leitnerEligible && typeof cbtLeitnerGetState === "function") {
      const lst = cbtLeitnerGetState(item.uidKey);
      rightPillHtml = lst.isDue
        ? `<span class="cbt-tb-record-pill rec-right">🔓 Box ${lst.box} • Due</span>`
        : `<span class="cbt-tb-record-pill rec-skip">🔒 Practice Only</span>`;
    } else {
      rightPillHtml = `<span class="cbt-tb-record-pill rec-right">🎯 Free Practice</span>`;
    }
  } else if (item.marksBadgeText) {
    const rCls = item.examStatus === "right" ? "rec-right" : item.examStatus === "wrong" ? "rec-wrong" : "rec-skip";
    rightPillHtml = `<span class="cbt-tb-record-pill ${rCls}">${esc(item.marksBadgeText)}</span>`;
  } else {
    rightPillHtml =
      item.examStatus === "right"
        ? `<span class="cbt-tb-record-pill rec-right">✓ Right</span>`
        : item.examStatus === "wrong"
        ? `<span class="cbt-tb-record-pill rec-wrong">✕ Wrong${item.examChosen ? ` (${item.examChosen})` : ""}</span>`
        : `<span class="cbt-tb-record-pill rec-skip">⏭ Skipped</span>`;
  }

  const optsHtml = ["A", "B", "C", "D"]
    .map((k) => {
      let cls = "option-btn";
      if (!isPractice) {
        if (k === q.correct) cls += " opt-correct";
        else if (k === item.examChosen && item.examChosen !== q.correct) cls += " opt-wrong";
        return `<div class="${cls}" style="cursor:default;">
          <span class="opt-key">${k}</span>
          <span class="opt-text">${esc(q.options[k])}</span>
        </div>`;
      } else {
        if (picked) {
          if (k === q.correct) cls += " opt-correct";
          else if (k === picked && picked !== q.correct) cls += " opt-wrong";
        }
        return `<button type="button" class="${cls}" onclick="cbtUvPickOption('${escJs(item.uidKey)}', '${k}')">
          <span class="opt-key">${k}</span>
          <span class="opt-text">${esc(q.options[k])}</span>
        </button>`;
      }
    })
    .join("");

  const expText = q.explanation ? String(q.explanation).trim() : "";
  const showExp = (!isPractice || Boolean(picked)) && Boolean(expText);
  const expHtml = showExp
    ? `<div class="exp-box cbt-tb-exp">${cbtFormatExpHtml(expText)}</div>`
    : "";

  const skipNoteHtml =
    !isPractice && !item.examChosen
      ? `<div class="muted" style="font-size:12px;margin-top:4px;">Status: <b>Skipped</b> • Correct Answer: <b>Option ${q.correct}</b></div>`
      : "";

  const cardBadgeText = showTopFinish ? `Q${qDisplayNum}/${total}` : `Q${qDisplayNum}`;
  const sk = item.starKey || item.uidKey;
  const isSt = sk && typeof cbtIsQuestionStarred === "function"
    ? cbtIsQuestionStarred(sk, Boolean(item.examMarked))
    : Boolean(item.isStar);
  item.isStar = isSt;

  return `
    <div class="card cbt-tb-card cbt-uv-card">
      <div class="card-header cbt-tb-card-head">
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0;flex:1 1 auto;">
          <span class="q-num-badge">${cardBadgeText}</span>
          ${!isPractice && item.timeSec ? `<span class="q-meta-pill pill-my-time" style="padding:3px 8px;font-size:11px;">⏱ ${formatQTime(item.timeSec)}</span>` : ""}
          ${item.q.topic ? `<span class="badge badge-completed">${esc(item.q.topic)}</span>` : ""}
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
          <button type="button" ${isPreview ? "" : 'id="cbt-uv-star-btn"'} class="mark-toggle cbt-star-pill ${isSt ? "active" : ""}" onclick="cbtUvToggleCurrentStar(this)">${isSt ? "★ Starred" : "☆ Star"}</button>
          ${rightPillHtml}
        </div>
      </div>

      ${item.sourceLabel ? `<div class="muted" style="font-size:11.5px;margin-bottom:6px;">${item.sourceLabel}</div>` : ""}
      ${item.metaHtml || ""}
      <div class="q-text cbt-tb-qtext" data-cbt-fmt="1">${cbtFormatQuestionHtml(q.text)}</div>
      ${optsHtml}
      ${skipNoteHtml}
      ${expHtml}
    </div>`;
}

function cbtUvRenderScreen() {
  if (!cbtUvActive || !cbtUvState) return;
  const view = document.getElementById("main-view");
  if (!view) return;

  const st = cbtUvState;
  const list = st.items;
  if (!list.length) {
    cbtCloseUniversalViewer(false);
    return;
  }
  if (st.idx >= list.length) st.idx = list.length - 1;
  if (st.idx < 0) st.idx = 0;

  // Practice Summary Screen (after Finish tap -> restore normal app chrome)
  if (st.finished) {
    if (typeof setExamChrome === "function") setExamChrome(false);
    let right = 0, wrong = 0;
    list.forEach((it) => {
      const ch = st.localPicks[it.uidKey];
      if (!ch) return;
      if (ch === it.q.correct) right++;
      else wrong++;
    });
    const attempted = right + wrong;
    const skipped = list.length - attempted;
    const acc = attempted > 0 ? Math.round((right / attempted) * 100) : 0;

    view.innerHTML = `
      <div class="cbt-tb-head">
        <button type="button" class="btn btn-sm btn-outline" onclick="cbtCloseUniversalViewer(false)">&larr; Back</button>
        <div class="cbt-tb-title">${esc(st.title)}</div>
        <span class="q-num-badge">Done</span>
      </div>
      <div class="card hero-result-card">
        <h3 style="font-size:18px;">🎯 Practice Complete!</h3>
        <div class="hero-sub">
          ${esc(st.title)}${st.source === "vault" && attempted ? ` • +${attempted} Qs added to daily streak` : " • Your official score stays 100% safe"}
        </div>
        <div class="stat-grid-3" style="margin-top:14px;">
          <div class="stat-box"><div class="stat-val">${list.length}</div><div class="stat-lbl">Total Qs</div></div>
          <div class="stat-box"><div class="stat-val" style="color:#34d399">${right}</div><div class="stat-lbl">Right</div></div>
          <div class="stat-box"><div class="stat-val" style="color:#fb7185">${wrong}</div><div class="stat-lbl">Wrong</div></div>
          <div class="stat-box"><div class="stat-val" style="color:#fbbf24">${skipped}</div><div class="stat-lbl">Skipped</div></div>
          <div class="stat-box"><div class="stat-val" style="color:#38bdf8">${acc}%</div><div class="stat-lbl">Accuracy</div></div>
          <div class="stat-box"><div class="stat-val" style="color:#a5b4fc">${attempted}/${list.length}</div><div class="stat-lbl">Solved</div></div>
        </div>
        <div class="btn-row" style="margin-top:14px;">
          ${
            wrong > 0
              ? `<button type="button" class="btn btn-warn btn-full" onclick="cbtUvRetryPracticeWrong()">🔁 Practice ${wrong} Wrong Questions Again</button>`
              : `<div class="chip ready" style="width:100%;text-align:center;padding:8px;">🔥 Awesome! Zero wrong answers in this session!</div>`
          }
          <button type="button" class="btn btn-primary btn-sm" style="flex:1;" onclick="cbtUvOpenSolutionsFromSummary()">👁 View Solutions</button>
          <button type="button" class="btn btn-outline btn-sm" style="flex:1;" onclick="cbtCloseUniversalViewer(false)">&larr; Done</button>
        </div>
      </div>`;
    return;
  }

  // Active 1-by-1 Question Screen -> Hide app topbar & bottom-nav, lock Prev/Next at bottom!
  if (typeof setExamChrome === "function") setExamChrome(true);

  const item = list[st.idx];
  const total = list.length;
  const isPractice = st.mode === "practice";
  const showTopFinish = isPractice && st.showFinishSummary;
  const isFirst = st.idx === 0;
  const isLast = st.idx === total - 1;

  const nextBtnHtml =
    isLast && showTopFinish
      ? `<button type="button" class="btn btn-success" onclick="cbtUvFinishPractice()">Finish ✓</button>`
      : `<button type="button" class="btn btn-primary" ${isLast ? "disabled" : ""} onclick="cbtUvNext()">Next &rarr;</button>`;

  const footerHtml = `
    <button type="button" class="btn btn-outline" ${isFirst ? "disabled" : ""} onclick="cbtUvPrev()">&larr; Prev</button>
    ${nextBtnHtml}`;

  const modeSubText = isPractice ? `🎯 Practice Mode • Q ${st.idx + 1}/${total}` : `👁 View Solutions • Q ${st.idx + 1}/${total}`;
  const cardHtml = cbtUvBuildCardHtml(st.idx, false);

  const shellSig = `${st.source}|${st.mode}|${st.title}|${total}`;
  const existingStage = document.getElementById("cbt-uv-stage");
  const existingStrip = document.getElementById("cbt-uv-strip");
  const existingFooter = document.getElementById("cbt-uv-footer");

  // Fast incremental update when header + round strip + fixed footer are already mounted!
  if (existingStage && existingStrip && existingFooter && existingStage.dataset.shellSig === shellSig) {
    existingStage.innerHTML = cardHtml;
    existingFooter.innerHTML = footerHtml;
    const countEl = document.getElementById("cbt-uv-top-count");
    if (countEl) countEl.textContent = `Q ${st.idx + 1}/${total}`;
    const subEl = document.getElementById("cbt-uv-sub-meta");
    if (subEl) subEl.textContent = modeSubText;
    const prevCur = existingStrip.querySelector(".cbt-qchip.is-current");
    if (prevCur) prevCur.classList.remove("is-current");
    const nextCur = existingStrip.children[st.idx];
    if (nextCur) {
      nextCur.classList.add("is-current");
      if (!st.preserveOrigChips) {
        const lp = st.localPicks[item.uidKey];
        nextCur.classList.remove("st-right", "st-wrong");
        if (lp) nextCur.classList.add(lp === item.q.correct ? "st-right" : "st-wrong");
      }
    }
    cbtTbScrollChipIntoView(existingStrip, true);
    return;
  }

  // Initial mount: Sticky Dark Header + Round Strip + Clipped Card Stage + Fixed Bottom Footer
  const stripHtml = list
    .map((it, i) => {
      let cls = "";
      if (st.preserveOrigChips) {
        cls = it.examStatus === "right" ? "st-right" : it.examStatus === "wrong" ? "st-wrong" : "";
      } else {
        const lp = st.localPicks[it.uidKey];
        if (lp) cls = lp === it.q.correct ? "st-right" : "st-wrong";
      }
      const curCls = i === st.idx ? "is-current" : "";
      const chipNum = st.preserveOrigChips ? it.qNum : i + 1;
      return `<button type="button" class="cbt-qchip ${cls} ${curCls}" onclick="cbtUvJumpTo(${i})">${chipNum}</button>`;
    })
    .join("");

  const topRightHtml = showTopFinish
    ? `<button type="button" class="btn btn-sm btn-success" onclick="cbtUvFinishPractice()">Finish ✓</button>`
    : `<span id="cbt-uv-top-count" class="timer-pill">Q ${st.idx + 1}/${total}</span>`;

  view.innerHTML = `
    <div class="exam-header">
      <div class="exam-head-left">
        <button type="button" class="btn btn-sm btn-glass" onclick="cbtCloseUniversalViewer(false)">&larr; Back</button>
        <div class="exam-title-wrap">
          <div class="exam-sub-name">${esc(st.title)}</div>
          <div id="cbt-uv-sub-meta" class="exam-sub-meta">${modeSubText}</div>
        </div>
      </div>
      <div class="exam-right-controls">
        ${topRightHtml}
      </div>
    </div>

    <div class="cbt-uv-strip-wrap">
      <div id="cbt-uv-strip" class="cbt-qstrip-bar">${stripHtml}</div>
    </div>

    <div class="exam-body">
      <div id="cbt-uv-stage" class="cbt-card-stage" data-shell-sig="${esc(shellSig)}">${cardHtml}</div>
    </div>

    <div id="cbt-uv-footer" class="exam-footer exam-footer-2">${footerHtml}</div>`;

  const uvStripEl = document.getElementById("cbt-uv-strip");
  cbtTbScrollChipIntoView(uvStripEl, false);
  cbtTbBindDesktopStripScroll(uvStripEl);
}

// Capture-phase Hardware Back Button support for Universal 1-by-1 Viewer
window.addEventListener(
  "popstate",
  (ev) => {
    if (!cbtUvActive) return;
    if (typeof cbtIgnoreNextPop === "number" && cbtIgnoreNextPop > 0) return;
    if (ev.state && ev.state.cbtUvDirect) return;
    const modOv = document.getElementById("modal-overlay");
    if (modOv && !modOv.classList.contains("hidden")) return;
    ev.stopImmediatePropagation();
    cbtCloseUniversalViewer(true);
  },
  true
);


/* =========================================================
   10. REAL CBT EXAM QUESTION FORMATTER (ALL SCREENS)
   - Automatically formats messy single-paragraph questions into
     real SSC/RRB/BPSC/UPSC CBT exam layout (works on OLD saved
     questions AND NEW questions without re-uploading!)
   - Statement / Assertion-Reason / Chronological -> Clean separate lines
   - Match-the-Pairs (1. X (क. Y) OR सूची-I / सूची-II) -> 2-Column Table
========================================================= */
function cbtFmtEscRaw(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function cbtFmtHasHindi(str) {
  return /[\u0900-\u097F]/.test(str || "");
}

function cbtFmtTrimTailPrompt(str) {
  const s = String(str || "").trim();
  if (!s) return { body: "", tail: "" };
  const rx = /(?:^|[\s।.?])((?:नीचे दिए गए कूट|नीचे दिए गए विकल्पों में से|उपर्युक्त में से कौन|उपरोक्त में से कौन|ऊपर दिए गए|इनमें से कौन|सही कूट|सही उत्तर चुनिए|कूट का प्रयोग|Select the correct|Choose the correct|Using the codes? given below|Which of the (?:above|following|given)|How many of the above)[\s\S]*)$/i;
  const m = s.match(rx);
  if (!m) return { body: s, tail: "" };
  const idx = s.lastIndexOf(m[1]);
  if (idx <= 0) return { body: s, tail: "" };
  return {
    body: s.slice(0, idx).trim(),
    tail: m[1].trim()
  };
}

function cbtFmtSplitSeqItems(block) {
  const s = String(block || "").trim();
  if (!s) return [];

  const rawLines = s.split("\n").map((l) => l.trim()).filter(Boolean);
  if (rawLines.length >= 2) {
    return rawLines.map((l) => {
      const m = l.match(/^(?:\(([^)\s]{1,4})\)|([^.\s):]{1,4})[.)])\s*(.+)$/);
      return m ? [m[1] || m[2], m[3].trim()] : ["", l];
    });
  }

  const seqs = [
    ["1", "2", "3", "4", "5", "6"],
    ["A", "B", "C", "D", "E", "F"],
    ["a", "b", "c", "d", "e", "f"],
    ["क", "ख", "ग", "घ", "ङ"],
    ["I", "II", "III", "IV", "V"],
    ["i", "ii", "iii", "iv", "v"]
  ];

  for (let si = 0; si < seqs.length; si++) {
    const seq = seqs[si];
    const hits = [];
    let searchFrom = 0;
    for (let ki = 0; ki < seq.length; ki++) {
      const k = seq[ki];
      const rx = new RegExp(`(?:^|[\\s:।,;])(?:\\(${k}\\)|${k}[.)])\\s+`);
      const sub = s.slice(searchFrom);
      const m = rx.exec(sub);
      if (!m) break;
      const lead = /^[\s:।,;]/.test(m[0]) ? 1 : 0;
      const absStart = searchFrom + m.index + lead;
      const absValStart = searchFrom + m.index + m[0].length;
      hits.push({ key: k, start: absStart, valStart: absValStart });
      searchFrom = absValStart;
    }
    if (hits.length >= 2) {
      return hits.map((h, i) => {
        const end = i + 1 < hits.length ? hits[i + 1].start : s.length;
        return [h.key, s.slice(h.valStart, end).trim().replace(/[,;]+$/, "").trim()];
      });
    }
  }
  return [];
}

function cbtFmtParseInlineParenMatch(text) {
  // Matches: 1. जोजिला (क. लद्दाख श्रेणी) 2. बनिहाल (ख. जास्कर श्रेणी) ...
  const rx = /(?:^|[\s:।?,;])(?:\((\d+|[A-D]|[कखगघ])\)|(\d+|[A-D]|[कखगघ])[.)])\s*([^(\n]{1,120}?)\s*\(\s*([कखगघ]|[a-dA-D]|i{1,3}|iv|v|I{1,3}|IV|V|\d+)[.):-]\s*([^)\n]{1,120}?)\s*\)/g;
  const matches = [];
  let m;
  while ((m = rx.exec(text)) !== null) {
    const lead = /^[\s:।?,;]/.test(m[0]) ? 1 : 0;
    matches.push({
      start: m.index + lead,
      end: m.index + m[0].length,
      lk: m[1] || m[2],
      lv: m[3].trim().replace(/[,;:-–]+$/, "").trim(),
      rk: m[4],
      rv: m[5].trim().replace(/[,;]+$/, "").trim()
    });
  }
  if (matches.length < 3) return null;

  for (let i = 0; i < matches.length - 1; i++) {
    const gap = text.slice(matches[i].end, matches[i + 1].start).trim();
    if (gap && !/^[,;/|।]+$/.test(gap)) return null;
  }

  const head = text.slice(0, matches[0].start).trim();
  const tail = text.slice(matches[matches.length - 1].end).trim();
  const hi = cbtFmtHasHindi(text);
  return {
    head,
    tail,
    h1: hi ? "सूची-I" : "List-I",
    h2: hi ? "सूची-II" : "List-II",
    rows: matches.map((x) => [x.lk, x.lv, x.rk, x.rv])
  };
}

function cbtFmtParseExplicitTwoLists(text) {
  const rx1 = /(?:^|[\s\n:])(सूची\s*[-–]?\s*(?:I|1)(?:\s*\([^)\n]{1,35}\))?|List\s*[-–]?\s*(?:I|1)(?:\s*\([^)\n]{1,35}\))?)\s*[:\-–]?\s*/i;
  const m1 = rx1.exec(text);
  if (!m1) return null;
  const lead1 = /^[\s\n:]/.test(m1[0]) ? 1 : 0;
  const start1 = m1.index + lead1;
  const after1 = text.slice(m1.index + m1[0].length);

  const rx2 = /(?:^|[\s\n])(सूची\s*[-–]?\s*(?:II|2)(?:\s*\([^)\n]{1,35}\))?|List\s*[-–]?\s*(?:II|2)(?:\s*\([^)\n]{1,35}\))?)\s*[:\-–]?\s*/i;
  const m2 = rx2.exec(after1);
  if (!m2) return null;

  const head = text.slice(0, start1).trim();
  const h1 = m1[1].trim();
  const h2 = m2[1].trim();
  const b1 = after1.slice(0, m2.index).trim();
  const b2Raw = after1.slice(m2.index + m2[0].length).trim();
  const { body: b2, tail } = cbtFmtTrimTailPrompt(b2Raw);

  const items1 = cbtFmtSplitSeqItems(b1);
  const items2 = cbtFmtSplitSeqItems(b2);
  if (items1.length < 2 || items2.length < 2 || Math.max(items1.length, items2.length) > 6) {
    return null;
  }

  const maxLen = Math.max(items1.length, items2.length);
  const rows = [];
  for (let i = 0; i < maxLen; i++) {
    const l = items1[i] || ["", ""];
    const r = items2[i] || ["", ""];
    rows.push([l[0], l[1], r[0], r[1]]);
  }
  return { head, tail, h1, h2, rows };
}

function cbtFmtBuildMatchTableHtml(parsed) {
  const rowsHtml = parsed.rows
    .map(([lk, lv, rk, rv]) => `<tr><td>${lk ? `<span class="cbt-match-key">${cbtFmtEscRaw(lk)}.</span> ` : ""}${cbtFmtEscRaw(lv)}</td><td>${rk ? `<span class="cbt-match-key">${cbtFmtEscRaw(rk)}.</span> ` : ""}${cbtFmtEscRaw(rv)}</td></tr>`)
    .join("");

  return `${parsed.head ? `<div class="cbt-q-head">${cbtFmtEscRaw(parsed.head)}</div>` : ""}<table class="cbt-match-table"><thead><tr><th>${cbtFmtEscRaw(parsed.h1)}</th><th>${cbtFmtEscRaw(parsed.h2)}</th></tr></thead><tbody>${rowsHtml}</tbody></table>${parsed.tail ? `<div class="cbt-q-tail">${cbtFmtEscRaw(parsed.tail)}</div>` : ""}`;
}

function cbtFormatQuestionHtml(rawText) {
  const cleaned0 = typeof cbtCleanMathText === "function" ? cbtCleanMathText(rawText) : String(rawText == null ? "" : rawText);
  const text = String(cleaned0 || "").replace(/\r\n/g, "\n").trim();
  if (!text) return "";

  // 1. Inline Match-the-Pairs: 1. X (क. Y) 2. ...
  const parenMatch = cbtFmtParseInlineParenMatch(text);
  if (parenMatch) return cbtFmtBuildMatchTableHtml(parenMatch);

  // 2. Explicit List-I / List-II or सूची-I / सूची-II
  const twoListMatch = cbtFmtParseExplicitTwoLists(text);
  if (twoListMatch) return cbtFmtBuildMatchTableHtml(twoListMatch);

  // 3. Statement / Assertion-Reason / Conclusion / Numbered-List Auto Line-Breaker
  let s = text;
  let hasStructuredBreaks = false;

  const namedRx = /([^\n])[ \t]+((?:(?:कथन|अभिकथन|कारण|तर्क|निष्कर्ष|पूर्वधारणा|कार्यवाही)\s*(?:\(\s*[A-Za-z0-9क-घI]{1,4}\s*\)|(?:[1-9]|I{1,3}|IV|V))?|(?:Statement|Assertion|Reason|Conclusion|Assumption)\s*(?:\(\s*[A-Za-z0-9I]{1,4}\s*\)|(?:[1-9]|I{1,3}|IV|V))?)\s*[:\-–])/gi;
  const sNamed = s.replace(namedRx, "$1\n$2");
  if (sNamed !== s) {
    s = sNamed;
    hasStructuredBreaks = true;
  }

  // Sequential numbered markers (1. ... 2. ..., (1) ... (2) ..., I. ... II. ..., (i) ... (ii) ...)
  const seqDefs = [
    { keys: ["1", "2", "3", "4", "5", "6"], kind: "dot" },
    { keys: ["1", "2", "3", "4", "5", "6"], kind: "paren" },
    { keys: ["I", "II", "III", "IV", "V"], kind: "dot" },
    { keys: ["i", "ii", "iii", "iv", "v"], kind: "paren" }
  ];

  for (let di = 0; di < seqDefs.length; di++) {
    const def = seqDefs[di];
    const hits = [];
    let pos = 0;
    for (let ki = 0; ki < def.keys.length; ki++) {
      const k = def.keys[ki];
      const rx =
        def.kind === "dot"
          ? new RegExp(`(?:^|[\\s:।?])${k}[.)]\\s+(?=\\S)`)
          : new RegExp(`(?:^|[\\s:।?])\\(${k}\\)\\s+(?=\\S)`);
      const m = rx.exec(s.slice(pos));
      if (!m) break;
      const lead = /^[\s:।?,;]/.test(m[0]) ? 1 : 0;
      hits.push(pos + m.index + lead);
      pos = pos + m.index + m[0].length;
    }
    if (hits.length >= 2) {
      let out = "";
      let last = 0;
      let didInsert = false;
      for (let hi = 0; hi < hits.length; hi++) {
        const h = hits[hi];
        if (h > 0 && s[h - 1] !== "\n") {
          out += s.slice(last, h).replace(/[ \t]+$/, "") + "\n";
          last = h;
          didInsert = true;
        }
      }
      if (didInsert) {
        out += s.slice(last);
        s = out;
        hasStructuredBreaks = true;
      }
      break;
    }
  }

  // Put closing question prompt on its own line when statements/lists are present
  if (hasStructuredBreaks || s.includes("\n")) {
    const tailRx = /([^\n])[ \t]+((?:नीचे दिए गए कूट|नीचे दिए गए विकल्पों में से|उपर्युक्त में से कौन|उपरोक्त में से कौन|ऊपर दिए गए|इनमें से कौन|सही कूट|सही उत्तर चुनिए|कूट का प्रयोग|Which of the (?:above|following|given)|Select the correct|Choose the correct|Using the codes? given below|Arrange the (?:above|following)|How many of the above))/i;
    const firstNl = s.indexOf("\n");
    if (firstNl !== -1) {
      const beforeFirst = s.slice(0, firstNl + 1);
      const afterFirst = s.slice(firstNl + 1).replace(tailRx, "$1\n$2");
      s = beforeFirst + afterFirst;
    }
  }

  // Plain single-line question -> return fast raw escaped string (zero extra DOM!)
  if (!s.includes("\n")) {
    return cbtFmtEscRaw(s);
  }

  const lines = s.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length <= 1) {
    return cbtFmtEscRaw(lines[0] || s);
  }

  const labelRx = /^((?:कथन|अभिकथन|कारण|तर्क|निष्कर्ष|पूर्वधारणा|कार्यवाही|Statement|Assertion|Reason|Conclusion|Assumption)\s*(?:\(\s*[A-Za-z0-9क-घI]{1,4}\s*\)|(?:[1-9]|I{1,3}|IV|V))?\s*[:\-–]|(?:\([1-9iIvVxX]{1,4}\)|(?:[1-9]|I{1,3}|IV|V)[.)]))\s*(.*)$/i;
  const tailLineRx = /^(?:नीचे दिए गए|उपर्युक्त में से|उपरोक्त में से|ऊपर दिए गए|इनमें से कौन|सही कूट|सही उत्तर|कूट का प्रयोग|Which of the|Select the correct|Choose the correct|Using the codes?|Arrange the|How many of the)/i;

  return lines
    .map((line, idx) => {
      const lm = line.match(labelRx);
      if (lm) {
        return `<div class="cbt-q-line cbt-q-stmt"><span class="cbt-q-lbl">${cbtFmtEscRaw(lm[1])}</span> ${cbtFmtEscRaw(lm[2])}</div>`;
      }
      const isTail = idx === lines.length - 1 && tailLineRx.test(line);
      const cls = idx === 0 ? "cbt-q-line cbt-q-head" : isTail ? "cbt-q-line cbt-q-tail" : "cbt-q-line";
      return `<div class="${cls}">${cbtFmtEscRaw(line)}</div>`;
    })
    .join("");
}

function cbtEnhanceQuestionNodes(rootEl) {
  const root = rootEl || document.getElementById("main-view");
  if (!root) return;
  const nodes = root.querySelectorAll(".q-text:not([data-cbt-fmt='1'])");
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    el.dataset.cbtFmt = "1";
    const raw = el.textContent || "";
    if (!raw) continue;
    const formatted = cbtFormatQuestionHtml(raw);
    if (formatted && formatted.includes("<")) {
      el.innerHTML = formatted;
    }
  }
}

window.cbtFormatQuestionHtml = cbtFormatQuestionHtml;
window.cbtEnhanceQuestionNodes = cbtEnhanceQuestionNodes;

function cbtFormatExpHtml(rawExp, label = "Exam Notes") {
  const cleaned0 = typeof cbtCleanMathText === "function" ? cbtCleanMathText(rawExp) : String(rawExp == null ? "" : rawExp);
  const text = String(cleaned0 || "").replace(/\r\n/g, "\n").trim();
  if (!text) return "";

  let rawLines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  // If AI put multiple inline bullets on one line ("• Point 1 • Point 2 • Point 3"), split cleanly
  if (rawLines.length === 1 && (text.match(/•/g) || []).length >= 2) {
    rawLines = text.split(/\s*•\s*/).map((l) => l.trim()).filter(Boolean);
  }

  // Strip leading bullet markers (•, -, *, ▪) cleanly
  const cleanLines = rawLines
    .map((l) => l.replace(/^(?:[•▪▸►\-*]\s*)+/, "").trim())
    .filter(Boolean);

  if (cleanLines.length <= 1) {
    const single = cleanLines[0] || text;
    return `<b>💡 ${cbtFmtEscRaw(label)}:</b> ${cbtFmtEscRaw(single)}`;
  }

  const itemsHtml = cleanLines
    .map((line) => `<li>${cbtFmtEscRaw(line)}</li>`)
    .join("");
  return `<div class="cbt-exp-title">💡 ${cbtFmtEscRaw(label)}</div><ul class="cbt-exp-list">${itemsHtml}</ul>`;
}

window.cbtFormatExpHtml = cbtFormatExpHtml;


cbtExLoadPrefs();
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", cbtExBindHooks);
} else {
  cbtExBindHooks();
}
window.addEventListener("load", cbtExBindHooks);
