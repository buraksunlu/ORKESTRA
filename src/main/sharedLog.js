'use strict';
// A shared record for sessions working on the same project at once. Each finished turn adds one line to the
// project's log in Orkestra's data folder (never the vault), and is queued for the project's other sessions:
// hook.sh hands their queue to Claude with their next message (UserPromptSubmit additionalContext).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const KEEP_MS = 2 * 24 * 60 * 60 * 1000; // log lines older than this are trimmed away
const TEXT_CHARS = 150; // the start of Claude's last reply
const PENDING_LIMIT = 5; // at most this many lines reach a session with one message

function shorten(text, max) {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1)}…`;
}

function pad(number) {
  return String(number).padStart(2, '0');
}

// "Orkestra-1a2b3c4d.log": readable, and unique even for two repositories with the same folder name.
function logPath(sharedDir, projectDir) {
  const hash = crypto.createHash('sha1').update(projectDir).digest('hex').slice(0, 8);
  const name = path.basename(projectDir).replace(/[^\w.-]+/g, '-');
  return path.join(sharedDir, `${name}-${hash}.log`);
}

// Where a session's waiting lines are kept as hook output; hook.sh takes the file away when it prints it.
function pendingPath(sharedDir, sessionId) {
  return path.join(sharedDir, 'pending', `${sessionId}.json`);
}

// "21:04 api-fix: Added the retry to the client and its test…"
function formatLine(entry) {
  const time = new Date(entry.at);
  return `${pad(time.getHours())}:${pad(time.getMinutes())} ${entry.name}: ${shorten(entry.text, TEXT_CHARS)}`;
}

// Log lines are JSON with their time first, so old ones can be dropped without understanding the rest.
function trimOld(file, now) {
  let lines = [];
  try {
    lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  } catch {
    return;
  }
  const kept = lines.filter((line) => {
    try {
      return now - JSON.parse(line).at < KEEP_MS;
    } catch {
      return false;
    }
  });
  if (kept.length < lines.length) fs.writeFileSync(file, kept.map((line) => line + '\n').join(''));
}

// Adds one finished turn to the project's log and returns its text line. entry: { at, session, name, text }.
function appendTurn(sharedDir, projectDir, entry) {
  fs.mkdirSync(sharedDir, { recursive: true });
  const file = logPath(sharedDir, projectDir);
  const record = { at: entry.at, session: entry.session, name: entry.name, text: shorten(entry.text, TEXT_CHARS) };
  fs.appendFileSync(file, JSON.stringify(record) + '\n');
  trimOld(file, entry.at);
  return formatLine(entry);
}

function hookOutput(lines) {
  const text = ['Orkestra: other sessions working on this project finished these turns since your last message:', ...lines.map((line) => `- ${line}`)].join('\n');
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: text } });
}

// Adds a line to a session's waiting lines (the newest PENDING_LIMIT) and writes them for hook.sh. Written
// through a temporary file, so the hook never reads half a file. Returns the lines now waiting.
function addPending(sharedDir, sessionId, waiting, line) {
  const lines = [...(waiting || []), line].slice(-PENDING_LIMIT);
  const file = pendingPath(sharedDir, sessionId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, hookOutput(lines));
  fs.renameSync(temporary, file);
  return lines;
}

module.exports = { appendTurn, addPending, pendingPath, logPath, formatLine, hookOutput, KEEP_MS, PENDING_LIMIT };
