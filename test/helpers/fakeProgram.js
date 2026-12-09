'use strict';
// Test helpers that stand in for programs Podium starts (claude) and run its hook script, the way each system does:
// on the Mac a script with a node shebang; on Windows a .cmd that runs node, as an npm-installed claude is, and the
// hook through Git Bash, as Claude Code runs it there.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { findGitBash, forwardSlashes } = require('../../src/main/claudeEnv');

const WINDOWS = process.platform === 'win32';

// Writes a program named `name` into `folder` that runs `nodeSource` with Node. Returns the path to start it by.
function writeFakeProgram(folder, name, nodeSource) {
  if (!WINDOWS) {
    const file = path.join(folder, name);
    fs.writeFileSync(file, `#!/usr/bin/env node\n${nodeSource}`, { mode: 0o755 });
    return file;
  }
  const script = path.join(folder, `${name}.js`);
  const command = path.join(folder, `${name}.cmd`);
  fs.writeFileSync(script, nodeSource);
  fs.writeFileSync(command, `@"${process.execPath}" "%~dp0${name}.js" %*\r\n`);
  return command;
}

// Runs hook.sh with `kind` and the given stdin and env, as Claude Code would. On Windows the ORKESTRA_* paths get
// forward slashes, as sessions.js hands them over.
function runHook(hook, kind, { input = '', env = {} } = {}) {
  if (!WINDOWS) return execFileSync(hook, [kind], { input, env, encoding: 'utf8' });
  const bashEnv = { ...env };
  for (const key of Object.keys(bashEnv)) {
    if (key.startsWith('ORKESTRA_') && key !== 'ORKESTRA_SESSION') bashEnv[key] = forwardSlashes(bashEnv[key]);
  }
  return execFileSync(findGitBash(), [forwardSlashes(hook), kind], { input, env: bashEnv, encoding: 'utf8' });
}

// File modes mean nothing on Windows: a check of 0o600 there is skipped.
const CHECKS_FILE_MODES = !WINDOWS;

// A project folder on an external disk that is not plugged in, and that disk's name as Podium shows it.
const UNPLUGGED = WINDOWS
  ? { folder: 'Q:\\Projects\\Game', disk: 'Q:' }
  : { folder: '/Volumes/OrkestraTestNoSuchDisk/Projects/Game', disk: 'OrkestraTestNoSuchDisk' };

module.exports = { writeFakeProgram, runHook, CHECKS_FILE_MODES, UNPLUGGED, WINDOWS };
