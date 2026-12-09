'use strict';
// ↻ restart: Claude closes and opens again on the same conversation, but never in the middle of a turn.
const test = require('node:test');
const assert = require('node:assert');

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

test('a finished session is closed and marked to open again', () => {
  const { m, s } = managerWith('r1');
  let killed = false;
  s.pty = { kill: () => (killed = true) };
  s.state = 'done';
  const result = m.relaunch('r1');
  assert.deepStrictEqual(result, { ok: true });
  assert.equal(killed, true);
  assert.ok(['resume', 'new'].includes(s.respawn));
});

test('a session where Claude is working or asking is left alone', () => {
  for (const state of ['running', 'ask']) {
    const { m, s } = managerWith(`r-${state}`);
    let killed = false;
    s.pty = { kill: () => (killed = true) };
    s.state = state;
    const result = m.relaunch(s.id);
    assert.equal(result.ok, false);
    assert.ok(result.reason);
    assert.equal(killed, false);
    assert.equal(s.respawn, undefined);
  }
});

test('an unknown session is refused', () => {
  const { m } = managerWith('r2');
  assert.equal(m.relaunch('nope').ok, false);
});
