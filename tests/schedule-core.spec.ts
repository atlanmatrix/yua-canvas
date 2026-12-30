import { expect, test, type Page } from "@playwright/test";
import { localIso, openSchedule, closeSchedule, waitScheduleSaved, expectKindBadgeIcon, openNewScheduleForm } from "./schedule-helpers";

test("standalone schedule page shows full-month time-range grid with day popup, custom pickers, detail bubble, and persists across reload", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  const schedule = await openSchedule(page);
  const today = localIso(0);
  const todayMonth = today.slice(0, 7);
  const [year, month] = todayMonth.split("-").map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();

  // Standalone full-month schedule view without legacy period rows
  await expect(schedule.locator(".schedule-month-grid")).toBeVisible();
  await expect(schedule).not.toContainText("上午");
  await expect(schedule).not.toContainText("午餐");
  await expect(schedule).not.toContainText("下午与晚间");

  // Verify the entire month (day 1 through daysInMonth) is rendered
  const inMonthCells = schedule.locator(
    ".schedule-month-cell:not([data-outside-month])",
  );
  await expect(inMonthCells).toHaveCount(daysInMonth);
  await expect(
    schedule.locator(
      `.schedule-month-cell[data-date="${todayMonth}-01"]:not([data-outside-month])`,
    ),
  ).toBeVisible();
  await expect(
    schedule.locator(
      `.schedule-month-cell[data-date="${todayMonth}-${String(daysInMonth).padStart(2, "0")}"]:not([data-outside-month])`,
    ),
  ).toBeVisible();
  await expect(schedule.locator(".schedule-today-badge")).toHaveText("今日");
  await expect(schedule.locator(".schedule-now-pill")).toHaveText(
    /^\d{2}:\d{2}$/,
  );

  // Double-click today's header -> day detail modal opens cleanly
  const todayCell = schedule.locator(
    `.schedule-month-cell[data-date="${today}"]`,
  );
  await todayCell.locator(".schedule-month-cell-head").dblclick();
  const dayDialog = page.getByRole("dialog", { name: `${today} 日程` });
  await expect(dayDialog).toBeVisible();
  await expect(dayDialog).toContainText("当日暂无日程");

  // Add an event from the day popup using custom platform pickers (no native date/select inputs)
  await dayDialog.getByRole("button", { name: "添加日程" }).click();
  const form = page.getByRole("form", { name: "新建日程" });
  await expect(form).toBeVisible();
  await expect(
    form.locator('select, input[type="date"], input[type="time"]'),
  ).toHaveCount(0);
  await expect(form.getByLabel("时段")).toHaveCount(0);
  await expect(form.getByLabel("日程日期")).toHaveValue(today);
  await form.getByRole("button", { name: "选择时间" }).click();
  const timePopover = form.getByRole("dialog", { name: "选择时间" });
  await expect(timePopover).toBeVisible();
  await timePopover
    .getByRole("button", { name: "09:00-10:00", exact: true })
    .click();
  await expect(form.getByLabel("时间", { exact: true })).toHaveValue(
    "09:00-10:00",
  );
  await form.getByRole("combobox", { name: "日程重要性" }).click();
  await form.getByRole("option", { name: "重要", exact: true }).click();
  await form.getByLabel("标题", { exact: true }).fill("同行评审启动会 (Kick-off Meeting)");
  await form.getByRole("button", { name: "保存日程" }).click();

  await expect(dayDialog).toContainText("09:00-10:00");
  await expect(dayDialog).toContainText("同行评审启动会");
  await dayDialog.getByRole("button", { name: "关闭" }).first().click();
  await expect(dayDialog).toHaveCount(0);

  // Existing item is shown inside today's cell with title only (time hidden in grid cells)
  const item = schedule.locator('.schedule-item[data-tone="info"]', {
    hasText: "同行评审启动会",
  });
  await expect(item).toBeVisible();
  await expect(item.locator(".schedule-item-time")).toHaveCount(0);

  // Clicking the cell item opens a bubble popover with full time & details
  await item.click();
  const detailBubble = page.getByRole("dialog", { name: "日程详情" });
  await expect(detailBubble).toBeVisible();
  await expect(detailBubble).toContainText("09:00-10:00");
  await expect(detailBubble).toContainText(
    "同行评审启动会 (Kick-off Meeting)",
  );
  await page.keyboard.press("Escape");
  await expect(detailBubble).toHaveCount(0);

  // Add a second item from day cell using custom DatePickerField + TimeRangePickerField columns
  await openNewScheduleForm(schedule, today);
  const form2 = page.getByRole("form", { name: "新建日程" });
  await expect(form2.getByLabel("时间", { exact: true })).toHaveValue(
    /^\d{2}:\d{2}-\d{2}:\d{2}$/,
  );
  await form2.getByRole("button", { name: "选择日期" }).click();
  const datePopover = form2.getByRole("dialog", { name: "选择日期" });
  await expect(datePopover).toBeVisible();
  await datePopover
    .getByRole("gridcell", { name: today, exact: true })
    .click();
  await expect(form2.getByLabel("日程日期")).toHaveValue(today);
  await form2.getByRole("button", { name: "选择时间" }).click();
  const timePopover2 = form2.getByRole("dialog", { name: "选择时间" });
  await timePopover2
    .getByRole("listbox", { name: "开始小时" })
    .getByRole("option", { name: "14", exact: true })
    .click();
  await timePopover2
    .getByRole("listbox", { name: "开始分钟" })
    .getByRole("option", { name: "00", exact: true })
    .click();
  await timePopover2
    .getByRole("listbox", { name: "结束小时" })
    .getByRole("option", { name: "15", exact: true })
    .click();
  await timePopover2
    .getByRole("listbox", { name: "结束分钟" })
    .getByRole("option", { name: "00", exact: true })
    .click();
  await timePopover2.getByRole("button", { name: "确定", exact: true }).click();
  await expect(form2.getByLabel("时间", { exact: true })).toHaveValue(
    "14:00-15:00",
  );
  await form2.getByLabel("标题", { exact: true }).fill("架构评审会");
  await form2.getByRole("button", { name: "保存日程" }).click();

  await expect(todayCell.locator(".schedule-item-time")).toHaveCount(0);
  await expect(todayCell.locator(".schedule-item-title")).toHaveText([
    "同行评审启动会 (Kick-off Meeting)",
    "架构评审会",
  ]);

  // Double-clicking day header opens day modal showing full time ranges
  await todayCell.locator(".schedule-month-cell-head").dblclick();
  const todayModal = page.getByRole("dialog", { name: `${today} 日程` });
  await expect(todayModal.locator(".schedule-item-time")).toHaveText([
    "09:00-10:00",
    "14:00-15:00",
  ]);
  await todayModal.getByRole("button", { name: "关闭" }).first().click();

  // Reload on #/schedule and verify IndexedDB persistence
  await waitScheduleSaved(page);
  await page.reload();
  const reloadedSchedule = page.locator(".schedule-page");
  await expect(reloadedSchedule).toBeVisible();
  await expect(
    reloadedSchedule.locator('.schedule-item[data-tone="info"]', {
      hasText: "同行评审启动会",
    }),
  ).toBeVisible();

  // Edit and then delete the item via the detail bubble popover
  const reloadedItem = reloadedSchedule.locator(
    '.schedule-item[data-tone="info"]',
    { hasText: "同行评审启动会" },
  );
  await reloadedItem.click();
  const editBubble = page.getByRole("dialog", { name: "日程详情" });
  await expect(editBubble).toBeVisible();
  await editBubble.getByRole("button", { name: "编辑日程" }).click();
  const editForm = page.getByRole("form", { name: "编辑日程" });
  await editForm.getByLabel("标题", { exact: true }).fill("更新后的启动会");
  await editForm.getByRole("button", { name: "保存日程" }).click();
  await expect(reloadedSchedule).toContainText("更新后的启动会");

  const updatedItem = reloadedSchedule.locator(".schedule-item", {
    hasText: "更新后的启动会",
  });
  await updatedItem.click();
  const deleteBubble = page.getByRole("dialog", { name: "日程详情" });
  await expect(deleteBubble).toBeVisible();
  await deleteBubble.getByRole("button", { name: "删除日程" }).click();
  await expect(reloadedSchedule).not.toContainText("更新后的启动会");

  await closeSchedule(page);
  await expect(page.getByTestId("schedule-entry")).toBeVisible();
});

