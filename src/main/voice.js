'use strict';
// Voice messages from the phone, written out as text on this computer. The recording arrives as 16 kHz mono WAV (an
// old phone page's other format goes through macOS's afconvert), then is read by whisper.cpp (whisper-cli) with a
// model kept in the app's data folder. The audio never leaves the computer; only the last recording, and the last
// one with no speech in it, are kept. No Electron in here, like phoneServer.js.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const WHISPER_PATHS = ['/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli'];
const MODEL_FILE = 'ggml-large-v3-turbo-q5_0.bin'; // good with Turkish, quick on Apple Silicon, about 550 MB
// Used when the large one is not there: a server's two shared cores took 23 s for 11 s of speech even with this one.
const SMALL_MODEL_FILE = 'ggml-small-q5_1.bin';
const CONVERT_TIMEOUT_MS = 60 * 1000;
const AFCONVERT = '/usr/bin/afconvert'; // macOS only
const WHISPER_TIMEOUT_MS = 3 * 60 * 1000;
// The languages offered in Settings, as whisper's codes. 'auto' lets whisper tell, which goes wrong on short or
// noisy recordings (a car): Turkish taken for English comes out as nonsense.
const LANGUAGES = ['auto', 'tr', 'en'];
// Below this loudest sample (0..1) a recording holds no speech: a phone that recorded silence, or a mic
// left too far. Quiet speech close by still peaks well above it.
const SILENT_PEAK = 0.015;
const SHORTEST_SECONDS = 0.4;
// What whisper writes out for silence or noise, in place of speech (lowercase, without punctuation).
const MADE_UP_TEXTS = ['thank you', 'thanks for watching', 'altyazı mk', 'izlediğiniz için teşekkürler'];
// What the phone's browser records (iPhone: audio/mp4) and the file name afconvert needs to read it.
const AUDIO_EXTENSIONS = { 'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a', 'audio/aac': '.aac', 'audio/mpeg': '.mp3', 'audio/wav': '.wav' };
// Words said to Claude in Turkish speech that whisper would otherwise spell as Turkish ("komit", "puş"). Given to
// whisper as the text that came before, they make it write them as they are written in code.
const VOCABULARY = ['Claude', 'Podium', 'Orkestra', 'commit', 'push', 'pull', 'branch', 'merge', 'deploy', 'test', 'bug', 'fix', 'terminal', 'prompt', 'session', 'README'];
const MOST_NAMES = 20;

