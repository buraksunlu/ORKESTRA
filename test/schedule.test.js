'use strict';
// Timed queue jobs: the clock time and "after the limit resets" picks, and the queue keeping a job's time.
const test = require('node:test');
const assert = require('node:assert');
const Schedule = require('../src/renderer/schedule');

const at = (hours, minutes) => new Date(2026, 11, 3, hours, minutes, 0, 0).getTime();

test('a clock time still ahead today is today; one already past is tomorrow', () => {
  const now = at(14, 30);
  assert.equal(Schedule.atClock('15:00', now), at(15, 0));
  assert.equal(Schedule.atClock('3:05', now), at(3, 5) + 24 * 60 * 60 * 1000);
  assert.equal(Schedule.atClock('14:30', now), at(14, 30) + 24 * 60 * 60 * 1000, 'right now counts as past');
});

test('text that is not a clock time gives null', () => {
  for (const text of ['', '25:00', '12:60', 'soon', '12', null]) assert.equal(Schedule.atClock(text, at(10, 0)), null, String(text));
});

test('after the reset: a minute after the 5-hour window resets, null when unknown or past', () => {
  const now = at(14, 0);
  const resetsAt = at(15, 10) / 1000;
  assert.equal(Schedule.afterReset({ five_hour: { resets_at: resetsAt } }, now), at(15, 11));
  assert.equal(Schedule.afterReset({ five_hour: { resets_at: at(13, 0) / 1000 } }, now), null, 'already reset');
  assert.equal(Schedule.afterReset({ seven_day: { resets_at: resetsAt } }, now), null, 'no 5-hour window');
  assert.equal(Schedule.afterReset(null, now), null);
});

test('queue: a job can be added for later, given a time, or set back to "as soon as its turn comes"', () => {
  const { SessionManager } = require('../src/main/sessions');
  const m = new SessionManager({ claude: '/usr/bin/true', PATH: process.env.PATH, settingsPath: '/dev/null', inboxDir: '/tmp' });
  clearInterval(m.gitTimer);
  clearInterval(m.remoteTimer);
  const s = m._newRecord({ id: 't1', cwd: '/tmp' });
  m.sessions.set('t1', s);
  m.order.push('t1');
  const later = m.enqueue('t1', 'night job', { notBefore: at(3, 0) });
  const plain = m.enqueue('t1', 'plain job');
  assert.equal(s.queue[0].notBefore, at(3, 0));
  assert.equal('notBefore' in s.queue[1], false);
  assert.equal(m.scheduleQueued('t1', plain, at(4, 0)), true);
  assert.equal(s.queue[1].notBefore, at(4, 0));
  assert.equal(m.scheduleQueued('t1', later, null), true);
  assert.equal('notBefore' in s.queue[0], false, 'back to no waiting');
  assert.equal(m.scheduleQueued('t1', 'gone', at(5, 0)), false, 'job no longer in the queue');
  s.queue.unshift({ id: 'r', text: 'continue', notBefore: at(6, 0), kind: 'resume' });
  assert.equal(m.scheduleQueued('t1', 'r', null), false, "the app's own resume job keeps its time");
  assert.equal(s.queue[0].notBefore, at(6, 0));
  clearTimeout(m._pending);
});

test('queue: a job set for later is not sent before its time, unless sent by hand', () => {
  const { SessionManager } = require('../src/main/sessions');
  const m = new SessionManager({ claude: '/usr/bin/true', PATH: process.env.PATH, settingsPath: '/dev/null', inboxDir: '/tmp' });
  clearInterval(m.gitTimer);
  clearInterval(m.remoteTimer);
  const s = m._newRecord({ id: 't2', cwd: '/tmp' });
  s.state = 'done';
  s.pty = { write() {} };
  m.sessions.set('t2', s);
  m.order.push('t2');
  m.enqueue('t2', 'night job', { notBefore: at(3, 0) });
  assert.equal(m.sendQueued('t2', { now: at(2, 59) }).ok, false);
  assert.equal(s.queue.length, 1);
  assert.equal(m.sendQueued('t2', { now: at(3, 0) }).ok, true);
  assert.equal(s.queue.length, 0);
  clearTimeout(m._pending);
});
