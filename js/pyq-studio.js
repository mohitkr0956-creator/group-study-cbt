/* =========================================================
   PYQ ADMIN UPLOAD STUDIO MODULE (js/pyq-studio.js)
   Split from js/pyq.js — Load right AFTER js/pyq.js
========================================================= */

/* =========================================================
   7. ADMIN PYQ UPLOAD STUDIO (JSON FILE + BULK + AI + MANUAL)
========================================================= */
function cbtPyqEditDraftKey(editId) {
  return currentUser && editId ? `cbt_pyq_edit_draft_${currentUser.id}_${editId}` : "";
}

function cbtEmptyPyqManualDraft() {
  return { text: "", A: "", B: "", C: "", D: "", correct: "A", examTag: "", explanation: "" };
}

function cbtHasPyqManualDraftData(md) {
  if (!md || typeof md !== "object") return false;
  return Boolean(
    (md.text && md.text.trim()) ||
    (md.A && md.A.trim()) ||
    (md.B && md.B.trim()) ||
    (md.C && md.C.trim()) ||
    (md.D && md.D.trim()) ||
    (md.examTag && md.examTag.trim()) ||
    (md.explanation && md.explanation.trim())
  );
}

function cbtCapturePyqStudioDomInputs() {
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

  if (g("ps-m-text") || g("ps-m-a") || g("ps-m-b") || g("ps-m-c") || g("ps-m-d")) {
    const prevM = pyqStudio.manualDraft || cbtEmptyPyqManualDraft();
    pyqStudio.manualDraft = {
      text: g("ps-m-text") ? g("ps-m-text").value : prevM.text,
      A: g("ps-m-a") ? g("ps-m-a").value : prevM.A,
      B: g("ps-m-b") ? g("ps-m-b").value : prevM.B,
      C: g("ps-m-c") ? g("ps-m-c").value : prevM.C,
      D: g("ps-m-d") ? g("ps-m-d").value : prevM.D,
      correct: g("ps-m-ans") ? g("ps-m-ans").value : (prevM.correct || "A"),
      examTag: g("ps-m-tag") ? g("ps-m-tag").value : prevM.examTag,
      explanation: g("ps-m-exp") ? g("ps-m-exp").value : prevM.explanation
    };
  }
  if (g("ps-json-paste")) pyqStudio.jsonPasteDraft = g("ps-json-paste").value;
  if (g("ps-bulk-paste")) pyqStudio.bulkPasteDraft = g("ps-bulk-paste").value;
}

function cbtPyqStudioEditSig(st) {
  if (!st) return "";
  const md = st.manualDraft || cbtEmptyPyqManualDraft();
  return JSON.stringify({
    title: st.title || "",
    subject: st.subject || "",
    examType: st.examType || "",
    examTag: st.examTag || "",
    timeMin: st.timeMin,
    marksPerQ: st.marksPerQ,
    negMark: st.negMark,
    fullPattern: st.fullPattern || "",
    sections: st.sections || [],
    questions: st.questions || [],
    manualHas: cbtHasPyqManualDraftData(md) ? md : null,
    jsonPaste: (st.jsonPasteDraft || "").trim(),
    bulkPaste: (st.bulkPasteDraft || "").trim()
  });
}

