'use strict';
// Every prompt the user typed in a session's conversation, read from Claude Code's record of it, for the queue
// window's "See all". The session itself keeps only its last five (sessions.js recentPrompts).
const fs = require('fs');
const readline = require('readline');
const { typedText } = require('./dayDigest');

// [{ text, at }], newest first. Tool results, reminders and the messages Claude Code hands in are left out
// (dayDigest.typedText). A conversation that has no record yet has no prompts.
async function allPrompts(file) {
  if (!file || !fs.existsSync(file)) return [];
  const prompts = [];
  const lines = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.includes('"type":"user"')) continue; // most lines are Claude's; skip them before parsing
    const prompt = promptOf(line);
    if (prompt) prompts.push(prompt);
  }
  return prompts.reverse();
}

function promptOf(line) {
  let entry;
  try {
    entry = JSON.parse(line);
  } catch {
    return null;
  }
  if (entry.type !== 'user') return null;
  const text = typedText(entry);
  if (!text) return null;
  return { text, at: Date.parse(entry.timestamp) || 0 };
}

module.exports = { allPrompts };
