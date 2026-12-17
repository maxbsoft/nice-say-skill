# nice-say

A replacement for macOS `say` built for AI agents: **natural voices** (Inworld TTS), **a shared
queue** (agents never talk over or cut each other off), **a distinct voice per agent** and
**smart self-introduction** ("Frontend." — only when it's unclear who is speaking).
Ships as the `nsay` CLI plus the `nice-say` skill for Claude Code, Codex, Hermes, pi and Antigravity.

## Why

With 5–10 agents running in parallel you can't read everything, and `say`:
- sounds robotic (especially in non-English languages);
- overlaps when two agents speak at the same time;
- cuts off unfinished messages;
- gives no clue which agent is talking.

`nsay` fixes all of that, and the skill teaches agents to write **for the ear**: main point first,
decisions explicit, details short, no markdown or file paths.

## Install

Requirements: macOS, [Bun](https://bun.sh) ≥ 1.1, an [Inworld](https://platform.inworld.ai) API key.

```bash
git clone https://github.com/maxbsoft/nice-say-skill.git && cd nice-say-skill
bun run setup                 # dependencies + git hooks
mkdir -p ~/.config/nice-say
echo 'INWORLD_API_KEY=<base64 key>' > ~/.config/nice-say/.env   # or .env in the repo root
bun run install:local         # nsay in ~/.local/bin + the skill for every agent
nsay doctor
```

`install:local` creates symlinks (idempotent; `sh scripts/install.sh --uninstall` removes them):

| Path | For |
|---|---|
| `~/.local/bin/nsay` | the CLI |
| `~/.agents/skills/nice-say` | canonical location (Codex, pi and others following the Agent Skills standard) |
| `~/.claude/skills/nice-say` | Claude Code |
| `~/.hermes/skills/nice-say` | Hermes |
| `~/.gemini/antigravity/skills/nice-say` | Antigravity |

## Usage

```bash
nsay -a "Frontend" "Build passed, tests are green."
nsay -a "Backend" --urgent <<'EOF'
The migration is ready.

I need your decision: ship now or after the release? I'd wait.
EOF
nsay -a "Research" -p low --ttl 3m "Reading the docs."
```

Telling an agent "voice everything from now on" is enough — the skill kicks in by itself.

| Command | What it does |
|---|---|
| `nsay status` | what's playing, what's queued |
| `nsay skip` | skip the current message |
| `nsay stop` | go silent and clear the queue |
| `nsay history` | what was spoken: agent, voice, intro, errors |
| `nsay voices --lang en` | provider voices (`*` = in the pool) |
| `nsay doctor` | check key, provider, audio |
| `nsay config` / `config init` | paths and config / write the default config |
| `nsay --dry-run ...` | show how the text will be split, without speaking |

A blank line in the text is a pause. `<break time="500ms"/>`, CAPITALS for emphasis and
intonation tags like `[say calmly]` are supported (Inworld TTS-2).

## How it works

- **Queue** — files in `~/.local/state/nice-say/queue/`. A single background player (lock file)
  plays them by priority, then FIFO. `nsay` returns immediately.
- **Continuity** — if an agent sends several messages in a row (within 15 s), they play together,
  without other agents cutting in.
- **Introduction** — the agent's name is spoken when another agent spoke before it, or after more
  than 20 minutes of silence.
- **Voices** — each agent is pinned to its own voice from the language's pool (male and female alternate).
- **Prefetch** — the next message is synthesized while the current one plays.
- **Fallback** — if Inworld is unavailable, the system voice speaks instead; nothing is lost.
  Audio is cached (`~/.cache/nice-say`, 7 days).

More: [docs/architecture.md](docs/architecture.md).

## Configuration

`~/.config/nice-say/config.json` (optional; `nsay config init` writes the defaults):

```json
{
  "inworld": { "model": "inworld-tts-2" },
  "voices": { "en": ["Dennis", "Joy", "Oliver"] },
  "agents": { "Frontend": { "voice": "Clive" } },
  "announce": { "forgetAfterMinutes": 20 }
}
```

Models: `inworld-tts-2` (best quality, intonation tags) or `inworld-tts-2-flash` (faster and
cheaper, no intonation tags).

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md). In short: `bun run check`
before committing, Conventional Commits, changes go into `CHANGELOG.md`.
