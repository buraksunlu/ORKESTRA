'use strict';
// Voice messages on the phone. Where Safari offers it, the mic button listens with the iPhone's own speech
// recognition (the keyboard's dictation): the words show while speaking and Turkish comes out right. Elsewhere,
// or when it refuses, it records with the shared MicRecorder (shared/micRecorder.js) into a WAV file and the Mac
// writes it out (main.js transcribe → voice.js, whisper.cpp). Either way the text lands in the box, to read and
// correct before sending. Loaded after chat.js; uses app, el, $, call and showToast from phone.js and drafts,
// growInput and updateComposerButtons from chat.js.

const MAX_RECORDING_MS = 3 * 60 * 1000;
// Quieter than this for the first moments, the mic is giving nothing at all, which the strip then says.
const NO_SOUND_LEVEL = 0.003;
const NO_SOUND_AFTER_MS = 1500;
const micChoice = { inputs: [], switchedFrom: null }; // what openMic saw, for the report
const recording = { active: false, stream: null, recorder: null, startedAt: 0, timer: null, report: null };
// The mic as it is, without echo cancelling and noise suppression, which blur the consonants whisper tells words
// by (the window's dictation records the same way). Gain control stays, so a quiet voice still comes in.
const WHISPER_AUDIO = { echoCancellation: false, noiseSuppression: false, autoGainControl: true };

// ---------------------------------------------------------------- the mic button

// The mic button: the iPhone's recognition while it works, whisper otherwise.
function startVoice() {
  if (SpeechRecognizer && !speech.unusable) return startListening();
  return startRecording();
}

// ✓, × and leaving the chat: ends whichever is running. cancel: true drops what was heard or recorded.
function stopVoice(cancel) {
  if (speech.active) return stopListening(cancel);
  stopRecording(cancel);
}

// ---------------------------------------------------------------- the iPhone's own recognition

const SpeechRecognizer = window.SpeechRecognition || window.webkitSpeechRecognition || null;
// unusable: it failed once on this page (no permission, no service), so the button records for whisper instead.
const speech = { active: false, recognizer: null, heard: '', sessionId: null, startedAt: 0, timer: null, cancelled: false, unusable: false };
// Errors after which it is not tried again on this page: the button falls back to whisper.
const SPEECH_BROKEN = ['not-allowed', 'service-not-allowed', 'audio-capture', 'network', 'language-not-supported'];

function startListening() {
  const recognizer = new SpeechRecognizer();
  recognizer.lang = speechLanguage();
  recognizer.continuous = true; // keeps listening through pauses until ✓
  recognizer.interimResults = true; // words show while speaking
  recognizer.onresult = (event) => hearResults(event.results);
  recognizer.onerror = (event) => speechFailed(event.error);
  recognizer.onend = speechEnded;
  Object.assign(speech, { active: true, recognizer, heard: '', sessionId: app.openId, startedAt: Date.now(), cancelled: false });
  try {
    recognizer.start();
  } catch {
    speech.active = false;
    speech.unusable = true;
    return startRecording();
  }
  setRecordingShown(true);
  const label = $('.rec-label');
  if (label) label.textContent = translate('Dinliyorum…');
  speech.timer = setInterval(tickListening, 250);
}

// The language set under Settings → voice message language, as the recognizer names it. "Otomatik" cannot be
// told to it, so the phone's own language is used, Turkish when that is neither.
function speechLanguage() {
  const chosen = app.prefs.voiceLanguage;
  if (chosen === 'en') return 'en-US';
  if (chosen === 'tr') return 'tr-TR';
  return /^en/i.test(navigator.language) ? 'en-US' : 'tr-TR';
}

// Everything heard so far: the finished phrases and the one still being spoken, in order.
function hearResults(results) {
  const phrases = [];
  for (const result of results) phrases.push(result[0].transcript.trim());
  speech.heard = phrases.filter(Boolean).join(' ');
  const label = $('.rec-label');
  if (label) label.textContent = lastWords(speech.heard) || translate('Dinliyorum…');
}

