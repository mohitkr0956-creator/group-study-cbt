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
  fs.enablePersistence({ synchronizeTabs: true }).catch(() => {});
  return true;
}

function getSecondaryAuth() {
  if (!helperApp) {
    helperApp = firebase.initializeApp(firebaseConfig, "AdminHelperApp");
    helperAuth = helperApp.auth();
  }
  return helperAuth;
}

// 4-digit PIN ko Firebase Auth ke 6+ char password me convert karna
function pinToPassword(pin) {
  return `CBT_PIN_${pin}`;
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
function setLoading(show, text = "Syncing...") {
  document.getElementById("loader-text").textContent = text;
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
  toastTimer = setTimeout(() => { box.innerHTML = ""; }, 2600);
}

function esc(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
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

function stopAllTimers() {
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  if (countdownInterval) { clearInterval(countdownInterval); countdownInterval = null; }
}

function setExamChrome(isExamActive) {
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
  const snap = await fs.collection("members").orderBy("createdAt", "asc").get();
  db.users = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

let cbtCoreLoadPromise = null;
let cbtLastCoreLoadMs = 0;

async function loadCoreData() {
  if (cbtCoreLoadPromise) return cbtCoreLoadPromise;
  cbtCoreLoadPromise = (async () => {
    const [memSnap, subSnap, stSnap, attStSnap] = await Promise.all([
      fs.collection("members").orderBy("createdAt", "asc").get(),
      fs.collection("subjects").orderBy("createdAt", "asc").get(),
      fs.collection("setStatus").get(),
      fs.collection("attemptStatus").get()
    ]);

    db.users = memSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    db.subjects = subSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

    db.setStatuses = {};
    stSnap.forEach((d) => { db.setStatuses[d.id] = d.data(); });

    db.attemptStatuses = {};
    attStSnap.forEach((d) => { db.attemptStatuses[d.id] = d.data(); });

    if (currentUser) {
      const fresh = db.users.find((u) => u.id === currentUser.id);
      if (fresh) currentUser = fresh;
    }
    cbtLastCoreLoadMs = Date.now();
    saveCoreCache();
  })().finally(() => {
    cbtCoreLoadPromise = null;
  });
  return cbtCoreLoadPromise;
}

async function fetchMySet(subId) {
  const key = `${subId}_${currentUser.id}`;
  const doc = await fs.collection("sets").doc(key).get();
  if (doc.exists) {
    db.sets[key] = doc.data();
  } else {
    db.sets[key] = { subjectId: subId, authorId: currentUser.id, status: "draft", questions: [] };
  }
  return db.sets[key];
}

async function saveMySetToCloud(subId) {
  const key = `${subId}_${currentUser.id}`;
  const setObj = getSet(subId, currentUser.id);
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

  db.setStatuses[key] = statusObj;
}

async function fetchLiveExamData(subId) {
  const sub = db.subjects.find((s) => s.id === subId);
  const eligibleIds = getEligibleAuthorIdsForUser(sub, currentUser.id);

  const setPromises = eligibleIds.map(async (authorId) => {
    const key = `${subId}_${authorId}`;
    const doc = await fs.collection("sets").doc(key).get();
    if (doc.exists) db.sets[key] = doc.data();
  });

  const attKey = `${subId}_${currentUser.id}`;
  const attPromise = fs.collection("attempts").doc(attKey).get().then((doc) => {
    if (doc.exists) db.attempts[attKey] = doc.data();
  });

  await Promise.all([...setPromises, attPromise]);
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

function scheduleAttemptCloudSave(subId) {
  if (!currentUser || !subId) return;
  const liveKey = `${subId}_${currentUser.id}`;
  const liveAtt = db.attempts[liveKey];
  if (liveAtt && !liveAtt.submittedAt) {
    liveAtt.updatedAt = Date.now();
    cbtSyncLiveActivePack(subId);
  }
  if (attemptSaveTimer) clearTimeout(attemptSaveTimer);
  attemptSaveTimer = setTimeout(async () => {
    if (!currentUser) return;
    const key = `${subId}_${currentUser.id}`;
    const att = db.attempts[key];
    if (!att || att.submittedAt) return;
    try {
      const cleanAtt = { ...att };
      delete cleanAtt._submitting;
      delete cleanAtt._monoStart;
      delete cleanAtt._baseElapsed;
      delete cleanAtt._maxElapsed;
      // Full .set(cleanAtt) (not merge:true) so Cleared answers and Un-starred flags delete cleanly in Firestore!
      await fs.collection("attempts").doc(key).set(cleanAtt);
    } catch (err) {
      console.error("Auto-save warning:", err);
    }
  }, 500);
}

async function fetchHistorySubjectData(subId) {
  const sub = db.subjects.find((s) => s.id === subId);
  const myAttKey = `${subId}_${currentUser.id}`;
  const myAttDoc = await fs.collection("attempts").doc(myAttKey).get();
  if (myAttDoc.exists) db.attempts[myAttKey] = myAttDoc.data();

  const canView = sub.status === "completed" || (myAttDoc.exists && myAttDoc.data().submittedAt);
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
      const d = await fs.collection("sets").doc(k).get();
      if (d.exists) db.sets[k] = d.data();
    }),
    ...submittedUsers.map(async (uidVal) => {
      const k = `${subId}_${uidVal}`;
      const d = await fs.collection("attempts").doc(k).get();
      if (d.exists) db.attempts[k] = d.data();
    })
  ]);

  return true;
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
  const sSig = db.subjects.map((s) => `${s.id}:${s.status}:${s.title}:${s.startTimeMs || 0}`).join("|");
  const stKeys = Object.keys(db.setStatuses);
  let stSum = 0;
  for (let i = 0; i < stKeys.length; i++) {
    const v = db.setStatuses[stKeys[i]];
    if (v) stSum += (v.count || 0) + (v.status === "submitted" ? 1000 : 0) + ((v.updatedAt || 0) % 100000);
  }
  const attKeys = Object.keys(db.attemptStatuses);
  let attSub = 0;
  for (let i = 0; i < attKeys.length; i++) {
    const v = db.attemptStatuses[attKeys[i]];
    if (v && v.submitted) attSub++;
  }
  return `${uSig}#${sSig}#${stKeys.length}:${stSum}#${attKeys.length}:${attSub}`;
}

function saveCoreCache() {
  if (cbtCoreCacheTimer) clearTimeout(cbtCoreCacheTimer);
  cbtCoreCacheTimer = setTimeout(() => {
    cbtCoreCacheTimer = null;
    try {
      localStorage.setItem("cbt_core_cache", JSON.stringify({
        users: db.users,
        subjects: db.subjects,
        setStatuses: db.setStatuses,
        attemptStatuses: db.attemptStatuses
      }));
    } catch (_) {}
  }, 1500);
}

function loadCoreCache() {
  try {
    const c = JSON.parse(localStorage.getItem("cbt_core_cache") || "null");
    if (!c || !Array.isArray(c.users) || !c.users.length) return false;
    db.users = c.users;
    db.subjects = c.subjects || [];
    db.setStatuses = c.setStatuses || {};
    db.attemptStatuses = c.attemptStatuses || {};
    return true;
  } catch (_) { return false; }
}

/* =========================================================
   BOOT, FIRST-TIME ADMIN SETUP & LOGIN
========================================================= */
async function bootApp() {
  if (!initFirebase()) return;
  const hasCache = loadCoreCache();
  if (localStorage.getItem("cbt_has_session") === "1") {
    document.getElementById("login-screen").classList.remove("active");
  }
  setLoading(true, "Connecting to Server...");

  auth.onAuthStateChanged(async (fbUser) => {
    if (isAuthBusy) return;
    try {
      if (fbUser && !currentUser) {
        if (hasCache) {
          const cachedUser = db.users.find((u) => u.id === fbUser.uid);
          if (cachedUser) {
            currentUser = cachedUser;
            await enterAppScreen(true);
            return;
          }
        }
        await loadCoreData();
        const matched = db.users.find((u) => u.id === fbUser.uid);
        if (matched) {
          currentUser = matched;
          await enterAppScreen(false);
          return;
        }
        localStorage.removeItem("cbt_has_session");
        localStorage.removeItem("cbt_core_cache");
        clearSavedRoute();
        await auth.signOut();
        return;
      }

      if (!fbUser && !currentUser) {
        localStorage.removeItem("cbt_has_session");
        clearSavedRoute();
        const [configDoc] = await Promise.all([
          fs.collection("meta").doc("config").get(),
          loadMembersOnly()
        ]);
        if (!configDoc.exists) {
          document.getElementById("login-screen").classList.add("active");
          document.getElementById("login-card").classList.add("hidden");
          document.getElementById("setup-card").classList.remove("hidden");
        } else {
          populateLoginDropdown();
          document.getElementById("login-screen").classList.add("active");
        }
      }
    } catch (err) {
      console.error(err);
      document.getElementById("login-screen").classList.add("active");
      showToast("Could not connect to Firebase. Check your config and rules.", "warn");
    } finally {
      setLoading(false);
    }
  });
}

