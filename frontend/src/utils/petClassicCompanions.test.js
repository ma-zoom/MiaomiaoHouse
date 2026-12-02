import {describe,it,expect} from "vitest";
import {CLASSIC_PETS,CLASSIC_PET_SIZE,isClassicCompanion,getClassicCompanion} from "./petClassicCompanions.js";
import {petAccessibleLabel,petSpeciesLines} from "./petRoomUi.js";
import {petGardenEffects} from "./petEasterEggs.js";
import {yardLayout,yardViewportLayout,yardHomePositions} from "./petYard.js";
describe("classic companion identity and size",()=>{
 it("defines the five desktop friends in the existing order",()=>{expect(CLASSIC_PETS.map(p=>p.classicType)).toEqual(["pony","cat","dino","dog","transformer"]);expect(new Set(CLASSIC_PETS.map(p=>p.id)).size).toBe(5);expect(CLASSIC_PETS.every(p=>Object.isFrozen(p)&&isClassicCompanion(p))).toBe(true);});
 it("never classifies a native, missing or forged object as a guest",()=>{for(const p of [null,{}, {id:"native"},{id:"classic-cat",kind:"classic",classicType:"dog"},{id:"classic-cat",classicType:"cat"}])expect(isClassicCompanion(p)).toBe(false);expect(getClassicCompanion("missing")).toBeNull();});
 it.each(CLASSIC_PETS.map(p=>p.id))("uses distinct guest labels and dialogue for %s",id=>{const p=getClassicCompanion(id);expect(petAccessibleLabel(p,true)).toContain("经典常驻伙伴");expect(petAccessibleLabel(p)).not.toContain("星芽兽");expect(petSpeciesLines(p,"play")).toEqual(p.play);expect(petSpeciesLines(p,"greet")).toEqual(p.greet);});
 it("caps native and guest sizes at the desktop classic footprint",()=>{expect(CLASSIC_PET_SIZE).toBe(76);expect(yardLayout(1344,900,6).size).toBe(76);expect(yardViewportLayout(1344,690,6).size).toBe(76);for(const width of [294,390,826,1344])for(const count of [5,6,28,105])expect(yardViewportLayout(width,650,count).size).toBeLessThanOrEqual(76);});
 it("retains at least 44px tap targets even in a tiny embedded yard",()=>{for(const count of [5,105]){const layout=yardViewportLayout(180,140,count);expect(layout.size).toBeGreaterThanOrEqual(44);for(const p of yardHomePositions(CLASSIC_PETS.slice(0,layout.capacity),layout)){expect(p.x+layout.spotWidth).toBeLessThanOrEqual(180);expect(p.y+layout.spotHeight).toBeLessThanOrEqual(140);}}});
 it("counts guest flowers without unlocking the native species rainbow",()=>{const effects=petGardenEffects(CLASSIC_PETS);expect(effects.flowers).toHaveLength(5);expect(new Set(effects.flowers.map(f=>f.color)).size).toBe(5);expect(effects.rainbow).toBe(false);expect(petGardenEffects([...CLASSIC_PETS,...["star-sprout","moss-turtle","cloud-puff","ember-fox"].map((species,i)=>({id:"native-"+i,species}))]).rainbow).toBe(true);});
});
