'use strict';
// Voice messages in the window. The mic button on a pane's bar (or ⌘⇧R for the focused pane) records with the
// shared MicRecorder (shared/micRecorder.js); pressed again, the Mac writes the recording out as text with
// whisper, the same way as the phone's (main.js transcribe → voice.js), and the text is typed into that
// session's Claude Code prompt without Enter, to read and correct before sending. Esc drops the recording.
// While recording, a small level meter on the button shows that the mic hears the voice, its tooltip names the mic,
// and a mic that hears nothing at all is reported. Uses S, ork, toast, commands, getTerm and promptDraft from app.js.

const DICTATION_MAX_MS = 3 * 60 * 1000;
const SILENCE_WARN_MS = 2500; // this long from the start without a sound and the user is told the mic hears nothing
const HEARD_LEVEL = 0.01; // a buffer's loudest sample (0..1) above this counts as sound
const METER_STEPS = [0.15, 0.35, 0.55, 0.75]; // where each of the meter's four bars lights, on meterValue's scale
// The mic as it is, without the browser's echo cancelling and noise suppression: they blur the consonants whisper
// tells words by. Gain control stays, so a quiet voice still comes in loud enough.
const DICTATION_AUDIO = { echoCancellation: false, noiseSuppression: false, autoGainControl: true };
const dictation = { sessionId: null, stream: null, recorder: null, startedAt: 0, timer: null, writingId: null, level: 0, heardAny: false, micName: '', warned: false };

// The button for a pane's bar (flow.js); drawn again with the bar, so it reads the state each time.
function micButton(id) {
  const recordingHere = dictation.sessionId === id;
  const writingHere = dictation.writingId === id;
  const quiet = recordingHere && dictation.warned;
  const button = setIcon(el('button', `mbtn${recordingHere ? ' rec' : ''}${quiet ? ' quiet' : ''}${writingHere ? ' busy' : ''}`), 'mic', recordingHere ? clockSince(dictation.startedAt) : writingHere ? '…' : '');
  if (recordingHere) button.appendChild(levelMeter());
  button.dataset.id = id;
  button.title = recordingHere ? translate('Kaydediliyor: {mic} · tekrar bas: yazıya dök · Esc: vazgeç', { mic: dictation.micName || '?' }) : translate('Sesli mesaj · ⌘⇧R\nKonuş, tekrar bas: yazı prompt kutusuna gelir, Enter sende.');
  button.onclick = (event) => {
    event.stopPropagation();
    toggleDictation(id);
  };
  return button;
}

function toggleDictation(id) {
  if (dictation.writingId) return toast(translate('Önceki ses hâlâ yazıya dökülüyor.'));
  if (dictation.sessionId === id) return finishDictation();
  if (dictation.sessionId) cancelDictation();
  startDictation(id);
}

async function startDictation(id) {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: DICTATION_AUDIO });
  } catch {
    return toast(translate('Mikrofon izni yok: Sistem Ayarları → Gizlilik ve Güvenlik → Mikrofon → Orkestra.'), 6000);
  }
  const track = stream.getAudioTracks()[0];
  Object.assign(dictation, { sessionId: id, stream, startedAt: Date.now(), level: 0, heardAny: false, warned: false, micName: track ? track.label : '' });
  dictation.recorder = MicRecorder.record(stream, hearLevel);
  dictation.timer = setInterval(tickDictation, 250);
  redrawMicButtons();
}

function cancelDictation() {
  if (!dictation.sessionId) return;
  dictation.recorder.cancel();
  releaseDictationMic();
}

// Stops recording, so the Mac's mic light goes off.
function releaseDictationMic() {
  clearInterval(dictation.timer);
  for (const track of dictation.stream.getTracks()) track.stop();
  Object.assign(dictation, { sessionId: null, stream: null, recorder: null, timer: null });
  redrawMicButtons();
}

