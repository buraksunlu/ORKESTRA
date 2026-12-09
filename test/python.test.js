'use strict';
// Tests for finding a Python that really runs: python3 on the Mac, often only python on Windows, where python3 may
// be the Microsoft Store's stub that runs nothing.
const test = require('node:test');
const assert = require('node:assert');
const { findPython, withUtf8 } = require('../src/main/python');

test('the first of python3 and python that answers --version is used', () => {
  assert.equal(findPython({}, (program) => program === 'python3'), 'python3');
  assert.equal(findPython({}, (program) => program === 'python'), 'python');
  assert.equal(findPython({}, () => true), 'python3');
});

test('no Python that runs: null, so callers can say so instead of failing later', () => {
  assert.equal(findPython({}, () => false), null);
});

test('each candidate is asked for its version, with the PATH it is given', () => {
  const asked = [];
  findPython({ PATH: '/x' }, (program, args, env) => {
    asked.push([program, args, env.PATH]);
    return false;
  });
  assert.deepEqual(asked, [['python3', ['--version'], '/x'], ['python', ['--version'], '/x']]);
});

test('Python runs in UTF-8 mode, so Turkish letters print and read on Windows too', () => {
  assert.deepEqual(withUtf8({ PATH: '/x' }), { PATH: '/x', PYTHONUTF8: '1' });
});
