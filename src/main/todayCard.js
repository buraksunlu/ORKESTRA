'use strict';
// The sidebar's "Bugün" card, read from the second-brain vault: the newest daily note's summary and plans for
// tomorrow, the first open questions, and the evening round's state. An answer to a question is written as a
// new note in the vault's inbox; nothing else in the vault is changed.
const fs = require('fs');
const path = require('path');
const { lastRun } = require('./eveningRound');

const SUMMARY_LINES = 4;
const QUESTION_LIMIT = 3;
const DAILY_NAME = /^\d{4}-\d{2}-\d{2}\.md$/; // 50-Daily also holds weekly reviews; only day notes count
const QUESTION_ID = /^q-[a-z0-9-]+$/;
// The day note headings the card shows, exactly as the vault's daily notes write them: a vault set up in
// Turkish or in English (vaultTemplate/words.json).
const DAILY_SECTIONS = { summary: ['Gün özeti', 'Day summary'], tomorrow: ['Yarın için', 'For tomorrow'] };
// The word in an answer note's name, in the language Orkestra shows (either one counts as answered).
const ANSWER_WORDS = { tr: 'cevap', en: 'answer' };

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

// The non-empty lines under the heading "## <name>" (the first of `names` found), up to the next heading.
function section(text, names) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => names.some((name) => line.trim() === `## ${name}`));
  if (start < 0) return [];
  const found = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ')) break;
    if (line.trim()) found.push(line.trim());
  }
  return found;
}

// The newest day note with a summary or plans for tomorrow: { date, summary, tomorrow }, or null. Today's note
// stays nearly empty until the evening round fills it, so the day before is shown until then.
function latestDaily(vault) {
  const folder = path.join(vault, '50-Daily');
  let names = [];
  try {
    names = fs.readdirSync(folder).filter((name) => DAILY_NAME.test(name));
  } catch {
    return null;
  }
  names.sort().reverse();
  for (const name of names) {
    const text = readText(path.join(folder, name));
    const summary = section(text, DAILY_SECTIONS.summary).slice(0, SUMMARY_LINES);
    const tomorrow = section(text, DAILY_SECTIONS.tomorrow);
    if (summary.length || tomorrow.length) return { date: name.slice(0, 10), summary, tomorrow };
  }
  return null;
}

// Answered when the inbox holds an answer note for it ("<any date>-cevap-<id>.md" or "-answer-", or a "-2" copy).
function isAnswered(inboxNames, id) {
  const answerName = new RegExp(`-(cevap|answer)-${id}(-\\d+)?\\.md$`); // id is only [a-z0-9-] (QUESTION_ID)
  return inboxNames.some((name) => answerName.test(name));
}

// One line of Open Questions.md: "- q-<id> | <question> | proje: <project> | açık: <date>", or null. A vault
// set up in English writes "project:" and "open:".
function parseQuestion(line) {
  const parts = line.slice(2).split(' | ');
  const id = parts[0].trim();
  if (!QUESTION_ID.test(id) || !parts[1]) return null;
  const project = (parts[2] || '').replace(/^(proje|project):\s*/, '').trim();
  const since = (parts[3] || '').replace(/^(açık|open):\s*/, '').trim();
  return { id, text: parts[1].trim(), project, since };
}

// The first QUESTION_LIMIT open questions, each marked when it has been answered.
function openQuestions(vault, inbox) {
  const text = readText(path.join(vault, '90-AI', 'memory', 'working', 'Open Questions.md'));
  let inboxNames = [];
  try {
    inboxNames = fs.readdirSync(inbox);
  } catch {}
  const questions = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('- q-')) continue;
    const question = parseQuestion(line);
    if (question) questions.push({ ...question, answered: isAnswered(inboxNames, question.id) });
    if (questions.length === QUESTION_LIMIT) break;
  }
  return questions;
}

// Everything the card shows, or null when no vault is chosen.
function todayCard(vault, inbox) {
  if (!vault) return null;
  const run = lastRun(vault);
  const round = run ? { status: run.status, at: run.finished || run.started || null } : null;
  return { daily: latestDaily(vault), questions: openQuestions(vault, inbox), round, canAnswer: !!inbox && fs.existsSync(inbox) };
}

function localDate(ms) {
  const date = new Date(ms);
  const pad = (number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// The answer as a new note "YYYY-MM-DD-cevap-<id>.md" ("-answer-" in English) in the inbox, for the evening
// round to apply. Returns the file name, or null when there is nothing to write.
function writeAnswer(inbox, id, answer, now = Date.now(), language = 'tr') {
  const text = String(answer || '').trim();
  if (!inbox || !QUESTION_ID.test(id) || !text) return null;
  const date = localDate(now);
  const base = `${date}-${ANSWER_WORDS[language] || ANSWER_WORDS.tr}-${id}`;
  let name = `${base}.md`;
  for (let copy = 2; fs.existsSync(path.join(inbox, name)); copy += 1) name = `${base}-${copy}.md`;
  const note = `---\ntype: answer\nquestion: ${id}\ndate: ${date}\nsource: orkestra\n---\n${text}\n`;
  fs.writeFileSync(path.join(inbox, name), note, { flag: 'wx' });
  return name;
}

module.exports = { todayCard, latestDaily, openQuestions, writeAnswer, section };
