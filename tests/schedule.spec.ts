import { expect, test, type Locator, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function colRef(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function buildXlsx(rows: string[][]): Buffer {
  const sheetRows = rows
    .map((row, rIdx) => {
      const cells = row
        .map((cell, cIdx) => {
          const ref = `${colRef(cIdx)}${rIdx + 1}`;
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(cell)}</t></is></c>`;
        })
        .join("");
      return `<row r="${rIdx + 1}">${cells}</row>`;
    })
    .join("");

  const files = {
    "[Content_Types].xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>` +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
        `</Types>`,
    ),
    "_rels/.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
        `</Relationships>`,
    ),
    "xl/workbook.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>` +
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
        `<sheets><sheet name="日程" sheetId="1" r:id="rId1"/></sheets>` +
        `</workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
        `</Relationships>`,
    ),
    "xl/worksheets/sheet1.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>` +
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
        `<sheetData>${sheetRows}</sheetData>` +
        `</worksheet>`,
    ),
  };
  return Buffer.from(zipSync(files));
}

function localIso(offsetDays = 0): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + offsetDays);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

async function createCalendarCard(page: Page) {
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await page
    .locator(".canvas")
    .click({ button: "right", position: { x: 180, y: 120 } });
  await page.getByRole("menuitem", { name: "新建工具", exact: true }).hover();
  await page
    .getByRole("menu", { name: "新建工具组件", exact: true })
    .getByRole("menuitem", { name: "日历", exact: true })
    .click();
  const card = page.locator(".card-calendar").last();
  await expect(card).toBeVisible();
  return card;
}

async function setDisplayMode(
  page: Page,
  card: Locator,
  label: "小" | "中" | "大",
) {
  await card.locator(".tool-heading").click({ button: "right" });
  await page
    .getByRole("menuitemradio", { name: `显示模式：${label}` })
    .click();
}

