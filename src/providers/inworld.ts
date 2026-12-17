import { limitBreaks } from "../text.ts";
import {
  ProviderError,
  type SynthesisRequest,
  type SynthesizedAudio,
  type TtsProvider,
  type VoiceInfo,
} from "./types.ts";

const API_BASE = "https://api.inworld.ai/tts/v1";

export interface InworldOptions {
  apiKey: string;
  model: string;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
}

/** Inworld TTS (https://docs.inworld.ai). Key is the Base64 "Basic" credential from the portal. */
export class InworldProvider implements TtsProvider {
  readonly name = "inworld";
  readonly cacheKey: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly opts: InworldOptions) {
    if (!opts.apiKey) throw new ProviderError("INWORLD_API_KEY is not set", false);
    this.cacheKey = `inworld:${opts.model}`;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  private headers(): Record<string, string> {
    return {
      Authorization: `Basic ${this.opts.apiKey}`,
      "Content-Type": "application/json",
    };
  }

  async synthesize(req: SynthesisRequest): Promise<SynthesizedAudio> {
    const body = {
      text: limitBreaks(req.text),
      voiceId: req.voice,
      modelId: this.opts.model,
      audioConfig: {
        audioEncoding: "MP3",
        speakingRate: req.speakingRate ?? 1.0,
      },
    };
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await this.request(body);
      } catch (err) {
        lastError = err;
        if (err instanceof ProviderError && !err.retryable) throw err;
      }
    }
    throw lastError instanceof Error ? lastError : new ProviderError(String(lastError), true);
  }

  private async request(body: unknown): Promise<SynthesizedAudio> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${API_BASE}/voice`, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.opts.timeoutMs),
      });
    } catch (err) {
      throw new ProviderError(`Inworld request failed: ${(err as Error).message}`, true);
    }
    if (!res.ok) {
      const detail = (await res.text().catch(() => "")).slice(0, 300);
      const retryable = res.status === 429 || res.status >= 500;
      throw new ProviderError(`Inworld HTTP ${res.status}: ${detail}`, retryable);
    }
    const json = (await res.json()) as { audioContent?: string };
    if (!json.audioContent) throw new ProviderError("Inworld response has no audioContent", true);
    return { data: Buffer.from(json.audioContent, "base64"), ext: "mp3" };
  }

  async listVoices(lang?: string): Promise<VoiceInfo[]> {
    const qs = lang ? `?filter=${encodeURIComponent(`language=${lang}`)}` : "";
    const res = await this.fetchImpl(`${API_BASE}/voices${qs}`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(this.opts.timeoutMs),
    });
    if (!res.ok) throw new ProviderError(`Inworld HTTP ${res.status}: ${await res.text()}`, false);
    const json = (await res.json()) as {
      voices?: Array<{
        voiceId: string;
        displayName: string;
        languages: string[];
        description?: string;
        tags?: string[];
      }>;
    };
    return (json.voices ?? []).map((v) => ({
      id: v.voiceId,
      name: v.displayName,
      languages: v.languages,
      description: v.description,
      tags: v.tags,
    }));
  }
}
