import { test, expect } from "@playwright/test";
import {
  openSettings,
  openSettingsDialog,
  exportCanvas,
} from "./settings-helper.mjs";

test("settings keeps canvas commands isolated while open, dismisses with Escape or outside input, and restores focus", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("n");
  await page.getByRole("textbox", { name: "文件内容" }).fill("保留选中的节点");
  await page.keyboard.press("ControlOrMeta+Enter");
  await page.getByTestId("card").click();
  const trigger = page.locator(".settings-trigger");
  const entryButton = page.getByTestId("schedule-entry");
  await expect(entryButton).toBeVisible();
  await expect(page.locator(".floating-actions button:visible")).toHaveCount(2);
  const entryBox = (await entryButton.boundingBox())!;
  const triggerBox = (await trigger.boundingBox())!;
  expect(entryBox.x + entryBox.width).toBeLessThanOrEqual(triggerBox.x);
  await expect(page.getByRole("slider")).toHaveCount(0);
  await openSettings(page);
  const popover = page.locator(".settings-popover");
  await expect(popover).toBeVisible();
  await page.keyboard.press("Delete");
  await expect(page.getByTestId("card")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".card.selected")).toHaveCount(1);
  await page.keyboard.press("Delete");
  await expect(page.getByTestId("card")).toHaveCount(0);
  await openSettings(page);
  await page.mouse.click(400, 250);
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "画笔", exact: true }).click();
  await openSettings(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("toolbar", { name: "绘画工具栏" })).toBeVisible();
});

test("settings imports and exports the workspace on the same row, opens sync tab inside dialog, and preserves background services", async ({
  page,
}) => {
  await page.goto("/");
  await openSettings(page);
  const popover = page.locator(".settings-popover");
  const importBtn = popover.getByRole("button", { name: "导入", exact: true });
  const exportBtn = popover.getByRole("button", { name: "导出", exact: true });
  const importBox = (await importBtn.boundingBox())!;
  const exportBox = (await exportBtn.boundingBox())!;
  expect(Math.abs(importBox.y - exportBox.y)).toBeLessThan(4);
  expect(exportBox.x).toBeGreaterThan(importBox.x);

  const chooser = page.waitForEvent("filechooser");
  await importBtn.click();
  await (
    await chooser
  ).setFiles({
    name: "settings-import.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        groups: [],
        cards: [
          {
            id: "note",
            kind: "text",
            x: 100,
            y: 100,
            width: 240,
            height: 120,
            color: "#ffffff",
            title: "",
            text: "从设置导入的文本",
          },
        ],
      }),
    ),
  });
  await expect(popover).not.toBeVisible();
  await page.getByRole("button", { name: "确认替换", exact: true }).click();
  await page.getByRole("button", { name: "关闭提示", exact: true }).click();
  await expect(page.getByTestId("card")).toContainText("从设置导入的文本");
  await openSettings(page);
  await expect(page.locator(".settings-save-status")).toContainText(
    "已保存至本地",
  );
  const downloading = page.waitForEvent("download");
  await exportCanvas(page);
  const stream = await (await downloading).createReadStream(),
    chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(chunk);
  const exported = JSON.parse(Buffer.concat(chunks).toString());
  expect(
    Buffer.from(exported.cards[0].blob.split(",")[1], "base64").toString(
      "utf8",
    ),
  ).toBe("从设置导入的文本");
  await expect(popover).not.toBeVisible();

  const dialog = await openSettingsDialog(page, "同步设置");
  await expect(dialog.locator(".cloud-panel-embedded")).toBeVisible();
  await expect(popover).not.toBeVisible();
  await dialog.getByRole("tab", { name: "偏好设置", exact: true }).click();
  await expect(
    dialog.getByRole("slider", { name: "语言", exact: true }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "关闭设置", exact: true }).click();
});

