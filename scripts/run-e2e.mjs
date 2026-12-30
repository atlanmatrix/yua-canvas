import { spawn } from "node:child_process";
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
      stdio: ["ignore", "pipe", "pipe"],
    });
    const label = extraArgs.find((a) => a.startsWith("--project="))?.slice(10) || "pw";
    const prefixStream = (stream, target) => {
      let buf = "";
      stream.on("data", (chunk) => {
        buf += chunk.toString();
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          target.write(`[${label}] ${line}\n`);
        }
      });
      stream.on("end", () => {
        if (buf) target.write(`[${label}] ${buf}\n`);
      });
    };
    prefixStream(child.stdout, process.stdout);
    prefixStream(child.stderr, process.stderr);
    child.on("close", (code) => resolveRun(code ?? 1));
    child.on("error", (err) => {
      console.error(`[${label}] failed to spawn:`, err);
      resolveRun(1);
    });
  });
}

function runDirect(extraArgs, env) {
  return new Promise((resolveRun) => {
    const child = spawn(process.execPath, [pwBin, "test", ...extraArgs], {
      cwd: rootDir,
      env,
      stdio: "inherit",
    });
    child.on("close", (code) => resolveRun(code ?? 1));
    child.on("error", (err) => {
      console.error("Failed to spawn playwright:", err);
      resolveRun(1);
    });
  });
}

const startedAt = Date.now();
ensureE2eBuild({ force: process.env.PW_FORCE_BUILD === "1" });
const server = await startE2eServer({ port: 0, skipBuild: true });

const sharedEnv = {
  ...process.env,
  PW_PORT: String(server.port),
  PW_REUSE_SERVER: "1",
};

const forwardDirect = args.some(
  (a) =>
    a === "--project" ||
    a.startsWith("--project=") ||
    a === "--shard" ||
    a.startsWith("--shard=") ||
    a === "--list" ||
    a === "--ui" ||
    a === "--debug",
);

try {
  let exitCode = 0;
  if (forwardDirect) {
    exitCode = await runDirect(args, sharedEnv);
  } else {
    const totalWorkers =
      Number(process.env.PW_WORKERS) ||
      Math.max(2, Math.min(os.cpus().length, 6));
    const parallelWorkers = Math.max(1, totalWorkers - 1);
    const [parallelCode, clipboardCode] = await Promise.all([
      runPlaywright(
        [
          "--project=parallel",
          `--workers=${parallelWorkers}`,
          "--pass-with-no-tests",
          ...args,
        ],
        { ...sharedEnv, PW_OUTPUT_DIR: "test-results/parallel" },
      ),
      runPlaywright(
        [
          "--project=clipboard",
          "--workers=1",
          "--pass-with-no-tests",
          ...args,
        ],
        { ...sharedEnv, PW_OUTPUT_DIR: "test-results/clipboard" },
      ),
    ]);
    exitCode = parallelCode !== 0 || clipboardCode !== 0 ? 1 : 0;
    const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
    console.log(
      `[run-e2e] Done in ${elapsed}s (parallel=${parallelCode}, clipboard=${clipboardCode}, workers=${parallelWorkers}+1)`,
    );
  }
  process.exitCode = exitCode;
} finally {
  await server.close();
}
