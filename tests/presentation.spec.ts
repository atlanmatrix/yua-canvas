import { test, expect, type Page } from "@playwright/test";
import { openTextEditor } from "./helpers";
const saved = (page: Page) =>
  expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
async function snapshot(page: Page) {
  await saved(page);
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((r, reject) => {
      const q = indexedDB.open("yua-canvas");
      q.onsuccess = () => r(q.result);
      q.onerror = () => reject(q.error);
    });
    return new Promise<any>((r) => {
      const q = db.transaction("boards").objectStore("boards").get("main");
      q.onsuccess = () => r(q.result);
    });
  });
}
async function seed(page: Page, groups: any[] = [], extra: any = {}) {
  await page.goto("/");
  await saved(page);
  await page.getByTestId("import").setInputFiles({
    name: "presentation.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        cards: [
          {
            id: "a",
            kind: "file",
            title: "笔记甲.txt",
            text: "",
            mime: "text/plain",
            editableFile: true,
            blob:
              "data:text/plain;base64," +
              Buffer.from("完整内容甲").toString("base64"),
            x: 100,
            y: 140,
            width: 460,
            height: 342,
            color: "#ffffff",
            displayMode: "medium",
            group: groups.length ? "g" : undefined,
          },
          {
            id: "b",
            kind: "todo",
            title: "待办乙",
            text: "",
            tasks: [{ id: "t", text: "准备资料", done: false }],
            x: 470,
            y: 190,
            width: 240,
            height: 200,
            color: "#ffffff",
            displayMode: "medium",
            group: groups.length ? "g" : undefined,
          },
        ],
        groups,
        ...extra,
      }),
    ),
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  await saved(page);
}
async function cardMenu(page: Page, id = "a") {
  await page
    .locator(`[data-card-id="${id}"]`)
    .dispatchEvent("contextmenu", { clientX: 400, clientY: 240 });
}
async function mode(page: Page, label: string) {
  await page
    .getByRole("menuitemradio", { name: `显示模式：${label}`, exact: true })
    .click();
}
test("component sizes preserve natural dimensions, mask unmounts content, and remarks persist", async ({
  page,
}) => {
  await seed(page);
  const card = page.locator('[data-card-id="a"]');
  await expect(card).toHaveCSS("width", "460px");
  const scaled = await card
    .locator(".component-content")
    .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);
  // Medium text reflows inside the smaller frame at its declared font size.
  expect(scaled).toBe(1);
  await cardMenu(page);
  await mode(page, "小");
  await expect(card.locator(".component-type-icon")).toHaveText("笔记甲.txt");
  await expect(card).toHaveCSS("height", "56px");
  await expect(card.locator(".file-content-thumbnail")).toHaveCount(0);
  await expect(card.locator(".component-type-icon")).toBeVisible();
  await cardMenu(page);
  await mode(page, "大");
  await expect(card).toHaveCSS("width", "918px");
  await expect(card.locator(".component-content")).toHaveCSS(
    "transform",
    "none",
  );
  await cardMenu(page);
  await page.getByRole("menuitem", { name: "备注", exact: true }).click();
  await page
    .getByRole("textbox", { name: "备注内容" })
    .fill("右侧备注\n第二行");
  await page.getByRole("button", { name: "保存备注" }).click();
  await expect(card.getByLabel("备注", { exact: true })).toContainText(
    "第二行",
  );
  await cardMenu(page);
  await page.getByRole("menuitem", { name: "遮罩", exact: true }).click();
  await expect(card.locator(".component-mask")).toBeVisible();
  await expect(
    card.locator(".file-content-thumbnail,.component-remark"),
  ).toHaveCount(0);
  await saved(page);
  await page.reload();
  await expect(card.locator(".component-mask")).toBeVisible();
  await cardMenu(page);
  await page.getByRole("menuitem", { name: "取消遮罩" }).click();
  await expect(card.locator(".file-content-thumbnail")).toContainText(
    "完整内容甲",
  );
  await expect(card.locator(".component-remark")).toContainText("右侧备注");
  const data = await snapshot(page);
  expect(data.cards[0]).toMatchObject({
    displayMode: "large",
    width: 460,
    height: 342,
    remark: "右侧备注\n第二行",
    masked: false,
  });
});
test("migrated groups keep their editable content and positions after navigation", async ({
  page,
}) => {
  await seed(page, [
    {
      id: "g",
      name: "资料组",
      bounds: { x: 60, y: 80, width: 740, height: 460 },
    },
  ]);
  const before = await snapshot(page);
  await page.locator(".card-canvas").click({ position: { x: 20, y: 20 } });
  await page.getByRole("button", { name: "进入子画布 资料组" }).click();
  await expect(page.getByText("完整内容甲", { exact: true })).toBeVisible();
  await page.locator(".card-todo").click({ position: { x: 20, y: 20 } });
  const task = page.getByRole("checkbox", { name: "准备资料" });
  await task.check();
  await saved(page);
  await page.reload();
  await page.locator(".card-todo").click({ position: { x: 20, y: 20 } });
  await expect(task).toBeChecked();
  await task.uncheck();
  const stripSync = (v: any): any =>
    Array.isArray(v)
      ? v.map(stripSync)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.entries(v)
              .filter(([k]) => k !== "sync" && k !== "updatedAt" && k !== "view")
              .map(([k, val]) => [k, stripSync(val)]),
          )
        : v;
  expect(stripSync((await snapshot(page)).cards)).toEqual(
    stripSync(before.cards),
  );
});
test("double-click blank canvas creates an inline file, switches to Markdown toolbar formatting, Escape restores, and edits undo as one action", async ({
  page,
}) => {
  await page.goto("/");
  await saved(page);
  await page.locator(".canvas").dblclick({ position: { x: 240, y: 220 } });
  const card = page.getByTestId("card");
  const toolbar = card.locator(".card-toolbar.file-edit-toolbar");
  const editor = card.getByRole("textbox", { name: "文件内容" });
  await expect(editor).toBeFocused();
  await editor.fill("重点内容");
  await toolbar.getByRole("combobox", { name: "文件类型" }).click();
  await page.getByRole("option", { name: "markdown (.md)", exact: true }).click();
  await toolbar.getByRole("button", { name: "编辑文件", exact: true }).click();
  await editor.selectText();
  await toolbar.getByRole("button", { name: "加粗", exact: true }).click();
  await expect(editor).toHaveValue("**重点内容**");
  await page.keyboard.press("ControlOrMeta+Enter");

  const strong = card.locator(".markdown-file-preview strong");
  await expect(strong).toHaveText("重点内容");
  expect((await snapshot(page)).cards[0].displayMode).toBe("medium");

  await card.dblclick();
  await editor.fill("未保存改写");
  await page.keyboard.press("Escape");
  await expect(strong).toHaveText("重点内容");

  await card.dblclick();
  await editor.fill("已提交改写");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(card.locator(".markdown-file-preview")).toContainText("已提交改写");
  await expect(strong).toHaveCount(0);

  await page.keyboard.press("ControlOrMeta+z");
  await expect(strong).toHaveText("重点内容");
  await saved(page);
  await page.reload();
  await expect(strong).toHaveText("重点内容");
});
test("freehand smooths strokes, stays above cards, undoes per stroke and survives export/import", async ({
  page,
}) => {
  await seed(page);
  await page.getByRole("button", { name: "画笔", exact: true }).click();
  await page.getByLabel("画笔颜色").fill("#2563eb");
  await page.getByLabel("画笔粗细").fill("9");
  const canvas = await page.locator(".canvas").boundingBox();
  await page.mouse.move(canvas!.x + 180, canvas!.y + 200);
  await page.mouse.down();
  await page.mouse.move(canvas!.x + 240, canvas!.y + 260, { steps: 12 });
  await page.mouse.move(canvas!.x + 350, canvas!.y + 200, { steps: 12 });
  await page.mouse.up();
  const paths = page.locator(".paint-layer [data-stroke-id]");
  await expect(paths).toHaveCount(1);
  await expect(paths).toHaveAttribute("stroke", "#2563eb");
  await expect(paths).toHaveAttribute("stroke-width", "9");
  await expect(paths).toHaveAttribute("d", /Q/);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(paths).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(paths).toHaveCount(1);
  const before = await snapshot(page);
  await page.reload();
  await expect(paths).toHaveCount(1);
  expect((await snapshot(page)).strokes).toEqual(before.strokes);
  const json = await page.evaluate(async () => {
    const mod = await (window as any).__yuaTest("storage");
    return mod.exportBoard(await mod.readBoard());
  });
  await page.getByTestId("import").setInputFiles({
    name: "paint.json",
    mimeType: "application/json",
    buffer: Buffer.from(json),
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  await expect(paths).toHaveCount(1);
  expect((await snapshot(page)).strokes).toEqual(before.strokes);
});
test("imports reject malformed presentation and paint data without replacing the board", async ({
  page,
}) => {
  await seed(page);
  const before = await snapshot(page);
  for (const patch of [
    { strokes: [{ id: "s", width: 0, color: "#123456", points: [] }] },
    { cards: [{ ...before.cards[0], displayMode: "gigantic" }] },
    { groups: [{ id: "invalid", name: "invalid", displayMode: "wrong" }] },
    {
      cards: [{ ...before.cards[0], textStyle: { fontFamily: "url(unsafe)" } }],
    },
  ]) {
    await page.getByTestId("import").setInputFiles({
      name: "bad.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ ...before, ...patch })),
    });
    await expect(page.getByRole("button", { name: "确认替换" })).toHaveCount(0);
    expect((await snapshot(page)).cards).toEqual(before.cards);
  }
});
test("every component type offers icon mode and masking; child canvases omit size controls", async ({
  page,
}) => {
  await page.goto("/");
  await saved(page);
  const cards = [
    "image",
    "file",
    "todo",
    "canvas",
    "mermaid",
    "vscode",
    "iterm2",
  ].map((kind, i) => ({
    id: kind,
    kind,
    title: kind,
    text:
      kind === "vscode"
        ? "/Users/alice/project"
        : kind === "iterm2"
          ? "echo hello"
: kind === "mermaid"
              ? "flowchart LR\nA-->B"
              : "内容",
    x: 80 + (i % 5) * 130,
    y: 120 + Math.floor(i / 5) * 180,
    width: 180,
    height: 140,
    color: "#ffffff",
    displayMode: kind === "canvas" ? undefined : "small",
    ...(kind === "image"
      ? {
          blob: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
        }
      : kind === "file"
        ? { blob: "data:text/plain;base64,YWJj", mime: "text/plain" }
        : kind === "todo"
          ? { tasks: [{ id: "t", text: "准备资料", done: false }] }
          : kind === "canvas"
            ? { canvas: { version: 1, cards: [], groups: [] } }
            : {}),
  }));
  await page.getByTestId("import").setInputFiles({
    name: "kinds.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ version: 1, cards, groups: [] })),
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  for (const card of cards) {
    const root = page.locator(`[data-card-id="${card.id}"]`);
    if (card.kind !== "canvas")
      await expect(root.locator(".component-type-icon")).toBeVisible();
    await cardMenu(page, card.id);
    await expect(
      page.getByRole("group", { name: "显示模式", exact: true }),
    ).toHaveCount(card.kind === "canvas" ? 0 : 1);
    await page.getByRole("menuitem", { name: "遮罩", exact: true }).click();
    await expect(root.locator(".component-mask")).toBeVisible();
    await expect(
      root.locator(".component-viewport,.component-type-icon"),
    ).toHaveCount(0);
  }
  await saved(page);
  await page.reload();
  await expect(page.locator(".card>.component-mask")).toHaveCount(7);
});
test("shared boards retain masks, notes, list selection and brush strokes without exposing masked content", async ({
  page,
}) => {
  const text = (id: string, group?: string) => ({
    id,
    kind: "file",
    title: `${id}.txt`,
    text: "",
    mime: "text/plain",
    editableFile: true,
    blob:
      "data:text/plain;base64," +
      Buffer.from(`secret-${id}`).toString("base64"),
    x: 70,
    y: 100,
    width: 300,
    height: 100,
    color: "#ffffff",
    displayMode: "medium",
    group,
  });
  const board = {
    version: 1,
    cards: [
      { ...text("masked"), masked: true, remark: "private-note" },
      { ...text("small"), x: 500, displayMode: "small" },
      text("child", "masked-group"),
      { ...text("first", "list"), masked: true },
      text("second", "list"),
    ],
    groups: [
      {
        id: "masked-group",
        name: "masked group",
        masked: true,
        bounds: { x: 40, y: 300, width: 400, height: 260 },
      },
      {
        id: "list",
        name: "list",
        displayMode: "list",
        activeCard: "second",
        bounds: { x: 520, y: 300, width: 640, height: 360 },
      },
    ],
    strokes: [
      {
        id: "pen",
        color: "#ef4444",
        width: 5,
        points: [
          { x: 60, y: 60 },
          { x: 80, y: 80 },
          { x: 90, y: 60 },
        ],
      },
    ],
  };
  await page.route("**/api/shares/resolve", (route) =>
    route.fulfill({ json: { snapshot: board } }),
  );
  await page.goto("/#/s/" + "b".repeat(64));
  await expect(page.locator(".share-card>.component-mask")).toHaveCount(2);
  for (const secret of [
    "secret-masked",
    "private-note",
    "secret-child",
    "secret-first",
  ])
    await expect(page.locator("body")).not.toContainText(secret);
  await expect(page.locator(".share-card>.component-type-icon")).toHaveCount(1);
  await expect(page.locator(".share-paint [data-stroke-id]")).toHaveCount(1);

  await page.getByRole("button", { name: /进入.*list/ }).click();
  await expect(page.getByText("secret-second", { exact: true })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("secret-first");
});
