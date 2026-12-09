'use strict';
// Tests for what Settings offers to download for voice messages: the model on every system, and whisper-cli on
// Windows (the Mac gets it from Homebrew).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { plan, windowsZipOf, MODEL_URL } = require('../src/main/voiceInstall');
const { MODEL_FILE } = require('../src/main/voice');

const WHISPER_ZIP = { url: 'https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.2/whisper-bin-x64.zip', bytes: 4200000 };
const lookups = { whisperZip: async () => WHISPER_ZIP, modelBytes: async () => 574000000 };

function emptyDataDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-voice-install-'));
}

test('on Windows with nothing there: whisper-cli and the model, each with where it comes from and its size', async () => {
  const dataDir = emptyDataDir();
  const items = await plan(dataDir, 'win32', lookups);
  assert.deepEqual(items.map((item) => item.name), ['whisper-bin-x64.zip', MODEL_FILE]);
  assert.equal(items[0].url, WHISPER_ZIP.url);
  assert.equal(items[0].bytes, 4200000);
  assert.equal(items[0].unzip, true);
  assert.equal(items[1].url, MODEL_URL);
  assert.equal(items[1].bytes, 574000000);
  assert.equal(items[1].target, path.join(dataDir, 'whisper', MODEL_FILE));
});

test('on the Mac only the model is offered; Homebrew brings whisper-cli', async () => {
  const items = await plan(emptyDataDir(), 'darwin', lookups);
  assert.deepEqual(items.map((item) => item.name), [MODEL_FILE]);
});

test('nothing is offered once both are there', async () => {
  const dataDir = emptyDataDir();
  fs.mkdirSync(path.join(dataDir, 'whisper', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'whisper', 'bin', 'whisper-cli.exe'), '');
  fs.writeFileSync(path.join(dataDir, 'whisper', MODEL_FILE), '');
  assert.deepEqual(await plan(dataDir, 'win32', lookups), []);
});

test('the model URL is the whisper.cpp project\'s own copy on Hugging Face', () => {
  assert.equal(MODEL_URL, `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${MODEL_FILE}`);
});

test("whisper-cli comes from the newest release that has the Windows zip (tagged versions carry none)", () => {
  const releases = [
    { tag_name: 'v1.9.6', assets: [] },
    { tag_name: 'b5907', assets: [{ name: 'whisper-bin-Win32.zip', size: 1, browser_download_url: 'w32' }, { name: 'whisper-bin-x64.zip', size: 2, browser_download_url: 'x64' }] },
    { tag_name: 'b5454', assets: [{ name: 'whisper-bin-x64.zip', size: 3, browser_download_url: 'older' }] },
  ];
  assert.deepEqual(windowsZipOf(releases), { url: 'x64', bytes: 2 });
  assert.equal(windowsZipOf([{ assets: [] }]), null);
});
