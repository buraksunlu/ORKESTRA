'use strict';
// Esc while Claude works: Claude Code stops the turn without a Stop hook, so Orkestra reads the conversation
// record to see it, and the session must come back from busy (or /compact and /clear wait forever).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { interruptedSince } = require('../src/main/history');
const { transition } = require('../src/main/states');

function transcriptWith(entries) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ork-interrupt-'));
  const file = path.join(dir, 'conversation.jsonl');
  fs.writeFileSync(file, entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
  return file;
}

function userText(text, time) {
  return { type: 'user', timestamp: new Date(time).toISOString(), message: { role: 'user', content: [{ type: 'text', text }] } };
}

function managerWith(id) {
  const { SessionManager } = require('../src/main/sessions');
  const m = new SessionManager({ claude: '/usr/bin/true', PATH: process.env.PATH, settingsPath: '/dev/null', inboxDir: '/tmp' });
  clearInterval(m.gitTimer);
  clearInterval(m.remoteTimer);
  const s = m._newRecord({ id, cwd: '/tmp' });
  m.sessions.set(id, s);
  m.order.push(id);
  return { m, s };
}

test('an interrupt written after Esc was pressed is found', () => {
  const pressedAt = Date.parse('2026-12-04T10:00:00Z');
  const file = transcriptWith([userText('fix the bug', pressedAt - 60000), userText('[Request interrupted by user]', pressedAt + 300)]);
  assert.equal(interruptedSince(file, pressedAt), true);
});

test('an interrupt during a tool call is found too', () => {
  const pressedAt = Date.parse('2026-12-04T10:00:00Z');
  const file = transcriptWith([userText('[Request interrupted by user for tool use]', pressedAt + 300)]);
  assert.equal(interruptedSince(file, pressedAt), true);
});

test('an older interrupt does not count for a new Esc', () => {
  const pressedAt = Date.parse('2026-12-04T10:00:00Z');
  const file = transcriptWith([userText('[Request interrupted by user]', pressedAt - 60000), userText('go on', pressedAt - 30000)]);
  assert.equal(interruptedSince(file, pressedAt), false);
});

test('a missing record is not an interrupt', () => {
  assert.equal(interruptedSince('/no/such/file.jsonl', Date.now()), false);
});

test('the interrupt event brings a working session back to idle and leaves others alone', () => {
  assert.equal(transition({ state: 'running' }, { type: 'interrupt' }).state, 'idle');
  assert.equal(transition({ state: 'done' }, { type: 'interrupt' }), null);
  assert.equal(transition({ state: 'ask' }, { type: 'interrupt' }), null);
});

test('Esc on a working session: once the record shows the interrupt, a /compact is sent at once', () => {
  const { m, s } = managerWith('esc1');
  const written = [];
  s.alive = true;
  s.pty = { write: (d) => written.push(d) };
  m._typeAsPrompt(s, 'fix the bug', Date.now());
  assert.equal(s.state, 'running');

  const pressedAt = Date.now();
  s.transcriptPath = transcriptWith([userText('[Request interrupted by user]', pressedAt + 100)]);
  m._checkInterrupt(s, pressedAt);
  assert.equal(s.state, 'idle');

  const r = m.sendOrQueue('esc1', '/compact', { urgent: true });
  assert.equal(r.sent, true);
});

test('Esc that interrupted nothing (no marker in the record) keeps the session working', () => {
  const { m, s } = managerWith('esc2');
  s.alive = true;
  s.pty = { write() {} };
  m._typeAsPrompt(s, 'fix the bug', Date.now());
  s.transcriptPath = transcriptWith([userText('fix the bug', Date.now() - 1000)]);
  m._checkInterrupt(s, Date.now());
  assert.equal(s.state, 'running');
});
