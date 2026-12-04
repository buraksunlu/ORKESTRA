'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { mergeLimits } = require('../src/main/limits');

const W = 1795778400; // a 5h window's reset time (unix seconds)
const T = 1795770000000; // a moment inside that window (ms)
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const rl = (five, fiveAt = W, seven = 22, sevenAt = W + 4 * 86400) => ({
  five_hour: { used_percentage: five, resets_at: fiveAt },
  seven_day: { used_percentage: seven, resets_at: sevenAt },
});

test('an idle session reporting an older, lower value for the same window does not pull the number down', () => {
  let L = mergeLimits(null, rl(89), 'active', T);
  L = mergeLimits(L, rl(51), 'idle', T + 5 * SECOND);
  assert.equal(L.five_hour.used_percentage, 89);
  L = mergeLimits(L, rl(81), 'idle', T + 20 * SECOND);
  assert.equal(L.five_hour.used_percentage, 89);
  L = mergeLimits(L, rl(90), 'active', T + 30 * SECOND);
  assert.equal(L.five_hour.used_percentage, 90);
});

test('a usage reset inside the same window brings the number down', () => {
  // The reset zeroes usage but keeps the window's reset time, so the drop arrives with the same resets_at.
  let L = mergeLimits(null, rl(10, W, 63), 'a', T);
  L = mergeLimits(L, rl(10, W, 63), 'b', T + 5 * SECOND);
  L = mergeLimits(L, rl(10, W, 2), 'a', T + 15 * SECOND);
  L = mergeLimits(L, rl(10, W, 2), 'b', T + 20 * SECOND);
  assert.equal(L.seven_day.used_percentage, 2);
});

test('a session that stopped reporting no longer holds the number up', () => {
  let L = mergeLimits(null, rl(10, W, 63), 'closed', T);
  L = mergeLimits(L, rl(10, W, 28), 'open', T + 5 * MINUTE);
  assert.equal(L.seven_day.used_percentage, 28);
});

test('a value saved by an older version, without per-session numbers, is replaced by the first live report', () => {
  const saved = { five_hour: { used_percentage: 6, resets_at: W }, seven_day: { used_percentage: 63, resets_at: W + 4 * 86400 } };
  const L = mergeLimits(saved, rl(6, W, 28), 'a', T);
  assert.equal(L.seven_day.used_percentage, 28);
});

test('a later reset time is a new window and replaces the old one, even with a lower value', () => {
  let L = mergeLimits(null, rl(97), 'a', T);
  L = mergeLimits(L, rl(3, W + 5 * 3600), 'b', T + 5 * SECOND);
  assert.equal(L.five_hour.used_percentage, 3);
  assert.equal(L.five_hour.resets_at, W + 5 * 3600);
  // a stale session still reporting the previous window is ignored
  L = mergeLimits(L, rl(97, W), 'a', T + 10 * SECOND);
  assert.equal(L.five_hour.used_percentage, 3);
});

test('each window is merged on its own; missing parts keep what was known', () => {
  let L = mergeLimits(null, rl(40, W, 20), 'a', T);
  L = mergeLimits(L, { five_hour: { used_percentage: 30, resets_at: W } }, 'b', T + 5 * SECOND);
  assert.equal(L.five_hour.used_percentage, 40);
  assert.equal(L.seven_day.used_percentage, 20);
  L = mergeLimits(L, rl(41, W, 25), 'a', T + 10 * SECOND);
  assert.equal(L.seven_day.used_percentage, 25);
});

test('values without a reset time are taken as they come', () => {
  const L = mergeLimits(rl(50), { five_hour: { used_percentage: 10 } }, 'a', T);
  assert.equal(L.five_hour.used_percentage, 10);
});
