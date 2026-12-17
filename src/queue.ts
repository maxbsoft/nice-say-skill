import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AnnounceMode, Paths, Priority } from "./config.ts";

/** A message waiting to be spoken. One job = one coherent message from one agent. */
export interface Job {
  id: string;
  createdAt: number;
  agent: string;
  text: string;
  priority: Priority;
  lang?: string;
  voice?: string;
  announce?: AnnounceMode;
  /** Drop instead of speaking if not started by this time (epoch ms). */
  expiresAt?: number;
  rate?: number;
  cwd?: string;
}

export const PRIORITY_RANK: Record<Priority, number> = { high: 0, normal: 1, low: 2 };

export function newJobId(): string {
  return randomBytes(4).toString("hex");
}

/** File names sort lexicographically into play order: priority, then time. */
export function jobFileName(job: Job): string {
  const ts = String(job.createdAt).padStart(15, "0");
  return `${PRIORITY_RANK[job.priority]}-${ts}-${job.id}.json`;
}

/** Atomic write (tmp + rename) so the player never reads a half-written job. */
export function enqueue(paths: Paths, job: Job): void {
  const name = jobFileName(job);
  const tmp = join(paths.queueDir, `.${name}.tmp`);
  writeFileSync(tmp, JSON.stringify(job));
  renameSync(tmp, join(paths.queueDir, name));
}

export function listJobs(paths: Paths): Job[] {
  let names: string[];
  try {
    names = readdirSync(paths.queueDir);
  } catch {
    return [];
  }
  const jobs: Job[] = [];
  for (const name of names.filter((n) => n.endsWith(".json") && !n.startsWith(".")).sort()) {
    try {
      jobs.push(JSON.parse(readFileSync(join(paths.queueDir, name), "utf8")) as Job);
    } catch {
      // vanished between readdir and read (taken/cleared) or corrupted: skip
    }
  }
  return jobs;
}

export function removeJob(paths: Paths, job: Job): boolean {
  try {
    rmSync(join(paths.queueDir, jobFileName(job)));
    return true;
  } catch {
    return false;
  }
}

export function clearQueue(paths: Paths): Job[] {
  const jobs = listJobs(paths);
  for (const job of jobs) removeJob(paths, job);
  return jobs;
}

export function sortJobs(jobs: Job[]): Job[] {
  return [...jobs].sort(
    (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.createdAt - b.createdAt,
  );
}

/**
 * Choose the next job. Normally strict priority + FIFO, with one tweak:
 * if the agent that spoke last has another message of the same priority enqueued
 * within `continuityMs` of the head of the queue, play it first. This keeps an
 * agent's multi-part update together instead of interleaving speakers (and
 * re-announcing) — while never reordering by more than a few seconds.
 */
export function pickNext(
  jobs: Job[],
  lastAgent: string | undefined,
  continuityMs: number,
): Job | undefined {
  const sorted = sortJobs(jobs);
  const head = sorted[0];
  if (!head || !lastAgent || sameAgent(head.agent, lastAgent)) return head;
  const follow = sorted.find(
    (j) =>
      sameAgent(j.agent, lastAgent) &&
      j.priority === head.priority &&
      j.createdAt - head.createdAt <= continuityMs,
  );
  return follow ?? head;
}

export function agentKey(agent: string): string {
  return agent.trim().toLowerCase();
}

export function sameAgent(a: string, b: string): boolean {
  return agentKey(a) === agentKey(b);
}
