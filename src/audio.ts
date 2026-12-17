/** Play an audio file with macOS afplay. Resolves with the exit code (non-zero when killed). */
export async function playFile(
  file: string,
  opts: { volume: number; onStart?: (pid: number) => void },
): Promise<number> {
  const volume = Math.min(Math.max(opts.volume, 0), 1);
  const proc = Bun.spawn(["afplay", "-v", String(volume), file], {
    stdout: "ignore",
    stderr: "ignore",
  });
  opts.onStart?.(proc.pid);
  return proc.exited;
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
