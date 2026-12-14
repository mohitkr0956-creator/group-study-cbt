/* =========================================================
   APP ENGINE MODULE (js/app-engine.js)
   Split from js/app.js — Load immediately AFTER js/app.js
   Contains: Anti-Cheat Clock, Back Router, Realtime Sync,
   LaTeX Cleaner, Exam Shield & Unified Firebase Cloud Sync
========================================================= */

/* =========================================================
   1. ANTI-CHEAT SERVER CLOCK & MONOTONIC TIMER ENGINE
   - Server HTTP Date header se exact real time sync hota hai
   - Monotonic CPU clock (performance.now) + High-Water Mark:
     phone ki ghadi peeche karne par bhi 1 extra second nahi milega!
   - App switch karke wapas aate hi (visibilitychange) agar time
     khatam hai to 0ms me auto-submit ho jayega (no 1-second gap)
   - Personal Self Quiz (premium.js) par bhi automatic lock lagata hai
========================================================= */
let cbtServerTimeOffsetMs = 0;
let cbtServerOffsetSynced = false;
let cbtServerSyncPromise = null;
const CBT_CLOCK_HW_PREFIX = "cbt_clk_hw_";

function cbtNowMs() {
  return Date.now() + cbtServerTimeOffsetMs;
}

async function cbtSyncServerTimeOffset(force = false) {
  if (cbtServerOffsetSynced && !force) return cbtServerTimeOffsetMs;
  if (cbtServerSyncPromise) return cbtServerSyncPromise;
  if (!window.location || !/^https?:$/i.test(window.location.protocol)) return cbtServerTimeOffsetMs;

  cbtServerSyncPromise = (async () => {
    try {
      const t0 = Date.now();
      const res = await fetch(`${window.location.pathname}?_t=${t0}`, {
        method: "HEAD",
        cache: "no-store"
      });
      const dateHdr = res.headers && res.headers.get("date");
      if (dateHdr) {
        const serverMs = Date.parse(dateHdr);
        if (!isNaN(serverMs)) {
          const t1 = Date.now();
          const midLocal = Math.round((t0 + t1) / 2);
          cbtServerTimeOffsetMs = serverMs - midLocal;
          cbtServerOffsetSynced = true;
        }
      }
    } catch (_) {
      // Offline / blocked HEAD -> keep monotonic + high-water mark protection active
    } finally {
      cbtServerSyncPromise = null;
    }
    return cbtServerTimeOffsetMs;
  })();
  return cbtServerSyncPromise;
}

function cbtReadClockHighWater(clockKey, startedAt) {
  try {
    const raw = localStorage.getItem(CBT_CLOCK_HW_PREFIX + clockKey);
    if (!raw) return 0;
    const obj = JSON.parse(raw);
    if (!obj || obj.startedAt !== startedAt) return 0;
    return Math.max(0, Number(obj.maxElapsed) || 0);
  } catch (_) {
    return 0;
  }
}

function cbtWriteClockHighWater(clockKey, startedAt, elapsedSec) {
  try {
    localStorage.setItem(
      CBT_CLOCK_HW_PREFIX + clockKey,
      JSON.stringify({ startedAt, maxElapsed: Math.max(0, Math.floor(elapsedSec || 0)), at: Date.now() })
    );
  } catch (_) {}
}

function cbtClearClockHighWater(clockKey) {
  try {
    if (clockKey) localStorage.removeItem(CBT_CLOCK_HW_PREFIX + clockKey);
  } catch (_) {}
}

function cbtAnchorExamClock(clockKey, runObj, savedMaxElapsed = 0) {
  if (!runObj) return;
  const wallElapsed = Math.max(0, Math.floor((cbtNowMs() - (runObj.startedAt || cbtNowMs())) / 1000));
  const hw = cbtReadClockHighWater(clockKey, runObj.startedAt);
  const base = Math.max(wallElapsed, hw, Number(savedMaxElapsed) || 0, Number(runObj._maxElapsed) || 0);
  runObj._monoStart = performance.now();
  runObj._baseElapsed = base;
  runObj._maxElapsed = base;
  cbtWriteClockHighWater(clockKey, runObj.startedAt, base);
}

function cbtGetTrueElapsedSec(clockKey, runObj) {
  if (!runObj || !runObj.startedAt) return 0;
  const wallElapsed = Math.floor((cbtNowMs() - runObj.startedAt) / 1000);
  if (typeof runObj._monoStart !== "number") {
    cbtAnchorExamClock(clockKey, runObj);
  }
  const monoElapsed = (runObj._baseElapsed || 0) + Math.floor((performance.now() - runObj._monoStart) / 1000);
  const prevMax = runObj._maxElapsed || 0;
  const trueElapsed = Math.max(0, wallElapsed, monoElapsed, prevMax);

  if (trueElapsed > prevMax) {
    runObj._maxElapsed = trueElapsed;
    const lastW = runObj._lastHwWrite || 0;
    if (trueElapsed - lastW >= 10) {
      runObj._lastHwWrite = trueElapsed;
      cbtWriteClockHighWater(clockKey, runObj.startedAt, trueElapsed);
    }
  }
  return trueElapsed;
}

function cbtEnforceActiveExamTimeoutsNow() {
  if (!currentUser) return;
  // 1. Live Group / Admin Test
  if (examSubjectId) {
    const sub = db.subjects.find((s) => s.id === examSubjectId);
    const att = getAttempt(examSubjectId, currentUser.id);
    if (sub && att && !att.submittedAt && !att._submitting && getRemainingSeconds(sub, att) <= 0) {
      finalizeSubjectExam(sub.id, true);
      return;
    }
  }
  // 2. PYQ Chapter / Full Mock
  if (typeof pyqActiveMeta !== "undefined" && pyqActiveMeta && typeof pyqRun !== "undefined" && pyqRun && !pyqRun._submitting) {
    if (typeof getPyqRemainingSec === "function" && getPyqRemainingSec() <= 0) {
      if (typeof finalizePyqExam === "function") finalizePyqExam(true);
      return;
    }
  }
  // 3. Personal Self Quiz
  if (typeof pqActiveQuiz !== "undefined" && pqActiveQuiz && typeof pqRun !== "undefined" && pqRun && !pqRun._submitting) {
    if (typeof getPqRemainingSec === "function" && getPqRemainingSec() <= 0) {
      if (typeof finalizePersonalExam === "function") finalizePersonalExam(true);
    }
  }
}

function cbtBindPersonalQuizAntiCheat() {
  // Upgrade Personal Quiz timer & answer buttons in premium.js without modifying premium.js
  if (typeof window.getPqRemainingSec === "function" && !window.getPqRemainingSec.__cbtClockWrapped) {
    const wrappedPqRem = function () {
      if (typeof pqActiveQuiz === "undefined" || !pqActiveQuiz || typeof pqRun === "undefined" || !pqRun) return 0;
      const elapsed = cbtGetTrueElapsedSec(`pq_${pqActiveQuiz.id}`, pqRun);
      return Math.max(0, (pqActiveQuiz.timeMin || 15) * 60 - elapsed);
    };
    wrappedPqRem.__cbtClockWrapped = true;
    window.getPqRemainingSec = wrappedPqRem;
  }

  ["selectPqAnswer", "clearPqAnswer", "togglePqMark"].forEach((fnName) => {
    const orig = window[fnName];
    if (typeof orig !== "function" || orig.__cbtClockWrapped) return;
    const wrapped = function (...args) {
      if (typeof pqActiveQuiz === "undefined" || !pqActiveQuiz || typeof pqRun === "undefined" || !pqRun || pqRun._submitting) return;
      if (typeof getPqRemainingSec === "function" && getPqRemainingSec() <= 0) {
        if (typeof finalizePersonalExam === "function") finalizePersonalExam(true);
        return;
      }
      return orig.apply(this, args);
    };
    wrapped.__cbtClockWrapped = true;
    window[fnName] = wrapped;
  });

  if (typeof window.finalizePersonalExam === "function" && !window.finalizePersonalExam.__cbtClockWrapped) {
    const origFinPq = window.finalizePersonalExam;
    const wrappedFinPq = async function (isAuto) {
      if (typeof pqRun === "undefined" || !pqRun || pqRun._submitting) return;
      pqRun._submitting = true;
      const qid = typeof pqActiveQuiz !== "undefined" && pqActiveQuiz ? pqActiveQuiz.id : "";
      try {
        const res = await origFinPq.call(this, isAuto);
        if (qid) cbtClearClockHighWater(`pq_${qid}`);
        return res;
      } catch (err) {
        if (typeof pqRun !== "undefined" && pqRun) pqRun._submitting = false;
        return;
      }
    };
    wrappedFinPq.__cbtClockWrapped = true;
    window.finalizePersonalExam = wrappedFinPq;
  }
}

// Initial server time sync + re-check on return from notification/background
cbtSyncServerTimeOffset(true);
document.addEventListener("DOMContentLoaded", cbtBindPersonalQuizAntiCheat);
window.addEventListener("load", cbtBindPersonalQuizAntiCheat);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    cbtSyncServerTimeOffset(true).then(cbtEnforceActiveExamTimeoutsNow);
    cbtEnforceActiveExamTimeoutsNow();
  }
});
window.addEventListener("focus", () => {
  cbtEnforceActiveExamTimeoutsNow();
});

/* =========================================================
   2. LIST-WISE BACK HISTORY ROUTER (NATIVE APP STYLE)
   - Jis list se ghusoge (Chemistry, Full Mocks, Group Tests,
     Self Quiz, Ranking, Create, My Stats), Back dabane par
     EXACT usi list, usi filter aur usi scroll position par
     wapas aayega!
   - Root Home Tabs (Create / Live / All Test / My Stats) se
     Back dabane par seedha app exit hoga.
   - Modal / Palette / Active Exam fully protected.
========================================================= */
let cbtNavInitDone = false;
let cbtNavStack = [{ type: "tab", tab: "create", scrollY: 0 }];
let cbtNavIdx = 0;
let cbtIsRestoring = false;
let cbtIgnoreNextPop = 0;
let cbtPendingOverlayPop = false;
let cbtPendingOverlayTimer = null;
let cbtPendingRootReplace = null;
let cbtPendingForwardAfterRoot = null;
let cbtExamBackConfirmOpen = false;
let cbtExamNeedsRearm = false;
let cbtOrigOpenModal = null;
let cbtOrigCloseModal = null;
let cbtOrigClosePalette = null;

if ("scrollRestoration" in window.history) {
  try { window.history.scrollRestoration = "manual"; } catch (_) {}
}

function cbtBaseUrl() {
  return window.location.pathname + window.location.search;
}

function cbtGetScrollY() {
  return window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
}

function cbtRestoreScroll(y = 0) {
  const targetY = Math.max(0, Math.round(Number(y) || 0));
  if (targetY === 0 && cbtGetScrollY() <= 4) return;
  const apply = () => {
    try {
      window.scrollTo({ top: targetY, left: 0, behavior: "instant" });
    } catch (_) {
      window.scrollTo(0, targetY);
    }
  };
  apply();
  if (targetY > 0) {
    requestAnimationFrame(apply);
    setTimeout(apply, 50);
  }
}

function cbtScrollTopInstant() {
  cbtRestoreScroll(0);
}

function cbtSyncBodyModalLock() {
  const m = document.getElementById("modal-overlay");
  const p = document.getElementById("palette-overlay");
  const anyOpen =
    (m && !m.classList.contains("hidden")) ||
    (p && !p.classList.contains("hidden"));
  document.body.classList.toggle("modal-open", Boolean(anyOpen));
}

function cbtRouteKey(r) {
  if (!r) return "";
  switch (r.type) {
    case "tab": return `tab:${r.tab}`;
    case "builder": return `builder:${r.subId}`;
    case "historyFolder": return `historyFolder:${r.folder || "Group Test"}`;
    case "historySubject": return `historySubject:${r.subId}`;
    case "historyReview": return `historyReview:${r.subId}:${r.userId}`;
    case "personalHistory": return "personalHistory";
    case "personalReview": return `personalReview:${r.quizId}`;
    case "pyqFull": return "pyqFull";
    case "pyqSubject": return `pyqSubject:${r.subject}`;
    case "pyqReview": return `pyqReview:${r.pyqId}`;
    case "pyqRead": return `pyqRead:${r.pyqId}`;
    case "pyqStudio": return `pyqStudio:${r.studioType}:${r.editId || "new"}`;
    case "pyqAudit": return `pyqAudit:${r.scopeType}:${r.scopeKey || "all"}`;
    case "exam": return `exam:${r.subId}`;
    case "pqExam": return `pqExam:${r.quizId}`;
    case "pyqExam": return `pyqExam:${r.pyqId}`;
    case "blitz": return "blitz";
    case "revQuiz": return "revQuiz";
    case "pyqWrongRetry": return `pyqWrongRetry:${r.pyqId || ""}`;
    case "uvViewer": return `uvViewer:${r.source}:${r.pyqId || r.quizId || r.subId || "vault"}:${r.mode}`;
    case "overlay": return `overlay:${r.name}`;
    default: return JSON.stringify(r);
  }
}

function cbtSaveRevQuizReloadSnap() {
  if (!currentUser || typeof revQuizActive === "undefined" || !revQuizActive) {
    try { sessionStorage.removeItem("cbt_rev_reload_v1"); } catch (_) {}
    return;
  }
  try {
    sessionStorage.setItem(
      "cbt_rev_reload_v1",
      JSON.stringify({
        uid: currentUser.id,
        savedAt: Date.now(),
        items: typeof revQuizItems !== "undefined" ? revQuizItems : [],
        idx: typeof revQuizIdx !== "undefined" ? revQuizIdx : 0,
        answers: typeof revQuizAnswers !== "undefined" ? revQuizAnswers : {},
        finished: typeof revQuizFinished !== "undefined" ? Boolean(revQuizFinished) : false,
        streakCredited: typeof revQuizStreakCredited !== "undefined" ? Boolean(revQuizStreakCredited) : false,
        meta: typeof revQuizMeta !== "undefined" ? revQuizMeta : { title: "Revision Practice", backToSubId: null },
        flashMode: typeof revFlashMode !== "undefined" ? Boolean(revFlashMode) : false,
        flashFlipped: typeof revFlashFlipped !== "undefined" ? Boolean(revFlashFlipped) : false,
        flashFlippedMap: typeof revFlashFlippedMap !== "undefined" && revFlashFlippedMap ? { ...revFlashFlippedMap } : {}
      })
    );
  } catch (_) {}
}

function cbtRestoreRevQuizFromReload() {
  if (!currentUser) return false;
  try {
    const raw = sessionStorage.getItem("cbt_rev_reload_v1");
    if (!raw) return false;
    const snap = JSON.parse(raw);
    if (!snap || snap.uid !== currentUser.id || !Array.isArray(snap.items) || !snap.items.length) {
      sessionStorage.removeItem("cbt_rev_reload_v1");
      return false;
    }
    revQuizItems = snap.items;
    revQuizIdx = Math.max(0, Math.min(Number(snap.idx) || 0, snap.items.length - 1));
    revQuizAnswers = { ...(snap.answers || {}) };
    revQuizFinished = Boolean(snap.finished);
    revQuizStreakCredited = Boolean(snap.streakCredited || snap.finished);
    revQuizActive = true;
    revQuizMeta = snap.meta || { title: "Revision Practice", backToSubId: null };
    revFlashMode = Boolean(snap.flashMode);
    cbtSetNavActiveTab(revQuizMeta && revQuizMeta.backToSubId ? "history" : "stats");
    if (typeof revFlashFlippedMap !== "undefined") {
      revFlashFlippedMap = snap.flashFlippedMap && typeof snap.flashFlippedMap === "object" ? { ...snap.flashFlippedMap } : {};
      if (snap.flashFlipped && revQuizItems[revQuizIdx] && revQuizItems[revQuizIdx].uidKey) {
        revFlashFlippedMap[revQuizItems[revQuizIdx].uidKey] = true;
      }
    }
    revFlashFlipped = Boolean(
      snap.flashFlipped ||
      (revQuizItems[revQuizIdx] && revQuizItems[revQuizIdx].uidKey && ((typeof revFlashFlippedMap !== "undefined" && revFlashFlippedMap[revQuizItems[revQuizIdx].uidKey]) || revQuizAnswers[revQuizItems[revQuizIdx].uidKey]))
    );

    if (revFlashMode && typeof renderVaultFlashcardScreen === "function") {
      renderVaultFlashcardScreen();
      return true;
    }
    if (typeof renderRevisionQuiz === "function") {
      renderRevisionQuiz();
      return true;
    }
    return false;
  } catch (_) {
    return false;
  }
}

const CBT_NAV_STACK_SESS_KEY = "cbt_nav_stack_v2";
let cbtSkipNextModalNavRecord = false;
let cbtDirectOverlayNeedsRearm = null; // null | { kind: 'uv', src }

function cbtPersistNavStack() {
  if (!currentUser || !Array.isArray(cbtNavStack) || !cbtNavStack.length) return;
  try {
    const stack = cbtNavStack.slice(0, cbtNavIdx + 1);
    while (stack.length > 1 && stack[stack.length - 1] && stack[stack.length - 1].type === "overlay") {
      stack.pop();
    }
    const cleanStack = stack.map((entry) => {
      if (!entry || typeof entry !== "object") return { type: "tab", tab: "create", scrollY: 0 };
      const copy = { ...entry };
      delete copy.localPicks;
      return copy;
    });
    sessionStorage.setItem(
      CBT_NAV_STACK_SESS_KEY,
      JSON.stringify({
        uid: currentUser.id,
        idx: Math.max(0, cleanStack.length - 1),
        stack: cleanStack,
        savedAt: Date.now()
      })
    );
  } catch (_) {}
}

function cbtLoadPersistedNavStack() {
  if (!currentUser) return null;
  try {
    const obj = JSON.parse(sessionStorage.getItem(CBT_NAV_STACK_SESS_KEY) || "null");
    if (!obj || obj.uid !== currentUser.id || !Array.isArray(obj.stack) || !obj.stack.length) return null;
    return obj;
  } catch (_) {
    return null;
  }
}

function cbtGetDefaultParentRoute(route) {
  if (!route || !route.type) return { type: "tab", tab: "create" };
  switch (route.type) {
    case "exam": return { type: "tab", tab: "live" };
    case "pqExam": return { type: "personalHistory" };
    case "pyqExam": return { type: "tab", tab: "history" };
    case "blitz": return { type: "tab", tab: route.originTab || "stats" };
    case "revQuiz": return route.backToSubId ? { type: "historySubject", subId: route.backToSubId } : { type: "tab", tab: "stats" };
    case "pyqWrongRetry": return route.pyqId ? { type: "pyqReview", pyqId: route.pyqId } : { type: "tab", tab: "history" };
    case "uvViewer":
      if (route.source === "pyq" && route.pyqId) return { type: "pyqReview", pyqId: route.pyqId, sectionFilter: route.sectionFilter || "all" };
      if (route.source === "personal" && route.quizId) return { type: "personalReview", quizId: route.quizId };
      if (route.source === "group" && route.subId && route.userId) return { type: "historyReview", subId: route.subId, userId: route.userId, authorFilter: route.authorFilter || "all" };
      if (route.source === "group_reattempt" && route.subId) return { type: "historySubject", subId: route.subId };
      if (route.source === "vault") return { type: "tab", tab: "stats" };
      return { type: "tab", tab: "history" };
    case "builder": return { type: "tab", tab: "create" };
    case "historyFolder":
    case "personalHistory":
    case "pyqFull":
    case "pyqSubject":
    case "pyqReview":
    case "pyqRead":
    case "pyqAudit":
      return { type: "tab", tab: "history" };
    case "historySubject": return { type: "historyFolder", folder: "Group Test" };
    case "historyReview": return route.subId ? { type: "historySubject", subId: route.subId } : { type: "tab", tab: "history" };
    case "personalReview": return { type: "personalHistory" };
    case "pyqStudio": return { type: "tab", tab: "create" };
    default: return { type: "tab", tab: route.tab || "create" };
  }
}

function cbtPersistSessionRoute(routeObj) {
  if (!currentUser || !routeObj || routeObj.type === "overlay") return;
  try {
    const payload = { ...routeObj, uid: currentUser.id, scrollY: cbtGetScrollY(), savedAt: Date.now() };
    sessionStorage.setItem("cbt_route_v2", JSON.stringify(payload));
  } catch (_) {}
}

