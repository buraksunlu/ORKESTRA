'use strict';
// The phone's view of a conversation: typed messages, Claude's text and one line per tool, nothing else.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chatLog, toolLine } = require('../src/main/chatLog');

const AT = '2026-12-05T12:00:00.000Z';
const user = (content, extra = {}) => ({ type: 'user', timestamp: AT, message: { role: 'user', content }, ...extra });
const assistant = (content) => ({ type: 'assistant', timestamp: AT, message: { role: 'assistant', content } });

function transcript(entries) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-chat-')), 'x.jsonl');
  fs.writeFileSync(file, entries.map((entry) => JSON.stringify(entry)).join('\n') + '\n');
  return file;
}

test('keeps typed messages, Claude text and tool lines in order', () => {
  const file = transcript([
    { type: 'permission-mode', mode: 'default' },
    user('add a chest'),
    assistant([{ type: 'thinking', thinking: 'hmm' }, { type: 'text', text: 'Planning it.' }, { type: 'tool_use', name: 'Write', input: { file_path: '/p/Assets/Chest.cs' } }]),
    user([{ type: 'tool_result', content: 'ok' }]),
    assistant([{ type: 'text', text: 'Done.' }]),
  ]);
  assert.deepEqual(
    chatLog(file).map((item) => [item.kind, item.text]),
    [
      ['user', 'add a chest'],
      ['claude', 'Planning it.'],
      ['tool', 'Write(Chest.cs)'],
      ['claude', 'Done.'],
    ],
  );
});

test("leaves out Claude Code's notes, interruptions and side agents; shows slash commands", () => {
  const file = transcript([
    user('<local-command-caveat>Caveat</local-command-caveat>', { isMeta: true }),
    user('<command-name>/clear</command-name>\n<command-message>clear</command-message>'),
    user('<local-command-stdout></local-command-stdout>'),
    user([{ type: 'text', text: '[Request interrupted by user]' }]),
    { ...assistant([{ type: 'text', text: 'from a subagent' }]), isSidechain: true },
  ]);
  assert.deepEqual(chatLog(file).map((item) => item.text), ['/clear']);
});

test('a tool line names the file, the description or the command', () => {
  assert.equal(toolLine('Edit', { file_path: '/a/b/app.js' }), 'Edit(app.js)');
  assert.equal(toolLine('Bash', { command: 'npm test', description: 'Run the tests' }), 'Bash(Run the tests)');
  assert.equal(toolLine('Bash', { command: 'npm test\necho done' }), 'Bash(npm test)');
  assert.equal(toolLine('TodoWrite', {}), 'TodoWrite');
});

test('no transcript yet means an empty conversation', () => {
  assert.deepEqual(chatLog(null), []);
  assert.deepEqual(chatLog('/nowhere/x.jsonl'), []);
});

test('more messages can be asked for, for scrolling back; 80 is the least', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-chat-more-'));
  const file = path.join(folder, 'long.jsonl');
  const lines = [];
  for (let index = 0; index < 300; index++) lines.push(JSON.stringify({ type: 'user', message: { role: 'user', content: `message ${index}` }, timestamp: String(index) }));
  fs.writeFileSync(file, lines.join('\n') + '\n');
  assert.equal(chatLog(file).length, 80);
  assert.equal(chatLog(file, 200).length, 200);
  assert.equal(chatLog(file, 200)[0].text, 'message 100');
  assert.equal(chatLog(file, 5).length, 80);
  assert.equal(chatLog(file, 'many').length, 80);
});
