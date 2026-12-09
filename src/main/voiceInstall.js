'use strict';
// Downloads what voice messages need, when the user asks for it in Settings: the whisper model on every system, and
// on Windows whisper-cli itself (the Mac gets it from Homebrew). Each file comes from its project's own release and is
// written as `<name>.part` first, so a broken download never looks finished. No Electron in here, like voice.js.
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { execFile } = require('child_process');
const { MODEL_FILE, whisperCli } = require('./voice');

const MODEL_URL = `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${MODEL_FILE}`;
// The newest releases first. The tagged versions (v1.9.6) carry no files; the build releases next to them (b5907) do.
const WHISPER_RELEASES_API = 'https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=10';
const WHISPER_ZIP_NAME = 'whisper-bin-x64.zip';
const LOOKUP_TIMEOUT_MS = 15 * 1000;

// The newest whisper.cpp release's Windows zip: { url, bytes }, or null when GitHub cannot be reached.
async function latestWhisperZip() {
  try {
    const response = await fetch(WHISPER_RELEASES_API, { headers: { 'User-Agent': 'Podium' }, signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
    if (!response.ok) return null;
    return windowsZipOf(await response.json());
  } catch {
    return null;
  }
}

// The Windows zip of the newest release that has one, from GitHub's list of releases.
function windowsZipOf(releases) {
  for (const release of releases || []) {
    const asset = (release.assets || []).find((item) => item.name === WHISPER_ZIP_NAME);
    if (asset) return { url: asset.browser_download_url, bytes: asset.size };
  }
  return null;
}

// The model's size in bytes, asked of Hugging Face without downloading it; 0 when unknown.
async function modelBytes() {
  try {
    const response = await fetch(MODEL_URL, { method: 'HEAD', signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
    return Number(response.headers.get('content-length')) || 0;
  } catch {
    return 0;
  }
}

// What is missing, as [{ name, url, bytes, target, unzip }]. `lookups` is passed in by tests.
async function plan(dataDir, platform = process.platform, lookups = { whisperZip: latestWhisperZip, modelBytes }) {
  const folder = path.join(dataDir, 'whisper');
  const items = [];
  if (platform === 'win32' && !whisperCli(dataDir, platform)) {
    const zip = await lookups.whisperZip();
    if (zip) items.push({ name: WHISPER_ZIP_NAME, url: zip.url, bytes: zip.bytes, target: path.join(folder, WHISPER_ZIP_NAME), unzip: true });
  }
  const model = path.join(folder, MODEL_FILE);
  if (!fs.existsSync(model)) items.push({ name: MODEL_FILE, url: MODEL_URL, bytes: await lookups.modelBytes(), target: model, unzip: false });
  return items;
}

// Streams one URL into `target`, telling onBytes(received) as it goes.
async function download(url, target, onBytes) {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) throw new Error(`${response.status} ${url}`);
  const partial = `${target}.part`;
  let received = 0;
  const body = Readable.fromWeb(response.body);
  body.on('data', (chunk) => {
    received += chunk.length;
    onBytes(received);
  });
  await pipeline(body, fs.createWriteStream(partial));
  fs.renameSync(partial, target);
}

// Windows' own tar (since Windows 10) opens zip files. Named by its full path: Git's GNU tar, when it comes first on
// the PATH, cannot.
function unzip(zipFile, intoFolder) {
  fs.mkdirSync(intoFolder, { recursive: true });
  const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  return new Promise((resolve, reject) => {
    execFile(tar, ['-xf', zipFile, '-C', intoFolder], { windowsHide: true }, (error) => (error ? reject(error) : resolve()));
  });
}

// Downloads every planned item. onProgress({ name, received, bytes }) as bytes arrive. Resolves { ok } or
// { ok: false, error }.
async function install(dataDir, items, onProgress = () => {}) {
  try {
    fs.mkdirSync(path.join(dataDir, 'whisper'), { recursive: true });
    for (const item of items) {
      await download(item.url, item.target, (received) => onProgress({ name: item.name, received, bytes: item.bytes }));
      if (!item.unzip) continue;
      await unzip(item.target, path.join(dataDir, 'whisper', 'bin'));
      fs.rmSync(item.target, { force: true });
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

module.exports = { plan, install, windowsZipOf, MODEL_URL };
