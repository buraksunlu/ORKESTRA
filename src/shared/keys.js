'use strict';
// Keyboard shortcuts and words on Windows. There, plain Ctrl+letter belongs to the terminal (Ctrl+C interrupts Claude, Ctrl+B is
// its background task, Ctrl+A/K/W edit the line), so every ⌘+letter of the Mac becomes Ctrl+Shift+letter and every
// ⌘⇧+letter Ctrl+Alt+Shift+letter. Digits and signs (⌘1, ⌘, ⌘+) stay on plain Ctrl. Used by the menu (main) and by
// the window's labels and key handling (a classic script, like i18n.js). Texts that say "Mac" say computer there.

const Keys = (() => {
  const isLetter = (key) => /^[A-Za-z]$/.test(key);

  // A menu accelerator as written for the Mac ('CmdOrCtrl+Shift+N') → the same shortcut on `platform`.
  function accelerator(macAccelerator, platform) {
    if (platform !== 'win32' || typeof macAccelerator !== 'string') return macAccelerator;
    const parts = macAccelerator.split('+');
    const key = parts[parts.length - 1] || '+';
    const shift = parts.includes('Shift');
    const alt = parts.includes('Alt');
    if (!isLetter(key)) return ['Ctrl', alt ? 'Alt' : null, shift ? 'Shift' : null, key].filter(Boolean).join('+');
    if (shift || alt) return `Ctrl+Alt+Shift+${key}`;
    return `Ctrl+Shift+${key}`;
  }

  const MAC_LEGEND = '⌘ Command · ⌃ Control · ⌥ Option · ⇧ Shift';

  // A text that names Mac keys ('Yeni oturum (⌘N)') as Windows names them ('Yeni oturum (Ctrl+Shift+N)').
  function windowsKeys(text) {
    if (typeof text !== 'string' || !/[⌘⌥⇧⌃]/.test(text)) return text;
    return text
      .replace(MAC_LEGEND, 'Ctrl · Alt · Shift')
      .replace(/⌘⇧([A-Za-z])/g, 'Ctrl+Alt+Shift+$1')
      .replace(/⌘⌥(\S)/g, 'Ctrl+Alt+$1')
      .replace(/⌘([A-Za-z])(?![a-z])/g, 'Ctrl+Shift+$1')
      .replace(/⌘(?=[^\s-])/g, 'Ctrl+')
      .replace(/⌘/g, 'Ctrl')
      .replace(/⌥/g, 'Alt+')
      .replace(/⇧/g, 'Shift+')
      .replace(/⌃/g, 'Ctrl+');
  }

  // "Mac" with a Turkish ending ('Mac’e') → "bilgisayar" with the ending that fits it ('bilgisayara').
  const TURKISH_ENDINGS = [
    [/Mac['’]ten\b/g, 'bilgisayardan'],
    [/Mac['’]te\b/g, 'bilgisayarda'],
    [/Mac['’]in\b/g, 'bilgisayarın'],
    [/Mac['’]e\b/g, 'bilgisayara'],
  ];

  // A text that says "Mac" for the computer Podium runs on, as a Windows user reads it: bilgisayar in Turkish, PC
  // in English. A sentence that starts with the word keeps its capital.
  function windowsWords(text, language) {
    if (typeof text !== 'string' || !/\bMac\b/.test(text)) return text;
    let result = text;
    if (language === 'tr') for (const [pattern, word] of TURKISH_ENDINGS) result = result.replace(pattern, word);
    result = result.replace(/\bMac\b/g, language === 'tr' ? 'bilgisayar' : 'PC');
    return result.replace(/(^|[.!?]\s+)bilgisayar/g, (whole, before) => `${before}Bilgisayar`);
  }

  // Whether a key press inside a terminal is the app's (its menu takes it) rather than Claude's.
  function appShortcut(event, platform) {
    if (platform !== 'win32') return !!event.metaKey;
    if (!event.ctrlKey) return false;
    return !!event.shiftKey || /^[0-9,=+-]$/.test(event.key);
  }

  // Whether a key press in a terminal is Windows' paste, plain Ctrl+V. Windows terminals paste with it, and Claude
  // Code there pastes images with Alt+V instead, so a screenshot pasted with Ctrl+V never arrived. The app's paste
  // takes it: text goes in as text, an image as the path of its saved copy. Read from `code`, so any layout counts.
  function windowsPaste(event, platform) {
    if (platform !== 'win32') return false;
    return event.code === 'KeyV' && !!event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey;
  }

  // Whether a click adds to a selection instead of replacing it.
  function commandClick(event, platform) {
    return platform === 'win32' ? !!event.ctrlKey : !!event.metaKey;
  }

  return { accelerator, windowsKeys, windowsWords, appShortcut, windowsPaste, commandClick };
})();

if (typeof module !== 'undefined') module.exports = Keys;
