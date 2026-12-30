import { test, expect, type Page } from "@playwright/test";
import { openSettings, openSettingsDialog } from "./settings-helper.mjs";

async function importWorkspace(page: Page, board: Record<string, unknown>) {
  await openSettings(page);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "导入", exact: true }).click();
  await (
    await chooser
  ).setFiles({
    name: "tree-fixture.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(board)),
  });
  await page.getByRole("button", { name: "确认替换", exact: true }).click();
  await page.getByRole("button", { name: "关闭提示", exact: true }).click();
}

const textBlob = (text: string) =>
  `data:text/plain;base64,${Buffer.from(text, "utf8").toString("base64")}`;

const sampleBoard = {
  version: 1,
  groups: [],
  cards: [
    {
      id: "root-note",
      kind: "file",
      mime: "text/markdown",
      x: 80,
      y: 80,
      width: 240,
      height: 140,
      color: "#ffffff",
      title: "根说明.md",
      text: "这是根画布里的说明文档",
      blob: textBlob("这是根画布里的说明文档"),
      createdAt: 1700000000000,
    },
    {
      id: "root-masked",
      kind: "file",
      mime: "text/plain",
      x: 360,
      y: 80,
      width: 240,
      height: 140,
      color: "#ffffff",
      title: "机密备忘.txt",
      text: "TOP_SECRET_SHOULD_NOT_APPEAR",
      blob: textBlob("TOP_SECRET_SHOULD_NOT_APPEAR"),
      masked: true,
      createdAt: 1700000001000,
    },
    {
      id: "sub-alpha",
      kind: "canvas",
      x: 80,
      y: 260,
      width: 240,
      height: 180,
      color: "#ffffff",
      title: "项目 Alpha",
      text: "",
      createdAt: 1700000002000,
      canvas: {
        version: 1,
        groups: [],
        cards: [
          {
            id: "alpha-todo",
            kind: "todo",
            x: 80,
            y: 80,
            width: 260,
            height: 180,
            color: "#ffffff",
            title: "上线清单",
            text: "",
            tasks: [
              { id: "t1", text: "检查构建产物", done: false },
              { id: "t2", text: "补充测试", done: true },
            ],
            createdAt: 1700000003000,
          },
          {
            id: "sub-deep",
            kind: "canvas",
            x: 380,
            y: 80,
            width: 240,
            height: 180,
            color: "#ffffff",
            title: "深层归档",
            text: "",
            createdAt: 1700000004000,
            canvas: {
              version: 1,
              groups: [],
              cards: [
                {
                  id: "deep-doc",
                  kind: "file",
                  mime: "text/plain",
                  x: 80,
                  y: 80,
                  width: 260,
                  height: 160,
                  color: "#ffffff",
                  title: "深层记录.txt",
                  text: "深层归档中的关键词：apollo",
                  blob: textBlob("深层归档中的关键词：apollo"),
                  createdAt: 1700000005000,
                },
              ],
            },
          },
        ],
      },
    },
  ],
};

test("opens file tree view from settings starting at root canvas even when inside a subcanvas", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await importWorkspace(page, sampleBoard);

  // Enter nested subcanvas first
  await page.locator('.card[aria-label="项目 Alpha"]').click();
  await page
    .getByRole("button", { name: "进入子画布 项目 Alpha", exact: true })
    .click();
  await expect(page.getByRole("navigation", { name: "画布路径" })).toContainText(
    "项目 Alpha",
  );

  // Switch to File Tree View from Settings
  await openSettings(page);
  await page.getByRole("button", { name: "文件树视图", exact: true }).click();

  const view = page.getByTestId("file-tree-view");
  await expect(view).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "视图切换" }),
  ).toHaveCount(0);

  const viewport = page.viewportSize()!;
  const viewBox = await view.boundingBox();
  const shellBox = await view.locator(".file-tree-shell").boundingBox();
  expect(viewBox).toEqual({
    x: 0,
    y: 0,
    width: viewport.width,
    height: viewport.height,
  });
  expect(shellBox).toEqual({
    x: 0,
    y: 0,
    width: viewport.width,
    height: viewport.height,
  });
  const floatingActionsBox = await page.locator(".floating-actions").boundingBox();
  const detailHeaderBox = await view
    .locator(".file-tree-detail-header")
    .boundingBox();
  expect(floatingActionsBox).not.toBeNull();
  expect(detailHeaderBox).not.toBeNull();
  expect(floatingActionsBox!.y + floatingActionsBox!.height).toBeLessThanOrEqual(
    detailHeaderBox!.y,
  );

  const tree = view.getByRole("tree", { name: "组件文件树", exact: true });
  await expect(
    tree.locator('[role="treeitem"][data-node-key="root"]'),
  ).toContainText("根画布");
  await expect(
    tree.locator('[role="treeitem"][data-node-key="sub-alpha"]'),
  ).toContainText("项目 Alpha");
  await expect(
    tree.locator('[role="treeitem"][data-node-key="sub-alpha"]'),
  ).toContainText("当前");
  await expect(
    tree.locator('[role="treeitem"][data-node-key="root-note"]'),
  ).toContainText("根说明.md");
  await expect(
    tree.locator('[role="treeitem"][data-node-key="sub-alpha/alpha-todo"]'),
  ).toContainText("上线清单");

  // Masked card content stays hidden and does not leak in search
  await expect(
    tree.locator('[role="treeitem"][data-node-key="root-masked"]'),
  ).toContainText("已遮罩");
  await view.getByRole("searchbox", { name: "搜索组件" }).fill("TOP_SECRET");
  await expect(view.locator(".file-tree-search-empty")).toBeVisible();

  // Search finds deeply nested card and preserves ancestor canvases
  await view.getByRole("searchbox", { name: "搜索组件" }).fill("apollo");
  await expect(
    tree.locator('[role="treeitem"][data-node-key="sub-alpha/sub-deep/deep-doc"]'),
  ).toBeVisible();
  await view.getByRole("button", { name: "清空搜索", exact: true }).click();

  // Grid / List toggle on root canvas
  await tree.locator('[role="treeitem"][data-node-key="root"]').click();
  await view.getByRole("button", { name: "网格视图", exact: true }).click();
  await expect(view.locator(".file-tree-dir-grid")).toBeVisible();
  await view.getByRole("button", { name: "列表视图", exact: true }).click();
  await expect(view.locator(".file-tree-dir-table")).toBeVisible();
});

