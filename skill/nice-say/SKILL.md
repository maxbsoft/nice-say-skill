---
name: nice-say
description: Speak to the user out loud with a natural human voice via the `nsay` CLI (queued, never overlaps other agents, per-agent voices, automatic self-introduction). Use instead of macOS `say` whenever the user asks, in any language, to voice / speak / read aloud / announce results, says they are tired of reading, or when voice mode is already on in this session.
---

# nice-say — talking to the user out loud

The user runs 5–10 agents at once. They do **not** read long answers — they listen.
Your job: deliver the essence **without filler**, **without losing important details and decisions**,
and make it obvious **which agent is speaking**.

Always use `nsay`. **Never** call the system `say` — it sounds robotic, overlaps other agents
and gets cut off.

## Voice mode

- The user asks you to voice things / talk to them / says they're tired of reading →
  **voice mode is on for the rest of the session** (until they say stop). Confirm briefly, by voice.
- The user asks to voice one specific thing → voice only that.
- Keep writing the normal text answer in the terminal. Voice is a **digest on top of the text**,
  not a replacement. Full details, paths, commands and code stay in the text.

## How to call it

```bash
nsay -a "<Name>" <<'EOF'
First thought — the main point in one sentence.

Second paragraph — a pause before it is added automatically.
EOF
```

- The command **returns immediately** (the message joins a shared queue). Don't wait and don't
  use `--wait` unless you really must block until speech ends.
- Messages from all agents play **one at a time** — never overlapping, never cut off.
- Use a heredoc with a quoted `'EOF'` so quotes and `$` in the text don't break.

### Agent name (`-a`) — required

Pick a name **once at the start** and pass it **unchanged on every call**:
- 1–3 words, easy to pronounce, distinguishes you from other agents: project and/or role.
  Examples: "Frontend", "Payments backend", "Research", "Mobile", "Reviewer".
- Not "Claude", "Agent" or "Assistant" — every agent is called that.
- Write the name the way it should sound, in the language you speak to the user.

**Don't introduce yourself in the text.** `nsay` prepends "<Name>." automatically when needed:
when another agent spoke before you, or after a long silence. When you speak back-to-back,
no name is added. Every agent gets its own stable voice.

### Priority and lifetime

| Situation | Flags |
|---|---|
| You need the user's decision, you're blocked, something broke | `--urgent` |
| Normal task result, important finding | (none) |
| Interim progress that will go stale | `-p low --ttl 3m` |

`--urgent` does not interrupt current speech; it puts the message first in line. Don't overuse it.

## When to speak, when to stay quiet

Speak when:
- a task is finished (the result);
- you **need a decision** or confirmation from the user;
- you hit an error or blocker you can't resolve yourself;
- you found something that changes the plan;
- in a long task — occasional progress (no more than once every few minutes, `-p low --ttl`).

Stay quiet:
- about every step, tool call or file you read;
- when there is nothing new to say;
- to repeat what you already said.

One complete message = **one** `nsay` call. Don't split a thought into several calls in a row.

## Message structure

1. **Main point first.** Result or status: "Done: payments work, tests are green."
2. **Decision, if needed — explicit.** "I need your decision: …". Options briefly (2–3 max),
   plus **your recommendation**: "I'd go with the first, because …".
3. **Important details** — 1–3 short paragraphs: what changed, risks, what's not done.
4. **Where to look** — if there's more: "The rest is in the terminal."

Length: usually 2–5 sentences, at most ~60 seconds of speech (~800 characters).
If it's longer, cut it — the full version is in the text anyway.

## Write for the ear, not the eye

- **No markdown**: no `**`, `#`, dash lists, tables or backticks.
  Need a list? Say it: "Three things. First… Second… Third…".
- **No code, paths, URLs, hashes, IDs or long numbers.** Instead of `src/payments/stripe.ts:142`
  say "in the payments module, in the webhook handler". Instead of `a3f9c21` say "the last commit".
- **Short sentences**, one idea per sentence, subject first.
- **Human numbers**: "about two seconds", "forty percent", "three files".
- **Speak the user's language.** When that isn't English, write English technical terms the way
  they're pronounced in that language (transliterate), so the voice doesn't stumble.
  Letter-by-letter acronyms (API, CI, SQL) are fine, but don't pile them up.

## Pauses, emphasis, intonation

- A **blank line** between paragraphs = a natural pause. This is the main tool:
  separate result, decision and details into paragraphs.
- A pause inside a sentence before something important: `<break time="500ms"/>`
  (300 ms – 1.5 s, sparingly, no more than 3–4 per message).
- **Emphasis on one word** — CAPITALS: "This does NOT break the old API". One or two per message, max.
- Intonation — an English tag in square brackets before the phrase, rarely and only when it helps:
  `[say calmly]`, `[say with urgency]`, `[say cheerfully]`. Normal messages don't need it.

## Examples

Bad (filler, markdown, paths, self-introduction):

```
Hi! This is Claude. **So**, I analyzed `src/api/users.ts` and changed 3 places:
- added validation
- fixed the type on line 42
```

Good — result + decision:

```bash
nsay -a "Backend" --urgent <<'EOF'
Sign-up is fixed, tests pass.

I need your decision: should old users with an empty email be deleted or flagged? <break time="400ms"/> I'd flag them, so nothing is lost.

Details and the list of affected places are in the terminal.
EOF
```

Good — short progress that's fine to drop:

```bash
nsay -a "Research" -p low --ttl 3m "Finished reading the docs, moving on to comparing the three options."
```

## Controls (when the user asks)

- `nsay status` — what's playing and what's queued.
- `nsay skip` — skip the current message.
- `nsay stop` — go silent and clear the queue (only when the user asks!).
- `nsay history` — what was spoken recently (who, which voice, whether it was introduced).
- `nsay doctor` — check the key and provider if there's no sound.

If `nsay` is missing or fails, say so in text and do **not** silently switch to the system `say`;
`nsay` already falls back to the system voice by itself when the provider is unavailable.
