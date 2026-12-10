import { OFFICIAL_API, OFFICIAL_ORIGIN } from "./cloud";

/** Redirect-based PKCE sign-in for the built-in Official (yua.im) server. */
const PENDING_KEY = "yua-official-login";
export const OFFICIAL_SERVER_ID = "official";
export const officialTokenKey = "yua-cloud-token:" + OFFICIAL_ORIGIN;
type Pending = { verifier: string; state: string; callback: string };
export type OfficialUser = {
  owner_id: string;
  name: string;
  email?: string;
  avatar_url?: string;
  role?: string;
};

function base64url(bytes: Uint8Array) {
  let text = "";
  bytes.forEach((b) => (text += String.fromCharCode(b)));
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const randomToken = (size: number) =>
  base64url(crypto.getRandomValues(new Uint8Array(size)));

/** The current Canvas deployment URL without query or hash, e.g. `/yua-canvas/`. */
export const officialCallbackUrl = () => location.origin + location.pathname;

export async function beginOfficialLogin(beforeLeave?: () => Promise<unknown>) {
  const verifier = randomToken(48),
    state = randomToken(24),
    callback = officialCallbackUrl();
  const challenge = base64url(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    ),
  );
  sessionStorage.setItem(
    PENDING_KEY,
    JSON.stringify({ verifier, state, callback } satisfies Pending),
  );
  await beforeLeave?.();
  const target = new URL("/canvas-authorize", OFFICIAL_ORIGIN);
  target.search = new URLSearchParams({
    callback,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  location.assign(target.toString());
}

let sawCallback = false;
export function hasOfficialCallback() {
  if (new URLSearchParams(location.search).has("yua_code"))
    sawCallback = true;
  return sawCallback;
}

function stripCallbackParams() {
  const url = new URL(location.href);
  url.searchParams.delete("yua_code");
  url.searchParams.delete("yua_state");
  history.replaceState(history.state, "", url.pathname + url.search + url.hash);
}

async function exchange(): Promise<OfficialUser | null> {
  const params = new URLSearchParams(location.search),
    code = params.get("yua_code"),
    state = params.get("yua_state");
  if (!code) return null;
  let pending: Pending | null = null;
  try {
    pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) || "null");
  } catch {}
  sessionStorage.removeItem(PENDING_KEY);
  stripCallbackParams();
  if (!pending || !state || pending.state !== state)
    throw Error("登录状态已失效，请重新登录");
  const response = await fetch(OFFICIAL_API + "/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify({
      code,
      code_verifier: pending.verifier,
      callback_url: pending.callback,
    }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || typeof body?.data?.token !== "string")
    throw Error(body?.error?.message || "登录失败，请重试");
  localStorage.setItem(officialTokenKey, body.data.token);
  return body.data.user ?? null;
}

let completion: Promise<OfficialUser | null> | undefined;
/** Finish a returning redirect once per page load (safe under StrictMode re-runs). */
export function completeOfficialLogin() {
  completion ??= exchange();
  return completion;
}
