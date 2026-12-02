module.exports = {
  content: ["./index.html", "./src/**/*.{vue,js}"],
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "Inter",
          "ui-sans-serif",
          "system-ui",
          "Segoe UI",
          "Microsoft YaHei",
          "sans-serif"
        ]
      },
      boxShadow: {
        soft: "0 18px 50px rgba(15, 23, 42, 0.08)"
      }
    }
  },
  daisyui: {
    themes: [
      {
        maLight: {
          primary: "#0f766e",
          secondary: "#fb7185",
          accent: "#f59e0b",
          neutral: "#1f2937",
          "base-100": "#ffffff",
          "base-200": "#f6f8fb",
          "base-300": "#d8dee8",
          info: "#0ea5e9",
          success: "#10b981",
          warning: "#f59e0b",
          error: "#ef4444"
        }
      },
      {
        maDark: {
          primary: "#2dd4bf",
          "primary-content": "#042f2e",
          secondary: "#fb7185",
          accent: "#fbbf24",
          neutral: "#cbd5e1",
          "base-100": "#111827",
          "base-200": "#0f172a",
          "base-300": "#334155",
          "base-content": "#e2e8f0",
          info: "#38bdf8",
          success: "#34d399",
          warning: "#fbbf24",
          error: "#f87171"
        }
      }
    ],
    darkTheme: "maDark"
  },
  plugins: [require("daisyui")]
};
