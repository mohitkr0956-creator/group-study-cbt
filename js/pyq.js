/* =========================================================
   PYQ BANK & SECTIONAL FULL MOCKS ENGINE (100% PRIVATE)
   - Admin PYQ Upload Studio (JSON File + Bulk + AI Photo + Manual)
   - Subject-Wise Chapter PYQs (Exam Mode + Quick Read Mode)
   - Sectional Full Mocks (NTPC, Group D, SSC, GD, CPO, BPSC)
   - Private Unlimited Attempts, Growth Meter, Section Analysis,
     Time-Killer Alert, 1-Click Wrong Retry & Daily Streak
========================================================= */

const PYQ_EXAM_GROUPS = [
  { key: "NTPC", icon: "🚆", color: "#2563eb", bg: "#dbeafe", defaultSections: ["Maths", "Reasoning", "General Awareness"] },
  { key: "Group D", icon: "🛤️", color: "#ea580c", bg: "#ffedd5", defaultSections: ["Maths", "Science", "Reasoning", "General Knowledge"] },
  { key: "SSC CGL / CHSL", icon: "🏛️", color: "#4f46e5", bg: "#e0e7ff", defaultSections: ["Reasoning", "General Awareness", "Maths", "English"] },
  { key: "SSC GD", icon: "🛡️", color: "#059669", bg: "#d1fae5", defaultSections: ["Reasoning", "General Knowledge", "Maths", "Hindi / English"] },
  { key: "SSC CPO", icon: "⭐", color: "#7c3aed", bg: "#ede9fe", defaultSections: ["Reasoning", "General Knowledge", "Maths", "English"] },
  { key: "BPSC / State", icon: "📜", color: "#d97706", bg: "#fef3c7", defaultSections: ["History & Polity", "Geography & Eco", "Science", "Maths & Current"] },
  { key: "Other", icon: "🎯", color: "#475569", bg: "#f1f5f9", defaultSections: ["Section 1", "Section 2", "Section 3", "Section 4"] }
];

const PYQ_SUBJECT_LIST = [
  ...CORE_SUBJECTS,
  { key: "Maths", icon: "📐", color: "#2563eb", bg: "#dbeafe" },
  { key: "Reasoning", icon: "🧩", color: "#9333ea", bg: "#f3e8ff" },
  { key: "English", icon: "🔤", color: "#0891b2", bg: "#cffafe" },
  { key: "Current Affairs", icon: "📰", color: "#e11d48", bg: "#ffe4e6" },
  { key: "Computer", icon: "💻", color: "#475569", bg: "#f1f5f9" }
];

// Global PYQ State
let pyqViewActive = false;
let pyqIndexCache = { uid: "", metas: [], attempts: {} };
let pyqBankCache = {}; // pyqId -> questions[]
let pyqBankCacheMetaTs = {}; // pyqId -> meta.updatedAt timestamp

// Browser & Review State
let pyqCurrentFullFilter = "all";
let pyqCurrentSubject = null;
let pyqChapterExamTagFilter = "all";
let pyqReviewId = null;
let pyqReviewSectionFilter = "all";
let pyqReviewStatusFilter = "all";

// Active PYQ CBT Exam State
let pyqActiveMeta = null;
let pyqRun = null;
let pyqTimer = null;

// Quick Read Mode State
let pyqReadState = null;

// Admin Upload Studio State
let pyqStudio = null;
let pyqStudioFiles = [];
let pyqBulkQueue = [];
let pyqWrongRetryMap = {};
const CBT_PYQ_WRONG_RETRY_KEY = "cbt_pyq_wrong_retry_v1";
let pyqWrongRetryActiveSnap = null;

function cbtSavePyqWrongRetrySnap() {
  if (!currentUser || !pyqWrongRetryActiveSnap || !pyqWrongRetryActiveSnap.meta) {
    try { sessionStorage.removeItem(CBT_PYQ_WRONG_RETRY_KEY); } catch (_) {}
    return;
  }
  try {
    sessionStorage.setItem(
      CBT_PYQ_WRONG_RETRY_KEY,
      JSON.stringify({ uid: currentUser.id, savedAt: Date.now(), snap: pyqWrongRetryActiveSnap })
    );
  } catch (_) {}
}

function cbtClearPyqWrongRetrySnap() {
  pyqWrongRetryActiveSnap = null;
  try { sessionStorage.removeItem(CBT_PYQ_WRONG_RETRY_KEY); } catch (_) {}
}

function cbtRestorePyqWrongRetryFromReload() {
  if (!currentUser) return false;
  try {
    const raw = sessionStorage.getItem(CBT_PYQ_WRONG_RETRY_KEY);
    if (!raw) return false;
    const obj = JSON.parse(raw);
    if (!obj || obj.uid !== currentUser.id || !obj.snap || !obj.snap.meta) {
      sessionStorage.removeItem(CBT_PYQ_WRONG_RETRY_KEY);
      return false;
    }
    pyqViewActive = true;
    if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("history");
    renderPyqWrongRetrySummary(obj.snap);
    return true;
  } catch (_) {
    return false;
  }
}
let pyqStudioVisibleLimit = 25;
let pyqDraftSaveTimer = null;
let pyqAuditState = null;
const CBT_PYQ_STUDIO_DRAFT_KEY = "cbt_pyq_studio_draft_v1";

/* =========================================================
   HELPERS & DAILY STREAK
========================================================= */
// escJs() is defined globally in js/app.js (fallback kept safe)
if (typeof window.escJs !== "function") {
  window.escJs = function (str = "") {
    return String(str == null ? "" : str)
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\n/g, " ");
  };
}

function getExamGroupMeta(key) {
  const raw = String(key || "").trim();
  const low = raw.toLowerCase();
  const exact = PYQ_EXAM_GROUPS.find((x) => x.key.toLowerCase() === low);
  if (exact) return exact;
  if (low.includes("ntpc")) return { key: raw, icon: "🚆", color: "#2563eb", bg: "#dbeafe", defaultSections: ["Maths", "Reasoning", "General Awareness"] };
  if (low.includes("group d") || low.includes("rrc") || low.includes("alp") || low.includes("technician") || low.includes("railway") || low.includes("rrb")) {
    return { key: raw, icon: "🛤️", color: "#ea580c", bg: "#ffedd5", defaultSections: ["Maths", "Science", "Reasoning", "General Knowledge"] };
  }
  if (low.includes("gd")) return { key: raw, icon: "🛡️", color: "#059669", bg: "#d1fae5", defaultSections: ["Reasoning", "General Knowledge", "Maths", "Hindi / English"] };
  if (low.includes("cpo")) return { key: raw, icon: "⭐", color: "#7c3aed", bg: "#ede9fe", defaultSections: ["Reasoning", "General Knowledge", "Maths", "English"] };
  if (low.includes("ssc") || low.includes("cgl") || low.includes("chsl") || low.includes("mts")) {
    return { key: raw, icon: "🏛️", color: "#4f46e5", bg: "#e0e7ff", defaultSections: ["Reasoning", "General Awareness", "Maths", "English"] };
  }
  if (low.includes("bpsc") || low.includes("bihar") || low.includes("state") || low.includes("police") || low.includes("daroga")) {
    return { key: raw, icon: "📜", color: "#d97706", bg: "#fef3c7", defaultSections: ["History & Polity", "Geography & Eco", "Science", "Maths & Current"] };
  }
  return { key: raw || "Other", icon: "🎯", color: "#475569", bg: "#f1f5f9", defaultSections: ["Maths", "Science", "Reasoning", "General Knowledge"] };
}

function getDynamicPyqExamGroups(fullMocks) {
  const seen = new Set();
  const list = [];
  (fullMocks || []).forEach((m) => {
    const name = String(m.examType || "").trim();
    if (!name) return;
    const norm = name.toLowerCase();
    if (!seen.has(norm)) {
      seen.add(norm);
      list.push(getExamGroupMeta(name));
    }
  });
  return list;
}

function getOrderedPyqQuestions(meta, questions) {
  const list = Array.isArray(questions) ? questions : [];
  if (!meta || meta.type !== "full" || meta.isMixed) return list;
  const secMeta = Array.isArray(meta.sectionsMeta) ? meta.sectionsMeta : [];
  if (secMeta.length <= 1) return list;

  const secMap = new Map();
  secMeta.forEach((s) => secMap.set(s.name, []));
  list.forEach((q) => {
    const sName = (q.section || secMeta[0].name || "General").trim();
    if (!secMap.has(sName)) secMap.set(sName, []);
    secMap.get(sName).push(q);
  });

  const ordered = [];
  secMap.forEach((arr) => {
    if (arr.length) ordered.push(...arr);
  });
  return ordered.length ? ordered : list;
}

function getPyqSubjectMeta(key) {
  return PYQ_SUBJECT_LIST.find((x) => x.key === key) || getSubjectMeta(key);
}

function pyqStopTimer() {
  if (pyqTimer) {
    clearInterval(pyqTimer);
    pyqTimer = null;
  }
}

function stopPyqMode() {
  pyqStopTimer();
  if (pyqAuditState) {
    cbtSavePyqAuditSessionSnap();
    pyqAuditState.abortRequested = true;
    pyqAuditState = null;
  }
  pyqActiveMeta = null;
  pyqRun = null;
  pyqReadState = null;
  pyqStudio = null;
  pyqReviewId = null;
  pyqViewActive = false;
}

function resetPyqCache() {
  stopPyqMode();
  gsVerifiedCatalog=null;
  pyqIndexCache = { uid: "", metas: [], attempts: {} };
  try { sessionStorage.removeItem("cbt_pyq_idx_sess_v1"); } catch (_) {}
  pyqBankCache = {};
  pyqBankCacheMetaTs = {};
  pyqReviewId = null;
  pyqCurrentSubject = null;
}

function getTodayDateKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function recordDailyPracticeProgress(solvedCount,source=null) {
  if (!currentUser || !solvedCount || solvedCount <= 0) return;
  const syncData = typeof cbtCloudSyncGet === "function" ? cbtCloudSyncGet() : null;
  const data = syncData && syncData.daily && typeof syncData.daily === "object" ? { ...syncData.daily } : {};
  const today = getTodayDateKey();
  const changes={daily:data};
  if(source && syncData){
    const counts=typeof source==="string"?{[source]:solvedCount}:source;
    const blitz=changes.blitz=structuredClone(syncData.blitz||{});
    const byTest=blitz.byTest57??={};
    for(const [base,n] of Object.entries(counts)){
      if(!Number.isFinite(n)||n<=0||Object.hasOwn(Object.prototype,base))continue;
      if(gsRetired57().has(base)){solvedCount-=n;continue;}
      const rows=byTest[base]??={};rows[today]=(Number(rows[today])||0)+n;
    }
  }
  if(solvedCount<=0)return;
  data[today] = (Number(data[today]) || 0) + solvedCount;
  // Keep last 45 days only
  const keys = Object.keys(data).sort();
  if (keys.length > 45) {
    keys.slice(0, keys.length - 45).forEach((k) => delete data[k]);
  }
  if (typeof cbtCloudSyncSave === "function") {
    cbtCloudSyncSave(changes, true);
  }
}

function getDailyPracticeStats() {
  if (!currentUser) return { todaySolved: 0, streak: 0 };
  const syncData = typeof cbtCloudSyncGet === "function" ? cbtCloudSyncGet() : null;
  const data = syncData && syncData.daily && typeof syncData.daily === "object" ? syncData.daily : {};
  const todayKey = getTodayDateKey();
  const todaySolved = Number(data[todayKey]) || 0;

  let streak = 0;
  const d = new Date();
  if (!data[todayKey]) d.setDate(d.getDate() - 1);
  for (let i = 0; i < 60; i++) {
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (data[k] && data[k] > 0) {
      streak++;
      d.setDate(d.getDate() - 1);
    } else {
      break;
    }
  }
  return { todaySolved, streak };
}

/* =========================================================
   CLOUD FETCH & SAVE LAYER
========================================================= */
const CBT_PYQ_IDX_SESS_KEY = "cbt_pyq_idx_sess_v1";

function cbtSavePyqIndexSessionCache() {
  if (!currentUser || !pyqIndexCache || pyqIndexCache.uid !== currentUser.id) return;
  try {
    // P1-9b Fix: Keep full answers/qTimes ONLY for active/recent 3 chapters; slim all others so sessionStorage stays < 200 KB!
    const allAtts = pyqIndexCache.attempts || {};
    const keepFullIds = new Set();
    if (pyqReviewId) keepFullIds.add(pyqReviewId);
    if (pyqActiveMeta && pyqActiveMeta.id) keepFullIds.add(pyqActiveMeta.id);
    Object.values(allAtts)
      .filter((a) => a && a.pyqId && !a._slim)
      .sort((a, b) => (Number(b.lastSubmittedAt) || 0) - (Number(a.lastSubmittedAt) || 0))
      .slice(0, 3)
      .forEach((a) => keepFullIds.add(a.pyqId));

    const slimAttempts = {};
    let hasSlim = false;
    Object.entries(allAtts).forEach(([id, att]) => {
      if (!att || typeof att !== "object") return;
      if (keepFullIds.has(id) && !att._slim) {
        const copy = { ...att };
        delete copy.history;
        slimAttempts[id] = copy;
      } else {
        hasSlim = true;
        slimAttempts[id] = {
          pyqId: att.pyqId || id,
          type: att.type || "",
          subject: att.subject || "",
          examType: att.examType || "",
          title: att.title || "",
          attemptCount: att.attemptCount || 1,
          firstPercent: att.firstPercent,
          bestPercent: att.bestPercent,
          lastSubmittedAt: att.lastSubmittedAt || 0,
          lastAttempt: att.lastAttempt ? { submittedAt: att.lastAttempt.submittedAt || 0, result: att.lastAttempt.result || null } : null,
          _slim: true
        };
      }
    });

    sessionStorage.setItem(
      CBT_PYQ_IDX_SESS_KEY,
      JSON.stringify({ uid: currentUser.id, savedAt: Date.now(), metas: pyqIndexCache.metas, attempts: slimAttempts, hasSlim })
    );
  } catch (_) {}
}

function cbtHydratePyqIndexFromSession() {
  if (!currentUser) return false;
  if (pyqIndexCache && pyqIndexCache.uid === currentUser.id) return true;
  try {
    const raw = sessionStorage.getItem(CBT_PYQ_IDX_SESS_KEY);
    if (!raw) return false;
    const obj = JSON.parse(raw);
    if (!obj || obj.uid !== currentUser.id || !Array.isArray(obj.metas)) return false;
    pyqIndexCache = { uid: obj.uid, metas: gsVerifiedCatalog?.uid===obj.uid?gsVerifiedCatalog.metas:obj.metas, attempts: obj.attempts || {}, _hasSlimAttempts: Boolean(obj.hasSlim) };
    return true;
  } catch (_) {
    return false;
  }
}

let pyqIndexLoadPromise = null;
let pyqBankLoadPromises = {};

