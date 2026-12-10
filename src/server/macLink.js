'use strict';
// The server's link to the Mac's Podium, so one phone app shows both. The server follows the Mac's session list
// (the /events stream of the Mac's phone server, over Tailscale) and passes on the phone's calls for the Mac's
// sessions. The Mac's address and its phone token are in <data>/mac.json: { "url": "https://<mac>.ts.net",
// "token": "…" }, readable by the user only. While the Mac is closed or asleep the link says so and tries again
// every few seconds; its sessions stay in the list as last seen, marked offline. While the server has phones to
// notify, the Mac sends its phone notifications here instead of to the phone itself (phoneServer.js tellFollowers),
// so they come once, from the app the phone opens. Plain Node.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { translate } = require('../shared/i18n');

const ID_PREFIX = 'mac:'; // the Mac's sessions in the shared list: 'mac:<the Mac's own id>'
const RETRY_MS = 5000;
// The Mac writes to the stream at least every 25 s (phoneServer.js KEEP_ALIVE_MS). A Mac that went to sleep may
// leave the stream open without a word, so a longer silence counts as gone.
const SILENT_LIMIT_MS = 60 * 1000;
const CALL_TIMEOUT_MS = 30 * 1000;
// How long a new session on the Mac may take to show in its list before its chat is opened anyway.
const NEW_SESSION_WAIT_MS = 10 * 1000;
// The phone's calls whose first argument is a session id: those for a Mac session go to the Mac.
const SESSION_CALLS = ['chat', 'setModel', 'sendOrQueue', 'answerPermission', 'answerClaudeQuestion', 'enqueue', 'configureQueued', 'moveQueuedTo', 'dequeue', 'editQueued', 'pauseQueue', 'sendQueued', 'forkQueued', 'forkPrompt'];
// The calls among them that open a new session on the Mac: the phone gets its id in this server's naming, once
// the shared list holds it (so the chat it opens is not closed as unknown).
const NEW_SESSION_CALLS = ['forkQueued', 'forkPrompt'];

// { url, token } from <data>/mac.json, or null when the server has no Mac to follow.
function readMacSettings(dataDir) {
  try {
    const settings = JSON.parse(fs.readFileSync(path.join(dataDir, 'mac.json'), 'utf8'));
    if (typeof settings.url !== 'string' || typeof settings.token !== 'string') return null;
    return { url: settings.url.replace(/\/+$/, ''), token: settings.token };
  } catch {
    return null;
  }
}

function isMacId(id) {
  return typeof id === 'string' && id.startsWith(ID_PREFIX);
}

// One "event: …\ndata: …" block of a Server-Sent Events stream → { name, data }, or null for a keep-alive.
function parseEvent(block) {
  let name = 'message';
  const data = [];
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) name = line.slice(6).trim();
    if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }
  if (!data.length) return null;
  return { name, data: data.join('\n') };
}

