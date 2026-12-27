/* GapShap · visual PYQ and multi-mock import. No third-party services. */
const GS_KEYS = ["A","B","C","D"];
const gsHasImages = q => Boolean(q && (q.img || GS_KEYS.some(k=>q.optionImages?.[k])));
const gsImageText = k => "चित्र " + k;
const gsStemText = "चित्र के अनुसार सही विकल्प चुनें।";
function gsMediaFields(item) {
  const clean={};
  const safe=raw=>{
    if(raw==null || raw==="")return "";
    const out=typeof raw==="string" && cbtSafeImgSrc(raw);
    if(!out || out.startsWith("//"))throw Error("Invalid image or image exceeds 350,000 characters");
    return out;
  };
  const main=safe(item.img || item.image || item.diagram || item.figure);
  if(main)clean.img=main;
  const map=item.optionImages ?? item.optionImgs ?? {};
  if(!map || typeof map!=="object" || Array.isArray(map) || Object.keys(map).some(k=>!GS_KEYS.includes(k)))throw Error("optionImages needs A, B, C or D");
  const options={};
  for(const k of GS_KEYS){
    const raw=item.options?.[k];
    const src=safe(map[k] ?? (raw && typeof raw==="object"?raw.img || raw.image:""));
    if(src) options[k]=src;
  }
  if(Object.keys(options).length)clean.optionImages=options;
  return clean;
}
function gsQuestion(item){
  if(!item || typeof item!=="object")throw Error("Missing question");
  const fields=gsMediaFields(item);
  const raw=item.options ?? item.opts ?? item;
  const options={};
  for (const [i,k] of GS_KEYS.entries()){
    const v=Array.isArray(raw)?raw[i]:(raw[k]??item[k]);
    const s=cbtScalar(v && typeof v==="object"?v.text:v);
    options[k]=s || (fields.optionImages?.[k]?gsImageText(k):"");
    if(!fields.optionImages?.[k] && options[k]===gsImageText(k) && !fields.img)throw Error("Missing image for "+k);
  }
  const text=cbtScalar(item.text??item.question??item.q) || (fields.img?gsStemText:"");
  const answers=[item.correct,item.answer,item.ans].filter(x=>x!==null && x!==undefined).map(cbtAnswer);
  if(!answers[0] || answers.some(k=>k!==answers[0]))throw Error("Invalid or conflicting correct answer");
  if(!text || Object.values(options).includes(""))throw Error("Missing question or option A–D");
  const keys=GS_KEYS.map(k=>(options[k]===gsImageText(k) && fields.optionImages?.[k]?"":options[k]).normalize("NFC").replace(/\s+/g," ")+"|"+(fields.optionImages?.[k]||""));
  if(new Set(keys).size!==4)throw Error("Duplicate options");
  const id=item.id==null?uid("pq"):cbtScalar(item.id);
  if(!/^[a-zA-Z0-9_-]{1,160}$/.test(id) || Object.hasOwn(Object.prototype,id))throw Error("Invalid ID");
  const q={id,text,options,correct:answers[0],...fields};
  const exp=cbtScalar(item.explanation??item.trick??item.exp??item.solution??item.sol??item.description??item.desc??item.definition??item.detail??item.details??item.note);
  if(exp)q.explanation=exp;
  for(const k of ["examTag","section","revisionLine","topic"])if(cbtScalar(item[k]))q[k]=cbtScalar(item[k]);
  if(item.needImg && !q.img)q.needImg=true;
  return q;
}
function gsRows(rows,studio=pyqStudio,strict=true){
  if(!Array.isArray(rows))throw Error("Expected a JSON array");
  const ids=new Set(),out=[];
  for(let i=0;i<rows.length;i++){
    try{
      const q=gsQuestion(rows[i]);
      if(strict && q.img && q.text===gsStemText)throw Error("Add the question as text and attach only its diagram. For NTPC use the v54 JSON.");
      if(ids.has(q.id))throw Error("Duplicate question ID");
      ids.add(q.id);
      if(studio?.type==="full" && studio.fullPattern!=="mixed")q.section=q.section||studio.activeSection||studio.sections[0]||"General";
      else delete q.section;
      out.push(q);
    }catch(err){if(strict)throw Error(`Q${i+1} · ${err.message}`);}
  }
  return out;
}
function gsPicture(src,label="Question",lazy=false){
  const safe=cbtSafeImgSrc(src);
  if(!safe)return "";
  return `<img class="gs-pic" src="${escRaw(safe)}" alt="${escRaw(label)}" decoding="async" loading="${lazy?"lazy":"eager"}" draggable="false" referrerpolicy="no-referrer" onerror="gsFailed(this)" onload="gsLoaded(this)" />`;
}
function gsLoaded(im){
  im.classList.remove("gs-broken");
  im.parentElement?.querySelector(".gs-load-error")?.remove();
  const wrap=im.closest(".gs-figure");
  if(wrap && im.naturalWidth/im.naturalHeight>5 && im.naturalWidth>750){
    wrap.classList.add("gs-strip");
    wrap.setAttribute("aria-label","Diagram · scroll horizontally");
    wrap.tabIndex=0;
    im.style.setProperty("--gs-table-width",Math.min(660,Math.round(im.naturalWidth*.47))+"px");
  }
  const row=im.closest(".gs-opt");
  if(row && im.naturalWidth>im.naturalHeight*1.9 && im.naturalWidth>165)row.classList.add("gs-wide");
}
function gsFailed(im){
  if(!im.parentNode || im.classList.contains("gs-broken"))return;
  im.classList.add("gs-broken");
  const hint=document.createElement("span");
  hint.className="gs-load-error";hint.textContent="Image unavailable";
  hint.setAttribute("role","status");
  im.after(hint);
}
function gsFigure(src,label="Diagram",lazy=false){
  const picture=gsPicture(src,label,lazy);
  return picture?`<div class="gs-figure cbt-q-img-wrap">${picture}</div>`:"";
}
function gsOptStart(q,k){return q.optionImages?.[k]?'<div class="gs-opt">':"";}
// Use selectable HTML for numeric fractions. Inputs are escaped before adding
// markup, and the stored value stays unchanged (e.g. "2 6/7").
function gsTypesetSafe(s){
  return s.replace(/\^\(([−+-]?\d{1,5}(?:[./]\d{1,5})?)\)/g,'<sup>$1</sup>')
    .replace(/(^|[^a-zA-Z0-9./√∛⁰¹²³⁴⁵⁶⁷⁸⁹])(\d{1,7})\/(\d{1,7})(?![a-zA-Z0-9/⁰¹²³⁴⁵⁶⁷⁸⁹]|\.\d)/g,
      (_,pre,a,b)=>pre+`<span class="gs-frac" aria-label="${a}/${b}"><span>${a}</span><span class="gs-slash">/</span><span>${b}</span></span>`);
}
function gsMathText(value){
  const text=typeof cbtCleanMathText==="function"?cbtCleanMathText(value):value;
  return gsTypesetSafe(escRaw(text));
}

