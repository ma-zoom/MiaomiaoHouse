import { defineAsyncComponent, markRaw } from "vue";
import {
  ArrowLeftRight, BadgeDollarSign, Blocks, Bomb, BookOpen, Braces, Brain, BriefcaseBusiness,
  BusFront, CalendarDays, CalendarHeart, ChartNoAxesCombined, CircleHelp, CloudSun, Coffee,
  Database, Egg, Ellipsis, FileDiff, Folder, Gamepad2, Gift, Grid2x2, Grid3x3, HeartPulse,
  Home, House, Lightbulb, ListChecks, MessageSquareText, Newspaper, Notebook, NotebookPen,
  Package, Puzzle, Settings, ShoppingBag, Sparkles, TrendingUp, Trophy, Users, Utensils,
  WalletCards, Wrench, Zap
} from "@lucide/vue";

// 默认菜单和分类直接渲染。仅当实际展示自定义名称时才加载完整的 Lucide 导出（含旧别名）。
function createIconResolver(icons, fallback) {
  const customIcons = new Map();
  return (name) => {
    if (typeof name !== "string" || !/^[A-Z]/.test(name)) return fallback;
    if (Object.hasOwn(icons, name)) return icons[name];
    if (!customIcons.has(name)) {
      const component = defineAsyncComponent({
        async loader() {
          try {
            // 独立加载包内已合并的版本，避免 Vite 把各页面共用的 ESM 图标拆成大量小请求。
            const catalog = await import("@lucide/vue/dist/cjs/lucide-vue.js");
            return Object.hasOwn(catalog, name) && typeof catalog[name] === "function"
              ? catalog[name]
              : fallback;
          } catch (error) {
            console.warn("自定义图标加载失败", error);
            return fallback;
          }
        },
        loadingComponent: fallback,
        delay: 0
      });
      customIcons.set(name, markRaw(component));
    }
    return customIcons.get(name);
  };
}

export function createMenuIconResolver() {
  return createIconResolver({
    ArrowLeftRight, Blocks, Bomb, BookOpen, Braces, Brain, CalendarDays, CalendarHeart, CloudSun,
    Coffee, Database, Egg, FileDiff, Folder, Gamepad2, Grid2x2, Grid3x3, Home, Lightbulb, ListChecks,
    MessageSquareText, Newspaper, Notebook, NotebookPen, Puzzle, Settings, Sparkles, TrendingUp,
    Trophy, Users, WalletCards, Wrench, Zap
  }, Folder);
}

export function createCategoryIconResolver() {
  return createIconResolver({
    BadgeDollarSign, BookOpen, BriefcaseBusiness, BusFront, ChartNoAxesCombined, Coffee,
    Ellipsis, Gamepad2, Gift, HeartPulse, House, Package, ShoppingBag, Utensils
  }, CircleHelp);
}
