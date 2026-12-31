import { afterEach, describe, expect, test, vi } from "vitest";
import { emptyBoard } from "../../src/data/boardModel";
import {
  CloudSyncManager,
  summarizeCloudProgress,
  type CloudServer,
} from "../../src/features/cloud/cloudSyncManager";
import type { SyncProgress } from "../../src/features/cloud/syncEngine";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

const originalLocalStorage = Object.getOwnPropertyDescriptor(
  globalThis,
  "localStorage",
);

afterEach(() => {
  if (originalLocalStorage) {
    Object.defineProperty(globalThis, "localStorage", originalLocalStorage);
  } else {
    delete (globalThis as { localStorage?: Storage }).localStorage;
  }
});

describe("CloudSyncManager", () => {
  test("summarizeCloudProgress prioritizes conflict > error/offline > active > waiting-client", () => {
    const servers: CloudServer[] = [
      { id: "a", name: "A", origin: "https://a.example.com", selected: true },
      { id: "b", name: "B", origin: "https://b.example.com", selected: true },
      { id: "c", name: "C", origin: "https://c.example.com", selected: true },
    ];
    const mk = (id: string, phase: SyncProgress["phase"]): SyncProgress => ({
      serverId: id,
      serverName: id.toUpperCase(),
      phase,
      updatedAt: 1,
    });

    expect(
      summarizeCloudProgress(servers, {
        a: mk("a", "waiting-client"),
        b: mk("b", "uploading"),
      })?.serverId,
    ).toBe("b");

    expect(
      summarizeCloudProgress(servers, {
        a: mk("a", "uploading"),
        b: mk("b", "error"),
      })?.serverId,
    ).toBe("b");

    expect(
      summarizeCloudProgress(servers, {
        a: mk("a", "error"),
        b: mk("b", "uploading"),
        c: mk("c", "conflict"),
      })?.serverId,
    ).toBe("c");

    expect(summarizeCloudProgress(servers, {})).toBeNull();
  });

  test("handles server CRUD, validation, duplicate rejection, and subscriber notifications", async () => {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: createMemoryStorage(),
    });
    const manager = new CloudSyncManager({
      getBoard: () => emptyBoard,
      isReady: () => false,
      restore: () => {},
    });
    const listener = vi.fn();
    const unsub = manager.subscribe(listener);

    try {
      expect(manager.getSnapshot().servers).toHaveLength(1);
      expect(manager.getSnapshot().servers[0].id).toBe("official");

      expect(() =>
        manager.saveServer("add", "", "https://self.example.com"),
      ).toThrow();
      expect(() =>
        manager.saveServer("add", "Insecure", "http://evil.example.com"),
      ).toThrow();

      manager.saveServer("add", "Self Host", "https://self.example.com");
      expect(listener).toHaveBeenCalled();
      const added = manager
        .getSnapshot()
        .servers.find((s) => s.origin === "https://self.example.com");
      expect(added).toBeDefined();
      expect(manager.getSnapshot().activeServerId).toBe(added!.id);

      expect(() =>
        manager.saveServer("add", "Duplicate", "https://self.example.com"),
      ).toThrow();

      manager.saveServer(
        "edit",
        "Self Host 2",
        "https://self2.example.com",
        added,
      );
      expect(
        manager.getSnapshot().servers.find((s) => s.id === added!.id)?.name,
      ).toBe("Self Host 2");

      manager.toggleSelected(added!.id);
      expect(
        manager.getSnapshot().servers.find((s) => s.id === added!.id)?.selected,
      ).toBe(true);

      await manager.deleteServer(
        manager.getSnapshot().servers.find((s) => s.id === added!.id)!,
      );
      expect(manager.getSnapshot().servers).toHaveLength(1);
      expect(manager.getSnapshot().activeServerId).toBe("official");
    } finally {
      unsub();
      manager.dispose();
    }
  });

  test("survives StrictMode start -> stop -> start lifecycle without dropping subscribers", () => {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: createMemoryStorage(),
    });
    const manager = new CloudSyncManager({
      getBoard: () => emptyBoard,
      isReady: () => false,
      restore: () => {},
    });
    const listener = vi.fn();
    const unsub = manager.subscribe(listener);

    try {
      manager.start();
      manager.stop();
      manager.start();

      manager.saveServer("add", "Strict Host", "https://strict.example.com");
      expect(listener).toHaveBeenCalled();
      expect(
        manager
          .getSnapshot()
          .servers.some((s) => s.origin === "https://strict.example.com"),
      ).toBe(true);
    } finally {
      unsub();
      manager.dispose();
    }
  });
});
