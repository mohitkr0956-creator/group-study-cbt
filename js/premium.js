/* =========================================================
   PREMIUM MODULE: BULK PARSER, PERSONAL STATS,
   MISTAKE & STAR VAULT + MINI REVISION QUIZ
========================================================= */

let statsLoadedForUid = null;
let statsScopeFilter = "all";     // 'all' | 'pyq_subject' | 'pyq_full' | 'group'
let vaultSourceFilter = "";       // Resolve to the first available source at first paint.
let vaultCategoryFilter = "all";  // 'all' | 'Group Test' | 'Polity' | 'NTPC' | ...
let vaultFilter = "all";          // 'all' | 'due' | 'wrong' | 'starred' | 'skipped' | 'box1'..'box4'
let vaultSubjectFilter = "all";   // 'all' | specific test/chapter key

// Mini Revision & Re-Attempt Quiz State (Local practice only, cloud data untouched)
let revQuizActive = false;
let revQuizItems = [];
let revQuizIdx = 0;
let revQuizAnswers = {};
let revQuizFinished = false;
let revQuizStreakCredited = false;
let revQuizMeta = { title: "Revision Practice", backToSubId: null };
let revFlashMode = false;
let revFlashFlipped = false;
let revFlashFlippedMap = {};

// Leitner Box Spaced Repetition Constants (100% Firebase Cloud Sync via personal/{uid}/sync/state)
// Strict Time-Lock (1d -> 3d -> 7d -> 14d) + Midnight Calendar Unlock + Zero-Penalty Missed-Day Grace
const CBT_LEITNER_DAYS = { 1: 1, 2: 3, 3: 7, 4: 14 };
const CBT_DAY_MS = 24 * 60 * 60 * 1000;

function cbtLeitnerStartOfDayMs(ts = Date.now(), addDays = 0) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  if (addDays) d.setDate(d.getDate() + addDays);
  return d.getTime();
}

function cbtLeitnerKey() {
  return currentUser ? `cbt_leitner_v1_${currentUser.id}` : "";
}

function cbtLeitnerLoadMap() {
  if (!currentUser) return {};
  if (typeof cbtCloudSyncGet === "function") {
    const syncData = cbtCloudSyncGet();
    return syncData && syncData.leitner && typeof syncData.leitner === "object" ? syncData.leitner : {};
  }
  return {};
}

function cbtLeitnerSaveMap(map, immediate = false) {
  if (!currentUser) return;
  if (typeof cbtCloudSyncSave === "function") {
    cbtCloudSyncSave({ leitner: map || {} }, Boolean(immediate));
  }
}

function cbtLeitnerGetState(uidKey, mapRef = null, nowMs = Date.now()) {
  const map = mapRef || cbtLeitnerLoadMap();
  const entry = map[uidKey];
  if (!entry || !entry.box) {
    return { box: 1, nextDue: 0, isDue: true, isLocked: false, isMastered: false, daysLeft: 0, overdueDays: 0 };
  }
  const box = Math.max(1, Math.min(4, Number(entry.box) || 1));
  const nextDue = Number(entry.nextDue) || 0;
  const todayStart = cbtLeitnerStartOfDayMs(nowMs, 0);
  const dueDayStart = nextDue > 0 ? cbtLeitnerStartOfDayMs(nextDue, 0) : 0;
  // P1-22 Fix: Respect minimum 6-hour cooldown past midnight (e.g., 11:55 PM revision won't unlock 5 mins later!)
  const isDue = nextDue <= nowMs;
  const daysLeft = isDue ? 0 : Math.max(1, Math.round((dueDayStart - todayStart) / CBT_DAY_MS));
  const overdueDays = isDue && dueDayStart > 0 && todayStart > dueDayStart
    ? Math.floor((todayStart - dueDayStart) / CBT_DAY_MS)
    : 0;
  return {
    box,
    nextDue,
    isDue,
    isLocked: !isDue,
    isMastered: box >= 4 && !isDue,
    daysLeft,
    overdueDays
  };
}

function cbtLeitnerRecordOutcome(uidKey, isCorrect, nowMs = Date.now()) {
  if (!currentUser || !uidKey) return false;
  const map = cbtLeitnerLoadMap();
  const curState = cbtLeitnerGetState(uidKey, map, nowMs);
  // STRICT LOCK: Locked cards CANNOT be promoted early on the same day!
  if (!curState.isDue) return false;

  const prevBox = curState.box;
  if (!isCorrect) {
    // P1-22 Fix: Failed card resets to Box 1 and stays UNLOCKED (nextDue: 0) for same-day re-drill!
    map[uidKey] = {
      box: 1,
      lastAt: nowMs,
      nextDue: 0
    };
    cbtLeitnerSaveMap(map);
    return true;
  }

  const nextBox = Math.min(4, prevBox + 1);
  const waitDays = CBT_LEITNER_DAYS[nextBox] || 1;
  // Calendar midnight unlock with minimum 6-hour gap so late-night (11:55 PM) revisions don't unlock in 5 minutes
  const calUnlockMs = cbtLeitnerStartOfDayMs(nowMs, waitDays);
  const minGapMs = nowMs + 6 * 60 * 60 * 1000;
  const nextDueMs = Math.max(calUnlockMs, minGapMs);

  map[uidKey] = {
    box: nextBox,
    lastAt: nowMs,
    nextDue: nextDueMs
  };
  cbtLeitnerSaveMap(map);
  return true;
}

function cbtLeitnerDaysLabel(days) {
  if (days <= 0) return "Today";
  if (days === 1) return "Tomorrow (1d)";
  return `in ${days} days`;
}

function cbtLeitnerFormatBadgeHtml(st) {
  if (!st) return "";
  if (st.isMastered) {
    return `<span class="badge badge-live">✅ Box 4 • 🔒 ${st.daysLeft}d</span>`;
  }
  if (st.isDue) {
    const lateTag = st.overdueDays > 0 ? ` • +${st.overdueDays}d` : "";
    return `<span class="badge" style="background:var(--primary-soft);color:var(--primary);">🔓 Box ${st.box} • Due${lateTag}</span>`;
  }
  return `<span class="badge badge-completed">🔒 Box ${st.box} • ${st.daysLeft === 1 ? "1d" : `${st.daysLeft}d`}</span>`;
}

/* =========================================================
   1. SMART BULK QUESTION PARSER (10-25 Qs EK SAATH)
========================================================= */
function openBulkParserModal() {
  if (!builderSubjectId) return;
  const sub = db.subjects.find((s) => s.id === builderSubjectId);
  if (!sub || sub.status !== "draft") return;

  openModal(
    "Bulk Question Paste (Smart Parser)",
    `<p class="muted" style="margin-bottom:10px;">Paste 10–25 questions at once from PDFs, chats, or notes. The app automatically separates questions, options (A–D), answers, and notes.</p>
     <div class="bulk-format-hint">
       <b>Format Example:</b><br/>
       1. When did the Constitution of India come into effect?<br/>
       A) 15 Aug 1947 &nbsp; B) 26 Jan 1950<br/>
       C) 26 Nov 1949 &nbsp; D) 2 Oct 1950<br/>
       Ans: B<br/>
       Exp: It came into full effect on 26 January 1950.
     </div>
     <div class="form-group" style="margin-top:10px;">
       <label>Common Topic Tag (Optional — applies to all pasted Qs)</label>
       <input type="text" id="bulk-topic-in" placeholder="e.g., Polity / Static GK / Maths" />
     </div>
     <div class="form-group">
       <label>Paste Questions Here</label>
       <textarea id="bulk-raw-text" style="min-height:170px;line-height:1.45;" placeholder="Paste your questions here..."></textarea>
     </div>
     <div id="bulk-preview-area" style="margin-bottom:10px;"></div>
     <div class="btn-row">
       <button type="button" class="btn btn-outline" onclick="previewBulkQuestions()">Preview</button>
       <button type="button" class="btn btn-purple" style="flex:1;" onclick="saveBulkQuestions()">Parse &amp; Save All</button>
     </div>`
  );
}

function parseBulkText(rawText, defaultTopic = "") {
  const cleaned = String(rawText || "")
    .replace(/\r\n/g, "\n")
    .replace(/\u00a0/g, " ")
    .trim();

  if (!cleaned) return { valid: [], errors: ["Please paste question text first."] };

  // Split blocks by question start: "1.", "1)", "Q1.", "Q.1", "Q:", "प्रश्न 1"
  const lines = cleaned.split("\n");
  const blocks = [];
  let currentBlock = [];

  const qStartRegex = /^(?:Q(?:uestion)?\s*\.?\s*\d*[\.\)\:\-]|प्रश्न\s*\d*[\.\)\:\-]|\d+[\.\)])\s+/i;

  lines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) {
      if (currentBlock.length) currentBlock.push("");
      return;
    }
    if (qStartRegex.test(trimmed) && currentBlock.length > 0) {
      blocks.push(currentBlock.join("\n"));
      currentBlock = [trimmed];
    } else {
      currentBlock.push(trimmed);
    }
  });
  if (currentBlock.length) blocks.push(currentBlock.join("\n"));

  const valid = [];
  const errors = [];

  blocks.forEach((blk, bIdx) => {
    // Extract Answer line
    let correct = "", answerLines = 0;
    let explanation = "";
    const bodyLines = [];

    blk.split("\n").forEach((l) => {
      const t = l.trim();
      if (!t) return;

      if (/^(?:Ans(?:wer)?|Correct(?:\s*Option)?|उत्तर|सही\s*उत्तर)\s*[:.\-)]/i.test(t)) {
        correct = ++answerLines === 1 ? cbtAnswer(t) : "";
        return;
      }

      const expMatch = t.match(/^(?:Exp(?:lanation)?|Sol(?:ution)?|Trick|Note|व्याख्या|हल)\s*[:\-\.]\s*(.+)/i);
      if (expMatch) {
        explanation = expMatch[1].trim();
        return;
      }

      bodyLines.push(t);
    });

    const fullBody = bodyLines.join("\n");

    // Extract Options A, B, C, D (supports both newline and same-line options)
    const optRegex = /(?:^|\n|\s{2,})\(?([A-Da-d])[\)\.\:]\s+/g;
    const matches = [];
    let m;
    while ((m = optRegex.exec(fullBody)) !== null) {
      matches.push({ key: m[1].toUpperCase(), index: m.index, fullMatchLen: m[0].length });
    }

    if (matches.length < 4) {
      errors.push(`Block #${bIdx + 1}: Could not find all 4 options (A, B, C, D).`);
      return;
    }

    // Use the last 4 option markers in case question text had (a) or (b)
    const optMarkers = matches.slice(-4);
    const qTextRaw = fullBody.slice(0, optMarkers[0].index).replace(qStartRegex, "").trim();

    const options = { A: "", B: "", C: "", D: "" };
    for (let i = 0; i < 4; i++) {
      const start = optMarkers[i].index + optMarkers[i].fullMatchLen;
      const end = i < 3 ? optMarkers[i + 1].index : fullBody.length;
      options[optMarkers[i].key] = fullBody.slice(start, end).trim();
    }

    if (!qTextRaw || !options.A || !options.B || !options.C || !options.D) {
      errors.push(`Block #${bIdx + 1}: Question or one of the options is empty.`);
      return;
    }

    if (!["A", "B", "C", "D"].includes(correct)) {
      errors.push(`Block #${bIdx + 1} ("${qTextRaw.slice(0, 28)}..."): Missing 'Ans: A/B/C/D'.`);
      return;
    }

    const qObj = {
      id: uid("q"),
      text: qTextRaw,
      options,
      correct
    };
    if (defaultTopic) qObj.topic = defaultTopic;
    if (explanation) qObj.explanation = explanation;

    try { cbtQuestion(qObj); } catch (e) { errors.push("Block " + (bIdx+1) + " · " + e.message); return; }
    if (valid.some(q => cbtComparable(q.text) === cbtComparable(qObj.text))) showToast("Repeated question text. Review both variants.", "warn");
    valid.push(qObj);
  });

  return { valid, errors };
}

function previewBulkQuestions() {
  const raw = document.getElementById("bulk-raw-text").value;
  const topic = document.getElementById("bulk-topic-in").value.trim();
  const box = document.getElementById("bulk-preview-area");
  const { valid, errors } = parseBulkText(raw, topic);

  let html = "";
  if (valid.length) {
    html += `<div class="chip ready" style="display:block;margin-bottom:8px;">✓ ${valid.length} Questions Ready To Save</div>`;
    html += `<div class="bulk-preview-list">` +
      valid.slice(0, 8).map((q, i) => `
        <div class="bulk-preview-item">
          <div><b>Q${i + 1}.</b> ${gsMathText(q.text)}</div>
          <div class="muted" style="font-size:11.5px;margin-top:3px;">
            A: ${gsMathText(q.options.A)} | B: ${gsMathText(q.options.B)} | C: ${gsMathText(q.options.C)} | D: ${gsMathText(q.options.D)} • <b style="color:var(--success);">Ans: ${q.correct}</b>
          </div>
        </div>`).join("") +
      (valid.length > 8 ? `<div class="muted" style="font-size:11.5px;text-align:center;padding:4px;">+ ${valid.length - 8} more questions ready</div>` : "") +
      `</div>`;
  }
  if (errors.length) {
    html += `<div class="bulk-error-box"><b>⚠️ ${errors.length} Issues Found:</b><br/>${errors.slice(0, 5).map(esc).join("<br/>")}</div>`;
  }
  if (box) box.innerHTML = html;
}

async function saveBulkQuestions() {
  const raw = document.getElementById("bulk-raw-text").value;
  const topic = document.getElementById("bulk-topic-in").value.trim();
  const { valid, errors } = parseBulkText(raw, topic);

  if (!valid.length) {
    previewBulkQuestions();
    showToast("No valid questions parsed. Please check the format.", "warn");
    return;
  }

  if (errors.length && !confirm(`${valid.length} questions parsed cleanly and ${errors.length} have errors. Save the ${valid.length} valid questions?`)) {
    previewBulkQuestions();
    return;
  }

  const mySet = getSet(builderSubjectId, currentUser.id);
  const prevQs = mySet.questions.slice();
  valid.forEach((q) => mySet.questions.push(q));

  setLoading(true, `Saving ${valid.length} questions...`);
  try {
    await saveMySetToCloud(builderSubjectId);
    closeModal();
    haptic(18);
    showToast(`${valid.length} questions saved at once!`, "success");
    renderBuilderView();
  } catch (err) {
    mySet.questions = prevQs;
    console.error(err);
    showToast("Bulk save failed. Please check your internet.", "warn");
  } finally {
    setLoading(false);
  }
}

/* =========================================================
   2. MY STATS TAB: UNIFIED PYQ + FULL MOCKS + GROUP ANALYSIS & VAULT
   - Includes: PYQ Subject Chapters, PYQ Full Mocks, Group & Admin Tests
   - Strictly excludes Personal Self-Quiz
   - Integrated Interactive Leitner Box (Box 1-4) + Zero Extra Writes
========================================================= */
let statsPyqBanksPending = 0;
let statsPyqBanksPromise = null;

// One owner-scoped queue for Stats, Vault and review hydration.
let statsBankOwner = "", statsBankStates = new Map(), statsJobs = new Map();
let statsRenderJob = null, statsPrimaryJob = null, statsBankBusy = 0;
const statsBankQueue = [];
function cbtBankScope() {
  const scope = JSON.stringify([currentUser?.id,cbtEpoch]);
  if (statsBankOwner !== scope) {
    statsBankOwner=scope;
    statsBankStates.clear();
    statsJobs.clear();
    statsPyqBanksPending=0;
    statsPyqBanksPromise=null;
  }
  return scope;
}
function cbtBankStamp(id) {
  const meta=gsMeta57(id);
  const a=pyqIndexCache.attempts?.[id];
  return JSON.stringify([meta?.updatedAt,meta?.revision,!!meta,a?.lastAttempt?.submittedAt,a?.attemptCount]);
}
function cbtAttemptedBanks() {
  if (pyqIndexCache.uid!==currentUser?.id) return [];
  return [...new Set(gsActiveAttempts().filter(a=>a?.pyqId && a.lastAttempt?.result).map(a=>a.pyqId))];
}
function cbtBankState(id) {
  cbtBankScope();
  const s=statsBankStates.get(id);
  if(pyqIndexCache.attempts?.[id]?._idConflict)return "unavailable";
  if(s?.stamp===cbtBankStamp(id) && s.status==="loading") return "loading";
  const meta=gsMeta57(id);
  if(s?.stamp===cbtBankStamp(id) && ["failed","unavailable"].includes(s.status) &&
      (!s.source || !pyqBankCache[id] || s.source===pyqBankCache[id]))return s.status;
  if(!meta)return "unavailable";
  if(s?.manual&&s.status==="idle")return "idle";
  if (pyqBankCache[id]?.length && !(Number(meta?.updatedAt)>Number(pyqBankCacheMetaTs[id]||0))){
    if(s?.source!==pyqBankCache[id]||s.stamp!==cbtBankStamp(id)){
      const rows=pyqBankCache[id], v=cbtVerifyBankRows(rows,pyqIndexCache.attempts[id]);
      const reason=cbtBankEvidence.get(rows)||v.reason;
      statsBankStates.set(id,{source:rows,rows:v.questions,reason,stamp:cbtBankStamp(id),status:reason?"unavailable":"ready"});
    }
    return statsBankStates.get(id).status;
  }
  return s?.stamp===cbtBankStamp(id) && s.status!=="ready" ? s.status : "idle";
}
function cbtGetMissingAttemptedPyqBankIds() {
  return cbtAttemptedBanks().filter(id=>cbtBankState(id)==="idle");
}
function cbtBankSummary() {
  const sum={loading:0,ready:0,unavailable:0,failed:0,idle:0};
  for(const id of cbtAttemptedBanks()) sum[cbtBankState(id)]++;
  statsPyqBanksPending=sum.loading;
  return sum;
}
// Resolve by stored IDs only. Labels are for display and never for matching.
function cbtReadFault(e){
  const code=String(e?.code||"").split("/").pop();
  if(["permission-denied","unauthenticated"].includes(code))return "permission";
  return ["unavailable","deadline-exceeded","network-request-failed","aborted"].includes(code)?"offline":"failed";
}
function cbtVerifyBankRows(rows,a){
  if(!Array.isArray(rows))return {reason:'malformed'};
  if(!rows.length)return {reason:'empty'};
  const last=a?.lastAttempt, expected=Number(last?.result?.totalQ);
  if(expected>0 && rows.length!==expected)return {reason:'identity'};
  const ids=new Set(),questions=[];
  for(const item of rows){
    if(!item?.id||ids.has(String(item.id)))return {reason:'malformed'};
    try{
      const q=gsQuestion(item);
      if(ids.has(q.id)||String(item.id)!==q.id)return {reason:'malformed'};
      ids.add(q.id);questions.push(q);
    }catch(_){return {reason:'malformed'};}
  }
  if(last){
    if(last.answerKey && (Object.keys(last.answerKey).length!==ids.size || Object.keys(last.answerKey).some(k=>!ids.has(k))))return {reason:'identity'};
    for(const map of [last.answers,last.marked,last.qTimes]){
      if(Object.keys(map||{}).some(k=>!ids.has(k)))return {reason:'identity'};
    }
    if(last.questionIds && (last.questionIds.length!==ids.size || last.questionIds.some(k=>!ids.has(k))))return {reason:'identity'};
    if(last.answerKey && questions.some(q=>last.answerKey[q.id]!==q.correct))return {reason:'identity'};
    if(last.result?.attempted!=null && Number(last.result.attempted)!==Object.values(last.answers||{}).filter(Boolean).length)return {reason:'identity'};
    if(last.result?.correct!=null && Number(last.result.correct)!==questions.filter(q=>last.answers?.[q.id]===q.correct).length)return {reason:'identity'};
  }
  return {questions};
}
function cbtHistoricalRows(id){
  const a=pyqIndexCache.attempts?.[id],last=a?.lastAttempt;
  // U06 normally saves only picks. Never substitute an active exam pack or another chapter.
  if(pyqIndexCache.uid!==currentUser?.id || a?.pyqId!==id || a._idConflict ||
     !last?.submittedAt || !last.result?.totalQ || !Array.isArray(last.questions))return [];
  return cbtVerifyBankRows(last.questions,a).questions||[];
}
function cbtVaultRows(id){
  if(!currentUser||pyqIndexCache.uid!==currentUser.id)return [];
  if(cbtBankState(id)!=="ready")return cbtHistoricalRows(id);
  const state=statsBankStates.get(id);
  if(state?.source===pyqBankCache[id]&&state.rows)return state.rows;
  return cbtVerifyBankRows(pyqBankCache[id],pyqIndexCache.attempts[id]).questions||[];
}
async function cbtResolveBank(id,state,owner,allow){
  const a=pyqIndexCache.attempts[id];
  if(a?._idConflict || !id || id.includes("/") || Object.hasOwn(Object.prototype,id)){
    state.reason="identity";state.status="unavailable";return;
  }
  for(let attempt=0;attempt<2;attempt++){
    if(!cbtValid(owner))return;
    try{
      if(!allow()){statsBankStates.delete(id);return;}
      const rows=await fetchPyqQuestions(id,!!state.manual,allow);
      if(!allow()){if(statsBankStates.get(id)===state)statsBankStates.delete(id);return;}
      if(!cbtValid(owner))return;
      const check=cbtVerifyBankRows(rows,a);
      const reason=cbtBankEvidence.get(rows);
      state.reason=reason||check.reason;
      state.status=state.reason?"unavailable":"ready";
      state.source=rows;
      if(!state.reason)state.rows=check.questions;
      return;
    }catch(e){
      const reason=cbtReadFault(e);
      if(reason!=="offline"||attempt||document.hidden||navigator.onLine===false){
        state.reason=reason;state.status="failed";return;
      }
      await new Promise(resolve=>setTimeout(resolve,450));
    }
  }
}
function cbtPumpBanks() {
  while(statsBankBusy<4 && statsBankQueue.length) {
    statsBankBusy++;
    const job=statsBankQueue.shift();
    job().finally(()=>{statsBankBusy--;cbtPumpBanks();});
  }
}
function cbtLoadPyqBanksLimited(ids,manual=false,allow=()=>true) {
  const owner=cbtSession(),scope=cbtBankScope();
  const tasks=[];
  for(const id of new Set(ids)) {
    if(statsJobs.has(id)){tasks.push(statsJobs.get(id));continue;}
    if(cbtBankState(id)!=="idle") continue;
    const state={stamp:cbtBankStamp(id),status:"loading",manual};
    statsBankStates.set(id,state);
    const promise=new Promise(resolve=>statsBankQueue.push(async()=>{
      try {
        if(!cbtValid(owner)) return;
        if(!allow()){if(statsBankStates.get(id)===state)statsBankStates.delete(id);return;}
        await cbtResolveBank(id,state,owner,allow);
      }catch(_){state.status="failed";state.reason="failed";}
      finally {
        if(cbtValid(owner) && scope===statsBankOwner && statsJobs.get(id)===promise) {
          statsJobs.delete(id);
          statsPyqBanksPending=statsJobs.size;
        }
        resolve();
      }
    }));
    statsJobs.set(id,promise); tasks.push(promise);
  }
  statsPyqBanksPending=statsJobs.size;
  cbtPumpBanks();
  if(!tasks.length)return statsPyqBanksPromise || Promise.resolve();
  const job=Promise.all([...statsJobs.values()]).finally(()=>{
    if(cbtValid(owner) && statsPyqBanksPromise===job) statsPyqBanksPromise=null;
  });
  statsPyqBanksPromise=job;
  return job;
}
function cbtStatsVisible() {
  return currentUser && activeTab==="stats" && !revQuizActive && !cbtBlitzActive && !cbtUvActive;
}
function cbtPatchStatsVault(){
  const root=document.getElementById("stats-vault-root");
  if(!root || !cbtStatsVisible())return;
  const focused=document.activeElement;
  const controls=node=>[...node.querySelectorAll("button,select")];
  const index=controls(root).indexOf(focused);
  const key=focused?.getAttribute?.("onclick")||focused?.getAttribute?.("onchange");
  const y=cbtGetScrollY(), top=root.getBoundingClientRect?.().top;
  const before=root.querySelector("#vault-source-strip")?.scrollLeft||0;
  const data=collectMyVaultAndStats();
  root.innerHTML=buildStatsVaultInnerHtml(data);
  const stars=document.getElementById("stats-star-count");
  if(stars) stars.textContent=data.testRecords.filter(r=>statsScopeFilter==="all"||r.sourceType===statsScopeFilter)
    .reduce((n,r)=>n+(r.starCount||0),0);
  const strip=root.querySelector("#vault-source-strip");
  if(strip)strip.scrollLeft=before;
  if(index>=0){
    const match=controls(root).find(e=>key && (e.getAttribute("onclick")===key||e.getAttribute("onchange")===key));
    (match||root.querySelector("[role=status]")||root).focus?.({preventScroll:true});
  }
  if(top<0 && root.getBoundingClientRect().top!==top)window.scrollTo(0,y+root.getBoundingClientRect().top-top);
}
async function ensureStatsDataLoaded(forceReload=false,awaitMissingBanks=false) {
  const owner=cbtSession();
  if(!cbtValid(owner))return {fetchedPrimary:false};
  if(!statsPrimaryJob || !cbtViewValid(statsPrimaryJob.owner)){
    const entry=statsPrimaryJob={owner:cbtViewToken()};
    entry.promise=cbtLoadStatsPrimary(forceReload).finally(()=>{if(statsPrimaryJob===entry)statsPrimaryJob=null;});
  }
  const result=await statsPrimaryJob.promise;
  // A restored viewer requests its own selection after restoring its filters.
  return result;
}
async function cbtLoadStatsPrimary(forceReload) {
  if (!currentUser) return { fetchedPrimary: false };
  const owner = cbtSession();
  const nonDraftSubs = db.subjects.filter((s) => s.status !== "draft" && !s.archived);
  const mySubmittedSubs = nonDraftSubs.filter((s) => hasSubmittedStatus(s.id, currentUser.id));

  const needGroupLoad=true;
  const needPyqIndexLoad =
    typeof loadPyqIndex === "function" &&
    (forceReload || gsCatalogPending() || Boolean(pyqIndexCache._hasSlimAttempts));
  const needCloudSync =
    typeof cbtCloudSyncLoad === "function" &&
    (forceReload || typeof cbtCloudSync === "undefined" || !cbtCloudSync.loaded || cbtCloudSync.uid !== currentUser.id);

  let fetchedPrimary = false;
  const tasks = [];

  if(needGroupLoad)tasks.push(gsResults57(mySubmittedSubs,owner,forceReload));
  if (needPyqIndexLoad) {
    tasks.push(loadPyqIndex(forceReload,true));
    fetchedPrimary = true;
  }
  if (needCloudSync) {
    tasks.push(cbtCloudSyncLoad(forceReload));
    fetchedPrimary = true;
  }

  if (tasks.length) await Promise.all(tasks);
  if (!cbtValid(owner)) return { fetchedPrimary:false };
  statsLoadedForUid = owner.uid;


  return { fetchedPrimary };
}

function renderStatsTab(forceReload=false) {
  if(!currentUser)return Promise.resolve();
  const token=cbtViewToken();
  if(statsRenderJob && cbtViewValid(statsRenderJob.token))return statsRenderJob.promise;
  revQuizActive=false;
  cbtSetNavActiveTab("stats");
  const view=document.getElementById("main-view");
  const job=statsRenderJob={token};
  const visible=!!view.querySelector("#pyq-stats-widget");
  if(!visible&&statsLoadedForUid===currentUser.id&&!gsCatalogPending()&&!pyqIndexCache._hasSlimAttempts){
    renderStatsDashboard();
  }else if(!visible)view.innerHTML=`<div class="stats-geometry" aria-hidden="true"><i></i><i></i><i></i><i></i></div>`;
  view.setAttribute("aria-busy","true");
  job.promise=(async()=>{
    try {
      await ensureStatsDataLoaded(forceReload,false);
      if(!cbtViewValid(token)||!cbtStatsVisible())return;
      gsShelf57().memo=null;
      if(forceReload)gsShelf57().missing.clear();
      renderStatsDashboard();
      cbtPerf("stats");
    }catch(err){
      if(!cbtViewValid(token)||!cbtStatsVisible())return;
      if(cbtIsRestoring)throw err;
      if(view.querySelector("#pyq-stats-widget"))showToast("Stats sync failed. Tap Sync to retry.","warn");
      else view.innerHTML='<div role="alert" class="card">My Stats could not load. <button class="btn btn-outline" onclick="renderStatsTab(true)">Retry</button></div>';
    }finally{
      if(statsRenderJob===job){statsRenderJob=null;view.removeAttribute("aria-busy");}
    }
  })();
  return job.promise;
}

function getStatsFolderMeta(folderKey, sourceType = "") {
  if (sourceType === "pyq_full" && typeof getExamGroupMeta === "function") {
    return getExamGroupMeta(folderKey);
  }
  if (typeof getPyqSubjectMeta === "function") {
    const pm = getPyqSubjectMeta(folderKey);
    if (pm) return pm;
  }
  return getSubjectMeta(folderKey);
}

