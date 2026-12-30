/* =========================================================
   FIREBASE INIT & CLOUD LAYER
========================================================= */
let appFirebase, auth, fs, helperApp, helperAuth;

function initFirebase() {
  if (typeof firebaseConfig === "undefined" || !firebaseConfig.apiKey || firebaseConfig.apiKey.includes("YAHAN_")) {
    showToast("Please paste your Firebase config in firebase-config.js first!", "warn");
    document.getElementById("login-error").textContent = "Add your Firebase project config in firebase-config.js.";
    return false;
  }
  appFirebase = firebase.initializeApp(firebaseConfig);
  auth = firebase.auth();
  fs = firebase.firestore();
  fs.enablePersistence({ synchronizeTabs: true }).catch(() => {window.gsNoDisk57=true;showToast("Offline cache unavailable. Keep this tab open until submission is confirmed.","warn");});
  return true;
}

function getSecondaryAuth() {
  if (!helperApp) {
    helperApp = firebase.initializeApp(firebaseConfig, "AdminHelperApp");
    helperAuth = helperApp.auth();
  }
  return helperAuth;
}

// New usernames use a single canonical Auth address. Legacy IDs remain sign-in only.
function cbtUsername(value) {
  if (typeof value !== "string") return "";
  const id = value.trim().normalize("NFKC");
  return /^[A-Za-z][A-Za-z0-9]{1,23}$/.test(id) ? id.toLowerCase() : "";
}
function cbtLoginAddress(value) {
  const raw = value.trim();
  const username = cbtUsername(raw);
  if (username) return username + "@groupcbt.app";
  if (raw.includes("@")) return raw;
  return raw.toLowerCase() + "@groupcbt.app";
}

// 4-digit PIN ko Firebase Auth ke 6+ char password me convert karna
function pinToPassword(pin) {
  return /^\d{4}$/.test(pin) ? `CBT_PIN_${pin}` : pin;
}

/* =========================================================
   SUBJECT FOLDERS CONFIG (GROUP TEST + SUBJECT-WISE)
========================================================= */
const CORE_SUBJECTS = [
  { key: "History", icon: "🏛️", color: "#d97706", bg: "#fef3c7" },
  { key: "Geography", icon: "🌍", color: "#059669", bg: "#d1fae5" },
  { key: "Polity", icon: "⚖️", color: "#4f46e5", bg: "#e0e7ff" },
  { key: "Economics", icon: "📈", color: "#0284c7", bg: "#e0f2fe" },
  { key: "Physics", icon: "⚡", color: "#7c3aed", bg: "#ede9fe" },
  { key: "Chemistry", icon: "🧪", color: "#db2777", bg: "#fce7f3" },
  { key: "Biology", icon: "🧬", color: "#16a34a", bg: "#dcfce7" },
  { key: "Static", icon: "📌", color: "#ea580c", bg: "#ffedd5" },
  { key: "Vividh", icon: "📚", color: "#0d9488", bg: "#ccfbf1" }
];

const EXTRA_SUBJECTS = [
  { key: "Current Affairs", icon: "📰", color: "#e11d48", bg: "#ffe4e6" },
  { key: "Maths", icon: "📐", color: "#2563eb", bg: "#dbeafe" },
  { key: "Reasoning", icon: "🧩", color: "#9333ea", bg: "#f3e8ff" },
  { key: "English", icon: "🔤", color: "#0891b2", bg: "#cffafe" },
  { key: "Computer", icon: "💻", color: "#475569", bg: "#f1f5f9" },
  { key: "Other", icon: "📂", color: "#64748b", bg: "#f1f5f9" }
];

const ALL_SUBJECTS_META = [...CORE_SUBJECTS, ...EXTRA_SUBJECTS];

/* =========================================================
   IN-MEMORY CACHE & STATE
========================================================= */
const db = {
  users: [],           // members collection
  subjects: [],        // subjects collection
  setStatuses: {},     // key: subId_authorId -> { subjectId, authorId, status, count }
  sets: {},            // key: subId_authorId -> { subjectId, authorId, status, questions: [] }
  attemptStatuses: {}, // key: subId_userId -> { subjectId, userId, submitted }
  attempts: {}         // key: subId_userId -> { ... }
};

let currentUser = null;
let activeTab = "create";
let createFormMode = "group"; // 'group' | 'single'
let timerInterval = null;
let countdownInterval = null;
let toastTimer = null;
let attemptSaveTimer = null;

// Sub-views
let builderSubjectId = null;
let editingQuestionId = null;

// Exam Center State
let examSubjectId = null;
let examAuthorId = null;
let examQIndex = 0;
let examAuthorIndices = {}; // Har friend ke last question number ki memory
let activeQuestionId = null;
let activeQMonoStart = 0;
let activeQWallStart = 0;
let activeQBaseSec = 0;
let activeQRemMs = {};
let examScreenMode = "runner"; // 'runner' | 'summary' | 'list' | 'filtered'
let filteredMode = null;       // 'unattempted' | 'marked'
let filteredQueue = [];
let filteredIdx = 0;

// History State
let historyFolder = null;      // null (Folder Home) | 'Group Test' | 'Polity' | ...
let historyGroupTypeFilter = "all";
let historySubjectId = null;
let historyInspectUserId = null;
let historyAuthorFilter = "all";
let historyStatusFilter = "all";

/* =========================================================
   HELPERS, LOADER, HAPTIC & TOAST
========================================================= */
let cbtBootBlocked=false;
let cbtStartupActive=false;
// Duration markers only. No identifiers, network reporting or persistent logs.
function cbtPerf(step){
  try{performance.clearMarks("gapshap-"+step);performance.mark("gapshap-"+step);}catch(_){}
}
let cbtStartupDelayTimer = null;
function cbtBeginStartup(label) {
  if (cbtStartupActive) return;
  cbtStartupActive = true;
  if (cbtStartupDelayTimer) { clearTimeout(cbtStartupDelayTimer); cbtStartupDelayTimer = null; }
  if (label) {
    const ov = document.getElementById("loader-overlay");
    const txt = document.getElementById("loader-text");
    if (txt) txt.textContent = label;
    if (ov) ov.classList.remove("hidden");
  } else {
    cbtStartupDelayTimer = setTimeout(() => {
      if (!cbtStartupActive) return;
      const ov = document.getElementById("loader-overlay");
      if (ov) ov.classList.remove("hidden");
    }, 1200);
  }
}
function cbtFinishStartup() {
  if (cbtStartupDelayTimer) { clearTimeout(cbtStartupDelayTimer); cbtStartupDelayTimer = null; }
  cbtStartupActive = false;
  setLoading(false);
}
function setLoading(show, text = "") {
  if(cbtStartupActive || (!show && cbtBootBlocked)) return;
  const label=document.getElementById("loader-text");
  if(show && label.textContent!==text) label.textContent=text;
  document.getElementById("loader-overlay").classList.toggle("hidden", !show);
}

function haptic() {
  // Vibration intentionally disabled for buttery-smooth zero-jhatka UX
}

function showToast(msg, type = "default") {
  const box = document.getElementById("toast-container");
  if (!box) return;
  box.innerHTML = `<div class="toast ${type === "success" ? "toast-success" : type === "warn" ? "toast-warn" : ""}">${esc(msg)}</div>`;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.innerHTML = ""; }, type === "warn" ? 6500 : 3500);
}

function esc(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escJs(str = "") {
  return String(str == null ? "" : str)
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, " ");
}

// Shared validation for manual imports, stored output and publication.
function cbtAnswer(value) {
  if (typeof value !== "string") return "";
  const m = value.trim().match(/^(?:(?:ans(?:wer)?|correct(?: option)?|उत्तर|सही उत्तर)\s*[:.-]\s*)?(?:\(([a-d])\)|([a-d]))[.)]?$/i);
  return m ? (m[1] || m[2]).toUpperCase() : "";
}
function cbtScalar(v) {
  return typeof v === "string" || Number.isFinite(v) ? String(v).trim() : "";
}
function cbtComparable(v) { return v.normalize("NFC").replace(/\s+/g," ").toLowerCase(); }
function cbtQuestion(item) {
  if (!item || typeof item !== "object") throw Error("Invalid question");
  const text = cbtScalar(item.text ?? item.question ?? item.q);
  const raw = item.options ?? item.opts ?? item;
  const options = Object.fromEntries(["A","B","C","D"].map(k => [k, cbtScalar(raw[k])]));
  const values = Object.values(options);
  const keys = [item.correct,item.answer,item.ans].filter(v => v != null).map(cbtAnswer);
  const correct = keys[0];
  if (!text || !correct || keys.some(k => k !== correct) || values.includes("") ||
      new Set(values.map(cbtComparable)).size !== 4) throw Error("Check answer, question and four distinct options");
  const id = item.id == null ? uid("pq") : cbtScalar(item.id);
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(id) || Object.hasOwn(Object.prototype,id)) throw Error("Invalid question ID");
  const q = { id, text, options, correct };
  const exp = cbtScalar(item.explanation ?? item.trick ?? item.exp ?? item.solution ?? item.sol ?? item.description ?? item.desc ?? item.definition ?? item.detail ?? item.details ?? item.note);
  if (exp) q.explanation = exp;
  const revLine=cbtScalar(item.revisionLine??item.shortLine??item.revision);
  if(revLine)q.revisionLine=revLine;
  for (const k of ["section","examTag","topic"]) if (cbtScalar(item[k])) q[k] = cbtScalar(item[k]);
  return q;
}
function cbtHeldRows() {
  if (!cbtValid(cbtSession())) return [];
  const items = JSON.parse(localStorage.getItem(cbtOwnerKey("cbt_held_v18")) || "[]");
  if (!Array.isArray(items)) throw Error("Invalid local review data");
  return items;
}
// Store only question fields, never whole responses, headers or provider settings.
function cbtHoldRows(rows) {
  if (!cbtValid(cbtSession())) return false;
  try {
    const clean = v => typeof v === "string" || Number.isFinite(v) ? v : null;
    const batch = rows.map(r => ({
      id:clean(r?.id),text:clean(r?.text ?? r?.question ?? r?.q),
      options:Object.fromEntries(["A","B","C","D"].map((k,i)=>[k,clean(r?.options?.[k] ?? r?.options?.[i] ?? r?.opts?.[k] ?? r?.opts?.[i] ?? r?.[k])])),
      correct:clean(r?.correct),answer:clean(r?.answer),ans:clean(r?.ans),
      revisionLine:clean(r?.revisionLine??r?.shortLine??r?.revision),section:clean(r?.section),explanation:clean(r?.explanation ?? r?.exp ?? r?.solution)
    })).filter(r=>r.text || Object.values(r.options).some(v=>v != null));
    const held = cbtHeldRows(), keys = new Set(held.map(x=>JSON.stringify(x)));
    for (const row of batch) {
      const key = JSON.stringify(row);
      if (/AIza[\w-]{20}|sk-[\w-]{16}|bearer\s+|api[_ -]?key\s*[:=]/i.test(key)) throw Error();
      if (!keys.has(key)) held.push(row);
      keys.add(key);
    }
    const data = JSON.stringify(held);
    if (!batch.length || data.length > 500000) throw Error();
    localStorage.setItem(cbtOwnerKey("cbt_held_v18"),data);
    return batch.length === rows.length;
  } catch (_) { return false; }
}
function cbtReviewHeld() {
  const owner = cbtSession();
  if (!cbtValid(owner)) return;
  try {
    const held = cbtHeldRows();
    if (!held.length) return showToast("No incomplete imports on this device.","info");
    openModal("Incomplete imports",`<p>Local question fields only. Copy, repair and re-import manually. Missing explanations need review.</p>
      <textarea readonly rows="10" style="width:100%" aria-label="Incomplete questions">${esc(JSON.stringify(held,null,2))}</textarea>
      <button class="btn btn-outline" id="held-clear">Clear local review list</button>`);
    document.getElementById("held-clear").onclick = () => {
      if (!cbtValid(owner) || !confirm("Remove these local copies? Saved question banks stay unchanged.")) return;
      try {
        if (JSON.stringify(cbtHeldRows()) !== JSON.stringify(held)) return cbtReviewHeld();
        localStorage.removeItem(cbtOwnerKey("cbt_held_v18"));
        closeModal();
      } catch (_) { showToast("Could not clear local copies.","warn"); }
    };
  } catch (_) { showToast("Local review unavailable.","warn"); }
}
function cbtQuestions(rows, partial = false) {
  if (!Array.isArray(rows)) throw Error("Question list required");
  const ids = new Set(), texts = new Set(), rejected = [], valid = [];
  let repeats = 0;
  rows.forEach((row,i) => {
    try {
      const q = cbtQuestion(row);
      if (ids.has(q.id)) throw Error("Duplicate question ID");
      ids.add(q.id);
      const key = cbtComparable(q.text);
      if (texts.has(key)) repeats++;
      texts.add(key);
      valid.push(q);
    } catch (e) {
      if (!partial) throw Error("Row " + (i+1) + " · " + e.message);
      rejected.push(i+1);
    }
  });
  if (repeats) showToast(repeats + " repeated question text(s). Review intentional variants.", "warn");
  if (rejected.length) {
    const note = "Invalid or duplicate rows " + rejected.join(", ");
    const backed = cbtHoldRows(rejected.map(i=>rows[i-1]));
    showToast(note + (backed ? ". Check Account → Incomplete imports." : ". Backup incomplete. Keep original input."), "warn");
    if (!valid.length || !confirm(note + ". Exclude these rows and review only the valid subset?")) return [];
  }
  if (partial) {
    const missing = valid.filter(q=>!q.explanation).length;
    if (missing) showToast(missing + " explanations pending. Review before publishing.", "warn");
  }
  return valid;
}
function cbtCheckPaper(sub, sets) {
  const expected = sub.paperAuthors;
  if (expected) {
    const ids = getEligibleAuthorIdsForUser(sub,currentUser.id);
    if (ids.length !== sets.length || sets.some(({user,set},i) =>
      ids[i] !== user.id ||
      (expected.find(a=>a.id===user.id)?.content && set.questions.some((q,j)=>
        expected.find(a=>a.id===user.id).content[j] !== cbtReviewToken({...q,correct:null}))) ||
      JSON.stringify(expected.find(a => a.id === user.id)?.questions) !== JSON.stringify(set.questions.map(q => q.id)))) return false;
  }
  const all = sets.flatMap(x => x.set.questions.map(q => q.id));
  return all.every(Boolean) && new Set(all).size === all.length;
}
async function cbtPublishPaper(sub, users, owner) {
  const ref = fs.collection("subjects").doc(sub.id);
  return fs.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().status !== "draft" || snap.data().archived) throw Error("Draft changed");
    const authors = [], rows = [];
    for (const u of users) {
      const doc = await tx.get(fs.collection("sets").doc(sub.id + "_" + u.id));
      const set = doc.exists && doc.data();
      if (!set || set.status !== "submitted" || !set.questions?.length ||
          set.questions.some(q => typeof q.id !== "string" || !q.id || !/^[A-D]$/.test(q.correct))) throw Error("Invalid or missing locked set");
      rows.push(...set.questions);
      authors.push({ id:u.id, name:u.name, questions:set.questions.map(q => q.id), content:set.questions.map(q=>cbtReviewToken({...q,correct:null})) });
    }
    cbtQuestions(rows);
    if (!cbtValid(owner)) throw Error("Session changed");
    const patch = {status:"live", paperAuthors:authors, updatedAt:Date.now()};
    tx.update(ref, patch);
    return patch;
  });
}

function uid(prefix = "id") {
  return prefix + "_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
}

function isSingleTest(sub) {
  return Boolean(sub && sub.testMode === "single");
}

function getTestSubjectKey(sub) {
  if (!sub || !isSingleTest(sub)) return "Group Test";
  return sub.category || "Other";
}

function getTestFolderKey(sub) {
  return "Group Test";
}

function getSubjectMeta(folderKey) {
  if (folderKey === "Group Test") {
    return { key: "Group Test", icon: "👥", color: "#4f46e5", bg: "#eef2ff" };
  }
  return ALL_SUBJECTS_META.find((x) => x.key === folderKey) || { key: folderKey, icon: "📂", color: "#64748b", bg: "#f1f5f9" };
}

function getTestDisplayTitle(sub) {
  if (!sub) return "";
  if (isSingleTest(sub) && sub.category) {
    return `${sub.category} — ${sub.title}`;
  }
  return sub.title;
}

function getTestOwnerId(sub) {
  if (!sub) return null;
  if (sub.createdBy) return sub.createdBy;
  const adminU = db.users.find((u) => u.role === "admin");
  return adminU ? adminU.id : null;
}

function getUser(userId) {
  return db.users.find((u) => u.id === userId) || { id: userId, name: "Member" };
}

function getSetStatus(subjectId, authorId) {
  return db.setStatuses[`${subjectId}_${authorId}`] || { subjectId, authorId, status: "draft", count: 0 };
}

function getSet(subjectId, authorId) {
  const key = `${subjectId}_${authorId}`;
  if (!db.sets[key]) {
    db.sets[key] = { subjectId, authorId, status: "draft", questions: [] };
  }
  return db.sets[key];
}

function getAttempt(subjectId, userId) {
  return db.attempts[`${subjectId}_${userId}`] || null;
}

