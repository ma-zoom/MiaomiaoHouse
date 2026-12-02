import {clampYardPosition,nearestYardSpace,advanceYardPosition} from "./petYard.js";
export const PET_SOCIAL_ACTIVITIES=Object.freeze({chase:Object.freeze({name:"互相追逐",duration:12000}),walk:Object.freeze({name:"结伴逛游",duration:14000}),splash:Object.freeze({name:"一起戏水",duration:8000}),pavilion:Object.freeze({name:"一起小憩",duration:12000})});
const hash=text=>[...String(text)].reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,17);
export function petSocialTargets(kind,layout,origins,elapsed=0,seed="pair"){
 const b=layout.bounds,w=b.maxX-b.minX,h=b.maxY-b.minY,size=layout.size||76,cx=(origins[0].x+origins[1].x)/2,cy=(origins[0].y+origins[1].y)/2,phase=hash(seed)%360*Math.PI/180;
 if(kind==="chase"){const rx=Math.min(w*.35,Math.max(size*1.4,100)),ry=Math.min(h*.35,Math.max(size*.7,48)),center=clampYardPosition({x:cx,y:cy}, {minX:b.minX+rx,maxX:Math.max(b.minX+rx,b.maxX-rx),minY:b.minY+ry,maxY:Math.max(b.minY+ry,b.maxY-ry)}),swap=Math.floor(elapsed/6000)%2;
  return [0,1].map(slot=>{const a=phase+elapsed/2800-(slot===swap?0:1.2);return clampYardPosition({x:center.x+Math.cos(a)*rx,y:center.y+Math.sin(a)*ry},b);});
 }
 const segment=Math.floor(elapsed/3800),a=phase+segment*2.399,spreadX=Math.min(w*.3,150),spreadY=Math.min(h*.3,95),base=clampYardPosition({x:cx+Math.cos(a)*spreadX,y:cy+Math.sin(a*1.37)*spreadY},b),gap=Math.min(size*.9,Math.max(20,w*.12));
 return [-1,1].map(side=>clampYardPosition({x:base.x+side*gap/2,y:base.y+side*size*.14},b));
}
export function advancePetSocial(model,target,kind,dt,layout,others=[]){const free=nearestYardSpace(target,others,layout);return advanceYardPosition(model,free,kind==="chase"?48:27,dt,layout,others);}
