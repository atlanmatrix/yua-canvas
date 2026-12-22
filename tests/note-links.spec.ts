import { expect, test, type Page } from "@playwright/test";

const saved = (page: Page) =>
  expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();

test("pasted URLs and legacy text URL cards resolve into editable .txt files without address pills", async ({
  page,
}) => {
  await page.goto("/");
  await saved(page);

  await page.locator(".canvas").click({ position: { x: 240, y: 180 } });
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData("text/plain", "https://example.com/guide?tab=1#section");
    document
      .querySelector(".canvas")!
      .dispatchEvent(
        new ClipboardEvent("paste", { bubbles: true, clipboardData: dt }),
      );
  });

  const pastedCard = page.locator(".card-file").first();
  await expect(pastedCard).toBeVisible();
  await expect(pastedCard).toHaveAttribute("aria-label", "pasted.txt");
  await expect(pastedCard.locator(".attachment-title")).toHaveCount(0);
  await expect(pastedCard.locator(".file-content-thumbnail")).toHaveText(
    "https://example.com/guide?tab=1#section",
  );
  await expect(page.locator(".note-address")).toHaveCount(0);
  await expect(page.locator(".card-text")).toHaveCount(0);
  await saved(page);

  // Import legacy kind: "text" URL card and verify clean migration to .txt
  await page.getByTestId("import").setInputFiles({
    name: "legacy-url.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        groups: [],
        cards: [
          {
            id: "legacy-url-1",
            kind: "text",
            title: "参考链接",
            text: "https://developer.mozilla.org/zh-CN/",
            x: 120,
            y: 120,
            color: "#ffffff",
          },
        ],
      }),
    ),
  });
  await page.getByRole("button", { name: "确认替换" }).click();

  const migratedCard = page.locator(
    '.card-file[data-card-id="legacy-url-1"]',
  );
  await expect(migratedCard).toBeVisible();
  await expect(migratedCard.locator(".attachment-title")).toHaveText(
    "参考链接.txt",
  );
  await expect(migratedCard.locator(".file-content-thumbnail")).toHaveText(
    "https://developer.mozilla.org/zh-CN/",
  );

  // Single-click only selects; double-click activates inline editing
  await migratedCard.click();
  await expect(migratedCard).toHaveClass(/\bselected\b/);
  await expect(page.getByRole("textbox", { name: "文件内容" })).toHaveCount(0);
  await expect(page.url()).not.toContain("developer.mozilla.org");

  await migratedCard.dblclick();
  const editor = page.getByRole("textbox", { name: "文件内容" });
  await expect(editor).toHaveValue("https://developer.mozilla.org/zh-CN/");
  await editor.fill("https://developer.mozilla.org/en-US/");
  await page.keyboard.press("ControlOrMeta+Enter");
  await saved(page);
  await page.reload();
  await expect(migratedCard.locator(".file-content-thumbnail")).toHaveText(
    "https://developer.mozilla.org/en-US/",
  );
});

test("Markdown files render safe external and anchor links and support inserting links from active toolbar", async ({
  page,
}) => {
  await page.goto("/");
  await saved(page);

  const md = [
    "# 章节锚点",
    "",
    "[官方文档](https://example.com/docs?q=1)",
    "",
    "[跳到锚点](#章节锚点)",
    "",
    "[拦截脚本](javascript:alert(1))",
  ].join("\n");

  await page.getByTestId("files").setInputFiles({
    name: "links.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(md),
  });

  const card = page.locator(".card-file");
  const docsLink = card.locator('a[href="https://example.com/docs?q=1"]');
  await expect(docsLink).toHaveAttribute("target", "_blank");
  await expect(docsLink).toHaveAttribute("rel", "noopener noreferrer");

  const anchorLink = card.getByRole("link", { name: "跳到锚点" });
  expect(decodeURIComponent((await anchorLink.getAttribute("href")) || "")).toBe(
    "#章节锚点",
  );
  await expect(anchorLink).not.toHaveAttribute("target", "_blank");

  const blockedLink = card.getByText("拦截脚本", { exact: true });
  await expect(blockedLink).toBeVisible();
  const unsafeHref = await card.evaluate((el) =>
    [...el.querySelectorAll("a")].some((a) =>
      (a.getAttribute("href") || "").toLowerCase().startsWith("javascript:"),
    ),
  );
  expect(unsafeHref).toBe(false);

  // Double-click activates inline editing and toolbar "插入链接" wraps selection
  await card.dblclick();
  const toolbar = card.locator(".card-toolbar.file-edit-toolbar");
  await toolbar.getByRole("button", { name: "编辑文件", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "文件内容" });
  await editor.fill("API 文档");
  await editor.selectText();
  await toolbar.getByRole("button", { name: "插入链接", exact: true }).click();
  await editor.type("https://yua.example/api");
  await toolbar.getByRole("button", { name: "完成编辑", exact: true }).click();
  await saved(page);

  const inserted = card.getByRole("link", { name: "API 文档" });
  await expect(inserted).toHaveAttribute("href", "https://yua.example/api");
});
