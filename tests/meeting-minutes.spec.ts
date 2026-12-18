import { expect, test, type Page } from "@playwright/test";
import { openSettings } from "./settings-helper.mjs";

const saved = (page: Page) =>
  expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();

async function ready(page: Page) {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await saved(page);
}

test.describe("Personal center contacts and meeting minutes workflow", () => {
  test("Personal Center manages Contacts CRUD and persists across reload", async ({
    page,
  }) => {
    await ready(page);

    await openSettings(page);
    await page.getByRole("button", { name: "个人中心", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "个人中心", exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("通讯录");

    // Add first contact
    await dialog.getByRole("button", { name: "新增联系人", exact: true }).click();
    await dialog.getByLabel("姓名", { exact: true }).fill("张三");
    await dialog.getByLabel("英文名", { exact: true }).fill("San Zhang");
    await dialog.getByLabel("组织", { exact: true }).fill("基础架构组");
    await dialog.getByLabel("职位", { exact: true }).fill("Tech Lead");
    await dialog.getByLabel("邮箱", { exact: true }).fill("zhangsan@example.com");
    await dialog.getByLabel("备注", { exact: true }).fill("周会核心成员");
    await dialog.getByRole("button", { name: "保存", exact: true }).click();

    // Add second contact & verify search filter
    await dialog.getByRole("button", { name: "新增联系人", exact: true }).click();
    await dialog.getByLabel("姓名", { exact: true }).fill("王五");
    await dialog.getByLabel("组织", { exact: true }).fill("设计部");
    await dialog.getByRole("button", { name: "保存", exact: true }).click();

    const list = dialog.getByRole("list", { name: "通讯录", exact: true });
    await expect(list.getByRole("listitem")).toHaveCount(2);
    await dialog.getByLabel("搜索联系人", { exact: true }).fill("架构");
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect(list).toContainText("张三");
    await dialog.getByLabel("搜索联系人", { exact: true }).fill("");

    // Edit & delete
    await dialog.getByRole("button", { name: "编辑 张三", exact: true }).click();
    await dialog.getByLabel("职位", { exact: true }).fill("首席架构师");
    await dialog.getByRole("button", { name: "保存", exact: true }).click();
    await expect(list).toContainText("首席架构师");

    await dialog.getByRole("button", { name: "删除 王五", exact: true }).click();
    await expect(list.getByRole("listitem")).toHaveCount(1);

    await dialog.getByRole("button", { name: "关闭", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await saved(page);

    // Persists after reload
    await page.reload();
    await saved(page);
    await openSettings(page);
    await page.getByRole("button", { name: "个人中心", exact: true }).click();
    const afterDialog = page.getByRole("dialog", { name: "个人中心", exact: true });
    await expect(afterDialog).toContainText("张三");
    await expect(afterDialog).toContainText("首席架构师");
    await expect(afterDialog).toContainText("zhangsan@example.com");
  });

  test("Meeting minutes template, locked .md format, topic/attendees sync to schedule & contacts, and multi-group bidirectional TODO sync", async ({
    page,
  }) => {
    await ready(page);

    // Pre-seed one contact in Personal Center
    await openSettings(page);
    await page.getByRole("button", { name: "个人中心", exact: true }).click();
    const pc = page.getByRole("dialog", { name: "个人中心", exact: true });
    await pc.getByRole("button", { name: "新增联系人", exact: true }).click();
    await pc.getByLabel("姓名", { exact: true }).fill("李四");
    await pc.getByLabel("英文名", { exact: true }).fill("Li Si");
    await pc.getByLabel("组织", { exact: true }).fill("产品部");
    await pc.getByLabel("职位", { exact: true }).fill("PM");
    await pc.getByLabel("邮箱", { exact: true }).fill("lisi@example.com");
    await pc.getByRole("button", { name: "保存", exact: true }).click();
    await pc.getByRole("button", { name: "关闭", exact: true }).click();

    // Right-click canvas -> 新建 -> 会议纪要
    await page.locator(".canvas").click({ button: "right", position: { x: 240, y: 200 } });
    await page.getByRole("menuitem", { name: "新建", exact: true }).hover();
    await page
      .getByRole("menu", { name: "新建组件", exact: true })
      .getByRole("menuitem", { name: "会议纪要", exact: true })
      .click();

    const initialEditingCard = page.locator(".card-file.canvas-editing").first();
    await expect(initialEditingCard).toBeVisible();
    const meetingCardId = await initialEditingCard.getAttribute("data-card-id");
    expect(meetingCardId).toBeTruthy();
    const meetingCard = page.locator(`.card-file[data-card-id="${meetingCardId}"]`);
    const toolbar = meetingCard.locator(".card-toolbar.file-edit-toolbar");
    await expect(toolbar.locator(".meeting-md-badge")).toHaveText(".md");
    await expect(toolbar.getByRole("combobox", { name: "文件类型" })).toHaveCount(0);

    // Opens directly in WYSIWYG with default heading + attendees quote + 3 H2 sections
    const wysiwyg = meetingCard.getByRole("textbox", {
      name: "所见即所得编辑器",
      exact: true,
    });
    await expect(wysiwyg).toBeVisible();
    await expect(wysiwyg.locator("h1")).toHaveText("会议纪要");
    await expect(wysiwyg.locator("blockquote")).toContainText("参会人员：");
    await expect(wysiwyg.locator("h2")).toHaveText([
      "会议纪要",
      "总结",
      "后续计划",
    ]);
    await expect(wysiwyg.locator("li.task-list-item")).toHaveCount(1);

    // Topic toolbar button updates H1, filename, and linked Schedule title
    await toolbar.getByRole("button", { name: "会议主题", exact: true }).click();
    const topicDialog = page.getByRole("dialog", { name: "会议主题", exact: true });
    await topicDialog.getByLabel("会议主题", { exact: true }).fill("Q4 发布复盘会");
    await topicDialog.getByRole("button", { name: "应用", exact: true }).click();
    await expect(wysiwyg.locator("h1")).toHaveText("Q4 发布复盘会");
    await expect(
      toolbar.getByRole("button", { name: "文件名", exact: true }),
    ).toHaveText("Q4 发布复盘会.md");

    // Attendees toolbar picks from Contacts AND auto-adds manual attendee to Contacts book
    await toolbar.getByRole("button", { name: "参会人员", exact: true }).click();
    const attDialog = page.getByRole("dialog", { name: "参会人员", exact: true });
    await attDialog.getByRole("button", { name: /李四/ }).click();
    await attDialog
      .getByLabel("添加参会人员", { exact: true })
      .fill("赵六 (Zhao Liu) <zhaoliu@example.com>");
    await attDialog.getByRole("button", { name: "添加", exact: true }).click();
    await expect(wysiwyg.locator("blockquote")).toContainText(
      "李四 (Li Si)、赵六 (Zhao Liu)",
    );
    await attDialog.getByRole("button", { name: "关闭", exact: true }).click();

    // Switch to Source to add two distinct TODO groups under sections and click 生成 TODO
    await page.keyboard.press("ControlOrMeta+/");
    const sourceBox = meetingCard.getByRole("textbox", {
      name: "文件内容",
      exact: true,
    });
    const twoGroupMd = [
      "# Q4 发布复盘会",
      "",
      "> 参会人员：李四 (Li Si)、赵六 (Zhao Liu)",
      "",
      "## 会议纪要",
      "",
      "- [ ] 确认灰度名单",
      "",
      "## 总结",
      "",
      "- 核心指标稳定",
      "",
      "## 后续计划",
      "",
      "- [ ] 对齐上线窗口",
      "- [ ] 发送复盘邮件",
      "",
    ].join("\n");
    await sourceBox.fill(twoGroupMd);
    await page.keyboard.press("ControlOrMeta+/");

    await toolbar.getByRole("button", { name: "生成 TODO", exact: true }).click();
    await expect(page.getByTestId("canvas-toast")).toContainText("已生成 2 组待办事项");
    await expect(page.locator(".card-todo")).toHaveCount(2);

    const firstTodo = page.locator(".card-todo", { hasText: "会议纪要" }).first();
    const secondTodo = page.locator(".card-todo", { hasText: "后续计划" }).first();
    await expect(firstTodo).toContainText("确认灰度名单");
    await expect(secondTodo).toContainText("对齐上线窗口");
    await expect(secondTodo).toContainText("发送复盘邮件");

    // Finish editing & drag meeting card: attached TODO cards follow movement
    await toolbar.getByRole("button", { name: "完成编辑", exact: true }).click();
    await expect(meetingCard).not.toHaveClass(/\bcanvas-editing\b/);

    const mBoxBefore = (await meetingCard.boundingBox())!;
    const tBoxBefore = (await firstTodo.boundingBox())!;
    await page.mouse.move(mBoxBefore.x + 20, mBoxBefore.y + 12);
    await page.mouse.down();
    await page.mouse.move(mBoxBefore.x + 100, mBoxBefore.y + 72, { steps: 6 });
    await page.mouse.up();
    const mBoxAfter = (await meetingCard.boundingBox())!;
    const tBoxAfter = (await firstTodo.boundingBox())!;
    expect(mBoxAfter.x - mBoxBefore.x).toBeGreaterThan(60);
    expect(tBoxAfter.x - tBoxBefore.x).toBeGreaterThan(60);
    expect(tBoxAfter.y - tBoxBefore.y).toBeGreaterThan(40);

    // Bidirectional sync 1: check box in TODO card -> updates parent markdown
    await firstTodo
      .locator('input[type="checkbox"][aria-label="确认灰度名单"]')
      .check();
    await meetingCard.dblclick();
    await page.keyboard.press("ControlOrMeta+/");
    await expect(
      meetingCard.getByRole("textbox", { name: "文件内容", exact: true }),
    ).toHaveValue(/- \[x\] 确认灰度名单/);

    // Bidirectional sync 2: toggle box in Markdown -> updates attached TODO card
    await page.keyboard.press("ControlOrMeta+/");
    await toolbar.getByRole("button", { name: "完成编辑", exact: true }).click();
    const secondMdCheckbox = meetingCard
      .locator('.markdown-file-preview input[type="checkbox"]')
      .nth(1);
    await secondMdCheckbox.click();
    await expect(
      secondTodo.locator('input[type="checkbox"][aria-label="对齐上线窗口"]'),
    ).toBeChecked();

    await saved(page);

    // Verify manual attendee was synced into Personal Center -> Contacts
    await openSettings(page);
    await page.getByRole("button", { name: "个人中心", exact: true }).click();
    const pcAfter = page.getByRole("dialog", { name: "个人中心", exact: true });
    await expect(pcAfter).toContainText("赵六");
    await expect(pcAfter).toContainText("zhaoliu@example.com");
    await pcAfter.getByRole("button", { name: "关闭", exact: true }).click();

    // Verify Schedule has the auto-created linked meeting item with Topic title and Attendees details
    await page.getByTestId("schedule-entry").click();
    const schedule = page.locator(".schedule-page");
    await expect(schedule).toBeVisible();
    const schItem = schedule.locator(".schedule-item", {
      hasText: "Q4 发布复盘会",
    });
    await expect(schItem).toBeVisible();
    await schItem.getByRole("button", { name: "查看详情", exact: true }).click();
    const detailsBubble = page.getByRole("dialog", {
      name: "详情内容",
      exact: true,
    });
    await expect(detailsBubble).toContainText("李四 (Li Si)");
    await expect(detailsBubble).toContainText("赵六 (Zhao Liu)");
  });
});