async function loadPyqIndex(force=false,strict=false) {
  try {return await cbtIndexRequest(force);}
  catch(e){if(strict)throw e;return pyqIndexCache;}
}
async function cbtCatalogRead(force){
  const source=cbtCatalog;
  if((!force||cbtEntering)&&source&&cbtValid(source.owner)){
    const snap=source.current||await source.ready;
    if(!cbtValid(source.owner))return {docs:[]};
    if(snap)return source.current||snap;
  }
  return fs.collection("pyqMeta").orderBy("createdAt","asc").get();
}
async function cbtIndexRequest(force) {
  const session = cbtSession();
  if (!currentUser) return pyqIndexCache;
  if (!force && !gsCatalogPending() && !pyqIndexCache._hasSlimAttempts) return pyqIndexCache;
  if (pyqIndexLoadPromise) return pyqIndexLoadPromise;

  const uidSnap = currentUser.id;
  const catalogAtStart=gsVerifiedCatalog;
  const req = (async () => {
    try {
      const [metaSnap, attSnap] = await Promise.all([
        cbtCatalogRead(force),
        fs.collection("personal").doc(uidSnap).collection("pyqAttempts").get()
      ]);

      if (!cbtValid(session)) return { uid: "", metas: [], attempts: {} };
      const latest=gsVerifiedCatalog!==catalogAtStart && gsVerifiedCatalog?.uid===uidSnap;
      const catalogSnap=(!force&&cbtCatalog?.current)||metaSnap;
      if(catalogSnap.metadata?.fromCache && gsVerifiedCatalog?.uid!==uidSnap)throw Error("Catalogue awaiting sync");
      const metas=latest||catalogSnap.metadata?.fromCache ? gsVerifiedCatalog.metas : gsPublished57(catalogSnap.docs.map(d=>({...d.data(),id:d.id})),catalogSnap,"pyq");
      if(!latest)gsRecordCatalog(metas,catalogSnap);
      if(attSnap.metadata?.fromCache && pyqIndexCache.uid===uidSnap)return pyqIndexCache;
      const attempts = {};
      attSnap.forEach(d=>{
        if(gsRetired57().has('pyq_'+d.id)){gsPurgeOwn57(d.id);return;}
        const row=d.data();
        attempts[d.id]={...row,pyqId:d.id,_idConflict:!!row.pyqId&&row.pyqId!==d.id};
      });

      if (currentUser && currentUser.id === uidSnap) {
        pyqIndexCache = { uid: uidSnap, metas, attempts, _hasSlimAttempts: false };
        cbtSavePyqIndexSessionCache();
      }
      return pyqIndexCache;
    } catch (err) {
      console.error("PYQ index load error:", err);
      throw err;
    } finally {
      if (pyqIndexLoadPromise === req) pyqIndexLoadPromise = null;
    }
  })();

  pyqIndexLoadPromise = req;
  return req;
}

const cbtBankRevisions = new Map();
const cbtBankEvidence=new WeakMap();
async function fetchPyqQuestions(pyqId, force = false, allow=()=>true) {
  const session = cbtSession();
  // P1-9a Fix: Invalidate RAM cache automatically whenever meta.updatedAt is newer!
  const metaObj = pyqIndexCache && Array.isArray(pyqIndexCache.metas)
    ? pyqIndexCache.metas.find((m) => m.id === pyqId)
    : null;
  const metaTs = (metaObj && Number(metaObj.updatedAt)) || 0;
  const cachedTs = Number(pyqBankCacheMetaTs[pyqId]) || 0;
  const isStale = metaTs>0&&(!cachedTs||metaTs>cachedTs)||!!(metaObj?.revision&&cbtBankRevisions.has(pyqId)&&cbtBankRevisions.get(pyqId)!==metaObj.revision);

  if (!force && !isStale && Object.prototype.hasOwnProperty.call(pyqBankCache, pyqId)) {gsTrim57(pyqId);return pyqBankCache[pyqId];}
  const existing=pyqBankLoadPromises[pyqId];
  if(existing && cbtValid(existing.owner) && existing.ts===metaTs) return existing.req;

  const entry={owner:session,ts:metaTs};
  pyqBankLoadPromises[pyqId]=entry;
  const req = entry.req = (async () => {
    try {
      const doc = await gsRead57(()=>fs.collection("pyqBank").doc(pyqId).get(),()=>cbtValid(session)&&allow());
      if(!doc)return [];
      if (!cbtValid(session) || pyqBankLoadPromises[pyqId]!==entry) return [];
      if(doc.metadata?.fromCache&&!doc.exists)throw Object.assign(Error("Not verified"),{code:"unavailable"});
      if (!doc.exists) {
        const rows=[];
        cbtBankEvidence.set(rows,"missing");
        delete pyqBankCache[pyqId];
        pyqBankCacheMetaTs[pyqId] = metaTs || 0;
        return rows;
      }
      const data = doc.data() || {};
      cbtBankRevisions.set(pyqId, data.revision ?? data.updatedAt ?? 0);
      const qs = Array.isArray(data.questions) ? data.questions : [];
      const reason=data.id && data.id!==pyqId?"identity":!Array.isArray(data.questions)?"malformed":!qs.length?"empty":null;
      if(metaObj?.totalQ && Number(metaObj.totalQ)!==qs.length || metaObj?.revision&&data.revision&&metaObj.revision!==data.revision){
        const invalid=[];cbtBankEvidence.set(invalid,"identity");return invalid;
      }
      if(reason)cbtBankEvidence.set(qs,reason);
      if(reason==="identity"){
        delete pyqBankCache[pyqId];
        const invalid=[];
        cbtBankEvidence.set(invalid,reason);
        return invalid;
      }
      if (qs.length){pyqBankCache[pyqId] = qs;gsTrim57(pyqId);}
      else delete pyqBankCache[pyqId];
      pyqBankCacheMetaTs[pyqId] = Math.max(metaTs, Number(data.updatedAt) || 0);
      return qs;
    } finally {
      if (pyqBankLoadPromises[pyqId]===entry) delete pyqBankLoadPromises[pyqId];
    }
  })();


  return req;
}

function sanitizePyqQuestionForSave(q) {
  const clean = {
    id: q.id || uid("pq"),
    text: String(q.text || "").trim(),
    options: {
      A: String((q.options && q.options.A) || "").trim(),
      B: String((q.options && q.options.B) || "").trim(),
      C: String((q.options && q.options.C) || "").trim(),
      D: String((q.options && q.options.D) || "").trim()
    },
    correct: String(q.correct || "A").trim().toUpperCase().slice(0, 1)
  };
  if (q.explanation && String(q.explanation).trim()) clean.explanation = String(q.explanation).trim();
  if (q.examTag && String(q.examTag).trim()) clean.examTag = String(q.examTag).trim();
  if (q.section && String(q.section).trim()) clean.section = String(q.section).trim();
  return clean;
}

async function savePyqToCloud(metaObj, questionsArr) {
  const cleanQuestions = (Array.isArray(questionsArr) ? questionsArr : []).map(sanitizePyqQuestionForSave);
  const batch = fs.batch();
  batch.set(fs.collection("pyqMeta").doc(metaObj.id), metaObj);
  batch.set(fs.collection("pyqBank").doc(metaObj.id), {
    id: metaObj.id,
    updatedAt: Date.now(),
    questions: cleanQuestions
  });
  await batch.commit();

  pyqBankCache[metaObj.id] = cleanQuestions;
  pyqBankCacheMetaTs[metaObj.id] = Number(metaObj.updatedAt) || Date.now();
  if (pyqIndexCache.uid === currentUser.id) {
    const idx = pyqIndexCache.metas.findIndex((m) => m.id === metaObj.id);
    if (idx !== -1) pyqIndexCache.metas[idx] = metaObj;
    else pyqIndexCache.metas.push(metaObj);
    cbtSavePyqIndexSessionCache();
  }
}

async function deletePyqFromCloud(pyqId) {
  return gsDeletePaper57(pyqId);
}

/* =========================================================
   1. CREATE TAB ADMIN LAUNCHER + ALL TESTS HUB SECTIONS
========================================================= */
function renderPyqAdminLauncherHtml() {
  if (!currentUser || currentUser.role !== "admin") return "";
  return `
    <div class="pyq-admin-card anim-in">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
        <div>
          <span class="cat-mini-pill" style="background:rgba(251,191,36,0.2);color:#fde68a;">👑 Admin PYQ Bank</span>
          <h3 style="color:#fff;font-size:16px;margin-top:6px;">PYQ Upload Studio</h3>
          <p style="color:#cbd5e1;font-size:12px;margin-top:3px;line-height:1.45;">
            Upload Chapter-wise PYQs and Sectional Full Mock Sets (NTPC, Group D, SSC) in 1 click via JSON File, Bulk Paste, or Photo → AI.
          </p>
        </div>
      </div>
      <div class="btn-row" style="margin-top:11px;">
        <button type="button" class="btn btn-warn btn-sm" style="flex:1;" onclick="openPyqUploadStudio('chapter')">
          📚 + Chapter PYQ
        </button>
        <button type="button" class="btn btn-primary btn-sm" style="flex:1;" onclick="openPyqUploadStudio('full')">
          🎯 + Full Mock Set
        </button>
      </div>
    </div>`;
}

// A cached or failed read does not prove a test was deleted.
// Retain personal attempts in storage, display only tests still published in the live catalogue.
let gsVerifiedCatalog=null;
function gsRecordCatalog(metas,snap) {
  if(!currentUser || !snap || snap.metadata?.fromCache || snap.metadata?.hasPendingWrites)return;
  const ids=new Set(metas.map(m=>m.id));
  gsVerifiedCatalog={uid:currentUser.id,ids,metas};
  // Keep only aggregate counts across cold starts. No question text, results or keys.
  const subjects=PYQ_SUBJECT_LIST.map(({key})=>{
    const items=metas.filter(m=>m.type==="chapter"&&m.subject===key);
    return [key,items.length,items.reduce((sum,m)=>sum+(Number(m.totalQ)||0),0)];
  });
  try{localStorage.setItem("gs-counts-v56",JSON.stringify({uid:currentUser.id,subjects,full:metas.filter(m=>m.type==="full").length}));}catch(_){}
}
function gsLastCounts(){
  if(!currentUser)return null;
  try{
    const data=JSON.parse(localStorage.getItem("gs-counts-v56")||"null");
    if(data?.uid!==currentUser.id||!Number.isSafeInteger(data.full)||!Array.isArray(data.subjects))return null;
    return data;
  }catch(_){return null;}
}
function gsActiveAttempts(){
  if(!currentUser||currentUser.id!==pyqIndexCache?.uid)return [];
  const all=Object.values(pyqIndexCache.attempts||{});
  if(gsVerifiedCatalog?.uid!==currentUser.id)return all;
  return all.filter(a=>a&&gsVerifiedCatalog.ids.has(a.pyqId));
}
function gsCatalogPending(){
  return !currentUser || pyqIndexCache.uid!==currentUser.id || gsVerifiedCatalog?.uid!==currentUser.id;
}
function gsHubSyncMessage(failed=false){
  if(!failed&&!gsCatalogPending())return "";
  const cached=!!gsLastCounts();
  const hint=failed?"Sync nahi hua.": "Sync ho raha hai…";
  return `<div role="status" class="muted" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 2px 10px;font-size:13px">${cached?"Pichhli ginti · ":""}${hint}
  <button type="button" class="btn btn-sm btn-outline" onclick="hydrateAllTestsPyqSections(true)">Retry</button></div>`;
}
function gsPaintHub(failed=false){
  if(!currentUser || activeTab!=="history" || historyFolder || historySubjectId || pyqViewActive)return;
  const full=document.getElementById("alltests-pyq-full-slot"),subs=document.getElementById("alltests-pyq-subjects-slot");
  const pending=gsCatalogPending();
  if(full)full.innerHTML=gsHubSyncMessage(failed)+buildPyqFullMocksHubHtml(pending);
  if(subs)subs.innerHTML=buildPyqSubjectsHubHtml(pending);
}
function hydrateAllTestsPyqSections(force=false) {
  if (!currentUser) return;
  const token=cbtViewToken();
  const paint=failed=>{if(cbtViewValid(token))gsPaintHub(failed);};
  if(force)paint(false);
  return loadPyqIndex(force,true).then(()=>paint(false),()=>paint(true));
}

// Keep the strip's horizontal position and reveal the active tab without moving the page.
function gsKeepFilter(selector, before) {
  const strip=document.querySelector(selector);
  const pill=strip?.querySelector(".filter-pill.active");
  if(!pill)return;
  strip.scrollLeft=before||0;
  const viewport=strip.getBoundingClientRect(),rect=pill.getBoundingClientRect();
  if(rect.left<viewport.left)strip.scrollLeft-=viewport.left-rect.left+6;
  else if(rect.right>viewport.right)strip.scrollLeft+=rect.right-viewport.right+6;
  for(const button of strip.querySelectorAll("button"))button.setAttribute("aria-pressed",String(button===pill));
}


function renderAllTestsPyqSlotsHtml() {
  const isLoaded = !gsCatalogPending();
  if (!isLoaded) hydrateAllTestsPyqSections();

  return `
    <div id="alltests-pyq-full-slot">${gsHubSyncMessage()}${isLoaded ? buildPyqFullMocksHubHtml() : buildPyqFullMocksHubHtml(true)}</div>
    <div class="section-title">
      <span>📚 Subject-Wise PYQ Bank</span>
      ${currentUser && currentUser.role === "admin" ? `<button class="btn btn-sm btn-outline" onclick="openPyqUploadStudio('chapter')">+ Upload PYQ</button>` : `<span class="muted" style="font-size:11.5px;font-weight:700;">🔒 Private • Unlimited</span>`}
    </div>
    <div id="alltests-pyq-subjects-slot">${isLoaded ? buildPyqSubjectsHubHtml() : buildPyqSubjectsHubHtml(true)}</div>
  `;
}

function buildPyqFullMocksHubHtml(loading = false) {
  const counts=loading?gsLastCounts():null;
  const fullMocks = pyqIndexCache.uid === currentUser.id
    ? pyqIndexCache.metas.filter((m) => m.type === "full")
    : [];
  const doneCount = fullMocks.filter((m) => Boolean(pyqIndexCache.attempts[m.id])).length;

  const dynamicGroups = getDynamicPyqExamGroups(fullMocks);
  const chipGroups = dynamicGroups.length ? dynamicGroups : PYQ_EXAM_GROUPS.slice(0, 6);
  const examPills = chipGroups
    .map((eg) => {
      const cnt = fullMocks.filter((m) => String(m.examType || "").trim().toLowerCase() === eg.key.toLowerCase()).length;
      return `<button type="button" class="pyq-exam-chip" onclick="event.stopPropagation(); openPyqFullMocksView('${escJs(eg.key)}')">
        <span>${eg.icon} ${esc(eg.key)}</span>
        <span class="pyq-chip-cnt">${loading?"…":cnt}</span>
      </button>`;
    })
    .join("");

  return `
    <div class="history-pyq-banner anim-in" onclick="openPyqFullMocksView('all')">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
        <div style="display:flex;align-items:center;gap:12px;min-width:0;">
          <div class="pyq-banner-icon">🎯</div>
          <div style="min-width:0;">
            <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
              <strong style="font-size:16px;color:#fff;">PYQ Full Mocks</strong>
              <span class="private-pill" style="background:rgba(251,191,36,0.2);border-color:rgba(252,211,77,0.45);color:#fde68a;padding:2px 8px;font-size:10px;">Original Pattern</span>
            </div>
            <div style="font-size:12px;color:#fed7aa;margin-top:2px;">
              ${
                loading
                  ? (counts?`${counts.full} Sets · Sync…`:"Sets load ho rahe hain…")
                  : `Sectional & Mixed CBT • ${fullMocks.length} Sets (${doneCount} Attempted)`
              }
            </div>
          </div>
        </div>
        <span style="font-size:18px;font-weight:800;color:#fdba74;flex-shrink:0;">&rarr;</span>
      </div>
      <div class="pyq-exam-chip-row">${examPills}</div>
    </div>`;
}

function buildPyqSubjectsHubHtml(loading = false) {
  const counts=loading?gsLastCounts():null;
  const chapters = pyqIndexCache.uid === currentUser.id
    ? pyqIndexCache.metas.filter((m) => m.type === "chapter")
    : [];

  return `
    <div class="folder-grid">
      ${PYQ_SUBJECT_LIST.map((meta) => {
        const cached=counts?.subjects.find(x=>Array.isArray(x)&&x[0]===meta.key);
        const list = chapters.filter((m) => m.subject === meta.key);
        const totalQs = list.reduce((s, x) => s + (x.totalQ || 0), 0);
        const done = list.filter((m) => Boolean(pyqIndexCache.attempts[m.id])).length;

        return `
          <div class="folder-card anim-in ${list.length === 0 ? "folder-empty" : ""}" onclick="openPyqSubjectView('${escJs(meta.key)}')">
            <div class="folder-card-top">
              <span class="folder-icon" style="background:${meta.bg};color:${meta.color};">${meta.icon}</span>
              <span class="folder-count-pill">${loading ? (Number(cached?.[1]) || "…") : list.length}</span>
            </div>
            <div class="folder-name">${esc(meta.key)}</div>
            <div class="folder-sub">
              ${
                loading
                  ? (cached?.[1]?`${Number(cached[1])} Ch • ${Number(cached[2])} Qs · Sync…`:"Loading…")
                  : list.length
                  ? `${list.length} Ch • ${totalQs} Qs (${done} Done)`
                  : "No chapters yet"
              }
            </div>
          </div>`;
      }).join("")}
    </div>`;
}

