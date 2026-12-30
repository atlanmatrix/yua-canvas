import { expect, test } from "vitest";
import {
  detectTextFormat,
  splitFileName,
  withFileExtension,
} from "../../src/features/canvas/textFormats";

test("detectTextFormat recognizes all 16 code, data, config, and fenced language samples", () => {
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
    ["```rust\nfn main() {}\n```", "rs"],
    ["# A document\n\n**Bold text**", "md"],
    ['[project]\nname = "Yua"', "toml"],
    ["<div>Hello</div>", "html"],
    ["```cpp\nint main() { return 0; }\n```", "cpp"],
  ];
  expect(samples.map(([source]) => detectTextFormat(source)?.extension)).toEqual(
    samples.map(([, extension]) => extension),
  );
});

test("detectTextFormat preserves ordinary prose and unsupported fenced languages", () => {
  for (const prose of [
    "hello world",
    "普通文字保持原样",
    "123",
    "https://example.com",
    "flowchart is an ordinary word",
    "```elixir\ndefmodule Hello do\nend\n```",
    "```haskell\nmain = putStrLn \"Hello\"\n```",
  ]) {
    expect(detectTextFormat(prose)).toBeUndefined();
  }
});

test("splitFileName and withFileExtension handle dotfiles, extensions, and rewrites", () => {
  expect(splitFileName("notes.md")).toEqual({
    stem: "notes",
    suffix: ".md",
    extension: "md",
  });
  expect(splitFileName(".env")).toEqual({
    stem: ".env",
    suffix: "",
    extension: "",
  });
  expect(withFileExtension("draft.txt", "mmd")).toBe("draft.mmd");
  expect(withFileExtension("README", "md")).toBe("README.md");
});
