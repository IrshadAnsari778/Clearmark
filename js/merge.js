// Merge clips: plays each video in order, draws it to one canvas and records everything as a single file.
let clips=[],mgBusy=false;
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
    v.onloadedmetadata=()=>res({file:f,url,dur:v.duration,w:v.videoWidth,h:v.videoHeight});
    v.onerror=()=>{$('mgStatus').textContent='“'+f.name+'” can’t be read by this browser, so it was skipped. Try an MP4 (H.264) or WebM file.';res(null)};
  });
}
async function mgAdd(files){
  const list=[...files].filter(f=>f.type.startsWith('video/'));
  if(!list.length){$('mgStatus').textContent='Choose video files.';return}
  (await Promise.all(list.map(clipMeta))).filter(Boolean).forEach(c=>clips.push(c));
  mgRender();
}
function mgRender(){
  const ul=$('mgList');ul.innerHTML='';
  clips.forEach((c,i)=>{
    const li=document.createElement('li');li.className='clip';
    const mk=(t,a,dis,label)=>{const b=document.createElement('button');b.textContent=t;b.dataset.act=a;b.dataset.i=i;b.disabled=dis;b.setAttribute('aria-label',label);return b};
    const n=document.createElement('span');n.className='n';n.textContent=i+1;
    const nm=document.createElement('span');nm.className='nm';nm.textContent=c.file.name;
    const du=document.createElement('span');du.className='du';du.textContent=fmtT(c.dur)+' · '+c.w+'×'+c.h;
    li.append(n,nm,du,mk('↑','up',i===0,'Move up'),mk('↓','down',i===clips.length-1,'Move down'),mk('✕','del',false,'Remove'));
    ul.appendChild(li);
  });
  const total=clips.reduce((a,c)=>a+c.dur,0);
  $('mgTotal').textContent=clips.length?clips.length+(clips.length>1?' clips':' clip')+' · '+fmtT(total)+' in total':'';
  $('mgGo').disabled=mgBusy||clips.length<2;
}
$('mgList').onclick=e=>{
  const b=e.target.closest('button');if(!b||mgBusy)return;
  const i=+b.dataset.i,a=b.dataset.act;
  if(a==='del')clips.splice(i,1);
  else{const j=a==='up'?i-1:i+1;[clips[i],clips[j]]=[clips[j],clips[i]]}
  mgRender();
};
$('mgFile').onchange=e=>{mgAdd(e.target.files);e.target.value=''};
const mgdz=$('mgDrop');
['dragenter','dragover'].forEach(t=>mgdz.addEventListener(t,e=>{e.preventDefault();mgdz.classList.add('over')}));
['dragleave','drop'].forEach(t=>mgdz.addEventListener(t,e=>{e.preventDefault();mgdz.classList.remove('over')}));
mgdz.addEventListener('drop',e=>mgAdd(e.dataTransfer.files));
$('mgClear').onclick=()=>{if(mgBusy)return;clips=[];$('mgResult').hidden=true;$('mgStatus').textContent='';mgRender()};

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
    const type=mime.split(';')[0],isMp4=type==='video/mp4',url=URL.createObjectURL(new Blob(chunks,{type}));
    const pv=document.createElement('video');pv.src=url;pv.controls=true;pv.playsInline=true;
    $('mgOut').innerHTML='';$('mgOut').appendChild(pv);
    $('mgDl').href=url;$('mgDl').download='merged.'+(isMp4?'mp4':'webm');
    $('mgNote').textContent=isMp4?'Saved as MP4, which works in phone galleries, editors and YouTube.':'Your browser can only save WebM. Convert it to MP4 with HandBrake or FFmpeg for phones and YouTube.';
    $('mgResult').hidden=false;mgBar(1);$('mgStatus').textContent='Done.';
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
    const total=clips.reduce((a,x)=>a+x.dur,0);

    // ---- sound: each clip contributes exactly its own length, so the sound stays continuous ----
    let aPos=0; // samples already sent to the audio encoder
    const pushAudio=async(L,R)=>{
      const CH_SZ=SR; // one second per block
      for(let i=0;i<L.length;i+=CH_SZ){
        const n=Math.min(CH_SZ,L.length-i),d=new Float32Array(n*2);
        d.set(L.subarray(i,i+n),0);d.set(R.subarray(i,i+n),n);
        const ad=new AudioData({format:'f32-planar',sampleRate:SR,numberOfFrames:n,numberOfChannels:2,timestamp:Math.round(aPos*1e6/SR),data:d});
        aenc.encode(ad);ad.close();aPos+=n;
        while(aenc.encodeQueueSize>8)await sleep(5);
      }
    };
    const shift=Math.round(off*SR); // positive: sound later. negative: sound earlier.
    if(shift>0)await pushAudio(new Float32Array(shift),new Float32Array(shift));
    let skip=shift<0?-shift:0;
    const clipAudio=async(i)=>{
      const n=Math.round(clips[i].dur*SR),L=new Float32Array(n),R=new Float32Array(n);
      try{
        const b=await dctx.decodeAudioData(await clips[i].file.arrayBuffer());
        const m=Math.min(n,b.length),l=b.getChannelData(0),r=b.numberOfChannels>1?b.getChannelData(1):l;
        L.set(l.subarray(0,m));R.set(r.subarray(0,m));
      }catch(e){/* no sound in this clip: keep silence */}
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
    const loadClip=async i=>{
      const cl=clips[i],v=document.createElement('video');
      v.muted=true;v.playsInline=true;v.preload='auto';v.src=cl.url;
      await new Promise((res,rej)=>{v.onloadeddata=res;v.onerror=()=>rej(new Error('“'+cl.file.name+'” couldn’t be played.'))});
      return v;
    };
    let g0=0,nextV=loadClip(0);
    for(let i=0;i<clips.length;i++){
      const v=await nextV;
      nextV=i+1<clips.length?loadClip(i+1):null;if(nextV)nextV.catch(()=>{});
      $('mgStatus').textContent='Preparing clip '+(i+1)+' of '+clips.length+'…';
      await clipAudio(i);
      await new Promise((res,rej)=>{
        let chain=Promise.resolve();
        const handle=async meta=>{
          if(encErr)throw encErr;
          const g=g0+meta.mediaTime;let k=Math.round(g*FPS);
          if(first)k=0;
          if(k<nextK)return;                       // extra frame for this slot: drop it
          if(first){first=false;nextK=k}
          while(nextK<k)emit();                    // hold the previous picture for any skipped slots
          drawFit(ctx,v,v.videoWidth,v.videoHeight,W,H,fit);
          emit();
          const p=Math.min(1,g/total);mgBar(p);
          $('mgStatus').textContent='Merging clip '+(i+1)+' of '+clips.length+'… '+Math.round(100*p)+'%. Keep this tab open.';
          if(venc.encodeQueueSize>6){v.pause();while(venc.encodeQueueSize>2)await sleep(5);if(!v.ended)await v.play()}
        };
        const loop=(now,meta)=>{chain=chain.then(()=>handle(meta)).catch(rej);if(!v.ended)v.requestVideoFrameCallback(loop)};
        v.onended=async()=>{await sleep(80);await chain;res()};
        v.requestVideoFrameCallback(loop);
        v.play().catch(rej);
      });
      g0+=clips[i].dur;
    }
    const lastK=Math.round(total*FPS);
    while(nextK<lastK)emit();                      // hold the last picture to the exact end
    await venc.flush();await aenc.flush();
    if(encErr)throw encErr;
    muxer.finalize();
    const url=URL.createObjectURL(new Blob([target.buffer],{type:'video/mp4'}));
    const pv=document.createElement('video');pv.src=url;pv.controls=true;pv.playsInline=true;
    $('mgOut').innerHTML='';$('mgOut').appendChild(pv);
    $('mgDl').href=url;$('mgDl').download='merged.mp4';
    $('mgNote').textContent='Saved as MP4 with exact timing for sound and picture.'+(vc.mux==='vp9'||acfg.mux==='opus'?' This browser used a newer codec, so very old players may not open it.':'');
    $('mgResult').hidden=false;mgBar(1);$('mgStatus').textContent='Done.';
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
  if(mgBusy||clips.length<2)return;
  if(!(await exactMerge()))await legacyMerge();
};
