import { fakeOutcomeEvidence } from '../helpers/fakeOutcomeEvidence';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { suite, test } from 'node:test';
import {
  AGENT_CLI_LABELS,
  AGENT_CLI_PROVIDER_IDS,
  agentCliExecutableProvider,
  buildAgentCliInvocation,
  extractStdoutBlockedReason,
  readAgentCliCodexSandboxMode,
  setAgentCliCodexSandboxModeSource,
  parseTerminalCardStatus,
  prepareAgentCliInvocation,
  listInstalledAgentCliExecutableProviders,
  resolveAllAgentCliTargets,
  resolveAgentCliTarget,
  resolveCursorWindowsLaunch,
  formatAgentCliOrchestratedAttemptStartEntry,
  runAgentCliCardHandoff as rawRunAgentCliCardHandoff,
  runAgentCliProcess,
  type AgentCliCardHandoffOptions,
  type AgentCliProcessResult,
  type AgentCliModelSelection,
  type AgentCliProviderId,
  type AgentCliTarget,
} from '../../src/agentCliHandoff';
import {
  addCard,
  appendActivity,
  cloneBoard,
  defaultBoard,
  setAcceptanceCriteria,
  setAssignee,
  setDescription,
} from '../../src/utils';
import type { BoardState, Card } from '../../src/types';
import { createWorkspaceAccessLock } from '../../src/workspaceAccessLock';
import {
  AGENT_CLI_DEFAULT_MODEL,
  AGENT_CLI_LAUNCH_AUTHORITY,
  type AgentCliLaunchRequest,
} from '../../src/agentCliLaunchGate';

interface FakeHandoffStore {
  store: {
    reload(): Promise<BoardState>;
    appendActivity(cardId: string, entry: string): Promise<void>;
  };
  mutate(apply: (state: BoardState) => BoardState): void;
  card(cardId: string): Card;
}

function fakeStore(initial: BoardState): FakeHandoffStore {
  let state = cloneBoard(initial);
  const card = (cardId: string): Card => {
    for (const column of state.columns) {
      const found = column.cards.find((candidate) => candidate.id === cardId);
      if (found) {
        return found;
      }
    }
    throw new Error(`Card ${cardId} not found`);
  };
  return {
    store: {
      reload: async () => cloneBoard(state),
      appendActivity: async (cardId, entry) => {
        state = appendActivity(state, cardId, entry);
      },
    },
    mutate(apply) {
      state = apply(state);
    },
    card,
  };
}

function boardWithCard(defined = true): { readonly state: BoardState; readonly cardId: string } {
  let state = defaultBoard(['Backlog', 'Ready', 'In Progress', 'Verify', 'Done']);
  state = addCard(state, state.columns[2]!.id, 'Exercise the provider');
  const cardId = state.columns[2]!.cards[0]!.id;
  state = setAssignee(state, cardId, { kind: 'ai' });
  if (defined) {
    state = setDescription(state, cardId, 'Make a provider-backed change.');
    state = setAcceptanceCriteria(state, cardId, '- [ ] The provider completes the work');
  }
  return { state, cardId };
}

function target(
  provider: AgentCliProviderId,
  executable = `${provider}-executable`,
  launcher: AgentCliTarget['launcher'] = 'standalone',
): AgentCliTarget {
  return {
    provider,
    label: AGENT_CLI_LABELS[provider],
    executable,
    launcher,
  };
}

function successfulProcess(): AgentCliProcessResult {
  return {
    started: true,
    cancelled: false,
    exitCode: 0,
    signal: null,
    stdout: 'finished',
    stderr: '',
  };
}

function handoffOptions(
  runProcess: NonNullable<AgentCliCardHandoffOptions['runProcess']>,
): AgentCliCardHandoffOptions {
  return {
    runProcess,
    now: () => new Date('2026-07-24T16:00:00.000Z'),
  };
}