function collectMyVaultAndStats(onlyId=null) {
  const bases=onlyId?new Set():new Set([...db.subjects.map(t=>t.id),...pyqIndexCache.metas.map(t=>"pyq_"+t.id)]);
  const starIndex=new Map();
  if(!onlyId)for(const k of Object.keys(cbtCloudSyncGet()?.stars||{})){
    for(let i=k.lastIndexOf("_");i>0;i=k.lastIndexOf("_",i-1)){
      const prefix=k.slice(0,i);
      if(!bases.has(prefix))continue;
      if(!starIndex.has(prefix))starIndex.set(prefix,[]);
      starIndex.get(prefix).push(k);break;
    }
  }
  const testRecords = [];
  const vaultItems = [];

  // 1. GROUP & ADMIN TESTS (Non-draft submitted attempts)
  const nonDraftSubs = db.subjects.filter((s) => s.status !== "draft" && !s.archived);
  nonDraftSubs.forEach((sub) => {
    if(onlyId&&sub.id!==onlyId)return;
    const att = getAttempt(sub.id, currentUser.id);
    if (!att || !att.submittedAt || !att.result) return;

    const r = att.result;
    const single = isSingleTest(sub);
    const folderKey =
      typeof getTestSubjectKey === "function"
        ? getTestSubjectKey(sub)
        : single && sub.category
        ? sub.category
        : "Group Test";

    const sets = onlyId===sub.id&&gsHasGroup57(sub)?getEligibleSetsForUser(sub.id, currentUser.id):[];
    const markedMap = att.marked || {};
    const qTimes = att.qTimes || {};

    let testTimeSec = sets.length?0:Object.values(qTimes).reduce((t,v)=>t+(Number(v)||0),0);
    let testTimedCount = sets.length?0:Object.keys(qTimes).length;
    let testStarCount = sets.length?0:gsStars57(sub.id,markedMap,starIndex);

    sets.forEach(({ user: author, set }) => {
      set.questions.forEach((q) => {
        const chosen = att.answers ? att.answers[q.id] || null : null;
        const grpKey = `${sub.id}_${q.id}`;
        const examMarked = Boolean(markedMap[q.id]);
        const isStarred = typeof cbtIsQuestionStarred === "function" ? cbtIsQuestionStarred(grpKey, examMarked) : examMarked;
        const isRight = Boolean(chosen && chosen === q.correct);
        const isWrong = Boolean(chosen && chosen !== q.correct);
        const isSkipped = !chosen;

        if (isStarred) testStarCount++;
        if (qTimes[q.id]) {
          testTimeSec += qTimes[q.id];
          testTimedCount++;
        }

        vaultItems.push({
          uidKey: grpKey,
          examMarked,
          sourceType: "group",
          sourceBadge: single ? "👑 Admin" : "👥 Group",
          subId: sub.id,
          subTitle: getTestDisplayTitle(sub),
          folderKey,
          isSingle: single,
          authorName: author.name,
          q,
          chosen,
          timeSec: qTimes[q.id] || 0,
          isRight,
          isWrong,
          isStarred,
          isSkipped
        });
      });
    });

    testRecords.push({
      id: sub.id,
      attempt:att,rawId: sub.id,
      title: sub.title,
      displayTitle: getTestDisplayTitle(sub),
      sourceType: "group",
      folderKey,
      isSingle: single,
      result: r,
      dateStr: formatExamDate(sub),
      submittedAt: att.submittedAt || sub.createdAt || 0,
      timeSec: testTimeSec,
      timedCount: testTimedCount,
      starCount: testStarCount
    });
  });

  // 2. ATTEMPTED PYQ SUBJECT CHAPTERS & PYQ FULL MOCKS (NO PERSONAL SELF-QUIZ)
  if (typeof pyqIndexCache !== "undefined" && pyqIndexCache && pyqIndexCache.attempts) {
    const metaById=onlyId?null:new Map((pyqIndexCache.metas||[]).map(m=>[m.id,m]));
    const attempts=onlyId?(onlyId.startsWith('pyq_')?[pyqIndexCache.attempts[onlyId.slice(4)]]:[]):gsActiveAttempts();
    attempts.forEach((attDoc) => {
      if (!attDoc || !attDoc.pyqId || !attDoc.lastAttempt || !attDoc.lastAttempt.result) return;
      if(onlyId&&'pyq_'+attDoc.pyqId!==onlyId)return;
      const meta = onlyId?gsMeta57(attDoc.pyqId):(metaById.get(attDoc.pyqId)||null);
      const lastAtt = attDoc.lastAttempt;
      const r = lastAtt.result;
      const isFull = (attDoc.type || (meta && meta.type)) === "full";
      const sourceType = isFull ? "pyq_full" : "pyq_subject";
      const folderKey = isFull
        ? (attDoc.examType || (meta && meta.examType) || "Full Mocks")
        : (attDoc.subject || (meta && meta.subject) || "Other");
      const title = attDoc.title || (meta && meta.title) || "PYQ Test";
      const namespacedSubId = `pyq_${attDoc.pyqId}`;

      const answersMap = lastAtt.answers || {};
      const markedMap = lastAtt.marked || {};
      const qTimes = lastAtt.qTimes || {};
      const questions=onlyId===namespacedSubId?cbtVaultRows(attDoc.pyqId):[];

      let testStarCount = gsStars57(namespacedSubId,markedMap,starIndex);
      let testTimeSec = Number(r.totalTimeSec) || 0;
      let testTimedCount = 0;

      if (questions.length) {
        testStarCount = 0;
        let calcTime = 0;
        questions.forEach((q) => {
          const chosen = answersMap[q.id] || null;
          const pyqKey = `pyq_${attDoc.pyqId}_${q.id}`;
          const examMarked = Boolean(markedMap[q.id]);
          const isStarred = typeof cbtIsQuestionStarred === "function" ? cbtIsQuestionStarred(pyqKey, examMarked) : examMarked;
          const isRight = Boolean(chosen && chosen === q.correct);
          const isWrong = Boolean(chosen && chosen !== q.correct);
          const isSkipped = !chosen;

          if (isStarred) testStarCount++;
          if (qTimes[q.id]) {
            calcTime += qTimes[q.id];
            testTimedCount++;
          }

          vaultItems.push({
            uidKey: pyqKey,
            examMarked,
            sourceType,
            sourceBadge: isFull ? "🎯 Full Mock" : "📚 PYQ",
            subId: namespacedSubId,
            subTitle: title,
            folderKey,
            isSingle: true,
            authorName: "",
            q,
            chosen,
            timeSec: qTimes[q.id] || 0,
            isRight,
            isWrong,
            isStarred,
            isSkipped
          });
        });
        if (!testTimeSec && calcTime > 0) testTimeSec = calcTime;
      } else {
        testTimedCount = Object.keys(qTimes).length || Number(r.attempted) || 0;
      }

      const submittedAt = attDoc.lastSubmittedAt || lastAtt.submittedAt || 0;
      const dateStr = submittedAt
        ? new Date(submittedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
        : "";

      testRecords.push({
        id: namespacedSubId,
        attempt:lastAtt,rawId: attDoc.pyqId,
        title,
        displayTitle: `${folderKey} — ${title}`,
        sourceType,
        folderKey,
        isSingle: true,
        result: r,
        dateStr,
        submittedAt,
        timeSec: testTimeSec,
        timedCount: testTimedCount || Number(r.attempted) || 0,
        starCount: testStarCount
      });
    });
  }

  testRecords.sort((a, b) => (a.submittedAt || 0) - (b.submittedAt || 0));

  if(!onlyId)gsFacts58(testRecords,starIndex);
  return { testRecords, vaultItems };
}

function openStatsChartRecord(sourceType, rawId) {
  haptic(10);
  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("history");
  if (sourceType === "group") {
    openHistorySubject(rawId);
  } else if (typeof openPyqReview === "function") {
    openPyqReview(rawId);
  }
}

function scrollToVaultAnchor(mode = "instant") {
  const el = document.getElementById("vault-section-anchor");
  if (!el) return;
  const topbar = document.getElementById("app-topbar");
  const offset = (topbar ? topbar.offsetHeight : 58) + 8;
  const targetY = Math.max(0, Math.round(el.getBoundingClientRect().top + (window.scrollY || 0) - offset));
  window.scrollTo({ top: targetY, behavior: mode === "smooth" ? "smooth" : "instant" });
}

function selectStatsCategoryForVault(folderKey, sourceType = "") {
  haptic(10);
  vaultSourceFilter =
    sourceType && ["pyq_subject", "pyq_full", "group"].includes(sourceType)
      ? sourceType
      : statsScopeFilter !== "all"
      ? statsScopeFilter
      : "all";
  vaultCategoryFilter = folderKey;
  vaultSubjectFilter = "all";
  renderVaultSectionOnly({ scrollToVault: "smooth" });
}

function toggleLeitnerBoxFilter(boxNum) {
  haptic(8);
  const target = `box${boxNum}`;
  vaultFilter = vaultFilter === target ? "all" : target;
  renderVaultSectionOnly({ scrollToVault: false });
}

function startLeitnerDueQuiz() {
  vaultFilter = "due";
  startRevisionQuiz();
}

function getFilteredVaultBundle(dataRef = null) {
  const data = dataRef || collectMyVaultAndStats();
  const sources=['pyq_subject','pyq_full','group'];
  if(!sources.includes(vaultSourceFilter)){
    vaultSourceFilter=sources.find(src=>data.testRecords.some(t=>t.sourceType===src&&
      (vaultCategoryFilter==='all'||t.folderKey===vaultCategoryFilter)))||
      sources.find(src=>data.testRecords.some(t=>t.sourceType===src))||'pyq_subject';
  }
  const vaultSourceRecords=data.testRecords.filter(t=>t.sourceType===vaultSourceFilter);
  const usedFolderKeys = Array.from(new Set(vaultSourceRecords.map((t) => t.folderKey)));
  if (vaultCategoryFilter !== "all" && !usedFolderKeys.includes(vaultCategoryFilter)) {
    vaultCategoryFilter = "all";
  }

  const matchingTestsForDropdown = vaultSourceRecords.filter(
    (t) => vaultCategoryFilter === "all" || t.folderKey === vaultCategoryFilter
  );
  if (vaultSubjectFilter !== "all" && !matchingTestsForDropdown.some((t) => t.id === vaultSubjectFilter)) {
    vaultSubjectFilter = "all";
  }

  return {usedFolderKeys,matchingTestsForDropdown,...gsTally58(data)};
}

function getVaultFilterLabel() {
  if (vaultFilter === "wrong") return "Wrong Qs";
  if (vaultFilter === "skipped") return "Skipped Qs";
  if (vaultFilter === "starred") return "★ Starred Qs";
  if (vaultFilter === "right") return "✓ Right Qs";
  if (vaultFilter === "due") return "⏰ Due Today";
  if (/^box[1-4]$/.test(vaultFilter)) return `Box ${vaultFilter.slice(3)}`;
  return "Mistakes + ★";
}

function buildStatsVaultInnerHtml(data) {
  gsStop58();
  gsShelf57().memo=data;
  const b = getFilteredVaultBundle(data);
  gsLegacy58(data);
  const {
    usedFolderKeys,
    matchingTestsForDropdown,
    count,source,unknown,
    boxCounts,
    boxDueCounts,
    dueCount,
    masteredCount,
    nextUnlockMinDays,
    nextUnlockCount
  } = b;

  const catOptions = [
    `<option value="all" ${vaultCategoryFilter === "all" ? "selected" : ""}>All Subjects (${usedFolderKeys.length})</option>`,
    ...usedFolderKeys.map((fk) => {
      const m = getStatsFolderMeta(fk, vaultSourceFilter);
      return `<option value="${esc(fk)}" ${vaultCategoryFilter === fk ? "selected" : ""}>${m.icon} ${esc(fk)}</option>`;
    })
  ].join("");

  const subOptions = [
    `<option value="all" ${vaultSubjectFilter === "all" ? "selected" : ""}>All Chapters / Tests (${matchingTestsForDropdown.length})</option>`,
    ...matchingTestsForDropdown.map(
      (t) => `<option value="${esc(t.id)}" ${vaultSubjectFilter === t.id ? "selected" : ""}>${esc(t.title)}</option>`
    )
  ].join("");

  const wrongCount=count('wrong'),starCount=count('starred'),skipCount=count('skipped'),rightCount=count('right');
  const mistakeOrStarCount=count('all'),vaultGroupCnt=source('group');
  const vaultPyqSubCnt=source('pyq_subject'),vaultPyqFullCnt=source('pyq_full');
  const totalVaultCount=count(vaultFilter);
  const practiceCount=gsBalanced59(vaultFilter)&&Number.isFinite(totalVaultCount)?Math.min(50,totalVaultCount):totalVaultCount;
  const cardCount=Number.isFinite(totalVaultCount)?Math.min(30,totalVaultCount):totalVaultCount;
  const failed=unknown&&data.testRecords.some(r=>gsMatches58(r)&&r.count.unknown&&gsShelf57().missing.has(r.id));
  const hint=failed?'<button class="btn btn-sm btn-outline" onclick="gsShelf57().missing.clear();cbtPatchStatsVault()">Retry unavailable results</button>':'';

  const leitnerBoxesHtml = [
    { b: 1, lbl: "Box 1 (1d)" },
    { b: 2, lbl: "Box 2 (3d)" },
    { b: 3, lbl: "Box 3 (7d)" },
    { b: 4, lbl: "Box 4 (14d)" }
  ]
    .map(({ b: boxNo, lbl }) => {
      const isAct = vaultFilter === `box${boxNo}`;
      const totalB = boxCounts[boxNo] || 0;
      const dueB = boxDueCounts[boxNo] || 0;
      const subHtml =
        unknown || totalB === 0
          ? `<span class="leitner-box-sub">—</span>`
          : dueB > 0
          ? `<span class="leitner-box-sub has-due">🔓 ${dueB} Due</span>`
          : `<span class="leitner-box-sub is-locked">🔒 Locked</span>`;
      return `<div class="leitner-box-pill ${isAct ? "box-active" : ""}" onclick="toggleLeitnerBoxFilter(${boxNo})">
        <strong>${totalB}</strong>
        <span>${lbl}</span>
        ${subHtml}
      </div>`;
    })
    .join("");

  const nextUnlockBannerText =
    nextUnlockMinDays < Infinity
      ? `Next unlock: <b>${cbtLeitnerDaysLabel(nextUnlockMinDays)}</b> (${nextUnlockCount} Qs)`
      : "All cards are revised!";

  return `
    <div id="vault-section-anchor" class="section-title">
      <span>Mistake Notebook & ★ Star Vault</span>
      <span class="cat-mini-pill" style="background:var(--primary-soft);color:var(--primary);">${totalVaultCount} Qs</span>
    </div>

    <div class="card vault-ctrl-card">
      
      <div style="margin-bottom:9px;">
        <div class="leitner-strip">${leitnerBoxesHtml}</div>
        ${
          dueCount > 0
            ? `<button type="button" class="btn btn-sm btn-warn btn-full" onclick="startLeitnerDueQuiz()">🧠 Revise Due Today (${dueCount} Qs)${masteredCount ? ` • ✅ ${masteredCount} Mastered` : ""}</button>`
            : unknown ? hint||'<div class="gs58-line" aria-hidden="true"></div>'
            : `<div class="chip ready" style="width:100%;text-align:center;font-size:11.5px;">✅ Today's target complete! ${nextUnlockBannerText}${masteredCount ? ` • ${masteredCount} Mastered` : ""}</div>`
        }
      </div>

      <div id="vault-source-strip" class="result-switcher" style="padding-bottom:8px;">
        <button type="button" class="filter-pill ${vaultSourceFilter === "pyq_subject" ? "active" : ""}" onclick="vaultSourceFilter='pyq_subject'; vaultCategoryFilter='all'; vaultSubjectFilter='all'; gsVaultScope57();">📚 PYQ (${vaultPyqSubCnt})</button>
        <button type="button" class="filter-pill ${vaultSourceFilter === "pyq_full" ? "active" : ""}" onclick="vaultSourceFilter='pyq_full'; vaultCategoryFilter='all'; vaultSubjectFilter='all'; gsVaultScope57();">🎯 Full (${vaultPyqFullCnt})</button>
        <button type="button" class="filter-pill ${vaultSourceFilter === "group" ? "active" : ""}" onclick="vaultSourceFilter='group'; vaultCategoryFilter='all'; vaultSubjectFilter='all'; gsVaultScope57();">👥 Group (${vaultGroupCnt})</button>
      </div>

      <div class="vault-select-row">
        <select onchange="vaultCategoryFilter=this.value; vaultSubjectFilter='all'; gsVaultScope57();">${catOptions}</select>
        <select onchange="vaultSubjectFilter=this.value; gsVaultScope57();">${subOptions}</select>
      </div>

      <div class="vault-chip-row-2">
        <button type="button" class="vault-chip-btn ${vaultFilter === "all" ? "active" : ""}" onclick="vaultFilter='all'; renderVaultSectionOnly();">Mistakes + ★ (${mistakeOrStarCount})</button>
        <button type="button" class="vault-chip-btn ${vaultFilter === "due" ? "active" : ""}" onclick="vaultFilter='due'; renderVaultSectionOnly();">⏰ Due Today (${dueCount})</button>
      </div>

      <div class="vault-chip-row-2">
        <button type="button" class="vault-chip-btn ${vaultFilter === "wrong" ? "active" : ""}" onclick="vaultFilter='wrong'; renderVaultSectionOnly();">✕ Wrong (${wrongCount})</button>
        <button type="button" class="vault-chip-btn ${vaultFilter === "skipped" ? "active" : ""}" onclick="vaultFilter='skipped'; renderVaultSectionOnly();">⏭ Skip (${skipCount})</button>
      </div>

      <div class="vault-chip-row-2" style="margin-bottom:0;">
        <button type="button" class="vault-chip-btn ${vaultFilter === "starred" ? "active" : ""}" onclick="vaultFilter='starred'; renderVaultSectionOnly();">★ Star (${starCount})</button>
        <button type="button" class="vault-chip-btn ${vaultFilter === "right" ? "active" : ""}" onclick="vaultFilter='right'; renderVaultSectionOnly();">✓ Right (${rightCount})</button>
      </div>

      <div class="vault-launch-panel">
        <button type="button" class="btn btn-success btn-full" ${totalVaultCount ? "" : "disabled"} onclick="openVaultQuickViewer('practice')">
          🎯 Practice ${esc(getVaultFilterLabel())} (${practiceCount} Qs)
        </button>
        <div class="vault-action-row" style="margin-top:7px;padding-top:0;border-top:none;">
          <button type="button" class="btn btn-sm btn-primary" ${totalVaultCount ? "" : "disabled"} onclick="openVaultQuickViewer('solution')">
            👁 View Solutions (${totalVaultCount})
          </button>
          <button type="button" class="btn btn-sm btn-purple" ${totalVaultCount ? "" : "disabled"} onclick="startVaultFlashcards()">
            ⚡ Flashcards (${cardCount})
          </button>
        </div>
        <div class="uv-panel-hint" style="margin-top:7px;">
          ${totalVaultCount ? "Opens in 1-by-1 Quick Practice • Timer OFF • Your official score stays 100% safe." : "No questions in this filter — try another filter above."}
        </div>
      </div>
    </div>`;
}

function renderVaultSectionOnly(opts = {}) {
  const root = document.getElementById("stats-vault-root");
  if (!root) {
    renderStatsDashboard();
    if (opts.scrollToVault) scrollToVaultAnchor(opts.scrollToVault);
    return;
  }

  const prevStrip = document.getElementById("vault-source-strip");
  const savedStripLeft = prevStrip ? prevStrip.scrollLeft : 0;

  const data = gsShelf57().memo||collectMyVaultAndStats();
  root.innerHTML = buildStatsVaultInnerHtml(data);

  const newStrip = document.getElementById("vault-source-strip");
  if (newStrip && savedStripLeft > 0) {
    newStrip.scrollLeft = savedStripLeft;
  }

  if (opts.scrollToVault) {
    scrollToVaultAnchor(opts.scrollToVault);
  }
}

function renderStatsDashboard() {
  gsStop58();
  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("stats");
  const view = document.getElementById("main-view");
  const data = collectMyVaultAndStats();

  if (!data.testRecords.length) {
    view.innerHTML = `
      <div class="section-title" style="margin-top:0;">
        <span>My Performance & Analysis</span>
        <button class="btn btn-sm btn-outline" onclick="renderStatsTab(true)">Sync</button>
      </div>
      ${gsGroupIssue57()}<div id="pyq-stats-widget"></div>
      <div class="card muted">No confirmed results available yet. Complete your first test to unlock Subject Analysis and the Leitner Mistake Vault.</div>`;
    if (typeof renderPyqStatsWidget === "function") renderPyqStatsWidget("pyq-stats-widget");
    return;
  }

  // Normalize legacy filter value if any
  if (!["all", "pyq_subject", "pyq_full", "group"].includes(statsScopeFilter)) {
    statsScopeFilter = "all";
  }

  const pyqSubCount = data.testRecords.filter((t) => t.sourceType === "pyq_subject").length;
  const pyqFullCount = data.testRecords.filter((t) => t.sourceType === "pyq_full").length;
  const groupCount = data.testRecords.filter((t) => t.sourceType === "group").length;

  const scopedRecords = data.testRecords.filter((t) => {
    if (statsScopeFilter === "all") return true;
    return t.sourceType === statsScopeFilter;
  });

  let totalSolved = 0, totalCorrect = 0, totalWrong = 0, totalStars = 0, totalTimeSec = 0, timedQCount = 0;
  scopedRecords.forEach((rec) => {
    totalSolved += rec.result.attempted || 0;
    totalCorrect += rec.result.correct || 0;
    totalWrong += rec.result.wrong || 0;
    totalStars += rec.starCount || 0;
    totalTimeSec += rec.timeSec || 0;
    timedQCount += rec.timedCount || 0;
  });

  const overallAccuracy = totalSolved > 0 ? Math.round((totalCorrect / totalSolved) * 100) : 0;
  cbtRememberOverview(["Scope · "+({all:"All tests",pyq_subject:"PYQ",pyq_full:"Full mocks",group:"Group"})[statsScopeFilter],
    "Tests · "+scopedRecords.length,"Attempted · "+totalSolved,"Correct · "+totalCorrect,
    "Wrong · "+totalWrong,"Accuracy · "+overallAccuracy+"%"]);
  const avgSecPerQ = timedQCount > 0 ? Math.round(totalTimeSec / timedQCount) : 0;
  const avgScorePct = scopedRecords.length
    ? round2(scopedRecords.reduce((s, r) => s + (Number(r.result.percent) || 0), 0) / scopedRecords.length)
    : 0;

  // Build Subject-Wise Analysis for current scope (Weakest First)
  const catMap = {};
  scopedRecords.forEach((rec) => {
    const mapKey = `${rec.sourceType}::${rec.folderKey}`;
    if (!catMap[mapKey]) {
      catMap[mapKey] = {
        key: rec.folderKey,
        sourceType: rec.sourceType,
        testsCount: 0,
        attempted: 0,
        correct: 0,
        wrong: 0,
        skipped: 0,
        pctSum: 0
      };
    }
    const cm = catMap[mapKey];
    cm.testsCount++;
    cm.attempted += rec.result.attempted || 0;
    cm.correct += rec.result.correct || 0;
    cm.wrong += rec.result.wrong || 0;
    cm.skipped += rec.result.skipped || 0;
    cm.pctSum += Number(rec.result.percent) || 0;
  });

  const masteryList = Object.values(catMap)
    .map((c) => ({
      ...c,
      accuracy: c.attempted > 0 ? Math.round((c.correct / c.attempted) * 100) : 0,
      avgScore: c.testsCount > 0 ? round2(c.pctSum / c.testsCount) : 0
    }))
    .sort((a, b) => a.accuracy - b.accuracy);

  const masteryHtml = masteryList.length
    ? masteryList
        .map((c) => {
          const meta = getStatsFolderMeta(c.key, c.sourceType);
          const level =
            c.accuracy >= 75
              ? { lbl: "Strong", col: "#059669", bg: "#ecfdf5" }
              : c.accuracy >= 55
              ? { lbl: "Average", col: "#d97706", bg: "#fffbeb" }
              : { lbl: "Focus Needed", col: "#e11d48", bg: "#fff1f2" };
          const srcTag =
            statsScopeFilter === "all"
              ? c.sourceType === "pyq_subject"
                ? "PYQ"
                : c.sourceType === "pyq_full"
                ? "Mock"
                : "Group"
              : "";

          return `
            <div class="mastery-row" onclick="selectStatsCategoryForVault('${escJs(c.key)}', '${c.sourceType}')">
              <div class="mastery-top">
                <div style="display:flex;align-items:center;gap:7px;min-width:0;">
                  <span style="font-size:16px;">${meta.icon}</span>
                  <strong style="font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(c.key)}</strong>
                  <span class="muted" style="font-size:11px;flex-shrink:0;">(${c.testsCount}${srcTag ? ` ${srcTag}` : c.testsCount === 1 ? " Test" : " Tests"})</span>
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                  <span style="font-size:12px;font-weight:800;color:${level.col};">${c.accuracy}% Acc</span>
                  <span class="mastery-tag" style="background:${level.bg};color:${level.col};">${level.lbl}</span>
                </div>
              </div>
              <div class="mastery-bar-track">
                <div class="mastery-bar-fill" style="width:${Math.max(5, Math.min(100, c.accuracy))}%;background:${level.col};"></div>
              </div>
              <div class="muted" style="font-size:11.5px;margin-top:4px;display:flex;justify-content:space-between;">
                <span>Right: <b>${c.correct}</b> • Wrong: <b>${c.wrong}</b> • Skip: <b>${c.skipped}</b></span>
                <span>Avg Score: <b>${c.avgScore}%</b> ↗</span>
              </div>
            </div>`;
        })
        .join("")
    : `<div class="muted" style="font-size:13px;">No tests attempted in this category yet.</div>`;

  // Score Progression Chart (Up to 25 recent tests — Horizontal Scrollable)
  const recentTests = scopedRecords.slice(-25);
  const chartBarsHtml = recentTests.length
    ? recentTests
        .map((item) => {
          const pct = Math.max(4, Math.min(100, Math.round(item.result.percent)));
          const shortTitle = item.title.length > 11 ? item.title.slice(0, 11) + ".." : item.title;
          return `
            <div class="chart-col" title="${esc(item.title)} (${Math.round(item.result.percent)}%)" onclick="openStatsChartRecord('${item.sourceType}', '${escJs(item.rawId)}')">
              <div class="chart-pct">${Math.round(item.result.percent)}%</div>
              <div class="chart-track">
                <div class="chart-fill" style="height:${pct}%"></div>
              </div>
              <div class="chart-lbl">${esc(shortTitle)}</div>
            </div>`;
        })
        .join("")
    : `<div class="muted" style="font-size:13px;padding:12px 0;">No tests found for this filter.</div>`;

  const scopeSubtitle =
    statsScopeFilter === "pyq_subject"
      ? "PYQ Subject Chapters Record"
      : statsScopeFilter === "pyq_full"
      ? "PYQ Full Mocks Record"
      : statsScopeFilter === "group"
      ? "Group & Admin Tests Record"
      : "Overall Summary (PYQ + Full Mocks + Group)";

  const vaultInnerHtml = buildStatsVaultInnerHtml(data);

  view.innerHTML = `
    <div class="section-title" style="margin-top:0;">
      <span>My Performance & Analysis</span>
      <button class="btn btn-sm btn-outline" onclick="renderStatsTab(true)">Sync</button>
    </div>

    ${gsGroupIssue57()}<div id="pyq-stats-widget"></div>

    <div class="result-switcher" style="padding-bottom:8px;">
      <button class="filter-pill ${statsScopeFilter === "all" ? "active" : ""}" onclick="statsScopeFilter='all'; renderStatsDashboard();">All (${data.testRecords.length})</button>
      <button class="filter-pill ${statsScopeFilter === "pyq_subject" ? "active" : ""}" onclick="statsScopeFilter='pyq_subject'; renderStatsDashboard();">📚 PYQ Subjects (${pyqSubCount})</button>
      <button class="filter-pill ${statsScopeFilter === "pyq_full" ? "active" : ""}" onclick="statsScopeFilter='pyq_full'; renderStatsDashboard();">🎯 Full Mocks (${pyqFullCount})</button>
      <button class="filter-pill ${statsScopeFilter === "group" ? "active" : ""}" onclick="statsScopeFilter='group'; renderStatsDashboard();">👥 Group (${groupCount})</button>
    </div>

    <div class="card hero-result-card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px;flex-wrap:wrap;">
        <div>
          <h3 style="font-size:18px;">${esc(currentUser.name)}</h3>
          <div class="hero-sub">${scopeSubtitle}</div>
        </div>
        <span class="scope-pill" style="margin-top:0;">${scopedRecords.length} Tests • Avg ${avgScorePct}%</span>
      </div>

      <div class="stat-grid-3">
        <div class="stat-box"><div class="stat-val" style="color:#34d399">${overallAccuracy}%</div><div class="stat-lbl">Accuracy</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#a5b4fc">${totalSolved}</div><div class="stat-lbl">Solved Qs</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#38bdf8">${avgSecPerQ ? formatQTime(avgSecPerQ) : "--"}</div><div class="stat-lbl">Avg Speed/Q</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#34d399">${totalCorrect}</div><div class="stat-lbl">Total Right</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#fb7185">${totalWrong}</div><div class="stat-lbl">Total Wrong</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#c084fc">★ <span id="stats-star-count">${totalStars}</span></div><div class="stat-lbl">Starred</div></div>
      </div>
    </div>

    <div class="card">
      <div class="section-title" style="margin-top:0;">
        <span>Subject-Wise Analysis (Weakest First)</span>
      </div>
      <p class="muted" style="font-size:12px;margin:-4px 0 10px;">Tap any subject to jump straight into revising its wrong & ★ Starred questions.</p>
      ${masteryHtml}
    </div>

    <div class="card">
      <div class="section-title" style="margin-top:0;">
        <span>Score Progression (${recentTests.length} Tests)</span>
        ${recentTests.length > 4 ? `<span class="muted" style="font-size:11px;font-weight:700;">← Swipe →</span>` : ""}
      </div>
      <div id="stats-chart-scroll" class="stats-chart-wrap">
        <div class="stats-chart">${chartBarsHtml}</div>
      </div>
    </div>

    <div id="stats-vault-root">${vaultInnerHtml}</div>
  `;
  const chartScroll = document.getElementById("stats-chart-scroll");
  if (chartScroll && chartScroll.scrollWidth > chartScroll.clientWidth) {
    chartScroll.scrollLeft = chartScroll.scrollWidth;
  }
  if (typeof renderPyqStatsWidget === "function") renderPyqStatsWidget("pyq-stats-widget");
}

/* =========================================================
   3. MINI REVISION & HISTORY RE-ATTEMPT PRACTICE QUIZ
========================================================= */
async function startRevisionQuiz() {
  if(!cbtCanStart(true))return;
  const vaultOwner=cbtViewToken();
  const matchedAll=await gsStudy58(25);
  if(!matchedAll||!cbtViewValid(vaultOwner))return;
  const lMap = cbtLeitnerLoadMap();
  const isSkippedMode = vaultFilter === "skipped" || vaultFilter === "right";
  if (!matchedAll.length) {
    showToast(
      vaultFilter === "due" ? "🎉 All Leitner due questions for today are complete!" : "No questions available for practice.",
      vaultFilter === "due" ? "success" : "warn"
    );
    return;
  }

  // STRICT LEITNER LOCK: Only unlocked (isDue) questions enter exam (Skipped is free practice)
  let pool = isSkippedMode
    ? matchedAll
    : matchedAll.filter((item) => cbtLeitnerGetState(item.uidKey, lMap).isDue);

  if (!pool.length) {
    let minDays = Infinity;
    matchedAll.forEach((item) => {
      const d = cbtLeitnerGetState(item.uidKey, lMap).daysLeft;
      if (d > 0 && d < minDays) minDays = d;
    });
    const whenTxt = minDays < Infinity ? cbtLeitnerDaysLabel(minDays) : "when scheduled";
    haptic(20);
    showToast(
      `🔒 These ${matchedAll.length} questions are locked — next unlock ${whenTxt}! Use View Solutions to review anytime.`,
      "warn"
    );
    return;
  }

  // Priority order: Box 1 -> Box 2 -> Box 3 -> Box 4 (overdue oldest first inside each box)
  if (!isSkippedMode) {
    pool = pool.slice().sort((a, b) => {
      const sa = cbtLeitnerGetState(a.uidKey, lMap);
      const sb = cbtLeitnerGetState(b.uidKey, lMap);
      if (sa.box !== sb.box) return sa.box - sb.box;
      return (sa.nextDue || 0) - (sb.nextDue || 0);
    });
  } else {
    pool = pool.slice().sort(() => Math.random() - 0.5);
  }

  revQuizItems = pool.slice(0, 25);
  revQuizIdx = 0;
  revQuizAnswers = {};
  revQuizFinished = false;
  revQuizStreakCredited = false;
  revQuizActive = true;
  revFlashMode = false;
  revFlashFlipped = false;
  revFlashFlippedMap = {};

  const titlePrefix =
    vaultFilter === "due"
      ? "Leitner Due Today"
      : /^box[1-4]$/.test(vaultFilter)
      ? `Leitner Box ${vaultFilter.slice(3)} Revision`
      : vaultFilter === "right"
      ? "Right Questions Practice"
      : isSkippedMode
      ? "Skipped Questions Practice"
      : vaultCategoryFilter !== "all"
      ? `${vaultCategoryFilter} Revision`
      : "Mistake & Star Due Revision";

  revQuizMeta = {
    title: `${titlePrefix} (${revQuizItems.length} Qs)`,
    backToSubId: null,
    isSkippedMode
  };
  if (typeof cbtSaveRevQuizReloadSnap === "function") cbtSaveRevQuizReloadSnap();
  haptic(15);
  if ((window.scrollY || 0) > 10) window.scrollTo({ top: 0, behavior: "instant" });
  renderRevisionQuiz();
}

function startTestReattemptPractice(subId) {
  if(!cbtCanStart(true))return;
  const sub = db.subjects.find((s) => s.id === subId);
  if (!sub) return;

  const single = isSingleTest(sub);
  const submittedAuthors = Object.values(db.setStatuses)
    .filter((st) => st.subjectId === subId && st.status === "submitted" && st.count > 0)
    .map((st) => st.authorId);

  const myAtt = currentUser ? getAttempt(subId, currentUser.id) : null;
  const myMarkedMap = (myAtt && myAtt.marked) || {};
  const uvItems = [];
  let qNum = 0;
  submittedAuthors.forEach((aid) => {
    if (!single && aid === currentUser.id) return;
    const setObj = db.sets[`${subId}_${aid}`];
    if (!setObj || !Array.isArray(setObj.questions)) return;
    const author = getUser(aid);
    setObj.questions.forEach((q) => {
      qNum++;
      const sk = `${subId}_${q.id}`;
      const exMk = Boolean(myMarkedMap[q.id]);
      const isSt = typeof cbtIsQuestionStarred === "function" ? cbtIsQuestionStarred(sk, exMk) : exMk;
      uvItems.push({
        uidKey: `re_${subId}_${aid}_${q.id}`,
        starKey: sk,
        examMarked: exMk,
        qNum,
        q,
        examChosen: null,
        examStatus: "right",
        isStar: isSt,
        timeSec: 0,
        sourceLabel: !single ? `✍️ Set by <b>${esc(author.name.split(" ")[0])}</b>` : "",
        marksBadgeText: "🔄 Re-Attempt",
        leitnerEligible: false
      });
    });
  });

  if (!uvItems.length) {
    showToast("Could not load questions for practice.", "warn");
    return;
  }

  if (typeof cbtOpenUniversalViewer === "function") {
    cbtOpenUniversalViewer({
      source: "group_reattempt",
      title: sub.title || "Practice",
      mode: "practice",
      preserveOrigChips: false,
      showFinishSummary: true,
      items: uvItems,
      onBack: () => {
        renderHistoryLeaderboard(true);
        window.scrollTo({ top: 0, behavior: "instant" });
      }
    });
    return;
  }

  revQuizItems = uvItems.map((it) => ({ uidKey: it.uidKey, subTitle: getTestDisplayTitle(sub), q: it.q }));
  revQuizIdx = 0;
  revQuizAnswers = {};
  revQuizFinished = false;
  revQuizStreakCredited = false;
  revQuizActive = true;
  revFlashMode = false;
  revFlashFlipped = false;
  revFlashFlippedMap = {};
  revQuizMeta = {
    title: `Re-Attempt Practice • ${sub.title}`,
    backToSubId: subId
  };
  if (typeof cbtSaveRevQuizReloadSnap === "function") cbtSaveRevQuizReloadSnap();
  haptic(15);
  if ((window.scrollY || 0) > 10) window.scrollTo({ top: 0, behavior: "instant" });
  renderRevisionQuiz();
}

function cbtRevQuizPrev() {
  if (!revQuizActive || revFlashMode || revQuizFinished || revQuizIdx <= 0) return;
  revQuizIdx--;
  if ((window.scrollY || 0) > 10) window.scrollTo({ top: 0, behavior: "instant" });
  renderRevisionQuiz();
}

function cbtRevQuizNext() {
  if (!revQuizActive || revFlashMode || revQuizFinished) return;
  if (revQuizIdx < revQuizItems.length - 1) {
    revQuizIdx++;
    window.scrollTo({ top: 0, behavior: "instant" });
    renderRevisionQuiz();
  } else {
    finishRevisionQuizNow();
  }
}

function cbtIsFlashCardFlipped(item) {
  if (!item || !item.uidKey) return false;
  return Boolean((revFlashFlippedMap && revFlashFlippedMap[item.uidKey]) || (revQuizAnswers && revQuizAnswers[item.uidKey]));
}

function cbtFlashPrevCard() {
  if (!revQuizActive || !revFlashMode || revQuizFinished || revQuizIdx <= 0) return;
  revQuizIdx--;
  revFlashFlipped = cbtIsFlashCardFlipped(revQuizItems[revQuizIdx]);
  if ((window.scrollY || 0) > 10) window.scrollTo({ top: 0, behavior: "instant" });
  renderVaultFlashcardScreen();
}

function cbtFlashNextCard() {
  if (!revQuizActive || !revFlashMode || revQuizFinished) return;
  if (revQuizIdx < revQuizItems.length - 1) {
    revQuizIdx++;
    revFlashFlipped = cbtIsFlashCardFlipped(revQuizItems[revQuizIdx]);
    if (typeof cbtSaveRevQuizReloadSnap === "function") cbtSaveRevQuizReloadSnap();
    if ((window.scrollY || 0) > 10) window.scrollTo({ top: 0, behavior: "instant" });
    renderVaultFlashcardScreen();
  } else {
    finishVaultFlashcards();
  }
}

function exitRevisionQuiz() {
  if(revQuizActive&&!revQuizFinished)return cbtRequestExit();
  const isHistPrac = Boolean(revQuizMeta && revQuizMeta.backToSubId);
  if (!isHistPrac && !revQuizStreakCredited && revQuizAnswers) {
    const solved = Object.keys(revQuizAnswers).length;
    if (solved > 0 && typeof recordDailyPracticeProgress === "function") {
      recordDailyPracticeProgress(solved,gsCredits57(revQuizItems,revQuizAnswers));
      revQuizStreakCredited = true;
    }
  }
  revQuizActive = false;
  revFlashMode = false;
  revFlashFlipped = false;
  revFlashFlippedMap = {};
  try { sessionStorage.removeItem("cbt_rev_reload_v1"); } catch (_) {}
  if (typeof setExamChrome === "function") setExamChrome(false);
  if (typeof cbtCloudSyncFlushNow === "function") cbtCloudSyncFlushNow();

  // P1-4 Fix: Pop revQuiz from cbtNavStack & browser history cleanly (zero #s1 leak!)
  if (
    typeof cbtNavIdx === "number" &&
    cbtNavIdx > 0 &&
    typeof cbtNavStack !== "undefined" &&
    Array.isArray(cbtNavStack) &&
    cbtNavStack[cbtNavIdx] &&
    cbtNavStack[cbtNavIdx].type === "revQuiz" &&
    cbtNavStack[cbtNavIdx - 1]
  ) {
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

  if (revQuizMeta && revQuizMeta.backToSubId) {
    openHistorySubject(revQuizMeta.backToSubId);
  } else {
    renderStatsDashboard();
  }
}

function finishRevisionQuizNow() {
  revQuizFinished = true;
  if (!revQuizStreakCredited) {
    const solved = Object.keys(revQuizAnswers).length;
    if (solved > 0 && typeof recordDailyPracticeProgress === "function") {
      recordDailyPracticeProgress(solved,gsCredits57(revQuizItems,revQuizAnswers));
    }
    revQuizStreakCredited = true;
  }
  if (typeof cbtCloudSyncFlushNow === "function") cbtCloudSyncFlushNow();
  if (typeof cbtSaveRevQuizReloadSnap === "function") cbtSaveRevQuizReloadSnap();
  if (typeof cbtPersistSessionRoute === "function" && typeof cbtGetCurrentRenderedRoute === "function") {
    cbtPersistSessionRoute(cbtGetCurrentRenderedRoute());
  }
  renderRevisionQuiz();
}

function renderRevisionQuiz() {
  if (!revQuizActive) return exitRevisionQuiz();
  const view = document.getElementById("main-view");
  const isHistoryPractice = Boolean(revQuizMeta && revQuizMeta.backToSubId);

  if (revQuizFinished) {
    if (typeof setExamChrome === "function") setExamChrome(false);
    let right = 0, wrong = 0;
    revQuizItems.forEach((item) => {
      const ch = revQuizAnswers[item.uidKey];
      if (!ch) return;
      if (ch === item.q.correct) right++;
      else wrong++;
    });
    const skipped = revQuizItems.length - (right + wrong);
    const solved = right + wrong;

    view.innerHTML = `
      <div class="card hero-result-card anim-in">
        <h3>Practice Complete!</h3>
        <div class="hero-sub">${esc(revQuizMeta.title)}${!isHistoryPractice && solved ? ` • +${solved} Qs Daily Streak Updated` : " (Official ranking unchanged)"}</div>
        <div class="stat-grid-3" style="margin-top:14px;">
          <div class="stat-box"><div class="stat-val">${revQuizItems.length}</div><div class="stat-lbl">Total</div></div>
          <div class="stat-box"><div class="stat-val" style="color:#34d399">${right}</div><div class="stat-lbl">Right</div></div>
          <div class="stat-box"><div class="stat-val" style="color:#fb7185">${wrong}</div><div class="stat-lbl">Wrong</div></div>
        </div>
        ${!isHistoryPractice ? `<div class="muted" style="text-align:center;margin-top:8px;font-size:12px;color:#a7f3d0;">📦 Correct answers promoted to the next Leitner Box!</div>` : ""}
        ${skipped ? `<div class="muted" style="text-align:center;margin-top:6px;font-size:12px;color:#cbd5e1;">Skipped: ${skipped}</div>` : ""}
        <div class="btn-row" style="margin-top:14px;">
          <button class="btn btn-outline btn-full" onclick="exitRevisionQuiz()">&larr; ${isHistoryPractice ? "Back to Ranking" : "Back to My Stats"}</button>
        </div>
      </div>`;
    return;
  }

  if (typeof setExamChrome === "function") setExamChrome(true);

  const total = revQuizItems.length;
  const pct = Math.round(((revQuizIdx + 1) / Math.max(1, total)) * 100);
  const isFirst = revQuizIdx === 0;
  const isLast = revQuizIdx >= total - 1;
  const cardHtml = cbtBuildRevQuizCardHtml(revQuizIdx, false);
  const footerHtml = `
    <button type="button" class="btn btn-outline" ${isFirst ? "disabled" : ""} onclick="cbtRevQuizPrev()">&larr; Prev</button>
    <button type="button" class="btn ${isLast ? "btn-success" : "btn-primary"}" onclick="cbtRevQuizNext()">
      ${isLast ? "Finish Practice ✓" : "Next &rarr;"}
    </button>`;

  const existingStage = document.getElementById("cbt-rev-stage");
  const existingFooter = document.getElementById("cbt-rev-footer");
  if (existingStage && existingFooter) {
    existingStage.innerHTML = cardHtml;
    existingFooter.innerHTML = footerHtml;
    const subMeta = document.getElementById("cbt-rev-sub-meta");
    if (subMeta) subMeta.textContent = `🧠 Practice Mode • Q ${revQuizIdx + 1}/${total}`;
    const fill = view.querySelector(".exam-progress-fill");
    if (fill) fill.style.width = `${pct}%`;
    return;
  }

  view.innerHTML = `
    <div class="exam-header">
      <div class="exam-head-left">
        <button type="button" class="btn btn-sm btn-glass" onclick="exitRevisionQuiz()">&larr; Exit</button>
        <div class="exam-title-wrap">
          <div class="exam-sub-name">${esc(revQuizMeta.title || "Revision Practice")}</div>
          <div id="cbt-rev-sub-meta" class="exam-sub-meta">🧠 Practice Mode • Q ${revQuizIdx + 1}/${total}</div>
        </div>
      </div>
      <div class="exam-right-controls">
        <button type="button" class="btn btn-sm btn-success" onclick="finishRevisionQuizNow()">Finish</button>
      </div>
    </div>
    <div class="exam-progress-track">
      <div class="exam-progress-fill" style="width:${pct}%"></div>
    </div>

    <div class="exam-body">
      <div id="cbt-rev-stage" class="cbt-card-stage">${cardHtml}</div>
    </div>

    <div id="cbt-rev-footer" class="exam-footer exam-footer-2">${footerHtml}</div>
  `;
}

function cbtBuildRevQuizCardHtml(idx, isPreview = false) {
  const item = revQuizItems && revQuizItems[idx];
  if (!item || !item.q) return "";
  const total = revQuizItems.length;
  const isHistoryPractice = Boolean(revQuizMeta && revQuizMeta.backToSubId);
  const chosen = revQuizAnswers[item.uidKey] || null;
  const lBadge = !isHistoryPractice ? cbtLeitnerFormatBadgeHtml(cbtLeitnerGetState(item.uidKey)) : "";
  const isSt = typeof cbtIsQuestionStarred === "function" ? cbtIsQuestionStarred(item.uidKey, Boolean(item.examMarked)) : Boolean(item.isStarred);
  const qFmt = typeof cbtFormatQuestionHtml === "function" ? cbtFormatQuestionHtml(item.q.text) : gsMathText(item.q.text);

  const optsHtml = ["A", "B", "C", "D"]
    .map((k) => {
      let cls = "option-btn";
      if (chosen) {
        if (k === item.q.correct) cls += " opt-correct";
        else if (k === chosen && chosen !== item.q.correct) cls += " opt-wrong";
      }
      return `${gsOptStart(item.q,k)}<button type="button" class="${cls}" ${isPreview ? "" : `onclick="pickRevisionOpt('${escJs(item.uidKey)}', '${k}')"`}>
        <span class="opt-key">${k}</span>
        ${gsOptBody(item.q,k)}
      </button>${gsOptEnd(item.q,k)}`;
    })
    .join("");

  const expText = item.q.explanation ? String(item.q.explanation).trim() : "";
  const expHtml =
    chosen && expText
      ? `<div class="exp-box">${typeof cbtFormatExpHtml === "function" ? cbtFormatExpHtml(expText) : `<b>💡 Exam Notes:</b> ${gsMathText(expText)}`}</div>`
      : "";

  return `
    <div class="card">
      <div class="q-topbar">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <span class="q-num-badge">Q ${idx + 1} / ${total}</span>
          ${lBadge}
        </div>
        <button type="button" class="mark-toggle ${isSt ? "active" : ""}" ${isPreview ? "" : `onclick="toggleRevQuizItemStar(this)"`}>${isSt ? "★ Starred" : "☆ Star"}</button>
      </div>
      <div class="muted" style="font-size:12px;margin-bottom:8px;">${item.sourceBadge ? `${item.sourceBadge} • ` : ""}<b>${esc(item.subTitle)}</b></div>
      <div class="q-text" data-cbt-fmt="1">${qFmt}</div>
      ${gsFigure(item.q.img)}${gsOptLayout(item.q,optsHtml)}
      ${expHtml}
    </div>`;
}

function toggleRevQuizItemStar(btnEl) {
  if (!revQuizActive || !revQuizItems[revQuizIdx]) return;
  const item = revQuizItems[revQuizIdx];
  const sk = item.starKey || item.uidKey;
  if (!sk || typeof cbtToggleQuestionStar !== "function") return;
  const nextVal = cbtToggleQuestionStar(sk, Boolean(item.examMarked));
  item.isStarred = nextVal;
  if (btnEl) {
    btnEl.classList.toggle("active", nextVal);
    btnEl.textContent = nextVal ? "★ Starred" : "☆ Star";
  }
  showToast(nextVal ? "★ Saved to Star Vault" : "☆ Removed from Star Vault");
}

function pickRevisionOpt(uidKey, opt) {
  if (revQuizAnswers[uidKey]) return;
  haptic(12);
  if (revQuizMeta && !revQuizMeta.backToSubId && !revQuizMeta.isSkippedMode) {
    const item = revQuizItems.find((x) => x.uidKey === uidKey);
    if (item && item.q) {
      cbtLeitnerRecordOutcome(uidKey, opt === item.q.correct);
    }
  }
  revQuizAnswers[uidKey] = opt;
  if (typeof cbtSaveRevQuizReloadSnap === "function") cbtSaveRevQuizReloadSnap();
  renderRevisionQuiz();
}

/* =========================================================
   3B. ACTIVE RECALL FLASHCARD FLIP MODE (BINA OPTIONS)
   - Pehle sirf sawal dikhta hai (no A/B/C/D options!)
   - Tap karke flip karo -> Sahi Answer + Trick dikhega
   - Due cards par 'Yaad Tha / Bhool Gaya' Leitner Box update karega
   - Locked cards par safe practice-only mode (no early unlock)
========================================================= */
async function startVaultFlashcards(retryItems = null) {
  if(!cbtCanStart(true))return;
  const token=cbtViewToken();

  if(!cbtViewValid(token))return;
  const lMap = cbtLeitnerLoadMap();
  const isSkippedMode = vaultFilter === "skipped" || vaultFilter === "right";
  let pool = [];

  if (Array.isArray(retryItems) && retryItems.length) {
    pool = retryItems.slice();
  } else {
    pool=await gsStudy58(30);
    if(!pool||!cbtViewValid(token))return;
    if (!pool.length) {
      showToast("No questions available for Flashcards in this filter.", "warn");
      return;
    }

    // The normal Vault sample already has a shuffled or chapter-specific order.
    if(!gsBalanced59(vaultFilter))pool = pool.slice().sort((a, b) => {
      const sa = cbtLeitnerGetState(a.uidKey, lMap);
      const sb = cbtLeitnerGetState(b.uidKey, lMap);
      if (sa.isDue !== sb.isDue) return sa.isDue ? -1 : 1;
      if (sa.box !== sb.box) return sa.box - sb.box;
      return (sa.nextDue || 0) - (sb.nextDue || 0);
    });
  }

  revQuizItems = pool.slice(0, 30);
  revQuizIdx = 0;
  revQuizAnswers = {};
  revQuizFinished = false;
  revQuizStreakCredited = false;
  revQuizActive = true;
  revFlashMode = true;
  revFlashFlipped = false;
  revFlashFlippedMap = {};
  revQuizMeta = {
    title: Array.isArray(retryItems)
      ? `Flashcard Retry (${revQuizItems.length} Qs)`
      : `⚡ Flashcards (${revQuizItems.length} Qs)`,
    backToSubId: null,
    isSkippedMode
  };

  if (typeof cbtSaveRevQuizReloadSnap === "function") cbtSaveRevQuizReloadSnap();
  if (typeof cbtNavRecord === "function") {
    cbtNavRecord({ type: "revQuiz", finished: false });
  }
  haptic(14);
  if ((window.scrollY || 0) > 10) window.scrollTo({ top: 0, behavior: "instant" });
  renderVaultFlashcardScreen();
}

function flipVaultFlashcard() {
  if (!revQuizActive || !revFlashMode || revQuizFinished) return;
  const item = revQuizItems[revQuizIdx];
  if (!item) return;
  haptic(10);
  revFlashFlippedMap[item.uidKey] = true;
  revFlashFlipped = true;
  if (typeof cbtSaveRevQuizReloadSnap === "function") cbtSaveRevQuizReloadSnap();
  renderVaultFlashcardScreen();
}

function rateVaultFlashcard(remembered) {
  if (!revQuizActive || !revFlashMode || revQuizFinished) return;
  const item = revQuizItems[revQuizIdx];
  if (!item) return;

  haptic(remembered ? 12 : 20);
  revFlashFlippedMap[item.uidKey] = true;
  revQuizAnswers[item.uidKey] = remembered ? "right" : "wrong";
  gsRememberPractice59(item,Boolean(remembered));

  // Update Leitner Box strictly if card is Due (locked cards stay locked safely)
  if (!revQuizMeta.isSkippedMode) {
    cbtLeitnerRecordOutcome(item.uidKey, Boolean(remembered));
  }

  if (revQuizIdx < revQuizItems.length - 1) {
    revQuizIdx++;
    revFlashFlipped = cbtIsFlashCardFlipped(revQuizItems[revQuizIdx]);
    if (typeof cbtSaveRevQuizReloadSnap === "function") cbtSaveRevQuizReloadSnap();
    if ((window.scrollY || 0) > 10) window.scrollTo({ top: 0, behavior: "instant" });
    renderVaultFlashcardScreen();
  } else {
    finishVaultFlashcards();
  }
}

function finishVaultFlashcards() {
  revQuizFinished = true;
  if (!revQuizStreakCredited) {
    const solved = Object.keys(revQuizAnswers).length;
    if (solved > 0 && typeof recordDailyPracticeProgress === "function") {
      recordDailyPracticeProgress(solved,gsCredits57(revQuizItems,revQuizAnswers));
    }
    revQuizStreakCredited = true;
  }
  if (typeof cbtCloudSyncFlushNow === "function") cbtCloudSyncFlushNow();
  if (typeof cbtSaveRevQuizReloadSnap === "function") cbtSaveRevQuizReloadSnap();
  if (typeof cbtPersistSessionRoute === "function" && typeof cbtGetCurrentRenderedRoute === "function") {
    cbtPersistSessionRoute(cbtGetCurrentRenderedRoute());
  }
  renderVaultFlashcardScreen();
}

function retryForgottenFlashcards() {
  const forgotten = revQuizItems.filter((it) => revQuizAnswers[it.uidKey] === "wrong");
  if (!forgotten.length) return;
  startVaultFlashcards(forgotten);
}

function renderVaultFlashcardScreen() {
  if (!revQuizActive || !revFlashMode) return exitRevisionQuiz();
  const view = document.getElementById("main-view");

  if (revQuizFinished) {
    if (typeof setExamChrome === "function") setExamChrome(false);
    let yaad = 0, bhool = 0;
    revQuizItems.forEach((it) => {
      const r = revQuizAnswers[it.uidKey];
      if (r === "right") yaad++;
      else if (r === "wrong") bhool++;
    });
    const solved = yaad + bhool;

    view.innerHTML = `
      <div class="card hero-result-card anim-in">
        <h3>⚡ Flashcard Session Complete!</h3>
        <div class="hero-sub">${esc(revQuizMeta.title)}${solved ? ` • +${solved} Qs Daily Streak Updated` : ""}</div>
        <div class="stat-grid-3" style="margin-top:14px;">
          <div class="stat-box"><div class="stat-val">${revQuizItems.length}</div><div class="stat-lbl">Total Cards</div></div>
          <div class="stat-box"><div class="stat-val" style="color:#34d399">${yaad}</div><div class="stat-lbl">✓ Remembered</div></div>
          <div class="stat-box"><div class="stat-val" style="color:#fb7185">${bhool}</div><div class="stat-lbl">✕ Forgot</div></div>
        </div>
        <div class="btn-row" style="margin-top:14px;">
          ${
            bhool > 0
              ? `<button type="button" class="btn btn-warn btn-full" onclick="retryForgottenFlashcards()">🔄 Review ${bhool} Forgotten Cards Again</button>`
              : `<div class="chip ready" style="width:100%;text-align:center;padding:8px;">🔥 Awesome! You remembered 100% of the cards!</div>`
          }
          <button type="button" class="btn btn-outline btn-full" onclick="exitRevisionQuiz()">&larr; Back to My Stats</button>
        </div>
      </div>`;
    return;
  }

  if (typeof setExamChrome === "function") setExamChrome(true);

  const item = revQuizItems[revQuizIdx];
  const total = revQuizItems.length;
  revFlashFlipped = cbtIsFlashCardFlipped(item);
  const pct = Math.round(((revQuizIdx + (revFlashFlipped ? 0.5 : 0)) / Math.max(1, total)) * 100);
  const isFirst = revQuizIdx === 0;
  const isLast = revQuizIdx >= total - 1;
  const cardHtml = cbtBuildVaultFlashcardHtml(revQuizIdx, false);
  const footerHtml = `
    <button type="button" class="btn btn-outline" ${isFirst ? "disabled" : ""} onclick="cbtFlashPrevCard()">&larr; Prev Card</button>
    <button type="button" class="btn ${isLast ? "btn-success" : "btn-primary"}" onclick="cbtFlashNextCard()">
      ${isLast ? "Finish ✓" : "Next Card &rarr;"}
    </button>`;

  const existingStage = document.getElementById("cbt-flash-stage");
  const existingFooter = document.getElementById("cbt-flash-footer");
  if (existingStage && existingFooter) {
    existingStage.innerHTML = cardHtml;
    existingFooter.innerHTML = footerHtml;
    const subMeta = document.getElementById("cbt-flash-sub-meta");
    if (subMeta) subMeta.textContent = `Card ${revQuizIdx + 1} of ${total} • Active Recall`;
    const fill = view.querySelector(".exam-progress-fill");
    if (fill) fill.style.width = `${Math.max(4, pct)}%`;
    return;
  }

  view.innerHTML = `
    <div class="exam-header">
      <div class="exam-head-left">
        <button type="button" class="btn btn-sm btn-glass" onclick="exitRevisionQuiz()">&larr; Exit</button>
        <div class="exam-title-wrap">
          <div class="exam-sub-name">⚡ Flashcards</div>
          <div id="cbt-flash-sub-meta" class="exam-sub-meta">Card ${revQuizIdx + 1} of ${total} • Active Recall</div>
        </div>
      </div>
      <div class="exam-right-controls">
        <button type="button" class="btn btn-sm btn-success" onclick="finishVaultFlashcards()">Finish</button>
      </div>
    </div>
    <div class="exam-progress-track">
      <div class="exam-progress-fill" style="width:${Math.max(4, pct)}%"></div>
    </div>

    <div class="exam-body">
      <div id="cbt-flash-stage" class="cbt-card-stage">${cardHtml}</div>
    </div>

    <div id="cbt-flash-footer" class="exam-footer exam-footer-2">${footerHtml}</div>`;
}

function cbtBuildVaultFlashcardHtml(idx, isPreview = false) {
  const item = revQuizItems && revQuizItems[idx];
  if (!item || !item.q) return "";
  const total = revQuizItems.length;
  const isFlipped = cbtIsFlashCardFlipped(item);
  const prevRate = (revQuizAnswers && revQuizAnswers[item.uidKey]) || null;
  const lState = !revQuizMeta.isSkippedMode ? cbtLeitnerGetState(item.uidKey) : null;
  const lBadge = lState ? cbtLeitnerFormatBadgeHtml(lState) : "";
  const isSt = typeof cbtIsQuestionStarred === "function" ? cbtIsQuestionStarred(item.uidKey, Boolean(item.examMarked)) : Boolean(item.isStarred);
  const qFmt = typeof cbtFormatQuestionHtml === "function" ? cbtFormatQuestionHtml(item.q.text) : gsMathText(item.q.text);

  const lockHint =
    lState && !lState.isDue
      ? `<span class="muted" style="font-size:11px;">🔒 Practice Only (Box Lock Safe)</span>`
      : lState
      ? `<span class="muted" style="font-size:11px;color:var(--success);font-weight:700;">🔓 Due • Leitner Update ON</span>`
      : "";

  const ansText = (item.q.options && item.q.options[item.q.correct]) || "";
  const forgotStyle = prevRate === "wrong"
    ? "flex:1;padding:12px 10px;background:var(--danger);color:#fff;border-color:var(--danger);"
    : prevRate === "right"
    ? "flex:1;padding:12px 10px;opacity:0.65;"
    : "flex:1;padding:12px 10px;";
  const remStyle = prevRate === "right"
    ? "flex:1;padding:12px 10px;box-shadow:0 0 0 2px #059669;"
    : prevRate === "wrong"
    ? "flex:1;padding:12px 10px;opacity:0.65;"
    : "flex:1;padding:12px 10px;";

  const faceHtml = !isFlipped
    ? `<div style="margin-top:14px;padding:18px 14px;border:1.5px dashed var(--border);border-radius:14px;background:var(--surface-alt);text-align:center;cursor:pointer;" ${isPreview ? "" : `onclick="flipVaultFlashcard()"`}>
         <div style="font-size:12.5px;font-weight:700;color:var(--muted);margin-bottom:8px;">
           🧠 Recall the correct answer before flipping...
         </div>
         <button type="button" class="btn btn-purple btn-sm" style="pointer-events:none;">👁 Tap to Flip (Show Answer)</button>
       </div>`
    : `<div class="vault-ans-box" style="margin-top:12px;padding:12px 13px;">
         <div style="font-size:14.5px;font-weight:800;">✓ ${gsMathText(ansText)} <span style="opacity:0.75;font-size:12px;">(Option ${item.q.correct})</span></div>
         ${item.q.explanation ? `<div class="cbt-vault-exp-wrap">${typeof cbtFormatExpHtml === "function" ? cbtFormatExpHtml(item.q.explanation) : `<b>💡 Exam Notes:</b> ${gsMathText(item.q.explanation)}`}</div>` : ""}
       </div>
       <div class="btn-row" style="margin-top:12px;">
         <button type="button" class="btn btn-danger-outline" style="${forgotStyle}" ${isPreview ? "" : `onclick="rateVaultFlashcard(false)"`}>${prevRate === "wrong" ? "✕ Forgot ✓" : "✕ Forgot"}</button>
         <button type="button" class="btn btn-success" style="${remStyle}" ${isPreview ? "" : `onclick="rateVaultFlashcard(true)"`}>${prevRate === "right" ? "✓ Remembered ✓" : "✓ Remembered"}</button>
       </div>`;

  return `
    <div class="card" style="padding:16px;">
      <div class="q-topbar">
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0;">
          <span class="q-num-badge">⚡ ${idx + 1}/${total}</span>
          ${lBadge}
        </div>
        <button type="button" class="mark-toggle ${isSt ? "active" : ""}" ${isPreview ? "" : `onclick="toggleRevQuizItemStar(this)"`}>${isSt ? "★ Starred" : "☆ Star"}</button>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
        <span class="muted" style="font-size:11.5px;">${item.sourceBadge ? `${item.sourceBadge} • ` : ""}<b>${esc(item.subTitle)}</b></span>
        ${lockHint}
      </div>
      <div class="q-text" data-cbt-fmt="1" style="font-size:16px;line-height:1.55;margin-bottom:6px;cursor:pointer;" ${isPreview ? "" : `onclick="if(!cbtIsFlashCardFlipped(revQuizItems[revQuizIdx])) flipVaultFlashcard();"`}>${qFmt}</div>
      ${faceHtml}
    </div>`;
}

/* =========================================================
   4. SMART QUESTION SOLVERS & TIME BREAKDOWN MODAL
========================================================= */
function openQuestionSolversModal(subId, authorId, qId) {
  haptic(10);
  const sub = db.subjects.find((s) => s.id === subId);
  const author = getUser(authorId);
  const setObj = db.sets[`${subId}_${authorId}`];
  const qIdx = setObj ? setObj.questions.findIndex((x) => x.id === qId) : -1;
  const q = qIdx !== -1 ? setObj.questions[qIdx] : null;
  if (!sub || !q) return;

  const singleMode = typeof isSingleTest === "function" && isSingleTest(sub);
  const eligibleUsers = db.users
    .filter((u) => (singleMode ? true : u.id !== authorId))
    .map((u) => ({ user: u, att: getAttempt(subId, u.id) }))
    .filter((x) => x.att && x.att.submittedAt);

  const rightList = [];
  const wrongList = [];
  const skipList = [];

  eligibleUsers.forEach(({ user, att }) => {
    const chosen = att.answers ? att.answers[qId] || null : null;
    const spent = att.qTimes && typeof att.qTimes[qId] === "number" ? att.qTimes[qId] : null;

    if (!chosen) {
      skipList.push({ user, spent });
    } else if (chosen === q.correct) {
      rightList.push({ user, spent });
    } else {
      wrongList.push({ user, chosen, spent });
    }
  });

  rightList.sort((a, b) => {
    const ta = a.spent !== null ? a.spent : 999999;
    const tb = b.spent !== null ? b.spent : 999999;
    return ta - tb;
  });

  const timedAll = eligibleUsers.filter((x) => x.att.qTimes && typeof x.att.qTimes[qId] === "number");
  const avgSec = timedAll.length
    ? Math.round(timedAll.reduce((sum, x) => sum + (x.att.qTimes[qId] || 0), 0) / timedAll.length)
    : null;

  const rightHtml = rightList.length
    ? rightList
        .map((item, idx) => {
          const isFastest = idx === 0 && item.spent !== null && item.spent > 0;
          return `
            <div class="solver-row ${isFastest ? "solver-fastest" : ""}">
              <div style="display:flex;align-items:center;gap:8px;min-width:0;">
                <span class="solver-rank ${isFastest ? "rank-fast" : ""}">#${idx + 1}</span>
                <strong style="font-size:13.5px;">${esc(item.user.name)}</strong>
                ${isFastest ? `<span class="insight-tag insight-fast" style="margin-left:0;">⚡ Fastest</span>` : ""}
              </div>
              <span class="q-meta-pill pill-my-time" style="flex-shrink:0;">
                ⏱ <b>${item.spent !== null ? formatQTime(item.spent) : "--"}</b>
              </span>
            </div>`;
        })
        .join("")
    : `<div class="muted" style="font-size:13px;padding:8px 0;">No one has answered this question correctly yet.</div>`;

  const otherHtml = (wrongList.length || skipList.length)
    ? `<div style="margin-top:14px;padding-top:12px;border-top:1px dashed var(--border);">
         <div style="font-size:12px;font-weight:800;color:var(--muted);margin-bottom:8px;text-transform:uppercase;">Wrong / Skipped</div>
         ${wrongList
           .map(
             (item) => `
             <div class="solver-row solver-wrong-row">
               <div>
                 <strong style="font-size:13px;">${esc(item.user.name)}</strong>
                 <span class="badge" style="background:var(--danger-bg);color:var(--danger);margin-left:6px;">Opt ${item.chosen}</span>
               </div>
               <span class="muted" style="font-size:12px;font-weight:700;">⏱ ${item.spent !== null ? formatQTime(item.spent) : "--"}</span>
             </div>`
           )
           .join("")}
         ${skipList
           .map(
             (item) => `
             <div class="solver-row solver-skip-row">
               <div>
                 <strong style="font-size:13px;">${esc(item.user.name)}</strong>
                 <span class="badge badge-skip" style="margin-left:6px;">Skip</span>
               </div>
               <span class="muted" style="font-size:12px;font-weight:700;">⏱ ${item.spent !== null ? formatQTime(item.spent) : "--"}</span>
             </div>`
           )
           .join("")}
       </div>`
    : "";

  openModal(
    `Q${qIdx + 1} • Right Answer Report (${rightList.length}/${eligibleUsers.length})`,
    `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;">
       ${!singleMode ? `<span class="q-meta-pill pill-author">✍️ Set by <b>${esc(author.name)}</b></span>` : ""}
       <span class="q-meta-pill pill-my-time" style="background:var(--success-bg);color:#065f46;border-color:#a7f3d0;">✓ Ans: <b>Option ${q.correct}</b></span>
       ${avgSec !== null ? `<span class="q-meta-pill pill-avg-time">📊 Group Avg: <b>${formatQTime(avgSec)}</b></span>` : ""}
     </div>
     <div style="font-size:12px;font-weight:800;color:var(--success);margin-bottom:8px;text-transform:uppercase;">
       ✓ Answered Correctly (${rightList.length})
     </div>
     ${rightHtml}
     ${otherHtml}`
  );
}
/* =========================================================
   5. ADMIN ANSWER KEY FIX & AUTO-RECALCULATE ALL MARKS
========================================================= */
function openFixAnswerKeyModal(subId, authorId, qId) {
  if (!currentUser || currentUser.role !== "admin") return;
  haptic(10);

  const sub = db.subjects.find((s) => s.id === subId);
  const author = getUser(authorId);
  const setObj = db.sets[`${subId}_${authorId}`];
  const qIdx = setObj ? setObj.questions.findIndex((x) => x.id === qId) : -1;
  const q = qIdx !== -1 ? setObj.questions[qIdx] : null;
  if (!sub || !q) return;

  const optsPreview = ["A", "B", "C", "D"]
    .map(
      (k) => `
      <div style="font-size:12.5px;padding:6px 9px;border-radius:9px;margin-bottom:5px;border:1px solid ${k === q.correct ? "#6ee7b7" : "var(--border)"};background:${k === q.correct ? "#ecfdf5" : "var(--surface-alt)"};">
        <b>${k}:</b> ${gsMathText(q.options[k])} ${k === q.correct ? `<b style="color:var(--success);">(Current Ans)</b>` : ""}
      </div>`
    )
    .join("");

  openModal(
    `Fix Answer Key • Q${qIdx + 1} (${esc(author.name.split(" ")[0])})`,
    `<div style="font-size:13.5px;font-weight:700;margin-bottom:8px;line-height:1.45;white-space:pre-wrap;">${gsMathText(q.text)}</div>
     <div style="margin-bottom:12px;">${optsPreview}</div>

     <div class="form-group">
       <label>Select New Correct Option</label>
       <select id="fix-ans-correct">
         ${["A", "B", "C", "D"].map((k) => `<option value="${k}" ${q.correct === k ? "selected" : ""}>Option ${k}</option>`).join("")}
       </select>
     </div>

     <div class="form-group">
       <label>Solution / Correction Note (Optional)</label>
       <textarea id="fix-ans-exp" style="min-height:66px;line-height:1.4;" placeholder="e.g., Option B is correct because...">${q.explanation ? escRaw(q.explanation) : ""}</textarea>
     </div>

     <p class="muted" style="font-size:12px;margin-bottom:10px;">Saving will <b>automatically recalculate marks, Right/Wrong counts, and rankings</b> for all submitted members.</p>

     <div class="btn-row">
       <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
       <button type="button" class="btn btn-success" style="flex:1;" onclick="saveFixedAnswerKey('${escJs(subId)}', '${escJs(authorId)}', '${escJs(qId)}')">Save & Recalculate Marks</button>
     </div>`
  );
}

async function saveFixedAnswerKey(subId, authorId, qId) {
  if (!currentUser || currentUser.role !== "admin") return;
  const owner = cbtSession();
  const newCorrect = cbtAnswer(document.getElementById("fix-ans-correct").value);
  if (!newCorrect) return showToast("Invalid answer", "warn");
  const staged = new Map();
  let committed = false;
  const newExp = document.getElementById("fix-ans-exp").value.trim();

  setLoading(true, "Updating answer key & recalculating marks...");
  try {
    await loadCoreData();
    await fetchHistorySubjectData(subId);

    const sub = db.subjects.find((s) => s.id === subId);
    const setKey = `${subId}_${authorId}`;
    const setObj = db.sets[setKey];
    if (!sub || !setObj || !Array.isArray(setObj.questions)) {
      showToast("Could not load question set.", "warn");
      return;
    }

    const candidate = setObj.questions.map(q => ({ ...q }));
    if (candidate.filter(x => x.id === qId).length !== 1) throw Error("Question ID conflict");
    const q = candidate.find((x) => x.id === qId);
    if (!q) {
      showToast("Question not found.", "warn");
      return;
    }

    const oldCorrect = q.correct;
    const oldExp = q.explanation || "";
    if (newCorrect === oldCorrect && newExp === oldExp) {
      closeModal();
      showToast("No changes were made.");
      return;
    }

    q.correct = newCorrect;
    if (newExp) q.explanation = newExp;
    else delete q.explanation;

    const batch = fs.batch();
    batch.update(fs.collection("sets").doc(setKey), { questions: candidate });
    batch.update(fs.collection("subjects").doc(subId), { updatedAt: Date.now() });

    let updatedMembersCount = 0;
    if (newCorrect !== oldCorrect) {
      const submittedUserIds = Object.values(db.attemptStatuses)
        .filter((st) => st.subjectId === subId && st.submitted)
        .map((st) => st.userId);

      submittedUserIds.forEach((uidVal) => {
        const attKey = `${subId}_${uidVal}`;
        const att = db.attempts[attKey];
        if (!att || !att.submittedAt) throw Error("Attempt missing");

        const ansMap = att.answers || {};
        const sets = getEligibleSetsForUser(subId, uidVal);
        if (!sets.length || (sub.paperAuthors && sets.length !== getEligibleAuthorIdsForUser(sub,uidVal).length)) throw Error("Incomplete paper");
        let totalQ = 0, attempted = 0, correct = 0, wrong = 0;
        const byAuthor = [];

        sets.forEach(({ user, set }) => {
          let aTotal = set.questions.length, aAtt = 0, aCor = 0, aWrg = 0;
          set.questions.forEach((itemQ) => {
            const chosen = ansMap[itemQ.id];
            if (chosen) {
              aAtt++;
              if (chosen === (user.id === authorId && itemQ.id === qId ? newCorrect : itemQ.correct)) aCor++;
              else aWrg++;
            }
          });
          const aMax = round2(aTotal * sub.marksPerQ);
          const aDeduct = typeof cbtCalcNegDeduction === "function" ? cbtCalcNegDeduction(aWrg, sub.negMark) : (Math.abs(sub.negMark - 0.33) < 0.005 ? aWrg / 3 : aWrg * sub.negMark);
          const aMarks = round2(aCor * sub.marksPerQ - aDeduct);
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
        const totDeduct = typeof cbtCalcNegDeduction === "function" ? cbtCalcNegDeduction(wrong, sub.negMark) : (Math.abs(sub.negMark - 0.33) < 0.005 ? wrong / 3 : wrong * sub.negMark);
        const marks = round2(correct * sub.marksPerQ - totDeduct);
        const percent = maxMarks > 0 ? round2((marks / maxMarks) * 100) : 0;

        const newResult = {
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

        staged.set(att, newResult);
        batch.update(fs.collection("attempts").doc(attKey), { result: newResult });
        updatedMembersCount++;
      });
    }

    if (!cbtValid(owner)) return;
    await batch.commit();
    committed = true;
    if (!cbtValid(owner)) return;
    setObj.questions = candidate;
    staged.forEach((result,att) => { att.result = result; });
    statsLoadedForUid = null;
    closeModal();
    haptic(20);
    showToast(
      newCorrect !== oldCorrect
        ? `Answer updated (${oldCorrect} → ${newCorrect})! Recalculated marks for ${updatedMembersCount} members.`
        : "Exam note updated!",
      "success"
    );
    if (typeof cbtUvActive !== "undefined" && cbtUvActive && typeof cbtUvState !== "undefined" && cbtUvState && cbtUvState.source === "group" && typeof refreshHistoryReviewViewer === "function") {
      refreshHistoryReviewViewer();
    } else {
      renderHistoryReview();
    }
  } catch (err) {
    console.error(err);
    showToast(committed ? "Saved. Reload review." : "Update failed. Edit retained for retry.", "warn");
  } finally {
    setLoading(false);
  }
}
/* =========================================================
   6. AI PHOTO-TO-QUIZ GENERATOR (4 HYDROGEN FIRST + STRICT LANG & PATTERNS)
========================================================= */
let aiSelectedFiles = [];
let aiGeneratedPool = [];
let aiCachedKeyRaw = null;
let aiMode = "generate"; // 'generate' (Book/Notes) | 'extract' (PYQ Book)
// Model cache & per-(model,key) cooldowns managed by js/ai-engine.js

async function getSharedAiKeyRaw() {
  if (aiCachedKeyRaw) return aiCachedKeyRaw;
  try {
    const keyOwner57=cbtSession();
    const doc = await fs.collection("meta").doc("ai").get();
    if(!cbtValid(keyOwner57))return "";
    if (doc.exists && doc.data().geminiKey) {
      aiCachedKeyRaw = String(doc.data().geminiKey).trim();
      return aiCachedKeyRaw;
    }
  } catch (_) {}
  if (typeof cbtCloudSyncGet === "function") {
    const cloudKey = String((cbtCloudSyncGet() || {}).personalAiKey || "").trim();
    if (cloudKey) {
      aiCachedKeyRaw = cloudKey;
      return aiCachedKeyRaw;
    }
  }
  return "";
}

function parseAiKeysList(rawStr) {
  return String(rawStr || "")
    .split(/[\n,]+/)
    .map((k) => k.trim())
    .filter((k) => k.length >= 20);
}

async function saveSharedAiKey(rawKey) {
  const keys = parseAiKeysList(rawKey);
  if (!keys.length) {
    showToast("Kam se kam 1 sahi Gemini API Key paste karo!", "warn");
    return false;
  }
  const cleanValue = keys.join(", ");
  const owner57=cbtSession();
  setLoading(true, "Saving AI Key...");
  try {
    try {
      await fs.collection("meta").doc("ai").set({
        geminiKey: cleanValue,
        updatedAt: Date.now(),
        updatedBy: currentUser.id
      });
      if(!cbtValid(owner57))return false;
      aiCachedKeyRaw = cleanValue;
      aiLiveModelsCache = { key: "", tier1: [], judge: [], tier2: [] };
      aiLastGoodMainModel = "";
      aiModelCooldown = {};
      if (typeof aiModelKeyCooldown !== "undefined") aiModelKeyCooldown = {};
      if (typeof aiModelKeyDailyDead !== "undefined") aiModelKeyDailyDead = {};
      showToast(`${keys.length} AI Key save ho gayi! Ab sabhi dost Photo → AI use kar sakte hain.`, "success");
      return true;
    } catch (cloudErr) {
      if(!cbtValid(owner57))return false;
      aiCachedKeyRaw=cleanValue;
      showToast("Cloud save failed. Key usable in this session only.","warn");
      return false;
    }
  } finally {
    setLoading(false);
  }
}

async function openAiPhotoQuizModal() {
  if (!builderSubjectId) return;
  const sub = db.subjects.find((s) => s.id === builderSubjectId);
  if (!sub || sub.status !== "draft") return;

  haptic(12);
  aiSelectedFiles = [];
  aiGeneratedPool = [];
  aiMode = "generate";

  const rawKey = await getSharedAiKeyRaw();
  const keyCount = parseAiKeysList(rawKey).length;
  const isAdmin = currentUser && currentUser.role === "admin";

  openModal(
    "📸 Photo → Auto Quiz AI",
    `<div class="ai-header-bar">
       <span class="ai-status-pill ${keyCount ? "ai-ready" : "ai-missing"}">
         ${keyCount ? `⚡ 4 Hydrogen Ready (${keyCount} ${keyCount > 1 ? "Keys" : "Key"})` : "⚠️ AI Key Set Nahi Hai"}
       </span>
       ${
         isAdmin || !keyCount
           ? `<button type="button" class="btn btn-sm btn-outline" onclick="toggleAiKeyBox()">⚙️ API Key</button>`
           : ""
       }
     </div>

     <div id="ai-key-box" class="ai-key-box ${keyCount ? "hidden" : ""}">
       <div style="font-size:12.5px;font-weight:800;margin-bottom:6px;">Free Gemini API Key Setup (Multi-Key Supported)</div>
       <p class="muted" style="font-size:11.5px;margin-bottom:8px;">
         1 key daalo ya 2–3 doston ki free keys <b>comma (,)</b> laga kar daal do — ek key par limit aate hi app khud doosri key use kar lega.
       </p>
       <div style="display:flex;gap:6px;">
         <input type="password" id="ai-key-input" placeholder="AIzaSy..., AIzaSy..." value="${esc(rawKey)}" />
         <button type="button" class="btn btn-sm btn-success" onclick="handleSaveAiKeyClick()">Save</button>
       </div>
     </div>

     <div class="ai-mode-grid">
       <button type="button" id="ai-mode-gen" class="ai-mode-btn active" onclick="setAiMode('generate')">
         <div class="ai-mode-title">📖 Book / Notes</div>
         <div class="ai-mode-sub">Book/Notes se naye MCQs banao</div>
       </button>
       <button type="button" id="ai-mode-ext" class="ai-mode-btn" onclick="setAiMode('extract')">
         <div class="ai-mode-title">🎯 PYQ Extractor</div>
         <div class="ai-mode-sub">Printed MCQs photo se copy karo</div>
       </button>
     </div>

     <label class="ai-upload-zone" for="ai-file-input">
       <div style="font-size:22px;margin-bottom:3px;">📷</div>
       <div style="font-weight:800;font-size:13.5px;color:var(--navy);">Book / Notes ke 1–4 Pages ya PDF Chuno</div>
       <div class="muted" style="font-size:11.5px;margin-top:2px;">Camera, Gallery ya direct PDF file select karo</div>
       <input type="file" id="ai-file-input" accept="image/*,application/pdf" multiple class="hidden" onchange="handleAiFilesPicked(this)" />
     </label>
     <div id="ai-thumb-grid" class="ai-thumb-grid"></div>

     <div class="grid-2" id="ai-gen-controls">
       <div class="form-group">
         <label>Kitne Questions Banane Hain?</label>
         <select id="ai-q-count">
           <option value="10">10 Best Questions</option>
           <option value="15">15 Best Questions</option>
           <option value="25" selected>25 Exam-Level Qs (1 Shot)</option>
           <option value="35">35 Questions (25 + 10)</option>
           <option value="50">50 Full Practice Qs (25 + 25)</option>
         </select>
       </div>
       <div class="form-group">
         <label>Output Language</label>
         <select id="ai-q-lang">
           <option value="Hindi">Hindi (Devanagari Only)</option>
           <option value="English">English (100% Pure English)</option>
           <option value="Same as photo">Same as Book Page</option>
         </select>
       </div>
     </div>

     <div class="grid-2">
       <div class="form-group" id="ai-diff-wrap">
         <label>Exam Level / Pattern</label>
         <select id="ai-q-level">
           <option value="ssc">SSC / Railway Exam-Level (Mixed)</option>
           <option value="hard">Hard Tier-2 (Statement & Matching)</option>
           <option value="fast">Fast Revision (Crisp One-Liners)</option>
         </select>
       </div>
       <div class="form-group">
         <label>AI Quality Engine</label>
         <select id="ai-model-pref">
           <option value="smart" selected>Auto: 4 Hydrogen First (Backup ON)</option>
           <option value="strict">Strict: Sirf 4 Hydrogen / Tier-1 (No Lite)</option>
         </select>
       </div>
     </div>

     <div class="form-group">
       <label>Topic Tag (Optional)</label>
       <input type="text" id="ai-q-topic" placeholder="Jaise: Polity / PYQ" />
     </div>

     <div id="ai-progress-note" class="hidden" style="margin-bottom:10px;"></div>

     <div class="btn-row" style="margin-top:4px;">
       <button type="button" id="btn-run-ai-gen" class="btn btn-ai-magic btn-full" onclick="runAiPhotoGeneration()">
         ✨ Photo Se Questions Banao
       </button>
     </div>

     <div style="margin-top:10px;text-align:center;">
       <button type="button" class="btn btn-sm btn-outline btn-full" onclick="toggleProAppFallback()">
         ⚡ Free API Busy Ho? Gemini App (Pro) Se 1-Click Import Karo
       </button>
     </div>

     <div id="ai-pro-fallback" class="ai-key-box hidden" style="margin-top:10px;">
       <div style="font-size:12.5px;font-weight:800;margin-bottom:4px;">⚡ Zero-Fail Pro Plan B (Gemini App → Direct Import)</div>
       <p class="muted" style="font-size:11.5px;margin-bottom:8px;">
         1) Prompt Copy karo → 2) Gemini App me photo + prompt bhejo → 3) Answer copy karke neeche paste karo aur Import dabao.
       </p>
       <button type="button" class="btn btn-sm btn-primary btn-full" style="margin-bottom:8px;" onclick="copyProAiPrompt()">
         📋 Copy Super Prompt (Selected Level & Language)
       </button>
       <textarea id="ai-pro-paste-in" style="min-height:95px;font-size:12px;line-height:1.4;" placeholder="Gemini App se aaya hua JSON ya questions yahan paste karo..."></textarea>
       <button type="button" class="btn btn-sm btn-success btn-full" style="margin-top:6px;" onclick="importFromProAppOutput()">
         ✓ Import Questions To Preview
       </button>
     </div>

     <div id="ai-preview-wrap" class="hidden" style="margin-top:14px;"></div>`
  );
}

function toggleAiKeyBox() {
  const el = document.getElementById("ai-key-box");
  if (el) el.classList.toggle("hidden");
}

function toggleProAppFallback() {
  const el = document.getElementById("ai-pro-fallback");
  if (el) el.classList.toggle("hidden");
}

async function handleSaveAiKeyClick() {
  const val = document.getElementById("ai-key-input").value.trim();
  const ok = await saveSharedAiKey(val);
  if (ok) openAiPhotoQuizModal();
}

function setAiMode(mode) {
  haptic(8);
  aiMode = mode;
  document.getElementById("ai-mode-gen").classList.toggle("active", mode === "generate");
  document.getElementById("ai-mode-ext").classList.toggle("active", mode === "extract");
  const countEl = document.getElementById("ai-q-count");
  const diffWrap = document.getElementById("ai-diff-wrap");
  const btn = document.getElementById("btn-run-ai-gen");

  if (mode === "extract") {
    if (countEl) countEl.parentElement.classList.add("hidden");
    if (diffWrap) diffWrap.classList.add("hidden");
    if (btn) btn.textContent = "🎯 Photo Se Saare MCQs Extract Karo";
  } else {
    if (countEl) countEl.parentElement.classList.remove("hidden");
    if (diffWrap) diffWrap.classList.remove("hidden");
    if (btn) btn.textContent = "✨ Photo Se Questions Banao";
  }
}

function handleAiFilesPicked(inputEl) {
  const picked = Array.from(inputEl.files || []);
  if (!picked.length) return;

  picked.forEach((f) => {
    if (aiSelectedFiles.length < 4) aiSelectedFiles.push(f);
  });
  if (picked.length > 4 || aiSelectedFiles.length >= 4) {
    showToast("Ek baar me max 4 pages select kar sakte ho.");
  }
  inputEl.value = "";
  renderAiThumbnails();
}

function removeAiFile(idx) {
  aiSelectedFiles.splice(idx, 1);
  renderAiThumbnails();
}

function createSmallThumbDataUrl(file, maxDim = 200, quality = 0.62) {
  if (!file) return Promise.resolve("");
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name || "")) return Promise.resolve("__PDF__");
  if (file._thumbUrl) return Promise.resolve(file._thumbUrl);
  return new Promise((resolve) => {
    const objUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        let w = img.width || maxDim;
        let h = img.height || maxDim;
        if (w > maxDim || h > maxDim) {
          if (w >= h) {
            h = Math.max(1, Math.round((h * maxDim) / w));
            w = maxDim;
          } else {
            w = Math.max(1, Math.round((w * maxDim) / h));
            h = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        file._thumbUrl = dataUrl;
        URL.revokeObjectURL(objUrl);
        resolve(dataUrl);
      } catch (_) {
        URL.revokeObjectURL(objUrl);
        resolve("");
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      resolve("");
    };
    img.src = objUrl;
  });
}

async function renderAiThumbnails() {
  const grid = document.getElementById("ai-thumb-grid");
  if (!grid) return;
  if (!aiSelectedFiles.length) {
    grid.innerHTML = "";
    return;
  }
  const filesSnap = aiSelectedFiles.slice();
  const urls = await Promise.all(filesSnap.map((f) => createSmallThumbDataUrl(f)));
  if (grid !== document.getElementById("ai-thumb-grid")) return;
  grid.innerHTML = filesSnap
    .map((f, idx) => {
      const src = urls[idx];
      return `
        <div class="ai-thumb-item">
          ${src === "__PDF__" ? `<div style="color:#fde68a;font-size:11px;font-weight:800;padding:10px 4px;text-align:center;word-break:break-word;">📄 PDF<br/>${esc((f.name||"").slice(0,12))}</div>` : src ? `<img src="${src}" alt="Page ${idx + 1}" decoding="async" />` : `<div style="color:#fff;font-size:11px;padding:12px;text-align:center;">Page ${idx + 1}</div>`}
          <span class="ai-thumb-num">P${idx + 1}</span>
          <button type="button" class="ai-thumb-del" onclick="removeAiFile(${idx})">&times;</button>
        </div>`;
    })
    .join("");
}

function compressImageForAi(file, maxDim = 1150, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Photo read nahi ho payi."));
    reader.onload = (ev) => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w >= h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        resolve({
          mimeType: "image/jpeg",
          data: dataUrl.split(",")[1]
        });
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function recoverPartialJsonObjects(str) {
  const items = [];
  let depth = 0;
  let start = -1;
  let inStr = false;
  let escaped = false;

  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0 && start !== -1) {
        const chunk = str.slice(start, i + 1);
        try {
          const obj = JSON.parse(chunk);
          if (obj && typeof obj === "object") items.push(obj);
        } catch (_) {}
        start = -1;
      }
    }
  }
  return items;
}

function extractJsonArrayFromAiText(rawText) {
  const cleaned = String(rawText || "")
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  let parsed = null;
  try {
    parsed = JSON.parse(cleaned);
  } catch (_) {
    const start = cleaned.indexOf("[");
    const end = cleaned.lastIndexOf("]");
    if (start !== -1 && end !== -1 && end > start) {
      try {
        parsed = JSON.parse(cleaned.slice(start, end + 1));
      } catch (__) {
        parsed = recoverPartialJsonObjects(cleaned);
      }
    } else {
      parsed = recoverPartialJsonObjects(cleaned);
    }
  }

  if (!Array.isArray(parsed)) return [];

  return parsed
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
      const explanation = String(item.explanation || item.trick || item.exp || "").trim();
      const topic = String(item.topic || "").trim();

      if (!text || !A || !B || !C || !D || !["A", "B", "C", "D"].includes(correct)) return null;
      return {
        id: uid("q"),
        text,
        options: { A, B, C, D },
        correct,
        ...(topic ? { topic } : {}),
        ...(explanation ? { explanation } : {}),
        _checked: true
      };
    })
    .filter(Boolean);
}

/* --- STRICT LANGUAGE & EXAM PATTERN BUILDERS --- */
function buildLanguageDirective(lang) {
  if (lang === "English") {
    return `NON-NEGOTIABLE LANGUAGE RULE — 100% ENGLISH ONLY:
- Even if the attached book/notes image is written in Hindi (Devanagari), you MUST translate ALL facts, terms, questions, options (A, B, C, D), topics, and explanations into crisp, standard Indian competitive-exam English (like SSC CGL / UPSC English-medium papers).
- STRICTLY FORBIDDEN: Do NOT output any Devanagari/Hindi characters or Hinglish words anywhere in the JSON.`;
  }
  if (lang === "Hindi") {
    return `NON-NEGOTIABLE LANGUAGE RULE — 100% HINDI (DEVANAGARI) ONLY:
- Even if the attached book/notes image is in English, write ALL questions, options (A, B, C, D), topics, and explanations in pure, clear exam-standard Hindi (Devanagari script), like official SSC/RRB Hindi-medium papers.`;
  }
  return `LANGUAGE RULE: Match the exact primary language printed on the uploaded book/notes page(s).`;
}

function buildPatternBlueprint(levelKey) {
  if (levelKey === "hard") {
    return `EXAM PATTERN — HARD TIER-2 LEVEL (STATEMENT, MATCHING & TRICKY):
- ZERO simple/obvious one-liners allowed. Every question must test deep reading and precision.
- Follow this exact question-type mix across the set:
  1) ~40% Multi-Statement Questions: Give 2 or 3 numbered statements separated by newlines (e.g., "1. ...\\n2. ...") and ask which statement(s) are correct or incorrect (Options like: Only 1 / Only 2 / Both 1 and 2 / Neither 1 nor 2).
  2) ~25% Match the Pairs / Identify the Incorrect Pair: Pair items, articles, years, or authors cleanly with newlines and ask for the correct code or wrong pair.
  3) ~20% Assertion (A) & Reason (R) OR Exception-based ("Which of the following is NOT true about...").
  4) ~15% Chronological Sequence / Multi-fact tricky application questions.
