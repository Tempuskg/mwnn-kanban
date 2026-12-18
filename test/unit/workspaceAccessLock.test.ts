import * as assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import {
  createWorkspaceAccessLock,
  withWorkspaceAccess,
  workspaceAccessLockFor,
} from '../../src/workspaceAccessLock';

const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

suite('workspace access lock', () => {
  test('shared holds run together', async () => {
    const lock = createWorkspaceAccessLock();
    const signal = new AbortController().signal;
    const a = await lock.acquire('shared', signal);
    const b = await lock.acquire('shared', signal);
    assert.ok(a && b);
  });

  test('an exclusive hold waits for every shared hold, then runs alone', async () => {
    const lock = createWorkspaceAccessLock();
    const signal = new AbortController().signal;
    const agentA = await lock.acquire('shared', signal);
    const agentB = await lock.acquire('shared', signal);
    let waited = false;
    let checkHeld = false;
    const check = lock.acquire('exclusive', signal, () => { waited = true; })
      .then((release) => { checkHeld = true; return release; });
    assert.equal(waited, true);
    agentA!();
    await tick();
    assert.equal(checkHeld, false);
    agentB!();
    await tick();
    assert.equal(checkHeld, true);
    (await check)!();
  });

  test('a waiting check holds back new agents, which start once it finishes', async () => {
    const lock = createWorkspaceAccessLock();
    const signal = new AbortController().signal;
    const order: string[] = [];
    const running = await lock.acquire('shared', signal);
    const check = lock.acquire('exclusive', signal).then((release) => { order.push('check'); return release; });
    const lateAgent = lock.acquire('shared', signal).then((release) => { order.push('late agent'); return release; });
    await tick();
    assert.deepEqual(order, []);
    running!();
    await tick();
    assert.deepEqual(order, ['check']);
    (await check)!();
    await tick();
    assert.deepEqual(order, ['check', 'late agent']);
    (await lateAgent)!();
  });

  test('checks run one at a time', async () => {
    const lock = createWorkspaceAccessLock();
    const signal = new AbortController().signal;
    let active = 0;
    let most = 0;
    const work = async (): Promise<void> => {
      active += 1;
      most = Math.max(most, active);
      await tick();
      active -= 1;
    };
    await Promise.all([1, 2, 3].map(() => withWorkspaceAccess(lock, 'exclusive', signal, work)));
    assert.equal(most, 1);
  });

  test('Stop abandons a wait without a hold and lets the rest of the queue through', async () => {
    const lock = createWorkspaceAccessLock();
    const running = await lock.acquire('shared', new AbortController().signal);
    const stop = new AbortController();
    const check = lock.acquire('exclusive', stop.signal);
    // Held back only by the waiting check.
    let agentHeld = false;
    const agent = lock.acquire('shared', new AbortController().signal)
      .then((release) => { agentHeld = true; return release; });
    stop.abort();
    assert.equal(await check, undefined);
    await tick();
    assert.equal(agentHeld, true);
    running!();
    (await agent)!();
    // The lock is free again.
    assert.ok(await lock.acquire('exclusive', new AbortController().signal));
  });

  test('an aborted signal never takes a hold', async () => {
    const lock = createWorkspaceAccessLock();
    const stop = new AbortController();
    stop.abort();
    assert.equal(await lock.acquire('shared', stop.signal), undefined);
    assert.equal(await withWorkspaceAccess(lock, 'exclusive', stop.signal, async () => 1), undefined);
  });

  test('release is idempotent and work errors still release', async () => {
    const lock = createWorkspaceAccessLock();
    const signal = new AbortController().signal;
    const release = await lock.acquire('exclusive', signal);
    release!();
    release!();
    await assert.rejects(withWorkspaceAccess(lock, 'exclusive', signal, async () => { throw new Error('boom'); }));
    assert.ok(await lock.acquire('exclusive', signal));
  });

  test('one lock per workspace folder, case-insensitive on Windows', () => {
    assert.equal(workspaceAccessLockFor('C:\\Work\\Repo', 'win32'), workspaceAccessLockFor('c:\\work\\repo', 'win32'));
    assert.notEqual(workspaceAccessLockFor('/work/a', 'linux'), workspaceAccessLockFor('/work/b', 'linux'));
  });
});