function gsOptBody(q,k,lazy=false){
  const img=q.optionImages?.[k],s=q.options[k];
  const label=img && s===gsImageText(k)?"":gsMathText(s??"");
  return `<span class="opt-text">${img?gsPicture(img,"Option "+k,lazy):""}${label}</span>`;
}
function gsOptEnd(q,k){return q.optionImages?.[k]?"</div>":"";}
function gsOptLayout(q,html){
  if(!q.optionImages)return html;
  const tiles=GS_KEYS.every(k=>q.optionImages[k] && q.options[k]===gsImageText(k));
  return `<div class="gs-opts ${tiles?"gs-tiles":""}">${html}</div>`;
}
function gsReadOptions(q,show=false){
  return gsOptLayout(q,GS_KEYS.map(k=>`${gsOptStart(q,k)}<div class="option-btn gs-read ${show&&q.correct===k?"opt-correct":""}"><span class="opt-key">${k}</span>${gsOptBody(q,k,true)}</div>${gsOptEnd(q,k)}`).join(""));
}
function gsMiniOptions(q){
  if(!q.optionImages)return "";
  return `<div class="gs-mini-row">${GS_KEYS.filter(k=>q.optionImages[k]).map(k=>`<span class="gs-mini">${k}${gsPicture(q.optionImages[k],"Option "+k,true)}</span>`).join("")}</div>`;
}
function gsEditImages(prefix,q={}){
  for(const k of GS_KEYS){
    const input=document.getElementById(prefix+"-"+k.toLowerCase());
    if(!input || document.getElementById(prefix+"-pic-"+k))continue;
    const src=cbtSafeImgSrc(q.optionImages?.[k]);
    if(src && input.value===gsImageText(k))input.value="";
    const el=document.createElement("div");el.id=prefix+"-pic-"+k;el.className="gs-editor";
    el.innerHTML=`<label class="gs-attach">+ Image ${k}<input type="file" accept="image/png,image/jpeg,image/webp" class="hidden"></label><span></span>`;
    input.after(el);
    function preview(url){
      el.dataset.src=url;
      el.querySelector("span").innerHTML=url?`<span class="gs-mini">${gsPicture(url,"Option "+k)}</span><button type="button" class="gs-remove" aria-label="Remove image ${k}">×</button>`:"";
      el.querySelector(".gs-remove")?.addEventListener("click",()=>preview(""));
    }
    preview(src);
    el.querySelector("input").onchange=async ev=>{
      const file=ev.target.files[0];ev.target.value="";if(!file)return;
      el.dataset.busy="yes";el.querySelector("label").firstChild.nodeValue="Processing…";
      try{const {dataUrl}=await cbtCompressDiagramFile(file);if(!cbtSafeImgSrc(dataUrl))throw Error("Image too large");preview(dataUrl);}
      catch(err){showToast(err.message,"warn");}
      finally{delete el.dataset.busy;el.querySelector("label").firstChild.nodeValue="+ Image "+k;}
    };
  }
}
function gsReadEditor(prefix,target){
  const map={};
  for(const k of GS_KEYS){
    const el=document.getElementById(prefix+"-pic-"+k);
    if(el?.dataset.busy){showToast("Image processing chal rahi hai.","warn");return null;}
    if(el?.dataset.src)map[k]=el.dataset.src;
  }
  const imgEl=document.getElementById(prefix+"-img-val");
  const url=document.getElementById(prefix+"-img-url")?.value.trim();
  if(url && !cbtSafeImgSrc(url)){showToast("Please check the image URL.","warn");return null;}
  const img=imgEl?imgEl.value:target?.img;
  const data={text:document.getElementById(prefix+"-text").value.trim(),options:{},img,optionImages:map,correct:document.getElementById(prefix+"-ans").value};
  for(const k of GS_KEYS)data.options[k]=document.getElementById(prefix+"-"+k.toLowerCase()).value.trim();
  try{if(!data.text || (img && data.text===gsStemText))throw Error("Type the question and attach only the diagram.");return gsQuestion(data);}catch(e){showToast(e.message,"warn");return null;}
}
function gsApplyEditor(q,clean){
  delete q.img;delete q.optionImages;
  Object.assign(q,gsMediaFields(clean));
  if(q.img)delete q.needImg;
}

