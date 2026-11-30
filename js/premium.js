/* =========================================================
   PREMIUM MODULE: BULK PARSER, PERSONAL STATS,
   MISTAKE & STAR VAULT + MINI REVISION QUIZ
========================================================= */

let statsLoadedForUid = null;
let vaultFilter = "all"; // 'all' | 'wrong' | 'starred' | 'skipped'
let vaultSubjectFilter = "all";
let vaultShowAnswers = false;

// Mini Revision Quiz State (Local practice only, cloud data untouched)
let revQuizActive = false;
let revQuizItems = [];
let revQuizIdx = 0;
let revQuizAnswers = {};
let revQuizFinished = false;

/* =========================================================
   1. SMART BULK QUESTION PARSER (10-25 Qs EK SAATH)
========================================================= */
function openBulkParserModal() {
  if (!builderSubjectId) return;
  const sub = db.subjects.find((s) => s.id === builderSubjectId);
  if (!sub || sub.status !== "draft") return;

  openModal(
    "Bulk Question Paste (Smart Parser)",
    `<p class="muted" style="margin-bottom:10px;">PDF, WhatsApp ya Notes se 10–25 questions ek saath paste karo. App automatically Question, Options (A-D), Answer aur Solution alag kar dega.</p>
     <div class="bulk-format-hint">
       <b>Format Example:</b><br/>
       1. Bharat ka samvidhan kab lagu hua?<br/>
       A) 15 Aug 1947 &nbsp; B) 26 Jan 1950<br/>
       C) 26 Nov 1949 &nbsp; D) 2 Oct 1950<br/>
       Ans: B<br/>
       Exp: 26 January 1950 ko purna roop se lagu hua.
     </div>
     <div class="form-group" style="margin-top:10px;">
       <label>Common Topic Tag (Optional — sabhi pasted Qs par lagega)</label>
       <input type="text" id="bulk-topic-in" placeholder="Jaise: Polity / Static GK / Maths" />
     </div>
     <div class="form-group">
       <label>Yahan Questions Paste Karo</label>
       <textarea id="bulk-raw-text" style="min-height:170px;line-height:1.45;" placeholder="Apne questions yahan paste karo..."></textarea>
     </div>
     <div id="bulk-preview-area"></div>
     <div class="btn-row">
       <button type="button" class="btn btn-outline" onclick="previewBulkQuestions()">Preview Check Karo</button>
       <button type="button" class="btn btn-success" style="flex:1;" onclick="saveBulkQuestions()">Sabhi Questions Save Karo</button>
     </div>`
  );
}

