import { useSyncExternalStore } from "react";
import { english } from "./locales/en";
export type Language = "zh" | "en";
export type Theme = "light" | "dark" | "system";
export type DefaultDocFormat = "txt" | "md";
export type DefaultDocSize = "medium" | "large";
export type DefaultViewMode = "canvas" | "tree";
export type Preferences = {
  language: Language;
  theme: Theme;
  defaultDocFormat: DefaultDocFormat;
  defaultDocSize: DefaultDocSize;
  defaultViewMode: DefaultViewMode;
};
const key = "yua-preferences";
function read(): Preferences {
  const params = new URLSearchParams(location.search);
  const queryLang = params.get("lang");
  const queryTheme = params.get("theme");
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    if (value && typeof value === "object")
      return {
        language: value.language === "en" ? "en" : "zh",
        theme: ["dark", "light", "system"].includes(value.theme)
          ? value.theme
          : "system",
        defaultDocFormat: value.defaultDocFormat === "md" ? "md" : "txt",
        defaultDocSize: value.defaultDocSize === "large" ? "large" : "medium",
        defaultViewMode: value.defaultViewMode === "tree" ? "tree" : "canvas",
      };
  } catch {}
  return {
    language: queryLang === "en" ? "en" : "zh",
    theme:
      queryTheme === "dark" || queryTheme === "light" || queryTheme === "system"
        ? queryTheme
        : "system",
    defaultDocFormat: "txt",
    defaultDocSize: "medium",
    defaultViewMode: "canvas",
  };
}
let preferences = read();
const listeners = new Set<() => void>();
const media = matchMedia("(prefers-color-scheme: dark)");
function apply() {
  document.documentElement.lang =
    preferences.language === "zh" ? "zh-CN" : "en";
  const resolved =
    preferences.theme === "system"
      ? media.matches
        ? "dark"
        : "light"
      : preferences.theme;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"]',
  );
  if (meta) meta.content = resolved === "dark" ? "#0b111e" : "#efefef";
}
apply();
media.addEventListener("change", () => {
  apply();
  listeners.forEach((fn) => fn());
});
window.addEventListener("storage", (event) => {
  if (event.key === key) {
    preferences = read();
    apply();
    listeners.forEach((fn) => fn());
  }
});
export function getPreferences(): Preferences {
  return preferences;
}
export function setPreferences(next: Partial<Preferences>) {
  preferences = { ...preferences, ...next };
  try {
    localStorage.setItem(key, JSON.stringify(preferences));
  } catch {
    /* Editing remains available. */
  }
  apply();
  listeners.forEach((fn) => fn());
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function usePreferences() {
  return useSyncExternalStore(subscribe, () => preferences);
}
export function useDarkTheme() {
  return useSyncExternalStore(
    subscribe,
    () => document.documentElement.dataset.theme === "dark",
  );
}
const patterns = Object.entries(english)
  .filter(([key]) => /\{\d+\}/.test(key))
  .map(([key, value]) => {
    const slots: number[] = [];
    const source = key
      .split(/(\{\d+\})/g)
      .map((part) => {
        if (/^\{\d+\}$/.test(part)) {
          slots.push(Number(part.slice(1, -1)));
          return "(.*?)";
        }
        return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      })
      .join("");
    return { pattern: new RegExp("^" + source + "$"), value, slots };
  });
export function t(key: string, ...values: (string | number)[]) {
  let translated = preferences.language === "en" ? english[key] || key : key;
  if (
    preferences.language === "en" &&
    !english[key] &&
    /[\u3400-\u9fff]/.test(key)
  ) {
    for (const entry of patterns) {
      const match = key.match(entry.pattern);
      if (match) {
        translated = entry.value;
        values = [];
        entry.slots.forEach((slot, i) => {
          values[slot] = match[i + 1];
        });
        break;
      }
    }
  }
  return translated.replace(/\{(\d+)\}/g, (_, n) =>
    String(values[Number(n)] ?? `{${n}}`),
  );
}
export const locale = () => (preferences.language === "en" ? "en-US" : "zh-CN");
