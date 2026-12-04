# Finds and redacts secrets (API keys, tokens, passwords, connection strings) in text.
# Used by vault_commit.sh (blocks commits) and collect_claude_memory.py (redacts copies).
import re
import sys

# Each pattern targets the shape of a real secret, not words like "şifre" or "token",
# so ordinary notes that talk about secrets are not blocked.
SECRET_PATTERNS = {
    "anthropic-or-openai-key": re.compile(r"\bsk-[A-Za-z0-9_-]{20,}"),
    "github-token": re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}"),
    "aws-access-key": re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    "slack-token": re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}"),
    "private-key-block": re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    # "password: x", "PASSWORD=x", "şifre: x" with a value right after it.
    "password-assignment": re.compile(r"(?i)\b(password|passwd|pwd|şifre|parola)\s*[:=]\s*\S+"),
    # scheme://user:password@host
    "connection-string": re.compile(r"\b[a-z][a-z0-9+.-]*://(?P<user>[^\s/:@]+):(?P<password>[^\s/@]+)@[^\s/]+"),
}


def is_dev_default(match):
    """True for docker-compose style defaults (guest:guest, notify:notify): documentation, not a secret."""
    groups = match.groupdict()
    return "user" in groups and groups["user"] == groups["password"]


def real_matches(pattern, text):
    """The pattern's matches in the text, without dev defaults."""
    return [match for match in pattern.finditer(text) if not is_dev_default(match)]


def find_secrets(text):
    """Returns the names of the secret patterns that match the text (empty list = clean)."""
    found = []
    for name, pattern in SECRET_PATTERNS.items():
        if real_matches(pattern, text):
            found.append(name)
    return found


def redact(text):
    """Replaces every secret match with [REDACTED] and keeps the rest of the text."""
    for pattern in SECRET_PATTERNS.values():
        text = pattern.sub(lambda match: match.group(0) if is_dev_default(match) else "[REDACTED]", text)
    return text


def main():
    if sys.argv[1:] != ["--check"]:
        print("usage: secret_patterns.py --check  (reads text on stdin)")
        return 2
    found = find_secrets(sys.stdin.read())
    if found:
        print("secret patterns found: " + ", ".join(found))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
