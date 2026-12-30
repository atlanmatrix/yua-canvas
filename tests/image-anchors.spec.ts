import { openSettings, exportCanvas } from "./settings-helper.mjs";
import { test, expect, type Page, type Locator } from "@playwright/test";

const SAMPLE_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==";

async function setupImageAndNote(page: Page) {
  await page.goto("/");
  await page.getByTestId("import").setInputFiles({
    name: "image-anchors.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        groups: [],
        cards: [
          {
            id: "photo",
            kind: "image",
            title: "示例图片.png",
            text: "",
            x: 100,
            y: 120,
            width: 240,
            height: 240,
            displayMode: "custom",
            customSize: { width: 240, height: 240 },
            contentAspectRatio: 1,
            color: "#ffffff",
            mime: "image/png",
            blob: SAMPLE_PNG,
          },
          {
            id: "note",
            kind: "file",
            title: "外部说明",
            text: "",
            mime: "text/plain",
            editableFile: true,
            blob:
              "data:text/plain;base64," +
              Buffer.from("外部说明").toString("base64"),
            x: 520,
            y: 160,
            width: 180,
            height: 90,
            displayMode: "custom",
            customSize: { width: 180, height: 90 },
            color: "#ffffff",
          },
        ],
      }),
    ),
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  await expect(page.getByTestId("card")).toHaveCount(2);
}

async function dragConnect(page: Page, from: Locator, to: Locator) {
  await from.locator("..").click();
  await expect(from).toHaveCSS("opacity", "1");
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 });
  await page.mouse.up();
}

async function backup(page: Page) {
  const e = page.waitForEvent("download");
  await openSettings(page);
  await exportCanvas(page);
  const d = await e;
  const s = await d.createReadStream();
  const chunks: Buffer[] = [];
  for await (const c of s!) chunks.push(c);
  return Buffer.concat(chunks);
}

