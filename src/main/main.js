'use strict';
const { app, BrowserWindow, ipcMain, Menu, Notification, dialog, clipboard, shell, Tray, nativeImage, powerSaveBlocker, systemPreferences } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const claudeEnv = require('./claudeEnv');
const Keys = require('../shared/keys');
const Shortcuts = require('../shared/shortcuts');
const { SessionManager } = require('./sessions');
const { Inbox } = require('./inbox');
const { listConversations } = require('./history');
const { nextWaiting, isWaiting } = require('./states');
const workspace = require('./workspace');
const catalog = require('./catalog');
const spaces = require('./spaces');
const { gitDiff } = require('./git');
const worktrees = require('./worktrees');
const { unpluggedDisk } = require('./disks');
const I18n = require('../shared/i18n');
const { translate } = I18n;
const { searchConversations, allTranscripts } = require('./search');
const brainExport = require('./brainExport');
const { openQuitSaveWindow } = require('./quitSaveWindow');
const sessionContext = require('./sessionContext');
const eveningRound = require('./eveningRound');
const todayCard = require('./todayCard');
const sharedLog = require('./sharedLog');
const vaultSetup = require('./vaultSetup');
const brainGuide = require('./brainGuide');
const appUpdate = require('./appUpdate');
const { projectDir, isInside } = require('./dayDigest');
const phoneServer = require('./phoneServer');
const { createPhoneCalls } = require('./phoneCalls');
const voiceInstall = require('./voiceInstall');
const promptHistory = require('./promptHistory');
const { createWindowsUpdate } = require('./windowsUpdate');
const { waitingNotice, limitNotice } = require('./phoneNotice');
const { createPhonePush } = require('./phonePush');
const serverTranscripts = require('./serverTranscripts');
const macPermissions = require('./macPermissions');
const projects = require('./projects');
const releaseUpdate = require('./releaseUpdate');

// User preferences (saved in workspace.json). warnCtx: context % at which the compact button warns.
// compactWindow: 'auto' (Claude Code's own) or the token count at which Claude compacts (sessions.js --autocompact).
// language: 'system' | 'tr' | 'en'. brain*: the second-brain vault "🧠 Günü kaydet" writes into (brainExport.js):
// its folder, the inbox folder the notes go to, an optional rules file, and whether quitting saves the day.
const PREF_DEFAULTS = { warnCtx: 50, autoResume: true, keepAwake: true, language: 'system', brainVault: '', brainInbox: '', brainRules: '', brainOnQuit: true, brainModel: 'haiku', brainContext: true, sharedLog: true, theme: 'orkestra', phone: false, voiceLanguage: 'auto', compactWindow: 'auto', brainGuide: null, askedFolders: [], tourWelcomed: false, tourDone: [], shortcuts: {} };
const pref = (k) => (ws.prefs && k in ws.prefs ? ws.prefs[k] : PREF_DEFAULTS[k]);

// The UI language for the language preference ('system' follows the Mac's first language).
function currentLanguage() {
  return I18n.resolveLanguage(pref('language'), app.getPreferredSystemLanguages());
}

app.setName('Podium');
// The Mac's data folder keeps the app's first name: sessions, settings and the phone's pairing stay where they were.
// Windows had no earlier name, so its folder is the default one (%APPDATA%\Podium).
if (process.platform === 'darwin') app.setPath('userData', path.join(app.getPath('appData'), 'Orkestra'));
// Windows groups notifications and the taskbar button by this id; the installer gives the app the same one.
if (process.platform === 'win32') app.setAppUserModelId('local.orkestra.app');
// Development aid (ORKESTRA_SNAPSHOT): keep painting while the test window sits behind other windows.
if (process.env.ORKESTRA_SNAPSHOT) {
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
}
const DATA = process.env.ORKESTRA_DATA || app.getPath('userData');
const WS_FILE = path.join(DATA, 'workspace.json');
const PROJECTS_DIR = path.join(os.homedir(), 'Projects');
// The window's calls the phone may run besides phoneCalls.js: its Projects page (list, new session).
const PHONE_PROJECT_CALLS = ['projects', 'openProject'];

let win = null;
let mgr = null;
let inbox = null;
let ws = { sessions: [], ui: {}, recent: [], spaces: [] };
let tray = null;
let view = { visible: [], focused: null }; // what the renderer shows right now
let quitConfirmed = false;

// ---------------------------------------------------------------- window

// Each theme's --bg (styles.css): the window's colour before the page has drawn, and behind it while resizing.
const WINDOW_BACKGROUNDS = { orkestra: '#0d0c12', graphite: '#0b0c0e', lagoon: '#071216', dusk: '#120c10', mono: '#000000', neon: '#0a0614', paper: '#efe9dc', phosphor: '#010702', glass: '#070a14', brutalist: '#0e0e0e', blueprint: '#0b2a5e', liquid: '#e4e9f4' };
function windowBackground(themeId) {
  return WINDOW_BACKGROUNDS[themeId] || WINDOW_BACKGROUNDS.orkestra;
}

// The window's frame on each system. The Mac: no title bar, the traffic lights inset over the sidebar. Windows: no
// title bar either, with Windows' own minimise/maximise/close buttons drawn over the top right in the theme's colour
// (the page leaves room for them: body.win32 in styles.css). The menu bar shows when Alt is pressed.
const TITLE_BAR_HEIGHT = 36;
function frameOptions(themeId) {
  if (process.platform !== 'win32') return { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 14 } };
  return { titleBarStyle: 'hidden', titleBarOverlay: titleBarOverlay(themeId), autoHideMenuBar: true, icon: path.join(__dirname, '..', 'assets', 'logo-mark.png') };
}

function titleBarOverlay(themeId) {
  return { color: windowBackground(themeId), symbolColor: '#b0abc4', height: TITLE_BAR_HEIGHT };
}

function createWindow() {
  const b = ws.ui.bounds || {};
  win = new BrowserWindow({
    width: b.width || 1500,
    height: b.height || 920,
    x: b.x,
    y: b.y,
    minWidth: 900,
    minHeight: 500,
    title: 'Podium',
    backgroundColor: windowBackground(pref('theme')), // the theme's --bg, so the window opens in the same color
    ...frameOptions(pref('theme')),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // The queue and the limit auto-continue run in the page: keep its timers going while the window is hidden.
      backgroundThrottling: false,
    },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  if (process.env.ORKESTRA_DEBUG) {
    win.webContents.on('console-message', (e) => console.log('[renderer]', e.level, e.message, e.sourceId ? `${path.basename(e.sourceId)}:${e.lineNumber}` : ''));
    win.webContents.on('render-process-gone', (_e, d) => console.log('[renderer gone]', JSON.stringify(d)));
    win.webContents.on('did-start-navigation', (d) => console.log('[nav]', d.url));
  }
  // While Settings → Shortcuts listens for a new key, the key goes to the page and not to the menu, so pressing
  // a key some command already has does not run that command (help.js).
  win.webContents.on('before-input-event', (event, input) => {
    if (!recordingShortcut || input.type !== 'keyDown') return;
    event.preventDefault();
    send('shortcut-key', { code: input.code, metaKey: input.meta, ctrlKey: input.control, altKey: input.alt, shiftKey: input.shift });
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    e.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });
  win.on('close', (e) => {
    if (!confirmQuit()) e.preventDefault();
    else saveWorkspace();
  });
  win.on('focus', () => updateBadge());
  win.on('closed', () => {
    win = null;
  });
}

function send(channel, ...args) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
  if (channel === 'state' && phone) phone.broadcast('state', args[0]); // the phone follows the same list
}

// ---------------------------------------------------------------- quit

// What a busy session is doing, for the quit warning.
function busyWord(s) {
  if (s.state === 'ask') return translate('izin bekliyor');
  if (s.bg && s.bg.length) return translate('arka planda iş sürüyor');
  return translate('çalışıyor');
}

function confirmQuit() {
  if (quitConfirmed) return true;
  const busy = mgr ? mgr.busy() : [];
  if (busy.length) {
    const names = busy.map((s) => `• ${s.name} (${busyWord(s)})`).join('\n');
    const r = dialog.showMessageBoxSync(win, {
      type: 'warning',
      buttons: [translate('Kapat'), translate('Vazgeç')],
      defaultId: 1,
      cancelId: 1,
      message: translate('Çalışan oturumlar var'),
      detail: translate('{names}\n\nUygulama kapanınca bu işler yarıda kalır. Konuşmalar bir sonraki açılışta kaldığı yerden devam eder.', { names }),
    });
    if (r !== 0) return false;
  }
  quitConfirmed = true;
  return true;
}

app.on('before-quit', (e) => {
  if (!confirmQuit()) {
    relaunchAfterQuit = false; // a restart for an update the user called off
    e.preventDefault();
    return;
  }
  saveWorkspace();
  if (savedDayOnQuit || !pref('brainOnQuit') || !pref('brainInbox')) return;
  // Save first, then quit for real; a save with nothing new ends at once. Past the time limit every note call
  // is stopped: work not written keeps its place and goes into the next save.
  e.preventDefault();
  savedDayOnQuit = true;
  saveDayThenQuit();
});

