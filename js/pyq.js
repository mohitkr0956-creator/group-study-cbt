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
let pyqStudioVisibleLimit = 25;
let pyqDraftSaveTimer = null;
let pyqAuditState = null;
const CBT_PYQ_STUDIO_DRAFT_KEY = "cbt_pyq_studio_draft_v1";

/* =========================================================
   HELPERS & DAILY STREAK
========================================================= */
function escJs(str = "") {
  return String(str)
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/"/g, "&quot;");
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
  pyqIndexCache = { uid: "", metas: [], attempts: {} };
  try { sessionStorage.removeItem("cbt_pyq_idx_sess_v1"); } catch (_) {}
  pyqBankCache = {};
  pyqReviewId = null;
  pyqCurrentSubject = null;
}

function getTodayDateKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function recordDailyPracticeProgress(solvedCount) {
  if (!currentUser || !solvedCount || solvedCount <= 0) return;
  const syncData = typeof cbtCloudSyncGet === "function" ? cbtCloudSyncGet() : null;
  const data = syncData && syncData.daily && typeof syncData.daily === "object" ? { ...syncData.daily } : {};
  const today = getTodayDateKey();
  data[today] = (Number(data[today]) || 0) + solvedCount;
  // Keep last 45 days only
  const keys = Object.keys(data).sort();
  if (keys.length > 45) {
    keys.slice(0, keys.length - 45).forEach((k) => delete data[k]);
  }
  if (typeof cbtCloudSyncSave === "function") {
    cbtCloudSyncSave({ daily: data }, true);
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
    sessionStorage.setItem(
      CBT_PYQ_IDX_SESS_KEY,
      JSON.stringify({ uid: currentUser.id, savedAt: Date.now(), metas: pyqIndexCache.metas, attempts: pyqIndexCache.attempts })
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
    pyqIndexCache = { uid: obj.uid, metas: obj.metas, attempts: obj.attempts || {} };
    return true;
  } catch (_) {
    return false;
  }
}

let pyqIndexLoadPromise = null;
let pyqBankLoadPromises = {};

async function loadPyqIndex(force = false) {
  if (!currentUser) return pyqIndexCache;
  if (!force && pyqIndexCache.uid === currentUser.id) return pyqIndexCache;
  if (!force && pyqIndexLoadPromise) return pyqIndexLoadPromise;

  const uidSnap = currentUser.id;
  const req = (async () => {
    try {
      const [metaSnap, attSnap] = await Promise.all([
        fs.collection("pyqMeta").orderBy("createdAt", "asc").get(),
        fs.collection("personal").doc(uidSnap).collection("pyqAttempts").get()
      ]);

      const metas = metaSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const attempts = {};
      attSnap.forEach((d) => { attempts[d.id] = d.data(); });

      if (currentUser && currentUser.id === uidSnap) {
        pyqIndexCache = { uid: uidSnap, metas, attempts };
        cbtSavePyqIndexSessionCache();
      }
      return pyqIndexCache;
    } catch (err) {
      console.error("PYQ index load error:", err);
      return pyqIndexCache;
    } finally {
      if (pyqIndexLoadPromise === req) pyqIndexLoadPromise = null;
    }
  })();

  pyqIndexLoadPromise = req;
  return req;
}

async function fetchPyqQuestions(pyqId, force = false) {
  if (!force && Object.prototype.hasOwnProperty.call(pyqBankCache, pyqId)) return pyqBankCache[pyqId];
  if (!force && pyqBankLoadPromises[pyqId]) return pyqBankLoadPromises[pyqId];

  const req = (async () => {
    try {
      const doc = await fs.collection("pyqBank").doc(pyqId).get();
      if (!doc.exists) {
        pyqBankCache[pyqId] = [];
        return [];
      }
      const qs = Array.isArray(doc.data().questions) ? doc.data().questions : [];
      pyqBankCache[pyqId] = qs;
      return qs;
    } finally {
      delete pyqBankLoadPromises[pyqId];
    }
  })();

  pyqBankLoadPromises[pyqId] = req;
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
  if (pyqIndexCache.uid === currentUser.id) {
    const idx = pyqIndexCache.metas.findIndex((m) => m.id === metaObj.id);
    if (idx !== -1) pyqIndexCache.metas[idx] = metaObj;
    else pyqIndexCache.metas.push(metaObj);
    cbtSavePyqIndexSessionCache();
  }
}

async function deletePyqFromCloud(pyqId) {
  const batch = fs.batch();
  batch.delete(fs.collection("pyqMeta").doc(pyqId));
  batch.delete(fs.collection("pyqBank").doc(pyqId));
  await batch.commit();

  delete pyqBankCache[pyqId];
  if (pyqIndexCache.uid === currentUser.id) {
    pyqIndexCache.metas = pyqIndexCache.metas.filter((m) => m.id !== pyqId);
    cbtSavePyqIndexSessionCache();
  }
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

function hydrateAllTestsPyqSections() {
  if (!currentUser) return;
  loadPyqIndex(false).then(() => {
    if (activeTab !== "history" || historyFolder || historySubjectId || pyqViewActive) return;
    const fullBox = document.getElementById("alltests-pyq-full-slot");
    const subBox = document.getElementById("alltests-pyq-subjects-slot");
    if (fullBox) fullBox.innerHTML = buildPyqFullMocksHubHtml();
    if (subBox) subBox.innerHTML = buildPyqSubjectsHubHtml();
  });
}

function renderAllTestsPyqSlotsHtml() {
  const isLoaded = pyqIndexCache.uid === currentUser.id;
  if (!isLoaded) hydrateAllTestsPyqSections();

  return `
    <div id="alltests-pyq-full-slot">${isLoaded ? buildPyqFullMocksHubHtml() : buildPyqFullMocksHubHtml(true)}</div>
    <div class="section-title">
      <span>📚 Subject-Wise PYQ Bank</span>
      ${currentUser && currentUser.role === "admin" ? `<button class="btn btn-sm btn-outline" onclick="openPyqUploadStudio('chapter')">+ Upload PYQ</button>` : `<span class="muted" style="font-size:11.5px;font-weight:700;">🔒 Private • Unlimited</span>`}
    </div>
    <div id="alltests-pyq-subjects-slot">${isLoaded ? buildPyqSubjectsHubHtml() : buildPyqSubjectsHubHtml(true)}</div>
  `;
}

function buildPyqFullMocksHubHtml(loading = false) {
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
        <span class="pyq-chip-cnt">${cnt}</span>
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
                  ? "NTPC, Group D, SSC, GD, CPO Full Sets loading..."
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
  const chapters = pyqIndexCache.uid === currentUser.id
    ? pyqIndexCache.metas.filter((m) => m.type === "chapter")
    : [];

  return `
    <div class="folder-grid">
      ${PYQ_SUBJECT_LIST.map((meta) => {
        const list = chapters.filter((m) => m.subject === meta.key);
        const totalQs = list.reduce((s, x) => s + (x.totalQ || 0), 0);
        const done = list.filter((m) => Boolean(pyqIndexCache.attempts[m.id])).length;

        return `
          <div class="folder-card anim-in ${list.length === 0 ? "folder-empty" : ""}" onclick="openPyqSubjectView('${escJs(meta.key)}')">
            <div class="folder-card-top">
              <span class="folder-icon" style="background:${meta.bg};color:${meta.color};">${meta.icon}</span>
              <span class="folder-count-pill">${loading ? "..." : list.length}</span>
            </div>
            <div class="folder-name">${esc(meta.key)}</div>
            <div class="folder-sub">
              ${
                loading
                  ? "Syncing..."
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
  pyqCurrentSubject = null;
  pyqReviewId = null;
  pyqViewActive = true;
  pyqCurrentFullFilter = examFilter || "all";

  const needLoad = force || !currentUser || pyqIndexCache.uid !== currentUser.id;
  if (needLoad) setLoading(true, "Loading PYQ Full Mocks...");
  try {
    if (needLoad) await loadPyqIndex(force);
    renderPyqFullMocksList();
  } finally {
    if (needLoad) setLoading(false);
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
       <button type="button" class="btn btn-success btn-full" onclick="closeModal(); startPyqExam('${meta.id}')">
         ▶ Start Exam (Timer ON)
       </button>
       <button type="button" class="btn btn-outline btn-full" onclick="closeModal(); openPyqReadMode('${meta.id}')">
         📖 Quick Read (View Answers)
       </button>
     </div>`
  );
}

function renderPyqFullMocksList() {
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

  const cardsHtml = filtered.length
    ? filtered
        .map((m) => {
          const eg = getExamGroupMeta(m.examType);
          const att = pyqIndexCache.attempts[m.id];
          const r = att && att.lastAttempt && att.lastAttempt.result ? att.lastAttempt.result : null;
          const cardTap = att ? `openPyqReview('${m.id}')` : `openPyqUnattemptedModal('${m.id}')`;

          const secChips = m.isMixed
            ? `<span class="pyq-sec-chip pyq-sec-mixed">🔀 Mixed (${m.totalQ || 0} Qs)</span>`
            : (m.sectionsMeta || [])
                .map((s) => `<span class="pyq-sec-chip">${esc(s.name)}: <b>${s.count}</b></span>`)
                .join("");

          const rightCol = att
            ? `<div style="text-align:right;flex-shrink:0;line-height:1.15;">
                 <div style="font-size:15.5px;font-weight:800;color:var(--primary);">${att.bestPercent}%</div>
                 <div class="muted" style="font-size:10.5px;font-weight:700;">Best • ${att.attemptCount || 1} Att</div>
               </div>`
            : `<span class="badge badge-draft" style="flex-shrink:0;">Start &rarr;</span>`;

          const adminIcons = isAdmin
            ? `<div class="pyq-admin-inline">
                 <button type="button" class="pyq-icon-btn" title="Edit Set" aria-label="Edit Set" onclick="event.stopPropagation(); openPyqUploadStudio('full', '${m.id}')">✏️</button>
                 <button type="button" class="pyq-icon-btn pyq-icon-del" title="Delete Set" aria-label="Delete Set" onclick="event.stopPropagation(); confirmDeletePyq('${m.id}', 'full')">🗑️</button>
               </div>`
            : "";

          const metaRight = r
            ? `<span>✓ <b style="color:var(--success)">${r.correct}</b> • ✕ <b style="color:var(--danger)">${r.wrong}</b> • Skip: ${r.skipped}</span>`
            : `<span>+${m.marksPerQ} / -${m.negMark}</span>`;

          return `
            <div class="card card-interactive perf-card pyq-clean-card" onclick="${cardTap}">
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

    <div class="result-switcher">${filterPills}</div>
    ${cardsHtml}
  `;
}

/* =========================================================
   3. SUBJECT-WISE CHAPTER PYQ BROWSER
========================================================= */
async function openPyqSubjectView(subjectKey, force = false) {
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
  pyqReviewId = null;
  pyqViewActive = true;
  pyqCurrentSubject = subjectKey;
  pyqChapterExamTagFilter = "all";

  const needLoad = force || !currentUser || pyqIndexCache.uid !== currentUser.id;
  if (needLoad) setLoading(true, `Loading ${subjectKey} PYQs...`);
  try {
    if (needLoad) await loadPyqIndex(force);
    renderPyqSubjectChapterList();
  } finally {
    if (needLoad) setLoading(false);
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

  const listHtml = filtered.length
    ? filtered
        .map((m) => {
          const att = pyqIndexCache.attempts[m.id];
          const r = att && att.lastAttempt && att.lastAttempt.result ? att.lastAttempt.result : null;
          const cardTap = att ? `openPyqReview('${m.id}')` : `openPyqUnattemptedModal('${m.id}')`;

          const rightCol = att
            ? `<div style="text-align:right;flex-shrink:0;line-height:1.15;">
                 <div style="font-size:15.5px;font-weight:800;color:var(--primary);">${att.bestPercent}%</div>
                 <div class="muted" style="font-size:10.5px;font-weight:700;">Best • ${att.attemptCount || 1} Att</div>
               </div>`
            : `<span class="badge badge-draft" style="flex-shrink:0;">Start &rarr;</span>`;

          const adminIcons = isAdmin
            ? `<div class="pyq-admin-inline">
                 <button type="button" class="pyq-icon-btn" title="Edit Chapter" aria-label="Edit Chapter" onclick="event.stopPropagation(); openPyqUploadStudio('chapter', '${m.id}')">✏️</button>
                 <button type="button" class="pyq-icon-btn pyq-icon-del" title="Delete Chapter" aria-label="Delete Chapter" onclick="event.stopPropagation(); confirmDeletePyq('${m.id}', 'chapter')">🗑️</button>
               </div>`
            : "";

          const statsRow = r
            ? `<div class="meta-row pyq-card-meta">
                 <span>✓ <b style="color:var(--success)">${r.correct}</b> • ✕ <b style="color:var(--danger)">${r.wrong}</b> • Skip: ${r.skipped}</span>
               </div>`
            : "";

          return `
            <div class="card card-interactive perf-card pyq-clean-card" onclick="${cardTap}">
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
    ${listHtml}
  `;
}

async function confirmDeletePyq(pyqId, type) {
  if (!currentUser || currentUser.role !== "admin") return;
  if (!confirm("Permanently delete this PYQ chapter/set?")) return;
  setLoading(true, "Deleting PYQ...");
  try {
    await deletePyqFromCloud(pyqId);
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
async function startPyqExam(pyqId, opts = {}) {
  const instantPack = typeof cbtReadActiveExamPack === "function" ? cbtReadActiveExamPack("pyq", pyqId) : null;
  let meta =
    (instantPack && instantPack.meta) ||
    (currentUser && pyqIndexCache.uid === currentUser.id ? pyqIndexCache.metas.find((m) => m.id === pyqId) : null);
  let allQs =
    (instantPack && Array.isArray(instantPack.questions) && instantPack.questions.length ? instantPack.questions : null) ||
    (Object.prototype.hasOwnProperty.call(pyqBankCache, pyqId) ? pyqBankCache[pyqId] : null);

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
      if (!meta && metaDocRes && metaDocRes.exists) {
        meta = { id: metaDocRes.id, ...metaDocRes.data() };
      }
      allQs = fetchedQs || [];
    }
    if (!meta || !allQs.length) {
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

    if (typeof cbtAnchorExamClock === "function") {
      cbtAnchorExamClock(`pyq_${meta.id}`, pyqRun, 0);
    }

    haptic(15);
    setExamChrome(true);
    renderPyqExamScreen();
    startPyqExamTimer();
  } catch (err) {
    console.error(err);
    showToast("Could not load PYQ exam.", "warn");
  } finally {
    if (needLoad) setLoading(false);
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
      el.textContent = formatClock(left);
      el.classList.toggle("low", left <= 60);
    }
    if (pyqRun.screenMode === "runner" || pyqRun.screenMode === "filtered") {
      const curQ =
        pyqRun.screenMode === "filtered"
          ? pyqRun.filteredQueue[pyqRun.filteredIdx] && pyqRun.filteredQueue[pyqRun.filteredIdx].q
          : pyqRun.sections[pyqRun.activeSecIdx].questions[pyqRun.qIdx];
      if (curQ) {
        pyqRun.qTimes[curQ.id] = (pyqRun.qTimes[curQ.id] || 0) + 1;
        const qEl = document.getElementById("pyq-live-q-timer");
        if (qEl) qEl.textContent = `⏱ ${formatClock(pyqRun.qTimes[curQ.id])}`;
      }
    }
  }, 1000);
}

function renderPyqHeader() {
  const left = getPyqRemainingSec();
  const c = getPyqCounts();
  const pct = c.total > 0 ? Math.round((c.answered / c.total) * 100) : 0;
  const tag = pyqRun.isWrongRetry ? "🔁 Wrong Retry • " : "🔒 ";

  return `
    <div class="exam-header">
      <div class="exam-title-wrap">
        <div class="exam-sub-name">${tag}${esc(pyqActiveMeta.title)}</div>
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
                <div class="q-list-preview">${esc(item.q.text)}</div>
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
      <button class="option-btn ${selected === k ? "selected" : ""}" onclick="selectPyqAnswer('${activeQ.id}', '${k}')">
        <span class="opt-key">${k}</span>
        <span class="opt-text">${esc(activeQ.options[k])}</span>
      </button>`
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
            <button class="mark-toggle ${isMarked ? "active" : ""}" onclick="togglePyqMark('${activeQ.id}')">
              ${isMarked ? "★ Starred" : "☆ Star"}
            </button>
          </div>
          ${activeQ.examTag ? `<div style="margin-bottom:8px;"><span class="badge badge-completed">${esc(activeQ.examTag)}</span></div>` : ""}
          <div class="q-text">${esc(activeQ.text)}</div>
          ${optsHtml}
          <div class="tap-hint">${isSectional ? "Tip: Tap any section tab above (Maths / Science / Reasoning / GK) to switch." : "Tip: Tap All Qs above to jump directly to any question number."}</div>
        </div>
      </div>

      <div class="exam-footer">
        <button class="btn btn-sm btn-outline" onclick="clearPyqAnswer('${activeQ.id}')">Clear</button>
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
  if (!pyqActiveMeta || !pyqRun || pyqRun._submitting) return true;
  if (getPyqRemainingSec() <= 0) {
    finalizePyqExam(true);
    return true;
  }
  return false;
}

function selectPyqAnswer(qId, opt) {
  if (isPyqExamTimeUp()) return;
  haptic(12);
  if (pyqRun.answers[qId] === opt) delete pyqRun.answers[qId];
  else pyqRun.answers[qId] = opt;
  renderPyqExamScreen();
}

function clearPyqAnswer(qId) {
  if (isPyqExamTimeUp()) return;
  if (pyqRun.answers[qId]) {
    haptic(10);
    delete pyqRun.answers[qId];
    renderPyqExamScreen();
  }
}

function togglePyqMark(qId) {
  if (isPyqExamTimeUp()) return;
  haptic(12);
  if (pyqRun.marked[qId]) delete pyqRun.marked[qId];
  else pyqRun.marked[qId] = true;
  renderPyqExamScreen();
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
      <button class="btn btn-outline btn-full" onclick="closePaletteDrawer(); exitPyqExamEarly();">Exit Without Submit</button>
    </div>`;

  document.getElementById("palette-overlay").classList.remove("hidden");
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

function exitPyqExamEarly() {
  if (!confirm("Exit exam without submitting?")) return;
  const meta = pyqActiveMeta;
  stopPyqMode();
  setExamChrome(false);
  if (meta && meta.type === "full") openPyqFullMocksView(meta.examType);
  else if (meta && meta.subject) openPyqSubjectView(meta.subject);
  else switchTab("history");
}

async function finalizePyqExam(isAuto) {
  pyqStopTimer();
  if (!pyqActiveMeta || !pyqRun || pyqRun._submitting) return;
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
    const sMarks = round2(sCor * marksPerQ - sWrg * negMark);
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
  const marks = round2(correct * marksPerQ - wrong * negMark);
  const percent = maxMarks > 0 ? round2((marks / maxMarks) * 100) : 0;
  const accuracy = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;

  recordDailyPracticeProgress(attempted);

  // Agar sirf "Retry Wrong Only" mini-practice thi, official record overwrite mat karo!
  if (pyqRun.isWrongRetry) {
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
      if (prevDoc.exists) {
        prev = prevDoc.data();
        pyqIndexCache.attempts[meta.id] = prev;
      }
    } catch (_) {}
  }
  const prevHistory = prev && Array.isArray(prev.history) ? prev.history : [];
  const nextHistory = [
    ...prevHistory.slice(-9),
    { percent, marks, maxMarks, accuracy, correct, wrong, date: Date.now() }
  ];

  const attemptDoc = {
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

  setLoading(true, "Saving private PYQ result...");
  try {
    await fs
      .collection("personal")
      .doc(currentUser.id)
      .collection("pyqAttempts")
      .doc(meta.id)
      .set(attemptDoc);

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
    if (pyqRun) pyqRun._submitting = false;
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
  pyqWrongRetryMap[snap.meta.id] = snap.wrongIds || [];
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
            ? `<button class="btn btn-warn btn-full" onclick="startPyqWrongRetry('${snap.meta.id}')">🔁 Retry Remaining ${snap.wrongIds.length} Wrong Questions</button>`
            : `<div class="chip ready" style="width:100%;text-align:center;padding:8px;">🔥 Awesome! All previous mistakes cleared 100%!</div>`
        }
        <button class="btn btn-outline btn-full" onclick="openPyqReview('${snap.meta.id}')">&larr; Back to Full Analysis</button>
      </div>
    </div>`;
}

/* =========================================================
   5. PYQ RESULT & ANALYSIS (SECTIONAL + TIME-KILLER + RETRY)
========================================================= */
async function openPyqReview(pyqId) {
  haptic(10);
  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("history");
  historyFolder = null;
  historySubjectId = null;
  historyInspectUserId = null;
  if (typeof pqReviewQuizId !== "undefined") pqReviewQuizId = null;
  const needLoad =
    !currentUser ||
    pyqIndexCache.uid !== currentUser.id ||
    !Object.prototype.hasOwnProperty.call(pyqBankCache, pyqId);
  if (needLoad) setLoading(true, "Loading private analysis...");
  try {
    if (!currentUser || pyqIndexCache.uid !== currentUser.id) await loadPyqIndex(false);
    await fetchPyqQuestions(pyqId);
    pyqViewActive = true;
    pyqReviewId = pyqId;
    pyqReviewSectionFilter = "all";
    pyqReviewStatusFilter = "all";
    if ((window.scrollY || 0) > 8) window.scrollTo({ top: 0, behavior: "instant" });
    renderPyqReviewScreen();
  } finally {
    if (needLoad) setLoading(false);
  }
}

function openPyqReviewViewer(mode = "solution", statusFilter = "all", jumpQId = null) {
  const meta = pyqIndexCache.metas.find((m) => m.id === pyqReviewId);
  const attDoc = pyqIndexCache.attempts[pyqReviewId];
  const questions = getOrderedPyqQuestions(meta, pyqBankCache[pyqReviewId] || []);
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
      sourceLabel: q.section ? `<b>${esc(q.section)}</b>${q.examTag ? ` • ${esc(q.examTag)}` : ""}` : (q.examTag ? esc(q.examTag) : ""),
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
  const questions = getOrderedPyqQuestions(meta, pyqBankCache[pyqReviewId] || []);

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
                 <div class="muted" style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(tk.q.text)}</div>
               </div>
               <span class="q-meta-pill" style="background:#ffe4e6;color:#be123c;border-color:#fda4af;flex-shrink:0;">⏱ ${formatQTime(tk.sec)}</span>
             </div>`
           )
           .join("")}
       </div>`
    : "";

  // Active stats (Overall or Selected Section)
  let viewStats = {
    label: `Attempts: ${attDoc.attemptCount} • 1st: ${attDoc.firstPercent}% → Best: ${attDoc.bestPercent}%`,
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
      <button type="button" class="btn btn-sm btn-outline" onclick="${backAction}">&larr; Back</button>
      <button type="button" class="btn btn-sm btn-outline" onclick="openPyqReadMode('${meta.id}')">📖 Read</button>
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
      <button type="button" class="btn btn-success btn-full" style="margin-top:8px;" onclick="startPyqExam('${meta.id}')">
        🔄 Fresh Exam (Timer ON • New Score)
      </button>
      ${
        wrongIds.length
          ? `<button type="button" class="btn btn-warn btn-sm btn-full" style="margin-top:7px;" onclick="startPyqWrongRetry('${meta.id}')">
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
  haptic(10);
  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("history");
  historyFolder = null;
  historySubjectId = null;
  historyInspectUserId = null;
  const needLoad =
    !currentUser ||
    pyqIndexCache.uid !== currentUser.id ||
    !Object.prototype.hasOwnProperty.call(pyqBankCache, pyqId);
  if (needLoad) setLoading(true, "Loading Read Mode...");
  try {
    if (!currentUser || pyqIndexCache.uid !== currentUser.id) await loadPyqIndex(false);
    const meta = pyqIndexCache.metas.find((m) => m.id === pyqId);
    const qs = await fetchPyqQuestions(pyqId);
    if (!meta || !qs.length) {
      showToast("Could not load questions.", "warn");
      return;
    }
    pyqViewActive = true;
    pyqReadState = { meta, questions: qs, showAnswers: true, secFilter: "all" };
    if ((window.scrollY || 0) > 8) window.scrollTo({ top: 0, behavior: "instant" });
    renderPyqReadMode();
  } finally {
    if (needLoad) setLoading(false);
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
            ${q.examTag ? `<span class="badge badge-completed">${esc(q.examTag)}</span>` : ""}
          </div>
        </div>
        <div class="q-text" style="font-size:14.5px;margin-bottom:8px;">${esc(q.text)}</div>
        ${
          showAnswers
            ? `<div class="vault-ans-box" style="margin-top:4px;">
                 <div><b>✓ Answer (${q.correct}):</b> ${esc(q.options[q.correct])}</div>
                 ${q.explanation ? `<div class="cbt-vault-exp-wrap">${typeof cbtFormatExpHtml === "function" ? cbtFormatExpHtml(q.explanation) : `<b>💡 Exam Notes:</b> ${esc(q.explanation)}`}</div>` : ""}
               </div>`
            : `<div class="meta-row" style="margin:0;">
                 <span><b>A:</b> ${esc(q.options.A)}</span>
                 <span><b>B:</b> ${esc(q.options.B)}</span>
                 <span><b>C:</b> ${esc(q.options.C)}</span>
                 <span><b>D:</b> ${esc(q.options.D)}</span>
               </div>`
        }
      </div>`
    )
    .join("");

  document.getElementById("main-view").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
      <button class="btn btn-sm btn-outline" onclick="${backAction}">&larr; Back</button>
      <div style="display:flex;gap:6px;">
        <button class="btn btn-sm ${showAnswers ? "btn-primary" : "btn-outline"}" onclick="pyqReadState.showAnswers=!pyqReadState.showAnswers; renderPyqReadMode();">
          ${showAnswers ? "👁 Hide Ans" : "👁 Show Ans"}
        </button>
        <button class="btn btn-sm btn-success" onclick="startPyqExam('${meta.id}')">▶ Start Exam</button>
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
   7. ADMIN PYQ UPLOAD STUDIO (JSON FILE + BULK + AI + MANUAL)
========================================================= */
function savePyqStudioDraft(immediate = false) {
  if (!currentUser || !pyqStudio || pyqStudio.isEdit) return;
  const writeNow = () => {
    if (pyqDraftSaveTimer) {
      clearTimeout(pyqDraftSaveTimer);
      pyqDraftSaveTimer = null;
    }
    if (!currentUser || !pyqStudio || pyqStudio.isEdit) return;
    try {
      localStorage.setItem(
        CBT_PYQ_STUDIO_DRAFT_KEY,
        JSON.stringify({
          uid: currentUser.id,
          savedAt: Date.now(),
          studio: pyqStudio,
          bulkQueue: pyqBulkQueue
        })
      );
    } catch (_) {}
  };
  if (immediate) {
    writeNow();
  } else {
    if (pyqDraftSaveTimer) clearTimeout(pyqDraftSaveTimer);
    pyqDraftSaveTimer = setTimeout(writeNow, 650);
  }
}

window.addEventListener("pagehide", () => { if (pyqDraftSaveTimer) savePyqStudioDraft(true); });
document.addEventListener("visibilitychange", () => { if (document.hidden && pyqDraftSaveTimer) savePyqStudioDraft(true); });

function loadPyqStudioDraft() {
  if (!currentUser) return null;
  try {
    const raw = localStorage.getItem(CBT_PYQ_STUDIO_DRAFT_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || obj.uid !== currentUser.id || !obj.studio) return null;
    if (Date.now() - (obj.savedAt || 0) > 12 * 60 * 60 * 1000) {
      localStorage.removeItem(CBT_PYQ_STUDIO_DRAFT_KEY);
      return null;
    }
    return obj;
  } catch (_) {
    return null;
  }
}

function clearPyqStudioDraft() {
  if (pyqDraftSaveTimer) { clearTimeout(pyqDraftSaveTimer); pyqDraftSaveTimer = null; }
  try { localStorage.removeItem(CBT_PYQ_STUDIO_DRAFT_KEY); } catch (_) {}
}

function getAutoSplitPartCount(qCount, enabled, isFull) {
  if (isFull || !enabled || qCount < 60) return 1;
  return Math.ceil(qCount / 50);
}

function splitQuestionsIntoParts(title, questions, enabled, isFull) {
  if (isFull || !enabled || questions.length < 60) {
    return [{ title, questions }];
  }
  const parts = [];
  const totalParts = Math.ceil(questions.length / 50);
  for (let i = 0; i < totalParts; i++) {
    const chunk = questions.slice(i * 50, (i + 1) * 50);
    if (chunk.length) {
      parts.push({
        title: `${title} - Part ${i + 1}`,
        questions: chunk
      });
    }
  }
  return parts;
}

async function openPyqUploadStudio(type = "chapter", editId = null, presetSubject = null) {
  if (!currentUser || currentUser.role !== "admin") {
    showToast("Only Admin can upload PYQs.", "warn");
    return;
  }

  stopAllTimers();
  pyqStopTimer();
  setExamChrome(false);
  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab(editId || presetSubject || activeTab === "history" ? "history" : "create");
  pyqViewActive = true;
  pyqStudioFiles = [];
  pyqBulkQueue = [];
  pyqStudioVisibleLimit = 25;

  if (editId) {
    setLoading(true, "Loading PYQ for editing...");
    try {
      await loadPyqIndex(false);
      const meta = pyqIndexCache.metas.find((m) => m.id === editId);
      const qs = await fetchPyqQuestions(editId, true);
      if (!meta) {
        showToast("PYQ not found.", "warn");
        return;
      }
      const isMixedEdit = Boolean(meta.isMixed || (meta.type === "full" && (!meta.sectionsMeta || meta.sectionsMeta.length === 0)));
      const sections =
        meta.type === "full" && meta.sectionsMeta && meta.sectionsMeta.length
          ? meta.sectionsMeta.map((s) => s.name)
          : getExamGroupMeta(meta.examType || "").defaultSections.slice();

      pyqStudio = {
        id: meta.id,
        isEdit: true,
        type: meta.type,
        fullPattern: isMixedEdit ? "mixed" : "sectional",
        subject: meta.subject || "Polity",
        examType: meta.examType || "",
        title: meta.title || "",
        examTag: meta.examTag || "",
        timeMin: meta.timeMin || (meta.type === "full" ? 90 : 20),
        marksPerQ: meta.marksPerQ || 1,
        negMark: meta.negMark !== undefined ? meta.negMark : 0.33,
        autoSplit: false,
        sections,
        activeSection: sections[0] || "General",
        inputTab: "json",
        aiMode: "extract",
        aiCount: 25,
        aiLang: "Hindi",
        aiLevel: "ssc",
        aiModelPref: "smart",
        expLang: "Hindi",
        expModelPref: "smart",
        expMode: "audit_and_exp",
        questions: qs.map((q) => ({ ...q }))
      };
    } finally {
      setLoading(false);
    }
  } else {
    const isFull = type === "full";
    const defSecs = ["Maths", "Science", "Reasoning", "General Knowledge"];

    // Agar mobile minimize hone ke baad wapas aaye hain to saved draft turant restore karo
    const draft = loadPyqStudioDraft();
    const canRestoreDraft =
      draft &&
      draft.studio &&
      draft.studio.type === (isFull ? "full" : "chapter") &&
      (!presetSubject || draft.studio.subject === presetSubject);

    if (canRestoreDraft) {
      pyqStudio = draft.studio;
      if (typeof pyqStudio.autoSplit === "undefined") pyqStudio.autoSplit = !isFull;
      if (!pyqStudio.fullPattern) pyqStudio.fullPattern = "sectional";
      pyqBulkQueue = Array.isArray(draft.bulkQueue) ? draft.bulkQueue : [];
      if (pyqStudio.questions.length || pyqBulkQueue.length || pyqStudio.title) {
        showToast("⚡ Your Studio draft has been restored!", "success");
      }
    } else {
      pyqStudio = {
        id: uid("pyq"),
        isEdit: false,
        type: isFull ? "full" : "chapter",
        fullPattern: "sectional", // 'sectional' | 'mixed'
        subject: presetSubject || "Polity",
        examType: "",
        title: "",
        examTag: isFull ? "" : "NTPC / SSC PYQ",
        timeMin: isFull ? 90 : 20,
        marksPerQ: 1,
        negMark: isFull ? 0.33 : 0.25,
        autoSplit: !isFull,
        sections: defSecs,
        activeSection: defSecs[0],
        inputTab: "json", // 'json' | 'bulk' | 'ai' | 'manual'
        aiMode: "extract",
        aiCount: 25,
        aiLang: "Hindi",
        aiLevel: "ssc",
        aiModelPref: "smart",
        expLang: "Hindi",
        expModelPref: "smart",
        expMode: "audit_and_exp",
        questions: []
      };
    }
  }

  window.scrollTo({ top: 0, behavior: "instant" });
  renderPyqUploadStudio();
}

function syncPyqStudioFormFields() {
  if (!pyqStudio) return;
  const g = (id) => document.getElementById(id);
  if (g("ps-title")) pyqStudio.title = g("ps-title").value.trim();
  if (g("ps-exam-tag")) pyqStudio.examTag = g("ps-exam-tag").value.trim();
  if (g("ps-subject")) pyqStudio.subject = g("ps-subject").value;
  if (g("ps-exam-type")) pyqStudio.examType = g("ps-exam-type").value.trim();
  if (g("ps-time")) pyqStudio.timeMin = Math.max(1, parseInt(g("ps-time").value, 10) || 20);
  if (g("ps-marks")) pyqStudio.marksPerQ = parseFloat(g("ps-marks").value) || 1;
  if (g("ps-neg")) pyqStudio.negMark = parseFloat(g("ps-neg").value) || 0;
  if (g("ps-ai-count")) pyqStudio.aiCount = parseInt(g("ps-ai-count").value, 10) || 25;
  if (g("ps-ai-lang")) pyqStudio.aiLang = g("ps-ai-lang").value;
  if (g("ps-ai-level")) pyqStudio.aiLevel = g("ps-ai-level").value;
  if (g("ps-ai-model-pref")) pyqStudio.aiModelPref = g("ps-ai-model-pref").value || "smart";
  if (g("ps-exp-lang")) pyqStudio.expLang = g("ps-exp-lang").value;
  if (g("ps-exp-model-pref")) pyqStudio.expModelPref = g("ps-exp-model-pref").value || "smart";
  if (g("ps-exp-mode")) pyqStudio.expMode = g("ps-exp-mode").value || "audit_and_exp";
  if (g("ps-auto-split")) pyqStudio.autoSplit = Boolean(g("ps-auto-split").checked);
  savePyqStudioDraft();
}

function switchPyqStudioType(newType) {
  syncPyqStudioFormFields();
  pyqStudio.type = newType;
  pyqBulkQueue = [];
  if (newType === "full") {
    pyqStudio.timeMin = 90;
    pyqStudio.negMark = 0.33;
    pyqStudio.autoSplit = false;
    if (!pyqStudio.fullPattern) pyqStudio.fullPattern = "sectional";
    if (!pyqStudio.sections || !pyqStudio.sections.length) {
      pyqStudio.sections = ["Maths", "Science", "Reasoning", "General Knowledge"];
    }
    pyqStudio.activeSection = pyqStudio.sections[0];
  } else {
    pyqStudio.timeMin = 20;
    pyqStudio.negMark = 0.25;
    pyqStudio.autoSplit = true;
  }
  savePyqStudioDraft();
  renderPyqUploadStudio();
}

function setPyqFullPattern(pattern) {
  haptic(8);
  syncPyqStudioFormFields();
  pyqStudio.fullPattern = pattern === "mixed" ? "mixed" : "sectional";
  if (pyqStudio.fullPattern === "sectional" && (!pyqStudio.sections || !pyqStudio.sections.length)) {
    pyqStudio.sections = ["Maths", "Science", "Reasoning", "General Knowledge"];
    pyqStudio.activeSection = pyqStudio.sections[0];
  }
  savePyqStudioDraft();
  renderPyqUploadStudio();
}

function applyCustomPyqSections() {
  syncPyqStudioFormFields();
  const inp = document.getElementById("ps-custom-secs");
  if (!inp) return;
  const list = inp.value
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  if (!list.length) {
    showToast("Enter at least 1 section name.", "warn");
    return;
  }
  pyqStudio.sections = Array.from(new Set(list));
  if (!pyqStudio.sections.includes(pyqStudio.activeSection)) {
    pyqStudio.activeSection = pyqStudio.sections[0];
  }
  showToast(`Sections set: ${pyqStudio.sections.join(", ")}`, "success");
  renderPyqUploadStudio();
}

function renderPyqUploadStudio() {
  if (!pyqStudio) return switchTab("create");
  const isFull = pyqStudio.type === "full";
  const isMixedFull = isFull && pyqStudio.fullPattern === "mixed";
  const isSectionalFull = isFull && !isMixedFull;

  const secSelectorHtml = isFull
    ? `<div class="card anim-in" style="padding:13px;">
         <div style="font-size:12.5px;font-weight:800;margin-bottom:7px;">Select Full Mock Pattern</div>
         <div class="mode-toggle-grid" style="margin-bottom:${isMixedFull ? "8px" : "10px"};">
           <button type="button" class="mode-toggle-btn ${!isMixedFull ? "active" : ""}" onclick="setPyqFullPattern('sectional')">
             <div class="mode-toggle-title">📑 Section-Wise</div>
             <div class="mode-toggle-sub">Separate tabs for Maths, GK, Reasoning</div>
           </button>
           <button type="button" class="mode-toggle-btn ${isMixedFull ? "active" : ""}" onclick="setPyqFullPattern('mixed')">
             <div class="mode-toggle-title">🔀 Mixed Paper</div>
             <div class="mode-toggle-sub">Single continuous set (NTPC Grad, etc.)</div>
           </button>
         </div>
         ${
           isMixedFull
             ? `<div class="muted" style="font-size:12px;background:var(--primary-soft);color:var(--primary);padding:8px 10px;border-radius:10px;font-weight:600;">
                  🔀 Mixed Paper ON: All questions will upload as one continuous set (Q1 to last) without section splits.
                </div>`
             : `<div style="font-size:12px;font-weight:800;margin-bottom:6px;">Select Active Section (New Qs will be added here)</div>
                <div class="filter-bar" style="margin:0 0 8px;">
                  ${pyqStudio.sections
                    .map((s) => {
                      const cnt = pyqStudio.questions.filter((q) => (q.section || pyqStudio.sections[0]) === s).length;
                      return `<button type="button" class="filter-pill ${pyqStudio.activeSection === s ? "active" : ""}" onclick="syncPyqStudioFormFields(); pyqStudio.activeSection='${escJs(s)}'; renderPyqUploadStudio();">${esc(s)} (${cnt})</button>`;
                    })
                    .join("")}
                </div>
                <div style="display:flex;gap:6px;">
                  <input type="text" id="ps-custom-secs" style="font-size:12.5px;padding:7px 10px;" value="${esc(pyqStudio.sections.join(", "))}" placeholder="Maths, Science, Reasoning, GK" />
                  <button type="button" class="btn btn-sm btn-outline" onclick="applyCustomPyqSections()">Set</button>
                </div>`
         }
       </div>`
    : "";

  const tabHtml = `
    <div class="filter-bar" style="margin-bottom:10px;">
      <button type="button" class="filter-pill ${pyqStudio.inputTab === "json" ? "active" : ""}" onclick="syncPyqStudioFormFields(); pyqStudio.inputTab='json'; renderPyqUploadStudio();">📁 JSON Upload</button>
      <button type="button" class="filter-pill ${pyqStudio.inputTab === "bulk" ? "active" : ""}" onclick="syncPyqStudioFormFields(); pyqStudio.inputTab='bulk'; renderPyqUploadStudio();">📋 Bulk Paste</button>
      <button type="button" class="filter-pill ${pyqStudio.inputTab === "ai" ? "active" : ""}" onclick="syncPyqStudioFormFields(); pyqStudio.inputTab='ai'; renderPyqUploadStudio();">📸 Photo → AI</button>
      <button type="button" class="filter-pill ${pyqStudio.inputTab === "manual" ? "active" : ""}" onclick="syncPyqStudioFormFields(); pyqStudio.inputTab='manual'; renderPyqUploadStudio();">✍️ Manual</button>
    </div>`;

  let uploaderBody = "";
  if (pyqStudio.inputTab === "json") {
    const bulkQueueHtml =
      !isFull && pyqBulkQueue.length > 0
        ? (() => {
            let totalChaptersOut = 0;
            let totalQsOut = 0;
            const rows = pyqBulkQueue
              .map((item, idx) => {
                const pCnt = getAutoSplitPartCount(item.questions.length, pyqStudio.autoSplit, false);
                totalChaptersOut += pCnt;
                totalQsOut += item.questions.length;
                return `
                  <div class="solver-row" style="margin-bottom:6px;background:#fff;">
                    <div style="min-width:0;flex:1;">
                      <div style="font-size:12.5px;font-weight:800;color:var(--navy);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                        ${idx + 1}. ${esc(item.title)}
                      </div>
                      <div class="muted" style="font-size:11px;">
                        <b>${item.questions.length} Qs</b> ${pCnt > 1 ? `→ <b style="color:var(--primary);">${pCnt} Parts (50-50)</b>` : `→ 1 Chapter`}
                      </div>
                    </div>
                    <button type="button" class="btn btn-sm btn-danger-outline" style="padding:3px 7px;" onclick="removePyqBulkQueueItem(${idx})">&times;</button>
                  </div>`;
              })
              .join("");

            return `
              <div style="background:linear-gradient(135deg,#ecfdf5,#eef2ff);border:1.5px solid #6ee7b7;border-radius:14px;padding:12px;margin-bottom:11px;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
                  <div>
                    <strong style="font-size:13.5px;color:#065f46;">🚀 Bulk Queue Ready (${pyqBulkQueue.length} Files → ${totalChaptersOut} Chapters • ${totalQsOut} Qs)</strong>
                    <div class="muted" style="font-size:11px;color:#047857;">Folder: <b>${esc(pyqStudio.subject)}</b> • Order: 1 → ${totalChaptersOut} (appended below)</div>
                  </div>
                  <button type="button" class="btn btn-sm btn-outline" style="padding:4px 8px;" onclick="clearPyqBulkQueue()">Clear</button>
                </div>
                <div style="max-height:210px;overflow-y:auto;margin-bottom:8px;">${rows}</div>
                <div id="ps-bulk-pub-status" class="hidden" style="margin-bottom:8px;"></div>
                <button type="button" id="btn-ps-bulk-publish" class="btn btn-success btn-full" onclick="publishPyqBulkQueue()">
                  🚀 Publish All ${totalChaptersOut} Chapters in 1 Click
                </button>
              </div>`;
          })()
        : "";

    uploaderBody = `
      <p class="muted" style="font-size:12px;margin-bottom:8px;">
        ${
          isSectionalFull
            ? `Select or paste a <b>.json</b> file. (Questions without a <code>section</code> field will be added to <b>${esc(pyqStudio.activeSection)}</b>.)`
            : isMixedFull
            ? `Select or paste a <b>.json</b> file — all questions will be added directly into one continuous <b>Mixed Paper</b>.`
            : `Select <b>1 or up to 10–20 .json files</b> at once (or paste multi-chapter JSON). Filenames become Chapter Names, and 60+ Qs auto-split into 50-Q parts!`
        }
      </p>
      <div class="btn-row" style="margin:0 0 10px;">
        <label class="btn btn-primary btn-sm" style="flex:1;cursor:pointer;">
          📁 ${isFull ? "Select .json File" : "Select 1 or Multiple .json Files"}
          <input type="file" accept=".json,application/json,text/plain" ${isFull ? "" : "multiple"} class="hidden" onchange="handlePyqJsonFilePicked(this)" />
        </label>
        <button type="button" class="btn btn-outline btn-sm" onclick="copyPyqJsonTemplate()">📋 Copy Format</button>
      </div>
      ${bulkQueueHtml}
      <textarea id="ps-json-paste" style="min-height:110px;font-size:12px;line-height:1.4;" placeholder='Single chapter: [{"text":"...","options":{"A":"...","B":"...","C":"...","D":"..."},"correct":"B","explanation":"..."}]
Multi-chapter: [{"title":"Chapter 1","questions":[...]}, {"title":"Chapter 2","questions":[...]}]'></textarea>
      <button type="button" class="btn btn-success btn-sm btn-full" style="margin-top:8px;" onclick="importPyqFromJsonText()">+ Add Questions from JSON</button>`;
  } else if (pyqStudio.inputTab === "bulk") {
    uploaderBody = `
      <p class="muted" style="font-size:12px;margin-bottom:8px;">
        Paste numbered MCQs (1. Q... A) B) C) D) Ans: B) here — ${isSectionalFull ? `added directly to <b>${esc(pyqStudio.activeSection)}</b>.` : isMixedFull ? "added directly to this <b>Mixed Paper</b>." : "added directly to this chapter."}
      </p>
      <textarea id="ps-bulk-paste" style="min-height:140px;font-size:12.5px;line-height:1.45;" placeholder="1. Question...\nA) ...\nB) ...\nC) ...\nD) ...\nAns: B"></textarea>
      <button type="button" class="btn btn-purple btn-sm btn-full" style="margin-top:8px;" onclick="importPyqFromBulkText()">+ Add from Bulk Paste</button>`;
  } else if (pyqStudio.inputTab === "ai") {
    const isExt = pyqStudio.aiMode !== "generate";
    const cachedRawKey = (typeof aiCachedKeyRaw !== "undefined" && aiCachedKeyRaw) || "";
    const cachedKeyCnt = typeof parseAiKeysList === "function" ? parseAiKeysList(cachedRawKey).length : 0;

    uploaderBody = `
      <div class="ai-header-bar">
        <span id="ps-ai-key-pill" class="ai-status-pill ${cachedKeyCnt ? "ai-ready" : "ai-missing"}">
          ${cachedKeyCnt ? `⚡ 4 Hydrogen Ready (${cachedKeyCnt} ${cachedKeyCnt > 1 ? "Keys" : "Key"})` : "⏳ AI Keys checking..."}
        </span>
        <button type="button" class="btn btn-sm btn-outline" onclick="document.getElementById('ps-ai-key-box').classList.toggle('hidden')">⚙️ API Key</button>
      </div>

      <div id="ps-ai-key-box" class="ai-key-box hidden">
        <div style="font-size:12.5px;font-weight:800;margin-bottom:5px;">Free Gemini API Keys (Multi-Key Supported)</div>
        <p class="muted" style="font-size:11.5px;margin-bottom:7px;">
          Separate 2–3 free keys with <b>commas (,)</b> — automatic key rotation avoids rate-limit delays.
        </p>
        <div style="display:flex;gap:6px;">
          <input type="password" id="ps-ai-key-input" placeholder="AIzaSy..., AIzaSy..." value="${esc(cachedRawKey)}" />
          <button type="button" class="btn btn-sm btn-success" onclick="handlePyqStudioSaveAiKey()">Save</button>
        </div>
      </div>

      <div class="ai-mode-grid">
        <button type="button" id="ps-mode-ext" class="ai-mode-btn ${isExt ? "active" : ""}" onclick="setPyqStudioAiMode('extract')">
          <div class="ai-mode-title">🎯 PYQ Extractor</div>
          <div class="ai-mode-sub">Extract printed MCQs from photos</div>
        </button>
        <button type="button" id="ps-mode-gen" class="ai-mode-btn ${!isExt ? "active" : ""}" onclick="setPyqStudioAiMode('generate')">
          <div class="ai-mode-title">📖 Book / Notes</div>
          <div class="ai-mode-sub">Generate new MCQs from pages</div>
        </button>
      </div>

      <label class="ai-upload-zone" for="ps-ai-files">
        <div style="font-size:21px;margin-bottom:2px;">📷</div>
        <div style="font-weight:800;font-size:13px;color:var(--navy);">Select 1–4 PYQ Book/Note Pages or PDF</div>
        <div class="muted" style="font-size:11.5px;margin-top:2px;">Choose from Camera, Gallery, or PDF file</div>
        <input type="file" id="ps-ai-files" accept="image/*,application/pdf" multiple class="hidden" onchange="handlePyqStudioAiFiles(this)" />
      </label>
      <div id="ps-ai-thumbs" class="ai-thumb-grid"></div>

      <div class="grid-2">
        <div class="form-group ${isExt ? "hidden" : ""}" id="ps-ai-count-wrap">
          <label>Number of Questions</label>
          <select id="ps-ai-count">
            <option value="10" ${pyqStudio.aiCount == 10 ? "selected" : ""}>10 Best Questions</option>
            <option value="15" ${pyqStudio.aiCount == 15 ? "selected" : ""}>15 Best Questions</option>
            <option value="25" ${pyqStudio.aiCount == 25 ? "selected" : ""}>25 Exam-Level Qs (1 Shot)</option>
            <option value="35" ${pyqStudio.aiCount == 35 ? "selected" : ""}>35 Questions (25 + 10)</option>
            <option value="50" ${pyqStudio.aiCount == 50 ? "selected" : ""}>50 Full Practice Qs (25 + 25)</option>
          </select>
        </div>
        <div class="form-group">
          <label>Output Language</label>
          <select id="ps-ai-lang">
            <option value="Hindi" ${pyqStudio.aiLang === "Hindi" ? "selected" : ""}>Hindi (Devanagari Only)</option>
            <option value="English" ${pyqStudio.aiLang === "English" ? "selected" : ""}>English (100% Pure English)</option>
            <option value="Same as photo" ${pyqStudio.aiLang === "Same as photo" ? "selected" : ""}>Same as Book Page</option>
          </select>
        </div>
      </div>

      <div class="grid-2">
        <div class="form-group ${isExt ? "hidden" : ""}" id="ps-ai-level-wrap">
          <label>Exam Level / Pattern</label>
          <select id="ps-ai-level">
            <option value="ssc" ${pyqStudio.aiLevel === "ssc" ? "selected" : ""}>SSC / Railway Exam-Level (Mixed)</option>
            <option value="hard" ${pyqStudio.aiLevel === "hard" ? "selected" : ""}>Hard Tier-2 (Statement & Matching)</option>
            <option value="fast" ${pyqStudio.aiLevel === "fast" ? "selected" : ""}>Fast Revision (Crisp One-Liners)</option>
          </select>
        </div>
        <div class="form-group">
          <label>AI Quality Engine</label>
          <select id="ps-ai-model-pref">
            <option value="smart" ${pyqStudio.aiModelPref !== "strict" ? "selected" : ""}>Auto: 4 Hydrogen First (Backup ON)</option>
            <option value="strict" ${pyqStudio.aiModelPref === "strict" ? "selected" : ""}>Strict: 4 Hydrogen / Tier-1 Only (No Lite)</option>
          </select>
        </div>
      </div>

      <div id="ps-ai-status" class="hidden" style="margin-bottom:10px;"></div>

      <button type="button" id="btn-ps-ai-run" class="btn btn-ai-magic btn-full" onclick="runPyqStudioAiImport()">
        ${isExt ? "🎯 Extract All MCQs from Photo" : "✨ Generate Questions from Photo"}
      </button>

      <div style="margin-top:9px;">
        <button type="button" class="btn btn-sm btn-outline btn-full" onclick="document.getElementById('ps-pro-fallback').classList.toggle('hidden')">
          ⚡ API Busy? 1-Click Import from Gemini App
        </button>
      </div>

      <div id="ps-pro-fallback" class="ai-key-box hidden" style="margin-top:9px;margin-bottom:0;">
        <div style="font-size:12.5px;font-weight:800;margin-bottom:4px;">⚡ Zero-Fail Pro Plan B (Gemini App → Studio Import)</div>
        <p class="muted" style="font-size:11.5px;margin-bottom:8px;">
          1) Copy prompt → 2) Send photo + prompt in Gemini App → 3) Paste the JSON reply below.
        </p>
        <button type="button" class="btn btn-sm btn-primary btn-full" style="margin-bottom:8px;" onclick="copyPyqStudioProPrompt()">
          📋 Copy Super Prompt (Selected Mode & Language)
        </button>
        <textarea id="ps-pro-paste-in" style="min-height:90px;font-size:12px;line-height:1.4;" placeholder="Paste JSON or MCQs from Gemini App here..."></textarea>
        <button type="button" class="btn btn-sm btn-success btn-full" style="margin-top:6px;" onclick="importPyqStudioFromProApp()">
          ✓ Import Questions To Studio
        </button>
      </div>`;
  } else {
    uploaderBody = `
      <div class="form-group">
        <label>Question Text</label>
        <textarea id="ps-m-text" style="min-height:70px;" placeholder="Enter question text..."></textarea>
      </div>
      <div class="grid-2">
        <div class="form-group"><label>Option A</label><input type="text" id="ps-m-a" /></div>
        <div class="form-group"><label>Option B</label><input type="text" id="ps-m-b" /></div>
        <div class="form-group"><label>Option C</label><input type="text" id="ps-m-c" /></div>
        <div class="form-group"><label>Option D</label><input type="text" id="ps-m-d" /></div>
      </div>
      <div class="grid-2">
        <div class="form-group">
          <label>Correct Option</label>
          <select id="ps-m-ans"><option value="A">A</option><option value="B">B</option><option value="C">C</option><option value="D">D</option></select>
        </div>
        <div class="form-group">
          <label>Exam Year Tag (Optional)</label>
          <input type="text" id="ps-m-tag" placeholder="e.g., NTPC 2022" />
        </div>
      </div>
      <div class="form-group">
        <label>Short Trick / Solution (Optional)</label>
        <input type="text" id="ps-m-exp" placeholder="1-line explanation..." />
      </div>
      <button type="button" class="btn btn-primary btn-sm btn-full" onclick="addPyqManualQuestion()">+ Add Question</button>`;
  }

  const missingExpCount = pyqStudio.questions.filter((q) => !q.explanation || !q.explanation.trim()).length;
  const mismatchItems = pyqStudio.questions
    .map((q, idx) => ({ q, idx }))
    .filter((x) => {
      const mm = x.q && x.q._aiMismatch;
      if (!mm) return false;
      const isFault = mm.issueType && mm.issueType !== "wrong_answer";
      return isFault || (mm.aiCorrect && mm.aiCorrect !== x.q.correct);
    });
  const answerFixableCount = mismatchItems.filter(({ q }) => q._aiMismatch && (!q._aiMismatch.issueType || q._aiMismatch.issueType === "wrong_answer") && q._aiMismatch.aiCorrect && q._aiMismatch.aiCorrect !== q.correct).length;

  const mismatchPanelHtml = mismatchItems.length
    ? `<div class="card anim-in" style="border:1.5px solid #fda4af;background:#fff5f7;padding:13px;">
         <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
           <strong style="font-size:14px;color:#be123c;">🚨 ${mismatchItems.length} Double-Verified Issues Found!</strong>
           <div style="display:flex;gap:6px;flex-wrap:wrap;">
             <button type="button" class="btn btn-sm btn-primary" onclick="reverifyStudioFlaggedOnly()">⚖️ 2nd-Pass Re-Check (${mismatchItems.length})</button>
             ${answerFixableCount > 0 ? `<button type="button" class="btn btn-sm btn-success" onclick="applyAllStudioAiFixes()">✓ Fix ${answerFixableCount} Answers</button>` : ""}
             <button type="button" class="btn btn-sm btn-outline" onclick="dismissAllStudioAiMismatches()">Ignore All</button>
           </div>
         </div>
         <div class="muted" style="font-size:11.5px;color:#9f1239;margin-bottom:10px;">
           The 2-Stage Strict Judge filtered out false alarms. Only confirmed issues are shown below:
         </div>
         ${mismatchItems
           .map(({ q, idx }) => {
             const mm = q._aiMismatch;
             const isFault = mm.issueType && mm.issueType !== "wrong_answer";
             const faultTitle =
               mm.issueType === "bad_question"
                 ? "⚠️ Faulty / Incomplete Question"
                 : mm.issueType === "bad_options"
                 ? "⚠️ Faulty Options"
                 : mm.issueType === "outdated"
                 ? "⏳ Outdated Question"
                 : "";
             const optsPreview = ["A", "B", "C", "D"]
               .map((k) => {
                 const isOld = k === q.correct;
                 const isAi = !isFault && k === mm.aiCorrect;
                 const bg = isAi ? "#ecfdf5" : isOld ? "#ffe4e6" : "#fff";
                 const bd = isAi ? "#6ee7b7" : isOld ? "#fda4af" : "var(--border)";
                 const tag = isAi ? ` <b style="color:var(--success);">(AI Verified ✓)</b>` : isOld ? ` <b style="color:var(--danger);">(Saved: ${q.correct})</b>` : "";
                 return `<div style="font-size:12px;padding:5px 8px;border-radius:8px;border:1px solid ${bd};background:${bg};margin-bottom:4px;"><b>${k}:</b> ${esc(q.options[k])}${tag}</div>`;
               })
               .join("");
             return `
               <div class="card perf-card" style="padding:11px;margin-bottom:8px;border:1.5px solid ${isFault ? "#f59e0b" : "#fda4af"};background:#fff;">
                 <div style="display:flex;justify-content:space-between;gap:6px;align-items:center;margin-bottom:6px;flex-wrap:wrap;">
                   <span class="q-num-badge" style="background:${isFault ? "#fef3c7" : "#ffe4e6"};color:${isFault ? "#b45309" : "#be123c"};">#${idx + 1}${q.section ? ` • ${esc(q.section)}` : ""}</span>
                   <div style="display:flex;gap:5px;flex-wrap:wrap;">
                     ${
                       isFault
                         ? `<span class="badge badge-draft">${faultTitle}</span>`
                         : `<span class="badge" style="background:var(--danger-bg);color:var(--danger);">Old: ${q.correct}</span>
                            <span class="badge badge-live">🤖 AI: ${mm.aiCorrect}</span>`
                     }
                   </div>
                 </div>
                 <div style="font-size:13px;font-weight:700;line-height:1.4;margin-bottom:7px;white-space:pre-wrap;">${esc(q.text)}</div>
                 ${optsPreview}
                 ${mm.issueNote ? `<div class="bulk-error-box" style="margin-top:6px;margin-bottom:4px;background:#fffbeb;border-color:#fcd34d;color:#92400e;"><b>⚠️ AI Report:</b> ${esc(mm.issueNote)}</div>` : ""}
                 ${mm.aiExp ? `<div class="exp-box" style="margin-top:6px;padding:7px 10px;font-size:12px;"><b>💡 AI Proof:</b> ${esc(mm.aiExp)}</div>` : ""}
                 ${renderAdminGoogleSourcesHtml(mm.sources)}
                 <div class="btn-row" style="margin-top:8px;">
                   <button type="button" class="btn btn-sm btn-primary" onclick="verifySingleStudioQWithGoogle(${idx})">🌐 Google Verify</button>
                   ${
                     !isFault && mm.aiCorrect
                       ? `<button type="button" class="btn btn-sm btn-success" style="flex:1;" onclick="applyStudioAiFix(${idx}, '${mm.aiCorrect}')">✓ Apply AI Answer (${mm.aiCorrect})</button>`
                       : ""
                   }
                   <button type="button" class="btn btn-sm btn-outline" onclick="openStudioEditQModal(${idx})">✏️ Edit Q</button>
                   <button type="button" class="btn btn-sm btn-outline" onclick="keepStudioOldAnswer(${idx}, true)">Keep (${q.correct}) + Note</button>
                   <button type="button" class="btn btn-sm btn-outline" onclick="keepStudioOldAnswer(${idx}, false)">Ignore</button>
                   ${isFault ? `<button type="button" class="btn btn-sm btn-danger-outline" onclick="removePyqStudioQ(${idx})">🗑️ Del</button>` : ""}
                 </div>
               </div>`;
           })
           .join("")}
       </div>`
    : "";

  const visibleQs = isSectionalFull
    ? pyqStudio.questions
        .map((q, idx) => ({ q, idx }))
        .filter((x) => (x.q.section || pyqStudio.sections[0]) === pyqStudio.activeSection)
    : pyqStudio.questions.map((q, idx) => ({ q, idx }));

  const shownQs = visibleQs.slice(-pyqStudioVisibleLimit).reverse();
  const remainingQsCount = Math.max(0, visibleQs.length - shownQs.length);
  const loadMoreQsHtml = remainingQsCount > 0
    ? `<div class="btn-row" style="margin-top:4px;margin-bottom:10px;">
         <button type="button" class="btn btn-outline btn-sm" style="flex:1;" onclick="pyqStudioVisibleLimit += 30; renderPyqUploadStudio();">
           👇 Show 30 More Questions (${remainingQsCount} remaining)
         </button>
         <button type="button" class="btn btn-sm btn-outline" onclick="pyqStudioVisibleLimit = ${visibleQs.length}; renderPyqUploadStudio();">
           Show All (${visibleQs.length})
         </button>
       </div>`
    : "";

  const qListHtml = visibleQs.length
    ? shownQs
        .map(({ q, idx }) => {
          const mmObj = q._aiMismatch;
          const hasFault = Boolean(mmObj && mmObj.issueType && mmObj.issueType !== "wrong_answer");
          const hasMm = Boolean(hasFault || (mmObj && mmObj.aiCorrect && mmObj.aiCorrect !== q.correct));
          const cardStyle = hasFault
            ? "padding:11px;margin-bottom:8px;border:1.5px solid #f59e0b;background:#fffbeb;"
            : hasMm
            ? "padding:11px;margin-bottom:8px;border:1.5px solid #fda4af;background:#fff5f7;"
            : "padding:11px;margin-bottom:8px;";
          return `
          <div class="card perf-card" style="${cardStyle}">
            <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">
              <div style="font-size:13px;font-weight:700;line-height:1.4;white-space:pre-wrap;">#${idx + 1}. ${esc(q.text)}</div>
              <div style="display:flex;gap:4px;flex-shrink:0;">
                <button type="button" class="btn btn-sm btn-outline" style="padding:4px 7px;" title="Verify with Live Google Search" onclick="verifySingleStudioQWithGoogle(${idx})">🌐</button>
                <button type="button" class="btn btn-sm btn-outline" style="padding:4px 7px;" onclick="openStudioEditQModal(${idx})">✏️</button>
                <button type="button" class="btn btn-sm btn-danger-outline" style="padding:4px 8px;" onclick="removePyqStudioQ(${idx})">Del</button>
              </div>
            </div>
            <div class="muted" style="font-size:11.5px;margin-top:4px;">
              A: ${esc(q.options.A)} | B: ${esc(q.options.B)} | C: ${esc(q.options.C)} | D: ${esc(q.options.D)} • <b style="color:${hasMm ? "var(--danger)" : "var(--success)"};">Ans: ${q.correct}</b>
              ${hasFault ? ` <span class="badge badge-draft" style="margin-left:4px;">⚠️ Q/Opt Issue</span>` : hasMm ? ` <span class="badge" style="background:var(--danger-bg);color:var(--danger);margin-left:4px;">⚠️ AI: ${mmObj.aiCorrect}</span>` : q._aiVerified ? ` <span class="badge badge-live" style="margin-left:4px;">✓ Verified</span>` : ""}
            </div>
            ${q.explanation ? `<div class="muted" style="font-size:11.5px;margin-top:4px;color:#3730a3;"><b>💡</b> ${esc(q.explanation)}</div>` : ""}
          </div>`;
        })
        .join("") + loadMoreQsHtml
    : `<div class="card muted" style="font-size:12.5px;">No questions added to ${isSectionalFull ? `<b>${esc(pyqStudio.activeSection)}</b> section` : isMixedFull ? "this mixed paper" : "this chapter"} yet.</div>`;

  const splitPartsPreview = getAutoSplitPartCount(pyqStudio.questions.length, pyqStudio.autoSplit, isFull);
  const splitPillText = !isFull && !pyqStudio.isEdit && splitPartsPreview > 1 ? ` → ${splitPartsPreview} Parts` : "";

  document.getElementById("main-view").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:10px;flex-wrap:wrap;">
      <button class="btn btn-sm btn-outline" onclick="exitPyqUploadStudio()">&larr; Back</button>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        ${
          !pyqStudio.isEdit
            ? `<button class="btn btn-sm btn-primary" onclick="publishPyqStudio(true)">⚡ Save & Next (${pyqStudio.questions.length})</button>`
            : ""
        }
        <button class="btn btn-sm btn-success" onclick="publishPyqStudio(false)">☁️ Publish${splitPillText}</button>
      </div>
    </div>

    <div class="card anim-in">
      <div class="section-title" style="margin-top:0;">🛠️ ${pyqStudio.isEdit ? "Edit PYQ" : "Admin PYQ Upload Studio"}</div>

      ${
        !pyqStudio.isEdit
          ? `<div class="mode-toggle-grid">
               <button type="button" class="mode-toggle-btn ${!isFull ? "active" : ""}" onclick="switchPyqStudioType('chapter')">
                 <div class="mode-toggle-title">📚 Chapter-Wise PYQ</div>
                 <div class="mode-toggle-sub">Saved inside its Subject Folder</div>
               </button>
               <button type="button" class="mode-toggle-btn ${isFull ? "active" : ""}" onclick="switchPyqStudioType('full')">
                 <div class="mode-toggle-title">🎯 Full PYQ Mock</div>
                 <div class="mode-toggle-sub">Section-Wise or Mixed Paper Set</div>
               </button>
             </div>`
          : ""
      }

      <div class="grid-2">
        ${
          isFull
            ? `<div class="form-group">
                 <label>Exam Name / Category</label>
                 <input type="text" id="ps-exam-type" oninput="syncPyqStudioFormFields()" value="${esc(pyqStudio.examType)}" placeholder="e.g., NTPC UG, NTPC Graduate, SSC CGL, Group D" />
               </div>`
            : `<div class="form-group">
                 <label>Subject Folder</label>
                 <select id="ps-subject" onchange="syncPyqStudioFormFields(); renderPyqUploadStudio();">
                   ${PYQ_SUBJECT_LIST.map((s) => `<option value="${esc(s.key)}" ${pyqStudio.subject === s.key ? "selected" : ""}>${s.icon} ${esc(s.key)}</option>`).join("")}
                 </select>
               </div>`
        }
        <div class="form-group">
          <label>${isFull ? "Set Name" : "Chapter Name"}</label>
          <input type="text" id="ps-title" oninput="syncPyqStudioFormFields()" value="${esc(pyqStudio.title)}" placeholder="${isFull ? "e.g., Group D - Set 1 (2022)" : "e.g., Constituent Assembly (PYQ)"}" />
        </div>
      </div>

      <div class="grid-2">
        <div class="form-group">
          <label>Exam Tag / Source</label>
          <input type="text" id="ps-exam-tag" oninput="syncPyqStudioFormFields()" value="${esc(pyqStudio.examTag)}" placeholder="${isFull ? "e.g., 17 Aug Shift-1" : "e.g., NTPC / SSC / Group D"}" />
        </div>
        <div class="form-group">
          <label>Time (Minutes)</label>
          <input type="number" id="ps-time" value="${pyqStudio.timeMin}" min="1" max="240" />
        </div>
      </div>

      <div class="grid-2">
        <div class="form-group">
          <label>Marks / Question</label>
          <input type="number" id="ps-marks" value="${pyqStudio.marksPerQ}" step="0.5" min="0.5" />
        </div>
        <div class="form-group">
          <label>Negative Marking</label>
          <select id="ps-neg" onchange="syncPyqStudioFormFields()">
            <option value="0" ${pyqStudio.negMark == 0 ? "selected" : ""}>No Negative (0)</option>
            <option value="0.25" ${pyqStudio.negMark == 0.25 ? "selected" : ""}>1/4 (-0.25)</option>
            <option value="0.33" ${pyqStudio.negMark == 0.33 ? "selected" : ""}>1/3 (-0.33)</option>
            <option value="0.5" ${pyqStudio.negMark == 0.5 ? "selected" : ""}>1/2 (-0.50)</option>
            <option value="1" ${pyqStudio.negMark == 1 ? "selected" : ""}>Full (-1.00)</option>
          </select>
        </div>
      </div>

      ${
        !isFull && !pyqStudio.isEdit
          ? `<label class="single-opt-check" style="margin-bottom:0;margin-top:4px;">
               <input type="checkbox" id="ps-auto-split" ${pyqStudio.autoSplit ? "checked" : ""} onchange="syncPyqStudioFormFields(); renderPyqUploadStudio();" />
               <span><b>Auto-Split ON:</b> 60+ Qs automatically split into <b>50-Q parts</b> (59 or fewer stay in 1 chapter)</span>
             </label>`
          : ""
      }
    </div>

    ${secSelectorHtml}

    <div class="card anim-in">
      <div class="section-title" style="margin-top:0;">Add Questions ${isSectionalFull ? `→ ${esc(pyqStudio.activeSection)}` : isMixedFull ? "→ 🔀 Mixed Paper" : ""}</div>
      ${tabHtml}
      ${uploaderBody}
    </div>

    ${
      pyqStudio.questions.length > 0
        ? (() => {
            const stMode = pyqStudio.expMode || "audit_and_exp";
            const stProPack = typeof cbtBuildUnlimitedProPrompts === "function"
              ? cbtBuildUnlimitedProPrompts(pyqStudio.expLang || "Hindi", stMode, [{ id: pyqStudio.id, title: pyqStudio.title || "Current Chapter", questions: pyqStudio.questions }])
              : null;
            const stChunkBtns = stProPack && stProPack.parts.length > 1
              ? stProPack.parts.map((p, pIdx) => `<button type="button" id="ps-st-chunk-btn-${pIdx}" class="btn btn-sm btn-outline" onclick="copyStudioProChunk(${pIdx})">📋 ${esc(p.label)}</button>`).join("")
              : `<button type="button" class="btn btn-sm btn-primary btn-full" onclick="copyStudioProChunk(0)">📋 Copy Full Prompt (${pyqStudio.questions.length} Qs)</button>`;
            return `<div class="card anim-in" style="background:linear-gradient(135deg,#eef2ff,#f5f3ff);border-color:#c7d2fe;padding:13px;">
             <div class="ai-header-bar" style="margin-bottom:8px;">
               <strong style="font-size:13.5px;color:#312e81;">🛡️ 2-Stage Deep AI Audit & Short Lines</strong>
               <span id="ps-exp-key-pill" class="ai-status-pill ai-ready" style="font-size:10.5px;padding:3px 8px;">⚡ 4 Hydrogen + Neon</span>
             </div>
             <div class="muted" style="font-size:11.5px;margin-bottom:9px;">
               <b>Pass 1 + Pass 2 Strict Judge:</b> Flags suspect questions/options/answers, then runs a <b>2nd-pass deep check only on flagged items</b>${missingExpCount > 0 ? ` + <b>${missingExpCount} missing exam notes</b>.` : "."}
             </div>
             <div class="form-group" style="margin-bottom:8px;">
               <select id="ps-exp-mode" style="padding:7px 10px;font-size:12.5px;" onchange="syncPyqStudioFormFields(); renderPyqUploadStudio();">
                 <option value="audit_and_exp" ${stMode === "audit_and_exp" ? "selected" : ""}>🛡️ Deep Audit + Missing Short Lines (Recommended)</option>
                 <option value="audit_only" ${stMode === "audit_only" ? "selected" : ""}>🔍 Only Mistake Check (Fast)</option>
                 <option value="exp_only" ${stMode === "exp_only" ? "selected" : ""}>✨ Only Short Line / Trick Writer (Ans Untouched)</option>
               </select>
             </div>
             <div class="grid-2" style="margin-bottom:9px;">
               <select id="ps-exp-lang" style="padding:7px 10px;font-size:12.5px;" onchange="syncPyqStudioFormFields(); renderPyqUploadStudio();">
                 <option value="Hindi" ${pyqStudio.expLang === "Hindi" ? "selected" : ""}>Hindi (Devanagari)</option>
                 <option value="English" ${pyqStudio.expLang === "English" ? "selected" : ""}>English (Pure)</option>
                 <option value="Same as question" ${pyqStudio.expLang === "Same as question" ? "selected" : ""}>Same as Question</option>
               </select>
               <select id="ps-exp-model-pref" style="padding:7px 10px;font-size:12.5px;" onchange="syncPyqStudioFormFields();">
                 <option value="smart" ${pyqStudio.expModelPref !== "strict" ? "selected" : ""}>Auto: 4 Hydrogen (Backup ON)</option>
                 <option value="strict" ${pyqStudio.expModelPref === "strict" ? "selected" : ""}>Strict: 4 Hydrogen / Neon Only</option>
               </select>
             </div>
             <div id="ps-exp-status" class="hidden" style="margin-bottom:9px;"></div>
             <div class="btn-row" style="margin-top:0;">
               <button type="button" id="btn-ps-fill-exp" class="btn btn-ai-magic btn-sm" style="flex:1;" onclick="generateMissingPyqExplanations('${stMode}')">
                 ${stMode === "exp_only" ? `✨ Write Short Lines (${missingExpCount || pyqStudio.questions.length} Qs)` : `🛡️ Run 2-Stage Audit (${pyqStudio.questions.length} Qs)`}
               </button>
             </div>
             <div style="margin-top:8px;">
               <button type="button" class="btn btn-sm btn-outline btn-full" onclick="document.getElementById('ps-studio-pro-audit').classList.toggle('hidden')">
                 ⚡ Gemini App (Pro) Unlimited Prompt (.txt + Safe Parts • ${pyqStudio.questions.length} Qs)
               </button>
             </div>
             <div id="ps-studio-pro-audit" class="ai-key-box hidden" style="margin-top:8px;margin-bottom:0;background:#fff;">
               <div style="font-size:12.5px;font-weight:800;margin-bottom:4px;color:var(--navy);">⚡ Unlimited-Size Pro App Audit (Zero Text Cutoff!)</div>
               <p class="muted" style="font-size:11.5px;margin-bottom:7px;">
                 For 100+ Qs, <b>download the .txt file</b> and attach it in Gemini App, or copy the <b>Safe Parts</b> below one by one (pasted replies auto-merge).
               </p>
               <button type="button" class="btn btn-sm btn-success btn-full" style="margin-bottom:7px;" onclick="downloadStudioProAuditTxt()">
                 📁 Download Full Prompt .txt (All ${pyqStudio.questions.length} Qs • ${stProPack ? Math.round(stProPack.totalChars / 1000) : 0}K chars)
               </button>
               <div class="btn-row" style="margin:0 0 8px;">${stChunkBtns}</div>
               <textarea id="ps-studio-pro-audit-in" style="min-height:80px;font-size:12px;line-height:1.4;" placeholder="Paste JSON reply from Gemini App here (merge Part 1, Part 2, etc. one by one)..."></textarea>
               <div class="btn-row" style="margin-top:6px;">
                 <button type="button" class="btn btn-sm btn-primary" style="flex:1;" onclick="importStudioProAuditResult(true)">
                   ✓ Merge / Load Audit JSON
                 </button>
                 <button type="button" class="btn btn-sm btn-outline" onclick="importStudioProAuditResult(false)">
                   Replace
                 </button>
               </div>
             </div>
           </div>`;
          })()
        : ""
    }

    ${mismatchPanelHtml}

    <div class="section-title">
      <span>Added Questions (${visibleQs.length}${isSectionalFull ? ` in ${esc(pyqStudio.activeSection)}` : isMixedFull ? " Mixed" : ""} • Total ${pyqStudio.questions.length})</span>
      ${
        pyqStudio.questions.length
          ? `<div style="display:flex;gap:6px;">
               ${!pyqStudio.isEdit ? `<button type="button" class="btn btn-sm btn-primary" onclick="publishPyqStudio(true)">⚡ Save & Next</button>` : ""}
               <button type="button" class="btn btn-sm btn-success" onclick="publishPyqStudio(false)">☁️ Publish</button>
             </div>`
          : ""
      }
    </div>
    ${qListHtml}
  `;

  if (pyqStudio.inputTab === "ai") renderPyqStudioAiThumbs();
  hydratePyqStudioAiKeyBadges();
  savePyqStudioDraft();
}

