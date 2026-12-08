'use strict';
// A new session's project summary: made from the vault note naming its repository (sessionContext.js) and
// printed by hook.sh only when a conversation starts fresh (startup, /clear).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { contextFor, noteSummary, hookOutput, MAX_LINES } = require('../src/main/sessionContext');
const { HOOK_SCRIPT } = require('../src/main/claudeEnv');

const NOTE = `---
type: project-session
son_guncelleme: 2026-12-03 20:30
repo: REPO
---
# Alpha – Session Note

## Proje ne?
A planner app.

## Şu ana kadar yapılanlar
- a long history that a new session does not need

## Yarım kalan işler / sorunlar
- the export button


## Sıradaki adım
- write the export

## İlgili dersler
- Keep files small ([[small-files]])
`;

test('the summary keeps what the project is, unfinished work and the next step, with the note and its date', () => {
  const summary = noteSummary(NOTE, 'Projects/Alpha/Alpha – Session Note.md');
  assert.match(summary, /\(Projects\/Alpha\/Alpha – Session Note\.md, last updated 2026-12-03 20:30\)/);
  assert.match(summary, /## Proje ne\?\nA planner app\./);
  assert.match(summary, /## Yarım kalan işler \/ sorunlar\n- the export button\n\n## Sıradaki adım\n- write the export/);
  assert.match(summary, /## İlgili dersler\n- Keep files small/);
  assert.doesNotMatch(summary, /long history/);
});

test('a note without a lessons section is summarized without one', () => {
  const summary = noteSummary(NOTE.replace(/## İlgili dersler[\s\S]*$/, ''), 'a.md');
  assert.doesNotMatch(summary, /İlgili dersler/);
  assert.match(summary, /## Sıradaki adım\n- write the export/);
});

test('the summary is at most 60 lines; a note without those headings is summarized from its top', () => {
  const long = `---\nrepo: /x\n---\n${Array.from({ length: 200 }, (_, index) => `line ${index}`).join('\n')}`;
  const lines = noteSummary(long, 'a.md').split('\n');
  assert.equal(lines.length, 2 + MAX_LINES);
  assert.equal(lines[2], 'line 0');
  assert.match(lines[lines.length - 1], /cut short/);
});

test('a session in the repository gets its note summary; the vault itself, temporary folders and other folders get none', () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ork-context-')));
  const repo = path.join(base, 'Alpha');
  const vault = path.join(base, 'Vault');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.mkdirSync(path.join(vault, 'Projects', 'Alpha'), { recursive: true });
  fs.writeFileSync(path.join(vault, 'Projects', 'Alpha', 'Alpha – Session Note.md'), NOTE.replace('REPO', repo));
  // The test's folders sit in the temporary folder, so it names its own "temporary" one.
  const scratchFolder = path.join(base, 'scratch');
  assert.match(contextFor(path.join(repo, 'src'), vault, [scratchFolder]), /A planner app/);
  assert.equal(contextFor(path.join(vault, 'Projects'), vault, [scratchFolder]), '');
  assert.equal(contextFor(path.join(scratchFolder, 'Alpha'), vault, [scratchFolder]), '');
  assert.equal(contextFor(base, vault, [scratchFolder]), '');
  assert.equal(contextFor(repo, '', [scratchFolder]), '');
  assert.equal(contextFor(path.join(repo, 'src'), vault), '', 'by default temporary folders get nothing');
});

test('a vault with its own card script makes the card; a failing script falls back to the summary', () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ork-card-')));
  const repo = path.join(base, 'Alpha');
  const vault = path.join(base, 'Vault');
  const scripts = path.join(vault, '90-AI', 'scripts');
  fs.mkdirSync(repo, { recursive: true });
  fs.mkdirSync(scripts, { recursive: true });
  fs.mkdirSync(path.join(vault, 'Projects', 'Alpha'), { recursive: true });
  fs.writeFileSync(path.join(vault, 'Projects', 'Alpha', 'Alpha – Session Note.md'), NOTE.replace('REPO', repo));
  const scratchFolder = path.join(base, 'scratch');
  const card = path.join(scripts, 'session_card.py');
  // The fake card echoes the cwd it was given and whether ORKESTRA_SESSION leaked into its environment.
  fs.writeFileSync(card, 'import json, os, sys\nprint("CARD", json.load(sys.stdin)["cwd"], os.environ.get("ORKESTRA_SESSION", "none"))\n');
  process.env.ORKESTRA_SESSION = 'leak';
  try {
    assert.equal(contextFor(repo, vault, [scratchFolder]), `CARD ${repo} none`);
  } finally {
    delete process.env.ORKESTRA_SESSION;
  }
  fs.writeFileSync(card, 'print("")\n');
  assert.equal(contextFor(repo, vault, [scratchFolder]), '', 'a script that knows no project there means no card');
  fs.writeFileSync(card, 'raise SystemExit(1)\n');
  assert.match(contextFor(repo, vault, [scratchFolder]), /A planner app/, 'a failing script falls back to the summary');
});

test('hook.sh prints the summary for startup and /clear only, and still forwards the event', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ork-hook-'));
  const hook = path.join(dir, 'hook.sh');
  const inboxDir = path.join(dir, 'inbox');
  fs.mkdirSync(inboxDir);
  fs.writeFileSync(hook, HOOK_SCRIPT, { mode: 0o755 });
  const contextFile = path.join(dir, 'context.json');
  fs.writeFileSync(contextFile, hookOutput('Alpha: write the export next.'));
  const env = { ...process.env, ORKESTRA_SESSION: 'sess-1', ORKESTRA_INBOX: inboxDir, ORKESTRA_CONTEXT: contextFile };
  const run = (kind, source) => execFileSync(hook, [kind], { input: JSON.stringify({ session_id: 'abc', source }), env, encoding: 'utf8' });
  const printed = JSON.parse(run('start', 'startup'));
  assert.deepEqual(printed, { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: 'Alpha: write the export next.' } });
  assert.notEqual(run('start', 'clear'), '');
  assert.equal(run('start', 'resume'), '');
  assert.equal(run('start', 'compact'), '');
  assert.equal(run('stop', 'startup'), '', 'other hooks print nothing');
  assert.equal(fs.readdirSync(inboxDir).length, 5, 'every event still reaches the app');
});
