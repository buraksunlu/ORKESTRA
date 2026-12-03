# Settings window and language option Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One settings window (⚙ / ⌘,) holding the app's preferences, and the whole UI in Turkish or English.

**Architecture:** A shared `I18n` module (works under `require` and as a classic `<script>`, like `layout.js`) maps
Turkish UI strings to English through `src/shared/en.js`; the Turkish text itself is the key. The main process
resolves the `language` preference and sends the resolved language in every state snapshot; the renderer
re-translates static HTML and re-renders on change, without reloading. The settings window is a data-driven list.

**Tech Stack:** Electron 45, plain JS (no bundler), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-03-ayarlar-ve-dil-design.md`

## Global Constraints

- Keys are plain string literals of the Turkish text: `translate('Yeni oturum')`; values via `{name}` placeholders: `translate('{count} dosya', { count })`. Never a template literal as key.
- A missing English entry shows the Turkish text.
- Language preference `language`: `'system' | 'tr' | 'en'`, default `'system'`; system = `tr` when `app.getPreferredSystemLanguages()[0]` starts with `tr`, else `en`.
- Time/date formatting uses `I18n.locale()`: `'tr-TR'` or `'en-GB'`.
- Switching language never touches terminals, sessions or queues; no window reload.
- Code comments English; readability rules from the user's CLAUDE.md; commit only when the user asks.

## Review Focus

- Switching language while a popover or modal is open: it closes, nothing stays half-translated (Task 2 test).
- A string with a placeholder translated with the value in it (`{count}`) in both languages (Task 1 test).
- Switching back to Turkish restores static HTML text from the stored original, not from English (Task 2 test).
- `'system'` on a Turkish and on a non-Turkish Mac (Task 1 test of `resolveLanguage`).
- Font size change skips panes with their own ⌘+/⌘− size (Task 3 test).

---

### Task 1: Translation core

**Files:**
- Create: `src/shared/i18n.js`, `src/shared/en.js`
- Test: `test/i18n.test.js`

**Interfaces:**
- Produces: global/exported `I18n = { translate(turkish, values?) -> string, setLanguage('tr'|'en'), language() -> 'tr'|'en', locale() -> 'tr-TR'|'en-GB', resolveLanguage(pref, systemLanguages: string[]) -> 'tr'|'en' }`; `en.js` exports/defines `I18N_EN` (object Turkish → English). In the renderer `translate` is also a global.

- [ ] **Step 1: Tests** — `translate('Yeni oturum')` is `'Yeni oturum'` in tr and `'New session'` in en; `translate('{count} dosya', { count: 3 })` → `'3 dosya'` / `'3 files'`; unknown key in en returns the Turkish with placeholders filled; `resolveLanguage('system', ['tr-TR'])` → `'tr'`, `(['en-US'])` → `'en'`, `([])` → `'en'`, `resolveLanguage('tr', ['en-US'])` → `'tr'`.
- [ ] **Step 2:** run `node --test test/i18n.test.js`, expect FAIL (module missing).
- [ ] **Step 3:** implement both files; `en.js` starts with the entries the tests need.
- [ ] **Step 4:** run again, expect PASS.

### Task 2: Language preference end to end

**Files:**
- Modify: `src/main/main.js` (PREF_DEFAULTS, `setPref`, snapshot, `menu()`, `updateTray()`), `src/renderer/index.html` (script tags for `../shared/en.js`, `../shared/i18n.js` before `layout.js`), `src/renderer/app.js` (boot, state handler)
- Create: `src/renderer/translate.js` (static HTML translation + `relabelAll()`)
- Test: `test/translate.test.js` (pure part), hidden-window check

**Interfaces:**
- Consumes: `I18n` from Task 1.
- Produces: snapshot field `lang` ('tr'|'en'); `prefs.language`; renderer `translateStatic(root)` (stores originals in a `WeakMap` node → { text, attrs }) and `applyLanguage(lang)` (sets I18n, `translateStatic(document.body)`, closes popovers/modals except settings, `renderList()`, `renderHead` for visible, `renderBar()`, `sidebarButtonTitle()`); main `currentLanguage()`.

- [ ] **Step 1: Tests** — pure helper `translateText(original, t)` keeps surrounding whitespace and returns the original when there is no mapping; hidden window: set en → `#btn-quick` title is English, switch back to tr → Turkish original.
- [ ] **Step 2:** run, expect FAIL.
- [ ] **Step 3:** implement; on `setPref('language')` main calls `I18n.setLanguage(currentLanguage())`, `menu()`, `updateTray()`, sends state. Main sets the language once at startup before `menu()`.
- [ ] **Step 4:** run tests + hidden-window check, expect PASS.

