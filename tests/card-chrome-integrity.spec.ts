import { test, expect, type Locator, type Page } from "@playwright/test";
import { extractCardKinds } from "../scripts/check-card-chrome.mjs";
import { defaultAgent } from "../src/agent";
import { newFlowchart } from "../src/flowchartData";
import { newMindMap } from "../src/mindMapData";
import { newGame } from "../src/relaxGames";

test.use({ viewport: { width: 1440, height: 960 } });

const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const TINY_TXT_DATA_URL = "data:text/plain;base64,SGVsbG8gd29ybGQ=";

type FixtureCard = {
  id: string;
  kind: string;
  title: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  displayMode?: "small" | "medium" | "large";
  mime?: string;
  blob?: string;
  editableFile?: boolean;
  tasks?: { id: string; text: string; done: boolean }[];
  canvas?: { version: number; cards: unknown[]; groups: unknown[] };
  remark?: string;
  masked?: boolean;
};

type FixtureFactory = (id: string, x: number, y: number) => FixtureCard;

const SCHEDULE_JSON = JSON.stringify({
  month: "2026-12",
  selectedDate: "2026-12-03",
  items: [
    {
      id: "s-1",
      date: "2026-12-03",
      time: "10:00-11:00",
      title: "契约检查日程",
      tone: "info",
    },
  ],
});

const MATTER_JSON = JSON.stringify({
  version: 1,
  date: "2026-12-03",
  time: "14:00-15:00",
  title: "契约检查事项",
  tone: "danger",
  checkable: true,
  reminder: { enabled: true, advanceValue: 1, advanceUnit: "day" },
});

