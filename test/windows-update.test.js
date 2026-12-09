'use strict';
// Tests for updating the Windows app from GitHub Releases through electron-updater (a fake one here).
const test = require('node:test');
const assert = require('node:assert');
const { createWindowsUpdate } = require('../src/main/windowsUpdate');

function fakeUpdater({ failDownload = false } = {}) {
  const calls = [];
  return {
    calls,
    async checkForUpdates() {
      calls.push('check');
      return { updateInfo: { version: '0.4.1' } };
    },
    async downloadUpdate() {
      calls.push('download');
      if (failDownload) throw new Error('network down');
    },
    quitAndInstall(isSilent, isForceRunAfter) {
      calls.push(`install silent=${isSilent} run=${isForceRunAfter}`);
    },
  };
}

test('nothing downloads on its own: the updater waits for the user', () => {
  const updater = fakeUpdater();
  createWindowsUpdate(updater);
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.autoInstallOnAppQuit, false);
});

test('Update downloads the new version; quitting then installs it silently and opens the app again', async () => {
  const updater = fakeUpdater();
  const update = createWindowsUpdate(updater);
  assert.equal(update.installIfDownloaded(), false, 'nothing downloaded yet');
  assert.deepEqual(await update.download(), { ok: true, output: 'Downloaded 0.4.1' });
  assert.equal(update.installIfDownloaded(), true);
  assert.deepEqual(updater.calls, ['check', 'download', 'install silent=true run=true']);
});

test('a download that fails says why and installs nothing', async () => {
  const updater = fakeUpdater({ failDownload: true });
  const update = createWindowsUpdate(updater);
  const result = await update.download();
  assert.equal(result.ok, false);
  assert.match(result.output, /network down/);
  assert.equal(update.installIfDownloaded(), false);
});
