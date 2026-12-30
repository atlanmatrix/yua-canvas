import { openSettings, exportCanvas } from "./settings-helper.mjs";
import { openTextEditor } from "./helpers";
import { test, expect } from "@playwright/test";
test("notes, multi-selection, persistence, attachments and portable backup", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await openTextEditor(page);
  await page.getByRole("textbox", { name: "文件内容" }).fill("周末去山里走走");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.getByTestId("card")).toHaveCount(1);
  await openTextEditor(page);
  await page.getByRole("textbox", { name: "文件内容" }).fill("相机、地图、水");
  await page.keyboard.press("ControlOrMeta+Enter");
  await page.locator(".canvas").click({ position: { x: 20, y: 20 } });
  await page.keyboard.press("ControlOrMeta+a");
  await expect(page.locator(".card.selected")).toHaveCount(2);
  await expect(page.locator(".selection-bar")).toHaveCount(0);
  await page.getByTestId("card").last().click({ button: "right" });
  await expect(
    page.getByRole("menuitem", { name: "创建分组", exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("card")).toHaveCount(2);
  await page.getByTestId("files").setInputFiles({
    name: "hello.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Hello canvas"),
  });
  await expect(page.getByTestId("card")).toHaveCount(3);
  await page.getByTestId("images").setInputFiles({
    name: "pixel.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await expect(page.locator(".thumbnail")).toBeVisible();
  await expect
    .poll(() =>
      page
        .locator(".thumbnail")
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBe(1);
  const pending = page.waitForEvent("download");
  await openSettings(page);
  await exportCanvas(page);
  const file = await pending;
  const stream = await file.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(chunk);
  const content = Buffer.concat(chunks).toString();
  const backup = JSON.parse(content);
  expect(backup.cards).toHaveLength(4);
  expect(backup.groups).toEqual([]);
  expect(
    backup.cards.find((c: { title: string }) => c.title === "hello.txt").blob,
  ).toContain("data:text/plain;base64,");
  await page.locator(".canvas").click({ position: { x: 20, y: 20 } });
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await expect(page.getByTestId("card")).toHaveCount(0);
  await page.getByTestId("import").setInputFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(content),
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  await expect(page.getByTestId("card")).toHaveCount(4);
  await page
    .getByTestId("card")
    .filter({
      hasText: "周末去山里走走",
    })
    .dispatchEvent("dblclick");
  await expect(page.getByRole("textbox", { name: "文件内容" })).toHaveValue(
    "周末去山里走走",
  );
  await expect(page.getByRole("textbox", { name: "文本标题" })).toHaveCount(0);
  await page
    .getByRole("textbox", { name: "文件内容" })
    .fill("更新后的旅行计划");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("card")).toHaveCount(4);
  await expect(page.getByText("更新后的旅行计划")).toBeVisible();
});
test("moving cards, zooming and rejecting invalid imports", async ({
  page,
}) => {
  await page.goto("/");
  for (const title of ["第一张", "第二张"]) {
    await openTextEditor(page);
    await page.getByRole("textbox", { name: "文件内容" }).fill(title);
    await page.keyboard.press("ControlOrMeta+Enter");
  }
  await page.getByRole("button", { name: "适应所有内容" }).click();
  await expect(page.getByTestId("card")).toHaveCount(2);
  const card = page.getByTestId("card").last();
  const before = await card.boundingBox();
  await page.mouse.move(
    before!.x + before!.width / 2,
    before!.y + before!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    before!.x + before!.width / 2 + 100,
    before!.y + before!.height / 2 + 40,
    { steps: 6 },
  );
  await page.mouse.up();
  const after = await card.boundingBox();
  expect(after!.x - before!.x).toBeCloseTo(100, 0);
  await expect(page.getByTestId("card")).toHaveCount(2);
  await page.locator(".zoom-percentage").click();
  await page.getByRole("button", { name: "放大", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "120%", exact: true }),
  ).toBeVisible();
  await page.getByTestId("import").setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"version":1,"cards":[{}],"groups":[]}'),
  });
  await expect(page.getByRole("status")).toContainText("卡片数据无效");
  await expect(page.getByTestId("card")).toHaveCount(2);
  await page.screenshot({ path: "/tmp/yua-canvas-board.png", fullPage: true });
});
test("mobile canvas remains usable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await openTextEditor(page);
  await page.getByRole("textbox", { name: "文件内容" }).fill("移动灵感");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.getByTestId("card")).toHaveCount(1);
  await page.screenshot({ path: "/tmp/yua-canvas-mobile.png", fullPage: true });
});

