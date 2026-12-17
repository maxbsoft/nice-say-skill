import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { Config, Paths } from "./config.ts";
import { agentKey } from "./queue.ts";

export interface AgentRecord {
  name: string;
  slot: number;
  lastSeen: number;
}

export type AgentsState = Record<string, AgentRecord>;

/** Agents seen within this window keep their voice reserved. */
const ACTIVE_WINDOW_MS = 12 * 60 * 60 * 1000;

export function loadAgents(paths: Paths): AgentsState {
  if (!existsSync(paths.agentsFile)) return {};
  try {
    return JSON.parse(readFileSync(paths.agentsFile, "utf8")) as AgentsState;
  } catch {
    return {};
  }
}

export function saveAgents(paths: Paths, state: AgentsState): void {
  writeFileSync(paths.agentsFile, JSON.stringify(state, null, 2));
}

/**
 * Give each agent a stable voice slot, distinct from other recently active agents
 * while the pool allows. Mutates `state`.
 */
export function assignSlot(
  state: AgentsState,
  agent: string,
  poolSize: number,
  now: number,
): number {
  const key = agentKey(agent);
  const existing = state[key];
  if (existing) {
    existing.lastSeen = now;
    existing.name = agent;
    return existing.slot;
  }
  const active = Object.values(state).filter((a) => now - a.lastSeen < ACTIVE_WINDOW_MS);
  const used = new Set(active.map((a) => a.slot % Math.max(poolSize, 1)));
  let slot = 0;
  while (used.has(slot) && slot < poolSize) slot++;
  if (slot >= poolSize) {
    // pool exhausted: reuse the slot of the least recently seen agent
    const lru = [...active].sort((a, b) => a.lastSeen - b.lastSeen)[0];
    slot = lru ? lru.slot : 0;
  }
  state[key] = { name: agent, slot, lastSeen: now };
  return slot;
}

export function poolSize(config: Config): number {
  return Math.max(1, ...Object.values(config.voices).map((p) => p.length));
}

/** Explicit flag → per-agent config → slot in the language pool → first pool voice. */
export function resolveVoice(input: {
  config: Config;
  agent: string;
  lang: string;
  slot: number;
  explicit?: string;
}): string {
  if (input.explicit) return input.explicit;
  const override = findAgentConfig(input.config, input.agent)?.voice;
  if (override) return override;
  const pool = input.config.voices[input.lang] ?? input.config.voices.en ?? [];
  const voice = pool[input.slot % Math.max(pool.length, 1)];
  if (!voice) throw new Error(`No voices configured for language "${input.lang}"`);
  return voice;
}

export function findAgentConfig(config: Config, agent: string) {
  const key = agentKey(agent);
  const match = Object.entries(config.agents).find(([name]) => agentKey(name) === key);
  return match?.[1];
}
