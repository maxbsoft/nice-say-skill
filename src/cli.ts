#!/usr/bin/env bun
import { spawn } from "node:child_process";
import { existsSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { sleep } from "./audio.ts";
import {
  type AnnounceMode,
  DEFAULT_CONFIG,
  ensureDirs,
  getPaths,
  loadConfig,
  loadEnv,
  type Paths,
  type Priority,
  parseDuration,
  REPO_ROOT,
} from "./config.ts";
import { findEntry, type HistoryEntry, readHistory } from "./history.ts";
import { isAlive, livePlayerPid } from "./lock.ts";
import { type Current, readJson, runPlayer, writeControl } from "./player.ts";
import { createProvider } from "./providers/index.ts";
import { clearQueue, enqueue, type Job, listJobs, newJobId, sortJobs } from "./queue.ts";
import { detectLang, humanizeName, prepareText } from "./text.ts";

const VERSION = (
  JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as {
    version: string;
  }
).version;

const COMMANDS = new Set([
  "say",
  "status",
  "queue",
  "skip",
  "stop",
  "history",
  "voices",
  "doctor",
  "config",
  "help",
  "version",
  "__player",
]);

const HELP = `nsay ${VERSION} — human-sounding, queued text-to-speech for AI agents

Usage:
  nsay [options] <text...>        queue a message (returns immediately)
  echo "text" | nsay [options]    read the message from stdin
  nsay <command>

Message options:
  -a, --agent <name>      who is speaking (default: $NSAY_AGENT or current folder name)
  -p, --priority <p>      high | normal | low (default: normal)
  -u, --urgent            shortcut for --priority high
      --ttl <dur>         drop if not started within e.g. 90s, 5m (good for progress updates)
      --announce <mode>   auto | always | never — say the agent name first (default: auto)
  -v, --voice <id>        force a voice (default: stable per-agent voice)
  -l, --lang <code>       ru | en ... (default: auto-detect)
  -r, --rate <n>          speaking rate 0.5–1.5 (values > 5 are treated as say-style wpm)
  -f, --file <path>       read text from a file ("-" = stdin)
  -w, --wait              block until the message has been spoken
  -q, --quiet             print nothing on success
      --dry-run           show how the text will be split, don't speak

Commands:
  status                  player state, current message and queue
  skip                    stop the current message, continue with the queue
  stop                    clear the queue and stop speaking
  history [-n N]          recently spoken messages
  voices [--lang ru]      list provider voices
  doctor                  check key, provider, audio
  config [init]           show paths and effective config / write a default config
  help | version

Blank lines split a message into parts with a short pause between them.
To speak a word that is also a command, use: nsay say status`;

function fail(message: string, code = 1): never {
  process.stderr.write(`nsay: ${message}\n`);
  process.exit(code);
}

function defaultAgent(): string {
  return process.env.NSAY_AGENT?.trim() || humanizeName(basename(process.cwd())) || "agent";
}

function parseRate(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) fail(`invalid rate: ${raw}`);
  const rate = n > 5 ? n / 175 : n; // macOS say uses words per minute (~175 normal)
  return Math.min(Math.max(rate, 0.5), 1.5);
}

async function readStdin(): Promise<string> {
  return await new Response(Bun.stdin.stream()).text();
}

function ensurePlayer(paths: Paths): void {
  if (livePlayerPid(paths.lockFile) !== undefined) return;
  const log = openSync(paths.logFile, "a");
  const child = spawn(process.execPath, [join(import.meta.dir, "cli.ts"), "__player"], {
    detached: true,
    stdio: ["ignore", log, log],
    env: process.env,
  });
  child.unref();
}

async function waitFor(paths: Paths, id: string, timeoutMs: number): Promise<HistoryEntry> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const entry = findEntry(paths, id);
    if (entry) return entry;
    await sleep(300);
  }
  fail(`timed out waiting for message ${id}`, 2);
}

