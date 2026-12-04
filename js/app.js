/* =========================================================
   FIREBASE INIT & CLOUD LAYER
========================================================= */
let appFirebase, auth, fs, helperApp, helperAuth;

function initFirebase() {
  if (typeof firebaseConfig === "undefined" || !firebaseConfig.apiKey || firebaseConfig.apiKey.includes("YAHAN_")) {
    showToast("Pehle firebase-config.js me apna Firebase config paste karo!", "warn");
    document.getElementById("login-error").textContent = "firebase-config.js me apna Firebase project config daalo.";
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

function haptic(ms = 12) {
  try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) {}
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
  return Date.now() < sub.startTimeMs;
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

async function loadCoreData() {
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
  saveCoreCache();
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

function scheduleAttemptCloudSave(subId) {
  if (attemptSaveTimer) clearTimeout(attemptSaveTimer);
  attemptSaveTimer = setTimeout(async () => {
    const key = `${subId}_${currentUser.id}`;
    const att = db.attempts[key];
    if (!att || att.submittedAt) return;
    try {
      await fs.collection("attempts").doc(key).set(att, { merge: true });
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
const CBT_STATE_TTL_MS = 12 * 60 * 60 * 1000;

function saveRoute(routeObj) {
  if (!currentUser) return;
  try {
    localStorage.setItem("cbt_route", JSON.stringify({ ...routeObj, uid: currentUser.id, savedAt: Date.now() }));
  } catch (_) {}
}

function getSavedRoute() {
  try {
    const obj = JSON.parse(localStorage.getItem("cbt_route") || "null");
    if (!obj) return null;
    if (obj.savedAt && Date.now() - obj.savedAt > CBT_STATE_TTL_MS) {
      localStorage.removeItem("cbt_route");
      return null;
    }
    return obj;
  } catch (_) { return null; }
}

function clearSavedRoute() {
  try {
    localStorage.removeItem("cbt_route");
    sessionStorage.removeItem("cbt_route");
  } catch (_) {}
}

/* =========================================================
   LOCAL METADATA CACHE (FAST LOAD ON SLOW NETWORK)
========================================================= */
let isAuthBusy = false;

function getCoreSig() {
  return JSON.stringify([db.users, db.subjects, db.setStatuses, db.attemptStatuses]);
}

function saveCoreCache() {
  try {
    localStorage.setItem("cbt_core_cache", JSON.stringify({
      users: db.users,
      subjects: db.subjects,
      setStatuses: db.setStatuses,
      attemptStatuses: db.attemptStatuses
    }));
  } catch (_) {}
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
      showToast("Firebase connect nahi ho paya. Config aur Rules check karo.", "warn");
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
    errEl.textContent = "PIN exact 4 digits ka number hona chahiye.";
    return;
  }

  setLoading(true, "Admin account ban raha hai...");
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
    showToast("Admin account ban gaya! Ab Friends se baaki Member ko add karo.", "success");
    await enterAppScreen(false);
  } catch (err) {
    console.error(err);
    errEl.textContent = err.message || "Setup fail ho gaya.";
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
    errEl.textContent = "User select karo.";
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
    errEl.textContent = "Galat PIN! Sahi 4-digit PIN daalo.";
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
    document.getElementById("login-screen").classList.remove("active");
    document.getElementById("app-screen").classList.add("active");
    document.getElementById("user-badge").textContent =
      `${currentUser.name} • ${currentUser.role === "admin" ? "Admin" : "Student"}`;
    document.getElementById("btn-manage-users").classList.toggle("hidden", currentUser.role !== "admin");
    setLoading(false);
    await restoreSavedRoute();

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
        const isRevOn = (typeof revQuizActive !== "undefined" && revQuizActive) || (typeof pyqViewActive !== "undefined" && pyqViewActive);
        if (getCoreSig() !== oldSig && !builderSubjectId && !examSubjectId && !historySubjectId && !historyFolder && !isRevOn && !["INPUT", "TEXTAREA", "SELECT"].includes(tag)) {
          if (activeTab === "create") renderCreateTab();
          else if (activeTab === "live") renderLiveTab();
          else if (activeTab === "history") renderHistoryTab();
          else if (activeTab === "stats" && typeof renderStatsTab === "function") renderStatsTab();
        }
      }).catch(() => {});
    }
  } catch (err) {
    console.error(err);
    showToast("Data load karne me dikkat aayi.", "warn");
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

  // Peeche silently server se fresh data sync karo
  const oldSig = getCoreSig();
  try {
    await loadCoreData();
    updateLiveNavDot();
    const tag = document.activeElement ? document.activeElement.tagName : "";
    const isRevOn = (typeof revQuizActive !== "undefined" && revQuizActive) || (typeof pyqViewActive !== "undefined" && pyqViewActive);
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
    "Apna 4-Digit Secret PIN Badlo",
    `<p class="muted" style="margin-bottom:12px;">Apna purana PIN aur naya 4-digit PIN daalo.</p>
     <div class="form-group">
       <label>Purana PIN</label>
       <input type="password" id="old-pin-in" maxlength="4" inputmode="numeric" placeholder="••••" />
     </div>
     <div class="form-group">
       <label>Naya 4-Digit PIN</label>
       <input type="password" id="new-pin-in" maxlength="4" inputmode="numeric" placeholder="••••" />
     </div>
     <button class="btn btn-primary btn-full" onclick="updateMyPin()">PIN Update Karo</button>`
  );
});

async function updateMyPin() {
  const oldPin = document.getElementById("old-pin-in").value.trim();
  const newPin = document.getElementById("new-pin-in").value.trim();
  if (!/^\d{4}$/.test(oldPin) || !/^\d{4}$/.test(newPin)) {
    showToast("Dono PIN 4-digit number hone chahiye", "warn");
    return;
  }

  setLoading(true, "Updating PIN...");
  try {
    const user = auth.currentUser;
    const cred = firebase.auth.EmailAuthProvider.credential(user.email, pinToPassword(oldPin));
    await user.reauthenticateWithCredential(cred);
    await user.updatePassword(pinToPassword(newPin));
    closeModal();
    showToast("Tumhara secret PIN update ho gaya!", "success");
  } catch (err) {
    showToast("Purana PIN galat hai!", "warn");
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
        <input type="text" id="uname_${idx}" value="${esc(u.name)}" placeholder="Naam" />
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
    `<p class="muted" style="margin-bottom:10px;">Naya member add karo ya naam update karo. Har member topbar ke <b>PIN</b> button se apna PIN khud badal sakta hai.</p>
     ${rows}
     <button class="btn btn-primary btn-full" style="margin-top:6px;" onclick="saveFriendNames()">Naam Save Karo</button>

     <div class="add-friend-box">
       <div style="font-size:13.5px;font-weight:800;margin-bottom:8px;">+ Naya Member Add Karo</div>
       <div class="grid-2" style="margin-bottom:8px;">
         <input type="text" id="new-friend-name" placeholder="Member ka naam" />
         <input type="text" id="new-friend-pin" maxlength="4" inputmode="numeric" placeholder="4-digit PIN" value="1234" />
       </div>
       <button type="button" class="btn btn-success btn-sm btn-full" onclick="addNewFriend()">+ Group Me Add Karo</button>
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
    showToast("Names update ho gaye!", "success");
    switchTab(activeTab);
  } catch (err) {
    showToast("Save fail ho gaya.", "warn");
  } finally {
    setLoading(false);
  }
}

async function addNewFriend() {
  const name = document.getElementById("new-friend-name").value.trim();
  const pin = document.getElementById("new-friend-pin").value.trim();
  if (!name) { showToast("Naye Member ka naam likho", "warn"); return; }
  if (!/^\d{4}$/.test(pin)) { showToast("PIN exact 4 digits ka number rakho", "warn"); return; }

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
    showToast(`${name} add ho gaya! (PIN: ${pin})`, "success");
    openFriendsModal();
    if (activeTab === "create") renderCreateTab();
  } catch (err) {
    console.error(err);
    showToast("Friend add nahi ho paya.", "warn");
  } finally {
    setLoading(false);
  }
}

async function removeFriend(userId) {
  const target = getUser(userId);
  if (!confirm(`Kya "${target.name}" ko group se hatana hai? Hatate hi uska access band ho jayega.`)) return;

  setLoading(true, "Removing member...");
  try {
    await fs.collection("members").doc(userId).delete();
    await loadCoreData();
    showToast(`${target.name} group se hat gaya`);
    openFriendsModal();
    if (activeTab === "create") renderCreateTab();
  } catch (err) {
    showToast("Remove fail ho gaya.", "warn");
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
  const view = document.getElementById("main-view");
  const isAdmin = currentUser.role === "admin";
  updateLiveNavDot();

  const draftSubjects = db.subjects.filter((s) => s.status === "draft");
  const liveCount = db.subjects.filter((s) => s.status === "live").length;


  const liveNotice = liveCount > 0
    ? `<div class="live-notice-bar anim-in" onclick="switchTab('live')">
         <span>⚡ ${liveCount} Test abhi Live chal raha hai</span>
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
            <div class="mode-toggle-sub">Sabhi dost apne sets banayenge → Group Folder</div>
          </button>
          <button type="button" class="mode-toggle-btn ${isSingle ? "active" : ""}" onclick="setCreateFormMode('single')">
            <div class="mode-toggle-title">👤 Single Test</div>
            <div class="mode-toggle-sub">Sirf Admin banayega → Group Test me (👑 Badge)</div>
          </button>
        </div>

        <form id="create-subject-form">
          ${
            isSingle
              ? `<div class="grid-2">
                   <div class="form-group">
                     <label>Subject Chuno (Topic Badge)</label>
                     <select id="sub-category" required>${subjectSelectOptions}</select>
                   </div>
                   <div class="form-group">
                     <label>Chapter / Test Name</label>
                     <input type="text" id="sub-title" placeholder="Jaise: Samvidhan Sabha" required />
                   </div>
                 </div>`
              : `<div class="form-group">
                   <label>Group Test Heading</label>
                   <input type="text" id="sub-title" placeholder="Jaise: Full GK Mix - Test 1" required />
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
              <label>Marks per Sahi Answer</label>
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
                   <span>Admin bhi ye test attempt karega (AI test me khud bhi ranking me aao)</span>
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
                     ${isOwnerReady ? "Questions Dekho" : "Questions / AI Se Banao"} (${ownerSt.count}/${sub.targetQ})
                   </button>
                   <button class="btn btn-sm btn-success" onclick="changeSubjectStatus('${sub.id}', 'live')">Live Test Me Bhejo</button>
                   <button class="btn btn-sm btn-danger-outline" onclick="deleteSubject('${sub.id}')">Delete</button>
                 </div>`
              : `<div class="muted" style="font-size:12.5px;margin-top:8px;">⏳ Admin (${esc(ownerUser.name.split(" ")[0])}) is chapter ke questions taiyaar kar rahe hain — Live hote hi <b>Live Test</b> tab me milega.</div>`;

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
            ? `<button class="btn btn-sm btn-success" onclick="changeSubjectStatus('${sub.id}', 'live')">Live Test Me Bhejo</button>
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
                  ${mySt.status === "submitted" ? "Apna Set Dekho" : "Apne Questions Banao"} (${mySt.count}/${sub.targetQ})
                </button>
                ${adminControls}
              </div>
            </div>`;
        })
        .join("")
    : `<div class="card muted anim-in">Abhi koi Draft test nahi hai. Live tests <b>Live Test</b> tab me aur complete tests <b>All Tests</b> tab me milenge.</div>`;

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
          isSingle ? `${subObj.category} Single Test ready! Ab questions / AI se add karo.` : "Naya Group Test create ho gaya!",
          "success"
        );
        renderCreateTab();
      } catch (err) {
        showToast("Test create nahi ho paya.", "warn");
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
        showToast("Pehle apna question set 'Final Ready' lock karo!", "warn");
        return;
      }
    } else if (readyUsers.length < 2) {
      showToast("Kam se kam 2 members ka set 'Final Ready' hona chahiye", "warn");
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
      showToast("Test Live ho gaya!", "success");
      switchTab("live");
    } else if (newStatus === "completed") {
      showToast("Test Complete! Ab ye All Tests → Group & Admin Tests me save rahega.", "success");
      switchTab("history");
    } else {
      showToast("Test wapas Draft me aa gaya");
      switchTab("create");
    }
  } catch (err) {
    console.error(err);
    showToast("Status update fail ho gaya.", "warn");
  } finally {
    setLoading(false);
  }
}

