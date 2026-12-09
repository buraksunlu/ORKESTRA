# Guided tour: design

## Why
Podium has grown many features (queue, fork, parallel agents, workspaces, second brain, phone). A new user sees a
window full of icons and does not know where to start; the user asked for a visual, hands-on guide that teaches
every part, including the second-brain and phone setup, on first launch and from Settings.

## Approaches
- A · Spotlight: the window dims, the element a step is about is lit, a short card beside it.
- B · Coach panel: a panel docked on the right lists every chapter and step; the window stays usable.
- C · Stage: a welcome screen of six "acts" (chapter cards); each step is a caption strip at the bottom.

Picked (user, "önerinle devam"): **C's welcome stage + A's spotlight steps.** The stage shows at a glance what can
be learned and how far you are; the spotlight points at the exact control without a wall of text.

## What it is
- **Welcome stage** (first launch, Settings → Learn): six chapter cards with their state (done, next, length) and
  "Start act N" / "Skip for now".
- **Spotlight steps**: a ring around the target with the rest dimmed; a card with the act, step count, title, one
  or two sentences, an optional "Try it now" hint that ticks and moves on by itself when done, Back / Next / End.
  A step whose element is not on screen (no session open) shows its card in the middle with a note.
- **Settings → Learn**: open the welcome stage; each act with its state and Start / Again.
- **Chapters**: Basics, Sessions & queue, Parallel agents, Workspaces & search, Second brain (opens Settings →
  Second brain at the setup row), Connect your phone (opens Settings → Phone: access, pairing steps, voice).
- Progress is kept in the prefs: `tourWelcomed`, `tourDone` (finished act ids).

## Files
- `src/renderer/tourChapters.js`: the acts and their steps (data, translated texts).
- `src/renderer/tour.js`: the stage, the spotlight, the card, progress.
- `src/renderer/settings.js`: the Learn section; rows carry `data-kind` so steps can point at a setting.
- `src/main/main.js`: the two prefs.

## Left out
- The phone app gets no tour of its own (later, if wanted).
- Steps never click or change anything for the user; "Try it" waits for the user to do it.
