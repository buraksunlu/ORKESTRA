'use strict';
// Tests for the translation core: Turkish text is the key, English comes from en.js, missing entries stay Turkish.
const test = require('node:test');
const assert = require('node:assert');
const I18n = require('../src/shared/i18n');

test('Turkish shows the key itself, English shows the mapped text', () => {
  I18n.setLanguage('tr');
  assert.equal(I18n.translate('Yeni oturum'), 'Yeni oturum');
  I18n.setLanguage('en');
  assert.equal(I18n.translate('Yeni oturum'), 'New session');
  I18n.setLanguage('tr');
});

test('placeholders are filled in both languages', () => {
  I18n.setLanguage('tr');
  assert.equal(I18n.translate('{filesCount} dosya', { filesCount: 3 }), '3 dosya');
  I18n.setLanguage('en');
  assert.equal(I18n.translate('{filesCount} dosya', { filesCount: 3 }), '3 files');
  I18n.setLanguage('tr');
});

test('a missing English entry falls back to the Turkish text, placeholders filled', () => {
  I18n.setLanguage('en');
  assert.equal(I18n.translate('Böyle bir çeviri yok {name}', { name: 'x' }), 'Böyle bir çeviri yok x');
  I18n.setLanguage('tr');
});

test('language, locale and resolving the system language', () => {
  I18n.setLanguage('en');
  assert.equal(I18n.language(), 'en');
  assert.equal(I18n.locale(), 'en-GB');
  I18n.setLanguage('tr');
  assert.equal(I18n.locale(), 'tr-TR');
  assert.equal(I18n.resolveLanguage('system', ['tr-TR']), 'tr');
  assert.equal(I18n.resolveLanguage('system', ['en-US']), 'en');
  assert.equal(I18n.resolveLanguage('system', []), 'en');
  assert.equal(I18n.resolveLanguage('tr', ['en-US']), 'tr');
  assert.equal(I18n.resolveLanguage('en', ['tr-TR']), 'en');
});

test('an English entry with one/other picks by the first number among the values', () => {
  I18n.setLanguage('en');
  assert.equal(I18n.translate('≡ kuyrukta {rest} iş', { rest: 1 }), '≡ 1 task in queue');
  assert.equal(I18n.translate('≡ kuyrukta {rest} iş', { rest: 3 }), '≡ 3 tasks in queue');
  assert.equal(I18n.translate('{name}  ({membersCount} oturum)', { name: 'Web', membersCount: 1 }), 'Web  (1 session)');
  I18n.setLanguage('tr');
  assert.equal(I18n.translate('≡ kuyrukta {rest} iş', { rest: 1 }), '≡ kuyrukta 1 iş');
});
