import { test, expect, type Page } from "@playwright/test";
import { openSettings, openSettingsDialog } from "./settings-helper.mjs";

const textBlob = (text: string) =>
  `data:text/plain;base64,${Buffer.from(text, "utf8").toString("base64")}`;

const mdBlob = (text: string) =>
  `data:text/markdown;base64,${Buffer.from(text, "utf8").toString("base64")}`;

const png1x1 =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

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

const mockWeatherPayload = {
  current: {
    temperature_2m: 24.3,
    weather_code: 0,
    is_day: 1,
    time: "2026-12-22T12:00",
  },
  hourly: {
    time: [
      "2026-12-22T12:00",
      "2026-12-22T13:00",
      "2026-12-22T14:00",
      "2026-12-22T15:00",
      "2026-12-22T16:00",
      "2026-12-22T17:00",
    ],
    temperature_2m: [24, 25, 25, 24, 23, 21],
    weather_code: [0, 0, 1, 1, 2, 2],
    is_day: [1, 1, 1, 1, 1, 1],
  },
  daily: {
    time: [
      "2026-12-22",
      "2026-12-23",
      "2026-12-24",
      "2026-12-25",
      "2026-12-26",
      "2026-12-27",
    ],
    temperature_2m_max: [26, 25, 23, 22, 24, 25],
    temperature_2m_min: [15, 14, 12, 11, 13, 14],
    weather_code: [0, 1, 2, 3, 1, 0],
  },
};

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
      text: "alpha_keyword 位于根画布",
      blob: textBlob("alpha_keyword 位于根画布"),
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
            text: "",
            blob: mdBlob(
              "# 项目计划\n\n这里包含 alpha_keyword 以及 **fuzzy_target** 内容。",
            ),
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
            tasks: [{ id: "t1", text: "alpha_keyword 远处待办项", done: false }],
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
                  title: "alpha_keyword",
                  text: "",
                  blob: textBlob("位于 A1 子画布，标题精确匹配"),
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
            text: "alpha_keyword 位于兄弟画布 B",
            blob: textBlob("alpha_keyword 位于兄弟画布 B"),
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

  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByTestId("spotlight-dialog");
  await expect(dialog).toBeVisible();
  const input = dialog.getByRole("combobox", { name: "Spotlight 搜索" });
  await expect(input).toBeFocused();

  const firstOpt = dialog.locator('[role="option"]').first();
  await expect(firstOpt).toHaveAttribute("aria-selected", "true");

  // Masked card content never leaks in search results or preview
  await input.fill("TOP_SECRET_HIDDEN_TOKEN");
  await expect(dialog.locator('[role="option"]')).toHaveCount(0);

  await page.keyboard.press("ControlOrMeta+k");
  await expect(dialog).toHaveCount(0);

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

test("ranks matches by relevance score (not canvas distance) and formats paths without 根画布", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await importWorkspace(page, spotlightBoard);

  await page.locator('[data-card-id="sub-a"]').click({ position: { x: 20, y: 20 } });
  await page
    .getByRole("button", { name: "进入子画布 工作区 A", exact: true })
    .click();
  await expect(page.getByRole("navigation", { name: "画布路径" })).toContainText(
    "工作区 A",
  );

  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByTestId("spotlight-dialog");
  const input = dialog.getByRole("combobox", { name: "Spotlight 搜索" });

  await input.fill("alpha_keyword");
  const options = dialog.locator('[role="option"]');
  await expect(options).toHaveCount(5);

  // Exact title match "alpha_keyword" in nested canvas A1 (distance 1) MUST rank FIRST!
  await expect(options.nth(0)).toHaveAttribute("data-card-id", "a1-child");
  // Path must be /工作区 A/子级 A1/alpha_keyword with NO "根画布"
  await expect(options.nth(0).locator(".spotlight-option-path")).toHaveText(
    "/工作区 A/子级 A1/alpha_keyword",
  );
  await expect(dialog).not.toContainText("根画布 /");

  // Root-level card path is simply /<component>
  const rootOpt = options.filter({ hasText: "根画布总览" });
  await expect(rootOpt.locator(".spotlight-option-path")).toHaveText(
    "/根画布总览",
  );

  // Fuzzy match inside blob-decoded markdown file works ("fztgt" -> "fuzzy_target")
  await input.fill("fztgt");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toHaveAttribute("data-card-id", "a-local");
  // Right-pane renders Markdown heading and highlights match with <mark>
  const preview = page.getByTestId("spotlight-preview");
  await expect(preview.getByRole("heading", { name: "项目计划" })).toBeVisible();
  const markText = await preview
    .locator("mark")
    .evaluateAll((els) => els.map((e) => e.textContent || "").join(""));
  expect(markText).toBe("fztgt");
});

