import { expect, type Locator, type Page } from "@playwright/test";

import type { E2eRuntimeOverrides } from "../src/shared/runtimeConfig";

export async function setE2eConfig(page: Page, config: E2eRuntimeOverrides) {
  await page.addInitScript((overrides) => {
    const win = window as Window & { __YUA_E2E_CONFIG__?: E2eRuntimeOverrides };
    win.__YUA_E2E_CONFIG__ = { ...win.__YUA_E2E_CONFIG__, ...overrides };
  }, config);
}

export async function waitForReady(page: Page) {
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
}

export async function waitForSaved(page: Page) {
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
}

export async function importBoard(
  page: Page,
  board: unknown,
  fileName = "board.json",
) {
  await page.getByTestId("import").setInputFiles({
    name: fileName,
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(board)),
  });
  await page.getByRole("button", { name: "确认替换", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "确认导入" })).toHaveCount(0);
}

export async function readCamera(page: Page) {
  return page.locator(".world").evaluate((el) => {
    const m = new DOMMatrix(getComputedStyle(el).transform);
    return { x: m.e, y: m.f, z: m.a };
  });
}

export async function activateCard(card: Locator) {
  await card.click({ position: { x: 20, y: 16 } });
  await expect(card).toHaveAttribute("data-card-interactive", "true");
}

export async function openTextEditor(page: Page) {
  await waitForReady(page);
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await page.keyboard.press("n");
  await expect(page.getByRole("textbox", { name: "文件内容" })).toBeVisible();
}

export async function textWidth80(page: Page) {
  return page.evaluate(() => {
    const element = document.createElement("span");
    element.style.cssText =
      "position:fixed;visibility:hidden;display:block;font:13px monospace;width:80ch;padding:0;border:0";
    document.body.append(element);
    const width = Math.ceil(element.getBoundingClientRect().width) + 26;
    element.remove();
    return width;
  });
}
