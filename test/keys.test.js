'use strict';
// Tests for keyboard shortcuts on Windows, where plain Ctrl+letter belongs to the terminal (Ctrl+C interrupts,
// Ctrl+B is Claude Code's background task): the Mac's ⌘ shortcuts move to Ctrl+Shift.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { accelerator, windowsKeys, windowsWords, appShortcut, windowsPaste, commandClick } = require('../src/shared/keys');

test('menu shortcuts: ⌘+letter becomes Ctrl+Shift+letter, ⌘⇧+letter Ctrl+Alt+Shift+letter, digits and signs stay on Ctrl', () => {
  assert.equal(accelerator('CmdOrCtrl+N', 'win32'), 'Ctrl+Shift+N');
  assert.equal(accelerator('CmdOrCtrl+C', 'win32'), 'Ctrl+Shift+C');
  assert.equal(accelerator('CmdOrCtrl+Shift+N', 'win32'), 'Ctrl+Alt+Shift+N');
  assert.equal(accelerator('CmdOrCtrl+1', 'win32'), 'Ctrl+1');
  assert.equal(accelerator('CmdOrCtrl+,', 'win32'), 'Ctrl+,');
  assert.equal(accelerator('CmdOrCtrl+Plus', 'win32'), 'Ctrl+Plus');
  assert.equal(accelerator('CmdOrCtrl+-', 'win32'), 'Ctrl+-');
  assert.equal(accelerator('CmdOrCtrl+Alt+3', 'win32'), 'Ctrl+Alt+3');
  assert.equal(accelerator(undefined, 'win32'), undefined);
});

test('menu shortcuts on the Mac are left as they are', () => {
  assert.equal(accelerator('CmdOrCtrl+N', 'darwin'), 'CmdOrCtrl+N');
  assert.equal(accelerator('CmdOrCtrl+Shift+N', 'darwin'), 'CmdOrCtrl+Shift+N');
});

test("no menu shortcut in main.js is a plain Ctrl+letter on Windows, and none collide", () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
  const literal = [...source.matchAll(/accelerator: (?:i < 9 \? )?key\(['`]([^'`]+)['`]\)/g)].map((match) => match[1].replace('${i}', '1').replace('${i + 1}', '1'));
  // The keys a user can change are written in shared/shortcuts.js; the menu takes them from there.
  const written = [...literal, ...require('../src/shared/shortcuts').COMMANDS.map((command) => command.accelerator)];
  assert.ok(literal.length > 5 && written.length > 15, 'the menu was found');
  const onWindows = written.map((item) => accelerator(item, 'win32'));
  for (const item of onWindows) assert.doesNotMatch(item, /^Ctrl\+[A-Z]$/, item);
  const unique = new Set(onWindows.filter((item) => item !== 'Ctrl+1' && item !== 'Ctrl+Alt+1'));
  assert.equal(unique.size, onWindows.filter((item) => item !== 'Ctrl+1' && item !== 'Ctrl+Alt+1').length);
});

test('labels in the window say Ctrl on Windows, matching the menu', () => {
  assert.equal(windowsKeys('Yeni oturum (⌘N)'), 'Yeni oturum (Ctrl+Shift+N)');
  assert.equal(windowsKeys('Değişiklikleri göster (⌘⇧D)'), 'Değişiklikleri göster (Ctrl+Alt+Shift+D)');
  assert.equal(windowsKeys('⌘1 – ⌘9'), 'Ctrl+1 – Ctrl+9');
  assert.equal(windowsKeys('Ayarlar (⌘,)'), 'Ayarlar (Ctrl+,)');
  assert.equal(windowsKeys('⌘⌥1'), 'Ctrl+Alt+1');
  assert.equal(windowsKeys('listeden ⌘-tık ile'), 'listeden Ctrl-tık ile');
  assert.equal(windowsKeys('⇧↵ yeni satır'), 'Shift+↵ yeni satır');
  assert.equal(windowsKeys('⌘ Command · ⌃ Control · ⌥ Option · ⇧ Shift'), 'Ctrl · Alt · Shift');
  assert.equal(windowsKeys('no keys here'), 'no keys here');
});

test('in the terminal, the app takes ⌘ on the Mac and Ctrl+Shift or Ctrl+digit on Windows; plain Ctrl+C stays with Claude', () => {
  assert.equal(appShortcut({ metaKey: true, key: 'k' }, 'darwin'), true);
  assert.equal(appShortcut({ ctrlKey: true, key: 'c' }, 'darwin'), false);
  assert.equal(appShortcut({ ctrlKey: true, key: 'c' }, 'win32'), false);
  assert.equal(appShortcut({ ctrlKey: true, key: 'b' }, 'win32'), false);
  assert.equal(appShortcut({ ctrlKey: true, shiftKey: true, key: 'K' }, 'win32'), true);
  assert.equal(appShortcut({ ctrlKey: true, key: '3' }, 'win32'), true);
  assert.equal(appShortcut({ ctrlKey: true, key: ',' }, 'win32'), true);
});

test('a click that adds to the selection: ⌘-click on the Mac, Ctrl-click on Windows', () => {
  assert.equal(commandClick({ metaKey: true }, 'darwin'), true);
  assert.equal(commandClick({ ctrlKey: true }, 'darwin'), false);
  assert.equal(commandClick({ ctrlKey: true }, 'win32'), true);
});

test('on Windows the texts say computer (bilgisayar / PC) where they say Mac, with Turkish endings fitted', () => {
  assert.equal(windowsWords('Claude çalışırken Mac uykuya geçmez.', 'tr'), 'Claude çalışırken bilgisayar uykuya geçmez.');
  assert.equal(windowsWords("Tailscale'i Mac'e ve telefona kur", 'tr'), 'Tailscale\'i bilgisayara ve telefona kur');
  assert.equal(windowsWords('Sesli mesaj için Mac’e whisper', 'tr'), 'Sesli mesaj için bilgisayara whisper');
  assert.equal(windowsWords("İzin penceresi Mac'in ekranında; Mac'te cevapla, Mac'ten gelir", 'tr'), 'İzin penceresi bilgisayarın ekranında; bilgisayarda cevapla, bilgisayardan gelir');
  assert.equal(windowsWords('Mac bağlı', 'tr'), 'Bilgisayar bağlı');
  assert.equal(windowsWords("The Mac has to be on. Podium listens only inside this Mac; the Mac's screen", 'en'), "The PC has to be on. Podium listens only inside this PC; the PC's screen");
  assert.equal(windowsWords('macOS and Machine stay', 'en'), 'macOS and Machine stay');
});

test("on Windows plain Ctrl+V in a terminal is the app's paste, so screenshots arrive; elsewhere it stays Claude's", () => {
  assert.equal(windowsPaste({ code: 'KeyV', ctrlKey: true }, 'win32'), true);
  assert.equal(windowsPaste({ code: 'KeyV', ctrlKey: true, shiftKey: true }, 'win32'), false); // the menu's paste
  assert.equal(windowsPaste({ code: 'KeyV', ctrlKey: true, altKey: true }, 'win32'), false);
  assert.equal(windowsPaste({ code: 'KeyC', ctrlKey: true }, 'win32'), false); // Ctrl+C still interrupts Claude
  assert.equal(windowsPaste({ code: 'KeyV', ctrlKey: true }, 'darwin'), false); // ⌃V on the Mac is Claude's
});
