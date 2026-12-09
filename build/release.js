'use strict';
// Publishes a new Podium version: `npm run release -- 0.3.0`. Sets the version, commits and tags it, pushes,
// waits for .github/workflows/release.yml to build and publish the zip, then points the Homebrew cask in the
// homebrew-podium repository at it, so `brew upgrade` and the app's own Update button find it. Last it waits for
// the Windows installer, which the same workflow adds to the release a little later.
// Needs a clean main branch and the gh command, logged in.
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { repositoryOf } = require('../src/main/releaseUpdate');

const ROOT = path.join(__dirname, '..');
const WAIT_STEP_MS = 20 * 1000;
const WAIT_LIMIT_MS = 40 * 60 * 1000;

function run(command, args, cwd = ROOT) {
  return execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

function fail(message) {
  console.error(`release: ${message}`);
  process.exit(1);
}

function checkReady(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version || '')) fail('give the new version, e.g. npm run release -- 0.3.0');
  if (run('git', ['branch', '--show-current']) !== 'main') fail('release from the main branch');
  if (run('git', ['status', '--porcelain'])) fail('commit or stash your changes first');
  if (run('git', ['tag', '--list', `v${version}`])) fail(`v${version} is already tagged`);
}

// package.json and package-lock.json both carry the version.
function setVersion(version) {
  for (const name of ['package.json', 'package-lock.json']) {
    const file = path.join(ROOT, name);
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    data.version = version;
    if (data.packages && data.packages['']) data.packages[''].version = version;
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  }
}

function tagAndPush(version) {
  run('git', ['commit', '-am', `Release v${version}`]);
  run('git', ['tag', `v${version}`]);
  run('git', ['push', 'origin', 'main', `v${version}`]);
  console.log(`release: v${version} pushed; waiting for the build…`);
}

// The SHA-256 the workflow published next to the zip, once the release is there.
function waitForChecksum(repository, version) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < WAIT_LIMIT_MS) {
    try {
      return run('gh', ['release', 'download', `v${version}`, '--repo', repository, '--pattern', '*.sha256', '--output', '-']);
    } catch {
      execFileSync('sleep', [String(WAIT_STEP_MS / 1000)]);
    }
  }
  return fail(`no release after ${WAIT_LIMIT_MS / 60000} minutes: see the Actions tab`);
}

// Rewrites the cask's version and sha256 in a fresh clone of the tap, and pushes it. The commit carries this
// repository's own author settings (its noreply address), not the Mac's global ones.
function updateCask(repository, version, checksum) {
  const tap = `${repository.split('/')[0]}/homebrew-podium`;
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'podium-tap-'));
  run('gh', ['repo', 'clone', tap, folder]);
  const caskFile = path.join(folder, 'Casks', 'podium.rb');
  const cask = fs.readFileSync(caskFile, 'utf8').replace(/version "[^"]*"/, `version "${version}"`).replace(/sha256 "[^"]*"/, `sha256 "${checksum}"`);
  fs.writeFileSync(caskFile, cask);
  const author = ['-c', `user.name=${run('git', ['config', 'user.name'])}`, '-c', `user.email=${run('git', ['config', 'user.email'])}`];
  run('git', [...author, 'commit', '-am', `Podium ${version}`], folder);
  run('git', ['push'], folder);
  fs.rmSync(folder, { recursive: true, force: true });
  console.log(`release: ${tap} now installs ${version}`);
}

// The Windows installer and latest.yml (what the Windows app's updater reads), once the workflow has added them.
function waitForWindowsInstaller(repository, version) {
  const wanted = [`Podium-Setup-${version}.exe`, 'latest.yml'];
  const startedAt = Date.now();
  while (Date.now() - startedAt < WAIT_LIMIT_MS) {
    const names = run('gh', ['release', 'view', `v${version}`, '--repo', repository, '--json', 'assets', '--jq', '.assets[].name']).split('\n');
    if (wanted.every((name) => names.includes(name))) return console.log(`release: Windows installer ${wanted[0]} is on the release`);
    execFileSync('sleep', [String(WAIT_STEP_MS / 1000)]);
  }
  return fail(`no Windows installer after ${WAIT_LIMIT_MS / 60000} minutes: see the Actions tab`);
}

function main() {
  const version = process.argv[2];
  checkReady(version);
  const repository = repositoryOf(require('../package.json'));
  if (!repository) fail('package.json has no GitHub repository');
  setVersion(version);
  tagAndPush(version);
  updateCask(repository, version, waitForChecksum(repository, version));
  waitForWindowsInstaller(repository, version);
}

main();