test("settings dialog offers four left-right tabs and persists document and view preferences", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();

  const dialog = await openSettingsDialog(page);
  const tabs = dialog.getByRole("tab");
  await expect(tabs).toHaveText(["偏好设置", "同步设置", "密码与安全", "通讯录"]);

  // Verify left-right two-column layout on desktop
  const navBox = (await dialog.getByRole("tablist").boundingBox())!;
  const panelBox = (await dialog.getByRole("tabpanel").boundingBox())!;
  expect(navBox.x + navBox.width).toBeLessThanOrEqual(panelBox.x + 2);

  // Switch across all 4 tabs
  await dialog.getByRole("tab", { name: "同步设置", exact: true }).click();
  await expect(dialog.locator(".settings-sync-panel")).toBeVisible();
  await dialog.getByRole("tab", { name: "密码与安全", exact: true }).click();
  await expect(dialog.locator(".settings-security-panel")).toBeVisible();
  await dialog.getByRole("tab", { name: "通讯录", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "新增联系人", exact: true }),
  ).toBeVisible();

  // Configure Document preferences: Markdown (.md) + Large (918×681)
  await dialog.getByRole("tab", { name: "偏好设置", exact: true }).click();
  await dialog.getByRole("radio", { name: "Markdown (.md)", exact: true }).click();
  await dialog.getByRole("radio", { name: "大 (918×681)", exact: true }).click();
  await dialog.getByRole("button", { name: "关闭设置", exact: true }).click();

  await page.keyboard.press("n");
  const mdCard = page.locator(".card.markdown-file-card");
  await expect(mdCard).toHaveCount(1);
  const dims = await mdCard.evaluate((el) => ({
    width: parseFloat((el as HTMLElement).style.width),
    height: parseFloat((el as HTMLElement).style.height),
  }));
  expect(dims).toEqual({ width: 918, height: 681 });
  await page.keyboard.press("Escape");

  // Configure View preference: File tree view persists across reload
  const reopen = await openSettingsDialog(page, "偏好设置");
  await expect(
    reopen.getByRole("radio", { name: "Markdown (.md)", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await expect(
    reopen.getByRole("radio", { name: "大 (918×681)", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await reopen.getByRole("radio", { name: "文件树视图", exact: true }).click();
  await reopen.getByRole("button", { name: "关闭设置", exact: true }).click();
  await expect(page.getByTestId("file-tree-view")).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("file-tree-view")).toBeVisible();

  const restore = await openSettingsDialog(page, "偏好设置");
  await restore.getByRole("radio", { name: "画布视图", exact: true }).click();
  await restore.getByRole("button", { name: "关闭设置", exact: true }).click();
  await expect(page.getByTestId("file-tree-view")).toHaveCount(0);
});

test("subcanvas navigation remains usable beside settings in both themes", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "创建子画布", exact: true }).click();
  await page
    .getByRole("button", { name: "进入子画布 子画布", exact: true })
    .click();
  await expect(page.getByRole("navigation", { name: "画布路径" })).toHaveText(
    "子画布",
  );
  const dialog = await openSettingsDialog(page, "偏好设置");
  await dialog.getByRole("slider", { name: "外观", exact: true }).press("Home");
  await dialog
    .getByRole("slider", { name: "外观", exact: true })
    .press("ArrowRight");
  await dialog.getByRole("button", { name: "关闭设置", exact: true }).click();
  await page.getByRole("button", { name: "返回父画布", exact: true }).click();
  await expect(page.locator(".card-canvas")).toHaveCount(1);
});

test.describe("mobile cloud menu", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  test("a finger tap opens Settings dialog sync tab and keeps inline server controls usable", async ({
    page,
  }) => {
    await page.route("https://yua.im/api/canvas-sync/session", (r) =>
      r.fulfill({ json: { data: { user: null } } }),
    );
    await page.goto("/");
    await page.locator(".settings-trigger").tap();
    await page
      .locator(".settings-popover")
      .getByRole("button", { name: "设置", exact: true })
      .tap();
    const dialog = page.locator(".settings-dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("tab", { name: "同步设置", exact: true }).tap();
    const syncPanel = dialog.locator(".settings-sync-panel");
    await expect(syncPanel).toBeVisible();
    const officialSwitch = syncPanel.getByRole("switch", {
      name: "自动同步：Official",
      exact: true,
    });
    await officialSwitch.tap();
    await expect(officialSwitch).toHaveAttribute("aria-checked", "true");
    await officialSwitch.tap();
    await expect(officialSwitch).toHaveAttribute("aria-checked", "false");
    await syncPanel.getByRole("button", { name: "Official", exact: true }).tap();
    await expect(dialog.locator(".cloud-panel-embedded")).toBeVisible();
    await syncPanel.getByRole("button", { name: "新增服务器", exact: true }).tap();
    await expect(
      syncPanel.locator('form[aria-label="新增服务器"]'),
    ).toBeVisible();
  });
});