function populateLoginDropdown() {
  const sel = document.getElementById("login-user");
  sel.innerHTML = db.users.map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join("");
  const pill = document.getElementById("login-brand-pill");
  if (pill) pill.textContent = `${db.users.length} Friends • Cloud CBT`;
}

// FIRST-TIME ADMIN SETUP SUBMIT
document.getElementById("setup-admin-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = document.getElementById("setup-name").value.trim();
  const pin = document.getElementById("setup-pin").value.trim();
  const errEl = document.getElementById("setup-error");

  if (!/^\d{4}$/.test(pin)) {
    errEl.textContent = "PIN must be an exact 4-digit number.";
    return;
  }

  setLoading(true, "Creating Admin account...");
  errEl.textContent = "";
  isAuthBusy = true;

  try {
    const email = `admin_${Date.now()}@groupcbt.app`;
    const cred = await auth.createUserWithEmailAndPassword(email, pinToPassword(pin));
    const adminUid = cred.user.uid;

    await fs.collection("meta").doc("config").set({ adminUid, createdAt: Date.now() });
    await fs.collection("members").doc(adminUid).set({
      name,
      email,
      role: "admin",
      createdAt: Date.now()
    });

    document.getElementById("setup-card").classList.add("hidden");
    document.getElementById("login-card").classList.remove("hidden");

    currentUser = { id: adminUid, name, email, role: "admin" };
    showToast("Admin account created! Add other members from Friends.", "success");
    await enterAppScreen(false);
  } catch (err) {
    console.error(err);
    errEl.textContent = err.message || "Setup failed.";
  } finally {
    isAuthBusy = false;
    setLoading(false);
  }
});

// NORMAL LOGIN SUBMIT
document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const userId = document.getElementById("login-user").value;
  const pin = document.getElementById("login-pin").value.trim();
  const errEl = document.getElementById("login-error");
  const user = db.users.find((u) => u.id === userId);

  if (!user) {
    errEl.textContent = "Please select a user.";
    return;
  }

  setLoading(true, "Verifying PIN...");
  errEl.textContent = "";
  isAuthBusy = true;

  try {
    await auth.signInWithEmailAndPassword(user.email, pinToPassword(pin));
    haptic(15);
    currentUser = user;
    document.getElementById("login-pin").value = "";
    showToast(`Welcome, ${currentUser.name.split(" ")[0]}!`, "success");
    await enterAppScreen(false);
  } catch (err) {
    haptic(35);
    errEl.textContent = "Wrong PIN! Enter the correct 4-digit PIN.";
  } finally {
    isAuthBusy = false;
    setLoading(false);
  }
});

async function enterAppScreen(fromCache = false) {
  if (!fromCache) setLoading(true, "Loading tests...");
  try {
    localStorage.setItem("cbt_has_session", "1");
    if (!fromCache) await loadCoreData();
    const pendingV2 = typeof cbtGetPersistedSessionRoute === "function" ? cbtGetPersistedSessionRoute() : null;
    const isFullScreenRestore = Boolean(
      pendingV2 &&
      (cbtIsExamRoute(pendingV2) || pendingV2.type === "tbDirect" || pendingV2.type === "uvViewer")
    );
    if (isFullScreenRestore) setExamChrome(true);

    document.getElementById("login-screen").classList.remove("active");
    document.getElementById("app-screen").classList.add("active");
    document.getElementById("user-badge").textContent =
      `${currentUser.name} • ${currentUser.role === "admin" ? "Admin" : "Student"}`;
    document.getElementById("btn-manage-users").classList.toggle("hidden", currentUser.role !== "admin");
    if (typeof cbtCloudSyncLoad === "function") {
      if (fromCache) cbtCloudSyncLoad(false).catch(() => {});
      else await cbtCloudSyncLoad(false).catch(() => {});
    }
    if (!isFullScreenRestore) setLoading(false);
    await restoreSavedRoute();
    setLoading(false);
    // Silent background RAM pre-warm from Firestore (zero localStorage bloat!)
    if (typeof loadPyqIndex === "function" && currentUser) {
      const uidSnap = currentUser.id;
      setTimeout(() => {
        if (currentUser && currentUser.id === uidSnap && !examSubjectId) {
          loadPyqIndex(false).catch(() => {});
        }
      }, 250);
    }

    if (fromCache) {
      const oldSig = getCoreSig();
      loadCoreData().then(() => {
        if (!currentUser) return;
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
          (typeof pqActiveQuiz !== "undefined" && Boolean(pqActiveQuiz)) ||
          (typeof cbtBlitzActive !== "undefined" && cbtBlitzActive) ||
          (typeof cbtUvActive !== "undefined" && cbtUvActive) ||
          (typeof cbtTbActive !== "undefined" && cbtTbActive);
        const curStackTop = typeof cbtNavStack !== "undefined" && cbtNavStack && cbtNavStack[cbtNavIdx];
        const isPersonalSub = Boolean(curStackTop && (curStackTop.type === "personalHistory" || curStackTop.type === "personalReview")) || (typeof pqReviewQuizId !== "undefined" && Boolean(pqReviewQuizId));
        if (getCoreSig() !== oldSig && !builderSubjectId && !examSubjectId && !historySubjectId && !isPersonalSub && !isRevOn && !["INPUT", "TEXTAREA", "SELECT"].includes(tag)) {
          if (activeTab === "create") renderCreateTab();
          else if (activeTab === "live") renderLiveTab();
          else if (activeTab === "history") renderHistoryTab();
          else if (activeTab === "stats" && typeof renderStatsTab === "function") renderStatsTab();
        }
      }).catch(() => {});
    }
  } catch (err) {
    console.error(err);
    showToast("Failed to load data. Please try again.", "warn");
  } finally {
    setLoading(false);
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
    const sub = db.subjects.find((s) => s.id === r.subId && s.status === "draft");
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
  else if (tab === "stats" && typeof renderStatsTab === "function") renderStatsTab();
  else renderCreateTab();
}

document.getElementById("btn-logout").addEventListener("click", async () => {
  stopAllTimers();
  activeQuestionId = null;
  setExamChrome(false);
  setLoading(true, "Logging out...");
  isAuthBusy = true;
  try {
    if (typeof cbtCloudSyncFlushNow === "function") await cbtCloudSyncFlushNow().catch(() => {});
    if (typeof cbtCloudSyncReset === "function") cbtCloudSyncReset();
    await auth.signOut();
    currentUser = null;
    clearSavedRoute();
    localStorage.removeItem("cbt_has_session");
    localStorage.removeItem("cbt_core_cache");
    db.sets = {};
    db.attempts = {};
    if (typeof resetPersonalQuizzesCache === "function") resetPersonalQuizzesCache();
    if (typeof resetPyqCache === "function") resetPyqCache();
    if (typeof cbtResetNavRoot === "function") cbtResetNavRoot({ type: "tab", tab: "create" });
    await loadMembersOnly().catch(() => {});
    populateLoginDropdown();
    document.getElementById("app-screen").classList.remove("active");
    document.getElementById("login-screen").classList.add("active");
  } finally {
    isAuthBusy = false;
    setLoading(false);
  }
});

document.querySelectorAll(".nav-item").forEach((btn) => {
  btn.addEventListener("click", () => {
    haptic(10);
    switchTab(btn.dataset.tab);
  });
});

async function switchTab(tab) {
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
  if (typeof pyqReviewId !== "undefined") pyqReviewId = null;
  if (typeof pyqCurrentSubject !== "undefined") pyqCurrentSubject = null;

  document.querySelectorAll(".nav-item").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });

  // Turant screen render karo (0ms buffer)
  updateLiveNavDot();
  window.scrollTo({ top: 0, behavior: "instant" });
  if (tab === "create") renderCreateTab();
  if (tab === "live") renderLiveTab();
  if (tab === "history") renderHistoryTab();
  if (tab === "stats" && typeof renderStatsTab === "function") renderStatsTab();

  // Realtime onSnapshot live hone par har tab switch par 4 collections dobara download mat karo!
  const isLiveSynced = typeof cbtLiveReady !== "undefined" && cbtLiveReady && typeof cbtLiveUid !== "undefined" && currentUser && cbtLiveUid === currentUser.id;
  if (isLiveSynced && Date.now() - cbtLastCoreLoadMs < 300000) {
    return;
  }
  const oldSig = getCoreSig();
  try {
    await loadCoreData();
    updateLiveNavDot();
    const tag = document.activeElement ? document.activeElement.tagName : "";
    const isRevOn =
      (typeof revQuizActive !== "undefined" && revQuizActive) ||
      (typeof pyqViewActive !== "undefined" && pyqViewActive) ||
      (typeof pqActiveQuiz !== "undefined" && Boolean(pqActiveQuiz)) ||
      (typeof cbtBlitzActive !== "undefined" && cbtBlitzActive) ||
      (typeof cbtUvActive !== "undefined" && cbtUvActive) ||
      (typeof cbtTbActive !== "undefined" && cbtTbActive);
    if (activeTab === tab && !builderSubjectId && !examSubjectId && !historySubjectId && !historyFolder && !isRevOn && getCoreSig() !== oldSig && !["INPUT", "TEXTAREA", "SELECT"].includes(tag)) {
      if (tab === "create") renderCreateTab();
      if (tab === "live") renderLiveTab();
      if (tab === "history") renderHistoryTab();
      if (tab === "stats" && typeof renderStatsTab === "function") renderStatsTab();
    }
  } catch (err) {
    console.error(err);
  }
}

