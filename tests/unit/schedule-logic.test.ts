import { expect, test } from "vitest";
import {
  matterCardTitle,
  moveMatterStateByDays,
  normalizeScheduleState,
  occursOnDate,
  toggleMatterCompleted,
  type MatterState,
} from "../../src/features/schedule/scheduleData";
import { parseDateTimeCandidates } from "../../src/features/schedule/scheduleTextParser";

test("parseDateTimeCandidates parses numeric ranges, dates, and times", () => {
  const ref = new Date(2026, 11, 3, 9, 0, 0);
  const rangeCandidates = parseDateTimeCandidates(
    "2026-12-15 至 2026-12-18 出差",
    ref,
  );
  expect(rangeCandidates.length).toBeGreaterThanOrEqual(1);
  expect(rangeCandidates[0].date).toBe("2026-12-15");
  expect(rangeCandidates[0].endDate).toBe("2026-12-18");

  const multiCandidates = parseDateTimeCandidates(
    "2026-12-20 14:00 评审",
    ref,
  );
  expect(multiCandidates.length).toBeGreaterThanOrEqual(1);
  expect(multiCandidates[0].date).toBe("2026-12-20");
  expect(multiCandidates[0].time).toBe("14:00");
});

test("occursOnDate evaluates single-day, multi-day, and weekly recurring rules", () => {
  expect(occursOnDate({ date: "2026-12-03" }, "2026-12-03")).toBe(true);
  expect(occursOnDate({ date: "2026-12-03" }, "2026-12-04")).toBe(false);

  expect(
    occursOnDate({ date: "2026-12-03", endDate: "2026-12-05" }, "2026-12-04"),
  ).toBe(true);
  expect(
    occursOnDate({ date: "2026-12-03", endDate: "2026-12-05" }, "2026-12-06"),
  ).toBe(false);

  // 2026-12-03 is Thursday (4); 2026-12-07 is Monday (1)
  const weekly = {
    date: "2026-12-03",
    repeat: "weekly" as const,
    repeatWeekdays: [1, 4],
    repeatUntil: "2026-12-14",
  };
  expect(occursOnDate(weekly, "2026-12-07")).toBe(true);
  expect(occursOnDate(weekly, "2026-12-08")).toBe(false);
  expect(occursOnDate(weekly, "2026-12-17")).toBe(false);
});

test("normalizeScheduleState fills defaults and filters invalid items", () => {
  const ref = new Date(2026, 11, 3, 10, 0, 0);
  const state = normalizeScheduleState(
    {
      month: "invalid-month",
      items: [
        { id: "ok-1", date: "2026-12-10", time: "09:00-10:00", title: "站会" },
        { id: "", date: "2026-12-10", time: "", title: "缺失 ID" },
        { id: "bad-date", date: "2026-99-99", time: "", title: "非法日期" },
      ],
    },
    ref,
  );
  expect(state.version).toBe(1);
  expect(state.month).toBe("2026-12");
  expect(state.items.map((i) => i.id)).toEqual(["ok-1"]);
});

test("matterCardTitle, moveMatterStateByDays, and toggleMatterCompleted behave purely", () => {
  expect(matterCardTitle("\n  第一行标题  \n第二行")).toBe("第一行标题");
  expect(matterCardTitle("   ")).toBe("事项");
  expect(matterCardTitle("a".repeat(65))).toBe(`${"a".repeat(60)}…`);

  const matter: MatterState = {
    version: 1,
    date: "2026-12-03",
    endDate: "2026-12-05",
    time: "09:00-10:00",
    title: "迭代发布",
    tone: "normal",
    checkable: true,
    sortOrder: 2,
    reminder: { enabled: true, advanceValue: 1, advanceUnit: "day" },
  };
  const moved = moveMatterStateByDays(matter, 3);
  expect(moved.date).toBe("2026-12-06");
  expect(moved.endDate).toBe("2026-12-08");
  expect(moved.sortOrder).toBeUndefined();

  const checked = toggleMatterCompleted(moved, "2026-12-06");
  expect(checked.completedDates).toEqual(["2026-12-06"]);
  const unchecked = toggleMatterCompleted(checked, "2026-12-06");
  expect(unchecked.completedDates).toBeUndefined();

  const nonCheckable = { ...matter, checkable: false };
  expect(toggleMatterCompleted(nonCheckable, "2026-12-03")).toBe(nonCheckable);
});
