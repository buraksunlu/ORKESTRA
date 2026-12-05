'use strict';
// The phone app's service worker: shows the notifications the Mac pushes (main.js pushToPhones → webPush.js) and
// opens the session's chat when one is tapped. It keeps no files and answers no requests: the app needs the Mac.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// The iPhone stops sending pushes to an app that receives one without showing it, so every push is shown.
self.addEventListener('push', (event) => {
  const message = readMessage(event);
  const options = { body: message.body || '', tag: message.tag, icon: '/icon.png', data: { url: message.url || '/' } };
  event.waitUntil(self.registration.showNotification(message.title || 'Orkestra', options));
});

function readMessage(event) {
  try {
    return event.data ? event.data.json() : {};
  } catch {
    return { body: event.data.text() };
  }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(openPage(new URL(event.notification.data.url, self.location.origin)));
});

// An open app is brought forward and told which chat to show (notify.js listens); otherwise a new one opens there.
async function openPage(url) {
  const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (!pages.length) return self.clients.openWindow(url.href);
  const page = pages[0];
  try {
    await page.focus();
  } catch {}
  page.postMessage({ open: url.hash || '#/' });
}
