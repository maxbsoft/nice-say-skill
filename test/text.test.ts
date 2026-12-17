import { describe, expect, test } from "bun:test";
import {
  chunkText,
  cleanForSpeech,
  detectLang,
  humanizeName,
  limitBreaks,
  prepareText,
  splitSegments,
  toMacosSay,
} from "../src/text.ts";

/** A pseudo-word of `n` Cyrillic letters (U+0430..U+044F), to exercise script detection. */
const cyrillicWord = (n: number, offset = 0) =>
  Array.from({ length: n }, (_, i) => String.fromCodePoint(0x0430 + ((i + offset) % 32))).join("");

describe("detectLang", () => {
  test("cyrillic text → ru", () =>
    expect(detectLang(`${cyrillicWord(6)} ${cyrillicWord(5, 7)}, ${cyrillicWord(4, 3)}`)).toBe(
      "ru",
    ));
  test("latin text → en", () => expect(detectLang("Build passed")).toBe("en"));
  test("cyrillic text with a few latin terms → ru", () =>
    expect(
      detectLang(`${cyrillicWord(8)} API ${cyrillicWord(6, 2)} Vercel ${cyrillicWord(7)}`),
    ).toBe("ru"));
  test("no letters → en", () => expect(detectLang("123 !!!")).toBe("en"));
});

describe("cleanForSpeech", () => {
  test("drops code blocks, markdown, urls", () => {
    const out = cleanForSpeech(
      "## Summary\n\n**Done**, see `src/cli.ts` and https://example.com\n\n```ts\nx()\n```\n- item",
    );
    expect(out).toBe("Summary\n\nDone, see src/cli.ts and\n\nitem");
  });
  test("keeps markdown link label", () => {
    expect(cleanForSpeech("open [the docs](https://docs.x.io/a)")).toBe("open the docs");
  });
  test("preserves break and steering tags", () => {
    const s = 'Heads up <break time="500ms"/> [say calmly] all good';
    expect(cleanForSpeech(s)).toBe(s);
  });
});

describe("segments and chunks", () => {
  test("blank lines split segments, single newlines join", () => {
    expect(splitSegments("a\nb\n\n\nc")).toEqual(["a b", "c"]);
  });
  test("short text is one chunk", () => expect(chunkText("Hello.")).toEqual(["Hello."]));
  test("long text splits on sentences under the limit", () => {
    const text = "This is a sentence. ".repeat(200);
    const chunks = chunkText(text, 300);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(300);
    expect(chunks.join(" ").replace(/\s+/g, " ")).toBe(text.trim().replace(/\s+/g, " "));
  });
  test("a huge sentence without punctuation is hard-wrapped", () => {
    const chunks = chunkText("word ".repeat(500), 100);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(100);
  });
  test("prepareText groups chunks by paragraph", () => {
    expect(prepareText("One.\n\nTwo.")).toEqual([["One."], ["Two."]]);
  });
});

describe("markup helpers", () => {
  test("limitBreaks keeps at most N", () => {
    const s = '<break time="1s"/>'.repeat(5);
    expect(limitBreaks(s, 2).match(/<break/g)?.length).toBe(2);
  });
  test("toMacosSay converts breaks and strips steering", () => {
    expect(toMacosSay('Hello <break time="1.5s"/> [say calmly] world')).toBe(
      "Hello [[slnc 1500]] world",
    );
  });
  test("humanizeName", () => expect(humanizeName("wf-mobile_api")).toBe("wf mobile api"));
});
