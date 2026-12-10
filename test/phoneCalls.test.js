'use strict';
// The phone's calls (main/phoneCalls.js): exactly the agreed names, so the phone cannot reach anything new by
// accident, and each one reaching the session manager it is given.
const test = require('node:test');
const assert = require('node:assert');
const { CHECKS_FILE_MODES } = require('./helpers/fakeProgram');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createPhoneCalls } = require('../src/main/phoneCalls');

const AGREED = ['snapshot', 'chat', 'setModel', 'sendOrQueue', 'enqueue', 'answerPermission', 'dequeue', 'pauseQueue', 'sendQueued', 'forkQueued', 'forkPrompt', 'editQueued', 'configureQueued', 'moveQueuedTo', 'transcribe', 'voiceReport', 'pushKey', 'pushSubscribe', 'pushUnsubscribe', 'setPhonePref', 'answerClaudeQuestion'];

function fakeDeps(record) {
  const manager = {
    sessions: new Map([['s1', { transcriptPath: null }]]),
    setModel: (id, options) => record.push(['setModel', id, options]) && { ok: true },
    sendOrQueue: (id, text, options) => record.push(['sendOrQueue', id, text, options]) && { sent: true },
    enqueue: (id, text, options) => record.push(['enqueue', id, text, options]),
  };
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-calls-'));
  return {
    sessions: () => manager,
    dataDir: folder,
    push: { publicKey: () => 'KEY' },
    snapshot: () => ({ sessions: [] }),
    changed: () => record.push(['changed']),
    answerPermission: (id, allow) => record.push(['answer', id, allow]) && { ok: true },
    voiceLanguage: () => 'tr',
    setPref: (key, value) => record.push(['setPref', key, value]),
  };
}

test('the phone gets exactly the agreed calls', () => {
  assert.deepEqual(Object.keys(createPhoneCalls(fakeDeps([]))).sort(), [...AGREED].sort());
});

test('calls reach the session manager, and a model change is saved', () => {
  const record = [];
  const calls = createPhoneCalls(fakeDeps(record));
  calls.setModel('s1', { model: 'opus' });
  calls.sendOrQueue('s1', 'hi', 1);
  calls.enqueue('s1', 'later');
  calls.answerPermission('s1', 'yes');
  assert.deepEqual(record, [
    ['setModel', 's1', { model: 'opus' }],
    ['changed'],
    ['sendOrQueue', 's1', 'hi', { urgent: true }],
    ['enqueue', 's1', 'later', { front: false, notBefore: null, settings: null }],
    ['answer', 's1', true],
  ]);
  assert.deepEqual(calls.chat('s1'), []);
  assert.deepEqual(calls.chat('missing'), []);
  assert.equal(calls.pushKey(), 'KEY');
});

test('the voice report is kept privately next to the recordings', () => {
  const deps = fakeDeps([]);
  createPhoneCalls(deps).voiceReport({ seconds: 2 });
  const file = path.join(deps.dataDir, 'whisper', 'last-voice-report.json');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).seconds, 2);
  if (CHECKS_FILE_MODES) assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test('a setting from the phone is checked before it reaches the app', () => {
  const record = [];
  const calls = createPhoneCalls(fakeDeps(record));
  assert.deepEqual(calls.setPhonePref('theme', 'neon'), { ok: true });
  assert.ok(calls.setPhonePref('brainVault', '/tmp').error);
  assert.deepEqual(record, [['setPref', 'theme', 'neon']]);
});

// main.js spreads the phone's calls first and its own after them: a window call of the same name would quietly
// take the phone's place, and the phone would reach it.
test("no window call takes a phone call's name", () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
  const start = main.indexOf('const calls = {');
  const block = main.slice(start, main.indexOf('\n};', start));
  const windowNames = [...block.matchAll(/^  (?:async )?(\w+)[:(]/gm)].map((match) => match[1]);
  const taken = windowNames.filter((name) => AGREED.includes(name));
  assert.deepEqual(taken, []);
});
