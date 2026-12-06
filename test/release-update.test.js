'use strict';
// Updates of a Homebrew install (src/main/releaseUpdate.js): reading the repository and comparing versions.
const test = require('node:test');
const assert = require('node:assert');
const { repositoryOf, isNewer } = require('../src/main/releaseUpdate');

test('the repository comes from package.json', () => {
  assert.equal(repositoryOf({ repository: { url: 'https://github.com/someone/ORKESTRA' } }), 'someone/ORKESTRA');
  assert.equal(repositoryOf({ repository: 'git@github.com:someone/app.git' }), 'someone/app');
  assert.equal(repositoryOf({}), null);
});

test('versions are compared number by number', () => {
  assert.equal(isNewer('0.10.0', '0.9.3'), true);
  assert.equal(isNewer('v0.2.1', '0.2.0'), true);
  assert.equal(isNewer('0.2.0', '0.2.0'), false);
  assert.equal(isNewer('0.1.9', '0.2.0'), false);
  assert.equal(isNewer('1.0', '0.9.9'), true);
});
