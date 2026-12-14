import { test, expect, type Page } from "@playwright/test";

const ready = async (page: Page) => {
  await page.goto("/");
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
};

const saved = (page: Page) =>
  expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();

test.describe("Markdown - [ ] task lists and WYSIWYG mode", () => {
  test("renders - [ ] / - [x] task lists cleanly and toggles directly on canvas and in preview", async ({
    page,
  }) => {
    await ready(page);

    const sample = [
      "# 待办清单",
      "",
      "- [ ] 未完成任务",
      "- [x] 已完成任务",
      "- [ ]",
      "- [x] 父任务",
      "  - [ ] 子任务",
      "",
    ].join("\n");

    await page.getByTestId("files").setInputFiles({
      name: "tasks.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(sample, "utf8"),
    });

    const card = page.getByTestId("card").first();
    const preview = card.locator(".markdown-file-preview .markdown");
    await expect(preview).toBeVisible();

    const taskLists = preview.locator("ul.contains-task-list");
    await expect(taskLists.first()).toHaveCSS("list-style-type", "none");

    const checkboxes = preview.locator('input[type="checkbox"]');
    await expect(checkboxes).toHaveCount(5);

    // Regression guard: ensure checkbox renders at 16x16 instead of collapsing via width: auto
    const box = await checkboxes.nth(0).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeCloseTo(16, 1);
    expect(box!.height).toBeCloseTo(16, 1);

    await expect(checkboxes.nth(0)).not.toBeChecked();
    await expect(checkboxes.nth(1)).toBeChecked();
    await expect(checkboxes.nth(2)).not.toBeChecked();
    await expect(checkboxes.nth(3)).toBeChecked();
    await expect(checkboxes.nth(4)).not.toBeChecked();

    // Checked item strikes through its own text without striking through unchecked nested child
    const parentLi = preview.locator("li.task-list-item", {
      hasText: "父任务",
    }).first();
    const parentLabel = parentLi.locator("> .task-list-item-text");
    const childLabel = parentLi.locator("ul.contains-task-list li.task-list-item > .task-list-item-text");
    await expect(parentLabel).toHaveCSS("text-decoration-line", /line-through/);
    await expect(childLabel).not.toHaveCSS("text-decoration-line", /line-through/);

    // Direct click on canvas toggles checkbox without entering edit mode
    await checkboxes.nth(0).click();
    await expect(card).not.toHaveClass(/\bcanvas-editing\b/);
    await expect(checkboxes.nth(0)).toBeChecked();
    await saved(page);

    // Undo / Redo reverts and re-applies checkbox toggle
    await page.locator(".canvas").click({ position: { x: 20, y: 20 } });
    await page.keyboard.press("ControlOrMeta+z");
    await expect(checkboxes.nth(0)).not.toBeChecked();
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(checkboxes.nth(0)).toBeChecked();
    await saved(page);

    // Reload persists direct canvas checkbox toggle
    await page.reload();
    await saved(page);
    await expect(
      page.getByTestId("card").first().locator('.markdown-file-preview input[type="checkbox"]').nth(0),
    ).toBeChecked();

    // Double-click -> Preview mode toggle -> Source reflects exact markdown line change
    await card.dblclick();
    const toolbar = card.locator(".card-toolbar.file-edit-toolbar");
    await toolbar.getByRole("button", { name: "预览文件", exact: true }).click();
    const editorCheckboxes = card.locator('.inline-file-preview input[type="checkbox"]');
    await expect(editorCheckboxes.nth(4)).not.toBeChecked();
    await editorCheckboxes.nth(4).click();
    await expect(editorCheckboxes.nth(4)).toBeChecked();

    await toolbar.getByRole("button", { name: "编辑文件", exact: true }).click();
    const sourceBox = card.getByRole("textbox", { name: "文件内容", exact: true });
    await expect(sourceBox).toHaveValue(/- \[x\] 未完成任务[\s\S]*  - \[x\] 子任务/);
  });

  test("WYSIWYG mode supports live markdown shortcuts, task checkboxes, toolbar formatting, round-trip, undo and reload", async ({
    page,
  }) => {
    await ready(page);

    await page.getByTestId("files").setInputFiles({
      name: "notes.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("", "utf8"),
    });

    const card = page.getByTestId("card").first();
    await card.dblclick();
    const toolbar = card.locator(".card-toolbar.file-edit-toolbar");

    const sourceBtn = toolbar.getByRole("button", { name: "编辑文件", exact: true });
    const wysiwygBtn = toolbar.getByRole("button", { name: "所见即所得", exact: true });
    const previewBtn = toolbar.getByRole("button", { name: "预览文件", exact: true });
    for (const btn of [sourceBtn, wysiwygBtn, previewBtn]) {
      expect((await btn.boundingBox())!.height).toBeCloseTo(28, 1);
    }

    await wysiwygBtn.click();
    await expect(wysiwygBtn).toHaveAttribute("aria-pressed", "true");
    const wysiwyg = card.getByRole("textbox", {
      name: "所见即所得编辑器",
      exact: true,
    });
    await expect(wysiwyg).toBeVisible();
    await expect(wysiwyg).toBeFocused();

    // Heading live conversion
    await wysiwyg.pressSequentially("# 项目计划");
    await expect(wysiwyg.locator("h1")).toHaveText("项目计划");
    await wysiwyg.press("Enter");

    // - [ ] task list live conversion, Enter continuation, and empty Enter exit
    await wysiwyg.pressSequentially("- [ ] 第一项");
    await expect(
      wysiwyg.locator("ul.contains-task-list > li.task-list-item"),
    ).toHaveCount(1);
    await wysiwyg.press("Enter");
    await wysiwyg.pressSequentially("第二项");
    await expect(
      wysiwyg.locator("ul.contains-task-list > li.task-list-item"),
    ).toHaveCount(2);
    await wysiwyg.press("Enter");
    await wysiwyg.press("Enter");

    // Inline markdown shortcuts: **加粗** and ~~删除线~~
    await wysiwyg.pressSequentially("包含 ");
    await wysiwyg.pressSequentially("**加粗**");
    await wysiwyg.pressSequentially(" 和 ");
    await wysiwyg.pressSequentially("~~删除线~~");
    await expect(wysiwyg.locator("strong")).toHaveText("加粗");
    await expect(wysiwyg.locator("del")).toHaveText("删除线");
    await expect(wysiwyg).not.toContainText("**");
    await expect(wysiwyg).not.toContainText("~~");

    // Toggle first WYSIWYG task checkbox directly
    const taskCheckboxes = wysiwyg.locator('li.task-list-item input[type="checkbox"]');
    await taskCheckboxes.first().click();
    await expect(taskCheckboxes.first()).toBeChecked();
    await expect(
      wysiwyg.locator("li.task-list-item").first(),
    ).toHaveAttribute("data-task-checked", "true");

    // Toolbar buttons in WYSIWYG mode (italic, inline code, task list, link bar)
    await wysiwyg.press("Enter");
    await toolbar.getByRole("button", { name: "倾斜", exact: true }).click();
    await expect(
      toolbar.getByRole("button", { name: "倾斜", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await wysiwyg.pressSequentially("斜体段落");
    await expect(wysiwyg.locator("em")).toHaveText("斜体段落");

    // Link insertion via toolbar inline link bar
    await wysiwyg.press("Enter");
    await toolbar.getByRole("button", { name: "插入链接", exact: true }).click();
    const linkInput = card.getByRole("textbox", { name: "链接地址", exact: true });
    await expect(linkInput).toBeFocused();
    await linkInput.fill("https://example.com");
    await linkInput.press("Enter");
    await expect(wysiwyg.locator('a[href="https://example.com"]')).toHaveText("链接文字");

    // Undo / Redo inside WYSIWYG keeps working
    await wysiwyg.press("ControlOrMeta+z");
    await expect(wysiwyg.locator('a[href="https://example.com"]')).toHaveCount(0);
    await wysiwyg.press("ControlOrMeta+Shift+z");
    await expect(wysiwyg.locator('a[href="https://example.com"]')).toHaveCount(1);

    // Switch to Source mode and verify clean Markdown serialization
    await sourceBtn.click();
    const sourceBox = card.getByRole("textbox", { name: "文件内容", exact: true });
    await expect(sourceBox).toBeVisible();
    const serialized = await sourceBox.inputValue();
    expect(serialized).toContain("# 项目计划");
    expect(serialized).toContain("- [x] 第一项");
    expect(serialized).toContain("- [ ] 第二项");
    expect(serialized).toContain("**加粗**");
    expect(serialized).toContain("~~删除线~~");
    expect(serialized).toContain("*斜体段落*");
    expect(serialized).toContain("[链接文字](https://example.com)");

    // GFM table + fenced code block round-trip from source -> WYSIWYG -> source
    const complexDoc = [
      serialized,
      "",
      "| 名称 | 状态 |",
      "| --- | :---: |",
      "| 任务A | 完成 |",
      "",
      "```ts",
      "const count = 42;",
      "```",
    ].join("\n");
    await sourceBox.fill(complexDoc);
    await wysiwygBtn.click();
    await expect(wysiwyg.locator("table th")).toHaveCount(2);
    await expect(wysiwyg.locator("table td").nth(0)).toHaveText("任务A");
    await expect(wysiwyg.locator('pre[data-language="ts"]')).toContainText("const count = 42;");

    await sourceBtn.click();
    const afterRoundTrip = await sourceBox.inputValue();
    expect(afterRoundTrip).toContain("| 名称 | 状态 |");
    expect(afterRoundTrip).toContain("| --- | :---: |");
    expect(afterRoundTrip).toContain("| 任务A | 完成 |");
    expect(afterRoundTrip).toContain("```ts\nconst count = 42;\n```");

    // Persist WYSIWYG preference and content across done + reload
    await wysiwygBtn.click();
    await toolbar.getByRole("button", { name: "完成编辑", exact: true }).click();
    await expect(card).not.toHaveClass(/\bcanvas-editing\b/);
    await saved(page);

    await page.reload();
    await saved(page);
    await card.dblclick();
    await expect(
      card.getByRole("textbox", { name: "所见即所得编辑器", exact: true }),
    ).toBeVisible();
    await expect(
      card.locator("li.task-list-item").first(),
    ).toHaveAttribute("data-task-checked", "true");

    // Switching extension away from markdown while in WYSIWYG exits to source mode cleanly
    await toolbar.getByRole("combobox", { name: "文件类型" }).click();
    await page.getByRole("option", { name: "纯文本 (.txt)", exact: true }).click();
    await expect(
      card.getByRole("textbox", { name: "文件内容", exact: true }),
    ).toBeVisible();
  });
});
