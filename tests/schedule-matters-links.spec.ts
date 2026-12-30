import { expect, test } from "@playwright/test";
import { openSettingsDialog } from "./settings-helper.mjs";
import { openSchedule, closeSchedule, waitScheduleSaved, openNewScheduleForm } from "./schedule-helpers";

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

test("renders details info button with Cmd/Ctrl+click link navigation and copy actions", { tag: "@clipboard" }, async ({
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
