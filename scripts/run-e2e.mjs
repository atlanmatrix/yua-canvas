import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import os from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ensureE2eBuild } from "./build-e2e.mjs";
import { startE2eServer } from "./e2e-server.mjs";

const rootDir = resolve(fileURLToPath(new URL("..", import.meta.url)));
const pwBin = join(rootDir, "node_modules/@playwright/test/cli.js");
const args = process.argv.slice(2);

function runPlaywright(extraArgs, env) {
  return new Promise((resolveRun) => {
    const child = spawn(process.execPath, [pwBin, "test", ...extraArgs], {
      cwd: rootDir,
      env,
      stdio: "inherit",
    });
    child.on("close", (code) => resolveRun(code ?? 1));
    child.on("error", (err) => {
      console.error("[run-e2e] failed to spawn playwright:", err);
      resolveRun(1);
    });
  });
}

const startedAt = Date.now();
ensureE2eBuild({ force: process.env.PW_FORCE_BUILD === "1" });
const server = await startE2eServer({ port: 0, skipBuild: true });

const lockName =
  process.env.PW_CLIPBOARD_LOCK_NAME || `yua-canvas-clipboard-${process.pid}.lock`;
const lockPath = join(os.tmpdir(), lockName);
rmSync(lockPath, { recursive: true, force: true });

const workers =
  Number(process.env.PW_WORKERS) ||
  Math.max(2, Math.min(os.cpus().length, 6));

const env = {
  ...process.env,
  PW_PORT: String(server.port),
  PW_REUSE_SERVER: "1",
  PW_CLIPBOARD_LOCK_NAME: lockName,
};

try {
  const exitCode = await runPlaywright(args, env);
  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`[run-e2e] Done in ${elapsed}s (exit=${exitCode}, workers=${workers})`);
  process.exitCode = exitCode;
} finally {
  rmSync(lockPath, { recursive: true, force: true });
  await server.close();
}