function exitPyqUploadStudio() {
  if (pyqStudio && !pyqStudio.isEdit && (pyqStudio.questions.length > 0 || pyqBulkQueue.length > 0)) {
    if (!confirm("You have unpublished questions. Exit Studio? (Your draft will be cleared)")) {
      return;
    }
  }
  const wasType = pyqStudio && pyqStudio.type;
  const wasSub = pyqStudio && pyqStudio.subject;
  const wasExam = pyqStudio && pyqStudio.examType;
  const wasEdit = pyqStudio && pyqStudio.isEdit;
  pyqStudio = null;
  pyqBulkQueue = [];
  pyqViewActive = false;
  clearPyqStudioDraft();
  if (wasEdit) {
    if (wasType === "full") openPyqFullMocksView(wasExam || "all");
    else openPyqSubjectView(wasSub || "Polity");
  } else {
    switchTab("create");
  }
}

function normalizeImportedPyqList(rawItems) {
  const isSectionalFull = pyqStudio.type === "full" && pyqStudio.fullPattern !== "mixed";
  return rawItems
    .map((item) => {
      const text = String(item.text || item.question || item.q || "").trim();
      const opts = item.options || item.opts || {};
      const A = String(opts.A || item.A || "").trim();
      const B = String(opts.B || item.B || "").trim();
      const C = String(opts.C || item.C || "").trim();
      const D = String(opts.D || item.D || "").trim();
      const correct = String(item.correct || item.answer || item.ans || "")
        .trim()
        .toUpperCase()
        .replace(/[^A-D]/g, "")
        .slice(0, 1);

      if (!text || !A || !B || !C || !D || !["A", "B", "C", "D"].includes(correct)) return null;
      const obj = {
        id: item.id || uid("pq"),
        text,
        options: { A, B, C, D },
        correct
      };
      const expRaw = item.explanation || item.trick || item.exp || item.solution || item.sol || item.description || item.desc || item.definition || item.detail || item.details || item.note || "";
      if (String(expRaw).trim()) obj.explanation = String(expRaw).trim();
      if (item.examTag) obj.examTag = String(item.examTag).trim();
      if (isSectionalFull) {
        const secName = String(item.section || pyqStudio.activeSection || pyqStudio.sections[0]).trim();
        obj.section = secName;
        if (!pyqStudio.sections.includes(secName)) pyqStudio.sections.push(secName);
      }
      return obj;
    })
    .filter(Boolean);
}

