'use strict';
// External drives: tells whether a folder sits on a disk that is not plugged in (macOS mounts disks under /Volumes).
// The folder may also reach the disk through a symlink (~/Projects/Game → /Volumes/SSD/Projects/Game).
const fs = require('fs');
const path = require('path');

const MAX_LINKS = 10; // links followed at most, so a link loop cannot hang the check

function readLinkOrNull(file) {
  try {
    return fs.readlinkSync(file);
  } catch {
    return null; // not a link, or not there
  }
}

// The path with its first symlinked part replaced by the link's target, or null when no part is a link.
// Works while the target is gone, which fs.realpath does not.
function firstLinkFollowed(folder, readLink) {
  const parts = folder.split('/');
  for (let end = 2; end <= parts.length; end++) {
    const prefix = parts.slice(0, end).join('/');
    const target = readLink(prefix);
    if (target === null) continue;
    const linkTarget = path.resolve(path.dirname(prefix), target);
    return path.join(linkTarget, ...parts.slice(end));
  }
  return null;
}

// The folder with every symlink in its path followed.
function followLinks(folder, readLink) {
  let current = folder;
  for (let hop = 0; hop < MAX_LINKS; hop++) {
    const next = firstLinkFollowed(current, readLink);
    if (next === null) return current;
    current = next;
  }
  return current;
}

// The disk's name when `folder` is under /Volumes/<name> (directly or through a symlink) and that disk is not
// mounted; otherwise null.
function unpluggedDisk(folder, exists = fs.existsSync, readLink = readLinkOrNull) {
  if (typeof folder !== 'string' || !folder.startsWith('/')) return null;
  const real = followLinks(folder, readLink);
  if (!real.startsWith('/Volumes/')) return null;
  const diskName = real.split('/')[2];
  if (!diskName) return null;
  if (exists(`/Volumes/${diskName}`)) return null;
  return diskName;
}

module.exports = { unpluggedDisk };
