import { useEffect, useRef } from "react";
import { isMacPlatform } from "./MenuShortcut";

export type ShortcutScopeHandler = (event: KeyboardEvent) => boolean | void;

export type ShortcutScopeOptions = {
  /** Capture scopes run before bubble scopes in LIFO order. */
  capture?: boolean;
  /** Numeric priority within the same phase; higher runs first. */
  priority?: number;
  /** Allow handler to run even while IME composition is active. */
  allowComposing?: boolean;
};

type ScopeEntry = {
  id: number;
  handler: ShortcutScopeHandler;
  capture: boolean;
  priority: number;
  allowComposing: boolean;
};

let nextScopeId = 1;
const captureScopes: ScopeEntry[] = [];
const bubbleScopes: ScopeEntry[] = [];
let attached = false;

export function isPrimaryMod(
  e: Pick<KeyboardEvent, "metaKey" | "ctrlKey">,
  mac = isMacPlatform(),
): boolean {
  return mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}

function isComposingEvent(e: KeyboardEvent): boolean {
  return e.isComposing || e.keyCode === 229;
}

function sortScopes(list: ScopeEntry[]): ScopeEntry[] {
  return list
    .slice()
    .sort((a, b) => b.priority - a.priority || b.id - a.id);
}

function dispatchScopes(list: ScopeEntry[], event: KeyboardEvent): void {
  const ordered = sortScopes(list);
  const composing = isComposingEvent(event);
  for (const entry of ordered) {
    if (composing && !entry.allowComposing) continue;
    const handled = entry.handler(event);
    if (handled === true || event.defaultPrevented) {
      break;
    }
  }
}

const onCaptureKeyDown = (event: KeyboardEvent) => {
  dispatchScopes(captureScopes, event);
};

const onBubbleKeyDown = (event: KeyboardEvent) => {
  dispatchScopes(bubbleScopes, event);
};

function syncListeners(): void {
  if (typeof window === "undefined") return;
  const needed = captureScopes.length > 0 || bubbleScopes.length > 0;
  if (needed && !attached) {
    window.addEventListener("keydown", onCaptureKeyDown, true);
    window.addEventListener("keydown", onBubbleKeyDown, false);
    attached = true;
  } else if (!needed && attached) {
    window.removeEventListener("keydown", onCaptureKeyDown, true);
    window.removeEventListener("keydown", onBubbleKeyDown, false);
    attached = false;
  }
}

export function registerShortcutScope(
  handler: ShortcutScopeHandler,
  options: ShortcutScopeOptions = {},
): () => void {
  const entry: ScopeEntry = {
    id: nextScopeId++,
    handler,
    capture: Boolean(options.capture),
    priority: options.priority ?? 0,
    allowComposing: Boolean(options.allowComposing),
  };
  const target = entry.capture ? captureScopes : bubbleScopes;
  target.push(entry);
  syncListeners();
  return () => {
    const idx = target.indexOf(entry);
    if (idx >= 0) target.splice(idx, 1);
    syncListeners();
  };
}

export function useShortcutScope(
  handler: ShortcutScopeHandler,
  enabled = true,
  options?: ShortcutScopeOptions,
): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  const capture = Boolean(options?.capture);
  const priority = options?.priority ?? 0;
  const allowComposing = Boolean(options?.allowComposing);
  useEffect(() => {
    if (!enabled) return;
    return registerShortcutScope((event) => handlerRef.current(event), {
      capture,
      priority,
      allowComposing,
    });
  }, [enabled, capture, priority, allowComposing]);
}
