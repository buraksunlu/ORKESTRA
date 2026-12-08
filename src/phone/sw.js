'use strict';
// The phone app's service worker: shows the notifications the Mac pushes (main.js pushToPhones → webPush.js) and
// opens the session's chat when one is tapped. It keeps one page, offline.html, and shows it when opening the app
// fails, instead of a white page; everything else goes to Orkestra as it is, as the app needs it live.

const OFFLINE_CACHE = 'orkestra-offline-2'; // a new name when offline.html changes: the worker updates and keeps the new page
const OFFLINE_PAGE = '/offline.html';
// What Tailscale answers when it is on but nothing listens behind it: Orkestra closed on the Mac, or the server down.
const NOBODY_THERE = [502, 503, 504];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(OFFLINE_CACHE).then((cache) => cache.add(OFFLINE_PAGE)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => event.waitUntil(dropOldCaches().then(() => self.clients.claim())));

async function dropOldCaches() {
  for (const name of await caches.keys()) {
    if (name !== OFFLINE_CACHE) await caches.delete(name);
  }
}

// Only opening the app is answered here; the app's own requests handle a lost connection themselves.
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(pageOrOffline(event.request));
});

async function pageOrOffline(request) {
  try {
    const response = await fetch(request);
    if (!NOBODY_THERE.includes(response.status)) return response;
  } catch {} // no network, or Tailscale off on the phone
  return (await caches.match(OFFLINE_PAGE)) || Response.error();
}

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