test("image card right-click adds an anchor at the clicked point, connects to external cards, follows move/resize, and persists", async ({
  page,
}) => {
  await setupImageAndNote(page);
  const photo = page.locator('.card[data-card-id="photo"]');
  const note = page.locator('.card[data-card-id="note"]');

  // Non-image card does not show "添加锚点".
  await note.click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "添加锚点" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Right-click at (30%, 40%) of the image card and add an anchor.
  const box = (await photo.boundingBox())!;
  const clickX = box.x + box.width * 0.3;
  const clickY = box.y + box.height * 0.4;
  await page.mouse.click(clickX, clickY, { button: "right" });
  await page.getByRole("menuitem", { name: "添加锚点", exact: true }).click();

  const anchor = photo.locator(".image-anchor-port");
  await expect(anchor).toHaveCount(1);
  await expect(anchor).toBeVisible();

  const anchorBox = (await anchor.boundingBox())!;
  expect(Math.abs(anchorBox.x + anchorBox.width / 2 - clickX)).toBeLessThan(4);
  expect(Math.abs(anchorBox.y + anchorBox.height / 2 - clickY)).toBeLessThan(4);

  // Drag from image anchor to external card's west port.
  await dragConnect(page, anchor, note.locator(".port-w"));

  // Connection visual path renders above cards in the anchor overlay layer,
  // while hit path remains clickable in the canvas.
  const path = page.locator(".connection-anchor-layer .connection-path:not(.draft)");
  await expect(path).toHaveCount(1);
  const initialD = (await path.getAttribute("d"))!;
  expect(initialD).toMatch(/^M .* C /);

  // Verify the path starts right at the anchor's center in screen coordinates.
  const startPoint = await path.evaluate((el: SVGPathElement) => {
    const pt = el.getPointAtLength(0).matrixTransform(el.getScreenCTM()!);
    return { x: pt.x, y: pt.y };
  });
  expect(Math.abs(startPoint.x - clickX)).toBeLessThan(3);
  expect(Math.abs(startPoint.y - clickY)).toBeLessThan(3);

  // Moving the image moves both the anchor and the connection start point.
  await photo.click({ position: { x: 180, y: 180 } });
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.75);
  await page.mouse.down();
  await page.mouse.move(
    box.x + box.width * 0.75 + 40,
    box.y + box.height * 0.75 + 30,
    { steps: 6 },
  );
  await page.mouse.up();
  await expect(path).not.toHaveAttribute("d", initialD);

  // Resizing the image keeps the anchor at the same normalized spot and updates the connection.
  await photo.click({ position: { x: 180, y: 180 } });
  const resizeHandle = (await photo.getByTestId("card-resize-se").boundingBox())!;
  const beforeResizeD = (await path.getAttribute("d"))!;
  await page.mouse.move(
    resizeHandle.x + resizeHandle.width / 2,
    resizeHandle.y + resizeHandle.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    resizeHandle.x + resizeHandle.width / 2 + 80,
    resizeHandle.y + resizeHandle.height / 2 + 80,
    { steps: 6 },
  );
  await page.mouse.up();
  await expect(path).not.toHaveAttribute("d", beforeResizeD);
  const resizedPhotoBox = (await photo.boundingBox())!;
  const resizedAnchorBox = (await anchor.boundingBox())!;
  expect(
    Math.abs(
      (resizedAnchorBox.x + resizedAnchorBox.width / 2 - resizedPhotoBox.x) /
        resizedPhotoBox.width -
        0.3,
    ),
  ).toBeLessThan(0.03);
  expect(
    Math.abs(
      (resizedAnchorBox.y + resizedAnchorBox.height / 2 - resizedPhotoBox.y) /
        resizedPhotoBox.height -
        0.4,
    ),
  ).toBeLessThan(0.03);

  // Reload persists anchor and connection from IndexedDB.
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator('.card[data-card-id="photo"] .image-anchor-port')).toHaveCount(1);
  await expect(page.locator(".connection-anchor-layer .connection-path:not(.draft)")).toHaveCount(1);

  // Backup export & re-import preserves anchor and anchor connection.
  const bytes = await backup(page);
  const data = JSON.parse(bytes.toString());
  expect(data.cards.find((c: any) => c.id === "photo").anchors).toHaveLength(1);
  expect(data.connections[0].from.anchor).toBe(
    data.cards.find((c: any) => c.id === "photo").anchors[0].id,
  );
  await page.getByTestId("import").setInputFiles({
    name: "restore-anchors.json",
    mimeType: "application/json",
    buffer: bytes,
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  await expect(page.locator('.card[data-card-id="photo"] .image-anchor-port')).toHaveCount(1);
  await expect(page.locator(".connection-anchor-layer .connection-path:not(.draft)")).toHaveCount(1);
});

