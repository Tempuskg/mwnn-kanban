import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as vm from 'node:vm';
import { suite, test } from 'node:test';
import * as aiLoopProvider from '../../src/aiLoopProvider';
import {
  AGENT_CLI_LABELS,
  agentCliExecutableProvider,
  type AgentCliExecutableProviderId,
  type AgentCliPathOverrides,
  type AgentCliProviderId,
  type AgentCliResolution,
  type ExecutableDiscoveryOptions,
} from '../../src/agentCliHandoff';
import {
  CHAT_PROVIDER_LABELS,
  type ChatHandoffTarget,
} from '../../src/chatHandoff';
import * as runWithAi from '../../src/runWithAi';
import type { ResolveAvailableRunWithAiCliProvidersOptions } from '../../src/runWithAi';

const EMPTY_PICKER_WARNING =
  'No supported AI chat extension or installed local agent CLI was found. Install a supported AI chat extension or install/enable a local agent CLI in settings.';

const CHAT_TARGETS: readonly ChatHandoffTarget[] = [
  { provider: 'copilot', commandId: 'workbench.action.chat.open', promptDelivery: 'query' },
];

interface HarnessOptions {
  readonly licensed: boolean;
  readonly allowedProviders?: readonly AgentCliExecutableProviderId[];
  readonly availableExecutables?: readonly AgentCliExecutableProviderId[];
  readonly chatTargets?: readonly ChatHandoffTarget[];
}

// Exercise the actual compiled extension-host picker bodies with UI/discovery
// fakes, without importing vscode or activating the extension in node:test.
const extension = fs.readFileSync('dist-test/src/extension.js', 'utf8');
function pickerBody(name: string): string {
  const start = extension.indexOf(`async function ${name}(`);
  assert.ok(start >= 0, `Missing picker ${name}`);
  const end = extension.indexOf('\n}', start);
  assert.ok(end > start);
  return extension.slice(start, end + 2);
}

function normalizeHarnessOptions(licensedOrOptions: boolean | HarnessOptions): HarnessOptions {
  return typeof licensedOrOptions === 'boolean' ? { licensed: licensedOrOptions } : licensedOrOptions;
}

function fakeResolveTarget(
  availableExecutables: ReadonlySet<AgentCliExecutableProviderId>,
): (
  provider: AgentCliProviderId,
  configuredPaths: AgentCliPathOverrides,
  options: ExecutableDiscoveryOptions,
) => Promise<AgentCliResolution> {
  return async (provider) => {
    const executableProvider = agentCliExecutableProvider(provider);
    if (availableExecutables.has(executableProvider)) {
      return {
        available: true,
        target: {
          provider,
          label: AGENT_CLI_LABELS[provider],
          executable: executableProvider,
          launcher: 'standalone',
        },
      };
    }
    return {
      available: false,
      provider,
      attemptedCommand: executableProvider,
      reason: `${AGENT_CLI_LABELS[provider]} is unavailable in the license-boundary harness.`,
    };
  };
}

function harness(licensedOrOptions: boolean | HarnessOptions) {
  const options = normalizeHarnessOptions(licensedOrOptions);
  const licensed = options.licensed;
  const allowedProviders = options.allowedProviders ?? ['codex', 'copilot'];
  const availableExecutables = new Set(options.availableExecutables ?? allowedProviders);
  const chatTargets = options.chatTargets ?? [];
  const resolveTarget = fakeResolveTarget(availableExecutables);
  const targets = [
    { provider: 'codex', label: 'Codex CLI', executable: 'codex' },
    { provider: 'copilot', label: 'Copilot CLI', executable: 'copilot' },
  ];
  let discoveries = 0;
  let guidance = 0;
  let offered: readonly { label: string }[] = [];
  let opened = false;
  const warnings: string[] = [];
  const sandbox = {
    pro_1: { canUseUsageOrchestrator: async (_folder: unknown, prompt = false) => {
      if (!licensed && prompt) { guidance++; }
      return licensed;
    } },
    aiLoopProvider_1: aiLoopProvider,
    runWithAi_1: {
      ...runWithAi,
      // Keep the 1.0.26 availability filter, but never consult PATH, gh, or
      // the local machine's installed agent CLIs.
      resolveAvailableRunWithAiCliProviders: (
        providers: readonly AgentCliExecutableProviderId[],
        resolveOptions: ResolveAvailableRunWithAiCliProvidersOptions = {},
      ) => runWithAi.resolveAvailableRunWithAiCliProviders(providers, {
        ...resolveOptions,
        resolveTarget,
      }),
    },
    readAiLoopProvider: () => 'orchestrator',
    getImplicitWorkspaceFolder: () => undefined,
    readAgentCliPaths: () => ({}),
    readAllowedAgentCliProviders: () => allowedProviders,
    readUsageOrchestratorExcludedClis: () => [],
    discoverChatHandoffTargets: async () => ({ targets: chatTargets }),
    agentCliHandoff_1: {
      resolveAllAgentCliTargets: async () => {
        discoveries++;
        return targets.map((target) => ({ available: true, target }));
      },
      resolveAgentCliTarget: async () => ({ available: true, target: targets[0] }),
    },
    vscode: { env: { appName: 'Visual Studio Code' }, window: {
      showQuickPick: async (choices: readonly { label: string }[]) => {
        opened = true;
        offered = choices;
        return choices.find((choice) => choice.label === 'Usage Orchestrator') ?? choices[0];
      },
      showWarningMessage: (message: string) => {
        warnings.push(message);
      },
    } },
  };
  const context = vm.createContext(sandbox);
  const loop = vm.runInContext(`${pickerBody('pickAiLoopTarget')}\n${pickerBody('pickAgentCliTarget')}\npickAiLoopTarget`, context) as (cwd: string) => Promise<{ orchestrated?: boolean } | undefined>;
  const cli = vm.runInContext('pickAgentCliTarget', context) as (cwd: string, preference: string) => Promise<{ orchestrated: boolean } | undefined>;
  const card = vm.runInContext(`${pickerBody('pickRunWithAiProvider')}\npickRunWithAiProvider`, context) as () => Promise<unknown>;
  return {
    loop,
    cli,
    card,
    discoveries: () => discoveries,
    guidance: () => guidance,
    labels: () => Array.from(offered, (choice) => choice.label),
    opened: () => opened,
    warnings: () => warnings,
    resetPicker: () => {
      opened = false;
      offered = [];
    },
  };
}

