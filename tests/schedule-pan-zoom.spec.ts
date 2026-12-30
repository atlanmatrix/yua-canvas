import { expect, test } from "@playwright/test";
import { openSchedule, waitScheduleSaved } from "./schedule-helpers";

test("right-click 2D drag shows distinct sheet boundaries, navigates smoothly across months and years past 50%, and supports Escape cancel", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 9, 0, 0) });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const schedule = await openSchedule(page);
  const viewport = schedule.locator(".schedule-pan-viewport");
  const activeSheet = schedule.locator(".schedule-grid-wrap");
  const monthLabel = schedule.locator(".schedule-week-range");
  const returnCurrentBtn = schedule
    .locator(".schedule-header")
    .getByRole("button", { name: "回到当前月份" });
  await expect(monthLabel).toHaveText("2026年12月");
  await expect(returnCurrentBtn).toHaveCount(0);
  await expect(schedule.locator(".schedule-pan-neighbor")).toHaveCount(0);

  // Verify contextmenu is prevented inside the schedule pan viewport
  const ctxPrevented = await viewport.evaluate((el) => {
    const evt = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
    });
    el.dispatchEvent(evt);
    return evt.defaultPrevented;
  });
  expect(ctxPrevented).toBe(true);

  const dragRight = async (
    startXRatio: number,
    startYRatio: number,
    dxRatio: number,
    dyRatio: number,
  ) => {
    const box = (await viewport.boundingBox())!;
    const sx = box.x + box.width * startXRatio;
    const sy = box.y + box.height * startYRatio;
    const ex = box.x + box.width * (startXRatio + dxRatio);
    const ey = box.y + box.height * (startYRatio + dyRatio);
    await page.mouse.move(sx, sy);
    await page.mouse.down({ button: "right" });
    await page.mouse.move(ex, ey, { steps: 10 });
  };

  const waitSettled = async () => {
    await expect(viewport).not.toHaveAttribute("data-pan-phase");
    await expect(schedule.locator(".schedule-pan-neighbor")).toHaveCount(0);
    await expect(schedule.locator(".schedule-pan-stage")).toHaveJSProperty(
      "style.transform",
      "",
    );
  };

  // 1. Drag <= 50% (35% right & down) -> shows clear gutter gaps & target frame, snaps back to 2026-12
  await dragRight(0.25, 0.25, 0.35, 0.35);
  await expect(schedule).toHaveAttribute("data-panning", "true");
  await expect(viewport).toHaveAttribute("data-pan-phase", "dragging");
  const midUpNeighbor = schedule.locator(
    '.schedule-pan-neighbor[data-pan-col="0"][data-pan-row="-1"]',
  );
  const midLeftNeighbor = schedule.locator(
    '.schedule-pan-neighbor[data-pan-col="-1"][data-pan-row="0"]',
  );
  await expect(midUpNeighbor).toHaveAttribute("data-pan-month", "2026-11");
  await expect(midLeftNeighbor).toHaveAttribute("data-pan-month", "2025-12");
  await expect(activeSheet).toHaveAttribute("data-pan-target", "true");
  await expect(
    schedule.locator(".schedule-pan-active-overlay .schedule-pan-badge"),
  ).toHaveAttribute("data-pan-target", "true");

  // Verify explicit physical gutter gap (>= 16px) and distinct framing between months/years
  const activeBox = (await activeSheet.boundingBox())!;
  const upBox = (await midUpNeighbor.boundingBox())!;
  const leftBox = (await midLeftNeighbor.boundingBox())!;
  expect(activeBox.y - (upBox.y + upBox.height)).toBeGreaterThanOrEqual(16);
  expect(activeBox.x - (leftBox.x + leftBox.width)).toBeGreaterThanOrEqual(16);
  await expect(activeSheet).not.toHaveCSS("box-shadow", "none");

  await expect(monthLabel).toHaveText("2026年12月");
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(monthLabel).toHaveText("2026年12月");
  await expect(returnCurrentBtn).toHaveCount(0);

  // 2. Drag DOWN > 50% -> above is previous month (2026-11), return button appears
  await dragRight(0.5, 0.15, 0, 0.6);
  const upNeighbor = schedule.locator(
    '.schedule-pan-neighbor[data-pan-col="0"][data-pan-row="-1"]',
  );
  await expect(upNeighbor).toHaveAttribute("data-pan-month", "2026-11");
  await expect(upNeighbor).toHaveAttribute("data-pan-target", "true");
  await expect(activeSheet).not.toHaveAttribute("data-pan-target");
  await expect(monthLabel).toHaveText("2026年11月");
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(monthLabel).toHaveText("2026年11月");
  await expect(returnCurrentBtn).toBeVisible();
  await expect(
    schedule.locator(
      '.schedule-month-cell[data-date="2026-11-15"]:not([data-outside-month])',
    ),
  ).toBeVisible();

  // 3. Drag UP > 50% -> below is next month (2026-12), return button hides; again -> 2027-01
  await dragRight(0.5, 0.85, 0, -0.6);
  const downNeighbor = schedule.locator(
    '.schedule-pan-neighbor[data-pan-col="0"][data-pan-row="1"]',
  );
  await expect(downNeighbor).toHaveAttribute("data-pan-month", "2026-12");
  await expect(downNeighbor).toHaveAttribute("data-pan-target", "true");
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(monthLabel).toHaveText("2026年12月");
  await expect(returnCurrentBtn).toHaveCount(0);

  await dragRight(0.5, 0.85, 0, -0.6);
  await expect(
    schedule.locator(
      '.schedule-pan-neighbor[data-pan-col="0"][data-pan-row="1"]',
    ),
  ).toHaveAttribute("data-pan-month", "2027-01");
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(monthLabel).toHaveText("2027年1月");
  await expect(returnCurrentBtn).toBeVisible();

  // Drag DOWN > 50% to return to 2026-12
  await dragRight(0.5, 0.15, 0, 0.6);
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(monthLabel).toHaveText("2026年12月");
  await expect(returnCurrentBtn).toHaveCount(0);

  // 4. Drag RIGHT > 50% -> left is previous year (2025-12)
  await dragRight(0.15, 0.5, 0.6, 0);
  const leftNeighbor = schedule.locator(
    '.schedule-pan-neighbor[data-pan-col="-1"][data-pan-row="0"]',
  );
  await expect(leftNeighbor).toHaveAttribute("data-pan-month", "2025-12");
  await expect(leftNeighbor).toHaveAttribute("data-pan-target", "true");
  await expect(monthLabel).toHaveText("2025年12月");
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(monthLabel).toHaveText("2025年12月");
  await expect(returnCurrentBtn).toBeVisible();
  await expect(
    schedule.locator(
      '.schedule-month-cell[data-date="2025-12-15"]:not([data-outside-month])',
    ),
  ).toBeVisible();

  // 5. Drag LEFT > 50% -> right is next year (2026-12), and again -> 2027-12
  await dragRight(0.85, 0.5, -0.6, 0);
  const rightNeighbor = schedule.locator(
    '.schedule-pan-neighbor[data-pan-col="1"][data-pan-row="0"]',
  );
  await expect(rightNeighbor).toHaveAttribute("data-pan-month", "2026-12");
  await expect(rightNeighbor).toHaveAttribute("data-pan-target", "true");
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(monthLabel).toHaveText("2026年12月");
  await expect(returnCurrentBtn).toHaveCount(0);

  await dragRight(0.85, 0.5, -0.6, 0);
  await expect(
    schedule.locator(
      '.schedule-pan-neighbor[data-pan-col="1"][data-pan-row="0"]',
    ),
  ).toHaveAttribute("data-pan-month", "2027-12");
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(monthLabel).toHaveText("2027年12月");

  // 6. Diagonal drag (LEFT + UP > 50% from 2026-12 -> 2028-01)
  await returnCurrentBtn.click();
  await expect(monthLabel).toHaveText("2026年12月");
  await dragRight(0.85, 0.85, -0.6, -0.6);
  const diagNeighbor = schedule.locator(
    '.schedule-pan-neighbor[data-pan-col="1"][data-pan-row="1"]',
  );
  await expect(diagNeighbor).toHaveAttribute("data-pan-month", "2028-01");
  await expect(diagNeighbor).toHaveAttribute("data-pan-target", "true");
  await expect(monthLabel).toHaveText("2028年1月");
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(monthLabel).toHaveText("2028年1月");

  // 7. Escape mid-drag cancels pan back to current month without closing schedule page
  await dragRight(0.5, 0.15, 0, 0.6);
  await expect(monthLabel).toHaveText("2027年12月");
  await page.keyboard.press("Escape");
  await page.mouse.up({ button: "right" });
  await waitSettled();
  await expect(schedule).toBeVisible();
  await expect(monthLabel).toHaveText("2028年1月");
});

