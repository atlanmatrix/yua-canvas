import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { pdfFixture } from "./pdf-fixture.mjs";

const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const camera = (page: Page) =>
  page.locator(".world").evaluate((el) => {
    const m = new DOMMatrix(getComputedStyle(el).transform);
    return { x: m.e, y: m.f, z: m.a };
  });

const cardPos = (page: Page, id: string) =>
  page.locator(`.card[data-card-id="${id}"]`).evaluate((el) => ({
    left: parseFloat((el as HTMLElement).style.left),
    top: parseFloat((el as HTMLElement).style.top),
  }));

async function importBoard(page: Page, board: unknown) {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await page.getByTestId("import").setInputFiles({
    name: "non-active.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(board)),
  });
  await page.getByRole("button", { name: "确认替换", exact: true }).click();
  await page.getByRole("button", { name: "关闭提示", exact: true }).click();
  await page.mouse.click(5, 500);
}

test("blank canvas drag pans by default; Shift+drag and V mode marquee-select", async ({
  page,
}) => {
  await importBoard(page, {
    version: 1,
    groups: [],
    cards: [
      {
        id: "n1",
        kind: "text",
        title: "",
        text: "Alpha",
        x: 200,
        y: 160,
        width: 180,
        height: 100,
        color: "#ffffff",
      },
      {
        id: "n2",
        kind: "text",
        title: "",
        text: "Beta",
        x: 460,
        y: 160,
        width: 180,
        height: 100,
        color: "#ffffff",
      },
    ],
  });

  // Plain left-drag on blank canvas pans without creating a marquee.
  const start = await camera(page);
  await page.mouse.move(760, 420);
  await page.mouse.down();
  await page.mouse.move(860, 490, { steps: 6 });
  await expect(page.locator(".marquee")).toHaveCount(0);
  await page.mouse.up();
  const afterPan = await camera(page);
  expect(afterPan.x - start.x).toBeCloseTo(100, 0);
  expect(afterPan.y - start.y).toBeCloseTo(70, 0);

  // Shift + left-drag marquee-selects cards.
  const b1 = (await page.locator('[data-card-id="n1"]').boundingBox())!;
  const b2 = (await page.locator('[data-card-id="n2"]').boundingBox())!;
  await page.keyboard.down("Shift");
  await page.mouse.move(b1.x - 20, b1.y - 20);
  await page.mouse.down();
  await page.mouse.move(b2.x + b2.width + 20, b2.y + b2.height + 20, {
    steps: 6,
  });
  await expect(page.locator(".marquee")).toBeVisible();
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await expect(page.locator(".card.selected")).toHaveCount(2);

  // Clicking blank canvas clears selection.
  await page.mouse.click(50, 500);
  await expect(page.locator(".card.selected")).toHaveCount(0);

  // V enters marquee mode; dragging selects; Escape returns to browse pan.
  await page.keyboard.press("v");
  await page.mouse.move(b1.x - 20, b1.y - 20);
  await page.mouse.down();
  await page.mouse.move(b1.x + b1.width + 20, b1.y + b1.height + 20, {
    steps: 6,
  });
  await expect(page.locator(".marquee")).toBeVisible();
  await page.mouse.up();
  await expect(page.locator(".card.selected")).toHaveCount(1);

  await page.keyboard.press("Escape");
  await expect(page.locator(".card.selected")).toHaveCount(0);
  const beforeResetPan = await camera(page);
  await page.mouse.move(760, 420);
  await page.mouse.down();
  await page.mouse.move(700, 380, { steps: 6 });
  await expect(page.locator(".marquee")).toHaveCount(0);
  await page.mouse.up();
  const afterResetPan = await camera(page);
  expect(afterResetPan.x - beforeResetPan.x).toBeCloseTo(-60, 0);
  expect(afterResetPan.y - beforeResetPan.y).toBeCloseTo(-40, 0);
});

