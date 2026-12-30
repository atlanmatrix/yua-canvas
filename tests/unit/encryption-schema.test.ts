import { expect, test } from "vitest";
import { validEnvelope, validLockProfile } from "../../src/data/encryptionSchema";
import {
  getAutosaveDebounceMs,
  getCloudRetryDelayMs,
  getCloudSyncDebounceMs,
  getPbkdf2RuntimeIterations,
  PROD_PBKDF2_ITERATIONS,
} from "../../src/shared/runtimeConfig";

const b64 = (byteCount: number) =>
  Buffer.alloc(byteCount, 0x42).toString("base64");

function makeProfile(overrides: Record<string, unknown> = {}) {
  return {
    version: 1,
    kdf: "PBKDF2-SHA256",
    iterations: 600000,
    salt: b64(16),
    check: { iv: b64(12), ciphertext: b64(32) },
    ...overrides,
  };
}

function makeEnvelope(overrides: Record<string, unknown> = {}) {
  return {
    version: 1,
    id: "123e4567-e89b-12d3-a456-426614174000",
    profile: makeProfile(),
    wrappedKey: { iv: b64(12), ciphertext: b64(48) },
    dataIV: b64(12),
    ...overrides,
  };
}

test("runtimeConfig preserves production constants and defaults outside e2e mode", () => {
  expect(PROD_PBKDF2_ITERATIONS).toBe(600_000);
  expect(getAutosaveDebounceMs()).toBe(600);
  expect(getCloudSyncDebounceMs()).toBe(1500);
  expect(getCloudRetryDelayMs(0)).toBe(600);
  expect(getCloudRetryDelayMs(1)).toBe(1200);
  expect(getPbkdf2RuntimeIterations(600_000)).toBe(600_000);
});

test("validLockProfile enforces iterations === 600000 and exact schema", () => {
  expect(validLockProfile(makeProfile())).toBe(true);
  expect(validLockProfile(makeProfile({ iterations: 1 }))).toBe(false);
  expect(validLockProfile(makeProfile({ iterations: 10000 }))).toBe(false);
  expect(validLockProfile(makeProfile({ salt: b64(15) }))).toBe(false);
  expect(
    validLockProfile(
      makeProfile({ check: { iv: b64(12), ciphertext: b64(31) } }),
    ),
  ).toBe(false);
  expect(validLockProfile(makeProfile({ extra: true }))).toBe(false);
  expect(validLockProfile(makeProfile({ kdf: "SCRYPT" }))).toBe(false);
});

test("validEnvelope checks UUID, wrappedKey sizes, taskIds, and anchorIds bounds", () => {
  expect(validEnvelope(makeEnvelope())).toBe(true);
  expect(
    validEnvelope(makeEnvelope({ taskIds: ["t1"], anchorIds: ["a1"] })),
  ).toBe(true);
  expect(validEnvelope(makeEnvelope({ id: "not-a-uuid" }))).toBe(false);
  expect(
    validEnvelope(
      makeEnvelope({ wrappedKey: { iv: b64(12), ciphertext: b64(47) } }),
    ),
  ).toBe(false);
  expect(validEnvelope(makeEnvelope({ dataIV: b64(11) }))).toBe(false);
  expect(
    validEnvelope(makeEnvelope({ profile: makeProfile({ iterations: 1000 }) })),
  ).toBe(false);
  expect(
    validEnvelope(
      makeEnvelope({ anchorIds: Array.from({ length: 1001 }, (_, i) => `${i}`) }),
    ),
  ).toBe(false);
  expect(validEnvelope(makeEnvelope({ taskIds: [123] }))).toBe(false);
  expect(validEnvelope(makeEnvelope({ password: "secret" }))).toBe(false);
});
