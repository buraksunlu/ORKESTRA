<div align="center">

<img src="docs/images/logo.png" width="128" alt="Podium logo: a conductor on a podium with a glowing baton">

# Podium

### Claude Code orchestrator

**Conduct all your Claude Code sessions from one window, and from your pocket.**

A macOS and Windows app that runs several [Claude Code](https://claude.com/claude-code) sessions side by side,<br>
shows at a glance which one is done or waiting for you, and lets you answer them from your phone,<br>
even while your Mac sleeps and a small server of your own keeps the work going.

![Release](https://img.shields.io/github/v/release/buraksunlu/podium?color=a28fff&label=release)
![Homebrew](https://img.shields.io/badge/brew-install%20--cask-fbb040?logo=homebrew&logoColor=white)
![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon-111?logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-x64%20beta-0078d4?logo=windows&logoColor=white)
![Phone](https://img.shields.io/badge/phone-iPhone%20%7C%20Android-85df5e)
![Claude Code](https://img.shields.io/badge/for-Claude%20Code-d97757)
![Languages](https://img.shields.io/badge/UI-Türkçe%20%7C%20English-5fb9ff)

[Install](#-install) · [Quick start](#-quick-start) · [A day with Podium](#-a-day-with-podium) · [Tour](#-a-visual-tour) · [Everywhere](#-your-sessions-everywhere) · [Features](#-features) · [Shortcuts](#%EF%B8%8F-shortcuts) · [How it works](#%EF%B8%8F-how-it-works)

```bash
brew tap buraksunlu/podium && brew trust buraksunlu/podium && brew install --cask podium
```

<sub>On Windows: download <b>Podium-Setup.exe</b> from <a href="https://github.com/buraksunlu/podium/releases/latest">the latest release</a> (beta, see <a href="#-windows-beta">Windows</a>).</sub>

</div>

<br>

<p align="center">
  <img src="docs/images/app-overview.svg" width="100%" alt="The Podium window: a sidebar of sessions on the left, three Claude Code panes on the right, one glowing green because it is done and one glowing orange because it waits for a permission, and a shared limits bar at the bottom">
</p>
<p align="center"><sub>Illustration with sample sessions: <b>Alpha</b> is done, <b>Backend</b> waits for a permission, <b>Docs</b> is working with one job queued.</sub></p>

---

## 🎼 Why

Claude Code is great at one task. Real work is four of them at once, and you are not always at your desk.

| | The problem | What Podium does |
|:---:|---|---|
| 🪟 | **Window juggling.** Every session lives in its own terminal; you hop between them to see which one finished. | One window: every session in a list on the left, up to six real Claude Code terminals side by side on the right. |
| ⏳ | **Silent waits.** A session sits for an hour on a permission prompt you never saw. | Rows glow green when done and orange when they need you, with Mac and phone notifications. Approve right from the row. |
| 🚶 | **Away from the desk.** The work stops the moment you leave the Mac. | The phone app shows every session as a chat: answer permissions, send prompts, queue jobs, speak a message. |
| 🌙 | **The lid closes.** The Mac sleeps and the agents stop. | An optional Podium server on a small VPS keeps sessions and queues running all night; the phone talks to it the same way. |
| 🧱 | **Usage limits.** You hit the 5-hour limit at 2 a.m. and nothing goes on. | The session waits and continues by itself a minute after the reset; queued jobs can wait for it too. |
| 🧠 | **Lost context.** Tomorrow nobody remembers what was decided today. | Your work becomes notes in your own vault every day, and new sessions start with the project's summary. |

It runs on your own machines with your own `claude` install. It never touches `~/.claude/settings.json` or your status line script; each session is started with its own `--settings`. The phone reaches your Mac or server only over your private Tailscale network: no cloud service in between, no account with us.

### Read the room in one look

<p align="center">
  <img src="docs/images/states.svg" width="100%" alt="The four states of a session row: done with a green glow, needs you with an orange glow and Approve / Reject buttons, running with a background command, and paused at a usage limit until it resumes">
</p>

Every session is a row that glows. You never open a terminal just to find out whether it finished.

---

## 🌅 A day with Podium

<p align="center">
  <img src="docs/images/a-day.svg" width="100%" alt="A day as a timeline: 06:00 the daily round files yesterday; 09:00 one shortcut brings the workspace back; 11:30 three agents in worktrees; 13:10 a permission allowed from the phone; 18:30 jobs queued for the night; 02:10 the limit resets and the work goes on, while a server keeps going when the Mac sleeps">
</p>

---

## 📦 Install

### 🍎 macOS

**You need:** a Mac with Apple Silicon · [Homebrew](https://brew.sh) · the `claude` command, installed and logged in.

```bash
brew tap buraksunlu/podium      # add Podium's own Homebrew tap
brew trust buraksunlu/podium    # Homebrew loads a tap from outside its own list only once you trust it
brew install --cask podium
```

- **First launch.** Podium is signed with its own certificate but not notarized by Apple, so the first time macOS says it cannot check the app. Open **System Settings → Privacy & Security** and click **Open Anyway**. Once.
- **Updates, like any app.** When a new version is out, the bottom bar says **⬆ New version: v0.3.0**. Click it: Homebrew installs it in the background, and Podium restarts as soon as no session is working. Conversations pick up where they left off. (`brew upgrade --cask podium` works too.)
- **One permission worth giving.** Turn on Full Disk Access for Podium (**⚙ Settings → Permissions** shows the state and opens the right pane). Claude sessions run inside Podium, so without it macOS keeps asking whenever a session touches your Desktop, Documents or Photos. Rather not? **Limited access** in the same place asks for the Desktop, Documents and Downloads one by one.
- **A guided tour.** On first launch Podium offers six short acts played over the real window, from the basics to setting up the second brain and the phone. **⚙ Settings → Learn** plays any of them again.
- **Twelve themes.** **⚙ Settings → Theme & appearance** changes colours, type, corners and the terminal together. Seven of them go further and change the window's whole style: Neon (a synthwave grid and glow), Paper (the light one, with a dark terminal card), Phosphor (a green CRT with scanlines), Glass (frosted panels floating over an aurora), Brutalist (thick frames and hard shadows), Blueprint (a drafting grid and dashed frames) and Liquid (the light, clear glass of current macOS, with capsule buttons and a dark glass terminal).

### 🪟 Windows (beta)

**You need:** Windows 10 or 11 (x64) · [Git for Windows](https://git-scm.com/download/win) · the `claude` command, installed and logged in. Claude Code itself needs Git for Windows, so if `claude` runs, you have it.

1. Download **`Podium-Setup-x.y.z.exe`** from [the latest release](https://github.com/buraksunlu/podium/releases/latest) and run it. It installs for your user only; no administrator rights.
2. **First launch.** The installer is not signed yet, so Windows says **"Windows protected your PC"**. Click **More info → Run anyway**. Once.
   If that window hangs and its buttons do not react, close it (<kbd>Alt+F4</kbd>, or end **Windows Defender SmartScreen** in Task Manager), then right-click the installer → **Properties** → tick **Unblock** at the bottom of the **General** tab → **OK**, and run it again: the warning no longer appears. The same from PowerShell: `Unblock-File "$env:USERPROFILE\Downloads\Podium-Setup-x.y.z.exe"`.
3. **Updates.** When a new version is out, the bottom bar says so. Click it: the new version downloads in the background and installs as soon as no session is working, then Podium opens again.

> **The Windows build is new.** It runs the same code as the Mac, and its tests pass on Windows, but it has not been tried on many real machines yet. If something does not work, please [open an issue](https://github.com/buraksunlu/podium/issues): it helps a lot.

On Windows, shortcuts use **Ctrl+Shift** where the Mac uses **⌘** (⌘N → Ctrl+Shift+N, ⌘⇧D → Ctrl+Alt+Shift+D), so plain Ctrl+C and the other Ctrl keys stay with Claude in the terminal. Ctrl+V pastes text and screenshots into the terminal, as in Windows Terminal. Digits stay on Ctrl (Ctrl+1 … Ctrl+9). Voice messages download what they need from **⚙ Settings → Phone**. Your data lives in `%APPDATA%\Podium`.

<details>
<summary><b>Coming from Orkestra?</b></summary>

<br>

Podium is the new name of Orkestra. The update button moves you over by itself: Homebrew follows the renamed cask, the app becomes `Podium.app`, and your sessions, workspaces, settings and phone pairing stay as they are (the data folder keeps its old name, `~/Library/Application Support/Orkestra/`). macOS keeps the permissions you gave, as the app is signed with the same certificate. Homebrew asks you to trust the tap once more under its new name: run `brew trust buraksunlu/podium` before you update. If the app does not open again by itself after the update, open Podium from Applications once.

</details>

<details>
<summary><b>Build from source instead</b></summary>

<br>

Needs Node.js 22 and npm.

```bash
git clone https://github.com/buraksunlu/podium.git
cd podium
npm install
npm start              # run in development mode
npm run install-app    # or build, sign and install to /Applications/Podium.app
```

A copy built this way updates from its source folder: when the folder has new commits, the bar offers to rebuild and restart.

</details>

## 🚀 Quick start

| | |
|:---:|---|
| **1** | Open Podium and press <kbd>⌘N</kbd> to start a session: pick a project (new conversation, worktree, or resume an old one). Or press ＋ on a category to open one straight in its project. |
| **2** | Start a few more and place them on the right by clicking or dragging them from the list. |
| **3** | Work on something else. When a session finishes or asks for permission you get a Mac notification and a Dock badge. |
| **4** | Press <kbd>⌘J</kbd> to jump to the next session waiting for you. Approve or reject permissions right from its row with ✓ / ✕. |
| **5** | Happy with the layout? Save it as a workspace with <kbd>⌘⇧S</kbd>, bring it back later with <kbd>⌘⌥1-9</kbd>. |
| **6** | Leaving the desk? **⚙ Settings → Phone**: pair your phone once over Tailscale, add the page to the Home Screen and tap 🔔 for notifications. |

---

## 🎬 A visual tour

<p align="center">
  <img src="docs/images/queue.svg" width="100%" alt="A session's queue: a job being sent, the waiting jobs with their own settings (wait for the limit reset, a clock time, switch the model, /clear first, pause after), and one job dragged into a new place">
</p>

**Line up the work, then walk away.** A queue per session: each job goes out when Claude finishes the one before, and can wait for a clock time or the limit reset, switch the model, or `/clear` first.

<p align="center">
  <img src="docs/images/worktrees.svg" width="100%" alt="Two agents on one project in their own git worktrees, a shared file warning between them, and a safe merge: the agent brings main in and runs the tests, then main moves forward with a fast-forward only">
</p>

**Several agents, one project, no clashes.** Each agent works in its own git worktree. Podium warns both panes when they touch the same file, and moves `main` forward only after a clean, tested merge.

<p align="center">
  <img src="docs/images/organize.svg" width="100%" alt="The sidebar: a workspace, categories with a plus to open a session in their project, a category header dragged to a new place, a session dragged out of its category, and the quick switcher">
</p>

**Twenty sessions stay readable.** Group them into categories, drag headers into the order you like, drag a session out (or in), and save whole layouts as workspaces.

<p align="center">
  <img src="docs/images/second-brain.svg" width="100%" alt="The second brain loop: sessions become notes in the vault's inbox, the daily round turns them each morning into project notes, a decision log, wiki pages, the Today card and a page about how you work, and every new session starts with the project's card">
</p>

**Tomorrow starts where today ended.** Your conversations become notes in your own vault, a daily round files them every morning, and each new session opens with the project's next step, unfinished work and rules.

---

## 📱 Your sessions, everywhere

<p align="center">
  <img src="docs/images/everywhere.svg" width="100%" alt="How the parts fit: Podium on the Mac and an optional Podium server both run Claude Code sessions; the phone app reaches either one over a private Tailscale network; the work of both ends up as notes in a second-brain vault on the Mac">
</p>

Podium is three pieces that work alone or together:

- **The Mac app** runs your sessions and is where focused work happens.
- **The phone app** is a web app you add to your Home Screen. It shows the sessions of your Mac, or of your server, as chats. Nothing to install from a store.
- **The server** (optional) is the same Podium without a window, for a small Linux VPS. Sessions, queues and limit waits keep going there while your Mac is closed, and their work still reaches your notes.

<p align="center">
  <img src="docs/images/phone-app.svg" width="100%" alt="Three phone screens: the session list with one session done, one waiting for a permission with Allow and Deny, and one working; a session's chat with a permission card, queued jobs and a voice message being recorded; and cloning a GitHub repository to open a new session in it">
</p>
<p align="center"><sub>Illustration with sample sessions.</sub></p>

| On the phone | |
|:---:|---|
| 👀 **Follow** | Every session as a chat: Claude's replies in Markdown, one quiet line per tool, live state, model and context %. |
| ✅ **Answer** | Permission prompts with **Allow / Deny**, pressed only after checking the dialog is really on the session's screen. |
| ☑️ **Choose** | When Claude asks a multiple-choice question, its options come as a card to tick, with Other for an answer of your own. The Mac's pane shows the same card; whichever answers first wins. |
| ✍️ **Send** | A prompt goes out at once, or into the queue when Claude is busy. Switch model and effort, `/clear` or `/compact`. |
| ≡ **Queue** | The desktop's queue in full: reorder, edit, wait for a time or the limit reset, switch the model first, pause. **⑂ Fork** runs a waiting job, or one of the last prompts you sent, now in a copy of the conversation. |
| 🎙 **Speak** | Speak a message and the words show as you talk; you correct them and send. It uses the phone's own speech recognition (on iPhone the keyboard's dictation, so Apple may hear the audio). Where that is not available, the recording is written out by whisper.cpp on your own Mac or server, and the audio never leaves your machines. |
| ＋ **Start** | A new session in any project, with its branch and last commit. On a server, paste a GitHub link to clone a repo and open a session in it. |
| 🔔 **Get notified** | On the lock screen when a session is done or needs you (iPhone: iOS 16.4+, from the Home Screen app). |
| ⚙ **Set up** | The phone wears the Mac's theme, styles included. Its Settings page changes the theme, language, voice language, context warning, auto-resume and keep-awake on the Mac, plus this phone's notifications and chat text size. |

<details>
<summary><b>📲 Pair your phone with the Mac</b></summary>

<br>

1. Install [Tailscale](https://tailscale.com) on the Mac and on the phone, signed in to the same account. It is a private network between your own devices; Podium listens only inside it.
2. In **⚙ Settings → Phone**, turn on **Control from the phone**, copy the command shown and run it once in Terminal (`tailscale serve`, so the phone gets an `https://<your-mac>.<tailnet>.ts.net` address).
3. Copy the pairing link and open it on the phone. On an iPhone with the same Apple account, the clipboard carries over: paste it into Safari.
4. **Share → Add to Home Screen**, open it from there and tap 🔔 to allow notifications.

The Mac has to be on and awake for its sessions to answer; the server does not have this limit. **Reset pairing** in Settings makes a new code and signs every paired phone out.

</details>

<details>
<summary><b>☁️ Run a Podium server</b></summary>

<br>

Any small Linux machine works; two cores and 2 GB of memory carry a few sessions. It needs Node.js 22, git, the `claude` command logged in, and Tailscale on the same account as your phone.

```bash
git clone https://github.com/buraksunlu/podium.git ~/podium
cd ~/podium && npm install
node src/server/server.js        # better: a systemd service, so it starts with the machine
tailscale serve --bg 7457        # the phone app at https://<server>.<tailnet>.ts.net
```

- **Pair the phone** with `https://<server>.<tailnet>.ts.net/pair?token=<token>`; the token is in `~/.local/share/orkestra/phone-token` (or `$ORKESTRA_DATA`; the folder keeps the app's first name).
- **Projects** live in `~/projects`. The phone lists them and can clone a GitHub repo there; for private repos, log the server in once with `gh auth login`.
- **Notes from the server's work.** Put `{ "url": "https://<server>.<tailnet>.ts.net", "token": "<token>" }` into `~/Library/Application Support/Orkestra/server.json` on the Mac. Every two hours, and whenever you save the day 🧠, the Mac copies only the new part of the server's conversations, so the second brain covers both.
- **Update** with `git pull` and a restart of the service.

</details>

---

## ✨ Features

<table>
<tr>
<td width="33%" valign="top">

### 🔔 Glow & notifications
Green when done, orange when it needs you. Mac notifications you can answer inline, a Dock badge and a menu bar icon.

</td>
<td width="33%" valign="top">

### ✅ Permissions in place
See `Bash: npm install …` on the row and press **✓ Approve** or **✕ Reject** without opening the session.

</td>
<td width="33%" valign="top">

### 🪟 Flexible layout
Up to 6 panes. Drag dividers, dock a pane on another's edge, swap by dropping in the middle.

</td>
</tr>
<tr>
<td valign="top">

### ≡ Queue
Line up jobs and drag them into order. Each one can wait for a time or the limit reset, switch the model, or `/clear` first. **⑂ Fork** runs a waiting job now, in a copy of the conversation.

</td>
<td valign="top">

### ⎇ Parallel agents
Several agents on one project, each in its own git worktree, with shared-file warnings and a safe "merge into main".

</td>
<td valign="top">

### 🗂 Categories & workspaces
Group sessions, reorder by dragging, ＋ to open one in a category's project. Save layouts, restore them with <kbd>⌘⌥1-9</kbd>.

</td>
</tr>
<tr>
<td valign="top">

### ✏️ Changes view
A colored diff of each session's uncommitted work. Comment on a line and it goes straight to that session's Claude.

</td>
<td valign="top">

### ⇕ Context & /compact
Context % on every pane, a badge that tells you when to `/clear` or start fresh, one-click `/compact`, and 🧹 to `/clear` one pane or every pane on screen. The % counts toward Claude's auto-compact point (400K on Opus by default); **⚙ Settings → General → Auto-compact** moves it, from 200K up to 1M.

</td>
<td valign="top">

### ⏸ Resume after a limit
Hit your 5h or weekly limit and the session picks up again by itself a minute after the reset.

</td>
</tr>
<tr>
<td valign="top">

### 🔎 Find anything
<kbd>⌘K</kbd> fuzzy-finds sessions, workspaces and projects; <kbd>⌘⇧F</kbd> searches every conversation.

</td>
<td valign="top">

### 📡 Remote Control
One button per pane turns on Claude's `/remote-control`, remembered per project.

</td>
<td valign="top">

### 🌐 Türkçe & English
The whole interface, menus and notifications in both languages, following your macOS language.

</td>
</tr>
<tr>
<td valign="top">

### 📱 Phone app
Every session as a chat on your phone: answer permissions, send prompts, queue jobs, start new sessions. [More ↑](#-your-sessions-everywhere)

</td>
<td valign="top">

### 🎙 Voice
Press <kbd>⌘⇧R</kbd> and talk; whisper.cpp types it into the prompt, on your own Mac. A level meter shows the mic hears you.

</td>
<td valign="top">

### 🧠 Second brain
Your work becomes notes in your vault, a morning round files them, and new sessions start knowing the project.

</td>
</tr>
</table>

### All features in detail

<details>
<summary><b>👀 See what needs you</b></summary>

<br>

- **Glow and notifications.** Green glow: done. Orange glow: waiting for permission or an answer. A Mac notification and Dock badge appear while the app is in the background.
- **Background work awareness.** If Claude ends its turn but a command or agent it started is still running, the session is not "done": a yellow "◌ 1 command running in background" shows (hover for details). When that finishes and Claude completes, you get the green glow and notification.
- **No status line inside sessions.** Podium replaces it with the shared bar.
- **Last message.** A finished session's row shows Claude's last message, and so does the notification.
- **Menu bar.** A conductor icon with what is waiting (🟠 permission, 🟢 done) and the 5h limit percentage. Click for sessions and workspaces.
- **Reply from a notification.** Answer a "done" notification inline; approve or reject permission notifications with buttons.
- **Prevent sleep.** The Mac stays awake while a session is running or waiting (the display may still sleep). Can be turned off from the menu bar.

</details>

<details>
<summary><b>✋ Act without switching windows</b></summary>

<br>

- **Answer permissions in place.** A waiting row shows what is requested (`Bash: npm install …`, `Edit: ~/…/x.js`) with **✓ Approve / ✕ Reject**. Approve picks "1. Yes" in Claude Code's dialog; Reject sends Esc. The buttons only appear while the permission dialog is really on that session's screen and never touch Claude's own multiple-choice questions.
- **Changes view (⌘⇧D).** Click `✏️ N` on a row or pane header to open that session's uncommitted changes (including new files) as a colored diff in its own pane. It refreshes when the session finishes a job or the changed-file count changes. Click a line number (⇧-click for a range), write a comment, press ⌘Enter, and it goes to that session's Claude together with the file, lines and change.
- **Queue (⌘⇧L).** Line up jobs for a session; each is sent when Claude finishes the previous one. It waits during permission prompts or when there is unsent text in the input box. Reorder by dragging (or ↑ / ↓), edit (✎ or double-click; Enter saves, Esc cancels), remove, pause, "send now". A job being edited is held back until you save. Under ⚙ each waiting job has its own settings: **when** it goes out (at a clock time, or a minute after the 5-hour limit resets; the jobs behind it wait with it and the Mac stays awake until then), the **model and effort** to switch to first, **/clear or /compact** just before it, and **pause the queue** once it is sent. These run in that order, each as its own step. Paste a screenshot with ⌘V into the queue box and its path goes in, so Claude gets the image with that job. The queue survives restarts. **⑂ Fork** on a waiting job opens a copy of the conversation next to the session (`claude --fork-session`) and runs the job there at once, while the long turn goes on; both work in the same folder. Under the queue, the last prompts you sent jump to their place in the terminal, and **See all** lists every prompt of the conversation, with a filter.
- **Resume after a limit.** When "You've hit your session/weekly limit" appears, the session is marked ⏸ and a "continue where you left off" message is queued, sent automatically a minute after the reset. Can be turned off from the menu bar.
- **Compact (⌘⇧K).** Every pane header shows the context percentage; click it to send `/compact` (queued if Claude is busy). It turns orange / red as context fills up; right-click to set the threshold (30 / 50 / 75 % / off).
- **Clear (🧹).** The 🧹 next to compact sends `/clear` to that session; the 🧹 at the bottom left sends it to every session on screen, after asking. A working session gets it first in its queue and is cleared once the current job is done; one waiting on a permission question or holding unsent text is left alone.
- **Restart (↻) and a cold cache (❄).** Right-click the context button for **Restart**: Claude closes and opens again on the same conversation. The ↻ at the bottom left restarts every session on screen, after asking; sessions where Claude is working, asking or has unsent text are skipped. Once a session has waited past its prompt cache, ❄ shows in its header: the next message would read the whole conversation again, so it offers restart, `/clear` or `/compact` (when answers get worse after a long pause, the last two usually help more).
- **When to /clear.** Next to the context percentage, a small badge says what to do: 🟢 fresh, 🟡 fine, ♻️ `/clear` (prompt cache went cold, so the next message re-sends the whole context at full price), 🟠 `/clear` (context 60 %+), 🔴 new chat (80 %+). Hover it for the cache minutes left.
- **Bulk messages (⌘⇧B).** Send one message to the sessions selected with ⌘-click, or to everything on screen.
- **Per-chat model (⌘⇧M).** Change the model and effort of the focused chat only; your Claude settings stay untouched.
- **Remote Control.** Each pane header has a 📡 button (dim when off, colored with a green dot when on) that runs Claude's `/remote-control` in that session. ⌥-click opens the session on claude.ai. The choice is remembered per project, so new or restored sessions there start connected. ⌘N also has a "Start with Remote Control" option. Pressing 📡 while Claude is working queues the switch (dashed outline): it happens as soon as the task is done, before the next queued job; press it again to cancel.
- **Drop files and images.** Drag a file (including a screenshot preview) onto a pane to insert its shell-escaped path into the input box; Claude attaches images as `[Image #N]`. Files without a permanent path are copied to `~/Library/Application Support/Orkestra/drops/` (deleted after 7 days). Pasting an image with ⌘V (for example a ⌃⇧⌘4 screenshot) saves it as a PNG in the same folder and inserts its path, so Claude attaches it the same way.

</details>

<details>
<summary><b>🗂 Organize sessions and projects</b></summary>

<br>

- **Flexible layout.** Up to 6 panes, split horizontally and vertically. Drag the dividers to resize (double-click equalizes the group). Drag a pane by its header onto another pane's **edge** to dock it there, onto its **middle** to swap. Each pane remembers its own font size (⌘+ / ⌘- / ⌘0).
- **Workspaces.** Save a set of up to six sessions under a name (⌘⇧S or the ＋ at the top left): tick any sessions from the sidebar, not only the ones on screen. Those already on screen keep their layout. Workspaces sit at the top of the sidebar like folders: their sessions leave the main list and appear under them. Click a workspace or press ⌘⌥1-9 to restore all its sessions in the saved layout and show them under it; closed ones resume from where they left off. The ▸ only shows or hides them. A session lives in one workspace, so saving it into another moves it; right-click a session to take it out of its workspace. Right-click a workspace to update, rename or delete it.
- **Quick switch (⌘K).** Fuzzy-find workspaces, open sessions (name, branch, folder) and projects — typing letters in order is enough. The last row searches all conversations.
- **Search all conversations (⌘⇧F).** Searches your messages and Claude's replies in open and closed conversations; click a result to switch to it or reopen it.
- **Projects and categories (⌘N).** Create categories, rename or delete them, move projects by drag and drop or the category picker, edit a project's name and path, add folders from outside `~/Projects`, or remove a project from the list (never deleting the folder). The sidebar groups sessions by category; collapsed groups glow if something inside is done or waiting.
- **Arrange categories.** Drag a category header, in the sidebar or in the ⌘N picker, onto the top or bottom half of another to put it before or after it. Drag a session onto a category to put its project there, or out of its category to take it out. The ＋ on a category header opens a new session right away in the category's project: the one named like the category, otherwise the folder most of its sessions use.
- **New session (＋) and temporary session (🕶 / ⌘⇧N).** The ＋ next to the logo at the top opens the new-session picker, like ⌘N. The 🕶 before it starts a throwaway Claude in `~/Desktop`, like a private tab: it stays off the list, is not saved, and ends when you take its pane off the screen. Claude Code still keeps the conversation in its own history.
- **Rename sessions.** Right-click a session in the sidebar, or double-click the name in a pane header, and type a new name (Enter saves, Esc cancels; leave it empty to go back to the folder name). The name is kept across restarts and in workspaces.
- **Projects on external disks.** A session whose folder is on a disk that is not plugged in stays in the list, marked 💾, and starts again once the disk is back.

</details>

<details>
<summary><b>⎇ Parallel agents in worktrees</b></summary>

<br>

Run several agents on one project, each in its own git worktree and branch.

- The ⎇ button in a pane header lists the project's worktrees and opens a new one (**＋ Paralel ajan**).
- When two worktrees, or a worktree and the main branch, change the same file, both panes show **⚠ shared file** while the work is still going on.
- **Ana dala al** asks that worktree's agent to merge the main branch in, resolve any conflicts and run the tests; after its turn Podium checks the result and moves the main branch forward with `git merge --ff-only` only, so the main branch never ends up half-merged.
- **Sil** removes the worktree and its branch, and asks first when that would lose work.
- Nothing is pushed. List git-ignored files a new worktree needs (such as `.env`) in a `.worktreeinclude` file at the project root; Claude Code copies them in.

</details>

<details>
<summary><b>⚙️ App settings and languages</b></summary>

<br>

- **Settings (⚙ at the bottom left / ⌘,).** One window for the app's preferences: language, the compact warning threshold, the auto-compact window, continuing after a usage limit, preventing sleep while Claude works, the default terminal font size, and the second brain (vault folders, saving on quit, the project summary for new sessions, the note model).
- **Second brain (🧠 at the bottom left).** Keeps a notes vault (e.g. an Obsidian vault) up to date with your Claude Code work, and gives new sessions what the vault knows. Choose the vault, its inbox folder and an optional rules file in Settings.
  - **Start one from Settings.** "Set up a new second brain" builds a ready vault in a new folder where you point ("Second Brain", or "İkinci Beyin" in Turkish): PARA folders plus an LLM wiki, the note rules, the daily round and its helper skills, five agents (as Claude Code subagents and slash commands too), the project scan and the scripts the round uses, a weekly check of open items (`/kontrol`) with a layer health table, and a local git history where every round is one commit (secrets are refused). Note headings follow Podium's language. It starts empty: the daily rounds fill it from your conversations and from the projects in `~/Projects`. The three vault settings are filled in for you. Then a short guide walks you through the rest, one button per step: open the vault in Obsidian (or get it, free), check which projects folder it follows, write notes from your last 7 days of conversations, run the first daily round now instead of tomorrow morning, and see the result on the Today card. **Do it all for me** runs the steps in order; the two that use your Claude limit say so beside them. The guide stays under **⚙ Settings → Second brain → Getting started** until every step is done. Optionally (on by default) one import line in `~/.claude/CLAUDE.md` loads the vault's "for Claude" page, which the round keeps up to date from your corrections and preferences, into every Claude Code session.
  - **What is read.** Claude Code's own records, read locally: the messages you typed (kept whole: your corrections and preferences are in them), Claude's closing reply of each turn and the commit subjects, cut short. Tool output and code never leave the machine.
  - **How it is written.** Small `claude -p` calls (Haiku by default, Sonnet in Settings; no tools, no MCP servers, no hooks) turn the work into one note per project, following the vault's rules file. Each note is a new file in the inbox folder; nothing else in the vault is touched. Work is written by the day it was done, under that day's date, and notes already in the inbox for that day are not repeated.
  - **Nothing is skipped.** Each conversation remembers how far it is already in notes. Work too big for one call is split over several (Claude's replies are shortened first, never your messages). A call that fails (usage limit, network) leaves its work for the next save. Work older than a week is not written, and you are told how much.
  - **When.** In the background when a session is about to compact, after `/clear`, and when it finishes a turn after 15 messages or 45 minutes of unsaved work; with the 🧠 button; and when you quit (⌘Q), waiting 25 seconds at most. With nothing new no model is called.
  - **Project names.** A vault note whose front matter has `repo: <path>` names the project: work in that repository (symlinks resolved) is filed under the note's folder name.
  - **New sessions start informed.** When a session starts (or after `/clear`) in a repository that a vault note names, Claude gets a short summary of that note as context: what the project is, unfinished work, the next step, the lessons that fit the project, and when the note was updated (60 lines at most). Resumed and compacted conversations get nothing new. It can be turned off in Settings.
  - **The daily round.** If the vault has `90-AI/scripts/round_marker.py`, Podium asks it every 15 minutes (and at start) whether the vault's daily round is due; the script alone decides. A new vault's round is due once a day, from 06:00, and closes the previous day, so the notes of the evening and of the night after midnight are filed together. When it is due, Podium starts the round headless in the vault (`claude -p` on Sonnet, only the tools the round needs, without Podium's hooks). Each round also moves the lessons that carry over to other projects into the wiki's concepts and tech pages. The round records its own start and finish; Podium marks it failed only when it broke and left it "running". Never two rounds at once, and none while the 5-hour limit is more than 85% used. The weekly check (`/kontrol`) starts the same way when the vault says it is due.
- **Bugün / Today card (📅 at the bottom left).** Opens as a popover from the 📅 button, which appears once a vault is chosen; a click outside closes it. It reads the newest filled day note's summary and plans for tomorrow (shown with its date), the open questions from `90-AI/memory/working/Open Questions.md` grouped by project, and the daily round's state. Each question has a one-line answer box: an answer becomes a new `type: answer` note in the inbox for the daily round, and the question shows as answered. The card writes nothing else.
- **Sessions on one project see each other.** When a session finishes a turn, one line (time, session name, the start of Claude's reply) goes into that project's log in Podium's own data folder. The project's other running sessions get the lines written since their last message with their next one, at most five, as context; with nothing new they get nothing. Lines are kept two days; Settings can turn it off.
- **Shortcuts (⚙ Settings → Shortcuts, or ? at the bottom left).** Podium's shortcuts, each one changed by clicking its key and pressing new keys (with ⌘, so Claude's own keys in the terminal stay free; a key already in use is named, ↺ brings back the default). A Mac / Windows switch shows and changes each system's keys on their own, then the keys for typing in a terminal pane and Claude Code's own shortcuts, message prefixes (`/`, `!`, `@`) and common commands.
- **Turkish and English.** The whole interface, menus and notifications come in both languages. "System language" (the default) picks Turkish when macOS is in Turkish and English otherwise; switching takes effect at once and leaves running sessions alone.

</details>

<details>
<summary><b>🎙 Voice, permissions and updates</b></summary>

<br>

- **Voice input.** The mic button on a pane's bar, or <kbd>⌘⇧R</kbd> for the focused pane, records; press again and the text is typed into that session's prompt without Enter, so you can read and correct it first. <kbd>Esc</kbd> drops the recording. While recording, four bars on the button show how loud the mic hears you, its tooltip names the mic in use, and a mic that hears nothing at all is reported. On the Mac it needs `brew install whisper-cpp`; the whisper model (and on Windows whisper itself) downloads from **⚙ Settings → Phone → What voice needs**, after it tells you what and how big. The model is told the names of your sessions and words like *commit*, *push* or *deploy*, so they come out right. The audio never leaves the Mac.
- **Permissions (⚙ Settings → Permissions).** Shows whether Podium has Full Disk Access, limited access to the Desktop, Documents and Downloads, and the microphone, and opens the right System Settings pane. Claude sessions run inside Podium, so with Full Disk Access macOS stops asking about the Desktop, Documents and Photos every time a session looks there.
- **Updates (⚙ Settings → Update).** A Homebrew install checks GitHub Releases a few times a day; a build from source watches its source folder. Either way the bottom bar says when there is something new, and **Update** installs it in the background and restarts once no session is working or asking. Every release is signed with the same certificate, so macOS keeps the permissions you gave.

</details>

---

## ⌨️ Shortcuts

On Windows read **Ctrl+Shift** for ⌘ and **Ctrl+Alt+Shift** for ⌘⇧; ⌘ with a digit, comma, plus or minus is plain **Ctrl** ([why](#-windows-beta)).

These are the defaults: change any of Podium's own in **⚙ Settings → Shortcuts**.

<table>
<tr>
<td valign="top">

**Sessions**

| Key | Action |
|---|---|
| <kbd>⌘N</kbd> | New session, worktree, or resume |
| <kbd>⌘⇧N</kbd> | Temporary session on the Desktop |
| <kbd>⌘J</kbd> | Next session waiting for you |
| <kbd>⌘1-9</kbd> | Switch to a session in the list |
| <kbd>⌘K</kbd> | Quick switch |
| <kbd>⌘⇧F</kbd> | Search all conversations |
| <kbd>⌘W</kbd> / <kbd>⌘⇧W</kbd> | Remove from screen / close |

</td>
<td valign="top">

**Focused session**

| Key | Action |
|---|---|
| <kbd>⌘⇧L</kbd> | Queue |
| <kbd>⌘⇧K</kbd> | Compact (`/compact`) |
| <kbd>⌘⇧D</kbd> | Changes (diff) |
| <kbd>⌘⇧M</kbd> | Model and effort |
| <kbd>⌘⇧B</kbd> | Bulk message |
| <kbd>⌘⇧R</kbd> | Voice input (again: to text) |
| <kbd>⌘+</kbd> <kbd>⌘-</kbd> <kbd>⌘0</kbd> | Font size of the pane |
| <kbd>⇧Enter</kbd> | New line in Claude |

</td>
<td valign="top">

**Window**

| Key | Action |
|---|---|
| <kbd>⌘⇧S</kbd> | Save as a workspace |
| <kbd>⌘⌥1-9</kbd> | Open a workspace |
| <kbd>⌘B</kbd> | Toggle the sidebar |
| <kbd>⌘,</kbd> | Settings |

</td>
</tr>
</table>

---

## ⚙️ How it works

```mermaid
flowchart LR
    UI["🎼 Podium window<br/>xterm.js panes"]
    PTY["claude --session-id …<br/>--settings …<br/>one per pane"]
    HOOK["hook.sh<br/>hooks + status line"]
    INBOX[("inbox/<br/>one JSON per event")]
    PHONE["📱 phone app<br/>(web app, Home Screen)"]
    VAULT[("🧠 vault<br/>notes per project")]
    UI <-->|node-pty| PTY
    PTY -->|events| HOOK
    HOOK --> INBOX
    INBOX -->|state, context %, limits| UI
    UI <-->|"https over Tailscale<br/>live state, calls, Web Push"| PHONE
    PTY -.->|"conversation records<br/>claude -p, Haiku"| VAULT
```

- Each pane is a real `claude --session-id <id> --settings <own settings>` process driven through `node-pty` and rendered with `xterm.js`, so Claude Code's full-screen UI works as-is.
- State (done, waiting for permission, background work running, context %, limits) is read from Claude Code's hooks and status line output, which a small script writes into an inbox under `~/Library/Application Support/Orkestra/`.
- Pane layout, workspaces, queues and categories are saved to disk, so you pick up where you left off after a restart.
- The phone app is plain HTML and JavaScript served by Podium itself on `127.0.0.1:7457`; `tailscale serve` makes it reachable, over https, from your own devices only. A pairing token kept in a cookie lets a phone in; the list stays live through Server-Sent Events, and notifications go out with Web Push.
- The server (`src/server`) is the same session manager, hooks and phone app without Electron, plus the two jobs the window does there: sending queued jobs and reading the terminal to check a permission dialog before Allow / Deny.

## 🛠 Development

```bash
npm install          # dependencies (node-pty is built for Electron)
npm start            # run in development mode
npm test             # unit tests
npm run e2e          # hook / status line / resume / bulk message test with a real claude (haiku, a few cents)
ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron test/e2e/remote-e2e.js   # Remote Control on/off test
npm run install-app  # package, sign, copy to /Applications/Podium.app
npm run icon         # build the app icon and menu bar icon from build/logo-source.jpg
npm run release -- 0.3.0   # tag a version; CI builds, signs and publishes it, then the Homebrew cask follows
```

Releases are built by `.github/workflows/release.yml` on a tag, signed with Podium's own certificate (kept in the repository's secrets) and published on GitHub Releases; the cask lives in [homebrew-podium](https://github.com/buraksunlu/homebrew-podium). A local build uses the same certificate when it is in the keychain, else another code-signing one, else an ad-hoc signature.

Data lives in `~/Library/Application Support/Orkestra/` (`workspace.json`, `hook.sh`, `claude-settings.json`, `inbox/`); the folder keeps the app's first name, so nothing moved with the rename. While developing, set `ORKESTRA_DATA=/other/folder` to use a separate data directory.

## 📄 License

No license has been chosen yet; all rights reserved by default.