- Distractors MUST be close traps (adjacent articles, nearby years, similar names/committees) so guessing fails.`;
  }

  if (levelKey === "fast") {
    return `EXAM PATTERN — FAST ONE-LINER REVISION:
- 100% crisp, short, direct one-liner recall questions (maximum 1–2 short lines per question).
- NO long multi-statement or heavy matching blocks.
- Cover maximum unique dates, articles, names, capitals, formulas, and highlighted boxes across the entire page for high-speed revision.
- Keep all 4 options short, clean, and realistic.`;
  }

  return `EXAM PATTERN — SSC CGL / CHSL / RRB NTPC REAL EXAM MIX:
- Build a realistic SSC/RRB exam mix across the set (DO NOT make all questions the same style):
  1) ~40% Sharp Factual & Twisted Questions (exact dates, articles, founders, amendments, exceptions, cause-effect).
  2) ~25% Negative / Elimination Questions ("Which of the following is NOT correct / incorrectly matched?").
  3) ~20% Statement-based Questions (2 concise statements with newline, asking Only 1 / Only 2 / Both / Neither).
  4) ~15% Chronological Order or Match-the-Pairs Questions.`;
}

function cbtBuildExamNotesPromptRule() {
  return `EXAM NOTES ("explanation") RULES (2–3 CRISP BULLETS, 35–48 WORDS TOTAL):
