'use strict';
// Voice messages: the formats the Mac can read, the cleaning of whisper's output, and the answer when a piece
// is missing. Writing out real speech needs whisper and its model, so that part is tried by hand.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { transcribe, extensionFor, cleanTranscript } = require('../src/main/voice');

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
