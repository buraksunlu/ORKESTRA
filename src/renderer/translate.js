'use strict';
// Puts the window's fixed text (written in Turkish in index.html) into the chosen language, and switches the
// language while the app runs. Loaded after i18n.js; uses closeModelMenu, sidebarButtonTitle and the modals
// from app.js at call time.

const TRANSLATED_ATTRIBUTES = ['title', 'placeholder', 'aria-label'];

// Windows names keys its own way (shared/keys.js: ⌘N → Ctrl+Shift+N). translate() already gives Windows' names
// there (i18n.js); the fixed texts in index.html are turned once by useWindowsNames.
const IS_WINDOWS = typeof ork !== 'undefined' && ork.platform === 'win32';

// Every piece of fixed text that has an English entry: { node, attribute (null = the text itself), original, written }.
// `written` is what we last put there; when code has changed it since, that code owns the text and we leave it.
const staticTexts = [];

// Translates the text, keeping the whitespace around it (index.html indents its text).
function translateText(original, translateFunction) {
  const trimmed = original.trim();
  if (!trimmed) return original;
  const start = original.indexOf(trimmed);
  return original.slice(0, start) + translateFunction(trimmed) + original.slice(start + trimmed.length);
}

// Remembers the Turkish text of index.html. Called once at start, before any code changes the page.
function captureStaticTexts(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeValue.trim() in I18N_EN) staticTexts.push({ node, attribute: null, original: node.nodeValue, written: node.nodeValue });
  }
  for (const element of root.querySelectorAll('*')) {
    for (const attribute of TRANSLATED_ATTRIBUTES) {
      const value = element.getAttribute(attribute);
      if (value && value.trim() in I18N_EN) staticTexts.push({ node: element, attribute, original: value, written: value });
    }
  }
}

function translateStaticTexts() {
  for (const entry of staticTexts) {
    const current = entry.attribute ? entry.node.getAttribute(entry.attribute) : entry.node.nodeValue;
    if (current !== entry.written) continue;
    const translated = translateText(entry.original, translate);
    if (entry.attribute) entry.node.setAttribute(entry.attribute, translated);
    else entry.node.nodeValue = translated;
    entry.written = translated;
  }
}

// A key label (help's ⌘N, ⇧Tab) as this system names it.
function keyNames(text) {
  return IS_WINDOWS ? Keys.windowsKeys(text) : text;
}

// Windows: the page's key names as Windows names them, and computer where it says Mac. The fixed texts
// translateStaticTexts owns keep their record of what was written, so a later language switch still finds them.
function useWindowsNames(root) {
  const forWindows = (text) => Keys.windowsWords(Keys.windowsKeys(text), I18n.language());
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) node.nodeValue = forWindows(node.nodeValue);
  for (const element of root.querySelectorAll('*')) {
    for (const attribute of TRANSLATED_ATTRIBUTES) {
      const value = element.getAttribute(attribute);
      if (value) element.setAttribute(attribute, forWindows(value));
    }
  }
  for (const entry of staticTexts) entry.written = entry.attribute ? entry.node.getAttribute(entry.attribute) : entry.node.nodeValue;
}

// Switches the UI to `lang` ('tr' | 'en'). The caller re-renders the list, pane headers and bar afterwards
// (applySnapshot does). Terminals are not touched. Returns whether the language changed.
function applyLanguage(lang) {
  if (!lang || lang === I18n.language()) return false;
  I18n.setLanguage(lang);
  translateStaticTexts();
  closeModelMenu();
  for (const modal of [modalNew, modalBc, modalSpace, modalSearch]) if (modal.open) modal.hide();
  // Built once and kept while a session stays closed; removed so the next header render builds it in the new language.
  document.querySelectorAll('.pane-exited').forEach((node) => node.remove());
  sidebarButtonTitle();
  return true;
}

if (typeof module !== 'undefined') module.exports = { translateText };