// whisper-cli: from Homebrew on the Mac; on Windows the one Settings downloads into the data folder
// (voiceInstall.js), whose release zip may put it one folder down (Release\whisper-cli.exe).
function whisperCli(dataDir, platform = process.platform) {
  if (platform !== 'win32') return WHISPER_PATHS.find((candidate) => fs.existsSync(candidate)) || null;
  const bin = path.join(dataDir, 'whisper', 'bin');
  const direct = path.join(bin, 'whisper-cli.exe');
  if (fs.existsSync(direct)) return direct;
  let folders = [];
  try {
    folders = fs.readdirSync(bin, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  } catch {
    return null;
  }
  const nested = folders.map((entry) => path.join(bin, entry.name, 'whisper-cli.exe')).find((file) => fs.existsSync(file));
  return nested || null;
}

function modelPath(dataDir) {
  const large = path.join(dataDir, 'whisper', MODEL_FILE);
  const small = path.join(dataDir, 'whisper', SMALL_MODEL_FILE);
  if (!fs.existsSync(large) && fs.existsSync(small)) return small;
  return large;
}

// What is missing before voice messages work ('whisper' or 'model'), or null when both are there.
function voiceMissing(dataDir) {
  if (!whisperCli(dataDir)) return 'whisper';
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

// The text says nothing whisper did not make up: "you", "you you", "Thank you." and the like.
function isMadeUp(text) {
  const plain = text.toLowerCase().replace(/[^\p{L}\s]/gu, '').replace(/\s+/g, ' ').trim();
  if (!plain) return true;
  if (plain.split(' ').every((word) => word === 'you')) return true;
  return MADE_UP_TEXTS.includes(plain);
}

// The text is only words of the prompt: on a recording with little in it, whisper may write its prompt back.
function echoesPrompt(text, prompt) {
  const wordsOf = (value) => value.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter(Boolean);
  const promptWords = new Set(wordsOf(prompt));
  const words = wordsOf(text);
  return words.length > 0 && words.every((word) => promptWords.has(word));
}

// The length in seconds and the loudest sample (0..1) of a 16-bit mono WAV, as afconvert writes it.
function measureWav(wav) {
  const data = wavSamples(wav);
  let loudest = 0;
  for (let offset = 0; offset + 1 < data.length; offset += 2) {
    loudest = Math.max(loudest, Math.abs(data.readInt16LE(offset)));
  }
  const sampleRate = wav.readUInt32LE(24);
  return { seconds: data.length / 2 / sampleRate, peak: loudest / 32768 };
}

// The bytes of the 'data' chunk. afconvert may put other chunks (FLLR) before it, so the chunks are walked.
function wavSamples(wav) {
  let offset = 12; // after "RIFF", the size and "WAVE"
  while (offset + 8 <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    if (id === 'data') return wav.subarray(offset + 8, Math.min(wav.length, offset + 8 + size));
    offset += 8 + size + (size % 2);
  }
  return Buffer.alloc(0);
}

// The last recording is kept too (last-voice), to listen to when the text came out wrong. Replaced each time.
function keepLast(dataDir, input) {
  const kept = path.join(dataDir, 'whisper', `last-voice${path.extname(input)}`);
  try {
    fs.copyFileSync(input, kept);
    fs.chmodSync(kept, 0o600);
  } catch {}
}

// A recording with no speech in it is kept, the last one only, so it can be listened to and looked into (why
// would a phone record silence?). It stays on this Mac, readable by the user only.
function keepSilent(dataDir, input, sound) {
  const kept = path.join(dataDir, 'whisper', `last-silent${path.extname(input)}`);
  try {
    fs.copyFileSync(input, kept);
    fs.chmodSync(kept, 0o600);
  } catch {}
  return { ok: false, silent: true, ...sound };
}

// To the 16 kHz mono WAV whisper reads. The phone and the window record exactly that (shared/micRecorder.js), so a
// WAV is used as it is on every system. Only another format (an old phone page) goes through the Mac's afconvert;
// elsewhere it does not get this far. `runProgram` is passed in by tests.
async function toWhisperWav(input, wav, runProgram = run) {
  if (path.extname(input) !== '.wav') return runProgram(AFCONVERT, ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', input, wav], CONVERT_TIMEOUT_MS);
  fs.copyFileSync(input, wav);
}

function run(program, args, timeout) {
  return new Promise((resolve, reject) => {
    execFile(program, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) reject(new Error(String(stderr || error.message).trim().split('\n').pop()));
      else resolve(stdout);
    });
  });
}

// whisper's starting prompt: the vocabulary, then the sessions' names (projects), each once.
function vocabularyPrompt(names = []) {
  const words = [...VOCABULARY];
  for (const name of names) {
    const plain = String(name || '').trim();
    if (plain && !words.includes(plain) && words.length < VOCABULARY.length + MOST_NAMES) words.push(plain);
  }
  return `${words.join(', ')}.`;
}

// { ok: true, text } or { ok: false, missing } / { ok: false, unsupported } / { ok: false, silent, seconds, peak }
// / { ok: false, error }.
// language: a Whisper language code, or 'auto' to let it tell. names: the open sessions' names, for the prompt.
async function transcribe({ dataDir, audio, mimeType, language = 'auto', names = [] }) {
  const missing = voiceMissing(dataDir);
  if (missing) return { ok: false, missing };
  const extension = extensionFor(mimeType);
  if (!extension) return { ok: false, unsupported: mimeType };
  if (extension !== '.wav' && !fs.existsSync(AFCONVERT)) return { ok: false, unsupported: mimeType };
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-voice-'));
  try {
    const input = path.join(folder, `voice${extension}`);
    const wav = path.join(folder, 'voice.wav');
    fs.writeFileSync(input, audio);
    await toWhisperWav(input, wav);
    keepLast(dataDir, input);
    const sound = measureWav(fs.readFileSync(wav));
    if (sound.seconds < SHORTEST_SECONDS || sound.peak < SILENT_PEAK) return keepSilent(dataDir, input, sound);
    // -nt: no timestamps, -np: nothing but the text on stdout.
    const prompt = vocabularyPrompt(names);
    const args = ['-m', modelPath(dataDir), '-f', wav, '-l', language, '-nt', '-np', '--prompt', prompt];
    const output = await run(whisperCli(dataDir), args, WHISPER_TIMEOUT_MS);
    const text = cleanTranscript(output);
    if (isMadeUp(text) || echoesPrompt(text, prompt)) return keepSilent(dataDir, input, sound);
    return { ok: true, text };
  } catch (error) {
    return { ok: false, error: error.message };
  } finally {
    fs.rmSync(folder, { recursive: true, force: true }); // the recording is not kept
  }
}

module.exports = { transcribe, voiceMissing, whisperCli, toWhisperWav, extensionFor, cleanTranscript, isMadeUp, measureWav, vocabularyPrompt, echoesPrompt, MODEL_FILE, LANGUAGES };
