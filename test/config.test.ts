import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG, mergeConfig, parseDotenv, parseDuration } from "../src/config.ts";
import { acquireLock, livePlayerPid, releaseLock } from "../src/lock.ts";

describe("parseDuration", () => {
  test.each([
    ["90", 90_000],
    ["90s", 90_000],
    ["5m", 300_000],
    ["1h", 3_600_000],
    ["500ms", 500],
    ["1.5m", 90_000],
  ])("%s", (input, ms) => expect(parseDuration(input)).toBe(ms));
  test("rejects garbage", () => expect(() => parseDuration("soon")).toThrow());
});

test("parseDotenv", () => {
  expect(parseDotenv('A=1\n# c\nexport B="two words"\nC=x # tail\nbad line')).toEqual({
    A: "1",
    B: "two words",
    C: "x",
  });
});

test("mergeConfig: objects merge, arrays replace", () => {
  const merged = mergeConfig(DEFAULT_CONFIG, { inworld: { model: "m" }, voices: { ru: ["X"] } });
  expect(merged.inworld.model).toBe("m");
  expect(merged.inworld.timeoutMs).toBe(DEFAULT_CONFIG.inworld.timeoutMs);
  expect(merged.voices.ru).toEqual(["X"]);
  expect(merged.voices.en).toEqual(DEFAULT_CONFIG.voices.en);
});

describe("lock", () => {
  test("exclusive, reclaims stale", () => {
    const dir = mkdtempSync(join(tmpdir(), "nsay-lock-"));
    const file = join(dir, "player.lock");
    try {
      expect(acquireLock(file)).toBe(true);
      expect(livePlayerPid(file)).toBe(process.pid);
      expect(acquireLock(file)).toBe(false);
      releaseLock(file);
      expect(livePlayerPid(file)).toBeUndefined();
      // stale lock from a dead pid
      expect(acquireLock(file, 999_999)).toBe(true);
      expect(acquireLock(file)).toBe(true);
      releaseLock(file);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