function hasSubmittedStatus(subjectId, userId) {
  const st = db.attemptStatuses[`${subjectId}_${userId}`];
  const att = getAttempt(subjectId, userId);
  return Boolean((st && st.submitted) || (att && att.submittedAt));
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function cbtCalcNegDeduction(wrong, negMark) {
  const w = Number(wrong) || 0;
  const nm = Number(negMark) || 0;
  if (w <= 0 || nm <= 0) return 0;
  if (Math.abs(nm - 0.33) < 0.005) return w / 3;
  return w * nm;
}

function stopAllTimers() {
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  if (countdownInterval) { clearInterval(countdownInterval); countdownInterval = null; }
}

function setExamChrome(isExamActive) {
  if (cbtOffline() && !cbtNet.pending && currentUser && !cbtLeaving) {
    cbtExamSignal(isExamActive && cbtOpenTimedExam() ? "Offline · Timer running" : "Offline · Showing cached data");
  } else if (!cbtOffline()) {
    cbtExamSignal("");
  }
  document.getElementById("app-topbar").classList.toggle("hidden", isExamActive);
  document.getElementById("bottom-nav").classList.toggle("hidden", isExamActive);
  document.getElementById("main-view").classList.toggle("exam-container", isExamActive);
}

function updateLiveNavDot() {
  const hasLive = db.subjects.some((s) => s.status === "live");
  const dot = document.getElementById("live-badge-dot");
  if (dot) dot.classList.toggle("hidden", !hasLive);
}

function getRemainingSeconds(sub, attempt) {
  if (!sub || !attempt) return 0;
  if (typeof cbtGetTrueElapsedSec === "function") {
    const elapsed = cbtGetTrueElapsedSec(`live_${sub.id}`, attempt);
    return Math.max(0, sub.timeMin * 60 - elapsed);
  }
  const elapsed = Math.floor((Date.now() - attempt.startedAt) / 1000);
  return Math.max(0, sub.timeMin * 60 - elapsed);
}

function formatClock(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatQTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${rem}s`;
}

function formatExamDate(sub) {
  if (sub && sub.examDate) {
    const parts = String(sub.examDate).split("-");
    if (parts.length === 3) {
      const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      if (!isNaN(d.getTime())) {
        return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
      }
    }
    return sub.examDate;
  }
  const ts = sub && (sub.startTimeMs || sub.createdAt);
  if (!ts) return "";
  return new Date(ts).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function isSubjectTimeLocked(sub) {
  if (!sub.startTimeMs) return false;
  const nowMs = typeof cbtNowMs === "function" ? cbtNowMs() : Date.now();
  return nowMs < sub.startTimeMs;
}

function getEligibleAuthorIdsForUser(sub, userId) {
  if (sub?.paperAuthors) {
    if (isSingleTest(sub) && getTestOwnerId(sub) === userId && sub.allowAdminAttempt === false) return [];
    return sub.paperAuthors.filter(a => isSingleTest(sub) || a.id !== userId).map(a => a.id);
  }
  if (!sub) return [];
  if (isSingleTest(sub)) {
    const ownerId = getTestOwnerId(sub);
    if (ownerId && userId === ownerId && sub.allowAdminAttempt === false) return [];
    return db.users
      .filter((u) => {
        const st = getSetStatus(sub.id, u.id);
        return st.status === "submitted" && st.count > 0;
      })
      .map((u) => u.id);
  }
  return db.users
    .filter((u) => u.id !== userId)
    .filter((u) => {
      const st = getSetStatus(sub.id, u.id);
      return st.status === "submitted" && st.count > 0;
    })
    .map((u) => u.id);
}

function getEligibleSetsForUser(subId, userId) {
  const sub = db.subjects.find((s) => s.id === subId);
  if (!sub) return [];
  if (sub.paperAuthors) return getEligibleAuthorIdsForUser(sub,userId).map(id => ({
    user: db.users.find(u => u.id === id) || sub.paperAuthors.find(a => a.id === id),
    set: db.sets[subId + "_" + id]
  })).filter(x => x.set?.status === "submitted" && x.set.questions?.length);
  if (isSingleTest(sub)) {
    const ownerId = getTestOwnerId(sub);
    if (ownerId && userId === ownerId && sub.allowAdminAttempt === false) return [];
    return db.users
      .map((u) => ({ user: u, set: db.sets[`${subId}_${u.id}`] }))
      .filter((item) => item.set && item.set.status === "submitted" && item.set.questions.length > 0);
  }
  return db.users
    .filter((u) => u.id !== userId)
    .map((u) => ({ user: u, set: db.sets[`${subId}_${u.id}`] }))
    .filter((item) => item.set && item.set.status === "submitted" && item.set.questions.length > 0);
}

/* =========================================================
   CLOUD DATA FETCHERS (ZERO-LEAK SAFE QUERIES)
========================================================= */
async function loadMembersOnly() {
  const owner = cbtSession();
  if (!cbtValid(owner)) return;
  const snap = await fs.collection("members").orderBy("createdAt", "asc").get();
  if (!cbtValid(owner)) return;
  db.users = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
}

let cbtCoreLoadPromise = null;
let cbtLastCoreLoadMs = 0;

async function loadCoreData(startup=false) {
  const owner = cbtSession();
  if (!cbtValid(owner)) return;
  if (cbtCoreLoadPromise) return cbtCoreLoadPromise;
  cbtCoreLoadPromise = (async () => {
    if(startup && typeof fs.collection("members").onSnapshot==="function"){
      await startRealtimeCoreSync(true);
      if(cbtValid(owner)){
        cbtLastCoreLoadMs=Date.now();
        saveCoreCache();
      }
      return;
    }
    const [memSnap, subSnap, stSnap, attStSnap] = await Promise.all([
      fs.collection("members").orderBy("createdAt", "asc").get(),
      fs.collection("subjects").orderBy("createdAt", "asc").get(),
      fs.collection("setStatus").get(),
      fs.collection("attemptStatus").get()
    ]);

    if (!cbtValid(owner)) return;
    db.users = memSnap.docs.map((d) => ({ ...d.data(), id: d.id }));
    db.subjects = gsPublished57(subSnap.docs.map((d) => ({ ...d.data(), id: d.id })),subSnap,"group");

    db.setStatuses = {};
    stSnap.forEach((d) => { db.setStatuses[d.id] = d.data(); });

    db.attemptStatuses = {};
    attStSnap.forEach((d) => { db.attemptStatuses[d.id] = d.data(); });

    if (currentUser) {
      const fresh = db.users.find((u) => u.id === currentUser.id);
      if (fresh) currentUser = fresh;
      else if (!memSnap.metadata?.fromCache) return cbtLogout();
    }
    cbtLastCoreLoadMs = Date.now();
    saveCoreCache();
  })().finally(() => {
    if (cbtValid(owner)) cbtCoreLoadPromise = null;
  });
  return cbtCoreLoadPromise;
}

async function fetchMySet(subId) {
  const owner = cbtSession();
  if (!cbtValid(owner)) return;
  const key = `${subId}_${currentUser.id}`;
  const doc = await fs.collection("sets").doc(key).get();
  if (!cbtValid(owner)) return;
  if (doc.exists) {
    db.sets[key] = doc.data();
  } else {
    db.sets[key] = { subjectId: subId, authorId: currentUser.id, status: "draft", questions: [] };
  }
  return db.sets[key];
}

async function saveMySetToCloud(subId,candidate=null) {
  const owner = cbtSession();
  if (!cbtValid(owner)) return;
  const key = `${subId}_${currentUser.id}`;
  const setObj = candidate || getSet(subId, currentUser.id);
  const statusObj = {
    subjectId: subId,
    authorId: currentUser.id,
    status: setObj.status,
    count: setObj.questions.length,
    updatedAt: Date.now()
  };

  const batch = fs.batch();
  batch.set(fs.collection("sets").doc(key), setObj);
  batch.set(fs.collection("setStatus").doc(key), statusObj);
  await batch.commit();
  if (!cbtValid(owner)) return;

  db.setStatuses[key] = statusObj;
}

async function fetchLiveExamData(subId) {
  const owner = cbtSession();
  if (!cbtValid(owner)) return;
  const sub = db.subjects.find((s) => s.id === subId);
  const eligibleIds = getEligibleAuthorIdsForUser(sub, currentUser.id);

  const setPromises = eligibleIds.map(async (authorId) => {
    const key = `${subId}_${authorId}`;
    const doc = await fs.collection("sets").doc(key).get();
    if (!cbtValid(owner)) return;
    if (doc.exists) db.sets[key] = doc.data();
  });

  const attKey = `${subId}_${currentUser.id}`;
  const attPromise = fs.collection("attempts").doc(attKey).get().then((doc) => {
    if (!cbtValid(owner)) return;
    if (doc.exists) db.attempts[attKey] = doc.data();
  });

  await Promise.all([...setPromises, attPromise]);
  if (!cbtValid(owner)) return;
}

function cbtSyncLiveActivePack(subId) {
  if (!currentUser || !subId || typeof cbtSaveActiveExamPack !== "function") return;
  const key = `${subId}_${currentUser.id}`;
  const att = db.attempts[key];
  if (!att || att.submittedAt) return;
  const sets = getEligibleSetsForUser(subId, currentUser.id);
  if (!sets.length) return;
  const setsByKey = {};
  sets.forEach(({ user, set }) => { setsByKey[`${subId}_${user.id}`] = set; });
  const cleanAtt = { ...att };
  delete cleanAtt._submitting;
  delete cleanAtt._monoStart;
  delete cleanAtt._baseElapsed;
  delete cleanAtt._maxElapsed;
  cbtSaveActiveExamPack("live", subId, { setsByKey, attempt: cleanAtt });
}

// One queue per in-memory attempt. Rules compare the acknowledged revision.
const cbtAttemptWrites = new WeakMap();
function cbtWriteAttempt(key, att, final = false) {
  const owner = cbtSession();
  const copy = JSON.parse(JSON.stringify(att));
  for (const k of Object.keys(copy)) if (k.startsWith("_")) delete copy[k];
  const prior = cbtAttemptWrites.get(att) || Promise.resolve();
  const pending = prior.catch(() => {}).then(async () => {
    if (!cbtValid(owner) || db.attempts[key] !== att) throw Error("Stale attempt");
    if (att._remoteConflict) throw Error(att._remoteConflict);
    if ((copy.userId && copy.userId !== owner.uid) || (copy.subjectId && key !== copy.subjectId+"_"+owner.uid))
      throw Error("Attempt identity changed");
    if (!final && att.submittedAt) return;
    copy.revision = (att.revision || 0) + 1;
    const ref = fs.collection("attempts").doc(key);
    try {
      if (final) {
        const batch = fs.batch();
        batch.set(ref,copy);
        batch.set(fs.collection("attemptStatus").doc(key), {
          subjectId:copy.subjectId, userId:owner.uid, submitted:true, submittedAt:copy.submittedAt
        });
        await batch.commit();
      } else await ref.set(copy);
    } catch (err) {
      if (["permission-denied","failed-precondition"].includes(err?.code) && cbtValid(owner)) {
        const snap = await ref.get({source:"server"}).catch(()=>null);
        const remote = snap?.exists && snap.data();
        if (remote && cbtValid(owner) && db.attempts[key] === att &&
            (remote.submittedAt || remote.startedAt !== copy.startedAt || (remote.revision || 0) >= copy.revision)) {
          att._remoteConflict = remote.submittedAt ? "Already submitted elsewhere. Reload History." :
            "Newer attempt detected. Local edits are unsynced. Note your answers before reloading.";
        }
      }
      throw err;
    }
    if (cbtValid(owner) && db.attempts[key] === att) {
      att.revision = copy.revision;
      if (!final && !att.submittedAt && examSubjectId === att.subjectId) cbtSaveExamShieldNow(false);
    }
  });
  cbtAttemptWrites.set(att,pending);
  return pending;
}
function cbtApplyLiveBackup(att,snap) {
  if (!snap || !att || att.submittedAt || snap.startedAt !== att.startedAt ||
      (snap.revision || 0) !== (att.revision || 0)) return false;
  const ts = Number(snap.editedAt ?? snap.savedAt);
  if (!(ts > (att.updatedAt || 0))) return false;
  att.answers = {...snap.answers};
  att.marked = {...snap.marked};
  att.updatedAt = ts;
  return true;
}
// A retry must never replace another run or increment a completed run again.
async function cbtPrivateCommit(ref, data, field, owner) {
  const started = data[field].startedAt;
  if (!Number.isFinite(started)) throw Error("Missing run identity");
  if (typeof fs.runTransaction !== "function") {
    await ref.set(data);
    return { data, fresh:true };
  }
  return fs.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!cbtValid(owner)) throw Error("Session changed");
    const remote = snap.exists ? snap.data() : null;
    if(field==="lastAttempt" && data.pyqId){
      const marker=await tx.get(fs.collection("pyqMeta").doc(data.pyqId));
      if(!cbtValid(owner)||!marker.exists || marker.data().retired57)throw Error("This test is no longer published.");
    }
    if (remote?.[field]?.startedAt === started) return { data:remote, fresh:false };
    if ((field === "attempt" && !remote) || (remote?.attemptCount || 0) !== data.attemptCount-1 ||
        remote?.[field]?.startedAt > started || remote?.history?.some(h => h.startedAt === started))
      throw Error("Another run changed the record. Reload before retry.");
    if (field === "lastAttempt" && remote) {
      data = { ...remote, ...data, history:[...(remote.history || []), data.history.at(-1)] };
    }
    if (field === "attempt") {
      data = { ...remote, attempt:data.attempt, bestPercent:data.bestPercent,
        status:data.status, attemptCount:data.attemptCount };
    }
    tx.set(ref,data);
    return { data, fresh:true };
  });
}

function scheduleAttemptCloudSave(subId) {
  if (!currentUser || !subId) return;
  const liveKey = `${subId}_${currentUser.id}`;
  const liveAtt = db.attempts[liveKey];
  if (liveAtt && !liveAtt.submittedAt) {
    liveAtt.updatedAt = Math.max(Date.now(), (liveAtt.updatedAt || 0) + 1);
    cbtSyncLiveActivePack(subId);
  }
  if (attemptSaveTimer) clearTimeout(attemptSaveTimer);
  if(cbtOffline()||cbtNet.pending){cbtSaveExamShieldNow(false);return;}
  const owner = cbtSession();
  attemptSaveTimer = setTimeout(async () => {
    if (!cbtValid(owner)) return;
    if (!currentUser) return;
    const key = `${subId}_${currentUser.id}`;
    const att = db.attempts[key];
    if (!att || att.submittedAt||att._submitting||cbtOffline()||cbtNet.pending) return;
    try {
      await cbtWriteAttempt(key,att);
    } catch (err) {
      if (cbtValid(owner)) showToast(att._remoteConflict || "Attempt not synced. Keep your backup and reconnect or reload.", "warn");
    }
  }, 500);
}

const cbtHistoryJobs = new Map();
function fetchHistorySubjectData(subId) {
  const owner = cbtSession();
  if (!cbtValid(owner)) return Promise.resolve(false);
  const key = JSON.stringify([owner.epoch,owner.uid,subId,getCoreSig()]);
  if (!cbtHistoryJobs.has(key)) {
    const job = cbtFetchHistoryRows(subId).finally(() => cbtHistoryJobs.delete(key));
    cbtHistoryJobs.set(key,job);
  }
  return cbtHistoryJobs.get(key);
}

async function cbtFetchHistoryRows(subId) {
  const owner = cbtSession();
  if (!cbtValid(owner)) return;
  const sub = db.subjects.find((s) => s.id === subId);
  const myAttKey = `${subId}_${currentUser.id}`;
  const myAttDoc = await fs.collection("attempts").doc(myAttKey).get();
  if (!cbtValid(owner)) return;
  if (myAttDoc.exists) db.attempts[myAttKey] = myAttDoc.data();

  const canView = currentUser.role === "admin" || sub.status === "completed" || (myAttDoc.exists && myAttDoc.data().submittedAt);
  if (!canView) return false;

  const submittedAuthors = Object.values(db.setStatuses)
    .filter((st) => st.subjectId === subId && st.status === "submitted" && st.count > 0)
    .map((st) => st.authorId);

  const submittedUsers = Object.values(db.attemptStatuses)
    .filter((st) => st.subjectId === subId && st.submitted)
    .map((st) => st.userId);

  await Promise.all([
    ...submittedAuthors.map(async (aid) => {
      const k = `${subId}_${aid}`;
      const d = await gsRead57(()=>fs.collection("sets").doc(k).get(),()=>cbtValid(owner));
      if (!cbtValid(owner)) return;
      if (d.exists) db.sets[k] = d.data();
    }),
    ...submittedUsers.filter(id => id !== owner.uid).map(async (uidVal) => {
      const k = `${subId}_${uidVal}`;
      const d = await gsRead57(()=>fs.collection("attempts").doc(k).get(),()=>cbtValid(owner));
      if (!cbtValid(owner)) return;
      if (d.exists) db.attempts[k] = d.data();
    })
  ]);

  return cbtValid(owner);
}

/* =========================================================
   ROUTE MEMORY (SAME PAGE ON REFRESH)
========================================================= */
function saveRoute(routeObj) {
  if (!currentUser) return;
  try { sessionStorage.setItem("cbt_route", JSON.stringify({ ...routeObj, uid: currentUser.id })); } catch (_) {}
}

function getSavedRoute() {
  try { return JSON.parse(sessionStorage.getItem("cbt_route") || "null"); } catch (_) { return null; }
}

function clearSavedRoute() {
  try {
    sessionStorage.removeItem("cbt_route");
    sessionStorage.removeItem("cbt_route_v2");
    sessionStorage.removeItem("cbt_nav_stack_v2");
    sessionStorage.removeItem("cbt_blitz_reload_v1");
    sessionStorage.removeItem("cbt_rev_reload_v1");
    sessionStorage.removeItem("cbt_active_exam_pack_v1");
    sessionStorage.removeItem("cbt_pyq_idx_sess_v1");
    sessionStorage.removeItem("cbt_pyq_wrong_retry_v1");
    localStorage.removeItem("cbt_route");
    localStorage.removeItem("cbt_refresh_route_v2");
    localStorage.removeItem("cbt_pyq_exam_snap_v2");
    localStorage.removeItem("cbt_pq_exam_snap_v2");
  } catch (_) {}
}

/* =========================================================
   LOCAL METADATA CACHE (FAST LOAD ON SLOW NETWORK)
========================================================= */
let isAuthBusy = false;

let cbtCoreCacheTimer = null;

function getCoreSig() {
  const uSig = db.users.map((u) => `${u.id}:${u.name}:${u.role}`).join("|");
  const sSig = db.subjects
    .map((s) => `${s.id}:${!!s.archived}:${s.status}:${s.title}:${s.startTimeMs || 0}:${s.targetQ || 0}:${s.timeMin || 0}:${s.updatedAt || 0}`)
    .join("|");
  const stSig = Object.keys(db.setStatuses)
    .sort()
    .map((k) => {
      const v = db.setStatuses[k];
      return v ? `${k}:${v.status || ""}:${v.count || 0}:${v.updatedAt || 0}` : k;
    })
    .join("|");
  const attSig = Object.keys(db.attemptStatuses)
    .sort()
    .map((k) => {
      const v = db.attemptStatuses[k];
      return v ? `${k}:${v.submitted ? 1 : 0}:${v.submittedAt || 0}` : k;
    })
    .join("|");
  return `${uSig}#${sSig}#${stSig}#${attSig}`;
}

// Per-user local metadata cache (strictly scoped to authenticated fbUser.uid)
function cbtCoreCacheKey(uidVal) { return "cbt_core_cache_v28:" + (uidVal || ""); }
function cbtMemberCacheKey(uidVal) { return "cbt_member_cache_v28:" + (uidVal || ""); }

function cbtSaveMemberCache(memberObj) {
  if (!memberObj || !memberObj.id) return;
  try {
    localStorage.setItem(cbtMemberCacheKey(memberObj.id), JSON.stringify({ ...memberObj, _cachedAt: Date.now() }));
    localStorage.setItem("cbt_last_uid", memberObj.id);
    localStorage.setItem("cbt_last_user_badge", `${memberObj.name} • ${memberObj.role === "admin" ? "Admin" : "Student"}`);
    localStorage.setItem("cbt_last_user_admin", memberObj.role === "admin" ? "1" : "0");
  } catch (_) {}
}

function cbtReadMemberCache(uidVal) {
  if (!uidVal) return null;
  try {
    const raw = localStorage.getItem(cbtMemberCacheKey(uidVal));
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || obj.id !== uidVal) return null;
    return obj;
  } catch (_) { return null; }
}

function saveCoreCache() {
  if (!currentUser || !currentUser.id) return;
  cbtSaveMemberCache(currentUser);
  if (cbtCoreCacheTimer) clearTimeout(cbtCoreCacheTimer);
  const uidSnap = currentUser.id;
  cbtCoreCacheTimer = setTimeout(() => {
    cbtCoreCacheTimer = null;
    if (!currentUser || currentUser.id !== uidSnap) return;
    try {
      localStorage.setItem(
        cbtCoreCacheKey(uidSnap),
        JSON.stringify({
          uid: uidSnap,
          savedAt: Date.now(),
          users: db.users,
          subjects: db.subjects,
          setStatuses: db.setStatuses,
          attemptStatuses: db.attemptStatuses
        })
      );
    } catch (_) {}
  }, 180);
}

function loadCoreCache(uidVal) {
  const targetUid = uidVal || (currentUser && currentUser.id) || "";
  if (!targetUid) return false;
  try {
    const raw = localStorage.getItem(cbtCoreCacheKey(targetUid));
    if (!raw) return false;
    const c = JSON.parse(raw);
    if (!c || c.uid !== targetUid || !Array.isArray(c.users) || !Array.isArray(c.subjects)) return false;
    if (c.savedAt && Date.now() - c.savedAt > 7 * 24 * 60 * 60 * 1000) return false;
    db.users = c.users;
    db.subjects = c.subjects;
    db.setStatuses = c.setStatuses || {};
    db.attemptStatuses = c.attemptStatuses || {};
    return true;
  } catch (_) { return false; }
}

let cbtEpoch = 0, cbtLeaving = false, cbtFlushBuilder = null;
function cbtSession() {
  return { uid: currentUser?.id, epoch: cbtEpoch };
}
function cbtValid(s) {
  return !!s?.uid && !cbtLeaving && s.epoch === cbtEpoch && s.uid === currentUser?.id &&
    (!auth || !("currentUser" in auth) || auth.currentUser?.uid === s.uid);
}
function cbtNewPassword(value) {
  const v = String(value || "").trim();
  return /^\d{4}$/.test(v) || (v.length >= 6 && v.length <= 256 && !/^CBT_PIN_\d{4}$/.test(v));
}
function cbtOwnerKey(base) {
  return base + ":" + (currentUser?.id || "signed-out");
}
function cbtOwnerRead(storage, base) {
  if (!currentUser) return null;
  const key = cbtOwnerKey(base);
  const found = storage.getItem(key);
  if (found) return found;
  const legacy = storage.getItem(base);
  if (!legacy || JSON.parse(legacy)?.uid !== currentUser.id) return null;
  storage.setItem(key, legacy);
  storage.removeItem(base);
  return legacy;
}
function cbtForgetOldKey() {
  try { localStorage.removeItem("cbt_gemini_key"); } catch (_) {}
  try { sessionStorage.removeItem("cbt_gemini_key"); } catch (_) {}
}
function cbtEndSession() {
  cbtResetConnection(currentUser?.id||cbtNet.owner);
  cbtUnlockDelivery();
  if(typeof cbtEduCancel==="function")cbtEduCancel();
  cbtStartupActive=false;
  cbtForgetOldKey();
  if (cbtLeaving) return;
  // Persist local work before clearing state. Never write as the incoming user.
  if (currentUser) {
    for (const save of [cbtFlushBuilder, () => savePyqStudioDraft(true),
      cbtSavePyqAuditSessionSnap, () => cbtSaveExamShieldNow(false)]) {
      try { save?.(); } catch (_) {}
    }
  }
  if(currentUser){
    for(const key of ["cbt_route_v2","cbt_nav_stack_v2","cbt_work_v20"]){
      try{localStorage.removeItem(cbtOwnerKey(key));}catch(_){}
    }
    try{localStorage.removeItem(cbtCoreCacheKey(currentUser.id));}catch(_){}
    try{localStorage.removeItem(cbtMemberCacheKey(currentUser.id));}catch(_){}
  }
  cbtExitPrompt=null;cbtExamBackConfirmOpen=false;cbtDeferredCore=null;
  cbtDialogs.length = 0;
  cbtLeaving = true;
  ++cbtEpoch;
  currentUser = null;
  aiCachedKeyRaw=null;
  clearTimeout(attemptSaveTimer);
  clearTimeout(cbtCoreCacheTimer);
  stopRealtimeCoreSync();
  stopAllTimers();
  cbtCloudSyncReset();
  pyqAuditState = null;
  pyqStudio = null;
  pyqBulkQueue = [];
  cbtCoreLoadPromise = pqLoadPromise = pyqIndexLoadPromise = null;
  pyqBankLoadPromises = {};
  statsBankStates.clear();statsJobs.clear();gsShelf=null;statsLoadedForUid=null;cbtBankRevisions.clear();
  resetPersonalQuizzesCache();
  resetPyqCache();
  db.users = []; db.subjects = [];
  db.sets = {}; db.attempts = {}; db.setStatuses = {}; db.attemptStatuses = {};
  clearSavedRoute();
  try {
    localStorage.removeItem("cbt_has_session");
    localStorage.removeItem("cbt_last_uid");
    localStorage.removeItem("cbt_last_user_badge");
    localStorage.removeItem("cbt_last_user_admin");
  } catch (_) {}
  document.getElementById("app-screen").classList.remove("active");
  for (const id of ["main-view","modal-body","palette-content","user-badge","toast-container"]) {
    const node = document.getElementById(id);
    if (node) node.textContent = "";
  }
  for (const id of ["modal-overlay","palette-overlay"]) document.getElementById(id)?.classList.add("hidden");
}
async function cbtLogout() {
  if (cbtLeaving) return;
  cbtEndSession();
  try {
    await auth.signOut();
    location.reload();
  } catch (_) {
    setLoading(false);
    document.getElementById("login-screen").classList.add("active");
    const error = document.getElementById("login-error");
    error.textContent = "Sign-out failed. Retry before sharing this device.";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "Retry sign-out";
    retry.onclick = () => { cbtLeaving = false; cbtLogout(); };
    error.appendChild(retry);
  }
}

// Only the already authenticated setup account can finish an interrupted setup.
function cbtSetupMarker(value) {
  try {
    if (value === null) localStorage.removeItem("cbt_setup_v17");
    else if (value) localStorage.setItem("cbt_setup_v17",JSON.stringify(value));
    return JSON.parse(localStorage.getItem("cbt_setup_v17") || "null");
  } catch (_) { return null; }
}
async function cbtFinishSetup(user,name) {
  if (!user?.uid || !user.email || !name.trim()) throw Error("Setup details missing");
  const cfg = fs.collection("meta").doc("config");
  const member = fs.collection("members").doc(user.uid);
  return fs.runTransaction(async tx => {
    const config = await tx.get(cfg);
    if (config.exists && config.data().adminUid !== user.uid) throw Error("Another admin already exists.");
    const old = await tx.get(member);
    if (auth.currentUser?.uid !== user.uid) throw Error("Session changed");
    if (old.exists && (!config.exists || old.data().role !== "admin")) throw Error("Membership conflict.");
    const createdAt = Date.now();
    const profile = old.exists ? old.data() : {name,email:user.email,role:"admin",createdAt};
    const username = cbtUsername(user.email.split("@")[0]);
    if (!old.exists && username && user.email === cbtLoginAddress(username)) profile.username = username;
    if (!config.exists) tx.set(cfg,{adminUid:user.uid,createdAt});
    if (!old.exists) tx.set(member,profile);
    return {...profile,id:user.uid};
  });
}
async function cbtOfferSetupRecovery(user, same) {
  if (!user?.email) return false;
  const cfg = await fs.collection("meta").doc("config").get({source:"server"});
  const marker = cbtSetupMarker();
  if (!same() || (cfg.exists ? cfg.data().adminUid !== user.uid : marker?.email !== user.email)) return false;
  const card = document.getElementById("setup-card");
  document.getElementById("login-card").classList.add("hidden");
  card.classList.remove("hidden");
  document.getElementById("setup-name").value = marker?.email === user.email ? marker.name : "";
  const pin = document.getElementById("setup-pin");
  document.getElementById("resume-admin").classList.add("hidden");
  pin.value = "";
  const field = document.getElementById("setup-username");
  field.disabled = true;
  field.value = user.email.split("@")[0];
  pin.required = false;
  pin.disabled = true;
  document.getElementById("setup-error").textContent = "Resume setup with the signed-in admin. Your password stays unchanged.";
  document.getElementById("login-screen").classList.add("active");
  return true;
}

let cbtPrePaintedUid = "";

function cbtTryInstantPrePaintCreate() {
  try {
    if (currentUser || cbtLeaving || localStorage.getItem("cbt_has_session") !== "1") return false;
    if (typeof cbtLaunchKind === "function" && cbtLaunchKind(false) === "restore") return false;
    const lastUid = localStorage.getItem("cbt_last_uid") || "";
    if (!lastUid) return false;
    // Unfinished exams always land on Create tab and show the Exam Resume Alert popup cleanly
    const cachedMember = cbtReadMemberCache(lastUid);
    if (!cachedMember || !loadCoreCache(lastUid)) return false;

    currentUser = cachedMember;
    cbtPrePaintedUid = lastUid;
    document.getElementById("login-screen").classList.remove("active");
    document.getElementById("app-screen").classList.add("active");
    document.getElementById("user-badge").textContent =
      `${currentUser.name} • ${currentUser.role === "admin" ? "Admin" : "Student"}`;
    document.getElementById("btn-manage-users").classList.toggle("hidden", currentUser.role !== "admin");
    renderCreateTab();
    updateLiveNavDot();
    return true;
  } catch (_) {
    cbtPrePaintedUid = "";
    return false;
  }
}

async function cbtAuthChanged(fbUser,login=false) {
  if (cbtLeaving) return;
  if(cbtNet.owner && cbtNet.owner!==fbUser?.uid)cbtResetConnection(cbtNet.owner);

  // Seamless handoff if bootApp() already pre-painted the Create tab at 0ms!
  if (cbtPrePaintedUid) {
    const preUid = cbtPrePaintedUid;
    cbtPrePaintedUid = "";
    if (fbUser && fbUser.uid === preUid && currentUser && currentUser.id === preUid) {
      const gen = ++cbtEpoch;
      const same = () => gen === cbtEpoch && !cbtLeaving && auth.currentUser?.uid === fbUser.uid;
      cbtBootBlocked = false;
      cbtNet.fault = false;
      cbtNet.verified = cbtSession();
      cbtNet.interrupted = navigator.onLine === false;
      cbtFinishStartup();
      cbtEntered();
      if (typeof cbtBindAllNavWrappers === "function") cbtBindAllNavWrappers();
      if (typeof cbtBindExamShieldWrappers === "function") cbtBindExamShieldWrappers();
      if (typeof cbtResetNavRoot === "function" && (!cbtNavIdx || cbtNavIdx === 0)) {
        cbtResetNavRoot({ type: "tab", tab: activeTab || "create" });
      }
      if (typeof cbtCloudSyncLoad === "function") cbtCloudSyncLoad(false).catch(() => {});
      if (typeof startRealtimeCoreSync === "function") startRealtimeCoreSync(false);
      // Background fresh data & membership verification (surgical DOM update, zero flash!)
      const oldSig = getCoreSig();
      if (navigator.onLine !== false) {
        fs.collection("members").doc(fbUser.uid).get({ source: "server" }).then((doc) => {
          if (!same()) return;
          if (!doc.exists) { cbtLogout(); return; }
          const fresh = { ...doc.data(), id: fbUser.uid };
          const roleChanged = currentUser && currentUser.role && fresh.role && currentUser.role !== fresh.role;
          currentUser = fresh;
          cbtSaveMemberCache(fresh);
          const ub = document.getElementById("user-badge");
          if (ub) ub.textContent = `${currentUser.name} • ${currentUser.role === "admin" ? "Admin" : "Student"}`;
          document.getElementById("btn-manage-users").classList.toggle("hidden", currentUser.role !== "admin");
          if (roleChanged) location.reload();
        }).catch((err) => {
          if (same() && err && err.code === "permission-denied") cbtLogout();
        });
        loadCoreData().then(() => {
          if (!same()) return;
          updateLiveNavDot();
          if (getCoreSig() !== oldSig && activeTab === "create" && !builderSubjectId && !examSubjectId && !historySubjectId) {
            if (typeof refreshCreateTabDynamicSlots === "function") refreshCreateTabDynamicSlots();
          }
        }).catch(() => {});
      }
      if (typeof cbtCheckPendingExamShield === "function") {
        setTimeout(() => {
          if (same() && !cbtBlockedRoute && !cbtGuardMode() && !cbtDialogs.length) cbtCheckPendingExamShield();
        }, 180);
      }
      return;
    } else {
      // Signed out or different user -> wipe pre-painted UI immediately before normal flow
      currentUser = null;
      const mv = document.getElementById("main-view");
      if (mv) mv.textContent = "";
    }
  }

  if (currentUser && !(cbtBootBlocked && currentUser.id===fbUser?.uid)) {
    if (currentUser.id === fbUser?.uid) return;
    cbtEndSession();
    // A new document isolates all legacy global caches and outstanding callbacks.
    location.reload();
    return;
  }
  if (isAuthBusy) return;
  cbtBootBlocked=false;
  document.getElementById("boot-retry").classList.add("hidden");
  const gen = ++cbtEpoch;
  const same = () => gen === cbtEpoch && !cbtLeaving && auth.currentUser?.uid === fbUser?.uid;
  let bootError=false;
  cbtPerf("auth");
  cbtNet.fault=false;

  // Instant Cache-First Boot for returning authenticated members (0ms white splash!)
  const cachedMember = fbUser && !login ? cbtReadMemberCache(fbUser.uid) : null;
  const hasWarmCore = cachedMember ? loadCoreCache(fbUser.uid) : false;

  if (cachedMember && hasWarmCore) {
    currentUser = cachedMember;
    cbtNet.verified = cbtSession();
    cbtNet.interrupted = navigator.onLine === false;
    cbtFinishStartup();
    try {
      await enterAppScreen(true, false);
      if (!same()) return;
      cbtEntered();
      // Background server membership check when online
      if (navigator.onLine !== false) {
        fs.collection("members").doc(fbUser.uid).get({ source: "server" }).then((doc) => {
          if (!same()) return;
          if (!doc.exists) { cbtLogout(); return; }
          const fresh = { ...doc.data(), id: fbUser.uid };
          const roleChanged = currentUser && currentUser.role && fresh.role && currentUser.role !== fresh.role;
          currentUser = fresh;
          cbtSaveMemberCache(fresh);
          const ub = document.getElementById("user-badge");
          if (ub) ub.textContent = `${currentUser.name} • ${currentUser.role === "admin" ? "Admin" : "Student"}`;
          document.getElementById("btn-manage-users").classList.toggle("hidden", currentUser.role !== "admin");
          if (roleChanged) location.reload();
        }).catch((err) => {
          if (same() && err && err.code === "permission-denied") cbtLogout();
        });
      }
    } catch (err) {
      if (!same()) return;
      if (err && err.code === "permission-denied") return cbtLogout();
      cbtFinishStartup();
    }
    return;
  }

  cbtBeginStartup("");
  cbtStartupWatch(gen);
  try {
    if (!fbUser) {
      let cfgExists = true;
      try {
        const cfg = await cbtReadWithLimit(fs.collection("meta").doc("config").get());
        cfgExists = cfg.exists;
      } catch (_) {
        cfgExists = true; // Offline default: show normal login card
      }
      if (!same()) return;
      const pin = document.getElementById("setup-pin");
      document.getElementById("setup-username").disabled = false;
      document.getElementById("setup-username").value = "";
      pin.required = true;
      pin.disabled = false;
      pin.value = "";
      document.getElementById("setup-error").textContent = "";
      const pending = !cfgExists && cbtSetupMarker()?.email;
      document.getElementById("resume-admin").classList.toggle("hidden",!pending);
      try {
        localStorage.removeItem("cbt_has_session");
        localStorage.removeItem("cbt_last_user_badge");
        localStorage.removeItem("cbt_last_user_admin");
      } catch (_) {}
      document.getElementById("app-screen").classList.remove("active");
      document.getElementById("login-card").classList.toggle("hidden", !cfgExists);
      document.getElementById("setup-card").classList.toggle("hidden", cfgExists);
      document.getElementById("login-screen").classList.add("active");
      return;
    }
    const member = await cbtReadWithLimit(
      navigator.onLine === false
        ? fs.collection("members").doc(fbUser.uid).get()
        : fs.collection("members").doc(fbUser.uid).get({ source: "server" }).catch(() => fs.collection("members").doc(fbUser.uid).get())
    );
    if (!same()) return;
    if (!member.exists) {
      if (await cbtOfferSetupRecovery(fbUser,same)) return;
      if (same()) return cbtLogout();
      return;
    }
    if (cbtSetupMarker()?.email === fbUser.email) cbtSetupMarker(null);
    cbtPerf("member");
    currentUser = { ...member.data(), id: fbUser.uid };
    cbtSaveMemberCache(currentUser);
    cbtNet.verified=cbtSession();
    cbtNet.interrupted=navigator.onLine===false;
    await enterAppScreen(false,login);
  } catch (err) {
    if (!same()) return;
    if (fbUser && err.code === "permission-denied") return cbtLogout();
    bootError=true;
    cbtNetworkFailure();
  } finally {
    if (gen === cbtEpoch && !bootError) {
      cbtFinishStartup();
      cbtEntered();
      if(!cbtBootBlocked && !cbtBlockedRoute){
        cbtPerf("usable");
        const token=cbtViewToken();
        requestAnimationFrame(()=>{if(cbtViewValid(token))cbtPerf("frame");});
      }
    }
  }
}
function cbtStartupFailure(message) {
  cbtStartupActive=false;
  cbtBootBlocked=true;
  document.getElementById("login-screen").classList.remove("active");
  setLoading(true,message);
  document.getElementById("boot-retry").classList.remove("hidden");
}
// Start local SDK/Auth persistence initialization while the remaining scripts parse.
// The observer is attached only at boot, once the route and exam wrappers exist.
let cbtSdkState, cbtBootStarted=false;
function cbtInitSdkOnce(){
  if(cbtSdkState===undefined){
    cbtPerf("sdk-start");
    try { cbtSdkState=!!initFirebase(); }
    catch (_) { cbtSdkState=false; }
    cbtPerf("sdk-end");
  }
  return cbtSdkState;
}
async function bootApp() {
  if(cbtBootStarted)return;
  cbtBootStarted=true;
  clearTimeout(window.cbtAssetWait);
  cbtPerf("boot");
  document.getElementById("boot-retry").onclick=()=>location.reload();
  try {
    cbtForgetOldKey();
    if (!cbtInitSdkOnce()){
      if(typeof firebase==="undefined"){cbtNet.fault=true;return cbtStartupFailure("You're offline or Firebase SDK failed to load. Reconnect and tap Retry.");}
      return cbtStartupFailure("Firebase configuration unavailable.");
    }
    cbtTryInstantPrePaintCreate();
    cbtAttachEngineAuthListeners();
  } catch (_) { cbtStartupFailure("Startup failed. Reconnect and retry."); }
}

