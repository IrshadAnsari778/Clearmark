// Image and video processing. Uses fill() from inpaint.js.
async function doImage(){
  const c=document.createElement('canvas');c.width=W;c.height=H;
  const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(media,0,0);
  fill(ctx,rects);
  const orig=document.createElement('canvas');orig.width=W;orig.height=H;orig.getContext('2d').drawImage(base,0,0);
  c.className='top';
  const ba=document.createElement('div');ba.className='ba';ba.style.setProperty('--p','50%');
  ba.append(orig,c);
  ba.insertAdjacentHTML('beforeend','<span class="tag l">Original</span><span class="tag r">Cleaned</span><div class="line"></div><input type="range" min="0" max="100" value="50" aria-label="Drag to compare original and cleaned">');
  ba.querySelector('input').oninput=e=>ba.style.setProperty('--p',e.target.value+'%');
  const blob=await new Promise(r=>c.toBlob(r,'image/png'));
  show(ba,URL.createObjectURL(blob),'cleaned.png','Drag the slider to compare. Saved as PNG.');
}
async function doVideo(){
  const v=media,c=document.createElement('canvas');c.width=W;c.height=H;
  const ctx=c.getContext('2d',{willReadFrequently:true});
  const stream=c.captureStream(30);
  v.muted=false;v.volume=1;
  try{v.captureStream().getAudioTracks().forEach(t=>stream.addTrack(t))}catch(e){}
  // Prefer MP4 (H.264 + AAC) because phones, editors and YouTube all accept it. Fall back to WebM.
  const mime=['video/mp4;codecs=avc1.640028,mp4a.40.2','video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4;codecs=avc1','video/mp4','video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'].find(m=>window.MediaRecorder&&MediaRecorder.isTypeSupported(m));
  if(!mime)throw new Error('this browser can’t record video. Try desktop Chrome, Edge or Firefox.');
  const rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:8e6});
  const chunks=[];rec.ondataavailable=e=>e.data.size&&chunks.push(e.data);
  const finished=new Promise(r=>rec.onstop=r);
  if(v.currentTime>0){await new Promise(r=>{v.onseeked=r;v.currentTime=0})}
  const frame=()=>{
    ctx.drawImage(v,0,0);fill(ctx,rects);
    const p=v.currentTime/v.duration;setBar(p);
    $('status').textContent='Processing video… '+Math.round(100*p)+'%. Keep this tab open.';
    if(v.ended)return;
    v.requestVideoFrameCallback?v.requestVideoFrameCallback(frame):requestAnimationFrame(frame);
  };
  v.onended=()=>{setTimeout(()=>rec.stop(),150)};
  rec.start();await v.play();frame();
  await finished;v.muted=true;
  const type=mime.split(';')[0],url=URL.createObjectURL(new Blob(chunks,{type}));
  const pv=document.createElement('video');pv.src=url;pv.controls=true;pv.playsInline=true;
  const isMp4=type==='video/mp4';
  show(pv,url,'cleaned.'+(isMp4?'mp4':'webm'),isMp4?'Saved as MP4, which works in phone galleries, editors and YouTube.':'Your browser can only save WebM. Phone galleries and YouTube may not open it, so convert it to MP4 with HandBrake or FFmpeg. Desktop Chrome or Edge can save MP4 directly.');
}
