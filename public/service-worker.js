self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = { body: event.data?.text() || '' }; }
  const title = String(payload.title || payload.notification?.title || 'Anmessa').slice(0, 120);
  const options = {
    body: String(payload.body || payload.notification?.body || '').slice(0, 1500),
    icon: '/assets/auth-logo.svg',
    badge: '/assets/auth-logo.svg',
    data: payload.data && typeof payload.data === 'object' ? payload.data : { url: '/' },
    tag: String(payload.tag || payload.id || 'anmessa-notification').slice(0, 100),
    renotify: false
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  let destination = '/';
  try {
    const requested = event.notification.data?.url || '/';
    const parsed = new URL(requested, self.location.origin);
    if (parsed.origin === self.location.origin) destination = parsed.href;
  } catch { /* Ignore malformed notification links. */ }
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
    const existing = clients.find(client => new URL(client.url).origin === self.location.origin);
    if (!existing) return self.clients.openWindow(destination);
    return existing.navigate(destination).then(client => client.focus());
  }));
});