// FIRST-TIME ADMIN SETUP SUBMIT
document.getElementById("setup-admin-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = document.getElementById("setup-name").value.trim();
  const pin = document.getElementById("setup-pin").value.trim();
  const errEl = document.getElementById("setup-error");

  if (isAuthBusy || currentUser || cbtLeaving) return;
  const resume = auth.currentUser;
  if (!resume && !cbtNewPassword(pin)) {
    errEl.textContent = "Use a 4-digit PIN (e.g., 1234) or a password of at least 6 characters.";
    return;
  }

  setLoading(true, "Creating Admin account...");
  errEl.textContent = "";
  isAuthBusy = true;

  try {
    let user = resume;
    if (!user) {
      const username = cbtUsername(document.getElementById("setup-username").value.trim() || name);
      if (!username) {
        errEl.textContent = "Choose 2–24 English letters or digits, starting with a letter.";
        return;
      }
      const email = cbtLoginAddress(username);
      cbtSetupMarker({email,name});
      user = (await auth.createUserWithEmailAndPassword(email,pinToPassword(pin))).user;
    }
    const adminUid = user.uid;
    const profile = await cbtFinishSetup(user,name);
    if (auth.currentUser?.uid !== adminUid) return;
    cbtSetupMarker(null);

    document.getElementById("setup-card").classList.add("hidden");
    document.getElementById("login-card").classList.remove("hidden");

    if (auth.currentUser?.uid !== adminUid) return;
    document.getElementById("setup-pin").value = "";
    currentUser = profile;
    showToast("Admin account created! Add other members from Friends.", "success");
    await enterAppScreen(false,true);
  } catch (err) {
    console.error(err);
    errEl.textContent = auth.currentUser
      ? "Setup incomplete. Reconnect and retry with this account. No new UID is needed."
      : err.code === "auth/email-already-in-use" ? "Username unavailable. Resume your own interrupted setup or choose another."
      : "Setup failed. Verify connectivity and reload.";
  } finally {
    isAuthBusy = false;
    setLoading(false);
  }
});

document.getElementById("resume-admin").addEventListener("click",()=>{
  const marker = cbtSetupMarker();
  if (auth.currentUser || !marker?.email || isAuthBusy) return;
  document.getElementById("setup-card").classList.add("hidden");
  document.getElementById("login-card").classList.remove("hidden");
  document.getElementById("login-user").value = marker.email;
  document.getElementById("login-pin").focus();
});
// NORMAL LOGIN SUBMIT
document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (isAuthBusy || cbtLeaving || currentUser) return;
  const id = document.getElementById("login-user").value.trim();
  const field = document.getElementById("login-pin");
  const secret = field.value.trim();
  if (!id || !secret) return;
  const error = document.getElementById("login-error");
  error.textContent = "";
  isAuthBusy = true;
  ++cbtEpoch;
  cbtBeginStartup("Signing in…");
  try {
    const email = cbtLoginAddress(id);
    await auth.signInWithEmailAndPassword(email, pinToPassword(secret));
  } catch (_) {
    error.textContent = "Could not sign in. Check your username or old Login ID and password/PIN.";
  } finally {
    field.value = "";
    isAuthBusy = false;
  }
  if (auth.currentUser && !currentUser) await cbtAuthChanged(auth.currentUser,true);
  else if (!auth.currentUser) cbtFinishStartup();
});


async function enterAppScreen(fromCache = false,login=false) {
  const owner = cbtSession();
  cbtEntering=true;
  cbtNet.verified=owner;
  let unavailable=false;
  try {
    try { localStorage.setItem("cbt_has_session", "1"); } catch (_) {}
    // Only entered after the server membership check. Begin independent reads together.
    const core=fromCache?Promise.resolve():loadCoreData(true);
    const prefs=cbtCloudSyncLoad(false).then(()=>{if(cbtValid(owner))cbtPerf("preferences");}).catch(()=>{});
    const landing=cbtLaunchTarget(login);
    const selected=cbtNet.choice;
    if(!login && selected?.uid===owner.uid && landing.route?.type==="tab" && !landing.route.draft){
      landing.route={type:"tab",tab:selected.tab,uid:owner.uid,scrollY:0};landing.home=true;
    }
    const {route,home}=landing;
    if(!fromCache && route?.type==="tab" && ["stats","history"].includes(route.tab)){
      loadPyqIndex(false,true).catch(()=>{});

    }
    // Only a verified member can reach here. Private/PYQ routes have their own
    // sources. Keep membership revocation live while the group snapshots arrive.
    if(!fromCache){
      if(cbtStandaloneRoute(route)) cbtTrackCore(core,owner);
      else await core;
      if(!cbtValid(owner))return;
      // Stats joins the same preference read via ensureStatsDataLoaded.
      if(cbtNeedsStudyState(route))await prefs;
    }
    if (!cbtValid(owner)) return;
    const pendingV2 = route;
    const isFullScreenRestore = Boolean(
      pendingV2 &&
      (typeof cbtIsFullScreenRoute === "function"
        ? cbtIsFullScreenRoute(pendingV2)
        : (cbtIsExamRoute(pendingV2) || (pendingV2.type === "uvViewer" && !pendingV2.finished)))
    );
    if (isFullScreenRestore) setExamChrome(true);

    document.getElementById("login-screen").classList.remove("active");
    document.getElementById("app-screen").classList.add("active");
    document.getElementById("user-badge").textContent =
      `${currentUser.name} • ${currentUser.role === "admin" ? "Admin" : "Student"}`;
    document.getElementById("btn-manage-users").classList.toggle("hidden", currentUser.role !== "admin");
    if (!isFullScreenRestore && !pendingV2) setLoading(false);
    if (!cbtValid(owner)) return;
    cbtPerf("restore-start");
    await restoreSavedRoute(route,prefs,home);
    if(cbtValid(owner))cbtCheckDelivery();
    if (!cbtValid(owner)) return;
    cbtPerf("route");
    setLoading(false);
    if (fromCache) {
      const oldSig = getCoreSig();
      loadCoreData().then(() => {
        if (!cbtValid(owner)) return;
        if (!db.users.some((u) => u.id === currentUser.id)) {
          document.getElementById("btn-logout").click();
          return;
        }
        document.getElementById("user-badge").textContent =
          `${currentUser.name} • ${currentUser.role === "admin" ? "Admin" : "Student"}`;
        updateLiveNavDot();
        const tag = document.activeElement ? document.activeElement.tagName : "";
        const isRevOn =
          (typeof revQuizActive !== "undefined" && revQuizActive) ||
          (typeof pyqViewActive !== "undefined" && pyqViewActive) ||
          (typeof pyqStudio !== "undefined" && Boolean(pyqStudio)) ||
          (typeof pyqAuditState !== "undefined" && Boolean(pyqAuditState)) ||
          (typeof pyqReadState !== "undefined" && Boolean(pyqReadState)) ||
          (typeof pyqWrongRetryActiveSnap !== "undefined" && Boolean(pyqWrongRetryActiveSnap)) ||
          (typeof pqActiveQuiz !== "undefined" && Boolean(pqActiveQuiz)) ||
          (typeof cbtBlitzActive !== "undefined" && cbtBlitzActive) ||
          (typeof cbtUvActive !== "undefined" && cbtUvActive);
        const curStackTop = typeof cbtNavStack !== "undefined" && cbtNavStack && cbtNavStack[cbtNavIdx];
        const isPersonalSub =
          (typeof pqHistoryViewActive !== "undefined" && Boolean(pqHistoryViewActive)) ||
          Boolean(curStackTop && (curStackTop.type === "personalHistory" || curStackTop.type === "personalReview")) ||
          (typeof pqReviewQuizId !== "undefined" && Boolean(pqReviewQuizId));
        if (getCoreSig() !== oldSig && !builderSubjectId && !examSubjectId && !historySubjectId && !isPersonalSub && !isRevOn) {
          const savedY = typeof cbtGetScrollY === "function" ? cbtGetScrollY() : (window.scrollY || 0);
          if (activeTab === "create") {
            if (typeof refreshCreateTabDynamicSlots === "function" && refreshCreateTabDynamicSlots()) {
              // Surgical update preserves Admin form inputs & scroll
            } else if (!["INPUT", "TEXTAREA", "SELECT"].includes(tag)) {
              renderCreateTab();
              if (savedY > 0 && typeof cbtRestoreScroll === "function") cbtRestoreScroll(savedY);
            }
          } else if (!["INPUT", "TEXTAREA", "SELECT"].includes(tag)) {
            if (activeTab === "live") {
              renderLiveTab();
              if (savedY > 0 && typeof cbtRestoreScroll === "function") cbtRestoreScroll(savedY);
            } else if (activeTab === "history") {
              renderHistoryTab();
              if (savedY > 0 && typeof cbtRestoreScroll === "function") cbtRestoreScroll(savedY);
            } else if (activeTab === "stats" && typeof renderStatsTab === "function") {
              renderStatsTab(false);
            }
          }
        }
      }).catch(() => {});
    }
  } catch (err) {
    console.error(err);
    if (!cbtValid(owner)) return;
    if (err.code === "permission-denied") return cbtLogout();
    unavailable=true;
    stopRealtimeCoreSync();
    cbtNetworkFailure();
  } finally {
    if(cbtValid(owner)){cbtEntering=false;if(!unavailable)setLoading(false);}
  }
}

async function restoreSavedRoute() {
  const saved = getSavedRoute();
  const r = saved && saved.uid === currentUser.id ? saved : null;
  const tab = r && ["create", "live", "history", "stats"].includes(r.tab) ? r.tab : "create";
  activeTab = tab;
  document.querySelectorAll(".nav-item").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });
  updateLiveNavDot();

  if (r && r.view === "builder" && r.subId) {
    const sub = db.subjects.find((s) => s.id === r.subId && s.status === "draft" && !s.archived);
    if (sub && (!isSingleTest(sub) || currentUser.role === "admin")) {
      await openBuilder(r.subId);
      return;
    }
  }

  if (r && r.view === "exam" && r.subId) {
    const sub = db.subjects.find((s) => s.id === r.subId && s.status === "live");
    if (sub && !hasSubmittedStatus(sub.id, currentUser.id) && !isSubjectTimeLocked(sub)) {
      await startOrResumeExam(r.subId, r.authorId, r.qIndex);
      return;
    }
  }

  if (r && r.view === "historyReview" && r.subId && r.userId) {
    const sub = db.subjects.find((s) => s.id === r.subId && s.status !== "draft");
    if (sub) {
      historyFolder = getTestFolderKey(sub);
      historySubjectId = r.subId;
      historyInspectUserId = r.userId;
      historyAuthorFilter = r.authorFilter || "all";
      historyStatusFilter = r.statusFilter || "all";
      const unlocked = await fetchHistorySubjectData(r.subId);
      if (unlocked) { renderHistoryReview(); return; }
    }
  }

  if (r && r.view === "historySubject" && r.subId) {
    const sub = db.subjects.find((s) => s.id === r.subId && s.status !== "draft");
    if (sub) {
      historyFolder = getTestFolderKey(sub);
      await openHistorySubject(r.subId);
      return;
    }
  }

  if (r && r.view === "historyFolder" && r.folder) {
    historyFolder = r.folder;
    renderHistoryTab();
    return;
  }

  saveRoute({ view: "tab", tab });
  if (tab === "live") renderLiveTab();
  else if (tab === "history") renderHistoryTab();
  else if (tab === "stats" && typeof renderStatsTab === "function") return renderStatsTab();
  else renderCreateTab();
}

document.getElementById("btn-logout").addEventListener("click", cbtLogout);

document.querySelectorAll(".nav-item").forEach((btn) => {
  btn.addEventListener("click", () => {
    haptic(10);
    cbtCancelRestore();
    switchTab(btn.dataset.tab);
  });
});

async function switchTab(tab) {
  if(activeTab==="stats"&&tab!=="stats")gsCancel57(true);
  if(!cbtIsRestoring)cbtCancelRestore();
  const viewToken=cbtViewToken();
  if(cbtDeferredCore){
    // Route through the same retry UI instead of exposing an empty group list.
    return cbtRestoreRouteFast({type:"tab",tab});
  }
  stopAllTimers();
  if (typeof stopPersonalQuizMode === "function") stopPersonalQuizMode();
  if (typeof stopPyqMode === "function") stopPyqMode();
  activeQuestionId = null;
  setExamChrome(false);
  activeTab = tab;
  saveRoute({ view: "tab", tab });
  builderSubjectId = null;
  examSubjectId = null;
  historyFolder = null;
  historySubjectId = null;
  historyInspectUserId = null;
  if (typeof revQuizActive !== "undefined") revQuizActive = false;
  if (typeof pqReviewQuizId !== "undefined") pqReviewQuizId = null;
  if (typeof pqHistoryViewActive !== "undefined") pqHistoryViewActive = false;
  if (typeof pyqViewActive !== "undefined") pyqViewActive = false;
  if (typeof pyqReviewId !== "undefined") pyqReviewId = null;
  if (typeof pyqCurrentSubject !== "undefined") pyqCurrentSubject = null;
  if (typeof pyqReadState !== "undefined") pyqReadState = null;
  if (typeof pyqStudio !== "undefined") pyqStudio = null;
  if (typeof pyqAuditState !== "undefined" && pyqAuditState) { cbtSavePyqAuditSessionSnap(); pyqAuditState = null; }
  if (typeof cbtClearPyqWrongRetrySnap === "function") cbtClearPyqWrongRetrySnap();

  document.querySelectorAll(".nav-item").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });

  // Turant screen render karo (0ms buffer)
  updateLiveNavDot();
  window.scrollTo({ top: 0, behavior: "instant" });
  if (tab === "create") renderCreateTab();
  if (tab === "live") renderLiveTab();
  if (tab === "history") renderHistoryTab();
  if (tab === "stats" && typeof renderStatsTab === "function") return renderStatsTab();

  // Realtime onSnapshot live hone par har tab switch par 4 collections dobara download mat karo!
  const isLiveSynced = typeof cbtLiveReady !== "undefined" && cbtLiveReady && typeof cbtLiveUid !== "undefined" && currentUser && cbtLiveUid === currentUser.id;
  if (isLiveSynced && cbtLiveUnsubs.length===5 && !cbtNet.interrupted) {
    return;
  }
  const oldSig = getCoreSig();
  try {
    await loadCoreData();
    if(!cbtViewValid(viewToken))return;
    updateLiveNavDot();
    const tag = document.activeElement ? document.activeElement.tagName : "";
    const isRevOn =
      (typeof revQuizActive !== "undefined" && revQuizActive) ||
      (typeof pyqViewActive !== "undefined" && pyqViewActive) ||
      (typeof pqActiveQuiz !== "undefined" && Boolean(pqActiveQuiz)) ||
      (typeof cbtBlitzActive !== "undefined" && cbtBlitzActive) ||
      (typeof cbtUvActive !== "undefined" && cbtUvActive);
    if (activeTab === tab && !builderSubjectId && !examSubjectId && !historySubjectId && !historyFolder && !isRevOn && getCoreSig() !== oldSig) {
      const savedY = typeof cbtGetScrollY === "function" ? cbtGetScrollY() : (window.scrollY || 0);
      if (tab === "create") {
        if (typeof refreshCreateTabDynamicSlots === "function" && refreshCreateTabDynamicSlots()) {
          // Surgical slot update
        } else if (!["INPUT", "TEXTAREA", "SELECT"].includes(tag)) {
          renderCreateTab();
          if (savedY > 0 && typeof cbtRestoreScroll === "function") cbtRestoreScroll(savedY);
        }
      } else if (!["INPUT", "TEXTAREA", "SELECT"].includes(tag)) {
        if (tab === "live") { renderLiveTab(); if (savedY > 0 && typeof cbtRestoreScroll === "function") cbtRestoreScroll(savedY); }
        if (tab === "history") { renderHistoryTab(); if (savedY > 0 && typeof cbtRestoreScroll === "function") cbtRestoreScroll(savedY); }
        if (tab === "stats" && typeof renderStatsTab === "function") renderStatsTab(false);
      }
    }
  } catch (err) {
    console.error(err);
  }
}

/* =========================================================
   MODALS: SELF PIN CHANGE + ADMIN FRIENDS MANAGER
========================================================= */
// The top overlay owns keyboard focus. A nested overlay returns to its opener.
const cbtDialogs = [];
function cbtDialogItems(node) {
  return [...node.querySelectorAll('button,a[href],input,select,textarea,[tabindex]')]
    .filter(el => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length && !el.closest('[inert]'));
}
function cbtDialogShow(id) {
  const node = document.getElementById(id);
  node.classList.remove("hidden");
  const previous = cbtDialogs.find(entry => entry.node === node);
  if (!previous) cbtDialogs.push({node,trigger:document.activeElement});
  if (cbtDialogs.at(-1)?.node !== node) return;
  const focus = node.querySelector("[autofocus]") || cbtDialogItems(node)[0] || node;
  focus.focus?.({preventScroll:true});
}
function cbtDialogHide(id) {
  if(id==="modal-overlay" && typeof cbtEduCancel==="function"){
    for(const t of ["group","personal","pro"])cbtEduCancel("",t);
  }
  const node = document.getElementById(id);
  node.classList.add("hidden");
  node.querySelectorAll('input[type="password"]').forEach(field=>field.value="");
  const i = cbtDialogs.findIndex(entry => entry.node === node);
  if (i < 0) return;
  const [{trigger}] = cbtDialogs.splice(i,1);
  if (i !== cbtDialogs.length) return;
  const parent = cbtDialogs.at(-1)?.node;
  const fallback = parent || document.getElementById("main-view");
  const target = trigger?.isConnected && !trigger.disabled && (!parent || parent.contains(trigger)) ? trigger : fallback;
  target?.focus?.({preventScroll:true});
}
function cbtDialogKeys(ev) {
  // Prevent document shortcuts from reaching hidden dialogs and practice controls.
  if(cbtNet.preview||cbtNet.pending){ev.stopPropagation();return;}
  const node = cbtDialogs.at(-1)?.node;
  if (!node || ev.isComposing || node.classList.contains("hidden")) return;
  if (ev.key === "Escape") {
    ev.preventDefault();
    ev.stopPropagation();
    if (node.id === "palette-overlay") closePaletteDrawer();
    else closeModal();
    return;
  }
  if (ev.key !== "Tab") return;
  const items = cbtDialogItems(node);
  const i = items.indexOf(document.activeElement);
  if (i < 0 || (ev.shiftKey ? i === 0 : i === items.length-1)) {
    ev.preventDefault();
    (items[ev.shiftKey ? items.length-1 : 0] || node).focus();
  }
}
document.addEventListener("keydown",cbtDialogKeys,true);

function openModal(title, html) {
  document.getElementById("modal-title").textContent = title;
  document.getElementById("modal-body").innerHTML = html;
  cbtDialogShow("modal-overlay");
}

function closeModal() {
  cbtDialogHide("modal-overlay");
}

document.getElementById("modal-close").addEventListener("click", closeModal);

document.getElementById("btn-change-pin").addEventListener("click", () => {
  openModal(
    "Change PIN / Password",
    `<p class="muted" style="margin-bottom:12px;">${currentUser.username ? "Username" : "Login ID"}: <b>${esc(currentUser.username || currentUser.email)}</b><br>Set any 4-digit PIN or a 6+ character password.</p>
     <div class="form-group">
       <label>Current PIN / Password</label>
       <input type="password" id="old-pin-in" autocomplete="current-password" placeholder="Enter current PIN or password" />
     </div>
     <div class="form-group">
       <label>New PIN / Password</label>
       <input type="password" id="new-pin-in" autocomplete="new-password" placeholder="4-digit PIN or 6+ char password" />
     </div>
     <button class="btn btn-primary btn-full" onclick="updateMyPin()">Update PIN / Password</button>
     <button class="btn btn-outline btn-full" style="margin-top:8px;" onclick="cbtReviewHeld()">Incomplete imports</button>`
  );
});

async function updateMyPin() {
  const owner = cbtSession();
  if (!cbtValid(owner)) return;
  const oldPin = document.getElementById("old-pin-in").value.trim();
  const newPin = document.getElementById("new-pin-in").value.trim();
  if (!oldPin || !cbtNewPassword(newPin)) {
    showToast("Enter your current PIN/password and a new 4-digit PIN or 6+ char password.", "warn");
    return;
  }

  setLoading(true, "Updating password...");
  try {
    const user = auth.currentUser;
    const cred = firebase.auth.EmailAuthProvider.credential(user.email, pinToPassword(oldPin));
    await user.reauthenticateWithCredential(cred);
    if (!cbtValid(owner)) return;
    await user.updatePassword(pinToPassword(newPin));
    if (!cbtValid(owner)) return;
    closeModal();
    showToast("Your password has been updated!", "success");
  } catch (err) {
    if (!cbtValid(owner)) return;
    showToast("Current password or PIN is incorrect!", "warn");
  } finally {
    if (cbtValid(owner)) setLoading(false);
  }
}

document.getElementById("btn-manage-users").addEventListener("click", openFriendsModal);

async function openFriendsModal() {
  if(currentUser?.role!=="admin")return;
  if(cbtDeferredCore){
    const token=cbtViewToken();
    if(!await cbtWaitCore(token)||!cbtViewValid(token)||currentUser.role!=="admin")return;
  }
  const rows = db.users
    .map(
      (u, idx) => `
      <div class="friend-edit-row" style="grid-template-columns: 1fr auto;">
        <div><input type="text" id="uname_${idx}" value="${esc(u.name)}" placeholder="Name" /><small style="overflow-wrap:anywhere">${u.username ? "Username" : "Login ID"} · ${esc(u.username || u.email)}</small></div>
        ${
          u.role === "admin"
            ? `<span class="badge badge-locked" style="text-align:center;">Admin</span>`
            : `<button type="button" class="btn btn-sm btn-danger-outline" onclick="removeFriend('${escJs(u.id)}')">Remove</button>`
        }
      </div>`
    )
    .join("");

  openModal(
    `Friends Setup (${db.users.length} Members)`,
    `<p class="muted" style="margin-bottom:10px;">Add new members or update names. Every member can change their own PIN/password from the <b>PIN</b> button in the top bar.</p>
     ${rows}
     <button class="btn btn-primary btn-full" style="margin-top:6px;" onclick="saveFriendNames()">Save Names</button>

     <div class="add-friend-box">
       <div style="font-size:13.5px;font-weight:800;margin-bottom:8px;">+ Add New Member</div>
       <div class="grid-2" style="margin-bottom:8px;">
         <input type="text" id="new-friend-name" placeholder="Member name" />
         <input type="text" id="new-friend-username" aria-label="Username" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Username (defaults to name)" />
         <input type="password" id="new-friend-pin" autocomplete="new-password" placeholder="4-digit PIN or 6+ char password" />
       </div>
       <p class="muted">Username uses 2–24 English letters or digits, starting with a letter. Editing the display name keeps the username unchanged.</p>
       <button type="button" class="btn btn-success btn-sm btn-full" onclick="addNewFriend()">+ Add to Group</button>
     </div>`
  );
}

