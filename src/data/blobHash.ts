const HEX_64_RE = /^[a-f0-9]{64}$/;
const DEFAULT_MAX_BYTES_ERROR = "单个附件不能超过 25 MB";
const blobDigestCache = new WeakMap<Blob, Promise<string>>();

export async function sha256Bytes(data: BufferSource): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function seedBlobSha256(blob: Blob, hash: string): void {
  if (!HEX_64_RE.test(hash) || blobDigestCache.has(blob)) return;
  blobDigestCache.set(blob, Promise.resolve(hash));
}

export function blobSha256(blob: Blob, maxBytes?: number): Promise<string> {
  if (typeof maxBytes === "number" && blob.size > maxBytes) {
    return Promise.reject(Error(DEFAULT_MAX_BYTES_ERROR));
  }
  const cached = blobDigestCache.get(blob);
  if (cached) return cached;
  const task = blob
    .arrayBuffer()
    .then((buf) => sha256Bytes(buf))
    .catch((err) => {
      blobDigestCache.delete(blob);
      throw err;
    });
  blobDigestCache.set(blob, task);
  return task;
}
