'use strict';
// Web Push from this Mac to the phone app, written with Node's own crypto instead of a library. The phone gives
// an address at its push service (Apple's for an iPhone) and two keys; a message is encrypted for those keys
// (RFC 8291), signed with this Mac's own key pair (VAPID, RFC 8292) and posted to the address. The push service
// only carries it: it cannot read it. No Electron in here, like phoneServer.js.
const fs = require('fs');
const crypto = require('crypto');

const TTL_SECONDS = 6 * 3600; // a phone that is off longer than this has no use for the message
const JWT_LIFETIME_SECONDS = 12 * 3600; // the most push services accept is 24 hours
const RECORD_SIZE = 4096;
const MAX_MESSAGE_BYTES = 3000; // one record, with room for the padding byte and the tag
const SEND_TIMEOUT_MS = 15000;

// ---------------------------------------------------------------- this Mac's key pair (VAPID)

// Made once and kept in `file` (readable by the user only). The phone subscribes with the public key, so a new
// pair would need the phone to subscribe again.
function loadOrCreateKeys(file) {
  let jwk = null;
  try {
    jwk = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {}
  if (!jwk || !jwk.d) {
    const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    jwk = privateKey.export({ format: 'jwk' });
    fs.writeFileSync(file, JSON.stringify(jwk), { mode: 0o600 });
  }
  return { privateKey: crypto.createPrivateKey({ key: jwk, format: 'jwk' }), publicKey: publicKeyText(jwk) };
}

// The public key as the browser's pushManager.subscribe wants it: the 65-byte point (0x04, x, y) in base64url.
function publicKeyText(jwk) {
  return Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]).toString('base64url');
}

// The Authorization header: a short JSON Web Token, signed with the private key, that says which push service
// it is for (aud), until when (exp) and who sends (sub, a contact address; Apple refuses messages without one).
function vapidAuthorization(endpoint, keys, subject) {
  const header = Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })).toString('base64url');
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + JWT_LIFETIME_SECONDS, sub: subject };
  const unsigned = `${header}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}`;
  // ES256 wants the signature as the bare r and s numbers (ieee-p1363), not Node's default DER wrapping.
  const signature = crypto.sign('sha256', Buffer.from(unsigned), { key: keys.privateKey, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${unsigned}.${signature.toString('base64url')}, k=${keys.publicKey}`;
}

// ---------------------------------------------------------------- encryption (RFC 8291, aes128gcm)

// `subscription.keys` holds the phone's public key (p256dh) and a secret only the phone and this Mac know
// (auth). A fresh key pair and salt per message mean no two messages share a key.
function encryptMessage(text, subscription) {
  const phonePublicKey = Buffer.from(subscription.keys.p256dh, 'base64url');
  const authSecret = Buffer.from(subscription.keys.auth, 'base64url');
  const ecdh = crypto.createECDH('prime256v1');
  const serverPublicKey = ecdh.generateKeys();
  const sharedSecret = ecdh.computeSecret(phonePublicKey);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), phonePublicKey, serverPublicKey]);
  const inputKey = Buffer.from(crypto.hkdfSync('sha256', sharedSecret, authSecret, keyInfo, 32));
  const salt = crypto.randomBytes(16);
  const contentKey = Buffer.from(crypto.hkdfSync('sha256', inputKey, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', inputKey, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const cipher = crypto.createCipheriv('aes-128-gcm', contentKey, nonce);
  const plain = Buffer.concat([Buffer.from(text), Buffer.from([2])]); // 2: this is the last (and only) record
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  return Buffer.concat([contentHeader(salt, serverPublicKey), encrypted]);
}

// salt (16) · record size (4) · key length (1) · the server's public key: what the phone needs to decrypt.
function contentHeader(salt, serverPublicKey) {
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(serverPublicKey.length, 20);
  return Buffer.concat([header, serverPublicKey]);
}

// ---------------------------------------------------------------- sending

// message: { title, body, tag, url }. Answers { ok: true }, { gone: true } when the phone dropped the
// subscription (tell it to forget the address), or { ok: false, error }.
async function sendPush(subscription, message, keys, { urgent = false } = {}) {
  const text = fitMessage(message);
  try {
    const response = await fetch(subscription.endpoint, {
      method: 'POST',
      headers: {
        TTL: String(TTL_SECONDS),
        Urgency: urgent ? 'high' : 'normal',
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        Authorization: vapidAuthorization(subscription.endpoint, keys, subscription.subject),
      },
      body: encryptMessage(text, subscription),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (response.status === 404 || response.status === 410) return { gone: true };
    if (!response.ok) return { ok: false, error: `${response.status} ${(await response.text()).slice(0, 200)}` };
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

// The message as JSON, its body shortened until it fits in one record.
function fitMessage(message) {
  let body = String(message.body || '');
  let text = JSON.stringify({ ...message, body });
  while (Buffer.byteLength(text) > MAX_MESSAGE_BYTES && body.length) {
    body = body.slice(0, Math.floor(body.length * 0.8));
    text = JSON.stringify({ ...message, body: `${body}…` });
  }
  return text;
}

// ---------------------------------------------------------------- the phones that asked for notifications

// What the phone's pushManager gives (endpoint and keys), plus the address the phone app was opened at, used as
// the sender's contact (sub). null when something is missing or the address is not https.
function cleanSubscription(subscription, origin) {
  if (!subscription || typeof subscription !== 'object' || !subscription.keys) return null;
  const { endpoint } = subscription;
  const { p256dh, auth } = subscription.keys;
  if (typeof endpoint !== 'string' || !endpoint.startsWith('https://')) return null;
  if (typeof p256dh !== 'string' || typeof auth !== 'string') return null;
  if (typeof origin !== 'string' || !origin.startsWith('https://')) return null;
  return { endpoint, keys: { p256dh, auth }, subject: origin };
}

function loadSubscriptions(file) {
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function saveSubscriptions(file, subscriptions) {
  fs.writeFileSync(file, JSON.stringify(subscriptions, null, 2), { mode: 0o600 });
}

module.exports = { loadOrCreateKeys, encryptMessage, vapidAuthorization, sendPush, cleanSubscription, loadSubscriptions, saveSubscriptions };