/* =========================================================
   MODALS: SELF PIN CHANGE + ADMIN FRIENDS MANAGER
========================================================= */
function openModal(title, html) {
  document.getElementById("modal-title").textContent = title;
  document.getElementById("modal-body").innerHTML = html;
  document.getElementById("modal-overlay").classList.remove("hidden");
}

function closeModal() {
  document.getElementById("modal-overlay").classList.add("hidden");
}

document.getElementById("modal-close").addEventListener("click", closeModal);

document.getElementById("btn-change-pin").addEventListener("click", () => {
  openModal(
    "Change 4-Digit Secret PIN",
    `<p class="muted" style="margin-bottom:12px;">Enter your current PIN and new 4-digit PIN.</p>
     <div class="form-group">
       <label>Current PIN</label>
       <input type="password" id="old-pin-in" maxlength="4" inputmode="numeric" placeholder="••••" />
     </div>
     <div class="form-group">
       <label>New 4-Digit PIN</label>
       <input type="password" id="new-pin-in" maxlength="4" inputmode="numeric" placeholder="••••" />
     </div>
     <button class="btn btn-primary btn-full" onclick="updateMyPin()">Update PIN</button>`
  );
});

async function updateMyPin() {
  const oldPin = document.getElementById("old-pin-in").value.trim();
  const newPin = document.getElementById("new-pin-in").value.trim();
  if (!/^\d{4}$/.test(oldPin) || !/^\d{4}$/.test(newPin)) {
    showToast("Both PINs must be 4-digit numbers.", "warn");
    return;
  }

  setLoading(true, "Updating PIN...");
  try {
    const user = auth.currentUser;
    const cred = firebase.auth.EmailAuthProvider.credential(user.email, pinToPassword(oldPin));
    await user.reauthenticateWithCredential(cred);
    await user.updatePassword(pinToPassword(newPin));
    closeModal();
    showToast("Your secret PIN has been updated!", "success");
  } catch (err) {
    showToast("Current PIN is incorrect!", "warn");
  } finally {
    setLoading(false);
  }
}

document.getElementById("btn-manage-users").addEventListener("click", openFriendsModal);

function openFriendsModal() {
  const rows = db.users
    .map(
      (u, idx) => `
      <div class="friend-edit-row" style="grid-template-columns: 1fr auto;">
        <input type="text" id="uname_${idx}" value="${esc(u.name)}" placeholder="Name" />
        ${
          u.role === "admin"
            ? `<span class="badge badge-locked" style="text-align:center;">Admin</span>`
            : `<button type="button" class="btn btn-sm btn-danger-outline" onclick="removeFriend('${u.id}')">Remove</button>`
        }
      </div>`
    )
    .join("");

  openModal(
    `Friends Setup (${db.users.length} Members)`,
    `<p class="muted" style="margin-bottom:10px;">Add new members or update names. Every member can change their own PIN from the <b>PIN</b> button in the top bar.</p>
     ${rows}
     <button class="btn btn-primary btn-full" style="margin-top:6px;" onclick="saveFriendNames()">Save Names</button>

     <div class="add-friend-box">
       <div style="font-size:13.5px;font-weight:800;margin-bottom:8px;">+ Add New Member</div>
       <div class="grid-2" style="margin-bottom:8px;">
         <input type="text" id="new-friend-name" placeholder="Member name" />
         <input type="text" id="new-friend-pin" maxlength="4" inputmode="numeric" placeholder="4-digit PIN" value="1234" />
       </div>
       <button type="button" class="btn btn-success btn-sm btn-full" onclick="addNewFriend()">+ Add to Group</button>
     </div>`
  );
}

async function saveFriendNames() {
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
    currentUser = getUser(currentUser.id);
    document.getElementById("user-badge").textContent = `${currentUser.name} • Admin`;
    closeModal();
    showToast("Names updated!", "success");
    switchTab(activeTab);
  } catch (err) {
    showToast("Failed to save.", "warn");
  } finally {
    setLoading(false);
  }
}

async function addNewFriend() {
  const name = document.getElementById("new-friend-name").value.trim();
  const pin = document.getElementById("new-friend-pin").value.trim();
  if (!name) { showToast("Enter the new member's name.", "warn"); return; }
  if (!/^\d{4}$/.test(pin)) { showToast("PIN must be an exact 4-digit number.", "warn"); return; }

  setLoading(true, "Creating friend account...");
  try {
    const secAuth = getSecondaryAuth();
    const email = `member_${Date.now()}_${Math.random().toString(36).slice(2, 5)}@groupcbt.app`;
    const cred = await secAuth.createUserWithEmailAndPassword(email, pinToPassword(pin));
    const newUid = cred.user.uid;
    await secAuth.signOut();

    await fs.collection("members").doc(newUid).set({
      name,
      email,
      role: "student",
      createdAt: Date.now()
    });

    await loadCoreData();
    haptic(15);
    showToast(`${name} added! (PIN: ${pin})`, "success");
    openFriendsModal();
    if (activeTab === "create") renderCreateTab();
  } catch (err) {
    console.error(err);
    showToast("Could not add member.", "warn");
  } finally {
    setLoading(false);
  }
}