test("native clipboard image paste creates one persistent image", { tag: "@clipboard" }, async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await page.keyboard.press("h");
  await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    canvas.getContext("2d")!.fillRect(0, 0, 1, 1);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (value) =>
          value ? resolve(value) : reject(new Error("PNG encoding failed")),
        "image/png",
      ),
    );
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    (document.activeElement as HTMLElement)?.blur();
  });
  await page.keyboard.press("ControlOrMeta+v");
  await expect(page.getByTestId("card")).toHaveCount(1);
  await expect(page.locator(".canvas")).toHaveClass(/hand-tool/);
  await expect
    .poll(() =>
      page
        .locator(".thumbnail")
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBe(1);
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("card")).toHaveCount(1);
  await expect
    .poll(() =>
      page
        .locator(".thumbnail")
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBe(1);
});

test("pasted files support batches, preserve editable fields and ignore modal pastes", { tag: "@clipboard" }, async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  // System clipboard support for arbitrary files varies by OS; exercise the
  // browser paste event with real File/DataTransfer objects for this path.
  await page.evaluate(() => {
    const clipboardData = new DataTransfer();
    clipboardData.items.add(
      new File(["first attachment"], "first.txt", { type: "text/plain" }),
    );
    clipboardData.items.add(
      new File(["second attachment"], "second.md", { type: "text/markdown" }),
    );
    document.body.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(page.getByTestId("card")).toHaveCount(2);
  await expect(page.locator(".attachment-title")).toHaveText(["first.txt"]);
  await expect(
    page.locator('.card[aria-label="second.md"] .markdown'),
  ).toHaveText("second attachment");
  await openTextEditor(page);
  await page.evaluate(() => navigator.clipboard.writeText("正常粘贴文字"));
  await page.getByRole("textbox", { name: "文件内容" }).focus();
  await page.keyboard.press("ControlOrMeta+v");
  await expect(page.getByRole("textbox", { name: "文件内容" })).toHaveValue(
    "正常粘贴文字",
  );
  await page.getByRole("textbox", { name: "文件内容" }).evaluate((el) => {
    const clipboardData = new DataTransfer();
    clipboardData.items.add(
      new File(["ignored"], "ignored.txt", { type: "text/plain" }),
    );
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(page.getByTestId("card")).toHaveCount(3);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("card")).toHaveCount(2);
  await page.evaluate(() => {
    const input = document.createElement("input");
    input.id = "native-input";
    document.body.append(input);
  });
  await page.locator("#native-input").evaluate((el) => {
    const clipboardData = new DataTransfer();
    clipboardData.items.add(
      new File(["ignored"], "search-ignored.txt", { type: "text/plain" }),
    );
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(page.getByTestId("card")).toHaveCount(2);
  await page.evaluate(() => navigator.clipboard.writeText("粘贴成为文本块"));
  await page.locator(".canvas").click({ position: { x: 20, y: 20 } });
  await page.keyboard.press("ControlOrMeta+v");
  await expect(page.getByTestId("card")).toHaveCount(3);
  await expect(page.getByText("粘贴成为文本块", { exact: true })).toBeVisible();
});

test("full-height canvas and keyboard editing shortcuts", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toHaveAttribute("data-state", "已保存至本地");
  const canvas = await page.locator(".canvas").boundingBox();
  expect(canvas!.y).toBe(0);
  expect(canvas!.height).toBe(page.viewportSize()!.height);
  await expect(
    page.locator(
      "main h1, main header, .canvas-bar, .empty-state, .tool-caption",
    ),
  ).toHaveCount(0);
  await page.keyboard.press("n");
  await page
    .getByRole("textbox", { name: "文件内容" })
    .fill("v h n 应当保持输入");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.getByTestId("card")).toHaveCount(1);
  const card = page.getByTestId("card").first();
  const before = await card.boundingBox();
  await page.keyboard.press("Escape");
  await card.click();
  await page.keyboard.press("Shift+ArrowRight");
  expect((await card.boundingBox())!.x - before!.x).toBeCloseTo(0, 0);
  await page.keyboard.press("ControlOrMeta+d");
  await expect(page.getByTestId("card")).toHaveCount(2);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+g");
  await expect(page.getByRole("textbox", { name: "分组名称" })).toHaveCount(0);
  await expect(page.locator(".card.selected")).toHaveCount(2);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("textbox", { name: "搜索画布" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("+");
  await expect(
    page.getByRole("button", { name: "120%", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("1");
  await expect(
    page.getByRole("button", { name: "100%", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await expect(page.getByTestId("card")).toHaveCount(0);
});

test("Markdown files open only on double-click and render safe GFM", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toHaveAttribute("data-state", "已保存至本地");
  const md =
    "# 项目记录\n\n**重点**与[文档](https://example.com)\n\n- [x] 完成\n\n| 项目 | 状态 |\n| --- | --- |\n| 画布 | 正常 |\n\n```js\nconst ready = true;\n```\n\n<script>window.__mdUnsafe = true</script>\n\n[危险](javascript:alert(1))";
  await page.getByTestId("files").setInputFiles({
    name: "notes.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(md),
  });
  const card = page.getByTestId("card");
  await card.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".inline-file-editor")).toHaveCount(0);
  const preview = card.locator(".markdown-file-preview");
  await expect(preview.getByRole("heading", { name: "项目记录" })).toBeVisible();
  await expect(preview.locator("strong")).toHaveText("重点");
  await expect(preview.locator("table")).toContainText("正常");
  await expect(preview.getByRole("checkbox")).toBeChecked();
  await expect(preview.locator("pre code")).toContainText("const ready = true;");
  expect(await page.evaluate(() => Object.hasOwn(window, "__mdUnsafe"))).toBe(
    false,
  );
  await expect(preview.getByRole("link", { name: "危险" })).not.toHaveAttribute(
    "href",
    /javascript:/,
  );
  await card.dblclick();
  await expect(
    card.getByRole("textbox", { name: "所见即所得编辑器" }),
  ).toBeVisible();
  await page.keyboard.press("ControlOrMeta+/");
  await expect(page.getByRole("textbox", { name: "文件内容" })).toHaveValue(md);
  await page.keyboard.press("Escape");
  await expect(card.locator(".inline-file-editor")).toHaveCount(0);
  await page.getByTestId("images").setInputFiles({
    name: "pixel.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await page.getByRole("button", { name: "适应所有内容" }).click();
  const image = page.locator('.card[aria-label="pixel.png"]');
  await image.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await image.dblclick();
  await expect(
    page
      .getByRole("dialog", { name: "图片预览", exact: true })
      .locator(".image-preview-stage img"),
  ).toBeVisible();
});

test("moving a migrated canvas at current zoom preserves member spacing", async ({
  page,
}) => {
  await page.goto("/");
  const board = {
    version: 1,
    groups: [{ id: "group", name: "测试组" }],
    cards: [
      {
        id: "a",
        kind: "text",
        title: "",
        text: "组内一",
        x: 0,
        y: 0,
        color: "#fffdf5",
        group: "group",
      },
      {
        id: "b",
        kind: "text",
        title: "",
        text: "组内二",
        x: 300,
        y: 0,
        color: "#fffdf5",
        group: "group",
      },
      {
        id: "c",
        kind: "text",
        title: "",
        text: "其他笔记",
        x: 0,
        y: 300,
        color: "#fffdf5",
      },
    ],
  };
  await page.getByTestId("import").setInputFiles({
    name: "groups.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(board)),
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  const container = page.locator('[data-card-id="group"]');
  await expect(page.getByTestId("card")).toHaveCount(2);
  await page.getByRole("button", { name: "放大", exact: true }).click();
  await container.click();
  const box = (await container.boundingBox())!;
  await page.mouse.move(box.x + 24, box.y + 24);
  await page.mouse.down();
  await page.mouse.move(box.x + 64, box.y + 44, { steps: 8 });
  await page.mouse.up();
  expect((await container.boundingBox())!.x - box.x).toBeCloseTo(40, 0);
  await container.getByRole("button", { name: "进入子画布 测试组" }).click();
  const childX = await page
    .getByTestId("card")
    .evaluateAll((els) =>
      els.map((el) => parseFloat((el as HTMLElement).style.left)),
    );
  expect(childX[1] - childX[0]).toBe(300);
});
test("legacy notes open directly as content-only editors and preserve stored data", async ({
  page,
}) => {
  await page.goto("/");
  const board = {
    version: 1,
    groups: [],
    cards: [
      {
        id: "old",
        kind: "text",
        title: "旧标题",
        text: "旧内容",
        x: 100,
        y: 100,
        color: "#eaf0e8",
      },
    ],
  };
  await page.getByTestId("import").setInputFiles({
    name: "old.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(board)),
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  const card = page.getByTestId("card");
  await expect(card.locator("h2")).toHaveCount(0);
  await expect(card.locator(".attachment-title")).toHaveText("旧标题.txt");
  await card.dblclick();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const content = page.getByRole("textbox", { name: "文件内容" });
  await expect(content).toHaveValue("旧内容");
  await expect(content).toBeFocused();
  await expect(page.getByRole("textbox", { name: "文本标题" })).toHaveCount(0);
  await content.fill("   ");
  await expect(content).toHaveValue("   ");
  await content.fill("编辑后的内容\n第二行");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(card).toContainText("编辑后的内容");
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await page.reload();
  await expect(card).toContainText("第二行");
  await card.click();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "文件内容" })).toHaveValue(
    "编辑后的内容\n第二行",
  );
});

test("a migrated canvas resizes independently and retains its size", async ({
  page,
}) => {
  await page.goto("/");
  const board = {
    version: 1,
    groups: [
      {
        id: "g",
        name: "固定组",
        bounds: { x: 80, y: 60, width: 600, height: 310 },
      },
    ],
    cards: [
      {
        id: "a",
        kind: "text",
        title: "",
        text: "固定一",
        x: 100,
        y: 100,
        color: "#fffdf5",
        group: "g",
      },
      {
        id: "b",
        kind: "text",
        title: "",
        text: "固定二",
        x: 400,
        y: 100,
        color: "#fffdf5",
        group: "g",
      },
    ],
  };
  await page.getByTestId("import").setInputFiles({
    name: "bounds.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(board)),
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  const container = page.locator(".card-canvas").first();
  await container.click({ position: { x: 16, y: 16 } });
  const before = (await container.boundingBox())!;
  const edge = (await container.getByTestId("card-resize-se").boundingBox())!;
  await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    edge.x + edge.width / 2 + 50,
    edge.y + edge.height / 2 + 25,
    { steps: 5 },
  );
  await page.mouse.up();
  expect((await container.boundingBox())!.width).toBeCloseTo(
    before.width + 50,
    0,
  );
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await page.reload();
  expect((await container.boundingBox())!.width).toBeCloseTo(
    before.width + 50,
    0,
  );
});
test("Todo tasks can be created, completed, edited and restored from a backup", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await page.keyboard.press("t");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".todo-editor")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "任务内容 1" })).toHaveValue(
    "",
  );
  await page.getByRole("textbox", { name: "任务内容 1" }).fill("准备资料");
  await page
    .locator(".todo-editor")
    .getByRole("button", { name: "添加任务", exact: true })
    .click();
  await page.getByRole("textbox", { name: "任务内容 2" }).fill("提交报告");
  await page.keyboard.press("ControlOrMeta+Enter");
  const card = page.getByTestId("card");
  await expect(card).toHaveCount(1);
  await card.click();
  await expect(
    card.getByRole("checkbox", { name: "准备资料" }),
  ).not.toBeChecked();
  await card.getByRole("checkbox", { name: "准备资料" }).check();
  await expect(card.getByRole("checkbox", { name: "准备资料" })).toBeChecked();
  await expect(card.locator(".completed")).toHaveText("准备资料");
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
  await page.reload();
  await expect(card.getByRole("checkbox", { name: "准备资料" })).toBeChecked();
  await card.click({ position: { x: 20, y: 16 } });
  await card.locator(".card-top").dblclick();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".todo-editor")).toBeVisible();
  await page.getByRole("textbox", { name: "任务内容 2" }).fill("提交最终报告");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(card).toContainText("提交最终报告");
  await expect(card).toHaveCount(1);
  const downloadEvent = page.waitForEvent("download");
  await openSettings(page);
  await exportCanvas(page);
  const download = await downloadEvent;
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(chunk);
  const backup = Buffer.concat(chunks);
  expect(JSON.parse(backup.toString()).cards[0].tasks).toEqual([
    expect.objectContaining({ text: "准备资料", done: true }),
    expect.objectContaining({ text: "提交最终报告", done: false }),
  ]);
  await card.locator(".card-top").click();
  await page.keyboard.press("Delete");
  await expect(card).toHaveCount(0);
  await page.getByTestId("import").setInputFiles({
    name: "todo.json",
    mimeType: "application/json",
    buffer: backup,
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  await expect(card.getByRole("checkbox", { name: "准备资料" })).toBeChecked();
  await card.click({ position: { x: 20, y: 16 } });
  await card.getByRole("checkbox", { name: "准备资料" }).uncheck();
  await expect(
    card.getByRole("checkbox", { name: "准备资料" }),
  ).not.toBeChecked();
});
