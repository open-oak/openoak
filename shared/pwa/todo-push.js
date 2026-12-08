function notificationUrl(path) {
  try {
    const url = new URL(path || "/", self.location.origin);
    if (url.origin === self.location.origin) return url.href;
  } catch { /* Use the app home page for an invalid link. */ }
  return new URL("/", self.location.origin).href;
}

self.addEventListener("push", (event) => {
  let payload;
  try {
    payload = event.data?.json();
  } catch { /* Show a generic reminder if there is no usable payload. */ }
  event.waitUntil(self.registration.showNotification(
    typeof payload?.title === "string" ? payload.title : "Reminder",
    {
      body: typeof payload?.body === "string" ? payload.body : undefined,
      tag: typeof payload?.tag === "string" ? payload.tag : undefined,
      icon: "/icon-192.png",
      data: { url: notificationUrl(payload?.url) },
    },
  ));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const url = notificationUrl(event.notification.data?.url);
    const windows = await self.clients.matchAll({ type: "window" });
    const current = windows.find((client) => client.url === url);
    if (current) return current.focus();
    for (const client of windows) {
      try {
        const navigated = await client.navigate(url);
        if (navigated) return await navigated.focus();
      } catch { /* Open a window if this client cannot navigate. */ }
    }
    return self.clients.openWindow(url);
  })());
});
