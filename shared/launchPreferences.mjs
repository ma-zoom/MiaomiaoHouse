export const MOBILE_START_PAGES = [
  { key: "home", label: "主页" },
  { key: "weather", label: "天气预报" },
  { key: "personal-todo", label: "个人待办" },
  { key: "accounting", label: "日常记账" }
];
export const DEFAULT_MOBILE_START_PAGE = "personal-todo";
export function normalizeLaunchPreferences(input) {
  if (!input || !MOBILE_START_PAGES.some(page => page.key === input.mobileStartPage)) {
    throw new Error("请选择主页、天气预报、个人待办或日常记账。");
  }
  return { mobileStartPage: input.mobileStartPage };
}
