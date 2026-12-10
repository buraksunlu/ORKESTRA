'use strict';
// Setting up a new second-brain vault (vaultSetup.js): what lands in it for each language, that Podium can
// read what the template writes, and the optional link into ~/.claude (a temporary folder here).
const test = require('node:test');
const assert = require('node:assert');
const { withUtf8 } = require('../src/main/python');
// Windows installs Python as `python`; `python3` there may be only the Microsoft Store's stub.
const PYTHON = process.platform === 'win32' ? 'python' : 'python3';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { setupVault, targetPath, fillIn, WORDS, PROFILE_IMPORT } = require('../src/main/vaultSetup');
const { todayCard } = require('../src/main/todayCard');
const { noteSummary } = require('../src/main/sessionContext');

function place() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ork-vault-setup-'));
}

function allFiles(folder) {
  const found = [];
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) found.push(...allFiles(full));
    else found.push(full);
  }
  return found;
}

test('a template path keeps only its language, loses the language mark and turns dot- into a dot', () => {
  assert.equal(targetPath('Templates/Daily Note.tr.md', 'tr', {}), 'Templates/Daily Note.md');
  assert.equal(targetPath('Templates/Daily Note.en.md', 'tr', {}), null);
  assert.equal(targetPath('dot-claude/agents/organizer.md', 'en', {}), '.claude/agents/organizer.md');
  assert.equal(targetPath('70-Wiki/me/{{FOR_CLAUDE}}.en.md', 'en', WORDS.en), '70-Wiki/me/for-claude.md');
});

test('only known keys are filled in; note-template braces stay for Obsidian', () => {
  assert.equal(fillIn('## {{DAY_SUMMARY}} {{date:YYYY-MM-DD}} {{title}} {{UNKNOWN}}', WORDS.en), '## Day summary {{date:YYYY-MM-DD}} {{title}} {{UNKNOWN}}');
});

test('both languages have the same words', () => {
  assert.deepEqual(Object.keys(WORDS.tr).sort(), Object.keys(WORDS.en).sort());
});

test('a Turkish vault gets Turkish headings, every placeholder filled and a first commit', () => {
  const result = setupVault({ place: place(), language: 'tr', now: new Date(2026, 0, 2) });
  assert.equal(path.basename(result.vault), WORDS.tr.FOLDER_NAME);
  const files = allFiles(result.vault).map((file) => path.relative(result.vault, file).split(path.sep).join('/'));
  for (const name of ['CLAUDE.md', '.claude/settings.json', '.gitignore', '90-AI/INBOX_RULE.md', '90-AI/skills/scheduled-run.md', '90-AI/scripts/round_marker.py', '70-Wiki/me/claude-icin.md', 'Templates/Daily Note.md']) {
    assert.ok(files.includes(name), name);
  }
  assert.ok(!files.some((name) => /\.(tr|en)\.md$/.test(name) || /(^|\/)dot-/.test(name)));
  for (const file of allFiles(result.vault)) assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /\{\{[A-Z_]+\}\}/, file);
  assert.match(fs.readFileSync(path.join(result.vault, 'Templates/Daily Note.md'), 'utf8'), /## Gün özeti\n/);
  assert.match(fs.readFileSync(path.join(result.vault, '70-Wiki/log.md'), 'utf8'), /\[2026-01-02\] setup/);
  assert.ok(fs.statSync(path.join(result.vault, '00-Inbox')).isDirectory());
  assert.equal(result.inbox, path.join(result.vault, '00-Inbox'));
  assert.equal(result.history, true);
  assert.equal(execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: result.vault }).toString().trim(), '1');
});

