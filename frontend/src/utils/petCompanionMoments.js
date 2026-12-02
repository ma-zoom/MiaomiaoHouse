// Display-only companion responses. Growth, care and rewards remain server-owned.
export const PET_COMPANION_EASTER_EGGS = Object.freeze([
  {id:'companion-time',title:'分时问候',description:'健康且没有照料需求时，伙伴会随清晨、白天、傍晚和深夜换一句问候。'},
  {id:'companion-species',title:'物种悄悄话',description:'星芽的小星星、苔团的叶子、云绒的云朵、焰尾的暖光，各有一句专属台词。'},
  {id:'companion-thanks',title:'今天的谢谢',description:'今日照料已保存后，伙伴会在操作浮层里说声谢谢；离线或不适时优先显示实际状态。'},
  {id:'companion-affinity',title:'熟悉的回应',description:'亲密度达到70后，伙伴会换成更亲近的回应，不额外增加亲密度。'},
  {id:'companion-care',title:'照料回响',description:'首次确认保存后，喂食出现小餐具、洗澡出现水滴、治疗出现星光、摸头出现爱心。失败、待确认、重复核对和减少动画时不播放。'}
]);
const whispers = {
  'star-sprout':'尾巴上的小星星，也想分你一点光。',
  'moss-turtle':'给你留了一片最柔软的小叶子。',
  'cloud-puff':'攒好一小朵云，累了就靠一靠吧。',
  'ember-fox':'尾巴上的暖光，今天也为你留着。'
};
export function petCompanionPhrase({pet,online=false,loading=false,error='',daily=null,now=0}={}) {
  if (!pet) return loading?'正在寻找你的小屋伙伴…':error?'暂时无法同步小屋状态。':'还没有养成伙伴，去小屋看看吧。';
  if (!online) return '状态待同步，真实成长仍以小屋为准。';
  if (pet.stage==='egg') return '轻轻等我破壳，小屋里能看到孵化进度。';
  if (pet.sick) return '有点不舒服，能帮我治疗一下吗？';
  if (pet.needs?.includes('hungry')) return '小肚子饿啦，想吃点东西。';
  if (pet.needs?.includes('dirty')) return '想洗个香香的澡，陪我洗一洗吧。';
  const hour=Number.isFinite(now)&&now>0?new Date(now).getHours():NaN;
  const greeting=Number.isNaN(hour)?'今天也一起加油':hour>=5&&hour<11?'早上好':hour>=11&&hour<17?'午后也一起加油':hour>=17&&hour<22?'晚上好':'夜深啦，记得休息';
  const response=pet.affinity>=70?'认得你的脚步声，今天也想和你贴贴。':daily?.cared?'今天的照料收到了，谢谢你来看我。':whispers[pet.species]||'出来陪你一会儿，今天也一起加油。';
  return greeting+'，'+response;
}
export function petCareMoment(outcome,petId) {
  if (!petId||outcome?.ok!==true||outcome.replayed!==false||outcome.data?.replayed!==false||outcome.data.pet?.id!==petId) return null;
  return {feed:'snack',bathe:'droplet',treat:'sparkle',pet:'heart'}[outcome.data.action]||null;
}