async function cmdSay(argv: string[], paths: Paths): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      agent: { type: "string", short: "a" },
      priority: { type: "string", short: "p" },
      urgent: { type: "boolean", short: "u" },
      ttl: { type: "string" },
      announce: { type: "string" },
      voice: { type: "string", short: "v" },
      lang: { type: "string", short: "l" },
      rate: { type: "string", short: "r" },
      file: { type: "string", short: "f" },
      wait: { type: "boolean", short: "w" },
      quiet: { type: "boolean", short: "q" },
      "dry-run": { type: "boolean" },
    },
  });

  let text: string;
  if (values.file && values.file !== "-") text = readFileSync(values.file, "utf8");
  else if (positionals.length > 0) text = positionals.join(" ");
  else if (values.file === "-" || !process.stdin.isTTY) text = await readStdin();
  else fail("nothing to say (pass text, --file or pipe stdin). See: nsay help");
  if (!text.trim()) fail("empty message");

  const priority = (values.urgent ? "high" : (values.priority ?? "normal")) as Priority;
  if (!["high", "normal", "low"].includes(priority)) fail(`invalid priority: ${priority}`);
  const announce = values.announce as AnnounceMode | undefined;
  if (announce && !["auto", "always", "never"].includes(announce)) {
    fail(`invalid --announce: ${announce}`);
  }

  const now = Date.now();
  const job: Job = {
    id: newJobId(),
    createdAt: now,
    agent: values.agent?.trim() || defaultAgent(),
    text,
    priority,
    lang: values.lang,
    voice: values.voice,
    announce,
    expiresAt: values.ttl ? now + parseDuration(values.ttl) : undefined,
    rate: parseRate(values.rate),
    cwd: process.cwd(),
  };

  if (values["dry-run"]) {
    const segments = prepareText(text);
    console.log(
      `agent: ${job.agent}\nlang: ${job.lang ?? detectLang(text)}\npriority: ${priority}`,
    );
    segments.forEach((chunks, i) => {
      for (const c of chunks) console.log(`[${i + 1}] ${c}`);
    });
    return;
  }

  enqueue(paths, job);
  ensurePlayer(paths);
  if (!values.quiet) {
    const position = sortJobs(listJobs(paths)).findIndex((j) => j.id === job.id) + 1;
    console.log(`queued ${job.id}${position > 1 ? ` (position ${position})` : ""}`);
  }
  if (values.wait) {
    const entry = await waitFor(paths, job.id, 10 * 60_000);
    if (!values.quiet) console.log(`${entry.status}${entry.error ? `: ${entry.error}` : ""}`);
    if (entry.status === "failed") process.exit(1);
  }
}

function ago(ts: number): string {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}

function cmdStatus(paths: Paths): void {
  const pid = livePlayerPid(paths.lockFile);
  console.log(pid ? `player: running (pid ${pid})` : "player: idle");
  const current = readJson<Current>(paths.currentFile);
  if (current && pid) console.log(`speaking: ${current.agent} (${current.jobId})`);
  const jobs = sortJobs(listJobs(paths));
  console.log(`queue: ${jobs.length}`);
  for (const j of jobs) {
    const preview = j.text.slice(0, 60).replace(/\s+/g, " ");
    console.log(`  ${j.id}  ${j.priority.padEnd(6)} ${j.agent} · ${ago(j.createdAt)} · ${preview}`);
  }
}

function cmdSkip(paths: Paths): void {
  const current = readJson<Current>(paths.currentFile);
  if (!current) {
    console.log("nothing is playing");
    return;
  }
  writeControl(paths, { skipJobId: current.jobId });
  if (current.afplayPid && isAlive(current.afplayPid)) process.kill(current.afplayPid, "SIGTERM");
  console.log(`skipped ${current.jobId} (${current.agent})`);
}

function cmdStop(paths: Paths): void {
  writeControl(paths, { clearedAt: Date.now() });
  const removed = clearQueue(paths);
  const current = readJson<Current>(paths.currentFile);
  if (current?.afplayPid && isAlive(current.afplayPid)) process.kill(current.afplayPid, "SIGTERM");
  const playing = current ? ` and the current one (${current.agent})` : "";
  console.log(`stopped: dropped ${removed.length} queued message(s)${playing}`);
}

