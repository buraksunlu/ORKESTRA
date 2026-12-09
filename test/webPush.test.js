'use strict';
// Web Push: a message encrypted on the Mac decrypts with the phone's keys (the phone's side is done here by
// hand, as RFC 8291 describes it), the signature checks out with the public key the phone subscribes with, and
// the key pair and subscriptions are kept. Sending to a real push service is tried by hand.
const test = require('node:test');
const assert = require('node:assert');
const { CHECKS_FILE_MODES } = require('./helpers/fakeProgram');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { loadOrCreateKeys, encryptMessage, vapidAuthorization, cleanSubscription } = require('../src/main/webPush');

function fakePhone() {
  const ecdh = crypto.createECDH('prime256v1');
  const publicKey = ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return { ecdh, subscription: { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: publicKey.toString('base64url'), auth: auth.toString('base64url') } } };
}

// What the phone's browser does with what arrives.
function decrypt(body, phone) {
  const salt = body.subarray(0, 16);
  const keyLength = body.readUInt8(20);
  const serverPublicKey = body.subarray(21, 21 + keyLength);
  const encrypted = body.subarray(21 + keyLength);
  const phonePublicKey = Buffer.from(phone.subscription.keys.p256dh, 'base64url');
  const sharedSecret = phone.ecdh.computeSecret(serverPublicKey);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), phonePublicKey, serverPublicKey]);
  const inputKey = Buffer.from(crypto.hkdfSync('sha256', sharedSecret, Buffer.from(phone.subscription.keys.auth, 'base64url'), keyInfo, 32));
  const contentKey = Buffer.from(crypto.hkdfSync('sha256', inputKey, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', inputKey, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const decipher = crypto.createDecipheriv('aes-128-gcm', contentKey, nonce);
  decipher.setAuthTag(encrypted.subarray(encrypted.length - 16));
  const plain = Buffer.concat([decipher.update(encrypted.subarray(0, encrypted.length - 16)), decipher.final()]);
  assert.equal(plain[plain.length - 1], 2, 'ends with the last-record mark');
  return plain.subarray(0, plain.length - 1).toString();
}

test('a message encrypted for the phone decrypts with its keys', () => {
  const phone = fakePhone();
  const message = JSON.stringify({ title: '✔ Weekboard: iş bitti', body: 'Ay görünümü hazır.' });
  const body = encryptMessage(message, phone.subscription);
  assert.equal(body.readUInt32BE(16), 4096);
  assert.equal(decrypt(body, phone), message);
});

test('two messages with the same text do not look alike', () => {
  const phone = fakePhone();
  assert.notDeepEqual(encryptMessage('same', phone.subscription), encryptMessage('same', phone.subscription));
});

test('the signature checks out with the public key the phone subscribes with', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-push-'));
  const keys = loadOrCreateKeys(path.join(folder, 'keys.json'));
  const header = vapidAuthorization('https://web.push.apple.com/abc', keys, 'https://mac.example.ts.net');
  const [, token, publicKey] = header.match(/^vapid t=(.+), k=(.+)$/);
  assert.equal(publicKey, keys.publicKey);
  const [head, claims, signature] = token.split('.');
  assert.equal(JSON.parse(Buffer.from(claims, 'base64url')).aud, 'https://web.push.apple.com');
  const point = Buffer.from(publicKey, 'base64url');
  const verifyKey = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') }, format: 'jwk' });
  const valid = crypto.verify('sha256', Buffer.from(`${head}.${claims}`), { key: verifyKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'));
  assert.ok(valid);
});

test('the key pair is made once, readable by the user only', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-push-'));
  const file = path.join(folder, 'keys.json');
  const first = loadOrCreateKeys(file);
  assert.equal(loadOrCreateKeys(file).publicKey, first.publicKey);
  if (CHECKS_FILE_MODES) assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test('only complete https subscriptions are kept', () => {
  const { subscription } = fakePhone();
  assert.deepEqual(cleanSubscription(subscription, 'https://mac.example.ts.net'), { ...subscription, subject: 'https://mac.example.ts.net' });
  assert.equal(cleanSubscription({ ...subscription, endpoint: 'http://127.0.0.1:22/' }, 'https://x'), null);
  assert.equal(cleanSubscription(subscription, 'http://127.0.0.1:7457'), null);
  assert.equal(cleanSubscription({ endpoint: subscription.endpoint }, 'https://x'), null);
});
