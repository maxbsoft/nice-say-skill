import type { AnnounceMode } from "./config.ts";
import { sameAgent } from "./queue.ts";

export interface LastSpeaker {
  agent: string;
  /** When that agent's message was (or started being) spoken, epoch ms. */
  at: number;
}

/**
 * Should the agent say who it is before the message?
 *
 * auto rules — introduce only when the listener could be confused:
 *  - nobody spoke yet (fresh session)                 → yes
 *  - previous message came from a different agent     → yes
 *  - same agent, but silence longer than forgetAfter  → yes (context is lost)
 *  - same agent continuing                            → no
 */
export function shouldAnnounce(input: {
  mode: AnnounceMode;
  agent: string;
  last: LastSpeaker | undefined;
  now: number;
  forgetAfterMs: number;
}): boolean {
  if (input.mode === "always") return true;
  if (input.mode === "never") return false;
  const { last } = input;
  if (!last) return true;
  if (!sameAgent(last.agent, input.agent)) return true;
  return input.now - last.at > input.forgetAfterMs;
}

export function buildIntro(
  templates: Record<string, string>,
  lang: string,
  spokenName: string,
): string {
  const template = templates[lang] ?? templates.en ?? "{name}.";
  return template.replaceAll("{name}", spokenName);
}
