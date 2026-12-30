import {
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { test as base, expect } from "@playwright/test";

export type {
  BrowserContext,
  Download,
  Locator,
  Page,
  TestInfo,
} from "@playwright/test";
export { expect };

const STALE_LOCK_MS = 90_000;
const LOCK_POLL_MS = 25;

function isProcessDead(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ESRCH";
  }
}

function isLockStale(lockDir: string): boolean {
  try {
    const raw = readFileSync(join(lockDir, "owner.json"), "utf8");
    const info = JSON.parse(raw) as { pid?: number; at?: number };
    if (typeof info.pid === "number" && isProcessDead(info.pid)) {
      return true;
    }
    if (typeof info.at === "number" && Date.now() - info.at > STALE_LOCK_MS) {
      return true;
    }
    return false;
  } catch {
    try {
      return Date.now() - statSync(lockDir).mtimeMs > STALE_LOCK_MS;
    } catch {
      return false;
    }
  }
}

async function acquireClipboardLock(ownerLabel: string): Promise<() => void> {
  const lockName =
    process.env.PW_CLIPBOARD_LOCK_NAME || "yua-canvas-e2e-clipboard.lock";
  const lockDir = join(os.tmpdir(), lockName);
  const ownerFile = join(lockDir, "owner.json");
  const token = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  while (true) {
    try {
      mkdirSync(lockDir);
      try {
        writeFileSync(
          ownerFile,
          JSON.stringify({
            pid: process.pid,
            token,
            owner: ownerLabel,
            at: Date.now(),
          }),
        );
      } catch {
        // Directory creation already guarantees mutual exclusion.
      }
      return () => {
        try {
          const raw = readFileSync(ownerFile, "utf8");
          const parsed = JSON.parse(raw) as { token?: string };
          if (parsed.token !== token) return;
        } catch {
          // Owner file missing or unreadable; proceed with cleanup.
        }
        rmSync(lockDir, { recursive: true, force: true });
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") {
        throw err;
      }
      if (isLockStale(lockDir)) {
        rmSync(lockDir, { recursive: true, force: true });
        continue;
      }
      await new Promise((resolve) => setTimeout(resolve, LOCK_POLL_MS));
    }
  }
}

export const test = base.extend<{ _clipboardLock: void }>({
  _clipboardLock: [
    async ({}, use, testInfo) => {
      if (!testInfo.tags.includes("@clipboard")) {
        await use();
        return;
      }
      const originalTimeout = testInfo.timeout;
      const waitStart = Date.now();
      testInfo.setTimeout(originalTimeout + STALE_LOCK_MS);
      const release = await acquireClipboardLock(testInfo.titlePath.join(" > "));
      testInfo.setTimeout(originalTimeout + (Date.now() - waitStart));
      try {
        await use();
      } finally {
        release();
      }
    },
    { auto: true },
  ],
});