- Format as 2–3 short newline-separated bullets starting with "• " (e.g., "• Point 1\\n• Point 2\\n• Point 3").
- Bullet 1: Directly confirm WHY the answer is right using the actual concept/term (NEVER write "Option A/B/C/D" or just repeat the question).
- Bullet 2–3: Add 1–2 high-yield related static exam facts frequently asked in SSC / RRB / BPSC on this exact topic (year, article, river/pass link, SI unit, founder, contrast pair, etc.).
- For Maths / Reasoning numericals: Write the direct formula + crisp 2-step shortcut instead of GK facts.
- STRICT ACCURACY: Include ONLY 100% verified textbook/static facts — NEVER guess uncertain rankings, figures, or unverified current affairs. Keep total strictly under 48 words.`;
}

function buildGenerationPrompts(batchSize, lang, levelKey, avoidLines, forProCopy = false) {
  const langRule = buildLanguageDirective(lang);
  const patternRule = buildPatternBlueprint(levelKey);

  const systemPrompt = `You are a senior Indian competitive exam (SSC CGL, CHSL, RRB NTPC, BPSC) paper setter.
${langRule}
You strictly follow the requested exam pattern, never repeat question templates or facts, NEVER use LaTeX or $...$ (always use clean plain Unicode symbols like ×, ², °, θ, √, H₂O), and ALWAYS return ONLY a valid JSON array.`;

  const userPrompt = `Carefully read EVERY paragraph, line, table, date, article, name, and box from top to bottom of the attached study page image(s).
Generate EXACTLY ${batchSize} distinct, high-value MCQs strictly grounded in the facts on these page(s).

${patternRule}

REAL CBT EXAM LAYOUT & LINE-BREAK RULES (MANDATORY):
- Statement / Assertion-Reason Questions: ALWAYS put "\n" before EVERY statement and before the final question line. Example:
  "निम्नलिखित कथनों पर विचार कीजिए:\nकथन 1: ...\nकथन 2: ...\nउपर्युक्त में से कौन-सा/से कथन सही है/हैं?"
- Match-the-Pairs Questions: NEVER squash pairs into a single paragraph! ALWAYS use clean List-I / List-II (या सूची-I / सूची-II) with "\n" before every item, e.g.:
  "निम्नलिखित को सुमेलित कीजिए:\nसूची-I:\n1. जोजिला\n2. बनिहाल\n3. फोटुला\n4. खर्दुंगला\nसूची-II:\nक. लद्दाख श्रेणी\nख. जास्कर श्रेणी\nग. पीरपंजाल श्रेणी\nघ. वृहद हिमालय\nनीचे दिए गए कूट से सही उत्तर चुनिए:"
- Chronological / Numbered Lists: ALWAYS put "\n" before 1., 2., 3., 4. and before the closing question line.

ANTI-REPETITION & QUALITY RULES:
1. Scan the page systematically from top to bottom so EVERY question tests a DIFFERENT fact/line — NEVER ask two questions on the same fact in different words.
2. Vary your sentence openings (Who / When / What / Under which / Identify the incorrect pair / Consider the following statements / Arrange in chronological order). NEVER start more than 2 questions in a row with the same opening phrase.
3. Make the 3 wrong options realistic and close to the right answer.
4. Distribute correct answers randomly across A, B, C, and D. Follow the EXAM NOTES rules below for "explanation".
5. ${lang === "English" ? "REMINDER: Output 100% pure ENGLISH only — translate all Hindi text from the photo into English." : lang === "Hindi" ? "REMINDER: Output 100% pure HINDI (Devanagari) only." : "REMINDER: Match the photo's language."}${avoidLines}

${cbtBuildExamNotesPromptRule()}${forProCopy ? `

Return ONLY a valid JSON array with exact keys:
[{"text":"Question text (use \\n for statements/lists)","options":{"A":"...","B":"...","C":"...","D":"..."},"correct":"B","topic":"short topic","explanation":"• Direct concept confirming answer\\n• High-yield related exam fact 1\\n• High-yield related exam fact 2"}]` : ""}
Use \n inside "text" for statements/lists and "• " separated by \n inside "explanation".`;

  return { systemPrompt, userPrompt };
}

// getLiveGeminiModels & callGeminiVisionBatch are provided by js/ai-engine.js

function buildSmartBatches(total) {
  if (total <= 25) return [total];
  return [25, total - 25];
}

async function runAiPhotoGeneration() {
  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    document.getElementById("ai-key-box").classList.remove("hidden");
    showToast("Pehle apni free Gemini API Key save karo!", "warn");
    return;
  }

  if (!aiSelectedFiles.length) {
    showToast("Pehle book ya notes ka kam se kam 1 photo chuno!", "warn");
    return;
  }

  const targetCount = parseInt(document.getElementById("ai-q-count").value, 10) || 25;
  const lang = document.getElementById("ai-q-lang").value;
  const levelKey = document.getElementById("ai-q-level").value;
  const modelPref = document.getElementById("ai-model-pref").value || "smart";
  const commonTopic = document.getElementById("ai-q-topic").value.trim();

  const noteEl = document.getElementById("ai-progress-note");
  const btn = document.getElementById("btn-run-ai-gen");
  btn.disabled = true;
  noteEl.classList.remove("hidden");
  aiGeneratedPool = [];

  const startedMs = Date.now();
  let statusText = "⏳ Photo ready ho rahi hai...";
  let lastUsedModel = "";

  noteEl.innerHTML = `<div class="chip" style="width:100%;text-align:center;"><span id="ai-live-msg"></span> (<span id="ai-live-sec">0</span>s)</div>`;
  const updateLiveBanner = () => {
    const sec = Math.floor((Date.now() - startedMs) / 1000);
    const msgEl = document.getElementById("ai-live-msg");
    const secEl = document.getElementById("ai-live-sec");
    if (msgEl && secEl) {
      msgEl.textContent = statusText;
      secEl.textContent = String(sec);
    }
  };
  updateLiveBanner();
  const liveClock = setInterval(updateLiveBanner, 1000);

  try {
    const imageParts = typeof prepareMediaPartsForAi === "function" ? await prepareMediaPartsForAi(aiSelectedFiles) : await Promise.all(aiSelectedFiles.map((f) => compressImageForAi(f)));

    if (aiMode === "extract") {
      const langRule = buildLanguageDirective(lang);
      const sysPrompt = `You are an expert Indian Competitive Exam MCQ digitizer. ${langRule} Return ONLY a valid JSON array.`;
      const usrPrompt = `Extract EVERY printed objective MCQ from these book/test page image(s).
Keep exact options (A, B, C, D), provide the 100% factually correct option in "correct", and write crisp exam-value notes in "explanation".
${cbtBuildExamNotesPromptRule()}
${lang === "English" ? "Translate all Hindi questions and options into 100% pure English." : ""}
Return ONLY a valid JSON array: [{"text":"...","options":{"A":"...","B":"...","C":"...","D":"..."},"correct":"A","topic":"short topic","explanation":"• Direct answer concept\\n• High-yield related exam fact 1\\n• High-yield related exam fact 2"}]`;

      const resObj = await callGeminiVisionBatch(apiKeys, imageParts, sysPrompt, usrPrompt, modelPref, (model, tag) => {
        statusText = `🎯 ${model} (${tag}) MCQs extract kar raha hai...`;
        updateLiveBanner();
      }, 0, {
        thinkingLevel: "LOW",
        thinkingBudget: 1024,
        onStreamProgress: (cnt, model) => {
          statusText = `🎯 ${model} • ${cnt} MCQs extract ho gaye...`;
          updateLiveBanner();
        }
      });
      lastUsedModel = resObj.usedModel;
      const extracted = resObj.questions;
      if (commonTopic) extracted.forEach((q) => { q.topic = commonTopic; });
      aiGeneratedPool = extracted;
    } else {
      const batches = buildSmartBatches(targetCount);
      const seenTexts = new Set();

      for (let b = 0; b < batches.length; b++) {
        const batchSize = batches[b];
        const avoidLines = aiGeneratedPool.length
          ? `\n\nALREADY GENERATED — DO NOT REPEAT ANY OF THESE FACTS OR QUESTIONS:\n${aiGeneratedPool.map((q, i) => `${i + 1}. ${q.text.slice(0, 85)}`).join("\n")}`
          : "";

        const { systemPrompt, userPrompt } = buildGenerationPrompts(batchSize, lang, levelKey, avoidLines);

        try {
          const vThinkLvl = levelKey === "fast" ? "LOW" : "MEDIUM";
          const resObj = await callGeminiVisionBatch(apiKeys, imageParts, systemPrompt, userPrompt, modelPref, (model, tag) => {
            const batchTag = batches.length > 1 ? ` [Batch ${b + 1}/${batches.length}]` : "";
            statusText = `🧠 ${model} (${tag})${batchTag} ${batchSize} Qs bana raha hai...`;
            updateLiveBanner();
          }, b, {
            thinkingLevel: vThinkLvl,
            thinkingBudget: vThinkLvl === "LOW" ? 1024 : 2048,
            onStreamProgress: (cnt, model) => {
              const doneAll = aiGeneratedPool.length + Math.min(cnt, batchSize);
              statusText = `🧠 ${model} • ${doneAll}/${targetCount} Qs ban rahe hain...`;
              updateLiveBanner();
            }
          });

          lastUsedModel = resObj.usedModel;
          resObj.questions.forEach((q) => {
            const sig = q.text.toLowerCase().replace(/\s+/g, " ").trim();
            if (!seenTexts.has(sig)) {
              seenTexts.add(sig);
              if (commonTopic) q.topic = commonTopic;
              aiGeneratedPool.push(q);
            }
          });

          if (aiGeneratedPool.length > 0) renderAiPreviewList();
        } catch (batchErr) {
          if (aiGeneratedPool.length > 0) {
            const sec = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
            noteEl.innerHTML = `<div class="chip ready" style="width:100%;text-align:center;">✓ ${aiGeneratedPool.length} Questions (${lastUsedModel}) ${sec}s me ready! Inhe Save kar lo.</div>`;
            haptic(18);
            return;
          }
          throw batchErr;
        }
      }
    }

    if (!aiGeneratedPool.length) {
      throw new Error("Photo clear nahi padh paya. Saaf/seedhi photo upload karke dobara try karo.");
    }
    if (aiMode === "generate" && typeof cbtRandomizeGeneratedQuiz === "function") {
      aiGeneratedPool = cbtRandomizeGeneratedQuiz(aiGeneratedPool, { shuffleOrder: true, balanceOptions: true });
    }

    const totalSec = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
    noteEl.innerHTML = `<div class="chip ready" style="width:100%;text-align:center;">🚀 ${aiGeneratedPool.length} Qs Ready via <b>${esc(lastUsedModel)}</b> (${totalSec}s)! Neeche Save dabao.</div>`;
    haptic(20);
    renderAiPreviewList();
  } catch (err) {
    console.error(err);
    noteEl.innerHTML = `<div class="bulk-error-box">${esc(err.message || "AI generation fail ho gaya.")}</div>`;
    const fb = document.getElementById("ai-pro-fallback");
    if (fb) fb.classList.remove("hidden");
    showToast(err.message || "AI fail ho gaya.", "warn");
  } finally {
    clearInterval(liveClock);
    btn.disabled = false;
  }
}

async function copyProAiPrompt() {
  const count = parseInt(document.getElementById("ai-q-count").value, 10) || 25;
  const lang = document.getElementById("ai-q-lang").value;
  const levelKey = document.getElementById("ai-q-level").value;

  let promptText = "";
  if (aiMode === "extract") {
    promptText = `${buildLanguageDirective(lang)}\nExtract ALL objective MCQs from these book page photos with accurate answers and crisp 2–3 bullet Exam Notes.\n${cbtBuildExamNotesPromptRule()}\nReturn ONLY a valid JSON array:\n[{"text":"Question","options":{"A":"...","B":"...","C":"...","D":"..."},"correct":"A","topic":"Topic","explanation":"• Direct answer concept\\n• High-yield related exam fact 1\\n• High-yield related exam fact 2"}]`;
  } else {
    const { systemPrompt, userPrompt } = buildGenerationPrompts(count, lang, levelKey, "", true);
    promptText = `${systemPrompt}\n\n${userPrompt}`;
  }

  try {
    await navigator.clipboard.writeText(promptText);
    haptic(15);
    showToast("Super Prompt copy ho gaya! Ab Gemini App me photo ke saath paste karo.", "success");
  } catch (_) {
    const box = document.getElementById("ai-pro-paste-in");
    if (box) {
      box.value = promptText;
      box.select();
      showToast("Text box se copy kar lo.");
    }
  }
}

function importFromProAppOutput() {
  const raw = (document.getElementById("ai-pro-paste-in").value || "").trim();
  const commonTopic = (document.getElementById("ai-q-topic").value || "").trim();
  if (!raw) {
    showToast("Pehle Gemini App ka output yahan paste karo!", "warn");
    return;
  }

  let list = extractJsonArrayFromAiText(raw);
  if (!list.length && typeof parseBulkText === "function") {
    const bulk = parseBulkText(raw, commonTopic);
    list = bulk.valid.map((q) => ({ ...q, _checked: true }));
  }

  if (!list.length) {
    showToast("Format samajh nahi aaya — Gemini App ka JSON output poora copy karke paste karo.", "warn");
    return;
  }

  if (commonTopic) list.forEach((q) => { q.topic = commonTopic; });
  aiGeneratedPool = list;
  const noteEl = document.getElementById("ai-progress-note");
  if (noteEl) {
    noteEl.classList.remove("hidden");
    noteEl.innerHTML = `<div class="chip ready" style="width:100%;text-align:center;">✓ ${list.length} Pro Questions Import Ho Gaye! Neeche Save dabao.</div>`;
  }
  haptic(20);
  renderAiPreviewList();
}

function updateAiPreviewCounters() {
  const checkedCount = aiGeneratedPool.filter((q) => q._checked).length;
  const total = aiGeneratedPool.length;
  const hdr = document.getElementById("ai-preview-count-hdr");
  if (hdr) hdr.textContent = `Generated Preview (${checkedCount}/${total} Selected)`;
  const tog = document.getElementById("ai-toggle-all-btn");
  if (tog) tog.textContent = checkedCount === total ? "Unselect All" : "Select All";
  const saveBtn = document.getElementById("ai-save-sel-btn");
  if (saveBtn) saveBtn.textContent = `✓ Save ${checkedCount} Questions To My Draft`;
}

function toggleAiPreviewItem(idx, cbEl) {
  if (!aiGeneratedPool[idx]) return;
  aiGeneratedPool[idx]._checked = Boolean(cbEl.checked);
  const lbl = cbEl.closest(".ai-q-check-item");
  if (lbl) lbl.classList.toggle("selected", aiGeneratedPool[idx]._checked);
  updateAiPreviewCounters();
}

function renderAiPreviewList() {
  const wrap = document.getElementById("ai-preview-wrap");
  if (!wrap) return;
  wrap.classList.remove("hidden");

  const checkedCount = aiGeneratedPool.filter((q) => q._checked).length;

  wrap.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <strong id="ai-preview-count-hdr" style="font-size:13.5px;">Generated Preview (${checkedCount}/${aiGeneratedPool.length} Selected)</strong>
      <button type="button" id="ai-toggle-all-btn" class="btn btn-sm btn-outline" onclick="toggleAllAiChecked()">
        ${checkedCount === aiGeneratedPool.length ? "Unselect All" : "Select All"}
      </button>
    </div>

    <div class="bulk-preview-list" style="max-height:260px;">
      ${aiGeneratedPool
        .map(
          (q, idx) => `
          <label class="ai-q-check-item ${q._checked ? "selected" : ""}">
            <input type="checkbox" ${q._checked ? "checked" : ""} onchange="toggleAiPreviewItem(${idx}, this)" />
            <div style="flex:1;min-width:0;">
              <div style="font-weight:700;font-size:12.5px;line-height:1.45;white-space:pre-wrap;">Q${idx + 1}. ${gsMathText(q.text)}</div>
              <div class="muted" style="font-size:11px;margin-top:3px;">
                A: ${gsMathText(q.options.A)} | B: ${gsMathText(q.options.B)} | C: ${gsMathText(q.options.C)} | D: ${gsMathText(q.options.D)}
              </div>
              <div style="font-size:11.5px;margin-top:3px;color:var(--success);font-weight:800;">
                ✓ Ans: ${q.correct} ${q.topic ? `• ${esc(q.topic)}` : ""}
              </div>
              ${q.explanation ? `<div class="muted" style="font-size:11px;margin-top:2px;">💡 ${gsMathText(q.explanation)}</div>` : ""}
            </div>
          </label>`
        )
        .join("")}
    </div>

    <button type="button" id="ai-save-sel-btn" class="btn btn-success btn-full" onclick="saveAiGeneratedQuestions()">
      ✓ Save ${checkedCount} Questions To My Draft
    </button>
  `;
}

function toggleAllAiChecked() {
  const allOn = aiGeneratedPool.every((q) => q._checked);
  const nextVal = !allOn;
  aiGeneratedPool.forEach((q) => { q._checked = nextVal; });
  document.querySelectorAll("#ai-preview-wrap .ai-q-check-item").forEach((lbl) => {
    lbl.classList.toggle("selected", nextVal);
    const cb = lbl.querySelector('input[type="checkbox"]');
    if (cb) cb.checked = nextVal;
  });
  updateAiPreviewCounters();
}

async function saveAiGeneratedQuestions() {
  const chosen = aiGeneratedPool.filter((q) => q._checked);
  if (!chosen.length) {
    showToast("Kam se kam 1 question select karo!", "warn");
    return;
  }

  const mySet = getSet(builderSubjectId, currentUser.id);
  chosen.forEach((q) => {
    const cleanQ = {
      id: q.id || uid("q"),
      text: q.text,
      options: q.options,
      correct: q.correct
    };
    if (q.topic) cleanQ.topic = q.topic;
    if (q.explanation) cleanQ.explanation = q.explanation;
    mySet.questions.push(cleanQ);
  });

  setLoading(true, `Saving ${chosen.length} AI questions...`);
  try {
    await saveMySetToCloud(builderSubjectId);
    closeModal();
    haptic(22);
    showToast(`🔥 ${chosen.length} AI Questions tumhare Draft me save ho gaye!`, "success");
    renderBuilderView();
  } catch (err) {
    console.error(err);
    showToast("Save fail ho gaya, internet check karo.", "warn");
  } finally {
    setLoading(false);
  }
}
/* =========================================================
   7. PERSONAL SELF-QUIZ (100% PRIVATE AI REVISION + HISTORY)
========================================================= */
let pqCache = { uid: "", list: [] };
let pqFiles = [];
let pqCreatorTab = "ai"; // 'ai' | 'bulk'
let pqCreatorMode = "generate"; // 'generate' | 'extract'
let pqDraftQuiz = null;

// Active Personal CBT Exam State
let pqActiveQuiz = null;
let pqRun = null;
let pqTimer = null;

// Personal History & Review State
let pqHistoryViewActive = false;
let pqHistCatFilter = "all";
let pqReviewQuizId = null;
let pqReviewStatusFilter = "all";

function pqStopTimer() {
  if (pqTimer) {
    clearInterval(pqTimer);
    pqTimer = null;
  }
}

function stopPersonalQuizMode() {
  pqStopTimer();
  pqActiveQuiz = null;
  pqRun = null;
}

function resetPersonalQuizzesCache() {
  stopPersonalQuizMode();
  pqCache = { uid: "", list: [] };
  pqReviewQuizId = null;
  pqHistoryViewActive = false;
}

let pqLoadPromise = null;

async function loadPersonalQuizzes(force = false, strict=false) {
  const session = cbtSession();
  if (!cbtValid(session)) return [];
  if (!currentUser) return [];
  if (!force && pqCache.uid === currentUser.id) return pqCache.list;
  if (!force && pqLoadPromise && (!strict||pqLoadPromise.strict)) return pqLoadPromise;
  const uidSnap = currentUser.id;
  const req = (async () => {
    try {
      const snap = await fs
        .collection("personal")
        .doc(uidSnap)
        .collection("quizzes")
        .orderBy("createdAt", "desc")
        .get();
      if (!cbtValid(session)) return [];
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (currentUser && currentUser.id === uidSnap) {
        pqCache = { uid: uidSnap, list };
      }
      return list;
    } catch (err) {
      if(strict)throw err;
      console.error("Personal quiz load error:", err);
      return cbtValid(session) && pqCache.uid === uidSnap ? pqCache.list : [];
    } finally {
      if (pqLoadPromise === req) pqLoadPromise = null;
    }
  })();
  req.strict=strict;
  pqLoadPromise = req;
  return req;
}

async function fetchSinglePersonalQuiz(quizId) {
  const session = cbtSession();
  if (!cbtValid(session)) return null;
  if (!currentUser || !quizId) return null;
  try {
    const doc = await fs
      .collection("personal")
      .doc(currentUser.id)
      .collection("quizzes")
      .doc(quizId)
      .get();
    if (!cbtValid(session) || !doc.exists) return null;
    const quiz = { id: doc.id, ...doc.data() };
    const idx = pqCache.list.findIndex((x) => x.id === quiz.id);
    if (idx !== -1) pqCache.list[idx] = quiz;
    else pqCache.list.unshift(quiz);
    return quiz;
  } catch (err) {
    console.error("Single personal quiz fetch error:", err);
    return null;
  }
}

/* --- CREATE TAB LAUNCHER CARD (HAR MEMBER KO DIKHEGA) --- */
function renderPersonalLauncherCardHtml() {
  if (!currentUser) return "";
  return `
    <div class="personal-launch-card anim-in">
      <div class="personal-launch-top">
        <div>
          <span class="private-pill">🔒 100% Private • Only For You</span>
          <h3 style="color:#fff;font-size:16.5px;margin-top:7px;">Create Your Own AI Quiz</h3>
          <p style="color:#cbd5e1;font-size:12.5px;margin-top:3px;line-height:1.45;">
            Upload book/note photos or paste MCQs to create your own private timed revision exam. No one else (not even Admin) can view your record.
          </p>
        </div>
      </div>
      <div class="btn-row" style="margin-top:12px;">
        <button type="button" class="btn btn-ai-magic btn-sm" style="flex:1;" onclick="openPersonalQuizCreator()">
          ✨ Create Private AI Quiz
        </button>
        <button type="button" class="btn btn-glass btn-sm" onclick="openPersonalHistoryView()">
          📂 My Self History
        </button>
      </div>
    </div>`;
}

/* --- HISTORY TAB PRIVATE FOLDER BANNER --- */
function renderPersonalHistoryBannerHtml() {
  if (!currentUser) return "";
  const isLoaded = pqCache.uid === currentUser.id;
  const count = isLoaded ? pqCache.list.length : null;
  const doneCount = isLoaded ? pqCache.list.filter((q) => q.status === "completed").length : 0;

  return `
    <div class="history-personal-banner anim-in" onclick="openPersonalHistoryView()">
      <div style="display:flex;align-items:center;gap:12px;min-width:0;">
        <div class="personal-banner-icon">🔒</div>
        <div style="min-width:0;">
          <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
            <strong style="font-size:16px;color:#fff;">My Self Quiz</strong>
            <span class="private-pill" style="padding:2px 8px;font-size:10px;">Only You</span>
          </div>
          <div id="pq-history-banner-sub" style="font-size:12px;color:#d1fae5;margin-top:2px;">
            ${
              count !== null
                ? `100% Private Self-Revision • ${count} ${count === 1 ? "Quiz" : "Quizzes"} (${doneCount} Completed)`
                : "100% Private Self-Revision • Tap to view your history"
            }
          </div>
        </div>
      </div>
      <span style="font-size:18px;font-weight:800;color:#6ee7b7;flex-shrink:0;">&rarr;</span>
    </div>`;
}

/* =========================================================
   PERSONAL QUIZ CREATOR MODAL (AI PHOTO + BULK PASTE)
========================================================= */
async function openPersonalQuizCreator() {
  haptic(12);
  pqFiles = [];
  pqDraftQuiz = null;
  pqCreatorTab = "ai";
  pqCreatorMode = "generate";

  const rawKey = await getSharedAiKeyRaw();
  const keyCount = parseAiKeysList(rawKey).length;
  const isAdmin = currentUser && currentUser.role === "admin";

  const subjectOpts = `
    <optgroup label="Core GK Subjects">
      ${CORE_SUBJECTS.map((s) => `<option value="${esc(s.key)}">${s.icon} ${esc(s.key)}</option>`).join("")}
    </optgroup>
    <optgroup label="Other Subjects">
      ${EXTRA_SUBJECTS.map((s) => `<option value="${esc(s.key)}">${s.icon} ${esc(s.key)}</option>`).join("")}
    </optgroup>`;

  openModal(
    "🔒 Create Your Own Quiz (Private)",
    `<div class="ai-header-bar">
       <span class="ai-status-pill ${keyCount ? "ai-ready" : "ai-missing"}">
         ${keyCount ? "🧠 AI Engine Ready • 100% Private" : "⚠️ AI Key Set Nahi Hai"}
       </span>
       ${
         isAdmin || !keyCount
           ? `<button type="button" class="btn btn-sm btn-outline" onclick="document.getElementById('pq-key-box').classList.toggle('hidden')">⚙️ API Key</button>`
           : ""
       }
     </div>

     <div id="pq-key-box" class="ai-key-box ${keyCount ? "hidden" : ""}">
       <div style="font-size:12.5px;font-weight:800;margin-bottom:5px;">Free Gemini API Key</div>
       <p class="muted" style="font-size:11.5px;margin-bottom:7px;">${isAdmin?"Save se group ki shared key update hogi.":"Key is session mein chalegi. Cloud mein rakhne ke liye neeche box chuno."}</p>
       <div style="display:flex;gap:6px;">
         <input type="password" id="pq-key-in" placeholder="AIzaSy..." value="${isAdmin ? esc(rawKey) : ""}" />
         <button type="button" class="btn btn-sm btn-success" onclick="savePqLocalKey()">Save</button>
       </div>
       ${isAdmin?"":'<label style="display:flex;align-items:center;gap:6px;padding-top:8px"><input style="width:auto" type="checkbox" id="gs57-personal-cloud"> Save in my Firebase profile</label>'}
     </div>

     <div class="grid-2">
       <div class="form-group">
         <label>Subject (Personal Folder)</label>
         <select id="pq-category">${subjectOpts}</select>
       </div>
       <div class="form-group">
         <label>Chapter / Topic Name</label>
         <input type="text" id="pq-title" placeholder="Jaise: Mughal Vansh / Polity Ch-2" />
       </div>
     </div>

     <div class="grid-2">
       <div class="form-group">
         <label>Exam Time (Minutes)</label>
         <input type="number" id="pq-time" value="15" min="1" max="180" />
       </div>
       <div class="form-group">
         <label>Negative Marking</label>
         <select id="pq-neg">
           <option value="0.25" selected>1/4 (-0.25)</option>
           <option value="0">No Negative (0)</option>
           <option value="0.33">1/3 (-0.33)</option>
           <option value="0.5">1/2 (-0.50)</option>
         </select>
       </div>
     </div>

     <div class="ai-mode-grid" style="margin-bottom:10px;">
       <button type="button" id="pq-tab-ai" class="ai-mode-btn active" onclick="switchPqCreatorTab('ai')">
         <div class="ai-mode-title">📸 Photo → AI</div>
         <div class="ai-mode-sub">Book / Notes photo se auto MCQs</div>
       </button>
       <button type="button" id="pq-tab-bulk" class="ai-mode-btn" onclick="switchPqCreatorTab('bulk')">
         <div class="ai-mode-title">📋 Bulk Paste</div>
         <div class="ai-mode-sub">Text / Gemini App se paste karo</div>
       </button>
     </div>

     <!-- AI PHOTO SECTION -->
     <div id="pq-sec-ai">
       <div class="filter-bar" style="margin:0 0 10px;">
         <button type="button" id="pq-m-gen" class="filter-pill active" onclick="setPqAiMode('generate')">📖 Book/Notes se Banao</button>
         <button type="button" id="pq-m-ext" class="filter-pill" onclick="setPqAiMode('extract')">🎯 PYQ Extract Karo</button>
       </div>

       <label class="ai-upload-zone" for="pq-file-in">
         <div style="font-size:21px;margin-bottom:2px;">📷</div>
         <div style="font-weight:800;font-size:13px;color:var(--navy);">Aaj Padhe Hue 1–4 Pages ya PDF Chuno</div>
         <div class="muted" style="font-size:11.5px;margin-top:2px;">Camera, Gallery ya direct PDF select karo</div>
         <input type="file" id="pq-file-in" accept="image/*,application/pdf" multiple class="hidden" onchange="handlePqFilesPicked(this)" />
       </label>
       <div id="pq-thumb-grid" class="ai-thumb-grid"></div>

       <div class="grid-2" id="pq-ai-count-row">
         <div class="form-group">
           <label>Kitne Questions?</label>
           <select id="pq-q-count">
             <option value="10">10 Questions</option>
             <option value="15">15 Questions</option>
             <option value="25" selected>25 Questions (Best)</option>
             <option value="35">35 Questions</option>
             <option value="50">50 Questions</option>
           </select>
         </div>
         <div class="form-group">
           <label>Language</label>
           <select id="pq-q-lang">
             <option value="Hindi">Hindi (Devanagari)</option>
             <option value="English">English (100% Pure)</option>
             <option value="Same as photo">Same as Book Page</option>
           </select>
         </div>
       </div>

       <div class="grid-2">
         <div class="form-group" id="pq-ai-level-wrap">
           <label>Exam Level</label>
           <select id="pq-q-level">
             <option value="ssc">SSC / Railway Mix</option>
             <option value="hard">Hard Tier-2 (Statement)</option>
             <option value="fast">Fast Revision (One-Liner)</option>
           </select>
         </div>
         <div class="form-group">
           <label>AI Quality Engine</label>
           <select id="pq-model-pref">
             <option value="smart" selected>Auto: 4 Hydrogen First</option>
             <option value="strict">Strict: Sirf 4 Hydrogen</option>
           </select>
         </div>
       </div>

       <div id="pq-progress-note" class="hidden" style="margin-bottom:10px;"></div>

       <button type="button" id="btn-pq-generate" class="btn btn-ai-magic btn-full" onclick="runPersonalAiQuizGen()">
         ✨ Private Quiz Banao (No-Spoiler)
       </button>
     </div>

     <!-- BULK PASTE / PRO FALLBACK SECTION -->
     <div id="pq-sec-bulk" class="hidden">
       <p class="muted" style="font-size:12px;margin-bottom:8px;">
         Gemini App se bana JSON ya normal MCQ text paste karo — seedha private blind exam start ho jayega.
       </p>
       <textarea id="pq-bulk-text" style="min-height:130px;font-size:12.5px;line-height:1.45;" placeholder="JSON ya numbered MCQs (A-D + Ans) yahan paste karo..."></textarea>
       <button type="button" class="btn btn-purple btn-full" style="margin-top:8px;" onclick="buildPersonalQuizFromBulk()">
         ✓ Questions Ready Karo
       </button>
     </div>

     <!-- READY TO START BOX (ANSWERS HIDDEN FOR REAL EXAM FEEL) -->
     <div id="pq-ready-box" class="hidden" style="margin-top:12px;"></div>`
  );
}