// Local file only. Crop source pixels before compression. No OCR or upload.
function gsCropBounds(a,b,w,h){
  const x=Math.max(0,Math.floor(Math.min(a.x,b.x)*w)), y=Math.max(0,Math.floor(Math.min(a.y,b.y)*h));
  const x1=Math.min(w,Math.ceil(Math.max(a.x,b.x)*w)), y1=Math.min(h,Math.ceil(Math.max(a.y,b.y)*h));
  return {x,y,w:x1-x,h:y1-y};
}
function gsCropDiagram(img){
  return new Promise((resolve,reject)=>{
    const dlg=document.createElement("dialog");
    dlg.className="gs-crop";dlg.setAttribute("aria-label","Crop diagram");
    dlg.innerHTML=`<h3>Crop diagram</h3><p>सिर्फ़ डायग्राम पर उँगली या माउस से बॉक्स खींचें। सवाल और विकल्प टेक्स्ट में रखें।</p>
    <div class="gs-cut"><span hidden></span></div>
    <p role="status">पहले से कटा हुआ डायग्राम है तो Use full diagram चुनें।</p>
    <div class="gs-crop-buttons"><button class="btn btn-outline btn-sm" type="button">Cancel</button><button class="btn btn-outline btn-sm" type="button">Use full diagram</button><button class="btn btn-primary btn-sm" type="button" disabled>Crop & attach</button></div>`;
    const frame=dlg.querySelector(".gs-cut"),box=frame.querySelector("span"),hint=dlg.querySelector("[role=status]");
    const [cancel,full,save]=dlg.querySelectorAll("button");
    const w=img.naturalWidth,h=img.naturalHeight;
    img.draggable=false;img.alt="Select only the diagram";frame.prepend(img);
    let rect,first,pointer;
    function at(e){
      const r=img.getBoundingClientRect(),unit=v=>Math.max(0,Math.min(1,v));
      return {x:unit((e.clientX-r.left)/r.width),y:unit((e.clientY-r.top)/r.height)};
    }
    function draw(e){
      if(e.pointerId!==pointer)return;
      rect=gsCropBounds(first,at(e),w,h);box.hidden=false;
      Object.assign(box.style,{left:100*rect.x/w+"%",top:100*rect.y/h+"%",width:100*rect.w/w+"%",height:100*rect.h/h+"%"});
      save.disabled=rect.w<12||rect.h<12;
      hint.textContent=save.disabled?"थोड़ा बड़ा बॉक्स खींचें।":`${rect.w} × ${rect.h} px · बदलने के लिए फिर से खींचें।`;
    }
    frame.onpointerdown=e=>{
      if(pointer!=null||e.button!==0)return;
      pointer=e.pointerId;frame.setPointerCapture(pointer);first=at(e);draw(e);
    };
    frame.onpointermove=draw;
    frame.onpointerup=e=>{if(e.pointerId===pointer){draw(e);pointer=null;}};
    frame.onpointercancel=()=>{pointer=null;save.disabled=true;box.hidden=true;};
    let chosen=null;
    cancel.onclick=()=>dlg.close();
    full.onclick=()=>{chosen={x:0,y:0,w,h};dlg.close();};
    save.onclick=()=>{if(!save.disabled){chosen=rect;dlg.close();}};
    dlg.onclose=()=>{dlg.remove();if(!chosen)reject(Error("No photo added."));else resolve(chosen);};
    document.body.append(dlg);
    try{dlg.showModal();}catch(err){dlg.remove();reject(err);}
  });
}