test("schedule supports configuring recurrence frequencies, custom weekdays, end date, and per-occurrence completion checkboxes", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 9, 0, 0) }); // 2026-12-03 (Thursday)
  await page.goto("/");
  const schedule = await openSchedule(page);

  // 1. Create a daily checkable schedule with end date (2026-12-03 to 2026-12-05)
  await openNewScheduleForm(schedule);
  const form = page.getByRole("form", { name: "新建日程" });
  await expect(form).toBeVisible();

  const dateBox = await form
    .locator(".app-date-picker .app-picker-control")
    .boundingBox();
  const timeBox = await form
    .locator(".app-time-picker .app-picker-control")
    .boundingBox();
  const toneBox = await form
    .getByRole("combobox", { name: "日程重要性" })
    .boundingBox();
  const repeatBox = await form
    .getByRole("combobox", { name: "重复频率" })
    .boundingBox();
  expect(timeBox!.height).toBeCloseTo(dateBox!.height, 1);
  expect(timeBox!.y).toBeCloseTo(dateBox!.y, 1);
  expect(repeatBox!.height).toBeCloseTo(toneBox!.height, 1);
  expect(repeatBox!.y).toBeCloseTo(toneBox!.y, 1);

  await form.getByLabel("日程日期").fill("2026-12-03");
  await form.getByLabel("时间", { exact: true }).fill("08:30-09:00");
  await form.getByRole("combobox", { name: "重复频率" }).click();
  await form.getByRole("option", { name: "每天", exact: true }).click();

  await form.getByLabel("重复结束日期").fill("2026-12-02");
  await form.getByLabel("标题", { exact: true }).fill("晨间打卡");
  await expect(form.getByLabel("需确认完成")).toBeChecked();
  await form.getByRole("button", { name: "保存日程" }).click();
  await expect(form.getByRole("alert")).toHaveText(
    "结束日期不能早于开始日期",
  );

  await form.getByLabel("重复结束日期").fill("2026-12-05");
  await form.getByRole("button", { name: "保存日程" }).click();
  await expect(form).toHaveCount(0);

  const cell = (date: string) =>
    schedule.locator(
      `.schedule-grid-wrap .schedule-month-cell[data-date="${date}"]`,
    );
  await expect(cell("2026-12-02")).not.toContainText("晨间打卡");
  await expect(cell("2026-12-03")).toContainText("晨间打卡");
  await expect(cell("2026-12-04")).toContainText("晨间打卡");
  await expect(cell("2026-12-05")).toContainText("晨间打卡");
  await expect(cell("2026-12-06")).not.toContainText("晨间打卡");

  const dec3Item = cell("2026-12-03").locator(".schedule-item", {
    hasText: "晨间打卡",
  });
  const dec4Item = cell("2026-12-04").locator(".schedule-item", {
    hasText: "晨间打卡",
  });
  await dec3Item.locator('input[type="checkbox"]').check();
  await expect(page.getByRole("form", { name: "编辑日程" })).toHaveCount(0);
  await expect(dec3Item).toHaveAttribute("data-completed", "true");
  await expect(dec3Item.locator('input[type="checkbox"]')).toBeChecked();
  await expect(dec4Item).not.toHaveAttribute("data-completed", "true");
  await expect(dec4Item.locator('input[type="checkbox"]')).not.toBeChecked();

  // 2. Weekly custom-weekday non-checkable schedule (Mon & Wed starting 2026-12-07)
  await openNewScheduleForm(schedule);
  const weeklyForm = page.getByRole("form", { name: "新建日程" });
  await weeklyForm.getByLabel("日程日期").fill("2026-12-07");
  await weeklyForm.getByRole("combobox", { name: "重复频率" }).click();
  await weeklyForm.getByRole("option", { name: "每周", exact: true }).click();
  const weekdayGroup = weeklyForm.getByRole("group", { name: "重复星期" });
  await expect(
    weekdayGroup.getByRole("button", { name: "周一", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await weekdayGroup.getByRole("button", { name: "周三", exact: true }).click();
  await weeklyForm.getByLabel("标题", { exact: true }).fill("双周同步会");
  await expect(weeklyForm.getByLabel("需确认完成")).toBeChecked();
  await weeklyForm.getByLabel("需确认完成").uncheck();
  await weeklyForm.getByRole("button", { name: "保存日程" }).click();

  await expect(cell("2026-12-07")).toContainText("双周同步会");
  await expect(cell("2026-12-08")).not.toContainText("双周同步会");
  await expect(cell("2026-12-09")).toContainText("双周同步会");
  await expect(cell("2026-12-14")).toContainText("双周同步会");
  await expect(cell("2026-12-16")).toContainText("双周同步会");
  await expect(
    cell("2026-12-07")
      .locator(".schedule-item", { hasText: "双周同步会" })
      .locator('input[type="checkbox"]'),
  ).toHaveCount(0);

  // 3. Monthly event on Dec 31 -> clamps cleanly to Feb 28
  await openNewScheduleForm(schedule);
  const monthlyForm = page.getByRole("form", { name: "新建日程" });
  await monthlyForm.getByLabel("日程日期").fill("2026-12-31");
  await monthlyForm.getByRole("combobox", { name: "重复频率" }).click();
  await monthlyForm.getByRole("option", { name: "每月", exact: true }).click();
  await monthlyForm.getByLabel("标题", { exact: true }).fill("月度结账");
  await monthlyForm.getByRole("button", { name: "保存日程" }).click();
  await expect(cell("2026-12-31")).toContainText("月度结账");

  await schedule.getByRole("button", { name: "下个月" }).click();
  await expect(cell("2027-01-31")).toContainText("月度结账");
  await schedule.getByRole("button", { name: "下个月" }).click();
  await expect(cell("2027-02-28")).toContainText("月度结账");

  await schedule.getByRole("button", { name: "上个月" }).click();
  await schedule.getByRole("button", { name: "上个月" }).click();
  await cell("2026-12-04").locator(".schedule-month-cell-head").dblclick();
  const dayDialog = page.getByRole("dialog", { name: "2026-12-04 日程" });
  await expect(dayDialog).toBeVisible();
  await expect(dayDialog.locator(".schedule-item-repeat-badge")).toContainText(
    "每天",
  );
  await dayDialog
    .locator(".schedule-modal-item", { hasText: "晨间打卡" })
    .locator('input[type="checkbox"]')
    .check();
  await expect(
    dayDialog.locator(".schedule-modal-item", { hasText: "晨间打卡" }),
  ).toHaveAttribute("data-completed", "true");
  await dayDialog.getByRole("button", { name: "关闭" }).first().click();

  await waitScheduleSaved(page);
  await page.reload();
  const reloadedSchedule = page.locator(".schedule-page");
  const reloadedCell = (date: string) =>
    reloadedSchedule.locator(`.schedule-month-cell[data-date="${date}"]`);
  await expect(
    reloadedCell("2026-12-03").locator(".schedule-item", {
      hasText: "晨间打卡",
    }),
  ).toHaveAttribute("data-completed", "true");
  await expect(
    reloadedCell("2026-12-04").locator(".schedule-item", {
      hasText: "晨间打卡",
    }),
  ).toHaveAttribute("data-completed", "true");
  await expect(
    reloadedCell("2026-12-05").locator(".schedule-item", {
      hasText: "晨间打卡",
    }),
  ).not.toHaveAttribute("data-completed", "true");
  await expect(reloadedCell("2026-12-09")).toContainText("双周同步会");
});

test("schedule cells hide time, open detail bubble without stretching cell, support per-item minute reminders, and scroll cleanly inside grid with sticky weekday header", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 9, 44, 0) }); // 2026-12-03 09:44
  await page.addInitScript(() => {
    const fired: { title: string; body?: string; tag?: string }[] = [];
    (window as any).__firedNotifications = fired;
    class MockNotification {
      static permission: NotificationPermission = "granted";
      static async requestPermission(): Promise<NotificationPermission> {
        return "granted";
      }
      onclick: (() => void) | null = null;
      close() {}
      constructor(title: string, options?: NotificationOptions) {
        fired.push({ title, body: options?.body, tag: options?.tag });
      }
    }
    Object.defineProperty(window, "Notification", {
      value: MockNotification,
      configurable: true,
      writable: true,
    });
  });

  await page.goto("/");
  const schedule = await openSchedule(page);

  await expect(schedule.locator(".schedule-rule-btn")).toHaveCount(0);

  const longTitle = "产品评审第一行超长标题内容需要单行截断展示";
  const longDetails =
    "第二行详细议程说明\n第三行参会人员列表\n第四行待确认事项";
  await openNewScheduleForm(schedule);
  const form = page.getByRole("form", { name: "新建日程" });
  await form.getByLabel("日程日期").fill("2026-12-03");
  await form.getByLabel("时间", { exact: true }).fill("10:00-11:00");
  await form.getByLabel("标题", { exact: true }).fill(longTitle);
  await form.getByLabel("详情", { exact: true }).fill(longDetails);
  await form.getByLabel("提前提醒数值").fill("15");
  await form.getByRole("combobox", { name: "提前提醒单位" }).click();
  await page.getByRole("option", { name: "分钟", exact: true }).click();
  await form.getByRole("button", { name: "保存日程" }).click();

  const dec3Cell = schedule.locator(
    '.schedule-month-cell[data-date="2026-12-03"]',
  );
  const item = dec3Cell.locator(".schedule-item", {
    hasText: "产品评审第一行",
  });
  await expect(item.locator(".schedule-item-title")).toBeVisible();
  await expect(item.locator(".schedule-item-time")).toHaveCount(0);

  const itemBoxBefore = (await item.boundingBox())!;
  const cellBoxBefore = (await dec3Cell.boundingBox())!;
  expect(itemBoxBefore.height).toBeLessThan(34);

  await item.click();
  const bubble = page.getByRole("dialog", { name: "日程详情" });
  await expect(bubble).toBeVisible();
  await expect(bubble).toContainText("第二行详细议程说明");
  await expect(bubble).toContainText("第四行待确认事项");
  await expect(bubble).toContainText("10:00-11:00");
  await expect(bubble).toContainText("提醒：提前 15 分钟");

  const cellBoxAfter = (await dec3Cell.boundingBox())!;
  expect(cellBoxAfter.height).toBeLessThanOrEqual(cellBoxBefore.height + 1);

  await page.keyboard.press("Escape");
  await expect(bubble).toHaveCount(0);

  // At 09:44, 15-minute advance reminder for 10:00 is not active yet
  await closeSchedule(page);
  const pinBar = page.getByRole("navigation", { name: "Pin 定位" });
  await expect(
    pinBar.locator('button[data-schedule-pin="reminder"]', {
      hasText: "产品评审第一行",
    }),
  ).toHaveCount(0);

  // Advance 61s to 09:45:01 -> enters 15-min window: pin appears AND Notification fires
  await page.clock.runFor(61_000);
  await expect(
    pinBar.locator('button[data-schedule-pin="reminder"]', {
      hasText: "今日 10:00-11:00 产品评审第一行",
    }),
  ).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as any).__firedNotifications))
    .toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          body: expect.stringContaining("今日 10:00-11:00"),
        }),
      ]),
    );

  // Add many items on Dec 10 so standalone grid scrolls cleanly inside .schedule-grid-wrap
  await openSchedule(page);
  for (let i = 1; i <= 10; i++) {
    await openNewScheduleForm(schedule);
    const f = page.getByRole("form", { name: "新建日程" });
    await f.getByLabel("日程日期").fill("2026-12-10");
    await f
      .getByLabel("时间", { exact: true })
      .fill(
        `${String(8 + i).padStart(2, "0")}:00-${String(9 + i).padStart(2, "0")}:00`,
      );
    await f.getByLabel("标题", { exact: true }).fill(`长列表事项 ${i}`);
    await f.getByRole("button", { name: "保存日程" }).click();
  }

  // The month grid always fits the viewport: overflowing content collapses
  // (components first, then items) into bars that open a bubble popover.
  const gridWrap = schedule.locator(".schedule-grid-wrap");
  await expect
    .poll(() =>
      gridWrap.evaluate((el) => el.scrollHeight - el.clientHeight),
    )
    .toBeLessThanOrEqual(1);
  const pageFits = await page.evaluate(() => {
    const el = document.querySelector(".schedule-page") as HTMLElement;
    const rect = el.getBoundingClientRect();
    return rect.bottom <= window.innerHeight + 1 && el.scrollHeight <= el.clientHeight + 1;
  });
  expect(pageFits).toBe(true);

  const busyCell = schedule.locator('.schedule-month-cell[data-date="2026-12-10"]');
  const itemsBar = busyCell.locator(
    '.schedule-collapsed-bar[data-collapsed-kind="items"]',
  );
  await expect(itemsBar).toBeVisible();
  await expect(itemsBar).toHaveText(/还有 \d+ 项日程/);
  const hiddenCount = Number(
    ((await itemsBar.textContent()) || "").match(/\d+/)![0],
  );
  expect(hiddenCount).toBeGreaterThan(0);
  // Every cell stack stays inside its cell.
  const stackOverflow = await busyCell
    .locator(".schedule-cell-stack")
    .evaluate((el) => el.scrollHeight - el.clientHeight);
  expect(stackOverflow).toBeLessThanOrEqual(1);

  await itemsBar.click();
  const collapsedBubble = page.getByRole("dialog", { name: "折叠内容" });
  await expect(collapsedBubble).toBeVisible();
  await expect(collapsedBubble).toHaveAttribute("data-kind", "items");
  await expect(collapsedBubble.locator(".schedule-collapsed-item")).toHaveCount(
    hiddenCount,
  );
  await expect(collapsedBubble).toContainText("长列表事项 10");
  const bubbleBox = (await collapsedBubble.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(bubbleBox.x).toBeGreaterThanOrEqual(0);
  expect(bubbleBox.y).toBeGreaterThanOrEqual(0);
  expect(bubbleBox.x + bubbleBox.width).toBeLessThanOrEqual(viewport.width);
  expect(bubbleBox.y + bubbleBox.height).toBeLessThanOrEqual(viewport.height);

  await page.keyboard.press("Escape");
  await expect(collapsedBubble).toHaveCount(0);
  await expect(schedule).toBeVisible();

  await itemsBar.click();
  await collapsedBubble
    .locator(".schedule-collapsed-item", { hasText: "长列表事项 10" })
    .click();
  await expect(page.getByRole("dialog", { name: "日程详情" })).toContainText(
    "长列表事项 10",
  );
});