// The end of what was heard, so the newest words stay in view on the narrow strip.
function lastWords(text) {
  const SHOWN = 34;
  if (text.length <= SHOWN) return text;
  return `…${text.slice(-SHOWN)}`;
}

function speechFailed(error) {
  if (error === 'aborted') return; // × asked for it
  if (error === 'no-speech') return showToast(translate('Konuşma duyulmadı.'));
  if (!SPEECH_BROKEN.includes(error)) return showToast(translate('Ses tanıma durdu ({error}).', { error }));
  speech.unusable = true;
  showToast(translate('iPhone\'un ses tanıması açılamadı ({error}). Mikrofona yeniden basınca kayıt Mac\'te yazıya dökülür.', { error }), 6000);
}

function stopListening(cancel) {
  speech.cancelled = cancel;
  if (cancel) speech.recognizer.abort();
  else speech.recognizer.stop(); // the last phrase comes in, then onend
}

// It ended: by ✓, by ×, or by itself (a long silence, an error). What was heard goes into the box.
function speechEnded() {
  if (!speech.active) return;
  speech.active = false;
  clearInterval(speech.timer);
  setRecordingShown(false);
  if (speech.cancelled || !speech.heard) return;
  addToDraft(speech.heard, speech.sessionId);
}

function tickListening() {
  const time = $('#recording-time');
  if (time) time.textContent = clock(speech.startedAt); // phone.js
  if (Date.now() - speech.startedAt >= MAX_RECORDING_MS) stopListening(false);
}

// ---------------------------------------------------------------- recording for whisper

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
  const stream = await navigator.mediaDevices.getUserMedia({ audio: WHISPER_AUDIO });
  const inputs = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === 'audioinput');
  micChoice.inputs = inputs.map((device) => device.label);
  const builtIn = inputs.find((device) => /iphone|built-in|dahili/i.test(device.label));
  const given = stream.getAudioTracks()[0];
  if (!builtIn || !given || given.getSettings().deviceId === builtIn.deviceId) return stream;
  try {
    const own = await navigator.mediaDevices.getUserMedia({ audio: { ...WHISPER_AUDIO, deviceId: { exact: builtIn.deviceId } } });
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

// Sends the recording to the Mac; its text goes into the box (addToDraft).
async function transcribeRecording(blob, sessionId) {
  const input = $('#composer-input');
  input.disabled = true;
  input.placeholder = translate('Yazıya dökülüyor…');
  try {
    const result = await call('transcribe', await MicRecorder.toBase64(blob), blob.type);
    if (!result.ok) throw new Error(result.reason);
    if (!result.text) throw new Error(translate('Kayıtta konuşma bulunamadı.'));
    addToDraft(result.text, sessionId);
  } catch (error) {
    showToast(error.message);
  }
  input.disabled = false;
  input.placeholder = translate('Prompt yaz…');
  growInput(input);
  updateComposerButtons();
}

// Puts the text after whatever is in the box already. If the user left the chat meanwhile, the text waits in
// that session's draft.
function addToDraft(newText, sessionId) {
  const input = $('#composer-input');
  const inThisChat = input && input.isConnected && app.openId === sessionId;
  const before = inThisChat ? input.value.trim() : (drafts.get(sessionId) || '').trim();
  const text = before ? `${before} ${newText}` : newText;
  if (inThisChat) {
    input.value = text;
    growInput(input);
    updateComposerButtons();
  }
  drafts.set(sessionId, text);
}

// ---------------------------------------------------------------- the strip shown while recording

// In the box's place while recording: × to drop it, the time, and ✓ to finish and write it out.
function recordingStrip() {
  const strip = el('div', 'recording-strip');
  const cancel = setIcon(el('button', 'rec-cancel'), 'close');
  cancel.type = 'button';
  cancel.setAttribute('aria-label', translate('Vazgeç'));
  cancel.onclick = () => stopVoice(true);
  const time = el('span', 'rec-time', '0:00');
  time.id = 'recording-time';
  const done = setIcon(el('button', 'rec-done'), 'check');
  done.type = 'button';
  done.setAttribute('aria-label', translate('Bitir'));
  done.onclick = () => stopVoice(false);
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
