import { expect, test, type Locator, type Page } from "@playwright/test";
import { openSettingsDialog } from "./settings-helper.mjs";

function localIso(offsetDays = 0): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + offsetDays);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

async function openSchedule(page: Page) {
  await expect(page.getByTestId("schedule-entry")).toBeEnabled();
  await page.getByTestId("schedule-entry").click();
  await expect
    .poll(() => page.evaluate(() => location.hash))
    .toBe("#/schedule");
  const schedulePage = page.locator(".schedule-page");
  await expect(schedulePage).toBeVisible();
  // Wait for the mask reveal to finish so the whole page is hit-testable.
  await expect(schedulePage).not.toHaveAttribute("data-revealing");
  return schedulePage;
}

async function closeSchedule(page: Page) {
  const schedulePage = page.locator(".schedule-page");
  await schedulePage.getByRole("button", { name: "关闭日程" }).click();
  await expect(schedulePage).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("");
}

async function waitScheduleSaved(page: Page) {
  await expect(page.locator(".schedule-page")).toHaveAttribute(
    "data-save-state",
    "已保存至本地",
  );
}

async function expectKindBadgeIcon(
  badge: Locator,
  kind: string,
  iconName: string,
) {
  await expect(badge).toHaveAttribute("data-kind", kind);
  await expect(badge).toHaveAttribute("data-icon", iconName);
  await expect(badge).toHaveText("");
  await expect(badge.locator("svg")).toBeVisible();
}

async function openNewScheduleForm(
  schedule: ReturnType<Page["locator"]>,
  dateIso?: string,
) {
  let cell = dateIso
    ? schedule.locator(`.schedule-month-cell[data-date="${dateIso}"]`)
    : schedule.locator('.schedule-month-cell[data-today="true"]').first();
  if (!dateIso && (await cell.count()) === 0) {
    cell = schedule
      .locator(".schedule-month-cell:not([data-outside-month])")
      .first();
  }
  const head = cell.locator(".schedule-month-cell-head");
  await head.scrollIntoViewIfNeeded();
  await head.hover();
  await cell.locator(".schedule-cell-add").click();
}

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

test("reminder rules default to 1 day in advance, request permission on creation, pin notice & badge when denied, and navigate to schedule page on pin click", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const state = {
      permission: "default" as NotificationPermission,
      nextPermission: "denied" as NotificationPermission,
      requestCount: 0,
    };
    (window as any).__notifMock = state;
    class MockNotification {
      static get permission() {
        return state.permission;
      }
      static async requestPermission() {
        state.requestCount += 1;
        state.permission = state.nextPermission;
        return state.permission;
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
  const today = localIso(0);
  const tomorrow = localIso(1);
  const inTwoDays = localIso(2);

  await expect(schedule.locator(".schedule-rule-btn")).toHaveCount(0);

  // Create today's schedule item with default 提前 1 天 policy (first permission attempt -> denied)
  await openNewScheduleForm(schedule);
  const form = page.getByRole("form", { name: "新建日程" });
  await expect(form.getByLabel("开启提醒")).toBeChecked();
  await expect(form.getByLabel("提前提醒数值")).toHaveValue("1");
  await expect(
    form.getByRole("combobox", { name: "提前提醒单位" }),
  ).toContainText("天");
  await form.getByLabel("日程日期").fill(today);
  await form.getByLabel("时间", { exact: true }).fill("10:00-11:00");
  await form.getByLabel("标题", { exact: true }).fill("今日晨会");
  await form.getByRole("button", { name: "保存日程" }).click();

  expect(
    await page.evaluate(() => (window as any).__notifMock.requestCount),
  ).toBe(1);
  await expect(schedule.locator(".schedule-permission-btn")).toBeVisible();

  // Add tomorrow and in-2-days items before granting permission
  await openNewScheduleForm(schedule);
  const form2 = page.getByRole("form", { name: "新建日程" });
  await form2.getByLabel("日程日期").fill(tomorrow);
  await form2.getByLabel("时间", { exact: true }).fill("14:00-15:00");
  await form2.getByLabel("标题", { exact: true }).fill("次日评审");
  await form2.getByRole("button", { name: "保存日程" }).click();

  await openNewScheduleForm(schedule);
  const form3 = page.getByRole("form", { name: "新建日程" });
  await form3.getByLabel("日程日期").fill(inTwoDays);
  await form3.getByLabel("时间", { exact: true }).fill("16:00-17:00");
  await form3.getByLabel("标题", { exact: true }).fill("后日发布");
  await form3.getByRole("button", { name: "保存日程" }).click();

  // Return to canvas: entry button marks permission missing and PinBar shows permission warning
  await closeSchedule(page);
  await expect(page.getByTestId("schedule-entry")).toHaveAttribute(
    "data-permission-missing",
    "true",
  );
  const pinBar = page.getByRole("navigation", { name: "Pin 定位" });
  const permPin = pinBar.locator('button[data-schedule-pin="permission"]');
  await expect(permPin).toBeVisible();
  await expect(permPin).toContainText("日程提醒未开启权限，点击重新申请");

  // Grant permission via PinBar warning pin
  await page.evaluate(() => {
    (window as any).__notifMock.nextPermission = "granted";
  });
  await permPin.click();

  await expect(permPin).toHaveCount(0);
  await expect(page.getByTestId("schedule-entry")).not.toHaveAttribute(
    "data-permission-missing",
    "true",
  );
  const [, twoDayMonth, twoDayDay] = inTwoDays.split("-").map(Number);
  const todayPin = pinBar.locator('button[data-schedule-pin="reminder"]', {
    hasText: "今日 10:00-11:00 今日晨会",
  });
  const tomorrowPin = pinBar.locator('button[data-schedule-pin="reminder"]', {
    hasText: "明日 14:00-15:00 次日评审",
  });
  const twoDayPin = pinBar.locator('button[data-schedule-pin="reminder"]', {
    hasText: "后日发布",
  });
  await expect(todayPin).toBeVisible();
  await expect(tomorrowPin).toBeVisible();
  await expect(twoDayPin).toHaveCount(0);

  // Edit ONLY 后日发布 to 提前 2 天 and disable reminder on ONLY 今日晨会
  await openSchedule(page);
  await schedule.locator(".schedule-item", { hasText: "后日发布" }).click();
  await page
    .getByRole("dialog", { name: "日程详情" })
    .getByRole("button", { name: "编辑日程" })
    .click();
  const editTwoDay = page.getByRole("form", { name: "编辑日程" });
  await editTwoDay.getByLabel("提前提醒数值").fill("2");
  await editTwoDay.getByRole("button", { name: "保存日程" }).click();

  await schedule.locator(".schedule-item", { hasText: "今日晨会" }).click();
  await page
    .getByRole("dialog", { name: "日程详情" })
    .getByRole("button", { name: "编辑日程" })
    .click();
  const editToday = page.getByRole("form", { name: "编辑日程" });
  await editToday.getByLabel("开启提醒").uncheck();
  await editToday.getByRole("button", { name: "保存日程" }).click();

  await closeSchedule(page);
  await expect(
    pinBar.locator('button[data-schedule-pin="reminder"]', {
      hasText: `${twoDayMonth}月${twoDayDay}日 16:00-17:00 后日发布`,
    }),
  ).toBeVisible();
  await expect(todayPin).toHaveCount(0);
  await expect(tomorrowPin).toBeVisible();

  // Clicking tomorrow's reminder pin on canvas navigates to #/schedule and selects tomorrow's cell
  await pinBar
    .locator('button[data-schedule-pin="reminder"]', { hasText: "次日评审" })
    .click();
  await expect
    .poll(() => page.evaluate(() => location.hash))
    .toBe("#/schedule");
  await expect(schedule).toBeVisible();
  await expect(
    schedule.locator(`.schedule-month-cell[data-date="${tomorrow}"]`),
  ).toHaveAttribute("data-selected", "true");
});

test("red now-line overlays inside in-progress event, updates HUD summary, and fires browser Notification on schedule page without duplicates", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 12, 21, 0) });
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

  // Add in-progress event 11:39-13:00 at 12:21
  await openNewScheduleForm(schedule);
  const form = page.getByRole("form", { name: "新建日程" });
  await form.getByLabel("日程日期").fill("2026-12-03");
  await form.getByLabel("时间", { exact: true }).fill("11:39-13:00");
  await form.getByLabel("标题", { exact: true }).fill("吃饭");
  await form.getByRole("button", { name: "保存日程" }).click();

  const lunchItem = schedule.locator(".schedule-item", { hasText: "吃饭" });
  await expect(lunchItem).toHaveAttribute("data-in-progress", "true");
  // Cells no longer draw their own now-line; a single red rail on the far
  // left edge carries the vertical clock and extends to today's cell.
  await expect(schedule.locator(".schedule-month-grid .schedule-now-line")).toHaveCount(0);
  const rail = schedule.locator(".schedule-now-rail");
  await expect(rail).toHaveCount(1);
  const railPill = rail.locator(".schedule-now-pill");
  await expect(railPill).toHaveText("12:21");
  const pillBox = await railPill.boundingBox();
  const pageBox = await schedule.boundingBox();
  expect(pillBox).not.toBeNull();
  expect(pageBox).not.toBeNull();
  expect(Math.abs(pillBox!.x - pageBox!.x)).toBeLessThanOrEqual(1);
  expect(pillBox!.height).toBeGreaterThan(pillBox!.width);
  expect(
    await railPill.evaluate((el) => getComputedStyle(el).writingMode),
  ).toBe("vertical-rl");
  const todayCellBox = await schedule
    .locator('.schedule-month-cell[data-date="2026-12-03"]')
    .boundingBox();
  const leadBox = await rail.locator(".schedule-now-lead").boundingBox();
  const barBox = await rail.locator(".schedule-now-bar").boundingBox();
  expect(todayCellBox).not.toBeNull();
  expect(leadBox).not.toBeNull();
  expect(barBox).not.toBeNull();
  expect(leadBox!.x).toBeLessThanOrEqual(pageBox!.x + 1);
  expect(Math.abs(leadBox!.x + leadBox!.width - todayCellBox!.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(barBox!.x - todayCellBox!.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(barBox!.width - todayCellBox!.width)).toBeLessThanOrEqual(2);
  const barMidY = barBox!.y + barBox!.height / 2;
  expect(barMidY).toBeGreaterThan(todayCellBox!.y);
  expect(barMidY).toBeLessThan(todayCellBox!.y + todayCellBox!.height);
  expect(
    await rail
      .locator(".schedule-now-bar")
      .evaluate((el) => getComputedStyle(el).backgroundColor),
  ).toBe("rgb(239, 68, 68)");

  // Entry button reflects live in-progress count on canvas
  await closeSchedule(page);
  await expect(page.getByTestId("schedule-entry")).toHaveAttribute(
    "data-summary-kind",
    "active",
  );
  await expect(page.getByTestId("schedule-entry")).toContainText(
    "1个日程进行中",
  );

  await openSchedule(page);

  // Stale past start time (11:39) must not spam notifications
  expect(
    await page.evaluate(() => (window as any).__firedNotifications.length),
  ).toBe(0);

  // Add upcoming event starting at 12:22 (1 minute from now) while staying on #/schedule
  await openNewScheduleForm(schedule);
  const form2 = page.getByRole("form", { name: "新建日程" });
  await form2.getByLabel("日程日期").fill("2026-12-03");
  await form2.getByLabel("时间", { exact: true }).fill("12:22-12:40");
  await form2.getByLabel("标题", { exact: true }).fill("下午茶提醒");
  await form2.getByRole("button", { name: "保存日程" }).click();

  expect(
    await page.evaluate(() => (window as any).__firedNotifications.length),
  ).toBe(0);

  // Advance clock to 12:22:01 while viewing #/schedule -> Notification must fire immediately
  await page.clock.runFor(61_000);
  await expect
    .poll(() => page.evaluate(() => (window as any).__firedNotifications))
    .toEqual([
      expect.objectContaining({
        title: "下午茶提醒",
        body: "12:22-12:40",
      }),
    ]);

  // Advancing further does not fire a duplicate notification
  await page.clock.runFor(15_000);
  expect(
    await page.evaluate(() => (window as any).__firedNotifications.length),
  ).toBe(1);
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

test("recurring checkable schedule clears same-day reminder pin when completed and fires notification on subsequent occurrence", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 9, 59, 0) }); // 2026-12-03 09:59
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

  await openNewScheduleForm(schedule);
  const form = page.getByRole("form", { name: "新建日程" });
  await form.getByLabel("日程日期").fill("2026-12-02");
  await form.getByLabel("时间", { exact: true }).fill("10:00-10:30");
  await form.getByRole("combobox", { name: "重复频率" }).click();
  await form.getByRole("option", { name: "每天", exact: true }).click();
  await form.getByLabel("标题", { exact: true }).fill("每日站会");
  await expect(form.getByLabel("需确认完成")).toBeChecked();
  await form.getByRole("button", { name: "保存日程" }).click();

  // Verify on canvas PinBar that both Dec 3 and Dec 4 pins exist
  await closeSchedule(page);
  const pinBar = page.getByRole("navigation", { name: "Pin 定位" });
  const pins = pinBar.locator('button[data-schedule-pin="reminder"]', {
    hasText: "10:00-10:30 每日站会",
  });
  await expect(pins).toHaveCount(2);
  await expect(
    pinBar.locator('button[data-schedule-pin="reminder"]', {
      hasText: "今日 10:00-10:30 每日站会",
    }),
  ).toBeVisible();
  await expect(
    pinBar.locator('button[data-schedule-pin="reminder"]', {
      hasText: "明日 10:00-10:30 每日站会",
    }),
  ).toBeVisible();

  // Advance 61s to 10:00:01 on 2026-12-03 -> recurring notification fires
  await page.clock.runFor(61_000);
  await expect
    .poll(() => page.evaluate(() => (window as any).__firedNotifications))
    .toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          title: "每日站会",
          body: "10:00-10:30",
        }),
      ]),
    );

  // Check off today's occurrence -> today's pin clears while tomorrow's pin remains
  await openSchedule(page);
  await schedule
    .locator('.schedule-month-cell[data-date="2026-12-03"] .schedule-item', {
      hasText: "每日站会",
    })
    .locator('input[type="checkbox"]')
    .check();
  await closeSchedule(page);
  await expect(pins).toHaveCount(1);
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