test("supports keyboard navigation, preview, todo toggle, rename, delete, and locating back on canvas", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await importWorkspace(page, sampleBoard);

  await openSettings(page);
  await page.getByRole("button", { name: "文件树视图", exact: true }).click();
  const view = page.getByTestId("file-tree-view");
  const tree = view.getByRole("tree", { name: "组件文件树", exact: true });

  // Canvas shortcuts are isolated while in file tree view
  await page.keyboard.press("n");
  await expect(page.getByRole("textbox", { name: "文件内容" })).toHaveCount(0);

  // Keyboard navigation in tree
  const rootItem = tree.locator('[role="treeitem"][data-node-key="root"]');
  await rootItem.focus();
  await page.keyboard.press("ArrowDown");
  const alphaItem = tree.locator('[role="treeitem"][data-node-key="sub-alpha"]');
  await expect(alphaItem).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(alphaItem).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("ArrowDown");
  await expect(
    tree.locator('[role="treeitem"][data-node-key="sub-alpha/sub-deep"]'),
  ).toHaveAttribute("aria-selected", "true");

  // Preview and toggle todo task
  await tree
    .locator('[role="treeitem"][data-node-key="sub-alpha/alpha-todo"]')
    .click();
  const firstCheckbox = view.getByRole("checkbox").first();
  await expect(firstCheckbox).not.toBeChecked();
  await firstCheckbox.check();
  await expect(firstCheckbox).toBeChecked();
  await expect(view.locator(".file-tree-todo-progress")).toContainText("2/2");

  // Rename file card
  await tree.locator('[role="treeitem"][data-node-key="root-note"]').click();
  await expect(view.locator(".file-tree-text-preview")).toContainText(
    "这是根画布里的说明文档",
  );
  await view.getByRole("button", { name: "重命名", exact: true }).click();
  await view.getByRole("textbox", { name: "新名称" }).fill("已重命名文档.md");
  await view.getByRole("button", { name: "保存名称", exact: true }).click();
  await expect(
    tree.locator('[role="treeitem"][data-node-key="root-note"]'),
  ).toContainText("已重命名文档.md");

  // Delete masked card with inline confirmation
  await tree.locator('[role="treeitem"][data-node-key="root-masked"]').click();
  await view.getByRole("button", { name: "删除", exact: true }).click();
  await view.getByRole("button", { name: "确认删除", exact: true }).click();
  await expect(
    tree.locator('[role="treeitem"][data-node-key="root-masked"]'),
  ).toHaveCount(0);

  // Locate deeply nested card back on canvas
  await view.getByRole("button", { name: "全部展开", exact: true }).click();
  await tree
    .locator('[role="treeitem"][data-node-key="sub-alpha/sub-deep/deep-doc"]')
    .click();
  await view.getByRole("button", { name: "在画布中定位", exact: true }).click();
  await expect(view).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "画布路径" })).toContainText(
    "深层归档",
  );
  await expect(page.locator(".card.selected")).toContainText("深层记录.txt");

  // Switch back to tree via settings and return via settings menu
  await openSettings(page);
  await page.getByRole("button", { name: "文件树视图", exact: true }).click();
  await expect(view).toBeVisible();
  await openSettings(page);
  await page.getByRole("button", { name: "画布视图", exact: true }).click();
  await expect(view).toHaveCount(0);
});

test("supports English locale and dark theme in file tree view", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  const settings = await openSettingsDialog(page, "偏好设置");
  await settings.getByRole("slider", { name: "语言", exact: true }).press("End");
  await settings
    .getByRole("slider", { name: "Appearance", exact: true })
    .press("Home");
  await settings
    .getByRole("slider", { name: "Appearance", exact: true })
    .press("ArrowRight");
  await settings.getByRole("button", { name: "Close settings", exact: true }).click();
  await openSettings(page);
  await page
    .locator(".settings-popover")
    .getByRole("button", { name: "File tree view", exact: true })
    .click();

  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByTestId("file-tree-view")).toBeVisible();
  await expect(
    page.getByRole("tree", { name: "Component file tree", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Switch view", exact: true }),
  ).toHaveCount(0);
  await openSettings(page);
  await expect(
    page
      .getByRole("dialog", { name: "Settings", exact: true })
      .getByRole("button", { name: "Canvas view", exact: true }),
  ).toBeVisible();
});
