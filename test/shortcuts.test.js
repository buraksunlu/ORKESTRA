// Tests for the shortcuts the user can change (src/shared/shortcuts.js) and the menu that uses them (main.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Shortcuts = require('../src/shared/shortcuts');
const Keys = require('../src/shared/keys');

const press = (code, modifiers = {}) => ({ code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...modifiers });

test('a command has its default key until the user gives it another', () => {
  assert.equal(Shortcuts.acceleratorFor('queue', {}), 'CmdOrCtrl+Shift+L');
  assert.equal(Shortcuts.acceleratorFor('queue', { queue: 'CmdOrCtrl+Shift+Q' }), 'CmdOrCtrl+Shift+Q');
  assert.equal(Shortcuts.acceleratorFor('nope', {}), null);
});

test('on the Mac a new key needs ⌘ and is read from the key, not the character', () => {
  assert.deepEqual(Shortcuts.fromKeyEvent(press('KeyQ', { metaKey: true, shiftKey: true }), 'darwin'), { accelerator: 'CmdOrCtrl+Shift+Q' });
  assert.deepEqual(Shortcuts.fromKeyEvent(press('KeyE', { metaKey: true, altKey: true }), 'darwin'), { accelerator: 'CmdOrCtrl+Alt+E' });
  assert.deepEqual(Shortcuts.fromKeyEvent(press('KeyE', { metaKey: true, ctrlKey: true }), 'darwin'), { accelerator: 'CmdOrCtrl+Ctrl+E' });
  assert.deepEqual(Shortcuts.fromKeyEvent(press('Comma', { metaKey: true }), 'darwin'), { accelerator: 'CmdOrCtrl+,' });
  assert.deepEqual(Shortcuts.fromKeyEvent(press('KeyR', { ctrlKey: true }), 'darwin'), { error: 'modifier' }); // ⌃R is Claude's
  assert.deepEqual(Shortcuts.fromKeyEvent(press('Space', { metaKey: true }), 'darwin'), { error: 'key' });
});

test('on Windows a new key is Ctrl+Shift or Ctrl+Alt+Shift, written the way keys.js reads it', () => {
  const ctrlShiftQ = Shortcuts.fromKeyEvent(press('KeyQ', { ctrlKey: true, shiftKey: true }), 'win32');
  assert.deepEqual(ctrlShiftQ, { accelerator: 'CmdOrCtrl+Q' });
  assert.equal(Keys.accelerator(ctrlShiftQ.accelerator, 'win32'), 'Ctrl+Shift+Q');
  const ctrlAltShiftQ = Shortcuts.fromKeyEvent(press('KeyQ', { ctrlKey: true, altKey: true, shiftKey: true }), 'win32');
  assert.deepEqual(ctrlAltShiftQ, { accelerator: 'CmdOrCtrl+Shift+Q' });
  assert.equal(Keys.accelerator(ctrlAltShiftQ.accelerator, 'win32'), 'Ctrl+Alt+Shift+Q');
  assert.deepEqual(Shortcuts.fromKeyEvent(press('KeyQ', { ctrlKey: true }), 'win32'), { error: 'modifier' }); // Claude's
  assert.deepEqual(Shortcuts.fromKeyEvent(press('KeyQ', { ctrlKey: true, altKey: true }), 'win32'), { error: 'modifier' }); // AltGr
  assert.deepEqual(Shortcuts.fromKeyEvent(press('Digit5', { ctrlKey: true, shiftKey: true }), 'win32'), { accelerator: 'CmdOrCtrl+Shift+5' });
});

test('a key another command or a fixed key has is named as the conflict', () => {
  assert.deepEqual(Shortcuts.conflictOf('CmdOrCtrl+Shift+L', 'diff', {}, 'darwin'), { id: 'queue', fixed: false });
  assert.equal(Shortcuts.conflictOf('CmdOrCtrl+Shift+L', 'queue', {}, 'darwin'), null); // its own key
  assert.equal(Shortcuts.conflictOf('CmdOrCtrl+Shift+L', 'diff', { queue: 'CmdOrCtrl+Shift+Q' }, 'darwin'), null); // moved away
  assert.deepEqual(Shortcuts.conflictOf('CmdOrCtrl+3', 'diff', {}, 'darwin'), { id: 'focusIndex', fixed: true });
  assert.deepEqual(Shortcuts.conflictOf('CmdOrCtrl+Q', 'diff', {}, 'darwin'), { id: 'quit', fixed: true });
  assert.equal(Shortcuts.conflictOf('CmdOrCtrl+Q', 'diff', {}, 'win32'), null);
});