test("dragging unselected card surfaces pans the canvas without moving cards or triggering inner controls", async ({
  page,
}) => {
  await importBoard(page, {
    version: 1,
    groups: [],
    cards: [
      {
        id: "md",
        kind: "file",
        title: "tasks.md",
        text: "",
        mime: "text/markdown",
        blob:
          "data:text/markdown;base64," +
          Buffer.from("- [ ] 未激活任务\n").toString("base64"),
        editableFile: true,
        x: 100,
        y: 120,
        width: 260,
        height: 150,
        color: "#ffffff",
      },
      {
        id: "todo",
        kind: "todo",
        title: "清单",
        text: "",
        tasks: [{ id: "t1", text: "待办项", done: false }],
        x: 400,
        y: 120,
        width: 240,
        height: 150,
        color: "#ffffff",
      },
      {
        id: "calc",
        kind: "calculator",
        title: "计算器",
        text: "{}",
        x: 680,
        y: 120,
        width: 280,
        height: 220,
        color: "#ffffff",
      },
      {
        id: "sub",
        kind: "canvas",
        title: "子画布",
        text: "",
        canvas: { version: 1, cards: [], groups: [] },
        x: 100,
        y: 340,
        width: 240,
        height: 180,
        color: "#ffffff",
      },
    ],
  });

  // Also test unselected XLSX card loaded from fixture
  const xlsxBuf = await readFile("tests/fixtures/名单.xlsx");
  await page.getByTestId("files").setInputFiles({
    name: "名单.xlsx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: xlsxBuf,
  });
  await expect(page.locator('.card-file[aria-label="名单.xlsx"]')).toBeVisible();
  await page.mouse.click(5, 550);

  for (const selector of [
    '[data-card-id="md"]',
    '[data-card-id="todo"]',
    '[data-card-id="calc"]',
    '[data-card-id="sub"]',
    '.card-file[aria-label="名单.xlsx"]',
  ]) {
    const card = page.locator(selector).first();
    const id = (await card.getAttribute("data-card-id"))!;
    await expect(card).not.toHaveAttribute("data-card-interactive", "true");
    const box = (await card.boundingBox())!;
    const camBefore = await camera(page);
    const posBefore = await cardPos(page, id);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 24, {
      steps: 6,
    });
    await page.mouse.up();
    const camAfter = await camera(page);
    expect(camAfter.x - camBefore.x).toBeCloseTo(40, 0);
    expect(camAfter.y - camBefore.y).toBeCloseTo(24, 0);
    expect(await cardPos(page, id)).toEqual(posBefore);
    await expect(card).not.toHaveClass(/selected/);
  }

  // Ensure neither checkbox nor subcanvas button activated.
  await expect(page.locator('[data-card-id="md"] input[type="checkbox"]')).not.toBeChecked();
  await expect(page.locator('[data-card-id="todo"] input[type="checkbox"]')).not.toBeChecked();
  await expect(page.getByRole("navigation", { name: "画布路径" })).toHaveCount(0);

  // Single-click selects and activates card; subsequent drag moves the card.
  const todo = page.locator('[data-card-id="todo"]');
  const todoPosBefore = await cardPos(page, "todo");
  await todo.click();
  await expect(todo).toHaveAttribute("data-card-interactive", "true");
  const tb = (await todo.boundingBox())!;
  const camBeforeMove = await camera(page);
  await page.mouse.move(tb.x + tb.width / 2, tb.y + 20);
  await page.mouse.down();
  await page.mouse.move(tb.x + tb.width / 2 + 50, tb.y + 50, { steps: 6 });
  await page.mouse.up();
  expect(await camera(page)).toEqual(camBeforeMove);
  const todoPosAfter = await cardPos(page, "todo");
  expect(todoPosAfter.left - todoPosBefore.left).toBeCloseTo(
    50 / camBeforeMove.z,
    0,
  );
  expect(todoPosAfter.top - todoPosBefore.top).toBeCloseTo(
    30 / camBeforeMove.z,
    0,
  );
});

test("wheel over unselected scrollable card pans canvas; selecting enables native inner scroll", async ({
  page,
}) => {
  const longText = Array.from(
    { length: 45 },
    (_, i) => `第 ${i + 1} 行：用于验证未选中滚动穿透与选中后原生滚动。`,
  ).join("\n");
  await importBoard(page, {
    version: 1,
    groups: [],
    cards: [
      {
        id: "scroll",
        kind: "file",
        title: "long.txt",
        text: "",
        mime: "text/plain",
        blob:
          "data:text/plain;base64," + Buffer.from(longText).toString("base64"),
        editableFile: true,
        x: 220,
        y: 160,
        width: 320,
        height: 200,
        color: "#ffffff",
      },
    ],
  });

  const card = page.locator('[data-card-id="scroll"]');
  const scroller = card.locator(".file-content-thumbnail");
  await expect(scroller).toBeVisible();
  const box = (await card.boundingBox())!;

  const camBefore = await camera(page);
  await page.mouse.move(box.x + 120, box.y + 100);
  await page.mouse.wheel(0, 120);
  await expect.poll(async () => (await camera(page)).y).toBeCloseTo(camBefore.y - 120, 0);
  expect(await scroller.evaluate((el) => el.scrollTop)).toBe(0);

  // Select card -> wheel scrolls inner content without panning canvas.
  await card.click();
  await expect(card).toHaveAttribute("data-card-interactive", "true");
  const camSelected = await camera(page);
  await page.mouse.move(box.x + 120, box.y + 100);
  await page.mouse.wheel(0, 140);
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(await camera(page)).toEqual(camSelected);
});

