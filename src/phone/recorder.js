'use strict';
// Voice messages on the phone. The mic button records the mic's samples with Web Audio into a WAV file; the Mac
// writes the recording out as text (main.js transcribe → voice.js, whisper.cpp on the Mac); the text lands in the box, to
// read and correct before sending. Loaded after chat.js; uses app, el, $, call and showToast from phone.js and
// drafts, growInput and updateComposerButtons from chat.js.

const MAX_RECORDING_MS = 3 * 60 * 1000;
const TARGET_RATE = 16000; // what whisper reads, and a third of what the phone records at: less to send
const BUFFER_SIZE = 4096;
// Quieter than this for the first moments, the mic is giving nothing at all, which the strip then says.
const NO_SOUND_LEVEL = 0.003;
const NO_SOUND_AFTER_MS = 1500;
const micChoice = { inputs: [], switchedFrom: null }; // what openMic saw, for the report
const recording = { active: false, context: null, stream: null, source: null, processor: null, chunks: [], loudest: 0, startedAt: 0, timer: null };

// The iPhone's MediaRecorder sent recordings of pure silence (every packet 4 bytes) from the Home Screen app,
// so the samples are taken straight from the mic with Web Audio and written into a WAV file here (wavFile).
async function startRecording() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!navigator.mediaDevices || !AudioContextClass) return showToast(translate('Bu tarayıcı ses kaydedemiyor.'));
  let stream;
  try {
    stream = await openMic();
  } catch {
    return showToast(translate('Mikrofon izni verilmedi.'));
  }
  const context = audioContextFor(AudioContextClass, stream);
  await context.resume();
  listenToMic(context, stream);
  watchTrack(stream.getAudioTracks()[0]);
  setRecordingShown(true);
  recording.timer = setInterval(tickRecording, 250);
}

// With CarPlay the iPhone hands a web app the car's mic, which records only zeros (seen: 12.7 s, every sample
// 0), so the phone's own mic is asked for by name when it is not the one given. The names can be read only
// after the first permission, hence the second ask.
async function openMic() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const inputs = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === 'audioinput');
  micChoice.inputs = inputs.map((device) => device.label);
  const builtIn = inputs.find((device) => /iphone|built-in|dahili/i.test(device.label));
  const given = stream.getAudioTracks()[0];
  if (!builtIn || !given || given.getSettings().deviceId === builtIn.deviceId) return stream;
  try {
    const own = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: builtIn.deviceId } } });
    for (const track of stream.getTracks()) track.stop();
    micChoice.switchedFrom = given.label;
    return own;
  } catch {
    return stream;
  }
}

// Made after the mic is open, at the mic's own rate when it tells it. Made before, on an iPhone with CarPlay,
// it ran at 48 kHz while the car's mic ran slower, and "ses deneme bir iki üç" came out as "sesta nema birkuk".
// A page that is recording may start audio without a fresh tap.
function audioContextFor(AudioContextClass, stream) {
  const track = stream.getAudioTracks()[0];
  const micRate = track && track.getSettings ? track.getSettings().sampleRate : null;
  if (micRate) {
    try {
      return new AudioContextClass({ sampleRate: micRate });
    } catch {}
  }
  return new AudioContextClass();
}

// mic → a processor that copies every buffer → a silent output (the processor runs only while connected to one).
function listenToMic(context, stream) {
  const source = context.createMediaStreamSource(stream);
  const processor = context.createScriptProcessor(BUFFER_SIZE, 1, 1);
  const silent = context.createGain();
  silent.gain.value = 0;
  processor.onaudioprocess = (event) => takeSamples(event.inputBuffer.getChannelData(0));
  source.connect(processor);
  processor.connect(silent);
  silent.connect(context.destination);
  Object.assign(recording, { active: true, context, stream, source, processor, chunks: [], loudest: 0, startedAt: Date.now() });
  const track = stream.getAudioTracks()[0];
  const micRate = track && track.getSettings ? track.getSettings().sampleRate : null;
  recording.report = { micRate, contextAtStart: context.state, sampleRate: context.sampleRate, buffers: 0, muteEvents: 0, inputs: micChoice.inputs, switchedFrom: micChoice.switchedFrom };
}

// The iPhone can hand over a mic that gives nothing: one held by another app or a call, or one it muted.
// What the track says about itself goes into the report for the Mac (sendReport).
function watchTrack(track) {
  if (!track) return;
  const settings = track.getSettings ? track.getSettings() : {};
  Object.assign(recording.report, { trackLabel: track.label, mutedAtStart: track.muted, readyState: track.readyState, enabled: track.enabled, settings });
  track.onmute = () => recording.report.muteEvents++;
}

function takeSamples(samples) {
  if (!recording.active) return;
  recording.report.buffers++;
  recording.chunks.push(new Float32Array(samples)); // copied: the browser fills the same buffer again
  let level = 0;
  for (const sample of samples) level = Math.max(level, Math.abs(sample));
  recording.loudest = Math.max(recording.loudest, level);
  showLevel(level);
}

// cancel: true drops the recording (the × button, or leaving the chat).
function stopRecording(cancel) {
  if (!recording.active) return;
  recording.active = false;
  clearInterval(recording.timer);
  const { chunks, context } = recording;
  if (!cancel) sendReport();
  releaseMic();
  setRecordingShown(false);
  if (cancel) return;
  if (!chunks.length) return showToast(translate('Mikrofondan ses gelmedi.'));
  transcribeRecording(wavFile(downsample(joinChunks(chunks), context.sampleRate, TARGET_RATE), TARGET_RATE), app.openId);
}

