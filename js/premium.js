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
/* =========================================================
   6. AI PHOTO-TO-QUIZ GENERATOR (3.8/2.5 FIRST + STRICT LANG & PATTERNS)
========================================================= */
let aiSelectedFiles = [];
let aiGeneratedPool = [];
let aiCachedKeyRaw = null;
let aiMode = "generate"; // 'generate' (Lucent/Notes) | 'extract' (PYQ Book)
let aiLiveModelsCache = { key: "", tier1: [], tier2: [] };
let aiLastGoodMainModel = "";
let aiModelCooldown = {};

async function getSharedAiKeyRaw() {
  if (aiCachedKeyRaw) return aiCachedKeyRaw;
  try {
    const doc = await fs.collection("meta").doc("ai").get();
    if (doc.exists && doc.data().geminiKey) {
      aiCachedKeyRaw = String(doc.data().geminiKey).trim();
      return aiCachedKeyRaw;
    }
  } catch (_) {}
  try {
    const localKey = (localStorage.getItem("cbt_gemini_key") || "").trim();
    if (localKey) {
      aiCachedKeyRaw = localKey;
      return aiCachedKeyRaw;
    }
  } catch (_) {}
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
  setLoading(true, "Saving AI Key...");
  try {
    try {
      await fs.collection("meta").doc("ai").set({
        geminiKey: cleanValue,
        updatedAt: Date.now(),
        updatedBy: currentUser.id
      });
      localStorage.setItem("cbt_gemini_key", cleanValue);
      aiCachedKeyRaw = cleanValue;
      aiLiveModelsCache = { key: "", tier1: [], tier2: [] };
      aiLastGoodMainModel = "";
      aiModelCooldown = {};
      showToast(`${keys.length} AI Key save ho gayi! Ab sabhi dost Photo → AI use kar sakte hain.`, "success");
      return true;
    } catch (cloudErr) {
      localStorage.setItem("cbt_gemini_key", cleanValue);
      aiCachedKeyRaw = cleanValue;
      showToast("Key is device par save hui (sabke liye meta/ai rule publish karo).", "warn");
      return true;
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
         ${keyCount ? `🧠 3.8 / 2.5 Flash Ready (${keyCount} ${keyCount > 1 ? "Keys" : "Key"})` : "⚠️ AI Key Set Nahi Hai"}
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
         <div class="ai-mode-sub">Lucent/Notes se naye MCQs banao</div>
       </button>
       <button type="button" id="ai-mode-ext" class="ai-mode-btn" onclick="setAiMode('extract')">
         <div class="ai-mode-title">🎯 PYQ Extractor</div>
         <div class="ai-mode-sub">Printed MCQs photo se copy karo</div>
       </button>
     </div>

     <label class="ai-upload-zone" for="ai-file-input">
       <div style="font-size:22px;margin-bottom:3px;">📷</div>
       <div style="font-weight:800;font-size:13.5px;color:var(--navy);">Book ya Notes ke 1–4 Pages Chuno</div>
       <div class="muted" style="font-size:11.5px;margin-top:2px;">Camera se khincho ya Gallery se select karo</div>
       <input type="file" id="ai-file-input" accept="image/*" multiple class="hidden" onchange="handleAiFilesPicked(this)" />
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
           <option value="smart" selected>Auto: 3.8 / 2.5 First (Lite Backup)</option>
           <option value="strict">Strict: Sirf 3.8 / 2.5 (No Lite)</option>
         </select>
       </div>
     </div>

     <div class="form-group">
       <label>Topic Tag (Optional)</label>
       <input type="text" id="ai-q-topic" placeholder="Jaise: Lucent Polity / PYQ" />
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

function renderAiThumbnails() {
  const grid = document.getElementById("ai-thumb-grid");
  if (!grid) return;
  if (!aiSelectedFiles.length) {
    grid.innerHTML = "";
    return;
  }
  grid.innerHTML = aiSelectedFiles
    .map((f, idx) => {
      const url = URL.createObjectURL(f);
      return `
        <div class="ai-thumb-item">
          <img src="${url}" alt="Page ${idx + 1}" />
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
- Build a realistic TCS/SSC exam mix across the set (DO NOT make all questions the same style):
  1) ~40% Sharp Factual & Twisted Questions (exact dates, articles, founders, amendments, exceptions, cause-effect).
  2) ~25% Negative / Elimination Questions ("Which of the following is NOT correct / incorrectly matched?").
  3) ~20% Statement-based Questions (2 concise statements with newline, asking Only 1 / Only 2 / Both / Neither).
  4) ~15% Chronological Order or Match-the-Pairs Questions.`;
}

function buildGenerationPrompts(batchSize, lang, levelKey, avoidLines) {
  const langRule = buildLanguageDirective(lang);
  const patternRule = buildPatternBlueprint(levelKey);

  const systemPrompt = `You are a senior Indian competitive exam (SSC CGL, CHSL, RRB NTPC, BPSC) paper setter.
${langRule}
You strictly follow the requested exam pattern, never repeat question templates or facts, and ALWAYS return ONLY a valid JSON array.`;

  const userPrompt = `Carefully read EVERY paragraph, line, table, date, article, name, and box from top to bottom of the attached study page image(s).
Generate EXACTLY ${batchSize} distinct, high-value MCQs strictly grounded in the facts on these page(s).

${patternRule}

ANTI-REPETITION & QUALITY RULES:
1. Scan the page systematically from top to bottom so EVERY question tests a DIFFERENT fact/line — NEVER ask two questions on the same fact in different words.
2. Vary your sentence openings (Who / When / What / Under which / Identify the incorrect pair / Consider the following statements / Arrange in chronological order). NEVER start more than 2 questions in a row with the same opening phrase.
3. Make the 3 wrong options realistic and close to the right answer.
4. Put a crisp 1-line memory fact or exam trick in "explanation".
5. ${lang === "English" ? "REMINDER: Output 100% pure ENGLISH only — translate all Hindi text from the photo into English." : lang === "Hindi" ? "REMINDER: Output 100% pure HINDI (Devanagari) only." : "REMINDER: Match the photo's language."}${avoidLines}

Return ONLY a valid JSON array with exact keys:
[{"text":"Question text (use \\n for statements/lists)","options":{"A":"...","B":"...","C":"...","D":"..."},"correct":"B","topic":"short topic","explanation":"1-line fact/trick"}]`;

  return { systemPrompt, userPrompt };
}

async function getLiveGeminiModels(apiKey) {
  if (aiLiveModelsCache.key === apiKey && (aiLiveModelsCache.tier1.length || aiLiveModelsCache.tier2.length)) {
    return aiLiveModelsCache;
  }

  const fallback = {
    key: apiKey,
    tier1: ["gemini-3.8-flash", "gemini-2.5-flash"],
    tier2: ["gemini-3.5-flash-lite", "gemini-2.5-flash-lite"]
  };

  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
    if (!res.ok) return fallback;
    const data = await res.json();
    const rawModels = Array.isArray(data.models) ? data.models : [];

    const usable = rawModels
      .filter((m) => {
        const name = (m.name || "").replace(/^models\//, "");
        const methods = m.supportedGenerationMethods || [];
        if (!methods.includes("generateContent")) return false;
        if (!name.startsWith("gemini-")) return false;
        if (!name.includes("flash")) return false;
        if (/(embedding|imagen|veo|tts|audio|live|robotics|computer-use|aqa|image|nano)/i.test(name)) {
          return false;
        }
        if (/^gemini-(1\.|2\.0)/i.test(name)) return false;
        return true;
      })
      .map((m) => (m.name || "").replace(/^models\//, ""));

    if (!usable.length) return fallback;

    const unique = Array.from(new Set(usable));

    // Tier 1: Full Thinking Flash Models (3.8-flash, 2.5-flash, 3.6-flash — NO lite)
    const tier1 = unique
      .filter((n) => !n.includes("lite"))
      .sort((a, b) => {
        const rank = (x) => {
          let s = 0;
          if (x === "gemini-2.5-flash") s += 150;
          else if (x === "gemini-3.8-flash") s += 148;
          else if (x.includes("3.8-flash")) s += 140;
          else if (x.includes("2.5-flash")) s += 135;
          else if (x.includes("3.6-flash")) s += 130;
          else s += 100;
          if (x.includes("preview") || x.includes("exp")) s -= 12;
          return s;
        };
        return rank(b) - rank(a);
      })
      .slice(0, 3);

    // Tier 2: Backup Flash-Lite Models (sirf jab Tier 1 bilkul down ho)
    const tier2 = unique
      .filter((n) => n.includes("lite"))
      .sort((a, b) => {
        const rank = (x) => (x.includes("3.5") ? 120 : x.includes("2.5") ? 115 : 100) - (x.includes("preview") ? 8 : 0);
        return rank(b) - rank(a);
      })
      .slice(0, 2);

    aiLiveModelsCache = {
      key: apiKey,
      tier1: tier1.length ? tier1 : fallback.tier1,
      tier2: tier2.length ? tier2 : fallback.tier2
    };
    return aiLiveModelsCache;
  } catch (_) {
    return fallback;
  }
}

async function callGeminiVisionBatch(apiKeys, imageParts, systemPrompt, userPrompt, modelPref, onModelSwitch) {
  const { tier1, tier2 } = await getLiveGeminiModels(apiKeys[0]);
  const now = Date.now();

  const mainOrdered = [];
  if (aiLastGoodMainModel && tier1.includes(aiLastGoodMainModel)) {
    mainOrdered.push(aiLastGoodMainModel);
  }
  tier1.forEach((m) => {
    if (!mainOrdered.includes(m)) mainOrdered.push(m);
  });

  const healthyMain = mainOrdered.filter((m) => !(aiModelCooldown[m] && aiModelCooldown[m] > now));
  const cooledMain = mainOrdered.filter((m) => aiModelCooldown[m] && aiModelCooldown[m] > now);
  const mainTryOrder = [...healthyMain, ...cooledMain];

  const waitWithCountdown = async (totalSec, reasonLabel, nextModel) => {
    const secs = Math.max(2, Math.round(totalSec));
    for (let left = secs; left > 0; left--) {
      if (typeof onModelSwitch === "function") {
        onModelSwitch(nextModel || "gemini", `${reasonLabel} • ${left}s me auto-retry`);
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
  };

  let saw429 = false;
  let saw503 = false;
  let suggestedWaitSec = 0;

  const tryModelsPass = async (modelList, passTag) => {
    for (let mIdx = 0; mIdx < modelList.length; mIdx++) {
      const model = modelList[mIdx];
      const isLite = model.includes("lite");

      for (let kIdx = 0; kIdx < apiKeys.length; kIdx++) {
        const apiKey = apiKeys[kIdx];
        if (typeof onModelSwitch === "function") {
          const keyNote = apiKeys.length > 1 ? ` Key ${kIdx + 1}` : "";
          onModelSwitch(model, `${isLite ? "Backup Lite" : passTag}${keyNote}`);
        }

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 120000);

        try {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
          const res = await fetch(url, {
            method: "POST",
            signal: controller.signal,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              system_instruction: { parts: [{ text: systemPrompt }] },
              contents: [
                {
                  parts: [
                    ...imageParts.map((p) => ({ inline_data: { mime_type: p.mimeType, data: p.data } })),
                    { text: userPrompt }
                  ]
                }
              ],
              generationConfig: {
                temperature: 0.55,
                maxOutputTokens: 16384,
                responseMimeType: "application/json"
              }
            })
          });

          clearTimeout(timeoutId);

          if (res.ok) {
            const json = await res.json();
            const parts =
              json &&
              json.candidates &&
              json.candidates[0] &&
              json.candidates[0].content &&
              json.candidates[0].content.parts
                ? json.candidates[0].content.parts
                : [];
            const outText = parts
              .filter((p) => !p.thought)
              .map((p) => p.text || "")
              .join("\n");

            const parsed = extractJsonArrayFromAiText(outText);
            if (parsed.length > 0) {
              if (!isLite) {
                aiLastGoodMainModel = model;
                delete aiModelCooldown[model];
              }
              return { questions: parsed, usedModel: model };
            }
            break;
          }

          const errData = await res.json().catch(() => ({}));
          const rawMsg = (errData.error && errData.error.message) || "";

          if (res.status === 403 || (res.status === 400 && /api[\s_-]?key/i.test(rawMsg))) {
            if (kIdx < apiKeys.length - 1) continue;
            throw new Error("API Key galat ya restricted hai. ⚙️ API Key check karo.");
          }

          if (res.status === 429) {
            saw429 = true;
            const mWait = rawMsg.match(/retry in\s+([\d.]+)s/i);
            if (mWait) {
              const secVal = Math.ceil(parseFloat(mWait[1]));
              if (secVal > 0 && (suggestedWaitSec === 0 || secVal < suggestedWaitSec)) {
                suggestedWaitSec = secVal;
              }
            }
            if (kIdx < apiKeys.length - 1) continue; // Dusre dost ki key turant try karo
            aiModelCooldown[model] = Date.now() + 25000;
            break;
          }

          if (res.status === 503 || res.status === 500 || res.status === 404) {
            if (res.status === 503) saw503 = true;
            aiModelCooldown[model] = Date.now() + 25000;
            if (aiLastGoodMainModel === model) aiLastGoodMainModel = "";
            break;
          }
        } catch (err) {
          clearTimeout(timeoutId);
          if (err && err.message && err.message.includes("API Key")) throw err;
          break;
        }
      }
    }
    return null;
  };

  // Round 1: Sabhi Tier-1 models (2.5 / 3.8 Flash) turant try karo
  let result = await tryModelsPass(mainTryOrder, "Main AI");
  if (result) return result;

  // Round 2: Smart cool-down wait (429 limit ya 503 spike ke hisaab se) phir auto-retry
  const wait1 = saw429
    ? Math.min(25, Math.max(10, (suggestedWaitSec || 12) + 1))
    : 8;
  await waitWithCountdown(wait1, saw429 ? "⏳ Free limit cool-down" : "⏳ Traffic spike cool-down", mainTryOrder[0]);
  result = await tryModelsPass(mainTryOrder.slice(0, 2), "Main AI Retry");
  if (result) return result;

  // Round 3: Strict me ek aakhiri 12s auto-retry; Auto me Lite backup
  if (modelPref === "strict") {
    await waitWithCountdown(12, "⏳ Final 3.8/2.5 retry", mainTryOrder[0]);
    result = await tryModelsPass(mainTryOrder.slice(0, 2), "Main AI Final");
    if (result) return result;
  } else if (tier2.length) {
    result = await tryModelsPass(tier2, "Backup Lite");
    if (result) return result;
  }

  if (saw429 && !saw503) {
    throw new Error("1-minute Free API limit poori ho gayi thi. 20s baad try karo, ya ⚙️ API Key me 1–2 aur doston ki free keys comma (,) laga kar add kar do.");
  }
  if (saw503 || saw429) {
    throw new Error(
      modelPref === "strict"
        ? "3.8 / 2.5 Flash server par abhi heavy traffic hai. 20s baad retry karo ya 'Auto' mode chuno."
        : "Google Free AI abhi busy hai. 20s baad retry karo ya neeche '⚡ Gemini App (Pro) Import' use karo."
    );
  }
  throw new Error("AI response nahi mila. Internet check karo ya neeche '⚡ Gemini App (Pro) Import' use karo.");
}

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

  const updateLiveBanner = () => {
    const sec = Math.floor((Date.now() - startedMs) / 1000);
    if (noteEl) {
      noteEl.innerHTML = `<div class="chip" style="width:100%;text-align:center;">${statusText} (${sec}s)</div>`;
    }
  };
  updateLiveBanner();
  const liveClock = setInterval(updateLiveBanner, 1000);

  try {
    const imageParts = await Promise.all(aiSelectedFiles.map((f) => compressImageForAi(f)));

    if (aiMode === "extract") {
      const langRule = buildLanguageDirective(lang);
      const sysPrompt = `You are an expert Indian Competitive Exam MCQ digitizer. ${langRule} Return ONLY a valid JSON array.`;
      const usrPrompt = `Extract EVERY printed objective MCQ from these book/test page image(s).
Keep exact options (A, B, C, D), provide the 100% factually correct option in "correct", and write a crisp 1-line "explanation".
${lang === "English" ? "Translate all Hindi questions and options into 100% pure English." : ""}
Return ONLY a valid JSON array: [{"text":"...","options":{"A":"...","B":"...","C":"...","D":"..."},"correct":"A","topic":"short topic","explanation":"1-line trick"}]`;

      const resObj = await callGeminiVisionBatch(apiKeys, imageParts, sysPrompt, usrPrompt, modelPref, (model, tag) => {
        statusText = `🎯 ${model} (${tag}) MCQs extract kar raha hai...`;
        updateLiveBanner();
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
          const resObj = await callGeminiVisionBatch(apiKeys, imageParts, systemPrompt, userPrompt, modelPref, (model, tag) => {
            const batchTag = batches.length > 1 ? ` [Batch ${b + 1}/${batches.length}]` : "";
            statusText = `🧠 ${model} (${tag})${batchTag} ${batchSize} Qs bana raha hai...`;
            updateLiveBanner();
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
    promptText = `${buildLanguageDirective(lang)}\nExtract ALL objective MCQs from these book page photos with accurate answers and 1-line tricks. Return ONLY a valid JSON array:\n[{"text":"Question","options":{"A":"...","B":"...","C":"...","D":"..."},"correct":"A","topic":"Topic","explanation":"1-line trick"}]`;
  } else {
    const { systemPrompt, userPrompt } = buildGenerationPrompts(count, lang, levelKey, "");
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

function renderAiPreviewList() {
  const wrap = document.getElementById("ai-preview-wrap");
  if (!wrap) return;
  wrap.classList.remove("hidden");

  const checkedCount = aiGeneratedPool.filter((q) => q._checked).length;

  wrap.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <strong style="font-size:13.5px;">Generated Preview (${checkedCount}/${aiGeneratedPool.length} Selected)</strong>
      <button type="button" class="btn btn-sm btn-outline" onclick="toggleAllAiChecked()">
        ${checkedCount === aiGeneratedPool.length ? "Unselect All" : "Select All"}
      </button>
    </div>

    <div class="bulk-preview-list" style="max-height:260px;">
      ${aiGeneratedPool
        .map(
          (q, idx) => `
          <label class="ai-q-check-item ${q._checked ? "selected" : ""}">
            <input type="checkbox" ${q._checked ? "checked" : ""} onchange="aiGeneratedPool[${idx}]._checked=this.checked; renderAiPreviewList();" />
            <div style="flex:1;min-width:0;">
              <div style="font-weight:700;font-size:12.5px;line-height:1.45;white-space:pre-wrap;">Q${idx + 1}. ${esc(q.text)}</div>
              <div class="muted" style="font-size:11px;margin-top:3px;">
                A: ${esc(q.options.A)} | B: ${esc(q.options.B)} | C: ${esc(q.options.C)} | D: ${esc(q.options.D)}
              </div>
              <div style="font-size:11.5px;margin-top:3px;color:var(--success);font-weight:800;">
                ✓ Ans: ${q.correct} ${q.topic ? `• ${esc(q.topic)}` : ""}
              </div>
              ${q.explanation ? `<div class="muted" style="font-size:11px;margin-top:2px;">💡 ${esc(q.explanation)}</div>` : ""}
            </div>
          </label>`
        )
        .join("")}
    </div>

    <button type="button" class="btn btn-success btn-full" onclick="saveAiGeneratedQuestions()">
      ✓ Save ${checkedCount} Questions To My Draft
    </button>
  `;
}

function toggleAllAiChecked() {
  const allOn = aiGeneratedPool.every((q) => q._checked);
  aiGeneratedPool.forEach((q) => { q._checked = !allOn; });
  renderAiPreviewList();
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
