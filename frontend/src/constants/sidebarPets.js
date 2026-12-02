export const HOUSE_COMPANION_ID = "house-companion";
export const SIDEBAR_PETS = Object.freeze([
  { id: HOUSE_COMPANION_ID, displayName: "我的养成伙伴", description: "展示当前账号小屋中选定的真实养成伙伴。", kind: "house" },
  {
    id: "yier-bubu",
    displayName: "Yier & Bubu",
    description: "陪伴在侧边栏里的双人宠物伙伴。",
    spritesheetSrc: "/pets/yier-bubu/spritesheet.webp"
  },
  {
    id: "kabi",
    displayName: "卡比兽",
    description: "贪睡贪吃苹果的卡比兽。",
    spritesheetSrc: "/pets/kabi/spritesheet.webp"
  },
  {
    id: "pearl-idol",
    displayName: "萨勒芬妮Q版",
    description: "基于水下角色参考设计的 Q 版伙伴。",
    spritesheetSrc: "/pets/pearl-idol/spritesheet.webp"
  },
  {
    id: "tide-muse",
    displayName: "萨勒芬妮",
    description: "优雅的海洋精灵伙伴。",
    spritesheetSrc: "/pets/tide-muse/spritesheet.webp"
  },
  {
    id: "mini-elon",
    displayName: "Mini Elon",
    description: "What did you get done today?",
    spritesheetSrc: "/pets/mini-elon/spritesheet.webp"
  }
]);

export const SIDEBAR_PET_IDS = Object.freeze(SIDEBAR_PETS.map((pet) => pet.id));

export const LEGACY_SIDEBAR_PET_IDS = Object.freeze(SIDEBAR_PET_IDS.filter(id => id !== HOUSE_COMPANION_ID));

export function normalizeSidebarPetIds(value, fallback = LEGACY_SIDEBAR_PET_IDS) {
  const source = Array.isArray(value) ? value : fallback;
  return SIDEBAR_PET_IDS.filter((id) => source.includes(id));
}
