import { test, expect, type Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";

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

async function createInlineFile(page: Page, filename?: string) {
  await page.locator(".canvas").dblclick({ position: { x: 240, y: 200 } });
  const card = page.locator(".card-file.canvas-editing");
  await expect(card).toBeVisible();
  if (filename) {
    const dot = filename.lastIndexOf(".");
    const stem = dot > 0 ? filename.slice(0, dot) : filename;
    const ext = dot > 0 ? filename.slice(dot + 1) : "";
    const nameBtn = page.getByRole("button", { name: "文件名", exact: true });
    await nameBtn.click();
    const nameInput = page.getByRole("textbox", { name: "文件名", exact: true });
    await nameInput.fill(stem);
    await nameInput.press("Enter");
    if (ext && ext !== "txt") {
      await card
        .getByRole("combobox", { name: "文件类型", exact: true })
        .click();
      await page
        .getByRole("option", { name: new RegExp(`\\(\\.${ext}\\)$`) })
        .click();
      if (ext === "md") {
        await card.getByRole("button", { name: "编辑文件", exact: true }).click();
      }
    }
  }
  const editor = page.getByRole("textbox", { name: "文件内容", exact: true });
  await expect(editor).toBeFocused();
  return { card, editor };
}

test.describe("legacy text migration into .txt file cards", () => {
  test("IndexedDB legacy text cards migrate to editable .txt file cards on load", async ({
    page,
  }) => {
    await ready(page);
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open("yua-canvas");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("boards", "readwrite");
        tx.objectStore("boards").put(
          {
            version: 1,
            groups: [],
            cards: [
              {
                id: "legacy-idb-1",
                kind: "text",
                title: "历史备忘",
                text: "第一行历史内容\n第二行历史内容",
                x: 120,
                y: 120,
                width: 340,
                height: 180,
                color: "#fffdf5",
                remark: "保留旧备注",
                textMode: "scroll",
              },
            ],
          },
          "main",
        );
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });

    await page.reload();
    await expect(
      page.getByRole("button", { name: "添加任务", exact: true }),
    ).toBeEnabled();
    await expect(page.locator(".card-text")).toHaveCount(0);
    const card = page.locator('.card-file[data-card-id="legacy-idb-1"]');
    await expect(card).toBeVisible();
    await expect(card.locator(".attachment-title")).toHaveText("历史备忘.txt");
    await expect(card.locator(".file-content-thumbnail")).toContainText(
      "第一行历史内容",
    );
    await expect(card.locator(".file-content-thumbnail")).not.toHaveClass(
      /file-text-wrap/,
    );
    await expect(card.locator(".component-remark")).toHaveText("保留旧备注");

    await card.dblclick();
    const editor = page.getByRole("textbox", { name: "文件内容", exact: true });
    await expect(editor).toHaveValue("第一行历史内容\n第二行历史内容");
    await editor.fill("第一行历史内容\n已补充第三行");
    await page.getByRole("button", { name: "完成编辑", exact: true }).click();
    await saved(page);
    await page.reload();
    await expect(card.locator(".file-content-thumbnail")).toContainText(
      "已补充第三行",
    );
  });

  test("JSON import, ZIP import, and locked legacy text shell unlock convert to .txt files", async ({
    page,
  }) => {
    await ready(page);

    // 1. JSON import with legacy kind: "text"
    await page.getByTestId("import").setInputFiles({
      name: "legacy-text.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          version: 1,
          groups: [],
          cards: [
            {
              id: "legacy-json-1",
              kind: "text",
              title: "日报草稿",
              text: "来自 JSON 的文本",
              x: 100,
              y: 120,
              color: "#ffffff",
            },
          ],
        }),
      ),
    });
    await page.getByRole("button", { name: "确认替换" }).click();
    await expect(page.locator(".card-text")).toHaveCount(0);
    const jsonCard = page.locator('.card-file[data-card-id="legacy-json-1"]');
    await expect(jsonCard.locator(".attachment-title")).toHaveText("日报草稿.txt");
    await expect(jsonCard.locator(".file-content-thumbnail")).toContainText(
      "来自 JSON 的文本",
    );

    // 2. ZIP archive import with legacy kind: "text"
    const zipBytes = zipSync({
      "yua-canvas.metadata.json": strToU8(
        JSON.stringify({
          format: "yua-canvas",
          version: 1,
          groups: [],
          cards: [
            {
              id: "zip-legacy-1",
              kind: "text",
              name: "旧归档笔记",
              x: 520,
              y: 120,
              width: 300,
              height: 160,
              color: "#fffdf5",
              file: "files/zip-legacy.txt",
            },
          ],
        }),
      ),
      "files/zip-legacy.txt": strToU8("来自 ZIP 的旧文本"),
    });
    await page.getByTestId("files").setInputFiles({
      name: "legacy-note.zip",
      mimeType: "application/zip",
      buffer: Buffer.from(zipBytes),
    });
    await expect(page.locator(".card-file")).toHaveCount(2);
    const zipCard = page.locator(".card-file").last();
    await expect(zipCard.locator(".attachment-title")).toHaveText("旧归档笔记.txt");
    await expect(zipCard.locator(".file-content-thumbnail")).toContainText(
      "来自 ZIP 的旧文本",
    );

    // 3. Locked legacy text card payload decrypts and converts cleanly into .txt
    const legacyLockedExport = await page.evaluate(async () => {
      const { createLockProfile, lockCard } = await import("/src/encryption.ts");
      const { exportBoard } = await import("/src/storage.ts");
      const profile = await createLockProfile("secret-pass-2026");
      const innerCard = {
        id: "locked-legacy-1",
        kind: "file" as const,
        title: "机密日志.txt",
        text: "",
        x: 100,
        y: 120,
        width: 320,
        height: 180,
        color: "#ffffff",
        mime: "text/plain",
        editableFile: true,
        blob: new Blob(["机密旧文本正文"], { type: "text/plain" }),
      };
      const locked = await lockCard(innerCard, profile, "secret-pass-2026");
      const raw = JSON.parse(
        await exportBoard({
          version: 1,
          lockProfile: profile,
          groups: [],
          cards: [locked],
        }),
      );
      raw.cards[0].kind = "text";
      return JSON.stringify(raw);
    });
    await page.getByTestId("import").setInputFiles({
      name: "locked-legacy.json",
      mimeType: "application/json",
      buffer: Buffer.from(legacyLockedExport),
    });
    await page.getByRole("button", { name: "确认替换" }).click();
    const lockedCard = page.locator('.card-file[data-card-id="locked-legacy-1"]');
    await expect(lockedCard.locator(".component-locked")).toBeVisible();
    await lockedCard.getByRole("button", { name: "密码解锁" }).click();
    await page
      .getByRole("textbox", { name: "主密码", exact: true })
      .fill("secret-pass-2026");
    await page.getByRole("button", { name: "解锁组件", exact: true }).click();
    await expect(lockedCard.locator(".attachment-title")).toHaveText("机密日志.txt");
    await expect(lockedCard.locator(".file-content-thumbnail")).toContainText(
      "机密旧文本正文",
    );
  });
});