function cbtGetPersistedSessionRoute() {
  try {
    const obj = JSON.parse(sessionStorage.getItem("cbt_route_v2") || "null");
    if (!obj || !currentUser || obj.uid !== currentUser.id) return null;
    return obj;
  } catch (_) {
    return null;
  }
}

function cbtSnapshotCurrentEntry() {
  if (window.history.state && window.history.state.cbtUvDirect) return;
  const cur = cbtNavStack[cbtNavIdx];
  if (!cur || cur.type === "overlay") return;
  cur.scrollY = cbtGetScrollY();
  if (cur.type === "pyqFull" && typeof pyqCurrentFullFilter !== "undefined") {
    cur.examFilter = pyqCurrentFullFilter;
  }
  if (cur.type === "pyqSubject" && typeof pyqChapterExamTagFilter !== "undefined") {
    cur.examTagFilter = pyqChapterExamTagFilter;
  }
  if (cur.type === "historyFolder" && typeof historyGroupTypeFilter !== "undefined") {
    cur.groupTypeFilter = historyGroupTypeFilter;
  }
  if (cur.type === "personalHistory" && typeof pqHistCatFilter !== "undefined") {
    cur.catFilter = pqHistCatFilter;
  }
  if (cur.type === "historyReview") {
    cur.authorFilter = historyAuthorFilter;
    cur.statusFilter = historyStatusFilter;
  }
  if (cur.type === "pyqReview") {
    if (typeof pyqReviewSectionFilter !== "undefined") cur.sectionFilter = pyqReviewSectionFilter;
    if (typeof pyqReviewStatusFilter !== "undefined") cur.statusFilter = pyqReviewStatusFilter;
  }
  if (cur.type === "pyqRead" && typeof pyqReadState !== "undefined" && pyqReadState) {
    cur.showAnswers = pyqReadState.showAnswers !== false;
    cur.secFilter = pyqReadState.secFilter || "all";
  }
  if (cur.type === "tab" && cur.tab === "stats") {
    if (typeof statsScopeFilter !== "undefined") cur.statsScopeFilter = statsScopeFilter;
    if (typeof vaultSourceFilter !== "undefined") cur.vaultSourceFilter = vaultSourceFilter;
    if (typeof vaultCategoryFilter !== "undefined") cur.vaultCategoryFilter = vaultCategoryFilter;
    if (typeof vaultFilter !== "undefined") cur.vaultFilter = vaultFilter;
    if (typeof vaultSubjectFilter !== "undefined") cur.vaultSubjectFilter = vaultSubjectFilter;
  }
  try {
    window.history.replaceState(
      { cbtNav: true, idx: cbtNavIdx, route: { ...cur } },
      "",
      cbtNavIdx > 0 ? `#s${cbtNavIdx}` : cbtBaseUrl()
    );
  } catch (_) {}
}

function cbtIsExamRoute(r) {
  return Boolean(r && ["exam", "pqExam", "pyqExam", "blitz", "revQuiz"].includes(r.type) && !r.finished);
}

function cbtIsFullScreenRoute(r) {
  return Boolean(r && (cbtIsExamRoute(r) || (r.type === "uvViewer" && !r.finished)));
}

function cbtGetActiveExamRoute() {
  if (typeof cbtBlitzActive !== "undefined" && cbtBlitzActive && typeof cbtBlitzRun !== "undefined" && cbtBlitzRun && !cbtBlitzRun.finished) {
    return { type: "blitz", finished: false, originTab: cbtBlitzRun.originTab || (activeTab === "history" ? "history" : "stats") };
  }
  if (examSubjectId) return { type: "exam", subId: examSubjectId, authorId: examAuthorId || null, qIndex: examQIndex || 0 };
  if (typeof pqActiveQuiz !== "undefined" && pqActiveQuiz && typeof pqRun !== "undefined" && pqRun) {
    return { type: "pqExam", quizId: pqActiveQuiz.id, isReattempt: Boolean(pqRun.isReattempt) };
  }
  if (typeof pyqActiveMeta !== "undefined" && pyqActiveMeta && typeof pyqRun !== "undefined" && pyqRun) {
    return { type: "pyqExam", pyqId: pyqActiveMeta.id };
  }
  if (typeof revQuizActive !== "undefined" && revQuizActive && (typeof revQuizFinished === "undefined" || !revQuizFinished)) {
    return { type: "revQuiz", finished: false, backToSubId: (typeof revQuizMeta !== "undefined" && revQuizMeta && revQuizMeta.backToSubId) || null };
  }
  return null;
}

function cbtGetCurrentRenderedRoute() {
  const activeExam = cbtGetActiveExamRoute();
  if (activeExam) return activeExam;

  // Finished Blitz Result + Quick Solution Review
  if (typeof cbtBlitzActive !== "undefined" && cbtBlitzActive && typeof cbtBlitzRun !== "undefined" && cbtBlitzRun) {
    return { type: "blitz", finished: Boolean(cbtBlitzRun.finished), originTab: cbtBlitzRun.originTab || (activeTab === "history" ? "history" : "stats") };
  }

  // Finished Mistake Vault Revision Quiz / Flashcard Summary
  if (typeof revQuizActive !== "undefined" && revQuizActive) {
    return { type: "revQuiz", finished: Boolean(typeof revQuizFinished !== "undefined" && revQuizFinished), backToSubId: (typeof revQuizMeta !== "undefined" && revQuizMeta && revQuizMeta.backToSubId) || null };
  }

  // Universal 1-by-1 Viewer (BOTH active Solution/Practice AND finished Practice Summary!)
  if (typeof cbtUvActive !== "undefined" && cbtUvActive && typeof cbtUvState !== "undefined" && cbtUvState) {
    const u = cbtUvState;
    const baseUv = {
      type: "uvViewer",
      source: u.source,
      mode: u.mode || "solution",
      statusFilter: u.initialFilter || "all",
      idx: u.idx || 0,
      finished: Boolean(u.finished),
      localPicks: (u.mode === "practice" || u.finished) ? { ...(u.localPicks || {}) } : {}
    };
    if (u.source === "pyq" && typeof pyqReviewId !== "undefined" && pyqReviewId) {
      return { ...baseUv, pyqId: pyqReviewId, sectionFilter: typeof pyqReviewSectionFilter !== "undefined" ? pyqReviewSectionFilter : "all" };
    }
    if (u.source === "personal" && typeof pqReviewQuizId !== "undefined" && pqReviewQuizId) {
      return { ...baseUv, quizId: pqReviewQuizId };
    }
    if (u.source === "group" && historySubjectId && historyInspectUserId) {
      return { ...baseUv, subId: historySubjectId, userId: historyInspectUserId, authorFilter: historyAuthorFilter || "all" };
    }
    if (u.source === "group_reattempt" && historySubjectId) {
      return { ...baseUv, subId: historySubjectId };
    }
    if (u.source === "vault") {
      return {
        ...baseUv,
        vaultSourceFilter: typeof vaultSourceFilter !== "undefined" ? vaultSourceFilter : "all",
        vaultCategoryFilter: typeof vaultCategoryFilter !== "undefined" ? vaultCategoryFilter : "all",
        vaultFilter: typeof vaultFilter !== "undefined" ? vaultFilter : "all",
        vaultSubjectFilter: typeof vaultSubjectFilter !== "undefined" ? vaultSubjectFilter : "all"
      };
    }
  }

  if (builderSubjectId) return { type: "builder", subId: builderSubjectId };
  if (typeof pyqAuditState !== "undefined" && pyqAuditState) {
    return { type: "pyqAudit", scopeType: pyqAuditState.scopeType || "chapter", scopeKey: pyqAuditState.scopeKey || "" };
  }
  if (typeof pyqStudio !== "undefined" && pyqStudio) {
    return {
      type: "pyqStudio",
      studioType: pyqStudio.type,
      editId: pyqStudio.isEdit ? pyqStudio.id : null,
      presetSubject: pyqStudio.isEdit ? null : (pyqStudio._presetSubject || null),
      originTab: pyqStudio.originTab || "create"
    };
  }
  if (typeof pyqReadState !== "undefined" && pyqReadState && pyqReadState.meta) {
    return {
      type: "pyqRead",
      pyqId: pyqReadState.meta.id,
      showAnswers: pyqReadState.showAnswers !== false,
      secFilter: pyqReadState.secFilter || "all"
    };
  }
  if (typeof pyqWrongRetryActiveSnap !== "undefined" && pyqWrongRetryActiveSnap && pyqWrongRetryActiveSnap.meta) {
    return { type: "pyqWrongRetry", pyqId: pyqWrongRetryActiveSnap.meta.id };
  }
  if (typeof pyqViewActive !== "undefined" && pyqViewActive) {
    if (typeof pyqReviewId !== "undefined" && pyqReviewId) {
      return {
        type: "pyqReview",
        pyqId: pyqReviewId,
        sectionFilter: typeof pyqReviewSectionFilter !== "undefined" ? pyqReviewSectionFilter : "all",
        statusFilter: typeof pyqReviewStatusFilter !== "undefined" ? pyqReviewStatusFilter : "all"
      };
    }
    if (typeof pyqCurrentSubject !== "undefined" && pyqCurrentSubject) {
      return {
        type: "pyqSubject",
        subject: pyqCurrentSubject,
        examTagFilter: typeof pyqChapterExamTagFilter !== "undefined" ? pyqChapterExamTagFilter : "all"
      };
    }
    return { type: "pyqFull", examFilter: typeof pyqCurrentFullFilter !== "undefined" ? pyqCurrentFullFilter : "all" };
  }
  if (typeof pqReviewQuizId !== "undefined" && pqReviewQuizId) return { type: "personalReview", quizId: pqReviewQuizId };
  const topNav = cbtNavStack && cbtNavStack[cbtNavIdx];
  if (
    ((typeof pqHistoryViewActive !== "undefined" && pqHistoryViewActive) || (topNav && topNav.type === "personalHistory")) &&
    activeTab === "history" && !historyFolder && !historySubjectId
  ) {
    return { type: "personalHistory", catFilter: typeof pqHistCatFilter !== "undefined" ? pqHistCatFilter : "all" };
  }
  if (historySubjectId && historyInspectUserId) {
    return {
      type: "historyReview",
      subId: historySubjectId,
      userId: historyInspectUserId,
      authorFilter: historyAuthorFilter || "all",
      statusFilter: historyStatusFilter || "all"
    };
  }
  if (historySubjectId) return { type: "historySubject", subId: historySubjectId };
  if (historyFolder) {
    return { type: "historyFolder", folder: historyFolder, groupTypeFilter: historyGroupTypeFilter || "all" };
  }
  const tabObj = { type: "tab", tab: activeTab || "create" };
  if (tabObj.tab === "stats") {
    if (typeof statsScopeFilter !== "undefined") tabObj.statsScopeFilter = statsScopeFilter;
    if (typeof vaultSourceFilter !== "undefined") tabObj.vaultSourceFilter = vaultSourceFilter;
    if (typeof vaultCategoryFilter !== "undefined") tabObj.vaultCategoryFilter = vaultCategoryFilter;
    if (typeof vaultFilter !== "undefined") tabObj.vaultFilter = vaultFilter;
    if (typeof vaultSubjectFilter !== "undefined") tabObj.vaultSubjectFilter = vaultSubjectFilter;
  }
  return tabObj;
}

function cbtUiBackOr(fallbackFn) {
  if (typeof haptic === "function") haptic(8);
  if (cbtNavIdx > 0 && Array.isArray(cbtNavStack) && cbtNavStack[cbtNavIdx - 1] && cbtNavStack[cbtNavIdx - 1].type !== "overlay") {
    try {
      window.history.back();
      return;
    } catch (_) {}
  }
  if (typeof fallbackFn === "function") fallbackFn();
}
window.cbtUiBackOr = cbtUiBackOr;

function cbtResetNavRoot(route) {
  const rootRoute = { ...(route || { type: "tab", tab: "create" }), scrollY: 0 };
  const oldIdx = cbtNavIdx;
  cbtNavStack = [rootRoute];
  cbtNavIdx = 0;
  cbtPendingOverlayPop = false;
  cbtPendingForwardAfterRoot = null;
  cbtExamBackConfirmOpen = false;
  cbtExamNeedsRearm = false;
  if (cbtPendingOverlayTimer) { clearTimeout(cbtPendingOverlayTimer); cbtPendingOverlayTimer = null; }

  // P1-6 Fix: If a history.go(-oldIdx) is already in flight, update target root without cancelling it!
  if (cbtPendingRootReplace) {
    cbtPendingRootReplace = rootRoute;
    cbtPersistNavStack();
    return;
  }

  if (oldIdx > 0) {
    cbtPendingRootReplace = rootRoute;
    try { window.history.go(-oldIdx); } catch (_) { cbtPendingRootReplace = null; }
  } else {
    cbtPendingRootReplace = null;
    try {
      window.history.replaceState({ cbtNav: true, idx: 0, route: rootRoute }, "", cbtBaseUrl());
    } catch (_) {}
  }
  cbtPersistNavStack();
}

function cbtSyncNavStackOnRefresh(defaultParentRoute, currentRoute) {
  const curR = { ...(currentRoute || { type: "tab", tab: "create" }), scrollY: currentRoute && currentRoute.scrollY ? currentRoute.scrollY : 0 };
  const histSt = window.history.state;
  const saved = cbtLoadPersistedNavStack();

  cbtPendingOverlayPop = false;
  cbtPendingForwardAfterRoot = null;
  cbtPendingRootReplace = null;
  cbtExamBackConfirmOpen = false;
  cbtExamNeedsRearm = false;
  cbtDirectOverlayNeedsRearm = null;
  if (cbtPendingOverlayTimer) { clearTimeout(cbtPendingOverlayTimer); cbtPendingOverlayTimer = null; }

  // 1. Browser ALREADY preserves pre-refresh user-activated history entries (idx >= 1)!
  //    NEVER call pushState/replaceState on page load — Chrome skips unactivated pushState entries!
  if (histSt && histSt.cbtNav && typeof histSt.idx === "number" && histSt.idx > 0) {
    let stack = [];
    if (saved && Array.isArray(saved.stack) && saved.stack.length) {
      stack = saved.stack.slice(0, histSt.idx + 1).map((x) => ({ ...x }));
    }
    const fallbackParent = { ...(defaultParentRoute || { type: "tab", tab: "create" }), scrollY: 0 };
    while (stack.length < histSt.idx) {
      stack.push(stack.length === 0 ? { type: "tab", tab: fallbackParent.tab || "history", scrollY: 0 } : { ...fallbackParent });
    }
    if (stack.length === histSt.idx) {
      stack.push(curR);
    } else {
      stack[histSt.idx] = { ...stack[histSt.idx], ...curR };
    }
    if (!stack[histSt.idx - 1] || stack[histSt.idx - 1].type === "overlay") {
      stack[histSt.idx - 1] = fallbackParent;
    }
    cbtNavStack = stack;
    cbtNavIdx = histSt.idx;
    cbtPersistNavStack();
    cbtPersistSessionRoute(curR);
    return true;
  }

  // 2. Edge case: browser is at idx 0 on an active exam (e.g., refreshed while back-confirm popup was open).
  //    Do NOT call pushState without user gesture — arm via cbtExamNeedsRearm on first real tap!
  if (cbtIsExamRoute(curR)) {
    const parentR = { ...(defaultParentRoute || { type: "tab", tab: "create" }), scrollY: 0 };
    cbtNavStack = [parentR];
    cbtNavIdx = 0;
    cbtExamNeedsRearm = true;
    try {
      window.history.replaceState({ cbtNav: true, idx: 0, route: parentR }, "", cbtBaseUrl());
    } catch (_) {}
    cbtPersistNavStack();
    cbtPersistSessionRoute(curR);
    return false;
  }

  // 3. Root tab or sub-page landed at idx 0
  cbtResetNavRoot(curR);
  cbtPersistNavStack();
  cbtPersistSessionRoute(curR);
  return true;
}

function cbtRestoreParentStackForDirectOverlay(fallbackParentRoute) {
  const saved = cbtLoadPersistedNavStack();
  cbtPendingOverlayPop = false;
  cbtPendingForwardAfterRoot = null;
  cbtPendingRootReplace = null;
  cbtExamBackConfirmOpen = false;
  cbtExamNeedsRearm = false;
  if (cbtPendingOverlayTimer) { clearTimeout(cbtPendingOverlayTimer); cbtPendingOverlayTimer = null; }

  // Restore in-memory parent nav stack WITHOUT touching window.history (keeps existing cbtUvDirect intact!)
  if (saved && Array.isArray(saved.stack) && saved.stack.length) {
    cbtNavStack = saved.stack.map((x) => ({ ...x }));
    cbtNavIdx = Math.max(0, Math.min(Number(saved.idx) || 0, cbtNavStack.length - 1));
  } else {
    const p = { ...(fallbackParentRoute || { type: "tab", tab: "history" }), scrollY: 0 };
    cbtNavStack = [p];
    cbtNavIdx = 0;
  }
  cbtPersistNavStack();
}

function cbtSetExamRefreshNavStack(parentRoute, examRoute) {
  return cbtSyncNavStackOnRefresh(parentRoute, examRoute);
}

function cbtNavToRootTab(tab) {
  if (cbtIsRestoring || !currentUser) return 0;
  const targetTab = tab || "create";

  if (cbtNavIdx === 1 && cbtNavStack[0] && cbtNavStack[0].type === "tab" && cbtNavStack[0].tab === targetTab) {
    const savedY = cbtNavStack[0].scrollY || 0;
    cbtNavIdx = 0;
    cbtNavStack = [cbtNavStack[0]];
    cbtIgnoreNextPop++;
    try { window.history.back(); } catch (_) {}
    cbtPersistSessionRoute(cbtNavStack[0]);
    cbtPersistNavStack();
    return savedY;
  }

  const rootR = { type: "tab", tab: targetTab };
  cbtResetNavRoot(rootR);
  cbtPersistSessionRoute(rootR);
  return 0;
}

function cbtNavRecord(route) {
  if (cbtIsRestoring || !route || !currentUser) return { action: "noop", scrollY: 0 };

  if (cbtPendingRootReplace) {
    cbtPendingForwardAfterRoot = route;
    return { action: "queued", scrollY: 0 };
  }

  if (cbtPendingOverlayPop) {
    cbtPendingOverlayPop = false;
    if (cbtPendingOverlayTimer) { clearTimeout(cbtPendingOverlayTimer); cbtPendingOverlayTimer = null; }
    const nextEntry = { ...route, scrollY: 0 };
    cbtNavStack[cbtNavIdx] = nextEntry;
    try {
      window.history.replaceState({ cbtNav: true, idx: cbtNavIdx, route: nextEntry }, "", cbtNavIdx > 0 ? `#s${cbtNavIdx}` : cbtBaseUrl());
    } catch (_) {}
    if (nextEntry.type !== "overlay") { cbtPersistSessionRoute(nextEntry); cbtPersistNavStack(); }
    return { action: "replace", scrollY: 0 };
  }

  const cur = cbtNavStack[cbtNavIdx];
  const nextKey = cbtRouteKey(route);

  if (cur && cbtRouteKey(cur) === nextKey) {
    if (route.examFilter) cur.examFilter = route.examFilter;
    if (cur.type !== "overlay") cbtPersistSessionRoute(cur);
    return { action: "same", scrollY: cbtGetScrollY() };
  }

  if (cbtNavIdx > 0 && cbtRouteKey(cbtNavStack[cbtNavIdx - 1]) === nextKey) {
    cbtNavIdx--;
    cbtNavStack = cbtNavStack.slice(0, cbtNavIdx + 1);
    const prevEntry = cbtNavStack[cbtNavIdx];
    cbtIgnoreNextPop++;
    try { window.history.back(); } catch (_) {}
    if (prevEntry && prevEntry.type !== "overlay") { cbtPersistSessionRoute(prevEntry); cbtPersistNavStack(); }
    return { action: "back", scrollY: prevEntry.scrollY || 0, restoredEntry: prevEntry };
  }

  if (cbtIsExamRoute(cur) && route.type !== "overlay") {
    const nextEntry = { ...route, scrollY: 0 };
    cbtNavStack[cbtNavIdx] = nextEntry;
    try {
      window.history.replaceState({ cbtNav: true, idx: cbtNavIdx, route: nextEntry }, "", cbtNavIdx > 0 ? `#s${cbtNavIdx}` : cbtBaseUrl());
    } catch (_) {}
    cbtPersistSessionRoute(nextEntry);
    cbtPersistNavStack();
    return { action: "replace", scrollY: 0 };
  }

  cbtSnapshotCurrentEntry();

  const nextEntry = { ...route, scrollY: 0 };
  cbtNavIdx++;
  cbtNavStack = cbtNavStack.slice(0, cbtNavIdx);
  cbtNavStack.push(nextEntry);
  try {
    window.history.pushState({ cbtNav: true, idx: cbtNavIdx, route: nextEntry }, "", `#s${cbtNavIdx}`);
  } catch (_) {}
  if (nextEntry.type !== "overlay") { cbtPersistSessionRoute(nextEntry); cbtPersistNavStack(); }
  return { action: "push", scrollY: 0 };
}

