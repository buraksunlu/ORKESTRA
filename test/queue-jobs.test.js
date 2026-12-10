'use strict';
// Queue jobs: timing (clock time, after the limit resets), per-job settings, drag and drop, and the steps a
// configured job runs before its text.
const test = require('node:test');
const assert = require('node:assert');
const { UNPLUGGED } = require('./helpers/fakeProgram');
const Schedule = require('../src/renderer/schedule');

const at = (hours, minutes) => new Date(2026, 11, 3, hours, minutes, 0, 0).getTime();

test('a clock time still ahead today is today; one already past is tomorrow', () => {
  const now = at(14, 30);
  assert.equal(Schedule.atClock('15:00', now), at(15, 0));
  assert.equal(Schedule.atClock('3:05', now), at(3, 5) + 24 * 60 * 60 * 1000);
  assert.equal(Schedule.atClock('14:30', now), at(14, 30) + 24 * 60 * 60 * 1000, 'right now counts as past');
});

test('a day and a clock time: that day at that time; empty day: the next time; past or broken: null', () => {
  const now = at(14, 30);
  assert.equal(Schedule.atDayClock('2026-12-05', '09:15', now), new Date(2026, 11, 5, 9, 15).getTime());
  assert.equal(Schedule.atDayClock('', '15:00', now), at(15, 0));
  assert.equal(Schedule.atDayClock('2026-12-03', '14:00', now), null, 'earlier today');
  assert.equal(Schedule.atDayClock('2026-12-02', '18:00', now), null, 'yesterday');
  assert.equal(Schedule.atDayClock('soon', '15:00', now), null);
  assert.equal(Schedule.dayOf(new Date(2026, 0, 7, 23, 50).getTime()), '2026-01-07');
  assert.equal(Schedule.daysAhead(at(23, 0), now), 0);
  assert.equal(Schedule.daysAhead(new Date(2026, 11, 4, 0, 5).getTime(), now), 1);
  assert.equal(Schedule.daysAhead(new Date(2026, 11, 10, 9, 0).getTime(), now), 7);
});

