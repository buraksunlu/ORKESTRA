'use strict';
// A projects folder (the Mac's ~/Projects, a server's ~/projects): what is in it, finding a project by name, and
// cloning a GitHub repository into it (the server only). The phone's Projects page (src/phone/projects.js) uses
// these. Only github.com links over https are cloned, and only straight into the folder, so a link can never write
// elsewhere. Plain Node, no Electron.
const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { translate } = require('../shared/i18n');

const CLONE_TIMEOUT_MS = 10 * 60 * 1000;
const KEEP_FINISHED_MS = 10 * 60 * 1000; // a finished clone's output stays readable this long
const OUTPUT_LINES = 12; // the last lines of git's output the phone shows
// owner/repository as GitHub allows them: letters, digits, '-', '_' and '.'.
const GITHUB_LINK = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i;

function git(args, cwd) {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, timeout: 5000 }, (error, stdout) => resolve(error ? '' : stdout.trim()));
  });
}

// ---------------------------------------------------------------- what is in the folder

// [{ name, branch, lastCommitAt (ms or null), sessions }], the most recently worked on first.
async function listProjects(root, openSessions) {
  fs.mkdirSync(root, { recursive: true });
  const folders = fs.readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'));
  const projects = await Promise.all(folders.map((entry) => describeProject(root, entry.name, openSessions)));
  return projects.sort((a, b) => (b.lastCommitAt || 0) - (a.lastCommitAt || 0));
}

async function describeProject(root, name, openSessions) {
  const folder = path.join(root, name);
  const branch = await git(['rev-parse', '--abbrev-ref', 'HEAD'], folder);
  const committedAt = Number(await git(['log', '-1', '--format=%ct'], folder));
  const sessions = openSessions.filter((s) => isInside(s.cwd, folder)).length;
  return { name, branch: branch || null, lastCommitAt: committedAt ? committedAt * 1000 : null, sessions };
}

function isInside(child, folder) {
  const relative = path.relative(folder, child || '');
  return !relative.startsWith('..') && !path.isAbsolute(relative);
}

// The folder of the project with this name, or null when there is none: a name, never a path.
function projectFolder(root, name) {
  const plain = String(name || '');
  if (!plain || plain.startsWith('.') || plain.includes('/') || plain.includes('\\')) return null;
  const folder = path.join(root, plain);
  return fs.existsSync(folder) && fs.statSync(folder).isDirectory() ? folder : null;
}

// ---------------------------------------------------------------- cloning

// 'github.com/owner/repo' (https://, www. and .git allowed) → { url, name }, or null for any other link.
function parseGithubLink(text) {
  const match = String(text || '').trim().match(GITHUB_LINK);
  if (!match) return null;
  const [, owner, name] = match;
  if (name === '.' || name === '..' || name.startsWith('.')) return null;
  return { url: `https://github.com/${owner}/${name}.git`, name };
}

// git rewrites its progress line in place with \r: only the last form of each line counts.
function outputLines(text) {
  const lines = text.split('\n').map((line) => line.split('\r').filter(Boolean).pop() || '');
  return lines.filter((line) => line.trim()).slice(-OUTPUT_LINES);
}

// Why a clone failed, in words. GitHub answers a private repository like a missing one: it asks for a password.
function cloneFailure(output, code) {
  if (/could not read Username|Repository not found/i.test(output)) return translate('repo bulunamadı ya da private (sunucunun GitHub yetkisi yok)');
  return outputLines(output).pop() || `git ${code}`;
}

// Clone jobs by id. start() answers at once; the phone then asks status() until the job is done or failed.
function createCloner(root) {
  const jobs = new Map();
  let lastId = 0;

  function start(link) {
    const repository = parseGithubLink(link);
    if (!repository) return { ok: false, reason: translate('Yalnız github.com linki klonlanabilir.') };
    if (nameTaken(root, repository.name)) return { ok: false, reason: translate('Bu adda bir proje zaten var: {name}', { name: repository.name }) };
    lastId += 1;
    const job = { id: String(lastId), name: repository.name, state: 'running', output: `$ git clone ${repository.url}\n`, reason: null };
    jobs.set(job.id, job);
    runClone(job, repository.url);
    return { ok: true, id: job.id, name: job.name };
  }

  // Case aside: GitHub's ORKESTRA and a folder named Orkestra are one project, though Linux tells them apart.
  function nameTaken(rootFolder, name) {
    fs.mkdirSync(rootFolder, { recursive: true });
    return fs.readdirSync(rootFolder).some((entry) => entry.toLowerCase() === name.toLowerCase());
  }

  function runClone(job, url) {
    // No terminal prompt: a private repository fails at once instead of waiting for a password nobody can type.
    const child = spawn('git', ['clone', '--progress', url, job.name], { cwd: root, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    const timer = setTimeout(() => child.kill('SIGTERM'), CLONE_TIMEOUT_MS);
    const take = (chunk) => (job.output = (job.output + chunk.toString()).slice(-8000));
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('error', (error) => finish(job, timer, error.message));
    child.on('close', (code) => finish(job, timer, code === 0 ? null : cloneFailure(job.output, code)));
  }

  function finish(job, timer, failure) {
    if (job.state !== 'running') return;
    clearTimeout(timer);
    job.state = failure ? 'failed' : 'done';
    job.reason = failure;
    setTimeout(() => jobs.delete(job.id), KEEP_FINISHED_MS);
  }

  function status(id) {
    const job = jobs.get(String(id));
    if (!job) return { state: 'unknown' };
    return { state: job.state, name: job.name, lines: outputLines(job.output), reason: job.reason };
  }

  return { start, status };
}

module.exports = { listProjects, projectFolder, parseGithubLink, outputLines, createCloner };