function cbtScheduleOverlayPop(overlayName) {
  if (cbtIsRestoring) return;
  const cur = cbtNavStack[cbtNavIdx];
  if (!cur || cur.type !== "overlay" || cur.name !== overlayName) return;

  cbtPendingOverlayPop = true;
  if (cbtPendingOverlayTimer) clearTimeout(cbtPendingOverlayTimer);
  cbtPendingOverlayTimer = setTimeout(() => {
    cbtPendingOverlayTimer = null;
    if (!cbtPendingOverlayPop) return;
    cbtPendingOverlayPop = false;
    if (cbtNavIdx > 0) {
      cbtNavIdx--;
      cbtNavStack = cbtNavStack.slice(0, cbtNavIdx + 1);
      cbtIgnoreNextPop++;
      try { window.history.back(); } catch (_) {}
    }
  }, 0);
}

function cbtHideOverlaysSilent() {
  const m = document.getElementById("modal-overlay");
  if (m) m.classList.add("hidden");
  const p = document.getElementById("palette-overlay");
  if (p) p.classList.add("hidden");
  cbtExamBackConfirmOpen = false;
  cbtShieldActiveModalSnap = null;
  cbtSyncBodyModalLock();
}

function cbtCleanAllModesForRestore(keepExamChrome = false) {
  stopAllTimers();
  if (typeof stopPersonalQuizMode === "function") stopPersonalQuizMode();
  if (typeof stopPyqMode === "function") stopPyqMode();
  if (typeof revQuizActive !== "undefined") revQuizActive = false;
  activeQuestionId = null;
  builderSubjectId = null;
  examSubjectId = null;
  historyFolder = null;
  historySubjectId = null;
  historyInspectUserId = null;
  if (typeof pqReviewQuizId !== "undefined") pqReviewQuizId = null;
  if (typeof pqHistoryViewActive !== "undefined") pqHistoryViewActive = false;
  if (typeof pyqViewActive !== "undefined") pyqViewActive = false;
  if (typeof pyqCurrentSubject !== "undefined") pyqCurrentSubject = null;
  if (typeof pyqReviewId !== "undefined") pyqReviewId = null;
  if (typeof pyqReadState !== "undefined") pyqReadState = null;
  if (typeof pyqStudio !== "undefined") pyqStudio = null;
  if (typeof pyqAuditState !== "undefined") pyqAuditState = null;
  if (typeof pyqWrongRetryActiveSnap !== "undefined") pyqWrongRetryActiveSnap = null;
  if (!keepExamChrome) setExamChrome(false);
  cbtHideOverlaysSilent();
}

function cbtSetNavActiveTab(tab) {
  activeTab = tab;
  document.querySelectorAll(".nav-item").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });
  updateLiveNavDot();
}
window.cbtSetNavActiveTab = cbtSetNavActiveTab;

function cbtRestoreRouteFast(route, opts = {}) {
  if (!route || !currentUser) return Promise.resolve();
  const forceFresh = Boolean(opts && opts.forceFresh);
  const targetScrollY = route.scrollY || 0;
  cbtIsRestoring = true;
  let asyncPromise = null;

  const isFullScreenTarget = cbtIsFullScreenRoute(route);
  try {
    cbtCleanAllModesForRestore(isFullScreenTarget);
    if (isFullScreenTarget) setExamChrome(true);

    switch (route.type) {
      case "tab": {
        const t = route.tab || "create";
        cbtSetNavActiveTab(t);
        saveRoute({ view: "tab", tab: t });
        if (t === "live") {
          renderLiveTab();
        } else if (t === "history") {
          if (typeof cbtHydratePyqIndexFromSession === "function") cbtHydratePyqIndexFromSession();
          renderHistoryTab();
          if (forceFresh) {
            Promise.all([
              typeof loadPyqIndex === "function" ? loadPyqIndex(true).catch(() => {}) : Promise.resolve(),
              typeof loadPersonalQuizzes === "function" ? loadPersonalQuizzes(true).catch(() => {}) : Promise.resolve()
            ]).then(() => {
              if (activeTab === "history" && !historyFolder && !historySubjectId && !(typeof pyqViewActive !== "undefined" && pyqViewActive) && !(typeof pqReviewQuizId !== "undefined" && pqReviewQuizId) && !(typeof cbtUvActive !== "undefined" && cbtUvActive)) {
                const prevY = cbtGetScrollY();
                renderHistoryTab();
                if (prevY > 0) cbtRestoreScroll(prevY);
              }
            });
          }
        } else if (t === "stats" && typeof renderStatsTab === "function") {
          if (route.statsScopeFilter && typeof statsScopeFilter !== "undefined") statsScopeFilter = route.statsScopeFilter;
          if (route.vaultSourceFilter && typeof vaultSourceFilter !== "undefined") vaultSourceFilter = route.vaultSourceFilter;
          if (route.vaultCategoryFilter && typeof vaultCategoryFilter !== "undefined") vaultCategoryFilter = route.vaultCategoryFilter;
          if (route.vaultFilter && typeof vaultFilter !== "undefined") vaultFilter = route.vaultFilter;
          if (route.vaultSubjectFilter && typeof vaultSubjectFilter !== "undefined") vaultSubjectFilter = route.vaultSubjectFilter;
          if (typeof cbtHydratePyqIndexFromSession === "function") cbtHydratePyqIndexFromSession();
          // Instant warm render + full fresh cloud reload (Group + PYQ + Cloud Sync) in background!
          asyncPromise = renderStatsTab(false).then(() => {
            if (!forceFresh || !currentUser || activeTab !== "stats") return;
            const uidSnap = currentUser.id;
            Promise.all([
              typeof loadCoreData === "function" ? loadCoreData().catch(() => {}) : Promise.resolve(),
              typeof loadPyqIndex === "function" ? loadPyqIndex(true).catch(() => {}) : Promise.resolve(),
              typeof cbtCloudSyncLoad === "function" ? cbtCloudSyncLoad(true).catch(() => {}) : Promise.resolve()
            ]).then(() => {
              if (!currentUser || currentUser.id !== uidSnap || activeTab !== "stats") return;
              if ((typeof revQuizActive !== "undefined" && revQuizActive) || (typeof cbtBlitzActive !== "undefined" && cbtBlitzActive) || (typeof cbtUvActive !== "undefined" && cbtUvActive)) return;
              const y = cbtGetScrollY();
              if (typeof renderStatsDashboard === "function") renderStatsDashboard();
              if (y > 0) cbtRestoreScroll(y);
            });
          });
        } else {
          renderCreateTab();
        }
        break;
      }

      case "exam": {
        cbtSetNavActiveTab("live");
        asyncPromise = (async () => {
          let sub = db.subjects.find((s) => s.id === route.subId);
          if (!sub || sub.status !== "live") {
            await loadCoreData();
            sub = db.subjects.find((s) => s.id === route.subId);
          }
          if (sub && sub.status === "live" && !hasSubmittedStatus(sub.id, currentUser.id) && !isSubjectTimeLocked(sub)) {
            cbtShieldPromptShown = true;
            cbtSetExamRefreshNavStack({ type: "tab", tab: "live" }, route);
            await startOrResumeExam(sub.id, route.authorId || null, route.qIndex || 0);
          } else if (sub && hasSubmittedStatus(sub.id, currentUser.id)) {
            await jumpToMyResult(sub.id);
          } else {
            setExamChrome(false);
            cbtSetNavActiveTab("live");
            renderLiveTab();
            cbtResetNavRoot({ type: "tab", tab: "live" });
          }
        })();
        break;
      }

      case "pqExam": {
        cbtSetNavActiveTab("history");
        asyncPromise = (async () => {
          const snap = cbtReadExamShield("pq");
          const hasSnap = Boolean(snap && snap.quizId === route.quizId);
          if (hasSnap || route.quizId) {
            cbtShieldPromptShown = true;
            cbtSetExamRefreshNavStack({ type: "personalHistory" }, { type: "pqExam", quizId: route.quizId });
            await startPersonalExam(route.quizId, hasSnap ? Boolean(snap.isReattempt) : Boolean(route.isReattempt));
            if ((typeof pqActiveQuiz === "undefined" || !pqActiveQuiz) && typeof openPersonalHistoryView === "function") {
              setExamChrome(false);
              await openPersonalHistoryView(false);
              cbtResetNavRoot({ type: "personalHistory" });
            }
          } else if (typeof openPersonalHistoryView === "function") {
            setExamChrome(false);
            await openPersonalHistoryView(true);
            cbtResetNavRoot({ type: "personalHistory" });
          }
        })();
        break;
      }

      case "pyqExam": {
        cbtSetNavActiveTab("history");
        asyncPromise = (async () => {
          const snap = cbtReadExamShield("pyq");
          const hasSnap = Boolean(snap && snap.pyqId === route.pyqId);
          if (hasSnap || route.pyqId) {
            cbtShieldPromptShown = true;
            const optsPyq = hasSnap && snap.isWrongRetry && Array.isArray(snap.wrongOnlyIds) && snap.wrongOnlyIds.length
              ? { wrongOnlyIds: snap.wrongOnlyIds }
              : {};
            cbtSetExamRefreshNavStack({ type: "tab", tab: "history" }, { type: "pyqExam", pyqId: route.pyqId });
            await startPyqExam(route.pyqId, optsPyq);
            if (typeof pyqActiveMeta === "undefined" || !pyqActiveMeta) {
              setExamChrome(false);
              cbtSetNavActiveTab("history");
              renderHistoryTab();
              cbtResetNavRoot({ type: "tab", tab: "history" });
            }
          } else {
            setExamChrome(false);
            cbtSetNavActiveTab("history");
            renderHistoryTab();
            cbtResetNavRoot({ type: "tab", tab: "history" });
          }
        })();
        break;
      }

      case "blitz": {
        const bOrigin = route.originTab === "history" ? "history" : "stats";
        if (typeof cbtRestoreBlitzFromReload === "function" && cbtRestoreBlitzFromReload()) {
          const isBlitzDone = Boolean(typeof cbtBlitzRun !== "undefined" && cbtBlitzRun && cbtBlitzRun.finished);
          const parentR = { type: "tab", tab: (typeof cbtBlitzRun !== "undefined" && cbtBlitzRun && cbtBlitzRun.originTab) || bOrigin };
          cbtSyncNavStackOnRefresh(parentR, { type: "blitz", finished: isBlitzDone, originTab: parentR.tab });
          if (isBlitzDone && forceFresh && typeof cbtCloudSyncLoad === "function") {
            cbtCloudSyncLoad(true).catch(() => {});
          }
        } else {
          setExamChrome(false);
          cbtSetNavActiveTab(bOrigin);
          if (bOrigin === "history") renderHistoryTab();
          else if (typeof renderStatsTab === "function") asyncPromise = renderStatsTab(false);
          cbtResetNavRoot({ type: "tab", tab: bOrigin });
        }
        break;
      }

      case "revQuiz": {
        if (cbtRestoreRevQuizFromReload()) {
          const isRevDone = Boolean(typeof revQuizFinished !== "undefined" && revQuizFinished);
          const backSub = (typeof revQuizMeta !== "undefined" && revQuizMeta && revQuizMeta.backToSubId) || null;
          const parentR = backSub ? { type: "historySubject", subId: backSub } : { type: "tab", tab: "stats" };
          cbtSyncNavStackOnRefresh(parentR, { type: "revQuiz", finished: isRevDone, backToSubId: backSub });
        } else {
          setExamChrome(false);
          cbtSetNavActiveTab("stats");
          if (typeof renderStatsTab === "function") asyncPromise = renderStatsTab(false);
          cbtResetNavRoot({ type: "tab", tab: "stats" });
        }
        break;
      }

      case "pyqWrongRetry": {
        cbtSetNavActiveTab("history");
        if (typeof cbtRestorePyqWrongRetryFromReload === "function" && cbtRestorePyqWrongRetryFromReload()) {
          if (forceFresh && typeof loadPyqIndex === "function") loadPyqIndex(true).catch(() => {});
        } else if (route.pyqId && typeof openPyqReview === "function") {
          asyncPromise = openPyqReview(route.pyqId);
        } else {
          renderHistoryTab();
        }
        break;
      }

      case "uvViewer": {
        asyncPromise = (async () => {
          const restoreIdx = Math.max(0, Number(route.idx) || 0);
          const restorePicks = route.localPicks && typeof route.localPicks === "object" ? { ...route.localPicks } : {};
          const restoreMode = route.mode === "practice" ? "practice" : "solution";
          const restoreStatus = route.statusFilter || "all";

          cbtSetNavActiveTab(route.source === "vault" ? "stats" : "history");
          const applyUvStateAfterOpen = () => {
            if (typeof cbtUvActive !== "undefined" && cbtUvActive && typeof cbtUvState !== "undefined" && cbtUvState && cbtUvState.items.length) {
              cbtUvState.idx = Math.max(0, Math.min(restoreIdx, cbtUvState.items.length - 1));
              if (restoreMode === "practice" || route.finished) cbtUvState.localPicks = restorePicks;
              if (route.finished) {
                cbtUvState.finished = true;
                cbtUvState.streakCredited = true;
                setExamChrome(false);
              }
              const stg = document.getElementById("cbt-uv-stage");
              if (stg) stg.dataset.shellSig = "";
              if (typeof cbtUvRenderScreen === "function") cbtUvRenderScreen();
            }
          };

          if (route.source === "pyq" && route.pyqId && typeof openPyqReviewViewer === "function") {
            const hadIdx = typeof cbtHydratePyqIndexFromSession === "function" && cbtHydratePyqIndexFromSession();
            const isSlimPyq = Boolean(typeof pyqIndexCache !== "undefined" && pyqIndexCache.attempts && pyqIndexCache.attempts[route.pyqId] && pyqIndexCache.attempts[route.pyqId]._slim);
            const needFullIdx = !hadIdx || isSlimPyq;
            await Promise.all([
              needFullIdx && typeof loadPyqIndex === "function" ? loadPyqIndex(forceFresh || isSlimPyq) : Promise.resolve(),
              typeof fetchPyqQuestions === "function" ? fetchPyqQuestions(route.pyqId, forceFresh) : Promise.resolve()
            ]);
            if (!needFullIdx && forceFresh && typeof loadPyqIndex === "function") loadPyqIndex(true).catch(() => {});
            pyqViewActive = true;
            pyqReviewId = route.pyqId;
            if (route.sectionFilter) pyqReviewSectionFilter = route.sectionFilter;
            window.__cbtUvFromRefresh = true;
            try { openPyqReviewViewer(restoreMode, restoreStatus); } finally { window.__cbtUvFromRefresh = false; }
            applyUvStateAfterOpen();
          } else if (route.source === "personal" && route.quizId && typeof openPersonalQuizViewer === "function") {
            if (typeof fetchSinglePersonalQuiz === "function") {
              await fetchSinglePersonalQuiz(route.quizId);
              if (typeof loadPersonalQuizzes === "function") loadPersonalQuizzes(true).catch(() => {});
            } else if (typeof loadPersonalQuizzes === "function") {
              await loadPersonalQuizzes(forceFresh);
            }
            pqReviewQuizId = route.quizId;
            window.__cbtUvFromRefresh = true;
            try { openPersonalQuizViewer(route.quizId, restoreMode, restoreStatus); } finally { window.__cbtUvFromRefresh = false; }
            applyUvStateAfterOpen();
          } else if (route.source === "group" && route.subId && route.userId && typeof openHistoryReviewViewer === "function") {
            if (forceFresh) await loadCoreData();
            const sub = db.subjects.find((s) => s.id === route.subId);
            if (sub && await fetchHistorySubjectData(route.subId)) {
              historyFolder = getTestFolderKey(sub);
              historySubjectId = route.subId;
              historyInspectUserId = route.userId;
              historyAuthorFilter = route.authorFilter || "all";
              window.__cbtUvFromRefresh = true;
              try { openHistoryReviewViewer(restoreMode, restoreStatus); } finally { window.__cbtUvFromRefresh = false; }
              applyUvStateAfterOpen();
            } else {
              setExamChrome(false);
              renderHistoryTab();
            }
          } else if (route.source === "group_reattempt" && route.subId && typeof startTestReattemptPractice === "function") {
            if (forceFresh) await loadCoreData();
            if (await fetchHistorySubjectData(route.subId)) {
              historySubjectId = route.subId;
              window.__cbtUvFromRefresh = true;
              try { startTestReattemptPractice(route.subId); } finally { window.__cbtUvFromRefresh = false; }
              applyUvStateAfterOpen();
            } else {
              setExamChrome(false);
              renderHistoryTab();
            }
          } else if (route.source === "vault" && typeof openVaultQuickViewer === "function") {
            cbtSetNavActiveTab("stats");
            if (typeof ensureStatsDataLoaded === "function") {
              await ensureStatsDataLoaded(forceFresh, true);
            } else if (typeof renderStatsTab === "function") {
              await renderStatsTab(forceFresh);
            }
            if (route.vaultSourceFilter) vaultSourceFilter = route.vaultSourceFilter;
            if (route.vaultCategoryFilter) vaultCategoryFilter = route.vaultCategoryFilter;
            if (route.vaultFilter) vaultFilter = route.vaultFilter;
            if (route.vaultSubjectFilter) vaultSubjectFilter = route.vaultSubjectFilter;
            window.__cbtUvFromRefresh = true;
            try { await openVaultQuickViewer(restoreMode); } finally { window.__cbtUvFromRefresh = false; }
            applyUvStateAfterOpen();
          } else {
            setExamChrome(false);
            cbtSetNavActiveTab("history");
            renderHistoryTab();
          }
        })();
        break;
      }

      case "builder": {
        cbtSetNavActiveTab("create");
        asyncPromise = (async () => {
          if (forceFresh || !db.subjects.some((s) => s.id === route.subId)) {
            await loadCoreData();
          }
          const sub = db.subjects.find((s) => s.id === route.subId && s.status === "draft");
          if (!sub) { renderCreateTab(); return; }
          builderSubjectId = route.subId;
          editingQuestionId = null;
          if (!forceFresh && db.sets[`${route.subId}_${currentUser.id}`]) {
            renderBuilderView();
          } else {
            await openBuilder(route.subId);
          }
        })();
        break;
      }

      case "historyFolder": {
        cbtSetNavActiveTab("history");
        historyFolder = route.folder || "Group Test";
        if (route.groupTypeFilter) historyGroupTypeFilter = route.groupTypeFilter;
        saveRoute({ view: "historyFolder", tab: "history", folder: historyFolder });
        renderHistoryTab();
        break;
      }

      case "historySubject": {
        cbtSetNavActiveTab("history");
        asyncPromise = (async () => {
          if (forceFresh || !db.subjects.some((s) => s.id === route.subId)) {
            await loadCoreData();
          }
          const sub = db.subjects.find((s) => s.id === route.subId);
          if (!sub) { renderHistoryTab(); return; }
          historyFolder = getTestFolderKey(sub);
          historySubjectId = route.subId;
          historyInspectUserId = null;
          saveRoute({ view: "historySubject", tab: "history", subId: route.subId });
          const hasLoadedAttempt = Object.keys(db.attempts).some((k) => k.startsWith(`${route.subId}_`));
          const canViewFast = sub.status === "completed" || hasSubmittedStatus(route.subId, currentUser.id);
          if (!forceFresh && canViewFast && hasLoadedAttempt) {
            renderHistoryLeaderboard(true);
          } else {
            const unlocked = await fetchHistorySubjectData(route.subId);
            renderHistoryLeaderboard(unlocked);
          }
        })();
        break;
      }

      case "historyReview": {
        cbtSetNavActiveTab("history");
        asyncPromise = (async () => {
          if (forceFresh || !db.subjects.some((s) => s.id === route.subId)) {
            await loadCoreData();
          }
          const sub = db.subjects.find((s) => s.id === route.subId);
          if (!sub) { renderHistoryTab(); return; }
          historyFolder = getTestFolderKey(sub);
          historySubjectId = route.subId;
          historyInspectUserId = route.userId;
          if (route.authorFilter) historyAuthorFilter = route.authorFilter;
          if (route.statusFilter) historyStatusFilter = route.statusFilter;
          if (!forceFresh && getAttempt(route.subId, route.userId)) {
            renderHistoryReview();
          } else {
            const unlocked = await fetchHistorySubjectData(route.subId);
            if (unlocked && getAttempt(route.subId, route.userId)) {
              renderHistoryReview();
            } else {
              renderHistoryLeaderboard(unlocked);
            }
          }
        })();
        break;
      }

      case "personalHistory": {
        cbtSetNavActiveTab("history");
        if (route.catFilter && typeof pqHistCatFilter !== "undefined") pqHistCatFilter = route.catFilter;
        if (!forceFresh && typeof pqCache !== "undefined" && pqCache.uid === currentUser.id && typeof renderPersonalHistoryList === "function") {
          renderPersonalHistoryList();
        } else if (typeof openPersonalHistoryView === "function") {
          asyncPromise = openPersonalHistoryView(forceFresh);
        }
        break;
      }

      case "personalReview": {
        cbtSetNavActiveTab("history");
        asyncPromise = (async () => {
          let found = typeof pqCache !== "undefined" && pqCache.uid === currentUser.id && pqCache.list.some((x) => x.id === route.quizId);
          if (forceFresh || !found) {
            if (typeof fetchSinglePersonalQuiz === "function") {
              const singleQ = await fetchSinglePersonalQuiz(route.quizId);
              found = Boolean(singleQ);
              if (typeof loadPersonalQuizzes === "function") loadPersonalQuizzes(true).catch(() => {});
            } else if (typeof loadPersonalQuizzes === "function") {
              await loadPersonalQuizzes(forceFresh);
              found = typeof pqCache !== "undefined" && pqCache.list.some((x) => x.id === route.quizId);
            }
          }
          if (found && typeof renderPersonalQuizReview === "function") {
            pqReviewQuizId = route.quizId;
            renderPersonalQuizReview();
          } else if (typeof openPersonalHistoryView === "function") {
            await openPersonalHistoryView(false);
          }
        })();
        break;
      }

      case "pyqFull": {
        cbtSetNavActiveTab("history");
        const ef = route.examFilter || "all";
        const hydrated = forceFresh && typeof cbtHydratePyqIndexFromSession === "function" ? cbtHydratePyqIndexFromSession() : false;
        if ((!forceFresh || hydrated) && typeof pyqIndexCache !== "undefined" && pyqIndexCache.uid === currentUser.id && typeof renderPyqFullMocksList === "function") {
          pyqViewActive = true;
          pyqCurrentFullFilter = ef;
          renderPyqFullMocksList();
          if (forceFresh && typeof loadPyqIndex === "function") {
            const uidSnap = currentUser.id;
            loadPyqIndex(true).then(() => {
              if (!currentUser || currentUser.id !== uidSnap || !pyqViewActive || pyqCurrentSubject || pyqReviewId || pyqActiveMeta) return;
              const y = cbtGetScrollY();
              renderPyqFullMocksList();
              cbtRestoreScroll(y);
            }).catch(() => {});
          }
        } else if (typeof openPyqFullMocksView === "function") {
          asyncPromise = openPyqFullMocksView(ef, forceFresh);
        }
        break;
      }

      case "pyqSubject": {
        cbtSetNavActiveTab("history");
        const hydrated = forceFresh && typeof cbtHydratePyqIndexFromSession === "function" ? cbtHydratePyqIndexFromSession() : false;
        if ((!forceFresh || hydrated) && typeof pyqIndexCache !== "undefined" && pyqIndexCache.uid === currentUser.id && typeof renderPyqSubjectChapterList === "function") {
          pyqViewActive = true;
          pyqCurrentSubject = route.subject;
          pyqChapterExamTagFilter = route.examTagFilter || "all";
          renderPyqSubjectChapterList();
          if (forceFresh && typeof loadPyqIndex === "function") {
            const uidSnap = currentUser.id;
            const subSnap = route.subject;
            loadPyqIndex(true).then(() => {
              if (!currentUser || currentUser.id !== uidSnap || !pyqViewActive || pyqCurrentSubject !== subSnap || pyqReviewId || pyqActiveMeta) return;
              const y = cbtGetScrollY();
              renderPyqSubjectChapterList();
              cbtRestoreScroll(y);
            }).catch(() => {});
          }
        } else if (typeof openPyqSubjectView === "function") {
          asyncPromise = openPyqSubjectView(route.subject, forceFresh).then(() => {
            if (route.examTagFilter && route.examTagFilter !== "all" && typeof pyqChapterExamTagFilter !== "undefined") {
              pyqChapterExamTagFilter = route.examTagFilter;
              if (typeof renderPyqSubjectChapterList === "function") renderPyqSubjectChapterList();
            }
          });
        }
        break;
      }

      case "pyqReview": {
        cbtSetNavActiveTab("history");
        asyncPromise = (async () => {
          const hydrated = forceFresh && typeof cbtHydratePyqIndexFromSession === "function" ? cbtHydratePyqIndexFromSession() : false;
          const isSlimPyq = Boolean(typeof pyqIndexCache !== "undefined" && pyqIndexCache.attempts && pyqIndexCache.attempts[route.pyqId] && pyqIndexCache.attempts[route.pyqId]._slim);
          const needIdx = isSlimPyq || (!hydrated && (forceFresh || typeof pyqIndexCache === "undefined" || pyqIndexCache.uid !== currentUser.id));
          const needBank = forceFresh || typeof pyqBankCache === "undefined" || !pyqBankCache[route.pyqId];
          await Promise.all([
            needIdx && typeof loadPyqIndex === "function" ? loadPyqIndex(forceFresh || isSlimPyq) : Promise.resolve(),
            needBank && typeof fetchPyqQuestions === "function" ? fetchPyqQuestions(route.pyqId, forceFresh) : Promise.resolve()
          ]);
          if (typeof renderPyqReviewScreen === "function") {
            pyqViewActive = true;
            pyqReviewId = route.pyqId;
            if (route.sectionFilter) pyqReviewSectionFilter = route.sectionFilter;
            if (route.statusFilter) pyqReviewStatusFilter = route.statusFilter;
            renderPyqReviewScreen();
          }
          if (hydrated && forceFresh && typeof loadPyqIndex === "function") {
            loadPyqIndex(true).catch(() => {});
          }
        })();
        break;
      }

      case "pyqRead": {
        cbtSetNavActiveTab("history");
        asyncPromise = (async () => {
          const hydrated = forceFresh && typeof cbtHydratePyqIndexFromSession === "function" ? cbtHydratePyqIndexFromSession() : false;
          const needIdx = !hydrated && (forceFresh || typeof pyqIndexCache === "undefined" || pyqIndexCache.uid !== currentUser.id);
          const needBank = forceFresh || typeof pyqBankCache === "undefined" || !pyqBankCache[route.pyqId];
          await Promise.all([
            needIdx && typeof loadPyqIndex === "function" ? loadPyqIndex(forceFresh) : Promise.resolve(),
            needBank && typeof fetchPyqQuestions === "function" ? fetchPyqQuestions(route.pyqId, forceFresh) : Promise.resolve()
          ]);
          const meta = typeof pyqIndexCache !== "undefined" && pyqIndexCache.metas.find((m) => m.id === route.pyqId);
          if (meta && typeof pyqBankCache !== "undefined" && pyqBankCache[route.pyqId] && typeof renderPyqReadMode === "function") {
            pyqViewActive = true;
            pyqReadState = {
              meta,
              questions: pyqBankCache[route.pyqId],
              showAnswers: route.showAnswers !== false,
              secFilter: route.secFilter || "all"
            };
            renderPyqReadMode();
          } else {
            renderHistoryTab();
          }
          if (hydrated && forceFresh && typeof loadPyqIndex === "function") {
            loadPyqIndex(true).catch(() => {});
          }
        })();
        break;
      }

      case "pyqStudio": {
        if (currentUser.role === "admin" && typeof openPyqUploadStudio === "function") {
          cbtSetNavActiveTab(route.originTab || (route.editId || route.presetSubject ? "history" : "create"));
          asyncPromise = openPyqUploadStudio(route.studioType || "chapter", route.editId || null, route.presetSubject || null);
        } else {
          cbtSetNavActiveTab("create");
          renderCreateTab();
        }
        break;
      }

      case "pyqAudit": {
        if (currentUser.role === "admin" && typeof openPyqBulkAudit === "function") {
          asyncPromise = openPyqBulkAudit(route.scopeType || "chapter", route.scopeKey || "", forceFresh);
        } else {
          cbtSetNavActiveTab("history");
          renderHistoryTab();
        }
        break;
      }

      default: {
        cbtSetNavActiveTab("create");
        renderCreateTab();
        break;
      }
    }

    if (asyncPromise && typeof asyncPromise.then === "function") {
      return asyncPromise
        .then(() => {
          if (!cbtIsFullScreenRoute(route)) {
            cbtRestoreScroll(targetScrollY);
          }
        })
        .catch(() => {})
        .finally(() => {
          cbtIsRestoring = false;
        });
    } else {
      if (!cbtIsFullScreenRoute(route)) {
        cbtRestoreScroll(targetScrollY);
      }
      cbtIsRestoring = false;
      return Promise.resolve();
    }
  } catch (err) {
    cbtIsRestoring = false;
    console.error("Route restore error:", err);
    return Promise.resolve();
  }
}