function cleanFileNameToTitle(fileName = "") {
  return String(fileName || "")
    .replace(/\.[^.]+$/, "")
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseMultiChapterJsonPayload(rawText, fallbackTitle = "") {
  const cleaned = String(rawText || "").replace(/```json/gi, "").replace(/```/g, "").trim();
  try {
    const parsed = JSON.parse(cleaned);

    // Format 1: { "chapters": [ { "title": "...", "questions": [...] }, ... ] }
    if (parsed && Array.isArray(parsed.chapters)) {
      const chapters = parsed.chapters
        .map((ch, idx) => {
          const qs = normalizeImportedPyqList(Array.isArray(ch.questions) ? ch.questions : []);
          if (!qs.length) return null;
          return {
            title: String(ch.title || ch.chapter || ch.name || `Chapter ${idx + 1}`).trim(),
            examTag: String(ch.examTag || parsed.examTag || "").trim(),
            questions: qs
          };
        })
        .filter(Boolean);
      if (chapters.length) return { mode: "multi", chapters };
    }

    // Format 2: [ { "title": "Ch 1", "questions": [...] }, { "title": "Ch 2", "questions": [...] } ]
    if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((x) => x && Array.isArray(x.questions))) {
      const chapters = parsed
        .map((ch, idx) => {
          const qs = normalizeImportedPyqList(ch.questions);
          if (!qs.length) return null;
          return {
            title: String(ch.title || ch.chapter || ch.name || `Chapter ${idx + 1}`).trim(),
            examTag: String(ch.examTag || "").trim(),
            questions: qs
          };
        })
        .filter(Boolean);
      if (chapters.length) return { mode: "multi", chapters };
    }

    // Format 3: { "title": "...", "questions": [...] } (single named chapter)
    if (parsed && Array.isArray(parsed.questions)) {
      const qs = normalizeImportedPyqList(parsed.questions);
      return {
        mode: "single",
        title: String(parsed.title || parsed.chapter || parsed.name || fallbackTitle || "").trim(),
        examTag: String(parsed.examTag || "").trim(),
        questions: qs
      };
    }

    // Format 4: [ { text, options, correct }, ... ] (plain question array)
    if (Array.isArray(parsed)) {
      return {
        mode: "single",
        title: fallbackTitle,
        examTag: "",
        questions: normalizeImportedPyqList(parsed)
      };
    }
  } catch (_) {}

  const arr = extractJsonArrayFromAiText(cleaned);
  return {
    mode: "single",
    title: fallbackTitle,
    examTag: "",
    questions: normalizeImportedPyqList(arr)
  };
}