test.describe("inline file creation, double-click activation, and active toolbar", () => {
  test("double-click canvas creates untitled.txt inline; single-click only selects; active toolbar tools work", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await ready(page);

    // Double-click blank canvas creates未命名.txt inline without modal
    await page.locator(".canvas").dblclick({ position: { x: 200, y: 180 } });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const card = page.locator(".card-file.canvas-editing");
    await expect(card).toBeVisible();
    const activeToolbar = card.locator(".card-toolbar.file-edit-toolbar");
    await expect(activeToolbar).toBeVisible();
    await expect(
      activeToolbar.getByRole("button", { name: "文件名", exact: true }),
    ).toHaveText("未命名.txt");

    // Escape discards untouched fresh file
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("card")).toHaveCount(0);

    // Press N creates file, type content, click canvas finishes in one undo step
    await page.keyboard.press("n");
    const editor = page.getByRole("textbox", { name: "文件内容", exact: true });
    await expect(editor).toBeFocused();
    await editor.fill("画布新建文本\n第二行");
    await page.locator(".canvas").click({ position: { x: 20, y: 20 } });
    await expect(editor).toHaveCount(0);
    await expect(page.locator(".card-file")).toHaveCount(1);

    // Single-click only selects (no editor, no modal)
    const savedCard = page.locator(".card-file");
    await savedCard.click();
    await expect(savedCard).toHaveClass(/\bselected\b/);
    await expect(savedCard).not.toHaveClass(/\bcanvas-editing\b/);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Undo / Redo one step
    await page.keyboard.press("ControlOrMeta+z");
    await expect(page.locator(".card-file")).toHaveCount(0);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(page.locator(".card-file")).toHaveCount(1);

    // Double-click activates inline editing with toolbar filename rename, type switching, wrap, copy, preview, download, done
    await savedCard.dblclick();
    await expect(savedCard).toHaveClass(/\bcanvas-editing\b/);
    const toolbar = savedCard.locator(".card-toolbar.file-edit-toolbar");

    // Rename & Esc cancel keeps old name without closing editor
    await toolbar.getByRole("button", { name: "文件名", exact: true }).click();
    const nameInput = toolbar.getByRole("textbox", { name: "文件名", exact: true });
    await expect(nameInput).toHaveValue("未命名");
    await nameInput.fill("误改");
    await nameInput.press("Escape");
    await expect(savedCard).toHaveClass(/\bcanvas-editing\b/);
    await expect(
      toolbar.getByRole("button", { name: "文件名", exact: true }),
    ).toHaveText("未命名.txt");

    // Rename & Enter commits
    await toolbar.getByRole("button", { name: "文件名", exact: true }).click();
    const renameInput = toolbar.getByRole("textbox", {
      name: "文件名",
      exact: true,
    });
    await expect(renameInput).toHaveValue("未命名");
    await renameInput.fill("note");
    await renameInput.press("Enter");
    await expect(
      toolbar.getByRole("button", { name: "文件名", exact: true }),
    ).toHaveText("note.txt");

    // Switch type via SelectField (auto-switches .md into WYSIWYG; switch to Source to inspect/edit raw text)
    await toolbar.getByRole("combobox", { name: "文件类型" }).click();
    await page.getByRole("option", { name: "markdown (.md)", exact: true }).click();
    await expect(
      toolbar.getByRole("button", { name: "文件名", exact: true }),
    ).toHaveText("note.md");
    await expect(
      toolbar.getByRole("button", { name: "预览文件", exact: true }),
    ).toHaveCount(0);
    await toolbar.getByRole("button", { name: "编辑文件", exact: true }).click();

    // Edit content & test WYSIWYG/Source toggle, Wrap toggle, Copy, Download, Done
    const inlineArea = page.getByRole("textbox", { name: "文件内容", exact: true });
    await inlineArea.fill("# 测试文档\n\n**内容加粗**");
    await toolbar.getByRole("button", { name: "复制文件内容", exact: true }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "# 测试文档\n\n**内容加粗**",
    );

    await toolbar.getByRole("button", { name: "所见即所得", exact: true }).click();
    await expect(
      savedCard.getByRole("heading", { name: "测试文档", exact: true }),
    ).toBeVisible();
    await toolbar.getByRole("button", { name: "编辑文件", exact: true }).click();
    await expect(inlineArea).toBeFocused();

    await expect(inlineArea).toHaveClass(/\bis-wrap\b/);
    await toolbar.getByRole("button", { name: "切换为滚动模式", exact: true }).click();
    await expect(inlineArea).not.toHaveClass(/\bis-wrap\b/);
    await toolbar.getByRole("button", { name: "切换为换行模式", exact: true }).click();
    await expect(inlineArea).toHaveClass(/\bis-wrap\b/);

    const pendingDownload = page.waitForEvent("download");
    await toolbar.getByRole("button", { name: "下载原文件", exact: true }).click();
    const dl = await pendingDownload;
    expect(dl.suggestedFilename()).toBe("note.md");

    await toolbar.getByRole("button", { name: "完成编辑", exact: true }).click();
    await expect(savedCard).not.toHaveClass(/\bcanvas-editing\b/);
    await saved(page);
  });
});

