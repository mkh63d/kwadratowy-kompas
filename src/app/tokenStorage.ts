import type { TokenStorage } from "@convex-dev/auth/react";

const PROBE_KEY = "__kompasStorageProbe";
// About the size of a token, so that nearly full storage fails here and not during sign-in.
const PROBE_VALUE = "x".repeat(4096);

function memoryStorage(): TokenStorage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

// undefined keeps the library's localStorage; it syncs tabs only when it holds that very object.
export function fallbackTokenStorage(): TokenStorage | undefined {
  try {
    // Reading the property already throws when the browser blocks site data.
    window.localStorage.setItem(PROBE_KEY, PROBE_VALUE);
    window.localStorage.removeItem(PROBE_KEY);
    return undefined;
  } catch {
    return memoryStorage();
  }
}
