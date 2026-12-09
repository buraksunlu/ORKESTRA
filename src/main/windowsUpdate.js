'use strict';
// Updates for the Windows app: electron-updater downloads the new installer from GitHub Releases (latest.yml, which
// each release carries) when the user presses Update, and runs it silently as the app quits, then opens the app
// again. The Mac updates through Homebrew instead (releaseUpdate.js). The updater is passed in, so tests use a fake.

function createWindowsUpdate(updater) {
  // Nothing happens until the user asks: the bar says a version is out, Update downloads it.
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  let downloaded = false;

  // Resolves { ok, output } like the Mac's upgrade, for the update log.
  async function download() {
    try {
      const found = await updater.checkForUpdates();
      await updater.downloadUpdate();
      downloaded = true;
      const version = found && found.updateInfo ? found.updateInfo.version : '';
      return { ok: true, output: `Downloaded ${version}` };
    } catch (error) {
      return { ok: false, output: String((error && error.message) || error) };
    }
  }

  // Called as the app quits for the update: runs the downloaded installer, silently, and opens the app after it.
  function installIfDownloaded() {
    if (!downloaded) return false;
    updater.quitAndInstall(true, true);
    return true;
  }

  return { download, installIfDownloaded };
}

module.exports = { createWindowsUpdate };
