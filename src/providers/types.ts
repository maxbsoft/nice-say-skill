export interface SynthesisRequest {
  text: string;
  voice: string;
  lang: string;
  /** Multiplier, 1.0 = normal. */
  speakingRate?: number;
}

export interface SynthesizedAudio {
  data: Uint8Array;
  /** File extension understood by afplay. */
  ext: "mp3" | "wav" | "aiff";
}

export interface VoiceInfo {
  id: string;
  name: string;
  languages: string[];
  description?: string;
  tags?: string[];
}

/**
 * A text-to-speech backend. Implementations must be stateless:
 * the player may call `synthesize` for the next message while the current one plays.
 */
export interface TtsProvider {
  readonly name: string;
  /** Stable string included in the audio cache key (model, engine version...). */
  readonly cacheKey: string;
  synthesize(req: SynthesisRequest): Promise<SynthesizedAudio>;
  listVoices(lang?: string): Promise<VoiceInfo[]>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}