async function savePqLocalKey() {
  const val = (document.getElementById("pq-key-in").value || "").trim();
  const keys = parseAiKeysList(val);
  if (!keys.length) {
    showToast("Sahi Gemini API Key daalo!", "warn");
    return;
  }
  const keySession=cbtSession();
  if (currentUser && currentUser.role === "admin") {
    await saveSharedAiKey(val);
    if(!cbtValid(keySession))return;
  } else {
    const owner=cbtSession();
    if(!cbtValid(owner))return;
    const value=keys.join(", ");
    aiCachedKeyRaw=value;
    if(document.getElementById("gs57-personal-cloud")?.checked){
      try{
        await fs.collection("personal").doc(owner.uid).collection("sync").doc("state").set(
          {personalAiKey:value},{mergeFields:["personalAiKey"]});
        if(!cbtValid(owner))return;
        cbtCloudSyncGet().personalAiKey=value;
        showToast("Personal key saved in your Firebase profile.","success");
      }catch(_){
        if(!cbtValid(owner))return;
        showToast("Cloud save failed. Key usable in this session only.","warn");
      }
    }else showToast("Personal key active for this session only.", "success");
  }
  openPersonalQuizCreator();
}

function switchPqCreatorTab(tab) {
  haptic(8);
  pqCreatorTab = tab;
  document.getElementById("pq-tab-ai").classList.toggle("active", tab === "ai");
  document.getElementById("pq-tab-bulk").classList.toggle("active", tab === "bulk");
  document.getElementById("pq-sec-ai").classList.toggle("hidden", tab !== "ai");
  document.getElementById("pq-sec-bulk").classList.toggle("hidden", tab !== "bulk");
}

function setPqAiMode(mode) {
  haptic(8);
  pqCreatorMode = mode;
  document.getElementById("pq-m-gen").classList.toggle("active", mode === "generate");
  document.getElementById("pq-m-ext").classList.toggle("active", mode === "extract");
  const cRow = document.getElementById("pq-ai-count-row");
  const lWrap = document.getElementById("pq-ai-level-wrap");
  if (mode === "extract") {
    if (cRow) cRow.firstElementChild.classList.add("hidden");
    if (lWrap) lWrap.classList.add("hidden");
  } else {
    if (cRow) cRow.firstElementChild.classList.remove("hidden");
    if (lWrap) lWrap.classList.remove("hidden");
  }
}

function handlePqFilesPicked(inputEl) {
  const picked = Array.from(inputEl.files || []);
  if (!picked.length) return;
  picked.forEach((f) => {
    if (pqFiles.length < 4) pqFiles.push(f);
  });
  if (picked.length > 4 || pqFiles.length >= 4) {
    showToast("Ek baar me max 4 pages select kar sakte ho.");
  }
  inputEl.value = "";
  renderPqThumbs();
}

function removePqFile(idx) {
  pqFiles.splice(idx, 1);
  renderPqThumbs();
}

async function renderPqThumbs() {
  const grid = document.getElementById("pq-thumb-grid");
  if (!grid) return;
  if (!pqFiles.length) {
    grid.innerHTML = "";
    return;
  }
  const filesSnap = pqFiles.slice();
  const urls = await Promise.all(filesSnap.map((f) => createSmallThumbDataUrl(f)));
  if (grid !== document.getElementById("pq-thumb-grid")) return;
  grid.innerHTML = filesSnap
    .map((f, idx) => {
      const src = urls[idx];
      return `
        <div class="ai-thumb-item">
          ${src === "__PDF__" ? `<div style="color:#fde68a;font-size:11px;font-weight:800;padding:10px 4px;text-align:center;word-break:break-word;">📄 PDF<br/>${esc((f.name||"").slice(0,12))}</div>` : src ? `<img src="${src}" alt="Page ${idx + 1}" decoding="async" />` : `<div style="color:#fff;font-size:11px;padding:12px;text-align:center;">Page ${idx + 1}</div>`}
          <span class="ai-thumb-num">P${idx + 1}</span>
          <button type="button" class="ai-thumb-del" onclick="removePqFile(${idx})">&times;</button>
        </div>`;
    })
    .join("");
}

async function saveGeneratedPersonalQuiz(questions, sourceLabel) {
  const category = (document.getElementById("pq-category") && document.getElementById("pq-category").value) || "Other";
  const rawTitle = (document.getElementById("pq-title") && document.getElementById("pq-title").value.trim()) || "";
  const timeMin = Math.max(1, parseInt((document.getElementById("pq-time") && document.getElementById("pq-time").value) || "15", 10) || 15);
  const negMark = parseFloat((document.getElementById("pq-neg") && document.getElementById("pq-neg").value) || "0.25") || 0;

  const cleanQs = questions.map((q) => {
    const o = {
      id: q.id || uid("pq"),
      text: q.text,
      options: q.options,
      correct: q.correct
    };
    if (q.topic) o.topic = q.topic;
    if (q.explanation) o.explanation = q.explanation;
    return o;
  });

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const quizId = uid("pquiz");

  const quizObj = {
    id: quizId,
    userId: currentUser.id,
    title: rawTitle || `${category} Revision (${cleanQs.length} Qs)`,
    category,
    timeMin,
    marksPerQ: 1,
    negMark,
    examDate: todayStr,
    source: sourceLabel || "AI Photo",
    status: "ready",
    questions: cleanQs,
    attempt: null,
    attemptCount: 0,
    bestPercent: null,
    createdAt: Date.now()
  };

  await fs
    .collection("personal")
    .doc(currentUser.id)
    .collection("quizzes")
    .doc(quizId)
    .set(quizObj);

  if (pqCache.uid === currentUser.id) {
    pqCache.list.unshift(quizObj);
  } else {
    pqCache = { uid: currentUser.id, list: [quizObj] };
  }

  pqDraftQuiz = quizObj;
  renderPqReadyLaunchBox(quizObj);
}

function renderPqReadyLaunchBox(quizObj) {
  const box = document.getElementById("pq-ready-box");
  if (!box) return;
  box.classList.remove("hidden");
  box.innerHTML = `
    <div style="background:linear-gradient(135deg,#ecfdf5,#f0fdfa);border:1.5px solid #6ee7b7;border-radius:15px;padding:13px;">
      <div style="font-size:13.5px;font-weight:800;color:#065f46;">
        🙈 ${quizObj.questions.length} Private Questions Ready! (Answers Chhupe Hain)
      </div>
      <div class="muted" style="font-size:12px;margin-top:3px;color:#047857;">
        <b>${esc(quizObj.title)}</b> • ${quizObj.timeMin} Min • +${quizObj.marksPerQ} / -${quizObj.negMark} • Tumhare private cloud me save ho gaya hai.
      </div>
      <div class="btn-row" style="margin-top:10px;">
        <button type="button" class="btn btn-success btn-full" onclick="closeModal(); startPersonalExam('${quizObj.id}')">
          ▶ Start Private Exam Now &rarr;
        </button>
      </div>
    </div>`;
  // Photo thumbnails ko memory se free karo taaki popup scroll bilkul lightweight rahe
  pqFiles = [];
  const tGrid = document.getElementById("pq-thumb-grid");
  if (tGrid) tGrid.innerHTML = "";

  const mb = document.getElementById("modal-body");
  if (mb) {
    requestAnimationFrame(() => {
      mb.scrollTop = mb.scrollHeight;
    });
  }
}

async function runPersonalAiQuizGen() {
  const rawKey = await getSharedAiKeyRaw();
  const apiKeys = parseAiKeysList(rawKey);
  if (!apiKeys.length) {
    document.getElementById("pq-key-box").classList.remove("hidden");
    showToast("Pehle AI API Key set karo (ya Admin se bolo save kare).", "warn");
    return;
  }

  if (!pqFiles.length) {
    showToast("Pehle book ya notes ka kam se kam 1 photo chuno!", "warn");
    return;
  }

  const targetCount = parseInt(document.getElementById("pq-q-count").value, 10) || 25;
  const lang = document.getElementById("pq-q-lang").value;
  const levelKey = document.getElementById("pq-q-level").value;
  const modelPref = document.getElementById("pq-model-pref").value || "smart";

  const noteEl = document.getElementById("pq-progress-note");
  const btn = document.getElementById("btn-pq-generate");
  btn.disabled = true;
  noteEl.classList.remove("hidden");

  const startedMs = Date.now();
  let statusText = "⏳ Photo ready ho rahi hai...";
  let lastUsedModel = "";

  noteEl.innerHTML = `<div class="chip" style="width:100%;text-align:center;"><span id="pq-live-msg"></span> (<span id="pq-live-sec">0</span>s)</div>`;
  const updateBanner = () => {
    const sec = Math.floor((Date.now() - startedMs) / 1000);
    const msgEl = document.getElementById("pq-live-msg");
    const secEl = document.getElementById("pq-live-sec");
    if (msgEl && secEl) {
      msgEl.textContent = statusText;
      secEl.textContent = String(sec);
    }
  };
  updateBanner();
  const clock = setInterval(updateBanner, 1000);

  try {
    const imageParts = typeof prepareMediaPartsForAi === "function" ? await prepareMediaPartsForAi(pqFiles) : await Promise.all(pqFiles.map((f) => compressImageForAi(f)));
    let collected = [];

    if (pqCreatorMode === "extract") {
      const langRule = buildLanguageDirective(lang);
      const sysPrompt = `You are an expert Indian Competitive Exam MCQ digitizer. ${langRule} Return ONLY a valid JSON array.`;
      const usrPrompt = `Extract EVERY printed objective MCQ from these book/test page image(s).
Keep exact options (A, B, C, D), provide the 100% factually correct option in "correct", and write crisp exam-value notes in "explanation".
${cbtBuildExamNotesPromptRule()}
${lang === "English" ? "Translate all Hindi questions and options into 100% pure English." : ""}
Return ONLY a valid JSON array: [{"text":"...","options":{"A":"...","B":"...","C":"...","D":"..."},"correct":"A","topic":"short topic","explanation":"• Direct answer concept\\n• High-yield related exam fact 1\\n• High-yield related exam fact 2"}]`;

      const resObj = await callGeminiVisionBatch(apiKeys, imageParts, sysPrompt, usrPrompt, modelPref, (model, tag) => {
        statusText = `🎯 ${model} (${tag}) MCQs extract kar raha hai...`;
        updateBanner();
      }, 0, {
        thinkingLevel: "LOW",
        thinkingBudget: 1024,
        onStreamProgress: (cnt, model) => {
          statusText = `🎯 ${model} • ${cnt} MCQs extract ho gaye...`;
          updateBanner();
        }
      });
      lastUsedModel = resObj.usedModel;
      collected = resObj.questions;
    } else {
      const batches = buildSmartBatches(targetCount);
      const seen = new Set();

      for (let b = 0; b < batches.length; b++) {
        const batchSize = batches[b];
        const avoidLines = collected.length
          ? `\n\nALREADY GENERATED — DO NOT REPEAT:\n${collected.map((q, i) => `${i + 1}. ${q.text.slice(0, 85)}`).join("\n")}`
          : "";
        const { systemPrompt, userPrompt } = buildGenerationPrompts(batchSize, lang, levelKey, avoidLines);

        try {
          const pThinkLvl = levelKey === "fast" ? "LOW" : "MEDIUM";
          const resObj = await callGeminiVisionBatch(apiKeys, imageParts, systemPrompt, userPrompt, modelPref, (model, tag) => {
            const bTag = batches.length > 1 ? ` [Batch ${b + 1}/${batches.length}]` : "";
            statusText = `🧠 ${model} (${tag})${bTag} ${batchSize} Qs bana raha hai...`;
            updateBanner();
          }, b, {
            thinkingLevel: pThinkLvl,
            thinkingBudget: pThinkLvl === "LOW" ? 1024 : 2048,
            onStreamProgress: (cnt, model) => {
              const doneAll = collected.length + Math.min(cnt, batchSize);
              statusText = `🧠 ${model} • ${doneAll}/${targetCount} Qs ban rahe hain...`;
              updateBanner();
            }
          });
          lastUsedModel = resObj.usedModel;
          resObj.questions.forEach((q) => {
            const sig = q.text.toLowerCase().replace(/\s+/g, " ").trim();
            if (!seen.has(sig)) {
              seen.add(sig);
              collected.push(q);
            }
          });
        } catch (batchErr) {
          if (collected.length > 0) break;
          throw batchErr;
        }
      }
    }

    if (!collected.length) {
      throw new Error("Photo clear nahi padh paya. Saaf photo ke saath dobara try karo.");
    }
    if (pqCreatorMode === "generate" && typeof cbtRandomizeGeneratedQuiz === "function") {
      collected = cbtRandomizeGeneratedQuiz(collected, { shuffleOrder: true, balanceOptions: true });
    }

    statusText = "☁️ Private cloud me save ho raha hai...";
    updateBanner();
    await saveGeneratedPersonalQuiz(collected, `AI (${lastUsedModel || "Gemini"})`);

    const totalSec = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
    noteEl.innerHTML = `<div class="chip ready" style="width:100%;text-align:center;">🚀 ${collected.length} Qs Ready via <b>${esc(lastUsedModel)}</b> (${totalSec}s)</div>`;
    haptic(22);
  } catch (err) {
    console.error(err);
    noteEl.innerHTML = `<div class="bulk-error-box">${esc(err.message || "AI generation fail ho gaya.")}</div>`;
    showToast(err.message || "AI fail ho gaya.", "warn");
  } finally {
    clearInterval(clock);
    btn.disabled = false;
  }
}

async function buildPersonalQuizFromBulk() {
  const raw = (document.getElementById("pq-bulk-text").value || "").trim();
  if (!raw) {
    showToast("Pehle questions paste karo!", "warn");
    return;
  }
  let list = extractJsonArrayFromAiText(raw);
  if (!list.length && typeof parseBulkText === "function") {
    list = parseBulkText(raw, "").valid;
  }
  if (!list.length) {
    showToast("Format sahi nahi mila — valid JSON ya A-D + Ans format paste karo.", "warn");
    return;
  }

  setLoading(true, "Creating private quiz...");
  try {
    await saveGeneratedPersonalQuiz(list, "Bulk Paste");
    haptic(18);
    showToast(`${list.length} Private questions ready ho gaye!`, "success");
  } catch (err) {
    console.error(err);
    showToast("Save fail ho gaya! Firestore Rules check karo.", "warn");
  } finally {
    setLoading(false);
  }
}

/* =========================================================
   PERSONAL PRIVATE CBT EXAM RUNNER (REAL EXAM FEEL)
========================================================= */
async function startPersonalExam(quizId, isReattempt = false, deferPaint=false) {
  if(!cbtCanStart())return;
  const screenOwner=cbtViewToken();
  const instantPack = typeof cbtReadActiveExamPack === "function" ? cbtReadActiveExamPack("pq", quizId) : null;
  let quiz =
    (currentUser && pqCache.uid === currentUser.id ? pqCache.list.find((q) => q.id === quizId) : null) ||
    (instantPack && instantPack.quiz && instantPack.quiz.id === quizId ? instantPack.quiz : null);

  const needLoad = !quiz;
  if (needLoad) setLoading(true, "Loading your private quiz...");
  try {
    if (needLoad) {
      quiz = await fetchSinglePersonalQuiz(quizId);
      if(!cbtViewValid(screenOwner))return;
    }
    if (!quiz || !quiz.questions || !quiz.questions.length) {
      showToast("Quiz not found.", "warn");
      return;
    }

    if (typeof cbtSaveActiveExamPack === "function") {
      cbtSaveActiveExamPack("pq", quiz.id, { quiz });
    }
    stopAllTimers();
    pqStopTimer();
    if (typeof stopPyqMode === "function") stopPyqMode();
    examSubjectId = null;
    builderSubjectId = null;
    pqHistoryViewActive = false;

    pqActiveQuiz = quiz;
    pqRun = {
      qIdx: 0,
      answers: {},
      visited: {},
      marked: {},
      qTimes: {},
      startedAt: Date.now(),
      screenMode: "runner", // 'runner' | 'summary' | 'list' | 'filtered'
      filteredMode: null,
      filteredQueue: [],
      filteredIdx: 0,
      isReattempt: Boolean(isReattempt)
    };

    haptic(15);
    setExamChrome(true);
    // A matching shield wrapper applies the original deadline, answers and index
    // before painting. A new attempt still paints immediately.
    if(!deferPaint){renderPersonalExamScreen();startPersonalExamTimer();}
  } finally {
    if(needLoad && cbtViewValid(screenOwner))setLoading(false);
  }
}

function getPqRemainingSec() {
  if (!pqActiveQuiz || !pqRun) return 0;
  const elapsed = Math.floor((Date.now() - pqRun.startedAt) / 1000);
  return Math.max(0, (pqActiveQuiz.timeMin || 15) * 60 - elapsed);
}

function getPqCounts() {
  const qs = pqActiveQuiz.questions;
  let answered = 0, unattempted = 0, skippedVisited = 0, notVisited = 0, marked = 0;
  qs.forEach((q) => {
    const hasAns = Boolean(pqRun.answers[q.id]);
    const isVis = Boolean(pqRun.visited[q.id]);
    if (hasAns) answered++;
    else {
      unattempted++;
      if (isVis) skippedVisited++;
      else notVisited++;
    }
    if (pqRun.marked[q.id]) marked++;
  });
  return { total: qs.length, answered, unattempted, skippedVisited, notVisited, marked };
}

function flushPqQTime(isLeaving = false) {
  if (!pqActiveQuiz || !pqRun || !pqRun._qTrackId) return;
  const qid = pqRun._qTrackId;
  if (!pqRun.qTimes) pqRun.qTimes = {};
  if (!pqRun._qRemMs) pqRun._qRemMs = {};
  if (pqRun._qMonoStart > 0) {
    const maxCapMs = Math.max(60, (pqActiveQuiz.timeMin || 60) * 60) * 1000;
    const monoMs = Math.max(0, performance.now() - pqRun._qMonoStart);
    const nowW = typeof cbtNowMs === "function" ? cbtNowMs() : Date.now();
    const rawWallMs = pqRun._qWallStart > 0 ? Math.max(0, nowW - pqRun._qWallStart) : 0;
    const wallMs = rawWallMs <= maxCapMs ? rawWallMs : 0;
    const elapsedMs = Math.min(maxCapMs, Math.max(monoMs, wallMs));
    const nextVal = (pqRun._qBaseSec || 0) + Math.floor(elapsedMs / 1000);
    if (nextVal > (pqRun.qTimes[qid] || 0)) {
      pqRun.qTimes[qid] = nextVal;
    }
    if (isLeaving) {
      pqRun._qRemMs[qid] = elapsedMs % 1000;
      pqRun._qMonoStart = 0;
      pqRun._qWallStart = 0;
    }
  }
}

function startPersonalExamTimer() {
  pqStopTimer();
  pqTimer = setInterval(() => {
    if (!pqActiveQuiz || !pqRun) return pqStopTimer();
    const left = getPqRemainingSec();
    const el = document.getElementById("pq-live-timer");
    if (left <= 0) {
      pqStopTimer();
      finalizePersonalExam(true);
      return;
    }
    if (el) {
      const nextClk = formatClock(left);
      if (el.textContent !== nextClk) el.textContent = nextClk;
      el.classList.toggle("low", left <= 60);
    }
    if (pqRun.screenMode === "runner" || pqRun.screenMode === "filtered") {
      const curQ =
        pqRun.screenMode === "filtered"
          ? pqRun.filteredQueue[pqRun.filteredIdx] && pqRun.filteredQueue[pqRun.filteredIdx].q
          : pqActiveQuiz.questions[pqRun.qIdx];
      if (curQ) {
        if (!pqRun._qRemMs) pqRun._qRemMs = {};
        if (pqRun._qTrackId !== curQ.id || !pqRun._qMonoStart) {
          flushPqQTime(true);
          const rem = pqRun._qRemMs[curQ.id] || 0;
          pqRun._qTrackId = curQ.id;
          pqRun._qBaseSec = (pqRun.qTimes && pqRun.qTimes[curQ.id]) || 0;
          pqRun._qMonoStart = performance.now() - rem;
          pqRun._qWallStart = (typeof cbtNowMs === "function" ? cbtNowMs() : Date.now()) - rem;
        }
        const maxCapMs = Math.max(60, (pqActiveQuiz.timeMin || 60) * 60) * 1000;
        const monoMs = Math.max(0, performance.now() - pqRun._qMonoStart);
        const nowW = typeof cbtNowMs === "function" ? cbtNowMs() : Date.now();
        const rawWallMs = pqRun._qWallStart > 0 ? Math.max(0, nowW - pqRun._qWallStart) : 0;
        const wallMs = rawWallMs <= maxCapMs ? rawWallMs : 0;
        const curSpent = (pqRun._qBaseSec || 0) + Math.floor(Math.min(maxCapMs, Math.max(monoMs, wallMs)) / 1000);
        if (curSpent > (pqRun.qTimes[curQ.id] || 0)) {
          pqRun.qTimes[curQ.id] = curSpent;
        }
        const qEl = document.getElementById("pq-live-q-timer");
        if (qEl) {
          const qClk = `⏱ ${formatClock(pqRun.qTimes[curQ.id] || 0)}`;
          if (qEl.textContent !== qClk) qEl.textContent = qClk;
        }
      }
    }
  }, 250);
}

function renderPqHeader() {
  const left = getPqRemainingSec();
  const c = getPqCounts();
  const pct = c.total > 0 ? Math.round((c.answered / c.total) * 100) : 0;
  return `
    <div class="exam-header">
      <div class="exam-title-wrap">
        <div class="exam-sub-name">🔒 ${esc(pqActiveQuiz.title)}</div>
        <div class="exam-sub-meta">${esc(pqActiveQuiz.category)} • +${pqActiveQuiz.marksPerQ} / -${pqActiveQuiz.negMark} • ${c.answered}/${c.total} Solved</div>
      </div>
      <div class="exam-right-controls">
        <div id="pq-live-timer" class="timer-pill ${left <= 60 ? "low" : ""}">${formatClock(left)}</div>
        <button class="btn btn-sm btn-glass" onclick="openPqPaletteDrawer()">Palette</button>
        <button class="btn btn-sm btn-success" onclick="pqRun.screenMode='summary'; renderPersonalExamScreen();">Submit</button>
      </div>
    </div>
    <div class="exam-progress-track">
      <div class="exam-progress-fill" style="width:${pct}%"></div>
    </div>`;
}

function renderPersonalExamScreen() {
  if (!pqActiveQuiz || !pqRun) return openPersonalHistoryView();
  const c = getPqCounts();

  if (pqRun.screenMode === "summary") {
    flushPqQTime(true);
    pqRun._qTrackId = null;
    pqRun._qMonoStart = 0;
    document.getElementById("main-view").innerHTML = `
      <div class="exam-protected">
        ${renderPqHeader()}
        <div class="exam-body">
          <div class="card anim-in">
            <h3 style="margin-bottom:4px;">Private Exam Summary</h3>
            <p class="muted">Submitting will immediately unlock your score and all solutions.</p>
            <div class="stat-grid">
              <div class="stat-box"><div class="stat-val">${c.total}</div><div class="stat-lbl">Total Qs</div></div>
              <div class="stat-box"><div class="stat-val" style="color:var(--success)">${c.answered}</div><div class="stat-lbl">Answered</div></div>
              <div class="stat-box clickable" style="border-color:#fcd34d;background:#fffbeb;" onclick="openPqQuickList('unattempted')">
                <div class="stat-val" style="color:var(--warn)">${c.unattempted}</div>
                <div class="stat-lbl">Skip / Left ↗</div>
              </div>
              <div class="stat-box clickable" style="border-color:#ddd6fe;background:#f5f3ff;" onclick="openPqQuickList('marked')">
                <div class="stat-val" style="color:var(--purple)">${c.marked}</div>
                <div class="stat-lbl">★ Starred ↗</div>
              </div>
            </div>
            <div class="btn-row">
              ${c.unattempted > 0 ? `<button class="btn btn-warn btn-full" onclick="openPqQuickList('unattempted')">Review Unattempted Questions (${c.unattempted})</button>` : ""}
              ${c.marked > 0 ? `<button class="btn btn-purple btn-full" onclick="openPqQuickList('marked')">Review ★ Starred Questions (${c.marked})</button>` : ""}
            </div>
          </div>

          <div class="card anim-in" style="background:#ecfdf5;border-color:#6ee7b7;">
            <div class="btn-row" style="margin-top:0;">
              <button class="btn btn-outline" onclick="pqRun.screenMode='runner'; renderPersonalExamScreen();">&larr; Back</button>
              <button class="btn btn-success" style="flex:1;" onclick="finalizePersonalExam(false)">Final Submit & See Result</button>
            </div>
          </div>
        </div>
      </div>`;
    return;
  }

  if (pqRun.screenMode === "list") {
    flushPqQTime(true);
    pqRun._qTrackId = null;
    pqRun._qMonoStart = 0;
    const isUnatt = pqRun.filteredMode === "unattempted";
    pqRun.filteredQueue = buildPqFilteredQueue(pqRun.filteredMode);

    const cards = pqRun.filteredQueue.length
      ? pqRun.filteredQueue
          .map((item, idx) => {
            const ans = pqRun.answers[item.q.id];
            const vis = pqRun.visited[item.q.id];
            const badge = isUnatt
              ? vis
                ? `<span class="badge badge-skip">Skipped</span>`
                : `<span class="badge badge-completed">Not Visited</span>`
              : ans
              ? `<span class="badge badge-live">Answered (${ans})</span>`
              : `<span class="badge badge-skip">Unattempted</span>`;

            return `
              <div class="q-list-item anim-in" onclick="startPqFilteredReview('${pqRun.filteredMode}', ${idx})">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <span class="muted" style="font-size:12px;"><b>Q${item.qIndex + 1}</b> ${pqRun.marked[item.q.id] ? "★" : ""}</span>
                  ${badge}
                </div>
                <div class="q-list-preview">${gsMathText(item.q.text)}</div>
              </div>`;
          })
          .join("")
      : `<div class="card muted anim-in" style="text-align:center;padding:24px;">No questions in this list.</div>`;

    document.getElementById("main-view").innerHTML = `
      <div class="exam-protected">
        ${renderPqHeader()}
        <div class="review-banner ${isUnatt ? "unatt-banner" : ""}">
          <span>${isUnatt ? `Unattempted List (${pqRun.filteredQueue.length})` : `★ Starred List (${pqRun.filteredQueue.length})`}</span>
          <button class="btn btn-sm btn-glass" onclick="pqRun.screenMode='runner'; renderPersonalExamScreen();">Back to Exam</button>
        </div>
        <div class="exam-body">
          ${cards}
          <button class="btn btn-outline btn-full" onclick="pqRun.screenMode='summary'; renderPersonalExamScreen();">Exam Summary</button>
        </div>
      </div>`;
    return;
  }

  let activeQ, qLabel, isFirst, isLast;
  if (pqRun.screenMode === "filtered") {
    const item = pqRun.filteredQueue[pqRun.filteredIdx];
    if (!item) {
      pqRun.screenMode = "summary";
      return renderPersonalExamScreen();
    }
    activeQ = item.q;
    qLabel = `${pqRun.filteredMode === "unattempted" ? "Skip" : "★ Star"} ${pqRun.filteredIdx + 1}/${pqRun.filteredQueue.length}`;
    isFirst = pqRun.filteredIdx === 0;
    isLast = pqRun.filteredIdx === pqRun.filteredQueue.length - 1;
  } else {
    activeQ = pqActiveQuiz.questions[pqRun.qIdx];
    qLabel = `Q ${pqRun.qIdx + 1} of ${pqActiveQuiz.questions.length}`;
    isFirst = pqRun.qIdx === 0;
    isLast = pqRun.qIdx === pqActiveQuiz.questions.length - 1;
  }

  if (!pqRun._qRemMs) pqRun._qRemMs = {};
  if (pqRun._qTrackId !== activeQ.id || !pqRun._qMonoStart) {
    flushPqQTime(true);
    const rem = pqRun._qRemMs[activeQ.id] || 0;
    pqRun._qTrackId = activeQ.id;
    pqRun._qBaseSec = (pqRun.qTimes && pqRun.qTimes[activeQ.id]) || 0;
    pqRun._qMonoStart = performance.now() - rem;
    pqRun._qWallStart = (typeof cbtNowMs === "function" ? cbtNowMs() : Date.now()) - rem;
  } else {
    flushPqQTime(false);
  }
  pqRun.visited[activeQ.id] = true;
  const selected = pqRun.answers[activeQ.id] || null;
  const isMarked = Boolean(pqRun.marked[activeQ.id]);
  const spent = pqRun.qTimes[activeQ.id] || 0;

  const optsHtml = ["A", "B", "C", "D"]
    .map(
      (k) => `
      ${gsOptStart(activeQ,k)}<button aria-pressed="${selected === k}" class="option-btn ${selected === k ? "selected" : ""}" onclick="selectPqAnswer('${escJs(activeQ.id)}', '${k}')">
        <span class="opt-key">${k}</span>
        ${gsOptBody(activeQ,k)}
      </button>${gsOptEnd(activeQ,k)}`
    )
    .join("");

  const topBar =
    pqRun.screenMode === "filtered"
      ? `<div class="review-banner ${pqRun.filteredMode === "unattempted" ? "unatt-banner" : ""}">
           <span>${pqRun.filteredMode === "unattempted" ? "Unattempted Questions" : "★ Starred Questions"}</span>
           <button class="btn btn-sm btn-glass" onclick="pqRun.screenMode='runner'; renderPersonalExamScreen();">All Qs</button>
         </div>`
      : `<div class="quick-bar">
           <button class="quick-pill qp-done" onclick="pqRun.screenMode='summary'; renderPersonalExamScreen();">✓ Done: ${c.answered}/${c.total}</button>
           <button class="quick-pill qp-unatt" onclick="openPqQuickList('unattempted')">⏭ Skip: ${c.unattempted}</button>
           <button class="quick-pill qp-star" onclick="openPqQuickList('marked')">★ Star: ${c.marked}</button>
         </div>`;

  document.getElementById("main-view").innerHTML = `
    <div class="exam-protected">
      ${renderPqHeader()}
      ${topBar}
      <div class="exam-body">
        <div class="card anim-in">
          <div class="q-topbar">
            <div>
              <span class="q-num-badge">${qLabel}</span>
              <span id="pq-live-q-timer" class="q-num-badge" style="margin-left:6px;">⏱ ${formatClock(spent)}</span>
            </div>
            <button aria-pressed="${!!isMarked}" class="mark-toggle ${isMarked ? "active" : ""}" onclick="togglePqMark('${escJs(activeQ.id)}')">
              ${isMarked ? "★ Starred" : "☆ Star"}
            </button>
          </div>
          <div class="q-text" data-cbt-fmt="1">${cbtFormatQuestionHtml(activeQ.text)}</div>
          ${gsFigure(activeQ.img)}${gsOptLayout(activeQ,optsHtml)}
        </div>
      </div>

      <div class="exam-footer">
        <button class="btn btn-sm btn-outline" onclick="clearPqAnswer('${escJs(activeQ.id)}')">Clear</button>
        <button class="btn btn-sm btn-outline" ${isFirst ? "disabled" : ""} onclick="pqPrevQ()">&larr; Prev</button>
        <div class="exam-footer-right">
          <button class="btn ${isLast ? "btn-success" : "btn-primary"}" style="flex:1;max-width:210px;" onclick="pqNextQ()">
            ${isLast ? "Review Summary" : "Save & Next"} &rarr;
          </button>
        </div>
      </div>
    </div>`;
}

