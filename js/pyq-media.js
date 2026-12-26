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
      if(ids.has(q.id))throw Error("Duplicate question ID");
      ids.add(q.id);
      if(studio?.type==="full" && studio.fullPattern!=="mixed")q.section=q.section||studio.activeSection||studio.sections[0]||"General";
      else delete q.section;
      out.push(q);
    }catch(err){if(strict)throw Error(`Q${i+1} · ${err.message}`);}
  }
  return out;
}
const gsZoomIcon='<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="6.6"/><path d="m15 15 6 6M7 10h6m-3-3v6"/></svg>';
function gsPicture(src,label="Question",lazy=false){
  const safe=cbtSafeImgSrc(src);
  if(!safe)return "";
  return `<img class="gs-pic" src="${escRaw(safe)}" alt="${escRaw(label)}" decoding="async" loading="${lazy?"lazy":"eager"}" draggable="false" referrerpolicy="no-referrer" onerror="gsFailed(this)" onload="gsLoaded(this)" />`;
}
function gsLoaded(im){
  im.classList.remove("gs-broken");
  im.parentElement?.querySelector(".gs-load-error")?.remove();
  const row=im.closest(".gs-opt");
  if(row && im.naturalWidth>im.naturalHeight*1.9 && im.naturalWidth>165)row.classList.add("gs-wide");
}
function gsFailed(im){
  if(!im.parentNode || im.classList.contains("gs-broken"))return;
  im.classList.add("gs-broken");
  const hint=document.createElement("span");
  hint.className="gs-load-error";hint.textContent="Image unavailable · Retry ↻";
  hint.setAttribute("role","status");
  im.after(hint);
}
function gsZoomAt(btn){
  const im=btn.closest(".gs-opt,.gs-figure,.gs-mini")?.querySelector("img.gs-pic");
  if(!im)return;
  if(im.classList.contains("gs-broken")){im.classList.remove("gs-broken");im.src=im.getAttribute("src");im.parentNode.querySelector(".gs-load-error")?.remove();return;}
  cbtOpenDiagramZoom(im);
}
function gsFigure(src,label="Question",lazy=false){
  if(!src)return "";
  return `<button class="gs-figure cbt-q-img-wrap" type="button" aria-label="Enlarge ${escRaw(label)}" onclick="event.stopPropagation();gsZoomAt(this)">${gsPicture(src,label,lazy)}<span class="gs-zoom-mark">${gsZoomIcon}</span></button>`;
}
function gsOptStart(q,k){return q.optionImages?.[k]?'<div class="gs-opt">':"";}
function gsOptBody(q,k,lazy=false){
  const img=q.optionImages?.[k],s=q.options[k];
  const label=img && s===gsImageText(k)?"":esc(s??"");
  return `<span class="opt-text">${img?gsPicture(img,"Option "+k,lazy):""}${label}</span>`;
}
function gsOptEnd(q,k){
  return q.optionImages?.[k]?`<button type="button" aria-label="Enlarge option ${k}" class="gs-expand" onclick="event.stopPropagation();gsZoomAt(this)">${gsZoomIcon}</button></div>`:"";
}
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
  return `<div class="gs-mini-row">${GS_KEYS.filter(k=>q.optionImages[k]).map(k=>`<button type="button" class="gs-mini" onclick="gsZoomAt(this)">${k}${gsPicture(q.optionImages[k],"Option "+k,true)}</button>`).join("")}</div>`;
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
      el.querySelector("span").innerHTML=url?`<button type="button" class="gs-mini" onclick="gsZoomAt(this)">${gsPicture(url,"Option "+k)}</button><button type="button" class="gs-remove" aria-label="Remove image ${k}">×</button>`:"";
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
  try{return gsQuestion(data);}catch(e){showToast(e.message,"warn");return null;}
}
function gsApplyEditor(q,clean){
  delete q.img;delete q.optionImages;
  Object.assign(q,gsMediaFields(clean));
  if(q.img)delete q.needImg;
}

