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
  await editor.getByRole("button", { name: "退出", exact: true }).click();
  await expect(editor).toHaveCount(0);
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
  const alert = editor.getByRole("alert");
  await expect(alert).toBeVisible();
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
  expect(downloaded.suggestedFilename()).toBe("order-flow.drawio");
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