async function deleteSubject(subId) {
  if (!confirm("Ye test aur iske saare questions permanently delete karne hain?")) return;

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
    showToast("Test delete ho gaya");
    switchTab(activeTab);
  } catch (err) {
    console.error(err);
    showToast("Delete fail ho gaya.", "warn");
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
    showToast("Single Test ke questions sirf Admin banata hai.", "warn");
    return switchTab("create");
  }

  builderSubjectId = subId;
  editingQuestionId = null;
  setLoading(true, "Loading your private draft...");
  try {
    await fetchMySet(subId);
    saveRoute({ view: "builder", tab: "create", subId });
    renderBuilderView();
  } catch (err) {
    showToast("Draft load nahi ho paya.", "warn");
  } finally {
    setLoading(false);
  }
}

function renderBuilderView() {
  const sub = db.subjects.find((s) => s.id === builderSubjectId);
  if (!sub || sub.status !== "draft") return switchTab("create");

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
    : `<div class="card muted">Abhi koi question add nahi kiya hai. Upar se pehla question banao, <b>📸 Photo → AI</b> use karo, ya Bulk Paste se ek saath daalo.</div>`;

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
          <p class="muted">${single ? "Admin Single Test — Final Ready lock karke turant Live kar sakte ho." : "Sirf tumhe apna question dikh raha hai — baaki sab ke liye locked hai."}</p>
        </div>
        <span class="badge ${isLocked ? "badge-live" : "badge-draft"}">
          ${isLocked ? "Final Ready" : "Draft"} (${mySet.questions.length}/${sub.targetQ})
        </span>
      </div>
      <div class="btn-row">
        ${
          !isLocked
            ? `<button class="btn btn-success btn-full" onclick="toggleMySetReady(true)">Final Ready / Live Ke Liye Lock Karo</button>`
            : `<button class="btn btn-warn btn-full" onclick="toggleMySetReady(false)">Back to Draft</button>`
        }
      </div>
    </div>

    ${
      !isLocked
        ? `<div class="card anim-in">
            <div class="section-title" style="margin-top:0;">
              <span>${editQ ? "Question Edit Karo" : `Question #${mySet.questions.length + 1} Add Karo`}</span>
              ${bulkBtnHtml}
            </div>
            <form id="q-form">
              <div class="form-group">
                <label>Question (Lamba sawal paste karne par box khud bada ho jayega)</label>
                <textarea id="q-text" placeholder="Apna objective question yahan likho ya paste karo..." required>${editQ ? esc(editQ.text) : ""}</textarea>
              </div>
              <div class="grid-2">
                <div class="form-group"><label>Option A</label><textarea id="opt-A" class="opt-box" rows="1" required>${editQ ? esc(editQ.options.A) : ""}</textarea></div>
                <div class="form-group"><label>Option B</label><textarea id="opt-B" class="opt-box" rows="1" required>${editQ ? esc(editQ.options.B) : ""}</textarea></div>
                <div class="form-group"><label>Option C</label><textarea id="opt-C" class="opt-box" rows="1" required>${editQ ? esc(editQ.options.C) : ""}</textarea></div>
                <div class="form-group"><label>Option D</label><textarea id="opt-D" class="opt-box" rows="1" required>${editQ ? esc(editQ.options.D) : ""}</textarea></div>
              </div>
              <div class="grid-2">
                <div class="form-group">
                  <label>Sahi Answer</label>
                  <select id="q-correct" required>
                    ${["A", "B", "C", "D"].map((k) => `<option value="${k}" ${editQ && editQ.correct === k ? "selected" : ""}>Option ${k}</option>`).join("")}
                  </select>
                </div>
                <div class="form-group">
                  <label>Topic Tag (Optional)</label>
                  <input type="text" id="q-topic" placeholder="Jaise: Polity / Maths" value="${editQ && editQ.topic ? esc(editQ.topic) : (single ? esc(sub.category) : "")}" />
                </div>
              </div>
              <div class="form-group">
                <label>Solution / Short Trick (Optional — Result me dikhega)</label>
                <textarea id="q-exp" class="opt-box" rows="1" placeholder="Yaad rakhne ki trick ya short explanation...">${editQ && editQ.explanation ? esc(editQ.explanation) : ""}</textarea>
              </div>
              <div class="btn-row">
                <button type="submit" class="btn btn-primary" style="flex:1;">${editQ ? "Update Karo" : "Save Question"}</button>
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
        showToast(isEdit ? "Question update ho gaya!" : `Question #${mySet.questions.length} saved!`, "success");
        renderBuilderView();
      } catch (err) {
        showToast("Save fail ho gaya! Kya test live ho chuka hai?", "warn");
      } finally {
        setLoading(false);
      }
    });
  }
}

function editDraftQ(qId) { editingQuestionId = qId; renderBuilderView(); window.scrollTo({ top: 0, behavior: "smooth" }); }
function cancelEditQ() { editingQuestionId = null; renderBuilderView(); }

async function deleteDraftQ(qId) {
  const mySet = getSet(builderSubjectId, currentUser.id);
  mySet.questions = mySet.questions.filter((q) => q.id !== qId);
  setLoading(true, "Deleting...");
  try {
    await saveMySetToCloud(builderSubjectId);
    showToast("Question delete ho gaya");
    renderBuilderView();
  } catch (err) {
    showToast("Delete fail ho gaya.", "warn");
  } finally {
    setLoading(false);
  }
}