test("supports default first selection, wrap-around arrow navigation, and live right-pane preview", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await importWorkspace(page, spotlightBoard);
  await page.locator('[data-card-id="sub-a"]').click({ position: { x: 20, y: 20 } });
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

  await expect(options.nth(0)).toHaveAttribute("aria-selected", "true");
  await expect(preview).toContainText("alpha_keyword");
  await expect(preview).toContainText("/工作区 A/子级 A1/alpha_keyword");

  const lastTitle = await options
    .nth(4)
    .locator(".spotlight-option-title")
    .textContent();

  await page.keyboard.press("ArrowUp");
  await expect(options.nth(4)).toHaveAttribute("aria-selected", "true");
  await expect(preview).toContainText(lastTitle!.trim());

  await page.keyboard.press("ArrowDown");
  await expect(options.nth(0)).toHaveAttribute("aria-selected", "true");
  await expect(preview).toContainText("/工作区 A/子级 A1/alpha_keyword");
});

test("animates camera to same-canvas card on Enter and cross-canvas card on click", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await importWorkspace(page, spotlightBoard);
  await page.locator('[data-card-id="sub-a"]').click({ position: { x: 20, y: 20 } });
  await page
    .getByRole("button", { name: "进入子画布 工作区 A", exact: true })
    .click();

  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:01:00Z"));

  const world = page.locator(".world");
  const initialStyle = await world.getAttribute("style");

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

  await page.keyboard.press("ControlOrMeta+k");
  await dialog.getByRole("combobox", { name: "Spotlight 搜索" }).fill("兄弟说明");
  await expect(dialog.locator('[role="option"]')).toHaveCount(1);
  await dialog.locator('[role="option"]').first().dblclick();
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

test("supports Markdown, meeting minutes, image, flowchart, mindmap, and mermaid previews with text highlighting", async ({
  page,
}) => {
  const board = {
    version: 1,
    groups: [],
    cards: [
      {
        id: "meeting-1",
        kind: "file",
        mime: "text/markdown",
        x: 60,
        y: 60,
        width: 360,
        height: 240,
        color: "#ffffff",
        title: "周会纪要.md",
        text: "",
        blob: mdBlob("# Q4 周会\n\n确认 **发布里程碑** 和风险清单。"),
        meeting: {
          scheduleItemId: "sch-m1",
          topic: "Q4 周会",
          attendees: ["Alice", "Bob"],
          date: "2026-12-22",
          time: "10:00",
        },
        createdAt: 1700000000000,
      },
      {
        id: "img-1",
        kind: "image",
        mime: "image/png",
        x: 460,
        y: 60,
        width: 160,
        height: 120,
        color: "#ffffff",
        title: "架构截图.png",
        text: "",
        blob: png1x1,
        createdAt: 1700000000100,
      },
      {
        id: "flow-1",
        kind: "flowchart",
        x: 60,
        y: 340,
        width: 320,
        height: 220,
        color: "#ffffff",
        title: "发布流程",
        text: JSON.stringify({
          version: 1,
          nodes: [
            {
              id: "n1",
              x: 0,
              y: 0,
              width: 140,
              height: 54,
              shape: "process",
              label: "构建验证",
              tone: "blue",
            },
          ],
          edges: [],
        }),
        createdAt: 1700000000200,
      },
      {
        id: "mind-1",
        kind: "mindmap",
        x: 420,
        y: 340,
        width: 320,
        height: 220,
        color: "#ffffff",
        title: "产品脑图",
        text: JSON.stringify({
          view: "map",
          checkboxes: false,
          root: {
            id: "r",
            text: "核心主题",
            children: [{ id: "c1", text: "搜索体验", children: [] }],
          },
        }),
        createdAt: 1700000000300,
      },
      {
        id: "mermaid-1",
        kind: "mermaid",
        x: 780,
        y: 340,
        width: 320,
        height: 220,
        color: "#ffffff",
        title: "时序图",
        text: "flowchart LR\n  Start[输入词] --> End[展示预览]",
        createdAt: 1700000000400,
      },
    ],
  };

  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await importWorkspace(page, board);

  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByTestId("spotlight-dialog");
  const input = dialog.getByRole("combobox", { name: "Spotlight 搜索" });
  const preview = page.getByTestId("spotlight-preview");

  // Meeting minutes Markdown + highlight
  await input.fill("发布里程碑");
  await expect(
    preview
      .locator(".spotlight-preview-markdown")
      .getByRole("heading", { name: "Q4 周会" }),
  ).toBeVisible();
  await expect(preview.locator("mark").first()).toContainText("发布里程碑");

  // Image preview
  await input.fill("架构截图");
  await expect(preview.locator(".spotlight-preview-image img")).toBeVisible();

  // Flowchart SVG preview + match chip highlight
  await input.fill("构建验证");
  await expect(preview.locator("svg.flow-preview")).toBeVisible();
  await expect(preview.locator(".spotlight-diagram-matches mark")).toContainText(
    "构建验证",
  );

  // Mindmap visual preview + match chip highlight
  await input.fill("搜索体验");
  await expect(preview.locator(".spotlight-diagram-stage.is-mindmap")).toBeVisible();
  await expect(preview.locator(".spotlight-diagram-matches mark")).toContainText(
    "搜索体验",
  );

  // Mermaid visual preview + match chip highlight
  await input.fill("展示预览");
  await expect(preview.locator(".spotlight-diagram-stage.is-mermaid")).toBeVisible();
  await expect(preview.locator(".spotlight-diagram-matches mark")).toContainText(
    "展示预览",
  );
});

test("executes vscode and iterm2 by default on Enter and shows both 执行 and 前往 buttons", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as any).__nativeLaunches = [];
    document.addEventListener(
      "click",
      (event) => {
        const link = (event.target as Element)?.closest?.("a");
        if (link && /^(vscode:|yua-canvas:)/.test(link.href)) {
          event.preventDefault();
          (window as any).__nativeLaunches.push(link.href);
        }
      },
      true,
    );
  });

  const board = {
    version: 1,
    groups: [],
    cards: [
      {
        id: "app-vsc",
        kind: "vscode",
        title: "my-project",
        text: "/Users/alice/my-project",
        x: 100,
        y: 120,
        width: 320,
        height: 44,
        color: "#ffffff",
      },
      {
        id: "app-cmd",
        kind: "iterm2",
        title: "部署脚本",
        text: "npm run deploy",
        x: 100,
        y: 220,
        width: 400,
        height: 180,
        color: "#ffffff",
      },
    ],
  };

  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await importWorkspace(page, board);

  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByTestId("spotlight-dialog");
  const input = dialog.getByRole("combobox", { name: "Spotlight 搜索" });
  const preview = page.getByTestId("spotlight-preview");

  // VS Code shows both buttons & Enter executes
  await input.fill("my-project");
  await expect(preview.getByRole("button", { name: "执行" })).toBeVisible();
  await expect(preview.getByRole("button", { name: "前往" })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  const launches = await page.evaluate(
    () => (window as any).__nativeLaunches as string[],
  );
  expect(launches[0]).toBe(
    "vscode://file/Users/alice/my-project?windowId=_blank",
  );

  // Clicking 前往 jumps to the card instead of executing
  await page.keyboard.press("ControlOrMeta+k");
  await input.fill("部署脚本");
  await expect(preview.getByRole("button", { name: "执行" })).toBeVisible();
  await preview.getByRole("button", { name: "前往" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".card-iterm2.selected")).toHaveCount(1);
  expect(
    await page.evaluate(() => (window as any).__nativeLaunches.length),
  ).toBe(1);
});

