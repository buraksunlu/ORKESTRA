'use strict';
// Signs the built app after `electron-builder` (`npm run dist`). It uses a code-signing certificate from this
// Mac's keychain when there is one, so every build has the same identity and macOS keeps the privacy grants
// (Full Disk Access, Desktop, Documents, Photos) across updates. Without one it falls back to an ad-hoc
// signature, which macOS sees as a new app on each build, so it asks for those permissions again.
const { execFileSync } = require('child_process');
const path = require('path');

const APP_PATH = path.join(__dirname, '..', 'dist', 'mac-arm64', 'Orkestra.app');

// The SHA-1 hash of a valid signing certificate, an "Apple Development" one first; null when there is none.
// The hash, not the name, so the certificate holder's name never shows in the build log.
function keychainIdentity() {
  let listing = '';
  try {
    listing = execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' });
  } catch {
    return null;
  }
  const lines = listing.split('\n').filter((line) => /^\s*\d+\)\s+[0-9A-F]{40}\s/.test(line));
  const preferred = lines.find((line) => line.includes('"Apple Development')) || lines[0];
  if (!preferred) return null;
  return preferred.trim().split(/\s+/)[1];
}

function sign(identity) {
  execFileSync('codesign', ['--force', '--deep', '--sign', identity, APP_PATH], { stdio: 'inherit' });
}

const identity = keychainIdentity();
if (identity) {
  sign(identity);
  console.log('signed with a keychain certificate: privacy grants survive updates');
} else {
  sign('-');
  console.log('signed ad-hoc (no certificate in the keychain): macOS may ask for permissions after each update');
}
