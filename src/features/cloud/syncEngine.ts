import { LOCAL_STORE_KEYS, readLocalString } from "../../data/localStore";
import {
  assembleBoardFromManifest,
  collectLocalBlobsByHash,
  collectManifestAssetRefs,
  decomposeBoardToManifest,
  manifestObjectTypes,
  sha256Text,
  type CanvasManifest,
  type DecomposedBoard,
} from "./canvasManifest";
import {
  diffAndMergeBoards,
  normalizeServerConflicts,
  type CanvasConflict,
} from "./canvasMerge";
import { cloudClient, CloudError, digest, packCloud } from "./cloud";
import { t as tr } from "../../shared/i18n";
import { serverApiBase } from "./officialAuth";
import {
  getCachedObjects,
  putCachedObjects,
  readSyncBase,
  readSyncState,
  saveRecoverySnapshot,
  saveSyncState,
  type Board,
  type ServerSyncState,
} from "../../data";

export type SyncPhase =
  | "idle"
  | "waiting-client"
  | "checking"
  | "preparing"
  | "downloading"
  | "uploading"
  | "merging"
  | "synced"
  | "conflict"
  | "offline"
  | "error";

export type SyncProgress = {
  serverId: string;
  serverName: string;
  phase: SyncPhase;
  completed?: number;
  total?: number;
  detail?: string;
  updatedAt: number;
};

export type CloudLiveSummary = {
  serverId: string;
  serverName: string;
  phase: SyncPhase;
  label: string;
  completed?: number;
  total?: number;
  activeCount: number;
};

export type ResolverSessionData = {
  localBoard: Board;
  remoteBoard: Board;
  baseMerged: Board;
  conflicts: CanvasConflict[];
  autoMergedCount: number;
  remoteRevision: number;
  remoteUpdatedAt: string | null;
};

export type SyncBaseline = {
  owner: string;
  revision: number;
  fingerprint: string;
  manifestHash?: string;
  syncedAt?: string;
};

export type HeadResponse = {
  protocol_version?: number;
  revision: number;
  manifest_hash: string | null;
  updated_at: string | null;
  changed?: boolean;
};

export type SyncEngineHost = {
  server: { id: string; name: string; origin: string };
  signal: () => AbortSignal;
  getBoard: () => Board;
  isAllowed: (manual: boolean) => boolean;
  adoptBoard: (board: Board, mode?: "merge" | "replace") => Promise<Board>;
  getLegacyBaseline: () => SyncBaseline | null;
  writeLegacyBaseline: (baseline: SyncBaseline) => void;
  setRemoteMeta: (
    rev: number | null,
    updatedAt: string | null,
    dataUrl?: string | null,
  ) => void;
  setLastSyncedAt: (syncedAt: string | null) => void;
  setStatus: (status: string) => void;
  setProgress: (progress: SyncProgress) => void;
  setConflictState: (
    details: Record<string, any> | null,
    session?: ResolverSessionData | null,
  ) => void;
  clearConflictState: () => void;
  clearErrorState: () => void;
  refreshRecoveries: () => void;
  onProtocolDetected?: (protocol: "v1" | "v2") => void;
};

const CLOUD_SYNC_LOCK_NAME = "yua-canvas:cloud-sync";
const MAX_OBJECT_BATCH = 200;
const MAX_MISSING_QUERY = 5000;

let fallbackLockBusy = false;
let fallbackLockQueue: Promise<unknown> = Promise.resolve();

export function syncPhaseLabel(phase: SyncPhase): string {
  switch (phase) {
    case "waiting-client":
      return "等待其它客户端中";
    case "checking":
      return "检查更新中";
    case "preparing":
      return "整理变更中";
    case "downloading":
      return "数据下载中";
    case "uploading":
      return "数据上传中";
    case "merging":
      return "静默合并中";
    case "synced":
      return "已与云端同步";
    case "conflict":
      return "同步冲突";
    case "offline":
      return "离线";
    case "error":
      return "同步失败";
    default:
      return "待同步";
  }
}

export function isActiveSyncPhase(phase: SyncPhase): boolean {
  return (
    phase === "waiting-client" ||
    phase === "checking" ||
    phase === "preparing" ||
    phase === "downloading" ||
    phase === "uploading" ||
    phase === "merging"
  );
}

export function formatSyncProgressText(progress: SyncProgress): string {
  const label = tr(syncPhaseLabel(progress.phase));
  if (
    typeof progress.completed === "number" &&
    typeof progress.total === "number" &&
    progress.total > 0
  ) {
    return `${label} (${progress.completed}/${progress.total})`;
  }
  return label;
}