function selectPqAnswer(qId, opt) {
  if(cbtNet.pending||!pqRun||pqRun._submitting)return;
  haptic(12);
  if (pqRun.answers[qId] === opt) delete pqRun.answers[qId];
  else pqRun.answers[qId] = opt;
  renderPersonalExamScreen();
  if(cbtOffline())cbtSaveExamShieldNow(false);
}

function clearPqAnswer(qId) {
  if(cbtNet.pending||!pqRun||pqRun._submitting)return;
  if (pqRun.answers[qId]) {
    haptic(10);
    delete pqRun.answers[qId];
    renderPersonalExamScreen();
  if(cbtOffline())cbtSaveExamShieldNow(false);
  }
}

function togglePqMark(qId) {
  if(cbtNet.pending||!pqRun||pqRun._submitting)return;
  haptic(12);
  if (pqRun.marked[qId]) delete pqRun.marked[qId];
  else pqRun.marked[qId] = true;
  renderPersonalExamScreen();
  if(cbtOffline())cbtSaveExamShieldNow(false);
}

function pqPrevQ() {
  if (pqRun.screenMode === "filtered") {
    if (pqRun.filteredIdx > 0) pqRun.filteredIdx--;
  } else if (pqRun.qIdx > 0) {
    pqRun.qIdx--;
  }
  if ((window.scrollY || 0) > 12) window.scrollTo({ top: 0, behavior: "instant" });
  renderPersonalExamScreen();
}

function pqNextQ() {
  if (pqRun.screenMode === "filtered") {
    if (pqRun.filteredIdx < pqRun.filteredQueue.length - 1) pqRun.filteredIdx++;
    else pqRun.screenMode = "summary";
  } else if (pqRun.qIdx < pqActiveQuiz.questions.length - 1) {
    pqRun.qIdx++;
  } else {
    pqRun.screenMode = "summary";
  }
  if ((window.scrollY || 0) > 12) window.scrollTo({ top: 0, behavior: "instant" });
  renderPersonalExamScreen();
}

function buildPqFilteredQueue(mode) {
  const list = [];
  pqActiveQuiz.questions.forEach((q, idx) => {
    if (mode === "unattempted" && !pqRun.answers[q.id]) list.push({ qIndex: idx, q });
    else if (mode === "marked" && pqRun.marked[q.id]) list.push({ qIndex: idx, q });
  });
  return list;
}

function openPqQuickList(mode) {
  pqRun.filteredMode = mode;
  pqRun.filteredQueue = buildPqFilteredQueue(mode);
  pqRun.screenMode = "list";
  renderPersonalExamScreen();
}

function startPqFilteredReview(mode, startIdx) {
  const list = buildPqFilteredQueue(mode);
  if (!list.length) return openPqQuickList(mode);
  pqRun.filteredMode = mode;
  pqRun.filteredQueue = list;
  pqRun.filteredIdx = Math.min(startIdx, list.length - 1);
  pqRun.screenMode = "filtered";
  renderPersonalExamScreen();
}

function openPqPaletteDrawer() {
  haptic(10);
  const c = getPqCounts();
  const dots = pqActiveQuiz.questions
    .map((q, idx) => {
      const st = getQStatusClass(pqRun, q.id);
      const isCur = pqRun.screenMode === "runner" && idx === pqRun.qIdx ? "current" : "";
      return `<button class="q-dot ${st} ${isCur}" onclick="jumpPqQ(${idx})">${idx + 1}</button>`;
    })
    .join("");

  document.getElementById("palette-content").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <div>
        <h3>${esc(pqActiveQuiz.title)} — Map</h3>
        <div class="muted" style="font-size:12px;">Tap any question number to jump</div>
      </div>
      <button class="icon-btn" onclick="closePaletteDrawer()">&times;</button>
    </div>
    <div class="legend-grid">
      <div class="legend-item"><span class="leg-dot" style="background:var(--success)"></span> Answered (${c.answered})</div>
      <div class="legend-item"><span class="leg-dot" style="background:var(--danger)"></span> Skipped (${c.skippedVisited})</div>
      <div class="legend-item"><span class="leg-dot" style="background:var(--purple)"></span> ★ Starred (${c.marked})</div>
      <div class="legend-item"><span class="leg-dot" style="background:#f8fafc;border:1.5px solid #cbd5e1;"></span> Not Visited (${c.notVisited})</div>
    </div>
    <div class="palette-grid">${dots}</div>
    <div class="btn-row">
      <button class="btn btn-primary btn-full" onclick="closePaletteDrawer(); pqRun.screenMode='summary'; renderPersonalExamScreen();">Exam Summary & Submit</button>
      <button class="btn btn-outline btn-full" onclick="exitPersonalExamEarly()">Exit Without Submit</button>
    </div>`;

  cbtDialogShow("palette-overlay");
}

function jumpPqQ(idx) {
  pqRun.screenMode = "runner";
  pqRun.qIdx = idx;
  closePaletteDrawer();
  if ((window.scrollY || 0) > 12) window.scrollTo({ top: 0, behavior: "instant" });
  renderPersonalExamScreen();
}

function exitPersonalExamEarly() { return cbtPaletteExit("pqExam"); }

async function finalizePersonalExam(isAuto) {
  if(cbtExitPrompt?.kind==="pqExam")cbtDismissExit();
  const session = cbtSession();
  if (!cbtValid(session)) return;
  pqStopTimer();
  if (!pqActiveQuiz || !pqRun) return;
  if(!pqRun._submitting&&cbtParkExam("pq",pqRun,isAuto))return;
  flushPqQTime(true);
  pqRun._qTrackId = null;
  pqRun._qMonoStart = 0;

  const quiz = pqActiveQuiz;
  let totalQ = quiz.questions.length, attempted = 0, correct = 0, wrong = 0, totalTimeSec = 0;

  quiz.questions.forEach((q) => {
    const ch = pqRun.answers[q.id];
    if (ch) {
      attempted++;
      if (ch === q.correct) correct++;
      else wrong++;
    }
    totalTimeSec += pqRun.qTimes[q.id] || 0;
  });

  const maxMarks = round2(totalQ * quiz.marksPerQ);
  const pqDeduct = typeof cbtCalcNegDeduction === "function" ? cbtCalcNegDeduction(wrong, quiz.negMark) : (Math.abs(quiz.negMark - 0.33) < 0.005 ? wrong / 3 : wrong * quiz.negMark);
  const marks = round2(correct * quiz.marksPerQ - pqDeduct);
  const percent = maxMarks > 0 ? round2((marks / maxMarks) * 100) : 0;

  let updatedQuiz = {
    ...quiz,
    status: "completed",
    attemptCount: (quiz.attemptCount || 0) + 1,
    bestPercent: quiz.bestPercent !== null && quiz.bestPercent !== undefined ? Math.max(quiz.bestPercent, percent) : percent,
    attempt: {
      startedAt: pqRun.startedAt,
      submittedAt: Date.now(),
      answers: pqRun.answers,
      marked: pqRun.marked,
      qTimes: pqRun.qTimes,
      result: {
        totalQ,
        attempted,
        correct,
        wrong,
        skipped: totalQ - attempted,
        marks,
        maxMarks,
        percent,
        totalTimeSec
      }
    }
  };

  let persisted = false;
  setLoading(true, "Saving private result...");
  try {
    const ref = fs.collection("personal").doc(session.uid).collection("quizzes").doc(quiz.id);
    const saved = await cbtPrivateCommit(ref,updatedQuiz,"attempt",session);
    if(cbtValid(session))cbtDeliveryAck("pq");
    persisted = true;
    if (!cbtValid(session)) return;
    updatedQuiz = saved.data;
    const idx = pqCache.list.findIndex((x) => x.id === quiz.id);
    if (idx !== -1) pqCache.list[idx] = updatedQuiz;
    else pqCache.list.unshift(updatedQuiz);

    if (saved.fresh && typeof recordDailyPracticeProgress === "function") recordDailyPracticeProgress(attempted,"pq_"+quiz.id);
    const targetId = quiz.id;
    stopPersonalQuizMode();
    setExamChrome(false);
    haptic(25);
    showToast(isAuto ? "Time up! Private exam submitted." : "Private result saved!", "success");
    await openPersonalQuizReview(targetId);
  } catch (err) {
    console.error(err);
    if (!cbtValid(session)) return;
    if (persisted) return showToast("Saved. Reopen personal history to retry review.", "warn");
    if (pqRun) pqRun._submitting = false;
    if(cbtNet.pending || (pqRun && cbtOffline() && cbtParkExam("pq",pqRun,isAuto)))throw err;
    showToast("Save failed! Check your internet and try again.", "warn");
    if (pqActiveQuiz && pqRun && typeof getPqRemainingSec === "function" && getPqRemainingSec() > 0) {
      startPersonalExamTimer();
    }
    throw err;
  } finally {
    setLoading(false);
  }
}

/* =========================================================
   PERSONAL HISTORY LIST + FULL RESULT & ANALYSIS REVIEW
========================================================= */
async function openPersonalHistoryView(force = false) {
  const screenOwner=cbtViewToken();
  stopAllTimers();
  stopPersonalQuizMode();
  if (typeof stopPyqMode === "function") stopPyqMode();
  setExamChrome(false);

  activeTab = "history";
  historyFolder = null;
  historySubjectId = null;
  pqReviewQuizId = null;
  document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.tab === "history"));

  const needLoad = force || !currentUser || pqCache.uid !== currentUser.id;
  if (needLoad) setLoading(true, "Loading your private history...");
  try {
    if (needLoad) await loadPersonalQuizzes(force);
    if(!cbtViewValid(screenOwner))return;
    renderPersonalHistoryList();
  } finally {
    if(needLoad && cbtViewValid(screenOwner))setLoading(false);
  }
}

function renderPersonalHistoryList() {
  pqHistoryViewActive = true;
  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("history");
  const list = pqCache.uid === currentUser.id ? pqCache.list : [];
  const completed = list.filter((q) => q.status === "completed" && q.attempt && q.attempt.result);

  let sumAtt = 0, sumCor = 0, sumPct = 0;
  completed.forEach((q) => {
    sumAtt += q.attempt.result.attempted || 0;
    sumCor += q.attempt.result.correct || 0;
    sumPct += Number(q.attempt.result.percent) || 0;
  });
  const avgAcc = sumAtt > 0 ? Math.round((sumCor / sumAtt) * 100) : 0;
  const avgPct = completed.length > 0 ? round2(sumPct / completed.length) : 0;

  const usedCats = Array.from(new Set(list.map((q) => q.category || "Other")));
  if (pqHistCatFilter !== "all" && !usedCats.includes(pqHistCatFilter)) pqHistCatFilter = "all";

  const filtered = list.filter((q) => pqHistCatFilter === "all" || (q.category || "Other") === pqHistCatFilter);

  const catPills = [
    `<button class="filter-pill ${pqHistCatFilter === "all" ? "active" : ""}" onclick="pqHistCatFilter='all'; renderPersonalHistoryList();">All (${list.length})</button>`,
    ...usedCats.map((c) => {
      const m = getSubjectMeta(c);
      const cnt = list.filter((x) => (x.category || "Other") === c).length;
      return `<button class="filter-pill ${pqHistCatFilter === c ? "active" : ""}" onclick="pqHistCatFilter='${escJs(c)}'; renderPersonalHistoryList();">${m.icon} ${esc(c)} (${cnt})</button>`;
    })
  ].join("");

  const page57=gsPage57("private",pqHistCatFilter,filtered);
  const cardsHtml = filtered.length
    ? page57.items
        .map((q) => {
          const meta = getSubjectMeta(q.category || "Other");
          const isDone = q.status === "completed" && q.attempt && q.attempt.result;
          const r = isDone ? q.attempt.result : null;
          const dateStr = formatExamDate(q);

          return `
            <div class="card card-interactive anim-in" onclick="${isDone ? `openPersonalQuizReview('${escJs(q.id)}')` : `startPersonalExam('${escJs(q.id)}')`}">
              <div class="card-header" style="margin-bottom:5px;">
                <div style="min-width:0;">
                  <span class="cat-mini-pill" style="background:${meta.bg};color:${meta.color};margin-bottom:4px;">${meta.icon} ${esc(q.category || "Other")}</span>
                  <h3>${esc(q.title)}</h3>
                </div>
                <div style="text-align:right;flex-shrink:0;">
                  ${
                    isDone
                      ? `<div style="font-size:16px;font-weight:800;color:var(--primary);">${r.percent}%</div>
                         <div class="muted" style="font-size:11px;font-weight:700;">${r.marks}/${r.maxMarks}</div>`
                      : `<span class="badge badge-draft">Not Attempted</span>`
                  }
                </div>
              </div>
              <div class="meta-row" style="margin:0;">
                ${dateStr ? `<span>📅 ${esc(dateStr)}</span>` : ""}
                <span>Qs: ${q.questions.length}</span>
                ${
                  isDone
                    ? `<span>✓ <b style="color:var(--success)">${r.correct}</b> • ✕ <b style="color:var(--danger)">${r.wrong}</b> • Skip: ${r.skipped}</span>`
                    : `<span>Time: ${q.timeMin || 15}m</span>`
                }
              </div>
            </div>`;
        })
        .join("")
    : `<div class="card muted anim-in" style="text-align:center;padding:24px;">
         No Personal Self-Quizzes created yet.<br/>
         <button class="btn btn-ai-magic btn-sm" style="margin-top:10px;" onclick="openPersonalQuizCreator()">✨ Create Your First Private AI Quiz</button>
       </div>`;

  document.getElementById("main-view").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
      <button class="btn btn-sm btn-outline" onclick="switchTab('history')">&larr; Back </button>
      <button class="btn btn-sm btn-ai-magic" onclick="openPersonalQuizCreator()">+ New Self Quiz</button>
    </div>

    <div class="card hero-result-card anim-in">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <div>
          <h3 style="font-size:17px;">🔒 My Personal Self-Quizzes</h3>
          <div class="hero-sub">Your private AI revision history</div>
        </div>
        <button class="btn btn-sm btn-glass" onclick="openPersonalHistoryView(true)">Sync</button>
      </div>
      <div class="stat-grid-3">
        <div class="stat-box"><div class="stat-val" style="color:#a5b4fc">${list.length}</div><div class="stat-lbl">Total Quizzes</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#34d399">${avgPct}%</div><div class="stat-lbl">Avg Score</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#38bdf8">${avgAcc}%</div><div class="stat-lbl">Accuracy</div></div>
      </div>
    </div>

    ${list.length ? `<div class="filter-bar">${catPills}</div>` : ""}
    ${page57.controls}${cardsHtml}${page57.controls}
  `;
}

function openPersonalQuizReview(quizId) {
  haptic(10);
  pqHistoryViewActive = false;
  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("history");
  historyFolder = null;
  historySubjectId = null;
  historyInspectUserId = null;
  if (typeof pyqViewActive !== "undefined") pyqViewActive = false;
  if (typeof pyqReviewId !== "undefined") pyqReviewId = null;
  pqReviewQuizId = quizId;
  pqReviewStatusFilter = "all";
  window.scrollTo({ top: 0, behavior: "instant" });
  renderPersonalQuizReview();
}

function setPqReviewFilter(val) {
  openPersonalQuizViewer(pqReviewQuizId, "solution", val === "correct" ? "right" : val);
}

function openPersonalQuizViewer(quizId, mode = "solution", statusFilter = "all") {
  const quiz = pqCache.list.find((x) => x.id === quizId);
  if (!quiz || !quiz.attempt || !quiz.attempt.result || !Array.isArray(quiz.questions) || !quiz.questions.length) {
    showToast("Could not load quiz questions.", "warn");
    return;
  }

  const att = quiz.attempt;
  const answers = att.answers || {};
  const markedMap = att.marked || {};
  const qTimes = att.qTimes || {};

  const items = quiz.questions.map((q, idx) => {
    const chosen = answers[q.id] || null;
    const examStatus = !chosen ? "skipped" : chosen === q.correct ? "right" : "wrong";
    const marksBadgeText =
      examStatus === "right"
        ? `Right (+${quiz.marksPerQ})`
        : examStatus === "wrong"
        ? `Wrong (-${quiz.negMark})`
        : "Skipped (0)";
    const pqKey = `pq_${quiz.id}_${q.id}`;
    const pqExamMk = Boolean(markedMap[q.id]);
    const pqIsStar = typeof cbtIsQuestionStarred === "function" ? cbtIsQuestionStarred(pqKey, pqExamMk) : pqExamMk;
    return {
      uidKey: pqKey,
      starKey: pqKey,
      examMarked: pqExamMk,
      qNum: idx + 1,
      q,
      examChosen: chosen,
      examStatus,
      isStar: pqIsStar,
      timeSec: qTimes[q.id] || 0,
      sourceLabel: "",
      marksBadgeText,
      leitnerEligible: false
    };
  });

  if (typeof cbtOpenUniversalViewer === "function") {
    cbtOpenUniversalViewer({
      source: "personal",
      title: quiz.title || "Self Quiz",
      mode: mode === "practice" ? "practice" : "solution",
      initialStatusFilter: statusFilter || "all",
      preserveOrigChips: true,
      showFinishSummary: false,
      items,
      onBack: () => {
        pqReviewQuizId = quiz.id;
        renderPersonalQuizReview();
        window.scrollTo({ top: 0, behavior: "instant" });
      }
    });
  }
}

