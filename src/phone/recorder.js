'use strict';
// Voice messages on the phone. The mic button records with the browser's MediaRecorder; the Mac writes the
// recording out as text (main.js transcribe → voice.js, whisper.cpp on the Mac); the text lands in the box, to
// read and correct before sending. Loaded after chat.js; uses app, el, $, call and showToast from phone.js and
// drafts, growInput and updateComposerButtons from chat.js.

const MAX_RECORDING_MS = 3 * 60 * 1000;
// The iPhone records audio/mp4, which the Mac can read; webm is only a last try on other browsers.
const RECORDING_TYPES = ['audio/mp4', 'audio/webm'];
const recording = { recorder: null, chunks: [], startedAt: 0, timer: null, cancelled: false };

async function startRecording() {
  if (!navigator.mediaDevices || !window.MediaRecorder) return showToast(translate('Bu tarayıcı ses kaydedemiyor.'));
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    return showToast(translate('Mikrofon izni verilmedi.'));
  }
  const mimeType = RECORDING_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  recording.recorder = recorder;
  recording.chunks = [];
  recording.cancelled = false;
  recording.startedAt = Date.now();
  recorder.ondataavailable = (event) => {
    if (event.data.size) recording.chunks.push(event.data);
  };
  recorder.onstop = () => finishRecording(stream, recorder.mimeType);
  recorder.start();
  setRecordingShown(true);
  recording.timer = setInterval(tickRecording, 250);
}

// cancel: true drops the recording (the × button, or leaving the chat).
function stopRecording(cancel) {
  if (!recording.recorder || recording.recorder.state === 'inactive') return;
  recording.cancelled = cancel;
  recording.recorder.stop();
}

function tickRecording() {
  const elapsed = Date.now() - recording.startedAt;
  const time = $('#recording-time');
  if (time) time.textContent = clock(recording.startedAt); // phone.js
  if (elapsed >= MAX_RECORDING_MS) stopRecording(false);
}

function finishRecording(stream, mimeType) {
  for (const track of stream.getTracks()) track.stop(); // the phone's mic light goes off
  clearInterval(recording.timer);
  const chunks = recording.chunks;
  recording.recorder = null;
  recording.chunks = [];
  setRecordingShown(false);
  if (recording.cancelled || !chunks.length) return;
  transcribeRecording(new Blob(chunks, { type: mimeType }), app.openId);
}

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
  strip.append(cancel, el('span', 'rec-dot'), time, el('span', 'rec-label'), done);
  return strip;
}

function setRecordingShown(shown) {
  const bar = $('.composer');
  if (bar) bar.classList.toggle('recording', shown);
  const time = $('#recording-time');
  if (time) time.textContent = '0:00';
  const label = $('.rec-label');
  if (label) label.textContent = translate('Kaydediliyor'); // here, as the language may have come after the strip
}