function parseFlexibleJsonPayload(rawText) {
  const res = parseMultiChapterJsonPayload(rawText, "");
  if (res.mode === "multi") {
    return res.chapters.reduce((acc, c) => acc.concat(c.questions), []);
  }
  return res.questions || [];
}

function readFileAsTextPromise(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("File read error"));
    reader.onload = (ev) => resolve(ev.target.result);
    reader.readAsText(file);
  });
}

async function handlePyqJsonFilePicked(inputEl) {
  syncPyqStudioFormFields();
  const files = Array.from(inputEl.files || []);
  inputEl.value = "";
  if (!files.length) return;

  // Natural sort filenames (e.g. Ch 1, Ch 2, ..., Ch 10)
  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));

  const isFull = pyqStudio.type === "full";

  // SINGLE FILE FLOW
  if (files.length === 1) {
    try {
      const raw = await readFileAsTextPromise(files[0]);
      const fallbackTitle = cleanFileNameToTitle(files[0].name);
      const parsed = parseMultiChapterJsonPayload(raw, fallbackTitle);

      if (!isFull && !pyqStudio.isEdit && parsed.mode === "multi" && parsed.chapters.length > 0) {
        pyqBulkQueue.push(...parsed.chapters);
        haptic(20);
        showToast(`🚀 ${parsed.chapters.length} chapters added to Bulk Queue! Tap Publish to upload.`, "success");
        renderPyqUploadStudio();
        return;
      }

      const qs = parsed.mode === "multi"
        ? parsed.chapters.reduce((a, c) => a.concat(c.questions), [])
        : parsed.questions;

      if (!qs.length) {
        showToast("No valid questions found in JSON file! Please check the format.", "warn");
        return;
      }

      if (!pyqStudio.title && parsed.title) pyqStudio.title = parsed.title;
      if (parsed.examTag && (!pyqStudio.examTag || pyqStudio.examTag === "NTPC / SSC PYQ")) {
        pyqStudio.examTag = parsed.examTag;
      }
      pyqStudio.questions.push(...qs);
      haptic(18);
      showToast(`🔥 ${qs.length} questions added to "${pyqStudio.title || fallbackTitle}"!`, "success");
      renderPyqUploadStudio();
    } catch (err) {
      showToast("Could not read file.", "warn");
    }
    return;
  }

  // MULTI-FILE BULK FLOW (Ek saath 2 se 20+ .json files!)
  let addedChapters = 0;
  let addedQs = 0;
  let skippedFiles = 0;

  for (let i = 0; i < files.length; i++) {
    try {
      const raw = await readFileAsTextPromise(files[i]);
      const fallbackTitle = cleanFileNameToTitle(files[i].name);
      const parsed = parseMultiChapterJsonPayload(raw, fallbackTitle);

      if (parsed.mode === "multi" && parsed.chapters.length) {
        parsed.chapters.forEach((ch) => {
          pyqBulkQueue.push(ch);
          addedChapters++;
          addedQs += ch.questions.length;
        });
      } else if (parsed.questions && parsed.questions.length) {
        pyqBulkQueue.push({
          title: parsed.title || fallbackTitle || `Chapter ${pyqBulkQueue.length + 1}`,
          examTag: parsed.examTag || "",
          questions: parsed.questions
        });
        addedChapters++;
        addedQs += parsed.questions.length;
      } else {
        skippedFiles++;
      }
    } catch (_) {
      skippedFiles++;
    }
  }

  if (!addedChapters) {
    showToast("No valid JSON questions found in selected files.", "warn");
    return;
  }

  haptic(22);
  showToast(
    `🚀 ${addedChapters} Chapters (${addedQs} Qs) Bulk Queue me ready!${skippedFiles ? ` (${skippedFiles} skipped)` : ""}`,
    "success"
  );
  renderPyqUploadStudio();
}

