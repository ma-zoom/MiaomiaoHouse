export const DEFAULT_HOME_PREFERENCES = Object.freeze({
  fluidBackgroundEnabled: true
});

export function normalizeHomePreferences(input) {
  if (!input || typeof input !== "object" || typeof input.fluidBackgroundEnabled !== "boolean") {
    throw new Error("请选择是否启用流体动态背景。");
  }

  return {
    fluidBackgroundEnabled: input.fluidBackgroundEnabled
  };
}