suite('agent CLI provider registry and discovery', () => {
  test('does not discover a CLI disabled by the access allowlist', async () => {
    let discoveryCalls = 0;
    const resolution = await resolveAgentCliTarget(
      'cursor-other',
      {},
      {
        allowedProviders: ['copilot'],
        canExecute: async () => {
          discoveryCalls += 1;
          return true;
        },
      },
    );
    assert.equal(resolution.available, false);
    if (!resolution.available) {
      assert.match(resolution.reason, /disabled for AI dispatch/);
    }
    assert.equal(discoveryCalls, 0);
  });

  test('builds the documented non-interactive command and pipes the exact prompt via stdin for every provider', () => {
    const prompt = 'Existing MWNN implementation handoff\nwith multiple lines & symbols';
    const expected: Record<AgentCliProviderId, readonly string[]> = {
      copilot: ['--allow-all-tools', '--no-ask-user', '--silent'],
      codex: ['exec', '--sandbox', 'workspace-write', '-'],
      'claude-code': ['-p', '--permission-mode', 'bypassPermissions', '--output-format', 'text'],
      cursor: ['-p', '--force', '--output-format', 'stream-json', '--stream-partial-output'],
      'cursor-other': ['-p', '--force', '--output-format', 'stream-json', '--stream-partial-output'],
    };

    for (const provider of AGENT_CLI_PROVIDER_IDS) {
      const invocation = buildAgentCliInvocation(
        target(provider, `C:\\Program Files\\Agents\\${provider}.exe`),
        prompt,
        'E:\\workspaces\\project with spaces',
      );
      assert.equal(invocation.provider, provider);
      assert.equal(invocation.command, `C:\\Program Files\\Agents\\${provider}.exe`);
      assert.equal(invocation.cwd, 'E:\\workspaces\\project with spaces');
      assert.deepEqual(invocation.args, expected[provider]);
      assert.equal(invocation.stdin, prompt, `${provider} did not receive the exact prompt on stdin`);
      // cmd.exe truncates its command line at the first newline, so a .cmd
      // shim launch is only safe while every argument stays single-line.
      assert.ok(
        invocation.args.every((arg) => !/[\r\n]/.test(arg)),
        `${provider} argv must never contain newlines`,
      );
    }
  });

  test('enables provider metadata output only for orchestrated invocations', () => {
    const expected: Record<AgentCliProviderId, readonly string[]> = {
      copilot: ['--allow-all-tools', '--no-ask-user'],
      codex: ['exec', '--json', '--sandbox', 'workspace-write', '-'],
      'claude-code': ['-p', '--permission-mode', 'bypassPermissions', '--output-format', 'stream-json', '--verbose'],
      cursor: ['-p', '--force', '--output-format', 'stream-json', '--stream-partial-output'],
      'cursor-other': ['-p', '--force', '--output-format', 'stream-json', '--stream-partial-output'],
    };
    for (const provider of AGENT_CLI_PROVIDER_IDS) {
      const invocation = buildAgentCliInvocation(
        target(provider),
        'Prompt',
        'E:\\workspace',
        undefined,
        undefined,
        true,
      );
      assert.deepEqual(invocation.args, expected[provider]);
    }
  });

  test('builds the modern gh copilot passthrough command without putting the prompt on argv', () => {
    const prompt = 'First handoff line\nSecond line with %PATH% & symbols\nThird line';
    const invocation = buildAgentCliInvocation(
      target('copilot', 'C:\\Program Files\\GitHub CLI\\gh.exe', 'gh-copilot'),
      prompt,
      'E:\\workspaces\\project with spaces',
    );

    assert.equal(invocation.command, 'C:\\Program Files\\GitHub CLI\\gh.exe');
    assert.deepEqual(invocation.args, [
      'copilot',
      '--',
      '--allow-all-tools',
      '--no-ask-user',
      '--silent',
    ]);
    assert.equal(invocation.stdin, prompt);
    assert.equal(invocation.cwd, 'E:\\workspaces\\project with spaces');
    assert.ok(invocation.args.every((arg) => !/[\r\n]/.test(arg)));
  });

  test('prefers standalone copilot over gh copilot and returns one Copilot provider target', async () => {
    let probeCalls = 0;
    const options = {
      cwd: 'E:\\workspace',
      platform: 'win32' as const,
      env: { PATH: 'C:\\Tools', PATHEXT: '.EXE' },
      canExecute: async (candidate: string) =>
        /\\(?:copilot|gh)\.exe$/i.test(candidate),
      probeGhCopilot: async () => {
        probeCalls += 1;
        return { supported: true };
      },
    };

    const resolution = await resolveAgentCliTarget('copilot', {}, options);
    assert.equal(resolution.available, true);
    if (resolution.available) {
      assert.equal(resolution.target.executable.toLowerCase(), 'c:\\tools\\copilot.exe');
      assert.equal(resolution.target.launcher, 'standalone');
    }
    assert.equal(probeCalls, 0, 'gh must not be probed while standalone copilot is available');

    const all = await resolveAllAgentCliTargets({}, options);
    assert.equal(
      all.filter((candidate) =>
        candidate.available ? candidate.target.provider === 'copilot' : candidate.provider === 'copilot').length,
      1,
    );
  });

  test('falls back to a supported gh copilot command when standalone copilot is unavailable', async () => {
    const probes: { executable: string; cwd: string }[] = [];
    const resolution = await resolveAgentCliTarget(
      'copilot',
      {},
      {
        cwd: 'E:\\workspace with spaces',
        platform: 'win32',
        env: { PATH: 'C:\\Program Files\\GitHub CLI', PATHEXT: '.EXE' },
        canExecute: async (candidate) => /\\gh\.exe$/i.test(candidate),
        probeGhCopilot: async (executable, cwd) => {
          probes.push({ executable, cwd });
          return { supported: true };
        },
      },
    );

    assert.equal(resolution.available, true);
    if (resolution.available) {
      assert.equal(resolution.target.executable, 'C:\\Program Files\\GitHub CLI\\gh.EXE');
      assert.equal(resolution.target.launcher, 'gh-copilot');
    }
    assert.deepEqual(probes, [{
      executable: 'C:\\Program Files\\GitHub CLI\\gh.EXE',
      cwd: 'E:\\workspace with spaces',
    }]);
  });

  test('keeps a quoted configured executable path containing spaces intact', async () => {
    const configuredPath = 'C:\\Program Files\\GitHub Copilot\\copilot.exe';
    const candidates: string[] = [];
    const resolution = await resolveAgentCliTarget(
      'copilot',
      { copilot: `"${configuredPath}"` },
      {
        cwd: 'E:\\workspace',
        platform: 'win32',
        canExecute: async (candidate) => {
          candidates.push(candidate);
          return candidate === configuredPath;
        },
      },
    );

    assert.equal(resolution.available, true);
    assert.equal(resolution.available ? resolution.target.executable : undefined, configuredPath);
    assert.equal(resolution.available ? resolution.target.launcher : undefined, 'standalone');
    assert.deepEqual(candidates, [configuredPath]);
  });

  test('a configured GitHub CLI path with spaces has highest priority and is recognized as gh copilot', async () => {
    const configuredPath = 'C:\\Program Files\\GitHub CLI\\gh.exe';
    const candidates: string[] = [];
    const resolution = await resolveAgentCliTarget(
      'copilot',
      { copilot: `"${configuredPath}"` },
      {
        cwd: 'E:\\workspace',
        platform: 'win32',
        env: { PATH: 'C:\\Tools', PATHEXT: '.EXE' },
        canExecute: async (candidate) => {
          candidates.push(candidate);
          return candidate === configuredPath || /\\copilot\.exe$/i.test(candidate);
        },
        probeGhCopilot: async (executable) => {
          assert.equal(executable, configuredPath);
          return { supported: true };
        },
      },
    );

    assert.equal(resolution.available, true);
    if (resolution.available) {
      assert.equal(resolution.target.executable, configuredPath);
      assert.equal(resolution.target.launcher, 'gh-copilot');
    }
    assert.deepEqual(candidates, [configuredPath], 'the override must prevent PATH fallback');
  });

  test('does not fall back to PATH when the configured Copilot executable is missing', async () => {
    const configuredPath = 'C:\\Missing Tools\\copilot.exe';
    const candidates: string[] = [];
    const resolution = await resolveAgentCliTarget(
      'copilot',
      { copilot: configuredPath },
      {
        platform: 'win32',
        env: { PATH: 'C:\\Tools', PATHEXT: '.EXE' },
        canExecute: async (candidate) => {
          candidates.push(candidate);
          return /\\Tools\\copilot\.exe$/i.test(candidate);
        },
      },
    );

    assert.equal(resolution.available, false);
    assert.deepEqual(candidates, [configuredPath]);
    if (!resolution.available) {
      assert.match(resolution.reason, /configured path/);
      assert.match(resolution.reason, /either executable/);
    }
  });

  test('rejects gh versions that expose no modern Copilot passthrough', async () => {
    const resolution = await resolveAgentCliTarget(
      'copilot',
      {},
      {
        platform: 'win32',
        env: { PATH: 'C:\\Tools', PATHEXT: '.EXE' },
        canExecute: async (candidate) => /\\gh\.exe$/i.test(candidate),
        probeGhCopilot: async () => ({
          supported: false,
          reason: 'Its help only exposes the retired suggest and explain commands.',
        }),
      },
    );

    assert.equal(resolution.available, false);
    if (!resolution.available) {
      assert.match(resolution.reason, /modern built-in `gh copilot` passthrough/);
      assert.match(resolution.reason, /retired suggest and explain/);
      assert.match(resolution.reason, /github\/gh-copilot/);
      assert.match(resolution.reason, /update GitHub CLI/);
    }
  });

  test('follows PATHEXT and ignores extensionless npm shims on Windows', async () => {
    const candidates: string[] = [];
    const resolution = await resolveAgentCliTarget(
      'codex',
      {},
      {
        platform: 'win32',
        env: {
          PATH: 'C:\\Users\\dev\\AppData\\Roaming\\npm',
          PATHEXT: '.EXE;.CMD',
        },
        canExecute: async (candidate) => {
          candidates.push(candidate);
          return candidate.toLowerCase().endsWith('\\codex.cmd');
        },
      },
    );

    assert.equal(resolution.available, true);
    assert.equal(
      resolution.available ? resolution.target.executable.toLowerCase() : undefined,
      'c:\\users\\dev\\appdata\\roaming\\npm\\codex.cmd',
    );
    assert.ok(candidates.every((candidate) => pathHasExtension(candidate)));
  });

  for (const provider of AGENT_CLI_PROVIDER_IDS) {
    test(`reports an actionable missing-executable error for ${provider}`, async () => {
      const resolution = await resolveAgentCliTarget(
        provider,
        {},
        {
          env: { PATH: '' },
          canExecute: async () => false,
        },
      );

      assert.equal(resolution.available, false);
      if (!resolution.available) {
        assert.match(resolution.reason, new RegExp(AGENT_CLI_LABELS[provider]));
        assert.match(resolution.reason, provider === 'copilot' ? /standalone Copilot CLI/ : /Install the CLI/);
        assert.ok(
          resolution.reason.includes(`agentCliPaths["${agentCliExecutableProvider(provider)}"]`),
        );
        assert.match(resolution.reason, /paths containing spaces are supported/);
      }
    });
  }

  test('listInstalledAgentCliExecutableProviders keeps installed CLIs and omits missing ones', async () => {
    const installed = await listInstalledAgentCliExecutableProviders(
      { cursor: 'C:\\tools\\agent.cmd' },
      {
        platform: 'win32',
        env: { PATH: 'C:\\empty', PATHEXT: '.CMD' },
        canExecute: async (candidate) => candidate.toLowerCase() === 'c:\\tools\\agent.cmd',
        // Presence listing must ignore dispatch allowlists.
        allowedProviders: [],
      },
    );
    assert.deepEqual(installed, ['cursor']);
  });
});

function pathHasExtension(candidate: string): boolean {
  return /\.[^\\/]+$/.test(candidate);
}

async function fakeCursorWindowsInstall(versionNames: readonly string[]): Promise<{
  readonly root: string;
  readonly cmd: string;
  readonly launches: ReadonlyArray<{ readonly name: string; readonly node: string; readonly script: string }>;
}> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mwnn-cursor-shim-'));
  await fs.writeFile(path.join(root, 'cursor-agent.cmd'), '@echo off\r\n');
  await fs.writeFile(path.join(root, 'cursor-agent.ps1'), '');
  const launches: Array<{ name: string; node: string; script: string }> = [];
  for (const name of versionNames) {
    const versionDir = path.join(root, 'versions', name);
    await fs.mkdir(versionDir, { recursive: true });
    const node = path.join(versionDir, 'node.exe');
    const script = path.join(versionDir, 'index.js');
    await fs.writeFile(node, '');
    await fs.writeFile(script, '');
    launches.push({ name, node, script });
  }
  return { root, cmd: path.join(root, 'cursor-agent.cmd'), launches };
}