test.describe("intelligent completions & smart editing across formats", () => {
  test("Markdown toolbar, slash commands, fenced code completion, list continuation, callout and heading anchors", async ({
    page,
  }) => {
    await ready(page);
    const { card, editor } = await createInlineFile(page, "guide.md");
    const toolbar = card.locator(".card-toolbar.file-edit-toolbar");

    // Toolbar Markdown buttons
    await editor.fill("核心");
    await editor.selectText();
    await toolbar.getByRole("button", { name: "加粗", exact: true }).click();
    await expect(editor).toHaveValue("**核心**");

    await toolbar.getByRole("button", { name: "插入链接", exact: true }).click();
    await expect(editor).toHaveValue(/\*\*\[核心\]\(https:\/\/\)\*\*/);

    // /table slash completion
    await editor.fill("");
    await editor.type("/tab");
    const menu = page.getByRole("listbox", { name: "智能补全" });
    await expect(menu).toBeVisible();
    await expect(menu).toContainText("/table");
    await editor.press("Tab");
    await expect(editor).toHaveValue("|  |  |\n| --- | --- |\n|  |  |");

    // Code fence triple backtick completion + closing fence
    await editor.fill("");
    await editor.type("```");
    await expect(menu).toBeVisible();
    await editor.type("type");
    await expect(menu).toContainText("typescript");
    await editor.press("Enter");
    await expect(editor).toHaveValue("```typescript\n\n```");
    expect(
      await editor.evaluate((el: HTMLTextAreaElement) => el.selectionStart),
    ).toBe("```typescript\n".length);

    // Task list & ordered list smart Enter + empty exit
    await editor.fill("");
    await editor.type("- [ ] 任务甲");
    await editor.press("Enter");
    await expect(editor).toHaveValue("- [ ] 任务甲\n- [ ] ");
    await editor.press("Enter");
    await expect(editor).toHaveValue("- [ ] 任务甲\n");

    await editor.fill("1. 第一步");
    await editor.press("End");
    await editor.press("Enter");
    await expect(editor).toHaveValue("1. 第一步\n2. ");

    // Callout completion > [!
    await editor.fill("");
    await editor.type("> [!");
    await expect(menu).toContainText("[!NOTE]");
    await editor.press("Enter");
    await expect(editor).toHaveValue("> [!NOTE]\n> ");

    // Heading anchor completion ](#
    await editor.fill("# 架构设计\n\n参见 [说明]");
    await editor.press("End");
    await editor.type("(#");
    await expect(menu).toContainText("#架构设计");
    await editor.press("Enter");
    await expect(editor).toHaveValue("# 架构设计\n\n参见 [说明](#架构设计)");
  });

  test("JSON sibling key/enum value completions, auto-pairing, smart colon, live validation, and formatting", async ({
    page,
  }) => {
    await ready(page);
    const { card, editor } = await createInlineFile(page, "config.json");
    const toolbar = card.locator(".card-toolbar.file-edit-toolbar");
    const status = card.locator(".inline-file-status");
    const menu = page.getByRole("listbox", { name: "智能补全" });

    // Invalid vs valid diagnostics
    await editor.fill('{"broken": }');
    await expect(status).toHaveClass(/is-error/);
    await expect(status).toContainText("第");

    await editor.fill('{"a":1,"b":[2,3]}');
    await expect(status).toHaveText("JSON 有效");

    // Format JSON button
    await toolbar.getByRole("button", { name: "格式化 JSON", exact: true }).click();
    await expect(editor).toHaveValue('{\n  "a": 1,\n  "b": [\n    2,\n    3\n  ]\n}');

    // Sibling object key & value completions inside array
    await editor.fill('[{"status":"open","count":1},{}]');
    await editor.evaluate((el: HTMLTextAreaElement) => {
      const idx = el.value.lastIndexOf("}");
      el.setSelectionRange(idx, idx);
    });
    await editor.type('"');
    await expect(menu).toBeVisible();
    await expect(menu).toContainText('"status"');
    await expect(menu).toContainText('"count"');
    await editor.type("stat");
    await editor.press("Enter");
    await expect(editor).toHaveValue('[{"status":"open","count":1},{"status": ""}]');
    await expect(menu).toContainText('"open"');
    await editor.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(card).toHaveClass(/\bcanvas-editing\b/);
    // Ctrl+Space re-triggers manually
    await editor.press("Control+ ");
    await expect(menu).toContainText('"open"');
    await editor.press("Enter");
    await expect(editor).toHaveValue(
      '[{"status":"open","count":1},{"status": "open"}]',
    );
  });

  test("HTML, CSS, TypeScript, Python, YAML, SQL, and Mermaid smart completions", async ({
    page,
  }) => {
    await ready(page);
    const { card, editor } = await createInlineFile(page, "index.html");
    const toolbar = card.locator(".card-toolbar.file-edit-toolbar");
    const menu = page.getByRole("listbox", { name: "智能补全" });
    const switchExt = async (optionName: string) => {
      await toolbar.getByRole("combobox", { name: "文件类型" }).click();
      await page.getByRole("option", { name: optionName, exact: true }).click();
    };

    // HTML tag completion + auto-close on '>'
    await editor.type("<di");
    await expect(menu).toContainText("<div>");
    await editor.press("Enter");
    await expect(editor).toHaveValue("<div></div>");

    await editor.fill("<section");
    await editor.type(">");
    await expect(editor).toHaveValue("<section></section>");

    // CSS property & value completion
    await switchExt("css (.css)");
    await editor.fill(".box { disp");
    await editor.press("End");
    // Type one more trigger char so onChange detects prefix
    await editor.fill(".box { dis");
    await editor.press("End");
    await editor.type("p");
    await expect(menu).toContainText("display");
    await editor.press("Enter");
    await expect(editor).toHaveValue(".box { display: ;");
    await expect(menu).toContainText("flex");
    await editor.press("Enter");
    await expect(editor).toHaveValue(".box { display: flex;");

    // TypeScript keyword/snippet completion
    await switchExt("typescript (.ts)");
    await editor.fill("fu");
    await editor.press("End");
    await editor.type("nc");
    await expect(menu).toContainText("function");
    await editor.press("Enter");
    await expect(editor).toHaveValue("function () {\n  \n}");

    // Python 4-space smart Enter
    await switchExt("python (.py)");
    await editor.fill("def run():");
    await editor.press("End");
    await editor.press("Enter");
    await expect(editor).toHaveValue("def run():\n    ");

    // YAML key completion & list Enter
    await switchExt("yaml (.yaml)");
    await editor.fill("serv");
    await editor.press("End");
    await editor.type("i");
    await expect(menu).toContainText("services");
    await editor.press("Enter");
    await expect(editor).toHaveValue("services: ");

    // SQL keyword completion
    await switchExt("sql (.sql)");
    await editor.fill("SE");
    await editor.press("End");
    await editor.type("L");
    await expect(menu).toContainText("SELECT");
    await editor.press("Enter");
    await expect(editor).toHaveValue("SELECT * FROM ");

    // Mermaid snippet completion
    await switchExt("mermaid (.mmd)");
    await editor.fill("fl");
    await editor.press("End");
    await editor.type("ow");
    await expect(menu).toContainText("flowchart LR");
    await editor.press("Enter");
    await expect(editor).toHaveValue("flowchart LR\n  A[开始] --> B[结束]");
  });
});
