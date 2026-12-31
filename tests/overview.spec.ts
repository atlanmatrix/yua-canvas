import { openTextEditor, setE2eConfig } from "./helpers";
import { test, expect, type Page } from "@playwright/test";

async function saved(page: Page) {
  await expect(
    page.locator('.save-indicator[data-state="已保存至本地"]'),
  ).toBeVisible();
}

test("sidebar and search are fully removed, including the old shortcut", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("aside,.sidebar,.search")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("textbox", { name: "搜索画布" })).toHaveCount(0);
});

test("autosave waits 600ms after the last interaction and persists only the latest content silently", async ({
  page,
}) => {
  await setE2eConfig(page, { autosaveMs: 600 });
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.goto("/");
  await saved(page);
  await page.clock.pauseAt(new Date("2026-01-01T00:01:00Z"));
  await page.evaluate(() => {
    const writes: unknown[] = [];
    const blobs = new Map<string, Blob>();
    (window as any).__writes = writes;
    (window as any).__blobs = blobs;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === "boards" && key === "main")
        writes.push(structuredClone(value));
      else if (this.name === "blobs" && typeof key === "string" && value?.blob instanceof Blob)
        blobs.set(key, value.blob);
      return put.call(this, value, key!);
    };
  });
  const writes = () =>
    page.evaluate(async () => {
      const capturedBlobs: Map<string, Blob> = (window as any).__blobs;
      const readBlob = async (ref: any): Promise<string> => {
        if (ref && typeof ref.text === "function") return ref.text();
        if (ref?.__yuaBlobRef === 1 && typeof ref.hash === "string") {
          const hit = capturedBlobs.get(ref.hash);
          if (hit) return hit.text();
          const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const req = indexedDB.open("yua-canvas");
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
          });
          try {
            const rec = await new Promise<any>((resolve, reject) => {
              const req = db.transaction("blobs").objectStore("blobs").get(ref.hash);
              req.onsuccess = () => resolve(req.result);
              req.onerror = () => reject(req.error);
            });
            return rec?.blob ? rec.blob.text() : "";
          } finally {
            db.close();
          }
        }
        return "";
      };
      return Promise.all(
        (window as any).__writes.map(async (board: any) => ({
          ...board,
          cards: await Promise.all(
            board.cards.map(async (c: any) => ({
              ...c,
              _text: c.blob ? await readBlob(c.blob) : c.text,
            })),
          ),
        })),
      );
    });
  await openTextEditor(page);
  await page.getByRole("textbox", { name: "文件内容" }).fill("自动保存内容");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.locator(".save-indicator")).toHaveAttribute(
    "data-state",
    "正在保存…",
  );
  await page.clock.runFor(500);
  expect(await writes()).toHaveLength(0);
  // Even an operation without a board edit restarts the pending countdown.
  await page.getByRole("button", { name: "缩小", exact: true }).click();
  await page.clock.runFor(599);
  expect(await writes()).toHaveLength(0);
  await page.keyboard.press("ArrowRight");
  await page.clock.runFor(599);
  expect(await writes()).toHaveLength(0);
  await page.clock.runFor(1);
  await saved(page);
  const result = await writes();
  expect(result).toHaveLength(1);
  expect(result[0].cards[0]._text).toBe("自动保存内容");
  const x = await page
    .getByTestId("card")
    .evaluate((el) => parseFloat((el as HTMLElement).style.left));
  expect(result[0].cards[0].x).toBe(x);
  await expect(page.getByRole("status")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("card")).toContainText("自动保存内容");
});

const card = (id: string, kind: string, x: number, y: number) => ({
  id,
  kind,
  x,
  y,
  width: 220,
  height: 140,
  title: "",
  text: id,
  color: "#ffffff",
  ...(kind === "todo"
    ? { tasks: [{ id: "t", text: "任务", done: false }] }
    : {}),
});

