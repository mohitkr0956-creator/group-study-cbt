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
  if (!currentUser||cbtNet.pending) return;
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
      if(cbtParkExam("pq",pqRun,isAuto))return;
      pqRun._submitting = true;
      const owner=cbtSession(),run=pqRun;
      const qid = typeof pqActiveQuiz !== "undefined" && pqActiveQuiz ? pqActiveQuiz.id : "";
      try {
        const res = await origFinPq.call(this, isAuto);
        if (cbtValid(owner)&&qid&&(!pqRun||pqRun===run)) cbtClearClockHighWater(`pq_${qid}`);
        return res;
      } catch (err) {
        if (cbtValid(owner)&&pqRun===run) run._submitting = false;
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

let cbtScrollTask=0,cbtInteraction=0;
function cbtCancelScroll(){++cbtScrollTask;++cbtInteraction;}
function cbtTouchMode(ev){
  if(ev.pointerType==="touch" || ev.pointerType==="pen" || ev.type==="touchstart")
    document.documentElement.setAttribute("data-cbt-pointer","touch");
  else document.documentElement.setAttribute("data-cbt-pointer","mouse");
  cbtCancelScroll();
}
document.addEventListener("pointerdown",cbtTouchMode,{capture:true,passive:true});
document.addEventListener("touchstart",cbtTouchMode,{capture:true,passive:true});
function cbtKeyboardMode(ev){
  if(ev && ev.key!=="Tab" && ev.key!=="Escape" && !ev.key?.startsWith("Arrow"))return;
  document.documentElement.removeAttribute("data-cbt-pointer");
  cbtCancelScroll();
}
document.addEventListener("keydown",cbtKeyboardMode,true);
window.addEventListener("wheel",cbtCancelScroll,{passive:true});
window.addEventListener("touchmove",cbtCancelScroll,{passive:true});
function cbtRestoreScroll(y=0){
  const top=Math.max(0,Math.round(Number(y)||0)), token=cbtViewToken(), seq=++cbtScrollTask;
  let last=cbtGetScrollY();
  const apply=()=>{
    if(seq!==cbtScrollTask || !cbtViewValid(token) || Math.abs(cbtGetScrollY()-last)>2)return;
    if(last!==top)window.scrollTo({top,left:0,behavior:"instant"});
    last=cbtGetScrollY();
    if(last!==top && tries++<8)setTimeout(apply,80);
  };
  let tries=0;
  apply();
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
      delete copy.draft;
      delete copy.localPicks;
      return copy;
    });
    cbtWriteBoth(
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
    const obj = cbtOwnedState(CBT_NAV_STACK_SESS_KEY);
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

// A tab has first claim. Android process death can discard sessionStorage.
let cbtCheckpointWarning=false, cbtEntering=false;
function cbtWriteBoth(key,value){
  let ok=true;
  try{sessionStorage.setItem(key,value);}catch(_){ok=false;}
  try{localStorage.setItem(cbtOwnerKey(key),value);}catch(_){ok=false;}
  if(!ok&&!cbtCheckpointWarning){
    cbtCheckpointWarning=true;
    showToast("Device storage limited. Refresh recovery may be incomplete.","warn");
  }
}
function cbtOwnedState(key){
  if(!cbtValid(cbtSession()))return null;
  for(const name of ["sessionStorage","localStorage"]){
    try{
      const store=window[name];
      const data=JSON.parse(store.getItem(name==="sessionStorage"?key:cbtOwnerKey(key)));
      if(data?.uid===currentUser.id)return data;
    }catch(_){}
  }
  return null;
}
function cbtWorkKey(r){
  switch(r.type){
    case "revQuiz":return "cbt_rev_reload_v1";
    case "blitz":return "cbt_blitz_reload_v1";
    case "pyqWrongRetry":return CBT_PYQ_WRONG_RETRY_KEY;
    case "pyqAudit":return cbtAuditKey(r.scopeType,r.scopeKey);
    case "pyqStudio":return r.editId && cbtPyqEditDraftKey(r.editId);
  }
}
function cbtCheckpointWork(r,restore=false){
  try{
    const key=cbtWorkKey(r);
    if(!key)return;
    const scoped=cbtOwnerKey("cbt_work_v20");
    if(restore){
      const w=JSON.parse(localStorage.getItem(scoped));
      if(w?.uid===currentUser.id && w.key===key && !sessionStorage.getItem(key))
        sessionStorage.setItem(key,w.raw);
    }else{
      const raw=sessionStorage.getItem(key);
      if(raw && JSON.parse(raw).uid===currentUser.id)
        localStorage.setItem(scoped,JSON.stringify({uid:currentUser.id,key,raw}));
      else localStorage.removeItem(scoped);
    }
  }catch(_){if(!cbtCheckpointWarning){cbtCheckpointWarning=true;showToast("Draft checkpoint unavailable.","warn");}}
}
function cbtFieldIds(r,personal){
  const fields=personal?["pq-category","pq-title","pq-time","pq-neg","pq-bulk-text"]:[];
  if(r.type==="builder")fields.push("q-text","opt-A","opt-B","opt-C","opt-D","q-topic","q-correct","q-exp","q-revision");
  if(r.type==="tab"&&r.tab==="create")fields.push("sub-category","sub-title","sub-qcount","sub-time","sub-marks","sub-neg","sub-exam-date","sub-start-time","sub-admin-attempt");
  return fields;
}
function cbtCaptureFields(r){
  const personal=!!document.getElementById("pq-title") && document.getElementById("modal-overlay")?.classList.contains("hidden")===false && !!document.getElementById("pq-title").tagName;
  const fields={};
  for(const id of cbtFieldIds(r,personal)){
    const e=document.getElementById(id);
    if(e&&!e.disabled)fields[id]=e.type==="checkbox"?e.checked:e.value;
  }
  const draft={fields,personal,tab:personal?pqCreatorTab:null};
  if(r.type==="builder"){
    draft.edit=editingQuestionId;
    draft.original=getSet(r.subId,currentUser.id)?.questions?.find(q=>q.id===editingQuestionId);
  }
  if(r.type==="tab"&&r.tab==="create")draft.mode=createFormMode;
  if(r.type==="personalReview")r.statusFilter=pqReviewStatusFilter;
  r.chartLeft=document.getElementById("stats-chart-scroll")?.scrollLeft||0;
  r.stripLeft=document.getElementById("vault-source-strip")?.scrollLeft||0;
  return draft;
}
function cbtApplyFields(r,d){
  if(!d)return;
  if(d.personal){openPersonalQuizCreator();if(d.tab==="bulk")switchPqCreatorTab("bulk");}
  for(const id of cbtFieldIds(r,d.personal)){
    const e=document.getElementById(id), value=d.fields?.[id];
    if(!e||e.disabled||value==null)continue;
    if(e.type==="checkbox")e.checked=value===true;
    else if(typeof value==="string")e.value=value;
  }
}
function cbtPersistSessionRoute(routeObj,draft) {
  if(!cbtValid(cbtSession())||!routeObj||routeObj.type==="overlay")return;
  const payload={...routeObj,uid:currentUser.id,scrollY:routeObj.scrollY??cbtGetScrollY(),savedAt:Date.now()};
  if(draft)payload.draft=draft;
  try {
    sessionStorage.setItem("cbt_route_v2", JSON.stringify(payload));
    localStorage.removeItem(cbtOwnerKey("cbt_route_v2"));
  } catch (_) {}
}
function cbtGetPersistedSessionRoute(){
  try {
    const raw = sessionStorage.getItem("cbt_route_v2");
    if (!raw) return null;
    const obj = JSON.parse(raw);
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
  if(cur.type==="personalReview")cur.statusFilter=pqReviewStatusFilter;
  if(cur.type==="tab"&&cur.tab==="stats")cur.stripLeft=document.getElementById("vault-source-strip")?.scrollLeft||0;
  if(cur.type==="tab"&&cur.tab==="stats")cur.chartLeft=document.getElementById("stats-chart-scroll")?.scrollLeft||0;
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
        selectedTests57:[...new Set(u.items.map(v=>v.subId))],
        ...(u.items[0]?.stamp59!=null?{vaultOrder59:u.items.map(v=>[v.subId,String(v.q.id),v.stamp59])}:{}),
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
  const rootRoute = { ...(route || { type: "tab", tab: "create" }), scrollY: route?.scrollY??0 };
  delete rootRoute.draft;
  delete rootRoute.localPicks;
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

  if(route.type!=="overlay")cbtCancelRestore();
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
  if (typeof pyqAuditState !== "undefined" && pyqAuditState) { cbtSavePyqAuditSessionSnap(); pyqAuditState = null; }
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

let cbtRestoreGeneration=0,cbtBlockedRoute=null;
function cbtCancelRestore(){
  if(typeof cbtEduCancel==="function")cbtEduCancel();
  ++cbtRestoreGeneration;
  cbtIsRestoring=false;cbtBlockedRoute=null;
  cbtCancelScroll();
  setLoading(false);
}
function cbtViewToken(){return {...cbtSession(),nav:cbtRestoreGeneration};}
function cbtViewValid(t){return cbtValid(t) && t.nav===cbtRestoreGeneration;}
// V24 distinguishes a new document navigation from a reload. Only the entry
// path makes this decision. Visibility, focus and persisted pageshow never do.
function cbtLaunchKind(login=false){
  if(login)return "login";
  // Minimized & discarded tab -> treat as fresh launch so normal page opens + Exam Resume popup shows!
  if(document.wasDiscarded)return "fresh";
  try{
    const type=performance.getEntriesByType?.("navigation")?.[0]?.type;
    if(type==="reload")return "restore";
    if(type==="navigate"||type==="back_forward")return "fresh";
    if(performance.navigation)return performance.navigation.type===1?"restore":"fresh";
  }catch(_){}
  return "fresh";
}
function cbtLaunchTarget(login=false){
  const kind=cbtLaunchKind(login);
  const saved=cbtGetPersistedSessionRoute();
  const home={type:"tab",tab:"create",uid:currentUser.id,scrollY:0};
  const blockedAutoRoutes = ["exam", "pqExam", "pyqExam", "blitz", "revQuiz", "uvViewer", "historyReview", "pyqReview", "personalReview"];
  if(kind==="restore" && saved && saved.type && saved.type!=="overlay" && !blockedAutoRoutes.includes(saved.type)){
    return {route:saved};
  }
  // Always open fresh on Home (Create) after minimize/close or when leaving exam/practice/review.
  // Any unfinished exam (Live / PYQ / Personal) will automatically show the "Exam Resume Alert" popup!
  const d=saved?.draft;
  if(d?.fields && saved?.type==="tab" && saved.tab==="create"){
    home.draft={fields:d.fields,mode:d.mode,personal:false};
  }
  if(d?.fields && (d.personal || saved?.type==="builder")){
    try{
      if(d.personal)cbtWriteBoth("cbt_form_personal",JSON.stringify({...d,uid:currentUser.id}));
      if(saved.type==="builder")cbtWriteBoth("cbt_form_builder_"+saved.subId,JSON.stringify({...d,uid:currentUser.id,personal:false}));
    }catch(_){}
  }
  return {route:home,home:true};
}
function cbtTakeLaunchForm(name,accept){
  if(!cbtValid(cbtSession()))return;
  try{
    const key="cbt_form_"+name, draft=cbtOwnedState(key);
    if(draft && accept(draft)){
      sessionStorage.removeItem(key);
      localStorage.removeItem(cbtOwnerKey(key));
    }
  }catch(_){showToast("Draft could not be restored.","warn");}
}

function cbtStandaloneRoute(route){
  // The Create form only needs the verified role. Keep a scrolled draft list
  // gated until it has enough height for the existing anchor restoration.
  if(cbtEntering && route?.type==="tab" && route.tab==="create" && !route.scrollY)return true;
  return ["pqExam","pyqExam","personalHistory","personalReview","pyqFull",
    "pyqSubject","pyqRead","pyqReview"].includes(route?.type);
}
function cbtNeedsStudyState(r){
  return ["blitz","revQuiz","uvViewer"].includes(r?.type);
}
let cbtDeferredCore=null;
function cbtTrackCore(promise,owner){
  const job=cbtDeferredCore={owner};
  job.ready=promise.then(()=>{
    if(cbtDeferredCore===job && cbtValid(owner)){
      cbtDeferredCore=null;
      cbtRememberOverview();
      if(document.getElementById("create-draft-list-slot")?.querySelector?.("[data-await-core]"))
        refreshCreateTabDynamicSlots();
    }
    return true;
  },err=>{
    if(cbtDeferredCore!==job||!cbtValid(owner))return false;
    job.failed=true;
    if(err.code==="permission-denied")cbtLogout();
    else if(activeTab==="create"&&document.getElementById("create-draft-list-slot")?.querySelector?.("[data-await-core]")){
      document.getElementById("create-draft-list-slot").innerHTML=
        '<button data-await-core type="button" class="btn btn-outline" onclick="cbtWaitCore(cbtViewToken())">Retry draft list</button>';
    }else if(!cbtOffline())showToast("Group data unavailable. Reconnect and retry before opening group tests.","warn");
    return false;
  });
}
async function cbtWaitCore(token){
  const job=cbtDeferredCore;
  if(!job)return true;
  if(!cbtViewValid(token)||!cbtValid(job.owner))return false;
  if(job.failed){
    stopRealtimeCoreSync();
    cbtTrackCore(loadCoreData(true),cbtSession());
  }
  return cbtDeferredCore.ready;
}
function cbtRestoreRouteFast(route, opts = {}) {
  if (!route || !currentUser || (route.uid && route.uid !== currentUser.id)) return Promise.resolve(false);
  const forceFresh = Boolean(opts && opts.forceFresh);
  const owner = cbtSession(), generation = ++cbtRestoreGeneration;
  const active = () => cbtValid(owner) && generation === cbtRestoreGeneration;
  cbtBlockedRoute=null;
  const interaction=cbtInteraction;
  const finish=()=>{
    if(!active())return;
    cbtApplyFields(route,route.draft);
    if(interaction!==cbtInteraction)return;
    const chart=document.getElementById("stats-chart-scroll");
    if(chart&&Number.isFinite(route.chartLeft))chart.scrollLeft=route.chartLeft;
    const strip=document.getElementById("vault-source-strip");
    if(strip&&Number.isFinite(route.stripLeft))strip.scrollLeft=route.stripLeft;
    cbtRestoreScroll(targetScrollY);
  };
  const failed = () => {
    if (!active()) return false;
    setLoading(false);
    setExamChrome(false);
    showToast("Page could not load. Retry when connected.", "warn");
    const view = document.getElementById("main-view");
    const retry = document.createElement("button");
    retry.className = "btn btn-primary";
    retry.textContent = "Retry loading this page";
    retry.onclick = () => {
      if (active() && view.contains(retry)) cbtRestoreRouteFast(route,{forceFresh:true});
    };
    cbtBlockedRoute=route;
    view.textContent = (route.tab||route.type)+" unavailable. ";
    retry.setAttribute("aria-label","Retry "+(route.tab||route.type));
    view.appendChild(retry);
    retry.focus?.({preventScroll:true});
    cbtPersistSessionRoute(route);
    return false;
  };
  const targetScrollY = route.scrollY || 0;
  cbtIsRestoring = true;
  let asyncPromise = null;

  if(cbtDeferredCore && !cbtStandaloneRoute(route)){
    // A confirmed exit must release the timer even if group data is still loading.
    cbtCleanAllModesForRestore(false);
    return cbtWaitCore(cbtViewToken()).then(ok=>{
      if(!active())return false;
      cbtIsRestoring=false;
      if(!ok)return failed();
      return cbtRestoreRouteFast(route,opts);
    });
  }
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
          // Back already has a usable hub. Pending catalogues hydrate their own
          // slots. Leave navigation free for a second tap during a slow refresh.
          if (!forceFresh && !cbtEntering) {
            if (!gsCatalogPending() && pyqIndexCache._hasSlimAttempts) hydrateAllTestsPyqSections();
            break;
          }
          if (targetScrollY) cbtRestoreScroll(targetScrollY);
          asyncPromise=loadPyqIndex(forceFresh&&!cbtEntering,false)
            .then(()=>{if(active())renderHistoryTab();});
        } else if (t === "stats" && typeof renderStatsTab === "function") {
          if (route.statsScopeFilter && typeof statsScopeFilter !== "undefined") statsScopeFilter = route.statsScopeFilter;
          if (route.vaultSourceFilter && typeof vaultSourceFilter !== "undefined") vaultSourceFilter = route.vaultSourceFilter;
          if (route.vaultCategoryFilter && typeof vaultCategoryFilter !== "undefined") vaultCategoryFilter = route.vaultCategoryFilter;
          if (route.vaultFilter && typeof vaultFilter !== "undefined") vaultFilter = route.vaultFilter;
          if (route.vaultSubjectFilter && typeof vaultSubjectFilter !== "undefined") vaultSubjectFilter = route.vaultSubjectFilter;
          if (typeof cbtHydratePyqIndexFromSession === "function") cbtHydratePyqIndexFromSession();
          asyncPromise=renderStatsTab(false);
          if (targetScrollY && document.getElementById("pyq-stats-widget")) cbtRestoreScroll(targetScrollY);
        } else {
          if(t!=="create")throw Error("Unknown tab");
          createFormMode=route.draft?.mode==="single"?"single":"group";
          renderCreateTab();
        }
        break;
      }

      case "exam": {
        cbtSetNavActiveTab("live");
        asyncPromise = (async () => {
          let sub = db.subjects.find((s) => s.id === route.subId);
          if ((!sub || sub.status !== "live") && !cbtEntering) {
            await loadCoreData();
            if(!active())return;
            sub = db.subjects.find((s) => s.id === route.subId);
          }
          if (sub && sub.status === "live" && !hasSubmittedStatus(sub.id, currentUser.id) && !isSubjectTimeLocked(sub)) {
            cbtShieldPromptShown = true;
            cbtSetExamRefreshNavStack({ type: "tab", tab: "live" }, route);
            await startOrResumeExam(sub.id, route.authorId || null, route.qIndex || 0);
            if(!active())return;
          } else if (sub && hasSubmittedStatus(sub.id, currentUser.id)) {
            await jumpToMyResult(sub.id);
            if(!active())return;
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
          if(forceFresh&&(!hasSnap||!Number.isFinite(snap.startedAt)||snap.startedAt<=0||!(snap.durationMin>0)))throw Error("No saved deadline");
          if (hasSnap || route.quizId) {
            cbtShieldPromptShown = true;
            cbtSetExamRefreshNavStack({ type: "personalHistory" }, { type: "pqExam", quizId: route.quizId });
            await startPersonalExam(route.quizId, hasSnap ? Boolean(snap.isReattempt) : Boolean(route.isReattempt));
            if(!active())return;
            if(forceFresh&&!pqActiveQuiz&&cbtReadExamShield("pq"))throw Error("Quiz unavailable");
            if ((typeof pqActiveQuiz === "undefined" || !pqActiveQuiz) && typeof openPersonalHistoryView === "function") {
              setExamChrome(false);
              await openPersonalHistoryView(false);
              if(!active())return;
              cbtResetNavRoot({ type: "personalHistory" });
            }
          } else if (typeof openPersonalHistoryView === "function") {
            setExamChrome(false);
            await openPersonalHistoryView(true);
            if(!active())return;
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
          if(forceFresh&&(!hasSnap||!Number.isFinite(snap.startedAt)||snap.startedAt<=0||!(snap.durationMin>0)))throw Error("No saved deadline");
          if (hasSnap || route.pyqId) {
            cbtShieldPromptShown = true;
            const optsPyq = hasSnap && snap.isWrongRetry && Array.isArray(snap.wrongOnlyIds) && snap.wrongOnlyIds.length
              ? { wrongOnlyIds: snap.wrongOnlyIds }
              : {};
            cbtSetExamRefreshNavStack({ type: "tab", tab: "history" }, { type: "pyqExam", pyqId: route.pyqId });
            await startPyqExam(route.pyqId, optsPyq);
            if(!active())return;
            if(forceFresh&&!pyqActiveMeta&&cbtReadExamShield("pyq"))throw Error("Exam unavailable");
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
        } else throw Error("Missing practice snapshot");
        break;
      }
      case "revQuiz": {
        if (cbtRestoreRevQuizFromReload()) {
          const isRevDone = Boolean(typeof revQuizFinished !== "undefined" && revQuizFinished);
          const backSub = (typeof revQuizMeta !== "undefined" && revQuizMeta && revQuizMeta.backToSubId) || null;
          const parentR = backSub ? { type: "historySubject", subId: backSub } : { type: "tab", tab: "stats" };
          cbtSyncNavStackOnRefresh(parentR, { type: "revQuiz", finished: isRevDone, backToSubId: backSub });
        } else throw Error("Missing practice snapshot");
        break;
      }
      case "pyqWrongRetry": {
        cbtSetNavActiveTab("history");
        if (typeof cbtRestorePyqWrongRetryFromReload === "function" && cbtRestorePyqWrongRetryFromReload()) {

        } else throw Error("Missing practice snapshot");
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
            if(!active())return;
            if(!cbtUvActive||!cbtUvState?.items?.length)throw Error("Viewer unavailable");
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
            if(!active())return;
            if (!needFullIdx && forceFresh && typeof loadPyqIndex === "function") loadPyqIndex(true).catch(() => {});
            pyqViewActive = true;
            pyqReviewId = route.pyqId;
            if (route.sectionFilter) pyqReviewSectionFilter = route.sectionFilter;
            window.__cbtUvFromRefresh = true;
            try { openPyqReviewViewer(restoreMode, restoreStatus); } finally { window.__cbtUvFromRefresh = false; }
            applyUvStateAfterOpen();
          } else if (route.source === "personal" && route.quizId && typeof openPersonalQuizViewer === "function") {
            if (typeof fetchSinglePersonalQuiz === "function") {
              const quiz=await fetchSinglePersonalQuiz(route.quizId);
              if(!active())return;
              if(!quiz)throw Error("Quiz unavailable");
            } else if (typeof loadPersonalQuizzes === "function") {
              await loadPersonalQuizzes(forceFresh);
              if(!active())return;
            }
            pqReviewQuizId = route.quizId;
            window.__cbtUvFromRefresh = true;
            try { openPersonalQuizViewer(route.quizId, restoreMode, restoreStatus); } finally { window.__cbtUvFromRefresh = false; }
            applyUvStateAfterOpen();
          } else if (route.source === "group" && route.subId && route.userId && typeof openHistoryReviewViewer === "function") {
            if (!cbtEntering && !db.subjects.some(x=>x.id===route.subId)) await loadCoreData();
            if(!active())return;
            const sub = db.subjects.find((s) => s.id === route.subId);
            if (sub && await fetchHistorySubjectData(route.subId)) {
              if(!active())return;
              historyFolder = getTestFolderKey(sub);
              historySubjectId = route.subId;
              historyInspectUserId = route.userId;
              historyAuthorFilter = route.authorFilter || "all";
              window.__cbtUvFromRefresh = true;
              try { openHistoryReviewViewer(restoreMode, restoreStatus); } finally { window.__cbtUvFromRefresh = false; }
              applyUvStateAfterOpen();
            } else {
              throw Error("History unavailable");
            }
          } else if (route.source === "group_reattempt" && route.subId && typeof startTestReattemptPractice === "function") {
            if (!cbtEntering && !db.subjects.some(x=>x.id===route.subId)) await loadCoreData();
            if(!active())return;
            if (await fetchHistorySubjectData(route.subId)) {
              if(!active())return;
              historySubjectId = route.subId;
              window.__cbtUvFromRefresh = true;
              try { startTestReattemptPractice(route.subId); } finally { window.__cbtUvFromRefresh = false; }
              applyUvStateAfterOpen();
            } else {
              throw Error("History unavailable");
            }
          } else if (route.source === "vault" && typeof openVaultQuickViewer === "function") {
            cbtSetNavActiveTab("stats");
            if (typeof ensureStatsDataLoaded === "function") {
              await ensureStatsDataLoaded(forceFresh && !cbtEntering, false);
              if(!active())return;
            } else if (typeof renderStatsTab === "function") {
              await renderStatsTab(forceFresh);
              if(!active())return;
            }
            if (route.vaultSourceFilter) vaultSourceFilter = route.vaultSourceFilter;
            if (route.vaultCategoryFilter) vaultCategoryFilter = route.vaultCategoryFilter;
            if (route.vaultFilter) vaultFilter = route.vaultFilter;
            if (route.vaultSubjectFilter) vaultSubjectFilter = route.vaultSubjectFilter;
            window.__cbtUvFromRefresh = true;
            try {
              if(active())await openVaultQuickViewer(restoreMode,route);
            } finally { window.__cbtUvFromRefresh = false; }
            applyUvStateAfterOpen();
          } else throw Error("Viewer unavailable");
        })();
        break;
      }

      case "builder": {
        cbtSetNavActiveTab("create");
        asyncPromise = (async () => {
          if (!db.subjects.some((s) => s.id === route.subId)) {
            await loadCoreData();
            if(!active())return;
          }
          const sub = db.subjects.find((s) => s.id === route.subId && s.status === "draft" && !s.archived);
          if(!sub || (isSingleTest(sub)&&currentUser.role!=="admin"))throw Error("Draft unavailable");
          await fetchMySet(route.subId);
          if(!active())return;
          builderSubjectId=route.subId;
          editingQuestionId=route.draft?.edit||null;
          const set=getSet(route.subId,currentUser.id);
          if(editingQuestionId && (!route.draft.original || JSON.stringify(set.questions.find(q=>q.id===editingQuestionId))!==JSON.stringify(route.draft.original)))
            throw Error("Draft changed");
          renderBuilderView();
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
          if (!db.subjects.some((s) => s.id === route.subId)) {
            await loadCoreData();
            if(!active())return;
          }
          const sub = db.subjects.find((s) => s.id === route.subId);
          if(!sub)throw Error("Subject unavailable");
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
            if(!active())return;
            renderHistoryLeaderboard(unlocked);
          }
        })();
        break;
      }

      case "historyReview": {
        cbtSetNavActiveTab("history");
        asyncPromise = (async () => {
          if (!db.subjects.some((s) => s.id === route.subId)) {
            await loadCoreData();
            if(!active())return;
          }
          const sub = db.subjects.find((s) => s.id === route.subId);
          if(!sub)throw Error("Subject unavailable");
          historyFolder = getTestFolderKey(sub);
          historySubjectId = route.subId;
          historyInspectUserId = route.userId;
          if (route.authorFilter) historyAuthorFilter = route.authorFilter;
          if (route.statusFilter) historyStatusFilter = route.statusFilter;
          if (!forceFresh && getAttempt(route.subId, route.userId)) {
            renderHistoryReview();
          } else {
            const [unlocked] = await Promise.all([fetchHistorySubjectData(route.subId),opts.study]);
            if(!active())return;
            if (unlocked && getAttempt(route.subId, route.userId)) {
              renderHistoryReview();
            } else {
              throw Error("Review unavailable");
            }
          }
        })();
        break;
      }

      case "personalHistory": {
        cbtSetNavActiveTab("history");
        if (route.catFilter && typeof pqHistCatFilter !== "undefined") pqHistCatFilter = route.catFilter;
        asyncPromise=loadPersonalQuizzes(forceFresh,true).then(()=>{if(active())renderPersonalHistoryList();});
        break;
      }
      case "personalReview": {
        cbtSetNavActiveTab("history");
        asyncPromise = (async () => {
          let found = typeof pqCache !== "undefined" && pqCache.uid === currentUser.id && pqCache.list.some((x) => x.id === route.quizId);
          if (forceFresh || !found) {
            if (typeof fetchSinglePersonalQuiz === "function") {
              const [singleQ] = await Promise.all([fetchSinglePersonalQuiz(route.quizId),opts.study]);
              if(!active())return;
              found = Boolean(singleQ);
            } else if (typeof loadPersonalQuizzes === "function") {
              await loadPersonalQuizzes(forceFresh);
              if(!active())return;
              found = typeof pqCache !== "undefined" && pqCache.list.some((x) => x.id === route.quizId);
            }
          }
          if (found && typeof renderPersonalQuizReview === "function") {
            pqReviewQuizId=route.quizId;
            pqReviewStatusFilter=route.statusFilter||"all";
            renderPersonalQuizReview();
          }else throw Error("Quiz unavailable");
        })();
        break;
      }
      case "pyqFull":
      case "pyqSubject":
      case "pyqReview":
      case "pyqRead": {
        cbtSetNavActiveTab("history");
        asyncPromise=(async()=>{
          const id=route.pyqId;
          const bank=route.type==="pyqReview"||route.type==="pyqRead";
          const [,questions]=await Promise.all([
            loadPyqIndex(forceFresh||!!pyqIndexCache.attempts?.[id]?._slim,true),
            bank?fetchPyqQuestions(id,forceFresh):null,
            route.type==="pyqReview"?opts.study:null
          ]);
          if(!active())return;
          const meta=pyqIndexCache.metas.find(m=>m.id===id);
          if(bank&&(!meta||!questions?.length))throw Error("Chapter unavailable");
          pyqViewActive=true;
          if(route.type==="pyqFull"){
            pyqCurrentSubject=null;
            pyqCurrentFullFilter=route.examFilter||"all";
            renderPyqFullMocksList();
          }else if(route.type==="pyqSubject"){
            pyqCurrentSubject=route.subject;
            pyqChapterExamTagFilter=route.examTagFilter||"all";
            renderPyqSubjectChapterList();
          }else if(route.type==="pyqRead"){
            pyqReadState={meta,questions,showAnswers:route.showAnswers!==false,secFilter:route.secFilter||"all"};
            renderPyqReadMode();
          }else{
            pyqReviewId=id;
            pyqReviewSectionFilter=route.sectionFilter||"all";
            pyqReviewStatusFilter=route.statusFilter||"all";
            renderPyqReviewScreen();
          }
        })();
        break;
      }
      case "pyqStudio": {
        if (currentUser.role === "admin" && typeof openPyqUploadStudio === "function") {
          cbtSetNavActiveTab(route.originTab || (route.editId || route.presetSubject ? "history" : "create"));
          asyncPromise = openPyqUploadStudio(route.studioType || "chapter", route.editId || null, route.presetSubject || null);
        } else {
          throw Error("Unavailable route");
        }
        break;
      }

      case "pyqAudit": {
        if (currentUser.role === "admin" && typeof openPyqBulkAudit === "function") {
          asyncPromise = openPyqBulkAudit(route.scopeType || "chapter", route.scopeKey || "", forceFresh);
        } else {
          throw Error("Unavailable route");
        }
        break;
      }

      default: {
        throw Error("Unavailable route");
        break;
      }
    }

    if (asyncPromise && typeof asyncPromise.then === "function") {
      return asyncPromise
        .then(() => {
          if (!active()) return false;
          finish();
        })
        .catch(failed)
        .finally(() => {
          if (generation === cbtRestoreGeneration) cbtIsRestoring = false;
        });
    } else {
      finish();
      cbtIsRestoring = false;
      return Promise.resolve();
    }
  } catch (err) {
    cbtIsRestoring = false;
    return Promise.resolve(failed());
  }
}

