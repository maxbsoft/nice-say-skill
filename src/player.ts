import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { buildIntro, type LastSpeaker, shouldAnnounce } from "./announce.ts";
import { playFile, sleep } from "./audio.ts";
import { type Config, ensureDirs, type Paths } from "./config.ts";
import { appendHistory, type HistoryStatus, lastSpoken } from "./history.ts";
import { acquireLock, releaseLock } from "./lock.ts";
import { createProvider, type TtsProvider } from "./providers/index.ts";
import { type Job, listJobs, pickNext, removeJob } from "./queue.ts";
import { detectLang, prepareText } from "./text.ts";
import {
  assignSlot,
  findAgentConfig,
  loadAgents,
  poolSize,
  resolveVoice,
  saveAgents,
} from "./voices.ts";

const POLL_MS = 250;
const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const SYNTH_CONCURRENCY = 3;

/** Shared between the player and `nsay skip/stop`. */
export interface Control {
  /** Jobs created at or before this moment must not be spoken. */
  clearedAt?: number;
  /** Abort the remaining segments of this job. */
  skipJobId?: string;
}

export interface Current {
  jobId: string;
  agent: string;
  startedAt: number;
  afplayPid?: number;
}

interface AudioResult {
  file: string;
  provider: string;
  voice: string;
  error?: string;
}

interface PreparedItem {
  audio: Promise<AudioResult>;
  pauseBeforeMs: number;
}

interface Prepared {
  job: Job;
  lang: string;
  voice: string;
  announced: boolean;
  items: PreparedItem[];
}

export function readJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}

export function readControl(paths: Paths): Control {
  return readJson<Control>(paths.controlFile) ?? {};
}

export function writeControl(paths: Paths, patch: Control): void {
  writeFileSync(paths.controlFile, JSON.stringify({ ...readControl(paths), ...patch }));
}

/** Tiny semaphore so a long message doesn't fire 15 parallel TTS requests. */
function limiter(max: number) {
  let active = 0;
  const waiting: Array<() => void> = [];
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= max) await new Promise<void>((r) => waiting.push(r));
    active++;
    try {
      return await fn();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}

export class Player {
  private readonly primary: TtsProvider | undefined;
  private readonly fallback: TtsProvider | undefined;
  private readonly primaryInitError: string | undefined;
  private last: LastSpeaker | undefined;
  private readonly limit = limiter(SYNTH_CONCURRENCY);

  constructor(
    private readonly paths: Paths,
    private readonly config: Config,
    env: NodeJS.ProcessEnv = process.env,
  ) {
    try {
      this.primary = createProvider(config.provider, config, env);
    } catch (err) {
      this.primaryInitError = (err as Error).message;
    }
    if (config.fallback !== "none" && config.fallback !== config.provider) {
      this.fallback = createProvider(config.fallback, config, env);
    }
    const prev = lastSpoken(paths);
    if (prev) this.last = { agent: prev.agent, at: prev.startedAt ?? prev.finishedAt };
  }

  log(message: string): void {
    appendFileSync(this.paths.logFile, `${new Date().toISOString()} ${message}\n`);
  }

  /** Main loop. Runs until idle for `idleExitSeconds`. Caller holds the lock. */
  async run(): Promise<void> {
    let idleSince = Date.now();
    let next: Promise<Prepared | undefined> | undefined;
    for (;;) {
      const prepared = next ? await next : await this.prepareNext();
      next = undefined;
      if (!prepared) {
        if (Date.now() - idleSince > this.config.idleExitSeconds * 1000) return;
        await sleep(POLL_MS);
        continue;
      }
      // Synthesize the following message while this one plays.
      next = this.prepareNext();
      await this.play(prepared);
      idleSince = Date.now();
    }
  }

  /** Take the next job off the queue and start synthesizing it. */
  async prepareNext(): Promise<Prepared | undefined> {
    const now = Date.now();
    const jobs = listJobs(this.paths);
    const live: Job[] = [];
    for (const job of jobs) {
      if (job.expiresAt && job.expiresAt < now) {
        if (removeJob(this.paths, job)) this.record(job, "expired", {});
      } else {
        live.push(job);
      }
    }
    const job = pickNext(live, this.last?.agent, this.config.continuityWindowSeconds * 1000);
    if (!job || !removeJob(this.paths, job)) return undefined;

    try {
      return this.prepare(job, now);
    } catch (err) {
      this.record(job, "failed", { error: (err as Error).message });
      this.log(`prepare ${job.id} failed: ${(err as Error).stack}`);
      return undefined;
    }
  }

  private prepare(job: Job, now: number): Prepared {
    const lang = job.lang ?? detectLang(job.text);
    const agents = loadAgents(this.paths);
    const slot = assignSlot(agents, job.agent, poolSize(this.config), now);
    saveAgents(this.paths, agents);
    const voice = resolveVoice({
      config: this.config,
      agent: job.agent,
      lang,
      slot,
      explicit: job.voice,
    });

    const announced = shouldAnnounce({
      mode: job.announce ?? this.config.announce.mode,
      agent: job.agent,
      last: this.last,
      now,
      forgetAfterMs: this.config.announce.forgetAfterMinutes * 60_000,
    });
    this.last = { agent: job.agent, at: now };

    const segments = prepareText(job.text);
    if (announced) {
      const spoken = findAgentConfig(this.config, job.agent)?.spokenName ?? job.agent;
      const intro = buildIntro(this.config.announce.templates, lang, spoken);
      const first = segments[0];
      if (first?.[0] !== undefined) first[0] = `${intro} <break time="300ms"/> ${first[0]}`;
      else segments.push([intro]);
    }

    const items: PreparedItem[] = [];
    segments.forEach((chunks, segIndex) => {
      chunks.forEach((text, chunkIndex) => {
        items.push({
          pauseBeforeMs: segIndex > 0 && chunkIndex === 0 ? this.config.pauseBetweenSegmentsMs : 0,
          audio: this.limit(() => this.synthesize(text, voice, lang, job.rate)),
        });
      });
    });
    // Avoid unhandled-rejection noise; errors surface when the item is awaited.
    for (const item of items) item.audio.catch(() => {});
    return { job, lang, voice, announced, items };
  }

