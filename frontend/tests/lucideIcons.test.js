import test from "node:test";
import assert from "node:assert/strict";
import { h } from "vue";
import { renderToString } from "vue/server-renderer";
import * as icons from "@lucide/vue";
import { MENU_CATALOG } from "../../backend/src/roleService.js";
import { DEFAULT_ACCOUNTING_CATEGORIES } from "../../backend/src/accountingStore.js";
import { DEFAULT_MENU_CATALOG } from "../src/navigation/menuCatalog.js";
import { createCategoryIconResolver, createMenuIconResolver } from "../src/utils/lucideIcons.js";

test("every built-in menu and category resolves directly without the async catalog", () => {
  const menu = createMenuIconResolver();
  const category = createCategoryIconResolver();
  for (const name of [...DEFAULT_MENU_CATALOG.map((m) => m.icon), ...MENU_CATALOG.map((m) => m.iconName)]) {
    assert.equal(menu(name), icons[name], name);
  }
  for (const { icon } of DEFAULT_ACCOUNTING_CATEGORIES) {
    assert.equal(category(icon), icons[icon], icon);
  }
});

function render(icon) {
  return renderToString(h(icon, { size: 18, class: "test-icon", "aria-hidden": "true" }));
}

test("custom icons and legacy aliases keep their SVG and attributes across renders", async () => {
  for (const resolve of [createMenuIconResolver(), createCategoryIconResolver()]) {
    for (const name of ["Telescope", "AlarmCheck", "LucideRocket"]) {
      const icon = resolve(name);
      assert.equal(icon, resolve(name));
      assert.equal(await render(icon), await render(icons[name]));
    }
  }
});

test("unknown names preserve the distinct menu and transaction fallback icons", async () => {
  const menu = createMenuIconResolver();
  const category = createCategoryIconResolver();
  for (const name of [null, "", "MissingIconForTest", "__proto__", "toString", "createLucideIcon"]) {
    assert.equal(await render(menu(name)), await render(icons.Folder));
    assert.equal(await render(category(name)), await render(icons.CircleHelp));
  }
});
