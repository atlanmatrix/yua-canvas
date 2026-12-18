import { test, expect, type Page } from "@playwright/test";
async function menu(page: Page, x = 720, y = 360) {
  await page.locator(".canvas").click({ button: "right", position: { x, y } });
  return page.getByRole("menuitem", { name: "新建", exact: true });
}
async function position(page: Page, x = 720, y = 360) {
  return page.locator(".world").evaluate(
    (el, p) => {
      const m = new DOMMatrix(getComputedStyle(el).transform);
      return { x: (p.x - m.e) / m.a, y: (p.y - m.f) / m.d };
    },
    { x, y },
  );
}
async function checkPosition(
  page: Page,
  kind: string,
  point: { x: number; y: number },
) {
  const item = page.locator(".card-" + kind).last();
  await expect(item).toBeVisible();
  const coords = await item.evaluate((el) => ({
    x: parseFloat((el as HTMLElement).style.left),
    y: parseFloat((el as HTMLElement).style.top),
  }));
  expect(coords.x).toBeCloseTo(point.x);
  expect(coords.y).toBeCloseTo(point.y);
}
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
});
test("context menus stay in bounds for keyboard or synthetic events without pointer coordinates", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page
    .locator(".canvas")
    .evaluate((el) =>
      el.dispatchEvent(
        new Event("contextmenu", { bubbles: true, cancelable: true }),
      ),
    );
  const menu = page.getByRole("menu", { exact: true });
  await expect(menu).toBeVisible();
  const bounds = await menu.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(8);
  expect(bounds!.y).toBeGreaterThanOrEqual(8);
  expect(errors.some((message) => message.includes("NaN"))).toBe(false);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
});
test("hover and click open all component types; text is created at zoomed right-click point", async ({
  page,
}) => {
  await page.getByRole("button", { name: "放大", exact: true }).click();
  const point = await position(page);
  const trigger = await menu(page);
  const popup = page.getByRole("menu");
  for (const label of ["新建内容", "内容操作", "画布层级"])
    await expect(
      popup.getByRole("group", { name: label, exact: true }),
    ).toBeVisible();
  await trigger.hover();
  const submenu = page.getByRole("menu", { name: "新建组件", exact: true });
  await expect(submenu.getByRole("menuitem")).toHaveText([
    /^文件N$/,
    "会议纪要",
    /^图片I$/,
    "图库",
    "Excel 表格",
    "Word 文档",
    "PPT 演示文稿",
    "Agent",
    "Miniature",
  ]);
  await trigger.click();
  await expect(submenu).toBeVisible();
  await submenu.getByRole("menuitem", { name: "文件", exact: true }).click();
  await page.getByRole("textbox", { name: "文件内容" }).fill("右键创建的文件");
  await page.keyboard.press("ControlOrMeta+Enter");
  await checkPosition(page, "file", point);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.getByTestId("card")).toHaveCount(0);
});
test("tools and diagrams are placed at the menu anchor and diagrams open full-screen on double-click", async ({
  page,
}) => {
  for (const [label, kind] of [
    ["任务", "todo"],
    ["Mermaid", "mermaid"],
    ["流程图", "flowchart"],
    ["思维导图", "mindmap"],
  ]) {
    const point = await position(page);
    await (await menu(page)).hover();
    await page
      .getByRole("menuitem", {
        name: kind === "todo" ? "新建工具" : "新建图表",
        exact: true,
      })
      .hover();
    await page
      .getByRole("menu", {
        name: kind === "todo" ? "新建工具组件" : "新建图表组件",
      })
      .getByRole("menuitem", { name: label, exact: true })
      .click();
    if (kind === "todo") {
      await page.getByRole("textbox", { name: "任务内容 1" }).fill("任务");
      await page.keyboard.press("ControlOrMeta+Enter");
    }
    if (kind === "flowchart") {
      const card = page.locator(".card-" + kind);
      const flowMode = page.locator("main[data-flowchart-mode]");
      await expect(flowMode).toHaveCount(0);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(card).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(card).toHaveCSS("box-shadow", "none");
      await card.dblclick();
      await expect(flowMode).toHaveAttribute("data-flowchart-mode", "active");
      await expect(page.locator(".flow-inline-stage")).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await flowMode.getByRole("button", { name: "退出", exact: true }).click();
      await expect(flowMode).toHaveCount(0);
    } else if (kind !== "todo") {
      const card = page.locator(".card-" + kind);
      const dialog = page.getByRole("dialog");
      await expect(dialog).toHaveCount(0);
      await expect(card).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(card).toHaveCSS("box-shadow", "none");
      await card.dblclick();
      await expect(dialog).toBeVisible();
      expect(await dialog.boundingBox()).toEqual({
        x: 0,
        y: 0,
        ...page.viewportSize(),
      });
      await dialog.getByRole("button", { name: "保存图表" }).click();
    }
    await checkPosition(page, kind, point);
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Delete");
  }
});
test("image picker preserves clicked position and original content", async ({
  page,
}) => {
  const image =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
  for (const [label, kind, file] of [
    [
      "图片",
      "image",
      {
        name: "pixel.png",
        mimeType: "image/png",
        buffer: Buffer.from(image, "base64"),
      },
    ],
  ] as const) {
    const x = kind === "image" ? 600 : 900,
      y = 360;
    const point = await position(page, x, y);
    await (await menu(page, x, y)).hover();
    const chooser = page.waitForEvent("filechooser");
    await page
      .getByRole("menu", { name: "新建组件" })
      .getByRole("menuitem", { name: label, exact: true })
      .click();
    await (await chooser).setFiles(file);
    await checkPosition(page, kind, point);
    await expect(page.locator(".card-" + kind)).toHaveAttribute(
      "aria-label",
      file.name,
    );
  }
});
test("submenu stays in viewport near edges and supports keyboard navigation and dismissal", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const trigger = await menu(page, 375, 600);
  await trigger.focus();
  await trigger.press("ArrowRight");
  const submenu = page.getByRole("menu", { name: "新建组件" });
  await expect(
    submenu.getByRole("menuitem", { name: "文件", exact: true }),
  ).toBeFocused();
  const bounds = await submenu.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(8);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(382);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(836);
  await page.keyboard.press("ArrowDown");
  await expect(
    submenu.getByRole("menuitem", { name: "会议纪要", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(
    submenu.getByRole("menuitem", { name: "图片", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(submenu).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page.getByRole("menu")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(page.getByTestId("card")).toHaveCount(0);
});

test("diagonal pointer travel reaches the last child on either side of a scrolling menu", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.addStyleTag({
    content: ".context-menu:not(.context-submenu) { contain: paint; }",
  });
  for (const x of [220, 1100]) {
    await page.mouse.click(x, 180, { button: "right" });
    const trigger = page.getByRole("menuitem", { name: "新建", exact: true });
    await trigger.hover();
    const item = page.getByRole("menuitem", { name: "Miniature", exact: true });
    const rect = (await item.boundingBox())!;
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2, {
      steps: 24,
    });
    await expect(item).toBeVisible();
    await page.mouse.down();
    await page.mouse.up();
    const dialog = page.getByRole("dialog", { name: "添加 miniature" });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  }
});

test("after a click, vertical hover switches rows immediately on either side of the menu", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  for (const opensRight of [true, false]) {
    const first = await menu(page, opensRight ? 220 : 1100, 180);
    const parent = (await page
      .getByRole("menu", { name: "", exact: true })
      .boundingBox())!;
    const firstBox = (await first.boundingBox())!;
    // Enter from the far side, then click near the edge facing the submenu.
    const inset = 24;
    const clickX = opensRight ? firstBox.width - inset : inset;
    await first.hover({
      position: { x: firstBox.width - clickX, y: firstBox.height / 2 },
    });
    await first.click({ position: { x: clickX, y: firstBox.height / 2 } });
    for (const label of ["新建工具", "新建应用关联", "新建工具"]) {
      const trigger = page.getByRole("menuitem", { name: label, exact: true });
      const row = (await trigger.boundingBox())!;
      await page.mouse.move(firstBox.x + clickX, row.y + row.height / 2);
      expect(await trigger.getAttribute("aria-expanded")).toBe("true");
      const child = (await page
        .getByRole("menu", { name: label + "组件", exact: true })
        .boundingBox())!;
      const overlap = opensRight
        ? parent.x + parent.width - child.x
        : child.x + child.width - parent.x;
      expect(overlap).toBeCloseTo(10);
    }
    await page.mouse.click(640, 40);
  }
});

test("switching submenu rows moves and resizes the open panel in place", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await (await menu(page, 240, 160)).hover();
  const panel = page.getByRole("menu", { name: "新建组件", exact: true });
  const original = await panel.elementHandle();
  const before = (await panel.boundingBox())!;
  // Hold the transition long enough to inspect its midpoint on slow machines.
  await page.addStyleTag({
    content: ".shared-submenu { --motion-state: 10s; }",
  });
  const apps = page.getByRole("menuitem", {
    name: "新建应用关联",
    exact: true,
  });
  await apps.hover();
  const next = page.getByRole("menu", {
    name: "新建应用关联组件",
    exact: true,
  });
  await expect(next.getByRole("menuitem")).toHaveText(["VS Code", "iTerm2"]);
  expect(await next.evaluate((el, first) => el === first, original)).toBe(true);
  const mid = await next.evaluate((el) => {
    for (const animation of el.getAnimations()) {
      if (animation instanceof CSSTransition) {
        animation.pause();
        animation.currentTime = 5000;
      }
    }
    const rect = el.getBoundingClientRect();
    return {
      top: rect.top,
      height: rect.height,
      targetTop: parseFloat((el as HTMLElement).style.top),
      targetHeight: parseFloat((el as HTMLElement).style.height),
    };
  });
  expect(mid.top).toBeGreaterThan(before.y);
  expect(mid.top).toBeLessThan(mid.targetTop);
  expect(mid.height).toBeLessThan(before.height);
  expect(mid.height).toBeGreaterThan(mid.targetHeight);

  await page.emulateMedia({ reducedMotion: "reduce" });
  const tools = page.getByRole("menuitem", { name: "新建工具", exact: true });
  await tools.hover();
  const last = page.getByRole("menu", { name: "新建工具组件", exact: true });
  expect(await last.evaluate((el, first) => el === first, original)).toBe(true);
  expect(
    await last.evaluate((el) =>
      el
        .getAnimations({ subtree: true })
        .some(
          (animation) =>
            animation instanceof CSSTransition &&
            animation.transitionProperty === "height",
        ),
    ),
  ).toBe(false);
  await tools.press("ArrowRight");
  await expect(last.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(tools).toBeFocused();
  await expect(last).toHaveCount(0);
});
