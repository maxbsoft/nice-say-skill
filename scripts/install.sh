#!/bin/sh
# Install nsay for the current user:
#   1. ~/.local/bin/nsay              -> <repo>/bin/nsay
#   2. ~/.agents/skills/nice-say      -> <repo>/skill/nice-say   (canonical; Codex, pi read it)
#   3. per-agent links                -> ~/.agents/skills/nice-say (Claude Code, Hermes, Antigravity)
# Idempotent. Never overwrites a real (non-symlink) directory. `--uninstall` removes the links.
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BIN_DIR="${NSAY_BIN_DIR:-$HOME/.local/bin}"
CANONICAL="$HOME/.agents/skills/nice-say"
# "<agent home>:<skills dir>" — linked only if the agent home exists.
AGENTS="$HOME/.claude:$HOME/.claude/skills
$HOME/.hermes:$HOME/.hermes/skills
$HOME/.gemini/antigravity:$HOME/.gemini/antigravity/skills"

say_step() { printf '  %s\n' "$*"; }

link() { # link <target> <path>
  if [ -e "$2" ] && [ ! -L "$2" ]; then
    say_step "skip $2 (exists and is not a symlink)"
    return
  fi
  mkdir -p "$(dirname "$2")"
  ln -sfn "$1" "$2"
  say_step "$2 -> $1"
}

unlink_ours() { # remove a symlink only if it points to us
  if [ -L "$1" ]; then
    case "$(readlink "$1")" in
      "$ROOT"/* | "$CANONICAL") rm "$1" && say_step "removed $1" ;;
    esac
  fi
}

if [ "${1:-}" = "--uninstall" ]; then
  echo "Uninstalling nice-say links"
  unlink_ours "$BIN_DIR/nsay"
  echo "$AGENTS" | while IFS=: read -r home dir; do unlink_ours "$dir/nice-say"; done
  unlink_ours "$CANONICAL"
  exit 0
fi

echo "Installing nice-say from $ROOT"
command -v bun >/dev/null 2>&1 || [ -x /opt/homebrew/bin/bun ] || {
  echo "bun is required: https://bun.sh" >&2
  exit 1
}
link "$ROOT/bin/nsay" "$BIN_DIR/nsay"
link "$ROOT/skill/nice-say" "$CANONICAL"
echo "$AGENTS" | while IFS=: read -r home dir; do
  [ -d "$home" ] && link "$CANONICAL" "$dir/nice-say"
done

case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) echo "NOTE: add $BIN_DIR to PATH" ;;
esac
if [ -z "${INWORLD_API_KEY:-}" ] && [ ! -f "$HOME/.config/nice-say/.env" ] && [ ! -f "$ROOT/.env" ]; then
  echo "NOTE: set INWORLD_API_KEY in ~/.config/nice-say/.env (see .env.example)"
fi
echo "Done. Try: nsay doctor"
