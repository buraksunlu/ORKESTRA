'use strict';
// What a new Claude Code session is told about its project: a short summary of the project's session note in
// the second-brain vault (the note whose repo: names the session's repository), so it knows where the work
// stands and which lessons fit the project without being asked. hook.sh hands it to Claude as SessionStart context. Only reads the vault.
// A vault that ships its own card script (90-AI/scripts/session_card.py) makes the card itself; this file's summary is the fallback.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { projectNotes, noteForDir } = require('./vaultProjects');
const { python, withUtf8 } = require('./python');
const { projectDir, isInside, temporaryFolders } = require('./dayDigest');

const MAX_LINES = 60;
// Headings of the session-note format the vault uses (Turkish, or English for a vault set up in English),
// matched at their start; a note with none of them is summarized from its top instead.
const SUMMARY_SECTIONS = ['Proje ne', 'Yarım kalan', 'Sıradaki', 'İlgili dersler', 'What the project is', 'Unfinished', 'Next step', 'Relevant lessons'];
const UPDATED_FIELDS = ['son_guncelleme', 'updated'];
const VAULT_CARD_SCRIPT = path.join('90-AI', 'scripts', 'session_card.py');
const VAULT_CARD_TIMEOUT_MS = 5000;

// A note's front matter fields and the text after it.
function splitNote(text) {
  const lines = text.split('\n');
  const fields = {};
  if (lines[0].trim() !== '---') return { fields, body: lines };
  const end = lines.indexOf('---', 1);
  if (end < 0) return { fields, body: lines };
  for (const line of lines.slice(1, end)) {
    const match = line.match(/^([\w-]+):\s*(.*)$/);
    if (match) fields[match[1]] = match[2].trim();
  }
  return { fields, body: lines.slice(end + 1) };
}

// The note's "## " sections whose heading starts with one of SUMMARY_SECTIONS, heading lines included.
function chosenSections(body) {
  const chosen = [];
  let keeping = false;
  for (const line of body) {
    if (line.startsWith('## ')) {
      const heading = line.slice(3).trim();
      keeping = SUMMARY_SECTIONS.some((start) => heading.startsWith(start));
    }
    if (keeping) chosen.push(line);
  }
  return chosen;
}

// At most MAX_LINES lines, without runs of empty lines; a cut is marked.
function limitLines(lines) {
  const kept = lines.filter((line, index) => line.trim() || (index > 0 && lines[index - 1].trim()));
  if (kept.length <= MAX_LINES) return kept;
  return [...kept.slice(0, MAX_LINES - 1), '… (cut short; the whole note is in the vault)'];
}

// The summary of one note, with a line saying where it comes from and how fresh it is.
function noteSummary(text, relativePath) {
  const { fields, body } = splitNote(text);
  let lines = chosenSections(body);
  if (!lines.length) lines = body;
  const updatedField = UPDATED_FIELDS.find((name) => fields[name]);
  const updated = updatedField ? `, last updated ${fields[updatedField]}` : '';
  const header = `Podium: summary of this project's session note in the user's second-brain vault (${relativePath}${updated}). It says where the work stood; check the code before relying on it.`;
  return [header, '', ...limitLines(lines)].join('\n').trim();
}

// The vault's own card for `cwd` ('' when it has no project there), or null when the vault has no card script
// or the script failed, so the caller falls back to the summary below. The script stays silent inside an
// Podium session (ORKESTRA_SESSION) so that a global hook does not add the same card twice; Podium asks it
// from its own process, where that variable must not leak in.
function vaultCard(cwd, vault, PATH) {
  const script = path.join(vault, VAULT_CARD_SCRIPT);
  if (!fs.existsSync(script)) return null;
  const env = withUtf8({ ...process.env, PATH: PATH || process.env.PATH });
  delete env.ORKESTRA_SESSION;
  const program = python(env);
  if (!program) return null;
  try {
    const output = execFileSync(program, [script], { input: JSON.stringify({ cwd }), env, encoding: 'utf8', timeout: VAULT_CARD_TIMEOUT_MS, stdio: ['pipe', 'pipe', 'ignore'] });
    return output.trim();
  } catch {
    return null;
  }
}

// The summary for a session opened in `cwd`, or '' when there is none: no vault, a session in the vault itself
// or in a temporary folder, or no note naming the session's repository. (Tests pass their own `temporary`.)
// `PATH` is the login shell's, so Python is found when the app was started from the Dock.
function contextFor(cwd, vault, temporary = temporaryFolders(), PATH = '') {
  if (!vault || !cwd) return '';
  if (isInside(cwd, [vault, ...temporary])) return '';
  const card = vaultCard(cwd, vault, PATH);
  if (card !== null) return card;
  const note = noteForDir(projectDir(cwd), projectNotes(vault));
  if (!note) return '';
  let text = '';
  try {
    text = fs.readFileSync(note.file, 'utf8');
  } catch {
    return '';
  }
  return noteSummary(text, path.relative(vault, note.file));
}

// What hook.sh prints for Claude Code: the summary as SessionStart additionalContext.
function hookOutput(text) {
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } });
}

module.exports = { contextFor, noteSummary, hookOutput, MAX_LINES };