/* =========================================================
   2. PYQ FULL MOCKS BROWSER (NTPC, GROUP D, SSC, GD, CPO)
========================================================= */
async function openPyqFullMocksView(examFilter = "all", force = false) {
  const screenOwner=cbtViewToken();
  stopAllTimers();
  if (typeof stopPersonalQuizMode === "function") stopPersonalQuizMode();
  stopPyqMode();
  setExamChrome(false);

  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("history");
  else {
    activeTab = "history";
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.tab === "history"));
  }
  historyFolder = null;
  historySubjectId = null;
  historyInspectUserId = null;
  if (typeof pqReviewQuizId !== "undefined") pqReviewQuizId = null;
  pyqReadState = null;
  if (typeof pyqStudio !== "undefined") pyqStudio = null;
  if (typeof pyqAuditState !== "undefined") pyqAuditState = null;
  if (typeof pqHistoryViewActive !== "undefined") pqHistoryViewActive = false;
  cbtClearPyqWrongRetrySnap();
  pyqCurrentSubject = null;
  pyqReviewId = null;
  pyqViewActive = true;
  pyqCurrentFullFilter = examFilter || "all";

  const needLoad = force || gsCatalogPending();
  if (needLoad) setLoading(true, "Loading PYQ Full Mocks...");
  try {
    if (needLoad) await loadPyqIndex(force,true);
    if(!cbtViewValid(screenOwner))return;
    renderPyqFullMocksList();
  } catch(err){
    if(!cbtViewValid(screenOwner))return;
    const retry=pyqCurrentSubject?`openPyqSubjectView('${escJs(pyqCurrentSubject)}',true)`:"openPyqFullMocksView(pyqCurrentFullFilter,true)";
    if(gsCatalogPending())document.getElementById("main-view").innerHTML=`<div role="alert" class="card">List sync nahi hui. <button class="btn btn-sm btn-outline" onclick="${retry}">Retry</button> <button class="btn btn-sm btn-outline" onclick="switchTab('history')">Back</button></div>`;
    else showToast("Sync nahi hua. Pehle wali list dikh rahi hai.","warn");
  } finally {
    if(needLoad && cbtViewValid(screenOwner))setLoading(false);
  }
}

function openPyqUnattemptedModal(pyqId) {
  if (!pyqId) return;
  const meta = pyqIndexCache.metas.find((m) => m.id === pyqId);
  if (!meta) return;
  if (typeof haptic === "function") haptic(10);

  const isFull = meta.type === "full";
  const tagLine = isFull
    ? `${meta.examType || "Full Mock"}${meta.examTag ? ` • ${meta.examTag}` : ""}`
    : `${meta.subject || "PYQ"}${meta.examTag ? ` • ${meta.examTag}` : ""}`;

  openModal(
    meta.title || "PYQ Test",
    `<div class="muted" style="font-size:12.5px;margin-bottom:12px;">
       <b>${esc(tagLine)}</b><br/>
       ${meta.totalQ || 0} Qs • ${meta.timeMin} Min • +${meta.marksPerQ} / -${meta.negMark}
     </div>
     <div style="display:flex;flex-direction:column;gap:8px;">
       <button type="button" class="btn btn-success btn-full" onclick="closeModal(); startPyqExam('${escJs(meta.id)}')">
         ▶ Start Exam (Timer ON)
       </button>
       <button type="button" class="btn btn-outline btn-full" onclick="closeModal(); openPyqReadMode('${escJs(meta.id)}')">
         📖 Quick Read (View Answers)
       </button>
     </div>`
  );
}

function renderPyqFullMocksList() {
  const priorLeft=document.getElementById("gs-full-strip")?.scrollLeft||0;
  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("history");
  const isAdmin = currentUser && currentUser.role === "admin";
  const allFull = pyqIndexCache.metas.filter((m) => m.type === "full");
  const dynamicGroups = getDynamicPyqExamGroups(allFull);
  if (
    pyqCurrentFullFilter !== "all" &&
    !dynamicGroups.some((eg) => eg.key.toLowerCase() === String(pyqCurrentFullFilter || "").toLowerCase())
  ) {
    pyqCurrentFullFilter = "all";
  }

  const filtered = allFull.filter(
    (m) =>
      pyqCurrentFullFilter === "all" ||
      String(m.examType || "").trim().toLowerCase() === String(pyqCurrentFullFilter || "").trim().toLowerCase()
  );

  const filterPills = [
    `<button class="filter-pill ${pyqCurrentFullFilter === "all" ? "active" : ""}" onclick="pyqCurrentFullFilter='all'; renderPyqFullMocksList();">All (${allFull.length})</button>`,
    ...dynamicGroups.map((eg) => {
      const c = allFull.filter((m) => String(m.examType || "").trim().toLowerCase() === eg.key.toLowerCase()).length;
      const isAct = String(pyqCurrentFullFilter || "").toLowerCase() === eg.key.toLowerCase();
      return `<button class="filter-pill ${isAct ? "active" : ""}" onclick="pyqCurrentFullFilter='${escJs(eg.key)}'; renderPyqFullMocksList();">${eg.icon} ${esc(eg.key)} (${c})</button>`;
    })
  ].join("");

  const page57=gsPage57("full",pyqCurrentFullFilter,filtered);
  const cardsHtml = filtered.length
    ? page57.items
        .map((m) => {
          const eg = getExamGroupMeta(m.examType);
          const att = pyqIndexCache.attempts[m.id];
          const r = att && att.lastAttempt && att.lastAttempt.result ? att.lastAttempt.result : null;
          const cardTap = att ? `openPyqReview('${escJs(m.id)}')` : `openPyqUnattemptedModal('${escJs(m.id)}')`;

          const secChips = m.isMixed
            ? `<span class="pyq-sec-chip pyq-sec-mixed">🔀 Mixed (${m.totalQ || 0} Qs)</span>`
            : (m.sectionsMeta || [])
                .map((s) => `<span class="pyq-sec-chip">${esc(s.name)}: <b>${s.count}</b></span>`)
                .join("");

          const rightCol = att
            ? `<div style="text-align:right;flex-shrink:0;line-height:1.15;">
                 <div style="font-size:15.5px;font-weight:800;color:var(--primary);">${gsScore57(att)==null?"—":gsScore57(att)+"%"}</div>
                 <div class="muted" style="font-size:10.5px;font-weight:700;">${att.bestPercent==null?"Latest":"Best"} • ${Number(att.attemptCount) || 1} Att</div>
               </div>`
            : `<span class="badge badge-draft" style="flex-shrink:0;">Start &rarr;</span>`;

          const adminIcons = isAdmin
            ? `<div class="pyq-admin-inline">
                 <button type="button" class="pyq-icon-btn" title="Edit Set" aria-label="Edit Set" onclick="event.stopPropagation(); openPyqUploadStudio('full', '${escJs(m.id)}')">✏️</button>
                 <button type="button" class="pyq-icon-btn pyq-icon-del" title="Delete Set" aria-label="Delete Set" onclick="event.stopPropagation(); confirmDeletePyq('${escJs(m.id)}', 'full')">🗑️</button>
               </div>`
            : "";

          const metaRight = r
            ? `<span>✓ <b style="color:var(--success)">${r.correct}</b> • ✕ <b style="color:var(--danger)">${r.wrong}</b> • Skip: ${r.skipped}</span>`
            : `<span>+${m.marksPerQ} / -${m.negMark}</span>`;

          return `
            <div class="card card-interactive perf-card pyq-clean-card gs57-link" tabindex="0" role="button" onclick="${cardTap}">
              <div class="pyq-card-top">
                <div class="pyq-card-badges">
                  <span class="cat-mini-pill" style="background:${eg.bg};color:${eg.color};">${eg.icon} ${esc(m.examType || "Full Mock")}</span>
                  ${m.examTag ? `<span class="badge badge-completed">${esc(m.examTag)}</span>` : ""}
                </div>
                ${rightCol}
              </div>

              <div class="pyq-title-row">
                <h3 class="pyq-card-title">${esc(m.title)}</h3>
                ${adminIcons}
              </div>

              <div class="meta-row pyq-card-meta">
                <span><b>${m.totalQ || 0}</b> Qs</span>
                <span><b>${m.timeMin}m</b></span>
                ${metaRight}
              </div>

              ${secChips ? `<div class="pyq-sec-chips">${secChips}</div>` : ""}
            </div>`;
        })
        .join("")
    : `<div class="card muted anim-in" style="text-align:center;padding:24px;">
         No Full PYQ Mock sets uploaded in this exam category yet.<br/>
         ${isAdmin ? `<button class="btn btn-primary btn-sm" style="margin-top:10px;" onclick="openPyqUploadStudio('full')">+ Upload First Full Mock</button>` : `<span style="font-size:12px;">Admin will upload official NTPC / Group D / SSC mock sets soon.</span>`}
       </div>`;

  document.getElementById("main-view").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
      <button class="btn btn-sm btn-outline" onclick="switchTab('history')">&larr; Back </button>
      <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
        <button class="btn btn-sm btn-outline" onclick="openPyqFullMocksView(pyqCurrentFullFilter, true)">Sync</button>
        ${isAdmin && allFull.length ? `<button class="btn btn-sm btn-warn" onclick="openPyqBulkAudit('full', pyqCurrentFullFilter)">🛡️ AI Audit</button>` : ""}
        ${isAdmin ? `<button class="btn btn-sm btn-primary" onclick="openPyqUploadStudio('full')">+ Add Set</button>` : ""}
      </div>
    </div>

    <div class="card hero-result-card anim-in" style="padding:15px;">
      <h3 style="font-size:17px;">🎯 PYQ Full Mock Sets</h3>
      <div class="hero-sub">Real-exam Sectional & Mixed CBT • 100% Private • Unlimited Attempts</div>
    </div>

    <div class="result-switcher" id="gs-full-strip" style="scroll-behavior:auto">${filterPills}</div>
    ${page57.controls}${cardsHtml}${page57.controls}
  `;
  gsKeepFilter("#gs-full-strip",priorLeft);
}

/* =========================================================
   3. SUBJECT-WISE CHAPTER PYQ BROWSER
========================================================= */
async function openPyqSubjectView(subjectKey, force = false) {
  const screenOwner=cbtViewToken();
  stopAllTimers();
  if (typeof stopPersonalQuizMode === "function") stopPersonalQuizMode();
  stopPyqMode();
  setExamChrome(false);

  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("history");
  else {
    activeTab = "history";
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.tab === "history"));
  }
  historyFolder = null;
  historySubjectId = null;
  historyInspectUserId = null;
  if (typeof pqReviewQuizId !== "undefined") pqReviewQuizId = null;
  pyqReadState = null;
  if (typeof pyqStudio !== "undefined") pyqStudio = null;
  if (typeof pyqAuditState !== "undefined") pyqAuditState = null;
  if (typeof pqHistoryViewActive !== "undefined") pqHistoryViewActive = false;
  cbtClearPyqWrongRetrySnap();
  pyqReviewId = null;
  pyqViewActive = true;
  pyqCurrentSubject = subjectKey;
  pyqChapterExamTagFilter = "all";

  const needLoad = force || gsCatalogPending();
  if (needLoad) setLoading(true, `Loading ${subjectKey} PYQs...`);
  try {
    if (needLoad) await loadPyqIndex(force,true);
    if(!cbtViewValid(screenOwner))return;
    renderPyqSubjectChapterList();
  } catch(err){
    if(!cbtViewValid(screenOwner))return;
    const retry=pyqCurrentSubject?`openPyqSubjectView('${escJs(pyqCurrentSubject)}',true)`:"openPyqFullMocksView(pyqCurrentFullFilter,true)";
    if(gsCatalogPending())document.getElementById("main-view").innerHTML=`<div role="alert" class="card">List sync nahi hui. <button class="btn btn-sm btn-outline" onclick="${retry}">Retry</button> <button class="btn btn-sm btn-outline" onclick="switchTab('history')">Back</button></div>`;
    else showToast("Sync nahi hua. Pehle wali list dikh rahi hai.","warn");
  } finally {
    if(needLoad && cbtViewValid(screenOwner))setLoading(false);
  }
}

function renderPyqSubjectChapterList() {
  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("history");
  const isAdmin = currentUser && currentUser.role === "admin";
  const meta = getPyqSubjectMeta(pyqCurrentSubject);
  const allChapters = pyqIndexCache.metas.filter((m) => m.type === "chapter" && m.subject === pyqCurrentSubject);

  const uniqueTags = Array.from(new Set(allChapters.map((m) => (m.examTag || "").trim()).filter(Boolean)));
  if (pyqChapterExamTagFilter !== "all" && !uniqueTags.includes(pyqChapterExamTagFilter)) {
    pyqChapterExamTagFilter = "all";
  }

  const filtered = allChapters.filter(
    (m) => pyqChapterExamTagFilter === "all" || (m.examTag || "").trim() === pyqChapterExamTagFilter
  );

  const tagPills = uniqueTags.length
    ? `<div class="filter-bar">
         <button class="filter-pill ${pyqChapterExamTagFilter === "all" ? "active" : ""}" onclick="pyqChapterExamTagFilter='all'; renderPyqSubjectChapterList();">All (${allChapters.length})</button>
         ${uniqueTags
           .map((t) => `<button class="filter-pill ${pyqChapterExamTagFilter === t ? "active" : ""}" onclick="pyqChapterExamTagFilter='${escJs(t)}'; renderPyqSubjectChapterList();">${esc(t)}</button>`)
           .join("")}
       </div>`
    : "";

  const page57=gsPage57("chapter",[pyqCurrentSubject,pyqChapterExamTagFilter],filtered);
  const listHtml = filtered.length
    ? page57.items
        .map((m) => {
          const att = pyqIndexCache.attempts[m.id];
          const r = att && att.lastAttempt && att.lastAttempt.result ? att.lastAttempt.result : null;
          const cardTap = att ? `openPyqReview('${escJs(m.id)}')` : `openPyqUnattemptedModal('${escJs(m.id)}')`;

          const rightCol = att
            ? `<div style="text-align:right;flex-shrink:0;line-height:1.15;">
                 <div style="font-size:15.5px;font-weight:800;color:var(--primary);">${gsScore57(att)==null?"—":gsScore57(att)+"%"}</div>
                 <div class="muted" style="font-size:10.5px;font-weight:700;">${att.bestPercent==null?"Latest":"Best"} • ${Number(att.attemptCount) || 1} Att</div>
               </div>`
            : `<span class="badge badge-draft" style="flex-shrink:0;">Start &rarr;</span>`;

          const adminIcons = isAdmin
            ? `<div class="pyq-admin-inline">
                 <button type="button" class="pyq-icon-btn" title="Edit Chapter" aria-label="Edit Chapter" onclick="event.stopPropagation(); openPyqUploadStudio('chapter', '${escJs(m.id)}')">✏️</button>
                 <button type="button" class="pyq-icon-btn pyq-icon-del" title="Delete Chapter" aria-label="Delete Chapter" onclick="event.stopPropagation(); confirmDeletePyq('${escJs(m.id)}', 'chapter')">🗑️</button>
               </div>`
            : "";

          const statsRow = r
            ? `<div class="meta-row pyq-card-meta">
                 <span>✓ <b style="color:var(--success)">${r.correct}</b> • ✕ <b style="color:var(--danger)">${r.wrong}</b> • Skip: ${r.skipped}</span>
               </div>`
            : "";

          return `
            <div class="card card-interactive perf-card pyq-clean-card gs57-link" tabindex="0" role="button" onclick="${cardTap}">
              <div class="pyq-card-top">
                <div class="pyq-card-badges">
                  ${m.examTag ? `<span class="badge badge-completed">${esc(m.examTag)}</span>` : ""}
                  <span class="cat-mini-pill" style="background:${meta.bg};color:${meta.color};">${m.totalQ || 0} Qs • ${m.timeMin}m</span>
                </div>
                ${rightCol}
              </div>

              <div class="pyq-title-row">
                <h3 class="pyq-card-title">${esc(m.title)}</h3>
                ${adminIcons}
              </div>

              ${statsRow}
            </div>`;
        })
        .join("")
    : `<div class="card muted anim-in" style="text-align:center;padding:24px;">
         No PYQ chapters uploaded in <b>${esc(pyqCurrentSubject)}</b> yet.<br/>
         ${isAdmin ? `<button class="btn btn-warn btn-sm" style="margin-top:10px;" onclick="openPyqUploadStudio('chapter', null, '${escJs(pyqCurrentSubject)}')">+ Upload ${esc(pyqCurrentSubject)} Chapter</button>` : `<span style="font-size:12px;">Once Admin uploads chapters, you can practice privately with unlimited attempts.</span>`}
       </div>`;

  document.getElementById("main-view").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
      <button class="btn btn-sm btn-outline" onclick="switchTab('history')">&larr; Back </button>
      <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
        <button class="btn btn-sm btn-outline" onclick="openPyqSubjectView('${escJs(pyqCurrentSubject)}', true)">Sync</button>
        ${isAdmin && allChapters.length ? `<button class="btn btn-sm btn-primary" onclick="openPyqBulkAudit('chapter', '${escJs(pyqCurrentSubject)}')">🛡️ AI Audit</button>` : ""}
        ${isAdmin ? `<button class="btn btn-sm btn-warn" onclick="openPyqUploadStudio('chapter', null, '${escJs(pyqCurrentSubject)}')">+ Add Chapter</button>` : ""}
      </div>
    </div>

    <div class="card anim-in" style="padding:14px;">
      <div style="display:flex;align-items:center;gap:11px;">
        <span class="folder-icon" style="background:${meta.bg};color:${meta.color};">${meta.icon}</span>
        <div>
          <h3 style="font-size:16.5px;">${esc(pyqCurrentSubject)} — PYQ Bank</h3>
          <div class="muted" style="font-size:12px;">🔒 100% Private • Unlimited Attempts • Exam & Read Mode</div>
        </div>
      </div>
    </div>

    ${tagPills}
    ${page57.controls}${listHtml}${page57.controls}
  `;
}

