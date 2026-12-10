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
- q-20261203-fifth | Fifth? | proje: Echo | açık: 2026-11-12
- q-20261203-sixth | Sixth? | proje: Foxtrot | açık: 2026-11-10
`;

test("the newest day note with a summary or plans is shown, so before the evening round it is yesterday's", () => {
  const v = vault();
  v.write('50-Daily/2026-12-02.md', '## Gün özeti\n- Alpha: one\n\n## Yarın için\n- Alpha: ship it\n');
  v.write('50-Daily/2026-12-03.md', '## Sistem notları\n- only system notes so far\n');
  v.write('50-Daily/2026-W49 Weekly Review.md', '## Gün özeti\n- not a day note\n');
  const daily = latestDaily(v.root);
  assert.equal(daily.date, '2026-12-02');
  assert.deepEqual(daily.projects, [{ name: 'Alpha', done: ['one'], next: ['ship it'] }]);
});

test('the day note becomes one block per project, in the order of its AI sessions', () => {
  const v = vault();
  v.write('50-Daily/2026-12-04.md', [
    '## AI oturumları',
    '- [[Chess-Game – Oturum Notu]] – health bar works.',
    '- (tarama) [[Planner – Oturum Notu]] – monthly view.',
    '- [[Quiet – Oturum Notu]] – a small fix.',
    '',
    '## Gün özeti',
    '- Chess-Game moved the most: death screen in code → [[2026-12-04 - Chess]].',
    '- Planner: monthly view and **English** commits.',
    '- Three questions were answered.',
    '',
    '## Yarın için',
    '- Chess-Game: try it on the phone.',
    '- Job-Hunt: apply to two roles.',
    '',
    '## Sistem notları',
    '- A rule changed.',
    '',
    '---',
    '[[Current Context]] · [[Heartbeats]]',
  ].join('\n'));
  const daily = latestDaily(v.root);
  assert.deepEqual(daily.projects, [
    { name: 'Chess-Game', done: ['moved the most: death screen in code'], next: ['try it on the phone.'] },
    { name: 'Planner', done: ['monthly view and **English** commits.'], next: [] },
    { name: 'Quiet', done: ['a small fix.'], next: [] },
    { name: 'Job-Hunt', done: [], next: ['apply to two roles.'] },
  ], 'a project without a summary line shows its sessions sentence; the trailing → [[link]] is dropped');
  assert.deepEqual(daily.other, { done: ['Three questions were answered.'], next: [] });
  assert.deepEqual(daily.system, ['A rule changed.'], 'the footer after --- is not a system note');
});

test('a day note with only one of the two sections shows just that one', () => {
  const v = vault();
  v.write('50-Daily/2026-12-03.md', '## Yarın için\n- rest\n');
  const daily = latestDaily(v.root);
  assert.deepEqual(daily.projects, []);
  assert.deepEqual(daily.other, { done: [], next: ['rest'] });
});

test('only "- q-" lines become questions, split on " | ", every one that is well formed', () => {
  const v = vault();
  v.write('90-AI/memory/working/Open Questions.md', QUESTIONS);
  const questions = openQuestions(v.root, v.inbox);
  assert.deepEqual(questions.map((question) => question.id), ['q-20261203-interview', 'q-20261203-delivery', 'q-20261203-reply', 'q-20261203-fourth', 'q-20261203-fifth', 'q-20261203-sixth']);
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
  assert.deepEqual(answered.slice(0, 3), [['q-20261203-interview', false], ['q-20261203-delivery', true], ['q-20261203-reply', true]]);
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

test("the day's decisions go into their project's block: the user's own and Claude's, each listed", () => {
  const v = vault();
  v.write('50-Daily/2026-12-08.md', '## AI oturumları\n- [[Chess-Game – Oturum Notu]] – boards done.\n\n## Gün özeti\n- Chess-Game: boards approved.\n');
  v.write('10-Projects/Chess-Game/Chess-Game – Kararlar.md', [
    '# Chess-Game – Kararlar',
    '## 2026-12-07 · [[2026-12-07-chess-old]]',
    '- [Burak] An older decision.',
    '## 2026-12-08 · [[2026-12-08-chess-boards]]',
    '- [Burak] The player does not pick the board.',
    '  a continuation line',
    '- #118: Walls are impassable squares.',
    '- [#119] A reference, not a tag.',
    '- [[Planner – Oturum Notu]] uses the same week logic.',
    '- [README](https://example.com) was updated.',
  ].join('\n'));
  v.write('10-Projects/Planner/Planner – Kararlar.md', '## 2026-12-08 · [[2026-12-08-planner]]\n- Two-finger swipe changes the week.\n');
  const daily = latestDaily(v.root);
  assert.deepEqual(daily.projects, [
    {
      name: 'Chess-Game',
      done: ['boards approved.'],
      next: [],
      decisions: ['The player does not pick the board.'],
      claudeDecisions: ['#118: Walls are impassable squares.', '[#119] A reference, not a tag.', '[[Planner – Oturum Notu]] uses the same week logic.', '[README](https://example.com) was updated.'],
    },
    { name: 'Planner', done: [], next: [], decisions: [], claudeDecisions: ['Two-finger swipe changes the week.'] },
  ]);
});

test('the card carries the newest day notes, newest first, skipping a day the round has not filled yet', () => {
  const v = vault();
  v.write('50-Daily/2026-12-08.md', '## Gün özeti\n- Alpha: older\n');
  v.write('50-Daily/2026-12-09.md', '## Gün özeti\n- Beta: yesterday\n');
  v.write('50-Daily/2026-12-10.md', '## Gün özeti\n- Alpha: today\n');
  v.write('50-Daily/2026-12-11.md', '## Sistem notları\n- not filled yet\n');
  const card = todayCard(v.root, v.inbox);
  assert.deepEqual(card.days.map((day) => day.date), ['2026-12-10', '2026-12-09', '2026-12-08']);
});
