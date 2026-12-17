import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG, mergeConfig } from "../src/config.ts";
import { type AgentsState, assignSlot, resolveVoice } from "../src/voices.ts";

const H = 3_600_000;

describe("assignSlot", () => {
  test("distinct slots for active agents, stable on repeat", () => {
    const s: AgentsState = {};
    expect(assignSlot(s, "A", 3, 0)).toBe(0);
    expect(assignSlot(s, "B", 3, 1)).toBe(1);
    expect(assignSlot(s, "a", 3, 2)).toBe(0);
    expect(assignSlot(s, "C", 3, 3)).toBe(2);
  });

  test("pool exhausted → reuse least recently seen agent's slot", () => {
    const s: AgentsState = {};
    assignSlot(s, "A", 2, 0);
    assignSlot(s, "B", 2, 10);
    expect(assignSlot(s, "C", 2, 20)).toBe(0);
  });

  test("inactive agents free their slot", () => {
    const s: AgentsState = {};
    assignSlot(s, "A", 2, 0);
    expect(assignSlot(s, "B", 2, 13 * H)).toBe(0);
  });
});

describe("resolveVoice", () => {
  const config = mergeConfig(DEFAULT_CONFIG, {
    voices: { ru: ["R0", "R1"], en: ["E0"] },
    agents: { Frontend: { voice: "Custom" } },
  });
  test("explicit wins", () =>
    expect(resolveVoice({ config, agent: "x", lang: "ru", slot: 0, explicit: "V" })).toBe("V"));
  test("agent override (case-insensitive)", () =>
    expect(resolveVoice({ config, agent: "frontend", lang: "ru", slot: 1 })).toBe("Custom"));
  test("pool by slot, wraps around", () => {
    expect(resolveVoice({ config, agent: "x", lang: "ru", slot: 1 })).toBe("R1");
    expect(resolveVoice({ config, agent: "x", lang: "ru", slot: 2 })).toBe("R0");
  });
  test("unknown language falls back to en pool", () =>
    expect(resolveVoice({ config, agent: "x", lang: "de", slot: 0 })).toBe("E0"));
});
