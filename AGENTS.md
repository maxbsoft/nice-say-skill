# AGENTS.md — rules for working in this repository

This file is the single source of rules for every agent (Claude Code, Codex, Hermes, pi, Antigravity).
`CLAUDE.md` just imports it.

## What this project is

`nsay` is a CLI replacement for macOS `say` with natural voices, a shared queue and agent
self-introduction, plus the `skill/nice-say/SKILL.md` skill that teaches agents how to speak.
The why and how are in `README.md`; internals are in `docs/architecture.md`.

## Stack and commands

TypeScript (strict) + Bun, **no runtime dependencies**. Lint and format: Biome. Types: `tsc`.

| Command | Purpose |
|---|---|
| `bun run setup` | install dev dependencies and git hooks (once) |
| `bun run check` | lint + typecheck + tests — **must be green before every commit** |
| `bun run format` | auto-fix formatting and imports |
| `bun test` | tests only |
| `bun src/cli.ts ...` | run the CLI from source |
| `NSAY_HOME=/tmp/x bun src/cli.ts ...` | run with isolated state (doesn't touch the real queue) |

## Layout

```
bin/nsay              sh shim: finds the repo and runs src/cli.ts with bun
src/cli.ts            argument parsing, commands (say/status/skip/stop/...)
src/player.ts         background player: queue → synthesis (cache, fallback, prefetch) → afplay
src/queue.ts          file-based queue and next-message selection (pure logic + spool)
src/announce.ts       when an agent should introduce itself (pure function)
src/voices.ts         pinning voices to agents
src/text.ts           text prep: markdown cleanup, paragraphs, chunks, markup
src/config.ts         paths (XDG / NSAY_HOME), config, .env, durations
src/lock.ts           single-instance player lock
src/providers/        TTS providers behind the TtsProvider interface (inworld, macos)
skill/nice-say/       the agent skill (SKILL.md)
scripts/install.sh    symlinks the CLI and the skill for every agent
test/                 bun:test, one file per module
docs/                 architecture.md, adr/ — decisions
```

## Code rules

- Keep decision logic in **pure functions** (`pickNext`, `shouldAnnounce`, `assignSlot`,
  `prepareText`) and cover it with tests. I/O stays at the edges (`player.ts`, `cli.ts`).
- A new TTS provider = a new file in `src/providers/` + a branch in `createProvider` + a test with a
  mocked `fetch`. The player and CLI don't depend on any specific provider.
- Tests never hit the network or play audio. State lives only in a temp dir via `NSAY_HOME`.
- No new runtime dependencies without an ADR.
- Comments explain why, not what.
- **Everything in the repository is in English**: code, comments, docs, commit messages, the skill.
  `bun run check` fails on any Cyrillic text (`scripts/check-english.ts`).

## Keep things in sync (common mistake)

When you change CLI flags or behavior, update in the same commit:

1. `HELP` in `src/cli.ts`;
2. `skill/nice-say/SKILL.md` (agents learn only from it);
3. `README.md`;
4. `CHANGELOG.md` → `Unreleased`.

## Commits and branches

- **Conventional Commits** (enforced by `.githooks/commit-msg`): `feat(player): ...`,
  `fix(queue): ...`, `docs(skill): ...`. Details in `CONTRIBUTING.md`.
- One commit = one logical change; `bun run check` is green.
- `main` always works. Larger changes go to `feat/...` / `fix/...` branches.
- Don't commit or push unless the user asked.

## Secrets

- Keys live only in `.env` (gitignored) or `~/.config/nice-say/.env`. The `pre-commit` hook blocks
  `.env` files and lines that look like keys.
- Never print a key in logs, command output or messages.

## Decisions

Significant decisions (stack, queue format, a new provider, changing skill rules) get a new ADR in
`docs/adr/NNNN-title.md` based on `docs/adr/0000-template.md`.