// The main window goes away at once; a small window with a bar shows the save until the app really quits.
function saveDayThenQuit() {
  if (win && !win.isDestroyed()) win.hide();
  const savingWindow = openQuitSaveWindow();
  const startedAt = Date.now();
  let progress = null;
  const refresh = () => savingWindow.update(quitSaveStatus(progress, startedAt));
  refresh();
  const ticker = setInterval(refresh, 1000);
  const onProgress = (latest) => {
    progress = latest;
    refresh();
  };
  // "Write the rest later": stops waiting at once; notes already written stay, the rest goes into the next save.
  const skipped = new Promise((resolve) => (skipQuitSave = resolve));
  const save = brainExport.finishWithin(saveDayToBrain({ onProgress }), QUIT_SAVE_LIMIT_MS);
  Promise.race([save, skipped]).then(() => {
    clearInterval(ticker);
    brainStopper.abort();
    savingWindow.close();
    app.quit();
  });
}

// What the quit-save window says. progress: { done, total } note calls, null while the conversations are read.
function quitSaveStatus(progress, startedAt) {
  const secondsPassed = Math.floor((Date.now() - startedAt) / 1000);
  let detail = translate('Konuşmalar okunuyor…');
  let fraction = 0;
  if (progress && progress.total) {
    detail = translate('Notlar yazılıyor: {done}/{total}', { done: progress.done, total: progress.total });
    fraction = progress.done / progress.total;
  }
  return {
    title: translate('🧠 Gün kaydediliyor'),
    detail,
    remaining: translate('Not başı ~30 sn · {seconds} sn geçti', { seconds: secondsPassed }),
    skipLabel: translate('Kalanı sonra yaz, şimdi kapat'),
    fraction,
  };
}

app.on('will-quit', () => {
  if (inbox) inbox.stop();
  stopPhone();
  if (mgr) mgr.killAll();
  // Windows runs the downloaded installer, which opens the new app itself; elsewhere the new copy is opened here.
  if (relaunchAfterQuit && !(windowsUpdate && windowsUpdate.installIfDownloaded())) app.relaunch();
});

// ---------------------------------------------------------------- updating the app (appUpdate.js)

const UPDATE_CHECK_MS = 2 * 60 * 1000;
const RELEASE_CHECK_MS = 6 * 60 * 60 * 1000; // GitHub, for a release build: a few times a day is plenty
const UPDATE_LOG_FILE = path.join(DATA, 'update.log');
// What the bar and Settings show; null when this app cannot update itself (run from the source folder, or
// built without build info). state: 'current' | 'available' | 'building' | 'ready' | 'failed'. kind 'release'
// (a Homebrew install, releaseUpdate.js) carries version, installed, brew and page; a source build (appUpdate.js)
// carries installed (its commit), newCommits and uncommitted.
let appUpdateStatus = null;
// When this copy of the app was built: an open phone app reloads its files when it changes (phone.js onState).
const installedBuild = (appUpdate.readBuildInfo() || {}).builtAt || null;
let relaunchAfterQuit = false;
let restartTimer = null;
// Windows: the installer from GitHub Releases (windowsUpdate.js). electron-updater is loaded only there.
const windowsUpdate = process.platform === 'win32' ? createWindowsUpdate(require('electron-updater').autoUpdater) : null;

function setUpdateStatus(status) {
  appUpdateStatus = status;
  send('state', stateSnapshot());
}

async function checkAppUpdate(info) {
  // A build in progress, one waiting to restart, or one that failed keeps its status until it is acted on.
  if (appUpdateStatus && appUpdateStatus.state !== 'current' && appUpdateStatus.state !== 'available') return;
  const result = await appUpdate.checkForUpdate(info, mgr.ctx.PATH);
  if (!result) return;
  const state = result.newCommits > 0 ? 'available' : 'current';
  const same = appUpdateStatus && appUpdateStatus.state === state && appUpdateStatus.newCommits === result.newCommits && appUpdateStatus.uncommitted === result.uncommitted;
  if (!same) setUpdateStatus({ state, ...result });
}

function startUpdateChecks() {
  if (!app.isPackaged) return;
  const info = appUpdate.readBuildInfo();
  if (!info) return;
  if (info.channel === 'release') return startReleaseChecks();
  checkAppUpdate(info);
  setInterval(() => checkAppUpdate(info), UPDATE_CHECK_MS);
}

function startReleaseChecks() {
  const repository = releaseUpdate.repositoryOf(require('../../package.json'));
  if (!repository) return;
  checkRelease(repository);
  setInterval(() => checkRelease(repository), RELEASE_CHECK_MS);
}

async function checkRelease(repository) {
  if (appUpdateStatus && appUpdateStatus.state !== 'current' && appUpdateStatus.state !== 'available') return;
  const latest = await releaseUpdate.latestRelease(repository);
  if (!latest) return;
  const state = releaseUpdate.isNewer(latest.version, app.getVersion()) ? 'available' : 'current';
  if (appUpdateStatus && appUpdateStatus.state === state && appUpdateStatus.version === latest.version) return;
  setUpdateStatus({ kind: 'release', state, version: latest.version, installed: app.getVersion(), brew: releaseUpdate.installedWithBrew(), windows: !!windowsUpdate, page: latest.page });
}

// Builds the app from its source folder into /Applications, or for a Homebrew install has brew put the latest
// release there. This app keeps running meanwhile, and once the new one is in place it restarts as soon as no
// session is working or asking.
async function installAppUpdate() {
  const info = appUpdate.readBuildInfo();
  if (!info || !appUpdateStatus) return;
  if (appUpdateStatus.state !== 'available' && appUpdateStatus.state !== 'failed') return;
  const fromRelease = appUpdateStatus.kind === 'release';
  // A Mac copy not installed with Homebrew can only be pointed at the release page.
  if (fromRelease && !appUpdateStatus.brew && !appUpdateStatus.windows) return shell.openExternal(appUpdateStatus.page);
  setUpdateStatus({ ...appUpdateStatus, state: 'building' });
  const result = await runUpdate(fromRelease, info);
  fs.writeFile(UPDATE_LOG_FILE, result.output, () => {});
  if (!result.ok) {
    setUpdateStatus({ ...appUpdateStatus, state: 'failed' });
    return;
  }
  setUpdateStatus({ ...appUpdateStatus, state: 'ready' });
  restartWhenFree();
}

// Homebrew on the Mac, the installer download on Windows, or a build from the source folder.
function runUpdate(fromRelease, info) {
  if (!fromRelease) return appUpdate.installFromSource(info.sourceDir, mgr.ctx.PATH);
  if (windowsUpdate) return windowsUpdate.download();
  return releaseUpdate.upgradeWithBrew();
}

function restartWhenFree() {
  restartTimer = setInterval(() => {
    if (mgr.busy().length) return;
    clearInterval(restartTimer);
    restartForUpdate();
  }, 5000);
}

// Quits the usual way (the quit warning and the notes save still run) and opens the new app afterwards.
function restartForUpdate() {
  relaunchAfterQuit = true;
  app.quit();
}

app.on('window-all-closed', () => app.quit());

// ---------------------------------------------------------------- second brain

const BRAIN_STATE_FILE = path.join(DATA, 'brain.json'); // how far each conversation is in notes (brainExport.js)
let savedDayOnQuit = false;
let brainQueue = Promise.resolve(); // saves run one after another; two at once would write the same work twice
const brainStopper = new AbortController(); // quitting stops every save, the running one and those waiting
// One note call takes about half a minute, so a day of unsaved work needs minutes; the quit window has a
// button for not waiting. Past this every note call is stopped anyway.
const QUIT_SAVE_LIMIT_MS = 5 * 60 * 1000;
let skipQuitSave = null; // set while quitting waits for the notes