// One owner for browser Back, gesture Back and the explicit Exit buttons.
// The confirmation uses the existing focus-trapped dialog, never a second history entry.
let cbtExitPrompt=null;
function cbtGuardMode(){
  if(!cbtValid(cbtSession()))return null;
  if(cbtUvActive&&cbtUvState && !cbtUvState.finished)
    return {kind:"viewer",run:cbtUvState,label:cbtUvState.mode==="solution"?"Review":"Practice"};
  if(cbtBlitzActive&&cbtBlitzRun&&!cbtBlitzRun.finished)
    return {kind:"blitz",run:cbtBlitzRun,label:"Blitz"};
  if(revQuizActive&&!revQuizFinished)
    return {kind:"revQuiz",run:revQuizItems,label:revFlashMode?"Flashcards":"Revision"};
  if(pyqActiveMeta&&pyqRun)return {kind:"pyqExam",run:pyqRun,label:pyqRun.isWrongRetry?"Retry":pyqActiveMeta.type==="full"?"Mock":"Test"};
  if(pqActiveQuiz&&pqRun)return {kind:"pqExam",run:pqRun,label:"Quiz"};
  if(examSubjectId){
    const run=getAttempt(examSubjectId,currentUser.id);
    if(run&&!run.submittedAt)return {kind:"exam",run,label:"Test"};
  }
  return null;
}
function cbtGuardExpired(mode){
  if(mode.run._submitting)return true;
  if(mode.kind==="blitz"){
    if(cbtNowMs()-mode.run.startedAt>=mode.run.durationSec*1000){
      cbtFinishDailyBlitz(true);return true;
    }
    return false;
  }
  if(mode.kind==="exam"||mode.kind==="pyqExam"||mode.kind==="pqExam"){
    cbtEnforceActiveExamTimeoutsNow();
    return !!mode.run._submitting||cbtGuardMode()?.run!==mode.run;
  }
  return false;
}
// V21 had three different exit dialogs. Share only the safe actions and focus trap.
function cbtExitPresentation(mode){
  let title="Exam in Progress", action="Exam", text;
  switch(mode.kind){
    case "exam":
      text="Exit the exam screen? (The timer will keep running on the server, and you can return anytime.)";
      break;
    case "pqExam":
      text="Exit exam without submitting? Your quiz will stay saved in <b>All Test → My Self Quiz</b>.";
      break;
    case "pyqExam":
      text="Exit this PYQ exam without submitting?";
      break;
    case "revQuiz": {
      const solved=Object.keys(revQuizAnswers||{}).length;
      const label=revFlashMode?"Flashcards":"Revision Practice";
      text=solved
        ? `Exit ${label}? Your <b>${solved} solved</b> questions & daily streak will be saved.`
        : `Exit ${label} and return to My Stats?`;
      break;
    }
    case "blitz":
      title="⚡ Daily Blitz in Progress";
      action="Blitz";
      text="Exit Daily 10-Q Blitz without finishing?";
      break;
    case "viewer": {
      const name=esc(mode.run.title||mode.label);
      if(mode.run.mode==="solution"){
        title="Review in Progress";
        action="Review";
        text=`Exit <b>${name}</b> and return to your previous screen?`;
      }else{
        title="🎯 Practice in Progress";
        action="Practice";
        const solved=Object.keys(mode.run.localPicks||{}).length;
        text=solved
          ? `Exit <b>${name}</b>? Your <b>${solved} solved</b> ${solved===1?"question":"questions"} will be saved.`
          : `Exit <b>${name}</b> Practice Mode?`;
      }
      break;
    }
  }
  return [title,`<p class="muted" style="margin-bottom:14px;">${text}</p>
    <div class="btn-row exam-exit-actions">
      <button autofocus type="button" class="btn btn-primary" style="flex:1;" onclick="cbtResumeExamFromBackConfirm()">Continue ${action}</button>
      <button type="button" class="btn btn-danger-outline" onclick="cbtConfirmExitExamFromBack()">Exit ${action}</button>
    </div>`];
}