test("standalone schedule auto-generates daily created content grouped by type across sub-canvases, opens deep links in a new window, and syncs live deletions", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 10, 15, 0) }); // 2026-12-03 10:15
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();

  // 1. Create a root todo card ("今日待办项")
  await page.getByRole("button", { name: "添加任务", exact: true }).click();
  const todoInput = page.getByRole("textbox", { name: "任务内容 1" });
  await expect(todoInput).toBeVisible();
  await todoInput.fill("今日待办项");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(
    page.locator(".card-todo", { hasText: "今日待办项" }),
  ).toBeVisible();

  // 2. Create a sub-canvas, enter it, and create a nested text card ("子画布笔记")
  await page.getByRole("button", { name: "创建子画布", exact: true }).click();
  await page
    .getByRole("button", { name: "进入子画布 子画布", exact: true })
    .click();
  await expect(page.locator(".canvas-navigation")).toBeVisible();
  await page.keyboard.press("n");
  const childTextEditor = page.getByRole("textbox", { name: "文件内容" });
  await expect(childTextEditor).toBeVisible();
  await childTextEditor.fill("子画布笔记");
  await page
    .locator(".card-toolbar.file-edit-toolbar")
    .getByRole("button", { name: "文件名", exact: true })
    .click();
  await page
    .locator(".card-toolbar.file-edit-toolbar")
    .getByRole("textbox", { name: "文件名", exact: true })
    .fill("子画布笔记");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(
    page.locator(".card-file", { hasText: "子画布笔记" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "返回父画布", exact: true }).click();
  await expect(
    page.locator(".card-canvas .attachment-title span"),
  ).toHaveText("子画布");

  // 3. Create a root text file card ("根画布日报.txt")
  await page.keyboard.press("n");
  const rootTextEditor = page.getByRole("textbox", { name: "文件内容" });
  await expect(rootTextEditor).toBeVisible();
  await rootTextEditor.fill("根画布日报");
  await page
    .locator(".card-toolbar.file-edit-toolbar")
    .getByRole("button", { name: "文件名", exact: true })
    .click();
  await page
    .locator(".card-toolbar.file-edit-toolbar")
    .getByRole("textbox", { name: "文件名", exact: true })
    .fill("根画布日报");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(
    page.locator(".card-file", { hasText: "根画布日报" }),
  ).toBeVisible();

  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();

  // 4. Open standalone schedule page and verify Dec 3 created-content groups
  // (tall viewport so the month grid has room to show every group expanded)
  await page.setViewportSize({ width: 1280, height: 1200 });
  const schedule = await openSchedule(page);
  const dec3Cell = schedule.locator(
    '.schedule-month-cell[data-date="2026-12-03"]',
  );
  const createdSection = dec3Cell.locator(".schedule-created-section");
  await expect(createdSection).toBeVisible();

  const textGroup = createdSection.locator(
    '.schedule-created-group[data-content-group="file"]',
  );
  await expect(textGroup).toBeVisible();
  await expect(textGroup.locator(".schedule-created-group-head")).toContainText(
    "文件",
  );
  await expect(textGroup.locator(".schedule-created-group-count")).toHaveText(
    "2",
  );
  await expect(
    textGroup.locator(".schedule-created-link", { hasText: "根画布日报" }),
  ).toBeVisible();
  const nestedLink = textGroup.locator(".schedule-created-link", {
    hasText: "子画布笔记",
  });
  await expect(nestedLink).toBeVisible();

  const todoGroup = createdSection.locator(
    '.schedule-created-group[data-content-group="todo"]',
  );
  await expect(todoGroup).toBeVisible();
  await expect(todoGroup.locator(".schedule-created-group-head")).toContainText(
    "任务",
  );
  await expect(
    todoGroup.locator(".schedule-created-link", { hasText: "今日待办项" }),
  ).toBeVisible();

  const canvasGroup = createdSection.locator(
    '.schedule-created-group[data-content-group="canvas"]',
  );
  await expect(canvasGroup).toBeVisible();
  await expect(
    canvasGroup.locator(".schedule-created-group-head"),
  ).toContainText("子画布");

  await expect(nestedLink).not.toHaveAttribute("target", "_blank");
  const nestedHref = await nestedLink.getAttribute("href");
  expect(nestedHref).toContain("canvas=");
  expect(nestedHref).toContain("card=");

  await waitScheduleSaved(page);

  // 5. Click nested content link -> navigates in-page into sub-canvas, centers and selects card
  await nestedLink.click();
  expect(page.context().pages()).toHaveLength(1);
  await expect(schedule).toHaveCount(0);
  await expect(
    page.locator(".card.card-file.selected", { hasText: "子画布笔记" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\?canvas=/);
  await expect.poll(() => page.url()).not.toContain("card=");
  await expect.poll(() => page.url()).not.toContain("#/schedule");

  // 6. Reopen schedule and inspect Day Detail Modal created-content breadcrumbs & timestamps
  await openSchedule(page);
  await dec3Cell.locator(".schedule-month-cell-head").dblclick();
  const dayDialog = page.getByRole("dialog", { name: "2026-12-03 日程" });
  await expect(dayDialog).toBeVisible();
  const dayCreated = dayDialog.locator(".schedule-day-created");
  await expect(dayCreated).toBeVisible();
  await expect(dayCreated.locator(".schedule-day-created-head")).toContainText(
    "当日创建内容",
  );
  const modalNestedLink = dayCreated.locator(".schedule-day-created-link", {
    hasText: "子画布笔记",
  });
  await expect(modalNestedLink).toBeVisible();
  await expect(modalNestedLink).not.toHaveAttribute("target", "_blank");
  await expect(
    modalNestedLink.locator(".schedule-day-created-crumb"),
  ).toContainText("子画布");
  await expect(
    modalNestedLink.locator(".schedule-day-created-time"),
  ).toContainText("10:15");
  await dayDialog.getByRole("button", { name: "关闭" }).first().click();
  await expect(dayDialog).toHaveCount(0);

  // 6b. Shorter viewports progressively collapse components (links first,
  // then group heads, finally a single "查看组件" bar) while the grid keeps
  // filling exactly one screen; collapsed content opens in a bubble.
  await page.setViewportSize({ width: 1280, height: 640 });
  await expect(dec3Cell.locator(".schedule-created-link")).toHaveCount(0);
  const groupTrigger = dec3Cell.locator(".schedule-collapsed-trigger").first();
  await expect(groupTrigger).toBeVisible();
  await groupTrigger.click();
  const componentsBubble = page.getByRole("dialog", { name: "折叠内容" });
  await expect(componentsBubble).toBeVisible();
  await expect(componentsBubble).toHaveAttribute("data-kind", "components");
  await page.keyboard.press("Escape");
  await expect(componentsBubble).toHaveCount(0);

  await page.setViewportSize({ width: 1280, height: 420 });
  const componentsBar = dec3Cell.locator(
    '.schedule-collapsed-bar[data-collapsed-kind="components"]',
  );
  await expect(componentsBar).toBeVisible();
  await expect(componentsBar).toHaveText(/查看组件 4/);
  await expect(dec3Cell.locator(".schedule-created-group")).toHaveCount(0);
  await expect
    .poll(() =>
      schedule
        .locator(".schedule-grid-wrap")
        .evaluate((el) => el.scrollHeight - el.clientHeight),
    )
    .toBeLessThanOrEqual(1);
  await componentsBar.click();
  await expect(componentsBubble).toBeVisible();
  await expect(componentsBubble).toContainText("子画布笔记");
  await expect(componentsBubble).toContainText("今日待办项");
  await page.keyboard.press("Escape");
  await expect(componentsBubble).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 1200 });

  // 7. Return to root canvas and delete root text card -> live-updates the schedule group and persists across reload
  await closeSchedule(page);
  await page.getByRole("button", { name: "返回父画布" }).click();
  const rootTextCard = page.locator(".card-file", { hasText: "根画布日报" });
  await rootTextCard.click();
  await expect(rootTextCard).toHaveClass(/selected/);
  await page.keyboard.press("Delete");
  await expect(rootTextCard).toHaveCount(0);

  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();

  await openSchedule(page);
  await expect(textGroup.locator(".schedule-created-group-count")).toHaveText(
    "1",
  );
  await expect(
    textGroup.locator(".schedule-created-link", { hasText: "根画布日报" }),
  ).toHaveCount(0);
  await expect(nestedLink).toBeVisible();

  await page.reload();
  const reloadedSchedule = page.locator(".schedule-page");
  const reloadedTextGroup = reloadedSchedule.locator(
    '.schedule-month-cell[data-date="2026-12-03"] .schedule-created-group[data-content-group="file"]',
  );
  await expect(
    reloadedTextGroup.locator(".schedule-created-group-count"),
  ).toHaveText("1");
  await expect(
    reloadedTextGroup.locator(".schedule-created-link", {
      hasText: "子画布笔记",
    }),
  ).toBeVisible();
});

test("standalone matter component supports smart parsing, updates HUD summary, auto-links with bidirectional sync, opens in new window, and persists across reload", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 9, 0, 0) }); // 2026-12-03 09:00
  await page.addInitScript(() => {
    class MockNotification {
      static permission: NotificationPermission = "granted";
      static async requestPermission(): Promise<NotificationPermission> {
        return "granted";
      }
      onclick: (() => void) | null = null;
      close() {}
      constructor() {}
    }
    Object.defineProperty(window, "Notification", {
      value: MockNotification,
      configurable: true,
      writable: true,
    });
  });

  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();

  // 1. Create standalone 事项 via right-click context menu ("新建工具" -> "事项")
  await page
    .locator(".canvas")
    .click({ button: "right", position: { x: 180, y: 120 } });
  await page.getByRole("menuitem", { name: "新建工具", exact: true }).hover();
  await page
    .getByRole("menu", { name: "新建工具组件", exact: true })
    .getByRole("menuitem", { name: "事项", exact: true })
    .click();

  const matterForm = page.getByRole("form", { name: "新建事项" });
  await expect(matterForm).toBeVisible();
  await matterForm
    .getByLabel("标题", { exact: true })
    .fill("2026-12-03 14:30-16:00 评审需求文档");
  await expect(matterForm.locator(".schedule-parse-hint")).toContainText(
    "2026-12-03",
  );
  await expect(matterForm.locator(".schedule-parse-hint")).toContainText(
    "14:30-16:00",
  );
  await matterForm.getByRole("button", { name: "保存事项" }).click();
  await expect(matterForm).toHaveCount(0);

  // 2. Standalone .card-matter and HUD summary update immediately
  const matterCard = page.locator(".card-matter").first();
  await expect(matterCard).toBeVisible();
  await expect(matterCard.locator(".matter-title")).toContainText(
    "评审需求文档",
  );
  await expect(matterCard.locator(".matter-meta")).toContainText(
    "2026年12月3日",
  );
  await expect(matterCard.locator(".matter-meta")).toContainText("14:30-16:00");
  await expect(matterCard.locator(".matter-meta")).toContainText("提前 1 天");

  const entryButton = page.getByTestId("schedule-entry");
  await expect(entryButton).toContainText("1个即将到来的日程");
  const pinBar = page.getByRole("navigation", { name: "Pin 定位" });
  const reminderPins = pinBar.locator('button[data-schedule-pin="reminder"]', {
    hasText: "评审需求文档",
  });
  await expect(reminderPins).toHaveCount(1);

  // 3. Standalone schedule associates the matter on 2026-12-03
  const schedule = await openSchedule(page);
  const dec3Cell = schedule.locator(
    '.schedule-month-cell[data-date="2026-12-03"]',
  );
  const linkedItem = dec3Cell.locator(".schedule-item", {
    hasText: "评审需求文档",
  });
  await expect(linkedItem).toBeVisible();
  await expect(linkedItem).toHaveAttribute("data-source", "matter");

  await dec3Cell.locator(".schedule-month-cell-head").dblclick();
  const dayDialog = page.getByRole("dialog", { name: "2026-12-03 日程" });
  await expect(dayDialog).toBeVisible();
  const modalMatterItem = dayDialog.locator(".schedule-modal-item", {
    hasText: "评审需求文档",
  });
  await expect(
    modalMatterItem.locator(".schedule-item-matter-badge"),
  ).toHaveText("关联事项");
  await expect(
    modalMatterItem.locator(".schedule-item-jump-link"),
  ).not.toHaveAttribute("target", "_blank");
  await dayDialog.getByRole("button", { name: "关闭" }).first().click();

  // Matter itself is not duplicated as a created-content link
  await expect(
    dec3Cell.locator(".schedule-created-link", { hasText: "评审需求文档" }),
  ).toHaveCount(0);

  // 4. Bidirectional completion sync between standalone MatterCard and SchedulePage + PinBar + entry summary
  await closeSchedule(page);
  await matterCard.locator(".matter-check").check();
  await expect(matterCard.locator(".matter-card")).toHaveAttribute(
    "data-completed",
    "true",
  );
  await expect(reminderPins).toHaveCount(0);
  await expect(entryButton).toContainText("今日日程已完成");

  await openSchedule(page);
  await expect(linkedItem).toHaveAttribute("data-completed", "true");
  await linkedItem.locator(".schedule-item-check").uncheck();
  await expect(linkedItem).not.toHaveAttribute("data-completed", "true");

  await closeSchedule(page);
  await expect(matterCard.locator(".matter-card")).not.toHaveAttribute(
    "data-completed",
    "true",
  );
  await expect(reminderPins).toHaveCount(1);
  await expect(entryButton).toContainText("1个即将到来的日程");

  // 5. Click linked item in standalone schedule -> "在画布中定位" deep link locates MatterCard in-page
  await openSchedule(page);
  await waitScheduleSaved(page);
  await linkedItem.locator(".schedule-item-title").click();
  const popover = page.getByRole("dialog", { name: "日程详情" });
  await expect(popover).toBeVisible();
  await expect(popover.locator(".schedule-popover-source")).toHaveText(
    "关联事项",
  );
  const viewLink = popover.locator(".schedule-popover-link");
  await expect(viewLink).toBeVisible();
  await expect(viewLink).toHaveText(/在画布中定位/);
  await expect(viewLink).not.toHaveAttribute("target", "_blank");

  await viewLink.click();
  expect(page.context().pages()).toHaveLength(1);
  await expect(schedule).toHaveCount(0);
  await expect(
    page.locator(".card-matter.selected", { hasText: "评审需求文档" }),
  ).toBeVisible();
  await expect.poll(() => page.url()).not.toContain("card=");
  await expect.poll(() => page.url()).not.toContain("#/schedule");

  // 6. Reopen schedule and edit matter from #/schedule popover into a cross-day matter (tests interactive modal above inert canvas)
  await openSchedule(page);
  await linkedItem.locator(".schedule-item-title").click();
  await expect(popover).toBeVisible();
  await popover.getByRole("button", { name: "编辑事项" }).click();
  const editForm = page.getByRole("form", { name: "编辑事项" });
  await expect(editForm).toBeVisible();
  await editForm.getByLabel("跨日期").check();
  await editForm.getByLabel("事项日期").fill("2026-12-03");
  await editForm.getByLabel("事项结束日期").fill("2026-12-05");
  await editForm.getByLabel("标题", { exact: true }).fill("跨天需求评审方案");
  await editForm.getByRole("button", { name: "保存事项" }).click();

  const spanBar = schedule.locator(".schedule-span-bar", {
    hasText: "跨天需求评审方案",
  });
  await expect(spanBar).toHaveCount(1);
  await expect(spanBar).toHaveAttribute("data-col-span", "3");
  await waitScheduleSaved(page);

  await closeSchedule(page);
  await expect(matterCard.locator(".matter-title")).toHaveText(
    "跨天需求评审方案",
  );
  await expect(matterCard.locator(".matter-meta")).toContainText(
    "2026年12月3日 – 12月5日",
  );

  // 7. Reload persistence and delete from #/schedule removes standalone matter card on canvas
  await page.reload();
  const reloadedMatter = page.locator(".card-matter", {
    hasText: "跨天需求评审方案",
  });
  await expect(reloadedMatter).toBeVisible();

  await openSchedule(page);
  const reloadedSpanBar = schedule.locator(".schedule-span-bar", {
    hasText: "跨天需求评审方案",
  });
  await expect(reloadedSpanBar).toBeVisible();
  await reloadedSpanBar.click();
  const reloadedPopover = page.getByRole("dialog", { name: "日程详情" });
  await expect(reloadedPopover).toBeVisible();
  await reloadedPopover.getByRole("button", { name: "删除事项" }).click();
  await expect(reloadedSpanBar).toHaveCount(0);

  await closeSchedule(page);
  await expect(reloadedMatter).toHaveCount(0);
});

