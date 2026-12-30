import { test, expect, type Page } from "@playwright/test";
import { openTextEditor } from "./helpers";
const content = (page: Page) =>
  page.getByRole("textbox", { name: "文件内容", exact: true });
const saved = (page: Page) =>
  expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
async function setup(page: Page) {
  await page.goto("/");
  await page.getByTestId("import").setInputFiles({
    name: "text.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        groups: [],
        cards: [
          {
            id: "t",
            kind: "text",
            title: "旧名称",
            text: "原来的内容",
            color: "#fef9c3",
            x: 80,
            y: 130,
            width: 300,
            height: 140,
            textMode: "wrap",
          },
          {
            id: "other",
            kind: "text",
            title: "",
            text: "其他元素",
            color: "#ffffff",
            x: 880,
            y: 130,
            width: 200,
            height: 140,
          },
        ],
        connections: [
          {
            id: "c",
            from: { card: "t", side: "e" },
            to: { card: "other", side: "w" },
          },
        ],
      }),
    ),
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  await page.getByRole("button", { name: "关闭提示" }).click();
}
const card = (page: Page) => page.locator('[data-card-id="t"]');
async function snapshot(page: Page) {
  return page.evaluate(async () => {
    const { exportBoard, readBoard } = await (window as any).__yuaTest("storage");
    return JSON.parse(await exportBoard((await readBoard())!));
  });
}

test("double-click edits .txt files inline, keeps native text interactions and saves without leaving the editor", { tag: "@clipboard" }, async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await setup(page);
  await card(page).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(content(page)).toHaveCount(0);
  await card(page).dblclick();
  const input = content(page);
  await expect(input).toBeFocused();
  await input.evaluate((el) =>
    el.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        isComposing: true,
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  await expect(input).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(card(page).locator("textarea")).toHaveCount(1);
  const before = await card(page).evaluate((el) => ({
    x: (el as HTMLElement).style.left,
    y: (el as HTMLElement).style.top,
  }));
  const a = (await card(page).boundingBox())!,
    b = (await input.boundingBox())!;
  expect(Math.abs(a.x - b.x)).toBeLessThan(4);
  expect(Math.abs(a.width - b.width)).toBeLessThan(4);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("n v h");
  await page.keyboard.press("Enter");
  await page.evaluate(() => navigator.clipboard.writeText("第二行内容"));
  await page.keyboard.press("ControlOrMeta+v");
  await expect(input).toHaveValue("n v h\n第二行内容");
  await expect(page.getByTestId("card")).toHaveCount(2);
  await page.keyboard.press("ArrowLeft");
  expect(
    await card(page).evaluate((el) => ({
      x: (el as HTMLElement).style.left,
      y: (el as HTMLElement).style.top,
    })),
  ).toEqual(before);
  // Selecting with the pointer must not drag the canvas or finish the edit.
  await input.selectText();
  await page.keyboard.insertText(
    Array.from({ length: 12 }, (_, i) => `第 ${i + 1} 行`).join("\n"),
  );
  await expect(input).toBeFocused();
  expect(
    await input.evaluate((el: HTMLTextAreaElement) => el.scrollHeight > el.clientHeight),
  ).toBe(true);
  await saved(page);
  const snap = await snapshot(page);
  const encoded = snap.cards.find((c: any) => c.id === "t").blob.split(",")[1];
  expect(Buffer.from(encoded, "base64").toString("utf8")).toContain("第 12 行");
  await expect(input).toBeVisible();
  await page.reload();
  await expect(card(page).locator(".file-content-thumbnail")).toContainText(
    "第 12 行",
  );
  await expect(page.locator(".sidebar")).toHaveCount(0);
});

test("one edit is one undo step and Escape restores content, dimensions, colors and connections", async ({
  page,
}) => {
  await setup(page);
  await saved(page);
  const original = await snapshot(page);
  await card(page).dblclick();
  await content(page).fill("第一次修改");
  await content(page).fill(
    Array.from({ length: 18 }, () => "最终修改").join("\n"),
  );
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(content(page)).toHaveCount(0);
  await saved(page);
  const edited = await snapshot(page);
  await page.keyboard.press("ControlOrMeta+z");
  await saved(page);
  expect(await snapshot(page)).toEqual(original);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await saved(page);
  expect(await snapshot(page)).toEqual(edited);
  await card(page).dblclick();
  await content(page).fill("取消修改");
  await page.keyboard.press("Escape");
  await saved(page);
  expect(await snapshot(page)).toEqual(edited);
  await page.keyboard.press("ControlOrMeta+z");
  await saved(page);
  expect(await snapshot(page)).toEqual(original);
});

