'use strict';
// The helpers behind the "your second brain is ready" guide (renderer/brainGuide.js): the folder the vault's
// project scan reads, how many projects are in it, where Obsidian is installed, and how far back the very
// first note save looks. Plain Node, no Electron.
const fs = require('fs');
const os = require('os');
const path = require('path');

const SCAN_SCRIPT = path.join('90-AI', 'scripts', 'scan_projects.py');
// The script's line naming the folders whose every subfolder is a project, e.g. AUTO_SCAN_FOLDERS = ["~/Projects"].
const SCAN_LINE = /^AUTO_SCAN_FOLDERS = (\[.*\])$/m;
const FIRST_SAVE_LOOK_BACK_MS = 7 * 24 * 60 * 60 * 1000; // a new second brain starts with the last week's work
// The guide's steps that the user does or skips; the vault and its projects folder are read from disk instead.
const GUIDE_STEPS = ['obsidian', 'notes', 'round', 'today'];

// The folders the vault's project scan reads, as written in its script ("~" kept), or [] when it cannot be read.
function scanFolders(vault) {
  try {
    const script = fs.readFileSync(path.join(vault, SCAN_SCRIPT), 'utf8');
    const match = script.match(SCAN_LINE);
    if (!match) return [];
    // The template writes the list with double quotes only, so it reads as JSON.
    const folders = JSON.parse(match[1]);
    return Array.isArray(folders) ? folders.filter((folder) => typeof folder === 'string') : [];
  } catch {
    return [];
  }
}

// Points the vault's project scan at one folder. A folder in the home folder is written with "~", so the vault
// keeps no user name. Returns false when the script is missing or has no such line.
function setScanFolder(vault, folder) {
  const file = path.join(vault, SCAN_SCRIPT);
  if (!fs.existsSync(file)) return false;
  const script = fs.readFileSync(file, 'utf8');
  if (!SCAN_LINE.test(script)) return false;
  const line = `AUTO_SCAN_FOLDERS = ${JSON.stringify([withTilde(folder)])}`;
  fs.writeFileSync(file, script.replace(SCAN_LINE, line));
  return true;
}

function withTilde(folder) {
  const home = os.homedir();
  if (folder !== home && !folder.startsWith(home + path.sep)) return folder;
  const inside = path.relative(home, folder).split(path.sep).join('/');
  return inside ? `~/${inside}` : '~';
}

function expandTilde(folder) {
  if (folder === '~') return os.homedir();
  if (folder.startsWith('~/')) return path.join(os.homedir(), folder.slice(2));
  return folder;
}

// How many of the folder's subfolders are git repositories: what the daily round will follow.
function projectCount(folder) {
  let entries;
  try {
    entries = fs.readdirSync(expandTilde(folder), { withFileTypes: true });
  } catch {
    return 0;
  }
  let count = 0;
  for (const entry of entries) {
    if (entry.isDirectory() && fs.existsSync(path.join(expandTilde(folder), entry.name, '.git'))) count++;
  }
  return count;
}

// Where Obsidian is installed, or null. Only the usual places are looked at.
function obsidianApp(platform = process.platform, env = process.env) {
  const places = [];
  if (platform === 'darwin') places.push('/Applications/Obsidian.app', path.join(os.homedir(), 'Applications', 'Obsidian.app'));
  if (platform === 'win32' && env.LOCALAPPDATA) {
    places.push(path.join(env.LOCALAPPDATA, 'Programs', 'Obsidian', 'Obsidian.exe'), path.join(env.LOCALAPPDATA, 'Obsidian', 'Obsidian.exe'));
  }
  return places.find((place) => fs.existsSync(place)) || null;
}

// The note save's record before the guide's first save. Someone who never saved notes starts a week back, not
// the usual one day, so the new vault has something to show; an existing record is left as it is.
function firstSaveRecord(saved, now = Date.now()) {
  if (saved) return saved;
  return { floor: now - FIRST_SAVE_LOOK_BACK_MS, done: {} };
}

// The guide's saved state for this vault: { vault, steps: { obsidian: 'done' | 'skipped', … } }. A guide saved
// for another vault, or none, starts over.
function guideFor(saved, vault) {
  if (!saved || saved.vault !== vault) return { vault, steps: {} };
  return { vault, steps: { ...(saved.steps || {}) } };
}

// The guide with one step marked 'done' or 'skipped'; unknown steps and marks are ignored.
function markStep(guide, step, mark) {
  if (!GUIDE_STEPS.includes(step) || !['done', 'skipped'].includes(mark)) return guide;
  return { ...guide, steps: { ...guide.steps, [step]: mark } };
}

module.exports = { scanFolders, setScanFolder, projectCount, obsidianApp, firstSaveRecord, guideFor, markStep, withTilde, expandTilde, GUIDE_STEPS };