test("entry button sits left of Settings, summarizes live today schedule states and locale, excludes canvas calendar tool, and supports #/schedule routing and Escape", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 9, 0, 0) }); // 2026-12-03 09:00
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();

  // Canvas "新建工具" menu excludes 日历 / 日程
  await page
    .locator(".canvas")
    .click({ button: "right", position: { x: 160, y: 140 } });
  await page.getByRole("menuitem", { name: "新建工具", exact: true }).hover();
  const toolMenu = page.getByRole("menu", {
    name: "新建工具组件",
    exact: true,
  });
  await expect(toolMenu.getByRole("menuitem", { name: "日历" })).toHaveCount(0);
  await expect(toolMenu.getByRole("menuitem", { name: "日程" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Entry button sits strictly left of Settings trigger and displays "本日无日程"
  const entryButton = page.getByTestId("schedule-entry");
  const settingsTrigger = page.getByRole("button", {
    name: "设置",
    exact: true,
  });
  await expect(entryButton).toBeVisible();
  await expect(entryButton).toHaveAttribute("data-summary-kind", "empty");
  await expect(entryButton).toContainText("本日无日程");
  const entryBox = (await entryButton.boundingBox())!;
  const settingsBox = (await settingsTrigger.boundingBox())!;
  expect(entryBox.x + entryBox.width).toBeLessThanOrEqual(settingsBox.x);

  // Add upcoming normal checkable item (11:00-12:00) -> "1个即将到来的日程"
  const schedule = await openSchedule(page);
  await openNewScheduleForm(schedule);
  const form1 = page.getByRole("form", { name: "新建日程" });
  await form1.getByLabel("日程日期").fill("2026-12-03");
  await form1.getByLabel("时间", { exact: true }).fill("11:00-12:00");
  await form1.getByLabel("标题", { exact: true }).fill("例行同步");
  await form1.getByLabel("需确认完成").check();
  await form1.getByRole("button", { name: "保存日程" }).click();

  await closeSchedule(page);
  await expect(entryButton).toHaveAttribute("data-summary-kind", "upcoming");
  await expect(entryButton).toContainText("1个即将到来的日程");

  // Add important (info) item (14:00-15:00) -> "1个重要日程"
  await openSchedule(page);
  await openNewScheduleForm(schedule);
  const form2 = page.getByRole("form", { name: "新建日程" });
  await form2.getByLabel("日程日期").fill("2026-12-03");
  await form2.getByLabel("时间", { exact: true }).fill("14:00-15:00");
  await form2.getByRole("combobox", { name: "日程重要性" }).click();
  await form2.getByRole("option", { name: "重要", exact: true }).click();
  await form2.getByLabel("标题", { exact: true }).fill("版本方案确认");
  await form2.getByRole("button", { name: "保存日程" }).click();

  await closeSchedule(page);
  await expect(entryButton).toHaveAttribute("data-summary-kind", "important");
  await expect(entryButton).toContainText("1个重要日程");

  // Add standalone urgent (danger) matter for today (15:00-16:00) on canvas -> "2个重要日程" (danger)
  await page
    .locator(".canvas")
    .click({ button: "right", position: { x: 220, y: 160 } });
  await page.getByRole("menuitem", { name: "新建工具", exact: true }).hover();
  await page
    .getByRole("menu", { name: "新建工具组件", exact: true })
    .getByRole("menuitem", { name: "事项", exact: true })
    .click();
  const matterForm = page.getByRole("form", { name: "新建事项" });
  await matterForm.getByRole("combobox", { name: "事项重要性" }).click();
  await matterForm
    .getByRole("option", { name: "紧急", exact: true })
    .click();
  await matterForm
    .getByLabel("标题", { exact: true })
    .fill("2026-12-03 15:00-16:00 紧急线上故障复核");
  await matterForm.getByRole("button", { name: "保存事项" }).click();

  await expect(entryButton).toHaveAttribute("data-summary-kind", "danger");
  await expect(entryButton).toContainText("2个重要日程");

  // Delete urgent matter on canvas and delete info item in schedule, complete remaining item -> "今日日程已完成"
  const matterCard = page.locator(".card-matter").first();
  await matterCard.click({ position: { x: 16, y: 16 } });
  await expect(matterCard).toHaveClass(/selected/);
  await page.keyboard.press("Delete");
  await expect(matterCard).toHaveCount(0);

  await openSchedule(page);
  await schedule.locator(".schedule-item", { hasText: "版本方案确认" }).click();
  await page
    .getByRole("dialog", { name: "日程详情" })
    .getByRole("button", { name: "删除日程" })
    .click();

  await schedule
    .locator('.schedule-month-cell[data-date="2026-12-03"] .schedule-item', {
      hasText: "例行同步",
    })
    .locator('input[type="checkbox"]')
    .check();
  await waitScheduleSaved(page);

  await closeSchedule(page);
  await expect(entryButton).toHaveAttribute("data-summary-kind", "done");
  await expect(entryButton).toContainText("今日日程已完成");

  // Direct #/schedule URL navigation, reload, and Escape closes back to canvas
  await page.goto("/#/schedule");
  await expect(schedule).toBeVisible();
  await expect(schedule).toContainText("例行同步");
  await page.reload();
  await expect(schedule).toBeVisible();
  await expect(schedule).toContainText("例行同步");

  await page.keyboard.press("Escape");
  await expect(schedule).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("");

  // Switching language to English updates summary text live
  const dialog = await openSettingsDialog(page, "偏好设置");
  await dialog.getByRole("slider", { name: "语言", exact: true }).press("End");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(entryButton).toContainText("Today's schedule done");
});

test("legacy workspace JSON with calendar/schedule cards auto-migrates items into standalone schedule and drops legacy cards", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 9, 0, 0) });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();

  await page.getByTestId("import").setInputFiles({
    name: "legacy-workspace.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        groups: [],
        cards: [
          {
            id: "legacy-cal-1",
            kind: "calendar",
            title: "日历",
            text: JSON.stringify({
              version: 1,
              month: "2026-12",
              selectedDate: "2026-12-03",
              items: [
                {
                  id: "old-item-1",
                  date: "2026-12-03",
                  time: "10:00-11:00",
                  title: "旧版日历迁移日程",
                  tone: "info",
                },
              ],
            }),
            x: 40,
            y: 60,
            width: 340,
            height: 360,
            displayMode: "medium",
            color: "#ffffff",
          },
          {
            id: "legacy-sch-1",
            kind: "schedule",
            title: "日程",
            text: JSON.stringify({
              version: 1,
              month: "2026-12",
              selectedDate: "2026-12-04",
              items: [
                {
                  id: "old-item-2",
                  date: "2026-12-04",
                  time: "15:00-16:00",
                  title: "旧版组件迁移日程",
                  tone: "normal",
                },
              ],
            }),
            x: 420,
            y: 60,
            width: 340,
            height: 360,
            displayMode: "medium",
            color: "#ffffff",
          },
          {
            id: "keep-text-1",
            kind: "text",
            title: "",
            text: "保留的普通文本",
            x: 800,
            y: 80,
            width: 240,
            height: 120,
            color: "#ffffff",
          },
        ],
        connections: [
          {
            id: "conn-legacy-1",
            from: { card: "legacy-cal-1", side: "e", t: 0.5 },
            to: { card: "keep-text-1", side: "w", t: 0.5 },
          },
        ],
      }),
    ),
  });

  await page.getByRole("button", { name: "确认替换" }).click();
  await expect(page.locator(".card-calendar")).toHaveCount(0);
  await expect(page.locator(".card-schedule")).toHaveCount(0);
  await expect(page.getByTestId("card")).toHaveCount(1);
  await expect(
    page.locator(".card-file .file-content-thumbnail"),
  ).toHaveText("保留的普通文本");
  await expect(page.locator(".connection")).toHaveCount(0);
  await expect(page.getByTestId("schedule-entry")).toContainText("1个重要日程");

  const schedule = await openSchedule(page);
  await expect(schedule).toContainText("旧版日历迁移日程");
  await expect(schedule).toContainText("旧版组件迁移日程");
  await waitScheduleSaved(page);

  await page.reload();
  const reloadedSchedule = page.locator(".schedule-page");
  await expect(reloadedSchedule).toContainText("旧版日历迁移日程");
  await expect(reloadedSchedule).toContainText("旧版组件迁移日程");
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

test("right-click 2D drag shows distinct sheet boundaries, navigates smoothly across months and years past 50%, and supports Escape cancel", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 9, 0, 0) });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const schedule = await openSchedule(page);
  const viewport = schedule.locator(".schedule-pan-viewport");
  const activeSheet = schedule.locator(".schedule-grid-wrap");
  const monthLabel = schedule.locator(".schedule-week-range");
  const returnCurrentBtn = schedule
    .locator(".schedule-header")
    .getByRole("button", { name: "回到当前月份" });
  await expect(monthLabel).toHaveText("2026年12月");
  await expect(returnCurrentBtn).toHaveCount(0);
  await expect(schedule.locator(".schedule-pan-neighbor")).toHaveCount(0);

  // Verify contextmenu is prevented inside the schedule pan viewport
  const ctxPrevented = await viewport.evaluate((el) => {
    const evt = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
    });
    el.dispatchEvent(evt);
    return evt.defaultPrevented;
  });
  expect(ctxPrevented).toBe(true);

  const dragRight = async (
    startXRatio: number,
    startYRatio: number,
    dxRatio: number,
    dyRatio: number,
  ) => {
    const box = (await viewport.boundingBox())!;
    const sx = box.x + box.width * startXRatio;
    const sy = box.y + box.height * startYRatio;
    const ex = box.x + box.width * (startXRatio + dxRatio);
    const ey = box.y + box.height * (startYRatio + dyRatio);
    await page.mouse.move(sx, sy);
    await page.mouse.down({ button: "right" });
    await page.mouse.move(ex, ey, { steps: 10 });
  };

  const waitSettled = async () => {
    await expect(viewport).not.toHaveAttribute("data-pan-phase");
    await expect(schedule.locator(".schedule-pan-neighbor")).toHaveCount(0);
    await expect(schedule.locator(".schedule-pan-stage")).toHaveJSProperty(
      "style.transform",
      "",
    );
  };

  // 1. Drag <= 50% (35% right & down) -> shows clear gutter gaps & target frame, snaps back to 2026-12
  await dragRight(0.25, 0.25, 0.35, 0.35);
  await expect(schedule).toHaveAttribute("data-panning", "true");
  await expect(viewport).toHaveAttribute("data-pan-phase", "dragging");
  const midUpNeighbor = schedule.locator(
    '.schedule-pan-neighbor[data-pan-col="0"][data-pan-row="-1"]',
  );
  const midLeftNeighbor = schedule.locator(
    '.schedule-pan-neighbor[data-pan-col="-1"][data-pan-row="0"]',
  );
  await expect(midUpNeighbor).toHaveAttribute("data-pan-month", "2026-11");
  await expect(midLeftNeighbor).toHaveAttribute("data-pan-month", "2025-12");
  await expect(activeSheet).toHaveAttribute("data-pan-target", "true");
  await expect(
    schedule.locator(".schedule-pan-active-overlay .schedule-pan-badge"),
  ).toHaveAttribute("data-pan-target", "true");

  // Verify explicit physical gutter gap (>= 16px) and distinct framing between months/years
  const activeBox = (await activeSheet.boundingBox())!;
  const upBox = (await midUpNeighbor.boundingBox())!;
  const leftBox = (await midLeftNeighbor.boundingBox())!;
  expect(activeBox.y - (upBox.y + upBox.height)).toBeGreaterThanOrEqual(16);
  expect(activeBox.x - (leftBox.x + leftBox.width)).toBeGreaterThanOrEqual(16);
  await expect(activeSheet).not.toHaveCSS("box-shadow", "none");

  await expect(monthLabel).toHaveText("2026年12月");
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(monthLabel).toHaveText("2026年12月");
  await expect(returnCurrentBtn).toHaveCount(0);

  // 2. Drag DOWN > 50% -> above is previous month (2026-11), return button appears
  await dragRight(0.5, 0.15, 0, 0.6);
  const upNeighbor = schedule.locator(
    '.schedule-pan-neighbor[data-pan-col="0"][data-pan-row="-1"]',
  );
  await expect(upNeighbor).toHaveAttribute("data-pan-month", "2026-11");
  await expect(upNeighbor).toHaveAttribute("data-pan-target", "true");
  await expect(activeSheet).not.toHaveAttribute("data-pan-target");
  await expect(monthLabel).toHaveText("2026年11月");
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(monthLabel).toHaveText("2026年11月");
  await expect(returnCurrentBtn).toBeVisible();
  await expect(
    schedule.locator(
      '.schedule-month-cell[data-date="2026-11-15"]:not([data-outside-month])',
    ),
  ).toBeVisible();

  // 3. Drag UP > 50% -> below is next month (2026-12), return button hides; again -> 2027-01
  await dragRight(0.5, 0.85, 0, -0.6);
  const downNeighbor = schedule.locator(
    '.schedule-pan-neighbor[data-pan-col="0"][data-pan-row="1"]',
  );
  await expect(downNeighbor).toHaveAttribute("data-pan-month", "2026-12");
  await expect(downNeighbor).toHaveAttribute("data-pan-target", "true");
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(monthLabel).toHaveText("2026年12月");
  await expect(returnCurrentBtn).toHaveCount(0);

  await dragRight(0.5, 0.85, 0, -0.6);
  await expect(
    schedule.locator(
      '.schedule-pan-neighbor[data-pan-col="0"][data-pan-row="1"]',
    ),
  ).toHaveAttribute("data-pan-month", "2027-01");
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(monthLabel).toHaveText("2027年1月");
  await expect(returnCurrentBtn).toBeVisible();

  // Drag DOWN > 50% to return to 2026-12
  await dragRight(0.5, 0.15, 0, 0.6);
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(monthLabel).toHaveText("2026年12月");
  await expect(returnCurrentBtn).toHaveCount(0);

  // 4. Drag RIGHT > 50% -> left is previous year (2025-12)
  await dragRight(0.15, 0.5, 0.6, 0);
  const leftNeighbor = schedule.locator(
    '.schedule-pan-neighbor[data-pan-col="-1"][data-pan-row="0"]',
  );
  await expect(leftNeighbor).toHaveAttribute("data-pan-month", "2025-12");
  await expect(leftNeighbor).toHaveAttribute("data-pan-target", "true");
  await expect(monthLabel).toHaveText("2025年12月");
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(monthLabel).toHaveText("2025年12月");
  await expect(returnCurrentBtn).toBeVisible();
  await expect(
    schedule.locator(
      '.schedule-month-cell[data-date="2025-12-15"]:not([data-outside-month])',
    ),
  ).toBeVisible();

  // 5. Drag LEFT > 50% -> right is next year (2026-12), and again -> 2027-12
  await dragRight(0.85, 0.5, -0.6, 0);
  const rightNeighbor = schedule.locator(
    '.schedule-pan-neighbor[data-pan-col="1"][data-pan-row="0"]',
  );
  await expect(rightNeighbor).toHaveAttribute("data-pan-month", "2026-12");
  await expect(rightNeighbor).toHaveAttribute("data-pan-target", "true");
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(monthLabel).toHaveText("2026年12月");
  await expect(returnCurrentBtn).toHaveCount(0);

  await dragRight(0.85, 0.5, -0.6, 0);
  await expect(
    schedule.locator(
      '.schedule-pan-neighbor[data-pan-col="1"][data-pan-row="0"]',
    ),
  ).toHaveAttribute("data-pan-month", "2027-12");
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(monthLabel).toHaveText("2027年12月");

  // 6. Diagonal drag (LEFT + UP > 50% from 2026-12 -> 2028-01)
  await returnCurrentBtn.click();
  await expect(monthLabel).toHaveText("2026年12月");
  await dragRight(0.85, 0.85, -0.6, -0.6);
  const diagNeighbor = schedule.locator(
    '.schedule-pan-neighbor[data-pan-col="1"][data-pan-row="1"]',
  );
  await expect(diagNeighbor).toHaveAttribute("data-pan-month", "2028-01");
  await expect(diagNeighbor).toHaveAttribute("data-pan-target", "true");
  await expect(monthLabel).toHaveText("2028年1月");
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(monthLabel).toHaveText("2028年1月");

  // 7. Escape mid-drag cancels pan back to current month without closing schedule page
  await dragRight(0.5, 0.15, 0, 0.6);
  await expect(monthLabel).toHaveText("2027年12月");
  await page.keyboard.press("Escape");
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(schedule).toBeVisible();
  await expect(monthLabel).toHaveText("2028年1月");
});

