import { fakeOutcomeEvidence } from '../helpers/fakeOutcomeEvidence';
import * as assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import {
  AGENT_CLI_LABELS,
  AGENT_CLI_PROVIDER_IDS,
  resolveAgentCliTarget,
  runAgentCliCardHandoff as rawRunAgentCliCardHandoff,
  type AgentCliCardHandoff,
  type AgentCliCardHandoffResult,
  type AgentCliProcessResult,
  type AgentCliProviderId,
} from '../../src/agentCliHandoff';
import { readAgentCliModelCatalog } from '../../src/agentCliModels';
import {
  CHAT_PROVIDER_LABELS,
  createChatHandoffInFlight,
  type ChatHandoffTarget,
} from '../../src/chatHandoff';
import {
  describeAgentCliRunOutcome,
  listRunWithAiProviderChoices,
  resolveAvailableRunWithAiCliProviders,
  runCardWithAgentCli,
  type RunCardWithAgentCliDeps,
  type RunCardWithAgentCliRequest,
} from '../../src/runWithAi';
import {
  addCard,
  appendActivity,
  cloneBoard,
  defaultBoard,
  moveCard,
  setAcceptanceCriteria,
  setAssignee,
  setColumnConfig,
  setDescription,
} from '../../src/utils';
import type { Assignee, BoardState, Card, Column } from '../../src/types';

const CHAT_TARGETS: readonly ChatHandoffTarget[] = [
  { provider: 'copilot', commandId: 'workbench.action.chat.open', promptDelivery: 'query' },
  { provider: 'claude-code', commandId: 'claude-vscode.editor.open', promptDelivery: 'positional' },
];

interface FakeHandoffStore {
  store: {
    reload(): Promise<BoardState>;
    appendActivity(cardId: string, entry: string): Promise<void>;
    moveCard(cardId: string, toColumnId: string, toIndex: number): Promise<void>;
    setAssignee(cardId: string, assignee: Assignee | undefined): Promise<void>;
    setAcceptanceCriteria(cardId: string, acceptanceCriteria: string): Promise<void>;
  };
  mutate(apply: (state: BoardState) => BoardState): void;
  card(cardId: string): Card;
  columnOf(cardId: string): Column;
  appendedEntries(): readonly string[];
}

function fakeStore(initial: BoardState): FakeHandoffStore {
  let state = cloneBoard(initial);
  const appended: string[] = [];
  const card = (cardId: string): Card => {
    for (const column of state.columns) {
      const found = column.cards.find((candidate) => candidate.id === cardId);
      if (found) {
        return found;
      }
    }
    throw new Error(`Card ${cardId} not found`);
  };
  const columnOf = (cardId: string): Column => {
    const column = state.columns.find((candidate) =>
      candidate.cards.some((candidateCard) => candidateCard.id === cardId));
    if (!column) {
      throw new Error(`Card ${cardId} not found`);
    }
    return column;
  };
  return {
    store: {
      reload: async () => cloneBoard(state),
      appendActivity: async (cardId, entry) => {
        appended.push(entry);
        state = appendActivity(state, cardId, entry);
      },
      moveCard: async (cardId, toColumnId, toIndex) => {
        state = moveCard(state, cardId, toColumnId, toIndex);
      },
      setAssignee: async (cardId, assignee) => {
        state = setAssignee(state, cardId, assignee);
      },
      setAcceptanceCriteria: async (cardId, acceptanceCriteria) => {
        state = setAcceptanceCriteria(state, cardId, acceptanceCriteria);
      },
    },
    mutate(apply) {
      state = apply(state);
    },
    card,
    columnOf,
    appendedEntries: () => appended,
  };
}

