'use strict';
// Notifications on the phone. The bell in the list's header asks the phone for permission and gives its push
// address to the Mac (main.js pushSubscribe → webPush.js); sw.js shows what the Mac pushes. On an iPhone this
// works only in the app added to the Home Screen (iOS 16.4 or later), so in the browser the bell says how.
// Loaded after phone.js; uses app, el, $, call and showToast from it.

const notifications = { subscribed: false };
const STEP_TIMEOUT_MS = 15000;

// A step that neither finishes nor fails (a service worker that never starts) would leave the bell silent.
function withTimeout(promise, what) {
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error(translate('{what}: cevap gelmedi.', { what }))), STEP_TIMEOUT_MS));
  return Promise.race([promise, timeout]);
}

function canPush() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function startNotifications() {
  if (!('serviceWorker' in navigator)) return;
  // Registered even where notifications are not offered: it also keeps the "no connection" page (sw.js).
  const registration = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
  if (!canPush()) return;
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data && event.data.open) location.hash = event.data.open; // a tapped notification
  });
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription || Notification.permission !== 'granted') return;
  setBell(true);
  // Quietly, without the first notification: the Mac may have forgotten this phone (a new pairing token).
  call('pushSubscribe', subscription.toJSON(), location.origin, false).catch(() => {});
}

function bellButton() {
  const button = setIcon(el('button', `bell${notifications.subscribed ? ' on' : ''}`), notifications.subscribed ? 'bell' : 'bellOff');
  button.id = 'bell';
  button.setAttribute('aria-label', notifications.subscribed ? translate('Bildirimleri kapat') : translate('Bildirimleri aç'));
  button.onclick = () => (notifications.subscribed ? turnOff() : turnOn());
  return button;
}

function setBell(on) {
  notifications.subscribed = on;
  const bell = $('#bell');
  if (bell) bell.replaceWith(bellButton());
}

async function turnOn() {
  if (!canPush()) return showToast(translate('Bildirimler için Safari’de Paylaş → Ana Ekrana Ekle ile uygulamayı ekle ve oradan aç.'));
  // Asked first, while the tap still counts: the iPhone shows its question only right after a tap.
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return showToast(translate('Bildirim izni yok: Ayarlar → Bildirimler → Orkestra’dan açabilirsin.'));
  showToast(translate('Bildirimler açılıyor…'));
  try {
    const subscription = await subscribe();
    const result = await withTimeout(call('pushSubscribe', subscription.toJSON(), location.origin, true), 'Mac');
    if (!result.ok) return showToast(result.reason);
    setBell(true);
    showToast(translate('Bildirimler açık'));
  } catch (error) {
    showToast(translate('Bildirimler açılamadı: {error}', { error: error.message }));
  }
}

// A subscription made for another key of the Mac's (after its data folder was reset) is replaced.
async function subscribe() {
  const key = keyBytes(await withTimeout(call('pushKey'), 'Mac'));
  await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }); // again, in case the first try failed
  const registration = await withTimeout(navigator.serviceWorker.ready, translate('Arka plan görevi'));
  const old = await registration.pushManager.getSubscription();
  if (old) await old.unsubscribe();
  return withTimeout(registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }), 'Apple');
}

// The Mac's public key comes as base64url text; the browser wants its bytes.
function keyBytes(text) {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

async function turnOff() {
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (subscription) {
    await call('pushUnsubscribe', subscription.endpoint).catch(() => {});
    await subscription.unsubscribe();
  }
  setBell(false);
  showToast(translate('Bildirimler kapandı'));
}

window.addEventListener('DOMContentLoaded', () => startNotifications().catch((error) => console.warn('notifications', error)));
