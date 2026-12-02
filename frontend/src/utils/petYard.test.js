import {describe,it,expect} from "vitest";
import {yardLayout,yardViewportLayout,yardPageForPet,yardHomePositions,clampYardPosition,normalizeYardPosition,restoreYardPosition,nearestYardSpace,yardOverlap,advanceYardPosition,yardWalkTarget,yardWalkSpeed,readYardPlacement} from "./petYard.js";
const pets=count=>Array.from({length:count},(_,i)=>({id:`pet-${i}`}));
describe("yard layout and local placement",()=>{
  for(const width of [288,366,900,1480])it(`keeps 23 pets inside a ${width}px yard without overlap`,()=>{const layout=yardLayout(width,844,23),positions=yardHomePositions(pets(23),layout);for(const p of positions){expect(p.x).toBeGreaterThanOrEqual(layout.bounds.minX);expect(p.x).toBeLessThanOrEqual(layout.bounds.maxX);expect(p.y).toBeGreaterThanOrEqual(layout.bounds.minY);expect(p.y+layout.spotHeight).toBeLessThan(layout.height);for(const other of positions.filter(q=>q.id!==p.id))expect(yardOverlap(p,other,layout)).toBe(false);}});
  it("widens the living area and expands when asked",()=>{const small=yardLayout(900,731,3),large=yardLayout(900,731,3,true);expect(small.height).toBeGreaterThanOrEqual(440);expect(large.height).toBeGreaterThan(small.height);});
  it("restores relative manual placements after changing screen size",()=>{const desktop=yardLayout(1480,731,4),mobile=yardLayout(366,844,4),p={x:600,y:300};const relative=normalizeYardPosition(p,desktop.bounds);expect(normalizeYardPosition(restoreYardPosition(relative,mobile.bounds),mobile.bounds)).toEqual(relative);});
  it("clamps drag coordinates and rejects invalid stored coordinates",()=>{const b=yardLayout(366,844,2).bounds;expect(clampYardPosition({x:-1000,y:10000},b)).toEqual({x:b.minX,y:b.maxY});expect(restoreYardPosition({x:NaN,y:1},b)).toBeNull();expect(restoreYardPosition({x:100,y:-20},b)).toEqual({x:b.maxX,y:b.minY});});
  it("loads only versioned finite numeric placements",()=>{expect(readYardPlacement('broken')).toBeNull();expect(readYardPlacement('{"version":99,"positions":{}}')).toBeNull();expect(readYardPlacement('{"version":1,"positions":[]}')).toBeNull();const saved=readYardPlacement('{"version":1,"walking":false,"positions":{"a":{"x":2,"y":-1},"b":{"x":"1","y":0}}}');expect(saved).toEqual({walking:false,positions:{a:{x:1,y:0}}});});
});
describe("yard walking and drop spacing",()=>{
  const layout=yardLayout(900,731,3);
  it("finds the nearest free drop location",()=>{const p={x:200,y:200};const free=nearestYardSpace(p,[p],layout);expect(yardOverlap(free,p,layout)).toBe(false);expect(nearestYardSpace({x:500,y:240},[p],layout)).toEqual({x:500,y:240});});
  it("does not advance into another companion",()=>{const start={x:100,y:200},other={x:100+layout.spotWidth-8,y:200};expect(advanceYardPosition(start,{x:500,y:200},100,100,layout,[other])).toMatchObject({...start,blocked:true});});
  it("allows a crowded pet to move away from overlap",()=>{const start={x:200,y:200};expect(advanceYardPosition(start,{x:100,y:200},100,100,layout,[{x:210,y:200}])).toMatchObject({x:190,blocked:false});});
  it("caps resume deltas and stops at a destination",()=>{const start={x:100,y:200};expect(advanceYardPosition(start,{x:500,y:200},20,10000,layout).x).toBe(102);expect(advanceYardPosition(start,{x:101,y:200},20,100,layout)).toMatchObject({x:101,arrived:true});});
  it("uses species speeds while eggs and sick pets rest",()=>{expect(yardWalkSpeed({species:'moss-turtle',stage:'adult'})).toBeLessThan(yardWalkSpeed({species:'ember-fox',stage:'adult'}));expect(yardWalkSpeed({stage:'egg'})).toBe(0);expect(yardWalkSpeed({stage:'adult',sick:true})).toBe(0);expect(yardWalkSpeed({species:'star-sprout',stage:'baby'})).toBeLessThan(yardWalkSpeed({species:'star-sprout',stage:'adult'}));});
  it("chooses a clear route around a nearby companion instead of waiting against it",()=>{
    const start={x:200,y:260},others=[{x:200+layout.spotWidth-8,y:260}],target=yardWalkTarget(start,layout,others,()=>.5);
    expect(target).not.toBeNull();expect(Math.hypot(target.x-start.x,target.y-start.y)).toBeGreaterThan(14);
    let point=start;for(let i=0;i<200;i++){const next=advanceYardPosition(point,target,24,100,layout,others);expect(next.blocked).toBe(false);expect(Math.hypot(next.x-point.x,next.y-point.y)).toBeLessThanOrEqual(2.401);point=next;if(next.arrived)break;}
    expect(Math.hypot(point.x-target.x,point.y-target.y)).toBeLessThan(.5);
  });
  it("finds an escape from overlapping placement and returns no route for a fully blocked lawn",()=>{
    const start={x:200,y:260},target=yardWalkTarget(start,layout,[{x:210,y:260}],()=>.5);
    expect(target).not.toBeNull();expect(Math.hypot(target.x-210,target.y-260)).toBeGreaterThan(10);
    const tiny={...layout,bounds:{minX:200,maxX:210,minY:260,maxY:270}};
    expect(yardWalkTarget(start,tiny,[{x:210,y:260},{x:200,y:270}],()=>.5)).toBeNull();
  });
});

describe("viewport-sized yard",()=>{
  const frames=[[1105,770,360],[711,636,0],[744,900,0],[294,610,0],[364,710,0],[826,260,0]];
  for(const [width,height,inset] of frames)for(const count of [1,8,31,100])it(`fits ${count} pets into pages within ${width}x${height}`,()=>{const layout=yardViewportLayout(width,height,count,inset);expect(layout.height).toBe(height);expect(layout.capacity).toBeGreaterThan(0);const visible=pets(Math.min(count,layout.capacity)),positions=yardHomePositions(visible,layout);for(const p of positions){expect(p.x).toBeGreaterThanOrEqual(layout.bounds.minX);expect(p.y).toBeGreaterThanOrEqual(layout.bounds.minY);expect(p.x+layout.spotWidth).toBeLessThanOrEqual(width-inset);expect(p.y+layout.spotHeight).toBeLessThanOrEqual(height);for(const q of positions.filter(q=>q.id!==p.id))expect(yardOverlap(p,q,layout)).toBe(false);}});
  it("locates selected pets across pages and safely handles a removed selection",()=>{const all=pets(31);expect(yardPageForPet(all,"pet-30",12)).toBe(2);expect(yardPageForPet(all,"missing",12)).toBe(0);expect(yardPageForPet(all,"pet-0",0)).toBe(0);});
});
