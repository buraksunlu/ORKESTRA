'use strict';
// When a session's conversation is saved to the second brain in the background: before compacting, when the
// session leaves a conversation or ends, and after a long enough stretch of work (sessions.js events, brainExport.js rule).
const test = require('node:test');
const assert = require('node:assert');
const { saveIsDue } = require('../src/main/brainExport');

function managerWith(id) {
  const { SessionManager } = require('../src/main/sessions');
  const m = new SessionManager({ claude: '/usr/bin/true', PATH: process.env.PATH, settingsPath: '/dev/null', inboxDir: '/tmp' });
  clearInterval(m.gitTimer);
  clearInterval(m.remoteTimer);
  const s = m._newRecord({ id, cwd: '/tmp' });
  m.sessions.set(id, s);
  m.order.push(id);
  const saves = [];
  m.on('brainSave', (session, reason, file) => saves.push({ reason, file, prompts: session.brainWork && session.brainWork.prompts }));
  return { m, s, saves };
}

test('a stretch of work is due for a save after 15 messages, or once its oldest message is 45 minutes old', () => {
  const now = Date.now();
  assert.equal(saveIsDue(null, now), false);
  assert.equal(saveIsDue({ prompts: 14, since: now - 60000 }, now), false);
  assert.equal(saveIsDue({ prompts: 15, since: now - 60000 }, now), true);
  assert.equal(saveIsDue({ prompts: 1, since: now - 45 * 60000 }, now), true);
  assert.equal(saveIsDue({ prompts: 0, since: now - 90 * 60000 }, now), false);
});

test('typed messages are counted; a finished turn and a compaction each ask for a save of the conversation', () => {
  const { m, s, saves } = managerWith('t1');
  const file = '/records/one.jsonl';
  m.handleEvent({ session: 't1', kind: 'prompt', data: { transcript_path: file } });
  m.handleEvent({ session: 't1', kind: 'prompt', data: { transcript_path: file } });
  assert.equal(s.brainWork.prompts, 2);
  m.handleEvent({ session: 't1', kind: 'stop', data: { transcript_path: file } });
  m.handleEvent({ session: 't1', kind: 'precompact', data: { transcript_path: file, trigger: 'auto' } });
  assert.deepEqual(saves.map((save) => [save.reason, save.file]), [['done', file], ['compact', file]]);
});

test('leaving a conversation (/clear) saves the one left and counts the new one from zero', () => {
  const { m, s, saves } = managerWith('t1');
  m.handleEvent({ session: 't1', kind: 'prompt', data: { transcript_path: '/records/old.jsonl' } });
  m.handleEvent({ session: 't1', kind: 'start', data: { transcript_path: '/records/new.jsonl', source: 'clear' } });
  assert.deepEqual(saves, [{ reason: 'leave', file: '/records/old.jsonl', prompts: 1 }]);
  assert.equal(s.brainWork, null);
  assert.equal(s.transcriptPath, '/records/new.jsonl');
});

test('leaving a conversation with nothing new since its last save says so instead of saving', () => {
  const { m, saves } = managerWith('t1');
  const upToDate = [];
  m.on('brainUpToDate', (session) => upToDate.push(session.id));
  m.handleEvent({ session: 't1', kind: 'start', data: { transcript_path: '/records/old.jsonl', source: 'resume' } });
  m.handleEvent({ session: 't1', kind: 'start', data: { transcript_path: '/records/new.jsonl', source: 'clear' } });
  assert.deepEqual(saves, []);
  assert.deepEqual(upToDate, ['t1']);
});

test('closing a session saves the work it has not saved yet, once', () => {
  const { m, saves } = managerWith('t1');
  m.handleEvent({ session: 't1', kind: 'prompt', data: { transcript_path: '/records/a.jsonl' } });
  m.remove('t1');
  assert.deepEqual(saves, [{ reason: 'end', file: '/records/a.jsonl', prompts: 1 }]);
});

test('closing a session with nothing new, or while the app quits, saves nothing', () => {
  const idle = managerWith('t1');
  idle.m.handleEvent({ session: 't1', kind: 'start', data: { transcript_path: '/records/a.jsonl', source: 'startup' } });
  idle.m.remove('t1');
  assert.deepEqual(idle.saves, []);

  const quitting = managerWith('t2');
  quitting.m.handleEvent({ session: 't2', kind: 'prompt', data: { transcript_path: '/records/b.jsonl' } });
  quitting.m.quitting = true;
  quitting.m.remove('t2');
  assert.deepEqual(quitting.saves, []);
});
