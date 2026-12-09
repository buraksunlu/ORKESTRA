'use strict';
// "Günü kaydet": reading work from Claude Code records (dayDigest.js) and saving it as notes, conversation by
// conversation and day by day (brainExport.js). A fake `claude` stands in for the model.
const test = require('node:test');
const assert = require('node:assert');
const { writeFakeProgram } = require('./helpers/fakeProgram');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readConversation, typedText, fitTurns, planCalls, workByDay } = require('../src/main/dayDigest');
const { saveDay, finishWithin, loadProgress, parseNotes, noteFileName, slug, notesOfDay, buildPrompt, noteModel } = require('../src/main/brainExport');

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 11, 3, 18, 0).getTime(); // local time, so the day of each turn is plain to see
const SINCE = new Date(2026, 11, 3, 8, 0).getTime();
const at = (minutes, base = SINCE) => new Date(base + minutes * 60000).toISOString();

function scratch(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function transcript(lines) {
  const file = path.join(scratch('ork-brain-'), 'conversation.jsonl');
  fs.writeFileSync(file, lines.map((line) => JSON.stringify(line)).join('\n'));
  return file;
}

const user = (when, content, cwd = '/Users/x/Projects/Alpha', extra = {}) => ({ type: 'user', timestamp: when, cwd, message: { role: 'user', content }, ...extra });
const reply = (when, text) => ({ type: 'assistant', timestamp: when, message: { content: [{ type: 'text', text }] } });
const turn = (prompt, reply = '', minute = 0) => ({ prompt, reply, at: SINCE + minute * 60000, lastAt: SINCE + minute * 60000 + 1, file: 'a.jsonl' });

// ---- reading

test('a turn is a typed message with the last reply after it; older turns, tool results and commands are left out', async () => {
  const file = transcript([
    user(at(-30), 'yesterday work'),
    reply(at(-29), 'old reply'),
    { type: 'ai-title', aiTitle: 'Login form' },
    user(at(1), 'add validation to the login form'),
    reply(at(2), 'Looking at the form first.'),
    user(at(3), [{ type: 'tool_result', content: 'ok' }]),
    reply(at(4), 'Done: empty emails are rejected.'),
    user(at(5), '<command-name>/clear</command-name>'),
    user(at(6), 'a reminder', undefined, { isMeta: true }),
    user(at(7), 'This session is being continued from a previous conversation…', undefined, { isCompactSummary: true }),
  ]);
  const conversation = await readConversation(file, SINCE);
  assert.equal(conversation.title, 'Login form');
  assert.equal(conversation.cwd, '/Users/x/Projects/Alpha');
  assert.equal(conversation.lastAt, Date.parse(at(7)));
  assert.deepEqual(conversation.turns, [{ prompt: 'add validation to the login form', reply: 'Done: empty emails are rejected.', at: Date.parse(at(1)), lastAt: Date.parse(at(4)), file }]);
});

test('reading starts strictly after the saved point, so the last saved turn is not read again', async () => {
  const file = transcript([user(at(1), 'first'), reply(at(2), 'one'), user(at(3), 'second')]);
  const conversation = await readConversation(file, Date.parse(at(2)));
  assert.deepEqual(conversation.turns.map((item) => item.prompt), ['second']);
});

test('typed text: a message with an image keeps its words', () => {
  const entry = user(at(1), [{ type: 'text', text: 'what is wrong here?' }, { type: 'image', source: {} }]);
  assert.equal(typedText(entry), 'what is wrong here?');
});

// ---- fitting work into model calls

test('too much work: replies are shortened first and the typed messages stay whole', () => {
  const turns = [turn('a'.repeat(100), 'r'.repeat(400)), turn('b'.repeat(100), 'r'.repeat(400))];
  const { fitted, rest } = fitTurns(turns, 600);
  assert.deepEqual(rest, []);
  assert.deepEqual(fitted.map((item) => item.prompt), [turns[0].prompt, turns[1].prompt]);
  assert.ok(fitted.every((item) => item.reply.length <= 150));
});

test('still too much: the oldest turns fit and the rest waits for the next chunk; never zero turns', () => {
  const turns = Array.from({ length: 10 }, (_, index) => turn(`job ${index} `.padEnd(100, '.')));
  const { fitted, rest } = fitTurns(turns, 450);
  assert.deepEqual(fitted.map((item) => item.prompt), turns.slice(0, 4).map((item) => item.prompt));
  assert.deepEqual(rest, turns.slice(4));
  assert.equal(fitTurns(turns, 10).fitted.length, 1);
});

test('chunks: small projects share one call, a big one is split, and every turn is in exactly one chunk', () => {
  const small = (name) => ({ name, dir: `/p/${name}`, titles: [], turns: [turn('fix it', 'fixed')] });
  const big = { name: 'Big', dir: '/p/Big', titles: [], turns: Array.from({ length: 30 }, (_, index) => turn(`step ${index} `.padEnd(700, '.'), '', index)) };
  const calls = planCalls([small('Alpha'), small('Beta'), big], 12000);
  assert.deepEqual(calls[0].map((part) => part.name).slice(0, 2), ['Alpha', 'Beta']);
  assert.ok(calls.length >= 2);
  const bigTurns = calls.flat().filter((part) => part.name === 'Big').flatMap((part) => part.turns);
  assert.deepEqual(bigTurns.map((item) => item.prompt), big.turns.map((item) => item.prompt));
});

test('work is grouped by the day each turn was typed', () => {
  const dec1 = new Date(2026, 11, 1, 22, 0).getTime();
  const dec2 = new Date(2026, 11, 2, 9, 0).getTime();
  const conversation = { dir: '/p/Alpha', title: 'Work', turns: [{ ...turn('late'), at: dec1 }, { ...turn('morning'), at: dec2 }] };
  const days = workByDay([conversation]);
  assert.deepEqual(days.map((day) => day.day), ['2026-12-01', '2026-12-02']);
  assert.deepEqual(days[1].projects[0].turns.map((item) => item.prompt), ['morning']);
});

// ---- the model's answer and the note files

test('the model answer: only well-formed notes are kept, even with text around the JSON', () => {
  const answer = 'Here you go:\n[{"project":"Alpha","topic":"login-form","note":"## Ne yapıldı\\n- x"},{"project":"Beta"},{"note":"no project"}]';
  assert.deepEqual(parseNotes(answer), [{ project: 'Alpha', topic: 'login-form', note: '## Ne yapıldı\n- x' }]);
  assert.deepEqual(parseNotes('nothing to say'), []);
  assert.deepEqual(parseNotes('[not json'), []);
});

test('note files get new names and never overwrite an existing note', () => {
  const inbox = scratch('ork-inbox-');
  const note = { project: 'Çalışma Alanı', topic: 'Giriş Formu' };
  assert.equal(slug('Çalışma Alanı'), 'calisma-alani');
  const first = noteFileName(inbox, '2026-12-03', note);
  assert.equal(first, '2026-12-03-calisma-alani-giris-formu.md');
  fs.writeFileSync(path.join(inbox, first), 'x');
  assert.equal(noteFileName(inbox, '2026-12-03', note), '2026-12-03-calisma-alani-giris-formu-2.md');
});

test("the day's notes are handed to the model so their work is not written twice", () => {
  const inbox = scratch('ork-inbox-');
  fs.writeFileSync(path.join(inbox, '2026-12-03-alpha-login.md'), 'login form done');
  fs.writeFileSync(path.join(inbox, '2026-12-02-alpha-old.md'), 'old');
  const notes = notesOfDay(inbox, '2026-12-03');
  assert.deepEqual(notes, [{ name: '2026-12-03-alpha-login.md', text: 'login form done' }]);
  const prompt = buildPrompt({ digest: '### Alpha', rules: '', existing: notes, date: '2026-12-03', language: 'tr' });
  assert.match(prompt, /--- 2026-12-03-alpha-login\.md\nlogin form done/);
  assert.match(prompt, /date the notes 2026-12-03/);
  assert.match(prompt, /Write in Turkish/, 'no rules file: the default format in the app language');
});

test('every project is written in full: the prompt keeps out secrets but no longer asks for high level only', () => {
  const prompt = buildPrompt({ digest: '### Alpha', rules: '', existing: [], date: '2026-12-03', language: 'tr' });
  assert.match(prompt, /Never include code or\s+secrets \(keys, tokens,\s+passwords/);
  assert.doesNotMatch(prompt, /high level|confidential/);
});

test("the prompt asks for the rules' tags every time, and counts a picked option as the user's decision", () => {
  const prompt = buildPrompt({ digest: '### Alpha', rules: '', existing: [], date: '2026-12-03', language: 'tr' });
  assert.match(prompt, /When the rules ask for tags/);
  assert.match(prompt, /picking one of the options Claude offered/);
});

test('the note model is the one chosen in Settings, Haiku when nothing valid is chosen', () => {
  assert.equal(noteModel('sonnet'), 'sonnet');
  assert.equal(noteModel('haiku'), 'haiku');
  assert.equal(noteModel(''), 'haiku');
  assert.equal(noteModel('opus; rm -rf'), 'haiku');
});

// ---- whole saves, with a fake claude

// Logs each prompt it gets; answers one note per project in it, dated as the prompt asks. Fails when the
// prompt's date is FAKE_FAIL_DATE, the way a usage limit would.
const FAKE_CLAUDE = `const fs = require('fs');
const prompt = fs.readFileSync(0, 'utf8');
const date = prompt.match(/date the notes (\\d{4}-\\d{2}-\\d{2})/)[1];
fs.appendFileSync(process.env.FAKE_LOG, date + '\\n');
if (date === process.env.FAKE_FAIL_DATE) {
  process.stderr.write('usage limit reached');
  process.exit(1);
}
const projects = [...prompt.matchAll(/^### (\\S+)/gm)].map((match) => match[1]);
const notes = projects.map((project) => ({ project, topic: 'work', note: '---\\ndate: ' + date + '\\n---\\n' + project }));
process.stdout.write(JSON.stringify({ result: JSON.stringify(notes), total_cost_usd: 0.001 }));
`;

// A save setup: inbox, fake claude, the given record files, and progress kept in memory as main.js would.
function setup(files, { failDate = '' } = {}) {
  const folder = scratch('ork-save-');
  const inbox = path.join(folder, 'inbox');
  fs.mkdirSync(inbox);
  const claude = writeFakeProgram(folder, 'claude', FAKE_CLAUDE);
  const log = path.join(folder, 'calls.log');
  const box = { progress: null };
  const tools = {
    claude,
    PATH: process.env.PATH,
    env: { ...process.env, FAKE_LOG: log, FAKE_FAIL_DATE: failDate },
    tmpDir: folder,
    temporary: [],
    transcripts: () => files.map((full) => ({ full, mtime: NOW })),
    saveProgress: (progress) => (box.progress = JSON.parse(JSON.stringify(progress))),
  };
  const settings = { vault: '/Users/x/Vault', inbox, rulesFile: '', language: 'tr', model: 'haiku' };
  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []);
  const save = (options = {}) => saveDay(settings, tools, { progress: box.progress, now: NOW, ...options });
  return { inbox, box, tools, calls, save, setFail: (date) => (tools.env.FAKE_FAIL_DATE = date) };
}

const DEC1 = new Date(2026, 11, 1, 10, 0).getTime();

function twoDaysOfAlpha() {
  return transcript([user(at(0, DEC1), 'start the login form'), reply(at(1, DEC1), 'Started.'), user(at(5), 'finish the login form'), reply(at(6), 'Finished.')]);
}

test("each day's work is written under that day's date, and a second save finds nothing new and calls nothing", async () => {
  const alpha = twoDaysOfAlpha();
  const vault = transcript([user(at(1), 'process the inbox', '/Users/x/Vault'), reply(at(2), 'Done.')]);
  const run = setup([alpha, vault]);
  run.box.progress = { floor: DEC1 - DAY_MS };
  const first = await run.save();
  assert.equal(first.error, undefined);
  assert.deepEqual(first.notes.map((note) => note.file), ['2026-12-01-alpha-work.md', '2026-12-03-alpha-work.md']);
  assert.deepEqual(run.calls(), ['2026-12-01', '2026-12-03']);
  assert.equal(run.box.progress.done[alpha], Date.parse(at(6)));
  assert.equal(run.box.progress.done[vault], Date.parse(at(2)), 'the vault conversation is passed over, not read again');
  const second = await run.save();
  assert.deepEqual(second.notes, []);
  assert.deepEqual(second.projects, []);
  assert.equal(run.calls().length, 2, 'no model call without new work');
});

test('a save reports how many note calls are written, out of how many (the quit window bar)', async () => {
  const run = setup([twoDaysOfAlpha()]);
  run.box.progress = { floor: DEC1 - DAY_MS };
  const reports = [];
  await run.save({ onProgress: (progress) => reports.push(progress) });
  assert.deepEqual(reports, [{ done: 0, total: 2 }, { done: 1, total: 2 }, { done: 2, total: 2 }]);
});

test('a failed call (usage limit) keeps its work for the next save; days before it stay saved', async () => {
  const alpha = twoDaysOfAlpha();
  const run = setup([alpha], { failDate: '2026-12-03' });
  run.box.progress = { floor: DEC1 - DAY_MS };
  const first = await run.save();
  assert.match(first.error, /usage limit/);
  assert.deepEqual(first.notes.map((note) => note.file), ['2026-12-01-alpha-work.md']);
  assert.equal(run.box.progress.done[alpha], Date.parse(at(1, DEC1)));
  run.setFail('');
  const second = await run.save();
  assert.deepEqual(second.notes.map((note) => note.file), ['2026-12-03-alpha-work.md']);
});

test('work older than a week is not written but counted, so the user is told', async () => {
  const old = NOW - 9 * DAY_MS;
  const alpha = transcript([user(at(0, old), 'old work'), reply(at(1, old), 'Done.'), user(at(5), 'new work'), reply(at(6), 'Done.')]);
  const run = setup([alpha]);
  run.box.progress = { floor: old - DAY_MS };
  const result = await run.save();
  assert.equal(result.tooOld, 1);
  assert.deepEqual(run.calls(), ['2026-12-03']);
  assert.equal(run.box.progress.done[alpha], Date.parse(at(6)));
});

test('a save for one session writes only its conversation; the others wait', async () => {
  const alpha = transcript([user(at(1), 'alpha work'), reply(at(2), 'Done.')]);
  const beta = transcript([user(at(1), 'beta work', '/Users/x/Projects/Beta'), reply(at(2), 'Done.')]);
  const run = setup([alpha, beta]);
  run.box.progress = { floor: SINCE };
  const result = await run.save({ onlyFiles: [alpha] });
  assert.deepEqual(result.projects, ['Alpha']);
  assert.equal(run.box.progress.done[beta], undefined);
  const rest = await run.save();
  assert.deepEqual(rest.projects, ['Beta']);
});

test('a stopped save (quitting) calls nothing and moves no progress', async () => {
  const alpha = transcript([user(at(1), 'alpha work'), reply(at(2), 'Done.')]);
  const run = setup([alpha]);
  run.box.progress = { floor: SINCE };
  const controller = new AbortController();
  controller.abort();
  const result = await run.save({ signal: controller.signal });
  assert.equal(result.error, 'stopped');
  assert.deepEqual(run.calls(), []);
  assert.equal(run.box.progress.done[alpha], undefined);
});

test('progress: an older brain.json with only lastSavedAt starts from it; a first save looks back a day', () => {
  assert.deepEqual(loadProgress({ lastSavedAt: 123 }, NOW), { floor: 123, done: {} });
  assert.deepEqual(loadProgress(null, NOW), { floor: NOW - DAY_MS, done: {} });
  assert.deepEqual(loadProgress({ floor: 5, done: { a: 9 } }, NOW), { floor: 5, done: { a: 9 } });
});

test('quitting waits for a save at most the time limit; a quick save gives its own result', async () => {
  const slow = new Promise((resolve) => setTimeout(() => resolve({ notes: ['late'] }), 200));
  assert.deepEqual(await finishWithin(slow, 20), { error: 'timeout' });
  assert.deepEqual(await finishWithin(Promise.resolve({ notes: [] }), 1000), { notes: [] });
});

test('a save stopped in the middle of a model call (quitting) writes nothing and keeps the work for next time', async () => {
  const alpha = transcript([user(at(1), 'alpha work'), reply(at(2), 'Done.')]);
  const run = setup([alpha]);
  run.box.progress = { floor: SINCE };
  run.tools.claude = writeFakeProgram(run.tools.tmpDir, 'slow-claude', "process.stdin.resume(); setTimeout(() => {}, 5000);");
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 200);
  const began = Date.now();
  const result = await run.save({ signal: controller.signal });
  assert.equal(result.error, 'stopped');
  assert.ok(Date.now() - began < 3000, 'the call is stopped, not waited for');
  assert.deepEqual(fs.readdirSync(run.inbox), []);
  assert.equal(run.box.progress.done[alpha], undefined);
});
