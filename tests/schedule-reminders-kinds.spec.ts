import { expect, test } from "@playwright/test";
import { localIso, openSchedule, closeSchedule, waitScheduleSaved, expectKindBadgeIcon, openNewScheduleForm } from "./schedule-helpers";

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
