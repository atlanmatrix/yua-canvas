export async function openSettings(page) {
  const trigger = page.locator(".settings-trigger");
  const panel = page.locator(".settings-popover");
  if (!(await panel.isVisible())) await trigger.click();
  await panel.waitFor({ state: "visible" });
}

export async function openSettingsDialog(page, tabName) {
  const dialog = page.locator(".settings-dialog");
  if (!(await dialog.isVisible())) {
    await openSettings(page);
    await page
      .locator(".settings-popover")
      .getByRole("button", { name: /^(设置|Settings)$/ })
      .click();
    await dialog.waitFor({ state: "visible" });
  }
  if (tabName) {
    await dialog.getByRole("tab", { name: tabName, exact: true }).click();
  }
  return dialog;
}

export async function exportCanvas(page) {
  await openSettings(page);
  await page
    .locator(".settings-popover")
    .getByRole("button", { name: /^(导出|Export)$/ })
    .click();
}
