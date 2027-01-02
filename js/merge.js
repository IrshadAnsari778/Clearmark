// Merge clips: plays each video in order, draws it to one canvas and records everything as a single file.
let clips=[],mgBusy=false,mgStash=null,mgLastBlob=null,mgLastJoins=[],mgLastKinds=[],mgAutoContinue=false;
// ----- undo and redo -----
let hist=[],redoS=[];
const snapH=label=>({label,list:[...clips],data:clips.map(c=>({c,cuts:c.cuts.map(x=>[...x]),fx:c.fx.map(x=>({...x}))}))});
function updHist(){
  document.querySelectorAll('#mgUndo,.edUndo').forEach(b=>{b.disabled=mgBusy||!hist.length;b.title=hist.length?'Undo: '+hist[hist.length-1].label:'Nothing to undo'});
  document.querySelectorAll('#mgRedo,.edRedo').forEach(b=>{b.disabled=mgBusy||!redoS.length;b.title=redoS.length?'Redo: '+redoS[redoS.length-1].label:'Nothing to redo'});
}
function pushH(label){hist.push(snapH(label));if(hist.length>100)hist.shift();redoS=[];updHist()}
function resetH(){hist=[];redoS=[];updHist()}
function applyH(sn){
  clips=sn.list.slice();
  sn.data.forEach(d=>{d.c.cuts=d.cuts.map(x=>[...x]);d.c.fx=d.fx.map(x=>({...x}));if(d.c.sel){d.c.sel.s=d.c.sel.e=null}});
  mgRender();
}
function undoH(){
  if(mgBusy||!hist.length)return;
  const sn=hist.pop();redoS.push(snapH(sn.label));applyH(sn);updHist();
  $('mgStatus').textContent='Undid: '+sn.label;
}
function redoH(){
  if(mgBusy||!redoS.length)return;
  const sn=redoS.pop();hist.push(snapH(sn.label));applyH(sn);updHist();
  $('mgStatus').textContent='Redid: '+sn.label;
}
const cutSupported=!!(window.VideoEncoder&&window.AudioEncoder&&window.VideoFrame&&window.AudioData&&window.OfflineAudioContext&&('requestVideoFrameCallback' in HTMLVideoElement.prototype));
const fmtT=s=>{s=Math.round(s);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

function setMode(m){
  if(busy||mgBusy)return;
  $('modeEdit').classList.toggle('on',m==='edit');$('modeMerge').classList.toggle('on',m==='merge');
  $('editMode').hidden=m!=='edit';$('mergeMode').hidden=m!=='merge';
}
$('modeEdit').onclick=()=>setMode('edit');$('modeMerge').onclick=()=>setMode('merge');

function clipMeta(f){
  return new Promise(res=>{
    const v=document.createElement('video'),url=URL.createObjectURL(f);
    v.preload='metadata';v.muted=true;v.src=url;
    v.onloadedmetadata=()=>res({file:f,url,dur:v.duration,w:v.videoWidth,h:v.videoHeight,cuts:[],fx:[],joins:[],jk:[],stage:'cut',cutTr:{t:'none',len:0.8},skip:true,pv:null,ed:null});
    v.onerror=()=>{$('mgStatus').textContent='“'+f.name+'” can’t be read by this browser, so it was skipped. Try an MP4 (H.264) or WebM file.';res(null)};
  });
}
async function mgAdd(files){
  const list=[...files].filter(f=>f.type.startsWith('video/'));
  if(!list.length){$('mgStatus').textContent='Choose video files.';return}
  const added=(await Promise.all(list.map(clipMeta))).filter(Boolean);
  if(added.length){pushH('Add clips');added.forEach(c=>clips.push(c))}
  mgRender();
}
// ----- cutting helpers -----
const fmtP=s=>{s=Math.max(0,s);const m=Math.floor(s/60);return m+':'+(s%60).toFixed(1).padStart(4,'0')};
function parseT(str){
  const p=String(str).trim().split(':').map(Number);
  if(!p.length||p.length>3||p.some(x=>!isFinite(x)||x<0))return null;
  return p.reduce((a,x)=>a*60+x,0);
}
function normCuts(c){ // clamp, sort and merge overlapping cuts
  const a=c.cuts.map(([s,e])=>[Math.max(0,s),Math.min(c.dur,e)]).filter(([s,e])=>e-s>=0.05).sort((x,y)=>x[0]-y[0]);
  const out=[];
  for(const r of a){const l=out[out.length-1];if(l&&r[0]<=l[1])l[1]=Math.max(l[1],r[1]);else out.push([r[0],r[1]])}
  return out;
}
const kept=c=>c.dur-normCuts(c).reduce((a,[s,e])=>a+e-s,0);
const hasCuts=()=>clips.some(c=>c.cuts.length>0||c.fx.length>0);
const canGo=()=>clips.length>=2||(clips.length===1&&hasCuts());

// ----- effects -----
const FXN={bw:'Black and white',sepia:'Sepia',blur:'Blur',bright:'Brighter',fadein:'Fade in',fadeout:'Fade out',zin:'Zoom in',zout:'Zoom out',tblack:'Fade through black',twhite:'Flash through white',tblur:'Blur transition',tzoom:'Zoom punch'};
const cutJoins=c=>normCuts(c).filter(([a,b])=>a>0.05&&b<c.dur-0.05); // cuts that leave picture on both sides
function cutW(c,t){ // 0..1: how strong the cut-point transition is at source time t (strongest right at the join)
  const half=c.cutTr.len/2;
  for(const[a,b]of cutJoins(c)){
    if(t>=a-half&&t<a)return(t-(a-half))/half;
    if(t>=b&&t<b+half)return 1-(t-b)/half;
  }
  return 0;
}
const insideCut=(c,s,e)=>normCuts(c).some(([a,b])=>s>=a-0.001&&e<=b+0.001);
function fxState(fx,t,W,c){ // what to apply at source time t; W is the picture width in pixels
  const f=[];let zoom=1,fade=0,white=0;
  const add=(type,a,p,w)=>{
    if(type==='bw')f.push('grayscale(1)');
    else if(type==='sepia')f.push('sepia(1)');
    else if(type==='blur')f.push('blur('+(a*0.003*W).toFixed(1)+'px)');
    else if(type==='bright')f.push('brightness('+(1+a*0.08).toFixed(2)+')');
    else if(type==='fadein')fade=Math.max(fade,1-p);
    else if(type==='fadeout')fade=Math.max(fade,p);
    else if(type==='zin')zoom*=1+a*0.06*p;
    else if(type==='zout')zoom*=1+a*0.06*(1-p);
    else if(type==='tblack')fade=Math.max(fade,w);
    else if(type==='twhite')white=Math.max(white,w);
    else if(type==='tblur'){if(w>0.01)f.push('blur('+(a*0.008*W*w).toFixed(1)+'px)')}
    else if(type==='tzoom')zoom*=1+a*0.06*w;
  };
  for(const x of fx){
    if(t<x.s||t>=x.e)continue;
    const p=(t-x.s)/(x.e-x.s);add(x.t,x.a,p,1-Math.abs(2*p-1));
  }
  if(c&&c.cutTr&&c.cutTr.t!=='none'){const w=cutW(c,t);if(w>0)add(c.cutTr.t,5,0.5,w)}
  return{filter:f.join(' ')||'none',zoom,fade,white};
}
function skipLoop(c){
  const tick=()=>{
    const pv=c.pv;if(!pv||pv.paused||pv.ended)return;
    if(c.tick)c.tick();
    const t=pv.currentTime;
    if(c.stopAt!=null&&t>=c.stopAt){pv.pause();c.stopAt=null;return}
    if(c.skip&&c.stopAt==null){const cut=normCuts(c).find(([s,e])=>t>=s&&t<e-0.02);if(cut)pv.currentTime=cut[1]}
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// ----- the cut editor (shown when there is one video: your merged video, or a single clip) -----
function buildEditor(c){
  c.sel={s:null,e:null};c.stopAt=null;
  const root=document.createElement('div');root.className='ed';
  root.innerHTML=
   '<div class="stages"><button class="stg" data-stage="cut">1 · Cut parts</button><button class="stg" data-stage="fx">2 · Effects and transitions</button><span class="sp"></span><button class="ub edUndo" disabled>↶ Undo</button><button class="ub edRedo" disabled>↷ Redo</button></div>'+
   '<ol class="how only-cut"><li><b>1</b><span>Play the video, or click on the bar below it, to find a part you want to remove.</span></li>'+
   '<li><b>2</b><span>Click <em>Start here</em> where it begins and <em>End here</em> where it ends. You can also drag the orange handles.</span></li>'+
   '<li><b>3</b><span>Click <em>Cut out this part</em>. Repeat for other parts, then click <em>Apply cuts and continue</em>. The parts are removed for good and the rest is joined together.</span></li></ol>'+
   '<ol class="how only-fx"><li><b>1</b><span>Add a transition exactly where two parts join (see the dashed marks on the bar), or pick any part with <em>Start here</em> and <em>End here</em>.</span></li>'+
   '<li><b>2</b><span>Choose an effect and click <em>Add effect to this part</em>.</span></li>'+
   '<li><b>3</b><span>Press Play to check it, then click <em>Create video</em> below to save.</span></li></ol>'+
   '<div class="vwrap"></div>'+
   '<div class="nudge"><button class="pp">▶ Play</button><button data-n="-1">−1 s</button><button data-n="-0.1">−0.1 s</button><button data-n="0.1">+0.1 s</button><button data-n="1">+1 s</button></div>'+
   '<div class="tlw"><div class="tl2"><div class="cutsl"></div><div class="jl"></div><div class="sel" hidden></div><i class="mk" hidden></i><i class="h hs" hidden></i><i class="h he" hidden></i><b class="ph"></b></div>'+
   '<div class="fxl" title="Effects"></div>'+
   '<div class="tlab"><span>0:00.0</span><span class="now"></span><span class="tot"></span></div>'+
   '<div class="legend"><span><i class="k a"></i>Part you are selecting</span><span><i class="k r"></i>Marked to cut</span><span><i class="k f"></i>Effect</span><span><i class="k j"></i>Where two parts join</span><span><i class="k p"></i>Where the video is now</span></div></div>'+
   '<div class="marks"><div class="mb"><button class="btn sec bS">Start here</button><input class="iS" placeholder="0:00.0" aria-label="Start of the part"></div>'+
   '<div class="mb"><button class="btn sec bE">End here</button><input class="iE" placeholder="0:00.0" aria-label="End of the part"></div>'+
   '<button class="btn sec bP">Preview this part</button></div>'+
   '<button class="btn cgo only-cut" disabled>Cut out this part</button>'+
   '<div class="fxrow only-fx"><label>Effect<select class="fxs"><option value="bw">Black and white</option><option value="sepia">Sepia (old film look)</option><option value="blur">Blur</option><option value="bright">Brighter</option><option value="fadein">Fade in (from black)</option><option value="fadeout">Fade out (to black)</option><option value="zin">Zoom in slowly</option><option value="zout">Zoom out slowly</option><optgroup label="Transitions (strongest in the middle of your selection)"><option value="tblack">Fade through black</option><option value="twhite">Flash through white</option><option value="tblur">Blur transition</option><option value="tzoom">Zoom punch</option></optgroup></select></label>'+
   '<label class="fxamt" hidden>Strength <b class="fxv">5</b><input type="range" class="fxa" min="1" max="10" value="5"></label>'+
   '<button class="btn sec fxgo" disabled>Add effect to this part</button></div>'+
   '<p class="tnote only-fx" hidden>A transition is strongest in the middle of your selection. To blend two parts, select a little before and a little after the spot where they meet.</p>'+
   '<div class="jnrow only-fx" hidden><h4>Add a transition where two parts join</h4><p class="hint">The dashed marks on the bar show where your clips join and where a part was cut out. Pick one and a style, and the transition is placed exactly around it.</p>'+
   '<div class="fxrow"><label>Where<select class="jsel"></select></label><label>Style<select class="jty"><option value="tblack">Fade through black</option><option value="twhite">Flash through white</option><option value="tblur">Blur</option><option value="tzoom">Zoom punch</option></select></label><label>Length<select class="jlen"><option value="0.4">Short (0.4 s)</option><option value="0.8" selected>Medium (0.8 s)</option><option value="1.5">Long (1.5 s)</option></select></label><button class="btn jgo">Add transition at this join</button></div></div>'+
   '<p class="msg" role="status"></p>'+
   '<label class="skip only-cut"><input type="checkbox" class="ck" checked> Skip marked parts while previewing</label>'+
   '<h4 class="only-cut">Parts you are cutting out</h4><ul class="cuts only-cut"></ul>'+
   '<button class="btn applybtn only-cut" disabled>Apply cuts and continue to effects</button>'+
   '<h4 class="only-fx">Effects you added</h4><ul class="fxlist only-fx"></ul><p class="sum"></p>';
  const q=x=>root.querySelector(x),sel=c.sel;
  const pct=t=>(100*t/c.dur)+'%',clamp=t=>Math.min(c.dur,Math.max(0,t));
  const pv=document.createElement('video');
  pv.playsInline=true;pv.preload='metadata';pv.className='edv';pv.src=c.url+'#t=0.1';
  pv.onplay=()=>{q('.pp').textContent='❚❚ Pause';skipLoop(c)};
  pv.onpause=()=>{q('.pp').textContent='▶ Play'};
  pv.onended=()=>{q('.pp').textContent='▶ Play'};
  pv.ontimeupdate=()=>tick();pv.onseeked=()=>update();
  pv.onclick=()=>q('.pp').click();
  c.pv=pv;q('.vwrap').appendChild(pv);

  // light update used while playing: playhead, time label and the effect preview
  function tick(){
    const t=pv.currentTime||0;
    q('.ph').style.left=pct(t);q('.now').textContent='Now: '+fmtP(t);
    const st=fxState(c.fx,t,pv.clientWidth||c.w,c);
    pv.style.filter=st.filter==='none'?'':st.filter;
    pv.style.transform=st.zoom!==1?'scale('+st.zoom+')':'';
    const dim=Math.min(1,Math.max(st.fade,st.white));
    pv.style.opacity=String(1-dim);q('.vwrap').style.background=st.white>st.fade?'#fff':'#000';
  }
  c.tick=tick;

  function update(){
    const cutsl=q('.cutsl');cutsl.innerHTML='';
    normCuts(c).forEach(([s,e])=>{const b=document.createElement('i');b.style.left=pct(s);b.style.width=(100*(e-s)/c.dur)+'%';cutsl.appendChild(b)});
    const fxl=q('.fxl');fxl.innerHTML='';
    c.fx.forEach(x=>{const b=document.createElement('i');b.style.left=pct(x.s);b.style.width=(100*(x.e-x.s)/c.dur)+'%';b.title=FXN[x.t];fxl.appendChild(b)});
    const jl=q('.jl');jl.innerHTML='';
    (c.joins||[]).forEach((t,i)=>{const b=document.createElement('i');b.style.left=pct(t);b.title='Clips '+(i+1)+' and '+(i+2)+' join here';jl.appendChild(b)});
    const hasS=sel.s!=null,hasE=sel.e!=null;
    const mk=q('.mk'),sl=q('.sel'),hs=q('.hs'),he=q('.he');
    mk.hidden=!(hasS&&!hasE);if(hasS)mk.style.left=pct(sel.s);
    sl.hidden=!(hasS&&hasE);if(hasS&&hasE){sl.style.left=pct(sel.s);sl.style.width=(100*(sel.e-sel.s)/c.dur)+'%'}
    hs.hidden=!(hasS&&hasE);he.hidden=!(hasS&&hasE);if(hasS)hs.style.left=pct(sel.s);if(hasE)he.style.left=pct(sel.e);
    q('.tot').textContent=fmtP(c.dur);tick();
    if(document.activeElement!==q('.iS'))q('.iS').value=hasS?fmtP(sel.s):'';
    if(document.activeElement!==q('.iE'))q('.iE').value=hasE?fmtP(sel.e):'';
    const ok=hasS&&hasE&&sel.e-sel.s>=0.05;
    const go=q('.cgo');go.disabled=!ok;go.textContent=ok?'Cut out this part ('+fmtP(sel.s)+' to '+fmtP(sel.e)+')':'Cut out this part';
    q('.fxgo').disabled=!(ok&&sel.e-sel.s>=0.1);q('.bP').disabled=!ok;
    const ul=q('.cuts');ul.innerHTML='';const nc=normCuts(c);
    q('.applybtn').disabled=!nc.length;
    if(!nc.length){const li=document.createElement('li');li.className='none';li.textContent='Nothing marked yet.';ul.appendChild(li)}
    nc.forEach(([s,e],j)=>{
      const li=document.createElement('li');
      const t=document.createElement('span');t.textContent=fmtP(s)+' to '+fmtP(e)+' ('+(e-s).toFixed(1)+' s)';
      const g=document.createElement('button');g.textContent='Go to it';g.dataset.act='jump';g.dataset.j=j;
      const b=document.createElement('button');b.textContent='Put back';b.dataset.act='back';b.dataset.j=j;
      const w=document.createElement('span');w.className='bt';w.append(g,b);li.append(t,w);ul.appendChild(li);
    });
    const fl=q('.fxlist');fl.innerHTML='';
    if(!c.fx.length){const li=document.createElement('li');li.className='none';li.textContent='No effects yet.';fl.appendChild(li)}
    c.fx.forEach((x,j)=>{
      const li=document.createElement('li');
      const t=document.createElement('span');t.textContent=FXN[x.t]+': '+fmtP(x.s)+' to '+fmtP(x.e)+(insideCut(c,x.s,x.e)?' (cut out, so not shown)':'');
      const g=document.createElement('button');g.textContent='Go to it';g.dataset.act='jump';g.dataset.j=j;
      const b=document.createElement('button');b.textContent='Remove';b.dataset.act='del';b.dataset.j=j;
      const w=document.createElement('span');w.className='bt';w.append(g,b);li.append(t,w);fl.appendChild(li);
    });
    const removed=nc.reduce((a,[s,e])=>a+e-s,0);
    q('.sum').textContent=(nc.length?'Final video: '+fmtP(c.dur-removed)+' long ('+fmtP(removed)+' removed from '+fmtP(c.dur)+').':'Final video: '+fmtP(c.dur)+'.')+(nc.length||c.fx.length?'':' Mark a start and an end above to cut or add an effect.');
  }
  const msg=t=>{q('.msg').textContent=t};
  const tl=q('.tl2');let drag=null;
  const tAt=e=>{const r=tl.getBoundingClientRect();return clamp(c.dur*(e.clientX-r.left)/r.width)};
  tl.onpointerdown=e=>{
    drag=e.target.classList.contains('hs')?'hs':e.target.classList.contains('he')?'he':'seek';
    tl.setPointerCapture(e.pointerId);
    if(drag==='seek')pv.currentTime=tAt(e);
  };
  tl.onpointermove=e=>{
    if(!drag)return;const t=tAt(e);
    if(drag==='seek')pv.currentTime=t;
    else if(drag==='hs')sel.s=Math.min(t,sel.e-0.05);
    else sel.e=Math.max(t,sel.s+0.05);
    update();
  };
  tl.onpointerup=()=>{drag=null};
  q('.pp').onclick=()=>{pv.paused?pv.play():pv.pause()};
  q('.bS').onclick=()=>{sel.s=pv.currentTime;if(sel.e!=null&&sel.e<=sel.s+0.05)sel.e=null;msg(sel.e==null?'Start marked. Now play or drag forward to where the part ends, then click “End here”.':'');update()};
  q('.bE').onclick=()=>{
    const t=pv.currentTime;
    if(sel.s==null){msg('Click “Start here” first, where the part begins.');return}
    if(t<=sel.s+0.05){msg('The end has to come after the start. Move the video forward first.');return}
    sel.e=t;msg('Selected. Now cut it out, or add an effect to it. You can drag the orange handles to adjust.');update();
  };
  const readT=(inp,key)=>{const v=parseT(inp.value);if(v!==null){sel[key]=clamp(v)}update()};
  q('.iS').onchange=e=>readT(e.target,'s');q('.iE').onchange=e=>readT(e.target,'e');
  q('.bP').onclick=()=>{c.stopAt=sel.e;pv.currentTime=sel.s;pv.play()};
  q('.cgo').onclick=()=>{
    if(sel.s==null||sel.e==null||sel.e-sel.s<0.05)return;
    pushH('Cut out '+fmtP(sel.s)+' to '+fmtP(sel.e));
    c.cuts=normCuts({dur:c.dur,cuts:[...c.cuts,[sel.s,sel.e]]});
    sel.s=sel.e=null;msg('Part removed. You can mark another part, or click “Create video” below to save.');mgRender();
  };
  const fxs=q('.fxs');
  fxs.onchange=()=>{q('.fxamt').hidden=!['blur','bright','zin','zout','tblur','tzoom'].includes(fxs.value);q('.tnote').hidden=!fxs.value.startsWith('t')};
  q('.fxa').oninput=e=>{q('.fxv').textContent=e.target.value};
  q('.fxgo').onclick=()=>{
    if(sel.s==null||sel.e==null||sel.e-sel.s<0.1)return;
    if(normCuts(c).length){msg('You have cuts that aren’t applied yet. Go to step 1 and click “Apply cuts and continue to effects” first.');return}
    if(insideCut(c,sel.s,sel.e)){msg('That part is already cut out, so an effect there would never show. Choose a part that stays in the video.');return}
    pushH('Add effect: '+FXN[fxs.value]);
    c.fx.push({t:fxs.value,s:sel.s,e:sel.e,a:+q('.fxa').value});c.fx.sort((x,y)=>x.s-y.s);
    sel.s=sel.e=null;msg('Effect added. Press Play to see it. Click “Create video” below to save.');mgRender();
  };
  q('.nudge').onclick=e=>{const b=e.target.closest('button[data-n]');if(b){pv.pause();pv.currentTime=clamp(pv.currentTime+parseFloat(b.dataset.n))}};
  q('.ck').onchange=e=>{c.skip=e.target.checked};
  q('.cuts').onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    const nc=normCuts(c),j=+b.dataset.j;
    if(b.dataset.act==='jump')pv.currentTime=Math.max(0,nc[j][0]-0.5);
    else{pushH('Put a cut back');nc.splice(j,1);c.cuts=nc;mgRender()}
  };
  q('.fxlist').onclick=e=>{
    const b=e.target.closest('button');if(!b)return;const j=+b.dataset.j;
    if(b.dataset.act==='jump')pv.currentTime=Math.max(0,c.fx[j].s-0.5);
    else{pushH('Remove effect');c.fx.splice(j,1);mgRender()}
  };
  if(c.joins&&c.joins.length){
    q('.jnrow').hidden=false;
    const js=q('.jsel');
    c.joins.forEach((t,i)=>{const o=document.createElement('option');o.value=i;o.textContent='Join '+(i+1)+' ('+((c.jk&&c.jk[i])==='cut'?'where a part was cut out':'where two clips meet')+', at '+fmtP(t)+')';js.appendChild(o)});
    js.onchange=()=>{pv.pause();pv.currentTime=Math.max(0,c.joins[+js.value]-0.6)};
    q('.jgo').onclick=()=>{
      if(normCuts(c).length){msg('You have cuts that aren’t applied yet. Go to step 1 and click “Apply cuts and continue to effects” first.');return}
      const k=+js.value,j=c.joins[k],len=+q('.jlen').value;
      if(insideCut(c,Math.max(0,j-len/2),Math.min(c.dur,j+len/2))){msg('That join is inside a part you cut out, so a transition there would never show.');return}
      pushH('Add transition: '+FXN[q('.jty').value]);
      c.fx.push({t:q('.jty').value,s:Math.max(0,j-len/2),e:Math.min(c.dur,j+len/2),a:5});
      c.fx.sort((x,y)=>x.s-y.s);
      msg('Transition added at join '+(k+1)+'. Press Play from a little before it to see it. Click “Create video” below to save.');
      pv.pause();pv.currentTime=Math.max(0,j-len/2-0.5);mgRender();
    };
  }
  function setStage(st){
    if(st==='fx'&&normCuts(c).length){c.stage='cut';msg('You have cuts that aren’t applied yet. Click “Apply cuts and continue to effects” first, so the effects line up with the shorter video.');return}
    c.stage=st;root.dataset.stage=st;
    root.querySelectorAll('.stg').forEach(b=>b.classList.toggle('on',b.dataset.stage===st));
    msg('');update();
  }
  root.querySelectorAll('.stg').forEach(b=>{b.onclick=()=>setStage(b.dataset.stage)});
  q('.edUndo').onclick=undoH;q('.edRedo').onclick=redoH;updHist();
  q('.applybtn').onclick=()=>{
    if(mgBusy||!normCuts(c).length)return;
    mgAutoContinue=true;$('mgGo').click();
  };
  setStage(c.stage||'cut');
  return{root,update};
}
function mgRender(){
  const ul=$('mgList');ul.innerHTML='';
  clips.forEach((c,i)=>{
    const li=document.createElement('li');li.className='clip';
    const mk=(t,a,dis,label)=>{const b=document.createElement('button');b.textContent=t;b.dataset.act=a;b.dataset.i=i;b.disabled=dis;b.setAttribute('aria-label',label);return b};
    const n=document.createElement('span');n.className='n';n.textContent=i+1;
    const nm=document.createElement('span');nm.className='nm';nm.textContent=c.file.name;
    const du=document.createElement('span');du.className='du';
    const nc=normCuts(c).length;
    du.textContent=fmtT(c.dur)+' · '+c.w+'×'+c.h+(nc?' · '+nc+(nc>1?' parts':' part')+' removed, '+fmtP(kept(c))+' kept':'')+(c.fx.length?' · '+c.fx.length+(c.fx.length>1?' effects':' effect'):'');
    li.append(n,nm,du,mk('↑','up',i===0,'Move up'),mk('↓','down',i===clips.length-1,'Move down'),mk('✕','del',false,'Remove'));
    ul.appendChild(li);
  });
  const solo=clips.length===1;
  clips.forEach(c=>{if((!solo||clips[0]!==c)&&c.pv)c.pv.pause()});
  $('cutCard').hidden=!solo;
  if(solo){
    const c=clips[0];
    if(!c.ed){const e=buildEditor(c);c.ed=e.root;c.upd=e.update}
    if($('cutBody').firstChild!==c.ed)$('cutBody').replaceChildren(c.ed);
    c.upd();
  }
  const total=clips.reduce((a,c)=>a+kept(c),0);
  $('mgTotal').textContent=clips.length?clips.length+(clips.length>1?' clips':' clip')+' · '+fmtT(total)+' in the final video':'';
  $('mgGo').disabled=mgBusy||!canGo();
  updHist();
}
$('mgList').onclick=e=>{
  const b=e.target.closest('button');if(!b||mgBusy||!b.dataset.act)return;
  const i=+b.dataset.i,a=b.dataset.act;
  pushH(a==='del'?'Remove clip':'Move clip');
  if(a==='del'){if(clips[i].pv)clips[i].pv.pause();clips.splice(i,1)}
  else{const j=a==='up'?i-1:i+1;[clips[i],clips[j]]=[clips[j],clips[i]]}
  mgRender();
};
$('mgFile').onchange=e=>{mgAdd(e.target.files);e.target.value=''};
const mgdz=$('mgDrop');
['dragenter','dragover'].forEach(t=>mgdz.addEventListener(t,e=>{e.preventDefault();mgdz.classList.add('over')}));
['dragleave','drop'].forEach(t=>mgdz.addEventListener(t,e=>{e.preventDefault();mgdz.classList.remove('over')}));
mgdz.addEventListener('drop',e=>mgAdd(e.dataTransfer.files));
$('mgClear').onclick=()=>{if(mgBusy)return;clips=[];resetH();mgStash=null;$('mgBack').hidden=true;$('mgResult').hidden=true;$('mgStatus').textContent='';mgRender()};

function outSize(){
  const m=$('mgSize').value;
  if(m==='1080p')return[1920,1080];if(m==='720p')return[1280,720];if(m==='vert')return[1080,1920];
  return[(clips[0].w&~1)||1280,(clips[0].h&~1)||720];
}
function drawFit(ctx,el,vw,vh,W,H,fit){
  const s=fit==='fill'?Math.max(W/vw,H/vh):Math.min(W/vw,H/vh),dw=vw*s,dh=vh*s;
  ctx.fillStyle='#000';ctx.fillRect(0,0,W,H);ctx.drawImage(el,(W-dw)/2,(H-dh)/2,dw,dh);
}
function pickMime(){
  return['video/mp4;codecs=avc1.640028,mp4a.40.2','video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4;codecs=avc1','video/mp4','video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'].find(m=>window.MediaRecorder&&MediaRecorder.isTypeSupported(m));
}
function mgBar(p){$('mgProg').hidden=false;$('mgProg').firstChild.style.width=(p*100)+'%'}

async function legacyMerge(){
  if(mgBusy||clips.length<2)return;
  mgBusy=true;$('mgGo').disabled=true;$('mgResult').hidden=true;
  let ac=null,rec=null;
  try{
    const[W,H]=outSize(),fit=$('mgFit').value;
    const off=(parseInt($('mgOff').value,10)||0)/1000; // positive = sound later, negative = sound earlier
    const adelay=Math.max(0,off),vdelay=Math.max(0,-off)*1000; // delay the sound, or (for negative values) the picture
    const c=document.createElement('canvas');c.width=W;c.height=H;
    const ctx=c.getContext('2d');
    const manual=typeof CanvasCaptureMediaStreamTrack!=='undefined'&&'requestFrame' in CanvasCaptureMediaStreamTrack.prototype;
    const stream=c.captureStream(manual?0:30),vt=stream.getVideoTracks()[0];
    ac=new(window.AudioContext||window.webkitAudioContext)();
    if(ac.state==='suspended')await ac.resume();
    const dest=ac.createMediaStreamDestination();
    dest.stream.getAudioTracks().forEach(t=>stream.addTrack(t));
    const mime=pickMime();
    if(!mime)throw new Error('this browser can’t record video. Try desktop Chrome or Edge.');
    rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:8e6});
    const chunks=[];rec.ondataavailable=e=>e.data.size&&chunks.push(e.data);
    const finished=new Promise(r=>rec.onstop=r);
    const prep=async i=>{
      const cl=clips[i],v=document.createElement('video');
      v.playsInline=true;v.preload='auto';v.src=cl.url;
      await new Promise((res,rej)=>{v.onloadeddata=res;v.onerror=()=>rej(new Error('“'+cl.file.name+'” couldn’t be played.'))});
      // Send this clip's own sound into the recording. The browser keeps it locked to the clip's picture,
      // so every clip stays in sync no matter how long it took to start.
      const ms=ac.createMediaElementSource(v);
      if(adelay>0){const d=ac.createDelay(3);d.delayTime.value=adelay;ms.connect(d);d.connect(dest)}else ms.connect(dest);
      return{v};
    };
    const paint=(el,sw,sh)=>{drawFit(ctx,el,sw,sh,W,H,fit);if(manual&&vt.requestFrame)vt.requestFrame()};
    const total=clips.reduce((a,x)=>a+x.dur,0);let done=0;
    let next=prep(0);
    rec.start();
    for(let i=0;i<clips.length;i++){
      const{v}=await next;
      next=i+1<clips.length?prep(i+1):null;if(next)next.catch(()=>{});
      await new Promise(res=>{
        const frame=()=>{
          if(vdelay)createImageBitmap(v).then(bm=>setTimeout(()=>{paint(bm,bm.width,bm.height);bm.close()},vdelay));
          else paint(v,v.videoWidth,v.videoHeight);
          const p=Math.min(1,(done+v.currentTime)/total);mgBar(p);
          $('mgStatus').textContent='Merging clip '+(i+1)+' of '+clips.length+'… '+Math.round(100*p)+'%. Keep this tab open.';
          if(v.ended)return;
          v.requestVideoFrameCallback?v.requestVideoFrameCallback(frame):requestAnimationFrame(frame);
        };
        v.onended=()=>res();
        v.play().then(frame);
      });
      if(vdelay)await sleep(vdelay+30);
      done+=clips[i].dur;
    }
    await sleep(250+adelay*1000);rec.stop();await finished;
    const type=mime.split(';')[0],isMp4=type==='video/mp4';mgLastJoins=[];mgLastKinds=[];mgLastBlob=new Blob(chunks,{type});const url=URL.createObjectURL(mgLastBlob);
    const pv=document.createElement('video');pv.src=url;pv.controls=true;pv.playsInline=true;
    $('mgOut').innerHTML='';$('mgOut').appendChild(pv);
    $('mgDl').href=url;$('mgDl').download='merged.'+(isMp4?'mp4':'webm');
    $('mgNote').textContent=isMp4?'Saved as MP4, which works in phone galleries, editors and YouTube.':'Your browser can only save WebM. Convert it to MP4 with HandBrake or FFmpeg for phones and YouTube.';
    $('mgCut').hidden=!cutSupported;$('mgResult').hidden=false;mgBar(1);$('mgStatus').textContent='Done.';
    $('mgResult').scrollIntoView({behavior:'smooth'});
  }catch(err){
    try{rec&&rec.state!=='inactive'&&rec.stop()}catch(_){}
    $('mgStatus').textContent='Something went wrong: '+err.message;
  }
  if(ac){try{ac.close()}catch(_){}}
  mgBusy=false;mgRender();
}