test("merged calendar shows normal calendar in medium mode with double-click day popup, and full-month time-range schedule in large mode", async ({
  page,
}) => {
  await page.goto("/");
  const card = await createCalendarCard(page);
  const today = localIso(0);
  const todayMonth = today.slice(0, 7);
  const [year, month] = todayMonth.split("-").map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();

  // Medium mode: normal calendar, no full-month schedule grid
  await expect(card.locator(".schedule-card-medium")).toBeVisible();
  await expect(card.locator(".schedule-month-grid")).toHaveCount(0);

  // Double-click today's date in medium mode -> popup modal shows day schedule
  const todayBtn = card.getByRole("gridcell", { name: today, exact: true });
  await todayBtn.dblclick();
  const dayDialog = page.getByRole("dialog", { name: `${today} 日程` });
  await expect(dayDialog).toBeVisible();
  await expect(dayDialog).toContainText("当日暂无日程");

  // Add an event from the day popup using custom platform pickers (no native date/select inputs)
  await dayDialog.getByRole("button", { name: "添加日程" }).click();
  const form = page.getByRole("form", { name: "新建日程" });
  await expect(form).toBeVisible();
  await expect(form.locator('select, input[type="date"], input[type="time"]')).toHaveCount(0);
  await expect(form.getByLabel("时段")).toHaveCount(0);
  await expect(form.getByLabel("日程日期")).toHaveValue(today);
  // Pick time range via custom TimeRangePickerField popover (09:00-10:00)
  await form.getByRole("button", { name: "选择时间段" }).click();
  const timePopover = form.getByRole("dialog", { name: "选择时间段" });
  await expect(timePopover).toBeVisible();
  await timePopover.getByRole("button", { name: "09:00-10:00", exact: true }).click();
  await expect(form.getByLabel("时间段", { exact: true })).toHaveValue("09:00-10:00");
  // Pick style via custom SelectField combobox
  await form.getByRole("combobox", { name: "日程样式" }).click();
  await form.getByRole("option", { name: "重点", exact: true }).click();
  await form.getByLabel("日程内容").fill("同行评审启动会 (Kick-off Meeting)");
  await form.getByRole("button", { name: "保存日程" }).click();

  // Event appears in day popup with its time range
  await expect(dayDialog).toContainText("09:00-10:00");
  await expect(dayDialog).toContainText("同行评审启动会");
  await dayDialog.getByRole("button", { name: "关闭" }).first().click();
  await expect(dayDialog).toHaveCount(0);

  // Medium calendar marks today with indicator dots and shows event count in footer
  await expect(todayBtn).toHaveAttribute("data-has-items", "true");
  await expect(card.locator(".calendar-footer-count")).toHaveText("1 项日程");

  // Switch to large mode -> full-month schedule view without 上午/午餐/下午
  await setDisplayMode(page, card, "大");
  await expect(card.locator(".schedule-card-large")).toBeVisible();
  await expect(card.locator(".schedule-month-grid")).toBeVisible();
  await expect(card).not.toContainText("上午");
  await expect(card).not.toContainText("午餐");
  await expect(card).not.toContainText("下午与晚间");

  // Verify the entire month (day 1 through daysInMonth) is rendered
  const inMonthCells = card.locator(
    ".schedule-month-cell:not([data-outside-month])",
  );
  await expect(inMonthCells).toHaveCount(daysInMonth);
  await expect(
    card.locator(
      `.schedule-month-cell[data-date="${todayMonth}-01"]:not([data-outside-month])`,
    ),
  ).toBeVisible();
  await expect(
    card.locator(
      `.schedule-month-cell[data-date="${todayMonth}-${String(daysInMonth).padStart(2, "0")}"]:not([data-outside-month])`,
    ),
  ).toBeVisible();
  await expect(card.locator(".schedule-today-badge")).toHaveText("今日");
  await expect(card.locator(".schedule-now-pill")).toHaveText(/^\d{2}:\d{2}$/);

  // Existing item is shown inside today's cell with its time range
  const item = card.locator('.schedule-item[data-tone="info"]', {
    hasText: "同行评审启动会",
  });
  await expect(item).toBeVisible();
  await expect(item).toContainText("09:00-10:00");

  // Add a second item in large mode using custom DatePickerField + TimeRangePickerField columns
  await card.getByRole("button", { name: "添加日程", exact: true }).click();
  const form2 = page.getByRole("form", { name: "新建日程" });
  await form2.getByRole("button", { name: "选择日期" }).click();
  const datePopover = form2.getByRole("dialog", { name: "选择日期" });
  await expect(datePopover).toBeVisible();
  await datePopover.getByRole("gridcell", { name: today, exact: true }).click();
  await expect(form2.getByLabel("日程日期")).toHaveValue(today);
  await form2.getByRole("button", { name: "选择时间段" }).click();
  const timePopover2 = form2.getByRole("dialog", { name: "选择时间段" });
  await timePopover2
    .getByRole("listbox", { name: "开始小时" })
    .getByRole("option", { name: "14", exact: true })
    .click();
  await timePopover2
    .getByRole("listbox", { name: "结束小时" })
    .getByRole("option", { name: "15", exact: true })
    .click();
  await timePopover2.getByRole("button", { name: "确定", exact: true }).click();
  await expect(form2.getByLabel("时间段", { exact: true })).toHaveValue("14:00-15:00");
  await form2.getByLabel("日程内容").fill("架构评审会");
  await form2.getByRole("button", { name: "保存日程" }).click();

  const todayItems = card.locator(
    `.schedule-month-cell[data-date="${today}"] .schedule-item-time`,
  );
  await expect(todayItems).toHaveText(["09:00-10:00", "14:00-15:00"]);

  // Reload and verify IndexedDB persistence
  await expect(page.locator(".save-indicator")).toHaveAttribute(
    "data-state",
    "已保存至本地",
  );
  await page.reload();
  const reloadedCard = page.locator(".card-calendar").first();
  await expect(reloadedCard.locator(".schedule-card-large")).toBeVisible();
  await expect(
    reloadedCard.locator('.schedule-item[data-tone="info"]', {
      hasText: "同行评审启动会",
    }),
  ).toBeVisible();

  // Edit and then delete the item (click expands, then click 编辑 to open editor)
  const reloadedItem = reloadedCard.locator('.schedule-item[data-tone="info"]', {
    hasText: "同行评审启动会",
  });
  await expect(reloadedItem).toHaveAttribute("data-expanded", "false");
  await reloadedItem.click();
  await expect(reloadedItem).toHaveAttribute("data-expanded", "true");
  await reloadedItem.getByRole("button", { name: "编辑日程" }).click();
  const editForm = page.getByRole("form", { name: "编辑日程" });
  await editForm.getByLabel("日程内容").fill("更新后的启动会");
  await editForm.getByRole("button", { name: "保存日程" }).click();
  await expect(reloadedCard).toContainText("更新后的启动会");

  const updatedItem = reloadedCard.locator(".schedule-item", {
    hasText: "更新后的启动会",
  });
  await updatedItem.getByRole("button", { name: "编辑日程" }).click();
  await page.getByRole("button", { name: "删除日程" }).click();
  await expect(reloadedCard).not.toContainText("更新后的启动会");

  // Switch back to medium mode -> compact normal calendar with remaining item preserved
  await setDisplayMode(page, reloadedCard, "中");
  await expect(reloadedCard.locator(".schedule-card-medium")).toBeVisible();
  await expect(
    reloadedCard.getByRole("gridcell", { name: today, exact: true }),
  ).toHaveAttribute("data-has-items", "true");
});