async function removeFriend(userId) {
  const target = getUser(userId);
  if (!confirm(`Remove "${target.name}" from the group? Their access will be revoked immediately.`)) return;

  setLoading(true, "Removing member...");
  try {
    await fs.collection("members").doc(userId).delete();
    await loadCoreData();
    showToast(`${target.name} removed from group`);
    openFriendsModal();
    if (activeTab === "create") renderCreateTab();
  } catch (err) {
    showToast("Failed to remove member.", "warn");
  } finally {
    setLoading(false);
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

function renderCreateTab() {
  cbtSetNavActiveTab("create");
  const view = document.getElementById("main-view");
  const isAdmin = currentUser.role === "admin";
  updateLiveNavDot();

  const draftSubjects = db.subjects.filter((s) => s.status === "draft");
  const liveCount = db.subjects.filter((s) => s.status === "live").length;


  const liveNotice = liveCount > 0
    ? `<div class="live-notice-bar anim-in" onclick="switchTab('live')">
         <span>⚡ ${liveCount} ${liveCount === 1 ? "Test is" : "Tests are"} Live right now</span>
         <span>Open Live &rarr;</span>
       </div>`
    : "";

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
                <option value="0.25">1/4 (-0.25)</option>
                <option value="0.33">1/3 (-0.33)</option>
                <option value="0.5">1/2 (-0.50)</option>
                <option value="1">Full (-1.00)</option>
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

  const listHtml = draftSubjects.length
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
                   <button class="btn btn-sm btn-primary" onclick="openBuilder('${sub.id}')">
                     ${isOwnerReady ? "View Questions" : "Add Questions / AI"} (${ownerSt.count}/${sub.targetQ})
                   </button>
                   <button class="btn btn-sm btn-success" onclick="changeSubjectStatus('${sub.id}', 'live')">Publish Live</button>
                   <button class="btn btn-sm btn-danger-outline" onclick="deleteSubject('${sub.id}')">Delete</button>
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
            ? `<button class="btn btn-sm btn-success" onclick="changeSubjectStatus('${sub.id}', 'live')">Publish Live</button>
               <button class="btn btn-sm btn-danger-outline" onclick="deleteSubject('${sub.id}')">Delete</button>`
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
                <button class="btn btn-sm btn-primary" onclick="openBuilder('${sub.id}')">
                  ${mySt.status === "submitted" ? "View My Set" : "Build My Set"} (${mySt.count}/${sub.targetQ})
                </button>
                ${adminControls}
              </div>
            </div>`;
        })
        .join("")
    : `<div class="card muted anim-in">No draft tests right now. Find active exams in <b>Live Test</b> and completed tests in <b>All Test</b>.</div>`;

  const personalCard = typeof renderPersonalLauncherCardHtml === "function" ? renderPersonalLauncherCardHtml() : "";
  const pyqAdminCard = isAdmin && typeof renderPyqAdminLauncherHtml === "function" ? renderPyqAdminLauncherHtml() : "";
  view.innerHTML = liveNotice + adminForm + pyqAdminCard + personalCard + `<div class="section-title">Draft Tests (Question Entry)</div>` + listHtml;

  const form = document.getElementById("create-subject-form");
  if (form) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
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
  if (!sub) return;
  if (newStatus === "live") {
    const readyUsers = db.users.filter((u) => {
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
    await fs.collection("subjects").doc(subId).update({ status: newStatus });
    sub.status = newStatus;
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
    showToast("Failed to update status.", "warn");
  } finally {
    setLoading(false);
  }
}

async function deleteSubject(subId) {
  if (!confirm("Permanently delete this test and all its questions?")) return;

  setLoading(true, "Deleting test...");
  try {
    const batch = fs.batch();
    db.users.forEach((u) => {
      const k = `${subId}_${u.id}`;
      batch.delete(fs.collection("setStatus").doc(k));
      batch.delete(fs.collection("sets").doc(k));
      batch.delete(fs.collection("attemptStatus").doc(k));
      batch.delete(fs.collection("attempts").doc(k));
    });
    batch.delete(fs.collection("subjects").doc(subId));
    await batch.commit();

    db.subjects = db.subjects.filter((s) => s.id !== subId);
    db.users.forEach((u) => {
      const k = `${subId}_${u.id}`;
      delete db.setStatuses[k];
      delete db.sets[k];
      delete db.attemptStatuses[k];
      delete db.attempts[k];
    });
    saveCoreCache();
    showToast("Test deleted");
    switchTab(activeTab);
  } catch (err) {
    console.error(err);
    showToast("Delete failed.", "warn");
  } finally {
    setLoading(false);
  }
}

/* =========================================================
   PRIVATE QUESTION BUILDER (AUTO-GROW + BULK PASTE + AI)
========================================================= */
async function openBuilder(subId) {
  const sub = db.subjects.find((s) => s.id === subId);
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
    saveRoute({ view: "builder", tab: "create", subId });
    renderBuilderView();
  } catch (err) {
    showToast("Could not load draft.", "warn");
  } finally {
    setLoading(false);
  }
}

function renderBuilderView() {
  const sub = db.subjects.find((s) => s.id === builderSubjectId);
  if (!sub || sub.status !== "draft") return switchTab("create");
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
              <strong style="white-space:pre-wrap;word-break:break-word;">Q${i + 1}. ${esc(q.text)}</strong>
              ${
                !isLocked
                  ? `<div style="display:flex;gap:6px;flex-shrink:0;">
                       <button class="btn btn-sm btn-outline" onclick="editDraftQ('${q.id}')">Edit</button>
                       <button class="btn btn-sm btn-danger-outline" onclick="deleteDraftQ('${q.id}')">Del</button>
                     </div>`
                  : ""
              }
            </div>
            <div class="meta-row" style="margin:0;">
              <span><b>A:</b> ${esc(q.options.A)}</span>
              <span><b>B:</b> ${esc(q.options.B)}</span>
              <span><b>C:</b> ${esc(q.options.C)}</span>
              <span><b>D:</b> ${esc(q.options.D)}</span>
            </div>
            <div style="margin-top:6px;font-size:12px;color:var(--success);font-weight:800;display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
              <span>Right Answer: Option ${q.correct}</span>
              ${q.topic ? `<span class="badge badge-completed">${esc(q.topic)}</span>` : ""}
            </div>
            ${q.explanation ? `<div class="muted" style="font-size:12px;margin-top:5px;"><b>💡 Trick:</b> ${esc(q.explanation)}</div>` : ""}
          </div>`
        )
        .join("")
    : `<div class="card muted">No questions added yet. Add your first question above, use <b>📸 Photo → AI</b>, or import multiple via Bulk Paste.</div>`;

  const aiPhotoBtnHtml = !isLocked && typeof openAiPhotoQuizModal === "function"
    ? `<button type="button" class="btn btn-sm btn-ai-magic" onclick="openAiPhotoQuizModal()">📸 Photo → AI</button>`
    : "";
  const bulkBtnHtml = !isLocked && typeof openBulkParserModal === "function"
    ? `<div style="display:flex;gap:6px;flex-wrap:wrap;">${aiPhotoBtnHtml}<button type="button" class="btn btn-sm btn-purple" onclick="openBulkParserModal()">📋 Bulk Paste</button></div>`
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
                <textarea id="q-text" placeholder="Type or paste your objective question here..." required>${editQ ? esc(editQ.text) : ""}</textarea>
              </div>
              <div class="grid-2">
                <div class="form-group"><label>Option A</label><textarea id="opt-A" class="opt-box" rows="1" required>${editQ ? esc(editQ.options.A) : ""}</textarea></div>
                <div class="form-group"><label>Option B</label><textarea id="opt-B" class="opt-box" rows="1" required>${editQ ? esc(editQ.options.B) : ""}</textarea></div>
                <div class="form-group"><label>Option C</label><textarea id="opt-C" class="opt-box" rows="1" required>${editQ ? esc(editQ.options.C) : ""}</textarea></div>
                <div class="form-group"><label>Option D</label><textarea id="opt-D" class="opt-box" rows="1" required>${editQ ? esc(editQ.options.D) : ""}</textarea></div>
              </div>
              <div class="grid-2">
                <div class="form-group">
                  <label>Correct Answer</label>
                  <select id="q-correct" required>
                    ${["A", "B", "C", "D"].map((k) => `<option value="${k}" ${editQ && editQ.correct === k ? "selected" : ""}>Option ${k}</option>`).join("")}
                  </select>
                </div>
                <div class="form-group">
                  <label>Topic Tag (Optional)</label>
                  <input type="text" id="q-topic" placeholder="e.g., Polity / Maths" value="${editQ && editQ.topic ? esc(editQ.topic) : (single ? esc(sub.category) : "")}" />
                </div>
              </div>
              <div class="form-group">
                <label>Exam Notes / Short Trick (Optional — Shown in Solutions)</label>
                <textarea id="q-exp" class="opt-box" rows="1" placeholder="Short memory trick or explanation...">${editQ && editQ.explanation ? esc(editQ.explanation) : ""}</textarea>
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

  ["q-text", "opt-A", "opt-B", "opt-C", "opt-D", "q-exp"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    const grow = () => {
      el.style.height = "auto";
      el.style.height = el.scrollHeight + "px";
    };
    grow();
    el.addEventListener("input", grow);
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

      const isEdit = Boolean(editingQuestionId);
      if (isEdit) {
        const idx = mySet.questions.findIndex((q) => q.id === editingQuestionId);
        if (idx !== -1) mySet.questions[idx] = qData;
        editingQuestionId = null;
      } else {
        mySet.questions.push(qData);
      }

      setLoading(true, "Saving...");
      try {
        await saveMySetToCloud(sub.id);
        haptic(12);
        showToast(isEdit ? "Question updated!" : `Question #${mySet.questions.length} saved!`, "success");
        renderBuilderView();
      } catch (err) {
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
  mySet.questions = mySet.questions.filter((q) => q.id !== qId);
  setLoading(true, "Deleting...");
  try {
    await saveMySetToCloud(builderSubjectId);
    showToast("Question deleted");
    renderBuilderView();
  } catch (err) {
    showToast("Delete failed.", "warn");
  } finally {
    setLoading(false);
  }
}

async function toggleMySetReady(makeReady) {
  const sub = db.subjects.find((s) => s.id === builderSubjectId);
  const mySet = getSet(builderSubjectId, currentUser.id);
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
          actionHtml = `<button class="btn btn-primary btn-full" onclick="jumpToMyResult('${sub.id}')">View Result & Ranking</button>`;
        } else if (isAdminHostOnly) {
          actionHtml = `<div class="muted" style="font-size:12.5px;">Admin Host Mode ON — Students are taking this test (${submittedCount}/${totalExpectedTakers} submitted). Tap <b>Complete Test</b> below once everyone finishes.</div>`;
        } else if (timeLocked) {
          const left = Math.ceil((sub.startTimeMs - (typeof cbtNowMs === "function" ? cbtNowMs() : Date.now())) / 1000);
          actionHtml = `<button class="btn btn-outline btn-full" disabled>Server Locked • Starts in <span data-unlock="${sub.id}">${formatClock(left)}</span></button>`;
        } else if (totalQs === 0) {
          actionHtml = `<span class="muted">No ready question sets available yet.</span>`;
        } else {
          actionHtml = `<button class="btn btn-success btn-lg btn-full" onclick="startOrResumeExam('${sub.id}')">Enter Exam &rarr;</button>`;
        }

        const adminControls = isAdmin
          ? `<div class="btn-row" style="margin-top:12px;padding-top:12px;border-top:1px dashed var(--border);">
               <button class="btn btn-sm btn-outline" onclick="changeSubjectStatus('${sub.id}', 'completed')"><b>Complete Test</b></button>
               <button class="btn btn-sm btn-warn" onclick="changeSubjectStatus('${sub.id}', 'draft')">Back to Draft</button>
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
async function startOrResumeExam(subId, restoreAuthorId = null, restoreQIndex = 0) {
  const sub = db.subjects.find((s) => s.id === subId);
  if (!sub || isSubjectTimeLocked(sub)) {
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
    } else {
      // P0-1 Fix: Silently verify ONLY submittedAt from cloud without overwriting active RAM db.attempts[key] or detaching timer closure!
      const uidSnap = currentUser.id;
      fs.collection("attempts").doc(key).get()
        .then((doc) => {
          if (!currentUser || currentUser.id !== uidSnap || examSubjectId !== subId) return;
          if (doc.exists) {
            const remoteData = doc.data();
            if (remoteData && remoteData.submittedAt) {
              db.attempts[key] = remoteData;
              stopAllTimers();
              jumpToMyResult(subId);
            }
          }
        })
        .catch(() => {});
    }

    const sets = getEligibleSetsForUser(subId, currentUser.id);
    if (!sets.length) {
      showToast("No ready question sets found.", "warn");
      setLoading(false);
      return;
    }

    if (db.attempts[key] && db.attempts[key].submittedAt) {
      setLoading(false);
      return jumpToMyResult(subId);
    }

    if (typeof cbtSyncServerTimeOffset === "function") {
      if (db.attempts[key]) {
        cbtSyncServerTimeOffset(false).then(() => {
          if (typeof cbtEnforceActiveExamTimeoutsNow === "function") cbtEnforceActiveExamTimeoutsNow();
        }).catch(() => {});
      } else {
        await cbtSyncServerTimeOffset(false);
      }
    }

    if (!db.attempts[key]) {
      const nowMs = typeof cbtNowMs === "function" ? cbtNowMs() : Date.now();
      db.attempts[key] = {
        subjectId: subId,
        userId: currentUser.id,
        startedAt: nowMs,
        submittedAt: null,
        answers: {},
        visited: {},
        marked: {},
        qTimes: {},
        updatedAt: nowMs,
        result: null
      };
      await fs.collection("attempts").doc(key).set(db.attempts[key]);
    }
    if (!db.attempts[key].qTimes) db.attempts[key].qTimes = {};

    if (typeof cbtSaveActiveExamPack === "function") {
      const setsByKey = {};
      sets.forEach(({ user, set }) => { setsByKey[`${subId}_${user.id}`] = set; });
      cbtSaveActiveExamPack("live", subId, { setsByKey, attempt: db.attempts[key] });
    }

    if (typeof cbtAnchorExamClock === "function") {
      cbtAnchorExamClock(`live_${subId}`, db.attempts[key]);
    }

    // 0-Second Lock: Agar time pehle hi khatam ho chuka hai to screen khole bina seedha auto-submit karo!
    if (getRemainingSeconds(sub, db.attempts[key]) <= 0) {
      setLoading(false);
      await finalizeSubjectExam(subId, true);
      return;
    }

    haptic(15);
    examSubjectId = subId;
    examAuthorIndices = {};
    const matchedSet = restoreAuthorId ? sets.find((x) => x.user.id === restoreAuthorId) : null;
    examAuthorId = matchedSet ? matchedSet.user.id : sets[0].user.id;
    const maxIdx = (matchedSet || sets[0]).set.questions.length - 1;
    examQIndex = Math.max(0, Math.min(Number(restoreQIndex) || 0, maxIdx));
    examAuthorIndices[examAuthorId] = examQIndex;
    examScreenMode = "runner";
    filteredMode = null;

    setExamChrome(true);
    renderExamScreen();
    startExamTimerLoop(sub);
  } catch (err) {
    console.error(err);
    showToast("Server time lock is active or network error occurred.", "warn");
  } finally {
    setLoading(false);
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
      el.textContent = formatClock(left);
      el.classList.toggle("low", left <= 60);
    }
    if (activeQuestionId && (examScreenMode === "runner" || examScreenMode === "filtered")) {
      if (!attempt.qTimes) attempt.qTimes = {};
      attempt.qTimes[activeQuestionId] = (attempt.qTimes[activeQuestionId] || 0) + 1;
      const qEl = document.getElementById("live-q-timer");
      if (qEl) qEl.textContent = `⏱ ${formatClock(attempt.qTimes[activeQuestionId])}`;
      if (attempt.qTimes[activeQuestionId] % 5 === 0) {
        scheduleAttemptCloudSave(sub.id);
      }
    }
  }, 1000);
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

function renderExamHeader(sub, attempt) {
  const left = getRemainingSeconds(sub, attempt);
  const c = getExamCounts(sub.id, currentUser.id);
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

function renderQuickBar(sub) {
  const c = getExamCounts(sub.id, currentUser.id);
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
    if (activeQuestionId) scheduleAttemptCloudSave(examSubjectId);
    activeQuestionId = null;
    renderExamSummaryView(sub, attempt);
    return;
  }
  if (examScreenMode === "list") {
    if (activeQuestionId) scheduleAttemptCloudSave(examSubjectId);
    activeQuestionId = null;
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

  if (activeQuestionId && activeQuestionId !== activeQ.id) {
    scheduleAttemptCloudSave(examSubjectId);
  }
  activeQuestionId = activeQ.id;

  if (!attempt.qTimes) attempt.qTimes = {};
  const qSpentSec = attempt.qTimes[activeQ.id] || 0;

  if (!attempt.visited[activeQ.id]) {
    attempt.visited[activeQ.id] = true;
    scheduleAttemptCloudSave(examSubjectId);
  }

  const selected = attempt.answers[activeQ.id] || null;
  const isMarked = Boolean(attempt.marked[activeQ.id]);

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
                     return `<button class="friend-pill ${isAct ? "active" : ""}" onclick="switchExamFriend('${user.id}')" title="${isAct ? "Tap to open question map" : "Switch set"}">
                       <span>${esc(user.name.split(" ")[0])}</span>
                       <span class="cnt">${done}/${set.questions.length}</span>
                       ${isAct ? `<span class="grid-hint">⊞</span>` : ""}
                     </button>`;
                   })
                   .join("")}
               </div>`
            : ""
        }
         ${renderQuickBar(sub)}`;

  const optsHtml = ["A", "B", "C", "D"]
    .map(
      (k) => `
      <button class="option-btn ${selected === k ? "selected" : ""}" onclick="selectAnswer('${activeQ.id}', '${k}')">
        <span class="opt-key">${k}</span>
        <span class="opt-text">${esc(activeQ.options[k])}</span>
      </button>`
    )
    .join("");

  const prevFn = examScreenMode === "filtered" ? "prevReviewQ()" : "prevExamQ()";
  const nextFn = examScreenMode === "filtered" ? "nextReviewQ()" : "nextExamQ()";
  const nextLabel = isLast ? "Review Summary" : "Save & Next";

  document.getElementById("main-view").innerHTML = `
    <div class="exam-protected">
      ${renderExamHeader(sub, attempt)}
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
            <button class="mark-toggle ${isMarked ? "active" : ""}" onclick="toggleMarkReview('${activeQ.id}')">
              ${isMarked ? "★ Starred" : "☆ Star"}
            </button>
          </div>

          <div class="q-text">${esc(activeQ.text)}</div>
          ${optsHtml}
          <div class="tap-hint">${single ? "Tip: Tap All Qs above to jump directly to any question number." : "Tip: Tap the active member pill again to open the full question map."}</div>
        </div>
      </div>

      <div class="exam-footer">
        <button class="btn btn-sm btn-outline" onclick="clearAnswer('${activeQ.id}')">Clear</button>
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
              <div class="q-list-preview">${esc(item.q.text)}</div>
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
          return `<button class="filter-pill ${isSel ? "active" : ""}" onclick="openPaletteDrawer('${user.id}')">${esc(user.name.split(" ")[0])} (${done}/${set.questions.length})</button>`;
        })
        .join("")}</div>`
    : "";

  const dots = curObj.set.questions
    .map((q, idx) => {
      const st = getQStatusClass(attempt, q.id);
      const isCur = examScreenMode === "runner" && curObj.user.id === examAuthorId && idx === examQIndex ? "current" : "";
      return `<button class="q-dot ${st} ${isCur}" onclick="jumpExamQ(${idx}, '${curObj.user.id}')">${idx + 1}</button>`;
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
      <button class="btn btn-outline btn-full" onclick="closePaletteDrawer(); switchTab('live');">Exit Screen (Timer Keeps Running)</button>
    </div>
  `;

  document.getElementById("palette-overlay").classList.remove("hidden");
}