async function saveFriendNames() {
  const owner = cbtSession();
  if (!cbtValid(owner)) return;
  setLoading(true, "Saving names...");
  try {
    const batch = fs.batch();
    db.users.forEach((u, idx) => {
      const nEl = document.getElementById(`uname_${idx}`);
      if (!nEl) return;
      const n = nEl.value.trim();
      if (n && n !== u.name) {
        u.name = n;
        batch.update(fs.collection("members").doc(u.id), { name: n });
      }
    });
    await batch.commit();
    if (!cbtValid(owner)) return;
    currentUser = getUser(currentUser.id);
    document.getElementById("user-badge").textContent = `${currentUser.name} • Admin`;
    closeModal();
    showToast("Names updated!", "success");
    switchTab(activeTab);
  } catch (err) {
    if (!cbtValid(owner)) return;
    showToast("Failed to save.", "warn");
  } finally {
    if (cbtValid(owner)) setLoading(false);
  }
}

let cbtCreatingMember = false;
async function addNewFriend() {
  const owner = cbtSession();
  if (!cbtValid(owner) || currentUser.role !== "admin" || cbtCreatingMember) return;
  const name = document.getElementById("new-friend-name").value.trim();
  const pin = document.getElementById("new-friend-pin").value.trim();
  if (!name) { showToast("Enter the new member's name.", "warn"); return; }
  if (!cbtNewPassword(pin)) { showToast("Use a 4-digit PIN (e.g., 1234) or a 6+ character password.", "warn"); return; }

  const username = cbtUsername(document.getElementById("new-friend-username").value.trim() || name);
  if (!username) return showToast("Choose 2–24 English letters or digits, starting with a letter.", "warn");
  const email = cbtLoginAddress(username);
  if (db.users.some(u => cbtUsername(u.username) === username || u.email?.toLowerCase() === email))
    return showToast("Username unavailable. Choose another.", "warn");
  cbtCreatingMember = true;
  let created = false, linked = false;
  setLoading(true, "Creating friend account...");
  try {
    const secAuth = getSecondaryAuth();
    await secAuth.setPersistence(firebase.auth.Auth.Persistence.NONE);
    if (!cbtValid(owner)) return;
    const cred = await secAuth.createUserWithEmailAndPassword(email, pinToPassword(pin));
    const newUid = cred.user.uid;
    created = true;
    document.getElementById("new-friend-pin").value = "";
    await secAuth.signOut();
    if (!cbtValid(owner)) return;

    await fs.collection("members").doc(newUid).set({
      name,
      username,
      email,
      role: "student",
      createdAt: Date.now()
    });

    linked = true;
    if (!cbtValid(owner)) return;
    await loadCoreData();
    if (!cbtValid(owner)) return;
    haptic(15);
    showToast(`${name} added · Username ${username}`, "success");
    openFriendsModal();
    if (activeTab === "create") renderCreateTab();
  } catch (err) {
    if (!cbtValid(owner)) return;
    showToast(linked ? "Member saved. Reload Friends." :
      created ? "Auth account created. Verify membership by UID before retrying." :
      err.code === "auth/email-already-in-use" ? "Username unavailable. Choose another." :
      "Could not confirm account creation. Check Auth before retrying.", "warn");
  } finally {
    cbtCreatingMember = false;
    if (cbtValid(owner)) setLoading(false);
  }
}

async function removeFriend(userId) {
  const owner = cbtSession();
  if (!cbtValid(owner)) return;
  const target = getUser(userId);
  if (!confirm(`Remove "${target.name}" from the group? Their access will be revoked immediately.`)) return;

  setLoading(true, "Removing member...");
  try {
    await fs.collection("members").doc(userId).delete();
    if (!cbtValid(owner)) return;
    await loadCoreData();
    if (!cbtValid(owner)) return;
    showToast(`${target.name} removed from group`);
    openFriendsModal();
    if (activeTab === "create") renderCreateTab();
  } catch (err) {
    if (!cbtValid(owner)) return;
    showToast("Failed to remove member.", "warn");
  } finally {
    if (cbtValid(owner)) setLoading(false);
  }
}

/* =========================================================
   TAB 1: CREATE TEST (GROUP TEST + ADMIN SINGLE TEST)
========================================================= */
function setCreateFormMode(mode) {
  haptic(8);
  createFormMode = mode === "single" ? "single" : "group";
  renderCreateTab();
}

function buildCreateLiveNoticeHtml() {
  if(cbtDeferredCore)return "";
  const liveCount = db.subjects.filter((s) => s.status === "live").length;
  return liveCount > 0
    ? `<div class="live-notice-bar anim-in" onclick="switchTab('live')">
         <span>⚡ ${liveCount} ${liveCount === 1 ? "Test is" : "Tests are"} Live right now</span>
         <span>Open Live &rarr;</span>
       </div>`
    : "";
}

function buildCreateDraftListHtml() {
  if(cbtDeferredCore)return '<div data-await-core class="card" role="status" aria-label="Loading drafts"><span class="spinner"></span></div>';
  const isAdmin = currentUser && currentUser.role === "admin";
  const draftSubjects = db.subjects.filter((s) => s.status === "draft" && !s.archived);
  const archived = isAdmin ? db.subjects.filter(s => s.archived && s.status === "draft") : [];
  const restore = archived.length ? `<details class="card"><summary>Archived drafts (${archived.length})</summary>
    ${archived.map(s => `<div class="btn-row">${esc(s.title)} <button class="btn btn-sm btn-outline" onclick="cbtSetSubjectArchived('${escJs(s.id)}', false)">Restore</button></div>`).join("")}</details>` : "";
  return restore + (draftSubjects.length
    ? draftSubjects
        .slice()
        .reverse()
        .map((sub) => {
          const single = isSingleTest(sub);
          const folderKey = getTestSubjectKey(sub);
          const meta = getSubjectMeta(folderKey);
          const mySt = getSetStatus(sub.id, currentUser.id);
          const dateStr = formatExamDate(sub);

          const scheduleText = sub.startTimeMs
            ? `<span>Start Lock: ${new Date(sub.startTimeMs).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}</span>`
            : "";

          const typePill = single
            ? `<span class="cat-mini-pill" style="background:${meta.bg};color:${meta.color};">${meta.icon} Single • ${esc(folderKey)}</span>`
            : `<span class="cat-mini-pill" style="background:#eef2ff;color:#4f46e5;">👥 Group Test</span>`;

          if (single) {
            const ownerId = getTestOwnerId(sub) || currentUser.id;
            const ownerUser = getUser(ownerId);
            const ownerSt = getSetStatus(sub.id, ownerId);
            const isOwnerReady = ownerSt.status === "submitted";

            const actionRow = isAdmin
              ? `<div class="btn-row">
                   <button class="btn btn-sm btn-primary" onclick="openBuilder('${escJs(sub.id)}')">
                     ${isOwnerReady ? "View Questions" : "Add Questions / AI"} (${ownerSt.count}/${sub.targetQ})
                   </button>
                   <button class="btn btn-sm btn-success" onclick="changeSubjectStatus('${escJs(sub.id)}', 'live')">Publish Live</button>
                   <button class="btn btn-sm btn-danger-outline" onclick="deleteSubject('${escJs(sub.id)}')">Archive</button>
                 </div>`
              : `<div class="muted" style="font-size:12.5px;margin-top:8px;">⏳ Admin (${esc(ownerUser.name.split(" ")[0])}) is preparing this test — once live, it will appear in the <b>Live Test</b> tab.</div>`;

            return `
              <div class="card anim-in">
                <div class="card-header">
                  <div>
                    <div style="margin-bottom:5px;">${typePill}</div>
                    <h3>${esc(sub.title)}</h3>
                    <div class="meta-row">
                      ${dateStr ? `<span>📅 ${esc(dateStr)}</span>` : ""}
                      <span>Target: ${sub.targetQ} Qs</span>
                      <span>Time: ${sub.timeMin}m</span>
                      <span>+${sub.marksPerQ} / -${sub.negMark}</span>
                      ${scheduleText}
                    </div>
                  </div>
                  <span class="badge ${isOwnerReady ? "badge-live" : "badge-draft"}">${isOwnerReady ? "Ready" : "Draft"}</span>
                </div>

                <div class="status-chips">
                  <span class="chip ${isOwnerReady ? "ready" : ""}">
                    Admin (${esc(ownerUser.name.split(" ")[0])}): ${isOwnerReady ? `Final Ready (${ownerSt.count} Qs)` : `Draft (${ownerSt.count}/${sub.targetQ})`}
                  </span>
                </div>
                ${actionRow}
              </div>`;
          }

          // GROUP TEST DRAFT CARD
          const readyCount = db.users.filter((u) => getSetStatus(sub.id, u.id).status === "submitted").length;
          const chips = db.users
            .map((u) => {
              const s = getSetStatus(sub.id, u.id);
              const ok = s.status === "submitted";
              return `<span class="chip ${ok ? "ready" : ""}">
                ${esc(u.name.split(" ")[0])}: ${ok ? `Ready (${s.count})` : `Draft (${s.count}/${sub.targetQ})`}
              </span>`;
            })
            .join("");

          const adminControls = isAdmin
            ? `<button class="btn btn-sm btn-success" onclick="changeSubjectStatus('${escJs(sub.id)}', 'live')">Publish Live</button>
               <button class="btn btn-sm btn-danger-outline" onclick="deleteSubject('${escJs(sub.id)}')">Archive</button>`
            : "";

          return `
            <div class="card anim-in">
              <div class="card-header">
                <div>
                  <div style="margin-bottom:5px;">${typePill}</div>
                  <h3>${esc(sub.title)}</h3>
                  <div class="meta-row">
                    ${dateStr ? `<span>📅 ${esc(dateStr)}</span>` : ""}
                    <span>Target: ${sub.targetQ} Qs</span>
                    <span>Time: ${sub.timeMin}m</span>
                    <span>+${sub.marksPerQ} / -${sub.negMark}</span>
                    <span>Ready: ${readyCount}/${db.users.length}</span>
                    ${scheduleText}
                  </div>
                </div>
                <span class="badge badge-draft">Draft</span>
              </div>

              <div class="status-chips">${chips}</div>

              <div class="btn-row">
                <button class="btn btn-sm btn-primary" onclick="openBuilder('${escJs(sub.id)}')">
                  ${mySt.status === "submitted" ? "View My Set" : "Build My Set"} (${mySt.count}/${sub.targetQ})
                </button>
                ${adminControls}
              </div>
            </div>`;
        })
        .join("")
    : `<div class="card muted anim-in">No draft tests right now. Find active exams in <b>Live Test</b> and completed tests in <b>All Test</b>.</div>`);
}

function refreshCreateTabDynamicSlots() {
  if (!currentUser || activeTab !== "create" || builderSubjectId || examSubjectId) return false;
  const noticeSlot = document.getElementById("create-live-notice-slot");
  const listSlot = document.getElementById("create-draft-list-slot");
  if (!noticeSlot || !listSlot) return false;
  noticeSlot.innerHTML = buildCreateLiveNoticeHtml();
  listSlot.innerHTML = buildCreateDraftListHtml();
  return true;
}

function renderCreateTab() {
  cbtSetNavActiveTab("create");
  const view = document.getElementById("main-view");
  const isAdmin = currentUser.role === "admin";
  updateLiveNavDot();

  let adminForm = "";
  if (isAdmin) {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const isSingle = createFormMode === "single";

    const subjectSelectOptions = `
      <optgroup label="Core GK Subjects">
        ${CORE_SUBJECTS.map((s) => `<option value="${esc(s.key)}">${s.icon} ${esc(s.key)}</option>`).join("")}
      </optgroup>
      <optgroup label="Other Subjects">
        ${EXTRA_SUBJECTS.map((s) => `<option value="${esc(s.key)}">${s.icon} ${esc(s.key)}</option>`).join("")}
      </optgroup>`;

    adminForm = `
      <div class="card anim-in">
        <div class="section-title" style="margin-top:0;">+ Create Test (Admin)</div>

        <div class="mode-toggle-grid">
          <button type="button" class="mode-toggle-btn ${!isSingle ? "active" : ""}" onclick="setCreateFormMode('group')">
            <div class="mode-toggle-title">👥 Group Test</div>
            <div class="mode-toggle-sub">All members add their own sets → Group Folder</div>
          </button>
          <button type="button" class="mode-toggle-btn ${isSingle ? "active" : ""}" onclick="setCreateFormMode('single')">
            <div class="mode-toggle-title">👤 Single Test</div>
            <div class="mode-toggle-sub">Created by Admin only → Group Tests (👑 Badge)</div>
          </button>
        </div>

        <form id="create-subject-form">
          ${
            isSingle
              ? `<div class="grid-2">
                   <div class="form-group">
                     <label>Select Subject (Topic Badge)</label>
                     <select id="sub-category" required>${subjectSelectOptions}</select>
                   </div>
                   <div class="form-group">
                     <label>Chapter / Test Name</label>
                     <input type="text" id="sub-title" placeholder="e.g., Indian Constitution" required />
                   </div>
                 </div>`
              : `<div class="form-group">
                   <label>Group Test Heading</label>
                   <input type="text" id="sub-title" placeholder="e.g., Full GK Mix - Test 1" required />
                 </div>`
          }

          <div class="grid-2">
            <div class="form-group">
              <label>${isSingle ? "Total Questions Target" : "Questions per Member"}</label>
              <input type="number" id="sub-qcount" value="25" min="1" max="200" required />
            </div>
            <div class="form-group">
              <label>Total Exam Time (Min)</label>
              <input type="number" id="sub-time" value="${isSingle ? 20 : 60}" min="1" max="300" required />
            </div>
          </div>
          <div class="grid-2">
            <div class="form-group">
              <label>Marks per Correct Answer</label>
              <input type="number" id="sub-marks" value="1" step="0.5" min="0.5" required />
            </div>
            <div class="form-group">
              <label>Negative Marking</label>
              <select id="sub-neg">
                <option value="0">No Negative (0)</option>
                <option value="0.25">-0.25 per wrong (1/4 of 1m)</option>
                <option value="0.33">-1/3 per wrong (exact 0.333)</option>
                <option value="0.5">-0.50 per wrong (1/2 of 1m)</option>
                <option value="1">-1.00 per wrong</option>
              </select>
            </div>
          </div>
          <div class="grid-2">
            <div class="form-group">
              <label>Exam Date</label>
              <input type="date" id="sub-exam-date" value="${todayStr}" required />
            </div>
            <div class="form-group">
              <label>Test Start Time Lock (Optional)</label>
              <input type="datetime-local" id="sub-start-time" />
            </div>
          </div>

          ${
            isSingle
              ? `<label class="single-opt-check">
                   <input type="checkbox" id="sub-admin-attempt" checked />
                   <span>Allow Admin to attempt this test (join the leaderboard)</span>
                 </label>`
              : ""
          }

          <button type="submit" class="btn btn-primary btn-full">
            ${isSingle ? "Create Single Subject Test" : "Create Group Test"}
          </button>
        </form>
      </div>`;
  }

  const personalCard = typeof renderPersonalLauncherCardHtml === "function" ? renderPersonalLauncherCardHtml() : "";
  const pyqAdminCard = isAdmin && typeof renderPyqAdminLauncherHtml === "function" ? renderPyqAdminLauncherHtml() : "";
  view.innerHTML =
    `<div id="create-live-notice-slot">${buildCreateLiveNoticeHtml()}</div>` +
    adminForm +
    pyqAdminCard +
    personalCard +
    `<div class="section-title">Draft Tests (Question Entry)</div>` +
    `<div id="create-draft-list-slot">${buildCreateDraftListHtml()}</div>`;

  const form = document.getElementById("create-subject-form");
  if (form) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if(cbtOffline())return;
      const owner=cbtViewToken();
      if(cbtDeferredCore && (!await cbtWaitCore(owner)||!cbtViewValid(owner)||cbtOffline()))return;
      const startVal = document.getElementById("sub-start-time").value;
      const isSingle = createFormMode === "single";
      const titleVal = document.getElementById("sub-title").value.trim();
      const catEl = document.getElementById("sub-category");
      const adminChk = document.getElementById("sub-admin-attempt");
      const subId = uid("sub");

      const subObj = {
        title: titleVal,
        testMode: isSingle ? "single" : "group",
        category: isSingle && catEl ? catEl.value : "Group Test",
        chapter: isSingle ? titleVal : "",
        createdBy: currentUser.id,
        allowAdminAttempt: isSingle ? Boolean(adminChk && adminChk.checked) : true,
        targetQ: parseInt(document.getElementById("sub-qcount").value, 10),
        timeMin: parseInt(document.getElementById("sub-time").value, 10),
        marksPerQ: parseFloat(document.getElementById("sub-marks").value),
        negMark: parseFloat(document.getElementById("sub-neg").value),
        examDate: document.getElementById("sub-exam-date").value || "",
        startTimeMs: startVal ? new Date(startVal).getTime() : 0,
        status: "draft",
        createdAt: Date.now()
      };

      setLoading(true, isSingle ? "Creating single test..." : "Creating group test...");
      try {
        await fs.collection("subjects").doc(subId).set(subObj);
        await loadCoreData();
        haptic(15);
        showToast(
          isSingle ? `${subObj.category} Single Test created! Add questions manually or via AI.` : "New Group Test created!",
          "success"
        );
        renderCreateTab();
      } catch (err) {
        showToast("Could not create test.", "warn");
      } finally {
        setLoading(false);
      }
    });
  }
}

async function changeSubjectStatus(subId, newStatus) {
  const sub = db.subjects.find((s) => s.id === subId);
  if (!sub || sub.archived) return;
  const owner = cbtSession();
  let readyUsers;
  if (newStatus === "live") {
    readyUsers = db.users.filter((u) => {
      const st = getSetStatus(subId, u.id);
      return st.status === "submitted" && st.count > 0;
    });
    if (isSingleTest(sub)) {
      if (readyUsers.length < 1) {
        showToast("Lock your question set as 'Final Ready' first!", "warn");
        return;
      }
    } else if (readyUsers.length < 2) {
      showToast("At least 2 members must lock their sets as 'Final Ready'.", "warn");
      return;
    }
  }

  setLoading(true, "Updating test status...");
  try {
    if (newStatus === "live" && sub.status === "draft") {
      const patch = await cbtPublishPaper(sub,readyUsers,owner);
      if (!cbtValid(owner)) return;
      Object.assign(sub,patch);
    } else {
      if (newStatus === "draft" && Object.values(db.attemptStatuses).some(a => a.subjectId === subId)) throw Error("Attempts exist");
      const patch = newStatus === "draft" ? { status:newStatus, paperAuthors:null } : {status:newStatus};
      const ref = fs.collection("subjects").doc(subId);
      if (newStatus === "draft") {
        if (!sub.paperAuthors) throw Error("Legacy paper. Verify attempt history before reopening.");
        await fs.runTransaction(async tx => {
          const doc = await tx.get(ref);
          if (!doc.exists || doc.data().status !== "live") throw Error("Status changed");
          for (const u of db.users) {
            const status = await tx.get(fs.collection("attemptStatus").doc(subId + "_" + u.id));
            if (status.exists) throw Error("Attempt already started");
          }
          if (!cbtValid(owner)) throw Error("Session changed");
          tx.update(ref,patch);
        });
      } else await ref.update(patch);
      if (!cbtValid(owner)) return;
      Object.assign(sub,patch);
    }
    saveCoreCache();
    haptic(18);
    if (newStatus === "live") {
      showToast("Test is now Live!", "success");
      switchTab("live");
    } else if (newStatus === "completed") {
      showToast("Test completed! Saved in All Test → Group & Admin Tests.", "success");
      switchTab("history");
    } else {
      showToast("Test moved back to Draft");
      switchTab("create");
    }
  } catch (err) {
    console.error(err);
    showToast(err.message || "Failed to update status.", "warn");
  } finally {
    setLoading(false);
  }
}

async function deleteSubject(subId) {
  return cbtSetSubjectArchived(subId, true);
}

async function cbtSetSubjectArchived(subId, archived) {
  const owner = cbtSession();
  const sub = db.subjects.find(s => s.id === subId);
  if (!cbtValid(owner) || currentUser.role !== "admin" || !sub || sub.status !== "draft") return;
  const verb = archived ? "Archive" : "Restore";
  if (!confirm(`${verb} "${sub.title}" for all members? This changes draft visibility only. All sets, attempts, statuses and results stay intact.`)) return;
  setLoading(true, "Updating draft...");
  try {
    const ref = fs.collection("subjects").doc(subId);
    const patch = { archived, archivedAt: archived ? Date.now() : null };
    await fs.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!cbtValid(owner) || !snap.exists || snap.data().status !== "draft") throw Error("Draft unavailable");
      tx.update(ref, patch);
    });
    if (!cbtValid(owner)) return;
    const current = db.subjects.find(s => s.id === subId);
    if (current) Object.assign(current, patch);
  } catch (_) {
    if (cbtValid(owner)) showToast("Draft update failed. Refresh and retry.", "warn");
    return;
  } finally {
    if (cbtValid(owner)) setLoading(false);
  }
  showToast(archived ? "Draft archived. Restore from Create." : "Draft restored.", "success");
  if (activeTab === "create") renderCreateTab();
}

/* =========================================================
   PRIVATE QUESTION BUILDER (AUTO-GROW + BULK PASTE + AI)
========================================================= */
async function openBuilder(subId) {
  const screenOwner=cbtViewToken();
  const owner = cbtSession();
  if (!cbtValid(owner)) return;
  const sub = db.subjects.find((s) => s.id === subId);
  if (sub?.archived) return switchTab("create");
  if (sub && isSingleTest(sub) && currentUser.role !== "admin") {
    showToast("Only the Admin can edit questions in a Single Test.", "warn");
    return switchTab("create");
  }

  cbtSetNavActiveTab("create");
  builderSubjectId = subId;
  editingQuestionId = null;
  setLoading(true, "Loading your private draft...");
  try {
    await fetchMySet(subId);
    if(!cbtViewValid(screenOwner))return;
    if (!cbtValid(owner)) return;
    saveRoute({ view: "builder", tab: "create", subId });
    let pending;
    cbtTakeLaunchForm("builder_"+subId,d=>{
      const set=getSet(subId,owner.uid);
      if(set?.status==="submitted")return false;
      if(d.edit && (!d.original || JSON.stringify(set.questions.find(q=>q.id===d.edit))!==JSON.stringify(d.original))){
        showToast("Question changed. Review the current draft before editing.","warn");
        return false;
      }
      editingQuestionId=d.edit||null;
      pending=d;
      return true;
    });
    renderBuilderView();
    if(pending)cbtApplyFields({type:"builder"},pending);
  } catch (err) {
    if (!cbtValid(owner)) return;
    showToast("Could not load draft.", "warn");
  } finally {
    if(cbtViewValid(screenOwner))setLoading(false);
  }
}

