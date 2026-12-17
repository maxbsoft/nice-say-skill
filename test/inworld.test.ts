import { describe, expect, test } from "bun:test";
import { InworldProvider } from "../src/providers/inworld.ts";
import { ProviderError } from "../src/providers/types.ts";

function mockFetch(responses: Array<() => Response>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error("unexpected call");
    return next();
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const make = (fetchImpl: typeof fetch) =>
  new InworldProvider({ apiKey: "KEY", model: "inworld-tts-2", timeoutMs: 1000, fetchImpl });

describe("InworldProvider", () => {
  test("sends the right request and decodes audio", async () => {
    const { impl, calls } = mockFetch([
      () => Response.json({ audioContent: Buffer.from("abc").toString("base64") }),
    ]);
    const audio = await make(impl).synthesize({ text: "Hello", voice: "Dmitry", lang: "ru" });
    expect(Buffer.from(audio.data).toString()).toBe("abc");
    expect(audio.ext).toBe("mp3");
    const call = calls[0];
    if (!call) throw new Error("fetch was not called");
    expect(call.url).toBe("https://api.inworld.ai/tts/v1/voice");
    expect((call.init.headers as Record<string, string>).Authorization).toBe("Basic KEY");
    const body = JSON.parse(String(call.init.body));
    expect(body).toMatchObject({ text: "Hello", voiceId: "Dmitry", modelId: "inworld-tts-2" });
  });

  test("retries once on 5xx", async () => {
    const { impl, calls } = mockFetch([
      () => new Response("boom", { status: 503 }),
      () => Response.json({ audioContent: "AA==" }),
    ]);
    await make(impl).synthesize({ text: "x", voice: "v", lang: "en" });
    expect(calls).toHaveLength(2);
  });

  test("does not retry auth errors", async () => {
    const { impl, calls } = mockFetch([() => new Response("nope", { status: 401 })]);
    await expect(make(impl).synthesize({ text: "x", voice: "v", lang: "en" })).rejects.toThrow(
      ProviderError,
    );
    expect(calls).toHaveLength(1);
  });

  test("requires an api key", () => {
    expect(() => new InworldProvider({ apiKey: "", model: "m", timeoutMs: 1 })).toThrow();
  });
});
