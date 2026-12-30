const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;

let registration: Promise<ServiceWorkerRegistration | undefined> | undefined;
let visibilityListenerInstalled = false;
let lastUpdateCheckAt = 0;

export function registerPwa() {
  if (
    !import.meta.env.PROD ||
    import.meta.env.MODE === "e2e" ||
    !("serviceWorker" in navigator)
  )
    return Promise.resolve(undefined);
  if (!registration) {
    lastUpdateCheckAt = Date.now();
    registration = navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, {
        scope: import.meta.env.BASE_URL,
        updateViaCache: "none",
      })
      .then((reg) => {
        if (!visibilityListenerInstalled) {
          visibilityListenerInstalled = true;
          document.addEventListener("visibilitychange", () => {
            if (document.visibilityState !== "visible" || !navigator.onLine)
              return;
            const now = Date.now();
            if (now - lastUpdateCheckAt < UPDATE_CHECK_INTERVAL_MS) return;
            lastUpdateCheckAt = now;
            void reg.update().catch(() => {});
          });
        }
        return reg;
      })
      .catch(() => undefined);
  }
  return registration;
}
