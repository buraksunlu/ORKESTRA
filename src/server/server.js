#!/usr/bin/env node
'use strict';
// Podium without a window, for a server (a VPS) that keeps working while the Mac is off. The same sessions
// (sessions.js), hooks (claudeEnv.js, inbox.js), phone app (phoneServer.js, phoneCalls.js) and phone notifications
// (phonePush.js) as the window app, plus the two jobs the window does there: sending queued jobs (queueRunner.js)
// and checking the permission dialog before Allow / Deny (screenWatch.js).
// Run: node src/server/server.js — data in $ORKESTRA_DATA, or ~/.local/share/orkestra. The phone app listens on
// 127.0.0.1:7457; `tailscale serve --bg 7457` puts it on the tailnet over https, as on the Mac.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const I18n = require('../shared/i18n');
const claudeEnv = require('../main/claudeEnv');
const workspace = require('../main/workspace');
const phoneServer = require('../main/phoneServer');
const { SessionManager } = require('../main/sessions');
const { Inbox } = require('../main/inbox');
const { createPhoneCalls } = require('../main/phoneCalls');
const { createPhonePush } = require('../main/phonePush');
const { waitingNotice, limitNotice } = require('../main/phoneNotice');
const { createScreenWatch } = require('./screenWatch');
const { startQueueRunner } = require('./queueRunner');
const projects = require('../main/projects');
const transcripts = require('./transcripts');
const macLink = require('./macLink');

const PHONE_PORT = Number(process.env.ORKESTRA_PORT) || 7457;
// The folder the projects are cloned into. Claude Code's "do you trust this folder?" is answered yes only inside it:
// what is there was put there on purpose. Anywhere else the question waits, as on the Mac.
const PROJECTS_ROOT = process.env.ORKESTRA_PROJECTS || path.join(os.homedir(), 'projects');
const TRANSCRIPTS_ROOT = path.join(os.homedir(), '.claude', 'projects'); // where Claude Code keeps conversations
// Only what the phone reads and its Settings page changes (phonePrefs.js); the rest of the window's preferences
// (vault, keep awake, Mac notifications...) mean nothing here.
const PREF_DEFAULTS = { theme: 'orkestra', warnCtx: 50, autoResume: true, voiceLanguage: 'auto', language: 'tr' };
const SAVE_DELAY_MS = 800;
// Claude Code draws the trust question, then draws it again from scratch, which puts the choice back on "No": keys
// sent before the screen is still for this long are lost. Enter right behind the arrows is lost as well.
const SETTLE_MS = 1200;
const KEY_GAP_MS = 500;

function dataFolder() {
  if (process.env.ORKESTRA_DATA) return process.env.ORKESTRA_DATA;
  const shared = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(shared, 'orkestra');
}

