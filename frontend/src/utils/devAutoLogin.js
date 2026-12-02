import { generateDynamicToken } from "./dynamicToken.js";

function readFlag(value) {
  return ["1", "true", "yes", "on"].includes(String(value || "").trim().toLowerCase());
}

export function getDevAutoLoginCredentials() {
  if (!import.meta.env.DEV || !readFlag(import.meta.env.VITE_AUTO_LOGIN)) {
    return null;
  }

  const username = String(import.meta.env.VITE_AUTO_LOGIN_USERNAME || "MAMA").trim() || "MAMA";
  const password = String(import.meta.env.VITE_AUTO_LOGIN_PASSWORD || "");

  if (username.toUpperCase() === "MAMA") {
    return {
      username,
      dynamicToken: generateDynamicToken(),
      password
    };
  }

  if (!password) {
    return null;
  }

  return {
    username,
    dynamicToken: "",
    password
  };
}
