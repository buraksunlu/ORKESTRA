'use strict';
// The shared record between sessions on one project (sharedLog.js), and hook.sh handing it to the next message.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { appendTurn, addPending, pendingPath, logPath, KEEP_MS } = require('../src/main/sharedLog');
const { HOOK_SCRIPT } = require('../src/main/claudeEnv');

function folder() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ork-shared-'));
}

const AT = new Date(2026, 11, 3, 21, 4).getTime();

test("a finished turn adds one line to its project's log: time, session name, the start of the reply", () => {
  const shared = folder();
  const line = appendTurn(shared, '/Users/x/Projects/Alpha', { at: AT, session: 's1', name: 'api-fix', text: 'Added the retry. ' + 'x'.repeat(300) });
  assert.match(line, /^21:04 api-fix: Added the retry\. x+…$/);
  assert.ok(line.length < 180);
  const file = logPath(shared, '/Users/x/Projects/Alpha');
  assert.match(path.basename(file), /^Alpha-[0-9a-f]{8}\.log$/);
  assert.equal(fs.readFileSync(file, 'utf8').trim().split('\n').length, 1);
  assert.notEqual(logPath(shared, '/Users/x/Other/Alpha'), file, 'same folder name, different repository, different log');
});

test('lines older than two days are trimmed from the log', () => {
  const shared = folder();
  appendTurn(shared, '/p/Alpha', { at: AT - KEEP_MS - 1000, session: 's1', name: 'old', text: 'old work' });
  appendTurn(shared, '/p/Alpha', { at: AT, session: 's1', name: 'new', text: 'new work' });
  const lines = fs.readFileSync(logPath(shared, '/p/Alpha'), 'utf8').trim().split('\n');
  assert.deepEqual(lines.map((line) => JSON.parse(line).name), ['new']);
});

test('at most five lines wait for a session, the newest ones', () => {
  const shared = folder();
  let waiting = null;
  for (let index = 1; index <= 7; index += 1) waiting = addPending(shared, 's2', waiting, `line ${index}`);
  assert.deepEqual(waiting, ['line 3', 'line 4', 'line 5', 'line 6', 'line 7']);
  const output = JSON.parse(fs.readFileSync(pendingPath(shared, 's2'), 'utf8'));
  assert.equal(output.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.match(output.hookSpecificOutput.additionalContext, /- line 3\n- line 4\n- line 5\n- line 6\n- line 7$/);
});

test('hook.sh hands the waiting lines to the next message only, once; with nothing waiting it prints nothing', () => {
  const dir = folder();
  const hook = path.join(dir, 'hook.sh');
  fs.writeFileSync(hook, HOOK_SCRIPT, { mode: 0o755 });
  fs.mkdirSync(path.join(dir, 'inbox'));
  const shared = path.join(dir, 'shared');
  const waitingFile = pendingPath(shared, 's2');
  const env = { ...process.env, ORKESTRA_SESSION: 's2', ORKESTRA_INBOX: path.join(dir, 'inbox'), ORKESTRA_SHARED: waitingFile };
  const run = (kind) => execFileSync(hook, [kind], { input: '{"session_id":"abc"}', env, encoding: 'utf8' });
  assert.equal(run('prompt'), '', 'nothing waiting');
  addPending(shared, 's2', null, '21:04 api-fix: Added the retry.');
  assert.equal(run('stop'), '', 'other hooks leave it waiting');
  const printed = JSON.parse(run('prompt'));
  assert.match(printed.hookSpecificOutput.additionalContext, /21:04 api-fix: Added the retry\./);
  assert.equal(run('prompt'), '', 'each line comes once');
  assert.deepEqual(fs.readdirSync(path.dirname(waitingFile)), []);
});
