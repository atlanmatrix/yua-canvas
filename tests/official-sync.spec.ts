import { test, expect } from "@playwright/test";
import { openSettings } from "./settings-helper.mjs";

const api = "https://yua.im/api/canvas-sync";

test("Official is built in first and starts a PKCE redirect to yua.im", async ({
  page,
}) => {
  let authorizeUrl = "";
  await page.route(api + "/session", (r) =>
    r.fulfill({ json: { data: { user: null } } }),
  );
  await page.route("https://yua.im/canvas-authorize**", (r) => {
    authorizeUrl = r.request().url();
    return r.fulfill({ contentType: "text/html", body: "<p>authorize</p>" });
  });
  await page.goto("/");
  await openSettings(page);
  await page.getByRole("button", { name: "云同步与分享", exact: true }).click();
  const list = page.getByRole("menu", { name: "同步服务器", exact: true });
  await expect(list.getByRole("menuitem").first()).toHaveText("Official");
  await list.getByRole("menuitem", { name: "Official", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "云同步与分享", exact: true });
  await expect(panel.getByRole("heading")).toHaveText("Official");
  await expect(panel.getByRole("button", { name: "Github" })).toHaveCount(0);
  const login = panel.getByRole("button", { name: "使用 Yua 账号登录" });
  await expect(login).toBeEnabled();
  await login.click();
  await page.waitForURL("https://yua.im/canvas-authorize**");
  const url = new URL(authorizeUrl);
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  expect(url.searchParams.get("code_challenge")).toMatch(/^[\w-]{43}$/);
  expect(url.searchParams.get("state")).toBeTruthy();
  expect(new URL(url.searchParams.get("callback")!).search).toBe("");
});

test("returning from yua.im exchanges the code, stores the token, and syncs", async ({
  page,
}) => {
  let exchanged: any = null,
    committed: any = null,
    logouts = 0;
  await page.route(api + "/**", async (r) => {
    const req = r.request(),
      path = new URL(req.url()).pathname.replace("/api/canvas-sync", "");
    if (path === "/token") {
      exchanged = req.postDataJSON();
      return r.fulfill({
        json: {
          data: {
            token: "yua_canvas_test",
            expires_at: "2027-01-01T00:00:00Z",
            user: { owner_id: "u1", name: "Yua user" },
          },
        },
      });
    }
    const auth = req.headers()["authorization"];
    if (path === "/session")
      return r.fulfill({
        json: {
          data: {
            user:
              auth === "Bearer yua_canvas_test"
                ? { owner_id: "u1", name: "Yua user" }
                : null,
          },
        },
      });
    if (auth !== "Bearer yua_canvas_test")
      return r.fulfill({
        status: 401,
        json: { error: { code: "UNAUTHORIZED", message: "未登录" } },
      });
    if (path === "/logout") {
      logouts++;
      return r.fulfill({ json: { data: { ok: true } } });
    }
    if (path === "/canvas" && req.method() === "GET")
      return r.fulfill({ json: { data: { revision: 0, snapshot: null } } });
    if (path === "/canvas" && req.method() === "PUT") {
      committed = req.postDataJSON();
      return r.fulfill({ json: { data: { revision: 1 } } });
    }
    return r.fulfill({ status: 404, json: { error: { message: "missing" } } });
  });
  await page.goto("/");
  // Simulate the state saved by beginOfficialLogin before leaving the page.
  const callback = await page.evaluate(() => {
    const callback = location.origin + location.pathname;
    sessionStorage.setItem(
      "yua-official-login",
      JSON.stringify({ verifier: "v".repeat(64), state: "s1", callback }),
    );
    return callback;
  });
  await page.goto("/?yua_code=yua_canvas_code_x&yua_state=s1#keep");
  const panel = page.getByRole("dialog", { name: "云同步与分享", exact: true });
  await expect(panel.locator(".cloud-account-name")).toHaveText("Yua user");
  expect(exchanged).toEqual({
    code: "yua_canvas_code_x",
    code_verifier: "v".repeat(64),
    callback_url: callback,
  });
  const params = new URL(page.url()).searchParams;
  expect(params.has("yua_code") || params.has("yua_state")).toBe(false);
  expect(new URL(page.url()).hash).toBe("#keep");
  expect(
    await page.evaluate(() =>
      localStorage.getItem("yua-cloud-token:https://yua.im"),
    ),
  ).toBe("yua_canvas_test");
  await expect(panel.getByRole("combobox", { name: "分享有效期" })).toHaveCount(
    0,
  );
  await panel.getByRole("button", { name: "手动上传", exact: true }).click();
  await expect.poll(() => committed?.baseRevision).toBe(0);
  expect(committed.snapshot.version).toBe(1);
  await panel.getByRole("button", { name: "退出登录" }).click();
  await page
    .getByRole("alertdialog", { name: "确认退出登录？" })
    .getByRole("button", { name: "退出登录", exact: true })
    .click();
  await expect(
    panel.getByRole("button", { name: "使用 Yua 账号登录" }),
  ).toBeVisible();
  expect(logouts).toBe(1);
  expect(
    await page.evaluate(() =>
      localStorage.getItem("yua-cloud-token:https://yua.im"),
    ),
  ).toBeNull();
});

