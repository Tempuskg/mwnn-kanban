/**
 * Per-workspace access lock for agent CLI runs and MWNN's independent checks.
 *
 * Parallel AI loop slots run their agents in one shared working tree. An agent
 * process takes a shared hold, so several agents still work at once. An
 * independent check (build, tests, lint) and the staleness re-check before a
 * board move take an exclusive hold: they wait until no agent is editing the
 * tree, and no new agent starts until they finish. Without this, one card's
 * check runs against another agent's half-written edits and fails, or a passed
 * check goes stale before the card is moved.
 *
 * Waiting exclusive holders block new shared holders (writer preference), so a
 * steady stream of agent launches cannot starve a check. Holders are granted in
 * arrival order otherwise. A wait ends early, without a hold, when its signal
 * aborts.
 *
 * No `vscode` import.
 */

import * as path from 'node:path';

export type WorkspaceAccessMode = 'shared' | 'exclusive';

/** Releases a hold. Calling it more than once is harmless. */
export type WorkspaceAccessRelease = () => void;

export interface WorkspaceAccessLock {
  /**
   * Resolve with a release function once the hold is granted, or undefined
   * when `signal` aborts first. `onWait` is called once, synchronously, when
   * the hold cannot be granted straight away.
   */
  acquire(
    mode: WorkspaceAccessMode,
    signal: AbortSignal,
    onWait?: () => void,
  ): Promise<WorkspaceAccessRelease | undefined>;
}

interface Waiter {
  readonly mode: WorkspaceAccessMode;
  readonly grant: () => void;
}

export function createWorkspaceAccessLock(): WorkspaceAccessLock {
  let sharedHolders = 0;
  let exclusiveHeld = false;
  const queue: Waiter[] = [];

  const canGrant = (mode: WorkspaceAccessMode): boolean => mode === 'shared'
    ? !exclusiveHeld && !queue.some((waiter) => waiter.mode === 'exclusive')
    : !exclusiveHeld && sharedHolders === 0;

  const take = (mode: WorkspaceAccessMode): WorkspaceAccessRelease => {
    if (mode === 'shared') {
      sharedHolders += 1;
    } else {
      exclusiveHeld = true;
    }
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      if (mode === 'shared') {
        sharedHolders -= 1;
      } else {
        exclusiveHeld = false;
      }
      drain();
    };
  };

  /** Grant queued holders in order: one exclusive, or a run of shared. */
  const drain = (): void => {
    for (let next = queue[0]; next !== undefined; next = queue[0]) {
      const grantable = next.mode === 'shared'
        ? !exclusiveHeld
        : !exclusiveHeld && sharedHolders === 0;
      if (!grantable) {
        return;
      }
      queue.shift();
      next.grant();
      if (next.mode === 'exclusive') {
        return;
      }
    }
  };

  return {
    acquire(mode, signal, onWait) {
      if (signal.aborted) {
        return Promise.resolve(undefined);
      }
      if (queue.length === 0 && canGrant(mode)) {
        return Promise.resolve(take(mode));
      }
      onWait?.();
      return new Promise((resolve) => {
        const waiter: Waiter = {
          mode,
          grant: () => {
            signal.removeEventListener('abort', abandon);
            resolve(take(mode));
          },
        };
        const abandon = (): void => {
          const index = queue.indexOf(waiter);
          if (index >= 0) {
            queue.splice(index, 1);
            // A removed exclusive waiter may have been holding back shared ones.
            drain();
          }
          resolve(undefined);
        };
        signal.addEventListener('abort', abandon, { once: true });
        queue.push(waiter);
      });
    },
  };
}

const locks = new Map<string, WorkspaceAccessLock>();

/** The process-wide lock for one workspace folder. */
export function workspaceAccessLockFor(cwd: string, platform: NodeJS.Platform = process.platform): WorkspaceAccessLock {
  const resolved = path.resolve(cwd);
  const key = platform === 'win32' ? resolved.toLowerCase() : resolved;
  let lock = locks.get(key);
  if (!lock) {
    lock = createWorkspaceAccessLock();
    locks.set(key, lock);
  }
  return lock;
}

/** Run `work` under a hold; undefined when the signal aborted before it was granted. */
export async function withWorkspaceAccess<T>(
  lock: WorkspaceAccessLock,
  mode: WorkspaceAccessMode,
  signal: AbortSignal,
  work: () => Promise<T>,
  onWait?: () => void,
): Promise<{ readonly value: T } | undefined> {
  const release = await lock.acquire(mode, signal, onWait);
  if (!release) {
    return undefined;
  }
  try {
    return { value: await work() };
  } finally {
    release();
  }
}
