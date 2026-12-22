import { unzipSync } from "fflate";
import { expect, test, type Page } from "@playwright/test";

const saved = (page: Page) =>
  expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();

async function download(page: Page, trigger: () => Promise<void>) {
  const pending = page.waitForEvent("download");
  await trigger();
  const file = await pending;
  const stream = await file.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(chunk);
  return { name: file.suggestedFilename(), bytes: Buffer.concat(chunks) };
}

test("pasted text creates an editable .txt file with wrap/scroll toggling in active toolbar", async ({
  page,
}) => {
  await page.goto("/");
  await saved(page);

  await page.locator(".canvas").click({ position: { x: 240, y: 180 } });
  const longLine =
    "长文本一行内容用于测试换行模式与水平滚动模式切换效果-ABCDEFGHIJKLMNOPQRSTUVWXYZ-0123456789";
  await page.evaluate((text) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", text);
    document
      .querySelector(".canvas")!
      .dispatchEvent(
        new ClipboardEvent("paste", { bubbles: true, clipboardData: dt }),
      );
  }, longLine);

  const card = page.locator(".card-file").last();
  await expect(card).toBeVisible();
  await expect(page.locator(".card-text")).toHaveCount(0);
  await expect(card).toHaveAttribute("aria-label", "pasted.txt");
  await expect(card.locator(".attachment-title")).toHaveCount(0);
  const body = card.locator(".file-content-thumbnail");
  await expect(body).toHaveClass(/\bfile-text-wrap\b/);
  expect(parseFloat(await card.evaluate((el) => el.style.width))).toBe(460);

  // Switch display mode to Large (918px) and back to Medium (460px)
  await card.click({ button: "right" });
  await page.getByRole("menuitemradio", { name: "显示模式：大" }).click();
  expect(parseFloat(await card.evaluate((el) => el.style.width))).toBe(918);

  await card.click({ button: "right" });
  await page.getByRole("menuitemradio", { name: "显示模式：中" }).click();
  expect(parseFloat(await card.evaluate((el) => el.style.width))).toBe(460);

  // Double-click activates inline editing; wrap button toggles is-wrap & scroll mode
  await card.dblclick();
  const toolbar = card.locator(".card-toolbar.file-edit-toolbar");
  const editor = card.getByRole("textbox", { name: "文件内容" });
  await expect(editor).toHaveClass(/\bis-wrap\b/);
  await toolbar.getByRole("button", { name: "切换为滚动模式", exact: true }).click();
  await expect(editor).not.toHaveClass(/\bis-wrap\b/);
  await toolbar.getByRole("button", { name: "完成编辑", exact: true }).click();
  await expect(body).not.toHaveClass(/\bfile-text-wrap\b/);
  await saved(page);

  // Horizontal wheel scroll stays inside the scroll-mode file preview
  const unspaced = "HorizontalScrollSegment_".repeat(24);
  await card.dblclick();
  await card.getByRole("textbox", { name: "文件内容" }).fill(unspaced);
  await card
    .locator(".card-toolbar.file-edit-toolbar")
    .getByRole("button", { name: "完成编辑", exact: true })
    .click();
  await saved(page);

  await expect
    .poll(() =>
      body.evaluate((el) => el.scrollWidth > el.clientWidth),
    )
    .toBe(true);
  const canvasPanBefore = await page
    .locator(".world")
    .evaluate((el) => getComputedStyle(el).transform);
  const box = (await body.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(120, 0);
  await expect.poll(() => body.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  const canvasPanAfter = await page
    .locator(".world")
    .evaluate((el) => getComputedStyle(el).transform);
  expect(canvasPanAfter).toBe(canvasPanBefore);
});

test("JSON and ZIP exports preserve textMode across wrap and scroll file cards", async ({
  page,
}) => {
  await page.goto("/");
  await saved(page);

  await page.keyboard.press("n");
  const editor = page.getByRole("textbox", { name: "文件内容" });
  await editor.fill("换行保存模式文本");
  await page.keyboard.press("ControlOrMeta+Enter");
  await saved(page);

  await page.locator(".canvas").dblclick({ position: { x: 640, y: 200 } });
  const secondCard = page.locator(".card-file").last();
  await secondCard
    .getByRole("textbox", { name: "文件内容" })
    .fill("scroll-line-" + "x".repeat(80));
  await secondCard
    .locator(".card-toolbar.file-edit-toolbar")
    .getByRole("button", { name: "切换为滚动模式", exact: true })
    .click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await saved(page);

  // Export JSON and verify textMode
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "导出", exact: true }).click();
  const jsonFile = await download(page, () =>
    page.getByRole("menuitem", { name: "画布", exact: true }).click(),
  );
  await page.keyboard.press("Escape");
  const exported = JSON.parse(jsonFile.bytes.toString());
  expect(exported.cards).toHaveLength(2);
  expect(exported.cards.map((c: { textMode?: string }) => c.textMode)).toEqual([
    "wrap",
    "scroll",
  ]);

  // Export ZIP and re-import via file input, preserving textMode
  await page.locator(".canvas").click({ button: "right", position: { x: 8, y: 8 } });
  await page.getByRole("menuitem", { name: "导出", exact: true }).click();
  const zipFile = await download(page, () =>
    page
      .getByRole("menu", { name: "导出格式" })
      .getByRole("menuitem", { name: "组件压缩包", exact: true })
      .click(),
  );
  const meta = JSON.parse(
    Buffer.from(unzipSync(zipFile.bytes)["yua-canvas.metadata.json"]).toString(),
  );
  expect(meta.cards.map((c: { textMode?: string }) => c.textMode)).toEqual([
    "wrap",
    "scroll",
  ]);

  await page.getByTestId("files").setInputFiles({
    name: zipFile.name,
    mimeType: "application/zip",
    buffer: zipFile.bytes,
  });
  await expect(page.locator(".card-file")).toHaveCount(4);
  await expect(
    page.locator(".card-file .file-content-thumbnail.file-text-wrap"),
  ).toHaveCount(2);
});

