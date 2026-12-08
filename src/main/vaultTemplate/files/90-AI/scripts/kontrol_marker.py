# Records runs of the weekly check (the kontrol skill) in 90-AI/heartbeats/kontrol.json and answers "is it due?".
# Orkestra asks `due` and starts the check; the weekly review asks too, so the check runs once a week.
# It waits for external disks (repos under /Volumes) so it can read their git history, but not forever.
import argparse
import json
import sys
from datetime import date, datetime, timedelta
from pathlib import Path

from round_marker import is_running_and_alive, read_marker
from session_card import PROJECT_NOTE_SUFFIX, read_frontmatter, repo_path_from_field

VAULT_DIR = Path(__file__).resolve().parent.parent.parent
DEFAULT_STATE = VAULT_DIR / "90-AI" / "heartbeats" / "kontrol.json"
DEFAULT_ROUND_MARKER = VAULT_DIR / "90-AI" / "heartbeats" / "last-run.json"
DUE_AFTER_DAYS = 7
# After this many days the check runs even with a disk missing: a stale note is worse than a half-blind check.
STOP_WAITING_FOR_DISKS_AFTER_DAYS = 14
# A started check that did not finish (it failed or was stopped) is not retried for this long.
RETRY_AFTER = timedelta(hours=24)


def read_state(path):
    try:
        data = json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def write_state(path, state):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(json.dumps(state, indent=2) + "\n")


def days_since_last_check(state, today):
    """Never checked counts as just due: it may still wait for the disks."""
    try:
        return (today - date.fromisoformat(state["last_done"])).days
    except (KeyError, TypeError, ValueError):
        return DUE_AFTER_DAYS


def missing_disk_repos(vault_dir):
    """Project repos on an external disk (/Volumes/...) that are not reachable now."""
    missing = []
    for note in sorted(Path(vault_dir, "10-Projects").glob("*/*" + PROJECT_NOTE_SUFFIX)):
        repo = repo_path_from_field(read_frontmatter(note.read_text(encoding="utf-8")).get("repo", ""))
        if repo is not None and str(repo).startswith("/Volumes/") and not repo.exists():
            missing.append(note.parent.name)
    return missing


def due_reason(state, round_marker, vault_dir, now):
    """None when the check is due, otherwise why not."""
    try:
        if now - datetime.fromisoformat(state["last_attempt"]) < RETRY_AFTER:
            return "last attempt less than 24 hours ago"
    except (KeyError, TypeError, ValueError):
        pass
    if round_marker and is_running_and_alive(round_marker["evening_round"], now):
        return "the evening round is running"
    days = days_since_last_check(state, now.date())
    if days < DUE_AFTER_DAYS:
        return f"last check {days} days ago"
    missing = missing_disk_repos(vault_dir)
    if missing and days < STOP_WAITING_FOR_DISKS_AFTER_DAYS:
        return "waiting for a disk: " + ", ".join(missing)
    return None


def main():
    parser = argparse.ArgumentParser(description="Is the weekly check due? Records its runs.")
    parser.add_argument("command", choices=["due", "start", "done"])
    parser.add_argument("--state", default=DEFAULT_STATE)
    parser.add_argument("--round-marker", default=DEFAULT_ROUND_MARKER)
    arguments = parser.parse_args()

    now = datetime.now().astimezone()
    state = read_state(arguments.state)
    if arguments.command == "due":
        reason = due_reason(state, read_marker(arguments.round_marker), VAULT_DIR, now)
        print("due" if reason is None else f"not due: {reason}")
        return 0 if reason is None else 1
    if arguments.command == "start":
        state["last_attempt"] = now.isoformat()
    else:
        state["last_done"] = now.date().isoformat()
    write_state(arguments.state, state)
    return 0


if __name__ == "__main__":
    sys.exit(main())
