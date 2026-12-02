export const CLASSIC_PET_SIZE=76;
const characters=[
 {classicType:"pony",name:"神奇小马",description:"熟悉的小马来到院子，围巾和彩虹好心情一起带来了。",color:"#b99ed0",greet:["嗒嗒嗒，小马来陪你啦！","今天也带着彩虹好心情。"],play:["小蹄子踩踩，把烦恼都踩跑！","嘿嘿，围巾都跟着跳起来了。"]},
 {classicType:"cat",name:"小猫",description:"喜欢晒太阳的小猫，已经在院子里找好舒服的位置。",color:"#e6b077",greet:["喵，你来啦，给你留了晒太阳的位置。","呼噜呼噜，今天也一起放松吧。"],play:["喵呜，好痒！再陪本猫玩一会儿。","尾巴晃晃，偷偷跟你击个掌。"]},
 {classicType:"dino",name:"小恐龙",description:"精神满满的小恐龙，想和你一起在草坪上散散步。",color:"#8fbf91",greet:["嗷呜，小恐龙在这里等你！","伸个懒腰，和我一起散步吧。"],play:["嗷呜，短短的小手也要和你击掌！","尾巴摇摇，把烦恼扫走啦。"]},
 {classicType:"dog",name:"小狗",description:"总是摇着尾巴的小狗，见到你就有好心情。",color:"#ddb387",greet:["汪汪！今天也见到你啦！","尾巴摇呀摇，要和你一起玩。"],play:["汪！开心得想在草坪上转一圈！","小爪子递给你，我们是好朋友啦。"]},
 {classicType:"transformer",name:"变形金刚",description:"可靠的经典机器人，也会在小院里放松和招呼朋友。",color:"#8faed3",greet:["伙伴已到位，今天一起出发！","能量充足，随时陪你散步。"],play:["能量核心闪闪，快乐充能完成！","汽车人，变形！再给你一个机械击掌。"]}
];
export const CLASSIC_PETS=Object.freeze(characters.map(item=>Object.freeze({...item,id:"classic-"+item.classicType,kind:"classic",stage:"adult",adoptionNo:0,greet:Object.freeze(item.greet),play:Object.freeze(item.play)})));
export function getClassicCompanion(id){return CLASSIC_PETS.find(item=>item.id===id)||null;}
export function isClassicCompanion(pet){const companion=getClassicCompanion(pet?.id);return !!companion&&pet.kind==="classic"&&companion.classicType===pet.classicType;}
export function classicCompanionLines(pet,kind){const companion=getClassicCompanion(pet?.id);return companion?.[kind]||companion?.greet||[];}
