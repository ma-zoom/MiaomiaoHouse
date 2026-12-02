// Species is stored in pet_json; existing star-sprout saves need no migration.
export const PET_SPECIES = Object.freeze([
  Object.freeze({id:"star-sprout",label:"星芽兽",defaultName:"星芽",eggLabel:"星纹蛋",featureLabel:"长尾巴",adultTrait:"成年后有星星尾巴",description:"小耳朵像嫩芽，长大后尾巴会点亮星星。",eggShell:"#f1dcb8",eggPatch:"#b1cdb1",eggMark:"#8e779f"}),
  Object.freeze({id:"moss-turtle",label:"苔团龟",defaultName:"苔团",eggLabel:"叶纹蛋",featureLabel:"叶壳",adultTrait:"成年后叶壳会开出小花",description:"背着软软的叶壳，头顶嫩芽会慢慢开花。",eggShell:"#dce6bd",eggPatch:"#91b88b",eggMark:"#5e8870"}),
  Object.freeze({id:"cloud-puff",label:"云绒灵",defaultName:"云绒",eggLabel:"云纹蛋",featureLabel:"云翼",adultTrait:"成年后会展开蓬松云翼",description:"像一小团天空，随着成长长出柔软的云翼。",eggShell:"#d6e7f2",eggPatch:"#9ebddc",eggMark:"#6e8eb9"}),
  Object.freeze({id:"ember-fox",label:"焰尾狐",defaultName:"焰尾",eggLabel:"焰纹蛋",featureLabel:"蓬松尾巴",adultTrait:"成年后尾尖会亮起暖暖的焰纹",description:"暖橙色的小狐狸，大尾巴上的焰纹会慢慢亮起来。",eggShell:"#f4dcc4",eggPatch:"#e4a176",eggMark:"#ba705d"})
]);
export function getPixelPetSpecies(id){return PET_SPECIES.find(item=>item.id===id)||PET_SPECIES[0];}
// Under the household lock, prefer unseen species, then balance the collection.
export function nextPixelPetSpecies(pets,random=Math.random){
  if(!pets.length)return PET_SPECIES[0].id;
  const counts=new Map(PET_SPECIES.map(item=>[item.id,0]));
  for(const pet of pets){const id=getPixelPetSpecies(pet.species).id;counts.set(id,counts.get(id)+1);}
  const minimum=Math.min(...counts.values()),candidates=PET_SPECIES.filter(item=>counts.get(item.id)===minimum);
  const previous=getPixelPetSpecies(pets.at(-1).species).id,alternatives=candidates.filter(item=>item.id!==previous);
  const choices=alternatives.length?alternatives:candidates;
  return choices[Math.floor(random()*choices.length)].id;
}
