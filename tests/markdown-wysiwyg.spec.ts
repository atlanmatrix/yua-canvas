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

  test("WYSIWYG mode keeps compact list vertical spacing and minimal level-1 indentation", async ({
    page,
  }) => {
    await ready(page);

    const sample = [
      "引言段落",
      "",
      "- 第一项",
      "- 第二项",
      "  - 嵌套子项",
      "",
      "1. 有序一",
      "2. 有序二",
      "",
      "- [ ] 待办一",
      "- [x] 待办二",
      "  - [ ] 子待办",
      "",
    ].join("\n");

    await page.getByTestId("files").setInputFiles({
      name: "list-spacing.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(sample, "utf8"),
    });

    const card = page.getByTestId("card").first();
    await card.dblclick();
    const toolbar = card.locator(".card-toolbar.file-edit-toolbar");
    await toolbar.getByRole("button", { name: "所见即所得", exact: true }).click();

    const wysiwyg = card.getByRole("textbox", {
      name: "所见即所得编辑器",
      exact: true,
    });
    await expect(wysiwyg).toBeVisible();

    const metrics = await wysiwyg.evaluate((el) => {
      const introP = el.querySelector<HTMLElement>(":scope > p");
      const bulletUl = el.querySelector<HTMLElement>(":scope > ul:not(.contains-task-list)");
      const orderedOl = el.querySelector<HTMLElement>(":scope > ol");
      const taskUl = el.querySelector<HTMLElement>(":scope > ul.contains-task-list");
      const nestedTaskUl = taskUl?.querySelector<HTMLElement>(
        "li.task-list-item ul.contains-task-list",
      );

      const bulletLis = bulletUl
        ? Array.from(bulletUl.querySelectorAll<HTMLElement>(":scope > li"))
        : [];
      const orderedLis = orderedOl
        ? Array.from(orderedOl.querySelectorAll<HTMLElement>(":scope > li"))
        : [];
      const taskLis = taskUl
        ? Array.from(taskUl.querySelectorAll<HTMLElement>(":scope > li.task-list-item"))
        : [];

      const bulletP0 = bulletLis[0]?.querySelector<HTMLElement>(":scope > p");
      const bulletP1 = bulletLis[1]?.querySelector<HTMLElement>(":scope > p");
      const orderedP0 = orderedLis[0]?.querySelector<HTMLElement>(":scope > p");
      const orderedP1 = orderedLis[1]?.querySelector<HTMLElement>(":scope > p");
      const taskP0 = taskLis[0]?.querySelector<HTMLElement>(".md-wysiwyg-task-content > p");
      const taskP1 = taskLis[1]?.querySelector<HTMLElement>(".md-wysiwyg-task-content > p");
      const childTaskP = nestedTaskUl?.querySelector<HTMLElement>(
        ".md-wysiwyg-task-content > p",
      );

      const box = (node: HTMLElement | null | undefined) =>
        node ? node.getBoundingClientRect() : null;
      const cs = (node: HTMLElement | null | undefined) =>
        node ? getComputedStyle(node) : null;

      return {
        bulletPaddingLeft: parseFloat(cs(bulletUl)?.paddingLeft || "999"),
        orderedPaddingLeft: parseFloat(cs(orderedOl)?.paddingLeft || "999"),
        taskPaddingLeft: parseFloat(cs(taskUl)?.paddingLeft || "999"),
        nestedTaskPaddingLeft: parseFloat(cs(nestedTaskUl)?.paddingLeft || "999"),
        bulletPMarginTop: cs(bulletP0)?.marginTop,
        bulletPMarginBottom: cs(bulletP0)?.marginBottom,
        taskPMarginTop: cs(taskP0)?.marginTop,
        taskPMarginBottom: cs(taskP0)?.marginBottom,
        bulletStepY: (box(bulletP1)?.y ?? 0) - (box(bulletP0)?.y ?? 0),
        orderedStepY: (box(orderedP1)?.y ?? 0) - (box(orderedP0)?.y ?? 0),
        taskStepY: (box(taskP1)?.y ?? 0) - (box(taskP0)?.y ?? 0),
        bulletIndentDx: (box(bulletP0)?.x ?? 0) - (box(introP)?.x ?? 0),
        orderedIndentDx: (box(orderedP0)?.x ?? 0) - (box(introP)?.x ?? 0),
        taskIndentDx: (box(taskP0)?.x ?? 0) - (box(introP)?.x ?? 0),
        nestedTaskStepDx: (box(childTaskP)?.x ?? 0) - (box(taskP1)?.x ?? 0),
      };
    });

    expect(metrics.bulletPaddingLeft).toBeLessThanOrEqual(18);
    expect(metrics.orderedPaddingLeft).toBeLessThanOrEqual(22);
    expect(metrics.taskPaddingLeft).toBe(0);
    expect(metrics.nestedTaskPaddingLeft).toBe(0);
    expect(metrics.bulletPMarginTop).toBe("0px");
    expect(metrics.bulletPMarginBottom).toBe("0px");
    expect(metrics.taskPMarginTop).toBe("0px");
    expect(metrics.taskPMarginBottom).toBe("0px");
    expect(metrics.bulletStepY).toBeGreaterThan(14);
    expect(metrics.bulletStepY).toBeLessThan(32);
    expect(metrics.orderedStepY).toBeGreaterThan(14);
    expect(metrics.orderedStepY).toBeLessThan(32);
    expect(metrics.taskStepY).toBeGreaterThan(14);
    expect(metrics.taskStepY).toBeLessThan(32);
    expect(metrics.bulletIndentDx).toBeLessThanOrEqual(18);
    expect(metrics.orderedIndentDx).toBeLessThanOrEqual(22);
    expect(metrics.taskIndentDx).toBeLessThanOrEqual(26);
    expect(metrics.nestedTaskStepDx).toBeGreaterThan(14);
    expect(metrics.nestedTaskStepDx).toBeLessThanOrEqual(26);
  });
});
