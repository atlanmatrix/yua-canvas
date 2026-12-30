import { expect, test, type Page } from "@playwright/test";
import { deflateSync, strToU8 } from "fflate";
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
  const editor = page.locator("main[data-flowchart-mode]");
  await expect(editor).toBeVisible();
  await expect(editor).toHaveAttribute("data-flowchart-mode", "active");
  return editor;
}

test("canvas-unified flowchart: inline edit, drag/resize, magnetic ports, connection style menu, quick-extend, auto-layout, and reload persistence", async ({
  page,
}) => {
  const editor = await create(page);
  const canvas = page.locator(".canvas");
  const node = (name: string) =>
    editor.locator(".flow-node-card").filter({ hasText: name }).first();
  const nodes = editor.locator("[data-flow-node]");
  const edges = editor.locator(
    ".flow-inline-stage .connection-layer g[data-connection-id]",
  );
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

  // Exit, verify live-synced preview & reload persistence
  await editor.getByRole("button", { name: "退出", exact: true }).click();
  await expect(editor).toHaveCount(0);
  const card = page.locator(".card-flowchart");
  await expect(card.locator(".flow-preview")).toContainText("待复查");
  await expect(page.locator(".save-indicator")).toHaveAttribute(
    "data-state",
    "已保存至本地",
  );

  await page.reload();
  await expect(card.locator(".flow-preview")).toContainText("待复查");
  await card.dblclick();
  await expect(editor).toBeVisible();
  await expect(editor).toHaveAttribute("data-flowchart-mode", "active");
  await expect(node("归档")).toBeVisible();
  await expect(
    editor
      .locator(".flow-inline-stage .connection-layer g[data-connection-id]")
      .last()
      .locator(".connection-path"),
  ).toHaveAttribute("d", /^M .* C /);

  // Deleting inside flowchart mode can be undone before double-ESC exit
  await node("归档").click();
  await page.keyboard.press("Delete");
  await expect(nodes).toHaveCount(5);
  await editor.getByRole("button", { name: "撤销", exact: true }).click();
  await expect(nodes).toHaveCount(6);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);
  await card.dblclick();
  await expect(editor).toHaveAttribute("data-flowchart-mode", "active");
  await expect(nodes).toHaveCount(6);
});