test("supports schedule search, calendar listing sorted by date and importance, and range filters", async ({
  page,
}) => {
  const today = new Date();
  const fmt = (offset: number) => {
    const d = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + offset,
    );
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const todayIso = fmt(0);
  const tomorrowIso = fmt(1);
  const nextMonthIso = fmt(40);

  const board = {
    version: 1,
    groups: [],
    cards: [],
    schedule: {
      version: 1,
      month: todayIso.slice(0, 7),
      selectedDate: todayIso,
      items: [
        {
          id: "ev-far",
          date: nextMonthIso,
          time: "09:00",
          title: "下月复盘",
          details: "年度总结",
          tone: "danger",
        },
        {
          id: "ev-today-normal",
          date: todayIso,
          time: "15:00",
          title: "普通例会",
          details: "同步进度",
          tone: "normal",
        },
        {
          id: "ev-today-urgent",
          date: todayIso,
          time: "10:00",
          title: "紧急上线评审",
          details: "unique_schedule_memo_token",
          tone: "danger",
        },
        {
          id: "ev-tomorrow",
          date: tomorrowIso,
          time: "14:00",
          title: "客户拜访",
          tone: "info",
        },
      ],
    },
  };

  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await importWorkspace(page, board);

  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByTestId("spotlight-dialog");
  const input = dialog.getByRole("combobox", { name: "Spotlight 搜索" });
  const options = dialog.locator('[role="option"]');

  // Search by schedule detail content
  await input.fill("unique_schedule_memo_token");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText("紧急上线评审");
  await expect(page.getByTestId("spotlight-preview").locator("mark")).toContainText(
    "unique_schedule_memo_token",
  );

  // `calendar` lists events sorted by proximity first, then importance
  await input.fill("calendar");
  await expect(options).toHaveCount(4);
  const orderedIds = await options.evaluateAll((els) =>
    els.map((el) => el.getAttribute("data-schedule-id")),
  );
  expect(orderedIds).toEqual([
    "ev-today-urgent",
    "ev-today-normal",
    "ev-tomorrow",
    "ev-far",
  ]);

  // `calendar this week` excludes next month's event
  await input.fill("calendar this week");
  const weekIds = await options.evaluateAll((els) =>
    els.map((el) => el.getAttribute("data-schedule-id")),
  );
  expect(weekIds).toContain("ev-today-urgent");
  expect(weekIds).toContain("ev-today-normal");
  expect(weekIds).not.toContain("ev-far");

  // `calendar today` filters to today's items only
  await input.fill("calendar today");
  await expect(options).toHaveCount(2);
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/#\/schedule$/);
});

