import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(fileURLToPath(new URL("..", import.meta.url)));
export const e2eOutDir = join(rootDir, "dist-e2e");
const hashFile = join(e2eOutDir, ".e2e-build-hash");

function collectFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectFiles(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

export function computeE2eSourceHash() {
  const files = [
    join(rootDir, "index.html"),
    join(rootDir, "package.json"),
    join(rootDir, "package-lock.json"),
    join(rootDir, "vite.config.ts"),
    join(rootDir, "tsconfig.json"),
    join(rootDir, "scripts/pdfAssets.ts"),
    ...collectFiles(join(rootDir, "public")),
    ...collectFiles(join(rootDir, "src")),
  ]
    .filter((f) => existsSync(f))
    .sort();

  const hash = createHash("sha256");
  for (const file of files) {
    hash.update(relative(rootDir, file).replaceAll("\\", "/"));
    hash.update("\0");
    hash.update(readFileSync(file));
    hash.update("\0");
  }
  return hash.digest("hex");
}

export function ensureE2eBuild({ force = false } = {}) {
  const nextHash = computeE2eSourceHash();
  if (
    !force &&
    existsSync(join(e2eOutDir, "index.html")) &&
    existsSync(hashFile) &&
    readFileSync(hashFile, "utf8").trim() === nextHash
  ) {
    return { rebuilt: false, hash: nextHash, outDir: e2eOutDir };
  }

  const start = Date.now();
  execFileSync(
    process.execPath,
    [
      join(rootDir, "node_modules/vite/bin/vite.js"),
      "build",
      "--mode",
      "e2e",
      "--outDir",
      "dist-e2e",
    ],
    { cwd: rootDir, stdio: "inherit" },
  );
  mkdirSync(e2eOutDir, { recursive: true });
  writeFileSync(hashFile, nextHash + "\n");
  const elapsed = ((Date.now() - start) / 1000).toFixed(2);
  console.log(`[e2e-build] Built dist-e2e in ${elapsed}s`);
  return { rebuilt: true, hash: nextHash, outDir: e2eOutDir };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  ensureE2eBuild({ force: process.argv.includes("--force") });
}