test("logged-out settings popover shows slim actions and guest login entry opening Official sync tab", async ({
  page,
}) => {
  await page.route("https://yua.im/api/canvas-sync/session", (r) =>
    r.fulfill({ json: { data: { user: null } } }),
  );
  await page.goto("/");
  const trigger = page.locator(".settings-trigger");
  await expect(trigger.locator('svg[data-ui-icon="Settings"]')).toBeVisible();
  await expect(trigger.locator(".settings-trigger-avatar")).toHaveCount(0);
  await expect(trigger).not.toHaveAttribute("data-signed-in", "true");

  await openSettings(page);
  const popover = page.locator(".settings-popover");
  await expect(
    popover.getByRole("button", { name: "文件树视图", exact: true }),
  ).toBeVisible();
  await expect(
    popover.getByRole("button", { name: "设置", exact: true }),
  ).toBeVisible();
  await expect(
    popover.getByRole("button", { name: "导入", exact: true }),
  ).toBeVisible();
  await expect(
    popover.getByRole("button", { name: "导出", exact: true }),
  ).toBeVisible();
  const guestCard = popover.locator(".settings-account-card.is-guest");
  await expect(guestCard).toContainText("登录 Yua 账号");
  await guestCard.click();
  const dialog = page.locator(".settings-dialog");
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("tab", { name: "同步设置", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(dialog.locator(".cloud-panel-embedded")).toBeVisible();
  await expect(popover).not.toBeVisible();
});

test("signed-in user shows photo avatar on trigger and account card, opens Official sync tab, and reverts on logout", async ({
  page,
}) => {
  let signedIn = true;
  await page.route("https://yua.im/api/profile/avatars/u1.png", (r) =>
    r.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="18" fill="#2563eb"/></svg>',
    }),
  );
  await page.route("https://yua.im/api/canvas-sync/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith("/logout")) {
      signedIn = false;
      return r.fulfill({ json: { data: { ok: true } } });
    }
    return r.fulfill({
      json: {
        data: {
          user: signedIn
            ? {
                owner_id: "u1",
                name: "Alice Lin",
                email: "alice@yua.im",
                avatar_url: "/api/profile/avatars/u1.png",
              }
            : null,
        },
      },
    });
  });
  await page.addInitScript(() => {
    if (localStorage.getItem("yua-avatar-test-init")) return;
    localStorage.setItem("yua-avatar-test-init", "1");
    localStorage.setItem("yua-cloud-token:https://yua.im", "tok-avatar");
    localStorage.setItem(
      "yua-cloud-servers",
      JSON.stringify([
        {
          id: "official",
          name: "Official",
          origin: "https://yua.im",
          selected: false,
        },
      ]),
    );
  });

  await page.goto("/");
  const trigger = page.locator(".settings-trigger");
  await expect(trigger).toHaveAttribute("data-signed-in", "true");
  await expect(trigger).toHaveAttribute("aria-label", "设置");
  await expect(trigger).toHaveAttribute("data-tooltip", /Alice Lin/);
  await expect(trigger).toHaveAttribute("data-tooltip", /设置/);
  await expect(trigger.locator('svg[data-ui-icon="Settings"]')).toHaveCount(0);
  const triggerImg = trigger.locator("img.settings-trigger-avatar");
  await expect(triggerImg).toHaveAttribute(
    "src",
    "https://yua.im/api/profile/avatars/u1.png",
  );
  await expect
    .poll(() =>
      triggerImg.evaluate((img: HTMLImageElement) => img.naturalWidth > 0),
    )
    .toBe(true);

  await openSettings(page);
  const popover = page.locator(".settings-popover");
  const accountCard = popover.locator(".settings-account-card");
  await expect(accountCard).toContainText("Alice Lin");
  await expect(accountCard).toContainText("alice@yua.im");
  await expect(accountCard.locator("img.settings-account-avatar")).toHaveAttribute(
    "src",
    "https://yua.im/api/profile/avatars/u1.png",
  );
  await accountCard.click();

  const dialog = page.locator(".settings-dialog");
  await expect(dialog).toBeVisible();
  const cloud = dialog.locator(".cloud-panel-embedded");
  await expect(cloud).toBeVisible();
  await expect(popover).not.toBeVisible();
  await cloud.getByRole("button", { name: "退出登录" }).click();
  await page
    .getByRole("alertdialog", { name: "确认退出登录？" })
    .getByRole("button", { name: "退出登录", exact: true })
    .click();

  await expect(trigger).not.toHaveAttribute("data-signed-in", "true");
  await expect(trigger.locator(".settings-trigger-avatar")).toHaveCount(0);
  await expect(trigger.locator('svg[data-ui-icon="Settings"]')).toBeVisible();
  expect(
    await page.evaluate(() =>
      localStorage.getItem("yua-cloud-user:https://yua.im"),
    ),
  ).toBeNull();
});

test("broken or missing user avatar falls back cleanly to initials for English and CJK names", async ({
  page,
}) => {
  await page.route("https://yua.im/api/profile/avatars/missing.png", (r) =>
    r.fulfill({ status: 404, body: "not found" }),
  );
  let profile = {
    owner_id: "u2",
    name: "Alice Lin",
    avatar_url: "/api/profile/avatars/missing.png",
  } as { owner_id: string; name: string; avatar_url?: string };
  await page.route("https://yua.im/api/canvas-sync/session", (r) =>
    r.fulfill({ json: { data: { user: profile } } }),
  );
  await page.addInitScript(() => {
    localStorage.setItem("yua-cloud-token:https://yua.im", "tok-fallback");
  });

  await page.goto("/");
  const trigger = page.locator(".settings-trigger");
  await expect(trigger.locator(".user-avatar-initials")).toHaveText("AL");

  profile = { owner_id: "u3", name: "张三" };
  await page.evaluate(() => {
    localStorage.removeItem("yua-cloud-user:https://yua.im");
  });
  await page.reload();
  await expect(trigger.locator(".user-avatar-initials")).toHaveText("张");
});