test("a callback with a mismatched state is rejected without exchanging", async ({
  page,
}) => {
  let exchanges = 0;
  await page.route(api + "/**", (r) => {
    if (r.request().url().endsWith("/token")) exchanges++;
    return r.fulfill({ json: { data: { user: null } } });
  });
  await page.goto("/");
  await page.evaluate(() =>
    sessionStorage.setItem(
      "yua-official-login",
      JSON.stringify({
        verifier: "v".repeat(64),
        state: "good",
        callback: "x",
      }),
    ),
  );
  await page.goto("/?yua_code=c&yua_state=evil");
  const panel = page.getByRole("dialog", { name: "云同步与分享", exact: true });
  await expect(panel.getByText("登录状态已失效，请重新登录")).toBeVisible();
  expect(exchanges).toBe(0);
});

test("Official panel shows avatar, email, sync timestamps, and Yua data page link", async ({
  page,
}) => {
  const syncedAt = "2026-12-09T09:15:00Z";
  await page.route("https://yua.im/api/profile/avatars/u1.png", (r) =>
    r.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36"><circle cx="18" cy="18" r="16" fill="#0f766e"/></svg>',
    }),
  );
  await page.route(api + "/**", (r) => {
    const req = r.request();
    const path = new URL(req.url()).pathname.replace("/api/canvas-sync", "");
    if (path === "/session") {
      return r.fulfill({
        json: {
          data: {
            user: {
              owner_id: "u1",
              name: "Alice Lin",
              email: "alice@yua.im",
              avatar_url: "/api/profile/avatars/u1.png",
              role: "member",
            },
            workspace: {
              revision: 4,
              updated_at: syncedAt,
            },
            data_url: "/connected-services/canvas",
          },
        },
      });
    }
    if (path === "/canvas") {
      return r.fulfill({
        json: {
          data: {
            revision: 4,
            updated_at: syncedAt,
            snapshot: {
              version: 1,
              id: "root",
              view: { x: 0, y: 0, z: 1 },
              cards: [],
              groups: [],
            },
          },
        },
      });
    }
    return r.fulfill({ status: 404, json: { error: { message: "missing" } } });
  });

  await page.addInitScript((ts) => {
    localStorage.setItem("yua-cloud-token:https://yua.im", "tok-meta");
    localStorage.setItem(
      "yua-cloud-baseline:official",
      JSON.stringify({
        owner: "u1",
        revision: 4,
        fingerprint: "fp-4",
        syncedAt: ts,
      }),
    );
  }, syncedAt);

  await page.goto("/");
  await openSettings(page);
  await page.getByRole("button", { name: "云同步与分享", exact: true }).click();
  await page
    .getByRole("menu", { name: "同步服务器", exact: true })
    .getByRole("menuitem", { name: "Official", exact: true })
    .click();

  const panel = page.getByRole("dialog", { name: "云同步与分享", exact: true });
  await expect(panel.locator(".cloud-account-name")).toHaveText("Alice Lin");
  await expect(panel.locator(".cloud-account-email")).toHaveText("alice@yua.im");
  const avatar = panel.locator("img.cloud-avatar");
  await expect(avatar).toHaveAttribute(
    "src",
    "https://yua.im/api/profile/avatars/u1.png",
  );
  await expect
    .poll(() => avatar.evaluate((img: HTMLImageElement) => img.naturalWidth > 0))
    .toBe(true);
  await expect(panel.locator(".cloud-sync-meta")).toContainText("最近同步");
  await expect(panel.locator(".cloud-sync-meta")).toContainText("r4");
  const link = panel.getByRole("link", { name: "在 Yua 查看画布数据" });
  await expect(link).toHaveAttribute("href", "https://yua.im/connected-services/canvas");
  await expect(link).toHaveAttribute("target", "_blank");
});

