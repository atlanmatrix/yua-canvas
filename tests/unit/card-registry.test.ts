import { describe, expect, test } from "vitest";
import { VALID_CARD_KINDS } from "../../src/data/boardModel";
import { TOOL_KINDS } from "../../src/features/tools/toolSchema";
import {
  CARD_REGISTRY,
  getCardRenameMeta,
  isDiagramCardKind,
} from "../../src/features/canvas/cardRegistry";

describe("cardRegistry", () => {
  test("covers 100% of VALID_CARD_KINDS and TOOL_KINDS", () => {
    const registryKeys = Object.keys(CARD_REGISTRY).sort();
    const expectedKeys = [...new Set(VALID_CARD_KINDS)].sort();
    expect(registryKeys).toEqual(expectedKeys);

    for (const toolKind of TOOL_KINDS) {
      expect(CARD_REGISTRY[toolKind]).toBeDefined();
      expect(CARD_REGISTRY[toolKind].icon).toBeTruthy();
      expect(typeof CARD_REGISTRY[toolKind].renderPreview).toBe("function");
    }
  });

  test("classifies diagram kinds and rename metadata accurately", () => {
    expect(isDiagramCardKind("mindmap")).toBe(true);
    expect(isDiagramCardKind("mermaid")).toBe(true);
    expect(isDiagramCardKind("flowchart")).toBe(true);
    expect(isDiagramCardKind("file")).toBe(false);
    expect(isDiagramCardKind("todo")).toBe(false);

    expect(getCardRenameMeta("flowchart")).toEqual({
      label: "流程图名称",
      placeholder: "流程图名称",
      allowEmpty: true,
    });
    expect(getCardRenameMeta("image")).toEqual({
      label: "图片名称",
      placeholder: "图片名称",
    });
    expect(getCardRenameMeta("todo")).toEqual({ label: "待办名称" });
    expect(getCardRenameMeta("canvas")).toEqual({ label: "画布名称" });
  });
});