function closePaletteDrawer() { document.getElementById("palette-overlay").classList.add("hidden"); }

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
                   <tr style="cursor:pointer;" onclick="openPaletteDrawer('${user.id}')">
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
            <button class="btn btn-success" style="flex:1;" onclick="confirmFinalSubmit('${sub.id}')">Final Submit Test</button>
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
       <button class="btn btn-success" style="flex:1;" onclick="closeModal(); finalizeSubjectExam('${subId}', false)">Submit Now</button>
     </div>`
  );
}

async function finalizeSubjectExam(subId, isAuto) {
  stopAllTimers();
  activeQuestionId = null;
  if (attemptSaveTimer) clearTimeout(attemptSaveTimer);

  const sub = db.subjects.find((s) => s.id === subId);
  const attempt = getAttempt(subId, currentUser.id);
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
    const aMarks = round2(aCor * sub.marksPerQ - aWrg * sub.negMark);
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
  const marks = round2(correct * sub.marksPerQ - wrong * sub.negMark);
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
    if (typeof recordDailyPracticeProgress === "function") recordDailyPracticeProgress(attempted);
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
  const nonDraftSubs = db.subjects.filter((s) => s.status !== "draft");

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

  const filteredSubs = allSubs.filter((s) => {
    if (historyGroupTypeFilter === "group") return !isSingleTest(s);
    if (historyGroupTypeFilter === "admin") return isSingleTest(s);
    return true;
  });

  const listHtml = filteredSubs.length
    ? filteredSubs
        .slice()
        .reverse()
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
            <div class="card card-interactive anim-in" onclick="openHistorySubject('${sub.id}')">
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
      <button class="filter-pill ${historyGroupTypeFilter === "all" ? "active" : ""}" onclick="historyGroupTypeFilter='all'; renderHistoryTab();">All (${allSubs.length})</button>
      <button class="filter-pill ${historyGroupTypeFilter === "group" ? "active" : ""}" onclick="historyGroupTypeFilter='group'; renderHistoryTab();">👥 Group (${groupCnt})</button>
      <button class="filter-pill ${historyGroupTypeFilter === "admin" ? "active" : ""}" onclick="historyGroupTypeFilter='admin'; renderHistoryTab();">👑 Admin Direct (${adminCnt})</button>
    </div>

    ${listHtml}
  `;
}