// Follows the Mac until stop(). onChange() runs after every new list and every change of connection; onNotice(notice)
// for each of the Mac's phone notifications, { message, options } as phonePush.send takes them. canNotify() says
// whether the server has phones to send them to; without, the Mac keeps sending its own.
function createMacLink(settings, onChange, onNotice = () => {}, canNotify = () => true) {
  const link = { connected: false, since: Date.now(), sessions: [], limits: null, projectsFolder: null };
  let stopped = false;
  let reopening = false;
  let controller = null;

  function setConnected(connected) {
    if (link.connected === connected) return;
    link.connected = connected;
    link.since = Date.now();
    onChange();
  }

  function takeState(text) {
    const snapshot = JSON.parse(text);
    link.sessions = snapshot.sessions || [];
    link.limits = snapshot.limits || null;
    link.projectsFolder = snapshot.projectsFolder || null;
    link.prefs = snapshot.prefs || null;
    link.connected = true;
    onChange();
  }

  async function readStream() {
    controller = new AbortController();
    const headers = { Authorization: `Bearer ${settings.token}` };
    if (canNotify()) headers['X-Orkestra-Follower'] = 'server';
    if (settings.serverUrl) headers['X-Orkestra-Server'] = settings.serverUrl; // the Mac's own phone app points here
    const response = await fetch(`${settings.url}/events`, { headers, signal: controller.signal });
    if (!response.ok) throw new Error(`the Mac answered ${response.status}`);
    const decoder = new TextDecoder();
    let buffer = '';
    let heardAt = Date.now();
    const watchdog = setInterval(() => {
      if (Date.now() - heardAt > SILENT_LIMIT_MS) controller.abort();
    }, SILENT_LIMIT_MS / 4);
    try {
      for await (const chunk of response.body) {
        heardAt = Date.now();
        buffer += decoder.decode(chunk, { stream: true });
        buffer = takeEvents(buffer);
      }
    } finally {
      clearInterval(watchdog);
    }
  }

  // Handles each whole event in `buffer` and gives back what is left of it, an event not yet complete.
  function takeEvents(buffer) {
    let end = buffer.indexOf('\n\n');
    while (end !== -1) {
      const event = parseEvent(buffer.slice(0, end));
      if (event && event.name === 'state') takeState(event.data);
      if (event && event.name === 'notice') onNotice(sharedNotice(JSON.parse(event.data)));
      buffer = buffer.slice(end + 2);
      end = buffer.indexOf('\n\n');
    }
    return buffer;
  }

  async function follow() {
    while (!stopped) {
      reopening = false; // a refresh while waiting to try again needs nothing more: this stream asks anew
      try {
        await readStream();
      } catch {} // closed, asleep or out of reach: the same for the phone
      if (reopening) {
        reopening = false;
        continue;
      }
      setConnected(false);
      if (!stopped) await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }

  // One of the Mac's phone calls; throws, in words for the phone, when the Mac cannot be reached.
  async function call(name, args) {
    if (!link.connected) throw new Error(translate("Mac'e ulaşılamıyor"));
    const response = await fetch(`${settings.url}/call/${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${settings.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
    const body = await response.json();
    if (body.error) throw new Error(body.error);
    return body.result;
  }

  // Resolves once the Mac's list holds the session, or after a while without it.
  async function waitForSession(macId) {
    const startedAt = Date.now();
    while (!link.sessions.some((s) => s.id === macId) && Date.now() - startedAt < NEW_SESSION_WAIT_MS) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  follow();
  return {
    // The Mac's sessions for the shared list: ids made distinct, and marked offline while the Mac is gone.
    sessions: () => link.sessions.map((s) => ({ ...s, id: ID_PREFIX + s.id, place: 'mac', offline: !link.connected })),
    // projectsFolder: where the Mac's Projects page reads, for the phone to say ("~/Projects").
    status: () => ({ connected: link.connected, since: link.since, projectsFolder: link.projectsFolder }),
    limits: () => link.limits,
    // The Mac's settings as last seen, or null: the phone wears the theme picked on the Mac.
    prefs: () => link.prefs || null,
    call,
    waitForSession,
    // The server's phones changed: the stream opens again at once, so the Mac hears whether to send its notices.
    refresh() {
      if (!controller) return;
      reopening = true;
      controller.abort();
    },
    stop() {
      stopped = true;
      if (controller) controller.abort();
    },
  };
}

// One of the Mac's notifications made to fit the shared list: its session's id there, and its chat opened on tap.
function sharedNotice(notice) {
  const message = { ...notice.message };
  if (message.tag) {
    message.tag = ID_PREFIX + message.tag;
    message.url = `/#/s/${encodeURIComponent(message.tag)}`;
  }
  return { message, options: notice.options };
}

// The phone's voice messages: written out on the Mac while it can be reached, as its whisper model is the larger
// one and its chip the quicker; here when it cannot, or does not answer.
function transcribeOnMac(calls, macLink) {
  const own = calls.transcribe;
  return {
    ...calls,
    async transcribe(...args) {
      if (!macLink.status().connected) return own(...args);
      try {
        return await macLink.call('transcribe', args);
      } catch {
        return own(...args);
      }
    },
  };
}

// This server's https address on the tailnet ("https://<name>.<tailnet>.ts.net"), or null without Tailscale.
function ownTailnetUrl() {
  return new Promise((resolve) => {
    execFile('tailscale', ['status', '--json'], { timeout: 5000 }, (error, output) => resolve(error ? null : urlFromStatus(output)));
  });
}

function urlFromStatus(statusText) {
  try {
    const name = JSON.parse(statusText).Self.DNSName;
    if (!name) return null;
    return `https://${name.replace(/\.$/, '')}`; // the name ends with the root's dot
  } catch {
    return null;
  }
}

// The same account's usage limits as the server and the Mac last saw them. Claude Code repeats its last figures in
// every status line, days later too, so a server whose sessions sit idle keeps old ones. Each window (5-hour,
// weekly) is compared on its own, since one side can be in a newer 5-hour window while both share the weekly one.
function newestLimits(first, second) {
  if (!first) return second || null;
  if (!second) return first;
  return { ...first, five_hour: newerWindow(first.five_hour, second.five_hour), seven_day: newerWindow(first.seven_day, second.seven_day) };
}

const SAME_WINDOW_S = 600; // reset times this close are the same window (as in main/limits.js)

// A new window moves its reset time forward, so the later reset is the newer window. In the same window usage only
// grows, so the higher number is the newer one.
function newerWindow(first, second) {
  if (!first) return second || null;
  if (!second) return first;
  const firstReset = first.resets_at || 0;
  const secondReset = second.resets_at || 0;
  if (Math.abs(firstReset - secondReset) > SAME_WINDOW_S) return secondReset > firstReset ? second : first;
  return second.used_percentage > first.used_percentage ? second : first;
}

// The phone's calls with those for a Mac session sent to the Mac, its own id given back to it.
function routeSessionCalls(calls, macLink) {
  const routed = { ...calls };
  for (const name of SESSION_CALLS) {
    const own = calls[name];
    routed[name] = (id, ...rest) => {
      if (!isMacId(id)) return own(id, ...rest);
      const answer = macLink.call(name, [id.slice(ID_PREFIX.length), ...rest]);
      if (NEW_SESSION_CALLS.includes(name)) return withServerId(answer, macLink);
      return answer;
    };
  }
  return routed;
}

// A new Mac session's answer ({ ok, id }) with the id as the phone knows it, once the shared list has it.
async function withServerId(answer, macLink) {
  const result = await answer;
  if (!result || !result.ok) return result;
  await macLink.waitForSession(result.id);
  return { ...result, id: ID_PREFIX + result.id };
}

// The phone's Projects page for the Mac: its ~/Projects, and a new session there. The session's id is given back
// once the shared list has it, so the chat it opens is not closed as unknown.
function macProjectCalls(macLink) {
  return {
    macProjects: () => macLink.call('projects', []),
    async macOpenProject(name) {
      const result = await macLink.call('openProject', [name]);
      if (!result || !result.ok) return result;
      await macLink.waitForSession(result.id);
      return { ...result, id: ID_PREFIX + result.id };
    },
  };
}

module.exports = { readMacSettings, createMacLink, routeSessionCalls, macProjectCalls, transcribeOnMac, ownTailnetUrl, urlFromStatus, newestLimits, parseEvent, isMacId, ID_PREFIX, SESSION_CALLS };
