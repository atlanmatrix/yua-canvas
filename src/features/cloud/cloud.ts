import { importBoard, type Board } from "../../data";
import { LOCAL_STORE_KEYS, readLocalString } from "../../data/localStore";
export class CloudError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public details?: any,
  ) {
    super(message);
  }
}
export function serverOrigin(value: string) {
  const u = new URL(value.trim());
  if (
    (u.protocol !== "https:" &&
      !(
        u.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)
      )) ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.pathname !== "/"
  )
    throw Error("请输入服务器 HTTPS 来源地址（本地可使用 HTTP）");
  return u.origin;
}
/** Built-in Yua website server; it speaks the `/api/canvas-sync` envelope protocol. */
export const OFFICIAL_ORIGIN = "https://yua.im";
export const OFFICIAL_API = OFFICIAL_ORIGIN + "/api/canvas-sync";
export function cloudClient(
  origin = "",
  signal?: () => AbortSignal,
  options: { apiBase?: string; envelope?: boolean } = {},
) {
  const apiBase = options.apiBase ?? origin + "/api";
  const authKey = LOCAL_STORE_KEYS.cloudTokenPrefix + origin;
  const requestSignal = () => {
    const current = signal?.();
    return current
      ? AbortSignal.any([current, AbortSignal.timeout(45000)])
      : AbortSignal.timeout(45000);
  };
  const headers = (): Record<string, string> => {
    const token = origin ? readLocalString(authKey) : null;
    return token ? { Authorization: "Bearer " + token } : {};
  };
  async function api(path: string, init: RequestInit = {}) {
    const response = await fetch(apiBase + path, {
      signal: requestSignal(),
      ...init,
      headers: (() => {
        const defaults: Record<string, string> = { ...headers() };
        if (init.body !== undefined) {
          defaults["Content-Type"] = "application/json";
        }
        const h = new Headers(defaults);
        new Headers(init.headers).forEach((v, k) => h.set(k, v));
        return h;
      })(),
    });
    if (!response.headers.get("Content-Type")?.includes("application/json"))
      throw new CloudError(503, "当前站点未启用云服务，本地功能仍可使用");
    const data = await response.json();
    if (!response.ok)
      throw new CloudError(
        response.status,
        data?.error?.message || data?.message || "云端请求失败",
        data?.error?.code,
        data?.error?.details,
      );
    // The official server wraps successful payloads as `{ data: ... }`.
    return options.envelope ? data?.data : data;
  }
  async function uploadCloud(board: Board, revision: number) {
    const packed = await packCloud(board);
    for (const [id, blob] of packed.assets)
      await api("/assets/" + id, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: blob,
      });
    const result = await api("/canvas", {
      method: "PUT",
      body: JSON.stringify({
        baseRevision: revision,
        snapshot: packed.snapshot,
      }),
    });
    return { ...result, fingerprint: packed.fingerprint };
  }
  async function unpackCloud(snapshot: any, token?: string) {
    const refs = new Map<string, string>();
    let count = 0;
    function scan(b: any, depth = 0) {
      if (!b || !Array.isArray(b.cards) || depth > 32)
        throw Error("分享画布格式无效");
      count += b.cards.length;
      if (count > 10000) throw Error("画布元素过多");
      for (const c of b.cards) {
        if (c.archiveFile) {
          if (!/^[a-f0-9]{64}$/.test(c.archiveFile))
            throw Error("附件引用无效");
          refs.set(c.archiveFile, c.mime || "application/octet-stream");
        }
        if (c.kind === "gallery" && Array.isArray(c.gallery)) {
          for (const item of c.gallery) {
            if (item?.archiveFile) {
              if (!/^[a-f0-9]{64}$/.test(item.archiveFile))
                throw Error("附件引用无效");
              refs.set(
                item.archiveFile,
                item.mime || "application/octet-stream",
              );
            }
          }
        }
        if (c.canvas) scan(c.canvas, depth + 1);
      }
    }
    scan(snapshot);
    const assets = new Map<string, Blob>();
    for (const [id, mime] of refs) {
      const response = await fetch(apiBase + "/assets/" + id, {
        signal: requestSignal(),
        headers: token ? { "X-Share-Token": token } : headers(),
      });
      if (!response.ok) throw Error("附件不存在或分享已失效");
      const bytes = await response.arrayBuffer();
      if ((await digest(bytes)) !== id) throw Error("附件完整性校验失败");
      assets.set(id, new Blob([bytes], { type: mime }));
    }
    return importBoard(JSON.stringify(snapshot), (id) => assets.get(id));
  }

  return { api, uploadCloud, unpackCloud, authKey };
}
export const digest = async (bytes: BufferSource) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
export async function packCloud(board: Board) {
  board = await (await import("../../data/encryption")).sealBoard(board);
  const assets = new Map<string, Blob>();
  async function pack(b: Board): Promise<any> {
    const cards = [];
    for (const c of b.cards) {
      let archiveFile: string | undefined;
      if (c.blob) {
        if (c.blob.size > 25 * 1024 * 1024)
          throw Error("单个附件不能超过 25 MB");
        archiveFile = await digest(await c.blob.arrayBuffer());
        assets.set(archiveFile, c.blob);
      }
      let gallery: any[] | undefined;
      if (c.kind === "gallery" && c.gallery) {
        gallery = [];
        for (const item of c.gallery) {
          if (item.blob.size > 25 * 1024 * 1024)
            throw Error("单个附件不能超过 25 MB");
          const itemHash = await digest(await item.blob.arrayBuffer());
          assets.set(itemHash, item.blob);
          gallery.push({
            ...item,
            blobType: item.blob.type,
            blobName: item.blob instanceof File ? item.blob.name : undefined,
            blobLastModified:
              item.blob instanceof File ? item.blob.lastModified : undefined,
            blob: undefined,
            archiveFile: itemHash,
          });
        }
      }
      cards.push({
        ...c,
        blobType: c.blob?.type,
        blobName: c.blob instanceof File ? c.blob.name : undefined,
        blobLastModified:
          c.blob instanceof File ? c.blob.lastModified : undefined,
        blob: undefined,
        archiveFile,
        ...(gallery ? { gallery } : {}),
        canvas: c.canvas ? await pack(c.canvas) : undefined,
      });
    }
    return { ...b, cards };
  }
  const snapshot = await pack(board),
    raw = JSON.stringify(snapshot);
  if (new TextEncoder().encode(raw).length > 5 * 1024 * 1024 - 1024)
    throw Error("画布结构超过 5 MB 限制");
  return {
    snapshot,
    assets,
    fingerprint: await digest(new TextEncoder().encode(raw)),
  };
}

export const { api, uploadCloud, unpackCloud } = cloudClient();