test("import weekly matrix and tabular Excel workbooks into merged calendar schedule", async ({
  page,
}) => {
  await page.goto("/");
  const card = await createCalendarCard(page);
  await setDisplayMode(page, card, "大");

  // 1. Matrix schedule workbook (legacy period rows converted into time-range items on month view)
  const matrixXlsx = buildXlsx([
    [
      "时段",
      "周日 第 0 周 11月29日",
      "周一 第 1 周 11月30日",
      "周二 第 1 周 12月1日",
      "周三 第 1 周 12月2日",
      "周四 第 1 周 12月3日",
      "周五 第 1 周 12月4日",
      "周六 第 1 周 12月5日",
    ],
    [
      "上午",
      "全天\n抵达酒店报到",
      "08:10-08:30\n乘车前往公众信息中心 (PIC)\n\n08:30-12:00\n团队培训",
      "08:30-12:00\n团队培训",
      "09:00-10:00\n同行评审启动会 (Kick-off Meeting)",
      "08:30-08:40\n机组运行状态通报",
      "08:40-12:00\n现场观察 / 人员访谈",
      "全天\n休息日 / 团队交流活动（电厂组织）",
    ],
    [
      "午餐",
      "—",
      "12:30-13:30\n午餐（酒店）",
      "12:30-13:30\n午餐（酒店）",
      "12:30-13:30\n午餐（电厂）",
      "12:00-13:00\n午餐（电厂）",
      "12:00-13:00\n午餐（电厂）",
      "—",
    ],
    [
      "下午与晚间",
      "17:00-18:00\n首次团队会议（全员到达）",
      "18:00-19:00\n酒店餐厅欢迎晚宴\n\n注：评审队邀请电厂主接口人 (HIR) 共同参加培训。",
      "19:15-20:30\n启动会准备与入厂证核验（20:30 前提交初始 ARP 更新）",
      "19:30-21:30\n酒店会议室：21:00 前提交白卡（White Cards）",
      "14:00-15:00\n队长 (TL) 与电厂厂长每日会谈",
      "14:00-15:00\n队长 (TL) 与电厂厂长每日会谈",
      "—",
    ],
  ]);

  const fileInput = card.locator('input[type="file"]');
  await fileInput.setInputFiles({
    name: "同行评审日程.xlsx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: matrixXlsx,
  });

  await expect(card).toContainText("同行评审日程");
  await expect(
    card.locator('.schedule-item[data-tone="info"]', { hasText: "团队培训" }).first(),
  ).toBeVisible();
  await expect(
    card.locator('.schedule-item[data-tone="danger"]', {
      hasText: "提交白卡",
    }),
  ).toBeVisible();
  await expect(
    card.locator('.schedule-item[data-tone="muted"]', {
      hasText: "休息日 / 团队交流活动",
    }),
  ).toBeVisible();
  await expect(
    card.locator('.schedule-item[data-tone="note"]', {
      hasText: "注：评审队邀请电厂主接口人",
    }),
  ).toBeVisible();

  // Navigate to previous month to verify Nov 29 item was also imported cleanly
  await card.getByRole("button", { name: "上个月" }).click();
  await expect(card).toContainText("抵达酒店报到");

  // 2. Tabular Excel schedule workbook with 时间段 column
  const today = localIso(0);
  const tomorrow = localIso(1);
  const tabularXlsx = buildXlsx([
    ["日期", "时间段", "内容", "类型"],
    [today, "09:30-11:00", "需求评审会", "重点"],
    [tomorrow, "19:00-20:00", "上线前核验截止", "紧急"],
  ]);
  await fileInput.setInputFiles({
    name: "项目排期.xlsx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: tabularXlsx,
  });
  await expect(
    card.locator('.schedule-item[data-tone="info"]', { hasText: "需求评审会" }),
  ).toBeVisible();
  await expect(
    card.locator('.schedule-item[data-tone="info"]', { hasText: "09:30-11:00" }),
  ).toBeVisible();
  await expect(
    card.locator('.schedule-item[data-tone="danger"]', {
      hasText: "上线前核验截止",
    }),
  ).toBeVisible();
});

