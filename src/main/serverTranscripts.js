'use strict';
// Brings the conversation records of an Orkestra server (a VPS, src/server) to this Mac, so the second-brain notes
// ("🧠 Günü kaydet", brainExport.js) cover the work done there too. The vault stays on the Mac only. The records
// are copied into <data>/server-transcripts/<folder>/<id>.jsonl, the same layout as ~/.claude/projects, and grow
// by only the bytes the Mac lacks. The server's address and its phone token are in <data>/server.json:
// { "url": "https://<server>.ts.net", "token": "…" }, readable by the user only. No Electron in here.
const fs = require('fs');
const path = require('path');

const CALL_TIMEOUT_MS = 20 * 1000;

// { url, token } from <data>/server.json, or null when there is no server.
function readServerSettings(dataDir) {
  try {
    const settings = JSON.parse(fs.readFileSync(path.join(dataDir, 'server.json'), 'utf8'));
    if (typeof settings.url !== 'string' || typeof settings.token !== 'string') return null;
    return { url: settings.url.replace(/\/+$/, ''), token: settings.token };
  } catch {
    return null;
  }
}

// One of the server's phone calls (phoneServer.js: POST /call/<name>, the arguments as a JSON list).
async function serverCall(settings, name, args) {
  const response = await fetch(`${settings.url}/call/${name}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${settings.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
  const body = await response.json();
  if (body.error) throw new Error(body.error);
  return body.result;
}

// The local copy of '<folder>/<id>.jsonl', or null for a name that would leave the copies' folder.
function localCopy(folder, file) {
  const parts = String(file).split('/');
  if (parts.length !== 2 || parts.some((part) => !part || part === '.' || part === '..')) return null;
  return path.join(folder, parts[0], parts[1]);
}

// Copies what is new on the server. Resolves with { changed: [local paths that grew] } or { changed, error }.
async function syncServerTranscripts(settings, folder) {
  const changed = [];
  try {
    const list = await serverCall(settings, 'transcripts', []);
    for (const record of list) {
      const copy = localCopy(folder, record.file);
      if (copy && (await bringUpToDate(settings, record, copy))) changed.push(copy);
    }
    return { changed };
  } catch (error) {
    return { changed, error: error.message };
  }
}

// Appends the bytes the copy lacks; a record that got shorter on the server is copied again whole.
async function bringUpToDate(settings, record, copy) {
  let have = fs.existsSync(copy) ? fs.statSync(copy).size : 0;
  if (have === record.size) return false;
  fs.mkdirSync(path.dirname(copy), { recursive: true });
  if (have > record.size) {
    fs.writeFileSync(copy, '');
    have = 0;
  }
  while (have < record.size) {
    const part = await serverCall(settings, 'transcriptPart', [record.file, have]);
    if (part.error) throw new Error(part.error);
    const bytes = Buffer.from(part.data, 'base64');
    if (!bytes.length) break;
    fs.appendFileSync(copy, bytes, { mode: 0o600 });
    have += bytes.length;
  }
  return true;
}

module.exports = { readServerSettings, syncServerTranscripts, localCopy };
