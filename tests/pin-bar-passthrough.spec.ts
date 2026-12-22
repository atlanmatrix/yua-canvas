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
  await expect(page.locator(".pin-dock")).toHaveAttribute("inert", "");
  await expect(pinBar.locator("button").first()).toHaveCSS(
    "pointer-events",
    "none",
  );
  await expect(page.locator(".pin-toggle-pill")).toHaveCSS(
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
  const togglePill = page.locator(".pin-toggle-pill");
  await expect(pinButton).toHaveCSS("pointer-events", "auto");
  await expect(togglePill).toHaveCSS("pointer-events", "auto");

  await page.getByTestId("schedule-entry").click();
  await expect(page.locator(".app.viewing-schedule")).toHaveCount(1);
  await expect(pinButton).toHaveCSS("pointer-events", "none");
  await expect(togglePill).toHaveCSS("pointer-events", "none");

  await page
    .locator(".schedule-page")
    .getByRole("button", { name: "关闭日程" })
    .click();
  await expect(page.locator(".app.viewing-schedule")).toHaveCount(0);
  await expect(pinButton).toHaveCSS("pointer-events", "auto");
  await expect(togglePill).toHaveCSS("pointer-events", "auto");
});

test("pin context menu includes 取消 Pin and supports undo", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await importBoard(page, [
    note("pinned-note", 100, 120, { pin: "待取消置顶" }),
    note("second-note", 340, 120, { pin: "保留置顶" }),
  ]);

  const pinBar = page.locator(".pin-bar");
  const targetBtn = pinBar.getByRole("button", {
    name: "待取消置顶",
    exact: true,
  });
  await targetBtn.click({ button: "right" });

  const pinMenu = page.getByRole("menu");
  await expect(pinMenu).toBeVisible();
  await expect(
    pinMenu.getByRole("group", { name: "Pin 颜色" }),
  ).toBeVisible();
  const unpinItem = pinMenu.getByRole("menuitem", {
    name: "取消 Pin",
    exact: true,
  });
  await expect(unpinItem).toBeVisible();
  await unpinItem.click();

  await expect(pinMenu).toHaveCount(0);
  await expect(targetBtn).toHaveCount(0);
  await expect(
    pinBar.getByRole("button", { name: "保留置顶", exact: true }),
  ).toBeVisible();

  await page.keyboard.press("ControlOrMeta+z");
  await expect(
    pinBar.getByRole("button", { name: "待取消置顶", exact: true }),
  ).toBeVisible();
});

test("long pin labels cap at 280px with ellipsis and show full text tooltip only when truncated", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const longName =
    "这是一个非常非常非常长的置顶项名称用来验证超过280像素时是否会使用省略号截断并在悬停时显示完整文本";
  const shortName = "短名称";
  await importBoard(page, [
    note("long-pin", 100, 120, { pin: longName }),
    note("short-pin", 100, 260, { pin: shortName }),
  ]);

  const pinBar = page.locator(".pin-bar");
  const longBtn = pinBar.getByRole("button", { name: longName, exact: true });
  const shortBtn = pinBar.getByRole("button", { name: shortName, exact: true });
  await expect(longBtn).toBeVisible();
  await expect(shortBtn).toBeVisible();

  const longMetrics = await longBtn.evaluate((btn) => {
    const span = btn.querySelector("span")!;
    const css = getComputedStyle(span);
    return {
      btnWidth: btn.getBoundingClientRect().width,
      textOverflow: css.textOverflow,
      scrollWidth: span.scrollWidth,
      clientWidth: span.clientWidth,
    };
  });
  expect(longMetrics.btnWidth).toBeLessThanOrEqual(280.5);
  expect(longMetrics.textOverflow).toBe("ellipsis");
  expect(longMetrics.scrollWidth).toBeGreaterThan(longMetrics.clientWidth);

  await longBtn.hover();
  const tooltip = page.getByRole("tooltip");
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toHaveText(longName);

  await page.mouse.move(20, 400);
  await expect(tooltip).toHaveCount(0);

  await shortBtn.hover();
  await page.waitForTimeout(450);
  await expect(tooltip).toHaveCount(0);
});

