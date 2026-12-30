import { GAME_KEYS, PAGE_PATHS } from "../navigation/menuCatalog.js";

// 首次直达和恢复会话可能同时进入同一页。让两次导航都等到首个导入的样式就绪。
function sharePendingLoad(load) {
  let pending;
  return () => {
    pending ??= load().finally(() => { pending = undefined; });
    return pending;
  };
}

const pageLoaders = {
  home: () => import("../components/ClockHome.vue"),
  formatter: () => import("../components/FormatterView.vue"),
  conversion: () => import("../components/ConversionView.vue"),
  "ai-chat": () => import("../components/AiChatView.vue"),
  weather: sharePendingLoad(() => import("../components/WeatherView.vue")),
  calendar: () => import("../components/CalendarView.vue"),
  "doc-schedule": () => import("../components/DocScheduleView.vue"),
  notes: () => import("../components/NotesView.vue"),
  "personal-todo": sharePendingLoad(() => import("../components/TodoQuadrantView.vue")),
  accounting: () => import("../components/AccountingView.vue"),
  "pixel-pet": sharePendingLoad(() => import("../components/PixelPetRoomView.vue")),
  "food-wheel": () => import("../components/FoodWheelView.vue"),
  "menstrual-cycle": () => import("../components/MenstrualCycleView.vue"),
  stock: () => import("../components/StockView.vue"),
  "ai-news": () => import("../components/DailyNewsView.vue"),
  "dev-guide": () => import("../components/DeveloperGuideView.vue"),
  minesweeper: () => import("../components/MinesweeperView.vue"),
  "reaction-test": () => import("../components/ReactionTestView.vue"),
  "game-2048": () => import("../components/Game2048View.vue"),
  "sliding-puzzle": () => import("../components/SlidingPuzzleView.vue"),
  "memory-match": () => import("../components/MemoryMatchView.vue"),
  tetris: () => import("../components/TetrisView.vue"),
  "lights-out": () => import("../components/LightsOutView.vue"),
  sudoku: () => import("../components/SudokuView.vue"),
  users: () => import("../components/PermissionManagementView.vue"),
  "admin-user-data": () => import("../components/AdminUserDataView.vue")
};

// 这两页由 AppShell 常驻宿主管理，路由只标识当前位置，避免重复挂载。
export const PERSISTENT_PAGE_KEYS = Object.freeze(["text-diff", "page-cycle"]);
export const loadTextDiffPage = () => import("../components/TextDiffView.vue");
const EmptyRoute = { name: "ShellHostedRoute", render: () => null };

export function createPageRoutes(resolveComponent = (key) => pageLoaders[key]) {
  return [
    ...Object.entries(PAGE_PATHS).map(([name, path]) => ({
      name,
      path,
      component: PERSISTENT_PAGE_KEYS.includes(name) ? EmptyRoute : resolveComponent(name),
      meta: {
        requiresAuth: true,
        permissionKey: GAME_KEYS.includes(name) ? "games" : name,
        persistent: PERSISTENT_PAGE_KEYS.includes(name)
      }
    })),
    { name: "not-found", path: "/:pathMatch(.*)*", component: EmptyRoute, meta: { requiresAuth: true } }
  ];
}
