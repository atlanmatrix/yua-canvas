import { expect, test } from "@playwright/test";
import { openSettings } from "./settings-helper.mjs";

test("two tabs editing disjoint cards auto-merge silently with zero overwrites", async ({
  context,
}) => {
  const pageA = await context.newPage();
  const pageB = await context.newPage();

  await pageA.goto("/");
  await pageA.evaluate(async () => {
    // @ts-expect-error Vite serves source modules in test browser
    const mod = await import("/src/storage.ts");
    const blob = new File(["base card"], "base.txt", { type: "text/plain" });
    await mod.saveBoard({
      version: 1,
      id: "root",
      view: { x: 0, y: 0, z: 1 },
      cards: [
        {
          id: "shared-1",
          kind: "file",
          title: "base.txt",
          x: 60,
          y: 60,
          width: 220,
          height: 120,
          text: "",
          blob,
          mime: "text/plain",
          editableFile: true,
          color: "#ffffff",
          updatedAt: 1000,
        },
      ],
      groups: [],
    });
  });
  await pageA.reload();
  await pageB.goto("/");

  await expect(pageA.getByText("base card")).toBeVisible();
  await expect(pageB.getByText("base card")).toBeVisible();

  // Tab A adds a todo card
  await pageA.getByRole("button", { name: "添加任务", exact: true }).click();
  await pageA
    .getByRole("textbox", { name: "任务内容 1", exact: true })
    .fill("来自页签 A 的任务");
  await pageA.keyboard.press("ControlOrMeta+Enter");

  // Concurrently add another todo card in Tab B
  await pageB.getByRole("button", { name: "添加任务", exact: true }).click();
  await pageB
    .getByRole("textbox", { name: "任务内容 1", exact: true })
    .fill("来自页签 B 的任务");
  await pageB.keyboard.press("ControlOrMeta+Enter");

  await expect(pageA.getByText("来自页签 B 的任务")).toBeVisible({
    timeout: 8000,
  });
  await expect(pageA.getByText("来自页签 A 的任务")).toBeVisible();
  await expect(pageB.getByText("来自页签 A 的任务")).toBeVisible({
    timeout: 8000,
  });
  await expect(pageB.getByText("来自页签 B 的任务")).toBeVisible();
  await expect(
    pageB.getByRole("dialog", { name: "画布冲突对比与解决" }),
  ).toHaveCount(0);
});

test("two tabs modifying the same card line save recovery and open ConflictResolver without silent overwrite", async ({
  context,
}) => {
  const pageA = await context.newPage();
  const pageB = await context.newPage();

  await pageA.goto("/");
  await pageA.evaluate(async () => {
    // @ts-expect-error Vite serves source modules in test browser
    const mod = await import("/src/storage.ts");
    const blob = new File(["same line v0"], "doc.txt", { type: "text/plain" });
    await mod.saveBoard({
      version: 1,
      id: "root",
      view: { x: 0, y: 0, z: 1 },
      cards: [
        {
          id: "conflict-doc",
          kind: "file",
          title: "doc.txt",
          x: 80,
          y: 80,
          width: 260,
          height: 140,
          text: "",
          blob,
          mime: "text/plain",
          editableFile: true,
          color: "#ffffff",
          updatedAt: 1000,
        },
      ],
      groups: [],
    });
  });
  await pageA.reload();
  await pageB.goto("/");

  await expect(pageA.getByText("same line v0")).toBeVisible();
  await expect(pageB.getByText("same line v0")).toBeVisible();

  // Stage edits in both tabs on the exact same line concurrently
  await pageA.locator('[data-card-id="conflict-doc"]').dblclick();
  await pageA
    .locator('[data-card-id="conflict-doc"] textarea.inline-file-textarea')
    .fill("edited in tab A");

  await pageB.locator('[data-card-id="conflict-doc"]').dblclick();
  await pageB
    .locator('[data-card-id="conflict-doc"] textarea.inline-file-textarea')
    .fill("edited in tab B");

  // Commit both within the same autosave window so both tabs race against the same base version
  await Promise.all([
    pageA
      .locator(".card-toolbar.file-edit-toolbar")
      .getByRole("button", { name: "完成编辑", exact: true })
      .click(),
    pageB
      .locator(".card-toolbar.file-edit-toolbar")
      .getByRole("button", { name: "完成编辑", exact: true })
      .click(),
  ]);

  // Whichever tab detects the race first opens ConflictResolver; resolve cleanly
  const resolverA = pageA.getByRole("dialog", { name: "画布冲突对比与解决" });
  const resolverB = pageB.getByRole("dialog", { name: "画布冲突对比与解决" });
  await expect
    .poll(
      async () => (await resolverA.isVisible()) || (await resolverB.isVisible()),
      { timeout: 8000 },
    )
    .toBe(true);
  const activePage = (await resolverB.isVisible()) ? pageB : pageA;
  const activeResolver = activePage.getByRole("dialog", {
    name: "画布冲突对比与解决",
  });

  await activeResolver.getByRole("button", { name: "全部采用本地", exact: true }).click();
  await activeResolver
    .getByRole("button", { name: "应用解决结果并同步", exact: true })
    .click();

  await expect(activeResolver).toHaveCount(0);
  const recoveryCount = await activePage.evaluate(async () => {
    // @ts-expect-error Vite serves source modules in test browser
    const mod = await import("/src/storage.ts");
    const list = await mod.listRecoverySnapshots();
    return list.length;
  });
  expect(recoveryCount).toBeGreaterThanOrEqual(1);
});