const CARD_FIXTURES: Record<string, FixtureFactory> = {
  text: (id, x, y) => ({
    id,
    kind: "text",
    title: "",
    text: "普通文本内容",
    x,
    y,
    width: 220,
    height: 120,
    color: "#ffffff",
  }),
  "text-link": (id, x, y) => ({
    id,
    kind: "text",
    title: "",
    text: "https://example.com/docs",
    x,
    y,
    width: 240,
    height: 42,
    color: "#ffffff",
  }),
  image: (id, x, y) => ({
    id,
    kind: "image",
    title: "sample.png",
    text: "",
    mime: "image/png",
    blob: TINY_PNG_DATA_URL,
    x,
    y,
    width: 200,
    height: 140,
    color: "#ffffff",
  }),
  file: (id, x, y) => ({
    id,
    kind: "file",
    title: "sample.txt",
    text: "",
    mime: "text/plain",
    editableFile: false,
    blob: TINY_TXT_DATA_URL,
    x,
    y,
    width: 220,
    height: 140,
    color: "#ffffff",
  }),
  todo: (id, x, y) => ({
    id,
    kind: "todo",
    title: "待办列表",
    text: "",
    tasks: [
      { id: "t1", text: "检查端口", done: false },
      { id: "t2", text: "检查外框", done: true },
    ],
    x,
    y,
    width: 220,
    height: 150,
    color: "#ffffff",
  }),
  canvas: (id, x, y) => ({
    id,
    kind: "canvas",
    title: "嵌套画布",
    text: "",
    x,
    y,
    width: 220,
    height: 150,
    color: "#ffffff",
    canvas: { version: 1, cards: [], groups: [] },
  }),
  miniature: (id, x, y) => ({
    id,
    kind: "miniature",
    title: "3D 场景",
    text: "https://example.com/scene",
    x,
    y,
    width: 220,
    height: 150,
    color: "#ffffff",
  }),
  mindmap: (id, x, y) => ({
    id,
    kind: "mindmap",
    title: "思维导图",
    text: JSON.stringify(newMindMap()),
    x,
    y,
    width: 220,
    height: 150,
    color: "#ffffff",
  }),
  mermaid: (id, x, y) => ({
    id,
    kind: "mermaid",
    title: "",
    text: "flowchart LR\nA-->B",
    x,
    y,
    width: 220,
    height: 150,
    color: "#ffffff",
  }),
  flowchart: (id, x, y) => ({
    id,
    kind: "flowchart",
    title: "流程图",
    text: JSON.stringify(newFlowchart((s) => s)),
    x,
    y,
    width: 240,
    height: 160,
    color: "#ffffff",
  }),
  vscode: (id, x, y) => ({
    id,
    kind: "vscode",
    title: "workspace",
    text: "/tmp/workspace",
    x,
    y,
    width: 260,
    height: 44,
    color: "#ffffff",
  }),
  iterm2: (id, x, y) => ({
    id,
    kind: "iterm2",
    title: "iTerm2",
    text: "echo hello",
    x,
    y,
    width: 240,
    height: 140,
    color: "#ffffff",
  }),
  agent: (id, x, y) => ({
    id,
    kind: "agent",
    title: "Agent",
    text: JSON.stringify(defaultAgent),
    x,
    y,
    width: 260,
    height: 180,
    color: "#ffffff",
  }),
  schedule: (id, x, y) => ({
    id,
    kind: "schedule",
    title: "日程",
    text: SCHEDULE_JSON,
    x,
    y,
    width: 280,
    height: 180,
    color: "#ffffff",
  }),
  matter: (id, x, y) => ({
    id,
    kind: "matter",
    title: "契约检查事项",
    text: MATTER_JSON,
    x,
    y,
    width: 280,
    height: 170,
    color: "#ffffff",
  }),
  calculator: (id, x, y) => ({
    id,
    kind: "calculator",
    title: "计算器",
    text: "{}",
    x,
    y,
    width: 240,
    height: 180,
    color: "#ffffff",
  }),
  weather: (id, x, y) => ({
    id,
    kind: "weather",
    title: "天气",
    text: "{}",
    x,
    y,
    width: 240,
    height: 180,
    color: "#ffffff",
  }),
  calendar: (id, x, y) => ({
    id,
    kind: "calendar",
    title: "日历",
    text: SCHEDULE_JSON,
    x,
    y,
    width: 280,
    height: 180,
    color: "#ffffff",
  }),
  "calendar-large": (id, x, y) => ({
    id,
    kind: "calendar",
    displayMode: "large",
    title: "月历日程",
    text: SCHEDULE_JSON,
    x,
    y,
    width: 720,
    height: 440,
    color: "#ffffff",
  }),
  distance: (id, x, y) => ({
    id,
    kind: "distance",
    title: "距离转换",
    text: "{}",
    x,
    y,
    width: 240,
    height: 180,
    color: "#ffffff",
  }),
  temperature: (id, x, y) => ({
    id,
    kind: "temperature",
    title: "温度转换",
    text: "{}",
    x,
    y,
    width: 240,
    height: 180,
    color: "#ffffff",
  }),
  currency: (id, x, y) => ({
    id,
    kind: "currency",
    title: "汇率转换",
    text: "{}",
    x,
    y,
    width: 240,
    height: 180,
    color: "#ffffff",
  }),
  minesweeper: (id, x, y) => ({
    id,
    kind: "minesweeper",
    title: "扫雷",
    text: JSON.stringify(newGame("minesweeper")),
    x,
    y,
    width: 240,
    height: 180,
    color: "#ffffff",
  }),
  snake: (id, x, y) => ({
    id,
    kind: "snake",
    title: "贪吃蛇",
    text: JSON.stringify(newGame("snake")),
    x,
    y,
    width: 240,
    height: 180,
    color: "#ffffff",
  }),
  "2048": (id, x, y) => ({
    id,
    kind: "2048",
    title: "2048",
    text: JSON.stringify(newGame("2048")),
    x,
    y,
    width: 240,
    height: 180,
    color: "#ffffff",
  }),
};