test('timed jobs go in time order, each with the in-turn jobs written after it', () => {
  const { orderQueue } = require('../src/main/sessions');
  const names = (queue) => queue.map((item) => item.text);
  const queue = [
    { text: 'first, untimed' },
    { text: 'friday', notBefore: 500 },
    { text: 'after friday' },
    { text: 'tomorrow', notBefore: 200 },
    { text: 'after tomorrow' },
    { text: 'also tomorrow', notBefore: 200 },
  ];
  assert.deepEqual(names(orderQueue(queue)), ['first, untimed', 'tomorrow', 'after tomorrow', 'also tomorrow', 'friday', 'after friday']);
  const resumeFirst = [{ text: 'continue', kind: 'resume', notBefore: 900 }, { text: 'behind it' }, { text: 'early', notBefore: 100 }];
  assert.deepEqual(names(orderQueue(resumeFirst)), ['continue', 'behind it', 'early'], "the app's own job stays first");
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

test('queue: a job can be added for later, given a time, or set back to "as soon as its turn comes"', () => {
  const { m, s } = managerWith('t1');
  const later = m.enqueue('t1', 'night job', { notBefore: at(3, 0) });
  const plain = m.enqueue('t1', 'plain job');
  assert.equal(s.queue[0].notBefore, at(3, 0));
  assert.equal('notBefore' in s.queue[1], false);
  assert.equal(m.configureQueued('t1', plain, { notBefore: at(4, 0) }), true);
  assert.equal(s.queue[1].notBefore, at(4, 0));
  assert.equal(m.configureQueued('t1', later, { notBefore: null }), true);
  assert.equal('notBefore' in s.queue[0], false, 'back to no waiting');
  assert.equal(m.configureQueued('t1', 'gone', { notBefore: at(5, 0) }), false, 'job no longer in the queue');
  s.queue.unshift({ id: 'r', text: 'continue', notBefore: at(6, 0), kind: 'resume' });
  assert.equal(m.configureQueued('t1', 'r', {}), false, "the app's own resume job keeps its time");
  assert.equal(s.queue[0].notBefore, at(6, 0));
  clearTimeout(m._pending);
});

test('queue: a job keeps only the settings chosen; an unknown "before" command is dropped', () => {
  const { m, s } = managerWith('t3');
  const job = m.enqueue('t3', 'job');
  m.configureQueued('t3', job, { model: 'opus', effort: 'high', before: 'compact', pauseAfter: true });
  assert.deepEqual(s.queue[0], { id: job, text: 'job', model: 'opus', effort: 'high', before: 'compact', pauseAfter: true });
  m.configureQueued('t3', job, { before: 'rm -rf' });
  assert.deepEqual(s.queue[0], { id: job, text: 'job' });
  clearTimeout(m._pending);
});

test('queue: drag and drop moves a job to a new place and the others close up', () => {
  const { m, s } = managerWith('t4');
  const [a, b, c] = ['a', 'b', 'c'].map((text) => m.enqueue('t4', text));
  m.moveQueuedTo('t4', a, 2);
  assert.deepEqual(s.queue.map((q) => q.text), ['b', 'c', 'a']);
  m.moveQueuedTo('t4', a, 0);
  assert.deepEqual(s.queue.map((q) => q.text), ['a', 'b', 'c']);
  m.moveQueuedTo('t4', c, 99);
  assert.deepEqual(s.queue.map((q) => q.text), ['a', 'b', 'c'], 'past the end means last');
  m.moveQueuedTo('t4', 'gone', 0);
  assert.deepEqual(s.queue.map((q) => q.id), [a, b, c]);
  clearTimeout(m._pending);
});

test('queue: a configured job switches the model, then runs /clear, then goes out and pauses the queue', async () => {
  const { m, s } = managerWith('t5');
  const typed = [];
  let killed = 0;
  s.pty = { write: (data) => typed.push(data), kill: () => (killed += 1) };
  s.state = 'done';
  const job = m.enqueue('t5', 'the job');
  m.enqueue('t5', 'the next job');
  m.configureQueued('t5', job, { model: 'opus', before: 'clear', pauseAfter: true });

  const first = m.sendQueued('t5', { now: at(10, 0) });
  assert.equal(first.step, 'model');
  assert.equal(s.model, 'opus');
  assert.equal(killed, 1, 'restarted with the new model');

  s.spawnedAt = at(10, 0);
  s.state = 'idle';
  assert.equal(m.sendQueued('t5', { now: at(10, 0) + 1000 }).ok, false, 'waits while Claude starts again');
  const second = m.sendQueued('t5', { now: at(10, 0) + 6000 });
  assert.equal(second.step, 'before');
  assert.equal(typed[0], '/clear');

  s.state = 'done';
  const third = m.sendQueued('t5', { now: at(10, 1) });
  assert.equal(third.item.id, job);
  assert.equal(s.queuePaused, true, 'paused after the job');
  assert.deepEqual(s.queue.map((q) => q.text), ['the next job']);
  await new Promise((resolve) => setTimeout(resolve, 250)); // let the Enter presses go out
  clearTimeout(m._pending);
});

test('queue: a job asking for the model the session already has does not restart it', () => {
  const { m, s } = managerWith('t6');
  s.pty = { write() {}, kill: () => assert.fail('no restart expected') };
  s.state = 'done';
  s.model = 'sonnet';
  const job = m.enqueue('t6', 'job');
  m.configureQueued('t6', job, { model: 'sonnet' });
  assert.equal(m.sendQueued('t6', { now: at(9, 0) }).item.id, job);
  clearTimeout(m._pending);
});

test('queue: a job set for later is not sent before its time', () => {
  const { m, s } = managerWith('t2');
  s.state = 'done';
  s.pty = { write() {} };
  m.enqueue('t2', 'night job', { notBefore: at(3, 0) });
  assert.equal(m.sendQueued('t2', { now: at(2, 59) }).ok, false);
  assert.equal(s.queue.length, 1);
  assert.equal(m.sendQueued('t2', { now: at(3, 0) }).ok, true);
  assert.equal(s.queue.length, 0);
  clearTimeout(m._pending);
});

test("queue: jobs wait while the project's disk is unplugged, and stay in the queue", () => {
  const { m, s } = managerWith('t9');
  s.cwd = UNPLUGGED.folder;
  s.pty = { write() {} };
  s.state = 'idle';
  m.enqueue('t9', 'morning job');
  const result = m.sendQueued('t9', { force: true });
  assert.equal(result.ok, false);
  assert.ok(result.reason.includes(UNPLUGGED.disk), result.reason);
  assert.deepEqual(s.queue.map((q) => q.text), ['morning job']);
  s.pty = null;
  clearTimeout(m._pending);
});

test('the weekly reset is said as a weekday and a clock time, with the days and hours left', () => {
  global.I18n = { locale: () => 'tr-TR' };
  global.translate = (text, values = {}) => text.replace(/\{(\w+)\}/g, (match, key) => values[key]);
  try {
    const now = new Date(2026, 11, 8, 15, 0).getTime(); // a Tuesday
    assert.equal(Schedule.resetDayText(new Date(2026, 11, 8, 18, 0).getTime(), now), 'bugün 18:00');
    assert.equal(Schedule.resetDayText(new Date(2026, 11, 9, 9, 30).getTime(), now), 'yarın 09:30');
    assert.equal(Schedule.resetDayText(new Date(2026, 11, 11, 14, 0).getTime(), now), 'Cum 14:00');
    assert.equal(Schedule.daysHoursLeft(new Date(2026, 11, 11, 19, 0).getTime(), now), '3g 4sa');
  } finally {
    delete global.I18n;
    delete global.translate;
  }
});

// A conversation record Claude Code has written, as the fork tests need one.
function recordFile() {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'podium-fork-')), 'conversation.jsonl');
  fs.writeFileSync(file, '{}\n');
  return file;
}

