'use strict';
// Everything needed to start `claude` from inside the app: the user's PATH, the claude binary,
// and the per-session settings (a silent status line, hooks, and Claude Code's own phone pushes off) passed
// with --settings.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile, execFileSync } = require('child_process');

// Apps started from the Dock get a bare PATH. Ask the login shell for the real one (nvm, Homebrew...).
// Windows has no login shell to ask, and an app started there already has the user's whole PATH.
function loginShellPath(platform = process.platform) {
  if (platform === 'win32') return process.env.PATH || '';
  const shell = process.env.SHELL || '/bin/zsh';
  try {
    const out = execFileSync(shell, ['-ilc', 'printf "__ORK__%s__ORK__" "$PATH"'], {
      encoding: 'utf8',
      timeout: 8000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const m = out.match(/__ORK__(.*)__ORK__/s);
    if (m && m[1]) return m[1];
  } catch {}
  return [process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local/bin')]
    .filter(Boolean)
    .join(':');
}

function isExecutable(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

// The claude program on PATH. On Windows the native installer gives claude.exe and npm gives claude.cmd; Windows
// has no execute bit, so being there is enough.
function findClaude(PATH, platform = process.platform, exists = platform === 'win32' ? fs.existsSync : isExecutable) {
  const windows = platform === 'win32';
  const separator = windows ? ';' : ':';
  const names = windows ? ['claude.exe', 'claude.cmd'] : ['claude'];
  const join = windows ? path.win32.join : path.posix.join;
  for (const name of names) {
    for (const dir of PATH.split(separator)) {
      if (!dir) continue;
      const candidate = join(dir, name);
      if (exists(candidate)) return candidate;
    }
  }
  return null;
}

// Git Bash on Windows, which runs the hook script. Claude Code itself needs Git for Windows, so wherever claude
// runs this is there. Looked for where Claude Code looks: its own variable, next to git.exe, the default install.
function findGitBash(env = process.env, exists = fs.existsSync, platform = process.platform) {
  if (platform !== 'win32') return null;
  if (env.CLAUDE_CODE_GIT_BASH_PATH && exists(env.CLAUDE_CODE_GIT_BASH_PATH)) return env.CLAUDE_CODE_GIT_BASH_PATH;
  for (const dir of String(env.PATH || '').split(';')) {
    if (!dir || !exists(path.win32.join(dir, 'git.exe'))) continue;
    // git.exe sits in Git\cmd (or Git\bin); bash.exe in Git\bin.
    const bash = path.win32.join(dir, '..', 'bin', 'bash.exe');
    if (exists(bash)) return bash;
  }
  const defaultBash = 'C:\\Program Files\\Git\\bin\\bash.exe';
  return exists(defaultBash) ? defaultBash : null;
}

// A Windows path as bash and cmd.exe both read it inside double quotes: C:\Users\a → C:/Users/a.
function forwardSlashes(file) {
  return String(file || '').replace(/\\/g, '/');
}

// One argument as Windows programs split their command line: quoted when it has a space, a quote or is empty.
function windowsQuote(arg) {
  const text = String(arg);
  if (text && !/[\s"]/.test(text)) return text;
  const escaped = text.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1');
  return `"${escaped}"`;
}

// Windows cannot start a batch file directly, and an npm-installed claude is claude.cmd: it goes through cmd.exe.
// `/s /c "<line>"` is how Node itself runs a shell command: cmd takes away only the outer quotes and keeps the
// line as it is, so quoted arguments (an empty one, a prompt with spaces) arrive whole. `verbatim` tells the caller
// not to quote these arguments again (child_process's windowsVerbatimArguments; for node-pty, pass them joined).
function spawnCommand(claude, args, platform = process.platform) {
  if (platform !== 'win32' || !/\.cmd$/i.test(claude)) return { file: claude, args, verbatim: false };
  const line = [claude, ...args].map(windowsQuote).join(' ');
  return { file: 'cmd.exe', args: ['/d', '/s', '/c', `"${line}"`], verbatim: true };
}

// Stops a program started with spawnCommand. On Windows a claude.cmd runs under cmd.exe, and killing cmd.exe
// would leave claude itself running: the whole tree is ended with taskkill.
function stopProcess(child, platform = process.platform) {
  if (platform !== 'win32' || !child.pid) return child.kill();
  execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => {});
}

// Runs for the status line and for every hook. Copies Claude Code's JSON into the inbox and prints nothing,
// so the terminal shows no status line and the hooks never change Claude's behaviour. Three deliberate exceptions:
// - when a new conversation starts (startup, /clear), the project summary Podium prepared in the file
//   ORKESTRA_CONTEXT names (sessionContext.js); resume and compact get nothing, their conversation has it;
// - with a typed message, what other sessions on the same project finished since the last one, from the file
//   ORKESTRA_SHARED names (sharedLog.js). The file is taken away as it is printed, so each line comes once;
// - Claude's multiple-choice question is held until Podium's card is answered, and the answer printed for Claude
//   Code (questions.js); an empty answer, or none in ASK_HOLD_SECONDS, opens Claude Code's own dialog instead.
const ASK_HOLD_SECONDS = 8 * 60 * 60;
const HOOK_SCRIPT = `#!/bin/bash
# Podium: forwards Claude Code status line and hook JSON to the app. Prints nothing (except a new
# conversation's project summary, other sessions' finished turns and the answer to a question), always exits 0.
kind="$1"
if [ -z "$ORKESTRA_SESSION" ] || [ -z "$ORKESTRA_INBOX" ] || [ ! -d "$ORKESTRA_INBOX" ]; then
  cat >/dev/null 2>&1
  exit 0
fi
tmp="$ORKESTRA_INBOX/.tmp-$$-$RANDOM"
cat > "$tmp" 2>/dev/null || exit 0
if [ "$kind" = "start" ] && [ -n "$ORKESTRA_CONTEXT" ] && [ -f "$ORKESTRA_CONTEXT" ] && grep -Eq '"source" *: *"(startup|clear)"' "$tmp"; then
  cat "$ORKESTRA_CONTEXT"
fi
if [ "$kind" = "prompt" ] && [ -n "$ORKESTRA_SHARED" ] && mv "$ORKESTRA_SHARED" "$ORKESTRA_SHARED.taken.$$" 2>/dev/null; then
  cat "$ORKESTRA_SHARED.taken.$$"
  rm -f "$ORKESTRA_SHARED.taken.$$"
fi
ms=$(perl -MTime::HiRes=time -e 'printf "%d", time*1000' 2>/dev/null || echo "$(date +%s)000")
stamp="\${ms}_$$_\${RANDOM}"
mv "$tmp" "$ORKESTRA_INBOX/\${stamp}__\${ORKESTRA_SESSION}__\${kind}.json" 2>/dev/null
if [ "$kind" = "askq" ]; then
  answer="$ORKESTRA_INBOX/.answer-$stamp.json"
  ticks=0
  while [ ! -f "$answer" ] && [ "$ticks" -lt ${ASK_HOLD_SECONDS * 2} ]; do
    sleep 0.5
    ticks=$((ticks + 1))
  done
  if [ -f "$answer" ]; then
    cat "$answer"
    rm -f "$answer"
  fi
fi
exit 0
`;

function q(s) {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

// The command Claude Code runs for one kind of event. On the Mac: the script itself. On Windows: Git Bash running
// it. Claude Code has been seen to run hook commands with bash on one Windows and with cmd.exe on another, so the
// command is written the way both read it: double quotes, forward slashes.
function hookCommand(hookPath, kind, { platform = process.platform, bashPath = null } = {}) {
  if (platform !== 'win32') return `${q(hookPath)} ${kind}`;
  return `"${forwardSlashes(bashPath || 'bash')}" "${forwardSlashes(hookPath)}" ${kind}`;
}

function buildSettings(hookPath, { platform = process.platform, bashPath = null } = {}) {
  const cmd = (kind) => ({ type: 'command', command: hookCommand(hookPath, kind, { platform, bashPath }) });
  return {
    statusLine: { ...cmd('status'), padding: 0, refreshInterval: 15 },
    // Podium tells the user itself (Mac notifications, and pushes to the phone app: webPush.js), so the
    // sessions it starts do not also push through Claude Code's own mobile notifications. Claude Code started
    // in another terminal keeps the user's own settings.
    taskCompleteNotifEnabled: false,
    inputNeededNotifEnabled: false,
    agentPushNotifEnabled: false,
    hooks: {
      SessionStart: [{ hooks: [cmd('start')] }],
      UserPromptSubmit: [{ hooks: [cmd('prompt')] }],
      // Held while Podium's question card waits for an answer (HOOK_SCRIPT), so Claude Code must not cut it short.
      PreToolUse: [{ matcher: 'AskUserQuestion', hooks: [{ ...cmd('askq'), timeout: ASK_HOLD_SECONDS + 60 }] }],
      PostToolUse: [{ matcher: '*', hooks: [cmd('posttool')] }],
      // Fires as soon as a tool needs approval, with the tool and its input (the notification only says
      // "Claude needs your permission"). Only remembered: the orange state still waits for the notification.
      PermissionRequest: [{ matcher: '*', hooks: [cmd('permreq')] }],
      Notification: [{ matcher: 'permission_prompt|elicitation_dialog', hooks: [cmd('notify')] }],
      Stop: [{ hooks: [cmd('stop')] }],
      // A turn that ends on an API error (usage limit, network) sends this instead of Stop.
      StopFailure: [{ hooks: [cmd('stopfail')] }],
      // /compact sends neither UserPromptSubmit nor Stop, only these (trigger: manual | auto).
      PreCompact: [{ hooks: [cmd('precompact')] }],
      PostCompact: [{ hooks: [cmd('postcompact')] }],
    },
  };
}

// Writes the hook script and the settings file into the app's data folder. Returns their paths.
function prepare(dataDir) {
  const hookPath = path.join(dataDir, 'hook.sh');
  const settingsPath = path.join(dataDir, 'claude-settings.json');
  const inboxDir = path.join(dataDir, 'inbox');
  const bashPath = findGitBash();
  fs.mkdirSync(inboxDir, { recursive: true });
  fs.writeFileSync(hookPath, HOOK_SCRIPT, { mode: 0o755 });
  fs.chmodSync(hookPath, 0o755);
  fs.writeFileSync(settingsPath, JSON.stringify(buildSettings(hookPath, { bashPath }), null, 2));
  const PATH = loginShellPath();
  return { hookPath, settingsPath, inboxDir, PATH, bashPath, claude: findClaude(PATH) };
}

module.exports = { prepare, buildSettings, hookCommand, loginShellPath, findClaude, findGitBash, forwardSlashes, spawnCommand, windowsQuote, stopProcess, HOOK_SCRIPT };