function readBrainState() {
  try {
    return JSON.parse(fs.readFileSync(BRAIN_STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function writeBrainState(progress) {
  fs.writeFileSync(BRAIN_STATE_FILE, JSON.stringify(progress));
}

// Where the conversation records of a Podium server (a VPS) are copied, to be saved into notes like the Mac's own.
const SERVER_TRANSCRIPTS = path.join(DATA, 'server-transcripts');
const SERVER_SAVE_EVERY_MS = 2 * 60 * 60 * 1000;

// Copies what is new on the server, when <data>/server.json names one. Never fails: an unreachable server
// (switched off, no Tailscale) only means its work waits for the next save. Resolves with the copies that grew.
async function syncServerWork() {
  const settings = serverTranscripts.readServerSettings(DATA);
  if (!settings) return [];
  const result = await serverTranscripts.syncServerTranscripts(settings, SERVER_TRANSCRIPTS);
  if (result.error) console.log('[orkestra] server records not copied:', result.error);
  return result.changed;
}

// Every two hours the server's new work goes into notes, as the Mac's own sessions do when they finish work.
function startServerSaves() {
  setInterval(async () => {
    if (!pref('brainInbox')) return;
    const changed = await syncServerWork();
    if (changed.length) saveDayToBrain({ onlyFiles: changed, fromServer: true }).then(reportBackgroundSave);
  }, SERVER_SAVE_EVERY_MS);
}

// Writes Claude Code work not yet in a note into the vault's inbox, after any save already running. A whole-day
// save first copies the server's new work (syncServerWork).
// onlyFiles: just these conversation records (one session's). fromServer: they were copied just now.
// onProgress: told how many note calls are done, out of how many (the quit window's bar).
function saveDayToBrain({ onlyFiles = null, onProgress = null, fromServer = false } = {}) {
  const settings = { vault: pref('brainVault'), inbox: pref('brainInbox'), rulesFile: pref('brainRules'), language: currentLanguage(), model: pref('brainModel') };
  const tools = {
    claude: mgr.ctx.claude,
    PATH: mgr.ctx.PATH,
    env: process.env,
    tmpDir: os.tmpdir(),
    transcripts: () => [...allTranscripts(path.join(os.homedir(), '.claude', 'projects')), ...allTranscripts(SERVER_TRANSCRIPTS)],
    saveProgress: writeBrainState,
  };
  const copyServerWork = onlyFiles || fromServer ? Promise.resolve() : syncServerWork();
  const save = () => copyServerWork.then(() => brainExport.saveDay(settings, tools, { progress: readBrainState(), onlyFiles, signal: brainStopper.signal, onProgress })).catch((error) => ({ error: error.message }));
  const result = brainQueue.then(save);
  brainQueue = result;
  return result;
}

// One session's conversation saved in the background: just before it compacts, when it leaves a conversation
// (/clear), and when it finishes a long enough stretch of work. Quiet unless notes were written.
function saveSessionToBrain(s, reason, file) {
  if (!pref('brainInbox') || !file) return;
  if (reason === 'done' && !brainExport.saveIsDue(s.brainWork, Date.now())) return;
  if (file === s.transcriptPath) s.brainWork = null; // counting starts again for the conversation it stays in
  saveDayToBrain({ onlyFiles: [file] }).then((result) => reportBackgroundSave(result, s, reason));
}

// /clear on a conversation whose work was all saved already: nothing to write, but the user still hears that it
// is in the vault (a /clear with no word after it looked like the save had been skipped).
function reportUpToDate(s) {
  if (!pref('brainInbox')) return;
  send('notice', translate('🧠 {name}: bu sohbet zaten kayıtlıydı, yeni iş yoktu.', { name: s.name }));
}

// Every hook event of every session, one line each, to see what leaves a finished session looking busy.
function logHookTrace(s, kind, data) {
  const tasks = data && Array.isArray(data.background_tasks) ? data.background_tasks.length : 0;
  const detail = data ? data.source || data.trigger || data.notification_type || '' : '';
  const line = `${new Date().toISOString()} ${s.name} ${kind} state=${s.state} tasks=${tasks} ${detail}`;
  fs.appendFile(path.join(DATA, 'hook-trace.log'), line + describeBackgroundTasks(data) + '\n', () => {});
}

// Raw JSON of each background task, because we don't yet know which fields name the one that never finishes.
function describeBackgroundTasks(data) {
  if (!data || !Array.isArray(data.background_tasks)) return '';
  let text = '';
  for (const task of data.background_tasks) {
    text += '\n    task: ' + JSON.stringify(task).slice(0, 400);
  }
  return text;
}

const CONTEXT_DIR = path.join(DATA, 'context');

// The project summary a session starts with, as the file hook.sh prints (sessionContext.js); '' for none:
// the setting is off, no vault is chosen, or no vault note names the session's repository. Never stops a start.
function sessionContextFile(id, cwd) {
  const file = path.join(CONTEXT_DIR, `${id}.json`);
  try {
    fs.rmSync(file, { force: true });
    if (!pref('brainContext')) return '';
    const text = sessionContext.contextFor(cwd, pref('brainVault'), undefined, mgr && mgr.ctx.PATH);
    if (!text) return '';
    fs.mkdirSync(CONTEXT_DIR, { recursive: true });
    fs.writeFileSync(file, sessionContext.hookOutput(text));
    return file;
  } catch {
    return '';
  }
}

// ---------------------------------------------------------------- the new-vault guide

let roundChecks = null; // the evening round's checks (eveningRound.js), made once the app is ready
let guideHoldsRound = false; // the guide's window is open: no round starts by itself meanwhile
let guideNotesRunning = false;

// What the guide shows: the vault, then each step with its state ('done', 'todo', 'running', 'skipped',
// 'failed') and what the step needs to say. null when no vault is set.
function brainGuideState() {
  const vault = pref('brainVault');
  if (!vault) return null;
  const guide = brainGuide.guideFor(pref('brainGuide'), vault);
  const folder = brainGuide.scanFolders(vault)[0] || '';
  const count = folder ? brainGuide.projectCount(folder) : 0;
  return {
    vault: brainGuide.withTilde(vault),
    steps: [
      { id: 'vault', status: 'done' },
      { id: 'projects', status: count ? 'done' : 'todo', folder, count },
      { id: 'obsidian', status: guide.steps.obsidian || 'todo', installed: !!brainGuide.obsidianApp() },
      { id: 'notes', status: guideNotesRunning ? 'running' : guide.steps.notes || 'todo' },
      { id: 'round', status: roundStatus(vault, guide) },
      { id: 'today', status: guide.steps.today || 'todo' },
    ],
  };
}

function roundStatus(vault, guide) {
  const run = eveningRound.lastRun(vault);
  if ((roundChecks && roundChecks.running()) || (run && run.status === 'running')) return 'running';
  if (run && run.status === 'ok') return 'done';
  if (guide.steps.round === 'skipped') return 'skipped';
  if (run && run.status === 'failed') return 'failed';
  return 'todo';
}

function markGuideStep(step, mark) {
  const vault = pref('brainVault');
  calls.setPref('brainGuide', brainGuide.markStep(brainGuide.guideFor(pref('brainGuide'), vault), step, mark));
}

// action: 'run' (do the step), 'skip', 'change' (another projects folder) or 'show' (the vault in Finder).
// Answers what the renderer needs to tell the user; the new state comes from brainGuideState.
async function brainGuideStep(step, action) {
  const vault = pref('brainVault');
  if (!vault) return { error: 'no-vault' };
  if (action === 'skip') {
    markGuideStep(step, 'skipped');
    return { ok: true };
  }
  if (step === 'vault') return { ok: !(await shell.openPath(vault)) };
  if (step === 'projects') return pickScanFolder(vault);
  if (step === 'obsidian') return openInObsidian(vault);
  if (step === 'notes') return writeFirstNotes();
  if (step === 'round') return startFirstRound();
  if (step === 'today') markGuideStep('today', 'done');
  return { ok: true };
}

async function pickScanFolder(vault) {
  const r = await dialog.showOpenDialog(win, {
    message: translate('Projelerinin durduğu klasörü seç; içindeki her git deposu takip edilir.'),
    properties: ['openDirectory'],
    defaultPath: os.homedir(),
  });
  if (r.canceled) return { ok: false };
  return { ok: brainGuide.setScanFolder(vault, r.filePaths[0]) };
}

// Obsidian opens the folder as a vault. Without Obsidian its download page opens, and the step stays to do.
async function openInObsidian(vault) {
  const obsidian = brainGuide.obsidianApp();
  if (!obsidian) {
    shell.openExternal('https://obsidian.md/download');
    return { ok: true, download: true };
  }
  if (process.platform === 'darwin') execFile('open', ['-a', obsidian, vault]);
  else shell.openExternal(`obsidian://open?path=${encodeURIComponent(vault)}`);
  markGuideStep('obsidian', 'done');
  return { ok: true };
}

// The first notes, from the last week's conversations when notes were never saved before. The guide's bar
// follows the note calls ('brain-guide' events).
async function writeFirstNotes() {
  if (guideNotesRunning) return { ok: false };
  if (!fs.existsSync(BRAIN_STATE_FILE)) writeBrainState(brainGuide.firstSaveRecord(null));
  guideNotesRunning = true;
  const result = await saveDayToBrain({ onProgress: (progress) => send('brain-guide', progress) });
  guideNotesRunning = false;
  if (!result.error) markGuideStep('notes', 'done');
  return result;
}

// The first daily round now, if the vault says one is due. It answers 'started', 'not-due', 'limit',
// 'no-python' or 'skipped' (eveningRound.js check).
async function startFirstRound() {
  guideHoldsRound = false;
  if (!roundChecks) return { started: 'skipped' };
  return { started: await roundChecks.check() };
}

// ---------------------------------------------------------------- shared record between sessions

const SHARED_DIR = path.join(DATA, 'shared');

// The repository a session works in, worked out once per folder (it asks git).
function projectOf(s) {
  const cwd = s.liveCwd || s.cwd;
  if (s.projectFor !== cwd) {
    s.projectFor = cwd;
    s.project = cwd ? projectDir(cwd) : null;
  }
  return s.project;
}

// A session finished a turn: one line in its project's log, and waiting for the project's other open sessions.
// Sessions in the vault itself are left out (the evening round, saving notes).
function shareFinishedTurn(s, lastReply) {
  if (!pref('sharedLog') || !lastReply) return;
  const project = projectOf(s);
  const vault = pref('brainVault');
  if (!project || (vault && isInside(project, [vault]))) return;
  try {
    const line = sharedLog.appendTurn(SHARED_DIR, project, { at: Date.now(), session: s.id, name: s.name, text: lastReply });
    for (const other of mgr.sessions.values()) {
      if (other.id === s.id || !other.pty || projectOf(other) !== project) continue; // only running sessions
      other.sharedWaiting = sharedLog.addPending(SHARED_DIR, other.id, other.sharedWaiting, line);
    }
  } catch (error) {
    console.error('[orkestra] shared log failed', error);
  }
}

// The notice after a background save. A save with no notes is quiet, except when the user left the conversation
// (/clear): then they are told it was read and held nothing worth a note, or that it could not be written.
function reportBackgroundSave(result, s, reason) {
  if (!result.notes || !result.notes.length) {
    if (reason !== 'leave') return;
    if (result.error) send('notice', translate('🧠 {name}: kaydedilemedi, bir sonraki kayda kaldı.', { name: s.name }));
    else send('notice', translate('🧠 {name}: kaydedildi, kayda değer yeni iş yoktu.', { name: s.name }));
    return;
  }
  const names = [...new Set(result.notes.map((note) => note.project))].join(', ');
  send('notice', translate('🧠 Arka planda {count} not yazıldı: {names}', { count: result.notes.length, names }));
}

// ---------------------------------------------------------------- workspace

let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveWorkspace, 800);
}

function saveWorkspace() {
  if (!mgr) return;
  if (win && !win.isDestroyed()) ws.ui.bounds = win.getBounds();
  ws.sessions = mgr.saved();
  ws.spaces = spaces.sync(ws.spaces || [], mgr.list());
  ws.ui.visible = view.visible;
  ws.ui.focused = view.focused;
  if (mgr.limits) ws.limits = mgr.limits;
  if (view.layout) ws.ui.layout = view.layout;
  try {
    workspace.save(WS_FILE, ws);
  } catch (e) {
    console.error('[orkestra] workspace save failed', e);
  }
}

function spacesChanged() {
  scheduleSave();
  send('state', stateSnapshot());
  menu();
  updateTray();
}

// ---------------------------------------------------------------- menu bar (tray)
// The conductor silhouette in the macOS menu bar. Its title shows what waits for the user and the 5h limit;
// clicking it lists the sessions and workspaces.

const STATE_ICON = { done: '🟢', ask: '🟠', running: '🟡', idle: '⚪️', exited: '⚫️' };
// A session state as a word for the menu bar; built on each call so it follows the current language.
function stateWord(state) {
  const words = { done: translate('bitti'), ask: translate('izin bekliyor'), running: translate('çalışıyor'), idle: translate('boşta'), exited: translate('kapalı') };
  return words[state] || '';
}

function showWindow() {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function trayTitle() {
  const list = mgr ? mgr.list() : [];
  const done = list.filter((s) => s.state === 'done').length;
  const ask = list.filter((s) => s.state === 'ask').length;
  const parts = [];
  if (ask) parts.push(`🟠${ask}`);
  if (done) parts.push(`🟢${done}`);
  const five = mgr && mgr.limits && mgr.limits.five_hour;
  if (five && typeof five.used_percentage === 'number' && !(five.resets_at && five.resets_at * 1000 <= Date.now())) {
    parts.push(`${Math.floor(five.used_percentage)}%`);
  }
  return parts.length ? ' ' + parts.join(' ') : '';
}

function trayMenu() {
  const items = [];
  const five = mgr && mgr.limits && mgr.limits.five_hour;
  if (five && typeof five.used_percentage === 'number') {
    const at = five.resets_at ? new Date(five.resets_at * 1000).toLocaleTimeString(I18n.locale(), { hour: '2-digit', minute: '2-digit' }) : '';
    items.push({ label: `5h limit: ${Math.floor(five.used_percentage)}%${at ? ` · ↻ ${at}` : ''}`, enabled: false }, { type: 'separator' });
  }
  const list = mgr ? mgr.list() : [];
  if (!list.length) items.push({ label: translate('Açık oturum yok'), enabled: false });
  for (const s of list) {
    let word = stateWord(s.state);
    if (s.state === 'running' && s.bg && s.bg.length) word = translate('arka planda iş sürüyor');
    items.push({
      label: `${STATE_ICON[s.state] || '⚪️'}  ${s.name} — ${word}`,
      click: () => {
        showWindow();
        send('focus-session', s.id);
      },
    });
  }
  const sp = ws.spaces || [];
  if (sp.length) {
    items.push({ type: 'separator' }, { label: translate('Çalışma alanları'), enabled: false });
    for (const x of sp) {
      items.push({
        label: `   ${x.name} (${x.members.length})`,
        click: () => {
          showWindow();
          send('command', 'openSpace', x.id);
        },
      });
    }
  }
  items.push(
    { type: 'separator' },
    { label: awakeId !== null ? translate('☕ Claude çalışıyor: Mac uyumuyor') : translate('☕ Uyku engeli: şu an gerek yok'), enabled: false },
    { label: translate('Claude çalışırken uykuyu engelle'), type: 'checkbox', checked: pref('keepAwake'), click: (m) => calls.setPref('keepAwake', m.checked) },
    { label: translate('Limit dolunca sıfırlanınca devam et'), type: 'checkbox', checked: pref('autoResume'), click: (m) => calls.setPref('autoResume', m.checked) },
    { type: 'separator' },
    { label: translate('Podium’u göster'), click: showWindow },
    {
      label: translate('Yeni oturum…'),
      click: () => {
        showWindow();
        send('command', 'newSession');
      },
    },
    { type: 'separator' },
    { label: translate('Çık'), click: () => app.quit() },
  );
  return Menu.buildFromTemplate(items);
}

// The Mac's menu bar takes a black template image it recolours; Windows' tray shows the app's own colour icon.
function trayImage() {
  if (process.platform === 'win32') return nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'logo-mark.png')).resize({ width: 16, height: 16 });
  const img = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'trayTemplate.png'));
  img.setTemplateImage(true);
  return img;
}