test("top year/month nav buttons transition with a gentler overlapped nonlinear zoom and glide animation with tighter (1/3) month gaps", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 9, 0, 0) });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const schedule = await openSchedule(page);
  const viewport = schedule.locator(".schedule-pan-viewport");
  const weekNav = schedule.locator(".schedule-week-nav");
  const monthLabel = schedule.locator(".schedule-week-range");
  await expect(monthLabel).toHaveText("2026年12月");

  type Box = { x: number; y: number; width: number; height: number };
  type FrameSample = {
    ts: number;
    x: number;
    y: number;
    scale: number;
    gap: number;
    activeTarget: string | null;
    activeBadge: string | null;
    activeBox: Box | null;
    neighbors: {
      col: string | null;
      row: string | null;
      month: string | null;
      badge: string | null;
      box: Box;
    }[];
  };

  const startTransitionSampler = () =>
    page.evaluate(() => {
      const samples: FrameSample[] = [];
      let initialFrame: FrameSample | null = null;
      let active = true;
      let rafId = 0;

      const capture = (ts: number): FrameSample => {
        const stage = document.querySelector<HTMLElement>(".schedule-pan-stage");
        const transform = stage?.style.transform || "";
        const t = transform.match(
          /translate3d\(\s*([-\d.eE]+)px,\s*([-\d.eE]+)px/,
        );
        const s = transform.match(/scale\(\s*([-\d.eE]+)\s*\)/);
        const gapRaw = stage?.style.getPropertyValue("--schedule-pan-gap") || "";
        const activeSheet = document.querySelector(".schedule-grid-wrap");
        const ab = activeSheet?.getBoundingClientRect();
        const toBox = (r: DOMRect) => ({
          x: r.x,
          y: r.y,
          width: r.width,
          height: r.height,
        });
        return {
          ts,
          x: t ? Number(t[1]) : 0,
          y: t ? Number(t[2]) : 0,
          scale: s ? Number(s[1]) : 1,
          gap: gapRaw ? parseFloat(gapRaw) : 20,
          activeTarget: activeSheet?.getAttribute("data-pan-target") ?? null,
          activeBadge:
            document.querySelector(
              ".schedule-pan-active-overlay .schedule-pan-badge",
            )?.textContent ?? null,
          activeBox: ab ? toBox(ab) : null,
          neighbors: Array.from(
            document.querySelectorAll(".schedule-pan-neighbor"),
          ).map((el) => ({
            col: el.getAttribute("data-pan-col"),
            row: el.getAttribute("data-pan-row"),
            month: el.getAttribute("data-pan-month"),
            badge: el.querySelector(".schedule-pan-badge")?.textContent ?? null,
            box: toBox(el.getBoundingClientRect()),
          })),
        };
      };

      const tick = (ts: number) => {
        const vp = document.querySelector(".schedule-pan-viewport");
        if (vp?.getAttribute("data-pan-phase") === "settling") {
          samples.push(capture(ts));
        }
        if (active) rafId = requestAnimationFrame(tick);
      };

      const vp = document.querySelector(".schedule-pan-viewport");
      const observer = new MutationObserver(() => {
        if (!initialFrame && vp?.getAttribute("data-pan-phase") === "settling") {
          initialFrame = capture(0);
          rafId = requestAnimationFrame(tick);
          observer.disconnect();
        }
      });
      if (vp) {
        observer.observe(vp, {
          attributes: true,
          attributeFilter: ["data-pan-phase"],
        });
      }

      (window as unknown as Record<string, unknown>).__collectPanSamples =
        () => {
          active = false;
          observer.disconnect();
          if (rafId) cancelAnimationFrame(rafId);
          return { initialFrame, samples };
        };
    });

  const verifyNavTransition = async (opts: {
    buttonName: string;
    expectedHeading: string;
    expectedMonthIso: string;
    outgoingCol: number;
    outgoingRow: number;
    outgoingMonthIso: string;
    outgoingHeading: string;
    axis: "x" | "y";
    expectedSign: 1 | -1;
  }) => {
    await startTransitionSampler();
    await weekNav.getByRole("button", { name: opts.buttonName }).click();
    await expect(monthLabel).toHaveText(opts.expectedHeading);

    // Settles cleanly back to an unscaled stage with the default pane gap
    await expect(viewport).not.toHaveAttribute("data-pan-phase");
    await expect(schedule.locator(".schedule-pan-neighbor")).toHaveCount(0);
    await expect(schedule.locator(".schedule-pan-stage")).toHaveJSProperty(
      "style.transform",
      "",
    );
    expect(
      await schedule
        .locator(".schedule-pan-stage")
        .evaluate((el) => el.style.getPropertyValue("--schedule-pan-gap")),
    ).toBe("");
    await expect(
      schedule.locator(
        `.schedule-month-cell[data-date="${opts.expectedMonthIso}-15"]:not([data-outside-month])`,
      ),
    ).toBeVisible();

    const result = await page.evaluate(() => {
      const w = window as unknown as Record<
        string,
        () => { initialFrame: FrameSample | null; samples: FrameSample[] }
      >;
      return w.__collectPanSamples();
    });

    const initial = result.initialFrame;
    expect(initial).not.toBeNull();
    expect(initial!.activeTarget).toBe("true");
    expect(initial!.activeBadge).toBe(opts.expectedHeading);
    const outgoing = initial!.neighbors.find(
      (n) =>
        n.col === String(opts.outgoingCol) && n.row === String(opts.outgoingRow),
    );
    expect(outgoing).toBeDefined();
    expect(outgoing!.month).toBe(opts.outgoingMonthIso);
    expect(outgoing!.badge).toBe(opts.outgoingHeading);
    const mainVal = (f: FrameSample) => (opts.axis === "x" ? f.x : f.y);
    const crossVal = (f: FrameSample) => (opts.axis === "x" ? f.y : f.x);
    expect(crossVal(initial!)).toBe(0);
    expect(Math.sign(mainVal(initial!))).toBe(opts.expectedSign);
    const ab = initial!.activeBox!;
    const nb = outgoing!.box;
    const sheetGap =
      opts.axis === "y"
        ? opts.expectedSign > 0
          ? ab.y - (nb.y + nb.height)
          : nb.y - (ab.y + ab.height)
        : opts.expectedSign > 0
          ? ab.x - (nb.x + nb.width)
          : nb.x - (ab.x + ab.width);
    expect(sheetGap).toBeGreaterThanOrEqual(16);

    const samples = result.samples;
    expect(samples.length).toBeGreaterThanOrEqual(6);
    // Normalised camera position in pane units (translate is pre-multiplied
    // by the scale, so divide it out before comparing frames).
    const extent = opts.axis === "x" ? ab.width : ab.height;
    const norm = (f: FrameSample) =>
      Math.abs(mainVal(f) / f.scale) / (extent + f.gap);

    let minIdx = 0;
    let maxGapIdx = 0;
    samples.forEach((s, i) => {
      expect(crossVal(s)).toBe(0);
      if (s.scale < samples[minIdx].scale) minIdx = i;
      if (s.gap > samples[maxGapIdx].gap) maxGapIdx = i;
    });
    const minScale = samples[minIdx].scale;
    const maxGap = samples[maxGapIdx].gap;
    // 1) Gentle pull-back zoom and tighter (1/3) zoomed-out month gap
    expect(minScale).toBeLessThan(0.82);
    expect(minScale).toBeGreaterThan(0.65);
    expect(maxGap).toBeGreaterThan(26);
    expect(maxGap).toBeLessThanOrEqual(34);

    // Scale never grows before reaching the minimum and never shrinks after
    // enlarging begins; gaps mirror it (widen while shrinking, close while growing).
    const firstMin = samples.findIndex((s) => s.scale <= minScale + 1e-3);
    const lastMin =
      samples.length -
      1 -
      [...samples].reverse().findIndex((s) => s.scale <= minScale + 1e-3);
    for (let i = 1; i < samples.length; i++) {
      const prev = samples[i - 1];
      const cur = samples[i];
      if (i <= firstMin) {
        expect(cur.scale).toBeLessThanOrEqual(prev.scale + 1e-3);
        expect(cur.gap).toBeGreaterThanOrEqual(prev.gap - 0.5);
      } else if (i > lastMin) {
        expect(cur.scale).toBeGreaterThanOrEqual(prev.scale - 1e-3);
        expect(cur.gap).toBeLessThanOrEqual(prev.gap + 0.5);
      }
      // Camera only ever approaches the target
      expect(norm(cur)).toBeLessThanOrEqual(norm(prev) + 0.02);
    }

    // 2) Early shrink eases out softly before glide ramps up, then overlaps smoothly into travel
    const startNorm = norm(samples[0]);
    expect(startNorm).toBeGreaterThan(0.8);
    const earlyShrink = samples.filter((s, i) => i < firstMin && s.scale > 0.93);
    expect(earlyShrink.length).toBeGreaterThan(0);
    for (const s of earlyShrink) {
      expect(Math.abs(norm(s) - startNorm)).toBeLessThan(0.02);
    }
    expect(norm(samples[firstMin])).toBeLessThan(startNorm - 0.1);
    expect(norm(samples[firstMin])).toBeGreaterThan(0.15);

    // 3) Zoomed-out glide cruises smoothly with nonlinear ease-in and ease-out pacing
    const travelling = samples.filter(
      (s) =>
        s.scale <= minScale + 1e-3 &&
        norm(s) > 0.05 &&
        norm(s) < startNorm - 0.05,
    );
    expect(travelling.length).toBeGreaterThan(1);
    const firstMoving = samples.findIndex((s) => norm(s) < startNorm - 0.005);
    const lastMoving =
      samples.length -
      1 -
      [...samples].reverse().findIndex((s) => norm(s) > 0.005);
    const moveStart = Math.max(0, firstMoving - 1);
    const moveEnd = Math.min(samples.length - 1, lastMoving + 1);
    const moveSlice = samples.slice(moveStart, moveEnd + 1);
    const speeds = moveSlice
      .map((s, i, arr) => {
        if (i === 0) return 0;
        const dn = Math.max(0, norm(arr[i - 1]) - norm(s));
        const dt = s.ts - arr[i - 1].ts;
        return dt > 0 ? dn / dt : dn;
      })
      .slice(1);
    if (speeds.length >= 6) {
      const peak = Math.max(...speeds);
      expect(peak).toBeGreaterThan(speeds[0] * 1.3);
      expect(peak).toBeGreaterThan(speeds[speeds.length - 1] * 1.3);
    }

    // 4) Enlarging overlaps the gentle tail of travel, then finishes settling in place
    expect(norm(samples[lastMin])).toBeGreaterThan(0.05);
    expect(norm(samples[lastMin])).toBeLessThan(startNorm - 0.3);
    const lateGrowing = samples.filter(
      (s, i) => i > lastMin && s.scale > 0.9 && s.scale < 0.99,
    );
    expect(lateGrowing.length).toBeGreaterThan(0);
    for (const s of lateGrowing) {
      expect(norm(s)).toBeLessThan(0.02);
    }
  };

  // 1. 下个月: 2026-12 -> 2027-01 (outgoing 2026-12 above at row -1, stage slides UP y > 0 -> 0)
  await verifyNavTransition({
    buttonName: "下个月",
    expectedHeading: "2027年1月",
    expectedMonthIso: "2027-01",
    outgoingCol: 0,
    outgoingRow: -1,
    outgoingMonthIso: "2026-12",
    outgoingHeading: "2026年12月",
    axis: "y",
    expectedSign: 1,
  });

  // 2. 上个月: 2027-01 -> 2026-12 (outgoing 2027-01 below at row +1, stage slides DOWN y < 0 -> 0)
  await verifyNavTransition({
    buttonName: "上个月",
    expectedHeading: "2026年12月",
    expectedMonthIso: "2026-12",
    outgoingCol: 0,
    outgoingRow: 1,
    outgoingMonthIso: "2027-01",
    outgoingHeading: "2027年1月",
    axis: "y",
    expectedSign: -1,
  });

  // 3. 下一年: 2026-12 -> 2027-12 (outgoing 2026-12 left at col -1, stage slides LEFT x > 0 -> 0)
  await verifyNavTransition({
    buttonName: "下一年",
    expectedHeading: "2027年12月",
    expectedMonthIso: "2027-12",
    outgoingCol: -1,
    outgoingRow: 0,
    outgoingMonthIso: "2026-12",
    outgoingHeading: "2026年12月",
    axis: "x",
    expectedSign: 1,
  });

  // 4. 上一年: 2027-12 -> 2026-12 (outgoing 2027-12 right at col +1, stage slides RIGHT x < 0 -> 0)
  await verifyNavTransition({
    buttonName: "上一年",
    expectedHeading: "2026年12月",
    expectedMonthIso: "2026-12",
    outgoingCol: 1,
    outgoingRow: 0,
    outgoingMonthIso: "2027-12",
    outgoingHeading: "2027年12月",
    axis: "x",
    expectedSign: -1,
  });

  // 5. Rapid consecutive clicks (下一年 then 下个月 mid-flight) retarget diagonally and settle on 2028-01
  await weekNav.getByRole("button", { name: "下一年" }).click();
  await expect(viewport).toHaveAttribute("data-pan-phase", "settling");
  await page.waitForTimeout(60);
  await weekNav.getByRole("button", { name: "下个月" }).click();
  await expect(monthLabel).toHaveText("2028年1月");
  await expect(viewport).not.toHaveAttribute("data-pan-phase");
  await expect(schedule.locator(".schedule-pan-neighbor")).toHaveCount(0);
  await expect(
    schedule.locator(
      '.schedule-month-cell[data-date="2028-01-15"]:not([data-outside-month])',
    ),
  ).toBeVisible();

  await schedule
    .locator(".schedule-header")
    .getByRole("button", { name: "回到当前月份" })
    .click();
  await expect(monthLabel).toHaveText("2026年12月");

  // 6. Reduced motion switches immediately without entering pan transition
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => {
    let sawPanPhase = false;
    const vp = document.querySelector(".schedule-pan-viewport");
    const observer = new MutationObserver(() => {
      if (vp?.getAttribute("data-pan-phase")) sawPanPhase = true;
    });
    if (vp) {
      observer.observe(vp, {
        attributes: true,
        attributeFilter: ["data-pan-phase"],
      });
    }
    (window as unknown as Record<string, unknown>).__checkReducedMotion = () => {
      observer.disconnect();
      return sawPanPhase;
    };
  });
  await weekNav.getByRole("button", { name: "上个月" }).click();
  await expect(monthLabel).toHaveText("2026年11月");
  await weekNav.getByRole("button", { name: "上一年" }).click();
  await expect(monthLabel).toHaveText("2025年11月");
  await expect(schedule.locator(".schedule-pan-neighbor")).toHaveCount(0);
  expect(
    await page.evaluate(() => {
      const w = window as unknown as Record<string, () => boolean>;
      return w.__checkReducedMotion();
    }),
  ).toBe(false);
});