test("supports weather lookup (Chinese, pinyin, English, abbr), currency/unit conversion, and calculator", { tag: "@clipboard" }, async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.route("https://api.open-meteo.com/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(mockWeatherPayload),
    }),
  );
  await page.route("https://api.frankfurter.dev/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        base: "CNY",
        date: "2026-12-22",
        rates: { USD: 0.14 },
      }),
    }),
  );

  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();

  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByTestId("spotlight-dialog");
  const input = dialog.getByRole("combobox", { name: "Spotlight 搜索" });
  const preview = page.getByTestId("spotlight-preview");

  // Weather by Chinese, pinyin, English, and abbreviation
  for (const [placeInput, expectedCity] of [
    ["北京", "北京"],
    ["shanghai", "上海"],
    ["Tokyo", "东京"],
    ["nyc", "纽约"],
  ] as const) {
    await input.fill(placeInput);
    const weatherOpt = dialog.locator('[data-spotlight-kind="weather"]');
    await expect(weatherOpt).toBeVisible();
    await expect(weatherOpt).toContainText(expectedCity);
    await expect(preview.locator(".weather-current")).toContainText("24°");
  }

  // Currency conversion: 100 CNY to USD
  await input.fill("100 CNY to USD");
  const convOpt = dialog.locator('[data-spotlight-kind="conversion"]');
  const inlineResult = dialog.getByTestId("spotlight-inline-result");
  await expect(convOpt).toContainText("14.00 USD");
  await expect(inlineResult).toHaveText("= 14.00 USD");
  await expect(preview).toContainText("1 CNY = 0.14 USD");

  // Reopen immediately shows cached currency conversion inline result
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(input).toHaveValue("100 CNY to USD");
  await expect(inlineResult).toHaveText("= 14.00 USD");

  // Distance conversion: 10 km to m
  await input.fill("10 km to m");
  await expect(convOpt).toContainText("10000 m");
  await expect(inlineResult).toHaveText("= 10000 m");

  // Temperature conversion: 0 C to F
  await input.fill("0 C to F");
  await expect(convOpt).toContainText("32 °F");
  await expect(inlineResult).toHaveText("= 32 °F");

  // Regular text query shows no inline result
  await input.fill("hello");
  await expect(inlineResult).toHaveCount(0);

  // Calculator
  await input.fill("(12 + 8) * 3");
  const calcOpt = dialog.locator('[data-spotlight-kind="calc"]');
  await expect(calcOpt).toContainText("= 60");
  await expect(inlineResult).toHaveText("= 60");
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("60");
});

test("hover does not refresh preview while click selects/previews and double-click or Enter activates", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await importWorkspace(page, spotlightBoard);
  await page.locator('[data-card-id="sub-a"]').click({ position: { x: 20, y: 20 } });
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
  await expect(options.nth(0)).toHaveAttribute("aria-selected", "true");
  await expect(preview).toContainText("/工作区 A/子级 A1/alpha_keyword");

  // Hovering a different candidate must NOT change selection or right-pane preview
  const targetOpt = options.filter({ hasText: "兄弟说明" });
  await targetOpt.hover();
  await expect(options.nth(0)).toHaveAttribute("aria-selected", "true");
  await expect(targetOpt).toHaveAttribute("aria-selected", "false");
  await expect(preview).toContainText("/工作区 A/子级 A1/alpha_keyword");
  await expect(preview).not.toContainText("兄弟说明");

  // Clicking the candidate selects it, refreshes right-pane preview, keeps Spotlight open, and keeps input focused
  await targetOpt.click();
  await expect(dialog).toBeVisible();
  await expect(targetOpt).toHaveAttribute("aria-selected", "true");
  await expect(preview).toContainText("兄弟说明");
  await expect(input).toBeFocused();

  // Pressing Enter immediately activates the clicked candidate
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".card.selected")).toContainText("兄弟说明");
});

test("persists last Spotlight query locally across reopen and reload and clears on clear button", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();

  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByTestId("spotlight-dialog");
  const input = dialog.getByRole("combobox", { name: "Spotlight 搜索" });
  const inlineResult = dialog.getByTestId("spotlight-inline-result");

  await input.fill("(12 + 8) * 3");
  await expect(inlineResult).toHaveText("= 60");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // Reopen restores previous input & inline result
  await page.keyboard.press("ControlOrMeta+k");
  await expect(input).toHaveValue("(12 + 8) * 3");
  await expect(inlineResult).toHaveText("= 60");

  // Reload page restores previous input from localStorage (local cache)
  await page.reload();
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(input).toHaveValue("(12 + 8) * 3");
  await expect(inlineResult).toHaveText("= 60");

  // Clicking clear removes input and persisted local cache
  await dialog.getByRole("button", { name: "清空搜索", exact: true }).click();
  await expect(input).toHaveValue("");
  await expect(inlineResult).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(input).toHaveValue("");
});