async function importCards(page: Page, cards: FixtureCard[]) {
  await page.getByTestId("import").setInputFiles({
    name: "chrome-contract.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ version: 1, groups: [], cards })),
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  await expect(page.getByTestId("card")).toHaveCount(cards.length);
  await page.mouse.click(10, 10);
}

async function selectCardSafe(card: Locator, kind: string) {
  const isAddress = await card.evaluate(
    (el) => !!el.querySelector(".note-link-icon"),
  );
  if (kind === "canvas") {
    await card.click({ position: { x: 14, y: 14 } });
  } else if (isAddress) {
    const box = (await card.boundingBox())!;
    await card.click({
      position: {
        x: Math.floor(box.width * 0.6),
        y: Math.floor(box.height / 2),
      },
    });
  } else {
    await card.click({ position: { x: 16, y: 16 } });
  }
  await expect(card).toHaveClass(/\bselected\b/);
  await expect(card.page().locator(".context-menu")).toHaveCount(0);
}

async function assertHostAndViewportContract(card: Locator) {
  const styles = await card.evaluate((el) => {
    const cs = getComputedStyle(el);
    const vp = el.querySelector<HTMLElement>(":scope > .component-viewport");
    const vpCs = vp ? getComputedStyle(vp) : null;
    const afterCs = getComputedStyle(el, "::after");
    return {
      overflowX: cs.overflowX,
      overflowY: cs.overflowY,
      clipPath: cs.clipPath,
      contain: cs.contain,
      outlineStyle: cs.outlineStyle,
      outlineWidth: parseFloat(cs.outlineWidth) || 0,
      borderTopColor: cs.borderTopColor,
      afterBoxShadow: afterCs.boxShadow,
      afterBorderStyle: afterCs.borderTopStyle,
      afterZIndex: afterCs.zIndex,
      hasViewport: !!vp,
      vpIsolation: vpCs?.isolation ?? null,
      vpZIndex: vpCs?.zIndex ?? null,
      diagramFrame: el.hasAttribute("data-diagram-frame"),
      isMiniature: el.classList.contains("card-miniature"),
    };
  });

  expect(styles.overflowX).toBe("visible");
  expect(styles.overflowY).toBe("visible");
  expect(styles.clipPath).toBe("none");
  expect(styles.contain).not.toMatch(/\b(paint|strict|content)\b/);

  if (styles.hasViewport) {
    expect(styles.vpIsolation).toBe("isolate");
    expect(styles.vpZIndex).toBe("0");
  }

  if (styles.diagramFrame) {
    expect(styles.afterBorderStyle).toBe("dashed");
    expect(styles.afterZIndex).toBe("1");
  } else if (styles.isMiniature) {
    expect(styles.borderTopColor).not.toBe("rgba(0, 0, 0, 0)");
  } else {
    expect(styles.outlineStyle).toBe("solid");
    expect(styles.outlineWidth).toBeGreaterThanOrEqual(2);
    expect(styles.afterBoxShadow).not.toBe("none");
    expect(styles.afterZIndex).toBe("1");
  }
}

async function assertChromeHitTestable(
  page: Page,
  card: Locator,
  expectedSidePorts: string[],
  checkResizeHandles: boolean,
) {
  // Hover card cleanly (avoiding left icon button on address pills) to activate ports & floating toolbar
  const hoverMeta = await card.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return {
      isAddress: !!el.querySelector(".note-link-icon"),
      width: r.width,
      height: r.height,
    };
  });
  await card.hover({
    position: hoverMeta.isAddress
      ? {
          x: Math.floor(hoverMeta.width * 0.6),
          y: Math.floor(hoverMeta.height / 2),
        }
      : { x: 16, y: 16 },
  });

  // 1. Floating toolbar sits above the card and .card-more receives clicks cleanly
  const toolbar = card.locator(":scope > .card-toolbar");
  await expect(toolbar).toHaveCSS("opacity", "1");
  await expect(toolbar).toHaveCSS("pointer-events", "auto");
  const cardBox = (await card.boundingBox())!;
  const toolbarBox = (await toolbar.boundingBox())!;
  expect(toolbarBox.y + toolbarBox.height).toBeLessThanOrEqual(cardBox.y + 1);

  const moreBtn = toolbar.locator(".card-more");
  const moreHit = await moreBtn.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    const describeHit = (node: Element | null) => {
      if (!node) return "null";
      const nr = node.getBoundingClientRect();
      return `${node.tagName.toLowerCase()}.${String(node.className).replace(/\s+/g, ".")}@(${Math.round(nr.left)},${Math.round(nr.top)},${Math.round(nr.width)}x${Math.round(nr.height)})`;
    };
    return {
      ok: !!hit && (hit === el || el.contains(hit)),
      cx: Math.round(cx),
      cy: Math.round(cy),
      info: describeHit(hit),
    };
  });
  expect(
    moreHit.ok,
    `more button hit failed at (${moreHit.cx},${moreHit.cy}): hit=${moreHit.info}`,
  ).toBe(true);

  // 2. Check all border connection ports (both center and outer protruding edge)
  for (const side of expectedSidePorts) {
    const port = card.locator(`:scope > .connection-port.port-${side}`).first();
    await expect(port).toHaveCSS("opacity", "1");
    await expect(port).toHaveCSS("pointer-events", "auto");
    const hitResult = await port.evaluate((el, portSide) => {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const offset = Math.min(4, r.width / 4);
      const ox =
        portSide === "e" ? cx + offset : portSide === "w" ? cx - offset : cx;
      const oy =
        portSide === "s" ? cy + offset : portSide === "n" ? cy - offset : cy;
      const centerHit = document.elementFromPoint(cx, cy);
      const outerHit = document.elementFromPoint(ox, oy);
      const describeHit = (node: Element | null) => {
        if (!node) return "null";
        const nr = node.getBoundingClientRect();
        return `${node.tagName.toLowerCase()}.${String(node.className).replace(/\s+/g, ".")}@(${Math.round(nr.left)},${Math.round(nr.top)},${Math.round(nr.width)}x${Math.round(nr.height)})`;
      };
      return {
        width: r.width,
        height: r.height,
        centerOk: !!centerHit && centerHit.closest(".connection-port") === el,
        outerOk: !!outerHit && outerHit.closest(".connection-port") === el,
        centerInfo: describeHit(centerHit),
        outerInfo: describeHit(outerHit),
        cx: Math.round(cx),
        cy: Math.round(cy),
      };
    }, side);
    expect(hitResult.width).toBeGreaterThanOrEqual(24);
    expect(hitResult.height).toBeGreaterThanOrEqual(24);
    expect(
      hitResult.centerOk,
      `center hit failed for port-${side} at (${hitResult.cx},${hitResult.cy}): hit=${hitResult.centerInfo}`,
    ).toBe(true);
    expect(
      hitResult.outerOk,
      `outer hit failed for port-${side} at (${hitResult.cx},${hitResult.cy}): hit=${hitResult.outerInfo}`,
    ).toBe(true);
  }

  // Also check task ports if present (e.g. todo cards)
  const taskPorts = card.locator(":scope > .connection-port.task-port");
  const taskPortCount = await taskPorts.count();
  for (let i = 0; i < taskPortCount; i++) {
    const tp = taskPorts.nth(i);
    if ((await tp.evaluate((el) => getComputedStyle(el).visibility)) === "hidden")
      continue;
    await expect(tp).toHaveCSS("opacity", "1");
    const ok = await tp.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(
        r.left + r.width / 2,
        r.top + r.height / 2,
      );
      return !!hit && hit.closest(".connection-port") === el;
    });
    expect(ok).toBe(true);
  }

  // 3. Resize handle stays hit-testable above inner viewport
  if (checkResizeHandles) {
    const resizeE = card.locator(":scope > .card-resize.resize-e");
    await expect(resizeE).toBeVisible();
    const resizeHit = await resizeE.evaluate((el) => {
      const r = el.getBoundingClientRect();
      // Sample near upper quarter so .port-e midpoint does not overlap it
      const hy = r.top + Math.min(6, r.height * 0.15);
      const hx = r.left + r.width / 2;
      const hit = document.elementFromPoint(hx, hy);
      const describeHit = (node: Element | null) => {
        if (!node) return "null";
        const nr = node.getBoundingClientRect();
        return `${node.tagName.toLowerCase()}.${String(node.className).replace(/\s+/g, ".")}@(${Math.round(nr.left)},${Math.round(nr.top)},${Math.round(nr.width)}x${Math.round(nr.height)})`;
      };
      return {
        width: r.width,
        height: r.height,
        ok:
          !!hit &&
          (hit === el ||
            hit.classList.contains("card-resize") ||
            !!hit.closest(".connection-port")),
        hx: Math.round(hx),
        hy: Math.round(hy),
        info: describeHit(hit),
      };
    });
    expect(resizeHit.width).toBeGreaterThan(0);
    expect(resizeHit.height).toBeGreaterThan(0);
    expect(
      resizeHit.ok,
      `resize-e hit failed at (${resizeHit.hx},${resizeHit.hy}): hit=${resizeHit.info}`,
    ).toBe(true);
  }

  // Move mouse away before testing next card
  await page.mouse.move(5, 5);
}