async function toggleMySetReady(makeReady) {
  const sub = db.subjects.find((s) => s.id === builderSubjectId);
  const mySet = getSet(builderSubjectId, currentUser.id);
  if (makeReady) {
    if (mySet.questions.length === 0) { showToast("Kam se kam 1 question add karo", "warn"); return; }
    if (mySet.questions.length < sub.targetQ) {
      if (!confirm(`Abhi ${mySet.questions.length}/${sub.targetQ} questions bane hain. Phir bhi Final Ready karna hai?`)) return;
    }
    mySet.status = "submitted";
  } else {
    mySet.status = "draft";
  }

  setLoading(true, "Updating status...");
  try {
    await saveMySetToCloud(sub.id);
    haptic(18);
    showToast(makeReady ? "Set Final Ready lock ho gaya!" : "Draft edit ke liye khul gaya", makeReady ? "success" : "default");
    renderBuilderView();
  } catch (err) {
    showToast("Update fail ho gaya.", "warn");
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
  stopAllTimers();
  setExamChrome(false);
  updateLiveNavDot();
  const isAdmin = currentUser.role === "admin";
  const liveSubs = db.subjects.filter((s) => s.status === "live");

  if (!liveSubs.length) {
    document.getElementById("main-view").innerHTML = `
      <div class="card muted anim-in">Abhi koi Live Test active nahi hai.</div>`;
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
          actionHtml = `<button class="btn btn-primary btn-full" onclick="jumpToMyResult('${sub.id}')">Apna Result & Ranking Dekho</button>`;
        } else if (isAdminHostOnly) {
          actionHtml = `<div class="muted" style="font-size:12.5px;">Admin Host Mode ON — Students test de rahe hain (${submittedCount}/${totalExpectedTakers} submitted). Sab complete hone par neeche <b>Complete Test</b> dabao.</div>`;
        } else if (timeLocked) {
          const left = Math.ceil((sub.startTimeMs - Date.now()) / 1000);
          actionHtml = `<button class="btn btn-outline btn-full" disabled>Server Locked • Starts in <span data-unlock="${sub.id}">${formatClock(left)}</span></button>`;
        } else if (totalQs === 0) {
          actionHtml = `<span class="muted">Abhi koi ready question set nahi hai.</span>`;
        } else {
          actionHtml = `<button class="btn btn-success btn-lg btn-full" onclick="startOrResumeExam('${sub.id}')">Enter Exam &rarr;</button>`;
        }

        const adminControls = isAdmin
          ? `<div class="btn-row" style="margin-top:12px;padding-top:12px;border-top:1px dashed var(--border);">
               <button class="btn btn-sm btn-outline" onclick="changeSubjectStatus('${sub.id}', 'completed')"><b>Complete Test</b></button>
               <button class="btn btn-sm btn-warn" onclick="changeSubjectStatus('${sub.id}', 'draft')">Wapas Draft</button>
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
        const left = Math.floor((sub.startTimeMs - Date.now()) / 1000);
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
    showToast("Abhi test ka time shuru nahi hua hai!", "warn");
    return renderLiveTab();
  }

  setLoading(true, "Unlocking exam paper...");
  try {
    await fetchLiveExamData(subId);
    const sets = getEligibleSetsForUser(subId, currentUser.id);
    if (!sets.length) {
      showToast("Koi ready question set nahi mila.", "warn");
      setLoading(false);
      return;
    }

    const key = `${subId}_${currentUser.id}`;
    if (db.attempts[key] && db.attempts[key].submittedAt) {
      setLoading(false);
      return jumpToMyResult(subId);
    }

    if (!db.attempts[key]) {
      db.attempts[key] = {
        subjectId: subId,
        userId: currentUser.id,
        startedAt: Date.now(),
        submittedAt: null,
        answers: {},
        visited: {},
        marked: {},
        qTimes: {},
        result: null
      };
      await fs.collection("attempts").doc(key).set(db.attempts[key]);
    }
    if (!db.attempts[key].qTimes) db.attempts[key].qTimes = {};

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
    showToast("Server time lock active hai ya network issue hai.", "warn");
  } finally {
    setLoading(false);
  }
}

function startExamTimerLoop(sub) {
  stopAllTimers();
  const attempt = getAttempt(sub.id, currentUser.id);
  if (!attempt || attempt.submittedAt) return;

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
  saveRoute({ view: "exam", tab: "live", subId: examSubjectId, authorId: examAuthorId, qIndex: examQIndex });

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
           <span>${filteredMode === "unattempted" ? "Sirf Chhoote Hue (Unattempted) Questions" : "Sirf ★ Starred Questions"}</span>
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
                     return `<button class="friend-pill ${isAct ? "active" : ""}" onclick="switchExamFriend('${user.id}')" title="${isAct ? "Tap karke saare questions number-wise dekho" : "Switch set"}">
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
              ${isMarked ? "★ Starred" : "☆ Star Lagao"}
            </button>
          </div>

          <div class="q-text">${esc(activeQ.text)}</div>
          ${optsHtml}
          <div class="tap-hint">${single ? "Tip: Upar Palette button par tap karke kisi bhi question number par seedha jaa sakte ho." : "Tip: Active dost ke naam par dobara tap karke saare questions number-wise khol sakte ho."}</div>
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

  window.scrollTo({ top: 0, behavior: "smooth" });
  renderExamScreen();
}

function selectAnswer(qId, opt) {
  const attempt = getAttempt(examSubjectId, currentUser.id);
  haptic(12);
  if (attempt.answers[qId] === opt) {
    delete attempt.answers[qId];
    showToast("Answer blank kar diya");
  } else {
    attempt.answers[qId] = opt;
  }
  attempt.visited[qId] = true;
  scheduleAttemptCloudSave(examSubjectId);
  renderExamScreen();
}

function clearAnswer(qId) {
  const attempt = getAttempt(examSubjectId, currentUser.id);
  if (attempt.answers[qId]) {
    haptic(12);
    delete attempt.answers[qId];
    scheduleAttemptCloudSave(examSubjectId);
    showToast("Answer clear ho gaya");
    renderExamScreen();
  }
}

function toggleMarkReview(qId) {
  const attempt = getAttempt(examSubjectId, currentUser.id);
  haptic(14);
  if (attempt.marked[qId]) {
    delete attempt.marked[qId];
    showToast("Star hata diya");
  } else {
    attempt.marked[qId] = true;
    showToast("★ Star list me add ho gaya");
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
  window.scrollTo({ top: 0, behavior: "smooth" });
  renderExamScreen();
}

function nextExamQ() {
  const sets = getEligibleSetsForUser(examSubjectId, currentUser.id);
  const fIdx = sets.findIndex((x) => x.user.id === examAuthorId);
  const curLen = sets[fIdx].set.questions.length;

  if (examQIndex < curLen - 1) {
    examQIndex++;
    examAuthorIndices[examAuthorId] = examQIndex;
    window.scrollTo({ top: 0, behavior: "smooth" });
    renderExamScreen();
  } else if (fIdx < sets.length - 1) {
    examAuthorId = sets[fIdx + 1].user.id;
    examQIndex = 0;
    examAuthorIndices[examAuthorId] = examQIndex;
    window.scrollTo({ top: 0, behavior: "smooth" });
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
         ${isUnatt ? "Shabash! Koi bhi unattempted question nahi bacha hai." : "Abhi tumne kisi question par ★ Star nahi lagaya hai."}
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
                 Sabhi ${filteredQueue.length} Questions Ek-ek Kar Solve Karo &rarr;
               </button>`
            : ""
        }
        ${listCards}
        <div class="btn-row">
          <button class="btn btn-outline btn-full" onclick="openExamSummary()">Exam Summary Dekho</button>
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

function prevReviewQ() { if (filteredIdx > 0) { filteredIdx--; window.scrollTo({ top: 0, behavior: "smooth" }); renderExamScreen(); } }
function nextReviewQ() { if (filteredIdx < filteredQueue.length - 1) { filteredIdx++; window.scrollTo({ top: 0, behavior: "smooth" }); renderExamScreen(); } else openExamSummary(); }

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
        <div class="muted" style="font-size:12px;">Kisi bhi number par tap karke seedha us question par jao</div>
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
      <button class="btn btn-outline btn-full" onclick="closePaletteDrawer(); switchTab('live');">Exit Screen (Timer Chalta Rahega)</button>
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
  window.scrollTo({ top: 0, behavior: "smooth" });
  renderExamScreen();
}

function openExamSummary() { examScreenMode = "summary"; renderExamScreen(); }

function renderExamSummaryView(sub, attempt) {
  const sets = getEligibleSetsForUser(examSubjectId, currentUser.id);
  const single = isSingleTest(sub) || sets.length === 1;
  const c = getExamCounts(sub.id, currentUser.id);

  const memberTableCard = !single
    ? `<div class="card anim-in">
         <div class="section-title" style="margin-top:0;">Member-wise Status (Tap Karke Question Map Kholo)</div>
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
          <h3 style="margin-bottom:4px;">Exam Summary (Final Submit Se Pehle)</h3>
          <p class="muted">Unattempted ya ★ Starred box par tap karke sirf wahi questions solve kar sakte ho.</p>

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
                ? `<button class="btn btn-warn btn-full" onclick="openQuickList('unattempted')">Sirf Chhoote Hue (Unattempted) Questions Dekho (${c.unattempted})</button>`
                : `<div class="chip ready" style="width:100%;text-align:center;padding:9px;">Shabash! Tumne sabhi ${c.total} questions attempt kar liye hain.</div>`
            }
            ${c.marked > 0 ? `<button class="btn btn-purple btn-full" onclick="openQuickList('marked')">★ Starred Questions List Dekho (${c.marked})</button>` : ""}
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
    "Final Submit Confirm Karo",
    `<p style="margin-bottom:10px;">Submit ke baad answers lock ho jayenge aur turant tumhara Result unlock ho jayega.</p>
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
  if (!attempt || attempt.submittedAt) return;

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

  setLoading(true, "Submitting exam to cloud...");
  try {
    const key = `${subId}_${currentUser.id}`;
    const batch = fs.batch();
    batch.set(fs.collection("attempts").doc(key), attempt);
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
    showToast(isAuto ? "Time up! Paper auto-submit ho gaya." : "Test cloud par submit ho gaya!", "success");
    await jumpToMyResult(subId);
  } catch (err) {
    console.error(err);
    attempt.submittedAt = null;
    showToast("Submit fail ho gaya, internet check karke dobara try karo!", "warn");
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
  historyFolder = folderKey;
  historySubjectId = null;
  historyInspectUserId = null;
  saveRoute({ view: "historyFolder", tab: "history", folder: folderKey });
  window.scrollTo({ top: 0, behavior: "instant" });
  renderHistoryTab();
}

function closeHistoryFolder() {
  haptic(8);
  historyFolder = null;
  historySubjectId = null;
  historyInspectUserId = null;
  saveRoute({ view: "tab", tab: "history" });
  window.scrollTo({ top: 0, behavior: "instant" });
  renderHistoryTab();
}

function renderHistoryTab() {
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
    : `<div class="card muted anim-in" style="text-align:center;padding:24px;">Is filter me abhi koi test nahi hai.</div>`;

  document.getElementById("main-view").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <button class="btn btn-sm btn-outline" onclick="closeHistoryFolder()">&larr; Back</button>
      <span class="cat-mini-pill" style="background:#eef2ff;color:#4f46e5;">🏆 ${allSubs.length} Tests • ${myDone} Done</span>
    </div>

    <div class="card anim-in" style="padding:14px;">
      <h3 style="font-size:16.5px;">🏆 Group & Admin Tests</h3>
      <div class="muted" style="font-size:12px;">Sabhi Group Tests aur Admin Direct Tests ki ranking & full review</div>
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
  const sub = db.subjects.find((s) => s.id === subId);
  if (sub) historyFolder = getTestFolderKey(sub);
  historySubjectId = subId;
  historyInspectUserId = null;
  saveRoute({ view: "historySubject", tab: "history", subId });

  setLoading(true, "Loading ranking...");
  try {
    await loadCoreData();
    const unlocked = await fetchHistorySubjectData(subId);
    renderHistoryLeaderboard(unlocked);
  } catch (err) {
    console.error(err);
    showToast("History load karne me dikkat aayi.", "warn");
  } finally {
    setLoading(false);
  }
}

function renderHistoryLeaderboard(canView = true) {
  const sub = db.subjects.find((s) => s.id === historySubjectId);
  if (!sub) return switchTab("history");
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
        <h3>${isAdminHostLive ? "Test Abhi Live Chal Raha Hai" : "Answer Key Server Locked Hai"}</h3>
        <p class="muted" style="margin-top:6px;">
          ${
            isAdminHostLive
              ? "Students abhi ye test attempt kar rahe hain. Sabke submit hote hi neeche <b>Complete Test</b> dabao, phir sabhi ki ranking aur sheets unlock ho jayengi."
              : "Security ke liye pehle <b>Live Test</b> me apna exam submit karo. Submit hote hi sabhi members ki ranking aur answer sheet unlock ho jayegi."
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
    : `<div class="card muted">Abhi kisi ne test submit nahi kiya hai.</div>`;

  const practiceBtnHtml = typeof startTestReattemptPractice === "function"
    ? `<button class="btn btn-sm btn-purple" onclick="startTestReattemptPractice('${sub.id}')">🔄 Re-Attempt (Practice)</button>`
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
      <p class="muted">Kisi bhi Member par tap karo uska pura question-by-question sheet (Right, Wrong & Skip) dekhne ke liye.</p>
    </div>
    ${rowsHtml}
    ${pending.length ? `<div class="card muted" style="font-size:13px;"><b>Pending:</b> ${pending.map((u) => esc(u.name)).join(", ")}</div>` : ""}
  `;
}

function openFriendReview(userId) {
  haptic(10);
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
  if (scrollTop) window.scrollTo({ top: 0, behavior: "smooth" });
}

function setHistoryStatusFilter(val) {
  haptic(8);
  historyStatusFilter = val;
  renderHistoryReview();
}

function renderHistoryReview() {
  const sub = db.subjects.find((s) => s.id === historySubjectId);
  const targetUser = getUser(historyInspectUserId);
  const attempt = getAttempt(sub.id, targetUser.id);
  if (!attempt || !attempt.result) return openHistorySubject(historySubjectId);
  const r = attempt.result;
  const dateStr = formatExamDate(sub);
  const single = isSingleTest(sub);
  const subjectKey = getTestSubjectKey(sub);

  saveRoute({ view: "historyReview", tab: "history", subId: historySubjectId, userId: historyInspectUserId, authorFilter: historyAuthorFilter, statusFilter: historyStatusFilter });

  let activeStats = {
    scopeLabel: single ? `👑 Admin Direct • ${subjectKey}` : "Overall (Sabhi Sets ka Data)",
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
        scopeLabel: `${found.authorName} ke Set ka Data`,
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
  let scopeStarred = 0;
  sets.forEach(({ user: author, set }) => {
    if (!single && historyAuthorFilter !== "all" && historyAuthorFilter !== author.id) return;
    set.questions.forEach((q) => {
      if (markedMap[q.id]) scopeStarred++;
    });
  });

  const breakdownSectionHtml = showAuthorBreakdown
    ? `<div class="section-title"><span>Member-wise Breakdown</span></div>
       ${r.byAuthor
         .map((b) => {
           const isSelected = historyAuthorFilter === b.authorId;
           const authorSet = db.sets[`${sub.id}_${b.authorId}`];
           const bStarred = authorSet ? authorSet.questions.filter((q) => markedMap[q.id]).length : 0;
           return `
           <div class="breakdown-card ${isSelected ? "active-author" : ""}" onclick="selectHistoryAuthor('${b.authorId}', true)">
             <div>
               <strong>${esc(b.authorName)} ke questions me ${isSelected ? "• Active" : ""}</strong>
               <div class="muted" style="font-size:12px;">
                 Right: <b style="color:var(--success)">${b.correct}</b> •
                 Wrong: <b style="color:var(--danger)">${b.wrong}</b> •
                 Skip: <b style="color:var(--warn)">${b.skipped}</b> •
                 ★ Star: <b style="color:var(--purple)">${bStarred}</b>
               </div>
             </div>
             <div style="text-align:right;flex-shrink:0;">
               <div style="font-weight:800;color:var(--primary);">${b.marks} / ${b.maxMarks}</div>
               <div style="font-size:11px;color:var(--muted);font-weight:700;">${isSelected ? "Selected ✓" : "Data Dekho &rarr;"}</div>
             </div>
           </div>`;
         })
         .join("")}`
    : "";

  const statusPills = [
    { k: "all", lbl: `All (${activeStats.totalQ})` },
    { k: "correct", lbl: `Sahi (${activeStats.correct})` },
    { k: "wrong", lbl: `Galat (${activeStats.wrong})` },
    { k: "skipped", lbl: `Skip (${activeStats.skipped})` },
    { k: "starred", lbl: `★ Star (${scopeStarred})` }
  ]
    .map((s) => `<button class="filter-pill ${historyStatusFilter === s.k ? "active" : ""}" onclick="setHistoryStatusFilter('${s.k}')">${s.lbl}</button>`)
    .join("");

  const hasTimeData = Boolean(attempt.qTimes && Object.keys(attempt.qTimes).length > 0);
  const allSubmittedUsers = db.users
    .map((u) => ({ user: u, att: getAttempt(sub.id, u.id) }))
    .filter((x) => x.att && x.att.submittedAt);

  let scopeTimeSec = 0;
  let scopeTimeCount = 0;
  const qCards = [];

  sets.forEach(({ user: author, set }) => {
    if (!single && historyAuthorFilter !== "all" && historyAuthorFilter !== author.id) return;
    set.questions.forEach((q, idx) => {
      if (hasTimeData) {
        scopeTimeSec += attempt.qTimes[q.id] || 0;
        scopeTimeCount++;
      }

      const chosen = attempt.answers[q.id] || null;
      const isStarred = Boolean(markedMap[q.id]);
      const status = !chosen ? "skipped" : chosen === q.correct ? "correct" : "wrong";
      if (historyStatusFilter === "starred") {
        if (!isStarred) return;
      } else if (historyStatusFilter !== "all" && historyStatusFilter !== status) {
        return;
      }

      const badgeMap = {
        correct: `<span class="badge badge-live">Right (+${sub.marksPerQ})</span>`,
        wrong: `<span class="badge" style="background:var(--danger-bg);color:var(--danger);">Wrong (-${sub.negMark})</span>`,
        skipped: `<span class="badge badge-skip">Skipped (0)</span>`
      };

      const eligibleSolvers = single
        ? allSubmittedUsers
        : allSubmittedUsers.filter((x) => x.user.id !== author.id);
      const rightSolversCount = eligibleSolvers.filter((x) => x.att.answers && x.att.answers[q.id] === q.correct).length;
      const timedSolvers = eligibleSolvers.filter((x) => x.att.qTimes && typeof x.att.qTimes[q.id] === "number");

      const mySec = attempt.qTimes ? (attempt.qTimes[q.id] || 0) : 0;
      let avgSec = 0;
      if (timedSolvers.length > 0) {
        const sumSec = timedSolvers.reduce((acc, x) => acc + (x.att.qTimes[q.id] || 0), 0);
        avgSec = Math.round(sumSec / timedSolvers.length);
      }

      let speedTagHtml = "";
      if (hasTimeData && timedSolvers.length > 1) {
        if (status === "correct" && mySec > 0 && mySec <= avgSec) {
          speedTagHtml = `<span class="insight-tag insight-fast">⚡ Fast & Right</span>`;
        } else if (status === "wrong" && mySec > avgSec + 5) {
          speedTagHtml = `<span class="insight-tag insight-slow">🐢 Overtime & Wrong</span>`;
        }
      }

      const metaStripHtml = `
        <div class="q-meta-strip">
          ${!single ? `<span class="q-meta-pill pill-author">✍️ Set by <b>${esc(author.name.split(" ")[0])}</b></span>` : ""}
          ${hasTimeData ? `<span class="q-meta-pill pill-my-time">⏱ Time: <b>${formatQTime(mySec)}</b></span>` : ""}
          ${timedSolvers.length > 0 ? `<span class="q-meta-pill pill-avg-time">📊 Avg: <b>${formatQTime(avgSec)}</b></span>` : ""}
          <button type="button" class="q-meta-pill pill-solved-btn" onclick="openQuestionSolversModal('${sub.id}', '${author.id}', '${q.id}')">
            ✓ <b>${rightSolversCount}/${eligibleSolvers.length}</b> Right <span class="pill-arrow">↗</span>
          </button>
          ${currentUser.role === "admin" && typeof openFixAnswerKeyModal === "function" ? `<button type="button" class="q-meta-pill" style="background:#fffbeb;color:#b45309;border-color:#fcd34d;cursor:pointer;font-weight:800;" onclick="openFixAnswerKeyModal('${sub.id}', '${author.id}', '${q.id}')">🔧 Fix Ans</button>` : ""}
        </div>`;

      const optsHtml = ["A", "B", "C", "D"]
        .map((k) => {
          let cls = "option-btn";
          if (k === q.correct) cls += " opt-correct";
          else if (k === chosen && chosen !== q.correct) cls += " opt-wrong";
          return `<div class="${cls}" style="cursor:default;"><span class="opt-key">${k}</span><span class="opt-text">${esc(q.options[k])}</span></div>`;
        })
        .join("");

      const expBoxHtml = q.explanation
        ? `<div class="exp-box"><b>💡 Solution / Trick:</b> ${esc(q.explanation)}</div>`
        : "";

      qCards.push(`
        <div class="card anim-in">
          <div class="card-header" style="margin-bottom:8px;">
            <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;">
              <span class="q-num-badge">Q${idx + 1}</span>
              ${q.topic ? `<span class="badge badge-completed">${esc(q.topic)}</span>` : ""}
              ${isStarred ? `<span class="badge" style="background:#f5f3ff;color:var(--purple);">★ Starred</span>` : ""}
              ${speedTagHtml}
            </div>
            ${badgeMap[status]}
          </div>
          ${metaStripHtml}
          <div class="q-text" style="font-size:15.5px;margin-bottom:10px;">${esc(q.text)}</div>
          ${optsHtml}
          ${!chosen ? `<div class="muted" style="font-size:12px;margin-top:4px;">Status: <b>Attempt nahi kiya (Skipped)</b> • Sahi Answer: <b>Option ${q.correct}</b></div>` : ""}
          ${expBoxHtml}
        </div>`);
    });
  });

  const avgTimeDisplay = hasTimeData && scopeTimeCount > 0
    ? formatQTime(Math.round(scopeTimeSec / scopeTimeCount))
    : "--";

  const scopeTimeTag =
    hasTimeData && scopeTimeCount > 0
      ? ` • ⏱ ${formatQTime(scopeTimeSec)}`
      : "";

  document.getElementById("main-view").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <button class="btn btn-sm btn-outline" onclick="openHistorySubject('${sub.id}')">&larr; Ranking</button>
      ${!single && historyAuthorFilter !== "all" ? `<button class="btn btn-sm btn-primary" onclick="selectHistoryAuthor('all')">Overall Data</button>` : ""}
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
        <div class="stat-box clickable ${historyStatusFilter === "all" ? "active-stat" : ""}" onclick="setHistoryStatusFilter('all')"><div class="stat-val">${activeStats.totalQ}</div><div class="stat-lbl">Total Qs</div></div>
        <div class="stat-box clickable ${historyStatusFilter === "correct" ? "active-stat" : ""}" onclick="setHistoryStatusFilter('correct')"><div class="stat-val" style="color:#34d399">${activeStats.correct}</div><div class="stat-lbl">Right</div></div>
        <div class="stat-box clickable ${historyStatusFilter === "wrong" ? "active-stat" : ""}" onclick="setHistoryStatusFilter('wrong')"><div class="stat-val" style="color:#fb7185">${activeStats.wrong}</div><div class="stat-lbl">Wrong</div></div>
        <div class="stat-box clickable ${historyStatusFilter === "skipped" ? "active-stat" : ""}" onclick="setHistoryStatusFilter('skipped')"><div class="stat-val" style="color:#fbbf24">${activeStats.skipped}</div><div class="stat-lbl">Skipped</div></div>
        <div class="stat-box clickable ${historyStatusFilter === "starred" ? "active-stat" : ""}" onclick="setHistoryStatusFilter('starred')"><div class="stat-val" style="color:#c084fc">★ ${scopeStarred}</div><div class="stat-lbl">Starred</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#e2e8f0">${avgTimeDisplay}</div><div class="stat-lbl">Avg Time/Q</div></div>
      </div>
    </div>

    ${breakdownSectionHtml}

    <div class="section-title">Question-by-Question Review</div>
    <div class="filter-bar">${statusPills}</div>
    ${qCards.length ? qCards.join("") : `<div class="card muted anim-in">Is filter me koi question nahi hai.</div>`}
  `;
}

// Start App
bootApp();
/* =========================================================
   REAL MULTI-STEP BACK HISTORY ROUTER (NATIVE APP FEEL)
   - Create / Live / All Test / My Stats front page = Root [0]
     -> Pressing Back from any root tab exits app directly
   - Inside any tab -> Step-by-step Back until tab front page
   - Every forward & back page lands cleanly at top (start point)
   - Exam Back Protection + Safe Modal/Palette Close
========================================================= */
let cbtNavInitDone = false;
let cbtNavStack = [{ type: "tab", tab: "create" }];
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

function cbtScrollTopInstant() {
  try {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  } catch (_) {
    window.scrollTo(0, 0);
  }
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
  requestAnimationFrame(() => {
    try { window.scrollTo(0, 0); } catch (_) {}
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  });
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
    case "pyqFull": return `pyqFull:${r.examFilter || "all"}`;
    case "pyqSubject": return `pyqSubject:${r.subject}`;
    case "pyqReview": return `pyqReview:${r.pyqId}`;
    case "pyqRead": return `pyqRead:${r.pyqId}`;
    case "pyqStudio": return `pyqStudio:${r.studioType}:${r.editId || "new"}`;
    case "exam": return `exam:${r.subId}`;
    case "pqExam": return `pqExam:${r.quizId}`;
    case "pyqExam": return `pyqExam:${r.pyqId}`;
    case "revQuiz": return "revQuiz";
    case "overlay": return `overlay:${r.name}`;
    default: return JSON.stringify(r);
  }
}

function cbtIsExamRoute(r) {
  return Boolean(r && ["exam", "pqExam", "pyqExam", "revQuiz"].includes(r.type));
}

function cbtGetActiveExamRoute() {
  if (examSubjectId) return { type: "exam", subId: examSubjectId };
  if (typeof pqActiveQuiz !== "undefined" && pqActiveQuiz && pqRun) return { type: "pqExam", quizId: pqActiveQuiz.id };
  if (typeof pyqActiveMeta !== "undefined" && pyqActiveMeta && pyqRun) return { type: "pyqExam", pyqId: pyqActiveMeta.id };
  if (typeof revQuizActive !== "undefined" && revQuizActive) return { type: "revQuiz" };
  return null;
}

function cbtGetCurrentRenderedRoute() {
  const activeExam = cbtGetActiveExamRoute();
  if (activeExam) return activeExam;
  if (builderSubjectId) return { type: "builder", subId: builderSubjectId };
  if (typeof pyqStudio !== "undefined" && pyqStudio) {
    return { type: "pyqStudio", studioType: pyqStudio.type, editId: pyqStudio.isEdit ? pyqStudio.id : null };
  }
  if (typeof pyqReadState !== "undefined" && pyqReadState && pyqReadState.meta) {
    return { type: "pyqRead", pyqId: pyqReadState.meta.id };
  }
  if (typeof pyqViewActive !== "undefined" && pyqViewActive) {
    if (typeof pyqReviewId !== "undefined" && pyqReviewId) return { type: "pyqReview", pyqId: pyqReviewId };
    if (typeof pyqCurrentSubject !== "undefined" && pyqCurrentSubject) return { type: "pyqSubject", subject: pyqCurrentSubject };
    return { type: "pyqFull", examFilter: typeof pyqCurrentFullFilter !== "undefined" ? pyqCurrentFullFilter : "all" };
  }
  if (typeof pqReviewQuizId !== "undefined" && pqReviewQuizId) return { type: "personalReview", quizId: pqReviewQuizId };
  if (historySubjectId && historyInspectUserId) {
    return { type: "historyReview", subId: historySubjectId, userId: historyInspectUserId };
  }
  if (historySubjectId) return { type: "historySubject", subId: historySubjectId };
  if (historyFolder) return { type: "historyFolder", folder: historyFolder };
  return { type: "tab", tab: activeTab || "create" };
}

function cbtResetNavRoot(route) {
  const rootRoute = route || { type: "tab", tab: "create" };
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
}

/* Switch to any of the 4 root home tabs (Create / Live / All Test / My Stats)
   Always keeps stack at idx = 0 so Back from front page closes the app directly */
function cbtNavToRootTab(tab) {
  if (cbtIsRestoring || !currentUser) return;
  const rootRoute = { type: "tab", tab: tab || "create" };
  cbtResetNavRoot(rootRoute);
}

function cbtNavRecord(route) {
  if (cbtIsRestoring || !route || !currentUser) return;

  // Agar root tab switch abhi history unwind kar raha hai aur user turant andar tap kar de
  if (cbtPendingRootReplace) {
    cbtPendingForwardAfterRoot = route;
    return;
  }

  // Agar same click me modal/palette band hokar naya page khula hai -> usi slot ko replace karo
  if (cbtPendingOverlayPop) {
    cbtPendingOverlayPop = false;
    if (cbtPendingOverlayTimer) { clearTimeout(cbtPendingOverlayTimer); cbtPendingOverlayTimer = null; }
    cbtNavStack[cbtNavIdx] = route;
    try {
      window.history.replaceState({ cbtNav: true, idx: cbtNavIdx, route }, "", cbtNavIdx > 0 ? `#s${cbtNavIdx}` : cbtBaseUrl());
    } catch (_) {}
    return;
  }

  const cur = cbtNavStack[cbtNavIdx];
  const nextKey = cbtRouteKey(route);

  // Same screen par dobara sync/re-render hua -> duplicate push mat karo
  if (cur && cbtRouteKey(cur) === nextKey) return;

  // Agar on-screen "← Back" button dabaya jo exact pichhli screen par jata hai -> history sync me rakho
  if (cbtNavIdx > 0 && cbtRouteKey(cbtNavStack[cbtNavIdx - 1]) === nextKey) {
    cbtNavIdx--;
    cbtNavStack = cbtNavStack.slice(0, cbtNavIdx + 1);
    cbtIgnoreNextPop++;
    try { window.history.back(); } catch (_) {}
    return;
  }

  // Agar active exam khatam/exit hokar result ya lobby par ja rahe hain -> exam slot ko replace karo
  if (cbtIsExamRoute(cur) && route.type !== "overlay") {
    cbtNavStack[cbtNavIdx] = route;
    try {
      window.history.replaceState({ cbtNav: true, idx: cbtNavIdx, route }, "", cbtNavIdx > 0 ? `#s${cbtNavIdx}` : cbtBaseUrl());
    } catch (_) {}
    return;
  }

  // Normal forward navigation -> real history entry push karo
  cbtNavIdx++;
  cbtNavStack = cbtNavStack.slice(0, cbtNavIdx);
  cbtNavStack.push(route);
  try {
    window.history.pushState({ cbtNav: true, idx: cbtNavIdx, route }, "", `#s${cbtNavIdx}`);
  } catch (_) {}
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
  cbtSyncBodyModalLock();
}

function cbtCleanAllModesForRestore() {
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
  setExamChrome(false);
  cbtHideOverlaysSilent();
}

function cbtSetNavActiveTab(tab) {
  activeTab = tab;
  document.querySelectorAll(".nav-item").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });
  updateLiveNavDot();
}

