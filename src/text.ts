/**
 * Text preparation for speech: language detection, markdown cleanup,
 * splitting into paragraphs (segments) and provider-sized chunks.
 */

/** Inworld non-streaming limit is 2000 UTF-16 units; keep headroom for the intro. */
export const MAX_CHUNK_CHARS = 1800;

/** Rough language detection: enough to pick between Cyrillic and Latin voice pools. */
export function detectLang(text: string): string {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length === 0) return "en";
  const cyrillic = letters.filter((ch) => /\p{Script=Cyrillic}/u.test(ch)).length;
  return cyrillic / letters.length >= 0.3 ? "ru" : "en";
}

/**
 * Strip markdown/noise that sounds bad when read aloud.
 * Agents are told not to send markdown, but we stay defensive.
 * SSML `<break .../>` tags and `[steering]` tags are preserved.
 */
export function cleanForSpeech(input: string): string {
  return (
    input
      .replace(/\r\n?/g, "\n")
      // fenced code blocks are never worth reading aloud
      .replace(/```[\s\S]*?```/g, " ")
      // inline code: keep the content, drop backticks
      .replace(/`([^`]*)`/g, "$1")
      // markdown links: keep the label
      .replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)]*\)/g, "$1")
      // bare URLs
      .replace(/https?:\/\/\S+/g, "")
      // headings, quotes, list markers at line start
      .replace(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+•][ \t]+|\d+[.)][ \t]+)/gm, "")
      // bold / italic / strike markers
      .replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
      .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,!?:;]|$)/g, "$1$2")
      // tables and horizontal rules
      .replace(/^[ \t]*\|?[ \t]*:?-{3,}.*$/gm, "")
      .replace(/[ \t]*\|[ \t]*/g, ", ")
      // collapse spaces, keep paragraph breaks
      .replace(/[ \t]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

/** Paragraphs separated by blank lines become separate segments with a pause between. */
export function splitSegments(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((s) => s.replace(/\s*\n\s*/g, " ").trim())
    .filter((s) => s.length > 0);
}

/** Split an over-long segment on sentence boundaries, then on spaces as a last resort. */
export function chunkText(text: string, max = MAX_CHUNK_CHARS): string[] {
  if (text.length <= max) return [text];
  const sentences = text.match(/[^.!?…]+(?:[.!?…]+["»”)]*\s*|$)/g) ?? [text];
  const chunks: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if ((current + sentence).length <= max) {
      current += sentence;
      continue;
    }
    if (current.trim()) chunks.push(current.trim());
    if (sentence.length <= max) {
      current = sentence;
      continue;
    }
    // a single huge "sentence": hard-wrap on whitespace
    current = "";
    for (const word of sentence.split(/\s+/)) {
      if (`${current} ${word}`.length > max && current) {
        chunks.push(current.trim());
        current = word;
      } else {
        current = current ? `${current} ${word}` : word;
      }
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

/** Full pipeline: raw agent text → ordered list of speakable chunks grouped by paragraph. */
export function prepareText(raw: string): string[][] {
  return splitSegments(cleanForSpeech(raw)).map((seg) => chunkText(seg));
}

/** Inworld allows at most 20 `<break>` tags per request; drop the excess. */
export function limitBreaks(text: string, max = 20): string {
  let n = 0;
  return text.replace(/<break\b[^>]*\/?>/gi, (tag) => (++n <= max ? tag : " "));
}

/** For engines without markup support: `<break>` → macOS `[[slnc N]]`, steering tags removed. */
export function toMacosSay(text: string): string {
  return text
    .replace(/<break\s+time\s*=\s*["']?(\d+(?:\.\d+)?)(ms|s)["']?\s*\/?>/gi, (_m, n, unit) => {
      const ms = unit.toLowerCase() === "s" ? Number(n) * 1000 : Number(n);
      return ` [[slnc ${Math.round(ms)}]] `;
    })
    .replace(/<[^>]+>/g, " ")
    .replace(/\[(?!\[)[^\]]*\](?!\])/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Turn an identifier like "wf-mobile_api" into something pronounceable. */
export function humanizeName(name: string): string {
  return name
    .replace(/[-_.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