test("wheel scrolling inside standalone schedule dialogs, detail bubble, and grid does not pan or zoom the canvas", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 10, 0, 0) });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();

  const getWorldTransform = () =>
    page.locator(".world").evaluate((el) => (el as HTMLElement).style.transform);
  const transformBefore = await getWorldTransform();

  const schedule = await openSchedule(page);

  await openNewScheduleForm(schedule);
  const editorForm = page.getByRole("form", { name: "新建日程" });
  await expect(editorForm).toBeVisible();

  const editorBox = (await editorForm.boundingBox())!;
  await page.mouse.move(
    editorBox.x + editorBox.width / 2,
    editorBox.y + editorBox.height / 2,
  );
  await page.mouse.wheel(0, 320);
  await page.mouse.wheel(120, -180);

  await editorForm.getByLabel("日程日期").fill("2026-12-03");
  await editorForm.getByLabel("标题", { exact: true }).fill("滚动隔离测试事项");
  await editorForm.getByLabel("详情", { exact: true }).fill("第二行详情内容");
  await editorForm.getByRole("button", { name: "保存日程" }).click();

  await schedule
    .locator(".schedule-item", { hasText: "滚动隔离测试事项" })
    .click();
  const bubble = page.getByRole("dialog", { name: "日程详情" });
  await expect(bubble).toBeVisible();
  const bubbleBox = (await bubble.boundingBox())!;
  await page.mouse.move(
    bubbleBox.x + bubbleBox.width / 2,
    bubbleBox.y + bubbleBox.height / 2,
  );
  await page.mouse.wheel(0, 260);
  await page.keyboard.press("Escape");

  await schedule
    .locator(
      '.schedule-month-cell[data-date="2026-12-03"] .schedule-month-cell-head',
    )
    .dblclick();
  const dayDialog = page.getByRole("dialog", { name: "2026-12-03 日程" });
  await expect(dayDialog).toBeVisible();
  const dayBox = (await dayDialog.boundingBox())!;
  await page.mouse.move(dayBox.x + dayBox.width / 2, dayBox.y + dayBox.height / 2);
  await page.mouse.wheel(0, 300);
  await dayDialog.getByRole("button", { name: "关闭" }).first().click();

  const gridBox = (await schedule.locator(".schedule-grid-wrap").boundingBox())!;
  await page.mouse.move(
    gridBox.x + gridBox.width / 2,
    gridBox.y + gridBox.height / 2,
  );
  await page.mouse.wheel(0, 240);

  await closeSchedule(page);
  expect(await getWorldTransform()).toBe(transformBefore);
});