async function confirmDeletePyq(pyqId, type) {
  if (!currentUser || currentUser.role !== "admin") return;
  const test=pyqIndexCache.metas.find(m=>m.id===pyqId);
  if(!test||!confirm(`Remove “${test.title}” (${test.totalQ} questions) for everyone? This deletes the paper and removes linked records as members sync. It cannot be undone.`))return;
  const delOwner=cbtSession();
  setLoading(true, "Deleting PYQ...");
  try {
    await deletePyqFromCloud(pyqId);
    if(!cbtValid(delOwner))return;
    showToast("PYQ deleted");
    if (type === "full") renderPyqFullMocksList();
    else renderPyqSubjectChapterList();
  } catch (err) {
    console.error(err);
    showToast("Delete failed.", "warn");
  } finally {
    setLoading(false);
  }
}

/* =========================================================
   4. REAL SECTIONAL CBT EXAM RUNNER (PRIVATE + UNLIMITED)
========================================================= */
async function startPyqExam(pyqId, opts = {}, deferPaint=false) {
  if(!cbtCanStart())return;
  const screenOwner=cbtViewToken();
  const instantPack = typeof cbtReadActiveExamPack === "function" ? cbtReadActiveExamPack("pyq", pyqId) : null;
  let meta =
    (instantPack && instantPack.meta) ||
    (currentUser && pyqIndexCache.uid === currentUser.id ? pyqIndexCache.metas.find((m) => m.id === pyqId) : null);
  let allQs =
    (instantPack && Array.isArray(instantPack.questions) && instantPack.questions.length ? instantPack.questions : null) ||
    (Object.prototype.hasOwnProperty.call(pyqBankCache, pyqId) ? pyqBankCache[pyqId] : null);

  if(!instantPack && meta && allQs && (meta.updatedAt>Number(pyqBankCacheMetaTs[pyqId]||0)||meta.revision&&cbtBankRevisions.has(pyqId)&&cbtBankRevisions.get(pyqId)!==meta.revision))allQs=null;
  if (instantPack && Array.isArray(instantPack.questions) && instantPack.questions.length) {
    pyqBankCache[pyqId] = instantPack.questions;
  }

  const needLoad = !meta || !allQs;
  if (needLoad) setLoading(true, "Loading PYQ exam...");
  try {
    if (needLoad) {
      // Parallel single-doc fetch: 2x faster than sequential full-index + bank download!
      const [metaDocRes, fetchedQs] = await Promise.all([
        meta ? Promise.resolve(null) : fs.collection("pyqMeta").doc(pyqId).get(),
        allQs ? Promise.resolve(allQs) : fetchPyqQuestions(pyqId)
      ]);
      if(!cbtViewValid(screenOwner))return;
      if (!meta && metaDocRes && metaDocRes.exists) {
        meta = { id: metaDocRes.id, ...metaDocRes.data() };
      }
      allQs = fetchedQs || [];
    }
    if (!meta || meta.retired57 || gsRetired57().has("pyq_"+pyqId) || !allQs.length || meta.totalQ && Number(meta.totalQ)!==allQs.length || !cbtVerifyBankRows(allQs).questions) {
      showToast("No questions found in this test.", "warn");
      return;
    }

    if (typeof cbtSaveActiveExamPack === "function") {
      cbtSaveActiveExamPack("pyq", meta.id, { meta, questions: allQs });
    }
    if (currentUser && pyqIndexCache.uid !== currentUser.id) {
      loadPyqIndex(false).catch(() => {});
    }

    let qs = allQs;
    cbtClearPyqWrongRetrySnap();
  pyqReadState = null;
  if (typeof pqHistoryViewActive !== "undefined") pqHistoryViewActive = false;
  const isWrongRetry = Array.isArray(opts.wrongOnlyIds) && opts.wrongOnlyIds.length > 0;
    if (isWrongRetry) {
      const idSet = new Set(opts.wrongOnlyIds);
      qs = allQs.filter((q) => idSet.has(q.id));
      if (!qs.length) {
        showToast("No wrong questions left to retry!", "success");
        return;
      }
    }

    stopAllTimers();
    if (typeof stopPersonalQuizMode === "function") stopPersonalQuizMode();
    pyqStopTimer();

    // Build sections cleanly (Mixed Full Mock -> 1 single continuous paper!)
    const secMap = new Map();
    if (meta.type === "full" && !meta.isMixed && !isWrongRetry) {
      (meta.sectionsMeta || []).forEach((s) => secMap.set(s.name, []));
      qs.forEach((q) => {
        const sName = (q.section || "General").trim();
        if (!secMap.has(sName)) secMap.set(sName, []);
        secMap.get(sName).push(q);
      });
    } else {
      secMap.set(meta.isMixed ? (meta.examType || "Mixed Paper") : (meta.subject || "Questions"), qs);
    }

    const sections = [];
    secMap.forEach((list, name) => {
      if (list.length) sections.push({ name, questions: list });
    });

    const durationMin = isWrongRetry ? Math.max(5, Math.ceil(qs.length * 0.9)) : (meta.timeMin || 20);

    pyqViewActive = true;
    pyqActiveMeta = meta;
    pyqRun = {
      sections,
      activeSecIdx: 0,
      qIdx: 0,
      secIndices: {},
      answers: {},
      visited: {},
      marked: {},
      qTimes: {},
      startedAt: typeof cbtNowMs === "function" ? cbtNowMs() : Date.now(),
      durationMin,
      screenMode: "runner", // 'runner' | 'summary' | 'list' | 'filtered'
      filteredMode: null,
      filteredQueue: [],
      filteredIdx: 0,
      isWrongRetry,
      _submitting: false
    };

    if (!deferPaint && typeof cbtAnchorExamClock === "function") {
      cbtAnchorExamClock(`pyq_${meta.id}`, pyqRun, 0);
    }

    haptic(15);
    setExamChrome(true);
    // A matching shield wrapper applies the original deadline, answers and index
    // before painting. A new attempt still paints immediately.
    if(!deferPaint){renderPyqExamScreen();startPyqExamTimer();}
  } catch (err) {
    if(!cbtViewValid(screenOwner))return;
    if(cbtIsRestoring)throw err;
    console.error(err);
    showToast("Could not load PYQ exam.", "warn");
  } finally {
    if(needLoad && cbtViewValid(screenOwner))setLoading(false);
  }
}

function getPyqRemainingSec() {
  if (!pyqRun) return 0;
  if (typeof cbtGetTrueElapsedSec === "function" && pyqActiveMeta) {
    const elapsed = cbtGetTrueElapsedSec(`pyq_${pyqActiveMeta.id}`, pyqRun);
    return Math.max(0, pyqRun.durationMin * 60 - elapsed);
  }
  const elapsed = Math.floor((Date.now() - pyqRun.startedAt) / 1000);
  return Math.max(0, pyqRun.durationMin * 60 - elapsed);
}

function getPyqSectionOffset(secIdx) {
  if (!pyqRun || !Array.isArray(pyqRun.sections)) return 0;
  let offset = 0;
  for (let i = 0; i < secIdx && i < pyqRun.sections.length; i++) {
    offset += pyqRun.sections[i].questions.length;
  }
  return offset;
}

function getPyqCounts() {
  let total = 0, answered = 0, unattempted = 0, skippedVisited = 0, notVisited = 0, marked = 0;
  pyqRun.sections.forEach((sec) => {
    sec.questions.forEach((q) => {
      total++;
      const hasAns = Boolean(pyqRun.answers[q.id]);
      const isVis = Boolean(pyqRun.visited[q.id]);
      if (hasAns) answered++;
      else {
        unattempted++;
        if (isVis) skippedVisited++;
        else notVisited++;
      }
      if (pyqRun.marked[q.id]) marked++;
    });
  });
  return { total, answered, unattempted, skippedVisited, notVisited, marked };
}

function flushPyqQTime(isLeaving = false) {
  if (!pyqActiveMeta || !pyqRun || !pyqRun._qTrackId) return;
  const qid = pyqRun._qTrackId;
  if (!pyqRun.qTimes) pyqRun.qTimes = {};
  if (!pyqRun._qRemMs) pyqRun._qRemMs = {};
  if (pyqRun._qMonoStart > 0) {
    const maxCapMs = Math.max(60, (pyqRun.durationMin || pyqActiveMeta.timeMin || 60) * 60) * 1000;
    const monoMs = Math.max(0, performance.now() - pyqRun._qMonoStart);
    const nowW = typeof cbtNowMs === "function" ? cbtNowMs() : Date.now();
    const rawWallMs = pyqRun._qWallStart > 0 ? Math.max(0, nowW - pyqRun._qWallStart) : 0;
    const wallMs = rawWallMs <= maxCapMs ? rawWallMs : 0;
    const elapsedMs = Math.min(maxCapMs, Math.max(monoMs, wallMs));
    const nextVal = (pyqRun._qBaseSec || 0) + Math.floor(elapsedMs / 1000);
    if (nextVal > (pyqRun.qTimes[qid] || 0)) {
      pyqRun.qTimes[qid] = nextVal;
    }
    if (isLeaving) {
      pyqRun._qRemMs[qid] = elapsedMs % 1000;
      pyqRun._qMonoStart = 0;
      pyqRun._qWallStart = 0;
    }
  }
}

function startPyqExamTimer() {
  pyqStopTimer();
  if (pyqActiveMeta && pyqRun && getPyqRemainingSec() <= 0) {
    finalizePyqExam(true);
    return;
  }
  pyqTimer = setInterval(() => {
    if (!pyqActiveMeta || !pyqRun) return pyqStopTimer();
    const left = getPyqRemainingSec();
    const el = document.getElementById("pyq-live-timer");
    if (left <= 0) {
      pyqStopTimer();
      finalizePyqExam(true);
      return;
    }
    if (el) {
      const nextClk = formatClock(left);
      if (el.textContent !== nextClk) el.textContent = nextClk;
      el.classList.toggle("low", left <= 60);
    }
    if (pyqRun.screenMode === "runner" || pyqRun.screenMode === "filtered") {
      const curQ =
        pyqRun.screenMode === "filtered"
          ? pyqRun.filteredQueue[pyqRun.filteredIdx] && pyqRun.filteredQueue[pyqRun.filteredIdx].q
          : pyqRun.sections[pyqRun.activeSecIdx].questions[pyqRun.qIdx];
      if (curQ) {
        if (!pyqRun._qRemMs) pyqRun._qRemMs = {};
        if (pyqRun._qTrackId !== curQ.id || !pyqRun._qMonoStart) {
          flushPyqQTime(true);
          const rem = pyqRun._qRemMs[curQ.id] || 0;
          pyqRun._qTrackId = curQ.id;
          pyqRun._qBaseSec = (pyqRun.qTimes && pyqRun.qTimes[curQ.id]) || 0;
          pyqRun._qMonoStart = performance.now() - rem;
          pyqRun._qWallStart = (typeof cbtNowMs === "function" ? cbtNowMs() : Date.now()) - rem;
        }
        const maxCapMs = Math.max(60, (pyqRun.durationMin || pyqActiveMeta.timeMin || 60) * 60) * 1000;
        const monoMs = Math.max(0, performance.now() - pyqRun._qMonoStart);
        const nowW = typeof cbtNowMs === "function" ? cbtNowMs() : Date.now();
        const rawWallMs = pyqRun._qWallStart > 0 ? Math.max(0, nowW - pyqRun._qWallStart) : 0;
        const wallMs = rawWallMs <= maxCapMs ? rawWallMs : 0;
        const curSpent = (pyqRun._qBaseSec || 0) + Math.floor(Math.min(maxCapMs, Math.max(monoMs, wallMs)) / 1000);
        if (curSpent > (pyqRun.qTimes[curQ.id] || 0)) {
          pyqRun.qTimes[curQ.id] = curSpent;
        }
        const qEl = document.getElementById("pyq-live-q-timer");
        if (qEl) {
          const qClk = `⏱ ${formatClock(pyqRun.qTimes[curQ.id] || 0)}`;
          if (qEl.textContent !== qClk) qEl.textContent = qClk;
        }
      }
    }
  }, 250);
}

function renderPyqHeader() {
  const left = getPyqRemainingSec();
  const c = getPyqCounts();
  const pct = c.total > 0 ? Math.round((c.answered / c.total) * 100) : 0;
  const tag = pyqRun.isWrongRetry ? "🔁 Wrong Retry • " : "🔒 ";

  return `
    <div class="exam-header">
      <div class="exam-title-wrap">
        <div class="exam-sub-name">${tag}${esc(pyqActiveMeta.type==="full"?"Full Mock":pyqActiveMeta.title)}</div>
        <div class="exam-sub-meta">+${pyqActiveMeta.marksPerQ} / -${pyqActiveMeta.negMark} • ${c.answered}/${c.total} Solved</div>
      </div>
      <div class="exam-right-controls">
        <div id="pyq-live-timer" class="timer-pill ${left <= 60 ? "low" : ""}">${formatClock(left)}</div>
        <button class="btn btn-sm btn-glass" onclick="openPyqPaletteDrawer()">Palette</button>
        <button class="btn btn-sm btn-success" onclick="pyqRun.screenMode='summary'; renderPyqExamScreen();">Submit</button>
      </div>
    </div>
    <div class="exam-progress-track">
      <div class="exam-progress-fill" style="width:${pct}%"></div>
    </div>`;
}

