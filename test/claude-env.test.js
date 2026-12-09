'use strict';
// Tests for starting claude and its hook on Windows: finding claude.exe / claude.cmd, finding Git Bash, and the hook
// command both cmd.exe and bash read. They run on the Mac too, by passing platform 'win32'.
const test = require('node:test');
const assert = require('node:assert');
const { hookCommand, buildSettings, findClaude, findGitBash, spawnCommand, windowsQuote, forwardSlashes, loginShellPath } = require('../src/main/claudeEnv');

const BASH = 'C:\\Program Files\\Git\\bin\\bash.exe';
const HOOK = 'C:\\Users\\Ali Veli\\AppData\\Roaming\\Podium\\hook.sh';

test('on the Mac the hook command is the single-quoted script, as before', () => {
  assert.equal(hookCommand('/a b/hook.sh', 'stop', { platform: 'darwin' }), "'/a b/hook.sh' stop");
  assert.equal(hookCommand("/it's/hook.sh", 'stop', { platform: 'darwin' }), "'/it'\\''s/hook.sh' stop");
});

test('on Windows the hook runs through Git Bash, double-quoted with forward slashes, so cmd.exe and bash both read it', () => {
  assert.equal(
    hookCommand(HOOK, 'stop', { platform: 'win32', bashPath: BASH }),
    '"C:/Program Files/Git/bin/bash.exe" "C:/Users/Ali Veli/AppData/Roaming/Podium/hook.sh" stop'
  );
});

test('the Mac settings file is unchanged', () => {
  const settings = buildSettings('/h.sh', { platform: 'darwin' });
  assert.equal(settings.statusLine.command, "'/h.sh' status");
  assert.equal(settings.hooks.Stop[0].hooks[0].command, "'/h.sh' stop");
});

test('the Windows settings file names bash in every command', () => {
  const settings = buildSettings(HOOK, { platform: 'win32', bashPath: BASH });
  const commands = [settings.statusLine.command, ...Object.values(settings.hooks).map((list) => list[0].hooks[0].command)];
  for (const command of commands) assert.ok(command.startsWith('"C:/Program Files/Git/bin/bash.exe" "C:/Users/Ali Veli/'), command);
});

test('finds claude.exe before claude.cmd on a Windows PATH', () => {
  const present = new Set(['C:\\npm\\claude.cmd']);
  assert.equal(findClaude('C:\\x;C:\\npm', 'win32', (p) => present.has(p)), 'C:\\npm\\claude.cmd');
  present.add('C:\\x\\claude.exe');
  assert.equal(findClaude('C:\\x;C:\\npm', 'win32', (p) => present.has(p)), 'C:\\x\\claude.exe');
  assert.equal(findClaude('C:\\empty', 'win32', () => false), null);
});

test('a .cmd claude is started through cmd.exe /d /s /c with one quoted line; an .exe and the Mac binary as they are', () => {
  assert.deepEqual(spawnCommand('C:\\npm dir\\claude.cmd', ['-p', 'Run the round', '--tools', ''], 'win32'), {
    file: 'cmd.exe',
    args: ['/d', '/s', '/c', '""C:\\npm dir\\claude.cmd" -p "Run the round" --tools """'],
    verbatim: true,
  });
  assert.deepEqual(spawnCommand('C:\\x\\claude.exe', ['-v'], 'win32'), { file: 'C:\\x\\claude.exe', args: ['-v'], verbatim: false });
  assert.deepEqual(spawnCommand('/usr/local/bin/claude', ['-v'], 'darwin'), { file: '/usr/local/bin/claude', args: ['-v'], verbatim: false });
});

test('Windows quoting keeps quotes and trailing backslashes inside one argument', () => {
  assert.equal(windowsQuote('plain'), 'plain');
  assert.equal(windowsQuote(''), '""');
  assert.equal(windowsQuote('say "hi"'), '"say \\"hi\\""');
  assert.equal(windowsQuote('C:\\a b\\'), '"C:\\a b\\\\"');
});

test('finds Git Bash from Claude Code\'s own variable, then next to git.exe, then in Program Files', () => {
  assert.equal(findGitBash({ CLAUDE_CODE_GIT_BASH_PATH: 'D:\\Git\\bin\\bash.exe' }, () => true, 'win32'), 'D:\\Git\\bin\\bash.exe');
  const nextToGit = new Set(['C:\\Tools\\Git\\cmd\\git.exe', 'C:\\Tools\\Git\\bin\\bash.exe']);
  assert.equal(findGitBash({ PATH: 'C:\\Windows;C:\\Tools\\Git\\cmd' }, (p) => nextToGit.has(p), 'win32'), 'C:\\Tools\\Git\\bin\\bash.exe');
  assert.equal(findGitBash({ PATH: '' }, (p) => p === BASH, 'win32'), BASH);
  assert.equal(findGitBash({ PATH: '' }, () => false, 'win32'), null);
});

test('Windows paths handed to bash get forward slashes; an empty one stays empty', () => {
  assert.equal(forwardSlashes('C:\\Users\\a\\inbox'), 'C:/Users/a/inbox');
  assert.equal(forwardSlashes(''), '');
});

test('on Windows the PATH is the app\'s own: there is no login shell to ask', () => {
  const saved = process.env.PATH;
  process.env.PATH = 'C:\\Windows;C:\\npm';
  try {
    assert.equal(loginShellPath('win32'), 'C:\\Windows;C:\\npm');
  } finally {
    process.env.PATH = saved;
  }
});