function cbtRestoreRouteFast(route) {
  if (!route || !currentUser) return;
  cbtIsRestoring = true;
  try {
    cbtCleanAllModesForRestore();

    switch (route.type) {
      case "tab": {
        const t = route.tab || "create";
        cbtSetNavActiveTab(t);
        saveRoute({ view: "tab", tab: t });
        if (t === "live") renderLiveTab();
        else if (t === "history") renderHistoryTab();
        else if (t === "stats" && typeof renderStatsTab === "function") renderStatsTab(false);
        else renderCreateTab();
        break;
      }

      case "builder": {
        cbtSetNavActiveTab("create");
        const sub = db.subjects.find((s) => s.id === route.subId && s.status === "draft");
        if (!sub) { renderCreateTab(); break; }
        builderSubjectId = route.subId;
        editingQuestionId = null;
        if (db.sets[`${route.subId}_${currentUser.id}`]) {
          renderBuilderView();
        } else {
          openBuilder(route.subId);
        }
        break;
      }

      case "historyFolder": {
        cbtSetNavActiveTab("history");
        historyFolder = route.folder || "Group Test";
        saveRoute({ view: "historyFolder", tab: "history", folder: historyFolder });
        renderHistoryTab();
        break;
      }

      case "historySubject": {
        cbtSetNavActiveTab("history");
        const sub = db.subjects.find((s) => s.id === route.subId);
        if (!sub) { renderHistoryTab(); break; }
        historyFolder = getTestFolderKey(sub);
        historySubjectId = route.subId;
        historyInspectUserId = null;
        saveRoute({ view: "historySubject", tab: "history", subId: route.subId });
        const hasLoadedAttempt = Object.keys(db.attempts).some((k) => k.startsWith(`${route.subId}_`));
        const canViewFast = sub.status === "completed" || hasSubmittedStatus(route.subId, currentUser.id);
        if (canViewFast && hasLoadedAttempt) {
          renderHistoryLeaderboard(true);
        } else {
          openHistorySubject(route.subId);
        }
        break;
      }

      case "historyReview": {
        cbtSetNavActiveTab("history");
        const sub = db.subjects.find((s) => s.id === route.subId);
        if (!sub) { renderHistoryTab(); break; }
        historyFolder = getTestFolderKey(sub);
        historySubjectId = route.subId;
        historyInspectUserId = route.userId;
        if (getAttempt(route.subId, route.userId)) {
          renderHistoryReview();
        } else {
          openHistorySubject(route.subId);
        }
        break;
      }

      case "personalHistory": {
        cbtSetNavActiveTab("history");
        if (typeof pqCache !== "undefined" && pqCache.uid === currentUser.id && typeof renderPersonalHistoryList === "function") {
          renderPersonalHistoryList();
        } else if (typeof openPersonalHistoryView === "function") {
          openPersonalHistoryView(false);
        }
        break;
      }

      case "personalReview": {
        cbtSetNavActiveTab("history");
        if (typeof pqCache !== "undefined" && pqCache.list.some((x) => x.id === route.quizId) && typeof renderPersonalQuizReview === "function") {
          pqReviewQuizId = route.quizId;
          renderPersonalQuizReview();
        } else if (typeof openPersonalHistoryView === "function") {
          openPersonalHistoryView(false);
        }
        break;
      }

      case "pyqFull": {
        cbtSetNavActiveTab("history");
        if (typeof pyqIndexCache !== "undefined" && pyqIndexCache.uid === currentUser.id && typeof renderPyqFullMocksList === "function") {
          pyqViewActive = true;
          pyqCurrentFullFilter = route.examFilter || "all";
          renderPyqFullMocksList();
        } else if (typeof openPyqFullMocksView === "function") {
          openPyqFullMocksView(route.examFilter || "all", false);
        }
        break;
      }

      case "pyqSubject": {
        cbtSetNavActiveTab("history");
        if (typeof pyqIndexCache !== "undefined" && pyqIndexCache.uid === currentUser.id && typeof renderPyqSubjectChapterList === "function") {
          pyqViewActive = true;
          pyqCurrentSubject = route.subject;
          renderPyqSubjectChapterList();
        } else if (typeof openPyqSubjectView === "function") {
          openPyqSubjectView(route.subject, false);
        }
        break;
      }

      case "pyqReview": {
        cbtSetNavActiveTab("history");
        if (typeof pyqBankCache !== "undefined" && pyqBankCache[route.pyqId] && typeof renderPyqReviewScreen === "function") {
          pyqViewActive = true;
          pyqReviewId = route.pyqId;
          renderPyqReviewScreen();
        } else if (typeof openPyqReview === "function") {
          openPyqReview(route.pyqId);
        }
        break;
      }

      case "pyqRead": {
        cbtSetNavActiveTab("history");
        const meta = typeof pyqIndexCache !== "undefined" && pyqIndexCache.metas.find((m) => m.id === route.pyqId);
        if (meta && typeof pyqBankCache !== "undefined" && pyqBankCache[route.pyqId] && typeof renderPyqReadMode === "function") {
          pyqViewActive = true;
          pyqReadState = { meta, questions: pyqBankCache[route.pyqId], showAnswers: true, secFilter: "all" };
          renderPyqReadMode();
        } else if (typeof openPyqReadMode === "function") {
          openPyqReadMode(route.pyqId);
        }
        break;
      }

      default: {
        cbtSetNavActiveTab("create");
        renderCreateTab();
        break;
      }
    }

    // Har page ke start point (top 0) par cleanly land karo
    cbtScrollTopInstant();
  } finally {
    cbtIsRestoring = false;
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
  }
}

