export const LOCAL_STORE_KEYS = {
  preferences: "yua-preferences",
  cloudServers: "yua-cloud-servers",
  cloudTokenPrefix: "yua-cloud-token:",
  cloudUserCachePrefix: "yua-cloud-user:",
  cloudSyncMetaPrefix: "yua-cloud-sync:",
  syncBaselinePrefix: "yua-cloud-baseline:",
  legacyCloudBaseline: "yua-cloud-baseline",
  syncClientId: "yua-sync-client-id",
  spotlightLastQuery: "yua-tool:spotlight-last-query",
  scheduleNotified: "yua-schedule-notified-v1",
  pinBarCollapsed: "yua-pin-bar-collapsed",
  localLauncherKey: "yua-local-launcher-key",
  localLauncherInstalled: "yua-local-launcher-installed",
  syncSignal: "yua-canvas:sync-signal",
  toolPrefix: "yua-tool:",
} as const;

function storage(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export function readLocalString(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writeLocalString(key: string, value: string): void {
  try {
    storage()?.setItem(key, value);
  } catch {
    // Ignore quota / privacy-mode errors.
  }
}

export function removeLocalKey(key: string): void {
  try {
    storage()?.removeItem(key);
  } catch {
    // Ignore privacy-mode errors.
  }
}

export function listLocalKeys(prefix = ""): string[] {
  try {
    const store = storage();
    if (!store) return [];
    const keys: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (key !== null && (!prefix || key.startsWith(prefix))) {
        keys.push(key);
      }
    }
    return keys;
  } catch {
    return [];
  }
}

export function removeLocalByPrefix(prefix: string): void {
  for (const key of listLocalKeys(prefix)) {
    removeLocalKey(key);
  }
}

export function readLocalJson<T>(key: string, fallback: T): T;
export function readLocalJson<T>(key: string): T | null;
export function readLocalJson<T>(key: string, fallback: T | null = null): T | null {
  const raw = readLocalString(key);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeLocalJson(key: string, value: unknown): void {
  try {
    writeLocalString(key, JSON.stringify(value));
  } catch {
    // Ignore unserializable values.
  }
}

export const localStore = {
  keys: LOCAL_STORE_KEYS,
  getString: readLocalString,
  setString: writeLocalString,
  remove: removeLocalKey,
  listKeys: listLocalKeys,
  removeByPrefix: removeLocalByPrefix,
  getJson: readLocalJson,
  setJson: writeLocalJson,
};
