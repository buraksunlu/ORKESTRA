'use strict';
// What the phone app may ask for (phoneServer.js lets through only these names) and how each is answered: reading
// the list and the chat, and driving sessions; nothing that touches files, folders or the app. Plain Node, no
// Electron: the window app (main.js) adds these to its own calls, and a server without a window can use them alone.
const fs = require('fs');
const path = require('path');
const voice = require('./voice');
const { chatLog } = require('./chatLog');
const { translate } = require('../shared/i18n');
const { cleanPhonePref } = require('./phonePrefs');

// deps: sessions() → the SessionManager (made after the app starts, hence a function), dataDir, push (phonePush.js),
// snapshot(), changed() (the workspace is saved soon), answerPermission(id, allow), voiceLanguage(),
// setPref(key, value) (a setting the phone's Settings page changed, already checked by phonePrefs.js).
function createPhoneCalls(deps) {
  const sessions = () => deps.sessions();
  return {
    snapshot: () => deps.snapshot(),
    // The conversation as the phone shows it (chatLog.js).
    chat: (id, maxItems) => {
      const s = sessions().sessions.get(id);
      return s ? chatLog(s.transcriptPath, maxItems) : [];
    },
    setModel: (id, options) => {
      const result = sessions().setModel(id, options || {});
      deps.changed();
      return result;
    },
    sendOrQueue: (id, text, urgent) => sessions().sendOrQueue(id, text, { urgent: !!urgent }),
    // Allow / Deny goes through deps.answerPermission, never straight to the terminal: on the Mac the window first
    // checks that Claude Code's permission dialog is really on screen (extras.js answerPermission).
    answerPermission: (id, allow) => deps.answerPermission(id, !!allow),
    // Claude's multiple-choice question, answered from the card (questions.js): unlike a permission, the hook
    // takes the answer, so nothing needs to be seen on the terminal screen first.
    // Not answerQuestion: the window has a call of that name for the Today card's question (main.js).
    answerClaudeQuestion: (id, picked) => sessions().answerQuestion(id, picked),
    ...queueCalls(sessions),
    transcribe: (base64Audio, mimeType) => transcribe(deps, base64Audio, mimeType),
    voiceReport: (report) => keepVoiceReport(deps.dataDir, report),
    pushKey: () => deps.push.publicKey(),
    pushSubscribe: (subscription, origin, greet) => deps.push.subscribe(subscription, origin, greet !== false),
    pushUnsubscribe: (endpoint) => deps.push.unsubscribe(endpoint),
    // Named apart from the window's own setPref, which takes any setting: this one takes only what phonePrefs.js allows.
    setPhonePref: (key, value) => {
      const cleaned = cleanPhonePref(key, value);
      if (cleaned.error) return { error: cleaned.error };
      deps.setPref(key, cleaned.value);
      return { ok: true };
    },
  };
}

function queueCalls(sessions) {
  return {
    enqueue: (id, text, front, notBefore, settings) => sessions().enqueue(id, text, { front: !!front, notBefore: notBefore || null, settings: settings || null }),
    configureQueued: (id, itemId, settings) => sessions().configureQueued(id, itemId, settings || {}),
    moveQueuedTo: (id, itemId, toIndex) => sessions().moveQueuedTo(id, itemId, toIndex),
    dequeue: (id, itemId) => sessions().dequeue(id, itemId),
    editQueued: (id, itemId, text) => sessions().editQueued(id, itemId, text),
    pauseQueue: (id, paused) => sessions().pauseQueue(id, paused),
    sendQueued: (id, force) => sessions().sendQueued(id, { force: !!force }),
    // ⑂: a queued job, or a prompt sent before, runs now in a copy of the conversation (sessions.js).
    forkQueued: (id, itemId) => sessions().forkQueued(id, itemId),
    forkPrompt: (id, text) => sessions().forkWithPrompt(id, text),
  };
}

// A voice message → its text with whisper (voice.js), or the reason it could not be read, in words for the user.
// The audio comes as base64 inside the call's JSON, so the phone server needs no route of its own for it.
async function transcribe(deps, base64Audio, mimeType) {
  const language = voice.LANGUAGES.includes(deps.voiceLanguage()) ? deps.voiceLanguage() : 'auto';
  const names = deps.sessions().list().map((s) => s.name); // project names, written as they are spelled
  const result = await voice.transcribe({ dataDir: deps.dataDir, audio: Buffer.from(String(base64Audio || ''), 'base64'), mimeType, language, names });
  if (result.ok) return result;
  // Windows downloads whisper from Settings; the Mac gets it from Homebrew. The model comes from Settings on both.
  if (result.missing === 'whisper' && process.platform === 'win32') return { ok: false, reason: translate('Sesli mesaj için gerekenler yok: Ayarlar → Telefon → Ses için gerekenleri indir.') };
  if (result.missing === 'whisper') return { ok: false, reason: translate('Sesli mesaj için Mac’e whisper-cpp kurulmalı: brew install whisper-cpp') };
  if (result.missing === 'model') return { ok: false, reason: translate('Sesli mesaj modeli yok: Ayarlar → Telefon → Ses için gerekenleri indir.') };
  if (result.unsupported) return { ok: false, reason: translate('Bu ses biçimi okunamıyor: {format}', { format: result.unsupported }) };
  // The length and loudness tell a recording the phone made silent from one that was only too quiet.
  if (result.silent) return { ok: false, reason: translate('Kayıtta konuşma duyulmadı ({seconds} sn, en yüksek ses %{peak}). Tekrar dene.', { seconds: result.seconds.toFixed(1), peak: Math.round(result.peak * 100) }) };
  return { ok: false, reason: translate('Ses yazıya dökülemedi: {error}', { error: result.error }) };
}

// What the phone saw while recording (recorder.js sendReport), kept next to the last recording. Only the last one.
function keepVoiceReport(dataDir, report) {
  const text = JSON.stringify(report, null, 2).slice(0, 8000);
  fs.mkdirSync(path.join(dataDir, 'whisper'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'whisper', 'last-voice-report.json'), text, { mode: 0o600 });
  return { ok: true };
}

module.exports = { createPhoneCalls };
