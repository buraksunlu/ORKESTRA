'use strict';
// Updates for a Podium installed with Homebrew (`brew install --cask …/podium/podium`): asks GitHub for the
// latest release, and installs it with `brew upgrade --cask podium`. An app built from its source folder updates
// from there instead (appUpdate.js). No Electron in here.
const { execFile } = require('child_process');
const fs = require('fs');

const CHECK_TIMEOUT_MS = 15 * 1000;
const UPGRADE_TIMEOUT_MS = 10 * 60 * 1000;
const BREW_PATHS = ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'];
const CASK = 'podium';
// The cask's name before the app was renamed. A Mac that installed it keeps that name until Homebrew moves it over
// (the tap's cask_renames.json points it to CASK), so an update is asked for under the name Homebrew holds.
const OLD_CASK = 'orkestra';
const APP_PATH = '/Applications/Podium.app';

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
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Podium' },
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

// The name this app's cask is installed under (Homebrew keeps a record of it in its Caskroom), or null when
// Homebrew did not install it.
function installedCask() {
  const brew = brewPath();
  if (!brew) return null;
  const caskroom = (name) => brew.replace(/bin\/brew$/, `Caskroom/${name}`);
  if (fs.existsSync(caskroom(CASK))) return CASK;
  if (fs.existsSync(caskroom(OLD_CASK))) return OLD_CASK;
  return null;
}

// Whether this app came from the Homebrew cask.
function installedWithBrew() {
  return installedCask() !== null;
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
    execFile(brew, ['upgrade', '--cask', installedCask() || CASK], { env, timeout: UPGRADE_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      const output = `${stdout}\n${stderr}`;
      if (error) return resolve({ ok: false, output: `${output}\n${error.message}` });
      execFile('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', APP_PATH], () => resolve({ ok: true, output }));
    });
  });
}

module.exports = { repositoryOf, isNewer, latestRelease, installedWithBrew, upgradeWithBrew };