test("pin items render non-interactive Gaussian blur halos without blocking clicks underneath", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await importBoard(page, [
    note("pinned-note", 60, 120, { pin: "置顶项" }),
    note("under-pin", 600, 0, {
      width: 700,
      height: 560,
      text: "下方组件内容",
    }),
  ]);
  await alignUnderPinBehindPinBar(page);

  const haloStyles = await page
    .locator(".pin-bar .pin-bar-item")
    .first()
    .evaluate((el) => {
      const before = getComputedStyle(el, "::before");
      const bar = getComputedStyle(el.closest(".pin-bar")!);
      const btn = getComputedStyle(el.querySelector("button")!);
      return {
        before: {
          pointerEvents: before.pointerEvents,
          backdropFilter: before.backdropFilter,
          borderRadius: before.borderRadius,
          backgroundColor: before.backgroundColor,
          top: parseFloat(before.top),
          right: parseFloat(before.right),
          bottom: parseFloat(before.bottom),
          left: parseFloat(before.left),
        },
        barPadding: {
          top: parseFloat(bar.paddingTop),
          right: parseFloat(bar.paddingRight),
          bottom: parseFloat(bar.paddingBottom),
          left: parseFloat(bar.paddingLeft),
        },
        boxShadow: btn.boxShadow,
      };
    });
  expect(haloStyles.before.pointerEvents).toBe("none");
  expect(haloStyles.before.backdropFilter).toContain("blur(");
  expect(haloStyles.before.borderRadius).toBe("0px");
  expect(haloStyles.before.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(haloStyles.barPadding.left).toBeGreaterThanOrEqual(
    Math.abs(haloStyles.before.left),
  );
  expect(haloStyles.barPadding.right).toBeGreaterThanOrEqual(
    Math.abs(haloStyles.before.right),
  );
  expect(haloStyles.barPadding.top).toBeGreaterThanOrEqual(
    Math.abs(haloStyles.before.top),
  );
  expect(haloStyles.barPadding.bottom).toBeGreaterThanOrEqual(
    Math.abs(haloStyles.before.bottom),
  );
  expect(haloStyles.boxShadow).not.toBe("none");

  const pinBarBox = (await page.locator(".pin-bar").boundingBox())!;
  const btnBox = (await page.locator(".pin-bar button").first().boundingBox())!;
  const haloPoint = {
    x: btnBox.x - 10,
    y: btnBox.y + btnBox.height / 2,
  };
  expect(haloPoint.x).toBeGreaterThanOrEqual(pinBarBox.x);
  const hit = await hitCardIdAt(page, haloPoint.x, haloPoint.y);
  expect(hit.inPinBar).toBe(false);
  expect(hit.cardId).toBe("under-pin");
});

test("bottom pill collapses and expands pins, persists across reload, and stays visible when list overflows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await importBoard(
    page,
    Array.from({ length: 20 }, (_, i) =>
      note(`p-${i}`, 60, 120 + i * 20, { pin: `Pin项 ${i}` }),
    ),
  );

  const pinDock = page.locator(".pin-dock");
  const pinBar = page.locator(".pin-bar");
  const collapseBtn = pinDock.getByRole("button", {
    name: "收起 Pin",
    exact: true,
  });
  await expect(collapseBtn).toBeVisible();
  await expect(collapseBtn).toHaveAttribute("aria-expanded", "true");
  await expect(collapseBtn).toHaveCSS("border-radius", "999px");

  // Toggle pill remains visible below overflowing list
  const pinBarMetrics = await pinBar.evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  expect(pinBarMetrics.scrollHeight).toBeGreaterThan(
    pinBarMetrics.clientHeight + 20,
  );
  const pillBox = (await collapseBtn.boundingBox())!;
  expect(pillBox.y + pillBox.height).toBeLessThanOrEqual(500);

  // Open menu on a pin, then collapse — menu should dismiss cleanly
  await pinBar.getByRole("button", { name: "Pin项 0", exact: true }).click({
    button: "right",
  });
  await expect(page.getByRole("menu")).toBeVisible();
  await collapseBtn.click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(pinBar).toHaveCount(0);

  const expandBtn = pinDock.getByRole("button", {
    name: "展开 Pin",
    exact: true,
  });
  await expect(expandBtn).toBeVisible();
  await expect(expandBtn).toHaveAttribute("aria-expanded", "false");

  // Wait for imported board to persist to IndexedDB, then reload to confirm collapsed state
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await page.reload();
  await expect(expandBtn).toBeVisible();
  await expect(pinBar).toHaveCount(0);

  // Expand restores list and persists
  await expandBtn.click();
  await expect(pinBar).toBeVisible();
  await expect(collapseBtn).toBeVisible();
  await page.reload();
  await expect(pinBar).toBeVisible();
  await expect(collapseBtn).toBeVisible();
});
