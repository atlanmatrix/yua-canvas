import { test, expect, type Page } from "@playwright/test";
import { openSettings } from "./settings-helper.mjs";

const textBlob = (text: string) =>
  `data:text/plain;base64,${Buffer.from(text, "utf8").toString("base64")}`;

async function importWorkspace(page: Page, board: Record<string, unknown>) {
  await openSettings(page);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "导入", exact: true }).click();
  await (
    await chooser
  ).setFiles({
    name: "spotlight-fixture.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(board)),
  });
  await page.getByRole("button", { name: "确认替换", exact: true }).click();
  await page.getByRole("button", { name: "关闭提示", exact: true }).click();
}

/**
 * Multi-level hierarchy for testing canvas distance from Child A (["sub-a"]):
 * - Distance 0: cards in Child A ("a-local", "a-far")
 * - Distance 1: cards in Root ("root-parent") AND Grandchild A1 ("a1-child")
 * - Distance 2: cards in Child B ("b-sibling")
 */
const spotlightBoard = {
  version: 1,
  groups: [],
  cards: [
    {
      id: "root-parent",
      kind: "file",
      mime: "text/plain",
      x: 80,
      y: 80,
      width: 240,
      height: 140,
      color: "#ffffff",
      title: "根画布总览",
      text: "alpha_keyword 位于根画布（距离 1）",
      blob: textBlob("alpha_keyword 位于根画布（距离 1）"),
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
      title: "已遮罩文档",
      text: "alpha_keyword TOP_SECRET_HIDDEN_TOKEN",
      blob: textBlob("alpha_keyword TOP_SECRET_HIDDEN_TOKEN"),
      masked: true,
      createdAt: 1700000000500,
    },
    {
      id: "sub-a",
      kind: "canvas",
      x: 80,
      y: 260,
      width: 240,
      height: 180,
      color: "#ffffff",
      title: "工作区 A",
      text: "",
      createdAt: 1700000001000,
      canvas: {
        version: 1,
        groups: [],
        cards: [
          {
            id: "a-local",
            kind: "file",
            mime: "text/markdown",
            x: 80,
            y: 80,
            width: 260,
            height: 140,
            color: "#ffffff",
            title: "当前笔记",
            text: "这里包含 alpha_keyword 以及 fuzzy_target 内容",
            blob: textBlob("这里包含 alpha_keyword 以及 fuzzy_target 内容"),
            createdAt: 1700000002000,
          },
          {
            id: "a-far",
            kind: "todo",
            x: 3200,
            y: 1800,
            width: 260,
            height: 160,
            color: "#ffffff",
            title: "远处任务",
            text: "",
            tasks: [
              { id: "t1", text: "alpha_keyword 远处待办项", done: false },
            ],
            createdAt: 1700000002500,
          },
          {
            id: "sub-a1",
            kind: "canvas",
            x: 420,
            y: 80,
            width: 240,
            height: 180,
            color: "#ffffff",
            title: "子级 A1",
            text: "",
            createdAt: 1700000003000,
            canvas: {
              version: 1,
              groups: [],
              cards: [
                {
                  id: "a1-child",
                  kind: "file",
                  mime: "text/plain",
                  x: 120,
                  y: 100,
                  width: 260,
                  height: 140,
                  color: "#ffffff",
                  title: "子画布记录",
                  text: "alpha_keyword 位于 A1 子画布（距离 1）",
                  blob: textBlob("alpha_keyword 位于 A1 子画布（距离 1）"),
                  createdAt: 1700000004000,
                },
              ],
            },
          },
        ],
      },
    },
    {
      id: "sub-b",
      kind: "canvas",
      x: 420,
      y: 260,
      width: 240,
      height: 180,
      color: "#ffffff",
      title: "兄弟画布 B",
      text: "",
      createdAt: 1700000005000,
      canvas: {
        version: 1,
        groups: [],
        cards: [
          {
            id: "b-sibling",
            kind: "file",
            mime: "text/plain",
            x: 140,
            y: 120,
            width: 260,
            height: 140,
            color: "#ffffff",
            title: "兄弟说明",
            text: "alpha_keyword 位于兄弟画布 B（距离 2）",
            blob: textBlob("alpha_keyword 位于兄弟画布 B（距离 2）"),
            createdAt: 1700000006000,
          },
        ],
      },
    },
  ],
};