function boardWithCard(defined = true): { readonly state: BoardState; readonly cardId: string } {
  let state = defaultBoard(['Backlog', 'Ready', 'In Progress', 'Verify', 'Done']);
  state = addCard(state, state.columns[2]!.id, 'Run the card via CLI');
  const cardId = state.columns[2]!.cards[0]!.id;
  state = setAssignee(state, cardId, { kind: 'ai' });
  if (defined) {
    state = setDescription(state, cardId, 'Make a CLI-backed change.');
    state = setAcceptanceCriteria(state, cardId, '- [ ] The CLI completes the work');
  }
  return { state, cardId };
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

interface DispatchHarness {
  readonly deps: RunCardWithAgentCliDeps;
  readonly infos: string[];
  readonly warnings: string[];
  readonly progressTitles: string[];
  readonly progressMessages: string[];
  refreshes: number;
}

function dispatchHarness(
  board: FakeHandoffStore,
  overrides: Partial<RunCardWithAgentCliDeps> = {},
): DispatchHarness {
  const infos: string[] = [];
  const warnings: string[] = [];
  const progressTitles: string[] = [];
  const progressMessages: string[] = [];
  const harness: DispatchHarness = {
    infos,
    warnings,
    progressTitles,
    progressMessages,
    refreshes: 0,
    deps: {
      configuredPaths: {},
      cwd: 'E:\\workspace',
      store: board.store,
      runWithProgress: (title, task) => {
        progressTitles.push(title);
        return task(new AbortController().signal, (message) => progressMessages.push(message));
      },
      showInformation: (message) => infos.push(message),
      showWarning: (message) => warnings.push(message),
      refreshBoard: () => {
        harness.refreshes += 1;
      },
      ...overrides,
    },
  };
  return harness;
}

function request(
  provider: AgentCliProviderId,
  cardId: string,
  prompt = 'Existing MWNN card handoff prompt',
  kind: RunCardWithAgentCliRequest['kind'] = 'implementation',
): RunCardWithAgentCliRequest {
  return { provider, kind, card: { id: cardId, title: 'Run the card via CLI' }, prompt };
}

/** Resolves against a fake filesystem where only `available` paths execute. */
function fakeResolver(
  available: readonly string[],
): NonNullable<RunCardWithAgentCliDeps['resolveTarget']> {
  return (provider, configuredPaths, options) =>
    resolveAgentCliTarget(provider, configuredPaths, {
      ...options,
      platform: 'win32',
      env: { PATH: 'C:\\Tools' },
      canExecute: async (candidate) =>
        available.some((path) => path.toLowerCase() === candidate.toLowerCase()),
      probeGhCopilot: async () => ({ supported: true }),
    });
}

/** Real shared handoff logic with only the process spawn stubbed out. */
function realHandoffWith(
  runProcess: (invocation: { readonly args: readonly string[]; readonly command: string; readonly stdin: string; readonly cwd: string }) => Promise<AgentCliProcessResult>,
): (handoff: AgentCliCardHandoff) => Promise<AgentCliCardHandoffResult> {
  return (handoff) =>
    runAgentCliCardHandoff(handoff, {
      runProcess: (invocation) => runProcess(invocation),
      now: () => new Date('2026-07-26T15:00:00.000Z'),
    });
}

suite('Run with AI provider selection', () => {
  test('hides orchestration by default without changing individual CLI or chat choices', () => {
    const hidden = listRunWithAiProviderChoices(CHAT_TARGETS);
    const visible = listRunWithAiProviderChoices(CHAT_TARGETS, undefined, true);
    assert.deepEqual(hidden, visible.filter((choice) => choice.kind !== 'cli' || choice.provider !== 'orchestrator'));
    assert.deepEqual(
      listRunWithAiProviderChoices([], ['codex'], false).map((choice) => choice.kind === 'cli' && choice.provider),
      ['codex'],
    );
    assert.deepEqual(listRunWithAiProviderChoices([], [], true), []);
  });

  test('offers installed chat extensions followed by all agent CLI providers and the Usage Orchestrator', () => {
    const choices = listRunWithAiProviderChoices(CHAT_TARGETS, undefined, true);

    assert.deepEqual(
      choices.map((choice) => choice.kind),
      ['chat', 'chat', ...AGENT_CLI_PROVIDER_IDS.map(() => 'cli' as const), 'cli'],
    );
    assert.deepEqual(
      choices.slice(0, 2).map((choice) => choice.label),
      [CHAT_PROVIDER_LABELS.copilot, CHAT_PROVIDER_LABELS['claude-code']],
    );
    assert.deepEqual(
      choices.slice(2).map((choice) => (choice.kind === 'cli' ? choice.provider : undefined)),
      [...AGENT_CLI_PROVIDER_IDS, 'orchestrator'],
    );
    assert.equal(choices.at(-1)?.label, 'Usage Orchestrator');
  });

  test('labels make clear which entries are CLIs and which are chat extensions', () => {
    for (const choice of listRunWithAiProviderChoices(CHAT_TARGETS, undefined, true)) {
      if (choice.kind === 'cli' && choice.provider === 'orchestrator') {
        assert.equal(choice.description, 'Local agent CLI');
        assert.match(choice.detail, /remaining usage/);
      } else if (choice.kind === 'cli') {
        assert.match(choice.label, /CLI/);
        assert.equal(choice.description, 'Local agent CLI');
        assert.match(choice.detail, /headlessly in the workspace root/);
      } else {
        assert.equal(choice.description, 'VS Code chat extension');
        assert.doesNotMatch(choice.label, /CLI/);
      }
    }
  });

  test('passes chat handoff targets through unchanged', () => {
    const choices = listRunWithAiProviderChoices(CHAT_TARGETS, undefined, true);
    const chatChoices = choices.filter((choice) => choice.kind === 'chat');
    assert.deepEqual(chatChoices.map((choice) => choice.target), [...CHAT_TARGETS]);
  });

  test('uses the Cursor editor chat label in Cursor while preserving its target and CLI choices', () => {
    const choices = listRunWithAiProviderChoices(CHAT_TARGETS, undefined, true, 'Cursor');
    const chatChoices = choices.filter((choice) => choice.kind === 'chat');
    assert.deepEqual(chatChoices.map((choice) => choice.label), ['Cursor', CHAT_PROVIDER_LABELS['claude-code']]);
    assert.deepEqual(chatChoices.map((choice) => choice.target), [...CHAT_TARGETS]);
    assert.ok(choices.filter((choice) => choice.kind === 'cli').every((choice, index) =>
      choice.kind === 'cli' && choice.provider === [...AGENT_CLI_PROVIDER_IDS, 'orchestrator'][index]));
  });

  test('keeps the GitHub Copilot chat label and handoff target in VS Code', () => {
    const choices = listRunWithAiProviderChoices(CHAT_TARGETS, undefined, true, 'Visual Studio Code');
    const copilot = choices.find((choice) => choice.kind === 'chat' && choice.target.provider === 'copilot');
    assert.equal(copilot?.label, CHAT_PROVIDER_LABELS.copilot);
    assert.deepEqual(copilot?.kind === 'chat' ? copilot.target : undefined, CHAT_TARGETS[0]);
  });

  test('still offers every CLI provider and the Usage Orchestrator when no chat extension is installed', () => {
    const choices = listRunWithAiProviderChoices([], undefined, true);
    assert.equal(choices.length, AGENT_CLI_PROVIDER_IDS.length + 1);
    assert.ok(choices.every((choice) => choice.kind === 'cli'));
  });

  test('resolveAvailableRunWithAiCliProviders filters to installed CLIs using configuredPaths and cwd', async () => {
    const observedCwds: Array<string | undefined> = [];
    const configuredPath = 'C:\\Custom\\codex.exe';
    const available = await resolveAvailableRunWithAiCliProviders(
      ['copilot', 'codex', 'claude-code', 'cursor'],
      {
        configuredPaths: { codex: `"${configuredPath}"` },
        cwd: 'E:\\workspace',
        resolveTarget: (provider, configuredPaths, options) => {
          observedCwds.push(options.cwd);
          return fakeResolver([configuredPath, 'C:\\Tools\\claude.EXE'])(
            provider,
            configuredPaths,
            options,
          );
        },
      },
    );

    assert.deepEqual(available, ['codex', 'claude-code']);
    assert.deepEqual(observedCwds, ['E:\\workspace', 'E:\\workspace', 'E:\\workspace', 'E:\\workspace']);

    const choices = listRunWithAiProviderChoices(CHAT_TARGETS, available, true);
    assert.deepEqual(
      choices.filter((choice) => choice.kind === 'cli').map((choice) => choice.provider),
      ['codex', 'claude-code', 'orchestrator'],
    );
    assert.deepEqual(
      choices.filter((choice) => choice.kind === 'chat').map((choice) => choice.target),
      [...CHAT_TARGETS],
    );
  });

  test('includes both cursor and cursor-other when Cursor Agent CLI is available, and omits both when unavailable', async () => {
    const withCursor = await resolveAvailableRunWithAiCliProviders(
      ['copilot', 'cursor'],
      { resolveTarget: fakeResolver(['C:\\Tools\\cursor-agent.EXE']) },
    );
    assert.deepEqual(withCursor, ['cursor']);
    assert.deepEqual(
      listRunWithAiProviderChoices([], withCursor, true)
        .filter((choice) => choice.kind === 'cli')
        .map((choice) => choice.provider),
      ['cursor', 'cursor-other', 'orchestrator'],
    );

    const withoutCursor = await resolveAvailableRunWithAiCliProviders(
      ['copilot', 'cursor'],
      { resolveTarget: fakeResolver(['C:\\Tools\\copilot.EXE']) },
    );
    assert.deepEqual(withoutCursor, ['copilot']);
    assert.deepEqual(
      listRunWithAiProviderChoices([], withoutCursor, true)
        .filter((choice) => choice.kind === 'cli')
        .map((choice) => choice.provider),
      ['copilot', 'orchestrator'],
    );
  });

  test('omits the Usage Orchestrator when no allowed local CLI is installed/available', async () => {
    const available = await resolveAvailableRunWithAiCliProviders(
      ['copilot', 'codex', 'claude-code', 'cursor'],
      { resolveTarget: fakeResolver([]) },
    );
    assert.deepEqual(available, []);

    const withChat = listRunWithAiProviderChoices(CHAT_TARGETS, available, true);
    assert.deepEqual(
      withChat.map((choice) => choice.kind),
      ['chat', 'chat'],
    );

    const withoutChat = listRunWithAiProviderChoices([], available, true);
    assert.deepEqual(withoutChat, []);
  });
});

suite('Run with AI agent CLI dispatch', () => {
  test('runs a card with no model of its own on the workspace default for that CLI', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    let launchedArgs: readonly string[] = [];
    const harness = dispatchHarness(board, {
      // Both CLIs are configured; only the one actually dispatched applies.
      modelCatalog: readAgentCliModelCatalog({
        'claude-code': ['claude-sonnet-5', 'claude-opus-5'],
        codex: ['gpt-5-codex'],
      }),
      resolveTarget: fakeResolver(['C:\\Tools\\claude.EXE']),
      runHandoff: realHandoffWith(async (invocation) => {
        launchedArgs = invocation.args;
        board.mutate((current) => appendActivity(current, cardId, 'STATUS: DONE'));
        return successfulProcess();
      }),
    });

    const completed = await runCardWithAgentCli(request('claude-code', cardId), harness.deps);

    assert.equal(completed, true);
    assert.deepEqual(launchedArgs, [
      '-p',
      '--permission-mode',
      'bypassPermissions',
      '--output-format',
      'text',
      '--model',
      'claude-sonnet-5',
    ]);
    assert.match(board.card(cardId).activity ?? '', /Workspace default model: claude-sonnet-5\./);
    // The default is not written back into the card.
    assert.equal(board.card(cardId).preferredModels, undefined);
    assert.equal(harness.warnings.length, 0);
  });

  test('a successful run sends the card prompt, appends the handoff Activity entry, and refreshes the board', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const prompt = 'Existing MWNN card handoff prompt\nwith details';
    const harness = dispatchHarness(board, {
      resolveTarget: fakeResolver(['C:\\Tools\\claude.EXE']),
      runHandoff: realHandoffWith(async (invocation) => {
        assert.equal(invocation.cwd, 'E:\\workspace');
        assert.equal(invocation.stdin, prompt, 'the CLI did not receive the exact prompt on stdin');
        board.mutate((current) =>
          appendActivity(current, cardId, 'Implemented and tested.\nSTATUS: DONE'));
        return successfulProcess();
      }),
    });

    const completed = await runCardWithAgentCli(request('claude-code', cardId, prompt), harness.deps);

    assert.equal(completed, true);
    const activity = board.card(cardId).activity ?? '';
    assert.match(activity, /Anthropic Claude Code CLI implementation handoff started/);
    assert.equal(harness.refreshes, 1);
    assert.equal(harness.warnings.length, 0);
    assert.match(harness.infos[0] ?? '', /Anthropic Claude Code CLI finished "Run the card via CLI"/);
    assert.match(harness.progressTitles[0] ?? '', /Anthropic Claude Code CLI/);
  });

  test('honours an agentCliPaths override containing spaces', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const configuredPath = 'C:\\Program Files\\GitHub Copilot\\copilot.exe';
    let launchedExecutable: string | undefined;
    const harness = dispatchHarness(board, {
      configuredPaths: { copilot: `"${configuredPath}"` },
      resolveTarget: fakeResolver([configuredPath]),
      runHandoff: realHandoffWith(async (invocation) => {
        launchedExecutable = invocation.command;
        board.mutate((current) => appendActivity(current, cardId, 'STATUS: DONE'));
        return successfulProcess();
      }),
    });

    const completed = await runCardWithAgentCli(request('copilot', cardId), harness.deps);

    assert.equal(completed, true);
    assert.equal(launchedExecutable, configuredPath);
  });

  test('runs a configured gh copilot launcher and parks successful work exactly like standalone Copilot', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const configuredPath = 'C:\\Program Files\\GitHub CLI\\gh.exe';
    const prompt = 'Implement the card\nthen append exact completion evidence.';
    const harness = dispatchHarness(board, {
      configuredPaths: { copilot: `"${configuredPath}"` },
      resolveTarget: fakeResolver([configuredPath]),
      runHandoff: realHandoffWith(async (invocation) => {
        assert.equal(invocation.command, configuredPath);
        assert.deepEqual(invocation.args, [
          'copilot',
          '--',
          '--allow-all-tools',
          '--no-ask-user',
          '--silent',
        ]);
        assert.equal(invocation.stdin, prompt);
        assert.equal(invocation.cwd, 'E:\\workspace');
        board.mutate((current) =>
          appendActivity(current, cardId, 'Implemented through gh.\nSTATUS: DONE'));
        return successfulProcess();
      }),
    });

    const completed = await runCardWithAgentCli(
      request('copilot', cardId, prompt),
      harness.deps,
    );

    assert.equal(completed, true);
    assert.equal(board.columnOf(cardId).title, 'Verify');
    assert.deepEqual(board.card(cardId).assignee, { kind: 'human' });
    assert.equal(board.card(cardId).acceptanceCriteria, '- [x] The CLI completes the work');
    assert.match(board.card(cardId).activity ?? '', /Run with AI parked in Verify/);
    assert.equal(harness.warnings.length, 0);
  });

  for (const provider of AGENT_CLI_PROVIDER_IDS) {
    test(`a missing ${provider} executable warns with the attempted command and records no Activity`, async () => {
      const { state, cardId } = boardWithCard();
      const board = fakeStore(state);
      const activityBefore = board.card(cardId).activity ?? '';
      const harness = dispatchHarness(board, { resolveTarget: fakeResolver([]) });

      const completed = await runCardWithAgentCli(request(provider, cardId), harness.deps);

      assert.equal(completed, false);
      assert.equal(harness.progressTitles.length, 0, 'no CLI process may be launched');
      assert.equal(board.appendedEntries().length, 0, 'no Activity entry may be recorded');
      assert.equal(board.card(cardId).activity ?? '', activityBefore);
      const warning = harness.warnings[0] ?? '';
      assert.match(warning, new RegExp(AGENT_CLI_LABELS[provider]));
      if (provider === 'copilot') {
        assert.match(warning, /neither standalone command "copilot" nor GitHub CLI command "gh"/);
        assert.match(warning, /modern `gh copilot` passthrough/);
      } else {
        assert.match(warning, /command "[^"]+" on PATH/);
        assert.match(warning, /was not found or is not executable/);
      }
      assert.ok(
        warning.includes(`agentCliPaths["${provider === 'cursor-other' ? 'cursor' : provider}"]`),
      );
    });
  }

  test('an unsuccessful exit surfaces the failure and leaves the card recoverable', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const harness = dispatchHarness(board, {
      resolveTarget: fakeResolver(['C:\\Tools\\codex.EXE']),
      runHandoff: realHandoffWith(async () => ({
        ...successfulProcess(),
        exitCode: 41,
        stderr: 'authentication expired',
      })),
    });

    const completed = await runCardWithAgentCli(request('codex', cardId), harness.deps);

    assert.equal(completed, false);
    const warning = harness.warnings[0] ?? '';
    assert.match(warning, /exit code 41/);
    assert.match(warning, /authentication expired/);
    assert.equal(harness.infos.length, 0, 'a failed run must not report success');
    const activity = board.card(cardId).activity ?? '';
    assert.match(activity, /handoff failed/);
    assert.match(activity, /card was not advanced/i);
    assert.deepEqual(board.card(cardId).assignee, { kind: 'ai' });
  });

  test('an exit without terminal card evidence is reported as a failure, not success', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const harness = dispatchHarness(board, {
      resolveTarget: fakeResolver(['C:\\Tools\\cursor-agent.EXE']),
      runHandoff: realHandoffWith(async () => successfulProcess()),
    });

    const completed = await runCardWithAgentCli(request('cursor', cardId), harness.deps);

    assert.equal(completed, false);
    assert.match(harness.warnings[0] ?? '', /no terminal `STATUS: DONE`/);
    assert.equal(harness.infos.length, 0);
  });

  test('a blocked terminal status is surfaced as a warning with the agent reason', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const harness = dispatchHarness(board, {
      resolveTarget: fakeResolver(['C:\\Tools\\claude.EXE']),
      runHandoff: realHandoffWith(async () => {
        board.mutate((current) =>
          appendActivity(current, cardId, 'STATUS: BLOCKED: credentials are missing'));
        return successfulProcess();
      }),
    });

    const completed = await runCardWithAgentCli(request('claude-code', cardId), harness.deps);

    assert.equal(completed, true);
    assert.match(harness.warnings[0] ?? '', /blocked: credentials are missing/);
    assert.equal(harness.infos.length, 0);
    assert.equal(board.columnOf(cardId).title, 'In Progress', 'a blocked card must not be moved');
    assert.deepEqual(board.card(cardId).assignee, { kind: 'ai' });
  });

  test('a finished implementation is parked in Verify and reassigned to Human, like the AI loop', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const harness = dispatchHarness(board, {
      resolveTarget: fakeResolver(['C:\\Tools\\claude.EXE']),
      runHandoff: realHandoffWith(async () => {
        board.mutate((current) =>
          appendActivity(current, cardId, 'Implemented and tested.\nSTATUS: DONE'));
        return successfulProcess();
      }),
    });

    const completed = await runCardWithAgentCli(request('claude-code', cardId), harness.deps);

    assert.equal(completed, true);
    assert.equal(board.columnOf(cardId).title, 'Verify');
    assert.deepEqual(board.card(cardId).assignee, { kind: 'human' });
    assert.equal(
      board.card(cardId).acceptanceCriteria,
      '- [x] The CLI completes the work',
      'STATUS: DONE claims every criterion is met, so the checklist is completed',
    );
    const activity = board.card(cardId).activity ?? '';
    assert.match(activity, /Run with AI parked in Verify/);
    assert.match(activity, /reassigned to Human for verification and sign-off/);
    assert.match(harness.infos[0] ?? '', /now in Verify and assigned to Human/);
  });

  test('an implementation run moves a Ready card to In Progress before dispatch, then parks it in Verify on DONE', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(setAssignee(moveCard(state, cardId, state.columns[1]!.id, 0), cardId, undefined));
    let columnAtDispatch: string | undefined;
    let assigneeAtDispatch: Assignee | undefined;
    const harness = dispatchHarness(board, {
      resolveTarget: fakeResolver(['C:\\Tools\\claude.EXE']),
      runHandoff: realHandoffWith(async () => {
        columnAtDispatch = board.columnOf(cardId).title;
        assigneeAtDispatch = board.card(cardId).assignee;
        board.mutate((current) => appendActivity(current, cardId, 'STATUS: DONE'));
        return successfulProcess();
      }),
    });

    const completed = await runCardWithAgentCli(request('claude-code', cardId), harness.deps);

    assert.equal(completed, true);
    assert.equal(columnAtDispatch, 'In Progress');
    assert.deepEqual(assigneeAtDispatch, { kind: 'ai' });
    assert.equal(board.columnOf(cardId).title, 'Verify');
    assert.deepEqual(board.card(cardId).assignee, { kind: 'human' });
    assert.equal(board.card(cardId).acceptanceCriteria, '- [x] The CLI completes the work');
    const activity = board.card(cardId).activity ?? '';
    assert.match(activity, /Auto-started in In Progress/);
    assert.match(activity, /Run with AI parked in Verify/);
  });

  test('a Ready card moved to In Progress by a run that ends BLOCKED stays in In Progress', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(moveCard(state, cardId, state.columns[1]!.id, 0));
    const harness = dispatchHarness(board, {
      resolveTarget: fakeResolver(['C:\\Tools\\claude.EXE']),
      runHandoff: realHandoffWith(async () => {
        board.mutate((current) => appendActivity(current, cardId, 'STATUS: BLOCKED: needs a human'));
        return successfulProcess();
      }),
    });

    await runCardWithAgentCli(request('claude-code', cardId), harness.deps);

    assert.equal(board.columnOf(cardId).title, 'In Progress');
    assert.deepEqual(board.card(cardId).assignee, { kind: 'ai' });
  });

  test('a definition run leaves a Ready card in Ready', async () => {
    const { state, cardId } = boardWithCard(false);
    const board = fakeStore(moveCard(state, cardId, state.columns[1]!.id, 0));
    const harness = dispatchHarness(board, {
      resolveTarget: fakeResolver(['C:\\Tools\\claude.EXE']),
      runHandoff: realHandoffWith(async () => successfulProcess()),
    });

    await runCardWithAgentCli(request('claude-code', cardId, 'Define it', 'definition'), harness.deps);

    assert.equal(board.columnOf(cardId).title, 'Ready');
    assert.doesNotMatch(board.card(cardId).activity ?? '', /Auto-start/);
  });

  test('a refused start keeps the card in Ready with a logged reason and still runs it', async () => {
    const { state, cardId } = boardWithCard();
    let next = addCard(state, state.columns[2]!.id, 'Occupying In Progress');
    next = setColumnConfig(next, next.columns[2]!.id, { wipLimit: 1 });
    const board = fakeStore(moveCard(next, cardId, next.columns[1]!.id, 0));
    let dispatched = false;
    const harness = dispatchHarness(board, {
      resolveTarget: fakeResolver(['C:\\Tools\\claude.EXE']),
      runHandoff: realHandoffWith(async () => {
        dispatched = true;
        return successfulProcess();
      }),
    });

    await runCardWithAgentCli(request('claude-code', cardId), harness.deps);

    assert.equal(dispatched, true);
    assert.equal(board.columnOf(cardId).title, 'Ready');
    assert.deepEqual(board.card(cardId).assignee, { kind: 'ai' });
    assert.match(board.card(cardId).activity ?? '', /Auto-start held in Ready\n.*"In Progress" is at its WIP limit of 1/);
  });

  test('a finished card already sitting in Verify is reassigned to Human without moving', async () => {
    const { state, cardId } = boardWithCard();
    const verifyColumnId = state.columns[3]!.id;
    const board = fakeStore(moveCard(state, cardId, verifyColumnId, 0));
    const harness = dispatchHarness(board, {
      resolveTarget: fakeResolver(['C:\\Tools\\claude.EXE']),
      runHandoff: realHandoffWith(async () => {
        board.mutate((current) => appendActivity(current, cardId, 'STATUS: DONE'));
        return successfulProcess();
      }),
    });

    const completed = await runCardWithAgentCli(request('claude-code', cardId), harness.deps);

    assert.equal(completed, true);
    assert.equal(board.columnOf(cardId).title, 'Verify');
    assert.deepEqual(board.card(cardId).assignee, { kind: 'human' });
    assert.match(board.card(cardId).activity ?? '', /Run with AI parked in Verify/);
  });

  test('a finished card stays put when the board has no Verify column', async () => {
    let state = defaultBoard(['Backlog', 'Ready', 'In Progress', 'Done']);
    state = addCard(state, state.columns[2]!.id, 'Run the card via CLI');
    const cardId = state.columns[2]!.cards[0]!.id;
    state = setAssignee(state, cardId, { kind: 'ai' });
    state = setDescription(state, cardId, 'Make a CLI-backed change.');
    state = setAcceptanceCriteria(state, cardId, '- [ ] The CLI completes the work');
    const board = fakeStore(state);
    const harness = dispatchHarness(board, {
      resolveTarget: fakeResolver(['C:\\Tools\\claude.EXE']),
      runHandoff: realHandoffWith(async () => {
        board.mutate((current) => appendActivity(current, cardId, 'STATUS: DONE'));
        return successfulProcess();
      }),
    });

    const completed = await runCardWithAgentCli(request('claude-code', cardId), harness.deps);

    assert.equal(completed, true);
    assert.equal(board.columnOf(cardId).title, 'In Progress');
    assert.deepEqual(board.card(cardId).assignee, { kind: 'ai' });
    assert.doesNotMatch(board.card(cardId).activity ?? '', /parked in/);
    assert.match(harness.infos[0] ?? '', /reported STATUS: DONE in the card Activity/);
  });

  test('a finished card stays put when Verify is at its WIP limit', async () => {
    let { state, cardId } = boardWithCard();
    const verifyColumnId = state.columns[3]!.id;
    state = setColumnConfig(state, verifyColumnId, { wipLimit: 1 });
    state = addCard(state, verifyColumnId, 'Occupies the only Verify slot');
    const board = fakeStore(state);
    const harness = dispatchHarness(board, {
      resolveTarget: fakeResolver(['C:\\Tools\\claude.EXE']),
      runHandoff: realHandoffWith(async () => {
        board.mutate((current) => appendActivity(current, cardId, 'STATUS: DONE'));
        return successfulProcess();
      }),
    });

    const completed = await runCardWithAgentCli(request('claude-code', cardId), harness.deps);

    assert.equal(completed, true);
    assert.equal(board.columnOf(cardId).title, 'In Progress');
    assert.deepEqual(board.card(cardId).assignee, { kind: 'ai' });
    assert.doesNotMatch(board.card(cardId).activity ?? '', /parked in/);
  });

  test('cancellation reports an informational stop instead of a failure', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    let controller: AbortController | undefined;
    const harness = dispatchHarness(board, {
      resolveTarget: fakeResolver(['C:\\Tools\\claude.EXE']),
      runWithProgress: (_title, task) => {
        controller = new AbortController();
        return task(controller.signal, () => undefined);
      },
      // Simulate the user cancelling the progress notification while the CLI
      // process is running: the abort lands mid-process, not before it starts.
      runHandoff: realHandoffWith(async () => {
        controller?.abort();
        return {
          started: true,
          cancelled: true,
          exitCode: null,
          signal: 'SIGTERM',
          stdout: '',
          stderr: '',
        };
      }),
    });

    const completed = await runCardWithAgentCli(request('claude-code', cardId), harness.deps);

    assert.equal(completed, false);
    assert.equal(harness.warnings.length, 0);
    assert.match(harness.infos[0] ?? '', /Stopped Anthropic Claude Code CLI/);
    assert.match(board.card(cardId).activity ?? '', /handoff cancelled/);
  });

  test('a definition run uses the definition handoff and reports the filled-in card', async () => {
    const { state, cardId } = boardWithCard(false);
    const board = fakeStore(state);
    const prompt = 'Existing MWNN definition prompt';
    const harness = dispatchHarness(board, {
      resolveTarget: fakeResolver(['C:\\Tools\\claude.EXE']),
      runHandoff: realHandoffWith(async (invocation) => {
        assert.equal(invocation.stdin, prompt, 'the CLI did not receive the definition prompt on stdin');
        board.mutate((current) =>
          setAcceptanceCriteria(
            setDescription(current, cardId, 'The agent supplied a complete definition.'),
            cardId,
            '- [ ] The new behavior is verifiable',
          ));
        return successfulProcess();
      }),
    });

    const completed = await runCardWithAgentCli(
      request('claude-code', cardId, prompt, 'definition'),
      harness.deps,
    );

    assert.equal(completed, true);
    const activity = board.card(cardId).activity ?? '';
    assert.match(activity, /Anthropic Claude Code CLI definition handoff started/);
    assert.match(board.card(cardId).description ?? '', /complete definition/);
    assert.equal(harness.warnings.length, 0);
    assert.match(harness.infos[0] ?? '', /filled in "Run the card via CLI"/);
    assert.match(harness.progressTitles[0] ?? '', /^Filling in "Run the card via CLI"/);
    assert.equal(board.columnOf(cardId).title, 'In Progress', 'a definition run never parks the card');
    assert.deepEqual(board.card(cardId).assignee, { kind: 'ai' });
  });

  test('a definition run that leaves the card undefined is surfaced as a failure', async () => {
    const { state, cardId } = boardWithCard(false);
    const board = fakeStore(state);
    const harness = dispatchHarness(board, {
      resolveTarget: fakeResolver(['C:\\Tools\\claude.EXE']),
      runHandoff: realHandoffWith(async () => successfulProcess()),
    });

    const completed = await runCardWithAgentCli(
      request('claude-code', cardId, 'define the card', 'definition'),
      harness.deps,
    );

    assert.equal(completed, false);
    assert.match(harness.warnings[0] ?? '', /still has no complete Description and Acceptance criteria/);
    assert.equal(harness.infos.length, 0);
    assert.match(board.card(cardId).activity ?? '', /definition handoff failed/);
  });

  test('builds a live-feedback observer for the run and forwards it to the handoff', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const observer = { onOutput: () => undefined };
    let observedContext: unknown;
    let forwardedObserver: unknown;
    const harness = dispatchHarness(board, {
      resolveTarget: fakeResolver(['C:\\Tools\\claude.EXE']),
      createProcessObserver: (context, reportProgress) => {
        observedContext = context;
        reportProgress('CLI output line');
        return observer;
      },
      runHandoff: async (handoff, options) => {
        forwardedObserver = options?.observer;
        return runAgentCliCardHandoff(handoff, {
          ...(options ?? {}),
          runProcess: async () => {
            board.mutate((current) => appendActivity(current, handoff.cardId, 'STATUS: DONE'));
            return successfulProcess();
          },
          now: () => new Date('2026-07-26T15:00:00.000Z'),
        });
      },
    });

    const completed = await runCardWithAgentCli(request('claude-code', cardId), harness.deps);

    assert.equal(completed, true);
    assert.deepEqual(observedContext, {
      card: { id: cardId, title: 'Run the card via CLI' },
      kind: 'implementation',
      providerLabel: AGENT_CLI_LABELS['claude-code'],
      provider: 'claude-code',
    });
    assert.equal(forwardedObserver, observer);
    assert.deepEqual(harness.progressMessages, ['CLI output line']);
  });

  test('the in-flight guard rejects a second run on the same card while a CLI run is active', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const inFlight = createChatHandoffInFlight();
    let releaseProcess: (() => void) | undefined;
    let processLaunches = 0;
    const harness = dispatchHarness(board, {
      resolveTarget: fakeResolver(['C:\\Tools\\claude.EXE']),
      runHandoff: realHandoffWith(async () => {
        processLaunches += 1;
        await new Promise<void>((resolve) => {
          releaseProcess = resolve;
        });
        board.mutate((current) => appendActivity(current, cardId, 'STATUS: DONE'));
        return successfulProcess();
      }),
    });
    const dispatch = (): Promise<boolean> =>
      runCardWithAgentCli(request('claude-code', cardId), harness.deps);

    const first = inFlight.run(cardId, dispatch);
    while (releaseProcess === undefined) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    const second = await inFlight.run(cardId, dispatch);
    assert.deepEqual(second, { started: false });
    assert.equal(processLaunches, 1, 'the guard must prevent a second CLI process');

    releaseProcess?.();
    const firstAttempt = await first;
    assert.equal(firstAttempt.started, true);
    assert.equal(firstAttempt.started ? firstAttempt.value : undefined, true);
  });
});