function cbtResumeExamFromBackConfirm() {
  if (cbtOrigCloseModal) cbtOrigCloseModal();
  cbtSyncBodyModalLock();
  cbtExamBackConfirmOpen = false;
  cbtExamNeedsRearm = false;
  const examRoute = cbtGetActiveExamRoute();
  if (examRoute) {
    cbtNavIdx++;
    cbtNavStack = cbtNavStack.slice(0, cbtNavIdx);
    cbtNavStack.push(examRoute);
    try {
      window.history.pushState({ cbtNav: true, idx: cbtNavIdx, route: examRoute }, "", `#s${cbtNavIdx}`);
    } catch (_) {}
    cbtPersistNavStack();
    cbtPersistSessionRoute(examRoute);
  }
}

function cbtConfirmExitExamFromBack() {
  if (cbtOrigCloseModal) cbtOrigCloseModal();
  cbtSyncBodyModalLock();
  cbtExamBackConfirmOpen = false;
  cbtExamNeedsRearm = false;
  // P1-4 Fix: Credit solved Leitner Revision / Flashcard streak & flush cloud sync on early Back exit!
  if (typeof revQuizActive !== "undefined" && revQuizActive) {
    const isHistPrac = Boolean(typeof revQuizMeta !== "undefined" && revQuizMeta && revQuizMeta.backToSubId);
    if (!isHistPrac && typeof revQuizStreakCredited !== "undefined" && !revQuizStreakCredited && typeof revQuizAnswers !== "undefined") {
      const solved = Object.keys(revQuizAnswers || {}).length;
      if (solved > 0 && typeof recordDailyPracticeProgress === "function") {
        recordDailyPracticeProgress(solved);
        revQuizStreakCredited = true;
      }
    }
    try { sessionStorage.removeItem("cbt_rev_reload_v1"); } catch (_) {}
    if (typeof cbtCloudSyncFlushNow === "function") cbtCloudSyncFlushNow();
  }
  const targetRoute = cbtNavStack[cbtNavIdx] || { type: "tab", tab: "live", scrollY: 0 };
  cbtPersistSessionRoute(targetRoute);
  cbtPersistNavStack();
  cbtRestoreRouteFast(targetRoute);
}

function cbtShowExamBackConfirmModal(msgHtml) {
  cbtExamBackConfirmOpen = true;
  if (!cbtOrigOpenModal) return;
  cbtOrigOpenModal(
    "Exam in Progress",
    `<p class="muted" style="margin-bottom:14px;">${msgHtml}</p>
     <div class="btn-row">
       <button type="button" class="btn btn-primary" style="flex:1;" onclick="cbtResumeExamFromBackConfirm()">Continue Exam</button>
       <button type="button" class="btn btn-danger-outline" onclick="cbtConfirmExitExamFromBack()">Exit Exam</button>
     </div>`
  );
  cbtSyncBodyModalLock();
}

function cbtWrapNavFn(fnName, routeBuilder) {
  const orig = window[fnName];
  if (typeof orig !== "function" || orig.__cbtWrapped) return;
  const wrapped = function (...args) {
    let navInfo = { action: "noop", scrollY: 0 };
    if (!cbtIsRestoring) {
      const r = routeBuilder(...args);
      if (r) navInfo = cbtNavRecord(r);
    }
    if (navInfo.action === "back" && navInfo.restoredEntry) {
      cbtRestoreRouteFast(navInfo.restoredEntry);
      return;
    }
    const res = orig.apply(this, args);
    if (navInfo.action !== "same") {
      if (res && typeof res.then === "function") {
        res.then(() => cbtScrollTopInstant()).catch(() => {});
      } else {
        cbtScrollTopInstant();
      }
    }
    return res;
  };
  wrapped.__cbtWrapped = true;
  wrapped.__cbtShieldWrapped = orig.__cbtShieldWrapped;
  window[fnName] = wrapped;
}

function cbtWrapPaletteOpener(fnName) {
  const orig = window[fnName];
  if (typeof orig !== "function" || orig.__cbtWrapped) return;
  const wrapped = function (...args) {
    const ov = document.getElementById("palette-overlay");
    const wasHidden = !ov || ov.classList.contains("hidden");
    const res = orig.apply(this, args);
    if (wasHidden && !cbtIsRestoring) cbtNavRecord({ type: "overlay", name: "palette" });
    cbtSyncBodyModalLock();
    return res;
  };
  wrapped.__cbtWrapped = true;
  window[fnName] = wrapped;
}

function cbtBindAllNavWrappers() {
  if (typeof window.openModal === "function" && !window.openModal.__cbtWrapped) {
    cbtOrigOpenModal = window.openModal;
    const wrappedOpen = function (...args) {
      const ov = document.getElementById("modal-overlay");
      const wasHidden = !ov || ov.classList.contains("hidden");
      const res = cbtOrigOpenModal.apply(this, args);
      if (cbtSkipNextModalNavRecord) {
        cbtSkipNextModalNavRecord = false;
      } else if (wasHidden && !cbtIsRestoring) {
        cbtNavRecord({ type: "overlay", name: "modal" });
      }
      cbtSyncBodyModalLock();
      return res;
    };
    wrappedOpen.__cbtWrapped = true;
    window.openModal = wrappedOpen;
  }

  if (typeof window.closeModal === "function" && !window.closeModal.__cbtWrapped) {
    cbtOrigCloseModal = window.closeModal;
    const wrappedClose = function (...args) {
      const res = cbtOrigCloseModal.apply(this, args);
      cbtSyncBodyModalLock();
      if (cbtShieldActiveModalSnap) {
        const snapToDrop = cbtShieldActiveModalSnap;
        cbtShieldActiveModalSnap = null;
        cbtDiscardShieldSnap(snapToDrop, true);
      }
      if (cbtExamBackConfirmOpen) {
        cbtResumeExamFromBackConfirm();
        return res;
      }
      cbtScheduleOverlayPop("modal");
      return res;
    };
    wrappedClose.__cbtWrapped = true;
    window.closeModal = wrappedClose;

    const modalCloseBtn = document.getElementById("modal-close");
    if (modalCloseBtn) {
      modalCloseBtn.removeEventListener("click", cbtOrigCloseModal);
      modalCloseBtn.addEventListener("click", () => window.closeModal());
    }
  }

  cbtWrapPaletteOpener("openPaletteDrawer");
  cbtWrapPaletteOpener("openPqPaletteDrawer");
  cbtWrapPaletteOpener("openPyqPaletteDrawer");

  if (typeof window.closePaletteDrawer === "function" && !window.closePaletteDrawer.__cbtWrapped) {
    cbtOrigClosePalette = window.closePaletteDrawer;
    const wrappedClosePal = function (...args) {
      const res = cbtOrigClosePalette.apply(this, args);
      cbtSyncBodyModalLock();
      cbtScheduleOverlayPop("palette");
      return res;
    };
    wrappedClosePal.__cbtWrapped = true;
    window.closePaletteDrawer = wrappedClosePal;
  }

  if (typeof window.switchTab === "function" && !window.switchTab.__cbtWrapped) {
    const origSwitch = window.switchTab;
    const wrappedSwitch = function (tab, ...rest) {
      let restoreY = 0;
      if (!cbtIsRestoring) {
        restoreY = cbtNavToRootTab(tab) || 0;
      }
      const res = origSwitch.apply(this, [tab, ...rest]);
      cbtRestoreScroll(restoreY);
      return res;
    };
    wrappedSwitch.__cbtWrapped = true;
    window.switchTab = wrappedSwitch;
  }

  if (typeof window.restoreSavedRoute === "function" && !window.restoreSavedRoute.__cbtWrapped) {
    const origRestore = window.restoreSavedRoute;
    const wrappedRestore = async function (...args) {
      cbtBindAllNavWrappers();
      cbtBindPersonalQuizAntiCheat();
      if (typeof cbtBindExamShieldWrappers === "function") cbtBindExamShieldWrappers();
      const v2Route = cbtGetPersistedSessionRoute();
      // Restore ANY page on Refresh while keeping browser's user-activated Back stack 100% intact!
      if (v2Route && v2Route.type && v2Route.type !== "overlay") {
        const isDirectOverlay = v2Route.type === "uvViewer";
        if (isDirectOverlay) {
          cbtRestoreParentStackForDirectOverlay(cbtGetDefaultParentRoute(v2Route));
        } else {
          cbtSyncNavStackOnRefresh(cbtGetDefaultParentRoute(v2Route), v2Route);
        }
        await cbtRestoreRouteFast(v2Route, { forceFresh: true });
        return;
      }
      cbtIsRestoring = true;
      try {
        await origRestore.apply(this, args);
      } finally {
        cbtIsRestoring = false;
        cbtResetNavRoot(cbtGetCurrentRenderedRoute());
        cbtScrollTopInstant();
      }
    };
    wrappedRestore.__cbtWrapped = true;
    window.restoreSavedRoute = wrappedRestore;
  }

  cbtWrapNavFn("openBuilder", (subId) => ({ type: "builder", subId }));
  cbtWrapNavFn("startOrResumeExam", (subId) => ({ type: "exam", subId }));
  cbtWrapNavFn("openHistoryFolder", (folderKey) => ({ type: "historyFolder", folder: folderKey }));
  cbtWrapNavFn("closeHistoryFolder", () => ({ type: "tab", tab: "history" }));
  cbtWrapNavFn("openHistorySubject", (subId) => ({ type: "historySubject", subId }));
  cbtWrapNavFn("openFriendReview", (userId) => ({ type: "historyReview", subId: historySubjectId, userId }));
  cbtWrapNavFn("jumpToMyResult", (subId) => ({ type: "historyReview", subId, userId: currentUser ? currentUser.id : "" }));

  cbtWrapNavFn("openPersonalHistoryView", () => ({ type: "personalHistory" }));
  cbtWrapNavFn("openPersonalQuizReview", (quizId) => ({ type: "personalReview", quizId }));
  cbtWrapNavFn("startPersonalExam", (quizId) => ({ type: "pqExam", quizId }));
  cbtWrapNavFn("startRevisionQuiz", () => ({ type: "revQuiz" }));

  cbtWrapNavFn("openPyqFullMocksView", (examFilter) => ({ type: "pyqFull", examFilter: examFilter || "all" }));
  cbtWrapNavFn("openPyqSubjectView", (subjectKey) => ({ type: "pyqSubject", subject: subjectKey }));
  cbtWrapNavFn("openPyqReview", (pyqId) => ({ type: "pyqReview", pyqId }));
  cbtWrapNavFn("openPyqReadMode", (pyqId) => ({ type: "pyqRead", pyqId }));
  cbtWrapNavFn("openPyqUploadStudio", (type, editId, presetSubject) => ({ type: "pyqStudio", studioType: type || "chapter", editId: editId || null, presetSubject: presetSubject || null }));
  cbtWrapNavFn("openPyqBulkAudit", (scopeType, scopeKey) => ({ type: "pyqAudit", scopeType: scopeType || "chapter", scopeKey: scopeKey || "" }));
  cbtWrapNavFn("startPyqExam", (pyqId) => ({ type: "pyqExam", pyqId }));
}

