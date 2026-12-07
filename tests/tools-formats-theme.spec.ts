import { openSettings, exportCanvas } from "./settings-helper.mjs";
import { test, expect, type Page } from "@playwright/test";
const saved = (page: Page) =>
  expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
test("malformed currency and weather caches or responses show errors without crashing the canvas", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://api.frankfurter.dev/**", (route) =>
    route.fulfill({ json: { base: "USD", rates: "invalid" } }),
  );
  await page.route("https://api.open-meteo.com/**", (route) =>
    route.fulfill({
      json: {
        current: { temperature_2m: 22 },
        daily: { time: ["2026-10-28"] },
      },
    }),
  );
  await start(page);
  await page.evaluate(() => {
    localStorage.setItem(
      "yua-tool:rates:USD",
      JSON.stringify({
        saved: Date.now(),
        data: { base: "USD", date: "2026-10-28", rates: "invalid" },
      }),
    );
    localStorage.setItem(
      "yua-tool:weather:39.904:116.407",
      JSON.stringify({
        saved: Date.now(),
        data: {
          current: { temperature_2m: 22 },
          daily: { time: ["2026-10-28"] },
        },
      }),
    );
  });
  const currency = await tool(page, "计算器");
  await currency.getByRole("button", { name: "汇率", exact: true }).click();
  await expect(currency.getByLabel("转换结果")).toContainText("—");
  await currency
    .locator('.calculator-conversion-bar[data-conversion-mode="currency"]')
    .click();
  const currErrorDialog = page.getByRole("dialog", { name: "汇率计算" });
  await expect(currErrorDialog).toContainText("暂时无法获取汇率");
  await currErrorDialog.getByRole("button", { name: "关闭单位设置" }).click();
  const weather = await tool(page, "天气");
  await expect(weather).toContainText("暂时无法获取天气");
  await expect(
    page.getByRole("button", { name: "设置", exact: true }),
  ).toBeEnabled();
  expect(errors).toEqual([]);
});
async function start(page: Page) {
  await page.goto("/");
  await saved(page);
}
const toolSpacing = 440;
async function tool(page: Page, name: string) {
  const count = await page.getByTestId("card").count();
  await page
    .locator(".canvas")
    .click({ button: "right", position: { x: 100 + count * toolSpacing, y: 100 } });
  await page.getByRole("menuitem", { name: "新建工具", exact: true }).hover();
  await page
    .getByRole("menu", { name: "新建工具组件", exact: true })
    .getByRole("menuitem", { name, exact: true })
    .click();
  return page.getByTestId("card").last();
}
async function paste(page: Page, source: string) {
  await page.evaluate((source) => {
    const data = new DataTransfer();
    data.setData("text/plain", source);
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data }));
  }, source);
}
async function exported(page: Page) {
  const pending = page.waitForEvent("download");
  await openSettings(page);
  await exportCanvas(page);
  const stream = await (await pending).createReadStream(),
    chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString());
}
test("general tools omit the standalone conversion submenu and retain the clicked anchor", async ({
  page,
}) => {
  await start(page);
  await page
    .locator(".canvas")
    .click({ button: "right", position: { x: 100, y: 100 } });
  await page.getByRole("menuitem", { name: "新建", exact: true }).hover();
  await expect(
    page
      .getByRole("menu", { name: "新建组件", exact: true })
      .getByRole("menuitem", { name: "任务", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("menuitem", { name: "转换工具", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("menuitem", { name: "新建工具", exact: true }).hover();
  await expect(
    page
      .getByRole("menu", { name: "新建工具组件", exact: true })
      .getByRole("menuitem"),
  ).toHaveText([/^任务T$/, "事项", "计算器", "天气"]);
  await page.getByRole("menuitem", { name: "任务", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "任务内容 1" })).toBeFocused();
  await page.getByRole("textbox", { name: "任务内容 1" }).fill("Tool TODO");
  await page.keyboard.press("ControlOrMeta+Enter");
  const card = await tool(page, "计算器");
  const snapshot = await exported(page);
  expect(snapshot.cards.map((c: any) => c.kind)).toEqual([
    "todo",
    "calculator",
  ]);
  expect(snapshot.cards[1]).toMatchObject({
    displayMode: "medium",
    x: snapshot.cards[0].x + toolSpacing,
    y: snapshot.cards[0].y,
  });
  await expect(card.locator(".tool-component")).toBeVisible();
});
test("calculator evaluates arithmetic safely and keeps its expression/history after reload and JSON/ZIP transfers", async ({
  page,
}) => {
  await start(page);
  const card = await tool(page, "计算器"),
    input = card.getByRole("textbox", { name: "计算表达式" });
  await input.fill("(12.5 + 7.5) × 2 - 5%");
  await input.press("Enter");
  await expect(input).toHaveValue("39.95");
  await expect(card.locator(".calculator-history")).toContainText("39.95");
  await input.fill("globalThis.__executed = true");
  await input.press("Enter");
  await expect(card.getByRole("alert")).toBeVisible();
  expect(await page.evaluate(() => (window as any).__executed)).toBeUndefined();
  await input.fill("2^3^2");
  await input.press("Enter");
  await expect(input).toHaveValue("512");
  await input.blur();
  await saved(page);
  await page.reload();
  await expect(page.getByRole("textbox", { name: "计算表达式" })).toHaveValue(
    "512",
  );
  const snapshot = await exported(page);
  await page.evaluate(async (snapshot) => {
    const storage = await import("/src/storage.ts" as string),
      archive = await import("/src/archive.ts" as string);
    const board = await storage.importBoard(JSON.stringify(snapshot));
    const blob = await archive.createArchive({
      cards: board.cards,
      groups: [],
    });
    const result = await archive.readArchive(new File([blob], "tools.zip"), {
      x: 0,
      y: 0,
    });
    if (
      result.cards[0].text !== board.cards[0].text ||
      result.cards[0].kind !== "calculator"
    )
      throw Error("Tool state lost in ZIP");
  }, snapshot);
});
test("calculator conversion dock supports horizontal multi-select without checkboxes, live multi-row conversion, unit bubble popovers, saved state, and legacy cards", async ({
  page,
}) => {
  await start(page);
  const calc = await tool(page, "计算器");
  await expect(calc.locator('input[type="checkbox"]')).toHaveCount(0);
  const dockButtons = calc.locator(".calculator-conversion-dock button");
  await expect(dockButtons).toHaveText(["距离", "温度", "汇率"]);
  const box0 = (await dockButtons.nth(0).boundingBox())!;
  const box1 = (await dockButtons.nth(1).boundingBox())!;
  const box2 = (await dockButtons.nth(2).boundingBox())!;
  expect(box0.y).toBeCloseTo(box1.y, 1);
  expect(box1.y).toBeCloseTo(box2.y, 1);
  expect(box0.x).toBeLessThan(box1.x);
  expect(box1.x).toBeLessThan(box2.x);

  const tempToggle = calc.getByRole("button", { name: "温度", exact: true });
  const bgBefore = await tempToggle.evaluate(
    (el) => getComputedStyle(el).backgroundColor,
  );
  await tempToggle.click();
  await expect(tempToggle).toHaveAttribute("aria-pressed", "true");
  const bgAfter = await tempToggle.evaluate(
    (el) => getComputedStyle(el).backgroundColor,
  );
  expect(bgAfter).not.toBe(bgBefore);

  const input = calc.getByRole("textbox", { name: "计算表达式" });
  const tempRow = calc.locator(
    '.calculator-conversion-bar[data-conversion-mode="temperature"]',
  );
  await input.fill("0");
  await expect(tempRow.getByLabel("转换结果")).toContainText("32");
  await input.fill("-40");
  await expect(tempRow.getByLabel("转换结果")).toContainText("-40");
  await input.fill("10 + 15");
  await expect(tempRow.locator(".calculator-conversion-source")).toContainText(
    "= 25 °C",
  );
  await expect(tempRow.getByLabel("转换结果")).toContainText("77");
  await input.press("Enter");
  await expect(input).toHaveValue("25");
  await expect(tempRow.getByLabel("转换结果")).toContainText("77");

  await tempRow.click();
  const tempDialog = page.getByRole("dialog", { name: "摄氏度 / 华氏度" });
  await expect(tempDialog).toBeVisible();
  await tempDialog.getByRole("button", { name: "交换单位" }).click();
  await expect(
    tempDialog.getByRole("combobox", { name: "原始单位" }),
  ).toContainText("°F");
  await page.keyboard.press("Escape");
  await expect(tempDialog).toHaveCount(0);

  const distToggle = calc.getByRole("button", { name: "距离", exact: true });
  await distToggle.click();
  await expect(distToggle).toHaveAttribute("aria-pressed", "true");
  await expect(tempToggle).toHaveAttribute("aria-pressed", "true");
  await expect(calc.locator(".calculator-conversion-bar")).toHaveCount(2);

  const distRow = calc.locator(
    '.calculator-conversion-bar[data-conversion-mode="distance"]',
  );
  await input.fill("1609.344");
  await distRow.click();
  const distDialog = page.getByRole("dialog", { name: "距离单位转换" });
  await expect(distDialog.locator("select")).toHaveCount(0);
  await distDialog.getByRole("combobox", { name: "目标单位" }).click();
  await page.getByRole("option", { name: /\(mi\)/ }).click();
  await expect(distDialog).toBeVisible();
  await expect(distRow.getByLabel("转换结果")).toContainText("1 mi");
  await distDialog.getByRole("combobox", { name: "原始单位" }).click();
  await page.getByRole("option", { name: /\(in\)/ }).click();
  await distDialog.getByRole("combobox", { name: "目标单位" }).click();
  await page.getByRole("option", { name: /\(cm\)/ }).click();
  await page.locator(".canvas").click({ position: { x: 700, y: 120 } });
  await expect(distDialog).toHaveCount(0);

  await input.fill("2 × 5");
  await expect(distRow.getByLabel("转换结果")).toContainText("25.4 cm");
  await expect(tempRow.getByLabel("转换结果")).toContainText("-12.2222222222 °C");
  await input.fill("1");
  await expect(distRow.getByLabel("转换结果")).toContainText("2.54 cm");

  const snapshot = await exported(page);
  expect(JSON.parse(snapshot.cards[0].text)).toMatchObject({
    conversions: ["distance", "temperature"],
    conversionUnits: {
      distance: { from: "in", to: "cm" },
      temperature: { from: "F", to: "C" },
    },
    expression: "1",
  });

  await distToggle.click();
  await expect(distToggle).toHaveAttribute("aria-pressed", "false");
  await expect(calc.locator(".calculator-conversion-bar")).toHaveCount(1);
  await distToggle.click();
  await expect(distRow.getByLabel("转换结果")).toContainText("2.54 cm");
  await distToggle.click();
  await tempToggle.click();
  await expect(calc.locator(".calculator-conversion-bar")).toHaveCount(0);

  await page.route("https://api.frankfurter.dev/**", (route) =>
    route.fulfill({
      json: { base: "USD", date: "2026-10-28", rates: { CNY: 7.25 } },
    }),
  );
  await page.evaluate(async () => {
    const storage = await import("/src/storage.ts" as string);
    const legacyBoard = await storage.importBoard(
      JSON.stringify({
        version: 1,
        groups: [],
        cards: [
          {
            id: "legacy-dist",
            kind: "distance",
            title: "距离单位转换",
            text: JSON.stringify({ amount: "2", from: "in", to: "cm" }),
            x: 80,
            y: 100,
            color: "#ffffff",
            displayMode: "medium",
          },
          {
            id: "legacy-temp",
            kind: "temperature",
            title: "摄氏度 / 华氏度",
            text: JSON.stringify({ amount: "100", from: "C", to: "F" }),
            x: 420,
            y: 100,
            color: "#ffffff",
            displayMode: "medium",
          },
          {
            id: "legacy-curr",
            kind: "currency",
            title: "汇率计算",
            text: JSON.stringify({ amount: "10", from: "USD", to: "CNY" }),
            x: 760,
            y: 100,
            color: "#ffffff",
            displayMode: "medium",
          },
        ],
      }),
    );
    await storage.saveBoard(legacyBoard);
  });
  await page.reload();
  const legacyDist = page.locator('[data-card-id="legacy-dist"]');
  await expect(
    legacyDist.getByRole("textbox", { name: "计算表达式" }),
  ).toHaveValue("2");
  await expect(
    legacyDist.getByRole("button", { name: "距离", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(legacyDist.getByLabel("转换结果")).toContainText("5.08 cm");
  await legacyDist.getByRole("textbox", { name: "计算表达式" }).fill("2 + 3");
  await expect(legacyDist.getByLabel("转换结果")).toContainText("12.7 cm");
  await expect(
    page.locator('[data-card-id="legacy-temp"]').getByLabel("转换结果"),
  ).toContainText("212 °F");
  await expect(
    page.locator('[data-card-id="legacy-curr"]').getByLabel("转换结果"),
  ).toContainText("72.5 CNY");
});
test("currency uses dated live rates, reuses offline cache and reports failures without inventing rates", async ({
  page,
}) => {
  await page.route("https://api.frankfurter.dev/**", (route) =>
    route.fulfill({
      json: { base: "USD", date: "2026-10-28", rates: { CNY: 7.25, EUR: 0.9 } },
    }),
  );
  await start(page);
  const card = await tool(page, "计算器");
  await card.getByRole("button", { name: "汇率", exact: true }).click();
  await card.getByRole("textbox", { name: "计算表达式" }).fill("4 + 6");
  const currRow = card.locator(
    '.calculator-conversion-bar[data-conversion-mode="currency"]',
  );
  await expect(currRow.getByLabel("转换结果")).toContainText("72.5 CNY");
  await currRow.click();
  const currDialog = page.getByRole("dialog", { name: "汇率计算" });
  await expect(currDialog).toContainText("2026-10-28");
  await currDialog.getByRole("button", { name: "关闭单位设置" }).click();
  await saved(page);
  await page.unroute("https://api.frankfurter.dev/**");
  await page.route("https://api.frankfurter.dev/**", (route) => route.abort());
  await page.reload();
  await expect(page.getByLabel("转换结果")).toContainText("72.5");
  await page
    .locator('.calculator-conversion-bar[data-conversion-mode="currency"]')
    .click();
  await currDialog.getByRole("button", { name: "刷新汇率" }).click();
  await expect(currDialog.locator(".tool-data-status")).toContainText(
    "离线缓存",
  );
  await currDialog.getByRole("combobox", { name: "原始单位" }).click();
  await page.getByRole("option", { name: "EUR", exact: true }).click();
  await expect(page.getByLabel("转换结果")).toContainText("—");
  await expect(currDialog.locator(".tool-data-status")).toContainText(
    "暂时无法获取汇率",
  );
});
test("weather searches and saves a chosen city, renders forecast and reuses it offline", async ({
  page,
}) => {
  await page.route("https://geocoding-api.open-meteo.com/**", (route) =>
    route.fulfill({
      json: {
        results: [
          {
            id: 1,
            name: "Tokyo",
            country: "Japan",
            latitude: 35.68,
            longitude: 139.69,
          },
        ],
      },
    }),
  );
  await page.route("https://api.open-meteo.com/**", (route) =>
    route.fulfill({
      json: {
        current: {
          temperature_2m: 22,
          is_day: 0,
          weather_code: 2,
          time: "2026-10-28T22:15",
        },
        hourly: {
          time: [
            "2026-10-28T21:00",
            "2026-10-28T22:00",
            "2026-10-28T23:00",
            "2026-10-29T00:00",
            "2026-10-29T01:00",
            "2026-10-29T02:00",
            "2026-10-29T03:00",
          ],
          temperature_2m: [11, 10, 10, 9, 8, 7, 7],
          weather_code: [0, 0, 0, 2, 3, 61, 61],
          is_day: [0, 0, 0, 0, 0, 0, 0],
        },
        daily: {
          time: [
            "2026-10-28",
            "2026-10-29",
            "2026-10-30",
            "2026-10-31",
            "2026-11-01",
            "2026-11-02",
          ],
          weather_code: [2, 0, 0, 0, 61, 2],
          temperature_2m_max: [25, 13, 16, 18, 20, 15],
          temperature_2m_min: [16, 6, 7, 8, 11, 8],
        },
        timezone: "Asia/Tokyo",
      },
    }),
  );
  await start(page);
  const card = await tool(page, "天气");
  await expect(card.locator(".weather-current")).toContainText("22°");
  await card.getByRole("button", { name: "搜索城市" }).click();
  await card.getByRole("textbox", { name: "搜索城市" }).fill("Tokyo");
  await card.getByRole("button", { name: "查找城市" }).click();
  await card.getByRole("button", { name: "Tokyo · Japan" }).click();
  await expect(card.locator(".weather-location")).toContainText("Tokyo, Japan");
  await expect(card.locator(".weather-hourly time")).toHaveText([
    "22",
    "23",
    "00",
    "01",
    "02",
    "03",
  ]);
  await expect(card.locator(".weather-daily")).toHaveCount(0);
  const fits = () =>
    card
      .locator(".tool-body")
      .evaluate(
        (el) =>
          el.scrollWidth === el.clientWidth &&
          el.scrollHeight === el.clientHeight,
      );
  expect(await fits()).toBe(true);
  await card.locator(".tool-heading").click({ button: "right" });
  await page.getByRole("menuitemradio", { name: "显示模式：大" }).click();
  await expect(card.locator(".weather-daily time")).toHaveText([
    "周四",
    "周五",
    "周六",
    "周日",
    "周一",
  ]);
  await expect(card.locator(".weather-range")).toHaveCount(5);
  expect(await fits()).toBe(true);
  await saved(page);
  await page.reload();
  await expect(page.locator(".weather-location")).toContainText("Tokyo, Japan");
  await page.unroute("https://api.open-meteo.com/**");
  await page.route("https://api.open-meteo.com/**", (route) => route.abort());
  await page.getByRole("button", { name: "刷新天气" }).click();
  await expect(page.getByRole("status")).toContainText("离线缓存");
  expect(JSON.parse((await exported(page)).cards[0].text)).toMatchObject({
    latitude: 35.68,
    longitude: 139.69,
  });
});
test("standalone schedule month and selected date persist and all tools support masking and display modes", async ({
  page,
}) => {
  await start(page);
  await page.getByTestId("schedule-entry").click();
  const schedulePage = page.locator(".schedule-page");
  await expect(schedulePage).toBeVisible();
  await schedulePage.getByRole("button", { name: "下个月" }).click();
  const cell = schedulePage
    .locator(".schedule-month-cell:not([data-outside-month])")
    .first();
  const date = await cell.getAttribute("aria-label");
  await cell.click();
  await expect(cell).toHaveAttribute("aria-selected", "true");
  await expect(schedulePage).toHaveAttribute(
    "data-save-state",
    "已保存至本地",
  );
  await page.reload();
  await expect(page.locator(".schedule-page")).toBeVisible();
  await expect(
    page.getByRole("gridcell", { name: date!, exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "返回画布" }).click();
  await expect(page.locator(".schedule-page")).toHaveCount(0);

  const card = await tool(page, "天气");
  await page.locator(".tool-heading").click({ button: "right" });
  await page.getByRole("menuitemradio", { name: "显示模式：小" }).click();
  await expect(card.locator(".component-type-icon")).toHaveCount(1);
  await expect(card.locator(".tool-component")).toHaveCount(0);
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "遮罩", exact: true }).click();
  await expect(card.locator(".component-mask")).toHaveCount(1);
});
test("format detection preserves prose while recognizing code, data, configuration and explicit language fences", async ({
  page,
}) => {
  await start(page);
  const samples: [string, string][] = [
    ['{"name":"Yua","ready":true}', "json"],
    ['def greet(name):\n    return "Hi " + name', "py"],
    ["const answer = 42;\nconsole.log(answer);", "js"],
    ["interface User { name: string; }", "ts"],
    [".canvas { color: red; padding: 12px; }", "css"],
    ['#!/bin/bash\necho "hello"', "sh"],
    ["SELECT name FROM users WHERE id = 1;", "sql"],
    ["name: Yua\nversion: 1", "yaml"],
    ['package main\nfunc main() { println("hello") }', "go"],
    ['fn main() { println!("hello"); }', "rs"],
    ["FROM node:22\nWORKDIR /app\nRUN npm ci", "dockerfile"],
    ["```elixir\ndefmodule Hello do\nend\n```", "ex"],
    ["# A document\n\n**Bold text**", "md"],
    ['[project]\nname = "Yua"', "toml"],
    ["<div>Hello</div>", "html"],
    ['```haskell\nmain = putStrLn "Hello"\n```', "hs"],
  ];
  const results = await page.evaluate(async (samples) => {
    const mod = await import("/src/textFormats.ts" as string);
    return samples.map(([source]) => mod.detectTextFormat(source)?.extension);
  }, samples);
  expect(results).toEqual(samples.map(([, extension]) => extension));
  for (const prose of [
    "hello world",
    "普通文字保持原样",
    "123",
    "https://example.com",
    "flowchart is an ordinary word",
  ]) {
    await paste(page, prose);
    await expect(page.locator(".card-text").last()).toContainText(prose);
  }
  for (const [source, extension] of samples) {
    await paste(page, source);
    await expect(page.locator(".card-file").last()).toHaveAttribute(
      "aria-label",
      `pasted.${extension}`,
    );
  }
  await expect(
    page.locator(".card-file").last().locator('[data-code-state="ready"]'),
  ).toHaveCount(1, { timeout: 20000 });
  await expect(page.locator(".hljs-keyword")).not.toHaveCount(0);
  const snapshot = await exported(page),
    json = snapshot.cards.find((c: any) => c.title === "pasted.json");
  expect(Buffer.from(json.blob.split(",")[1], "base64").toString()).toBe(
    samples[0][0],
  );
});
test("uploaded source files and Markdown fences highlight safely, and editing updates language and original bytes", async ({
  page,
}) => {
  await start(page);
  await page.getByTestId("files").setInputFiles({
    name: "safe.py",
    mimeType: "text/plain",
    buffer: Buffer.from(
      'def greet():\n    return "<script>window.unsafe = true</script>"',
    ),
  });
  const card = page.locator(".card-file");
  await expect(
    card.locator('[data-code-language="python"][data-code-state="ready"]'),
  ).toHaveCount(1, { timeout: 20000 });
  await expect(card.locator(".hljs-keyword")).toContainText(["def", "return"]);
  expect(await page.evaluate(() => (window as any).unsafe)).toBeUndefined();
  await card.dblclick();
  await page.getByRole("button", { name: "编辑文件", exact: true }).click();
  await page
    .getByRole("textbox", { name: "文件内容" })
    .fill("def updated():\n    return 99");
  await page.getByRole("button", { name: "保存文件", exact: true }).click();
  await page.getByRole("button", { name: "关闭详情" }).click();
  await expect(card).toContainText("updated");
  await expect(card).not.toContainText("greet");
  await page.getByTestId("files").setInputFiles({
    name: "code.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(
      '# Code\n\n```rust\nfn main() { println!("safe"); }\n```',
    ),
  });
  await expect(
    page.locator(".markdown .language-rust .hljs-keyword"),
  ).not.toHaveCount(0, { timeout: 20000 });
});
test("English and dark/system preferences update live, preserve user content and restore after reload", async ({
  page,
}) => {
  await start(page);
  await expect(page.locator(".canvas")).toHaveCSS(
    "background-color",
    "rgb(239, 239, 239)",
  );
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
    "content",
    "#efefef",
  );
  await paste(page, "使用说明");
  await expect(page.getByTestId("schedule-entry")).toContainText("本日无日程");
  const card = await tool(page, "天气");
  await expect(card).toContainText("天气");
  await expect(page.locator(".card-text")).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );
  await expect(card).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await openSettings(page);
  await page.getByRole("slider", { name: "语言", exact: true }).press("End");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator(".card-text")).toHaveText("使用说明");
  await expect(page.getByTestId("schedule-entry")).toContainText(
    "No events today",
  );
  await expect(card).toContainText("Weather");
  await expect(card).not.toContainText("天气");
  await page
    .getByRole("slider", { name: "Appearance", exact: true })
    .press("ArrowLeft");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator(".canvas")).toHaveCSS(
    "background-color",
    "rgb(11, 17, 30)",
  );
  await page
    .locator(".canvas")
    .click({ button: "right", position: { x: 100, y: 80 } });
  await expect(
    page.getByRole("menuitem", { name: "Conversion tools", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("menuitem", { name: "New tool", exact: true }).hover();
  const newToolMenu = page.getByRole("menu", {
    name: "New tool menu",
    exact: true,
  });
  await expect(newToolMenu.getByRole("menuitem")).toHaveText([
    /^TODOT$/,
    "Matter",
    "Calculator",
    "Weather",
  ]);
  await newToolMenu.getByRole("menuitem", { name: "Calculator", exact: true }).click();
  const calc = page.locator(".card-calculator").last();
  await expect(calc.locator(".calculator-conversion-dock button")).toHaveText([
    "Distance",
    "Temp",
    "Currency",
  ]);
  await calc.getByRole("button", { name: "Distance", exact: true }).click();
  await calc.getByRole("textbox", { name: "Expression", exact: true }).fill("10");
  await expect(calc.getByLabel("Converted value")).toContainText("0.01 km");
  await calc
    .locator('.calculator-conversion-bar[data-conversion-mode="distance"]')
    .click();
  await expect(
    page.getByRole("dialog", { name: "Distance converter" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Help", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Help", exact: true }),
  ).toContainText("Keyboard shortcuts");
  await expect(page.getByRole("dialog")).not.toContainText("画布");
  await page.getByRole("button", { name: "Close help", exact: true }).click();
  await saved(page);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await openSettings(page);
  await page.getByRole("slider", { name: "Appearance" }).press("End");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("slider", { name: "Language" }).press("Home");
  await expect(
    page.getByRole("button", { name: "使用说明", exact: true }),
  ).toBeVisible();
});