async function startDragDateRange(
  page: Page,
  schedule: ReturnType<Page["locator"]>,
  fromIso: string,
  toIso: string,
) {
  const fromCell = schedule.locator(
    `.schedule-month-cell[data-date="${fromIso}"]`,
  );
  const toCell = schedule.locator(
    `.schedule-month-cell[data-date="${toIso}"]`,
  );
  await fromCell.scrollIntoViewIfNeeded();
  await toCell.scrollIntoViewIfNeeded();
  const fromBox = (await fromCell.boundingBox())!;
  const toBox = (await toCell.boundingBox())!;
  const startX = fromBox.x + fromBox.width * 0.5;
  const startY = fromBox.y + fromBox.height * 0.78;
  const endX = toBox.x + toBox.width * 0.5;
  const endY = toBox.y + toBox.height * 0.78;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(endX, endY, { steps: 10 });
}

test("new schedule defaults to open date/time and auto-parses single or multiple date/time groups from input text", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 14, 25, 0) });
  await page.goto("/");
  const schedule = await openSchedule(page);

  await openNewScheduleForm(schedule);
  const form = page.getByRole("form", { name: "新建日程" });
  await expect(form.getByLabel("跨日期")).toHaveCount(0);
  await expect(form.getByLabel("日程日期")).toHaveValue("2026-12-03");
  await expect(form.getByLabel("时间", { exact: true })).toHaveValue(
    "14:25-15:25",
  );

  await form
    .getByLabel("标题", { exact: true })
    .fill("明天下午2点半-4点 与客户沟通上线方案");
  await expect(form.getByLabel("日程日期")).toHaveValue("2026-12-04");
  await expect(form.getByLabel("时间", { exact: true })).toHaveValue(
    "14:30-16:00",
  );
  await expect(form.locator(".schedule-parse-hint")).toContainText(
    "2026-12-04",
  );
  await expect(form.locator(".schedule-parse-hint")).toContainText(
    "14:30-16:00",
  );

  await form
    .getByLabel("标题", { exact: true })
    .fill("2026-12-15 至 2026-12-18 团队年度复盘会");
  await expect(form.getByLabel("日程日期")).toHaveValue("2026-12-15");
  await expect(form.getByLabel("日程结束日期")).toHaveValue("2026-12-18");

  await form
    .getByLabel("标题", { exact: true })
    .fill("方案A：12月10日 09:00-10:30；备选B：12月12日 14:00-15:30 评审会议");
  const suggestions = form.getByRole("group", { name: "识别到的日期与时间" });
  await expect(suggestions).toBeVisible();
  const chips = suggestions.locator(".schedule-parse-chip");
  await expect(chips).toHaveCount(2);

  await chips.nth(0).click();
  await expect(form.getByLabel("日程日期")).toHaveValue("2026-12-10");
  await expect(form.getByLabel("时间", { exact: true })).toHaveValue(
    "09:00-10:30",
  );
  await expect(form.getByLabel("日程结束日期")).toHaveCount(0);

  await chips.nth(1).click();
  await expect(form.getByLabel("日程日期")).toHaveValue("2026-12-12");
  await expect(form.getByLabel("时间", { exact: true })).toHaveValue(
    "14:00-15:30",
  );

  await form.getByRole("button", { name: "保存日程" }).click();
  await expect(
    schedule.locator('.schedule-month-cell[data-date="2026-12-12"]'),
  ).toContainText("评审会议");
});

