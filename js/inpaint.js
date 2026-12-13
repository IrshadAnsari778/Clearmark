// Inpainting: fills a selected box from the pixels around it.
// Distance-weighted blend of the four edges.
function fill(ctx,rs){
  for(const r of rs){
    const rx=Math.max(1,Math.floor(r[0])-1),ry=Math.max(1,Math.floor(r[1])-1);
    const rw=Math.min(W-1,Math.ceil(r[0]+r[2])+1)-rx,rh=Math.min(H-1,Math.ceil(r[1]+r[3])+1)-ry;
    if(rw<1||rh<1)continue;
    const bx=rx-1,by=ry-1,bw=rw+2,bh=rh+2;
    const id=ctx.getImageData(bx,by,bw,bh),d=id.data;
    const P=(x,y)=>(y*bw+x)*4;
    for(let y=1;y<=rh;y++)for(let x=1;x<=rw;x++){
      const s=[[P(0,y),x],[P(bw-1,y),bw-1-x],[P(x,0),y],[P(x,bh-1),bh-1-y]];
      let R=0,G=0,B=0,T=0;
      for(const[p,dist]of s){const w=1/(dist*dist);R+=d[p]*w;G+=d[p+1]*w;B+=d[p+2]*w;T+=w}
      const o=P(x,y);d[o]=R/T;d[o+1]=G/T;d[o+2]=B/T;d[o+3]=255;
    }
    ctx.putImageData(id,bx,by);
  }
}
