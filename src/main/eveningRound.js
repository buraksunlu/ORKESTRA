'use strict';
// Starts the second-brain vault's evening round from Podium, for the days the vault's own scheduled task
// misses. The vault's round_marker.py decides whether a round is due; the round records its own start and
// finish. Podium only marks a round "failed" when its `claude -p` broke and left the marker on "running".
// It also starts the vault's weekly check (/kontrol) when the vault's kontrol_marker.py says it is due. Both share
// one slot: they edit the same project notes, so only one of them runs at a time, and the daily round goes first.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { spawnCommand } = require('./claudeEnv');
const { python, withUtf8 } = require('./python');

const CHECK_EVERY_MS = 15 * 60 * 1000;
const LIMIT_CEILING = 85; // no round while the 5-hour usage limit is used more than this (%); it waits for a reset
const ROUND_MODEL = 'sonnet';
const ROUND_PROMPT = 'Run the daily round per 90-AI/skills/scheduled-run.md, runner=orkestra';
const KONTROL_PROMPT = 'Run the weekly check per 90-AI/skills/kontrol.md, runner=orkestra';
// What the round may do without asking: edit inside the vault (the working folder), read anywhere (it reads
// project repositories too), and only the shell commands its skill uses.
const ROUND_TOOLS = [
  'Read',
  'Glob',
  'Grep',
  'Edit',
  'Write',
  'Bash(python3:*)',
  'Bash(python:*)', // Windows, where python3 may be only the Store's stub
  'Bash(git:*)',
  'Bash(mv -n:*)',
  'Bash(cp -n:*)',
  'Bash(mkdir -p:*)',
  'Bash(ls:*)',
  'Bash(head:*)',
  'Bash(date:*)',
  'Bash(TZ=Europe/Istanbul date:*)',
  'Bash(sh 90-AI/scripts/vault_commit.sh:*)',
];

function markerScript(vault) {
  return path.join(vault, '90-AI', 'scripts', 'round_marker.py');
}

// Only vaults that have the weekly check ship this script; without it Podium never starts one.
function kontrolMarkerScript(vault) {
  return path.join(vault, '90-AI', 'scripts', 'kontrol_marker.py');
}

// The last round as the vault recorded it ({ date, started, finished, status, runner }), or null.
function lastRun(vault) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(vault, '90-AI', 'heartbeats', 'last-run.json'), 'utf8'));
    return data.evening_round || null;
  } catch {
    return null;
  }
}

// True while the 5-hour limit is used past LIMIT_CEILING; a window that has already reset counts as empty.
function limitTooHigh(limits, now = Date.now()) {
  const five = limits && limits.five_hour;
  if (!five || typeof five.used_percentage !== 'number') return false;
  if (five.resets_at && five.resets_at * 1000 <= now) return false;
  return five.used_percentage > LIMIT_CEILING;
}

// Runs a program and resolves with its exit code (or -1 when it could not start).
function exitCodeOf(program, args, options) {
  return new Promise((resolve) => {
    // claude.cmd on Windows goes through cmd.exe (claudeEnv.js); anything else starts as it is.
    const command = spawnCommand(program, args);
    const child = spawn(command.file, command.args, { ...options, stdio: 'ignore', windowsVerbatimArguments: command.verbatim });
    child.on('error', () => resolve(-1));
    child.on('close', (code) => resolve(code === null ? -1 : code));
  });
}

function roundArgs(prompt = ROUND_PROMPT) {
  // No Podium --settings: its hooks (notes, shared log, project summary) must not run inside the round.
  // The prompt comes first: --allowedTools takes every value after it, so a prompt there would be read as a tool.
  return ['-p', prompt, '--model', ROUND_MODEL, '--strict-mcp-config', '--permission-mode', 'acceptEdits', '--allowedTools', ROUND_TOOLS.join(',')];
}

// The checks, every CHECK_EVERY_MS and once at start. tools: { claude, PATH, env }; vault() and limits() give
// the current values; onChange() is called when a round starts or ends. Returns { check, running, stop }.
function startRoundChecks({ vault, limits, tools, onChange = () => {} }) {
  let round = null; // the round Podium started, while it runs; two rounds never overlap
  // UTF-8 Python for the markers here and for every script the round's Claude runs (python.js).
  const env = withUtf8({ ...tools.env, PATH: tools.PATH });

  async function check() {
    const folder = vault();
    if (round || !folder || !tools.claude || !fs.existsSync(markerScript(folder))) return 'skipped';
    if (limitTooHigh(limits())) return 'limit';
    if (!python(env)) return 'no-python';
    const due = await exitCodeOf(python(env), [markerScript(folder), 'due'], { cwd: folder, env });
    if (round) return 'not-due';
    if (due !== 0) return startKontrolIfDue(folder);
    round = runRound(folder);
    onChange();
    return 'started';
  }

  // The weekly check, when no round is due. The vault decides (a week passed, external disks plugged in, no
  // round running); Podium records the attempt first, so a check that breaks is not retried every 15 minutes.
  async function startKontrolIfDue(folder) {
    const marker = kontrolMarkerScript(folder);
    if (!fs.existsSync(marker)) return 'not-due';
    const due = await exitCodeOf(python(env), [marker, 'due'], { cwd: folder, env });
    if (due !== 0 || round) return 'not-due';
    round = runKontrol(folder, marker);
    onChange();
    return 'kontrol-started';
  }

  async function runKontrol(folder, marker) {
    await exitCodeOf(python(env), [marker, 'start'], { cwd: folder, env });
    const code = await exitCodeOf(tools.claude, roundArgs(KONTROL_PROMPT), { cwd: folder, env });
    round = null;
    onChange();
    return code;
  }

  async function runRound(folder) {
    const code = await exitCodeOf(tools.claude, roundArgs(), { cwd: folder, env });
    const run = lastRun(folder);
    if (code !== 0 && run && run.status === 'running') await exitCodeOf(python(env), [markerScript(folder), 'finish', 'failed'], { cwd: folder, env });
    round = null;
    onChange();
    return code;
  }

  const timer = setInterval(check, CHECK_EVERY_MS);
  check();
  return {
    check,
    running: () => round !== null,
    finished: () => round, // the running round's promise (tests wait on it), or null
    stop: () => clearInterval(timer),
  };
}

module.exports = { startRoundChecks, lastRun, limitTooHigh, roundArgs, ROUND_TOOLS, KONTROL_PROMPT };
