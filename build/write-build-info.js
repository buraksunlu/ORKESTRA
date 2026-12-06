'use strict';
// Writes src/build-info.json before `npm run dist`: the source folder and the commit the app is built from,
// so the installed app can tell when its source has moved on (src/main/appUpdate.js). A released build
// (ORKESTRA_RELEASE=1, .github/workflows/release.yml) is marked channel 'release' instead: it updates from
// GitHub Releases through Homebrew, and its source folder (the build machine's) means nothing.
// The file holds a local path, so it is git-ignored and only lives in the build.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const sourceDir = path.join(__dirname, '..');
const commit = execFileSync('git', ['-C', sourceDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const channel = process.env.ORKESTRA_RELEASE === '1' ? 'release' : 'source';
const info = { sourceDir, commit, builtAt: new Date().toISOString(), channel };
fs.writeFileSync(path.join(sourceDir, 'src', 'build-info.json'), JSON.stringify(info, null, 2) + '\n');
console.log(`build info: ${commit.slice(0, 7)}`);