suite('Cursor Agent CLI prompt delivery', () => {
  test('unwraps the Windows cmd shim to node.exe so the full prompt reaches stdin', {
    skip: process.platform !== 'win32',
  }, async () => {
    const install = await fakeCursorWindowsInstall(['2026.08.01-aaaaaaa', '2026.08.11-e8db854']);
    const prompt = 'Existing MWNN implementation handoff\nwith multiple lines & symbols';
    try {
      const latest = install.launches.find((launch) => launch.name === '2026.08.11-e8db854');
      assert.ok(latest);
      const unwrapped = await resolveCursorWindowsLaunch(install.cmd, 'win32');
      assert.deepEqual(unwrapped, { command: latest.node, script: latest.script });

      const prepared = await prepareAgentCliInvocation(
        target('cursor', install.cmd),
        prompt,
        'E:\\workspaces\\project with spaces',
        { platform: 'win32' },
      );
      assert.equal(prepared.invocation.command, latest.node);
      assert.deepEqual(prepared.invocation.args, [
        latest.script,
        '-p',
        '--force',
        '--output-format',
        'stream-json',
        '--stream-partial-output',
      ]);
      assert.equal(prepared.invocation.stdin, prompt);
      assert.equal(prepared.cleanup, undefined);
      assert.ok(prepared.invocation.args.every((arg) => !/[\r\n]/.test(arg)));
    } finally {
      await fs.rm(install.root, { recursive: true, force: true });
    }
  });

  test('writes a cmd.exe-safe prompt-file pointer when the Windows shim cannot be unwrapped', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mwnn-cursor-cmd-'));
    const cmd = path.join(root, 'cursor-agent.cmd');
    const prompt = 'First handoff line\nSecond line with %PATH% & symbols';
    await fs.writeFile(cmd, '@echo off\r\n');
    try {
      const prepared = await prepareAgentCliInvocation(
        target('cursor', cmd),
        prompt,
        'E:\\workspace',
        { platform: 'win32' },
      );
      const pointer = prepared.invocation.args.at(-1) ?? '';
      const file = /Read the UTF-8 file at (.+) first and carry out/.exec(pointer)?.[1];
      assert.ok(file, `pointer argument was ${pointer}`);
      assert.equal(await fs.readFile(file, 'utf8'), prompt);
      assert.deepEqual(prepared.invocation.args.slice(0, 5), [
        '-p',
        '--force',
        '--output-format',
        'stream-json',
        '--stream-partial-output',
      ]);
      assert.equal(prepared.invocation.stdin, prompt);
      assert.ok(prepared.invocation.args.every((arg) => !/[\r\n]/.test(arg)));
      await prepared.cleanup?.();
      await assert.rejects(() => fs.access(file));
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  test('a Cursor cmd shim handoff launches the unwrapped node entrypoint', {
    skip: process.platform !== 'win32',
  }, async () => {
    const install = await fakeCursorWindowsInstall(['2026.08.11-e8db854']);
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const prompt = 'Do the work\nand append STATUS: DONE';
    try {
      const latest = install.launches[0];
      assert.ok(latest);
      const result = await runAgentCliCardHandoff(
        {
          kind: 'implementation',
          target: target('cursor', install.cmd),
          cardId,
          prompt,
          cwd: 'E:\\workspace',
          store: board.store,
          signal: new AbortController().signal,
        },
        {
          ...handoffOptions(async (invocation) => {
            assert.equal(invocation.command, latest.node);
            assert.deepEqual(invocation.args, [
              latest.script,
              '-p',
              '--force',
              '--output-format',
              'stream-json',
              '--stream-partial-output',
              '--model',
              'auto',
            ]);
            assert.equal(invocation.stdin, prompt);
            board.mutate((current) => appendActivity(current, cardId, 'STATUS: DONE'));
            return successfulProcess();
          }),
          platform: 'win32',
        },
      );
      assert.equal(result.completed, true);
    } finally {
      await fs.rm(install.root, { recursive: true, force: true });
    }
  });
});

suite('agent CLI card handoff evidence', () => {
  test('a disabled CLI is rejected before a process starts', async () => {
    const initial = boardWithCard();
    const board = fakeStore(initial.state);
    let processRuns = 0;
    const result = await runAgentCliCardHandoff(
      {
        kind: 'implementation',
        target: target('copilot'),
        cardId: initial.cardId,
        prompt: 'Do the work',
        cwd: 'E:\\workspace',
        store: board.store,
        signal: new AbortController().signal,
      },
      {
        ...handoffOptions(async () => {
          processRuns += 1;
          return successfulProcess();
        }),
        allowedProviders: ['codex'],
      },
    );
    assert.equal(result.completed, false);
    assert.equal(result.failure, 'provider-disabled');
    assert.match(result.reason ?? '', /disabled for AI dispatch/);
    assert.equal(processRuns, 0);
    assert.equal(board.card(initial.cardId).activity, undefined);
  });

  test('a worktree run launches and checks in the worktree while board, profile and budget stay on the main root', async () => {
    const initial = boardWithCard();
    const board = fakeStore(initial.state);
    const main = path.resolve('/main');
    const worktree = path.resolve('/main/.git/mwnn-worktrees/card');
    const boardDir = path.join(main, '.mwnn');
    const reservedRoots: string[] = [];
    const evidenceRoots: unknown[] = [];
    let launched = 0;
    const result = await runAgentCliCardHandoff(
      {
        kind: 'implementation', target: target('codex'), cardId: initial.cardId, prompt: 'Do the work',
        cwd: main, agentCwd: worktree, agentWritableDirs: [boardDir],
        store: board.store, signal: new AbortController().signal,
      },
      {
        ...handoffOptions(async (invocation) => {
          launched += 1;
          assert.equal(invocation.cwd, worktree);
          assert.deepEqual(invocation.args.slice(0, 3), ['exec', '--add-dir', boardDir]);
          assert.equal(invocation.args.at(-1), '-');
          board.mutate((current) => appendActivity(current, initial.cardId, 'STATUS: DONE'));
          return successfulProcess();
        }),
        outcomeEvidenceFactory: async (input) => {
          evidenceRoots.push([input.cwd, input.profileRoot]);
          return fakeOutcomeEvidence(input);
        },
        launchGate: {
          reserve: async (request) => {
            reservedRoots.push(request.root);
            return { allowed: true, reservationId: 'r-1' };
          },
          settle: async () => undefined,
        },
      },
    );
    assert.equal(result.completed, true, result.reason);
    assert.equal(launched, 1);
    assert.deepEqual(evidenceRoots, [[worktree, main]]);
    assert.deepEqual(reservedRoots, [main]);
    assert.match(board.card(initial.cardId).activity ?? '', /STATUS: DONE/);
  });

  test('writable folders reach only the CLIs that restrict writes to the working directory', () => {
    const dir = path.resolve('/main/.mwnn');
    const argsFor = (provider: AgentCliProviderId): readonly string[] =>
      buildAgentCliInvocation(target(provider), 'p', '/w', undefined, undefined, false, [dir]).args;
    assert.deepEqual(argsFor('copilot').slice(-2), ['--add-dir', dir]);
    assert.deepEqual(argsFor('codex').slice(0, 3), ['exec', '--add-dir', dir]);
    assert.equal(argsFor('claude-code').includes(dir), false);
    assert.equal(argsFor('cursor').includes(dir), false);
  });

  test('a refused launch reservation starts no process and records the refusal', async () => {
    const initial = boardWithCard();
    const board = fakeStore(initial.state);
    let processRuns = 0;
    const requests: AgentCliLaunchRequest[] = [];
    const result = await runAgentCliCardHandoff(
      {
        kind: 'implementation',
        target: target('codex'),
        cardId: initial.cardId,
        prompt: 'Do the work',
        cwd: 'E:\workspace',
        store: board.store,
        signal: new AbortController().signal,
        launchScope: { runId: 'run-1', cardRunId: 'run-1:card' },
      },
      {
        ...handoffOptions(async () => {
          processRuns += 1;
          return successfulProcess();
        }),
        launchGate: {
          reserve: async (request) => {
            requests.push(request);
            return { allowed: false, reason: 'Workflow launch-count limit reached or counts invalid.' };
          },
          settle: async () => assert.fail('nothing to settle'),
        },
      },
    );
    assert.equal(result.failure, 'launch-refused');
    assert.equal(result.completed, false);
    assert.equal(processRuns, 0);
    assert.equal(requests.length, 1);
    assert.deepEqual(
      { ...requests[0], root: undefined },
      {
        root: undefined,
        cardId: initial.cardId,
        stage: 'implementation',
        provider: 'codex',
        model: AGENT_CLI_DEFAULT_MODEL,
        runId: 'run-1',
        cardRunId: 'run-1:card',
        authority: AGENT_CLI_LAUNCH_AUTHORITY,
      },
    );
    assert.equal(requests[0]?.root, path.resolve('E:\workspace'));
    assert.match(board.card(initial.cardId).activity ?? '', /launch refused[\s\S]*No CLI was started/);
  });

  test('a throwing launch gate refuses rather than launching', async () => {
    const initial = boardWithCard();
    const board = fakeStore(initial.state);
    let processRuns = 0;
    const result = await runAgentCliCardHandoff(
      {
        kind: 'implementation', target: target('codex'), cardId: initial.cardId, prompt: 'Do the work',
        cwd: 'E:\workspace', store: board.store, signal: new AbortController().signal,
      },
      {
        ...handoffOptions(async () => { processRuns += 1; return successfulProcess(); }),
        launchGate: {
          reserve: async () => { throw new Error('EACCES C:\secret\path'); },
          settle: async () => undefined,
        },
      },
    );
    assert.equal(result.failure, 'launch-refused');
    assert.equal(processRuns, 0);
    assert.doesNotMatch(result.reason ?? '', /secret|EACCES/);
  });

  test('an admitted launch is settled once after the process ends, or as not-started', async () => {
    for (const started of [true, false]) {
      const initial = boardWithCard();
      const board = fakeStore(initial.state);
      const settled: [string, string][] = [];
      await runAgentCliCardHandoff(
        {
          kind: 'implementation', target: target('codex'), cardId: initial.cardId, prompt: 'Do the work',
          cwd: 'E:\workspace', store: board.store, signal: new AbortController().signal,
        },
        {
          ...handoffOptions(async () => ({ ...successfulProcess(), started, ...(started ? {} : { exitCode: null, error: 'ENOENT' }) })),
          launchGate: {
            reserve: async () => ({ allowed: true, reservationId: 'res-1' }),
            settle: async (id, outcome) => { settled.push([id, outcome]); },
          },
        },
      );
      assert.deepEqual(settled, [['res-1', started ? 'ended' : 'not-started']]);
    }
  });

  test('gh copilot uses the shared evidence contract for every AI-loop handoff kind', async (context) => {
    for (const kind of ['definition', 'triage', 'implementation', 'verification'] as const) {
      await context.test(kind, async () => {
        const initial = boardWithCard(kind !== 'definition');
        const state = kind === 'triage'
          ? setAssignee(initial.state, initial.cardId, undefined)
          : initial.state;
        const board = fakeStore(state);
        const prompt = `${kind} handoff\nwith complete MWNN instructions`;
        const result = await runAgentCliCardHandoff(
          {
            kind,
            target: target('copilot', 'C:\\Program Files\\GitHub CLI\\gh.exe', 'gh-copilot'),
            cardId: initial.cardId,
            prompt,
            cwd: 'E:\\workspace root',
            store: board.store,
            signal: new AbortController().signal,
          },
          handoffOptions(async (invocation) => {
            assert.equal(invocation.command, 'C:\\Program Files\\GitHub CLI\\gh.exe');
            assert.deepEqual(invocation.args, [
              'copilot',
              '--',
              '--allow-all-tools',
              '--no-ask-user',
              '--silent',
            ]);
            assert.equal(invocation.stdin, prompt);
            assert.equal(invocation.cwd, 'E:\\workspace root');
            if (kind === 'definition') {
              board.mutate((current) =>
                setAcceptanceCriteria(
                  setDescription(current, initial.cardId, 'Defined through gh copilot.'),
                  initial.cardId,
                  '- [ ] The definition is verifiable',
                ));
            } else if (kind === 'triage') {
              board.mutate((current) => setAssignee(current, initial.cardId, { kind: 'ai' }));
            } else if (kind === 'implementation') {
              board.mutate((current) => appendActivity(current, initial.cardId, 'STATUS: DONE'));
            } else {
              board.mutate((current) => appendActivity(current, initial.cardId, 'VERIFY: PASS'));
            }
            return successfulProcess();
          }),
        );

        assert.equal(result.completed, true);
        assert.equal(result.cancelled, false);
      });
    }
  });

  for (const provider of AGENT_CLI_PROVIDER_IDS) {
    test(`${provider} accepts a successful implementation only after STATUS: DONE is in the card`, async () => {
      const { state, cardId } = boardWithCard();
      const board = fakeStore(state);
      const prompt = `implementation prompt for ${provider}`;
      const result = await runAgentCliCardHandoff(
        {
          kind: 'implementation',
          target: target(provider),
          cardId,
          prompt,
          cwd: 'E:\\workspace',
          store: board.store,
          signal: new AbortController().signal,
        },
        handoffOptions(async (invocation) => {
          assert.equal(invocation.cwd, 'E:\\workspace');
          assert.equal(invocation.stdin, prompt);
          board.mutate((current) =>
            appendActivity(current, cardId, 'Implemented and tested.\nSTATUS: DONE'));
          return successfulProcess();
        }),
      );

      assert.equal(result.completed, true);
      assert.equal(result.cancelled, false);
      assert.deepEqual(result.terminalStatus, { kind: 'done' });
      assert.match(board.card(cardId).activity ?? '', new RegExp(`${AGENT_CLI_LABELS[provider]} implementation handoff started`));
    });

    test(`${provider} accepts a definition handoff only after the card becomes defined`, async () => {
      const { state, cardId } = boardWithCard(false);
      const board = fakeStore(state);
      const prompt = `definition prompt for ${provider}`;
      const result = await runAgentCliCardHandoff(
        {
          kind: 'definition',
          target: target(provider),
          cardId,
          prompt,
          cwd: 'E:\\workspace',
          store: board.store,
          signal: new AbortController().signal,
        },
        handoffOptions(async (invocation) => {
          assert.equal(invocation.stdin, prompt);
          board.mutate((current) =>
            setAcceptanceCriteria(
              setDescription(current, cardId, 'The agent supplied a complete definition.'),
              cardId,
              '- [ ] The new behavior is verifiable',
            ));
          return successfulProcess();
        }),
      );

      assert.equal(result.completed, true);
      assert.equal(result.cancelled, false);
      assert.match(board.card(cardId).description ?? '', /complete definition/);
    });

    test(`${provider} rejects an unsuccessful exit even if the agent wrote DONE`, async () => {
      const { state, cardId } = boardWithCard();
      const board = fakeStore(state);
      const result = await runAgentCliCardHandoff(
        {
          kind: 'implementation',
          target: target(provider),
          cardId,
          prompt: 'do the work',
          cwd: 'E:\\workspace',
          store: board.store,
          signal: new AbortController().signal,
        },
        handoffOptions(async () => {
          board.mutate((current) => appendActivity(current, cardId, 'STATUS: DONE'));
          return {
            ...successfulProcess(),
            exitCode: 17,
            stderr: 'authentication expired',
          };
        }),
      );

      assert.equal(result.completed, false);
      assert.match(result.reason ?? '', /exit code 17/);
      assert.match(result.reason ?? '', /authentication expired/);
      assert.match(board.card(cardId).activity ?? '', /handoff failed/);
      assert.match(board.card(cardId).activity ?? '', /card was not advanced/i);
    });

    test(`${provider} rejects invalid and absent terminal card statuses`, async (context) => {
      for (const terminal of ['STATUS: MAYBE', undefined] as const) {
        await context.test(terminal ?? 'no status', async () => {
          const { state, cardId } = boardWithCard();
          const board = fakeStore(state);
          const result = await runAgentCliCardHandoff(
            {
              kind: 'implementation',
              target: target(provider),
              cardId,
              prompt: 'do the work',
              cwd: 'E:\\workspace',
              store: board.store,
              signal: new AbortController().signal,
            },
            handoffOptions(async () => {
              if (terminal) {
                board.mutate((current) => appendActivity(current, cardId, terminal));
              }
              return successfulProcess();
            }),
          );

          assert.equal(result.completed, false);
          assert.match(result.reason ?? '', terminal ? /is invalid/ : /no terminal/);
          assert.match(board.card(cardId).activity ?? '', /handoff failed/);
        });
      }
    });

    test(`${provider} records a start failure without completing the card`, async () => {
      const { state, cardId } = boardWithCard();
      const board = fakeStore(state);
      const result = await runAgentCliCardHandoff(
        {
          kind: 'implementation',
          target: target(provider, `C:\\Missing Agents\\${provider}.exe`),
          cardId,
          prompt: 'do the work',
          cwd: 'E:\\workspace',
          store: board.store,
          signal: new AbortController().signal,
        },
        handoffOptions(async () => ({
          started: false,
          cancelled: false,
          exitCode: null,
          signal: null,
          stdout: '',
          stderr: '',
          error: 'ENOENT',
        })),
      );

      assert.equal(result.completed, false);
      assert.match(result.reason ?? '', /Could not start/);
      assert.match(result.reason ?? '', /ENOENT/);
      assert.match(result.reason ?? '', /configured executable path/);
      assert.match(board.card(cardId).activity ?? '', /handoff failed/);
    });

    test(`${provider} cancellation stops the handoff without recording failure`, async () => {
      const { state, cardId } = boardWithCard();
      const board = fakeStore(state);
      const controller = new AbortController();
      let processStarted: (() => void) | undefined;
      const started = new Promise<void>((resolve) => {
        processStarted = resolve;
      });
      const run = runAgentCliCardHandoff(
        {
          kind: 'implementation',
          target: target(provider),
          cardId,
          prompt: 'long-running work',
          cwd: 'E:\\workspace',
          store: board.store,
          signal: controller.signal,
        },
        handoffOptions(async (_invocation, signal) => {
          processStarted?.();
          return new Promise((resolve) => {
            signal.addEventListener('abort', () => {
              resolve({
                started: true,
                cancelled: true,
                exitCode: null,
                signal: 'SIGTERM',
                stdout: '',
                stderr: '',
              });
            }, { once: true });
          });
        }),
      );

      await started;
      controller.abort();
      const result = await run;

      assert.equal(result.completed, false);
      assert.equal(result.cancelled, true);
      assert.equal(result.reason, undefined);
      const activity = board.card(cardId).activity ?? '';
      assert.match(activity, /handoff cancelled/);
      assert.match(activity, /remains assigned for a recoverable retry/);
      assert.doesNotMatch(activity, /handoff failed/);
      assert.deepEqual(board.card(cardId).assignee, { kind: 'ai' });
    });
  }

  test('accepts a BLOCKED terminal status only when it includes a reason', () => {
    assert.deepEqual(
      parseTerminalCardStatus('before\nSTATUS: BLOCKED: credentials are missing', 7),
      { valid: true, status: { kind: 'blocked', reason: 'credentials are missing' } },
    );
    assert.equal(parseTerminalCardStatus('before\nSTATUS: BLOCKED', 7).valid, false);
    assert.equal(parseTerminalCardStatus('before\nSTATUS: DONE', 7).valid, true);
  });

  test('gh copilot installation or authentication failures never accept card completion evidence', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const result = await runAgentCliCardHandoff(
      {
        kind: 'implementation',
        target: target('copilot', 'C:\\Tools\\gh.exe', 'gh-copilot'),
        cardId,
        prompt: 'do the work',
        cwd: 'E:\\workspace',
        store: board.store,
        signal: new AbortController().signal,
      },
      handoffOptions(async () => {
        board.mutate((current) => appendActivity(current, cardId, 'STATUS: DONE'));
        return {
          ...successfulProcess(),
          exitCode: 1,
          stderr: 'failed to install Copilot CLI: authentication required',
        };
      }),
    );

    assert.equal(result.completed, false);
    assert.match(result.reason ?? '', /exit code 1/);
    assert.match(result.reason ?? '', /failed to install Copilot CLI/);
    assert.match(result.reason ?? '', /authentication required/);
    assert.match(result.reason ?? '', /card was not advanced/i);
    assert.match(board.card(cardId).activity ?? '', /handoff failed/);
  });

  test('cancelling a gh copilot handoff leaves the card assigned for a recoverable retry', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const controller = new AbortController();
    let processStarted: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      processStarted = resolve;
    });
    const run = runAgentCliCardHandoff(
      {
        kind: 'implementation',
        target: target('copilot', 'C:\\Tools\\gh.exe', 'gh-copilot'),
        cardId,
        prompt: 'long-running work',
        cwd: 'E:\\workspace',
        store: board.store,
        signal: controller.signal,
      },
      handoffOptions(async (invocation, signal) => {
        assert.deepEqual(invocation.args.slice(0, 2), ['copilot', '--']);
        processStarted?.();
        return new Promise((resolve) => {
          signal.addEventListener('abort', () => {
            resolve({
              started: true,
              cancelled: true,
              exitCode: null,
              signal: 'SIGTERM',
              stdout: '',
              stderr: '',
            });
          }, { once: true });
        });
      }),
    );

    await started;
    controller.abort();
    const result = await run;

    assert.equal(result.completed, false);
    assert.equal(result.cancelled, true);
    assert.deepEqual(board.card(cardId).assignee, { kind: 'ai' });
    const activity = board.card(cardId).activity ?? '';
    assert.match(activity, /handoff cancelled/);
    assert.match(activity, /recoverable retry/);
    assert.doesNotMatch(activity, /handoff failed/);
  });

  test('accepts verification only when a parsed verdict was appended by the run', async (context) => {
    for (const verdict of [
      'VERIFY: PASS',
      '`VERIFY: PASS`',
      'VERIFY: PASS — every acceptance criterion is objectively verified.',
      'VERIFY: FAIL: a required behavior is broken',
      'VERIFY: HUMAN: visual sign-off is required',
    ]) {
      await context.test(verdict, async () => {
        const { state, cardId } = boardWithCard();
        const board = fakeStore(state);
        const result = await runAgentCliCardHandoff(
          {
            kind: 'verification',
            target: target('codex'),
            cardId,
            prompt: 'verify the completed work',
            cwd: 'E:\\workspace',
            store: board.store,
            signal: new AbortController().signal,
          },
          handoffOptions(async () => {
            board.mutate((current) => appendActivity(current, cardId, verdict));
            return successfulProcess();
          }),
        );

        assert.equal(result.completed, true);
        assert.equal(result.cancelled, false);
        assert.match(board.card(cardId).activity ?? '', /verification handoff started/);
      });
    }
  });

  test('rejects absent, stale, and unparseable verification verdicts with the required format', async (context) => {
    for (const appended of [undefined, 'VERIFY: PASS: maybe', 'VERIFY: FAIL', 'VERIFY: HUMAN:'] as const) {
      await context.test(appended ?? 'no appended verdict', async () => {
        const { state, cardId } = boardWithCard();
        const board = fakeStore(appendActivity(state, cardId, 'VERIFY: PASS'));
        const result = await runAgentCliCardHandoff(
          {
            kind: 'verification',
            target: target('codex'),
            cardId,
            prompt: 'verify the completed work',
            cwd: 'E:\\workspace',
            store: board.store,
            signal: new AbortController().signal,
          },
          handoffOptions(async () => {
            if (appended !== undefined) {
              board.mutate((current) => appendActivity(current, cardId, appended));
            }
            return successfulProcess();
          }),
        );

        assert.equal(result.completed, false);
        assert.equal(result.cancelled, false);
        assert.match(result.reason ?? '', /VERIFY: PASS/);
        assert.match(result.reason ?? '', /VERIFY: FAIL: <reason>/);
        assert.match(result.reason ?? '', /VERIFY: HUMAN: <reason>/);
        assert.match(board.card(cardId).activity ?? '', /verification handoff failed/);
      });
    }
  });
});