test("top year/month nav buttons transition with a gentler overlapped nonlinear zoom and glide animation with tighter (1/3) month gaps", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 9, 0, 0) });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const schedule = await openSchedule(page);
  const viewport = schedule.locator(".schedule-pan-viewport");
  const weekNav = schedule.locator(".schedule-week-nav");
  const monthLabel = schedule.locator(".schedule-week-range");
  await expect(monthLabel).toHaveText("2026年12月");

  type Box = { x: number; y: number; width: number; height: number };
  type FrameSample = {
    ts: number;
    x: number;
    y: number;
    scale: number;
    gap: number;
    activeTarget: string | null;
    activeBadge: string | null;
    activeBox: Box | null;
    neighbors: {
      col: string | null;
      row: string | null;
      month: string | null;
      badge: string | null;
      box: Box;
    }[];
  };

  const startTransitionSampler = () =>
    page.evaluate(() => {
      const samples: FrameSample[] = [];
      let initialFrame: FrameSample | null = null;
      let active = true;
      let rafId = 0;

      const capture = (ts: number): FrameSample => {
        const stage = document.querySelector<HTMLElement>(".schedule-pan-stage");
        const transform = stage?.style.transform || "";
        const t = transform.match(
          /translate3d\(\s*([-\d.eE]+)px,\s*([-\d.eE]+)px/,
        );
        const s = transform.match(/scale\(\s*([-\d.eE]+)\s*\)/);
        const gapRaw = stage?.style.getPropertyValue("--schedule-pan-gap") || "";
        const activeSheet = document.querySelector(".schedule-grid-wrap");
        const ab = activeSheet?.getBoundingClientRect();
        const toBox = (r: DOMRect) => ({
          x: r.x,
          y: r.y,
          width: r.width,
          height: r.height,
        });
        return {
          ts,
          x: t ? Number(t[1]) : 0,
          y: t ? Number(t[2]) : 0,
          scale: s ? Number(s[1]) : 1,
          gap: gapRaw ? parseFloat(gapRaw) : 20,
          activeTarget: activeSheet?.getAttribute("data-pan-target") ?? null,
          activeBadge:
            document.querySelector(
              ".schedule-pan-active-overlay .schedule-pan-badge",
            )?.textContent ?? null,
          activeBox: ab ? toBox(ab) : null,
          neighbors: Array.from(
            document.querySelectorAll(".schedule-pan-neighbor"),
          ).map((el) => ({
            col: el.getAttribute("data-pan-col"),
            row: el.getAttribute("data-pan-row"),
            month: el.getAttribute("data-pan-month"),
            badge: el.querySelector(".schedule-pan-badge")?.textContent ?? null,
            box: toBox(el.getBoundingClientRect()),
          })),
        };
      };

      const tick = (ts: number) => {
        const vp = document.querySelector(".schedule-pan-viewport");
        if (vp?.getAttribute("data-pan-phase") === "settling") {
          samples.push(capture(ts));
        }
        if (active) rafId = requestAnimationFrame(tick);
      };

      const vp = document.querySelector(".schedule-pan-viewport");
      const observer = new MutationObserver(() => {
        if (!initialFrame && vp?.getAttribute("data-pan-phase") === "settling") {
          initialFrame = capture(0);
          rafId = requestAnimationFrame(tick);
          observer.disconnect();
        }
      });
      if (vp) {
        observer.observe(vp, {
          attributes: true,
          attributeFilter: ["data-pan-phase"],
        });
      }

      (window as unknown as Record<string, unknown>).__collectPanSamples =
        () => {
          active = false;
          observer.disconnect();
          if (rafId) cancelAnimationFrame(rafId);
          return { initialFrame, samples };
        };
    });

  const verifyNavTransition = async (opts: {
    buttonName: string;
    expectedHeading: string;
    expectedMonthIso: string;
    outgoingCol: number;
    outgoingRow: number;
    outgoingMonthIso: string;
    outgoingHeading: string;
    axis: "x" | "y";
    expectedSign: 1 | -1;
  }) => {
    await startTransitionSampler();
    await weekNav.getByRole("button", { name: opts.buttonName }).click();
    await expect(monthLabel).toHaveText(opts.expectedHeading);

    // Settles cleanly back to an unscaled stage with the default pane gap
    await expect(viewport).not.toHaveAttribute("data-pan-phase");
    await expect(schedule.locator(".schedule-pan-neighbor")).toHaveCount(0);
    await expect(schedule.locator(".schedule-pan-stage")).toHaveJSProperty(
      "style.transform",
      "",
    );
    expect(
      await schedule
        .locator(".schedule-pan-stage")
        .evaluate((el) => el.style.getPropertyValue("--schedule-pan-gap")),
    ).toBe("");
    await expect(
      schedule.locator(
        `.schedule-month-cell[data-date="${opts.expectedMonthIso}-15"]:not([data-outside-month])`,
      ),
    ).toBeVisible();

    const result = await page.evaluate(() => {
      const w = window as unknown as Record<
        string,
        () => { initialFrame: FrameSample | null; samples: FrameSample[] }
      >;
      return w.__collectPanSamples();
    });

    const initial = result.initialFrame;
    expect(initial).not.toBeNull();
    expect(initial!.activeTarget).toBe("true");
    expect(initial!.activeBadge).toBe(opts.expectedHeading);
    const outgoing = initial!.neighbors.find(
      (n) =>
        n.col === String(opts.outgoingCol) && n.row === String(opts.outgoingRow),
    );
    expect(outgoing).toBeDefined();
    expect(outgoing!.month).toBe(opts.outgoingMonthIso);
    expect(outgoing!.badge).toBe(opts.outgoingHeading);
    const mainVal = (f: FrameSample) => (opts.axis === "x" ? f.x : f.y);
    const crossVal = (f: FrameSample) => (opts.axis === "x" ? f.y : f.x);
    expect(crossVal(initial!)).toBe(0);
    expect(Math.sign(mainVal(initial!))).toBe(opts.expectedSign);
    const ab = initial!.activeBox!;
    const nb = outgoing!.box;
    const sheetGap =
      opts.axis === "y"
        ? opts.expectedSign > 0
          ? ab.y - (nb.y + nb.height)
          : nb.y - (ab.y + ab.height)
        : opts.expectedSign > 0
          ? ab.x - (nb.x + nb.width)
          : nb.x - (ab.x + ab.width);
    expect(sheetGap).toBeGreaterThanOrEqual(16);

    const samples = result.samples;
    expect(samples.length).toBeGreaterThanOrEqual(6);
    // Normalised camera position in pane units (translate is pre-multiplied
    // by the scale, so divide it out before comparing frames).
    const extent = opts.axis === "x" ? ab.width : ab.height;
    const norm = (f: FrameSample) =>
      Math.abs(mainVal(f) / f.scale) / (extent + f.gap);

    let minIdx = 0;
    let maxGapIdx = 0;
    samples.forEach((s, i) => {
      expect(crossVal(s)).toBe(0);
      if (s.scale < samples[minIdx].scale) minIdx = i;
      if (s.gap > samples[maxGapIdx].gap) maxGapIdx = i;
    });
    const minScale = samples[minIdx].scale;
    const maxGap = samples[maxGapIdx].gap;
    // 1) Gentle pull-back zoom and tighter (1/3) zoomed-out month gap
    expect(minScale).toBeLessThan(0.82);
    expect(minScale).toBeGreaterThan(0.65);
    expect(maxGap).toBeGreaterThan(26);
    expect(maxGap).toBeLessThanOrEqual(34);

    // Scale never grows before reaching the minimum and never shrinks after
    // enlarging begins; gaps mirror it (widen while shrinking, close while growing).
    const firstMin = samples.findIndex((s) => s.scale <= minScale + 1e-3);
    const lastMin =
      samples.length -
      1 -
      [...samples].reverse().findIndex((s) => s.scale <= minScale + 1e-3);
    for (let i = 1; i < samples.length; i++) {
      const prev = samples[i - 1];
      const cur = samples[i];
      if (i <= firstMin) {
        expect(cur.scale).toBeLessThanOrEqual(prev.scale + 1e-3);
        expect(cur.gap).toBeGreaterThanOrEqual(prev.gap - 0.5);
      } else if (i > lastMin) {
        expect(cur.scale).toBeGreaterThanOrEqual(prev.scale - 1e-3);
        expect(cur.gap).toBeLessThanOrEqual(prev.gap + 0.5);
      }
      // Camera only ever approaches the target
      expect(norm(cur)).toBeLessThanOrEqual(norm(prev) + 0.02);
    }

    // 2) Early shrink eases out softly before glide ramps up, then overlaps smoothly into travel
    const startNorm = norm(samples[0]);
    expect(startNorm).toBeGreaterThan(0.8);
    const earlyShrink = samples.filter((s, i) => i < firstMin && s.scale > 0.93);
    expect(earlyShrink.length).toBeGreaterThan(0);
    for (const s of earlyShrink) {
      expect(Math.abs(norm(s) - startNorm)).toBeLessThan(0.02);
    }
    expect(norm(samples[firstMin])).toBeLessThan(startNorm - 0.1);
    expect(norm(samples[firstMin])).toBeGreaterThan(0.15);

    // 3) Zoomed-out glide cruises smoothly with nonlinear ease-in and ease-out pacing
    const travelling = samples.filter(
      (s) =>
        s.scale <= minScale + 1e-3 &&
        norm(s) > 0.05 &&
        norm(s) < startNorm - 0.05,
    );
    expect(travelling.length).toBeGreaterThan(1);
    const firstMoving = samples.findIndex((s) => norm(s) < startNorm - 0.005);
    const lastMoving =
      samples.length -
      1 -
      [...samples].reverse().findIndex((s) => norm(s) > 0.005);
    const moveStart = Math.max(0, firstMoving - 1);
    const moveEnd = Math.min(samples.length - 1, lastMoving + 1);
    const moveSlice = samples.slice(moveStart, moveEnd + 1);
    const speeds = moveSlice
      .map((s, i, arr) => {
        if (i === 0) return 0;
        const dn = Math.max(0, norm(arr[i - 1]) - norm(s));
        const dt = s.ts - arr[i - 1].ts;
        return dt > 0 ? dn / dt : dn;
      })
      .slice(1);
    if (speeds.length >= 6) {
      const peak = Math.max(...speeds);
      expect(peak).toBeGreaterThan(speeds[0] * 1.3);
      expect(peak).toBeGreaterThan(speeds[speeds.length - 1] * 1.3);
    }

    // 4) Enlarging overlaps the gentle tail of travel, then finishes settling in place
    expect(norm(samples[lastMin])).toBeGreaterThan(0.05);
    expect(norm(samples[lastMin])).toBeLessThan(startNorm - 0.3);
    const lateGrowing = samples.filter(
      (s, i) => i > lastMin && s.scale > 0.9 && s.scale < 0.99,
    );
    expect(lateGrowing.length).toBeGreaterThan(0);
    for (const s of lateGrowing) {
      expect(norm(s)).toBeLessThan(0.02);
    }
  };

  // 1. 下个月: 2026-12 -> 2027-01 (outgoing 2026-12 above at row -1, stage slides UP y > 0 -> 0)
  await verifyNavTransition({
    buttonName: "下个月",
    expectedHeading: "2027年1月",
    expectedMonthIso: "2027-01",
    outgoingCol: 0,
    outgoingRow: -1,
    outgoingMonthIso: "2026-12",
    outgoingHeading: "2026年12月",
    axis: "y",
    expectedSign: 1,
  });

  // 2. 上个月: 2027-01 -> 2026-12 (outgoing 2027-01 below at row +1, stage slides DOWN y < 0 -> 0)
  await verifyNavTransition({
    buttonName: "上个月",
    expectedHeading: "2026年12月",
    expectedMonthIso: "2026-12",
    outgoingCol: 0,
    outgoingRow: 1,
    outgoingMonthIso: "2027-01",
    outgoingHeading: "2027年1月",
    axis: "y",
    expectedSign: -1,
  });

  // 3. 下一年: 2026-12 -> 2027-12 (outgoing 2026-12 left at col -1, stage slides LEFT x > 0 -> 0)
  await verifyNavTransition({
    buttonName: "下一年",
    expectedHeading: "2027年12月",
    expectedMonthIso: "2027-12",
    outgoingCol: -1,
    outgoingRow: 0,
    outgoingMonthIso: "2026-12",
    outgoingHeading: "2026年12月",
    axis: "x",
    expectedSign: 1,
  });

  // 4. 上一年: 2027-12 -> 2026-12 (outgoing 2027-12 right at col +1, stage slides RIGHT x < 0 -> 0)
  await verifyNavTransition({
    buttonName: "上一年",
    expectedHeading: "2026年12月",
    expectedMonthIso: "2026-12",
    outgoingCol: 1,
    outgoingRow: 0,
    outgoingMonthIso: "2027-12",
    outgoingHeading: "2027年12月",
    axis: "x",
    expectedSign: -1,
  });

  // 5. Rapid consecutive clicks (下一年 then 下个月 mid-flight) retarget diagonally and settle on 2028-01
  await weekNav.getByRole("button", { name: "下一年" }).click();
  await expect(viewport).toHaveAttribute("data-pan-phase", "settling");
  await page.waitForTimeout(60);
  await weekNav.getByRole("button", { name: "下个月" }).click();
  await expect(monthLabel).toHaveText("2028年1月");
  await expect(viewport).not.toHaveAttribute("data-pan-phase");
  await expect(schedule.locator(".schedule-pan-neighbor")).toHaveCount(0);
  await expect(
    schedule.locator(
      '.schedule-month-cell[data-date="2028-01-15"]:not([data-outside-month])',
    ),
  ).toBeVisible();

  await schedule
    .locator(".schedule-header")
    .getByRole("button", { name: "回到当前月份" })
    .click();
  await expect(monthLabel).toHaveText("2026年12月");

  // 6. Reduced motion switches immediately without entering pan transition
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => {
    let sawPanPhase = false;
    const vp = document.querySelector(".schedule-pan-viewport");
    const observer = new MutationObserver(() => {
      if (vp?.getAttribute("data-pan-phase")) sawPanPhase = true;
    });
    if (vp) {
      observer.observe(vp, {
        attributes: true,
        attributeFilter: ["data-pan-phase"],
      });
    }
    (window as unknown as Record<string, unknown>).__checkReducedMotion = () => {
      observer.disconnect();
      return sawPanPhase;
    };
  });
  await weekNav.getByRole("button", { name: "上个月" }).click();
  await expect(monthLabel).toHaveText("2026年11月");
  await weekNav.getByRole("button", { name: "上一年" }).click();
  await expect(monthLabel).toHaveText("2025年11月");
  await expect(schedule.locator(".schedule-pan-neighbor")).toHaveCount(0);
  expect(
    await page.evaluate(() => {
      const w = window as unknown as Record<string, () => boolean>;
      return w.__checkReducedMotion();
    }),
  ).toBe(false);
});



