const PRETTIER_OPTIONS = {
  printWidth: 100,
  tabWidth: 2,
  useTabs: false
};

function unwrapPlugin(module) {
  return module.default ?? module;
}

async function formatWithPrettier(source, parser, pluginLoaders, options = {}) {
  const [prettierModule, ...pluginModules] = await Promise.all([
    import("prettier/standalone"),
    ...pluginLoaders.map((loadPlugin) => loadPlugin())
  ]);

  return prettierModule.format(source, {
    ...PRETTIER_OPTIONS,
    ...options,
    parser,
    plugins: pluginModules.map(unwrapPlugin)
  });
}

export async function formatCode(type, source) {
  switch (type) {
    case "html":
      return formatWithPrettier(source, "html", [() => import("prettier/plugins/html")], {
        htmlWhitespaceSensitivity: "css"
      });
    case "json": {
      const parsed = JSON.parse(source);
      return `${JSON.stringify(parsed, null, 2)}\n`;
    }
    case "javascript":
      return formatWithPrettier(source, "babel", [
        () => import("prettier/plugins/babel"),
        () => import("prettier/plugins/estree")
      ], {
        semi: true,
        singleQuote: false
      });
    case "xml":
      return formatWithPrettier(source, "xml", [() => import("@prettier/plugin-xml")], {
        xmlQuoteAttributes: "double",
        xmlSelfClosingSpace: true,
        xmlWhitespaceSensitivity: "ignore"
      });
    case "sql": {
      const { format } = await import("sql-formatter");
      return `${format(source, {
        language: "sql",
        tabWidth: 2,
        keywordCase: "upper",
        linesBetweenQueries: 2
      }).trim()}\n`;
    }
    case "java":
      return formatWithPrettier(source, "java", [() => import("prettier-plugin-java")]);
    default:
      throw new Error("暂不支持该格式类型。");
  }
}

