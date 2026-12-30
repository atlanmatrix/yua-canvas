import { openTextEditor } from "./helpers";
import { openSettingsDialog } from "./settings-helper.mjs";
import { test, expect, type Page } from "@playwright/test";
async function view(page: Page) {
  return page.locator(".world").evaluate((el) => {
    const m = new DOMMatrix(getComputedStyle(el).transform);
    return { x: m.e, y: m.f, z: m.a };
  });
}
async function saved(page: Page) {
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
}

test("zoom and pan are saved without editing cards and restored on reload or a new tab", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await saved(page);
  await openTextEditor(page);
  await page.getByRole("textbox", { name: "文件内容" }).fill("位置保持不变");
  await page.keyboard.press("ControlOrMeta+Enter");
  const cardPosition = () =>
    page
      .getByTestId("card")
      .evaluate((el) => ({
        x: (el as HTMLElement).style.left,
        y: (el as HTMLElement).style.top,
      }));
  const original = await cardPosition();
  await page.mouse.move(800, 400);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(850, 440, { steps: 8 });
  await page.mouse.wheel(0, -45);
  await page.mouse.up({ button: "right" });
  await page.mouse.wheel(35, 80);
  await expect.poll(async () => (await view(page)).z).toBeGreaterThan(1);
  await saved(page);
  const before = await view(page);
  expect(before.x).not.toBe(65);
  expect(await cardPosition()).toEqual(original);
  await page.reload();
  await saved(page);
  await expect.poll(() => view(page)).toEqual(before);
  expect(await cardPosition()).toEqual(original);
  const tab = await context.newPage();
  await tab.goto("/");
  await saved(tab);
  await expect.poll(() => view(tab)).toEqual(before);
  await tab.close();
});

test("invalid stored viewport falls back safely without losing cards", async ({
  page,
}) => {
  await page.goto("/");
  await saved(page);
  await openTextEditor(page);
  await page.getByRole("textbox", { name: "文件内容" }).fill("保留数据");
  await page.keyboard.press("ControlOrMeta+Enter");
  await saved(page);
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("yua-canvas");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result,
            tx = db.transaction("boards", "readwrite");
          tx.objectStore("boards").put(
            { x: Infinity, y: "bad", z: 99 },
            "view",
          );
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  await page.reload();
  await saved(page);
  expect(await view(page)).toEqual({ x: 65, y: 55, z: 1 });
  await expect(page.getByTestId("card")).toContainText("保留数据");
  await page.getByRole("button", { name: "放大", exact: true }).click();
  await saved(page);
  const expected = await view(page);
  await page.reload();
  await saved(page);
  expect(await view(page)).toEqual(expected);
});