### Task 3: Settings window

**Files:**
- Create: `src/renderer/settings.js`
- Modify: `src/renderer/index.html` (⚙ `#btn-settings` before 🕶, `#modal-settings` markup, script tag after `finder.js`), `src/renderer/styles.css`, `src/main/main.js` (menu item "Ayarlar…" with `CmdOrCtrl+,` → command `settings`), `src/renderer/app.js` (`commands.settings`)
- Test: `test/settings.test.js` for `fontTargets(paneFont, keys)`, hidden-window check

**Interfaces:**
- Consumes: `ork.call('setPref', key, value)`, `S.prefs`, `paneFont`, `terms`, `fitTerm`.
- Produces: `SETTINGS` array of `{ key, label, help, kind: 'choice'|'number'|'toggle', choices?, min?, max?, read() , write(value) }`; `modalSettings.show()/hide()`; `fontTargets(paneFont, keys) -> keys without their own size`.

Rows: language (choices system/tr/en, labels "Sistem dili", "Türkçe", "English" — the last two never translated), `warnCtx` (number 0–95, 0 = off), `autoResume` (toggle), `keepAwake` (toggle), `fontSize` (number 8–28, stored in `localStorage.fontSize`, applied to `fontTargets`).

- [ ] **Step 1: Tests** — `fontTargets({ a: 15 }, ['a', 'b'])` → `['b']`; hidden window: ⚙ opens the modal with 5 rows, toggling a checkbox calls `setPref`.
- [ ] **Step 2:** run, expect FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** run, expect PASS.

### Task 4: Translate the renderer

**Files:** `src/renderer/{app,extras,flow,finder,worktrees,advice,settings}.js`, `src/renderer/index.html` (static text is handled by Task 2; only text built in JS is wrapped), `src/shared/en.js`

- [ ] **Step 1: Test** `test/i18n-coverage.test.js`: every `translate('…')` key found in `src/**/*.js` exists in `I18N_EN`; no `I18N_EN` key unused; no key contains `${`.
- [ ] **Step 2:** wrap every user-visible string, replace `'tr-TR'` with `I18n.locale()`, add English entries.
- [ ] **Step 3:** run full suite, expect PASS.

### Task 5: Translate the main process

**Files:** `src/main/{main,sessions,worktrees,catalog,text}.js` and any other main file with UI text, `src/shared/en.js`

- [ ] **Step 1:** wrap menu labels, tray, dialogs, notifications, toasts/reasons, catalog section titles, `LAND_PROMPT` (one key with `{mainBranch}`).
- [ ] **Step 2: Test** extend the coverage test: lines in `src/main/*.js` and `src/renderer/*.js` containing `[ğüşıöçİĞÜŞÖÇ]` must contain `translate(` or be in a short allowlist (`toLocaleLowerCase('tr')`, `en.js`).
- [ ] **Step 3:** run full suite, expect PASS; hidden window in en shows no Turkish in sidebar, header, picker.

### Task 6: Docs

- [ ] README: Settings (⚙ / ⌘,) and language bullets, ⌘, in the shortcut table; spec status line.
