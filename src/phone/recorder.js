'use strict';
// Voice messages on the phone. The mic button records with the shared MicRecorder (shared/micRecorder.js) into
// a WAV file; the Mac writes it out as text (main.js transcribe → voice.js, whisper.cpp on the Mac); the text
// lands in the box, to read and correct before sending. Loaded after chat.js; uses app, el, $, call and
// showToast from phone.js and drafts, growInput and updateComposerButtons from chat.js.

const MAX_RECORDING_MS = 3 * 60 * 1000;
// Quieter than this for the first moments, the mic is giving nothing at all, which the strip then says.
const NO_SOUND_LEVEL = 0.003;
const NO_SOUND_AFTER_MS = 1500;
const micChoice = { inputs: [], switchedFrom: null }; // what openMic saw, for the report
const recording = { active: false, stream: null, recorder: null, startedAt: 0, timer: null, report: null };

async function startRecording() {
  if (!navigator.mediaDevices || !(window.AudioContext || window.webkitAudioContext)) return showToast(translate('Bu tarayıcı ses kaydedemiyor.'));
  let stream;
  try {
    stream = await openMic();
  } catch {
    return showToast(translate('Mikrofon izni verilmedi.'));
  }
  // The shared recorder (shared/micRecorder.js) makes its audio after the mic is open, at the mic's rate.
  const recorder = MicRecorder.record(stream, showLevel);
  Object.assign(recording, { active: true, stream, recorder, startedAt: Date.now() });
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

// The iPhone can hand over a mic that gives nothing: one held by another app or a call, or one it muted.
// What the track says about itself goes into the report for the Mac (sendReport).
function watchTrack(track) {
  recording.report = { muteEvents: 0, inputs: micChoice.inputs, switchedFrom: micChoice.switchedFrom };
  if (!track) return;
  const settings = track.getSettings ? track.getSettings() : {};
  Object.assign(recording.report, { micRate: settings.sampleRate || null, trackLabel: track.label, mutedAtStart: track.muted, readyState: track.readyState, enabled: track.enabled, settings });
  track.onmute = () => recording.report.muteEvents++;
}

// cancel: true drops the recording (the × button, or leaving the chat).
function stopRecording(cancel) {
  if (!recording.active) return;
  recording.active = false;
  clearInterval(recording.timer);
  if (!cancel) sendReport();
  const wav = cancel ? recording.recorder.cancel() : recording.recorder.finish();
  for (const track of recording.stream.getTracks()) track.stop(); // the phone's mic light goes off
  setRecordingShown(false);
  if (cancel) return;
  if (!wav) return showToast(translate('Mikrofondan ses gelmedi.'));
  transcribeRecording(wav, app.openId);
}

// What the phone saw during a recording (the mic, its rate, the audio's state), kept on the Mac next to the
// last recording, to find out why one came out silent or garbled (main.js voiceReport).
function sendReport() {
  const track = recording.stream.getAudioTracks()[0];
  const report = {
    ...recording.report,
    ...recording.recorder.info(),
    mutedAtEnd: track ? track.muted : null,
    readyStateAtEnd: track ? track.readyState : null,
    seconds: (Date.now() - recording.startedAt) / 1000,
    loudest: recording.recorder.loudest(),
    standalone: !!navigator.standalone,
    userAgent: navigator.userAgent,
  };
  call('voiceReport', report).catch(() => {});
}

function tickRecording() {
  const elapsed = Date.now() - recording.startedAt;
  const time = $('#recording-time');
  if (time) time.textContent = clock(recording.startedAt); // phone.js
  const label = $('.rec-label');
  const noSound = elapsed > NO_SOUND_AFTER_MS && recording.recorder.loudest() < NO_SOUND_LEVEL;
  if (label) label.classList.toggle('no-sound', noSound);
  if (label) label.textContent = noSound ? translate('Mikrofondan ses gelmiyor') : translate('Kaydediliyor');
  if (elapsed >= MAX_RECORDING_MS) stopRecording(false);
}

function showLevel(level) {
  const fill = $('#recording-level');
  if (fill) fill.style.width = `${Math.min(100, Math.round(level * 250))}%`;
}

// ---------------------------------------------------------------- the Mac

// Sends the recording to the Mac and puts the text after whatever is in the box already. If the user left the
// chat meanwhile, the text waits in that session's draft.
async function transcribeRecording(blob, sessionId) {
  const input = $('#composer-input');
  input.disabled = true;
  input.placeholder = translate('Yazıya dökülüyor…');
  try {
    const result = await call('transcribe', await MicRecorder.toBase64(blob), blob.type);
    if (!result.ok) throw new Error(result.reason);
    if (!result.text) throw new Error(translate('Kayıtta konuşma bulunamadı.'));
    const before = input.isConnected ? input.value.trim() : (drafts.get(sessionId) || '').trim();
    const text = before ? `${before} ${result.text}` : result.text;
    if (input.isConnected) input.value = text;
    drafts.set(sessionId, text);
  } catch (error) {
    showToast(error.message);
  }
  input.disabled = false;
  input.placeholder = translate('Prompt yaz…');
  growInput(input);
  updateComposerButtons();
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
