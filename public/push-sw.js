/*
 * Two jobs: shows the loyalty card's promo alerts, and keeps the app's own files on the device
 * so it opens without internet. Only this site's pages, scripts and pictures are stored;
 * nothing from the database passes through here.
 */
const FILES = "kahapsay-files-v1";
const isFile = (url) =>
  url.origin === self.location.origin &&
  (url.pathname.startsWith("/assets/") || /\.(png|webmanifest)$/.test(url.pathname));

async function store(request, response) {
  if (response.ok) {
    const cache = await caches.open(FILES);
    await cache.put(request, response.clone());
    // Old versions of the app are dropped, oldest first.
    const keys = await cache.keys();
    await Promise.all(
      keys.slice(0, Math.max(0, keys.length - 250)).map((key) => cache.delete(key)),
    );
  }
  return response;
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("message", (event) => {
  const urls = (event.data && event.data.keep) || [];
  event.waitUntil(
    Promise.all(
      urls.map(async (text) => {
        const url = new URL(text, self.location.origin);
        const page = url.origin === self.location.origin && url.href === urls[0];
        if (!page && !isFile(url)) return;
        const key = page ? url.pathname : url.href;
        await store(key, await fetch(url.href)).catch(() => {});
      }),
    ),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    // Newest first, so an update shows at once; the stored page is only for no internet.
    event.respondWith(
      fetch(request)
        .then((response) => store(url.pathname, response))
        .catch(async () => {
          const found =
            (await caches.match(url.pathname)) || (await caches.match("/point-of-sale"));
          return found || Response.error();
        }),
    );
  } else if (isFile(url)) {
    event.respondWith(
      caches
        .match(request)
        .then((found) => found || fetch(request).then((response) => store(request, response))),
    );
  }
});

/* Promo alerts. */
self.addEventListener("push", (event) => {
  let promo = {};
  try {
    promo = event.data.json();
  } catch {
    // An alert is still shown: browsers require one.
  }
  event.waitUntil(
    self.registration.showNotification(promo.title || "New promo", {
      body: promo.body || "",
      icon: "/loyalty-192.png",
      data: promo.url || "/",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data, self.location.origin);
  if (url.origin === self.location.origin) event.waitUntil(self.clients.openWindow(url.href));
});