suite('agent CLI process observation', () => {
  test('streams live output and lifecycle events to the observer', async () => {
    const startInvocations: unknown[] = [];
    const output: { chunk: string; stream: 'stdout' | 'stderr' }[] = [];
    let exitResult: AgentCliProcessResult | undefined;
    const invocation = {
      provider: 'codex' as const,
      label: 'test child',
      command: process.execPath,
      args: ['-e', "process.stdout.write('out-line\\n'); process.stderr.write('err-line\\n');"],
      stdin: '',
      cwd: process.cwd(),
    };

    const result = await runAgentCliProcess(invocation, new AbortController().signal, {
      onStart: (started) => startInvocations.push(started),
      onOutput: (chunk, stream) => output.push({ chunk, stream }),
      onExit: (ended) => {
        exitResult = ended;
      },
    });

    assert.deepEqual(startInvocations, [invocation]);
    const stdout = output.filter((entry) => entry.stream === 'stdout').map((entry) => entry.chunk).join('');
    const stderr = output.filter((entry) => entry.stream === 'stderr').map((entry) => entry.chunk).join('');
    assert.match(stdout, /out-line/);
    assert.match(stderr, /err-line/);
    assert.deepEqual(exitResult, result);
    assert.equal(result.exitCode, 0);
  });

  test('the card handoff forwards its observer to the process runner', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const observer = { onOutput: () => undefined };
    let receivedObserver: unknown;

    const result = await runAgentCliCardHandoff(
      {
        kind: 'implementation',
        target: target('claude-code'),
        cardId,
        prompt: 'Existing MWNN card handoff prompt',
        cwd: process.cwd(),
        store: board.store,
        signal: new AbortController().signal,
      },
      {
        runProcess: async (_invocation, _signal, forwarded) => {
          receivedObserver = forwarded;
          board.mutate((current) => appendActivity(current, cardId, 'STATUS: DONE'));
          return successfulProcess();
        },
        now: () => new Date('2026-07-26T15:00:00.000Z'),
        observer,
      },
    );

    assert.equal(result.completed, true);
    assert.equal(receivedObserver, observer);
  });
});