function savePyqStudioDraft(immediate = false) {
  if (!currentUser || !pyqStudio) return;
  const writeNow = () => {
    if (pyqDraftSaveTimer) {
      clearTimeout(pyqDraftSaveTimer);
      pyqDraftSaveTimer = null;
    }
    if (!currentUser || !pyqStudio) return;
    cbtCapturePyqStudioDomInputs();
    try {
      if (pyqStudio.isEdit) {
        const eKey = cbtPyqEditDraftKey(pyqStudio.id);
        if (!eKey) return;
        const curSnap = cbtPyqStudioEditSig(pyqStudio);
        if (pyqStudio._origSig && curSnap === pyqStudio._origSig) {
          sessionStorage.removeItem(eKey);
          return;
        }
        sessionStorage.setItem(eKey, JSON.stringify({ uid: currentUser.id, savedAt: Date.now(), studio: pyqStudio }));
        return;
      }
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

window.addEventListener("pagehide", () => { if (pyqStudio) savePyqStudioDraft(true); });
document.addEventListener("visibilitychange", () => { if (document.hidden && pyqStudio) savePyqStudioDraft(true); });

function loadPyqStudioDraft(editId = null) {
  if (!currentUser) return null;
  try {
    if (editId) {
      const eKey = cbtPyqEditDraftKey(editId);
      const rawE = eKey ? sessionStorage.getItem(eKey) : null;
      if (!rawE) return null;
      const objE = JSON.parse(rawE);
      if (!objE || objE.uid !== currentUser.id || !objE.studio || objE.studio.id !== editId) return null;
      if (Date.now() - (objE.savedAt || 0) > 6 * 60 * 60 * 1000) {
        sessionStorage.removeItem(eKey);
        return null;
      }
      return objE;
    }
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

function clearPyqStudioDraft(editId = null) {
  if (pyqDraftSaveTimer) { clearTimeout(pyqDraftSaveTimer); pyqDraftSaveTimer = null; }
  try {
    if (editId) {
      const eKey = cbtPyqEditDraftKey(editId);
      if (eKey) sessionStorage.removeItem(eKey);
    } else {
      localStorage.removeItem(CBT_PYQ_STUDIO_DRAFT_KEY);
    }
  } catch (_) {}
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
  const studioOriginTab = editId || presetSubject || activeTab === "history" ? "history" : "create";
  if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab(studioOriginTab);
  pyqViewActive = true;
  pyqStudioFiles = [];
  pyqBulkQueue = [];
  pyqStudioVisibleLimit = 25;

  if (editId) {
    const savedEditDraft = loadPyqStudioDraft(editId);
    if (savedEditDraft && savedEditDraft.studio) {
      pyqStudio = savedEditDraft.studio;
      if (pyqIndexCache.uid !== currentUser.id) loadPyqIndex(false).catch(() => {});
      showToast("⚡ Unsaved edits restored!", "success");
      window.scrollTo({ top: 0, behavior: "instant" });
      renderPyqUploadStudio();
      return;
    }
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
        originTab: studioOriginTab,
        _presetSubject: null,
        manualDraft: cbtEmptyPyqManualDraft(),
        jsonPasteDraft: "",
        bulkPasteDraft: "",
        questions: qs.map((q) => ({ ...q }))
      };
      pyqStudio._origSig = cbtPyqStudioEditSig(pyqStudio);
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
      if (!pyqStudio.manualDraft) pyqStudio.manualDraft = cbtEmptyPyqManualDraft();
      if (typeof pyqStudio.jsonPasteDraft !== "string") pyqStudio.jsonPasteDraft = "";
      if (typeof pyqStudio.bulkPasteDraft !== "string") pyqStudio.bulkPasteDraft = "";
      if (!pyqStudio.originTab) pyqStudio.originTab = studioOriginTab;
      if (typeof cbtSetNavActiveTab === "function") cbtSetNavActiveTab(pyqStudio.originTab);
      pyqBulkQueue = Array.isArray(draft.bulkQueue) ? draft.bulkQueue : [];
      if (pyqStudio.questions.length || pyqBulkQueue.length || pyqStudio.title || cbtHasPyqManualDraftData(pyqStudio.manualDraft)) {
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
        originTab: studioOriginTab,
        _presetSubject: presetSubject || null,
        manualDraft: cbtEmptyPyqManualDraft(),
        jsonPasteDraft: "",
        bulkPasteDraft: "",
        questions: []
      };
    }
  }

  window.scrollTo({ top: 0, behavior: "instant" });
  renderPyqUploadStudio();
}

function syncPyqStudioFormFields() {
  if (!pyqStudio) return;
  cbtCapturePyqStudioDomInputs();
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
      <textarea id="ps-json-paste" oninput="syncPyqStudioFormFields()" style="min-height:110px;font-size:12px;line-height:1.4;" placeholder='Single chapter: [{"text":"...","options":{"A":"...","B":"...","C":"...","D":"..."},"correct":"B","explanation":"..."}]
Multi-chapter: [{"title":"Chapter 1","questions":[...]}, {"title":"Chapter 2","questions":[...]}]'>${esc(pyqStudio.jsonPasteDraft || "")}</textarea>
      <button type="button" class="btn btn-success btn-sm btn-full" style="margin-top:8px;" onclick="importPyqFromJsonText()">+ Add Questions from JSON</button>`;
  } else if (pyqStudio.inputTab === "bulk") {
    uploaderBody = `
      <p class="muted" style="font-size:12px;margin-bottom:8px;">
        Paste numbered MCQs (1. Q... A) B) C) D) Ans: B) here — ${isSectionalFull ? `added directly to <b>${esc(pyqStudio.activeSection)}</b>.` : isMixedFull ? "added directly to this <b>Mixed Paper</b>." : "added directly to this chapter."}
      </p>
      <textarea id="ps-bulk-paste" oninput="syncPyqStudioFormFields()" style="min-height:140px;font-size:12.5px;line-height:1.45;" placeholder="1. Question...\nA) ...\nB) ...\nC) ...\nD) ...\nAns: B">${esc(pyqStudio.bulkPasteDraft || "")}</textarea>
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
    const md = pyqStudio.manualDraft || cbtEmptyPyqManualDraft();
    const mAns = ["A", "B", "C", "D"].includes(md.correct) ? md.correct : "A";
    uploaderBody = `
      <div class="form-group">
        <label>Question Text</label>
        <textarea id="ps-m-text" oninput="syncPyqStudioFormFields()" style="min-height:70px;" placeholder="Enter question text...">${esc(md.text || "")}</textarea>
      </div>
      <div class="grid-2">
        <div class="form-group"><label>Option A</label><input type="text" id="ps-m-a" oninput="syncPyqStudioFormFields()" value="${esc(md.A || "")}" /></div>
        <div class="form-group"><label>Option B</label><input type="text" id="ps-m-b" oninput="syncPyqStudioFormFields()" value="${esc(md.B || "")}" /></div>
        <div class="form-group"><label>Option C</label><input type="text" id="ps-m-c" oninput="syncPyqStudioFormFields()" value="${esc(md.C || "")}" /></div>
        <div class="form-group"><label>Option D</label><input type="text" id="ps-m-d" oninput="syncPyqStudioFormFields()" value="${esc(md.D || "")}" /></div>
      </div>
      <div class="grid-2">
        <div class="form-group">
          <label>Correct Option</label>
          <select id="ps-m-ans" onchange="syncPyqStudioFormFields()">
            <option value="A" ${mAns === "A" ? "selected" : ""}>A</option>
            <option value="B" ${mAns === "B" ? "selected" : ""}>B</option>
            <option value="C" ${mAns === "C" ? "selected" : ""}>C</option>
            <option value="D" ${mAns === "D" ? "selected" : ""}>D</option>
          </select>
        </div>
        <div class="form-group">
          <label>Exam Year Tag (Optional)</label>
          <input type="text" id="ps-m-tag" oninput="syncPyqStudioFormFields()" value="${esc(md.examTag || "")}" placeholder="e.g., NTPC 2022" />
        </div>
      </div>
      <div class="form-group">
        <label>Short Trick / Solution (Optional)</label>
        <input type="text" id="ps-m-exp" oninput="syncPyqStudioFormFields()" value="${esc(md.explanation || "")}" placeholder="1-line explanation..." />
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
          <input type="number" id="ps-time" oninput="syncPyqStudioFormFields()" value="${pyqStudio.timeMin}" min="1" max="240" />
        </div>
      </div>

      <div class="grid-2">
        <div class="form-group">
          <label>Marks / Question</label>
          <input type="number" id="ps-marks" oninput="syncPyqStudioFormFields()" value="${pyqStudio.marksPerQ}" step="0.5" min="0.5" />
        </div>
        <div class="form-group">
          <label>Negative Marking</label>
          <select id="ps-neg" onchange="syncPyqStudioFormFields()">
            <option value="0" ${pyqStudio.negMark == 0 ? "selected" : ""}>No Negative (0)</option>
            <option value="0.25" ${pyqStudio.negMark == 0.25 ? "selected" : ""}>-0.25 per wrong (1/4 of 1m)</option>
            <option value="0.33" ${pyqStudio.negMark == 0.33 ? "selected" : ""}>-1/3 per wrong (exact 0.333)</option>
            <option value="0.5" ${pyqStudio.negMark == 0.5 ? "selected" : ""}>-0.50 per wrong (1/2 of 1m)</option>
            <option value="1" ${pyqStudio.negMark == 1 ? "selected" : ""}>-1.00 per wrong</option>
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
  if (pyqStudio && !pyqStudio.isEdit && (pyqStudio.questions.length > 0 || pyqBulkQueue.length > 0 || cbtHasPyqManualDraftData(pyqStudio.manualDraft))) {
    if (!confirm("You have unpublished questions. Exit Studio? (Your draft will be cleared)")) {
      return;
    }
  }
  const wasType = pyqStudio && pyqStudio.type;
  const wasSub = pyqStudio && pyqStudio.subject;
  const wasExam = pyqStudio && pyqStudio.examType;
  const wasEdit = pyqStudio && pyqStudio.isEdit;
  const wasEditId = wasEdit && pyqStudio ? pyqStudio.id : null;
  pyqStudio = null;
  pyqBulkQueue = [];
  pyqViewActive = false;
  clearPyqStudioDraft(wasEditId);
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
      const cleanId = item.id ? String(item.id).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) : "";
      const obj = {
        id: cleanId || uid("pq"),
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

  // Expand all chapters once with Auto-Split rule (skip re-splitting already pre-split retry items!)
  const finalUploadList = [];
  pyqBulkQueue.forEach((item) => {
    const parts = item._preSplit
      ? [{ title: item.title, questions: item.questions }]
      : splitQuestionsIntoParts(item.title, item.questions, pyqStudio.autoSplit, false);
    parts.forEach((p) => {
      finalUploadList.push({
        title: p.title,
        examTag: item.examTag || pyqStudio.examTag || "",
        questions: p.questions,
        _preSplit: true
      });
    });
  });

  // Replace queue with expanded remaining entries so every successful publish shifts cleanly!
  pyqBulkQueue = finalUploadList.slice();
  const totalToPublish = finalUploadList.length;
  const baseTs = Date.now();
  let publishedCount = 0;
  let totalQsPublished = 0;

  try {
    for (let i = 0; i < totalToPublish; i++) {
      const entry = pyqBulkQueue[0];
      if (!entry) break;
      if (statusEl) {
        statusEl.innerHTML = `<div class="chip" style="width:100%;text-align:center;">☁️ Uploading ${i + 1} / ${totalToPublish}: <b>${esc(entry.title)}</b> (${entry.questions.length} Qs)...</div>`;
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
      // P1-21 Fix: Immediately shift published chapter out of queue so retry NEVER duplicates it!
      pyqBulkQueue.shift();
      savePyqStudioDraft(true);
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
    savePyqStudioDraft(true);
    const remCount = pyqBulkQueue.length;
    if (statusEl) {
      statusEl.innerHTML = `<div class="bulk-error-box">Upload paused: ${publishedCount} published safely, ${remCount} remaining. Tap Publish to resume remaining chapters (zero duplicates).</div>`;
    }
    if (btn) {
      btn.disabled = false;
      btn.textContent = `🔄 Retry Remaining ${remCount} Chapters`;
    }
    showToast(`Paused after ${publishedCount} chapters — tap Retry for remaining ${remCount}.`, "warn");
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
  pyqStudio.jsonPasteDraft = "";
  haptic(16);
  showToast(`✓ ${list.length} questions added!`, "success");
  renderPyqUploadStudio();
  savePyqStudioDraft(true);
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
  pyqStudio.bulkPasteDraft = "";
  haptic(16);
  showToast(`✓ ${normalized.length} questions added!`, "success");
  renderPyqUploadStudio();
  savePyqStudioDraft(true);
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
  pyqStudio.manualDraft = cbtEmptyPyqManualDraft();
  haptic(12);
  showToast(`Question #${pyqStudio.questions.length} added!`, "success");
  renderPyqUploadStudio();
  savePyqStudioDraft(true);
}