function removePyqBulkQueueItem(idx) {
  pyqBulkQueue.splice(idx, 1);
  savePyqStudioDraft();
  renderPyqUploadStudio();
}

function clearPyqBulkQueue() {
  pyqBulkQueue = [];
  savePyqStudioDraft();
  renderPyqUploadStudio();
}

async function publishPyqBulkQueue() {
  if (!pyqStudio || !pyqBulkQueue.length) return;
  syncPyqStudioFormFields();

  const btn = document.getElementById("btn-ps-bulk-publish");
  const statusEl = document.getElementById("ps-bulk-pub-status");
  if (btn) btn.disabled = true;
  if (statusEl) statusEl.classList.remove("hidden");

  // Expand all chapters with Auto-Split rule (60+ -> 50-50 Parts, <=59 -> 1 Chapter)
  const finalUploadList = [];
  pyqBulkQueue.forEach((item) => {
    const parts = splitQuestionsIntoParts(item.title, item.questions, pyqStudio.autoSplit, false);
    parts.forEach((p) => {
      finalUploadList.push({
        title: p.title,
        examTag: item.examTag || pyqStudio.examTag || "",
        questions: p.questions
      });
    });
  });

  const baseTs = Date.now();
  let publishedCount = 0;
  let totalQsPublished = 0;

  try {
    for (let i = 0; i < finalUploadList.length; i++) {
      const entry = finalUploadList[i];
      if (statusEl) {
        statusEl.innerHTML = `<div class="chip" style="width:100%;text-align:center;">☁️ Uploading ${i + 1} / ${finalUploadList.length}: <b>${esc(entry.title)}</b> (${entry.questions.length} Qs)...</div>`;
      }

      const metaObj = {
        id: uid("pyq"),
        type: "chapter",
        subject: pyqStudio.subject,
        examType: "",
        title: entry.title,
        examTag: entry.examTag,
        timeMin: pyqStudio.timeMin,
        marksPerQ: pyqStudio.marksPerQ,
        negMark: pyqStudio.negMark,
        totalQ: entry.questions.length,
        sectionsMeta: [],
        updatedAt: baseTs + i * 10,
        createdAt: baseTs + i * 10
      };

      await savePyqToCloud(metaObj, entry.questions);
      publishedCount++;
      totalQsPublished += entry.questions.length;
    }

    const targetSub = pyqStudio.subject || "Polity";
    pyqBulkQueue = [];
    pyqStudio = null;
    clearPyqStudioDraft();
    haptic(28);
    showToast(`🔥 ${publishedCount} Chapters (${totalQsPublished} Qs) published to ${targetSub}!`, "success");
    openPyqSubjectView(targetSub);
  } catch (err) {
    console.error(err);
    if (statusEl) {
      statusEl.innerHTML = `<div class="bulk-error-box">Upload paused at ${publishedCount}/${finalUploadList.length}. Check your internet and retry.</div>`;
    }
    if (btn) btn.disabled = false;
    showToast("Network error during bulk publish.", "warn");
  }
}