test.describe("narrow touch canvas", () => {
  test.use({ isMobile: true, hasTouch: true, reducedMotion: "reduce" });

  test("zoom stays clear of the overview and the creation tools fit on screen", async ({
    page,
  }) => {
    await page.goto("/");
    for (const width of [320, 376, 390]) {
      await page.setViewportSize({ width, height: 640 });
      const overview = await page.locator(".canvas-overview").boundingBox();
      const zoom = await page.locator(".zoom-controls").boundingBox();
      expect(zoom!.x).toBeGreaterThanOrEqual(overview!.x + overview!.width);
      for (const button of await page
        .locator(".zoom-controls button, .toolbar > button")
        .all()) {
        await expect(button).toBeInViewport({ ratio: 1 });
        expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      const previousZoom = (await view(page)).z;
      await page.getByRole("button", { name: "放大", exact: true }).tap();
      await expect.poll(async () => (await view(page)).z).toBeGreaterThan(previousZoom);
    }
  });
});

test("intercepts browser default Cmd/Ctrl+S across canvas, dialogs, schedule, and editors", async ({
  page,
}) => {
  await page.goto("/");
  await saved(page);

  const checkSavePrevented = (mod: "meta" | "ctrl") =>
    page.evaluate((which) => {
      const target = document.activeElement || window;
      const ev = new KeyboardEvent("keydown", {
        key: "s",
        code: "KeyS",
        bubbles: true,
        cancelable: true,
        metaKey: which === "meta",
        ctrlKey: which === "ctrl",
      });
      target.dispatchEvent(ev);
      return ev.defaultPrevented;
    }, mod);

  // Main canvas
  expect(await checkSavePrevented("meta")).toBe(true);
  expect(await checkSavePrevented("ctrl")).toBe(true);

  // Help dialog modal
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "使用说明" })).toBeVisible();
  expect(await checkSavePrevented("meta")).toBe(true);
  expect(await checkSavePrevented("ctrl")).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "使用说明" })).toHaveCount(0);

  // Schedule page
  await page.getByTestId("schedule-entry").click();
  await expect(page.locator(".schedule-page")).toBeVisible();
  expect(await checkSavePrevented("meta")).toBe(true);
  expect(await checkSavePrevented("ctrl")).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator(".schedule-page")).toHaveCount(0);

  // Markdown WYSIWYG & source editors (also verifies flushEmit persists edits before exit)
  await page.getByTestId("files").setInputFiles({
    name: "save-check.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("initial md\n", "utf8"),
  });
  const mdCard = page.getByTestId("card").first();
  await expect(mdCard).toContainText("initial md");
  await mdCard.dblclick();

  const wysiwyg = mdCard.locator(".md-wysiwyg-editor");
  await expect(wysiwyg).toBeVisible();
  await wysiwyg.click();
  await page.keyboard.type(" + wysiwyg");
  expect(await checkSavePrevented("meta")).toBe(true);
  expect(await checkSavePrevented("ctrl")).toBe(true);
  await expect
    .poll(() =>
      page.evaluate(async () => {
        // @ts-expect-error Vite serves source modules in test browser
        const { readBoard } = await import("/src/storage.ts");
        const b = await readBoard();
        const c = b?.cards?.[0];
        return c?.blob ? await c.blob.text() : c?.text;
      }),
    )
    .toContain("wysiwyg");

  // Toggle to source mode and verify both Cmd+S and Ctrl+S are prevented and flush
  await page.keyboard.press("ControlOrMeta+/");
  const sourceArea = mdCard.locator("textarea.inline-file-textarea");
  await expect(sourceArea).toBeVisible();
  await sourceArea.fill("source flushed");
  expect(await checkSavePrevented("meta")).toBe(true);
  expect(await checkSavePrevented("ctrl")).toBe(true);
  await expect
    .poll(() =>
      page.evaluate(async () => {
        // @ts-expect-error Vite serves source modules in test browser
        const { readBoard } = await import("/src/storage.ts");
        const b = await readBoard();
        const c = b?.cards?.[0];
        return c?.blob ? await c.blob.text() : c?.text;
      }),
    )
    .toContain("source flushed");
});

test("flowchart undo/redo tooltips follow cross-platform Cmd/Ctrl convention", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator(".canvas").click({
    button: "right",
    position: { x: 140, y: 150 },
  });
  await page.getByRole("menuitem", { name: "新建图表", exact: true }).hover();
  await page.getByRole("menuitem", { name: "流程图", exact: true }).click();
  await page.locator(".card-flowchart").dblclick();
  const editor = page.locator("main[data-flowchart-mode]");
  await expect(editor).toHaveAttribute("data-flowchart-mode", "active");

  await expect(
    editor.getByRole("button", { name: "撤销", exact: true }),
  ).toHaveAttribute("data-tooltip", "撤销 (⌘/Ctrl + Z)");
  await expect(
    editor.getByRole("button", { name: "重做", exact: true }),
  ).toHaveAttribute("data-tooltip", "重做 (⌘/Ctrl + Shift + Z)");

  // Exit flowchart mode, switch to English, re-enter and check English tooltips
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const dialog = await openSettingsDialog(page, "偏好设置");
  await dialog.getByRole("slider", { name: "语言", exact: true }).press("End");
  await dialog.getByRole("button", { name: "Close settings", exact: true }).click();
  await page.locator(".card-flowchart").dblclick();
  await expect(editor).toHaveAttribute("data-flowchart-mode", "active");
  await expect(
    editor.getByRole("button", { name: "Undo", exact: true }),
  ).toHaveAttribute("data-tooltip", "Undo (⌘/Ctrl + Z)");
  await expect(
    editor.getByRole("button", { name: "Redo", exact: true }),
  ).toHaveAttribute("data-tooltip", "Redo (⌘/Ctrl + Shift + Z)");
});

