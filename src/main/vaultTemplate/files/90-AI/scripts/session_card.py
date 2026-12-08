# The opening card of a Claude Code session in a project repo: next step, unfinished work, project rules and
# unprocessed inbox notes, read from this vault. Orkestra asks it for every new session it starts.
import json
import os
import sys
from pathlib import Path

VAULT_DIR = Path(__file__).resolve().parent.parent.parent
PROJECT_NOTE_SUFFIX = " – {{PROJECT_NOTE}}.md"
RULES_NOTE_SUFFIX = " – {{RULES_NOTE}}.md"
DECISION_LOG_SUFFIX = " – {{DECISION_LOG}}.md"
NEXT_STEP_HEADING = "## {{NEXT_STEP}}"
UNFINISHED_HEADING = "## {{UNFINISHED}}"
CORRECTIONS_HEADING = "## {{CORRECTIONS}}"
UPDATED_FIELD = "{{UPDATED_FIELD}}"

# Character budgets keep the card small: it goes into every session in that repo.
NEXT_STEP_BUDGET = 1200
UNFINISHED_BUDGET = 900
RULES_BUDGET = 1500
MAX_INBOX_NOTES = 3


def read_frontmatter(text):
    """Simple `key: value` pairs of the leading --- block; nested YAML is not needed here."""
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        return {}
    fields = {}
    for line in lines[1:]:
        if line.strip() == "---":
            break
        key, separator, value = line.partition(":")
        if separator:
            fields[key.strip()] = value.strip()
    return fields


def repo_path_from_field(repo_field):
    """`repo:` may carry a remark, e.g. `~/Projects/X (old: ~/Desktop/X)`: only the first path counts."""
    first_path = repo_field.split(" (")[0].strip()
    if not first_path:
        return None
    return Path(os.path.expanduser(first_path)).resolve()


def is_inside(folder, repo):
    """macOS paths are case-insensitive, so compare lowercased."""
    folder_text = str(folder).lower()
    repo_text = str(repo).lower()
    return folder_text == repo_text or folder_text.startswith(repo_text + os.sep)


def find_project_note(vault_dir, working_folder):
    """The project note whose `repo:` contains the working folder; the deepest repo wins."""
    best_note = None
    best_depth = -1
    for note in sorted(Path(vault_dir, "10-Projects").glob("*/*" + PROJECT_NOTE_SUFFIX)):
        repo = repo_path_from_field(read_frontmatter(note.read_text(encoding="utf-8")).get("repo", ""))
        if repo is None or not is_inside(working_folder, repo):
            continue
        if len(repo.parts) > best_depth:
            best_note = note
            best_depth = len(repo.parts)
    return best_note


def section_body(text, heading):
    """Lines under the `## ` heading that starts with `heading`, up to the next `## ` heading."""
    collected = []
    inside = False
    for line in text.splitlines():
        if line.startswith("## "):
            if inside:
                break
            inside = line.strip().startswith(heading)
            continue
        if inside:
            collected.append(line)
    return "\n".join(collected).strip()


def clip(text, budget, source_path):
    """Cut at a line boundary so no rule or step is half-shown, and say where the full text is."""
    if len(text) <= budget:
        return text
    kept_lines = []
    used = 0
    for line in text.splitlines():
        if used + len(line) + 1 > budget:
            break
        kept_lines.append(line)
        used += len(line) + 1
    kept_lines.append(f"[cut short, full text: {source_path}]")
    return "\n".join(kept_lines)


def rules_text(rules_note):
    """Project rules without front matter; an empty string when the project has no rules note yet."""
    if not rules_note.exists():
        return ""
    text = rules_note.read_text(encoding="utf-8")
    if text.startswith("---"):
        closing = text.find("\n---", 3)
        if closing != -1:
            text = text[closing + 4:]
    return text.strip()


def unprocessed_inbox_notes(vault_dir, project_name):
    """Inbox session notes of this project are newer than its project note (the round has not merged them yet)."""
    matches = []
    for note in Path(vault_dir, "00-Inbox").glob("*.md"):
        fields = read_frontmatter(note.read_text(encoding="utf-8"))
        if fields.get("type") == "session-note" and fields.get("project", "").lower() == project_name.lower():
            matches.append(note)
    matches.sort(key=lambda note: note.name, reverse=True)  # names start with the date
    return matches[:MAX_INBOX_NOTES]


def correction_protocol(project_name, rules_note):
    return (
        "Corrections: when the user corrects you in this session, or states a lasting preference that only applies "
        f"to this project, add one line right away under `{CORRECTIONS_HEADING}` in `{rules_note}`: "
        "`- <rule> — why: <one sentence> (YYYY-MM-DD)`. Check the existing lines first: merge a similar one, replace "
        "one it contradicts. A one-off request is not a rule; never write passwords, keys or tokens. "
        "No such note yet: create it (front matter: type: project-rules, created, tags, status: active; a link to "
        f"[[{project_name}{PROJECT_NOTE_SUFFIX[:-3]}]]). A preference for every project does not go here: "
        "the evening round takes it from the session note into the user's page for Claude."
    )


def build_card(vault_dir, project_note):
    project_name = project_note.parent.name
    note_text = project_note.read_text(encoding="utf-8")
    last_update = read_frontmatter(note_text).get(UPDATED_FIELD, "unknown")
    rules_note = project_note.parent / (project_name + RULES_NOTE_SUFFIX)
    decision_log = project_note.parent / (project_name + DECISION_LOG_SUFFIX)

    parts = [
        f"# Second-brain opening card: {project_name}",
        f"Source: `{project_note}` (last updated: {last_update}). Read it for details; check the code before relying on it.",
    ]
    if decision_log.exists():
        parts.append(f"Past decisions (in date order, a leading tag marks the user's own): `{decision_log}`")
    next_step = section_body(note_text, NEXT_STEP_HEADING)
    if next_step:
        parts.append(NEXT_STEP_HEADING + "\n" + clip(next_step, NEXT_STEP_BUDGET, project_note))
    unfinished = section_body(note_text, UNFINISHED_HEADING)
    if unfinished:
        parts.append(UNFINISHED_HEADING + "\n" + clip(unfinished, UNFINISHED_BUDGET, project_note))
    rules = rules_text(rules_note)
    if rules:
        parts.append("## Project rules (binding)\n" + clip(rules, RULES_BUDGET, rules_note))
    inbox_notes = unprocessed_inbox_notes(vault_dir, project_name)
    if inbox_notes:
        listed = "\n".join(f"- `{note}`" for note in inbox_notes)
        parts.append("## Notes newer than the project note (not merged yet; read the top one for the latest state)\n" + listed)
    parts.append(correction_protocol(project_name, rules_note))
    return "\n\n".join(parts)


def working_folder_from_hook_input():
    """Claude Code (or Orkestra) sends the session's cwd as JSON on stdin; fall back to the process cwd."""
    try:
        return Path(json.load(sys.stdin)["cwd"]).resolve()
    except (ValueError, KeyError, TypeError):
        return Path.cwd().resolve()


def main():
    # Orkestra asks this script itself for its sessions; a global hook inside them would add the card twice.
    if os.environ.get("ORKESTRA_SESSION"):
        return
    project_note = find_project_note(VAULT_DIR, working_folder_from_hook_input())
    if project_note is not None:
        print(build_card(VAULT_DIR, project_note))


if __name__ == "__main__":
    # A broken card must never block a session from starting: report on stderr and exit cleanly.
    try:
        main()
    except Exception as error:  # noqa: BLE001
        print(f"session_card: {error}", file=sys.stderr)
