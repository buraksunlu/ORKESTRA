'use strict';
// The phones that asked for notifications (main/phonePush.js): kept, replaced, dropped, and nothing sent while off.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createPhonePush } = require('../src/main/phonePush');
const webPush = require('../src/main/webPush');

const PHONE = { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: 'BPk', auth: 'au' } };

test('a phone is kept once, dropped on unsubscribe and forgotten on a new token', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-push-'));
  const push = createPhonePush(folder, () => false);
  assert.deepEqual(await push.subscribe(PHONE, 'https://mac.example.ts.net', false), { ok: true });
  await push.subscribe(PHONE, 'https://mac.example.ts.net', false);
  const file = path.join(folder, 'phone-push.json');
  assert.equal(webPush.loadSubscriptions(file).length, 1);
  push.unsubscribe(PHONE.endpoint);
  assert.equal(webPush.loadSubscriptions(file).length, 0);
  await push.subscribe(PHONE, 'https://mac.example.ts.net', false);
  push.forgetPhones();
  assert.equal(fs.existsSync(file), false);
});

test('having phones or none is told when it changes, not on every opening of the app', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-push-'));
  const told = [];
  const push = createPhonePush(folder, () => false, () => told.push(push.hasPhones()));
  assert.equal(push.hasPhones(), false);
  await push.subscribe(PHONE, 'https://mac.example.ts.net', false);
  await push.subscribe(PHONE, 'https://mac.example.ts.net', false);
  push.unsubscribe(PHONE.endpoint);
  assert.deepEqual(told, [true, false]);
});

test('an address that is not https is refused, and nothing goes out while the connection is off', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-push-'));
  const push = createPhonePush(folder, () => false);
  assert.equal((await push.subscribe({ endpoint: 'http://x' }, 'http://x', false)).ok, false);
  await push.send({ title: 'x', body: 'y' }); // would throw on the made-up keys if it tried to send
  assert.match(push.publicKey(), /^[A-Za-z0-9_-]+$/);
});