test("new files edit on the canvas, discard empty and cancelled drafts, and undo creation once", async ({
  page,
}) => {
  await page.goto("/");
  await saved(page);
  await openTextEditor(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("card")).toHaveCount(0);
  await expect(page.locator(".selection-bar")).toHaveCount(0);
  await page.locator(".canvas").dblclick({ position: { x: 140, y: 160 } });
  const box = (await page.getByTestId("card").boundingBox())!;
  expect(box.x).toBeCloseTo(140, 0);
  expect(box.y).toBeCloseTo(160, 0);
  await content(page).fill("   ");
  await page.locator(".canvas").click({ position: { x: 20, y: 100 } });
  await expect(page.getByTestId("card")).toHaveCount(0);
  await expect(page.locator(".selection-bar")).toHaveCount(0);
  await openTextEditor(page);
  await content(page).fill("取消新建");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("card")).toHaveCount(0);
  await expect(page.locator(".selection-bar")).toHaveCount(0);
  await openTextEditor(page);
  await content(page).fill("保留文本\n第二行");
  await page.locator(".canvas").click({ position: { x: 20, y: 100 } });
  await expect(content(page)).toHaveCount(0);
  await expect(page.getByTestId("card")).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.getByTestId("card")).toHaveCount(0);
  await expect(page.locator(".selection-bar")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(page.getByTestId("card")).toContainText("保留文本");
});

test("clicking another card ends editing before a new drag starts", async ({
  page,
}) => {
  await setup(page);
  await card(page).dblclick();
  await content(page).fill("新的内容");
  await expect(content(page)).toBeFocused();
  await expect(card(page)).toBeVisible();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.getByTestId("card")).toHaveCount(2);
  await card(page).dblclick();
  await content(page).fill("拖动之前的修改");
  const other = page.locator('[data-card-id="other"]'),
    before = (await other.boundingBox())!;
  await other.click({ position: { x: 60, y: 30 } });
  await expect(content(page)).toHaveCount(0);
  await page.mouse.move(before.x + 60, before.y + 30);
  await page.mouse.down();
  await page.mouse.move(before.x + 120, before.y + 70, { steps: 5 });
  await page.mouse.up();
  expect((await other.boundingBox())!.x).toBeCloseTo(before.x + 60, 0);
  await page.keyboard.press("ControlOrMeta+z");
  expect((await other.boundingBox())!.x).toBeCloseTo(before.x, 0);
  await expect(card(page)).toContainText("拖动之前的修改");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(card(page)).toContainText("新的内容");
});

test("narrow file card keeps active toolbar on one row without a spurious editor scrollbar", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("import").setInputFiles({
    name: "narrow-text.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        groups: [],
        cards: [
          {
            id: "narrow",
            kind: "text",
            title: "short",
            text: "账号: ",
            color: "#ffffff",
            x: 160,
            y: 180,
            width: 240,
            height: 120,
            textMode: "wrap",
          },
        ],
        connections: [],
      }),
    ),
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  await page.getByRole("button", { name: "关闭提示" }).click();

  const narrowCard = page.locator('[data-card-id="narrow"]');
  await narrowCard.dblclick();
  const editor = content(page);
  await expect(editor).toBeFocused();

  const toolbar = narrowCard.getByRole("toolbar", { name: "文件编辑工具" });
  await expect(toolbar).toBeVisible();
  await expect(toolbar).toHaveCSS("opacity", "1");

  const toolbarLayout = await toolbar.evaluate((el) => {
    const items = Array.from(el.children).map((child) => {
      const r = child.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, mid: (r.top + r.bottom) / 2 };
    });
    const box = el.getBoundingClientRect();
    return {
      width: box.width,
      height: box.height,
      maxMidSpread:
        Math.max(...items.map((i) => i.mid)) -
        Math.min(...items.map((i) => i.mid)),
    };
  });
  expect(toolbarLayout.height).toBeLessThanOrEqual(46);
  expect(toolbarLayout.maxMidSpread).toBeLessThanOrEqual(1);
  expect(toolbarLayout.width).toBeGreaterThan(240);

  const editorScroll = await editor.evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  expect(editorScroll.scrollHeight).toBeLessThanOrEqual(
    editorScroll.clientHeight,
  );
});
