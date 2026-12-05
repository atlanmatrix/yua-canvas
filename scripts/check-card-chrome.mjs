import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Dynamically extracts all Card["kind"] values from TypeScript source of truth:
 * src/storage.ts, src/tools.ts, and src/relaxGames.ts.
 */
export function extractCardKinds(rootDir) {
  const kinds = new Set();

  const storageSrc = fs.readFileSync(
    path.join(rootDir, "src/storage.ts"),
    "utf8",
  );
  const cardKindBlock = storageSrc.match(/kind:\s*([\s\S]*?)\|\s*ToolKind;/);
  if (!cardKindBlock) {
    throw new Error(
      "Could not locate Card['kind'] union block in src/storage.ts",
    );
  }
  for (const m of cardKindBlock[1].matchAll(/"([a-z0-9-]+)"/g)) {
    kinds.add(m[1]);
  }

  const toolsSrc = fs.readFileSync(path.join(rootDir, "src/tools.ts"), "utf8");
  for (const arrayName of [
    "GENERAL_TOOL_KINDS",
    "LEGACY_CONVERSION_TOOL_KINDS",
  ]) {
    const m = toolsSrc.match(
      new RegExp(`${arrayName}\\s*=\\s*\\[([\\s\\S]*?)\\]`),
    );
    if (!m) {
      throw new Error(`Could not locate ${arrayName} in src/tools.ts`);
    }
    for (const item of m[1].matchAll(/"([a-z0-9-]+)"/g)) {
      kinds.add(item[1]);
    }
  }

  const gamesSrc = fs.readFileSync(
    path.join(rootDir, "src/relaxGames.ts"),
    "utf8",
  );
  const gameBlock = gamesSrc.match(/GAME_KINDS\s*=\s*\[([\s\S]*?)\]/);
  if (!gameBlock) {
    throw new Error("Could not locate GAME_KINDS in src/relaxGames.ts");
  }
  for (const item of gameBlock[1].matchAll(/"([a-z0-9-]+)"/g)) {
    kinds.add(item[1]);
  }

  const list = [...kinds].sort();
  if (list.length < 15) {
    throw new Error(
      `Extracted unexpectedly few Card['kind'] entries (${list.length})`,
    );
  }
  return list;
}

function stripCssCommentsPreserveLines(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (match) =>
    match.replace(/[^\n]/g, " "),
  );
}