test("press-and-drag across dates creates all-day cross-date tasks with live spanning preview, backward drag, Escape cancel, and reload persistence", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 9, 0, 0) }); // 2026-12-03 (Thu) 09:00
  await page.addInitScript(() => {
    class MockNotification {
      static permission: NotificationPermission = "granted";
      static async requestPermission(): Promise<NotificationPermission> {
        return "granted";
      }
      constructor(_title: string) {}
    }
    Object.defineProperty(window, "Notification", {
      value: MockNotification,
      configurable: true,
      writable: true,
    });
  });

  await page.goto("/");
  const schedule = await openSchedule(page);

  // Regular 添加日程 button does not expose manual 跨日期 toggle
  await openNewScheduleForm(schedule);
  const singleForm = page.getByRole("form", { name: "新建日程" });
  await expect(singleForm.getByLabel("跨日期")).toHaveCount(0);
  await singleForm.getByRole("button", { name: "取消" }).click();

  const cell = (date: string) =>
    schedule.locator(
      `.schedule-grid-wrap .schedule-month-cell[data-date="${date}"]`,
    );

  // 1. Same-week press-and-drag 2026-12-03 -> 2026-12-05
  await startDragDateRange(page, schedule, "2026-12-03", "2026-12-05");
  await expect(schedule).toHaveAttribute("data-dragging-range", "true");
  await expect(cell("2026-12-03")).toHaveAttribute("data-drag-selected", "true");
  await expect(cell("2026-12-04")).toHaveAttribute("data-drag-selected", "true");
  await expect(cell("2026-12-05")).toHaveAttribute("data-drag-selected", "true");
  const sameWeekPreview = schedule.locator(".schedule-drag-preview-bar");
  await expect(sameWeekPreview).toHaveCount(1);
  await expect(sameWeekPreview).toHaveAttribute("data-col-span", "3");
  await expect(sameWeekPreview).toContainText("3 天");

  await page.mouse.up();
  const form = page.getByRole("form", { name: "新建跨日期任务" });
  await expect(form).toBeVisible();
  await expect(form.getByLabel("跨日期")).toHaveCount(0);
  await expect(form.getByLabel("日程日期")).toHaveValue("2026-12-03");
  await expect(form.getByLabel("日程结束日期")).toHaveValue("2026-12-05");
  await expect(form.getByLabel("时间", { exact: true })).toHaveValue("全天");
  await expect(form.getByLabel("需确认完成")).toBeChecked();

  // Validate end-date check still rejects an end date earlier than start date
  await form.getByLabel("日程结束日期").fill("2026-12-02");
  await form.getByLabel("标题", { exact: true }).fill("华东区客户巡访");
  await form.getByRole("button", { name: "保存日程" }).click();
  await expect(form.getByRole("alert")).toHaveText(
    "结束日期不能早于开始日期",
  );

  await form.getByLabel("日程结束日期").fill("2026-12-05");
  await form.getByRole("button", { name: "保存日程" }).click();
  await expect(form).toHaveCount(0);

  const visitBars = schedule.locator(".schedule-span-bar", {
    hasText: "华东区客户巡访",
  });
  await expect(visitBars).toHaveCount(1);
  await expect(visitBars).toHaveAttribute("data-span-start", "2026-12-03");
  await expect(visitBars).toHaveAttribute("data-span-end", "2026-12-05");
  await expect(visitBars).toHaveAttribute("data-col-span", "3");
  await expect(visitBars).toHaveAttribute("data-lane", "0");
  await expect(visitBars).toHaveAttribute("data-checkable", "true");

  await expect(cell("2026-12-03").locator(".schedule-cell-item")).toHaveCount(
    0,
  );
  await expect(cell("2026-12-04").locator(".schedule-cell-item")).toHaveCount(
    0,
  );
  await expect(cell("2026-12-05").locator(".schedule-cell-item")).toHaveCount(
    0,
  );

  const dec3Box = (await cell("2026-12-03").boundingBox())!;
  const dec5Box = (await cell("2026-12-05").boundingBox())!;
  const visitBarBox = (await visitBars.boundingBox())!;
  expect(visitBarBox.x).toBeGreaterThanOrEqual(dec3Box.x);
  expect(visitBarBox.x).toBeLessThan(dec3Box.x + 20);
  expect(visitBarBox.x + visitBarBox.width).toBeGreaterThan(
    dec5Box.x + dec5Box.width - 20,
  );
  expect(visitBarBox.width).toBeGreaterThan(dec3Box.width * 2.5);

  // 2. Cross-week press-and-drag 2026-12-05 -> 2026-12-08
  await startDragDateRange(page, schedule, "2026-12-05", "2026-12-08");
  const crossWeekPreview = schedule.locator(".schedule-drag-preview-bar");
  await expect(crossWeekPreview).toHaveCount(2);
  await expect(crossWeekPreview.nth(0)).toHaveAttribute(
    "data-continues-after",
    "true",
  );
  await expect(crossWeekPreview.nth(1)).toHaveAttribute(
    "data-continues-before",
    "true",
  );
  await page.mouse.up();

  const form2 = page.getByRole("form", { name: "新建跨日期任务" });
  await expect(form2.getByLabel("日程日期")).toHaveValue("2026-12-05");
  await expect(form2.getByLabel("日程结束日期")).toHaveValue("2026-12-08");
  await expect(form2.getByLabel("时间", { exact: true })).toHaveValue("全天");
  await form2.getByLabel("标题", { exact: true }).fill("跨周项目驻场");
  await form2.getByRole("button", { name: "保存日程" }).click();

  const crossWeekBars = schedule.locator(".schedule-span-bar", {
    hasText: "跨周项目驻场",
  });
  await expect(crossWeekBars).toHaveCount(2);
  await expect(crossWeekBars.nth(0)).toHaveAttribute(
    "data-span-start",
    "2026-12-05",
  );
  await expect(crossWeekBars.nth(0)).toHaveAttribute(
    "data-span-end",
    "2026-12-05",
  );
  await expect(crossWeekBars.nth(0)).toHaveAttribute("data-col-span", "1");
  await expect(crossWeekBars.nth(0)).toHaveAttribute("data-lane", "1");
  await expect(crossWeekBars.nth(0)).toHaveAttribute(
    "data-continues-after",
    "true",
  );
  await expect(crossWeekBars.nth(1)).toHaveAttribute(
    "data-span-start",
    "2026-12-06",
  );
  await expect(crossWeekBars.nth(1)).toHaveAttribute(
    "data-span-end",
    "2026-12-08",
  );
  await expect(crossWeekBars.nth(1)).toHaveAttribute("data-col-span", "3");
  await expect(crossWeekBars.nth(1)).toHaveAttribute("data-lane", "0");
  await expect(crossWeekBars.nth(1)).toHaveAttribute(
    "data-continues-before",
    "true",
  );

  const week1CrossBox = (await crossWeekBars.nth(0).boundingBox())!;
  expect(week1CrossBox.y).toBeGreaterThanOrEqual(
    visitBarBox.y + visitBarBox.height,
  );

  // Add single-day item on Dec 5 -> stacks cleanly below both span lanes
  await openNewScheduleForm(schedule);
  const form3 = page.getByRole("form", { name: "新建日程" });
  await form3.getByLabel("日程日期").fill("2026-12-05");
  await form3.getByLabel("时间", { exact: true }).fill("19:00-20:00");
  await form3.getByLabel("标题", { exact: true }).fill("周六晚间复盘");
  await form3.getByRole("button", { name: "保存日程" }).click();

  const singleItem = cell("2026-12-05").locator(".schedule-cell-item", {
    hasText: "周六晚间复盘",
  });
  await expect(singleItem).toBeVisible();
  const singleBox = (await singleItem.boundingBox())!;
  expect(singleBox.y).toBeGreaterThanOrEqual(
    week1CrossBox.y + week1CrossBox.height,
  );

  await visitBars.click();
  const bubble = page.getByRole("dialog", { name: "日程详情" });
  await expect(bubble).toBeVisible();
  await expect(bubble).toContainText("2026年12月3日 – 12月5日");
  await expect(bubble).toContainText("全天");
  await page.keyboard.press("Escape");

  // 3. Backward drag 2026-12-16 -> 2026-12-14 normalizes dates and supports check-off
  await startDragDateRange(page, schedule, "2026-12-16", "2026-12-14");
  await expect(schedule.locator(".schedule-drag-preview-bar")).toHaveAttribute(
    "data-col-span",
    "3",
  );
  await page.mouse.up();
  const backForm = page.getByRole("form", { name: "新建跨日期任务" });
  await expect(backForm.getByLabel("日程日期")).toHaveValue("2026-12-14");
  await expect(backForm.getByLabel("日程结束日期")).toHaveValue("2026-12-16");
  await expect(backForm.getByLabel("时间", { exact: true })).toHaveValue(
    "全天",
  );
  await backForm.getByLabel("标题", { exact: true }).fill("倒推排期任务");
  await backForm.getByRole("button", { name: "保存日程" }).click();

  const backTaskBar = schedule.locator(".schedule-span-bar", {
    hasText: "倒推排期任务",
  });
  await expect(backTaskBar).toHaveAttribute("data-col-span", "3");
  await backTaskBar.locator('input[type="checkbox"]').check();
  await expect(backTaskBar).toHaveAttribute("data-completed", "true");

  // 4. Mid-drag Escape cancels range without closing page or opening editor
  await startDragDateRange(page, schedule, "2026-12-21", "2026-12-23");
  await expect(schedule.locator(".schedule-drag-preview-bar")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(schedule.locator(".schedule-drag-preview-bar")).toHaveCount(0);
  await expect(schedule).toBeVisible();
  await page.mouse.up();
  await expect(
    page.getByRole("form", { name: "新建跨日期任务" }),
  ).toHaveCount(0);

  // Dragging out to next day and returning to start cell opens no editor
  await startDragDateRange(page, schedule, "2026-12-21", "2026-12-22");
  await expect(schedule.locator(".schedule-drag-preview-bar")).toHaveCount(1);
  const dec21Box = (await cell("2026-12-21").boundingBox())!;
  await page.mouse.move(
    dec21Box.x + dec21Box.width * 0.5,
    dec21Box.y + dec21Box.height * 0.78,
    { steps: 6 },
  );
  await expect(schedule.locator(".schedule-drag-preview-bar")).toHaveCount(0);
  await page.mouse.up();
  await expect(
    page.getByRole("form", { name: "新建跨日期任务" }),
  ).toHaveCount(0);

  // 5. Day detail modal badge, deduplicated PinBar reminder pin, and reload persistence
  await cell("2026-12-04").locator(".schedule-month-cell-head").dblclick();
  const dayDialog = page.getByRole("dialog", { name: "2026-12-04 日程" });
  await expect(dayDialog.locator(".schedule-item-span-badge")).toContainText(
    "2026年12月3日 – 12月5日",
  );
  await expect(dayDialog).toContainText("全天");
  await dayDialog.getByRole("button", { name: "关闭" }).first().click();

  await waitScheduleSaved(page);
  await closeSchedule(page);
  const pinBar = page.getByRole("navigation", { name: "Pin 定位" });
  await expect(
    pinBar.locator('button[data-schedule-pin="reminder"]', {
      hasText: "华东区客户巡访",
    }),
  ).toHaveCount(1);

  await openSchedule(page);
  await page.reload();
  const reloadedSchedule = page.locator(".schedule-page");
  await expect(
    reloadedSchedule.locator(".schedule-span-bar", {
      hasText: "华东区客户巡访",
    }),
  ).toHaveCount(1);
  await expect(
    reloadedSchedule.locator(".schedule-span-bar", { hasText: "跨周项目驻场" }),
  ).toHaveCount(2);
  await expect(
    reloadedSchedule.locator(".schedule-span-bar", { hasText: "倒推排期任务" }),
  ).toHaveAttribute("data-completed", "true");
});

