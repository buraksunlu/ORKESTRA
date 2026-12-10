'use strict';
// Settings → auto-compact: a session starts with --autocompact <tokens> when one is chosen, and without it on
// Claude Code's own window.
const test = require('node:test');
const assert = require('node:assert');
const pty = require('node-pty');
const { SessionManager } = require('../src/main/sessions');

// The arguments claude gets for one new session, with node-pty stood in for.
function argsWith(compactWindow) {
  const realSpawn = pty.spawn;
  let started = null;
  pty.spawn = (file, args) => {
    started = args;
    return { onData() {}, onExit() {}, write() {}, resize() {}, kill() {} };
  };
  try {
    const manager = new SessionManager({ claude: '/usr/local/bin/claude', PATH: '/usr/bin', settingsPath: '/tmp/settings.json', inboxDir: '/tmp/inbox', bashPath: 'bash', compactWindow: () => compactWindow });
    clearInterval(manager.gitTimer); // the manager's own timers would keep the test running
    clearInterval(manager.remoteTimer);
    manager.create({ cwd: '/tmp' });
    clearTimeout(manager._pending);
  } finally {
    pty.spawn = realSpawn;
  }
  return started.join(' ');
}

test('a chosen auto-compact window is passed to claude', () => {
  assert.match(argsWith(600000), /--autocompact 600000/);
});

test("Claude Code's own window adds no flag", () => {
  assert.doesNotMatch(argsWith('auto'), /--autocompact/);
});