function renderBuilderView() {
  const sub = db.subjects.find((s) => s.id === builderSubjectId);
  if (!sub || sub.archived || sub.status !== "draft") return switchTab("create");
  cbtSetNavActiveTab("create");

  const mySet = getSet(sub.id, currentUser.id);
  const editQ = editingQuestionId ? mySet.questions.find((q) => q.id === editingQuestionId) : null;
  const isLocked = mySet.status === "submitted";
  const single = isSingleTest(sub);
  const meta = getSubjectMeta(getTestSubjectKey(sub));

  const qListHtml = mySet.questions.length
    ? mySet.questions
        .map(
          (q, i) => `
          <div class="card anim-in" style="padding:13px;">
            <div class="card-header" style="margin-bottom:6px;">
              <strong style="white-space:pre-wrap;word-break:break-word;">Q${i + 1}. ${gsMathText(q.text)}</strong>
              ${
                !isLocked
                  ? `<div style="display:flex;gap:6px;flex-shrink:0;">
                       <button class="btn btn-sm btn-outline" onclick="editDraftQ('${escJs(q.id)}')">Edit</button>
                       <button class="btn btn-sm btn-danger-outline" onclick="deleteDraftQ('${escJs(q.id)}')">Del</button>
                     </div>`
                  : ""
              }
            </div>
            <div class="meta-row" style="margin:0;">
              <span><b>A:</b> ${gsMathText(q.options.A)}</span>
              <span><b>B:</b> ${gsMathText(q.options.B)}</span>
              <span><b>C:</b> ${gsMathText(q.options.C)}</span>
              <span><b>D:</b> ${gsMathText(q.options.D)}</span>
            </div>
            <div style="margin-top:6px;font-size:12px;color:var(--success);font-weight:800;display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
              <span>Right Answer: Option ${q.correct}</span>
              ${q.topic ? `<span class="badge badge-completed">${esc(q.topic)}</span>` : ""}
            </div>
            ${q.revisionLine ? `<div class="muted">Revision · ${gsMathText(q.revisionLine)}</div>` : ""}
            ${q.explanation ? `<div class="muted" style="font-size:12px;margin-top:5px;"><b>💡 Trick:</b> ${gsMathText(q.explanation)}</div>` : ""}
          </div>`
        )
        .join("")
    : `<div class="card muted">No questions added yet. Add your first question above, use <b>📸 Photo → AI</b>, or import multiple via Bulk Paste.</div>`;

  const aiPhotoBtnHtml = !isLocked && typeof openAiPhotoQuizModal === "function"
    ? `<button type="button" class="btn btn-sm btn-ai-magic" onclick="openAiPhotoQuizModal()">📸 Photo → AI</button>`
    : "";
  const bulkBtnHtml = !isLocked && typeof openBulkParserModal === "function"
    ? `<div style="display:flex;gap:6px;flex-wrap:wrap;">${aiPhotoBtnHtml}<button type="button" class="btn btn-sm btn-purple" onclick="openBulkParserModal()">📋 Bulk Paste / Maths</button></div>`
    : aiPhotoBtnHtml;

  document.getElementById("main-view").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
      <button class="btn btn-sm btn-outline" onclick="switchTab('create')">&larr; Back</button>
      ${bulkBtnHtml}
    </div>

    <div class="card anim-in">
      <div class="card-header">
        <div>
          ${single ? `<span class="cat-mini-pill" style="background:${meta.bg};color:${meta.color};margin-bottom:5px;">${meta.icon} Single Test • ${esc(sub.category)}</span>` : ""}
          <h3>${esc(sub.title)}</h3>
          <p class="muted">${single ? "Admin Single Test — Lock as Final Ready to publish live anytime." : "Only you can see your questions — hidden from other members until exam starts."}</p>
        </div>
        <span class="badge ${isLocked ? "badge-live" : "badge-draft"}">
          ${isLocked ? "Final Ready" : "Draft"} (${mySet.questions.length}/${sub.targetQ})
        </span>
      </div>
      <div class="btn-row">
        ${
          !isLocked
            ? `<button class="btn btn-success btn-full" onclick="toggleMySetReady(true)">Lock as Final Ready</button>`
            : `<button class="btn btn-warn btn-full" onclick="toggleMySetReady(false)">Back to Draft</button>`
        }
      </div>
    </div>

    ${
      !isLocked
        ? `<div class="card anim-in">
            <div class="section-title" style="margin-top:0;">
              <span>${editQ ? "Edit Question" : `Add Question #${mySet.questions.length + 1}`}</span>
              ${bulkBtnHtml}
            </div>
            <form id="q-form">
              <div class="form-group">
                <label>Question (Box auto-expands for long questions)</label>
                <textarea id="q-text" placeholder="Type or paste your objective question here..." required>${editQ ? escRaw(editQ.text) : ""}</textarea>
              </div>
              <div class="grid-2">
                <div class="form-group"><label>Option A</label><textarea id="opt-A" class="opt-box" rows="1" required>${editQ ? escRaw(editQ.options.A) : ""}</textarea></div>
                <div class="form-group"><label>Option B</label><textarea id="opt-B" class="opt-box" rows="1" required>${editQ ? escRaw(editQ.options.B) : ""}</textarea></div>
                <div class="form-group"><label>Option C</label><textarea id="opt-C" class="opt-box" rows="1" required>${editQ ? escRaw(editQ.options.C) : ""}</textarea></div>
                <div class="form-group"><label>Option D</label><textarea id="opt-D" class="opt-box" rows="1" required>${editQ ? escRaw(editQ.options.D) : ""}</textarea></div>
              </div>
              <div class="grid-2">
                <div class="form-group">
                  <label>Correct Answer</label>
                  <select id="q-correct" required>
                    <option value="" disabled ${editQ ? "" : "selected"}>Choose the answer</option>
                    ${["A", "B", "C", "D"].map((k) => `<option value="${k}" ${editQ && editQ.correct === k ? "selected" : ""}>Option ${k}</option>`).join("")}
                  </select>
                </div>
                <div class="form-group">
                  <label>Topic Tag (Optional)</label>
                  <input type="text" id="q-topic" placeholder="e.g., Polity / Maths" value="${editQ && editQ.topic ? escRaw(editQ.topic) : (single ? escRaw(sub.category) : "")}" />
                </div>
              </div>
              <div class="form-group">
                <label>Exam Notes / Short Trick (Optional — Shown in Solutions)</label>
                <textarea id="q-exp" class="opt-box" rows="1" placeholder="Short memory trick or explanation...">${editQ && editQ.explanation ? escRaw(editQ.explanation) : ""}</textarea>
                <label for="q-revision">Short revision line (optional)</label>
                <input id="q-revision" value="${escRaw(editQ?.revisionLine||"")}" />
              </div>
              <div class="btn-row">
                <button type="submit" class="btn btn-primary" style="flex:1;">${editQ ? "Update Question" : "Save Question"}</button>
                ${editQ ? `<button type="button" class="btn btn-outline" onclick="cancelEditQ()">Cancel</button>` : ""}
              </div>
            </form>
          </div>`
        : ""
    }

    <div class="section-title">Your Questions (${mySet.questions.length})</div>
    ${qListHtml}
  `;

  cbtFlushBuilder?.();
  const bDraftKey = currentUser ? `cbt_builder_draft_${currentUser.id}_${sub.id}` : "";
  const clearBuilderDraft = () => {
    clearTimeout(bDraftTimer); cbtFlushBuilder = null;
    if (!bDraftKey) return;
    try { sessionStorage.removeItem(bDraftKey); } catch (_) {}
  };

  if (bDraftKey && !editingQuestionId) {
    try {
      const rawD = sessionStorage.getItem(bDraftKey);
      if (rawD) {
        const dObj = JSON.parse(rawD);
        if (dObj && typeof dObj === "object") {
          const mapD = { "q-text": dObj.text, "opt-A": dObj.A, "opt-B": dObj.B, "opt-C": dObj.C, "opt-D": dObj.D, "q-correct": dObj.correct, "q-topic": dObj.topic, "q-exp": dObj.exp, "q-revision": dObj.revisionLine };
          Object.entries(mapD).forEach(([id, v]) => {
            const el = document.getElementById(id);
            if (el && v !== undefined && v !== null && String(v).length > 0) el.value = v;
          });
        }
      }
    } catch (_) {}
  }

  const builderOwner = cbtSession();
  let bDraftTimer = null;
  const saveBuilderDraftSoon = () => {
    if (!bDraftKey || editingQuestionId) return;
    if (bDraftTimer) clearTimeout(bDraftTimer);
    const g = (id) => (document.getElementById(id) ? document.getElementById(id).value : "");
    const payload = { text: g("q-text"), A: g("opt-A"), B: g("opt-B"), C: g("opt-C"), D: g("opt-D"), correct: g("q-correct"), topic: g("q-topic"), exp: g("q-exp"),revisionLine:g("q-revision") };
    const hasAny = payload.text.trim() || payload.A.trim() || payload.B.trim() || payload.C.trim() || payload.D.trim() || payload.exp.trim();
    cbtFlushBuilder = () => {
      clearTimeout(bDraftTimer);
      cbtFlushBuilder = null;
      bDraftTimer = null;
      if (builderOwner.epoch !== cbtEpoch || currentUser?.id !== builderOwner.uid) return;
      try {
        if (hasAny) sessionStorage.setItem(bDraftKey, JSON.stringify(payload));
        else sessionStorage.removeItem(bDraftKey);
      } catch (_) {}
    };
    bDraftTimer = setTimeout(cbtFlushBuilder, 280);
  };

  ["q-text", "opt-A", "opt-B", "opt-C", "opt-D", "q-exp"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    const grow = () => {
      el.style.height = "auto";
      el.style.height = el.scrollHeight + "px";
    };
    grow();
    el.addEventListener("input", () => { grow(); saveBuilderDraftSoon(); });
  });
  ["q-correct", "q-topic", "q-revision"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("input", saveBuilderDraftSoon);
    if (el) el.addEventListener("change", saveBuilderDraftSoon);
  });

  const qForm = document.getElementById("q-form");
  if (qForm) {
    qForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const qData = {
        id: editingQuestionId || uid("q"),
        text: document.getElementById("q-text").value.trim(),
        options: {
          A: document.getElementById("opt-A").value.trim(),
          B: document.getElementById("opt-B").value.trim(),
          C: document.getElementById("opt-C").value.trim(),
          D: document.getElementById("opt-D").value.trim()
        },
        correct: document.getElementById("q-correct").value
      };

      const topicVal = document.getElementById("q-topic").value.trim();
      const expVal = document.getElementById("q-exp").value.trim();
      if (topicVal) qData.topic = topicVal;
      if (expVal) qData.explanation = expVal;
      const revision=cbtScalar(document.getElementById("q-revision")?.value);
      if(revision)qData.revisionLine=revision;

      const prevQuestions = mySet.questions.slice();
      const prevEditId = editingQuestionId;
      const isEdit = Boolean(prevEditId);
      if (isEdit) {
        const idx = mySet.questions.findIndex((q) => q.id === prevEditId);
        if (idx !== -1) mySet.questions[idx] = qData;
      } else {
        mySet.questions.push(qData);
      }

      setLoading(true, "Saving...");
      try {
        await saveMySetToCloud(sub.id);
        if (!cbtValid(builderOwner)) return;
        editingQuestionId = null;
        clearBuilderDraft();
        haptic(12);
        showToast(isEdit ? "Question updated!" : `Question #${mySet.questions.length} saved!`, "success");
        renderBuilderView();
      } catch (err) {
        if (!cbtValid(builderOwner)) return;
        mySet.questions = prevQuestions;
        editingQuestionId = prevEditId;
        showToast("Save failed! Check if the test is already live.", "warn");
      } finally {
        setLoading(false);
      }
    });
  }
}

function editDraftQ(qId) { editingQuestionId = qId; renderBuilderView(); if ((window.scrollY || 0) > 12) window.scrollTo({ top: 0, behavior: "instant" }); }
function cancelEditQ() { editingQuestionId = null; renderBuilderView(); }

async function deleteDraftQ(qId) {
  const mySet = getSet(builderSubjectId, currentUser.id);
  const prevQuestions = mySet.questions.slice();
  mySet.questions = mySet.questions.filter((q) => q.id !== qId);
  setLoading(true, "Deleting...");
  try {
    await saveMySetToCloud(builderSubjectId);
    showToast("Question deleted");
    renderBuilderView();
  } catch (err) {
    mySet.questions = prevQuestions;
    showToast("Delete failed.", "warn");
  } finally {
    setLoading(false);
  }
}

async function toggleMySetReady(makeReady) {
  const sub = db.subjects.find((s) => s.id === builderSubjectId);
  const mySet = getSet(builderSubjectId, currentUser.id);
  const prevStatus = mySet.status;
  if (makeReady) {
    if (mySet.questions.length === 0) { showToast("Add at least 1 question first.", "warn"); return; }
    if (mySet.questions.length < sub.targetQ) {
      if (!confirm(`You have added ${mySet.questions.length}/${sub.targetQ} questions. Lock as Final Ready anyway?`)) return;
    }
    mySet.status = "submitted";
  } else {
    mySet.status = "draft";
  }

  setLoading(true, "Updating status...");
  try {
    await saveMySetToCloud(sub.id);
    haptic(18);
    showToast(makeReady ? "Set locked as Final Ready!" : "Set unlocked for editing", makeReady ? "success" : "default");
    renderBuilderView();
  } catch (err) {
    mySet.status = prevStatus;
    showToast("Update failed.", "warn");
  } finally {
    setLoading(false);
  }
}

/* =========================================================
   TAB 2: LIVE TEST LOBBY
========================================================= */
function getExamCounts(subId, userId) {
  const attempt = getAttempt(subId, userId);
  const sets = getEligibleSetsForUser(subId, userId);
  let total = 0, answered = 0, unattempted = 0, skippedVisited = 0, notVisited = 0, marked = 0;

  sets.forEach(({ set }) => {
    set.questions.forEach((q) => {
      total++;
      const hasAns = Boolean(attempt.answers[q.id]);
      const isVis = Boolean(attempt.visited[q.id]);
      if (hasAns) answered++;
      else {
        unattempted++;
        if (isVis) skippedVisited++;
        else notVisited++;
      }
      if (attempt.marked[q.id]) marked++;
    });
  });

  return { total, answered, unattempted, skippedVisited, notVisited, marked };
}

function renderLiveTab() {
  cbtSetNavActiveTab("live");
  stopAllTimers();
  setExamChrome(false);
  updateLiveNavDot();
  const isAdmin = currentUser.role === "admin";
  const liveSubs = db.subjects.filter((s) => s.status === "live");

  if (!liveSubs.length) {
    document.getElementById("main-view").innerHTML = `
      <div class="card muted anim-in">No live exams active right now.</div>`;
    return;
  }

  let hasLockedCountdown = false;

  document.getElementById("main-view").innerHTML =
    `<div class="section-title" style="margin-top:0;">Live Exams</div>` +
    liveSubs
      .map((sub) => {
        const single = isSingleTest(sub);
        const folderKey = getTestSubjectKey(sub);
        const meta = getSubjectMeta(folderKey);
        const eligibleIds = getEligibleAuthorIdsForUser(sub, currentUser.id);
        const eligibleStatuses = eligibleIds
          .map((aid) => getSetStatus(sub.id, aid))
          .filter((st) => st.status === "submitted" && st.count > 0);

        const totalQs = eligibleStatuses.reduce((sum, x) => sum + x.count, 0);
        const isSubmitted = hasSubmittedStatus(sub.id, currentUser.id);
        const timeLocked = isSubjectTimeLocked(sub);
        if (timeLocked) hasLockedCountdown = true;

        const ownerId = getTestOwnerId(sub);
        const isAdminHostOnly = single && isAdmin && currentUser.id === ownerId && sub.allowAdminAttempt === false;
        const totalExpectedTakers = single && sub.allowAdminAttempt === false ? Math.max(1, db.users.length - 1) : db.users.length;
        const submittedCount = db.users.filter((u) => hasSubmittedStatus(sub.id, u.id)).length;

        const typePill = single
          ? `<span class="cat-mini-pill" style="background:${meta.bg};color:${meta.color};">${meta.icon} ${esc(folderKey)} • Single Test</span>`
          : `<span class="cat-mini-pill" style="background:#eef2ff;color:#4f46e5;">👥 Group Test</span>`;

        let actionHtml = "";
        if (isSubmitted) {
          actionHtml = `<button class="btn btn-primary btn-full" onclick="jumpToMyResult('${escJs(sub.id)}')">View Result & Ranking</button>`;
        } else if (isAdminHostOnly) {
          actionHtml = `<div class="muted" style="font-size:12.5px;">Admin Host Mode ON — Students are taking this test (${submittedCount}/${totalExpectedTakers} submitted). Tap <b>Complete Test</b> below once everyone finishes.</div>`;
        } else if (timeLocked) {
          const left = Math.ceil((sub.startTimeMs - (typeof cbtNowMs === "function" ? cbtNowMs() : Date.now())) / 1000);
          actionHtml = `<button class="btn btn-outline btn-full" disabled>Server Locked • Starts in <span data-unlock="${sub.id}">${formatClock(left)}</span></button>`;
        } else if (totalQs === 0) {
          actionHtml = `<span class="muted">No ready question sets available yet.</span>`;
        } else {
          actionHtml = `<button class="btn btn-success btn-lg btn-full" onclick="startOrResumeExam('${escJs(sub.id)}')">Enter Exam &rarr;</button>`;
        }

        const adminControls = isAdmin
          ? `<div class="btn-row" style="margin-top:12px;padding-top:12px;border-top:1px dashed var(--border);">
               <button class="btn btn-sm btn-outline" onclick="changeSubjectStatus('${escJs(sub.id)}', 'completed')"><b>Complete Test</b></button>
               <button class="btn btn-sm btn-warn" onclick="changeSubjectStatus('${escJs(sub.id)}', 'draft')">Back to Draft</button>
             </div>`
          : "";

        return `
          <div class="card anim-in">
            <div class="card-header">
              <div>
                <div style="margin-bottom:5px;">${typePill}</div>
                <h3>${esc(sub.title)}</h3>
                <div class="meta-row">
                  ${!single ? `<span>Sets: ${eligibleStatuses.length}</span>` : ""}
                  <span>Qs: ${totalQs}</span>
                  <span>Time: ${sub.timeMin}m</span>
                  <span>+${sub.marksPerQ} / -${sub.negMark}</span>
                  <span>Submitted: ${submittedCount}/${totalExpectedTakers}</span>
                </div>
              </div>
              <span class="badge ${isSubmitted ? "badge-completed" : timeLocked ? "badge-locked" : "badge-live"}">
                ${isSubmitted ? "Submitted" : timeLocked ? "Time Locked" : "Live Now"}
              </span>
            </div>
            <div class="btn-row">${actionHtml}</div>
            ${adminControls}
          </div>`;
      })
      .join("");

  if (hasLockedCountdown) {
    countdownInterval = setInterval(() => {
      let shouldRefresh = false;
      liveSubs.forEach((sub) => {
        if (!sub.startTimeMs) return;
        const left = Math.floor((sub.startTimeMs - (typeof cbtNowMs === "function" ? cbtNowMs() : Date.now())) / 1000);
        const el = document.querySelector(`[data-unlock="${sub.id}"]`);
        if (left <= 0) shouldRefresh = true;
        else if (el) el.textContent = formatClock(left);
      });
      if (shouldRefresh) renderLiveTab();
    }, 1000);
  }
}

/* =========================================================
   REAL EXAM CENTER CBT RUNNER
========================================================= */
async function startOrResumeExam(subId, restoreAuthorId = null, restoreQIndex = 0, deferPaint=false) {
  if(!cbtCanStart())return;
  const screenOwner=cbtViewToken();
  const sub = db.subjects.find((s) => s.id === subId);
  const owner = cbtSession();
  if (!sub || sub.status !== "live" || sub.archived || isSubjectTimeLocked(sub)) {
    showToast("This test hasn't started yet!", "warn");
    return renderLiveTab();
  }

  const key = `${subId}_${currentUser.id}`;
  const instantLivePack = typeof cbtReadActiveExamPack === "function" ? cbtReadActiveExamPack("live", subId) : null;
  let usedInstantLive = false;
  if (instantLivePack && instantLivePack.setsByKey && instantLivePack.attempt && !instantLivePack.attempt.submittedAt) {
    Object.entries(instantLivePack.setsByKey).forEach(([sKey, sVal]) => {
      if (!db.sets[sKey] && sVal) db.sets[sKey] = sVal;
    });
    if (!db.attempts[key]) db.attempts[key] = { ...instantLivePack.attempt };
    usedInstantLive = getEligibleSetsForUser(subId, currentUser.id).length > 0;
  }

  if (!usedInstantLive) setLoading(true, "Unlocking exam paper...");
  try {
    if (!usedInstantLive) {
      await fetchLiveExamData(subId);
      if(!cbtViewValid(screenOwner))return;
    } else {
      try {
        const doc = await fs.collection("attempts").doc(key).get();
        if(!cbtViewValid(screenOwner))return;
        if (!cbtValid(owner)) return;
        if (doc.exists) {
          const remote = doc.data(), local = db.attempts[key];
          if (remote.submittedAt || remote.startedAt !== local.startedAt ||
              (remote.revision || 0) > (local.revision || 0) ||
              ((remote.revision || 0) === (local.revision || 0) && remote.updatedAt >= local.updatedAt)) db.attempts[key] = remote;
        }
      } catch (err) {
        if (err.code !== "unavailable") throw err;
      }
    }
    if (!cbtValid(owner)) return;
    const backup = cbtReadExamShield("live");
    const localAhead=backup?.subId===subId && cbtApplyLiveBackup(db.attempts[key],backup);

    const sets = getEligibleSetsForUser(subId, currentUser.id);
    if (!sets.length || !cbtCheckPaper(sub,sets)) {
      showToast("Paper missing or question IDs conflict. Reload or contact admin.", "warn");
      if(cbtViewValid(screenOwner))setLoading(false);
      return;
    }

    if (db.attempts[key] && db.attempts[key].submittedAt) {
      if(cbtViewValid(screenOwner))setLoading(false);
      return jumpToMyResult(subId);
    }

    if (typeof cbtSyncServerTimeOffset === "function") {
      if (db.attempts[key]) {
        cbtSyncServerTimeOffset(false).then(() => {
          if (typeof cbtEnforceActiveExamTimeoutsNow === "function") cbtEnforceActiveExamTimeoutsNow();
        }).catch(() => {});
      } else {
        await cbtSyncServerTimeOffset(false);
        if(!cbtViewValid(screenOwner))return;
      }
    }

    if (!cbtValid(owner)) return;
    if (!db.attempts[key]) {
      const nowMs = typeof cbtNowMs === "function" ? cbtNowMs() : Date.now();
      db.attempts[key] = {
        subjectId: subId,
        userId: currentUser.id,
        startedAt: nowMs,
        revision: 0,
        submittedAt: null,
        answers: {},
        visited: {},
        marked: {},
        qTimes: {},
        updatedAt: nowMs,
        result: null
      };
      try {
        const start = fs.batch();
        start.set(fs.collection("attempts").doc(key),db.attempts[key]);
        start.set(fs.collection("attemptStatus").doc(key),{subjectId:subId,userId:owner.uid,submitted:false,submittedAt:null});
        await start.commit();
        if(!cbtViewValid(screenOwner))return;
      }
      catch (err) { if (cbtValid(owner)) delete db.attempts[key]; throw err; }
      if (!cbtValid(owner)) return;
    }
    if (!db.attempts[key].qTimes) db.attempts[key].qTimes = {};

    if (typeof cbtSaveActiveExamPack === "function") {
      const setsByKey = {};
      sets.forEach(({ user, set }) => { setsByKey[`${subId}_${user.id}`] = set; });
      cbtSaveActiveExamPack("live", subId, { setsByKey, attempt: db.attempts[key] });
    }

    if (typeof cbtAnchorExamClock === "function") {
      const shieldAge=backup?.subId===subId && backup.startedAt===db.attempts[key].startedAt ? backup.maxElapsedSec : 0;
      cbtAnchorExamClock(`live_${subId}`, db.attempts[key],shieldAge);
    }

    // 0-Second Lock: Agar time pehle hi khatam ho chuka hai to screen khole bina seedha auto-submit karo!
    if (getRemainingSeconds(sub, db.attempts[key]) <= 0) {
      if(cbtViewValid(screenOwner))setLoading(false);
      await finalizeSubjectExam(subId, true);
      if(!cbtViewValid(screenOwner))return;
      return;
    }

    haptic(15);
    examSubjectId = subId;
    examAuthorIndices = {};
    activeQuestionId = null;
    activeQMonoStart = 0;
    activeQWallStart = 0;
    activeQBaseSec = 0;
    activeQRemMs = {};
    const matchedSet = restoreAuthorId ? sets.find((x) => x.user.id === restoreAuthorId) : null;
    examAuthorId = matchedSet ? matchedSet.user.id : sets[0].user.id;
    const maxIdx = (matchedSet || sets[0]).set.questions.length - 1;
    examQIndex = Math.max(0, Math.min(Number(restoreQIndex) || 0, maxIdx));
    examAuthorIndices[examAuthorId] = examQIndex;
    examScreenMode = "runner";
    filteredMode = null;

    setExamChrome(true);
    if(localAhead)scheduleAttemptCloudSave(subId);
    if(!deferPaint)renderExamScreen();
    startExamTimerLoop(sub);
  } catch (err) {
    if(!cbtViewValid(screenOwner))return;
    if(cbtIsRestoring)throw err;
    console.error(err);
    showToast("Server time lock is active or network error occurred.", "warn");
  } finally {
    if(cbtViewValid(screenOwner))setLoading(false);
  }
}

function flushLiveQTime(subId, attemptRef = null, isLeaving = false) {
  if (!currentUser || !subId || !activeQuestionId) return;
  const att = attemptRef || getAttempt(subId, currentUser.id);
  if (!att || att.submittedAt) return;
  if (!att.qTimes) att.qTimes = {};
  if (activeQMonoStart > 0) {
    const sub = db.subjects.find((s) => s.id === subId);
    const maxCapMs = Math.max(60, ((sub && sub.timeMin) || 60) * 60) * 1000;
    const monoMs = Math.max(0, performance.now() - activeQMonoStart);
    const nowW = typeof cbtNowMs === "function" ? cbtNowMs() : Date.now();
    const rawWallMs = activeQWallStart > 0 ? Math.max(0, nowW - activeQWallStart) : 0;
    const wallMs = rawWallMs <= maxCapMs ? rawWallMs : 0;
    const elapsedMs = Math.min(maxCapMs, Math.max(monoMs, wallMs));
    const nextVal = activeQBaseSec + Math.floor(elapsedMs / 1000);
    if (nextVal > (att.qTimes[activeQuestionId] || 0)) {
      att.qTimes[activeQuestionId] = nextVal;
    }
    if (isLeaving) {
      activeQRemMs[activeQuestionId] = elapsedMs % 1000;
      activeQMonoStart = 0;
      activeQWallStart = 0;
    }
  }
}

function startExamTimerLoop(sub) {
  stopAllTimers();
  const attempt = getAttempt(sub.id, currentUser.id);
  if (!attempt || attempt.submittedAt) return;
  if (getRemainingSeconds(sub, attempt) <= 0) {
    finalizeSubjectExam(sub.id, true);
    return;
  }

  timerInterval = setInterval(() => {
    const left = getRemainingSeconds(sub, attempt);
    const el = document.getElementById("live-timer");
    if (left <= 0) {
      stopAllTimers();
      finalizeSubjectExam(sub.id, true);
      return;
    }
    if (el) {
      const nextClk = formatClock(left);
      if (el.textContent !== nextClk) el.textContent = nextClk;
      el.classList.toggle("low", left <= 60);
    }
    if (activeQuestionId && (examScreenMode === "runner" || examScreenMode === "filtered")) {
      if (!attempt.qTimes) attempt.qTimes = {};
      const prevVal = attempt.qTimes[activeQuestionId] || 0;
      if (activeQMonoStart <= 0) {
        const rem = activeQRemMs[activeQuestionId] || 0;
        activeQBaseSec = prevVal;
        activeQMonoStart = performance.now() - rem;
        activeQWallStart = (typeof cbtNowMs === "function" ? cbtNowMs() : Date.now()) - rem;
      }
      const maxCapMs = Math.max(60, (sub.timeMin || 60) * 60) * 1000;
      const monoMs = Math.max(0, performance.now() - activeQMonoStart);
      const nowW = typeof cbtNowMs === "function" ? cbtNowMs() : Date.now();
      const rawWallMs = activeQWallStart > 0 ? Math.max(0, nowW - activeQWallStart) : 0;
      const wallMs = rawWallMs <= maxCapMs ? rawWallMs : 0;
      const curSpent = activeQBaseSec + Math.floor(Math.min(maxCapMs, Math.max(monoMs, wallMs)) / 1000);
      if (curSpent > prevVal) {
        attempt.qTimes[activeQuestionId] = curSpent;
        if (curSpent % 5 === 0) scheduleAttemptCloudSave(sub.id);
      }
      const qEl = document.getElementById("live-q-timer");
      if (qEl) {
        const qClk = `⏱ ${formatClock(attempt.qTimes[activeQuestionId] || 0)}`;
        if (qEl.textContent !== qClk) qEl.textContent = qClk;
      }
    }
  }, 250);
}

