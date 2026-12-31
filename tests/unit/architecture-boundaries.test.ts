import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, test, vi } from "vitest";
import {
  buildCardUrl,
  isScheduleHash,
  parseShareToken,
} from "../../src/shared/router";
import {
  isPrimaryMod,
  registerShortcutScope,
} from "../../src/shared/shortcutScope";

const rootDir = resolve(import.meta.dirname, "../..");
const srcDir = join(rootDir, "src");

function walkSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkSourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out.sort();
}

function collectImports(file: string): { spec: string; resolved?: string; isTypeOnly: boolean }[] {
  const content = readFileSync(file, "utf8");
  const results: { spec: string; resolved?: string; isTypeOnly: boolean }[] = [];
  const re =
    /(?:import|export)\s+(type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) {
    const isTypeOnly = Boolean(m[1]);
    const spec = m[2] || m[3];
    if (!spec) continue;
    let resolved: string | undefined;
    if (spec.startsWith(".")) {
      const base = resolve(dirname(file), spec);
      const candidates = [
        base,
        `${base}.ts`,
        `${base}.tsx`,
        join(base, "index.ts"),
        join(base, "index.tsx"),
      ];
      resolved = candidates.find((c) => existsSync(c) && statSync(c).isFile());
    }
    results.push({ spec, resolved, isTypeOnly });
  }
  return results;
}

