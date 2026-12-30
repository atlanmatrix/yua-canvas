import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "null";
    return JSON.stringify(Object.is(value, -0) ? 0 : value);
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value
      .map((item) =>
        item === undefined ||
        typeof item === "function" ||
        typeof item === "symbol"
          ? "null"
          : canonicalJson(item),
      )
      .join(",")}]`;
  }
  if (typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const keys = Object.keys(rec).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const parts: string[] = [];
    for (const key of keys) {
      const v = rec[key];
      if (v === undefined || typeof v === "function" || typeof v === "symbol")
        continue;
      parts.push(`${JSON.stringify(key)}:${canonicalJson(v)}`);
    }
    return `{${parts.join(",")}}`;
  }
  return "null";
}

function sha256Text(text: string): string {
  return createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
}

function sha256Buf(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

type ManifestRef = { id: string; hash: string; kind?: string; child_board_id?: string };
type ManifestBoard = {
  id: string;
  meta_hash: string;
  cards: ManifestRef[];
  groups: ManifestRef[];
  connections: ManifestRef[];
  strokes: ManifestRef[];
  sync?: Record<string, unknown>;
  board_hash: string;
};
type Manifest = {
  schema: 2;
  root_board_id: string;
  boards: Record<string, ManifestBoard>;
  schedule?: { meta_hash: string; items: ManifestRef[] };
};

function createV2MockServer(opts: {
  origin: string;
  token: string;
  ownerId: string;
  userName: string;
}) {
  const objects = new Map<string, string>();
  const assets = new Map<string, Buffer>();
  const revisions = new Map<number, Manifest>();
  let revision = 0;
  let manifest: Manifest | null = null;
  let manifestHash: string | null = null;
  let updatedAt: string | null = null;

  const calls = {
    head: 0,
    manifestGet: 0,
    manifestPut: 0,
    objectsMissing: 0,
    objectPuts: [] as string[],
    objectGets: [] as string[],
    assetPuts: [] as string[],
    assetGets: [] as string[],
    legacyCanvas: 0,
  };

  let onBeforeManifestPut: ((body: any) => Promise<void>) | null = null;
  let onBeforeAssetGet: ((sha: string) => Promise<void>) | null = null;

  function putObj(obj: Record<string, unknown>): string {
    const payload = canonicalJson(obj);
    const h = sha256Text(payload);
    objects.set(h, payload);
    return h;
  }

  function decomposeSnapshot(snapshot: Record<string, any>): Manifest {
    const boards: Record<string, ManifestBoard> = {};
    function visit(board: Record<string, any>, fallback: string): string {
      let boardKey =
        typeof board.id === "string" && board.id ? board.id : fallback;
      while (boardKey in boards) boardKey = `${boardKey}:${Object.keys(boards).length}`;
      boards[boardKey] = {} as ManifestBoard;

      const meta: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(board)) {
        if (
          k !== "cards" &&
          k !== "groups" &&
          k !== "connections" &&
          k !== "strokes" &&
          k !== "schedule" &&
          k !== "sync" &&
          v !== undefined &&
          v !== null
        ) {
          meta[k] = v;
        }
      }
      meta.version = 1;
      if ("connections" in board && board.connections !== undefined)
        meta.hasConnections = true;
      if ("strokes" in board && board.strokes !== undefined)
        meta.hasStrokes = true;
      const meta_hash = putObj(meta);

      const cards: ManifestRef[] = (board.cards || []).map((c: any) => {
        const copy = { ...c };
        delete copy.canvas;
        delete copy.blob;
        const hash = putObj(copy);
        const ref: ManifestRef = {
          id: String(c.id),
          kind: String(c.kind || "text"),
          hash,
        };
        if (c.canvas) {
          ref.child_board_id = visit(c.canvas, `child:${c.id}`);
        }
        return ref;
      });
      const groups: ManifestRef[] = (board.groups || []).map((g: any) => ({
        id: String(g.id),
        hash: putObj(g),
      }));
      const connections: ManifestRef[] = (board.connections || []).map(
        (c: any) => ({
          id: String(c.id),
          hash: putObj(c),
        }),
      );
      const strokes: ManifestRef[] = (board.strokes || []).map((s: any) => ({
        id: String(s.id),
        hash: putObj(s),
      }));

      const body = {
        id: boardKey,
        meta_hash,
        cards,
        groups,
        connections,
        strokes,
        ...(board.sync ? { sync: board.sync } : {}),
      };
      const board_hash = sha256Text(canonicalJson(body));
      boards[boardKey] = { ...body, board_hash };
      return boardKey;
    }

    const root_board_id = visit(snapshot, "root");
    return { schema: 2, root_board_id, boards };
  }

  function assembleSnapshot(m: Manifest): Record<string, any> {
    function build(id: string): Record<string, any> {
      const entry = m.boards[id];
      const meta = JSON.parse(objects.get(entry.meta_hash)!);
      const hasConns = Boolean(meta.hasConnections);
      const hasStrokes = Boolean(meta.hasStrokes);
      delete meta.hasConnections;
      delete meta.hasStrokes;
      const cards = entry.cards.map((c) => {
        const card = JSON.parse(objects.get(c.hash)!);
        if (c.child_board_id) card.canvas = build(c.child_board_id);
        return card;
      });
      const out: Record<string, any> = {
        ...meta,
        version: 1,
        cards,
        groups: entry.groups.map((g) => JSON.parse(objects.get(g.hash)!)),
      };
      if (entry.connections.length || hasConns)
        out.connections = entry.connections.map((c) =>
          JSON.parse(objects.get(c.hash)!),
        );
      if (entry.strokes.length || hasStrokes)
        out.strokes = entry.strokes.map((s) => JSON.parse(objects.get(s.hash)!));
      return out;
    }
    return build(m.root_board_id);
  }

  function seedSnapshot(snapshot: Record<string, any>, binaryAssets?: Map<string, Buffer>) {
    if (binaryAssets) {
      for (const [sha, buf] of binaryAssets) assets.set(sha, buf);
    }
    const nextManifest = decomposeSnapshot(snapshot);
    revision += 1;
    manifest = nextManifest;
    manifestHash = sha256Text(canonicalJson(nextManifest));
    updatedAt = new Date().toISOString();
    revisions.set(revision, structuredClone(nextManifest));
    return { revision, manifest: nextManifest, manifestHash };
  }

  function mutateRootCardText(cardId: string, newText: string) {
    if (!manifest) throw Error("no manifest");
    const snap = assembleSnapshot(manifest);
    const card = snap.cards.find((c: any) => c.id === cardId);
    if (!card) throw Error(`missing card ${cardId}`);
    card.text = newText;
    card.updatedAt = (card.updatedAt || 1000) + 1000;
    return seedSnapshot(snap);
  }

  function addRemoteTextCard(card: Record<string, any>) {
    if (!manifest) {
      return seedSnapshot({
        version: 1,
        id: "root",
        cards: [card],
        groups: [],
      });
    }
    const snap = assembleSnapshot(manifest);
    snap.cards.push(card);
    return seedSnapshot(snap);
  }

  function mergeKeyedLists(
    baseList: Array<{ id: string }>,
    remoteList: Array<{ id: string }>,
    localList: Array<{ id: string }>,
    label: string,
  ): { merged: any[]; conflicts: any[] } {
    const baseMap = new Map(baseList.map((i) => [i.id, i]));
    const remoteMap = new Map(remoteList.map((i) => [i.id, i]));
    const localMap = new Map(localList.map((i) => [i.id, i]));
    const order: string[] = [];
    for (const src of [remoteList, localList]) {
      for (const item of src) {
        if (!order.includes(item.id)) order.push(item.id);
      }
    }
    const merged: any[] = [];
    const conflicts: any[] = [];
    for (const id of order) {
      const b = baseMap.get(id);
      const r = remoteMap.get(id);
      const l = localMap.get(id);
      const rb = b ? canonicalJson(b) : null;
      const rr = r ? canonicalJson(r) : null;
      const rl = l ? canonicalJson(l) : null;
      if (b === undefined) {
        if (r && !l) merged.push(r);
        else if (l && !r) merged.push(l);
        else if (rr === rl && r) merged.push(r);
        else if (r && l) {
          conflicts.push({ entityType: label, id });
          merged.push(r);
        }
      } else {
        if (rr === rl) {
          if (r) merged.push(r);
        } else if (rr === rb) {
          if (l) merged.push(l);
        } else if (rl === rb) {
          if (r) merged.push(r);
        } else {
          conflicts.push({ entityType: label, id });
          if (r) merged.push(r);
        }
      }
    }
    return { merged, conflicts };
  }

  async function mount(page: Page) {
    await page.route(`${opts.origin}/api/canvas-sync/**`, async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const path = url.pathname.replace("/api/canvas-sync", "");
      const auth = req.headers()["authorization"];

      if (path === "/session") {
        return route.fulfill({
          json: {
            data: {
              user:
                auth === `Bearer ${opts.token}`
                  ? {
                      owner_id: opts.ownerId,
                      name: opts.userName,
                      email: `${opts.ownerId}@yua.test`,
                    }
                  : null,
              workspace:
                revision > 0 ? { revision, updated_at: updatedAt } : null,
              data_url: "/connected-services/canvas",
            },
          },
        });
      }

      if (auth !== `Bearer ${opts.token}`) {
        return route.fulfill({
          status: 401,
          json: { error: { code: "UNAUTHORIZED", message: "未登录" } },
        });
      }

      if (path === "/head" && req.method() === "GET") {
        calls.head++;
        const knownRev = Number(url.searchParams.get("known_revision") ?? "-1");
        const knownHash = url.searchParams.get("known_manifest_hash") ?? "";
        const changed = !(
          knownRev === revision &&
          (!knownHash || knownHash === (manifestHash ?? ""))
        );
        return route.fulfill({
          json: {
            data: {
              protocol_version: 2,
              revision,
              manifest_hash: manifestHash,
              updated_at: updatedAt,
              changed,
            },
          },
        });
      }

      if (path === "/manifest" && req.method() === "GET") {
        calls.manifestGet++;
        return route.fulfill({
          json: {
            data: {
              revision,
              manifest_hash: manifestHash,
              updated_at: updatedAt,
              manifest,
            },
          },
        });
      }

      if (path === "/objects/missing" && req.method() === "POST") {
        calls.objectsMissing++;
        const body = req.postDataJSON() || {};
        const objHashes: string[] = body.object_hashes || [];
        const assetHashes: string[] = body.asset_hashes || [];
        return route.fulfill({
          json: {
            data: {
              missing_objects: objHashes.filter((h) => !objects.has(h)),
              missing_assets: assetHashes.filter((h) => !assets.has(h)),
            },
          },
        });
      }

      if (path === "/objects/batch-put" && req.method() === "POST") {
        const body = req.postDataJSON() || {};
        const items: Array<{ hash: string; payload: string }> = body.objects || [];
        let stored = 0;
        for (const item of items) {
          objects.set(item.hash, item.payload);
          calls.objectPuts.push(item.hash);
          stored++;
        }
        return route.fulfill({
          json: { data: { stored, total: items.length } },
        });
      }

      if (path === "/objects/batch-get" && req.method() === "POST") {
        const body = req.postDataJSON() || {};
        const hashes: string[] = body.hashes || [];
        const found: Record<string, string> = {};
        const missing: string[] = [];
        for (const h of hashes) {
          calls.objectGets.push(h);
          const payload = objects.get(h);
          if (payload !== undefined) found[h] = payload;
          else missing.push(h);
        }
        return route.fulfill({
          json: { data: { objects: found, missing } },
        });
      }

      if (path.startsWith("/assets/")) {
        const sha = path.slice("/assets/".length);
        if (req.method() === "PUT") {
          const buf = req.postDataBuffer() || Buffer.alloc(0);
          assets.set(sha, buf);
          calls.assetPuts.push(sha);
          return route.fulfill({ json: { data: { hash: sha, size: buf.length } } });
        }
        if (req.method() === "GET") {
          if (onBeforeAssetGet) await onBeforeAssetGet(sha);
          calls.assetGets.push(sha);
          const buf = assets.get(sha);
          if (!buf) {
            return route.fulfill({
              status: 404,
              json: { error: { message: "asset missing" } },
            });
          }
          return route.fulfill({
            status: 200,
            contentType: "application/octet-stream",
            body: buf,
          });
        }
      }

      if (path === "/manifest" && req.method() === "PUT") {
        calls.manifestPut++;
        const body = req.postDataJSON();
        if (onBeforeManifestPut) await onBeforeManifestPut(body);

        const incomingManifest = body.manifest as Manifest;
        const baseRevision = Number(body.base_revision ?? 0);

        if (baseRevision === revision) {
          revision += 1;
          manifest = incomingManifest;
          manifestHash = sha256Text(canonicalJson(incomingManifest));
          updatedAt = new Date().toISOString();
          revisions.set(revision, structuredClone(incomingManifest));
          return route.fulfill({
            json: {
              data: {
                revision,
                manifest_hash: manifestHash,
                updated_at: updatedAt,
                merged: false,
                idempotent_replay: false,
              },
            },
          });
        }

        // Server-side 3-way merge against remote + optional base revision
        const baseSnap =
          baseRevision > 0 && revisions.has(baseRevision)
            ? assembleSnapshot(revisions.get(baseRevision)!)
            : { version: 1, id: "root", cards: [], groups: [] };
        const remoteSnap = manifest ? assembleSnapshot(manifest) : baseSnap;
        const localSnap = assembleSnapshot(incomingManifest);

        const cardMerge = mergeKeyedLists(
          baseSnap.cards || [],
          remoteSnap.cards || [],
          localSnap.cards || [],
          "card",
        );
        const groupMerge = mergeKeyedLists(
          baseSnap.groups || [],
          remoteSnap.groups || [],
          localSnap.groups || [],
          "group",
        );
        const mergedSnap = {
          ...remoteSnap,
          cards: cardMerge.merged,
          groups: groupMerge.merged,
        };
        const mergedManifest = decomposeSnapshot(mergedSnap);

        if (cardMerge.conflicts.length || groupMerge.conflicts.length || body.merge_mode === "strict") {
          return route.fulfill({
            status: 409,
            json: {
              error: {
                code: "REVISION_CONFLICT",
                message: "冲突",
                details: {
                  remote_revision: revision,
                  remote_updated_at: updatedAt,
                  remote_manifest: manifest,
                  base_manifest: revisions.get(baseRevision) ?? null,
                  merged_manifest: mergedManifest,
                  conflicts: [...cardMerge.conflicts, ...groupMerge.conflicts],
                },
              },
            },
          });
        }

        revision += 1;
        manifest = mergedManifest;
        manifestHash = sha256Text(canonicalJson(mergedManifest));
        updatedAt = new Date().toISOString();
        revisions.set(revision, structuredClone(mergedManifest));
        return route.fulfill({
          json: {
            data: {
              revision,
              manifest_hash: manifestHash,
              updated_at: updatedAt,
              merged: true,
              idempotent_replay: false,
              manifest: mergedManifest,
              merge_summary: {
                auto_merged_count: 1,
                base_revision: baseRevision,
                remote_revision: revision - 1,
              },
            },
          },
        });
      }

      if (path === "/canvas") calls.legacyCanvas++;
      return route.fulfill({ status: 404, json: { error: { message: "not found" } } });
    });
  }

  function resetCalls() {
    calls.head = 0;
    calls.manifestGet = 0;
    calls.manifestPut = 0;
    calls.objectsMissing = 0;
    calls.objectPuts = [];
    calls.objectGets = [];
    calls.assetPuts = [];
    calls.assetGets = [];
    calls.legacyCanvas = 0;
  }

  function currentSnapshot() {
    return manifest ? assembleSnapshot(manifest) : null;
  }

  return {
    calls,
    mount,
    resetCalls,
    seedSnapshot,
    mutateRootCardText,
    addRemoteTextCard,
    currentSnapshot,
    getRevision: () => revision,
    setOnBeforeManifestPut: (fn: ((body: any) => Promise<void>) | null) => {
      onBeforeManifestPut = fn;
    },
    setOnBeforeAssetGet: (fn: ((sha: string) => Promise<void>) | null) => {
      onBeforeAssetGet = fn;
    },
  };
}

const PNG_1X1_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const PNG_2X2_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mP8z8BQzwAEjDAGACfUAwV8u2J2AAAAAElFTkSuQmCC";

test("v2 idle /head check transfers zero manifests, objects, or assets, and pushes/pulls only 1 changed card", async ({
  page,
}) => {
  const server = createV2MockServer({
    origin: "https://yua.im",
    token: "tok-v2",
    ownerId: "u1",
    userName: "Delta User",
  });
  await server.mount(page);

  await page.addInitScript(() => {
    if (localStorage.getItem("yua-test-seeded")) return;
    localStorage.setItem("yua-test-seeded", "1");
    localStorage.setItem("yua-cloud-token:https://yua.im", "tok-v2");
    localStorage.setItem(
      "yua-cloud-servers",
      JSON.stringify([
        { id: "official", name: "Official", origin: "https://yua.im", selected: true },
      ]),
    );
  });

  await page.goto("/");
  await page.evaluate(async (pngB64) => {
    // @ts-expect-error Vite serves source modules in test browser
    const storage = await import("/src/storage.ts");
    const rawBytes = Uint8Array.from(atob(pngB64), (c) => c.charCodeAt(0));
    const imgFile = new File([rawBytes], "photo.png", {
      type: "image/png",
      lastModified: 1700000000000,
    });
    const doc1 = new File(["doc one line"], "doc1.txt", { type: "text/plain" });
    const doc2 = new File(["doc two original"], "doc2.txt", { type: "text/plain" });
    await storage.saveBoard({
      version: 1,
      id: "root",
      view: { x: 0, y: 0, z: 1 },
      cards: [
        {
          id: "c-doc1",
          kind: "file",
          title: "doc1.txt",
          x: 60,
          y: 60,
          width: 200,
          height: 110,
          text: "",
          blob: doc1,
          mime: "text/plain",
          editableFile: true,
          color: "#ffffff",
          updatedAt: 1000,
        },
        {
          id: "c-doc2",
          kind: "file",
          title: "doc2.txt",
          x: 300,
          y: 60,
          width: 200,
          height: 110,
          text: "",
          blob: doc2,
          mime: "text/plain",
          editableFile: true,
          color: "#ffffff",
          updatedAt: 1000,
        },
        {
          id: "c-img",
          kind: "image",
          title: "photo.png",
          x: 540,
          y: 60,
          width: 140,
          height: 120,
          text: "",
          blob: imgFile,
          mime: "image/png",
          color: "#ffffff",
          updatedAt: 1000,
        },
      ],
      groups: [],
    });
  }, PNG_1X1_B64);

  await page.reload();
  await expect(page.getByText("doc one line")).toBeVisible();

  // Wait for initial r1 upload to complete.
  await expect.poll(() => server.getRevision(), { timeout: 8000 }).toBe(1);
  expect(server.calls.legacyCanvas).toBe(0);
  // Three attachments uploaded once (doc1, doc2, photo.png)
  expect(server.calls.assetPuts.length).toBe(3);

  // (a) Reload cleanly -> verify zero-body /head idle probe
  server.resetCalls();
  await page.reload();
  await expect(page.getByText("doc one line")).toBeVisible();
  await expect.poll(() => server.calls.head, { timeout: 6000 }).toBeGreaterThanOrEqual(1);
  expect(server.calls.manifestGet).toBe(0);
  expect(server.calls.objectsMissing).toBe(0);
  expect(server.calls.objectPuts).toHaveLength(0);
  expect(server.calls.objectGets).toHaveLength(0);
  expect(server.calls.assetPuts).toHaveLength(0);
  expect(server.calls.assetGets).toHaveLength(0);

  // (b1) Edit ONLY c-doc1 -> incremental push should upload ONLY edited objects, zero unchanged cards/assets
  server.resetCalls();
  await page.locator('[data-card-id="c-doc1"]').dblclick();
  await page
    .locator('[data-card-id="c-doc1"] textarea.inline-file-textarea')
    .fill("doc one updated");
  await page
    .locator(".card-toolbar.file-edit-toolbar")
    .getByRole("button", { name: "完成编辑", exact: true })
    .click();

  await expect.poll(() => server.getRevision(), { timeout: 8000 }).toBe(2);
  expect(server.calls.objectsMissing).toBe(1);
  // Only c-doc1's new object hash is uploaded (all other cards + board_meta already on server or only board_meta/card_1 changed; image & doc2 untouched)
  expect(server.calls.objectPuts.length).toBe(1);
  // Only the new doc1 text blob is uploaded; photo.png & doc2 are NOT re-uploaded
  expect(server.calls.assetPuts.length).toBe(1);

  // (b2) Mutate ONLY c-doc2 remotely -> incremental pull fetches ONLY changed card + board_meta and reuses local blobs
  const remoteDoc2Buf = Buffer.from("doc two remote v3", "utf8");
  const remoteDoc2Sha = sha256Buf(remoteDoc2Buf);
  const currentSnap = server.currentSnapshot()!;
  const doc2Card = currentSnap.cards.find((c: any) => c.id === "c-doc2");
  doc2Card.archiveFile = remoteDoc2Sha;
  doc2Card.updatedAt = 5000;
  server.seedSnapshot(currentSnap, new Map([[remoteDoc2Sha, remoteDoc2Buf]]));
  const expectedRevision = server.getRevision();

  server.resetCalls();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText("doc two remote v3")).toBeVisible({ timeout: 8000 });
  expect(server.getRevision()).toBe(expectedRevision);
  expect(server.calls.manifestGet).toBe(1);
  // Only c-doc2 card object fetched (c-doc1, c-img, and board_meta are unchanged / cached!)
  expect(server.calls.objectGets.length).toBe(1);
  // Only remoteDoc2Buf downloaded; doc1 and photo.png are reused from local board
  expect(server.calls.assetGets).toEqual([remoteDoc2Sha]);
});

test("slow v2 transfer shows progressbar and clickable status pill, and multi-tab lock shows Waiting for client", async ({
  context,
}) => {
  const server = createV2MockServer({
    origin: "https://yua.im",
    token: "tok-slow",
    ownerId: "u2",
    userName: "Progress User",
  });

  const buf1 = Buffer.from(PNG_1X1_B64, "base64");
  const buf2 = Buffer.from(PNG_2X2_B64, "base64");
  const sha1 = sha256Buf(buf1);
  const sha2 = sha256Buf(buf2);
  server.seedSnapshot(
    {
      version: 1,
      id: "root",
      cards: [
        {
          id: "slow-img-1",
          kind: "image",
          title: "img1.png",
          x: 60,
          y: 60,
          width: 140,
          height: 120,
          text: "",
          archiveFile: sha1,
          blobType: "image/png",
          mime: "image/png",
          color: "#ffffff",
        },
        {
          id: "slow-img-2",
          kind: "image",
          title: "img2.png",
          x: 240,
          y: 60,
          width: 140,
          height: 120,
          text: "",
          archiveFile: sha2,
          blobType: "image/png",
          mime: "image/png",
          color: "#ffffff",
        },
      ],
      groups: [],
    },
    new Map([
      [sha1, buf1],
      [sha2, buf2],
    ]),
  );

  let releaseSecondAsset!: () => void;
  const secondAssetPaused = new Promise<void>((r) => {
    releaseSecondAsset = r;
  });
  let secondAssetReached = false;
  server.setOnBeforeAssetGet(async (sha) => {
    if (sha === sha2 && !secondAssetReached) {
      secondAssetReached = true;
      await secondAssetPaused;
    }
  });

  const pageA = await context.newPage();
  const pageB = await context.newPage();
  await server.mount(pageA);
  await server.mount(pageB);

  const seedAuth = () => {
    if (localStorage.getItem("yua-slow-init")) return;
    localStorage.setItem("yua-slow-init", "1");
    localStorage.setItem("yua-cloud-token:https://yua.im", "tok-slow");
    localStorage.setItem(
      "yua-cloud-servers",
      JSON.stringify([
        { id: "official", name: "Official", origin: "https://yua.im", selected: true },
      ]),
    );
  };
  await pageA.addInitScript(seedAuth);
  await pageB.addInitScript(seedAuth);

  await pageA.goto("/");

  // Top-right pill appears in SettingsMenu during slow download
  const pillA = pageA.locator(".cloud-live-pill");
  await expect(pillA).toBeVisible({ timeout: 6000 });
  await expect(pillA).toContainText("数据下载中");
  await expect(pillA).toContainText("1/2");

  // Open Tab B while Tab A still holds the lock on asset 2 -> Tab B waits cleanly
  await pageB.goto("/");
  await expect(pageB.locator(".cloud-live-pill")).toContainText("等待其它客户端中", {
    timeout: 6000,
  });

  // Clicking Tab A's live pill opens Official CloudPanel inside SettingsDialog with active progressbar
  await pillA.click();
  const panelA = pageA.locator(".settings-dialog .cloud-panel-embedded");
  await expect(panelA).toBeVisible();
  const progressBar = panelA.getByRole("progressbar", { name: "同步进度" });
  await expect(progressBar).toBeVisible();
  await expect(progressBar).toHaveAttribute("aria-valuenow", "1");
  await expect(progressBar).toHaveAttribute("aria-valuemax", "2");

  // Release transfer; both tabs finish syncing and pill hides cleanly when idle/synced
  releaseSecondAsset();
  await expect(pageA.locator('[data-card-id="slow-img-2"]')).toBeVisible({
    timeout: 8000,
  });
  await expect(pageA.locator(".cloud-live-pill")).toHaveCount(0);
  await expect(pageB.locator('[data-card-id="slow-img-2"]')).toBeVisible({
    timeout: 8000,
  });
  await expect(pageB.locator(".cloud-live-pill")).toHaveCount(0);
});

test("in-flight local edits survive delayed server auto-merge without overwrite", async ({
  page,
}) => {
  const server = createV2MockServer({
    origin: "https://yua.im",
    token: "tok-inflight",
    ownerId: "u3",
    userName: "Inflight User",
  });
  await server.mount(page);

  await page.addInitScript(() => {
    if (localStorage.getItem("yua-inflight-init")) return;
    localStorage.setItem("yua-inflight-init", "1");
    localStorage.setItem("yua-cloud-token:https://yua.im", "tok-inflight");
    localStorage.setItem(
      "yua-cloud-servers",
      JSON.stringify([
        { id: "official", name: "Official", origin: "https://yua.im", selected: true },
      ]),
    );
  });

  await page.goto("/");
  await page.evaluate(async () => {
    // @ts-expect-error Vite serves source modules in test browser
    const storage = await import("/src/storage.ts");
    await storage.saveBoard({
      version: 1,
      id: "root",
      view: { x: 0, y: 0, z: 1 },
      cards: [
        {
          id: "c-base",
          kind: "text",
          title: "",
          text: "shared base",
          x: 40,
          y: 40,
          color: "#ffffff",
          updatedAt: 1000,
        },
        {
          id: "c-local",
          kind: "file",
          title: "local.txt",
          x: 280,
          y: 40,
          width: 200,
          height: 110,
          text: "",
          blob: new File(["local init"], "local.txt", { type: "text/plain" }),
          mime: "text/plain",
          editableFile: true,
          color: "#ffffff",
          updatedAt: 1000,
        },
      ],
      groups: [],
    });
  });
  await page.reload();
  await expect.poll(() => server.getRevision(), { timeout: 8000 }).toBe(1);

  // Intercept the next PUT /manifest: delay it, simulate a remote edit (r2), AND let user add an in-flight todo card!
  let pausedPut = false;
  let releasePut!: () => void;
  const putGate = new Promise<void>((r) => {
    releasePut = r;
  });
  let putStarted!: () => void;
  const putStartedPromise = new Promise<void>((r) => {
    putStarted = r;
  });

  server.setOnBeforeManifestPut(async () => {
    if (pausedPut) return;
    pausedPut = true;
    server.addRemoteTextCard({
      id: "c-remote",
      kind: "text",
      title: "",
      text: "remote concurrent item",
      x: 520,
      y: 40,
      color: "#ffffff",
      updatedAt: 3000,
    });
    putStarted();
    await putGate;
  });

  // Trigger first local edit -> starts PUT /manifest (base_revision: 1) and pauses in-flight
  await page.locator('[data-card-id="c-local"]').dblclick();
  await page
    .locator('[data-card-id="c-local"] textarea.inline-file-textarea')
    .fill("local before flight");
  await page
    .locator(".card-toolbar.file-edit-toolbar")
    .getByRole("button", { name: "完成编辑", exact: true })
    .click();

  await putStartedPromise;

  // Add a brand-new card in UI BEFORE PUT /manifest responds!
  await page.getByRole("button", { name: "添加任务", exact: true }).click();
  await page
    .getByRole("textbox", { name: "任务内容 1", exact: true })
    .fill("in-flight task");
  await page.keyboard.press("ControlOrMeta+Enter");

  releasePut();

  // Local workspace keeps base + local edit + remote card + in-flight task, and pushes final revision!
  await expect(page.getByText("remote concurrent item")).toBeVisible({
    timeout: 8000,
  });
  await expect(page.getByText("local before flight")).toBeVisible();
  await expect(page.getByText("in-flight task")).toBeVisible();
  await expect
    .poll(() => server.currentSnapshot()?.cards?.length ?? 0, { timeout: 8000 })
    .toBe(4);
});

test("two selected servers merge disjoint canvases and converge silently across all three sides", async ({
  page,
}) => {
  const serverA = createV2MockServer({
    origin: "https://yua.im",
    token: "tok-a",
    ownerId: "uA",
    userName: "User A",
  });
  const serverB = createV2MockServer({
    origin: "https://mirror.example.test",
    token: "tok-b",
    ownerId: "uB",
    userName: "User B",
  });

  serverA.seedSnapshot({
    version: 1,
    id: "root",
    cards: [
      {
        id: "card-a",
        kind: "text",
        title: "",
        text: "from server A",
        x: 40,
        y: 40,
        color: "#ffffff",
        updatedAt: 1000,
      },
    ],
    groups: [],
  });
  serverB.seedSnapshot({
    version: 1,
    id: "root",
    cards: [
      {
        id: "card-b",
        kind: "text",
        title: "",
        text: "from server B",
        x: 260,
        y: 40,
        color: "#ffffff",
        updatedAt: 1000,
      },
    ],
    groups: [],
  });

  await serverA.mount(page);
  await serverB.mount(page);

  await page.addInitScript(() => {
    if (localStorage.getItem("yua-dual-init")) return;
    localStorage.setItem("yua-dual-init", "1");
    localStorage.setItem("yua-cloud-token:https://yua.im", "tok-a");
    localStorage.setItem("yua-cloud-token:https://mirror.example.test", "tok-b");
    localStorage.setItem(
      "yua-cloud-servers",
      JSON.stringify([
        { id: "official", name: "Official", origin: "https://yua.im", selected: true },
        {
          id: "server-b",
          name: "Mirror",
          origin: "https://mirror.example.test",
          selected: true,
        },
      ]),
    );
  });

  await page.goto("/");
  await page.evaluate(async () => {
    // @ts-expect-error Vite serves source modules in test browser
    const storage = await import("/src/storage.ts");
    await storage.saveBoard({
      version: 1,
      id: "root",
      view: { x: 0, y: 0, z: 1 },
      cards: [
        {
          id: "card-local",
          kind: "text",
          title: "",
          text: "from local L",
          x: 480,
          y: 40,
          color: "#ffffff",
          updatedAt: 1000,
        },
      ],
      groups: [],
    });
  });

  await page.reload();

  // All 3 cards converge silently on local canvas without ConflictResolver modal!
  await expect(page.getByText("from server A")).toBeVisible({ timeout: 10000 });
  await expect(page.getByText("from server B")).toBeVisible({ timeout: 10000 });
  await expect(page.getByText("from local L")).toBeVisible({ timeout: 10000 });
  await expect(
    page.getByRole("dialog", { name: "画布冲突对比与解决" }),
  ).toHaveCount(0);

  // Trigger focus to ensure both servers catch up cleanly to { A, B, L }
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect
    .poll(
      () =>
        (serverA.currentSnapshot()?.cards || [])
          .map((c: any) => c.id)
          .sort()
          .join(","),
      { timeout: 10000 },
    )
    .toBe("card-a,card-b,card-local");
  await expect
    .poll(
      () =>
        (serverB.currentSnapshot()?.cards || [])
          .map((c: any) => c.id)
          .sort()
          .join(","),
      { timeout: 10000 },
    )
    .toBe("card-a,card-b,card-local");
});

test("offline bundle exported from platform assembles inline image, gallery data URLs, nested board, and schedule cleanly", async ({
  page,
}) => {
  await page.goto("/");

  const result = await page.evaluate(
    async ({ b64One, b64Two }) => {
      // @ts-expect-error Vite serves source modules in test browser
      const { readCanvasImport } = await import("/src/workspaceBackup.ts");
      const offlineBundle = {
        version: 1,
        id: "offline-root",
        cards: [
          {
            id: "off-img",
            kind: "image",
            title: "diagram.png",
            x: 20,
            y: 20,
            width: 160,
            height: 120,
            text: "",
            mime: "image/png",
            blobType: "image/png",
            blobName: "diagram.png",
            blobLastModified: 1700000000000,
            blob: `data:image/png;base64,${b64One}`,
            color: "#ffffff",
          },
          {
            id: "off-gallery",
            kind: "gallery",
            title: "Album",
            x: 220,
            y: 20,
            width: 240,
            height: 180,
            text: "",
            gallery: [
              {
                id: "gal-1",
                title: "Shot 1",
                mime: "image/png",
                blobType: "image/png",
                blobName: "shot1.png",
                blobLastModified: 1700000005000,
                blob: `data:image/png;base64,${b64Two}`,
              },
            ],
            color: "#ffffff",
          },
          {
            id: "off-child",
            kind: "canvas",
            title: "Sub Canvas",
            x: 500,
            y: 20,
            text: "",
            color: "#fffdf5",
            canvas: {
              version: 1,
              id: "child-board",
              cards: [
                {
                  id: "sub-note",
                  kind: "text",
                  title: "",
                  text: "inside sub-canvas",
                  x: 0,
                  y: 0,
                  color: "#ffffff",
                },
              ],
              groups: [],
            },
          },
        ],
        groups: [],
        schedule: {
          version: 1,
          month: "2026-12",
          selectedDate: "2026-12-15",
          items: [
            {
              id: "sched-1",
              date: "2026-12-15",
              time: "09:00-10:00",
              title: "Offline review",
            },
          ],
        },
      };

      const imported = await readCanvasImport(JSON.stringify(offlineBundle));
      const imgCard = imported.board.cards.find((c: any) => c.id === "off-img");
      const galCard = imported.board.cards.find(
        (c: any) => c.id === "off-gallery",
      );
      const childCard = imported.board.cards.find(
        (c: any) => c.id === "off-child",
      );
      const childSubCard = childCard?.canvas?.cards?.[0];
      const childText = childSubCard?.blob
        ? await childSubCard.blob.text()
        : (childSubCard?.text ?? "");
      return {
        imgIsFile: imgCard?.blob instanceof File,
        imgName: imgCard?.blob instanceof File ? imgCard.blob.name : "",
        imgSize: imgCard?.blob?.size ?? 0,
        galIsFile: galCard?.gallery?.[0]?.blob instanceof File,
        galName:
          galCard?.gallery?.[0]?.blob instanceof File
            ? galCard.gallery[0].blob.name
            : "",
        galSize: galCard?.gallery?.[0]?.blob?.size ?? 0,
        childText,
        schedTitle: imported.board.schedule?.items?.[0]?.title ?? "",
      };
    },
    { b64One: PNG_1X1_B64, b64Two: PNG_2X2_B64 },
  );

  expect(result.imgIsFile).toBe(true);
  expect(result.imgName).toBe("diagram.png");
  expect(result.imgSize).toBe(Buffer.from(PNG_1X1_B64, "base64").length);
  expect(result.galIsFile).toBe(true);
  expect(result.galName).toBe("shot1.png");
  expect(result.galSize).toBe(Buffer.from(PNG_2X2_B64, "base64").length);
  expect(result.childText).toBe("inside sub-canvas");
  expect(result.schedTitle).toBe("Offline review");
});

test("viewport and activePath sync on content edits without syncing pure pan/zoom", async ({
  browser,
}) => {
  const server = createV2MockServer({
    origin: "https://yua.im",
    token: "tok-viewport",
    ownerId: "u-vp",
    userName: "Viewport User",
  });

  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const pageA = await ctxA.newPage();
    await server.mount(pageA);
    await pageA.addInitScript(() => {
      if (localStorage.getItem("yua-test-vp-a")) return;
      localStorage.setItem("yua-test-vp-a", "1");
      localStorage.setItem("yua-cloud-token:https://yua.im", "tok-viewport");
      localStorage.setItem(
        "yua-cloud-servers",
        JSON.stringify([
          { id: "official", name: "Official", origin: "https://yua.im", selected: true },
        ]),
      );
    });

    await pageA.goto("/");
    await pageA.evaluate(async () => {
      // @ts-expect-error Vite serves source modules in test browser
      const storage = await import("/src/storage.ts");
      const rootDoc = new File(["root original"], "root.txt", { type: "text/plain" });
      const childDoc = new File(["child original"], "child.txt", { type: "text/plain" });
      await storage.saveBoard({
        version: 1,
        id: "root",
        view: { x: 65, y: 55, z: 1 },
        cards: [
          {
            id: "c-root-doc",
            kind: "file",
            title: "root.txt",
            x: 240,
            y: 200,
            width: 220,
            height: 120,
            text: "",
            blob: rootDoc,
            mime: "text/plain",
            editableFile: true,
            color: "#ffffff",
            updatedAt: 1000,
          },
          {
            id: "c-sub",
            kind: "canvas",
            title: "子画布 A",
            x: 520,
            y: 200,
            width: 240,
            height: 180,
            text: "",
            color: "#ffffff",
            updatedAt: 1000,
            canvas: {
              version: 1,
              id: "sub-board-a",
              view: { x: 65, y: 55, z: 1 },
              groups: [],
              cards: [
                {
                  id: "c-child-doc",
                  kind: "file",
                  title: "child.txt",
                  x: 260,
                  y: 200,
                  width: 220,
                  height: 120,
                  text: "",
                  blob: childDoc,
                  mime: "text/plain",
                  editableFile: true,
                  color: "#ffffff",
                  updatedAt: 1000,
                },
              ],
            },
          },
        ],
        groups: [],
      });
    });

    await pageA.reload();
    await expect(pageA.getByText("root original")).toBeVisible();
    await expect.poll(() => server.getRevision(), { timeout: 8000 }).toBe(1);

    const readView = (p: Page) =>
      p.locator(".world").evaluate((el) => {
        const m = new DOMMatrix(getComputedStyle(el).transform);
        return { x: m.e, y: m.f, z: m.a };
      });

    // Pure pan & zoom must NOT trigger a cloud upload.
    server.resetCalls();
    await pageA.mouse.move(700, 420);
    await pageA.mouse.wheel(-120, -90);
    await pageA.getByRole("button", { name: "放大", exact: true }).click();
    await expect.poll(async () => (await readView(pageA)).z).toBeGreaterThan(1);
    await expect(
      pageA.locator('.save-indicator[data-state="已保存至本地"]'),
    ).toBeVisible();
    await pageA.waitForTimeout(2200);
    expect(server.calls.manifestPut).toBe(0);
    expect(server.getRevision()).toBe(1);
    const rootView = await readView(pageA);

    // Editing a root card carries the updated root viewport to the cloud.
    await pageA.locator('[data-card-id="c-root-doc"]').dblclick();
    await pageA
      .locator('[data-card-id="c-root-doc"] textarea.inline-file-textarea')
      .fill("root updated");
    await pageA.getByRole("button", { name: "完成编辑", exact: true }).click();
    await expect.poll(() => server.getRevision(), { timeout: 8000 }).toBe(2);
    expect(server.currentSnapshot()?.view).toEqual(rootView);
    expect(server.currentSnapshot()?.activePath).toBeUndefined();

    // Enter sub-canvas, pan/zoom, and edit a child card.
    await pageA
      .getByRole("button", { name: "进入子画布 子画布 A", exact: true })
      .click();
    await expect(pageA.getByText("child original")).toBeVisible();
    await pageA.mouse.move(700, 420);
    await pageA.mouse.wheel(-80, -60);
    await pageA.getByRole("button", { name: "缩小", exact: true }).click();
    await expect.poll(async () => (await readView(pageA)).z).toBeLessThan(1);
    const subView = await readView(pageA);

    await pageA.locator('[data-card-id="c-child-doc"]').dblclick();
    await pageA
      .locator('[data-card-id="c-child-doc"] textarea.inline-file-textarea')
      .fill("child updated");
    await pageA.getByRole("button", { name: "完成编辑", exact: true }).click();

    await expect.poll(() => server.getRevision(), { timeout: 8000 }).toBe(3);
    const snap = server.currentSnapshot()!;
    expect(snap.activePath).toEqual(["c-sub"]);
    expect(snap.view).toEqual(rootView);
    const subSnap = snap.cards.find((c: any) => c.id === "c-sub").canvas;
    expect(subSnap.view).toEqual(subView);

    // Device B (fresh browser context) syncs and restores the exact sub-canvas & viewports.
    const pageB = await ctxB.newPage();
    await server.mount(pageB);
    await pageB.addInitScript(() => {
      if (localStorage.getItem("yua-test-vp-b")) return;
      localStorage.setItem("yua-test-vp-b", "1");
      localStorage.setItem("yua-cloud-token:https://yua.im", "tok-viewport");
      localStorage.setItem(
        "yua-cloud-servers",
        JSON.stringify([
          { id: "official", name: "Official", origin: "https://yua.im", selected: true },
        ]),
      );
    });
    await pageB.goto("/");
    await expect(pageB.getByText("child updated")).toBeVisible({ timeout: 8000 });
    await expect(pageB.locator(".canvas-navigation")).toContainText("子画布 A");
    await expect.poll(() => readView(pageB)).toEqual(subView);

    // Reload Device B: sub-canvas path and viewport persist locally.
    await pageB.reload();
    await expect(pageB.getByText("child updated")).toBeVisible({ timeout: 8000 });
    await expect.poll(() => readView(pageB)).toEqual(subView);

    // Return to parent canvas on Device B: root viewport matches Device A's saved root view.
    await pageB.getByRole("button", { name: "返回父画布", exact: true }).click();
    await expect(pageB.getByText("root updated")).toBeVisible();
    await expect.poll(() => readView(pageB)).toEqual(rootView);
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
});

