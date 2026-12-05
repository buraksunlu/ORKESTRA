'use strict';
// Notifications on the phone. The bell in the list's header asks the phone for permission and gives its push
// address to the Mac (main.js pushSubscribe → webPush.js); sw.js shows what the Mac pushes. On an iPhone this
// works only in the app added to the Home Screen (iOS 16.4 or later), so in the browser the bell says how.
// Loaded after phone.js; uses app, el, $, call and showToast from it.

const notifications = { subscribed: false };

function canPush() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function startNotifications() {
  if (!canPush()) return;
  const registration = await navigator.serviceWorker.register('/sw.js');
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
  try {
    const subscription = await subscribe();
    const result = await call('pushSubscribe', subscription.toJSON(), location.origin, true);
    if (!result.ok) return showToast(result.reason);
    setBell(true);
  } catch (error) {
    showToast(error.message);
  }
}

// A subscription made for another key of the Mac's (after its data folder was reset) is replaced.
async function subscribe() {
  const registration = await navigator.serviceWorker.ready;
  const key = keyBytes(await call('pushKey'));
  const old = await registration.pushManager.getSubscription();
  if (old) await old.unsubscribe();
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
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

window.addEventListener('DOMContentLoaded', () => startNotifications().catch(() => {}));