function initRealBackHistoryRouter() {
  cbtBindAllNavWrappers();
  if (cbtNavInitDone) return;
  cbtNavInitDone = true;

  const saveBeforeRefresh = () => {
    if (!currentUser) return;
    if (typeof cbtSaveExamShieldNow === "function" && cbtIsAnyExamRunning()) {
      cbtSaveExamShieldNow(true);
    }
    if (typeof cbtSaveBlitzReloadSnap === "function") cbtSaveBlitzReloadSnap();
    if (typeof cbtSavePyqIndexSessionCache === "function") cbtSavePyqIndexSessionCache();
    if (typeof cbtSavePyqAuditSessionSnap === "function") cbtSavePyqAuditSessionSnap();
    cbtSaveRevQuizReloadSnap();
    cbtSnapshotCurrentEntry();
    cbtPersistNavStack();
    const curR = cbtGetCurrentRenderedRoute();
    if (curR && curR.type !== "overlay") {
      const top = cbtNavStack && cbtNavStack[cbtNavIdx];
      const merged = top && cbtRouteKey(top) === cbtRouteKey(curR) ? { ...top, ...curR } : curR;
      cbtPersistSessionRoute(merged);
    }
  };
  window.addEventListener("pagehide", saveBeforeRefresh);
  window.addEventListener("beforeunload", saveBeforeRefresh);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) saveBeforeRefresh();
  });

  document.addEventListener("pointerdown", () => {
    if (cbtDirectOverlayNeedsRearm) {
      const info = cbtDirectOverlayNeedsRearm;
      cbtDirectOverlayNeedsRearm = null;
      try {
        if (info.kind === "uv" && typeof cbtUvActive !== "undefined" && cbtUvActive && !(window.history.state && window.history.state.cbtUvDirect)) {
          window.history.pushState({ cbtUvDirect: true, src: info.src }, "", `#uv_${Date.now()}`);
        }
      } catch (_) {}
    }
    if (cbtExamNeedsRearm && !cbtExamBackConfirmOpen && !(typeof cbtBlitzBackConfirmOpen !== "undefined" && cbtBlitzBackConfirmOpen)) {
      const examRoute = cbtGetActiveExamRoute();
      if (examRoute) {
        cbtExamNeedsRearm = false;
        cbtNavIdx++;
        cbtNavStack = cbtNavStack.slice(0, cbtNavIdx);
        cbtNavStack.push(examRoute);
        try {
          window.history.pushState({ cbtNav: true, idx: cbtNavIdx, route: examRoute }, "", `#s${cbtNavIdx}`);
        } catch (_) {}
        cbtPersistNavStack();
      }
    }
  }, { passive: true, capture: true });

  window.addEventListener("popstate", (ev) => {
    if (cbtPendingRootReplace) {
      const targetRoot = cbtPendingRootReplace;
      const queuedFwd = cbtPendingForwardAfterRoot;
      cbtPendingRootReplace = null;
      cbtPendingForwardAfterRoot = null;
      try {
        window.history.replaceState({ cbtNav: true, idx: 0, route: targetRoot }, "", cbtBaseUrl());
      } catch (_) {}
      if (queuedFwd) cbtNavRecord(queuedFwd);
      return;
    }

    if (cbtIgnoreNextPop > 0) {
      cbtIgnoreNextPop--;
      return;
    }

    const st = ev.state;
    const prevTop = cbtNavStack[cbtNavIdx];

    if (st && st.cbtNav && typeof st.idx === "number") {
      cbtNavIdx = st.idx;
      cbtNavStack = cbtNavStack.slice(0, cbtNavIdx + 1);
      if (st.route) cbtNavStack[cbtNavIdx] = st.route;
    } else if (cbtNavIdx > 0) {
      cbtNavIdx--;
      cbtNavStack = cbtNavStack.slice(0, cbtNavIdx + 1);
    }

    const palOv = document.getElementById("palette-overlay");
    if (palOv && !palOv.classList.contains("hidden")) {
      if (cbtOrigClosePalette) cbtOrigClosePalette();
      cbtSyncBodyModalLock();
      return;
    }
    const modOv = document.getElementById("modal-overlay");
    if (modOv && !modOv.classList.contains("hidden")) {
      if (cbtExamBackConfirmOpen) {
        cbtConfirmExitExamFromBack();
        return;
      }
      if (cbtShieldActiveModalSnap) {
        const snapToDrop = cbtShieldActiveModalSnap;
        cbtShieldActiveModalSnap = null;
        cbtDiscardShieldSnap(snapToDrop, true);
      }
      if (cbtOrigCloseModal) cbtOrigCloseModal();
      cbtSyncBodyModalLock();
      return;
    }

    if (examSubjectId) {
      if (examScreenMode !== "runner") {
        examScreenMode = "runner";
        cbtExamNeedsRearm = true;
        renderExamScreen();
        cbtScrollTopInstant();
      } else {
        cbtShowExamBackConfirmModal("Exit the exam screen? (The timer will keep running on the server, and you can return anytime.)");
      }
      return;
    }

    if (typeof pqActiveQuiz !== "undefined" && pqActiveQuiz && pqRun) {
      if (pqRun.screenMode !== "runner") {
        pqRun.screenMode = "runner";
        cbtExamNeedsRearm = true;
        renderPersonalExamScreen();
        cbtScrollTopInstant();
      } else {
        cbtShowExamBackConfirmModal("Exit exam without submitting? Your quiz will stay saved in <b>All Test → My Self Quiz</b>.");
      }
      return;
    }

    if (typeof pyqActiveMeta !== "undefined" && pyqActiveMeta && pyqRun) {
      if (pyqRun.screenMode !== "runner") {
        pyqRun.screenMode = "runner";
        cbtExamNeedsRearm = true;
        renderPyqExamScreen();
        cbtScrollTopInstant();
      } else {
        cbtShowExamBackConfirmModal("Exit this PYQ exam without submitting?");
      }
      return;
    }

    // P1-4 Fix: Hardware Back protection for Leitner Revision Quiz & Flashcards!
    if (typeof revQuizActive !== "undefined" && revQuizActive && (typeof revQuizFinished === "undefined" || !revQuizFinished)) {
      const solvedCnt = typeof revQuizAnswers !== "undefined" && revQuizAnswers ? Object.keys(revQuizAnswers).length : 0;
      const modeName = typeof revFlashMode !== "undefined" && revFlashMode ? "Flashcards" : "Revision Practice";
      cbtShowExamBackConfirmModal(
        solvedCnt > 0
          ? `Exit ${modeName}? Your <b>${solvedCnt} solved</b> questions & daily streak will be saved.`
          : `Exit ${modeName} and return to My Stats?`
      );
      return;
    }

    const targetRoute = (st && st.cbtNav && st.route) ? st.route : cbtNavStack[cbtNavIdx];
    if (targetRoute && targetRoute.type !== "overlay") {
      if (prevTop && prevTop.type === "overlay") return;
      cbtPersistSessionRoute(targetRoute);
      cbtPersistNavStack();
      cbtRestoreRouteFast(targetRoute);
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initRealBackHistoryRouter);
} else {
  initRealBackHistoryRouter();
}
window.addEventListener("load", cbtBindAllNavWrappers);

/* =========================================================
   3. REAL-TIME AUTO-SYNC (ALL FRIENDS + ADMIN • ZERO REFRESH)
   - Live listeners on: subjects, setStatus, attemptStatus,
     members, and pyqMeta
   - Surgical Create-tab draft slot updates (never wipes Admin form!)
   - Live Group Leaderboard auto-updates when any friend submits
   - Live PYQ Hub / Full Mocks / Chapters auto-updates on Admin upload
   - Deferred flush on modal close & instant resume sync after background
========================================================= */
let cbtLiveUnsubs = [];
let cbtLiveUid = "";
let cbtLiveReady = false;
let cbtLiveSetStReady = false;
let cbtLivePyqReady = false;
let cbtLiveRenderTimer = null;
let cbtLivePyqRenderTimer = null;
let cbtRealtimePendingCore = false;
let cbtRealtimePendingPyq = false;
let cbtLiveLeaderboardBusy = false;
let cbtHiddenAtMs = 0;
let cbtLastFocusSyncMs = 0;

function stopRealtimeCoreSync() {
  cbtLiveUnsubs.forEach((fn) => {
    try { fn(); } catch (_) {}
  });
  cbtLiveUnsubs = [];
  cbtLiveUid = "";
  cbtLiveReady = false;
  cbtLiveSetStReady = false;
  cbtLivePyqReady = false;
  cbtRealtimePendingCore = false;
  cbtRealtimePendingPyq = false;
  if (cbtLiveRenderTimer) { clearTimeout(cbtLiveRenderTimer); cbtLiveRenderTimer = null; }
  if (cbtLivePyqRenderTimer) { clearTimeout(cbtLivePyqRenderTimer); cbtLivePyqRenderTimer = null; }
}

function cbtIsAnyModalOrActiveExamOpen() {
  if (examSubjectId) return true;
  if (typeof pqActiveQuiz !== "undefined" && pqActiveQuiz) return true;
  if (typeof pyqActiveMeta !== "undefined" && pyqActiveMeta) return true;
  if (typeof revQuizActive !== "undefined" && revQuizActive) return true;
  if (typeof cbtBlitzActive !== "undefined" && cbtBlitzActive) return true;
  if (typeof cbtUvActive !== "undefined" && cbtUvActive) return true;
  const mod = document.getElementById("modal-overlay");
  if (mod && !mod.classList.contains("hidden")) return true;
  const pal = document.getElementById("palette-overlay");
  if (pal && !pal.classList.contains("hidden")) return true;
  return false;
}

function cbtIsSafeToRefreshPyqViews() {
  if (!currentUser || cbtIsAnyModalOrActiveExamOpen()) return false;
  if (builderSubjectId || historySubjectId) return false;
  if (typeof pyqStudio !== "undefined" && pyqStudio) return false;
  if (typeof pyqAuditState !== "undefined" && pyqAuditState) return false;
  if (typeof pyqReadState !== "undefined" && pyqReadState) return false;
  if (typeof pyqReviewId !== "undefined" && pyqReviewId) return false;
  if (typeof pqReviewQuizId !== "undefined" && pqReviewQuizId) return false;
  const cur = cbtNavStack && cbtNavStack[cbtNavIdx];
  if (cur && ["personalHistory", "personalReview", "pyqStudio", "pyqAudit", "pyqRead", "pyqReview"].includes(cur.type)) {
    return false;
  }
  return true;
}

function cbtRefreshLiveLeaderboardInBackground(subId) {
  if (!currentUser || !subId || cbtLiveLeaderboardBusy) return;
  if (historySubjectId !== subId || historyInspectUserId) return;
  if (cbtIsAnyModalOrActiveExamOpen()) return;
  cbtLiveLeaderboardBusy = true;
  fetchHistorySubjectData(subId)
    .then((unlocked) => {
      if (!currentUser || historySubjectId !== subId || historyInspectUserId || cbtIsAnyModalOrActiveExamOpen()) return;
      const savedY = cbtGetScrollY();
      renderHistoryLeaderboard(unlocked);
      if (savedY > 0) cbtRestoreScroll(savedY);
    })
    .catch(() => {})
    .finally(() => {
      cbtLiveLeaderboardBusy = false;
    });
}

function cbtApplyRealtimeCoreRefreshNow() {
  if (!currentUser) return;
  updateLiveNavDot();

  // If user is inside an active exam, modal, palette, or overlay -> defer cleanly until it closes
  if (cbtIsAnyModalOrActiveExamOpen()) {
    cbtRealtimePendingCore = true;
    return;
  }

  // 1. Inside Question Builder: if Admin published or deleted this draft, notify immediately
  if (builderSubjectId) {
    const bSub = db.subjects.find((s) => s.id === builderSubjectId);
    if (!bSub || bSub.status !== "draft") {
      showToast(bSub && bSub.status === "live" ? `⚡ "${bSub.title}" is now Live!` : "This draft test was closed.", "warn");
    }
    return;
  }

  // 2. Group / Admin Test Ranking (Leaderboard) -> Live auto-reload when friends submit or Admin completes/fixes key!
  if (historySubjectId) {
    if (!historyInspectUserId) {
      cbtRealtimePendingCore = false;
      cbtRefreshLiveLeaderboardInBackground(historySubjectId);
    }
    return;
  }

  // Skip personal / PYQ sub-views (handled by PYQ sync)
  if (typeof pyqViewActive !== "undefined" && pyqViewActive) return;
  if (typeof pqReviewQuizId !== "undefined" && pqReviewQuizId) return;
  const cur = cbtNavStack && cbtNavStack[cbtNavIdx];
  if (cur && ["personalHistory", "personalReview", "pyqSubject", "pyqFull", "pyqReview", "pyqRead", "pyqStudio", "pyqAudit"].includes(cur.type)) {
    return;
  }

  // 3. Create Tab -> Surgically update ONLY Live Notice & Draft Cards (works EVEN while Admin is typing in form!)
  if (activeTab === "create") {
    cbtRealtimePendingCore = false;
    if (typeof refreshCreateTabDynamicSlots === "function" && refreshCreateTabDynamicSlots()) {
      return;
    }
    const tag = document.activeElement ? document.activeElement.tagName : "";
    const titleEl = document.getElementById("sub-title");
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || (titleEl && titleEl.value.trim())) {
      cbtRealtimePendingCore = true;
      return;
    }
    const savedY = cbtGetScrollY();
    renderCreateTab();
    if (savedY > 0) cbtRestoreScroll(savedY);
    return;
  }

  // 4. Live Tab -> Auto-update Live exams, Ready/Submitted counts & status immediately
  if (activeTab === "live") {
    cbtRealtimePendingCore = false;
    const savedY = cbtGetScrollY();
    renderLiveTab();
    if (savedY > 0) cbtRestoreScroll(savedY);
    return;
  }

  // 5. All Tests Hub / Group & Admin Tests Folder -> Auto-update counts & newly completed tests
  if (activeTab === "history") {
    cbtRealtimePendingCore = false;
    const savedY = cbtGetScrollY();
    renderHistoryTab();
    if (savedY > 0) cbtRestoreScroll(savedY);
  }
}

function scheduleRealtimeViewRefresh() {
  if (cbtLiveRenderTimer) clearTimeout(cbtLiveRenderTimer);
  cbtLiveRenderTimer = setTimeout(() => {
    cbtLiveRenderTimer = null;
    cbtApplyRealtimeCoreRefreshNow();
  }, 140);
}

function cbtApplyRealtimePyqRefreshNow() {
  if (!currentUser) return;
  if (!cbtIsSafeToRefreshPyqViews()) {
    cbtRealtimePendingPyq = true;
    return;
  }
  cbtRealtimePendingPyq = false;

  // A. All Tests Hub (update ONLY PYQ Full Mocks + Subject Folders slots in-place!)
  if (activeTab === "history" && !historyFolder && !historySubjectId && !(typeof pyqViewActive !== "undefined" && pyqViewActive)) {
    const fullBox = document.getElementById("alltests-pyq-full-slot");
    const subBox = document.getElementById("alltests-pyq-subjects-slot");
    if (fullBox && typeof buildPyqFullMocksHubHtml === "function") fullBox.innerHTML = buildPyqFullMocksHubHtml(false);
    if (subBox && typeof buildPyqSubjectsHubHtml === "function") subBox.innerHTML = buildPyqSubjectsHubHtml(false);
    return;
  }

  // B. PYQ Full Mocks Browser
  if (typeof pyqViewActive !== "undefined" && pyqViewActive && !pyqCurrentSubject && !pyqReviewId && typeof renderPyqFullMocksList === "function") {
    const savedY = cbtGetScrollY();
    renderPyqFullMocksList();
    if (savedY > 0) cbtRestoreScroll(savedY);
    return;
  }

  // C. PYQ Subject Chapter List
  if (typeof pyqViewActive !== "undefined" && pyqViewActive && pyqCurrentSubject && !pyqReviewId && typeof renderPyqSubjectChapterList === "function") {
    const savedY = cbtGetScrollY();
    renderPyqSubjectChapterList();
    if (savedY > 0) cbtRestoreScroll(savedY);
  }
}

function scheduleRealtimePyqRefresh() {
  if (cbtLivePyqRenderTimer) clearTimeout(cbtLivePyqRenderTimer);
  cbtLivePyqRenderTimer = setTimeout(() => {
    cbtLivePyqRenderTimer = null;
    cbtApplyRealtimePyqRefreshNow();
  }, 160);
}

function cbtFlushDeferredRealtimeIfIdle() {
  if (!currentUser || cbtIsAnyModalOrActiveExamOpen()) return;
  if (cbtRealtimePendingCore) cbtApplyRealtimeCoreRefreshNow();
  if (cbtRealtimePendingPyq) cbtApplyRealtimePyqRefreshNow();
}

function cbtGetPyqMetasSig(metas) {
  return (Array.isArray(metas) ? metas : [])
    .map((m) => `${m.id}:${m.title || ""}:${m.totalQ || 0}:${m.updatedAt || 0}:${m.subject || ""}:${m.examType || ""}`)
    .join("|");
}