function splitTopLevel(input, delimiters) {
  const parts = [];
  let paren = 0;
  let bracket = 0;
  let quote = "";
  let start = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === "\\") {
        i++;
      } else if (ch === quote) {
        quote = "";
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === "(") {
      paren++;
    } else if (ch === ")" && paren > 0) {
      paren--;
    } else if (ch === "[") {
      bracket++;
    } else if (ch === "]" && bracket > 0) {
      bracket--;
    } else if (paren === 0 && bracket === 0 && delimiters.includes(ch)) {
      parts.push(input.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(input.slice(start));
  return parts;
}

function rightmostCompound(selector) {
  let paren = 0;
  let bracket = 0;
  let quote = "";
  let lastCombinator = -1;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (quote) {
      if (ch === "\\") {
        i++;
      } else if (ch === quote) {
        quote = "";
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === "(") {
      paren++;
    } else if (ch === ")" && paren > 0) {
      paren--;
    } else if (ch === "[") {
      bracket++;
    } else if (ch === "]" && bracket > 0) {
      bracket--;
    } else if (
      paren === 0 &&
      bracket === 0 &&
      (ch === " " ||
        ch === "\t" ||
        ch === "\n" ||
        ch === "\r" ||
        ch === ">" ||
        ch === "+" ||
        ch === "~")
    ) {
      lastCombinator = i;
    }
  }
  return selector.slice(lastCombinator + 1).trim();
}

function extractMatchingCompoundClasses(compound) {
  // Collect class names directly targeting the matched element (ignoring [attrs], :not(...), :has(...)),
  // while still examining class choices inside :is(...) / :where(...).
  const classes = [];
  let i = 0;
  let quote = "";
  let bracket = 0;
  while (i < compound.length) {
    const ch = compound[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = "";
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      i++;
      continue;
    }
    if (ch === "[") {
      bracket++;
      i++;
      continue;
    }
    if (ch === "]" && bracket > 0) {
      bracket--;
      i++;
      continue;
    }
    if (bracket > 0) {
      i++;
      continue;
    }
    if (compound.startsWith(":not(", i) || compound.startsWith(":has(", i)) {
      let depth = 0;
      let innerQuote = "";
      i += compound.indexOf("(", i) - i;
      for (; i < compound.length; i++) {
        const c = compound[i];
        if (innerQuote) {
          if (c === "\\") i++;
          else if (c === innerQuote) innerQuote = "";
          continue;
        }
        if (c === "'" || c === '"') innerQuote = c;
        else if (c === "(") depth++;
        else if (c === ")") {
          depth--;
          if (depth === 0) break;
        }
      }
      i++;
      continue;
    }
    if (compound.startsWith(":is(", i) || compound.startsWith(":where(", i)) {
      const openIdx = compound.indexOf("(", i);
      let depth = 0;
      let innerQuote = "";
      let endIdx = compound.length - 1;
      for (let j = openIdx; j < compound.length; j++) {
        const c = compound[j];
        if (innerQuote) {
          if (c === "\\") j++;
          else if (c === innerQuote) innerQuote = "";
          continue;
        }
        if (c === "'" || c === '"') innerQuote = c;
        else if (c === "(") depth++;
        else if (c === ")") {
          depth--;
          if (depth === 0) {
            endIdx = j;
            break;
          }
        }
      }
      const inner = compound.slice(openIdx + 1, endIdx);
      for (const branch of splitTopLevel(inner, [","])) {
        const rc = rightmostCompound(branch.trim());
        classes.push(...extractMatchingCompoundClasses(rc));
      }
      i = endIdx + 1;
      continue;
    }
    if (ch === ".") {
      const m = compound.slice(i + 1).match(/^[A-Za-z0-9_-]+/);
      if (m) {
        classes.push(m[0]);
        i += 1 + m[0].length;
        continue;
      }
    }
    i++;
  }
  return classes;
}

function topLevelPseudoElement(compound) {
  let quote = "";
  let paren = 0;
  let bracket = 0;
  for (let i = 0; i < compound.length; i++) {
    const ch = compound[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "'" || ch === '"') quote = ch;
    else if (ch === "(") paren++;
    else if (ch === ")" && paren > 0) paren--;
    else if (ch === "[") bracket++;
    else if (ch === "]" && bracket > 0) bracket--;
    else if (paren === 0 && bracket === 0 && ch === ":") {
      const rest = compound.slice(i);
      const m = rest.match(/^::?(before|after|backdrop|first-line|first-letter)\b/i);
      if (m) return `::${m[1].toLowerCase()}`;
    }
  }
  return "";
}

function parseDeclarations(declStatements) {
  const decls = [];
  for (const { text, line } of declStatements) {
    const trimmed = text.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(":");
    if (colon <= 0) continue;
    const prop = trimmed.slice(0, colon).trim().toLowerCase();
    const rawVal = trimmed.slice(colon + 1).trim();
    const value = rawVal.replace(/\s*!important\s*$/i, "").trim().toLowerCase();
    decls.push({ prop, rawVal, value, line });
  }
  return decls;
}

function lineNumberAt(source, offset) {
  let line = 1;
  for (let i = 0; i < offset && i < source.length; i++) {
    if (source[i] === "\n") line++;
  }
  return line;
}

function firstNonSpaceOffset(source, start, end) {
  for (let i = start; i < end; i++) {
    if (!/\s/.test(source[i])) return i;
  }
  return start;
}

function parseCssBlocks(css) {
  const clean = stripCssCommentsPreserveLines(css);
  const rules = [];
  const stack = [];
  let stmtStart = 0;
  let paren = 0;
  let bracket = 0;
  let quote = "";
  let layerDepth = 0;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === "(") {
      paren++;
    } else if (ch === ")" && paren > 0) {
      paren--;
    } else if (ch === "[") {
      bracket++;
    } else if (ch === "]" && bracket > 0) {
      bracket--;
    } else if (paren === 0 && bracket === 0 && ch === ";") {
      const top = stack.at(-1);
      if (top && top.kind === "rule") {
        const startOffset = firstNonSpaceOffset(clean, stmtStart, i);
        top.declStatements.push({
          text: clean.slice(stmtStart, i),
          line: lineNumberAt(clean, startOffset),
        });
      }
      stmtStart = i + 1;
    } else if (paren === 0 && bracket === 0 && ch === "{") {
      const startOffset = firstNonSpaceOffset(clean, stmtStart, i);
      const header = clean.slice(stmtStart, i).trim();
      const headerLine = lineNumberAt(clean, startOffset);
      const parentSkip = stack.some((b) => b.kind === "skip");
      if (parentSkip) {
        stack.push({ kind: "skip" });
      } else if (header.startsWith("@layer")) {
        layerDepth++;
        stack.push({ kind: "layer" });
      } else if (/^@(-webkit-)?keyframes|^@font-face|^@property|^@page/i.test(header)) {
        stack.push({ kind: "skip" });
      } else if (header.startsWith("@")) {
        stack.push({ kind: "atrule" });
      } else {
        stack.push({
          kind: "rule",
          selector: header,
          line: headerLine,
          layerDepth,
          declStatements: [],
        });
      }
      stmtStart = i + 1;
    } else if (paren === 0 && bracket === 0 && ch === "}") {
      const top = stack.pop();
      if (top?.kind === "rule") {
        if (stmtStart < i) {
          const tail = clean.slice(stmtStart, i).trim();
          if (tail && !tail.startsWith("@")) {
            const startOffset = firstNonSpaceOffset(clean, stmtStart, i);
            top.declStatements.push({
              text: tail,
              line: lineNumberAt(clean, startOffset),
            });
          }
        }
        rules.push({
          selector: top.selector,
          line: top.line,
          layerDepth: top.layerDepth,
          declarations: parseDeclarations(top.declStatements),
        });
      } else if (top?.kind === "layer") {
        layerDepth = Math.max(0, layerDepth - 1);
      }
      stmtStart = i + 1;
    }
  }

  return rules;
}

