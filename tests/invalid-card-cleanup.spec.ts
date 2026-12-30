import { test, expect } from "@playwright/test";

test("automatically cleans agent, miniature, and unknown invalid card kinds from IndexedDB on reload (including nested canvases and dangling connections)", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();

  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("yua-canvas", 2);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const seededBoard = {
      version: 1,
      id: "root",
      cards: [
        {
          id: "valid-todo",
          kind: "todo",
          title: "保留待办",
          text: "",
          tasks: [{ id: "t1", text: "有效事项", done: false }],
          x: 60,
          y: 80,
          width: 240,
          height: 160,
          color: "#ffffff",
        },
        {
          id: "old-agent",
          kind: "agent",
          title: "旧 Agent",
          text: "{}",
          x: 340,
          y: 80,
          width: 300,
          height: 240,
          color: "#ffffff",
        },
        {
          id: "old-miniature",
          kind: "miniature",
          title: "旧 3D",
          text: "https://example.com/scene",
          x: 680,
          y: 80,
          width: 300,
          height: 240,
          color: "#ffffff",
        },
        {
          id: "old-minesweeper",
          kind: "minesweeper",
          title: "旧扫雷",
          text: JSON.stringify({
            kind: "minesweeper",
            mines: [],
            flags: [],
            open: [],
          }),
          x: 680,
          y: 340,
          width: 312,
          height: 424,
          color: "#ffffff",
        },
        {
          id: "old-snake",
          kind: "snake",
          title: "旧贪吃蛇",
          text: JSON.stringify({
            kind: "snake",
            body: [103, 102, 101],
            direction: "right",
            food: 20,
            status: "ready",
          }),
          x: 1020,
          y: 80,
          width: 312,
          height: 424,
          color: "#ffffff",
        },
        {
          id: "old-2048",
          kind: "2048",
          title: "旧 2048",
          text: JSON.stringify({
            kind: "2048",
            tiles: [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            score: 0,
          }),
          x: 1020,
          y: 520,
          width: 312,
          height: 424,
          color: "#ffffff",
        },
        {
          id: "unknown-widget",
          kind: "obsolete_future_widget",
          title: "失效组件",
          text: "legacy",
          x: 60,
          y: 300,
          width: 240,
          height: 160,
          color: "#ffffff",
        },
        {
          id: "nested-canvas",
          kind: "canvas",
          title: "子画布",
          text: "",
          x: 340,
          y: 300,
          width: 240,
          height: 160,
          color: "#ffffff",
          canvas: {
            version: 1,
            id: "nested-1",
            cards: [
              {
                id: "nested-valid",
                kind: "todo",
                title: "子画布有效待办",
                text: "",
                tasks: [],
                x: 40,
                y: 40,
                width: 200,
                height: 140,
                color: "#ffffff",
              },
              {
                id: "nested-agent",
                kind: "agent",
                title: "子画布失效 Agent",
                text: "{}",
                x: 280,
                y: 40,
                width: 200,
                height: 140,
                color: "#ffffff",
              },
              {
                id: "nested-snake",
                kind: "snake",
                title: "子画布旧贪吃蛇",
                text: "{}",
                x: 280,
                y: 220,
                width: 200,
                height: 140,
                color: "#ffffff",
              },
              {
                id: "nested-unknown",
                kind: "removed_kind",
                title: "子画布失效组件",
                text: "",
                x: 520,
                y: 40,
                width: 200,
                height: 140,
                color: "#ffffff",
              },
            ],
            groups: [],
            connections: [
              {
                id: "nested-conn-bad",
                from: { card: "nested-valid", side: "e" },
                to: { card: "nested-agent", side: "w" },
              },
            ],
          },
        },
      ],
      groups: [],
      connections: [
        {
          id: "conn-to-agent",
          from: { card: "valid-todo", side: "e" },
          to: { card: "old-agent", side: "w" },
        },
        {
          id: "conn-to-miniature",
          from: { card: "valid-todo", side: "s" },
          to: { card: "old-miniature", side: "n" },
        },
        {
          id: "conn-to-2048",
          from: { card: "valid-todo", side: "e" },
          to: { card: "old-2048", side: "w" },
        },
        {
          id: "conn-valid",
          from: { card: "valid-todo", side: "s" },
          to: { card: "nested-canvas", side: "n" },
        },
      ],
    };

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("boards", "readwrite");
      tx.objectStore("boards").put(seededBoard, "main");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });

  await page.reload();
  await expect(page.locator('.card[data-card-id="valid-todo"]')).toBeVisible();
  await expect(page.locator('.card[data-card-id="nested-canvas"]')).toBeVisible();
  await expect(page.locator(".card")).toHaveCount(2);

  // Confirm cleaned board was persisted back to IndexedDB
  const persisted = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("yua-canvas", 2);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const board = await new Promise<any>((resolve, reject) => {
      const req = db.transaction("boards").objectStore("boards").get("main");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return board;
  });

  expect(persisted.cards.map((c: any) => c.id)).toEqual([
    "valid-todo",
    "nested-canvas",
  ]);
  expect(persisted.connections.map((c: any) => c.id)).toEqual(["conn-valid"]);

  const nested = persisted.cards.find((c: any) => c.id === "nested-canvas").canvas;
  expect(nested.cards.map((c: any) => c.id)).toEqual(["nested-valid"]);
  expect(nested.connections || []).toHaveLength(0);

  // Also verify Relax submenu is gone from canvas context menu
  await page
    .locator(".canvas")
    .click({ button: "right", position: { x: 900, y: 120 } });
  await expect(
    page.getByRole("menuitem", { name: "Relax", exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Also verify pruneInvalidCardKinds directly clears group activeCard referencing removed cards
  const clearedActiveCard = await page.evaluate(async () => {
    const { pruneInvalidCardKinds } = await (window as any).__yuaTest("storage");
    const cleaned = pruneInvalidCardKinds({
      version: 1,
      cards: [
        {
          id: "old-agent",
          kind: "agent",
          title: "Old",
          text: "{}",
          x: 0,
          y: 0,
          color: "#ffffff",
        } as any,
      ],
      groups: [{ id: "g", name: "组", activeCard: "old-agent" }],
    });
    return {
      cardCount: cleaned.cards.length,
      activeCard: cleaned.groups[0].activeCard,
    };
  });
  expect(clearedActiveCard).toEqual({ cardCount: 0, activeCard: undefined });
});

test("importing a JSON backup with removed agent, miniature, and game cards succeeds and drops them cleanly", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();

  await page.getByTestId("import").setInputFiles({
    name: "legacy-with-removed-kinds.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        groups: [],
        cards: [
          {
            id: "keep-todo",
            kind: "todo",
            title: "导入保留任务",
            text: "",
            tasks: [{ id: "t1", text: "保留", done: false }],
            x: 80,
            y: 80,
            color: "#ffffff",
          },
          {
            id: "old-agent",
            kind: "agent",
            title: "旧 Agent",
            text: "{}",
            x: 340,
            y: 80,
            color: "#ffffff",
          },
          {
            id: "old-mini",
            kind: "miniature",
            title: "旧 3D",
            text: "https://example.com/scene",
            x: 600,
            y: 80,
            color: "#ffffff",
          },
          {
            id: "old-minesweeper",
            kind: "minesweeper",
            title: "旧扫雷",
            text: "{}",
            x: 860,
            y: 80,
            color: "#ffffff",
          },
          {
            id: "old-snake",
            kind: "snake",
            title: "旧贪吃蛇",
            text: "{}",
            x: 1120,
            y: 80,
            color: "#ffffff",
          },
          {
            id: "old-2048",
            kind: "2048",
            title: "旧 2048",
            text: "{}",
            x: 1380,
            y: 80,
            color: "#ffffff",
          },
        ],
        connections: [
          {
            id: "drop-conn",
            from: { card: "keep-todo", side: "e" },
            to: { card: "old-agent", side: "w" },
          },
        ],
      }),
    ),
  });

  await page.getByRole("button", { name: "确认替换", exact: true }).click();
  await expect(page.locator(".card")).toHaveCount(1);
  await expect(page.locator('.card[data-card-id="keep-todo"]')).toBeVisible();
  await expect(page.locator(".connection-path:not(.draft)")).toHaveCount(0);
});
