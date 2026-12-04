'use strict';
// The window's scripts share one global scope: a function or constant with the same name in two files makes
// the later file's one replace the other everywhere (the queue's ⚙ panel once broke this way).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const RENDERER = path.join(__dirname, '..', 'src', 'renderer');
// Top-level declarations only: they start at the beginning of a line.
const DECLARATION = /^(?:async\s+)?(?:function\s*\*?\s*|const\s+|let\s+|var\s+|class\s+)([A-Za-z_$][\w$]*)/gm;

test('no two renderer scripts declare the same top-level name', () => {
  const declaredIn = new Map();
  const clashes = [];
  for (const name of fs.readdirSync(RENDERER).filter((file) => file.endsWith('.js'))) {
    const source = fs.readFileSync(path.join(RENDERER, name), 'utf8');
    for (const match of source.matchAll(DECLARATION)) {
      const identifier = match[1];
      const earlier = declaredIn.get(identifier);
      if (earlier && earlier !== name) clashes.push(`${identifier}: ${earlier} and ${name}`);
      else declaredIn.set(identifier, name);
    }
  }
  assert.deepEqual(clashes, []);
});
