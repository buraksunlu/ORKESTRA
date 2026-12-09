'use strict';
// Keeps the English text complete: every translate('…') key and every Turkish text in index.html has an entry
// in en.js, en.js has no leftovers, and no Turkish text is left outside translate(...).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const english = require('../src/shared/en');

const ROOT = path.join(__dirname, '..');
const SOURCE_FOLDERS = ['src/main', 'src/renderer', 'src/phone', 'src/server'];
const TURKISH_LETTERS = /[çğıöşüÇĞİÖŞÜ]/;

function sourceFiles() {
  const files = [];
  for (const folder of SOURCE_FOLDERS) {
    for (const name of fs.readdirSync(path.join(ROOT, folder))) {
      if (name.endsWith('.js')) files.push(path.join(ROOT, folder, name));
    }
  }
  return files;
}

// The first argument of every translate('…') call, as the running code sees it (escapes resolved).
function translateKeys(source) {
  const keys = [];
  const call = /translate\(\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`[^`]*`)/g;
  for (const match of source.matchAll(call)) {
    const literal = match[1];
    if (literal.startsWith('`')) {
      keys.push({ template: literal });
      continue;
    }
    // Our own source, read as a JS string literal so escapes like \' and \n resolve as at runtime.
    keys.push({ key: vm.runInNewContext(literal) });
  }
  return keys;
}

// Text nodes and title / placeholder / aria-label values of index.html, trimmed: everything with words in it
// except the app's name. Turkish without Turkish letters ("Kaydet") counts too.
const NOT_TRANSLATED = new Set(['Podium', 'PODIUM', 'Claude Code orchestrator']);
function htmlTexts() {
  const html = fs.readFileSync(path.join(ROOT, 'src/renderer/index.html'), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '');
  const texts = [];
  for (const match of html.matchAll(/>([^<>]+)</g)) texts.push(match[1].trim());
  for (const match of html.matchAll(/\s(?:title|placeholder|aria-label)="([^"]*)"/g)) texts.push(match[1].trim());
  return texts.filter((text) => /[a-zçğıöşü]{2}/i.test(text) && !NOT_TRANSLATED.has(text));
}

function allKeys() {
  const keys = new Set(htmlTexts());
  for (const file of sourceFiles()) {
    for (const found of translateKeys(fs.readFileSync(file, 'utf8'))) if (found.key !== undefined) keys.add(found.key);
  }
  return keys;
}

test('keys are plain text, never templates', () => {
  const templates = [];
  for (const file of sourceFiles()) {
    for (const found of translateKeys(fs.readFileSync(file, 'utf8'))) if (found.template) templates.push(`${path.basename(file)}: ${found.template}`);
  }
  assert.deepEqual(templates, []);
});

test('every Turkish text has an English entry', () => {
  const missing = [...allKeys()].filter((key) => !(key in english));
  assert.deepEqual(missing, []);
});

test('en.js has no entry that nothing uses', () => {
  const used = allKeys();
  const unused = Object.keys(english).filter((key) => !used.has(key));
  assert.deepEqual(unused, []);
});

// Lines with Turkish letters outside comments must go through translate(). Allowed: the language names in the
// settings (each written in its own language), saved file names, search folding Turkish ı to i, and the vault
// note headings a new session's summary is made of (sessionContext.js), and the day note headings and the
// "açık:" field of a question line that the Bugün card reads (todayCard.js): data from notes, not app text;
// and the phrases whisper makes up for silence (voice.js), matched against its output, never shown.
test('no Turkish text is left outside translate()', () => {
  const allowed = [/'Türkçe'/, /'görsel\.png'/, /\.replace\(\/ı\/g, 'i'\)/, /^const SUMMARY_SECTIONS = /, /^const DAILY_SECTIONS = /, /\(\/\^\(açık\|open\):/, /^const MADE_UP_TEXTS = /];
  const leftovers = [];
  for (const file of sourceFiles()) {
    fs.readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, index) => {
        const code = line.trim();
        if (code.startsWith('//') || code.startsWith('*') || code.startsWith('/*')) return;
        const withoutComment = code.replace(/\s\/\/ .*$/, '');
        if (!TURKISH_LETTERS.test(withoutComment)) return;
        if (withoutComment.includes('translate(')) return;
        if (allowed.some((pattern) => pattern.test(withoutComment))) return;
        leftovers.push(`${path.basename(file)}:${index + 1}: ${code.slice(0, 90)}`);
      });
  }
  assert.deepEqual(leftovers, []);
});

// Main-process files run under require, where translate is not a global: each one must import it.
test('every main-process file that calls translate() imports it', () => {
  const missing = [];
  for (const file of sourceFiles().filter((name) => name.includes(`${path.sep}main${path.sep}`))) {
    const source = fs.readFileSync(file, 'utf8');
    if (!source.includes('translate(')) continue;
    if (!/const \{ translate \} = (require\('\.\.\/shared\/i18n'\)|I18n)|const translate = /.test(source)) missing.push(path.basename(file));
  }
  assert.deepEqual(missing, []);
});