test("schedule entry button expands into the page through a clip-path mask reveal instead of a scale", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const entry = page.getByTestId("schedule-entry");
  await expect(entry).toBeEnabled();
  const entryBox = (await entry.boundingBox())!;

  await page.evaluate(() => {
    const frames: {
      revealing: string | null;
      clip: string;
      transform: string;
      veil: boolean;
      veilOpacity: number;
    }[] = [];
    (window as unknown as Record<string, unknown>).__revealFrames = frames;
    const tick = () => {
      const el = document.querySelector<HTMLElement>(".schedule-page");
      if (el) {
        const veil = el.querySelector<HTMLElement>(".schedule-reveal-veil");
        frames.push({
          revealing: el.getAttribute("data-revealing"),
          clip: getComputedStyle(el).clipPath,
          transform: getComputedStyle(el).transform,
          veil: !!veil,
          veilOpacity: veil ? Number(getComputedStyle(veil).opacity) : 0,
        });
      }
      if (frames.length < 400) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await entry.click();
  const schedulePage = page.locator(".schedule-page");
  await expect(schedulePage).toBeVisible();
  await expect(schedulePage).not.toHaveAttribute("data-revealing");
  await expect(schedulePage.locator(".schedule-reveal-veil")).toHaveCount(0);

  const frames = await page.evaluate(
    () =>
      (window as unknown as Record<string, unknown>).__revealFrames as {
        revealing: string | null;
        clip: string;
        transform: string;
        veil: boolean;
        veilOpacity: number;
      }[],
  );
  const revealFrames = frames.filter((f) => f.revealing === "true");
  expect(revealFrames.length).toBeGreaterThan(3);
  // Never a plain scale on the page itself
  for (const f of frames) {
    expect(f.transform === "none" || f.transform === "").toBe(true);
  }
  const insets = revealFrames
    .map((f) => f.clip.match(/inset\(([-\d.]+)px/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => Number(m[1]));
  expect(insets.length).toBeGreaterThan(2);
  // Mask starts at the entry button and expands outward to full screen
  expect(insets[0]).toBeGreaterThan(entryBox.y - 40);
  for (let i = 1; i < insets.length; i++) {
    expect(insets[i]).toBeLessThanOrEqual(insets[i - 1] + 0.5);
  }
  expect(revealFrames.some((f) => f.veil && f.veilOpacity > 0.9)).toBe(true);
  expect(revealFrames.some((f) => f.veil && f.veilOpacity < 0.6)).toBe(true);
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

test("dragging schedule items moves single-day, multi-day, cross-month, and linked matter entries without triggering popovers", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 10, 0, 0) }); // 2026-12-03 10:00
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();

  const schedule = await openSchedule(page);
  const cell = (dateIso: string) =>
    schedule.locator(`.schedule-month-cell[data-date="${dateIso}"]`);
  const detailBubble = page.getByRole("dialog", { name: "日程详情" });
  const cellMenu = page.locator(".schedule-cell-menu");
  const ghost = page.locator(".schedule-drag-ghost");

  const dragPointer = async (
    from: { x: number; y: number },
    to: { x: number; y: number },
    onMidDrag?: () => Promise<void>,
  ) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down({ button: "left" });
    await page.mouse.move(to.x, to.y, { steps: 10 });
    if (onMidDrag) await onMidDrag();
    await page.mouse.up({ button: "left" });
  };

  // 1. Single-day checkable item: toggle checkbox (no drag), then drag from 2026-12-03 to 2026-12-08
  await cell("2026-12-03").click({ button: "right" });
  await expect(cellMenu).toBeVisible();
  await cellMenu.getByRole("menuitem", { name: "新建日程" }).click();
  const singleForm = page.getByRole("form", { name: "新建日程" });
  await expect(singleForm).toBeVisible();
  await singleForm
    .getByLabel("标题", { exact: true })
    .fill("2026-12-03 10:00-11:00 评审需求会议");
  await expect(singleForm.locator(".schedule-parse-hint")).toContainText(
    "10:00-11:00",
  );
  await singleForm.getByLabel("需确认完成").check();
  await singleForm.getByRole("button", { name: "保存日程" }).click();
  await expect(singleForm).toHaveCount(0);

  const dec3Item = cell("2026-12-03").locator(".schedule-cell-item", {
    hasText: "评审需求会议",
  });
  await expect(dec3Item).toBeVisible();
  await dec3Item.locator(".schedule-item-check").check();
  await expect(dec3Item).toHaveAttribute("data-completed", "true");
  await expect(ghost).toHaveCount(0);

  const itemBox = (await dec3Item.boundingBox())!;
  const dec8Box = (await cell("2026-12-08").boundingBox())!;
  await dragPointer(
    { x: itemBox.x + itemBox.width / 2, y: itemBox.y + itemBox.height / 2 },
    { x: dec8Box.x + dec8Box.width / 2, y: dec8Box.y + dec8Box.height * 0.65 },
    async () => {
      await expect(ghost).toBeVisible();
      await expect(ghost).toContainText("评审需求会议");
      await expect(schedule).toHaveAttribute("data-dragging-item", "true");
      await expect(dec3Item).toHaveAttribute("data-dragging-source", "true");
      await expect(cell("2026-12-08")).toHaveAttribute(
        "data-drop-target",
        "true",
      );
    },
  );

  await expect(ghost).toHaveCount(0);
  await expect(schedule).not.toHaveAttribute("data-dragging-item");
  await expect(
    cell("2026-12-03").locator(".schedule-cell-item", {
      hasText: "评审需求会议",
    }),
  ).toHaveCount(0);

  const dec8Item = cell("2026-12-08").locator(".schedule-cell-item", {
    hasText: "评审需求会议",
  });
  await expect(dec8Item).toBeVisible();
  await expect(dec8Item).toHaveAttribute("data-completed", "true");
  await expect(detailBubble).toHaveCount(0);

  // Subsequent normal click still opens the detail popover with preserved date and time
  await dec8Item.click();
  await expect(detailBubble).toBeVisible();
  await expect(detailBubble).toContainText("2026年12月8日");
  await expect(detailBubble).toContainText("10:00-11:00");
  await page.keyboard.press("Escape");
  await expect(detailBubble).toHaveCount(0);

  // 2. 3-day spanning bar (2026-12-03..05): grab middle day and drop on 2026-12-11 -> 2026-12-10..12
  const dec3Box = (await cell("2026-12-03").boundingBox())!;
  const dec5Box = (await cell("2026-12-05").boundingBox())!;
  await dragPointer(
    { x: dec3Box.x + dec3Box.width / 2, y: dec3Box.y + dec3Box.height * 0.7 },
    { x: dec5Box.x + dec5Box.width / 2, y: dec5Box.y + dec5Box.height * 0.7 },
  );
  const crossForm = page.getByRole("form", { name: "新建跨日期任务" });
  await expect(crossForm).toBeVisible();
  await crossForm.getByLabel("标题", { exact: true }).fill("三天团建");
  await crossForm.getByRole("button", { name: "保存日程" }).click();
  await expect(crossForm).toHaveCount(0);

  const spanBar = schedule.locator(".schedule-span-bar", {
    hasText: "三天团建",
  });
  await expect(spanBar).toHaveCount(1);
  await expect(spanBar).toHaveAttribute("data-occurrence-start", "2026-12-03");
  await expect(spanBar).toHaveAttribute("data-occurrence-end", "2026-12-05");

  const barBox = (await spanBar.boundingBox())!;
  const dec11Box = (await cell("2026-12-11").boundingBox())!;
  await dragPointer(
    { x: barBox.x + barBox.width * 0.5, y: barBox.y + barBox.height / 2 },
    {
      x: dec11Box.x + dec11Box.width / 2,
      y: dec11Box.y + dec11Box.height * 0.65,
    },
    async () => {
      await expect(
        schedule.locator('.schedule-drag-preview-bar[data-drop-preview="true"]'),
      ).toBeVisible();
    },
  );
  await expect(spanBar).toHaveAttribute("data-occurrence-start", "2026-12-10");
  await expect(spanBar).toHaveAttribute("data-occurrence-end", "2026-12-12");
  await expect(detailBubble).toHaveCount(0);

  // 3. Escape cancels active drag without closing SchedulePage
  const dec8ItemBox = (await dec8Item.boundingBox())!;
  const dec15Box = (await cell("2026-12-15").boundingBox())!;
  await page.mouse.move(
    dec8ItemBox.x + dec8ItemBox.width / 2,
    dec8ItemBox.y + dec8ItemBox.height / 2,
  );
  await page.mouse.down({ button: "left" });
  await page.mouse.move(
    dec15Box.x + dec15Box.width / 2,
    dec15Box.y + dec15Box.height * 0.65,
    { steps: 8 },
  );
  await expect(ghost).toBeVisible();
  await expect(cell("2026-12-15")).toHaveAttribute("data-drop-target", "true");
  await page.keyboard.press("Escape");
  await expect(ghost).toHaveCount(0);
  await expect(schedule).toBeVisible();
  await expect(cell("2026-12-15")).not.toHaveAttribute("data-drop-target");
  await page.mouse.up({ button: "left" });
  await expect(dec8Item).toBeVisible();

  // 4. Dropping outside the grid cancels cleanly (no fallback to previous hoveredDate)
  const titleBox = (await schedule
    .locator(".schedule-title-wrap")
    .boundingBox())!;
  await page.mouse.move(
    dec8ItemBox.x + dec8ItemBox.width / 2,
    dec8ItemBox.y + dec8ItemBox.height / 2,
  );
  await page.mouse.down({ button: "left" });
  await page.mouse.move(
    dec15Box.x + dec15Box.width / 2,
    dec15Box.y + dec15Box.height * 0.65,
    { steps: 8 },
  );
  await expect(cell("2026-12-15")).toHaveAttribute("data-drop-target", "true");
  await page.mouse.move(
    titleBox.x + titleBox.width / 2,
    titleBox.y + titleBox.height / 2,
    { steps: 6 },
  );
  await page.mouse.up({ button: "left" });
  await expect(dec8Item).toBeVisible();
  await expect(
    cell("2026-12-15").locator(".schedule-cell-item", {
      hasText: "评审需求会议",
    }),
  ).toHaveCount(0);

  // 5. Cross-month drag by hovering 下个月 nav button into 2027-01 and dropping on 2027-01-12
  const nextMonthBtn = schedule.locator('button[data-drag-nav="next-month"]');
  const nextBtnBox = (await nextMonthBtn.boundingBox())!;
  await page.mouse.move(
    dec8ItemBox.x + dec8ItemBox.width / 2,
    dec8ItemBox.y + dec8ItemBox.height / 2,
  );
  await page.mouse.down({ button: "left" });
  await page.mouse.move(
    nextBtnBox.x + nextBtnBox.width / 2,
    nextBtnBox.y + nextBtnBox.height / 2,
    { steps: 10 },
  );
  await expect(nextMonthBtn).toHaveAttribute("data-drag-hover", "true");
  await expect(schedule.locator(".schedule-week-range")).toHaveText(
    "2027年1月",
    { timeout: 3000 },
  );
  const jan12Box = (await cell("2027-01-12").boundingBox())!;
  await page.mouse.move(
    jan12Box.x + jan12Box.width / 2,
    jan12Box.y + jan12Box.height * 0.65,
    { steps: 8 },
  );
  await expect(cell("2027-01-12")).toHaveAttribute("data-drop-target", "true");
  await page.mouse.up({ button: "left" });

  await expect(
    cell("2027-01-12").locator(".schedule-cell-item", {
      hasText: "评审需求会议",
    }),
  ).toBeVisible();
  await expect(detailBubble).toHaveCount(0);

  // 6. Linked matter card sync + right-click cell menu intact + reload persistence
  await waitScheduleSaved(page);
  await schedule.getByRole("button", { name: "关闭日程" }).click();
  await expect(schedule).toHaveCount(0);

  await page
    .locator(".canvas")
    .click({ button: "right", position: { x: 180, y: 120 } });
  await page.getByRole("menuitem", { name: "新建工具", exact: true }).hover();
  await page
    .getByRole("menu", { name: "新建工具组件", exact: true })
    .getByRole("menuitem", { name: "事项", exact: true })
    .click();
  const matterForm = page.getByRole("form", { name: "新建事项" });
  await expect(matterForm).toBeVisible();
  await matterForm
    .getByLabel("标题", { exact: true })
    .fill("2026-12-03 14:30-16:00 拖拽联动事项");
  await matterForm.getByRole("button", { name: "保存事项" }).click();
  await expect(matterForm).toHaveCount(0);

  const matterCard = page.locator(".card-matter", {
    hasText: "拖拽联动事项",
  });
  await expect(matterCard).toBeVisible();
  await expect(matterCard.locator(".matter-meta")).toContainText("2026年12月3日");

  const reopened = await openSchedule(page);
  const rCell = (dateIso: string) =>
    reopened.locator(
      `.schedule-grid-wrap .schedule-month-cell[data-date="${dateIso}"]`,
    );
  const weekRange = reopened.locator(".schedule-week-range");
  if ((await weekRange.textContent()) !== "2026年12月") {
    await reopened.getByRole("button", { name: "上个月" }).click();
    await expect(weekRange).toHaveText("2026年12月");
    await expect(reopened.locator(".schedule-pan-viewport")).not.toHaveAttribute(
      "data-pan-phase",
    );
  }

  const matterItem = rCell("2026-12-03").locator(
    '.schedule-cell-item[data-source="matter"]',
    { hasText: "拖拽联动事项" },
  );
  await expect(matterItem).toBeVisible();
  const mBox = (await matterItem.boundingBox())!;
  const dec9Box = (await rCell("2026-12-09").boundingBox())!;
  await dragPointer(
    { x: mBox.x + mBox.width / 2, y: mBox.y + mBox.height / 2 },
    { x: dec9Box.x + dec9Box.width / 2, y: dec9Box.y + dec9Box.height * 0.65 },
  );
  await expect(
    rCell("2026-12-09").locator('.schedule-cell-item[data-source="matter"]', {
      hasText: "拖拽联动事项",
    }),
  ).toBeVisible();
  await expect(
    rCell("2026-12-03").locator('.schedule-cell-item[data-source="matter"]', {
      hasText: "拖拽联动事项",
    }),
  ).toHaveCount(0);

  // Right-click menu on a cell still works cleanly
  await rCell("2026-12-15").click({ button: "right" });
  await expect(cellMenu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(cellMenu).toHaveCount(0);

  await waitScheduleSaved(page);
  await reopened.getByRole("button", { name: "关闭日程" }).click();
  await expect(reopened).toHaveCount(0);

  await expect(matterCard.locator(".matter-meta")).toContainText("2026年12月9日");
  await expect(matterCard.locator(".matter-meta")).toContainText("14:30-16:00");

  // Wait for debounced IndexedDB board persistence before reload
  await page.waitForTimeout(600);
  await page.reload();
  const persistedMatter = page.locator(".card-matter", {
    hasText: "拖拽联动事项",
  });
  await expect(persistedMatter).toBeVisible();
  await expect(persistedMatter.locator(".matter-meta")).toContainText(
    "2026年12月9日",
  );

  const afterReload = await openSchedule(page);
  const aCell = (dateIso: string) =>
    afterReload.locator(
      `.schedule-grid-wrap .schedule-month-cell[data-date="${dateIso}"]`,
    );
  await expect(
    aCell("2026-12-09").locator('.schedule-cell-item[data-source="matter"]', {
      hasText: "拖拽联动事项",
    }),
  ).toBeVisible();
  const persistedSpan = afterReload
    .locator(".schedule-grid-wrap .schedule-span-bar", {
      hasText: "三天团建",
    });
  await expect(persistedSpan).toHaveAttribute(
    "data-occurrence-start",
    "2026-12-10",
  );
  await expect(persistedSpan).toHaveAttribute(
    "data-occurrence-end",
    "2026-12-12",
  );
  await afterReload.getByRole("button", { name: "下个月" }).click();
  await expect(afterReload.locator(".schedule-week-range")).toHaveText(
    "2027年1月",
  );
  await expect(
    afterReload.locator(".schedule-pan-viewport"),
  ).not.toHaveAttribute("data-pan-phase");
  await expect(
    aCell("2027-01-12").locator(".schedule-cell-item", {
      hasText: "评审需求会议",
    }),
  ).toBeVisible();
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

test("renders details info button with Cmd/Ctrl+click link navigation and copy actions", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 10, 0, 0) });
  await page.addInitScript(() => {
    (window as unknown as { __openedUrls?: string[] }).__openedUrls = [];
    window.open = ((url?: string | URL) => {
      (window as unknown as { __openedUrls: string[] }).__openedUrls.push(
        String(url || ""),
      );
      return null;
    }) as typeof window.open;
    let clipboardValue = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          clipboardValue = text;
        },
        readText: async () => clipboardValue,
      },
    });
  });
  await page.goto("/");
  const schedule = await openSchedule(page);

  await openNewScheduleForm(schedule, "2026-12-03");
  const form = page.getByRole("form", { name: "新建日程" });
  await form.getByLabel("时间", { exact: true }).fill("10:00-11:00");
  await form.getByLabel("标题", { exact: true }).fill("客户评审会");
  await form
    .getByLabel("详情", { exact: true })
    .fill("会议链接 https://example.com/meet 请提前 5 分钟加入");
  await form.getByRole("button", { name: "保存日程" }).click();

  const item = schedule.locator(
    '.schedule-month-cell[data-date="2026-12-03"] .schedule-cell-item',
    { hasText: "客户评审会" },
  );
  await expect(item).toBeVisible();
  await expect(item).not.toContainText("https://example.com/meet");

  const infoBtn = item.getByRole("button", { name: "查看详情" });
  await expect(infoBtn).toBeVisible();
  await infoBtn.click();

  const bubble = page.getByRole("dialog", { name: "详情内容" });
  await expect(bubble).toBeVisible();
  await expect(bubble).toContainText("请提前 5 分钟加入");
  const link = bubble.locator("a.schedule-details-link");
  await expect(link).toHaveText("https://example.com/meet");

  await link.click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __openedUrls: string[] }).__openedUrls,
      ),
    )
    .toEqual([]);
  await expect(page.getByTestId("canvas-toast")).toContainText(
    "按住 ⌘/Ctrl 点击即可打开链接",
  );

  await link.click({ modifiers: ["ControlOrMeta"] });
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __openedUrls: string[] }).__openedUrls,
      ),
    )
    .toEqual(["https://example.com/meet"]);

  await bubble.getByRole("button", { name: "复制链接" }).click();
  await expect(page.getByTestId("canvas-toast")).toContainText("已复制链接");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "https://example.com/meet",
  );

  await bubble.getByRole("button", { name: "复制详情" }).click();
  await expect(page.getByTestId("canvas-toast")).toContainText("已复制详情");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "会议链接 https://example.com/meet 请提前 5 分钟加入",
  );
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