suite('Extension-host provider picker license boundary', () => {
  test('saved orchestrator preference stops with guidance before discovery or dispatch', async () => {
    const h = harness(false);
    assert.equal(await h.loop('/workspace'), undefined);
    assert.equal(h.guidance(), 1);
    assert.equal(h.discoveries(), 0);
  });
  test('both pickers hide orchestration without a key and preserve individual choices', async () => {
    const h = harness(false);
    assert.equal((await h.cli('/workspace', 'prompt'))?.orchestrated, false);
    assert.deepEqual(h.labels(), ['Codex CLI', 'Copilot CLI']);
    h.resetPicker();
    const choice = await h.card();
    assert.ok(choice);
    assert.equal(h.opened(), true);
    assert.deepEqual(h.warnings(), []);
    assert.ok(!h.labels().includes('Usage Orchestrator'));
    assert.ok(h.labels().includes('OpenAI Codex CLI'));
    assert.equal((await h.cli('/workspace', 'codex'))?.orchestrated, false);
    assert.equal(h.guidance(), 0);
  });
  test('eligible license offers orchestration in both pickers and starts a saved preference', async () => {
    const h = harness(true);
    assert.equal((await h.cli('/workspace', 'prompt'))?.orchestrated, true);
    assert.ok(h.labels().includes('Usage Orchestrator'));
    h.resetPicker();
    const choice = await h.card();
    assert.ok(choice);
    assert.equal(h.opened(), true);
    assert.ok(h.labels().includes('Usage Orchestrator'));
    assert.equal((await h.loop('/workspace'))?.orchestrated, true);
  });
  test('Run with AI lists only allowed CLIs whose executables resolve', async () => {
    const h = harness({
      licensed: false,
      allowedProviders: ['codex', 'copilot', 'claude-code'],
      availableExecutables: ['codex'],
    });
    await h.card();
    assert.equal(h.opened(), true);
    assert.deepEqual(h.labels(), ['OpenAI Codex CLI']);
  });
  test('Run with AI shows both Cursor identities when the Cursor Agent CLI executable resolves', async () => {
    const h = harness({
      licensed: false,
      allowedProviders: ['cursor'],
      availableExecutables: ['cursor'],
    });
    await h.card();
    assert.deepEqual(h.labels(), ['Cursor Agent CLI', 'Cursor Agent CLI Other']);
  });
  test('Run with AI hides both Cursor identities when the Cursor Agent CLI executable is unavailable', async () => {
    const h = harness({
      licensed: false,
      allowedProviders: ['copilot', 'cursor'],
      availableExecutables: ['copilot'],
    });
    await h.card();
    assert.deepEqual(h.labels(), ['GitHub Copilot CLI']);
    assert.ok(!h.labels().includes('Cursor Agent CLI'));
    assert.ok(!h.labels().includes('Cursor Agent CLI Other'));
  });
  test('Run with AI omits Usage Orchestrator when no allowed local CLI is available', async () => {
    const h = harness({
      licensed: true,
      allowedProviders: ['codex', 'copilot'],
      availableExecutables: [],
      chatTargets: CHAT_TARGETS,
    });
    await h.card();
    assert.equal(h.opened(), true);
    assert.deepEqual(h.labels(), [CHAT_PROVIDER_LABELS.copilot]);
    assert.ok(!h.labels().includes('Usage Orchestrator'));
  });
  test('Run with AI still lists installed chat targets beside available CLIs', async () => {
    const h = harness({
      licensed: false,
      allowedProviders: ['codex', 'copilot'],
      availableExecutables: ['codex'],
      chatTargets: CHAT_TARGETS,
    });
    await h.card();
    assert.deepEqual(h.labels(), [CHAT_PROVIDER_LABELS.copilot, 'OpenAI Codex CLI']);
  });
  test('Run with AI warns instead of opening an empty picker when nothing is available', async () => {
    const h = harness({
      licensed: true,
      allowedProviders: ['codex', 'copilot'],
      availableExecutables: [],
    });
    assert.equal(await h.card(), undefined);
    assert.equal(h.opened(), false);
    assert.deepEqual(h.warnings(), [EMPTY_PICKER_WARNING]);
  });
});
