'use strict';
// The server without a window (src/server): reading the permission dialog from a session's output, and the queue loop.
const test = require('node:test');
const assert = require('node:assert');
const { createScreenWatch, plainText } = require('../src/server/screenWatch');
const { sendDueJobs } = require('../src/server/queueRunner');

// Claude Code's dialog as it arrives: colours, cursor moves instead of spaces, and a highlighted first choice.
const DIALOG = '\x1b[1mDo you want to proceed?\x1b[22m\r\n\x1b[36m❯ 1.\x1b[1CYes\x1b[39m\r\n  2. Yes, and don’t ask again\r\n  3. No, and tell Claude\r\n\x1b[2mEsc to cancel\x1b[22m';

test('the dialog is found through colour and cursor codes', () => {
  const screen = createScreenWatch();
  screen.take('a', 'some work…\r\n');
  assert.equal(screen.permissionDialogShown('a'), false);
  screen.take('a', DIALOG);
  assert.equal(screen.permissionDialogShown('a'), true);
  assert.match(plainText('1.\x1b[1CYes'), /1\.\s+Yes/);
});

test('a dialog that was answered is not taken for a new one', () => {
  const screen = createScreenWatch();
  screen.take('a', DIALOG);
  screen.follow([{ id: 'a', state: 'ask' }]);
  screen.follow([{ id: 'a', state: 'running' }]); // answered: the question is over
  assert.equal(screen.permissionDialogShown('a'), false);
  screen.take('a', DIALOG);
  screen.follow([{ id: 'a', state: 'ask' }]);
  assert.equal(screen.permissionDialogShown('a'), true);
});

test('changes while still working do not forget a dialog already drawn', () => {
  const screen = createScreenWatch();
  screen.take('a', DIALOG);
  screen.follow([{ id: 'a', state: 'running' }]); // status line update before the ask arrives
  assert.equal(screen.permissionDialogShown('a'), true);
});

function fakeManager(sessions) {
  const sent = [];
  return { sent, list: () => sessions, sendQueued: (id) => sent.push(id) };
}

test('only a free, running, unpaused session with a due job gets it, once per moment', () => {
  const now = 1_000_000;
  const job = [{ id: 'j', text: 'x' }];
  const manager = fakeManager([
    { id: 'free', pty: {}, state: 'done', queue: job },
    { id: 'busy', pty: {}, state: 'running', queue: job },
    { id: 'closed', pty: null, state: 'done', queue: job },
    { id: 'paused', pty: {}, state: 'idle', queue: job, queuePaused: true },
    { id: 'later', pty: {}, state: 'idle', queue: [{ id: 'k', text: 'y', notBefore: now + 60000 }] },
    { id: 'empty', pty: {}, state: 'idle', queue: [] },
  ]);
  const inFlight = new Map();
  sendDueJobs(manager, inFlight, now);
  sendDueJobs(manager, inFlight, now + 1000); // the state has not caught up yet: not sent twice
  assert.deepEqual(manager.sent, ['free']);
});

test('the trust question is answered with arrows to "Yes", wherever the marker stands', () => {
  const { trustAnswerKeys } = require('../src/server/screenWatch');
  const noFirst = ' Accessing workspace:\r\n\r\n /home/x/projects/app\r\n\r\n ❯ No, exit\r\n   Yes, I trust this folder\r\n\r\n Enter to confirm · Esc to cancel';
  assert.equal(trustAnswerKeys(noFirst), '\x1b[B');
  const yesFirst = ' Accessing workspace:\r\n ❯ 1. Yes, I trust this folder\r\n   2. No, exit';
  assert.equal(trustAnswerKeys(yesFirst), '');
  assert.equal(trustAnswerKeys('Do you want to proceed?'), null);
});
