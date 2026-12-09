import { expect, test, type Page } from "@playwright/test";
import { openSettings } from "./settings-helper.mjs";

async function create(page: Page) {
  await page.goto("/");
  await page.locator(".canvas").click({
    button: "right",
    position: { x: 140, y: 150 },
  });
  await page.getByRole("menuitem", { name: "新建图表", exact: true }).hover();
  await page.getByRole("menuitem", { name: "流程图", exact: true }).click();
  await page.locator(".card-flowchart").dblclick();
  const editor = page.getByRole("dialog", { name: "编辑流程图" });
  await expect(editor).toBeVisible();
  return editor;
}

test("canvas-unified flowchart: inline edit, drag/resize, magnetic ports, connection style menu, quick-extend, auto-layout, and reload persistence", async ({
  page,
}) => {
  const editor = await create(page);
  const canvas = editor.locator(".flow-canvas-surface");
  const node = (name: string) =>
    canvas.locator(".flow-node-card").filter({ hasText: name }).first();
  const nodes = editor.locator("[data-flow-node]");
  const edges = editor.locator(".connection-layer g[data-connection-id]");
  await expect(nodes).toHaveCount(5);
  await expect(edges).toHaveCount(5);

  const stage = (await canvas.boundingBox())!;
  const dbTool = editor
    .getByRole("toolbar", { name: "流程图工具" })
    .getByRole("button", { name: "数据库", exact: true });
  const dbBox = (await dbTool.boundingBox())!;
  await page.mouse.move(dbBox.x + dbBox.width / 2, dbBox.y + dbBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(stage.x + stage.width - 130, stage.y + 150, {
    steps: 8,
  });
  await page.mouse.up();
  await expect(nodes).toHaveCount(6);

  await node("数据库").dblclick();
  const nodeEditor = editor.getByRole("textbox", { name: "节点文字" });
  await expect(nodeEditor).toBeFocused();
  await nodeEditor.fill("归档");
  await nodeEditor.press("Enter");
  await expect(node("归档")).toBeVisible();

  const before = (await node("归档").boundingBox())!;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2 + 70, {
    steps: 6,
  });
  await page.mouse.up();
  const after = (await node("归档").boundingBox())!;
  expect(after.y - before.y).toBeGreaterThan(30);

  const resize = node("归档").locator('[data-flow-resize="se"]');
  const resizeBox = (await resize.boundingBox())!;
  await page.mouse.move(
    resizeBox.x + resizeBox.width / 2,
    resizeBox.y + resizeBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    resizeBox.x + resizeBox.width / 2 + 40,
    resizeBox.y + resizeBox.height / 2 + 20,
    { steps: 5 },
  );
  await page.mouse.up();
  expect((await node("归档").boundingBox())!.width).toBeGreaterThan(
    after.width + 15,
  );

  // Magnetic drag from 返回修改's east port to 归档
  await node("返回修改").hover();
  const portE = node("返回修改").locator('[data-flow-port="e"]');
  const portBox = (await portE.boundingBox())!;
  const archiveBox = (await node("归档").boundingBox())!;
  await page.mouse.move(
    portBox.x + portBox.width / 2,
    portBox.y + portBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(archiveBox.x + 6, archiveBox.y + archiveBox.height / 2, {
    steps: 8,
  });
  await page.mouse.up();
  await expect(edges).toHaveCount(6);

  // Double-click newly selected edge or press F2 to edit inline label
  await page.keyboard.press("F2");
  const labelInput = editor.getByRole("textbox", { name: "连线文字" });
  await expect(labelInput).toBeFocused();
  await labelInput.fill("待复查");
  await labelInput.press("Enter");
  const labelPill = editor.locator(".connection-label", { hasText: "待复查" });
  await expect(labelPill).toBeVisible();

  // Drag label pill along path and confirm it moves along the connection
  const labelBefore = (await labelPill.boundingBox())!;
  await page.mouse.move(
    labelBefore.x + labelBefore.width / 2,
    labelBefore.y + labelBefore.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    labelBefore.x + labelBefore.width / 2 + 60,
    labelBefore.y + labelBefore.height / 2 - 75,
    { steps: 6 },
  );
  await page.mouse.up();
  const labelAfter = (await labelPill.boundingBox())!;
  expect(labelAfter.x).toBeGreaterThan(labelBefore.x + 12);

  // Right-click connection label to open ConnectionStyleMenu and switch to curve + both arrowheads
  await labelPill.click({ button: "right" });
  await editor.getByRole("menuitemradio", { name: "曲线" }).click();
  const lastEdgePath = edges.last().locator(".connection-path");
  await expect(lastEdgePath).toHaveAttribute("d", /^M .* C /);
  await labelPill.click({ button: "right" });
  await editor.getByRole("menuitemradio", { name: "双向箭头" }).click();

  // Click south port on 归档 directly (quick-extend) to auto-create & connect next step
  await node("归档").hover();
  await node("归档").locator('[data-flow-port="s"]').click();
  await expect(nodes).toHaveCount(7);
  await expect(edges).toHaveCount(7);
  await page.keyboard.press("Escape");

  // Duplicate selected node with Cmd/Ctrl+D then undo back
  await page.keyboard.press("ControlOrMeta+d");
  await expect(nodes).toHaveCount(8);
  await editor.getByRole("button", { name: "撤销", exact: true }).click();
  await expect(nodes).toHaveCount(7);

  // Undo & Redo quick-extend
  await editor.getByRole("button", { name: "撤销", exact: true }).click();
  await expect(nodes).toHaveCount(6);
  await expect(edges).toHaveCount(6);
  await editor.getByRole("button", { name: "重做", exact: true }).click();
  await expect(nodes).toHaveCount(7);
  await editor.getByRole("button", { name: "撤销", exact: true }).click();
  await expect(nodes).toHaveCount(6);

  // Auto-layout LR via canvas context menu and verify undoable
  await canvas.click({
    button: "right",
    position: { x: 24, y: 80 },
  });
  await editor.getByRole("menuitem", { name: "整理布局", exact: true }).hover();
  await editor.getByRole("menuitem", { name: "横向整理", exact: true }).click();
  const startX = (await node("开始").boundingBox())!.x;
  const finishX = (await node("结束").boundingBox())!.x;
  expect(finishX).toBeGreaterThan(startX + 100);
  await editor.getByRole("button", { name: "撤销", exact: true }).click();

  // Save, verify preview & reload persistence
  await editor.getByRole("button", { name: "保存图表", exact: true }).click();
  const card = page.locator(".card-flowchart");
  await expect(card.locator(".flow-preview")).toContainText("待复查");
  await expect(page.locator(".save-indicator")).toHaveAttribute(
    "data-state",
    "已保存至本地",
  );

  await page.reload();
  await expect(card.locator(".flow-preview")).toContainText("待复查");
  await card.dblclick();
  await expect(node("归档")).toBeVisible();
  await expect(
    editor
      .locator(".connection-layer g[data-connection-id]")
      .last()
      .locator(".connection-path"),
  ).toHaveAttribute("d", /^M .* C /);

  // Cancel discards unsaved changes
  await node("归档").click();
  await page.keyboard.press("Delete");
  await expect(nodes).toHaveCount(5);
  await editor.getByRole("button", { name: "取消", exact: true }).click();
  await card.dblclick();
  await expect(nodes).toHaveCount(6);
});

test("marquee multi-select moves nodes together and aligns them", async ({
  page,
}) => {
  const editor = await create(page);
  const canvas = editor.locator(".flow-canvas-surface");
  const startBox = (await canvas
    .locator(".flow-node-card")
    .filter({ hasText: "开始" })
    .boundingBox())!;
  const taskBox = (await canvas
    .locator(".flow-node-card")
    .filter({ hasText: "处理步骤" })
    .boundingBox())!;

  // Marquee select 开始 and 处理步骤
  const left = Math.min(startBox.x, taskBox.x) - 24;
  const top = startBox.y - 24;
  const right = Math.max(startBox.x + startBox.width, taskBox.x + taskBox.width) + 24;
  const bottom = taskBox.y + taskBox.height + 16;
  await page.mouse.move(left, top);
  await page.mouse.down();
  await page.mouse.move(right, bottom, { steps: 6 });
  await page.mouse.up();

  const bulkBar = editor.getByRole("toolbar", { name: "批量操作" });
  await expect(bulkBar).toBeVisible();

  await bulkBar.getByRole("button", { name: "左对齐", exact: true }).click();
  const alignedStart = (await canvas
    .locator(".flow-node-card")
    .filter({ hasText: "开始" })
    .boundingBox())!;
  const alignedTask = (await canvas
    .locator(".flow-node-card")
    .filter({ hasText: "处理步骤" })
    .boundingBox())!;
  expect(Math.abs(alignedStart.x - alignedTask.x)).toBeLessThan(2);

  // Drag one selected node and confirm the other moves in lockstep
  await page.mouse.move(
    alignedStart.x + alignedStart.width / 2,
    alignedStart.y + alignedStart.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    alignedStart.x + alignedStart.width / 2 + 60,
    alignedStart.y + alignedStart.height / 2,
    { steps: 5 },
  );
  await page.mouse.up();
  const movedTask = (await canvas
    .locator(".flow-node-card")
    .filter({ hasText: "处理步骤" })
    .boundingBox())!;
  expect(movedTask.x - alignedTask.x).toBeGreaterThan(40);
});

test("a flowchart survives a component ZIP export and import", async ({
  page,
}) => {
  const editor = await create(page);
  await editor
    .getByRole("toolbar", { name: "流程图工具" })
    .getByRole("button", { name: "文档", exact: true })
    .click();
  await editor
    .locator(".flow-node-card")
    .filter({ hasText: "文档" })
    .last()
    .dblclick();
  const nodeEditor = editor.getByRole("textbox", { name: "节点文字" });
  await nodeEditor.fill("审核记录");
  await nodeEditor.press("Enter");
  await editor.getByRole("button", { name: "保存图表", exact: true }).click();
  const card = page.locator(".card-flowchart");
  await expect(card.locator(".flow-preview")).toContainText("审核记录");
  await openSettings(page);
  await page.getByRole("button", { name: "导出", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "组件压缩包", exact: true }).click();
  const archive = await download;
  await page.getByTestId("import").setInputFiles({
    name: archive.suggestedFilename(),
    mimeType: "application/zip",
    buffer: await readDownload(archive),
  });
  await expect(card).toHaveCount(2);
  await expect(card.last().locator(".flow-preview")).toContainText("审核记录");
  await card.last().dblclick();
  await expect(editor.locator("[data-flow-node]")).toHaveCount(6);
});

async function readDownload(download: import("@playwright/test").Download) {
  const buffers: Buffer[] = [];
  for await (const chunk of (await download.createReadStream())!)
    buffers.push(chunk);
  return Buffer.concat(buffers);
}