function getQStatusClass(attempt, qId) {
  const ans = Boolean(attempt.answers[qId]);
  const mrk = Boolean(attempt.marked[qId]);
  const vis = Boolean(attempt.visited[qId]);
  if (ans && mrk) return "st-ans-marked";
  if (mrk) return "st-marked";
  if (ans) return "st-answered";
  if (vis) return "st-unanswered";
  return "";
}

function renderExamHeader(sub, attempt, counts) {
  const left = getRemainingSeconds(sub, attempt);
  const c = counts || getExamCounts(sub.id, currentUser.id);
  const pct = c.total > 0 ? Math.round((c.answered / c.total) * 100) : 0;

  return `
    <div class="exam-header">
      <div class="exam-title-wrap">
        <div class="exam-sub-name">${esc(getTestDisplayTitle(sub))}</div>
        <div class="exam-sub-meta">+${sub.marksPerQ} / -${sub.negMark} • ${c.answered}/${c.total} Solved</div>
      </div>
      <div class="exam-right-controls">
        <div id="live-timer" class="timer-pill ${left <= 60 ? "low" : ""}">${formatClock(left)}</div>
        <button class="btn btn-sm btn-glass" onclick="openPaletteDrawer()">Palette</button>
        <button class="btn btn-sm btn-success" onclick="openExamSummary()">Submit</button>
      </div>
    </div>
    <div class="exam-progress-track">
      <div class="exam-progress-fill" style="width:${pct}%"></div>
    </div>`;
}

function renderQuickBar(sub, counts) {
  const c = counts || getExamCounts(sub.id, currentUser.id);
  return `
    <div class="quick-bar">
      <button class="quick-pill qp-done" onclick="openExamSummary()">✓ Done: ${c.answered}/${c.total}</button>
      <button class="quick-pill qp-unatt" onclick="openQuickList('unattempted')">⏭ Skip: ${c.unattempted}</button>
      <button class="quick-pill qp-star" onclick="openQuickList('marked')">★ Star List: ${c.marked}</button>
    </div>`;
}

function renderExamScreen() {
  const sub = db.subjects.find((s) => s.id === examSubjectId);
  const attempt = getAttempt(examSubjectId, currentUser.id);
  if (!sub || !attempt) return switchTab("live");

  if (examScreenMode === "summary") {
    if (activeQuestionId) {
      flushLiveQTime(examSubjectId, attempt, true);
      scheduleAttemptCloudSave(examSubjectId);
    }
    activeQuestionId = null;
    activeQMonoStart = 0;
    activeQWallStart = 0;
    renderExamSummaryView(sub, attempt);
    return;
  }
  if (examScreenMode === "list") {
    if (activeQuestionId) {
      flushLiveQTime(examSubjectId, attempt, true);
      scheduleAttemptCloudSave(examSubjectId);
    }
    activeQuestionId = null;
    activeQMonoStart = 0;
    activeQWallStart = 0;
    renderFilteredListView(sub, attempt);
    return;
  }

  const sets = getEligibleSetsForUser(examSubjectId, currentUser.id);
  const single = isSingleTest(sub) || sets.length === 1;
  let activeQ, activeAuthor, qLabel, isFirst, isLast;

  if (examScreenMode === "filtered") {
    const item = filteredQueue[filteredIdx];
    if (!item) return openExamSummary();
    activeQ = item.q;
    activeAuthor = getUser(item.authorId);
    qLabel = `${filteredMode === "unattempted" ? "Unattempted" : "★ Starred"} ${filteredIdx + 1} / ${filteredQueue.length}`;
    isFirst = filteredIdx === 0;
    isLast = filteredIdx === filteredQueue.length - 1;
  } else {
    const currentSetObj = sets.find((x) => x.user.id === examAuthorId) || sets[0];
    examAuthorId = currentSetObj.user.id;
    examAuthorIndices[examAuthorId] = examQIndex;
    activeAuthor = currentSetObj.user;
    activeQ = currentSetObj.set.questions[examQIndex];
    qLabel = `Q ${examQIndex + 1} of ${currentSetObj.set.questions.length}`;
    const friendIdx = sets.findIndex((x) => x.user.id === examAuthorId);
    isFirst = friendIdx === 0 && examQIndex === 0;
    isLast = friendIdx === sets.length - 1 && examQIndex === currentSetObj.set.questions.length - 1;
  }

  if (!attempt.qTimes) attempt.qTimes = {};
  if (activeQuestionId && activeQuestionId !== activeQ.id) {
    flushLiveQTime(examSubjectId, attempt, true);
    scheduleAttemptCloudSave(examSubjectId);
    const rem = activeQRemMs[activeQ.id] || 0;
    activeQuestionId = activeQ.id;
    activeQBaseSec = attempt.qTimes[activeQ.id] || 0;
    activeQMonoStart = performance.now() - rem;
    activeQWallStart = (typeof cbtNowMs === "function" ? cbtNowMs() : Date.now()) - rem;
  } else if (!activeQuestionId || activeQMonoStart <= 0) {
    const rem = activeQRemMs[activeQ.id] || 0;
    activeQuestionId = activeQ.id;
    activeQBaseSec = attempt.qTimes[activeQ.id] || 0;
    activeQMonoStart = performance.now() - rem;
    activeQWallStart = (typeof cbtNowMs === "function" ? cbtNowMs() : Date.now()) - rem;
  } else {
    flushLiveQTime(examSubjectId, attempt, false);
  }
  const qSpentSec = attempt.qTimes[activeQ.id] || 0;

  if (!attempt.visited[activeQ.id]) {
    attempt.visited[activeQ.id] = true;
    scheduleAttemptCloudSave(examSubjectId);
  }

  const selected = attempt.answers[activeQ.id] || null;
  const isMarked = Boolean(attempt.marked[activeQ.id]);

  const counts = getExamCounts(sub.id,currentUser.id);
  const topStrip =
    examScreenMode === "filtered"
      ? `<div class="review-banner ${filteredMode === "unattempted" ? "unatt-banner" : ""}">
           <span>${filteredMode === "unattempted" ? "Unattempted Questions Only" : "★ Starred Questions Only"}</span>
           <div style="display:flex;gap:6px;">
             <button class="btn btn-sm btn-glass" onclick="openQuickList('${filteredMode}')">List</button>
             <button class="btn btn-sm btn-glass" onclick="examScreenMode='runner'; renderExamScreen();">All Qs</button>
           </div>
         </div>`
      : `${
          !single
            ? `<div class="friend-strip">
                 ${sets
                   .map(({ user, set }) => {
                     const done = set.questions.filter((q) => attempt.answers[q.id]).length;
                     const isAct = user.id === examAuthorId;
                     return `<button class="friend-pill ${isAct ? "active" : ""}" onclick="switchExamFriend('${escJs(user.id)}')" title="${isAct ? "Tap to open question map" : "Switch set"}">
                       <span>${esc(user.name.split(" ")[0])}</span>
                       <span class="cnt">${done}/${set.questions.length}</span>
                       ${isAct ? `<span class="grid-hint">⊞</span>` : ""}
                     </button>`;
                   })
                   .join("")}
               </div>`
            : ""
        }
         ${renderQuickBar(sub,counts)}`;

  const optsHtml = ["A", "B", "C", "D"]
    .map(
      (k) => `
      ${gsOptStart(activeQ,k)}<button aria-pressed="${selected === k}" class="option-btn ${selected === k ? "selected" : ""}" onclick="selectAnswer('${escJs(activeQ.id)}', '${k}')">
        <span class="opt-key">${k}</span>
        ${gsOptBody(activeQ,k)}
      </button>${gsOptEnd(activeQ,k)}`
    )
    .join("");

  const prevFn = examScreenMode === "filtered" ? "prevReviewQ()" : "prevExamQ()";
  const nextFn = examScreenMode === "filtered" ? "nextReviewQ()" : "nextExamQ()";
  const nextLabel = isLast ? "Review Summary" : "Save & Next";

  document.getElementById("main-view").innerHTML = `
    <div class="exam-protected">
      ${renderExamHeader(sub, attempt,counts)}
      ${topStrip}

      <div class="exam-body">
        <div class="card anim-in">
          <div class="q-topbar">
            <div>
              <span class="q-num-badge">${qLabel}</span>
              <span id="live-q-timer" class="q-num-badge" style="margin-left:6px;">⏱ ${formatClock(qSpentSec)}</span>
              ${
                single
                  ? `<span class="muted" style="margin-left:8px;font-size:12px;">${esc(sub.category || "Test")}</span>`
                  : `<span class="muted" style="margin-left:8px;font-size:12px;">By ${esc(activeAuthor.name)}</span>`
              }
            </div>
            <button aria-pressed="${!!isMarked}" class="mark-toggle ${isMarked ? "active" : ""}" onclick="toggleMarkReview('${escJs(activeQ.id)}')">
              ${isMarked ? "★ Starred" : "☆ Star"}
            </button>
          </div>

          <div class="q-text" data-cbt-fmt="1">${cbtFormatQuestionHtml(activeQ.text)}</div>
          ${gsFigure(activeQ.img)}${gsOptLayout(activeQ,optsHtml)}
          <div class="tap-hint">${single ? "Tip: Tap All Qs above to jump directly to any question number." : "Tip: Tap the active member pill again to open the full question map."}</div>
        </div>
      </div>

      <div class="exam-footer">
        <button class="btn btn-sm btn-outline" onclick="clearAnswer('${escJs(activeQ.id)}')">Clear</button>
        <button class="btn btn-sm btn-outline" ${isFirst ? "disabled" : ""} onclick="${prevFn}">&larr; Prev</button>
        <div class="exam-footer-right">
          <button class="btn ${isLast ? "btn-success" : "btn-primary"}" style="flex:1;max-width:210px;" onclick="${nextFn}">${nextLabel} &rarr;</button>
        </div>
      </div>
    </div>
  `;
}

function switchExamFriend(authorId) {
  haptic(10);
  if (examAuthorId) {
    examAuthorIndices[examAuthorId] = examQIndex;
  }

  if (examScreenMode === "runner" && authorId === examAuthorId) {
    openPaletteDrawer(authorId);
    return;
  }

  const sets = getEligibleSetsForUser(examSubjectId, currentUser.id);
  const targetObj = sets.find((x) => x.user.id === authorId) || sets[0];
  const savedIdx = examAuthorIndices[targetObj.user.id] || 0;

  examScreenMode = "runner";
  examAuthorId = targetObj.user.id;
  examQIndex = Math.max(0, Math.min(savedIdx, targetObj.set.questions.length - 1));
  examAuthorIndices[examAuthorId] = examQIndex;

  if ((window.scrollY || 0) > 12) window.scrollTo({ top: 0, behavior: "instant" });
  renderExamScreen();
}

function isLiveExamTimeUp() {
  if(cbtNet.pending)return true;
  const sub = db.subjects.find((s) => s.id === examSubjectId);
  const attempt = getAttempt(examSubjectId, currentUser.id);
  if (!sub || !attempt || attempt.submittedAt || attempt._submitting) return true;
  if (getRemainingSeconds(sub, attempt) <= 0) {
    finalizeSubjectExam(sub.id, true);
    return true;
  }
  return false;
}

function selectAnswer(qId, opt) {
  if (isLiveExamTimeUp()) return;
  const attempt = getAttempt(examSubjectId, currentUser.id);
  haptic(12);
  if (attempt.answers[qId] === opt) {
    delete attempt.answers[qId];
    showToast("Answer cleared");
  } else {
    attempt.answers[qId] = opt;
  }
  attempt.visited[qId] = true;
  scheduleAttemptCloudSave(examSubjectId);
  renderExamScreen();
}

function clearAnswer(qId) {
  if (isLiveExamTimeUp()) return;
  const attempt = getAttempt(examSubjectId, currentUser.id);
  if (attempt.answers[qId]) {
    haptic(12);
    delete attempt.answers[qId];
    scheduleAttemptCloudSave(examSubjectId);
    showToast("Answer cleared");
    renderExamScreen();
  }
}

function toggleMarkReview(qId) {
  if (isLiveExamTimeUp()) return;
  const attempt = getAttempt(examSubjectId, currentUser.id);
  haptic(14);
  if (attempt.marked[qId]) {
    delete attempt.marked[qId];
    showToast("☆ Star removed");
  } else {
    attempt.marked[qId] = true;
    showToast("★ Added to Starred list");
  }
  scheduleAttemptCloudSave(examSubjectId);
  renderExamScreen();
}

function prevExamQ() {
  const sets = getEligibleSetsForUser(examSubjectId, currentUser.id);
  const fIdx = sets.findIndex((x) => x.user.id === examAuthorId);
  if (examQIndex > 0) {
    examQIndex--;
  } else if (fIdx > 0) {
    examAuthorId = sets[fIdx - 1].user.id;
    examQIndex = sets[fIdx - 1].set.questions.length - 1;
  }
  examAuthorIndices[examAuthorId] = examQIndex;
  if ((window.scrollY || 0) > 12) window.scrollTo({ top: 0, behavior: "instant" });
  renderExamScreen();
}

function nextExamQ() {
  const sets = getEligibleSetsForUser(examSubjectId, currentUser.id);
  const fIdx = sets.findIndex((x) => x.user.id === examAuthorId);
  const curLen = sets[fIdx].set.questions.length;

  if (examQIndex < curLen - 1) {
    examQIndex++;
    examAuthorIndices[examAuthorId] = examQIndex;
    if ((window.scrollY || 0) > 12) window.scrollTo({ top: 0, behavior: "instant" });
    renderExamScreen();
  } else if (fIdx < sets.length - 1) {
    examAuthorId = sets[fIdx + 1].user.id;
    examQIndex = 0;
    examAuthorIndices[examAuthorId] = examQIndex;
    if ((window.scrollY || 0) > 12) window.scrollTo({ top: 0, behavior: "instant" });
    renderExamScreen();
  } else {
    openExamSummary();
  }
}

/* =========================================================
   UNATTEMPTED & STAR LISTS + NUMBER-WISE PALETTE + SUMMARY
========================================================= */
function buildFilteredQueue(mode) {
  const attempt = getAttempt(examSubjectId, currentUser.id);
  const sets = getEligibleSetsForUser(examSubjectId, currentUser.id);
  const list = [];

  sets.forEach(({ user, set }) => {
    set.questions.forEach((q, idx) => {
      if (mode === "unattempted" && !attempt.answers[q.id]) {
        list.push({ authorId: user.id, authorName: user.name, qIndex: idx, q });
      } else if (mode === "marked" && attempt.marked[q.id]) {
        list.push({ authorId: user.id, authorName: user.name, qIndex: idx, q });
      }
    });
  });

  return list;
}

function openQuickList(mode) {
  haptic(10);
  filteredMode = mode;
  filteredQueue = buildFilteredQueue(mode);
  examScreenMode = "list";
  renderExamScreen();
}

function renderFilteredListView(sub, attempt) {
  const isUnatt = filteredMode === "unattempted";
  const single = isSingleTest(sub);
  filteredQueue = buildFilteredQueue(filteredMode);

  const listCards = filteredQueue.length
    ? filteredQueue
        .map((item, idx) => {
          const isAns = Boolean(attempt.answers[item.q.id]);
          const isVis = Boolean(attempt.visited[item.q.id]);
          const isStar = Boolean(attempt.marked[item.q.id]);

          let statusBadge = "";
          if (isUnatt) {
            statusBadge = isVis ? `<span class="badge badge-skip">Skipped</span>` : `<span class="badge badge-completed">Not Visited</span>`;
          } else {
            statusBadge = isAns ? `<span class="badge badge-live">Answered (${attempt.answers[item.q.id]})</span>` : `<span class="badge badge-skip">Unattempted</span>`;
          }

          return `
            <div class="q-list-item anim-in" onclick="startFilteredReview('${filteredMode}', ${idx})">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <span class="muted" style="font-size:12px;">${single ? `<b>Q${item.qIndex + 1}</b>` : `<b>${esc(item.authorName)}</b> • Q${item.qIndex + 1}`} ${isStar ? "★" : ""}</span>
                ${statusBadge}
              </div>
              <div class="q-list-preview">${gsMathText(item.q.text)}</div>
            </div>`;
        })
        .join("")
    : `<div class="card muted anim-in" style="text-align:center;padding:26px;">
         ${isUnatt ? "Great job! No unattempted questions left." : "You haven't starred any questions yet."}
       </div>`;

  document.getElementById("main-view").innerHTML = `
    <div class="exam-protected">
      ${renderExamHeader(sub, attempt)}
      <div class="review-banner ${isUnatt ? "unatt-banner" : ""}">
        <span>${isUnatt ? `Unattempted / Skip List (${filteredQueue.length})` : `★ Starred Questions List (${filteredQueue.length})`}</span>
        <button class="btn btn-sm btn-glass" onclick="examScreenMode='runner'; renderExamScreen();">Back to exam</button>
      </div>

      <div class="exam-body">
        ${
          filteredQueue.length
            ? `<button class="btn ${isUnatt ? "btn-warn" : "btn-purple"} btn-full" style="margin-bottom:12px;" onclick="startFilteredReview('${filteredMode}', 0)">
                 Solve All ${filteredQueue.length} Questions 1-by-1 &rarr;
               </button>`
            : ""
        }
        ${listCards}
        <div class="btn-row">
          <button class="btn btn-outline btn-full" onclick="openExamSummary()">View Exam Summary</button>
        </div>
      </div>
    </div>
  `;
}

function startFilteredReview(mode, startIdx = 0) {
  const list = buildFilteredQueue(mode);
  if (!list.length) { openQuickList(mode); return; }
  filteredMode = mode;
  filteredQueue = list;
  filteredIdx = Math.min(startIdx, list.length - 1);
  examScreenMode = "filtered";
  renderExamScreen();
}

function prevReviewQ() { if (filteredIdx > 0) { filteredIdx--; if ((window.scrollY || 0) > 12) window.scrollTo({ top: 0, behavior: "instant" }); renderExamScreen(); } }
function nextReviewQ() { if (filteredIdx < filteredQueue.length - 1) { filteredIdx++; if ((window.scrollY || 0) > 12) window.scrollTo({ top: 0, behavior: "instant" }); renderExamScreen(); } else openExamSummary(); }

