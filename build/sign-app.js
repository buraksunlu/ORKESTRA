'use strict';
// Signs the built app after `electron-builder` (`npm run dist`). Released builds (.github/workflows/release.yml)
// are signed with Podium's own certificate ("Orkestra Code Signing", from before the rename), named in ORKESTRA_SIGN_IDENTITY; a build on this Mac uses that same
// certificate when it is in the keychain, else another code-signing one. With the same identity on every build,
// macOS keeps the privacy grants (Full Disk Access, Desktop, Documents, Photos) across updates. Without any it
// falls back to an ad-hoc signature, which macOS sees as a new app on each build, so it asks for those again.
// Podium's certificate is self-signed: macOS does not trust it, and signing does not need it to.
const { execFileSync } = require('child_process');
const path = require('path');

const APP_PATH = path.join(__dirname, '..', 'dist', 'mac-arm64', 'Podium.app');

const OWN_CERTIFICATE = 'Orkestra Code Signing';

// The SHA-1 hash of a signing certificate in the keychains: Podium's own first (listed as not trusted, so it is
// looked for among all), then a valid "Apple Development" one, then any valid one; null when there is none.
// The hash, not the name, so a certificate holder's name never shows in the build log.
function keychainIdentity() {
  const own = identityLines(['find-identity']).find((line) => line.includes(`"${OWN_CERTIFICATE}"`));
  if (own) return hashOf(own);
  const valid = identityLines(['find-identity', '-v', '-p', 'codesigning']);
  const preferred = valid.find((line) => line.includes('"Apple Development')) || valid[0];
  return preferred ? hashOf(preferred) : null;
}

function identityLines(args) {
  try {
    const listing = execFileSync('security', args, { encoding: 'utf8' });
    return listing.split('\n').filter((line) => /^\s*\d+\)\s+[0-9A-F]{40}\s/.test(line));
  } catch {
    return [];
  }
}

function hashOf(line) {
  return line.trim().split(/\s+/)[1];
}

function sign(identity) {
  execFileSync('codesign', ['--force', '--deep', '--sign', identity, APP_PATH], { stdio: 'inherit' });
}

const identity = process.env.ORKESTRA_SIGN_IDENTITY || keychainIdentity();
if (identity) {
  sign(identity);
  console.log('signed with a keychain certificate: privacy grants survive updates');
} else {
  sign('-');
  console.log('signed ad-hoc (no certificate in the keychain): macOS may ask for permissions after each update');
}