const AFTER_HOST_ALLOWLIST = new Set([
  "src/styles/card-shell.css",
  "src/styles/surfaces.css",
  "src/styles/features/mind-map.css",
]);

const UNLAYERED_EXEMPT = new Set(["src/styles/address.css", "src/styles/index.css"]);

const FORBIDDEN_HOST_PADDING_PROPS = new Set([
  "padding",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "padding-inline",
  "padding-block",
  "padding-inline-start",
  "padding-inline-end",
  "padding-block-start",
  "padding-block-end",
]);

/**
 * Audits a single CSS stylesheet against the Card Host Shell Contract.
 */
export function auditCardChromeCss(css, filename, cardKinds) {
  const normalizedFile = filename.replace(/\\/g, "/");
  const isCardShell = normalizedFile === "src/styles/card-shell.css";
  const allowUnlayered = UNLAYERED_EXEMPT.has(normalizedFile);
  const hostClassSet = new Set(["card", ...cardKinds.map((k) => `card-${k}`)]);
  const violations = [];

  const rules = parseCssBlocks(css);
  for (const rule of rules) {
    if (!allowUnlayered && rule.layerDepth === 0) {
      violations.push({
        file: normalizedFile,
        line: rule.line,
        selector: rule.selector,
        property: "@layer",
        value: "(unlayered)",
        message:
          "Style rules under src/styles/ must live inside a declared CSS @layer (e.g. @layer features { ... }) so @layer overrides can enforce the card shell contract.",
      });
    }
    if (isCardShell) continue;

    const selectors = splitTopLevel(rule.selector, [","])
      .map((s) => s.trim())
      .filter(Boolean);

    let targetsHost = false;
    let hostPseudo = "";
    let targetsViewport = false;

    for (const sel of selectors) {
      const rightmost = rightmostCompound(sel);
      const classes = extractMatchingCompoundClasses(rightmost);
      const pseudo = topLevelPseudoElement(rightmost);

      if (classes.some((c) => hostClassSet.has(c))) {
        targetsHost = true;
        if (pseudo && !hostPseudo) hostPseudo = pseudo;
      }
      if (classes.includes("component-viewport") && !pseudo) {
        targetsViewport = true;
      }
    }

    if (targetsHost && hostPseudo === "::after") {
      if (!AFTER_HOST_ALLOWLIST.has(normalizedFile)) {
        violations.push({
          file: normalizedFile,
          line: rule.line,
          selector: rule.selector,
          property: "::after",
          value: "pseudo-element",
          message:
            "Card host ::after is reserved for the selection ring/halo in card-shell.css, surfaces.css, and mind-map.css.",
        });
      }
      continue;
    }

    if (targetsHost && !hostPseudo) {
      for (const decl of rule.declarations) {
        if (
          (decl.prop === "overflow" ||
            decl.prop === "overflow-x" ||
            decl.prop === "overflow-y") &&
          decl.value !== "visible"
        ) {
          violations.push({
            file: normalizedFile,
            line: decl.line,
            selector: rule.selector,
            property: decl.prop,
            value: decl.rawVal,
            message:
              "Card host must keep overflow visible so connection ports, selection outline/halo, toolbars, and resize handles are never clipped. Move overflow clipping inside .component-viewport or the inner component root.",
          });
        }

        if (decl.prop === "clip-path" && decl.value !== "none") {
          violations.push({
            file: normalizedFile,
            line: decl.line,
            selector: rule.selector,
            property: decl.prop,
            value: decl.rawVal,
            message:
              "Card host must not set clip-path; clip-path clips external ports, outlines, and toolbars.",
          });
        }

        if (
          decl.prop === "contain" &&
          /\b(paint|strict|content)\b/i.test(decl.value)
        ) {
          violations.push({
            file: normalizedFile,
            line: decl.line,
            selector: rule.selector,
            property: decl.prop,
            value: decl.rawVal,
            message:
              "Card host must not use contain: paint|strict|content because paint containment clips protruding card chrome.",
          });
        }

        if (
          (decl.prop === "mask" ||
            decl.prop === "mask-image" ||
            decl.prop === "-webkit-mask" ||
            decl.prop === "-webkit-mask-image") &&
          decl.value !== "none"
        ) {
          violations.push({
            file: normalizedFile,
            line: decl.line,
            selector: rule.selector,
            property: decl.prop,
            value: decl.rawVal,
            message:
              "Card host must not apply CSS masks; apply masks inside .component-viewport instead.",
          });
        }

        if (
          FORBIDDEN_HOST_PADDING_PROPS.has(decl.prop) &&
          !/^(0|0px|0rem|0em)$/.test(decl.value)
        ) {
          violations.push({
            file: normalizedFile,
            line: decl.line,
            selector: rule.selector,
            property: decl.prop,
            value: decl.rawVal,
            message:
              "Card host must not set padding; place inner padding on the component root inside .component-viewport so masks/outlines/ports align flush with card edges.",
          });
        }

        const isMiniatureOutlineExemption =
          normalizedFile === "src/styles/cards.css" &&
          rule.selector.includes(".card-miniature.selected");
        if (!isMiniatureOutlineExemption) {
          if (decl.prop === "outline" && /^(none|0|0px)$/i.test(decl.value)) {
            violations.push({
              file: normalizedFile,
              line: decl.line,
              selector: rule.selector,
              property: decl.prop,
              value: decl.rawVal,
              message:
                "Card host must not suppress selection outline outside card-shell.css.",
            });
          } else if (decl.prop === "outline-style" && decl.value === "none") {
            violations.push({
              file: normalizedFile,
              line: decl.line,
              selector: rule.selector,
              property: decl.prop,
              value: decl.rawVal,
              message:
                "Card host must not suppress outline-style outside card-shell.css.",
            });
          } else if (
            decl.prop === "outline-width" &&
            /^(0|0px)$/i.test(decl.value)
          ) {
            violations.push({
              file: normalizedFile,
              line: decl.line,
              selector: rule.selector,
              property: decl.prop,
              value: decl.rawVal,
              message:
                "Card host must not zero out outline-width outside card-shell.css.",
            });
          }
        }
      }
    }

    if (targetsViewport) {
      for (const decl of rule.declarations) {
        if (decl.prop === "isolation" && decl.value !== "isolate") {
          violations.push({
            file: normalizedFile,
            line: decl.line,
            selector: rule.selector,
            property: decl.prop,
            value: decl.rawVal,
            message:
              ".component-viewport must keep isolation: isolate so inner z-index values cannot rise above card chrome.",
          });
        }
        if (decl.prop === "z-index" && decl.value !== "0") {
          violations.push({
            file: normalizedFile,
            line: decl.line,
            selector: rule.selector,
            property: decl.prop,
            value: decl.rawVal,
            message:
              ".component-viewport must remain at z-index: 0 below card selection ring, ports, and toolbar.",
          });
        }
      }
    }
  }

  return violations;
}

function collectCssFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectCssFiles(full, out);
    else if (entry.isFile() && entry.name.endsWith(".css")) out.push(full);
  }
  return out.sort();
}

export function runCardChromeCheck(rootDir = process.cwd()) {
  const cardKinds = extractCardKinds(rootDir);
  const stylesDir = path.join(rootDir, "src/styles");
  const indexCssPath = path.join(stylesDir, "index.css");
  const cardShellCssPath = path.join(stylesDir, "card-shell.css");
  const violations = [];

  const indexCss = fs.readFileSync(indexCssPath, "utf8");
  const layerMatch = indexCss.match(/@layer\s+([^;]+);/);
  if (!layerMatch || !layerMatch[1].trim().endsWith("overrides")) {
    violations.push({
      file: "src/styles/index.css",
      line: 1,
      selector: "@layer",
      property: "layer-order",
      value: layerMatch?.[1] || "(missing)",
      message:
        "src/styles/index.css must declare @layer order ending with overrides.",
    });
  }
  if (!/@import\s+["']\.\/card-shell\.css["']/.test(indexCss)) {
    violations.push({
      file: "src/styles/index.css",
      line: 1,
      selector: "@import",
      property: "card-shell.css",
      value: "(missing)",
      message: "src/styles/index.css must import ./card-shell.css.",
    });
  }
  if (!/@import\s+["']\.\/address\.css["']\s+layer\(/m.test(indexCss)) {
    violations.push({
      file: "src/styles/index.css",
      line: 1,
      selector: "@import",
      property: "address.css",
      value: "(unlayered)",
      message: "src/styles/index.css must import ./address.css inside a @layer.",
    });
  }

  if (!fs.existsSync(cardShellCssPath)) {
    violations.push({
      file: "src/styles/card-shell.css",
      line: 1,
      selector: "(file)",
      property: "exists",
      value: "false",
      message: "src/styles/card-shell.css is required.",
    });
  } else {
    const shellCss = fs.readFileSync(cardShellCssPath, "utf8");
    for (const [needle, desc] of [
      ["@layer overrides", "@layer overrides"],
      ["overflow: visible !important", "overflow: visible !important"],
      ["isolation: isolate !important", "isolation: isolate !important"],
      ["z-index: 0 !important", "z-index: 0 !important"],
      ["z-index: var(--z-port)", "z-index: var(--z-port)"],
      ["z-index: var(--z-card-action)", "z-index: var(--z-card-action)"],
    ]) {
      if (!shellCss.includes(needle)) {
        violations.push({
          file: "src/styles/card-shell.css",
          line: 1,
          selector: ".card",
          property: desc,
          value: "(missing)",
          message: `src/styles/card-shell.css must declare ${desc}.`,
        });
      }
    }
  }

  const cssFiles = collectCssFiles(stylesDir);
  for (const abs of cssFiles) {
    const rel = path.relative(rootDir, abs).replace(/\\/g, "/");
    if (rel === "src/styles/index.css" || rel === "src/styles/card-shell.css") {
      continue;
    }
    const content = fs.readFileSync(abs, "utf8");
    violations.push(...auditCardChromeCss(content, rel, cardKinds));
  }

  return {
    ok: violations.length === 0,
    cardKinds,
    fileCount: cssFiles.length,
    violations,
  };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
) {
  const result = runCardChromeCheck(process.cwd());
  if (!result.ok) {
    console.error(
      `Card chrome CSS contract check failed (${result.violations.length} violation(s)):`,
    );
    for (const v of result.violations) {
      console.error(
        `  - ${v.file}:${v.line} [${v.selector}] ${v.property}: ${v.value}\n    ${v.message}`,
      );
    }
    process.exit(1);
  }
  console.log(
    `Card chrome CSS contract check passed (${result.fileCount} stylesheets audited across ${result.cardKinds.length} card kinds).`,
  );
}
