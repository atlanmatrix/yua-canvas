import { useSyncExternalStore } from "react";

const hashListeners = new Set<() => void>();
let listening = false;

function notifyHashListeners() {
  for (const listener of hashListeners) listener();
}

function ensureListening() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("hashchange", notifyHashListeners);
  window.addEventListener("popstate", notifyHashListeners);
}

function subscribeHash(listener: () => void): () => void {
  ensureListening();
  hashListeners.add(listener);
  return () => {
    hashListeners.delete(listener);
    if (hashListeners.size === 0 && listening && typeof window !== "undefined") {
      window.removeEventListener("hashchange", notifyHashListeners);
      window.removeEventListener("popstate", notifyHashListeners);
      listening = false;
    }
  };
}

export function getAppHash(): string {
  return typeof location !== "undefined" ? location.hash : "";
}

export function useAppHash(): string {
  return useSyncExternalStore(subscribeHash, getAppHash, () => "");
}

export function isScheduleHash(hash: string): boolean {
  return hash === "#/schedule" || hash.startsWith("#/schedule?");
}

export function parseShareToken(hash: string): string | null {
  return hash.startsWith("#/s/") ? hash.slice(4) : null;
}

export function openScheduleRoute(): void {
  if (typeof location === "undefined" || isScheduleHash(location.hash)) return;
  history.pushState(null, "", "#/schedule");
  notifyHashListeners();
}

export function closeScheduleRoute(): void {
  if (typeof location === "undefined" || !isScheduleHash(location.hash)) return;
  history.replaceState(null, "", location.pathname + location.search);
  notifyHashListeners();
}

// Keep canvas routes in the query string so static hosting subpaths and the
// existing share / schedule hash routes continue to work.
export function readCanvasPath(): string[] | undefined {
  if (typeof location === "undefined") return undefined;
  const value = new URL(location.href).searchParams.get("canvas");
  if (value === null) return undefined;
  try {
    return value ? value.split("/").map(decodeURIComponent) : [];
  } catch {
    return [];
  }
}

export function readCardTarget(): string | undefined {
  if (typeof location === "undefined") return undefined;
  const value = new URL(location.href).searchParams.get("card");
  return value || undefined;
}

export function clearCardTarget(): void {
  if (typeof location === "undefined") return;
  const url = new URL(location.href);
  if (!url.searchParams.has("card")) return;
  url.searchParams.delete("card");
  history.replaceState(history.state, "", url);
}

export function buildCardUrl(path: string[], cardId: string): string {
  const base =
    typeof location !== "undefined" ? location.href : "http://localhost/";
  const url = new URL(base);
  url.hash = "";
  url.searchParams.set("canvas", path.map(encodeURIComponent).join("/"));
  url.searchParams.set("card", cardId);
  return url.href;
}

export function writeCanvasPath(path: string[], push = false): void {
  if (typeof location === "undefined") return;
  const url = new URL(location.href);
  url.searchParams.set("canvas", path.map(encodeURIComponent).join("/"));
  if (push) url.searchParams.delete("card");
  if (url.href === location.href) return;
  if (push) history.pushState(history.state, "", url);
  else history.replaceState(history.state, "", url);
  notifyHashListeners();
}
