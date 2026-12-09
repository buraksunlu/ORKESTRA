'use strict';
// Starting the vault's evening round from Podium (eveningRound.js), with a fake round_marker.py and a fake
// claude: the vault's script decides, two rounds never overlap, and a broken round is marked failed.
const test = require('node:test');
const assert = require('node:assert');
const { writeFakeProgram } = require('./helpers/fakeProgram');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startRoundChecks, limitTooHigh, roundArgs, KONTROL_PROMPT } = require('../src/main/eveningRound');

// Logs its arguments; `due` exits with the code in due-code.txt.
const FAKE_MARKER = `import sys, pathlib
vault = pathlib.Path(__file__).resolve().parent.parent.parent
with open(vault / "marker.log", "a") as log:
    log.write(" ".join(sys.argv[1:]) + "\\n")
if sys.argv[1] == "due":
    sys.exit(int((vault / "due-code.txt").read_text()))
`;

// Logs that it ran, waits a little, writes the heartbeat it is told to, exits with the code it is told to.
const FAKE_CLAUDE = `const fs = require('fs');
fs.appendFileSync('marker.log', 'round ' + process.argv.slice(2).join(' ') + '\\n');
setTimeout(() => {
  try { fs.copyFileSync('heartbeat-after.json', '90-AI/heartbeats/last-run.json'); } catch {}
  process.exit(Number(fs.readFileSync('claude-code.txt', 'utf8')));
}, 300);
`;

function fakeVault({ due = 0, claudeExit = 0, statusAfter = 'ok' } = {}) {
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), 'ork-round-'));
  fs.mkdirSync(path.join(vault, '90-AI', 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(vault, '90-AI', 'heartbeats'), { recursive: true });
  fs.writeFileSync(path.join(vault, '90-AI', 'scripts', 'round_marker.py'), FAKE_MARKER);
  fs.writeFileSync(path.join(vault, 'due-code.txt'), String(due));
  fs.writeFileSync(path.join(vault, 'claude-code.txt'), String(claudeExit));
  fs.writeFileSync(path.join(vault, 'heartbeat-after.json'), JSON.stringify({ evening_round: { status: statusAfter } }));
  const claude = writeFakeProgram(vault, 'claude', FAKE_CLAUDE);
  const log = () => (fs.existsSync(path.join(vault, 'marker.log')) ? fs.readFileSync(path.join(vault, 'marker.log'), 'utf8').trim().split(/\r?\n/) : []);
  return { vault, claude, log };
}

// The weekly check's marker: logs "kontrol <command>"; `due` exits with the code in kontrol-due.txt.
const FAKE_KONTROL_MARKER = `import sys, pathlib
vault = pathlib.Path(__file__).resolve().parent.parent.parent
with open(vault / "marker.log", "a") as log:
    log.write("kontrol " + " ".join(sys.argv[1:]) + "\\n")
if sys.argv[1] == "due":
    sys.exit(int((vault / "kontrol-due.txt").read_text()))
`;

function withKontrol(setup, due) {
  fs.writeFileSync(path.join(setup.vault, '90-AI', 'scripts', 'kontrol_marker.py'), FAKE_KONTROL_MARKER);
  fs.writeFileSync(path.join(setup.vault, 'kontrol-due.txt'), String(due));
  return setup;
}

const kontrolRunsIn = (lines) => lines.filter((line) => line.startsWith('round') && line.includes(KONTROL_PROMPT)).length;

function checks(setup, limits = null) {
  return startRoundChecks({ vault: () => setup.vault, limits: () => limits, tools: { claude: setup.claude, PATH: process.env.PATH, env: process.env } });
}

const roundsIn = (lines) => lines.filter((line) => line.startsWith('round')).length;

test('the 5-hour limit blocks a round past 85%, unless its window has already reset', () => {
  const now = Date.now();
  assert.equal(limitTooHigh({ five_hour: { used_percentage: 90, resets_at: now / 1000 + 600 } }, now), true);
  assert.equal(limitTooHigh({ five_hour: { used_percentage: 80 } }, now), false);
  assert.equal(limitTooHigh({ five_hour: { used_percentage: 90, resets_at: now / 1000 - 60 } }, now), false);
  assert.equal(limitTooHigh(null, now), false);
});

