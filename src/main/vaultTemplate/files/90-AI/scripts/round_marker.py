# Records daily-round runs in 90-AI/heartbeats/last-run.json and answers "is the round due now?".
# The round runs once a day, in the morning, for the previous day. The round itself (its first and last step)
# and Podium both ask here, so two rounds never overlap.
import argparse
import json
import os
import sys
from datetime import datetime, timedelta
from pathlib import Path

VAULT_DIR = Path(__file__).resolve().parent.parent.parent
DEFAULT_MARKER = VAULT_DIR / "90-AI" / "heartbeats" / "last-run.json"
DEAD_RUN_AFTER = timedelta(hours=2)  # a "running" round older than this has crashed
# Work often goes on past midnight; before this hour it still belongs to the day that is ending.
MORNING_HOUR = 6


def read_marker(path):
    """The marker dict, or None when the file is missing or not valid JSON."""
    try:
        data = json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return None
    if not isinstance(data, dict) or not isinstance(data.get("evening_round"), dict):
        return None
    return data


def is_running_and_alive(run, now):
    if run.get("status") != "running":
        return False
    try:
        started = datetime.fromisoformat(run["started"])
    except (KeyError, TypeError, ValueError):
        return False
    return now - started < DEAD_RUN_AFTER


def is_due(marker, now, after_hour=MORNING_HOUR):
    """True when the daily round should start now."""
    morning_has_come = now.hour >= after_hour
    if marker is None:
        return morning_has_come
    run = marker["evening_round"]
    today = now.strftime("%Y-%m-%d")
    yesterday = (now - timedelta(days=1)).strftime("%Y-%m-%d")
    if run.get("date") == today:
        if run.get("status") == "ok":
            return False
        return not is_running_and_alive(run, now)
    if run.get("date") == yesterday:
        if run.get("status") == "ok":
            return morning_has_come
        # yesterday's round failed or died: catch up now, whatever the hour
        return not is_running_and_alive(run, now)
    # the last round is older than yesterday: a day was missed, catch up now
    return True


def write_marker(path, run):
    """Writes through a temp file and a rename, so a reader never sees half-written JSON."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = path.with_suffix(".tmp")
    temp_path.write_text(json.dumps({"evening_round": run}, ensure_ascii=False, indent=2) + "\n")
    os.replace(temp_path, path)


def start(path, runner, now):
    write_marker(path, {
        "date": now.strftime("%Y-%m-%d"), "started": now.isoformat(timespec="seconds"),
        "finished": None, "status": "running", "runner": runner,
    })


def finish(path, status, now):
    marker = read_marker(path)
    if marker is None:
        run = {"date": now.strftime("%Y-%m-%d"), "started": None, "runner": "unknown"}
    else:
        run = marker["evening_round"]
    run["finished"] = now.isoformat(timespec="seconds")
    run["status"] = status
    write_marker(path, run)


def parse_args():
    parser = argparse.ArgumentParser(description="Daily-round marker")
    parser.add_argument("command", choices=["due", "start", "finish"])
    parser.add_argument("status", nargs="?", choices=["ok", "failed"], help="for finish")
    parser.add_argument("--runner", choices=["orkestra", "manual"], default="manual")
    parser.add_argument("--after", type=int, default=MORNING_HOUR, help="hour after which today's round is due")
    parser.add_argument("--marker", type=Path, default=DEFAULT_MARKER)
    parser.add_argument("--now", help="ISO time, for tests")
    return parser.parse_args()


def main():
    args = parse_args()
    now = datetime.fromisoformat(args.now) if args.now else datetime.now().astimezone()
    if args.command == "due":
        due = is_due(read_marker(args.marker), now, args.after)
        print("due" if due else "not due")
        return 0 if due else 1
    if args.command == "start":
        start(args.marker, args.runner, now)
        return 0
    finish(args.marker, args.status or "ok", now)
    return 0


if __name__ == "__main__":
    sys.exit(main())