test("double-clicking an unselected Markdown or TODO card over a checkbox enters edit mode without toggling it", async ({
  page,
}) => {
  await importBoard(page, {
    version: 1,
    groups: [],
    cards: [
      {
        id: "todo",
        kind: "todo",
        title: "双击测试",
        text: "",
        tasks: [{ id: "t1", text: "不要误勾选", done: false }],
        x: 180,
        y: 160,
        width: 260,
        height: 160,
        color: "#ffffff",
      },
      {
        id: "md",
        kind: "file",
        title: "check.md",
        text: "",
        mime: "text/markdown",
        blob:
          "data:text/markdown;base64," +
          Buffer.from("- [ ] Markdown 任务\n").toString("base64"),
        editableFile: true,
        x: 520,
        y: 160,
        width: 300,
        height: 160,
        color: "#ffffff",
      },
    ],
  });

  const todoBox = (await page.locator('[data-card-id="todo"] input[type="checkbox"]').boundingBox())!;
  await page.mouse.dblclick(todoBox.x + todoBox.width / 2, todoBox.y + todoBox.height / 2);
  await expect(page.locator('[data-card-id="todo"]')).toHaveClass(/canvas-editing/);
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-card-id="todo"] input[type="checkbox"]')).not.toBeChecked();

  const mdBox = (await page.locator('[data-card-id="md"] input[type="checkbox"]').boundingBox())!;
  await page.mouse.dblclick(mdBox.x + mdBox.width / 2, mdBox.y + mdBox.height / 2);
  await expect(page.locator('[data-card-id="md"]')).toHaveClass(/canvas-editing/);
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-card-id="md"] input[type="checkbox"]')).not.toBeChecked();
});

test("hovering unselected cards keeps chrome hidden; selecting reveals toolbar, ports, anchors, and PDF controls; connecting shows target ports", async ({
  page,
}) => {
  const pdf = pdfFixture(2);
  await importBoard(page, {
    version: 1,
    groups: [],
    cards: [
      {
        id: "img",
        kind: "image",
        title: "pic.png",
        text: "",
        mime: "image/png",
        blob: TINY_PNG_DATA_URL,
        anchors: [{ id: "a1", x: 0.5, y: 0.5 }],
        x: 140,
        y: 160,
        width: 220,
        height: 160,
        color: "#ffffff",
      },
      {
        id: "doc",
        kind: "file",
        title: "doc.pdf",
        text: "",
        mime: "application/pdf",
        blob: "data:application/pdf;base64," + pdf.toString("base64"),
        x: 460,
        y: 160,
        width: 260,
        height: 300,
        color: "#ffffff",
      },
    ],
  });

  const img = page.locator('[data-card-id="img"]');
  const doc = page.locator('[data-card-id="doc"]');
  await img.hover();
  await expect(img.locator(".card-toolbar")).toHaveCSS("opacity", "0");
  await expect(img.locator(".port-e")).toHaveCSS("opacity", "0");
  await expect(img.locator(".image-anchor-port")).toHaveCSS("opacity", "0");
  await doc.hover();
  await expect(doc.locator(".pdf-page-controls")).toHaveCSS("opacity", "0");

  // Select img -> toolbar, ports, and image anchor become visible and interactive.
  await img.click();
  await expect(img.locator(".card-toolbar")).toHaveCSS("opacity", "1");
  await expect(img.locator(".port-e")).toHaveCSS("opacity", "1");
  await expect(img.locator(".image-anchor-port")).toHaveCSS("opacity", "1");

  // Start dragging connection from img's east port -> doc's ports appear while connecting.
  const port = (await img.locator(".port-e").boundingBox())!;
  await page.mouse.move(port.x + port.width / 2, port.y + port.height / 2);
  await page.mouse.down();
  await page.mouse.move(port.x + 80, port.y, { steps: 4 });
  await expect(doc.locator(".port-w")).toHaveCSS("opacity", "1");
  await page.mouse.up();

  // Select doc -> PDF controls become visible.
  await doc.click();
  await expect(doc.locator(".pdf-page-controls")).toHaveCSS("opacity", "1");
});