test("supports image right-click rename (hidden on canvas, searchable and used in export) and hides unrenamed text filenames", async ({
  page,
}) => {
  const board = {
    version: 1,
    groups: [],
    cards: [
      {
        id: "img-rename",
        kind: "image",
        mime: "image/png",
        x: 120,
        y: 120,
        width: 180,
        height: 120,
        color: "#ffffff",
        title: "IMG_0001.png",
        text: "",
        blob: png1x1,
      },
    ],
  };

  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await importWorkspace(page, board);

  // Image title is NOT shown on canvas
  const imgCard = page.locator('.card-image[data-card-id="img-rename"]');
  await expect(imgCard.locator(".attachment-title")).toHaveCount(0);
  await expect(imgCard).not.toContainText("IMG_0001");

  // Right-click rename
  await imgCard.click({ button: "right" });
  await page.getByRole("menuitem", { name: "重命名", exact: true }).click();
  const renameInput = imgCard.getByRole("textbox", { name: "图片名称" });
  await renameInput.fill("首页封面图");
  await renameInput.press("Enter");

  // Renamed title stays hidden on canvas
  await expect(imgCard).toHaveAttribute("aria-label", "首页封面图");
  await expect(imgCard.locator(".attachment-title")).toHaveCount(0);
  await expect(imgCard).not.toContainText("首页封面图");

  // Renamed title is searchable in Spotlight
  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByTestId("spotlight-dialog");
  await dialog.getByRole("combobox", { name: "Spotlight 搜索" }).fill("首页封面图");
  await expect(
    dialog.locator('[role="option"][data-card-id="img-rename"]'),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  // Download uses renamed filename with inferred extension
  await imgCard.hover();
  const pendingDownload = page.waitForEvent("download");
  await imgCard.getByRole("button", { name: "下载 首页封面图" }).click();
  const downloaded = await pendingDownload;
  expect(downloaded.suggestedFilename()).toBe("首页封面图.png");

  // Newly created text file hides filename on canvas until renamed
  await page.keyboard.press("n");
  const editor = page.getByRole("textbox", { name: "文件内容" });
  await editor.fill("无标题草稿内容");
  await page.locator(".canvas").click({ position: { x: 40, y: 40 } });
  const textCard = page.locator(".card-file").first();
  await expect(textCard.locator(".attachment-title")).toHaveCount(0);

  // Explicit rename reveals filename on canvas
  await textCard.dblclick();
  await textCard.getByRole("button", { name: "文件名", exact: true }).click();
  const fileNameInput = textCard.getByRole("textbox", { name: "文件名" });
  await fileNameInput.fill("已命名笔记");
  await fileNameInput.press("Enter");
  await page.locator(".canvas").click({ position: { x: 40, y: 40 } });
  await expect(textCard.locator(".attachment-title")).toHaveText("已命名笔记.txt");
});

test("supports English locale, dark theme, and leaves Markdown editor Mod-k intact", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();

  await page.keyboard.press("n");
  const editor = page.getByRole("textbox", { name: "文件内容" });
  await editor.fill("hello world");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByTestId("spotlight-dialog")).toHaveCount(0);
  await page.keyboard.press("Escape");

  const prefsDialog = await openSettingsDialog(page, "偏好设置");
  await prefsDialog.getByRole("slider", { name: "语言", exact: true }).press("End");
  await prefsDialog
    .getByRole("slider", { name: "Appearance", exact: true })
    .press("Home");
  await prefsDialog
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

test("supports / slash command list, fuzzy matching, inline grey ghost completion, Tab autocomplete, and Enter invocation", async ({
  page,
}) => {
  const today = new Date();
  const fmt = (offset: number) => {
    const d = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + offset,
    );
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const todayIso = fmt(0);
  const tomorrowIso = fmt(1);

  const board = {
    ...spotlightBoard,
    schedule: {
      version: 1,
      month: todayIso.slice(0, 7),
      selectedDate: todayIso,
      items: [
        {
          id: "sch-today",
          date: todayIso,
          time: "10:00",
          title: "今日评审",
          tone: "danger",
        },
        {
          id: "sch-tomorrow",
          date: tomorrowIso,
          time: "14:00",
          title: "明日同步",
          tone: "info",
        },
      ],
    },
  };

  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await importWorkspace(page, board);

  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByTestId("spotlight-dialog");
  const input = dialog.getByRole("combobox", { name: "Spotlight 搜索" });
  const options = dialog.locator('[role="option"]');
  const ghost = dialog.getByTestId("spotlight-inline-completion");
  const preview = page.getByTestId("spotlight-preview");

  // Typing `/` opens command list with 2nd-line parameter hints and inline ghost completion
  await input.fill("/");
  await expect(options.first()).toHaveAttribute("data-spotlight-kind", "command");
  await expect(options.first()).toHaveAttribute("data-command-name", "calendar");
  await expect(options.first().locator(".spotlight-command-params")).toContainText(
    "today",
  );
  await expect(ghost).toHaveText("calendar");

  // ArrowDown moves selection to /calc and updates ghost text
  await page.keyboard.press("ArrowDown");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(options.nth(1)).toHaveAttribute("data-command-name", "calc");
  await expect(ghost).toHaveText("calc");

  // Typing `/cal` ranks /calendar first and shows flush `endar` ghost with identical font metrics
  await input.fill("/cal");
  await expect(options.first()).toHaveAttribute("data-command-name", "calendar");
  await expect(ghost).toHaveText("endar");

  const metrics = await page.evaluate(() => {
    const inp = document.querySelector(
      '[data-testid="spotlight-dialog"] input',
    ) as HTMLInputElement;
    const comp = document.querySelector(
      '[data-testid="spotlight-inline-completion"]',
    ) as HTMLElement;
    const csInp = getComputedStyle(inp);
    const csComp = getComputedStyle(comp);
    return {
      inputFontSize: csInp.fontSize,
      ghostFontSize: csComp.fontSize,
      inputFontWeight: csInp.fontWeight,
      ghostFontWeight: csComp.fontWeight,
      inputLineHeight: csInp.lineHeight,
      ghostLineHeight: csComp.lineHeight,
      inputFontFamily: csInp.fontFamily,
      ghostFontFamily: csComp.fontFamily,
      inputColor: csInp.color,
      ghostColor: csComp.color,
      ghostMarginLeft: csComp.marginLeft,
    };
  });
  expect(metrics.ghostFontSize).toBe(metrics.inputFontSize);
  expect(metrics.ghostFontWeight).toBe(metrics.inputFontWeight);
  expect(metrics.ghostLineHeight).toBe(metrics.inputLineHeight);
  expect(metrics.ghostFontFamily).toBe(metrics.inputFontFamily);
  expect(metrics.ghostColor).not.toBe(metrics.inputColor);
  expect(metrics.ghostMarginLeft).toBe("0px");

  // ArrowDown on `/cal` moves to /calc and updates flush ghost suffix to `c`
  await page.keyboard.press("ArrowDown");
  await expect(options.nth(1)).toHaveAttribute("data-command-name", "calc");
  await expect(ghost).toHaveText("c");

  // ArrowUp returns to /calendar; Tab autocompletes to `/calendar ` and shows schedule entries
  await page.keyboard.press("ArrowUp");
  await expect(ghost).toHaveText("endar");
  await page.keyboard.press("Tab");
  await expect(input).toHaveValue("/calendar ");
  await expect(input).toBeFocused();
  const caret = await input.evaluate((el: HTMLInputElement) => el.selectionStart);
  expect(caret).toBe("/calendar ".length);
  await expect(options).toHaveCount(2);
  await expect(options.first()).toHaveAttribute("data-spotlight-kind", "schedule");

  // Narrowing to today
  await input.fill("/calendar today");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText("今日评审");

  // Direct Enter invocation on fuzzy/alias match `/td` switches to /todo scoped mode
  await input.fill("/td");
  await expect(options.first()).toHaveAttribute("data-command-name", "todo");
  await expect(ghost).toHaveText("→ /todo");
  await page.keyboard.press("Enter");
  await expect(input).toHaveValue("/todo ");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toHaveAttribute("data-card-id", "a-far");

  // Clicking an example in command preview populates and executes it
  await input.fill("/cal");
  await preview.getByRole("button", { name: "/calendar today", exact: true }).click();
  await expect(input).toHaveValue("/calendar today");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText("今日评审");
});

test("scopes / tool commands and component abbreviations strictly without cross-leaking", async ({
  page,
}) => {
  await page.route("https://api.open-meteo.com/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(mockWeatherPayload),
    }),
  );
  await page.route("https://api.frankfurter.dev/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        base: "CNY",
        date: "2026-12-22",
        rates: { USD: 0.14 },
      }),
    }),
  );

  const board = {
    ...spotlightBoard,
    cards: [
      ...spotlightBoard.cards,
      {
        id: "meeting-slash",
        kind: "file",
        mime: "text/markdown",
        x: 700,
        y: 80,
        width: 300,
        height: 180,
        color: "#ffffff",
        title: "评审纪要.md",
        text: "",
        blob: mdBlob("# 发布评审\n\n确认 发布里程碑"),
        meeting: {
          scheduleItemId: "sch-slash",
          topic: "发布评审",
          attendees: ["Alice"],
          date: "2026-12-22",
          time: "10:00",
        },
        createdAt: 1700000010000,
      },
      {
        id: "mind-slash",
        kind: "mindmap",
        x: 700,
        y: 300,
        width: 300,
        height: 180,
        color: "#ffffff",
        title: "搜索脑图",
        text: JSON.stringify({
          view: "map",
          checkboxes: false,
          root: {
            id: "r",
            text: "核心",
            children: [{ id: "c1", text: "搜索体验", children: [] }],
          },
        }),
        createdAt: 1700000011000,
      },
      {
        id: "flow-slash",
        kind: "flowchart",
        x: 700,
        y: 520,
        width: 300,
        height: 180,
        color: "#ffffff",
        title: "发布流程",
        text: JSON.stringify({
          version: 1,
          nodes: [
            {
              id: "n1",
              x: 0,
              y: 0,
              width: 140,
              height: 54,
              shape: "process",
              label: "构建验证",
              tone: "blue",
            },
          ],
          edges: [],
        }),
        createdAt: 1700000012000,
      },
      {
        id: "vsc-slash",
        kind: "vscode",
        title: "my-project",
        text: "/Users/alice/my-project",
        x: 700,
        y: 740,
        width: 300,
        height: 44,
        color: "#ffffff",
        createdAt: 1700000013000,
      },
    ],
  };

  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await importWorkspace(page, board);

  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByTestId("spotlight-dialog");
  const input = dialog.getByRole("combobox", { name: "Spotlight 搜索" });
  const options = dialog.locator('[role="option"]');
  const inlineResult = dialog.getByTestId("spotlight-inline-result");

  // /c evaluates math expressions only
  await input.fill("/c (12 + 8) * 3");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toHaveAttribute("data-spotlight-kind", "calc");
  await expect(inlineResult).toHaveText("= 60");

  // /calc explicit mode evaluates bare constant pi
  await input.fill("/calc pi");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toHaveAttribute("data-spotlight-kind", "calc");
  await expect(options.first()).toContainText("3.14159");

  // /fx converts currency only
  await input.fill("/fx 100 CNY to USD");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toHaveAttribute(
    "data-spotlight-kind",
    "conversion",
  );
  await expect(inlineResult).toHaveText("= 14.00 USD");

  // /w bypasses unit token check (km -> 昆明) and never leaks cards
  await input.fill("/w km");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toHaveAttribute("data-spotlight-kind", "weather");
  await expect(options.first()).toContainText("昆明");

  // /w Tokyo fetches weather only
  await input.fill("/w Tokyo");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText("东京");

  // /td alpha_keyword returns ONLY todo cards
  await input.fill("/td alpha_keyword");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toHaveAttribute("data-card-id", "a-far");

  // /file alpha_keyword returns ONLY file cards (excludes todo a-far)
  await input.fill("/file alpha_keyword");
  await expect(options).toHaveCount(4);
  const fileIds = await options.evaluateAll((els) =>
    els.map((el) => el.getAttribute("data-card-id")),
  );
  expect(fileIds).not.toContain("a-far");
  expect(fileIds).toContain("a1-child");

  // /todo 北京 must NOT trigger weather lookup
  await input.fill("/todo 北京");
  await expect(options).toHaveCount(0);
  await expect(dialog.locator('[data-spotlight-kind="weather"]')).toHaveCount(0);

  // Component abbreviations
  await input.fill("/mm 搜索体验");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toHaveAttribute("data-card-id", "mind-slash");

  await input.fill("/fc 构建验证");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toHaveAttribute("data-card-id", "flow-slash");

  await input.fill("/mt 发布里程碑");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toHaveAttribute("data-card-id", "meeting-slash");

  await input.fill("/vsc my-project");
  await expect(options).toHaveCount(1);
  await expect(options.first()).toHaveAttribute("data-card-id", "vsc-slash");

  // Unknown command shows explicit message with zero leaked cards
  await input.fill("/unknowncmd alpha_keyword");
  await expect(options).toHaveCount(0);
  await expect(dialog.locator(".spotlight-empty")).toContainText(
    "未找到命令 /unknowncmd",
  );

  // Switch to English locale and verify translated slash command UI
  await page.keyboard.press("Escape");
  const prefsDialog = await openSettingsDialog(page, "偏好设置");
  await prefsDialog.getByRole("slider", { name: "语言", exact: true }).press("End");
  await page.keyboard.press("Escape");

  await page.keyboard.press("ControlOrMeta+k");
  const enInput = dialog.getByRole("combobox", { name: "Spotlight search" });
  await enInput.fill("/");
  await expect(dialog.locator(".spotlight-group-label").first()).toHaveText(
    "Tools & handlers",
  );
  await expect(options.first()).toContainText("Schedule");
  await expect(dialog.locator(".spotlight-hints")).toContainText("Autocomplete");
});