function startRealtimeCoreSync() {
  if (!fs || !currentUser) return;
  if (cbtLiveUid === currentUser.id && cbtLiveUnsubs.length) return;
  stopRealtimeCoreSync();
  cbtLiveUid = currentUser.id;

  // 1. MEMBERS (Add / Rename / Remove friends auto-syncs on everyone's phone!)
  const unsubMem = fs.collection("members").orderBy("createdAt", "asc").onSnapshot(
    (snap) => {
      if (!currentUser) return;
      const prevSig = getCoreSig();
      db.users = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const freshMe = db.users.find((u) => u.id === currentUser.id);
      if (!freshMe) {
        const outBtn = document.getElementById("btn-logout");
        if (outBtn) outBtn.click();
        return;
      }
      currentUser = freshMe;
      const ub = document.getElementById("user-badge");
      if (ub) ub.textContent = `${currentUser.name} • ${currentUser.role === "admin" ? "Admin" : "Student"}`;
      const fm = document.getElementById("btn-manage-users");
      if (fm) fm.classList.toggle("hidden", currentUser.role !== "admin");
      if (getCoreSig() !== prevSig) {
        saveCoreCache();
        scheduleRealtimeViewRefresh();
      }
    },
    (err) => console.warn("Live members sync:", err)
  );

  // 2. SUBJECTS (Group & Admin Direct Tests: Created / Live / Completed / Deleted / Answer Key Fixed)
  const unsubSub = fs.collection("subjects").orderBy("createdAt", "asc").onSnapshot(
    (snap) => {
      const prevSig = getCoreSig();
      const prevMap = new Map(db.subjects.map((s) => [s.id, s]));
      db.subjects = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

      if (cbtLiveReady) {
        const newlyLive = db.subjects.find((s) => {
          const old = prevMap.get(s.id);
          return s.status === "live" && (!old || old.status !== "live");
        });
        if (newlyLive && activeTab !== "live" && !examSubjectId) {
          haptic(18);
          showToast(`⚡ "${newlyLive.title}" is now Live!`, "success");
        }
        const newlyDone = db.subjects.find((s) => {
          const old = prevMap.get(s.id);
          return s.status === "completed" && old && old.status !== "completed";
        });
        if (newlyDone && !examSubjectId) {
          showToast(`🏁 "${newlyDone.title}" completed — Ranking unlocked!`, "success");
        }
        // Invalidate stale stats cache if Admin fixed an Answer Key (updatedAt bumped)
        const keyFixed = db.subjects.find((s) => {
          const old = prevMap.get(s.id);
          return old && (Number(s.updatedAt) || 0) > (Number(old.updatedAt) || 0);
        });
        if (keyFixed && typeof statsLoadedForUid !== "undefined") {
          statsLoadedForUid = null;
        }
      }

      if (getCoreSig() !== prevSig) {
        saveCoreCache();
        scheduleRealtimeViewRefresh();
      } else {
        updateLiveNavDot();
      }
      cbtLiveReady = true;
    },
    (err) => console.warn("Live subjects sync:", err)
  );

  // 3. SET STATUS (Every Friend's Draft Question Count & Final Ready Lock!)
  const unsubSetSt = fs.collection("setStatus").onSnapshot(
    (snap) => {
      const prevSig = getCoreSig();
      const prevMap = db.setStatuses || {};
      const nextMap = {};
      snap.forEach((d) => { nextMap[d.id] = d.data(); });
      db.setStatuses = nextMap;

      if (cbtLiveSetStReady && currentUser && !examSubjectId) {
        Object.entries(nextMap).forEach(([k, v]) => {
          if (!v || v.authorId === currentUser.id) return;
          const old = prevMap[k];
          if (v.status === "submitted" && (!old || old.status !== "submitted")) {
            const friendName = getUser(v.authorId).name.split(" ")[0];
            showToast(`✅ ${friendName} locked their set (${v.count || 0} Qs Ready)!`, "success");
          }
        });
      }
      cbtLiveSetStReady = true;

      if (getCoreSig() !== prevSig) {
        saveCoreCache();
        scheduleRealtimeViewRefresh();
      }
    },
    (err) => console.warn("Live setStatus sync:", err)
  );

  // 4. ATTEMPT STATUS (Every Friend's Exam Submission -> Live Counts + Live Ranking!)
  const unsubAttSt = fs.collection("attemptStatus").onSnapshot(
    (snap) => {
      const prevSig = getCoreSig();
      const nextMap = {};
      snap.forEach((d) => { nextMap[d.id] = d.data(); });
      db.attemptStatuses = nextMap;
      if (getCoreSig() !== prevSig) {
        saveCoreCache();
        scheduleRealtimeViewRefresh();
      }
    },
    (err) => console.warn("Live attemptStatus sync:", err)
  );

  // 5. PYQ META (Admin Chapter PYQs & Full Mocks: Upload / Edit / AI Audit / Delete auto-syncs to all friends!)
  const unsubPyqMeta = fs.collection("pyqMeta").orderBy("createdAt", "asc").onSnapshot(
    (snap) => {
      if (!currentUser || typeof pyqIndexCache === "undefined") return;
      const nextMetas = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const prevMetas = Array.isArray(pyqIndexCache.metas) ? pyqIndexCache.metas : [];
      const prevSig = cbtGetPyqMetasSig(prevMetas);
      const nextSig = cbtGetPyqMetasSig(nextMetas);

      if (cbtLivePyqReady && prevSig !== nextSig) {
        const prevIds = new Set(prevMetas.map((m) => m.id));
        const nextIds = new Set(nextMetas.map((m) => m.id));

        // Clear RAM question cache for any edited or deleted PYQ so friends always get fresh questions/answers
        if (typeof pyqBankCache !== "undefined") {
          prevMetas.forEach((oldM) => {
            if (!nextIds.has(oldM.id)) {
              delete pyqBankCache[oldM.id];
              if (typeof pyqBankCacheMetaTs !== "undefined") delete pyqBankCacheMetaTs[oldM.id];
            }
          });
          nextMetas.forEach((m) => {
            const cachedTs = typeof pyqBankCacheMetaTs !== "undefined" ? (Number(pyqBankCacheMetaTs[m.id]) || 0) : 0;
            if (cachedTs > 0 && (Number(m.updatedAt) || 0) > cachedTs) {
              delete pyqBankCache[m.id];
            }
          });
        }

        // Notify non-admin friends gently when Admin uploads a new PYQ Chapter/Set
        if (currentUser.role !== "admin" && !cbtIsAnyModalOrActiveExamOpen()) {
          const added = nextMetas.find((m) => !prevIds.has(m.id));
          if (added) {
            showToast(`📚 New PYQ added: "${added.title}"`, "success");
          }
        }
      }

      pyqIndexCache.metas = nextMetas;
      if (pyqIndexCache.uid === currentUser.id && typeof cbtSavePyqIndexSessionCache === "function") {
        cbtSavePyqIndexSessionCache();
      }
      if (prevSig !== nextSig) {
        scheduleRealtimePyqRefresh();
      }
      cbtLivePyqReady = true;
    },
    (err) => console.warn("Live pyqMeta sync:", err)
  );

  cbtLiveUnsubs = [unsubMem, unsubSub, unsubSetSt, unsubAttSt, unsubPyqMeta];
}

if (typeof window.enterAppScreen === "function" && !window.enterAppScreen.__cbtLiveWrapped) {
  const origEnter = window.enterAppScreen;
  const wrappedEnter = async function (...args) {
    const res = await origEnter.apply(this, args);
    startRealtimeCoreSync();
    return res;
  };
  wrappedEnter.__cbtLiveWrapped = true;
  window.enterAppScreen = wrappedEnter;
}

// Flush deferred realtime UI updates right after any modal/palette closes
["closeModal", "closePaletteDrawer"].forEach((fnName) => {
  const origFn = window[fnName];
  if (typeof origFn === "function" && !origFn.__cbtRtFlushWrapped) {
    const wrapped = function (...args) {
      const r = origFn.apply(this, args);
      setTimeout(cbtFlushDeferredRealtimeIfIdle, 60);
      return r;
    };
    wrapped.__cbtWrapped = origFn.__cbtWrapped;
    wrapped.__cbtBlitzWrapped = origFn.__cbtBlitzWrapped;
    wrapped.__cbtRtFlushWrapped = true;
    window[fnName] = wrapped;
  }
});

/* Logout cleanup handled by cbtAttachEngineAuthListeners() */

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    cbtHiddenAtMs = Date.now();
    return;
  }
  if (!currentUser) return;
  const now = Date.now();
  const awayMs = cbtHiddenAtMs > 0 ? now - cbtHiddenAtMs : 0;
  cbtHiddenAtMs = 0;

  // Ensure live listeners stay attached & flush any deferred update on returning from WhatsApp/background
  if (!cbtLiveUnsubs.length || cbtLiveUid !== currentUser.id) {
    startRealtimeCoreSync();
  }
  cbtFlushDeferredRealtimeIfIdle();

  // If away >= 15s (mobile sleep can briefly stall WebSockets), silently verify fresh core metadata
  if (awayMs >= 15000 && !cbtIsAnyModalOrActiveExamOpen()) {
    const oldSig = getCoreSig();
    loadCoreData()
      .then(() => {
        if (currentUser && getCoreSig() !== oldSig) scheduleRealtimeViewRefresh();
      })
      .catch(() => {});
  }

  if (now - cbtLastFocusSyncMs < 180000) return;
  cbtLastFocusSyncMs = now;
  if (typeof loadPyqIndex === "function" && !pyqViewActive && !examSubjectId) {
    loadPyqIndex(true).catch(() => {});
  }
});

/* =========================================================
   4. AUTO LATEX-TO-UNICODE MATH CLEANER (OLD + NEW QUESTIONS)
========================================================= */
const CBT_SUP_MAP = { "0":"⁰","1":"¹","2":"²","3":"³","4":"⁴","5":"⁵","6":"⁶","7":"⁷","8":"⁸","9":"⁹","+":"⁺","-":"⁻","=":"⁼","(":"⁽",")":"⁾","n":"ⁿ","i":"ⁱ" };
const CBT_SUB_MAP = { "0":"₀","1":"₁","2":"₂","3":"₃","4":"₄","5":"₅","6":"₆","7":"₇","8":"₈","9":"₉","+":"₊","-":"₋","=":"₌","(":"₍",")":"₎","a":"ₐ","e":"ₑ","o":"ₒ","x":"ₓ","n":"ₙ" };

function cbtToSup(str) {
  const s = String(str || "").trim();
  if (!s) return "";
  if ([...s].every((ch) => CBT_SUP_MAP[ch])) return [...s].map((ch) => CBT_SUP_MAP[ch]).join("");
  return `^(${s})`;
}

function cbtToSub(str) {
  const s = String(str || "").trim();
  if (!s) return "";
  if ([...s].every((ch) => CBT_SUB_MAP[ch])) return [...s].map((ch) => CBT_SUB_MAP[ch]).join("");
  return `_${s}`;
}

function cbtConvertLatexChunk(expr) {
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
  s = s.replace(/_([0-9a-zA-Z])/g, (_, g1) => cbtToSub(g1));

  for (let i = 0; i < 3; i++) {
    s = s.replace(/\\sqrt\s*\{([^{}]*)\}/g, (_, inner) => {
      const t = inner.trim();
      return t.length <= 3 && !/\s/.test(t) ? `√${t}` : `√(${t})`;
    });
  }

  for (let i = 0; i < 3; i++) {
    s = s.replace(/\\(?:d|t)?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (_, aRaw, bRaw) => {
      const a = aRaw.trim(), b = bRaw.trim();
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
    ["therefore", "∴"], ["because", "∵"], ["sum", "∑"], ["int", "∫"]
  ];
  for (let i = 0; i < syms.length; i++) {
    s = s.replace(new RegExp(`\\\\${syms[i][0]}(?![a-zA-Z])`, "g"), syms[i][1]);
  }

  s = s.replace(/[{}]/g, "");
  s = s.replace(/[ \t]+/g, " ").trim();
  s = s.replace(/[ \t]+([°²³¹⁰⁴⁵⁶⁷⁸⁹⁺⁻])/g, "$1");
  return s;
}

function cbtCleanMathText(str) {
  const s0 = String(str == null ? "" : str);
  if (!s0.includes("$") && !s0.includes("\\")) return s0;

  let s = s0.replace(/\$\$([^$]+)\$\$/g, (_, g1) => cbtConvertLatexChunk(g1));
  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_, g1) => cbtConvertLatexChunk(g1));
  s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_, g1) => cbtConvertLatexChunk(g1));
  s = s.replace(/\$([^$\n]{1,220})\$/g, (full, inner) => {
    if (!inner.trim()) return full;
    const isMath = /[\\^_=<>+*/]|^\s*[a-zA-Z0-9\s.,°()-]{1,24}\s*$/.test(inner);
    return isMath ? cbtConvertLatexChunk(inner) : full;
  });

  if (/\\(?:text|mathrm|times|div|theta|circ|frac|sqrt|alpha|beta|gamma|pi|Omega|Delta|mu|pm|leq|geq|neq|approx|rightarrow|cos|sin|tan)/.test(s)) {
    s = cbtConvertLatexChunk(s);
  }
  return s;
}

if (typeof window.esc === "function" && !window.esc.__cbtMathWrapped) {
  const origEsc = window.esc;
  window.esc = function (str = "") {
    return origEsc(cbtCleanMathText(str));
  };
  window.esc.__cbtMathWrapped = true;
}

/* =========================================================
   5. ZERO-DATA-LOSS EXAM SHIELD (NOTIFICATION / RELOAD PROOF)
   - Normal pages fresh khulenge, sirf adhure EXAM ka data
     har tap par 0ms me localStorage me save hoga
   - Notification touch / reload ke baad wapas aate hi popup
     aayega + same exam kholne par answers & true timer restore!
   - Clock tamper high-water mark bhi shield ke saath safe rehta hai
========================================================= */
const CBT_SHIELD_KEYS = {
  pyq: "cbt_exam_shield_pyq_v1",
  pq: "cbt_exam_shield_pq_v1",
  live: "cbt_exam_shield_live_v1"
};
const CBT_SHIELD_MAX_AGE_MS = 3 * 60 * 60 * 1000;
let cbtShieldPromptShown = false;
let cbtShieldInitDone = false;
let cbtShieldActiveModalSnap = null;
let cbtShieldRestoring = false;

function cbtDiscardShieldSnap(snap, showNotice = true) {
  if (!snap || !snap.kind) return;
  cbtClearExamShield(snap.kind);
  if (snap.kind === "pyq" && snap.pyqId) cbtClearClockHighWater(`pyq_${snap.pyqId}`);
  else if (snap.kind === "pq" && snap.quizId) cbtClearClockHighWater(`pq_${snap.quizId}`);
  else if (snap.kind === "live" && snap.subId) cbtClearClockHighWater(`live_${snap.subId}`);
  if (showNotice) showToast("Previous unfinished exam discarded.");
}

function cbtReadExamShield(kind) {
  if (!currentUser || !CBT_SHIELD_KEYS[kind]) return null;
  try {
    const raw = localStorage.getItem(CBT_SHIELD_KEYS[kind]);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || obj.uid !== currentUser.id) return null;
    if (obj.savedAt && Date.now() - obj.savedAt > CBT_SHIELD_MAX_AGE_MS) {
      localStorage.removeItem(CBT_SHIELD_KEYS[kind]);
      return null;
    }
    return obj;
  } catch (_) {
    return null;
  }
}

const CBT_ACTIVE_EXAM_PACK_KEY = "cbt_active_exam_pack_v1";

function cbtSaveActiveExamPack(kind, id, payload) {
  if (!currentUser || !kind || !id || !payload) return;
  try {
    sessionStorage.setItem(
      CBT_ACTIVE_EXAM_PACK_KEY,
      JSON.stringify({ kind, uid: currentUser.id, id, savedAt: Date.now(), payload })
    );
  } catch (_) {}
}

function cbtReadActiveExamPack(kind, id) {
  if (!currentUser || !kind || !id) return null;
  try {
    const raw = sessionStorage.getItem(CBT_ACTIVE_EXAM_PACK_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || obj.uid !== currentUser.id || obj.kind !== kind || obj.id !== id) return null;
    if (obj.savedAt && Date.now() - obj.savedAt > CBT_SHIELD_MAX_AGE_MS) {
      sessionStorage.removeItem(CBT_ACTIVE_EXAM_PACK_KEY);
      return null;
    }
    return obj.payload || null;
  } catch (_) {
    return null;
  }
}

function cbtClearActiveExamPack(kind = null) {
  try {
    if (!kind) {
      sessionStorage.removeItem(CBT_ACTIVE_EXAM_PACK_KEY);
      return;
    }
    const raw = sessionStorage.getItem(CBT_ACTIVE_EXAM_PACK_KEY);
    if (!raw) return;
    const obj = JSON.parse(raw);
    if (!obj || obj.kind === kind) sessionStorage.removeItem(CBT_ACTIVE_EXAM_PACK_KEY);
  } catch (_) {
    try { sessionStorage.removeItem(CBT_ACTIVE_EXAM_PACK_KEY); } catch (__) {}
  }
}

function cbtClearExamShield(kind) {
  cbtClearActiveExamPack(kind || null);
  try {
    if (kind && CBT_SHIELD_KEYS[kind]) {
      localStorage.removeItem(CBT_SHIELD_KEYS[kind]);
    } else {
      Object.values(CBT_SHIELD_KEYS).forEach((k) => localStorage.removeItem(k));
    }
  } catch (_) {}
}

function cbtSaveExamShieldNow(flushCloud = false) {
  if (!currentUser || cbtShieldRestoring) return;
  try {
    if (typeof flushPyqQTime === "function") flushPyqQTime();
    if (typeof flushPqQTime === "function") flushPqQTime();
    if (examSubjectId && typeof flushLiveQTime === "function") flushLiveQTime(examSubjectId);
    if (typeof pyqActiveMeta !== "undefined" && pyqActiveMeta && typeof pyqRun !== "undefined" && pyqRun && !pyqRun._submitting) {
      const totalQ = pyqRun.sections.reduce((s, sec) => s + (sec.questions ? sec.questions.length : 0), 0);
      const answeredCount = Object.keys(pyqRun.answers || {}).length;
      const maxElapsedSec = cbtGetTrueElapsedSec(`pyq_${pyqActiveMeta.id}`, pyqRun);
      const wrongIds =
        pyqRun.isWrongRetry && pyqRun.sections && pyqRun.sections[0]
          ? pyqRun.sections[0].questions.map((q) => q.id)
          : [];
      localStorage.setItem(
        CBT_SHIELD_KEYS.pyq,
        JSON.stringify({
          kind: "pyq",
          uid: currentUser.id,
          savedAt: Date.now(),
          pyqId: pyqActiveMeta.id,
          title: pyqActiveMeta.title || "PYQ Exam",
          activeSecIdx: pyqRun.activeSecIdx || 0,
          qIdx: pyqRun.qIdx || 0,
          secIndices: pyqRun.secIndices || {},
          answers: pyqRun.answers || {},
          visited: pyqRun.visited || {},
          marked: pyqRun.marked || {},
          qTimes: pyqRun.qTimes || {},
          startedAt: pyqRun.startedAt,
          maxElapsedSec,
          durationMin: pyqRun.durationMin || pyqActiveMeta.timeMin || 20,
          totalQ,
          answeredCount,
          screenMode: pyqRun.screenMode === "summary" ? "summary" : "runner",
          isWrongRetry: Boolean(pyqRun.isWrongRetry),
          wrongOnlyIds: wrongIds
        })
      );
    }

    if (typeof pqActiveQuiz !== "undefined" && pqActiveQuiz && typeof pqRun !== "undefined" && pqRun && !pqRun._submitting) {
      const totalQ = (pqActiveQuiz.questions && pqActiveQuiz.questions.length) || 0;
      const answeredCount = Object.keys(pqRun.answers || {}).length;
      const maxElapsedSec = cbtGetTrueElapsedSec(`pq_${pqActiveQuiz.id}`, pqRun);
      localStorage.setItem(
        CBT_SHIELD_KEYS.pq,
        JSON.stringify({
          kind: "pq",
          uid: currentUser.id,
          savedAt: Date.now(),
          quizId: pqActiveQuiz.id,
          title: pqActiveQuiz.title || "Self Quiz",
          qIdx: pqRun.qIdx || 0,
          answers: pqRun.answers || {},
          visited: pqRun.visited || {},
          marked: pqRun.marked || {},
          qTimes: pqRun.qTimes || {},
          startedAt: pqRun.startedAt,
          maxElapsedSec,
          durationMin: pqActiveQuiz.timeMin || 15,
          totalQ,
          answeredCount,
          screenMode: pqRun.screenMode === "summary" ? "summary" : "runner",
          isReattempt: Boolean(pqRun.isReattempt)
        })
      );
    }

    if (examSubjectId) {
      const sub = db.subjects.find((s) => s.id === examSubjectId);
      const att = getAttempt(examSubjectId, currentUser.id);
      if (sub && att && !att.submittedAt && !att._submitting) {
        const c = typeof getExamCounts === "function" ? getExamCounts(sub.id, currentUser.id) : { total: 0, answered: Object.keys(att.answers || {}).length };
        const maxElapsedSec = cbtGetTrueElapsedSec(`live_${sub.id}`, att);
        localStorage.setItem(
          CBT_SHIELD_KEYS.live,
          JSON.stringify({
            kind: "live",
            uid: currentUser.id,
            savedAt: Date.now(),
            subId: sub.id,
            title: getTestDisplayTitle(sub),
            authorId: examAuthorId,
            qIndex: examQIndex || 0,
            authorIndices: { ...(examAuthorIndices || {}) },
            screenMode: examScreenMode === "summary" ? "summary" : "runner",
            answers: att.answers || {},
            visited: att.visited || {},
            marked: att.marked || {},
            qTimes: att.qTimes || {},
            startedAt: att.startedAt,
            maxElapsedSec,
            durationMin: sub.timeMin || 30,
            totalQ: c.total || 0,
            answeredCount: c.answered || Object.keys(att.answers || {}).length
          })
        );
        cbtSyncLiveActivePack(sub.id);
        if (flushCloud && typeof fs !== "undefined" && fs) {
          const key = `${sub.id}_${currentUser.id}`;
          const cleanAtt = { ...att, updatedAt: Date.now() };
          delete cleanAtt._submitting;
          delete cleanAtt._monoStart;
          delete cleanAtt._baseElapsed;
          delete cleanAtt._maxElapsed;
          fs.collection("attempts").doc(key).set(cleanAtt).catch(() => {});
        }
      }
    }
  } catch (_) {}
}

function cbtApplyPyqShieldToRun(snap) {
  if (!snap || typeof pyqActiveMeta === "undefined" || !pyqActiveMeta || typeof pyqRun === "undefined" || !pyqRun) return false;
  if (pyqActiveMeta.id !== snap.pyqId) return false;
  const maxSec = Math.max(0, pyqRun.sections.length - 1);
  pyqRun.activeSecIdx = Math.max(0, Math.min(snap.activeSecIdx || 0, maxSec));
  const maxQ = Math.max(0, (pyqRun.sections[pyqRun.activeSecIdx].questions.length || 1) - 1);
  pyqRun.qIdx = Math.max(0, Math.min(snap.qIdx || 0, maxQ));
  pyqRun.secIndices = { ...(snap.secIndices || {}) };
  pyqRun.answers = { ...(snap.answers || {}) };
  pyqRun.visited = { ...(snap.visited || {}) };
  pyqRun.marked = { ...(snap.marked || {}) };
  pyqRun.qTimes = { ...(snap.qTimes || {}) };
  pyqRun.startedAt = snap.startedAt || pyqRun.startedAt;
  pyqRun.durationMin = snap.durationMin || pyqRun.durationMin;
  pyqRun.screenMode = snap.screenMode === "summary" ? "summary" : "runner";
  cbtAnchorExamClock(`pyq_${pyqActiveMeta.id}`, pyqRun, snap.maxElapsedSec || 0);
  return true;
}

