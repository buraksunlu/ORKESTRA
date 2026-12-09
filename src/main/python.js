'use strict';
// Which Python runs the vault's scripts: python3 on the Mac; on Windows usually python, where python3 may be only
// the Microsoft Store's stub (it opens the Store and runs nothing). Found once per app start.
const { execFileSync } = require('child_process');

const CANDIDATES = ['python3', 'python'];
const VERSION_TIMEOUT_MS = 5000;

// True when `program --version` exits 0 within the timeout.
function answers(program, args, env) {
  try {
    execFileSync(program, args, { env, timeout: VERSION_TIMEOUT_MS, stdio: 'ignore', windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

// The first candidate that runs, or null. `run` is the check, passed in by tests.
function findPython(env = process.env, run = answers) {
  return CANDIDATES.find((program) => run(program, ['--version'], env)) || null;
}

let found; // undefined until asked; then the name, or null for none
function python(env = process.env) {
  if (found === undefined) found = findPython(env);
  return found;
}

// An environment with Python's UTF-8 mode on. Windows' Python otherwise prints and reads files in the old code
// page (cp1252), which has no ş or İ: the vault's scripts would fail on Turkish notes. UTF-8 is already the Mac's.
function withUtf8(env) {
  return { ...env, PYTHONUTF8: '1' };
}

module.exports = { findPython, python, withUtf8 };
