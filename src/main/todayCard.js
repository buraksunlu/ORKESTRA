'use strict';
// The sidebar's "Bugün" card, read from the second-brain vault: the newest daily notes' summaries and plans for
// tomorrow grouped by project, each day's decisions (the user's and Claude's) in its project's block, the system
// notes, every open question, and the evening round's state. An answer to a question is written as a
// new note in the vault's inbox; nothing else in the vault is changed.
const fs = require('fs');
const path = require('path');
const { lastRun } = require('./eveningRound');

const DAILY_NAME = /^\d{4}-\d{2}-\d{2}\.md$/; // 50-Daily also holds weekly reviews; only day notes count
// How many day notes the card carries: a morning round can start today's note with one project while yesterday's
// work sits in yesterday's note, so a single day hides most of it.
const DAYS_SHOWN = 7;
const QUESTION_ID = /^q-[a-z0-9-]+$/;
// The day note headings the card shows, exactly as the vault's daily notes write them: a vault set up in
// Turkish or in English (vaultTemplate/words.json).
const DAILY_SECTIONS = { sessions: ['AI oturumları', 'AI sessions'], summary: ['Gün özeti', 'Day summary'], tomorrow: ['Yarın için', 'For tomorrow'], system: ['Sistem notları', 'System notes'] };
// "- [[Orkestra – Oturum Notu]] – one sentence" (an AI sessions line): the project's name and the sentence.
const SESSION_LINE = /\[\[([^\]|]+?) – [^\]]+\]\]\s*[–-]\s*(.*)$/;
// "Orkestra: did this" (a summary or plans line that starts with a one-word project name and a colon).
const PROJECT_PREFIX = /^([A-Za-z0-9][\w.-]*):\s+/;
// The "→ [[note]]" a line ends with: a link for Obsidian, noise on the card.
const TRAILING_LINK = /\s*→\s*\[\[[^\]]+\]\]\.?$/;
// A project's decision log, written by the vault's decision_log.py: 10-Projects/<Project>/<Project> – Kararlar.md.
const DECISION_LOG = / – (Kararlar|Decisions)\.md$/;
// "[Burak] picked A": a decision the user made. The tag is the user's name, so any bracketed word counts;
// a bracket that starts with a digit or # is a reference ("[#118]"), not a tag. A wikilink ("[[Note]]") or a
// markdown link ("[text](url)") is not one either: a tag is always followed by a space.
const USER_TAG = /^\[([^[\]\d#][^\]]*)\]\s+/;
// The word in an answer note's name, in the language Orkestra shows (either one counts as answered).
const ANSWER_WORDS = { tr: 'cevap', en: 'answer' };

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

// The non-empty lines under the heading "## <name>" (the first of `names` found), up to the next heading or the
// "---" rule above a note's footer links.
function section(text, names) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => names.some((name) => line.trim() === `## ${name}`));
  if (start < 0) return [];
  const found = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ') || line.trim() === '---') break;
    if (line.trim()) found.push(line.trim());
  }
  return found;
}

// A day note bullet without its dash and its trailing "→ [[note]]" link.
function bulletText(line) {
  return line.replace(/^[-*]\s+/, '').replace(TRAILING_LINK, '').trim();
}

// The projects of the AI sessions section, in order: [{ name, sentence }].
function sessionProjects(lines) {
  const projects = [];
  for (const line of lines) {
    const match = line.match(SESSION_LINE);
    if (match) projects.push({ name: match[1].trim(), sentence: bulletText(match[2]) });
  }
  return projects;
}

// The project a summary or plans line is about, and the line without the "Name:" in front: { name, text }.
// A line that starts with a known project's name counts even without a colon (the name is then dropped too, as
// the block shows it); name is null for the rest.
function splitProject(text, knownNames) {
  for (const name of knownNames) {
    if (!text.startsWith(name)) continue;
    const rest = text.slice(name.length);
    if (rest.startsWith(':')) return { name, text: rest.slice(1).trim() };
    if (rest.startsWith(' ')) return { name, text: rest.trim() };
  }
  const prefix = text.match(PROJECT_PREFIX);
  if (prefix) return { name: prefix[1], text: text.slice(prefix[0].length) };
  return { name: null, text };
}

