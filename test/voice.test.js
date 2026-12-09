'use strict';
// Voice messages: the formats the Mac can read, the cleaning of whisper's output, and the answer when a piece
// is missing. Writing out real speech needs whisper and its model, so that part is tried by hand.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { transcribe, extensionFor, cleanTranscript, isMadeUp, measureWav } = require('../src/main/voice');

test("the phone's recording formats map to files afconvert reads", () => {
  assert.equal(extensionFor('audio/mp4'), '.m4a');
  assert.equal(extensionFor('audio/mp4;codecs=mp4a.40.2'), '.m4a');
  assert.equal(extensionFor('audio/webm;codecs=opus'), null);
  assert.equal(extensionFor(undefined), null);
});

test("whisper's lines become one text, without its silence and noise marks", () => {
  const output = '\n [BLANK_AUDIO]\n Sandık açılınca hafif bir sallanma ekle,\n sonra commitle.\n (music)\n';
  assert.equal(cleanTranscript(output), 'Sandık açılınca hafif bir sallanma ekle, sonra commitle.');
});

test('without the model it says what is missing and runs nothing', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-voice-data-'));
  const result = await transcribe({ dataDir, audio: Buffer.from('x'), mimeType: 'audio/mp4' });
  assert.equal(result.ok, false);
  assert.ok(['whisper', 'model'].includes(result.missing));
});

// A 16-bit mono WAV like afconvert's, with an extra chunk before the samples.
function wavOf(samples, sampleRate = 16000) {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((sample, index) => data.writeInt16LE(sample, index * 2));
  const format = Buffer.alloc(24);
  format.write('fmt ', 0, 'ascii');
  format.writeUInt32LE(16, 4);
  format.writeUInt16LE(1, 8);
  format.writeUInt16LE(1, 10);
  format.writeUInt32LE(sampleRate, 12);
  format.writeUInt32LE(sampleRate * 2, 16);
  format.writeUInt16LE(2, 20);
  format.writeUInt16LE(16, 22);
  const filler = Buffer.concat([Buffer.from('FLLR', 'ascii'), Buffer.from([4, 0, 0, 0]), Buffer.alloc(4)]);
  const dataHead = Buffer.concat([Buffer.from('data', 'ascii'), Buffer.alloc(4)]);
  dataHead.writeUInt32LE(data.length, 4);
  const body = Buffer.concat([Buffer.from('WAVE', 'ascii'), format, filler, dataHead, data]);
  const head = Buffer.concat([Buffer.from('RIFF', 'ascii'), Buffer.alloc(4)]);
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

test('a recording is measured: its length and its loudest sample', () => {
  const silent = measureWav(wavOf(new Array(16000).fill(0)));
  assert.equal(silent.seconds, 1);
  assert.equal(silent.peak, 0);
  const speech = measureWav(wavOf(Array.from({ length: 8000 }, (_, index) => Math.round(9000 * Math.sin(index / 5)))));
  assert.equal(speech.seconds, 0.5);
  assert.ok(speech.peak > 0.25);
});

test("whisper's words for silence are not taken as a message", () => {
  assert.ok(isMadeUp('you you'));
  assert.ok(isMadeUp(' You. '));
  assert.ok(isMadeUp('Thank you.'));
  assert.ok(isMadeUp('Altyazı M.K.'));
  assert.ok(!isMadeUp('Testleri çalıştır, sonra commitle.'));
  assert.ok(!isMadeUp('you can commit it now'));
});

test('the small model is used only when the large one is missing', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const voice = require('../src/main/voice');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-model-'));
  fs.mkdirSync(path.join(folder, 'whisper'));
  const missingBefore = voice.voiceMissing(folder);
  fs.writeFileSync(path.join(folder, 'whisper', 'ggml-small-q5_1.bin'), '');
  const missingAfter = voice.voiceMissing(folder);
  if (missingBefore === 'whisper') return; // no whisper-cli on this machine: the model is never looked at
  assert.equal(missingBefore, 'model');
  assert.equal(missingAfter, null);
});

test('the prompt holds the vocabulary and each session name once', () => {
  const { vocabularyPrompt } = require('../src/main/voice');
  const prompt = vocabularyPrompt(['Weekboard', 'Weekboard', 'Orkestra', '', 'Crown-The-Pawn']);
  assert.match(prompt, /^Claude, Podium, Orkestra, commit/);
  assert.equal(prompt.split('Weekboard').length, 2);
  assert.equal(prompt.split('Orkestra').length, 2);
  assert.match(prompt, /Crown-The-Pawn\.$/);
});

test('a text made of prompt words only is taken for an echo of the prompt', () => {
  const { echoesPrompt, vocabularyPrompt } = require('../src/main/voice');
  const prompt = vocabularyPrompt(['Weekboard']);
  assert.equal(echoesPrompt('Claude, Orkestra, commit.', prompt), true);
  assert.equal(echoesPrompt('Weekboard', prompt), true);
  assert.equal(echoesPrompt('Weekboard’a commit at ve pushla.', prompt), false);
  assert.equal(echoesPrompt('', prompt), false);
});

test('on Windows whisper-cli.exe is found in the data folder, directly or one folder down (the release zip has Release/)', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { whisperCli } = require('../src/main/voice');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-bin-'));
  assert.equal(whisperCli(folder, 'win32'), null);
  const nested = path.join(folder, 'whisper', 'bin', 'Release');
  fs.mkdirSync(nested, { recursive: true });
  fs.writeFileSync(path.join(nested, 'whisper-cli.exe'), '');
  assert.equal(whisperCli(folder, 'win32'), path.join(nested, 'whisper-cli.exe'));
  fs.writeFileSync(path.join(folder, 'whisper', 'bin', 'whisper-cli.exe'), '');
  assert.equal(whisperCli(folder, 'win32'), path.join(folder, 'whisper', 'bin', 'whisper-cli.exe'));
});

test('a WAV recording goes to whisper as it is, without afconvert, on every system', async () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { toWhisperWav } = require('../src/main/voice');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-wav-'));
  const input = path.join(folder, 'voice.wav');
  fs.writeFileSync(input, 'RIFF-sample');
  const ran = [];
  await toWhisperWav(input, path.join(folder, 'out.wav'), (program) => ran.push(program));
  assert.deepEqual(ran, []);
  assert.equal(fs.readFileSync(path.join(folder, 'out.wav'), 'utf8'), 'RIFF-sample');
});