test("quick-add 会议 defaults to 15-min once-only reminder and fires immediately when within 15 minutes", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 9, 30, 0) });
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
  const cell = (dateIso: string) =>
    schedule.locator(`.schedule-month-cell[data-date="${dateIso}"]`);
  const cellMenu = page.locator(".schedule-cell-menu");

  // 1. Meeting >15 minutes away (10:00 at 09:30): fires once at 09:45, NOT again at 10:00
  await cell("2026-12-03").click({ button: "right" });
  await expect(cellMenu).toBeVisible();
  await cellMenu.getByRole("menuitem", { name: "会议" }).click();

  const meetingForm = page.locator(".schedule-editor-form");
  await expect(meetingForm).toBeVisible();
  await expect(meetingForm).toHaveAttribute("data-kind", "meeting");
  await expect(meetingForm.getByLabel("标题", { exact: true })).toHaveValue("");
  await expect(meetingForm.getByLabel("详情", { exact: true })).toBeVisible();
  await expect(meetingForm.getByLabel("需确认完成")).toHaveCount(0);
  await expect(
    meetingForm.getByRole("combobox", { name: "日程重要性" }),
  ).toHaveCount(0);
  await expect(
    meetingForm.getByRole("combobox", { name: "重复频率" }),
  ).toHaveCount(0);
  await expect(meetingForm.getByLabel("开启提醒")).toBeChecked();
  await expect(meetingForm.getByLabel("提前提醒数值")).toHaveValue("15");
  await expect(
    meetingForm.getByRole("combobox", { name: "提前提醒单位" }),
  ).toContainText("分钟");
  await expect(meetingForm.getByLabel("仅提醒一次")).toBeChecked();

  await meetingForm.getByLabel("标题", { exact: true }).fill("十点周会");
  await meetingForm.getByLabel("开始时间", { exact: true }).fill("10:00");
  await meetingForm.getByRole("button", { name: "保存日程" }).click();
  await expect(meetingForm).toHaveCount(0);

  await expect
    .poll(() => page.evaluate(() => (window as any).__firedNotifications.length))
    .toBe(0);

  // Advance to 09:45:01 -> fires once with 今日 prefix in body and pin
  await page.clock.runFor(15 * 60_000 + 1_000);
  await expect
    .poll(() => page.evaluate(() => (window as any).__firedNotifications))
    .toEqual([
      expect.objectContaining({
        title: "十点周会",
        body: "今日 10:00",
      }),
    ]);

  await closeSchedule(page);
  const pinBar = page.getByRole("navigation", { name: "Pin 定位" });
  await expect(
    pinBar.locator('button[data-schedule-pin="reminder"]', {
      hasText: "今日 10:00 十点周会",
    }),
  ).toBeVisible();

  // Advance past 10:00:00 -> must NOT fire a second time
  await page.clock.runFor(15 * 60_000);
  expect(
    await page.evaluate(() => (window as any).__firedNotifications.length),
  ).toBe(1);

  // 2. Meeting <15 minutes away (10:10 at 10:00:01): fires IMMEDIATELY upon saving, no second notification at 10:10
  await openSchedule(page);
  await cell("2026-12-03").click({ button: "right" });
  await cellMenu.getByRole("menuitem", { name: "会议" }).click();
  const urgentForm = page.locator(".schedule-editor-form");
  await urgentForm.getByLabel("标题", { exact: true }).fill("临时会议");
  await urgentForm.getByLabel("开始时间", { exact: true }).fill("10:10");
  await urgentForm.getByRole("button", { name: "保存日程" }).click();

  await expect
    .poll(() => page.evaluate(() => (window as any).__firedNotifications))
    .toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          title: "临时会议",
          body: "今日 10:10",
        }),
      ]),
    );
  expect(
    await page.evaluate(() => (window as any).__firedNotifications.length),
  ).toBe(2);

  await closeSchedule(page);
  await expect(
    pinBar.locator('button[data-schedule-pin="reminder"]', {
      hasText: "今日 10:10 临时会议",
    }),
  ).toBeVisible();

  // Advance past 10:10 -> still only 2 total notifications
  await page.clock.runFor(11 * 60_000);
  expect(
    await page.evaluate(() => (window as any).__firedNotifications.length),
  ).toBe(2);
});

