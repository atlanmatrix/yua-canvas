import { test, expect } from "@playwright/test";

for (const viewport of [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`inline file editor and list-group detail modal keep chrome fixed while only content scrolls at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await expect(
      page.locator('.save-indicator[data-state="已保存至本地"]'),
    ).toBeVisible();
    await page.getByTestId("files").setInputFiles({
      name: "长文档.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("# 文档\n\n" + "正文内容\n\n".repeat(200)),
    });
    const card = page.getByTestId("card");
    await card.dblclick();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const toolbar = card.locator(".card-toolbar.file-edit-toolbar");
    await expect(toolbar).toBeVisible();
    const editor = page.getByRole("textbox", { name: "文件内容", exact: true });
    await expect(editor).toBeFocused();
    const expectFixedVerticalChrome = (
      a: NonNullable<typeof toolbarBefore>,
      b: NonNullable<typeof toolbarBefore>,
    ) => {
      expect(Math.abs(a.y - b.y)).toBeLessThan(1.5);
      expect(Math.abs(a.height - b.height)).toBeLessThan(1.5);
    };
    const toolbarBefore = (await toolbar.boundingBox())!;
    await editor.evaluate((el) => (el.scrollTop = el.scrollHeight));
    expect(await editor.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    const toolbarAfterEditorScroll = (await toolbar.boundingBox())!;
    expectFixedVerticalChrome(toolbarAfterEditorScroll, toolbarBefore);
    expect(Math.abs(toolbarAfterEditorScroll.x - toolbarBefore.x)).toBeLessThan(1.5);
    expect(Math.abs(toolbarAfterEditorScroll.width - toolbarBefore.width)).toBeLessThan(1.5);
    await toolbar.getByRole("button", { name: "预览文件", exact: true }).click();
    const preview = card.locator(".inline-file-preview .markdown-file-preview");
    await expect(
      preview.getByRole("heading", { name: "文档", exact: true }),
    ).toBeVisible();
    await preview.evaluate((el) => (el.scrollTop = el.scrollHeight));
    expect(await preview.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expectFixedVerticalChrome((await toolbar.boundingBox())!, toolbarBefore);
    await toolbar.getByRole("button", { name: "完成编辑", exact: true }).click();
  });
}

test("filename edits on click and file types jump to typed names or extensions and save together", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await page.getByTestId("files").setInputFiles({
    name: "原名.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("# 标题"),
  });
  const card = page.getByTestId("card");
  await card.dblclick();
  const toolbar = card.locator(".card-toolbar.file-edit-toolbar");
  await expect(
    toolbar.getByRole("textbox", { name: "文件名", exact: true }),
  ).toHaveCount(0);
  const filename = toolbar.getByRole("button", { name: "文件名", exact: true });
  const buttonBox = await filename.boundingBox();
  expect(buttonBox!.width).toBeGreaterThan(0);
  await filename.click();
  const nameInput = toolbar.getByRole("textbox", {
    name: "文件名",
    exact: true,
  });
  await expect(nameInput).toHaveValue("原名");
  const animStyle = await nameInput.evaluate((el) => {
    const cs = getComputedStyle(el);
    return {
      name: cs.animationName,
      timing: cs.animationTimingFunction,
    };
  });
  expect(animStyle.name).toBe("file-name-input-expand");
  expect(animStyle.timing).toMatch(/^cubic-bezier\(/);
  expect(animStyle.timing).not.toBe("cubic-bezier(0, 0, 1, 1)");
  await nameInput.fill("新名");
  await page.keyboard.press("Enter");
  await expect(filename).toHaveText("新名.txt");
  const type = toolbar.getByRole("combobox", { name: "文件类型" });
  await type.click();
  await page.keyboard.type("yaml");
  const active = page.getByRole("listbox").locator('[data-active="true"]');
  await expect(active).toContainText("yaml (.yaml)");
  const menu = await page.getByRole("listbox").boundingBox();
  const option = await active.boundingBox();
  expect(option!.y).toBeGreaterThanOrEqual(menu!.y);
  expect(option!.y + option!.height).toBeLessThanOrEqual(
    menu!.y + menu!.height + 1,
  );
  await page.keyboard.press("Enter");
  await expect(filename).toHaveText("新名.yaml");
  await type.click();
  await page.keyboard.type("md");
  await page.keyboard.press("Enter");
  await expect(filename).toHaveText("新名.md");
  await toolbar.getByRole("button", { name: "完成编辑", exact: true }).click();
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await page.reload();
  await card.dblclick();
  await expect(filename).toHaveText("新名.md");
  await expect(type).toContainText(".md");
  await toolbar.getByRole("button", { name: "预览文件", exact: true }).click();
  await expect(
    card.getByRole("heading", { name: "标题", exact: true }),
  ).toBeVisible();
});

test("filename editor hides suffix, expands width nonlinearly on activation, and handles edge cases", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await page.getByTestId("files").setInputFiles({
    name: "a.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("content"),
  });
  const card = page.getByTestId("card");
  await card.dblclick();
  const toolbar = card.locator(".card-toolbar.file-edit-toolbar");
  const filename = toolbar.getByRole("button", { name: "文件名", exact: true });
  const buttonBox = await filename.boundingBox();

  // Observe frame-0 width immediately on DOM insertion to verify it starts at button width
  await toolbar.evaluate((tb) => {
    const observer = new MutationObserver(() => {
      const input = tb.querySelector(".file-toolbar-name-input");
      if (input instanceof HTMLInputElement) {
        (window as unknown as { __initialRenameWidth?: number }).__initialRenameWidth =
          input.getBoundingClientRect().width;
        observer.disconnect();
      }
    });
    observer.observe(tb, { childList: true, subtree: true });
  });

  await filename.click();
  const nameInput = toolbar.getByRole("textbox", {
    name: "文件名",
    exact: true,
  });
  await expect(nameInput).toHaveValue("a");

  const widthSamples = await nameInput.evaluate((input) => {
    const initialWidth = (
      window as unknown as { __initialRenameWidth?: number }
    ).__initialRenameWidth;
    const anim = input
      .getAnimations()
      .find(
        (candidate) =>
          (candidate as CSSAnimation).animationName ===
          "file-name-input-expand",
      );
    if (!anim) return null;
    const timing = anim.effect?.getComputedTiming();
    const duration = Number(timing?.duration ?? 280);
    anim.pause();
    const at = (ratio: number) => {
      anim.currentTime = duration * ratio;
      return input.getBoundingClientRect().width;
    };
    const w0 = at(0);
    const w25 = at(0.25);
    const w50 = at(0.5);
    const w100 = at(1);
    anim.finish();
    return {
      initialWidth,
      duration,
      w0,
      w25,
      w50,
      w100,
      easing: getComputedStyle(input).animationTimingFunction,
    };
  });

  expect(widthSamples).not.toBeNull();
  expect(Math.abs(widthSamples!.initialWidth! - buttonBox!.width)).toBeLessThan(
    2,
  );
  expect(Math.abs(widthSamples!.w0 - buttonBox!.width)).toBeLessThan(2);
  expect(widthSamples!.w0).toBeLessThan(widthSamples!.w25);
  expect(widthSamples!.w25).toBeLessThan(widthSamples!.w50);
  expect(widthSamples!.w50).toBeLessThan(widthSamples!.w100);
  expect(widthSamples!.w100).toBeGreaterThanOrEqual(168 - 1);
  // Ease-out curve cubic-bezier(0.22, 1, 0.36, 1) covers >65% of distance in first half
  const firstHalfDelta = widthSamples!.w50 - widthSamples!.w0;
  const secondHalfDelta = widthSamples!.w100 - widthSamples!.w50;
  const halfProgress = firstHalfDelta / (widthSamples!.w100 - widthSamples!.w0);
  expect(halfProgress).toBeGreaterThan(0.65);
  expect(firstHalfDelta).toBeGreaterThan(secondHalfDelta);

  // Blank input restores previous filename without dropping extension
  await nameInput.fill("   ");
  await nameInput.press("Enter");
  await expect(filename).toHaveText("a.txt");

  // Long truncated filename expands wider than its truncated button width
  await filename.click();
  await nameInput.fill("这是一个非常非常长的测试文件名称用来验证扩展宽度");
  await nameInput.press("Enter");
  await expect(filename).toHaveText(
    "这是一个非常非常长的测试文件名称用来验证扩展宽度.txt",
  );
  const longButtonBox = await filename.boundingBox();
  await filename.click();
  const longExpandedWidth = await nameInput.evaluate((input) => {
    const anim = input.getAnimations()[0];
    anim?.finish();
    return input.getBoundingClientRect().width;
  });
  expect(longExpandedWidth).toBeGreaterThan(longButtonBox!.width + 20);
  await nameInput.press("Escape");

  // Multi-dot filename edits only stem before last dot, and dots inside stem stay in stem
  await filename.click();
  await nameInput.fill("app.config");
  await nameInput.press("Enter");
  await toolbar.getByRole("combobox", { name: "文件类型" }).click();
  await page.getByRole("option", { name: "typescript (.ts)", exact: true }).click();
  await expect(filename).toHaveText("app.config.ts");

  await filename.click();
  await expect(nameInput).toHaveValue("app.config");
  await nameInput.fill("v1.2");
  await nameInput.press("Enter");
  await expect(filename).toHaveText("v1.2.ts");
  await expect(toolbar.getByRole("combobox", { name: "文件类型" })).toContainText(
    ".ts",
  );

  // Switching to 无后缀 removes suffix and subsequent edits keep no suffix
  await filename.click();
  await nameInput.fill("report");
  await nameInput.press("Enter");
  await expect(filename).toHaveText("report.ts");
  await toolbar.getByRole("combobox", { name: "文件类型" }).click();
  await page.getByRole("option", { name: "无后缀", exact: true }).click();
  await expect(filename).toHaveText("report");
  await expect(toolbar.getByRole("combobox", { name: "文件类型" })).toContainText(
    "无后缀",
  );
  await filename.click();
  await expect(nameInput).toHaveValue("report");
  await nameInput.fill("plain-name");
  await nameInput.press("Enter");
  await expect(filename).toHaveText("plain-name");

  // Reduced motion disables animation and opens directly at expanded width
  await page.emulateMedia({ reducedMotion: "reduce" });
  await filename.click();
  const reduced = await nameInput.evaluate((el) => ({
    animationName: getComputedStyle(el).animationName,
    width: el.getBoundingClientRect().width,
  }));
  expect(reduced.animationName).toBe("none");
  expect(reduced.width).toBeGreaterThanOrEqual(168 - 1);
  await nameInput.press("Escape");
  await toolbar.getByRole("button", { name: "完成编辑", exact: true }).click();
});

test("vertical resizing a masked wide component preserves its width and position", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await page.getByTestId("import").setInputFiles({
    name: "masked.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        groups: [],
        cards: [
          {
            id: "masked",
            kind: "text",
            title: "",
            text: "隐藏内容",
            masked: true,
            x: 100,
            y: 150,
            width: 1000,
            height: 180,
            color: "#ffffff",
            textAutoHeight: false,
          },
        ],
      }),
    ),
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  await page.getByRole("button", { name: "关闭提示" }).click();
  const card = page.getByTestId("card");
  await card.click();
  const original = await card.boundingBox();
  const handle = await card.getByTestId("card-resize-s").boundingBox();
  await page.mouse.move(handle!.x + 20, handle!.y + handle!.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle!.x + 20, handle!.y + handle!.height / 2 + 70, {
    steps: 8,
  });
  await page.mouse.up();
  const resized = await card.boundingBox();
  expect(resized!.width).toBeCloseTo(original!.width);
  expect(resized!.x).toBeCloseTo(original!.x);
  expect(resized!.height).toBeGreaterThan(original!.height + 60);
  await expect(card).toHaveCSS("border-top-color", "rgb(37, 99, 235)");
  await expect(card).toHaveCSS("outline-style", "solid");
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await page.reload();
  await expect(card).toHaveCSS("width", "1000px");
});

test("locked components resize freely without inheriting the text width limit", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await page.getByTestId("import").setInputFiles({
    name: "wide.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        groups: [],
        cards: [
          {
            id: "wide",
            kind: "text",
            title: "",
            text: "需要上锁的内容",
            x: 100,
            y: 150,
            width: 850,
            height: 180,
            color: "#ffffff",
            textAutoHeight: false,
          },
        ],
      }),
    ),
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  await page.getByRole("button", { name: "关闭提示" }).click();
  const card = page.getByTestId("card");
  await card.dispatchEvent("contextmenu", { clientX: 400, clientY: 200 });
  await page.getByRole("menuitem", { name: "密码锁定", exact: true }).click();
  await page
    .getByRole("textbox", { name: "主密码", exact: true })
    .fill("test-password-2026");
  await page
    .getByRole("textbox", { name: "确认主密码", exact: true })
    .fill("test-password-2026");
  await page.getByRole("dialog").locator("button.primary").click();
  await expect(page.locator(".component-locked")).toBeVisible();
  await card.click({ position: { x: 20, y: 20 } });
  const original = await card.boundingBox();
  const east = await card.getByTestId("card-resize-e").boundingBox();
  await page.mouse.move(east!.x + east!.width / 2, east!.y + 20);
  await page.mouse.down();
  await page.mouse.move(east!.x + east!.width / 2 + 30, east!.y + 20, {
    steps: 8,
  });
  await page.mouse.up();
  const wider = await card.boundingBox();
  expect(wider!.width).toBeCloseTo(original!.width + 30, 0);
  expect(wider!.height).toBeCloseTo(original!.height, 0);
  const south = await card.getByTestId("card-resize-s").boundingBox();
  await page.mouse.move(south!.x + 20, south!.y + south!.height / 2);
  await page.mouse.down();
  await page.mouse.move(south!.x + 20, south!.y + south!.height / 2 + 40, {
    steps: 8,
  });
  await page.mouse.up();
  const taller = await card.boundingBox();
  expect(taller!.width).toBeCloseTo(wider!.width, 0);
  expect(taller!.height).toBeCloseTo(wider!.height + 40, 0);
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  const width = await card.evaluate((el) => el.style.width);
  await page.reload();
  await expect(page.locator(".component-locked")).toBeVisible();
  await expect(card).toHaveCSS("width", width);
});