test("minimap fits all elements and migrated canvases at any spread and navigates", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("import").setInputFiles({
    name: "overview.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        cards: [
          card("远处笔记", "text", -50000, -30000),
          card("任务列表", "todo", 50000, 30000),
          {
            ...card("文件", "file", -10000, 10000),
            title: "readme.txt",
            blob: "data:text/plain;base64,aGVsbG8=",
          },
          {
            ...card("图像", "image", 10000, -10000),
            title: "pixel.png",
            blob: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
          },
        ],
        groups: [
          {
            id: "g",
            name: "空分组",
            bounds: { x: 0, y: 0, width: 400, height: 300 },
          },
        ],
        connections: [
          {
            id: "c",
            from: { card: "远处笔记", side: "e" },
            to: { card: "任务列表", side: "w" },
          },
        ],
      }),
    ),
  });
  await page.getByRole("button", { name: "确认替换" }).click();
  const map = page.getByTestId("minimap");
  await expect(map.locator("[data-minimap-card]")).toHaveCount(5);
  await expect(map.locator("[data-minimap-card] image")).toHaveAttribute(
    "href",
    /^blob:/,
  );
  await expect(map.locator('[data-minimap-card="g"]')).toHaveCount(1);
  await expect(map.locator("[data-minimap-connection]")).toHaveCount(1);
  const allFit = () =>
    map.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return [
        ...el.querySelectorAll(
          "[data-minimap-card], [data-minimap-group], [data-minimap-connection]",
        ),
      ].every((node) => {
        const b = node.getBoundingClientRect();
        return (
          b.left >= r.left &&
          b.top >= r.top &&
          b.right <= r.right &&
          b.bottom <= r.bottom
        );
      });
    });
  expect(await allFit()).toBe(true);
  await expect(page.getByTestId("card")).toHaveCount(5);
  await expect(map.locator("[data-minimap-card]")).toHaveCount(5);
  const far = map.locator('[data-minimap-card="任务列表"]');
  const b = await far.boundingBox();
  // At this scale a whole card is less than one pixel wide. Check the exact
  // clicked world coordinate rather than assuming pixel-perfect card centering.
  const click = {
    x: Math.round(b!.x + b!.width / 2),
    y: Math.round(b!.y + b!.height / 2),
  };
  const target = await map.getByTestId("minimap-world").evaluate((el, p) => {
    const v = new DOMPoint(p.x, p.y).matrixTransform(
      (el as SVGGElement).getScreenCTM()!.inverse(),
    );
    return { x: v.x, y: v.y };
  }, click);
  await page.mouse.click(click.x, click.y);
  const center = await page.locator(".world").evaluate((el) => {
    const matrix = new DOMMatrix(getComputedStyle(el).transform);
    const canvas = el.parentElement!;
    return {
      x: (canvas.clientWidth / 2 - matrix.e) / matrix.a,
      y: (canvas.clientHeight / 2 - matrix.f) / matrix.d,
    };
  });
  expect(center.x).toBeCloseTo(target.x, 0);
  expect(center.y).toBeCloseTo(target.y, 0);
  const before = +(await map
    .getByTestId("minimap-viewport")
    .getAttribute("width"))!;
  await page.getByRole("button", { name: "放大", exact: true }).click();
  expect(
    +(await map.getByTestId("minimap-viewport").getAttribute("width"))!,
  ).toBeLessThan(before);
  expect(await allFit()).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await allFit()).toBe(true);
  const mobile = await map.boundingBox();
  expect(mobile!.x).toBeGreaterThanOrEqual(0);
  expect(mobile!.x + mobile!.width).toBeLessThan(390);
});

test("3D layered view is fully removed", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("minimap")).toBeVisible();
  await expect(page.locator(".minimap-layer-view")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "分层视图", exact: true }),
  ).toHaveCount(0);

  await page.getByTestId("minimap").click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "分层视图" })).toHaveCount(0);

  await page.goto("/#/3d");
  await expect(page.locator(".canvas")).toBeVisible();
  await expect(page.locator(".canvas3d-page, .canvas3d-stage")).toHaveCount(0);

  await page.getByRole("button", { name: "使用说明", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "使用说明", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toContainText("分层视图");
});
