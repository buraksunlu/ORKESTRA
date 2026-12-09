'use strict';
// Sets up a new second-brain vault from vaultTemplate/: the folders, rules, skills, agents and scripts that
// Podium's notes, evening round, Today card and session summaries expect, with nobody's own notes in it.
// Note headings follow the chosen language (vaultTemplate/words.json). It can also link the vault's "for
// Claude" page into the user's global ~/.claude/CLAUDE.md, so every Claude Code session loads it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const TEMPLATE_DIR = path.join(__dirname, 'vaultTemplate');
const FILES_DIR = path.join(TEMPLATE_DIR, 'files');
const WORDS = JSON.parse(fs.readFileSync(path.join(TEMPLATE_DIR, 'words.json'), 'utf8'));
// Folders the system writes into later; the template (and git) keeps no empty folders, so they are made here.
const EMPTY_FOLDERS = [
  '00-Inbox',
  '10-Projects',
  '20-Areas',
  '30-Resources/Ideas',
  '40-Archive',
  '50-Daily',
  '60-Raw/projects',
  '60-Raw/notes',
  '60-Raw/claude-memory',
  '60-Raw/articles',
  '60-Raw/assets',
  '70-Wiki/projects',
  '70-Wiki/tech',
  '70-Wiki/concepts',
  '70-Wiki/outputs',
  '90-AI/memory/episodic',
  '90-AI/logs',
];
// "Daily Note.tr.md": a file with a language before its extension is made only for that language.
const LANGUAGE_SUFFIX = /\.(tr|en)(\.[a-z]+)$/;
const PROFILE_LINK = 'second-brain-for-claude.md'; // in ~/.claude, pointing at the vault's "for Claude" page
const PROFILE_IMPORT = `@~/.claude/${PROFILE_LINK}`;

function wordsFor(language) {
  return WORDS[language] || WORDS.en;
}

// The text with every {{KEY}} that `values` has filled in. Other braces stay, like the {{date:…}} and
// {{title}} that Obsidian fills in when a note template is used.
function fillIn(text, values) {
  return text.replace(/\{\{([A-Z_]+)\}\}/g, (whole, key) => (key in values ? values[key] : whole));
}

// Where a template file goes in the vault, or null when it belongs to the other language. A "dot-" at the
// start of a name becomes "." (dot-claude → .claude): app packagers may leave dot files out.
function targetPath(relative, language, values) {
  const match = relative.match(LANGUAGE_SUFFIX);
  if (match && match[1] !== language) return null;
  const withoutLanguage = match ? relative.replace(LANGUAGE_SUFFIX, '$2') : relative;
  const parts = withoutLanguage.split('/').map((part) => part.replace(/^dot-/, '.'));
  return fillIn(parts.join('/'), values);
}

// Every file under `folder`, as paths relative to it with "/" between folders. Python's __pycache__ is left out:
// running the template's scripts (tests do) leaves compiled copies next to them, which are not part of a vault.
function templateFiles(folder, prefix = '') {
  const found = [];
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    if (entry.name === '__pycache__') continue;
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...templateFiles(path.join(folder, entry.name), relative));
    else found.push(relative);
  }
  return found;
}

// Read and written one file at a time (not fs.cpSync): inside the packaged app the template lives in an asar
// archive, which only the plain file calls can read.
function copyTemplate(vault, language, values) {
  for (const relative of templateFiles(FILES_DIR)) {
    const target = targetPath(relative, language, values);
    if (!target) continue;
    const text = fs.readFileSync(path.join(FILES_DIR, relative), 'utf8');
    fs.mkdirSync(path.dirname(path.join(vault, target)), { recursive: true });
    fs.writeFileSync(path.join(vault, target), fillIn(text, values));
  }
  for (const folder of EMPTY_FOLDERS) fs.mkdirSync(path.join(vault, folder), { recursive: true });
}

function hasGitIdentity(vault) {
  try {
    execFileSync('git', ['config', 'user.email'], { cwd: vault, stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

// A git repository with a first commit: vault_commit.sh commits every later change on top of it, so each one
// can be undone. With no git name and e-mail on the Mac, the vault gets its own; otherwise no commit would
// work. Returns false when git is not there (the vault works, only without history).
function startHistory(vault) {
  const run = (args) => execFileSync('git', args, { cwd: vault, stdio: 'pipe' });
  try {
    run(['init', '-q']);
    if (!hasGitIdentity(vault)) {
      run(['config', 'user.name', 'Second brain']);
      run(['config', 'user.email', 'second-brain@localhost']);
    }
    run(['add', '-A']);
    run(['commit', '-q', '-m', 'Set up the second brain']);
    return true;
  } catch {
    return false;
  }
}

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

// ~/.claude/second-brain-for-claude.md points at the vault's page, and the global CLAUDE.md imports it once.
// The link is made again on every setup, so it always points at the newest vault.
function linkProfile(vault, language, claudeDir = path.join(os.homedir(), '.claude')) {
  const page = path.join(vault, '70-Wiki', 'me', `${wordsFor(language).FOR_CLAUDE}.md`);
  const link = path.join(claudeDir, PROFILE_LINK);
  fs.mkdirSync(claudeDir, { recursive: true });
  fs.rmSync(link, { force: true });
  fs.symlinkSync(page, link);
  const memoryFile = path.join(claudeDir, 'CLAUDE.md');
  const current = readText(memoryFile);
  if (current.includes(PROFILE_IMPORT)) return;
  const newline = current && !current.endsWith('\n') ? '\n' : '';
  fs.appendFileSync(memoryFile, `${newline}\n# How to work with me (my second brain's daily round keeps this page up to date)\n${PROFILE_IMPORT}\n`);
}

function localDate(date) {
  const pad = (number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// The vault path as notes show it: the home folder written as ~.
function shownPath(folder) {
  const home = os.homedir();
  return folder.startsWith(home + path.sep) ? `~${folder.slice(home.length)}` : folder;
}

// Builds the vault in a new folder inside `place` ("İkinci Beyin" / "Second Brain"). Returns
// { vault, inbox, rules, history }, or { error: 'not-empty', vault } when that folder already holds files.
// claudeDir is for tests; it defaults to ~/.claude.
function setupVault({ place, language, linkToClaude = false, claudeDir, now = new Date() }) {
  const words = wordsFor(language);
  const chosenLanguage = WORDS[language] ? language : 'en';
  const vault = path.join(place, words.FOLDER_NAME);
  if (fs.existsSync(vault) && fs.readdirSync(vault).length) return { error: 'not-empty', vault };
  const values = { ...words, VAULT: shownPath(vault), TODAY: localDate(now) };
  copyTemplate(vault, chosenLanguage, values);
  const history = startHistory(vault);
  if (linkToClaude) linkProfile(vault, chosenLanguage, claudeDir);
  return { vault, inbox: path.join(vault, '00-Inbox'), rules: path.join(vault, '90-AI', 'INBOX_RULE.md'), history };
}

module.exports = { setupVault, targetPath, fillIn, WORDS, PROFILE_IMPORT };