// What the phone saw during a recording (the mic, its rate, the audio's state), kept on the Mac next to the
// last recording, to find out why one came out silent or garbled (main.js voiceReport).
function sendReport() {
  const track = recording.stream.getAudioTracks()[0];
  const report = {
    ...recording.report,
    contextAtEnd: recording.context.state,
    mutedAtEnd: track ? track.muted : null,
    readyStateAtEnd: track ? track.readyState : null,
    seconds: (Date.now() - recording.startedAt) / 1000,
    loudest: recording.loudest,
    standalone: !!navigator.standalone,
    userAgent: navigator.userAgent,
  };
  call('voiceReport', report).catch(() => {});
}

// The phone's mic light goes off.
function releaseMic() {
  for (const track of recording.stream.getTracks()) track.stop();
  recording.source.disconnect();
  recording.processor.disconnect();
  recording.context.close();
}

function tickRecording() {
  const elapsed = Date.now() - recording.startedAt;
  const time = $('#recording-time');
  if (time) time.textContent = clock(recording.startedAt); // phone.js
  const label = $('.rec-label');
  const noSound = elapsed > NO_SOUND_AFTER_MS && recording.loudest < NO_SOUND_LEVEL;
  if (label) label.classList.toggle('no-sound', noSound);
  if (label) label.textContent = noSound ? translate('Mikrofondan ses gelmiyor') : translate('Kaydediliyor');
  if (elapsed >= MAX_RECORDING_MS) stopRecording(false);
}

function showLevel(level) {
  const fill = $('#recording-level');
  if (fill) fill.style.width = `${Math.min(100, Math.round(level * 250))}%`;
}

// ---------------------------------------------------------------- the WAV file

function joinChunks(chunks) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const samples = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    samples.set(chunk, offset);
    offset += chunk.length;
  }
  return samples;
}

// Each new sample is the average of the old ones it covers, which also keeps out the hiss that plain skipping
// would fold in. Works for 48 and 44.1 kHz alike.
function downsample(samples, fromRate, toRate) {
  if (fromRate <= toRate) return samples;
  const ratio = fromRate / toRate;
  const result = new Float32Array(Math.floor(samples.length / ratio));
  for (let index = 0; index < result.length; index++) {
    const first = Math.floor(index * ratio);
    const last = Math.min(samples.length, Math.floor((index + 1) * ratio));
    let sum = 0;
    for (let position = first; position < last; position++) sum += samples[position];
    result[index] = sum / Math.max(1, last - first);
  }
  return result;
}

// 16-bit mono PCM behind the 44-byte WAV header.
function wavFile(samples, sampleRate) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (offset, value) => [...value].forEach((character, index) => view.setUint8(offset + index, character.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true); // the size of this format part
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // bytes per second
  view.setUint16(32, 2, true); // bytes per sample
  view.setUint16(34, 16, true); // bits per sample
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) => view.setInt16(44 + index * 2, Math.max(-1, Math.min(1, sample)) * 32767, true));
  return new Blob([view.buffer], { type: 'audio/wav' });
}

// ---------------------------------------------------------------- the Mac

// Sends the recording to the Mac and puts the text after whatever is in the box already. If the user left the
// chat meanwhile, the text waits in that session's draft.
async function transcribeRecording(blob, sessionId) {
  const input = $('#composer-input');
  input.disabled = true;
  input.placeholder = translate('Yazıya dökülüyor…');
  try {
    const result = await call('transcribe', await toBase64(blob), blob.type);
    if (!result.ok) throw new Error(result.reason);
    if (!result.text) throw new Error(translate('Kayıtta konuşma bulunamadı.'));
    const before = input.isConnected ? input.value.trim() : (drafts.get(sessionId) || '').trim();
    const text = before ? `${before} ${result.text}` : result.text;
    if (input.isConnected) input.value = text;
    else drafts.set(sessionId, text);
  } catch (error) {
    showToast(error.message);
  }
  input.disabled = false;
  input.placeholder = translate('Prompt yaz…');
  growInput(input);
  updateComposerButtons();
}

function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || ''); // drops "data:audio/mp4;base64,"
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// ---------------------------------------------------------------- the strip shown while recording

// In the box's place while recording: × to drop it, the time, and ✓ to finish and write it out.
function recordingStrip() {
  const strip = el('div', 'recording-strip');
  const cancel = setIcon(el('button', 'rec-cancel'), 'close');
  cancel.type = 'button';
  cancel.setAttribute('aria-label', translate('Vazgeç'));
  cancel.onclick = () => stopRecording(true);
  const time = el('span', 'rec-time', '0:00');
  time.id = 'recording-time';
  const done = setIcon(el('button', 'rec-done'), 'check');
  done.type = 'button';
  done.setAttribute('aria-label', translate('Bitir'));
  done.onclick = () => stopRecording(false);
  const level = el('span', 'rec-level');
  const fill = el('span', 'rec-level-fill');
  fill.id = 'recording-level';
  level.appendChild(fill);
  strip.append(cancel, el('span', 'rec-dot'), time, el('span', 'rec-label'), level, done);
  return strip;
}

function setRecordingShown(shown) {
  const bar = $('.composer');
  if (bar) bar.classList.toggle('recording', shown);
  const time = $('#recording-time');
  if (time) time.textContent = '0:00';
  const label = $('.rec-label');
  if (label) label.textContent = translate('Kaydediliyor'); // here, as the language may have come after the strip
  if (label) label.classList.remove('no-sound');
  showLevel(0);
}