test("multi-select drags all selected cards and single-click narrows to one active card", async ({
  page,
}) => {
  await importBoard(page, {
    version: 1,
    groups: [],
    cards: [
      {
        id: "m1",
        kind: "text",
        title: "",
        text: "One",
        x: 160,
        y: 160,
        width: 180,
        height: 100,
        color: "#ffffff",
      },
      {
        id: "m2",
        kind: "text",
        title: "",
        text: "Two",
        x: 420,
        y: 160,
        width: 180,
        height: 100,
        color: "#ffffff",
      },
    ],
  });

  const c1 = page.locator('[data-card-id="m1"]');
  const c2 = page.locator('[data-card-id="m2"]');
  await c1.click();
  await page.keyboard.down("Shift");
  await c2.click();
  await page.keyboard.up("Shift");
  await expect(page.locator(".card.selected")).toHaveCount(2);
  // Multi-selected cards are not individually active for inner interaction.
  await expect(c1).not.toHaveAttribute("data-card-interactive", "true");
  await expect(c2).not.toHaveAttribute("data-card-interactive", "true");

  const cam = await camera(page);
  const p1Before = await cardPos(page, "m1");
  const p2Before = await cardPos(page, "m2");
  const b1 = (await c1.boundingBox())!;
  await page.mouse.move(b1.x + 60, b1.y + 40);
  await page.mouse.down();
  await page.mouse.move(b1.x + 110, b1.y + 70, { steps: 6 });
  await page.mouse.up();
  const p1After = await cardPos(page, "m1");
  const p2After = await cardPos(page, "m2");
  expect(p1After.left - p1Before.left).toBeCloseTo(50 / cam.z, 0);
  expect(p2After.left - p2Before.left).toBeCloseTo(50 / cam.z, 0);

  // Clicking one selected card without dragging narrows selection and activates it.
  await c1.click();
  await expect(page.locator(".card.selected")).toHaveCount(1);
  await expect(c1).toHaveAttribute("data-card-interactive", "true");
});

test("dropping an image file onto an unselected gallery card still adds it", async ({
  page,
}) => {
  await importBoard(page, {
    version: 1,
    groups: [],
    cards: [
      {
        id: "gal",
        kind: "gallery",
        title: "图库",
        text: "",
        x: 200,
        y: 160,
        width: 280,
        height: 220,
        color: "#ffffff",
        gallery: [],
      },
    ],
  });

  const gal = page.locator('[data-card-id="gal"]');
  await expect(gal).not.toHaveClass(/selected/);
  await gal.evaluate((el, dataUrl) => {
    const bin = atob(dataUrl.split(",")[1]);
    const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    const file = new File([bytes], "dropped.png", { type: "image/png" });
    const dt = new DataTransfer();
    dt.items.add(file);
    el.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
    el.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, TINY_PNG_DATA_URL);
  await expect(gal.locator(".gallery-card")).toHaveAttribute("data-gallery-count", "1");
});

test.describe("touch non-active card interaction", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 900, height: 700 },
  });
  test("1-finger drag on unselected scrollable card pans canvas; tap selects; drag after selection scrolls", async ({
    page,
  }) => {
    const longText = Array.from(
      { length: 45 },
      (_, i) => `触屏行 ${i + 1}：先选中再滚动。`,
    ).join("\n");
    await importBoard(page, {
      version: 1,
      groups: [],
      cards: [
        {
          id: "tscroll",
          kind: "file",
          title: "touch.txt",
          text: "",
          mime: "text/plain",
          blob:
            "data:text/plain;base64," + Buffer.from(longText).toString("base64"),
          editableFile: true,
          x: 160,
          y: 120,
          width: 320,
          height: 200,
          color: "#ffffff",
        },
      ],
    });

    const card = page.locator('[data-card-id="tscroll"]');
    const scroller = card.locator(".file-content-thumbnail");
    const box = (await card.boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const camBefore = await camera(page);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ id: 1, x: box.x + 120, y: box.y + 140 }],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ id: 1, x: box.x + 120, y: box.y + 60 }],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    const camAfterPan = await camera(page);
    expect(camAfterPan.y - camBefore.y).toBeCloseTo(-80, 0);
    expect(await scroller.evaluate((el) => el.scrollTop)).toBe(0);

    // Tap selects the card; next upward swipe scrolls inside the card.
    const box2 = (await card.boundingBox())!;
    await card.tap();
    await expect(card).toHaveAttribute("data-card-interactive", "true");
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ id: 1, x: box2.x + 120, y: box2.y + 140 }],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ id: 1, x: box2.x + 120, y: box2.y + 60 }],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await camera(page)).toEqual(camAfterPan);
    await cdp.detach();
  });
});
