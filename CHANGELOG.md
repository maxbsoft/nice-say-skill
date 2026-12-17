# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versioning: [SemVer](https://semver.org/).

## [Unreleased]

## [0.1.0] — 2026-12-16

### Added
- `nsay` CLI: message queue with priorities (`--urgent`, `-p low`) and time-to-live (`--ttl`).
- Background player with a single-instance lock: messages from different agents never overlap or get cut off.
- Inworld TTS provider (`inworld-tts-2`) with fallback to macOS `say`.
- A pinned voice per agent and automatic self-introduction when the speaker changes.
- Back-to-back messages from the same agent are kept together (continuity window).
- Prefetch of the next message during playback; audio cache.
- Commands: `status`, `skip`, `stop`, `history`, `voices`, `doctor`, `config`.
- `nice-say` skill for Claude Code, Codex, Hermes, pi, Antigravity, and `scripts/install.sh`.
- Repository policy checks: Conventional Commits hook, secret guard, English-only check (`bun run check:english`).
