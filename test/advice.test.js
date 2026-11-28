'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { advise } = require('../src/renderer/advice');

const NOW = 1_800_000_000_000;
const warm = { seen: true, expiresAt: NOW / 1000 + 600 };
const cold = { seen: true, expiresAt: NOW / 1000 - 5 };

test('context fill sets the level', () => {
  assert.equal(advise(10, warm, NOW).level, 'fresh');
  assert.equal(advise(45, warm, NOW).level, 'ok');
  assert.equal(advise(65, warm, NOW).level, 'clear');
  assert.equal(advise(85, warm, NOW).level, 'new');
});

test('a cold cache with a sizeable context says /clear is cheaper', () => {
  assert.equal(advise(35, cold, NOW).level, 'cold');
  assert.equal(advise(20, cold, NOW).level, 'fresh'); // small context: re-sending it costs little
  assert.equal(advise(85, cold, NOW).level, 'new'); // a full context wins over the cache
});

test('warm cache reports minutes left; unknown cache is never called cold', () => {
  assert.equal(advise(35, warm, NOW).cacheLeftMin, 10);
  assert.equal(advise(35, null, NOW).level, 'fresh');
  assert.equal(advise(35, { seen: false }, NOW).level, 'fresh');
  assert.equal(advise(35, { seen: true, warm: false }, NOW).level, 'cold'); // no expiry: trust the flag
});

test('no context known: nothing to show', () => {
  assert.equal(advise(null, warm, NOW), null);
});
