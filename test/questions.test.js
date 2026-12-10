'use strict';
// Claude's multiple-choice questions answered from Podium's card (main/questions.js): the hook holds the question
// until Podium writes its answer, the answer has Claude Code's documented form, and a question nobody answered
// here is let go to the terminal dialog.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { questionsForScreen, cleanAnswers, hookAnswer, writeAnswer } = require('../src/main/questions');
const { HOOK_SCRIPT } = require('../src/main/claudeEnv');
const { Inbox } = require('../src/main/inbox');
const { WINDOWS } = require('./helpers/fakeProgram');

const INPUT = {
  questions: [
    { question: 'Which framework?', header: 'Framework', multiSelect: false, options: [{ label: 'React', description: 'Component library' }, { label: 'Vue', description: 'Progressive' }] },
    { question: 'Which extras?', header: 'Extras', multiSelect: true, options: [{ label: 'Tests' }, { label: 'Docs' }, { label: 'CI' }] },
  ],
};

test('the questions are drawn with their options, and nothing else from the input', () => {
  const shown = questionsForScreen({ ...INPUT, secret: 'x' });
  assert.equal(shown.length, 2);
  assert.deepEqual(shown[0], { question: 'Which framework?', header: 'Framework', multiSelect: false, options: [{ label: 'React', description: 'Component library' }, { label: 'Vue', description: 'Progressive' }] });
  assert.deepEqual(shown[1].options[2], { label: 'CI', description: '' });
  assert.deepEqual(questionsForScreen(null), []);
});

test('answers: one label, several joined with commas, or a text of the user\'s own', () => {
  const questions = questionsForScreen(INPUT);
  assert.deepEqual(cleanAnswers(questions, { 'Which framework?': ['Vue'], 'Which extras?': ['Tests', 'CI'] }), { answers: { 'Which framework?': 'Vue', 'Which extras?': 'Tests, CI' } });
  assert.deepEqual(cleanAnswers(questions, { 'Which framework?': ['  Svelte, please '], 'Which extras?': ['Docs'] }).answers['Which framework?'], 'Svelte, please');
  assert.ok(cleanAnswers(questions, { 'Which framework?': ['Vue'] }).error, 'a question left without an answer');
  assert.ok(cleanAnswers(questions, { 'Which framework?': ['React', 'Vue'], 'Which extras?': ['Docs'] }).error, 'two answers to a one-answer question');
  assert.ok(cleanAnswers(questions, null).error);
});

test("the hook's answer is Claude Code's PreToolUse allow, with the input echoed and the answers added", () => {
  const output = JSON.parse(hookAnswer(INPUT, { 'Which framework?': 'React' }));
  assert.deepEqual(output, {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      updatedInput: { ...INPUT, answers: { 'Which framework?': 'React' } },
    },
  });
});

// The hook script as Claude Code runs it, left running while the test plays Podium.
function startHook(hook, kind, input, env) {
  const child = spawn(WINDOWS ? 'bash' : hook, WINDOWS ? [hook, kind] : [kind], { env });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stdin.end(input);
  const finished = new Promise((resolve) => child.on('close', () => resolve(output)));
  return { child, finished };
}

async function waitFor(check) {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(check(), 'gave up waiting');
}

function hookFolder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ork-askq-'));
  const hook = path.join(dir, 'hook.sh');
  const inboxDir = path.join(dir, 'inbox');
  fs.mkdirSync(inboxDir);
  fs.writeFileSync(hook, HOOK_SCRIPT, { mode: 0o755 });
  return { hook, inboxDir, env: { ...process.env, ORKESTRA_SESSION: 'sess-q', ORKESTRA_INBOX: inboxDir } };
}