function cbtApplyPqShieldToRun(snap) {
  if (!snap || typeof pqActiveQuiz === "undefined" || !pqActiveQuiz || typeof pqRun === "undefined" || !pqRun) return false;
  if (pqActiveQuiz.id !== snap.quizId) return false;
  const maxQ = Math.max(0, (pqActiveQuiz.questions.length || 1) - 1);
  pqRun.qIdx = Math.max(0, Math.min(snap.qIdx || 0, maxQ));
  pqRun.answers = { ...(snap.answers || {}) };
  pqRun.visited = { ...(snap.visited || {}) };
  pqRun.marked = { ...(snap.marked || {}) };
  pqRun.qTimes = { ...(snap.qTimes || {}) };
  pqRun.startedAt = snap.startedAt || pqRun.startedAt;
  pqRun.screenMode = snap.screenMode === "summary" ? "summary" : "runner";
  cbtAnchorExamClock(`pq_${pqActiveQuiz.id}`, pqRun, snap.maxElapsedSec || 0);
  return true;
}

function cbtGetShieldRemainingSec(snap) {
  if (!snap || !snap.startedAt) return 0;
  const wallElapsed = Math.floor((cbtNowMs() - snap.startedAt) / 1000);
  const effectiveElapsed = Math.max(0, wallElapsed, Number(snap.maxElapsedSec) || 0);
  return Math.max(0, (snap.durationMin || 20) * 60 - effectiveElapsed);
}

function cbtGetLatestRecoverableShield() {
  const candidates = [];
  ["pyq", "pq", "live"].forEach((k) => {
    const snap = cbtReadExamShield(k);
    if (!snap) return;

    if (k === "live") {
      const sub = db.subjects.find((s) => s.id === snap.subId && s.status === "live");
      if (!sub || hasSubmittedStatus(snap.subId, currentUser.id)) {
        cbtClearExamShield("live");
        return;
      }
    }

    const leftSec = cbtGetShieldRemainingSec(snap);
    const hasProgress = (snap.answeredCount || 0) > 0 || (snap.qIdx || 0) > 0 || (snap.qIndex || 0) > 0;
    if (leftSec <= 2 && (snap.answeredCount || 0) === 0) {
      cbtClearExamShield(k);
      return;
    }
    if (leftSec > 2 || hasProgress) {
      candidates.push({ ...snap, leftSec });
    }
  });

  if (!candidates.length) return null;
  candidates.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  return candidates[0];
}

function cbtCheckPendingExamShield() {
  if (!currentUser || cbtShieldPromptShown) return;
  if (examSubjectId || (typeof pyqActiveMeta !== "undefined" && pyqActiveMeta) || (typeof pqActiveQuiz !== "undefined" && pqActiveQuiz)) {
    return;
  }

  const snap = cbtGetLatestRecoverableShield();
  if (!snap) return;
  cbtShieldPromptShown = true;
  cbtShieldActiveModalSnap = snap;

  const isExpired = snap.leftSec <= 2;
  const kindLabel = snap.kind === "live" ? "👥 Live Group Test" : snap.kind === "pq" ? "🔒 Self Quiz" : "📚 PYQ Exam";
  const solvedCnt = snap.answeredCount || 0;
  const totalQ = snap.totalQ || 0;
  const pct = totalQ > 0 ? Math.min(100, Math.round((solvedCnt / totalQ) * 100)) : 0;
  const ansText = totalQ ? `${solvedCnt} / ${totalQ} Solved` : `${solvedCnt} Solved`;
  const timeText = isExpired ? "Time Over" : `${formatClock(snap.leftSec)} Left`;

  cbtSkipNextModalNavRecord = true;
  openModal(
    isExpired ? "Exam Time Over" : "Exam Resume Alert",
    `<div class="cbt-shield-wrap">
       <div class="cbt-shield-hero">
         <div class="cbt-shield-icon ${isExpired ? "is-expired" : ""}">${isExpired ? "⏱" : "⚡"}</div>
         <div class="cbt-shield-safe-tag">🛡️ Data 100% Safe</div>
         <h4 class="cbt-shield-heading">${isExpired ? "Exam Time Ended" : "Unfinished Exam Found!"}</h4>
         <p class="cbt-shield-sub">
           ${
             isExpired
               ? "All your marked answers are safe — save and view your result in 1 tap."
               : "No answers were lost when switching apps — continue right where you left off."
           }
         </p>
       </div>

       <div class="cbt-shield-card">
         <div class="cbt-shield-card-top">
           <span class="cat-mini-pill" style="background:var(--primary-soft);color:var(--primary);">${esc(kindLabel)}</span>
           <span class="cbt-shield-time-pill ${isExpired ? "is-expired" : ""}">⏱ ${esc(timeText)}</span>
         </div>
         <div class="cbt-shield-title">${esc(snap.title)}</div>
         <div class="cbt-shield-prog-row">
           <span>Progress: <b>${esc(ansText)}</b></span>
           <b>${pct}%</b>
         </div>
         <div class="cbt-shield-prog-track">
           <div class="cbt-shield-prog-fill" style="width:${Math.max(pct, solvedCnt > 0 ? 6 : 0)}%"></div>
         </div>
       </div>

       <div class="cbt-shield-actions">
         <button type="button" class="btn btn-success btn-full cbt-shield-resume-btn" onclick="cbtResumeFromShieldModal('${snap.kind}')">
           ${isExpired ? "✅ Submit Saved Answers & View Result" : "▶ Resume Exam"}
         </button>
         <button type="button" class="btn btn-outline btn-full cbt-shield-discard-btn" onclick="cbtDiscardShieldModal('${snap.kind}')">
           🗑️ Discard & Start Fresh
         </button>
       </div>
     </div>`
  );
}

function cbtDiscardShieldModal(kind) {
  const snap = cbtShieldActiveModalSnap || cbtReadExamShield(kind) || { kind };
  cbtShieldActiveModalSnap = null;
  cbtDiscardShieldSnap(snap, true);
  closeModal();
}

async function cbtResumeFromShieldModal(kind) {
  const snap = cbtReadExamShield(kind);
  cbtShieldActiveModalSnap = null;
  closeModal();
  if (!snap) return;
  cbtBindExamShieldWrappers();

  if (kind === "pyq" && typeof startPyqExam === "function") {
    const opts = snap.isWrongRetry && Array.isArray(snap.wrongOnlyIds) && snap.wrongOnlyIds.length
      ? { wrongOnlyIds: snap.wrongOnlyIds }
      : {};
    await startPyqExam(snap.pyqId, opts);
    return;
  }

  if (kind === "pq" && typeof startPersonalExam === "function") {
    await startPersonalExam(snap.quizId, Boolean(snap.isReattempt));
    return;
  }

  if (kind === "live" && typeof startOrResumeExam === "function") {
    await startOrResumeExam(snap.subId, snap.authorId || null, snap.qIndex || 0);
  }
}

function cbtBindExamShieldWrappers() {
  cbtBindPersonalQuizAntiCheat();

  if (typeof window.startPyqExam === "function" && !window.startPyqExam.__cbtShieldWrapped) {
    const origStartPyq = window.startPyqExam;
    const wrappedStartPyq = async function (pyqId, opts = {}) {
      cbtSyncServerTimeOffset(false).then(cbtEnforceActiveExamTimeoutsNow).catch(() => {});
      const snap = !opts.forceFresh ? cbtReadExamShield("pyq") : null;
      const shouldRestore = Boolean(snap && snap.pyqId === pyqId);
      const nextOpts =
        shouldRestore && snap.isWrongRetry && Array.isArray(snap.wrongOnlyIds) && snap.wrongOnlyIds.length
          ? { ...opts, wrongOnlyIds: snap.wrongOnlyIds }
          : opts;

      let res;
      cbtShieldRestoring = true;
      try {
        res = await origStartPyq.call(this, pyqId, nextOpts);

        if (shouldRestore && cbtApplyPyqShieldToRun(snap)) {
          const leftSec = typeof getPyqRemainingSec === "function" ? getPyqRemainingSec() : cbtGetShieldRemainingSec(snap);
          if (leftSec <= 0 && typeof finalizePyqExam === "function") {
            if (typeof pyqStopTimer === "function") pyqStopTimer();
            cbtShieldRestoring = false;
            await finalizePyqExam(true);
            return res;
          }
          if (typeof renderPyqExamScreen === "function") renderPyqExamScreen();
          const restoredCnt = Object.keys((pyqRun && pyqRun.answers) || {}).length;
          showToast(`⚡ Restored ${restoredCnt} saved answers!`, "success");
        }
      } finally {
        cbtShieldRestoring = false;
      }
      cbtSaveExamShieldNow(false);
      return res;
    };
    wrappedStartPyq.__cbtWrapped = origStartPyq.__cbtWrapped;
    wrappedStartPyq.__cbtShieldWrapped = true;
    window.startPyqExam = wrappedStartPyq;
  }

  if (typeof window.stopPyqMode === "function" && !window.stopPyqMode.__cbtShieldWrapped) {
    const origStopPyq = window.stopPyqMode;
    const wrappedStopPyq = function (...args) {
      const wasId = typeof pyqActiveMeta !== "undefined" && pyqActiveMeta && typeof pyqRun !== "undefined" && pyqRun ? pyqActiveMeta.id : "";
      const res = origStopPyq.apply(this, args);
      if (wasId) {
        cbtClearExamShield("pyq");
        cbtClearClockHighWater(`pyq_${wasId}`);
      }
      return res;
    };
    wrappedStopPyq.__cbtShieldWrapped = true;
    window.stopPyqMode = wrappedStopPyq;
  }

  if (typeof window.startPersonalExam === "function" && !window.startPersonalExam.__cbtShieldWrapped) {
    const origStartPq = window.startPersonalExam;
    const wrappedStartPq = async function (quizId, isReattempt = false) {
      cbtSyncServerTimeOffset(false).then(cbtEnforceActiveExamTimeoutsNow).catch(() => {});
      const snap = cbtReadExamShield("pq");
      const shouldRestore = Boolean(snap && snap.quizId === quizId);
      let res;
      cbtShieldRestoring = true;
      try {
        res = await origStartPq.call(this, quizId, shouldRestore ? Boolean(snap.isReattempt) : isReattempt);

        if (typeof pqActiveQuiz !== "undefined" && pqActiveQuiz && typeof pqRun !== "undefined" && pqRun) {
          if (shouldRestore && cbtApplyPqShieldToRun(snap)) {
            const leftSec = typeof getPqRemainingSec === "function" ? getPqRemainingSec() : cbtGetShieldRemainingSec(snap);
            if (leftSec <= 0 && typeof finalizePersonalExam === "function") {
              if (typeof pqStopTimer === "function") pqStopTimer();
              cbtShieldRestoring = false;
              await finalizePersonalExam(true);
              return res;
            }
            if (typeof renderPersonalExamScreen === "function") renderPersonalExamScreen();
            const restoredCnt = Object.keys(pqRun.answers || {}).length;
            showToast(`⚡ Restored ${restoredCnt} saved answers!`, "success");
          } else {
            pqRun.startedAt = cbtNowMs();
            cbtAnchorExamClock(`pq_${pqActiveQuiz.id}`, pqRun, 0);
          }
        }
      } finally {
        cbtShieldRestoring = false;
      }
      cbtSaveExamShieldNow(false);
      return res;
    };
    wrappedStartPq.__cbtWrapped = origStartPq.__cbtWrapped;
    wrappedStartPq.__cbtShieldWrapped = true;
    window.startPersonalExam = wrappedStartPq;
  }

  if (typeof window.stopPersonalQuizMode === "function" && !window.stopPersonalQuizMode.__cbtShieldWrapped) {
    const origStopPq = window.stopPersonalQuizMode;
    const wrappedStopPq = function (...args) {
      const wasId = typeof pqActiveQuiz !== "undefined" && pqActiveQuiz && typeof pqRun !== "undefined" && pqRun ? pqActiveQuiz.id : "";
      const res = origStopPq.apply(this, args);
      if (wasId) {
        cbtClearExamShield("pq");
        cbtClearClockHighWater(`pq_${wasId}`);
      }
      return res;
    };
    wrappedStopPq.__cbtShieldWrapped = true;
    window.stopPersonalQuizMode = wrappedStopPq;
  }

  if (typeof window.startOrResumeExam === "function" && !window.startOrResumeExam.__cbtShieldWrapped) {
    const origStartLive = window.startOrResumeExam;
    const wrappedStartLive = async function (subId, restoreAuthorId = null, restoreQIndex = 0) {
      const snap = cbtReadExamShield("live");
      const matched = snap && snap.subId === subId ? snap : null;
      const aId = restoreAuthorId || (matched && matched.authorId) || null;
      const qIdx = restoreQIndex || (matched && matched.qIndex) || 0;

      // Agar local backup me zyada answers the aur exam already expired hai to merge karke auto-submit karo!
      if (matched) {
        const sub = db.subjects.find((s) => s.id === subId);
        if (sub && cbtGetShieldRemainingSec(matched) <= 0) {
          await fetchLiveExamData(subId);
          const att = getAttempt(subId, currentUser.id);
          if (att && !att.submittedAt) {
            const localTs = Number(matched.savedAt) || 0;
            const cloudTs = Number(att.updatedAt) || 0;
            if (localTs > cloudTs) {
              att.answers = { ...(matched.answers || {}) };
              att.marked = { ...(matched.marked || {}) };
              att.updatedAt = localTs;
            } else {
              Object.entries(matched.answers || {}).forEach(([k, v]) => { if (!att.answers[k] && v) att.answers[k] = v; });
              Object.entries(matched.marked || {}).forEach(([k, v]) => { if (v && !att.marked[k]) att.marked[k] = true; });
            }
            Object.entries(matched.visited || {}).forEach(([k, v]) => { if (v) att.visited[k] = true; });
            if (!att.qTimes) att.qTimes = {};
            Object.entries(matched.qTimes || {}).forEach(([k, v]) => { if ((v || 0) > (att.qTimes[k] || 0)) att.qTimes[k] = v; });
            cbtAnchorExamClock(`live_${subId}`, att, matched.maxElapsedSec || 0);
            await finalizeSubjectExam(subId, true);
            return;
          }
        }
      }

      let res;
      cbtShieldRestoring = true;
      try {
        res = await origStartLive.call(this, subId, aId, qIdx);

        if (matched && examSubjectId === subId) {
          const att = getAttempt(subId, currentUser.id);
          if (att && !att.submittedAt) {
            cbtAnchorExamClock(`live_${subId}`, att, matched.maxElapsedSec || 0);
            const localTs = Number(matched.savedAt) || 0;
            const cloudTs = Number(att.updatedAt) || 0;
            let mergedNew = false;

            if (localTs > cloudTs) {
              const nextAns = { ...(matched.answers || {}) };
              const nextMrk = { ...(matched.marked || {}) };
              if (JSON.stringify(att.answers || {}) !== JSON.stringify(nextAns) || JSON.stringify(att.marked || {}) !== JSON.stringify(nextMrk)) {
                att.answers = nextAns;
                att.marked = nextMrk;
                att.updatedAt = localTs;
                mergedNew = true;
              }
            } else {
              Object.entries(matched.answers || {}).forEach(([k, v]) => {
                if (!att.answers[k] && v) { att.answers[k] = v; mergedNew = true; }
              });
              Object.entries(matched.marked || {}).forEach(([k, v]) => {
                if (v && !att.marked[k]) { att.marked[k] = true; mergedNew = true; }
              });
            }

            Object.entries(matched.visited || {}).forEach(([k, v]) => {
              if (v) att.visited[k] = true;
            });
            if (!att.qTimes) att.qTimes = {};
            Object.entries(matched.qTimes || {}).forEach(([k, v]) => {
              if ((v || 0) > (att.qTimes[k] || 0)) att.qTimes[k] = v;
            });
            if (matched.authorIndices && typeof matched.authorIndices === "object") {
              examAuthorIndices = { ...examAuthorIndices, ...matched.authorIndices };
            }
            const wantSummary = matched.screenMode === "summary" && examScreenMode !== "summary";
            if (wantSummary) examScreenMode = "summary";
            if (mergedNew) {
              scheduleAttemptCloudSave(subId);
              renderExamScreen();
              showToast("⚡ Synced all answers from local backup!", "success");
            } else if (wantSummary) {
              renderExamScreen();
            }
          }
        }
      } finally {
        cbtShieldRestoring = false;
      }
      cbtSaveExamShieldNow(false);
      return res;
    };
    wrappedStartLive.__cbtWrapped = origStartLive.__cbtWrapped;
    wrappedStartLive.__cbtShieldWrapped = true;
    window.startOrResumeExam = wrappedStartLive;
  }

  if (typeof window.finalizeSubjectExam === "function" && !window.finalizeSubjectExam.__cbtShieldWrapped) {
    const origFinLive = window.finalizeSubjectExam;
    const wrappedFinLive = async function (subId, isAuto) {
      const res = await origFinLive.call(this, subId, isAuto);
      const att = getAttempt(subId, currentUser.id);
      if (att && att.submittedAt) {
        cbtClearExamShield("live");
        cbtClearClockHighWater(`live_${subId}`);
      }
      return res;
    };
    wrappedFinLive.__cbtShieldWrapped = true;
    window.finalizeSubjectExam = wrappedFinLive;
  }

  if (typeof window.enterAppScreen === "function" && !window.enterAppScreen.__cbtShieldWrapped) {
    const origEnter = window.enterAppScreen;
    const wrappedEnter = async function (...args) {
      const res = await origEnter.apply(this, args);
      cbtBindExamShieldWrappers();
      setTimeout(cbtCheckPendingExamShield, 350);
      return res;
    };
    wrappedEnter.__cbtLiveWrapped = origEnter.__cbtLiveWrapped;
    wrappedEnter.__cbtShieldWrapped = true;
    window.enterAppScreen = wrappedEnter;
  }

  // Instant 0ms shield save on question navigation (works for both buttons AND touch swipe!)
  ["pqNextQ", "pqPrevQ", "jumpPqQ", "pyqNextQ", "pyqPrevQ", "jumpPyqQ", "switchPyqSection", "nextExamQ", "prevExamQ", "jumpExamQ", "switchExamFriend"].forEach((fnName) => {
    const origNav = window[fnName];
    if (typeof origNav !== "function" || origNav.__cbtShieldNavWrapped) return;
    const wrappedNav = function (...args) {
      const r = origNav.apply(this, args);
      if (cbtIsAnyExamRunning()) cbtSaveExamShieldNow(false);
      return r;
    };
    wrappedNav.__cbtShieldNavWrapped = true;
    window[fnName] = wrappedNav;
  });
}

let cbtShieldDirty = false;
let cbtShieldClickTimer = null;

function cbtIsAnyExamRunning() {
  return Boolean(
    examSubjectId ||
    (typeof pyqRun !== "undefined" && pyqRun) ||
    (typeof pqRun !== "undefined" && pqRun)
  );
}

function initExamShieldEngine() {
  cbtBindExamShieldWrappers();
  if (cbtShieldInitDone) return;
  cbtShieldInitDone = true;

  // Prevent accidental backdrop-click dismissal on ALL popups/modals (must use ×, Cancel, or Back)
  document.addEventListener("click", (ev) => {
    if (ev.target && ev.target.id === "modal-overlay") {
      ev.stopImmediatePropagation();
      ev.preventDefault();
    }
  }, true);

  // Zero work outside active exams! Inside exam, debounce shield save cleanly.
  document.addEventListener("click", () => {
    if (!cbtIsAnyExamRunning()) return;
    cbtShieldDirty = true;
    if (cbtShieldClickTimer) clearTimeout(cbtShieldClickTimer);
    cbtShieldClickTimer = setTimeout(() => {
      cbtShieldClickTimer = null;
      if (cbtIsAnyExamRunning() && cbtShieldDirty) {
        cbtShieldDirty = false;
        cbtSaveExamShieldNow(false);
      }
    }, 350);
  }, { passive: true, capture: true });

  const flushIfExam = () => {
    if (!cbtIsAnyExamRunning()) return;
    cbtShieldDirty = false;
    cbtSaveExamShieldNow(true);
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flushIfExam();
  });
  window.addEventListener("pagehide", flushIfExam);
  window.addEventListener("beforeunload", flushIfExam);
  window.addEventListener("blur", flushIfExam);

  setInterval(() => {
    if (cbtIsAnyExamRunning()) {
      cbtShieldDirty = false;
      cbtSaveExamShieldNow(false);
    }
  }, 6000);

  /* Logout cleanup handled by cbtAttachEngineAuthListeners() */
}