test("resizing a file card preserves its custom size and .card-file identity without legacy text chrome", async ({
  page,
}) => {
  await page.goto("/");
  await saved(page);

  await page.keyboard.press("n");
  await page.getByRole("textbox", { name: "文件内容" }).fill("自定义尺寸文件内容");
  await page.keyboard.press("ControlOrMeta+Enter");
  await saved(page);

  const card = page.locator(".card-file");
  await card.click();
  const startWidth = parseFloat(
    await card.evaluate((el) => (el as HTMLElement).style.width),
  );
  const handle = card.getByTestId("card-resize-e");
  const box = (await handle.boundingBox())!;
  const grabY = box.y + box.height / 10;
  await page.mouse.move(box.x + box.width / 2, grabY);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 120, grabY, {
    steps: 4,
  });
  await page.mouse.up();

  await expect(card).toHaveClass(/\bcard-file\b/);
  await expect(page.locator(".card-text")).toHaveCount(0);
  const nextWidth = parseFloat(
    await card.evaluate((el) => (el as HTMLElement).style.width),
  );
  expect(nextWidth).toBeGreaterThan(startWidth + 80);

  await saved(page);
  await page.reload();
  const reloadedWidth = parseFloat(
    await card.evaluate((el) => (el as HTMLElement).style.width),
  );
  expect(reloadedWidth).toBeCloseTo(nextWidth, 1);
});

test("bottom toolbar presents primary tools in order without search bar", async ({
  page,
}) => {
  await page.goto("/");
  const tools = page.locator(".toolbar button");
  await expect(tools).toHaveCount(6);
  const names = await tools.evaluateAll((buttons) =>
    buttons.map((b) => b.getAttribute("aria-label") || b.textContent),
  );
  expect(names).toEqual([
    "添加任务",
    "上传图片",
    "上传文件",
    "导入目录",
    "创建子画布",
    "添加 miniature",
  ]);
  await expect(page.locator(".search")).toHaveCount(0);
});
