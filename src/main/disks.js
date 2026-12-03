'use strict';
// External drives: tells whether a folder sits on a disk that is not plugged in (macOS mounts disks under /Volumes).
const fs = require('fs');

// The disk's name when `folder` is under /Volumes/<name> and that disk is not mounted; otherwise null.
function unpluggedDisk(folder, exists = fs.existsSync) {
  if (typeof folder !== 'string' || !folder.startsWith('/Volumes/')) return null;
  const diskName = folder.split('/')[2];
  if (!diskName) return null;
  if (exists(`/Volumes/${diskName}`)) return null;
  return diskName;
}

module.exports = { unpluggedDisk };