// The day's summary and plans as one block per project: { projects: [{ name, done, next }], other: { done, next } }.
// A project with no summary line shows its AI sessions sentence instead, so every project of the day is there.
function groupByProject(sessions, summary, tomorrow) {
  const projects = sessions.map((session) => ({ name: session.name, done: [], next: [] }));
  const other = { done: [], next: [] };
  const blockFor = (name) => {
    if (!name) return other;
    let block = projects.find((project) => project.name === name);
    if (!block) {
      block = { name, done: [], next: [] };
      projects.push(block);
    }
    return block;
  };
  const knownNames = sessions.map((session) => session.name);
  for (const line of summary) {
    const { name, text } = splitProject(bulletText(line), knownNames);
    blockFor(name).done.push(text);
  }
  for (const line of tomorrow) {
    const { name, text } = splitProject(bulletText(line), knownNames);
    blockFor(name).next.push(text);
  }
  for (const session of sessions) {
    const block = blockFor(session.name);
    if (!block.done.length && session.sentence) block.done.push(session.sentence);
  }
  return { projects: projects.filter((project) => project.done.length || project.next.length), other };
}

// The top-level bullets logged under one day's headings ("## 2026-12-08 · [[note]]") of one decision log.
function decisionsOn(text, date) {
  const bullets = [];
  let inDay = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('## ')) inDay = line.startsWith(`## ${date}`);
    else if (inDay && line.startsWith('- ')) bullets.push(line.slice(2).trim());
  }
  return bullets;
}

// The day's decisions per project, from the vault's decision logs: { <project>: { mine, others } }, where mine
// holds the user's own decisions (tag taken off) and others Claude's. Empty for a vault without logs.
function decisionsOfDay(vault, date) {
  const found = {};
  let folders = [];
  try {
    folders = fs.readdirSync(path.join(vault, '10-Projects'), { withFileTypes: true }).filter((entry) => entry.isDirectory());
  } catch {
    return found;
  }
  for (const folder of folders) {
    const dir = path.join(vault, '10-Projects', folder.name);
    let names = [];
    try {
      names = fs.readdirSync(dir).filter((name) => DECISION_LOG.test(name));
    } catch {}
    for (const name of names) {
      const bullets = decisionsOn(readText(path.join(dir, name)), date);
      if (!bullets.length) continue;
      const mine = bullets.filter((bullet) => USER_TAG.test(bullet)).map((bullet) => bullet.replace(USER_TAG, ''));
      const others = bullets.filter((bullet) => !USER_TAG.test(bullet));
      found[folder.name] = { mine, others };
    }
  }
  return found;
}

// Puts each project's decisions into its block; a project with decisions but no block gets one of its own.
// Blocks without decisions keep their plain { name, done, next } shape.
function addDecisions(projects, decisions) {
  for (const [name, { mine, others }] of Object.entries(decisions)) {
    let block = projects.find((project) => project.name.toLowerCase() === name.toLowerCase());
    if (!block) {
      block = { name, done: [], next: [] };
      projects.push(block);
    }
    block.decisions = mine;
    block.claudeDecisions = others;
  }
  return projects;
}

// The newest `count` day notes with a summary or plans for tomorrow, newest first: [{ date, projects, other,
// system }]. A day note without either (today's, before the round fills it) is skipped.
function recentDays(vault, count) {
  const folder = path.join(vault, '50-Daily');
  let names = [];
  try {
    names = fs.readdirSync(folder).filter((name) => DAILY_NAME.test(name));
  } catch {
    return [];
  }
  names.sort().reverse();
  const days = [];
  for (const name of names) {
    if (days.length >= count) break;
    const day = readDay(vault, name.slice(0, 10), readText(path.join(folder, name)));
    if (day) days.push(day);
  }
  return days;
}

// One day note as the card shows it, or null when it has no summary and no plans yet.
function readDay(vault, date, text) {
  const summary = section(text, DAILY_SECTIONS.summary);
  const tomorrow = section(text, DAILY_SECTIONS.tomorrow);
  if (!summary.length && !tomorrow.length) return null;
  const sessions = sessionProjects(section(text, DAILY_SECTIONS.sessions));
  const system = section(text, DAILY_SECTIONS.system).map(bulletText);
  const { projects, other } = groupByProject(sessions, summary, tomorrow);
  return { date, projects: addDecisions(projects, decisionsOfDay(vault, date)), other, system };
}

// The newest day note with a summary or plans, or null.
function latestDaily(vault) {
  return recentDays(vault, 1)[0] || null;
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

// Every open question, in the file's order (the most important first), each marked when it has been answered.
// There is no cap: the vault asks only what is really open, so the card shows all of it.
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
  }
  return questions;
}

// Everything the card shows, or null when no vault is chosen.
function todayCard(vault, inbox) {
  if (!vault) return null;
  const run = lastRun(vault);
  const round = run ? { status: run.status, at: run.finished || run.started || null } : null;
  return { days: recentDays(vault, DAYS_SHOWN), questions: openQuestions(vault, inbox), round, canAnswer: !!inbox && fs.existsSync(inbox) };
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

module.exports = { todayCard, latestDaily, recentDays, openQuestions, writeAnswer, section };
