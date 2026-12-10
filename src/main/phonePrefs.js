'use strict';
// The settings the phone's Settings page may change (phoneCalls.js setPhonePref), and the values each may take:
// the same choices the window's Settings offer. Anything else is refused, so a phone never writes a folder path or
// turns the phone link itself off. Plain Node, shared by the window app and the server.
const { THEMES } = require('../renderer/themes');
const voice = require('./voice');

const ALLOWED_VALUES = {
  theme: THEMES.map((theme) => theme.id),
  language: ['system', 'tr', 'en'],
  voiceLanguage: voice.LANGUAGES,
  warnCtx: [30, 50, 75, 0], // 0: never warn
  autoResume: [true, false],
  keepAwake: [true, false],
};

const PHONE_PREF_KEYS = Object.keys(ALLOWED_VALUES);

// { value } when the phone may set `key` to `value`, else { error }.
function cleanPhonePref(key, value) {
  if (!PHONE_PREF_KEYS.includes(key)) return { error: `the phone cannot change ${key}` };
  if (!ALLOWED_VALUES[key].includes(value)) return { error: `${key} cannot be ${JSON.stringify(value)}` };
  return { value };
}

module.exports = { cleanPhonePref, PHONE_PREF_KEYS };