test("reminder rules default to 1 day in advance, request permission on creation, pin notice when denied, and support minute/hour/day lead times", async ({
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
  const card = await createCalendarCard(page);
  await setDisplayMode(page, card, "大");
  const today = localIso(0);
  const tomorrow = localIso(1);
  const inTwoDays = localIso(2);

  // Default reminder rule button shows 提前 1 天
  await expect(card.locator(".schedule-rule-btn")).toContainText("提前 1 天");

  // Create today's schedule item with default 提前 1 天 policy (first permission attempt -> denied)
  await card.getByRole("button", { name: "添加日程", exact: true }).click();
  const form = page.getByRole("form", { name: "新建日程" });
  await expect(form.getByLabel("开启提醒")).toBeChecked();
  await expect(form.getByLabel("提前提醒数值")).toHaveValue("1");
  await expect(
    form.getByRole("combobox", { name: "提前提醒单位" }),
  ).toContainText("天");
  await form.getByLabel("日程日期").fill(today);
  await form.getByLabel("时间段", { exact: true }).fill("10:00-11:00");
  await form.getByLabel("日程内容").fill("今日晨会");
  await form.getByRole("button", { name: "保存日程" }).click();

  // Verify requestPermission was called on schedule creation
  expect(
    await page.evaluate(() => (window as any).__notifMock.requestCount),
  ).toBe(1);

  // Because permission was denied, PinBar pins a no-permission warning message
  const pinBar = page.getByRole("navigation", { name: "Pin 定位" });
  const permPin = pinBar.locator('button[data-schedule-pin="permission"]');
  await expect(permPin).toBeVisible();
  await expect(permPin).toContainText("日程提醒未开启权限，点击重新申请");

  // Also add tomorrow and in-2-days items before granting permission
  await card.getByRole("button", { name: "添加日程", exact: true }).click();
  const form2 = page.getByRole("form", { name: "新建日程" });
  await form2.getByLabel("日程日期").fill(tomorrow);
  await form2.getByLabel("时间段", { exact: true }).fill("14:00-15:00");
  await form2.getByLabel("日程内容").fill("次日评审");
  await form2.getByRole("button", { name: "保存日程" }).click();

  await card.getByRole("button", { name: "添加日程", exact: true }).click();
  const form3 = page.getByRole("form", { name: "新建日程" });
  await form3.getByLabel("日程日期").fill(inTwoDays);
  await form3.getByLabel("时间段", { exact: true }).fill("16:00-17:00");
  await form3.getByLabel("日程内容").fill("后日发布");
  await form3.getByRole("button", { name: "保存日程" }).click();

  // Next permission request will succeed; click the pinned permission warning to re-request!
  await page.evaluate(() => {
    (window as any).__notifMock.nextPermission = "granted";
  });
  await permPin.click();

  // Permission pin disappears; with 提前 1 天, today & tomorrow are pinned, in-2-days is NOT pinned yet!
  await expect(permPin).toHaveCount(0);
  const todayPin = pinBar.locator('button[data-schedule-pin="reminder"]', {
    hasText: "提前 1 天 · 10:00-11:00 今日晨会",
  });
  const tomorrowPin = pinBar.locator('button[data-schedule-pin="reminder"]', {
    hasText: "提前 1 天 · 14:00-15:00 次日评审",
  });
  const twoDayPin = pinBar.locator('button[data-schedule-pin="reminder"]', {
    hasText: "后日发布",
  });
  await expect(todayPin).toBeVisible();
  await expect(tomorrowPin).toBeVisible();
  await expect(twoDayPin).toHaveCount(0);

  // Change reminder rule to 提前 2 天 -> 后日发布 immediately becomes pinned!
  await card.locator(".schedule-rule-btn").click();
  const rulePanel = card.getByRole("region", { name: "提醒策略" });
  await expect(rulePanel).toBeVisible();
  await rulePanel.getByLabel("提前提醒数值").fill("2");
  await expect(card.locator(".schedule-rule-btn")).toContainText("提前 2 天");
  await expect(
    pinBar.locator('button[data-schedule-pin="reminder"]', {
      hasText: "提前 2 天 · 16:00-17:00 后日发布",
    }),
  ).toBeVisible();

  // Clicking tomorrow's reminder pin selects tomorrow's cell in the calendar card
  await pinBar
    .locator('button[data-schedule-pin="reminder"]', { hasText: "次日评审" })
    .click();
  await expect(
    card.locator(`.schedule-month-cell[data-date="${tomorrow}"]`),
  ).toHaveAttribute("data-selected", "true");
});

test("red now-line overlays inside in-progress event proportionally and browser Notification fires at start time without duplicates", async ({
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
  const card = await createCalendarCard(page);
  await setDisplayMode(page, card, "大");

  // Add in-progress event 11:39-13:00 at 12:21 (matches screenshot scenario)
  await card.getByRole("button", { name: "添加日程", exact: true }).click();
  const form = page.getByRole("form", { name: "新建日程" });
  await form.getByLabel("日程日期").fill("2026-12-03");
  await form.getByLabel("时间段", { exact: true }).fill("11:39-13:00");
  await form.getByLabel("日程内容").fill("吃饭");
  await form.getByRole("button", { name: "保存日程" }).click();

  const lunchItem = card.locator(".schedule-item", { hasText: "吃饭" });
  await expect(lunchItem).toHaveAttribute("data-in-progress", "true");
  const nowLine = lunchItem.locator('.schedule-now-line[data-overlay="true"]');
  await expect(nowLine).toBeVisible();
  await expect(nowLine.locator(".schedule-now-pill")).toHaveText("12:21");
  await expect(nowLine).toHaveAttribute("style", /top:\s*52%/);

  // Confirm visually via bounding boxes that the red line sits strictly inside the event card
  const itemBox = await lunchItem.boundingBox();
  const lineBox = await nowLine.boundingBox();
  expect(itemBox).not.toBeNull();
  expect(lineBox).not.toBeNull();
  const lineMidY = lineBox!.y + lineBox!.height / 2;
  expect(lineMidY).toBeGreaterThan(itemBox!.y);
  expect(lineMidY).toBeLessThan(itemBox!.y + itemBox!.height);

  // Stale past start time (11:39, 42 minutes ago) must not spam notifications
  expect(
    await page.evaluate(() => (window as any).__firedNotifications.length),
  ).toBe(0);

  // Add an upcoming event starting at 12:22 (1 minute from now)
  await card.getByRole("button", { name: "添加日程", exact: true }).click();
  const form2 = page.getByRole("form", { name: "新建日程" });
  await form2.getByLabel("日程日期").fill("2026-12-03");
  await form2.getByLabel("时间段", { exact: true }).fill("12:22-12:40");
  await form2.getByLabel("日程内容").fill("下午茶提醒");
  await form2.getByRole("button", { name: "保存日程" }).click();

  // Not yet 12:22
  expect(
    await page.evaluate(() => (window as any).__firedNotifications.length),
  ).toBe(0);

  // Advance clock to 12:22:01 -> browser notification must fire immediately!
  await page.clock.runFor(61_000);
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).__firedNotifications),
    )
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
  const card = await createCalendarCard(page);
  await setDisplayMode(page, card, "大");

  // 1. Create a daily checkable schedule with end date (2026-12-03 to 2026-12-05)
  await card.getByRole("button", { name: "添加日程", exact: true }).click();
  const form = page.getByRole("form", { name: "新建日程" });
  await expect(form).toBeVisible();

  // Verify frequency combobox aligns with time range picker at unified 34px height
  const timeBox = await form
    .locator(".app-time-picker .app-picker-control")
    .boundingBox();
  const repeatBox = await form
    .getByRole("combobox", { name: "重复频率" })
    .boundingBox();
  expect(repeatBox!.height).toBeCloseTo(timeBox!.height, 1);
  expect(repeatBox!.y).toBeCloseTo(timeBox!.y, 1);

  await form.getByLabel("日程日期").fill("2026-12-03");
  await form.getByLabel("时间段", { exact: true }).fill("08:30-09:00");
  await form.getByRole("combobox", { name: "重复频率" }).click();
  await form.getByRole("option", { name: "每天", exact: true }).click();

  // Validate end date cannot be earlier than start date
  await form.getByLabel("重复结束日期").fill("2026-12-02");
  await form.getByLabel("日程内容").fill("晨间打卡");
  await form.getByLabel("允许勾选完成").check();
  await form.getByRole("button", { name: "保存日程" }).click();
  await expect(form.getByRole("alert")).toHaveText("结束日期不能早于开始日期");

  // Fix end date to 2026-12-05 and save
  await form.getByLabel("重复结束日期").fill("2026-12-05");
  await form.getByRole("button", { name: "保存日程" }).click();
  await expect(form).toHaveCount(0);

  // Appears on Dec 3, Dec 4, Dec 5 — not on Dec 2 or Dec 6
  const cell = (date: string) =>
    card.locator(`.schedule-month-cell[data-date="${date}"]`);
  await expect(cell("2026-12-02")).not.toContainText("晨间打卡");
  await expect(cell("2026-12-03")).toContainText("晨间打卡");
  await expect(cell("2026-12-04")).toContainText("晨间打卡");
  await expect(cell("2026-12-05")).toContainText("晨间打卡");
  await expect(cell("2026-12-06")).not.toContainText("晨间打卡");

  // Check off ONLY Dec 3 directly from the month cell without opening edit modal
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

  // 2. Create a weekly custom-weekday non-checkable schedule (Mon & Wed starting 2026-12-07)
  await card.getByRole("button", { name: "添加日程", exact: true }).click();
  const weeklyForm = page.getByRole("form", { name: "新建日程" });
  await weeklyForm.getByLabel("日程日期").fill("2026-12-07"); // Monday
  await weeklyForm.getByRole("combobox", { name: "重复频率" }).click();
  await weeklyForm.getByRole("option", { name: "每周", exact: true }).click();
  const weekdayGroup = weeklyForm.getByRole("group", { name: "重复星期" });
  await expect(
    weekdayGroup.getByRole("button", { name: "周一", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await weekdayGroup.getByRole("button", { name: "周三", exact: true }).click();
  await weeklyForm.getByLabel("日程内容").fill("双周同步会");
  await expect(weeklyForm.getByLabel("允许勾选完成")).not.toBeChecked();
  await weeklyForm.getByRole("button", { name: "保存日程" }).click();

  await expect(cell("2026-12-07")).toContainText("双周同步会");
  await expect(cell("2026-12-08")).not.toContainText("双周同步会");
  await expect(cell("2026-12-09")).toContainText("双周同步会");
  await expect(cell("2026-12-14")).toContainText("双周同步会");
  await expect(cell("2026-12-16")).toContainText("双周同步会");
  // Non-checkable item must not render a checkbox
  await expect(
    cell("2026-12-07")
      .locator(".schedule-item", { hasText: "双周同步会" })
      .locator('input[type="checkbox"]'),
  ).toHaveCount(0);

  // 3. Create a monthly event on Dec 31 -> verify Feb clamps cleanly to Feb 28 in next months
  await card.getByRole("button", { name: "添加日程", exact: true }).click();
  const monthlyForm = page.getByRole("form", { name: "新建日程" });
  await monthlyForm.getByLabel("日程日期").fill("2026-12-31");
  await monthlyForm.getByRole("combobox", { name: "重复频率" }).click();
  await monthlyForm.getByRole("option", { name: "每月", exact: true }).click();
  await monthlyForm.getByLabel("日程内容").fill("月度结账");
  await monthlyForm.getByRole("button", { name: "保存日程" }).click();
  await expect(cell("2026-12-31")).toContainText("月度结账");

  // Navigate to Jan 2027 and Feb 2027
  await card.getByRole("button", { name: "下个月" }).click();
  await expect(cell("2027-01-31")).toContainText("月度结账");
  await card.getByRole("button", { name: "下个月" }).click();
  await expect(cell("2027-02-28")).toContainText("月度结账");

  // Return to Dec 2026 and double-click Dec 4 header to check off from the day detail modal
  await card.getByRole("button", { name: "上个月" }).click();
  await card.getByRole("button", { name: "上个月" }).click();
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

  // Reload and verify recurrence and per-date completion states survive IndexedDB reload
  await expect(page.locator(".save-indicator")).toHaveAttribute(
    "data-state",
    "已保存至本地",
  );
  await page.reload();
  const reloadedCard = page.locator(".card-calendar").first();
  const reloadedCell = (date: string) =>
    reloadedCard.locator(`.schedule-month-cell[data-date="${date}"]`);
  await expect(
    reloadedCell("2026-12-03").locator(".schedule-item", { hasText: "晨间打卡" }),
  ).toHaveAttribute("data-completed", "true");
  await expect(
    reloadedCell("2026-12-04").locator(".schedule-item", { hasText: "晨间打卡" }),
  ).toHaveAttribute("data-completed", "true");
  await expect(
    reloadedCell("2026-12-05").locator(".schedule-item", { hasText: "晨间打卡" }),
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
  const card = await createCalendarCard(page);
  await setDisplayMode(page, card, "大");

  // Create a daily checkable event starting YESTERDAY (2026-12-02) at 10:00-10:30 (default reminder: 提前 1 天)
  await card.getByRole("button", { name: "添加日程", exact: true }).click();
  const form = page.getByRole("form", { name: "新建日程" });
  await form.getByLabel("日程日期").fill("2026-12-02");
  await form.getByLabel("时间段", { exact: true }).fill("10:00-10:30");
  await form.getByRole("combobox", { name: "重复频率" }).click();
  await form.getByRole("option", { name: "每天", exact: true }).click();
  await form.getByLabel("日程内容").fill("每日站会");
  await form.getByLabel("允许勾选完成").check();
  await form.getByRole("button", { name: "保存日程" }).click();

  // Both today (Dec 3) and tomorrow (Dec 4) reminder pins appear for the recurring item under default 提前 1 天
  const pinBar = page.getByRole("navigation", { name: "Pin 定位" });
  const pins = pinBar.locator('button[data-schedule-pin="reminder"]', {
    hasText: "提前 1 天 · 10:00-10:30 每日站会",
  });
  await expect(pins).toHaveCount(2);

  // Advance 61s to 10:00:01 on 2026-12-03 -> recurring notification fires!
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

  // Check off today's (2026-12-03) occurrence -> today's pin disappears while tomorrow's pin remains
  await card
    .locator('.schedule-month-cell[data-date="2026-12-03"] .schedule-item', {
      hasText: "每日站会",
    })
    .locator('input[type="checkbox"]')
    .check();
  await expect(pins).toHaveCount(1);
});

test("schedule items render on a single line by default, expand on click, support minute advance reminders, and show full calendar without scrollbars", async ({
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
  const card = await createCalendarCard(page);
  await setDisplayMode(page, card, "大");

  // Configure reminder policy to 提前 15 分钟
  await card.locator(".schedule-rule-btn").click();
  const rulePanel = card.getByRole("region", { name: "提醒策略" });
  await rulePanel.getByLabel("提前提醒数值").fill("15");
  await rulePanel.getByRole("combobox", { name: "提前提醒单位" }).click();
  await page.getByRole("option", { name: "分钟", exact: true }).click();
  await expect(card.locator(".schedule-rule-btn")).toContainText("提前 15 分钟");
  await card.locator(".schedule-rule-btn").click();

  // Add a multi-line event at 10:00-11:00 (16 minutes from now -> not yet in 15-min window)
  const longText =
    "产品评审第一行超长标题内容需要单行截断展示\n第二行详细议程说明\n第三行参会人员列表\n第四行待确认事项";
  await card.getByRole("button", { name: "添加日程", exact: true }).click();
  const form = page.getByRole("form", { name: "新建日程" });
  await form.getByLabel("日程日期").fill("2026-12-03");
  await form.getByLabel("时间段", { exact: true }).fill("10:00-11:00");
  await form.getByLabel("日程内容").fill(longText);
  await form.getByRole("button", { name: "保存日程" }).click();

  const item = card.locator(".schedule-item", { hasText: "产品评审第一行" });
  await expect(item).toHaveAttribute("data-expanded", "false");
  await expect(item.locator(".schedule-item-title")).toBeVisible();
  await expect(item.locator(".schedule-item-time")).toHaveText("10:00-11:00");

  // Collapsed item stays compact on a single line (title and time share the same vertical center)
  const collapsedItemBox = (await item.boundingBox())!;
  const collapsedTitleBox = (await item
    .locator(".schedule-item-title")
    .boundingBox())!;
  const collapsedTimeBox = (await item
    .locator(".schedule-item-time")
    .boundingBox())!;
  expect(collapsedItemBox.height).toBeLessThan(34);
  expect(
    Math.abs(
      collapsedTitleBox.y +
        collapsedTitleBox.height / 2 -
        (collapsedTimeBox.y + collapsedTimeBox.height / 2),
    ),
  ).toBeLessThan(4);

  // Clicking expands to show full multi-line content
  await item.click();
  await expect(item).toHaveAttribute("data-expanded", "true");
  const expandedItemBox = (await item.boundingBox())!;
  expect(expandedItemBox.height).toBeGreaterThan(collapsedItemBox.height * 2);

  // Clicking again collapses back to a single line
  await item.click();
  await expect(item).toHaveAttribute("data-expanded", "false");

  // At 09:44, 15-minute advance reminder for 10:00 is not active yet
  const pinBar = page.getByRole("navigation", { name: "Pin 定位" });
  await expect(
    pinBar.locator('button[data-schedule-pin="reminder"]', {
      hasText: "产品评审第一行",
    }),
  ).toHaveCount(0);

  // Advance 61s to 09:45:01 -> enters 15-min advance window: pin appears AND advance Notification fires!
  await page.clock.runFor(61_000);
  await expect(
    pinBar.locator('button[data-schedule-pin="reminder"]', {
      hasText: "提前 15 分钟 · 10:00-11:00 产品评审第一行",
    }),
  ).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as any).__firedNotifications))
    .toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          body: expect.stringContaining("提前 15 分钟 · 10:00-11:00"),
        }),
      ]),
    );

  // Add many items on one day so calendar grows beyond default 680px -> card grows automatically with ZERO scrollbar
  const initialCardHeight = (await card.boundingBox())!.height;
  for (let i = 1; i <= 10; i++) {
    await card.getByRole("button", { name: "添加日程", exact: true }).click();
    const f = page.getByRole("form", { name: "新建日程" });
    await f.getByLabel("日程日期").fill("2026-12-10");
    await f
      .getByLabel("时间段", { exact: true })
      .fill(`${String(8 + i).padStart(2, "0")}:00-${String(9 + i).padStart(2, "0")}:00`);
    await f.getByLabel("日程内容").fill(`长列表事项 ${i}`);
    await f.getByRole("button", { name: "保存日程" }).click();
  }

  await expect
    .poll(async () => (await card.boundingBox())!.height)
    .toBeGreaterThan(initialCardHeight);

  const overflow = await card.locator(".schedule-grid-wrap").evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
    overflowY: getComputedStyle(el).overflowY,
  }));
  expect(overflow.overflowY).toBe("visible");
  expect(overflow.scrollHeight).toBeLessThanOrEqual(overflow.clientHeight + 1);
});