suite('agent CLI prompt delivery over stdin', () => {
  const echoStdinScript =
    "let data = ''; process.stdin.on('data', (chunk) => { data += chunk; }); process.stdin.on('end', () => process.stdout.write(data));";

  test('the child receives the exact multi-line prompt on stdin', async () => {
    const prompt = 'Define the card.\nSecond line with "quotes", %PATH%, & symbols.\nThird line.';
    const result = await runAgentCliProcess(
      {
        provider: 'codex',
        label: 'test child',
        command: process.execPath,
        args: ['-e', echoStdinScript],
        stdin: prompt,
        cwd: process.cwd(),
      },
      new AbortController().signal,
    );

    assert.equal(result.exitCode, 0);
    assert.equal(result.stdout, prompt);
  });

  test(
    'the multi-line prompt survives a Windows .cmd shim launch intact',
    { skip: process.platform !== 'win32' },
    async () => {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mwnn-agent-cli-'));
      const shim = path.join(dir, 'echo-agent.cmd');
      // Mirrors an npm shim: a .cmd wrapper that forwards to node.
      await fs.writeFile(shim, `@"${process.execPath}" -e "${echoStdinScript.replace(/"/g, '""')}"\r\n`);
      try {
        const prompt = 'Define the card.\nSecond line with symbols & spaces.\nThird line.';
        const result = await runAgentCliProcess(
          {
            provider: 'codex',
            label: 'shim child',
            command: shim,
            args: [],
            stdin: prompt,
            cwd: dir,
          },
          new AbortController().signal,
        );

        assert.equal(result.exitCode, 0);
        assert.equal(result.stdout, prompt);
      } finally {
        await fs.rm(dir, { recursive: true, force: true });
      }
    },
  );

  test('a newline smuggled into a .cmd shim argument fails instead of truncating', {
    skip: process.platform !== 'win32',
  }, async () => {
    const result = await runAgentCliProcess(
      {
        provider: 'codex',
        label: 'shim child',
        command: 'C:\\fake\\agent.cmd',
        args: ['first line\nsecond line'],
        stdin: '',
        cwd: process.cwd(),
      },
      new AbortController().signal,
    );

    assert.equal(result.started, false);
    assert.match(result.error ?? '', /newline/);
    assert.match(result.error ?? '', /stdin/);
  });
});

