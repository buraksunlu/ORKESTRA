'use strict';
// Which vault note belongs to which repository: notes whose front matter has a `repo:` path (e.g. a project's
// session note). A session's folder matching that path gets the note's folder name as its project name, and
// the note itself can be shown to new sessions (sessionContext.js). Only reads the vault.
const fs = require('fs');
const os = require('os');
const path = require('path');

const HEAD_BYTES = 2048; // front matter sits at the top; the rest of a note is never read here
const CACHE_MS = 60 * 1000; // a vault has hundreds of notes; one scan a minute is plenty

let cache = { vault: null, at: 0, notes: [] };

// The folder a path really is, with symlinks resolved; the path itself when it does not exist.
function realDir(dir) {
  try {
    return fs.realpathSync(dir);
  } catch {
    return dir;
  }
}

// A `repo:` value as a folder: "~/Projects/App (old: ~/Desktop/App)" → "/Users/x/Projects/App".
function repoPath(value, home = os.homedir()) {
  let text = String(value || '').trim();
  const note = text.indexOf(' (');
  if (note >= 0) text = text.slice(0, note);
  text = text.replace(/^["']|["']$/g, '').trim();
  if (!text) return '';
  if (text === '~' || text.startsWith('~/')) text = home + text.slice(1);
  return text.replace(/\/+$/, '');
}

// The `repo:` field of a note's front matter, or ''.
function frontMatterRepo(head) {
  const lines = head.split('\n');
  if (lines[0].trim() !== '---') return '';
  for (const line of lines.slice(1)) {
    if (line.trim() === '---') return '';
    const match = line.match(/^repo:\s*(.+)$/);
    if (match) return match[1];
  }
  return '';
}

function readHead(file) {
  let handle;
  try {
    handle = fs.openSync(file, 'r');
    const buffer = Buffer.alloc(HEAD_BYTES);
    const size = fs.readSync(handle, buffer, 0, HEAD_BYTES, 0);
    return buffer.toString('utf8', 0, size);
  } catch {
    return '';
  } finally {
    if (handle !== undefined) fs.closeSync(handle);
  }
}

// Every markdown file under `dir`, leaving out hidden folders (.obsidian, .git, .trash).
function markdownFiles(dir) {
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...markdownFiles(full));
    else if (entry.name.endsWith('.md')) files.push(full);
  }
  return files;
}

// The vault's notes that name a repository: [{ name: the note's folder name, file, repo: real folder }].
function scanProjectNotes(vault, home = os.homedir()) {
  const notes = [];
  for (const file of markdownFiles(vault)) {
    const repo = repoPath(frontMatterRepo(readHead(file)), home);
    if (!repo) continue;
    notes.push({ name: path.basename(path.dirname(file)), file, repo: realDir(repo) });
  }
  return notes;
}

// scanProjectNotes, kept for a minute so starting several sessions does not walk the vault each time.
function projectNotes(vault) {
  if (!vault) return [];
  const now = Date.now();
  if (cache.vault === vault && now - cache.at < CACHE_MS) return cache.notes;
  cache = { vault, at: now, notes: scanProjectNotes(vault) };
  return cache.notes;
}

// The note whose repository holds `dir` (the deepest one when repositories sit inside each other), or null.
function noteForDir(dir, notes) {
  if (!dir) return null;
  const real = realDir(dir);
  let best = null;
  for (const note of notes) {
    const inside = real === note.repo || real.startsWith(note.repo + path.sep);
    if (inside && (!best || note.repo.length > best.repo.length)) best = note;
  }
  return best;
}

module.exports = { projectNotes, scanProjectNotes, noteForDir, repoPath, frontMatterRepo, realDir };
