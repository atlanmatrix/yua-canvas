import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";

const rootDir = resolve(import.meta.dirname, "../..");
const testsDir = join(rootDir, "tests");
const specFiles = readdirSync(testsDir)
  .filter((f) => f.endsWith(".spec.ts"))
  .sort();

describe("test suite & cross-runtime meta-contracts", () => {
  test("every spec containing @clipboard imports test from ./fixtures", () => {
    const violations: string[] = [];
    for (const file of specFiles) {
      const content = readFileSync(join(testsDir, file), "utf8");
      if (!content.includes("@clipboard")) continue;
      const usesFixtures = /from\s+["']\.\/fixtures["']/.test(content);
      const usesRawPlaywright = /from\s+["']@playwright\/test["']/.test(content);
      if (!usesFixtures || usesRawPlaywright) {
        violations.push(file);
      }
    }
    expect(violations).toEqual([]);
  });

  test("E2E specs do not use legacy Vite /src/ or .vite dynamic imports", () => {
    const violations: string[] = [];
    for (const file of specFiles) {
      const content = readFileSync(join(testsDir, file), "utf8");
      if (/import\(\s*["']\/src\/|\/node_modules\/\.vite/.test(content)) {
        violations.push(file);
      }
    }
    expect(violations).toEqual([]);
  });

  test("E2E specs do not write hardcoded /tmp/ debug screenshots", () => {
    const violations: string[] = [];
    for (const file of specFiles) {
      const content = readFileSync(join(testsDir, file), "utf8");
      if (/screenshot\([^)]*["']\/tmp\//.test(content)) {
        violations.push(file);
      }
    }
    expect(violations).toEqual([]);
  });

  test("all Chinese HelpDialog labels and shortcut entries exist in en.ts", () => {
    const help = readFileSync(join(rootDir, "src/shared/HelpDialog.tsx"), "utf8");
    const en = readFileSync(join(rootDir, "src/shared/locales/en.ts"), "utf8");
    const missing: string[] = [];

    for (const m of help.matchAll(/tr\(\s*\n?\s*"([^"]+)"/g)) {
      const key = m[1];
      if (!/[\u4e00-\u9fff]/.test(key)) continue;
      if (!en.includes(`"${key}"`) && !en.includes(`${key}:`)) {
        missing.push(key);
      }
    }

    const scBlock = help.slice(
      help.indexOf("const shortcuts"),
      help.indexOf("export function HelpDialog"),
    );
    for (const m of scBlock.matchAll(/"([^"]+)"/g)) {
      const key = m[1];
      if (!/[\u4e00-\u9fff]/.test(key)) continue;
      if (!en.includes(`"${key}"`) && !en.includes(`${key}:`)) {
        missing.push(key);
      }
    }

    expect(missing).toEqual([]);
  });

  test("worker-shared schema modules contain no browser DOM globals", () => {
    const domGlobalRe = /\b(localStorage|sessionStorage|window|document|navigator)\b/;
    const violations: string[] = [];
    for (const rel of ["src/features/tools/toolSchema.ts", "src/data/encryptionSchema.ts"]) {
      const content = readFileSync(join(rootDir, rel), "utf8");
      const match = content.match(domGlobalRe);
      if (match) {
        violations.push(`${rel}: ${match[0]}`);
      }
    }
    expect(violations).toEqual([]);
  });
});
