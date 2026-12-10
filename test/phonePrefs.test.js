'use strict';
// The settings the phone may change (main/phonePrefs.js): only the agreed keys, each only to a value the window's
// own settings offer, so a phone can never write a folder path or anything the settings do not show.
const test = require('node:test');
const assert = require('node:assert');
const { cleanPhonePref, PHONE_PREF_KEYS } = require('../src/main/phonePrefs');

test('the phone may change exactly the agreed settings', () => {
  assert.deepEqual([...PHONE_PREF_KEYS].sort(), ['autoResume', 'keepAwake', 'language', 'theme', 'voiceLanguage', 'warnCtx']);
});

test('a value the settings offer is accepted', () => {
  assert.deepEqual(cleanPhonePref('theme', 'liquid'), { value: 'liquid' });
  assert.deepEqual(cleanPhonePref('language', 'system'), { value: 'system' });
  assert.deepEqual(cleanPhonePref('voiceLanguage', 'en'), { value: 'en' });
  assert.deepEqual(cleanPhonePref('warnCtx', 75), { value: 75 });
  assert.deepEqual(cleanPhonePref('warnCtx', 0), { value: 0 });
  assert.deepEqual(cleanPhonePref('keepAwake', false), { value: false });
  assert.deepEqual(cleanPhonePref('autoResume', true), { value: true });
});

test('any other key or value is refused', () => {
  assert.ok(cleanPhonePref('brainVault', '/Users/someone/vault').error);
  assert.ok(cleanPhonePref('phone', false).error);
  assert.ok(cleanPhonePref('theme', 'nope').error);
  assert.ok(cleanPhonePref('language', 'de').error);
  assert.ok(cleanPhonePref('warnCtx', 42).error);
  assert.ok(cleanPhonePref('warnCtx', '50').error);
  assert.ok(cleanPhonePref('keepAwake', 'yes').error);
});
