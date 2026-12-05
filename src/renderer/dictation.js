'use strict';
// Voice messages in the window. The mic button on a pane's bar (or ⌘⇧R for the focused pane) records with the
// shared MicRecorder (shared/micRecorder.js); pressed again, the Mac writes the recording out as text with
// whisper, the same way as the phone's (main.js transcribe → voice.js), and the text is typed into that
// session's Claude Code prompt without Enter, to read and correct before sending. Esc drops the recording.
// Uses S, ork, toast, commands, getTerm and promptDraft from app.js.

const DICTATION_MAX_MS = 3 * 60 * 1000;
const dictation = { sessionId: null, stream: null, recorder: null, startedAt: 0, timer: null, writingId: null };

// The button for a pane's bar (flow.js); drawn again with the bar, so it reads the state each time.
function micButton(id) {
  const recordingHere = dictation.sessionId === id;
  const writingHere = dictation.writingId === id;
  const button = setIcon(el('button', `mbtn${recordingHere ? ' rec' : ''}${writingHere ? ' busy' : ''}`), 'mic', recordingHere ? clockSince(dictation.startedAt) : writingHere ? '…' : '');
  button.dataset.id = id;
  button.title = recordingHere ? translate('Kaydediliyor · tekrar bas: yazıya dök · Esc: vazgeç') : translate('Sesli mesaj · ⌘⇧R\nKonuş, tekrar bas: yazı prompt kutusuna gelir, Enter sende.');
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
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    return toast(translate('Mikrofon izni yok: Sistem Ayarları → Gizlilik ve Güvenlik → Mikrofon → Orkestra.'), 6000);
  }
  Object.assign(dictation, { sessionId: id, stream, recorder: MicRecorder.record(stream, null), startedAt: Date.now() });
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
  const button = document.querySelector(`.mbtn[data-id="${CSS.escape(dictation.sessionId)}"]`);
  if (button) button.replaceWith(micButton(dictation.sessionId));
  if (Date.now() - dictation.startedAt >= DICTATION_MAX_MS) finishDictation();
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
