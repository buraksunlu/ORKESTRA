'use strict';
// Podium's own shortcuts that the user can change (Settings → Shortcuts): each menu command's default key, the keys
// that stay fixed, and the checks for a new key. Accelerators are written the Mac's way ('CmdOrCtrl+Shift+N');
// keys.js turns them into Windows' keys. Used by the menu (main.js) and by the settings page (help.js), like keys.js.
// Holds no text: the commands' names live in help.js, so they are translated there.

const Shortcuts = (() => {
  // The menu commands a key can be changed for, in the order the settings page lists them.
  const COMMANDS = [
    { id: 'newSession', accelerator: 'CmdOrCtrl+N' },
    { id: 'temporarySession', accelerator: 'CmdOrCtrl+Shift+N' },
    { id: 'settings', accelerator: 'CmdOrCtrl+,' },
    { id: 'nextWaiting', accelerator: 'CmdOrCtrl+J' },
    { id: 'modelMenu', accelerator: 'CmdOrCtrl+Shift+M' },
    { id: 'broadcast', accelerator: 'CmdOrCtrl+Shift+B' },
    { id: 'diff', accelerator: 'CmdOrCtrl+Shift+D' },
    { id: 'queue', accelerator: 'CmdOrCtrl+Shift+L' },
    { id: 'compact', accelerator: 'CmdOrCtrl+Shift+K' },
    { id: 'dictate', accelerator: 'CmdOrCtrl+Shift+R' },
    { id: 'finder', accelerator: 'CmdOrCtrl+K' },
    { id: 'search', accelerator: 'CmdOrCtrl+Shift+F' },
    { id: 'saveSpace', accelerator: 'CmdOrCtrl+Shift+S' },
    { id: 'hidePane', accelerator: 'CmdOrCtrl+W' },
    { id: 'closeSession', accelerator: 'CmdOrCtrl+Shift+W' },
    { id: 'toggleSidebar', accelerator: 'CmdOrCtrl+B' },
  ];

  // Keys that stay as they are: ranges (⌘1–9, ⌘⌥1–9), editing, text size and the system's own menu items.
  // A new key may not take one of them.
  function fixedKeys(platform) {
    const fixed = [];
    for (let digit = 1; digit <= 9; digit++) {
      fixed.push({ id: 'focusIndex', accelerator: `CmdOrCtrl+${digit}` });
      fixed.push({ id: 'openSpace', accelerator: `CmdOrCtrl+Alt+${digit}` });
    }
    fixed.push(
      { id: 'copy', accelerator: 'CmdOrCtrl+C' },
      { id: 'paste', accelerator: 'CmdOrCtrl+V' },
      { id: 'selectAll', accelerator: 'CmdOrCtrl+A' },
      { id: 'fontSize', accelerator: 'CmdOrCtrl+0' },
    );
    if (platform === 'win32') {
      fixed.push({ id: 'devTools', accelerator: 'CmdOrCtrl+I' }); // Ctrl+Shift+I there
    } else {
      fixed.push(
        { id: 'quit', accelerator: 'CmdOrCtrl+Q' },
        { id: 'hide', accelerator: 'CmdOrCtrl+H' },
        { id: 'hide', accelerator: 'CmdOrCtrl+Alt+H' },
        { id: 'minimize', accelerator: 'CmdOrCtrl+M' },
        { id: 'reload', accelerator: 'CmdOrCtrl+R' },
        { id: 'fullScreen', accelerator: 'CmdOrCtrl+Ctrl+F' },
        { id: 'devTools', accelerator: 'CmdOrCtrl+Alt+I' },
      );
    }
    return fixed;
  }

  const defaultOf = (id) => {
    const command = COMMANDS.find((item) => item.id === id);
    return command ? command.accelerator : null;
  };

  // The key a command has now: the user's own (prefs.shortcuts) or the default.
  function acceleratorFor(id, custom) {
    if (custom && typeof custom[id] === 'string') return custom[id];
    return defaultOf(id);
  }

  // A key pressed while the settings page listens → an accelerator, or the reason it can't be one.
  // Mac: ⌘ is a must, so the key never belongs to Claude in the terminal. Windows: Ctrl+Shift+letter (written
  // 'CmdOrCtrl+letter', as keys.js reads it) or Ctrl+Alt+Shift+letter; Ctrl+Alt alone is AltGr on many keyboards.
  // The key comes from `code`, so ⌥ (which types @ or { on a Turkish keyboard) does not change the letter.
  function fromKeyEvent(event, platform) {
    const key = keyOf(event.code);
    if (!key) return { error: 'key' };
    if (platform === 'win32') return fromWindowsKeys(event, key);
    if (!event.metaKey) return { error: 'modifier' };
    const parts = ['CmdOrCtrl'];
    if (event.ctrlKey) parts.push('Ctrl');
    if (event.altKey) parts.push('Alt');
    if (event.shiftKey) parts.push('Shift');
    return { accelerator: [...parts, key].join('+') };
  }

  function fromWindowsKeys(event, key) {
    if (!event.ctrlKey || event.metaKey) return { error: 'modifier' };
    const isLetter = /^[A-Z]$/.test(key);
    if (!isLetter) {
      const parts = ['CmdOrCtrl'];
      if (event.altKey) parts.push('Alt');
      if (event.shiftKey) parts.push('Shift');
      return { accelerator: [...parts, key].join('+') };
    }
    if (!event.shiftKey) return { error: 'modifier' };
    if (event.altKey) return { accelerator: `CmdOrCtrl+Shift+${key}` };
    return { accelerator: `CmdOrCtrl+${key}` };
  }

  // Letters, digits and the comma: keys every keyboard has in the same place.
  function keyOf(code) {
    if (typeof code !== 'string') return null;
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (code === 'Comma') return ',';
    return null;
  }

  // The command or fixed key that already has `accelerator`, other than `id` itself: { id, fixed } or null.
  function conflictOf(accelerator, id, custom, platform) {
    for (const command of COMMANDS) {
      if (command.id !== id && acceleratorFor(command.id, custom) === accelerator) return { id: command.id, fixed: false };
    }
    const fixed = fixedKeys(platform).find((item) => item.accelerator === accelerator);
    return fixed ? { id: fixed.id, fixed: true } : null;
  }

  // What is kept of a saved prefs.shortcuts: known commands with a well-formed key that differs from the default
  // and that nothing else has. Checked against the whole set, so two commands may swap keys; when two want the
  // same key neither gets it. A dropped command goes back to its default, which may clash in turn, so the check
  // runs again until nothing more is dropped.
  const WELL_FORMED = /^CmdOrCtrl(\+Ctrl)?(\+Alt)?(\+Shift)?\+([A-Z0-9]|,)$/;
  function cleanCustom(value, platform) {
    const kept = {};
    if (!value || typeof value !== 'object') return kept;
    for (const command of COMMANDS) {
      const accelerator = value[command.id];
      if (typeof accelerator === 'string' && WELL_FORMED.test(accelerator) && accelerator !== command.accelerator) kept[command.id] = accelerator;
    }
    for (;;) {
      // All clashes are found before any is dropped, so of two that want one key neither stays.
      const clashing = Object.keys(kept).filter((id) => conflictOf(kept[id], id, kept, platform));
      if (!clashing.length) return kept;
      for (const id of clashing) delete kept[id];
    }
  }

  // prefs.shortcuts keeps one set of keys per system: { darwin: {...}, win32: {...} }, both written the Mac's way
  // (keys.js turns the Windows set into Windows' keys). Settings shows either set, whichever computer it runs on.
  const PLATFORMS = ['darwin', 'win32'];

  // The keys the user set for `platform`. An older save holds one flat set for both systems; it counts for each.
  function customFor(saved, platform) {
    if (!saved || typeof saved !== 'object') return {};
    const isPerPlatform = PLATFORMS.some((name) => name in saved);
    if (!isPerPlatform) return saved;
    return saved[platform] || {};
  }

  // A saved prefs.shortcuts cleaned for both systems, each against its own fixed keys.
  function cleanSaved(value) {
    const cleaned = {};
    for (const platform of PLATFORMS) cleaned[platform] = cleanCustom(customFor(value, platform), platform);
    return cleaned;
  }

  // 'CmdOrCtrl+Shift+N' → '⌘⇧N', the way Podium's texts write keys (keys.js turns them into Windows' names).
  function display(accelerator) {
    const parts = accelerator.split('+');
    const key = parts[parts.length - 1];
    const symbols = { CmdOrCtrl: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧' };
    return parts.slice(0, -1).map((part) => symbols[part]).join('') + key;
  }

  // A text that names default keys ('Ekrandan kaldır (⌘W)') with the user's keys instead. One pass, so two
  // commands that swapped keys are both named right.
  function renameKeys(text, custom) {
    if (typeof text !== 'string' || !custom || !text.includes('⌘')) return text;
    const renamed = new Map();
    for (const id of Object.keys(custom)) {
      const defaultKey = defaultOf(id);
      if (defaultKey) renamed.set(display(defaultKey), display(custom[id]));
    }
    if (!renamed.size) return text;
    // Longest first, so ⌘⇧N is tried before ⌘N would ever match a part of something longer.
    const names = [...renamed.keys()].sort((a, b) => b.length - a.length).map(escapeForPattern);
    const pattern = new RegExp(`(${names.join('|')})(?![A-Za-z0-9])`, 'g');
    return text.replace(pattern, (name) => renamed.get(name));
  }

  const escapeForPattern = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  return { COMMANDS, PLATFORMS, fixedKeys, acceleratorFor, fromKeyEvent, conflictOf, cleanCustom, customFor, cleanSaved, display, renameKeys };
})();

if (typeof module !== 'undefined') module.exports = Shortcuts;
