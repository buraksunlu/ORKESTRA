'use strict';
// "Günü kaydet": reading the day from Claude Code records (dayDigest.js) and the note handling around the one
// model call (brainExport.js). The model itself is not called here.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildDigest, digestText, readConversation, fitTurns, typedText } = require('../src/main/dayDigest');
const { parseNotes, noteFileName, slug, startOfRun, todaysNotes, buildPrompt, noteModel } = require('../src/main/brainExport');

const SINCE = Date.parse('2026-12-03T08:00:00Z');
const at = (minutes) => new Date(SINCE + minutes * 60000).toISOString();

function transcript(lines) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ork-brain-'));
  const file = path.join(dir, 'conversation.jsonl');
  fs.writeFileSync(file, lines.map((line) => JSON.stringify(line)).join('\n'));
  return file;
}

const user = (minutes, content, cwd = '/Users/x/Projects/Alpha', extra = {}) => ({ type: 'user', timestamp: at(minutes), cwd, message: { role: 'user', content }, ...extra });
const reply = (minutes, text) => ({ type: 'assistant', timestamp: at(minutes), message: { content: [{ type: 'text', text }] } });

test('a turn is a typed message with the last reply after it; older turns, tool results and commands are left out', async () => {
  const file = transcript([
    user(-30, 'yesterday work'),
    reply(-29, 'old reply'),
    { type: 'ai-title', aiTitle: 'Login form' },
    user(1, 'add validation to the login form'),
    reply(2, 'Looking at the form first.'),
    user(3, [{ type: 'tool_result', content: 'ok' }]),
    reply(4, 'Done: empty emails are rejected.'),
    user(5, '<command-name>/clear</command-name>'),
    user(6, 'a reminder', undefined, { isMeta: true }),
  ]);
  const conversation = await readConversation(file, SINCE);
  assert.equal(conversation.title, 'Login form');
  assert.equal(conversation.cwd, '/Users/x/Projects/Alpha');
  assert.deepEqual(conversation.turns, [{ prompt: 'add validation to the login form', reply: 'Done: empty emails are rejected.' }]);
});

test('typed text: a message with an image keeps its words', () => {
  const entry = user(1, [{ type: 'text', text: 'what is wrong here?' }, { type: 'image', source: {} }]);
  assert.equal(typedText(entry), 'what is wrong here?');
});

test('long work keeps the first turn and the latest ones, saying how many were left out', () => {
  const turns = Array.from({ length: 10 }, (_, i) => ({ prompt: `job ${i} `.padEnd(100, '.'), reply: '' }));
  const kept = fitTurns(turns, 450);
  assert.equal(kept[0].prompt, turns[0].prompt);
  assert.equal(kept[1].prompt, '(6 turns left out)');
  assert.deepEqual(kept.slice(2), turns.slice(7));
  assert.equal(fitTurns(turns.slice(0, 2), 450).length, 2, 'short work is kept whole');
});

test('the digest groups conversations by project and leaves out the vault itself', async () => {
  const alpha = transcript([user(1, 'fix the build'), reply(2, 'Fixed.')]);
  const vault = transcript([user(1, 'save the session', '/Users/x/Vault'), reply(2, 'Saved.')]);
  const files = [alpha, vault].map((full) => ({ full, mtime: SINCE + 60000 }));
  const projects = await buildDigest(files, { sinceMs: SINCE, skip: ['/Users/x/Vault'] });
  assert.deepEqual(projects.map((project) => project.name), ['Alpha']);
  const text = digestText(projects, '/Users/x');
  assert.match(text, /### Alpha \(~\/Projects\/Alpha\)/);
  assert.match(text, /User: fix the build\nClaude: Fixed\./);
});

test('the model answer: only well-formed notes are kept, even with text around the JSON', () => {
  const answer = 'Here you go:\n[{"project":"Alpha","topic":"login-form","note":"## Ne yapıldı\\n- x"},{"project":"Beta"},{"note":"no project"}]';
  assert.deepEqual(parseNotes(answer), [{ project: 'Alpha', topic: 'login-form', note: '## Ne yapıldı\n- x' }]);
  assert.deepEqual(parseNotes('nothing to say'), []);
  assert.deepEqual(parseNotes('[not json'), []);
});

test('note files get new names and never overwrite an existing note', () => {
  const inbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ork-inbox-'));
  const note = { project: 'Çalışma Alanı', topic: 'Giriş Formu' };
  assert.equal(slug('Çalışma Alanı'), 'calisma-alani');
  const first = noteFileName(inbox, '2026-12-03', note);
  assert.equal(first, '2026-12-03-calisma-alani-giris-formu.md');
  fs.writeFileSync(path.join(inbox, first), 'x');
  assert.equal(noteFileName(inbox, '2026-12-03', note), '2026-12-03-calisma-alani-giris-formu-2.md');
});

test("today's notes are handed to the model so their work is not written twice", () => {
  const inbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ork-inbox-'));
  fs.writeFileSync(path.join(inbox, '2026-12-03-alpha-login.md'), 'login form done');
  fs.writeFileSync(path.join(inbox, '2026-12-02-alpha-old.md'), 'old');
  const notes = todaysNotes(inbox, '2026-12-03');
  assert.deepEqual(notes, [{ name: '2026-12-03-alpha-login.md', text: 'login form done' }]);
  const prompt = buildPrompt({ digest: '### Alpha', rules: '', existing: notes, today: '2026-12-03', language: 'tr' });
  assert.match(prompt, /--- 2026-12-03-alpha-login\.md\nlogin form done/);
  assert.match(prompt, /Write in Turkish/, 'no rules file: the default format in the app language');
});

test('a run starts at the last save, but never more than a day back', () => {
  const now = Date.parse('2026-12-03T20:00:00Z');
  assert.equal(startOfRun(now - 3600000, now), now - 3600000);
  assert.equal(startOfRun(0, now), now - 24 * 3600000);
  assert.equal(startOfRun(now - 3 * 24 * 3600000, now), now - 24 * 3600000);
});

test('every project is written in full: the prompt keeps out secrets but no longer asks for high level only', () => {
  const prompt = buildPrompt({ digest: '### Alpha', rules: '', existing: [], today: '2026-12-03', language: 'tr' });
  assert.match(prompt, /Never include code or secrets \(keys, tokens,\s+passwords/);
  assert.doesNotMatch(prompt, /high level|confidential/);
});

test('the note model is the one chosen in Settings, Haiku when nothing valid is chosen', () => {
  assert.equal(noteModel('sonnet'), 'sonnet');
  assert.equal(noteModel('haiku'), 'haiku');
  assert.equal(noteModel(''), 'haiku');
  assert.equal(noteModel('opus; rm -rf'), 'haiku');
});