test("schedule uses Sunday-first weeks, omits top-right import/add buttons, centers date navigation, and toggles return-to-current-month button", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 9, 0, 0) });
  await page.addInitScript(() => {
    const state = {
      permission: "default" as NotificationPermission,
      nextPermission: "denied" as NotificationPermission,
    };
    class MockNotification {
      static get permission() {
        return state.permission;
      }
      static async requestPermission() {
        state.permission = state.nextPermission;
        return state.permission;
      }
      constructor() {}
    }
    Object.defineProperty(window, "Notification", {
      value: MockNotification,
      configurable: true,
      writable: true,
    });
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const schedule = await openSchedule(page);
  const header = schedule.locator(".schedule-header");
  const weekNav = header.locator(".schedule-week-nav");
  const returnCurrentBtn = header.getByRole("button", {
    name: "回到当前月份",
  });

  // Top-right Import Excel, file input, and Add buttons are removed from header
  await expect(header.getByRole("button", { name: "导入 Excel" })).toHaveCount(
    0,
  );
  await expect(header.getByRole("button", { name: "添加日程" })).toHaveCount(0);
  await expect(schedule.locator('input[type="file"]')).toHaveCount(0);

  // Sunday-first headers (周日 -> 周六) with weekend attributes only on first & last column
  const weekdayCols = schedule.locator(".schedule-month-weekday");
  await expect(weekdayCols).toHaveText([
    "周日",
    "周一",
    "周二",
    "周三",
    "周四",
    "周五",
    "周六",
  ]);
  await expect(weekdayCols.nth(0)).toHaveAttribute("data-weekend", "true");
  await expect(weekdayCols.nth(1)).not.toHaveAttribute("data-weekend");
  await expect(weekdayCols.nth(5)).not.toHaveAttribute("data-weekend");
  await expect(weekdayCols.nth(6)).toHaveAttribute("data-weekend", "true");

  // First week of 2026-12 runs Sun 2026-11-29 through Sat 2026-12-05
  const firstWeek = schedule.locator(".schedule-month-week").first();
  await expect(firstWeek).toHaveAttribute("data-week-start", "2026-11-29");
  await expect(
    firstWeek.locator(".schedule-month-cell").first(),
  ).toHaveAttribute("data-date", "2026-11-29");
  await expect(firstWeek.locator(".schedule-month-cell").last()).toHaveAttribute(
    "data-date",
    "2026-12-05",
  );

  // Date display and controls are horizontally centered inside the header;
  // "回到当前月份" is hidden while viewing current month (2026-12)
  await expect(weekNav.locator(".schedule-week-range")).toHaveText("2026年12月");
  await expect(returnCurrentBtn).toHaveCount(0);
  const expectCentered = async () => {
    const headerBox = (await header.boundingBox())!;
    const navBox = (await weekNav.boundingBox())!;
    const headerCenterX = headerBox.x + headerBox.width / 2;
    const navCenterX = navBox.x + navBox.width / 2;
    expect(Math.abs(navCenterX - headerCenterX)).toBeLessThanOrEqual(2);
  };
  await expectCentered();

  // Trigger denied reminder permission + verify DatePickerField is also Sunday-first
  await openNewScheduleForm(schedule, "2026-12-03");
  const form = page.getByRole("form", { name: "新建日程" });
  await form.getByRole("button", { name: "选择日期" }).click();
  const datePopover = form.getByRole("dialog", { name: "选择日期" });
  await expect(datePopover.locator(".app-date-weekday")).toHaveText([
    "日",
    "一",
    "二",
    "三",
    "四",
    "五",
    "六",
  ]);
  await datePopover
    .getByRole("gridcell", { name: "2026-12-03", exact: true })
    .click();
  await expect(datePopover).toHaveCount(0);
  await form.getByLabel("标题", { exact: true }).fill("居中校验日程");
  await form.getByRole("button", { name: "保存日程" }).click();
  await expect(header.locator(".schedule-permission-btn")).toBeVisible();
  await expectCentered();

  // Year/month controls shift off current month -> "回到当前月份" appears right of nav while nav stays centered
  await weekNav.getByRole("button", { name: "上一年" }).click();
  await expect(weekNav.locator(".schedule-week-range")).toHaveText("2025年12月");
  await expect(returnCurrentBtn).toBeVisible();
  const navBoxOff = (await weekNav.boundingBox())!;
  const returnBox = (await returnCurrentBtn.boundingBox())!;
  expect(returnBox.x).toBeGreaterThanOrEqual(navBoxOff.x + navBoxOff.width);
  await expectCentered();

  // "关闭日程" sits at the top-right corner of the header while year/month
  // navigation remains centered; both side buttons share the nav surface/ink and hover treatment.
  const backBtn = header
    .locator(".schedule-header-right")
    .getByRole("button", { name: "关闭日程" });
  const headerBox = (await header.boundingBox())!;
  const backBox = (await backBtn.boundingBox())!;
  expect(backBox.x).toBeGreaterThanOrEqual(navBoxOff.x + navBoxOff.width);
  expect(headerBox.x + headerBox.width - (backBox.x + backBox.width)).toBeLessThanOrEqual(48);
  expect(Math.abs(backBox.y + backBox.height / 2 - (returnBox.y + returnBox.height / 2))).toBeLessThanOrEqual(2);
  const colorsOf = (loc: ReturnType<Page["locator"]>) =>
    loc.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, fg: cs.color };
    });
  const navColors = {
    bg: (await colorsOf(weekNav)).bg,
    fg: (await colorsOf(weekNav.locator(".schedule-week-range"))).fg,
  };
  expect(await colorsOf(backBtn)).toEqual(navColors);
  expect(await colorsOf(returnCurrentBtn)).toEqual(navColors);
  await backBtn.hover();
  await expect
    .poll(async () => (await colorsOf(backBtn)).bg)
    .not.toBe(navColors.bg);
  await page.mouse.move(5, 790);

  // Returning via 下一年 hides "回到当前月份" again
  await weekNav.getByRole("button", { name: "下一年" }).click();
  await expect(weekNav.locator(".schedule-week-range")).toHaveText("2026年12月");
  await expect(returnCurrentBtn).toHaveCount(0);

  // Clicking "回到当前月份" from another year/month jumps directly back to 2026-12
  await weekNav.getByRole("button", { name: "下一年" }).click();
  await weekNav.getByRole("button", { name: "下个月" }).click();
  await expect(weekNav.locator(".schedule-week-range")).toHaveText("2028年1月");
  await expect(returnCurrentBtn).toBeVisible();
  await returnCurrentBtn.click();
  await expect(weekNav.locator(".schedule-week-range")).toHaveText("2026年12月");
  await expect(returnCurrentBtn).toHaveCount(0);

  // Narrow viewport stacks cleanly while keeping date controls centered and return button inside viewport
  await page.setViewportSize({ width: 390, height: 844 });
  await expectCentered();
  await weekNav.getByRole("button", { name: "上个月" }).click();
  await expect(weekNav.locator(".schedule-week-range")).toHaveText("2026年11月");
  await expect(returnCurrentBtn).toBeVisible();
  const mobileReturnBox = (await returnCurrentBtn.boundingBox())!;
  expect(mobileReturnBox.x + mobileReturnBox.width).toBeLessThanOrEqual(390);
  await returnCurrentBtn.click();
  await expect(weekNav.locator(".schedule-week-range")).toHaveText("2026年12月");
  await expect(returnCurrentBtn).toHaveCount(0);
  await expectCentered();
});

