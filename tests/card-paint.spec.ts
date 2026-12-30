import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { pdfFixture } from "./pdf-fixture.mjs";

async function createSamplePng(page: Page, width = 200, height = 140) {
  const base64 = await page.evaluate(
    ({ w, h }) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#e2e8f0";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#2563eb";
      ctx.fillRect(20, 20, w - 40, h - 40);
      return canvas.toDataURL("image/png").split(",")[1];
    },
    { w: width, h: height },
  );
  return Buffer.from(base64, "base64");
}

function pngDimensions(buf: Buffer) {
  // PNG IHDR chunk stores big-endian width at offset 16 and height at offset 20.
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

test("image widget supports widget-level brush with overflow strokes, persistence, and annotated image export", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();

  const png = await createSamplePng(page, 200, 140);
  await page.locator('input[type="file"][accept="image/*"]').setInputFiles({
    name: "sample.png",
    mimeType: "image/png",
    buffer: png,
  });

  const card = page.locator(".card-image").first();
  await expect(card).toBeVisible();
  const initialCardBox = (await card.boundingBox())!;

  // Enter widget brush mode from the floating card toolbar
  await card.hover();
  const paintBtn = card.getByRole("button", { name: "控件画笔", exact: true });
  await expect(paintBtn).toBeVisible();
  await paintBtn.click();

  const paintToolbar = page.getByRole("region", { name: "控件画笔工具栏" });
  await expect(paintToolbar).toBeVisible();
  await expect(card).toHaveAttribute("data-painting", "true");

  // Draw a stroke starting inside the image and extending well outside its right/bottom edge
  const startX = initialCardBox.x + initialCardBox.width * 0.5;
  const startY = initialCardBox.y + initialCardBox.height * 0.5;
  const endX = initialCardBox.x + initialCardBox.width + 80;
  const endY = initialCardBox.y + initialCardBox.height + 50;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(endX, endY, { steps: 10 });
  await page.mouse.up();

  // Exit widget brush mode
  await paintToolbar.getByRole("button", { name: "退出控件画笔" }).click();
  await expect(paintToolbar).toHaveCount(0);

  // Stroke renders on the card and extends outside the card container bounds
  const strokePath = card.locator(".card-paint-strokes path").first();
  await expect(strokePath).toBeVisible();
  const strokeBox = (await strokePath.boundingBox())!;
  expect(strokeBox.x + strokeBox.width).toBeGreaterThan(
    initialCardBox.x + initialCardBox.width + 40,
  );
  expect(strokeBox.y + strokeBox.height).toBeGreaterThan(
    initialCardBox.y + initialCardBox.height + 20,
  );

  // Persist across reload
  await expect(page.locator(".save-indicator")).toHaveAttribute(
    "data-state",
    "已保存至本地",
  );
  await page.reload();
  const reloadedCard = page.locator(".card-image").first();
  await expect(reloadedCard.locator(".card-paint-strokes path")).toHaveCount(1);

  // Download the image card -> exported PNG expands beyond 200x140 to include overflow strokes
  await reloadedCard.click({ position: { x: 20, y: 20 } });
  const downloadPromise = page.waitForEvent("download");
  await reloadedCard
    .locator(".card-toolbar .card-download")
    .click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("sample.png");
  const downloadedPath = await download.path();
  const exportedBuf = await readFile(downloadedPath!);
  const dims = pngDimensions(exportedBuf);
  expect(dims.width).toBeGreaterThan(220);
  expect(dims.height).toBeGreaterThan(150);
});

test("PDF widget supports per-page widget-level brush with overflow strokes and exports annotated PDF", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();

  const pdfBytes = pdfFixture(2);
  await page.getByTestId("files").setInputFiles({
    name: "notes.pdf",
    mimeType: "application/pdf",
    buffer: pdfBytes,
  });

  const card = page.locator(".pdf-file-card").first();
  await expect(card).toBeVisible();
  await expect(card.locator('.pdf-preview[data-pdf-page="1"]')).toBeVisible({
    timeout: 15000,
  });
  const cardBox = (await card.boundingBox())!;

  // Enter widget brush mode on page 1
  await card.hover();
  await card.getByRole("button", { name: "控件画笔", exact: true }).click();
  const paintToolbar = page.getByRole("region", { name: "控件画笔工具栏" });
  await expect(paintToolbar).toBeVisible();

  // Draw an overflow stroke extending outside the right edge of PDF page 1
  await page.mouse.move(
    cardBox.x + cardBox.width * 0.4,
    cardBox.y + cardBox.height * 0.4,
  );
  await page.mouse.down();
  await page.mouse.move(
    cardBox.x + cardBox.width + 70,
    cardBox.y + cardBox.height * 0.6,
    { steps: 10 },
  );
  await page.mouse.up();

  await expect(card.locator(".card-paint-strokes path")).toHaveCount(1);
  const strokeBox = (await card
    .locator(".card-paint-strokes path")
    .first()
    .boundingBox())!;
  expect(strokeBox.x + strokeBox.width).toBeGreaterThan(
    cardBox.x + cardBox.width + 35,
  );

  // Switch to page 2 inside widget brush toolbar -> page 1 stroke is hidden on page 2
  await paintToolbar.getByRole("button", { name: "下一页" }).click();
  await expect(card.locator('.pdf-preview[data-pdf-page="2"]')).toBeVisible({
    timeout: 15000,
  });
  await expect(card.locator(".card-paint-strokes path")).toHaveCount(0);

  // Switch back to page 1 -> page 1 stroke is preserved
  await paintToolbar.getByRole("button", { name: "上一页" }).click();
  await expect(card.locator('.pdf-preview[data-pdf-page="1"]')).toBeVisible({
    timeout: 15000,
  });
  await expect(card.locator(".card-paint-strokes path")).toHaveCount(1);

  // Exit widget brush mode
  await paintToolbar.getByRole("button", { name: "退出控件画笔" }).click();
  await expect(paintToolbar).toHaveCount(0);

  // Download the PDF card -> exported PDF includes strokes and expands page 1 MediaBox beyond 200x300
  await card.hover();
  const downloadPromise = page.waitForEvent("download");
  await card.locator(".card-toolbar .card-download").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("notes.pdf");
  const downloadedPath = await download.path();
  const exportedPdfBuf = await readFile(downloadedPath!);
  const parsedDoc = await PDFDocument.load(exportedPdfBuf);
  expect(parsedDoc.getPageCount()).toBe(2);
  const page1Box = parsedDoc.getPage(0).getMediaBox();
  const page2Box = parsedDoc.getPage(1).getMediaBox();
  // Original fixture pages are 200x300; page 1 overflow stroke expanded its width!
  expect(page1Box.width).toBeGreaterThan(215);
  expect(page2Box.width).toBeCloseTo(200, 0);
});
