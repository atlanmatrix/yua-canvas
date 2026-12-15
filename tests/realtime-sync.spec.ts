import { createHash } from "node:crypto";
import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";

function sha256Text(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map(canonicalJson).join(",") + "]";
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return (
    "{" +
    keys
      .map((k) => JSON.stringify(k) + ":" + canonicalJson(obj[k]))
      .join(",") +
    "}"
  );
}

type ManifestRef = {
  id: string;
  kind?: string;
  hash: string;
  child_board_id?: string;
};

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
};

function createRealtimeV2MockServer(opts: {
  origin: string;
  token: string;
  ownerId: string;
  userName: string;
  failSessionAttempts?: number;
}) {
  let revision = 0;
  let manifest: Manifest | null = null;
  let manifestHash: string | null = null;
  let updatedAt: string | null = null;
  let remainingSessionFailures = opts.failSessionAttempts ?? 0;

  const objects = new Map<string, string>();
  const assets = new Map<string, Buffer>();

  const calls = {
    session: 0,
    sessionTimestamps: [] as number[],
    sessionHeaders: [] as Record<string, string>[],
    head: 0,
    headHeaders: [] as Record<string, string>[],
    manifestGet: 0,
    manifestPut: 0,
    manifestPutHeaders: [] as Record<string, string>[],
  };

  function putObj(obj: unknown): string {
    const raw = canonicalJson(obj);
    const hash = sha256Text(raw);
    objects.set(hash, raw);
    return hash;
  }

  function decomposeSnapshot(snapshot: Record<string, any>): Manifest {
    const boards: Record<string, ManifestBoard> = {};

    function visit(board: Record<string, any>, boardKey: string): string {
      const meta: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(board)) {
        if (
          k !== "cards" &&
          k !== "groups" &&
          k !== "connections" &&
          k !== "strokes" &&
          k !== "sync"
        ) {
          meta[k] = v;
        }
      }
      meta.version = 1;
      if ("connections" in board && board.connections !== undefined) {
        meta.hasConnections = true;
      }
      if ("strokes" in board && board.strokes !== undefined) {
        meta.hasStrokes = true;
      }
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
      if (entry.connections.length || hasConns) {
        out.connections = entry.connections.map((c) =>
          JSON.parse(objects.get(c.hash)!),
        );
      }
      if (entry.strokes.length || hasStrokes) {
        out.strokes = entry.strokes.map((s) => JSON.parse(objects.get(s.hash)!));
      }
      return out;
    }
    return build(m.root_board_id);
  }

  function seedSnapshot(snapshot: Record<string, any>) {
    const nextManifest = decomposeSnapshot(snapshot);
    revision += 1;
    manifest = nextManifest;
    manifestHash = sha256Text(canonicalJson(nextManifest));
    updatedAt = new Date().toISOString();
    return { revision, manifest: nextManifest, manifestHash, updatedAt };
  }

  function addRemoteFileCard(opts: {
    id: string;
    title: string;
    content: string;
    x?: number;
    y?: number;
  }) {
    const buf = Buffer.from(opts.content, "utf8");
    const sha = sha256Text(opts.content);
    assets.set(sha, buf);
    const card: Record<string, any> = {
      id: opts.id,
      kind: "file",
      title: opts.title,
      x: opts.x ?? 340,
      y: opts.y ?? 80,
      width: 240,
      height: 120,
      text: "",
      archiveFile: sha,
      mime: "text/plain",
      editableFile: true,
      color: "#ffffff",
      updatedAt: 2000,
    };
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

  async function mount(page: Page) {
    await page.route(`${opts.origin}/api/canvas-sync/**`, async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const path = url.pathname.replace("/api/canvas-sync", "");
      const headers = req.headers();
      const auth = headers["authorization"];

      if (path === "/session") {
        calls.session += 1;
        calls.sessionTimestamps.push(Date.now());
        calls.sessionHeaders.push(headers);
        if (remainingSessionFailures > 0) {
          remainingSessionFailures -= 1;
          return route.fulfill({
            status: 503,
            json: {
              error: {
                code: "SERVICE_UNAVAILABLE",
                message: "upstream temporarily busy",
              },
            },
          });
        }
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
        calls.head += 1;
        calls.headHeaders.push(headers);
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
        calls.manifestGet += 1;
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
        const items: Array<{ hash: string; payload: string }> =
          body.objects || [];
        for (const item of items) {
          objects.set(item.hash, item.payload);
        }
        return route.fulfill({
          json: { data: { stored: items.length, total: items.length } },
        });
      }

      if (path === "/objects/batch-get" && req.method() === "POST") {
        const body = req.postDataJSON() || {};
        const hashes: string[] = body.hashes || [];
        const found: Record<string, string> = {};
        const missing: string[] = [];
        for (const h of hashes) {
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
          return route.fulfill({
            json: { data: { hash: sha, size: buf.length } },
          });
        }
        if (req.method() === "GET") {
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
        calls.manifestPut += 1;
        calls.manifestPutHeaders.push(headers);
        const body = req.postDataJSON();
        const incomingManifest = body.manifest as Manifest;
        const baseRevision = Number(body.base_revision ?? 0);
        if (baseRevision === revision) {
          revision += 1;
          manifest = incomingManifest;
          manifestHash = sha256Text(canonicalJson(incomingManifest));
          updatedAt = new Date().toISOString();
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
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "REVISION_CONFLICT",
              message: "revision conflict",
              details: { remote_revision: revision, base_revision: baseRevision },
            },
          },
        });
      }

      return route.fulfill({
        status: 404,
        json: { error: { message: "not found" } },
      });
    });
  }

  return {
    calls,
    mount,
    resetCalls() {
      calls.head = 0;
      calls.manifestGet = 0;
      calls.manifestPut = 0;
    },
    seedSnapshot,
    addRemoteFileCard,
    getRevision: () => revision,
    getManifestHash: () => manifestHash,
    getUpdatedAt: () => updatedAt,
  };
}

