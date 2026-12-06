'use strict';
// Hands the server's Claude Code conversation records (~/.claude/projects/<folder>/<id>.jsonl) to the Mac, which
// keeps a copy and writes second-brain notes from them like from its own (src/main/serverTranscripts.js). Records
// only grow, so the Mac asks for the list, then for each file only the bytes after the ones it already has.
const fs = require('fs');
const path = require('path');

const PART_BYTES = 1024 * 1024; // the most one call returns, so a large record comes in several calls

// [{ file: '<folder>/<id>.jsonl', size, modifiedAt }], the same files the Mac's own search reads (search.js).
function listTranscripts(root) {
  const list = [];
  for (const folder of readFolder(root)) {
    for (const name of readFolder(path.join(root, folder))) {
      if (!name.endsWith('.jsonl')) continue;
      const stat = fs.statSync(path.join(root, folder, name), { throwIfNoEntry: false });
      if (stat && stat.isFile()) list.push({ file: `${folder}/${name}`, size: stat.size, modifiedAt: stat.mtimeMs });
    }
  }
  return list;
}

function readFolder(folder) {
  try {
    return fs.readdirSync(folder);
  } catch {
    return [];
  }
}

// The full path of a '<folder>/<id>.jsonl' from the list, or null for anything else: no other file can be read.
function transcriptPath(root, file) {
  const parts = String(file || '').split('/');
  if (parts.length !== 2 || !parts[1].endsWith('.jsonl')) return null;
  if (parts.some((part) => !part || part === '.' || part === '..' || part.includes('\\'))) return null;
  return path.join(root, parts[0], parts[1]);
}

// { data: base64 of the bytes from `offset` on (at most PART_BYTES), size: the file's whole size } or { error }.
function readTranscriptPart(root, file, offset) {
  const full = transcriptPath(root, file);
  if (!full || !fs.existsSync(full)) return { error: 'no such record' };
  const size = fs.statSync(full).size;
  const start = Math.max(0, Math.min(Number(offset) || 0, size));
  const length = Math.min(PART_BYTES, size - start);
  const buffer = Buffer.alloc(length);
  const handle = fs.openSync(full, 'r');
  try {
    fs.readSync(handle, buffer, 0, length, start);
  } finally {
    fs.closeSync(handle);
  }
  return { data: buffer.toString('base64'), size };
}

module.exports = { listTranscripts, transcriptPath, readTranscriptPart, PART_BYTES };
