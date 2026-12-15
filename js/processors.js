// Image and video processing. Uses fill() from inpaint.js.
async function doImage(){
  const c=document.createElement('canvas');c.width=W;c.height=H;
  const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(media,0,0);
  fill(ctx,rects);drawWatermark(ctx,W,H);
  const orig=document.createElement('canvas');orig.width=W;orig.height=H;orig.getContext('2d').drawImage(base,0,0);
  c.className='top';
  const ba=document.createElement('div');ba.className='ba';ba.style.setProperty('--p','50%');
  ba.append(orig,c);
  ba.insertAdjacentHTML('beforeend','<span class="tag l">Original</span><span class="tag r">Cleaned</span><div class="line"></div><input type="range" min="0" max="100" value="50" aria-label="Drag to compare original and cleaned">');
  ba.querySelector('input').oninput=e=>ba.style.setProperty('--p',e.target.value+'%');
  const blob=await new Promise(r=>c.toBlob(r,'image/png'));
  show(ba,URL.createObjectURL(blob),'output.png','Drag the slider to compare. Saved as PNG.');
}
async function doVideo(){
  const v=media,c=document.createElement('canvas');c.width=W;c.height=H;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  // Push one frame per processed frame, so picture timing follows the real playback position.
  const manual=typeof CanvasCaptureMediaStreamTrack!=='undefined'&&'requestFrame' in CanvasCaptureMediaStreamTrack.prototype;
  const stream=c.captureStream(manual?0:30);
  const vt=stream.getVideoTracks()[0];
  const off=(parseInt($('aoff').value,10)||0)/1000; // positive = audio later, negative = audio earlier
  // Decode the original audio and start it at an exact moment (the first drawn frame).
  // This avoids the delay that capturing audio from a playing video element adds.
  let ac=null,asrc=null;
  try{
    ac=new(window.AudioContext||window.webkitAudioContext)();
    if(ac.state==='suspended')await ac.resume();
    const buf=await ac.decodeAudioData(await curFile.arrayBuffer());
    const dest=ac.createMediaStreamDestination();
    asrc=ac.createBufferSource();asrc.buffer=buf;asrc.connect(dest);
    dest.stream.getAudioTracks().forEach(t=>stream.addTrack(t));
    v.muted=true;
  }catch(e){
    if(ac){try{ac.close()}catch(_){}}
    ac=null;asrc=null;v.muted=false;v.volume=1;
    try{v.captureStream().getAudioTracks().forEach(t=>stream.addTrack(t))}catch(_){}
  }
  // Prefer MP4 (H.264 + AAC) because phones, editors and YouTube all accept it. Fall back to WebM.
  const mime=['video/mp4;codecs=avc1.640028,mp4a.40.2','video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4;codecs=avc1','video/mp4','video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'].find(m=>window.MediaRecorder&&MediaRecorder.isTypeSupported(m));
  if(!mime)throw new Error('this browser can’t record video. Try desktop Chrome, Edge or Firefox.');
  const rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:8e6});
  const chunks=[];rec.ondataavailable=e=>e.data.size&&chunks.push(e.data);
  const finished=new Promise(r=>rec.onstop=r);
  if(v.currentTime>0){await new Promise(r=>{v.onseeked=r;v.currentTime=0})}
  let audioStarted=false;
  const startAudio=()=>{if(asrc&&!audioStarted){audioStarted=true;asrc.start(ac.currentTime+Math.max(0,off))}};
  const frame=()=>{
    ctx.drawImage(v,0,0);fill(ctx,rects);drawWatermark(ctx,W,H);
    if(manual&&vt.requestFrame)vt.requestFrame();
    startAudio();
    const p=v.currentTime/v.duration;setBar(p);
    $('status').textContent='Processing video… '+Math.round(100*p)+'%. Keep this tab open.';
    if(v.ended)return;
    v.requestVideoFrameCallback?v.requestVideoFrameCallback(frame):requestAnimationFrame(frame);
  };
  v.onended=()=>{try{asrc&&asrc.stop()}catch(_){};setTimeout(()=>rec.stop(),150)};
  rec.start();
  if(asrc&&off<0){ // audio earlier: start the sound first, then the picture
    audioStarted=true;asrc.start();
    await new Promise(r=>setTimeout(r,-off*1000));
  }
  await v.play();frame();
  await finished;v.muted=true;
  if(ac){try{ac.close()}catch(_){}}
  const type=mime.split(';')[0],url=URL.createObjectURL(new Blob(chunks,{type}));
  const pv=document.createElement('video');pv.src=url;pv.controls=true;pv.playsInline=true;
  const isMp4=type==='video/mp4';
  show(pv,url,'output.'+(isMp4?'mp4':'webm'),isMp4?'Saved as MP4, which works in phone galleries, editors and YouTube.':'Your browser can only save WebM. Phone galleries and YouTube may not open it, so convert it to MP4 with HandBrake or FFmpeg. Desktop Chrome or Edge can save MP4 directly.');
}