suite('Run with AI model-rejection recovery', () => {
  test('opens recovery and re-dispatches with the chosen model after model-rejected', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const launchedModels: string[] = [];
    let attempts = 0;
    let recoveryCalls = 0;
    const harness = dispatchHarness(board, {
      modelCatalog: readAgentCliModelCatalog({ codex: ['broken-model'] }),
      resolveTarget: fakeResolver(['C:\\Tools\\codex.EXE']),
      runHandoff: realHandoffWith(async (invocation) => {
        attempts += 1;
        const modelFlag = invocation.args.indexOf('--model');
        const model = modelFlag >= 0 ? invocation.args[modelFlag + 1] : undefined;
        if (model !== undefined) {
          launchedModels.push(model);
        }
        if (attempts === 1) {
          return {
            started: true,
            cancelled: false,
            exitCode: 1,
            signal: null,
            stdout: '',
            stderr: 'Error: unknown model "broken-model"',
          };
        }
        board.mutate((current) => appendActivity(current, cardId, 'STATUS: DONE'));
        return successfulProcess();
      }),
      recoverFromModelRejection: async (recoveryRequest) => {
        recoveryCalls += 1;
        assert.equal(recoveryRequest.provider, 'codex');
        assert.equal(recoveryRequest.rejectedModel, 'broken-model');
        assert.ok(recoveryRequest.modelSuggestions.length > 0);
        return { model: 'gpt-5.5', thinkingLevel: 'high', scope: 'workspace' };
      },
    });

    const completed = await runCardWithAgentCli(request('codex', cardId), harness.deps);

    assert.equal(completed, true);
    assert.equal(recoveryCalls, 1);
    assert.deepEqual(launchedModels, ['broken-model', 'gpt-5.5']);
    assert.equal(attempts, 2);
  });

  test('does not open recovery for usage-limit or generic process failures', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    let recoveryCalls = 0;
    for (const stderr of [
      'Error: You have exceeded your usage limit. Credits exhausted.',
      'Error: network timeout connecting to api.example.com',
      'fatal: authentication required',
    ]) {
      recoveryCalls = 0;
      const harness = dispatchHarness(board, {
        modelCatalog: readAgentCliModelCatalog({ codex: ['gpt-5.5'] }),
        resolveTarget: fakeResolver(['C:\\Tools\\codex.EXE']),
        runHandoff: realHandoffWith(async () => ({
          started: true,
          cancelled: false,
          exitCode: 1,
          signal: null,
          stdout: '',
          stderr,
        })),
        recoverFromModelRejection: async () => {
          recoveryCalls += 1;
          return { model: 'gpt-5.5', scope: 'user' };
        },
      });

      const completed = await runCardWithAgentCli(request('codex', cardId), harness.deps);
      assert.equal(completed, false, stderr);
      assert.equal(recoveryCalls, 0, `recovery must not open for: ${stderr}`);
    }
  });

  test('cancel leaves the dispatch abandoned without a second attempt', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    let attempts = 0;
    const harness = dispatchHarness(board, {
      modelCatalog: readAgentCliModelCatalog({ codex: ['broken-model'] }),
      resolveTarget: fakeResolver(['C:\\Tools\\codex.EXE']),
      runHandoff: realHandoffWith(async () => {
        attempts += 1;
        return {
          started: true,
          cancelled: false,
          exitCode: 1,
          signal: null,
          stdout: '',
          stderr: 'Error: unknown model "broken-model"',
        };
      }),
      recoverFromModelRejection: async () => undefined,
    });

    const completed = await runCardWithAgentCli(request('codex', cardId), harness.deps);
    assert.equal(completed, false);
    assert.equal(attempts, 1);
  });
});

