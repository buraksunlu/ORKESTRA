'use strict';
// Updates for an Orkestra installed with Homebrew (`brew install --cask …/orkestra/orkestra`): asks GitHub for the
// latest release, and installs it with `brew upgrade --cask orkestra`. An app built from its source folder updates
// from there instead (appUpdate.js). No Electron in here.
const { execFile } = require('child_process');
const fs = require('fs');

const CHECK_TIMEOUT_MS = 15 * 1000;
const UPGRADE_TIMEOUT_MS = 10 * 60 * 1000;
const BREW_PATHS = ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'];
const CASK = 'orkestra';
const APP_PATH = '/Applications/Orkestra.app';

// 'owner/name' from package.json's repository url, or null.
function repositoryOf(packageInfo) {
  const url = packageInfo && packageInfo.repository && (packageInfo.repository.url || packageInfo.repository);
  const match = String(url || '').match(/github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?$/);
  return match ? match[1] : null;
}

// '0.10.1' is newer than '0.9.3': compared number by number, not as text.
function isNewer(candidate, current) {
  const parts = (version) => String(version).replace(/^v/, '').split('.').map((part) => Number(part) || 0);
  const [a, b] = [parts(candidate), parts(current)];
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    if ((a[index] || 0) !== (b[index] || 0)) return (a[index] || 0) > (b[index] || 0);
  }
  return false;
}

// { version, page } of the latest release, or null when GitHub cannot be reached.
async function latestRelease(repository) {
  try {
    const response = await fetch(`https://api.github.com/repos/${repository}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Orkestra' },
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const release = await response.json();
    return { version: String(release.tag_name || '').replace(/^v/, ''), page: release.html_url };
  } catch {
    return null;
  }
}

function brewPath() {
  return BREW_PATHS.find((candidate) => fs.existsSync(candidate)) || null;
}

// Whether this app came from the Homebrew cask (Homebrew keeps a record of it in its Caskroom).
function installedWithBrew() {
  const brew = brewPath();
  if (!brew) return false;
  const caskroom = brew.replace(/bin\/brew$/, `Caskroom/${CASK}`);
  return fs.existsSync(caskroom);
}

// Installs the latest release over this app. Homebrew marks what it downloads as quarantined, and macOS would ask
// "open anyway?" again for each release of an app Apple has not notarized; the user asked for this update from
// inside the app, so the new copy is cleared, as an app's own updater would leave it. Resolves with { ok, output }.
function upgradeWithBrew() {
  return new Promise((resolve) => {
    const brew = brewPath();
    if (!brew) return resolve({ ok: false, output: 'Homebrew was not found' });
    const env = { ...process.env, PATH: `${brew.replace(/\/brew$/, '')}:/usr/bin:/bin:/usr/sbin:/sbin` };
    delete env.HOMEBREW_NO_AUTO_UPDATE; // brew must refresh the tap first, or it does not see the new release
    execFile(brew, ['upgrade', '--cask', CASK], { env, timeout: UPGRADE_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      const output = `${stdout}\n${stderr}`;
      if (error) return resolve({ ok: false, output: `${output}\n${error.message}` });
      execFile('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', APP_PATH], () => resolve({ ok: true, output }));
    });
  });
}

module.exports = { repositoryOf, isNewer, latestRelease, installedWithBrew, upgradeWithBrew };