test("schedule entry button expands into the page through a clip-path mask reveal instead of a scale", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const entry = page.getByTestId("schedule-entry");
  await expect(entry).toBeEnabled();
  const entryBox = (await entry.boundingBox())!;

  await page.evaluate(() => {
    const frames: {
      revealing: string | null;
      clip: string;
      transform: string;
      veil: boolean;
      veilOpacity: number;
    }[] = [];
    (window as unknown as Record<string, unknown>).__revealFrames = frames;
    const tick = () => {
      const el = document.querySelector<HTMLElement>(".schedule-page");
      if (el) {
        const veil = el.querySelector<HTMLElement>(".schedule-reveal-veil");
        frames.push({
          revealing: el.getAttribute("data-revealing"),
          clip: getComputedStyle(el).clipPath,
          transform: getComputedStyle(el).transform,
          veil: !!veil,
          veilOpacity: veil ? Number(getComputedStyle(veil).opacity) : 0,
        });
      }
      if (frames.length < 400) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await entry.click();
  const schedulePage = page.locator(".schedule-page");
  await expect(schedulePage).toBeVisible();
  await expect(schedulePage).not.toHaveAttribute("data-revealing");
  await expect(schedulePage.locator(".schedule-reveal-veil")).toHaveCount(0);

  const frames = await page.evaluate(
    () =>
      (window as unknown as Record<string, unknown>).__revealFrames as {
        revealing: string | null;
        clip: string;
        transform: string;
        veil: boolean;
        veilOpacity: number;
      }[],
  );
  const revealFrames = frames.filter((f) => f.revealing === "true");
  expect(revealFrames.length).toBeGreaterThan(3);
  // Never a plain scale on the page itself
  for (const f of frames) {
    expect(f.transform === "none" || f.transform === "").toBe(true);
  }
  const insets = revealFrames
    .map((f) => f.clip.match(/inset\(([-\d.]+)px/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => Number(m[1]));
  expect(insets.length).toBeGreaterThan(2);
  // Mask starts at the entry button and expands outward to full screen
  expect(insets[0]).toBeGreaterThan(entryBox.y - 40);
  for (let i = 1; i < insets.length; i++) {
    expect(insets[i]).toBeLessThanOrEqual(insets[i - 1] + 0.5);
  }
  expect(revealFrames.some((f) => f.veil && f.veilOpacity > 0.9)).toBe(true);
  expect(revealFrames.some((f) => f.veil && f.veilOpacity < 0.6)).toBe(true);
});

test("dragging schedule items moves single-day, multi-day, cross-month, and linked matter entries without triggering popovers", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 10, 0, 0) }); // 2026-12-03 10:00
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "添加任务", exact: true }),
  ).toBeEnabled();

  const schedule = await openSchedule(page);
  const cell = (dateIso: string) =>
    schedule.locator(`.schedule-month-cell[data-date="${dateIso}"]`);
  const detailBubble = page.getByRole("dialog", { name: "日程详情" });
  const cellMenu = page.locator(".schedule-cell-menu");
  const ghost = page.locator(".schedule-drag-ghost");

  const dragPointer = async (
    from: { x: number; y: number },
    to: { x: number; y: number },
    onMidDrag?: () => Promise<void>,
  ) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down({ button: "left" });
    await page.mouse.move(to.x, to.y, { steps: 10 });
    if (onMidDrag) await onMidDrag();
    await page.mouse.up({ button: "left" });
  };

  // 1. Single-day checkable item: toggle checkbox (no drag), then drag from 2026-12-03 to 2026-12-08
  await cell("2026-12-03").click({ button: "right" });
  await expect(cellMenu).toBeVisible();
  await cellMenu.getByRole("menuitem", { name: "新建日程" }).click();
  const singleForm = page.getByRole("form", { name: "新建日程" });
  await expect(singleForm).toBeVisible();
  await singleForm
    .getByLabel("标题", { exact: true })
    .fill("2026-12-03 10:00-11:00 评审需求会议");
  await expect(singleForm.locator(".schedule-parse-hint")).toContainText(
    "10:00-11:00",
  );
  await singleForm.getByLabel("需确认完成").check();
  await singleForm.getByRole("button", { name: "保存日程" }).click();
  await expect(singleForm).toHaveCount(0);

  const dec3Item = cell("2026-12-03").locator(".schedule-cell-item", {
    hasText: "评审需求会议",
  });
  await expect(dec3Item).toBeVisible();
  await dec3Item.locator(".schedule-item-check").check();
  await expect(dec3Item).toHaveAttribute("data-completed", "true");
  await expect(ghost).toHaveCount(0);

  const itemBox = (await dec3Item.boundingBox())!;
  const dec8Box = (await cell("2026-12-08").boundingBox())!;
  await dragPointer(
    { x: itemBox.x + itemBox.width / 2, y: itemBox.y + itemBox.height / 2 },
    { x: dec8Box.x + dec8Box.width / 2, y: dec8Box.y + dec8Box.height * 0.65 },
    async () => {
      await expect(ghost).toBeVisible();
      await expect(ghost).toContainText("评审需求会议");
      await expect(schedule).toHaveAttribute("data-dragging-item", "true");
      await expect(dec3Item).toHaveAttribute("data-dragging-source", "true");
      await expect(cell("2026-12-08")).toHaveAttribute(
        "data-drop-target",
        "true",
      );
    },
  );

  await expect(ghost).toHaveCount(0);
  await expect(schedule).not.toHaveAttribute("data-dragging-item");
  await expect(
    cell("2026-12-03").locator(".schedule-cell-item", {
      hasText: "评审需求会议",
    }),
  ).toHaveCount(0);

  const dec8Item = cell("2026-12-08").locator(".schedule-cell-item", {
    hasText: "评审需求会议",
  });
  await expect(dec8Item).toBeVisible();
  await expect(dec8Item).toHaveAttribute("data-completed", "true");
  await expect(detailBubble).toHaveCount(0);

  // Subsequent normal click still opens the detail popover with preserved date and time
  await dec8Item.click();
  await expect(detailBubble).toBeVisible();
  await expect(detailBubble).toContainText("2026年12月8日");
  await expect(detailBubble).toContainText("10:00-11:00");
  await page.keyboard.press("Escape");
  await expect(detailBubble).toHaveCount(0);

  // 2. 3-day spanning bar (2026-12-03..05): grab middle day and drop on 2026-12-11 -> 2026-12-10..12
  const dec3Box = (await cell("2026-12-03").boundingBox())!;
  const dec5Box = (await cell("2026-12-05").boundingBox())!;
  await dragPointer(
    { x: dec3Box.x + dec3Box.width / 2, y: dec3Box.y + dec3Box.height * 0.7 },
    { x: dec5Box.x + dec5Box.width / 2, y: dec5Box.y + dec5Box.height * 0.7 },
  );
  const crossForm = page.getByRole("form", { name: "新建跨日期任务" });
  await expect(crossForm).toBeVisible();
  await crossForm.getByLabel("标题", { exact: true }).fill("三天团建");
  await crossForm.getByRole("button", { name: "保存日程" }).click();
  await expect(crossForm).toHaveCount(0);

  const spanBar = schedule.locator(".schedule-span-bar", {
    hasText: "三天团建",
  });
  await expect(spanBar).toHaveCount(1);
  await expect(spanBar).toHaveAttribute("data-occurrence-start", "2026-12-03");
  await expect(spanBar).toHaveAttribute("data-occurrence-end", "2026-12-05");

  const barBox = (await spanBar.boundingBox())!;
  const dec11Box = (await cell("2026-12-11").boundingBox())!;
  await dragPointer(
    { x: barBox.x + barBox.width * 0.5, y: barBox.y + barBox.height / 2 },
    {
      x: dec11Box.x + dec11Box.width / 2,
      y: dec11Box.y + dec11Box.height * 0.65,
    },
    async () => {
      await expect(
        schedule.locator('.schedule-drag-preview-bar[data-drop-preview="true"]'),
      ).toBeVisible();
    },
  );
  await expect(spanBar).toHaveAttribute("data-occurrence-start", "2026-12-10");
  await expect(spanBar).toHaveAttribute("data-occurrence-end", "2026-12-12");
  await expect(detailBubble).toHaveCount(0);

  // 3. Escape cancels active drag without closing SchedulePage
  const dec8ItemBox = (await dec8Item.boundingBox())!;
  const dec15Box = (await cell("2026-12-15").boundingBox())!;
  await page.mouse.move(
    dec8ItemBox.x + dec8ItemBox.width / 2,
    dec8ItemBox.y + dec8ItemBox.height / 2,
  );
  await page.mouse.down({ button: "left" });
  await page.mouse.move(
    dec15Box.x + dec15Box.width / 2,
    dec15Box.y + dec15Box.height * 0.65,
    { steps: 8 },
  );
  await expect(ghost).toBeVisible();
  await expect(cell("2026-12-15")).toHaveAttribute("data-drop-target", "true");
  await page.keyboard.press("Escape");
  await expect(ghost).toHaveCount(0);
  await expect(schedule).toBeVisible();
  await expect(cell("2026-12-15")).not.toHaveAttribute("data-drop-target");
  await page.mouse.up({ button: "left" });
  await expect(dec8Item).toBeVisible();

  // 4. Dropping outside the grid cancels cleanly (no fallback to previous hoveredDate)
  const titleBox = (await schedule
    .locator(".schedule-title-wrap")
    .boundingBox())!;
  await page.mouse.move(
    dec8ItemBox.x + dec8ItemBox.width / 2,
    dec8ItemBox.y + dec8ItemBox.height / 2,
  );
  await page.mouse.down({ button: "left" });
  await page.mouse.move(
    dec15Box.x + dec15Box.width / 2,
    dec15Box.y + dec15Box.height * 0.65,
    { steps: 8 },
  );
  await expect(cell("2026-12-15")).toHaveAttribute("data-drop-target", "true");
  await page.mouse.move(
    titleBox.x + titleBox.width / 2,
    titleBox.y + titleBox.height / 2,
    { steps: 6 },
  );
  await page.mouse.up({ button: "left" });
  await expect(dec8Item).toBeVisible();
  await expect(
    cell("2026-12-15").locator(".schedule-cell-item", {
      hasText: "评审需求会议",
    }),
  ).toHaveCount(0);

  // 5. Cross-month drag by hovering 下个月 nav button into 2027-01 and dropping on 2027-01-12
  const nextMonthBtn = schedule.locator('button[data-drag-nav="next-month"]');
  const nextBtnBox = (await nextMonthBtn.boundingBox())!;
  await page.mouse.move(
    dec8ItemBox.x + dec8ItemBox.width / 2,
    dec8ItemBox.y + dec8ItemBox.height / 2,
  );
  await page.mouse.down({ button: "left" });
  await page.mouse.move(
    nextBtnBox.x + nextBtnBox.width / 2,
    nextBtnBox.y + nextBtnBox.height / 2,
    { steps: 10 },
  );
  await expect(nextMonthBtn).toHaveAttribute("data-drag-hover", "true");
  await expect(schedule.locator(".schedule-week-range")).toHaveText(
    "2027年1月",
    { timeout: 3000 },
  );
  const jan12Box = (await cell("2027-01-12").boundingBox())!;
  await page.mouse.move(
    jan12Box.x + jan12Box.width / 2,
    jan12Box.y + jan12Box.height * 0.65,
    { steps: 8 },
  );
  await expect(cell("2027-01-12")).toHaveAttribute("data-drop-target", "true");
  await page.mouse.up({ button: "left" });

  await expect(
    cell("2027-01-12").locator(".schedule-cell-item", {
      hasText: "评审需求会议",
    }),
  ).toBeVisible();
  await expect(detailBubble).toHaveCount(0);

  // 6. Linked matter card sync + right-click cell menu intact + reload persistence
  await waitScheduleSaved(page);
  await schedule.getByRole("button", { name: "关闭日程" }).click();
  await expect(schedule).toHaveCount(0);

  await page
    .locator(".canvas")
    .click({ button: "right", position: { x: 180, y: 120 } });
  await page.getByRole("menuitem", { name: "新建工具", exact: true }).hover();
  await page
    .getByRole("menu", { name: "新建工具组件", exact: true })
    .getByRole("menuitem", { name: "事项", exact: true })
    .click();
  const matterForm = page.getByRole("form", { name: "新建事项" });
  await expect(matterForm).toBeVisible();
  await matterForm
    .getByLabel("标题", { exact: true })
    .fill("2026-12-03 14:30-16:00 拖拽联动事项");
  await matterForm.getByRole("button", { name: "保存事项" }).click();
  await expect(matterForm).toHaveCount(0);

  const matterCard = page.locator(".card-matter", {
    hasText: "拖拽联动事项",
  });
  await expect(matterCard).toBeVisible();
  await expect(matterCard.locator(".matter-meta")).toContainText("2026年12月3日");

  const reopened = await openSchedule(page);
  const rCell = (dateIso: string) =>
    reopened.locator(
      `.schedule-grid-wrap .schedule-month-cell[data-date="${dateIso}"]`,
    );
  const weekRange = reopened.locator(".schedule-week-range");
  if ((await weekRange.textContent()) !== "2026年12月") {
    await reopened.getByRole("button", { name: "上个月" }).click();
    await expect(weekRange).toHaveText("2026年12月");
    await expect(reopened.locator(".schedule-pan-viewport")).not.toHaveAttribute(
      "data-pan-phase",
    );
  }

  const matterItem = rCell("2026-12-03").locator(
    '.schedule-cell-item[data-source="matter"]',
    { hasText: "拖拽联动事项" },
  );
  await expect(matterItem).toBeVisible();
  const mBox = (await matterItem.boundingBox())!;
  const dec9Box = (await rCell("2026-12-09").boundingBox())!;
  await dragPointer(
    { x: mBox.x + mBox.width / 2, y: mBox.y + mBox.height / 2 },
    { x: dec9Box.x + dec9Box.width / 2, y: dec9Box.y + dec9Box.height * 0.65 },
  );
  await expect(
    rCell("2026-12-09").locator('.schedule-cell-item[data-source="matter"]', {
      hasText: "拖拽联动事项",
    }),
  ).toBeVisible();
  await expect(
    rCell("2026-12-03").locator('.schedule-cell-item[data-source="matter"]', {
      hasText: "拖拽联动事项",
    }),
  ).toHaveCount(0);

  // Right-click menu on a cell still works cleanly
  await rCell("2026-12-15").click({ button: "right" });
  await expect(cellMenu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(cellMenu).toHaveCount(0);

  await waitScheduleSaved(page);
  await reopened.getByRole("button", { name: "关闭日程" }).click();
  await expect(reopened).toHaveCount(0);

  await expect(matterCard.locator(".matter-meta")).toContainText("2026年12月9日");
  await expect(matterCard.locator(".matter-meta")).toContainText("14:30-16:00");

  // Wait for debounced IndexedDB board persistence before reload
  await page.waitForTimeout(600);
  await page.reload();
  const persistedMatter = page.locator(".card-matter", {
    hasText: "拖拽联动事项",
  });
  await expect(persistedMatter).toBeVisible();
  await expect(persistedMatter.locator(".matter-meta")).toContainText(
    "2026年12月9日",
  );

  const afterReload = await openSchedule(page);
  const aCell = (dateIso: string) =>
    afterReload.locator(
      `.schedule-grid-wrap .schedule-month-cell[data-date="${dateIso}"]`,
    );
  await expect(
    aCell("2026-12-09").locator('.schedule-cell-item[data-source="matter"]', {
      hasText: "拖拽联动事项",
    }),
  ).toBeVisible();
  const persistedSpan = afterReload
    .locator(".schedule-grid-wrap .schedule-span-bar", {
      hasText: "三天团建",
    });
  await expect(persistedSpan).toHaveAttribute(
    "data-occurrence-start",
    "2026-12-10",
  );
  await expect(persistedSpan).toHaveAttribute(
    "data-occurrence-end",
    "2026-12-12",
  );
  await afterReload.getByRole("button", { name: "下个月" }).click();
  await expect(afterReload.locator(".schedule-week-range")).toHaveText(
    "2027年1月",
  );
  await expect(
    afterReload.locator(".schedule-pan-viewport"),
  ).not.toHaveAttribute("data-pan-phase");
  await expect(
    aCell("2027-01-12").locator(".schedule-cell-item", {
      hasText: "评审需求会议",
    }),
  ).toBeVisible();
});