suite('Run with AI restart handling', () => {
  test('reports the lease as running only while the CLI process runs', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const inFlight = createChatHandoffInFlight();
    let releaseProcess: (() => void) | undefined;
    let processLaunches = 0;
    const harness = dispatchHarness(board, {
      resolveTarget: fakeResolver(['C:\\Tools\\claude.EXE']),
      runHandoff: realHandoffWith(async () => {
        processLaunches += 1;
        await new Promise<void>((resolve) => {
          releaseProcess = resolve;
        });
        board.mutate((current) => appendActivity(current, cardId, 'STATUS: DONE'));
        return successfulProcess();
      }),
    });
    const first = inFlight.run(cardId, (lease) =>
      runCardWithAgentCli(request('claude-code', cardId), { ...harness.deps, lease }), { kind: 'card' });
    while (releaseProcess === undefined) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    assert.equal(inFlight.processRunning(cardId), true);

    const restart = await inFlight.restart(cardId, async () => 'second run', { kind: 'card' });
    assert.deepEqual(restart, { started: false });
    assert.equal(processLaunches, 1, 'restart must not start a second CLI process');

    releaseProcess();
    await first;
    assert.equal(inFlight.processRunning(cardId), false);
  });

  test('a restart during model recovery stops the run: no card write, no re-dispatch, no messages', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const inFlight = createChatHandoffInFlight();
    let attempts = 0;
    let answerRecovery!: () => void;
    const recoveryAnswer = new Promise<void>((resolve) => { answerRecovery = resolve; });
    let recoveryOpened = false;
    let recoverySignal: AbortSignal | undefined;
    const preferredWrites: string[] = [];
    const harness = dispatchHarness(board, {
      modelCatalog: readAgentCliModelCatalog({ codex: ['broken-model'] }),
      resolveTarget: fakeResolver(['C:\\Tools\\codex.EXE']),
      runHandoff: realHandoffWith(async () => {
        attempts += 1;
        return {
          started: true,
          cancelled: false,
          exitCode: 1,
          signal: null,
          stdout: '',
          stderr: 'Error: unknown model "broken-model"',
        };
      }),
      recoverFromModelRejection: async (_recoveryRequest, signal) => {
        recoveryOpened = true;
        recoverySignal = signal;
        await recoveryAnswer;
        return { model: 'gpt-5.5', scope: 'workspace' };
      },
    });
    const deps: RunCardWithAgentCliDeps = {
      ...harness.deps,
      store: {
        ...harness.deps.store,
        setPreferredModel: async (_id, _provider, model) => { preferredWrites.push(String(model)); },
      },
    };
    const stale = inFlight.run(cardId, (lease) =>
      runCardWithAgentCli(request('codex', cardId), { ...deps, lease }), { kind: 'card' });
    while (!recoveryOpened) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    assert.equal(inFlight.processRunning(cardId), false, 'recovery is not a running process, so it can be restarted');

    const restarted = await inFlight.restart(cardId, async () => 'fresh attempt', { kind: 'card' });
    assert.deepEqual(restarted, { started: true, value: 'fresh attempt' });
    assert.equal(recoverySignal?.aborted, true, 'the recovery prompt is told its attempt was abandoned');
    answerRecovery();
    const staleOutcome = await stale;

    assert.equal(staleOutcome.started && staleOutcome.value, false);
    assert.equal(attempts, 1, 'the abandoned attempt did not re-dispatch');
    assert.deepEqual(preferredWrites, []);
    assert.deepEqual(harness.warnings, []);
    assert.deepEqual(harness.infos, []);
  });

  test('a restart while the provider is being resolved launches nothing and writes nothing', async () => {
    const { state, cardId } = boardWithCard();
    const board = fakeStore(state);
    const inFlight = createChatHandoffInFlight();
    let finishResolve!: () => void;
    const resolving = new Promise<void>((resolve) => { finishResolve = resolve; });
    let resolveStarted = false;
    const realResolver = fakeResolver(['C:\\Tools\\claude.EXE']);
    let launches = 0;
    const harness = dispatchHarness(board, {
      resolveTarget: async (provider, paths, options) => {
        resolveStarted = true;
        await resolving;
        return realResolver(provider, paths, options);
      },
      runHandoff: realHandoffWith(async () => {
        launches += 1;
        return successfulProcess();
      }),
    });
    const stale = inFlight.run(cardId, (lease) =>
      runCardWithAgentCli(request('claude-code', cardId), { ...harness.deps, lease }), { kind: 'card' });
    while (!resolveStarted) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    await inFlight.restart(cardId, async () => 'fresh', { kind: 'card' });
    finishResolve();
    await stale;

    assert.equal(launches, 0);
    assert.deepEqual(board.appendedEntries(), []);
    assert.deepEqual(harness.warnings, []);
    assert.deepEqual(harness.infos, []);
    assert.equal(harness.progressTitles.length, 0);
  });
});

