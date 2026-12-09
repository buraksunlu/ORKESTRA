'use strict';
// "🧠 Günü kaydet": turns Claude Code work not yet in a note into session notes in a second-brain vault's inbox
// folder. The work is read locally (dayDigest.js), from where each conversation's last save stopped, and
// written day by day: one small `claude -p` call per chunk (no tools, MCP servers, hooks or slash commands, so
// it costs little more than its input). Each note becomes a new file, so nothing already in the vault changes.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { spawnCommand, stopProcess } = require('./claudeEnv');
const { readConversation, sortOutWork, workByDay, planCalls, commitsFor, digestText, temporaryFolders, shorten } = require('./dayDigest');
const { projectNotes } = require('./vaultProjects');

const MODELS = ['haiku', 'sonnet']; // the first is the default: cheap; sonnet reads the work more accurately
const CALL_TIMEOUT_MS = 180 * 1000;
const EXISTING_NOTE_CHARS = 1200; // each note already in the inbox for the day, as the model sees it
const FIRST_LOOK_BACK_MS = 24 * 60 * 60 * 1000; // the very first save looks back a day
const MAX_LOOK_BACK_MS = 7 * 24 * 60 * 60 * 1000; // work older than a week is not written; the user is told
const DUE_PROMPTS = 15; // a session that finishes a turn saves in the background after this many messages…
const DUE_AFTER_MS = 45 * 60 * 1000; // …or once its oldest unsaved message is this old

// The note format when the vault has no rules file of its own.
const DEFAULT_RULES = `One note per project, at most ~30 lines, no code (give file paths instead).
Front matter: type: session-note, project, date (YYYY-MM-DD), source.
Sections: what was done; decisions (and why); learned / problems solved; next.`;

// ---- progress: how far each conversation is already in notes

// From brain.json: `done` holds, per conversation record file, the time of the last entry already written into
// a note; `floor` is where a record never saved before starts. An older brain.json held only lastSavedAt.
function loadProgress(saved, now) {
  const data = saved || {};
  const floor = data.floor || data.lastSavedAt || now - FIRST_LOOK_BACK_MS;
  return { floor, done: { ...(data.done || {}) } };
}

function savedUntil(progress, file) {
  if (progress.done[file]) return progress.done[file];
  return progress.floor;
}

function markSaved(progress, file, at) {
  if (at > (progress.done[file] || 0)) progress.done[file] = at;
}

// The conversations with work not in a note yet, each read from where its last save stopped. Work older than
// MAX_LOOK_BACK_MS is passed over and counted, so the user hears about it instead of losing it silently.
async function readUnsaved(transcripts, progress, now) {
  const oldest = now - MAX_LOOK_BACK_MS;
  const conversations = [];
  let tooOld = 0;
  for (const transcript of transcripts) {
    const since = savedUntil(progress, transcript.full);
    if (transcript.mtime <= since) continue;
    let conversation;
    try {
      conversation = await readConversation(transcript.full, since);
    } catch {
      continue;
    }
    const old = conversation.turns.filter((turn) => turn.at < oldest);
    if (old.length) {
      tooOld += old.length;
      markSaved(progress, transcript.full, Math.max(...old.map((turn) => turn.lastAt)));
      conversation.turns = conversation.turns.filter((turn) => turn.at >= oldest);
    }
    conversations.push(conversation);
  }
  return { conversations, tooOld };
}

// A session finishing a turn: is its unsaved work (sessions.js brainWork) big or old enough to save now?
function saveIsDue(work, now) {
  if (!work || !work.prompts) return false;
  if (work.prompts >= DUE_PROMPTS) return true;
  return now - work.since >= DUE_AFTER_MS;
}

// ---- the note files

