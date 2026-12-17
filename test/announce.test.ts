import { describe, expect, test } from "bun:test";
import { buildIntro, shouldAnnounce } from "../src/announce.ts";

const MIN = 60_000;
const base = { mode: "auto" as const, agent: "Frontend", now: 100 * MIN, forgetAfterMs: 20 * MIN };

describe("shouldAnnounce (auto)", () => {
  test("first message ever", () => expect(shouldAnnounce({ ...base, last: undefined })).toBe(true));
  test("different agent spoke last", () =>
    expect(shouldAnnounce({ ...base, last: { agent: "Backend", at: 99 * MIN } })).toBe(true));
  test("same agent continuing", () =>
    expect(shouldAnnounce({ ...base, last: { agent: "frontend", at: 95 * MIN } })).toBe(false));
  test("same agent after long silence", () =>
    expect(shouldAnnounce({ ...base, last: { agent: "Frontend", at: 70 * MIN } })).toBe(true));
});

describe("shouldAnnounce (forced)", () => {
  const last = { agent: "Frontend", at: 99 * MIN };
  test("always", () => expect(shouldAnnounce({ ...base, mode: "always", last })).toBe(true));
  test("never", () =>
    expect(shouldAnnounce({ ...base, mode: "never", last: undefined })).toBe(false));
});

test("buildIntro uses language template with fallback to en", () => {
  const t = { ru: "{name}.", en: "{name} here." };
  expect(buildIntro(t, "ru", "Frontend")).toBe("Frontend.");
  expect(buildIntro(t, "de", "Front")).toBe("Front here.");
});