function removePyqStudioQ(idx) {
  syncPyqStudioFormFields();
  delete pyqStudio._pendingSplitParts;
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

  const parts =
    !pyqStudio.isEdit && Array.isArray(pyqStudio._pendingSplitParts) && pyqStudio._pendingSplitParts.length
      ? pyqStudio._pendingSplitParts
      : !pyqStudio.isEdit
      ? splitQuestionsIntoParts(pyqStudio.title, pyqStudio.questions, pyqStudio.autoSplit, isFull)
      : [{ title: pyqStudio.title, questions: pyqStudio.questions }];

  if (!pyqStudio.isEdit && parts.length > 1 && !pyqStudio._pendingSplitParts) {
    pyqStudio._pendingSplitParts = parts.map((p, idx) => ({ ...p, _partIdx: idx }));
  }

  const baseTs = Date.now();
  let publishedPartsNow = 0;
  setLoading(true, parts.length > 1 ? `Publishing ${parts.length} parts (${pyqStudio.questions.length} Qs)...` : `Publishing ${pyqStudio.questions.length} PYQs...`);

  try {
    while (parts.length > 0) {
      const p = parts[0];
      const i = typeof p._partIdx === "number" ? p._partIdx : publishedPartsNow;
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
      publishedPartsNow++;
      parts.shift();
      if (!pyqStudio.isEdit && Array.isArray(pyqStudio._pendingSplitParts)) {
        const remQs = pyqStudio._pendingSplitParts.reduce((acc, x) => acc.concat(x.questions || []), []);
        pyqStudio.questions = remQs;
        if (!pyqStudio._pendingSplitParts.length) delete pyqStudio._pendingSplitParts;
        savePyqStudioDraft(true);
      }
    }

    const savedType = pyqStudio.type;
    const savedSub = pyqStudio.subject;
    const savedExam = pyqStudio.examType;
    const savedTitle = pyqStudio.title;
    const savedTotal = pyqStudio.questions.length;

    clearPyqStudioDraft(pyqStudio.isEdit ? pyqStudio.id : null);
    haptic(25);

    if (stayForNext && !pyqStudio.isEdit) {
      // Keep exact same Subject / Exam Tag / Time / Marks / Negative & stay right inside Studio!
      pyqStudio = {
        ...pyqStudio,
        id: uid("pyq"),
        title: "",
        manualDraft: cbtEmptyPyqManualDraft(),
        jsonPasteDraft: "",
        bulkPasteDraft: "",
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
    if (publishedPartsNow > 0 && pyqStudio && Array.isArray(pyqStudio._pendingSplitParts) && pyqStudio._pendingSplitParts.length) {
      savePyqStudioDraft(true);
      renderPyqUploadStudio();
      showToast(`Published ${publishedPartsNow} part(s) safely; ${pyqStudio._pendingSplitParts.length} remaining — tap Publish to resume.`, "warn");
    } else {
      showToast("Publish failed! Check your internet and try again.", "warn");
    }
  } finally {
    setLoading(false);
  }
}
