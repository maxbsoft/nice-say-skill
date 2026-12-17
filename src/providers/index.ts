import type { Config } from "../config.ts";
import { InworldProvider } from "./inworld.ts";
import { MacosSayProvider } from "./macos.ts";
import type { TtsProvider } from "./types.ts";

export type { SynthesisRequest, SynthesizedAudio, TtsProvider, VoiceInfo } from "./types.ts";
export { ProviderError } from "./types.ts";

/** Single place that maps config → provider. Add new backends (ElevenLabs, local models) here. */
export function createProvider(
  name: Config["provider"],
  config: Config,
  env: NodeJS.ProcessEnv = process.env,
): TtsProvider {
  switch (name) {
    case "inworld":
      return new InworldProvider({
        apiKey: env.INWORLD_API_KEY ?? "",
        model: config.inworld.model,
        timeoutMs: config.inworld.timeoutMs,
      });
    case "macos":
      return new MacosSayProvider();
    default:
      throw new Error(`Unknown provider: ${String(name)}`);
  }
}