// The V21 palette buttons used native confirm. Recheck the absolute clock and
// session on both sides of the blocking browser dialog, even on Cancel.
function cbtPaletteExit(kind){
  const mode=cbtGuardMode();
  if(mode?.kind!==kind||cbtExitPrompt||cbtGuardExpired(mode))return;
  if(typeof window.confirm!=="function")return cbtRequestExit();
  const token=cbtViewToken(),meta=pyqActiveMeta;
  if(!document.getElementById("palette-overlay").classList.contains("hidden"))closePaletteDrawer();
  const accepted=window.confirm(kind==="pqExam"
    ?"Exit exam without submitting? Your quiz stays saved in All Test → My Self Quiz."
    :"Exit exam without submitting?");
  if(!cbtViewValid(token)||cbtGuardMode()?.run!==mode.run||cbtGuardExpired(mode)||!accepted)return;
  const target=kind==="pqExam"?{type:"personalHistory"}:
    meta?.type==="full"?{type:"pyqFull",examFilter:meta.examType||"all"}:
    meta?.subject?{type:"pyqSubject",subject:meta.subject}:{type:"tab",tab:"history"};
  cbtLeaveMode(mode,target);
}
function cbtRequestExit(){
  const mode=cbtGuardMode();
  if(!mode||cbtExitPrompt||cbtGuardExpired(mode))return;
  if(typeof cbtFinishPendingSwipeNow==="function")cbtFinishPendingSwipeNow();
  if(!document.getElementById("palette-overlay").classList.contains("hidden"))closePaletteDrawer();
  if(!document.getElementById("modal-overlay").classList.contains("hidden"))return;
  cbtExitPrompt={...mode,token:cbtViewToken(),y:cbtGetScrollY()};
  cbtExamBackConfirmOpen=true;
  cbtSkipNextModalNavRecord=true;
  try { openModal(...cbtExitPresentation(mode)); }
  finally { cbtSkipNextModalNavRecord=false; }
}
function cbtDismissExit(closed=false){
  const p=cbtExitPrompt;
  if(!p)return null;
  cbtExitPrompt=null;
  cbtExamBackConfirmOpen=false;
  if(!closed)(cbtOrigCloseModal||closeModal)();
  cbtSyncBodyModalLock();
  return p;
}
function cbtResumeExamFromBackConfirm(closed=false){
  const p=cbtDismissExit(closed);
  if(!p||!cbtViewValid(p.token)||cbtGuardMode()?.run!==p.run||cbtGuardExpired(p))return;
  if(cbtGetScrollY()!==p.y)cbtRestoreScroll(p.y);
  if(cbtIsAnyExamRunning())cbtSaveExamShieldNow(false);
  cbtPersistSessionRoute({...cbtGetCurrentRenderedRoute(),scrollY:p.y});
}
function cbtGuardPop(st){
  const mode=cbtGuardMode();
  if(!mode)return false;
  if(!cbtExitPrompt && cbtDialogs.length)return false;
  const viewer=mode.kind==="viewer";
  if(cbtPendingOverlayPop){
    clearTimeout(cbtPendingOverlayTimer);
    cbtPendingOverlayPop=false;
    if(cbtNavStack[cbtNavIdx]?.type==="overlay"&&cbtNavIdx>0){
      cbtNavIdx--;
      cbtNavStack.length=cbtNavIdx+1;
      if(cbtExitPrompt)cbtResumeExamFromBackConfirm();
      return true;
    }
  }
  // Refill only the entry just consumed. Never push on Continue or on normal navigation.
  if(viewer? !st?.cbtUvDirect : (!st?.cbtNav || st.idx<cbtNavIdx)){
    const r=cbtGetActiveExamRoute();
    const state=viewer?{cbtUvDirect:true,src:mode.run.source}:{cbtNav:true,idx:cbtNavIdx,route:r};
    try{history.pushState(state,"",viewer?"#uv":"#s"+cbtNavIdx);}catch(_){}
  }
  if(cbtExitPrompt)cbtResumeExamFromBackConfirm();
  else if(!cbtReturnToRunner(mode))cbtRequestExit();
  return true;
}
function cbtReturnToRunner(mode){
  if(!["exam","pyqExam","pqExam"].includes(mode.kind))return false;
  const screen=mode.kind==="exam"?examScreenMode:mode.run.screenMode;
  if(!screen || screen==="runner")return false;
  if(cbtGuardExpired(mode))return true;
  if(mode.kind==="exam"){examScreenMode="runner";renderExamScreen();}
  else {
    mode.run.screenMode="runner";
    if(mode.kind==="pqExam")renderPersonalExamScreen();else renderPyqExamScreen();
  }
  cbtScrollTopInstant();
  cbtSaveExamShieldNow(false);
  return true;
}
function cbtConfirmExitExamFromBack(){
  const p=cbtDismissExit();
  if(!p||!cbtViewValid(p.token)||cbtGuardMode()?.run!==p.run||cbtGuardExpired(p))return;
  cbtLeaveMode(p);
}
function cbtLeaveMode(p,destination=null){
  if(p.kind==="viewer"){
    const y=p.run.originY;
    cbtCloseUniversalViewer(false);
    if(Number.isFinite(y))cbtRestoreScroll(y);
    return;
  }
  const active=cbtGetActiveExamRoute();
  if(p.kind==="exam")cbtSaveExamShieldNow(true);
  // The palette may have scheduled its own pop this turn. Consume both
  // entries together instead of leaving a dead exam in browser history.
  if(cbtPendingOverlayPop && cbtNavStack[cbtNavIdx]?.type==="overlay" && cbtNavIdx>0){
    clearTimeout(cbtPendingOverlayTimer);
    cbtPendingOverlayPop=false;
    cbtNavIdx--;
    cbtNavStack.length=cbtNavIdx+1;
  }
  if(cbtNavStack[cbtNavIdx]?.type===p.kind&&cbtNavIdx>0){
    cbtNavIdx--;
    cbtNavStack.length=cbtNavIdx+1;
    if(history.state?.cbtNav&&history.state.idx>cbtNavIdx){
      cbtIgnoreNextPop++;
      const distance=history.state.idx-cbtNavIdx;
      try{
        if(distance>1&&history.go)history.go(-distance);
        else history.back();
      }catch(_){cbtIgnoreNextPop--;}
    }
  }
  if(p.kind==="blitz"){cbtExitDailyBlitz(true);return;}
  // P1-4 Fix: Credit solved Leitner Revision / Flashcard streak & flush cloud sync on early Back exit!
  if (typeof revQuizActive !== "undefined" && revQuizActive) {
    const isHistPrac = Boolean(typeof revQuizMeta !== "undefined" && revQuizMeta && revQuizMeta.backToSubId);
    if (!isHistPrac && typeof revQuizStreakCredited !== "undefined" && !revQuizStreakCredited && typeof revQuizAnswers !== "undefined") {
      const solved = Object.keys(revQuizAnswers || {}).length;
      if (solved > 0 && typeof recordDailyPracticeProgress === "function") {
        recordDailyPracticeProgress(solved,gsCredits57(revQuizItems,revQuizAnswers));
        revQuizStreakCredited = true;
      }
    }
    try { sessionStorage.removeItem("cbt_rev_reload_v1"); } catch (_) {}
    if (typeof cbtCloudSyncFlushNow === "function") cbtCloudSyncFlushNow();
  }
  if(destination && (destination.type==="pyqFull" || cbtRouteKey(cbtNavStack[cbtNavIdx])!==cbtRouteKey(destination))){
    cbtNavStack[cbtNavIdx]=destination;
  }
  const targetRoute = cbtNavStack[cbtNavIdx]?.type===p.kind ? cbtGetDefaultParentRoute(active) : (cbtNavStack[cbtNavIdx] || cbtGetDefaultParentRoute(active));
  cbtPersistSessionRoute(targetRoute);
  cbtPersistNavStack();
  cbtRestoreRouteFast(targetRoute);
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
    const entry=cbtViewToken(),touch=cbtInteraction;
    const res = orig.apply(this, args);
    if (!cbtIsRestoring && navInfo.action !== "same") {
      if (res && typeof res.then === "function") {
        res.then(() => {if(cbtViewValid(entry)&&touch===cbtInteraction)cbtScrollTopInstant();}).catch(() => {});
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
        // Closing the recovery dialog is not an explicit discard.
        cbtShieldActiveModalSnap = null;
      }
      if (cbtExamBackConfirmOpen) {
        cbtResumeExamFromBackConfirm(true);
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
      const token=cbtViewToken(),touch=cbtInteraction;
      const done=()=>{if(cbtViewValid(token)&&touch===cbtInteraction)cbtRestoreScroll(restoreY);};
      // The cached tab is drawn synchronously, before the network promise
      // settles. Restore its position in the same frame as the Back tap.
      if (restoreY > 0 && !cbtDeferredCore && activeTab === tab) {
        done();
        if (Math.abs(cbtGetScrollY() - restoreY) < 1) return res;
      }
      if(res?.then)res.then(done,()=>{});else done();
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
      const v2Route = cbtEntering && args.length ? args[0] : cbtGetPersistedSessionRoute();
      // Restore ANY page on Refresh while keeping browser's user-activated Back stack 100% intact!
      if (v2Route && v2Route.type && v2Route.type !== "overlay") {
        cbtCheckpointWork(v2Route,true);
        const isDirectOverlay = v2Route.type === "uvViewer";
        if (cbtEntering && args[2]===true) {
          cbtResetNavRoot(v2Route);
          cbtPersistSessionRoute(v2Route);
        } else if (isDirectOverlay) {
          cbtRestoreParentStackForDirectOverlay(cbtGetDefaultParentRoute(v2Route));
        } else {
          cbtSyncNavStackOnRefresh(cbtGetDefaultParentRoute(v2Route), v2Route);
        }
        await cbtRestoreRouteFast(v2Route, { forceFresh: true, study:cbtEntering?args[1]:null });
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

  let lastFlush=0, checkpointTimer;
  const saveBeforeRefresh = (event,scrollOnly=false) => {
    if(cbtEntering||cbtBootBlocked)return;
    const flush=!!event && Date.now()-lastFlush>300;
    if(flush)lastFlush=Date.now();
    if (!currentUser || cbtIsRestoring || cbtBlockedRoute || !cbtValid(cbtSession())) return;
    if (typeof cbtSaveExamShieldNow === "function" && cbtIsAnyExamRunning()) {
      cbtSaveExamShieldNow(flush);
    }
    if(!scrollOnly&&cbtBlitzActive)cbtSaveBlitzReloadSnap();
    if (flush && typeof cbtSavePyqIndexSessionCache === "function") cbtSavePyqIndexSessionCache();
    if (!scrollOnly&&pyqAuditState) cbtSavePyqAuditSessionSnap();
    if(!scrollOnly&&revQuizActive)cbtSaveRevQuizReloadSnap();
    cbtSnapshotCurrentEntry();
    cbtPersistNavStack();
    const curR = cbtGetCurrentRenderedRoute();
    if (curR && curR.type !== "overlay") {
      const top = cbtNavStack && cbtNavStack[cbtNavIdx];
      const merged = top && cbtRouteKey(top) === cbtRouteKey(curR) ? { ...top, ...curR } : curR;
      merged.scrollY=cbtGetScrollY();
      if(!scrollOnly&&merged.type==="pyqStudio")savePyqStudioDraft(true);
      if(!scrollOnly)cbtCheckpointWork(merged);
      cbtPersistSessionRoute(merged,cbtCaptureFields(merged));
    }
  };
  let edited=false;
  const scheduleCheckpoint=(event)=>{
    if(!currentUser||cbtIsRestoring||cbtBlockedRoute||document.hidden)return;
    const t=cbtViewToken();
    if(event.type==="scroll"&&cbtIsAnyExamRunning())return;
    if(event.type!=="scroll")edited=true;
    clearTimeout(checkpointTimer);
    checkpointTimer=setTimeout(()=>{
      if(cbtViewValid(t)&&!document.hidden)saveBeforeRefresh(null,!edited);
      edited=false;
    },220);
  };
  for(const name of ["input","change","click","scroll"])window.addEventListener(name,scheduleCheckpoint,{passive:true,capture:true});
  window.addEventListener("pagehide", saveBeforeRefresh);
  window.addEventListener("beforeunload", saveBeforeRefresh);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) saveBeforeRefresh(true);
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
    if (cbtExamNeedsRearm && !cbtExamBackConfirmOpen) {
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
    if(cbtNet.preview||cbtNet.pending)return;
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

    const st = ev.state ? {...ev.state} : null;
    if(!cbtValid(cbtSession()) || st?.route?.uid && st.route.uid!==currentUser.id)return;
    if(!cbtGuardMode() && st?.cbtNav && st.idx>cbtNavIdx && cbtIsExamRoute(st.route)){
      // A browser Forward after explicit Exit cannot start a new attempt.
      const parent=cbtNavStack[cbtNavIdx];
      try{history.replaceState({cbtNav:true,idx:cbtNavIdx,route:parent},"",cbtBaseUrl());}catch(_){}
      return;
    }
    if(cbtGuardPop(st))return;
    if(cbtUvActive&&cbtUvState?.finished&&!cbtDialogs.length){cbtCloseUniversalViewer(true);return;}
    const saved=st?.cbtNav && cbtNavStack[st.idx];
    if(saved && st.route && cbtRouteKey(saved)===cbtRouteKey(st.route))st.route=saved;
    const prevTop = cbtNavStack[cbtNavIdx];

    if (st && st.cbtNav && typeof st.idx === "number") {
      cbtNavIdx = st.idx;
      cbtNavStack = cbtNavStack.slice(0, cbtNavIdx + 1);
      if (st.route) cbtNavStack[cbtNavIdx] = st.route;
    } else if (cbtNavIdx > 0) {
      cbtNavIdx--;
      cbtNavStack = cbtNavStack.slice(0, cbtNavIdx + 1);
    }

    const top=cbtDialogs.at(-1)?.node;
    if(top){
      if(top===document.getElementById("palette-overlay"))(cbtOrigClosePalette||closePaletteDrawer)();
      else {cbtShieldActiveModalSnap=null;(cbtOrigCloseModal||closeModal)();}
      cbtSyncBodyModalLock();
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
let cbtLivePyqReady = false;
let cbtCatalog=null;
function cbtObserveCatalog(query,next,fail,owner,bootstrap){
  if(!bootstrap)return query.onSnapshot({includeMetadataChanges:true},next,fail);
  const catalog=cbtCatalog={owner};
  catalog.ready=new Promise(resolve=>catalog.resolve=resolve);
  const timer=setTimeout(()=>catalog.resolve(null),6000);
  const off=query.onSnapshot({includeMetadataChanges:true},snap=>{
    if(!cbtValid(owner)||cbtCatalog!==catalog||snap.metadata?.fromCache)return;
    if(snap.metadata?.hasPendingWrites)return;
    if(catalog.current&&snap.docChanges&&!snap.docChanges().length&&cbtGetPyqMetasSig(snap.docs.map(d=>({...d.data(),id:d.id})))===cbtGetPyqMetasSig(catalog.current.docs.map(d=>({...d.data(),id:d.id}))))return;
    clearTimeout(timer);
    catalog.current=snap;
    catalog.resolve(snap);
    next(snap);
  },e=>{
    clearTimeout(timer);
    catalog.current=null;catalog.resolve(null);
    if(cbtCatalog===catalog)cbtCatalog=null;
    fail(e);
  });
  return ()=>{clearTimeout(timer);catalog.resolve(null);if(cbtCatalog===catalog)cbtCatalog=null;off();};
}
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
  const owner=cbtViewToken();
  cbtLiveLeaderboardBusy = true;
  fetchHistorySubjectData(subId)
    .then((unlocked) => {
      if (!cbtViewValid(owner) || historySubjectId !== subId || historyInspectUserId || cbtIsAnyModalOrActiveExamOpen()) return;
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

  if(activeTab==="stats"&&cbtStatsVisible()&&!statsRenderJob){
    cbtRealtimePendingCore=false;
    const y=cbtGetScrollY();
    renderStatsDashboard();
    if(y>0)cbtRestoreScroll(y);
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
  if(cbtEntering&&!cbtIsRestoring)return;
  if (cbtLiveRenderTimer) clearTimeout(cbtLiveRenderTimer);
  const token=cbtViewToken();
  cbtLiveRenderTimer = setTimeout(() => {
    cbtLiveRenderTimer = null;
    if(!cbtViewValid(token)||cbtBlockedRoute)return;
    if(document.hidden||cbtIsRestoring){cbtRealtimePendingCore=true;return;}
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

  if(activeTab==="stats"&&cbtStatsVisible()&&!statsRenderJob){
    const token=cbtViewToken();
    const y=cbtGetScrollY();
    gsShelf57().memo=null;
    renderStatsDashboard();
    if(y>0)cbtRestoreScroll(y);

    return;
  }
  // A. All Tests Hub (update ONLY PYQ Full Mocks + Subject Folders slots in-place!)
  if (activeTab === "history" && !historyFolder && !historySubjectId && !(typeof pyqViewActive !== "undefined" && pyqViewActive)) {
    gsPaintHub();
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
  const token=cbtViewToken();
  cbtLivePyqRenderTimer = setTimeout(() => {
    cbtLivePyqRenderTimer = null;
    if(!cbtViewValid(token)||cbtBlockedRoute)return;
    if(document.hidden||cbtIsRestoring){cbtRealtimePendingPyq=true;return;}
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

function startRealtimeCoreSync(bootstrap=false) {
  if (!fs || !currentUser) return;
  if (cbtLiveUid === currentUser.id && cbtLiveUnsubs.length) return;
  stopRealtimeCoreSync();
  const listenerOwner = cbtSession();
  cbtLiveUid = currentUser.id;

  // On verified cold entry, the first server snapshots replace four duplicate get() calls.
  // Cached membership never opens the app. Initial events do not repaint the restored page.
  const ready=[];
  function observe(query,apply,onError){
    if(!bootstrap)return query.onSnapshot(apply,onError);
    let resolve,reject,first=true;
    const gate=new Promise((ok,no)=>{resolve=ok;reject=no;});
    ready.push(gate);
    const timeout=setTimeout(()=>reject(Error("Initial snapshot unavailable")),15000);
    const off=query.onSnapshot({includeMetadataChanges:true},snap=>{
      if(!cbtValid(listenerOwner))return;
      if(snap.metadata?.fromCache && navigator.onLine!==false)return;
      if(!first && snap.docChanges && !snap.docChanges().length)return;
      try{
        apply(snap,first);
        if(first){first=false;clearTimeout(timeout);resolve();}
      }catch(e){if(first)reject(e);else console.warn("Snapshot refresh failed");}
    },err=>{clearTimeout(timeout);reject(err);onError(err);});
    return ()=>{clearTimeout(timeout);off();if(first)reject(Error("Closed session"));};
  }

  // 1. MEMBERS (Add / Rename / Remove friends auto-syncs on everyone's phone!)
  const unsubMem = observe(fs.collection("members").orderBy("createdAt", "asc"),
    (snap,initial=false) => {
      if (!cbtValid(listenerOwner)) return;
      if (!currentUser) return;
      if (snap.metadata?.fromCache) return;
      const prevSig = initial ? null : getCoreSig();
      db.users = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
      const freshMe = db.users.find((u) => u.id === currentUser.id);
      if (!freshMe) {
        if (!snap.metadata?.fromCache) cbtLogout();
        return;
      }
      currentUser = freshMe;
      const ub = document.getElementById("user-badge");
      if (ub) ub.textContent = `${currentUser.name} • ${currentUser.role === "admin" ? "Admin" : "Student"}`;
      const fm = document.getElementById("btn-manage-users");
      if (fm) fm.classList.toggle("hidden", currentUser.role !== "admin");
      if (!initial && getCoreSig() !== prevSig) {
        saveCoreCache();
        scheduleRealtimeViewRefresh();
      }
    },
    (err) => { if (cbtValid(listenerOwner) && err.code === "permission-denied") cbtLogout(); }
  );

  // 2. SUBJECTS (Group & Admin Direct Tests: Created / Live / Completed / Deleted / Answer Key Fixed)
  const setFeed57=gsSetFeed57(listenerOwner);
  let subjectsSeen57=false;
  const unsubSub = observe(fs.collection("subjects").orderBy("createdAt", "asc"),
    (snap,initial=false) => {
      if (!cbtValid(listenerOwner)) return;
      const prevSig = initial ? null : getCoreSig();
      if(snap.metadata?.fromCache && db.subjects.length)return;
      const prevMap = cbtLiveReady ? new Map(db.subjects.map((s) => [s.id, s])) : null;
      db.subjects = gsPublished57(snap.docs.map((d) => ({ ...d.data(), id: d.id })),snap,"group");
      subjectsSeen57=true;setFeed57.refresh();

      if (cbtLiveReady) {
        const newlyLive = db.subjects.find((s) => {
          const old = prevMap.get(s.id);
          return s.status === "live" && (!old || old.status !== "live");
        });
        if (newlyLive && activeTab !== "live" && !cbtGuardMode() && !cbtEntering) {
          haptic(18);
          showToast(`⚡ "${newlyLive.title}" is now Live!`, "success");
        }
        // Invalidate stale stats cache if Admin fixed an Answer Key (updatedAt bumped)
        const keyFixed = db.subjects.find((s) => {
          const old = prevMap.get(s.id);
          return old && (Number(s.updatedAt) || 0) > (Number(old.updatedAt) || 0);
        });
        if (keyFixed && typeof statsLoadedForUid !== "undefined") {
          statsLoadedForUid = null;
          for(const s of db.subjects){
            if(prevMap.get(s.id)?.updatedAt===s.updatedAt||s.id===examSubjectId)continue;
            const k=s.id+'_'+currentUser.id;
            if(db.attempts[k]?.submittedAt)delete db.attempts[k];
            for(const u of db.users)delete db.sets[s.id+'_'+u.id];
          }
        }
      }

      if (!initial && getCoreSig() !== prevSig) {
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
  const unsubSetSt = observe(setFeed57,
    (snap,initial=false) => {
      if (!cbtValid(listenerOwner)) return;
      const prevSig = initial ? null : getCoreSig();
      const nextMap = {};
      snap.forEach((d) => { nextMap[d.id] = d.data(); });
      db.setStatuses = nextMap;

      if (!initial && getCoreSig() !== prevSig) {
        saveCoreCache();
        scheduleRealtimeViewRefresh();
      }
    },
    (err) => console.warn("Live setStatus sync:", err)
  );

  // 4. ATTEMPT STATUS (Every Friend's Exam Submission -> Live Counts + Live Ranking!)
  if(subjectsSeen57)setFeed57.refresh();
  const unsubAttSt = observe(fs.collection("attemptStatus"),
    (snap,initial=false) => {
      if (!cbtValid(listenerOwner)) return;
      const prevSig = initial ? null : getCoreSig();
      const nextMap = {};
      snap.forEach((d) => { nextMap[d.id] = d.data(); });
      db.attemptStatuses = nextMap;
      if (!initial && getCoreSig() !== prevSig) {
        saveCoreCache();
        scheduleRealtimeViewRefresh();
      }
    },
    (err) => console.warn("Live attemptStatus sync:", err)
  );

  // 5. PYQ META (Admin Chapter PYQs & Full Mocks: Upload / Edit / AI Audit / Delete auto-syncs to all friends!)
  const unsubPyqMeta = cbtObserveCatalog(fs.collection("pyqMeta").orderBy("createdAt", "asc"),
    (snap) => {
      if (!cbtValid(listenerOwner)) return;
      if (!currentUser || typeof pyqIndexCache === "undefined") return;
      if(snap.metadata?.fromCache||snap.metadata?.hasPendingWrites)return;
      const nextMetas = gsPublished57(snap.docs.map((d) => ({ ...d.data(), id: d.id })),snap,"pyq");
      const prevMetas = Array.isArray(pyqIndexCache.metas) ? pyqIndexCache.metas : [];
      const prevSig = cbtGetPyqMetasSig(prevMetas);
      const nextSig = cbtGetPyqMetasSig(nextMetas);

      if (cbtLivePyqReady && prevSig !== nextSig) {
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

      }

      const wasPending=gsCatalogPending();
      gsRecordCatalog(nextMetas,snap);
      pyqIndexCache.metas = nextMetas;
      if (pyqIndexCache.uid === currentUser.id && typeof cbtSavePyqIndexSessionCache === "function") {
        cbtSavePyqIndexSessionCache();
      }
      if ((wasPending||prevSig !== nextSig) && !cbtEntering) {
        scheduleRealtimePyqRefresh();
      }
      cbtLivePyqReady = true;
    },
    (err) => console.warn("Live pyqMeta sync:", err),listenerOwner,bootstrap
  );

  cbtLiveUnsubs = [unsubMem, unsubSub, unsubSetSt, unsubAttSt, unsubPyqMeta];
  if(bootstrap)return Promise.all(ready).then(()=>{
    if(cbtValid(listenerOwner)){updateLiveNavDot();cbtPerf("core");}
  });
}

if (typeof window.enterAppScreen === "function" && !window.enterAppScreen.__cbtLiveWrapped) {
  const origEnter = window.enterAppScreen;
  const wrappedEnter = async function (...args) {
    const entryOwner = cbtSession();
    const res = await origEnter.apply(this, args);
    if (!cbtValid(entryOwner)||cbtBootBlocked) return;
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
      const token=cbtViewToken();
      setTimeout(()=>{if(cbtViewValid(token)&&!cbtBlockedRoute)cbtFlushDeferredRealtimeIfIdle();},60);
      return r;
    };
    wrapped.__cbtWrapped = origFn.__cbtWrapped;
    wrapped.__cbtBlitzWrapped = origFn.__cbtBlitzWrapped;
    wrapped.__cbtRtFlushWrapped = true;
    window[fnName] = wrapped;
  }
});

/* Logout cleanup handled by cbtAttachEngineAuthListeners() */

// Visibility, BFCache and focus can fire in the same turn. Always enforce expiry
// immediately. Only the first signal performs the additional network work.
let cbtResumeJob=null, cbtLastResume=null;
function cbtResumeNow() {
  if(document.hidden)return;
  if(cbtNet.pending||cbtNet.interrupted||cbtBootBlocked||navigator.onLine===false){
    if(!cbtNet.pending && currentUser)cbtEnforceActiveExamTimeoutsNow();
    if(navigator.onLine===false){cbtOnDisconnect();return;}
    if(cbtNet.onlineJob)return;
    return cbtReconnect();
  }
  if(!currentUser||cbtEntering||cbtBootBlocked)return;
  const t=cbtViewToken();
  if(!cbtViewValid(t))return;
  if(cbtBlitzActive&&cbtBlitzRun&&!cbtBlitzRun.finished&&cbtNowMs()-cbtBlitzRun.startedAt>=cbtBlitzRun.durationSec*1000)cbtFinishDailyBlitz(true);
  cbtEnforceActiveExamTimeoutsNow();
  const now=Date.now(), away=cbtHiddenAtMs?now-cbtHiddenAtMs:0;
  cbtHiddenAtMs=0;
  if(cbtResumeJob && cbtViewValid(cbtResumeJob.t))return cbtResumeJob.promise;
  if(!away && cbtLastResume && cbtViewValid(cbtLastResume.t) && now-cbtLastResume.at<1000)return;
  cbtLastResume={t,at:now};
  if(!cbtLiveUnsubs.length || cbtLiveUid!==t.uid)startRealtimeCoreSync();
  if(!cbtIsRestoring && !cbtBlockedRoute)cbtFlushDeferredRealtimeIfIdle();
  const job=cbtResumeJob={t};
  job.promise=(async()=>{
    const work=[cbtSyncServerTimeOffset(true).then(()=>{if(cbtViewValid(t))cbtEnforceActiveExamTimeoutsNow();})];
    // Revalidate the member without rebuilding the current screen or exam.
    if(away>=15000 || now-cbtLastFocusSyncMs>=180000){
      cbtLastFocusSyncMs=now;
      work.push(fs.collection("members").doc(t.uid).get({source:"server"}).then(s=>{
        if(cbtValid(t)&&!s.exists)cbtLogout();
      }).catch(e=>{if(cbtValid(t)&&e.code==="permission-denied")cbtLogout();}));
    }
    await Promise.allSettled(work);
  })().finally(()=>{if(cbtResumeJob===job)cbtResumeJob=null;});
  return job.promise;
}
document.addEventListener("visibilitychange",()=>{
  if(document.hidden)cbtHiddenAtMs=Date.now();
  else cbtResumeNow();
});
window.addEventListener("pageshow",e=>{if(e.persisted)cbtResumeNow();});
window.addEventListener("focus",cbtResumeNow);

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
let cbtShieldRestoring = false, cbtShieldSequence=0;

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
    const raw = cbtOwnerRead(localStorage, CBT_SHIELD_KEYS[kind]);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || obj.uid !== currentUser.id) return null;
    if (obj.savedAt && Date.now() - obj.savedAt > CBT_SHIELD_MAX_AGE_MS) {
      localStorage.removeItem(cbtOwnerKey(CBT_SHIELD_KEYS[kind]));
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
      localStorage.removeItem(cbtOwnerKey(CBT_SHIELD_KEYS[kind]));
    } else {
      Object.values(CBT_SHIELD_KEYS).forEach((k) => localStorage.removeItem(cbtOwnerKey(k)));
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
        cbtOwnerKey(CBT_SHIELD_KEYS.pyq),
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
          screenMode: pyqRun.screenMode,
          filteredMode: pyqRun.filteredMode || null,
          filteredId: pyqRun.filteredQueue?.[pyqRun.filteredIdx]?.q?.id || null,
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
        cbtOwnerKey(CBT_SHIELD_KEYS.pq),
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
          screenMode: pqRun.screenMode,
          filteredMode: pqRun.filteredMode || null,
          filteredId: pqRun.filteredQueue?.[pqRun.filteredIdx]?.q?.id || null,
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
          cbtOwnerKey(CBT_SHIELD_KEYS.live),
          JSON.stringify({
            kind: "live",
            uid: currentUser.id,
            savedAt: Date.now(),
            subId: sub.id,
            title: getTestDisplayTitle(sub),
            authorId: examAuthorId,
            qIndex: examQIndex || 0,
            authorIndices: { ...(examAuthorIndices || {}) },
            screenMode: examScreenMode,
            filteredMode,
            filteredId: filteredQueue?.[filteredIdx]?.q?.id || null,
            answers: att.answers || {},
            visited: att.visited || {},
            marked: att.marked || {},
            qTimes: att.qTimes || {},
            revision: att.revision || 0, editedAt: att.updatedAt || 0,
            startedAt: att.startedAt,
            maxElapsedSec,
            durationMin: sub.timeMin || 30,
            totalQ: c.total || 0,
            answeredCount: c.answered || Object.keys(att.answers || {}).length
          })
        );
        cbtSyncLiveActivePack(sub.id);
        if (flushCloud && !cbtOffline() && !cbtNet.pending && typeof fs !== "undefined" && fs) {
          const key = `${sub.id}_${currentUser.id}`;
          cbtWriteAttempt(key,att).catch(() => {
            if (db.attempts[key] === att) showToast("Backup retained. Attempt sync pending.", "warn");
          });
        }
      }
    }
  } catch (_) {}
}

// Rebuild from the current paper, keeping the active item by question ID.
function cbtRestoreExamList(run,snap,build){
  run.screenMode=snap.screenMode==="summary"?"summary":"runner";
  if(!["list","filtered"].includes(snap.screenMode)||!["marked","unattempted"].includes(snap.filteredMode))return;
  run.filteredMode=snap.filteredMode;
  run.filteredQueue=build(run.filteredMode);
  const i=run.filteredQueue.findIndex(x=>x.q.id===snap.filteredId);
  if(snap.screenMode==="list"||i<0)run.screenMode="list";
  else {run.filteredIdx=i;run.screenMode="filtered";}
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
  cbtRestoreExamList(pyqRun,snap,buildPyqFilteredQueue);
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
  cbtRestoreExamList(pqRun,snap,buildPqFilteredQueue);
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
      if(cbtDeferredCore)return; // An outstanding lookup is not evidence of deletion.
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
  const timeText = isExpired ? "Time Khatam" : `${formatClock(snap.leftSec)} Bache Hain`;

  cbtSkipNextModalNavRecord = true;
  openModal(
    isExpired ? "Exam Time Over" : "Exam Resume Alert",
    `<div class="cbt-shield-wrap">
       <div class="cbt-shield-hero">
         <div class="cbt-shield-icon ${isExpired ? "is-expired" : ""}">${isExpired ? "⏱" : "⚡"}</div>
         <div class="cbt-shield-safe-tag">🛡️ Data 100% Safe</div>
         <h4 class="cbt-shield-heading">${isExpired ? "Exam Time Khatam Ho Gaya" : "Adhura Exam Mila!"}</h4>
         <p class="cbt-shield-sub">
           ${
             isExpired
               ? "Tumhare tick kiye hue saare answers safe hain — 1 tap me result save kar lo."
               : "App switch hone par bhi koi answer delete nahi hua — wahin se continue karo ya discard kar do."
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
           ${isExpired ? "✅ Saved Answers Submit & Result Dekho" : "▶ Wahin Se Resume Karo"}
         </button>
         <button type="button" class="btn btn-outline btn-full cbt-shield-discard-btn" onclick="cbtDiscardShieldModal('${snap.kind}')">
           🗑️ Discard & Naya Shuru Karo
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
      if(!cbtCanStart())return;
      const clock=cbtSyncServerTimeOffset(false);
      const snap = !opts.forceFresh ? cbtReadExamShield("pyq") : null;
      const shouldRestore = Boolean(snap && snap.pyqId === pyqId);
      const nextOpts =
        shouldRestore && snap.isWrongRetry && Array.isArray(snap.wrongOnlyIds) && snap.wrongOnlyIds.length
          ? { ...opts, wrongOnlyIds: snap.wrongOnlyIds }
          : opts;

      let res;
      const shieldSeq=++cbtShieldSequence;
      cbtShieldRestoring = true;
      try {
        const opening=origStartPyq.call(this, pyqId, nextOpts, shouldRestore);
        const token=cbtViewToken();
        res=await opening;
        if(!cbtViewValid(token)||shieldSeq!==cbtShieldSequence)return;

        if (shouldRestore && cbtApplyPyqShieldToRun(snap)) {
          const leftSec = typeof getPyqRemainingSec === "function" ? getPyqRemainingSec() : cbtGetShieldRemainingSec(snap);
          if (leftSec <= 0 && typeof finalizePyqExam === "function") {
            if (typeof pyqStopTimer === "function") pyqStopTimer();
            cbtShieldRestoring = false;
            await finalizePyqExam(true);
            return res;
          }
          renderPyqExamScreen();
          startPyqExamTimer();
        }
        // A resolved clock promise can run before the await above. Only check
        // expiry after the original run and its high-water clock have been restored.
        const opened=pyqRun;
        clock.then(()=>{
          if(cbtViewValid(token) && opened && opened===pyqRun && !cbtShieldRestoring && shieldSeq===cbtShieldSequence)
            cbtEnforceActiveExamTimeoutsNow();
        }).catch(()=>{});
      } finally {
        if(shieldSeq===cbtShieldSequence)cbtShieldRestoring = false;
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
      if(!cbtCanStart())return;
      const clock=cbtSyncServerTimeOffset(false);
      const snap = cbtReadExamShield("pq");
      const shouldRestore = Boolean(snap && snap.quizId === quizId);
      let res;
      const shieldSeq=++cbtShieldSequence;
      cbtShieldRestoring = true;
      try {
        const opening=origStartPq.call(this, quizId, shouldRestore ? Boolean(snap.isReattempt) : isReattempt, shouldRestore);
        const token=cbtViewToken();
        res=await opening;
        if(!cbtViewValid(token)||shieldSeq!==cbtShieldSequence)return;

        if (typeof pqActiveQuiz !== "undefined" && pqActiveQuiz && typeof pqRun !== "undefined" && pqRun) {
          if (shouldRestore && cbtApplyPqShieldToRun(snap)) {
            const leftSec = typeof getPqRemainingSec === "function" ? getPqRemainingSec() : cbtGetShieldRemainingSec(snap);
            if (leftSec <= 0 && typeof finalizePersonalExam === "function") {
              if (typeof pqStopTimer === "function") pqStopTimer();
              cbtShieldRestoring = false;
              await finalizePersonalExam(true);
              return res;
            }
            renderPersonalExamScreen();
            startPersonalExamTimer();
          } else {
            pqRun.startedAt = cbtNowMs();
            cbtAnchorExamClock(`pq_${pqActiveQuiz.id}`, pqRun, 0);
          }
        }
        // A resolved clock promise can run before the await above. Only check
        // expiry after the original run and its high-water clock have been restored.
        const opened=pqRun;
        clock.then(()=>{
          if(cbtViewValid(token) && opened && opened===pqRun && !cbtShieldRestoring && shieldSeq===cbtShieldSequence)
            cbtEnforceActiveExamTimeoutsNow();
        }).catch(()=>{});
      } finally {
        if(shieldSeq===cbtShieldSequence)cbtShieldRestoring = false;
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
    const wrappedStartLive = async function (subId, restoreAuthorId = null, restoreQIndex = null) {
      if(!cbtCanStart())return;
      const snap = cbtReadExamShield("live");
      const matched = snap && snap.subId === subId ? snap : null;
      const aId = restoreAuthorId || (matched && matched.authorId) || null;
      const qIdx = restoreQIndex ?? matched?.qIndex ?? 0;

      // Agar local backup me zyada answers the aur exam already expired hai to merge karke auto-submit karo!
      if (matched) {
        const sub = db.subjects.find((s) => s.id === subId);
        if (sub && cbtGetShieldRemainingSec(matched) <= 0) {
          const expiryOwner=cbtViewToken();
          await fetchLiveExamData(subId);
          if(!cbtViewValid(expiryOwner))return;
          const att = getAttempt(subId, currentUser.id);
          if (att && !att.submittedAt && att.startedAt===matched.startedAt) {
            cbtApplyLiveBackup(att,matched);
            att.visited ||= {};
            Object.entries(matched.visited || {}).forEach(([k, v]) => { if (v) att.visited[k] = true; });
            if (!att.qTimes) att.qTimes = {};
            Object.entries(matched.qTimes || {}).forEach(([k, v]) => { if ((v || 0) > (att.qTimes[k] || 0)) att.qTimes[k] = v; });
            cbtAnchorExamClock(`live_${subId}`, att, matched.maxElapsedSec || 0);
            if(getRemainingSeconds(sub,att)<=0){
              await finalizeSubjectExam(subId, true);
              return;
            }
          }
        }
      }

      let res;
      const shieldSeq=++cbtShieldSequence;
      cbtShieldRestoring = true;
      try {
        const opening=origStartLive.call(this, subId, aId, qIdx, !!matched);
        const token=cbtViewToken();
        res=await opening;
        if(!cbtViewValid(token)||shieldSeq!==cbtShieldSequence)return;

        if (matched && examSubjectId === subId) {
          const att = getAttempt(subId, currentUser.id);
          if (att && !att.submittedAt && !att._submitting) {
            if(att.startedAt!==matched.startedAt){renderExamScreen();return res;}
            cbtAnchorExamClock(`live_${subId}`, att, matched.maxElapsedSec || 0);
            const mergedNew = cbtApplyLiveBackup(att,matched);
            att.visited ||= {};
            Object.entries(matched.visited || {}).forEach(([k, v]) => {
              if (v) att.visited[k] = true;
            });
            if (!att.qTimes) att.qTimes = {};
            Object.entries(matched.qTimes || {}).forEach(([k, v]) => {
              if ((v || 0) > (att.qTimes[k] || 0)) att.qTimes[k] = v;
            });
            if (matched.authorIndices && typeof matched.authorIndices === "object") {
              examAuthorIndices = { ...matched.authorIndices, ...examAuthorIndices };
            }
            const view={};
            if(matched.startedAt===att.startedAt)cbtRestoreExamList(view,matched,buildFilteredQueue);
            const changeMode=view.screenMode && view.screenMode!==examScreenMode;
            if(changeMode){
              examScreenMode=view.screenMode;
              filteredMode=view.filteredMode||null;
              filteredQueue=view.filteredQueue||[];
              filteredIdx=view.filteredIdx??0;
            }
            if(mergedNew)scheduleAttemptCloudSave(subId);
            // Paint only after the local backup and saved list/filter have been applied.
            renderExamScreen();
          }
        }
      } finally {
        if(shieldSeq===cbtShieldSequence)cbtShieldRestoring = false;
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
      const owner=cbtSession();
      const res = await origFinLive.call(this, subId, isAuto);
      if(!cbtValid(owner))return res;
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
      const entryOwner = cbtSession();
      const res = await origEnter.apply(this, args);
      if (!cbtValid(entryOwner)||cbtBootBlocked) return;
      cbtBindExamShieldWrappers();
      const nav=cbtViewToken();
      // Do not interrupt another exercise or discard live work while data is pending.
      const check=()=>{
        if(cbtViewValid(nav)&&!cbtBlockedRoute&&!cbtGuardMode()&&!cbtDialogs.length)
          cbtCheckPendingExamShield();
      };
      if(cbtDeferredCore)cbtDeferredCore.ready.then(ok=>{if(ok)check();});
      else check();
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

  // Click checkpoints share the route debounce. The periodic safety save remains.
  // Page lifecycle checkpoints are handled once by initRealBackHistoryRouter.
  window.addEventListener("blur",()=>{if(!document.hidden&&cbtIsAnyExamRunning())cbtSaveExamShieldNow(false);});

  setInterval(() => {
    if (cbtIsAnyExamRunning()) {
      if(cbtValid(cbtSession()))cbtSaveExamShieldNow(false);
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
    paidAiMode: false,
    personalAiKey: ""
  }
};

function cbtCloudSyncDefaultData() {
  return {
    leitner: {},
    stars: {},
    daily: {},
    blitz: { sessionNo: 0, history: {}, chapCounts: {} },
    theme: "light",
    paidAiMode: false,
    personalAiKey: ""
  };
}

function cbtCloudSyncGet() {
  if (!currentUser) return cbtCloudSyncDefaultData();
  if (cbtCloudSync.uid !== currentUser.id) {
    cbtCloudSyncReset();
    cbtCloudSync.uid = currentUser.id;
    try {
      const saved = JSON.parse(sessionStorage.getItem("cbt_pending_v16:" + currentUser.id) || "null");
      const patch = cbtSafePatch(saved?.patch);
      if (Object.keys(patch).length) {
        cbtCloudSync.pendingPatch = patch;
        cbtCloudSync.mergeMaps = !!saved.merge;
        cbtCloudSync.delta57=saved.delta57;
        Object.assign(cbtCloudSync.data, cbtSafePatch(patch));
        cbtCloudSync.dirty = true;
      }
    } catch (_) {}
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

  for(const [base,credits] of Object.entries(d.blitz.byTest57||{})){
    for(const day of Object.keys(credits))if(!Object.hasOwn(d.daily,day))delete credits[day];
    if(!Object.keys(credits).length)delete d.blitz.byTest57[base];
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
  d.paidAiMode = false;
  d.personalAiKey = typeof d.personalAiKey === "string" ? d.personalAiKey : "";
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

  try {
    if (localStorage.getItem("cbt_ai_paid_mode_v1") !== null) {
      legacyKeysToClean.push("cbt_ai_paid_mode_v1");
    }
  } catch (_) {}

  return { migrated, legacyKeysToClean };
}

function cbtCloudSyncApplyAfterLoad() {
  const d = cbtCloudSync.data;
  if (typeof cbtExApplyTheme === "function") {
    cbtExApplyTheme(d.theme || "light", false);
  }
  // Never flash Stats / Smart 10-Q Blitz behind the loader while restoring a fullscreen viewer or exam!
  if (cbtEntering || cbtIsRestoring) return;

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
      if(!statsRenderJob && document.getElementById("stats-vault-root")){
        cbtPatchStatsVault();
        renderPyqStatsWidget("pyq-stats-widget");
      }
    }
  }
}

// Only these study preferences can enter the outbox. Acknowledgements are
// serialized, with a distinct version for edits made during an outstanding set.
const cbtSyncFields = ["leitner", "stars", "daily", "blitz", "theme", "paidAiMode", "personalAiKey"];
function cbtSafePatch(p) {
  const out = {};
  for (const key of cbtSyncFields) {
    if (key!=="personalAiKey" && p?.[key] !== undefined) out[key] = JSON.parse(JSON.stringify(p[key]));
  }
  return out;
}
function cbtRememberPending(state) {
  try {
    const key = "cbt_pending_v16:" + state.uid;
    if (!state.dirty) sessionStorage.removeItem(key);
    else {
      const delta57={...state.delta57};
      if(state.loaded&&state.base57)for(const name of gsMapNames57){
        if(state.pendingPatch?.[name])delta57[name]=gsMapChanges57(state.base57[name],state.pendingPatch[name]);
      }
      sessionStorage.setItem(key, JSON.stringify({patch:state.pendingPatch,merge:state.mergeMaps,delta57}));
    }
  } catch (_) {
    showToast("Local backup unavailable. Keep this tab open until sync finishes.", "warn");
  }
}
function cbtSyncActive(state, owner) {
  return cbtCloudSync === state && cbtValid(owner) && state.uid === owner.uid;
}
async function cbtCloudSyncLoad(force = false) {
  if (!currentUser || !fs) return cbtCloudSyncDefaultData();
  cbtCloudSyncGet();
  const state = cbtCloudSync, owner = cbtSession();
  if (!cbtSyncActive(state, owner)) return cbtCloudSyncDefaultData();
  if (state.loadingPromise) return state.loadingPromise;
  if (state.loaded && (state.dirty || state.writing)) {
    await cbtCloudSyncFlushNow();
    return cbtSyncActive(state, owner) ? state.data : cbtCloudSyncDefaultData();
  }
  if (state.loaded && !force) return state.data;
  const job = (async () => {
    try {
      const syncRef = fs.collection("personal").doc(owner.uid).collection("sync").doc("state");
      const snap = navigator.onLine === false
        ? await syncRef.get()
        : await syncRef.get({ source: "server" }).catch(() => syncRef.get());
      if (!cbtSyncActive(state, owner)) return cbtCloudSyncDefaultData();
      const raw = snap.exists ? cbtSafePatch(snap.data()) : {};
      for(const name of gsMapNames57)raw[name]=await gsUnpackMap57(raw[name]);
      if(!cbtSyncActive(state,owner))return cbtCloudSyncDefaultData();
      state.base57=structuredClone({stars:raw.stars,leitner:raw.leitner});
      const base = Object.assign(cbtCloudSyncDefaultData(), raw);
      if(snap.exists&&typeof snap.data().personalAiKey==="string")base.personalAiKey=snap.data().personalAiKey;
      base._hasCloudTheme = !!raw.theme;
      const { migrated, legacyKeysToClean } = cbtCloudSyncMergeLegacyLocal(owner.uid, base);
      delete base._hasCloudTheme;
      const patch = state.pendingPatch || {};
      for (const k of Object.keys(patch)) {
        if(gsMapNames57.includes(k)&&state.delta57?.[k]){
          base[k]=gsApplyChanges57(base[k],state.delta57[k]);
          continue;
        }
        base[k] = state.mergeMaps && ["leitner","stars","daily"].includes(k)
          ? { ...base[k], ...patch[k] } : patch[k];
      }
      state.delta57=null;
      state.data = cbtCloudSyncTrimData(base);
      state.loaded = true;
      state.mergeMaps = false;
      if (migrated || state.dirty) {
        state.pendingPatch = cbtSafePatch(migrated ? state.data :
          Object.fromEntries(Object.keys(patch).map(k => [k,state.data[k]])));
        state.legacy = legacyKeysToClean;
        state.dirty = true;
        ++state.version;
        cbtRememberPending(state);
        await cbtCloudSyncFlushNow();
      }
      if (!cbtSyncActive(state, owner)) return cbtCloudSyncDefaultData();
      gsCleanProgress57();
      cbtCloudSyncApplyAfterLoad();
      return state.data;
    } catch (_) {
      if (!cbtSyncActive(state, owner)) return cbtCloudSyncDefaultData();
      showToast("Preferences unavailable. Pending edits retained.", "warn");
      return state.data;
    }
  })();
  state.loadingPromise = job;
  try { return await job; }
  finally {
    if (cbtSyncActive(state, owner) && state.loadingPromise === job) {
      state.loadingPromise = null;
      if (state.loaded && state.dirty && state.retryAfterLoad) cbtCloudSyncFlushNow();
      state.retryAfterLoad = false;
    }
  }
}
async function cbtCloudSyncFlushNow() {
  const state = cbtCloudSync, owner = cbtSession();
  if (!fs || !cbtSyncActive(state, owner)) return false;
  clearTimeout(state.saveTimer);
  state.saveTimer = null;
  if (!state.loaded) {
    await cbtCloudSyncLoad(false);
    return cbtSyncActive(state, owner) && !state.dirty;
  }
  if (state.writing) return state.writing;
  if (!state.dirty) return true;
  const job = (async () => {
    while (cbtSyncActive(state, owner) && state.dirty) {
      const version = state.version;
      const payload = { ...cbtSafePatch(state.pendingPatch), updatedAt: Date.now() };
      try {
        await gsWriteProgress57(state,owner,payload,version);
      } catch (_) {
        if (cbtSyncActive(state, owner)) showToast("Sync pending. Changes retained for retry.", "warn");
        return false;
      }
      if (!cbtSyncActive(state, owner)) return false;
      if (version !== state.version) continue;
      state.dirty = false;
      state.pendingPatch = null;
      cbtRememberPending(state);
      for (const k of state.legacy || []) { try { localStorage.removeItem(k); } catch (_) {} }
      state.legacy = [];
    }
    return cbtSyncActive(state, owner);
  })();
  state.writing = job;
  try { return await job; }
  finally { if (cbtSyncActive(state, owner) && state.writing === job) state.writing = null; }
}
function cbtCloudSyncSave(partial, immediate = false) {
  if (!cbtValid(cbtSession())) return false;
  const data = cbtCloudSyncGet(), state = cbtCloudSync;
  const patch = cbtSafePatch(partial);
  if (!Object.keys(patch).length) return false;
  state.data = cbtCloudSyncTrimData(Object.assign(data, patch));
  state.pendingPatch = { ...state.pendingPatch, ...cbtSafePatch(patch) };
  state.dirty = true;
  ++state.version;
  cbtRememberPending(state);
  if (!state.loaded) return cbtCloudSyncLoad();
  if (state.loadingPromise && !state.writing) {
    state.retryAfterLoad = true;
    return state.loadingPromise;
  }
  if (immediate) return cbtCloudSyncFlushNow();
  clearTimeout(state.saveTimer);
  const owner = cbtSession();
  state.saveTimer = setTimeout(() => {
    if (cbtSyncActive(state, owner)) cbtCloudSyncFlushNow();
  }, 1200);
}
function cbtCloudSyncReset() {
  clearTimeout(cbtCloudSync.saveTimer);
  cbtCloudSync = { uid: "", loaded: false, dirty: false, version: 0, mergeMaps: true,
    data: cbtCloudSyncDefaultData(), pendingPatch: null, loadingPromise: null, writing: null, saveTimer: null };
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
  if (cbtEngineAuthBound || !auth) return;
  cbtEngineAuthBound = true;
  auth.onAuthStateChanged(cbtAuthChanged);
}

// Offline -> Online Auto-Sync Recovery (zero UI clutter, zero data loss)
window.addEventListener("offline", cbtOnDisconnect);
window.addEventListener("online",()=>cbtReconnect());
window.addEventListener("pagehide",()=>{if(!cbtEntering&&!cbtOffline())cbtRememberOverview();});
/* Offline preview storage watcher removed — slim non-blocking banner used instead */

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    if (typeof bootApp === "function") bootApp();
  });
} else {
  if (typeof bootApp === "function") bootApp();
}
// V27: keep gestures separate from navigation and from the submission queue.
if(document.currentScript) window.addEventListener("DOMContentLoaded",()=>{
  const app=document.getElementById("app-screen");
  const badge=document.createElement("div");
  badge.id="pull-status";
  badge.setAttribute("role","status");
  badge.hidden=true;
  document.body.append(badge);
  let drag=null,busy=false,hideTimer,probeJob,watch,misses=0,epoch=0;
  function canPull(){
    return app.classList.contains("active") && !app.inert && cbtValid(cbtSession()) &&
      !cbtEntering && !cbtStartupActive && !cbtIsRestoring && !cbtBlockedRoute &&
      !cbtNet.preview && !cbtNet.pending && !cbtOffline() && !cbtGuardMode() &&
      cbtIsSafeToRefreshPyqViews() && !cbtDialogs.length &&
      ["create","live","history","stats"].includes(activeTab);
  }
  function display(label,loading=false){
    clearTimeout(hideTimer);
    badge.hidden=!label;
    badge.textContent=label;
    badge.classList.toggle("loading",loading);
  }
  function reset(){
    drag=null;
    if(!busy)display("");
  }
  function probe(){
    if(!probeJob){
      // HEAD bypasses the GET-only shell worker. Never query Firestore on a timer.
      probeJob=fetch("./manifest.json",{method:"HEAD",cache:"no-store",credentials:"omit",
        signal:AbortSignal.timeout(4800)}).then(r=>r.ok,()=>false).finally(()=>{probeJob=null});
    }
    return probeJob;
  }
  function schedule(ms){
    clearTimeout(watch);
    if(!document.hidden && navigator.onLine!==false)watch=setTimeout(check,ms);
  }
  async function check(){
    const generation=epoch;
    if(document.hidden||navigator.onLine===false)return;
    const reachable=await probe();
    if(generation!==epoch||document.hidden||navigator.onLine===false)return;
    if(reachable){
      misses=0;
      if(cbtNet.interrupted&&!cbtNet.onlineJob&&!cbtNet.fault)cbtReconnect();
    }else if(++misses>=2&&!cbtNet.interrupted){
      reset();
      cbtOnDisconnect();
    }
    schedule(misses||cbtNet.interrupted?5000:20000);
  }
  window.addEventListener("offline",()=>{epoch++;probeJob=null;clearTimeout(watch);reset();});
  window.addEventListener("online",()=>{epoch++;misses=0;schedule(1500);});
  document.addEventListener("visibilitychange",()=>{epoch++;reset();schedule(250);});
  schedule(12000);
  function same(d){
    return cbtViewValid(d.token)&&activeTab===d.tab&&cbtNavStack[cbtNavIdx]===d.route&&canPull();
  }
  async function refresh(d){
    busy=true;
    display("Refreshing…",true);
    try{
      if(!await probe()){
        misses=1;schedule(300);
        throw Error("Connection unavailable");
      }
      if(!same(d))return;
      const jobs=[];
      if(!pyqViewActive && (!cbtLiveReady||cbtLiveUid!==currentUser.id))jobs.push(loadCoreData());
      if(d.tab==="history"||pyqViewActive)jobs.push(loadPyqIndex(true,true));
      await cbtReadWithLimit(Promise.all(jobs),12000);
      if(!same(d))return;
      if(d.tab==="stats")await cbtReadWithLimit(renderStatsTab(true),15000);
      else if(pyqViewActive)cbtApplyRealtimePyqRefreshNow();
      else cbtApplyRealtimeCoreRefreshNow();
      display("");
    }catch(err){
      display(same(d)?"Couldn’t refresh. Try again.":"");
      hideTimer=setTimeout(()=>display(""),2300);
    }finally{
      busy=false;
      if(badge.classList.contains("loading"))display("");
    }
  }
  app.addEventListener("touchstart",e=>{
    if(busy)return;
    reset();
    if(e.touches.length!==1||scrollY>0||!canPull()||
       e.target.closest("input,textarea,select,[contenteditable=true],.bottom-nav"))return;
    for(let n=e.target;n&&n!==document.body;n=n.parentElement)if(n.scrollTop>0)return;
    const p=e.touches[0];
    drag={x:p.clientX,y:p.clientY,tab:activeTab,route:cbtNavStack[cbtNavIdx],token:cbtViewToken()};
  },{passive:true});
  app.addEventListener("touchmove",e=>{
    if(!drag)return;
    const p=e.touches[0],dy=p.clientY-drag.y;
    if(e.touches.length!==1||scrollY>0||dy<0||Math.abs(p.clientX-drag.x)>Math.max(8,dy)||!e.cancelable)return reset();
    e.preventDefault();
    drag.ready=dy>=82;
    display(drag.ready?"↑ Release to refresh":dy>8?"↓ Pull to refresh":"");
  },{passive:false});
  app.addEventListener("touchcancel",reset,{passive:true});
  app.addEventListener("touchend",()=>{
    const d=drag;
    reset();
    if(d?.ready&&!busy&&same(d))refresh(d);
  },{passive:true});
});


// Frozen paperAuthors already contains each locked author's exact question IDs.
// Only open and legacy papers need a live setStatus query.
function gsSetFeed57(owner){
 const col=fs.collection("setStatus");
 let refresh=()=>{};
 return {refresh:()=>refresh(),onSnapshot(...args){
   const [next,error]=typeof args[0]==="function"?args:args.slice(1);
   let active=true,stop=()=>{},key=null,locked=[],last=null,all=false;
   const alive=()=>active&&cbtValid(owner);
   function emit(){
     if(!alive()||!last)return;
     const docs=all?last.docs:[...last.docs,...locked];
     next({docs,metadata:last.metadata,forEach:cb=>docs.forEach(cb)});
   }
   function subscribe(q,wide,signature){
     stop();stop=()=>{};all=wide;last=null;key=signature;
     if(!q){last={docs:[],metadata:{fromCache:false,hasPendingWrites:false}};emit();return;}
     const off=q.onSnapshot({includeMetadataChanges:true},snap=>{
       if(!alive()||key!==signature||snap.metadata?.fromCache&&navigator.onLine!==false)return;
       last=snap;emit();
     },err=>{
       if(!alive()||key!==signature)return;
       if(!wide)subscribe(col,true,"all");
       else error(err);
     });
     if(key===signature)stop=off;else off();
   }
   refresh=()=>{
     if(!alive())return;
     locked=[];const ids=[];
     for(const s of db.subjects){
       if(s.status==="completed"&&Array.isArray(s.paperAuthors)&&s.paperAuthors.length&&
          s.paperAuthors.every(a=>a?.id&&Array.isArray(a.questions)&&a.questions.length)){
         for(const a of s.paperAuthors)locked.push({id:s.id+"_"+a.id,data:()=>({subjectId:s.id,authorId:a.id,status:"submitted",count:a.questions.length})});
       }else ids.push(s.id);
     }
     const wide=ids.length>10||typeof col.where!=="function";
     const signature=wide?"all":JSON.stringify(ids.sort());
     if(key===signature){emit();return;}
     subscribe(wide?col:ids.length?col.where("subjectId","in",ids):null,wide,signature);
   };
   return ()=>{active=false;stop();};
 }};
}



// Large private maps stay in the same owner-only document. Existing plain maps
// are valid. Incompatible/corrupt encodings must never turn into empty maps.
const gsMapNames57=["stars","leitner"];
async function gsPackMap57(map){
  const raw=new TextEncoder().encode(JSON.stringify(map));
  if(raw.length<256*1024 && Object.keys(map).length<4000)return map;
  if(typeof CompressionStream!=="function"||typeof DecompressionStream!=="function")throw Error("Sync requires a current browser");
  const bytes=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  let str="";
  for(let i=0;i<bytes.length;i+=8192)str+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return {gsPacked57:btoa(str),gsCount57:Object.keys(map).length};
}
async function gsUnpackMap57(value){
  if(value==null)return {};
  if(typeof value!=="object"||Array.isArray(value))throw Error("Unexpected progress format");
  if(!Object.hasOwn(value,"gsPacked57"))return value;
  const {gsPacked57,gsCount57,...edits}=value;
  const bytes=Uint8Array.from(atob(gsPacked57),ch=>ch.charCodeAt(0));
  const map=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
  if(!map||typeof map!=="object"||Array.isArray(map)||Object.keys(map).length!==gsCount57)throw Error("Invalid progress");
  return {...map,...edits};
}
function gsMapChanges57(before,after){
  const updates=[],removed=[];
  for(const k of Object.keys(before))if(!Object.hasOwn(after,k))removed.push(k);
  for(const [k,v] of Object.entries(after))if(JSON.stringify(before[k])!==JSON.stringify(v))updates.push([k,v]);
  return {updates,removed};
}
function gsApplyChanges57(remote,patch){
  const next={...remote,...Object.fromEntries(patch.updates)};
  for(const key of patch.removed)delete next[key];
  return next;
}
async function gsWriteProgress57(state,owner,payload,version){
  const ref=fs.collection("personal").doc(owner.uid).collection("sync").doc("state");
  const names=gsMapNames57.filter(k=>payload[k]!==undefined);
  const options={mergeFields:Object.keys(payload)};
  if(!names.length||typeof fs.runTransaction!=="function")return ref.set(payload,options);
  const changes=Object.fromEntries(names.map(k=>[k,gsMapChanges57(state.base57?.[k]||{},payload[k])]));
  const merged=await fs.runTransaction(async tx=>{
    const snap=await tx.get(ref),raw=snap.exists?snap.data():{};
    const patch={...payload},maps={};
    for(const name of names){
      const remote=await gsUnpackMap57(raw[name]);
      maps[name]=gsApplyChanges57(remote,changes[name]);
      patch[name]=await gsPackMap57(maps[name]);
    }
    if(!cbtSyncActive(state,owner))throw Error("Account changed");
    if(new TextEncoder().encode(JSON.stringify({...raw,...patch})).length>980000)throw Error("Progress too large");
    tx.set(ref,patch,options);
    return maps;
  });
  if(!cbtSyncActive(state,owner))return;
  state.base57??={};
  for(const k of names){
    // If there were more edits during a commit, rebase them on the confirmed state.
    const extra=gsMapChanges57(payload[k],state.pendingPatch?.[k]||payload[k]);
    state.base57[k]=structuredClone(merged[k]);
    state.data[k]=gsApplyChanges57(merged[k],extra);
    if(version!==state.version)state.pendingPatch[k]=structuredClone(state.data[k]);
  }
}

