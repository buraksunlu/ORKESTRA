'use strict';
// The server's conversation records reaching the Mac for second-brain notes: the server side
// (src/server/transcripts.js) behind a small HTTP stand-in for the phone server, and the Mac side
// (src/main/serverTranscripts.js) copying only the bytes it lacks.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { listTranscripts, readTranscriptPart, transcriptPath, PART_BYTES } = require('../src/server/transcripts');
const { syncServerTranscripts, readServerSettings, localCopy } = require('../src/main/serverTranscripts');

// Answers POST /call/transcripts and /call/transcriptPart like the server, for the token 'secret' only.
async function standInServer(root) {
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      if (request.headers.authorization !== 'Bearer secret') return response.end(JSON.stringify({ error: 'not paired' }));
      const args = JSON.parse(body);
      const name = request.url.replace('/call/', '');
      const result = name === 'transcripts' ? listTranscripts(root) : readTranscriptPart(root, args[0], args[1]);
      response.end(JSON.stringify({ result }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}

function scratch() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-records-'));
}

test('only <folder>/<id>.jsonl names are read, on both sides', () => {
  const root = scratch();
  for (const file of ['../x.jsonl', 'a/../../x.jsonl', 'a/b/c.jsonl', 'a/notes.txt', '/etc/passwd', 'a\\..\\x.jsonl', '']) {
    assert.equal(transcriptPath(root, file), null, file);
    if (file.split('/').length !== 2) assert.equal(localCopy(root, file), null, file);
  }
  assert.equal(transcriptPath(root, '-home-x/abc.jsonl'), path.join(root, '-home-x', 'abc.jsonl'));
});

test('the Mac copies new records, then only what was added, and again whole when one got shorter', async () => {
  const root = scratch();
  const copies = scratch();
  fs.mkdirSync(path.join(root, '-home-orkestra-projects-a'));
  const record = path.join(root, '-home-orkestra-projects-a', 'one.jsonl');
  fs.writeFileSync(record, '{"n":1}\n');
  const { server, url } = await standInServer(root);
  const settings = { url, token: 'secret' };
  const copy = path.join(copies, '-home-orkestra-projects-a', 'one.jsonl');

  assert.deepEqual((await syncServerTranscripts(settings, copies)).changed, [copy]);
  assert.equal(fs.readFileSync(copy, 'utf8'), '{"n":1}\n');
  assert.deepEqual((await syncServerTranscripts(settings, copies)).changed, []); // nothing new
  fs.appendFileSync(record, '{"n":2}\n');
  await syncServerTranscripts(settings, copies);
  assert.equal(fs.readFileSync(copy, 'utf8'), '{"n":1}\n{"n":2}\n');
  fs.writeFileSync(record, '{"n":3}\n');
  await syncServerTranscripts(settings, copies);
  assert.equal(fs.readFileSync(copy, 'utf8'), '{"n":3}\n');

  const refused = await syncServerTranscripts({ url, token: 'wrong' }, copies);
  assert.equal(refused.error, 'not paired');
  server.close();
});

test('a record larger than one part comes in several', async () => {
  const root = scratch();
  const copies = scratch();
  fs.mkdirSync(path.join(root, 'p'));
  const big = Buffer.alloc(PART_BYTES * 2 + 10, 'x');
  fs.writeFileSync(path.join(root, 'p', 'big.jsonl'), big);
  const { server, url } = await standInServer(root);
  await syncServerTranscripts({ url, token: 'secret' }, copies);
  assert.equal(fs.statSync(path.join(copies, 'p', 'big.jsonl')).size, big.length);
  server.close();
});

test('no server.json means no server', () => {
  const dataDir = scratch();
  assert.equal(readServerSettings(dataDir), null);
  fs.writeFileSync(path.join(dataDir, 'server.json'), JSON.stringify({ url: 'https://s.ts.net/', token: 't' }));
  assert.deepEqual(readServerSettings(dataDir), { url: 'https://s.ts.net', token: 't' });
});