test("supports reimbursement preset with dynamic cross-day span, status gradients, creation-day-only editing, and paid lock", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-10T10:00:00") });
  await page.goto("/");
  const schedule = await openSchedule(page);
  const cell = (dateIso: string) =>
    schedule.locator(`.schedule-month-cell[data-date="${dateIso}"]`);
  const cellMenu = page.locator(".schedule-cell-menu");
  const popover = page.locator(".schedule-item-popover");

  // Create reimbursement on 2026-12-06 (4 days before today 2026-12-10) via quick-add row -> editor
  await cell("2026-12-06").click({ button: "right" });
  await expect(cellMenu).toBeVisible();
  await cellMenu.locator('[data-preset="reimbursement"]').click();
  await expect(cellMenu).toHaveCount(0);
  const reimbForm = page.locator(".schedule-editor-form");
  await expect(reimbForm).toHaveAttribute("data-kind", "reimbursement");
  await reimbForm.getByLabel("标题", { exact: true }).fill("差旅打车");
  await reimbForm.getByLabel("报销金额", { exact: true }).fill("328.5");
  await reimbForm.getByRole("button", { name: "保存日程" }).click();
  await expect(reimbForm).toHaveCount(0);

  // Dynamically spans from 2026-12-06 through today (2026-12-10) with default status unsubmitted
  const bar = schedule.locator(
    '.schedule-span-bar[data-reimbursement="true"]',
  );
  await expect(bar).toBeVisible();
  await expect(bar).toHaveAttribute("data-span-start", "2026-12-06");
  await expect(bar).toHaveAttribute("data-span-end", "2026-12-10");
  await expect(bar).toHaveAttribute("data-reimbursement-status", "unsubmitted");
  await expect(bar).toContainText("差旅打车");
  await expect(bar).not.toContainText("报销 · ");
  await expect(bar).toContainText("¥328.50");
  await expect(bar).toContainText("未提交");
  await expect(bar).not.toHaveAttribute("data-reimbursement-gradient", "true");

  // Double-clicking a non-creation day must NOT open the editor
  await bar
    .locator('.schedule-reimb-day-hit[data-reimbursement-day="2026-12-07"]')
    .dblclick();
  await expect(page.locator(".schedule-editor-form")).toHaveCount(0);

  // Clicking a non-creation day opens status-only popover (no edit/delete buttons)
  await bar
    .locator('.schedule-reimb-day-hit[data-reimbursement-day="2026-12-07"]')
    .click();
  await expect(popover).toBeVisible();
  await expect(popover).toHaveAttribute("data-reimbursement-mode", "status-only");
  await expect(popover).toHaveAttribute("data-clicked-date", "2026-12-07");
  await expect(popover.getByRole("button", { name: "编辑日程" })).toHaveCount(0);
  await expect(popover.getByRole("button", { name: "删除日程" })).toHaveCount(0);

  // Switch status on 2026-12-07 to 已提交 -> triggers narrow boundary gradient
  await popover.getByRole("button", { name: "已提交" }).click();
  await expect(popover).toHaveCount(0);
  await expect(bar).toHaveAttribute("data-reimbursement-status", "submitted");
  await expect(bar).toHaveAttribute("data-reimbursement-gradient", "true");
  const bgAfterSubmitted = await bar.evaluate((el) => el.style.background);
  expect(bgAfterSubmitted).toContain("linear-gradient(90deg,");
  expect(bgAfterSubmitted).toContain("--sch-reimb-unsubmitted-bg");
  expect(bgAfterSubmitted).toContain("--sch-reimb-submitted-bg");

  // Switch status on 2026-12-08 to 待整改
  await bar
    .locator('.schedule-reimb-day-hit[data-reimbursement-day="2026-12-08"]')
    .click();
  await popover.getByRole("button", { name: "待整改" }).click();
  await expect(bar).toHaveAttribute("data-reimbursement-status", "revision");
  const bgAfterRevision = await bar.evaluate((el) => el.style.background);
  expect(bgAfterRevision).toContain("--sch-reimb-revision-bg");

  // Switch status on 2026-12-09 to 已发放 -> bar ends at 2026-12-09 (not 2026-12-10)
  await bar
    .locator('.schedule-reimb-day-hit[data-reimbursement-day="2026-12-09"]')
    .click();
  await popover.getByRole("button", { name: "已发放" }).click();
  await expect(bar).toHaveAttribute("data-reimbursement-status", "paid");
  await expect(bar).toHaveAttribute("data-span-end", "2026-12-09");
  const bgAfterPaid = await bar.evaluate((el) => el.style.background);
  expect(bgAfterPaid).toContain("--sch-reimb-paid-bg");

  // After being marked 已发放, clicking any non-creation day is read-only
  await bar
    .locator('.schedule-reimb-day-hit[data-reimbursement-day="2026-12-07"]')
    .click();
  await expect(popover).toHaveAttribute("data-reimbursement-mode", "readonly");
  await expect(popover.locator(".schedule-reimb-status-btn")).toHaveCount(0);
  await expect(popover.getByRole("button", { name: "编辑日程" })).toHaveCount(0);
  await popover.getByRole("button", { name: "关闭" }).click();

  // Day modal on non-creation day also stays read-only when paid
  await cell("2026-12-07").dblclick();
  const dayModal = page.locator(".schedule-day-modal");
  await expect(dayModal).toBeVisible();
  const modalReimb = dayModal.locator('[data-reimbursement="true"]');
  await expect(modalReimb).toContainText("差旅打车");
  await expect(modalReimb).not.toContainText("报销 · ");
  await modalReimb.click();
  await expect(page.locator(".schedule-editor-form")).toHaveCount(0);
  await dayModal.getByRole("button", { name: "关闭" }).first().click();

  // Creation day still allows full editing & deletion
  await bar
    .locator('.schedule-reimb-day-hit[data-reimbursement-day="2026-12-06"]')
    .click();
  await expect(popover).toHaveAttribute("data-reimbursement-mode", "creation");
  await expect(popover.getByRole("button", { name: "编辑日程" })).toBeVisible();
  await expect(popover.getByRole("button", { name: "删除日程" })).toBeVisible();
  await popover.getByRole("button", { name: "编辑日程" }).click();
  const editor = page.locator(".schedule-editor-form");
  await expect(editor).toBeVisible();
  await editor.getByLabel("报销金额").fill("400");
  await editor.getByRole("button", { name: "保存日程" }).click();
  await expect(editor).toHaveCount(0);
  await expect(bar).toContainText("¥400");

  // Reload preserves reimbursement state, gradient, amount, and paid end date
  await waitScheduleSaved(page);
  await page.reload();
  const reloadedSchedule = page.locator(".schedule-page");
  await expect(reloadedSchedule).toBeVisible();
  const reloadedBar = reloadedSchedule.locator(
    '.schedule-span-bar[data-reimbursement="true"]',
  );
  await expect(reloadedBar).toHaveAttribute("data-span-start", "2026-12-06");
  await expect(reloadedBar).toHaveAttribute("data-span-end", "2026-12-09");
  await expect(reloadedBar).toHaveAttribute("data-reimbursement-status", "paid");
  await expect(reloadedBar).toHaveAttribute("data-reimbursement-gradient", "true");
  await expect(reloadedBar).toContainText("¥400");
});

test("supports 9 typed schedule kinds with tailored forms, semantic kind icons, todo completion circle, and post-creation switching rules", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 10, 9, 30, 0) });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const schedule = await openSchedule(page);
  const cell = (dateIso: string) =>
    schedule.locator(`.schedule-month-cell[data-date="${dateIso}"]`);
  const popover = page.locator(".schedule-item-popover");
  const kindSelect = (form: ReturnType<typeof page.locator>) =>
    form.getByRole("combobox", { name: "日程类型" });
  const selectKind = async (
    form: ReturnType<typeof page.locator>,
    label: string,
  ) => {
    await kindSelect(form).click();
    await page.getByRole("listbox", { name: "日程类型" }).getByRole("option", { name: label, exact: true }).click();
  };

  // 1. 记录: only 标题 / 详情 / 重要性
  await openNewScheduleForm(schedule, "2026-12-03");
  let form = page.locator(".schedule-editor-form");
  await kindSelect(form).click();
  const kindListbox = page.getByRole("listbox", { name: "日程类型" });
  await expect(kindListbox.getByRole("option")).toHaveCount(9);
  await expect(
    kindListbox.getByRole("option").locator(".schedule-kind-badge svg"),
  ).toHaveCount(9);
  await expectKindBadgeIcon(
    kindListbox
      .getByRole("option", { name: "记录", exact: true })
      .locator(".schedule-kind-badge"),
    "record",
    "notebook-pen",
  );
  await kindListbox.getByRole("option", { name: "记录", exact: true }).click();
  await expect(form).toHaveAttribute("data-kind", "record");
  await expect(form.getByLabel("标题", { exact: true })).toBeVisible();
  await expect(form.getByLabel("详情", { exact: true })).toBeVisible();
  await expect(form.getByRole("combobox", { name: "日程重要性" })).toBeVisible();
  await expect(form.getByLabel("日程日期")).toHaveCount(0);
  await expect(form.getByLabel("时间", { exact: true })).toHaveCount(0);
  await expect(form.getByLabel("需确认完成")).toHaveCount(0);
  await expect(form.locator(".schedule-editor-rules")).toHaveCount(0);
  await form.getByLabel("标题", { exact: true }).fill("项目复盘记录");
  await form.getByLabel("详情", { exact: true }).fill("整理本月里程碑");
  await form.getByRole("button", { name: "保存日程" }).click();

  const recordItem = cell("2026-12-03").locator('.schedule-item[data-kind="record"]', {
    has: page.locator(".schedule-item-title", { hasText: "项目复盘记录" }),
  });
  await expect(recordItem).toBeVisible();
  await expectKindBadgeIcon(
    recordItem.locator(".schedule-kind-badge"),
    "record",
    "notebook-pen",
  );
  expect(
    await recordItem
      .locator(".schedule-kind-badge")
      .evaluate((el) => getComputedStyle(el).borderStyle),
  ).toBe("none");
  await expect(recordItem.locator(".schedule-item-check")).toHaveCount(0);

  // 2. 待办: only 标题 / 详情 / 重要性 in form, circular checkbox in calendar
  await openNewScheduleForm(schedule, "2026-12-03");
  form = page.locator(".schedule-editor-form");
  await selectKind(form, "待办");
  await expect(form).toHaveAttribute("data-kind", "todo");
  await expect(form.getByLabel("标题", { exact: true })).toBeVisible();
  await expect(form.getByLabel("详情", { exact: true })).toBeVisible();
  await expect(form.getByRole("combobox", { name: "日程重要性" })).toBeVisible();
  await expect(form.getByLabel("日程日期")).toHaveCount(0);
  await expect(form.getByLabel("需确认完成")).toHaveCount(0);
  await form.getByLabel("标题", { exact: true }).fill("提交周报");
  await form.getByRole("button", { name: "保存日程" }).click();

  const todoItem = cell("2026-12-03").locator('.schedule-item[data-kind="todo"]', {
    has: page.locator(".schedule-item-title", { hasText: "提交周报" }),
  });
  await expect(todoItem).toBeVisible();
  await expectKindBadgeIcon(
    todoItem.locator(".schedule-kind-badge"),
    "todo",
    "list-todo",
  );
  const todoCheck = todoItem.locator(".schedule-item-check");
  await expect(todoCheck).toBeVisible();
  const radius = await todoCheck.evaluate((el) => getComputedStyle(el).borderRadius);
  expect(radius).toBe("50%");
  await todoCheck.check();
  await expect(todoItem).toHaveAttribute("data-completed", "true");

  // 3. 提醒事项: default kind with bell icon
  await openNewScheduleForm(schedule, "2026-12-03");
  form = page.locator(".schedule-editor-form");
  await expect(form).toHaveAttribute("data-kind", "reminder");
  await form.getByLabel("标题", { exact: true }).fill("交水电费提醒");
  await form.getByRole("button", { name: "保存日程" }).click();
  const reminderItem = cell("2026-12-03").locator(
    '.schedule-item[data-kind="reminder"]',
    { has: page.locator(".schedule-item-title", { hasText: "交水电费提醒" }) },
  );
  await expect(reminderItem).toBeVisible();
  await expectKindBadgeIcon(
    reminderItem.locator(".schedule-kind-badge"),
    "reminder",
    "bell",
  );

  // 4. Switching rules: 记录 <-> 待办 <-> 提醒事项 only
  await todoItem.click();
  await popover.getByRole("button", { name: "编辑日程" }).click();
  form = page.locator(".schedule-editor-form");
  await kindSelect(form).click();
  await expect(page.getByRole("listbox", { name: "日程类型" }).getByRole("option")).toHaveCount(3);
  await expect(page.getByRole("listbox", { name: "日程类型" }).getByRole("option")).toContainText([
    "提醒事项",
    "记录",
    "待办",
  ]);
  // Switch 待办 -> 记录 removes checkbox
  await page.getByRole("listbox", { name: "日程类型" }).getByRole("option", { name: "记录", exact: true }).click();
  await form.getByRole("button", { name: "保存日程" }).click();
  const convertedRecord = cell("2026-12-03").locator(
    '.schedule-item[data-kind="record"]',
    { has: page.locator(".schedule-item-title", { hasText: "提交周报" }) },
  );
  await expect(convertedRecord).toBeVisible();
  await expectKindBadgeIcon(
    convertedRecord.locator(".schedule-kind-badge"),
    "record",
    "notebook-pen",
  );
  await expect(convertedRecord.locator(".schedule-item-check")).toHaveCount(0);

  // Switch 记录 -> 待办 restores checkbox
  await convertedRecord.click();
  await popover.getByRole("button", { name: "编辑日程" }).click();
  form = page.locator(".schedule-editor-form");
  await selectKind(form, "待办");
  await form.getByRole("button", { name: "保存日程" }).click();
  const convertedTodo = cell("2026-12-03").locator(
    '.schedule-item[data-kind="todo"]',
    { has: page.locator(".schedule-item-title", { hasText: "提交周报" }) },
  );
  await expect(convertedTodo.locator(".schedule-item-check")).toBeVisible();

  // Switch 待办 -> 提醒事项
  await convertedTodo.click();
  await popover.getByRole("button", { name: "编辑日程" }).click();
  form = page.locator(".schedule-editor-form");
  await selectKind(form, "提醒事项");
  await form.getByRole("button", { name: "保存日程" }).click();
  await expect(
    cell("2026-12-03").locator('.schedule-item[data-kind="reminder"]', {
      has: page.locator(".schedule-item-title", { hasText: "提交周报" }),
    }),
  ).toBeVisible();

  // 5. 加班: 标题/详情/加班开始时间(日期+上下午)/结束时间(日期+上下午) + validation
  await openNewScheduleForm(schedule, "2026-12-04");
  form = page.locator(".schedule-editor-form");
  await selectKind(form, "加班");
  await expect(form.getByLabel("详情", { exact: true })).toBeVisible();
  await form.getByLabel("标题", { exact: true }).fill("发版值班加班");
  await form.getByLabel("详情", { exact: true }).fill("线上切换监控");
  await form
    .getByRole("group", { name: "加班开始时段" })
    .getByRole("button", { name: "下午" })
    .click();
  await form
    .getByRole("group", { name: "加班结束时段" })
    .getByRole("button", { name: "上午" })
    .click();
  await form.getByRole("button", { name: "保存日程" }).click();
  await expect(form.getByRole("alert")).toHaveText("结束时间不能早于开始时间");

  await form
    .getByRole("group", { name: "加班结束时段" })
    .getByRole("button", { name: "下午" })
    .click();
  await form.getByRole("button", { name: "保存日程" }).click();
  const otItem = cell("2026-12-04").locator('.schedule-item[data-kind="overtime"]', {
    has: page.locator(".schedule-item-title", { hasText: "发版值班加班" }),
  });
  await expect(otItem).toBeVisible();
  await expectKindBadgeIcon(
    otItem.locator(".schedule-kind-badge"),
    "overtime",
    "clock-plus",
  );

  // Editing non-switchable 加班 shows locked bar and no radiogroup
  await otItem.click();
  await expect(popover).toContainText("2026年12月4日 周五 下午");
  await popover.getByRole("button", { name: "编辑日程" }).click();
  form = page.locator(".schedule-editor-form");
  await expect(kindSelect(form)).toHaveCount(0);
  const lockedBar = form.locator('[data-kind-locked="true"]');
  await expect(lockedBar).toHaveAttribute("data-kind", "overtime");
  await expectKindBadgeIcon(
    lockedBar.locator(".schedule-kind-badge"),
    "overtime",
    "clock-plus",
  );
  await form.getByRole("button", { name: "取消" }).click();

  // 6. 请假 & 调休: omit 详情, show 标题 + 开始/结束日期与上下午, locked on edit
  await openNewScheduleForm(schedule, "2026-12-05");
  form = page.locator(".schedule-editor-form");
  await selectKind(form, "请假");
  await expect(form.getByLabel("详情", { exact: true })).toHaveCount(0);
  await form.getByLabel("标题", { exact: true }).fill("年假休息");
  await form.getByRole("button", { name: "保存日程" }).click();
  const leaveItem = cell("2026-12-05").locator('.schedule-item[data-kind="leave"]', {
    has: page.locator(".schedule-item-title", { hasText: "年假休息" }),
  });
  await expect(leaveItem).toBeVisible();
  await expectKindBadgeIcon(
    leaveItem.locator(".schedule-kind-badge"),
    "leave",
    "calendar-off",
  );
  await leaveItem.click();
  await popover.getByRole("button", { name: "编辑日程" }).click();
  await expect(page.locator('.schedule-editor-form [data-kind-locked="true"]')).toHaveAttribute(
    "data-kind",
    "leave",
  );
  await page.locator(".schedule-editor-form").getByRole("button", { name: "取消" }).click();

  await openNewScheduleForm(schedule, "2026-12-06");
  form = page.locator(".schedule-editor-form");
  await selectKind(form, "调休");
  await expect(form.getByLabel("详情", { exact: true })).toHaveCount(0);
  await form.getByLabel("标题", { exact: true }).fill("倒休半天");
  await form
    .getByRole("group", { name: "结束时段" })
    .getByRole("button", { name: "上午" })
    .click();
  await form.getByRole("button", { name: "保存日程" }).click();
  const compItem = cell("2026-12-06").locator(
    '.schedule-item[data-kind="comp-leave"]',
    { has: page.locator(".schedule-item-title", { hasText: "倒休半天" }) },
  );
  await expect(compItem).toBeVisible();
  await expectKindBadgeIcon(
    compItem.locator(".schedule-kind-badge"),
    "comp-leave",
    "calendar-sync",
  );

  // 7. 会议: single-time picker + users icon + locked on edit
  await openNewScheduleForm(schedule, "2026-12-07");
  form = page.locator(".schedule-editor-form");
  await selectKind(form, "会议");
  await expect(form.getByLabel("开始时间", { exact: true })).toBeVisible();
  await form.getByRole("button", { name: "选择时间" }).click();
  const singleTimePop = form.getByRole("dialog", { name: "选择时间" });
  await expect(singleTimePop).toHaveAttribute("data-single-time", "true");
  await expect(singleTimePop.getByRole("listbox", { name: "结束小时" })).toHaveCount(0);
  await singleTimePop.getByRole("button", { name: "14:00", exact: true }).click();
  await expect(form.getByLabel("开始时间", { exact: true })).toHaveValue("14:00");
  await form.getByLabel("标题", { exact: true }).fill("产品评审会");
  await form.getByRole("button", { name: "保存日程" }).click();
  const meetingItem = cell("2026-12-07").locator('.schedule-item[data-kind="meeting"]', {
    has: page.locator(".schedule-item-title", { hasText: "产品评审会" }),
  });
  await expect(meetingItem).toBeVisible();
  await expectKindBadgeIcon(
    meetingItem.locator(".schedule-kind-badge"),
    "meeting",
    "users",
  );
  await meetingItem.click();
  await popover.getByRole("button", { name: "编辑日程" }).click();
  await expect(page.locator('.schedule-editor-form [data-kind-locked="true"]')).toHaveAttribute(
    "data-kind",
    "meeting",
  );
  await page.locator(".schedule-editor-form").getByRole("button", { name: "取消" }).click();

  // Check day modal also renders semantic kind icon before title
  await cell("2026-12-03").dblclick();
  const dayModal = page.locator(".schedule-day-modal");
  await expect(dayModal).toBeVisible();
  await expectKindBadgeIcon(
    dayModal.locator('.schedule-modal-item[data-kind="record"] .schedule-kind-badge'),
    "record",
    "notebook-pen",
  );
  await dayModal.getByRole("button", { name: "关闭" }).first().click();

  // Reload persistence
  await waitScheduleSaved(page);
  await page.reload();
  const reloaded = page.locator(".schedule-page");
  await expect(reloaded).toBeVisible();
  await expectKindBadgeIcon(
    reloaded.locator('.schedule-item[data-kind="overtime"] .schedule-kind-badge'),
    "overtime",
    "clock-plus",
  );
  await expectKindBadgeIcon(
    reloaded.locator('.schedule-item[data-kind="leave"] .schedule-kind-badge'),
    "leave",
    "calendar-off",
  );
  await expectKindBadgeIcon(
    reloaded.locator('.schedule-item[data-kind="comp-leave"] .schedule-kind-badge'),
    "comp-leave",
    "calendar-sync",
  );
  await expectKindBadgeIcon(
    reloaded.locator('.schedule-item[data-kind="meeting"] .schedule-kind-badge'),
    "meeting",
    "users",
  );
});

