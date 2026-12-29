// Merge clips: plays each video in order, draws it to one canvas and records everything as a single file.
let clips=[],mgBusy=false,mgStash=null,mgLastBlob=null;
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
    v.onloadedmetadata=()=>res({file:f,url,dur:v.duration,w:v.videoWidth,h:v.videoHeight,cuts:[],ds:'',de:'',open:false,skip:true,pv:null});
    v.onerror=()=>{$('mgStatus').textContent='“'+f.name+'” can’t be read by this browser, so it was skipped. Try an MP4 (H.264) or WebM file.';res(null)};
  });
}
async function mgAdd(files){
  const list=[...files].filter(f=>f.type.startsWith('video/'));
  if(!list.length){$('mgStatus').textContent='Choose video files.';return}
  (await Promise.all(list.map(clipMeta))).filter(Boolean).forEach(c=>clips.push(c));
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
const hasCuts=()=>clips.some(c=>c.cuts.length>0);
const canGo=()=>clips.length>=2||(clips.length===1&&hasCuts());

function skipLoop(c){
  const tick=()=>{
    const pv=c.pv;if(!pv||pv.paused||pv.ended||!c.skip)return;
    const cut=normCuts(c).find(([s,e])=>pv.currentTime>=s&&pv.currentTime<e-0.02);
    if(cut)pv.currentTime=cut[1];
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
function cutPanel(c,i){
  const d=document.createElement('div');d.className='cutp';
  if(!c.pv){
    const pv=document.createElement('video');
    pv.controls=true;pv.playsInline=true;pv.preload='metadata';pv.src=c.url+'#t=0.1';
    pv.onplay=()=>skipLoop(c);
    pv.ontimeupdate=()=>{if(c.ph)c.ph.style.left=(100*pv.currentTime/c.dur)+'%'};
    c.pv=pv;
  }
  d.appendChild(c.pv);
  const tl=document.createElement('div');tl.className='tl';tl.title='Click to jump';
  normCuts(c).forEach(([s,e])=>{const b=document.createElement('i');b.style.left=(100*s/c.dur)+'%';b.style.width=(100*(e-s)/c.dur)+'%';tl.appendChild(b)});
  const ph=document.createElement('b');ph.className='ph';ph.style.left=(100*c.pv.currentTime/c.dur)+'%';tl.appendChild(ph);c.ph=ph;
  tl.onclick=e=>{const r=tl.getBoundingClientRect();c.pv.currentTime=c.dur*(e.clientX-r.left)/r.width};
  d.appendChild(tl);
  const row=document.createElement('div');row.className='cutrow';
  row.innerHTML='<button data-act="setS" data-i="'+i+'">Set start here</button><input data-f="ds" data-i="'+i+'" placeholder="start, e.g. 0:05.5" aria-label="Cut start">'+
    '<button data-act="setE" data-i="'+i+'">Set end here</button><input data-f="de" data-i="'+i+'" placeholder="end, e.g. 0:09" aria-label="Cut end">'+
    '<button class="go" data-act="addcut" data-i="'+i+'">Cut out this part</button>';
  row.querySelector('[data-f=ds]').value=c.ds;row.querySelector('[data-f=de]').value=c.de;
  d.appendChild(row);
  const sk=document.createElement('label');sk.className='skip';
  sk.innerHTML='<input type="checkbox" data-skip="1" data-i="'+i+'"> Skip the cut parts while previewing';
  sk.firstChild.checked=c.skip;d.appendChild(sk);
  const ul=document.createElement('ul');ul.className='cuts';
  normCuts(c).forEach(([s,e],j)=>{
    const li=document.createElement('li');
    const t=document.createElement('span');t.textContent='Removed '+fmtP(s)+' to '+fmtP(e)+' ('+(e-s).toFixed(1)+' s)';
    const b=document.createElement('button');b.textContent='Put back';b.dataset.act='delcut';b.dataset.i=i;b.dataset.j=j;
    li.append(t,b);ul.appendChild(li);
  });
  d.appendChild(ul);
  return d;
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
    du.textContent=fmtT(c.dur)+' · '+c.w+'×'+c.h+(nc?' · '+nc+(nc>1?' cuts':' cut')+', '+fmtP(kept(c))+' kept':'');
    const solo=clips.length===1;
    li.append(n,nm,du);
    if(solo)li.append(mk(c.open?'Close':'Cut parts','open',false,'Cut parts out of this video'));
    li.append(mk('↑','up',i===0,'Move up'),mk('↓','down',i===clips.length-1,'Move down'),mk('✕','del',false,'Remove'));
    if(c.open&&solo)li.appendChild(cutPanel(c,i));
    ul.appendChild(li);
  });
  const total=clips.reduce((a,c)=>a+kept(c),0);
  $('mgTotal').textContent=clips.length?clips.length+(clips.length>1?' clips':' clip')+' · '+fmtT(total)+' in the final video':'';
  $('mgGo').disabled=mgBusy||!canGo();
}
$('mgList').onclick=e=>{
  const b=e.target.closest('button');if(!b||mgBusy||!b.dataset.act)return;
  const i=+b.dataset.i,a=b.dataset.act,c=clips[i];
  if(a==='del'){if(c.pv)c.pv.pause();clips.splice(i,1)}
  else if(a==='up'||a==='down'){const j=a==='up'?i-1:i+1;[clips[i],clips[j]]=[clips[j],clips[i]]}
  else if(a==='open'){c.open=!c.open;if(!c.open&&c.pv)c.pv.pause()}
  else if(a==='setS'){c.ds=fmtP(c.pv.currentTime)}
  else if(a==='setE'){c.de=fmtP(c.pv.currentTime)}
  else if(a==='delcut'){const nc=normCuts(c);nc.splice(+b.dataset.j,1);c.cuts=nc}
  else if(a==='addcut'){
    const s0=parseT(c.ds),e0=parseT(c.de);
    if(s0===null||e0===null||e0-s0<0.05){$('mgStatus').textContent='Enter a start and an end for the part to remove. The end must be after the start. Times look like 5.5, 0:05.5 or 1:02.';return}
    c.cuts=normCuts({dur:c.dur,cuts:[...c.cuts,[s0,Math.min(e0,c.dur)]]});c.ds='';c.de='';$('mgStatus').textContent='';
  }
  mgRender();
};
$('mgList').addEventListener('input',e=>{
  const t=e.target,c=clips[+t.dataset.i];if(!c)return;
  if(t.dataset.f)c[t.dataset.f]=t.value;
  else if(t.dataset.skip)c.skip=t.checked;
});
$('mgFile').onchange=e=>{mgAdd(e.target.files);e.target.value=''};
const mgdz=$('mgDrop');
['dragenter','dragover'].forEach(t=>mgdz.addEventListener(t,e=>{e.preventDefault();mgdz.classList.add('over')}));
['dragleave','drop'].forEach(t=>mgdz.addEventListener(t,e=>{e.preventDefault();mgdz.classList.remove('over')}));
mgdz.addEventListener('drop',e=>mgAdd(e.dataTransfer.files));
$('mgClear').onclick=()=>{if(mgBusy)return;clips=[];mgStash=null;$('mgBack').hidden=true;$('mgResult').hidden=true;$('mgStatus').textContent='';mgRender()};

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
    const type=mime.split(';')[0],isMp4=type==='video/mp4';mgLastBlob=new Blob(chunks,{type});const url=URL.createObjectURL(mgLastBlob);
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
          drawFit(ctx,v,v.videoWidth,v.videoHeight,W,H,fit);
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
    mgLastBlob=new Blob([target.buffer],{type:'video/mp4'});const url=URL.createObjectURL(mgLastBlob);
    const pv=document.createElement('video');pv.src=url;pv.controls=true;pv.playsInline=true;
    $('mgOut').innerHTML='';$('mgOut').appendChild(pv);
    $('mgDl').href=url;$('mgDl').download='merged.mp4';
    $('mgNote').textContent='Saved as MP4 with exact timing for sound and picture.'+(vc.mux==='vp9'||acfg.mux==='opus'?' This browser used a newer codec, so very old players may not open it.':'');
    $('mgCut').hidden=!cutSupported;$('mgResult').hidden=false;mgBar(1);$('mgStatus').textContent='Done.';
    $('mgResult').scrollIntoView({behavior:'smooth'});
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
  if(hasCuts()){$('mgStatus').textContent='Cutting parts out needs desktop Chrome or Edge. Remove the cuts to merge in this browser.';return}
  await legacyMerge();
};

// ----- cut parts out of the finished video -----
$('mgCut').onclick=async()=>{
  if(mgBusy||!mgLastBlob)return;
  const f=new File([mgLastBlob],'merged.'+(mgLastBlob.type==='video/mp4'?'mp4':'webm'),{type:mgLastBlob.type});
  const c=await clipMeta(f);if(!c)return;
  if(!mgStash)mgStash=clips;          // keep the original clips so you can go back to them
  c.open=true;clips=[c];
  $('mgSize').value='first';$('mgFit').value='fit';$('mgOff').value=0;
  $('mgResult').hidden=true;$('mgBack').hidden=false;$('mgProg').hidden=true;
  mgRender();
  $('mgStatus').textContent='Your merged video is loaded below. Cut out the parts you don’t want, then click Create video. The original clips are kept, and “Back to my clips” returns to them.';
  $('mgList').scrollIntoView({behavior:'smooth'});
};
$('mgBack').onclick=()=>{
  if(mgBusy||!mgStash)return;
  clips=mgStash;mgStash=null;
  $('mgBack').hidden=true;$('mgResult').hidden=true;$('mgStatus').textContent='';
  mgRender();
};
