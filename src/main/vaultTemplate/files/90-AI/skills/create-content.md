---
type: skill
tags: [skill]
status: active
agent: "[[Content-Creator]]"
trigger: "/create-content <request>"
---
# create-content

**Goal:** Produce ready-to-publish **draft** content from vault knowledge.

## Steps
1. Brief: format, platform, audience, goal, tone, length, CTA. If missing, make reasonable assumptions and state them at the top of the draft.
2. Read voice/tone in [[profile]] (if present) and [[{{FOR_CLAUDE}}]].
3. Find related notes via `70-Wiki/index.md` and list them as sources.
4. Missing facts → run [[research]] (or delegate to Researcher).
5. Outline first (headings/key messages), then draft.
6. Self-edit: strong hook? padding? every claim supported? right length?
7. Save in the project or `30-Resources/Content/YYYY-MM-DD - <Title>.md`, `status: draft`.
8. Back-link source notes. Log.

## Rules
- **Never publish or send.** Drafts only. {{CONTENT_LANGUAGE}} unless asked otherwise.
- For a platform, offer 2 variants (short/long).
