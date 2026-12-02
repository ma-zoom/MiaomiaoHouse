const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
export const PET_SCENERY_PALETTES=Object.freeze({
 day:Object.freeze({roof:"#b98176",roofLight:"#d6a58e",roofEdge:"#8e6659",timber:"#9e7c5d",timberLight:"#d7ba8c",timberShade:"#6e5b4c",floor:"#dfcaa5",stone:"#a6b2a1",stoneLight:"#cbd0bb",stoneShade:"#7b8e83",water:"#9dcac7",waterDeep:"#80b2b0",waterLight:"#d5ece4",leaf:"#7fa777",leafLight:"#acc58b",blossom:"#dca7b2",koi:"#d78464",koiWhite:"#f8e9cf",shadow:"#344c4320",lamp:"#efd9aa",lampGlow:"#eed69c"}),
 night:Object.freeze({roof:"#936f70",roofLight:"#aa8580",roofEdge:"#5c5554",timber:"#987d5e",timberLight:"#b39c79",timberShade:"#5c584c",floor:"#9c9675",stone:"#657e77",stoneLight:"#91a095",stoneShade:"#4a645e",water:"#497b80",waterDeep:"#3d666f",waterLight:"#86b2ac",leaf:"#567863",leafLight:"#829a6e",blossom:"#b98fa7",koi:"#cf886e",koiWhite:"#dbd4bc",shadow:"#1e302b45",lamp:"#f4d69a",lampGlow:"#f1cc83"})
});
export function petYardSceneryLayout(width=800,height=600,horizon=112){
 const w=Math.max(180,Number.isFinite(width)?width:800),h=Math.max(140,Number.isFinite(height)?height:600),sky=clamp(Number.isFinite(horizon)?horizon:112,20,h-60),footer=h<200?16:h<280?52:60,bottom=Math.max(sky+32,h-footer),ground=bottom-sky;
 const box=(x,y,width,height)=>({x:clamp(x,6,w-width-6),y:clamp(y,sky+4,bottom-height),width,height});
 // Three perimeter corners leave the middle lawn open for ordinary wandering.
 const edge=clamp(w*.04,6,36),gap=clamp(w*.035,8,28),top=sky+6,lawnBottom=bottom-18,space=Math.max(12,lawnBottom-top),narrow=w<520;
 let pavilion,pond,bench;
 if(narrow){
  const fullLane=(w-edge*2-gap)/2,fullPavilion=Math.min(fullLane,space*160/150),fullLeft=Math.min(fullLane,(space-gap)/(54/110+92/140)),centralWidth=Math.min(96,w*.32);
  const tall=space>=2*Math.max(fullLeft*54/110,fullPavilion*150/160)+96;
  const lane=tall?fullLane:Math.min(fullLane,(w-edge*2-Math.max(gap,centralWidth))/2),leftWidth=Math.min(lane,(space-gap)/(54/110+92/140)),pavilionWidth=Math.min(lane,space*160/150);
  const rightScale=Math.min(1,(space-gap)/(leftWidth*54/110+pavilionWidth*150/160)),benchWidth=leftWidth*rightScale,rightPavilion=pavilionWidth*rightScale;
  bench=box(w-edge-benchWidth,top,benchWidth,benchWidth*54/110);
  pond=box(edge,lawnBottom-leftWidth*92/140,leftWidth,leftWidth*92/140);
  pavilion=box(w-edge-rightPavilion,lawnBottom-rightPavilion*150/160,rightPavilion,rightPavilion*150/160);
 }else{
  const available=w-edge*2-gap*2,desiredBench=Math.min(clamp(w*.20,140,240),available*.24),desiredPond=Math.min(clamp(w*.32,180,370),available*.40),leftScale=Math.min(1,(space-gap)/(desiredBench*54/110+desiredPond*92/140)),pondWidth=desiredPond*leftScale,pavilionWidth=Math.min(clamp(w*.28,150,330),available*.36,space*160/150);
  const benchX=Math.max(edge,w*.06+sky*1.12+12);let benchWidth=desiredBench*leftScale;
  if(benchX+benchWidth>(w-Math.min(96,w*.32))/2)benchWidth=Math.min(benchWidth,Math.max(1,(space-Math.min(96,space*.5))/2-4)*110/54);
  bench=box(benchX,top,benchWidth,benchWidth*54/110);
  pond=box(edge,lawnBottom-pondWidth*92/140,pondWidth,pondWidth*92/140);
  pavilion=box(w-edge-pavilionWidth,top+Math.max(0,space-pavilionWidth*150/160)*.08,pavilionWidth,pavilionWidth*150/160);
 }
 const steps=[];if(w>=360&&ground>=150){for(let i=0;i<4;i++)steps.push(box(narrow?pond.x+pond.width*.55:pond.x+pond.width+10+i*16,narrow?pond.y-45+i*10:pond.y+pond.height*.5+(i%2)*5,16,9));for(let i=0;i<3;i++)steps.push(box(pavilion.x-12-i*16,pavilion.y+pavilion.height*.82+(i%2)*5,16,9));}
 const grass=ground>=100?[{x:.08,y:.23},{x:.46,y:.85},{x:.76,y:.54},{x:.94,y:.82}].map(point=>box(w*point.x,sky+ground*point.y,16,12)):[];
 return {width:w,height:h,horizon:sky,bottom,pavilion,pond,bench,steps,grass};
}