function openPaletteDrawer(targetAuthorId = null) {
  haptic(10);
  const sub = db.subjects.find((s) => s.id === examSubjectId);
  const attempt = getAttempt(examSubjectId, currentUser.id);
  const sets = getEligibleSetsForUser(examSubjectId, currentUser.id);
  const single = isSingleTest(sub) || sets.length === 1;
  const viewAuthorId = targetAuthorId || examAuthorId;
  const curObj = sets.find((x) => x.user.id === viewAuthorId) || sets[0];
  const c = getExamCounts(sub.id, currentUser.id);

  let setAns = 0, setSkip = 0, setStar = 0, setNotVis = 0;
  curObj.set.questions.forEach((q) => {
    const hasAns = Boolean(attempt.answers[q.id]);
    const isVis = Boolean(attempt.visited[q.id]);
    if (hasAns) setAns++;
    else if (isVis) setSkip++;
    else setNotVis++;
    if (attempt.marked[q.id]) setStar++;
  });

  const friendSwitcherTabs = !single
    ? `<div class="drawer-friend-tabs">${sets
        .map(({ user, set }) => {
          const done = set.questions.filter((q) => attempt.answers[q.id]).length;
          const isSel = user.id === curObj.user.id;
          return `<button class="filter-pill ${isSel ? "active" : ""}" onclick="openPaletteDrawer('${escJs(user.id)}')">${esc(user.name.split(" ")[0])} (${done}/${set.questions.length})</button>`;
        })
        .join("")}</div>`
    : "";

  const dots = curObj.set.questions
    .map((q, idx) => {
      const st = getQStatusClass(attempt, q.id);
      const isCur = examScreenMode === "runner" && curObj.user.id === examAuthorId && idx === examQIndex ? "current" : "";
      return `<button class="q-dot ${st} ${isCur}" onclick="jumpExamQ(${idx}, '${escJs(curObj.user.id)}')">${idx + 1}</button>`;
    })
    .join("");

  document.getElementById("palette-content").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <div>
        <h3>${single ? esc(sub.title) : esc(curObj.user.name)} — Question Map</h3>
        <div class="muted" style="font-size:12px;">Tap any number to jump directly to that question</div>
      </div>
      <button class="icon-btn" onclick="closePaletteDrawer()">&times;</button>
    </div>

    ${friendSwitcherTabs}

    <div class="legend-grid">
      <div class="legend-item"><span class="leg-dot" style="background:var(--success)"></span> Answered (${setAns})</div>
      <div class="legend-item"><span class="leg-dot" style="background:var(--danger)"></span> Skipped (${setSkip})</div>
      <div class="legend-item"><span class="leg-dot" style="background:var(--purple)"></span> ★ Starred (${setStar})</div>
      <div class="legend-item"><span class="leg-dot" style="background:#f8fafc;border:1.5px solid #cbd5e1;"></span> Not Visited (${setNotVis})</div>
    </div>

    <div class="palette-grid">${dots}</div>

    <div class="btn-row">
      <button class="btn btn-warn btn-sm" style="flex:1;" onclick="closePaletteDrawer(); openQuickList('unattempted');">All Unattempted (${c.unattempted})</button>
      <button class="btn btn-purple btn-sm" style="flex:1;" onclick="closePaletteDrawer(); openQuickList('marked');">★ All Star (${c.marked})</button>
    </div>
    <div class="btn-row">
      <button class="btn btn-primary btn-full" onclick="closePaletteDrawer(); openExamSummary();">Exam Summary & Submit</button>
      <button class="btn btn-outline btn-full" onclick="cbtRequestExit()">Exit Screen (Timer Keeps Running)</button>
    </div>
  `;

  cbtDialogShow("palette-overlay");
}

function closePaletteDrawer() { cbtDialogHide("palette-overlay"); }

function jumpExamQ(idx, targetAuthorId = null) {
  if (examAuthorId) {
    examAuthorIndices[examAuthorId] = examQIndex;
  }
  if (targetAuthorId) {
    examAuthorId = targetAuthorId;
  }
  examScreenMode = "runner";
  examQIndex = idx;
  examAuthorIndices[examAuthorId] = idx;
  closePaletteDrawer();
  if ((window.scrollY || 0) > 12) window.scrollTo({ top: 0, behavior: "instant" });
  renderExamScreen();
}

function openExamSummary() { examScreenMode = "summary"; renderExamScreen(); }

function renderExamSummaryView(sub, attempt) {
  const sets = getEligibleSetsForUser(examSubjectId, currentUser.id);
  const single = isSingleTest(sub) || sets.length === 1;
  const c = getExamCounts(sub.id, currentUser.id);

  const memberTableCard = !single
    ? `<div class="card anim-in">
         <div class="section-title" style="margin-top:0;">Member-wise Status (Tap to Open Question Map)</div>
         <table class="summary-table">
           <thead><tr><th>Name</th><th>Total</th><th>Done</th><th>Skip</th><th>★ Star</th></tr></thead>
           <tbody>
             ${sets
               .map(({ user, set }) => {
                 const t = set.questions.length;
                 const a = set.questions.filter((q) => attempt.answers[q.id]).length;
                 const u = t - a;
                 const m = set.questions.filter((q) => attempt.marked[q.id]).length;
                 return `
                   <tr style="cursor:pointer;" onclick="openPaletteDrawer('${escJs(user.id)}')">
                     <td><strong>${esc(user.name)}</strong> <span class="muted" style="font-size:11px;">↗</span></td>
                     <td>${t}</td>
                     <td style="color:var(--success);font-weight:800;">${a}</td>
                     <td style="color:var(--danger);font-weight:800;">${u}</td>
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
      ${renderExamHeader(sub, attempt)}
      <div class="exam-body">
        <div class="card anim-in">
          <h3 style="margin-bottom:4px;">Exam Summary (Before Final Submit)</h3>
          <p class="muted">Tap the Skip/Left or ★ Starred box to review only those questions.</p>

          <div class="stat-grid">
            <div class="stat-box"><div class="stat-val">${c.total}</div><div class="stat-lbl">Total Qs</div></div>
            <div class="stat-box"><div class="stat-val" style="color:var(--success)">${c.answered}</div><div class="stat-lbl">Answered</div></div>
            <div class="stat-box clickable" style="border-color:#fcd34d;background:#fffbeb;" onclick="openQuickList('unattempted')">
              <div class="stat-val" style="color:var(--warn)">${c.unattempted}</div>
              <div class="stat-lbl">Skip / Left ↗</div>
            </div>
            <div class="stat-box clickable" style="border-color:#ddd6fe;background:#f5f3ff;" onclick="openQuickList('marked')">
              <div class="stat-val" style="color:var(--purple)">${c.marked}</div>
              <div class="stat-lbl">★ Starred ↗</div>
            </div>
          </div>

          <div class="btn-row">
            ${
              c.unattempted > 0
                ? `<button class="btn btn-warn btn-full" onclick="openQuickList('unattempted')">Review Unattempted Questions (${c.unattempted})</button>`
                : `<div class="chip ready" style="width:100%;text-align:center;padding:9px;">Great job! You have attempted all ${c.total} questions.</div>`
            }
            ${c.marked > 0 ? `<button class="btn btn-purple btn-full" onclick="openQuickList('marked')">Review ★ Starred Questions (${c.marked})</button>` : ""}
          </div>
        </div>

        ${memberTableCard}

        <div class="card anim-in" style="background:#ecfdf5;border-color:#6ee7b7;">
          <div class="btn-row" style="margin-top:0;">
            <button class="btn btn-outline" onclick="examScreenMode='runner'; renderExamScreen();">&larr; Back to Questions</button>
            <button class="btn btn-success" style="flex:1;" onclick="confirmFinalSubmit('${escJs(sub.id)}')">Final Submit Test</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function confirmFinalSubmit(subId) {
  const c = getExamCounts(subId, currentUser.id);
  openModal(
    "Confirm Final Submit",
    `<p style="margin-bottom:10px;">After submitting, your answers will be locked and your result will unlock immediately.</p>
     <div class="stat-grid-3">
       <div class="stat-box"><div class="stat-val" style="color:var(--success)">${c.answered}</div><div class="stat-lbl">Attempted</div></div>
       <div class="stat-box"><div class="stat-val" style="color:var(--warn)">${c.unattempted}</div><div class="stat-lbl">Skipped</div></div>
       <div class="stat-box"><div class="stat-val" style="color:var(--purple)">${c.marked}</div><div class="stat-lbl">★ Starred</div></div>
     </div>
     <div class="btn-row">
       <button class="btn btn-outline" onclick="closeModal()">Cancel</button>
       <button class="btn btn-success" style="flex:1;" onclick="closeModal(); finalizeSubjectExam('${escJs(subId)}', false)">Submit Now</button>
     </div>`
  );
}

async function finalizeSubjectExam(subId, isAuto) {
  if(cbtExitPrompt?.kind==="exam")cbtDismissExit();
  stopAllTimers();
  if (attemptSaveTimer) clearTimeout(attemptSaveTimer);

  const sub = db.subjects.find((s) => s.id === subId);
  const attempt = getAttempt(subId, currentUser.id);
  if (sub && attempt && !attempt.submittedAt) flushLiveQTime(subId, attempt, true);
  activeQuestionId = null;
  activeQMonoStart = 0;
  activeQWallStart = 0;
  if (!attempt || attempt.submittedAt || attempt._submitting) return;
  attempt._submitting = true;

  const sets = getEligibleSetsForUser(subId, currentUser.id);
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
    const aMarks = round2(aCor * sub.marksPerQ - cbtCalcNegDeduction(aWrg, sub.negMark));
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
  const marks = round2(correct * sub.marksPerQ - cbtCalcNegDeduction(wrong, sub.negMark));
  const percent = maxMarks > 0 ? round2((marks / maxMarks) * 100) : 0;

  attempt.submittedAt = Date.now();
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

  setLoading(true, isAuto ? "Time up! Auto-submitting exam..." : "Submitting exam to cloud...");
  try {
    const key = `${subId}_${currentUser.id}`;
    const cleanAttempt = { ...attempt };
    delete cleanAttempt._submitting;
    delete cleanAttempt._monoStart;
    delete cleanAttempt._baseElapsed;
    delete cleanAttempt._maxElapsed;
    const batch = fs.batch();
    batch.set(fs.collection("attempts").doc(key), cleanAttempt);
    batch.set(fs.collection("attemptStatus").doc(key), {
      subjectId: subId,
      userId: currentUser.id,
      submitted: true,
      submittedAt: attempt.submittedAt
    });
    await batch.commit();

    db.attemptStatuses[key] = { subjectId: subId, userId: currentUser.id, submitted: true };
    statsLoadedForUid = null;
    if (typeof recordDailyPracticeProgress === "function") recordDailyPracticeProgress(attempted,subId);
    setExamChrome(false);
    haptic(25);
    showToast(isAuto ? "Time up! Exam auto-submitted." : "Exam submitted successfully!", "success");
    await jumpToMyResult(subId);
  } catch (err) {
    console.error(err);
    attempt.submittedAt = null;
    attempt.result = null;
    attempt._submitting = false;
    showToast("Submission failed! Check your internet and try again.", "warn");
    if (examSubjectId === subId && sub && getRemainingSeconds(sub, attempt) > 0) {
      startExamTimerLoop(sub);
      renderExamScreen();
    }
  } finally {
    setLoading(false);
  }
}

async function jumpToMyResult(subId) {
  activeTab = "history";
  setExamChrome(false);
  document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.tab === "history"));
  const sub = db.subjects.find((s) => s.id === subId);
  historyFolder = getTestFolderKey(sub);
  historySubjectId = subId;
  historyInspectUserId = currentUser.id;
  historyAuthorFilter = "all";
  historyStatusFilter = "all";

  setLoading(true, "Loading result...");
  try {
    await loadCoreData();
    await fetchHistorySubjectData(subId);
    renderHistoryReview();
  } finally {
    setLoading(false);
  }
}

/* =========================================================
   TAB 3: HISTORY (GROUP TEST + SUBJECT FOLDERS -> RANKING)
========================================================= */
function openHistoryFolder(folderKey) {
  haptic(10);
  cbtSetNavActiveTab("history");
  if (typeof pyqViewActive !== "undefined") pyqViewActive = false;
  if (typeof pyqReviewId !== "undefined") pyqReviewId = null;
  if (typeof pyqCurrentSubject !== "undefined") pyqCurrentSubject = null;
  if (typeof pqReviewQuizId !== "undefined") pqReviewQuizId = null;
  historyFolder = folderKey;
  historySubjectId = null;
  historyInspectUserId = null;
  saveRoute({ view: "historyFolder", tab: "history", folder: folderKey });
  window.scrollTo({ top: 0, behavior: "instant" });
  renderHistoryTab();
}

function closeHistoryFolder() {
  haptic(8);
  cbtSetNavActiveTab("history");
  if (typeof pyqViewActive !== "undefined") pyqViewActive = false;
  if (typeof pyqReviewId !== "undefined") pyqReviewId = null;
  if (typeof pyqCurrentSubject !== "undefined") pyqCurrentSubject = null;
  if (typeof pqReviewQuizId !== "undefined") pqReviewQuizId = null;
  historyFolder = null;
  historySubjectId = null;
  historyInspectUserId = null;
  saveRoute({ view: "tab", tab: "history" });
  window.scrollTo({ top: 0, behavior: "instant" });
  renderHistoryTab();
}

function renderHistoryTab() {
  cbtSetNavActiveTab("history");
  if (typeof pyqViewActive !== "undefined") pyqViewActive = false;
  const nonDraftSubs = db.subjects.filter((s) => s.status !== "draft"&&!s.archived);

  if (historyFolder) {
    renderHistoryFolderView(historyFolder, nonDraftSubs);
    return;
  }

  const groupOnlyCount = nonDraftSubs.filter((s) => !isSingleTest(s)).length;
  const adminDirectCount = nonDraftSubs.filter((s) => isSingleTest(s)).length;
  const groupMyDone = nonDraftSubs.filter((s) => hasSubmittedStatus(s.id, currentUser.id)).length;
  const groupHasLive = nonDraftSubs.some((s) => s.status === "live");

  document.getElementById("main-view").innerHTML = `
    <div class="section-title" style="margin-top:0;">All Tests & Practice Hub</div>

    <div class="history-group-banner anim-in" onclick="historyGroupTypeFilter='all'; openHistoryFolder('Group Test')">
      <div style="display:flex;align-items:center;gap:12px;min-width:0;">
        <div class="group-banner-icon">🏆</div>
        <div style="min-width:0;">
          <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
            <strong style="font-size:16px;color:#fff;">Group & Admin Tests</strong>
            ${groupHasLive ? `<span class="badge badge-live" style="font-size:10px;padding:2px 7px;">Live</span>` : ""}
          </div>
          <div style="font-size:12px;color:#cbd5e1;margin-top:2px;">
            👥 ${groupOnlyCount} Group • 👑 ${adminDirectCount} Admin Direct • ${groupMyDone} Attempted
          </div>
        </div>
      </div>
      <span style="font-size:18px;font-weight:800;color:#a5b4fc;flex-shrink:0;">&rarr;</span>
    </div>

    ${typeof renderPersonalHistoryBannerHtml === "function" ? renderPersonalHistoryBannerHtml() : ""}
    ${typeof renderAllTestsPyqSlotsHtml === "function" ? renderAllTestsPyqSlotsHtml() : ""}
  `;
}

function renderHistoryFolderView(folderKey, nonDraftSubs) {
  const allSubs = nonDraftSubs.slice();
  const groupCnt = allSubs.filter((s) => !isSingleTest(s)).length;
  const adminCnt = allSubs.filter((s) => isSingleTest(s)).length;
  const myDone = allSubs.filter((s) => hasSubmittedStatus(s.id, currentUser.id)).length;

  // Older saved routes have "all". Open one category and respect subsequent taps.
  if (historyGroupTypeFilter !== "group" && historyGroupTypeFilter !== "admin") {
    historyGroupTypeFilter = groupCnt || !adminCnt ? "group" : "admin";
  }
  const filteredSubs = allSubs.filter((s) => isSingleTest(s) === (historyGroupTypeFilter === "admin"));

  const listHtml = filteredSubs.length
    ? filteredSubs.reverse()
        .map((sub) => {
          const single = isSingleTest(sub);
          const totalTakers = single && sub.allowAdminAttempt === false ? Math.max(1, db.users.length - 1) : db.users.length;
          const subCount = db.users.filter((u) => hasSubmittedStatus(sub.id, u.id)).length;
          const iDone = hasSubmittedStatus(sub.id, currentUser.id);
          const dateStr = formatExamDate(sub);

          const typeBadge = single
            ? `<span class="cat-mini-pill" style="background:#fef3c7;color:#b45309;">👑 Admin Direct${sub.category && sub.category !== "Group Test" ? ` • ${esc(sub.category)}` : ""}</span>`
            : `<span class="cat-mini-pill" style="background:#eef2ff;color:#4f46e5;">👥 Group Test</span>`;

          return `
            <div class="card card-interactive anim-in gs57-link" role="button" tabindex="0" onclick="openHistorySubject('${escJs(sub.id)}')">
              <div class="card-header" style="margin-bottom:5px;">
                <div style="min-width:0;">
                  <div style="margin-bottom:4px;">${typeBadge}</div>
                  <h3>${esc(sub.title)}</h3>
                </div>
                <div style="display:flex;gap:5px;flex-shrink:0;align-items:center;">
                  ${iDone ? `<span class="badge badge-live">✓ Given</span>` : ""}
                  <span class="badge badge-${sub.status}">${sub.status}</span>
                </div>
              </div>
              <div class="meta-row" style="margin:0;">
                ${dateStr ? `<span>📅 ${esc(dateStr)}</span>` : ""}
                <span>Submitted: ${subCount}/${totalTakers}</span>
                <span>+${sub.marksPerQ} / -${sub.negMark}</span>
              </div>
            </div>`;
        })
        .join("")
    : `<div class="card muted anim-in" style="text-align:center;padding:24px;">No tests found for this filter.</div>`;

  document.getElementById("main-view").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <button class="btn btn-sm btn-outline" onclick="closeHistoryFolder()">&larr; Back</button>
      <span class="cat-mini-pill" style="background:#eef2ff;color:#4f46e5;">🏆 ${allSubs.length} Tests • ${myDone} Done</span>
    </div>

    <div class="card anim-in" style="padding:14px;">
      <h3 style="font-size:16.5px;">🏆 Group & Admin Tests</h3>
      <div class="muted" style="font-size:12px;">Leaderboards & full solutions for all Group and Admin Direct Tests</div>
    </div>

    <div class="filter-bar">
      <button class="filter-pill ${historyGroupTypeFilter === "group" ? "active" : ""}" onclick="historyGroupTypeFilter='group'; renderHistoryTab();">👥 Group (${groupCnt})</button>
      <button class="filter-pill ${historyGroupTypeFilter === "admin" ? "active" : ""}" onclick="historyGroupTypeFilter='admin'; renderHistoryTab();">👑 Admin Direct (${adminCnt})</button>
    </div>

    ${listHtml}
  `;
}

async function openHistorySubject(subId) {
  const screenOwner=cbtViewToken();
  haptic(10);
  cbtSetNavActiveTab("history");
  if (typeof pyqViewActive !== "undefined") pyqViewActive = false;
  if (typeof pyqReviewId !== "undefined") pyqReviewId = null;
  if (typeof pyqCurrentSubject !== "undefined") pyqCurrentSubject = null;
  if (typeof pqReviewQuizId !== "undefined") pqReviewQuizId = null;
  const sub = db.subjects.find((s) => s.id === subId);
  if (sub) historyFolder = getTestFolderKey(sub);
  historySubjectId = subId;
  historyInspectUserId = null;
  saveRoute({ view: "historySubject", tab: "history", subId });

  const isLiveSynced = typeof cbtLiveReady !== "undefined" && cbtLiveReady && currentUser && cbtLiveUid === currentUser.id;
  const subUsers = Object.values(db.attemptStatuses).filter((st) => st.subjectId === subId && st.submitted).map((st) => st.userId);
  const subAuthors = Object.values(db.setStatuses).filter((st) => st.subjectId === subId && st.status === "submitted" && st.count > 0).map((st) => st.authorId);
  const allSetsWarm = subAuthors.length > 0 && subAuthors.every((aid) => Boolean(db.sets[`${subId}_${aid}`]));
  const allAttsWarm = sub && sub.status === "completed" && subUsers.length > 0 && subUsers.every((u) => Boolean(db.attempts[`${subId}_${u}`])) && allSetsWarm;

  if (allAttsWarm && isLiveSynced) {
    renderHistoryLeaderboard(true);
    fetchHistorySubjectData(subId).catch(() => {});
    return;
  }

  setLoading(true, "Loading ranking...");
  try {
    if (!isLiveSynced) await loadCoreData();
    if(!cbtViewValid(screenOwner))return;
    const unlocked = await fetchHistorySubjectData(subId);
    if(!cbtViewValid(screenOwner))return;
    renderHistoryLeaderboard(unlocked);
  } catch (err) {
    if(!cbtViewValid(screenOwner))return;
    if(cbtIsRestoring)throw err;
    console.error(err);
    showToast("Failed to load test history.", "warn");
  } finally {
    if(cbtViewValid(screenOwner))setLoading(false);
  }
}

function completedTestDeleteButton(sub) {
  if (currentUser?.role !== "admin" || sub.status !== "completed") return "";
  return `<button type="button" class="btn btn-sm btn-danger-outline" aria-label="Delete completed test" onclick="gsDeleteGroup57('${escJs(sub.id)}')">Delete</button>`;
}

function renderHistoryLeaderboard(canView = true) {
  const sub = db.subjects.find((s) => s.id === historySubjectId);
  if (!sub) return switchTab("history");
  cbtSetNavActiveTab("history");
  const folderKey = getTestFolderKey(sub);
  const subjectKey = getTestSubjectKey(sub);
  const meta = getSubjectMeta(subjectKey);
  const dateStr = formatExamDate(sub);
  const single = isSingleTest(sub);
  const ownerId = getTestOwnerId(sub);

  const backBtnHtml = `<button class="btn btn-sm btn-outline" onclick="cbtUiBackOr(() => openHistoryFolder('${escJs(folderKey)}'))">&larr; Back </button>`;

  if (!canView) {
    const isAdminHostLive = single && currentUser.role === "admin" && currentUser.id === ownerId && sub.allowAdminAttempt === false;
    document.getElementById("main-view").innerHTML = `
      <div style="margin-bottom:12px;">${backBtnHtml}</div>
      <div class="card anim-in">
        <h3>${isAdminHostLive ? "Test is Currently Live" : "Answer Key is Server-Locked"}</h3>
        <p class="muted" style="margin-top:6px;">
          ${
            isAdminHostLive
              ? "Students are currently taking this test. Tap <b>Complete Test</b> below once everyone submits to unlock rankings and sheets."
              : "For fairness, submit your exam in <b>Live Test</b> first. Rankings and answer sheets will unlock immediately after submission."
          }
        </p>
        ${
          isAdminHostLive
            ? `<div class="btn-row"><button class="btn btn-success btn-full" onclick="changeSubjectStatus('${escJs(sub.id)}', 'completed')">Complete Test & Unlock Ranking</button></div>`
            : ""
        }
      </div>`;
    return;
  }

  const getAttTotalTimeSec = (att) => {
    if (!att) return Infinity;
    if (att.qTimes && typeof att.qTimes === "object") {
      const s = Object.values(att.qTimes).reduce((acc, v) => acc + (Number(v) || 0), 0);
      if (s > 0) return s;
    }
    if (att.submittedAt && att.startedAt && att.submittedAt >= att.startedAt) {
      return Math.floor((att.submittedAt - att.startedAt) / 1000);
    }
    return Infinity;
  };

  const submittedList = db.users
    .map((u) => ({ user: u, attempt: getAttempt(sub.id, u.id) }))
    .filter((x) => x.attempt && x.attempt.submittedAt && x.attempt.result)
    .sort((a, b) => {
      const ra = a.attempt.result;
      const rb = b.attempt.result;
      // 1. Marks / Number (Highest first)
      if ((rb.marks || 0) !== (ra.marks || 0)) return (rb.marks || 0) - (ra.marks || 0);
      // 2. Percent (Highest first)
      if ((rb.percent || 0) !== (ra.percent || 0)) return (rb.percent || 0) - (ra.percent || 0);
      // 3. Accuracy (Highest first)
      const accA = ra.attempted > 0 ? ra.correct / ra.attempted : 0;
      const accB = rb.attempted > 0 ? rb.correct / rb.attempted : 0;
      if (Math.abs(accB - accA) > 0.0001) return accB - accA;
      // 4. Fewer Wrong (Lowest first)
      if ((ra.wrong || 0) !== (rb.wrong || 0)) return (ra.wrong || 0) - (rb.wrong || 0);
      // 5. Faster Total Time (Lowest first)
      const tA = getAttTotalTimeSec(a.attempt);
      const tB = getAttTotalTimeSec(b.attempt);
      if (tA !== tB) return tA - tB;
      return (a.attempt.submittedAt || 0) - (b.attempt.submittedAt || 0);
    });

  const pending = db.users.filter((u) => {
    if (single && sub.allowAdminAttempt === false && u.id === ownerId) return false;
    const a = getAttempt(sub.id, u.id);
    return !a || !a.submittedAt;
  });

  const rowsHtml = submittedList.length
    ? submittedList
        .map(({ user, attempt }, idx) => {
          const r = attempt.result;
          const rankClass = idx === 0 ? "rank-1" : idx === 1 ? "rank-2" : idx === 2 ? "rank-3" : "";
          const barPct = Math.max(0, Math.min(100, r.percent));
          return `
            <div class="rank-row anim-in" onclick="openFriendReview('${escJs(user.id)}')">
              <div style="display:flex;align-items:center;flex:1;min-width:0;margin-right:10px;">
                <span class="rank-num ${rankClass}">#${idx + 1}</span>
                <div style="flex:1;min-width:0;">
                  <strong>${esc(user.name)}</strong>
                  <div class="muted" style="font-size:12px;">
                    Right: <b style="color:var(--success)">${r.correct}</b> • Wrong: <b style="color:var(--danger)">${r.wrong}</b> • Skip: <b style="color:var(--warn)">${r.skipped}</b>
                  </div>
                  <div class="score-bar-track">
                    <div class="score-bar-fill" style="width:${barPct}%"></div>
                  </div>
                </div>
              </div>
              <div style="text-align:right;flex-shrink:0;">
                <div style="font-size:16px;font-weight:800;color:var(--primary);">${r.marks}/${r.maxMarks}</div>
                <div style="font-size:12px;font-weight:800;">${r.percent}%</div>
              </div>
            </div>`;
        })
        .join("")
    : `<div class="card muted">No one has submitted this test yet.</div>`;

  const practiceBtnHtml = typeof startTestReattemptPractice === "function"
    ? `<button class="btn btn-sm btn-purple" onclick="startTestReattemptPractice('${escJs(sub.id)}')">🔄 Re-Attempt</button>`
    : "";

  document.getElementById("main-view").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;">
      ${backBtnHtml}
      ${practiceBtnHtml}
      ${submittedList.length ? "" : completedTestDeleteButton(sub)}
    </div>
    <div class="card anim-in">
      <div style="margin-bottom:5px;">
        ${single ? `<span class="cat-mini-pill" style="background:#fef3c7;color:#b45309;">👑 Admin Direct${sub.category && sub.category !== "Group Test" ? ` • ${esc(sub.category)}` : ""}</span>` : `<span class="cat-mini-pill" style="background:${meta.bg};color:${meta.color};">${meta.icon} Group Test</span>`}
      </div>
      <h3>${esc(sub.title)} — Performance Ranking</h3>
      ${dateStr ? `<div class="muted" style="font-size:12.5px;margin:3px 0 6px;">📅 Exam Date: <b>${esc(dateStr)}</b></div>` : ""}
      <p class="muted">Tap any member to view their complete question-by-question sheet (Right, Wrong & Skipped).</p>
    </div>
    ${rowsHtml}
    ${pending.length ? `<div class="card muted" style="font-size:13px;"><b>Pending:</b> ${pending.map((u) => esc(u.name)).join(", ")}</div>` : ""}
  `;
}

function openFriendReview(userId) {
  haptic(10);
  cbtSetNavActiveTab("history");
  historyInspectUserId = userId;
  historyAuthorFilter = "all";
  historyStatusFilter = "all";
  cbtScrollTopInstant();
  renderHistoryReview();
}

function selectHistoryAuthor(val, scrollTop = false) {
  haptic(10);
  historyAuthorFilter = val;
  historyStatusFilter = "all";
  renderHistoryReview();
  if (scrollTop && (window.scrollY || 0) > 12) window.scrollTo({ top: 0, behavior: "instant" });
}

function setHistoryStatusFilter(val) {
  const mapped = val === "correct" ? "right" : (val || "all");
  openHistoryReviewViewer("solution", mapped);
}

function buildHistoryReviewViewerItems(sub, targetUser, attempt, mode = "solution", statusFilter = "all") {
  const single = isSingleTest(sub);
  const isPractice = mode === "practice";
  const isOwnSheet = Boolean(currentUser && targetUser.id === currentUser.id);
  const sets = getEligibleSetsForUser(sub.id, targetUser.id);
  const markedMap = attempt.marked || {};
  const myOwnAttempt = !isOwnSheet && currentUser ? getAttempt(sub.id, currentUser.id) : attempt;
  const myOwnMarkedMap = (myOwnAttempt && myOwnAttempt.marked) || {};
  const hasTimeData = Boolean(attempt.qTimes && Object.keys(attempt.qTimes).length > 0);
  const allSubmittedUsers = db.users
    .map((u) => ({ user: u, att: getAttempt(sub.id, u.id) }))
    .filter((x) => x.att && x.att.submittedAt);

  const items = [];
  let runningNum = 0;

  sets.forEach(({ user: author, set }) => {
    if (!single && historyAuthorFilter !== "all" && historyAuthorFilter !== author.id) return;
    set.questions.forEach((q) => {
      runningNum++;
      const chosen = (attempt.answers && attempt.answers[q.id]) || null;
      const starKey = `${sub.id}_${q.id}`;
      const myExamMarked = Boolean(myOwnMarkedMap[q.id]);
      const myEffectiveStar = cbtIsQuestionStarred(starKey, myExamMarked);
      const filterStar = isOwnSheet ? myEffectiveStar : Boolean(markedMap[q.id]);
      const examStatus = !chosen ? "skipped" : chosen === q.correct ? "right" : "wrong";

      if (statusFilter === "starred") {
        if (!filterStar) return;
      } else if (statusFilter !== "all" && statusFilter !== examStatus) {
        return;
      }

      const mySec = attempt.qTimes ? (attempt.qTimes[q.id] || 0) : 0;
      const marksBadgeText = isPractice
        ? (examStatus === "right" ? "✓ Exam: Right" : examStatus === "wrong" ? "✕ Exam: Wrong" : "⏭ Exam: Skip")
        : (examStatus === "right" ? `Right (+${sub.marksPerQ})` : examStatus === "wrong" ? `Wrong (-${sub.negMark})` : "Skipped (0)");

      let metaHtml = "";
      if (!isPractice) {
        const eligibleSolvers = single
          ? allSubmittedUsers
          : allSubmittedUsers.filter((x) => x.user.id !== author.id);
        const rightSolversCount = eligibleSolvers.filter((x) => x.att.answers && x.att.answers[q.id] === q.correct).length;
        const timedSolvers = eligibleSolvers.filter((x) => x.att.qTimes && typeof x.att.qTimes[q.id] === "number");

        let avgSec = 0;
        if (timedSolvers.length > 0) {
          const sumSec = timedSolvers.reduce((acc, x) => acc + (x.att.qTimes[q.id] || 0), 0);
          avgSec = Math.round(sumSec / timedSolvers.length);
        }

        let speedTagHtml = "";
        if (hasTimeData && timedSolvers.length > 1) {
          if (examStatus === "right" && mySec > 0 && mySec <= avgSec) {
            speedTagHtml = `<span class="insight-tag insight-fast" style="margin-left:0;">⚡ Fast & Right</span>`;
          } else if (examStatus === "wrong" && mySec > avgSec + 5) {
            speedTagHtml = `<span class="insight-tag insight-slow" style="margin-left:0;">🐢 Overtime & Wrong</span>`;
          }
        }

        metaHtml = `
          <div class="q-meta-strip">
            ${!single ? `<span class="q-meta-pill pill-author">✍️ Set by <b>${esc(author.name.split(" ")[0])}</b></span>` : ""}
            ${timedSolvers.length > 0 ? `<span class="q-meta-pill pill-avg-time">📊 Avg: <b>${formatQTime(avgSec)}</b></span>` : ""}
            <button type="button" class="q-meta-pill pill-solved-btn" onclick="openQuestionSolversModal('${escJs(sub.id)}', '${escJs(author.id)}', '${escJs(q.id)}')">
              ✓ <b>${rightSolversCount}/${eligibleSolvers.length}</b> Right <span class="pill-arrow">↗</span>
            </button>
            ${speedTagHtml}
            ${currentUser && currentUser.role === "admin" && typeof openFixAnswerKeyModal === "function" ? `<button type="button" class="q-meta-pill" style="background:#fffbeb;color:#b45309;border-color:#fcd34d;cursor:pointer;font-weight:800;" onclick="openFixAnswerKeyModal('${escJs(sub.id)}', '${escJs(author.id)}', '${escJs(q.id)}')">🔧 Fix Ans</button>` : ""}
          </div>`;
      }

      items.push({
        uidKey: `grp_${sub.id}_${author.id}_${q.id}`,
        starKey,
        examMarked: myExamMarked,
        qNum: runningNum,
        authorId: author.id,
        q,
        examChosen: chosen,
        examStatus,
        isStar: myEffectiveStar,
        timeSec: mySec,
        sourceLabel: isPractice && !single ? `✍️ Set by <b>${esc(author.name.split(" ")[0])}</b>` : "",
        metaHtml,
        marksBadgeText,
        leitnerEligible: false
      });
    });
  });

  return items;
}

function openHistoryReviewViewer(mode = "solution", statusFilter = "all") {
  const sub = db.subjects.find((s) => s.id === historySubjectId);
  const targetUser = getUser(historyInspectUserId);
  const attempt = sub && getAttempt(sub.id, targetUser.id);
  if (!sub || !attempt || !attempt.result) {
    showToast("Could not load result data.", "warn");
    return;
  }

  const isOwnSheet = Boolean(currentUser && targetUser.id === currentUser.id);
  const finalMode = mode === "practice" && isOwnSheet ? "practice" : "solution";
  const finalFilter = statusFilter === "correct" ? "right" : (statusFilter || "all");
  const single = isSingleTest(sub);

  const items = buildHistoryReviewViewerItems(sub, targetUser, attempt, finalMode, finalFilter);
  if (!items.length) {
    showToast("No questions found in this category.", "warn");
    return;
  }

  const authorScopePrefix =
    !single && historyAuthorFilter !== "all"
      ? `${getUser(historyAuthorFilter).name.split(" ")[0]} Set • `
      : "";
  const titleText = isOwnSheet
    ? `${authorScopePrefix}${sub.title}`
    : `${targetUser.name.split(" ")[0]} • ${authorScopePrefix}${sub.title}`;

  if (typeof cbtOpenUniversalViewer === "function") {
    cbtOpenUniversalViewer({
      source: "group",
      title: titleText,
      mode: finalMode,
      initialStatusFilter: finalFilter,
      itemsAlreadyFiltered: true,
      preserveOrigChips: true,
      showFinishSummary: false,
      items,
      onBack: () => {
        renderHistoryReview();
        window.scrollTo({ top: 0, behavior: "instant" });
      }
    });
  }
}

function refreshHistoryReviewViewer() {
  if (typeof cbtUvActive === "undefined" || !cbtUvActive || typeof cbtUvState === "undefined" || !cbtUvState || cbtUvState.source !== "group") {
    renderHistoryReview();
    return;
  }
  const sub = db.subjects.find((s) => s.id === historySubjectId);
  const targetUser = getUser(historyInspectUserId);
  const attempt = sub && getAttempt(sub.id, targetUser.id);
  if (!sub || !attempt || !attempt.result) {
    renderHistoryReview();
    return;
  }

  const freshAll = buildHistoryReviewViewerItems(sub, targetUser, attempt, cbtUvState.mode, "all");
  const freshByKey = new Map(freshAll.map((it) => [it.uidKey, it]));
  cbtUvState.items = cbtUvState.items.map((oldIt) => freshByKey.get(oldIt.uidKey) || oldIt);
  const stg = document.getElementById("cbt-uv-stage");
  if (stg) stg.dataset.shellSig = "";
  if (typeof cbtUvRenderScreen === "function") cbtUvRenderScreen();
}

function renderHistoryReview() {
  cbtSetNavActiveTab("history");
  const sub = db.subjects.find((s) => s.id === historySubjectId);
  const targetUser = getUser(historyInspectUserId);
  const attempt = getAttempt(sub.id, targetUser.id);
  if (!attempt || !attempt.result) return openHistorySubject(historySubjectId);
  const r = attempt.result;
  const dateStr = formatExamDate(sub);
  const single = isSingleTest(sub);
  const subjectKey = getTestSubjectKey(sub);
  const meta = getSubjectMeta(subjectKey);
  const isOwnSheet = Boolean(currentUser && targetUser.id === currentUser.id);

  saveRoute({ view: "historyReview", tab: "history", subId: historySubjectId, userId: historyInspectUserId, authorFilter: historyAuthorFilter, statusFilter: "all" });

  let activeStats = {
    scopeLabel: single ? `👑 Admin Direct • ${subjectKey}` : "Overall (All Sets Combined)",
    shortScope: single ? `👑 ${subjectKey}` : "👥 Overall All Sets",
    totalQ: r.totalQ,
    attempted: r.attempted,
    correct: r.correct,
    wrong: r.wrong,
    skipped: r.skipped,
    marks: r.marks,
    maxMarks: r.maxMarks,
    percent: r.percent
  };

  if (!single && historyAuthorFilter !== "all") {
    const found = r.byAuthor.find((b) => b.authorId === historyAuthorFilter);
    if (found) {
      const pct = found.maxMarks > 0 ? round2((found.marks / found.maxMarks) * 100) : 0;
      activeStats = {
        scopeLabel: `${found.authorName}'s Question Set`,
        shortScope: `✍️ ${found.authorName.split(" ")[0]}'s Set`,
        totalQ: found.total,
        attempted: found.attempted,
        correct: found.correct,
        wrong: found.wrong,
        skipped: found.skipped,
        marks: found.marks,
        maxMarks: found.maxMarks,
        percent: pct
      };
    }
  }

  const accuracyPct = activeStats.attempted > 0 ? Math.round((activeStats.correct / activeStats.attempted) * 100) : 0;
  const clampedPct = Math.max(0, Math.min(100, activeStats.percent));
  const ringC = 213.63;
  const ringOffset = ringC - (ringC * clampedPct) / 100;

  const showAuthorBreakdown = !single && r.byAuthor && r.byAuthor.length > 1;

  const topAuthorTabs = showAuthorBreakdown
    ? `<div class="result-switcher">
         <button class="filter-pill ${historyAuthorFilter === "all" ? "active" : ""}" onclick="selectHistoryAuthor('all')">Overall (${r.totalQ})</button>
         ${r.byAuthor
           .map(
             (b) =>
               `<button class="filter-pill ${historyAuthorFilter === b.authorId ? "active" : ""}" onclick="selectHistoryAuthor('${escJs(b.authorId)}')">${esc(b.authorName.split(" ")[0])} (${b.correct}/${b.total})</button>`
           )
           .join("")}
       </div>`
    : "";

  const sets = getEligibleSetsForUser(sub.id, targetUser.id);
  const markedMap = attempt.marked || {};
  const hasTimeData = Boolean(attempt.qTimes && Object.keys(attempt.qTimes).length > 0);
  const checkQStar = (qId) => (isOwnSheet ? cbtIsQuestionStarred(`${sub.id}_${qId}`, markedMap[qId]) : Boolean(markedMap[qId]));

  let scopeStarred = 0;
  let scopeTimeSec = 0;
  let scopeTimeCount = 0;

  sets.forEach(({ user: author, set }) => {
    if (!single && historyAuthorFilter !== "all" && historyAuthorFilter !== author.id) return;
    set.questions.forEach((q) => {
      if (checkQStar(q.id)) scopeStarred++;
      if (hasTimeData) {
        scopeTimeSec += attempt.qTimes[q.id] || 0;
        scopeTimeCount++;
      }
    });
  });

  const breakdownSectionHtml = showAuthorBreakdown
    ? `<div class="section-title"><span>Member-wise Breakdown</span></div>
       ${r.byAuthor
         .map((b) => {
           const isSelected = historyAuthorFilter === b.authorId;
           const authorSet = db.sets[`${sub.id}_${b.authorId}`];
           const bStarred = authorSet ? authorSet.questions.filter((q) => checkQStar(q.id)).length : 0;
           return `
           <div class="breakdown-card ${isSelected ? "active-author" : ""}" onclick="selectHistoryAuthor('${escJs(b.authorId)}', true)">
             <div>
               <strong>${esc(b.authorName)}'s Set ${isSelected ? "• Active" : ""}</strong>
               <div class="muted" style="font-size:12px;">
                 Right: <b style="color:var(--success)">${b.correct}</b> •
                 Wrong: <b style="color:var(--danger)">${b.wrong}</b> •
                 Skip: <b style="color:var(--warn)">${b.skipped}</b> •
                 ★ Star: <b style="color:var(--purple)">${bStarred}</b>
               </div>
             </div>
             <div style="text-align:right;flex-shrink:0;">
               <div style="font-weight:800;color:var(--primary);">${b.marks} / ${b.maxMarks}</div>
               <div style="font-size:11px;color:var(--muted);font-weight:700;">${isSelected ? "Selected ✓" : "View Stats &rarr;"}</div>
             </div>
           </div>`;
         })
         .join("")}`
    : "";

  const avgTimeDisplay = hasTimeData && scopeTimeCount > 0
    ? formatQTime(Math.round(scopeTimeSec / scopeTimeCount))
    : "--";

  const scopeTimeTag =
    hasTimeData && scopeTimeCount > 0
      ? ` • ⏱ ${formatQTime(scopeTimeSec)}`
      : "";

  const solActionsHtml = isOwnSheet
    ? `<div class="sol-launch-actions-2">
         <button type="button" class="btn btn-sm btn-primary" onclick="event.stopPropagation(); openHistoryReviewViewer('solution', 'all')">
           👁 View Solutions
         </button>
         <button type="button" class="btn btn-sm btn-purple" onclick="event.stopPropagation(); openHistoryReviewViewer('practice', 'all')">
           🎯 Practice
         </button>
       </div>`
    : `<div class="sol-launch-footer">
         <span class="sol-launch-sub">${esc(targetUser.name.split(" ")[0])}'s 1-by-1 Answer Sheet & Group Avg</span>
         <span class="sol-launch-cta">👁 View Solutions &rarr;</span>
       </div>`;

  const solutionsCardHtml = `
    <div class="section-title"><span>Answer Key & Solutions</span></div>
    <div class="card card-interactive sol-launch-card anim-in" onclick="openHistoryReviewViewer('solution', 'all')">
      <div class="sol-launch-top">
        <div class="sol-launch-icon" style="background:${meta.bg};color:${meta.color};">📖</div>
        <div class="sol-launch-info">
          <div class="sol-launch-pills">
            <span class="cat-mini-pill" style="background:var(--primary-soft);color:var(--primary);">${esc(activeStats.shortScope)}</span>
            <span class="cat-mini-pill sol-qcnt-pill">${activeStats.totalQ} Qs</span>
            ${!isOwnSheet ? `<span class="cat-mini-pill sol-qcnt-pill">${esc(targetUser.name.split(" ")[0])}</span>` : ""}
          </div>
          <div class="sol-launch-title">${esc(getTestDisplayTitle(sub))}</div>
          <div class="sol-launch-stats">
            <span>Right: <b style="color:var(--success)">${activeStats.correct}</b></span>
            <span>Wrong: <b style="color:var(--danger)">${activeStats.wrong}</b></span>
            <span>Skip: <b style="color:var(--warn)">${activeStats.skipped}</b></span>
            ${scopeStarred > 0 ? `<span>★ <b style="color:var(--purple)">${scopeStarred}</b></span>` : ""}
          </div>
        </div>
      </div>
      ${solActionsHtml}
    </div>`;

  document.getElementById("main-view").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
      <button type="button" class="btn btn-sm btn-outline" onclick="openHistorySubject('${escJs(sub.id)}')">&larr; Ranking</button>
      ${!single && historyAuthorFilter !== "all" ? `<button type="button" class="btn btn-sm btn-primary" onclick="selectHistoryAuthor('all')">Overall Data</button>` : ""}
      ${completedTestDeleteButton(sub)}
    </div>

    ${topAuthorTabs}

    <div class="card hero-result-card anim-in">
      <div class="hero-top">
        <div>
          <h3 style="font-size:18px;">${esc(targetUser.name)}</h3>
          <div class="hero-sub">${esc(getTestDisplayTitle(sub))}${dateStr ? ` • 📅 ${esc(dateStr)}` : ""}</div>
          <div class="scope-pill">${esc(activeStats.scopeLabel)}${scopeTimeTag}</div>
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
            <span class="ring-pct">${activeStats.percent}%</span>
            <span class="ring-lbl">Score</span>
          </div>
        </div>
      </div>

      <div class="stat-grid-3">
        <div class="stat-box"><div class="stat-val" style="color:#a5b4fc">${activeStats.marks}/${activeStats.maxMarks}</div><div class="stat-lbl">Marks</div></div>
        <div class="stat-box"><div class="stat-val">${activeStats.attempted}/${activeStats.totalQ}</div><div class="stat-lbl">Attempted</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#38bdf8">${accuracyPct}%</div><div class="stat-lbl">Accuracy</div></div>
        <div class="stat-box clickable" onclick="openHistoryReviewViewer('solution', 'all')"><div class="stat-val">${activeStats.totalQ}</div><div class="stat-lbl">Total Qs ↗</div></div>
        <div class="stat-box clickable" onclick="openHistoryReviewViewer('solution', 'right')"><div class="stat-val" style="color:#34d399">${activeStats.correct}</div><div class="stat-lbl">Right ↗</div></div>
        <div class="stat-box clickable" onclick="openHistoryReviewViewer('solution', 'wrong')"><div class="stat-val" style="color:#fb7185">${activeStats.wrong}</div><div class="stat-lbl">Wrong ↗</div></div>
        <div class="stat-box clickable" onclick="openHistoryReviewViewer('solution', 'skipped')"><div class="stat-val" style="color:#fbbf24">${activeStats.skipped}</div><div class="stat-lbl">Skipped ↗</div></div>
        <div class="stat-box clickable" onclick="openHistoryReviewViewer('solution', 'starred')"><div class="stat-val" style="color:#c084fc">★ ${scopeStarred}</div><div class="stat-lbl">Starred ↗</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#e2e8f0">${avgTimeDisplay}</div><div class="stat-lbl">Avg Time/Q</div></div>
      </div>
    </div>

    ${breakdownSectionHtml}
    ${solutionsCardHtml}
  `;
}

if(document.currentScript && typeof firebase!=="undefined" && typeof firebaseConfig!=="undefined"){
  cbtInitSdkOnce();
}

// V28 Clean Non-Blocking Offline & Exam Delivery Guard (Zero ugly white overlay!)
const cbtNet = {
  preview:false, owner:null, choice:null, tab:"create", state:"",
  slow:0, retry:0, retries:0, interrupted:false, onlineJob:null, pending:null,
  verified:null, lock:null, fault:false, serial:0
};
const cbtTabs={create:"Create",live:"Live Test",history:"All Tests",stats:"My Stats"};
function cbtOffline(){return navigator.onLine===false||cbtNet.interrupted;}
function cbtViewKey(user){return "cbt_readonly_25:"+(user?.uid||"");}
function cbtViewer(user=auth?.currentUser){
  return user?.uid?{uid:user.uid,login:user.metadata?.lastSignInTime||""}:null;
}
function cbtReadOverview(){return null;}
function cbtRememberOverview(){}
function cbtHidePreview(){
  cbtNet.preview=false;
  cbtNet.owner=null;
  cbtNet.state="";
  if(cbtNet.lock){for(const node of cbtNet.lock)node.inert=false;cbtNet.lock=null;}
  if(!cbtOffline())cbtExamSignal("");
}
function cbtResetConnection(uid){
  ++cbtNet.serial;
  clearTimeout(cbtNet.slow);clearTimeout(cbtNet.retry);
  cbtHidePreview();
  if(uid)try{localStorage.removeItem(cbtViewKey({uid}));}catch(_){}
  Object.assign(cbtNet,{choice:null,interrupted:false,onlineJob:null,
    pending:null,verified:null,retries:0,fault:false});
  cbtExamSignal("");
}
function cbtOpenTimedExam(){
  return cbtTimedContext() || (cbtValid(cbtSession()) &&
    typeof cbtBlitzActive!=="undefined" && cbtBlitzActive && cbtBlitzRun && !cbtBlitzRun.finished);
}
function cbtShowPreview(state){
  if(cbtLeaving||cbtNet.pending)return;
  if(currentUser){
    cbtExamSignal(cbtOpenTimedExam() ? "Offline · Timer running" : "Offline · Showing cached data");
    return;
  }
  if(state==="offline"||state==="failed"||state==="stalled"){
    cbtStartupFailure(navigator.onLine===false ? "You're offline. Connect to sign in." : "Couldn’t connect. Check your internet and tap Retry.");
  }
}
function cbtStartupWatch(gen){
  clearTimeout(cbtNet.slow);
  cbtNet.slow=setTimeout(()=>{
    if(gen===cbtEpoch&&cbtStartupActive&&!cbtLeaving&&!currentUser){
      cbtStartupFailure(navigator.onLine===false?"You're offline. Connect and retry.":"Slow connection. Tap Retry.");
    }
  },12000);
}
function cbtReadWithLimit(read,ms=9000){
  let handle;
  const limit=new Promise((_,reject)=>{handle=setTimeout(()=>reject(Object.assign(Error("Connection timeout"),{code:"unavailable"})),ms);});
  return Promise.race([read,limit]).finally(()=>clearTimeout(handle));
}
function cbtRetryLater(){
  clearTimeout(cbtNet.retry);
  if(navigator.onLine===false||cbtNet.retries>=3||cbtLeaving)return;
  const serial=cbtNet.serial;
  cbtNet.retry=setTimeout(()=>{
    if(serial===cbtNet.serial && !document.hidden && (cbtBootBlocked||cbtNet.interrupted))cbtReconnect();
  },[2000,5000,12000][cbtNet.retries++]);
}
function cbtNetworkFailure(){
  cbtStartupActive=false;
  clearTimeout(cbtNet.slow);
  if(currentUser){
    cbtNet.interrupted=true;
    cbtExamSignal(cbtOpenTimedExam() ? "Offline · Timer running" : "Offline · Showing cached data");
    cbtRetryLater();
    return;
  }
  cbtBootBlocked=true;
  cbtNet.interrupted=true;
  cbtStartupFailure(navigator.onLine===false ? "You're offline. Connect to sign in." : "Connection failed. Tap Retry.");
  cbtRetryLater();
}
function cbtEntered(){
  clearTimeout(cbtNet.slow);clearTimeout(cbtNet.retry);
  cbtNet.retries=0;
  if(cbtBootBlocked||cbtLeaving)return;
  if(navigator.onLine===false){cbtOnDisconnect();return;}
  if(cbtNet.interrupted){
    const serial=cbtNet.serial;
    Promise.resolve(cbtNet.onlineJob).then(()=>{
      if(serial===cbtNet.serial&&cbtNet.interrupted&&!cbtLeaving)cbtReconnect();
    });
    return;
  }
  cbtHidePreview();
}
function cbtExamSignal(text){
  const note=document.getElementById("exam-offline");
  if(!note)return;
  note.textContent=text;
  note.classList.toggle("hidden",!text);
}
function cbtOnDisconnect(){
  cbtNet.interrupted=true;
  if(cbtLeaving||cbtNet.pending)return;
  if(cbtOpenTimedExam()){
    if(cbtTimedContext())cbtSaveExamShieldNow(false);
    else cbtSaveBlitzReloadSnap();
    cbtExamSignal("Offline · Timer running");
    return;
  }
  if(currentUser){
    cbtExamSignal("Offline · Showing cached data");
  }
}
function cbtReconnect(manual=false){
  if(cbtLeaving)return;
  if(navigator.onLine===false){cbtOnDisconnect();return;}
  if(cbtNet.onlineJob)return cbtNet.onlineJob;
  if(!auth||cbtNet.fault){
    if(manual||cbtNet.fault)location.reload();
    return;
  }
  if(cbtStartupActive||cbtEntering)return;
  clearTimeout(cbtNet.retry);
  const serial=++cbtNet.serial;
  const wasOffline = cbtNet.interrupted;
  const task=(async()=>{
    if(cbtBootBlocked || !currentUser){
      if(!cbtBootBlocked&&!cbtNet.interrupted)return;
      cbtNet.interrupted=false;
      return cbtAuthChanged(auth.currentUser);
    }
    const t=cbtSession();
    if(!cbtValid(t))return;
    if(cbtNet.interrupted||cbtNet.pending){
      try{
        const doc=await cbtReadWithLimit(fs.collection("members").doc(t.uid).get({source:"server"}));
        if(!cbtValid(t)||serial!==cbtNet.serial||navigator.onLine===false)return;
        if(doc.metadata?.fromCache)throw Error("Offline");
        if(!doc.exists)return cbtLogout();
        if(doc.data().role && currentUser.role!==doc.data().role){
          if(cbtTimedContext())cbtSaveExamShieldNow(false);
          location.reload();
          return;
        }
        currentUser={...doc.data(),id:t.uid};
        cbtSaveMemberCache(currentUser);
        cbtNet.verified=t;
        document.getElementById("btn-manage-users").classList.toggle("hidden",currentUser.role!=="admin");
        cbtLastFocusSyncMs=Date.now();
      }catch(e){
        if(!cbtValid(t)||serial!==cbtNet.serial)return;
        if(e.code==="permission-denied")return cbtLogout();
        cbtNet.interrupted=true;
        cbtExamSignal(cbtOpenTimedExam() ? "Offline · Timer running" : "Offline · Showing cached data");
        cbtRetryLater();
        return;
      }
      cbtNet.interrupted=false;
      cbtExamSignal("");
      cbtEntered();
      if(wasOffline && !cbtOpenTimedExam()) showToast("Back online — synced!", "success");
    }
    if(!cbtValid(t))return;
    if(cbtNet.pending)return cbtRetryExamFinish();
    if(cbtDeferredCore?.failed&&!cbtIsAnyExamRunning())cbtWaitCore(cbtViewToken());
    cbtResumeNow();
    if(cbtCloudSync.dirty)cbtCloudSyncFlushNow().catch(()=>{});
    if(examSubjectId && !getAttempt(examSubjectId,t.uid)?._submitting)
      scheduleAttemptCloudSave(examSubjectId);
  })().finally(()=>{
    if(cbtNet.onlineJob===task) cbtNet.onlineJob=null;
  });
  cbtNet.onlineJob=task;
  return task;
}

// Offline only suspends delivery. No timer pause and no provisional score.
function cbtTimedContext(){
  if(!cbtValid(cbtSession()))return null;
  if(pyqRun && pyqActiveMeta)return {kind:"pyq",id:pyqActiveMeta.id,run:pyqRun};
  if(pqRun && pqActiveQuiz)return {kind:"pq",id:pqActiveQuiz.id,run:pqRun};
  const att=examSubjectId&&getAttempt(examSubjectId,currentUser.id);
  return att && !att.submittedAt?{kind:"live",id:examSubjectId,run:att}:null;
}
function cbtCanStart(allowLocalOffline=false){
  if(cbtNet.pending)return false;
  if(allowLocalOffline)return true;
  if(!cbtOffline())return true;
  showToast("You're offline. Connect to start a new exam.", "warn");
  return false;
}
function cbtPendingKey(kind){return cbtOwnerKey("cbt_finish_v25_"+kind);}
function cbtShowPending(p,failed=false){
  const panel=document.getElementById("delivery-pending");
  panel.classList.remove("hidden");
  document.getElementById("delivery-title").textContent=p.auto?"Time’s up":"Submission pending";
  document.getElementById("delivery-text").textContent=failed?
    (p.run._remoteConflict||"Submission not confirmed. Check your connection and retry."):
    "Waiting for a connection to submit. Keep this screen open.";
  const retry=document.getElementById("delivery-retry");
  retry.disabled=false;
  retry.onclick=()=>cbtReconnect(true);
  document.getElementById("main-view").inert=true;
  retry.focus?.({preventScroll:true});
}
function cbtUnlockDelivery(){
  cbtNet.pending=null;
  document.getElementById("delivery-pending").classList.add("hidden");
  document.getElementById("main-view").inert=false;
}
function cbtParkExam(kind,run,auto){
  if(!cbtOffline() && (!cbtNet.pending || (cbtNet.pending.busy && cbtNet.pending.run===run)))return false;
  const ctx=cbtTimedContext();
  if(!ctx||ctx.kind!==kind||run!==ctx.run)return true;
  if(cbtNet.pending)return true;
  if(kind==="live"){stopAllTimers();clearTimeout(attemptSaveTimer);}
  if(kind==="pq")pqStopTimer();
  if(kind==="pyq")pyqStopTimer();
  if(cbtExitPrompt)cbtDismissExit();
  cbtSaveExamShieldNow(false);
  const p=cbtNet.pending={...ctx,token:cbtSession(),auto:!!auto};
  try{
    const shield=cbtReadExamShield(kind);
    if(shield?.startedAt!==run.startedAt)throw Error();
    localStorage.setItem(cbtPendingKey(kind),JSON.stringify({
      uid:p.token.uid,id:p.id,startedAt:run.startedAt,auto:p.auto,revision:run.revision||0
    }));
  }catch(_){showToast("Local backup unavailable. Keep this screen open.","warn");}
  cbtExamSignal("");
  cbtShowPending(p);
  return true;
}
function cbtCheckDelivery(){
  const ctx=cbtTimedContext();
  if(!ctx||ctx.run._submitting||cbtNet.pending||cbtOffline())return;
  try{
    const m=JSON.parse(localStorage.getItem(cbtPendingKey(ctx.kind)));
    if(!m||m.uid!==currentUser.id||m.id!==ctx.id||m.startedAt!==ctx.run.startedAt)return;
    if(!m.auto && ctx.kind==="live" && m.revision!==(ctx.run.revision||0)){
      showToast("Answers changed since your last submission request. Review them before submitting.","warn");
      return;
    }
    cbtNet.pending={...ctx,token:cbtSession(),auto:m.auto};
    cbtShowPending(cbtNet.pending);
    cbtRetryExamFinish();
  }catch(_){}
}
function cbtDeliveryAck(kind){
  try{localStorage.removeItem(cbtPendingKey(kind));}catch(_){}
  if(cbtNet.pending?.kind===kind)cbtUnlockDelivery();
}
async function cbtRetryExamFinish(){
  const p=cbtNet.pending;
  if(!p||p.busy||cbtOffline()||!cbtValid(p.token)||cbtTimedContext()?.run!==p.run)return;
  p.busy=true;
  document.getElementById("delivery-retry").disabled=true;
  document.getElementById("delivery-text").textContent="Submitting…";
  try{
    if(p.kind==="live")await finalizeSubjectExam(p.id,p.auto);
    if(p.kind==="pq")await finalizePersonalExam(p.auto);
    if(p.kind==="pyq")await finalizePyqExam(p.auto);
  }finally{
    p.busy=false;
    if(cbtValid(p.token)&&cbtNet.pending===p)cbtShowPending(p,true);
  }
}