test("right-clicking a date cell opens context menu to directly add presets (出差/调休/请假/加班), persists, dismisses cleanly, and keeps right-drag pan working", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 9, 0, 0) });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const schedule = await openSchedule(page);
  const viewport = schedule.locator(".schedule-pan-viewport");
  const cell = (dateIso: string) =>
    schedule.locator(`.schedule-month-cell[data-date="${dateIso}"]`);
  const cellMenu = page.locator(".schedule-cell-menu");
  const detailBubble = page.getByRole("dialog", { name: "日程详情" });

  const openCellMenu = async (dateIso: string) => {
    await cell(dateIso).click({ button: "right" });
    await expect(cellMenu).toBeVisible();
    await expect(cellMenu).toHaveAttribute("data-date", dateIso);
    await expect(cell(dateIso)).toHaveAttribute("data-context-target", "true");
    await expect(schedule).not.toHaveAttribute("data-panning");
    await expect(viewport).not.toHaveAttribute("data-pan-phase");
  };

  // 1. Quick-add context menu shows single-line type rows only (no inline inputs or half-day buttons)
  await openCellMenu("2026-12-10");
  await expect(cellMenu).toContainText("2026年12月10日 周四");
  await expect(cellMenu.locator("input")).toHaveCount(0);
  await expect(cellMenu.getByRole("menuitem", { name: "出差（上半天）" })).toHaveCount(0);
  await expect(cellMenu.getByRole("menuitem", { name: "添加报销" })).toHaveCount(0);
  await expect(cellMenu.locator(".schedule-preset-direct-btn")).toHaveCount(9);
  const menuBadges = cellMenu.locator(
    ".schedule-preset-direct-btn .schedule-kind-badge",
  );
  await expect(menuBadges).toHaveCount(9);
  await expect(menuBadges.locator("svg")).toHaveCount(9);
  const menuBadgeInfo = await menuBadges.evaluateAll((els) =>
    els.map((el) => ({
      kind: el.getAttribute("data-kind"),
      icon: el.getAttribute("data-icon"),
      text: el.textContent,
      borderStyle: getComputedStyle(el).borderStyle,
    })),
  );
  expect(menuBadgeInfo.every((b) => b.text === "")).toBe(true);
  expect(menuBadgeInfo.every((b) => b.borderStyle === "none")).toBe(true);
  expect(new Set(menuBadgeInfo.map((b) => b.icon)).size).toBe(9);
  expect(menuBadgeInfo).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: "reminder", icon: "bell" }),
      expect.objectContaining({ kind: "record", icon: "notebook-pen" }),
      expect.objectContaining({ kind: "todo", icon: "list-todo" }),
      expect.objectContaining({ kind: "overtime", icon: "clock-plus" }),
      expect.objectContaining({ kind: "leave", icon: "calendar-off" }),
      expect.objectContaining({ kind: "comp-leave", icon: "calendar-sync" }),
      expect.objectContaining({ kind: "meeting", icon: "users" }),
      expect.objectContaining({ kind: "reimbursement", icon: "receipt-text" }),
      expect.objectContaining({ kind: "trip", icon: "plane" }),
    ]),
  );

  await cellMenu.locator('[data-preset="trip"]').click();
  await expect(cellMenu).toHaveCount(0);
  let quickForm = page.locator(".schedule-editor-form");
  await expect(quickForm).toHaveAttribute("data-kind", "trip");
  await expect(quickForm.getByLabel("标题", { exact: true })).toHaveValue("");
  await quickForm.getByLabel("标题", { exact: true }).fill("上海拜访");
  await quickForm.getByLabel("地点", { exact: true }).fill("上海");
  await quickForm.getByRole("button", { name: "保存日程" }).click();
  const tripItem = cell("2026-12-10").locator('.schedule-item[data-kind="trip"]', {
    hasText: "上海拜访",
  });
  await expect(tripItem).toBeVisible();
  await expectKindBadgeIcon(tripItem.locator(".schedule-kind-badge"), "trip", "plane");
  await tripItem.click();
  await expect(detailBubble).toContainText("上海");
  await page.keyboard.press("Escape");

  // 2. 调休 via quick-add opens editor with empty title
  await openCellMenu("2026-12-11");
  await cellMenu.locator('[data-preset="comp-leave"]').click();
  quickForm = page.locator(".schedule-editor-form");
  await expect(quickForm).toHaveAttribute("data-kind", "comp-leave");
  await expect(quickForm.getByLabel("标题", { exact: true })).toHaveValue("");
  await quickForm.getByLabel("标题", { exact: true }).fill("调休休息");
  await quickForm.getByRole("button", { name: "保存日程" }).click();
  await expect(cell("2026-12-11").locator('.schedule-item[data-kind="comp-leave"]')).toContainText("调休休息");

  // 3. 请假 & 加班 & 会议 via quick-add open editor with empty title
  await openCellMenu("2026-12-12");
  await cellMenu.locator('[data-preset="leave"]').click();
  quickForm = page.locator(".schedule-editor-form");
  await expect(quickForm).toHaveAttribute("data-kind", "leave");
  await expect(quickForm.getByLabel("标题", { exact: true })).toHaveValue("");
  await quickForm.getByLabel("标题", { exact: true }).fill("请假事假");
  await quickForm.getByRole("button", { name: "保存日程" }).click();

  await openCellMenu("2026-12-12");
  await cellMenu.locator('[data-preset="overtime"]').click();
  quickForm = page.locator(".schedule-editor-form");
  await expect(quickForm).toHaveAttribute("data-kind", "overtime");
  await expect(quickForm.getByLabel("标题", { exact: true })).toHaveValue("");
  await quickForm.getByLabel("标题", { exact: true }).fill("值班加班");
  await quickForm.getByRole("button", { name: "保存日程" }).click();

  await openCellMenu("2026-12-12");
  await cellMenu.locator('[data-preset="meeting"]').click();
  quickForm = page.locator(".schedule-editor-form");
  await expect(quickForm).toHaveAttribute("data-kind", "meeting");
  await expect(quickForm.getByLabel("标题", { exact: true })).toHaveValue("");
  await quickForm.getByRole("button", { name: "取消" }).click();

  // 4. Reload persistence
  await waitScheduleSaved(page);
  await page.reload();
  const reloaded = page.locator(".schedule-page");
  await expect(reloaded).toBeVisible();
  const reloadedCell = (dateIso: string) =>
    reloaded.locator(`.schedule-month-cell[data-date="${dateIso}"]`);
  await expect(reloadedCell("2026-12-10")).toContainText("上海拜访");
  await expect(reloadedCell("2026-12-10")).not.toContainText("出差 · ");
  await expect(reloadedCell("2026-12-11")).toContainText("调休休息");
  await expect(reloadedCell("2026-12-12")).toContainText("请假事假");
  await expect(reloadedCell("2026-12-12")).toContainText("值班加班");

  // 6. Escape closes only the context menu (schedule page stays open), and outside click dismisses it
  await reloadedCell("2026-12-15").click({ button: "right" });
  await expect(cellMenu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(cellMenu).toHaveCount(0);
  await expect(reloaded).toBeVisible();
  await expect(reloadedCell("2026-12-15")).not.toHaveAttribute(
    "data-context-target",
  );

  await reloadedCell("2026-12-15").click({ button: "right" });
  await expect(cellMenu).toBeVisible();
  await reloaded.locator(".schedule-header").click();
  await expect(cellMenu).toHaveCount(0);

  // 7. Quick actions: 查看当日日程 & 新建日程
  await reloadedCell("2026-12-15").click({ button: "right" });
  await cellMenu.getByRole("menuitem", { name: "查看当日日程" }).click();
  await expect(cellMenu).toHaveCount(0);
  const dayDialog = page.getByRole("dialog", { name: "2026-12-15 日程" });
  await expect(dayDialog).toBeVisible();
  await dayDialog.getByRole("button", { name: "关闭" }).first().click();
  await expect(dayDialog).toHaveCount(0);

  await reloadedCell("2026-12-15").click({ button: "right" });
  await cellMenu.getByRole("menuitem", { name: "新建日程" }).click();
  await expect(cellMenu).toHaveCount(0);
  const editorForm = page.getByRole("form", { name: "新建日程" });
  await expect(editorForm).toBeVisible();
  await expect(editorForm.getByLabel("日程日期")).toHaveValue("2026-12-15");
  await editorForm.getByRole("button", { name: "取消" }).click();
  await expect(editorForm).toHaveCount(0);

  // 8. Right-click drag >= 4px still pans across months without opening the cell context menu
  const vp = reloaded.locator(".schedule-pan-viewport");
  const vpBox = (await vp.boundingBox())!;
  const sx = vpBox.x + vpBox.width * 0.5;
  const sy = vpBox.y + vpBox.height * 0.15;
  await page.mouse.move(sx, sy);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(sx, sy + vpBox.height * 0.6, { steps: 10 });
  await expect(vp).toHaveAttribute("data-pan-phase", "dragging");
  await page.mouse.up({ button: "right" });
  await expect(vp).not.toHaveAttribute("data-pan-phase");
  await expect(reloaded.locator(".schedule-week-range")).toHaveText("2026年11月");
  await expect(cellMenu).toHaveCount(0);
});

test("imports workspace JSON containing schedule updatedAt, details, sortOrder, and meetingCardId without invalid data error", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 10, 0, 0) });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();

  await page.getByTestId("import").setInputFiles({
    name: "schedule-sync.canvas.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        groups: [],
        cards: [],
        schedule: {
          version: 1,
          items: [
            {
              id: "imported-sync-item",
              date: "2026-12-03",
              time: "09:30-10:30",
              title: "云端同步导入日程",
              details: "查看纪要 https://example.com/notes",
              tone: "info",
              checkable: true,
              sortOrder: 1,
              meetingCardId: "meeting-card-1",
              updatedAt: 1733200000000,
            },
          ],
        },
      }),
    ),
  });

  await page.getByRole("button", { name: "确认替换" }).click();
  await expect(page.getByText("日程数据无效")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);

  const schedule = await openSchedule(page);
  const dec3Cell = schedule.locator(
    '.schedule-month-cell[data-date="2026-12-03"]',
  );
  const importedItem = dec3Cell.locator(".schedule-cell-item", {
    hasText: "云端同步导入日程",
  });
  await expect(importedItem).toBeVisible();
  await importedItem.getByRole("button", { name: "查看详情" }).click();
  await expect(page.getByRole("dialog", { name: "详情内容" })).toContainText(
    "https://example.com/notes",
  );
  await page.keyboard.press("Escape");

  await page.reload();
  const reloadedSchedule = page.locator(".schedule-page");
  await expect(
    reloadedSchedule.locator(
      '.schedule-month-cell[data-date="2026-12-03"] .schedule-cell-item',
      { hasText: "云端同步导入日程" },
    ),
  ).toBeVisible();
});

