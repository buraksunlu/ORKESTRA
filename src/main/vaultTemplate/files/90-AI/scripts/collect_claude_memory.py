# Copies Claude Code's own per-project memory files (~/.claude/projects/*/memory/*.md) into 60-Raw/claude-memory/.
# Add-only: a new or changed memory becomes a new dated file; existing copies are never edited. Secrets are redacted.
import argparse
import re
import sys
from datetime import datetime
from pathlib import Path

from secret_patterns import redact

VAULT_DIR = Path(__file__).resolve().parent.parent.parent
DEFAULT_MEMORY_ROOT = Path.home() / ".claude" / "projects"
DEFAULT_RAW_ROOT = VAULT_DIR / "60-Raw" / "claude-memory"
INDEX_FILE_NAME = "MEMORY.md"  # only a list of links to the other files


def is_project_folder(name):
    """Temporary sessions (/private/tmp, /private/var/folders) are throwaway work, not projects."""
    return not (name.startswith("-private-") or name.startswith("-tmp"))


def copy_number(copy_name, date_and_stem):
    """1 for '<date> <stem>.md', N for '<date> <stem>-N.md', None for any other file."""
    match = re.fullmatch(re.escape(date_and_stem) + r"(?:-(\d+))?\.md", copy_name)
    if not match:
        return None
    return int(match.group(1) or 1)


def newest_copy_text(raw_folder, memory_name):
    """The text of the latest copy of this memory file, or None when there is none yet."""
    stem = memory_name[:-3]
    copies = []
    for copy in raw_folder.glob(f"* {stem}*.md"):
        date = copy.name[:10]
        number = copy_number(copy.name, f"{date} {stem}")
        if number is not None:
            copies.append((date, number, copy))
    if not copies:
        return None
    copies.sort()
    return copies[-1][2].read_text()


def free_copy_path(raw_folder, memory_name, today):
    """'<today> name.md', or '<today> name-2.md', '-3'… when today's copy already exists."""
    stem = memory_name[:-3]
    path = raw_folder / f"{today} {memory_name}"
    number = 2
    while path.exists():
        path = raw_folder / f"{today} {stem}-{number}.md"
        number += 1
    return path


def collect(memory_root, raw_root, today):
    """Copies new or changed memory files; returns the paths written (empty list when nothing changed)."""
    if not memory_root.is_dir():
        return []
    written = []
    for memory_dir in sorted(memory_root.glob("*/memory")):
        project_folder = memory_dir.parent.name
        if not is_project_folder(project_folder):
            continue
        for memory_file in sorted(memory_dir.glob("*.md")):
            if memory_file.name == INDEX_FILE_NAME:
                continue
            text = redact(memory_file.read_text(errors="replace"))
            raw_folder = raw_root / project_folder
            if newest_copy_text(raw_folder, memory_file.name) == text:
                continue
            raw_folder.mkdir(parents=True, exist_ok=True)
            copy_path = free_copy_path(raw_folder, memory_file.name, today)
            copy_path.write_text(text)
            written.append(copy_path)
    return written


def write_changes_list(raw_root, written, today):
    """_changes.md: the working list the evening round reads (rewritten on every run)."""
    raw_root.mkdir(parents=True, exist_ok=True)
    lines = [f"# Claude memory changes ({today})", ""]
    if written:
        lines += [f"- {path.relative_to(raw_root)}" for path in written]
    else:
        lines.append("(no changes)")
    (raw_root / "_changes.md").write_text("\n".join(lines) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--memory-root", type=Path, default=DEFAULT_MEMORY_ROOT)
    parser.add_argument("--raw-root", type=Path, default=DEFAULT_RAW_ROOT)
    args = parser.parse_args()
    today = datetime.now().strftime("%Y-%m-%d")
    if not args.memory_root.is_dir():
        print(f"{args.memory_root} not found; Claude memory step skipped")
        return 0
    written = collect(args.memory_root, args.raw_root, today)
    write_changes_list(args.raw_root, written, today)
    print(f"{len(written)} new or changed memory files copied")
    return 0


if __name__ == "__main__":
    sys.exit(main())
