import { expect, test, type Page } from "@playwright/test";

type TestCard = {
  id: string;
  kind: "text";
  title: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  pin?: string;
};

const note = (
  id: string,
  x: number,
  y: number,
  options: Partial<TestCard> = {},
): TestCard => ({
  id,
  kind: "text",
  title: "",
  text: id,
  x,
  y,
  width: 180,
  height: 100,
  color: "#ffffff",
  ...options,
});

async function importBoard(page: Page, cards: TestCard[]) {
  await page.goto("/");
  await page.getByTestId("import").setInputFiles({
    name: "pin-passthrough.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        groups: [],
        cards,
      }),
    ),
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  const closeToast = page.getByRole("button", { name: "关闭提示" });
  if (await closeToast.isVisible()) await closeToast.click();
  await expect(page.getByTestId("card")).toHaveCount(cards.length);
}

async function hitCardIdAt(page: Page, x: number, y: number) {
  return page.evaluate(
    ([px, py]) => {
      const el = document.elementFromPoint(px, py);
      return {
        tagName: el?.tagName.toLowerCase() ?? null,
        inPinBar: !!el?.closest(".pin-bar"),
        pinButton: !!el?.closest(".pin-bar button"),
        pinInput: !!el?.closest(".pin-bar input"),
        cardId: el?.closest<HTMLElement>("[data-card-id]")?.dataset.cardId ?? null,
      };
    },
    [x, y],
  );
}

async function alignUnderPinBehindPinBar(page: Page) {
  const zoomReset = page.locator(".zoom-percentage");
  if ((await zoomReset.textContent())?.trim() !== "100%") {
    await zoomReset.click();
    await expect(zoomReset).toHaveText("100%");
  }
  const pinBarBox = (await page.locator(".pin-bar").boundingBox())!;
  const underBox = (await page
    .locator('[data-card-id="under-pin"]')
    .boundingBox())!;
  const dx = pinBarBox.x - 120 - underBox.x;
  const dy = pinBarBox.y - 70 - underBox.y;
  const startX = 400;
  const startY = 350;
  await page.mouse.move(startX, startY);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(startX + dx, startY + dy, { steps: 10 });
  await page.mouse.up({ button: "right" });
}

