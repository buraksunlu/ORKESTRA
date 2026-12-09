'use strict';
// The phone server's locks: nothing but the app's files without the token, pairing sets the cookie, only allowed
// calls run, other sites cannot post, files outside the static folders stay out of reach, and the event
// stream sends the session list.
const test = require('node:test');
const assert = require('node:assert');
const { CHECKS_FILE_MODES } = require('./helpers/fakeProgram');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { createPhoneServer, loadOrCreateToken, COOKIE_NAME } = require('../src/main/phoneServer');

const TOKEN = 'a'.repeat(43);

async function startServer() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-phone-'));
  fs.writeFileSync(path.join(folder, 'index.html'), '<p>phone</p>');
  fs.writeFileSync(path.join(os.tmpdir(), 'orkestra-phone-secret.txt'), 'secret');
  const ran = [];
  const calls = {
    echo: (...args) => {
      ran.push(args);
      return args;
    },
    installAppUpdate: () => ran.push('install'),
  };
  const server = createPhoneServer({
    token: TOKEN,
    calls,
    allowedCalls: new Set(['echo']),
    staticFolders: { '/': folder },
    snapshot: () => ({ sessions: [{ id: 's1' }] }),
  });
  const port = await server.listen(0);
  return { server, base: `http://127.0.0.1:${port}`, ran };
}

const withToken = { Authorization: `Bearer ${TOKEN}` };

function rawStatus(base, rawPath) {
  return new Promise((resolve, reject) => {
    http.get(`${base}/`, { path: rawPath }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject);
  });
}

test('the app page is served without the token, data is not', async () => {
  const { server, base } = await startServer();
  assert.equal(await (await fetch(`${base}/`)).text(), '<p>phone</p>');
  assert.equal((await fetch(`${base}/events`)).status, 401);
  assert.equal((await fetch(`${base}/call/echo`, { method: 'POST', body: '[]' })).status, 401);
  await server.close();
});

test('pairing with the right token sets the cookie and leaves the address bar', async () => {
  const { server, base } = await startServer();
  const wrong = await fetch(`${base}/pair?token=nope`, { redirect: 'manual' });
  assert.equal(wrong.status, 401);
  const right = await fetch(`${base}/pair?token=${TOKEN}`, { redirect: 'manual' });
  assert.equal(right.status, 302);
  assert.equal(right.headers.get('location'), '/');
  assert.match(right.headers.get('set-cookie'), new RegExp(`^${COOKIE_NAME}=${TOKEN};.*HttpOnly; SameSite=Strict`));
  const cookie = `${COOKIE_NAME}=${TOKEN}`;
  const call = await fetch(`${base}/call/echo`, { method: 'POST', headers: { Cookie: cookie }, body: '[1]' });
  assert.deepEqual(await call.json(), { result: [1] });
  await server.close();
});

test('only allowed calls run, with their arguments', async () => {
  const { server, base, ran } = await startServer();
  const allowed = await fetch(`${base}/call/echo`, { method: 'POST', headers: withToken, body: JSON.stringify(['s1', 'hi']) });
  assert.deepEqual(await allowed.json(), { result: ['s1', 'hi'] });
  const refused = await fetch(`${base}/call/installAppUpdate`, { method: 'POST', headers: withToken, body: '[]' });
  assert.equal(refused.status, 404);
  assert.deepEqual(ran, [['s1', 'hi']]);
  await server.close();
});

test('a post from another site is refused', async () => {
  const { server, base, ran } = await startServer();
  const headers = { ...withToken, Origin: 'https://evil.example' };
  const response = await fetch(`${base}/call/echo`, { method: 'POST', headers, body: '[]' });
  assert.equal(response.status, 403);
  assert.deepEqual(ran, []);
  await server.close();
});

test('a path that climbs out of the static folder is not served', async () => {
  const { server, base } = await startServer();
  // fetch would tidy the path before sending it; a raw request sends it as written, as an attacker would.
  for (const sneaky of ['/../orkestra-phone-secret.txt', '/%2e%2e/orkestra-phone-secret.txt', '/..%2forkestra-phone-secret.txt']) {
    assert.equal(await rawStatus(base, sneaky), 404, sneaky);
  }
  await server.close();
});

test('the event stream starts with the session list and carries broadcasts', async () => {
  const { server, base } = await startServer();
  const response = await fetch(`${base}/events`, { headers: withToken });
  const reader = response.body.getReader();
  const first = new TextDecoder().decode((await reader.read()).value);
  assert.equal(first, 'event: state\ndata: {"sessions":[{"id":"s1"}]}\n\n');
  server.broadcast('state', { sessions: [] });
  const second = new TextDecoder().decode((await reader.read()).value);
  assert.equal(second, 'event: state\ndata: {"sessions":[]}\n\n');
  await reader.cancel();
  await server.close();
});

test("a notice goes only to a following server, and says whether one listened", async () => {
  const { server, base } = await startServer();
  assert.equal(server.tellFollowers('notice', { message: { title: 'x' } }), false);
  const phone = (await fetch(`${base}/events`, { headers: withToken })).body.getReader();
  await phone.read();
  assert.equal(server.tellFollowers('notice', { message: { title: 'x' } }), false); // a phone is no follower
  const follower = (await fetch(`${base}/events`, { headers: { ...withToken, 'X-Orkestra-Follower': 'server' } })).body.getReader();
  await follower.read();
  assert.equal(server.tellFollowers('notice', { message: { title: 'Done' } }), true);
  assert.equal(new TextDecoder().decode((await follower.read()).value), 'event: notice\ndata: {"message":{"title":"Done"}}\n\n');
  await phone.cancel();
  await follower.cancel();
  await server.close();
});

test("a following server's address is known while it follows, and only an https one", async () => {
  const { server, base } = await startServer();
  assert.equal(server.serverUrl(), null);
  const odd = (await fetch(`${base}/events`, { headers: { ...withToken, 'X-Orkestra-Server': 'javascript:alert(1)' } })).body.getReader();
  await odd.read();
  assert.equal(server.serverUrl(), null);
  const follower = (await fetch(`${base}/events`, { headers: { ...withToken, 'X-Orkestra-Server': 'https://vps.example.ts.net' } })).body.getReader();
  await follower.read();
  assert.equal(server.serverUrl(), 'https://vps.example.ts.net');
  await follower.cancel();
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(server.serverUrl(), null);
  await odd.cancel();
  await server.close();
});

test('the token is made once and kept', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-token-')), 'phone-token');
  const first = loadOrCreateToken(file);
  assert.ok(first.length >= 32);
  assert.equal(loadOrCreateToken(file), first);
  if (CHECKS_FILE_MODES) assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});
