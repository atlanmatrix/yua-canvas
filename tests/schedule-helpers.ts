import { expect, type Locator, type Page } from "@playwright/test";

export function localIso(offsetDays = 0): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + offsetDays);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export async function openSchedule(page: Page) {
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

export async function closeSchedule(page: Page) {
  const schedulePage = page.locator(".schedule-page");
  await schedulePage.getByRole("button", { name: "关闭日程" }).click();
  await expect(schedulePage).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("");
}

export async function waitScheduleSaved(page: Page) {
  await expect(page.locator(".schedule-page")).toHaveAttribute(
    "data-save-state",
    "已保存至本地",
  );
}

export async function expectKindBadgeIcon(
  badge: Locator,
  kind: string,
  iconName: string,
) {
  await expect(badge).toHaveAttribute("data-kind", kind);
  await expect(badge).toHaveAttribute("data-icon", iconName);
  await expect(badge).toHaveText("");
  await expect(badge.locator("svg")).toBeVisible();
}

export async function openNewScheduleForm(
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
