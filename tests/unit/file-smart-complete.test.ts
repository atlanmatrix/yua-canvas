import { describe, expect, test } from "vitest";
import {
  applyCompletion,
  applyMarkdownCommand,
  formatJsonText,
  getCompletions,
  handleSmartEnter,
  handleSmartKey,
  handleSmartTab,
  validateJson,
} from "../../src/features/editors/fileSmartComplete";

describe("fileSmartComplete", () => {
  test("validates and formats JSON with accurate line/column diagnostics", () => {
    expect(validateJson("")).toEqual({ valid: true });
    expect(validateJson('{"a": 1}')).toEqual({ valid: true });

    const invalid = validateJson('{\n  "a": \n}');
    expect(invalid.valid).toBe(false);
    if (!invalid.valid) {
      expect(invalid.line).toBeGreaterThanOrEqual(1);
      expect(invalid.column).toBeGreaterThanOrEqual(1);
    }

    const formatted = formatJsonText('{"b":2,"a":1}');
    expect(formatted).toEqual({
      ok: true,
      text: '{\n  "b": 2,\n  "a": 1\n}',
    });
    expect(formatJsonText("{bad").ok).toBe(false);
  });

  test("provides and applies completions for Markdown, JSON, CSS, XML, and code", () => {
    const mdSlash = getCompletions("/", 1, "markdown", true);
    expect(mdSlash.length).toBeGreaterThan(0);
    const applied = applyCompletion("/", mdSlash[0]);
    expect(applied.text.length).toBeGreaterThan(0);

    const fence = getCompletions("```p", 4, "markdown", true);
    expect(fence.some((c) => c.insertText.includes("python"))).toBe(true);

    const css = getCompletions("a { dis", 7, "css", true);
    expect(css.some((c) => c.label.includes("display"))).toBe(true);

    const xml = getCompletions("<di", 3, "xml", true);
    expect(xml.length).toBeGreaterThan(0);

    const ts = getCompletions("fun", 3, "typescript", true);
    expect(ts.some((c) => c.label.includes("function"))).toBe(true);
  });

  test("handles smart Enter, bracket pairs, Tab indentation, and Markdown commands", () => {
    const bracket = handleSmartEnter("{}", 1, 1, "typescript");
    expect(bracket?.text).toBe("{\n  \n}");
    expect(bracket?.selectionStart).toBe(4);

    const todoContinue = handleSmartEnter("- [ ] item", 10, 10, "markdown");
    expect(todoContinue?.text).toBe("- [ ] item\n- [ ] ");

    const pair = handleSmartKey("a", 1, 1, "(", "typescript");
    expect(pair?.text).toBe("a()");
    expect(pair?.selectionStart).toBe(2);

    const indented = handleSmartTab("abc", 0, 3, false, "typescript");
    expect(indented?.text).toBe("  abc");
    const outdented = handleSmartTab("  abc", 0, 5, true, "typescript");
    expect(outdented?.text).toBe("abc");

    const bolded = applyMarkdownCommand("hello", 0, 5, "bold");
    expect(bolded.text).toBe("**hello**");
    const unbolded = applyMarkdownCommand("**hello**", 2, 7, "bold");
    expect(unbolded.text).toBe("hello");
    const linked = applyMarkdownCommand("docs", 0, 4, "link");
    expect(linked.text).toBe("[docs](https://)");
    const toggledList = applyMarkdownCommand("item", 0, 4, "todo");
    expect(toggledList.text).toBe("- [ ] item");
  });
});