test('an English vault gets English headings and the English "for Claude" page', () => {
  const result = setupVault({ place: place(), language: 'en' });
  assert.equal(path.basename(result.vault), 'Second Brain');
  assert.ok(fs.existsSync(path.join(result.vault, '70-Wiki/me/for-claude.md')));
  assert.match(fs.readFileSync(path.join(result.vault, 'Templates/Daily Note.md'), 'utf8'), /## Day summary\n[\s\S]*## For tomorrow\n/);
  assert.match(fs.readFileSync(path.join(result.vault, '90-AI/INBOX_RULE.md'), 'utf8'), /## Signals from the user/);
});

test('a folder that already holds files is never written into', () => {
  const where = place();
  fs.mkdirSync(path.join(where, 'Second Brain'));
  fs.writeFileSync(path.join(where, 'Second Brain', 'mine.md'), 'keep');
  const result = setupVault({ place: where, language: 'en' });
  assert.equal(result.error, 'not-empty');
  assert.deepEqual(fs.readdirSync(path.join(where, 'Second Brain')), ['mine.md']);
});

test('the profile link points at the vault page and the import line is added once, after what was there', () => {
  const claudeDir = place();
  fs.writeFileSync(path.join(claudeDir, 'CLAUDE.md'), '# My rules');
  const first = setupVault({ place: place(), language: 'en', linkToClaude: true, claudeDir });
  const second = setupVault({ place: place(), language: 'en', linkToClaude: true, claudeDir });
  const link = path.join(claudeDir, 'second-brain-for-claude.md');
  assert.equal(fs.readlinkSync(link), path.join(second.vault, '70-Wiki/me/for-claude.md'));
  assert.notEqual(first.vault, second.vault);
  const memory = fs.readFileSync(path.join(claudeDir, 'CLAUDE.md'), 'utf8');
  assert.ok(memory.startsWith('# My rules\n'));
  assert.equal(memory.split(PROFILE_IMPORT).length - 1, 1);
});

test('without the link nothing is written to the Claude folder', () => {
  const claudeDir = place();
  setupVault({ place: place(), language: 'tr', claudeDir });
  assert.deepEqual(fs.readdirSync(claudeDir), []);
});

test("Podium reads an English vault's day notes, questions and session notes", () => {
  const { vault, inbox } = setupVault({ place: place(), language: 'en' });
  const words = WORDS.en;
  const dayNote = `## ${words.AI_SESSIONS}\n- [[Alpha – ${words.PROJECT_NOTE}]] – work\n\n## ${words.DAY_SUMMARY}\n- Alpha: shipped\n\n## ${words.TOMORROW}\n- test it\n\n## ${words.SYSTEM_NOTES}\n- news\n`;
  fs.writeFileSync(path.join(vault, '50-Daily/2026-01-02.md'), dayNote);
  const questions = path.join(vault, '90-AI/memory/working/Open Questions.md');
  fs.appendFileSync(questions, `\n- q-20260102-reply | Any reply? | ${words.Q_PROJECT}: Alpha | ${words.Q_OPEN}: 2026-01-01\n`);
  fs.writeFileSync(path.join(inbox, `2026-01-03-${words.ANSWER}-q-20260102-reply.md`), 'yes');
  const card = todayCard(vault, inbox);
  assert.deepEqual(card.days[0], {
    date: '2026-01-02',
    projects: [{ name: 'Alpha', done: ['shipped'], next: [] }],
    other: { done: [], next: ['test it'] },
    system: ['news'],
  });
  assert.deepEqual(card.questions, [{ id: 'q-20260102-reply', text: 'Any reply?', project: 'Alpha', since: '2026-01-01', answered: true }]);
  const note = `---\n${words.UPDATED_FIELD}: 2026-01-02\n---\n## ${words.ABOUT}\n- an app\n## ${words.SO_FAR}\n- old work\n## ${words.NEXT_STEP}\n- ship\n## ${words.LESSONS}\n- test first\n`;
  const summary = noteSummary(note, 'x.md');
  assert.match(summary, /## What the project is[\s\S]*## Next step[\s\S]*## Relevant lessons/);
  assert.doesNotMatch(summary, /old work/);
});

test("the vault's round marker script runs in the new vault", () => {
  const { vault } = setupVault({ place: place(), language: 'en' });
  const script = path.join(vault, '90-AI/scripts/round_marker.py');
  const output = execFileSync(PYTHON, [script, 'due', '--now', '2026-01-02T20:00:00'], { cwd: vault }).toString();
  assert.equal(output.trim(), 'due');
});

// A project with a session note in the inbox, laid out the way the evening round leaves it.
function addProject(vault, words, repo) {
  const folder = path.join(vault, '10-Projects', 'Demo');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, `Demo – ${words.PROJECT_NOTE}.md`),
    `---\nrepo: ${repo}\n${words.UPDATED_FIELD}: 2026-01-02\n---\n## ${words.NEXT_STEP}\n- ship the menu\n`);
  fs.writeFileSync(path.join(vault, '00-Inbox', '2026-01-02-demo-menu.md'),
    `---\ntype: session-note\nproject: Demo\ndate: 2026-01-02\n---\n## ${words.DECISIONS}\n- ${words.USER_TAG} Menu on the left.\n`);
}

for (const language of ['tr', 'en']) {
  test(`the new vault's card, decision log, claim check and check marker scripts run (${language})`, () => {
    const words = WORDS[language];
    const { vault } = setupVault({ place: place(), language });
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'ork-vault-repo-'));
    addProject(vault, words, repo);
    const scripts = path.join(vault, '90-AI/scripts');
    const env = withUtf8(process.env); // as Podium runs Python (python.js)
    delete env.ORKESTRA_SESSION;
    const run = (script, args = [], input = '') =>
      execFileSync(PYTHON, [path.join(scripts, script), ...args], { cwd: vault, env, input }).toString();

    const card = run('session_card.py', [], JSON.stringify({ cwd: repo }));
    assert.match(card, /ship the menu/);
    assert.match(card, new RegExp(`## ${words.CORRECTIONS}`));

    assert.match(run('decision_log.py'), /Demo \+1/);
    const log = fs.readFileSync(path.join(vault, '10-Projects/Demo', `Demo – ${words.DECISION_LOG}.md`), 'utf8');
    assert.ok(log.includes(`- ${words.USER_TAG} Menu on the left.`));
    assert.match(run('decision_log.py'), /nothing new/);

    assert.match(run('claim_check.py', ['Demo']), /- ship the menu[\s\S]*Git: not a git repository/);
    assert.equal(run('kontrol_marker.py', ['due']).trim(), 'due');
  });
}
