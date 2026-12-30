import { expect, test, type Page } from "@playwright/test";
import { openTextEditor } from "./helpers";
const note = (id: string, x: number, y: number) => ({
  id,
  x,
  y,
  kind: "text",
  title: "",
  text: id,
  width: 160,
  height: 90,
  color: "#ffffff",
});
const canvas = (id: string, x: number, cards: unknown[] = []) => ({
  ...note(id, x, 120),
  kind: "canvas",
  title: id,
  height: 160,
  canvas: { version: 1, groups: [], cards },
});
const item = (page: Page, id: string) => page.locator(`[data-card-id="${id}"]`);
async function load(
  page: Page,
  cards: unknown[],
  groups: unknown[] = [],
  connections: unknown[] = [],
) {
  await page.goto("/");
  await page.getByTestId("import").setInputFiles({
    name: "sample.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ version: 1, cards, groups, connections }),
    ),
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  await page.getByRole("button", { name: "关闭提示" }).click();
}
test("text preserves preview width and formats only selected characters across reload", async ({
  page,
}) => {
  await page.goto("/");
  await openTextEditor(page);
  const editor = page.getByRole("textbox", { name: "文件内容" });
  const card = page.locator(".card-file");
  const toolbar = card.locator(".card-toolbar.file-edit-toolbar");
  const width = (await card.boundingBox())!.width;
  await toolbar.getByRole("combobox", { name: "文件类型" }).click();
  await page.getByRole("option", { name: "markdown (.md)", exact: true }).click();
  await toolbar.getByRole("button", { name: "编辑文件", exact: true }).click();
  await editor.fill("abcdef");
  await editor.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 3));
  await toolbar.getByRole("button", { name: "加粗", exact: true }).click();
  await expect(editor).toHaveValue("**abc**def");
  await editor.evaluate((el: HTMLTextAreaElement) => {
    const end = el.value.length;
    el.setSelectionRange(end, end);
  });
  for (let i = 0; i < 18; i++) await editor.press("Enter");
  expect((await card.boundingBox())!.width).toBeCloseTo(width);
  await card.hover();
  await expect(card.locator('[aria-label="更多组件操作"]')).toHaveCount(0);
  await editor.press("Control+Enter");
  const strong = card.locator(".markdown-file-preview strong");
  await expect(strong).toHaveText("abc");
  await expect(card.locator(".markdown-file-preview p")).toContainText("def");
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await page.reload();
  await expect(strong).toHaveText("abc");
  await expect(card.locator(".markdown-file-preview p")).toContainText("def");
});
test("todo input accommodates its line and hides hover controls until editing finishes", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "添加任务", exact: true }).click();
  const input = page.getByRole("textbox", { name: "任务内容 1" });
  await input.fill("新的待办项目");
  const metrics = await input.evaluate((el) => ({
    height: el.clientHeight,
    line: parseFloat(getComputedStyle(el).lineHeight),
    left: parseFloat(getComputedStyle(el).paddingLeft),
  }));
  expect(metrics.height).toBeGreaterThan(metrics.line);
  expect(metrics.left).toBeGreaterThan(2);
  await input.hover();
  await expect(page.locator(".card-toolbar")).toBeHidden();
  await input.press("Control+Enter");
  await expect(page.getByText("新的待办项目", { exact: true })).toBeVisible();
});
test("moving a nested canvas into another preserves its subtree and is undoable", async ({
  page,
}) => {
  await load(page, [
    canvas("source", 80, [note("inside", 32, 32)]),
    canvas("destination", 520),
  ]);
  await item(page, "source").click({ position: { x: 20, y: 20 } });
  const a = (await page
      .getByRole("button", { name: "进入子画布 source" })
      .boundingBox())!,
    b = (await item(page, "destination").boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
  await expect(item(page, "destination")).toHaveAttribute(
    "data-drop-target",
    "true",
  );
  await page.mouse.up();
  await expect(page.locator(".card-canvas")).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect(page.locator(".card-canvas")).toHaveCount(2);
  await page.keyboard.press("Control+Shift+z");
  await item(page, "destination").click({ position: { x: 20, y: 20 } });
  await page.getByRole("button", { name: "进入子画布 destination" }).click();
  await item(page, "source").click({ position: { x: 20, y: 20 } });
  await page.getByRole("button", { name: "进入子画布 source" }).click();
  await expect(item(page, "inside")).toBeVisible();
});
test("legacy groups become nested canvases and preserve local and crossing connections", async ({
  page,
}) => {
  await load(
    page,
    [
      { ...note("a", 110, 120), group: "inner" },
      { ...note("b", 240, 120), group: "inner" },
      note("outside", 700, 120),
    ],
    [
      {
        id: "outer",
        name: "父组",
        bounds: { x: 20, y: 20, width: 600, height: 480 },
      },
      {
        id: "inner",
        name: "子组",
        parent: "outer",
        bounds: { x: 60, y: 90, width: 490, height: 260 },
      },
    ],
    [
      {
        id: "local",
        from: { card: "a", side: "e" },
        to: { card: "b", side: "w" },
      },
      {
        id: "crossing",
        from: { card: "a", side: "n" },
        to: { card: "outside", side: "w" },
      },
    ],
  );
  await expect(page.locator(".group-boundary")).toHaveCount(0);
  await expect(page.locator(".connection-path")).toHaveCount(1);
  await page.locator(".card-canvas").click({ position: { x: 20, y: 20 } });
  await page.getByRole("button", { name: "进入子画布 父组" }).click();
  await page.locator(".card-canvas").click({ position: { x: 20, y: 20 } });
  await page.getByRole("button", { name: "进入子画布 子组" }).click();
  await expect(item(page, "a")).toBeVisible();
  await expect(page.locator(".connection-path")).toHaveCount(1);
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await page.reload();
  await expect(item(page, "b")).toBeVisible();
});
test("keyboard paste anchors to pointer, then centers the copied bounds outside canvas", { tag: "@clipboard" }, async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await load(page, [note("sample", 50, 50)]);
  await item(page, "sample").click();
  await page.keyboard.press("ControlOrMeta+c");
  await expect(page.getByRole("status")).toContainText("已复制");
  await page.mouse.move(640, 280);
  await page.keyboard.press("ControlOrMeta+v");
  await expect(page.locator(".card")).toHaveCount(2);
  let rect = (await page.locator(".card.selected").boundingBox())!;
  expect(rect.x).toBeCloseTo(640, 0);
  expect(rect.y).toBeCloseTo(280, 0);
  await page.getByRole("button", { name: "放大", exact: true }).hover();
  await page.keyboard.press("ControlOrMeta+v");
  await expect(page.locator(".card")).toHaveCount(3);
  rect = (await page.locator(".card.selected").boundingBox())!;
  const area = (await page.locator(".canvas").boundingBox())!;
  expect(rect.x + rect.width / 2).toBeCloseTo(area.x + area.width / 2, 0);
  expect(rect.y + rect.height / 2).toBeCloseTo(area.y + area.height / 2, 0);
});

