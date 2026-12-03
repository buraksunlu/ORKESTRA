'use strict';
// /clear sent by Orkestra (the 🧹 buttons, a queued job's "before" step): the session must come back from busy.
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

test('a /clear typed by Orkestra settles once Claude reports the new conversation (no Stop comes)', () => {
  const { m, s } = managerWith('t2');
  s.alive = true;
  s.pty = { write() {} };
  m._typeAsPrompt(s, '/clear', Date.now());
  assert.equal(s.state, 'running');
  m.handleEvent({ session: 't2', kind: 'start', data: { source: 'clear', transcript_path: '/records/new.jsonl' } });
  assert.notEqual(s.state, 'running');
});
