'use strict';
// Every prompt of a session's conversation, for the queue window's "See all" (src/main/promptHistory.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { allPrompts } = require('../src/main/promptHistory');

function transcript(entries) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'podium-prompts-')), 'a.jsonl');
  fs.writeFileSync(file, entries.map((entry) => JSON.stringify(entry)).join('\n') + '\n');
  return file;
}

const typed = (text, timestamp) => ({ type: 'user', timestamp, message: { role: 'user', content: text } });

test('every typed prompt, newest first, with its time, and nothing Claude Code handed in', async () => {
  const file = transcript([
    typed('first job', '2026-12-09T10:00:00Z'),
    { type: 'assistant', timestamp: '2026-12-09T10:00:05Z', message: { content: [{ type: 'text', text: 'done' }] } },
    typed('<task-notification>b1</task-notification>', '2026-12-09T10:01:00Z'),
    { type: 'user', timestamp: '2026-12-09T10:01:30Z', message: { content: [{ type: 'tool_result', content: 'ok' }] } },
    typed('second job\nwith two lines', '2026-12-09T10:02:00Z'),
  ]);
  assert.deepEqual(await allPrompts(file), [
    { text: 'second job\nwith two lines', at: Date.parse('2026-12-09T10:02:00Z') },
    { text: 'first job', at: Date.parse('2026-12-09T10:00:00Z') },
  ]);
});

test('a conversation not written yet has no prompts', async () => {
  assert.deepEqual(await allPrompts(path.join(os.tmpdir(), 'podium-no-such-file.jsonl')), []);
  assert.deepEqual(await allPrompts(null), []);
});