describe("architecture boundaries", () => {
  const files = walkSourceFiles(srcDir);

  test("src contains zero circular module dependencies", () => {
    const edges = new Map<string, string[]>();
    for (const file of files) {
      const rel = relative(srcDir, file).replaceAll("\\", "/");
      const targets = new Set<string>();
      for (const imp of collectImports(file)) {
        if (!imp.resolved || !/\.(ts|tsx)$/.test(imp.resolved)) continue;
        targets.add(relative(srcDir, imp.resolved).replaceAll("\\", "/"));
      }
      edges.set(rel, [...targets]);
    }

    const state = new Map<string, number>();
    const stack: string[] = [];
    const cycles: string[] = [];
    function dfs(node: string) {
      state.set(node, 1);
      stack.push(node);
      for (const next of edges.get(node) || []) {
        const s = state.get(next) || 0;
        if (s === 1) {
          const idx = stack.indexOf(next);
          cycles.push(stack.slice(idx).concat(next).join(" -> "));
        } else if (s === 0) {
          dfs(next);
        }
      }
      stack.pop();
      state.set(node, 2);
    }
    for (const node of edges.keys()) {
      if (!state.get(node)) dfs(node);
    }
    expect(cycles).toEqual([]);
  });

  test("src/core has zero imports from data/shared/features and zero DOM globals", () => {
    const coreDir = join(srcDir, "core");
    const coreFiles = existsSync(coreDir) ? walkSourceFiles(coreDir) : [];
    expect(coreFiles.length).toBeGreaterThan(0);

    const domGlobalRe = /\b(localStorage|sessionStorage|window|document|navigator)\b/;
    const violations: string[] = [];
    for (const file of coreFiles) {
      const rel = relative(srcDir, file).replaceAll("\\", "/");
      const content = readFileSync(file, "utf8");
      const domMatch = content.match(domGlobalRe);
      if (domMatch) violations.push(`${rel}: DOM global ${domMatch[0]}`);
      for (const imp of collectImports(file)) {
        if (!imp.resolved) continue;
        const target = relative(srcDir, imp.resolved).replaceAll("\\", "/");
        if (/^(data|shared|features)\//.test(target)) {
          violations.push(`${rel} -> ${target}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  test("src/shared has zero imports from src/features", () => {
    const sharedDir = join(srcDir, "shared");
    const violations: string[] = [];
    for (const file of walkSourceFiles(sharedDir)) {
      const rel = relative(srcDir, file).replaceAll("\\", "/");
      for (const imp of collectImports(file)) {
        if (!imp.resolved) continue;
        const target = relative(srcDir, imp.resolved).replaceAll("\\", "/");
        if (target.startsWith("features/")) {
          violations.push(`${rel} -> ${target}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  test("value imports from lucide-react are restricted to src/shared/icons.tsx", () => {
    const violations: string[] = [];
    for (const file of files) {
      const rel = relative(srcDir, file).replaceAll("\\", "/");
      if (rel === "shared/icons.tsx") continue;
      for (const imp of collectImports(file)) {
        if (imp.spec === "lucide-react" && !imp.isTypeOnly) {
          violations.push(rel);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});

describe("shared router helpers", () => {
  test("recognizes schedule hashes and share tokens", () => {
    expect(isScheduleHash("#/schedule")).toBe(true);
    expect(isScheduleHash("#/schedule?month=2026-12")).toBe(true);
    expect(isScheduleHash("#/s/abc")).toBe(false);
    expect(isScheduleHash("")).toBe(false);

    expect(parseShareToken("#/s/token-123")).toBe("token-123");
    expect(parseShareToken("#/schedule")).toBeNull();
  });

  test("builds encoded card URLs without hash fragments", () => {
    const url = new URL(buildCardUrl(["root", "sub canvas"], "card-1"));
    expect(url.hash).toBe("");
    expect(url.searchParams.get("canvas")).toBe("root/sub%20canvas");
    expect(url.searchParams.get("card")).toBe("card-1");
  });
});

describe("shared shortcutScope", () => {
  test("isPrimaryMod enforces platform-specific modifier key", () => {
    expect(isPrimaryMod({ metaKey: true, ctrlKey: false }, true)).toBe(true);
    expect(isPrimaryMod({ metaKey: false, ctrlKey: true }, true)).toBe(false);
    expect(isPrimaryMod({ metaKey: true, ctrlKey: true }, true)).toBe(false);

    expect(isPrimaryMod({ metaKey: false, ctrlKey: true }, false)).toBe(true);
    expect(isPrimaryMod({ metaKey: true, ctrlKey: false }, false)).toBe(false);
    expect(isPrimaryMod({ metaKey: true, ctrlKey: true }, false)).toBe(false);
  });

  test("dispatches scopes in priority/LIFO order and stops when handled", () => {
    const originalWindow = globalThis.window;
    const listeners = new Map<string, Set<EventListener>>();
    const mockWindow = {
      addEventListener(type: string, fn: EventListener, capture?: boolean) {
        const key = `${type}:${Boolean(capture)}`;
        if (!listeners.has(key)) listeners.set(key, new Set());
        listeners.get(key)!.add(fn);
      },
      removeEventListener(type: string, fn: EventListener, capture?: boolean) {
        listeners.get(`${type}:${Boolean(capture)}`)?.delete(fn);
      },
    } as unknown as Window & typeof globalThis;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: mockWindow,
    });

    try {
      const calls: string[] = [];
      const u1 = registerShortcutScope(() => {
        calls.push("low");
      }, { priority: 1 });
      const u2 = registerShortcutScope(() => {
        calls.push("high-first");
      }, { priority: 10 });
      const u3 = registerShortcutScope(() => {
        calls.push("high-latest");
        return true;
      }, { priority: 10 });

      const dispatch = (e: KeyboardEvent) => {
        for (const fn of listeners.get("keydown:false") || []) fn(e);
      };

      dispatch({
        key: "Escape",
        defaultPrevented: false,
        isComposing: false,
        keyCode: 27,
      } as KeyboardEvent);
      expect(calls).toEqual(["high-latest"]);

      calls.length = 0;
      u3();
      dispatch({
        key: "Escape",
        defaultPrevented: false,
        isComposing: false,
        keyCode: 27,
      } as KeyboardEvent);
      expect(calls).toEqual(["high-first", "low"]);

      calls.length = 0;
      const composingSpy = vi.fn();
      const u4 = registerShortcutScope(composingSpy, { priority: 20 });
      dispatch({
        key: "Escape",
        defaultPrevented: false,
        isComposing: true,
        keyCode: 229,
      } as KeyboardEvent);
      expect(composingSpy).not.toHaveBeenCalled();

      u4();
      u2();
      u1();
      expect(listeners.get("keydown:false")?.size || 0).toBe(0);
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: Window }).window;
      } else {
        Object.defineProperty(globalThis, "window", {
          configurable: true,
          value: originalWindow,
        });
      }
    }
  });
});
