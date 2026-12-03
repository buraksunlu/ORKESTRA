'use strict';
// What was done in Claude Code, read from Claude Code's own conversation records and git: the messages typed
// and Claude's closing reply of each turn (cut short), grouped by day and project, then packed into chunks
// small enough for one cheap summarizing call each (brainExport.js). No model is involved here.
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { execFileSync } = require('child_process');
const { noteForDir } = require('./vaultProjects');

const PROMPT_CHARS = 800; // a typed message; kept long, since the user's corrections and preferences are in them
const REPLY_CHARS = 500; // Claude's closing reply of a turn
const SHORT_REPLY_CHARS = 150; // replies are cut to this when a chunk would be too big
const CALL_CHARS = 12000; // the work handed to one model call
const PART_CHARS = 300; // room for a project's heading, titles and commits within a chunk
const COMMIT_LIMIT = 20;
const COMMIT_GRACE_MS = 60 * 1000; // a commit made right after a turn's last reply still belongs to it

function shorten(text, max) {
  const flat = String(text).replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1)}…`;
}

function localDate(ms) {
  const date = new Date(ms);
  const pad = (number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function textBlocks(content) {
  return content.filter((block) => block && block.type === 'text' && typeof block.text === 'string').map((block) => block.text);
}

// A message the user typed. Tool results, command output, compaction summaries and the reminders Claude Code
// adds come in the same kind of entry; they are left out.
function typedText(entry) {
  if (entry.isMeta || entry.isSidechain || entry.isCompactSummary || !entry.message) return '';
  const content = entry.message.content;
  let text = '';
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content) && !content.some((block) => block && block.type === 'tool_result')) text = textBlocks(content).join('\n');
  text = text.trim();
  if (text.startsWith('<')) return ''; // <command-name>, <local-command-stdout>, <system-reminder>…
  return text;
}

function replyText(entry) {
  if (entry.isSidechain || !entry.message || !Array.isArray(entry.message.content)) return '';
  return textBlocks(entry.message.content).join('\n').trim();
}

// Only these lines are parsed; the rest of a record (tool calls, snapshots, costs) is most of its size.
function mayMatter(line) {
  return line.includes('"type":"user"') || line.includes('"type":"assistant"') || line.includes('-title"');
}

// One conversation's turns written after `sinceMs`: each typed message with the last thing Claude wrote after
// it. A turn knows when it was typed (at) and when its last entry was written (lastAt), so a save can say how
// far it got. lastAt of the conversation is its newest entry of any kind.
async function readConversation(file, sinceMs) {
  const conversation = { file, cwd: null, title: null, turns: [], lastAt: 0 };
  let turn = null;
  const lines = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
  for await (const line of lines) {
    if (!mayMatter(line)) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry.type === 'custom-title' && entry.customTitle) conversation.title = entry.customTitle;
    else if (entry.type === 'ai-title' && entry.aiTitle && !conversation.title) conversation.title = entry.aiTitle;
    const at = Date.parse(entry.timestamp);
    if (!at || at <= sinceMs) continue;
    conversation.lastAt = Math.max(conversation.lastAt, at);
    if (entry.type === 'user') {
      const prompt = typedText(entry);
      if (!prompt) continue;
      turn = { prompt: shorten(prompt, PROMPT_CHARS), reply: '', at, lastAt: at, file };
      conversation.turns.push(turn);
      if (entry.cwd) conversation.cwd = entry.cwd;
    } else if (entry.type === 'assistant' && turn) {
      turn.lastAt = at;
      const reply = replyText(entry);
      if (reply) turn.reply = shorten(reply, REPLY_CHARS); // the last one wins: Claude's closing reply
    }
  }
  return conversation;
}

// The repository a folder belongs to; a worktree session belongs to the repository it was made from.
function projectDir(cwd) {
  let top = cwd;
  try {
    top = execFileSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).trim() || cwd;
  } catch {}
  const marker = `${path.sep}.claude${path.sep}worktrees${path.sep}`;
  const at = top.indexOf(marker);
  if (at >= 0) return top.slice(0, at);
  return top;
}

function commitSubjects(dir, sinceMs, untilMs) {
  const range = [`--since=${new Date(sinceMs).toISOString()}`, `--until=${new Date(untilMs).toISOString()}`];
  try {
    const out = execFileSync('git', ['-C', dir, 'log', ...range, '--format=%s', `-n${COMMIT_LIMIT}`], {
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

function isInside(dir, parents) {
  return parents.some((parent) => dir === parent || dir.startsWith(parent + path.sep));
}

// Temporary folders, where test runs and throwaway sessions live: never project work.
function temporaryFolders() {
  return [os.tmpdir(), '/tmp', '/private/tmp', '/private/var/folders'];
}

// Splits conversations into project work (each given its repository folder as `dir`) and the ones left out:
// no typed message, or opened under a folder in `skip` (the vault itself, temporary folders).
function sortOutWork(conversations, skip) {
  const work = [];
  const leftOut = [];
  for (const conversation of conversations) {
    if (!conversation.cwd || !conversation.turns.length) {
      leftOut.push(conversation);
      continue;
    }
    const dir = projectDir(conversation.cwd);
    if (isInside(dir, skip) || isInside(conversation.cwd, skip)) leftOut.push(conversation);
    else work.push({ ...conversation, dir });
  }
  return { work, leftOut };
}

// The vault's name for a project when one of its notes names the repository; the folder name otherwise.
function projectName(dir, projectNotes) {
  const note = noteForDir(dir, projectNotes);
  if (note) return note.name;
  return path.basename(dir);
}

// The work grouped by the day each turn was typed, then by project:
// [{ day: 'YYYY-MM-DD', projects: [{ name, dir, titles, turns }] }], oldest day first.
function workByDay(work, projectNotes = []) {
  const days = new Map();
  for (const conversation of work) {
    for (const turn of conversation.turns) {
      const day = localDate(turn.at);
      if (!days.has(day)) days.set(day, new Map());
      const projects = days.get(day);
      if (!projects.has(conversation.dir)) projects.set(conversation.dir, { name: projectName(conversation.dir, projectNotes), dir: conversation.dir, titles: [], turns: [] });
      const project = projects.get(conversation.dir);
      if (conversation.title && !project.titles.includes(conversation.title)) project.titles.push(conversation.title);
      project.turns.push(turn);
    }
  }
  const sorted = [...days.keys()].sort();
  return sorted.map((day) => {
    const projects = [...days.get(day).values()].sort((a, b) => a.name.localeCompare(b.name));
    for (const project of projects) project.turns.sort((a, b) => a.at - b.at);
    return { day, projects };
  });
}

function turnsSize(turns) {
  let size = 0;
  for (const turn of turns) size += turn.prompt.length + turn.reply.length;
  return size;
}

// As many of a project's turns as fit in `budget` characters, oldest first: { fitted, rest }. The user's
// messages are never cut; Claude's replies are shortened first, and what still does not fit is left in `rest`
// for the next chunk. At least one turn always fits, so a chunk is never empty.
function fitTurns(turns, budget = CALL_CHARS) {
  if (turnsSize(turns) <= budget) return { fitted: turns, rest: [] };
  const shortReplies = turns.map((turn) => ({ ...turn, reply: shorten(turn.reply, SHORT_REPLY_CHARS) }));
  if (turnsSize(shortReplies) <= budget) return { fitted: shortReplies, rest: [] };
  let count = 1;
  while (count < shortReplies.length && turnsSize(shortReplies.slice(0, count + 1)) <= budget) count += 1;
  return { fitted: shortReplies.slice(0, count), rest: turns.slice(count) };
}

// One day's projects packed into chunks of about `budget` characters: [[{ name, dir, titles, turns }]].
// A project that does not fit in what is left of a chunk starts a new one; one too big for a whole chunk is
// split over several. No turn is ever left out.
function planCalls(projects, budget = CALL_CHARS) {
  const calls = [];
  let current = [];
  let used = 0;
  const startNewCall = () => {
    calls.push(current);
    current = [];
    used = 0;
  };
  for (const project of projects) {
    let turns = project.turns;
    while (turns.length) {
      if (current.length && turnsSize(turns) + PART_CHARS > budget - used) startNewCall();
      const { fitted, rest } = fitTurns(turns, budget - used - PART_CHARS);
      current.push({ ...project, turns: fitted });
      used += turnsSize(fitted) + PART_CHARS;
      turns = rest;
      if (rest.length) startNewCall();
    }
  }
  if (current.length) calls.push(current);
  return calls;
}

// The commits made in a project while these turns ran.
function commitsFor(part) {
  const first = part.turns[0];
  const last = part.turns[part.turns.length - 1];
  return commitSubjects(part.dir, first.at, last.lastAt + COMMIT_GRACE_MS);
}

// One chunk as compact text for the model.
function digestText(parts, home = os.homedir()) {
  const blocks = parts.map((part) => {
    const lines = [`### ${part.name} (${part.dir.replace(home, '~')})`];
    if (part.titles.length) lines.push(`Conversations: ${part.titles.join('; ')}`);
    const commits = part.commits || [];
    if (commits.length) lines.push('Commits:', ...commits.map((subject) => `- ${subject}`));
    lines.push('Turns:');
    for (const turn of part.turns) {
      lines.push(`User: ${turn.prompt}`);
      if (turn.reply) lines.push(`Claude: ${turn.reply}`);
    }
    return lines.join('\n');
  });
  return blocks.join('\n\n');
}

module.exports = {
  readConversation,
  sortOutWork,
  workByDay,
  fitTurns,
  planCalls,
  commitsFor,
  digestText,
  temporaryFolders,
  projectDir,
  isInside,
  typedText,
  shorten,
  localDate,
};
