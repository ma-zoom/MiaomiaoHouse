export const GAME_PERMISSION_KEY = "games";
export const GAME_LEADERBOARD_PERMISSION_KEY = "games-leaderboard";
export const GAME_KEYS = ["minesweeper", "reaction-test", "game-2048", "sliding-puzzle", "memory-match", "tetris", "lights-out", "sudoku"];
export const LEGACY_GAME_MENU_KEYS = new Set([
  ...GAME_KEYS,
  ...GAME_KEYS.map((key) => `${key}-leaderboard`)
]);

export const DEFAULT_MENU_CATALOG = [
  {
    key: "home",
    path: "/",
    label: "主页",
    description: "时钟与日历",
    type: "page",
    icon: "Home"
  },
  {
    key: "holiday-override-edit",
    path: "",
    parentKey: "home",
    label: "日历：假期设置操作",
    description: "控制是否可以在日历中新增、修改或删除公司假期与排班",
    type: "action",
    visibleInSidebar: false,
    icon: "Settings"
  },
  {
    key: GAME_PERMISSION_KEY,
    path: "",
    label: "小游戏",
    description: "控制是否可以访问全部休闲小游戏",
    type: "page",
    visibleInSidebar: false,
    icon: "Coffee"
  },
  {
    key: GAME_LEADERBOARD_PERMISSION_KEY,
    path: "",
    parentKey: GAME_PERMISSION_KEY,
    label: "小游戏：查看排行榜",
    description: "控制是否可以查看全部小游戏的用户排行榜",
    type: "action",
    visibleInSidebar: false,
    icon: "Trophy"
  },
  {
    key: "minesweeper",
    path: "/minesweeper",
    parentKey: GAME_PERMISSION_KEY,
    label: "扫雷游戏",
    description: "隐藏的休闲扫雷页面",
    type: "page",
    visibleInSidebar: false,
    icon: "Bomb"
  },
  {
    key: "reaction-test",
    path: "/reaction-test",
    parentKey: GAME_PERMISSION_KEY,
    label: "反应力测试",
    description: "隐藏的休闲反应力测试页面",
    type: "page",
    visibleInSidebar: false,
    icon: "Zap"
  },
  {
    key: "game-2048",
    path: "/2048",
    parentKey: GAME_PERMISSION_KEY,
    label: "2048",
    description: "隐藏的休闲 2048 页面",
    type: "page",
    visibleInSidebar: false,
    icon: "Grid2x2"
  },
  {
    key: "sliding-puzzle",
    path: "/sliding-puzzle",
    parentKey: GAME_PERMISSION_KEY,
    label: "数字华容道",
    description: "隐藏的休闲数字华容道页面",
    type: "page",
    visibleInSidebar: false,
    icon: "Puzzle"
  },
  {
    key: "memory-match",
    path: "/memory-match",
    parentKey: GAME_PERMISSION_KEY,
    label: "记忆翻牌",
    description: "隐藏的休闲记忆翻牌配对页面",
    type: "page",
    visibleInSidebar: false,
    icon: "Brain"
  },
  {
    key: "tetris",
    path: "/tetris",
    parentKey: GAME_PERMISSION_KEY,
    label: "俄罗斯方块",
    description: "隐藏的休闲俄罗斯方块页面",
    type: "page",
    visibleInSidebar: false,
    icon: "Blocks"
  },
  {
    key: "lights-out",
    path: "/lights-out",
    parentKey: GAME_PERMISSION_KEY,
    label: "点灯谜题",
    description: "隐藏的休闲点灯谜题页面",
    type: "page",
    visibleInSidebar: false,
    icon: "Lightbulb"
  },
  {
    key: "sudoku",
    path: "/sudoku",
    parentKey: GAME_PERMISSION_KEY,
    label: "数独谜题",
    description: "隐藏的休闲数独谜题页面",
    type: "page",
    visibleInSidebar: false,
    icon: "Grid3x3"
  },
  {
    key: "daily",
    path: "",
    label: "日常工作",
    description: "日报、天气、饮食和资讯",
    type: "group",
    icon: "Folder"
  },
  {
    key: "doc-schedule",
    path: "/doc-schedule",
    parentKey: "daily",
    label: "工作日报",
    description: "直接打字记录。Ctrl+回车新建行，回车普通换行。",
    type: "page",
    icon: "Notebook"
  },
  {
    key: "calendar",
    path: "/calendar",
    parentKey: "daily",
    label: "日历",
    description: "按年、月、周、日查看日期、班休和待办",
    type: "page",
    icon: "CalendarDays"
  },
  {
    key: "personal-todo",
    path: "/personal-todo",
    parentKey: "daily",
    label: "个人待办",
    description: "四象限个人待办管理，按天记录",
    type: "page",
    icon: "ListChecks"
  },
  {
    key: "notes",
    path: "/notes",
    parentKey: "daily",
    label: "记事本",
    description: "随手记录，自动保存与分级标题",
    type: "page",
    icon: "NotebookPen"
  },
  {
    key: "accounting",
    path: "/accounting",
    parentKey: "daily",
    label: "日常记账",
    description: "快捷记录收支，按日期查看账单",
    type: "page",
    icon: "WalletCards"
  },
  {
    key: "menstrual-cycle",
    path: "/menstrual-cycle",
    parentKey: "daily",
    label: "经期记录",
    description: "本人经期、每日感受与历史记录",
    type: "page",
    icon: "CalendarHeart"
  },
  {
    key: "weather",
    path: "/weather",
    parentKey: "daily",
    label: "天气预报",
    description: "实时天气与未来七天预测",
    type: "page",
    icon: "CloudSun"
  },
  {
    key: "pixel-pet",
    path: "/pixel-pet",
    parentKey: "daily",
    label: "宠物小屋",
    description: "从神秘蛋开始，陪伴像素小伙伴成长",
    type: "page",
    icon: "Egg"
  },
  {
    key: "food-wheel",
    path: "/food-wheel",
    parentKey: "daily",
    label: "今日吃什么",
    description: "转盘随机决定今天吃什么，支持自定义和随机食谱",
    type: "page",
    icon: "Sparkles"
  },
  {
    key: "ai-news",
    path: "/ai-news",
    parentKey: "daily",
    label: "AI早报",
    description: "每日最新 AI 行业动态与前沿技术资讯",
    type: "page",
    icon: "Newspaper"
  },
  {
    key: "dev-guide",
    path: "/dev-guide",
    parentKey: "daily",
    label: "开发指南",
    description: "OpenCode 快捷键与 Git 约定式提交速查",
    type: "page",
    icon: "BookOpen"
  },
  {
    key: "tools",
    path: "",
    label: "工具箱",
    description: "AI 对话、格式化和单位转化",
    type: "group",
    icon: "Wrench"
  },
  {
    key: "ai-chat",
    path: "/ai-chat",
    parentKey: "tools",
    label: "AI 对话",
    description: "使用 DeepSeek 或智谱 GLM 进行多轮对话",
    type: "page",
    icon: "MessageSquareText"
  },
  {
    key: "formatter",
    path: "/formatter",
    parentKey: "tools",
    label: "格式化",
    description: "代码与数据格式化",
    type: "page",
    icon: "Braces"
  },
  {
    key: "text-diff",
    path: "/text-diff",
    parentKey: "tools",
    label: "差异对比",
    description: "文本、JSON、Java 与 LotusScript 代码差异比较及定位",
    type: "page",
    icon: "FileDiff"
  },
  {
    key: "conversion",
    path: "/conversion",
    parentKey: "tools",
    label: "转化",
    description: "常用单位、时间与数字转化",
    type: "page",
    icon: "ArrowLeftRight"
  },
  {
    key: "page-cycle",
    path: "/page-cycle",
    parentKey: "tools",
    label: "页面周期访问",
    description: "在当前页面内按配置打开、停留和关闭文章",
    type: "page",
    icon: "BookOpen"
  },
  {
    key: "market",
    path: "",
    label: "行情数据",
    description: "股票与基金行情",
    type: "group",
    icon: "TrendingUp"
  },
  {
    key: "stock",
    path: "/stock",
    parentKey: "market",
    label: "股票实时",
    description: "实时查看指定的股票趋势走向与日K行情",
    type: "page",
    visibleInSidebar: false,
    icon: "TrendingUp"
  },
  {
    key: "system",
    path: "",
    label: "系统管理",
    description: "用户、角色与权限配置",
    type: "group",
    icon: "Settings"
  },
  {
    key: "admin-user-data",
    path: "/admin/user-data",
    parentKey: "system",
    label: "用户数据",
    description: "只读查看全体用户的日报、待办与记账数据",
    type: "page",
    icon: "Database"
  },
  {
    key: "users",
    path: "/users",
    parentKey: "system",
    label: "权限管理",
    description: "管理用户、角色和菜单权限",
    type: "page",
    icon: "Users"
  }
];

