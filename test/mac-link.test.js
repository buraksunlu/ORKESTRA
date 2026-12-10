'use strict';
// The server's link to the Mac (src/server/macLink.js), against a stand-in Mac: its session list arrives, calls for
// its sessions reach it with its own ids, and its sessions are marked offline once it is gone.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createMacLink, routeSessionCalls, macProjectCalls, transcribeOnMac, urlFromStatus, parseEvent, readMacSettings, newestLimits } = require('../src/server/macLink');

const TOKEN = 'mac-token';

// A Mac phone server in miniature: /events sends one list, /call/<name> answers from `answers`, else the same.
function standInMac(answers = {}) {
  const received = [];
  const streams = new Set();
  const followers = [];
  const servers = [];
  const server = http.createServer((request, response) => {
    if (request.headers.authorization !== `Bearer ${TOKEN}`) return response.writeHead(401).end();
    if (request.url === '/events') {
      followers.push(request.headers['x-orkestra-follower']);
      servers.push(request.headers['x-orkestra-server']);
      response.writeHead(200, { 'Content-Type': 'text/event-stream' });
      response.write(`event: state\ndata: ${JSON.stringify({ sessions: [{ id: 'a1', name: 'Backend', state: 'ask' }], limits: { five: 42 }, projectsFolder: '~/Projects', prefs: { theme: 'neon', keepAwake: true } })}\n\n`);
      streams.add(response);
      return;
    }
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const name = request.url.slice('/call/'.length);
      received.push({ name, args: JSON.parse(body) });
      const result = name in answers ? answers[name] : 'from the mac';
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ result }));
    });
  });
  return {
    received,
    followers,
    servers,
    sendState: (state) => {
      for (const stream of streams) stream.write(`event: state\ndata: ${JSON.stringify(state)}\n\n`);
    },
    tell: (data) => {
      for (const stream of streams) stream.write(`event: notice\ndata: ${JSON.stringify(data)}\n\n`);
    },
    listen: () => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`))),
    close: () => {
      for (const stream of streams) stream.destroy();
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

function waitFor(check, limitMs = 3000) {
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      if (check()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - startedAt > limitMs) {
        clearInterval(timer);
        reject(new Error('timed out'));
      }
    }, 20);
  });
}

test('an event block is read; a keep-alive is nothing', () => {
  assert.deepEqual(parseEvent('event: state\ndata: {"a":1}'), { name: 'state', data: '{"a":1}' });
  assert.equal(parseEvent(': keep-alive'), null);
});

test('mac.json is read, and a broken one means no Mac', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mac-link-'));
  assert.equal(readMacSettings(dir), null);
  fs.writeFileSync(path.join(dir, 'mac.json'), '{"url":"https://mac.example/","token":"t"}');
  assert.deepEqual(readMacSettings(dir), { url: 'https://mac.example', token: 't' });
  fs.writeFileSync(path.join(dir, 'mac.json'), '{"url":5}');
  assert.equal(readMacSettings(dir), null);
});

test("the Mac's sessions arrive, its calls reach it, and it goes offline when it closes", async () => {
  const mac = standInMac();
  const url = await mac.listen();
  let changes = 0;
  const notices = [];
  const link = createMacLink({ url, token: TOKEN }, () => changes++, (notice) => notices.push(notice));
  try {
    await waitFor(() => link.status().connected);
    assert.deepEqual(link.sessions(), [{ id: 'mac:a1', name: 'Backend', state: 'ask', place: 'mac', offline: false }]);
    assert.deepEqual(link.limits(), { five: 42 });
    assert.deepEqual(link.prefs(), { theme: 'neon', keepAwake: true }); // the Mac's theme, for the phone to wear
    assert.deepEqual(mac.followers, ['server']); // so the Mac leaves its notices to the server

    mac.tell({ message: { title: 'Backend', body: 'Done.', tag: 'a1', url: '/#/s/a1' }, options: { urgent: true } });
    await waitFor(() => notices.length === 1);
    assert.deepEqual(notices[0], { message: { title: 'Backend', body: 'Done.', tag: 'mac:a1', url: '/#/s/mac%3Aa1' }, options: { urgent: true } });

    const own = { chat: (id) => `own chat of ${id}`, sendOrQueue: () => 'own', answerPermission: () => 'own' };
    const calls = routeSessionCalls(own, link);
    assert.equal(calls.chat('s7', 80), 'own chat of s7');
    assert.equal(await calls.answerPermission('mac:a1', true), 'from the mac');
    assert.deepEqual(mac.received, [{ name: 'answerPermission', args: ['a1', true] }]);

    await mac.close();
    await waitFor(() => !link.status().connected);
    assert.equal(link.sessions()[0].offline, true);
    // "Mac" reads "Bilgisayar" when the tests run on Windows (shared/keys.js windowsWords).
    await assert.rejects(calls.chat('mac:a1'), /Mac|Bilgisayar/);
    assert.ok(changes >= 2);
  } finally {
    link.stop();
  }
});

test('the link says it follows only while the server has phones to notify, and says so again when that changes', async () => {
  const mac = standInMac();
  const url = await mac.listen();
  let hasPhones = false;
  const link = createMacLink({ url, token: TOKEN }, () => {}, () => {}, () => hasPhones);
  try {
    await waitFor(() => link.status().connected);
    assert.deepEqual(mac.followers, [undefined]); // no phones here: the Mac keeps sending its own
    hasPhones = true;
    link.refresh();
    await waitFor(() => mac.followers.length === 2);
    assert.equal(mac.followers[1], 'server');
    assert.equal(link.status().connected, true);
  } finally {
    link.stop();
    await mac.close();
  }
});

test("the Mac's projects are listed, and one opened there is given back once its session is in the list", async () => {
  const mac = standInMac({ projects: [{ name: 'Weekboard' }], openProject: { ok: true, id: 'a2' } });
  const url = await mac.listen();
  const link = createMacLink({ url, token: TOKEN }, () => {});
  try {
    await waitFor(() => link.status().connected);
    assert.equal(link.status().projectsFolder, '~/Projects');
    const calls = macProjectCalls(link);
    assert.deepEqual(await calls.macProjects(), [{ name: 'Weekboard' }]);
    // The Mac's new list comes a little after its answer, as it may over the network.
    setTimeout(() => mac.sendState({ sessions: [{ id: 'a1', name: 'Backend' }, { id: 'a2', name: 'Weekboard' }] }), 200);
    assert.deepEqual(await calls.macOpenProject('Weekboard'), { ok: true, id: 'mac:a2' });
    assert.ok(link.sessions().some((s) => s.id === 'mac:a2'));
    assert.deepEqual(mac.received.at(-1), { name: 'openProject', args: ['Weekboard'] });
  } finally {
    link.stop();
    await mac.close();
  }
});

test("a fork of a Mac session is given back in this server's naming once it is in the list", async () => {
  const mac = standInMac({ forkPrompt: { ok: true, id: 'a3' } });
  const url = await mac.listen();
  const link = createMacLink({ url, token: TOKEN }, () => {});
  try {
    await waitFor(() => link.status().connected);
    const calls = routeSessionCalls({ forkPrompt: () => 'own' }, link);
    setTimeout(() => mac.sendState({ sessions: [{ id: 'a1', name: 'Backend' }, { id: 'a3', name: 'Backend ⑂' }] }), 200);
    assert.deepEqual(await calls.forkPrompt('mac:a1', 'try again'), { ok: true, id: 'mac:a3' });
    assert.deepEqual(mac.received.at(-1), { name: 'forkPrompt', args: ['a1', 'try again'] });
  } finally {
    link.stop();
    await mac.close();
  }
});

test('the server says its address to the Mac', async () => {
  const mac = standInMac();
  const url = await mac.listen();
  const link = createMacLink({ url, token: TOKEN, serverUrl: 'https://vps.example.ts.net' }, () => {});
  try {
    await waitFor(() => link.status().connected);
    assert.deepEqual(mac.servers, ['https://vps.example.ts.net']);
  } finally {
    link.stop();
    await mac.close();
  }
});

test("a voice message is written out on the Mac while it is there, else on the server", async () => {
  const mac = standInMac({ transcribe: { ok: true, text: 'from the mac' } });
  const url = await mac.listen();
  const link = createMacLink({ url, token: TOKEN }, () => {});
  const calls = transcribeOnMac({ transcribe: async () => ({ ok: true, text: 'from the server' }) }, link);
  try {
    assert.deepEqual(await calls.transcribe('QUJD', 'audio/mp4'), { ok: true, text: 'from the server' }); // not linked yet
    await waitFor(() => link.status().connected);
    assert.deepEqual(await calls.transcribe('QUJD', 'audio/mp4'), { ok: true, text: 'from the mac' });
    assert.deepEqual(mac.received.at(-1), { name: 'transcribe', args: ['QUJD', 'audio/mp4'] });
    await mac.close();
    await waitFor(() => !link.status().connected);
    assert.deepEqual(await calls.transcribe('QUJD', 'audio/mp4'), { ok: true, text: 'from the server' });
  } finally {
    link.stop();
  }
});

test("the server's own address is read from Tailscale's status", () => {
  assert.equal(urlFromStatus('{"Self":{"DNSName":"vps.tail1.ts.net."}}'), 'https://vps.tail1.ts.net');
  assert.equal(urlFromStatus('{"Self":{}}'), null);
  assert.equal(urlFromStatus('not json'), null);
});

test('the newer limits win: the ones whose windows reset later', () => {
  const stale = { five_hour: { used_percentage: 49, resets_at: 100 }, seven_day: { used_percentage: 97, resets_at: 500 } };
  const fresh = { five_hour: { used_percentage: 28, resets_at: 900 }, seven_day: { used_percentage: 3, resets_at: 1200 } };
  assert.deepEqual(newestLimits(stale, fresh), fresh);
  assert.deepEqual(newestLimits(fresh, stale), fresh);
  assert.equal(newestLimits(null, stale), stale);
  assert.equal(newestLimits(stale, null), stale);
  assert.equal(newestLimits(null, null), null);
});

// 10 Dec: the server still said 87 % for a 5-hour window that had ended, the Mac 8 % for the new one; both had the
// same weekly window. Each window is compared on its own: the newer 5-hour window wins, and in the same weekly
// window the higher number wins, as usage only grows within a window.
test('the server and the Mac are compared window by window', () => {
  const server = { five_hour: { used_percentage: 87, resets_at: 1000 }, seven_day: { used_percentage: 61, resets_at: 9000 } };
  const mac = { five_hour: { used_percentage: 8, resets_at: 19000 }, seven_day: { used_percentage: 63, resets_at: 9000 } };
  const shown = { five_hour: mac.five_hour, seven_day: mac.seven_day };
  assert.deepEqual(newestLimits(server, mac), shown);
  assert.deepEqual(newestLimits(mac, server), shown);
  // A window only one side knows is kept.
  assert.deepEqual(newestLimits({ five_hour: mac.five_hour }, { seven_day: server.seven_day }), { five_hour: mac.five_hour, seven_day: server.seven_day });
});
