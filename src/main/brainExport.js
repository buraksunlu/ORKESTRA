'use strict';
// "🧠 Günü kaydet": turns the day's Claude Code work into session notes in a second-brain vault's inbox folder.
// The day is read locally (dayDigest.js). One small `claude -p` call (Haiku; no tools, MCP servers, hooks or
// slash commands, so it costs little more than its input) writes the notes. Each note becomes a new file, so
// nothing already in the vault is changed.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { buildDigest, digestText, shorten } = require('./dayDigest');
const { projectNotes } = require('./vaultProjects');

const MODELS = ['haiku', 'sonnet']; // the first is the default: cheap; sonnet reads the work more accurately
const CALL_TIMEOUT_MS = 180 * 1000;
const EXISTING_NOTE_CHARS = 1200; // each note already in the inbox today, as the model sees it
const LOOK_BACK_MS = 24 * 60 * 60 * 1000; // the first run, or one after a long break, looks back a day at most

// The note format when the vault has no rules file of its own.
const DEFAULT_RULES = `One note per project, at most ~30 lines, no code (give file paths instead).
Front matter: type: session-note, project, date (YYYY-MM-DD), source.
Sections: what was done; decisions (and why); learned / problems solved; next.`;

function localDate(ms) {
  const date = new Date(ms);
  const pad = (number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Where this run starts: the last save, but never more than a day back.
function startOfRun(lastSavedAt, now) {
  return Math.max(lastSavedAt || 0, now - LOOK_BACK_MS);
}

// Notes already in the inbox for today (e.g. from the user's own save command), so the model does not repeat them.
function todaysNotes(inboxDir, today) {
  let names = [];
  try {
    names = fs.readdirSync(inboxDir).filter((name) => name.startsWith(today) && name.endsWith('.md'));
  } catch {
    return [];
  }
  return names.map((name) => {
    let text = '';
    try {
      text = fs.readFileSync(path.join(inboxDir, name), 'utf8');
    } catch {}
    return { name, text: shorten(text, EXISTING_NOTE_CHARS) };
  });
}

function buildPrompt({ digest, rules, existing, today, language }) {
  const existingText = existing.length ? existing.map((note) => `--- ${note.name}\n${note.text}`).join('\n') : '(none)';
  return `You turn a day of Claude Code work into session notes for a second-brain vault.
Today is ${today}.

RULES FOR NOTES (from the vault; follow their format and language):
${rules || `${DEFAULT_RULES}\nWrite in ${language === 'en' ? 'English' : 'Turkish'}.`}

NOTES ALREADY IN THE INBOX TODAY (do not repeat what they say):
${existingText}

WORK (typed messages, Claude's closing replies and commit subjects, all cut short):
${digest}

Write one note per project with notable work that the notes above do not already cover. Skip projects with
nothing notable (only questions, nothing done). Write only what the work shows; do not invent decisions or
reasons. If the format has a "source" field, set it to "orkestra". Never include code or secrets (keys, tokens,
passwords, connection strings).
Answer with only a JSON array and no other text:
[{"project": "<project name>", "topic": "<2-4 word kebab-case topic>", "note": "<the whole note in markdown, front matter included>"}]
Answer [] when nothing is worth a note.`;
}

// The notes in the model's answer; anything that is not a well-formed note is dropped.
function parseNotes(answer) {
  const text = String(answer || '');
  const first = text.indexOf('[');
  const last = text.lastIndexOf(']');
  if (first < 0 || last < first) return [];
  let items;
  try {
    items = JSON.parse(text.slice(first, last + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(items)) return [];
  return items.filter((item) => item && typeof item.project === 'string' && typeof item.note === 'string' && item.note.trim());
}

// A file-name part: lower case, letters, digits and dashes only.
function slug(text) {
  const cleaned = String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.slice(0, 40) || 'not';
}

// "2026-12-03-orkestra-queue-settings.md"; never an existing file's name.
function noteFileName(inboxDir, today, note) {
  const base = `${today}-${slug(note.project)}-${slug(note.topic)}`;
  let name = `${base}.md`;
  for (let copy = 2; fs.existsSync(path.join(inboxDir, name)); copy += 1) name = `${base}-${copy}.md`;
  return name;
}

// The model chosen in Settings, or the default when the setting holds anything else.
function noteModel(chosen) {
  if (MODELS.includes(chosen)) return chosen;
  return MODELS[0];
}

// One `claude -p` call with the prompt on stdin. Resolves with { text, costUsd }.
function askClaude({ claude, PATH, env, prompt, cwd, model }) {
  const args = ['-p', '--model', noteModel(model), '--tools', '', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', '--setting-sources', '', '--output-format', 'json'];
  return new Promise((resolve, reject) => {
    const child = spawn(claude, args, { cwd, env: { ...env, PATH } });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill(), CALL_TIMEOUT_MS);
    child.stdout.on('data', (data) => (out += data));
    child.stderr.on('data', (data) => (err += data));
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(shorten(err || out || `claude exited with ${code}`, 300)));
      try {
        const answer = JSON.parse(out);
        resolve({ text: answer.result || '', costUsd: answer.total_cost_usd || 0 });
      } catch {
        resolve({ text: out, costUsd: 0 });
      }
    });
    child.stdin.end(prompt);
  });
}

// The whole run. settings: { vault, inbox, rulesFile, language, model }; tools: { claude, PATH, env, transcripts, tmpDir }.
// Resolves with { notes: [{ project, file }], projects: [names read], costUsd } or { error }.
async function saveDay(settings, tools, { lastSavedAt, now = Date.now() } = {}) {
  if (!settings.vault || !settings.inbox || !fs.existsSync(settings.inbox)) return { error: 'no-inbox' };
  const sinceMs = startOfRun(lastSavedAt, now);
  const projects = await buildDigest(tools.transcripts(), { sinceMs, skip: [settings.vault], projectNotes: projectNotes(settings.vault) });
  if (!projects.length) return { notes: [], projects: [], costUsd: 0 }; // nothing new: no model call at all
  const today = localDate(now);
  let rules = '';
  if (settings.rulesFile) {
    try {
      rules = fs.readFileSync(settings.rulesFile, 'utf8');
    } catch {}
  }
  const prompt = buildPrompt({ digest: digestText(projects), rules, existing: todaysNotes(settings.inbox, today), today, language: settings.language });
  const answer = await askClaude({ claude: tools.claude, PATH: tools.PATH, env: tools.env, prompt, cwd: tools.tmpDir, model: settings.model });
  const notes = parseNotes(answer.text).map((note) => {
    const file = noteFileName(settings.inbox, today, note);
    fs.writeFileSync(path.join(settings.inbox, file), note.note.trim() + '\n', { flag: 'wx' });
    return { project: note.project, file };
  });
  return { notes, projects: projects.map((project) => project.name), costUsd: answer.costUsd };
}

module.exports = { saveDay, noteModel, buildPrompt, parseNotes, noteFileName, slug, startOfRun, todaysNotes, localDate };