test("target server list defaults only to Official and supports full add, edit, duplicate rejection, and delete CRUD", async ({
  page,
}) => {
  await page.route("https://**", (r) =>
    r.fulfill({ json: { data: { user: null } } }),
  );
  await page.goto("/");
  await openSettings(page);
  await page.getByRole("button", { name: "云同步与分享", exact: true }).click();
  const menu = page.getByRole("menu", { name: "同步服务器", exact: true });

  await expect(
    menu.getByRole("menuitem", { name: "Official", exact: true }),
  ).toBeVisible();
  await expect(
    menu.getByRole("menuitem", { name: "Yua Cloud", exact: true }),
  ).toHaveCount(0);
  await expect(
    menu.getByRole("menuitem", { name: "当前站点", exact: true }),
  ).toHaveCount(0);
  await expect(
    menu.getByRole("button", { name: "删除服务器：Official" }),
  ).toHaveCount(0);
  await expect(
    menu.getByRole("button", { name: "编辑服务器：Official" }),
  ).toHaveCount(0);

  // Create first custom server
  await menu.getByRole("menuitem", { name: "新增服务器" }).click();
  const addDialog = page.getByRole("dialog", { name: "新增服务器" });
  await addDialog.getByLabel("服务器地址").fill("https://team-a.example");
  await addDialog.getByLabel("服务器名称").fill("Team Server A");
  await addDialog.getByRole("button", { name: "确认", exact: true }).click();
  await page.getByRole("button", { name: "关闭云同步" }).click();

  // Duplicate origin must be rejected when adding
  await openSettings(page);
  await page.getByRole("button", { name: "云同步与分享", exact: true }).click();
  await menu.getByRole("menuitem", { name: "新增服务器" }).click();
  await addDialog.getByLabel("服务器地址").fill("https://team-a.example");
  await addDialog.getByLabel("服务器名称").fill("Duplicate A");
  await addDialog.getByRole("button", { name: "确认", exact: true }).click();
  await expect(addDialog.getByRole("alert")).toHaveText("服务器已存在");
  await addDialog.getByRole("button", { name: "关闭" }).click();

  // Edit custom server name and origin
  await openSettings(page);
  await page.getByRole("button", { name: "云同步与分享", exact: true }).click();
  await menu.getByRole("button", { name: "编辑服务器：Team Server A" }).click();
  const editDialog = page.getByRole("dialog", { name: "编辑服务器" });
  await expect(editDialog.getByLabel("服务器名称")).toHaveValue("Team Server A");
  await editDialog.getByLabel("服务器名称").fill("Team Server B");
  await editDialog.getByLabel("服务器地址").fill("https://team-b.example");
  await editDialog.getByRole("button", { name: "确认", exact: true }).click();

  await page.reload();
  await openSettings(page);
  await page.getByRole("button", { name: "云同步与分享", exact: true }).click();
  await expect(
    menu.getByRole("menuitem", { name: "Team Server B", exact: true }),
  ).toBeVisible();
  await expect(
    menu.getByRole("menuitem", { name: "Team Server A", exact: true }),
  ).toHaveCount(0);

  // Delete custom server via confirmation dialog
  await menu.getByRole("button", { name: "删除服务器：Team Server B" }).click();
  const confirmDel = page.getByRole("alertdialog", { name: "确认删除服务器？" });
  await confirmDel.getByRole("button", { name: "确认删除", exact: true }).click();

  await openSettings(page);
  await page.getByRole("button", { name: "云同步与分享", exact: true }).click();
  await expect(
    menu.getByRole("menuitem", { name: "Team Server B", exact: true }),
  ).toHaveCount(0);
  await expect(
    menu.getByRole("menuitem", { name: "Official", exact: true }),
  ).toBeVisible();
});
