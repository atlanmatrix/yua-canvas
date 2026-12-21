import { expect, test } from "@playwright/test";

test("hints clear on dismissal, creation tools form one tab stop and help returns focus", async ({
  page,
}) => {
  await page.goto("/");
  const settings = page.locator(".settings-trigger");
  await settings.hover();
  await expect(page.getByRole("tooltip")).toContainText("设置");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);

  const tools = page.locator(".toolbar button");
  await tools.first().focus();
  await page.keyboard.press("ArrowLeft");
  await expect(tools.last()).toBeFocused();
  await expect(
    page
      .locator(".toolbar button")
      .evaluateAll(
        (buttons) =>
          buttons.filter(
            (button) => (button as HTMLButtonElement).tabIndex === 0,
          ).length,
      ),
  ).resolves.toBe(1);
  await page.keyboard.press("ArrowRight");
  await expect(tools.first()).toBeFocused();

  const help = page.getByRole("button", { name: "使用说明" });
  await help.click();
  const dialog = page.getByRole("dialog", { name: "使用说明" });
  for (const key of ["Tab", "Shift+Tab"]) {
    await page.keyboard.press(key);
    await expect(dialog.locator(":focus")).toHaveCount(1);
  }
  await page.keyboard.press("Escape");
  await expect(help).toBeFocused();
});

test("the calculator display stays fully visible and stable as history grows in a default medium card", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .locator(".canvas")
    .click({ button: "right", position: { x: 210, y: 120 } });
  await page.getByRole("menuitem", { name: "新建工具", exact: true }).hover();
  await page.getByRole("menuitem", { name: "计算器", exact: true }).click();
  const card = page.locator(".card-calculator");
  await expect(card).toHaveCSS("width", "268px");
  await expect(card).toHaveCSS("height", "380px");
  const display = card.getByRole("textbox");
  const body = card.locator(".tool-body");
  await display.focus();
  const initialHeight = await display.evaluate((el) => el.offsetHeight);
  for (const expression of ["2+3", "6*7", "12/4"]) {
    await display.fill(expression);
    await display.press("Enter");
    expect(await display.evaluate((el) => el.offsetHeight)).toBe(initialHeight);
  }
  await expect(display).toHaveValue("3");
  const focusClearance = await display.evaluate((el) => {
    const style = getComputedStyle(el);
    const ring =
      parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
    const inputTop = el.getBoundingClientRect().top;
    const bodyTop = el.parentElement!.getBoundingClientRect().top;
    return inputTop - ring - bodyTop;
  });
  expect(focusClearance).toBeGreaterThanOrEqual(0);
  await expect(card.locator(".calculator-keys button")).toHaveCount(20);
  expect(await body.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(
    0,
  );
});