export async function withCloudSyncLock<T>(
  signal: AbortSignal | undefined,
  onWaiting: (() => void) | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  if (signal?.aborted) {
    throw signal.reason instanceof Error
      ? signal.reason
      : new DOMException("Aborted", "AbortError");
  }

  if (
    typeof navigator !== "undefined" &&
    navigator.locks &&
    typeof navigator.locks.request === "function"
  ) {
    let executed = false;
    let directResult!: T;
    await navigator.locks.request(
      CLOUD_SYNC_LOCK_NAME,
      { ifAvailable: true },
      async (lock) => {
        if (!lock) return;
        executed = true;
        directResult = await fn();
      },
    );
    if (executed) return directResult;

    onWaiting?.();
    if (signal) {
      return navigator.locks.request(
        CLOUD_SYNC_LOCK_NAME,
        { signal },
        async () => fn(),
      );
    }
    return navigator.locks.request(CLOUD_SYNC_LOCK_NAME, async () => fn());
  }

  if (fallbackLockBusy) {
    onWaiting?.();
  }
  const previous = fallbackLockQueue;
  let release!: () => void;
  fallbackLockQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  if (signal?.aborted) {
    release();
    throw signal.reason instanceof Error
      ? signal.reason
      : new DOMException("Aborted", "AbortError");
  }
  fallbackLockBusy = true;
  try {
    return await fn();
  } finally {
    fallbackLockBusy = false;
    release();
  }
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function createMutationId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `mut-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export class SyncEngine {
  private protocol: "unknown" | "v2" | "v1" = "unknown";
  private lastDecomposed: { board: Board; result: DecomposedBoard } | null =
    null;

  constructor(private readonly host: SyncEngineHost) {}

  getProtocol(): "unknown" | "v2" | "v1" {
    return this.protocol;
  }

  private setProtocol(next: "v1" | "v2") {
    if (this.protocol !== next) {
      this.protocol = next;
      this.host.onProtocolDetected?.(next);
    }
  }

  private client() {
    return cloudClient(this.host.server.origin, this.host.signal, {
      apiBase: serverApiBase(this.host.server.origin),
      envelope: true,
    });
  }

  private emitPhase(
    phase: SyncPhase,
    opts?: { completed?: number; total?: number; detail?: string },
  ) {
    this.host.setProgress({
      serverId: this.host.server.id,
      serverName: this.host.server.name,
      phase,
      ...(opts?.completed !== undefined ? { completed: opts.completed } : {}),
      ...(opts?.total !== undefined ? { total: opts.total } : {}),
      ...(opts?.detail !== undefined ? { detail: opts.detail } : {}),
      updatedAt: Date.now(),
    });
  }

  private async getDecomposed(board: Board): Promise<DecomposedBoard> {
    if (this.lastDecomposed && this.lastDecomposed.board === board) {
      return this.lastDecomposed.result;
    }
    const result = await decomposeBoardToManifest(board);
    this.lastDecomposed = { board, result };
    return result;
  }

  private async loadValidState(owner: string): Promise<ServerSyncState | null> {
    const stored = await readSyncState(this.host.server.id).catch(
      () => undefined,
    );
    if (stored && stored.owner === owner) return stored;
    const legacy = this.host.getLegacyBaseline();
    if (legacy && legacy.owner === owner) {
      return {
        serverId: this.host.server.id,
        owner: legacy.owner,
        revision: legacy.revision,
        fingerprint: legacy.fingerprint,
        ...(legacy.manifestHash ? { manifestHash: legacy.manifestHash } : {}),
        ...(legacy.syncedAt ? { syncedAt: legacy.syncedAt } : {}),
      };
    }
    return null;
  }

  private async recordSyncedState(params: {
    owner: string;
    revision: number;
    fingerprint: string;
    manifestHash?: string;
    syncedAt: string;
    baseBoard?: Board;
    baseManifest?: CanvasManifest;
  }) {
    const baseline: SyncBaseline = {
      owner: params.owner,
      revision: params.revision,
      fingerprint: params.fingerprint,
      ...(params.manifestHash ? { manifestHash: params.manifestHash } : {}),
      syncedAt: params.syncedAt,
    };
    this.host.writeLegacyBaseline(baseline);
    this.host.setLastSyncedAt(params.syncedAt);
    await saveSyncState({
      serverId: this.host.server.id,
      owner: params.owner,
      revision: params.revision,
      fingerprint: params.fingerprint,
      ...(params.manifestHash ? { manifestHash: params.manifestHash } : {}),
      syncedAt: params.syncedAt,
      ...(params.baseBoard ? { baseBoard: params.baseBoard } : {}),
      ...(params.baseManifest
        ? { baseManifest: params.baseManifest as Record<string, unknown> }
        : {}),
    }).catch(() => {});
  }

  async probeHead(
    knownRevision?: number,
    knownManifestHash?: string,
  ): Promise<HeadResponse | null> {
    if (this.protocol === "v1") return null;

    const params = new URLSearchParams();
    if (typeof knownRevision === "number" && knownRevision >= 0) {
      params.set("known_revision", String(knownRevision));
    }
    if (knownManifestHash) {
      params.set("known_manifest_hash", knownManifestHash);
    }
    const qs = params.toString();
    const path = qs ? `/head?${qs}` : "/head";

    // When protocol capability is not yet detected, fail fast on unmocked/v1 endpoints.
    const parentSignal = this.host.signal();
    const probeTimeoutMs = this.protocol === "unknown" ? 10000 : 15000;
    const probeCtrl = new AbortController();
    const onParentAbort = () => probeCtrl.abort(parentSignal.reason);
    if (parentSignal.aborted) probeCtrl.abort(parentSignal.reason);
    else parentSignal.addEventListener("abort", onParentAbort, { once: true });
    const timer = setTimeout(
      () => probeCtrl.abort(new DOMException("ProbeTimeout", "TimeoutError")),
      probeTimeoutMs,
    );

    try {
      const apiBase = serverApiBase(this.host.server.origin);
      const token =
        this.host.server.origin &&
        readLocalString(LOCAL_STORE_KEYS.cloudTokenPrefix + this.host.server.origin);
      const res = await fetch(apiBase + path, {
        signal: probeCtrl.signal,
        headers: token ? { Authorization: "Bearer " + token } : undefined,
      });
      if (!res.headers.get("Content-Type")?.includes("application/json")) {
        throw new CloudError(503, "当前站点未启用云服务，本地功能仍可使用");
      }
      const payload = await res.json();
      if (!res.ok) {
        throw new CloudError(
          res.status,
          payload?.error?.message || payload?.message || "云端请求失败",
          payload?.error?.code,
          payload?.error?.details,
        );
      }
      const head = payload?.data as HeadResponse | undefined;
      if (head && head.protocol_version === 2) {
        this.setProtocol("v2");
        return head;
      }
      if (this.protocol === "unknown") {
        this.setProtocol("v1");
        return null;
      }
      throw new CloudError(502, "云端协议响应无效");
    } catch (err) {
      if (parentSignal.aborted) throw err;
      if (this.protocol === "unknown") {
        const isV1Unsupported =
          (err instanceof CloudError &&
            (err.status === 404 ||
              err.status === 405 ||
              err.status === 501 ||
              err.status === 503)) ||
          err instanceof TypeError ||
          (err instanceof DOMException && err.name === "TimeoutError");
        if (isV1Unsupported) {
          this.setProtocol("v1");
          return null;
        }
      }
      throw err;
    } finally {
      clearTimeout(timer);
      parentSignal.removeEventListener("abort", onParentAbort);
    }
  }

  private async hydrateManifest(
    manifest: CanvasManifest,
    opts?: {
      localObjects?: Map<string, string>;
      extraObjects?: Record<string, string>;
      localBlobs?: Map<string, Blob>;
      reportProgress?: boolean;
    },
  ): Promise<Board> {
    const { api, authKey } = this.client();
    const types = manifestObjectTypes(manifest);
    const allObjectHashes = Array.from(types.keys());
    const objectsByHash = new Map<string, string>();
    const remainingObjects: string[] = [];

    for (const hash of allObjectHashes) {
      const fromLocal = opts?.localObjects?.get(hash);
      if (fromLocal !== undefined) {
        objectsByHash.set(hash, fromLocal);
        continue;
      }
      const fromExtra = opts?.extraObjects?.[hash];
      if (fromExtra !== undefined) {
        objectsByHash.set(hash, fromExtra);
        continue;
      }
      remainingObjects.push(hash);
    }

    if (remainingObjects.length > 0) {
      const cached = await getCachedObjects(remainingObjects).catch(
        () => new Map(),
      );
      const stillMissing: string[] = [];
      for (const hash of remainingObjects) {
        const hit = cached.get(hash);
        if (hit && hit.payload) {
          objectsByHash.set(hash, hit.payload);
        } else {
          stillMissing.push(hash);
        }
      }

      if (stillMissing.length > 0) {
        let fetchedCount = 0;
        const estimatedTotal = stillMissing.length;
        if (opts?.reportProgress) {
          this.emitPhase("downloading", {
            completed: 0,
            total: estimatedTotal,
          });
        }

        const batches = chunkArray(stillMissing, MAX_OBJECT_BATCH);
        const toCache: Array<{
          hash: string;
          entityType: string;
          payload: string;
          updatedAt: number;
        }> = [];

        for (const batch of batches) {
          const res = await api("/objects/batch-get", {
            method: "POST",
            body: JSON.stringify({ hashes: batch }),
          });
          const returned = (res?.objects || {}) as Record<string, string>;
          const missing = Array.isArray(res?.missing) ? res.missing : [];
          if (missing.length > 0) {
            throw Error(`云端缺少画布组件 ${String(missing[0]).slice(0, 8)}`);
          }
          const now = Date.now();
          for (const hash of batch) {
            const payload = returned[hash];
            if (typeof payload !== "string") {
              throw Error(`云端未返回画布组件 ${hash.slice(0, 8)}`);
            }
            if ((await sha256Text(payload)) !== hash) {
              throw Error("画布组件完整性校验失败");
            }
            objectsByHash.set(hash, payload);
            toCache.push({
              hash,
              entityType: types.get(hash) || "card",
              payload,
              updatedAt: now,
            });
          }
          fetchedCount += batch.length;
          if (opts?.reportProgress) {
            this.emitPhase("downloading", {
              completed: fetchedCount,
              total: estimatedTotal,
            });
          }
        }
        if (toCache.length > 0) {
          await putCachedObjects(toCache).catch(() => {});
        }
      }
    }

    const assetRefs = collectManifestAssetRefs(manifest, objectsByHash);
    const localBlobs =
      opts?.localBlobs ??
      (await collectLocalBlobsByHash(this.host.getBoard()).catch(
        () => new Map<string, Blob>(),
      ));
    const assetsByHash = new Map<string, Blob>();
    const missingAssets: Array<[string, string]> = [];

    for (const [sha, mime] of assetRefs) {
      const localBlob = localBlobs.get(sha);
      if (localBlob) {
        assetsByHash.set(sha, localBlob);
      } else {
        missingAssets.push([sha, mime]);
      }
    }

    if (missingAssets.length > 0) {
      const apiBase = serverApiBase(this.host.server.origin);
      const token =
        this.host.server.origin && readLocalString(authKey);
      const reqHeaders = token
        ? { Authorization: "Bearer " + token }
        : undefined;
      let doneAssets = 0;
      const totalItems = missingAssets.length;
      if (opts?.reportProgress) {
        this.emitPhase("downloading", { completed: 0, total: totalItems });
      }
      for (const [sha, mime] of missingAssets) {
        const res = await fetch(apiBase + "/assets/" + sha, {
          signal: this.host.signal(),
          headers: reqHeaders,
        });
        if (!res.ok) throw Error("附件不存在或下载失败");
        const bytes = await res.arrayBuffer();
        if ((await digest(bytes)) !== sha) {
          throw Error("附件完整性校验失败");
        }
        assetsByHash.set(sha, new Blob([bytes], { type: mime }));
        doneAssets++;
        if (opts?.reportProgress) {
          this.emitPhase("downloading", {
            completed: doneAssets,
            total: totalItems,
          });
        }
      }
    }

    return assembleBoardFromManifest(manifest, objectsByHash, assetsByHash);
  }

  private async buildLocalObjectStringMap(
    board: Board,
  ): Promise<{ objects: Map<string, string>; blobs: Map<string, Blob> }> {
    const decomp = await this.getDecomposed(board);
    const objects = new Map<string, string>();
    for (const [h, obj] of decomp.objects) {
      objects.set(h, obj.payload);
    }
    return { objects, blobs: decomp.assets };
  }

  async pullV2(owner: string, manual = false): Promise<boolean> {
    if (!this.host.isAllowed(manual)) return false;
    const { api } = this.client();
    const before = this.host.getBoard();
    this.emitPhase("checking");
    const remote = await api("/manifest");
    if (!remote?.manifest || !remote.revision) {
      if (manual) {
        this.host.setStatus("云端暂无画布，本地内容未改变");
      }
      this.emitPhase("synced");
      return false;
    }

    const remoteManifest = remote.manifest as CanvasManifest;
    this.emitPhase("downloading");
    const localMaps = await this.buildLocalObjectStringMap(before).catch(
      async () => ({
        objects: new Map<string, string>(),
        blobs: await collectLocalBlobsByHash(before).catch(
          () => new Map<string, Blob>(),
        ),
      }),
    );

    const pulledBoard = await this.hydrateManifest(remoteManifest, {
      localObjects: localMaps.objects,
      localBlobs: localMaps.blobs,
      reportProgress: true,
    });
    const packedPulled = await packCloud(pulledBoard);
    const syncedAt = remote.updated_at || new Date().toISOString();
    const latestLocal = this.host.getBoard();

    if (!this.host.isAllowed(manual)) return false;

    if (latestLocal !== before) {
      if (manual) {
        throw Error("读取期间发生编辑，请重试");
      }
      // Auto pull encountered in-flight local edits: merge them cleanly against before -> pulledBoard.
      this.emitPhase("merging");
      const merged = await diffAndMergeBoards(
        before,
        pulledBoard,
        latestLocal,
        { autoMergeDisjoint: true },
      );
      if (merged.conflicts.length > 0) {
        await saveRecoverySnapshot(
          latestLocal,
          "cloud-pull-conflict",
          this.host.server.id,
        );
        await this.recordSyncedState({
          owner,
          revision: remote.revision,
          fingerprint: packedPulled.fingerprint,
          manifestHash: remote.manifest_hash,
          syncedAt,
          baseBoard: pulledBoard,
          baseManifest: remoteManifest,
        });
        this.host.setRemoteMeta(remote.revision, syncedAt);
        const session: ResolverSessionData = {
          localBoard: latestLocal,
          remoteBoard: pulledBoard,
          baseMerged: merged.merged,
          conflicts: merged.conflicts,
          autoMergedCount: merged.autoMergedCount,
          remoteRevision: remote.revision,
          remoteUpdatedAt: syncedAt,
        };
        this.host.setConflictState(
          {
            reason: "merge_conflicts",
            remote_revision: remote.revision,
            remote_updated_at: syncedAt,
            conflicts: merged.conflicts,
            auto_merged_count: merged.autoMergedCount,
          },
          session,
        );
        this.host.setStatus(
          tr(
            "检测到 {0} 处无法自动合并的冲突，同步已暂停。请打开分屏对比逐项处理，或选择单端保留。",
            merged.conflicts.length,
          ),
        );
        this.emitPhase("conflict");
        return false;
      }

      await saveRecoverySnapshot(
        latestLocal,
        "before-in-flight-merge",
        this.host.server.id,
      );
      const adopted = await this.host.adoptBoard(merged.merged, "merge");
      await this.recordSyncedState({
        owner,
        revision: remote.revision,
        fingerprint: packedPulled.fingerprint,
        manifestHash: remote.manifest_hash,
        syncedAt,
        baseBoard: pulledBoard,
        baseManifest: remoteManifest,
      });
      this.host.setRemoteMeta(remote.revision, syncedAt);
      this.host.clearConflictState();
      this.host.refreshRecoveries();
      this.host.setStatus(
        tr("已自动合并云端更改 (r{0})", remote.revision),
      );
      this.emitPhase("synced");
      void adopted;
      return true;
    }

    await saveRecoverySnapshot(
      before,
      manual ? "manual-pull" : "cloud-adopt",
      this.host.server.id,
    );
    if (!this.host.isAllowed(manual) || (manual && this.host.getBoard() !== before)) {
      throw Error("读取期间发生编辑，请重试");
    }

    const adopted = await this.host.adoptBoard(pulledBoard, manual ? "replace" : "merge");
    this.host.setRemoteMeta(remote.revision, syncedAt);
    this.host.clearConflictState();
    await this.recordSyncedState({
      owner,
      revision: remote.revision,
      fingerprint: packedPulled.fingerprint,
      manifestHash: remote.manifest_hash,
      syncedAt,
      baseBoard: adopted,
      baseManifest: remoteManifest,
    });
    this.host.refreshRecoveries();
    this.host.setStatus(
      manual ? "已从云端拉取，本地原内容已备份" : "已与云端同步",
    );
    this.emitPhase("synced");
    return true;
  }

  async pushV2(
    owner: string,
    baseRevision: number,
    manual = false,
    sourceOverride?: Board,
    mergeMode: "auto" | "strict" = "auto",
  ): Promise<boolean> {
    if (!this.host.isAllowed(manual)) return false;
    const { api } = this.client();
    const source = sourceOverride ?? this.host.getBoard();

    this.emitPhase("preparing");
    const decomp = await this.getDecomposed(source);

    // Cache locally generated objects into IDB sync_objects for future pulls.
    const cacheEntries = Array.from(decomp.objects.values()).map((obj) => ({
      hash: obj.hash,
      entityType: obj.entity_type,
      payload: obj.payload,
      updatedAt: Date.now(),
    }));
    if (cacheEntries.length > 0) {
      await putCachedObjects(cacheEntries).catch(() => {});
    }

    const objectHashes = Array.from(decomp.objects.keys());
    const assetHashes = Array.from(decomp.assets.keys());
    const missingObjectHashes: string[] = [];
    const missingAssetHashes: string[] = [];

    const maxBatchLen = Math.max(
      objectHashes.length,
      assetHashes.length,
      1,
    );
    for (let offset = 0; offset < maxBatchLen; offset += MAX_MISSING_QUERY) {
      const objSlice = objectHashes.slice(offset, offset + MAX_MISSING_QUERY);
      const assetSlice = assetHashes.slice(offset, offset + MAX_MISSING_QUERY);
      if (objSlice.length === 0 && assetSlice.length === 0) break;
      const missingRes = await api("/objects/missing", {
        method: "POST",
        body: JSON.stringify({
          object_hashes: objSlice,
          asset_hashes: assetSlice,
        }),
      });
      if (Array.isArray(missingRes?.missing_objects)) {
        missingObjectHashes.push(...missingRes.missing_objects);
      }
      if (Array.isArray(missingRes?.missing_assets)) {
        missingAssetHashes.push(...missingRes.missing_assets);
      }
    }

    const totalUploadItems =
      missingAssetHashes.length + missingObjectHashes.length + 1;
    let uploadedItems = 0;
    this.emitPhase("uploading", { completed: 0, total: totalUploadItems });
    this.host.setStatus("正在同步…");

    for (const sha of missingAssetHashes) {
      const blob = decomp.assets.get(sha);
      if (!blob) throw Error(`缺少待上传附件 ${sha.slice(0, 8)}`);
      await api("/assets/" + sha, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: blob,
      });
      uploadedItems++;
      this.emitPhase("uploading", {
        completed: uploadedItems,
        total: totalUploadItems,
      });
    }

    for (const batch of chunkArray(missingObjectHashes, MAX_OBJECT_BATCH)) {
      const items = batch.map((hash) => {
        const obj = decomp.objects.get(hash);
        if (!obj) throw Error(`缺少待上传组件 ${hash.slice(0, 8)}`);
        return {
          hash: obj.hash,
          entity_type: obj.entity_type,
          payload: obj.payload,
        };
      });
      await api("/objects/batch-put", {
        method: "POST",
        body: JSON.stringify({ objects: items }),
      });
      uploadedItems += batch.length;
      this.emitPhase("uploading", {
        completed: uploadedItems,
        total: totalUploadItems,
      });
    }

    if (!this.host.isAllowed(manual)) return false;

    const result = await api("/manifest", {
      method: "PUT",
      body: JSON.stringify({
        base_revision: baseRevision,
        manifest: decomp.manifest,
        client_mutation_id: createMutationId(),
        merge_mode: mergeMode,
      }),
    });

    this.emitPhase("uploading", {
      completed: totalUploadItems,
      total: totalUploadItems,
    });
    if (!this.host.isAllowed(manual)) return false;

    const syncedAt = result.updated_at || new Date().toISOString();
    const resultManifestHash: string =
      typeof result.manifest_hash === "string"
        ? result.manifest_hash
        : decomp.manifestHash;

    if (result.merged && result.manifest) {
      this.emitPhase("merging");
      const remoteManifest = result.manifest as CanvasManifest;
      const localObjStrings = new Map<string, string>();
      for (const [h, obj] of decomp.objects) {
        localObjStrings.set(h, obj.payload);
      }
      const serverMergedBoard = await this.hydrateManifest(remoteManifest, {
        localObjects: localObjStrings,
        localBlobs: decomp.assets,
        reportProgress: true,
      });
      const packedMerged = await packCloud(serverMergedBoard);
      const latestLocal = this.host.getBoard();

      if (!sourceOverride && latestLocal !== source) {
        // User kept editing in memory while PUT /manifest was in-flight -> secondary local 3-way merge.
        const secondary = await diffAndMergeBoards(
          source,
          serverMergedBoard,
          latestLocal,
          { autoMergeDisjoint: true },
        );
        if (secondary.conflicts.length > 0) {
          await saveRecoverySnapshot(
            latestLocal,
            "in-flight-merge-conflict",
            this.host.server.id,
          );
          await this.recordSyncedState({
            owner,
            revision: result.revision,
            fingerprint: packedMerged.fingerprint,
            manifestHash: resultManifestHash,
            syncedAt,
            baseBoard: serverMergedBoard,
            baseManifest: remoteManifest,
          });
          this.host.setRemoteMeta(result.revision, syncedAt);
          this.host.setConflictState(
            {
              reason: "merge_conflicts",
              remote_revision: result.revision,
              remote_updated_at: syncedAt,
              conflicts: secondary.conflicts,
              auto_merged_count: secondary.autoMergedCount,
            },
            {
              localBoard: latestLocal,
              remoteBoard: serverMergedBoard,
              baseMerged: secondary.merged,
              conflicts: secondary.conflicts,
              autoMergedCount: secondary.autoMergedCount,
              remoteRevision: result.revision,
              remoteUpdatedAt: syncedAt,
            },
          );
          this.host.setStatus(
            tr(
              "检测到 {0} 处无法自动合并的冲突，同步已暂停。请打开分屏对比逐项处理，或选择单端保留。",
              secondary.conflicts.length,
            ),
          );
          this.emitPhase("conflict");
          return false;
        }

        await saveRecoverySnapshot(
          latestLocal,
          "before-in-flight-merge",
          this.host.server.id,
        );
        await this.host.adoptBoard(secondary.merged, "merge");
        // Point baseline to serverMergedBoard/result.revision so next debounced cycle pushes the in-flight delta cleanly.
        await this.recordSyncedState({
          owner,
          revision: result.revision,
          fingerprint: packedMerged.fingerprint,
          manifestHash: resultManifestHash,
          syncedAt,
          baseBoard: serverMergedBoard,
          baseManifest: remoteManifest,
        });
        this.host.setRemoteMeta(result.revision, syncedAt);
        this.host.clearConflictState();
        this.host.clearErrorState();
        this.host.refreshRecoveries();
        this.host.setStatus(
          tr("已自动合并云端更改 (r{0})", result.revision),
        );
        this.emitPhase("synced");
        return true;
      }

      if (!sourceOverride) {
        await saveRecoverySnapshot(source, "before-merge", this.host.server.id);
      }
      const adopted = await this.host.adoptBoard(serverMergedBoard, sourceOverride ? "replace" : "merge");
      await this.recordSyncedState({
        owner,
        revision: result.revision,
        fingerprint: packedMerged.fingerprint,
        manifestHash: resultManifestHash,
        syncedAt,
        baseBoard: adopted,
        baseManifest: remoteManifest,
      });
      this.host.setRemoteMeta(result.revision, syncedAt);
      this.host.clearConflictState();
      this.host.clearErrorState();
      this.host.refreshRecoveries();
      this.host.setStatus(tr("已自动合并云端更改 (r{0})", result.revision));
      this.emitPhase("synced");
      return true;
    }

    let baseBoard = source;
    if (sourceOverride) {
      baseBoard = await this.host.adoptBoard(sourceOverride, "replace");
    }
    const packed = await packCloud(baseBoard);
    await this.recordSyncedState({
      owner,
      revision: result.revision,
      fingerprint: packed.fingerprint,
      manifestHash: resultManifestHash,
      syncedAt,
      baseBoard,
      baseManifest: decomp.manifest,
    });
    this.host.setRemoteMeta(result.revision, syncedAt);
    this.host.clearConflictState();
    this.host.clearErrorState();
    this.host.setStatus(
      manual ? "已上传至云端" : "已与云端同步",
    );
    this.emitPhase("synced");
    return true;
  }

  private async reconcileV2(
    owner: string,
    initial: boolean,
    head: HeadResponse,
    valid: ServerSyncState | null,
  ): Promise<void> {
    if (!this.host.isAllowed(false)) return;

    if (typeof head.revision === "number") {
      this.host.setRemoteMeta(
        head.revision > 0 ? head.revision : null,
        head.updated_at ?? null,
      );
    }

    const source = this.host.getBoard();

    if (head.revision === 0) {
      await this.pushV2(owner, 0, false);
      return;
    }

    // Fast path: server reports unchanged revision/manifestHash and in-memory board matches last synced baseBoard.
    if (
      valid &&
      head.revision === valid.revision &&
      head.changed === false &&
      valid.baseBoard &&
      source === valid.baseBoard
    ) {
      if (initial) this.host.setStatus("已与云端同步");
      this.emitPhase("synced");
      return;
    }

    this.emitPhase("preparing");
    const decomp = await this.getDecomposed(source);

    if (!valid) {
      if (head.manifest_hash && head.manifest_hash === decomp.manifestHash) {
        const syncedAt = head.updated_at || new Date().toISOString();
        const packed = await packCloud(source);
        await this.recordSyncedState({
          owner,
          revision: head.revision,
          fingerprint: packed.fingerprint,
          manifestHash: decomp.manifestHash,
          syncedAt,
          baseBoard: source,
          baseManifest: decomp.manifest,
        });
        if (initial) this.host.setStatus("已与云端同步");
        this.emitPhase("synced");
        return;
      }
      const isLocalEmpty =
        !source.cards.length &&
        !source.groups.length &&
        !(source.schedule?.items.length);
      if (isLocalEmpty) {
        await this.pullV2(owner, false);
        return;
      }
      await this.pushV2(owner, 0, false, undefined, "auto");
      return;
    }

    let localDirty = false;
    if (source === valid.baseBoard) {
      localDirty = false;
    } else if (valid.manifestHash) {
      localDirty = decomp.manifestHash !== valid.manifestHash;
    } else {
      const packed = await packCloud(source);
      localDirty = packed.fingerprint !== valid.fingerprint;
    }

    if (head.revision !== valid.revision || head.changed === true) {
      if (localDirty) {
        await this.pushV2(owner, valid.revision, false, undefined, "auto");
      } else {
        await this.pullV2(owner, false);
      }
    } else if (localDirty) {
      await this.pushV2(owner, valid.revision, false, undefined, "auto");
    } else {
      if (!valid.manifestHash && head.manifest_hash) {
        // Persist manifestHash onto migrated legacy sync state for zero-body /head checks later.
        await this.recordSyncedState({
          owner,
          revision: valid.revision,
          fingerprint: valid.fingerprint,
          manifestHash: head.manifest_hash,
          syncedAt: valid.syncedAt || new Date().toISOString(),
          baseBoard: source,
          baseManifest: decomp.manifest,
        });
      }
      if (initial) this.host.setStatus("已与云端同步");
      this.emitPhase("synced");
    }
  }

  private async acceptV1(
    remote: any,
    owner: string,
    manual = false,
  ): Promise<boolean> {
    const { unpackCloud } = this.client();
    if (!this.host.isAllowed(manual)) return false;
    const before = this.host.getBoard();
    this.emitPhase("downloading");
    const next = await unpackCloud(remote.snapshot);
    const packed = await packCloud(next);
    if (!this.host.isAllowed(manual) || this.host.getBoard() !== before) {
      throw Error("读取期间发生编辑，请重试");
    }
    await saveRecoverySnapshot(
      before,
      manual ? "manual-pull" : "cloud-adopt",
      this.host.server.id,
    );
    if (!this.host.isAllowed(manual) || this.host.getBoard() !== before) {
      throw Error("读取期间发生编辑，请重试");
    }
    const adopted = await this.host.adoptBoard(next, manual ? "replace" : "merge");
    const syncedAt = remote.updated_at || new Date().toISOString();
    this.host.setRemoteMeta(remote.revision, syncedAt, remote.data_url);
    this.host.clearConflictState();
    await this.recordSyncedState({
      owner,
      revision: remote.revision,
      fingerprint: packed.fingerprint,
      syncedAt,
      baseBoard: adopted,
    });
    this.host.refreshRecoveries();
    this.host.setStatus(
      manual ? "已从云端拉取，本地原内容已备份" : "已与云端同步",
    );
    this.emitPhase("synced");
    return true;
  }

  async pushV1(
    owner: string,
    revision: number,
    manual = false,
    sourceOverride?: Board,
  ): Promise<boolean> {
    const { uploadCloud, unpackCloud } = this.client();
    if (!this.host.isAllowed(manual)) return false;
    const source = sourceOverride ?? this.host.getBoard();
    this.emitPhase("uploading");
    this.host.setStatus("正在同步…");
    const result = await uploadCloud(source, revision);
    if (!this.host.isAllowed(manual)) return false;
    const syncedAt = result.updated_at || new Date().toISOString();
    let baseBoard = source;
    let finalFingerprint = result.fingerprint;
    if (result.snapshot) {
      this.emitPhase("merging");
      const unpacked = await unpackCloud(result.snapshot);
      const packedNext = await packCloud(unpacked);
      baseBoard = unpacked;
      finalFingerprint = packedNext.fingerprint;
      if (sourceOverride || (result.merged && this.host.getBoard() === source)) {
        if (!sourceOverride) {
          await saveRecoverySnapshot(source, "before-merge", this.host.server.id);
        }
        baseBoard = await this.host.adoptBoard(unpacked, sourceOverride ? "replace" : "merge");
        this.host.refreshRecoveries();
      }
    } else if (sourceOverride) {
      baseBoard = await this.host.adoptBoard(sourceOverride, "replace");
    }
    this.host.setRemoteMeta(result.revision, syncedAt, result.data_url);
    this.host.clearConflictState();
    this.host.clearErrorState();
    await this.recordSyncedState({
      owner,
      revision: result.revision,
      fingerprint: finalFingerprint,
      syncedAt,
      baseBoard,
    });
    this.host.setStatus(
      result.merged
        ? tr("已自动合并云端更改 (r{0})", result.revision)
        : manual
          ? "已上传至云端"
          : "已与云端同步",
    );
    this.emitPhase("synced");
    return true;
  }

  private async reconcileV1(
    owner: string,
    initial: boolean,
    valid: ServerSyncState | null,
  ): Promise<void> {
    const { api } = this.client();
    if (!this.host.isAllowed(false)) return;
    const source = this.host.getBoard();
    const packed = await packCloud(source);
    const remote = await api("/canvas");
    if (!this.host.isAllowed(false) || this.host.getBoard() !== source) return;
    if (typeof remote.revision === "number") {
      this.host.setRemoteMeta(
        remote.revision > 0 ? remote.revision : null,
        "updated_at" in remote ? (remote.updated_at ?? null) : null,
        typeof remote.data_url === "string" && remote.data_url
          ? remote.data_url
          : undefined,
      );
    }
    if (!remote.snapshot) {
      await this.pushV1(owner, 0);
      return;
    }
    if (!valid) {
      if (source.cards.length || source.groups.length) {
        this.host.setConflictState(null);
        this.host.setStatus("本地和云端均有内容，请选择保留方式");
        this.emitPhase("conflict");
        return;
      }
      await this.acceptV1(remote, owner);
      return;
    }
    if (remote.revision !== valid.revision) {
      if (packed.fingerprint !== valid.fingerprint) {
        await this.pushV1(owner, valid.revision);
        return;
      }
      await this.acceptV1(remote, owner);
    } else if (packed.fingerprint !== valid.fingerprint) {
      await this.pushV1(owner, valid.revision);
    } else {
      if (initial) this.host.setStatus("已与云端同步");
      this.emitPhase("synced");
    }
  }

  async reconcileWithHead(
    owner: string,
    initial: boolean,
    hasConflict: boolean,
    head: HeadResponse,
  ): Promise<void> {
    if (!this.host.isAllowed(false) || hasConflict) return;
    if (!navigator.onLine) {
      this.emitPhase("offline");
      return;
    }
    if (head.protocol_version === 2 || head.protocol_version === undefined) {
      this.setProtocol("v2");
    }
    const valid = await this.loadValidState(owner);
    if (head.revision <= 0 || (valid && head.revision < valid.revision)) {
      return;
    }
    const unchanged =
      Boolean(valid) &&
      head.revision === valid!.revision &&
      (!head.manifest_hash ||
        !valid!.manifestHash ||
        head.manifest_hash === valid!.manifestHash);
    const normalizedHead: HeadResponse = {
      ...head,
      changed: !unchanged,
    };
    if (
      unchanged &&
      valid &&
      valid.baseBoard &&
      this.host.getBoard() === valid.baseBoard
    ) {
      if (typeof head.revision === "number") {
        this.host.setRemoteMeta(
          head.revision > 0 ? head.revision : null,
          head.updated_at ?? null,
        );
      }
      this.host.clearErrorState();
      if (initial) this.host.setStatus("已与云端同步");
      this.emitPhase("synced");
      return;
    }
    await this.reconcileV2(owner, initial, normalizedHead, valid);
  }

  async reconcile(
    owner: string,
    initial: boolean,
    hasConflict: boolean,
  ): Promise<void> {
    if (!this.host.isAllowed(false) || hasConflict) return;
    if (!navigator.onLine) {
      this.emitPhase("offline");
      return;
    }
    this.emitPhase("checking");
    const valid = await this.loadValidState(owner);
    const head = await this.probeHead(
      valid?.revision,
      valid?.manifestHash,
    );
    if (head) {
      await this.reconcileV2(owner, initial, head, valid);
      return;
    }
    await this.reconcileV1(owner, initial, valid);
  }

  async checkRemoteForManualUpload(): Promise<{
    hasRemote: boolean;
    revision: number;
  }> {
    const { api } = this.client();
    const head = await this.probeHead();
    if (head) {
      return { hasRemote: head.revision > 0, revision: head.revision };
    }
    const remote = await api("/canvas");
    return {
      hasRemote: Boolean(remote.snapshot),
      revision: Number(remote.revision || 0),
    };
  }

  async manualUpload(
    owner: string,
    revision: number,
    sourceOverride?: Board,
  ): Promise<boolean> {
    const head = await this.probeHead();
    if (head) {
      return this.pushV2(owner, revision, true, sourceOverride, "auto");
    }
    return this.pushV1(owner, revision, true, sourceOverride);
  }

  async manualPull(owner: string): Promise<boolean> {
    const head = await this.probeHead();
    if (head) {
      return this.pullV2(owner, true);
    }
    const { api } = this.client();
    const before = this.host.getBoard();
    const remote = await api("/canvas");
    if (!remote.snapshot) {
      this.host.setStatus("云端暂无画布，本地内容未改变");
      this.emitPhase("synced");
      return false;
    }
    if (this.host.getBoard() !== before) {
      throw Error("读取期间发生编辑，请重试");
    }
    return this.acceptV1(remote, owner, true);
  }

  async forceAdoptRemote(owner: string): Promise<boolean> {
    const head = await this.probeHead();
    if (head) {
      return this.pullV2(owner, true);
    }
    const { api } = this.client();
    const remote = await api("/canvas");
    return this.acceptV1(remote, owner, true);
  }

  async forcePublishLocal(
    owner: string,
    sourceOverride?: Board,
  ): Promise<boolean> {
    const head = await this.probeHead();
    if (head) {
      return this.pushV2(owner, head.revision, true, sourceOverride, "strict");
    }
    const { api } = this.client();
    const remote = await api("/canvas");
    return this.pushV1(owner, Number(remote.revision || 0), true, sourceOverride);
  }

  async resolveConflictDetails(
    details: Record<string, any> | null,
    owner: string,
    remoteRevisionFallback: number | null,
    remoteUpdatedAtFallback: string | null,
  ): Promise<
    | { kind: "empty" }
    | { kind: "auto-resolved" }
    | { kind: "session"; session: ResolverSessionData }
  > {
    const { api, unpackCloud } = this.client();
    const localBoard = this.host.getBoard();
    let rev =
      typeof details?.remote_revision === "number"
        ? details.remote_revision
        : remoteRevisionFallback;
    let updated =
      typeof details?.remote_updated_at === "string"
        ? details.remote_updated_at
        : remoteUpdatedAtFallback;

    const head = details?.remote_manifest
      ? { protocol_version: 2, revision: rev ?? 0, manifest_hash: null, updated_at: updated }
      : details?.remote_snapshot
        ? null
        : await this.probeHead();

    let remoteBoard: Board;
    let baseBoard: Board | undefined;
    let serverMerged: Board | null = null;
    const localMaps = await this.buildLocalObjectStringMap(localBoard).catch(
      () => ({ objects: new Map<string, string>(), blobs: new Map<string, Blob>() }),
    );
    const savedState = await readSyncState(this.host.server.id).catch(
      () => undefined,
    );

    if (head) {
      let remoteManifest = details?.remote_manifest as CanvasManifest | undefined;
      if (!remoteManifest) {
        const remote = await api("/manifest");
        if (!remote?.manifest || !remote.revision) {
          return { kind: "empty" };
        }
        remoteManifest = remote.manifest as CanvasManifest;
        rev = remote.revision;
        updated = remote.updated_at ?? null;
        this.host.setRemoteMeta(
          typeof remote.revision === "number" && remote.revision > 0
            ? remote.revision
            : null,
          updated,
        );
      }
      const extraObjs =
        details?.merged_objects && typeof details.merged_objects === "object"
          ? (details.merged_objects as Record<string, string>)
          : undefined;
      remoteBoard = await this.hydrateManifest(remoteManifest, {
        localObjects: localMaps.objects,
        extraObjects: extraObjs,
        localBlobs: localMaps.blobs,
      });
      if (details?.base_manifest) {
        baseBoard = await this.hydrateManifest(
          details.base_manifest as CanvasManifest,
          {
            localObjects: localMaps.objects,
            extraObjects: extraObjs,
            localBlobs: localMaps.blobs,
          },
        ).catch(() => savedState?.baseBoard ?? readSyncBase(this.host.server.id).catch(() => undefined));
      } else {
        baseBoard =
          savedState?.baseBoard ??
          (await readSyncBase(this.host.server.id).catch(() => undefined));
      }
      if (details?.merged_manifest) {
        serverMerged = await this.hydrateManifest(
          details.merged_manifest as CanvasManifest,
          {
            localObjects: localMaps.objects,
            extraObjects: extraObjs,
            localBlobs: localMaps.blobs,
          },
        ).catch(() => null);
      }
    } else {
      let remoteSnapshot = details?.remote_snapshot;
      const baseSnapshot = details?.base_snapshot;
      if (!remoteSnapshot) {
        const remote = await api("/canvas");
        if (!remote.snapshot) {
          return { kind: "empty" };
        }
        remoteSnapshot = remote.snapshot;
        rev = remote.revision;
        updated = remote.updated_at ?? null;
        this.host.setRemoteMeta(
          typeof remote.revision === "number" && remote.revision > 0
            ? remote.revision
            : null,
          updated,
        );
      }
      remoteBoard = await unpackCloud(remoteSnapshot);
      baseBoard = baseSnapshot
        ? await unpackCloud(baseSnapshot).catch(
            () =>
              savedState?.baseBoard ??
              readSyncBase(this.host.server.id).catch(() => undefined),
          )
        : (savedState?.baseBoard ??
          (await readSyncBase(this.host.server.id).catch(() => undefined)));
      serverMerged = details?.merged_snapshot
        ? await unpackCloud(details.merged_snapshot).catch(() => null)
        : null;
    }

    const diffed = await diffAndMergeBoards(baseBoard, remoteBoard, localBoard, {
      autoMergeDisjoint: true,
    });
    const serverConflicts = normalizeServerConflicts(details?.conflicts);
    const conflicts = serverConflicts.length ? serverConflicts : diffed.conflicts;
    const baseMerged = serverMerged || diffed.merged;
    const autoMergedCount =
      typeof details?.auto_merged_count === "number"
        ? details.auto_merged_count
        : diffed.autoMergedCount;

    if (!conflicts.length) {
      const synced = head
        ? await this.pushV2(owner, rev ?? 0, true, baseMerged, "strict")
        : await this.pushV1(owner, rev ?? 0, true, baseMerged);
      if (synced) return { kind: "auto-resolved" };
      return { kind: "empty" };
    }

    return {
      kind: "session",
      session: {
        localBoard,
        remoteBoard,
        baseMerged,
        conflicts,
        autoMergedCount,
        remoteRevision: rev ?? 0,
        remoteUpdatedAt: updated ?? null,
      },
    };
  }

  async pushResolved(
    owner: string,
    remoteRevision: number,
    resolvedBoard: Board,
  ): Promise<boolean> {
    const head = await this.probeHead();
    if (head) {
      return this.pushV2(owner, remoteRevision, true, resolvedBoard, "strict");
    }
    return this.pushV1(owner, remoteRevision, true, resolvedBoard);
  }
}
