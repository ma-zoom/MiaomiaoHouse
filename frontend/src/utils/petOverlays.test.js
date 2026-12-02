import {describe,it,expect} from "vitest";
import {petMenuPosition,petBubblePosition} from "./petOverlays.js";
import {yardLayout} from "./petYard.js";
const box=(left,top,width=84,height=84)=>({left,top,right:left+width,bottom:top+height});
describe("pet action menu positioning",()=>{
  it("opens beside the correct pet and flips at the right edge",()=>{expect(petMenuPosition(box(200,150),{width:280,height:250},{width:1000,height:700}).side).toBe('right');expect(petMenuPosition(box(850,150),{width:280,height:250},{width:1000,height:700}).side).toBe('left');});
  it("opens above a lower pet on a narrow phone",()=>{const p=petMenuPosition(box(16,340),{width:280,height:250},{width:320,height:568});expect(p.side).toBe('above');expect(p.y+250).toBeLessThanOrEqual(330);expect(p.x).toBeGreaterThanOrEqual(10);});
  it("opens below a pet near the top on a phone",()=>{expect(petMenuPosition(box(150,20),{width:280,height:250},{width:390,height:844}).side).toBe('below');});
  for(const [width,height] of [[320,568],[390,844],[844,390],[240,200]])it(`keeps menus inside a ${width}x${height} viewport`,()=>{for(const anchor of [box(0,0),box(width-50,height-40),box(width/2,height/2)]){const p=petMenuPosition(anchor,{width:280,height:360},{width,height});expect(p.x).toBeGreaterThanOrEqual(10);expect(p.y).toBeGreaterThanOrEqual(10);expect(p.x+p.width).toBeLessThanOrEqual(width-10);expect(p.y+p.height).toBeLessThanOrEqual(height-10);}});
});
describe("speech follows the speaking pet",()=>{
  const layout=yardLayout(900,731,4),size={width:220,height:60};
  it("follows movement in both axes rather than staying at the yard top",()=>{const a=petBubblePosition({x:200,y:180},layout,size),b=petBubblePosition({x:260,y:220},layout,size);expect(b.x-a.x).toBe(60);expect(b.y-a.y).toBe(40);});
  it("clamps bubbles at either yard edge and keeps their tails inside",()=>{for(const x of [layout.bounds.minX,layout.bounds.maxX]){const p=petBubblePosition({x,y:180},layout,size);expect(p.x).toBeGreaterThanOrEqual(8);expect(p.x+size.width).toBeLessThanOrEqual(layout.width-8);expect(p.tailX).toBeGreaterThanOrEqual(16);expect(p.tailX).toBeLessThanOrEqual(size.width-16);}});
  it("can flip below a pet near the top",()=>{const p=petBubblePosition({x:100,y:10},layout,size);expect(p.side).toBe('below');expect(p.y).toBeGreaterThanOrEqual(10+layout.spotHeight);});
});

describe("speech in a vertically scrolled yard",()=>{
  const layout=yardLayout(390,844,23),size={width:220,height:70};
  it("flips below a speaker near the visible top",()=>{const p=petBubblePosition({x:20,y:400},layout,size,{minY:380,maxY:700});expect(p.side).toBe('below');expect(p.y).toBeGreaterThan(400);});
  it("keeps replies within the visible yard band",()=>{const p=petBubblePosition({x:20,y:650},layout,size,{minY:380,maxY:720});expect(p.y).toBeGreaterThanOrEqual(380);expect(p.y+size.height).toBeLessThanOrEqual(720);});
});


describe("pet menus avoid a movable profile",()=>{
 const area=(p,r)=>Math.max(0,Math.min(p.x+p.width,r.right)-Math.max(p.x,r.left))*Math.max(0,Math.min(p.y+p.height,r.bottom)-Math.max(p.y,r.top));
 it("avoids the previously reproduced right-top profile overlap",()=>{const r={left:1088,top:133.1875,right:1416,bottom:454.6875},p=petMenuPosition(box(1327,249.1875,76,76),{width:280,height:246},{width:1440,height:900},10,[r]);expect(p.blocked).toBe(false);expect(area(p,r)).toBe(0);});
 it("repositions around a profile moved into the center",()=>{const r={left:550,top:200,right:878,bottom:500},p=petMenuPosition(box(420,230),{width:280,height:280},{width:1200,height:800},10,[r]);expect(p.blocked).toBe(false);expect(area(p,r)).toBe(0);});
 it("signals temporary profile suspension when a phone cannot fit both",()=>{const r={left:52,top:220,right:380,bottom:558},p=petMenuPosition(box(230,360),{width:280,height:360},{width:390,height:568},10,[r]);expect(p.blocked).toBe(true);expect(p.y).toBeGreaterThanOrEqual(10);expect(p.y+p.height).toBeLessThanOrEqual(558);});
 it("preserves old positions without a visible profile or with malformed bounds",()=>{const a=box(300,200),s={width:280,height:250},v={width:1000,height:700};expect(petMenuPosition(a,s,v,10,[])).toEqual(petMenuPosition(a,s,v));expect(petMenuPosition(a,s,v,10,[{left:NaN,top:0,right:5,bottom:5}])).toEqual(petMenuPosition(a,s,v));});
});
