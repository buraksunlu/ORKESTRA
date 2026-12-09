'use strict';
// Tests for the folder name Claude Code keeps a project's conversations under.
const test = require('node:test');
const assert = require('node:assert');
const { encodeProjectDir } = require('../src/main/history');

test('a Windows folder becomes the name Claude Code gives it: every non-alphanumeric character a dash', () => {
  assert.equal(encodeProjectDir('C:\\Users\\a\\proj'), 'C--Users-a-proj');
  assert.equal(encodeProjectDir('/Users/a/my.app'), '-Users-a-my-app');
});