test("marquee multi-select moves nodes together and aligns them", async ({
  page,
}) => {
  const editor = await create(page);
  const canvas = page.locator(".canvas");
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

test("a flowchart survives a canvas JSON export and import", async ({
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
  await editor.getByRole("button", { name: "退出", exact: true }).click();
  await expect(editor).toHaveCount(0);
  const card = page.locator(".card-flowchart");
  await expect(card.locator(".flow-preview")).toContainText("审核记录");
  await openSettings(page);
  const download = page.waitForEvent("download");
  await page
    .locator(".settings-popover")
    .getByRole("button", { name: "导出", exact: true })
    .click();
  const archive = await download;
  await page.getByTestId("import").setInputFiles({
    name: archive.suggestedFilename(),
    mimeType: "application/json",
    buffer: await readDownload(archive),
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  await expect(card).toHaveCount(1);
  await expect(card.first().locator(".flow-preview")).toContainText("审核记录");
  await card.first().dblclick();
  await expect(editor).toBeVisible();
  await expect(editor).toHaveAttribute("data-flowchart-mode", "active");
  await expect(editor.locator("[data-flow-node]")).toHaveCount(6);
});

test("draw.io export and import round-trips shapes, labels, curve/arrow styles, undo/redo, and persistence", async ({
  page,
}) => {
  const editor = await create(page);
  const canvas = page.locator(".canvas");
  const node = (name: string) =>
    editor.locator(".flow-node-card").filter({ hasText: name }).first();
  const nodes = editor.locator("[data-flow-node]");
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
  await nodeEditor.fill("订单库");
  await nodeEditor.press("Enter");
  await expect(node("订单库")).toBeVisible();

  await node("返回修改").hover();
  const portE = node("返回修改").locator('[data-flow-port="e"]');
  const portBox = (await portE.boundingBox())!;
  const orderBox = (await node("订单库").boundingBox())!;
  await page.mouse.move(
    portBox.x + portBox.width / 2,
    portBox.y + portBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(orderBox.x + 6, orderBox.y + orderBox.height / 2, {
    steps: 8,
  });
  await page.mouse.up();

  await page.keyboard.press("F2");
  const labelInput = editor.getByRole("textbox", { name: "连线文字" });
  await labelInput.fill("同步");
  await labelInput.press("Enter");
  const syncLabel = editor.locator(".connection-label", { hasText: "同步" });
  await expect(syncLabel).toBeVisible();

  await syncLabel.click({ button: "right" });
  await editor.getByRole("menuitemradio", { name: "曲线" }).click();
  await syncLabel.click({ button: "right" });
  await editor.getByRole("menuitemradio", { name: "双向箭头" }).click();

  const dlPromise = page.waitForEvent("download");
  await editor.getByRole("button", { name: "导出 draw.io", exact: true }).click();
  const download = await dlPromise;
  expect(download.suggestedFilename()).toMatch(/\.drawio$/);
  const xml = (await readDownload(download)).toString("utf8");
  expect(xml).toContain("<mxfile");
  expect(xml).toContain("<mxGraphModel");
  expect(xml).toContain("订单库");
  expect(xml).toContain("同步");
  expect(xml).toContain("shape=cylinder3");
  expect(xml).toContain("curved=1");
  expect(xml).toContain("startArrow=classic");

  await editor.getByRole("button", { name: "整理与模板", exact: true }).click();
  await editor.getByRole("menuitem", { name: "空白画布", exact: true }).click();
  await expect(nodes).toHaveCount(0);

  await editor.getByTestId("flow-drawio-import").setInputFiles({
    name: "roundtrip.drawio",
    mimeType: "application/xml",
    buffer: Buffer.from(xml, "utf8"),
  });
  await expect(nodes).toHaveCount(6);
  await expect(node("订单库")).toBeVisible();
  await expect(editor.locator(".connection-label", { hasText: "同步" })).toBeVisible();
  await expect(
    editor.locator(
      ".flow-inline-stage .connection-layer .connection-path[d^='M '][d*=' C ']",
    ),
  ).toHaveCount(1);

  await editor.getByRole("button", { name: "撤销", exact: true }).click();
  await expect(nodes).toHaveCount(0);
  await editor.getByRole("button", { name: "重做", exact: true }).click();
  await expect(nodes).toHaveCount(6);

  await editor.getByRole("button", { name: "退出", exact: true }).click();
  await expect(editor).toHaveCount(0);
  const card = page.locator(".card-flowchart");
  await expect(card.locator(".flow-preview")).toContainText("订单库");
  await expect(card.locator(".flow-preview")).toContainText("同步");
  await expect(page.locator(".save-indicator")).toHaveAttribute(
    "data-state",
    "已保存至本地",
  );

  await page.reload();
  await expect(card.locator(".flow-preview")).toContainText("订单库");
  await expect(card.locator(".flow-preview")).toContainText("同步");
});

test("imports compressed draw.io XML, multi-KB .drawio.svg, and rejects invalid draw.io safely", async ({
  page,
}) => {
  const editor = await create(page);
  const nodes = editor.locator("[data-flow-node]");
  const node = (name: string) =>
    editor.locator(".flow-node-card").filter({ hasText: name }).first();

  const innerModel = [
    '<mxGraphModel dx="1000" dy="600" grid="1" gridSize="8"><root>',
    '<mxCell id="0" />',
    '<mxCell id="1" parent="0" />',
    '<mxCell id="grp1" value="" style="group" vertex="1" connectable="0" parent="1"><mxGeometry x="100" y="80" width="260" height="140" as="geometry" /></mxCell>',
    '<object id="step1" label="&lt;b&gt;提交&lt;/b&gt;&lt;br&gt;申请"><mxCell style="rounded=1;arcSize=50;html=1;fillColor=#d5e8d4;" vertex="1" parent="grp1"><mxGeometry x="20" y="30" width="140" height="52" as="geometry" /></mxCell></object>',
    '<mxCell id="step2" value="审批通过?" style="rhombus;whiteSpace=wrap;html=0;" vertex="1" parent="1"><mxGeometry x="360" y="100" width="140" height="72" as="geometry" /></mxCell>',
    '<mxCell id="e1" value="" style="edgeStyle=orthogonalEdgeStyle;html=1;endArrow=classic;" edge="1" parent="1" source="step1" target="step2"><mxGeometry relative="1" as="geometry" /></mxCell>',
    '<mxCell id="e1lbl" value="提交审核" style="edgeLabel;html=1;align=center;verticalAlign=middle;" vertex="1" connectable="0" parent="e1"><mxGeometry x="0.2" relative="1" as="geometry" /></mxCell>',
    "</root></mxGraphModel>",
  ].join("");
  const payload = Buffer.from(
    deflateSync(strToU8(encodeURIComponent(innerModel))),
  ).toString("base64");
  const compressedDrawio = `<mxfile host="test"><diagram id="d1" name="Compressed">${payload}</diagram></mxfile>`;

  await editor.getByTestId("flow-drawio-import").setInputFiles({
    name: "compressed.drawio",
    mimeType: "application/xml",
    buffer: Buffer.from(compressedDrawio, "utf8"),
  });
  await expect(nodes).toHaveCount(2);
  await expect(node("提交")).toContainText("申请");
  await expect(node("审批通过?")).toBeVisible();
  const step1Box = (await node("提交").boundingBox())!;
  const step2Box = (await node("审批通过?").boundingBox())!;
  expect(step1Box.x).toBeLessThan(step2Box.x);
  await expect(editor.locator(".connection-label", { hasText: "提交审核" })).toBeVisible();

  const paddingComment = `<!-- ${"p".repeat(5200)} -->`;
  const embeddedMxfile = [
    `<mxfile host="svg-test">${paddingComment}`,
    '<diagram id="s1" name="SvgFlow"><mxGraphModel><root>',
    '<mxCell id="0" /><mxCell id="1" parent="0" />',
    '<mxCell id="s-a" value="SVG起点" style="rounded=1;arcSize=50;" vertex="1" parent="1"><mxGeometry x="80" y="100" width="120" height="48" as="geometry" /></mxCell>',
    '<mxCell id="s-b" value="SVG终点" style="rounded=1;arcSize=14;" vertex="1" parent="1"><mxGeometry x="320" y="100" width="120" height="48" as="geometry" /></mxCell>',
    '<mxCell id="s-e" value="SVG连线" style="edgeStyle=orthogonalEdgeStyle;endArrow=classic;" edge="1" parent="1" source="s-a" target="s-b"><mxGeometry relative="1" as="geometry" /></mxCell>',
    "</root></mxGraphModel></diagram></mxfile>",
  ].join("");
  const escapedContent = embeddedMxfile
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  expect(escapedContent.length).toBeGreaterThan(5000);
  const drawioSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" content="${escapedContent}"><rect width="400" height="200" fill="#fff"/></svg>`;

  await editor.getByTestId("flow-drawio-import").setInputFiles({
    name: "diagram.drawio.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from(drawioSvg, "utf8"),
  });
  await expect(nodes).toHaveCount(2);
  await expect(node("SVG起点")).toBeVisible();
  await expect(node("SVG终点")).toBeVisible();
  await expect(editor.locator(".connection-label", { hasText: "SVG连线" })).toBeVisible();

  await editor.getByTestId("flow-drawio-import").setInputFiles({
    name: "broken.drawio",
    mimeType: "application/xml",
    buffer: Buffer.from("<not-drawio/>", "utf8"),
  });
  const alert = page.getByTestId("canvas-toast");
  await expect(alert).toBeVisible();
  await expect(alert).toHaveAttribute("role", "status");
  await expect(alert).toHaveAttribute("data-tone", "error");
  await expect(alert).toContainText("无法解析 draw.io 文件");
  await expect(nodes).toHaveCount(2);
  await expect(node("SVG起点")).toBeVisible();
  await alert.getByRole("button", { name: "关闭提示", exact: true }).click();
  await expect(alert).toHaveCount(0);
});

test("uploads .drawio and .xml onto the main canvas as flowchart cards and exports single flowchart as .drawio", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();

  const makeDrawio = (a: string, b: string, edgeLabel: string) =>
    [
      '<mxfile host="yua-test"><diagram id="d1" name="Flow"><mxGraphModel><root>',
      '<mxCell id="0" /><mxCell id="1" parent="0" />',
      `<mxCell id="n1" value="${a}" style="rounded=1;arcSize=14;" vertex="1" parent="1"><mxGeometry x="80" y="100" width="120" height="48" as="geometry" /></mxCell>`,
      `<mxCell id="n2" value="${b}" style="rounded=1;arcSize=14;" vertex="1" parent="1"><mxGeometry x="300" y="100" width="120" height="48" as="geometry" /></mxCell>`,
      `<mxCell id="e1" value="${edgeLabel}" style="edgeStyle=orthogonalEdgeStyle;endArrow=classic;" edge="1" parent="1" source="n1" target="n2"><mxGeometry relative="1" as="geometry" /></mxCell>`,
      "</root></mxGraphModel></diagram></mxfile>",
    ].join("");

  await page.getByTestId("files").setInputFiles({
    name: "order-flow.drawio",
    mimeType: "application/xml",
    buffer: Buffer.from(makeDrawio("下单节点", "发货节点", "已付款"), "utf8"),
  });
  const flowCards = page.locator(".card-flowchart");
  await expect(flowCards).toHaveCount(1);
  await expect(flowCards.first().locator(".flow-preview")).toContainText("下单节点");
  await expect(flowCards.first().locator(".flow-preview")).toContainText("已付款");

  await flowCards.first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "导出", exact: true }).click();
  const exportMenu = page.getByRole("menu", { name: "导出格式", exact: true });
  const drawioOption = exportMenu.getByRole("menuitem", {
    name: "draw.io (.drawio)",
    exact: true,
  });
  await expect(drawioOption).toBeVisible();
  const dlPromise = page.waitForEvent("download");
  await drawioOption.click();
  const downloaded = await dlPromise;
  expect(downloaded.suggestedFilename()).toMatch(
    /^流程图-order-flow-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.drawio$/,
  );
  const downloadedXml = (await readDownload(downloaded)).toString("utf8");
  expect(downloadedXml).toContain("<mxfile");
  expect(downloadedXml).toContain("下单节点");

  const plainSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="#2563eb"/></svg>';
  await page.getByTestId("files").setInputFiles({
    name: "plain.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from(plainSvg, "utf8"),
  });
  const imageCards = page.locator(".card-image");
  await expect(imageCards).toHaveCount(1);
  await expect(flowCards).toHaveCount(1);

  await imageCards.first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "导出", exact: true }).click();
  await expect(
    page
      .getByRole("menu", { name: "导出格式", exact: true })
      .getByRole("menuitem", { name: "draw.io (.drawio)", exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByTestId("import").setInputFiles({
    name: "pipeline.xml",
    mimeType: "application/xml",
    buffer: Buffer.from(makeDrawio("构建", "发布", "通过"), "utf8"),
  });
  await expect(flowCards).toHaveCount(2);
  await expect(flowCards.nth(1).locator(".flow-preview")).toContainText("构建");

  await page.getByTestId("import").setInputFiles({
    name: "broken.drawio",
    mimeType: "application/xml",
    buffer: Buffer.from("<not-drawio/>", "utf8"),
  });
  const toast = page.locator(".toast.toast-error");
  await expect(toast).toBeVisible();
  await expect(toast).toContainText("无法解析 draw.io 文件");
  await expect(flowCards).toHaveCount(2);
});

test("double-clicking a flowchart switches the main canvas in place into flowchart mode with nonlinear camera animation, live persistence, and double-ESC exit", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator(".canvas").click({
    button: "right",
    position: { x: 180, y: 180 },
  });
  await page.getByRole("menuitem", { name: "新建图表", exact: true }).hover();
  await page.getByRole("menuitem", { name: "流程图", exact: true }).click();
  const card = page.locator(".card-flowchart");
  await expect(card).toBeVisible();

  const beforeState = await page.evaluate(() => {
    const canvas = document.querySelector(".canvas") as HTMLElement | null;
    const world = document.querySelector(".world") as HTMLElement | null;
    (window as unknown as Record<string, unknown>).__flowCanvasBefore = canvas;
    (window as unknown as Record<string, unknown>).__flowWorldBefore = world;
    return {
      worldTransform: world?.style.transform ?? "",
    };
  });

  await card.dblclick();
  const enteringStage = page.locator(
    'main[data-flowchart-mode="entering"] .flow-inline-stage',
  );
  await enteringStage.waitFor({ state: "attached" });
  const enteringCheck = await page.evaluate(() => {
    const main = document.querySelector("main") as HTMLElement | null;
    const stage = document.querySelector(".flow-inline-stage") as HTMLElement | null;
    return {
      stageTiming: stage ? getComputedStyle(stage).transitionTimingFunction : "",
      mainOpacity: main ? getComputedStyle(main).opacity : "",
      mainVisibility: main ? getComputedStyle(main).visibility : "",
      mainFilter: main ? getComputedStyle(main).filter : "",
      flowSpaceCount: document.querySelectorAll(".flow-space").length,
    };
  });
  expect(enteringCheck.stageTiming).toMatch(/cubic-bezier/);
  expect(enteringCheck.mainOpacity).toBe("1");
  expect(enteringCheck.mainVisibility).toBe("visible");
  expect(enteringCheck.mainFilter).toBe("none");
  expect(enteringCheck.flowSpaceCount).toBe(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const editor = page.locator("main[data-flowchart-mode]");
  await expect(editor).toHaveAttribute("data-flowchart-mode", "active");
  await expect(page.locator(".bottom-tools")).toHaveAttribute(
    "data-flowchart",
    "true",
  );
  await expect(page.locator(".zoom-controls")).toBeVisible();

  const activeState = await page.evaluate(() => {
    const canvas = document.querySelector(".canvas") as HTMLElement | null;
    const world = document.querySelector(".world") as HTMLElement | null;
    const w = window as unknown as Record<string, unknown>;
    return {
      sameCanvas: canvas === w.__flowCanvasBefore,
      sameWorld: world === w.__flowWorldBefore,
      worldTransform: world?.style.transform ?? "",
    };
  });
  expect(activeState.sameCanvas).toBe(true);
  expect(activeState.sameWorld).toBe(true);
  expect(activeState.worldTransform).not.toBe(beforeState.worldTransform);

  const nodes = editor.locator("[data-flow-node]");
  await editor
    .getByRole("toolbar", { name: "流程图工具" })
    .getByRole("button", { name: "数据库", exact: true })
    .click();
  await expect(nodes).toHaveCount(6);

  // First Escape clears the newly created node selection without arming exit
  await page.keyboard.press("Escape");
  await expect(editor).toBeVisible();
  await expect(editor.locator(".flow-exit-hint")).toHaveCount(0);

  // Idle first Escape arms exit and shows hint without leaving the mode
  await page.keyboard.press("Escape");
  await expect(editor).toBeVisible();
  await expect(editor.getByRole("status")).toContainText("再按一次 Esc 退出");

  // Pointer interaction on the canvas disarms the exit state
  await page.locator(".canvas").click({ position: { x: 24, y: 80 } });
  await expect(editor.locator(".flow-exit-hint")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(editor).toBeVisible();
  await expect(editor.getByRole("status")).toContainText("再按一次 Esc 退出");

  // Waiting past the arm window also disarms exit
  await page.waitForTimeout(1300);
  await expect(editor.locator(".flow-exit-hint")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(editor).toBeVisible();
  await expect(editor.getByRole("status")).toContainText("再按一次 Esc 退出");

  // Second consecutive Escape exits smoothly, restores camera transform, and keeps edits undoable as one step
  await page.keyboard.press("Escape");
  await expect(editor).toHaveCount(0);
  await expect(card.locator(".flow-preview")).toContainText("数据库");
  const restoredTransform = await page.evaluate(() => {
    const world = document.querySelector(".world") as HTMLElement | null;
    return world?.style.transform ?? "";
  });
  expect(restoredTransform).toBe(beforeState.worldTransform);

  await page.keyboard.press("ControlOrMeta+z");
  await expect(card.locator(".flow-preview")).not.toContainText("数据库");
});

async function readDownload(download: import("@playwright/test").Download) {
  const buffers: Buffer[] = [];
  for await (const chunk of (await download.createReadStream())!)
    buffers.push(chunk);
  return Buffer.concat(buffers);
}

test("unified top-right exit and port/endpoint visibility on element borders", async ({
  page,
}) => {
  const editor = await create(page);
  const node = (name: string) =>
    editor.locator(".flow-node-card").filter({ hasText: name }).first();

  // Top-left nav is removed; only top-right exit remains
  await expect(editor.locator(".flow-top-nav")).toHaveCount(0);
  await expect(
    editor.locator(".floating-top").getByRole("button", { name: /返回画布/ }),
  ).toHaveCount(0);

  // Move pointer away from all nodes and edges
  await page.mouse.move(10, 10);
  await expect(editor.locator(".connection-reconnect")).toHaveCount(0);

  const defaultPortStates = await editor.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>(
        ".flow-node-card > .connection-port",
      ),
    ).map((el) => {
      const st = getComputedStyle(el);
      return { opacity: st.opacity, pointerEvents: st.pointerEvents };
    }),
  );
  expect(defaultPortStates.length).toBeGreaterThan(0);
  for (const state of defaultPortStates) {
    expect(state.opacity).toBe("0");
    expect(state.pointerEvents).toBe("none");
  }

  // Selecting a node without hovering keeps ports hidden
  await node("处理步骤").click();
  await page.mouse.move(10, 10);
  await expect(node("处理步骤").locator('[data-flow-port="n"]')).toHaveCSS(
    "opacity",
    "0",
  );
  const selectedHiddenPorts = await node("处理步骤").evaluate((el) =>
    Array.from(el.querySelectorAll<HTMLElement>(":scope > .connection-port")).map(
      (port) => getComputedStyle(port).opacity,
    ),
  );
  expect(selectedHiddenPorts).toEqual(["0", "0", "0", "0"]);

  // Hovering a process node reveals only its ports, centered on borders
  await node("处理步骤").hover();
  await expect(node("处理步骤").locator('[data-flow-port="n"]')).toHaveCSS(
    "opacity",
    "1",
  );
  await expect(node("开始").locator('[data-flow-port="n"]')).toHaveCSS(
    "opacity",
    "0",
  );
  const hoveredPorts = await node("处理步骤").evaluate((el) => {
    const box = el.getBoundingClientRect();
    return Array.from(
      el.querySelectorAll<HTMLElement>(":scope > .connection-port"),
    ).map((port) => {
      const r = port.getBoundingClientRect();
      return {
        side: port.dataset.flowPort,
        opacity: getComputedStyle(port).opacity,
        cx: r.left + r.width / 2,
        cy: r.top + r.height / 2,
        boxLeft: box.left,
        boxTop: box.top,
        boxWidth: box.width,
        boxHeight: box.height,
      };
    });
  });
  for (const p of hoveredPorts) {
    expect(p.opacity).toBe("1");
    if (p.side === "n") {
      expect(Math.abs(p.cx - (p.boxLeft + p.boxWidth / 2))).toBeLessThan(2);
      expect(Math.abs(p.cy - p.boxTop)).toBeLessThan(2);
    } else if (p.side === "e") {
      expect(Math.abs(p.cx - (p.boxLeft + p.boxWidth))).toBeLessThan(2);
      expect(Math.abs(p.cy - (p.boxTop + p.boxHeight / 2))).toBeLessThan(2);
    } else if (p.side === "s") {
      expect(Math.abs(p.cx - (p.boxLeft + p.boxWidth / 2))).toBeLessThan(2);
      expect(Math.abs(p.cy - (p.boxTop + p.boxHeight))).toBeLessThan(2);
    } else if (p.side === "w") {
      expect(Math.abs(p.cx - p.boxLeft)).toBeLessThan(2);
      expect(Math.abs(p.cy - (p.boxTop + p.boxHeight / 2))).toBeLessThan(2);
    }
  }
  const startPortOpacity = await node("开始")
    .locator('[data-flow-port="n"]')
    .evaluate((el) => getComputedStyle(el).opacity);
  expect(startPortOpacity).toBe("0");

  // Also check decision shape ports sit on diamond vertices, and document south port sits on curve
  await node("通过判断？").hover();
  await expect(node("通过判断？").locator('[data-flow-port="w"]')).toHaveCSS(
    "opacity",
    "1",
  );
  const decisionPorts = await node("通过判断？").evaluate((el) => {
    const box = el.getBoundingClientRect();
    return Array.from(
      el.querySelectorAll<HTMLElement>(":scope > .connection-port"),
    ).map((port) => {
      const r = port.getBoundingClientRect();
      return {
        side: port.dataset.flowPort,
        opacity: getComputedStyle(port).opacity,
        cx: r.left + r.width / 2,
        cy: r.top + r.height / 2,
        boxLeft: box.left,
        boxTop: box.top,
        boxWidth: box.width,
        boxHeight: box.height,
      };
    });
  });
  expect(decisionPorts.map((p) => p.opacity)).toEqual(["1", "1", "1", "1"]);
  const decW = decisionPorts.find((p) => p.side === "w")!;
  expect(Math.abs(decW.cx - decW.boxLeft)).toBeLessThan(2);

  // Switch a node to document and verify its bottom port sits cleanly on the document border curve
  await node("处理步骤").click();
  await node("处理步骤")
    .locator(".flow-node-toolbar")
    .getByRole("button", { name: "图形", exact: true })
    .click();
  await editor
    .locator(".flow-shape-popover")
    .getByRole("button", { name: "文档", exact: true })
    .click();
  await node("处理步骤").hover();
  await expect(node("处理步骤").locator('[data-flow-port="s"]')).toHaveCSS(
    "opacity",
    "1",
  );
  const docSouth = await node("处理步骤").evaluate((el) => {
    const box = el.getBoundingClientRect();
    const s = el.querySelector<HTMLElement>('[data-flow-port="s"]')!;
    const r = s.getBoundingClientRect();
    const h = Number((el as HTMLElement).style.height.replace("px", "")) || box.height;
    const zoom = box.height / h;
    const expectedInset = Math.min(12, h / 5) * 0.28 * zoom;
    return {
      cy: r.top + r.height / 2,
      expectedY: box.bottom - expectedInset,
    };
  });
  expect(Math.abs(docSouth.cy - docSouth.expectedY)).toBeLessThan(2);

  // Clear node selection & hover toolbar before clicking first edge
  await page.mouse.click(10, 10);
  await expect(editor.locator(".flow-node-card.selected")).toHaveCount(0);

  // Click first edge via screen coordinates computed from SVG CTM
  const edgeClick = await editor.evaluate(() => {
    const g = document.querySelector<SVGGElement>(
      ".flow-inline-stage .connection-layer g[data-connection-id]",
    )!;
    const path = g.querySelector<SVGPathElement>(".connection-path")!;
    const ctm = path.getScreenCTM()!;
    const pt = path.getPointAtLength(path.getTotalLength() * 0.5);
    const screen = new DOMPoint(pt.x, pt.y).matrixTransform(ctm);
    const startPt = path.getPointAtLength(0);
    const endPt = path.getPointAtLength(path.getTotalLength());
    const sScreen = new DOMPoint(startPt.x, startPt.y).matrixTransform(ctm);
    const eScreen = new DOMPoint(endPt.x, endPt.y).matrixTransform(ctm);
    return {
      id: g.dataset.connectionId!,
      x: screen.x,
      y: screen.y,
      sx: sScreen.x,
      sy: sScreen.y,
      ex: eScreen.x,
      ey: eScreen.y,
    };
  });

  await page.mouse.click(edgeClick.x, edgeClick.y);
  const handles = editor.locator(".connection-reconnect");
  await expect(handles).toHaveCount(2);

  // Both reconnect handles sit directly on path endpoints with zero translate offset
  const handleCheck = await editor.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>(".connection-reconnect")).map(
      (btn) => {
        const r = btn.getBoundingClientRect();
        const afterStyle = getComputedStyle(btn, "::after");
        return {
          cx: r.left + r.width / 2,
          cy: r.top + r.height / 2,
          afterTranslate: afterStyle.translate,
        };
      },
    ),
  );
  expect(handleCheck).toHaveLength(2);
  for (const h of handleCheck) {
    expect(h.afterTranslate).toMatch(/^(none|0px( 0px)?)$/);
  }
  expect(Math.abs(handleCheck[0].cx - edgeClick.sx)).toBeLessThan(2.5);
  expect(Math.abs(handleCheck[0].cy - edgeClick.sy)).toBeLessThan(2.5);
  expect(Math.abs(handleCheck[1].cx - edgeClick.ex)).toBeLessThan(2.5);
  expect(Math.abs(handleCheck[1].cy - edgeClick.ey)).toBeLessThan(2.5);

  // Unified top-right exit exits flowchart mode
  await editor.getByRole("button", { name: "退出", exact: true }).click();
  await expect(editor).toHaveCount(0);
});

test("selected edge shows grab cursor, drags perpendicularly without detaching endpoints, and persists", async ({
  page,
}) => {
  const editor = await create(page);

  // Start from blank canvas and create two offset process nodes for deterministic horizontal & vertical middle segments
  await editor.getByRole("button", { name: "整理与模板", exact: true }).click();
  await editor.getByRole("menuitem", { name: "空白画布", exact: true }).click();
  await expect(editor.locator("[data-flow-node]")).toHaveCount(0);

  const canvasBox = (await page.locator(".canvas").boundingBox())!;
  const processTool = editor
    .getByRole("toolbar", { name: "流程图工具" })
    .getByRole("button", { name: "处理步骤", exact: true });
  const toolBox = (await processTool.boundingBox())!;

  const dropProcess = async (tx: number, ty: number) => {
    await page.mouse.move(toolBox.x + toolBox.width / 2, toolBox.y + toolBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(tx, ty, { steps: 6 });
    await page.mouse.up();
  };

  await dropProcess(canvasBox.x + canvasBox.width * 0.34, canvasBox.y + canvasBox.height * 0.32);
  await dropProcess(canvasBox.x + canvasBox.width * 0.62, canvasBox.y + canvasBox.height * 0.66);
  const firstNode = editor.locator(".flow-node-card").nth(0);
  const secondNode = editor.locator(".flow-node-card").nth(1);

  // Connect A.s -> B.n to create an elbow edge with a horizontal middle segment
  await firstNode.hover();
  const sPort = (await firstNode.locator('[data-flow-port="s"]').boundingBox())!;
  const bBox = (await secondNode.boundingBox())!;
  await page.mouse.move(sPort.x + sPort.width / 2, sPort.y + sPort.height / 2);
  await page.mouse.down();
  await page.mouse.move(bBox.x + bBox.width / 2, bBox.y + 8, { steps: 6 });
  await page.mouse.up();

  const inspectElbowEdge = async () =>
    editor.evaluate(() => {
      const path = document.querySelector<SVGPathElement>(
        ".flow-inline-stage .connection-layer g[data-connection-id] .connection-path",
      )!;
      const hit = document.querySelector<SVGPathElement>(
        ".flow-inline-stage .connection-layer g[data-connection-id] .connection-hit",
      )!;
      const d = path.getAttribute("d") || "";
      const pts = d
        .replace(/^M\s*/, "")
        .split(/\s*L\s*/)
        .map((pair) => {
          const [x, y] = pair.trim().split(/\s+/).map(Number);
          return { x, y };
        });
      const ctm = path.getScreenCTM()!;
      const segs = pts.slice(0, -1).map((a, i) => {
        const b = pts[i + 1];
        const midWorld = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const midScreen = new DOMPoint(midWorld.x, midWorld.y).matrixTransform(ctm);
        return {
          i,
          a,
          b,
          horiz: Math.abs(b.y - a.y) < 1,
          vert: Math.abs(b.x - a.x) < 1,
          midScreen: { x: midScreen.x, y: midScreen.y },
        };
      });
      return {
        d,
        pts,
        segs,
        cursor: getComputedStyle(hit).cursor,
        draggable: hit.getAttribute("data-draggable"),
      };
    });

  // Edge is auto-selected on creation; check grab cursor and horizontal middle segment
  const beforeInfo = await inspectElbowEdge();
  expect(beforeInfo.draggable).toBe("true");
  const horizSeg = beforeInfo.segs.find((s) => s.i > 0 && s.i < beforeInfo.segs.length - 1 && s.horiz)!;
  expect(horizSeg).toBeTruthy();

  await page.mouse.move(horizSeg.midScreen.x, horizSeg.midScreen.y);
  const hoveredState = await inspectElbowEdge();
  expect(hoveredState.cursor).toBe("grab");

  // Drag horizontal segment vertically down by 44px without disconnecting endpoints
  await page.mouse.down();
  await page.mouse.move(horizSeg.midScreen.x + 16, horizSeg.midScreen.y + 44, { steps: 6 });
  await page.mouse.up();

  const afterDrag = await inspectElbowEdge();
  // All segments stay strictly orthogonal
  for (const seg of afterDrag.segs) {
    expect(seg.horiz || seg.vert).toBe(true);
  }
  // Start and end points stayed glued to exact node port positions
  expect(Math.abs(afterDrag.pts[0].x - beforeInfo.pts[0].x)).toBeLessThan(1);
  expect(Math.abs(afterDrag.pts[0].y - beforeInfo.pts[0].y)).toBeLessThan(1);
  expect(Math.abs(afterDrag.pts.at(-1)!.x - beforeInfo.pts.at(-1)!.x)).toBeLessThan(1);
  expect(Math.abs(afterDrag.pts.at(-1)!.y - beforeInfo.pts.at(-1)!.y)).toBeLessThan(1);
  const movedHorizSeg = afterDrag.segs.find(
    (s) => s.i > 0 && s.i < afterDrag.segs.length - 1 && s.horiz,
  )!;
  expect(movedHorizSeg.a.y - horizSeg.a.y).toBeGreaterThan(25);

  // Double-clicking selected edge still opens inline label editor
  await page.mouse.dblclick(movedHorizSeg.midScreen.x, movedHorizSeg.midScreen.y);
  const edgeLabelEditor = editor.getByRole("textbox", { name: "连线文字" });
  await expect(edgeLabelEditor).toBeFocused();
  await edgeLabelEditor.press("Escape");

  // Undo restores original path, Redo restores dragged path
  await page.keyboard.press("ControlOrMeta+z");
  const afterUndo = await inspectElbowEdge();
  expect(afterUndo.d).toBe(beforeInfo.d);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  const afterRedo = await inspectElbowEdge();
  expect(afterRedo.d).toBe(afterDrag.d);

  // Exit and verify reload persistence
  await editor.getByRole("button", { name: "退出", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.locator(".save-indicator")).toHaveAttribute(
    "data-state",
    "已保存至本地",
  );
  await page.reload();
  await page.locator(".card-flowchart").dblclick();
  await expect(editor).toHaveAttribute("data-flowchart-mode", "active");
  const afterReload = await inspectElbowEdge();
  expect(afterReload.d).toBe(afterDrag.d);

  // draw.io export & import round-trips edge waypoints
  const dlPromise = page.waitForEvent("download");
  await editor.getByRole("button", { name: "导出 draw.io", exact: true }).click();
  const dl = await dlPromise;
  const xml = (await readDownload(dl)).toString("utf8");
  expect(xml).toContain('<Array as="points">');

  await editor.getByTestId("flow-drawio-import").setInputFiles({
    name: "waypoints.drawio",
    mimeType: "application/xml",
    buffer: Buffer.from(xml, "utf8"),
  });
  const afterImport = await inspectElbowEdge();
  const importedHoriz = afterImport.segs.find(
    (s) => s.i > 0 && s.i < afterImport.segs.length - 1 && s.horiz,
  )!;
  expect(Math.abs(importedHoriz.a.y - movedHorizSeg.a.y)).toBeLessThan(2);

  // Also test dragging a vertical middle segment horizontally on an east -> west elbow edge
  const n0 = editor.locator(".flow-node-card").nth(0);
  const n1 = editor.locator(".flow-node-card").nth(1);
  await n0.hover();
  const ePort = (await n0.locator('[data-flow-port="e"]').boundingBox())!;
  const n1Box = (await n1.boundingBox())!;
  await page.mouse.move(ePort.x + ePort.width / 2, ePort.y + ePort.height / 2);
  await page.mouse.down();
  await page.mouse.move(n1Box.x + 6, n1Box.y + n1Box.height / 2, { steps: 6 });
  await page.mouse.up();

  const inspectSecondEdge = async () =>
    editor.evaluate(() => {
      const gs = document.querySelectorAll<SVGGElement>(
        ".flow-inline-stage .connection-layer g[data-connection-id]",
      );
      const g = gs[gs.length - 1]!;
      const path = g.querySelector<SVGPathElement>(".connection-path")!;
      const d = path.getAttribute("d") || "";
      const pts = d
        .replace(/^M\s*/, "")
        .split(/\s*L\s*/)
        .map((pair) => {
          const [x, y] = pair.trim().split(/\s+/).map(Number);
          return { x, y };
        });
      const ctm = path.getScreenCTM()!;
      const segs = pts.slice(0, -1).map((a, i) => {
        const b = pts[i + 1];
        const midScreen = new DOMPoint((a.x + b.x) / 2, (a.y + b.y) / 2).matrixTransform(ctm);
        return {
          i,
          a,
          b,
          horiz: Math.abs(b.y - a.y) < 1,
          vert: Math.abs(b.x - a.x) < 1,
          midScreen: { x: midScreen.x, y: midScreen.y },
        };
      });
      return { pts, segs };
    });

  const beforeVert = await inspectSecondEdge();
  const vertSeg = beforeVert.segs.find(
    (s) => s.i > 0 && s.i < beforeVert.segs.length - 1 && s.vert,
  )!;
  expect(vertSeg).toBeTruthy();
  await page.mouse.move(vertSeg.midScreen.x, vertSeg.midScreen.y);
  await page.mouse.down();
  await page.mouse.move(vertSeg.midScreen.x + 42, vertSeg.midScreen.y + 8, { steps: 6 });
  await page.mouse.up();

  const afterVertDrag = await inspectSecondEdge();
  for (const seg of afterVertDrag.segs) {
    expect(seg.horiz || seg.vert).toBe(true);
  }
  expect(Math.abs(afterVertDrag.pts[0].x - beforeVert.pts[0].x)).toBeLessThan(1);
  expect(Math.abs(afterVertDrag.pts[0].y - beforeVert.pts[0].y)).toBeLessThan(1);
  expect(Math.abs(afterVertDrag.pts.at(-1)!.x - beforeVert.pts.at(-1)!.x)).toBeLessThan(1);
  expect(Math.abs(afterVertDrag.pts.at(-1)!.y - beforeVert.pts.at(-1)!.y)).toBeLessThan(1);
  const movedVertSeg = afterVertDrag.segs.find(
    (s) => s.i > 0 && s.i < afterVertDrag.segs.length - 1 && s.vert,
  )!;
  expect(movedVertSeg.a.x - vertSeg.a.x).toBeGreaterThan(25);
});

test("node display styles: toolbar, bulk bar, top menu, card preview, reload, and draw.io round-trip", async ({
  page,
}) => {
  const editor = await create(page);
  const node = (name: string) =>
    editor.locator(".flow-node-card").filter({ hasText: name }).first();

  const selectNodeStyle = async (label: string, styleName: string) => {
    const target = node(label);
    await target.click();
    await target
      .locator(".flow-node-toolbar")
      .getByRole("button", { name: "风格", exact: true })
      .click();
    await target
      .locator(".flow-style-popover")
      .getByRole("button", { name: styleName, exact: true })
      .click();
  };

  // Switch individual nodes through all non-soft styles and check visuals
  await selectNodeStyle("开始", "实色");
  await expect(node("开始")).toHaveAttribute("data-flow-style", "solid");
  await expect(node("开始").locator(".flow-node-label")).toHaveCSS(
    "color",
    "rgb(255, 255, 255)",
  );

  await selectNodeStyle("处理步骤", "线框");
  await expect(node("处理步骤")).toHaveAttribute("data-flow-style", "outline");

  await selectNodeStyle("通过判断？", "虚线");
  await expect(node("通过判断？")).toHaveAttribute("data-flow-style", "dashed");
  const dashAttr = await node("通过判断？")
    .locator(".flow-node-svg polygon")
    .getAttribute("stroke-dasharray");
  expect(dashAttr).toBeTruthy();

  await selectNodeStyle("返回修改", "渐变");
  await expect(node("返回修改")).toHaveAttribute("data-flow-style", "gradient");
  await expect(
    node("返回修改").locator(".flow-node-svg defs linearGradient"),
  ).toHaveCount(1);

  await selectNodeStyle("结束", "手绘");
  await expect(node("结束")).toHaveAttribute("data-flow-style", "sketch");
  await expect(
    node("结束").locator('[data-sketch-strokes="true"] path'),
  ).toHaveCount(2);

  // Switch back to soft
  await selectNodeStyle("开始", "柔和");
  await expect(node("开始")).toHaveAttribute("data-flow-style", "soft");

  // Multi-selection bulk style action
  const startBox = (await node("开始").boundingBox())!;
  const taskBox = (await node("处理步骤").boundingBox())!;
  await page.mouse.move(Math.min(startBox.x, taskBox.x) - 20, startBox.y - 20);
  await page.mouse.down();
  await page.mouse.move(
    Math.max(startBox.x + startBox.width, taskBox.x + taskBox.width) + 20,
    taskBox.y + taskBox.height + 20,
    { steps: 6 },
  );
  await page.mouse.up();
  const bulkBar = editor.getByRole("toolbar", { name: "批量操作" });
  await bulkBar.getByRole("button", { name: "风格", exact: true }).click();
  await bulkBar.getByRole("button", { name: "实色", exact: true }).click();
  await expect(node("开始")).toHaveAttribute("data-flow-style", "solid");
  await expect(node("处理步骤")).toHaveAttribute("data-flow-style", "solid");

  // Top-right diagram-wide 风格 menu applies style to all nodes & persists to preview and reload
  await editor
    .getByRole("toolbar", { name: "流程图操作" })
    .getByRole("button", { name: "风格", exact: true })
    .click();
  await editor.getByRole("menuitemradio", { name: "手绘", exact: true }).click();
  const stylesAll = await editor.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>(".flow-node-card")).map(
      (el) => el.dataset.flowStyle,
    ),
  );
  expect(stylesAll.every((s) => s === "sketch")).toBe(true);

  // Export & import draw.io round-trips style attributes (yuaStyle=sketch)
  const dlPromise = page.waitForEvent("download");
  await editor.getByRole("button", { name: "导出 draw.io", exact: true }).click();
  const dl = await dlPromise;
  const xml = (await readDownload(dl)).toString("utf8");
  expect(xml).toContain("yuaStyle=sketch");

  await editor.getByTestId("flow-drawio-import").setInputFiles({
    name: "styles.drawio",
    mimeType: "application/xml",
    buffer: Buffer.from(xml, "utf8"),
  });
  await expect(node("开始")).toHaveAttribute("data-flow-style", "sketch");

  // Exit and verify thumbnail preview + reload persistence
  await editor.getByRole("button", { name: "退出", exact: true }).click();
  await expect(editor).toHaveCount(0);
  const previewCard = page.locator(".card-flowchart");
  await expect(
    previewCard.locator('.flow-preview g[data-sketch-strokes="true"]').first(),
  ).toBeVisible();
  await expect(page.locator(".save-indicator")).toHaveAttribute(
    "data-state",
    "已保存至本地",
  );

  await page.reload();
  await expect(
    previewCard.locator('.flow-preview g[data-sketch-strokes="true"]').first(),
  ).toBeVisible();
});

test("flowchart fixes: default edge style, curve draft preview, marquee edges, copy/cut/paste, blur auto-commit, and full non-truncated edge labels", { tag: "@clipboard" }, async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const editor = await create(page);
  const canvas = page.locator(".canvas");
  const node = (name: string) =>
    editor.locator(".flow-node-card").filter({ hasText: name }).first();
  const nodes = editor.locator("[data-flow-node]");
  const edges = editor.locator(
    ".flow-inline-stage .connection-layer g[data-connection-id]",
  );
  const edgeMidpoint = (index: number) =>
    edges
      .nth(index)
      .locator(".connection-hit")
      .evaluate((el: SVGPathElement) => {
        const pt = el
          .getPointAtLength(el.getTotalLength() * 0.5)
          .matrixTransform(el.getScreenCTM()!);
        return { x: pt.x, y: pt.y };
      });

  // 1. Default connection style configuration
  await editor.getByRole("button", { name: "默认连线", exact: true }).click();
  await editor.getByRole("menuitemradio", { name: "曲线", exact: true }).click();
  await editor
    .getByRole("menuitemradio", { name: "双向箭头", exact: true })
    .click();
  await editor.getByRole("menuitemradio", { name: "流动", exact: true }).click();
  await editor
    .getByRole("menuitemcheckbox", { name: "始终流动", exact: true })
    .click();

  // Drag new edge from 开始 east port and verify curve MagneticConnectionDraft preview
  await node("开始").hover();
  const startPortE = (await node("开始")
    .locator('[data-flow-port="e"]')
    .boundingBox())!;
  const endBox = (await node("结束").boundingBox())!;
  await page.mouse.move(
    startPortE.x + startPortE.width / 2,
    startPortE.y + startPortE.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(startPortE.x + 150, startPortE.y + 40, { steps: 6 });
  const draftPath = editor.locator(".magnetic-draft .connection-path.draft");
  await expect(draftPath).toBeVisible();
  await expect(draftPath).toHaveAttribute("d", /^M .* C /);
  await page.mouse.move(endBox.x + 8, endBox.y + endBox.height / 2, {
    steps: 6,
  });
  await page.mouse.up();
  await expect(edges).toHaveCount(6);

  const createdEdgePath = edges.last().locator(".connection-path");
  await expect(createdEdgePath).toHaveAttribute("d", /^M .* C /);
  await expect(createdEdgePath).toHaveAttribute("marker-start", /^url\(#/);
  await expect(createdEdgePath).toHaveAttribute("marker-end", /^url\(#/);
  await page.mouse.click(20, 20);
  await expect(createdEdgePath).toHaveClass(/flowing/);

  // Apply default style to all existing edges
  await editor.getByRole("button", { name: "默认连线", exact: true }).click();
  await editor.getByRole("menuitem", { name: "应用到全部连线", exact: true }).click();
  await page.mouse.click(20, 20);
  await expect(edges.first().locator(".connection-path")).toHaveAttribute(
    "d",
    /^M .* C /,
  );
  await expect(edges.first().locator(".connection-path")).toHaveClass(/flowing/);

  // Reload and confirm defaultEdgeStyle + edge styles persist
  await expect(page.locator(".save-indicator")).toHaveAttribute(
    "data-state",
    "已保存至本地",
  );
  await page.reload();
  await page.locator(".card-flowchart").dblclick();
  await expect(editor).toHaveAttribute("data-flowchart-mode", "active");
  await editor.getByRole("button", { name: "默认连线", exact: true }).click();
  await expect(
    editor.getByRole("menuitemradio", { name: "曲线", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await expect(
    editor.getByRole("menuitemradio", { name: "双向箭头", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await expect(
    editor.getByRole("menuitemcheckbox", { name: "始终流动", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await page.mouse.click(20, 20);

  // 2. Copy & paste preserves selected nodes and internal edges + undo
  await node("开始").click();
  await node("处理步骤").click({ modifiers: ["Shift"] });
  await page.keyboard.press("ControlOrMeta+c");
  await expect(page.getByTestId("canvas-toast")).toContainText("已复制");
  await expect(page.getByTestId("canvas-toast")).toHaveClass(/\btoast\b/);
  await page.keyboard.press("ControlOrMeta+v");
  await expect(nodes).toHaveCount(7);
  await expect(edges).toHaveCount(7);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(nodes).toHaveCount(5);
  await expect(edges).toHaveCount(6);

  // Cut via node context menu and paste via canvas context menu
  await node("返回修改").click({ button: "right" });
  await editor.getByRole("menuitem", { name: /剪切/ }).click();
  await expect(page.getByTestId("canvas-toast")).toContainText("已剪切");
  await expect(nodes).toHaveCount(4);
  await canvas.click({ button: "right", position: { x: 24, y: 120 } });
  await editor.getByRole("menuitem", { name: /粘贴/ }).click();
  await expect(nodes).toHaveCount(5);
  await expect(node("返回修改")).toBeVisible();

  // 3. Visible marquee selection box selects intersecting edges
  await page.mouse.click(20, 20);
  const startNodeBox = (await node("自动提交节点").count()
    ? node("自动提交节点")
    : node("开始")
  );
  const refBox = (await startNodeBox.boundingBox())!;
  const p0 = await edgeMidpoint(0);
  await page.mouse.move(refBox.x - 40, p0.y - 10);
  await page.mouse.down();
  await page.mouse.move(p0.x + 28, p0.y + 14, { steps: 5 });
  const marqueeBox = editor.locator(".marquee.flow-select-box");
  await expect(marqueeBox).toBeVisible();
  const mRect = (await marqueeBox.boundingBox())!;
  expect(mRect.width).toBeGreaterThan(20);
  expect(mRect.height).toBeGreaterThan(15);
  const borderWidth = await marqueeBox.evaluate(
    (el) => getComputedStyle(el).borderTopWidth,
  );
  expect(parseFloat(borderWidth)).toBeGreaterThan(0);
  await page.mouse.up();
  expect(
    await edges.locator('.connection-hit[aria-pressed="true"]').count(),
  ).toBeGreaterThanOrEqual(1);

  // 4. Blur / outside click / direct Exit auto-commit without Enter + full non-truncated edge labels
  await node("开始").dblclick();
  const nodeEditor = editor.getByRole("textbox", { name: "节点文字" });
  await expect(nodeEditor).toBeFocused();
  await nodeEditor.fill("自动提交节点");
  await page.mouse.click(20, 20);
  await expect(node("自动提交节点")).toBeVisible();

  const longEdgeLabel =
    "这是一条完整显示不会被省略号截断的长连线文本标签ABCDEFG1234567890";
  const edge0 = await edgeMidpoint(0);
  await page.mouse.dblclick(edge0.x, edge0.y);
  const edgeEditor = editor.getByRole("textbox", { name: "连线文字" });
  await expect(edgeEditor).toBeFocused();
  await edgeEditor.fill(longEdgeLabel);
  await editor.getByRole("button", { name: "退出", exact: true }).click();
  await expect(editor).toHaveCount(0);

  const preview = page.locator(".card-flowchart .flow-preview");
  await expect(preview).toContainText("自动提交节点");
  await expect(preview).toContainText(longEdgeLabel);

  // Re-open flowchart and verify interactive connection label wraps cleanly without ellipsis truncation
  await page.locator(".card-flowchart").dblclick();
  await expect(editor).toHaveAttribute("data-flowchart-mode", "active");
  const fullLabelEl = editor.locator(".connection-label", {
    hasText: longEdgeLabel,
  });
  await expect(fullLabelEl).toBeVisible();
  const labelMetrics = await fullLabelEl.evaluate((el) => {
    const cs = getComputedStyle(el);
    return {
      text: el.textContent,
      textOverflow: cs.textOverflow,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      height: el.getBoundingClientRect().height,
    };
  });
  expect(labelMetrics.text).toBe(longEdgeLabel);
  expect(labelMetrics.textOverflow).not.toBe("ellipsis");
  expect(labelMetrics.scrollWidth).toBeLessThanOrEqual(
    labelMetrics.clientWidth + 2,
  );
  expect(labelMetrics.height).toBeGreaterThan(30);
});

test("multi-select edges and bulk connection property editing in flowchart mode", async ({
  page,
}) => {
  const editor = await create(page);
  const edges = editor.locator(
    ".flow-inline-stage .connection-layer g[data-connection-id]",
  );
  const edgeMidpoint = (index: number) =>
    edges
      .nth(index)
      .locator(".connection-hit")
      .evaluate((el: SVGPathElement) => {
        const pt = el
          .getPointAtLength(el.getTotalLength() * 0.5)
          .matrixTransform(el.getScreenCTM()!);
        return { x: pt.x, y: pt.y };
      });

  // Set edge 0 to curve + alwaysFlow while edge 1 remains elbow + not flowing
  const p0 = await edgeMidpoint(0);
  await page.mouse.click(p0.x, p0.y, { button: "right" });
  await editor.getByRole("menuitemradio", { name: "曲线", exact: true }).click();
  await page.mouse.move(20, 20);
  const p0Curve = await edgeMidpoint(0);
  await page.mouse.click(p0Curve.x, p0Curve.y, { button: "right" });
  await editor
    .getByRole("menuitemcheckbox", { name: "始终流动", exact: true })
    .click();
  await page.mouse.click(20, 20);

  // Shift+click selects both edge 0 and edge 1
  const p1 = await edgeMidpoint(1);
  await page.mouse.click(p0Curve.x, p0Curve.y);
  await page.keyboard.down("Shift");
  await page.mouse.click(p1.x, p1.y);
  await page.keyboard.up("Shift");
  await expect(edges.nth(0).locator(".connection-hit")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(edges.nth(1).locator(".connection-hit")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Verify selection bar shows edge count badge and edge style button
  const bulkBar = editor.getByRole("toolbar", { name: "批量操作" });
  await expect(bulkBar).toContainText("已选 2 条连线");

  // Right-click menu verifies mixed state badge and hides single-edge Edit label
  await page.mouse.move(20, 20);
  await page.mouse.click(p0Curve.x, p0Curve.y, { button: "right" });
  const menu = editor.locator(".context-menu");
  await expect(menu).toContainText("已选 2 条连线");
  await expect(menu.getByRole("menuitem", { name: /编辑文字|添加文字/ })).toHaveCount(0);
  await expect(
    menu.getByRole("menuitemcheckbox", { name: "始终流动", exact: true }),
  ).toHaveAttribute("aria-checked", "mixed");
  await expect(
    menu.getByRole("menuitemradio", { name: "曲线", exact: true }),
  ).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("Escape");

  // Use bulk bar's 连线样式 popover to update both edges + reverse + atomic undo
  await bulkBar.getByRole("button", { name: "连线样式", exact: true }).click();
  const popover = editor.locator(".flow-selection-edge-popover");
  await expect(popover).toBeVisible();
  await popover.getByRole("menuitemradio", { name: "曲线", exact: true }).click();
  await expect(
    popover.getByRole("menuitemradio", { name: "曲线", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await popover
    .getByRole("menuitemradio", { name: "双向箭头", exact: true })
    .click();

  await expect(edges.nth(0).locator(".connection-path")).toHaveAttribute(
    "d",
    /^M .* C /,
  );
  await expect(edges.nth(1).locator(".connection-path")).toHaveAttribute(
    "d",
    /^M .* C /,
  );
  await expect(edges.nth(0).locator(".connection-path")).toHaveAttribute(
    "marker-start",
    /^url\(#/,
  );
  await expect(edges.nth(1).locator(".connection-path")).toHaveAttribute(
    "marker-start",
    /^url\(#/,
  );

  // Reverse direction + single Undo restores previous state
  const beforeReverse0 = await edges
    .nth(0)
    .locator(".connection-path")
    .getAttribute("d");
  await popover.getByRole("menuitem", { name: "反转方向", exact: true }).click();
  await expect(edges.nth(0).locator(".connection-path")).not.toHaveAttribute(
    "d",
    beforeReverse0!,
  );
  await page.keyboard.press("ControlOrMeta+z");
  await expect(edges.nth(0).locator(".connection-path")).toHaveAttribute(
    "d",
    beforeReverse0!,
  );
});

test("flowchart right-click naming displays container-free below card and names exports by type+name+time", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator(".canvas").click({
    button: "right",
    position: { x: 160, y: 150 },
  });
  await page.getByRole("menuitem", { name: "新建图表", exact: true }).hover();
  await page.getByRole("menuitem", { name: "流程图", exact: true }).click();

  const card = page.locator(".card-flowchart");
  await expect(card).toBeVisible();
  const titleLabel = card.locator("> .flowchart-card-title");
  await expect(titleLabel).toHaveCount(0);

  // Unnamed flowchart export uses 类型-时间 without duplicate "流程图-流程图"
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "导出", exact: true }).click();
  const unnamedDrawioDl = page.waitForEvent("download");
  await page
    .getByRole("menu", { name: "导出格式", exact: true })
    .getByRole("menuitem", { name: "draw.io (.drawio)", exact: true })
    .click();
  expect((await unnamedDrawioDl).suggestedFilename()).toMatch(
    /^流程图-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.drawio$/,
  );

  // Right-click rename + blur commit
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "重命名", exact: true }).click();
  const nameInput = page.getByRole("textbox", { name: "流程图名称" });
  await expect(nameInput).toBeFocused();
  await nameInput.fill("初版流程");
  await page.locator(".canvas").click({ position: { x: 40, y: 40 } });
  await expect(titleLabel).toBeVisible();
  await expect(titleLabel).toHaveText("初版流程");

  // Double-click bottom title to re-edit + Enter commit, then Undo reverts rename
  await card.click({ position: { x: 20, y: 20 } });
  await titleLabel.dblclick();
  await expect(nameInput).toBeFocused();
  await nameInput.fill("订单审批");
  await nameInput.press("Enter");
  await expect(titleLabel).toHaveText("订单审批");

  await page.keyboard.press("ControlOrMeta+z");
  await expect(titleLabel).toHaveText("初版流程");

  // Clear name removes caption, then rename back to 订单审批 for reload + exports
  await card.click({ position: { x: 20, y: 20 } });
  await titleLabel.dblclick();
  await nameInput.fill("");
  await nameInput.press("Enter");
  await expect(titleLabel).toHaveCount(0);

  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "重命名", exact: true }).click();
  await nameInput.fill("订单审批");
  await nameInput.press("Enter");
  await expect(titleLabel).toHaveText("订单审批");

  // Verify container-free styling and bottom-centered placement outside card frame
  const layout = await page.evaluate(() => {
    const cardEl = document.querySelector(".card-flowchart") as HTMLElement | null;
    const titleEl = cardEl?.querySelector(
      ":scope > .flowchart-card-title",
    ) as HTMLElement | null;
    if (!cardEl || !titleEl) return null;
    const cs = getComputedStyle(titleEl);
    const cr = cardEl.getBoundingClientRect();
    const tr = titleEl.getBoundingClientRect();
    return {
      inViewport: !!titleEl.closest(".component-viewport"),
      bg: cs.backgroundColor,
      borderTop: cs.borderTopWidth,
      boxShadow: cs.boxShadow,
      belowCard: tr.top > cr.bottom,
      centerDelta: Math.abs(tr.left + tr.width / 2 - (cr.left + cr.width / 2)),
    };
  });
  expect(layout).not.toBeNull();
  expect(layout!.inViewport).toBe(false);
  expect(layout!.bg).toBe("rgba(0, 0, 0, 0)");
  expect(layout!.borderTop).toBe("0px");
  expect(layout!.boxShadow).toBe("none");
  expect(layout!.belowCard).toBe(true);
  expect(layout!.centerDelta).toBeLessThan(2);

  // Reload persistence
  await expect(page.locator(".save-indicator")).toHaveAttribute(
    "data-state",
    "已保存至本地",
  );
  await page.reload();
  const reloadedCard = page.locator(".card-flowchart");
  const reloadedTitle = reloadedCard.locator("> .flowchart-card-title");
  await expect(reloadedTitle).toHaveText("订单审批");

  // JSON card download filename
  await reloadedCard.click({ position: { x: 20, y: 20 } });
  const jsonDl = page.waitForEvent("download");
  await reloadedCard.locator(".card-download").click();
  expect((await jsonDl).suggestedFilename()).toMatch(
    /^流程图-订单审批-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.json$/,
  );

  // Context menu exports: draw.io, PNG, HTML
  await reloadedCard.click({ button: "right" });
  await page.getByRole("menuitem", { name: "导出", exact: true }).click();
  const drawioMenuDl = page.waitForEvent("download");
  await page
    .getByRole("menu", { name: "导出格式", exact: true })
    .getByRole("menuitem", { name: "draw.io (.drawio)", exact: true })
    .click();
  expect((await drawioMenuDl).suggestedFilename()).toMatch(
    /^流程图-订单审批-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.drawio$/,
  );

  await reloadedCard.click({ button: "right" });
  await page.getByRole("menuitem", { name: "导出", exact: true }).click();
  const pngDl = page.waitForEvent("download");
  await page
    .getByRole("menu", { name: "导出格式", exact: true })
    .getByRole("menuitem", { name: "PNG 图像", exact: true })
    .click();
  expect((await pngDl).suggestedFilename()).toMatch(
    /^流程图-订单审批-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.png$/,
  );

  await reloadedCard.click({ button: "right" });
  await page.getByRole("menuitem", { name: "导出", exact: true }).click();
  const htmlDlPromise = page.waitForEvent("download");
  await page
    .getByRole("menu", { name: "导出格式", exact: true })
    .getByRole("menuitem", { name: "HTML 网页", exact: true })
    .click();
  const htmlDl = await htmlDlPromise;
  expect(htmlDl.suggestedFilename()).toMatch(
    /^流程图-订单审批-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.html$/,
  );
  const htmlText = (await readDownload(htmlDl)).toString("utf8");
  expect(htmlText).toContain('<div class="export-flowchart-title">订单审批</div>');

  // Inside flowchart editor: draw.io export filename
  await reloadedCard.dblclick();
  const editor = page.locator("main[data-flowchart-mode]");
  await expect(editor).toHaveAttribute("data-flowchart-mode", "active");
  const editorDrawioDl = page.waitForEvent("download");
  await editor.getByRole("button", { name: "导出 draw.io", exact: true }).click();
  expect((await editorDrawioDl).suggestedFilename()).toMatch(
    /^流程图-订单审批-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.drawio$/,
  );
});



