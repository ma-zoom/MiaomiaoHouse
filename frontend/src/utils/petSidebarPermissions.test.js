import {describe,it,expect} from "vitest";
import * as front from "../constants/sidebarPets.js";
import * as back from "../../../backend/src/roleService.js";
describe("house companion sidebar permission",()=>{
 it("offers one matching type in both catalogs",()=>{expect(front.HOUSE_COMPANION_ID).toBe(back.HOUSE_COMPANION_ID);expect(front.SIDEBAR_PET_IDS).toEqual(back.SIDEBAR_PET_IDS);expect(front.SIDEBAR_PETS.find(p=>p.id===front.HOUSE_COMPANION_ID).kind).toBe("house");});
 it("does not grant the new type to old or unspecified role selections",()=>{expect(front.normalizeSidebarPetIds()).toEqual(front.LEGACY_SIDEBAR_PET_IDS);expect(back.normalizeSidebarPetIds()).toEqual(back.LEGACY_SIDEBAR_PET_IDS);expect(back.normalizeSidebarPetIds(["kabi"])).toEqual(["kabi"]);expect(back.normalizeSidebarPetIds([])).toEqual([]);});
 it("accepts an explicit house permission while filtering unknown IDs",()=>{expect(back.normalizeSidebarPetIds([back.HOUSE_COMPANION_ID,"unknown"])).toEqual([back.HOUSE_COMPANION_ID]);expect(front.normalizeSidebarPetIds([front.HOUSE_COMPANION_ID])).toEqual([front.HOUSE_COMPANION_ID]);});
});
