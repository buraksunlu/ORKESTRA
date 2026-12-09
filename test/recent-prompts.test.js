'use strict';
// The last prompts a session sent, kept for the queue window's history (sessions.js).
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

test('a session keeps its last five prompts, newest first, and shows them in the snapshot', () => {
  const { m } = managerWith('p1');
  for (let number = 1; number <= 7; number++) m.handleEvent({ session: 'p1', kind: 'prompt', data: { prompt: `  job ${number}  ` } });
  const shown = m.snapshot().sessions[0].recentPrompts;
  assert.deepEqual(shown.map((prompt) => prompt.text), ['job 7', 'job 6', 'job 5', 'job 4', 'job 3']);
  assert.equal(typeof shown[0].at, 'number');
});

test('a prompt event without text adds nothing', () => {
  const { m } = managerWith('p2');
  m.handleEvent({ session: 'p2', kind: 'prompt', data: {} });
  m.handleEvent({ session: 'p2', kind: 'prompt', data: { prompt: '   ' } });
  assert.deepEqual(m.snapshot().sessions[0].recentPrompts, []);
});

test('messages Claude Code hands in for the user (a background task finished) are not kept as prompts', () => {
  const { m } = managerWith('p3');
  m.handleEvent({ session: 'p3', kind: 'prompt', data: { prompt: 'fix the search box' } });
  m.handleEvent({ session: 'p3', kind: 'prompt', data: { prompt: '<task-notification>\n<task-id>b1</task-id>\n</task-notification>' } });
  m.handleEvent({ session: 'p3', kind: 'prompt', data: { prompt: '<system-reminder>a note</system-reminder>' } });
  m.handleEvent({ session: 'p3', kind: 'prompt', data: { prompt: '<div> centre this </div>' } });
  assert.deepEqual(m.snapshot().sessions[0].recentPrompts.map((prompt) => prompt.text), ['<div> centre this </div>', 'fix the search box']);
});
