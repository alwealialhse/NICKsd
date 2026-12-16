/* Firebase Cloud Messaging background handler. Firebase web configuration is public client config. */
importScripts('https://www.gstatic.com/firebasejs/13.5.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/13.5.1/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: 'AIzaSyCmjs_dYF2D47LTWAzWYhDv1e5-0hDq8Nc',
  authDomain: 'animesta-60ab4.firebaseapp.com',
  projectId: 'animesta-60ab4',
  storageBucket: 'animesta-60ab4.firebasestorage.app',
  messagingSenderId: '522533122032',
  appId: '1:522533122032:web:f76a3acabbd2c96b7d7735',
  measurementId: 'G-BX1V292JLG'
});

const messaging = firebase.messaging();
messaging.onBackgroundMessage(payload => {
  const title = payload.notification?.title || 'Animeista';
  const options = {
    body: payload.notification?.body || '',
    icon: '/assets/auth-logo.svg',
    data: { url: payload.data?.url || '/' }
  };
  self.registration.showNotification(title, options);
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const requested = event.notification.data?.url || '/';
  const parsed = new URL(requested, self.location.origin);
  const destination = parsed.origin === self.location.origin ? parsed.href : self.location.origin;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
    const existing = clients.find(client => new URL(client.url).origin === self.location.origin);
    if (!existing) return self.clients.openWindow(destination);
    return existing.navigate(destination).then(client => client.focus());
  }));
});
