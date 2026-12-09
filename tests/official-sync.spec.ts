import { test, expect } from "@playwright/test";
import { openSettings } from "./settings-helper.mjs";

const api = "https://yua.im/api/canvas-sync";

test("Official is built in first and starts a PKCE redirect to yua.im", async ({
  page,
}) => {
  let authorizeUrl = "";
  await page.route(api + "/session", (r) =>
    r.fulfill({ json: { data: { user: null } } }),
  );
  await page.route("https://yua.im/canvas-authorize**", (r) => {
    authorizeUrl = r.request().url();
    return r.fulfill({ contentType: "text/html", body: "<p>authorize</p>" });
  });
  await page.goto("/");
  await openSettings(page);
  await page.getByRole("button", { name: "云同步与分享", exact: true }).click();
  const list = page.getByRole("menu", { name: "同步服务器", exact: true });
  await expect(list.getByRole("menuitem").first()).toHaveText("Official");
  await list.getByRole("menuitem", { name: "Official", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "云同步与分享", exact: true });
  await expect(panel.getByRole("heading")).toHaveText("Official");
  await expect(panel.getByRole("button", { name: "Github" })).toHaveCount(0);
  const login = panel.getByRole("button", { name: "使用 Yua 账号登录" });
  await expect(login).toBeEnabled();
  await login.click();
  await page.waitForURL("https://yua.im/canvas-authorize**");
  const url = new URL(authorizeUrl);
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  expect(url.searchParams.get("code_challenge")).toMatch(/^[\w-]{43}$/);
  expect(url.searchParams.get("state")).toBeTruthy();
  expect(new URL(url.searchParams.get("callback")!).search).toBe("");
});

test("returning from yua.im exchanges the code, stores the token, and syncs", async ({
  page,
}) => {
  let exchanged: any = null,
    committed: any = null,
    logouts = 0;
  await page.route(api + "/**", async (r) => {
    const req = r.request(),
      path = new URL(req.url()).pathname.replace("/api/canvas-sync", "");
    if (path === "/token") {
      exchanged = req.postDataJSON();
      return r.fulfill({
        json: {
          data: {
            token: "yua_canvas_test",
            expires_at: "2027-01-01T00:00:00Z",
            user: { owner_id: "u1", name: "Yua user" },
          },
        },
      });
    }
    const auth = req.headers()["authorization"];
    if (path === "/session")
      return r.fulfill({
        json: {
          data: {
            user:
              auth === "Bearer yua_canvas_test"
                ? { owner_id: "u1", name: "Yua user" }
                : null,
          },
        },
      });
    if (auth !== "Bearer yua_canvas_test")
      return r.fulfill({
        status: 401,
        json: { error: { code: "UNAUTHORIZED", message: "未登录" } },
      });
    if (path === "/logout") {
      logouts++;
      return r.fulfill({ json: { data: { ok: true } } });
    }
    if (path === "/canvas" && req.method() === "GET")
      return r.fulfill({ json: { data: { revision: 0, snapshot: null } } });
    if (path === "/canvas" && req.method() === "PUT") {
      committed = req.postDataJSON();
      return r.fulfill({ json: { data: { revision: 1 } } });
    }
    return r.fulfill({ status: 404, json: { error: { message: "missing" } } });
  });
  await page.goto("/");
  // Simulate the state saved by beginOfficialLogin before leaving the page.
  const callback = await page.evaluate(() => {
    const callback = location.origin + location.pathname;
    sessionStorage.setItem(
      "yua-official-login",
      JSON.stringify({ verifier: "v".repeat(64), state: "s1", callback }),
    );
    return callback;
  });
  await page.goto("/?yua_code=yua_canvas_code_x&yua_state=s1#keep");
  const panel = page.getByRole("dialog", { name: "云同步与分享", exact: true });
  await expect(panel.locator(".cloud-account")).toHaveText("Yua user");
  expect(exchanged).toEqual({
    code: "yua_canvas_code_x",
    code_verifier: "v".repeat(64),
    callback_url: callback,
  });
  const params = new URL(page.url()).searchParams;
  expect(params.has("yua_code") || params.has("yua_state")).toBe(false);
  expect(new URL(page.url()).hash).toBe("#keep");
  expect(
    await page.evaluate(() =>
      localStorage.getItem("yua-cloud-token:https://yua.im"),
    ),
  ).toBe("yua_canvas_test");
  await expect(panel.getByRole("combobox", { name: "分享有效期" })).toHaveCount(
    0,
  );
  await panel.getByRole("button", { name: "手动上传", exact: true }).click();
  await expect.poll(() => committed?.baseRevision).toBe(0);
  expect(committed.snapshot.version).toBe(1);
  await panel.getByRole("button", { name: "退出登录" }).click();
  await page
    .getByRole("alertdialog", { name: "确认退出登录？" })
    .getByRole("button", { name: "退出登录", exact: true })
    .click();
  await expect(
    panel.getByRole("button", { name: "使用 Yua 账号登录" }),
  ).toBeVisible();
  expect(logouts).toBe(1);
  expect(
    await page.evaluate(() =>
      localStorage.getItem("yua-cloud-token:https://yua.im"),
    ),
  ).toBeNull();
});

test("a callback with a mismatched state is rejected without exchanging", async ({
  page,
}) => {
  let exchanges = 0;
  await page.route(api + "/**", (r) => {
    if (r.request().url().endsWith("/token")) exchanges++;
    return r.fulfill({ json: { data: { user: null } } });
  });
  await page.goto("/");
  await page.evaluate(() =>
    sessionStorage.setItem(
      "yua-official-login",
      JSON.stringify({
        verifier: "v".repeat(64),
        state: "good",
        callback: "x",
      }),
    ),
  );
  await page.goto("/?yua_code=c&yua_state=evil");
  const panel = page.getByRole("dialog", { name: "云同步与分享", exact: true });
  await expect(panel.getByText("登录状态已失效，请重新登录")).toBeVisible();
  expect(exchanges).toBe(0);
});