test("supports trip location with multi-day half-day span and reimbursement linking to trip with multiple amounts", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 15, 10, 0, 0) });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const schedule = await openSchedule(page);
  const popover = page.locator(".schedule-item-popover");

  // 1. Create a multi-day 出差 item (2026-12-08 PM -> 2026-12-10 AM, 地点: 杭州)
  await openNewScheduleForm(schedule, "2026-12-08");
  let form = page.locator(".schedule-editor-form");
  await form.getByRole("combobox", { name: "日程类型" }).click();
  await page.getByRole("listbox", { name: "日程类型" }).getByRole("option", { name: "出差", exact: true }).click();
  await form.getByLabel("标题", { exact: true }).fill("客户现场拜访");
  await form.getByLabel("详情", { exact: true }).fill("沟通年度续费");
  await form
    .getByRole("group", { name: "开始时段" })
    .getByRole("button", { name: "下午" })
    .click();
  await form.getByLabel("结束日期").fill("2026-12-10");
  await form
    .getByRole("group", { name: "结束时段" })
    .getByRole("button", { name: "上午" })
    .click();
  await form.getByLabel("地点", { exact: true }).fill("杭州");
  await form.getByRole("button", { name: "保存日程" }).click();

  const tripBar = schedule.locator('.schedule-span-bar[data-kind="trip"]');
  await expect(tripBar).toBeVisible();
  await expect(tripBar).toHaveAttribute("data-span-start", "2026-12-08");
  await expect(tripBar).toHaveAttribute("data-span-end", "2026-12-10");
  await expectKindBadgeIcon(
    tripBar.locator(".schedule-kind-badge"),
    "trip",
    "plane",
  );
  await expect(tripBar).toContainText("客户现场拜访");

  await tripBar.click();
  await expect(popover).toContainText("2026年12月8日 下午 – 12月10日 上午");
  await expect(popover).toContainText("杭州");
  await popover.getByRole("button", { name: "编辑日程" }).click();
  await expect(page.locator('.schedule-editor-form [data-kind-locked="true"]')).toHaveAttribute(
    "data-kind",
    "trip",
  );
  await page.locator(".schedule-editor-form").getByRole("button", { name: "取消" }).click();

  // 2. Create a 出差 报销 linked to that trip with multiple amount rows
  await openNewScheduleForm(schedule, "2026-12-12");
  form = page.locator(".schedule-editor-form");
  await form.getByRole("combobox", { name: "日程类型" }).click();
  await page.getByRole("listbox", { name: "日程类型" }).getByRole("option", { name: "报销", exact: true }).click();
  await form
    .getByRole("group", { name: "报销类型" })
    .getByRole("button", { name: "出差" })
    .click();

  // Select linked trip
  await form.getByRole("combobox", { name: "关联出差日程" }).click();
  await page
    .getByRole("listbox", { name: "关联出差日程" })
    .getByRole("option", { name: /客户现场拜访/ })
    .click();

  // Fill 3 amounts then remove 1 -> 2 rows left (高铁 240 + 酒店 560.50 = ¥800.50)
  await form.getByLabel("金额说明", { exact: true }).fill("高铁票");
  await form.getByLabel("报销金额", { exact: true }).fill("240");
  await form.getByRole("button", { name: "新增金额" }).click();
  await form.getByLabel("金额说明 2").fill("临时项");
  await form.getByLabel("报销金额 2").fill("100");
  await form.getByRole("button", { name: "删除金额 2" }).click();
  await form.getByRole("button", { name: "新增金额" }).click();
  await form.getByLabel("金额说明 2").fill("酒店住宿");
  await form.getByLabel("报销金额 2").fill("560.5");
  await expect(form.locator(".schedule-reimb-total-preview")).toContainText("¥800.50");
  await form.getByRole("button", { name: "保存日程" }).click();

  const reimbBar = schedule.locator(
    '.schedule-span-bar[data-kind="reimbursement"][data-span-start="2026-12-12"]',
  );
  await expect(reimbBar).toBeVisible();
  await expectKindBadgeIcon(
    reimbBar.locator(".schedule-kind-badge"),
    "reimbursement",
    "receipt-text",
  );
  await expect(reimbBar).toContainText("客户现场拜访");
  await expect(reimbBar).not.toContainText("报销 · ");
  await expect(reimbBar).toContainText("¥800.50");

  // Click creation day to inspect linked trip & itemized breakdown
  await reimbBar
    .locator('.schedule-reimb-day-hit[data-reimbursement-day="2026-12-12"]')
    .click();
  await expect(popover).toContainText("出差");
  await expect(popover).toContainText("关联出差：客户现场拜访 · 杭州");
  await expect(popover.locator(".schedule-reimb-breakdown-row")).toHaveCount(2);
  await expect(popover).toContainText("高铁票");
  await expect(popover).toContainText("¥240");
  await expect(popover).toContainText("酒店住宿");
  await expect(popover).toContainText("¥560.50");

  // Status update preserves linked trip and amounts breakdown
  await popover.getByRole("button", { name: "已提交" }).click();
  await expect(reimbBar).toHaveAttribute("data-reimbursement-status", "submitted");
  await expect(reimbBar).toContainText("¥800.50");

  // Reload persistence
  await waitScheduleSaved(page);
  await page.reload();
  const reloaded = page.locator(".schedule-page");
  const reloadedReimb = reloaded.locator(
    '.schedule-span-bar[data-kind="reimbursement"][data-span-start="2026-12-12"]',
  );
  await expect(reloadedReimb).toContainText("¥800.50");
  await expect(reloadedReimb).toHaveAttribute("data-reimbursement-status", "submitted");
  await reloadedReimb
    .locator('.schedule-reimb-day-hit[data-reimbursement-day="2026-12-12"]')
    .click();
  await expect(popover).toContainText("关联出差：客户现场拜访 · 杭州");
  await expect(popover.locator(".schedule-reimb-breakdown-row")).toHaveCount(2);
});

test("feature=calendar in URL search or hash unlocks switching all schedule kinds when editing", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 15, 10, 0, 0) });
  await page.setViewportSize({ width: 1280, height: 900 });

  // Create a trip and reimbursement on normal URL first
  await page.goto("/#/schedule");
  let schedule = page.locator(".schedule-page");
  await expect(schedule).toBeVisible();

  await openNewScheduleForm(schedule, "2026-12-08");
  let form = page.locator(".schedule-editor-form");
  await form.getByRole("combobox", { name: "日程类型" }).click();
  await page.getByRole("listbox", { name: "日程类型" }).getByRole("option", { name: "出差", exact: true }).click();
  await form.getByLabel("标题", { exact: true }).fill("北京峰会");
  await form.getByRole("button", { name: "保存日程" }).click();

  await openNewScheduleForm(schedule, "2026-12-10");
  form = page.locator(".schedule-editor-form");
  await form.getByRole("combobox", { name: "日程类型" }).click();
  await page.getByRole("listbox", { name: "日程类型" }).getByRole("option", { name: "报销", exact: true }).click();
  await form.getByLabel("标题", { exact: true }).fill("会议打车");
  await form.getByRole("button", { name: "保存日程" }).click();

  await waitScheduleSaved(page);

  // Without feature=calendar, editing trip is locked
  const popover = page.locator(".schedule-item-popover");
  await schedule.locator('.schedule-item[data-kind="trip"]').click();
  await popover.getByRole("button", { name: "编辑日程" }).click();
  await expect(page.locator('.schedule-editor-form [data-kind-locked="true"]')).toHaveAttribute("data-kind", "trip");
  await page.locator(".schedule-editor-form").getByRole("button", { name: "取消" }).click();

  // With #/schedule?feature=calendar, switching trip -> reminder is unlocked
  await page.goto("/#/schedule?feature=calendar");
  await page.reload();
  schedule = page.locator(".schedule-page");
  await expect(schedule).toBeVisible();
  await schedule.locator('.schedule-item[data-kind="trip"]').click();
  await popover.getByRole("button", { name: "编辑日程" }).click();
  form = page.locator(".schedule-editor-form");
  await expect(form.locator('[data-kind-locked="true"]')).toHaveCount(0);
  await form.getByRole("combobox", { name: "日程类型" }).click();
  await expect(page.getByRole("listbox", { name: "日程类型" }).getByRole("option")).toHaveCount(9);
  await page.getByRole("listbox", { name: "日程类型" }).getByRole("option", { name: "提醒事项", exact: true }).click();
  await form.getByRole("button", { name: "保存日程" }).click();
  await expect(schedule.locator('.schedule-item[data-kind="reminder"]', { hasText: "北京峰会" })).toBeVisible();
  await expect(schedule.locator('.schedule-item[data-kind="trip"]')).toHaveCount(0);

  // With ?feature=calendar#/schedule, switching reimbursement -> todo is unlocked
  await waitScheduleSaved(page);
  await page.goto("/?feature=calendar#/schedule");
  await page.reload();
  schedule = page.locator(".schedule-page");
  await expect(schedule).toBeVisible();
  await schedule.locator('.schedule-span-bar[data-kind="reimbursement"] .schedule-reimb-day-hit[data-reimbursement-day="2026-12-10"]').click();
  await popover.getByRole("button", { name: "编辑日程" }).click();
  form = page.locator(".schedule-editor-form");
  await expect(form.locator('[data-kind-locked="true"]')).toHaveCount(0);
  await form.getByRole("combobox", { name: "日程类型" }).click();
  await expect(page.getByRole("listbox", { name: "日程类型" }).getByRole("option")).toHaveCount(9);
  await page.getByRole("listbox", { name: "日程类型" }).getByRole("option", { name: "待办", exact: true }).click();
  await form.getByRole("button", { name: "保存日程" }).click();
  await expect(schedule.locator('.schedule-item[data-kind="todo"]', { hasText: "会议打车" })).toBeVisible();
  await expect(schedule.locator('.schedule-span-bar[data-kind="reimbursement"]')).toHaveCount(0);
});