test.beforeEach(async ({ page }) => {
  await page.route("https://example.com/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><html><body>scene</body></html>",
    }),
  );
  await page.route("https://api.exchangerate.host/**", (route) =>
    route.abort(),
  );
  await page.route("https://geocoding-api.open-meteo.com/**", (route) =>
    route.abort(),
  );
  await page.route("https://api.open-meteo.com/**", (route) => route.abort());
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();
});

test("CARD_FIXTURES covers 100% of Card['kind'] definitions in storage/tools/relaxGames", () => {
  const allKinds = extractCardKinds(process.cwd());
  const covered = new Set(Object.keys(CARD_FIXTURES));
  const missing = allKinds.filter((k) => !covered.has(k));
  expect(missing).toEqual([]);
});

test("every card kind preserves visible overflow, isolated viewport, selection outline/halo, ports, toolbar, and resize handles", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const batches: string[][] = [
    ["text", "text-link", "image", "file"],
    ["todo", "canvas", "miniature", "mindmap"],
    ["mermaid", "flowchart", "vscode", "iterm2"],
    ["agent", "schedule", "matter", "calculator"],
    ["weather", "calendar", "distance", "temperature"],
    ["currency", "minesweeper", "snake", "2048"],
    ["calendar-large"],
  ];

  const slots = [
    { x: 0, y: 0 },
    { x: 340, y: 0 },
    { x: 0, y: 230 },
    { x: 340, y: 230 },
  ];

  for (const batch of batches) {
    const cards = batch.map((variant, i) => {
      const pos = batch.length === 1 ? { x: 0, y: 0 } : slots[i];
      return CARD_FIXTURES[variant](`f-${variant}`, pos.x, pos.y);
    });
    await importCards(page, cards);
    if (batch.length === 1) {
      await page.locator(".zoom-percentage").click();
      await expect(page.locator(".zoom-percentage")).toHaveText("100%");
      const box = (await page.locator(".card").first().boundingBox())!;
      const dx = box.x + box.width > 1130 ? 1130 - (box.x + box.width) : 0;
      const dy = box.y < 190 ? 190 - box.y : 0;
      if (dx !== 0 || dy !== 0) {
        await page.mouse.move(24, 300);
        await page.mouse.down({ button: "right" });
        await page.mouse.move(24 + dx, 300 + dy, { steps: 8 });
        await page.mouse.up({ button: "right" });
      }
    }

    for (const variant of batch) {
      const cardData = cards.find((c) => c.id === `f-${variant}`)!;
      const card = page.locator(`.card[data-card-id="f-${variant}"]`);
      await expect(card).toBeVisible();
      await selectCardSafe(card, cardData.kind);
      await assertHostAndViewportContract(card);
      const sidePorts =
        cardData.kind === "todo" ? ["n", "s"] : ["n", "s", "e", "w"];
      await assertChromeHitTestable(page, card, sidePorts, true);
    }
  }
});