test("opening legacy IndexedDB data atomically migrates saved navigation and keeps IDs stable on the next load", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "添加任务", exact: true }).waitFor();
  await page.evaluate(
    async (data) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const r = indexedDB.open("yua-canvas");
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      const tx = db.transaction("boards", "readwrite");
      tx.objectStore("boards").put(data, "main");
      tx.objectStore("boards").put(
        { path: ["old-child"], views: { existing: { x: 45, y: 32, z: 1.2 } } },
        "navigation",
      );
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    },
    {
      version: 1,
      groups: [{ id: "folder", name: "历史资料" }],
      cards: [
        {
          ...canvas("old-child", 25, [note("original", 32, 32)]),
          group: "folder",
          canvas: {
            version: 1,
            id: "existing",
            groups: [],
            cards: [note("original", 32, 32)],
          },
        },
      ],
    },
  );
  await page.goto("/?canvas=old-child");
  await expect(item(page, "original")).toBeVisible();
  await expect(page).toHaveURL(/canvas=folder(?:%2F|\/)old-child/);
  await page.reload();
  await expect(item(page, "original")).toBeVisible();
  await page.getByRole("button", { name: "返回父画布" }).click();
  await expect(item(page, "old-child")).toBeVisible();
});

test("moving a selection together preserves spacing, remaps conflicting IDs and reconnects external links", async ({
  page,
}) => {
  const edge = (id: string, a: string, b: string) => ({
    id,
    from: { card: a, side: "e" },
    to: { card: b, side: "w" },
  });
  await load(
    page,
    [
      note("a", 40, 100),
      note("b", 250, 120),
      canvas("target", 520, [{ ...note("a", 20, 20), text: "existing" }]),
      note("outside", 820, 100),
    ],
    [],
    [edge("local", "a", "b"), edge("external", "b", "outside")],
  );
  await item(page, "a").click({ position: { x: 24, y: 24 } });
  await item(page, "b").click({
    modifiers: ["Shift"],
    position: { x: 24, y: 24 },
  });
  const source = (await item(page, "a").boundingBox())!;
  const target = (await item(page, "target").boundingBox())!;
  await page.mouse.move(source.x + 24, source.y + 24);
  await page.mouse.down();
  await page.mouse.move(
    target.x + target.width / 2,
    target.y + target.height / 2,
    { steps: 12 },
  );
  await page.mouse.up();
  await expect(page.locator(".card")).toHaveCount(2);
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  const info = await page.evaluate(async () => {
    const board = (await (window as any).__yuaTest("storage")).readBoard();
    const b = await board;
    const textOf = async (c: any) =>
      c?.blob ? await c.blob.text() : String(c?.text || "");
    const child = b!.cards.find((c) => c.id === "target")!.canvas!;
    const a = (
      await Promise.all(
        child.cards.map(async (c) => ((await textOf(c)) === "a" ? c : null)),
      )
    ).find(Boolean)!;
    const second = (
      await Promise.all(
        child.cards.map(async (c) => ((await textOf(c)) === "b" ? c : null)),
      )
    ).find(Boolean)!;
    const existing = child.cards.find((c) => c.id === "a");
    return {
      connections: b!.connections,
      aId: a.id,
      aX: a.x,
      aY: a.y,
      bId: second.id,
      bX: second.x,
      bY: second.y,
      existingText: existing ? await textOf(existing) : undefined,
      childConnections: child.connections,
    };
  });
  expect(info.connections).toMatchObject([
    { id: "external", from: { card: "target" }, to: { card: "outside" } },
  ]);
  expect(info.aId).not.toBe("a");
  expect(info.existingText).toBe("existing");
  expect(info.bX - info.aX).toBeCloseTo(210);
  expect(info.bY - info.aY).toBeCloseTo(20);
  expect(info.childConnections).toMatchObject([
    { id: "local", from: { card: info.aId }, to: { card: info.bId } },
  ]);
});