test("calculator size presets align every row with the display and share calculations", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .locator(".canvas")
    .click({ button: "right", position: { x: 210, y: 120 } });
  await page.getByRole("menuitem", { name: "新建工具", exact: true }).hover();
  await page.getByRole("menuitem", { name: "计算器", exact: true }).click();
  const card = page.locator(".card-calculator");
  const input = card.getByRole("textbox");
  const key = (name: string) => card.getByRole("button", { name, exact: true });
  const switchSize = async (size: string) => {
    await card.locator(".tool-heading").click({ button: "right" });
    await page
      .getByRole("menuitemradio", { name: `显示模式：${size}`, exact: true })
      .click();
  };
  const checkRows = async (columns: number) => {
    const display = (await input.boundingBox())!;
    const keys = card.locator(".calculator-keys button");
    await expect(keys).toHaveCount(columns * 5);
    for (let row = 0; row < 5; row++) {
      const first = (await keys.nth(row * columns).boundingBox())!;
      const last = (await keys.nth((row + 1) * columns - 1).boundingBox())!;
      expect(first.x).toBeCloseTo(display.x, 0);
      expect(last.x + last.width).toBeCloseTo(display.x + display.width, 0);
      expect(first.y).toBe(last.y);
    }
  };

  await checkRows(4);
  await input.fill("2+");
  await switchSize("大");
  await expect(card.locator(".tool-heading")).toContainText("科学计算器");
  await expect(input).toHaveValue("2+");
  await checkRows(6);
  for (const label of [
    "sin",
    "π",
    "÷",
    "2",
    ")",
    "+",
    "√",
    "9",
    ")",
    "+",
    "2",
    "xʸ",
    "3",
    "=",
  ])
    await key(label).click();
  await expect(input).toHaveValue("14");
  await switchSize("中");
  await checkRows(4);
  await expect(input).toHaveValue("14");
  await expect(card.locator(".calculator-history")).toContainText(
    "2+sin(π÷2)+sqrt(9)+2^3 = 14",
  );

  const body = card.locator(".tool-body");
  const dockButtons = card.locator(".calculator-conversion-dock button");
  const dockBox0 = (await dockButtons.nth(0).boundingBox())!;
  const dockBox1 = (await dockButtons.nth(1).boundingBox())!;
  const dockBox2 = (await dockButtons.nth(2).boundingBox())!;
  expect(dockBox0.y).toBeCloseTo(dockBox1.y, 1);
  expect(dockBox1.y).toBeCloseTo(dockBox2.y, 1);

  await card.getByRole("button", { name: "距离", exact: true }).click();
  await expect(card.getByLabel("转换结果")).toContainText("0.014 km");
  await checkRows(4);
  expect(await body.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(
    0,
  );
  await switchSize("大");
  await checkRows(6);
  await expect(card.getByLabel("转换结果")).toContainText("0.014 km");
  expect(await body.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(
    0,
  );

  await card.getByRole("button", { name: "温度", exact: true }).click();
  await expect(card.locator(".calculator-conversion-bar")).toHaveCount(2);
  await checkRows(6);
  expect(await body.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(
    0,
  );

  await page.route("https://api.frankfurter.dev/**", (route) =>
    route.fulfill({
      json: { base: "USD", date: "2026-10-28", rates: { CNY: 7.25 } },
    }),
  );
  await card.getByRole("button", { name: "汇率", exact: true }).click();
  await expect(card.locator(".calculator-conversion-bar")).toHaveCount(3);
  await expect(
    card.locator('.calculator-conversion-bar[data-conversion-mode="currency"]'),
  ).toContainText("101.5 CNY");
  await checkRows(6);
  expect(await body.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(
    0,
  );

  await switchSize("中");
  await checkRows(4);
  expect(await body.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(
    0,
  );
});

test("zoom steps, limits and sparse dots survive a reload", async ({
  page,
}) => {
  await page.goto("/");
  const minus = page.getByRole("button", { name: "缩小", exact: true });
  const plus = page.getByRole("button", { name: "放大", exact: true });
  const percentage = page.locator(".zoom-percentage");
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await minus.click();
  await expect(percentage).toHaveText("80%");
  for (let i = 0; i < 4; i++) await minus.click();
  await expect(minus).toBeDisabled();
  await expect(percentage).toHaveText("10%");
  await expect(page.locator(".canvas")).toHaveCSS(
    "background-size",
    "4.8px 4.8px",
  );
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await page.reload();
  await expect(percentage).toHaveText("10%");
  await percentage.click();
  for (let i = 0; i < 15; i++) await plus.click();
  await expect(percentage).toHaveText("400%");
  await expect(plus).toBeDisabled();
});

test("schedule editor, unit converter, agent settings, file editor, and cloud controls keep unified height, border, and alignment", async ({
  page,
}) => {
  const shotDir = process.env.CONTROL_QA_DIR || "";
  await page.route("https://yua.im/api/canvas-sync/**", (r) => {
    return r.fulfill({
      json: { data: { user: { owner_id: "owner", name: "Control User" } } },
    });
  });

  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();

  // 1. Schedule editor: DatePickerField, SelectField, TimeRangePickerField must match exactly
  await page.getByTestId("schedule-entry").click();
  const schedulePage = page.locator(".schedule-page");
  await expect(schedulePage).toBeVisible();
  const firstInMonthCell = schedulePage
    .locator(".schedule-month-cell:not([data-outside-month])")
    .first();
  await firstInMonthCell.hover();
  await firstInMonthCell.locator(".schedule-cell-add").click();
  const scheduleForm = page.getByRole("form", { name: "新建日程" });
  await expect(scheduleForm).toBeVisible();

  const dateBox = await scheduleForm
    .locator(".app-date-picker .app-picker-control")
    .boundingBox();
  const toneBox = await scheduleForm
    .getByRole("combobox", { name: "日程重要性" })
    .boundingBox();
  const timeBox = await scheduleForm
    .locator(".app-time-picker .app-picker-control")
    .boundingBox();
  const dateTriggerBox = await scheduleForm
    .locator(".app-date-picker .app-picker-trigger")
    .boundingBox();
  const timeTriggerBox = await scheduleForm
    .locator(".app-time-picker .app-picker-trigger")
    .boundingBox();

  const repeatBox = await scheduleForm
    .getByRole("combobox", { name: "重复频率" })
    .boundingBox();
  expect(dateBox!.height).toBeCloseTo(34, 1);
  expect(toneBox!.height).toBeCloseTo(dateBox!.height, 1);
  expect(timeBox!.height).toBeCloseTo(dateBox!.height, 1);
  expect(timeBox!.y).toBeCloseTo(dateBox!.y, 1);
  expect(repeatBox!.y).toBeCloseTo(toneBox!.y, 1);
  expect(dateTriggerBox!.height).toBeCloseTo(dateBox!.height - 2, 1);
  expect(timeTriggerBox!.height).toBeCloseTo(timeBox!.height - 2, 1);

  const ruleValueBox = await scheduleForm
    .locator(".schedule-rule-value")
    .boundingBox();
  const ruleUnitBox = await scheduleForm
    .locator(".schedule-rule-unit-select .app-select-trigger")
    .boundingBox();
  const ruleCheckBox = await scheduleForm
    .getByRole("checkbox", { name: "开启提醒" })
    .boundingBox();
  const ruleOnceBox = await scheduleForm
    .getByRole("checkbox", { name: "仅提醒一次" })
    .boundingBox();
  expect(ruleValueBox!.height).toBeCloseTo(28, 1);
  expect(ruleUnitBox!.height).toBeCloseTo(ruleValueBox!.height, 1);
  expect(ruleValueBox!.y).toBeCloseTo(ruleUnitBox!.y, 1);
  expect(ruleValueBox!.x + ruleValueBox!.width).toBeLessThanOrEqual(
    ruleUnitBox!.x,
  );
  expect(
    Math.abs(
      ruleCheckBox!.y +
        ruleCheckBox!.height / 2 -
        (ruleValueBox!.y + ruleValueBox!.height / 2),
    ),
  ).toBeLessThanOrEqual(2);
  expect(
    Math.abs(
      ruleOnceBox!.y +
        ruleOnceBox!.height / 2 -
        (ruleValueBox!.y + ruleValueBox!.height / 2),
    ),
  ).toBeLessThanOrEqual(2);

  const scheduleStyles = await scheduleForm.evaluate((el) => {
    const date = getComputedStyle(
      el.querySelector(".app-date-picker .app-picker-control")!,
    );
    const tone = getComputedStyle(el.querySelector(".app-select-trigger")!);
    const checkbox = getComputedStyle(
      el.querySelector('.schedule-editor-rules input[type="checkbox"]')!,
    );
    return {
      dateBorder: date.borderTopColor,
      toneBorder: tone.borderTopColor,
      dateRadius: date.borderRadius,
      toneRadius: tone.borderRadius,
      checkboxBorder: checkbox.borderTopColor,
    };
  });
  expect(scheduleStyles.toneBorder).toBe(scheduleStyles.dateBorder);
  expect(scheduleStyles.toneBorder).not.toBe("rgba(0, 0, 0, 0)");
  expect(scheduleStyles.toneRadius).toBe(scheduleStyles.dateRadius);
  expect(scheduleStyles.checkboxBorder).not.toBe("rgba(0, 0, 0, 0)");

  if (shotDir) {
    await scheduleForm.screenshot({ path: `${shotDir}/schedule-light.png` });
    await page
      .locator("html")
      .evaluate((el) => el.setAttribute("data-theme", "dark"));
    await scheduleForm.screenshot({ path: `${shotDir}/schedule-dark.png` });
    await page
      .locator("html")
      .evaluate((el) => el.removeAttribute("data-theme"));
  }
  await scheduleForm.getByRole("button", { name: "取消" }).click();
  await schedulePage.getByRole("button", { name: "关闭日程" }).click();
  await expect(schedulePage).toHaveCount(0);

  // 2. Calculator conversion controls: bubble popover From/To SelectFields and Swap button share exact height & y
  await page
    .locator(".canvas")
    .click({ button: "right", position: { x: 520, y: 120 } });
  await page.getByRole("menuitem", { name: "新建工具", exact: true }).hover();
  await page
    .getByRole("menu", { name: "新建工具组件", exact: true })
    .getByRole("menuitem", { name: "计算器", exact: true })
    .click();
  const convCard = page.locator(".card-calculator").last();
  await convCard.getByRole("button", { name: "温度", exact: true }).click();
  await convCard
    .locator('.calculator-conversion-bar[data-conversion-mode="temperature"]')
    .click();
  const convDialog = page.getByRole("dialog", { name: "摄氏度 / 华氏度" });
  const fromBox = await convDialog
    .getByRole("combobox", { name: "原始单位" })
    .boundingBox();
  const swapBox = await convDialog
    .getByRole("button", { name: "交换单位" })
    .boundingBox();
  const toBox = await convDialog
    .getByRole("combobox", { name: "目标单位" })
    .boundingBox();
  expect(fromBox!.height).toBeCloseTo(34, 1);
  expect(swapBox!.height).toBeCloseTo(34, 1);
  expect(toBox!.height).toBeCloseTo(34, 1);
  expect(fromBox!.y).toBeCloseTo(swapBox!.y, 1);
  expect(toBox!.y).toBeCloseTo(swapBox!.y, 1);
  if (shotDir) {
    await convCard.screenshot({ path: `${shotDir}/unit-conversion.png` });
  }
  await page.keyboard.press("Escape");
  await expect(convDialog).toHaveCount(0);

  // 3. Agent settings: URL input, protocol SelectField, model input, and API key input share height & radius
  await page
    .locator(".canvas")
    .click({ button: "right", position: { x: 960, y: 420 } });
  await page.getByRole("menuitem", { name: "新建", exact: true }).hover();
  await page.getByRole("menuitem", { name: "Agent", exact: true }).click();
  const agentCard = page.locator(".card-agent").last();
  await agentCard.getByRole("button", { name: "配置 Agent", exact: true }).click();
  const urlInput = agentCard.getByLabel("接口地址");
  const protocolSelect = agentCard.getByRole("combobox", { name: "接口协议" });
  const modelInput = agentCard.getByLabel("模型");
  const keyInput = agentCard.getByLabel("API Key");
  const agentHeights = await Promise.all([
    urlInput.boundingBox(),
    protocolSelect.boundingBox(),
    modelInput.boundingBox(),
    keyInput.boundingBox(),
  ]);
  for (const box of agentHeights) {
    expect(box!.height).toBeCloseTo(34, 1);
  }
  await expect(protocolSelect).toHaveCSS("justify-content", "space-between");
  await expect(urlInput).toHaveCSS("border-radius", "8px");
  await expect(protocolSelect).toHaveCSS("border-radius", "8px");
  if (shotDir) {
    await agentCard.screenshot({ path: `${shotDir}/agent-settings.png` });
  }

  // 4. InlineFileEditor active toolbar: filename button, file type combobox, preview/edit buttons share 28px height & alignment
  await page.getByTestId("files").setInputFiles({
    name: "controls-check.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Controls\n"),
  });
  const fileCard = page.locator(".card-file").last();
  await fileCard.dblclick();
  const fileToolbar = fileCard.locator(".card-toolbar.file-edit-toolbar");
  await expect(fileToolbar).toBeVisible();
  const fileNameBtn = fileToolbar.getByRole("button", {
    name: "文件名",
    exact: true,
  });
  const fileTypeCombo = fileToolbar.getByRole("combobox", { name: "文件类型" });
  const wysiwygBtn = fileToolbar.getByRole("button", {
    name: "所见即所得",
    exact: true,
  });
  const editBtn = fileToolbar.getByRole("button", {
    name: "编辑文件",
    exact: true,
  });
  await expect(
    fileToolbar.getByRole("button", { name: "预览文件", exact: true }),
  ).toHaveCount(0);
  const fileRowBoxes = await Promise.all([
    fileNameBtn.boundingBox(),
    fileTypeCombo.boundingBox(),
    wysiwygBtn.boundingBox(),
    editBtn.boundingBox(),
  ]);
  for (const box of fileRowBoxes) {
    expect(box!.height).toBeCloseTo(28, 1);
  }
  await expect(fileTypeCombo).toHaveCSS("justify-content", "space-between");
  if (shotDir) {
    await fileToolbar.screenshot({ path: `${shotDir}/file-editor.png` });
  }
  await fileToolbar.getByRole("button", { name: "完成编辑", exact: true }).click();

  // 5. Cloud modals: Add Server input height matches 40px modal field contract and Official panel renders
  await page.locator(".settings-trigger").click();
  await page.getByRole("button", { name: "云同步与分享", exact: true }).click();
  await page.getByRole("menuitem", { name: "Official", exact: true }).click();
  const cloudDialog = page.getByRole("dialog", {
    name: "云同步与分享",
    exact: true,
  });
  await expect(cloudDialog).toBeVisible();
  if (shotDir) {
    await cloudDialog.screenshot({ path: `${shotDir}/cloud-panel.png` });
  }
  await page.keyboard.press("Escape");
  await page.locator(".settings-trigger").click();
  await page.getByRole("button", { name: "云同步与分享", exact: true }).click();
  await page.getByRole("menuitem", { name: "新增服务器" }).click();
  const addDialog = page.getByRole("dialog", {
    name: "新增服务器",
    exact: true,
  });
  expect((await addDialog.getByLabel("服务器地址").boundingBox())!.height).toBeCloseTo(
    40,
    1,
  );
  await page.keyboard.press("Escape");
});

test.describe("touch pointer unified controls", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("schedule editor controls scale uniformly to 38px on coarse touch pointers", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByTestId("schedule-entry").click();
    const schedulePage = page.locator(".schedule-page");
    await expect(schedulePage).toBeVisible();
    await schedulePage
      .locator(
        ".schedule-month-cell:not([data-outside-month]) .schedule-cell-add",
      )
      .first()
      .click();
    const form = page.getByRole("form", { name: "新建日程" });
    const dateBox = await form
      .locator(".app-date-picker .app-picker-control")
      .boundingBox();
    const toneBox = await form
      .getByRole("combobox", { name: "日程重要性" })
      .boundingBox();
    const timeBox = await form
      .locator(".app-time-picker .app-picker-control")
      .boundingBox();
    const repeatBox = await form
      .getByRole("combobox", { name: "重复频率" })
      .boundingBox();
    expect(dateBox!.height).toBeCloseTo(38, 1);
    expect(toneBox!.height).toBeCloseTo(38, 1);
    expect(timeBox!.height).toBeCloseTo(38, 1);
    expect(timeBox!.y).toBeCloseTo(dateBox!.y, 1);
    expect(repeatBox!.y).toBeCloseTo(toneBox!.y, 1);
  });
});