function setupTray() {
  const img = trayImage();
  if (img.isEmpty()) return;
  tray = new Tray(img);
  tray.setToolTip('Podium');
  tray.on('click', () => tray.popUpContextMenu(trayMenu()));
  tray.on('right-click', () => tray.popUpContextMenu(trayMenu()));
  updateTray();
}

let lastTrayTitle = null;
function updateTray() {
  if (!tray) return;
  const t = trayTitle();
  if (t !== lastTrayTitle) {
    // Windows' tray has no title next to the icon (setTitle is the Mac's only): the same text shows when the
    // pointer rests on it.
    if (process.platform === 'darwin') tray.setTitle(t, { fontType: 'monospacedDigit' });
    else tray.setToolTip(t ? `Podium  ${t}` : 'Podium');
    lastTrayTitle = t;
    if (process.env.ORKESTRA_DEBUG) console.log('[orkestra] tray title', JSON.stringify(t));
  }
}

// ---------------------------------------------------------------- notifications and badge

function waitingCount() {
  return mgr ? mgr.list().filter((s) => isWaiting(s.state)).length : 0;
}

function notifyInfo(title, body) {
  if (Notification.isSupported()) new Notification({ title, body, silent: true }).show();
}

// ---------------------------------------------------------------- keep the Mac awake while Claude works
let awakeId = null;
// A running session with a job set for later: the Mac has to be awake when that time comes.
function hasTimedJob(s) {
  if (!s.pty || s.queuePaused) return false;
  return s.queue.some((item) => item.notBefore && item.notBefore > Date.now());
}

function updateAwake() {
  const busy = mgr && mgr.list().some((s) => (s.pty && (s.state === 'running' || s.state === 'ask')) || hasTimedJob(s));
  const want = busy && pref('keepAwake');
  if (want && awakeId === null) awakeId = powerSaveBlocker.start('prevent-app-suspension');
  if (!want && awakeId !== null) {
    powerSaveBlocker.stop(awakeId);
    awakeId = null;
  }
}

function updateBadge() {
  const n = waitingCount();
  if (app.dock) app.dock.setBadge(n ? String(n) : '');
  // Windows has no Dock badge: an orange dot on the taskbar button, with the count read out by screen readers.
  if (process.platform === 'win32' && win && !win.isDestroyed()) {
    win.setOverlayIcon(n ? nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'badge-win.png')) : null, n ? translate('{n} oturum seni bekliyor', { n }) : '');
  }
}

function waitingTitle(s) {
  return s.state === 'ask' ? translate('⏳ {name}: girdi bekliyor', { name: s.name }) : translate('✔ {name}: iş bitti', { name: s.name });
}

function waitingBody(s) {
  if (s.state !== 'ask') return s.lastMsg ? s.lastMsg.slice(0, 220) : translate('Sıra sende.');
  const asking = s.pending && (s.pending.text ? `${s.pending.tool}: ${s.pending.text}` : s.pending.tool);
  if (s.askKind === 'permission' && asking) return translate('İzin istiyor · {asking}', { asking });
  return asking || s.askMsg || translate('Claude izin ya da cevap bekliyor');
}

// A notification for the phone. While a Podium server follows this Mac it sends it, from the one app the phone
// opens for both, so it comes once; otherwise it goes from here.
function pushToPhone(message, options) {
  if (phone && phone.tellFollowers('notice', { message, options })) return;
  phonePush.send(message, options);
}

