import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureDirs, getPaths, type Paths } from "../src/config.ts";
import {
  clearQueue,
  enqueue,
  type Job,
  listJobs,
  newJobId,
  pickNext,
  removeJob,
  sortJobs,
} from "../src/queue.ts";

const job = (agent: string, createdAt: number, priority: Job["priority"] = "normal"): Job => ({
  id: newJobId(),
  agent,
  createdAt,
  priority,
  text: `${agent} ${createdAt}`,
});

describe("ordering", () => {
  test("priority first, then FIFO", () => {
    const a = job("A", 1, "low");
    const b = job("B", 2);
    const c = job("C", 3, "high");
    const d = job("D", 0);
    expect(sortJobs([a, b, c, d]).map((j) => j.agent)).toEqual(["C", "D", "B", "A"]);
  });

  test("keeps the last speaker's follow-up together within the window", () => {
    const other = job("B", 1000);
    const mine = job("A", 5000);
    expect(pickNext([other, mine], "A", 15_000)).toBe(mine);
  });

  test("does not jump the queue beyond the continuity window", () => {
    const other = job("B", 1000);
    const mine = job("A", 60_000);
    expect(pickNext([other, mine], "A", 15_000)).toBe(other);
  });

  test("continuity never overrides priority", () => {
    const urgent = job("B", 1000, "high");
    const mine = job("A", 1001);
    expect(pickNext([urgent, mine], "A", 15_000)).toBe(urgent);
  });

  test("empty queue", () => expect(pickNext([], "A", 1000)).toBeUndefined());
});

describe("spool on disk", () => {
  let dir: string;
  let paths: Paths;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "nsay-test-"));
    paths = getPaths({ NSAY_HOME: dir });
    ensureDirs(paths);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("enqueue / list / remove / clear", () => {
    const a = job("A", 2);
    const b = job("B", 1);
    enqueue(paths, a);
    enqueue(paths, b);
    expect(listJobs(paths).map((j) => j.agent)).toEqual(["B", "A"]);
    expect(removeJob(paths, b)).toBe(true);
    expect(removeJob(paths, b)).toBe(false);
    expect(clearQueue(paths)).toHaveLength(1);
    expect(listJobs(paths)).toEqual([]);
  });
});