test("hostile inner z-index: 99999 elements inside .component-viewport cannot occlude ports, toolbar, or resize handles", async ({
  page,
}) => {
  const variants = ["matter", "agent", "calculator", "text", "schedule"];
  const slots = [
    { x: 0, y: 0 },
    { x: 340, y: 0 },
    { x: 0, y: 220 },
    { x: 340, y: 220 },
    { x: 170, y: 440 },
  ];
  const cards = variants.map((v, i) =>
    CARD_FIXTURES[v](`adv-${v}`, slots[i].x, slots[i].y),
  );
  await importCards(page, cards);

  for (const v of variants) {
    const card = page.locator(`.card[data-card-id="adv-${v}"]`);
    await selectCardSafe(card, v);

    // Inject an adversarial high-z-index full-bleed blocker inside .component-viewport
    await card.evaluate((el) => {
      const vp = el.querySelector<HTMLElement>(":scope > .component-viewport");
      if (!vp) throw new Error("Expected .component-viewport");
      const blocker = document.createElement("div");
      blocker.className = "adversarial-z-blocker";
      blocker.style.cssText =
        "position:absolute;inset:-18px;z-index:99999;pointer-events:auto;background:rgba(255,0,0,0.35);";
      vp.appendChild(blocker);
    });

    await assertHostAndViewportContract(card);
    await assertChromeHitTestable(page, card, ["n", "s", "e", "w"], true);
  }
});