// The commit this server runs. The phone app reloads itself when it changes, so it never keeps an old page.
function currentBuild() {
  try {
    return execFileSync('git', ['log', '-1', '--format=%H'], { cwd: __dirname, encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

// Everything the server keeps while it runs.
function createServer(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const server = { dataDir, workspaceFile: path.join(dataDir, 'workspace.json'), build: currentBuild(), screen: createScreenWatch() };
  server.ws = workspace.load(server.workspaceFile);
  server.pref = (key) => (key in server.ws.prefs ? server.ws.prefs[key] : PREF_DEFAULTS[key]);
  // Nothing goes out before the phone app listens. The Mac hears when the first phone asks or the last is gone.
  server.push = createPhonePush(dataDir, () => !!server.phone, () => server.mac && server.mac.refresh());
  I18n.setLanguage(I18n.resolveLanguage(server.pref('language'), ['tr']));
  return server;
}

function snapshot(server) {
  const snap = server.mgr.snapshot();
  snap.prefs = { ...PREF_DEFAULTS, ...server.ws.prefs, ...macLookPrefs(server) };
  snap.lang = I18n.language();
  snap.build = server.build;
  snap.categories = [];
  snap.spaces = [];
  snap.projectsFolder = PROJECTS_ROOT.replace(os.homedir(), '~'); // the phone shows its Projects page when this is set
  snap.host = 'server';
  snap.canClone = true;
  addMacSessions(server, snap);
  return snap;
}

// With a Mac to follow (macLink.js), the list holds the Mac's sessions too, each marked with where it runs, and
// the phone is told whether the Mac answers. The limits are the same account's: the newer of the two is shown.
function addMacSessions(server, snap) {
  if (!server.mac) return;
  snap.sessions = [...snap.sessions.map((s) => ({ ...s, place: 'server' })), ...server.mac.sessions()];
  snap.mac = server.mac.status();
  snap.limits = macLink.newestLimits(snap.limits, server.mac.limits());
}

// While the Mac answers, its theme and keep-awake are shown: the phone looks as the Mac does, and its Settings page
// shows the Mac's own switch. With the Mac gone, the server's own copies (setServerPref) stand in.
function macLookPrefs(server) {
  const prefs = server.mac && server.mac.status().connected ? server.mac.prefs() : null;
  if (!prefs) return {};
  const shown = {};
  for (const key of ['theme', 'keepAwake']) {
    if (key in prefs) shown[key] = prefs[key];
  }
  return shown;
}

// A setting changed on the phone's Settings page (phonePrefs.js has checked it). Kept here, and passed on to a Mac
// the server follows, so both keep the same settings; a Mac that is off misses it and keeps its own.
function setServerPref(server, key, value) {
  server.ws.prefs = { ...server.ws.prefs, [key]: value };
  if (key === 'language') I18n.setLanguage(I18n.resolveLanguage(value, ['tr']));
  if (server.mac) server.mac.call('setPhonePref', [key, value]).catch(() => {});
  onChange(server);
}

function scheduleSave(server) {
  clearTimeout(server.saveTimer);
  server.saveTimer = setTimeout(() => saveNow(server), SAVE_DELAY_MS);
}

function saveNow(server) {
  server.ws.sessions = server.mgr.saved();
  server.ws.limits = server.mgr.limits;
  workspace.save(server.workspaceFile, server.ws);
}

// ---------------------------------------------------------------- sessions

function startSessions(server) {
  const env = claudeEnv.prepare(server.dataDir);
  if (!env.claude) console.log('[orkestra] claude was not found on PATH; sessions cannot start');
  env.autoResume = () => server.pref('autoResume');
  server.mgr = new SessionManager(env);
  if (server.ws.limits) server.mgr.limits = server.ws.limits;
  const settleTimers = new Map();
  server.mgr.on('data', (id, data) => {
    server.screen.take(id, data);
    clearTimeout(settleTimers.get(id));
    settleTimers.set(id, setTimeout(() => trustIfAsked(server, id), SETTLE_MS));
  });
  server.mgr.on('reset', (id) => server.screen.forget(id));
  server.mgr.on('change', () => onChange(server));
  server.mgr.on('waiting', (s) => server.push.send({ ...waitingNotice(s), ...openTarget(s) }, { urgent: s.state === 'ask' }));
  server.mgr.on('limit', (s, hit) => onLimit(server, s, hit));
  for (const saved of server.ws.sessions) {
    if (saved && saved.id && saved.cwd && fs.existsSync(saved.cwd)) server.mgr.restore(saved);
  }
  server.inbox = new Inbox(env.inboxDir, (event) => server.mgr.handleEvent(event));
  server.inbox.start();
  server.queueTimer = startQueueRunner(server.mgr);
}

function insideProjects(folder) {
  const relative = path.relative(PROJECTS_ROOT, folder || '');
  return !!relative && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function trustIfAsked(server, id) {
  const arrows = server.screen.trustAnswerKeys(id);
  if (arrows === null) return;
  const s = server.mgr.sessions.get(id);
  if (!s || !insideProjects(s.liveCwd || s.cwd)) return;
  server.screen.forget(id); // answered once; the question's old text must not answer again
  server.mgr.write(id, arrows);
  setTimeout(() => server.mgr.write(id, '\r'), KEY_GAP_MS);
  console.log(`[orkestra] ${s.name}: trusted ${s.cwd}`);
}

function onChange(server) {
  server.screen.follow(server.mgr.list());
  if (server.phone) server.phone.broadcast('state', snapshot(server));
  scheduleSave(server);
}

function onLimit(server, s, hit) {
  const at = new Date(hit.resetsAt).toLocaleTimeString(I18n.locale(), { hour: '2-digit', minute: '2-digit' });
  const what = hit.kind === 'weekly' ? I18n.translate('Haftalık limit') : '5 saatlik limit';
  server.push.send({ ...limitNotice(s, what, at, server.pref('autoResume')), ...openTarget(s) });
}

// Tapping a notification opens this session's chat.
function openTarget(s) {
  return { tag: s.id, url: `/#/s/${encodeURIComponent(s.id)}` };
}

// ---------------------------------------------------------------- the phone

// The Projects page's calls (projects.js): the server's own, as the Mac has its own way to open folders.
function projectCalls(server) {
  const cloner = projects.createCloner(PROJECTS_ROOT);
  return {
    projects: () => projects.listProjects(PROJECTS_ROOT, server.mgr.list()),
    startClone: (link) => cloner.start(link),
    cloneStatus: (id) => cloner.status(id),
    openProject: (name) => openProject(server, name),
  };
}

// For the Mac's second brain (src/main/serverTranscripts.js): the conversation records, read only. The phone's
// token already lets its holder drive Claude here, so these let it see nothing it could not see before.
function transcriptCalls() {
  return {
    transcripts: () => transcripts.listTranscripts(TRANSCRIPTS_ROOT),
    transcriptPart: (file, offset) => transcripts.readTranscriptPart(TRANSCRIPTS_ROOT, file, offset),
  };
}

// A new session in one of the projects; Claude Code's trust question there is answered by trustIfAsked.
function openProject(server, name) {
  const folder = projects.projectFolder(PROJECTS_ROOT, name);
  if (!folder) return { ok: false, reason: I18n.translate('Proje bulunamadı: {name}', { name }) };
  const id = server.mgr.create({ cwd: folder, name: path.basename(folder) });
  return { ok: true, id };
}

// Allow / Deny presses a key only while Claude Code's permission dialog is in what the session drew.
function answerPermission(server, id, allow) {
  if (!server.screen.permissionDialogShown(id)) return { ok: false, reason: I18n.translate('İzin penceresi ekranda bulunamadı; güvenlik için bölmeden cevapla.') };
  return server.mgr.answer(id, allow);
}

async function startPhone(server) {
  const phoneCalls = createPhoneCalls({
    sessions: () => server.mgr,
    dataDir: server.dataDir,
    push: server.push,
    snapshot: () => snapshot(server),
    changed: () => scheduleSave(server),
    answerPermission: (id, allow) => answerPermission(server, id, allow),
    voiceLanguage: () => server.pref('voiceLanguage'),
    setPref: (key, value) => setServerPref(server, key, value),
  });
  let calls = { ...phoneCalls, ...projectCalls(server), ...transcriptCalls() };
  const macSettings = macLink.readMacSettings(server.dataDir);
  if (macSettings) {
    macSettings.serverUrl = await macLink.ownTailnetUrl();
    const sendState = () => server.phone && server.phone.broadcast('state', snapshot(server));
    const sendNotice = (notice) => server.push.send(notice.message, notice.options);
    server.mac = macLink.createMacLink(macSettings, sendState, sendNotice, () => server.push.hasPhones());
    calls = { ...macLink.routeSessionCalls(calls, server.mac), ...macLink.macProjectCalls(server.mac) };
    calls = macLink.transcribeOnMac(calls, server.mac);
  }
  const phone = phoneServer.createPhoneServer({
    token: phoneServer.loadOrCreateToken(path.join(server.dataDir, 'phone-token')),
    calls,
    allowedCalls: new Set(Object.keys(calls)),
    staticFolders: { '/shared/': path.join(__dirname, '../shared'), '/renderer/': path.join(__dirname, '../renderer'), '/': path.join(__dirname, '../phone') },
    snapshot: () => snapshot(server),
  });
  await phone.listen(PHONE_PORT);
  server.phone = phone;
}

// ---------------------------------------------------------------- start and stop

// `kill -USR2 <pid>` writes what each session drew lately to <data>/screens/<name>.txt: with no window, the only
// way to see a session stuck on a question.
function writeScreens(server) {
  const folder = path.join(server.dataDir, 'screens');
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  for (const s of server.mgr.list()) {
    const lines = server.screen.text(s.id).split(/\r?\n/).map((line) => line.replace(/\s+/g, ' ').trim());
    fs.writeFileSync(path.join(folder, `${s.name.replace(/[^\w.-]/g, '_')}.txt`), lines.filter(Boolean).slice(-60).join('\n'), { mode: 0o600 });
  }
}

function stop(server) {
  clearInterval(server.queueTimer);
  clearTimeout(server.saveTimer);
  saveNow(server); // before the sessions end, so they come back running next time
  server.mgr.killAll();
  if (server.mac) server.mac.stop();
  if (server.phone) server.phone.close();
  process.exit(0);
}

async function start(dataDir = dataFolder()) {
  const server = createServer(dataDir);
  startSessions(server); // first: the phone's first call already reads the sessions
  await startPhone(server);
  console.log(`[orkestra] server running: data ${dataDir}, phone app on 127.0.0.1:${PHONE_PORT}, ${server.mgr.list().length} sessions`);
  return server;
}

if (require.main === module) {
  start()
    .then((server) => {
      process.on('SIGTERM', () => stop(server));
      process.on('SIGINT', () => stop(server));
      process.on('SIGUSR2', () => writeScreens(server));
    })
    .catch((error) => {
      console.error('[orkestra] could not start:', error.message);
      process.exit(1);
    });
}

module.exports = { start, stop, snapshot, answerPermission };
