import {petHabitatRecord} from "./petHabitat.js";
import {yardHomePositions,nearestYardSpace} from "./petYard.js";
import {bedroomWalkEnvironment,bedroomFreePoint} from "./petBedroomWalk.js";
export function petGatherPlan(pets,state){
 const ids=[],skipped={sleeping:0,egg:0,busy:0},seen=new Set();
 for(const p of pets||[]){if(!p||typeof p.id!=="string"||!p.id||seen.has(p.id))continue;seen.add(p.id);const r=petHabitatRecord(state.records,p.id),j=state.journey,m=state.roaming?.[p.id],s=state.shelters?.[p.id];
  if(r.sleeping){skipped.sleeping++;continue;}if(p.stage==="egg"){skipped.egg++;continue;}
  if(j?.id===p.id&&(!j.activity||j.phase!=="acting")||m&&(!m.activity||m.phase!=="acting")||s&&s.phase!=="sheltered"){skipped.busy++;continue;}
  ids.push(p.id);
 }
 return {ids,skipped};
}
export function petBedroomStations(items,layout){
 const l=layout,b=l.bounds,n=items.length;if(!n)return [];
 const columns=Math.min(n,l.columns,Math.max(1,Math.ceil(n/Math.max(1,l.rows||Math.floor((b.maxY-b.minY)/(l.spotHeight+10))+1)),Math.ceil(Math.sqrt(n*l.width/l.height)))),rows=Math.ceil(n/columns);
 return items.map((pet,i)=>({id:pet.id,occupantId:pet.id,label:pet.name||"伙伴",x:b.minX+(b.maxX-b.minX)*(columns===1?.5:(i%columns)/(columns-1)),y:b.minY+(b.maxY-b.minY)*(rows===1?.4:Math.floor(i/columns)/(rows-1))}));
}
export function petGatherPositions(items,layout,{room="yard",ids=items.map(p=>p.id),records={},occupied=[]}={}){
 const eligible=new Set(ids),homes=yardHomePositions(items,layout),env=room==="bedroom"?bedroomWalkEnvironment(layout,petBedroomStations(items,layout),records):null,placed=[...occupied],result=[];
 for(const home of homes){if(!eligible.has(home.id))continue;const point=env?bedroomFreePoint(home,env,placed):nearestYardSpace(home,placed,layout);result.push({id:home.id,...point});placed.push(point);}
 return result;
}