test("empty areas inside .pin-bar pass pointer events through to underlying cards while pin items stay interactive", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const longPinName = "非常非常长的置顶名称用于撑宽右上角容器";
  const shortPinName = "短";
  await importBoard(page, [
    note("long-pin", 60, 120, { pin: longPinName }),
    note("short-pin", 60, 260, { pin: shortPinName }),
    note("under-pin", 600, 0, {
      width: 700,
      height: 560,
      text: "下方组件内容",
    }),
  ]);
  await alignUnderPinBehindPinBar(page);

  const pinBar = page.locator(".pin-bar");
  const underCard = page.locator('[data-card-id="under-pin"]');
  const longButton = pinBar.getByRole("button", {
    name: longPinName,
    exact: true,
  });
  const shortButton = pinBar.getByRole("button", {
    name: shortPinName,
    exact: true,
  });
  const pinIcon = pinBar.locator("> svg").first();

  await expect(pinBar).toBeVisible();
  await expect(longButton).toBeVisible();
  await expect(shortButton).toBeVisible();
  await expect(underCard).toBeVisible();

  const pinBarBox = (await pinBar.boundingBox())!;
  const longBox = (await longButton.boundingBox())!;
  const shortBox = (await shortButton.boundingBox())!;
  const iconBox = (await pinIcon.boundingBox())!;
  const underBoxBefore = (await underCard.boundingBox())!;

  const points = {
    leftOfShort: {
      x: pinBarBox.x + 12,
      y: shortBox.y + shortBox.height / 2,
    },
    dragStart: {
      x: pinBarBox.x + 30,
      y: shortBox.y + shortBox.height / 2,
    },
    gapBetweenButtons: {
      x: shortBox.x + shortBox.width / 2,
      y: (longBox.y + longBox.height + shortBox.y) / 2,
    },
    leftOfIcon: {
      x: pinBarBox.x + 12,
      y: iconBox.y + iconBox.height / 2,
    },
    onDecorativeIcon: {
      x: iconBox.x + iconBox.width / 2,
      y: iconBox.y + iconBox.height / 2,
    },
  };

  for (const pt of Object.values(points)) {
    expect(pt.x).toBeGreaterThanOrEqual(pinBarBox.x);
    expect(pt.x).toBeLessThanOrEqual(pinBarBox.x + pinBarBox.width);
    expect(pt.y).toBeGreaterThanOrEqual(pinBarBox.y);
    expect(pt.y).toBeLessThanOrEqual(pinBarBox.y + pinBarBox.height);

    expect(pt.x).toBeGreaterThanOrEqual(underBoxBefore.x);
    expect(pt.x).toBeLessThanOrEqual(underBoxBefore.x + underBoxBefore.width);
    expect(pt.y).toBeGreaterThanOrEqual(underBoxBefore.y);
    expect(pt.y).toBeLessThanOrEqual(underBoxBefore.y + underBoxBefore.height);

    for (const btnBox of [longBox, shortBox]) {
      const insideBtn =
        pt.x >= btnBox.x &&
        pt.x <= btnBox.x + btnBox.width &&
        pt.y >= btnBox.y &&
        pt.y <= btnBox.y + btnBox.height;
      expect(insideBtn).toBe(false);
    }

    const hit = await hitCardIdAt(page, pt.x, pt.y);
    expect(hit.inPinBar).toBe(false);
    expect(hit.cardId).toBe("under-pin");
  }

  // Click empty space to the left of short pin selects under-pin
  await page.mouse.click(points.leftOfShort.x, points.leftOfShort.y);
  await expect(underCard).toHaveClass(/selected/);

  // Right-click empty space opens the underlying card context menu (not Pin color menu)
  await page.mouse.click(points.leftOfShort.x, points.leftOfShort.y, {
    button: "right",
  });
  const cardMenu = page.getByRole("menu");
  await expect(cardMenu).toBeVisible();
  await expect(
    cardMenu.getByRole("menuitemradio", { name: "背景色：白色" }),
  ).toBeVisible();
  await expect(
    cardMenu.getByRole("group", { name: "Pin 颜色" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(cardMenu).toHaveCount(0);

  // Drag starting from empty space inside .pin-bar moves under-pin
  await page.mouse.move(points.dragStart.x, points.dragStart.y);
  await page.mouse.down();
  await page.mouse.move(points.dragStart.x - 80, points.dragStart.y + 60, {
    steps: 10,
  });
  await page.mouse.up();
  const underBoxAfter = (await underCard.boundingBox())!;
  expect(underBoxAfter.x).toBeCloseTo(underBoxBefore.x - 80, 0);
  expect(underBoxAfter.y).toBeCloseTo(underBoxBefore.y + 60, 0);

  // Pin items remain fully interactive: right-click opens Pin color menu
  await shortButton.click({ button: "right" });
  const pinMenu = page.getByRole("menu");
  await expect(pinMenu).toBeVisible();
  await expect(
    pinMenu.getByRole("group", { name: "Pin 颜色" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pinMenu).toHaveCount(0);

  // Click short pin selects short-pin card
  await shortButton.click();
  await expect(page.locator('[data-card-id="short-pin"]')).toHaveClass(
    /selected/,
  );

  // Double-click short pin opens input editor which remains interactive
  await shortButton.dblclick();
  const editor = pinBar.getByRole("textbox", { name: "Pin 名称" });
  await expect(editor).toBeVisible();
  const editorBox = (await editor.boundingBox())!;
  const editorHit = await hitCardIdAt(
    page,
    editorBox.x + editorBox.width / 2,
    editorBox.y + editorBox.height / 2,
  );
  expect(editorHit.pinInput).toBe(true);
  expect(editorHit.tagName).toBe("input");

  await editor.fill("短改名");
  await editor.press("Enter");
  await expect(
    pinBar.getByRole("button", { name: "短改名", exact: true }),
  ).toBeVisible();
});

test("overflowing .pin-bar scrolls on wheel over pin items while empty space passes wheel through", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  const cards: TestCard[] = [
    note("long-pin", 60, 80, {
      pin: "非常非常长的置顶名称用于撑宽右上角容器",
    }),
    ...Array.from({ length: 20 }, (_, i) =>
      note(`p-${i}`, 60, 120 + i * 20, { pin: `P${i}` }),
    ),
    note("under-pin", 600, 0, {
      width: 700,
      height: 560,
      text: "下方组件内容",
    }),
  ];
  await importBoard(page, cards);
  await alignUnderPinBehindPinBar(page);

  const pinBar = page.locator(".pin-bar");
  await expect(pinBar).toBeVisible();
  const scrollMetrics = await pinBar.evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
    scrollTop: el.scrollTop,
  }));
  expect(scrollMetrics.scrollHeight).toBeGreaterThan(
    scrollMetrics.clientHeight + 20,
  );
  expect(scrollMetrics.scrollTop).toBe(0);

  const firstShortBtn = pinBar.getByRole("button", { name: "P0", exact: true });
  const firstShortBox = (await firstShortBtn.boundingBox())!;
  await page.mouse.move(
    firstShortBox.x + firstShortBox.width / 2,
    firstShortBox.y + firstShortBox.height / 2,
  );
  await page.mouse.wheel(0, 180);

  await expect
    .poll(() => pinBar.evaluate((el) => el.scrollTop))
    .toBeGreaterThan(0);

  const scrollTopAfterPinWheel = await pinBar.evaluate((el) => el.scrollTop);
  const pinBarBox = (await pinBar.boundingBox())!;
  const visibleShortBtn = pinBar.getByRole("button", {
    name: "P5",
    exact: true,
  });
  const visibleShortBox = (await visibleShortBtn.boundingBox())!;
  const emptyPoint = {
    x: pinBarBox.x + 12,
    y: visibleShortBox.y + visibleShortBox.height / 2,
  };
  expect(emptyPoint.y).toBeGreaterThan(pinBarBox.y);
  expect(emptyPoint.y).toBeLessThan(pinBarBox.y + pinBarBox.height);

  const hit = await hitCardIdAt(page, emptyPoint.x, emptyPoint.y);
  expect(hit.inPinBar).toBe(false);
  expect(hit.cardId).toBe("under-pin");

  await page.mouse.move(emptyPoint.x, emptyPoint.y);
  await page.mouse.wheel(0, 180);
  await page.waitForTimeout(100);

  const scrollTopAfterEmptyWheel = await pinBar.evaluate((el) => el.scrollTop);
  expect(scrollTopAfterEmptyWheel).toBe(scrollTopAfterPinWheel);
});