initExamShieldEngine();
document.addEventListener("DOMContentLoaded", cbtBindExamShieldWrappers);
window.addEventListener("load", cbtBindExamShieldWrappers);

/* =========================================================
   6. UNIFIED FIREBASE CLOUD SYNC ENGINE (personal/{uid}/sync/state)
   - Syncs Leitner Boxes, Daily Goal/Streak, Smart Blitz History,
     Dark/Light Theme & Personal AI Prefs in 1 tiny Firestore doc
   - Auto-migrates old localStorage data once (ZERO data loss!) and
     removes old localStorage keys so Chrome storage stays super clean
   - 0ms in-memory reads + debounced/session-end Firestore writes
========================================================= */
let cbtCloudSync = {
  uid: "",
  loaded: false,
  dirty: false,
  pendingPatch: null,
  loadingPromise: null,
  saveTimer: null,
  data: {
    leitner: {},
    stars: {},
    daily: {},
    blitz: { sessionNo: 0, history: {}, chapCounts: {} },
    theme: "light",
    personalAiKey: "",
    paidAiMode: false
  }
};

function cbtCloudSyncDefaultData() {
  return {
    leitner: {},
    stars: {},
    daily: {},
    blitz: { sessionNo: 0, history: {}, chapCounts: {} },
    theme: "light",
    personalAiKey: "",
    paidAiMode: false
  };
}

function cbtCloudSyncGet() {
  if (!currentUser) return cbtCloudSyncDefaultData();
  if (cbtCloudSync.uid !== currentUser.id) {
    cbtCloudSync.uid = currentUser.id;
    cbtCloudSync.loaded = false;
    cbtCloudSync.dirty = false;
    cbtCloudSync.pendingPatch = null;
    cbtCloudSync.data = cbtCloudSyncDefaultData();
  }
  return cbtCloudSync.data;
}

function cbtCloudSyncTrimData(d) {
  if (!d || typeof d !== "object") return cbtCloudSyncDefaultData();
  if (!d.leitner || typeof d.leitner !== "object") d.leitner = {};
  if (!d.stars || typeof d.stars !== "object") d.stars = {};
  if (!d.daily || typeof d.daily !== "object") d.daily = {};
  if (!d.blitz || typeof d.blitz !== "object") d.blitz = { sessionNo: 0, history: {}, chapCounts: {} };
  if (!d.blitz.history || typeof d.blitz.history !== "object") d.blitz.history = {};
  if (!d.blitz.chapCounts || typeof d.blitz.chapCounts !== "object") d.blitz.chapCounts = {};
  d.blitz.sessionNo = Math.max(0, Number(d.blitz.sessionNo) || 0);

  // Trim daily practice map to last 45 days
  const dKeys = Object.keys(d.daily).sort();
  if (dKeys.length > 45) {
    dKeys.slice(0, dKeys.length - 45).forEach((k) => delete d.daily[k]);
  }

  // Trim Blitz question history to max 160 entries (keep weak + most recently played)
  const hEntries = Object.entries(d.blitz.history);
  if (hEntries.length > 160) {
    hEntries.sort((a, b) => {
      const wa = (a[1] && a[1].wrong) || 0;
      const wb = (b[1] && b[1].wrong) || 0;
      if ((wb > 0) !== (wa > 0)) return wb > 0 ? 1 : -1;
      const sa = (a[1] && a[1].lastSession) || 0;
      const sb = (b[1] && b[1].lastSession) || 0;
      if (sb !== sa) return sb - sa;
      return ((b[1] && b[1].lastAt) || 0) - ((a[1] && a[1].lastAt) || 0);
    });
    const nextHist = {};
    hEntries.slice(0, 160).forEach(([k, v]) => { nextHist[k] = v; });
    d.blitz.history = nextHist;
  }

  // Trim Blitz chapter counts to max 120 chapters
  const cEntries = Object.entries(d.blitz.chapCounts);
  if (cEntries.length > 120) {
    const nextCh = {};
    cEntries.slice(-120).forEach(([k, v]) => { nextCh[k] = v; });
    d.blitz.chapCounts = nextCh;
  }

  d.theme = d.theme === "dark" ? "dark" : "light";
  d.personalAiKey = typeof d.personalAiKey === "string" ? d.personalAiKey : "";
  d.paidAiMode = Boolean(d.paidAiMode);
  return d;
}

function cbtCloudSyncMergeLegacyLocal(uidVal, cloudObj) {
  let migrated = false;
  const legacyKeysToClean = [];

  // 1. Legacy Leitner Box map
  const lKey = `cbt_leitner_v1_${uidVal}`;
  try {
    const rawL = localStorage.getItem(lKey);
    if (rawL) {
      const parsedL = JSON.parse(rawL);
      if (parsedL && typeof parsedL === "object") {
        Object.entries(parsedL).forEach(([qKey, entry]) => {
          if (!entry || !entry.box) return;
          const cur = cloudObj.leitner[qKey];
          if (!cur || (Number(entry.lastAt) || 0) > (Number(cur.lastAt) || 0)) {
            cloudObj.leitner[qKey] = {
              box: Math.max(1, Math.min(4, Number(entry.box) || 1)),
              lastAt: Number(entry.lastAt) || Date.now(),
              nextDue: Number(entry.nextDue) || 0
            };
            migrated = true;
          }
        });
      }
      legacyKeysToClean.push(lKey);
    }
  } catch (_) {}

  // 2. Legacy Daily Practice Goal & Streak
  const dKey = `cbt_daily_${uidVal}`;
  try {
    const rawD = localStorage.getItem(dKey);
    if (rawD) {
      const parsedD = JSON.parse(rawD);
      if (parsedD && typeof parsedD === "object") {
        Object.entries(parsedD).forEach(([dateStr, cnt]) => {
          const n = Math.max(0, Number(cnt) || 0);
          if (n > (Number(cloudObj.daily[dateStr]) || 0)) {
            cloudObj.daily[dateStr] = n;
            migrated = true;
          }
        });
      }
      legacyKeysToClean.push(dKey);
    }
  } catch (_) {}

  // 3. Legacy Theme preference
  try {
    const rawTheme = localStorage.getItem("cbt_pref_theme_v1");
    if (rawTheme === "dark" || rawTheme === "light") {
      if (!cloudObj._hasCloudTheme) {
        cloudObj.theme = rawTheme;
        migrated = true;
      }
      legacyKeysToClean.push("cbt_pref_theme_v1");
    }
    legacyKeysToClean.push("cbt_pref_font_scale_v1");
  } catch (_) {}

  // 4. Legacy Personal AI key & Paid mode
  try {
    const rawKey = (localStorage.getItem("cbt_gemini_key") || "").trim();
    if (rawKey && !cloudObj.personalAiKey) {
      cloudObj.personalAiKey = rawKey;
      migrated = true;
    }
    if (rawKey) legacyKeysToClean.push("cbt_gemini_key");

    const rawPaid = localStorage.getItem("cbt_ai_paid_mode_v1");
    if (rawPaid === "1" && !cloudObj.paidAiMode) {
      cloudObj.paidAiMode = true;
      migrated = true;
    }
    if (rawPaid !== null) legacyKeysToClean.push("cbt_ai_paid_mode_v1");
  } catch (_) {}

  return { migrated, legacyKeysToClean };
}

function cbtCloudSyncApplyAfterLoad() {
  const d = cbtCloudSync.data;
  if (typeof cbtExApplyTheme === "function") {
    cbtExApplyTheme(d.theme || "light", false);
  }
  // Never flash Stats / Smart 10-Q Blitz behind the loader while restoring a fullscreen viewer or exam!
  if (typeof cbtIsRestoring !== "undefined" && cbtIsRestoring) return;

  const isRev = typeof revQuizActive !== "undefined" && revQuizActive;
  const isBlitz = typeof cbtBlitzActive !== "undefined" && cbtBlitzActive;
  const isUv = typeof cbtUvActive !== "undefined" && cbtUvActive;

  // If Finished Blitz Result was restored on refresh before cloud sync arrived, refresh live Star Vault pills preserving scroll!
  if (isBlitz && typeof cbtBlitzRun !== "undefined" && cbtBlitzRun && cbtBlitzRun.finished && typeof cbtRenderBlitzScreen === "function") {
    try {
      const prevY = cbtGetScrollY();
      cbtRenderBlitzScreen();
      if (prevY > 0) cbtRestoreScroll(prevY);
    } catch (_) {}
    return;
  }

  // If Flashcards or Revision Quiz was restored on refresh before cloud sync arrived, update Leitner Box badge in-place!
  if (isRev && (typeof revQuizFinished === "undefined" || !revQuizFinished)) {
    if (typeof revFlashMode !== "undefined" && revFlashMode && typeof renderVaultFlashcardScreen === "function") {
      try { renderVaultFlashcardScreen(); } catch (_) {}
    } else if (typeof renderRevisionQuiz === "function") {
      try { renderRevisionQuiz(); } catch (_) {}
    }
    return;
  }

  if (typeof activeTab !== "undefined" && activeTab === "stats") {
    if (!isRev && !isBlitz && !isUv) {
      if (typeof renderStatsDashboard === "function") {
        try {
          const prevY = cbtGetScrollY();
          renderStatsDashboard();
          if (prevY > 0) cbtRestoreScroll(prevY);
        } catch (_) {}
      } else if (typeof renderPyqStatsWidget === "function") {
        renderPyqStatsWidget("pyq-stats-widget");
      }
    }
  }
}

async function cbtCloudSyncLoad(force = false) {
  if (!currentUser || !fs) return cbtCloudSyncDefaultData();
  const uidVal = currentUser.id;

  if (!force && cbtCloudSync.uid === uidVal && cbtCloudSync.loaded) {
    return cbtCloudSync.data;
  }
  if (cbtCloudSync.loadingPromise && cbtCloudSync.uid === uidVal && !force) {
    return cbtCloudSync.loadingPromise;
  }

  cbtCloudSync.uid = uidVal;
  cbtCloudSync.loadingPromise = (async () => {
    try {
      const ref = fs.collection("personal").doc(uidVal).collection("sync").doc("state");
      const snap = await ref.get();
      const base = cbtCloudSyncDefaultData();
      let hasCloudTheme = false;

      if (snap.exists) {
        const raw = snap.data() || {};
        if (raw.leitner && typeof raw.leitner === "object") base.leitner = { ...raw.leitner };
        if (raw.stars && typeof raw.stars === "object") base.stars = { ...raw.stars };
        if (raw.daily && typeof raw.daily === "object") base.daily = { ...raw.daily };
        if (raw.blitz && typeof raw.blitz === "object") {
          base.blitz = {
            sessionNo: Number(raw.blitz.sessionNo) || 0,
            history: raw.blitz.history && typeof raw.blitz.history === "object" ? { ...raw.blitz.history } : {},
            chapCounts: raw.blitz.chapCounts && typeof raw.blitz.chapCounts === "object" ? { ...raw.blitz.chapCounts } : {}
          };
        }
        if (raw.theme === "dark" || raw.theme === "light") {
          base.theme = raw.theme;
          hasCloudTheme = true;
        }
        if (typeof raw.personalAiKey === "string") base.personalAiKey = raw.personalAiKey;
        if (typeof raw.paidAiMode === "boolean") base.paidAiMode = raw.paidAiMode;
      }

      base._hasCloudTheme = hasCloudTheme;
      const { migrated, legacyKeysToClean } = cbtCloudSyncMergeLegacyLocal(uidVal, base);
      delete base._hasCloudTheme;

      let clean = cbtCloudSyncTrimData(base);
      let hadPending = false;
      if (cbtCloudSync.pendingPatch && typeof cbtCloudSync.pendingPatch === "object") {
        const pp = cbtCloudSync.pendingPatch;
        cbtCloudSync.pendingPatch = null;
        if (pp.leitner) clean.leitner = { ...clean.leitner, ...pp.leitner };
        if (pp.stars) clean.stars = { ...clean.stars, ...pp.stars };
        if (pp.daily) clean.daily = { ...clean.daily, ...pp.daily };
        if (pp.blitz) clean.blitz = pp.blitz;
        if (pp.theme !== undefined) clean.theme = pp.theme;
        if (pp.personalAiKey !== undefined) clean.personalAiKey = pp.personalAiKey;
        if (pp.paidAiMode !== undefined) clean.paidAiMode = pp.paidAiMode;
        clean = cbtCloudSyncTrimData(clean);
        hadPending = true;
      }

      cbtCloudSync.data = clean;
      cbtCloudSync.loaded = true;

      if (migrated || hadPending) {
        cbtCloudSync.dirty = false;
        await ref.set({ ...clean, updatedAt: Date.now() }, { merge: true });
        legacyKeysToClean.forEach((k) => {
          try { localStorage.removeItem(k); } catch (_) {}
        });
      } else if (legacyKeysToClean.length) {
        legacyKeysToClean.forEach((k) => {
          try { localStorage.removeItem(k); } catch (_) {}
        });
      }

      cbtCloudSyncApplyAfterLoad();
      return cbtCloudSync.data;
    } catch (err) {
      console.warn("Cloud sync load warning:", err);
      return cbtCloudSync.data;
    } finally {
      cbtCloudSync.loadingPromise = null;
    }
  })();

  return cbtCloudSync.loadingPromise;
}

async function cbtCloudSyncFlushNow() {
  if (cbtCloudSync.saveTimer) {
    clearTimeout(cbtCloudSync.saveTimer);
    cbtCloudSync.saveTimer = null;
  }
  // P1-7 Fix: NEVER flush default empty object to Firestore before initial cloud load finishes!
  if (!currentUser || !fs || !cbtCloudSync.dirty || !cbtCloudSync.loaded) return;
  const uidVal = currentUser.id;
  if (cbtCloudSync.uid !== uidVal) return;

  const payload = cbtCloudSyncTrimData(cbtCloudSync.data);
  cbtCloudSync.dirty = false;
  try {
    await fs
      .collection("personal")
      .doc(uidVal)
      .collection("sync")
      .doc("state")
      .set({ ...payload, updatedAt: Date.now() }, { merge: true });
  } catch (err) {
    cbtCloudSync.dirty = true;
    console.warn("Cloud sync save warning:", err);
  }
}

function cbtCloudSyncSave(partial, immediate = false) {
  if (!currentUser) return;
  const cur = cbtCloudSyncGet();
  if (partial && typeof partial === "object") {
    if (partial.leitner !== undefined) cur.leitner = partial.leitner;
    if (partial.stars !== undefined) cur.stars = partial.stars;
    if (partial.daily !== undefined) cur.daily = partial.daily;
    if (partial.blitz !== undefined) cur.blitz = partial.blitz;
    if (partial.theme !== undefined) cur.theme = partial.theme === "dark" ? "dark" : "light";
    if (partial.personalAiKey !== undefined) cur.personalAiKey = String(partial.personalAiKey || "");
    if (partial.paidAiMode !== undefined) cur.paidAiMode = Boolean(partial.paidAiMode);
  }
  cbtCloudSync.data = cbtCloudSyncTrimData(cur);

  // P1-7 Fix: Queue ONLY changed fields if cloud sync hasn't finished initial load yet!
  if (!cbtCloudSync.loaded) {
    if (!cbtCloudSync.pendingPatch) cbtCloudSync.pendingPatch = {};
    const pp = cbtCloudSync.pendingPatch;
    if (partial && typeof partial === "object") {
      if (partial.leitner !== undefined) pp.leitner = { ...(pp.leitner || {}), ...partial.leitner };
      if (partial.stars !== undefined) pp.stars = { ...(pp.stars || {}), ...partial.stars };
      if (partial.daily !== undefined) pp.daily = { ...(pp.daily || {}), ...partial.daily };
      if (partial.blitz !== undefined) pp.blitz = partial.blitz;
      if (partial.theme !== undefined) pp.theme = partial.theme === "dark" ? "dark" : "light";
      if (partial.personalAiKey !== undefined) pp.personalAiKey = String(partial.personalAiKey || "");
      if (partial.paidAiMode !== undefined) pp.paidAiMode = Boolean(partial.paidAiMode);
    }
    cbtCloudSync.dirty = true;
    cbtCloudSyncLoad(false).catch(() => {});
    return;
  }

  cbtCloudSync.dirty = true;

  if (immediate) {
    cbtCloudSyncFlushNow();
  } else {
    if (cbtCloudSync.saveTimer) clearTimeout(cbtCloudSync.saveTimer);
    cbtCloudSync.saveTimer = setTimeout(() => {
      cbtCloudSync.saveTimer = null;
      cbtCloudSyncFlushNow();
    }, 1200);
  }
}

function cbtCloudSyncReset() {
  if (cbtCloudSync.saveTimer) {
    clearTimeout(cbtCloudSync.saveTimer);
    cbtCloudSync.saveTimer = null;
  }
  cbtCloudSync.uid = "";
  cbtCloudSync.loaded = false;
  cbtCloudSync.dirty = false;
  cbtCloudSync.pendingPatch = null;
  cbtCloudSync.loadingPromise = null;
  cbtCloudSync.data = cbtCloudSyncDefaultData();
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden && cbtCloudSync.dirty) cbtCloudSyncFlushNow();
});
window.addEventListener("pagehide", () => {
  if (cbtCloudSync.dirty) cbtCloudSyncFlushNow();
});
function cbtIsQuestionStarred(starKey, examMarked = false) {
  if (!starKey || !currentUser) return Boolean(examMarked);
  const syncData = cbtCloudSyncGet();
  const stars = syncData && syncData.stars && typeof syncData.stars === "object" ? syncData.stars : null;
  if (stars && Object.prototype.hasOwnProperty.call(stars, starKey)) {
    return Boolean(stars[starKey]);
  }
  return Boolean(examMarked);
}

function cbtToggleQuestionStar(starKey, examMarked = false) {
  if (!starKey || !currentUser) return false;
  const syncData = cbtCloudSyncGet();
  const stars = { ...((syncData && syncData.stars) || {}) };
  const nextVal = !cbtIsQuestionStarred(starKey, examMarked);
  if (nextVal === Boolean(examMarked)) {
    delete stars[starKey];
  } else {
    stars[starKey] = nextVal;
  }
  cbtCloudSyncSave({ stars }, false);
  if (typeof haptic === "function") haptic(12);
  return nextVal;
}

/* =========================================================
   7. ENGINE AUTH CLEANUP + SAFE APP BOOTSTRAP
   - Ensures all split modules & wrappers load before bootApp()
========================================================= */
let cbtEngineAuthBound = false;

function cbtAttachEngineAuthListeners() {
  if (cbtEngineAuthBound) return;
  if (typeof auth === "undefined" || !auth || typeof auth.onAuthStateChanged !== "function") return;
  cbtEngineAuthBound = true;
  auth.onAuthStateChanged((fbUser) => {
    if (!fbUser) {
      stopRealtimeCoreSync();
      cbtShieldPromptShown = false;
      cbtClearExamShield();
    }
  });
}

// Offline -> Online Auto-Sync Recovery (zero UI clutter, zero data loss)
window.addEventListener("offline", () => {
  if (typeof showToast === "function") {
    showToast("📡 Offline — your progress is saved locally", "warn");
  }
});

window.addEventListener("online", () => {
  if (!currentUser) return;
  if (typeof showToast === "function") {
    showToast("🌐 Back online — syncing saved progress...", "success");
  }
  cbtSyncServerTimeOffset(true).then(() => {
    if (typeof cbtEnforceActiveExamTimeoutsNow === "function") cbtEnforceActiveExamTimeoutsNow();
  }).catch(() => {});
  if (cbtCloudSync.dirty) {
    cbtCloudSyncFlushNow().catch(() => {});
  }
  if (typeof examSubjectId !== "undefined" && examSubjectId && typeof scheduleAttemptCloudSave === "function") {
    scheduleAttemptCloudSave(examSubjectId);
  } else if (typeof loadCoreData === "function") {
    const oldSig = getCoreSig();
    loadCoreData().then(() => {
      if (currentUser && getCoreSig() !== oldSig) scheduleRealtimeViewRefresh();
    }).catch(() => {});
  }
});

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    if (typeof bootApp === "function") bootApp();
  });
} else {
  if (typeof bootApp === "function") bootApp();
}