test("image anchor behaves like border ports for inbound drag, keyboard connection, duplication, and deletion with undo", async ({
  page,
}) => {
  await setupImageAndNote(page);
  const photo = page.locator('.card[data-card-id="photo"]');
  const note = page.locator('.card[data-card-id="note"]');

  // Add an anchor on the image.
  const box = (await photo.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.65, box.y + box.height * 0.55, {
    button: "right",
  });
  await page.getByRole("menuitem", { name: "添加锚点", exact: true }).click();
  const anchor = photo.locator(".image-anchor-port");
  await expect(anchor).toHaveCount(1);

  // Connect FROM external card's border port TO the image anchor.
  await dragConnect(page, note.locator(".port-w"), anchor);
  const path = page.locator(".connection-anchor-layer .connection-path:not(.draft)");
  await expect(path).toHaveCount(1);

  // Also test keyboard target picker: connect from image anchor to external card's north port.
  await anchor.focus();
  await page.keyboard.press("Enter");
  const picker = page.getByRole("dialog", { name: "选择连线目标" });
  await expect(picker).toBeVisible();
  await picker.getByRole("combobox").click();
  await picker.getByRole("option", { name: "连接 外部说明 n", exact: true }).click();
  await picker.getByRole("button", { name: "连接", exact: true }).click();
  await expect(path).toHaveCount(2);

  // Selecting both cards and duplicating remaps anchor IDs and preserves both anchor connections.
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+d");
  await expect(page.getByTestId("card")).toHaveCount(4);
  await expect(page.locator(".image-anchor-port")).toHaveCount(2);
  await expect(path).toHaveCount(4);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.getByTestId("card")).toHaveCount(2);
  await expect(path).toHaveCount(2);

  // Right-click the anchor itself -> "删除锚点" removes the anchor and prunes its connections.
  await anchor.click({ button: "right" });
  await page.getByRole("menuitem", { name: "删除锚点", exact: true }).click();
  await expect(anchor).toHaveCount(0);
  await expect(path).toHaveCount(0);

  // Undo restores both the anchor and its connections.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(anchor).toHaveCount(1);
  await expect(path).toHaveCount(2);

  // Pressing Delete while focused on the anchor also removes it.
  await anchor.focus();
  await page.keyboard.press("Delete");
  await expect(anchor).toHaveCount(0);
  await expect(path).toHaveCount(0);
});

test("anchor connections support style menu, reconnection, and survive masking or small display mode", async ({
  page,
}) => {
  await setupImageAndNote(page);
  const photo = page.locator('.card[data-card-id="photo"]');
  const note = page.locator('.card[data-card-id="note"]');

  // Add two anchors at different positions on the image.
  const box = (await photo.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.3, {
    button: "right",
  });
  await page.getByRole("menuitem", { name: "添加锚点", exact: true }).click();
  await page.mouse.click(box.x + box.width * 0.75, box.y + box.height * 0.7, {
    button: "right",
  });
  await page.getByRole("menuitem", { name: "添加锚点", exact: true }).click();

  const anchors = photo.locator(".image-anchor-port");
  await expect(anchors).toHaveCount(2);

  // Connect anchor 1 to note's west port.
  await dragConnect(page, anchors.nth(0), note.locator(".port-w"));
  const anchorPath = page.locator(
    ".connection-anchor-layer .connection-path:not(.draft)",
  );
  const hit = page.locator(".connection-hit");
  await expect(anchorPath).toHaveCount(1);

  // Open connection style menu via keyboard and switch to elbow routing.
  await page.keyboard.press("Escape");
  await hit.focus();
  await expect(anchorPath).toHaveCSS("stroke-width", "3.5px");
  await hit.press("Shift+F10");
  await page.getByRole("menuitemradio", { name: "折线", exact: true }).click();
  await expect(anchorPath).toHaveAttribute("d", /^M .* L /);

  // Select the connection and drag the start reconnect handle from anchor 1 to anchor 2.
  await hit.press("Enter");
  const startHandle = page.getByRole("button", { name: "拖动连线起点" });
  await expect(startHandle).toBeVisible();
  const hBox = (await startHandle.boundingBox())!;
  const a2Box = (await anchors.nth(1).boundingBox())!;
  const beforeReconnectD = (await anchorPath.getAttribute("d"))!;
  await page.mouse.move(hBox.x + hBox.width / 2, hBox.y + hBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(a2Box.x + a2Box.width / 2, a2Box.y + a2Box.height / 2, {
    steps: 10,
  });
  await page.mouse.up();
  await expect(anchorPath).not.toHaveAttribute("d", beforeReconnectD);

  // Masking the image hides anchors and "添加锚点" without pruning the connection;
  // unmasking restores both anchors and the above-card anchor connection.
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5, {
    button: "right",
  });
  await page.getByRole("menuitem", { name: "遮罩" }).click();
  await expect(anchors).toHaveCount(0);
  await expect(page.locator(".connection-path:not(.draft)")).toHaveCount(1);
  await expect(anchorPath).toHaveCount(0);
  await photo.click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "添加锚点" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "取消遮罩" }).click();
  await expect(anchors).toHaveCount(2);
  await expect(anchorPath).toHaveCount(1);
});