// ---------------------------------------------------------------------------------------------
// Exact merge (WebCodecs). Every picture and every block of sound gets an exact timestamp on one
// shared timeline, so sound and lips stay together however busy the computer is. If this browser
// can't do it, legacyMerge() above is used instead.
// ---------------------------------------------------------------------------------------------
async function exactMerge(){
  const cont=mgAutoContinue;mgAutoContinue=false;
  const[W,H]=outSize(),fit=$('mgFit').value,off=(parseInt($('mgOff').value,10)||0)/1000;
  const FPS=30,SR=48000,CH=2;
  if(!window.VideoEncoder||!window.AudioEncoder||!window.VideoFrame||!window.AudioData||!window.OfflineAudioContext||
     typeof Mp4Muxer==='undefined'||!('requestVideoFrameCallback' in HTMLVideoElement.prototype))return false;
  let vc=null,acfg=null;
  for(const[codec,mux]of[['avc1.640028','avc'],['avc1.4d0028','avc'],['avc1.42001f','avc'],['vp09.00.40.08','vp9']]){
    try{if((await VideoEncoder.isConfigSupported({codec,width:W,height:H,bitrate:8e6,framerate:FPS})).supported){vc={codec,mux};break}}catch(e){}
  }
  for(const[codec,mux]of[['mp4a.40.2','aac'],['opus','opus']]){
    try{if((await AudioEncoder.isConfigSupported({codec,sampleRate:SR,numberOfChannels:CH,bitrate:128000})).supported){acfg={codec,mux};break}}catch(e){}
  }
  if(!vc||!acfg)return false;

  mgBusy=true;$('mgGo').disabled=true;$('mgResult').hidden=true;
  let venc=null,aenc=null;
  try{
    // The plan: every part of every clip that is kept, in order. Cut-out parts simply never appear in it.
    const plan=[];
    clips.forEach((c,ci)=>{
      let t=0;const add=(s,e)=>{if(e-s>=0.04)plan.push({ci,s,e,last:e>=c.dur-0.04})};
      normCuts(c).forEach(([s,e])=>{add(t,s);t=e});add(t,c.dur);
    });
    if(!plan.length)throw new Error('everything was cut out, so there is nothing left to save.');
    const total=plan.reduce((a,q)=>a+q.e-q.s,0);
    const joinsNow=[],kindsNow=[];
    if(clips.length>1){let acc=0;clips.forEach((x,i)=>{acc+=kept(x);if(i<clips.length-1){joinsNow.push(acc);kindsNow.push('clip')}})}
    else{ // map the existing joins, and the new cut points, onto the shorter video
      const c0=clips[0],cuts=normCuts(c0);
      const shift=t=>t-cuts.reduce((a,[s,e])=>a+(e<=t?e-s:0),0);
      const pairs=[];
      (c0.joins||[]).forEach((t,i)=>{if(!cuts.some(([s,e])=>t>s&&t<e))pairs.push([shift(t),(c0.jk&&c0.jk[i])||'clip'])});
      cutJoins(c0).forEach(([a])=>pairs.push([shift(a),'cut']));
      pairs.sort((x,y)=>x[0]-y[0]);
      pairs.forEach(([t,k])=>{if(!joinsNow.length||t-joinsNow[joinsNow.length-1]>0.05){joinsNow.push(t);kindsNow.push(k)}else if(k==='cut')kindsNow[kindsNow.length-1]='cut'});
    }

    const target=new Mp4Muxer.ArrayBufferTarget();
    const muxer=new Mp4Muxer.Muxer({target,video:{codec:vc.mux,width:W,height:H},audio:{codec:acfg.mux,sampleRate:SR,numberOfChannels:CH},fastStart:'in-memory'});
    let encErr=null;
    venc=new VideoEncoder({output:(c,m)=>muxer.addVideoChunk(c,m),error:e=>{encErr=e}});
    venc.configure({codec:vc.codec,width:W,height:H,bitrate:8e6,framerate:FPS,latencyMode:'quality'});
    aenc=new AudioEncoder({output:(c,m)=>muxer.addAudioChunk(c,m),error:e=>{encErr=e}});
    aenc.configure({codec:acfg.codec,sampleRate:SR,numberOfChannels:CH,bitrate:128000});

    const cv=document.createElement('canvas');cv.width=W;cv.height=H;
    const ctx=cv.getContext('2d');ctx.fillStyle='#000';ctx.fillRect(0,0,W,H);
    const dctx=new OfflineAudioContext(CH,1,SR);

    // ---- sound: each kept part contributes exactly its own length, so the sound stays continuous ----
    let aPos=0;
    const pushAudio=async(L,R)=>{
      for(let i=0;i<L.length;i+=SR){
        const n=Math.min(SR,L.length-i),d=new Float32Array(n*2);
        d.set(L.subarray(i,i+n),0);d.set(R.subarray(i,i+n),n);
        const ad=new AudioData({format:'f32-planar',sampleRate:SR,numberOfFrames:n,numberOfChannels:2,timestamp:Math.round(aPos*1e6/SR),data:d});
        aenc.encode(ad);ad.close();aPos+=n;
        while(aenc.encodeQueueSize>8)await sleep(5);
      }
    };
    const shift=Math.round(off*SR); // positive: sound later. negative: sound earlier.
    if(shift>0)await pushAudio(new Float32Array(shift),new Float32Array(shift));
    let skip=shift<0?-shift:0;
    let aCi=-1,aL=null,aR=null;
    const loadAudio=async ci=>{
      if(aCi===ci)return;aCi=ci;aL=aR=null;
      try{const b=await dctx.decodeAudioData(await clips[ci].file.arrayBuffer());aL=b.getChannelData(0);aR=b.numberOfChannels>1?b.getChannelData(1):aL}catch(e){/* no sound: stay silent */}
    };
    const segAudio=async seg=>{
      const n=Math.round((seg.e-seg.s)*SR),st=Math.round(seg.s*SR),L=new Float32Array(n),R=new Float32Array(n);
      if(aL){const m=Math.max(0,Math.min(n,aL.length-st));if(m>0){L.set(aL.subarray(st,st+m));R.set(aR.subarray(st,st+m))}}
      for(const x of clips[seg.ci].fx){ // fade the sound together with the picture
        if(x.t!=='fadein'&&x.t!=='fadeout'&&x.t!=='tblack')continue;
        const j0=Math.max(0,Math.round((x.s-seg.s)*SR)),j1=Math.min(n,Math.round((x.e-seg.s)*SR));
        for(let j=j0;j<j1;j++){const p=(seg.s+j/SR-x.s)/(x.e-x.s),g=x.t==='fadein'?p:x.t==='tblack'?Math.abs(2*p-1):1-p;L[j]*=g;R[j]*=g}
      }
      const cc=clips[seg.ci];
      if(cc.cutTr.t==='tblack'){ // the sound dips with the picture at each cut point
        const half=cc.cutTr.len/2;
        for(const[ja,jb]of cutJoins(cc))for(const[r0,r1]of[[ja-half,ja],[jb,jb+half]]){
          const j0=Math.max(0,Math.round((r0-seg.s)*SR)),j1=Math.min(n,Math.round((r1-seg.s)*SR));
          for(let j=j0;j<j1;j++){const g=1-cutW(cc,seg.s+j/SR);L[j]*=g;R[j]*=g}
        }
      }
      let a=L,c=R;
      if(skip>0){const k=Math.min(skip,n);a=L.subarray(k);c=R.subarray(k);skip-=k}
      if(a.length)await pushAudio(a,c);
    };

    // ---- picture: frames are placed on an exact 30 fps grid by their real position in the clip ----
    let nextK=0,first=true;
    const emit=()=>{
      const vf=new VideoFrame(cv,{timestamp:Math.round(nextK*1e6/FPS),duration:Math.round(1e6/FPS)});
      venc.encode(vf,{keyFrame:nextK%60===0});vf.close();nextK++;
    };
    const paintFrame=(v,mt,cl)=>{
      const fxs=cl.fx,hasTr=cl.cutTr.t!=='none'&&cutJoins(cl).length>0;
      if(!fxs.length&&!hasTr){drawFit(ctx,v,v.videoWidth,v.videoHeight,W,H,fit);return}
      const st=fxState(fxs,mt,W,cl);
      ctx.save();
      if(st.filter!=='none'&&'filter' in ctx)ctx.filter=st.filter;
      if(st.zoom!==1){ctx.translate(W/2,H/2);ctx.scale(st.zoom,st.zoom);ctx.translate(-W/2,-H/2)}
      drawFit(ctx,v,v.videoWidth,v.videoHeight,W,H,fit);
      ctx.restore();
      for(const[al,col]of[[st.fade,'#000'],[st.white,'#fff']])if(al>0){ctx.save();ctx.globalAlpha=Math.min(1,al);ctx.fillStyle=col;ctx.fillRect(0,0,W,H);ctx.restore()}
    };
    const vids={};
    const getVid=ci=>vids[ci]||(vids[ci]=(async()=>{
      const cl=clips[ci],v=document.createElement('video');
      v.muted=true;v.playsInline=true;v.preload='auto';v.src=cl.url;
      await new Promise((res,rej)=>{v.onloadeddata=res;v.onerror=()=>rej(new Error('“'+cl.file.name+'” couldn’t be played.'))});
      return v;
    })());
    let g0=0;
    for(let p=0;p<plan.length;p++){
      const seg=plan[p];
      const v=await getVid(seg.ci);
      const nx=plan.slice(p+1).find(q=>q.ci!==seg.ci);if(nx)getVid(nx.ci).catch(()=>{});
      $('mgStatus').textContent='Preparing part '+(p+1)+' of '+plan.length+'…';
      await loadAudio(seg.ci);await segAudio(seg);
      if(Math.abs(v.currentTime-seg.s)>0.001)await new Promise(r=>{v.onseeked=()=>{v.onseeked=null;r()};v.currentTime=seg.s});
      await new Promise((res,rej)=>{
        let chain=Promise.resolve(),over=false;
        const end=()=>{if(over)return;over=true;v.pause();v.onended=null;sleep(40).then(()=>chain).then(()=>res())};
        const handle=async meta=>{
          if(over)return;
          if(encErr)throw encErr;
          const mt=meta.mediaTime;
          if(mt<seg.s-0.002)return;
          if(!seg.last&&mt>=seg.e-0.001){end();return}   // reached the start of a cut: stop this part
          const g=g0+(mt-seg.s);let k=Math.round(g*FPS);
          if(first)k=0;
          if(k<nextK)return;                              // extra frame for this slot: drop it
          if(first){first=false;nextK=k}
          while(nextK<k)emit();                           // hold the previous picture for any skipped slots
          paintFrame(v,mt,clips[seg.ci]);
          emit();
          const pr=Math.min(1,g/total);mgBar(pr);
          $('mgStatus').textContent='Creating video… part '+(p+1)+' of '+plan.length+', '+Math.round(100*pr)+'%. Keep this tab open.';
          if(venc.encodeQueueSize>6){v.pause();while(venc.encodeQueueSize>2)await sleep(5);if(!v.ended&&!over)await v.play()}
        };
        const loop=(now,meta)=>{if(over)return;chain=chain.then(()=>handle(meta)).catch(rej);v.requestVideoFrameCallback(loop)};
        v.onended=()=>end();
        v.requestVideoFrameCallback(loop);
        v.play().catch(rej);
      });
      g0+=seg.e-seg.s;
      if(!plan.slice(p+1).some(q=>q.ci===seg.ci)){v.removeAttribute('src');v.load();delete vids[seg.ci]}
    }
    const lastK=Math.round(total*FPS);
    while(nextK<lastK)emit();                             // hold the last picture to the exact end
    await venc.flush();await aenc.flush();
    if(encErr)throw encErr;
    muxer.finalize();
    mgLastJoins=joinsNow;mgLastKinds=kindsNow;mgLastBlob=new Blob([target.buffer],{type:'video/mp4'});const url=URL.createObjectURL(mgLastBlob);
    const pv=document.createElement('video');pv.src=url;pv.controls=true;pv.playsInline=true;
    $('mgOut').innerHTML='';$('mgOut').appendChild(pv);
    $('mgDl').href=url;$('mgDl').download='merged.mp4';
    $('mgNote').textContent='Saved as MP4 with exact timing for sound and picture.'+(vc.mux==='vp9'||acfg.mux==='opus'?' This browser used a newer codec, so very old players may not open it.':'');
    $('mgCut').hidden=!cutSupported;$('mgResult').hidden=false;mgBar(1);$('mgStatus').textContent='Done.';
    $('mgResult').scrollIntoView({behavior:'smooth'});
    if(cont)await loadIntoEditor('fx','Cuts applied. The removed parts are gone and the rest is joined together. You can download this cut version from the box below, or carry on and add effects.',true);
  }catch(err){
    $('mgStatus').textContent='Something went wrong: '+(err&&err.message||err);
  }
  try{venc&&venc.state!=='closed'&&venc.close()}catch(_){}
  try{aenc&&aenc.state!=='closed'&&aenc.close()}catch(_){}
  mgBusy=false;mgRender();
  return true;
}
$('mgGo').onclick=async()=>{
  if(mgBusy||!canGo())return;
  if(await exactMerge())return;
  if(hasCuts()){$('mgStatus').textContent='Cutting parts and adding effects need desktop Chrome or Edge. Remove them to merge in this browser.';return}
  await legacyMerge();
};

