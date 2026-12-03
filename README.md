# ORKESTRA 🎼

A macOS desktop app that runs several [Claude Code](https://claude.com/claude-code) sessions in a single window.

## Why

Once you have 3-4 Claude Code sessions going, each one lives in its own terminal window. You hop between windows to find out which one finished, which one is waiting for a permission, and how much of your usage limit is left — and every window repeats the same status line at the bottom.

ORKESTRA puts it all on one screen:

- **Left:** every session, with project, branch, changed-file count and state.
- **Right:** the 1-6 sessions you pick, as real Claude Code terminals split side by side and stacked.
- **Bottom:** one shared bar for account-wide info — 5h / 7d limits, total cost, clock.
- **Glow and notifications:** a finished session glows green, one that needs you glows orange. You see what needs attention without reading anything.

It runs only on your own Mac, with your own `claude` install. It never touches `~/.claude/settings.json` or your status line script; each session is started with its own `--settings`.

## Requirements

- macOS (the packaged app targets Apple Silicon)
- Node.js 22 and npm
- The `claude` command (Claude Code), installed and logged in

## Install

```bash
git clone https://github.com/buraksunlu/Orkestra.git
cd Orkestra
npm install
npm start              # run in development mode
npm run install-app    # or build, ad-hoc sign and install to /Applications/Orkestra.app
```

`install-app` signs the app ad hoc, so no Apple developer account is needed. To update, quit ORKESTRA and run it again.

## Quick start

1. Open ORKESTRA and press **⌘N** to start a session: pick a project (new conversation, worktree, or resume an old one).
2. Start a few more and place them on the right by clicking or dragging them from the list.
3. Work on something else. When a session finishes or asks for permission you get a Mac notification and a Dock badge.
4. Press **⌘J** to jump to the next session waiting for you. Approve or reject permissions right from its row with ✓ / ✕.
5. Happy with the layout? Save it as a workspace with **⌘⇧S**, bring it back later with **⌘⌥1-9**.

## How it works

- Each pane is a real `claude --session-id <id> --settings <own settings>` process driven through `node-pty` and rendered with `xterm.js`, so Claude Code's full-screen UI works as-is.
- State (done, waiting for permission, background work running, context %, limits) is read from Claude Code's hooks and status line output, which a small script writes into an inbox under `~/Library/Application Support/Orkestra/`.
- Pane layout, workspaces, queues and categories are saved to disk, so you pick up where you left off after a restart.

## Features

- **Glow and notifications.** Green glow: done. Orange glow: waiting for permission or an answer. A Mac notification and Dock badge appear while the app is in the background.
- **Background work awareness.** If Claude ends its turn but a command or agent it started is still running, the session is not "done": a yellow "◌ 1 command running in background" shows (hover for details). When that finishes and Claude completes, you get the green glow and notification.
- **No status line inside sessions.** ORKESTRA replaces it with the shared bar.
- **Last message.** A finished session's row shows Claude's last message, and so does the notification.
- **Menu bar.** A conductor icon with what is waiting (🟠 permission, 🟢 done) and the 5h limit percentage. Click for sessions and workspaces.
- **Answer permissions in place.** A waiting row shows what is requested (`Bash: npm install …`, `Edit: ~/…/x.js`) with **✓ Approve / ✕ Reject**. Approve picks "1. Yes" in Claude Code's dialog; Reject sends Esc. The buttons only appear while the permission dialog is really on that session's screen and never touch Claude's own multiple-choice questions.
- **Changes view (⌘⇧D).** Click `✏️ N` on a row or pane header to open that session's uncommitted changes (including new files) as a colored diff in its own pane. It refreshes when the session finishes a job or the changed-file count changes. Click a line number (⇧-click for a range), write a comment, press ⌘Enter, and it goes to that session's Claude together with the file, lines and change.
- **Flexible layout.** Up to 6 panes, split horizontally and vertically. Drag the dividers to resize (double-click equalizes the group). Drag a pane by its header onto another pane's **edge** to dock it there, onto its **middle** to swap. Each pane remembers its own font size (⌘+ / ⌘- / ⌘0).
- **Workspaces.** Save a set of up to six sessions under a name (⌘⇧S or the ＋ at the top left): tick any sessions from the sidebar, not only the ones on screen. Those already on screen keep their layout. Workspaces sit at the top of the sidebar like folders: their sessions leave the main list and appear under them. Click a workspace or press ⌘⌥1-9 to restore all its sessions in the saved layout and show them under it; closed ones resume from where they left off. The ▸ only shows or hides them. A session lives in one workspace, so saving it into another moves it; right-click a session to take it out of its workspace. Right-click a workspace to update, rename or delete it.
- **Parallel agents in worktrees (⎇).** Run several agents on one project, each in its own git worktree and branch. The ⎇ button in a pane header lists the project's worktrees and opens a new one (**＋ Paralel ajan**). When two worktrees, or a worktree and the main branch, change the same file, both panes show **⚠ shared file** while the work is still going on. **Ana dala al** asks that worktree's agent to merge the main branch in, resolve any conflicts and run the tests; after its turn ORKESTRA checks the result and moves the main branch forward with `git merge --ff-only` only, so the main branch never ends up half-merged. **Sil** removes the worktree and its branch, and asks first when that would lose work. Nothing is pushed. List git-ignored files a new worktree needs (such as `.env`) in a `.worktreeinclude` file at the project root; Claude Code copies them in.
- **Quick switch (⌘K).** Fuzzy-find workspaces, open sessions (name, branch, folder) and projects — typing letters in order is enough. The last row searches all conversations.
- **Queue (⌘⇧L).** Line up jobs for a session; each is sent when Claude finishes the previous one. It waits during permission prompts or when there is unsent text in the input box. Reorder, edit (✎ or double-click; Enter saves, Esc cancels), remove, pause, "send now". A job being edited is held back until you save. Paste a screenshot with ⌘V into the queue box and its path goes in, so Claude gets the image with that job. The queue survives restarts.
- **Resume after a limit.** When "You've hit your session/weekly limit" appears, the session is marked ⏸ and a "continue where you left off" message is queued, sent automatically a minute after the reset. Can be turned off from the menu bar.
- **Compact (⌘⇧K).** Every pane header shows the context percentage; click it to send `/compact` (queued if Claude is busy). It turns orange / red as context fills up; right-click to set the threshold (30 / 50 / 75 % / off).
- **When to /clear.** Next to the context percentage, a small badge says what to do: 🟢 fresh, 🟡 fine, ♻️ `/clear` (prompt cache went cold, so the next message re-sends the whole context at full price), 🟠 `/clear` (context 60 %+), 🔴 new chat (80 %+). Hover it for the cache minutes left.
- **Reply from a notification.** Answer a "done" notification inline; approve or reject permission notifications with buttons.
- **Prevent sleep.** The Mac stays awake while a session is running or waiting (the display may still sleep). Can be turned off from the menu bar.
- **Search all conversations (⌘⇧F).** Searches your messages and Claude's replies in open and closed conversations; click a result to switch to it or reopen it.
- **Remote Control.** Each pane header has a 📡 button (dim when off, colored with a green dot when on) that runs Claude's `/remote-control` in that session. ⌥-click opens the session on claude.ai. The choice is remembered per project, so new or restored sessions there start connected. ⌘N also has a "Start with Remote Control" option. Pressing 📡 while Claude is working queues the switch (dashed outline): it happens as soon as the task is done, before the next queued job; press it again to cancel.
- **Projects and categories (⌘N).** Create categories, rename or delete them, move projects by drag and drop or the category picker, edit a project's name and path, add folders from outside `~/Projects`, or remove a project from the list (never deleting the folder). The sidebar groups sessions by category; collapsed groups glow if something inside is done or waiting.
- **New session (＋) and temporary session (🕶 / ⌘⇧N).** The ＋ next to the logo at the top opens the new-session picker, like ⌘N. The 🕶 before it starts a throwaway Claude in `~/Desktop`, like a private tab: it stays off the list, is not saved, and ends when you take its pane off the screen. Claude Code still keeps the conversation in its own history.
- **Rename sessions.** Right-click a session in the sidebar, or double-click the name in a pane header, and type a new name (Enter saves, Esc cancels; leave it empty to go back to the folder name). The name is kept across restarts and in workspaces.
- **Drop files and images.** Drag a file (including a screenshot preview) onto a pane to insert its shell-escaped path into the input box; Claude attaches images as `[Image #N]`. Files without a permanent path are copied to `~/Library/Application Support/Orkestra/drops/` (deleted after 7 days). Pasting an image with ⌘V (for example a ⌃⇧⌘4 screenshot) saves it as a PNG in the same folder and inserts its path, so Claude attaches it the same way.
- **Bulk messages (⌘⇧B).** Send one message to the sessions selected with ⌘-click, or to everything on screen.
- **Per-chat model (⌘⇧M).** Change the model and effort of the focused chat only; your Claude settings stay untouched.
- **Settings (⚙ at the bottom left / ⌘,).** One window for the app's preferences: language, the compact warning threshold, continuing after a usage limit, preventing sleep while Claude works, and the default terminal font size.
- **Shortcuts (? at the bottom left).** One window that lists Orkestra's shortcuts, the keys for typing in a terminal pane, and Claude Code's own shortcuts, message prefixes (`/`, `!`, `@`) and common commands.
- **Turkish and English.** The whole interface, menus and notifications come in both languages. "System language" (the default) picks Turkish when macOS is in Turkish and English otherwise; switching takes effect at once and leaves running sessions alone.
- **Projects on external disks.** A session whose folder is on a disk that is not plugged in stays in the list, marked 💾, and starts again once the disk is back.

## Shortcuts

| Key | Action |
|---|---|
| ⌘N | New session, worktree, or resume an old conversation |
| ⌘⇧N | Temporary Claude session on the Desktop (off the list, not saved) |
| ⌘, | Settings |
| ⌘J | Next session waiting for you (permissions first, then finished) |
| ⌘1-9 | Switch to the session in the list |
| ⌘⇧M | Model and effort of the focused chat |
| ⌘⇧B | Bulk message |
| ⌘⇧D | Changes (diff) of the focused session |
| ⌘⇧L | Queue of the focused session |
| ⌘⇧K | Compact the focused session (`/compact`) |
| ⌘K | Quick switch: workspace, session, project |
| ⌘⇧F | Search all conversations |
| ⌘⇧S / ⌘⌥1-9 | Save sessions as a workspace / open a workspace |
| ⌘W / ⌘⇧W | Remove from screen / close the session |
| ⌘B | Toggle the sidebar |
| ⌘+ / ⌘- / ⌘0 | Font size of the focused pane (terminal or diff) |
| ⇧Enter | New line in Claude |

## Commands

```bash
npm install          # dependencies (node-pty is built for Electron)
npm start            # run in development mode
npm test             # unit tests
npm run e2e          # hook / status line / resume / bulk message test with a real claude (haiku, a few cents)
ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron test/e2e/remote-e2e.js   # Remote Control on/off test
npm run install-app  # package, ad-hoc sign, copy to /Applications/Orkestra.app
npm run icon         # build the app icon and menu bar icon from build/logo-source.jpg
```

Data lives in `~/Library/Application Support/Orkestra/` (`workspace.json`, `hook.sh`, `claude-settings.json`, `inbox/`). While developing, set `ORKESTRA_DATA=/other/folder` to use a separate data directory.

## License

No license has been chosen yet; all rights reserved by default.