function importPyqFromJsonText() {
  syncPyqStudioFormFields();
  const raw = (document.getElementById("ps-json-paste").value || "").trim();
  if (!raw) return showToast("Please paste JSON text first!", "warn");

  const isFull = pyqStudio.type === "full";
  const parsed = parseMultiChapterJsonPayload(raw, "");

  if (!isFull && !pyqStudio.isEdit && parsed.mode === "multi" && parsed.chapters.length > 0) {
    pyqBulkQueue.push(...parsed.chapters);
    haptic(20);
    showToast(`🚀 ${parsed.chapters.length} chapters added to Bulk Queue!`, "success");
    renderPyqUploadStudio();
    return;
  }

  const list = parsed.mode === "multi"
    ? parsed.chapters.reduce((a, c) => a.concat(c.questions), [])
    : parsed.questions;

  if (!list.length) return showToast("No valid JSON questions found.", "warn");
  if (!pyqStudio.title && parsed.title) pyqStudio.title = parsed.title;
  if (parsed.examTag && (!pyqStudio.examTag || pyqStudio.examTag === "NTPC / SSC PYQ")) {
    pyqStudio.examTag = parsed.examTag;
  }
  pyqStudio.questions.push(...list);
  haptic(16);
  showToast(`✓ ${list.length} questions added!`, "success");
  renderPyqUploadStudio();
}

async function copyPyqJsonTemplate() {
  const sample = JSON.stringify(
    [
      {
        text: "Which Article of the Indian Constitution deals with the President of India?",
        options: { A: "Article 52", B: "Article 61", C: "Article 72", D: "Article 123" },
        correct: "A",
        section: pyqStudio && pyqStudio.type === "full" && pyqStudio.fullPattern !== "mixed" ? pyqStudio.activeSection : undefined,
        examTag: "RRB NTPC 2022",
        explanation: "• Article 52 states that there shall be a President of India.\n• Article 61 covers impeachment; Article 72 covers pardoning powers."
      }
    ],
    null,
    2
  );
  try {
    await navigator.clipboard.writeText(sample);
    showToast("Sample JSON format copied!", "success");
  } catch (_) {
    const box = document.getElementById("ps-json-paste");
    if (box) box.value = sample;
  }
}

function importPyqFromBulkText() {
  syncPyqStudioFormFields();
  const raw = (document.getElementById("ps-bulk-paste").value || "").trim();
  if (!raw) return showToast("Please paste questions first!", "warn");
  const parsed = parseBulkText(raw, "");
  if (!parsed.valid.length) return showToast("Invalid format — use options A–D + Ans: X.", "warn");
  const normalized = normalizeImportedPyqList(parsed.valid);
  pyqStudio.questions.push(...normalized);
  haptic(16);
  showToast(`✓ ${normalized.length} questions added!`, "success");
  renderPyqUploadStudio();
}

function handlePyqStudioAiFiles(inputEl) {
  const picked = Array.from(inputEl.files || []);
  picked.forEach((f) => {
    if (pyqStudioFiles.length < 4) pyqStudioFiles.push(f);
  });
  inputEl.value = "";
  renderPyqStudioAiThumbs();
}

async function renderPyqStudioAiThumbs() {
  const grid = document.getElementById("ps-ai-thumbs");
  if (!grid) return;
  if (!pyqStudioFiles.length) {
    grid.innerHTML = "";
    return;
  }
  const filesSnap = pyqStudioFiles.slice();
  const urls = await Promise.all(
    filesSnap.map((f) =>
      typeof createSmallThumbDataUrl === "function" ? createSmallThumbDataUrl(f) : Promise.resolve("")
    )
  );
  if (grid !== document.getElementById("ps-ai-thumbs")) return;
  grid.innerHTML = filesSnap
    .map((f, idx) => {
      const src = urls[idx];
      return `<div class="ai-thumb-item">
        ${src === "__PDF__" ? `<div style="color:#fde68a;font-size:11px;font-weight:800;padding:10px 4px;text-align:center;word-break:break-word;">📄 PDF<br/>${esc((f.name||"").slice(0,12))}</div>` : src ? `<img src="${src}" alt="P${idx + 1}" decoding="async" />` : `<div style="color:#fff;font-size:11px;padding:12px;text-align:center;">P${idx + 1}</div>`}
        <span class="ai-thumb-num">P${idx + 1}</span>
        <button type="button" class="ai-thumb-del" onclick="pyqStudioFiles.splice(${idx},1); renderPyqStudioAiThumbs();">&times;</button>
      </div>`;
    })
    .join("");
}