async function finishDictation() {
  const id = dictation.sessionId;
  const wav = dictation.recorder.finish();
  releaseDictationMic();
  if (!wav) return toast(translate('Mikrofondan ses gelmedi.'));
  dictation.writingId = id;
  redrawMicButtons();
  try {
    const result = await ork.call('transcribe', await MicRecorder.toBase64(wav), wav.type);
    if (!result.ok) toast(result.reason, 6000);
    else if (result.text) typeIntoPrompt(id, result.text);
  } finally {
    dictation.writingId = null;
    redrawMicButtons();
  }
}

// Typed into Claude Code's box like keys, after what is already there. Not while Claude asks something: keys
// would answer its question, so then the text goes to the clipboard instead.
function typeIntoPrompt(id, text) {
  const s = S.byId.get(id);
  if (!s || !s.alive || s.state === 'ask') {
    navigator.clipboard.writeText(text);
    return toast(translate('Oturum şu an yazı alamıyor; metin panoya kopyalandı.'), 5000);
  }
  ork.write(id, promptDraft(id) ? ` ${text}` : text);
  getTerm(id).term.focus();
}

function tickDictation() {
  warnIfSilent();
  const button = document.querySelector(`.mbtn[data-id="${CSS.escape(dictation.sessionId)}"]`);
  if (button) button.replaceWith(micButton(dictation.sessionId));
  if (Date.now() - dictation.startedAt >= DICTATION_MAX_MS) finishDictation();
}

// ---------------------------------------------------------------- the level meter

// Each recorded buffer's loudest sample (about 12 a second). The meter falls back slowly, like a VU meter, so a
// short word stays visible; it is drawn at once, between the clock's ticks.
function hearLevel(level) {
  dictation.level = Math.max(level, dictation.level * 0.8);
  if (level > HEARD_LEVEL) dictation.heardAny = true;
  const meter = document.querySelector('.mbtn.rec .mic-meter');
  if (meter) lightMeter(meter);
}

// 0..1 on a decibel scale, -50 dB to 0: speech sits in the middle instead of hugging the bottom.
function meterValue(level) {
  if (level <= 0) return 0;
  return Math.max(0, Math.min(1, 1 + (20 * Math.log10(level)) / 50));
}

function levelMeter() {
  const meter = el('span', 'mic-meter');
  for (let bar = 0; bar < METER_STEPS.length; bar++) meter.appendChild(el('i'));
  lightMeter(meter);
  return meter;
}

function lightMeter(meter) {
  const value = meterValue(dictation.level);
  meter.querySelectorAll('i').forEach((bar, index) => bar.classList.toggle('on', value >= METER_STEPS[index]));
}

// Told once, with the mic's name, when not a sound came since the start: the wrong input (a display, AirPods in
// their case) is the usual reason. Pauses while speaking are not silence of the mic.
function warnIfSilent() {
  if (dictation.warned || dictation.heardAny || Date.now() - dictation.startedAt < SILENCE_WARN_MS) return;
  dictation.warned = true;
  toast(translate('Mikrofondan ses gelmiyor ({mic}). Sistem Ayarları → Ses → Giriş’ten doğru mikrofonu seç.', { mic: dictation.micName || '?' }), 6000);
}

function redrawMicButtons() {
  for (const button of document.querySelectorAll('.mbtn')) button.replaceWith(micButton(button.dataset.id));
}

// "0:07" since `startedAt`.
function clockSince(startedAt) {
  const seconds = Math.floor((Date.now() - startedAt) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

// Esc while recording drops the recording. Caught before the terminal sees it: there Esc would stop Claude.
window.addEventListener(
  'keydown',
  (event) => {
    if (event.key !== 'Escape' || !dictation.sessionId) return;
    event.preventDefault();
    event.stopPropagation();
    cancelDictation();
  },
  true,
);

Object.assign(commands, {
  dictate: () => (S.focused ? toggleDictation(S.focused) : toast(translate('Önce bir oturuma odaklan.'))),
});
