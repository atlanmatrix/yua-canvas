import { test, expect } from "@playwright/test";
import { openSettings, exportCanvas } from "./settings-helper.mjs";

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
  const trigger = page.getByRole("button", { name: "设置", exact: true });
  const entryButton = page.getByTestId("schedule-entry");
  await expect(entryButton).toBeVisible();
  await expect(page.locator(".floating-actions button:visible")).toHaveCount(2);
  const entryBox = (await entryButton.boundingBox())!;
  const triggerBox = (await trigger.boundingBox())!;
  expect(entryBox.x + entryBox.width).toBeLessThanOrEqual(triggerBox.x);
  await expect(page.getByRole("slider")).toHaveCount(0);
  await openSettings(page);
  await expect(
    page.getByRole("dialog", { name: "设置", exact: true }),
  ).toBeVisible();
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

test("settings imports and exports the workspace, closes for the cloud dialog, and preserves background services", async ({
  page,
}) => {
  await page.goto("/");
  await openSettings(page);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "导入", exact: true }).click();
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
  await expect(page.locator(".settings-popover")).not.toBeVisible();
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
  await expect(page.locator(".settings-popover")).not.toBeVisible();
  await openSettings(page);
  await page.getByRole("button", { name: "云同步与分享", exact: true }).click();
  await page.getByRole("menuitem", { name: "Official", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "云同步与分享", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".settings-popover")).not.toBeVisible();
  await page.getByRole("button", { name: "关闭云同步", exact: true }).click();
  await openSettings(page);
  await expect(
    page.getByRole("slider", { name: "语言", exact: true }),
  ).toBeVisible();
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
  await openSettings(page);
  await page.getByRole("slider", { name: "外观", exact: true }).press("Home");
  await page
    .getByRole("slider", { name: "外观", exact: true })
    .press("ArrowRight");
  await page.getByRole("button", { name: "关闭设置", exact: true }).click();
  await page.getByRole("button", { name: "返回父画布", exact: true }).click();
  await expect(page.locator(".card-canvas")).toHaveCount(1);
});

test.describe("mobile cloud menu", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  test("a finger tap keeps the cloud submenu open and its controls usable", async ({
    page,
  }) => {
    await page.route("https://yua.im/api/canvas-sync/session", (r) =>
      r.fulfill({ json: { data: { user: null } } }),
    );
    await page.goto("/");
    await page.getByRole("button", { name: "设置", exact: true }).tap();
    const trigger = page.getByRole("button", {
      name: "云同步与分享",
      exact: true,
    });
    await trigger.tap();
    // Some mobile browsers dispatch pointerleave after the compatibility click.
    await trigger
      .locator("..")
      .dispatchEvent("pointerout", { pointerType: "touch" });
    const menu = page.getByRole("menu", { name: "同步服务器", exact: true });
    await page.waitForTimeout(400);
    await expect(menu).toBeVisible();
    const officialSwitch = menu.getByRole("switch", {
      name: "自动同步：Official",
      exact: true,
    });
    await officialSwitch.tap();
    await expect(officialSwitch).toHaveAttribute("aria-checked", "true");
    await officialSwitch.tap();
    await expect(officialSwitch).toHaveAttribute("aria-checked", "false");
    await page.waitForTimeout(400);
    await expect(menu).toBeVisible();
    await menu.getByRole("menuitem", { name: "Official", exact: true }).tap();
    await expect(
      page.getByRole("dialog", { name: "云同步与分享", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "关闭云同步" }).tap();
    await page.getByRole("button", { name: "设置", exact: true }).tap();
    await trigger.tap();
    await page.waitForTimeout(400);
    await menu.getByRole("menuitem", { name: "新增服务器" }).tap();
    await expect(
      page.getByRole("dialog", { name: "新增服务器" }),
    ).toBeVisible();
  });
});

test("logged-out settings menu shows grouped sections and guest login entry opening Official panel", async ({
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
  const dialog = page.getByRole("dialog", { name: "设置", exact: true });
  await expect(dialog.locator(".settings-section-label")).toHaveText([
    "工作区",
    "数据与同步",
    "偏好设置",
  ]);
  const guestCard = dialog.locator(".settings-account-card.is-guest");
  await expect(guestCard).toContainText("登录 Yua 账号");
  await guestCard.click();
  await expect(
    page.getByRole("dialog", { name: "云同步与分享", exact: true }),
  ).toBeVisible();
  await expect(dialog).not.toBeVisible();
});

test("signed-in user shows photo avatar on trigger and account card, opens Official panel, and reverts on logout", async ({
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
  const dialog = page.getByRole("dialog", { name: "设置", exact: true });
  const accountCard = dialog.locator(".settings-account-card");
  await expect(accountCard).toContainText("Alice Lin");
  await expect(accountCard).toContainText("alice@yua.im");
  await expect(accountCard.locator("img.settings-account-avatar")).toHaveAttribute(
    "src",
    "https://yua.im/api/profile/avatars/u1.png",
  );
  await accountCard.click();

  const cloud = page.getByRole("dialog", { name: "云同步与分享", exact: true });
  await expect(cloud).toBeVisible();
  await expect(dialog).not.toBeVisible();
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

