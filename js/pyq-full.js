/* A file is one paper. Its section headers stay inside that paper.
   Keep the files in memory as File handles. Only the active file is decoded. */
const gsQueues=new WeakMap();
function gsQueue(st=pyqStudio){
  if(!gsQueues.has(st))gsQueues.set(st,{jobs:[],busy:false,notice:"",mode:st.isEdit?"merge":"separate"});
  return gsQueues.get(st);
}
function gsFullParse(raw,title,studio){
  let data;
  try{data=JSON.parse(String(raw).replace(/^\uFEFF/,"").trim().replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,""));}
  catch(_){throw Error("Invalid JSON");}
  if(!data || typeof data!=="object")throw Error("No questions");
  const out=[],mixed=studio.fullPattern==="mixed";
  const str=cbtScalar;
  function take(rows,head="",tag=""){
    if(!Array.isArray(rows)||!rows.length)throw Error("Empty section or invalid questions array");
    let current=head,declared=null,from=0;
    function checkBlock(){
      if(declared!==null && (out.length===from || (declared!==-1 && declared!==out.length-from)))throw Error("Section count mismatch in "+current);
    }
    for(const row of rows){
      if(!row || typeof row!=="object")throw Error("Invalid question row");
      if(Array.isArray(row.questions)){
        const name=str(row.section||row.subject||row.header||row.sectionName||row.name||row.title||row.chapter||head);
        const before=out.length;
        take(row.questions,name,str(row.examTag||tag));
        if((row.count??row.totalQ)!=null && Number(row.count??row.totalQ)!==out.length-before)throw Error("Section count mismatch in "+name);
        continue;
      }
      const s=str(row.section||row.subject||row.header||row.sectionName);
      if(s && !row.options && !row.opts && !row.text && !row.q && !row.question && !row.img && !row.A && !row.correct && !row.answer){
        if(!Object.keys(row).every(k=>["section","subject","header","sectionName","type","count","totalQ","name"].includes(k)))throw Error("Incomplete row in "+s);
        checkBlock();from=out.length;
        declared=(row.count??row.totalQ)==null?-1:Number(row.count??row.totalQ);
        current=s;continue;
      }
      const item={...row};
      if(!mixed)item.section=s||current||studio.activeSection||studio.sections[0]||"General";
      delete item.examTag;
      out.push(item);
    }
    checkBlock();
  }
  const tag=str(data.examTag);
  if(Array.isArray(data))take(data);
  else if(Array.isArray(data.questions)){
    // A flat array may carry explicit questions plus a section-count header.
    const headers=data.sectionsMeta || data.sections;
    if(!mixed && Array.isArray(headers) && headers.length && headers.every(h=>h && h.name && Number.isInteger(h.count))){
      if(headers.some(h=>h.count<0)||headers.reduce((n,h)=>n+h.count,0)!==data.questions.length)throw Error("Section counts do not match total");
      let n=0;
      for(const h of headers){
        if(!h.count)continue;
        const chunk=data.questions.slice(n,n+h.count);
        if(chunk.some(q=>(q?.section||q?.subject) && str(q.section||q.subject)!==str(h.name)))throw Error("Conflicting section headers");
        take(chunk,str(h.name),tag);n+=h.count;
      }
    }else take(data.questions,str(data.section||data.subject||data.header),tag);
  }else if(Array.isArray(data.sections||data.chapters||data.subjects))take(data.sections||data.chapters||data.subjects,"",tag);
  else {
    const blocks=data.sections || data.subjects || data;
    const pairs=Object.entries(blocks).filter(([k,v])=>Array.isArray(v) && !["sectionsMeta","options","opts"].includes(k));
    if(!pairs.length)throw Error("No question list found");
    for(const [name,items] of pairs)take(items,name,tag);
  }
  if(!out.length)throw Error("No questions");
  if(data.totalQ!=null && Number(data.totalQ)!==out.length)throw Error("Question count differs from totalQ");
  const qs=gsRows(out,studio);
  const headings=new Map();
  if(!mixed)for(const q of qs){
    if(!headings.has(q.section))headings.set(q.section,[]);
    headings.get(q.section).push(q);
  }
  const sectionsMeta=Array.from(headings,([name,list])=>({name,count:list.length}));
  const settings={};
  for(const k of ["timeMin","marksPerQ","negMark"]){
    if(data[k]==null)continue;
    const v=Number(data[k]);
    if(!Number.isFinite(v)||String(data[k]).trim()===""||!["number","string"].includes(typeof data[k])||
       (k==="timeMin"?(!Number.isInteger(v)||v<1||v>240):k==="marksPerQ"?v<=0:![0,.25,.33,.5,1].includes(v)))throw Error("Invalid "+k);
    settings[k]=v;
  }
  const checkIds=new Set(Array.isArray(data.checkQuestionIds)?data.checkQuestionIds:[]);
  const sorted=mixed?qs:[...headings.values()].flat();
  const needsReview=sorted.flatMap((q,i)=>checkIds.has(q.id)?[i+1]:[]);
  return {settings,needsReview,title:str(data.title||data.name||data.setName||title),examTag:tag,examType:str(data.examType),
    questions:mixed?qs:[...headings.values()].flat(),sectionsMeta,isMixed:mixed};
}
function gsNameKey(p){return JSON.stringify([p.examType,p.examTag,p.title].map(v=>(v||"").trim().toLowerCase()));}
function gsLabel(p){return [p.examType,p.examTag,p.title].filter(Boolean).join(" · ");}
function gsSetMode(mode,clear=false){
  syncPyqStudioFormFields();
  const b=gsQueue();if(b.busy)return;
  if(b.mode===mode && !clear)return;
  if(b.jobs.length && !confirm("Clear the file preview? Published papers stay saved."))return;
  b.jobs=[];b.notice="";b.mode=mode;renderPyqUploadStudio();
}
function gsControls(){
  if(pyqStudio.isEdit)return '<p class="gs-batch-note">JSON Upload adds questions to this paper.</p>';
  return `<p class="gs-batch-note">One JSON per mock · ${pyqStudio.fullPattern==="mixed"?"Original order":"Sections from JSON headers"}. Select multiple files to preview the batch.</p>`;
}
function gsBatchHtml(){
  const b=gsQueue(),list=b.jobs;
  if(!list.length && !b.notice)return "";
  const done=list.filter(j=>j.done).length,ready=list.filter(j=>!j.done&&!j.invalid);
  const count=ready.reduce((a,j)=>a+j.n,0);
  const disabled=b.busy?"disabled":"";
  return `<section class="gs-batch"><h4>${done} / ${list.length} mocks saved</h4>
    <small>${ready.length} ready · ${count} questions · ${list.filter(j=>j.invalid).length} held</small>
    <progress value="${done}" max="${Math.max(1,list.length)}"></progress>
    <div class="gs-list">${list.map((j,i)=>`<div class="gs-job"><div><strong>${escRaw(gsLabel(j))}</strong>
    <small>${escRaw(j.details||j.file.name)}</small>
    <small class="${j.done?"gs-ok":j.error?"gs-error":""}">${escRaw(j.done?"Saved":j.error||"Ready")}</small></div>
    ${j.invalid||j.done?"":`<button class="gs-job-action" type="button" onclick="gsPreview(${i})" ${disabled}>View</button>`}
    ${j.done?"":`<button type="button" aria-label="Remove file ${i+1}" class="gs-remove" onclick="gsRemoveJob(${i})" ${disabled}>×</button>`}</div>`).join("")}</div>
    <p role="status" class="gs-batch-note">${escRaw(b.notice)}</p>
    <div class="btn-row"><button class="btn btn-sm btn-outline" type="button" onclick="gsSetMode(gsQueue().mode,true)" ${disabled}>Clear list</button>
    <button class="btn btn-success btn-sm" type="button" style="flex:1" onclick="gsPublish()" ${disabled} ${ready.length?"":"disabled"}>Publish ${ready.length} mocks</button></div></section>`;
}
function gsPaint(st){
  if(pyqStudio!==st)return;
  const host=document.getElementById("gs-batch-host");
  if(!host)return;
  const y=host.querySelector(".gs-list")?.scrollTop||0;
  host.innerHTML=gsBatchHtml();
  if(host.querySelector(".gs-list"))host.querySelector(".gs-list").scrollTop=y;
}
function gsRemoveJob(i){
  const b=gsQueue();if(b.busy)return;
  b.jobs.splice(i,1);b.notice="";gsPaint(pyqStudio);
}
function gsCapacity(qs){
  const bytes=cbtEstimateFirestoreBytes({questions:qs.map(sanitizePyqQuestionForSave)})+2048;
  if(bytes>900*1024)throw Error(`${Math.ceil(bytes/1024)} KiB · Compress images. Paper was not split.`);
  return Math.ceil(bytes/1024);
}
function gsAppend(st,papers){
  const all=papers.flatMap(p=>p.questions),ids=new Set(st.questions.map(q=>q.id));
  for(const q of all){if(ids.has(q.id))throw Error("Repeated ID "+q.id);ids.add(q.id);}
  gsCapacity([...st.questions,...all]);
  const names=[...new Set(all.map(q=>q.section).filter(Boolean))];
  if(names.length){
    if(!st.questions.length && !st.isEdit){st.sections=[...names];st.activeSection=names[0];}
    else for(const name of names)if(!st.sections.includes(name))st.sections.push(name);
  }
  if(!st.isEdit && !st.questions.length && papers.length===1){
    const p=papers[0];
    if(p.needsReview?.length)st.gsFixNote="Source wording check · Q"+p.needsReview.join(", Q")+". Verify before Publish.";
    if(p.title)st.title=p.title;
    if(p.examType)st.examType=p.examType;
    if(p.examTag)st.examTag=p.examTag;
    Object.assign(st,p.settings);
  }else if(!st.title && papers.length===1)st.title=papers[0].title;
  if(!st.examType)st.examType=papers[0].examType;
  if(!st.examTag)st.examTag=papers[0].examTag;
  st.questions.push(...all);savePyqStudioDraft(true);renderPyqUploadStudio();
  showToast(`${all.length} questions added`,"success");
}
function gsConfiguration(st){
  return {type:"full",fullPattern:st.fullPattern,activeSection:st.activeSection,sections:[...st.sections]};
}
async function gsDigest(bytes){
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(bytes));
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
}
async function gsPick(files){
  const st=pyqStudio,b=gsQueue(st),owner=cbtSession(),config=gsConfiguration(st);
  if(b.busy||!cbtValid(owner)||currentUser.role!=="admin")return;
  if(st.isEdit && files.length>1)return showToast("Edit one paper at a time. Use Create for multiple full mocks.","warn");
  const queue=b.mode==="separate" && !st.isEdit && (files.length>1||b.jobs.length);
  const active=()=>pyqStudio===st&&cbtValid(owner)&&st.type==="full"&&st.fullPattern===config.fullPattern;
  if(queue && st.questions.length)return showToast("Save your open paper before selecting a batch.","warn");
  b.busy=true;b.notice="Reading files…";gsPaint(st);
  const papers=[],failures=[],seen=new Set(b.jobs.filter(j=>!j.invalid).map(j=>j.hash));
  const names=new Set(b.jobs.filter(j=>!j.invalid).map(j=>gsNameKey(j)));
  try{
    for(const file of files){
      if(!active())return;
      const job={file,config,title:cleanFileNameToTitle(file.name),n:0};
      try{
        const raw=await readFileAsTextPromise(file);
        const p=gsFullParse(raw,job.title,config);
        job.title=p.title||job.title;job.examTag=p.examTag;job.examType=p.examType;job.settings=p.settings;
        const kb=gsCapacity(p.questions);
        if(queue && p.needsReview.length)throw Error("Open this draft separately to check Q"+p.needsReview.join(", Q"));
        const content=JSON.stringify(p.questions.map(({id,...q})=>q));
        if(queue && !globalThis.crypto?.subtle)throw Error("Open the app over HTTPS or localhost for bulk upload");
        job.hash=queue?await gsDigest(content):content;
        if(seen.has(job.hash))throw Error("Duplicate paper in selection");
        if(queue && names.has(gsNameKey(job)))throw Error("Same set name in queue");
        seen.add(job.hash);names.add(gsNameKey(job));
        job.n=p.questions.length;job.examType=p.examType;job.examTag=p.examTag;
        const visual=p.questions.filter(gsHasImages).length;
        job.details=`${p.settings.timeMin??st.timeMin}m · +${p.settings.marksPerQ??st.marksPerQ} / −${p.settings.negMark??st.negMark} · ${p.sectionsMeta.map(s=>s.name+" "+s.count).join(" · ")||"Mixed"} · ${job.n} Qs · ${visual} visual · ${kb} KiB`;
        if(!queue)papers.push(p);
      }catch(err){job.invalid=true;job.error=err.message;failures.push(file.name+" · "+err.message);}
      if(!active())return;
      if(queue)b.jobs.push(job);
      if(b.jobs.length%10===0){b.notice=`Checked ${b.jobs.length} files`;gsPaint(st);}
    }
    if(!active())return;
    if(!queue){
      if(failures.length)throw Error(failures.join(" | "));
      b.notice="";gsAppend(st,papers);
    }else{
      const valid=b.jobs.filter(j=>!j.invalid);
      for(const [k,id] of Object.entries({examType:"exam-type",title:"title",examTag:"exam-tag",timeMin:"time",marksPerQ:"marks",negMark:"neg"})){
        const vs=new Set(valid.map(j=>j[k]??j.settings[k]));
        if(!vs.size||vs.has("")||vs.has(undefined))continue;
        const el=document.getElementById("ps-"+id);
        if(vs.size===1){st[k]=[...vs][0];if(el)el.value=st[k];}
        else if(["title","examTag","examType"].includes(k)){st[k]="";if(el){el.value="";el.placeholder="Auto · See each file below";}}
      }
      b.notice="Check section counts before publishing. Keep this page open. Held files will be skipped.";
    }
  }catch(err){b.notice=err.message;showToast(err.message,"warn");}
  finally{b.busy=false;if(active())gsPaint(st);}
}
async function gsReadJob(job){
  const p=gsFullParse(await readFileAsTextPromise(job.file),job.title,job.config);
  if(gsNameKey(p)!==gsNameKey(job)||JSON.stringify(p.settings)!==JSON.stringify(job.settings)||p.questions.length!==job.n||await gsDigest(JSON.stringify(p.questions.map(({id,...q})=>q)))!==job.hash)throw Error("File changed. Select it again.");
  return p;
}
async function gsPreview(i){
  const st=pyqStudio,j=gsQueue().jobs[i];
  try{
    const p=await gsReadJob(j);
    if(st!==pyqStudio)return;
    const rows=p.questions.map((q,n)=>`<article class="card"><small>${n+1} · ${escRaw(q.section||"Mixed")}</small><div class="q-text" data-cbt-fmt="1">${cbtFormatQuestionHtml(q.text)}</div>${gsFigure(q.img,"Question",true)}${gsReadOptions(q,true)}</article>`).join("");
    openModal(escRaw(gsLabel(j)),rows);
  }catch(err){showToast(err.message,"warn");}
}
async function gsPublish(){
  const st=pyqStudio,owner=cbtSession();
  if(!st || st.isEdit || st.type!=="full" || currentUser?.role!=="admin" || !cbtValid(owner))return;
  const b=gsQueue(st);
  if(b.busy)return;
  syncPyqStudioFormFields();
  const jobs=b.jobs.filter(j=>!j.done&&!j.invalid);
  if(!jobs.length)return;
  if(st.questions.length)return showToast("Save your open paper first.","warn");
  if(jobs.some(j=>!j.examType&&!st.examType))return showToast("Exam Name / Category bharo.","warn");
  const cfg={examType:st.examType,examTag:st.examTag,timeMin:st.timeMin,marksPerQ:st.marksPerQ,negMark:st.negMark};
  if(!Number.isFinite(cfg.marksPerQ)||cfg.marksPerQ<=0||cfg.negMark<0||!Number.isFinite(cfg.negMark))return showToast("Check marking scheme.","warn");
  if(!confirm(`Publish ${jobs.length} separate full mocks? Each file uses its JSON settings, with form defaults for missing values. Held files will be skipped.`))return;
  const active=()=>pyqStudio===st&&st.type==="full"&&cbtValid(owner)&&currentUser.role==="admin";
  b.busy=true;
  try{
    let i=0;
    for(const j of jobs){
      if(!active())return;
      b.notice=`Saving ${++i} / ${jobs.length} · ${j.title}`;gsPaint(st);
      try{
        const p=await gsReadJob(j);gsCapacity(p.questions);
        const examType=j.examType||cfg.examType;
        const id="pyq_f_"+(await gsDigest(examType.trim().toLowerCase()+"|"+j.hash)).slice(0,40);
        const now=Date.now();
        const meta={...cfg,...p.settings,id,examType,type:"full",subject:"",title:j.title,examTag:j.examTag||cfg.examTag,
          isMixed:p.isMixed,totalQ:j.n,sectionsMeta:p.sectionsMeta,createdAt:now,updatedAt:now};
        if(!active())return;
        await gsCreateMock57(meta,p.questions,active);
        j.done=true;j.error="";
        if(!active())return;
      }catch(err){
        j.error=err.message||"Upload interrupted";
        if(err.code==="gs-exists"){j.invalid=true;continue;}
        b.notice="Stopped · "+j.error+". Retry to continue with remaining files.";return;
      }
    }
    b.notice="Finished. Saved mocks are in Full PYQ. Check held files separately.";
  }finally{b.busy=false;if(active())gsPaint(st);}
}

