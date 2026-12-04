import { GAME_KEYS } from "./menuCatalog.js";

// 各页面保留原来的 props / emits，布局层只负责把共享上下文接到路由组件。
export function createPageBindings(key, context) {
  const { sessionToken, storageScope, currentUser, canAccess, navigate } = context;
  const token = { sessionToken };
  const scoped = { sessionToken, storageScope };
  if (GAME_KEYS.includes(key)) {
    return { props: { ...token, canViewLeaderboard: context.canViewGameLeaderboards }, events: {} };
  }
  const props = {
    home: { ...scoped, sessionIdleMinutes: context.sessionIdleMinutes, canManageHolidays: context.canManageHolidays,
      currentUser, petSession: context.petSession, weatherSession: context.weatherSession, petActive: context.petActive },
    formatter: {},
    conversion: token,
    "ai-chat": token,
    weather: { ...scoped, weatherSession: context.weatherSession },
    "doc-schedule": { ...scoped, fluidBackgroundEnabled: context.docScheduleFluidBackgroundEnabled },
    notes: { ...token, userId: Number(currentUser?.id) },
    "personal-todo": { ...scoped, notificationTarget: context.todoNotificationTarget,
      canSwitchToAccounting: canAccess("accounting"), canSwitchToWeather: canAccess("weather") },
    accounting: { ...scoped, canSwitchToTodo: canAccess("personal-todo") },
    "pixel-pet": { ...scoped, userId: currentUser?.id, petSession: context.petSession,
      focusRequest: context.petFocusRequest, weatherSession: context.weatherSession },
    "food-wheel": scoped,
    "menstrual-cycle": { ...token, currentUser },
    stock: scoped,
    "ai-news": scoped,
    "dev-guide": token,
    users: { ...token, currentUser },
    "admin-user-data": token
  };
  const events = {
    home: { openPetRoom: context.openPetRoom, viewWeather: () => navigate("weather"), navigate,
      refreshUser: context.refreshUser },
    "personal-todo": { switchToAccounting: () => navigate("accounting"), switchToWeather: () => navigate("weather") },
    "doc-schedule": { toggleFluidBackground: context.toggleDocScheduleFluidBackground },
    accounting: { switchToTodo: () => navigate("personal-todo") },
    "menstrual-cycle": { clearData: context.openMenstrualClear },
    users: { refreshMenus: context.refreshMenus, refreshUser: context.refreshUser }
  };
  return { props: props[key] || {}, events: events[key] || {} };
}
