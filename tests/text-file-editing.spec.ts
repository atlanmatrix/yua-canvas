import { test, expect, type Page } from "@playwright/test";
const saved = (page: Page) =>
  expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
async function download(page: Page) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "下载原文件", exact: true }).click();
  const file = await pending,
    stream = await file.createReadStream(),
    chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(chunk);
  return { name: file.suggestedFilename(), bytes: Buffer.concat(chunks) };
}
const formats = [
  { name: "utf8", encode: (s: string) => Buffer.from(s, "utf8") },
  {
    name: "utf8-bom",
    encode: (s: string) =>
      Buffer.concat([Buffer.from([239, 187, 191]), Buffer.from(s, "utf8")]),
  },
  {
    name: "utf16-le",
    encode: (s: string) =>
      Buffer.concat([Buffer.from([255, 254]), Buffer.from(s, "utf16le")]),
  },
  {
    name: "utf16-be",
    encode: (s: string) =>
      Buffer.concat([
        Buffer.from([254, 255]),
        Buffer.from(s, "utf16le").swap16(),
      ]),
  },
];

test("changing file types synchronizes extensions, draft and saved highlighting, bytes, undo and reload", async ({
  page,
}) => {
  await page.goto("/");
  await saved(page);
  const original = Buffer.concat([
    Buffer.from([239, 187, 191]),
    Buffer.from("const value = 42;\r\n// second line\n"),
  ]);
  await page.getByTestId("files").setInputFiles({
    name: "sample.txt",
    mimeType: "text/plain",
    buffer: original,
  });
  const card = page.getByTestId("card");
  await card.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await card.dblclick();
  const toolbar = card.locator(".card-toolbar.file-edit-toolbar");
  await expect(toolbar).toBeVisible();
  const filename = toolbar.getByRole("button", { name: "文件名", exact: true });
  await toolbar.getByRole("combobox", { name: "文件类型", exact: true }).click();
  await page
    .getByRole("option", { name: "javascript (.js)", exact: true })
    .click();
  await expect(filename).toHaveText("sample.js");
  await toolbar.getByRole("button", { name: "预览文件", exact: true }).click();
  const preview = card.locator('[data-code-language="javascript"]');
  await expect(preview).toHaveAttribute("data-code-state", "ready", {
    timeout: 10000,
  });
  await expect(preview.locator(".hljs-keyword")).toHaveText("const");
  await toolbar.getByRole("button", { name: "完成编辑", exact: true }).click();
  await saved(page);
  await card.hover();
  const pendingHoverDl = page.waitForEvent("download");
  await card.getByRole("button", { name: /下载/ }).click();
  expect((await pendingHoverDl).suggestedFilename()).toBe("sample.js");
  await expect(card.locator('[data-code-language="javascript"]')).toHaveAttribute(
    "data-code-state",
    "ready",
  );
  await page.keyboard.press("ControlOrMeta+z");
  await expect(card.locator(".attachment-title")).toHaveText("sample.txt");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await saved(page);
  await page.reload();
  await expect(card.locator(".attachment-title")).toHaveText("sample.js");
  await expect(card.locator('[data-code-language="javascript"]')).toHaveAttribute(
    "data-code-state",
    "ready",
  );
  await card.dblclick();
  const downloaded = await download(page);
  expect(downloaded.name).toBe("sample.js");
  expect(downloaded.bytes).toEqual(original);
});

test("file type and filename choose Markdown, Mermaid and code renderers before and after saving", async ({
  page,
}) => {
  await page.goto("/");
  await saved(page);
  await page.getByTestId("files").setInputFiles({
    name: "draft.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("# 文档标题\n\n正文"),
  });
  const card = page.getByTestId("card");
  await card.dblclick();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const toolbar = card.locator(".card-toolbar.file-edit-toolbar");
  const filename = toolbar.getByRole("button", { name: "文件名", exact: true });
  await toolbar.getByRole("combobox", { name: "文件类型", exact: true }).click();
  await page
    .getByRole("option", { name: "markdown (.md)", exact: true })
    .click();
  await expect(card.getByRole("heading", { name: "文档标题" })).toBeVisible();
  await toolbar.getByRole("button", { name: "完成编辑", exact: true }).click();
  await saved(page);

  await card.dblclick();
  await toolbar.getByRole("button", { name: "编辑文件", exact: true }).click();
  const input = page.getByRole("textbox", { name: "文件内容" });
  await input.fill("def greet():\n    return 42\n");
  await filename.click();
  const nameInput = toolbar.getByRole("textbox", { name: "文件名", exact: true });
  await expect(nameInput).toHaveValue("draft");
  await nameInput.press("Enter");
  await toolbar.getByRole("combobox", { name: "文件类型", exact: true }).click();
  await page.getByRole("option", { name: "python (.py)", exact: true }).click();
  await expect(
    toolbar.getByRole("combobox", { name: "文件类型", exact: true }),
  ).toContainText(".py");
  await expect(filename).toHaveText("draft.py");
  await toolbar.getByRole("button", { name: "预览文件", exact: true }).click();
  await expect(card.locator('[data-code-language="python"]')).toHaveAttribute(
    "data-code-state",
    "ready",
  );
  await expect(card.locator(".hljs-keyword").first()).toHaveText("def");
  await toolbar.getByRole("button", { name: "完成编辑", exact: true }).click();
  await saved(page);

  await card.dblclick();
  await toolbar.getByRole("button", { name: "编辑文件", exact: true }).click();
  await input.fill("flowchart LR\n  A[开始] --> B[完成]");
  await toolbar.getByRole("combobox", { name: "文件类型", exact: true }).click();
  await page
    .getByRole("option", { name: "mermaid (.mmd)", exact: true })
    .click();
  await expect(filename).toHaveText("draft.mmd");
  await toolbar.getByRole("button", { name: "预览文件", exact: true }).click();
  await expect(
    card.locator('.markdown-diagram[data-diagram-state="ready"] svg'),
  ).toHaveCount(1, { timeout: 20000 });
  await toolbar.getByRole("button", { name: "完成编辑", exact: true }).click();
  await saved(page);
  await expect(
    page.locator(
      '.card-file .markdown-diagram[data-diagram-state="ready"] svg',
    ),
  ).toHaveCount(1, { timeout: 20000 });
});