function onWaiting(s) {
  updateBadge();
  const onScreen = view.visible.includes(s.id);
  const focused = win && !win.isDestroyed() && win.isFocused();
  if (focused && onScreen) return;
  const title = waitingTitle(s);
  const body = waitingBody(s);
  // Tapping it on the phone opens this session's chat.
  pushToPhone({ ...waitingNotice(s), tag: s.id, url: `/#/s/${encodeURIComponent(s.id)}` }, { urgent: s.state === 'ask' });
  if (!Notification.isSupported()) return;
  const permission = s.state === 'ask' && s.askKind === 'permission';
  const n = new Notification({
    title,
    body,
    silent: false,
    sound: s.state === 'ask' ? 'Glass' : 'Tink',
    // Answer without opening the window: approve/deny a permission prompt, or reply to a finished session.
    actions: permission ? [{ type: 'button', text: translate('✓ Onayla') }, { type: 'button', text: translate('✕ Reddet') }] : [],
    hasReply: s.state === 'done',
    replyPlaceholder: translate('Claude’a cevap yaz…'),
  });
  n.on('click', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    send('focus-session', s.id);
  });
  // The renderer checks that the dialog is really on the terminal screen before pressing anything.
  n.on('action', (_e, index) => send('command', 'answerPermission', { id: s.id, allow: index === 0 }));
  n.on('reply', (_e, text) => {
    const r = mgr.sendOrQueue(s.id, text);
    if (r.queued) notifyInfo(translate('{name}: mesaj kuyruğa eklendi', { name: s.name }), translate('Claude şu an meşgul, sırası gelince gönderilecek.'));
  });
  n.show();
}

// ---------------------------------------------------------------- pty data batching

const outBuf = new Map();
let flushTimer = null;
function queueData(id, data) {
  outBuf.set(id, (outBuf.get(id) || '') + data);
  if (!flushTimer) {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      for (const [k, v] of outBuf) send('pty-data', k, v);
      outBuf.clear();
    }, 8);
  }
}

// ---------------------------------------------------------------- folder picker data

function listProjectFolders() {
  const out = [];
  try {
    for (const d of fs.readdirSync(PROJECTS_DIR, { withFileTypes: true })) {
      if (d.isDirectory() && !d.name.startsWith('.')) out.push(path.join(PROJECTS_DIR, d.name));
    }
  } catch {}
  out.sort((a, b) => a.localeCompare(b, 'tr'));
  return out;
}

function folderList() {
  ws.catalog = catalog.normalize(ws.catalog);
  return {
    sections: catalog.sections(ws.catalog, {
      discovered: listProjectFolders(),
      recent: ws.recent,
      home: os.homedir(),
      exists: (p) => fs.existsSync(p),
      unplugged: (p) => unpluggedDisk(p),
    }),
    categories: ws.catalog.categories,
  };
}

function saveCatalog(c) {
  ws.catalog = c;
  scheduleSave();
  send('state', stateSnapshot()); // the sidebar groups sessions by these categories
  return folderList();
}

// Session list plus project categories, for the sidebar.
function stateSnapshot() {
  const snap = mgr.snapshot();
  const cat = catalog.normalize(ws.catalog);
  for (const s of snap.sessions) s.category = catalog.categoryOf(cat, s.cwd);
  snap.categories = cat.categories;
  snap.spaces = ws.spaces || [];
  snap.prefs = { ...PREF_DEFAULTS, ...(ws.prefs || {}) };
  snap.awake = awakeId !== null;
  snap.lang = I18n.language();
  snap.appUpdate = appUpdateStatus;
  snap.build = installedBuild;
  snap.projectsFolder = PROJECTS_DIR.replace(os.homedir(), '~'); // the phone's Projects page (projects.js)
  snap.server = phone ? phone.serverUrl() : null; // a server following this Mac: the phone app here points to it
  return snap;
}

function isGitRepo(dir) {
  let cur = dir;
  for (let i = 0; i < 30; i++) {
    if (fs.existsSync(path.join(cur, '.git'))) return true;
    const up = path.dirname(cur);
    if (up === cur) break;
    cur = up;
  }
  return false;
}

// ---------------------------------------------------------------- Remote Control preference (per project folder)

function setRemotePref(cwd, on) {
  if (on) ws.remoteProjects[cwd] = true;
  else delete ws.remoteProjects[cwd];
  scheduleSave();
}

// Copies of dropped files are kept for a week, long enough for Claude to read them.
function cleanDrops() {
  const dir = path.join(DATA, 'drops');
  const old = Date.now() - 7 * 24 * 3600 * 1000;
  try {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).mtimeMs < old) fs.rmSync(p, { force: true });
    }
  } catch {}
}

// The PNG on the clipboard as bytes, or null when the clipboard holds no image.
async function clipboardPng() {
  const items = await clipboard.read();
  const imageItem = items.find((item) => item.types.includes('image/png'));
  if (!imageItem) return null;
  const blob = await imageItem.getType('image/png');
  return Buffer.from(await blob.arrayBuffer());
}

// ---------------------------------------------------------------- phone (phoneServer.js)

// Off until the user turns it on in Settings. The port is fixed so the Tailscale address stays the same.
const PHONE_PORT = 7457;
const PHONE_TOKEN_FILE = path.join(DATA, 'phone-token');
let phone = null;

async function startPhone() {
  if (phone) return;
  const server = phoneServer.createPhoneServer({
    token: phoneServer.loadOrCreateToken(PHONE_TOKEN_FILE),
    calls,
    allowedCalls: new Set([...Object.keys(phoneCalls), ...PHONE_PROJECT_CALLS]), // what the phone may run (phoneCalls.js)
    // The window's icons.js is shared too; all of these are the app's open source, no data in them.
    staticFolders: { '/shared/': path.join(__dirname, '../shared'), '/renderer/': path.join(__dirname, '../renderer'), '/': path.join(__dirname, '../phone') },
    snapshot: () => stateSnapshot(),
  });
  try {
    await server.listen(PHONE_PORT);
    phone = server;
  } catch (error) {
    notifyInfo(translate('Telefon bağlantısı açılamadı'), error.message); // e.g. the port is taken
  }
}

function stopPhone() {
  if (!phone) return;
  phone.close();
  phone = null;
}

function updatePhone() {
  if (pref('phone')) startPhone();
  else stopPhone();
}

// Where the Tailscale command line lives: inside the Mac app, from Homebrew, or in Program Files on Windows.
const TAILSCALE_PATHS = ['/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/opt/homebrew/bin/tailscale', '/usr/local/bin/tailscale', 'C:\\Program Files\\Tailscale\\tailscale.exe'];

// The phone's address on the user's tailnet (https://<this-mac>.<tailnet>.ts.net), or null when Tailscale is not
// installed or not signed in. `tailscale serve --bg 7457` makes that address lead to the phone server.
function tailscaleCli() {
  return TAILSCALE_PATHS.find((candidate) => fs.existsSync(candidate)) || null;
}

function tailscaleAddress() {
  const cli = tailscaleCli();
  if (!cli) return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile(cli, ['status', '--json'], { timeout: 4000 }, (error, stdout) => {
      if (error) return resolve(null);
      try {
        const name = JSON.parse(stdout).Self.DNSName.replace(/\.$/, '');
        resolve(name ? `https://${name}` : null);
      } catch {
        resolve(null);
      }
    });
  });
}

async function phoneInfo() {
  // The App Store app puts no `tailscale` on the PATH, so the command names the program it found.
  const cli = tailscaleCli() || 'tailscale';
  const serveCommand = `${cli.includes(' ') ? `'${cli}'` : cli} serve --bg ${PHONE_PORT}`;
  return { running: !!phone, port: PHONE_PORT, address: await tailscaleAddress(), serveCommand };
}

// Puts the pairing link on the clipboard; with the same Apple account it reaches the iPhone's clipboard too.
// The token goes only there, never into the window.
async function copyPhoneLink() {
  const address = (await tailscaleAddress()) || `http://127.0.0.1:${PHONE_PORT}`;
  clipboard.writeText(`${address}/pair?token=${phoneServer.loadOrCreateToken(PHONE_TOKEN_FILE)}`);
  return { address };
}

// A new token: every paired phone has to pair again, and gets no more notifications until it asks again.
async function resetPhoneToken() {
  fs.rmSync(PHONE_TOKEN_FILE, { force: true });
  phonePush.forgetPhones();
  if (!phone) return;
  await phone.close();
  phone = null;
  await startPhone();
}

// ---------------------------------------------------------------- notifications on the phone (phonePush.js)

// Only while the phone connection is on in Settings.
const phonePush = createPhonePush(DATA, () => !!phone);

// ---------------------------------------------------------------- voice download (voiceInstall.js)

let voiceDownload = null; // the download under way, so a second press joins it
// Downloads what voice messages miss, telling the window how far it got about once a second.
function installVoice() {
  if (voiceDownload) return voiceDownload;
  let toldAt = 0;
  const progress = ({ name, received, bytes }) => {
    if (Date.now() - toldAt < 1000) return;
    toldAt = Date.now();
    const percent = bytes ? Math.floor((received / bytes) * 100) : null;
    send('notice', percent === null ? translate('⬇ {name} iniyor…', { name }) : translate('⬇ {name} iniyor: %{percent}', { name, percent }));
  };
  voiceDownload = voiceInstall
    .plan(DATA)
    .then((items) => voiceInstall.install(DATA, items, progress))
    .finally(() => (voiceDownload = null));
  return voiceDownload;
}

// ---------------------------------------------------------------- IPC

