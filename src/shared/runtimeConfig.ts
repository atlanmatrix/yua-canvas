export const PROD_AUTOSAVE_DEBOUNCE_MS = 600;
export const PROD_CLOUD_SYNC_DEBOUNCE_MS = 1500;
export const PROD_CLOUD_RETRY_DELAYS_MS = [600, 1200] as const;
export const PROD_PBKDF2_ITERATIONS = 600_000 as const;

const E2E_DEFAULT_AUTOSAVE_DEBOUNCE_MS = 80;
const E2E_DEFAULT_CLOUD_SYNC_DEBOUNCE_MS = 1500;
const E2E_DEFAULT_CLOUD_RETRY_DELAYS_MS = [40, 80] as const;
const E2E_DEFAULT_PBKDF2_ITERATIONS = 1_000;

export type E2eRuntimeOverrides = {
  autosaveMs?: number;
  cloudSyncDebounceMs?: number;
  cloudRetryDelaysMs?: readonly [number, number];
  pbkdf2Iterations?: number;
};

declare global {
  interface Window {
    __YUA_E2E_CONFIG__?: E2eRuntimeOverrides;
    __yuaTest?: (name: string) => Promise<any>;
  }
}

const isE2eBuild = import.meta.env.MODE === "e2e";

function e2eOverrides(): E2eRuntimeOverrides | undefined {
  if (!isE2eBuild || typeof window === "undefined") return undefined;
  return window.__YUA_E2E_CONFIG__;
}

export function getAutosaveDebounceMs(): number {
  if (!isE2eBuild) return PROD_AUTOSAVE_DEBOUNCE_MS;
  return e2eOverrides()?.autosaveMs ?? E2E_DEFAULT_AUTOSAVE_DEBOUNCE_MS;
}

export function getCloudSyncDebounceMs(): number {
  if (!isE2eBuild) return PROD_CLOUD_SYNC_DEBOUNCE_MS;
  return (
    e2eOverrides()?.cloudSyncDebounceMs ?? E2E_DEFAULT_CLOUD_SYNC_DEBOUNCE_MS
  );
}

export function getCloudRetryDelayMs(attempt: number): number {
  const delays = isE2eBuild
    ? (e2eOverrides()?.cloudRetryDelaysMs ?? E2E_DEFAULT_CLOUD_RETRY_DELAYS_MS)
    : PROD_CLOUD_RETRY_DELAYS_MS;
  return attempt === 0 ? delays[0] : delays[1];
}

export function getPbkdf2RuntimeIterations(profileIterations: number): number {
  if (!isE2eBuild) return profileIterations;
  const override = e2eOverrides()?.pbkdf2Iterations;
  return Math.min(profileIterations, override ?? E2E_DEFAULT_PBKDF2_ITERATIONS);
}
