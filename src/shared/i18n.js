'use strict';
// Translation for the UI: translate('Yeni oturum') gives the Turkish text in Turkish and its English entry from en.js
// in English. Works in the main process (require) and in the window (classic script after en.js), like layout.js.

const I18n = (() => {
  const english = typeof module !== 'undefined' ? require('./en') : I18N_EN;
  let current = 'tr';

  // '{count} dosya' with { count: 3 } -> '3 dosya'. Unknown names stay as they are, so a typo is visible.
  function fill(text, values) {
    if (!values) return text;
    return text.replace(/\{(\w+)\}/g, (whole, name) => (name in values ? String(values[name]) : whole));
  }

  // An English entry can be { one, other } for words that change with a count ("1 task", "3 tasks").
  // The count is the first number among the values.
  function pickPlural(entry, values) {
    if (typeof entry === 'string') return entry;
    const count = Object.values(values || {}).find((value) => typeof value === 'number');
    return count === 1 ? entry.one : entry.other;
  }

  // On Windows the texts name Windows' keys and say computer where they say Mac (keys.js). The phone's page has
  // neither `process` nor `ork`, and keeps the texts as they are.
  const onWindows = (typeof process !== 'undefined' && process.platform === 'win32') || (typeof ork !== 'undefined' && ork.platform === 'win32');
  function forThisSystem(text) {
    if (!onWindows) return text;
    const keys = typeof module !== 'undefined' ? require('./keys') : Keys; // Keys: the window's keys.js, loaded next
    return keys.windowsWords(keys.windowsKeys(text), current);
  }

  // Keys the user changed in Settings → Shortcuts: texts that name a default key ('Kuyruk (⌘⇧L)') name the new one.
  // Only the window sets them; the phone's page has no shortcuts.js.
  let userKeys = {};
  function setUserKeys(custom) {
    const next = custom || {};
    if (JSON.stringify(next) === JSON.stringify(userKeys)) return false;
    userKeys = next;
    return true;
  }
  function withUserKeys(text) {
    if (!Object.keys(userKeys).length) return text;
    const shortcuts = typeof module !== 'undefined' ? require('./shortcuts') : Shortcuts; // the window's shortcuts.js
    return shortcuts.renameKeys(text, userKeys);
  }

  function translate(turkish, values) {
    if (current === 'en' && turkish in english) return forThisSystem(withUserKeys(fill(pickPlural(english[turkish], values), values)));
    return forThisSystem(withUserKeys(fill(turkish, values)));
  }

  function setLanguage(lang) {
    current = lang === 'en' ? 'en' : 'tr';
  }

  const language = () => current;
  const locale = () => (current === 'en' ? 'en-GB' : 'tr-TR');

  // The language to show for a preference: 'tr' or 'en' as chosen; 'system' follows the Mac's first language.
  function resolveLanguage(preference, systemLanguages) {
    if (preference === 'tr' || preference === 'en') return preference;
    const first = (systemLanguages && systemLanguages[0]) || '';
    return first.toLowerCase().startsWith('tr') ? 'tr' : 'en';
  }

  return { translate, setLanguage, language, locale, resolveLanguage, setUserKeys };
})();

// In the window every script shares one global scope, so UI code calls translate(...) directly.
// Not `t`: dozens of functions already use `t` for a terminal, which would hide it.
if (typeof module !== 'undefined') module.exports = I18n;
else var translate = I18n.translate; // eslint-disable-line no-var