test("supports Spotlight /cal monthly preset queries for duration types and reimbursements", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-15T10:00:00") });
  const board = {
    version: 1,
    groups: [],
    cards: [],
    schedule: {
      version: 1,
      month: "2026-12",
      selectedDate: "2026-12-15",
      items: [
        {
          id: "trip-cross",
          date: "2026-11-29",
          endDate: "2026-12-01",
          time: "全天",
          title: "出差 · 深圳",
          tone: "info",
          presetKind: "trip",
        },
        {
          id: "trip-dec-full",
          date: "2026-12-02",
          time: "全天",
          title: "出差 · 杭州",
          tone: "info",
          presetKind: "trip",
        },
        {
          id: "trip-dec-am",
          date: "2026-12-04",
          time: "09:00-12:00",
          title: "出差（上半天） · 上海",
          tone: "info",
          presetKind: "trip",
        },
        {
          id: "leave-dec-pm",
          date: "2026-12-05",
          time: "13:30-18:00",
          title: "请假（下半天）",
          tone: "muted",
          presetKind: "leave",
        },
        {
          id: "ot-dec",
          date: "2026-12-06",
          time: "",
          title: "加班",
          tone: "danger",
          presetKind: "overtime",
        },
        {
          id: "comp-dec",
          date: "2026-12-07",
          time: "全天",
          title: "调休",
          tone: "muted",
          presetKind: "comp-leave",
        },
        {
          id: "reimb-dec-1",
          date: "2026-12-03",
          time: "",
          title: "报销 · 餐饮",
          tone: "normal",
          presetKind: "reimbursement",
          reimbursement: {
            amount: 120,
            status: "unsubmitted",
            history: [{ date: "2026-12-03", status: "unsubmitted" }],
          },
        },
        {
          id: "reimb-dec-2",
          date: "2026-12-08",
          time: "",
          title: "报销 · 交通",
          tone: "normal",
          presetKind: "reimbursement",
          reimbursement: {
            amount: 380.5,
            status: "submitted",
            history: [
              { date: "2026-12-08", status: "unsubmitted" },
              { date: "2026-12-09", status: "submitted" },
            ],
          },
        },
        {
          id: "reimb-dec-3",
          date: "2026-12-10",
          time: "",
          title: "报销 · 酒店",
          tone: "normal",
          presetKind: "reimbursement",
          reimbursement: {
            amount: 500,
            status: "paid",
            paidDate: "2026-12-12",
            history: [
              { date: "2026-12-10", status: "unsubmitted" },
              { date: "2026-12-12", status: "paid" },
            ],
          },
        },
        {
          id: "reimb-nov-1",
          date: "2026-11-20",
          time: "",
          title: "报销 · 办公用品",
          tone: "normal",
          presetKind: "reimbursement",
          reimbursement: {
            amount: 200,
            status: "revision",
            history: [
              { date: "2026-11-20", status: "unsubmitted" },
              { date: "2026-11-22", status: "revision" },
            ],
          },
        },
      ],
    },
  };

  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
  await importWorkspace(page, board);

  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByTestId("spotlight-dialog");
  const input = dialog.getByRole("combobox", { name: "Spotlight 搜索" });
  const options = dialog.locator('[role="option"]');
  const summary = page.getByTestId("spotlight-preset-summary");

  // Default current month (2026-12): 出差 -> 2026-12-01 (1d clipped), 2026-12-02 (1d), 2026-12-04 (0.5d) = 2.5d
  await input.fill("/cal 出差");
  await expect(options.first()).toHaveAttribute(
    "data-spotlight-kind",
    "schedule-preset-summary",
  );
  await expect(summary).toHaveAttribute("data-preset-kind", "trip");
  await expect(summary).toHaveAttribute("data-preset-month", "2026-12");
  await expect(summary).toContainText("2026-12-01");
  await expect(summary).toContainText("2026-12-02");
  await expect(summary).toContainText("2026-12-04");
  await expect(summary).not.toContainText("2026-11-29");
  await expect(summary).toContainText("总时长：2.5 天");

  // Explicit month: 2026-11 出差 -> 2026-11-29, 2026-11-30 = 2d
  await input.fill("/cal 2026-11 出差");
  await expect(summary).toHaveAttribute("data-preset-month", "2026-11");
  await expect(summary).toContainText("2026-11-29");
  await expect(summary).toContainText("2026-11-30");
  await expect(summary).not.toContainText("2026-12-01");
  await expect(summary).toContainText("总时长：2 天");

  // 请假 / 加班 / 调休
  await input.fill("/cal 请假");
  await expect(summary).toContainText("2026-12-05");
  await expect(summary).toContainText("总时长：0.5 天");

  await input.fill("/cal 加班");
  await expect(summary).toContainText("2026-12-06");
  await expect(summary).toContainText("总时长：1 天");

  await input.fill("/cal 调休");
  await expect(summary).toContainText("2026-12-07");
  await expect(summary).toContainText("总时长：1 天");

  // Reimbursement default current month (2026-12) -> excludes Nov item
  await input.fill("/cal 报销");
  await expect(summary).toHaveAttribute("data-preset-kind", "reimbursement");
  await expect(summary).toHaveAttribute("data-preset-month", "2026-12");
  await expect(summary).toContainText("2026-12-03");
  await expect(summary).toContainText("未提交");
  await expect(summary).toContainText("¥120");
  await expect(summary).toContainText("2026-12-08");
  await expect(summary).toContainText("已提交");
  await expect(summary).toContainText("¥380.50");
  await expect(summary).toContainText("2026-12-10");
  await expect(summary).toContainText("已发放");
  await expect(summary).toContainText("¥500");
  await expect(summary).toContainText("¥1,000.50");
  await expect(summary).not.toContainText("2026-11-20");

  // Reimbursement previous month via Chinese alias `上月` and explicit `2026-11`
  await input.fill("/cal 上月 报销");
  await expect(summary).toHaveAttribute("data-preset-month", "2026-11");
  await expect(summary).toContainText("2026-11-20");
  await expect(summary).toContainText("待整改");
  await expect(summary).toContainText("¥200");

  await input.fill("/cal 2026-11 报销");
  await expect(summary).toContainText("2026-11-20");
  await expect(summary).toContainText("报销 · 办公用品");
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/#\/schedule$/);
});