export const PET_YARD_ACTIVITIES=Object.freeze({splash:Object.freeze({name:"水池戏水",duration:8000}),pavilion:Object.freeze({name:"亭下小憩",duration:12000}),bench:Object.freeze({name:"长凳休息",duration:12000})});
export const PET_YARD_CAPACITY=3;
export function petYardVisitors(state,kind){
 const result=[],seen=new Set(),used=new Set();
 const add=(id,slot,source,phase)=>{if(seen.has(id))return;seen.add(id);let seat=Number.isInteger(slot)&&slot>=0&&slot<PET_YARD_CAPACITY&&!used.has(slot)?slot:[0,1,2].find(n=>!used.has(n));if(seat===undefined)return;used.add(seat);result.push({id,slot:seat,source,phase});};
 const j=state?.journey;if(j?.activity&&j.action===kind)add(j.id,j.slot??1,"manual",j.phase);
 for(const m of Object.values(state?.roaming||{}))if(m.activity&&m.action===kind)add(m.id,m.slot,m.manual?"manual":"auto",m.phase);
 if(kind==="pavilion")for(const s of Object.values(state?.shelters||{}))if(s.place==="pavilion")add(s.id,s.slot,"weather",s.phase);
 return result;
}
export function petYardFreeSlots(state,kind,exclude=[]){const ignored=new Set(exclude),used=new Set(petYardVisitors(state,kind).filter(p=>!ignored.has(p.id)).map(p=>p.slot));return [0,1,2].filter(n=>!used.has(n));}
// Pointer drop zones match the existing clickable landmark rectangles.
export function petYardActivityAt(point,layout){
 if(!Number.isFinite(point?.x)||!Number.isFinite(point?.y))return "";
 const scenery=petYardSceneryLayout(layout.width,layout.height,layout.horizon);
 return Object.keys(PET_YARD_ACTIVITIES).find(kind=>{const box=kind==="splash"?scenery.pond:kind==="pavilion"?scenery.pavilion:kind==="bench"?scenery.bench:null;return box&&point.x>=box.x&&point.x<=box.x+box.width&&point.y>=box.y&&point.y<=box.y+box.height;})||"";
}
// Use the same scenery geometry for the landmark drawing and the pet's feet.
export function petYardActivityPoint(kind,layout,{entrance=false,slot=0,count=1}={}){
 if(!PET_YARD_ACTIVITIES[kind])return null;
 const scenery=petYardSceneryLayout(layout.width,layout.height,layout.horizon),water=kind==="splash",box=water?scenery.pond:kind==="bench"?scenery.bench:scenery.pavilion;
 const size=layout.size||76,spotWidth=layout.spotWidth||size+24,spotHeight=layout.spotHeight||size+32;
 if(!box)return null;
 if(count>=3||kind==="bench"){
  const index=Math.max(0,Math.min(2,Math.floor(slot)||0)),scale=Math.min(1,box.width*(water?.22:kind==="bench"?.22:.20)/size),fx=box.x+box.width*(water?[.32,.55,.78][index]:kind==="bench"?[.23,.5,.77][index]:[.33,.55,.77][index]),fy=box.y+box.height*(entrance?(water?.90:kind==="bench"?.84:.947):water?[.48,.62,.50][index]:kind==="bench"?.60:[.76,.81,.86][index])+(water&&!entrance?size*scale*.24:0);
  return {x:fx-spotWidth/2,y:fy-(spotHeight-28),scale};
 }
 const paired=count>1,index=slot===1?1:0,scale=Math.min(1,box.width*(paired?(water?.30:.25):(water?.46:.33))/size);
 const feetX=box.x+box.width*(paired?(entrance?(water?.16+index*.15:.35+index*.3):(water?.38+index*.36:.43+index*.31)):(entrance?(water?.16:.575):(water?.64:.675)));
 const feetY=box.y+box.height*(paired?(entrance?(water?.90:.947):(water?.59-index*.05:.78+index*.06)):(entrance?(water?.90:.947):(water?.58:121/150)))+(water&&!entrance?size*scale*.24:0);
 // The scaled body fits the landmark; an unscaled button margin would shift its seat.
 return {x:feetX-spotWidth/2,y:feetY-(spotHeight-28),scale};
}

export function petYardShelterPoint(slot,layout){return petYardActivityPoint("pavilion",layout,{slot,count:3});}
