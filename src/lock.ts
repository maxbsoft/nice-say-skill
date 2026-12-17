import { closeSync, openSync, readFileSync, rmSync, writeSync } from "node:fs";

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM = exists but owned by someone else
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function readLockPid(lockFile: string): number | undefined {
  try {
    const pid = Number(readFileSync(lockFile, "utf8").trim());
    return Number.isInteger(pid) && pid > 0 ? pid : undefined;
  } catch {
    return undefined;
  }
}

/** PID of the running player, if any. */
export function livePlayerPid(lockFile: string): number | undefined {
  const pid = readLockPid(lockFile);
  return pid !== undefined && isAlive(pid) ? pid : undefined;
}

/** Exclusive single-player lock via O_EXCL create. Stale locks (dead PID) are reclaimed. */
export function acquireLock(lockFile: string, pid = process.pid): boolean {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(lockFile, "wx");
      writeSync(fd, String(pid));
      closeSync(fd);
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      if (livePlayerPid(lockFile) !== undefined) return false;
      rmSync(lockFile, { force: true });
    }
  }
  return false;
}

export function releaseLock(lockFile: string, pid = process.pid): void {
  if (readLockPid(lockFile) === pid) rmSync(lockFile, { force: true });
}