test("dark mode, remarks, small icon mode, and masked states keep chrome unclipped and hit-testable", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const cards: FixtureCard[] = [
    {
      ...CARD_FIXTURES.matter("state-matter-remark", 90, 120),
      remark: "外置备注气泡不应被遮挡",
    },
    {
      ...CARD_FIXTURES.calendar("state-calendar-small", 640, 120),
      displayMode: "small",
    },
    {
      ...CARD_FIXTURES.text("state-text-masked", 640, 280),
      masked: true,
    },
  ];
  await importCards(page, cards);

  // 1. Matter card with dark mode + external remark
  const matterCard = page.locator('.card[data-card-id="state-matter-remark"]');
  await selectCardSafe(matterCard, "matter");
  await assertHostAndViewportContract(matterCard);
  await assertChromeHitTestable(page, matterCard, ["n", "s", "e", "w"], true);

  const remark = matterCard.locator(":scope > .component-remark");
  await expect(remark).toBeVisible();
  const remarkGeometry = await matterCard.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const rem = el
      .querySelector(":scope > .component-remark")!
      .getBoundingClientRect();
    const hit = document.elementFromPoint(rem.left + 12, rem.top + 12);
    return {
      outsideRight: rem.left > r.right,
      hitOk: !!hit && !!hit.closest(".component-remark"),
    };
  });
  expect(remarkGeometry.outsideRight).toBe(true);
  expect(remarkGeometry.hitOk).toBe(true);

  // 2. Small display mode card (ports + toolbar + selection outline, no resize handles)
  const smallCard = page.locator('.card[data-card-id="state-calendar-small"]');
  await selectCardSafe(smallCard, "calendar");
  await assertHostAndViewportContract(smallCard);
  await assertChromeHitTestable(page, smallCard, ["n", "s", "e", "w"], false);

  // 3. Masked card (ports + toolbar + selection outline + resize handle)
  const maskedCard = page.locator('.card[data-card-id="state-text-masked"]');
  await selectCardSafe(maskedCard, "text");
  await assertHostAndViewportContract(maskedCard);
  await assertChromeHitTestable(page, maskedCard, ["n", "s", "e", "w"], true);
});
