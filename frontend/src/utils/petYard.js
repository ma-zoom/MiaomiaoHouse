import {CLASSIC_PET_SIZE} from "./petClassicCompanions.js";
export const YARD_LAYOUT_VERSION=1;
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
export function yardLayout(width,viewportHeight,count,expanded=false){
  width=Math.max(240,width||800);const dense=count>12,mobile=width<600;
  const size=dense?(mobile?56:64):CLASSIC_PET_SIZE,spotWidth=size+(dense?16:24),spotHeight=size+42;
  const columns=Math.max(1,Math.floor((width-24)/(spotWidth+10))),rows=Math.ceil(Math.max(1,count)/columns);
  const base=clamp((viewportHeight||800)*(expanded?.78:.55),mobile?400:440,expanded?820:620);
  // Leave a spare band in crowded yards so saved positions do not block new arrivals.
  const height=Math.ceil(Math.max(base,126+(rows+(dense?1:0))*(spotHeight+14)+18));
  return {width,height,size,spotWidth,spotHeight,columns,bounds:{minX:12,minY:112,maxX:Math.max(12,width-spotWidth-12),maxY:Math.max(112,height-spotHeight-24)}};
}
// Fit the yard to its allocated canvas; crowded small screens browse with buttons.
export function yardViewportLayout(width,height,count,reservedRight=0){
  width=Math.max(180,Number.isFinite(width)?width:800);height=Math.max(140,Number.isFinite(height)?height:600);
  count=Number.isSafeInteger(count)&&count>0?count:0;
  const playWidth=Math.max(180,width-Math.max(0,reservedRight)),horizon=clamp(Math.round(height*.25),height<200?24:48,112),bottom=height<200?12:height<280?48:56,labelHeight=height<360?30:42;
  const budget=Math.max(24+labelHeight,height-horizon-bottom),dense=count>12,pad=dense?16:24;
  const maximum=Math.min(CLASSIC_PET_SIZE,Math.max(44,budget-labelHeight)),minimum=Math.min(dense?56:64,maximum);
  const grid=size=>{const spotWidth=size+pad,spotHeight=size+labelHeight,columns=Math.max(1,Math.floor((playWidth-14)/(spotWidth+10))),rows=Math.max(1,Math.floor((budget+10)/(spotHeight+10)));return {size,spotWidth,spotHeight,columns,rows,capacity:columns*rows};};
  let dimensions=grid(minimum);for(let size=maximum;size>=minimum;size-=2){const candidate=grid(size);if(candidate.capacity>=Math.max(1,count)){dimensions=candidate;break;}}
  return {width,height,...dimensions,horizon,fitted:true,reservedRight:width-playWidth,bounds:{minX:12,minY:horizon,maxX:Math.max(12,playWidth-dimensions.spotWidth-12),maxY:Math.max(horizon,height-dimensions.spotHeight-bottom)}};
}
export function yardPageForPet(pets,id,capacity){const index=pets.findIndex(p=>p.id===id);return index<0?0:Math.floor(index/Math.max(1,capacity));}
export function clampYardPosition(point,bounds){return {x:clamp(Number.isFinite(point.x)?point.x:bounds.minX,bounds.minX,bounds.maxX),y:clamp(Number.isFinite(point.y)?point.y:bounds.minY,bounds.minY,bounds.maxY)};}
export function normalizeYardPosition(point,bounds){return {x:clamp((point.x-bounds.minX)/Math.max(1,bounds.maxX-bounds.minX),0,1),y:clamp((point.y-bounds.minY)/Math.max(1,bounds.maxY-bounds.minY),0,1)};}
export function restoreYardPosition(point,bounds){
  if(!point||!Number.isFinite(point.x)||!Number.isFinite(point.y))return null;
  return clampYardPosition({x:bounds.minX+clamp(point.x,0,1)*(bounds.maxX-bounds.minX),y:bounds.minY+clamp(point.y,0,1)*(bounds.maxY-bounds.minY)},bounds);
}
function hash(text){let h=2166136261;for(const char of String(text)){h^=char.charCodeAt(0);h=Math.imul(h,16777619);}return (h>>>0)/4294967295;}
export function yardHomePositions(pets,layout){
  const columns=Math.min(layout.columns,Math.max(1,pets.length)),rows=Math.ceil(Math.max(1,pets.length)/columns),b=layout.bounds;
  return pets.map((pet,index)=>{
    const col=index%columns,row=Math.floor(index/columns),dx=Math.min(layout.fitted?4:14,(b.maxX-b.minX)/Math.max(1,columns)*.12),dy=Math.min(layout.fitted?4:14,(b.maxY-b.minY)/Math.max(1,rows)*.12);
    const x=b.minX+(b.maxX-b.minX)*(columns===1?.5:col/(columns-1))+(hash(pet.id+'x')-.5)*dx;
    const y=b.minY+(b.maxY-b.minY)*(rows===1?.3+hash(pet.id+'row')*.5:row/(rows-1))+(hash(pet.id+'y')-.5)*dy;
    return {id:pet.id,...clampYardPosition({x,y},b)};
  });
}
export function yardOverlap(a,b,layout){return Math.abs(a.x-b.x)<layout.spotWidth-8&&Math.abs(a.y-b.y)<layout.spotHeight-8;}
export function nearestYardSpace(point,others,layout){
  const start=clampYardPosition(point,layout.bounds),free=p=>others.every(other=>!yardOverlap(p,other,layout));
  if(free(start))return start;let best=null,bestDistance=Infinity;
  const test=p=>{p=clampYardPosition(p,layout.bounds);const distance=Math.hypot(p.x-start.x,p.y-start.y);if(distance<bestDistance&&free(p)){best=p;bestDistance=distance;}};
  for(let radius=18;radius<=Math.max(layout.width,layout.height);radius+=24){
    for(let i=0;i<16;i++){const angle=i*Math.PI/8;test({x:start.x+Math.cos(angle)*radius,y:start.y+Math.sin(angle)*radius});}
    if(best)return best;
  }
  return start;
}
export function advanceYardPosition(position,target,speed,deltaMs,layout,others=[]){
  const distance=Math.hypot(target.x-position.x,target.y-position.y),step=Math.min(distance,Math.max(0,speed)*clamp(deltaMs,0,100)/1000);
  if(distance<.5||step===0)return {...position,arrived:distance<.5,blocked:false};
  const candidate=clampYardPosition({x:position.x+(target.x-position.x)/distance*step,y:position.y+(target.y-position.y)/distance*step},layout.bounds);
  const blocked=others.some(other=>yardOverlap(candidate,other,layout)&&(!yardOverlap(position,other,layout)||Math.hypot(candidate.x-other.x,candidate.y-other.y)<Math.hypot(position.x-other.x,position.y-other.y)));
  return blocked?{...position,arrived:false,blocked:true}:{...candidate,arrived:step>=distance,blocked:false};
}
// Pick a reachable stretch of lawn rather than an empty destination behind another pet.
export function yardWalkTarget(position,layout,others=[],random=Math.random){
  const radius=Math.min(160,Math.max(48,Math.min(layout.width,layout.height)*.3));let best=null,bestDistance=14;
  for(let i=0;i<24;i++){
    const angle=(i/24+random()*.04)*Math.PI*2,distance=24+random()*radius;
    const end=clampYardPosition({x:position.x+Math.cos(angle)*distance,y:position.y+Math.sin(angle)*distance},layout.bounds),length=Math.hypot(end.x-position.x,end.y-position.y),steps=Math.ceil(length/6);
    let point=position;
    for(let step=1;step<=steps;step++){
      const target={x:position.x+(end.x-position.x)*step/steps,y:position.y+(end.y-position.y)*step/steps},next=advanceYardPosition(point,target,1000,100,layout,others);
      if(next.blocked)break;point={x:next.x,y:next.y};
    }
    const traveled=Math.hypot(point.x-position.x,point.y-position.y);if(traveled>bestDistance){best=point;bestDistance=traveled;}
  }
  return best;
}
export function yardWalkSpeed(pet){
  if(pet.stage==='egg'||pet.sick)return 0;
  return ({'star-sprout':24,'moss-turtle':15,'cloud-puff':20,'ember-fox':29}[pet.species]||24)*(pet.stage==='baby'?.7:1);
}
export function readYardPlacement(raw){
  try{const data=JSON.parse(raw||'null');if(data?.version!==YARD_LAYOUT_VERSION||!data.positions||typeof data.positions!=='object'||Array.isArray(data.positions))return null;
    const positions={};for(const [id,p] of Object.entries(data.positions))if(p&&Number.isFinite(p.x)&&Number.isFinite(p.y))positions[id]={x:clamp(p.x,0,1),y:clamp(p.y,0,1)};
    return {positions,walking:data.walking!==false};
  }catch{return null;}
}
