'use strict';
// Owns the Claude Code sessions: one pty per session, its state, and what the hooks report about it.
const { EventEmitter } = require('events');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const os = require('os');
const pty = require('node-pty');
const { transition, isWaiting } = require('./states');
const { mergeLimits } = require('./limits');
const { cleanMessage, leadSentence, summarizeTool, parseLimit } = require('./text');
const { questionsForScreen, cleanAnswers, hookAnswer, writeAnswer } = require('./questions');
const { transcriptExists, interruptedSince } = require('./history');
const { gitInfo } = require('./git');
const worktrees = require('./worktrees');
const { unpluggedDisk } = require('./disks');
const { forwardSlashes, spawnCommand } = require('./claudeEnv');
const { translate } = require('../shared/i18n');

// true for the messages Claude Code hands in as prompts by itself (HANDED_IN_TAGS).
function handedInByClaude(text) {
  if (typeof text !== 'string') return false;
  const start = text.trimStart();
  return HANDED_IN_TAGS.some((tag) => start.startsWith(tag));
}

// How a new session starts Claude: a saved conversation again, a copy of one, or a new one.
function startMode(resumeId, forkOf) {
  if (resumeId) return 'resume';
  if (forkOf) return 'fork';
  return 'new';
}

// A path as the hook script reads it: on Windows bash gets forward slashes (C:/Users/...), elsewhere as it is.
function hookPath(file) {
  return process.platform === 'win32' ? forwardSlashes(file) : file;
}

// What a queued job may run just before its own text.
const BEFORE_COMMANDS = { clear: '/clear', compact: '/compact' };
// After a job's model switch restarts Claude, its prompt box needs a moment before anything is typed into it.
const RESTART_GRACE_MS = 5000;
const RECENT_PROMPTS = 5; // prompts kept per session for the queue window's history
// Claude Code also hands its own messages in as prompts: a background task that finished (<task-notification>),
// a reminder, a command's output. They start with one of these tags; nobody typed them.
const HANDED_IN_TAGS = ['<task-notification>', '<system-reminder>', '<local-command-', '<command-', '<bash-'];
// After Esc on a working session, when to look for the interrupt in its conversation record.
const INTERRUPT_CHECKS_MS = [500, 1500, 3000];
// SessionStart sources that begin a new conversation in the pane (not 'compact', which runs inside a turn).
const FRESH_CONVERSATION = new Set(['startup', 'clear', 'resume']);

// Sets `key` on a queued job, or removes it when there is no value, so a job carries only what was chosen.
function setOrDelete(item, key, value) {
  if (value) item[key] = value;
  else delete item[key];
}

// What a job does besides sending its text: model and effort to switch to, /clear or /compact before it,
// and pausing the queue after it. Used both when a job is added and when its ⚙ settings change.
// Jobs with a send time go out in time order. Each timed job leads the "in turn" jobs written after it, and these
// groups are put in the order of their times, the earliest first. Jobs before any timed one stay first, and so does
// the app's own "continue after the limit" job with the jobs behind it.
function orderQueue(queue) {
  const groups = [];
  for (const item of queue) {
    const leads = !!item.notBefore && item.kind !== 'resume';
    if (leads || !groups.length) groups.push({ time: leads ? item.notBefore : -Infinity, items: [item] });
    else groups[groups.length - 1].items.push(item);
  }
  groups.sort((first, second) => first.time - second.time); // a stable sort: equal times keep their order
  return groups.flatMap((group) => group.items);
}

function applyJobSettings(item, settings) {
  setOrDelete(item, 'model', settings.model);
  setOrDelete(item, 'effort', settings.effort);
  setOrDelete(item, 'before', BEFORE_COMMANDS[settings.before] ? settings.before : null);
  setOrDelete(item, 'pauseAfter', !!settings.pauseAfter);
}

// Variables a parent Claude Code session (or another terminal) sets; a fresh claude must not inherit them.
const STRIP_ENV = [
  /^CLAUDECODE$/,
  /^CLAUDE_PID$/,
  /^CLAUDE_EFFORT$/,
  /^CLAUDE_CODE_(ENTRYPOINT|EXECPATH|MESSAGING_.*|SESSION_.*|CHILD_.*)$/,
  /^TERM_PROGRAM(_VERSION)?$/,
  /^TERM_SESSION_ID$/,
  /^ITERM_.*$/,
  /^ORKESTRA_.*$/,
];

function cleanEnv(base) {
  const env = {};
  for (const [k, v] of Object.entries(base)) {
    if (v === undefined) continue;
    if (STRIP_ENV.some((re) => re.test(k))) continue;
    env[k] = v;
  }
  return env;
}

class SessionManager extends EventEmitter {
  constructor(ctx) {
    super();
    this.ctx = ctx; // { claude, PATH, settingsPath, inboxDir }
    this.sessions = new Map();
    this.order = [];
    this.limits = null; // account-wide rate limits from the newest status line
    this.gitTimer = setInterval(() => {
      this.refreshAllGit();
      this.refreshWorktrees();
    }, 8000);
    this.repoCache = new Map(); // folder -> { info: worktrees.repoInfo result or null, at: time read }
    this.landingChains = new Map(); // main folder -> promise: landings on one repository run one at a time
    this.remoteTimer = setInterval(() => this.refreshRemote(), 2000);
  }

  // ---- creation ----------------------------------------------------------

  // `forkOf`: a conversation to start from as a copy (claude --fork-session); the copy gets its own id.
  create({ cwd, worktree = null, resumeId = null, forkOf = null, name = null, model = null, effort = null, temporary = false }) {
    if (resumeId) {
      const open = this.list().find((s) => s.claudeId === resumeId || s.id === resumeId);
      if (open) return open.id;
    }
    const id = resumeId || crypto.randomUUID();
    const s = this._newRecord({ id, claudeId: id, cwd, worktree, name, model, effort, usedAt: Date.now() });
    s.temporary = temporary;
    s.forkOf = forkOf;
    this.sessions.set(id, s);
    this.order.push(id);
    this._spawn(s, startMode(resumeId, forkOf));
    return id;
  }

