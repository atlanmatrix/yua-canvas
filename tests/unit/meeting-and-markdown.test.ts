import { describe, expect, test } from "vitest";
import { toggleMarkdownTaskLine } from "../../src/features/editors/markdownTasks";
import {
  applyMeetingHeaderToMarkdown,
  applyTasksToMarkdownGroup,
  buildDefaultMeetingMarkdown,
  detectMentionInTextBefore,
  extractMarkdownTaskGroups,
  extractMeetingAttendeesFromMarkdown,
  extractMeetingTopicFromMarkdown,
  isInsideMarkdownCodeAt,
  syncTasksPreserveIds,
  validMeetingMeta,
  validMeetingTodoLink,
} from "../../src/features/schedule/meetingMinutes";

describe("meetingMinutes", () => {
  test("validates meeting metadata and todo links", () => {
    expect(
      validMeetingMeta({
        scheduleItemId: "sch-1",
        topic: "周会",
        attendees: ["Alice"],
        date: "2026-12-22",
        time: "10:00",
      }),
    ).toBe(true);
    expect(validMeetingMeta({ topic: 123 })).toBe(false);
    expect(
      validMeetingTodoLink({ meetingCardId: "m-1", groupIndex: 0 }),
    ).toBe(true);
    expect(validMeetingTodoLink({ meetingCardId: "", groupIndex: -1 })).toBe(false);
  });

  test("builds, extracts, and updates meeting headers", () => {
    const md = buildDefaultMeetingMarkdown("Q4 评审", ["Alice", "Bob"]);
    expect(extractMeetingTopicFromMarkdown(md)).toBe("Q4 评审");
    expect(extractMeetingAttendeesFromMarkdown(md)).toEqual(["Alice", "Bob"]);

    const updated = applyMeetingHeaderToMarkdown(md, {
      topic: "Q1 规划",
      attendees: ["Alice", "Carol"],
    });
    expect(extractMeetingTopicFromMarkdown(updated)).toBe("Q1 规划");
    expect(extractMeetingAttendeesFromMarkdown(updated)).toEqual(["Alice", "Carol"]);
  });

  test("extracts task groups, updates markdown groups, and preserves task IDs", () => {
    const md = [
      "# 周会",
      "## 纪要",
      "- [ ] 确认需求",
      "- [x] 整理文档",
      "## 后续",
      "- [ ] 上线发布",
    ].join("\n");
    const groups = extractMarkdownTaskGroups(md);
    expect(groups).toHaveLength(2);
    expect(groups[0].title).toBe("纪要");
    expect(groups[0].items.map(({ text, done }) => ({ text, done }))).toEqual([
      { text: "确认需求", done: false },
      { text: "整理文档", done: true },
    ]);

    const nextMd = applyTasksToMarkdownGroup(md, 0, [
      { text: "确认需求", done: true },
      { text: "整理文档", done: true },
    ]);
    expect(nextMd).toContain("- [x] 确认需求");
    expect(nextMd).toContain("- [ ] 上线发布");

    let seq = 0;
    const synced = syncTasksPreserveIds(
      [{ id: "t-old", text: "确认需求", done: false }],
      [
        { text: "确认需求", done: true },
        { text: "新增任务", done: false },
      ],
      () => `t-new-${++seq}`,
    );
    expect(synced).toEqual([
      { id: "t-old", text: "确认需求", done: true },
      { id: "t-new-1", text: "新增任务", done: false },
    ]);
  });

  test("detects @ mentions and inline/fenced markdown code contexts", () => {
    const hit = detectMentionInTextBefore("请 @张", (q) => q === "张");
    expect(hit).not.toBeNull();
    expect(detectMentionInTextBefore("test@example.com", () => true)).toBeNull();

    const md = "正文 `inline` 结束\n```ts\nconst a = 1;\n```\n外部";
    expect(isInsideMarkdownCodeAt(md, md.indexOf("inline") + 2)).toBe(true);
    expect(isInsideMarkdownCodeAt(md, md.indexOf("const") + 2)).toBe(true);
    expect(isInsideMarkdownCodeAt(md, md.indexOf("外部"))).toBe(false);
  });
});

describe("markdownTasks", () => {
  test("toggles checkbox state on a specific 1-based line without corrupting neighbors", () => {
    const src = "- [ ] A\n- [x] B\n* [ ] C";
    expect(toggleMarkdownTaskLine(src, 1)).toBe("- [x] A\n- [x] B\n* [ ] C");
    expect(toggleMarkdownTaskLine(src, 2)).toBe("- [ ] A\n- [ ] B\n* [ ] C");
    expect(toggleMarkdownTaskLine(src, 3, true)).toBe("- [ ] A\n- [x] B\n* [x] C");
    expect(toggleMarkdownTaskLine(src, 99)).toBe(src);
  });
});
