# Podium for Windows: design

## Why

Podium is a macOS app. Many Claude Code users work on Windows, and Claude Code itself runs there. The aim is a
Windows build with the same features, released as a beta next to the Mac build, so that Windows users can try it
and report what breaks.

## Goals

- A Windows x64 installer on GitHub Releases next to the Mac zip, from the same tag and the same release script.
- Feature parity with the Mac: sessions and their states, queue, categories and workspaces, worktrees,
  notifications, resume after a usage limit, the phone app, the second-brain vault and its daily round, and
  voice messages.
- The app updates itself on Windows.
- The README says Windows is a beta and how to install it, including the SmartScreen step.

## Non-goals

- Code signing on Windows. It costs money every month (Azure Trusted Signing or a certificate). The first
  launch shows "Windows protected your PC"; the README explains "More info → Run anyway".
- Windows on ARM as its own build. Windows 11 on ARM runs the x64 build under emulation.
- Linux.
- Updating from a source checkout (the Mac's "build from source" update). That path stays Mac only.

## Anti-goals

- Making the Mac worse in any way: slower hooks, a changed data folder, lost sessions or permissions.
- Windows-only code that nobody can run. There is no Windows machine to test on, so this is the main risk.

## Constraints

- **No Windows machine to try it on.** The only Windows that runs the code is GitHub Actions' `windows-latest`,
  with the unit tests and the build. The rule that follows from this: **Windows runs the same code as the Mac
  wherever it can.** That way the Mac exercises Windows' code every day. A Windows-only branch is allowed only where
  the two systems really differ (paths, executable names, window chrome), and each such branch gets a unit test
  that runs on the Windows runner.
- Claude Code on Windows needs Git for Windows, so Git Bash is present wherever Claude Code is.
- `node-pty` is a native module. It has to be built for Windows on Windows: it is built in CI, not cross-compiled
  from the Mac.
- The Mac keeps everything it pinned at the rename: the data folder named Orkestra, bundle ID `local.orkestra.app`,
  the `ORKESTRA_*` variables. A new Windows install has no old data, so its data folder is
  `%APPDATA%\Podium`.

## Approaches (decided with the user)

### Hook script: the same bash script, run by Git Bash (picked)

Claude Code reports every event (stop, permission request, limit, status line) by running Podium's hook script.
Today it is `hook.sh`, bash.

| Option | Trade-off |
| --- | --- |
| **Same `hook.sh`, run by Git Bash** | One script on both systems, exercised daily on the Mac. Starting bash on Windows costs about 50–100 ms per event. |
| A separate PowerShell script | Needs nothing beyond Windows itself, but it is a second script nobody runs, and PowerShell starts in about 300–500 ms, felt on every tool call. |
| A Node script run by Podium.exe | One JS script for both, but starting Electron for every event is the slowest option, and the Mac's fast bash path would have to change. |

Picked: same script, Git Bash. Reported Claude Code behaviour on Windows conflicts: hooks have been seen to run
under Git Bash when it is on PATH and under cmd.exe otherwise. So the command Podium writes into its settings has
to work in **both** shells. It names bash explicitly, with double quotes and forward slashes, which bash and
cmd.exe both read:

```
"C:/Program Files/Git/bin/bash.exe" "C:/Users/<user>/AppData/Roaming/Podium/hook.sh" stop
```

The Mac command stays exactly as it is today (single-quoted path to `hook.sh`).

Podium finds bash in this order: `CLAUDE_CODE_GIT_BASH_PATH`, then `git.exe` on PATH (its `..\bin\bash.exe`), then
`C:\Program Files\Git\bin\bash.exe`. Without bash, Claude Code itself does not start on Windows. Podium then shows
the same "Claude Code not found" kind of message, naming Git for Windows.

The `ORKESTRA_*` paths handed to the session (inbox, context file, shared file) are written with forward slashes on
Windows, so bash reads them without escaping. The script itself uses only `cat`, `grep`, `mv`, `rm` and `perl`,
which Git for Windows ships.

### Updates on Windows: installer plus automatic updates (picked)

| Option | Trade-off |
| --- | --- |
| **NSIS installer, updated by `electron-updater` from GitHub Releases** | The usual Windows experience: the app finds, downloads and installs the new version. Works unsigned. |
| A Scoop bucket (the Homebrew tap's Windows twin) | Familiar to some developers, but few Windows users have Scoop. |
| Both | Widest reach, twice the release upkeep. |

Picked: NSIS + `electron-updater`. The existing Settings update row (`releaseUpdate.js`) keeps its look. On
Windows it asks `electron-updater` instead of Homebrew. The Mac keeps Homebrew.

### Voice messages: convert in JS on both systems, download whisper on Windows (picked)

| Option | Trade-off |
| --- | --- |
| **Convert audio to 16 kHz WAV in JS on both systems; on Windows, download whisper.cpp on first use** | Drops macOS's `afconvert`, so the Mac exercises Windows' conversion every day. One more download on Windows, with the user's consent. |
| Leave the Mac alone, separate conversion for Windows | No change on the Mac, but Windows' voice code would never run anywhere before release. |
| The user installs whisper and points Settings at it | Less code, one more setup step for the user. |

Picked: JS conversion everywhere. On reading the code this turned out to be mostly in place already: the phone
and the window record 16 kHz mono WAV in JS (`shared/micRecorder.js`). `afconvert` only re-encodes a WAV that is
already right. So `voice.js` runs afconvert only for input that is not a WAV (an old phone page), and both systems
take the same path for every current recording. On Windows, `whisper-cli.exe` comes from the official whisper.cpp
GitHub release (x64 zip). Settings offers to download what is missing: the binary on Windows, and the model on
both systems, which today the user fetches by hand. A dialog names each file, its source and its size before
anything is downloaded.

## Everything else that has to change

Each item says how it behaves on Windows. "Shared" means the same code serves both systems.

1. **Finding `claude` and PATH** (`claudeEnv.js`). On Windows, the PATH comes from the app's own environment:
   there is no login shell to ask, and `process.env.PATH` is already complete. The separator is `path.delimiter`.
   The candidates are `claude.exe`, then `claude.cmd`. A `.cmd` is started through `cmd.exe /c`, because
   `node-pty` cannot start a batch file directly.
2. **Hook settings** (`claudeEnv.js`). As decided above. A unit test checks both command forms.
3. **Data folder** (`main.js`). The Mac keeps `appData/Orkestra`. Windows uses the default `appData/Podium`.
4. **Window chrome** (`main.js`, renderer CSS). On Windows, `titleBarStyle: 'hidden'` with `titleBarOverlay` in
   the theme's colours, so the window looks like the Mac's: no native title bar, with Windows' own
   minimise/maximise/close buttons. The sidebar's top padding that leaves room for the traffic lights becomes
   room for the overlay on the right.
5. **Keyboard shortcuts.** Plain Ctrl+letter belongs to the terminal on Windows: Ctrl+C interrupts, Ctrl+B is
   Claude Code's background task, and Ctrl+A/K/W/J edit the line. So on Windows, every menu shortcut that is
   ⌘+letter on the Mac becomes **Ctrl+Shift+letter**, and the ones that are already ⌘+Shift+letter become
   **Ctrl+Alt+Shift+letter**. Copy and paste are Ctrl+Shift+C and Ctrl+Shift+V, as in Windows Terminal. Digits,
   comma, plus, minus and zero stay as plain Ctrl. The renderer's `metaKey` checks (`app.js`, `extras.js`) read a
   single "app modifier" helper instead of `metaKey`. Help and the shortcut hints show Ctrl names on Windows. The
   menu bar is hidden and Alt shows it (`autoHideMenuBar`).
6. **Fonts** (themes, terminal). Each font stack gets the Windows fallback: Cascadia Mono, then Consolas, for the
   terminal, and Segoe UI for text.
7. **Search across conversations** (`search.js`). It calls `/usr/bin/grep`. Make it **shared**: a small JS scan
   (read each file, case-insensitive substring) for both systems, if it stays fast enough on the Mac's own
   history. Measure against today's grep on the real data. If it is clearly slower, keep grep on the Mac and use
   the JS scan only on Windows.
8. **External disks** (`disks.js`). The Mac checks `/Volumes/<name>`. On Windows, a folder whose drive letter
   (`E:\`) does not exist means "disk not plugged in", named by its letter. Symlinks resolve the same way.
9. **Python** (`eveningRound.js`, `sessionContext.js`). Use the first of `python3` and `python` that actually
   runs (`--version` exits 0). On Windows, `python3` may be the Microsoft Store stub that opens the Store. The
   round's allowed-tools list adds `Bash(python:*)` next to `Bash(python3:*)`. The vault's own scripts are
   already plain Python and run as they are. `vault_commit.sh` is run by Claude through Git Bash.
10. **Tailscale** (`main.js`). Add `C:\Program Files\Tailscale\tailscale.exe` to the candidates. The Settings help
    says "Command Prompt" on Windows where it says "Terminal".
11. **Dock badge, tray, notifications** (`main.js`). The Dock badge becomes the taskbar overlay icon
    (`setOverlayIcon`) with the count. The tray icon needs a 16/32 px `.ico`. Notifications work as they are;
    `app.setAppUserModelId` is set so Windows shows them under Podium.
12. **Mac permissions screen** (`macPermissions.js`). Hidden on Windows. The microphone prompt is Windows' own.
13. **Source-build update** (`appUpdate.js`). Hidden on Windows (non-goal).
14. **Icon.** `build/icon.ico` made from the same source as `icon.icns`.
15. **Transcript paths** (`history.js`). Claude Code names a project's folder by replacing every
    non-alphanumeric character with `-`, so `C:\Users\a\proj` becomes `C--Users-a-proj`. The current code already
    does this. A Windows path gets a unit test.
16. **Line endings.** Files Podium reads that git might check out with CRLF on Windows (vault template, tests'
    fixtures) are read in a way that ignores `\r`. `.gitattributes` pins `*.sh` and `*.py` to LF, since bash on
    Windows fails on CRLF scripts.

## Build and release

- `package.json` `build.win`: target `nsis`, arch `x64`, icon `build/icon.ico`, `publish: github`, so
  `electron-builder` writes `latest.yml` for `electron-updater`. NSIS: per-user install, no admin rights.
- `.github/workflows/release.yml` gets a second job on `windows-latest`: `npm ci`, `npm test`, `npm run dist:win`,
  then it uploads `Podium-Setup-<version>.exe` and `latest.yml` to the same release. The Mac job creates the
  release. The Windows job waits for it (`needs`) and adds its files.
- A new `.github/workflows/test.yml` runs `npm test` on both `macos-latest` and `windows-latest` for every push.
  This is the only Windows test there is, so the Windows-only branches must have unit tests.
- `build/release.js` waits for the Windows asset as well before it calls the release done.
- The first release with Windows is 0.4.0.

## README

- Install gets two tabs' worth of sections: macOS (Homebrew, as now) and Windows (beta): download
  `Podium-Setup-x.y.z.exe`, "More info → Run anyway", then it updates itself. Requirements: Git for Windows and
  Claude Code.
- A line saying the Windows build is new and has not been tried on real machines yet, with a link to open an issue.
- The social preview and the description say "macOS and Windows".

## Left to the builder

- The exact Ctrl+Alt+Shift letters, if one collides with a Windows or Claude Code shortcut.
- How main hands audio to a renderer when no window is open (Podium can live in the tray): a hidden
  `BrowserWindow` kept for this, or the main window's renderer when it exists.
- Whether `node-pty` needs `useConpty` options on Windows 10. Use its defaults unless the tests say otherwise.
- Small copy on Windows: "Finder" → "Explorer", "Terminal" → "Command Prompt", ⌘ → Ctrl in help texts.
