'use strict';
// Keeps the twelve themes whole: every theme sets every token of the default, its terminal colours match its
// CSS, the window opens in its background, no accent takes a state colour's place, and every theme has its
// own section of style rules beyond its tokens.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { THEMES, terminalOptions } = require('../src/renderer/themes');

const ROOT = path.join(__dirname, '..');
const STYLES = fs.readFileSync(path.join(ROOT, 'src', 'shared', 'theme-tokens.css'), 'utf8');
const MAIN = fs.readFileSync(path.join(ROOT, 'src', 'main', 'main.js'), 'utf8');

// The custom properties set in the CSS block that starts with `selector {`.
function tokensOf(selector) {
  const start = STYLES.indexOf(`${selector} {`);
  assert.ok(start >= 0, `no block for ${selector}`);
  const block = STYLES.slice(start, STYLES.indexOf('}', start));
  const tokens = {};
  for (const match of block.matchAll(/(--[\w-]+):\s*([^;]+);/g)) tokens[match[1]] = match[2].trim();
  return tokens;
}

function themeTokens(id) {
  if (id === 'orkestra') return tokensOf(':root, [data-theme="orkestra"]');
  return tokensOf(`[data-theme="${id}"]`);
}

test('there are twelve themes and every one sets every token the default sets', () => {
  assert.equal(THEMES.length, 12);
  const defaultNames = Object.keys(themeTokens('orkestra')).filter((name) => !['--green', '--yellow', '--orange', '--red'].includes(name));
  for (const theme of THEMES) {
    const tokens = themeTokens(theme.id);
    const missing = defaultNames.filter((name) => !(name in tokens));
    assert.deepEqual(missing, [], `${theme.id} leaves out ${missing.join(', ')}`);
  }
});

test("a theme's terminal has the same background, text and cursor as its CSS", () => {
  for (const theme of THEMES) {
    const tokens = themeTokens(theme.id);
    const colors = terminalOptions(theme).theme;
    assert.equal(colors.background, tokens['--term-bg'], `${theme.id} background`);
    assert.equal(colors.foreground, tokens['--term-text'], `${theme.id} text`);
    assert.equal(colors.cursor, tokens['--accent'], `${theme.id} cursor`);
  }
});

test("the window opens in each theme's background", () => {
  for (const theme of THEMES) {
    const background = themeTokens(theme.id)['--bg'];
    assert.match(MAIN, new RegExp(`${theme.id}: '${background}'`), `${theme.id} window background`);
  }
});

test('no accent is one of the state colours', () => {
  const stateColors = ['--green', '--yellow', '--orange', '--red'].map((name) => themeTokens('orkestra')[name]);
  for (const theme of THEMES) assert.ok(!stateColors.includes(themeTokens(theme.id)['--accent']), theme.id);
});

// The seven newer themes change more than tokens: the window's texture, frames, shadows and headings.
test('each newer theme has its own style rules for the window and its preview card', () => {
  const rules = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'theme-styles.css'), 'utf8');
  for (const id of ['neon', 'paper', 'phosphor', 'glass', 'brutalist', 'blueprint', 'liquid']) {
    assert.ok(THEMES.some((theme) => theme.id === id), `${id} is in the list`);
    assert.match(rules, new RegExp(`:root\\[data-theme="${id}"\\]`), `${id} window rules`);
    assert.match(rules, new RegExp(`\\.st-theme\\[data-theme="${id}"\\]`), `${id} preview rules`);
  }
});