function parseBulkText(rawText, defaultTopic = "") {
  const cleaned = String(rawText || "")
    .replace(/\r\n/g, "\n")
    .replace(/\u00a0/g, " ")
    .trim();

  if (!cleaned) return { valid: [], errors: ["Pehle text paste karo."] };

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
    let correct = "";
    let explanation = "";
    const bodyLines = [];

    blk.split("\n").forEach((l) => {
      const t = l.trim();
      if (!t) return;

      const ansMatch = t.match(/^(?:Ans(?:wer)?|Correct(?:\s*Option)?|उत्तर|सही\s*उत्तर)\s*[:\-\.\)]\s*\(?([A-Da-d])\)?/i);
      if (ansMatch) {
        correct = ansMatch[1].toUpperCase();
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
      errors.push(`Block #${bIdx + 1}: 4 options (A, B, C, D) clear nahi mile.`);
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
      errors.push(`Block #${bIdx + 1}: Question ya koi option khaali reh gaya.`);
      return;
    }

    if (!["A", "B", "C", "D"].includes(correct)) {
      errors.push(`Block #${bIdx + 1} ("${qTextRaw.slice(0, 28)}..."): 'Ans: A/B/C/D' nahi mila.`);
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
          <div><b>Q${i + 1}.</b> ${esc(q.text)}</div>
          <div class="muted" style="font-size:11.5px;margin-top:3px;">
            A: ${esc(q.options.A)} | B: ${esc(q.options.B)} | C: ${esc(q.options.C)} | D: ${esc(q.options.D)} • <b style="color:var(--success);">Ans: ${q.correct}</b>
          </div>
        </div>
      `).join("") +
      (valid.length > 8 ? `<div class="muted" style="font-size:12px;padding:4px;">+ ${valid.length - 8} aur questions ready hain...</div>` : "") +
      `</div>`;
  }

  if (errors.length) {
    html += `<div class="bulk-error-box">${errors.map((e) => `<div>• ${esc(e)}</div>`).join("")}</div>`;
  }

  box.innerHTML = html;
}

async function saveBulkQuestions() {
  const raw = document.getElementById("bulk-raw-text").value;
  const topic = document.getElementById("bulk-topic-in").value.trim();
  const { valid, errors } = parseBulkText(raw, topic);

  if (!valid.length) {
    previewBulkQuestions();
    showToast("Koi valid question parse nahi hua, format check karo.", "warn");
    return;
  }

  if (errors.length && !confirm(`${valid.length} questions sahi parse hue hain aur ${errors.length} me error hai. Kya sirf ${valid.length} sahi questions save karein?`)) {
    previewBulkQuestions();
    return;
  }

  const mySet = getSet(builderSubjectId, currentUser.id);
  valid.forEach((q) => mySet.questions.push(q));

  setLoading(true, `Saving ${valid.length} questions...`);
  try {
    await saveMySetToCloud(builderSubjectId);
    closeModal();
    haptic(18);
    showToast(`${valid.length} questions ek saath save ho gaye!`, "success");
    renderBuilderView();
  } catch (err) {
    console.error(err);
    showToast("Bulk save fail ho gaya, internet check karo.", "warn");
  } finally {
    setLoading(false);
  }
}

/* =========================================================
   2. MY STATS TAB: OVERALL GROWTH + MISTAKE & STAR VAULT
========================================================= */
async function renderStatsTab(forceReload = false) {
  revQuizActive = false;
  const view = document.getElementById("main-view");
  const nonDraftSubs = db.subjects.filter((s) => s.status !== "draft");

  if (!nonDraftSubs.length) {
    view.innerHTML = `
      <div class="section-title" style="margin-top:0;">My Performance & Revision Vault</div>
      <div class="card muted anim-in">Abhi koi test complete nahi hua hai. Jaise hi tum pehla Live Test doge, tumhara score graph aur Mistake/Star revision vault yahan ban jayega.</div>`;
    return;
  }

  // Load my attempts and needed sets once in background/on-demand
  const mySubmittedSubs = nonDraftSubs.filter((s) => hasSubmittedStatus(s.id, currentUser.id));

  if (forceReload || statsLoadedForUid !== currentUser.id) {
    setLoading(true, "Loading your performance record...");
    try {
      await Promise.all(
        mySubmittedSubs.map(async (sub) => {
          const attKey = `${sub.id}_${currentUser.id}`;
          if (!db.attempts[attKey]) {
            const d = await fs.collection("attempts").doc(attKey).get();
            if (d.exists) db.attempts[attKey] = d.data();
          }

          const authorIds = Object.values(db.setStatuses)
            .filter((st) => st.subjectId === sub.id && st.authorId !== currentUser.id && st.status === "submitted" && st.count > 0)
            .map((st) => st.authorId);

          await Promise.all(
            authorIds.map(async (aid) => {
              const sKey = `${sub.id}_${aid}`;
              if (!db.sets[sKey]) {
                const sd = await fs.collection("sets").doc(sKey).get();
                if (sd.exists) db.sets[sKey] = sd.data();
              }
            })
          );
        })
      );
      statsLoadedForUid = currentUser.id;
    } catch (err) {
      console.error(err);
      showToast("Stats load karne me network dikkat aayi.", "warn");
    } finally {
      setLoading(false);
    }
  }

  renderStatsDashboard();
}

function collectMyVaultAndStats() {
  const nonDraftSubs = db.subjects.filter((s) => s.status !== "draft");
  const testRecords = [];
  const vaultItems = [];

  let totalSolved = 0;
  let totalCorrect = 0;
  let totalWrong = 0;
  let totalSkipped = 0;
  let totalTimeSec = 0;
  let timedQCount = 0;

  nonDraftSubs.forEach((sub) => {
    const att = getAttempt(sub.id, currentUser.id);
    if (!att || !att.submittedAt || !att.result) return;

    const r = att.result;
    testRecords.push({
      sub,
      result: r,
      dateStr: formatExamDate(sub)
    });

    totalSolved += r.attempted || 0;
    totalCorrect += r.correct || 0;
    totalWrong += r.wrong || 0;
    totalSkipped += r.skipped || 0;

    const sets = getEligibleSetsForUser(sub.id, currentUser.id);
    const markedMap = att.marked || {};
    const qTimes = att.qTimes || {};

    sets.forEach(({ user: author, set }) => {
      set.questions.forEach((q) => {
        const chosen = att.answers ? att.answers[q.id] || null : null;
        const isStarred = Boolean(markedMap[q.id]);
        const isWrong = Boolean(chosen && chosen !== q.correct);
        const isSkipped = !chosen;

        if (qTimes[q.id]) {
          totalTimeSec += qTimes[q.id];
          timedQCount++;
        }

        if (isWrong || isStarred || isSkipped) {
          vaultItems.push({
            uidKey: `${sub.id}_${q.id}`,
            subId: sub.id,
            subTitle: sub.title,
            authorName: author.name,
            q,
            chosen,
            isWrong,
            isStarred,
            isSkipped
          });
        }
      });
    });
  });

  const overallAccuracy = totalSolved > 0 ? Math.round((totalCorrect / totalSolved) * 100) : 0;
  const avgSecPerQ = timedQCount > 0 ? Math.round(totalTimeSec / timedQCount) : 0;

  return {
    testRecords,
    vaultItems,
    totalSolved,
    totalCorrect,
    totalWrong,
    totalSkipped,
    overallAccuracy,
    avgSecPerQ
  };
}

function renderStatsDashboard() {
  const view = document.getElementById("main-view");
  const data = collectMyVaultAndStats();

  if (!data.testRecords.length) {
    view.innerHTML = `
      <div class="section-title" style="margin-top:0;">My Performance & Revision Vault</div>
      <div class="card muted anim-in">Tumne abhi tak koi Live Test submit nahi kiya hai. Test dete hi yahan tumhara personal record aur Mistake Notebook dikhega.</div>`;
    return;
  }

  // Score Progression Chart (Last 8 tests)
  const recentTests = data.testRecords.slice(-8);
  const chartBarsHtml = recentTests
    .map((item) => {
      const pct = Math.max(4, Math.min(100, Math.round(item.result.percent)));
      const shortTitle = item.sub.title.length > 10 ? item.sub.title.slice(0, 10) + ".." : item.sub.title;
      return `
        <div class="chart-col" onclick="openHistorySubject('${item.sub.id}')">
          <div class="chart-pct">${Math.round(item.result.percent)}%</div>
          <div class="chart-track">
            <div class="chart-fill" style="height:${pct}%"></div>
          </div>
          <div class="chart-lbl">${esc(shortTitle)}</div>
        </div>`;
    })
    .join("");

  // Filter Vault Items
  const filteredVault = data.vaultItems.filter((item) => {
    if (vaultSubjectFilter !== "all" && item.subId !== vaultSubjectFilter) return false;
    if (vaultFilter === "wrong") return item.isWrong;
    if (vaultFilter === "starred") return item.isStarred;
    if (vaultFilter === "skipped") return item.isSkipped;
    return item.isWrong || item.isStarred; // default 'all' shows mistakes + starred
  });

  const wrongCount = data.vaultItems.filter((x) => x.isWrong).length;
  const starCount = data.vaultItems.filter((x) => x.isStarred).length;
  const skipCount = data.vaultItems.filter((x) => x.isSkipped).length;

  const subOptions = [
    `<option value="all" ${vaultSubjectFilter === "all" ? "selected" : ""}>All Subjects (${data.testRecords.length})</option>`,
    ...data.testRecords.map(
      (t) => `<option value="${t.sub.id}" ${vaultSubjectFilter === t.sub.id ? "selected" : ""}>${esc(t.sub.title)}</option>`
    )
  ].join("");

  const vaultCardsHtml = filteredVault.length
    ? filteredVault
        .slice()
        .reverse()
        .slice(0, 40)
        .map((item, idx) => {
          const tags = [
            item.isWrong ? `<span class="badge" style="background:var(--danger-bg);color:var(--danger);">Wrong (${item.chosen})</span>` : "",
            item.isStarred ? `<span class="badge" style="background:var(--purple-bg);color:var(--purple);">★ Starred</span>` : "",
            !item.isWrong && item.isSkipped ? `<span class="badge badge-skip">Skipped</span>` : "",
            item.q.topic ? `<span class="badge badge-completed">${esc(item.q.topic)}</span>` : ""
          ].filter(Boolean).join(" ");

          const ansBlock = vaultShowAnswers
            ? `<div class="vault-ans-box">
                 <div><b>Right Answer:</b> Option ${item.q.correct} — ${esc(item.q.options[item.q.correct])}</div>
                 ${item.q.explanation ? `<div class="exp-text" style="margin-top:5px;"><b>💡 Trick:</b> ${esc(item.q.explanation)}</div>` : ""}
               </div>`
            : `<div class="meta-row" style="margin:6px 0 0;">
                 <span><b>A:</b> ${esc(item.q.options.A)}</span>
                 <span><b>B:</b> ${esc(item.q.options.B)}</span>
                 <span><b>C:</b> ${esc(item.q.options.C)}</span>
                 <span><b>D:</b> ${esc(item.q.options.D)}</span>
               </div>`;

          return `
            <div class="card vault-card anim-in" style="padding:14px;">
              <div class="card-header" style="margin-bottom:6px;">
                <span class="muted" style="font-size:11.5px;"><b>${esc(item.subTitle)}</b> • By ${esc(item.authorName)}</span>
                <div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;">${tags}</div>
              </div>
              <div class="q-text" style="font-size:14.5px;margin-bottom:6px;">${idx + 1}. ${esc(item.q.text)}</div>
              ${ansBlock}
            </div>`;
        })
        .join("")
    : `<div class="card muted anim-in">Is filter me koi question nahi hai.</div>`;

  view.innerHTML = `
    <div class="section-title" style="margin-top:0;">
      <span>My Overall Record</span>
      <button class="btn btn-sm btn-outline" onclick="renderStatsTab(true)">Sync</button>
    </div>

    <div class="card hero-result-card anim-in">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <div>
          <h3 style="font-size:18px;">${esc(currentUser.name)}</h3>
          <div class="hero-sub">Personal Performance Summary</div>
        </div>
        <span class="scope-pill" style="margin-top:0;">${data.testRecords.length} Tests Given</span>
      </div>

      <div class="stat-grid-3">
        <div class="stat-box"><div class="stat-val" style="color:#34d399">${data.overallAccuracy}%</div><div class="stat-lbl">Accuracy</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#a5b4fc">${data.totalSolved}</div><div class="stat-lbl">Solved Qs</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#38bdf8">${data.avgSecPerQ ? formatQTime(data.avgSecPerQ) : "--"}</div><div class="stat-lbl">Avg Speed/Q</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#34d399">${data.totalCorrect}</div><div class="stat-lbl">Total Right</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#fb7185">${data.totalWrong}</div><div class="stat-lbl">Total Wrong</div></div>
        <div class="stat-box"><div class="stat-val" style="color:#c084fc">★ ${starCount}</div><div class="stat-lbl">Starred Vault</div></div>
      </div>
    </div>

    <div class="card anim-in">
      <div class="section-title" style="margin-top:0;">Score Progression (Recent Tests)</div>
      <div class="stats-chart">${chartBarsHtml}</div>
    </div>

    <div class="section-title">
      <span>Mistake Notebook & ★ Star Vault</span>
      ${
        filteredVault.length
          ? `<button class="btn btn-sm btn-success" onclick="startRevisionQuiz()">▶ Practice (${Math.min(filteredVault.length, 25)})</button>`
          : ""
      }
    </div>

    <div class="card anim-in" style="padding:13px;">
      <div class="grid-2" style="margin-bottom:8px;">
        <select onchange="vaultSubjectFilter=this.value; renderStatsDashboard();">${subOptions}</select>
        <button type="button" class="btn btn-sm ${vaultShowAnswers ? "btn-primary" : "btn-outline"}" onclick="vaultShowAnswers=!vaultShowAnswers; renderStatsDashboard();">
          ${vaultShowAnswers ? "👁 Hide Answers & Tricks" : "👁 Show Answers & Tricks"}
        </button>
      </div>
      <div class="filter-bar" style="margin-bottom:0;">
        <button class="filter-pill ${vaultFilter === "all" ? "active" : ""}" onclick="vaultFilter='all'; renderStatsDashboard();">Mistakes + Star (${wrongCount + starCount})</button>
        <button class="filter-pill ${vaultFilter === "wrong" ? "active" : ""}" onclick="vaultFilter='wrong'; renderStatsDashboard();">Wrong (${wrongCount})</button>
        <button class="filter-pill ${vaultFilter === "starred" ? "active" : ""}" onclick="vaultFilter='starred'; renderStatsDashboard();">★ Starred (${starCount})</button>
        <button class="filter-pill ${vaultFilter === "skipped" ? "active" : ""}" onclick="vaultFilter='skipped'; renderStatsDashboard();">Skipped (${skipCount})</button>
      </div>
    </div>

    ${vaultCardsHtml}
  `;
}

/* =========================================================
   3. MINI REVISION PRACTICE QUIZ (MISTAKES & STARRED)
========================================================= */
function startRevisionQuiz() {
  const data = collectMyVaultAndStats();
  const pool = data.vaultItems.filter((item) => {
    if (vaultSubjectFilter !== "all" && item.subId !== vaultSubjectFilter) return false;
    if (vaultFilter === "wrong") return item.isWrong;
    if (vaultFilter === "starred") return item.isStarred;
    if (vaultFilter === "skipped") return item.isSkipped;
    return item.isWrong || item.isStarred;
  });

  if (!pool.length) {
    showToast("Practice ke liye koi question nahi mila.", "warn");
    return;
  }

  // Shuffle up to 25 questions
  const shuffled = pool.slice().sort(() => Math.random() - 0.5).slice(0, 25);
  revQuizItems = shuffled;
  revQuizIdx = 0;
  revQuizAnswers = {};
  revQuizFinished = false;
  revQuizActive = true;
  haptic(15);
  renderRevisionQuiz();
}

function renderRevisionQuiz() {
  if (!revQuizActive) return renderStatsDashboard();
  const view = document.getElementById("main-view");

  if (revQuizFinished) {
    let right = 0, wrong = 0;
    revQuizItems.forEach((item) => {
      const ch = revQuizAnswers[item.uidKey];
      if (!ch) return;
      if (ch === item.q.correct) right++;
      else wrong++;
    });

    view.innerHTML = `
      <div class="card hero-result-card anim-in">
        <h3>Revision Practice Complete!</h3>
        <div class="hero-sub">Purani galtiyon aur starred questions ka quick test</div>
        <div class="stat-grid-3" style="margin-top:14px;">
          <div class="stat-box"><div class="stat-val">${revQuizItems.length}</div><div class="stat-lbl">Total</div></div>
          <div class="stat-box"><div class="stat-val" style="color:#34d399">${right}</div><div class="stat-lbl">Right</div></div>
          <div class="stat-box"><div class="stat-val" style="color:#fb7185">${wrong}</div><div class="stat-lbl">Wrong</div></div>
        </div>
        <div class="btn-row" style="margin-top:14px;">
          <button class="btn btn-outline btn-full" onclick="revQuizActive=false; renderStatsDashboard();">&larr; Back to My Stats</button>
        </div>
      </div>`;
    return;
  }

  const item = revQuizItems[revQuizIdx];
  const chosen = revQuizAnswers[item.uidKey] || null;

  const optsHtml = ["A", "B", "C", "D"]
    .map((k) => {
      let cls = "option-btn";
      if (chosen) {
        if (k === item.q.correct) cls += " opt-correct";
        else if (k === chosen && chosen !== item.q.correct) cls += " opt-wrong";
      }
      return `<button class="${cls}" onclick="pickRevisionOpt('${item.uidKey}', '${k}')">
        <span class="opt-key">${k}</span>
        <span class="opt-text">${esc(item.q.options[k])}</span>
      </button>`;
    })
    .join("");

  const expHtml = chosen
    ? `<div class="exp-box anim-in">
         <div><b>${chosen === item.q.correct ? "✓ Bilkul Right!" : `✕ Wrong — Right Answer: Option ${item.q.correct}`}</b></div>
         ${item.q.explanation ? `<div style="margin-top:5px;"><b>💡 Trick:</b> ${esc(item.q.explanation)}</div>` : ""}
       </div>`
    : "";

  view.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <button class="btn btn-sm btn-outline" onclick="revQuizActive=false; renderStatsDashboard();">&larr; Exit Practice</button>
      <span class="q-num-badge">Revision ${revQuizIdx + 1} / ${revQuizItems.length}</span>
    </div>

    <div class="card anim-in">
      <div class="muted" style="font-size:12px;margin-bottom:8px;">From: <b>${esc(item.subTitle)}</b></div>
      <div class="q-text">${esc(item.q.text)}</div>
      ${optsHtml}
      ${expHtml}
      <div class="btn-row" style="margin-top:14px;">
        <button class="btn btn-outline" ${revQuizIdx === 0 ? "disabled" : ""} onclick="revQuizIdx--; renderRevisionQuiz();">&larr; Prev</button>
        <button class="btn btn-primary" style="flex:1;" onclick="${revQuizIdx < revQuizItems.length - 1 ? "revQuizIdx++; renderRevisionQuiz();" : "revQuizFinished=true; renderRevisionQuiz();"}">
          ${revQuizIdx < revQuizItems.length - 1 ? "Next Question &rarr;" : "Finish Practice ✓"}
        </button>
      </div>
    </div>
  `;
}

function pickRevisionOpt(uidKey, opt) {
  if (revQuizAnswers[uidKey]) return;
  haptic(12);
  revQuizAnswers[uidKey] = opt;
  renderRevisionQuiz();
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

  const eligibleUsers = db.users
    .filter((u) => u.id !== authorId)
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

  // Sort right solvers by fastest time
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
    : `<div class="muted" style="font-size:13px;padding:8px 0;">Abhi tak kisi ne is question ka sahi jawaab nahi diya hai.</div>`;

  const otherHtml = (wrongList.length || skipList.length)
    ? `<div style="margin-top:14px;padding-top:12px;border-top:1px dashed var(--border);">
         <div style="font-size:12px;font-weight:800;color:var(--muted);margin-bottom:8px;text-transform:uppercase;">Wrong / Skip Karne Wale</div>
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
       <span class="q-meta-pill pill-author">✍️ Set by <b>${esc(author.name)}</b></span>
       <span class="q-meta-pill pill-my-time" style="background:var(--success-bg);color:#065f46;border-color:#a7f3d0;">✓ Ans: <b>Option ${q.correct}</b></span>
       ${avgSec !== null ? `<span class="q-meta-pill pill-avg-time">📊 Group Avg: <b>${formatQTime(avgSec)}</b></span>` : ""}
     </div>
     <div style="font-size:12px;font-weight:800;color:var(--success);margin-bottom:8px;text-transform:uppercase;">
       ✓ Right Answer Dene Wale (${rightList.length})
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
        <b>${k}:</b> ${esc(q.options[k])} ${k === q.correct ? `<b style="color:var(--success);">(Current Ans)</b>` : ""}
      </div>`
    )
    .join("");

  openModal(
    `Fix Answer Key • Q${qIdx + 1} (${esc(author.name.split(" ")[0])})`,
    `<div style="font-size:13.5px;font-weight:700;margin-bottom:8px;line-height:1.45;white-space:pre-wrap;">${esc(q.text)}</div>
     <div style="margin-bottom:12px;">${optsPreview}</div>

     <div class="form-group">
       <label>Naya Sahi Option Chuno</label>
       <select id="fix-ans-correct">
         ${["A", "B", "C", "D"].map((k) => `<option value="${k}" ${q.correct === k ? "selected" : ""}>Option ${k}</option>`).join("")}
       </select>
     </div>

     <div class="form-group">
       <label>Solution / Correction Note (Optional)</label>
       <textarea id="fix-ans-exp" style="min-height:66px;line-height:1.4;" placeholder="Jaise: Option B sahi hai kyunki...">${q.explanation ? esc(q.explanation) : ""}</textarea>
     </div>

     <p class="muted" style="font-size:12px;margin-bottom:10px;">Save karte hi is test ko submit kar chuke <b>sabhi members ke marks, Right/Wrong count aur ranking apne aap update</b> ho jayenge.</p>

     <div class="btn-row">
       <button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button>
       <button type="button" class="btn btn-success" style="flex:1;" onclick="saveFixedAnswerKey('${subId}', '${authorId}', '${qId}')">Save & Recalculate Marks</button>
     </div>`
  );
}

async function saveFixedAnswerKey(subId, authorId, qId) {
  if (!currentUser || currentUser.role !== "admin") return;
  const newCorrect = document.getElementById("fix-ans-correct").value;
  const newExp = document.getElementById("fix-ans-exp").value.trim();

  setLoading(true, "Updating answer key & recalculating marks...");
  try {
    await loadCoreData();
    await fetchHistorySubjectData(subId);

    const sub = db.subjects.find((s) => s.id === subId);
    const setKey = `${subId}_${authorId}`;
    const setObj = db.sets[setKey];
    if (!sub || !setObj || !Array.isArray(setObj.questions)) {
      showToast("Question set load nahi ho paya.", "warn");
      return;
    }

    const q = setObj.questions.find((x) => x.id === qId);
    if (!q) {
      showToast("Question nahi mila.", "warn");
      return;
    }

    const oldCorrect = q.correct;
    const oldExp = q.explanation || "";
    if (newCorrect === oldCorrect && newExp === oldExp) {
      closeModal();
      showToast("Koi change nahi kiya gaya.");
      return;
    }

    q.correct = newCorrect;
    if (newExp) q.explanation = newExp;
    else delete q.explanation;

    const batch = fs.batch();
    batch.update(fs.collection("sets").doc(setKey), { questions: setObj.questions });

    let updatedMembersCount = 0;
    if (newCorrect !== oldCorrect) {
      const submittedUserIds = Object.values(db.attemptStatuses)
        .filter((st) => st.subjectId === subId && st.submitted)
        .map((st) => st.userId);

      submittedUserIds.forEach((uidVal) => {
        const attKey = `${subId}_${uidVal}`;
        const att = db.attempts[attKey];
        if (!att || !att.submittedAt) return;

        const ansMap = att.answers || {};
        const sets = getEligibleSetsForUser(subId, uidVal);
        let totalQ = 0, attempted = 0, correct = 0, wrong = 0;
        const byAuthor = [];

        sets.forEach(({ user, set }) => {
          let aTotal = set.questions.length, aAtt = 0, aCor = 0, aWrg = 0;
          set.questions.forEach((itemQ) => {
            const chosen = ansMap[itemQ.id];
            if (chosen) {
              aAtt++;
              if (chosen === itemQ.correct) aCor++;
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

        att.result = newResult;
        batch.update(fs.collection("attempts").doc(attKey), { result: newResult });
        updatedMembersCount++;
      });
    }

    await batch.commit();
    statsLoadedForUid = null;
    closeModal();
    haptic(20);
    showToast(
      newCorrect !== oldCorrect
        ? `Answer (${oldCorrect} → ${newCorrect}) update hua! ${updatedMembersCount} members ke marks recalculate ho gaye.`
        : "Solution / Note update ho gaya!",
      "success"
    );
    renderHistoryReview();
  } catch (err) {
    console.error(err);
    showToast("Update fail ho gaya! Firestore Rules publish check karo.", "warn");
  } finally {
    setLoading(false);
  }
}