test("hovering, clicking, double-clicking, and right-clicking a connection inside an image card activates the connection first while keeping the anchor port usable", async ({
  page,
}) => {
  await setupImageAndNote(page);
  const photo = page.locator('.card[data-card-id="photo"]');
  const note = page.locator('.card[data-card-id="note"]');

  // Place an anchor near the left interior of the image so a long segment of the
  // connection crosses over the image card itself.
  const photoBox = (await photo.boundingBox())!;
  await page.mouse.click(
    photoBox.x + photoBox.width * 0.2,
    photoBox.y + photoBox.height * 0.5,
    { button: "right" },
  );
  await page.getByRole("menuitem", { name: "添加锚点", exact: true }).click();
  const anchor = photo.locator(".image-anchor-port");
  await expect(anchor).toHaveCount(1);

  await dragConnect(page, anchor, note.locator(".port-w"));
  const path = page.locator(
    ".connection-anchor-layer .connection-path:not(.draft)",
  );
  const halo = page.locator(".connection-anchor-layer .connection-halo");
  await expect(path).toHaveCount(1);

  // Pick a point along the connection that is strictly inside the image card's bounds
  // and well outside the anchor dot itself.
  const insidePoint = await path.evaluate(
    (el: SVGPathElement, rect) => {
      const ctm = el.getScreenCTM()!;
      const total = el.getTotalLength();
      for (let d = 32; d < total; d += 8) {
        const pt = el.getPointAtLength(d).matrixTransform(ctm);
        if (
          pt.x > rect.x + 20 &&
          pt.x < rect.x + rect.width - 20 &&
          pt.y > rect.y + 10 &&
          pt.y < rect.y + rect.height - 10
        ) {
          return { x: pt.x, y: pt.y };
        }
      }
      return null;
    },
    photoBox,
  );
  expect(insidePoint).not.toBeNull();

  // Moving the mouse onto the connection inside the image card triggers hover immediately.
  await page.mouse.move(photoBox.x + 12, photoBox.y + 12);
  await expect(path).not.toHaveClass(/hovered/);
  await page.mouse.move(insidePoint!.x, insidePoint!.y);
  await expect(path).toHaveClass(/hovered/);
  await expect(halo).toHaveClass(/hovered/);

  // Clicking the connection inside the image card selects the connection, not the image.
  await page.mouse.click(insidePoint!.x, insidePoint!.y);
  await expect(path).toHaveClass(/selected/);
  await expect(photo).not.toHaveClass(/selected/);

  // Right-clicking the connection inside the image card opens the connection style menu.
  await page.mouse.click(insidePoint!.x, insidePoint!.y, { button: "right" });
  await expect(
    page.getByRole("menuitemradio", { name: "折线", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  // Double-clicking the connection inside the image card edits the connection label
  // instead of opening fullscreen image preview.
  await page.mouse.dblclick(insidePoint!.x, insidePoint!.y);
  const labelInput = page.getByRole("textbox", { name: "连线文字" });
  await expect(labelInput).toBeVisible();
  await expect(page.locator("dialog.image-preview")).toHaveCount(0);
  await labelInput.fill("图内连线");
  await labelInput.press("Enter");
  await expect(page.locator(".connection-label")).toHaveText("图内连线");

  // The anchor itself still accepts another inbound connection and right-click deletion.
  await dragConnect(page, note.locator(".port-s"), anchor);
  await expect(path).toHaveCount(2);
  await photo.click({ position: { x: 10, y: 10 } });
  await anchor.click({ button: "right" });
  await expect(
    page.getByRole("menuitem", { name: "删除锚点", exact: true }),
  ).toBeVisible();
});


