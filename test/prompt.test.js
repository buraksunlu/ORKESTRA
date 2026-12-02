'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { draft } = require('../src/renderer/prompt');

// A screen row: what it shows, and what is left once dim (grey hint) cells are dropped.
const row = (text, typed = text) => ({ text, typed });
const RULE = '─'.repeat(40);

test('typed text in the prompt box is a draft', () => {
  assert.equal(draft([row('done'), row(RULE), row('❯ fix the tests'), row(RULE)]), 'fix the tests');
});

test("a suggested next prompt is drawn dim and is not a draft", () => {
  assert.equal(draft([row(RULE), row('❯ add the tests', '❯ '), row(RULE)]), '');
});

test('an empty box, the "Try" hint and a screen without a box give nothing', () => {
  assert.equal(draft([row(RULE), row('❯ '), row(RULE)]), '');
  assert.equal(draft([row(RULE), row('❯ Try "refactor app.js"'), row(RULE)]), '');
  assert.equal(draft([row('❯ 1. Yes'), row('  2. No')]), ''); // a menu, no rule above
});

test('typed text followed by a dim completion keeps only what was typed', () => {
  assert.equal(draft([row(RULE), row('❯ /comp act', '❯ /comp'), row(RULE)]), '/comp');
});
