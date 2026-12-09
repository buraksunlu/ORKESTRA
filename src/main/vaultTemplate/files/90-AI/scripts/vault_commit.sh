#!/bin/sh
# Commits every change in the vault with the given message, so any AI write can be undone.
# Usage: vault_commit.sh "<message>" [vault_dir]. Always exits 0: it must never break the caller.

message="$1"
script_dir="$(cd "$(dirname "$0")" && pwd)"
vault_dir="${2:-$(cd "$script_dir/../.." && pwd)}"

if [ -z "$message" ]; then
  echo "vault_commit: no message given, nothing committed"
  exit 0
fi

cd "$vault_dir" || { echo "vault_commit: vault folder not found"; exit 0; }
git rev-parse --git-dir >/dev/null 2>&1 || { echo "vault_commit: not a git repo"; exit 0; }

git add -A

# Nothing staged: no empty commits.
if git diff --cached --quiet; then
  exit 0
fi

# On Windows python3 may be only the Microsoft Store's stub, and Python answers as `python`.
py=python3
"$py" --version >/dev/null 2>&1 || py=python

# Only the added lines are checked; a secret must never enter the history.
# 90-AI/scripts/ is skipped: the scanner holds secret-shaped patterns on purpose.
if git diff --cached --unified=0 -- . ':(exclude)90-AI/scripts' | grep '^+' | "$py" "$script_dir/secret_patterns.py" --check; then
  git commit -q -m "$message" && echo "vault_commit: committed \"$message\""
else
  git reset -q
  echo "vault_commit: secret found in staged changes, commit skipped (fix the note, then run again)"
fi
exit 0