test("Official auto-sync sends baseRevision for server 3-way auto-merge and applies merged snapshot", async ({
  page,
}) => {
  const baseBoard = {
    version: 1 as const,
    id: "root",
    view: { x: 0, y: 0, z: 1 },
    sync: { schema: 2 as const, updatedAt: 1000, clientId: "dev-a" },
    cards: [
      {
        id: "c-base",
        kind: "text" as const,
        title: "",
        x: 40,
        y: 40,
        width: 240,
        height: 120,
        text: "共享基础卡片",
        color: "#ffffff",
        updatedAt: 1000,
      },
    ],
    groups: [],
  };
  const localBoard = {
    ...baseBoard,
    sync: { schema: 2 as const, updatedAt: 2000, clientId: "dev-a" },
    cards: [
      ...baseBoard.cards,
      {
        id: "c-local",
        kind: "text" as const,
        title: "",
        x: 320,
        y: 40,
        width: 240,
        height: 120,
        text: "离线实例 A 新增",
        color: "#ffffff",
        updatedAt: 2000,
      },
    ],
  };
  const mergedSnapshot = {
    version: 1,
    id: "root",
    view: { x: 0, y: 0, z: 1 },
    sync: { schema: 2, updatedAt: 3000 },
    cards: [
      ...localBoard.cards,
      {
        id: "c-remote",
        kind: "text",
        title: "",
        x: 620,
        y: 40,
        width: 240,
        height: 120,
        text: "离线实例 B 新增",
        color: "#ffffff",
        updatedAt: 2500,
      },
    ],
    groups: [],
  };

  let putPayload: any = null;
  await page.route(api + "/**", async (r) => {
    const req = r.request();
    const path = new URL(req.url()).pathname.replace("/api/canvas-sync", "");
    if (path === "/session") {
      return r.fulfill({
        json: {
          data: {
            user: { owner_id: "u1", name: "Merge User" },
            workspace: { revision: 2, updated_at: "2026-12-09T10:00:00Z" },
            data_url: "/connected-services/canvas",
          },
        },
      });
    }
    if (path === "/canvas" && req.method() === "GET") {
      return r.fulfill({
        json: {
          data: {
            revision: 2,
            updated_at: "2026-12-09T10:00:00Z",
            snapshot: {
              ...baseBoard,
              cards: [baseBoard.cards[0], mergedSnapshot.cards[2]],
            },
          },
        },
      });
    }
    if (path === "/canvas" && req.method() === "PUT") {
      putPayload = req.postDataJSON();
      return r.fulfill({
        json: {
          data: {
            revision: 3,
            updated_at: "2026-12-09T10:05:00Z",
            merged: true,
            snapshot: mergedSnapshot,
            merge_summary: {
              auto_merged_count: 1,
              base_revision: 1,
              remote_revision: 2,
            },
          },
        },
      });
    }
    if (path.startsWith("/assets/") && req.method() === "PUT") {
      return r.fulfill({ json: { data: { ok: true } } });
    }
    return r.fulfill({ status: 404, json: { error: { message: "missing" } } });
  });

  await page.goto("/");
  await page.evaluate(async (b) => {
    const mod = await import("/src/storage.ts");
    await mod.saveBoard(b as any);
    localStorage.setItem("yua-cloud-token:https://yua.im", "tok-merge");
    localStorage.setItem(
      "yua-cloud-baseline:official",
      JSON.stringify({
        owner: "u1",
        revision: 1,
        fingerprint: "stale-base-fp",
        syncedAt: "2026-12-09T09:00:00Z",
      }),
    );
  }, localBoard);

  await page.reload();
  await openSettings(page);
  await page.getByRole("button", { name: "云同步与分享", exact: true }).click();
  await page
    .getByRole("menu", { name: "同步服务器", exact: true })
    .getByRole("menuitem", { name: "Official", exact: true })
    .click();
  const panel = page.getByRole("dialog", { name: "云同步与分享", exact: true });
  await expect(panel.locator(".cloud-account-name")).toHaveText("Merge User");
  await panel.getByRole("switch", { name: "自动同步", exact: true }).click();

  await expect.poll(() => putPayload?.baseRevision).toBe(1);
  await expect(panel.getByRole("status")).toContainText("已自动合并云端更改 (r3)");
  await expect(panel.locator(".cloud-sync-meta")).toContainText("r3");
  await expect(panel.locator(".cloud-conflict")).toHaveCount(0);
  await panel.getByRole("button", { name: "关闭云同步" }).click();
  await expect(page.getByText("离线实例 B 新增")).toBeVisible();
  await expect(page.getByText("离线实例 A 新增")).toBeVisible();
});

