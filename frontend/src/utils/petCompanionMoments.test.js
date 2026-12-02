import {describe,it,expect} from 'vitest';
import {PET_COMPANION_EASTER_EGGS,petCompanionPhrase,petCareMoment} from './petCompanionMoments.js';
import {PET_EASTER_EGGS} from './petEasterEggs.js';
const pet={id:'companion-a',species:'star-sprout',stage:'adult',affinity:30,sick:false,needs:[]};
const time=hour=>new Date(2026,9,19,hour).getTime();
const phrase=(extra={})=>petCompanionPhrase({pet,online:true,now:time(8),...extra});
const saved=(action='feed')=>({ok:true,replayed:false,data:{replayed:false,action,pet:{id:pet.id}}});
describe('display-only companion moments',()=>{
 it('documents 13 distinct garden and companion eggs',()=>{const eggs=[...PET_EASTER_EGGS,...PET_COMPANION_EASTER_EGGS];expect(PET_COMPANION_EASTER_EGGS).toHaveLength(5);expect(eggs).toHaveLength(13);expect(new Set(eggs.map(e=>e.id)).size).toBe(13);});
 it('distinguishes loading, empty and unavailable houses',()=>{expect(petCompanionPhrase({loading:true})).toContain('正在寻找');expect(petCompanionPhrase()).toContain('还没有');expect(petCompanionPhrase({error:'offline'})).toContain('无法同步');});
 it('puts offline and real needs before gratitude or affection',()=>{const close={...pet,affinity:90,needs:['dirty','hungry']};expect(phrase({pet:close,online:false,daily:{cared:true}})).toContain('待同步');expect(phrase({pet:{...close,stage:'egg',sick:true},daily:{cared:true}})).toContain('破壳');expect(phrase({pet:{...close,sick:true},daily:{cared:true}})).toContain('治疗');expect(phrase({pet:close,daily:{cared:true}})).toContain('想吃');expect(phrase({pet:{...close,needs:['dirty']},daily:{cared:true}})).toContain('洗');});
 it.each([[8,'早上好'],[14,'午后'],[19,'晚上好'],[23,'夜深']])('uses the displayed local hour (%s)',(hour,greeting)=>{expect(phrase({now:time(hour)})).toContain(greeting);});
 it('handles missing clock and unknown species without inventing needs',()=>{expect(phrase({now:NaN,pet:{...pet,species:'old-species'}})).toContain('今天也一起加油');});
 it('gives four species distinct healthy messages',()=>{const types=['star-sprout','moss-turtle','cloud-puff','ember-fox'];expect(new Set(types.map(species=>phrase({pet:{...pet,species}}))).size).toBe(4);});
 it('thanks only confirmed daily care and reserves the close response for affinity 70',()=>{expect(phrase({daily:{cared:false}})).not.toContain('照料收到了');expect(phrase({daily:{cared:true}})).toContain('照料收到了');expect(phrase({pet:{...pet,affinity:69}})).not.toContain('认得');expect(phrase({pet:{...pet,affinity:70}})).toContain('认得');});
 it('does not mutate the summary while deriving text',()=>{const frozen=Object.freeze({...pet,needs:Object.freeze([])}),daily=Object.freeze({cared:true});expect(()=>phrase({pet:frozen,daily})).not.toThrow();expect(frozen).toEqual(pet);expect(daily).toEqual({cared:true});});
 it.each([['feed','snack'],['bathe','droplet'],['treat','sparkle'],['pet','heart']])('reacts only to a confirmed matching %s',(action,moment)=>{expect(petCareMoment(saved(action),pet.id)).toBe(moment);});
 it('does not celebrate pending, failed, replayed, mismatched or incomplete results',()=>{expect(petCareMoment(null,pet.id)).toBeNull();expect(petCareMoment({ok:false},pet.id)).toBeNull();expect(petCareMoment({...saved(),replayed:true},pet.id)).toBeNull();expect(petCareMoment({...saved(),data:{...saved().data,replayed:true}},pet.id)).toBeNull();expect(petCareMoment({...saved(),data:{action:'feed',pet:{id:pet.id}}},pet.id)).toBeNull();expect(petCareMoment(saved(),'another-pet')).toBeNull();expect(petCareMoment(saved('rename'),pet.id)).toBeNull();});
});
