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
function drawFit(ctx,v,W,H,fit){
  const vw=v.videoWidth,vh=v.videoHeight,s=fit==='fill'?Math.max(W/vw,H/vh):Math.min(W/vw,H/vh),dw=vw*s,dh=vh*s;
  ctx.fillStyle='#000';ctx.fillRect(0,0,W,H);ctx.drawImage(v,(W-dw)/2,(H-dh)/2,dw,dh);
}
function pickMime(){
  return['video/mp4;codecs=avc1.640028,mp4a.40.2','video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4;codecs=avc1','video/mp4','video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'].find(m=>window.MediaRecorder&&MediaRecorder.isTypeSupported(m));
}
function mgBar(p){$('mgProg').hidden=false;$('mgProg').firstChild.style.width=(p*100)+'%'}

$('mgGo').onclick=async()=>{
  if(mgBusy||clips.length<2)return;
  mgBusy=true;$('mgGo').disabled=true;$('mgResult').hidden=true;
  let ac=null,rec=null;
  try{
    const[W,H]=outSize(),fit=$('mgFit').value;
    const off=(parseInt($('mgOff').value,10)||0)/1000; // positive = sound later, negative = sound earlier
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
    const dec=async f=>{try{return await ac.decodeAudioData(await f.arrayBuffer())}catch(e){return null}};
    const prep=async i=>{
      const cl=clips[i],v=document.createElement('video');
      v.muted=true;v.playsInline=true;v.preload='auto';v.src=cl.url;
      await new Promise((res,rej)=>{v.onloadeddata=res;v.onerror=()=>rej(new Error('“'+cl.file.name+'” couldn’t be played.'))});
      return{v,buf:await dec(cl.file)};
    };
    const total=clips.reduce((a,x)=>a+x.dur,0);let done=0;
    let next=prep(0);
    rec.start();
    for(let i=0;i<clips.length;i++){
      const{v,buf}=await next;
      next=i+1<clips.length?prep(i+1):null;if(next)next.catch(()=>{});
      let src=null;
      await new Promise(res=>{
        let started=false;
        const frame=(now,meta)=>{
          drawFit(ctx,v,W,H,fit);if(manual&&vt.requestFrame)vt.requestFrame();
          if(!started){
            started=true;
            if(buf){
              // Start the sound at the exact point of the picture that is on screen, so play-start lag doesn't push them apart.
              const mt=meta&&meta.mediaTime!=null?meta.mediaTime:v.currentTime;
              const from=Math.min(Math.max(0,mt+Math.max(0,-off)),Math.max(0,buf.duration-.01));
              src=ac.createBufferSource();src.buffer=buf;src.connect(dest);
              src.start(ac.currentTime+Math.max(0,off),from);
            }
          }
          const p=(done+v.currentTime)/total;mgBar(Math.min(1,p));
          $('mgStatus').textContent='Merging clip '+(i+1)+' of '+clips.length+'… '+Math.round(100*Math.min(1,p))+'%. Keep this tab open.';
          if(v.ended)return;
          v.requestVideoFrameCallback?v.requestVideoFrameCallback(frame):requestAnimationFrame(frame);
        };
        v.onended=()=>{try{src&&src.stop()}catch(_){}res()};
        v.play().then(frame);
      });
      done+=clips[i].dur;
    }
    await sleep(250);rec.stop();await finished;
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
};