function cmdHistory(argv: string[], paths: Paths): void {
  const { values } = parseArgs({ args: argv, options: { n: { type: "string", short: "n" } } });
  const entries = readHistory(paths, Number(values.n ?? 15));
  for (const e of entries) {
    const flags = [e.announced ? "intro" : "", e.voice ?? "", e.provider ?? ""]
      .filter(Boolean)
      .join(",");
    const err = e.error ? `  ! ${e.error.slice(0, 80)}` : "";
    console.log(
      `${new Date(e.finishedAt).toLocaleTimeString()}  ${e.status.padEnd(8)} ${e.agent} [${flags}] ${e.preview ?? ""}${err}`,
    );
  }
}

async function cmdVoices(argv: string[], paths: Paths): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: { lang: { type: "string", short: "l" }, provider: { type: "string" } },
  });
  const config = loadConfig(paths);
  const provider = createProvider(
    (values.provider as typeof config.provider) ?? config.provider,
    config,
  );
  const pool = new Set(Object.values(config.voices).flat());
  for (const v of await provider.listVoices(values.lang)) {
    const mark = pool.has(v.id) ? "*" : " ";
    console.log(
      `${mark} ${v.id.padEnd(14)} ${v.languages.join(",").padEnd(4)} ${(v.tags ?? []).join(", ")}`,
    );
  }
}

async function cmdDoctor(paths: Paths): Promise<void> {
  const config = loadConfig(paths);
  const ok = (cond: boolean, label: string, hint = "") =>
    console.log(`${cond ? "✓" : "✗"} ${label}${!cond && hint ? ` — ${hint}` : ""}`);
  ok(existsSync("/usr/bin/afplay"), "afplay available");
  ok(existsSync("/usr/bin/say"), "macOS say available (fallback)");
  const key = process.env.INWORLD_API_KEY ?? "";
  ok(key.length > 0, "INWORLD_API_KEY set", `put it in ${paths.envFile}`);
  ok(true, `config: ${existsSync(paths.configFile) ? paths.configFile : "defaults"}`);
  console.log(
    `  provider=${config.provider} model=${config.inworld.model} fallback=${config.fallback}`,
  );
  if (config.provider === "inworld" && key) {
    try {
      const voices = await createProvider("inworld", config).listVoices("ru");
      ok(voices.length > 0, `Inworld reachable (${voices.length} ru voices)`);
    } catch (err) {
      ok(false, "Inworld reachable", (err as Error).message);
    }
  }
  const pid = livePlayerPid(paths.lockFile);
  console.log(`  player: ${pid ? `running (pid ${pid})` : "idle"}; state: ${paths.stateDir}`);
}

function cmdConfig(argv: string[], paths: Paths): void {
  if (argv[0] === "init") {
    if (existsSync(paths.configFile)) fail(`already exists: ${paths.configFile}`);
    writeFileSync(paths.configFile, `${JSON.stringify(DEFAULT_CONFIG, null, 2)}\n`);
    console.log(`wrote ${paths.configFile}`);
    return;
  }
  console.log(JSON.stringify({ paths, config: loadConfig(paths) }, null, 2));
}

async function main(): Promise<void> {
  const paths = getPaths();
  ensureDirs(paths);
  loadEnv(paths);

  const argv = process.argv.slice(2);
  if (argv[0] === "-h" || argv[0] === "--help") argv[0] = "help";
  if (argv[0] === "--version") argv[0] = "version";
  const first = argv[0];
  const command = first && COMMANDS.has(first) ? first : "say";
  const rest = first && COMMANDS.has(first) ? argv.slice(1) : argv;

  switch (command) {
    case "say":
      return cmdSay(rest, paths);
    case "status":
    case "queue":
      return cmdStatus(paths);
    case "skip":
      return cmdSkip(paths);
    case "stop":
      return cmdStop(paths);
    case "history":
      return cmdHistory(rest, paths);
    case "voices":
      return cmdVoices(rest, paths);
    case "doctor":
      return cmdDoctor(paths);
    case "config":
      return cmdConfig(rest, paths);
    case "version":
      console.log(VERSION);
      return;
    case "__player":
      return runPlayer(paths, loadConfig(paths));
    default:
      console.log(HELP);
  }
}

if (process.argv.length <= 2 && process.stdin.isTTY) {
  console.log(HELP);
} else {
  main().catch((err: Error) => fail(err.message));
}