test('the hook holds a question until Podium answers, then gives Claude the answer', async () => {
  const { hook, inboxDir, env } = hookFolder();
  const running = startHook(hook, 'askq', JSON.stringify({ tool_input: INPUT }), env);
  const events = [];
  const inbox = new Inbox(inboxDir, (ev) => events.push(ev));
  await waitFor(() => (inbox.sweep(), events.length === 1));
  assert.equal(events[0].kind, 'askq');
  assert.deepEqual(events[0].data.tool_input, INPUT);
  assert.match(events[0].stamp, /^\d+_\d+_\d+$/);

  const answer = hookAnswer(INPUT, { 'Which framework?': 'Vue', 'Which extras?': 'Docs' });
  writeAnswer(inboxDir, events[0].stamp, answer);
  assert.equal(await running.finished, answer);
  assert.deepEqual(fs.readdirSync(inboxDir), [], 'the answer file is taken away');
});

test('an empty answer lets the hook go without a word, so the terminal dialog opens', async () => {
  const { hook, inboxDir, env } = hookFolder();
  const running = startHook(hook, 'askq', JSON.stringify({ tool_input: INPUT }), env);
  const events = [];
  const inbox = new Inbox(inboxDir, (ev) => events.push(ev));
  await waitFor(() => (inbox.sweep(), events.length === 1));
  writeAnswer(inboxDir, events[0].stamp, '');
  assert.equal(await running.finished, '');
});

test('a stamp that is not one the hook made is refused', () => {
  assert.throws(() => writeAnswer(os.tmpdir(), '../../etc/x', 'text'));
});

// ---------------------------------------------------------------- the session manager

function managerWith(id, inboxDir) {
  const { SessionManager } = require('../src/main/sessions');
  const m = new SessionManager({ claude: '/usr/bin/true', PATH: process.env.PATH, settingsPath: '/dev/null', inboxDir });
  clearInterval(m.gitTimer);
  clearInterval(m.remoteTimer);
  const s = m._newRecord({ id, cwd: '/tmp' });
  m.sessions.set(id, s);
  m.order.push(id);
  s.state = 'running';
  return { m, s };
}

test('a question shows in the snapshot, and an answer from the card goes to the hook', () => {
  const inboxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ork-askq-m-'));
  const { m, s } = managerWith('q1', inboxDir);
  m.handleEvent({ session: 'q1', kind: 'askq', stamp: '100_1_2', data: { tool_input: INPUT } });
  assert.equal(s.state, 'ask');
  assert.deepEqual(m.snapshot().sessions[0].question, questionsForScreen(INPUT));

  assert.equal(m.answerQuestion('q1', { 'Which framework?': ['React'] }).ok, false, 'every question needs an answer');
  assert.deepEqual(m.answerQuestion('q1', { 'Which framework?': ['React'], 'Which extras?': ['CI'] }), { ok: true });
  const written = JSON.parse(fs.readFileSync(path.join(inboxDir, '.answer-100_1_2.json'), 'utf8'));
  assert.deepEqual(written.hookSpecificOutput.updatedInput.answers, { 'Which framework?': 'React', 'Which extras?': 'CI' });
  assert.equal(s.state, 'running');
  assert.equal(m.snapshot().sessions[0].question, null);
  assert.equal(m.answerQuestion('q1', {}).ok, false, 'answered once');
});

test('a question sent to the terminal, or left when the prompt moves on, lets the hook go empty', () => {
  const inboxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ork-askq-t-'));
  const { m } = managerWith('q2', inboxDir);
  m.handleEvent({ session: 'q2', kind: 'askq', stamp: '200_1_2', data: { tool_input: INPUT } });
  assert.deepEqual(m.questionToTerminal('q2'), { ok: true });
  assert.equal(fs.readFileSync(path.join(inboxDir, '.answer-200_1_2.json'), 'utf8'), '');

  m.handleEvent({ session: 'q2', kind: 'askq', stamp: '300_1_2', data: { tool_input: INPUT } });
  m.handleEvent({ session: 'q2', kind: 'stop', data: {} });
  assert.equal(fs.readFileSync(path.join(inboxDir, '.answer-300_1_2.json'), 'utf8'), '');
  assert.equal(m.snapshot().sessions[0].question, null);
});