// 路径由前端页面注册表固定；后台只调整菜单展示和角色布局。
export const PAGE_PATHS = Object.freeze(Object.fromEntries(
  DEFAULT_MENU_CATALOG.filter((item) => item.path).map((item) => [item.key, item.path])
));

export function createDefaultMenuCatalog(resolveIcon = (name) => name) {
  return DEFAULT_MENU_CATALOG.map((item) => ({ ...item, icon: resolveIcon(item.icon) }));
}

export function mergeMenuCatalog(menus, resolveIcon = (name) => name, report = () => {}) {
  const defaults = createDefaultMenuCatalog(resolveIcon);
  const result = [];
  const seen = new Set();
  for (const menu of menus) {
    if (!menu?.key || seen.has(menu.key) || LEGACY_GAME_MENU_KEYS.has(menu.key)) continue;
    if (!Object.hasOwn(PAGE_PATHS, menu.key) && (menu.path || menu.type === "page")
      && ![GAME_PERMISSION_KEY, GAME_LEADERBOARD_PERMISSION_KEY].includes(menu.key)) {
      report(`菜单 ${menu.key} 没有对应的本地页面，已忽略。`);
      continue;
    }
    const path = Object.hasOwn(PAGE_PATHS, menu.key) ? PAGE_PATHS[menu.key] : "";
    if (menu.path && menu.path !== path) report(`菜单 ${menu.key} 的路径与本地页面不一致，使用 ${path}。`);
    seen.add(menu.key);
    result.push({
      ...menu,
      path,
      parentKey: menu.parentKey || undefined,
      visibleInSidebar: [GAME_PERMISSION_KEY, GAME_LEADERBOARD_PERMISSION_KEY].includes(menu.key)
        ? false : menu.visibleInSidebar !== 0 && menu.visibleInSidebar !== false,
      icon: resolveIcon(menu.icon)
    });
  }
  if (!seen.has("dev-guide")) {
    const index = result.findIndex((item) => item.key === "tools");
    result.splice(index >= 0 ? index : result.length, 0, defaults.find((item) => item.key === "dev-guide"));
  }
  if (!seen.has("home")) result.unshift(defaults.find((item) => item.key === "home"));
  const leaderboardIndex = result.findIndex((item) => item.key === GAME_LEADERBOARD_PERMISSION_KEY);
  const gamesIndex = result.findIndex((item) => item.key === GAME_PERMISSION_KEY);
  const insertIndex = leaderboardIndex >= 0 ? leaderboardIndex + 1 : gamesIndex >= 0 ? gamesIndex + 1 : 1;
  result.splice(insertIndex, 0, ...defaults.filter((item) => GAME_KEYS.includes(item.key)));
  return result;
}
