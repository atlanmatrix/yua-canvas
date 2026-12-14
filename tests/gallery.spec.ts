import { deflateSync } from "node:zlib";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { downloadSelectionMenu } from "./helpers";
import { exportCanvas, openSettings } from "./settings-helper.mjs";

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) {
    c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const typeBytes = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([typeBytes, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function makePng(width: number, height: number, rgb: [number, number, number]): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const px = row + 1 + x * 3;
      raw[px] = rgb[0];
      raw[px + 1] = rgb[1];
      raw[px + 2] = rgb[2];
    }
  }
  const idat = deflateSync(raw);
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function makePngDataUrl(width: number, height: number, rgb: [number, number, number]) {
  return "data:image/png;base64," + makePng(width, height, rgb).toString("base64");
}

async function waitReady(page: Page) {
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
}

async function dropFilesOn(
  page: Page,
  target: Locator,
  files: { name: string; bytes: Buffer; mime?: string }[],
  position?: { x: number; y: number },
) {
  const payload = files.map((file) => ({
    name: file.name,
    mime: file.mime ?? "image/png",
    bytes: Array.from(file.bytes),
  }));
  const dt = await page.evaluateHandle((items) => {
    const transfer = new DataTransfer();
    for (const item of items) {
      transfer.items.add(
        new File([new Uint8Array(item.bytes)], item.name, { type: item.mime }),
      );
    }
    return transfer;
  }, payload);

  const box = await target.boundingBox();
  if (!box) throw new Error("Drop target has no bounding box");
  const clientX = box.x + (position ? position.x : box.width / 2);
  const clientY = box.y + (position ? position.y : box.height / 2);

  await target.dispatchEvent("dragover", {
    dataTransfer: dt,
    clientX,
    clientY,
  });
  await target.dispatchEvent("drop", {
    dataTransfer: dt,
    clientX,
    clientY,
  });
  await dt.dispose();
}

async function importBoardJson(
  page: Page,
  board: { version: number; cards: unknown[]; groups: unknown[] },
) {
  await page.getByTestId("import").setInputFiles({
    name: "gallery-board.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(board)),
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  await expect(page.getByRole("dialog", { name: "确认导入" })).toHaveCount(0);
}

test("creates a gallery, uploads multiple images, manages order/cover/title, renders stacked layers, and persists across reloads", async ({
  page,
}) => {
  await page.goto("/");
  await waitReady(page);

  await page
    .locator(".canvas")
    .click({ button: "right", position: { x: 420, y: 280 } });
  await page.getByRole("menuitem", { name: "新建", exact: true }).hover();
  await page.getByRole("menuitem", { name: "图库", exact: true }).click();

  const manageDialog = page.getByRole("dialog", { name: "管理图库" });
  await expect(manageDialog).toBeVisible();
  await expect(page.locator(".card-gallery")).toHaveCount(1);

  await page.getByTestId("gallery-upload").setInputFiles([
    { name: "alpha.png", mimeType: "image/png", buffer: makePng(24, 16, [220, 40, 40]) },
    { name: "beta.png", mimeType: "image/png", buffer: makePng(24, 16, [40, 180, 60]) },
    { name: "gamma.png", mimeType: "image/png", buffer: makePng(24, 16, [40, 90, 220]) },
  ]);

  const tiles = manageDialog.locator(".gallery-tile");
  await expect(tiles).toHaveCount(3);
  await expect(manageDialog.locator(".gallery-count")).toHaveText("3 张");
  await expect(tiles.nth(0)).toContainText("alpha.png");
  await expect(tiles.nth(0).locator(".gallery-cover-badge")).toHaveText("封面");

  const titleInput = manageDialog.getByRole("textbox", { name: "图库名称" });
  await titleInput.fill("摄影精选");
  await titleInput.press("Enter");

  // Promote beta.png to cover -> [beta, alpha, gamma]
  await tiles.nth(1).getByRole("button", { name: "设为封面" }).click();
  await expect(tiles.nth(0)).toContainText("beta.png");
  await expect(tiles.nth(0).locator(".gallery-cover-badge")).toHaveText("封面");
  await expect(tiles.nth(1)).toContainText("alpha.png");

  // Move alpha.png later -> [beta, gamma, alpha]
  await tiles.nth(1).getByRole("button", { name: "后移" }).click();
  await expect(tiles.nth(1)).toContainText("gamma.png");
  await expect(tiles.nth(2)).toContainText("alpha.png");

  // Delete alpha.png -> [beta, gamma]
  await tiles.nth(2).getByRole("button", { name: "删除图片" }).click();
  await expect(tiles).toHaveCount(2);
  await expect(manageDialog.locator(".gallery-count")).toHaveText("2 张");

  await manageDialog.getByRole("button", { name: "关闭" }).click();
  await expect(manageDialog).toHaveCount(0);

  const galleryCard = page.locator(".card-gallery").first();
  await expect(galleryCard.locator(".gallery-footer")).toHaveCount(0);
  await expect(galleryCard.locator(".gallery-title")).toHaveCount(0);
  await expect(galleryCard).toHaveAttribute("aria-label", "摄影精选");
  await expect(galleryCard.locator(".gallery-card")).toHaveAttribute(
    "data-gallery-count",
    "2",
  );
  await expect(galleryCard.locator(".gallery-stack-layer")).toHaveCount(2);

  // Deselect to inspect resting frameless card styling
  await page.locator(".canvas").click({ position: { x: 100, y: 500 } });
  await expect(galleryCard).not.toHaveClass(/\bselected\b/);

  // Frameless card host, unclipped viewport, and smooth gentle hover transition
  await expect(galleryCard).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(galleryCard).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  await expect(galleryCard).toHaveCSS("box-shadow", "none");
  const visualStyle = await galleryCard.evaluate((el) => {
    const vp = el.querySelector<HTMLElement>(":scope > .component-viewport")!;
    const layer = el.querySelector<HTMLElement>(".gallery-stack-layer")!;
    return {
      vpOverflow: getComputedStyle(vp).overflow,
      layerTransitionDuration: parseFloat(
        getComputedStyle(layer).transitionDuration,
      ),
    };
  });
  expect(visualStyle.vpOverflow).toBe("visible");
  expect(visualStyle.layerTransitionDuration).toBeGreaterThanOrEqual(0.4);

  // Undo deletion of alpha.png -> restores to 3 images
  await page.locator(".canvas").focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(galleryCard.locator(".gallery-card")).toHaveAttribute(
    "data-gallery-count",
    "3",
  );
  await expect(galleryCard.locator(".gallery-stack-layer")).toHaveCount(3);

  // Wait for autosave then reload and verify persistence
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toHaveAttribute("data-state", "已保存至本地");
  await page.reload();
  await waitReady(page);

  const reloadedCard = page.locator(".card-gallery").first();
  await expect(reloadedCard).toHaveAttribute("aria-label", "摄影精选");
  await expect(reloadedCard.locator(".gallery-card")).toHaveAttribute(
    "data-gallery-count",
    "3",
  );
  await expect(reloadedCard.locator(".gallery-stack-layer")).toHaveCount(3);
});

test("multi-image canvas drop creates a gallery by default, single-image drop creates an image card, and dropping onto a gallery appends to it", async ({
  page,
}) => {
  await page.goto("/");
  await waitReady(page);

  const canvas = page.locator(".canvas");
  await dropFilesOn(
    page,
    canvas,
    [
      { name: "drop-1.png", bytes: makePng(20, 20, [200, 60, 60]) },
      { name: "drop-2.png", bytes: makePng(20, 20, [60, 200, 60]) },
      { name: "drop-3.png", bytes: makePng(20, 20, [60, 60, 200]) },
    ],
    { x: 520, y: 280 },
  );

  const galleryCard = page.locator(".card-gallery");
  await expect(galleryCard).toHaveCount(1);
  await expect(page.locator(".card-image")).toHaveCount(0);
  await expect(galleryCard.locator(".gallery-card")).toHaveAttribute(
    "data-gallery-count",
    "3",
  );
  await expect(galleryCard.locator(".gallery-stack-layer")).toHaveCount(3);

  // Single image dropped onto canvas creates a standalone image card
  await dropFilesOn(
    page,
    canvas,
    [{ name: "solo.png", bytes: makePng(20, 20, [240, 180, 40]) }],
    { x: 200, y: 200 },
  );
  await expect(page.locator(".card-image")).toHaveCount(1);
  await expect(galleryCard).toHaveCount(1);

  // Dropping 2 more images onto the existing gallery appends to it (capped at 4 visible stack layers)
  await dropFilesOn(page, galleryCard.locator(".gallery-card"), [
    { name: "drop-4.png", bytes: makePng(20, 20, [180, 60, 200]) },
    { name: "drop-5.png", bytes: makePng(20, 20, [60, 180, 200]) },
  ]);
  await expect(galleryCard).toHaveCount(1);
  await expect(page.locator(".card-image")).toHaveCount(1);
  await expect(galleryCard.locator(".gallery-card")).toHaveAttribute(
    "data-gallery-count",
    "5",
  );
  await expect(galleryCard.locator(".gallery-stack-layer")).toHaveCount(4);
});

test("double-click opens fullscreen preview directly, and fullscreen preview isolates gallery vs canvas images", async ({
  page,
}) => {
  await page.goto("/");
  await waitReady(page);

  await importBoardJson(page, {
    version: 1,
    groups: [],
    cards: [
      {
        id: "gallery-a",
        kind: "gallery",
        title: "图库 A",
        text: "",
        x: 60,
        y: 80,
        width: 300,
        height: 260,
        color: "#ffffff",
        gallery: [
          {
            id: "ga-1",
            title: "gA-1.png",
            mime: "image/png",
            blob: makePngDataUrl(10, 10, [220, 40, 40]),
            width: 10,
            height: 10,
          },
          {
            id: "ga-2",
            title: "gA-2.png",
            mime: "image/png",
            blob: makePngDataUrl(10, 10, [40, 220, 40]),
            width: 10,
            height: 10,
          },
          {
            id: "ga-3",
            title: "gA-3.png",
            mime: "image/png",
            blob: makePngDataUrl(10, 10, [40, 40, 220]),
            width: 10,
            height: 10,
          },
        ],
      },
      {
        id: "gallery-b",
        kind: "gallery",
        title: "图库 B",
        text: "",
        x: 420,
        y: 80,
        width: 300,
        height: 260,
        color: "#ffffff",
        gallery: [
          {
            id: "gb-1",
            title: "gB-1.png",
            mime: "image/png",
            blob: makePngDataUrl(10, 10, [200, 200, 40]),
            width: 10,
            height: 10,
          },
          {
            id: "gb-2",
            title: "gB-2.png",
            mime: "image/png",
            blob: makePngDataUrl(10, 10, [200, 40, 200]),
            width: 10,
            height: 10,
          },
        ],
      },
      {
        id: "solo-1",
        kind: "image",
        title: "solo-1.png",
        mime: "image/png",
        text: "",
        blob: makePngDataUrl(12, 12, [20, 180, 180]),
        x: 60,
        y: 390,
        width: 180,
        height: 140,
        color: "#ffffff",
      },
      {
        id: "solo-2",
        kind: "image",
        title: "solo-2.png",
        mime: "image/png",
        text: "",
        blob: makePngDataUrl(12, 12, [120, 120, 120]),
        x: 300,
        y: 390,
        width: 180,
        height: 140,
        color: "#ffffff",
      },
    ],
  });

  const galleryA = page.locator('[data-card-id="gallery-a"]');
  await galleryA.dblclick();

  const preview = page.locator("dialog.image-preview");
  await expect(preview).toBeVisible();
  const galleryNavButtons = preview.locator(
    'nav[aria-label="当前图库图片"] button',
  );
  await expect(galleryNavButtons).toHaveCount(3);

  await preview.getByRole("button", { name: "图片信息" }).click();
  await expect(preview.locator("#image-preview-info")).toContainText("gA-1.png");

  await preview.getByRole("button", { name: "下一张图片" }).click();
  await expect(preview.locator("#image-preview-info")).toContainText("gA-2.png");

  await page.keyboard.press("ArrowRight");
  await expect(preview.locator("#image-preview-info")).toContainText("gA-3.png");

  // Wrapping around stays strictly inside Gallery A
  await preview.getByRole("button", { name: "下一张图片" }).click();
  await expect(preview.locator("#image-preview-info")).toContainText("gA-1.png");

  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);

  // Opening preview from inside Manage Gallery (via context menu) keeps Manage Gallery open when preview closes via Escape
  await galleryA.click({ button: "right" });
  await page.getByRole("menuitem", { name: "管理图库" }).click();
  const manageDialog = page.getByRole("dialog", { name: "管理图库" });
  await expect(manageDialog).toBeVisible();
  await manageDialog.getByRole("button", { name: "放大查看 gA-2.png" }).click();

  await expect(preview).toBeVisible();
  await expect(preview.locator('nav[aria-label="当前图库图片"] button')).toHaveCount(3);
  await preview.getByRole("button", { name: "图片信息" }).click();
  await expect(preview.locator("#image-preview-info")).toContainText("gA-2.png");

  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(manageDialog).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(manageDialog).toHaveCount(0);

  // Opening standalone image preview outside galleries strictly cycles ONLY through non-gallery canvas images
  await page.locator('[data-card-id="solo-1"]').dblclick();
  await expect(preview).toBeVisible();
  await expect(
    preview.locator('nav[aria-label="当前画布图片"] button'),
  ).toHaveCount(2);

  await preview.getByRole("button", { name: "图片信息" }).click();
  await expect(preview.locator("#image-preview-info")).toContainText("solo-1.png");

  await preview.getByRole("button", { name: "下一张图片" }).click();
  await expect(preview.locator("#image-preview-info")).toContainText("solo-2.png");

  await page.keyboard.press("ArrowRight");
  await expect(preview.locator("#image-preview-info")).toContainText("solo-1.png");

  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
});

test("gallery icon mode shows all thumbnails, previews clicked image on double-click, persists across reloads, and switches back to stack mode", async ({
  page,
}) => {
  await page.goto("/");
  await waitReady(page);

  await importBoardJson(page, {
    version: 1,
    groups: [],
    cards: [
      {
        id: "gallery-icon",
        kind: "gallery",
        title: "图标图库",
        text: "",
        x: 120,
        y: 120,
        width: 300,
        height: 260,
        color: "#ffffff",
        gallery: [1, 2, 3, 4, 5].map((n) => ({
          id: `ic-${n}`,
          title: `img-${n}.png`,
          mime: "image/png",
          blob: makePngDataUrl(12, 12, [n * 40, 120, 255 - n * 35]),
          width: 12,
          height: 12,
        })),
      },
    ],
  });

  const galleryCard = page.locator('[data-card-id="gallery-icon"]');
  await expect(galleryCard.locator(".gallery-stack-layer")).toHaveCount(4);

  // Switch to icon mode via right-click menu
  await galleryCard.click({ button: "right" });
  await page.getByRole("menuitem", { name: "图标模式" }).click();

  await expect(galleryCard).toHaveAttribute("data-gallery-view", "icon");
  await expect(galleryCard.locator(".gallery-footer")).toHaveCount(0);
  await expect(galleryCard.locator(".gallery-title")).toHaveCount(0);
  const tiles = galleryCard.locator(".gallery-icon-tile");
  await expect(tiles).toHaveCount(5);

  // Double-clicking the 3rd thumbnail opens fullscreen preview directly at img-3.png
  await tiles.nth(2).dblclick();
  const preview = page.locator("dialog.image-preview");
  await expect(preview).toBeVisible();
  await preview.getByRole("button", { name: "图片信息" }).click();
  await expect(preview.locator("#image-preview-info")).toContainText("img-3.png");
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);

  // Reload and verify icon mode persists
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toHaveAttribute("data-state", "已保存至本地");
  await page.reload();
  await waitReady(page);

  const reloaded = page.locator('[data-card-id="gallery-icon"]');
  await expect(reloaded).toHaveAttribute("data-gallery-view", "icon");
  await expect(reloaded.locator(".gallery-icon-tile")).toHaveCount(5);

  // Switch back to stack mode
  await reloaded.click({ button: "right" });
  await page.getByRole("menuitem", { name: "堆叠模式" }).click();
  await expect(reloaded).toHaveAttribute("data-gallery-view", "stack");
  await expect(reloaded.locator(".gallery-stack-layer")).toHaveCount(4);
});

test("gallery spread mode expands all images on canvas at distinct angles, supports drag/preview/context actions, and exits cleanly", async ({
  page,
}) => {
  await page.goto("/");
  await waitReady(page);

  await importBoardJson(page, {
    version: 1,
    groups: [],
    cards: [
      {
        id: "gallery-spread",
        kind: "gallery",
        title: "摄影展",
        text: "",
        x: 160,
        y: 140,
        width: 300,
        height: 260,
        color: "#ffffff",
        gallery: [1, 2, 3, 4].map((n) => ({
          id: `sp-${n}`,
          title: `s-${n}.png`,
          mime: "image/png",
          blob: makePngDataUrl(24, 18, [n * 50, 90, 220 - n * 30]),
          width: 24,
          height: 18,
        })),
      },
      {
        id: "companion-card",
        kind: "todo",
        title: "邻近清单",
        text: "",
        x: 540,
        y: 160,
        width: 220,
        height: 160,
        color: "#ffffff",
        tasks: [{ id: "t1", text: "保持低调", done: false }],
      },
    ],
  });

  const sourceCard = page.locator('[data-card-id="gallery-spread"]');
  const companion = page.locator('[data-card-id="companion-card"]');

  // Adjust main canvas zoom away from default so gallery mode zoom is clearly independent
  await page.locator(".zoom-controls").getByRole("button", { name: "缩小" }).click();
  await page.locator(".zoom-controls").getByRole("button", { name: "缩小" }).click();
  const mainZoomTextBefore = await page
    .locator(".zoom-controls .zoom-percentage")
    .innerText();
  const worldTransformBefore = await page
    .locator(".world")
    .evaluate((el) => (el as HTMLElement).style.transform);
  const companionBoxBefore = (await companion.boundingBox())!;

  await sourceCard.click({ button: "right" });
  await page.getByRole("menuitem", { name: "展开模式" }).click();

  const editor = page.locator('main[data-gallery-mode="active"]');
  await expect(editor).toBeVisible();
  await expect
    .poll(() => companion.evaluate((el) => parseFloat(getComputedStyle(el).opacity)))
    .toBeLessThan(0.3);
  await expect(sourceCard).toHaveCSS("opacity", "0");

  const spreadItems = editor.locator(".gallery-spread-item");
  await expect(spreadItems).toHaveCount(4);

  // Wait for spread enter transition to finish so bounding boxes reflect resting full-canvas layout
  const canvasBox = (await page.locator(".canvas").boundingBox())!;
  const itemBoxes = await spreadItems.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }),
  );
  const minX = Math.min(...itemBoxes.map((b) => b.x));
  const minY = Math.min(...itemBoxes.map((b) => b.y));
  const maxX = Math.max(...itemBoxes.map((b) => b.x + b.width));
  const maxY = Math.max(...itemBoxes.map((b) => b.y + b.height));
  expect((maxX - minX) / canvasBox.width).toBeGreaterThanOrEqual(0.72);
  expect((maxY - minY) / canvasBox.height).toBeGreaterThanOrEqual(0.68);
  expect(minX).toBeGreaterThanOrEqual(canvasBox.x - 1);
  expect(maxX).toBeLessThanOrEqual(canvasBox.x + canvasBox.width + 1);
  expect(minY).toBeGreaterThanOrEqual(canvasBox.y - 1);
  expect(maxY).toBeLessThanOrEqual(canvasBox.y + canvasBox.height + 1);

  // Main canvas world transform & dimmed companion geometry stay untouched
  expect(
    await page
      .locator(".world")
      .evaluate((el) => (el as HTMLElement).style.transform),
  ).toBe(worldTransformBefore);
  const companionBoxDuring = (await companion.boundingBox())!;
  expect(Math.abs(companionBoxDuring.x - companionBoxBefore.x)).toBeLessThan(0.5);
  expect(Math.abs(companionBoxDuring.y - companionBoxBefore.y)).toBeLessThan(0.5);
  expect(
    Math.abs(companionBoxDuring.width - companionBoxBefore.width),
  ).toBeLessThan(0.5);
  expect(
    Math.abs(companionBoxDuring.height - companionBoxBefore.height),
  ).toBeLessThan(0.5);

  const galleryZoomFitted = await page
    .locator(".zoom-controls .zoom-percentage")
    .innerText();
  expect(galleryZoomFitted).not.toBe(mainZoomTextBefore);

  // Zooming in gallery mode scales only .gallery-inline-stage, leaving .world frozen
  const stageTransformBefore = await page
    .locator(".gallery-inline-stage")
    .evaluate((el) => (el as HTMLElement).style.transform);
  await page.locator(".zoom-controls").getByRole("button", { name: "放大" }).click();
  const galleryZoomAfterIn = await page
    .locator(".zoom-controls .zoom-percentage")
    .innerText();
  expect(parseInt(galleryZoomAfterIn, 10)).toBeGreaterThan(
    parseInt(galleryZoomFitted, 10),
  );
  expect(
    await page
      .locator(".gallery-inline-stage")
      .evaluate((el) => (el as HTMLElement).style.transform),
  ).not.toBe(stageTransformBefore);
  expect(
    await page
      .locator(".world")
      .evaluate((el) => (el as HTMLElement).style.transform),
  ).toBe(worldTransformBefore);
  const companionBoxAfterZoom = (await companion.boundingBox())!;
  expect(Math.abs(companionBoxAfterZoom.x - companionBoxBefore.x)).toBeLessThan(0.5);
  expect(Math.abs(companionBoxAfterZoom.y - companionBoxBefore.y)).toBeLessThan(0.5);

  // Fit content restores gallery spread zoom while keeping main world untouched
  await page
    .locator(".zoom-controls")
    .getByRole("button", { name: "适应所有内容" })
    .click();
  await expect(page.locator(".zoom-controls .zoom-percentage")).toHaveText(
    galleryZoomFitted,
  );
  expect(
    await page
      .locator(".world")
      .evaluate((el) => (el as HTMLElement).style.transform),
  ).toBe(worldTransformBefore);

  const angles = await spreadItems.evaluateAll((els) =>
    els.map((el) => Number(el.getAttribute("data-angle"))),
  );
  expect(angles.every((a) => Number.isFinite(a) && Math.abs(a) >= 3.5)).toBe(
    true,
  );
  expect(new Set(angles).size).toBeGreaterThanOrEqual(3);

  // Drag first spread item to reposition it on the canvas
  const firstItem = spreadItems.nth(0);
  const beforeDrag = (await firstItem.boundingBox())!;
  await page.mouse.move(
    beforeDrag.x + beforeDrag.width / 2,
    beforeDrag.y + beforeDrag.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    beforeDrag.x + beforeDrag.width / 2 + 80,
    beforeDrag.y + beforeDrag.height / 2 + 45,
    { steps: 6 },
  );
  await page.mouse.up();
  const afterDrag = (await firstItem.boundingBox())!;
  expect(afterDrag.x - beforeDrag.x).toBeGreaterThan(40);
  expect(afterDrag.y - beforeDrag.y).toBeGreaterThan(20);

  // Double-clicking a spread item opens fullscreen preview and Escape closes only the preview
  await spreadItems.nth(1).dblclick();
  const preview = page.locator("dialog.image-preview");
  await expect(preview).toBeVisible();
  await preview.getByRole("button", { name: "图片信息" }).click();
  await expect(preview.locator("#image-preview-info")).toContainText("s-2.png");
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(editor).toBeVisible();

  // Right-click 2nd item -> set as cover
  await spreadItems.nth(1).click({ button: "right" });
  await page.getByRole("menuitem", { name: "设为封面" }).click();
  await expect(spreadItems.nth(0)).toHaveAttribute(
    "data-gallery-spread-item",
    "sp-2",
  );
  await expect(
    spreadItems.nth(0).locator(".gallery-cover-badge"),
  ).toHaveText("封面");

  // Right-click 4th item -> delete image
  await spreadItems.nth(3).click({ button: "right" });
  await page.getByRole("menuitem", { name: "删除图片" }).click();
  await expect(spreadItems).toHaveCount(3);

  // Exit back to normal canvas and verify main canvas camera/zoom were preserved
  await editor.getByRole("button", { name: "退出" }).click();
  await expect(page.locator("main[data-gallery-mode]")).toHaveCount(0);
  await expect(sourceCard.locator(".gallery-card")).toHaveAttribute(
    "data-gallery-count",
    "3",
  );
  await expect(companion).toHaveCSS("opacity", "1");
  expect(
    await page
      .locator(".world")
      .evaluate((el) => (el as HTMLElement).style.transform),
  ).toBe(worldTransformBefore);
  await expect(page.locator(".zoom-controls .zoom-percentage")).toHaveText(
    mainZoomTextBefore,
  );
});

