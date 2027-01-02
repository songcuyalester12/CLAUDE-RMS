/* Shows the loyalty card's promo alerts. It does not store or intercept anything. */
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