// The phone's calls (phoneCalls.js), which the window uses too. Allow / Deny from the phone is passed to the window
// like a notification's buttons: it answers only when it sees the permission dialog on the terminal screen.
const phoneCalls = createPhoneCalls({
  sessions: () => mgr,
  dataDir: DATA,
  push: phonePush,
  snapshot: () => stateSnapshot(),
  changed: () => scheduleSave(),
  answerPermission: (id, allow) => {
    send('command', 'answerPermission', { id, allow });
    return { ok: true };
  },
  voiceLanguage: () => pref('voiceLanguage'),
  setPref: (key, value) => calls.setPref(key, value), // the window's own, so the window and the phone change together
});

const calls = {
  ...phoneCalls,
  phoneInfo: () => phoneInfo(),
  copyPhoneLink: () => copyPhoneLink(),
  resetPhoneToken: () => resetPhoneToken(),
  installAppUpdate: () => installAppUpdate(),
  restartForUpdate: () => restartForUpdate(),
  openUpdateLog: () => shell.openPath(UPDATE_LOG_FILE),
  // Settings → voice messages (voiceInstall.js): what is missing, and downloading it once the user agrees.
  voicePlan: () => voiceInstall.plan(DATA),
  installVoice: () => installVoice(),
  // The phone's Projects page: the folders in ~/Projects, and a new session in one. No cloning here: Claude Code
  // asks whether to trust a new folder in the window, where the phone cannot answer.
  projects: () => projects.listProjects(PROJECTS_DIR, mgr.list()),
  openProject: (name) => {
    const folder = projects.projectFolder(PROJECTS_DIR, name);
    if (!folder) return { ok: false, reason: translate('Proje bulunamadı: {name}', { name }) };
    return { ok: true, id: calls.newSession({ cwd: folder }) };
  },
  // Settings → Permissions (macPermissions.js): read only; the user turns them on in System Settings.
  permissionInfo: () => {
    const info = macPermissions.permissionInfo(systemPreferences);
    return { ...info, folders: macPermissions.folderInfo({ asked: pref('askedFolders'), fullDisk: info.fullDisk }) };
  },
  // Limited access: macOS asks the user as the folder is read; from then on it can be read without a question.
  askFolder: async (which) => {
    const state = await macPermissions.askFolder(which);
    if (state) calls.setPref('askedFolders', [...new Set([...pref('askedFolders'), which])]);
    return state;
  },
  openPermissionPane: (which) => macPermissions.openPane(shell, which),
  askMicrophone: () => systemPreferences.askForMediaAccess('microphone'),
  initial: () => ({ ui: ws.ui, home: os.homedir(), savedCount: ws.sessions.length, lang: I18n.language() }),
  folders: () => folderList(),
  addCategory: (name) => {
    const r = catalog.addCategory(ws.catalog, name);
    ws.catalog = r.catalog;
    scheduleSave();
    send('state', stateSnapshot());
    return { id: r.id, ...folderList() };
  },
  renameCategory: (id, name) => saveCatalog(catalog.renameCategory(ws.catalog, id, name)),
  deleteCategory: (id) => saveCatalog(catalog.deleteCategory(ws.catalog, id)),
  placeCategory: (id, targetId, side) => saveCatalog(catalog.placeCategory(ws.catalog, id, targetId, side)),
  setCategory: (dir, catId) => saveCatalog(catalog.setCategory(ws.catalog, dir, catId)),
  // The sidebar's "make it a category": named after the project as the picker shows it. The home folder holds
  // every project, so a category there would take them all in; it is refused.
  categorizeFolder: (dir) => {
    if (!dir || dir === os.homedir()) return { error: translate('Ana klasör kategori yapılamaz.') };
    const project = folderList().sections.flatMap((section) => section.items).find((item) => item.path === dir);
    const name = project ? project.name : path.basename(dir);
    const result = catalog.categorize(ws.catalog, dir, name);
    saveCatalog(result.catalog);
    return { id: result.id, name };
  },
  // A session's folder into another category, or out of its own (catId null). It is the entry that gives the
  // folder its category that changes, so a session in a subfolder moves its whole project.
  moveFolderToCategory: (dir, catId) => {
    const entry = catalog.categoryEntry(ws.catalog, dir);
    return saveCatalog(catalog.setCategory(ws.catalog, entry ? entry.path : dir, catId));
  },
  addFolder: (dir, catId) => {
    if (!dir || !fs.existsSync(dir)) return { error: translate('Klasör bulunamadı.') };
    return saveCatalog(catalog.addFolder(ws.catalog, dir, catId));
  },
  hideFolder: (dir) => saveCatalog(catalog.hide(ws.catalog, dir, { wasDiscovered: listProjectFolders().includes(dir) })),
  // New name and/or path for a project. A new path must exist; projects-wide settings follow the move.
  editFolder: (oldDir, { name, path: newDir }) => {
    const target = (newDir || '').trim().replace(/\/+$/, '') || oldDir;
    if (target !== oldDir) {
      let st = null;
      try {
        st = fs.statSync(target);
      } catch {}
      if (!st || !st.isDirectory()) return { error: translate('Klasör bulunamadı: {target}', { target }) };
    }
    ws.catalog = catalog.editItem(ws.catalog, oldDir, { name, path: target }, { wasDiscovered: listProjectFolders().includes(oldDir) });
    if (target !== oldDir) {
      ws.recent = ws.recent.map((d) => (d === oldDir ? target : d)).filter((d, i, a) => a.indexOf(d) === i);
      if (ws.remoteProjects[oldDir]) {
        ws.remoteProjects[target] = true;
        delete ws.remoteProjects[oldDir];
      }
      mgr.relocate(oldDir, target);
    }
    scheduleSave();
    send('state', stateSnapshot());
    return { path: target, ...folderList() };
  },
  folderInfo: (dir) => ({ git: isGitRepo(dir), conversations: listConversations(dir) }),
  saveDayToBrain: () => saveDayToBrain(),
  quitSaveSkip: () => skipQuitSave && skipQuitSave(),
  todayCard: () => todayCard.todayCard(pref('brainVault'), pref('brainInbox')),
  answerQuestion: (id, answer) => ({ file: todayCard.writeAnswer(pref('brainInbox'), id, answer, Date.now(), currentLanguage()) }),
  pickFile: async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Markdown', extensions: ['md', 'txt'] }] });
    return r.canceled ? null : r.filePaths[0];
  },
  // Settings → "Yeni ikinci beyin kur": a new vault where the user points, then the three vault settings.
  setupVault: async (linkToClaude) => {
    const r = await dialog.showOpenDialog(win, {
      message: translate('İkinci beynin kurulacağı yeri seç; içinde yeni bir klasör açılır.'),
      buttonLabel: translate('Buraya kur'),
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: fs.existsSync(PROJECTS_DIR) ? PROJECTS_DIR : os.homedir(),
    });
    if (r.canceled) return null;
    let result;
    try {
      result = vaultSetup.setupVault({ place: r.filePaths[0], language: currentLanguage(), linkToClaude: !!linkToClaude });
    } catch (error) {
      return { error: error.message };
    }
    if (result.error) return result;
    calls.setPref('brainVault', result.vault);
    calls.setPref('brainInbox', result.inbox);
    calls.setPref('brainRules', result.rules);
    calls.setPref('brainGuide', brainGuide.guideFor(null, result.vault)); // the guide starts with this vault
    return result;
  },
  // The "your second brain is ready" guide (renderer/brainGuide.js): its steps, one step's action, and whether
  // its window is open.
  brainGuideState: () => brainGuideState(),
  brainGuideStep: (step, action) => brainGuideStep(step, action),
  brainGuideOpen: (open) => {
    guideHoldsRound = !!open;
  },
  pickFolder: async () => {
    const r = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: PROJECTS_DIR,
    });
    return r.canceled ? null : r.filePaths[0];
  },
  newSession: ({ cwd, worktree, resumeId, remote, model, effort }) => {
    if (!cwd || !fs.existsSync(cwd)) return null;
    if (typeof remote === 'boolean') setRemotePref(cwd, remote);
    const base = path.basename(cwd);
    const name = worktree ? `${base} ⎇ ${worktree}` : base;
    const id = mgr.create({ cwd, worktree: worktree || null, resumeId: resumeId || null, name, model, effort });
    ws.recent = workspace.addRecent(ws.recent, cwd);
    scheduleSave();
    return id;
  },
  // A throwaway Claude on the Desktop: not in the list, not saved, ended when its pane is closed.
  temporarySession: () => {
    const cwd = app.getPath('desktop');
    if (!fs.existsSync(cwd)) return null;
    return mgr.create({ cwd, name: translate('Geçici'), temporary: true });
  },
  restart: (id) => mgr.restart(id),
  relaunch: (id) => mgr.relaunch(id),
  // ---- worktrees (parallel agents in one repository) ----
  repoView: (id) => repoView(id),
  landWorktree: (id) => mgr.land(id),
  landWorktreePath: (worktreePath) => mgr.landPath(worktreePath),
  unmergedSummary: (worktreePath) => {
    const found = mgr.findWorktree(worktreePath);
    if (!found || !found.info.mainBranch) return { commits: 0, dirtyFiles: [] };
    return worktrees.unmergedSummary(found.info.mainFolder, found.info.mainBranch, worktreePath, found.wt.branch);
  },
  discardWorktree: (worktreePath, force) => mgr.discardWorktree(worktreePath, { force: !!force }),
  // A new agent in its own worktree of the same project, named like the ⌘N default.
  parallelAgent: (id) => {
    const s = mgr.sessions.get(id);
    if (!s) return null;
    // From inside a worktree, the new one still starts from the project's main folder.
    const cached = mgr.repoCache.get(mgr.dirOf(s));
    const cwd = cached && cached.info ? cached.info.mainFolder : s.cwd;
    const name = `is-${Math.random().toString(36).slice(2, 6)}`;
    return calls.newSession({ cwd, worktree: name, model: s.model, effort: s.effort });
  },
  renameSession: (id, name) => {
    const r = mgr.rename(id, name);
    scheduleSave();
    return r;
  },
  remotePref: (cwd) => !!ws.remoteProjects[cwd],
  toggleRemote: async (id, on) => {
    const r = await mgr.toggleRemote(id, on);
    const s = mgr.sessions.get(id);
    if (r.ok && s) setRemotePref(s.cwd, on);
    return r;
  },
  closeSession: async (id) => {
    const s = mgr.sessions.get(id);
    if (!s) return false;
    // A temporary session is closed by taking its pane off the screen; asking first would only slow that down.
    if (s.pty && !s.temporary) {
      const r = await dialog.showMessageBox(win, {
        type: 'question',
        buttons: [translate('Oturumu kapat'), translate('Vazgeç')],
        defaultId: 1,
        cancelId: 1,
        message: translate('“{name}” oturumu kapatılsın mı?', { name: s.name }),
        detail: translate('Claude süreci sonlanır. Konuşma kaybolmaz, ⌘N → eski konuşmalar ile geri açabilirsin.'),
      });
      if (r.response !== 0) return false;
    }
    mgr.remove(id);
    scheduleSave();
    return true;
  },
  move: (id, index) => {
    mgr.move(id, index);
    scheduleSave();
  },
  broadcast: (ids, text) => mgr.broadcast(ids, text),
  answer: (id, allow) => mgr.answer(id, !!allow),
  // ---- search and preferences
  search: (q) => searchConversations(q),
  // Settings → Shortcuts listens for a new key (on) or stops (off): meanwhile keys skip the menu.
  recordShortcut: (on) => {
    recordingShortcut = !!on;
  },
  // The question card's "answer in the terminal": Claude Code's own dialog opens (sessions.js). Window only.
  questionToTerminal: (id) => mgr.questionToTerminal(id),
  // The queue window's "See all": every prompt of the session's current conversation (promptHistory.js).
  sessionPrompts: (id) => {
    const session = mgr.sessions.get(id);
    return promptHistory.allPrompts(session && session.transcriptPath);
  },
  setPref: (k, v) => {
    if (!(k in PREF_DEFAULTS)) return;
    if (k === 'shortcuts') v = Shortcuts.cleanSaved(v); // a bad or clashing key is dropped, on each system
    if (k === 'compactWindow' && v !== 'auto' && !(Number.isInteger(v) && v >= 100000)) v = 'auto'; // Claude Code takes no less than 100K
    ws.prefs = { ...(ws.prefs || {}), [k]: v };
    scheduleSave();
    if (k === 'language') {
      I18n.setLanguage(currentLanguage());
      menu(); // the menu bar is built with the language of the moment
    }
    if (k === 'shortcuts') menu(); // the new keys take effect at once
    if (k === 'theme' && win) {
      win.setBackgroundColor(windowBackground(v));
      if (process.platform === 'win32') win.setTitleBarOverlay(titleBarOverlay(v));
    }
    if (k === 'phone') updatePhone();
    updateAwake();
    send('state', stateSnapshot());
    updateTray();
  },
  diff: async (id) => {
    const s = mgr.sessions.get(id);
    if (!s) return { error: translate('Oturum bulunamadı.') };
    const r = await gitDiff(mgr.dirOf(s));
    mgr.refreshGit(s);
    return r;
  },
  // ---- workspaces
  saveSpace: (name, ids, layout) => {
    const members = (ids || []).map((id) => mgr.sessions.get(id)).filter(Boolean);
    try {
      ws.spaces = spaces.upsert(ws.spaces || [], { name, members, layout: layout || null });
    } catch (e) {
      return { error: e.message };
    }
    spacesChanged();
    return { ok: true };
  },
  renameSpace: (id, name) => {
    ws.spaces = spaces.rename(ws.spaces || [], id, name);
    spacesChanged();
  },
  deleteSpace: (id) => {
    ws.spaces = spaces.remove(ws.spaces || [], id);
    spacesChanged();
  },
  // Back to the main list: the session leaves its workspace but keeps running.
  removeFromSpace: (sessionId) => {
    const s = mgr.sessions.get(sessionId);
    if (!s) return;
    ws.spaces = spaces.withoutSession(ws.spaces || [], s);
    spacesChanged();
  },
  // Brings every member up (resuming closed ones) and returns their ids in screen order.
  openSpace: (id) => {
    const sp = (ws.spaces || []).find((x) => x.id === id);
    if (!sp) return { error: translate('Çalışma alanı bulunamadı.') };
    if (!sp.members.length) return { error: translate('Bu çalışma alanı boş: sağ tıkla güncelle ya da sil.') };
    const ids = [];
    const missing = [];
    const map = {}; // saved member id -> live session id (the layout tree uses the saved ids)
    for (const m of sp.members) {
      const sid = mgr.ensure(m);
      if (sid) {
        ids.push(sid);
        map[m.id] = sid;
      } else missing.push(m.name);
    }
    scheduleSave();
    return { ids, map, layout: sp.layout, name: sp.name, missing };
  },
  nextWaiting: (currentId) => nextWaiting(mgr.list(), currentId),
  // Electron 45's clipboard is async and has no readImage(): an image is looked up by its MIME type instead.
  clipboardRead: async () => ({ text: await clipboard.readText(), image: await clipboard.has('image/png') }),
  // An image on the clipboard (e.g. ⌃⇧⌘4) saved as a PNG in drops/, so it can be pasted as a path like a dropped
  // file. Claude Code's own clipboard read (Ctrl+V) does not reliably reach the image from inside the app.
  saveClipboardImage: async () => {
    const png = await clipboardPng();
    if (!png) return null;
    const dir = path.join(DATA, 'drops');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${Date.now()}-pano.png`);
    fs.writeFileSync(file, png);
    return file;
  },
  // A dropped file that has no usable path (or only a temporary one): keep our own copy and return its path.
  saveDrop: (name, bytes) => {
    const dir = path.join(DATA, 'drops');
    fs.mkdirSync(dir, { recursive: true });
    const safe = String(name || 'dosya').replace(/[\/\0]/g, '_').slice(-120) || 'dosya';
    const file = path.join(dir, `${Date.now()}-${safe}`);
    fs.writeFileSync(file, Buffer.from(bytes));
    return file;
  },
  fileExists: (p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  },
};

// What the ⎇ window shows for the repository of a session: every worktree, its state and its session if open.
function repoView(id) {
  const s = mgr.sessions.get(id);
  if (!s) return null;
  const cached = mgr.repoCache.get(mgr.dirOf(s));
  const info = cached && cached.info;
  if (!info) return null;
  const shared = worktrees.sharedByWorktree(info);
  const items = info.worktrees.map((wt) => {
    const session = mgr.list().find((other) => other.wt && other.wt.path === wt.path);
    return {
      path: wt.path,
      branch: wt.branch,
      ahead: wt.ahead,
      behind: wt.behind,
      changed: wt.files.length,
      shared: shared[wt.path],
      sessionId: session ? session.id : null,
      sessionName: session ? session.name : null,
      state: session ? session.state : null,
      landing: session && session.landing ? { phase: session.landing.phase, reason: session.landing.reason || null } : null,
      merged: wt.ahead === 0,
    };
  });
  return { project: path.basename(info.mainFolder), mainFolder: info.mainFolder, mainBranch: info.mainBranch, items };
}

ipcMain.handle('call', (_e, name, ...args) => {
  const fn = calls[name];
  if (!fn) throw new Error(`unknown call ${name}`);
  return fn(...args);
});
ipcMain.on('pty-write', (_e, id, data) => mgr.write(id, data));
ipcMain.on('pty-resize', (_e, id, cols, rows) => mgr.resize(id, cols, rows));
ipcMain.on('session-ui', (_e, id, type) => {
  if (type === 'ack' || type === 'input' || type === 'deny' || type === 'escape') mgr.ui(id, type);
});
ipcMain.on('view', (_e, v) => {
  view = { visible: Array.isArray(v.visible) ? v.visible : [], focused: v.focused || null, layout: v.layout };
  scheduleSave();
});
ipcMain.on('clipboard-write', (_e, t) => clipboard.writeText(String(t || '')));

// ---------------------------------------------------------------- menu

let recordingShortcut = false; // Settings → Shortcuts is waiting for a key (before-input-event above)

function menu() {
  const cmd = (name, arg) => () => send('command', name, arg);
  const key = (macAccelerator) => Keys.accelerator(macAccelerator, process.platform); // Windows: shared/keys.js
  // A command's key: the one set in Settings → Shortcuts for this system, or its default (shared/shortcuts.js).
  const shortcut = (id) => key(Shortcuts.acceleratorFor(id, Shortcuts.customFor(pref('shortcuts'), process.platform)));
  const macOnly = (items) => (process.platform === 'darwin' ? items : []); // Hide and Hide Others exist only there
  const focusItems = [];
  for (let i = 1; i <= 9; i++) {
    focusItems.push({ label: translate('Oturum {i}', { i }), accelerator: key(`CmdOrCtrl+${i}`), click: cmd('focusIndex', i - 1) });
  }
  const template = [
    {
      label: 'Podium',
      submenu: [{ role: 'about', label: translate('Podium hakkında') }, { type: 'separator' }, { label: translate('Ayarlar…'), accelerator: shortcut('settings'), click: cmd('settings') }, ...macOnly([{ type: 'separator' }, { role: 'hide', label: translate('Gizle') }, { role: 'hideOthers' }]), { type: 'separator' }, { role: 'quit', label: translate('Çık') }],
    },
    {
      label: translate('Oturum'),
      submenu: [
        { label: translate('Yeni oturum…'), accelerator: shortcut('newSession'), click: cmd('newSession') },
        { label: translate('Geçici oturum (masaüstünde)'), accelerator: shortcut('temporarySession'), click: cmd('temporarySession') },
        { label: translate('Sıradaki bekleyen'), accelerator: shortcut('nextWaiting'), click: cmd('nextWaiting') },
        { label: translate('Toplu mesaj…'), accelerator: shortcut('broadcast'), click: cmd('broadcast') },
        { label: translate('Model ve effort…'), accelerator: shortcut('modelMenu'), click: cmd('modelMenu') },
        { label: translate('Değişiklikler (diff)…'), accelerator: shortcut('diff'), click: cmd('diff') },
        { label: translate('Kuyruk…'), accelerator: shortcut('queue'), click: cmd('queue') },
        { label: translate('Sıkıştır (/compact)'), accelerator: shortcut('compact'), click: cmd('compact') },
        { label: translate('Sesli mesaj'), accelerator: shortcut('dictate'), click: cmd('dictate') },
        { label: translate('Hızlı geçiş (ortam, oturum, proje)…'), accelerator: shortcut('finder'), click: cmd('finder') },
        { label: translate('Bütün konuşmalarda ara…'), accelerator: shortcut('search'), click: cmd('search') },
        { type: 'separator' },
        { label: translate('Ekrandan kaldır'), accelerator: shortcut('hidePane'), click: cmd('hidePane') },
        { label: translate('Oturumu kapat…'), accelerator: shortcut('closeSession'), click: cmd('closeSession') },
        { type: 'separator' },
        ...focusItems,
      ],
    },
    {
      label: translate('Çalışma alanları'),
      submenu: [
        { label: translate('Çalışma alanı kaydet…'), accelerator: shortcut('saveSpace'), click: cmd('saveSpace') },
        { type: 'separator' },
        ...((ws.spaces || []).length
          ? ws.spaces.map((x, i) => ({
              label: translate('{name}  ({membersCount} oturum)', { name: x.name, membersCount: x.members.length }),
              accelerator: i < 9 ? key(`CmdOrCtrl+Alt+${i + 1}`) : undefined,
              click: cmd('openSpace', x.id),
            }))
          : [{ label: translate('Henüz kayıtlı çalışma alanı yok'), enabled: false }]),
      ],
    },
    {
      label: translate('Düzen'),
      submenu: [
        { label: translate('Kopyala'), accelerator: key('CmdOrCtrl+C'), click: cmd('copy') },
        { label: translate('Yapıştır'), accelerator: key('CmdOrCtrl+V'), click: cmd('paste') },
        { label: translate('Tümünü seç'), accelerator: key('CmdOrCtrl+A'), click: cmd('selectAll') },
        { type: 'separator' },
        { label: translate('Yazıyı büyüt'), accelerator: key('CmdOrCtrl+Plus'), click: cmd('fontBigger') },
        { label: translate('Yazıyı küçült'), accelerator: key('CmdOrCtrl+-'), click: cmd('fontSmaller') },
        { label: translate('Yazı boyutunu sıfırla'), accelerator: key('CmdOrCtrl+0'), click: cmd('fontReset') },
      ],
    },
    {
      label: translate('Görünüm'),
      submenu: [
        { label: translate('Kenar çubuğunu aç/kapat'), accelerator: shortcut('toggleSidebar'), click: cmd('toggleSidebar') },
        { type: 'separator' },
        { role: 'togglefullscreen', label: translate('Tam ekran') },
        { role: 'reload', label: translate('Arayüzü yenile') },
        { role: 'toggleDevTools', label: translate('Geliştirici araçları') },
      ],
    },
    { role: 'windowMenu', label: translate('Pencere') },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------------------------------------------------------------- start

app.whenReady().then(() => {
  // Packaged builds take the icon from icon.icns; in `npm start` the Dock would show Electron's own icon.
  if (!app.isPackaged && app.dock) {
    try {
      app.dock.setIcon(path.join(__dirname, '../../build/icon.png'));
    } catch {}
  }
  fs.mkdirSync(DATA, { recursive: true });
  const env = claudeEnv.prepare(DATA);
  ws = workspace.load(WS_FILE);
  I18n.setLanguage(currentLanguage());
  env.remoteFor = (cwd) => !!ws.remoteProjects[cwd];

  env.autoResume = () => pref('autoResume');
  env.compactWindow = () => pref('compactWindow');
  env.sessionContext = sessionContextFile;
  env.sharedPendingFile = (id) => sharedLog.pendingPath(SHARED_DIR, id);
  mgr = new SessionManager(env);
  if (ws.limits) mgr.limits = ws.limits; // last known values until a session reports fresh ones
  mgr.on('data', queueData);
  mgr.on('reset', (id) => send('pty-reset', id));
  mgr.on('change', () => {
    send('state', stateSnapshot());
    updateBadge();
    updateTray();
    updateAwake();
    scheduleSave();
  });
  mgr.on('waiting', onWaiting);
  mgr.on('notice', (text) => send('notice', text));
  mgr.on('brainSave', saveSessionToBrain);
  mgr.on('brainUpToDate', reportUpToDate);
  mgr.on('hookTrace', logHookTrace);
  mgr.on('turnDone', shareFinishedTurn);
  mgr.on('promptSent', (s) => (s.sharedWaiting = null));
  mgr.on('limit', (s, hit) => {
    const at = new Date(hit.resetsAt).toLocaleTimeString(I18n.locale(), { hour: '2-digit', minute: '2-digit' });
    const what = hit.kind === 'weekly' ? translate('Haftalık limit') : '5 saatlik limit';
    const title = translate('⏸ {name}: {what} doldu', { name: s.name, what });
    const body = pref('autoResume') ? translate('{at} sonrasında kendiliğinden devam edecek.', { at }) : translate('Sıfırlanma: {at}.', { at });
    notifyInfo(title, body);
    pushToPhone({ ...limitNotice(s, what, at, pref('autoResume')), tag: s.id, url: `/#/s/${encodeURIComponent(s.id)}` });
  });

  cleanDrops();
  updatePhone();
  inbox = new Inbox(env.inboxDir, (ev) => mgr.handleEvent(ev));
  inbox.start();

  menu();
  createWindow();
  setupTray();
  setInterval(updateTray, 30000); // a 5h window that has reset drops its number
  // The vault's evening round, when its own scheduled task missed it (eveningRound.js decides with the vault).
  startUpdateChecks();
  startServerSaves();
  roundChecks = eveningRound.startRoundChecks({
    // While the new-vault guide is open, the round waits for it: the guide writes the first notes before it.
    vault: () => (guideHoldsRound ? '' : pref('brainVault')),
    limits: () => mgr.limits,
    tools: { claude: env.claude, PATH: env.PATH, env: process.env },
    onChange: () => send('today-changed'),
  });

  win.webContents.once('did-finish-load', () => {
    for (const saved of ws.sessions) {
      // A session on an unplugged disk is kept too (marked 💾), so it is not lost from the list and the file.
      const folderReachable = saved && saved.cwd && (fs.existsSync(saved.cwd) || unpluggedDisk(saved.cwd));
      if (saved && saved.id && folderReachable) mgr.restore(saved);
    }
    send('init', { ui: ws.ui, snapshot: stateSnapshot(), claudeFound: !!env.claude });
    // Development aid: ORKESTRA_SNAPSHOT=/path/shot.png saves a picture of the window after a delay.
    if (process.env.ORKESTRA_SNAPSHOT) {
      const delay = Number(process.env.ORKESTRA_SNAPSHOT_DELAY) || 12000;
      if (process.env.ORKESTRA_SNAPSHOT_CMD) setTimeout(() => send('command', process.env.ORKESTRA_SNAPSHOT_CMD), delay - 3000);
      const jsAt = Number(process.env.ORKESTRA_SNAPSHOT_JS_AT) || Math.max(1000, delay - 6000);
      if (process.env.ORKESTRA_SNAPSHOT_JS) setTimeout(() => win.webContents.executeJavaScript(process.env.ORKESTRA_SNAPSHOT_JS).catch((e) => console.log('[orkestra] js error', e.message)), jsAt);
      setTimeout(async () => {
        win.webContents.invalidate(); // a window behind others is not repainted until asked
        await new Promise((r) => setTimeout(r, 400));
        const img = await win.webContents.capturePage();
        fs.writeFileSync(process.env.ORKESTRA_SNAPSHOT, img.toPNG());
        console.log('[orkestra] snapshot saved');
        quitConfirmed = true;
        app.quit();
      }, delay);
    }
  });
});