function renderPyqExamScreen() {
  if (!pyqActiveMeta || !pyqRun) return switchTab("history");
  const c = getPyqCounts();
  const isSectional = pyqRun.sections.length > 1;

  if (pyqRun.screenMode === "summary") {
    flushPyqQTime(true);
    pyqRun._qTrackId = null;
    pyqRun._qMonoStart = 0;
    const secTable = isSectional
      ? `<div class="card anim-in">
           <div class="section-title" style="margin-top:0;">Section-wise Status (Tap to Open Map)</div>
           <table class="summary-table">
             <thead><tr><th>Section</th><th>Total</th><th>Done</th><th>Skip</th><th>★</th></tr></thead>
             <tbody>
               ${pyqRun.sections
                 .map((sec, sIdx) => {
                   const t = sec.questions.length;
                   const secOff = getPyqSectionOffset(sIdx);
                   const a = sec.questions.filter((q) => pyqRun.answers[q.id]).length;
                   const m = sec.questions.filter((q) => pyqRun.marked[q.id]).length;
                   return `<tr style="cursor:pointer;" onclick="openPyqPaletteDrawer(${sIdx})">
                     <td><strong>${esc(sec.name)}</strong> <span class="muted" style="font-size:11px;">(Q${secOff + 1}–${secOff + t})</span> ↗</td>
                     <td>${t}</td>
                     <td style="color:var(--success);font-weight:800;">${a}</td>
                     <td style="color:var(--danger);font-weight:800;">${t - a}</td>
                     <td style="color:var(--purple);font-weight:800;">${m}</td>
                   </tr>`;
                 })
                 .join("")}
             </tbody>
           </table>
         </div>`
      : "";

    document.getElementById("main-view").innerHTML = `
      <div class="exam-protected">
        ${renderPyqHeader()}
        <div class="exam-body">
          <div class="card anim-in">
            <h3 style="margin-bottom:4px;">${pyqRun.isWrongRetry ? "Wrong Retry Summary" : "Private PYQ Exam Summary"}</h3>
            <p class="muted">Submitting will immediately unlock full analysis and solutions.</p>
            <div class="stat-grid">
              <div class="stat-box"><div class="stat-val">${c.total}</div><div class="stat-lbl">Total Qs</div></div>
              <div class="stat-box"><div class="stat-val" style="color:var(--success)">${c.answered}</div><div class="stat-lbl">Answered</div></div>
              <div class="stat-box clickable" style="border-color:#fcd34d;background:#fffbeb;" onclick="openPyqQuickList('unattempted')">
                <div class="stat-val" style="color:var(--warn)">${c.unattempted}</div>
                <div class="stat-lbl">Skip / Left ↗</div>
              </div>
              <div class="stat-box clickable" style="border-color:#ddd6fe;background:#f5f3ff;" onclick="openPyqQuickList('marked')">
                <div class="stat-val" style="color:var(--purple)">${c.marked}</div>
                <div class="stat-lbl">★ Starred ↗</div>
              </div>
            </div>
          </div>

          ${secTable}

          <div class="card anim-in" style="background:#ecfdf5;border-color:#6ee7b7;">
            <div class="btn-row" style="margin-top:0;">
              <button class="btn btn-outline" onclick="pyqRun.screenMode='runner'; renderPyqExamScreen();">&larr; Back</button>
              <button class="btn btn-success" style="flex:1;" onclick="finalizePyqExam(false)">Final Submit Test</button>
            </div>
          </div>
        </div>
      </div>`;
    return;
  }

  if (pyqRun.screenMode === "list") {
    flushPyqQTime(true);
    pyqRun._qTrackId = null;
    pyqRun._qMonoStart = 0;
    const isUnatt = pyqRun.filteredMode === "unattempted";
    pyqRun.filteredQueue = buildPyqFilteredQueue(pyqRun.filteredMode);

    const cards = pyqRun.filteredQueue.length
      ? pyqRun.filteredQueue
          .map((item, idx) => {
            const ans = pyqRun.answers[item.q.id];
            const vis = pyqRun.visited[item.q.id];
            const badge = isUnatt
              ? vis
                ? `<span class="badge badge-skip">Skipped</span>`
                : `<span class="badge badge-completed">Not Visited</span>`
              : ans
              ? `<span class="badge badge-live">Answered (${ans})</span>`
              : `<span class="badge badge-skip">Unattempted</span>`;

            return `
              <div class="q-list-item anim-in" onclick="startPyqFilteredReview('${pyqRun.filteredMode}', ${idx})">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <span class="muted" style="font-size:12px;">${isSectional ? `<b>${esc(item.secName)}</b> • ` : ""}<b>Q${item.globalNum}</b> ${pyqRun.marked[item.q.id] ? "★" : ""}</span>
                  ${badge}
                </div>
                <div class="q-list-preview">${gsMathText(item.q.text)}</div>
              </div>`;
          })
          .join("")
      : `<div class="card muted anim-in" style="text-align:center;padding:24px;">No questions left in this list.</div>`;

    document.getElementById("main-view").innerHTML = `
      <div class="exam-protected">
        ${renderPyqHeader()}
        <div class="review-banner ${isUnatt ? "unatt-banner" : ""}">
          <span>${isUnatt ? `Unattempted List (${pyqRun.filteredQueue.length})` : `★ Starred List (${pyqRun.filteredQueue.length})`}</span>
          <button class="btn btn-sm btn-glass" onclick="pyqRun.screenMode='runner'; renderPyqExamScreen();">Back to Exam</button>
        </div>
        <div class="exam-body">
          ${cards}
          <button class="btn btn-outline btn-full" onclick="pyqRun.screenMode='summary'; renderPyqExamScreen();">Exam Summary</button>
        </div>
      </div>`;
    return;
  }

  let activeQ, activeSecName, qLabel, isFirst, isLast;
  if (pyqRun.screenMode === "filtered") {
    const item = pyqRun.filteredQueue[pyqRun.filteredIdx];
    if (!item) {
      pyqRun.screenMode = "summary";
      return renderPyqExamScreen();
    }
    activeQ = item.q;
    activeSecName = item.secName;
    qLabel = `Q${item.globalNum} • ${pyqRun.filteredMode === "unattempted" ? "Skip" : "★ Star"} ${pyqRun.filteredIdx + 1}/${pyqRun.filteredQueue.length}`;
    isFirst = pyqRun.filteredIdx === 0;
    isLast = pyqRun.filteredIdx === pyqRun.filteredQueue.length - 1;
  } else {
    const sec = pyqRun.sections[pyqRun.activeSecIdx];
    pyqRun.secIndices[pyqRun.activeSecIdx] = pyqRun.qIdx;
    activeQ = sec.questions[pyqRun.qIdx];
    activeSecName = sec.name;
    const globalQNum = getPyqSectionOffset(pyqRun.activeSecIdx) + pyqRun.qIdx + 1;
    qLabel = `Q ${globalQNum} of ${c.total}`;
    isFirst = pyqRun.activeSecIdx === 0 && pyqRun.qIdx === 0;
    isLast = pyqRun.activeSecIdx === pyqRun.sections.length - 1 && pyqRun.qIdx === sec.questions.length - 1;
  }

  if (!pyqRun._qRemMs) pyqRun._qRemMs = {};
  if (pyqRun._qTrackId !== activeQ.id || !pyqRun._qMonoStart) {
    flushPyqQTime(true);
    const rem = pyqRun._qRemMs[activeQ.id] || 0;
    pyqRun._qTrackId = activeQ.id;
    pyqRun._qBaseSec = (pyqRun.qTimes && pyqRun.qTimes[activeQ.id]) || 0;
    pyqRun._qMonoStart = performance.now() - rem;
    pyqRun._qWallStart = (typeof cbtNowMs === "function" ? cbtNowMs() : Date.now()) - rem;
  } else {
    flushPyqQTime(false);
  }
  pyqRun.visited[activeQ.id] = true;
  const selected = pyqRun.answers[activeQ.id] || null;
  const isMarked = Boolean(pyqRun.marked[activeQ.id]);
  const spent = pyqRun.qTimes[activeQ.id] || 0;

  const sectionStrip =
    pyqRun.screenMode === "filtered"
      ? `<div class="review-banner ${pyqRun.filteredMode === "unattempted" ? "unatt-banner" : ""}">
           <span>${pyqRun.filteredMode === "unattempted" ? "Unattempted Questions" : "★ Starred Questions"}</span>
           <button class="btn btn-sm btn-glass" onclick="pyqRun.screenMode='runner'; renderPyqExamScreen();">All Qs</button>
         </div>`
      : `${
          isSectional
            ? `<div class="friend-strip">
                 ${pyqRun.sections
                   .map((sec, sIdx) => {
                     const done = sec.questions.filter((q) => pyqRun.answers[q.id]).length;
                     const isAct = sIdx === pyqRun.activeSecIdx;
                     return `<button class="friend-pill ${isAct ? "active" : ""}" onclick="switchPyqSection(${sIdx})">
                       <span>${esc(sec.name)}</span>
                       <span class="cnt">${done}/${sec.questions.length}</span>
                       ${isAct ? `<span class="grid-hint">⊞</span>` : ""}
                     </button>`;
                   })
                   .join("")}
               </div>`
            : ""
        }
         <div class="quick-bar">
           <button class="quick-pill qp-done" onclick="pyqRun.screenMode='summary'; renderPyqExamScreen();">✓ Done: ${c.answered}/${c.total}</button>
           <button class="quick-pill qp-unatt" onclick="openPyqQuickList('unattempted')">⏭ Skip: ${c.unattempted}</button>
           <button class="quick-pill qp-star" onclick="openPyqQuickList('marked')">★ Star: ${c.marked}</button>
         </div>`;

  const optsHtml = ["A", "B", "C", "D"]
    .map(
      (k) => `
      ${gsOptStart(activeQ,k)}<button aria-pressed="${selected === k}" class="option-btn ${selected === k ? "selected" : ""}" onclick="selectPyqAnswer('${escJs(activeQ.id)}', '${k}')">
        <span class="opt-key">${k}</span>
        ${gsOptBody(activeQ,k)}
      </button>${gsOptEnd(activeQ,k)}`
    )
    .join("");

  document.getElementById("main-view").innerHTML = `
    <div class="exam-protected">
      ${renderPyqHeader()}
      ${sectionStrip}

      <div class="exam-body">
        <div class="card anim-in">
          <div class="q-topbar">
            <div>
              <span class="q-num-badge">${qLabel}</span>
              <span id="pyq-live-q-timer" class="q-num-badge" style="margin-left:6px;">⏱ ${formatClock(spent)}</span>
              ${isSectional ? `<span class="muted" style="margin-left:8px;font-size:12px;">${esc(activeSecName)}</span>` : ""}
            </div>
            <button aria-pressed="${!!isMarked}" class="mark-toggle ${isMarked ? "active" : ""}" onclick="togglePyqMark('${escJs(activeQ.id)}')">
              ${isMarked ? "★ Starred" : "☆ Star"}
            </button>
          </div>
          ${pyqActiveMeta.type!=="full" && activeQ.examTag ? `<div style="margin-bottom:8px;"><span class="badge badge-completed">${esc(activeQ.examTag)}</span></div>` : ""}
          <div class="q-text" data-cbt-fmt="1">${cbtFormatQuestionHtml(activeQ.text)}</div>
          ${gsFigure(activeQ.img)}${gsOptLayout(activeQ,optsHtml)}
          <div class="tap-hint">${isSectional ? "Tip: Tap any section tab above (Maths / Science / Reasoning / GK) to switch." : "Tip: Tap All Qs above to jump directly to any question number."}</div>
        </div>
      </div>

      <div class="exam-footer">
        <button class="btn btn-sm btn-outline" onclick="clearPyqAnswer('${escJs(activeQ.id)}')">Clear</button>
        <button class="btn btn-sm btn-outline" ${isFirst ? "disabled" : ""} onclick="pyqPrevQ()">&larr; Prev</button>
        <div class="exam-footer-right">
          <button class="btn ${isLast ? "btn-success" : "btn-primary"}" style="flex:1;max-width:210px;" onclick="pyqNextQ()">
            ${isLast ? "Review Summary" : "Save & Next"} &rarr;
          </button>
        </div>
      </div>
    </div>`;
}

function switchPyqSection(secIdx) {
  haptic(10);
  pyqRun.secIndices[pyqRun.activeSecIdx] = pyqRun.qIdx;
  if (pyqRun.screenMode === "runner" && secIdx === pyqRun.activeSecIdx) {
    openPyqPaletteDrawer(secIdx);
    return;
  }
  pyqRun.screenMode = "runner";
  pyqRun.activeSecIdx = secIdx;
  const savedIdx = pyqRun.secIndices[secIdx] || 0;
  pyqRun.qIdx = Math.max(0, Math.min(savedIdx, pyqRun.sections[secIdx].questions.length - 1));
  if ((window.scrollY || 0) > 10) window.scrollTo({ top: 0, behavior: "instant" });
  renderPyqExamScreen();
}

function isPyqExamTimeUp() {
  if(cbtNet.pending)return true;
  if (!pyqActiveMeta || !pyqRun || pyqRun._submitting) return true;
  if (getPyqRemainingSec() <= 0) {
    finalizePyqExam(true);
    return true;
  }
  return false;
}

function selectPyqAnswer(qId, opt) {
  if(cbtNet.pending)return;
  if (isPyqExamTimeUp()) return;
  haptic(12);
  if (pyqRun.answers[qId] === opt) delete pyqRun.answers[qId];
  else pyqRun.answers[qId] = opt;
  renderPyqExamScreen();
  if(cbtOffline())cbtSaveExamShieldNow(false);
}

function clearPyqAnswer(qId) {
  if(cbtNet.pending)return;
  if (isPyqExamTimeUp()) return;
  if (pyqRun.answers[qId]) {
    haptic(10);
    delete pyqRun.answers[qId];
    renderPyqExamScreen();
  if(cbtOffline())cbtSaveExamShieldNow(false);
  }
}

function togglePyqMark(qId) {
  if(cbtNet.pending)return;
  if (isPyqExamTimeUp()) return;
  haptic(12);
  if (pyqRun.marked[qId]) delete pyqRun.marked[qId];
  else pyqRun.marked[qId] = true;
  renderPyqExamScreen();
  if(cbtOffline())cbtSaveExamShieldNow(false);
}

function pyqPrevQ() {
  if (pyqRun.screenMode === "filtered") {
    if (pyqRun.filteredIdx > 0) pyqRun.filteredIdx--;
  } else if (pyqRun.qIdx > 0) {
    pyqRun.qIdx--;
  } else if (pyqRun.activeSecIdx > 0) {
    pyqRun.activeSecIdx--;
    pyqRun.qIdx = pyqRun.sections[pyqRun.activeSecIdx].questions.length - 1;
  }
  if ((window.scrollY || 0) > 10) window.scrollTo({ top: 0, behavior: "instant" });
  renderPyqExamScreen();
}

function pyqNextQ() {
  if (pyqRun.screenMode === "filtered") {
    if (pyqRun.filteredIdx < pyqRun.filteredQueue.length - 1) pyqRun.filteredIdx++;
    else pyqRun.screenMode = "summary";
  } else {
    const curLen = pyqRun.sections[pyqRun.activeSecIdx].questions.length;
    if (pyqRun.qIdx < curLen - 1) {
      pyqRun.qIdx++;
    } else if (pyqRun.activeSecIdx < pyqRun.sections.length - 1) {
      pyqRun.activeSecIdx++;
      pyqRun.qIdx = 0;
    } else {
      pyqRun.screenMode = "summary";
    }
  }
  if ((window.scrollY || 0) > 10) window.scrollTo({ top: 0, behavior: "instant" });
  renderPyqExamScreen();
}

function buildPyqFilteredQueue(mode) {
  const list = [];
  let runningOffset = 0;
  pyqRun.sections.forEach((sec, sIdx) => {
    sec.questions.forEach((q, idx) => {
      const globalNum = runningOffset + idx + 1;
      if (mode === "unattempted" && !pyqRun.answers[q.id]) list.push({ secIdx: sIdx, secName: sec.name, qIndex: idx, globalNum, q });
      else if (mode === "marked" && pyqRun.marked[q.id]) list.push({ secIdx: sIdx, secName: sec.name, qIndex: idx, globalNum, q });
    });
    runningOffset += sec.questions.length;
  });
  return list;
}

function openPyqQuickList(mode) {
  pyqRun.filteredMode = mode;
  pyqRun.filteredQueue = buildPyqFilteredQueue(mode);
  pyqRun.screenMode = "list";
  renderPyqExamScreen();
}

function startPyqFilteredReview(mode, startIdx) {
  const list = buildPyqFilteredQueue(mode);
  if (!list.length) return openPyqQuickList(mode);
  pyqRun.filteredMode = mode;
  pyqRun.filteredQueue = list;
  pyqRun.filteredIdx = Math.min(startIdx, list.length - 1);
  pyqRun.screenMode = "filtered";
  renderPyqExamScreen();
}