test("unmergeable 409 opens split-screen ConflictResolver for root and nested sub-canvas items", async ({
  page,
}) => {
  const baseBoard = {
    version: 1 as const,
    id: "root",
    view: { x: 0, y: 0, z: 1 },
    cards: [
      {
        id: "c1",
        kind: "text" as const,
        title: "主画布冲突卡片",
        x: 60,
        y: 60,
        width: 240,
        height: 120,
        text: "初始正文",
        color: "#ffffff",
        updatedAt: 1000,
      },
      {
        id: "sub1",
        kind: "canvas" as const,
        title: "项目子画布",
        text: "",
        x: 360,
        y: 60,
        width: 260,
        height: 160,
        color: "#ffffff",
        updatedAt: 1000,
        canvas: {
          version: 1 as const,
          id: "sub-board-1",
          view: { x: 0, y: 0, z: 1 },
          cards: [
            {
              id: "c2",
              kind: "text" as const,
              title: "子画布冲突卡片",
              x: 40,
              y: 40,
              width: 220,
              height: 110,
              text: "子画布初始",
              color: "#ffffff",
              updatedAt: 1000,
            },
          ],
          groups: [],
        },
      },
    ],
    groups: [],
  };
  const localBoard = structuredClone(baseBoard);
  localBoard.cards[0].text = "本地版本正文";
  localBoard.cards[0].updatedAt = 2100;
  localBoard.cards[1].canvas!.cards[0].text = "子画布本地修改";
  localBoard.cards[1].canvas!.cards[0].updatedAt = 2100;

  const remoteBoard = structuredClone(baseBoard);
  remoteBoard.cards[0].text = "云端版本正文";
  remoteBoard.cards[0].updatedAt = 2200;
  remoteBoard.cards[1].canvas!.cards[0].text = "子画布云端修改";
  remoteBoard.cards[1].canvas!.cards[0].updatedAt = 2200;

  const commits: any[] = [],
    assets = new Map<string, string>();
  await page.route(api + "/**", async (r) => {
    const req = r.request();
    const path = new URL(req.url()).pathname.replace("/api/canvas-sync", "");
    if (path === "/session") {
      return r.fulfill({
        json: {
          data: {
            user: { owner_id: "u1", name: "Conflict User" },
            workspace: { revision: 2, updated_at: "2026-12-09T09:30:00Z" },
            data_url: "/connected-services/canvas",
          },
        },
      });
    }
    if (path === "/canvas" && req.method() === "GET") {
      return r.fulfill({
        json: {
          data: {
            revision: 2,
            updated_at: "2026-12-09T09:30:00Z",
            snapshot: remoteBoard,
          },
        },
      });
    }
    if (path === "/canvas" && req.method() === "PUT") {
      const payload = req.postDataJSON();
      commits.push(payload);
      if (commits.length === 1) {
        return r.fulfill({
          status: 409,
          json: {
            error: {
              code: "CANVAS_REVISION_CONFLICT",
              message: "Another device made conflicting changes.",
              details: {
                reason: "merge_conflicts",
                base_revision: 1,
                remote_revision: 2,
                remote_updated_at: "2026-12-09T09:30:00Z",
                base_snapshot: baseBoard,
                remote_snapshot: remoteBoard,
                merged_snapshot: localBoard,
                auto_merged_count: 1,
                conflicts: [
                  {
                    id: "card::c1",
                    entity_type: "card",
                    entity_id: "c1",
                    entity_title: "主画布冲突卡片",
                    entity_kind: "text",
                    board_path: [],
                    board_path_names: [],
                    conflict_type: "modify_modify",
                    fields: ["text"],
                    summary: "本地与云端均修改了同一内容",
                    local_value: localBoard.cards[0],
                    remote_value: remoteBoard.cards[0],
                    base_value: baseBoard.cards[0],
                  },
                  {
                    id: "card:sub1:c2",
                    entity_type: "card",
                    entity_id: "c2",
                    entity_title: "子画布冲突卡片",
                    entity_kind: "text",
                    board_path: ["sub1"],
                    board_path_names: ["项目子画布"],
                    conflict_type: "modify_modify",
                    fields: ["text"],
                    summary: "本地与云端均修改了同一内容",
                    local_value: localBoard.cards[1].canvas!.cards[0],
                    remote_value: remoteBoard.cards[1].canvas!.cards[0],
                    base_value: baseBoard.cards[1].canvas!.cards[0],
                  },
                ],
              },
            },
          },
        });
      }
      return r.fulfill({
        json: {
          data: {
            revision: 3,
            updated_at: "2026-12-09T09:40:00Z",
            merged: false,
          },
        },
      });
    }
    if (path.startsWith("/assets/") && req.method() === "PUT") {
      assets.set(
        path.slice("/assets/".length),
        req.postDataBuffer()?.toString("utf8") || "",
      );
      return r.fulfill({ json: { data: { ok: true } } });
    }
    if (path.startsWith("/assets/") && req.method() === "GET") {
      const id = path.slice("/assets/".length);
      if (assets.has(id))
        return r.fulfill({
          body: Buffer.from(assets.get(id)!),
          contentType: "application/octet-stream",
        });
    }
    return r.fulfill({ status: 404, json: { error: { message: "missing" } } });
  });

  await page.goto("/");
  await page.evaluate(async (b) => {
    const mod = await import("/src/storage.ts");
    await mod.saveBoard(b as any);
    localStorage.setItem("yua-cloud-token:https://yua.im", "tok-conflict");
    localStorage.setItem(
      "yua-cloud-baseline:official",
      JSON.stringify({
        owner: "u1",
        revision: 1,
        fingerprint: "stale-base-fp",
        syncedAt: "2026-12-09T09:00:00Z",
      }),
    );
  }, localBoard);

  await page.reload();
  await openSettings(page);
  await page.getByRole("button", { name: "云同步与分享", exact: true }).click();
  await page
    .getByRole("menu", { name: "同步服务器", exact: true })
    .getByRole("menuitem", { name: "Official", exact: true })
    .click();

  const panel = page.getByRole("dialog", { name: "云同步与分享", exact: true });
  await expect(panel.locator(".cloud-account-name")).toHaveText("Conflict User");
  await panel.getByRole("switch", { name: "自动同步", exact: true }).click();

  await expect.poll(() => commits.length).toBe(1);
  await expect(panel.locator(".cloud-conflict")).toContainText("检测到 2 处无法自动合并的冲突");
  await panel.getByRole("button", { name: "分屏对比处理冲突" }).click();

  const resolver = page.getByRole("dialog", { name: "画布冲突对比与解决" });
  await expect(resolver).toBeVisible();
  await expect(resolver.locator(".conflict-progress-pill")).toHaveText("已解决 0/2");
  await expect(resolver.locator(".conflict-auto-pill")).toHaveText("已自动合并 1 处");
  await expect(resolver.locator(".conflict-list .conflict-item")).toHaveCount(2);

  await resolver.getByRole("button", { name: "采用本地", exact: true }).click();
  await expect(resolver.locator(".conflict-progress-pill")).toHaveText("已解决 1/2");

  await resolver
    .locator(".conflict-list .conflict-item", { hasText: "子画布冲突卡片" })
    .click();
  await expect(
    resolver.getByRole("navigation", { name: "子画布层级" }),
  ).toContainText("项目子画布");
  await expect(resolver.locator(".conflict-pane")).toHaveCount(2);

  await resolver.getByRole("button", { name: "保留两份", exact: true }).click();
  await expect(resolver.locator(".conflict-progress-pill")).toHaveText("已解决 2/2");

  await resolver
    .getByRole("button", { name: "应用解决结果并同步", exact: true })
    .click();
  await expect.poll(() => commits.length).toBe(2);
  await expect(resolver).not.toBeVisible();
  await expect(panel.locator(".cloud-conflict")).toHaveCount(0);

  const committed = commits[1];
  const textOf = (c: any) =>
    c?.archiveFile ? assets.get(c.archiveFile) : c?.text;
  expect(committed.baseRevision).toBe(2);
  expect(textOf(committed.snapshot.cards.find((c: any) => c.id === "c1"))).toBe(
    "本地版本正文",
  );
  const resolvedSub = committed.snapshot.cards.find(
    (c: any) => c.id === "sub1",
  )?.canvas;
  expect(resolvedSub.cards.map((c: any) => textOf(c)).sort()).toEqual([
    "子画布云端修改",
    "子画布本地修改",
  ]);
});

