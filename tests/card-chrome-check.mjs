import { test } from "node:test";
import assert from "node:assert/strict";
import {
  auditCardChromeCss,
  extractCardKinds,
  runCardChromeCheck,
} from "../scripts/check-card-chrome.mjs";

const kinds = extractCardKinds(process.cwd());

test("live codebase passes card chrome CSS contract check", () => {
  const result = runCardChromeCheck(process.cwd());
  assert.equal(result.ok, true, JSON.stringify(result.violations, null, 2));
  assert.ok(result.cardKinds.includes("matter"));
  assert.ok(result.cardKinds.includes("file"));
  assert.ok(result.cardKinds.includes("calculator"));
});

test("auditCardChromeCss flags host overflow clipping, clip-path, contain, padding, outline, ::after, unlayered rules, and viewport isolation breaches", () => {
  const cases = [
    [
      "host overflow: hidden",
      "@layer features { .card.card-matter { overflow: hidden; } }",
      "overflow",
    ],
    [
      "host overflow-x: clip",
      "@layer features { .card-matter { overflow-x: clip; } }",
      "overflow-x",
    ],
    [
      "host clip-path",
      "@layer features { .card-file { clip-path: inset(0 round 16px); } }",
      "clip-path",
    ],
    [
      "host contain: paint",
      "@layer features { .card-flowchart { contain: paint; } }",
      "contain",
    ],
    [
      "host padding",
      "@layer features { .card-calculator { padding: 12px; } }",
      "padding",
    ],
    [
      "host outline suppression",
      "@layer features { .card-weather { outline: none; } }",
      "outline",
    ],
    [
      "host ::after override",
      "@layer features { .card-todo::after { content: ''; } }",
      "::after",
    ],
    [
      "unlayered rule",
      ".card-file { color: red; }",
      "@layer",
    ],
    [
      "component-viewport z-index override",
      "@layer features { .card-matter .component-viewport { z-index: 10; } }",
      "z-index",
    ],
    [
      "component-viewport isolation override",
      "@layer features { .card-matter .component-viewport { isolation: auto; } }",
      "isolation",
    ],
  ];

  for (const [label, css, expectedProp] of cases) {
    const violations = auditCardChromeCss(
      css,
      "src/styles/features/sample.css",
      kinds,
    );
    assert.ok(
      violations.some((v) => v.property === expectedProp),
      `${label}: expected violation on ${expectedProp}, got ${JSON.stringify(violations)}`,
    );
  }
});

test("auditCardChromeCss allows inner container clipping, visible host overflow, and non-host .card-* utility classes", () => {
  const validCss = `
    @layer features {
      .card-matter {
        overflow: visible;
        padding: 0;
      }
      .card-matter .matter-card {
        overflow: hidden;
        padding: 10px 12px;
        border-radius: inherit;
      }
      .card-toolbar {
        overflow: hidden;
        padding: 4px;
      }
      .card-download {
        overflow: hidden;
      }
      .foo:not(.card) {
        overflow: hidden;
      }
      @keyframes spin {
        from { opacity: 0; }
        to { opacity: 1; }
      }
    }
  `;
  const violations = auditCardChromeCss(
    validCss,
    "src/styles/features/sample.css",
    kinds,
  );
  assert.deepEqual(violations, []);
});
