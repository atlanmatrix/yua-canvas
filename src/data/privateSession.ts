import { LOCAL_STORE_KEYS, removeLocalByPrefix } from "./localStore";
let active = false;
export const isPrivateSession = () => active;
export function enterPrivateSession() {
  active = true;
  try {
    removeLocalByPrefix(LOCAL_STORE_KEYS.toolPrefix);
  } catch {
    /* Storage can be unavailable; no new cache writes are allowed. */
  }
}
