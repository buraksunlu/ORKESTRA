'use strict';
// Tests for translating the window's fixed text: whitespace around the text survives, unknown text is left alone.
const test = require('node:test');
const assert = require('node:assert');
const { translateText } = require('../src/renderer/translate');

const english = { 'Yeni oturum': 'New session' };
const toEnglish = (text) => english[text] || text;

test('translates the text and keeps the indentation around it', () => {
  assert.equal(translateText('\n      Yeni oturum\n    ', toEnglish), '\n      New session\n    ');
});

test('text with no translation and blank text stay as they are', () => {
  assert.equal(translateText('  ⌘N ', toEnglish), '  ⌘N ');
  assert.equal(translateText('   ', toEnglish), '   ');
});
