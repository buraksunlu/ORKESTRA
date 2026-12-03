'use strict';
// What was done in Claude Code since a given time, read from Claude Code's own conversation records and git:
// per project, the messages typed and Claude's closing reply of each turn (cut short) and the commit subjects.
// No model is involved; the result is small enough to hand to one cheap summarizing call (brainExport.js).
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { execFileSync } = require('child_process');
const { noteForDir } = require('./vaultProjects');

const PROMPT_CHARS = 300; // a typed message, cut to this length
const REPLY_CHARS = 500; // Claude's closing reply of a turn
const PROJECT_CHARS = 4000; // all turns of one project together
const COMMIT_LIMIT = 20;

function shorten(text, max) {
  const flat = String(text).replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1)}…`;
}

function textBlocks(content) {
  return content.filter((block) => block && block.type === 'text' && typeof block.text === 'string').map((block) => block.text);
}

// A message the user typed. Tool results, command output and the reminders Claude Code adds come in the same
// kind of entry; they are left out.
function typedText(entry) {
  if (entry.isMeta || entry.isSidechain || !entry.message) return '';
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

// One conversation's turns since `sinceMs`: each typed message with the last thing Claude wrote after it.
async function readConversation(file, sinceMs) {
  const conversation = { cwd: null, title: null, turns: [] };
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
    if (!entry.timestamp || Date.parse(entry.timestamp) < sinceMs) continue;
    if (entry.type === 'user') {
      const prompt = typedText(entry);
      if (!prompt) continue;
      turn = { prompt: shorten(prompt, PROMPT_CHARS), reply: '' };
      conversation.turns.push(turn);
      if (entry.cwd) conversation.cwd = entry.cwd;
    } else if (entry.type === 'assistant' && turn) {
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

function commitSubjects(dir, sinceMs) {
  try {
    const out = execFileSync('git', ['-C', dir, 'log', `--since=${new Date(sinceMs).toISOString()}`, '--format=%s', `-n${COMMIT_LIMIT}`], {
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

// A project's turns cut down to `budget` characters: the first turn (it usually says what the work is about)
// and as many of the latest as fit, with a line saying how many were left out between them.
function fitTurns(turns, budget = PROJECT_CHARS) {
  const size = (turn) => turn.prompt.length + turn.reply.length;
  let used = turns.length ? size(turns[0]) : 0;
  let keepFrom = turns.length;
  while (keepFrom > 1 && used + size(turns[keepFrom - 1]) <= budget) {
    keepFrom -= 1;
    used += size(turns[keepFrom]);
  }
  if (keepFrom <= 1) return turns;
  const skipped = keepFrom - 1;
  return [turns[0], { prompt: `(${skipped} turns left out)`, reply: '' }, ...turns.slice(keepFrom)];
}

// The vault's name for a project when one of its notes names the repository; the folder name otherwise.
function projectName(dir, projectNotes) {
  const note = noteForDir(dir, projectNotes);
  if (note) return note.name;
  return path.basename(dir);
}

// Groups conversations by project, leaving out folders under `skip` (the vault itself, temporary folders).
function groupByProject(conversations, skip, projectNotes = []) {
  const projects = new Map();
  for (const conversation of conversations) {
    if (!conversation.cwd || !conversation.turns.length) continue;
    const dir = projectDir(conversation.cwd);
    if (isInside(dir, skip) || isInside(conversation.cwd, skip)) continue;
    if (!projects.has(dir)) projects.set(dir, { name: projectName(dir, projectNotes), dir, titles: [], turns: [] });
    const project = projects.get(dir);
    if (conversation.title) project.titles.push(conversation.title);
    project.turns.push(...conversation.turns);
  }
  return [...projects.values()];
}

// Temporary folders, where test runs and throwaway sessions live: never project work.
function temporaryFolders() {
  return [os.tmpdir(), '/tmp', '/private/tmp', '/private/var/folders'];
}

// transcripts: [{ full, mtime }] (search.js allTranscripts); projectNotes: vaultProjects.js projectNotes;
// temporary: folders never counted as project work (tests pass [] since their files live there).
// Returns the projects worked on since `sinceMs`.
async function buildDigest(transcripts, { sinceMs, skip = [], projectNotes = [], temporary = temporaryFolders() }) {
  const recent = transcripts.filter((file) => file.mtime >= sinceMs);
  const conversations = [];
  for (const file of recent) {
    try {
      conversations.push(await readConversation(file.full, sinceMs));
    } catch {}
  }
  const projects = groupByProject(conversations, [...skip, ...temporary], projectNotes);
  for (const project of projects) {
    project.turns = fitTurns(project.turns);
    project.commits = commitSubjects(project.dir, sinceMs);
  }
  return projects.sort((a, b) => a.name.localeCompare(b.name));
}

// The digest as compact text for the model.
function digestText(projects, home = os.homedir()) {
  const blocks = projects.map((project) => {
    const lines = [`### ${project.name} (${project.dir.replace(home, '~')})`];
    if (project.titles.length) lines.push(`Conversations: ${[...new Set(project.titles)].join('; ')}`);
    if (project.commits.length) lines.push('Commits:', ...project.commits.map((subject) => `- ${subject}`));
    lines.push('Turns:');
    for (const turn of project.turns) {
      lines.push(`User: ${turn.prompt}`);
      if (turn.reply) lines.push(`Claude: ${turn.reply}`);
    }
    return lines.join('\n');
  });
  return blocks.join('\n\n');
}

module.exports = { buildDigest, digestText, readConversation, fitTurns, typedText, shorten };
