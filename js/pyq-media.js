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
/* v55 · display-only school mathematics. Input is always the original text.
   Only this module emits markup. Never run the tokenizer on already-rendered HTML.
   No HTML commands, scripts, URLs, macros or external dependencies in the grammar. */
const gsSchoolMath = (() => {
  const symbols = Object.freeze({
    times:"×",div:"÷",cdot:"·",ast:"∗",pm:"±",mp:"∓",circ:"°",degree:"°",
    le:"≤",leq:"≤",leqslant:"≤",ge:"≥",geq:"≥",geqslant:"≥",neq:"≠",ne:"≠",
    lt:"<",gt:">",equiv:"≡",approx:"≈",simeq:"≃",sim:"∼",cong:"≅",propto:"∝",
    therefore:"∴",because:"∵",infty:"∞",angle:"∠",measuredangle:"∡",triangle:"△",
    Delta:"Δ",perp:"⊥",parallel:"∥",nparallel:"∦",square:"□",degreeC:"°C",
    to:"→",rightarrow:"→",longrightarrow:"⟶",leftarrow:"←",Rightarrow:"⇒",implies:"⇒",
    Leftarrow:"⇐",Leftrightarrow:"⇔",leftrightarrow:"↔",iff:"⇔",rightleftharpoons:"⇌",
    mapsto:"↦",uparrow:"↑",downarrow:"↓",cup:"∪",cap:"∩",emptyset:"∅",varnothing:"∅",
    subseteq:"⊆",supseteq:"⊇",subset:"⊂",supset:"⊃",nsubseteq:"⊈",in:"∈",notin:"∉",
    ni:"∋",forall:"∀",exists:"∃",nexists:"∄",setminus:"∖",lor:"∨",land:"∧",neg:"¬",
    alpha:"α",beta:"β",gamma:"γ",delta:"δ",epsilon:"ϵ",varepsilon:"ε",zeta:"ζ",eta:"η",
    theta:"θ",vartheta:"ϑ",iota:"ι",kappa:"κ",lambda:"λ",mu:"μ",nu:"ν",xi:"ξ",pi:"π",
    rho:"ρ",sigma:"σ",tau:"τ",upsilon:"υ",phi:"ϕ",varphi:"φ",chi:"χ",psi:"ψ",omega:"ω",
    Gamma:"Γ",Theta:"Θ",Lambda:"Λ",Xi:"Ξ",Pi:"Π",Sigma:"Σ",Phi:"Φ",Psi:"Ψ",Omega:"Ω",
    sum:"∑",prod:"∏",int:"∫",iint:"∬",oint:"∮",partial:"∂",nabla:"∇",dots:"…",
    ldots:"…",cdots:"⋯",vdots:"⋮",ddots:"⋱",prime:"′",mid:"∣",colon:":",vert:"|",
    lvert:"|",rvert:"|",Vert:"‖",langle:"⟨",rangle:"⟩",lfloor:"⌊",rfloor:"⌋",
    lceil:"⌈",rceil:"⌉",quad:" ",qquad:"  ",hbar:"ℏ",ell:"ℓ",degreeF:"°F",
    divsymbol:"÷",centerdot:"·",cdotp:"·",bullet:"•",oplus:"⊕",otimes:"⊗",odot:"⊙",
    ominus:"⊖",oslash:"⊘",bigcirc:"◯",diamond:"⋄",star:"⋆",circledast:"⊛",
    lesssim:"≲",gtrsim:"≳",ll:"≪",gg:"≫",doteq:"≐",notapprox:"≉",ncong:"≇",
    nleq:"≰",ngeq:"≱",nless:"≮",ngtr:"≯",nsubset:"⊄",nsupset:"⊅",supsetneq:"⊋",
    subsetneq:"⊊",nsupseteq:"⊉",owns:"∋",wedge:"∧",vee:"∨",lnot:"¬",
    bigcup:"⋃",bigcap:"⋂",setdiff:"∖",smallsetminus:"∖",complement:"∁",
    longleftarrow:"⟵",longleftrightarrow:"⟷",Longleftrightarrow:"⟺",Longrightarrow:"⟹",
    Longleftarrow:"⟸",impliedby:"⇐",updownarrow:"↕",nearrow:"↗",searrow:"↘",
    impliesarrow:"⇒",bot:"⊥",top:"⊤",triangleq:"≜",Box:"□",bigtriangleup:"△",
    lozenge:"◊",sphericalangle:"∢",arcmin:"′",arcsec:"″",lVert:"‖",rVert:"‖",
    lbrace:"{",rbrace:"}",lbrack:"[",rbrack:"]",vertbar:"|",midpoint:"·",
    flat:"♭",natural:"♮",sharp:"♯",aleph:"ℵ",imath:"ı",Re:"ℜ",Im:"ℑ",
    varkappa:"ϰ",varrho:"ϱ",varsigma:"ς",varpi:"ϖ",omicron:"ο",Upsilon:"Υ",
    iiiint:"⨌",iiint:"∭",oiint:"∯",vartriangle:"△",bigtriangledown:"▽",
    gets:"←",longmapsto:"⟼",dotsb:"⋯",dotsc:"…",enspace:" ",thinspace:" "
  });
  const own = (obj,k) => Object.prototype.hasOwnProperty.call(obj,k);
  const supSet="⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱˣʸᶻᵃᵇᶜᵐᵏᵖʳᵗ";
  const subSet="₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤₓ";
  const supMap = Object.fromEntries([...supSet].map((c,i)=>[c,"0123456789+−=()nnxyzabcmkprt"[i]]));
  supMap["ⁱ"]="i";
  const subMap = Object.fromEntries([...subSet].map((c,i)=>[c,"0123456789+−=()aehijklmnoprstux"[i]]));
  const OPEN = {"(":")","[":"]","{":"}"};
  const MAX_DEPTH=18;
  const vulgar={"½":"12","⅓":"13","⅔":"23","¼":"14","¾":"34","⅕":"15","⅖":"25","⅗":"35","⅘":"45","⅙":"16","⅚":"56","⅐":"17","⅛":"18","⅜":"38","⅝":"58","⅞":"78","⅑":"19","⅒":"110"};
  const rel={"<=":"≤",">=":"≥","!=":"≠","+/-":"±","-/+":"∓"};
  const escape=v=>escRaw(String(v));
  function prepare(source){
    let s=source;
    // When a legacy JSON form feed was trimmed before storage only "rac{a}{b}" remains.
    s=s.replace(/^rac(?=\{[^{}]+\}\{[^{}]+\})/,"\\frac");
    // Legacy questions sometimes describe the exact period in a note.
    // Only remove the note when the marked digits really are the decimal suffix.
    s=s.replace(/(\.[0-9०-९\u0305\u0304]+)[ \t]*[(（\[]\s*(?:(?:केवल|सिर्फ़?|मात्र|only)\s*)?(?:bar\s+(?:over|on)\s+)?([0-9०-९]+)\s*(?:(?:के\s*ऊपर|पर|पे|के\s*ऊपर\s*की)\s*(?:बार|बार्|रेखा|लाइन|विन्कुलम|bar|overline)(?:\s*है)?|(?:only\s+)?(?:bar|repeating)|only)?\s*[\])）]/gi,
      (whole,num,period)=>{
        if(!/(?:बार|रेखा|लाइन|विन्कुलम|bar|overline|repeating)/i.test(whole))return whole;
        const plain=num.replace(/[\u0305\u0304]/g,"");
        if(!plain.split(".")[1].endsWith(period))return whole;
        return plain.slice(0,-period.length)+"\\overline{"+period+"}";
      });
    s=s.replace(/(\\(?:bar|overline)\{([0-9०-९]+)\})[ \t]*[(（\[]\s*(?:(?:केवल|सिर्फ़?|मात्र)\s*)?\2\s*(?:पर|के\s*ऊपर)\s*(?:बार|रेखा|bar)(?:\s*है)?\s*[)）\]]/gi,"$1");
    s=s.replace(/(?:[0-9०-९a-zA-Z][\u0305\u0304])+/g,
      seq=>"\\overline{"+seq.replace(/[\u0305\u0304]/g,"")+"}");
    // JSON written with a single slash can decode \f, \b or \t as control characters.
    s=s.replace(/\u000crac(?=\s*\{)/g,"\\frac").replace(/\u0008ar(?=\s*\{)/g,"\\bar")
      .replace(/\t(heta|imes|riangle|frac|an|au)(?![A-Za-z])/g,(_,k)=>"\\"+"t"+k)
      .replace(/\\\\(?=(?:bar|overline|sqrt|[dt]?frac|pi|theta|times|div|pm|angle)(?![a-zA-Z]))/g,"\\");
    s=s.replace(/(^|[^a-zA-Z\\])(?:sqrt|SQRT|Sqrt)(?=\s*[(\[{])/g,"$1√")
      .replace(/(^|[^a-zA-Z\\])cbrt(?=\s*[({])/gi,"$1∛")
      .replace(/(^|[^a-zA-Z\\])(overline|bar)(?=\s*[(\{][0-9०-९A-Za-z]+[)}])/gi,(_,p,c)=>p+"\\"+c.toLowerCase())
      .replace(/\\(?:left|right|big|Big|bigg|Bigg|bigl|bigr|Bigl|Bigr)(?=\s*[()\[\]|.\\])/g,"")
      .replace(/\\(?:displaystyle|textstyle|scriptstyle|limits|nolimits)(?![A-Za-z])[ \t]*/g,"")
      .replace(/(^|[^\w\\])([td]?frac)(?=\{[^{}]+\}\{[^{}]+\})/g,"$1\\$2")
      .replace(/\\(bar|overline|vec|hat|dot|ddot|widehat|overrightarrow)(?![A-Za-z])\s*([0-9०-९a-zA-Zα-ωΑ-Ω])/g,"\\$1{$2}")
      .replace(/\\not\s*=/g,"≠")
      .replace(/\\not\s*\\in(?![a-z])/g,"∉")
      .replace(/\\not\s*\\subset(?![a-z])/g,"⊄")
      .replace(/\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]|\$\$([^$]+)\$\$/g,(_,a,b,c)=>a??b??c)
      .replace(/\$([^$\n]{1,1500})\$/g,(m,x)=>{
        if(x!==x.trim()||/^\d[\d,.]*\s+[a-zA-Zऀ-ॿ]/.test(x)||/[+\-*/]$/.test(x))return m;
        return /[\\^_=<>+*/√∛±π²³]|^[a-zA-Z0-9.,()° -]+$/.test(x)?x:m;
      });
    return s;
  }
  function frac(a,b){
    return '<span class="gs-frac"><span>'+a+'</span><span class="gs-slash">/</span><span>'+b+'</span></span>';
  }
  function radical(r,degree){
    return '<span class="gm-root">'+(degree?'<span class="gm-index">'+degree+'</span>':'')+
      '<span class="gm-surd">√</span><span class="gm-under">'+r+'</span></span>';
  }
  function render(value){
    const raw=String(value??"");
    if(!raw || raw.length>32000 || !/[\\^_/$√∛∜\u0305\u0304⁰-₿²³¹ᵃ-ᵿʳˣʸᶻ\u0008\u000c\t]|[¼½¾⅐-⅞⁄]|[<>!]=|(?:[td]?frac|^rac|sqrt|cbrt|bar|overline)\s*[({]|[.][0-9०-९]+[ \t]*[(（\[]/i.test(raw))return escape(raw);
    const s=prepare(raw);
    const pairs=new Map(),stack=[];
    for(let i=0;i<s.length;i++){
      const c=s[i];
      if(own(OPEN,c))stack.push(i);
      else if(stack.length && OPEN[s[stack[stack.length-1]]]===c)pairs.set(stack.pop(),i);
    }
    let budget=s.length*8+80;
    // Bounded recursive descent on source ranges. Every child is already escaped.
    const take=(rx,i,end)=>{
      rx.lastIndex=i;
      const match=rx.exec(s);
      return match && rx.lastIndex<=end?match[0]:"";
    };
    const spaces=(i,end)=>{while(i<end && (s[i]===" "||s[i]==="\t"))i++;return i};
    function group(i,end,depth){
      const j=pairs.get(i);
      if(j==null||j>=end||j===i+1)return null;
      const html=seq(i+1,j,depth+1);
      return {html,next:j+1,wrapped:s[i]+html+s[j]};
    }
    function script(i,end,depth){
      const c=s[i],isSup=own(supMap,c),isSub=own(subMap,c);
      if(isSup||isSub){
        let mapped="",j=i,map=isSup?supMap:subMap;
        while(j<end&&own(map,s[j]))mapped+=map[s[j++]];
        return {html:escape(mapped),next:j,tag:isSup?"sup":"sub"};
      }
      if(c!=="^"&&c!=="_")return null;
      let j=spaces(i+1,end);
      if(j>=end)return null;
      let a;
      if(s[j]==="{"||s[j]==="(")a=group(j,end,depth);
      else if(s[j]==="\\")a=command(j,end,depth+1);
      else {
        const m=take(/[+\-−]?(?:\d+(?:\.\d+)?|[A-Za-zα-ωΑ-Ω])/y,j,end);
        if(!m||/[A-Za-z]/.test(m)&&/[A-Za-z]/.test(s[j+m.length]||""))return null;
        a={html:escape(m),next:j+m.length};
      }
      return a?{html:a.html.replace(/^-(?=[0-9a-zA-Zα-ωΑ-Ω])/,"−"),next:a.next,tag:c==="^"?"sup":"sub"}:null;
    }
    function postfix(a,end,depth){
      if(!a)return null;
      let j=a.next;
      const first=script(j,end,depth);
      if(!first)return a;
      j=first.next;
      const second=script(j,end,depth);
      if(second && first.tag!==second.tag){
        const up=first.tag==="sup"?first:second,down=first.tag==="sub"?first:second;
        return {html:a.html+'<span class="gm-both"><sup>'+up.html+'</sup><sub>'+down.html+'</sub></span>',next:second.next};
      }
      const add=first.html==="°"&&first.tag==="sup"?"°":"<"+first.tag+">"+first.html+"</"+first.tag+">";
      return {html:a.html+add,next:j};
    }
    function root(i,end,depth,degree){
      let j=spaces(i,end);
      if(j>=end)return null;
      let a;
      if(s[j]==="("||s[j]==="{")a=group(j,end,depth);
      else if(s[j]==="[")a=group(j,end,depth);
      else {
        a=atom(j,end,depth+1,true);
        if(a)a=postfix(a,end,depth+1);
      }
      if(!a)return null;
      return {html:radical(a.html,degree),next:a.next};
    }
    function command(i,end,depth){
      if(depth>MAX_DEPTH)throw RangeError("depth");
      const name=take(/[A-Za-z]+/y,i+1,end);
      if(!name){
        const c=s[i+1];
        if(i+1<end && "{}%$#_&".includes(c))return {html:escape(c),next:i+2};
        if(i+1<end && ",;:! ".includes(c))return {html:c==="!"?"":" ",next:i+2};
        return null;
      }
      const stop=i+1+name.length;
      let j=spaces(stop,end);
      if(name==="begin"){
        const env=take(/\{(?:pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|matrix|cases)\}/y,j,end);
        if(!env)return null;
        const tail="\\end"+env,last=s.indexOf(tail,j+env.length);
        if(last<0||last+tail.length>end||s.slice(j+env.length,last).includes("\\begin"))return null;
        const kind=env.slice(1,-1);
        let row=[],rows=[],at=j+env.length;
        const split=/&|\\\\/g;
        split.lastIndex=at;
        while(at<=last){
          const sep=split.exec(s);
          const stop=sep&&sep.index<last?sep.index:last;
          if(rows.length>25||row.length>25)return null;
          row.push("<span>"+seq(at,stop,depth+1)+"</span>");
          if(stop===last||sep[0]!=="&"){rows.push("<span>"+row.join("")+"</span>");row=[]}
          if(stop===last)break;
          at=split.lastIndex;
        }
        const html='<span class="gm-grid gm-'+kind+'" style="--gm-rows:'+rows.length+'">'+rows.join("")+'</span>';
        return {html,next:last+tail.length};
      }
      if(own(symbols,name))return {html:escape(symbols[name]),next:stop};
      if(/^(?:sin|cos|tan|sec|csc|cosec|cot|arcsin|arccos|arctan|arccot|arcsec|arccsc|sinh|cosh|tanh|log|ln|lg|lim|exp|max|min|gcd|lcm|det|mod|bmod|arg|deg|Pr)$/.test(name))return {html:name==="bmod"?" mod ":name,next:stop};
      if(name==="sqrt"){
        let degree="";
        if(s[j]==="["){
          const deg=group(j,end,depth);
          if(!deg)return null;
          degree=deg.html;j=deg.next;
        }
        return root(j,end,depth+1,degree);
      }
      if(/^(?:[dt]?frac|binom)$/.test(name)){
        const arg=(k)=>{
          if(s[k]==="{")return group(k,end,depth);
          if(k<end && /[a-zA-Z0-9]/.test(s[k]))return {html:s[k],next:k+1};
          return null;
        };
        const a=arg(j),b=a&&arg(spaces(a.next,end));
        if(!b)return null;
        const html=name==="binom"?'<span class="gm-binom">'+frac(a.html,b.html)+'</span>':frac(a.html,b.html);
        return {html,next:b.next};
      }
      if(/^(?:overline|bar|vec|overrightarrow|overleftarrow|overleftrightarrow|widehat|hat|dot|ddot|tilde|widetilde|overparen|underline|text|mathrm|mathbf|mathit|operatorname|mathbb|boxed|textbf|rm|bf)$/.test(name)){
        const a=group(j,end,depth);
        if(!a)return null;
        let html=a.html;
        if(name==="bar"||name==="overline")html='<span class="gm-bar">'+html+'</span>';
        else if(name==="mathbb"){
          const sets={N:"ℕ",Z:"ℤ",Q:"ℚ",R:"ℝ",C:"ℂ",P:"ℙ"};
          if(own(sets,html))html=sets[html];
        }else if(name==="underline")html='<u>'+html+'</u>';
        else if(/^(?:vec|overrightarrow|overleftarrow|overleftrightarrow|hat|widehat|dot|ddot|tilde|widetilde|overparen)$/.test(name)){
          const accent=name==="dot"?"˙":name==="ddot"?"¨":name.includes("hat")?"ˆ":name.includes("tilde")?"~":name==="overparen"?"⌢":name==="overleftarrow"?"←":name==="overleftrightarrow"?"↔":"→";
          html='<span class="gm-accent"><span>'+accent+'</span>'+html+'</span>';
        }else if(name==="boxed")html='<span class="gm-box">'+html+'</span>';
        else if(/^(?:mathbf|textbf|bf)$/.test(name))html='<b>'+html+'</b>';
        else if(name==="mathit")html='<i>'+html+'</i>';
        return {html,next:a.next};
      }
      return null;
    }

    function atom(i,end,depth,inRoot=false){
      if(i>=end)return null;
      if(depth>MAX_DEPTH||--budget<0)throw RangeError("limit");
      const c=s[i];
      if(c==="\\")return command(i,end,depth);
      if(own(vulgar,c))return {html:frac(vulgar[c][0],vulgar[c].slice(1)),next:i+1};
      if(c==="√"||c==="∛"||c==="∜")return root(i+1,end,depth+1,c==="∛"?"3":c==="∜"?"4":"");
      if(own(supMap,c)){
        const idx=take(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+(?=√)/y,i,end);
        if(idx)return root(i+idx.length+1,end,depth+1,[...idx].map(ch=>supMap[ch]).join(""));
      }
      if(own(OPEN,c)){
        // Only strip delimiters when a group is a numerator or denominator.
        let j=pairs.get(i);
        if(j>=end||j==null||j<=i+1)return null;
        const body=group(i,end,depth);
        return {html:body.wrapped,inner:body.html,next:body.next};
      }
      const num=take(/(?:[0-9०-९]+(?:\.[0-9०-९]+)?|\.[0-9०-९]+)/y,i,end);
      if(num)return {html:num,next:i+num.length,number:true};
      if(/[A-Za-zα-ωΑ-Ωπ∞∑∫∏∆∠]/.test(c)){
        if(inRoot && /[A-Za-z]/.test(c)&&/[A-Za-z]/.test(s[i+1]||""))return null;
        return {html:c,next:i+1,letter:true};
      }
      return null;
    }
    function seq(start,end,depth){
      if(depth>MAX_DEPTH)throw RangeError("depth");
      const out=[];
      let i=start,from=start;
      function flush(to){if(from<to)out.push(escape(s.slice(from,to)))}
      while(i<end){
        if(--budget<0)throw RangeError("limit");
        const c=s[i];
        const protectedText=take(/(?:https?:\/\/|www\.)[^\s]+|(?:\d{1,4}[ \t]*\/[ \t]*){2,}\d{1,4}(?!\d)|\d{4}\/\d{2,4}(?!\d)|[A-Za-z][A-Za-z0-9]+_[A-Za-z0-9_]+(?!\^)/iy,i,end);
        if(protectedText&&!/^(?:log|[A-Z][A-Za-z])_\d/.test(protectedText)){i+=protectedText.length;continue}
        if("<>!+-".includes(c)){
          const op=take(/<=|>=|!=|\+\/-|-\/\+/y,i,end);
          if(op && /[0-9०-९a-zA-Zα-ωΑ-Ω)\]²³}]/.test(s.slice(Math.max(0,i-12),i).trimEnd().slice(-1)) &&
              /^[+\-−]?[0-9०-९a-zA-Zα-ωΑ-Ω(√{\\]/.test(s.slice(i+op.length,i+op.length+12).trimStart())){
            flush(i);out.push(rel[op]);i=from=i+op.length;continue;
          }
        }
        // Ordinary words are left untouched, including slash units such as km/h.
        const word=take(/[A-Za-z]{2,}/y,i,end);
        if(word){
          const base=postfix({html:word,next:i+word.length},end,depth);
          if(base.next===i+word.length){i=base.next;continue}
          flush(i);out.push(base.html);i=from=base.next;continue;
        }
        const a0=atom(i,end,depth);
        if(!a0){i++;continue}
        let a=postfix(a0,end,depth);
        let j=spaces(a.next,end);
        if(j<end && (s[j]==="/"||s[j]==="⁄") &&
           !/[a-zA-Z0-9./:]/.test(s[i-1]||"") && !/^\s*\/\s*$/.test(s.slice(Math.max(start,i-2),i))){
          const k=spaces(j+1,end);
          const b0=atom(k,end,depth);
          const b=b0&&postfix(b0,end,depth);
          if(b && !/[a-zA-Z0-9/]/.test(s[b.next]||"") &&
             !(b.letter&&a.letter&&/[A-Z]/.test(a.html+b.html)) &&
             !(a.letter&&b.letter&&/^(?:m\/s|g\/l|l\/s|w\/h|m\/h|w\/m)$/i.test(s.slice(i,b.next))) &&
             !(/^\d{1,2}\/\d{4}$/.test(s.slice(i,b.next)) && /(?:date|दिनांक|माह|month|वर्ष)\s*$/i.test(s.slice(0,i)))){
            a={html:frac(a.inner??a.html,b.inner??b.html),next:b.next};
          }
        }
        flush(i);
        out.push(a.html);i=from=a.next;
      }
      flush(end);return out.join("");
    }
    try{return seq(0,s.length,0)}catch(_){return escape(raw)}
  }
  return render;
})();
function gsMathText(value){return gsSchoolMath(value)}

// Keep a multi-line math block together before the app splits numbered prose.
function gsMathLines(value){
  const s=String(value??"");
  if(!s.includes("\n")||s.length>32000)return s;
  return s.replace(/\\begin\{(pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|matrix|cases)\}[\s\S]*?\\end\{\1\}|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$\$[^$]+\$\$/g,block=>block.replace(/[ \t]*\r?\n[ \t]*/g," "));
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
