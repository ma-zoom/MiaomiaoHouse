const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
export function petMenuPosition(anchor,size,viewport,margin=10,obstacles=[]){
  const width=Math.min(size.width,Math.max(1,viewport.width-2*margin)),height=Math.min(size.height,Math.max(1,viewport.height-2*margin)),gap=10;
  let x,y,side;
  if(viewport.width-anchor.right-margin>=width+gap){side="right";x=anchor.right+gap;y=anchor.top-8;}
  else if(anchor.left-margin>=width+gap){side="left";x=anchor.left-width-gap;y=anchor.top-8;}
  else{const below=viewport.height-anchor.bottom-margin,above=anchor.top-margin;side=below>=height+gap||below>=above?"below":"above";x=(anchor.left+anchor.right-width)/2;y=side==="below"?anchor.bottom+gap:anchor.top-height-gap;}
  x=clamp(x,margin,Math.max(margin,viewport.width-width-margin));y=clamp(y,margin,Math.max(margin,viewport.height-height-margin));
  let blocked=false;
  const blockers=obstacles.filter(r=>r&&[r.left,r.top,r.right,r.bottom].every(Number.isFinite)&&r.right>r.left&&r.bottom>r.top);
  if(blockers.length){
    const overlap=(p,r)=>Math.max(0,Math.min(p.x+width,r.right+gap)-Math.max(p.x,r.left-gap))*Math.max(0,Math.min(p.y+height,r.bottom+gap)-Math.max(p.y,r.top-gap));
    const candidate=(x,y,side)=>({x:clamp(x,margin,Math.max(margin,viewport.width-width-margin)),y:clamp(y,margin,Math.max(margin,viewport.height-height-margin)),side});
    const candidates=[{x,y,side},candidate(anchor.right+gap,anchor.top-8,"right"),candidate(anchor.left-width-gap,anchor.top-8,"left"),candidate((anchor.left+anchor.right-width)/2,anchor.top-height-gap,"above"),candidate((anchor.left+anchor.right-width)/2,anchor.bottom+gap,"below")];
    for(const r of blockers)candidates.push(candidate(r.left-width-gap,y,"left"),candidate(r.right+gap,y,"right"),candidate(x,r.top-height-gap,"above"),candidate(x,r.bottom+gap,"below"));
    const rated=candidates.map((p,index)=>({...p,area:blockers.reduce((sum,r)=>sum+overlap(p,r),0),distance:Math.hypot(p.x-x,p.y-y)+index*.01})).sort((a,b)=>a.area-b.area||a.distance-b.distance),best=rated[0];
    x=best.x;y=best.y;side=best.side;blocked=best.area>0;
  }
  return {x,y,width,height,side,blocked,tailX:clamp((anchor.left+anchor.right)/2-x,16,Math.max(16,width-16)),tailY:clamp((anchor.top+anchor.bottom)/2-y,16,Math.max(16,height-16))};
}
export function petBubblePosition(point,layout,size,visible=null){
  const margin=8,width=Math.min(size.width,Math.max(1,layout.width-2*margin)),height=Math.min(size.height,Math.max(1,layout.height-2*margin));
  const minX=Math.max(margin,visible?.minX??margin),maxX=Math.min(layout.width-margin,visible?.maxX??layout.width-margin),minY=Math.max(margin,visible?.minY??margin),maxY=Math.min(layout.height-margin,visible?.maxY??layout.height-margin);
  const center=point.x+layout.spotWidth/2,x=clamp(center-width/2,minX,Math.max(minX,maxX-width));
  let y=point.y-height-7,side="above";
  if(y<minY&&point.y+layout.spotHeight+height+7<=maxY){y=point.y+layout.spotHeight+7;side="below";}
  y=clamp(y,minY,Math.max(minY,maxY-height));
  return {x,y,side,tailX:clamp(center-x,16,Math.max(16,width-16))};
}

export function setPetDialogOpen(dialog,open){
  if(!dialog||dialog.isConnected===false)return;
  if(open&&!dialog.open)dialog.showModal?.();
  else if(!open&&dialog.open)dialog.close?.();
}