suite('orchestrated dispatch model reporting', () => {
  test('records the attempt briefly in Activity and in full in CLI output without changing completion', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const output: string[] = [];
    const result = await runAgentCliCardHandoff(
      {
        kind: 'implementation',
        target: target('copilot'),
        cardId,
        prompt: 'Complete the card.',
        cwd: 'E:\\workspace',
        store: board.store,
        signal: new AbortController().signal,
      },
      {
        orchestrated: true,
        now: () => new Date('2026-10-09T12:00:00.000Z'),
        observer: { onOutput: (chunk) => output.push(chunk) },
        runProcess: async (invocation, _signal, observer) => {
          assert.ok(!invocation.args.includes('--silent'));
          observer?.onOutput?.('Using model: Copilot Default Model\n', 'stdout');
          await board.store.appendActivity(cardId, 'Finished the implementation.\nSTATUS: DONE');
          return {
            started: true,
            cancelled: false,
            exitCode: 0,
            signal: null,
            stdout: '',
            stderr: '',
          };
        },
      },
    );

    assert.equal(result.completed, true);
    assert.deepEqual(result.actualModel, {
      model: 'Copilot Default Model',
      source: 'Copilot CLI non-silent programmatic output model label',
    });
    assert.equal(result.actualModelUnavailableReason, undefined);
    const activity = board.card(cardId).activity ?? '';
    const startReport = output.find((entry) => entry.includes('Usage Orchestrator dispatch') && entry.includes('started'));
    const modelReport = output.find((entry) => entry.includes('Actual model: "Copilot Default Model"'));
    assert.ok(startReport?.includes(`Card: ${cardId}`));
    assert.match(startReport ?? '', /Stage: implementation/);
    assert.match(startReport ?? '', /Requested model: none \(source: CLI default; no model argument was supplied\)/);
    assert.ok(modelReport);
    const attemptId = /dispatch-[-a-z0-9]+/.exec(startReport ?? '')?.[0] ?? 'missing';
    assert.ok(activity.includes(`Usage Orchestrator dispatch ${attemptId} started`));
    assert.match(activity, /Stage: implementation\. CLI: GitHub Copilot CLI\.\nModel: CLI default\. Thinking level: CLI default\./);
    assert.match(activity, /Actual model: "Copilot Default Model" \(none requested\)/);
    assert.match(modelReport ?? '', /attempt: dispatch-/);
  });

  test('logs an explicit model exactly as passed and identifies its source', () => {
    const selection: AgentCliModelSelection = {
      requested: 'claude-sonnet-5-custom',
      source: 'card',
      stage: 'implementation',
      applied: true,
      args: ['--model', 'claude-sonnet-5-custom'],
    };
    const entry = formatAgentCliOrchestratedAttemptStartEntry(
      'dispatch-test-1',
      'card-test',
      'Test card',
      'Anthropic Claude Code CLI',
      'implementation',
      new Date('2026-10-09T12:00:00.000Z'),
      selection,
    );
    assert.match(entry, /Requested model: "claude-sonnet-5-custom" \(source: .*; passed to the CLI exactly as shown\)/);
    assert.match(entry, /Actual model: awaiting authoritative CLI\/session metadata/);
    assert.match(entry, /Card: card-test/);
    assert.match(entry, /Stage: implementation/);
  });

  test('labels card, stage, workspace, and escalation model sources distinctly', () => {
    const cases: readonly [AgentCliModelSelection['source'], string][] = [
      ['card', "the card's preferred model"],
      ['stage-rule', 'the AI loop stage model rule'],
      ['workspace-default', 'the user default model'],
      ['escalation', 'the AI loop model escalation ladder'],
    ];
    for (const [source, label] of cases) {
      const entry = formatAgentCliOrchestratedAttemptStartEntry(
        `dispatch-${source}`,
        'card-test',
        'Test card',
        'OpenAI Codex CLI',
        'implementation',
        new Date('2026-10-09T12:00:00.000Z'),
        {
          requested: 'model-name',
          source,
          stage: 'implementation',
          applied: true,
          args: ['--model', 'model-name'],
        },
      );
      assert.ok(entry.includes(`source: ${label}; passed to the CLI exactly as shown`));
    }
  });

  test('distinguishes a requested alias from the concrete model reported by Claude Code', async () => {
    const initial = boardWithCard();
    const state: BoardState = {
      ...initial.state,
      columns: initial.state.columns.map((column) => ({
        ...column,
        cards: column.cards.map((card) => card.id === initial.cardId
          ? { ...card, preferredModels: { 'claude-code': 'sonnet' } }
          : card),
      })),
    };
    const board = fakeStore(state);
    const output: string[] = [];
    const result = await runAgentCliCardHandoff(
      {
        kind: 'implementation',
        target: target('claude-code'),
        cardId: initial.cardId,
        prompt: 'Complete the card.',
        cwd: 'E:\\workspace',
        store: board.store,
        signal: new AbortController().signal,
      },
      {
        orchestrated: true,
        observer: { onOutput: (chunk) => output.push(chunk) },
        runProcess: async (invocation, _signal, observer) => {
          assert.ok(invocation.args.includes('--model'));
          assert.ok(invocation.args.includes('sonnet'));
          assert.ok(invocation.args.includes('stream-json'));
          observer?.onOutput?.('{"type":"system","subtype":"init","model":"claude-sonnet-5.5"}\n', 'stdout');
          await board.store.appendActivity(initial.cardId, 'Finished.\nSTATUS: DONE');
          return successfulProcess();
        },
      },
    );

    assert.equal(result.completed, true);
    assert.equal(result.modelSelection?.requested, 'sonnet');
    assert.equal(result.actualModel?.model, 'claude-sonnet-5.5');
    const activity = board.card(initial.cardId).activity ?? '';
    const requested = output.find((entry) => entry.includes('Requested model: "sonnet"'));
    const actual = output.find((entry) => entry.includes('Actual model: "claude-sonnet-5.5"'));
    assert.ok(requested);
    assert.match(requested ?? '', /source: the card's preferred model; passed to the CLI exactly as shown/);
    assert.ok(actual);
    assert.match(actual ?? '', /Claude Code stream-json system\.init\.model/);
    assert.match(activity, /Model: "sonnet" \(card\)\./);
    assert.match(activity, /Actual model: "claude-sonnet-5\.5" \(requested "sonnet"\)/);
  });

  test('records a bounded unavailable reason without changing a completed dispatch', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const output: string[] = [];
    const result = await runAgentCliCardHandoff(
      {
        kind: 'implementation',
        target: target('cursor'),
        cardId,
        prompt: 'Complete the card.',
        cwd: 'E:\\workspace',
        store: board.store,
        signal: new AbortController().signal,
      },
      {
        orchestrated: true,
        observer: { onOutput: (chunk) => output.push(chunk) },
        runProcess: async (_invocation, _signal, observer) => {
          observer?.onOutput?.('{"type":"system","subtype":"init","model":null}\n', 'stdout');
          await board.store.appendActivity(cardId, 'Finished despite missing model metadata.\nSTATUS: DONE');
          return successfulProcess();
        },
      },
    );

    assert.equal(result.completed, true);
    assert.match(result.actualModelUnavailableReason ?? '', /missing, malformed/);
    assert.equal(result.actualModel, undefined);
    const activity = board.card(cardId).activity ?? '';
    const unconfirmed = output.find((entry) => entry.includes('Runtime model not confirmed:'));
    assert.ok(unconfirmed);
    assert.match(unconfirmed ?? '', /model confirmation only; dispatch outcome is recorded separately/);
    assert.match(unconfirmed ?? '', /CLI emitted model metadata that was missing, malformed/);
    assert.match(activity, /^### \S+ - Model not confirmed: the CLI emitted model metadata that was missing, malformed[^\n]*$/m);
    assert.match(activity, /STATUS: DONE/);
  });
});