function hydratePyqStudioAiKeyBadges() {
  if (typeof getSharedAiKeyRaw !== "function") return;
  getSharedAiKeyRaw().then((rawKey) => {
    const keys = parseAiKeysList(rawKey);
    const cnt = keys.length;
    const pill = document.getElementById("ps-ai-key-pill");
    if (pill) {
      pill.className = `ai-status-pill ${cnt ? "ai-ready" : "ai-missing"}`;
      pill.textContent = cnt
        ? `⚡ 4 Hydrogen Ready (${cnt} ${cnt > 1 ? "Keys" : "Key"})`
        : "⚠️ AI Key Not Set";
    }
    const keyBox = document.getElementById("ps-ai-key-box");
    const keyInp = document.getElementById("ps-ai-key-input");
    if (keyInp && !keyInp.value && rawKey) keyInp.value = rawKey;
    if (keyBox && !cnt) keyBox.classList.remove("hidden");

    const expPill = document.getElementById("ps-exp-key-pill");
    if (expPill) {
      expPill.className = `ai-status-pill ${cnt ? "ai-ready" : "ai-missing"}`;
      expPill.textContent = cnt
        ? `⚡ 4 Hydrogen Ready (${cnt} ${cnt > 1 ? "Keys" : "Key"})`
        : "⚠️ Key Missing";
    }
  });
}

async function handlePyqStudioSaveAiKey() {
  const val = ((document.getElementById("ps-ai-key-input") && document.getElementById("ps-ai-key-input").value) || "").trim();
  const ok = await saveSharedAiKey(val);
  if (ok) renderPyqUploadStudio();
}

function setPyqStudioAiMode(mode) {
  haptic(8);
  syncPyqStudioFormFields();
  pyqStudio.aiMode = mode === "generate" ? "generate" : "extract";
  renderPyqUploadStudio();
}

async function copyPyqStudioProPrompt() {
  syncPyqStudioFormFields();
  const isExt = pyqStudio.aiMode !== "generate";
  const count = pyqStudio.aiCount || 25;
  const lang = pyqStudio.aiLang || "Hindi";
  const levelKey = pyqStudio.aiLevel || "ssc";

  let promptText = "";
  if (isExt) {
    const notesRule = typeof cbtBuildExamNotesPromptRule === "function" ? `\n${cbtBuildExamNotesPromptRule()}` : "";
    promptText = `${buildLanguageDirective(lang)}\nExtract ALL objective MCQs from these PYQ book page photos with accurate answers, exam year tag (if printed), and crisp 2–3 bullet Exam Notes.${notesRule}\nReturn ONLY a valid JSON array:\n[{"text":"Question","options":{"A":"...","B":"...","C":"...","D":"..."},"correct":"A","examTag":"NTPC 2022","explanation":"• Direct concept confirming answer\\n• High-yield related exam fact 1\\n• High-yield related exam fact 2"}]`;
  } else {
    const { systemPrompt, userPrompt } = buildGenerationPrompts(count, lang, levelKey, "");
    promptText = `${systemPrompt}\n\n${userPrompt}`;
  }

  try {
    await navigator.clipboard.writeText(promptText);
    haptic(15);
    showToast("Super Prompt copied! Paste it with your photo in Gemini App.", "success");
  } catch (_) {
    const box = document.getElementById("ps-pro-paste-in");
    if (box) {
      box.value = promptText;
      box.select();
      showToast("Copy the prompt from the text box.");
    }
  }
}

function importPyqStudioFromProApp() {
  syncPyqStudioFormFields();
  const raw = ((document.getElementById("ps-pro-paste-in") && document.getElementById("ps-pro-paste-in").value) || "").trim();
  if (!raw) return showToast("Paste the Gemini App output here first!", "warn");

  let list = parseFlexibleJsonPayload(raw);
  if (!list.length && typeof parseBulkText === "function") {
    const bulk = parseBulkText(raw, "");
    list = normalizeImportedPyqList(bulk.valid);
  }
  if (!list.length) {
    return showToast("Invalid format — paste the JSON or MCQ output from Gemini App.", "warn");
  }

  pyqStudio.questions.push(...list);
  haptic(20);
  showToast(`🔥 ${list.length} Pro Questions added to Studio!`, "success");
  renderPyqUploadStudio();
}

async function runPyqStudioAiImport() {
  syncPyqStudioFormFields();
  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    const kb = document.getElementById("ps-ai-key-box");
    if (kb) kb.classList.remove("hidden");
    return showToast("Please save your Gemini API key first!", "warn");
  }
  if (!pyqStudioFiles.length) return showToast("Select at least 1 photo or PDF first!", "warn");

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
  let statusText = "⏳ Preparing images...";
  let lastUsedModel = "";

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

  const collected = [];
  try {
    const imageParts = typeof prepareMediaPartsForAi === "function" ? await prepareMediaPartsForAi(pyqStudioFiles) : await Promise.all(pyqStudioFiles.map((f) => compressImageForAi(f)));

    if (isExt) {
      const langRule = buildLanguageDirective(lang);
      const sysPrompt = `You are an expert Indian Competitive Exam MCQ digitizer. ${langRule} Return ONLY a valid JSON array.`;
      const usrPrompt = `Extract EVERY printed objective MCQ from these PYQ book/test page image(s).
Keep exact 4 options (A, B, C, D), provide the 100% factually correct option in "correct", include exam year if printed in "examTag", and write crisp 2–3 bullet Exam Notes in "explanation".
${typeof cbtBuildExamNotesPromptRule === "function" ? cbtBuildExamNotesPromptRule() : ""}
${lang === "English" ? "Translate all Hindi questions and options into 100% pure English." : ""}
Return ONLY a valid JSON array: [{"text":"...","options":{"A":"...","B":"...","C":"...","D":"..."},"correct":"A","examTag":"NTPC 2022","explanation":"• Direct concept confirming answer\\n• High-yield related exam fact 1\\n• High-yield related exam fact 2"}]`;

      const resObj = await callGeminiVisionBatch(apiKeys, imageParts, sysPrompt, usrPrompt, modelPref, (model, tag) => {
        statusText = `🎯 ${model} (${tag}) extracting MCQs...`;
        updateLiveBanner();
      });
      lastUsedModel = resObj.usedModel;
      collected.push(...resObj.questions);
    } else {
      const batches = buildSmartBatches(targetCount);
      const seenTexts = new Set(pyqStudio.questions.map((q) => q.text.toLowerCase().replace(/\s+/g, " ").trim()));

      for (let b = 0; b < batches.length; b++) {
        const batchSize = batches[b];
        const avoidLines = collected.length
          ? `\n\nALREADY GENERATED — DO NOT REPEAT ANY OF THESE FACTS OR QUESTIONS:\n${collected.map((q, i) => `${i + 1}. ${q.text.slice(0, 85)}`).join("\n")}`
          : "";
        const { systemPrompt, userPrompt } = buildGenerationPrompts(batchSize, lang, levelKey, avoidLines);

        try {
          const resObj = await callGeminiVisionBatch(apiKeys, imageParts, systemPrompt, userPrompt, modelPref, (model, tag) => {
            const batchTag = batches.length > 1 ? ` [Batch ${b + 1}/${batches.length}]` : "";
            statusText = `🧠 ${model} (${tag})${batchTag} generating ${batchSize} Qs...`;
            updateLiveBanner();
          });
          lastUsedModel = resObj.usedModel;
          resObj.questions.forEach((q) => {
            const sig = q.text.toLowerCase().replace(/\s+/g, " ").trim();
            if (!seenTexts.has(sig)) {
              seenTexts.add(sig);
              collected.push(q);
            }
          });
        } catch (batchErr) {
          if (collected.length > 0) break;
          throw batchErr;
        }
      }
    }

    let normalized = normalizeImportedPyqList(collected);
    if (!normalized.length) throw new Error("Could not read the page clearly. Upload a sharper photo and try again.");
    if (!isExt && typeof cbtRandomizeGeneratedQuiz === "function") {
      normalized = cbtRandomizeGeneratedQuiz(normalized, { shuffleOrder: true, balanceOptions: true });
    }

    pyqStudio.questions.push(...normalized);
    pyqStudioFiles = [];
    const totalSec = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
    haptic(22);
    showToast(`🚀 ${normalized.length} PYQs Ready via ${lastUsedModel || "Gemini"} (${totalSec}s)!`, "success");
    renderPyqUploadStudio();
  } catch (err) {
    console.error(err);
    noteEl.innerHTML = `<div class="bulk-error-box">${esc(err.message || "AI generation failed.")}</div>`;
    const fb = document.getElementById("ps-pro-fallback");
    if (fb) fb.classList.remove("hidden");
    showToast(err.message || "AI request failed.", "warn");
  } finally {
    clearInterval(liveClock);
    if (btn) btn.disabled = false;
  }
}

function addPyqManualQuestion() {
  syncPyqStudioFormFields();
  const text = (document.getElementById("ps-m-text").value || "").trim();
  const A = (document.getElementById("ps-m-a").value || "").trim();
  const B = (document.getElementById("ps-m-b").value || "").trim();
  const C = (document.getElementById("ps-m-c").value || "").trim();
  const D = (document.getElementById("ps-m-d").value || "").trim();
  const correct = document.getElementById("ps-m-ans").value;
  const examTag = (document.getElementById("ps-m-tag").value || "").trim();
  const explanation = (document.getElementById("ps-m-exp").value || "").trim();

  if (!text || !A || !B || !C || !D) {
    return showToast("Enter the question and all 4 options (A–D)!", "warn");
  }
  const normalized = normalizeImportedPyqList([{ text, options: { A, B, C, D }, correct, examTag, explanation }]);
  pyqStudio.questions.push(...normalized);
  haptic(12);
  showToast(`Question #${pyqStudio.questions.length} added!`, "success");
  renderPyqUploadStudio();
}

function removePyqStudioQ(idx) {
  syncPyqStudioFormFields();
  pyqStudio.questions.splice(idx, 1);
  renderPyqUploadStudio();
}

async function publishPyqStudio(stayForNext = false) {
  syncPyqStudioFormFields();
  const isFull = pyqStudio.type === "full";
  const isMixedFull = isFull && pyqStudio.fullPattern === "mixed";
  const isSectionalFull = isFull && !isMixedFull;

  if (isFull && !pyqStudio.examType) {
    return showToast("Enter an Exam Name / Category! (e.g., NTPC UG, SSC CGL, Group D)", "warn");
  }
  if (!pyqStudio.title) return showToast("Enter a Chapter or Set name!", "warn");
  if (!pyqStudio.questions.length) return showToast("Add at least 1 question!", "warn");

  const parts = !pyqStudio.isEdit
    ? splitQuestionsIntoParts(pyqStudio.title, pyqStudio.questions, pyqStudio.autoSplit, isFull)
    : [{ title: pyqStudio.title, questions: pyqStudio.questions }];

  const baseTs = Date.now();
  setLoading(true, parts.length > 1 ? `Publishing ${parts.length} parts (${pyqStudio.questions.length} Qs)...` : `Publishing ${pyqStudio.questions.length} PYQs...`);

  try {
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      let questionsToSave = p.questions;
      let sectionsMeta = [];

      if (isSectionalFull) {
        const orderedBySec = [];
        const usedIds = new Set();
        pyqStudio.sections.forEach((secName) => {
          const secQs = p.questions.filter((q) => (q.section || pyqStudio.sections[0]) === secName);
          if (secQs.length) {
            sectionsMeta.push({ name: secName, count: secQs.length });
            secQs.forEach((q) => {
              orderedBySec.push({ ...q, section: secName });
              usedIds.add(q.id);
            });
          }
        });
        // Safety net for any question whose section wasn't in pyqStudio.sections
        p.questions.forEach((q) => {
          if (!usedIds.has(q.id)) {
            const fallbackSec = q.section || pyqStudio.sections[0] || "General";
            orderedBySec.push({ ...q, section: fallbackSec });
            const ex = sectionsMeta.find((s) => s.name === fallbackSec);
            if (ex) ex.count++;
            else sectionsMeta.push({ name: fallbackSec, count: 1 });
          }
        });
        questionsToSave = orderedBySec;
      } else if (isMixedFull) {
        questionsToSave = p.questions.map((q) => {
          const copy = { ...q };
          delete copy.section;
          return copy;
        });
        sectionsMeta = [];
      }

      const docId = pyqStudio.isEdit || i === 0 ? pyqStudio.id : uid("pyq");
      const metaObj = {
        id: docId,
        type: pyqStudio.type,
        isMixed: isMixedFull,
        subject: isFull ? "" : pyqStudio.subject,
        examType: isFull ? pyqStudio.examType : "",
        title: p.title,
        examTag: pyqStudio.examTag || "",
        timeMin: pyqStudio.timeMin,
        marksPerQ: pyqStudio.marksPerQ,
        negMark: pyqStudio.negMark,
        totalQ: questionsToSave.length,
        sectionsMeta,
        updatedAt: baseTs + i * 10,
        createdAt: pyqStudio.isEdit
          ? (pyqIndexCache.metas.find((m) => m.id === pyqStudio.id) || {}).createdAt || baseTs
          : baseTs + i * 10
      };

      await savePyqToCloud(metaObj, questionsToSave);
    }

    const savedType = pyqStudio.type;
    const savedSub = pyqStudio.subject;
    const savedExam = pyqStudio.examType;
    const savedTitle = pyqStudio.title;
    const savedTotal = pyqStudio.questions.length;

    clearPyqStudioDraft();
    haptic(25);

    if (stayForNext && !pyqStudio.isEdit) {
      // Keep exact same Subject / Exam Tag / Time / Marks / Negative & stay right inside Studio!
      pyqStudio = {
        ...pyqStudio,
        id: uid("pyq"),
        title: "",
        questions: []
      };
      pyqStudioFiles = [];
      pyqStudioVisibleLimit = 25;
      savePyqStudioDraft(true);
      showToast(
        parts.length > 1
          ? `🚀 "${savedTitle}" saved in ${parts.length} parts (${savedTotal} Qs)! Ready for next chapter.`
          : `🚀 "${savedTitle}" (${savedTotal} Qs) saved! Ready for next chapter.`,
        "success"
      );
      window.scrollTo(0, 0);
      renderPyqUploadStudio();
      return;
    }

    pyqStudio = null;
    pyqBulkQueue = [];
    showToast(
      parts.length > 1
        ? `🚀 "${savedTitle}" published in ${parts.length} parts (${savedTotal} Qs)!`
        : `🚀 "${savedTitle}" (${savedTotal} Qs) published!`,
      "success"
    );
    if (savedType === "full") openPyqFullMocksView(savedExam || "all");
    else openPyqSubjectView(savedSub || "Polity");
  } catch (err) {
    console.error(err);
    showToast("Publish failed! Check your Firestore rules.", "warn");
  } finally {
    setLoading(false);
  }
}

