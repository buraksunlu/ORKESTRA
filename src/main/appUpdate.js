'use strict';
// Tells whether the installed Orkestra is behind its source folder, and rebuilds it from there.
// `npm run dist` writes src/build-info.json (build/write-build-info.js): the source folder and the commit the
// app was built from. Only an app built that way knows where its source is.
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const BUILD_INFO_FILE = path.join(__dirname, '..', 'build-info.json');
const INSTALL_OUTPUT_LIMIT = 200 * 1024; // keep the end of the build's output for the log, not all of it

// { sourceDir, commit, builtAt } from the build, or null when there is none or it is unreadable.
function readBuildInfo(file = BUILD_INFO_FILE) {
  let info;
  try {
    info = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
  if (!info || typeof info.sourceDir !== 'string' || typeof info.commit !== 'string') return null;
  return info;
}

function git(dir, args, PATH) {
  return new Promise((resolve) => {
    const env = PATH ? { ...process.env, PATH } : process.env;
    execFile('git', ['-C', dir, '--no-optional-locks', ...args], { timeout: 8000, env }, (err, out) => resolve(err ? null : out.trim()));
  });
}

// How far the source folder has moved on since the build: commits after the built one, and files changed but
// not committed yet (untracked files are left out). null when the folder or the commit cannot be read.
async function checkForUpdate(info, PATH) {
  const count = await git(info.sourceDir, ['rev-list', '--count', `${info.commit}..HEAD`], PATH);
  if (count === null) return null;
  const status = await git(info.sourceDir, ['status', '--porcelain', '--untracked-files=no'], PATH);
  const uncommitted = status ? status.split('\n').filter((line) => line.trim()).length : 0;
  return { installed: info.commit.slice(0, 7), newCommits: Number(count), uncommitted };
}

// Builds the app from its source folder and puts it in /Applications (`npm run install-app`).
// Resolves with { ok, output }; output is the end of what the build printed, for the log.
function installFromSource(sourceDir, PATH) {
  return new Promise((resolve) => {
    let output = '';
    const keep = (chunk) => {
      output = (output + chunk).slice(-INSTALL_OUTPUT_LIMIT);
    };
    const child = spawn('npm', ['run', 'install-app'], { cwd: sourceDir, env: { ...process.env, PATH } });
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', (err) => resolve({ ok: false, output: output + String(err.message) }));
    child.on('close', (code) => resolve({ ok: code === 0, output }));
  });
}

module.exports = { readBuildInfo, checkForUpdate, installFromSource };