// Notes already in the inbox for a day (from an earlier save or the user's own save command), so the model
// does not repeat them.
function notesOfDay(inboxDir, day) {
  let names = [];
  try {
    names = fs.readdirSync(inboxDir).filter((name) => name.startsWith(day) && name.endsWith('.md'));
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
function noteFileName(inboxDir, day, note) {
  const base = `${day}-${slug(note.project)}-${slug(note.topic)}`;
  let name = `${base}.md`;
  for (let copy = 2; fs.existsSync(path.join(inboxDir, name)); copy += 1) name = `${base}-${copy}.md`;
  return name;
}

// ---- the model call

function buildPrompt({ digest, rules, existing, date, language }) {
  const existingText = existing.length ? existing.map((note) => `--- ${note.name}\n${note.text}`).join('\n') : '(none)';
  return `You turn Claude Code work into session notes for a second-brain vault.
The work below was done on ${date}; date the notes ${date}.

RULES FOR NOTES (from the vault; follow their format and language):
${rules || `${DEFAULT_RULES}\nWrite in ${language === 'en' ? 'English' : 'Turkish'}.`}

NOTES ALREADY IN THE INBOX FOR ${date} (an earlier save may have covered part of this work; do not repeat them):
${existingText}

WORK (typed messages, Claude's closing replies and commit subjects, all cut short):
${digest}

Write one note per project with notable work that the notes above do not already cover. Skip projects with
nothing notable (only questions, nothing done). Write only what the work shows; do not invent decisions or
reasons. If the format has a "source" field, set it to "orkestra". When the rules ask for tags (for example
on decisions the user made, or on signals that only apply to one project), add them every time: the user
picking one of the options Claude offered ("A ile devam") is the user's own decision. Never include code or
secrets (keys, tokens, passwords, connection strings).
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

// The model chosen in Settings, or the default when the setting holds anything else.
function noteModel(chosen) {
  if (MODELS.includes(chosen)) return chosen;
  return MODELS[0];
}

// One `claude -p` call with the prompt on stdin. Resolves with { text, costUsd }. `signal` stops it (quitting).
function askClaude({ claude, PATH, env, prompt, cwd, model, signal }) {
  const args = ['-p', '--model', noteModel(model), '--tools', '', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', '--setting-sources', '', '--output-format', 'json'];
  return new Promise((resolve, reject) => {
    const command = spawnCommand(claude, args); // claude.cmd on Windows goes through cmd.exe (claudeEnv.js)
    const child = spawn(command.file, command.args, { cwd, env: { ...env, PATH }, windowsVerbatimArguments: command.verbatim });
    let out = '';
    let err = '';
    const stop = () => stopProcess(child);
    const timer = setTimeout(stop, CALL_TIMEOUT_MS);
    const finish = () => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', stopForQuit);
    };
    // Quitting does not wait for the call to wind down: a process that lingers after the kill, or leaves a child
    // holding its output open, would hold up the quit until it ends on its own.
    const stopForQuit = () => {
      stop();
      finish();
      reject(new Error('stopped'));
    };
    if (signal) signal.addEventListener('abort', stopForQuit, { once: true });
    child.stdout.on('data', (data) => (out += data));
    child.stderr.on('data', (data) => (err += data));
    child.on('error', (error) => {
      finish();
      reject(error);
    });
    child.on('close', (code) => {
      finish();
      if (signal && signal.aborted) return reject(new Error('stopped'));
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

// ---- the run

// One chunk of one day: the model call, its notes written as new files, then the progress moved past the
// chunk's turns and saved at once, so a later failure never writes them twice nor loses them.
async function writeChunk(parts, day, run) {
  const { settings, tools, progress, result } = run;
  const partsWithCommits = parts.map((part) => ({ ...part, commits: commitsFor(part) }));
  const prompt = buildPrompt({ digest: digestText(partsWithCommits), rules: run.rules, existing: notesOfDay(settings.inbox, day), date: day, language: settings.language });
  const answer = await askClaude({ claude: tools.claude, PATH: tools.PATH, env: tools.env, prompt, cwd: tools.tmpDir, model: settings.model, signal: run.signal });
  for (const note of parseNotes(answer.text)) {
    const file = noteFileName(settings.inbox, day, note);
    fs.writeFileSync(path.join(settings.inbox, file), note.note.trim() + '\n', { flag: 'wx' });
    result.notes.push({ project: note.project, file });
  }
  result.costUsd += answer.costUsd;
  for (const part of parts) {
    for (const turn of part.turns) markSaved(progress, turn.file, turn.lastAt);
  }
  tools.saveProgress(progress);
}

// Oldest day first, so a stop part-way leaves only the newest work for the next run.
// The chunks are listed first so `onProgress` can say how many of them are written.
async function writeDays(days, run) {
  const chunks = [];
  for (const { day, projects } of days) {
    for (const parts of planCalls(projects)) chunks.push({ parts, day });
  }
  reportProgress(run, 0, chunks.length);
  for (let index = 0; index < chunks.length; index++) {
    if (run.signal && run.signal.aborted) throw new Error('stopped');
    await writeChunk(chunks[index].parts, chunks[index].day, run);
    reportProgress(run, index + 1, chunks.length);
  }
}

function reportProgress(run, done, total) {
  if (run.onProgress) run.onProgress({ done, total });
}

// Waits for `work` at most `limitMs` (quitting): resolves with its result, or { error: 'timeout' } past the limit.
function finishWithin(work, limitMs) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ error: 'timeout' }), limitMs);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

function readRules(rulesFile) {
  if (!rulesFile) return '';
  try {
    return fs.readFileSync(rulesFile, 'utf8');
  } catch {
    return '';
  }
}

// settings: { vault, inbox, rulesFile, language, model }.
// tools: { claude, PATH, env, tmpDir, transcripts() → [{ full, mtime }], saveProgress(progress), temporary? }.
// options: progress (as last saved), now, onlyFiles (save just these record files), signal (stops the run),
// onProgress({ done, total }) (model calls written so far, out of how many).
// Resolves with { notes: [{ project, file }], projects: [names read], costUsd, tooOld, error? }; on an error the
// notes written before it are kept and their progress saved.
async function saveDay(settings, tools, { progress: saved, now = Date.now(), onlyFiles = null, signal = null, onProgress = null } = {}) {
  if (!settings.vault || !settings.inbox || !fs.existsSync(settings.inbox)) return { error: 'no-inbox' };
  const progress = loadProgress(saved, now);
  let transcripts = tools.transcripts();
  if (onlyFiles) transcripts = transcripts.filter((transcript) => onlyFiles.includes(transcript.full));
  const { conversations, tooOld } = await readUnsaved(transcripts, progress, now);
  const { work, leftOut } = sortOutWork(conversations, [settings.vault, ...(tools.temporary || temporaryFolders())]);
  for (const conversation of leftOut) markSaved(progress, conversation.file, conversation.lastAt);
  const days = workByDay(work, projectNotes(settings.vault));
  const projects = new Set();
  for (const day of days) {
    for (const project of day.projects) projects.add(project.name);
  }
  const result = { notes: [], projects: [...projects], costUsd: 0, tooOld };
  const run = { settings, tools, progress, result, signal, onProgress, rules: readRules(settings.rulesFile) };
  try {
    await writeDays(days, run);
  } catch (error) {
    result.error = error.message;
  }
  tools.saveProgress(progress); // also keeps what was passed over: left-out conversations, work too old
  return result;
}

module.exports = { saveDay, finishWithin, saveIsDue, loadProgress, readUnsaved, noteModel, buildPrompt, parseNotes, noteFileName, slug, notesOfDay };
