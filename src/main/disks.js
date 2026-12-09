'use strict';
// External drives: tells whether a folder sits on a disk that is not plugged in (macOS mounts disks under /Volumes;
// Windows gives each its own drive letter). The folder may also reach the disk through a symlink
// (~/Projects/Game → /Volumes/SSD/Projects/Game).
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
// Works while the target is gone, which fs.realpath does not. `paths` is path.posix or path.win32.
function firstLinkFollowed(folder, readLink, paths) {
  const parts = folder.split(paths.sep);
  for (let end = 2; end <= parts.length; end++) {
    const prefix = parts.slice(0, end).join(paths.sep);
    const target = readLink(prefix);
    if (target === null) continue;
    const linkTarget = paths.resolve(paths.dirname(prefix), target);
    return paths.join(linkTarget, ...parts.slice(end));
  }
  return null;
}

// The folder with every symlink in its path followed.
function followLinks(folder, readLink, paths) {
  let current = folder;
  for (let hop = 0; hop < MAX_LINKS; hop++) {
    const next = firstLinkFollowed(current, readLink, paths);
    if (next === null) return current;
    current = next;
  }
  return current;
}

// Windows: the drive ('E:') when `folder` is on a drive letter that is not there; otherwise null.
function unpluggedDrive(folder, exists, readLink) {
  if (!/^[A-Za-z]:\\/.test(folder)) return null;
  const real = followLinks(folder, readLink, path.win32);
  const root = path.win32.parse(real).root; // 'E:\\'
  if (!root || exists(root)) return null;
  return root.slice(0, 2);
}

// The disk's name when `folder` is under /Volumes/<name> (directly or through a symlink) and that disk is not
// mounted; otherwise null. On Windows, the missing drive's letter ('E:').
function unpluggedDisk(folder, exists = fs.existsSync, readLink = readLinkOrNull, platform = process.platform) {
  if (typeof folder !== 'string') return null;
  if (platform === 'win32') return unpluggedDrive(folder, exists, readLink);
  if (!folder.startsWith('/')) return null;
  const real = followLinks(folder, readLink, path.posix);
  if (!real.startsWith('/Volumes/')) return null;
  const diskName = real.split('/')[2];
  if (!diskName) return null;
  if (exists(`/Volumes/${diskName}`)) return null;
  return diskName;
}

module.exports = { unpluggedDisk };