  /** Synthesize with cache; on primary failure use the fallback provider. */
  private async synthesize(
    text: string,
    voice: string,
    lang: string,
    rate: number | undefined,
  ): Promise<AudioResult> {
    const speakingRate = rate ?? this.config.inworld.speakingRate;
    let primaryError = this.primaryInitError;
    if (this.primary) {
      try {
        return await this.cached(this.primary, { text, voice, lang, speakingRate });
      } catch (err) {
        primaryError = (err as Error).message;
        this.log(`${this.primary.name} failed: ${primaryError}`);
      }
    }
    if (!this.fallback) throw new Error(primaryError ?? "no provider available");
    const fallbackVoice = this.config.macos.voices[lang] ?? this.config.macos.voices.en ?? "";
    const result = await this.cached(this.fallback, {
      text,
      voice: fallbackVoice,
      lang,
      speakingRate,
    });
    return { ...result, error: primaryError };
  }

  private async cached(
    provider: TtsProvider,
    req: { text: string; voice: string; lang: string; speakingRate: number },
  ): Promise<AudioResult> {
    const key = createHash("sha256")
      .update(JSON.stringify([provider.cacheKey, req.voice, req.speakingRate, req.text]))
      .digest("hex")
      .slice(0, 32);
    for (const ext of ["mp3", "wav", "aiff"]) {
      const file = join(this.paths.cacheDir, `${key}.${ext}`);
      if (existsSync(file)) return { file, provider: provider.name, voice: req.voice };
    }
    const audio = await provider.synthesize(req);
    const file = join(this.paths.cacheDir, `${key}.${audio.ext}`);
    writeFileSync(file, audio.data);
    return { file, provider: provider.name, voice: req.voice };
  }

  private async play(p: Prepared): Promise<void> {
    const { job } = p;
    const startedAt = Date.now();
    const current: Current = { jobId: job.id, agent: job.agent, startedAt };
    writeFileSync(this.paths.currentFile, JSON.stringify(current));
    let status: HistoryStatus = "played";
    let provider: string | undefined;
    let voice: string | undefined;
    let error: string | undefined;
    const interrupted = (): HistoryStatus | undefined => {
      const control = readControl(this.paths);
      if (control.clearedAt !== undefined && job.createdAt <= control.clearedAt) return "cleared";
      if (control.skipJobId === job.id) return "skipped";
      return undefined;
    };
    try {
      for (const item of p.items) {
        if (interrupted()) break;
        if (item.pauseBeforeMs > 0) await sleep(item.pauseBeforeMs);
        let result: AudioResult;
        try {
          result = await item.audio;
        } catch (err) {
          status = "failed";
          error = (err as Error).message;
          break;
        }
        provider ??= result.provider;
        voice ??= result.voice;
        if (result.error) {
          status = "fallback";
          error = result.error;
        }
        await playFile(result.file, {
          volume: this.config.volume,
          onStart: (pid) => {
            writeFileSync(this.paths.currentFile, JSON.stringify({ ...current, afplayPid: pid }));
          },
        });
      }
      if (status !== "failed") status = interrupted() ?? status;
    } finally {
      rmSync(this.paths.currentFile, { force: true });
    }
    this.record(job, status, {
      startedAt,
      announced: p.announced,
      voice: voice ?? p.voice,
      lang: p.lang,
      provider,
      error,
    });
  }

  private record(
    job: Job,
    status: HistoryStatus,
    extra: Partial<Parameters<typeof appendHistory>[1]>,
  ): void {
    appendHistory(this.paths, {
      id: job.id,
      agent: job.agent,
      status,
      createdAt: job.createdAt,
      finishedAt: Date.now(),
      chars: job.text.length,
      preview: job.text.slice(0, 80).replace(/\s+/g, " "),
      ...extra,
    });
  }
}

function pruneCache(paths: Paths): void {
  const cutoff = Date.now() - CACHE_MAX_AGE_MS;
  for (const name of readdirSync(paths.cacheDir)) {
    const file = join(paths.cacheDir, name);
    try {
      if (statSync(file).mtimeMs < cutoff) rmSync(file, { force: true });
    } catch {
      // ignore
    }
  }
}

/**
 * Entry point of the background player process. Only one runs at a time (lock file).
 * After releasing the lock we re-check the queue: a job enqueued in the gap between
 * "queue looks empty" and "lock released" would otherwise be orphaned.
 */
export async function runPlayer(paths: Paths, config: Config): Promise<void> {
  ensureDirs(paths);
  pruneCache(paths);
  for (;;) {
    if (!acquireLock(paths.lockFile)) return;
    const player = new Player(paths, config);
    try {
      await player.run();
    } catch (err) {
      player.log(`player crashed: ${(err as Error).stack}`);
    } finally {
      releaseLock(paths.lockFile);
    }
    if (listJobs(paths).length === 0) return;
  }
}