test("displays importance options, header overdue and important summary pills, and quick-confirms items from summary modal", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 12, 0, 0) });
  await page.goto("/");
  const schedule = await openSchedule(page);

  const overduePill = schedule.getByTestId("schedule-summary-overdue");
  const importantPill = schedule.getByTestId("schedule-summary-important");
  await expect(overduePill).toHaveText("0 条未完成事项");
  await expect(importantPill).toHaveText("本日 0 条重要事项");

  await openNewScheduleForm(schedule, "2026-12-03");
  const form = page.getByRole("form", { name: "新建日程" });
  await form.getByRole("combobox", { name: "日程重要性" }).click();
  const listbox = page.getByRole("listbox");
  await expect(listbox.getByRole("option")).toHaveText([
    "备注",
    "一般",
    "重要",
    "紧急",
  ]);
  await listbox.getByRole("option", { name: "重要", exact: true }).click();
  await form.getByLabel("时间", { exact: true }).fill("09:00-10:00");
  await form.getByLabel("标题", { exact: true }).fill("上午重要事项");
  await form.getByLabel("需确认完成").check();
  await form.getByRole("button", { name: "保存日程" }).click();

  await openNewScheduleForm(schedule, "2026-12-03");
  const form2 = page.getByRole("form", { name: "新建日程" });
  await form2.getByRole("combobox", { name: "日程重要性" }).click();
  await page
    .getByRole("listbox")
    .getByRole("option", { name: "紧急", exact: true })
    .click();
  await form2.getByLabel("时间", { exact: true }).fill("15:00-16:00");
  await form2.getByLabel("标题", { exact: true }).fill("下午紧急发布");
  await form2.getByLabel("需确认完成").check();
  await form2.getByRole("button", { name: "保存日程" }).click();

  await openNewScheduleForm(schedule, "2026-12-03");
  const form3 = page.getByRole("form", { name: "新建日程" });
  await form3.getByLabel("时间", { exact: true }).fill("08:00-09:00");
  await form3.getByLabel("标题", { exact: true }).fill("晨间例行核对");
  await form3.getByLabel("需确认完成").check();
  await form3.getByRole("button", { name: "保存日程" }).click();

  await expect(overduePill).toHaveText("2 条未完成事项");
  await expect(importantPill).toHaveText("本日 2 条重要事项");

  await overduePill.click();
  const summaryModal = page.locator(".schedule-summary-modal");
  await expect(summaryModal).toBeVisible();
  await expect(summaryModal).toContainText("上午重要事项");
  await expect(summaryModal).toContainText("09:00-10:00");
  await expect(summaryModal).toContainText("晨间例行核对");
  await expect(summaryModal).toContainText("08:00-09:00");

  const importantRow = summaryModal.locator(".schedule-summary-row", {
    hasText: "上午重要事项",
  });
  await importantRow.getByRole("button", { name: "确认完成" }).click();

  await expect(overduePill).toHaveText("1 条未完成事项");
  await expect(importantRow).toHaveCount(0);

  await summaryModal.getByRole("tab", { name: /本日重要事项/ }).click();
  await expect(summaryModal).toContainText("上午重要事项");
  await expect(summaryModal).toContainText("下午紧急发布");
  await summaryModal.getByRole("button", { name: "关闭" }).click();
  await expect(summaryModal).toHaveCount(0);

  const dec3Cell = schedule.locator(
    '.schedule-month-cell[data-date="2026-12-03"]',
  );
  const confirmedItem = dec3Cell.locator(".schedule-cell-item", {
    hasText: "上午重要事项",
  });
  await expect(confirmedItem).toHaveAttribute("data-completed", "true");
  await expect(confirmedItem.locator(".schedule-item-check")).toBeChecked();
});

test("supports same-day drag-to-reorder on schedule cells and persists across reload", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 10, 0, 0) });
  await page.goto("/");
  const schedule = await openSchedule(page);

  await openNewScheduleForm(schedule, "2026-12-03");
  const form1 = page.getByRole("form", { name: "新建日程" });
  await form1.getByLabel("时间", { exact: true }).fill("09:00-10:00");
  await form1.getByLabel("标题", { exact: true }).fill("排序第一项");
  await form1.getByRole("button", { name: "保存日程" }).click();

  await openNewScheduleForm(schedule, "2026-12-03");
  const form2 = page.getByRole("form", { name: "新建日程" });
  await form2.getByLabel("时间", { exact: true }).fill("10:00-11:00");
  await form2.getByLabel("标题", { exact: true }).fill("排序第二项");
  await form2.getByRole("button", { name: "保存日程" }).click();

  const cell = schedule.locator('.schedule-month-cell[data-date="2026-12-03"]');
  const itemTitles = () =>
    cell
      .locator(".schedule-cell-item .schedule-item-title")
      .allTextContents();
  await expect.poll(itemTitles).toEqual(["排序第一项", "排序第二项"]);

  const firstItem = cell.locator(".schedule-cell-item", {
    hasText: "排序第一项",
  });
  const secondItem = cell.locator(".schedule-cell-item", {
    hasText: "排序第二项",
  });
  const firstBox = (await firstItem.boundingBox())!;
  const secondBox = (await secondItem.boundingBox())!;

  const startX = secondBox.x + secondBox.width / 2;
  const startY = secondBox.y + secondBox.height / 2;
  const targetX = firstBox.x + firstBox.width / 2;
  const targetY = firstBox.y + 4;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX, startY - 8, { steps: 3 });
  await page.mouse.move(targetX, targetY, { steps: 8 });
  await expect(firstItem).toHaveAttribute("data-reorder-before", "true");
  await page.mouse.up();

  await expect.poll(itemTitles).toEqual(["排序第二项", "排序第一项"]);
  await waitScheduleSaved(page);

  await page.reload();
  const reloadedCell = page
    .locator(".schedule-page")
    .locator('.schedule-month-cell[data-date="2026-12-03"]');
  await expect
    .poll(() =>
      reloadedCell
        .locator(".schedule-cell-item .schedule-item-title")
        .allTextContents(),
    )
    .toEqual(["排序第二项", "排序第一项"]);
});

test("new schedule modal orders fields correctly, defaults 需确认完成 checked, and supports start-only time selection and parsing", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 9, 30, 0) });
  await page.goto("/");
  const schedule = await openSchedule(page);

  await openNewScheduleForm(schedule, "2026-12-03");
  const form = page.getByRole("form", { name: "新建日程" });
  await expect(form).toBeVisible();

  const titleBox = (await form.getByLabel("标题", { exact: true }).boundingBox())!;
  const detailsBox = (await form.getByLabel("详情", { exact: true }).boundingBox())!;
  const dateBox = (await form.getByLabel("日程日期").boundingBox())!;
  const timeBox = (await form.getByLabel("时间", { exact: true }).boundingBox())!;
  const toneBox = (await form.getByRole("combobox", { name: "日程重要性" }).boundingBox())!;
  const repeatBox = (await form.getByRole("combobox", { name: "重复频率" }).boundingBox())!;
  const confirmBox = (await form.getByLabel("需确认完成").boundingBox())!;
  const reminderBox = (await form.locator(".schedule-editor-rules").boundingBox())!;

  expect(titleBox.y).toBeLessThan(detailsBox.y);
  expect(detailsBox.y).toBeLessThan(dateBox.y);
  expect(Math.abs(dateBox.y - timeBox.y)).toBeLessThan(2);
  expect(dateBox.y).toBeLessThan(toneBox.y);
  expect(Math.abs(toneBox.y - repeatBox.y)).toBeLessThan(2);
  expect(toneBox.y).toBeLessThan(confirmBox.y);
  expect(confirmBox.y).toBeLessThan(reminderBox.y);
  await expect(form.getByLabel("需确认完成")).toBeChecked();

  // Start-only time via picker's 仅开始 button and changing hour/minute keeps no end time
  await form.getByRole("button", { name: "选择时间" }).click();
  const timePopover = form.getByRole("dialog", { name: "选择时间" });
  await expect(timePopover).toBeVisible();
  await timePopover.getByRole("button", { name: "仅开始", exact: true }).click();
  await expect(form.getByLabel("时间", { exact: true })).toHaveValue("09:30");
  await timePopover
    .getByRole("listbox", { name: "开始小时" })
    .getByRole("option", { name: "11", exact: true })
    .click();
  await timePopover
    .getByRole("listbox", { name: "开始分钟" })
    .getByRole("option", { name: "15", exact: true })
    .click();
  await timePopover.getByRole("button", { name: "确定", exact: true }).click();
  await expect(form.getByLabel("时间", { exact: true })).toHaveValue("11:15");

  // Smart single-time parsing emits start-only time
  await form.getByLabel("标题", { exact: true }).fill("明天下午3点 评审");
  await expect(form.getByLabel("日程日期")).toHaveValue("2026-12-04");
  await expect(form.getByLabel("时间", { exact: true })).toHaveValue("15:00");
  await form.getByRole("button", { name: "保存日程" }).click();

  await expect(
    schedule.locator('.schedule-month-cell[data-date="2026-12-04"]'),
  ).toContainText("明天下午3点 评审");
});