// ----- cut parts out of the finished video -----
async function loadIntoEditor(stage,text,keepResult){
  if(!mgLastBlob)return;
  const f=new File([mgLastBlob],'merged.'+(mgLastBlob.type==='video/mp4'?'mp4':'webm'),{type:mgLastBlob.type});
  const c=await clipMeta(f);if(!c)return;
  c.joins=mgLastJoins.slice();c.jk=mgLastKinds.slice();c.stage=stage;
  if(!mgStash)mgStash=clips;          // keep the original clips so you can go back to them
  clips=[c];resetH();
  $('mgSize').value='first';$('mgFit').value='fit';$('mgOff').value=0;
  if(!keepResult)$('mgResult').hidden=true;
  $('mgBack').hidden=false;$('mgProg').hidden=true;
  mgRender();
  $('mgStatus').textContent=text;
  $('cutCard').scrollIntoView({behavior:'smooth'});
}
$('mgCut').onclick=()=>{if(!mgBusy)loadIntoEditor('cut','Your video is in the editor. Step 1 is for cutting parts out. If you only want effects, open step 2.')};
$('mgBack').onclick=()=>{
  if(mgBusy||!mgStash)return;
  clips=mgStash;mgStash=null;resetH();
  $('mgBack').hidden=true;$('mgResult').hidden=true;$('mgStatus').textContent='';
  mgRender();
};

// header buttons and keyboard shortcuts (Ctrl or Cmd + Z, and Ctrl + Y or Ctrl/Cmd + Shift + Z)
$('mgUndo').onclick=undoH;$('mgRedo').onclick=redoH;
document.addEventListener('keydown',e=>{
  if($('mergeMode').hidden)return;
  const t=e.target.tagName;if(t==='INPUT'||t==='TEXTAREA'||t==='SELECT')return;
  if(!(e.ctrlKey||e.metaKey))return;
  const k=e.key.toLowerCase();
  if(k==='z'&&!e.shiftKey){e.preventDefault();undoH()}
  else if(k==='y'||(k==='z'&&e.shiftKey)){e.preventDefault();redoH()}
});