async function seedOfficialSelected(page: Page, token: string) {
  await page.addInitScript((tok) => {
    if (localStorage.getItem("yua-test-seeded")) return;
    localStorage.setItem("yua-test-seeded", "1");
    localStorage.setItem("yua-cloud-token:https://yua.im", tok);
    localStorage.setItem(
      "yua-cloud-servers",
      JSON.stringify([
        {
          id: "official",
          name: "Official",
          origin: "https://yua.im",
          selected: true,
        },
      ]),
    );
  }, token);
}

test("WebSocket authenticates via first frame without token in URL and triggers immediate pull on pushed head", async ({
  page,
}) => {
  const server = createRealtimeV2MockServer({
    origin: "https://yua.im",
    token: "tok-ws",
    ownerId: "u-ws",
    userName: "Realtime User",
  });

  let activeSocket: WebSocketRoute | null = null;
  let wsConnectUrl = "";
  let firstClientMessage: Record<string, any> | null = null;
  let wsAuthenticated = false;

  await page.routeWebSocket("wss://yua.im/api/canvas-sync/ws*", (ws) => {
    wsConnectUrl = ws.url();
    ws.onMessage((raw) => {
      if (typeof raw !== "string") return;
      const msg = JSON.parse(raw);
      if (!firstClientMessage) {
        firstClientMessage = msg;
      }
      if (msg.type === "auth" && msg.token === "tok-ws") {
        wsAuthenticated = true;
        activeSocket = ws;
        ws.send(
          JSON.stringify({
            type: "head",
            protocol_version: 2,
            revision: server.getRevision(),
            manifest_hash: server.getManifestHash(),
            updated_at: server.getUpdatedAt(),
            changed: false,
          }),
        );
      } else if (msg.type === "ping") {
        ws.send(JSON.stringify({ type: "pong" }));
      }
    });
  });

  await server.mount(page);
  await seedOfficialSelected(page, "tok-ws");

  await page.goto("/");
  await page.evaluate(async () => {
    // @ts-expect-error Vite serves source modules in test browser
    const storage = await import("/src/storage.ts");
    const doc = new File(["Initial Workspace Text"], "initial.txt", {
      type: "text/plain",
    });
    await storage.saveBoard({
      version: 1,
      id: "root",
      view: { x: 0, y: 0, z: 1 },
      cards: [
        {
          id: "c-init",
          kind: "file",
          title: "initial.txt",
          x: 80,
          y: 80,
          width: 220,
          height: 120,
          text: "",
          blob: doc,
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
  await expect(page.getByText("Initial Workspace Text")).toBeVisible({
    timeout: 8000,
  });
  await expect.poll(() => server.getRevision(), { timeout: 8000 }).toBe(1);
  await expect(page.getByText(/同步冲突|同步失败/)).toHaveCount(0);
  await expect.poll(() => wsAuthenticated, { timeout: 8000 }).toBe(true);

  const parsedWsUrl = new URL(wsConnectUrl);
  expect(parsedWsUrl.pathname).toBe("/api/canvas-sync/ws");
  expect(parsedWsUrl.searchParams.get("token")).toBeNull();
  expect(firstClientMessage?.type).toBe("auth");
  expect(firstClientMessage?.token).toBe("tok-ws");

  // Bodyless GETs must omit Content-Type so Chrome does not force extra preflights.
  expect(server.calls.sessionHeaders[0]?.["content-type"]).toBeUndefined();
  expect(server.calls.headHeaders[0]?.["content-type"]).toBeUndefined();

  server.resetCalls();
  const next = server.addRemoteFileCard({
    id: "c-ws-push",
    title: "pushed.txt",
    content: "Hello from WebSocket",
  });

  activeSocket!.send(
    JSON.stringify({
      type: "head",
      protocol_version: 2,
      revision: next.revision,
      manifest_hash: next.manifestHash,
      updated_at: next.updatedAt,
      changed: true,
    }),
  );

  // Pull must happen immediately without waiting for the 15s/120s HTTP polling timer.
  await expect(page.getByText("Hello from WebSocket")).toBeVisible({
    timeout: 5000,
  });
  expect(server.calls.manifestGet).toBe(1);
  expect(server.calls.head).toBe(0);
});

test("gracefully falls back to HTTP /head when WebSocket fails without breaking v2 sync", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  const server = createRealtimeV2MockServer({
    origin: "https://yua.im",
    token: "tok-fallback",
    ownerId: "u-fallback",
    userName: "Fallback User",
  });

  await page.routeWebSocket("wss://yua.im/api/canvas-sync/ws*", (ws) => {
    ws.close({ code: 1006, reason: "gateway unavailable" });
  });

  await server.mount(page);
  await seedOfficialSelected(page, "tok-fallback");

  await page.goto("/");
  await page.evaluate(async () => {
    // @ts-expect-error Vite serves source modules in test browser
    const storage = await import("/src/storage.ts");
    const doc = new File(["initial fallback line"], "fallback.txt", {
      type: "text/plain",
    });
    await storage.saveBoard({
      version: 1,
      id: "root",
      view: { x: 0, y: 0, z: 1 },
      cards: [
        {
          id: "c-fallback",
          kind: "file",
          title: "fallback.txt",
          x: 60,
          y: 60,
          width: 220,
          height: 110,
          text: "",
          blob: doc,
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
  await expect(page.getByText("initial fallback line")).toBeVisible();
  await expect.poll(() => server.getRevision(), { timeout: 8000 }).toBe(1);

  await page.locator('[data-card-id="c-fallback"]').dblclick();
  await page
    .locator('[data-card-id="c-fallback"] textarea.inline-file-textarea')
    .fill("edited during http fallback");
  await page
    .locator(".card-toolbar.file-edit-toolbar")
    .getByRole("button", { name: "完成编辑", exact: true })
    .click();

  await expect.poll(() => server.getRevision(), { timeout: 8000 }).toBe(2);
  expect(server.calls.manifestPutHeaders[0]?.["content-type"]).toBe(
    "application/json",
  );
  expect(pageErrors).toEqual([]);
});

test("/session retries transient 503 with backoff and recovers cleanly", async ({
  page,
}) => {
  const server = createRealtimeV2MockServer({
    origin: "https://yua.im",
    token: "tok-retry",
    ownerId: "u-retry",
    userName: "Retry User",
    failSessionAttempts: 1,
  });
  server.seedSnapshot({
    version: 1,
    id: "root",
    view: { x: 0, y: 0, z: 1 },
    cards: [
      {
        id: "c-retry",
        kind: "text",
        title: "Retry Card",
        x: 80,
        y: 80,
        width: 220,
        height: 120,
        text: "Recovered After 503",
        color: "#ffffff",
        updatedAt: 1000,
      },
    ],
    groups: [],
  });

  await page.routeWebSocket("wss://yua.im/api/canvas-sync/ws*", (ws) => {
    ws.onMessage((raw) => {
      if (typeof raw !== "string") return;
      const msg = JSON.parse(raw);
      if (msg.type === "auth" && msg.token === "tok-retry") {
        ws.send(
          JSON.stringify({
            type: "head",
            protocol_version: 2,
            revision: server.getRevision(),
            manifest_hash: server.getManifestHash(),
            updated_at: server.getUpdatedAt(),
            changed: false,
          }),
        );
      }
    });
  });

  await server.mount(page);
  await seedOfficialSelected(page, "tok-retry");

  await page.goto("/");
  await expect
    .poll(() => server.calls.session, { timeout: 8000 })
    .toBeGreaterThanOrEqual(2);
  expect(
    server.calls.sessionTimestamps[1] - server.calls.sessionTimestamps[0],
  ).toBeGreaterThanOrEqual(450);
  await expect(page.getByText("Recovered After 503")).toBeVisible({
    timeout: 8000,
  });
});
