/** Stores the app's own files on the device, so it can open without internet. */
export function keepAppOnDevice() {
  if (!("serviceWorker" in navigator) || !import.meta.env.PROD) return;
  void navigator.serviceWorker
    .register("/push-sw.js")
    .then(() => navigator.serviceWorker.ready)
    .then((registration) => {
      // Files loaded before the worker was ready are handed to it now.
      const files = performance.getEntriesByType("resource").map((entry) => entry.name);
      registration.active?.postMessage({ keep: [window.location.href, ...files] });
    })
    .catch(() => {
      // The POS works as before; it just cannot open offline.
    });
}