test('saved shortcuts keep only well-formed keys that differ from the default and clash with nothing', () => {
  const saved = {
    queue: 'CmdOrCtrl+Shift+Q',
    diff: 'CmdOrCtrl+Shift+Q', // the same as queue's new key
    compact: 'CmdOrCtrl+Shift+K', // its default
    search: 'Ctrl+R', // not a Podium key
    finder: 'CmdOrCtrl+C', // copy
    unknown: 'CmdOrCtrl+Shift+U',
  };
  assert.deepEqual(Shortcuts.cleanCustom(saved, 'darwin'), {}); // queue and diff both wanted ⌘⇧Q: neither gets it
  assert.deepEqual(Shortcuts.cleanCustom({ queue: 'CmdOrCtrl+Shift+Q' }, 'darwin'), { queue: 'CmdOrCtrl+Shift+Q' });
  // Two commands swap keys.
  const swapped = { finder: 'CmdOrCtrl+J', nextWaiting: 'CmdOrCtrl+K' };
  assert.deepEqual(Shortcuts.cleanCustom(swapped, 'darwin'), swapped);
  // compact takes diff's key, diff's own new key clashes with copy: diff goes back to ⌘⇧D, which compact now has.
  assert.deepEqual(Shortcuts.cleanCustom({ compact: 'CmdOrCtrl+Shift+D', diff: 'CmdOrCtrl+C' }, 'darwin'), {});
  assert.deepEqual(Shortcuts.cleanCustom(null, 'darwin'), {});
});

test('keys are written with the symbols Podium texts use', () => {
  assert.equal(Shortcuts.display('CmdOrCtrl+Shift+N'), '⌘⇧N');
  assert.equal(Shortcuts.display('CmdOrCtrl+Ctrl+Alt+E'), '⌘⌃⌥E');
  assert.equal(Shortcuts.display('CmdOrCtrl+,'), '⌘,');
});

test('texts that name a changed key name the new one, swapped keys included', () => {
  const custom = { hidePane: 'CmdOrCtrl+Shift+H', finder: 'CmdOrCtrl+J', nextWaiting: 'CmdOrCtrl+K' };
  assert.equal(Shortcuts.renameKeys('Ekrandan kaldır (⌘W)', custom), 'Ekrandan kaldır (⌘⇧H)');
  assert.equal(Shortcuts.renameKeys('Oturumu kapat (⌘⇧W)', custom), 'Oturumu kapat (⌘⇧W)');
  assert.equal(Shortcuts.renameKeys('⌘K geçiş, ⌘J bekleyen', custom), '⌘J geçiş, ⌘K bekleyen');
  assert.equal(Shortcuts.renameKeys('Oturuma geç (⌘1 – ⌘9)', custom), 'Oturuma geç (⌘1 – ⌘9)');
  assert.equal(Shortcuts.renameKeys('Yeni oturum (⌘N)', {}), 'Yeni oturum (⌘N)');
});

// The menu takes every changeable command's key from Shortcuts, so a change in Settings reaches it.
test('the menu asks Shortcuts for every changeable command', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
  const missing = Shortcuts.COMMANDS.filter((command) => !main.includes(`shortcut('${command.id}')`)).map((command) => command.id);
  assert.deepEqual(missing, []);
});

test('translated texts name the keys the user chose', () => {
  const I18n = require('../src/shared/i18n');
  // On Windows translate() names Windows' keys (keys.js), so the expected text is named the same way there.
  const asThisSystemNamesIt = (text) => (process.platform === 'win32' ? Keys.windowsKeys(text) : text);
  I18n.setLanguage('tr');
  assert.equal(I18n.setUserKeys({ hidePane: 'CmdOrCtrl+Shift+H' }), true);
  assert.equal(I18n.setUserKeys({ hidePane: 'CmdOrCtrl+Shift+H' }), false); // nothing changed
  assert.equal(I18n.translate('Ekrandan kaldır (⌘W)'), asThisSystemNamesIt('Ekrandan kaldır (⌘⇧H)'));
  I18n.setUserKeys({});
  assert.equal(I18n.translate('Ekrandan kaldır (⌘W)'), asThisSystemNamesIt('Ekrandan kaldır (⌘W)'));
});

test('each system keeps its own keys, and an older flat save counts for both', () => {
  const saved = { darwin: { queue: 'CmdOrCtrl+Shift+Q' }, win32: { queue: 'CmdOrCtrl+Shift+U' } };
  assert.deepEqual(Shortcuts.customFor(saved, 'darwin'), { queue: 'CmdOrCtrl+Shift+Q' });
  assert.deepEqual(Shortcuts.customFor(saved, 'win32'), { queue: 'CmdOrCtrl+Shift+U' });
  assert.deepEqual(Shortcuts.customFor({ darwin: { queue: 'CmdOrCtrl+Shift+Q' } }, 'win32'), {});
  const flat = { queue: 'CmdOrCtrl+Shift+Q' };
  assert.deepEqual(Shortcuts.customFor(flat, 'darwin'), flat);
  assert.deepEqual(Shortcuts.customFor(flat, 'win32'), flat);
  assert.deepEqual(Shortcuts.customFor(null, 'darwin'), {});
});

test('a save is cleaned per system, against that system\'s fixed keys', () => {
  // ⌘Q quits on the Mac, so it is dropped there; on Windows the same key (Ctrl+Shift+Q) is free.
  const saved = { darwin: { finder: 'CmdOrCtrl+Q' }, win32: { finder: 'CmdOrCtrl+Q' } };
  assert.deepEqual(Shortcuts.cleanSaved(saved), { darwin: {}, win32: { finder: 'CmdOrCtrl+Q' } });
  assert.deepEqual(Shortcuts.cleanSaved({ queue: 'CmdOrCtrl+Shift+Q' }), { darwin: { queue: 'CmdOrCtrl+Shift+Q' }, win32: { queue: 'CmdOrCtrl+Shift+Q' } });
  assert.deepEqual(Shortcuts.cleanSaved(undefined), { darwin: {}, win32: {} });
});
