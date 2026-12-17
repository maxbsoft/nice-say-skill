# 0001. Bun + TypeScript, file queue, single player

- Status: accepted
- Date: 2026-12-16

## Context

We need a `say` replacement for several parallel agents: natural voices, no overlaps or
cut-offs, and it must be clear who is speaking. Agents call the CLI with short commands from
different processes and directories. The provider (Inworld) may change over time.

## Decision

- **Bun + TypeScript, zero runtime dependencies.** Fast CLI startup, `fetch`/`spawn` out of the box,
  easy for agents to read and change. Launched via the `bin/nsay` sh shim, so no build step.
- **File queue** (`queue/*.json`, atomic writes) + **one background player** behind a lock file that
  starts on demand and exits when idle. No persistent daemon, no sockets.
- **`TtsProvider` interface** with Inworld by default and macOS `say` as fallback.
- **Decision logic** (ordering, introduction, voices) lives in pure functions with unit tests.

## Consequences

- No launchd/systemd and no ports; state is inspectable in `~/.local/state/nice-say`.
- The player polls the queue every 250 ms — negligible next to synthesis (~1 s).
- macOS only (`afplay`, `say`). Linux would need another audio player — the extension point is `audio.ts`.