test('queue: fork starts a copy of the conversation that runs the job now, and the job leaves this queue', () => {
  const { m, s } = managerWith('t8');
  const spawned = [];
  m._spawn = (session, mode) => spawned.push({ id: session.id, mode, forkOf: session.forkOf, cwd: session.cwd });
  s.claudeId = 'conversation-1';
  s.transcriptPath = recordFile();
  s.name = 'Alpha';
  s.model = 'opus';
  const long = m.enqueue('t8', 'long refactor');
  const quick = m.enqueue('t8', 'fix the typo in README');

  const result = m.forkQueued('t8', quick);
  assert.equal(result.ok, true);
  assert.deepEqual(s.queue.map((q) => q.id), [long], 'the job left the queue it was in');
  const fork = m.sessions.get(result.id);
  assert.deepEqual(spawned, [{ id: result.id, mode: 'fork', forkOf: 'conversation-1', cwd: '/tmp' }]);
  assert.equal(fork.name, 'Alpha ⑂');
  assert.equal(fork.model, 'opus');
  assert.deepEqual(fork.queue.map((q) => q.text), ['fix the typo in README'], 'its first job, sent once it is ready');
  clearTimeout(m._pending);
});

test('queue: a prompt sent before runs again in a copy of the conversation', () => {
  const { m, s } = managerWith('t10');
  const spawned = [];
  m._spawn = (session, mode) => spawned.push({ mode, forkOf: session.forkOf });
  s.claudeId = 'conversation-2';
  s.transcriptPath = recordFile();
  s.name = 'Beta';
  const result = m.forkWithPrompt('t10', '  add a dark theme  ');
  assert.equal(result.ok, true);
  assert.deepEqual(spawned, [{ mode: 'fork', forkOf: 'conversation-2' }]);
  assert.deepEqual(m.sessions.get(result.id).queue.map((q) => q.text), ['add a dark theme']);
  assert.equal(s.queue.length, 0, 'this session is left as it was');
  assert.equal(m.forkWithPrompt('t10', '   ').ok, false, 'an empty prompt is not run');
  assert.equal(m.forkWithPrompt('no-such-session', 'x').ok, false);
  clearTimeout(m._pending);
});

test('queue: a session with no conversation yet, or a job already gone, cannot be forked', () => {
  const { m, s } = managerWith('t9');
  m._spawn = () => assert.fail('spawned');
  const job = m.enqueue('t9', 'job');
  assert.equal(m.forkQueued('t9', job).ok, false, 'nothing said yet: nothing to copy');
  s.transcriptPath = '/records/not-written-yet.jsonl';
  assert.equal(m.forkQueued('t9', job).ok, false, 'Claude names the record before it writes it');
  s.transcriptPath = recordFile();
  assert.equal(m.forkQueued('t9', 'gone').ok, false);
  assert.equal(s.queue.length, 1);
  clearTimeout(m._pending);
});
