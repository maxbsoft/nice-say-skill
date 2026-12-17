/**
 * Repository policy: everything is written in English.
 * Fails if any tracked (or staged) text file contains Cyrillic characters.
 */
import { readFileSync } from "node:fs";

const CYRILLIC = /\p{Script=Cyrillic}/u;
const files = Bun.spawnSync(["git", "ls-files", "--cached", "--others", "--exclude-standard"])
  .stdout.toString()
  .split("\n")
  .filter((f) => f && !f.endsWith(".lock"));

const hits: string[] = [];
for (const file of files) {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue; // deleted in the working tree
  }
  text.split("\n").forEach((line, i) => {
    if (CYRILLIC.test(line)) hits.push(`${file}:${i + 1}: ${line.trim().slice(0, 100)}`);
  });
}

if (hits.length > 0) {
  console.error("✗ Non-English (Cyrillic) text found — the repository is English-only:");
  for (const h of hits) console.error(`  ${h}`);
  process.exit(1);
}