function cbtConfirmExitExamFromBack() {
  if (cbtOrigCloseModal) cbtOrigCloseModal();
  cbtSyncBodyModalLock();
  cbtExamBackConfirmOpen = false;
  cbtExamNeedsRearm = false;
  const targetRoute = cbtNavStack[cbtNavIdx] || { type: "tab", tab: "live" };
  cbtRestoreRouteFast(targetRoute);
}

function cbtShowExamBackConfirmModal(msgHtml) {
  cbtExamBackConfirmOpen = true;
  if (!cbtOrigOpenModal) return;
  cbtOrigOpenModal(
    "Exam Chal Raha Hai!",
    `<p class="muted" style="margin-bottom:14px;">${msgHtml}</p>
     <div class="btn-row">
       <button type="button" class="btn btn-primary" style="flex:1;" onclick="cbtResumeExamFromBackConfirm()">Exam Jari Rakho</button>
       <button type="button" class="btn btn-danger-outline" onclick="cbtConfirmExitExamFromBack()">Exit Exam</button>
     </div>`
  );
  cbtSyncBodyModalLock();
}

function cbtWrapNavFn(fnName, routeBuilder, scrollTopOnEnter = true) {
  const orig = window[fnName];
  if (typeof orig !== "function" || orig.__cbtWrapped) return;
  const wrapped = function (...args) {
    if (!cbtIsRestoring) {
      const r = routeBuilder(...args);
      if (r) cbtNavRecord(r);
    }
    const res = orig.apply(this, args);
    if (scrollTopOnEnter) {
      cbtScrollTopInstant();
      if (res && typeof res.then === "function") {
        res.then(() => cbtScrollTopInstant()).catch(() => {});
      }
    }
    return res;
  };
  wrapped.__cbtWrapped = true;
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
  // 1. Modal & Palette Wrappers (Idempotent)
  if (typeof window.openModal === "function" && !window.openModal.__cbtWrapped) {
    cbtOrigOpenModal = window.openModal;
    const wrappedOpen = function (...args) {
      const ov = document.getElementById("modal-overlay");
      const wasHidden = !ov || ov.classList.contains("hidden");
      const res = cbtOrigOpenModal.apply(this, args);
      if (wasHidden && !cbtIsRestoring) cbtNavRecord({ type: "overlay", name: "modal" });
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

  // 2. Root Tab Switcher (Create / Live / All Test / My Stats) -> ALWAYS resets to idx = 0
  if (typeof window.switchTab === "function" && !window.switchTab.__cbtWrapped) {
    const origSwitch = window.switchTab;
    const wrappedSwitch = function (tab, ...rest) {
      if (!cbtIsRestoring) {
        cbtNavToRootTab(tab);
      }
      const res = origSwitch.apply(this, [tab, ...rest]);
      cbtScrollTopInstant();
      return res;
    };
    wrappedSwitch.__cbtWrapped = true;
    window.switchTab = wrappedSwitch;
  }

  // 3. Initial Route Restoration -> Boot Screen becomes clean Root [0]
  if (typeof window.restoreSavedRoute === "function" && !window.restoreSavedRoute.__cbtWrapped) {
    const origRestore = window.restoreSavedRoute;
    const wrappedRestore = async function (...args) {
      cbtBindAllNavWrappers(); // Ensure premium.js & pyq.js are wrapped before route restore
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

  // 4. All Forward Sub-Pages across app.js, premium.js & pyq.js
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
  cbtWrapNavFn("startTestReattemptPractice", () => ({ type: "revQuiz" }));

  cbtWrapNavFn("openPyqFullMocksView", (examFilter) => ({ type: "pyqFull", examFilter: examFilter || "all" }));
  cbtWrapNavFn("openPyqSubjectView", (subjectKey) => ({ type: "pyqSubject", subject: subjectKey }));
  cbtWrapNavFn("openPyqReview", (pyqId) => ({ type: "pyqReview", pyqId }));
  cbtWrapNavFn("openPyqReadMode", (pyqId) => ({ type: "pyqRead", pyqId }));
  cbtWrapNavFn("openPyqUploadStudio", (type, editId, presetSubject) => ({ type: "pyqStudio", studioType: type || "chapter", editId: editId || null, presetSubject: presetSubject || null }));
  cbtWrapNavFn("startPyqExam", (pyqId) => ({ type: "pyqExam", pyqId }));
}

function initRealBackHistoryRouter() {
  cbtBindAllNavWrappers();
  if (cbtNavInitDone) return;
  cbtNavInitDone = true;

  // Exam me Summary/Skip se Back kar ke Question par aane ke baad next tap par guard re-arm karo
  document.addEventListener("pointerdown", () => {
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
      }
    }
  }, { passive: true, capture: true });

  // Main Phone Back Button Handler
  window.addEventListener("popstate", (ev) => {
    // 0. Root tab unwind complete (when user tapped another bottom tab from a nested page)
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

    // Case 1: Sirf Palette ya Modal khula tha -> 0ms me band karo, page scroll wahi rahega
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
      if (cbtOrigCloseModal) cbtOrigCloseModal();
      cbtSyncBodyModalLock();
      return;
    }

    // Case 2: Active Exam Protection
    if (examSubjectId) {
      if (examScreenMode !== "runner") {
        examScreenMode = "runner";
        cbtExamNeedsRearm = true;
        renderExamScreen();
        cbtScrollTopInstant();
      } else {
        cbtShowExamBackConfirmModal("Kya tum exam screen se bahar nikalna chahte ho? (Timer server par chalta rahega, tum wapas aa sakte ho.)");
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
        cbtShowExamBackConfirmModal("Bina submit kiye exam se bahar nikalna hai? Tumhara quiz <b>All Tests → My Self Quiz</b> me saved rahega.");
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
        cbtShowExamBackConfirmModal("Bina submit kiye is PYQ exam se bahar nikalna hai?");
      }
      return;
    }

    // Case 3: Exact pichhli screen ko 0ms me top (start point) par restore karo!
    const targetRoute = (st && st.cbtNav && st.route) ? st.route : cbtNavStack[cbtNavIdx];
    if (targetRoute && targetRoute.type !== "overlay") {
      if (prevTop && prevTop.type === "overlay") return;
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
   REAL-TIME AUTO-SYNC (BINA REFRESH KE LIVE DATA UPDATE)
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

  const cur = cbtNavStack && cbtNavStack[cbtNavIdx];
  if (cur && ["personalHistory", "personalReview", "pqExam", "pyqSubject", "pyqFull", "pyqReview", "pyqRead", "pyqStudio", "pyqExam"].includes(cur.type)) {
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
          showToast(`⚡ "${newlyLive.title}" abhi Live ho gaya!`, "success");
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
  if (now - cbtLastFocusSyncMs < 30000) return;
  cbtLastFocusSyncMs = now;
  if (typeof pyqIndexCache !== "undefined" && !pyqViewActive) {
    pyqIndexCache.uid = "";
  }
});

/* =========================================================
   MINIMIZE-PROOF & SAME-PAGE REFRESH MEMORY (localStorage)
   - Android background kill / minimize -> reopen par bhi exact
     wahi page, Upload Studio draft, ya active exam resume hoga!
========================================================= */
const CBT_REFRESH_ROUTE_KEY = "cbt_refresh_route_v2";
const CBT_PYQ_EXAM_SNAP_KEY = "cbt_pyq_exam_snap_v2";
const CBT_PQ_EXAM_SNAP_KEY = "cbt_pq_exam_snap_v2";

function cbtSaveRefreshRoute(route) {
  if (!currentUser || !route || route.type === "overlay") return;
  try {
    const extra = {};
    if (route.type === "pyqFull" && typeof pyqCurrentFullFilter !== "undefined") {
      extra.examFilter = pyqCurrentFullFilter;
    }
    if (route.type === "pyqSubject" && typeof pyqChapterExamTagFilter !== "undefined") {
      extra.examTagFilter = pyqChapterExamTagFilter;
    }
    if (route.type === "historyFolder" && typeof historyGroupTypeFilter !== "undefined") {
      extra.groupTypeFilter = historyGroupTypeFilter;
    }
    if (route.type === "pyqStudio" && typeof pyqStudio !== "undefined" && pyqStudio) {
      extra.studioType = pyqStudio.type;
      extra.subject = pyqStudio.subject;
      extra.editId = pyqStudio.isEdit ? pyqStudio.id : null;
    }
    localStorage.setItem(
      CBT_REFRESH_ROUTE_KEY,
      JSON.stringify({ uid: currentUser.id, route, extra, savedAt: Date.now() })
    );
  } catch (_) {}
}

function cbtReadRefreshRoute() {
  try {
    const raw = localStorage.getItem(CBT_REFRESH_ROUTE_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || !currentUser || obj.uid !== currentUser.id || !obj.route) return null;
    if (obj.savedAt && Date.now() - obj.savedAt > CBT_STATE_TTL_MS) {
      localStorage.removeItem(CBT_REFRESH_ROUTE_KEY);
      return null;
    }
    return obj;
  } catch (_) {
    return null;
  }
}

function cbtClearRefreshState() {
  try {
    localStorage.removeItem(CBT_REFRESH_ROUTE_KEY);
    localStorage.removeItem(CBT_PYQ_EXAM_SNAP_KEY);
    localStorage.removeItem(CBT_PQ_EXAM_SNAP_KEY);
    if (typeof clearPyqStudioDraft === "function") clearPyqStudioDraft();
  } catch (_) {}
}

function cbtSnapshotActivePrivateExams() {
  if (!currentUser) return;
  try {
    if (typeof pyqActiveMeta !== "undefined" && pyqActiveMeta && typeof pyqRun !== "undefined" && pyqRun) {
      const wrongIds =
        pyqRun.isWrongRetry && pyqRun.sections && pyqRun.sections[0]
          ? pyqRun.sections[0].questions.map((q) => q.id)
          : [];
      localStorage.setItem(
        CBT_PYQ_EXAM_SNAP_KEY,
        JSON.stringify({
          uid: currentUser.id,
          savedAt: Date.now(),
          pyqId: pyqActiveMeta.id,
          activeSecIdx: pyqRun.activeSecIdx || 0,
          qIdx: pyqRun.qIdx || 0,
          secIndices: pyqRun.secIndices || {},
          answers: pyqRun.answers || {},
          visited: pyqRun.visited || {},
          marked: pyqRun.marked || {},
          qTimes: pyqRun.qTimes || {},
          startedAt: pyqRun.startedAt,
          durationMin: pyqRun.durationMin,
          screenMode: pyqRun.screenMode === "summary" ? "summary" : "runner",
          isWrongRetry: Boolean(pyqRun.isWrongRetry),
          wrongOnlyIds: wrongIds
        })
      );
    } else {
      localStorage.removeItem(CBT_PYQ_EXAM_SNAP_KEY);
    }

    if (typeof pqActiveQuiz !== "undefined" && pqActiveQuiz && typeof pqRun !== "undefined" && pqRun) {
      localStorage.setItem(
        CBT_PQ_EXAM_SNAP_KEY,
        JSON.stringify({
          uid: currentUser.id,
          savedAt: Date.now(),
          quizId: pqActiveQuiz.id,
          qIdx: pqRun.qIdx || 0,
          answers: pqRun.answers || {},
          visited: pqRun.visited || {},
          marked: pqRun.marked || {},
          qTimes: pqRun.qTimes || {},
          startedAt: pqRun.startedAt,
          screenMode: pqRun.screenMode === "summary" ? "summary" : "runner",
          isReattempt: Boolean(pqRun.isReattempt)
        })
      );
    } else {
      localStorage.removeItem(CBT_PQ_EXAM_SNAP_KEY);
    }

    if (typeof savePyqStudioDraft === "function" && typeof pyqStudio !== "undefined" && pyqStudio && !pyqStudio.isEdit) {
      if (typeof syncPyqStudioFormFields === "function") syncPyqStudioFormFields();
      else savePyqStudioDraft();
    }
  } catch (_) {}
}

function cbtSyncRefreshSnapshotNow() {
  if (!currentUser || cbtIsRestoring) return;
  cbtSnapshotActivePrivateExams();
  let cur = cbtNavStack && cbtNavStack[cbtNavIdx];
  if (!cur || cur.type === "overlay") {
    for (let i = cbtNavIdx - 1; i >= 0; i--) {
      if (cbtNavStack[i] && cbtNavStack[i].type !== "overlay") {
        cur = cbtNavStack[i];
        break;
      }
    }
  }
  if (cur && cur.type !== "overlay") {
    const r = { ...cur };
    if (r.type === "pyqFull" && typeof pyqCurrentFullFilter !== "undefined") {
      r.examFilter = pyqCurrentFullFilter;
    }
    cbtSaveRefreshRoute(r);
  }
}

if (typeof window.cbtNavToRootTab === "function" && !window.cbtNavToRootTab.__cbtRefWrapped) {
  const origRootTab = window.cbtNavToRootTab;
  window.cbtNavToRootTab = function (tab, ...rest) {
    const res = origRootTab.apply(this, [tab, ...rest]);
    cbtSaveRefreshRoute({ type: "tab", tab: tab || "create" });
    cbtSnapshotActivePrivateExams();
    return res;
  };
  window.cbtNavToRootTab.__cbtRefWrapped = true;
}

if (typeof window.cbtNavRecord === "function" && !window.cbtNavRecord.__cbtRefWrapped) {
  const origRecord = window.cbtNavRecord;
  window.cbtNavRecord = function (route, ...rest) {
    const res = origRecord.apply(this, [route, ...rest]);
    if (route && route.type !== "overlay") {
      cbtSaveRefreshRoute(route);
      cbtSnapshotActivePrivateExams();
    }
    return res;
  };
  window.cbtNavRecord.__cbtRefWrapped = true;
}

if (typeof window.cbtRestoreRouteFast === "function" && !window.cbtRestoreRouteFast.__cbtRefWrapped) {
  const origFast = window.cbtRestoreRouteFast;
  window.cbtRestoreRouteFast = function (route, ...rest) {
    const res = origFast.apply(this, [route, ...rest]);
    if (route && route.type !== "overlay") {
      cbtSaveRefreshRoute(route);
      cbtSnapshotActivePrivateExams();
    }
    return res;
  };
  window.cbtRestoreRouteFast.__cbtRefWrapped = true;
}

async function cbtRestoreCustomRefreshRoute(savedObj) {
  if (!savedObj || !savedObj.route) return null;
  const r = savedObj.route;
  const extra = savedObj.extra || {};

  switch (r.type) {
    case "pyqSubject": {
      if (typeof openPyqSubjectView === "function" && r.subject) {
        await openPyqSubjectView(r.subject, true);
        if (extra.examTagFilter && typeof pyqChapterExamTagFilter !== "undefined") {
          pyqChapterExamTagFilter = extra.examTagFilter;
          if (typeof renderPyqSubjectChapterList === "function") renderPyqSubjectChapterList();
        }
        return r;
      }
      return null;
    }

    case "pyqFull": {
      if (typeof openPyqFullMocksView === "function") {
        const ef = extra.examFilter || r.examFilter || "all";
        await openPyqFullMocksView(ef, true);
        return { type: "pyqFull", examFilter: ef };
      }
      return null;
    }

    case "pyqReview": {
      if (typeof openPyqReview === "function" && r.pyqId) {
        await openPyqReview(r.pyqId);
        return r;
      }
      return null;
    }

    case "pyqRead": {
      if (typeof openPyqReadMode === "function" && r.pyqId) {
        await openPyqReadMode(r.pyqId);
        return r;
      }
      return null;
    }

    case "pyqStudio": {
      if (currentUser.role === "admin" && typeof openPyqUploadStudio === "function") {
        await openPyqUploadStudio(
          extra.studioType || r.studioType || "chapter",
          extra.editId || r.editId || null,
          extra.subject || r.presetSubject || null
        );
        return r;
      }
      return null;
    }

    case "pyqExam": {
      if (typeof startPyqExam === "function" && r.pyqId) {
        let snap = null;
        try { snap = JSON.parse(localStorage.getItem(CBT_PYQ_EXAM_SNAP_KEY) || "null"); } catch (_) {}
        const validSnap = snap && snap.uid === currentUser.id && snap.pyqId === r.pyqId;
        const leftSec = validSnap
          ? (snap.durationMin || 20) * 60 - Math.floor((Date.now() - snap.startedAt) / 1000)
          : 0;
        if (validSnap && leftSec > 5) {
          const opts = snap.isWrongRetry && Array.isArray(snap.wrongOnlyIds) && snap.wrongOnlyIds.length
            ? { wrongOnlyIds: snap.wrongOnlyIds }
            : {};
          await startPyqExam(r.pyqId, opts);
          if (typeof pyqActiveMeta !== "undefined" && pyqActiveMeta && typeof pyqRun !== "undefined" && pyqRun && pyqActiveMeta.id === r.pyqId) {
            const maxSec = Math.max(0, pyqRun.sections.length - 1);
            pyqRun.activeSecIdx = Math.max(0, Math.min(snap.activeSecIdx || 0, maxSec));
            const maxQ = Math.max(0, (pyqRun.sections[pyqRun.activeSecIdx].questions.length || 1) - 1);
            pyqRun.qIdx = Math.max(0, Math.min(snap.qIdx || 0, maxQ));
            pyqRun.secIndices = snap.secIndices || {};
            pyqRun.answers = snap.answers || {};
            pyqRun.visited = snap.visited || {};
            pyqRun.marked = snap.marked || {};
            pyqRun.qTimes = snap.qTimes || {};
            pyqRun.startedAt = snap.startedAt || pyqRun.startedAt;
            pyqRun.durationMin = snap.durationMin || pyqRun.durationMin;
            pyqRun.screenMode = snap.screenMode === "summary" ? "summary" : "runner";
            if (typeof renderPyqExamScreen === "function") renderPyqExamScreen();
            return r;
          }
        }
        await startPyqExam(r.pyqId);
        return r;
      }
      return null;
    }

    case "personalHistory": {
      if (typeof openPersonalHistoryView === "function") {
        await openPersonalHistoryView(true);
        return r;
      }
      return null;
    }

    case "personalReview": {
      if (typeof loadPersonalQuizzes === "function" && typeof openPersonalQuizReview === "function" && r.quizId) {
        activeTab = "history";
        document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.tab === "history"));
        await loadPersonalQuizzes(false);
        openPersonalQuizReview(r.quizId);
        return r;
      }
      return null;
    }

    case "pqExam": {
      if (typeof startPersonalExam === "function" && r.quizId) {
        let snap = null;
        try { snap = JSON.parse(localStorage.getItem(CBT_PQ_EXAM_SNAP_KEY) || "null"); } catch (_) {}
        const validSnap = snap && snap.uid === currentUser.id && snap.quizId === r.quizId;
        await startPersonalExam(r.quizId, Boolean(validSnap && snap.isReattempt));
        if (validSnap && typeof pqActiveQuiz !== "undefined" && pqActiveQuiz && typeof pqRun !== "undefined" && pqRun && pqActiveQuiz.id === r.quizId) {
          const leftSec = (pqActiveQuiz.timeMin || 15) * 60 - Math.floor((Date.now() - snap.startedAt) / 1000);
          if (leftSec > 5) {
            const maxQ = Math.max(0, (pqActiveQuiz.questions.length || 1) - 1);
            pqRun.qIdx = Math.max(0, Math.min(snap.qIdx || 0, maxQ));
            pqRun.answers = snap.answers || {};
            pqRun.visited = snap.visited || {};
            pqRun.marked = snap.marked || {};
            pqRun.qTimes = snap.qTimes || {};
            pqRun.startedAt = snap.startedAt || pqRun.startedAt;
            pqRun.screenMode = snap.screenMode === "summary" ? "summary" : "runner";
            if (typeof renderPersonalExamScreen === "function") renderPersonalExamScreen();
          }
        }
        return r;
      }
      return null;
    }

    default:
      return null;
  }
}

function cbtInstallRefreshRestoreHook() {
  if (typeof window.restoreSavedRoute !== "function" || window.restoreSavedRoute.__cbtRefRestoreWrapped) return;
  const baseRestore = window.restoreSavedRoute;
  const enhancedRestore = async function (...args) {
    if (typeof cbtBindAllNavWrappers === "function") cbtBindAllNavWrappers();
    const savedObj = cbtReadRefreshRoute();
    const customTypes = [
      "pyqSubject", "pyqFull", "pyqReview", "pyqRead", "pyqStudio", "pyqExam",
      "personalHistory", "personalReview", "pqExam"
    ];

    if (savedObj && savedObj.route && customTypes.includes(savedObj.route.type)) {
      cbtIsRestoring = true;
      let restoredRoute = null;
      try {
        restoredRoute = await cbtRestoreCustomRefreshRoute(savedObj);
      } catch (err) {
        console.warn("Refresh restore fallback:", err);
      } finally {
        cbtIsRestoring = false;
      }
      if (restoredRoute) {
        cbtResetNavRoot(restoredRoute);
        cbtSaveRefreshRoute(restoredRoute);
        if (typeof cbtScrollTopInstant === "function") cbtScrollTopInstant();
        return;
      }
    }

    if (savedObj && savedObj.route && savedObj.route.type === "historyFolder" && savedObj.extra && savedObj.extra.groupTypeFilter) {
      historyGroupTypeFilter = savedObj.extra.groupTypeFilter;
    }

    await baseRestore.apply(this, args);
    const landed = cbtGetCurrentRenderedRoute();
    cbtSaveRefreshRoute(landed);
  };
  enhancedRestore.__cbtWrapped = true;
  enhancedRestore.__cbtRefRestoreWrapped = true;
  window.restoreSavedRoute = enhancedRestore;
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", cbtInstallRefreshRestoreHook);
} else {
  cbtInstallRefreshRestoreHook();
}

window.addEventListener("pagehide", cbtSyncRefreshSnapshotNow);
window.addEventListener("beforeunload", cbtSyncRefreshSnapshotNow);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) cbtSyncRefreshSnapshotNow();
});
document.addEventListener("click", () => {
  setTimeout(cbtSyncRefreshSnapshotNow, 60);
}, { passive: true });
setInterval(() => {
  if ((typeof pyqRun !== "undefined" && pyqRun) || (typeof pqRun !== "undefined" && pqRun)) {
    cbtSnapshotActivePrivateExams();
  }
}, 3000);

if (typeof auth !== "undefined" && auth && typeof auth.onAuthStateChanged === "function") {
  auth.onAuthStateChanged((fbUser) => {
    if (!fbUser) cbtClearRefreshState();
  });
}

/* =========================================================
   AUTO LATEX-TO-UNICODE MATH CLEANER (OLD + NEW QUESTIONS)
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
