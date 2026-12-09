# Counts, from the vault's git history, how many notes changed in each fed layer during the last days.
# The weekly review prints this table so a layer that stopped growing shows up within a week.
import argparse
import subprocess
import sys
from datetime import datetime, timedelta
from pathlib import Path

VAULT_DIR = Path(__file__).resolve().parent.parent.parent
NOTES_LAYER = "60-Raw/notes"  # where processed session notes land: the week's input

# Layers the daily round should feed whenever notes come in; their order is the table's order.
FED_LAYERS = [
    NOTES_LAYER,
    "10-Projects",
    "50-Daily",
    "90-AI/memory/episodic",
    "70-Wiki/projects",
    "70-Wiki/concepts",
    "70-Wiki/tech",
    "70-Wiki/me",
]

TABLE_HEADER = "| {{LH_LAYER}} | {{LH_CHANGED}} | {{LH_STATUS}} |"
STALLED = "⚠️ {{LH_STALLED}}"
QUIET_WEEK = "{{LH_QUIET}}"


def first_commit(vault):
    """The commit that set the vault up; it holds every file at once, so it is not activity."""
    output = subprocess.run(
        ["git", "-C", str(vault), "rev-list", "--max-parents=0", "HEAD"],
        capture_output=True, text=True, check=True,
    ).stdout
    return output.split()[0]


def changed_notes(vault, since, layer):
    """The distinct .md files under the layer that some commit since the date touched."""
    after_first_commit = f"{first_commit(vault)}..HEAD"
    output = subprocess.run(
        # core.quotepath=off: otherwise git quotes names with "–" or non-English letters and they don't end in .md
        ["git", "-c", "core.quotepath=off", "-C", str(vault), "log", after_first_commit, f"--since={since}",
         "--name-only", "--format=", "--", layer],
        capture_output=True, text=True, check=True,
    ).stdout
    return {line for line in output.splitlines() if line.endswith(".md")}


def count_changes(vault, since):
    """{layer: number of changed notes} for every fed layer."""
    counts = {}
    for layer in FED_LAYERS:
        counts[layer] = len(changed_notes(vault, since, layer))
    return counts


def stalled_layers(counts):
    """Layers with no change although notes came in. A week without notes is quiet, not stalled."""
    if counts[NOTES_LAYER] == 0:
        return []
    return [layer for layer in FED_LAYERS if counts[layer] == 0]


def render_table(counts):
    stalled = stalled_layers(counts)
    lines = [TABLE_HEADER, "|---|---|---|"]
    for layer in FED_LAYERS:
        if layer in stalled:
            status = STALLED
        elif counts[layer] == 0:
            status = QUIET_WEEK
        else:
            status = "✅"
        lines.append(f"| {layer} | {counts[layer]} | {status} |")
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description="Which vault layers changed in the last days")
    parser.add_argument("--vault", type=Path, default=VAULT_DIR)
    parser.add_argument("--since", help="YYYY-MM-DD; default: 7 days ago")
    args = parser.parse_args()
    since = args.since
    if since is None:
        week_ago = datetime.now().astimezone() - timedelta(days=7)
        since = week_ago.strftime("%Y-%m-%d")
    print(render_table(count_changes(args.vault, since)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
