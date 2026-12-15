// "Add my watermark": text or logo with font, colour, size, opacity, rotation and position.
const wm={type:'text',text:'© Your name',font:'Arial, Helvetica, sans-serif',size:5,color:'#ffffff',opacity:60,rot:0,x:1,y:1,bold:false,shadow:true,img:null};
const PRESETS={br:[1,1],bl:[0,1],tr:[1,0],tl:[0,0],c:[.5,.5]};

function wmActive(){return $('wmOn').checked&&(wm.type==='image'?!!wm.img:wm.text.trim()!=='')}

// Draws the watermark onto ctx (a w x h canvas). Used by the preview and the final output.
function drawWatermark(ctx,w,h){
  if(!wmActive())return;
  const px=Math.max(8,w*wm.size/100),rad=wm.rot*Math.PI/180;
  ctx.save();
  let bw,bh;
  if(wm.type==='image'){bw=w*wm.size/100;bh=bw*wm.img.naturalHeight/wm.img.naturalWidth}
  else{ctx.font=(wm.bold?'700 ':'')+px+'px '+wm.font;bw=ctx.measureText(wm.text).width;bh=px*1.2}
  const ew=Math.abs(bw*Math.cos(rad))+Math.abs(bh*Math.sin(rad)),eh=Math.abs(bw*Math.sin(rad))+Math.abs(bh*Math.cos(rad));
  const m=w*.02;
  const cx=Math.max(ew/2+m,Math.min(w-ew/2-m,wm.x*w)),cy=Math.max(eh/2+m,Math.min(h-eh/2-m,wm.y*h));
  ctx.globalAlpha=wm.opacity/100;
  ctx.translate(cx,cy);ctx.rotate(rad);
  if(wm.shadow){ctx.shadowColor='rgba(0,0,0,.45)';ctx.shadowBlur=px*.12;ctx.shadowOffsetY=px*.04}
  if(wm.type==='image')ctx.drawImage(wm.img,-bw/2,-bh/2,bw,bh);
  else{ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=wm.color;ctx.fillText(wm.text,0,0)}
  ctx.restore();
}

function setTab(t){
  tab=t;
  $('tabRem').classList.toggle('on',t==='rem');$('tabAdd').classList.toggle('on',t==='add');
  $('addPanel').hidden=t!=='add';$('undo').hidden=$('clear').hidden=t==='add';
  view.style.cursor=t==='add'?'move':'crosshair';
  if(t==='add'&&!wmTouched)$('wmOn').checked=true;
  $('status').textContent=t==='add'
    ?'Drag on the preview to place your watermark. Process file applies it, along with any removal boxes you drew.'
    :'Click and drag on the preview to draw a box over each watermark. Keep the box tight for the cleanest result.';
  syncWm();
}
let wmTouched=false;
function syncWm(){
  wm.type=$('wmType').value;wm.text=$('wmText').value;wm.font=$('wmFont').value;wm.color=$('wmColor').value;
  wm.size=+$('wmSize').value;wm.opacity=+$('wmOp').value;wm.rot=+$('wmRot').value;
  wm.bold=$('wmBold').checked;wm.shadow=$('wmShadow').checked;
  $('vSize').textContent=wm.size+'%';$('vOp').textContent=wm.opacity+'%';$('vRot').textContent=wm.rot+'°';
  document.querySelectorAll('.wt').forEach(e=>e.hidden=wm.type!=='text');
  document.querySelectorAll('.wi').forEach(e=>e.hidden=wm.type!=='image');
  if(media)draw();
}
['wmOn','wmType','wmText','wmFont','wmColor','wmSize','wmOp','wmRot','wmBold','wmShadow'].forEach(id=>
  $(id).addEventListener('input',()=>{if(id==='wmOn')wmTouched=true;syncWm()}));
$('wmType').addEventListener('change',()=>{$('wmSize').value=$('wmType').value==='image'?20:5;syncWm()});
$('wmPos').onchange=e=>{const p=PRESETS[e.target.value];if(p){wm.x=p[0];wm.y=p[1];draw()}};
$('tabRem').onclick=()=>setTab('rem');$('tabAdd').onclick=()=>setTab('add');

$('wmLogo').onchange=e=>{
  const f=e.target.files[0];if(!f)return;
  const im=new Image();im.onload=()=>{wm.img=im;syncWm()};im.onerror=()=>{$('status').textContent='That logo couldn’t be opened. Try a PNG.'};
  im.src=URL.createObjectURL(f);
};
$('wmFontFile').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;
  try{
    const name='UserFont'+Date.now(),ff=new FontFace(name,await f.arrayBuffer());
    await ff.load();document.fonts.add(ff);
    const o=document.createElement('option');o.value="'"+name+"', sans-serif";o.textContent=f.name+' (yours)';
    $('wmFont').appendChild(o);$('wmFont').value=o.value;syncWm();
  }catch(err){$('status').textContent='That font file couldn’t be loaded. Try a .ttf, .otf or .woff2 file.'}
};