function openPyqPaletteDrawer(secIdxOverride = null) {
  haptic(10);
  const viewSecIdx = secIdxOverride !== null ? secIdxOverride : pyqRun.activeSecIdx;
  const sec = pyqRun.sections[viewSecIdx] || pyqRun.sections[0];
  const isSectional = pyqRun.sections.length > 1;
  const c = getPyqCounts();

  let sAns = 0, sSkip = 0, sStar = 0, sNotVis = 0;
  sec.questions.forEach((q) => {
    if (pyqRun.answers[q.id]) sAns++;
    else if (pyqRun.visited[q.id]) sSkip++;
    else sNotVis++;
    if (pyqRun.marked[q.id]) sStar++;
  });

  const secTabs = isSectional
    ? `<div class="drawer-friend-tabs">${pyqRun.sections
        .map((s, idx) => {
          const d = s.questions.filter((q) => pyqRun.answers[q.id]).length;
          return `<button class="filter-pill ${idx === viewSecIdx ? "active" : ""}" onclick="openPyqPaletteDrawer(${idx})">${esc(s.name)} (${d}/${s.questions.length})</button>`;
        })
        .join("")}</div>`
    : "";

  const secOffset = getPyqSectionOffset(viewSecIdx);
  const secRangeTag = isSectional ? ` (Q${secOffset + 1}–${secOffset + sec.questions.length})` : "";
  const dots = sec.questions
    .map((q, idx) => {
      const st = getQStatusClass(pyqRun, q.id);
      const isCur = pyqRun.screenMode === "runner" && viewSecIdx === pyqRun.activeSecIdx && idx === pyqRun.qIdx ? "current" : "";
      return `<button class="q-dot ${st} ${isCur}" onclick="jumpPyqQ(${viewSecIdx}, ${idx})">${secOffset + idx + 1}</button>`;
    })
    .join("");

  document.getElementById("palette-content").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <div>
        <h3>${esc(sec.name)}${secRangeTag} — Map</h3>
        <div class="muted" style="font-size:12px;">Tap any number to jump directly to that question</div>
      </div>
      <button class="icon-btn" onclick="closePaletteDrawer()">&times;</button>
    </div>
    ${secTabs}
    <div class="legend-grid">
      <div class="legend-item"><span class="leg-dot" style="background:var(--success)"></span> Answered (${sAns})</div>
      <div class="legend-item"><span class="leg-dot" style="background:var(--danger)"></span> Skipped (${sSkip})</div>
      <div class="legend-item"><span class="leg-dot" style="background:var(--purple)"></span> ★ Starred (${sStar})</div>
      <div class="legend-item"><span class="leg-dot" style="background:#f8fafc;border:1.5px solid #cbd5e1;"></span> Not Visited (${sNotVis})</div>
    </div>
    <div class="palette-grid">${dots}</div>
    <div class="btn-row">
      <button class="btn btn-warn btn-sm" style="flex:1;" onclick="closePaletteDrawer(); openPyqQuickList('unattempted');">Skip (${c.unattempted})</button>
      <button class="btn btn-purple btn-sm" style="flex:1;" onclick="closePaletteDrawer(); openPyqQuickList('marked');">★ Star (${c.marked})</button>
    </div>
    <div class="btn-row">
      <button class="btn btn-primary btn-full" onclick="closePaletteDrawer(); pyqRun.screenMode='summary'; renderPyqExamScreen();">Exam Summary & Submit</button>
      <button class="btn btn-outline btn-full" onclick="exitPyqExamEarly()">Exit Without Submit</button>
    </div>`;

  cbtDialogShow("palette-overlay");
}

function jumpPyqQ(secIdx, qIdx) {
  pyqRun.secIndices[pyqRun.activeSecIdx] = pyqRun.qIdx;
  pyqRun.activeSecIdx = secIdx;
  pyqRun.qIdx = qIdx;
  pyqRun.secIndices[secIdx] = qIdx;
  pyqRun.screenMode = "runner";
  closePaletteDrawer();
  if ((window.scrollY || 0) > 10) window.scrollTo({ top: 0, behavior: "instant" });
  renderPyqExamScreen();
}

function exitPyqExamEarly() { return cbtPaletteExit("pyqExam"); }

async function finalizePyqExam(isAuto) {
  if(cbtExitPrompt?.kind==="pyqExam")cbtDismissExit();
  const session = cbtSession();
  pyqStopTimer();
  if (!pyqActiveMeta || !pyqRun || pyqRun._submitting) return;
  flushPyqQTime(true);
  pyqRun._qTrackId = null;
  pyqRun._qMonoStart = 0;
  if(cbtParkExam("pyq",pyqRun,isAuto))return;
  pyqRun._submitting = true;

  const meta = pyqActiveMeta;
  const marksPerQ = meta.marksPerQ || 1;
  const negMark = meta.negMark || 0;

  let totalQ = 0, attempted = 0, correct = 0, wrong = 0, totalTimeSec = 0;
  const sectionStats = [];

  pyqRun.sections.forEach((sec) => {
    let sTotal = sec.questions.length, sAtt = 0, sCor = 0, sWrg = 0, sTime = 0;
    sec.questions.forEach((q) => {
      const ch = pyqRun.answers[q.id];
      const t = pyqRun.qTimes[q.id] || 0;
      sTime += t;
      if (ch) {
        sAtt++;
        if (ch === q.correct) sCor++;
        else sWrg++;
      }
    });
    const sMax = round2(sTotal * marksPerQ);
    const sDeduct = typeof cbtCalcNegDeduction === "function" ? cbtCalcNegDeduction(sWrg, negMark) : (Math.abs(negMark - 0.33) < 0.005 ? sWrg / 3 : sWrg * negMark);
    const sMarks = round2(sCor * marksPerQ - sDeduct);
    sectionStats.push({
      name: sec.name,
      total: sTotal,
      attempted: sAtt,
      correct: sCor,
      wrong: sWrg,
      skipped: sTotal - sAtt,
      marks: sMarks,
      maxMarks: sMax,
      percent: sMax > 0 ? round2((sMarks / sMax) * 100) : 0,
      accuracy: sAtt > 0 ? Math.round((sCor / sAtt) * 100) : 0,
      timeSec: sTime
    });
    totalQ += sTotal;
    attempted += sAtt;
    correct += sCor;
    wrong += sWrg;
    totalTimeSec += sTime;
  });

  const maxMarks = round2(totalQ * marksPerQ);
  const totDeduct = typeof cbtCalcNegDeduction === "function" ? cbtCalcNegDeduction(wrong, negMark) : (Math.abs(negMark - 0.33) < 0.005 ? wrong / 3 : wrong * negMark);
  const marks = round2(correct * marksPerQ - totDeduct);
  const percent = maxMarks > 0 ? round2((marks / maxMarks) * 100) : 0;
  const accuracy = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;


  // Agar sirf "Retry Wrong Only" mini-practice thi, official record overwrite mat karo!
  if (pyqRun.isWrongRetry) {
    recordDailyPracticeProgress(attempted,"pyq_"+meta.id);
    const retrySnapshot = {
      meta,
      totalQ,
      attempted,
      correct,
      wrong,
      skipped: totalQ - attempted,
      accuracy,
      wrongIds: pyqRun.sections[0].questions
        .filter((q) => pyqRun.answers[q.id] && pyqRun.answers[q.id] !== q.correct)
        .map((q) => q.id)
    };
    stopPyqMode();
    pyqViewActive = true;
    setExamChrome(false);
    haptic(25);
    renderPyqWrongRetrySummary(retrySnapshot);
    return;
  }

  let prev = pyqIndexCache.attempts[meta.id];
  if (!prev && (!pyqIndexCache || pyqIndexCache.uid !== currentUser.id)) {
    try {
      const prevDoc = await fs.collection("personal").doc(currentUser.id).collection("pyqAttempts").doc(meta.id).get();
      if (!cbtValid(session)) return;
      if (prevDoc.exists) {
        prev = prevDoc.data();
        pyqIndexCache.attempts[meta.id] = prev;
      }
    } catch (_) {}
  }
  if (!cbtValid(session)) return;
  const prevHistory = prev && Array.isArray(prev.history) ? prev.history : [];
  const nextHistory = [
    ...prevHistory,
    { startedAt: pyqRun.startedAt, percent, marks, maxMarks, accuracy, correct, wrong, date: Date.now() }
  ];

  let attemptDoc = {
    pyqId: meta.id,
    type: meta.type,
    subject: meta.subject || "",
    examType: meta.examType || "",
    title: meta.title,
    attemptCount: (prev ? prev.attemptCount || 0 : 0) + 1,
    firstPercent: prev && typeof prev.firstPercent === "number" ? prev.firstPercent : percent,
    bestPercent: prev && typeof prev.bestPercent === "number" ? Math.max(prev.bestPercent, percent) : percent,
    lastSubmittedAt: Date.now(),
    history: nextHistory,
    lastAttempt: {
      answerKey:Object.fromEntries(pyqRun.sections.flatMap(s=>s.questions.map(q=>[q.id,q.correct]))),
      bankRevision:meta.revision??null,
      startedAt: pyqRun.startedAt,
      submittedAt: Date.now(),
      answers: pyqRun.answers,
      marked: pyqRun.marked,
      qTimes: pyqRun.qTimes,
      result: {
        totalQ,
        attempted,
        correct,
        wrong,
        skipped: totalQ - attempted,
        marks,
        maxMarks,
        percent,
        accuracy,
        totalTimeSec,
        sectionStats
      }
    }
  };

  let persisted = false;
  setLoading(true, "Saving private PYQ result...");
  try {
    const ref = fs.collection("personal").doc(session.uid).collection("pyqAttempts").doc(meta.id);
    const saved = await cbtPrivateCommit(ref,attemptDoc,"lastAttempt",session);
    if(cbtValid(session))cbtDeliveryAck("pyq");
    persisted = true;
    if (!cbtValid(session)) return;
    attemptDoc = saved.data;
    if (saved.fresh) recordDailyPracticeProgress(attempted,"pyq_"+meta.id);
    pyqIndexCache.attempts[meta.id] = attemptDoc;
    cbtSavePyqIndexSessionCache();
    const targetId = meta.id;
    stopPyqMode();
    setExamChrome(false);
    haptic(25);
    showToast(isAuto ? "Time up! Private PYQ submitted." : "Private PYQ result saved!", "success");
    await openPyqReview(targetId);
  } catch (err) {
    console.error(err);
    if (!cbtValid(session)) return;
    if (persisted) return showToast("Result saved. Reopen PYQ History to retry review.", "warn");
    if (pyqRun) pyqRun._submitting = false;
    if(cbtNet.pending || (pyqRun&&cbtOffline()&&cbtParkExam("pyq",pyqRun,isAuto)))return;
    showToast("Save failed! Check your internet and try again.", "warn");
    if (pyqActiveMeta && pyqRun && getPyqRemainingSec() > 0) {
      startPyqExamTimer();
    }
  } finally {
    setLoading(false);
  }
}

function startPyqWrongRetry(pyqId) {
  const ids = pyqWrongRetryMap[pyqId] || [];
  if (!ids.length) {
    showToast("No wrong questions left to retry!", "success");
    return;
  }
  startPyqExam(pyqId, { wrongOnlyIds: ids });
}

function renderPyqWrongRetrySummary(snap) {
  pyqWrongRetryActiveSnap = snap;
  pyqWrongRetryMap[snap.meta.id] = snap.wrongIds || [];
  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("history");
  cbtSavePyqWrongRetrySnap();
  if (typeof cbtPersistSessionRoute === "function") {
    cbtPersistSessionRoute({ type: "pyqWrongRetry", pyqId: snap.meta.id });
  }
  document.getElementById("main-view").innerHTML = `
    <div class="card hero-result-card anim-in">
      <h3>🔁 Wrong Questions Retry Complete!</h3>
      <div class="hero-sub">${esc(snap.meta.title)} (Official score unchanged)</div>
      <div class="stat-grid-3" style="margin-top:14px;">
        <div class="stat-box"><div class="stat-val">${snap.totalQ}</div><div class="stat-lbl">Retried Qs</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#34d399">${snap.correct}</div><div class="stat-lbl">Now Right</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#fb7185">${snap.wrong}</div><div class="stat-lbl">Still Wrong</div></div>
      </div>
      <div class="btn-row" style="margin-top:14px;">
        ${
          snap.wrongIds.length
            ? `<button class="btn btn-warn btn-full" onclick="startPyqWrongRetry('${escJs(snap.meta.id)}')">🔁 Retry Remaining ${snap.wrongIds.length} Wrong Questions</button>`
            : `<div class="chip ready" style="width:100%;text-align:center;padding:8px;">🔥 Awesome! All previous mistakes cleared 100%!</div>`
        }
        <button class="btn btn-outline btn-full" onclick="openPyqReview('${escJs(snap.meta.id)}')">&larr; Back to Full Analysis</button>
      </div>
    </div>`;
}

/* =========================================================
   5. PYQ RESULT & ANALYSIS (SECTIONAL + TIME-KILLER + RETRY)
========================================================= */
async function openPyqReview(pyqId) {
  const screenOwner=cbtViewToken();
  haptic(10);
  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("history");
  historyFolder = null;
  historySubjectId = null;
  historyInspectUserId = null;
  if (typeof pqReviewQuizId !== "undefined") pqReviewQuizId = null;
  if (typeof pqHistoryViewActive !== "undefined") pqHistoryViewActive = false;
  pyqReadState = null;
  cbtClearPyqWrongRetrySnap();
  const isSlimAtt = Boolean(pyqIndexCache.attempts && pyqIndexCache.attempts[pyqId] && pyqIndexCache.attempts[pyqId]._slim);
  const needIdx = !currentUser || pyqIndexCache.uid !== currentUser.id || isSlimAtt;
  const needLoad = needIdx || !Object.prototype.hasOwnProperty.call(pyqBankCache, pyqId);
  if (needLoad) setLoading(true, "Loading private analysis...");
  try {
    if (needIdx) await loadPyqIndex(isSlimAtt);
    if(!cbtViewValid(screenOwner))return;
    await fetchPyqQuestions(pyqId);
    if(!cbtViewValid(screenOwner))return;
    pyqViewActive = true;
    pyqReviewId = pyqId;
    pyqReviewSectionFilter = "all";
    pyqReviewStatusFilter = "all";
    if ((window.scrollY || 0) > 8) window.scrollTo({ top: 0, behavior: "instant" });
    renderPyqReviewScreen();
  } finally {
    if(needLoad && cbtViewValid(screenOwner))setLoading(false);
  }
}

function openPyqReviewViewer(mode = "solution", statusFilter = "all", jumpQId = null) {
  const meta = pyqIndexCache.metas.find((m) => m.id === pyqReviewId);
  const attDoc = pyqIndexCache.attempts[pyqReviewId];
  const review=cbtVerifyBankRows(pyqBankCache[pyqReviewId]||[],attDoc);
  if(!review.questions||attDoc?._idConflict){gsReviewMismatch57(meta,attDoc);return;}
  const questions = getOrderedPyqQuestions(meta, review.questions);
  if (!meta || !attDoc || !attDoc.lastAttempt || !questions.length) {
    showToast("Could not load questions.", "warn");
    return;
  }

  const att = attDoc.lastAttempt;
  const r = att.result || {};
  const answers = att.answers || {};
  const markedMap = att.marked || {};
  const qTimes = att.qTimes || {};
  const isFull = meta.type === "full" && Array.isArray(r.sectionStats) && r.sectionStats.length > 1;
  const finalFilter = statusFilter === "correct" ? "right" : (statusFilter || "all");
  const isPractice = mode === "practice";

  const items = [];
  questions.forEach((q, idx) => {
    if (!jumpQId && isFull && pyqReviewSectionFilter !== "all" && (q.section || "General") !== pyqReviewSectionFilter) {
      return;
    }
    const chosen = answers[q.id] || null;
    const starKey = `pyq_${meta.id}_${q.id}`;
    const examMarked = Boolean(markedMap[q.id]);
    const isStar = typeof cbtIsQuestionStarred === "function" ? cbtIsQuestionStarred(starKey, examMarked) : examMarked;
    const examStatus = !chosen ? "skipped" : chosen === q.correct ? "right" : "wrong";

    if (finalFilter === "starred") {
      if (!isStar) return;
    } else if (finalFilter !== "all" && finalFilter !== examStatus) {
      return;
    }

    const marksBadgeText = isPractice
      ? (examStatus === "right" ? "✓ Exam: Right" : examStatus === "wrong" ? "✕ Exam: Wrong" : "⏭ Exam: Skip")
      : (examStatus === "right" ? `Right (+${meta.marksPerQ})` : examStatus === "wrong" ? `Wrong (-${meta.negMark})` : "Skipped (0)");

    items.push({
      uidKey: starKey,
      starKey,
      examMarked,
      qId: q.id,
      qNum: idx + 1,
      q,
      examChosen: chosen,
      examStatus,
      isStar,
      timeSec: qTimes[q.id] || 0,
      sourceLabel: meta.type==="full"?esc(q.section||""):q.section ? `<b>${esc(q.section)}</b>${q.examTag ? ` • ${esc(q.examTag)}` : ""}` : (q.examTag ? esc(q.examTag) : ""),
      marksBadgeText,
      leitnerEligible: false
    });
  });

  if (!items.length) {
    showToast("No questions found in this category.", "warn");
    return;
  }

  let startIdx = 0;
  if (jumpQId) {
    const foundIdx = items.findIndex((it) => it.qId === jumpQId);
    if (foundIdx >= 0) startIdx = foundIdx;
  }

  const secPrefix = !jumpQId && isFull && pyqReviewSectionFilter !== "all" ? `${pyqReviewSectionFilter} • ` : "";

  if (typeof cbtOpenUniversalViewer === "function") {
    cbtOpenUniversalViewer({
      source: "pyq",
      title: `${secPrefix}${meta.title}`,
      mode: isPractice ? "practice" : "solution",
      initialStatusFilter: finalFilter,
      itemsAlreadyFiltered: true,
      preserveOrigChips: true,
      showFinishSummary: false,
      startIdx,
      items,
      onBack: () => {
        renderPyqReviewScreen();
        window.scrollTo({ top: 0, behavior: "instant" });
      }
    });
  }
}

function renderPyqReviewScreen() {
  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("history");
  const meta = pyqIndexCache.metas.find((m) => m.id === pyqReviewId);
  const attDoc = pyqIndexCache.attempts[pyqReviewId];
  const review=cbtVerifyBankRows(pyqBankCache[pyqReviewId]||[],attDoc);
  if(!review.questions||attDoc?._idConflict){gsReviewMismatch57(meta,attDoc);return;}
  const questions = getOrderedPyqQuestions(meta, review.questions);

  if (!meta || !attDoc || !attDoc.lastAttempt || !attDoc.lastAttempt.result) {
    return switchTab("history");
  }

  const att = attDoc.lastAttempt;
  const r = att.result;
  const answers = att.answers || {};
  const markedMap = att.marked || {};
  const qTimes = att.qTimes || {};

  const isFull = meta.type === "full" && Array.isArray(r.sectionStats) && r.sectionStats.length > 1;
  const backAction =
    meta.type === "full"
      ? `openPyqFullMocksView('${escJs(meta.examType || "all")}')`
      : `openPyqSubjectView('${escJs(meta.subject)}')`;

  const wrongIds = questions
    .filter((q) => answers[q.id] && answers[q.id] !== q.correct)
    .map((q) => q.id);
  pyqWrongRetryMap[meta.id] = wrongIds;

  // Time-Killer Questions (Slowest Wrong or Skipped with >= 15s) — tappable direct jump!
  const timeKillers = questions
    .map((q, idx) => {
      const ch = answers[q.id] || null;
      const status = !ch ? "skipped" : ch === q.correct ? "correct" : "wrong";
      return { q, idx, status, sec: qTimes[q.id] || 0 };
    })
    .filter((x) => x.status !== "correct" && x.sec >= 15)
    .sort((a, b) => b.sec - a.sec)
    .slice(0, 4);

  const timeKillerHtml = timeKillers.length
    ? `<div class="card anim-in" style="border-color:#fecdd3;background:#fffafb;">
         <div class="section-title" style="margin-top:0;color:#be123c;">🐢 Time-Killer Alert</div>
         ${timeKillers
           .map(
             (tk) => `
             <div class="solver-row solver-wrong-row" style="margin-bottom:6px;cursor:pointer;" onclick="openPyqReviewViewer('solution', 'all', '${escJs(tk.q.id)}')">
               <div style="min-width:0;flex:1;">
                 <div style="font-size:12px;font-weight:800;color:#be123c;">
                   Q${tk.idx + 1}${tk.q.section ? ` (${esc(tk.q.section)})` : ""} • ${tk.status === "wrong" ? "Wrong" : "Skipped"} ↗
                 </div>
                 <div class="muted" style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${gsMathText(tk.q.text)}</div>
               </div>
               <span class="q-meta-pill" style="background:#ffe4e6;color:#be123c;border-color:#fda4af;flex-shrink:0;">⏱ ${formatQTime(tk.sec)}</span>
             </div>`
           )
           .join("")}
       </div>`
    : "";

  // Active stats (Overall or Selected Section)
  let viewStats = {
    label: `Attempts: ${Number(attDoc.attemptCount)||1} • 1st: ${attDoc.firstPercent??"—"} • ${attDoc.bestPercent==null?"Latest":"Best"}: ${gsScore57(attDoc)==null?"—":gsScore57(attDoc)+"%"}`,
    scopePill: `${r.totalQ} Qs`,
    totalQ: r.totalQ,
    attempted: r.attempted,
    correct: r.correct,
    wrong: r.wrong,
    skipped: r.skipped,
    marks: r.marks,
    maxMarks: r.maxMarks,
    percent: r.percent,
    accuracy: r.accuracy,
    timeSec: r.totalTimeSec || 0
  };

  if (isFull && pyqReviewSectionFilter !== "all") {
    const foundSec = r.sectionStats.find((s) => s.name === pyqReviewSectionFilter);
    if (foundSec) {
      viewStats = {
        label: `Section: ${foundSec.name} • ⏱ ${formatQTime(foundSec.timeSec)}`,
        scopePill: `${foundSec.name} • ${foundSec.total} Qs`,
        totalQ: foundSec.total,
        attempted: foundSec.attempted,
        correct: foundSec.correct,
        wrong: foundSec.wrong,
        skipped: foundSec.skipped,
        marks: foundSec.marks,
        maxMarks: foundSec.maxMarks,
        percent: foundSec.percent,
        accuracy: foundSec.accuracy,
        timeSec: foundSec.timeSec
      };
    }
  }

  const scopeStarCount = questions.filter((q) => {
    if (isFull && pyqReviewSectionFilter !== "all" && (q.section || "General") !== pyqReviewSectionFilter) return false;
    const sk = `pyq_${meta.id}_${q.id}`;
    return typeof cbtIsQuestionStarred === "function" ? cbtIsQuestionStarred(sk, markedMap[q.id]) : Boolean(markedMap[q.id]);
  }).length;

  const avgSec = viewStats.totalQ > 0 && viewStats.timeSec > 0 ? Math.round(viewStats.timeSec / viewStats.totalQ) : 0;
  const clampedPct = Math.max(0, Math.min(100, viewStats.percent));
  const ringC = 213.63;
  const ringOffset = ringC - (ringC * clampedPct) / 100;

  const sectionBreakdownHtml = isFull
    ? `<div class="section-title">Section-Wise Score & Time</div>
       <div class="result-switcher">
         <button class="filter-pill ${pyqReviewSectionFilter === "all" ? "active" : ""}" onclick="pyqReviewSectionFilter='all'; renderPyqReviewScreen();">Overall (${r.totalQ})</button>
         ${r.sectionStats
           .map((s) => `<button class="filter-pill ${pyqReviewSectionFilter === s.name ? "active" : ""}" onclick="pyqReviewSectionFilter='${escJs(s.name)}'; renderPyqReviewScreen();">${esc(s.name)} (${s.correct}/${s.total})</button>`)
           .join("")}
       </div>
       ${(() => {
         let secOff = 0;
         return r.sectionStats
           .map((s) => {
             const startN = secOff + 1;
             const endN = secOff + (s.total || 0);
             secOff = endN;
             const activeCls = pyqReviewSectionFilter === s.name ? "active-author" : "";
             return `
               <div class="breakdown-card ${activeCls}" onclick="pyqReviewSectionFilter='${escJs(s.name)}'; renderPyqReviewScreen();">
                 <div>
                   <strong>${esc(s.name)}</strong> <span class="muted" style="font-size:11.5px;">(Q${startN}–${endN}) • ⏱ ${formatQTime(s.timeSec)}</span>
                   <div class="muted" style="font-size:12px;">
                     Right: <b style="color:var(--success)">${s.correct}</b> • Wrong: <b style="color:var(--danger)">${s.wrong}</b> • Skip: <b style="color:var(--warn)">${s.skipped}</b> • Acc: <b>${s.accuracy}%</b>
                   </div>
                 </div>
                 <div style="text-align:right;flex-shrink:0;">
                   <div style="font-weight:800;color:var(--primary);">${s.marks}/${s.maxMarks}</div>
                   <div style="font-size:11px;color:var(--muted);font-weight:700;">${s.percent}%</div>
                 </div>
               </div>`;
           })
           .join("");
       })()}`
    : "";

  document.getElementById("main-view").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
      <button type="button" class="btn btn-sm btn-outline" onclick="cbtUiBackOr(() => { ${backAction}; })">&larr; Back</button>
      <button type="button" class="btn btn-sm btn-outline" onclick="openPyqReadMode('${escJs(meta.id)}')">📖 Read</button>
    </div>

    <div class="card hero-result-card anim-in">
      <div class="hero-top">
        <div>
          <h3 style="font-size:17px;">${esc(meta.title)}</h3>
          <div class="hero-sub">🔒 Private PYQ • ${esc(meta.type === "full" ? meta.examType : meta.subject)}</div>
          <div class="scope-pill">${esc(viewStats.label)}</div>
        </div>
        <div class="score-ring-wrap">
          <svg class="score-ring-svg" viewBox="0 0 84 84">
            <defs>
              <linearGradient id="ringGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#38bdf8" />
                <stop offset="50%" stop-color="#818cf8" />
                <stop offset="100%" stop-color="#34d399" />
              </linearGradient>
            </defs>
            <circle class="ring-bg" cx="42" cy="42" r="34"></circle>
            <circle class="ring-fg" cx="42" cy="42" r="34" stroke-dasharray="${ringC}" stroke-dashoffset="${ringOffset}"></circle>
          </svg>
          <div class="ring-text">
            <span class="ring-pct">${viewStats.percent}%</span>
            <span class="ring-lbl">Score</span>
          </div>
        </div>
      </div>

      <div class="stat-grid-3">
        <div class="stat-box"><div class="stat-val" style="color:#a5b4fc">${viewStats.marks}/${viewStats.maxMarks}</div><div class="stat-lbl">Marks</div></div>
        <div class="stat-box"><div class="stat-val">${viewStats.attempted}/${viewStats.totalQ}</div><div class="stat-lbl">Attempted</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#38bdf8">${viewStats.accuracy}%</div><div class="stat-lbl">Accuracy</div></div>
        <div class="stat-box clickable" onclick="openPyqReviewViewer('solution', 'all')"><div class="stat-val">${viewStats.totalQ}</div><div class="stat-lbl">Total Qs ↗</div></div>
        <div class="stat-box clickable" onclick="openPyqReviewViewer('solution', 'right')"><div class="stat-val" style="color:#34d399">${viewStats.correct}</div><div class="stat-lbl">Right ↗</div></div>
        <div class="stat-box clickable" onclick="openPyqReviewViewer('solution', 'wrong')"><div class="stat-val" style="color:#fb7185">${viewStats.wrong}</div><div class="stat-lbl">Wrong ↗</div></div>
        <div class="stat-box clickable" onclick="openPyqReviewViewer('solution', 'skipped')"><div class="stat-val" style="color:#fbbf24">${viewStats.skipped}</div><div class="stat-lbl">Skipped ↗</div></div>
        <div class="stat-box clickable" onclick="openPyqReviewViewer('solution', 'starred')"><div class="stat-val" style="color:#c084fc">★ ${scopeStarCount}</div><div class="stat-lbl">Starred ↗</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#e2e8f0">${avgSec ? formatQTime(avgSec) : "--"}</div><div class="stat-lbl">Avg Time/Q</div></div>
      </div>
    </div>

    <div class="card uv-action-panel anim-in">
      <div class="uv-panel-head">
        <strong>Review & Practice Modes</strong>
        <span class="cat-mini-pill" style="background:var(--primary-soft);color:var(--primary);">${esc(viewStats.scopePill)}</span>
      </div>
      <div class="uv-mode-grid-2">
        <button type="button" class="btn btn-primary" onclick="openPyqReviewViewer('solution', 'all')">
          👁 View Solutions
        </button>
        <button type="button" class="btn btn-purple" onclick="openPyqReviewViewer('practice', 'all')">
          🎯 Practice Again
        </button>
      </div>
      <button type="button" class="btn btn-success btn-full" style="margin-top:8px;" onclick="startPyqExam('${escJs(meta.id)}')">
        🔄 Fresh Exam (Timer ON • New Score)
      </button>
      ${
        wrongIds.length
          ? `<button type="button" class="btn btn-warn btn-sm btn-full" style="margin-top:7px;" onclick="startPyqWrongRetry('${escJs(meta.id)}')">
               🔁 Retry Wrong Only (${wrongIds.length} Qs)
             </button>`
          : ""
      }
    </div>

    ${sectionBreakdownHtml}
    ${timeKillerHtml}
  `;
}

