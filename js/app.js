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
   IN-MEMORY CACHE & STATE
========================================================= */
const db = {
  users: [],         // members collection
  subjects: [],      // subjects collection
  setStatuses: {},   // key: subId_authorId -> { subjectId, authorId, status, count }
  sets: {},          // key: subId_authorId -> { subjectId, authorId, status, questions: [] }
  attemptStatuses: {}, // key: subId_userId -> { subjectId, userId, submitted }
  attempts: {}       // key: subId_userId -> { ... }
};

let currentUser = null;
let activeTab = "create";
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
  const eligibleIds = db.users
    .filter((u) => u.id !== currentUser.id)
    .filter((u) => {
      const st = getSetStatus(subId, u.id);
      return st.status === "submitted" && st.count > 0;
    })
    .map((u) => u.id);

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
function saveRoute(routeObj) {
  if (!currentUser) return;
  try { sessionStorage.setItem("cbt_route", JSON.stringify({ ...routeObj, uid: currentUser.id })); } catch (_) {}
}

function getSavedRoute() {
  try { return JSON.parse(sessionStorage.getItem("cbt_route") || "null"); } catch (_) { return null; }
}

function clearSavedRoute() {
  try { sessionStorage.removeItem("cbt_route"); } catch (_) {}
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
        if (getCoreSig() !== oldSig && !builderSubjectId && !examSubjectId && !historySubjectId && !["INPUT", "TEXTAREA", "SELECT"].includes(tag)) {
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
    if (sub) { await openBuilder(r.subId); return; }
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
    if (sub) { await openHistorySubject(r.subId); return; }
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
  activeQuestionId = null;
  setExamChrome(false);
  activeTab = tab;
  saveRoute({ view: "tab", tab });
  builderSubjectId = null;
  examSubjectId = null;
  historySubjectId = null;
  historyInspectUserId = null;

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
    if (activeTab === tab && !builderSubjectId && !examSubjectId && !historySubjectId && getCoreSig() !== oldSig && !["INPUT", "TEXTAREA", "SELECT"].includes(tag)) {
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
   TAB 1: CREATE TEST (SIRF DRAFT TESTS)
========================================================= */
function renderCreateTab() {
  const view = document.getElementById("main-view");
  const isAdmin = currentUser.role === "admin";
  updateLiveNavDot();

  const draftSubjects = db.subjects.filter((s) => s.status === "draft");
  const liveCount = db.subjects.filter((s) => s.status === "live").length;

  const privacyNote = `
    <div class="privacy-banner anim-in">
      <b>Server Privacy Lock On:</b> Test live hone aur Start Time se pehle kisi member ke questions server se kisi aur ko (Admin ko bhi) nahi milte.
    </div>`;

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
    adminForm = `
      <div class="card anim-in">
        <div class="section-title" style="margin-top:0;">+ Create test (Admin)</div>
        <form id="create-subject-form">
          <div class="form-group">
            <label>Subject / Test Heading</label>
            <input type="text" id="sub-title" placeholder="Jaise: Indian Polity - Test 1" required />
          </div>
          <div class="grid-2">
            <div class="form-group">
              <label>Questions per Member</label>
              <input type="number" id="sub-qcount" value="25" min="1" max="100" required />
            </div>
            <div class="form-group">
              <label>Total Exam Time (Min)</label>
              <input type="number" id="sub-time" value="60" min="1" max="300" required />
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
              <label>Exam Date </label>
              <input type="date" id="sub-exam-date" value="${todayStr}" required />
            </div>
            <div class="form-group">
              <label>Test Start Time Lock (Optional)</label>
              <input type="datetime-local" id="sub-start-time" />
            </div>
          </div>
          <button type="submit" class="btn btn-primary btn-full">Create Subject</button>
        </form>
      </div>`;
  }

  const listHtml = draftSubjects.length
    ? draftSubjects
        .slice()
        .reverse()
        .map((sub) => {
          const mySt = getSetStatus(sub.id, currentUser.id);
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

          const scheduleText = sub.startTimeMs
            ? `<span>Start Lock: ${new Date(sub.startTimeMs).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}</span>`
            : "";

          const dateStr = formatExamDate(sub);

          return `
            <div class="card anim-in">
              <div class="card-header">
                <div>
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
    : `<div class="card muted anim-in">Abhi koi Draft subject nahi hai. New tests <b>Live Test</b> tab me aur complete tests <b>History</b> me milenge.</div>`;

  view.innerHTML = privacyNote + liveNotice + adminForm + `<div class="section-title">Draft Subjects (Question Entry)</div>` + listHtml;

  const form = document.getElementById("create-subject-form");
  if (form) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const startVal = document.getElementById("sub-start-time").value;
      const subId = uid("sub");
      const subObj = {
        title: document.getElementById("sub-title").value.trim(),
        targetQ: parseInt(document.getElementById("sub-qcount").value, 10),
        timeMin: parseInt(document.getElementById("sub-time").value, 10),
        marksPerQ: parseFloat(document.getElementById("sub-marks").value),
        negMark: parseFloat(document.getElementById("sub-neg").value),
        examDate: document.getElementById("sub-exam-date").value || "",
        startTimeMs: startVal ? new Date(startVal).getTime() : 0,
        status: "draft",
        createdAt: Date.now()
      };

      setLoading(true, "Creating subject...");
      try {
        await fs.collection("subjects").doc(subId).set(subObj);
        await loadCoreData();
        haptic(15);
        showToast("Naya subject create ho gaya!", "success");
        renderCreateTab();
      } catch (err) {
        showToast("Subject create nahi ho paya.", "warn");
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
    const readyUsers = db.users.filter((u) => getSetStatus(subId, u.id).status === "submitted");
    if (readyUsers.length < 2) {
      showToast("Kam se kam 2 members ka set 'Final Ready' hona chahiye", "warn");
      return;
    }
  }

  setLoading(true, "Updating test status...");
  try {
    await fs.collection("subjects").doc(subId).update({ status: newStatus });
    haptic(18);
    if (newStatus === "live") {
      showToast("Test Live ho gaya!", "success");
      await switchTab("live");
    } else if (newStatus === "completed") {
      showToast("Test Complete! Ab ye sirf History me rahega.", "success");
      await switchTab("history");
    } else {
      showToast("Test wapas Draft me aa gaya");
      await switchTab("create");
    }
  } catch (err) {
    showToast("Status update fail ho gaya.", "warn");
    setLoading(false);
  }
}

async function deleteSubject(subId) {
  if (!confirm("Ye subject aur iske saare questions permanently delete karne hain?")) return;

  setLoading(true, "Deleting subject...");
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
    showToast("Subject delete ho gaya");
    await switchTab(activeTab);
  } catch (err) {
    console.error(err);
    showToast("Delete fail ho gaya.", "warn");
    setLoading(false);
  }
}

/* =========================================================
   PRIVATE QUESTION BUILDER (AUTO-GROW + BULK PASTE + TRICK)
========================================================= */
async function openBuilder(subId) {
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
    : `<div class="card muted">Abhi koi question add nahi kiya hai. Upar se pehla question banao ya Bulk Paste se ek saath daalo.</div>`;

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
          <h3>${esc(sub.title)}</h3>
          <p class="muted">Sirf tumhe apna question dikh raha hai — baaki sab ke liye locked hai.</p>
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
                  <input type="text" id="q-topic" placeholder="Jaise: Polity / Maths" value="${editQ && editQ.topic ? esc(editQ.topic) : ""}" />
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
function getEligibleSetsForUser(subId, userId) {
  return db.users
    .filter((u) => u.id !== userId)
    .map((u) => ({ user: u, set: db.sets[`${subId}_${u.id}`] }))
    .filter((item) => item.set && item.set.status === "submitted" && item.set.questions.length > 0);
}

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
      <div class="card muted anim-in">  Abhi koi Live Test active nahi hai.</div>`;
    return;
  }

  let hasLockedCountdown = false;

  document.getElementById("main-view").innerHTML =
    `<div class="section-title" style="margin-top:0;">Live Exams</div>` +
    liveSubs
      .map((sub) => {
        const eligibleStatuses = db.users
          .filter((u) => u.id !== currentUser.id)
          .map((u) => getSetStatus(sub.id, u.id))
          .filter((st) => st.status === "submitted" && st.count > 0);

        const totalQs = eligibleStatuses.reduce((sum, x) => sum + x.count, 0);
        const isSubmitted = hasSubmittedStatus(sub.id, currentUser.id);
        const timeLocked = isSubjectTimeLocked(sub);
        if (timeLocked) hasLockedCountdown = true;

        const submittedCount = db.users.filter((u) => hasSubmittedStatus(sub.id, u.id)).length;

        let actionHtml = "";
        if (isSubmitted) {
          actionHtml = `<button class="btn btn-primary btn-full" onclick="jumpToMyResult('${sub.id}')">Apna Result & Ranking Dekho</button>`;
        } else if (timeLocked) {
          const left = Math.ceil((sub.startTimeMs - Date.now()) / 1000);
          actionHtml = `<button class="btn btn-outline btn-full" disabled>Server Locked • Starts in <span data-unlock="${sub.id}">${formatClock(left)}</span></button>`;
        } else if (totalQs === 0) {
          actionHtml = `<span class="muted">Baaki Member ke sets ready nahi hain.</span>`;
        } else {
          actionHtml = `<button class="btn btn-success btn-lg btn-full" onclick="startOrResumeExam('${sub.id}')">Enter Exam &rarr;</button>`;
        }

        const adminControls = isAdmin
          ? `<div class="btn-row" style="margin-top:12px;padding-top:12px;border-top:1px dashed var(--border);">
               <button class="btn btn-sm btn-outline" onclick="changeSubjectStatus('${sub.id}', 'completed')"> <b>Complete Test</b></button>
               <button class="btn btn-sm btn-warn" onclick="changeSubjectStatus('${sub.id}', 'draft')">Wapas Draft</button>
             </div>`
          : "";

        return `
          <div class="card anim-in">
            <div class="card-header">
              <div>
                <h3>${esc(sub.title)}</h3>
                <div class="meta-row">
                  <span>Sets: ${eligibleStatuses.length}</span>
                  <span>Qs: ${totalQs}</span>
                  <span>Time: ${sub.timeMin}m</span>
                  <span>+${sub.marksPerQ} / -${sub.negMark}</span>
                  <span>Submitted: ${submittedCount}/${db.users.length}</span>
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
        <div class="exam-sub-name">${esc(sub.title)}</div>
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
      : `<div class="friend-strip">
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
         </div>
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
              <span class="muted" style="margin-left:8px;font-size:12px;">By ${esc(activeAuthor.name)}</span>
            </div>
            <button class="mark-toggle ${isMarked ? "active" : ""}" onclick="toggleMarkReview('${activeQ.id}')">
              ${isMarked ? "★ Starred" : "☆ Star Lagao"}
            </button>
          </div>

          <div class="q-text">${esc(activeQ.text)}</div>
          ${optsHtml}
          <div class="tap-hint">Tip: Active dost ke naam par dobara tap karke saare questions number-wise khol sakte ho.</div>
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

  // Agar user pehle se isi dost ke set par hai aur dobara tap karta hai -> Number-wise Question Grid kholo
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
                <span class="muted" style="font-size:12px;"><b>${esc(item.authorName)}</b> • Q${item.qIndex + 1} ${isStar ? "★" : ""}</span>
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
  const viewAuthorId = targetAuthorId || examAuthorId;
  const curObj = sets.find((x) => x.user.id === viewAuthorId) || sets[0];
  const c = getExamCounts(sub.id, currentUser.id);

  // Set-specific counts
  let setAns = 0, setSkip = 0, setStar = 0, setNotVis = 0;
  curObj.set.questions.forEach((q) => {
    const hasAns = Boolean(attempt.answers[q.id]);
    const isVis = Boolean(attempt.visited[q.id]);
    if (hasAns) setAns++;
    else if (isVis) setSkip++;
    else setNotVis++;
    if (attempt.marked[q.id]) setStar++;
  });

  const friendSwitcherTabs = sets
    .map(({ user, set }) => {
      const done = set.questions.filter((q) => attempt.answers[q.id]).length;
      const isSel = user.id === curObj.user.id;
      return `<button class="filter-pill ${isSel ? "active" : ""}" onclick="openPaletteDrawer('${user.id}')">${esc(user.name.split(" ")[0])} (${done}/${set.questions.length})</button>`;
    })
    .join("");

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
        <h3>${esc(curObj.user.name)} — Question Map</h3>
        <div class="muted" style="font-size:12px;">Kisi bhi number par tap karke seedha us question par jao</div>
      </div>
      <button class="icon-btn" onclick="closePaletteDrawer()">&times;</button>
    </div>

    <div class="drawer-friend-tabs">${friendSwitcherTabs}</div>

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
  const c = getExamCounts(sub.id, currentUser.id);

  const tableRows = sets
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
    .join("");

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

        <div class="card anim-in">
          <div class="section-title" style="margin-top:0;">Member-wise Status (Tap Karke Question Map Kholo)</div>
          <table class="summary-table">
            <thead><tr><th>Name</th><th>Total</th><th>Done</th><th>Skip</th><th>★ Star</th></tr></thead>
            <tbody>${tableRows}</tbody>
          </table>
        </div>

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
   TAB 3: HISTORY (RANKING + FRIEND-WISE DYNAMIC DATA)
========================================================= */
function renderHistoryTab() {
  const subs = db.subjects.filter((s) => s.status !== "draft");
  if (!subs.length) {
    document.getElementById("main-view").innerHTML = `
      <div class="card muted anim-in">Abhi koi test history me nahi hai. Live ya completed tests yahan milenge.</div>`;
    return;
  }

  document.getElementById("main-view").innerHTML =
    `<div class="section-title" style="margin-top:0;">Test History</div>` +
    subs
      .slice()
      .reverse()
      .map((sub) => {
        const subCount = db.users.filter((u) => hasSubmittedStatus(sub.id, u.id)).length;
        const dateStr = formatExamDate(sub);
        return `
          <div class="card card-interactive anim-in" onclick="openHistorySubject('${sub.id}')">
            <div class="card-header" style="margin-bottom:4px;">
              <h3>${esc(sub.title)}</h3>
              <span class="badge badge-${sub.status}">${sub.status}</span>
            </div>
            <div class="meta-row" style="margin:0;">
              ${dateStr ? `<span>📅 ${esc(dateStr)}</span>` : ""}
              <span>Submitted: ${subCount}/${db.users.length} Members</span>
              <span>+${sub.marksPerQ} / -${sub.negMark}</span>
            </div>
          </div>`;
      })
      .join("");
}

async function openHistorySubject(subId) {
  haptic(10);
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
  const dateStr = formatExamDate(sub);

  if (!canView) {
    document.getElementById("main-view").innerHTML = `
      <button class="btn btn-sm btn-outline" style="margin-bottom:12px;" onclick="switchTab('history')">&larr; Back</button>
      <div class="card anim-in">
        <h3>Answer Key Server Locked Hai</h3>
        <p class="muted" style="margin-top:6px;">Security ke liye pehle <b>Live Test</b> me apna exam submit karo. Submit hote hi sabhi Member ka ranking aur answer sheet unlock ho jayega.</p>
      </div>`;
    return;
  }

  const submittedList = db.users
    .map((u) => ({ user: u, attempt: getAttempt(sub.id, u.id) }))
    .filter((x) => x.attempt && x.attempt.submittedAt)
    .sort((a, b) => b.attempt.result.marks - a.attempt.result.marks);

  const pending = db.users.filter((u) => {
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

  document.getElementById("main-view").innerHTML = `
    <button class="btn btn-sm btn-outline" style="margin-bottom:12px;" onclick="switchTab('history')">&larr; Back</button>
    <div class="card anim-in">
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
  window.scrollTo({ top: 0, behavior: "smooth" });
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
  saveRoute({ view: "historyReview", tab: "history", subId: historySubjectId, userId: historyInspectUserId, authorFilter: historyAuthorFilter, statusFilter: historyStatusFilter });

  let activeStats = {
    scopeLabel: "Overall (Sabhi Sets ka Data)",
    totalQ: r.totalQ,
    attempted: r.attempted,
    correct: r.correct,
    wrong: r.wrong,
    skipped: r.skipped,
    marks: r.marks,
    maxMarks: r.maxMarks,
    percent: r.percent
  };

  if (historyAuthorFilter !== "all") {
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

  const topAuthorTabs = [
    `<button class="filter-pill ${historyAuthorFilter === "all" ? "active" : ""}" onclick="selectHistoryAuthor('all')">Overall (${r.totalQ})</button>`,
    ...r.byAuthor.map(
      (b) =>
        `<button class="filter-pill ${historyAuthorFilter === b.authorId ? "active" : ""}" onclick="selectHistoryAuthor('${b.authorId}')">${esc(b.authorName.split(" ")[0])} (${b.correct}/${b.total})</button>`
    )
  ].join("");

  const sets = getEligibleSetsForUser(sub.id, targetUser.id);
  const markedMap = attempt.marked || {};
  let scopeStarred = 0;
  sets.forEach(({ user: author, set }) => {
    if (historyAuthorFilter !== "all" && historyAuthorFilter !== author.id) return;
    set.questions.forEach((q) => {
      if (markedMap[q.id]) scopeStarred++;
    });
  });

  const breakdownHtml = r.byAuthor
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
    .join("");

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
    if (historyAuthorFilter !== "all" && historyAuthorFilter !== author.id) return;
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

      // Kitne eligible members ne ye question sahi kiya & Group Avg Time
      const eligibleSolvers = allSubmittedUsers.filter((x) => x.user.id !== author.id);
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
          <span class="q-meta-pill pill-author">✍️ Set by <b>${esc(author.name.split(" ")[0])}</b></span>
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
          const tag = k === chosen ? " <b></b>" : k === q.correct && !chosen ? " <b></b>" : "";
          return `<div class="${cls}" style="cursor:default;"><span class="opt-key">${k}</span><span class="opt-text">${esc(q.options[k])}${tag}</span></div>`;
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
      <button class="btn btn-sm btn-outline" onclick="openHistorySubject('${sub.id}')">&larr; Back</button>
      ${historyAuthorFilter !== "all" ? `<button class="btn btn-sm btn-primary" onclick="selectHistoryAuthor('all')">Overall Data</button>` : ""}
    </div>

    <div class="result-switcher">${topAuthorTabs}</div>

    <div class="card hero-result-card anim-in">
      <div class="hero-top">
        <div>
          <h3 style="font-size:18px;">${esc(targetUser.name)}</h3>
          <div class="hero-sub">${esc(sub.title)}${dateStr ? ` • 📅 ${esc(dateStr)}` : ""}</div>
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

    <div class="section-title"><span>Member-wise Breakdown</span></div>
    ${breakdownHtml}

    <div class="section-title">Question-by-Question Review</div>
    <div class="filter-bar">${statusPills}</div>
    ${qCards.length ? qCards.join("") : `<div class="card muted anim-in">Is filter me koi question nahi hai.</div>`}
  `;
}

// Start App
bootApp();
