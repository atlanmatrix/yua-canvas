import { execFileSync } from "node:child_process";
import { expect, test } from "vitest";
import { validApplicationText, vscodeUrl } from "../../src/features/tools/appAssociations";
import { launcherInstaller } from "../../src/features/tools/localAppLauncher";

const commands =
  "cd \"/Users/alice/我的项目\"\nprintf '%s\\n' \"你好 & $HOME\"\ncat <<'EOF'\nline 1\nline 2\nEOF\n";

test("VS Code links encode local paths and the Mac installer validates as a shell script", () => {
  expect(vscodeUrl("/Users/name/项目 #1/a?b")).toBe(
    "vscode://file/Users/name/%E9%A1%B9%E7%9B%AE%20%231/a%3Fb?windowId=_blank",
  );
  expect(
    decodeURIComponent(new URL(vscodeUrl("C:\\Work\\My Project")).pathname),
  ).toBe("/C:/Work/My Project");
  for (const value of [
    "relative/path",
    "~/project",
    "vscode://command/workbench.action.terminal.new",
    "/tmp/a\nb",
    "/tmp/a\0b",
  ])
    expect(validApplicationText("vscode", value)).toBe(false);
  expect(validApplicationText("iterm2", commands)).toBe(true);
  expect(validApplicationText("iterm2", "\0echo invalid")).toBe(false);
  expect(validApplicationText("iterm2", "echo ok\u001b[A")).toBe(false);
  expect(validApplicationText("iterm2", "汉".repeat(8193))).toBe(false);
  const script = launcherInstaller("a".repeat(64));
  expect(() => execFileSync("bash", ["-n"], { input: script })).not.toThrow();
  expect(script).toContain("considering case");
  expect(script).toContain(`yua-canvas://iterm2/${"a".repeat(64)}/`);
  expect(script).toContain("write text commands");
  expect(script).toContain("create window with default profile");
  expect(script).toContain("codesign --force --deep --sign -");
  expect(script).not.toContain("do shell script commands");
  expect(() => launcherInstaller("not-a-pairing-key")).toThrow();
});
