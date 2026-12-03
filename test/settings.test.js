'use strict';
// Tests for the settings window's pure parts: which panes follow the default font size.
const test = require('node:test');
const assert = require('node:assert');
const { fontTargets } = require('../src/renderer/settings');

test('panes with their own ⌘+/⌘− size keep it; the others follow the default', () => {
  assert.deepEqual(fontTargets({ a: 15 }, ['a', 'b']), ['b']);
  assert.deepEqual(fontTargets({}, ['a', 'diff:a']), ['a', 'diff:a']);
});
