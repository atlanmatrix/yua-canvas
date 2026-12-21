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

    // Defaults to large document size (918x681)
    const initialSize = await meetingCard.evaluate((el) => {
      const s = getComputedStyle(el);
      return { width: parseFloat(s.width), height: parseFloat(s.height) };
    });
    expect(initialSize.width).toBe(918);
    expect(initialSize.height).toBe(681);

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

    // Finish editing & fit view so the 918px-wide meeting card + attached TODOs are clickable
    await toolbar.getByRole("button", { name: "完成编辑", exact: true }).click();
    await expect(meetingCard).not.toHaveClass(/\bcanvas-editing\b/);
    await page.getByRole("button", { name: "适应所有内容" }).click();

    // Verify context menu shows 显示模式：大 checked
    await meetingCard.click({ button: "right", position: { x: 20, y: 12 } });
    await expect(
      page.getByRole("menuitemradio", { name: "显示模式：大", exact: true }),
    ).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");

    // Drag meeting card: attached TODO cards follow movement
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

  test("Meeting minutes supports @ person selector in WYSIWYG and Source modes", async ({
    page,
  }) => {
    await ready(page);

    // Seed two contacts
    await openSettings(page);
    await page.getByRole("button", { name: "个人中心", exact: true }).click();
    const pc = page.getByRole("dialog", { name: "个人中心", exact: true });

    await pc.getByRole("button", { name: "新增联系人", exact: true }).click();
    await pc.getByLabel("姓名", { exact: true }).fill("张三");
    await pc.getByLabel("组织", { exact: true }).fill("平台组");
    await pc.getByRole("button", { name: "保存", exact: true }).click();

    await pc.getByRole("button", { name: "新增联系人", exact: true }).click();
    await pc.getByLabel("姓名", { exact: true }).fill("李四");
    await pc.getByLabel("英文名", { exact: true }).fill("Li Si");
    await pc.getByLabel("组织", { exact: true }).fill("产品部");
    await pc.getByRole("button", { name: "保存", exact: true }).click();

    await pc.getByRole("button", { name: "关闭", exact: true }).click();

    // Create a meeting minutes card
    await page.locator(".canvas").click({ button: "right", position: { x: 120, y: 120 } });
    await page.getByRole("menuitem", { name: "新建", exact: true }).hover();
    await page
      .getByRole("menu", { name: "新建组件", exact: true })
      .getByRole("menuitem", { name: "会议纪要", exact: true })
      .click();

    const meetingCard = page.locator(".card-file.canvas-editing").first();
    const toolbar = meetingCard.locator(".card-toolbar.file-edit-toolbar");

    // Pick 李四 as attendee so they should be prioritized in @ picker
    await toolbar.getByRole("button", { name: "参会人员", exact: true }).click();
    const attDialog = page.getByRole("dialog", { name: "参会人员", exact: true });
    await attDialog.getByRole("button", { name: /李四/ }).click();
    await attDialog.getByRole("button", { name: "关闭", exact: true }).click();

    // --- WYSIWYG mode ---
    const wysiwyg = meetingCard.getByRole("textbox", {
      name: "所见即所得编辑器",
      exact: true,
    });
    await wysiwyg.locator("h2").first().click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("由@");

    const mentionMenu = page.getByRole("listbox", { name: "选择人员", exact: true });
    await expect(mentionMenu).toBeVisible();
    const options = mentionMenu.getByRole("option");
    // Attendee 李四 appears first with 参会 badge
    await expect(options.first()).toContainText("李四");
    await expect(options.first()).toContainText("参会");
    await expect(options.nth(1)).toContainText("张三");

    // Escape closes mention menu WITHOUT closing the editor
    await page.keyboard.press("Escape");
    await expect(mentionMenu).toHaveCount(0);
    await expect(meetingCard).toHaveClass(/\bcanvas-editing\b/);

    // Typing query filters and Enter inserts @张三
    await page.keyboard.press("Backspace");
    await page.keyboard.type("@张");
    await expect(mentionMenu).toBeVisible();
    await expect(options.first()).toContainText("张三");
    await page.keyboard.press("Enter");
    await expect(mentionMenu).toHaveCount(0);
    await expect(wysiwyg).toContainText("由@张三 ");

    // Email address should NOT trigger mention menu
    await page.keyboard.type("联系 alice@example.com");
    await expect(mentionMenu).toHaveCount(0);

    // Quick-add a new contact via WYSIWYG @
    await page.keyboard.type(" @陈七");
    await expect(mentionMenu).toBeVisible();
    await expect(options.first()).toContainText("添加并提及「陈七」");
    await options.first().click();
    await expect(mentionMenu).toHaveCount(0);
    await expect(wysiwyg).toContainText("@陈七 ");

    // --- Source mode ---
    await page.keyboard.press("ControlOrMeta+/");
    const sourceBox = meetingCard.getByRole("textbox", {
      name: "文件内容",
      exact: true,
    });
    await expect(sourceBox).toBeVisible();
    await sourceBox.evaluate((el: HTMLTextAreaElement) => {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
    await page.keyboard.press("Enter");
    await page.keyboard.type("跟进 @");
    await expect(mentionMenu).toBeVisible();
    await expect(mentionMenu.getByRole("option").first()).toContainText("李四");
    await page.keyboard.type("李");
    await page.keyboard.press("Enter");
    await expect(mentionMenu).toHaveCount(0);
    await expect(sourceBox).toHaveValue(/跟进 @李四 /);

    // Escape in Source mode closes menu without closing editor
    await page.keyboard.type("@");
    await expect(mentionMenu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(mentionMenu).toHaveCount(0);
    await expect(meetingCard).toHaveClass(/\bcanvas-editing\b/);

    await toolbar.getByRole("button", { name: "完成编辑", exact: true }).click();
    await saved(page);

    // Confirm quick-added 陈七 was saved to Personal Center contacts
    await openSettings(page);
    await page.getByRole("button", { name: "个人中心", exact: true }).click();
    const pcAfter = page.getByRole("dialog", { name: "个人中心", exact: true });
    await expect(pcAfter).toContainText("陈七");
  });

  test("Converts bidirectionally between plain Markdown and Meeting Minutes", async ({
    page,
  }) => {
    await ready(page);

    // Paste plain Markdown card (medium size by default)
    const mdSource = [
      "# 季度规划讨论",
      "",
      "> 参会人员：王五、赵六",
      "",
      "## 议题",
      "",
      "- [ ] 输出路线图",
      "",
    ].join("\n");
    await page.evaluate((source) => {
      const data = new DataTransfer();
      data.setData("text/plain", source);
      window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data }));
    }, mdSource);

    const card = page.locator(".card-file").first();
    await expect(card).toBeVisible();
    const cardId = await card.getAttribute("data-card-id");
    expect(cardId).toBeTruthy();

    // Rename to .md via inline editor so it is a Markdown file
    await card.dblclick();
    const toolbar = card.locator(".card-toolbar.file-edit-toolbar");
    await toolbar.getByRole("button", { name: "文件名", exact: true }).click();
    const nameInput = toolbar.getByRole("textbox", { name: "文件名", exact: true });
    await nameInput.fill("规划");
    await nameInput.press("Enter");
    await toolbar.getByRole("combobox", { name: "文件类型" }).click();
    await page.getByRole("option", { name: "markdown (.md)", exact: true }).click();
    await toolbar.getByRole("button", { name: "完成编辑", exact: true }).click();
    await expect(card).not.toHaveClass(/\bcanvas-editing\b/);

    // Verify it starts as medium size (not 918px)
    const sizeBefore = await card.evaluate((el) => ({
      width: parseFloat(getComputedStyle(el).width),
    }));
    expect(sizeBefore.width).toBeLessThan(600);

    // 1. Convert MD -> Meeting Minutes via context menu
    await page.getByRole("button", { name: "适应所有内容" }).click();
    await card.click({ button: "right", position: { x: 20, y: 12 } });
    await page.getByRole("menuitem", { name: "转为会议纪要", exact: true }).click();
    await expect(page.getByTestId("canvas-toast")).toContainText("已转为会议纪要");

    // Upgrades medium -> large (918x681) and preserves content
    const sizeAfter = await card.evaluate((el) => {
      const s = getComputedStyle(el);
      return { width: parseFloat(s.width), height: parseFloat(s.height) };
    });
    expect(sizeAfter.width).toBe(918);
    expect(sizeAfter.height).toBe(681);

    // Open to verify meeting controls, extracted attendees in @ menu, and TODO generation
    await card.dblclick();
    await expect(toolbar.locator(".meeting-md-badge")).toHaveText(".md");
    await toolbar.getByRole("button", { name: "生成 TODO", exact: true }).click();
    await expect(page.locator(".card-todo")).toHaveCount(1);
    await expect(page.locator(".card-todo")).toContainText("输出路线图");

    const wysiwyg = card.getByRole("textbox", {
      name: "所见即所得编辑器",
      exact: true,
    });
    await wysiwyg.locator("h2").first().click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("@");
    const mentionMenu = page.getByRole("listbox", { name: "选择人员", exact: true });
    await expect(mentionMenu).toBeVisible();
    await expect(mentionMenu).toContainText("王五");
    await expect(mentionMenu).toContainText("赵六");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Backspace");

    // 2. Convert Meeting Minutes -> MD via editor toolbar
    await toolbar.getByRole("button", { name: "转为 Markdown 文档", exact: true }).click();
    await expect(page.getByTestId("canvas-toast")).toContainText("已转为 Markdown 文档");
    await expect(toolbar.locator(".meeting-md-badge")).toHaveCount(0);
    await expect(toolbar.getByRole("combobox", { name: "文件类型" })).toBeVisible();
    // Previously generated TODO stays on canvas (detached)
    await expect(page.locator(".card-todo")).toHaveCount(1);

    // @ mention picker should no longer appear for plain MD
    await page.keyboard.type("@");
    await expect(mentionMenu).toHaveCount(0);
    await page.keyboard.press("Backspace");

    // 3. Convert MD -> Meeting Minutes via editor toolbar & immediately finish without typing
    await toolbar.getByRole("button", { name: "转为会议纪要", exact: true }).click();
    await expect(toolbar.locator(".meeting-md-badge")).toHaveText(".md");
    await toolbar.getByRole("button", { name: "完成编辑", exact: true }).click();
    await saved(page);

    // Verify conversion persisted across reload
    await page.reload();
    await saved(page);
    const reloadedCard = page.locator(`.card-file[data-card-id="${cardId}"]`);
    await expect(reloadedCard).toBeVisible();
    await expect(reloadedCard.locator(".card-meeting-todo")).toBeVisible();

    // Schedule should contain the linked meeting item with extracted topic and attendees
    await page.getByTestId("schedule-entry").click();
    const schItem = page.locator(".schedule-page .schedule-item", {
      hasText: "季度规划讨论",
    });
    await expect(schItem).toBeVisible();
    await schItem.getByRole("button", { name: "查看详情", exact: true }).click();
    await expect(
      page.getByRole("dialog", { name: "详情内容", exact: true }),
    ).toContainText("王五、赵六");
    await page.getByRole("button", { name: "关闭日程", exact: true }).click();

    // 4. Convert Meeting Minutes -> MD via context menu and confirm schedule item removed
    await page.getByRole("button", { name: "适应所有内容" }).click();
    await reloadedCard.click({ button: "right", position: { x: 20, y: 12 } });
    await page
      .getByRole("menuitem", { name: "转为 Markdown 文档", exact: true })
      .click();
    await expect(page.getByTestId("canvas-toast")).toContainText("已转为 Markdown 文档");
    await expect(reloadedCard.locator(".card-meeting-todo")).toHaveCount(0);
    await saved(page);

    await page.getByTestId("schedule-entry").click();
    await expect(
      page.locator(".schedule-page .schedule-item", { hasText: "季度规划讨论" }),
    ).toHaveCount(0);
  });
});