suite('agent CLI live model status for the running pill', () => {
  type ModelStatus = { requested?: string; actual?: string; thinkingLevel?: string };

  function withPreferredModels(
    initial: { readonly state: BoardState; readonly cardId: string },
    preferredModels: Record<string, string>,
  ): BoardState {
    return {
      ...initial.state,
      columns: initial.state.columns.map((column) => ({
        ...column,
        cards: column.cards.map((card) => card.id === initial.cardId
          ? { ...card, preferredModels }
          : card),
      })),
    };
  }

  async function modelStatuses(options: {
    readonly provider: AgentCliProviderId;
    readonly requested?: string;
    readonly thinkingLevel?: string;
    readonly orchestrated: boolean;
    readonly output?: string;
  }): Promise<ModelStatus[]> {
    const initial = boardWithCard();
    const withModels = options.requested === undefined
      ? initial.state
      : withPreferredModels(initial, { [options.provider]: options.requested });
    const board = fakeStore(options.thinkingLevel === undefined
      ? withModels
      : {
          ...withModels,
          columns: withModels.columns.map((column) => ({
            ...column,
            cards: column.cards.map((card) => card.id === initial.cardId
              ? { ...card, thinkingLevels: { [options.provider]: options.thinkingLevel } }
              : card),
          })),
        });
    const statuses: ModelStatus[] = [];
    await runAgentCliCardHandoff(
      {
        kind: 'implementation',
        target: target(options.provider),
        cardId: initial.cardId,
        prompt: 'Complete the card.',
        cwd: 'E:\\workspace',
        store: board.store,
        signal: new AbortController().signal,
      },
      {
        orchestrated: options.orchestrated,
        observer: { onModel: (status) => statuses.push({ ...status }) },
        runProcess: async (_invocation, _signal, observer) => {
          if (options.output !== undefined) {
            observer?.onOutput?.(options.output, 'stdout');
          }
          await board.store.appendActivity(initial.cardId, 'Finished.\nSTATUS: DONE');
          return successfulProcess();
        },
      },
    );
    return statuses;
  }

  test('reports the requested model before launch, then the actual model once the CLI confirms it', async () => {
    const statuses = await modelStatuses({
      provider: 'claude-code',
      requested: 'sonnet',
      orchestrated: true,
      output: '{"type":"system","subtype":"init","model":"claude-sonnet-5-5"}\n',
    });

    assert.deepEqual(statuses, [
      { requested: 'sonnet' },
      { requested: 'sonnet', actual: 'claude-sonnet-5-5' },
    ]);
  });

  test('reports no model when none was requested and none is confirmed', async () => {
    assert.deepEqual(await modelStatuses({ provider: 'claude-code', orchestrated: true }), [{}]);
  });

  test('reports an actual model without inventing a requested one', async () => {
    const statuses = await modelStatuses({
      provider: 'claude-code',
      orchestrated: true,
      output: '{"type":"system","subtype":"init","model":"claude-sonnet-5-5"}\n',
    });

    assert.deepEqual(statuses, [{}, { actual: 'claude-sonnet-5-5' }]);
  });

  test('keeps only the requested model when the CLI metadata is missing or malformed', async () => {
    const statuses = await modelStatuses({
      provider: 'cursor',
      requested: 'auto',
      orchestrated: true,
      output: '{"type":"system","subtype":"init","model":null}\n',
    });

    assert.deepEqual(statuses, [{ requested: 'auto' }]);
  });

  test('a direct run has no model discovery, so its pill never claims an actual model', async () => {
    const statuses = await modelStatuses({
      provider: 'claude-code',
      requested: 'sonnet',
      orchestrated: false,
      output: '{"type":"system","subtype":"init","model":"claude-sonnet-5-5"}\n',
    });

    assert.deepEqual(statuses, [{ requested: 'sonnet' }]);
  });

  test('reports the thinking level passed to the CLI alongside the model', async () => {
    const statuses = await modelStatuses({
      provider: 'claude-code',
      requested: 'sonnet',
      thinkingLevel: 'high',
      orchestrated: true,
      output: '{"type":"system","subtype":"init","model":"claude-sonnet-5-5"}\n',
    });

    assert.deepEqual(statuses, [
      { requested: 'sonnet', thinkingLevel: 'high' },
      { requested: 'sonnet', actual: 'claude-sonnet-5-5', thinkingLevel: 'high' },
    ]);
  });

  test('omits a thinking level the CLI cannot accept', async () => {
    const statuses = await modelStatuses({
      provider: 'cursor',
      requested: 'auto',
      thinkingLevel: 'high',
      orchestrated: false,
    });

    assert.deepEqual(statuses, [{ requested: 'auto' }]);
  });

  test('each dispatch reports the model requested for the provider that actually runs', async () => {
    const initial = boardWithCard();
    const board = fakeStore(withPreferredModels(initial, { 'claude-code': 'sonnet', codex: 'gpt-6.1-sol' }));
    const seen: Record<string, ModelStatus[]> = { 'claude-code': [], codex: [] };
    for (const provider of ['claude-code', 'codex'] as const) {
      await runAgentCliCardHandoff(
        {
          kind: 'implementation',
          target: target(provider),
          cardId: initial.cardId,
          prompt: 'Complete the card.',
          cwd: 'E:\\workspace',
          store: board.store,
          signal: new AbortController().signal,
        },
        {
          orchestrated: true,
          observer: { onModel: (status) => seen[provider]!.push({ ...status }) },
          runProcess: async () => {
            await board.store.appendActivity(initial.cardId, 'Finished.\nSTATUS: DONE');
            return successfulProcess();
          },
        },
      );
    }

    assert.deepEqual(seen['claude-code'], [{ requested: 'sonnet' }]);
    assert.deepEqual(seen['codex'], [{ requested: 'gpt-6.1-sol' }]);
  });
});

suite('agent CLI process cancellation', () => {
  test('aborting the signal terminates a live child process', async () => {
    const controller = new AbortController();
    const running = runAgentCliProcess(
      {
        provider: 'codex',
        label: 'test child',
        command: process.execPath,
        args: ['-e', 'setInterval(() => undefined, 1000)'],
        stdin: '',
        cwd: process.cwd(),
      },
      controller.signal,
    );
    setTimeout(() => controller.abort(), 50);

    const result = await running;
    assert.equal(result.started, true);
    assert.equal(result.cancelled, true);
    assert.notEqual(result.signal ?? result.exitCode, 0);
  });

  test('aborting a launcher terminates its descendant process tree', async () => {
    const controller = new AbortController();
    const descendantScript = 'setInterval(() => undefined, 1000)';
    const launcherScript = [
      "const { spawn } = require('node:child_process');",
      `const child = spawn(process.execPath, ['-e', ${JSON.stringify(descendantScript)}], { stdio: 'ignore' });`,
      "process.stdout.write(`${child.pid}\\n`);",
      'setInterval(() => undefined, 1000);',
    ].join(' ');
    let output = '';
    let resolveDescendant: ((pid: number) => void) | undefined;
    let rejectDescendant: ((error: Error) => void) | undefined;
    const descendant = new Promise<number>((resolve, reject) => {
      resolveDescendant = resolve;
      rejectDescendant = reject;
    });
    const discoveryTimeout = setTimeout(() => {
      rejectDescendant?.(new Error('The test launcher did not report its descendant process id.'));
    }, 2_000);
    const running = runAgentCliProcess(
      {
        provider: 'copilot',
        label: 'gh copilot process-tree test launcher',
        command: process.execPath,
        args: ['-e', launcherScript],
        stdin: '',
        cwd: process.cwd(),
      },
      controller.signal,
      {
        onOutput: (chunk, stream) => {
          if (stream !== 'stdout') {
            return;
          }
          output += chunk;
          const match = /^(\d+)\r?\n/.exec(output);
          if (match?.[1]) {
            clearTimeout(discoveryTimeout);
            resolveDescendant?.(Number(match[1]));
          }
        },
      },
    );

    let descendantPid: number | undefined;
    try {
      descendantPid = await descendant;
      assert.equal(processExists(descendantPid), true);
      controller.abort();
      const result = await running;
      assert.equal(result.cancelled, true);
      assert.equal(await waitForProcessExit(descendantPid), true, 'the descendant process survived cancellation');
    } finally {
      clearTimeout(discoveryTimeout);
      controller.abort();
      await running;
      if (descendantPid !== undefined && processExists(descendantPid)) {
        process.kill(descendantPid, 'SIGKILL');
      }
    }
  });
});

function processExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitForProcessExit(pid: number): Promise<boolean> {
  const deadline = Date.now() + 2_000;
  while (processExists(pid) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return !processExists(pid);
}

suite('terminal blocker precedence', () => {
  test('an unresolved blocker outranks a later DONE in the same dispatch', () => {
    assert.deepEqual(
      parseTerminalCardStatus('STATUS: BLOCKED: check failed\nSTATUS: DONE', 0),
      { valid: true, status: { kind: 'blocked', reason: 'check failed' } },
    );
  });

  test('the latest blocker supplies the reason despite later DONE text', () => {
    assert.deepEqual(
      parseTerminalCardStatus('STATUS: BLOCKED: first\nstatus: blocked: second\nSTATUS: DONE', 0),
      { valid: true, status: { kind: 'blocked', reason: 'second' } },
    );
  });

  test('a blocker without a reason cannot be hidden by later DONE text', () => {
    for (const marker of ['STATUS: BLOCKED', 'STATUS: BLOCKED:   ']) {
      assert.equal(parseTerminalCardStatus(`${marker}\nSTATUS: DONE`, 0).valid, false);
    }
  });

  test('blockers from earlier dispatches do not block a new dispatch', () => {
    const earlier = 'STATUS: BLOCKED: earlier dispatch\n';
    assert.deepEqual(
      parseTerminalCardStatus(`${earlier}STATUS: DONE`, earlier.length),
      { valid: true, status: { kind: 'done' } },
    );
  });

  test('rewording a resolved blocker permits completion', () => {
    assert.deepEqual(
      parseTerminalCardStatus('Initially reported as blocked: check failed; resolved below.\nSTATUS: DONE', 0),
      { valid: true, status: { kind: 'done' } },
    );
  });
});

const runAgentCliCardHandoff: typeof rawRunAgentCliCardHandoff = (handoff, options = {}) =>
  rawRunAgentCliCardHandoff(handoff, { outcomeEvidenceFactory: fakeOutcomeEvidence, ...options });

suite('handoff independent acceptance gate', () => {
  for (const kind of ['implementation', 'verification'] as const) {
    test(`${kind} rejects DONE/PASS without configured host evidence`, async () => {
      const { state, cardId } = boardWithCard();
      const board = fakeStore(state);
      // Not a git repository, so the created profile cannot produce checked evidence.
      const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'mwnn-missing-verification-profile-'));
      try {
        const result = await rawRunAgentCliCardHandoff({
          kind, target: target('copilot'), cardId, prompt: 'implement task',
          cwd, store: board.store, signal: new AbortController().signal,
        }, handoffOptions(async () => {
          board.mutate((current) => appendActivity(current, cardId,
            kind === 'implementation' ? 'STATUS: DONE' : 'VERIFY: PASS'));
          return successfulProcess();
        }));
        assert.equal(result.completed, false);
        assert.equal(result.failure, 'outcome-unverified');
        assert.match(result.reason ?? '', /verification inputs/i);
        assert.match(board.card(cardId).activity ?? '', /MWNN verification profile created[\s\S]*\.mwnn\/verification\.json/);
        const created = JSON.parse(await fs.readFile(path.join(cwd, '.mwnn', 'verification.json'), 'utf8')) as
          { defaultChecks?: string[] };
        assert.deepEqual(created.defaultChecks, ['diff']);
      } finally { await fs.rm(cwd, { recursive: true, force: true }); }
    });
  }

  test('failed host checks cannot be bypassed by agent terminal text', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const result = await runAgentCliCardHandoff({
      kind: 'implementation', target: target('copilot'), cardId, prompt: 'implement task',
      cwd: 'E:\\workspace', store: board.store, signal: new AbortController().signal,
    }, {
      ...handoffOptions(async () => {
        board.mutate((current) => appendActivity(current, cardId, 'STATUS: DONE'));
        return successfulProcess();
      }),
      outcomeEvidenceFactory: async () => ({ verify: async () => ({ valid: false, reason: 'Independent test failed.' }) }),
    });
    assert.equal(result.completed, false);
    assert.equal(result.failure, 'outcome-unverified');
    assert.doesNotMatch(board.card(cardId).activity ?? '', /independent verification receipt/);
  });

  test('host checks wait until no other agent is editing the workspace', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const lock = createWorkspaceAccessLock();
    const otherAgent = await lock.acquire('shared', new AbortController().signal);
    let checksRan = false;
    const run = runAgentCliCardHandoff({
      kind: 'implementation', target: target('copilot'), cardId, prompt: 'implement task',
      cwd: 'E:\\workspace', store: board.store, signal: new AbortController().signal,
    }, {
      ...handoffOptions(async () => {
        board.mutate((current) => appendActivity(current, cardId, 'STATUS: DONE'));
        return successfulProcess();
      }),
      workspaceLock: lock,
      outcomeEvidenceFactory: async (input) => {
        const checker = await fakeOutcomeEvidence(input);
        return { verify: async () => { checksRan = true; return checker.verify(); } };
      },
    });
    for (let i = 0; i < 20 && !/verification waiting/.test(board.card(cardId).activity ?? ''); i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    assert.match(board.card(cardId).activity ?? '', /MWNN independent verification waiting/);
    assert.equal(checksRan, false);
    otherAgent!();
    const result = await run;
    assert.equal(checksRan, true);
    assert.equal(result.completed, true);
  });

  test('Stop while host checks wait for the workspace ends without running them', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const lock = createWorkspaceAccessLock();
    const otherAgent = await lock.acquire('shared', new AbortController().signal);
    const stop = new AbortController();
    let checksRan = false;
    const run = runAgentCliCardHandoff({
      kind: 'implementation', target: target('copilot'), cardId, prompt: 'implement task',
      cwd: 'E:\\workspace', store: board.store, signal: stop.signal,
    }, {
      ...handoffOptions(async () => {
        board.mutate((current) => appendActivity(current, cardId, 'STATUS: DONE'));
        return successfulProcess();
      }),
      workspaceLock: lock,
      outcomeEvidenceFactory: async () => ({ verify: async () => { checksRan = true; return { valid: false, reason: 'unexpected' }; } }),
    });
    for (let i = 0; i < 20 && !/verification waiting/.test(board.card(cardId).activity ?? ''); i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    stop.abort();
    const result = await run;
    assert.equal(checksRan, false);
    assert.equal(result.completed, false);
    assert.equal(result.cancelled, true);
    otherAgent!();
  });

  test('a new blocker during host checks prevents accepting a previous DONE', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const result = await runAgentCliCardHandoff({
      kind: 'implementation', target: target('copilot'), cardId, prompt: 'implement task',
      cwd: 'E:\\workspace', store: board.store, signal: new AbortController().signal,
    }, {
      ...handoffOptions(async () => {
        board.mutate((current) => appendActivity(current, cardId, 'STATUS: DONE'));
        return successfulProcess();
      }),
      outcomeEvidenceFactory: async (input) => {
        const checker = await fakeOutcomeEvidence(input);
        return { verify: async () => {
          const result = await checker.verify();
          board.mutate((current) => appendActivity(current, cardId, 'STATUS: BLOCKED: review required'));
          return result;
        } };
      },
    });
    assert.equal(result.completed, false);
    assert.equal(result.failure, 'outcome-unverified');
    assert.match(result.reason ?? '', /marker changed/);
  });
});

suite('stdout-reported blocker fallback', () => {
  const codexJsonStdout = [
    JSON.stringify({ type: 'item.started', item: { id: 'item_4', type: 'command_execution', command: 'pwsh Get-Location' } }),
    JSON.stringify({ type: 'item.completed', item: { id: 'item_8', type: 'agent_message', text: 'STATUS: BLOCKED: Workspace commands are not returning output.' } }),
    JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 1 } }),
  ].join('\n');

  test('extracts the blocker from Codex JSON agent messages, plain text, and result events', () => {
    assert.equal(extractStdoutBlockedReason(codexJsonStdout), 'Workspace commands are not returning output.');
    assert.equal(extractStdoutBlockedReason('Tried.\n`STATUS: BLOCKED: no shell`\n'), 'no shell');
    assert.equal(
      extractStdoutBlockedReason(JSON.stringify({ type: 'result', result: 'Done looking.\nSTATUS: BLOCKED: sandbox hang' })),
      'sandbox hang',
    );
  });

  test('ignores DONE, the prompt placeholder, and command output', () => {
    assert.equal(extractStdoutBlockedReason('STATUS: DONE'), undefined);
    assert.equal(extractStdoutBlockedReason('  STATUS: BLOCKED: <reason> — you cannot proceed'), undefined);
    assert.equal(
      extractStdoutBlockedReason(JSON.stringify({
        type: 'item.completed',
        item: { type: 'command_execution', aggregated_output: 'STATUS: BLOCKED: from a file' },
      })),
      undefined,
    );
  });

  test('records a stdout blocker on the card and returns a blocked terminal status', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const result = await runAgentCliCardHandoff(
      {
        kind: 'implementation',
        target: target('codex'),
        cardId,
        prompt: 'do the work',
        cwd: 'E:\workspace',
        store: board.store,
        signal: new AbortController().signal,
      },
      handoffOptions(async () => ({ ...successfulProcess(), stdout: codexJsonStdout })),
    );

    assert.equal(result.completed, true);
    assert.deepEqual(result.terminalStatus, { kind: 'blocked', reason: 'Workspace commands are not returning output.' });
    const activity = board.card(cardId).activity ?? '';
    assert.match(activity, /blocker recorded by MWNN/);
    assert.match(activity, /^STATUS: BLOCKED: Workspace commands are not returning output\.$/m);
    assert.doesNotMatch(activity, /handoff failed/);
  });

  test('never accepts DONE from stdout alone', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const result = await runAgentCliCardHandoff(
      {
        kind: 'implementation',
        target: target('claude-code'),
        cardId,
        prompt: 'do the work',
        cwd: 'E:\workspace',
        store: board.store,
        signal: new AbortController().signal,
      },
      handoffOptions(async () => ({ ...successfulProcess(), stdout: 'All good.\nSTATUS: DONE' })),
    );

    assert.equal(result.completed, false);
    assert.equal(result.failure, 'missing-evidence');
  });
});

suite('Codex sandbox mode setting', () => {
  test('defaults to workspace-write and normalizes unknown values', () => {
    assert.equal(readAgentCliCodexSandboxMode(undefined), 'workspace-write');
    assert.equal(readAgentCliCodexSandboxMode('read-only'), 'workspace-write');
    assert.equal(readAgentCliCodexSandboxMode('danger-full-access'), 'danger-full-access');
  });

  test('applies the configured mode to Codex invocations only', () => {
    const restore = setAgentCliCodexSandboxModeSource(() => 'danger-full-access');
    try {
      assert.deepEqual(
        buildAgentCliInvocation(target('codex'), 'Prompt', 'E:\workspace').args,
        ['exec', '--sandbox', 'danger-full-access', '-'],
      );
      assert.deepEqual(
        buildAgentCliInvocation(target('codex'), 'Prompt', 'E:\workspace', undefined, undefined, true).args,
        ['exec', '--json', '--sandbox', 'danger-full-access', '-'],
      );
      assert.deepEqual(
        buildAgentCliInvocation(target('claude-code'), 'Prompt', 'E:\workspace').args,
        ['-p', '--permission-mode', 'bypassPermissions', '--output-format', 'text'],
      );
    } finally {
      restore();
    }
    assert.deepEqual(
      buildAgentCliInvocation(target('codex'), 'Prompt', 'E:\workspace').args,
      ['exec', '--sandbox', 'workspace-write', '-'],
    );
  });
});