suite('Run with AI CLI outcome messages', () => {
  test('names the provider and card in every outcome', () => {
    const base = { completed: false, cancelled: false, activityBaseline: 0 };
    const done = describeAgentCliRunOutcome('GitHub Copilot CLI', 'my card', 'implementation', {
      ...base,
      completed: true,
      terminalStatus: { kind: 'done' },
    });
    assert.equal(done.severity, 'info');
    assert.match(done.message, /GitHub Copilot CLI/);
    assert.match(done.message, /my card/);

    const failed = describeAgentCliRunOutcome('GitHub Copilot CLI', 'my card', 'implementation', {
      ...base,
      reason: 'exit code 2',
    });
    assert.equal(failed.severity, 'warning');
    assert.equal(failed.message, 'exit code 2');

    const failedWithoutReason = describeAgentCliRunOutcome('GitHub Copilot CLI', 'my card', 'implementation', base);
    assert.equal(failedWithoutReason.severity, 'warning');
    assert.match(failedWithoutReason.message, /did not complete "my card"/);
  });

  test('a parked implementation names the Verify column and the Human reassignment', () => {
    const outcome = describeAgentCliRunOutcome(
      'GitHub Copilot CLI',
      'my card',
      'implementation',
      { completed: true, cancelled: false, activityBaseline: 0, terminalStatus: { kind: 'done' } },
      'Verify',
    );
    assert.equal(outcome.severity, 'info');
    assert.match(outcome.message, /now in Verify/);
    assert.match(outcome.message, /assigned to Human/);
  });

  test('a completed definition reports the filled-in definition instead of STATUS: DONE', () => {
    const outcome = describeAgentCliRunOutcome('OpenAI Codex CLI', 'my card', 'definition', {
      completed: true,
      cancelled: false,
      activityBaseline: 0,
    });
    assert.equal(outcome.severity, 'info');
    assert.match(outcome.message, /filled in "my card"/);
    assert.match(outcome.message, /Description and Acceptance criteria/);
    assert.doesNotMatch(outcome.message, /STATUS: DONE/);
  });
});

const runAgentCliCardHandoff: typeof rawRunAgentCliCardHandoff = (handoff, options = {}) =>
  rawRunAgentCliCardHandoff(handoff, { outcomeEvidenceFactory: fakeOutcomeEvidence, ...options });
