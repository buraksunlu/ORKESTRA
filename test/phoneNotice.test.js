'use strict';
// The phone's short notifications (main/phoneNotice.js) and the opening sentence they take from Claude's
// message (main/text.js leadSentence).
const test = require('node:test');
const assert = require('node:assert');
const { leadSentence } = require('../src/main/text');
const { waitingNotice, limitNotice } = require('../src/main/phoneNotice');

test('the lead skips headings and code and keeps the first sentence, plain', () => {
  const message = '## Done\n\n```js\nx()\n```\nThe chat **scroll** bug is fixed (`a0f63bd`). It also loads older messages.\n\n- more';
  assert.equal(leadSentence(message), 'The chat scroll bug is fixed (a0f63bd).');
});

test('a long lead is cut at a word with an ellipsis', () => {
  const lead = leadSentence('word '.repeat(60), 40);
  assert.ok(lead.length <= 40, lead);
  assert.ok(lead.endsWith('word…'), lead);
});

test('a message with no text line gives an empty lead', () => {
  assert.equal(leadSentence('# Only a heading\n\n| a | b |'), '');
  assert.equal(leadSentence(null), '');
});

test('done, permission and question each read as name plus one line', () => {
  assert.deepEqual(waitingNotice({ name: 'App', state: 'done', lastLead: 'Tests pass.' }), { title: '✔ App', body: 'Tests pass.' });
  const permission = waitingNotice({ name: 'App', state: 'ask', askKind: 'permission', pending: { tool: 'Bash', text: 'npm test '.repeat(30) } });
  assert.equal(permission.title, '⏳ App');
  assert.ok(permission.body.startsWith('İzin: Bash · npm test') && permission.body.length < 110, permission.body);
  const question = waitingNotice({ name: 'App', state: 'ask', askKind: 'question', pending: { tool: 'AskUserQuestion', text: 'Which colour?' } });
  assert.deepEqual(question, { title: '❓ App', body: 'Which colour?' });
});

test('a limit says which and when', () => {
  assert.deepEqual(limitNotice({ name: 'App' }, '5 saatlik limit', '14:30', true), { title: '⏸ App', body: '5 saatlik limit · devam: 14:30' });
});
