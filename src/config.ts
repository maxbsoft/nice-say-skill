import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export const REPO_ROOT = resolve(import.meta.dir, "..");

export type Priority = "high" | "normal" | "low";
export type AnnounceMode = "auto" | "always" | "never";

export interface Paths {
  configDir: string;
  configFile: string;
  envFile: string;
  stateDir: string;
  queueDir: string;
  historyFile: string;
  agentsFile: string;
  lockFile: string;
  currentFile: string;
  controlFile: string;
  logFile: string;
  cacheDir: string;
}

/** Resolve all on-disk locations. `NSAY_HOME` overrides everything (used by tests). */
export function getPaths(env: NodeJS.ProcessEnv = process.env): Paths {
  const home = env.NSAY_HOME;
  const configDir = home
    ? join(home, "config")
    : join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "nice-say");
  const stateDir = home
    ? join(home, "state")
    : join(env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "nice-say");
  const cacheDir = home
    ? join(home, "cache")
    : join(env.XDG_CACHE_HOME || join(homedir(), ".cache"), "nice-say");
  return {
    configDir,
    configFile: join(configDir, "config.json"),
    envFile: join(configDir, ".env"),
    stateDir,
    queueDir: join(stateDir, "queue"),
    historyFile: join(stateDir, "history.jsonl"),
    agentsFile: join(stateDir, "agents.json"),
    lockFile: join(stateDir, "player.lock"),
    currentFile: join(stateDir, "current.json"),
    controlFile: join(stateDir, "control.json"),
    logFile: join(stateDir, "player.log"),
    cacheDir,
  };
}

export function ensureDirs(paths: Paths): void {
  for (const dir of [paths.configDir, paths.stateDir, paths.queueDir, paths.cacheDir]) {
    mkdirSync(dir, { recursive: true });
  }
}

export interface Config {
  /** Primary TTS provider. */
  provider: "inworld" | "macos";
  /** Used when the primary provider fails, so a message is never silently lost. */
  fallback: "macos" | "none";
  inworld: {
    model: string;
    speakingRate: number;
    timeoutMs: number;
  };
  /** Voice pools per language; each agent gets a stable, distinct slot. */
  voices: Record<string, string[]>;
  macos: { voices: Record<string, string> };
  /** Per-agent overrides, keyed by agent name (case-insensitive). */
  agents: Record<string, { voice?: string; spokenName?: string }>;
  announce: {
    mode: AnnounceMode;
    /** Re-introduce the same agent after this much silence. */
    forgetAfterMinutes: number;
    /** `{name}` is replaced with the agent's spoken name. */
    templates: Record<string, string>;
  };
  /** Silence between paragraphs of one message. */
  pauseBetweenSegmentsMs: number;
  /** Same-agent messages enqueued within this window are played back-to-back. */
  continuityWindowSeconds: number;
  /** Player process exits after being idle this long. */
  idleExitSeconds: number;
  /** afplay volume, 0..1 (afplay accepts up to 255; we clamp). */
  volume: number;
}

export const DEFAULT_CONFIG: Config = {
  provider: "inworld",
  fallback: "macos",
  inworld: {
    model: "inworld-tts-2",
    speakingRate: 1.0,
    timeoutMs: 30_000,
  },
  voices: {
    ru: ["Dmitry", "Elena", "Lev", "Oksana", "Yegor", "Polina", "Arkady", "Tamara", "Stepan"],
    en: ["Dennis", "Joy", "Oliver", "Dana", "Clive", "Winifred", "Derek", "Maggie", "Duncan"],
  },
  macos: { voices: { ru: "Milena", en: "Samantha" } },
  agents: {},
  announce: {
    mode: "auto",
    forgetAfterMinutes: 20,
    templates: { ru: "{name}.", en: "{name} here." },
  },
  pauseBetweenSegmentsMs: 450,
  continuityWindowSeconds: 15,
  idleExitSeconds: 60,
  volume: 1,
};

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Merge user config over defaults. Arrays and scalars replace; objects merge. */
export function mergeConfig<T>(base: T, override: DeepPartial<T> | undefined): T {
  if (!isPlainObject(override)) return base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    const current = out[key];
    out[key] = isPlainObject(current) && isPlainObject(value) ? mergeConfig(current, value) : value;
  }
  return out as T;
}

export function loadConfig(paths: Paths): Config {
  if (!existsSync(paths.configFile)) return DEFAULT_CONFIG;
  try {
    const raw = JSON.parse(readFileSync(paths.configFile, "utf8")) as DeepPartial<Config>;
    return mergeConfig(DEFAULT_CONFIG, raw);
  } catch (err) {
    throw new Error(`Invalid config at ${paths.configFile}: ${(err as Error).message}`);
  }
}

/** Minimal dotenv parser: KEY=VALUE, optional quotes, `#` comments. */
export function parseDotenv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m?.[1]) continue;
    let value = m[2] ?? "";
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, "");
    out[m[1]] = value;
  }
  return out;
}

/**
 * Load secrets without overriding real env vars.
 * Order: process env → ~/.config/nice-say/.env → <repo>/.env
 */
export function loadEnv(paths: Paths, env: NodeJS.ProcessEnv = process.env): void {
  for (const file of [paths.envFile, join(REPO_ROOT, ".env")]) {
    if (!existsSync(file)) continue;
    for (const [k, v] of Object.entries(parseDotenv(readFileSync(file, "utf8")))) {
      if (env[k] === undefined || env[k] === "") env[k] = v;
    }
  }
}

/** Parse "90s", "10m", "1h", "500ms" or bare seconds into milliseconds. */
export function parseDuration(input: string): number {
  const m = input.trim().match(/^(\d+(?:\.\d+)?)\s*(ms|s|m|h)?$/);
  if (!m?.[1]) throw new Error(`Invalid duration: "${input}" (use e.g. 90s, 10m, 1h)`);
  const n = Number(m[1]);
  const unit = m[2] ?? "s";
  const mult = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 }[unit] ?? 1000;
  return Math.round(n * mult);
}