/* =========================================================
   6. QUICK READ MODE (BINA TIMER FAST REVISION)
========================================================= */
async function openPyqReadMode(pyqId) {
  const screenOwner=cbtViewToken();
  haptic(10);
  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("history");
  historyFolder = null;
  historySubjectId = null;
  historyInspectUserId = null;
  if (typeof pqHistoryViewActive !== "undefined") pqHistoryViewActive = false;
  cbtClearPyqWrongRetrySnap();
  const needLoad =
    !currentUser ||
    pyqIndexCache.uid !== currentUser.id ||
    !Object.prototype.hasOwnProperty.call(pyqBankCache, pyqId);
  if (needLoad) setLoading(true, "Loading Read Mode...");
  try {
    if (!currentUser || pyqIndexCache.uid !== currentUser.id) await loadPyqIndex(false);
    if(!cbtViewValid(screenOwner))return;
    const meta = pyqIndexCache.metas.find((m) => m.id === pyqId);
    const qs = await fetchPyqQuestions(pyqId);
    if(!cbtViewValid(screenOwner))return;
    if (!meta || !qs.length) {
      showToast("Could not load questions.", "warn");
      return;
    }
    pyqViewActive = true;
    pyqReadState = { meta, questions: qs, showAnswers: true, secFilter: "all" };
    if ((window.scrollY || 0) > 8) window.scrollTo({ top: 0, behavior: "instant" });
    renderPyqReadMode();
  } finally {
    if(needLoad && cbtViewValid(screenOwner))setLoading(false);
  }
}

