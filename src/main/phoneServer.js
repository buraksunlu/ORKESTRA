'use strict';
// The phone's door into Orkestra: a small web server that serves the phone app and lets it call the same
// functions as the window. It has no Electron in it, so the same file can run on its own on a server later.
//
// Routes:
//   GET  /pair?token=…   checks the pairing token from the QR code and keeps it in a cookie
//   GET  /events         a Server-Sent Events stream: the session list now and after every change
//   POST /call/<name>    runs one allowed call with a JSON array of arguments, answers { result } or { error }
//   GET  anything else   the phone app's own files (public: they are the open source code, no data in them)
//
// It listens on 127.0.0.1 only. Tailscale serve carries it to the phone over HTTPS inside the user's own private
// network, so no port is opened to the internet.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const COOKIE_NAME = 'orkestra_phone';
const COOKIE_MAX_AGE_SECONDS = 365 * 24 * 3600;
const MAX_BODY_BYTES = 25 * 1024 * 1024; // room for a voice message of a few minutes
const KEEP_ALIVE_MS = 25000; // proxies close a stream that stays silent for long
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

// ---------------------------------------------------------------- token

// The pairing token, made once and kept in `file` (readable by the user only). Whoever holds it can drive every
// session, so it never leaves the Mac except inside the QR code shown in Settings.
function loadOrCreateToken(file) {
  try {
    const saved = fs.readFileSync(file, 'utf8').trim();
    if (saved.length >= 32) return saved;
  } catch {}
  const token = crypto.randomBytes(32).toString('base64url');
  fs.writeFileSync(file, token, { mode: 0o600 });
  return token;
}

// Compares in constant time, so the answer's timing tells nothing about how much of a guess was right.
function sameToken(given, token) {
  if (typeof given !== 'string') return false;
  const givenBytes = Buffer.from(given);
  const tokenBytes = Buffer.from(token);
  if (givenBytes.length !== tokenBytes.length) return false;
  return crypto.timingSafeEqual(givenBytes, tokenBytes);
}

function cookieValue(request, name) {
  const header = request.headers.cookie || '';
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return null;
}

// The phone sends the token in its cookie; a script or a test may send it as a bearer header instead.
function isAuthorized(request, token) {
  const header = request.headers.authorization || '';
  if (header.startsWith('Bearer ')) return sameToken(header.slice(7), token);
  return sameToken(cookieValue(request, COOKIE_NAME), token);
}

// A page on another site must not be able to make the phone's browser post calls with its cookie. Browsers
// send Origin with every POST; it has to name this same host.
function isSameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true; // not a browser (curl, a test)
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- answers

function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': CONTENT_TYPES['.json'], 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

function sendText(response, status, text) {
  response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  response.end(text);
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('body too large'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });
}

// ---------------------------------------------------------------- server