function renderPersonalQuizReview() {
  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab("history");
  const quiz = pqCache.list.find((x) => x.id === pqReviewQuizId);
  if (!quiz || !quiz.attempt || !quiz.attempt.result) return openPersonalHistoryView();

  const att = quiz.attempt;
  const r = att.result;
  const markedMap = att.marked || {};
  const starCount = quiz.questions.filter((q) => (typeof cbtIsQuestionStarred === "function" ? cbtIsQuestionStarred(`pq_${quiz.id}_${q.id}`, markedMap[q.id]) : Boolean(markedMap[q.id]))).length;
  const accuracyPct = r.attempted > 0 ? Math.round((r.correct / r.attempted) * 100) : 0;
  const avgSec = r.totalQ > 0 && r.totalTimeSec ? Math.round(r.totalTimeSec / r.totalQ) : 0;

  const clampedPct = Math.max(0, Math.min(100, r.percent));
  const ringC = 213.63;
  const ringOffset = ringC - (ringC * clampedPct) / 100;

  document.getElementById("main-view").innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
      <button type="button" class="btn btn-sm btn-outline" onclick="openPersonalHistoryView()">&larr; Self History</button>
      <button type="button" class="btn btn-sm btn-danger-outline" onclick="deletePersonalQuiz('${escJs(quiz.id)}')">🗑️ Delete</button>
    </div>

    <div class="card hero-result-card anim-in">
      <div class="hero-top">
        <div>
          <h3 style="font-size:17px;">${esc(quiz.title)}</h3>
          <div class="hero-sub">🔒 Private Self-Quiz • ${esc(quiz.category)} • 📅 ${esc(formatExamDate(quiz))}</div>
          <div class="scope-pill">
            Attempts: ${quiz.attemptCount || 1}${quiz.bestPercent !== null && quiz.bestPercent !== undefined ? ` • Best: ${quiz.bestPercent}%` : ""}
          </div>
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
            <span class="ring-pct">${r.percent}%</span>
            <span class="ring-lbl">Score</span>
          </div>
        </div>
      </div>

      <div class="stat-grid-3">
        <div class="stat-box"><div class="stat-val" style="color:#a5b4fc">${r.marks}/${r.maxMarks}</div><div class="stat-lbl">Marks</div></div>
        <div class="stat-box"><div class="stat-val">${r.attempted}/${r.totalQ}</div><div class="stat-lbl">Attempted</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#38bdf8">${accuracyPct}%</div><div class="stat-lbl">Accuracy</div></div>
        <div class="stat-box clickable" onclick="openPersonalQuizViewer('${escJs(quiz.id)}', 'solution', 'all')"><div class="stat-val">${r.totalQ}</div><div class="stat-lbl">Total Qs ↗</div></div>
        <div class="stat-box clickable" onclick="openPersonalQuizViewer('${escJs(quiz.id)}', 'solution', 'right')"><div class="stat-val" style="color:#34d399">${r.correct}</div><div class="stat-lbl">Right ↗</div></div>
        <div class="stat-box clickable" onclick="openPersonalQuizViewer('${escJs(quiz.id)}', 'solution', 'wrong')"><div class="stat-val" style="color:#fb7185">${r.wrong}</div><div class="stat-lbl">Wrong ↗</div></div>
        <div class="stat-box clickable" onclick="openPersonalQuizViewer('${escJs(quiz.id)}', 'solution', 'skipped')"><div class="stat-val" style="color:#fbbf24">${r.skipped}</div><div class="stat-lbl">Skipped ↗</div></div>
        <div class="stat-box clickable" onclick="openPersonalQuizViewer('${escJs(quiz.id)}', 'solution', 'starred')"><div class="stat-val" style="color:#c084fc">★ ${starCount}</div><div class="stat-lbl">Starred ↗</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#e2e8f0">${avgSec ? formatQTime(avgSec) : "--"}</div><div class="stat-lbl">Avg Time/Q</div></div>
      </div>
    </div>

    <div class="card uv-action-panel anim-in">
      <div class="uv-panel-head">
        <strong>Review & Practice Modes</strong>
        <span class="cat-mini-pill" style="background:var(--primary-soft);color:var(--primary);">${r.totalQ} Qs</span>
      </div>
      <div class="uv-mode-grid-2">
        <button type="button" class="btn btn-primary" onclick="openPersonalQuizViewer('${escJs(quiz.id)}', 'solution', 'all')">
          👁 View Solutions
        </button>
        <button type="button" class="btn btn-purple" onclick="openPersonalQuizViewer('${escJs(quiz.id)}', 'practice', 'all')">
          🎯 Practice Again
        </button>
      </div>
      <button type="button" class="btn btn-success btn-full" style="margin-top:8px;" onclick="startPersonalExam('${escJs(quiz.id)}', true)">
        🔄 Fresh Exam (Timer ON • New Score)
      </button>
      <div class="uv-panel-hint">
        • <b>View Solutions:</b> Browse all answers & Exam Notes 1-by-1.<br/>
        • <b>Practice Again:</b> Timer OFF, blank options, official score stays 100% safe.<br/>
        • <b>Fresh Exam:</b> Real countdown timer — records a new official attempt.
      </div>
    </div>
  `;
}

async function deletePersonalQuiz(quizId) {
  const session = cbtSession();
  if (!cbtValid(session)) return;
  if (!confirm("Permanently delete this private quiz?")) return;
  setLoading(true, "Deleting quiz...");
  try {
    await fs
      .collection("personal")
      .doc(currentUser.id)
      .collection("quizzes")
      .doc(quizId)
      .delete();
    if (!cbtValid(session)) return;
    gsRemember57('pq',quizId);gsCleanProgress57();
    pqCache.list = pqCache.list.filter((q) => q.id !== quizId);
    showToast("Private quiz deleted");
    openPersonalHistoryView();
  } catch (err) {
    console.error(err);
    showToast("Delete failed.", "warn");
  } finally {
    setLoading(false);
  }
}

// V57. Summary reads and explicit revision requests share a bounded queue.
const gs57IO={running:0,queue:[]};
function gsPump57(){
  while(gs57IO.running<4 && gs57IO.queue.length){
    const {run,allow,ok,fail}=gs57IO.queue.shift();
    if(!allow()){ok(null);continue;}
    gs57IO.running++;
    Promise.resolve().then(run).then(ok,fail).finally(()=>{gs57IO.running--;gsPump57()});
  }
}
function gsRead57(run,allow=()=>true){
  return new Promise((ok,fail)=>{gs57IO.queue.push({run,allow,ok,fail});gsPump57()});
}
async function gsWorkers57(rows,fn,allow=()=>true){
  let next=0;
  await Promise.all(Array.from({length:Math.min(4,rows.length)},async()=>{
    while(next<rows.length && allow()){const i=next++;await fn(rows[i],i);}
  }));
}
let gsShelf=null;
function gsShelf57(){
  const owner=cbtSession();
  if(!gsShelf || owner.uid!==gsShelf.owner.uid || owner.epoch!==gsShelf.owner.epoch)
    gsShelf={owner,errors:new Set(),groups:new Set(),requested:new Set(),missing:new Set(),serial:0,lru:new Map(),memo:null};
  return gsShelf;
}
function gsMeta57(id){
  const x=gsShelf57(),ms=pyqIndexCache.metas||[];
  if(x.ms!==ms || x.size!==ms.length){x.ms=ms;x.size=ms.length;x.byId=new Map(ms.map((m,i)=>[m.id,i]));}
  const m=ms[x.byId.get(id)];
  return m?.id===id?m:ms.find(a=>a.id===id);
}
function gsTrim57(id=null){
  const x=gsShelf57();
  if(id!=null){
    x.lru.delete(id);
    const v=pyqBankCache[id];
    if(v)x.lru.set(id,JSON.stringify(v).length*2);
  }
  let bytes=0;for(const n of x.lru.values())bytes+=n;
  for(const [key,n] of x.lru){
    if(x.lru.size<=32 && bytes<16*1024*1024)break;
    if(key===id || key===pyqActiveMeta?.id || key===pyqReviewId || x.requested.has('pyq_'+key) || statsJobs.has(key))continue;
    delete pyqBankCache[key];delete pyqBankCacheMetaTs[key];
    cbtBankRevisions.delete(key);statsBankStates.delete(key);x.lru.delete(key);bytes-=n;
  }
}
function gsCancel57(clear=false){
  gsStop58();
  const x=gsShelf57();x.memo=null;
  if(clear){
    x.requested.clear();
    for(const key of x.groups)if(!examSubjectId&&!historySubjectId)delete db.sets[key];
    x.groups.clear();gsTrim57();
  }
}
function gsGroupIssue57(){
  const x=gsShelf57();
  if(!x.errors.size)return '';
  return `<div class="card gs57-notice" role="status">${x.errors.size} group result pending. Available scores only. <button type="button" class="btn btn-sm btn-outline" onclick="renderStatsTab(false)">Retry</button></div>`;
}
async function gsResults57(subs,owner,force){
  const x=gsShelf57(),token=cbtViewToken(), valid=()=>cbtValid(owner)&&cbtViewValid(token);
  const ids=new Set(subs.map(s=>s.id));
  for(const id of x.errors)if(!ids.has(id))x.errors.delete(id);
  const todo=subs.filter(s=>{
    const k=s.id+'_'+owner.uid,a=db.attempts[k],status=db.attemptStatuses[k];
    return !a?.result || !a.submittedAt || x.errors.has(s.id) || (status?.submittedAt&&status.submittedAt!==a.submittedAt) || (force && !status?.submittedAt);
  });
  await gsWorkers57(todo,async s=>{
    const k=s.id+'_'+owner.uid;
    try{
      const snap=await gsRead57(()=>fs.collection('attempts').doc(k).get(),valid);
      if(!valid()||!db.subjects.some(r=>r.id===s.id&&!r.archived))return;
      const a=snap?.exists && snap.data();
      if(!a?.result||!a.submittedAt||a.userId&&a.userId!==owner.uid||a.subjectId&&a.subjectId!==s.id)throw Error('Missing result');
      db.attempts[k]=a;x.errors.delete(s.id);
    }catch(_){if(valid())x.errors.add(s.id);}
  },valid);
  return valid();
}
function gsHasGroup57(sub){
  if(!sub)return false;
  const authors=getEligibleAuthorIdsForUser(sub,currentUser.id);
  if(!authors.length)return false;
  const ids=new Set();
  for(const aid of authors){
    const set=db.sets[sub.id+'_'+aid];
    if(set?.status!=='submitted'||!set.questions?.length)return false;
    for(const q of set.questions){if(!q?.id||ids.has(q.id))return false;ids.add(q.id);}
  }
  const a=getAttempt(sub.id,currentUser.id);
  return !!a?.result&&(!a.result.totalQ||Number(a.result.totalQ)===ids.size)&&Object.keys(a.answers||{}).every(id=>ids.has(id));
}
function gsStars57(prefix,marked,index){
 const stars=cbtCloudSyncGet()?.stars||{},start=prefix+'_';
 let n=Object.keys(marked).filter(id=>marked[id]).length;
 for(const k of index.get(prefix)||[]){
   const id=k.slice(start.length);
   n+=Number(!!stars[k])-Number(!!marked[id]);
 }
 return Math.max(0,n);
}
function gsReviewMismatch57(m,a){
 const r=a?.lastAttempt?.result;
 const v=document.getElementById('main-view');
 v.innerHTML=`<div class="card"><h3>${esc(m?.title||'Test review')}</h3><p role="alert">The saved answers and current question paper could not be matched. Your score is preserved.</p>
   ${r?`<p>Last score · ${esc(String(r.marks??'—'))} / ${esc(String(r.maxMarks??'—'))}</p>`:''}
   <button class="btn btn-outline" onclick="switchTab('history')">Back to tests</button>
   ${m?`<button class="btn btn-primary" onclick="loadPyqIndex(true,true).then(()=>openPyqReview('${escJs(m.id)}')).catch(()=>showToast('Sync unavailable','warn'))">Retry</button>
   <button class="btn btn-outline" onclick="openPyqUnattemptedModal('${escJs(m.id)}')">Try current paper</button>`:''}</div>`;
}


function gsPage57(key,filter,rows){
 const shelf=gsShelf57(),pages=shelf.pages??=new Map();
 const id=JSON.stringify([key,filter]);
 const max=Math.max(1,Math.ceil(rows.length/25)),p=Math.min(max-1,pages.get(id)||0);
 shelf['page_'+key]={id,p,max};
 const controls=max===1?'':`<div class="gs57-pages" data-list="${key}">
 <button type="button" class="btn btn-sm btn-outline" ${p===0?'disabled':''} onclick="gsFlip57('${key}',-1)">← Prev</button>
 <select aria-label="Page" onchange="gsFlip57('${key}',this.value-${p})">${Array.from({length:max},(_,i)=>`<option value="${i}" ${i===p?'selected':''}>${i*25+1}–${Math.min(rows.length,(i+1)*25)} / ${rows.length}</option>`).join('')}</select>
 <button type="button" class="btn btn-sm btn-outline" ${p===max-1?'disabled':''} onclick="gsFlip57('${key}',1)">Next →</button></div>`;
 return {items:rows.slice(p*25,p*25+25),controls};
}
function gsFlip57(k,delta){
 const s=gsShelf57(),v=s['page_'+k];
 if(!v)return;
 s.pages.set(v.id,Math.max(0,Math.min(v.max-1,v.p+delta)));
 const render={full:renderPyqFullMocksList,chapter:renderPyqSubjectChapterList,private:renderPersonalHistoryList,groups:()=>renderHistoryFolderView(historyFolder,db.subjects.filter(t=>!t.archived&&t.status!=='draft'))};
 render[k]();
 document.querySelector('.gs57-pages[data-list="'+k+'"]')?.scrollIntoView({block:'start'});
}
document.addEventListener('keydown',e=>{
 if(e.target.matches?.('.gs57-link')&&(e.key==='Enter'||e.key===' ')){e.preventDefault();if(!e.repeat)e.target.click();}
});



// My Stats uses scores and small per-test counters. Question content stays out of this model.
function gsFacts58(records, starIndex){
  const now=Date.now(), stars=cbtCloudSyncGet().stars||{}, leitner=cbtLeitnerLoadMap();
  const byId=new Map(records.map(r=>[r.id,r])), linked=new Map();
  // Question IDs, chapter IDs and group IDs can all contain underscores.
  for(const k of Object.keys(leitner)){
    for(let i=k.lastIndexOf('_');i>0;i=k.lastIndexOf('_',i-1)){
      const prefix=k.slice(0,i);
      if(!byId.has(prefix))continue;
      if(!linked.has(prefix))linked.set(prefix,[]);
      linked.get(prefix).push(k.slice(i+1));break;
    }
  }
  for(const r of records){
    const a=r.attempt,p=a.answers||{},marked=a.marked||{},result=r.result;
    const right=Number(result.correct)||0,wrong=Number(result.wrong??(Number(result.attempted)-right))||0;
    const skipped=Number(result.skipped??(Number(result.totalQ)-right-wrong))||0;
    const markedIds=new Set(Object.keys(marked).filter(id=>marked[id]));
    for(const k of starIndex.get(r.id)||[]){
      const id=k.slice(r.id.length+1);
      if(stars[k])markedIds.add(id);else markedIds.delete(id);
    }
    const key=a.answerKey;
    if(key)for(const id of markedIds)if(!Object.hasOwn(key,id))markedIds.delete(id);
    r.starCount=markedIds.size;
    r.marked59=markedIds;
    r.linked59=linked.get(r.id)||[];
    const c=r.count={wrong,right,skipped,starred:r.starCount,all:wrong,due:0,mastered:0,
      box1:0,box2:0,box3:0,box4:0,unlocks:Infinity,next:0,boxDue:[0,0,0,0,0]};
    let remaining=wrong, extra=0, mask;
    for(const id of new Set([...markedIds,...(linked.get(r.id)||[])])){
      let isWrong=false;
      if(wrong&&p[id]){
        if(!right)isWrong=true;
        else if(key&&key[id])isWrong=key[id]!==p[id];
        else{
          if(mask===undefined)mask=gsReadMask58(r);
          if(!mask){c.unknown=true;if(markedIds.has(id))c.unknownUnion=true;continue;}
          isWrong=mask.has(id);
        }
      }
      if(isWrong)remaining--;
      else if(markedIds.has(id))extra++;
      else continue;
      const state=cbtLeitnerGetState(r.id+'_'+id,leitner,now);
      c['box'+state.box]++;
      if(state.isDue){c.due++;c.boxDue[state.box]++;}
      else if(state.daysLeft<c.unlocks){c.unlocks=state.daysLeft;c.next=1;}
      else if(state.daysLeft===c.unlocks)c.next++;
      if(state.isMastered)c.mastered++;
    }
    // Every previously unseen mistake is due in box 1.
    c.all+=extra;c.box1+=remaining;c.due+=remaining;c.boxDue[1]+=remaining;
  }
}
function gsMaskId58(r){
  const version=r.sourceType==='group'?db.subjects.find(t=>t.id===r.rawId)?.updatedAt:cbtBankStamp(r.rawId);
  return JSON.stringify([currentUser.id,r.id,r.submittedAt,r.result.totalQ,r.result.wrong,version]);
}
function gsReadMask58(r){
  const memo=gsShelf57().masks??=new Map(), stamp=gsMaskId58(r);
  if(memo.has(stamp))return memo.get(stamp);
  return null;
}
function gsSetMask58(r,items){
  // Keep only the wrong IDs of verified legacy attempts, scoped to this login and revision.
  const wrong=new Set(items.filter(v=>v.isWrong).map(v=>v.q.id));
  (gsShelf57().masks??=new Map()).set(gsMaskId58(r),wrong);
}
function gsPlain58(filter){return ['wrong','right','starred','skipped'].includes(filter);}
function gsMatches58(r){
  return (vaultSourceFilter==='all'||vaultSourceFilter===r.sourceType)&&
    (vaultCategoryFilter==='all'||vaultCategoryFilter===r.folderKey)&&(vaultSubjectFilter==='all'||vaultSubjectFilter===r.id);
}
function gsTally58(data){
  const selected=data.testRecords.filter(gsMatches58);
  const sum=(key,rows=selected)=>rows.reduce((n,r)=>n+r.count[key],0);
  const unknown=selected.some(r=>r.count.unknown);
  const pending=selected.some(r=>r.count.unknown&&gsShelf57().missing.has(r.id))?'—':'<i class="gs58-pulse" aria-hidden="true"></i>';
  const count=(key)=>key==='all'&&!selected.some(r=>r.count.unknownUnion)?sum(key):unknown&&!gsPlain58(key)?pending:sum(key);
  const source=(type)=> {
    const list=data.testRecords.filter(r=>type==='all'||type===r.sourceType);
    return list.some(r=>r.count.unknownUnion)?(type===vaultSourceFilter?pending:'—'):sum('all',list);
  };
  const nextUnlockMinDays=selected.reduce((d,r)=>Math.min(d,r.count.unlocks),Infinity);
  const nextUnlockCount=sum('next',selected.filter(r=>r.count.unlocks===nextUnlockMinDays));
  const boxCounts={},boxDueCounts={};
  for(let i=1;i<=4;i++){
    boxCounts[i]=count('box'+i);boxDueCounts[i]=unknown?0:selected.reduce((n,r)=>n+r.count.boxDue[i],0);
  }
  return {count,source,unknown,boxCounts,boxDueCounts,nextUnlockMinDays,nextUnlockCount,
    dueCount:count('due'),masteredCount:count('mastered'),pending};
}


// One paper at a time for viewing. Four document reads maximum across all workers.
function gsLive58(r){
  if(gsRetired57().has(r.id))return false;
  if(r.sourceType==='group'){
    return db.subjects.some(s=>s.id===r.rawId&&s.status!=='draft'&&!s.archived)&&
      getAttempt(r.rawId,currentUser.id)?.submittedAt===r.attempt.submittedAt;
  }
  return pyqIndexCache.uid===currentUser.id && !!gsMeta57(r.rawId) &&
    pyqIndexCache.attempts[r.rawId]?.lastAttempt?.submittedAt===r.attempt.submittedAt;
}
async function gsPaper58(r,allow){
  const x=gsShelf57(), id=r.rawId, token=cbtViewToken(), stamp=gsMaskId58(r);
  const valid=()=>cbtViewValid(token)&&gsLive58(r)&&stamp===gsMaskId58(r);
  if(!allow()||!valid())return null;
  const jobs=x.reads??=new Map();
  if(jobs.has(stamp)){
    const prev=await jobs.get(stamp);
    if(prev||!allow()||!valid())return prev;
  }
  const job=(async()=>{
    try{
      if(r.sourceType==='group'){
        const sub=db.subjects.find(s=>s.id===id);
        const authors=getEligibleAuthorIdsForUser(sub,currentUser.id);
        await gsWorkers57(authors,async aid=>{
          const k=id+'_'+aid;
          if(db.sets[k]?.status==='submitted'&&db.sets[k].questions?.length)return;
          const snap=await gsRead57(()=>fs.collection('sets').doc(k).get(),()=>valid()&&allow());
          if(!valid()||!allow())return;
          const set=snap?.exists&&snap.data();
          if(!set?.questions?.length||set.status!=='submitted'||set.authorId&&set.authorId!==aid||set.subjectId&&set.subjectId!==id)return;
          db.sets[k]=set;x.groups.add(k);
        },()=>valid()&&allow());
        if(!valid()||!allow()||!gsHasGroup57(sub))return null;
      }else if(!cbtVaultRows(id).length){
        if(['failed','unavailable'].includes(cbtBankState(id))){
          statsBankStates.delete(id);delete pyqBankCache[id];delete pyqBankCacheMetaTs[id];
        }
        await cbtLoadPyqBanksLimited([id],false,()=>valid()&&allow());
        if(valid()&&allow()&&cbtBankState(id)==='idle')await cbtLoadPyqBanksLimited([id],false,()=>valid()&&allow());
      }
      if(!valid()||!allow())return null;
      const items=collectMyVaultAndStats(r.id).vaultItems;
      if(!items.length||items.length!==Number(r.result.totalQ)||
         items.filter(v=>v.isWrong).length!==r.count.wrong||items.filter(v=>v.isRight).length!==r.count.right)return null;
      if(!r.attempt.answerKey)gsSetMask58(r,items);
      x.missing.delete(r.id);
      return items;
    }catch(_){return null;}
    finally{
      if(cbtValid(token)){
        gsTrim57();
        if(!examSubjectId&&!historySubjectId){
          for(const k of x.groups){
            if(x.groups.size<=24)break;
            if([...jobs.keys()].some(s=>k.startsWith(JSON.parse(s)[1]+'_')))continue;
            delete db.sets[k];x.groups.delete(k);
          }
        }
      }
    }
  })();
  jobs.set(stamp,job);
  try{return await job;}finally{if(jobs.get(stamp)===job)jobs.delete(stamp);}
}
function gsStop58(){
  const x=gsShelf57();
  x.watch?.disconnect();x.watch=null;clearTimeout(x.next);x.next=null;
  x.serial=(x.serial||0)+1;
  x.action=null;
  document.querySelector('#stats-vault-root')?.removeAttribute('aria-busy');
}
function gsVaultScope57(){
  renderVaultSectionOnly();
}
// A score already gives all four basic counters. Older tests only need disambiguation
// when a previously answered question also has a star or a spaced-revision entry.
function gsLegacy58(data){
  const x=gsShelf57(),todo=data.testRecords.filter(r=>gsMatches58(r)&&r.count.unknown&&!x.missing.has(r.id)).reverse();
  if(!todo.length||x.action)return;
  const token=cbtViewToken(),serial=x.serial;
  const valid=()=>x.serial===serial&&cbtViewValid(token)&&cbtStatsVisible()&&!x.action;
  const run=async()=>{
    if(!valid())return;
    const batch=todo.slice(0,2);
    await Promise.all(batch.map(async r=>{
      const items=await gsPaper58(r,valid);
      if(valid()&&!items)x.missing.add(r.id);
    }));
    if(!valid())return;
    // Do not replace a select while its native menu is open.
    const paint=()=>{
      if(!valid())return;
      if(document.activeElement?.matches('#stats-vault-root select')){
        x.next=setTimeout(paint,300);return;
      }
      cbtPatchStatsVault();
    };
    paint();
  };
  x.next=setTimeout(()=>{
    if(!valid())return;
    const node=document.querySelector('#stats-vault-root');
    if(document.hidden){
      document.addEventListener('visibilitychange',()=>{if(valid())gsLegacy58(data);},{once:true});
      return;
    }
    if(!node)return;
    if(data.testRecords.length<=4||!window.IntersectionObserver){run();return;}
    x.watch=new IntersectionObserver(([entry])=>{
      if(entry.isIntersecting&&valid()){x.watch?.disconnect();run();}
    },{rootMargin:'100px'});
    x.watch.observe(node);
  },data.testRecords.length>4?400:0);
}
function gsAction58(){
  const x=gsShelf57(),token=cbtViewToken(), root=document.getElementById('stats-vault-root');
  if(x.action)return null;
  gsStop58();
  const action=x.action={};
  action.valid=()=>cbtViewValid(token)&&x.action===action&&(cbtStatsVisible()||cbtIsRestoring||window.__cbtUvFromRefresh);
  action.finish=()=>{
    if(x.action!==action)return;
    x.action=null;root?.removeAttribute('aria-busy');
    if(root&&x.memo?.testRecords.some(r=>r.count.unknown)){
      queueMicrotask(()=>{if(root.isConnected&&cbtStatsVisible()&&!x.action)cbtPatchStatsVault();});
    }
  };
  root?.setAttribute('aria-busy','true');
  return action;
}
async function gsPrepare58(action,filter,restoreIds){
  let data=collectMyVaultAndStats();
  const inScope=r=>gsMatches58(r)&&(!restoreIds||restoreIds.has(r.id));
  if(!gsPlain58(filter)){
    const unresolved=data.testRecords.filter(r=>inScope(r)&&r.count.unknown);
    if(unresolved.length){
      await gsWorkers57(unresolved,async r=>{
        if(!await gsPaper58(r,action.valid)&&action.valid())gsShelf57().missing.add(r.id);
      },action.valid);
      if(!action.valid())return [];
      data=collectMyVaultAndStats();
    }
  }
  const rows=data.testRecords.filter(inScope);
  if(!gsPlain58(filter)&&rows.some(r=>r.count.unknown)){
    showToast('Some results could not be verified. Select a test or retry.','warn');
    return [];
  }
  return rows.filter(r=>r.count[filter]>0);
}
async function gsStudy58(size){
  const act=gsAction58();
  if(!act)return null;
  try{
    const f=vaultFilter;
    if(size===30&&gsBalanced59(f))return await gsBatch59(act,size,f);
    const rows=await gsPrepare58(act,f);
    const items=[];
    // Keep the previous due/box order. Once the top priority quota is met, later
    // tests cannot displace the selected cards (stable sort, zero nextDue first).
    const map=cbtLeitnerLoadMap();
    let best=0;
    for(const r of rows){
      if(!act.valid())return null;
      const page=await gsPaper58(r,act.valid);
      if(!act.valid())return null;
      if(!page){showToast('Test unavailable. Please retry.','warn');return null;}
      for(const item of page){
        const state=cbtLeitnerGetState(item.uidKey,map);
        if(!gsIncluded58(item,f,state))continue;
        items.push(item);
        if(state.box===1&&state.isDue&&!state.nextDue)best++;
      }
      if(best>=size)break;
    }
    if(!act.valid())return null;
    return items;
  }finally{act.finish();}
}
function gsIncluded58(v,f,state){
  if(f==='right')return v.isRight;
  if(f==='wrong')return v.isWrong;
  if(f==='skipped')return v.isSkipped;
  if(f==='starred')return v.isStarred;
  return (v.isWrong||v.isStarred)&&(f==='all'||(f==='due'&&state.isDue)||f==='box'+state.box);
}


// Use the known length of each test to keep the entire question strip navigable.
// Only the test at the current position needs its text and diagrams in memory.
function gsSlots58(rows,f){
  const items=[],groups=new Map(),map=cbtLeitnerLoadMap(),now=Date.now();
  function add(r,n,box){
    if(!n)return;
    if(!groups.has(r.id))groups.set(r.id,{r,f,map,now,blocks:[]});
    const group=groups.get(r.id);
    group.blocks.push({start:items.length,n,box});
    const status={wrong:'wrong',right:'right',skipped:'skipped'}[f];
    for(let i=0;i<n;i++)items.push({subId:r.id,group58:group,examStatus:status});
  }
  if(f==='due'){
    for(let b=1;b<=4;b++)for(const r of rows)add(r,r.count.boxDue[b],b);
  }else for(const r of rows.slice().reverse())add(r,r.count[f],0);
  return items;
}
async function gsFill58(items,g,valid){
  const {r,blocks,f,map,now}=g;
  const paper=await gsPaper58(r,valid);
  if(!valid()||!paper)return false;
  const matches=paper.filter(v=>gsIncluded58(v,f,cbtLeitnerGetState(v.uidKey,map,now)));
  if(f!=='due')matches.reverse();
  const slots=[];
  for(const {start,n,box} of blocks){
    const list=box?matches.filter(v=>cbtLeitnerGetState(v.uidKey,map,now).box===box):matches;
    if(list.length!==n)return false;
    list.forEach((v,i)=>slots.push([start+i,v]));
  }
  for(const [i,v] of slots){
    Object.assign(items[i],gsViewerItem59(v,f,i));
  }
  g.ready=true;
  return true;
}
async function openVaultQuickViewer(mode='practice',restore=null){
  const action=gsAction58();
  if(!action)return;
  try{
    const f=vaultFilter;
    let items;
    if(restore?.vaultOrder59||(!restore&&mode==='practice'&&gsBalanced59(f))){
      const batch=restore?.vaultOrder59?await gsRestoreBatch59(action,restore.vaultOrder59):await gsBatch59(action,50,f);
      if(!action.valid()||!batch?.length)return;
      items=batch.map((v,i)=>gsViewerItem59(v,f,i));
    }else{
      const rows=await gsPrepare58(action,f,restore?.selectedTests57?.length?new Set(restore.selectedTests57):null);
      if(!action.valid()||!rows.length)return;
      items=gsSlots58(rows,f);
      if(!items.length)return;
      const first=items[Math.min(items.length-1,Math.max(0,Number(restore?.idx)||0))].group58;
      const groups=new Set([first]);
      if(restore?.localPicks){
        for(const key of Object.keys(restore.localPicks)){
          const row=rows.filter(r=>key.startsWith(r.id+'_')).sort((a,b)=>b.id.length-a.id.length)[0];
          if(row)groups.add(items.find(i=>i.subId===row.id).group58);
        }
      }
      for(const g of groups){
        const ok=await gsFill58(items,g,action.valid);
        if(!action.valid())return;
        if(!ok){
          if(restore)throw Error('Unavailable result');
          showToast('Test unavailable or changed. Retry or select another test.','warn');return;
        }
      }
    }
    const title=(vaultCategoryFilter!=='all'?vaultCategoryFilter+' • ':'')+getVaultFilterLabel();
    cbtOpenUniversalViewer({source:'vault',title,mode:mode==='solution'?'solution':'practice',
      preserveOrigChips:false,showFinishSummary:true,items,
      onBack:()=>{renderStatsDashboard();scrollToVaultAnchor('instant');}});
  }finally{action.finish();}
}
function gsLoadSlot58(st,g){
  if(g.busy||g.failed)return;
  const token=cbtViewToken();
  const active=()=>cbtViewValid(token)&&cbtUvActive&&cbtUvState===st&&!st.finished;
  const valid=()=>active()&&st.items[st.idx]?.group58===g;
  g.busy=true;
  gsFill58(st.items,g,valid).then(ok=>{
    if(!valid())return;
    if(!ok){g.failed=true;return;}
    if(st.review58)for(const b of g.blocks)for(let i=b.start;i<b.start+b.n;i++){
      const it=st.items[i],pick=st.localPicks[it.uidKey]||null;
      it.examChosen=pick;it.examStatus=!pick?'skipped':pick===it.q.correct?'right':'wrong';
    }
  }).catch(()=>{if(valid())g.failed=true;}).finally(()=>{
    g.busy=false;
    if(!valid())return;
    const stage=document.getElementById('cbt-uv-stage');
    if(stage)stage.dataset.shellSig='';
    cbtUvRenderScreen();
  });
}
function gsRetrySlot58(){
  const g=cbtUvState?.items[cbtUvState.idx]?.group58;
  if(g){g.failed=false;cbtUvRenderScreen();}
}


// V59 · Practice/flashcard sampling is limited to the five ordinary Vault filters.
// The upper Leitner action and the full solutions browser keep their original rules.
function gsBalanced59(f){return f==='all'||gsPlain58(f);}
function gsVaultKey59(base){return 'gs:vault59:'+JSON.stringify([currentUser.id,base]);}
function gsDropVault59(base){
  if(!currentUser)return;
  gsShelf57().local59?.delete(base);
  try{localStorage.removeItem(gsVaultKey59(base));}catch(_){}
}
// Only answered/rated IDs, their original status, and the signed last review time.
// Never store a paper or write to the user's exam, result or Firebase profile.
function gsLog59(base,stamp){
  const cache=gsShelf57().local59??=new Map();
  let entry=cache.get(base);
  if(entry?.stamp===stamp)return entry.log;
  let log=Object.create(null);
  try{
    const value=JSON.parse(localStorage.getItem(gsVaultKey59(base))||'null');
    if(value?.stamp===stamp&&value.log&&typeof value.log==='object')Object.assign(log,value.log);
  }catch(_){}
  cache.set(base,{stamp,log});
  return log;
}
function gsRememberPractice59(item,ok){
  if(!currentUser||item?.stamp59==null||!item.q?.id||!item.subId||gsRetired57().has(item.subId))return;
  const key=gsVaultKey59(item.subId),stamp=item.stamp59,log=gsLog59(item.subId,stamp);
  const status=item.original59||(item.isWrong?'wrong':item.isRight?'right':'skipped');
  log[item.q.id]=[ok?Date.now():-Date.now(),status];
  try{localStorage.setItem(key,JSON.stringify({stamp,log}));}catch(_){}
}
window.addEventListener('storage',e=>{
  if(currentUser&&(!e.key||e.key.startsWith('gs:vault59:')))gsShelf57().local59?.clear();
});
function gsPrior59(r,id,log,map){
  const state=map[r.id+'_'+id];
  const local=Number(log[id]?.[0])||0, remote=Number(state?.lastAt)||0;
  const last=Math.max(Math.abs(local),remote);
  if(!last)return null;
  const missed=Math.abs(local)>=remote?local<0:state.box===1&&!state.nextDue;
  return {r,id,last,missed,locked:Number(state?.nextDue)>Date.now()};
}
function gsShuffle59(list){
  for(let i=list.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [list[i],list[j]]=[list[j],list[i]];
  }
  return list;
}
// Skip fully practised papers without fetching their contents again. Only skip if
// the saved IDs account for all members of this filter for this exact attempt.
function gsCovered59(r,f,log,map){
  if(r.count.unknown&&f==='all')return null;
  const ids=new Set([...Object.keys(log),...r.linked59]);
  if(ids.size<r.count[f])return null;
  const found=[],answers=r.attempt.answers||{},key=r.attempt.answerKey;
  const mask=key?null:gsReadMask58(r);
  for(const id of ids){
    if(key&&!Object.hasOwn(key,id))continue;
    const known=log[id]?.[1],picked=answers[id];
    if(!known&&!key&&!picked&&!r.marked59.has(id))continue;
    const status=!picked?'skipped':key?(key[id]===picked?'right':'wrong')
      :mask?(mask.has(id)?'wrong':'right'):known;
    const starred=r.marked59.has(id);
    if(f==='all'?(status!=='wrong'&&!starred):f==='starred'?!starred:status!==f)continue;
    const prior=gsPrior59(r,id,log,map);
    if(prior)found.push(prior);
  }
  return found.length===r.count[f]?found:null;
}
async function gsMaterialize59(seq,act){
  const byTest=new Map(),out=Array(seq.length);
  for(let i=0;i<seq.length;i++){
    const v=seq[i];
    if(v.item){out[i]=v.item;continue;}
    if(!byTest.has(v.r))byTest.set(v.r,[]);
    byTest.get(v.r).push(i);
  }
  await gsWorkers57([...byTest],async([r,indexes])=>{
    const bank=await gsPaper58(r,act.valid);
    if(!bank||!act.valid())return;
    const byId=new Map(bank.map(v=>[String(v.q.id),v]));
    for(const i of indexes)out[i]=byId.get(seq[i].id);
  },act.valid);
  if(!act.valid())return null;
  for(let i=0;i<out.length;i++){
    const v=out[i],r=seq[i].r;
    if(!v||v.subId!==r.id||String(v.q.id)!==seq[i].id||!gsLive58(r))return null;
    v.stamp59=r.submittedAt;
  }
  return out;
}
async function gsRestoreBatch59(act,order){
  if(!Array.isArray(order)||!order.length||order.length>50)throw Error('Invalid practice selection');
  const rows=new Map(collectMyVaultAndStats().testRecords.filter(gsMatches58).map(r=>[r.id,r]));
  const seen=new Set(),seq=[];
  for(const [base,id,stamp] of order){
    const r=rows.get(base),uid=base+'_'+id;
    if(!r||r.submittedAt!==stamp||seen.has(uid))throw Error('Practice paper changed');
    seen.add(uid);seq.push({r,id});
  }
  const out=await gsMaterialize59(seq,act);
  if(act.valid()&&!out)throw Error('Practice unavailable');
  return out;
}
async function gsBatch59(act,size,f){
  const data=collectMyVaultAndStats();
  getFilteredVaultBundle(data);
  const rows=data.testRecords.filter(r=>gsMatches58(r)&&(r.count[f]>0||f==='all'&&r.count.unknown));
  const mixed=vaultSubjectFilter==='all',half=size/2;
  const older=[],newer=[],repeats=[],seen=new Set(),map=cbtLeitnerLoadMap();
  let lo=0,hi=rows.length-1,failed=false;
  async function visit(r,fromEnd){
    const log=gsLog59(r.id,r.submittedAt);
    const covered=gsCovered59(r,f,log,map);
    if(covered){repeats.push(...covered);return;}
    const page=await gsPaper58(r,act.valid);
    if(!act.valid())return;
    if(!page){failed=true;return;}
    const dest=fromEnd?newer:older;
    for(const item of fromEnd?page.slice().reverse():page){
      if(!gsIncluded58(item,f,null)||seen.has(item.uidKey))continue;
      seen.add(item.uidKey);
      const id=String(item.q.id),prev=gsPrior59(r,id,log,map);
      if(prev){repeats.push(prev);continue;}
      dest.push({r,id,item});
    }
  }
  // Rows are ordered by submission time. Walk in from both ends until each
  // quota is full. The two cursors never schedule the same paper twice.
  while(lo<=hi&&act.valid()){
    const work=[];
    if(mixed&&older.length<half)work.push(visit(rows[lo++],false));
    if(lo<=hi&&newer.length<(mixed?half:size))work.push(visit(rows[hi--],true));
    if(!work.length)break;
    await Promise.all(work);
    if(failed||!act.valid())break;
  }
  if(!act.valid())return null;
  if(failed){showToast('Test unavailable or changed. Retry or select another test.','warn');return null;}
  // If the cursors meet inside the same paper, use its opposite ends for
  // both quotas. Never duplicate a question to fill a short batch.
  const unseen=mixed?older.concat(newer.reverse()):newer;
  const picked=mixed&&unseen.length>size?unseen.slice(0,half).concat(unseen.slice(-half)):unseen.slice(0,size);
  if(picked.length<size&&repeats.length){
    repeats.sort((a,b)=>Number(a.locked)-Number(b.locked)||Number(b.missed)-Number(a.missed)||a.last-b.last);
    picked.push(...repeats.slice(0,size-picked.length));
  }
  if(!picked.length)return [];
  if(mixed)gsShuffle59(picked);
  const out=await gsMaterialize59(picked,act);
  if(!act.valid())return null;
  if(!out||new Set(out.map(v=>v.uidKey)).size!==out.length||out.some(v=>!gsIncluded58(v,f,null))){
    showToast('Test unavailable or changed. Retry or select another test.','warn');return null;
  }
  return out;
}
function gsViewerItem59(v,f,i){
  const status=v.isRight?'right':v.isWrong?'wrong':'skipped';
  return {
    subId:v.subId,uidKey:v.uidKey,starKey:v.uidKey,examMarked:!!v.examMarked,qNum:i+1,q:v.q,
    examChosen:v.chosen||null,examStatus:status,isStar:!!v.isStarred,timeSec:v.timeSec||0,
    sourceLabel:v.sourceBadge+' • <b>'+esc(v.subTitle)+'</b>'+(!v.isSingle&&v.authorName?' • By '+esc(v.authorName):''),
    leitnerEligible:f!=='right'&&f!=='skipped'&&(v.isWrong||v.isStarred),
    ...(v.stamp59!=null?{stamp59:v.stamp59,original59:status}:{})
  };
}