for (const format of formats)
  test(`${format.name} text files edit inline on canvas, preserve filename, BOM and CRLF, and undo without changing original bytes`, async ({
    page,
  }) => {
    await page.goto("/");
    await saved(page);
    const filename = `原始配置-${format.name}.env`,
      original = format.encode("原始文件\r\n第二行 😀\r\n");
    await page.getByTestId("files").setInputFiles({
      name: filename,
      mimeType: "application/octet-stream",
      buffer: original,
    });
    const card = page.getByTestId("card");
    await card.dblclick();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const toolbar = card.locator(".card-toolbar.file-edit-toolbar");
    await expect(toolbar).toBeVisible();
    const initial = await download(page);
    expect(initial.name).toBe(filename);
    expect(initial.bytes).toEqual(original);
    const input = page.getByRole("textbox", { name: "文件内容" });
    await expect(input).toHaveValue("原始文件\n第二行 😀\n");
    await input.fill("修改后的文件\n新的一行 😀\n");
    await page.keyboard.press("ControlOrMeta+Enter");
    await saved(page);
    await expect(card.locator(".file-content-thumbnail")).toContainText(
      "修改后的文件",
    );
    await card.dblclick();
    const edited = await download(page);
    expect(edited.name).toBe(filename);
    expect(edited.bytes).toEqual(
      format.encode("修改后的文件\r\n新的一行 😀\r\n"),
    );
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+z");
    await saved(page);
    await card.dblclick();
    expect((await download(page)).bytes).toEqual(original);
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await saved(page);
    await page.reload();
    await card.dblclick();
    expect((await download(page)).bytes).toEqual(edited.bytes);
  });

test("Markdown keeps rendered preview, previews unsaved edits, cancels without saving and permits saving empty content", async ({
  page,
}) => {
  await page.goto("/");
  await saved(page);
  const original = Buffer.from("# 原始标题\n\n原始正文\n");
  await page.getByTestId("files").setInputFiles({
    name: "文档.md",
    mimeType: "text/markdown",
    buffer: original,
  });
  const card = page.getByTestId("card");
  await card.dblclick();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const wysiwyg = card.getByRole("textbox", {
    name: "所见即所得编辑器",
    exact: true,
  });
  await expect(wysiwyg).toBeVisible();
  await page.keyboard.press("ControlOrMeta+/");
  await page
    .getByRole("textbox", { name: "文件内容" })
    .fill("# 修改标题\n\n**加粗正文**\n");
  await page.keyboard.press("ControlOrMeta+/");
  await expect(card.getByRole("heading", { name: "修改标题" })).toBeVisible();
  await expect(card.locator(".md-wysiwyg-editor strong")).toHaveText(
    "加粗正文",
  );
  await page.keyboard.press("Escape");
  await expect(card.getByRole("heading", { name: "原始标题" })).toBeVisible();

  await card.dblclick();
  await page.keyboard.press("ControlOrMeta+/");
  await page.getByRole("textbox", { name: "文件内容" }).fill("");
  await page.keyboard.press("ControlOrMeta+Enter");
  await saved(page);
  await card.dblclick();
  expect((await download(page)).bytes).toHaveLength(0);
});

test("text file editing loads the complete attachment beyond the 1 MB preview limit and saves its full tail", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto("/");
  await saved(page);
  const original = "x".repeat(1024 * 1024 + 200) + "TAIL";
  await page.getByTestId("files").setInputFiles({
    name: "large.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(original),
  });
  const card = page.getByTestId("card");
  await card.dblclick();
  const input = page.getByRole("textbox", { name: "文件内容" });
  expect(
    await input.evaluate((el: HTMLTextAreaElement) => el.value.length),
  ).toBe(original.length);
  await input.fill(original + "\n完整结尾");
  await page.keyboard.press("ControlOrMeta+Enter");
  await saved(page);
  await card.dblclick();
  expect((await download(page)).bytes.toString()).toBe(original + "\n完整结尾");
});
