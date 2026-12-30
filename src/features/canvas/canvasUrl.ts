// Keep canvas routes in the query string so static hosting subpaths and the
// existing share / schedule hash routes continue to work.
export function readCanvasPath(): string[] | undefined {
  const value = new URL(location.href).searchParams.get("canvas");
  if (value === null) return undefined;
  try {
    return value ? value.split("/").map(decodeURIComponent) : [];
  } catch {
    return [];
  }
}

export function readCardTarget(): string | undefined {
  const value = new URL(location.href).searchParams.get("card");
  return value || undefined;
}

export function clearCardTarget() {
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

export function writeCanvasPath(path: string[], push = false) {
  const url = new URL(location.href);
  url.searchParams.set("canvas", path.map(encodeURIComponent).join("/"));
  if (push) url.searchParams.delete("card");
  if (url.href === location.href) return;
  if (push) history.pushState(history.state, "", url);
  else history.replaceState(history.state, "", url);
}