async function openHistorySubject(subId) {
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
  const allAttsWarm = sub && sub.status === "completed" && subUsers.length > 0 && subUsers.every((u) => Boolean(db.attempts[`${subId}_${u}`]));

  if (allAttsWarm && isLiveSynced) {
    renderHistoryLeaderboard(true);
    fetchHistorySubjectData(subId).catch(() => {});
    return;
  }

  setLoading(true, "Loading ranking...");
  try {
    if (!isLiveSynced) await loadCoreData();
    const unlocked = await fetchHistorySubjectData(subId);
    renderHistoryLeaderboard(unlocked);
  } catch (err) {
    console.error(err);
    showToast("Failed to load test history.", "warn");
  } finally {
    setLoading(false);
  }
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

  const backBtnHtml = `<button class="btn btn-sm btn-outline" onclick="openHistoryFolder('${esc(folderKey)}')">&larr; Back </button>`;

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
            ? `<div class="btn-row"><button class="btn btn-success btn-full" onclick="changeSubjectStatus('${sub.id}', 'completed')">Complete Test & Unlock Ranking</button></div>`
            : ""
        }
      </div>`;
    return;
  }

  const submittedList = db.users
    .map((u) => ({ user: u, attempt: getAttempt(sub.id, u.id) }))
    .filter((x) => x.attempt && x.attempt.submittedAt)
    .sort((a, b) => b.attempt.result.marks - a.attempt.result.marks);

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
            <div class="rank-row anim-in" onclick="openFriendReview('${user.id}')">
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
    ? `<button class="btn btn-sm btn-purple" onclick="startTestReattemptPractice('${sub.id}')">🔄 Re-Attempt</button>`
    : "";

  document.getElementById("main-view").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;">
      ${backBtnHtml}
      ${practiceBtnHtml}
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
            <button type="button" class="q-meta-pill pill-solved-btn" onclick="openQuestionSolversModal('${sub.id}', '${author.id}', '${q.id}')">
              ✓ <b>${rightSolversCount}/${eligibleSolvers.length}</b> Right <span class="pill-arrow">↗</span>
            </button>
            ${speedTagHtml}
            ${currentUser && currentUser.role === "admin" && typeof openFixAnswerKeyModal === "function" ? `<button type="button" class="q-meta-pill" style="background:#fffbeb;color:#b45309;border-color:#fcd34d;cursor:pointer;font-weight:800;" onclick="openFixAnswerKeyModal('${sub.id}', '${author.id}', '${q.id}')">🔧 Fix Ans</button>` : ""}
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
               `<button class="filter-pill ${historyAuthorFilter === b.authorId ? "active" : ""}" onclick="selectHistoryAuthor('${b.authorId}')">${esc(b.authorName.split(" ")[0])} (${b.correct}/${b.total})</button>`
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
           <div class="breakdown-card ${isSelected ? "active-author" : ""}" onclick="selectHistoryAuthor('${b.authorId}', true)">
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
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <button type="button" class="btn btn-sm btn-outline" onclick="openHistorySubject('${sub.id}')">&larr; Ranking</button>
      ${!single && historyAuthorFilter !== "all" ? `<button type="button" class="btn btn-sm btn-primary" onclick="selectHistoryAuthor('all')">Overall Data</button>` : ""}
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

// Start App
bootApp();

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
    case "tbDirect": return `tbDirect:${r.pyqId}`;
    case "uvViewer": return `uvViewer:${r.source}:${r.pyqId || r.quizId || r.subId || "vault"}:${r.mode}`;
    case "overlay": return `overlay:${r.name}`;
    default: return JSON.stringify(r);
  }
}

function cbtSaveRevQuizReloadSnap() {
  if (!currentUser || typeof revQuizActive === "undefined" || !revQuizActive || (typeof revQuizFinished !== "undefined" && revQuizFinished)) {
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
        meta: typeof revQuizMeta !== "undefined" ? revQuizMeta : { title: "Revision Practice", backToSubId: null },
        flashMode: typeof revFlashMode !== "undefined" ? Boolean(revFlashMode) : false,
        flashFlipped: typeof revFlashFlipped !== "undefined" ? Boolean(revFlashFlipped) : false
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
    revQuizFinished = false;
    revQuizStreakCredited = false;
    revQuizActive = true;
    revQuizMeta = snap.meta || { title: "Revision Practice", backToSubId: null };
    revFlashMode = Boolean(snap.flashMode);
    revFlashFlipped = Boolean(snap.flashFlipped);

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
let cbtDirectOverlayNeedsRearm = null; // null | { kind: 'tb', pyqId } | { kind: 'uv', src }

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
    case "blitz": return { type: "tab", tab: "stats" };
    case "revQuiz": return { type: "tab", tab: "stats" };
    case "tbDirect":
      return route.backType === "full"
        ? { type: "pyqFull", examFilter: route.backKey || "all" }
        : { type: "pyqSubject", subject: route.backKey || "Polity" };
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
  if (window.history.state && (window.history.state.cbtUvDirect || window.history.state.cbtTbDirect)) return;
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
  return Boolean(r && ["exam", "pqExam", "pyqExam", "blitz", "revQuiz"].includes(r.type));
}

function cbtGetActiveExamRoute() {
  if (typeof cbtBlitzActive !== "undefined" && cbtBlitzActive && typeof cbtBlitzRun !== "undefined" && cbtBlitzRun && !cbtBlitzRun.finished) {
    return { type: "blitz" };
  }
  if (examSubjectId) return { type: "exam", subId: examSubjectId, authorId: examAuthorId || null, qIndex: examQIndex || 0 };
  if (typeof pqActiveQuiz !== "undefined" && pqActiveQuiz && typeof pqRun !== "undefined" && pqRun) {
    return { type: "pqExam", quizId: pqActiveQuiz.id, isReattempt: Boolean(pqRun.isReattempt) };
  }
  if (typeof pyqActiveMeta !== "undefined" && pyqActiveMeta && typeof pyqRun !== "undefined" && pyqRun) {
    return { type: "pyqExam", pyqId: pyqActiveMeta.id };
  }
  if (typeof revQuizActive !== "undefined" && revQuizActive && (typeof revQuizFinished === "undefined" || !revQuizFinished)) {
    return { type: "revQuiz" };
  }
  return null;
}

function cbtGetCurrentRenderedRoute() {
  const activeExam = cbtGetActiveExamRoute();
  if (activeExam) return activeExam;

  if (typeof cbtTbActive !== "undefined" && cbtTbActive && typeof cbtTbState !== "undefined" && cbtTbState && cbtTbState.pyqId) {
    return {
      type: "tbDirect",
      pyqId: cbtTbState.pyqId,
      backType: cbtTbState.backType || "chapter",
      backKey: cbtTbState.backKey || "",
      idx: cbtTbState.idx || 0,
      localPicks: { ...(cbtTbState.localPicks || {}) }
    };
  }

  if (typeof cbtUvActive !== "undefined" && cbtUvActive && typeof cbtUvState !== "undefined" && cbtUvState && !cbtUvState.finished) {
    const u = cbtUvState;
    const baseUv = {
      type: "uvViewer",
      source: u.source,
      mode: u.mode || "solution",
      statusFilter: u.initialFilter || "all",
      idx: u.idx || 0,
      localPicks: u.mode === "practice" ? { ...(u.localPicks || {}) } : {}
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
    return { type: "pyqStudio", studioType: pyqStudio.type, editId: pyqStudio.isEdit ? pyqStudio.id : null, presetSubject: pyqStudio.subject || null };
  }
  if (typeof pyqReadState !== "undefined" && pyqReadState && pyqReadState.meta) {
    return {
      type: "pyqRead",
      pyqId: pyqReadState.meta.id,
      showAnswers: pyqReadState.showAnswers !== false,
      secFilter: pyqReadState.secFilter || "all"
    };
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
  if (topNav && topNav.type === "personalHistory" && activeTab === "history" && !historyFolder && !historySubjectId) {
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

  // Restore in-memory parent nav stack WITHOUT touching window.history (keeps existing cbtTbDirect / cbtUvDirect intact!)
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
  if (typeof pyqReviewId !== "undefined") pyqReviewId = null;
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

  const isFullScreenTarget = Boolean(
    cbtIsExamRoute(route) || route.type === "tbDirect" || route.type === "uvViewer"
  );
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
              if (activeTab === "history" && !historyFolder && !historySubjectId && !(typeof pyqViewActive !== "undefined" && pyqViewActive) && !(typeof pqReviewQuizId !== "undefined" && pqReviewQuizId) && !(typeof cbtUvActive !== "undefined" && cbtUvActive) && !(typeof cbtTbActive !== "undefined" && cbtTbActive)) {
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
          // On page reload statsLoadedForUid is null, so renderStatsTab(false) fetches fresh in parallel with 0 blocking spinner!
          asyncPromise = renderStatsTab(false);
        } else {
          renderCreateTab();
        }
        break;
      }

      case "exam": {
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
        if (typeof cbtRestoreBlitzFromReload === "function" && cbtRestoreBlitzFromReload()) {
          cbtSetExamRefreshNavStack({ type: "tab", tab: "stats" }, { type: "blitz" });
        } else {
          setExamChrome(false);
          cbtSetNavActiveTab("stats");
          if (typeof renderStatsTab === "function") asyncPromise = renderStatsTab(false);
          cbtResetNavRoot({ type: "tab", tab: "stats" });
        }
        break;
      }

      case "revQuiz": {
        if (cbtRestoreRevQuizFromReload()) {
          cbtSetExamRefreshNavStack({ type: "tab", tab: "stats" }, { type: "revQuiz" });
        } else {
          setExamChrome(false);
          cbtSetNavActiveTab("stats");
          if (typeof renderStatsTab === "function") asyncPromise = renderStatsTab(false);
          cbtResetNavRoot({ type: "tab", tab: "stats" });
        }
        break;
      }

      case "tbDirect": {
        asyncPromise = (async () => {
          if (typeof cbtOpenPyqDirectPractice === "function" && route.pyqId) {
            const hadIdx = typeof cbtHydratePyqIndexFromSession === "function" && cbtHydratePyqIndexFromSession();
            await cbtOpenPyqDirectPractice(route.pyqId, {
              idx: route.idx || 0,
              localPicks: route.localPicks || {},
              forceFresh: !hadIdx && forceFresh,
              fromRefresh: true
            });
            if (hadIdx && forceFresh && typeof loadPyqIndex === "function") loadPyqIndex(true).catch(() => {});
          } else {
            setExamChrome(false);
            cbtSetNavActiveTab("history");
            renderHistoryTab();
          }
        })();
        break;
      }

      case "uvViewer": {
        asyncPromise = (async () => {
          const restoreIdx = Math.max(0, Number(route.idx) || 0);
          const restorePicks = route.localPicks && typeof route.localPicks === "object" ? { ...route.localPicks } : {};
          const restoreMode = route.mode === "practice" ? "practice" : "solution";
          const restoreStatus = route.statusFilter || "all";

          const applyUvStateAfterOpen = () => {
            if (typeof cbtUvActive !== "undefined" && cbtUvActive && typeof cbtUvState !== "undefined" && cbtUvState && cbtUvState.items.length) {
              cbtUvState.idx = Math.max(0, Math.min(restoreIdx, cbtUvState.items.length - 1));
              if (restoreMode === "practice") cbtUvState.localPicks = restorePicks;
              const stg = document.getElementById("cbt-uv-stage");
              if (stg) stg.dataset.shellSig = "";
              if (typeof cbtUvRenderScreen === "function") cbtUvRenderScreen();
            }
          };

          if (route.source === "pyq" && route.pyqId && typeof openPyqReviewViewer === "function") {
            const hadIdx = typeof cbtHydratePyqIndexFromSession === "function" && cbtHydratePyqIndexFromSession();
            await Promise.all([
              !hadIdx && typeof loadPyqIndex === "function" ? loadPyqIndex(forceFresh) : Promise.resolve(),
              typeof fetchPyqQuestions === "function" ? fetchPyqQuestions(route.pyqId, forceFresh) : Promise.resolve()
            ]);
            if (hadIdx && forceFresh && typeof loadPyqIndex === "function") loadPyqIndex(true).catch(() => {});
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
            if (typeof renderStatsTab === "function") await renderStatsTab(forceFresh);
            if (typeof pyqIndexCache !== "undefined" && pyqIndexCache && pyqIndexCache.attempts && typeof fetchPyqQuestions === "function") {
              const pyqIdsToLoad = Object.values(pyqIndexCache.attempts)
                .filter((a) => a && a.pyqId && a.lastAttempt && a.lastAttempt.result)
                .map((a) => a.pyqId)
                .filter((pid) => !(typeof pyqBankCache !== "undefined" && Object.prototype.hasOwnProperty.call(pyqBankCache, pid)));
              if (pyqIdsToLoad.length) {
                await Promise.all(pyqIdsToLoad.map((pid) => fetchPyqQuestions(pid, false).catch(() => [])));
              }
            }
            if (route.vaultSourceFilter) vaultSourceFilter = route.vaultSourceFilter;
            if (route.vaultCategoryFilter) vaultCategoryFilter = route.vaultCategoryFilter;
            if (route.vaultFilter) vaultFilter = route.vaultFilter;
            if (route.vaultSubjectFilter) vaultSubjectFilter = route.vaultSubjectFilter;
            window.__cbtUvFromRefresh = true;
            try { openVaultQuickViewer(restoreMode); } finally { window.__cbtUvFromRefresh = false; }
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
              if (!currentUser || currentUser.id !== uidSnap || !pyqViewActive || pyqCurrentSubject || pyqReviewId || pyqActiveMeta || (typeof cbtTbActive !== "undefined" && cbtTbActive)) return;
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
              if (!currentUser || currentUser.id !== uidSnap || !pyqViewActive || pyqCurrentSubject !== subSnap || pyqReviewId || pyqActiveMeta || (typeof cbtTbActive !== "undefined" && cbtTbActive)) return;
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
          const needIdx = !hydrated && (forceFresh || typeof pyqIndexCache === "undefined" || pyqIndexCache.uid !== currentUser.id);
          const needBank = forceFresh || typeof pyqBankCache === "undefined" || !pyqBankCache[route.pyqId];
          await Promise.all([
            needIdx && typeof loadPyqIndex === "function" ? loadPyqIndex(forceFresh) : Promise.resolve(),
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
          asyncPromise = openPyqUploadStudio(route.studioType || "chapter", route.editId || null, route.presetSubject || null);
        } else {
          cbtSetNavActiveTab("create");
          renderCreateTab();
        }
        break;
      }

      case "pyqAudit": {
        if (currentUser.role === "admin" && typeof openPyqBulkAudit === "function") {
          asyncPromise = openPyqBulkAudit(route.scopeType || "chapter", route.scopeKey || "");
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
          if (!cbtIsExamRoute(route) && route.type !== "tbDirect" && route.type !== "uvViewer") {
            cbtRestoreScroll(targetScrollY);
          }
        })
        .catch(() => {})
        .finally(() => {
          cbtIsRestoring = false;
        });
    } else {
      if (!cbtIsExamRoute(route) && route.type !== "tbDirect" && route.type !== "uvViewer") {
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
        const isDirectOverlay = v2Route.type === "tbDirect" || v2Route.type === "uvViewer";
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
        if (info.kind === "tb" && typeof cbtTbActive !== "undefined" && cbtTbActive && !(window.history.state && window.history.state.cbtTbDirect)) {
          window.history.pushState({ cbtTbDirect: true, pyqId: info.pyqId }, "", `#tb_${info.pyqId}`);
        } else if (info.kind === "uv" && typeof cbtUvActive !== "undefined" && cbtUvActive && !(window.history.state && window.history.state.cbtUvDirect)) {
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
   3. REAL-TIME AUTO-SYNC (BINA REFRESH KE LIVE DATA UPDATE)
========================================================= */
let cbtLiveUnsubs = [];
let cbtLiveUid = "";
let cbtLiveReady = false;
let cbtLiveRenderTimer = null;
let cbtLastFocusSyncMs = 0;

function stopRealtimeCoreSync() {
  cbtLiveUnsubs.forEach((fn) => {
    try { fn(); } catch (_) {}
  });
  cbtLiveUnsubs = [];
  cbtLiveUid = "";
  cbtLiveReady = false;
  if (cbtLiveRenderTimer) {
    clearTimeout(cbtLiveRenderTimer);
    cbtLiveRenderTimer = null;
  }
}

function cbtCanAutoRefreshView() {
  if (!currentUser) return false;
  if (builderSubjectId || examSubjectId || historySubjectId) return false;
  if (typeof pqActiveQuiz !== "undefined" && pqActiveQuiz) return false;
  if (typeof pqReviewQuizId !== "undefined" && pqReviewQuizId) return false;
  if (typeof pyqViewActive !== "undefined" && pyqViewActive) return false;
  if (typeof revQuizActive !== "undefined" && revQuizActive) return false;
  if (typeof cbtBlitzActive !== "undefined" && cbtBlitzActive) return false;
  if (typeof cbtUvActive !== "undefined" && cbtUvActive) return false;
  if (typeof cbtTbActive !== "undefined" && cbtTbActive) return false;

  const cur = cbtNavStack && cbtNavStack[cbtNavIdx];
  if (cur && ["personalHistory", "personalReview", "pqExam", "pyqSubject", "pyqFull", "pyqReview", "pyqRead", "pyqStudio", "pyqAudit", "pyqExam", "blitz", "revQuiz", "tbDirect", "uvViewer"].includes(cur.type)) {
    return false;
  }

  const mod = document.getElementById("modal-overlay");
  if (mod && !mod.classList.contains("hidden")) return false;
  const pal = document.getElementById("palette-overlay");
  if (pal && !pal.classList.contains("hidden")) return false;

  const tag = document.activeElement ? document.activeElement.tagName : "";
  if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return false;

  const titleEl = document.getElementById("sub-title");
  if (activeTab === "create" && titleEl && titleEl.value.trim()) return false;

  return true;
}

function scheduleRealtimeViewRefresh() {
  if (cbtLiveRenderTimer) clearTimeout(cbtLiveRenderTimer);
  cbtLiveRenderTimer = setTimeout(() => {
    cbtLiveRenderTimer = null;
    updateLiveNavDot();
    if (!cbtCanAutoRefreshView()) return;
    if (activeTab === "create") renderCreateTab();
    else if (activeTab === "live") renderLiveTab();
    else if (activeTab === "history") renderHistoryTab();
  }, 180);
}

function startRealtimeCoreSync() {
  if (!fs || !currentUser) return;
  if (cbtLiveUid === currentUser.id && cbtLiveUnsubs.length) return;
  stopRealtimeCoreSync();
  cbtLiveUid = currentUser.id;

  const unsubSub = fs.collection("subjects").orderBy("createdAt", "asc").onSnapshot(
    (snap) => {
      const prevSig = getCoreSig();
      const prevLiveIds = new Set(db.subjects.filter((s) => s.status === "live").map((s) => s.id));
      db.subjects = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

      if (cbtLiveReady) {
        const newlyLive = db.subjects.find((s) => s.status === "live" && !prevLiveIds.has(s.id));
        if (newlyLive && activeTab !== "live" && !examSubjectId) {
          haptic(18);
          showToast(`⚡ "${newlyLive.title}" is now Live!`, "success");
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

  const unsubSetSt = fs.collection("setStatus").onSnapshot(
    (snap) => {
      const prevSig = getCoreSig();
      const nextMap = {};
      snap.forEach((d) => { nextMap[d.id] = d.data(); });
      db.setStatuses = nextMap;
      if (getCoreSig() !== prevSig) {
        saveCoreCache();
        scheduleRealtimeViewRefresh();
      }
    },
    (err) => console.warn("Live setStatus sync:", err)
  );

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

  cbtLiveUnsubs = [unsubSub, unsubSetSt, unsubAttSt];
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

if (typeof auth !== "undefined" && auth && typeof auth.onAuthStateChanged === "function") {
  auth.onAuthStateChanged((fbUser) => {
    if (!fbUser) stopRealtimeCoreSync();
  });
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden || !currentUser) return;
  const now = Date.now();
  if (now - cbtLastFocusSyncMs < 300000) return;
  cbtLastFocusSyncMs = now;
  // Silent background refresh without wiping RAM cache (0 spinner flash!)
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
            if (mergedNew) {
              scheduleAttemptCloudSave(subId);
              renderExamScreen();
              showToast("⚡ Synced all answers from local backup!", "success");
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

  // Prevent accidental backdrop-click dismissal ONLY on the Unfinished Exam Resume Alert popup
  document.addEventListener("click", (ev) => {
    if (cbtShieldActiveModalSnap && ev.target && ev.target.id === "modal-overlay") {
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

  if (typeof auth !== "undefined" && auth && typeof auth.onAuthStateChanged === "function") {
    auth.onAuthStateChanged((fbUser) => {
      if (!fbUser) {
        cbtShieldPromptShown = false;
        cbtClearExamShield();
      }
    });
  }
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
  if (typeof activeTab !== "undefined" && activeTab === "stats") {
    const isRev = typeof revQuizActive !== "undefined" && revQuizActive;
    const isBlitz = typeof cbtBlitzActive !== "undefined" && cbtBlitzActive;
    const isUv = typeof cbtUvActive !== "undefined" && cbtUvActive;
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