/* =========================================================
   8. MY STATS WIDGET (DAILY STREAK + PYQ READINESS)
========================================================= */
function renderPyqStatsWidget(containerId) {
  const el = document.getElementById(containerId);
  if (!el || !currentUser) return;

  const paintWidget = () => {
    const box = document.getElementById(containerId);
    if (!box || !currentUser) return;
    const daily = getDailyPracticeStats();
    const attList = Object.values((pyqIndexCache && pyqIndexCache.attempts) || {});
    const fullAtts = attList.filter((a) => a.type === "full");
    const chapAtts = attList.filter((a) => a.type === "chapter");

    const goalPct = Math.min(100, Math.round((daily.todaySolved / 50) * 100));

    // Exam-wise full mock readiness
    const examReadiness = {};
    fullAtts.forEach((a) => {
      const k = a.examType || "Other";
      if (!examReadiness[k]) examReadiness[k] = { count: 0, bestSum: 0 };
      examReadiness[k].count++;
      examReadiness[k].bestSum += Number(a.bestPercent) || 0;
    });

    const readinessPills = Object.entries(examReadiness)
      .map(([k, v]) => {
        const avg = Math.round(v.bestSum / v.count);
        return `<span class="chip ready" style="cursor:pointer;" onclick="openPyqFullMocksView('${escJs(k)}')">${esc(k)}: ${avg}% Avg (${v.count})</span>`;
      })
      .join("");

    box.innerHTML = `
      <div class="card" style="background:linear-gradient(135deg,#fffbeb,#fff);border-color:#fde68a;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
          <div>
            <strong style="font-size:14px;color:#92400e;">🔥 Daily PYQ & Practice Goal</strong>
            <div class="muted" style="font-size:12px;">Solved Today: <b>${daily.todaySolved} / 50 Qs</b> • Streak: <b>${daily.streak} ${daily.streak === 1 ? "Day" : "Days"}</b></div>
          </div>
          <button class="btn btn-sm btn-warn" onclick="openPyqFullMocksView('all')">Practice &rarr;</button>
        </div>
        <div class="mastery-bar-track" style="height:8px;background:#fef3c7;">
          <div class="mastery-bar-fill" style="width:${Math.max(4, goalPct)}%;background:linear-gradient(90deg,#f59e0b,#ea580c);"></div>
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
  if (!apiKeys.length) throw new Error("API key is not set.");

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
    showToast("Set up your ⚙️ API Key in the Photo → AI tab first!", "warn");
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
          const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
          const jExp = String(jItem.explanation || "").trim();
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
    showToast(`⚖️ 2nd-Pass Complete: ${confirmed} Confirmed Issues • ${cleared} False Alarms Cleared!`, confirmed ? "warn" : "success");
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
              const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
              const jExp = String(jItem.explanation || "").trim();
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
        `✅ All ${checkedTotal} Qs Verified 100% Correct!${clearedFalseAlarms ? ` (${clearedFalseAlarms} flagged cleared)` : ""}${expAddedTotal ? ` (+${expAddedTotal} Exam Notes)` : ""} • ${totalSec}s`,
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
async function openPyqBulkAudit(scopeType = "chapter", scopeKey = "") {
  if (!currentUser || currentUser.role !== "admin") {
    showToast("Only Admin can run AI Audit.", "warn");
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
      showToast("No uploaded chapters or sets found to audit.", "warn");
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
    if (!confirm("AI Audit is still running. Stop and exit?")) return;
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
  if (!st) return;
  const mm = st.mismatches.find((x) => x.uid === uidVal);
  if (!mm) return;
  const bank = st.loadedBanks[mm.pyqId];
  const qObj = bank && bank.find((q) => q.id === mm.qId);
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
  showToast("Question edited! Tap Cloud Save below to apply.", "success");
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
    showToast("No API key found! Use '📋 2nd-Pass Prompt' below to re-check in Gemini App.", "warn");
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
          const jExp = String(jItem.explanation || "").trim();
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
    showToast(`⚖️ 2nd-Pass Final Result: ${nextMismatches.length} Confirmed Issues • ${cleared} False Alarms Cleared!`, nextMismatches.length ? "warn" : "success");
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

         <button type="button" id="btn-audit-start" class="btn btn-ai-magic btn-full" ${pickedChapters.length === 0 ? "disabled" : ""} onclick="runPyqBulkAuditScan()">
           ${mode === "exp_only" ? `✨ Write Short Lines (${pickedChapters.length} Ch • ${pickedQs} Qs)` : `🛡️ Start 2-Stage Strict Audit (${pickedChapters.length} Ch • ${pickedQs} Qs)`}
         </button>

         <div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--border);">
           <button type="button" class="btn btn-sm btn-primary btn-full" onclick="document.getElementById('audit-pro-box').classList.toggle('hidden')">
             ⚡ Zero-Limit Pro App Audit (.txt File + Safe Parts → 1-Click Cloud Fix)
           </button>
           <div id="audit-pro-box" class="ai-key-box ${st.lastError || st.proBoxOpen || st.proPack ? "" : "hidden"}" style="margin-top:9px;margin-bottom:0;background:#f8fafc;">
             <div style="font-size:12.5px;font-weight:800;color:var(--navy);margin-bottom:4px;">⚡ 100% Zero-Cutoff Pro App Audit (Unlimited Qs)</div>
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
  if (!st.running && (st.scannedDone || st.mismatches.length > 0 || totalExpFilled > 0 || dirtyManualCount > 0)) {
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
          <h3 style="color:#065f46;font-size:15.5px;">✅ 100% Clean! No Wrong Answers or Issues Found</h3>
          <div class="muted" style="font-size:12.5px;color:#047857;margin-top:4px;">
            Verified <b>${st.scannedQsCount} Questions</b> (${st.scannedChaptersCount} Chapters)${st.usedModel ? ` via <b>${esc(st.usedModel)}</b>` : ""}.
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
                ? ` <b style="color:var(--success);">(AI Verified ✓)</b>`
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
                <button type="button" class="btn btn-sm btn-primary" onclick="verifySingleAuditQWithGoogle('${mm.uid}')">🌐 Google Verify</button>
                ${
                  !isFault && mm.aiCorrect
                    ? `<button type="button" class="btn btn-sm ${mm.chosenAction === "ai" ? "btn-success" : "btn-outline"}" style="flex:1;" onclick="setAuditMismatchAction('${mm.uid}', 'ai')">
                         ${mm.chosenAction === "ai" ? "✓ " : ""}Use AI (${mm.aiCorrect})
                       </button>`
                    : ""
                }
                <button type="button" class="btn btn-sm ${isKeep ? "btn-warn" : "btn-outline"}" onclick="setAuditMismatchAction('${mm.uid}', 'keep')">
                  ${isKeep ? "✓ " : ""}Keep (${mm.oldCorrect})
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
              <strong style="font-size:14.5px;color:#be123c;">🚨 ${st.mismatches.length} Verified Issues Found!</strong>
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
      <span class="ai-status-pill ai-ready">⚖️ 2-Stage Judge + Unlimited Pro</span>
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
      st.scannedDone = true;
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
              const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
              const jExp = String(jItem.explanation || "").trim();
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
            st.lastError = "Pass 2 Judge paused by API rate limit: " + ((jErr && jErr.message) || "429") + " — tap 'Retry Pass 2 Only' below to verify remaining items.";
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
        `⏸️ Pass 2 Pending: ${st.pendingPass2Suspects.length} Qs remaining (tap 'Retry Pass 2 Only' in 20s).`,
        "warn"
      );
    } else if (st.mismatches.length > 0) {
      showToast(
        `🚨 2-Stage Final: ${st.mismatches.length} Confirmed Issues!${st.clearedFalseAlarms ? ` (${st.clearedFalseAlarms} false alarms cleared)` : ""} • ${totalSec}s`,
        "warn"
      );
    } else {
      showToast(
        `✅ All ${st.scannedQsCount} Qs Verified 100% Correct!${st.clearedFalseAlarms ? ` (${st.clearedFalseAlarms} false alarms cleared)` : ""} • ${totalSec}s`,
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
}

async function savePyqBulkAuditFixes() {
  const st = pyqAuditState;
  if (!st || st.running) return;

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

  const idsToSave = Array.from(dirtyIds);
  if (!idsToSave.length) {
    showToast("No changes selected to save.", "warn");
    return;
  }

  const btn = document.getElementById("btn-audit-save");
  const statusEl = document.getElementById("audit-save-status");
  if (btn) btn.disabled = true;
  if (statusEl) statusEl.classList.remove("hidden");

  let savedChapters = 0;
  try {
    for (let i = 0; i < idsToSave.length; i++) {
      const pid = idsToSave[i];
      const meta = pyqIndexCache.metas.find((m) => m.id === pid);
      let bank = st.loadedBanks[pid];
      if (!meta || !bank) continue;

      if (deleteIdsByChap[pid] && deleteIdsByChap[pid].size > 0) {
        bank = bank.filter((q) => !deleteIdsByChap[pid].has(q.id));
        st.loadedBanks[pid] = bank;
      }

      if (statusEl) {
        statusEl.innerHTML = `<div class="chip" style="width:100%;text-align:center;">☁️ Saving Chapter ${i + 1}/${idsToSave.length}: <b>${esc(meta.title)}</b>...</div>`;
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
      await savePyqToCloud(updatedMeta, bank);
      savedChapters++;
    }

    const savedSet = new Set(idsToSave);
    st.mismatches = st.mismatches.filter((x) => x.chosenAction === "keep" || !savedSet.has(x.pyqId));
    idsToSave.forEach((pid) => {
      delete st.expFilledByChapter[pid];
      delete st.dirtyEditedChapters[pid];
    });

    haptic(28);
    showToast(`🔥 Saved changes across ${savedChapters} chapters to cloud!`, "success");
    renderPyqBulkAuditScreen();
  } catch (err) {
    console.error(err);
    if (statusEl) {
      statusEl.innerHTML = `<div class="bulk-error-box">Save paused at ${savedChapters}/${idsToSave.length}. Check your internet and tap again.</div>`;
    }
    if (btn) btn.disabled = false;
    showToast("Error saving to cloud!", "warn");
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
  const arr = cbtUnwrapJsonArray(cleaned);
  return arr.length ? arr : null;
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
        const origQs = await fetchPyqQuestions(meta.id, false);
        if (origQs.length) {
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

  const arr = parseProAuditJsonArray(raw);
  if (arr === null) {
    showToast("No valid JSON found — copy and paste the full [...] reply from Gemini App.", "warn");
    return;
  }

  // Detect if user pasted a 2nd-Pass Re-Verify / Pending Pass-2 reply (items have `idx` instead of `c`/`q`)
  const isIdxOnlyReply = arr.length > 0 && arr.every((it) => it && it.idx !== undefined && it.c === undefined && it.q === undefined);
  if (isIdxOnlyReply) {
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
        if (!sup || handledIndices.has(i)) return;
        handledIndices.add(i);

        const verdict = String(jItem.verdict || "").trim().toLowerCase();
        const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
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

      st.pendingPass2Suspects = st.pendingPass2Suspects.filter((_, idx) => !handledIndices.has(idx));
      st.mismatches = Array.from(existingByUid.values());
      st.clearedFalseAlarms = (st.clearedFalseAlarms || 0) + cleared;
      st.lastError = "";
      st.proPass2Source = "";
      if (box) box.value = "";
      haptic(22);
      showToast(`⚖️ Pending Pass-2 Applied: ${confirmedNew} Confirmed Issues • ${cleared} False Alarms Cleared!`, confirmedNew ? "warn" : "success");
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
        const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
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
      showToast(`⚖️ 2nd-Pass Applied: ${nextMismatches.length} Confirmed Issues • ${cleared} False Alarms Cleared!`, "success");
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
          if (origQs.length) st.loadedBanks[pid] = origQs.map((q) => ({ ...q, options: { ...(q.options || {}) } }));
        })
      );
    } finally {
      setLoading(false);
    }
  }

  if (!mergeMode) {
    st.mismatches = [];
    st.proMergedBatches = 0;
  }
  st.lastError = "";
  st.scannedDone = true;
  st.usedModel = "Gemini App (Pro)";
  st.scannedChaptersCount = pickedIds.length;
  st.scannedQsCount = pickedIds.reduce((s, pid) => s + ((st.loadedBanks[pid] && st.loadedBanks[pid].length) || 0), 0);

  const existingByUid = new Map(st.mismatches.map((x) => [x.uid, x]));
  let newIssues = 0;
  let newExps = 0;

  arr.forEach((item) => {
    const cIdx = item.c !== undefined ? parseInt(item.c, 10) : 0;
    const qIdx = item.q !== undefined ? parseInt(item.q, 10) : item.idx !== undefined ? parseInt(item.idx, 10) : NaN;
    const pid = pickedIds[isNaN(cIdx) ? 0 : cIdx];
    const bank = pid && st.loadedBanks[pid];
    const meta = pid && pyqIndexCache.metas.find((m) => m.id === pid);
    if (!bank || isNaN(qIdx) || !bank[qIdx]) return;

    const q = bank[qIdx];
    const uidKey = `${pid}_${qIdx}`;
    const verdict = String(item.verdict || "ai_correct").trim().toLowerCase();
    const aiAns = String(item.correct || item.answer || item.ans || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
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
    showToast(`✅ All questions in this part are 100% correct!`, "success");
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

  const arr = parseProAuditJsonArray(raw);
  if (arr === null) {
    showToast("No valid JSON found — paste the [...] reply from Gemini App.", "warn");
    return;
  }

  if (!mergeMode) {
    pyqStudio.questions.forEach((q) => {
      delete q._aiMismatch;
      q._aiVerified = true;
    });
  }

  let flagged = 0;
  let expAdded = 0;
  arr.forEach((item) => {
    const qIdx = item.q !== undefined ? parseInt(item.q, 10) : item.idx !== undefined ? parseInt(item.idx, 10) : NaN;
    if (isNaN(qIdx) || !pyqStudio.questions[qIdx]) return;
    const q = pyqStudio.questions[qIdx];
    const verdict = String(item.verdict || "ai_correct").trim().toLowerCase();
    const aiAns = String(item.correct || item.answer || item.ans || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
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
    showToast(`✅ All answers are 100% correct!`, "success");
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
    showToast("Set up your ⚙️ API Key in the Photo → AI tab first!", "warn");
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
    const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
    const jExp = String(jItem.explanation || "").trim();
    const jNote = String(jItem.issueNote || jItem.reasoning || "").trim();
    const sources = jRes.groundingSources || [];

    const jConf = jItem.confidence !== undefined ? parseInt(jItem.confidence, 10) : 95;
              if (verdict === "old_correct" || jConf < 90 || (verdict === "ai_correct" && jAns === q.correct)) {
      delete q._aiMismatch;
      q._aiVerified = true;
      if (jExp) q.explanation = jExp;
      haptic(18);
      showToast(`🌐 Verified (${jRes.usedModel || "AI"}): Q#${qIdx + 1} Saved Answer (${q.correct}) is 100% CORRECT!${sources.length ? ` (${sources.length} sources)` : ""}`, "success");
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
    showToast("Set up your ⚙️ API Key in PYQ Studio → Photo / PDF AI first!", "warn");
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
    const jAns = String(jItem.correct || "").trim().toUpperCase().replace(/[^A-D]/g, "").slice(0, 1);
    const jExp = String(jItem.explanation || "").trim();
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
    showToast("No API key found!", "warn");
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
            const jExp = String(jItem.explanation || "").trim();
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
          st.lastError = "Pass 2 retry paused by rate limit: " + ((jErr && jErr.message) || "429");
        }
      }
    });

    haptic(22);
    if (st.pendingPass2Suspects.length > 0) {
      showToast(`⏸️ ${st.pendingPass2Suspects.length} Qs still pending — retry in 20s.`, "warn");
    } else if (st.mismatches.length > 0) {
      showToast(`⚖️ Pass 2 Complete (${st.usedModel || "AI"}): ${st.mismatches.length} Confirmed Issues!`, "warn");
    } else {
      showToast(`✅ Pass 2 Complete (${st.usedModel || "AI"}): All Questions 100% Correct!`, "success");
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
    showToast("No API key found!", "warn");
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