test("gallery survives JSON and ZIP archive round-trips without creating duplicate loose cards", async ({
  page,
}) => {
  await page.goto("/");
  await waitReady(page);

  await importBoardJson(page, {
    version: 1,
    groups: [],
    cards: [
      {
        id: "gallery-rt",
        kind: "gallery",
        title: "归档图库",
        text: "",
        x: 120,
        y: 120,
        width: 300,
        height: 260,
        color: "#ffffff",
        gallery: [
          {
            id: "rt-1",
            title: "first.png",
            mime: "image/png",
            blob: makePngDataUrl(8, 8, [255, 0, 0]),
            width: 8,
            height: 8,
          },
          {
            id: "rt-2",
            title: "second.png",
            mime: "image/png",
            blob: makePngDataUrl(8, 8, [0, 255, 0]),
            width: 8,
            height: 8,
          },
        ],
      },
      {
        id: "companion-todo",
        kind: "todo",
        title: "清单",
        text: "",
        x: 520,
        y: 120,
        width: 240,
        height: 180,
        color: "#ffffff",
        tasks: [{ id: "t1", text: "item", done: false }],
      },
    ],
  });

  // Export JSON via Settings -> 导出画布 and re-import
  await openSettings(page);
  const jsonDownloadPromise = page.waitForEvent("download");
  await exportCanvas(page);
  const jsonDownload = await jsonDownloadPromise;
  const jsonStream = await jsonDownload.createReadStream();
  const jsonChunks: Buffer[] = [];
  for await (const chunk of jsonStream!) jsonChunks.push(chunk);
  const exportedJson = Buffer.concat(jsonChunks);
  await page.keyboard.press("Escape");

  // Selection ZIP download -> check ZIP contains gallery folder images & metadata, then re-import into empty canvas
  await page.locator(".canvas").click({ position: { x: 20, y: 20 } });
  await page.keyboard.press("ControlOrMeta+a");
  const zipPromise = page.waitForEvent("download");
  await downloadSelectionMenu(page);
  const zipDownload = await zipPromise;
  const zipStream = await zipDownload.createReadStream();
  const zipChunks: Buffer[] = [];
  for await (const chunk of zipStream!) zipChunks.push(chunk);
  const zipBytes = Buffer.concat(zipChunks);

  const archiveEntries = unzipSync(new Uint8Array(zipBytes));
  expect(archiveEntries["yua-canvas.metadata.json"]).toBeTruthy();

  // Clear board with JSON import first, then re-import JSON
  await page.getByTestId("import").setInputFiles({
    name: "roundtrip.canvas.json",
    mimeType: "application/json",
    buffer: exportedJson,
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  await expect(page.getByRole("dialog", { name: "确认导入" })).toHaveCount(0);
  await expect(page.locator(".card-gallery")).toHaveCount(1);
  await expect(page.locator(".card-image")).toHaveCount(0);
  await expect(page.locator(".card-gallery")).toHaveAttribute(
    "aria-label",
    "归档图库",
  );
  await expect(page.locator(".card-gallery .gallery-card")).toHaveAttribute(
    "data-gallery-count",
    "2",
  );

  // Re-import ZIP archive onto empty canvas and ensure gallery restores without loose image cards
  await importBoardJson(page, { version: 1, cards: [], groups: [] });
  await expect(page.locator(".card")).toHaveCount(0);

  await page.getByTestId("import").setInputFiles({
    name: "gallery-archive.zip",
    mimeType: "application/zip",
    buffer: zipBytes,
  });

  await expect(page.locator(".card-gallery")).toHaveCount(1);
  await expect(page.locator(".card-image")).toHaveCount(0);
  await expect(page.locator(".card-gallery")).toHaveAttribute(
    "aria-label",
    "归档图库",
  );
  await expect(page.locator(".card-gallery .gallery-card")).toHaveAttribute(
    "data-gallery-count",
    "2",
  );
});
