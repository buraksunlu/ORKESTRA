'use strict';
// Tests for the JS scan that finds which conversation files mention a text (Windows has no /usr/bin/grep).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { scanFiles } = require('../src/main/search');

function fileWith(text) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ork-scan-'));
  const file = path.join(folder, 'c.jsonl');
  fs.writeFileSync(file, text);
  return file;
}

test('the scan returns the files that hold the text, ignoring case the way search does (Turkish İ/i too)', async () => {
  const hit = fileWith('{"text":"we said merhaba to the API"}\n');
  const miss = fileWith('{"text":"nothing here"}\n');
  const turkish = fileWith('{"text":"İSTANBUL deploy"}\n');
  assert.deepEqual(await scanFiles('Merhaba', [hit, miss]), [hit]);
  assert.deepEqual(await scanFiles('istanbul', [miss, turkish]), [turkish]);
});

test('a file that cannot be read is skipped, not an error', async () => {
  const hit = fileWith('needle');
  assert.deepEqual(await scanFiles('needle', [path.join(os.tmpdir(), 'ork-scan-missing.jsonl'), hit]), [hit]);
});