// Independent image viewport. Gestures never select an answer or swipe to another question.
function gsViewer(){
  const root=document.createElement("div");
  root.id="cbt-img-lightbox";root.className="gs-view hidden";root.setAttribute("role","dialog");root.setAttribute("aria-modal","true");root.setAttribute("aria-label","Image viewer");
  root.innerHTML=`<header><span></span><button type="button" aria-label="Close image" data-action="close">×</button></header>
  <div class="gs-stage"><img draggable="false" alt=""></div>
  <footer><button type="button" aria-label="Zoom out" data-action="out">−</button><output>100%</output><button type="button" aria-label="Zoom in" data-action="in">+</button><button type="button" data-action="fit">Fit</button></footer>`;
  document.body.appendChild(root);
  const stage=root.querySelector(".gs-stage"),pic=stage.firstElementChild,points=new Map();
  let prev,scale=1,x=0,y=0,oldFocus,lock,lastTap=0,gesture=false;
  function draw(){
    const dx=Math.max(0,(pic.offsetWidth*scale-stage.clientWidth)/2);
    const dy=Math.max(0,(pic.offsetHeight*scale-stage.clientHeight)/2);
    x=Math.min(dx,Math.max(-dx,x));y=Math.min(dy,Math.max(-dy,y));
    pic.style.transform=`translate3d(${x}px,${y}px,0) scale(${scale})`;
    root.querySelector("output").value=Math.round(scale*100)+"%";
    root.querySelector('[data-action="out"]').disabled=scale<=1;
    root.querySelector('[data-action="in"]').disabled=scale>=6;
  }
  function zoom(v,fx=0,fy=0){
    const s=Math.min(6,Math.max(1,v));
    x=fx+(x-fx)*s/scale;y=fy+(y-fy)*s/scale;scale=s;draw();
  }
  function coords(e){const r=stage.getBoundingClientRect();return [e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2];}
  function mid(){
    const [a,b]=points.values();
    if(!a)return null;
    return b?[(a[0]+b[0])/2,(a[1]+b[1])/2,Math.hypot(a[0]-b[0],a[1]-b[1])]:[...a,0];
  }
  stage.onpointerdown=e=>{if(!points.size)gesture=false;stage.setPointerCapture(e.pointerId);points.set(e.pointerId,coords(e));prev=mid();if(points.size>1)gesture=true;};
  stage.onpointermove=e=>{
    if(!points.has(e.pointerId))return;
    points.set(e.pointerId,coords(e));const p=mid();
    if(prev){
      const dx=p[0]-prev[0],dy=p[1]-prev[1];if(Math.abs(dx)+Math.abs(dy)>2)gesture=true;
      x+=dx;y+=dy;
      if(p[2] && prev[2])zoom(scale*p[2]/prev[2],p[0],p[1]);else draw();
    }prev=p;
  };
  stage.onpointerup=stage.onpointercancel=e=>{
    points.delete(e.pointerId);prev=mid();
    if(!gesture && e.type==="pointerup" && e.pointerType==="touch"){
      if(Date.now()-lastTap<330){zoom(scale>1?1:2.5,...coords(e));lastTap=0;}else lastTap=Date.now();
    }
  };
  stage.ondblclick=e=>{if(e.sourceCapabilities?.firesTouchEvents)return;zoom(scale>1?1:2.5,...coords(e));};
  stage.onwheel=e=>{e.preventDefault();zoom(scale*(e.deltaY<0?1.25:.8),...coords(e));};
  root.onclick=e=>{
    const a=e.target.closest("button")?.dataset.action;
    if(a==="close")cbtCloseDiagramZoom(false);
    if(a==="in")zoom(scale*1.5);if(a==="out")zoom(scale/1.5);if(a==="fit")zoom(1);
  };
  for(const type of ["touchstart","touchmove","touchend","touchcancel"])root.addEventListener(type,e=>e.stopPropagation(),{passive:true});
  root.onkeydown=e=>{
    if(e.key==="+"||e.key==="=")zoom(scale*1.5);
    if(e.key==="-")zoom(scale/1.5);
    if(e.key==="Tab"){
      const keys=[...root.querySelectorAll("button:not(:disabled)")];
      e.preventDefault();keys[(keys.indexOf(document.activeElement)+(e.shiftKey?-1:1)+keys.length)%keys.length].focus();
    }
  };
  new ResizeObserver(draw).observe(stage);
  return {open(el,src){
    oldFocus=document.activeElement;lock=document.body.style.overflow;document.body.style.overflow="hidden";
    root.querySelector("header span").textContent=el.alt||"Question";
    root.classList.remove("hidden");pic.alt=el.alt;pic.onload=draw;pic.src=src;scale=1;x=y=lastTap=0;draw();root.querySelector("button").focus();
  },close(){
    root.classList.add("hidden");pic.removeAttribute("src");points.clear();document.body.style.overflow=lock||"";
    if(oldFocus?.isConnected)oldFocus.focus({preventScroll:true});
  }};
}
