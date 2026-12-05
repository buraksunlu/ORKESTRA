'use strict';
// Voice messages from the phone, written out as text on this Mac. The recording is turned into 16 kHz mono WAV
// with macOS's own afconvert, then read by whisper.cpp (whisper-cli) with a model kept in the app's data folder.
// The audio never leaves the Mac. No Electron in here, like phoneServer.js.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const WHISPER_PATHS = ['/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli'];
const MODEL_FILE = 'ggml-large-v3-turbo-q5_0.bin'; // good with Turkish, quick on Apple Silicon, about 550 MB
const CONVERT_TIMEOUT_MS = 60 * 1000;
const WHISPER_TIMEOUT_MS = 3 * 60 * 1000;
// What the phone's browser records (iPhone: audio/mp4) and the file name afconvert needs to read it.
const AUDIO_EXTENSIONS = { 'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a', 'audio/aac': '.aac', 'audio/mpeg': '.mp3', 'audio/wav': '.wav' };

function whisperCli() {
  return WHISPER_PATHS.find((candidate) => fs.existsSync(candidate)) || null;
}

function modelPath(dataDir) {
  return path.join(dataDir, 'whisper', MODEL_FILE);
}

// What is missing before voice messages work ('whisper' or 'model'), or null when both are there.
function voiceMissing(dataDir) {
  if (!whisperCli()) return 'whisper';
  if (!fs.existsSync(modelPath(dataDir))) return 'model';
  return null;
}

// 'audio/mp4;codecs=mp4a.40.2' → '.m4a'; null for a format afconvert cannot read (webm, ogg).
function extensionFor(mimeType) {
  const base = String(mimeType || '').split(';')[0].trim().toLowerCase();
  return AUDIO_EXTENSIONS[base] || null;
}

// whisper prints one line per stretch of speech, and marks silence or noise in brackets: [BLANK_AUDIO], (music).
function cleanTranscript(output) {
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !/^\[.*\]$/.test(line) && !/^\(.*\)$/.test(line))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function run(program, args, timeout) {
  return new Promise((resolve, reject) => {
    execFile(program, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) reject(new Error(String(stderr || error.message).trim().split('\n').pop()));
      else resolve(stdout);
    });
  });
}

// { ok: true, text } or { ok: false, missing } / { ok: false, unsupported } / { ok: false, error }.
// language: a Whisper language code, or 'auto' to let it tell.
async function transcribe({ dataDir, audio, mimeType, language = 'auto' }) {
  const missing = voiceMissing(dataDir);
  if (missing) return { ok: false, missing };
  const extension = extensionFor(mimeType);
  if (!extension) return { ok: false, unsupported: mimeType };
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-voice-'));
  try {
    const input = path.join(folder, `voice${extension}`);
    const wav = path.join(folder, 'voice.wav');
    fs.writeFileSync(input, audio);
    await run('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', input, wav], CONVERT_TIMEOUT_MS);
    // -nt: no timestamps, -np: nothing but the text on stdout.
    const output = await run(whisperCli(), ['-m', modelPath(dataDir), '-f', wav, '-l', language, '-nt', '-np'], WHISPER_TIMEOUT_MS);
    return { ok: true, text: cleanTranscript(output) };
  } catch (error) {
    return { ok: false, error: error.message };
  } finally {
    fs.rmSync(folder, { recursive: true, force: true }); // the recording is not kept
  }
}

module.exports = { transcribe, voiceMissing, extensionFor, cleanTranscript, MODEL_FILE };
