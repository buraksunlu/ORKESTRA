'use strict';
// The sidebar's "Bugün" card (todayCard.js): what it reads from a vault, and the answer note it writes.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { todayCard, latestDaily, openQuestions, writeAnswer } = require('../src/main/todayCard');

function vault() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ork-today-'));
  const write = (relative, text) => {
    fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
    fs.writeFileSync(path.join(root, relative), text);
  };
  fs.mkdirSync(path.join(root, '00-Inbox'));
  return { root, inbox: path.join(root, '00-Inbox'), write };
}

const QUESTIONS = `# Open Questions

> intro text

- q-20261203-interview | How did the interview go? | proje: Alpha-Case | açık: 2026-11-24
- not a question line
- q-20261203-delivery | Was it delivered? | proje: Beta | açık: 2026-11-17
- q-BAD ID | broken | proje: x | açık: y
- q-20261203-reply | Any reply? | proje: Gamma | açık: 2026-11-21
- q-20261203-fourth | Fourth? | proje: Delta | açık: 2026-11-14
`;

test("the newest day note with a summary or plans is shown, so before the evening round it is yesterday's", () => {
  const v = vault();
  v.write('50-Daily/2026-12-02.md', '## Gün özeti\n- one\n- two\n- three\n- four\n- five\n\n## Yarın için\n- ship it\n\n## Sistem notları\n- x\n');
  v.write('50-Daily/2026-12-03.md', '## Sistem notları\n- only system notes so far\n');
  v.write('50-Daily/2026-W49 Weekly Review.md', '## Gün özeti\n- not a day note\n');
  assert.deepEqual(latestDaily(v.root), { date: '2026-12-02', summary: ['- one', '- two', '- three', '- four'], tomorrow: ['- ship it'] });
});

test('a day note with only one of the two sections shows just that one', () => {
  const v = vault();
  v.write('50-Daily/2026-12-03.md', '## Yarın için\n- rest\n');
  assert.deepEqual(latestDaily(v.root), { date: '2026-12-03', summary: [], tomorrow: ['- rest'] });
});

test('only "- q-" lines become questions, split on " | ", the first three that are well formed', () => {
  const v = vault();
  v.write('90-AI/memory/working/Open Questions.md', QUESTIONS);
  const questions = openQuestions(v.root, v.inbox);
  assert.deepEqual(questions.map((question) => question.id), ['q-20261203-interview', 'q-20261203-delivery', 'q-20261203-reply']);
  assert.deepEqual(questions[0], { id: 'q-20261203-interview', text: 'How did the interview go?', project: 'Alpha-Case', since: '2026-11-24', answered: false });
});

test('an answer becomes a new inbox note, and the question shows as answered whatever day it was written', () => {
  const v = vault();
  v.write('90-AI/memory/working/Open Questions.md', QUESTIONS);
  const now = new Date(2026, 11, 3, 21, 0).getTime();
  const file = writeAnswer(v.inbox, 'q-20261203-delivery', '  Delivered on time.  ', now);
  assert.equal(file, '2026-12-03-cevap-q-20261203-delivery.md');
  assert.equal(fs.readFileSync(path.join(v.inbox, file), 'utf8'), '---\ntype: answer\nquestion: q-20261203-delivery\ndate: 2026-12-03\nsource: orkestra\n---\nDelivered on time.\n');
  assert.equal(writeAnswer(v.inbox, 'q-20261203-delivery', 'more', now), '2026-12-03-cevap-q-20261203-delivery-2.md', 'never overwrites');
  fs.renameSync(path.join(v.inbox, file), path.join(v.inbox, '2026-11-30-cevap-q-20261203-reply.md'));
  const answered = openQuestions(v.root, v.inbox).map((question) => [question.id, question.answered]);
  assert.deepEqual(answered, [['q-20261203-interview', false], ['q-20261203-delivery', true], ['q-20261203-reply', true]]);
});

test('nothing is written for an empty answer or a malformed id; the questions file is never touched', () => {
  const v = vault();
  v.write('90-AI/memory/working/Open Questions.md', QUESTIONS);
  assert.equal(writeAnswer(v.inbox, 'q-20261203-delivery', '   '), null);
  assert.equal(writeAnswer(v.inbox, '../../etc/x', 'hi'), null);
  assert.deepEqual(fs.readdirSync(v.inbox), []);
  assert.equal(fs.readFileSync(path.join(v.root, '90-AI/memory/working/Open Questions.md'), 'utf8'), QUESTIONS);
});

test("the card carries the evening round's state, and is null without a vault", () => {
  const v = vault();
  v.write('90-AI/heartbeats/last-run.json', JSON.stringify({ evening_round: { status: 'ok', started: '2026-12-03T19:00:00+03:00', finished: '2026-12-03T19:20:00+03:00' } }));
  const card = todayCard(v.root, v.inbox);
  assert.deepEqual(card.round, { status: 'ok', at: '2026-12-03T19:20:00+03:00' });
  assert.equal(card.canAnswer, true);
  assert.equal(todayCard('', v.inbox), null);
});
