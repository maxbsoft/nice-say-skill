# Contributing

## Setup

```bash
bun run setup      # bun install + git config core.hooksPath .githooks
```

Hooks:
- `pre-commit` — blocks `.env` files and keys, runs `bun run check` (English-only check + lint + typecheck + tests);
- `commit-msg` — enforces Conventional Commits.

## Commits — Conventional Commits

```
<type>(<scope>): <summary>

<body: why, not what — optional>

<footer: BREAKING CHANGE: ..., Refs: ...>
```

- `summary` — imperative mood, ≤ 72 characters, no trailing period.
- **Types:** `feat` (new behavior), `fix` (bug), `docs`, `refactor` (no behavior change),
  `perf`, `test`, `build` (dependencies, build), `ci`, `style` (formatting), `chore` (routine), `revert`.
- **Scopes:** `cli`, `player`, `queue`, `tts` (providers), `skill`, `config`, `docs`, `repo`.
- Breaking CLI or queue-format change: `feat(cli)!: ...` + `BREAKING CHANGE:` in the footer.

Examples:

```
feat(tts): add ElevenLabs provider
fix(player): record skipped status when afplay is killed
docs(skill): explain when to use --urgent
refactor(queue): extract pickNext into pure function
```

## Branches

- `main` — always green and working.
- Features and fixes — `feat/<short>`, `fix/<short>`; merge via squash or rebase, linear history.

## Pre-commit checklist

- [ ] `bun run check` is green.
- [ ] New logic is covered by a test.
- [ ] CLI flags/behavior changed → `HELP`, `SKILL.md`, `README.md` updated.
- [ ] `CHANGELOG.md` → `Unreleased` entry (for `feat`, `fix`, breaking changes).
- [ ] Significant decision → ADR in `docs/adr/`.
- [ ] Everything is written in English.

## Releases

[SemVer](https://semver.org). To release: move `Unreleased` into a new version in `CHANGELOG.md`,
bump `version` in `package.json`, commit `chore(release): vX.Y.Z`, tag `vX.Y.Z`.
