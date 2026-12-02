export function normalizeStorageScope(scope) {
  return String(scope || "anonymous").trim().toLowerCase() || "anonymous";
}

export function getScopedStorageKey(baseKey, scope) {
  return `${baseKey}:${normalizeStorageScope(scope)}`;
}

export function getStorageItem(key) {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function setStorageItem(key, value) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Keep the current in-memory state when storage is unavailable.
  }
}

export function removeStorageItem(key) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.removeItem(key);
  } catch {
    // The key is already inaccessible, so there is nothing else to clear.
  }
}

export function getScopedStorageItem(baseKey, scope) {
  return getStorageItem(getScopedStorageKey(baseKey, scope));
}

export function setScopedStorageItem(baseKey, scope, value) {
  setStorageItem(getScopedStorageKey(baseKey, scope), value);
}

export function removeScopedStorageItem(baseKey, scope) {
  removeStorageItem(getScopedStorageKey(baseKey, scope));
}