test("focus mode keeps hidden pin items non-interactive and inert", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await importBoard(page, [
    note("pinned-note", 100, 120, { pin: "置顶项" }),
  ]);

  const pinBar = page.locator(".pin-bar");
  const pinButton = pinBar.getByRole("button", { name: "置顶项", exact: true });
  await expect(pinButton).toBeVisible();
  const pinButtonBox = (await pinButton.boundingBox())!;

  await page.locator(".canvas").click({
    button: "right",
    position: { x: 140, y: 150 },
  });
  await page.getByRole("menuitem", { name: "新建图表", exact: true }).hover();
  await page.getByRole("menuitem", { name: "流程图", exact: true }).click();
  await page.locator(".card-flowchart").dblclick();

  const editor = page.locator("main[data-flowchart-mode]");
  await expect(editor).toBeVisible();
  await expect(editor).toHaveAttribute("data-flowchart-mode", "active");

  await expect(pinBar).toHaveAttribute("inert", "");
  await expect(pinBar.locator("button").first()).toHaveCSS(
    "pointer-events",
    "none",
  );

  const hit = await hitCardIdAt(
    page,
    pinButtonBox.x + pinButtonBox.width / 2,
    pinButtonBox.y + pinButtonBox.height / 2,
  );
  expect(hit.inPinBar).toBe(false);
  expect(hit.pinButton).toBe(false);
});

test("schedule overlay disables pin item pointer events while open and restores them on close", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await importBoard(page, [
    note("pinned-note", 100, 120, { pin: "置顶项" }),
  ]);

  const pinButton = page.locator(".pin-bar button").first();
  await expect(pinButton).toHaveCSS("pointer-events", "auto");

  await page.getByTestId("schedule-entry").click();
  await expect(page.locator(".app.viewing-schedule")).toHaveCount(1);
  await expect(pinButton).toHaveCSS("pointer-events", "none");

  await page
    .locator(".schedule-page")
    .getByRole("button", { name: "关闭日程" })
    .click();
  await expect(page.locator(".app.viewing-schedule")).toHaveCount(0);
  await expect(pinButton).toHaveCSS("pointer-events", "auto");
});
