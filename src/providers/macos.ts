import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { toMacosSay } from "../text.ts";
import {
  ProviderError,
  type SynthesisRequest,
  type SynthesizedAudio,
  type TtsProvider,
  type VoiceInfo,
} from "./types.ts";

/** Built-in macOS `say`. Robotic, but offline and always available — used as fallback. */
export class MacosSayProvider implements TtsProvider {
  readonly name = "macos";
  readonly cacheKey = "macos-say";

  async synthesize(req: SynthesisRequest): Promise<SynthesizedAudio> {
    const dir = mkdtempSync(join(tmpdir(), "nsay-"));
    const out = join(dir, "out.aiff");
    try {
      const args = ["say", "-o", out];
      if (req.voice) args.push("-v", req.voice);
      if (req.speakingRate && req.speakingRate !== 1) {
        args.push("-r", String(Math.round(175 * req.speakingRate)));
      }
      args.push("--", toMacosSay(req.text));
      const proc = Bun.spawn(args, { stdout: "ignore", stderr: "pipe" });
      const code = await proc.exited;
      if (code !== 0) {
        const err = await new Response(proc.stderr).text();
        throw new ProviderError(`say exited with ${code}: ${err.trim()}`, false);
      }
      return { data: readFileSync(out), ext: "aiff" };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  async listVoices(lang?: string): Promise<VoiceInfo[]> {
    const proc = Bun.spawn(["say", "-v", "?"], { stdout: "pipe" });
    const text = await new Response(proc.stdout).text();
    const voices: VoiceInfo[] = [];
    for (const line of text.split("\n")) {
      const m = line.match(/^(.+?)\s{2,}([a-z]{2})[_-]([A-Z]{2})\s+#\s*(.*)$/);
      if (!m?.[1] || !m[2]) continue;
      if (lang && m[2] !== lang) continue;
      voices.push({ id: m[1].trim(), name: m[1].trim(), languages: [m[2]], description: m[4] });
    }
    return voices;
  }
}