test('the round runs on Sonnet with narrow tools and without Podium settings (no hooks inside it)', () => {
  const args = roundArgs();
  assert.deepEqual(args.slice(0, 2), ['-p', 'Run the daily round per 90-AI/skills/scheduled-run.md, runner=orkestra']);
  assert.equal(args[args.indexOf('--model') + 1], 'sonnet');
  assert.equal(args.includes('--settings'), false);
  // --allowedTools takes every value after it: it must come last, with nothing but its one list behind it.
  assert.equal(args.indexOf('--allowedTools'), args.length - 2);
  assert.match(args[args.length - 1], /Bash\(python3:\*\),Bash\(python:\*\),Bash\(git:\*\),Bash\(mv -n:\*\)/);
});

test('not due (the script exits 1): no round starts, and Podium never calls start itself', async () => {
  const setup = fakeVault({ due: 1 });
  const round = checks(setup);
  assert.equal(await round.check(), 'not-due');
  round.stop();
  assert.equal(roundsIn(setup.log()), 0);
  assert.ok(setup.log().every((line) => !line.startsWith('start')));
});

test('due: exactly one round runs even when checks overlap', async () => {
  const setup = fakeVault({ due: 0 });
  const round = checks(setup);
  const results = await Promise.all([round.check(), round.check()]);
  await round.finished();
  round.stop();
  assert.equal(roundsIn(setup.log()), 1, results.join(','));
  assert.equal(round.running(), false);
});

test('a round that breaks and leaves the marker running is marked failed; one that finished itself is left alone', async () => {
  const broken = fakeVault({ claudeExit: 1, statusAfter: 'running' });
  const first = checks(broken);
  await first.check();
  await first.finished();
  first.stop();
  assert.ok(broken.log().includes('finish failed'));

  const finished = fakeVault({ claudeExit: 1, statusAfter: 'failed' });
  const second = checks(finished);
  await second.check();
  await second.finished();
  second.stop();
  assert.ok(!finished.log().includes('finish failed'));
});

test('with the 5-hour limit nearly used up, the round waits and the script is not even asked', async () => {
  const setup = fakeVault({ due: 0 });
  const round = startRoundChecks({ vault: () => setup.vault, limits: () => ({ five_hour: { used_percentage: 92 } }), tools: { claude: setup.claude, PATH: process.env.PATH, env: process.env } });
  assert.equal(await round.check(), 'limit');
  round.stop();
  assert.deepEqual(setup.log(), []);
});

test('no round due and the weekly check due: the check runs once, its attempt recorded first', async () => {
  const setup = withKontrol(fakeVault({ due: 1 }), 0);
  const round = checks(setup);
  const results = await Promise.all([round.check(), round.check()]);
  await round.finished();
  round.stop();
  const lines = setup.log();
  assert.equal(kontrolRunsIn(lines), 1, results.join(','));
  assert.ok(lines.indexOf('kontrol start') < lines.findIndex((line) => line.includes(KONTROL_PROMPT)));
  assert.equal(round.running(), false);
});

test('a due round goes first; the weekly check is not even asked', async () => {
  const setup = withKontrol(fakeVault({ due: 0 }), 0);
  const round = checks(setup); // starting the checks already runs one check
  await round.check();
  await round.finished();
  round.stop();
  assert.equal(roundsIn(setup.log()), 1);
  assert.equal(kontrolRunsIn(setup.log()), 0);
  assert.ok(!setup.log().includes('kontrol due'));
});

test('the weekly check waits when its marker says not due, and a vault without the marker never gets one', async () => {
  const notDue = withKontrol(fakeVault({ due: 1 }), 1);
  const first = checks(notDue);
  await first.check();
  first.stop();
  const kontrolLines = notDue.log().filter((line) => line.startsWith('kontrol'));
  assert.ok(kontrolLines.length > 0 && kontrolLines.every((line) => line === 'kontrol due'));
  assert.equal(roundsIn(notDue.log()), 0);

  const plain = fakeVault({ due: 1 });
  const second = checks(plain);
  await second.check();
  second.stop();
  assert.equal(plain.log().filter((line) => line.startsWith('kontrol')).length, 0);
});
