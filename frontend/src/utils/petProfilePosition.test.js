import {describe,it,expect} from "vitest";
import {petProfileMode,clampPetProfile,readPetProfilePosition,restorePetProfile,serializePetProfile,petProfilePopover} from "./petProfilePosition.js";
describe("profile position cache and bounds",()=>{
 const frame={width:1182,height:764},size={width:328,height:322};
 it("keeps desktop, phone and short landscape preferences distinct",()=>{expect(petProfileMode(1440,900)).toBe("wide");expect(petProfileMode(390,844)).toBe("compact");expect(petProfileMode(844,390)).toBe("landscape");});
 it("restores the exact pixel location in the same canvas",()=>{const raw=serializePetProfile({x:320,y:180},frame);expect(restorePetProfile(readPetProfilePosition(raw),frame,size)).toEqual({x:320,y:180});});
 it("scales with a resized frame while keeping the whole profile visible",()=>{const saved=readPetProfilePosition(serializePetProfile({x:800,y:400},frame)),small={width:372,height:653},p=restorePetProfile(saved,small,size);expect(p.x+size.width).toBeLessThanOrEqual(small.width-8);expect(p.y+size.height).toBeLessThanOrEqual(small.height-8);});
 it("defaults to the right top on desktop and the bottom on phone",()=>{expect(restorePetProfile(null,frame,size)).toEqual({x:842,y:12});expect(restorePetProfile(null,{width:372,height:653},size,"compact")).toEqual({x:32,y:321});});
 it("clamps invalid and outside points to the canvas",()=>{expect(clampPetProfile({x:1e6,y:-300},frame,size)).toEqual({x:846,y:8});expect(clampPetProfile({x:NaN,y:Infinity},frame,size)).toEqual({x:846,y:8});});
 it.each(['bad','null','{"version":2,"x":1,"y":2,"width":100,"height":100}','{"version":1,"x":1,"y":2,"width":0,"height":100}','{"version":1,"x":-1,"y":2,"width":100,"height":100}','{"version":1,"x":"1","y":2,"width":100,"height":100}'])("ignores corrupted position %s",raw=>{expect(readPetProfilePosition(raw)).toBeNull();});
});

describe("launcher anchored popover",()=>{
 it.each([[1182,764,1054,12],[372,653,244,12],[302,377,100,190],[568,257,200,100]])("stays inside %sx%s and avoids its button",(width,height,x,y)=>{const launcher={width:116,height:44},result=petProfilePopover({x,y},{width,height},launcher,{width:328,height:480}),h=Math.min(480,result.maxHeight);expect(result.x).toBeGreaterThanOrEqual(8);expect(result.y).toBeGreaterThanOrEqual(8);expect(result.x+result.width).toBeLessThanOrEqual(width-8);expect(result.y+h).toBeLessThanOrEqual(height-8);const overlap=Math.max(0,Math.min(x+116,result.x+result.width)-Math.max(x,result.x))*Math.max(0,Math.min(y+44,result.y+h)-Math.max(y,result.y));expect(overlap).toBe(0);});
});