// calls: the functions the window uses (main.js), allowedCalls: the names the phone may run, staticFolders:
// URL prefix → folder of files to serve, snapshot: () => the session list sent on every new stream.
function createPhoneServer({ token, calls, allowedCalls, staticFolders, snapshot }) {
  const streams = new Set();
  // The streams of an Orkestra server following this Mac (server/macLink.js): it sends the phone this Mac's notices.
  const followers = new Set();
  // The address each following server gave (X-Orkestra-Server), so the phone app here can point to it.
  const serverUrls = new Map();
  const server = http.createServer((request, response) => {
    route(request, response).catch((error) => sendJson(response, 500, { error: error.message }));
  });

  async function route(request, response) {
    const url = new URL(request.url, 'http://phone.invalid'); // the host part is not used
    if (url.pathname === '/pair') return pair(url, response);
    if (url.pathname === '/events' || url.pathname.startsWith('/call/')) {
      if (!isAuthorized(request, token)) return sendJson(response, 401, { error: 'not paired' });
    }
    if (url.pathname === '/events') return openStream(request, response);
    if (url.pathname.startsWith('/call/')) return runCall(request, response, decodeURIComponent(url.pathname.slice(6)));
    if (request.method !== 'GET') return sendText(response, 405, 'method not allowed');
    return serveFile(url.pathname, response);
  }

  function pair(url, response) {
    if (!sameToken(url.searchParams.get('token'), token)) return sendText(response, 401, 'wrong pairing code');
    // No `Secure` flag: the phone reaches us over Tailscale's HTTPS, and a local test runs on plain http.
    const cookie = `${COOKIE_NAME}=${token}; Path=/; Max-Age=${COOKIE_MAX_AGE_SECONDS}; HttpOnly; SameSite=Strict`;
    response.writeHead(302, { 'Set-Cookie': cookie, Location: '/' }); // the token leaves the address bar
    response.end();
  }

  function openStream(request, response) {
    response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    writeEvent(response, 'state', snapshot());
    const keepAlive = setInterval(() => response.write(': keep-alive\n\n'), KEEP_ALIVE_MS);
    streams.add(response);
    if (request.headers['x-orkestra-follower'] === 'server') followers.add(response);
    const serverUrl = String(request.headers['x-orkestra-server'] || '');
    if (/^https:\/\/[a-z0-9.-]+$/i.test(serverUrl)) serverUrls.set(response, serverUrl); // a plain address, never a script
    request.on('close', () => {
      clearInterval(keepAlive);
      streams.delete(response);
      followers.delete(response);
      serverUrls.delete(response);
    });
  }

  async function runCall(request, response, name) {
    if (request.method !== 'POST') return sendText(response, 405, 'method not allowed');
    if (!isSameOrigin(request)) return sendJson(response, 403, { error: 'other origin' });
    if (!allowedCalls.has(name) || !calls[name]) return sendJson(response, 404, { error: `unknown call ${name}` });
    const body = await readBody(request);
    const args = body.length ? JSON.parse(body.toString('utf8')) : [];
    if (!Array.isArray(args)) return sendJson(response, 400, { error: 'arguments must be a list' });
    const result = await calls[name](...args);
    return sendJson(response, 200, { result: result === undefined ? null : result });
  }

  function serveFile(pathname, response) {
    const file = staticFile(staticFolders, pathname === '/' ? '/index.html' : pathname);
    if (!file) return sendText(response, 404, 'not found');
    const type = CONTENT_TYPES[path.extname(file)] || 'application/octet-stream';
    response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(response);
  }

  return {
    listen(port) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () => resolve(server.address().port));
      });
    },
    close() {
      for (const stream of streams) stream.end();
      streams.clear();
      return new Promise((resolve) => server.close(() => resolve()));
    },
    // Sends one event to every open stream (main.js calls it with 'state' after each change).
    broadcast(channel, data) {
      for (const stream of streams) writeEvent(stream, channel, data);
    },
    // The address of an Orkestra server following this Mac, or null.
    serverUrl() {
      const urls = [...serverUrls.values()];
      return urls.length ? urls[urls.length - 1] : null;
    },
    // Sends one event to the following servers only; false when none listens, so the caller does it itself.
    tellFollowers(channel, data) {
      for (const stream of followers) writeEvent(stream, channel, data);
      return followers.size > 0;
    },
  };
}

function writeEvent(response, channel, data) {
  response.write(`event: ${channel}\ndata: ${JSON.stringify(data)}\n\n`);
}

// The file a URL path names inside one of the static folders, or null. A path that climbs out of its folder
// (/shared/../../secret) or names a folder is refused.
function staticFile(staticFolders, pathname) {
  for (const [prefix, folder] of Object.entries(staticFolders)) {
    if (!pathname.startsWith(prefix)) continue;
    const file = path.resolve(folder, '.' + path.posix.normalize('/' + pathname.slice(prefix.length)));
    if (!file.startsWith(path.resolve(folder) + path.sep)) continue; // a second lock behind normalize
    try {
      if (fs.statSync(file).isFile()) return file;
    } catch {}
  }
  return null;
}

module.exports = { createPhoneServer, loadOrCreateToken, COOKIE_NAME };
