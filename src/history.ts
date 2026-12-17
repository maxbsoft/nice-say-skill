import { appendFileSync, existsSync, readFileSync } from "node:fs";
import type { Paths } from "./config.ts";

export type HistoryStatus = "played" | "fallback" | "failed" | "skipped" | "expired" | "cleared";

export interface HistoryEntry {
  id: string;
  agent: string;
  status: HistoryStatus;
  createdAt: number;
  finishedAt: number;
  startedAt?: number;
  announced?: boolean;
  voice?: string;
  provider?: string;
  lang?: string;
  chars?: number;
  preview?: string;
  error?: string;
}

/** Statuses that mean the user actually heard (at least part of) the message. */
export const SPOKEN: ReadonlySet<HistoryStatus> = new Set(["played", "fallback", "skipped"]);

export function appendHistory(paths: Paths, entry: HistoryEntry): void {
  appendFileSync(paths.historyFile, `${JSON.stringify(entry)}\n`);
}

/** Read the last `limit` entries. History is small (one line per message), so a full read is fine. */
export function readHistory(paths: Paths, limit = 50): HistoryEntry[] {
  if (!existsSync(paths.historyFile)) return [];
  const lines = readFileSync(paths.historyFile, "utf8").trim().split("\n").filter(Boolean);
  const out: HistoryEntry[] = [];
  for (const line of lines.slice(-limit)) {
    try {
      out.push(JSON.parse(line) as HistoryEntry);
    } catch {
      // ignore corrupted line
    }
  }
  return out;
}

export function lastSpoken(paths: Paths): HistoryEntry | undefined {
  return readHistory(paths, 200)
    .reverse()
    .find((e) => SPOKEN.has(e.status));
}

export function findEntry(paths: Paths, id: string): HistoryEntry | undefined {
  return readHistory(paths, 500).find((e) => e.id === id);
}
