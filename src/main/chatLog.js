'use strict';
// A session's conversation as the phone shows it: the user's messages, Claude's replies and one short line per
// tool Claude ran, read from the end of Claude Code's own record (the transcript .jsonl). Thinking, tool
// output and Claude Code's bookkeeping lines are left out.
const fs = require('fs');
const path = require('path');

const TAIL_BYTES = 2 * 1024 * 1024; // tool output makes lines long; this reaches back past the last few turns
const MAX_ITEMS = 80;
// The phone asks for more when scrolled to the top (older messages), up to this many, reading back as many
// times further into the file, up to MOST_BYTES.
const MOST_ITEMS = 2000;
const MOST_BYTES = 32 * 1024 * 1024;
const MAX_TEXT = 4000;

// The last `bytes` of the file; the first line is cut in half there, so it is dropped.
function tailLines(file, bytes) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - bytes);
    const buffer = Buffer.alloc(size - start);
    fs.readSync(fd, buffer, 0, buffer.length, start);
    const lines = buffer.toString('utf8').split('\n');
    return start > 0 ? lines.slice(1) : lines;
  } finally {
    fs.closeSync(fd);
  }
}

// The short line for one tool call: its name and the one argument that says what it did. A shell command
// shows Claude's own description of it when there is one, which reads better on a phone than the command.
function toolLine(name, input) {
  const args = input || {};
  if (args.file_path) return `${name}(${path.basename(args.file_path)})`;
  if (args.description) return `${name}(${firstLine(args.description)})`;
  if (args.command) return `${name}(${firstLine(args.command)})`;
  if (args.pattern) return `${name}(${firstLine(args.pattern)})`;
  return name;
}

function firstLine(text) {
  const line = String(text).split('\n')[0];
  return line.length > 80 ? `${line.slice(0, 79)}…` : line;
}

function clip(text) {
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text;
}

// What the user typed, or null for lines that are not a typed message: tool results, Claude Code's notes
// (isMeta) and the wrappers it puts around command output. A slash command shows as the command itself.
function userText(entry) {
  if (entry.isMeta) return null;
  const content = entry.message.content;
  const text = typeof content === 'string' ? content : typedText(content);
  if (!text) return null;
  const command = text.match(/<command-name>([^<]+)<\/command-name>/);
  if (command) return command[1];
  if (text.startsWith('<') || text.startsWith('[Request interrupted')) return null;
  return text.trim() || null;
}

function typedText(content) {
  if (!Array.isArray(content)) return '';
  if (content.some((part) => part && part.type === 'tool_result')) return '';
  return content
    .filter((part) => part && part.type === 'text')
    .map((part) => part.text)
    .join('\n');
}

// One assistant line can hold text and tool calls; each becomes its own item.
function assistantItems(entry) {
  const items = [];
  const content = Array.isArray(entry.message.content) ? entry.message.content : [];
  for (const part of content) {
    if (!part) continue;
    if (part.type === 'text' && part.text.trim()) items.push({ kind: 'claude', text: clip(part.text.trim()), at: entry.timestamp });
    if (part.type === 'tool_use') items.push({ kind: 'tool', text: toolLine(part.name, part.input), at: entry.timestamp });
  }
  return items;
}

function itemsOf(entry) {
  if (!entry || !entry.message || entry.isSidechain) return [];
  if (entry.type === 'assistant') return assistantItems(entry);
  if (entry.type !== 'user') return [];
  const text = userText(entry);
  return text ? [{ kind: 'user', text: clip(text), at: entry.timestamp }] : [];
}

// The last `maxItems` messages of the transcript at `file` (80 unless more are asked for), oldest first. Empty
// when there is no file yet.
function chatLog(file, maxItems = MAX_ITEMS) {
  if (!file) return [];
  const wanted = Math.min(MOST_ITEMS, Math.max(MAX_ITEMS, Math.floor(Number(maxItems)) || MAX_ITEMS));
  let lines;
  try {
    lines = tailLines(file, Math.min(MOST_BYTES, TAIL_BYTES * Math.ceil(wanted / MAX_ITEMS)));
  } catch {
    return [];
  }
  const items = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    items.push(...itemsOf(entry));
  }
  return items.slice(-wanted);
}

module.exports = { chatLog, toolLine, MAX_ITEMS };