test("Cmd/Ctrl+K opens and closes Spotlight, isolates canvas shortcuts, and protects masked content", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await importWorkspace(page, spotlightBoard);

  // Open Spotlight with ControlOrMeta+k
  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByTestId("spotlight-dialog");
  await expect(dialog).toBeVisible();
  const input = dialog.getByRole("combobox", { name: "Spotlight 搜索" });
  await expect(input).toBeFocused();

  // First candidate selected by default
  const firstOpt = dialog.locator('[role="option"]').first();
  await expect(firstOpt).toHaveAttribute("aria-selected", "true");

  // Masked card content never leaks in search results or preview
  await input.fill("TOP_SECRET_HIDDEN_TOKEN");
  await expect(dialog.locator('[role="option"]')).toHaveCount(0);

  // Toggle closed with ControlOrMeta+k
  await page.keyboard.press("ControlOrMeta+k");
  await expect(dialog).toHaveCount(0);

  // Reopen and close with Escape, then verify normal canvas shortcut works
  await page.keyboard.press("ControlOrMeta+k");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press("1");
  await expect(
    page.getByRole("button", { name: "100%", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("+");
  await expect(
    page.getByRole("button", { name: "120%", exact: true }),
  ).toBeVisible();
});

test("ranks fuzzy matches across title and content strictly by canvas hierarchy distance", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await importWorkspace(page, spotlightBoard);

  // Enter sub-a so distances are: a-* = 0, root-parent & a1-child = 1, b-sibling = 2
  await page
    .getByRole("button", { name: "进入子画布 工作区 A", exact: true })
    .click();
  await expect(page.getByRole("navigation", { name: "画布路径" })).toContainText(
    "工作区 A",
  );

  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByTestId("spotlight-dialog");
  const input = dialog.getByRole("combobox", { name: "Spotlight 搜索" });

  // Exact text match across all canvases
  await input.fill("alpha_keyword");
  const options = dialog.locator('[role="option"]');
  await expect(options).toHaveCount(5);

  const distances = await options.evaluateAll((els) =>
    els.map((el) => Number(el.getAttribute("data-distance"))),
  );
  // Distances must be monotonically non-decreasing: 0, 0, 1, 1, 2
  expect(distances).toEqual([0, 0, 1, 1, 2]);

  const cardIds = await options.evaluateAll((els) =>
    els.map((el) => el.getAttribute("data-card-id")),
  );
  expect(cardIds.slice(0, 2).sort()).toEqual(["a-far", "a-local"]);
  expect(cardIds.slice(2, 4).sort()).toEqual(["a1-child", "root-parent"]);
  expect(cardIds[4]).toBe("b-sibling");

  // Fuzzy subsequence match on content text ("fztgt" -> "fuzzy_target")
  await input.fill("fztgt");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toHaveAttribute("data-card-id", "a-local");
});

test("supports default first selection, wrap-around arrow navigation, and live right-pane preview", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await importWorkspace(page, spotlightBoard);
  await page
    .getByRole("button", { name: "进入子画布 工作区 A", exact: true })
    .click();

  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByTestId("spotlight-dialog");
  const input = dialog.getByRole("combobox", { name: "Spotlight 搜索" });
  const preview = page.getByTestId("spotlight-preview");
  await input.fill("alpha_keyword");

  const options = dialog.locator('[role="option"]');
  await expect(options).toHaveCount(5);

  // Default selected is index 0
  await expect(options.nth(0)).toHaveAttribute("aria-selected", "true");
  const firstId = await options.nth(0).getAttribute("data-card-id");
  const lastId = await options.nth(4).getAttribute("data-card-id");
  expect(lastId).toBe("b-sibling");

  // ArrowUp from index 0 wraps around to the last candidate (index 4)
  await page.keyboard.press("ArrowUp");
  await expect(options.nth(4)).toHaveAttribute("aria-selected", "true");
  await expect(preview).toContainText("兄弟说明");
  await expect(preview).toContainText("距离 2");

  // ArrowDown from last candidate wraps around back to index 0
  await page.keyboard.press("ArrowDown");
  await expect(options.nth(0)).toHaveAttribute("aria-selected", "true");
  const expectedFirstText = firstId === "a-local" ? "当前笔记" : "远处任务";
  await expect(preview).toContainText(expectedFirstText);

  // Moving down updates preview to the next candidate
  await page.keyboard.press("ArrowDown");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  const secondId = await options.nth(1).getAttribute("data-card-id");
  const expectedSecondText = secondId === "a-local" ? "当前笔记" : "远处任务";
  await expect(preview).toContainText(expectedSecondText);
});

test("animates camera to same-canvas card on Enter and cross-canvas card on click", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await importWorkspace(page, spotlightBoard);
  await page
    .getByRole("button", { name: "进入子画布 工作区 A", exact: true })
    .click();

  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:01:00Z"));

  const world = page.locator(".world");
  const initialStyle = await world.getAttribute("style");

  // Same-canvas jump to far todo card via Enter
  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByTestId("spotlight-dialog");
  await dialog.getByRole("combobox", { name: "Spotlight 搜索" }).fill("远处任务");
  await expect(dialog.locator('[role="option"]')).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);

  await page.clock.runFor(120);
  const midSameStyle = await world.getAttribute("style");
  await page.clock.runFor(1800);
  const endSameStyle = await world.getAttribute("style");
  expect(midSameStyle).not.toBe(initialStyle);
  expect(midSameStyle).not.toBe(endSameStyle);
  await expect(page.locator(".card.selected")).toContainText("远处任务");

  // Cross-canvas jump to sibling canvas B card via click
  await page.keyboard.press("ControlOrMeta+k");
  await dialog.getByRole("combobox", { name: "Spotlight 搜索" }).fill("兄弟说明");
  await expect(dialog.locator('[role="option"]')).toHaveCount(1);
  await dialog.locator('[role="option"]').first().click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "画布路径" })).toContainText(
    "兄弟画布 B",
  );
  await page.clock.runFor(80);
  const midCrossStyle = await world.getAttribute("style");
  await page.clock.runFor(700);
  const endCrossStyle = await world.getAttribute("style");
  expect(midCrossStyle).not.toBe(endCrossStyle);
  await expect(page.locator(".card.selected")).toContainText("兄弟说明");
});

test("supports English locale, dark theme, and leaves Markdown editor Mod-k intact", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();

  // Inside Markdown editor, ControlOrMeta+k must NOT open Spotlight
  await page.keyboard.press("n");
  const editor = page.getByRole("textbox", { name: "文件内容" });
  await editor.fill("hello world");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByTestId("spotlight-dialog")).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Switch to English + dark theme
  await openSettings(page);
  await page.getByRole("slider", { name: "语言", exact: true }).press("End");
  await page
    .getByRole("slider", { name: "Appearance", exact: true })
    .press("Home");
  await page
    .getByRole("slider", { name: "Appearance", exact: true })
    .press("ArrowRight");
  await page.keyboard.press("Escape");

  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(
    page.getByRole("dialog", { name: "Spotlight search", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Spotlight search", exact: true }),
  ).toBeVisible();
});