  // Brings back a saved session. Running ones are resumed; ones that had already ended stay ended.
  restore(saved) {
    const s = this._newRecord(saved);
    s.state = 'exited';
    this.sessions.set(s.id, s);
    this.order.push(s.id);
    const wanted = saved.alive !== false;
    // On a disk that is not plugged in: stays in the list, and starts once the disk is back (restart or next launch).
    s.waitingForDisk = wanted && !!unpluggedDisk(s.cwd);
    if (wanted && !s.waitingForDisk) this._spawn(s, transcriptExists(s.claudeId) ? 'resume' : 'new');
    else this._changed();
    return s.id;
  }

  // Makes sure a saved workspace member is a running session: finds it (by id, then conversation id),
  // starts it again if its claude has ended, or brings it back with --resume if it was closed. Returns its id.
  ensure(m) {
    const live = this.list().find((s) => s.id === m.id) || this.list().find((s) => s.claudeId && s.claudeId === m.claudeId);
    if (live) {
      if (!live.pty) this.restart(live.id);
      return live.id;
    }
    const dir = m.liveCwd || m.cwd;
    if (!dir || !fs.existsSync(dir)) return null;
    return this.restore({ ...m, alive: true });
  }

  // Answers Claude Code's permission dialog: "1" picks "Yes", Esc cancels (Claude stops and waits).
  // Only while the session is on a permission prompt; never on Claude's own question dialog.
  answer(id, allow) {
    const s = this.sessions.get(id);
    if (!s || !s.pty) return { ok: false, reason: translate('Oturum kapalı.') };
    if (s.state !== 'ask' || s.askKind !== 'permission') return { ok: false, reason: translate('Bu oturum izin beklemiyor.') };
    s.pty.write(allow ? '1' : '\x1b');
    this._apply(s, { type: allow ? 'input' : 'deny' });
    return { ok: true };
  }

  // Answers Claude's multiple-choice question from Podium's card (the phone's or the window's): the waiting hook
  // gives Claude the answers (questions.js). `picked` maps each question's text to the labels chosen, or to one
  // text of the user's own.
  answerQuestion(id, picked) {
    const s = this.sessions.get(id);
    if (!s || !s.question) return { ok: false, reason: translate('Bu oturum soru sormuyor.') };
    const cleaned = cleanAnswers(s.question.questions, picked);
    if (cleaned.error) return { ok: false, reason: cleaned.error };
    this._releaseQuestion(s, hookAnswer(s.question.input, cleaned.answers));
    this._apply(s, { type: 'input' });
    return { ok: true };
  }

  // "Answer in the terminal": the hook goes without an answer and Claude Code opens its own dialog.
  questionToTerminal(id) {
    const s = this.sessions.get(id);
    if (!s || !s.question) return { ok: false, reason: translate('Bu oturum soru sormuyor.') };
    this._releaseQuestion(s, '');
    this._changed();
    return { ok: true };
  }

  _releaseQuestion(s, answerText) {
    try {
      writeAnswer(this.ctx.inboxDir, s.question.stamp, answerText);
    } catch (e) {
      console.error('[orkestra] question answer not written', e.message);
    }
    s.question = null;
  }

  // ---- queue ---------------------------------------------------------------

  // "You've hit your session limit · resets 2:10pm": put a "continue" at the head of the queue, due a minute
  // after the reset. The renderer's queue loop sends it then.
  _checkLimit(s, text) {
    const hit = parseLimit(text, this.limits);
    if (!hit) return;
    s.limitHit = hit;
    if (!this.ctx.autoResume || this.ctx.autoResume()) {
      s.queue = s.queue.filter((q) => q.kind !== 'resume');
      s.queue.unshift({ id: crypto.randomUUID(), text: translate('Kullanım limiti sıfırlandı. Kaldığın yerden devam et.'), notBefore: hit.resetsAt + 60 * 1000, kind: 'resume' });
    }
    this.emit('limit', s, hit);
    this._changed();
  }

