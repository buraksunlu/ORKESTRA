'use strict';
// Notifications on the phone (webPush.js): this computer's keys, the phones that asked for notifications, and
// sending to them. Plain Node, no Electron, so the window app (main.js) and a server without a window can share it.
const fs = require('fs');
const path = require('path');
const webPush = require('./webPush');
const { translate } = require('../shared/i18n');

// Keys and phones are kept in `dataDir`. Nothing goes out while isOn() says the phone connection is off.
function createPhonePush(dataDir, isOn) {
  const keysFile = path.join(dataDir, 'phone-push-keys.json');
  const phonesFile = path.join(dataDir, 'phone-push.json');
  let keys = null;

  function currentKeys() {
    if (!keys) keys = webPush.loadOrCreateKeys(keysFile);
    return keys;
  }

  // The phone app asked for notifications. A first one goes out at once (greet), so the phone shows at once whether
  // the whole way (computer → Apple → phone) works; an app opening again only says where it is, quietly.
  async function subscribe(subscription, origin, greet) {
    const clean = webPush.cleanSubscription(subscription, origin);
    if (!clean) return { ok: false, reason: translate('Bildirim adresi eksik ya da https değil.') };
    const others = webPush.loadSubscriptions(phonesFile).filter((saved) => saved.endpoint !== clean.endpoint);
    webPush.saveSubscriptions(phonesFile, [...others, clean]);
    if (!greet) return { ok: true };
    const result = await webPush.sendPush(clean, { title: 'Orkestra', body: translate('Bildirimler açık: bir oturum bitince ya da seni beklediğinde haber vereceğim.'), url: '/' }, currentKeys());
    if (result.ok) return { ok: true };
    return { ok: false, reason: translate('Deneme bildirimi gönderilemedi: {error}', { error: result.error || 'gone' }) };
  }

  function unsubscribe(endpoint) {
    const kept = webPush.loadSubscriptions(phonesFile).filter((saved) => saved.endpoint !== endpoint);
    webPush.saveSubscriptions(phonesFile, kept);
    return { ok: true };
  }

  // To every phone that asked. A phone that dropped its subscription (app removed, notifications off) is forgotten.
  async function send(message, options) {
    if (!isOn()) return;
    const subscriptions = webPush.loadSubscriptions(phonesFile);
    if (!subscriptions.length) return;
    const results = await Promise.all(subscriptions.map((subscription) => webPush.sendPush(subscription, message, currentKeys(), options)));
    const failed = results.find((result) => result.error);
    if (failed && process.env.ORKESTRA_DEBUG) console.log('[orkestra] phone push failed', failed.error);
    if (results.some((result) => result.gone)) webPush.saveSubscriptions(phonesFile, subscriptions.filter((_, index) => !results[index].gone));
  }

  // A new pairing token: no phone gets notifications until it asks again.
  function forgetPhones() {
    fs.rmSync(phonesFile, { force: true });
  }

  return { publicKey: () => currentKeys().publicKey, subscribe, unsubscribe, send, forgetPhones };
}

module.exports = { createPhonePush };