// Explicit, local-only migration of v52/v53 exports. No bank is saved here.
function gsLegacyView(q){
  return JSON.stringify([q.text,...GS_KEYS.map(k=>q.options[k]),q.img||"",...GS_KEYS.map(k=>q.optionImages?.[k]||"")]);
}
async function gsRepairNTPC(input){
  const file=input.files?.[0],st=pyqStudio,owner=cbtSession();
  input.value="";
  if(!file || currentUser?.role!=="admin" || !st?.isEdit || !cbtValid(owner))return;
  const current=()=>pyqStudio===st && cbtValid(owner) && currentUser?.role==="admin";
  const snapshot=JSON.stringify(st.questions);
  try{
    syncPyqStudioFormFields();
    if(!globalThis.crypto?.subtle)throw Error("Open the app over HTTPS or localhost.");
    const raw=await readFileAsTextPromise(file);
    if(await gsDigest(raw)!=="c9b7485aaf3330328d9f02f68fa2fab156af6be19e02828eb7b724cca083a02e")throw Error("Select the original REPAIR_NTPC_v54.json from the v54 ZIP.");
    const {patch,hold}=JSON.parse(raw),review=[],blocked=[],changes=[];
    const rows=await Promise.all(st.questions.map(async(q,i)=>{
      if(hold.includes(q.id))blocked.push(i+1);
      if(!Object.hasOwn(patch,q.id))return q;
      const item=patch[q.id];
      if(await gsDigest(gsLegacyView(q))!==item.before)return q;
      const fixed={...q};
      delete fixed.img;delete fixed.optionImages;delete fixed.needImg;
      Object.assign(fixed,item.after);
      gsQuestion(fixed);
      if(item.review)review.push(i+1);
      changes.push(i+1);
      return fixed;
    }));
    if(!current())return;
    if(JSON.stringify(st.questions)!==snapshot)throw Error("Editor changed. Run the repair again.");
    const nums=a=>a.sort((x,y)=>x-y).map(x=>"Q"+x).join(", ");
    const note=(review.length?"Source wording check · "+nums(review)+"\n":"")+(blocked.length?"Options need manual repair · "+nums(blocked)+"\n":"");
    if(!changes.length)return showToast(note||"No matching old images. Edited questions stay unchanged.","warn");
    gsCapacity(rows);
    if(!confirm(`Fix text & diagrams in ${changes.length} questions?\n${note}Order, answer keys and sections stay the same. Review the changes before Publish.`))return;
    st.questions=rows;
    st.gsFixNote=`${changes.length} updated in editor. ${note}Review before Publish.`;
    renderPyqUploadStudio();
  }catch(e){if(current())showToast(e.message,"warn");}
}


async function gsCreateMock57(meta,questions,active){
  for(let depth=0;depth<24;depth++){
    if(!active())throw Error("Session changed");
    try{return await savePyqToCloud(meta,questions,{createOnly:true});}
    catch(err){
      if(err.code!=="gs-retired")throw err;
      meta.id="pyq_f_"+(await gsDigest(meta.id+"|reupload|"+err.removedAt)).slice(0,40);
    }
  }
  throw Error("Too many deleted versions. Review this file separately.");
}