  // A name of the user's choosing; an empty one goes back to the folder name.
  rename(id, name) {
    const s = this.sessions.get(id);
    if (!s) return null;
    s.name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80) || path.basename(s.cwd) || s.cwd;
    this._changed();
    return s.name;
  }

  // `notBefore` (ms): the job waits until that time, and the jobs behind it wait with it; timed jobs are kept in
  // time order (orderQueue). `settings` (model, effort, before, pauseAfter) go in with the job, so it can never be
  // sent without them.
  enqueue(id, text, { front = false, notBefore = null, settings = null } = {}) {
    const s = this.sessions.get(id);
    const t = String(text || '').trim();
    if (!s || !t) return null;
    const item = { id: crypto.randomUUID(), text: t };
    if (notBefore) item.notBefore = notBefore;
    if (settings) applyJobSettings(item, settings);
    if (front) s.queue.unshift(item);
    else s.queue.push(item);
    s.queue = orderQueue(s.queue);
    this._changed();
    return item.id;
  }

  // ⑂ on a queued job: the job runs now in a copy of this conversation, while this session's turn goes on (a
  // long task should not hold up a quick one). The copy is a new session that has the job as its first queued
  // job, so the queue sends it as soon as Claude is ready. Same folder: both may change the same files.
  forkQueued(id, itemId) {
    const s = this.sessions.get(id);
    const item = s && s.queue.find((q) => q.id === itemId);
    if (!item) return { ok: false, reason: translate('İş kuyrukta yok.') };
    const result = this.forkWithPrompt(id, item.text, { model: item.model, effort: item.effort });
    if (!result.ok) return result;
    s.queue = s.queue.filter((q) => q.id !== itemId);
    this._changed();
    return result;
  }

  // A prompt run in a copy of this conversation: a queued one (forkQueued) or one sent before, to try again
  // beside the original. The copy is a new session with the prompt as its first queued job.
  forkWithPrompt(id, text, { model = null, effort = null } = {}) {
    const s = this.sessions.get(id);
    if (!s) return { ok: false, reason: translate('Oturum kapalı.') };
    if (typeof text !== 'string' || !text.trim()) return { ok: false, reason: translate('Çalıştırılacak prompt boş.') };
    // Claude names the record as it starts but writes it only with the first message.
    if (!s.transcriptPath || !fs.existsSync(s.transcriptPath)) return { ok: false, reason: translate('Bu oturumda henüz konuşma yok; kopyalanacak bir şey yok.') };
    const forkId = this.create({ cwd: s.liveCwd || s.cwd, forkOf: s.claudeId, name: `${s.name} ⑂`, model: model || s.model, effort: effort || s.effort });
    this.sessions.get(forkId).queue = [{ id: crypto.randomUUID(), text: text.trim() }];
    this._changed();
    return { ok: true, id: forkId };
  }

  dequeue(id, itemId) {
    const s = this.sessions.get(id);
    if (!s) return;
    s.queue = s.queue.filter((q) => q.id !== itemId);
    this._changed();
  }

  // New text for a job still waiting in the queue. False when the job is gone (already sent or removed) or the
  // text is empty; the × button is how a job is removed.
  editQueued(id, itemId, text) {
    const s = this.sessions.get(id);
    const item = s && s.queue.find((q) => q.id === itemId);
    const t = String(text || '').trim();
    if (!item || !t) return false;
    item.text = t;
    this._changed();
    return true;
  }

  // A waiting job's settings: when it may go out (notBefore, ms), the model and effort to switch to first,
  // /clear or /compact just before it (before), and whether the queue pauses once it is sent (pauseAfter).
  // A setting left empty is removed. False when the job is gone or is the app's own "continue after the limit".
  configureQueued(id, itemId, settings = {}) {
    const s = this.sessions.get(id);
    const item = s && s.queue.find((q) => q.id === itemId);
    if (!item || item.kind === 'resume') return false;
    setOrDelete(item, 'notBefore', settings.notBefore);
    applyJobSettings(item, settings);
    delete item.stepsDone; // new settings: the steps start over
    s.queue = orderQueue(s.queue);
    this._changed();
    return true;
  }

  // Drag and drop in the queue window: the job goes to `toIndex` and the others close up around it. A timed job
  // keeps its place in time order, so dropping it elsewhere puts it back there.
  moveQueuedTo(id, itemId, toIndex) {
    const s = this.sessions.get(id);
    if (!s) return;
    const from = s.queue.findIndex((q) => q.id === itemId);
    if (from < 0) return;
    const [item] = s.queue.splice(from, 1);
    const to = Math.max(0, Math.min(s.queue.length, toIndex));
    s.queue.splice(to, 0, item);
    s.queue = orderQueue(s.queue);
    this._changed();
  }

  pauseQueue(id, paused) {
    const s = this.sessions.get(id);
    if (!s) return;
    s.queuePaused = !!paused;
    this._changed();
  }

  // Types one message and presses Enter. Slash commands go as typed keys so Claude Code runs them.
  _type(s, text) {
    const p = s.pty;
    if (/^\/[\w:-]+(\s[^\n]*)?$/.test(text)) p.write(text);
    else p.write(`\x1b[200~${text}\x1b[201~`);
    setTimeout(() => {
      if (s.pty === p) p.write('\r');
    }, 200);
  }

  // Sends the next queued message if the session is free for it. `force` ignores pause and notBefore
  // ("Şimdi gönder"). Returns what happened.
  sendQueued(id, { force = false, now = Date.now() } = {}) {
    const s = this.sessions.get(id);
    if (!s || !s.queue.length) return { ok: false, reason: translate('Kuyruk boş.') };
    if (!s.pty) return { ok: false, reason: translate('Oturum kapalı.') };
    if (s.state !== 'done' && s.state !== 'idle') return { ok: false, reason: translate('Claude meşgul.') };
    // A job sent while the project's disk is out would reach a Claude whose folder is gone: it waits instead.
    const disk = unpluggedDisk(s.cwd);
    if (disk) return { ok: false, reason: translate('💾 {disk} takılı değil.', { disk }) };
    const item = s.queue[0];
    if (!force && (s.queuePaused || (item.notBefore && item.notBefore > now))) return { ok: false, reason: translate('Bekliyor.') };
    const stepsDone = item.stepsDone || [];
    if (stepsDone.includes('model') && now - s.spawnedAt < RESTART_GRACE_MS) return { ok: false, reason: translate('Claude yeni modelle açılıyor.') };
    const step = this._nextStep(s, item);
    if (step) return this._runStep(s, item, step, now);
    s.queue.shift();
    if (item.kind === 'resume') s.limitHit = null;
    if (s.landing && s.landing.itemId === item.id) s.landing.sent = true;
    if (item.pauseAfter) s.queuePaused = true;
    this._typeAsPrompt(s, item.text, now);
    return { ok: true, item };
  }

  // Types a message or slash command as the session's next prompt.
  _typeAsPrompt(s, text, now) {
    this._type(s, text);
    // Slash commands send no UserPromptSubmit: mark the session busy now, and if no hook at all follows
    // (most built-in commands), settle back to idle after a few seconds.
    if (text.startsWith('/')) s.slashAt = now;
    this._apply(s, { type: 'prompt' });
  }

  // What a configured job still needs before its text, in this order: the model switch (a restart with
  // --resume, so it has to come before a /clear starts a new conversation), then /clear or /compact.
  // Each step is its own turn; the queue loop asks again once the session is free.
  _nextStep(s, item) {
    const stepsDone = item.stepsDone || [];
    if (!stepsDone.includes('model') && this._wantsModelChange(s, item)) return 'model';
    if (item.before && !stepsDone.includes('before')) return 'before';
    return null;
  }

  _wantsModelChange(s, item) {
    if (item.model && item.model !== s.model) return true;
    if (item.effort && item.effort !== s.effort) return true;
    return false;
  }

  _runStep(s, item, step, now) {
    item.stepsDone = [...(item.stepsDone || []), step];
    if (step === 'model') {
      const result = this.setModel(s.id, { model: item.model || s.model, effort: item.effort || s.effort });
      return { ok: result.ok, step, reason: result.reason };
    }
    this._typeAsPrompt(s, BEFORE_COMMANDS[item.before], now);
    return { ok: true, step };
  }

  // Sends now when the session is free, otherwise queues it (front of the queue when `urgent`).
  sendOrQueue(id, text, { urgent = false } = {}) {
    const s = this.sessions.get(id);
    if (!s) return { ok: false, reason: translate('Oturum bulunamadı.') };
    const qid = this.enqueue(id, text, { front: urgent });
    if (!qid) return { ok: false, reason: translate('Boş mesaj.') };
    if (s.queue[0].id === qid && !s.queuePaused) {
      const r = this.sendQueued(id, { force: true });
      if (r.ok) return { ok: true, sent: true };
    }
    return { ok: true, queued: true, position: s.queue.findIndex((q) => q.id === qid) + 1 };
  }

  // Folder whose git state the session shows.
  dirOf(s) {
    return (s.status && s.status.dir) || s.liveCwd || s.cwd;
  }

  restart(id) {
    const s = this.sessions.get(id);
    if (!s || s.pty) return { ok: true };
    const disk = unpluggedDisk(s.cwd);
    if (disk) return { ok: false, reason: translate('💾 {disk} takılı değil.', { disk }) };
    s.waitingForDisk = false;
    this._spawn(s, transcriptExists(s.claudeId) ? 'resume' : 'new');
    return { ok: true };
  }

  // ↻: Claude closes and opens again on the same conversation (--resume). Refused while Claude works or asks,
  // so no turn is cut off halfway. A stopped session simply starts.
  relaunch(id) {
    const s = this.sessions.get(id);
    if (!s) return { ok: false, reason: translate('Oturum bulunamadı.') };
    if (!s.pty) return this.restart(id);
    if (s.state === 'running' || s.state === 'ask') return { ok: false, reason: translate('Claude çalışırken yeniden başlatılamaz, bitmesini bekle.') };
    s.respawn = transcriptExists(s.claudeId) ? 'resume' : 'new';
    try {
      s.pty.kill();
    } catch {}
    this._changed();
    return { ok: true };
  }

  _newRecord({ id, claudeId, cwd, liveCwd = null, worktree = null, name = null, model = null, effort = null, lastMsg = null, lastAt = null, usedAt = null, queue = null, queuePaused = false }) {
    return {
      id,
      claudeId: claudeId || id,
      cwd,
      liveCwd: liveCwd || null,
      worktree,
      name: name || path.basename(cwd) || cwd,
      state: 'idle',
      since: Date.now(),
      askMsg: null,
      exitCode: null,
      status: null,
      git: null,
      pty: null,
      spawnedAt: 0,
      model: model || null, // per-conversation model alias (fable, opus, sonnet, haiku); null = user's default
      effort: effort || null, // per-conversation effort level; null = user's default
      remote: null, // Remote Control session id (session_...) while connected
      rcBusy: false,
      lastMsg: lastMsg || null, // Claude's last message, flattened (from the Stop hook)
      lastAt: lastAt || null,
      // When the user last sent it a prompt (or opened it): the phone's list puts the last used first. Sessions
      // saved before this was kept start from their last answer.
      usedAt: usedAt || lastAt || null,
      // Messages waiting to be sent one by one, each when the previous turn has finished.
      // { id, text, notBefore? (ms), kind? ('resume' = continue after a usage limit) }
      queue: Array.isArray(queue) ? queue.filter((q) => q && typeof q.text === 'string') : [],
      queuePaused: !!queuePaused,
      limitHit: null, // { kind, resetsAt } after "You've hit your … limit"
      temporary: false, // a throwaway session: kept off the list and out of the workspace file
    };
  }

  _spawn(s, mode) {
    const { claude, PATH, settingsPath, inboxDir } = this.ctx;
    if (!claude) {
      this.emit('data', s.id, translate('\r\n\x1b[31mclaude bulunamadı. PATH içinde `claude` olmalı.\x1b[0m\r\n'));
      this._apply(s, { type: 'exit', code: -1 });
      return;
    }
    // On Windows the hook runs in Git Bash (claudeEnv.js); without it Claude Code does not start either.
    if (process.platform === 'win32' && !this.ctx.bashPath) {
      this.emit('data', s.id, translate('\r\n\x1b[31mGit for Windows bulunamadı. Claude Code onsuz çalışmıyor: git-scm.com\x1b[0m\r\n'));
      this._apply(s, { type: 'exit', code: -1 });
      return;
    }
    if (s.pendingCwd) {
      s.cwd = s.pendingCwd;
      s.liveCwd = null;
      s.pendingCwd = null;
    }
    const args = [];
    let cwd = s.liveCwd || s.cwd;
    if (mode === 'resume') {
      args.push('--resume', s.claudeId);
    } else if (mode === 'fork') {
      // The copy starts with everything the conversation said, under its own id; the original is left alone.
      args.push('--resume', s.forkOf, '--fork-session', '--session-id', s.claudeId);
    } else {
      args.push('--session-id', s.claudeId);
      // A worktree is only created on the very first start; later starts run inside it.
      if (s.worktree && !s.liveCwd) {
        args.push('--worktree', s.worktree);
        cwd = s.cwd;
      }
    }
    args.push('--settings', settingsPath, ...(this.ctx.extraArgs || []));
    // Command-line flags apply to this session only; /model and /effort would save a new global default.
    if (s.model) args.push('--model', s.model);
    if (s.effort) args.push('--effort', s.effort);
    // When Claude compacts on its own (Settings → auto-compact): the context % it reports is measured against it.
    const compactWindow = this.ctx.compactWindow ? this.ctx.compactWindow() : 'auto';
    if (compactWindow !== 'auto') args.push('--autocompact', String(compactWindow));
    // Remote Control is remembered per project: start connected when the project has it on.
    if (this.ctx.remoteFor && this.ctx.remoteFor(s.cwd)) args.push('--remote-control', s.name);

    // The project summary a new conversation starts with (main.js sessionContextFile; '' for none).
    const contextFile = this.ctx.sessionContext ? this.ctx.sessionContext(s.id, cwd) : '';
    // Where other sessions' finished turns wait for this one's next message (main.js, sharedLog.js).
    const sharedFile = this.ctx.sharedPendingFile ? this.ctx.sharedPendingFile(s.id) : '';
    const env = cleanEnv(process.env);
    Object.assign(env, {
      PATH,
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      LANG: env.LANG || 'en_US.UTF-8',
      ORKESTRA_SESSION: s.id,
      ORKESTRA_INBOX: hookPath(inboxDir),
      ORKESTRA_CONTEXT: hookPath(contextFile),
      ORKESTRA_SHARED: hookPath(sharedFile),
      // Python in UTF-8 mode for the scripts Claude runs (the vault's ones print Turkish): python.js.
      PYTHONUTF8: '1',
    });

    let p;
    try {
      const command = spawnCommand(claude, args);
      // node-pty takes a string as the command line as it is (Windows); the cmd.exe line is already quoted.
      p = pty.spawn(command.file, command.verbatim ? command.args.join(' ') : command.args, { name: 'xterm-256color', cols: s.cols || 120, rows: s.rows || 32, cwd, env });
    } catch (e) {
      this.emit('data', s.id, translate('\r\n\x1b[31mclaude başlatılamadı: {message}\x1b[0m\r\n', { message: e.message }));
      this._apply(s, { type: 'exit', code: -1 });
      return;
    }
    s.pty = p;
    s.spawnedAt = Date.now();
    s.bootOut = '';
    this.emit('reset', s.id);
    this._apply(s, { type: 'spawn' });
    p.onData((d) => {
      if (s.tap) s.tap(d);
      if (s.bootOut !== null && s.bootOut.length < 4000) s.bootOut += d;
      this.emit('data', s.id, d);
    });
    p.onExit(({ exitCode }) => {
      if (s.pty !== p) return;
      s.pty = null;
      s.remote = null;
      if (this.quitting) return;
      if (s.respawn) {
        const m = s.respawn;
        s.respawn = null;
        this._spawn(s, m);
        return;
      }
      // A session that never had a real message has a record but no conversation, so --resume refuses it.
      // Start it fresh with the same id instead.
      if (mode === 'resume' && Date.now() - s.spawnedAt < 15000 && /No conversation found/i.test(s.bootOut || '')) {
        s.bootOut = null;
        this._spawn(s, 'new');
        return;
      }
      this._saveBeforeEnd(s); // Claude ended on its own (/exit, Ctrl-D, a crash)
      this._apply(s, { type: 'exit', code: exitCode });
    });
    this.refreshGit(s);
  }

  // ---- terminal I/O ------------------------------------------------------

  write(id, data) {
    const s = this.sessions.get(id);
    if (s && s.pty) s.pty.write(data);
  }

  resize(id, cols, rows) {
    const s = this.sessions.get(id);
    if (!s || !cols || !rows) return;
    s.cols = cols;
    s.rows = rows;
    if (s.pty) {
      try {
        s.pty.resize(cols, rows);
      } catch {}
    }
  }

  // Sends one message as if typed and submitted. Sessions waiting on a prompt are skipped so the text can
  // never answer a permission question by accident.
  broadcast(ids, text) {
    const sent = [];
    const skipped = [];
    for (const id of ids) {
      const s = this.sessions.get(id);
      if (!s) continue;
      if (!s.pty || s.state === 'ask' || s.state === 'exited') {
        skipped.push({ id, name: s.name, reason: s.state === 'ask' ? translate('izin bekliyor') : translate('kapalı') });
        continue;
      }
      s.pty.write(`\x1b[200~${text}\x1b[201~`);
      const p = s.pty;
      setTimeout(() => {
        if (s.pty === p) p.write('\r');
      }, 150);
      sent.push({ id, name: s.name });
    }
    return { sent, skipped };
  }

  // ---- state -------------------------------------------------------------

  ui(id, type) {
    const s = this.sessions.get(id);
    if (!s) return;
    if (type === 'escape') this._watchForInterrupt(s);
    else this._apply(s, { type });
  }

  // Esc was pressed while Claude works. It usually stops the turn, but Claude Code sends no hook for that,
  // and Esc may also just close a menu. So look in the conversation record a few times: writing the
  // interrupt there takes Claude Code a moment.
  _watchForInterrupt(s) {
    if (s.state !== 'running') return;
    const pressedAt = Date.now();
    for (const delay of INTERRUPT_CHECKS_MS) setTimeout(() => this._checkInterrupt(s, pressedAt), delay);
  }

  _checkInterrupt(s, pressedAt) {
    if (s.state !== 'running' || !s.transcriptPath) return;
    // A second of slack: the key reaches Claude Code through the pty and this message through IPC side by side.
    if (interruptedSince(s.transcriptPath, pressedAt - 1000)) this._apply(s, { type: 'interrupt' });
  }

  _apply(s, ev) {
    const before = s.state;
    const change = transition(s, ev);
    if (change) Object.assign(s, change);
    // The tool that asked for permission is no longer waiting once the prompt is left or the turn moves on.
    // (PermissionRequest arrives seconds before the orange notification; a click in between must keep it.)
    if (change && s.state !== 'ask' && (before === 'ask' || ['prompt', 'stop', 'exit', 'spawn'].includes(ev.type))) s.pending = null;
    // A question the card did not answer (the pane was typed into, the turn stopped): the waiting hook is let go,
    // so it never holds Claude past the moment.
    if (s.question && s.state !== 'ask') this._releaseQuestion(s, '');
    if (change && s.state !== before && isWaiting(s.state)) this.emit('waiting', s);
    if (ev.type === 'stop') this.refreshGit(s);
    this._changed();
  }

  // ---- second brain: when a session's conversation is worth a background save (main.js decides)

  // Typed messages since this session's conversation was last saved, and when the first of them came.
  // The newest prompts first, so the queue window can list them and jump to each in the terminal.
  _rememberPrompt(s, text) {
    if (typeof text !== 'string' || !text.trim()) return;
    const prompt = { text: text.trim(), at: Date.now() };
    s.recentPrompts = [prompt, ...(s.recentPrompts || [])].slice(0, RECENT_PROMPTS);
  }

  _countBrainWork(s) {
    if (!s.brainWork) s.brainWork = { prompts: 0, since: Date.now() };
    s.brainWork.prompts += 1;
  }

  // The conversation record the session writes to. Leaving one (/clear, resuming another) saves what it had.
  _followTranscript(s, file) {
    if (file === s.transcriptPath) return;
    const left = s.transcriptPath;
    s.transcriptPath = file;
    if (left && s.brainWork) this.emit('brainSave', s, 'leave', left);
    else if (left) this.emit('brainUpToDate', s); // saved already, nothing new since: the window still says so
    s.brainWork = null; // the new conversation's own work is counted from here
  }

  // A conversation that ends (its session closed, or Claude exited) saves the work it has not saved yet, so that
  // work does not wait for the app to quit. Quitting saves every conversation itself, so it is left out here.
  _saveBeforeEnd(s) {
    if (this.quitting || !s.transcriptPath || !s.brainWork) return;
    this.emit('brainSave', s, 'end', s.transcriptPath);
    s.brainWork = null;
  }

  // One event from the hook inbox.
  handleEvent({ session, kind, data, stamp }) {
    const s = this.sessions.get(session);
    if (!s) return;
    if (kind !== 'status') this.emit('hookTrace', s, kind, data); // kept for a while to find why a finished session can look busy
    if (kind !== 'status') s.slashAt = 0; // a hook arrived: the slash command we typed is being handled
    if (data && data.session_id && data.session_id !== s.claudeId) s.claudeId = data.session_id;
    if (kind === 'status') {
      this._status(s, data || {});
      return;
    }
    if (data && data.cwd && kind === 'start') this._setLiveCwd(s, data.cwd);
    if (data && data.transcript_path) this._followTranscript(s, data.transcript_path);
    switch (kind) {
      case 'prompt':
        s.usedAt = Date.now();
        if (!handedInByClaude(data && data.prompt)) {
          this._rememberPrompt(s, data && data.prompt);
          this._countBrainWork(s);
        }
        this.emit('promptSent', s); // hook.sh has just handed over what other sessions finished
        this._apply(s, { type: kind });
        break;
      case 'posttool':
        this._apply(s, { type: kind });
        break;
      case 'start':
        // /clear and /restart end with this (source: clear or resume) and no Stop: a new conversation, the
        // session is free again. A start from compacting (source: compact) happens inside a running turn.
        if (data && FRESH_CONVERSATION.has(data.source)) this._apply(s, { type: 'fresh' });
        else this._changed();
        break;
      case 'stop':
        if (data && typeof data.last_assistant_message === 'string') {
          s.lastMsg = cleanMessage(data.last_assistant_message);
          s.lastLead = leadSentence(data.last_assistant_message); // the phone notification's text
          s.lastAt = Date.now();
          this._checkLimit(s, data.last_assistant_message);
        }
        this._apply(s, { type: 'stop', tasks: data && data.background_tasks });
        if (s.landing && s.landing.sent) this._finishLanding(s);
        this.emit('brainSave', s, 'done', s.transcriptPath);
        this.emit('turnDone', s, data && data.last_assistant_message);
        break;
      case 'stopfail': {
        // The turn ended on an API error (usage limit, network...). Claude is not working any more.
        const text = JSON.stringify(data || {});
        const msg = (data && (data.last_assistant_message || data.error_message || data.message)) || '';
        if (msg) {
          s.lastMsg = cleanMessage(String(msg));
          s.lastLead = leadSentence(String(msg));
          s.lastAt = Date.now();
        }
        this._checkLimit(s, text);
        this._apply(s, { type: 'stop' });
        if (s.landing && s.landing.sent) this._landingBlocked(s, translate('Ajanın turu bir hatayla bitti.'));
        break;
      }
      case 'precompact':
        s.compacting = true;
        this.emit('brainSave', s, 'compact', s.transcriptPath);
        if (data && data.trigger === 'manual') this._apply(s, { type: 'prompt' });
        else this._changed();
        break;
      case 'postcompact':
        s.compacting = false;
        // A manual /compact is a job of its own: done. An automatic one happens inside a running turn.
        if (data && data.trigger === 'manual') this._apply(s, { type: 'stop' });
        else this._changed();
        break;
      case 'permreq':
        s.pending = summarizeTool(data && data.tool_name, data && data.tool_input, os.homedir());
        this._changed();
        break;
      case 'notify': {
        const kind = data && data.notification_type === 'elicitation_dialog' ? 'question' : 'permission';
        const pending = s.pending;
        this._apply(s, { type: 'notify', message: data && data.message, askKind: kind });
        if (kind === 'permission') s.pending = pending;
        break;
      }
      case 'askq': {
        const pending = summarizeTool('AskUserQuestion', data && data.tool_input);
        // The hook waits on `stamp` for the answer from Podium's card (questions.js).
        const input = (data && data.tool_input) || {};
        if (stamp) s.question = { stamp, input, questions: questionsForScreen(input) };
        this._apply(s, { type: 'askq', message: translate('Claude bir soru soruyor') });
        s.pending = pending;
        break;
      }
      default:
        this._changed();
    }
  }

  _status(s, d) {
    const cw = d.context_window || {};
    s.status = {
      model: d.model && d.model.display_name,
      effort: d.effort && d.effort.level,
      ctx: typeof cw.used_percentage === 'number' ? Math.floor(cw.used_percentage) : null,
      cost: d.cost && typeof d.cost.total_cost_usd === 'number' ? d.cost.total_cost_usd : null,
      cache: d.prompt_cache
        ? {
            seen: !!d.prompt_cache.caching_observed,
            warm: typeof d.prompt_cache.warm === 'boolean' ? d.prompt_cache.warm : null,
            expiresAt: typeof d.prompt_cache.expires_at === 'number' ? d.prompt_cache.expires_at : null,
          }
        : null,
      dir: (d.workspace && d.workspace.current_dir) || d.cwd || null,
      projectDir: (d.workspace && d.workspace.project_dir) || null,
    };
    if (d.rate_limits && (d.rate_limits.five_hour || d.rate_limits.seven_day)) {
      this.limits = mergeLimits(this.limits, d.rate_limits, s.id);
    }
    this._changed();
  }

  // The folder claude actually started in (differs from cwd for a new worktree). Later starts use it.
  _setLiveCwd(s, dir) {
    if (!dir || dir === s.liveCwd || dir === s.cwd) return;
    s.liveCwd = dir;
    this.refreshGit(s);
  }

  async refreshGit(s) {
    const dir = this.dirOf(s);
    const g = await gitInfo(dir);
    const prev = JSON.stringify(s.git);
    s.git = g;
    if (JSON.stringify(g) !== prev) this._changed();
  }

  refreshAllGit() {
    for (const s of this.sessions.values()) if (s.pty) this.refreshGit(s);
  }

  // ---- worktrees: shared files, "ana dala al", removal ------------------------------------------

  // Reads the repository of every running session (each folder at most every 30 s unless `force`) and
  // sets s.wt for sessions in a worktree, s.worktreeCount for sessions in a repository's main folder.
  async refreshWorktrees({ force = false } = {}) {
    const running = this.list().filter((s) => s.pty || force);
    for (const s of running) {
      const info = await this._repoInfoFor(this.dirOf(s), force);
      this._applyRepoInfo(s, info);
    }
  }

  async _repoInfoFor(dir, force) {
    const cached = this.repoCache.get(dir);
    if (cached && !force && Date.now() - cached.at < 30000) return cached.info;
    const info = await worktrees.repoInfo(dir);
    this.repoCache.set(dir, { info, at: Date.now() });
    return info;
  }

  _applyRepoInfo(s, info) {
    const before = JSON.stringify([s.wt, s.worktreeCount]);
    s.wt = null;
    s.worktreeCount = 0;
    if (info) {
      const folder = realFolder(this.dirOf(s));
      const own = info.worktrees.find((wt) => wt.path === folder);
      if (own) s.wt = worktreeView(info, own);
      else if (folder === info.mainFolder) s.worktreeCount = info.worktrees.length;
    }
    if (JSON.stringify([s.wt, s.worktreeCount]) !== before) this._changed();
  }

  // The worktree at `worktreePath`, with its repository, from what was last read.
  findWorktree(worktreePath) {
    for (const { info } of this.repoCache.values()) {
      const wt = info && info.worktrees.find((item) => item.path === worktreePath);
      if (wt) return { info, wt };
    }
    return null;
  }

  // Step 1 of "ana dala al": ask the worktree's agent to merge the main branch in and fix conflicts.
  async land(id) {
    const s = this.sessions.get(id);
    if (!s) return { ok: false, reason: translate('Oturum bulunamadı.') };
    if (!s.wt) return { ok: false, reason: translate('Bu oturum bir worktree\'de değil.') };
    if (!s.wt.mainBranch) return { ok: false, reason: translate('Ana klasör bir dalda değil (detached HEAD); ana dal belirlenemedi.') };
    if (!s.pty) this.restart(id);
    const itemId = this.enqueue(id, worktrees.LAND_PROMPT(s.wt.mainBranch), { front: true });
    s.landing = { phase: 'agent', itemId, sent: false };
    if (!s.queuePaused) this.sendQueued(id, { force: true }); // sends now if the session is free
    this._changed();
    return { ok: true };
  }

  // "Ana dala al" for a worktree that has no session here: open one in its folder first.
  async landPath(worktreePath) {
    const found = this.findWorktree(worktreePath);
    if (!found) return { ok: false, reason: translate('Worktree bulunamadı.') };
    const name = `${path.basename(found.info.mainFolder)} ⎇ ${found.wt.branch || path.basename(worktreePath)}`;
    const id = this.create({ cwd: worktreePath, name });
    await this.refreshWorktrees({ force: true });
    const result = await this.land(id);
    return { ...result, id };
  }

  // Step 2, after the agent's turn: check, then fast-forward the main branch. One landing per repository at a time.
  _finishLanding(s) {
    s.landing.sent = false;
    const wt = s.wt;
    if (!wt) return this._landingBlocked(s, translate('Worktree bilgisi okunamadı.'));
    const previous = this.landingChains.get(wt.mainFolder) || Promise.resolve();
    const next = previous.then(() => this._landNow(s, wt));
    this.landingChains.set(wt.mainFolder, next);
    return next;
  }

  async _landNow(s, wt) {
    const facts = await worktrees.landingFacts(wt.path, wt.mainFolder, wt.mainBranch, wt.branch);
    const check = worktrees.landingCheck(facts);
    if (!check.ok) return this._landingBlocked(s, check.reason);
    const result = await worktrees.fastForward(wt.mainFolder, wt.branch);
    if (!result.ok) return this._landingBlocked(s, result.error);
    s.landing = null;
    this.emit('notice', translate('✓ {name} ana dala alındı ({commits} commit)', { name: s.name, commits: result.commits }));
    await this.refreshWorktrees({ force: true });
    this._changed();
  }

  _landingBlocked(s, reason) {
    s.landing = { phase: 'blocked', reason };
    this.emit('notice', `⚠ ${s.name}: ${reason}`);
    this._changed();
  }

  // Removes a worktree folder and branch; its sessions close only once git has removed it.
  async discardWorktree(worktreePath, { force = false } = {}) {
    const found = this.findWorktree(worktreePath);
    if (!found) return { ok: false, error: translate('Worktree bulunamadı.') };
    const result = await worktrees.removeWorktree(found.info.mainFolder, worktreePath, found.wt.branch, { force });
    if (!result.ok) return result;
    for (const s of this.list()) if (realFolder(this.dirOf(s)) === worktreePath) this.remove(s.id);
    await this.refreshWorktrees({ force: true });
    return { ok: true };
  }

  _changed() {
    if (this._pending) return;
    this._pending = setTimeout(() => {
      this._pending = null;
      this.emit('change');
    }, 60);
  }

  // A project folder moved: sessions that are not running start in the new place next time.
  // Running sessions keep their process; they pick up the new folder when restarted.
  relocate(oldDir, newDir) {
    for (const s of this.sessions.values()) {
      if (s.cwd !== oldDir) continue;
      s.pendingCwd = newDir;
      if (!s.pty) {
        s.cwd = newDir;
        s.liveCwd = null;
        s.pendingCwd = null;
      }
    }
    this._changed();
  }

  // ---- model and effort --------------------------------------------------

  // Restarts the conversation with a new model and/or effort; the conversation itself continues (--resume).
  setModel(id, { model, effort }) {
    const s = this.sessions.get(id);
    if (!s) return { ok: false, reason: translate('Oturum bulunamadı.') };
    if (s.state === 'running' || s.state === 'ask') return { ok: false, reason: translate('Claude çalışırken değiştirilemez, bitmesini bekle.') };
    s.model = model || null;
    s.effort = effort || null;
    const mode = transcriptExists(s.claudeId) ? 'resume' : 'new';
    if (s.pty) {
      s.respawn = mode;
      try {
        s.pty.kill();
      } catch {}
    } else {
      this._spawn(s, mode);
    }
    this._changed();
    return { ok: true };
  }

  // ---- Remote Control ----------------------------------------------------

  // Claude Code writes ~/.claude/sessions/<pid>.json; bridgeSessionId is set while Remote Control is connected.
  readRemote(s) {
    if (!s.pty) return null;
    try {
      const f = path.join(os.homedir(), '.claude', 'sessions', `${s.pty.pid}.json`);
      return JSON.parse(fs.readFileSync(f, 'utf8')).bridgeSessionId || null;
    } catch {
      return null;
    }
  }

  refreshRemote() {
    const now = Date.now();
    for (const s of this.sessions.values()) {
      if (s.slashAt && now - s.slashAt > 8000) {
        s.slashAt = 0;
        this._apply(s, { type: 'settle' });
      }
    }
    let changed = false;
    for (const s of this.sessions.values()) {
      const r = this.readRemote(s);
      if (r !== s.remote) {
        s.remote = r;
        changed = true;
      }
    }
    if (changed) this._changed();
  }

  async _waitFor(fn, ms) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (fn()) return true;
      await new Promise((r) => setTimeout(r, 200));
    }
    return fn();
  }

  // Turns Remote Control on or off in a running session by typing Claude Code's own /remote-control command.
  // Off: the command opens a menu (Disconnect this session / Show QR code / Continue, cursor on Continue).
  async toggleRemote(id, on) {
    const s = this.sessions.get(id);
    if (!s || !s.pty) return { ok: false, reason: translate('Oturum kapalı.') };
    if (s.rcBusy) return { ok: false, reason: translate('Zaten değiştiriliyor.') };
    if (s.state === 'running' || s.state === 'ask') return { ok: false, reason: translate('Claude çalışırken değiştirilemez, bitmesini bekle.') };
    s.remote = this.readRemote(s);
    if (!!s.remote === on) return { ok: true };
    s.rcBusy = true;
    this._changed();
    const p = s.pty;
    let out = '';
    s.tap = (d) => (out += d.replace(/\x1b\[[0-9;?<>=]*[ -/]*[@-~]/g, ' '));
    try {
      p.write('/remote-control');
      await new Promise((r) => setTimeout(r, 300));
      p.write('\r');
      if (on) {
        await this._waitFor(() => !!this.readRemote(s), 15000);
      } else {
        const menu = await this._waitFor(() => /Disconnect\s*this\s*session/.test(out), 5000);
        if (!menu) return { ok: false, reason: translate('Remote Control menüsü açılmadı.') };
        p.write('\x1b[A');
        await new Promise((r) => setTimeout(r, 150));
        p.write('\x1b[A');
        await new Promise((r) => setTimeout(r, 150));
        p.write('\r');
        await this._waitFor(() => !this.readRemote(s), 6000);
      }
      s.remote = this.readRemote(s);
      const ok = !!s.remote === on;
      return ok ? { ok: true } : { ok: false, reason: on ? translate('Remote Control açılamadı (claude.ai girişi gerekli olabilir).') : translate('Remote Control kapatılamadı.') };
    } finally {
      s.tap = null;
      s.rcBusy = false;
      this._changed();
    }
  }

  // ---- list --------------------------------------------------------------

  list() {
    return this.order.map((id) => this.sessions.get(id)).filter(Boolean);
  }

  move(id, toIndex) {
    const i = this.order.indexOf(id);
    if (i < 0) return;
    this.order.splice(i, 1);
    this.order.splice(Math.max(0, Math.min(toIndex, this.order.length)), 0, id);
    this._changed();
  }

  remove(id) {
    const s = this.sessions.get(id);
    if (!s) return;
    this._saveBeforeEnd(s);
    if (s.pty) {
      const p = s.pty;
      s.pty = null;
      try {
        p.kill();
      } catch {}
    }
    this.sessions.delete(id);
    this.order = this.order.filter((x) => x !== id);
    this._changed();
  }

  busy() {
    return this.list().filter((s) => s.pty && (s.state === 'running' || s.state === 'ask'));
  }

  killAll() {
    this.quitting = true;
    clearInterval(this.gitTimer);
    clearInterval(this.remoteTimer);
    for (const s of this.sessions.values()) {
      if (s.pty) {
        try {
          s.pty.kill();
        } catch {}
      }
    }
  }

  snapshot() {
    const sessions = this.list().map((s) => ({
      id: s.id,
      name: s.name,
      cwd: s.cwd,
      liveCwd: s.liveCwd,
      worktree: s.worktree,
      state: s.state,
      since: s.since,
      askMsg: s.askMsg,
      askKind: s.askKind || null,
      pending: s.pending || null,
      question: s.question ? s.question.questions : null, // Claude's question, for the card that answers it
      lastMsg: s.lastMsg || null,
      lastAt: s.lastAt || null,
      usedAt: s.usedAt || null,
      queue: s.queue,
      queuePaused: s.queuePaused,
      recentPrompts: s.recentPrompts || [],
      limitHit: s.limitHit,
      compacting: !!s.compacting,
      wt: s.wt || null,
      worktreeCount: s.worktreeCount || 0,
      landing: s.landing ? { phase: s.landing.phase, reason: s.landing.reason || null } : null,
      bg: s.bg || null,
      exitCode: s.exitCode,
      status: s.status,
      git: s.git,
      alive: !!s.pty,
      remote: s.remote,
      rcBusy: s.rcBusy,
      model: s.model,
      effort: s.effort,
      temporary: s.temporary,
      unpluggedDisk: unpluggedDisk(s.cwd), // name of the external disk the folder is on, while it is not plugged in
    }));
    return { sessions, limits: this.limits };
  }

  // What the workspace file keeps. Temporary sessions are not kept: they end with the app.
  saved() {
    const kept = this.list().filter((s) => !s.temporary);
    return kept.map((s) => ({
      id: s.id,
      claudeId: s.claudeId,
      cwd: s.cwd,
      liveCwd: s.liveCwd,
      worktree: s.worktree,
      name: s.name,
      model: s.model,
      effort: s.effort,
      lastMsg: s.lastMsg || null,
      lastAt: s.lastAt || null,
      usedAt: s.usedAt || null,
      queue: s.queue,
      queuePaused: s.queuePaused,
      alive: !!s.pty || s.state !== 'exited' || !!s.waitingForDisk,
    }));
  }
}

// A folder as git reports it (symlinks resolved, e.g. /tmp -> /private/tmp on macOS).
function realFolder(dir) {
  try {
    return fs.realpathSync(dir);
  } catch {
    return dir;
  }
}

// What a session in a worktree shows: its branch against the main branch and the files it shares.
function worktreeView(info, own) {
  const shared = worktrees.sharedByWorktree(info);
  return {
    path: own.path,
    branch: own.branch,
    mainBranch: info.mainBranch,
    mainFolder: info.mainFolder,
    ahead: own.ahead,
    behind: own.behind,
    changed: own.files.length,
    shared: shared[own.path],
  };
}

module.exports = { SessionManager, cleanEnv, orderQueue };
