// UI state, file loading, selection boxes and step navigation.
const $=id=>document.getElementById(id);
const view=$('view'),vctx=view.getContext('2d');
const base=document.createElement('canvas'),bctx=base.getContext('2d');
let W=0,H=0,rects=[],cur=null,media=null,mode=null,busy=false,start=null,curFile=null,tab='rem',dragWm=false;

function setStep(n){
  document.querySelectorAll('.step').forEach((s,i)=>{s.classList.toggle('on',i===n);s.classList.toggle('done',i<n)});
  $('s-drop').hidden=n!==0;$('s-edit').hidden=n!==1;$('s-res').hidden=n!==2;
}
function load(f){
  if(!f)return;
  curFile=f;
  $('err').textContent='';rects=[];cur=null;media=null;
  $('fname').textContent=f.name;
  const url=URL.createObjectURL(f);
  if(f.type.startsWith('video/')){
    mode='video';
    const v=document.createElement('video');
    v.muted=true;v.playsInline=true;v.preload='auto';v.src=url;
    let ready=false;
    v.onloadedmetadata=()=>{v.currentTime=Math.min(0.5,(v.duration||1)/2)};
    v.onseeked=()=>{if(ready)return;ready=true;media=v;init(v.videoWidth,v.videoHeight,v)};
    v.onerror=()=>{$('err').textContent='This browser can’t read that video. Try an MP4 (H.264) or WebM file.'};
  }else if(f.type.startsWith('image/')){
    mode='image';
    const im=new Image();
    im.onload=()=>{media=im;init(im.naturalWidth,im.naturalHeight,im)};
    im.onerror=()=>{$('err').textContent='That image couldn’t be opened. Try a JPG or PNG.'};
    im.src=url;
  }else $('err').textContent='Choose an image or a video file.';
}
$('file').onchange=e=>load(e.target.files[0]);
const dz=$('drop');
['dragenter','dragover'].forEach(t=>dz.addEventListener(t,e=>{e.preventDefault();dz.classList.add('over')}));
['dragleave','drop'].forEach(t=>dz.addEventListener(t,e=>{e.preventDefault();dz.classList.remove('over')}));
dz.addEventListener('drop',e=>load(e.dataTransfer.files[0]));

function init(w,h,src){
  W=w;H=h;base.width=view.width=w;base.height=view.height=h;
  bctx.drawImage(src,0,0);
  $('advbox').hidden=mode!=='video';
  $('dims').textContent=w+' × '+h+' px · '+(mode==='video'?'video':'image');
  $('prog').hidden=true;
  $('status').textContent='Click and drag on the preview to draw a box over each watermark. Keep the box tight for the cleanest result.';
  setStep(1);draw();
}
function canProcess(){return rects.length>0||wmActive()}
function draw(){
  vctx.drawImage(base,0,0);
  if(tab==='add')drawWatermark(vctx,W,H);
  else{
    vctx.lineWidth=Math.max(2,W/320);vctx.strokeStyle='#ffb020';vctx.fillStyle='rgba(255,176,32,.22)';
    vctx.setLineDash([Math.max(8,W/80),Math.max(5,W/130)]);
    for(const r of cur?[...rects,cur]:rects){vctx.fillRect(...r);vctx.strokeRect(...r)}
  }
  const n=rects.length,rt=n+(n>1?' areas':' area');
  $('count').textContent=tab==='add'?(wmActive()?'Watermark on':'Watermark off')+(n?' · '+rt+' to remove':''):(n?rt+' selected':'No area selected')+(wmActive()?' · watermark on':'');
  $('go').disabled=busy||!canProcess();
}
function pos(e){const r=view.getBoundingClientRect();return[(e.clientX-r.left)*W/r.width,(e.clientY-r.top)*H/r.height]}
function moveWm(e){const[x,y]=pos(e);wm.x=Math.min(1,Math.max(0,x/W));wm.y=Math.min(1,Math.max(0,y/H));$('wmPos').value='custom';draw()}
view.onpointerdown=e=>{if(busy)return;view.setPointerCapture(e.pointerId);if(tab==='add'){dragWm=true;moveWm(e);return}start=pos(e)};
view.onpointermove=e=>{if(dragWm){moveWm(e);return}if(!start)return;const[x,y]=pos(e);cur=[Math.min(start[0],x),Math.min(start[1],y),Math.abs(x-start[0]),Math.abs(y-start[1])];draw()};
view.onpointerup=()=>{if(dragWm){dragWm=false;return}if(cur&&cur[2]>4&&cur[3]>4)rects.push(cur);cur=null;start=null;draw()};
$('undo').onclick=()=>{if(!busy){rects.pop();draw()}};
$('clear').onclick=()=>{if(!busy){rects=[];draw()}};
$('again').onclick=()=>{if(busy)return;$('file').value='';setStep(0)};
$('back').onclick=()=>{setStep(1);draw()};

function setBar(p){$('prog').hidden=false;$('prog').firstChild.style.width=(p*100)+'%'}
function show(el,url,name,note){
  $('out').innerHTML='';$('out').appendChild(el);
  $('dl').href=url;$('dl').download=name;$('rnote').textContent=note;
  setStep(2);window.scrollTo({top:0,behavior:'smooth'});
}
$('go').onclick=async()=>{
  if(busy||!media||!canProcess())return;
  busy=true;draw();
  try{mode==='image'?await doImage():await doVideo()}
  catch(err){$('status').textContent='Something went wrong: '+err.message}
  busy=false;draw();
};