function renderPyqReadMode() {
  if (!pyqReadState) return switchTab("history");
  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("history");
  const { meta, questions, showAnswers, secFilter } = pyqReadState;
  const backAction =
    meta.type === "full"
      ? `openPyqFullMocksView('${escJs(meta.examType || "all")}')`
      : `openPyqSubjectView('${escJs(meta.subject)}')`;

  const orderedQs = getOrderedPyqQuestions(meta, questions);
  const secs = meta.isMixed ? [] : Array.from(new Set(orderedQs.map((q) => q.section).filter(Boolean)));
  const indexedQs = orderedQs.map((q, idx) => ({ q, globalNum: idx + 1 }));
  const filtered = indexedQs.filter(({ q }) => secFilter === "all" || meta.isMixed || q.section === secFilter);

  const secBar = secs.length > 1
    ? `<div class="result-switcher">
         <button class="filter-pill ${secFilter === "all" ? "active" : ""}" onclick="pyqReadState.secFilter='all'; renderPyqReadMode();">All (${orderedQs.length})</button>
         ${secs.map((s) => `<button class="filter-pill ${secFilter === s ? "active" : ""}" onclick="pyqReadState.secFilter='${escJs(s)}'; renderPyqReadMode();">${esc(s)}</button>`).join("")}
       </div>`
    : "";

  const cards = filtered
    .map(
      ({ q, globalNum }) => `
      <div class="card perf-card" style="padding:14px;">
        <div class="card-header" style="margin-bottom:6px;">
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <span class="q-num-badge">Q${globalNum}</span>
            ${!meta.isMixed && q.section ? `<span class="badge badge-completed">${esc(q.section)}</span>` : ""}
            ${meta.type!=="full" && q.examTag ? `<span class="badge badge-completed">${esc(q.examTag)}</span>` : ""}
          </div>
        </div>
        <div class="q-text" data-cbt-fmt="1" style="font-size:14.5px;margin-bottom:8px;">${cbtFormatQuestionHtml(q.text)}</div>
        ${gsFigure(q.img,"Question",true)}
        ${q.optionImages?gsReadOptions(q,showAnswers):""}
        ${
          showAnswers
            ? `<div class="vault-ans-box" style="margin-top:4px;">
                 <div><b>✓ Answer (${q.correct}):</b> ${gsMathText(q.options[q.correct])}</div>
                 ${q.explanation ? `<div class="cbt-vault-exp-wrap">${typeof cbtFormatExpHtml === "function" ? cbtFormatExpHtml(q.explanation) : `<b>💡 Exam Notes:</b> ${gsMathText(q.explanation)}`}</div>` : ""}
               </div>`
            : q.optionImages ? "" : `<div class="meta-row" style="margin:0;">
                 <span><b>A:</b> ${gsMathText(q.options.A)}</span>
                 <span><b>B:</b> ${gsMathText(q.options.B)}</span>
                 <span><b>C:</b> ${gsMathText(q.options.C)}</span>
                 <span><b>D:</b> ${gsMathText(q.options.D)}</span>
               </div>`
        }
      </div>`
    )
    .join("");

  document.getElementById("main-view").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
      <button class="btn btn-sm btn-outline" onclick="cbtUiBackOr(() => { ${backAction}; })">&larr; Back</button>
      <div style="display:flex;gap:6px;">
        <button class="btn btn-sm ${showAnswers ? "btn-primary" : "btn-outline"}" onclick="pyqReadState.showAnswers=!pyqReadState.showAnswers; renderPyqReadMode();">
          ${showAnswers ? "👁 Hide Ans" : "👁 Show Ans"}
        </button>
        <button class="btn btn-sm btn-success" onclick="startPyqExam('${escJs(meta.id)}')">▶ Start Exam</button>
      </div>
    </div>

    <div class="card anim-in" style="padding:14px;">
      <h3>📖 ${esc(meta.title)}</h3>
      <div class="muted" style="font-size:12px;">Quick Read Revision Mode • ${filtered.length} Questions</div>
    </div>

    ${secBar}
    ${cards}
  `;
}

/* =========================================================
   8. MY STATS WIDGET (DAILY STREAK + PYQ READINESS)
========================================================= */
function renderPyqStatsWidget(containerId) {
  const el = document.getElementById(containerId);
  if (!el || !currentUser) return;

  const token=cbtViewToken();
  const paintWidget = () => {
    if(!cbtViewValid(token)||document.getElementById(containerId)!==el)return;
    const box = document.getElementById(containerId);
    if (!box || !currentUser) return;
    const daily = getDailyPracticeStats();
    const attList = gsActiveAttempts();
    const fullAtts = attList.filter((a) => a.type === "full");
    const chapAtts = attList.filter((a) => a.type === "chapter");

    const goalPct = Math.min(100, Math.round((daily.todaySolved / 50) * 100));

    // Exam-wise full mock readiness
    const examReadiness = Object.create(null);
    fullAtts.forEach((a) => {
      const k = a.examType || "Other";
      const best=gsScore57(a);if(best==null)return;
      if (!examReadiness[k]) examReadiness[k] = { count: 0, bestSum: 0 };
      if(a.bestPercent==null)examReadiness[k].legacy=true;
      examReadiness[k].count++;
      examReadiness[k].bestSum += best;
    });

    const readinessPills = Object.entries(examReadiness)
      .map(([k, v]) => {
        const avg = Math.round(v.bestSum / v.count);
        return `<span class="chip ready" style="cursor:pointer;" onclick="openPyqFullMocksView('${escJs(k)}')">${esc(k)}: ${avg}% ${v.legacy?"Avg":"Best avg"} (${v.count})</span>`;
      })
      .join("");

    box.innerHTML = `
      <div class="card" style="background:linear-gradient(135deg,#fffbeb,#fff);border-color:#fde68a;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
          <div>
            <strong class="gs57-goal" style="font-size:14px;color:#92400e;">🔥 Daily PYQ & Practice Goal</strong>
            <div class="muted" style="font-size:12px;">Solved Today: <b>${daily.todaySolved} / 50 Qs</b> • Streak: <b>${daily.streak} ${daily.streak === 1 ? "Day" : "Days"}</b></div>
          </div>
          <button class="btn btn-sm btn-warn" onclick="openPyqFullMocksView('all')">Practice &rarr;</button>
        </div>
        <div class="mastery-bar-track" style="height:8px;background:#fef3c7;">
          <div class="mastery-bar-fill" style="width:${goalPct}%;background:linear-gradient(90deg,#f59e0b,#ea580c);"></div>
        </div>
        <div class="meta-row" style="margin:9px 0 0;">
          <span>📚 PYQ Chapters Done: <b>${chapAtts.length}</b></span>
          <span>🎯 Full Mocks Done: <b>${fullAtts.length}</b></span>
        </div>
        ${readinessPills ? `<div class="status-chips" style="margin:8px 0 0;">${readinessPills}</div>` : ""}
      </div>`;
  };

  const hasWarmPyq = typeof pyqIndexCache !== "undefined" && pyqIndexCache && pyqIndexCache.uid === currentUser.id;
  const hasWarmSync =
    typeof cbtCloudSyncLoad !== "function" ||
    (typeof cbtCloudSync !== "undefined" && cbtCloudSync && cbtCloudSync.loaded && cbtCloudSync.uid === currentUser.id);

  // Cache warm hone par 0ms synchronous paint — zero layout shift / zero jhatka!
  if (hasWarmPyq) {
    paintWidget();
  }

  if (!hasWarmPyq || !hasWarmSync) {
    Promise.all([
      hasWarmPyq ? Promise.resolve() : loadPyqIndex(false),
      hasWarmSync ? Promise.resolve() : cbtCloudSyncLoad(false)
    ]).then(() => {
      paintWidget();
    });
  }
}

// The only deletion authority is an explicit, committed retirement marker.
// A missing document, incomplete query or offline snapshot is never enough.
function gsRetired57(){
 const shelf=gsShelf57();
 return shelf.retired??=new Map();
}
function gsMarker57(kind,id){
 return kind==='group'?id:kind+'_'+id;
}
function gsPublished57(rows,snap,kind){
 if(!currentUser)return rows;
 const verified=!!snap?.metadata&&!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites;
 const visible=[];
 for(const m of rows){
   if(m?.retired57===kind && m.status==='deleted'){
     if(verified)gsRemember57(kind,m.id);
   }else visible.push(m);
 }
 return visible;
}
function gsRemember57(kind,id){
 const x=gsShelf57(),base=gsMarker57(kind,id);
 if(gsRetired57().has(base))return;
 gsRetired57().set(base,{kind,id});
 if(kind==='pyq'||kind==='group')gsDropVault59(base);
 x.memo=null;x.requested.delete(base);x.errors.delete(id);x.missing.delete(base);
 if(kind==='pyq'){
   delete pyqBankLoadPromises[id];
   delete pyqBankCache[id];delete pyqBankCacheMetaTs[id];x.lru.delete(id);
   cbtBankRevisions.delete(id);statsBankStates.delete(id);
   if(pyqIndexCache.uid===currentUser.id && pyqIndexCache.attempts[id]){
     gsPurgeOwn57(id);
     delete pyqIndexCache.attempts[id];
   }
 }else if(kind==='group'&&examSubjectId!==id){
   for(const bucket of ['attempts','attemptStatuses','sets','setStatuses']){
     for(const key of Object.keys(db[bucket]||{})){
       if(db[bucket][key]?.subjectId===id || db.users.some(u=>key===id+'_'+u.id))delete db[bucket][key];
     }
   }
 }
 const owner=cbtSession();
 if(!x.cleanTimer)x.cleanTimer=setTimeout(()=>{x.cleanTimer=null;if(cbtValid(owner))gsCleanProgress57();},100);
}
function gsPurgeOwn57(id){
 const x=gsShelf57(),owner=cbtSession();
 if(!gsRetired57().has('pyq_'+id)||!cbtValid(owner))return;
 const running=x.purging??=new Set(); if(running.has(id))return;
 running.add(id);
 gsRead57(()=>fs.runTransaction(async tx=>{
   const marker=await tx.get(fs.collection('pyqMeta').doc(id));
   const r=marker.exists&&marker.data();
   if(!cbtValid(owner)||r?.retired57!=='pyq'||r.status!=='deleted')return;
   const ref=fs.collection('personal').doc(owner.uid).collection('pyqAttempts').doc(id);
   const doc=await tx.get(ref);
   if(!cbtValid(owner)||!doc.exists)return;
   const a=doc.data();
   if((a.pyqId&&a.pyqId!==id)||(a.lastSubmittedAt||0)>r.removedAt)return;
   tx.delete(ref);
 }),()=>cbtValid(owner)).catch(()=>{if(cbtValid(owner))showToast('A deleted result will be cleaned on the next sync.','warn')}).finally(()=>running.delete(id));
}
function gsCleanProgress57(){
 if(!currentUser||!cbtCloudSync.loaded||cbtCloudSync.uid!==currentUser.id||!gsRetired57().size)return;
 const d=cbtCloudSyncGet(), patch={},b=structuredClone(d.blitz||{}),days={...d.daily};
 const byBase=new Map(gsRetired57()),active=new Set([
   ...pyqIndexCache.metas.map(m=>'pyq_'+m.id),
   ...db.subjects.map(m=>m.id),...((pqCache?.list||[]).map(m=>'pq_'+m.id))
 ]);
 for(const k of byBase.keys())active.delete(k);
 function removed(key){
   for(let i=key.lastIndexOf('_');i>0;i=key.lastIndexOf('_',i-1)){
     const prefix=key.slice(0,i);
     if(active.has(prefix))return false;
     if(byBase.has(prefix))return true;
   }
   return false;
 }
 for(const key of ['stars','leitner']){
   const entries=Object.keys(d[key]||{}).filter(removed);
   if(entries.length){
     patch[key]={...d[key]};
     for(const k of entries)delete patch[key][k];
   }
 }
 let dirty=false;
 for(const key of Object.keys(b.history||{})){
   if(removed(key.replace(/^grp_/,''))){delete b.history[key];dirty=true;}
 }
 for(const [base,m] of byBase){
   const tag=m.kind==='group'?'grp_'+m.id:base;
   if(b.chapCounts&&Object.hasOwn(b.chapCounts,tag)){delete b.chapCounts[tag];dirty=true;}
   const credits=b.byTest57?.[base];
   if(credits){
     for(const [day,count] of Object.entries(credits)){
       if(days[day])days[day]=Math.max(0,days[day]-count);
       if(days[day]===0)delete days[day];
     }
     delete b.byTest57[base];dirty=true;patch.daily=days;
   }
 }
 if(dirty)patch.blitz=b;
 if(Object.keys(patch).length)cbtCloudSyncSave(patch,true);
}
async function gsDeletePaper57(id){
 const owner=cbtSession(),m=pyqIndexCache.metas.find(r=>r.id===id);
 if(!cbtValid(owner)||currentUser.role!=='admin'||!m||pyqRun?.sections&&pyqActiveMeta?.id===id)throw Error('Cannot delete');
 const ref=fs.collection('pyqMeta').doc(id),bank=fs.collection('pyqBank').doc(id);
 await fs.runTransaction(async tx=>{
   const snap=await tx.get(ref), data=snap.exists&&snap.data();
   if(!cbtValid(owner)||!data||data.retired57||(data.revision??data.updatedAt)!==(m.revision??m.updatedAt)||data.title!==m.title)throw Error('Test changed');
   const now=Date.now();
   tx.delete(bank);
   tx.set(ref,{retired57:'pyq',status:'deleted',createdAt:now,removedAt:now,updatedAt:now});
 });
 if(!cbtValid(owner))return;
 gsRemember57('pyq',id);
 pyqIndexCache.metas=pyqIndexCache.metas.filter(m=>m.id!==id);
 if(gsVerifiedCatalog?.uid===owner.uid)gsRecordCatalog(gsVerifiedCatalog.metas.filter(m=>m.id!==id),{metadata:{fromCache:false}});
 cbtSavePyqIndexSessionCache();gsCleanProgress57();
}
async function gsDeleteGroup57(id){
 const owner=cbtSession(),s=db.subjects.find(t=>t.id===id);
 if(!cbtValid(owner)||currentUser.role!=='admin'||s?.status!=='completed'||examSubjectId||cbtNet.pending)return;
 if(!confirm(`Delete completed test “${s.title}” and its sets, scores and ranking for all members? This cannot be undone.`))return;
 setLoading(true,'Checking saved records…');
 try{
   const ref=fs.collection('subjects').doc(id), refs=new Map(),buckets=['sets','setStatus','attempts','attemptStatus'];
   for(const name of buckets){
     const snap=await fs.collection(name).where('subjectId','==',id).get({source:'server'});
     if(!cbtValid(owner)||snap.metadata.fromCache)throw Error('Server unavailable');
     for(const d of snap.docs){
       if(d.data().subjectId!==id||!d.id.startsWith(id+'_'))throw Error('Unexpected record');
       refs.set(d.ref.path,d.ref);
     }
   }
   if(refs.size>400)throw Error('Large group needs review');
   if(!cbtValid(owner)||!confirm(`Final check · ${s.title}\n${refs.size} associated records. Remove this test permanently?`))return;
   await fs.runTransaction(async tx=>{
     const head=await tx.get(ref),cur=head.exists&&head.data();
     if(!cur||cur.status!=='completed'||cur.updatedAt!==s.updatedAt||cur.title!==s.title)throw Error('Test changed');
     for(const r of refs.values()){
       const found=await tx.get(r);
       if(!found.exists||found.data().subjectId!==id)throw Error('Record changed');
     }
     if(!cbtValid(owner))throw Error('Session changed');
     for(const r of refs.values())tx.delete(r);
     const now=Date.now();
     tx.set(ref,{status:'deleted',archived:true,retired57:'group',removedAt:now,updatedAt:now,createdAt:now});
   });
   if(!cbtValid(owner))return;
   gsRemember57('group',id);db.subjects=db.subjects.filter(t=>t.id!==id);
   gsCleanProgress57();saveCoreCache();showToast('Completed test removed.','success');
   if(activeTab==='history')renderHistoryTab();
 }catch(_){if(cbtValid(owner))showToast('Delete not confirmed. Sync and check your permissions.','warn');}
 finally{if(cbtValid(owner))setLoading(false);}
}



function gsCredits57(items,answers){
 const counts=Object.create(null);
 for(const v of items||[]){
   if(!answers?.[v.uidKey||v.qKey||v.id])continue;
   const base=v.subId||v.chapKey?.replace(/^grp_/,'');
   if(base)counts[base]=(counts[base]||0)+1;
 }
 return counts;
}

function gsScore57(a){
  const r=a?.lastAttempt?.result;
  const n=a?.bestPercent??r?.percent??(r?.maxMarks>0&&r?.marks!=null?Math.round(r.marks*100/r.maxMarks):null);
  return n!=null&&Number.isFinite(Number(n))?Number(n):null;
}
