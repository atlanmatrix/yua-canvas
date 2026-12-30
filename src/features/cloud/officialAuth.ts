import { OFFICIAL_ORIGIN } from "./cloud";
import { readLocalJson, readLocalString, removeLocalKey, writeLocalJson, writeLocalString } from "../../data/localStore";

/** Redirect-based PKCE sign-in for Official (yua.im) and custom Yua servers. */
const PENDING_KEY = "yua-official-login";
export const OFFICIAL_SERVER_ID = "official";
export const serverTokenKey = (origin: string) => "yua-cloud-token:" + origin;
export const serverUserCacheKey = (origin: string) =>
  "yua-cloud-user:" + origin;
export const officialTokenKey = serverTokenKey(OFFICIAL_ORIGIN);
export const serverApiBase = (origin: string) =>
  (origin || OFFICIAL_ORIGIN).replace(/\/+$/, "") + "/api/canvas-sync";

export function readCachedServerUser(origin: string): OfficialUser | null {
  try {
    if (!origin || !readLocalString(serverTokenKey(origin))) return null;
    const raw = readLocalJson<Record<string, unknown>>(serverUserCacheKey(origin));
    if (
      !raw ||
      typeof raw !== "object" ||
      typeof raw.owner_id !== "string" ||
      !raw.owner_id ||
      typeof raw.name !== "string" ||
      !raw.name
    ) {
      return null;
    }
    return {
      owner_id: raw.owner_id,
      name: raw.name,
      ...(typeof raw.email === "string" && raw.email ? { email: raw.email } : {}),
      ...(typeof raw.avatar_url === "string" && raw.avatar_url
        ? { avatar_url: raw.avatar_url }
        : {}),
      ...(typeof raw.role === "string" && raw.role ? { role: raw.role } : {}),
    };
  } catch {
    return null;
  }
}

export function writeCachedServerUser(
  origin: string,
  user: OfficialUser | null,
) {
  try {
    if (!origin) return;
    if (!user || !readLocalString(serverTokenKey(origin))) {
      removeLocalKey(serverUserCacheKey(origin));
      return;
    }
    writeLocalJson(
      serverUserCacheKey(origin),
      ({
        owner_id: user.owner_id,
        name: user.name,
        ...(user.email ? { email: user.email } : {}),
        ...(user.avatar_url ? { avatar_url: user.avatar_url } : {}),
        ...(user.role ? { role: user.role } : {}),
      }),
    );
  } catch {}
}

type Pending = {
  verifier: string;
  state: string;
  callback: string;
  serverId?: string;
  origin?: string;
};
export type OfficialUser = {
  owner_id: string;
  name: string;
  email?: string;
  avatar_url?: string;
  role?: string;
};
export type ServerLoginResult = {
  serverId: string;
  origin: string;
  user: OfficialUser | null;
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

export async function beginServerLogin(
  server: { id: string; origin: string },
  beforeLeave?: () => Promise<unknown>,
) {
  const origin =
    server.id === OFFICIAL_SERVER_ID
      ? OFFICIAL_ORIGIN
      : server.origin || OFFICIAL_ORIGIN;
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
    JSON.stringify({
      verifier,
      state,
      callback,
      serverId: server.id,
      origin,
    } satisfies Pending),
  );
  await beforeLeave?.();
  const target = new URL("/canvas-authorize", origin);
  target.search = new URLSearchParams({
    callback,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  location.assign(target.toString());
}

export async function beginOfficialLogin(beforeLeave?: () => Promise<unknown>) {
  return beginServerLogin(
    { id: OFFICIAL_SERVER_ID, origin: OFFICIAL_ORIGIN },
    beforeLeave,
  );
}

let sawCallback = false;
let cachedCallbackServerId: string | null = null;
export function hasOfficialCallback() {
  if (new URLSearchParams(location.search).has("yua_code"))
    sawCallback = true;
  return sawCallback;
}

export function pendingCallbackServerId(): string | null {
  if (!hasOfficialCallback()) return null;
  if (cachedCallbackServerId) return cachedCallbackServerId;
  try {
    const pending = JSON.parse(
      sessionStorage.getItem(PENDING_KEY) || "null",
    ) as Pending | null;
    cachedCallbackServerId = pending?.serverId || OFFICIAL_SERVER_ID;
  } catch {
    cachedCallbackServerId = OFFICIAL_SERVER_ID;
  }
  return cachedCallbackServerId;
}

function stripCallbackParams() {
  const url = new URL(location.href);
  url.searchParams.delete("yua_code");
  url.searchParams.delete("yua_state");
  history.replaceState(history.state, "", url.pathname + url.search + url.hash);
}

async function exchangeServer(): Promise<ServerLoginResult | null> {
  const params = new URLSearchParams(location.search),
    code = params.get("yua_code"),
    state = params.get("yua_state");
  if (!code) return null;
  let pending: Pending | null = null;
  try {
    pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) || "null");
  } catch {}
  cachedCallbackServerId ??= pending?.serverId || OFFICIAL_SERVER_ID;
  sessionStorage.removeItem(PENDING_KEY);
  stripCallbackParams();
  if (!pending || !state || pending.state !== state)
    throw Error("登录状态已失效，请重新登录");
  const targetServerId = pending.serverId || OFFICIAL_SERVER_ID;
  const targetOrigin =
    targetServerId === OFFICIAL_SERVER_ID
      ? OFFICIAL_ORIGIN
      : pending.origin || OFFICIAL_ORIGIN;
  const response = await fetch(serverApiBase(targetOrigin) + "/token", {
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
  writeLocalString(serverTokenKey(targetOrigin), body.data.token);
  return {
    serverId: targetServerId,
    origin: targetOrigin,
    user: body.data.user ?? null,
  };
}

let completion: Promise<ServerLoginResult | null> | undefined;
/** Finish a returning redirect once per page load (safe under StrictMode re-runs). */
export async function completeServerLogin(
  expectedServerId?: string,
): Promise<ServerLoginResult | null> {
  if (
    expectedServerId &&
    pendingCallbackServerId() &&
    pendingCallbackServerId() !== expectedServerId
  ) {
    return null;
  }
  completion ??= exchangeServer();
  const result = await completion;
  if (!result) return null;
  if (expectedServerId && result.serverId !== expectedServerId) return null;
  return result;
}

export async function completeOfficialLogin(): Promise<OfficialUser | null> {
  const result = await completeServerLogin(OFFICIAL_SERVER_ID);
  return result?.user ?? null;
}
