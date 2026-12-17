# Architecture

```mermaid
flowchart LR
  A1[agent 1: nsay -a Frontend] -->|job.json| Q[(queue/)]
  A2[agent 2: nsay -a Backend] -->|job.json| Q
  A1 -. no live player .-> P
  Q --> P[player: single process, lock]
  P -->|pickNext| S[synthesis: cache → Inworld → say fallback]
  S --> F[afplay]
  P --> H[(history.jsonl)]
  C[nsay skip/stop] -->|control.json + kill afplay| P
```

## Message flow

1. `nsay` builds a `Job` (agent, text, priority, ttl...) and atomically writes it to
   `~/.local/state/nice-say/queue/<rank>-<ts>-<id>.json` (tmp + rename). The file name defines the order.
2. If there's no live player (`player.lock` with a PID), `nsay` starts `cli.ts __player` as a
   detached process and exits immediately.
3. The player loops: drops expired jobs (`--ttl`), picks the next one via `pickNext`, decides on
   the introduction (`shouldAnnounce`), pins a voice (`assignSlot`), splits the text into paragraphs
   and chunks (`prepareText`) and starts synthesis (up to 3 in parallel).
4. While the current message plays, the next one is already being synthesized (prefetch).
5. Chunks are played with `afplay` in order, with a pause between paragraphs. The outcome is
   appended to `history.jsonl`.
6. After `idleExitSeconds` of idling, the player exits. After releasing the lock it re-checks the
   queue so a message that arrived at that exact moment isn't lost.

## Key decisions

| Decision | Why |
|---|---|
| File queue instead of a socket daemon | No service to keep alive; survives crashes; easy to debug (`ls`, `cat`). |
| One player behind a lock file (O_EXCL + PID check) | Guarantees "never two voices at once"; stale locks are reclaimed. |
| Introduction is decided in the player, not the CLI | Only the player knows the real playback order. |
| A voice is pinned per agent (`agents.json`) | Telling agents apart by ear is easier than by name; the name is a backup. |
| 15 s continuity window | An agent's multi-call thought isn't split by someone else; reordering stays bounded. |
| Providers behind `TtsProvider` | Inworld now; ElevenLabs and local models later without touching the player. |
| Fallback to the system `say` | A robot voice beats a lost message about a blocker. |

## On-disk state

| Path | What |
|---|---|
| `~/.config/nice-say/config.json`, `.env` | config and keys |
| `~/.local/state/nice-say/queue/` | pending messages |
| `…/history.jsonl` | what was spoken (status, voice, intro, error) |
| `…/agents.json` | agent → voice slot |
| `…/player.lock`, `current.json`, `control.json` | player PID, what's playing, skip/stop commands |
| `…/player.log` | player errors |
| `~/.cache/nice-say/` | audio cache (7 days) |

Everything can be relocated with `NSAY_HOME` (tests) or `XDG_*`.

## Future ideas

- ElevenLabs and local providers (Piper, Kokoro, XTTS).
- Streaming synthesis for long messages (faster first sound).
- Queue digest: when many messages pile up, speak a summary instead of all of them.
- Quiet hours and an "urgent only" mode.
