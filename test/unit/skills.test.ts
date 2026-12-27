import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { suite, test } from 'node:test';
import {
  AI_ENVIRONMENTS,
  DEFAULT_SKILLS_INSTALL_LOCATION,
  MANAGED_BLOCK_MARKER,
  parseSkillDocument,
  planSkillInstallation,
  planUserSkillInstallation,
  referencePathsForEnv,
  renderAgentsSection,
  renderAntigravitySkill,
  renderClaudeSkill,
  renderCopilotInstruction,
  renderCopilotSkill,
  renderCursorRule,
  resolveSkillsInstallLocation,
  skillFilePath,
  upsertManagedBlock,
  upsertManagedBlockPreserving,
  userCodexAgentsPath,
  userReferencePathsForEnv,
  userSkillFilePath,
  type SkillSource,
} from '../../src/skills';

const SAMPLE = [
  '---',
  'name: "MWNN Plan Import"',
  'description: "Turn a plan into cards."',
  'applyTo:',
  '  - ".mwnn/cards/**/*.md"',
  '  - ".mwnn/columns.json"',
  '---',
  '',
  '# MWNN Plan Import',
  '',
  'Body line one.',
  'Body line two.',
  '',
].join('\n');

function parseSample(): SkillSource {
  return parseSkillDocument('mwnn-plan-import', SAMPLE);
}

suite('skill document parsing', () => {
  test('extracts name, description, applyTo, and the trimmed body', () => {
    const skill = parseSample();
    assert.equal(skill.slug, 'mwnn-plan-import');
    assert.equal(skill.name, 'MWNN Plan Import');
    assert.equal(skill.description, 'Turn a plan into cards.');
    assert.deepEqual(skill.applyTo, ['.mwnn/cards/**/*.md', '.mwnn/columns.json']);
    assert.equal(skill.body, '# MWNN Plan Import\n\nBody line one.\nBody line two.');
  });

  test('falls back to the slug and empty metadata when frontmatter is absent', () => {
    const skill = parseSkillDocument('bare', 'Just a body.');
    assert.equal(skill.name, 'bare');
    assert.equal(skill.description, '');
    assert.deepEqual(skill.applyTo, []);
    assert.equal(skill.body, 'Just a body.');
  });
});

suite('per-tool skill rendering', () => {
  test('Copilot instruction keeps name/description/applyTo frontmatter and body', () => {
    const content = renderCopilotInstruction(parseSample());
    assert.match(content, /^---\n/);
    assert.match(content, /name: "MWNN Plan Import"/);
    assert.match(content, /description: "Turn a plan into cards\."/);
    assert.match(content, /applyTo:\n {2}- "\.mwnn\/cards\/\*\*\/\*\.md"\n {2}- "\.mwnn\/columns\.json"/);
    assert.match(content, /# MWNN Plan Import/);
  });

  test('Claude SKILL.md uses the slug as name and drops applyTo', () => {
    const content = renderClaudeSkill(parseSample());
    assert.match(content, /name: mwnn-plan-import/);
    assert.match(content, /description: "Turn a plan into cards\."/);
    assert.doesNotMatch(content, /applyTo/);
    assert.match(content, /Body line one\./);
  });

  test('Cursor rule emits description, comma-joined globs, and alwaysApply', () => {
    const content = renderCursorRule(parseSample());
    assert.match(content, /description: "Turn a plan into cards\."/);
    assert.match(content, /globs: \.mwnn\/cards\/\*\*\/\*\.md, \.mwnn\/columns\.json/);
    assert.match(content, /alwaysApply: false/);
    assert.match(content, /Body line two\./);
  });
});

suite('managed block upsert', () => {
  const inner = 'GENERATED BODY';

  test('creates a minimal file when there is no existing content', () => {
    const result = upsertManagedBlock('', inner);
    assert.match(result, new RegExp(`<!-- ${MANAGED_BLOCK_MARKER}:start -->\\nGENERATED BODY\\n<!-- ${MANAGED_BLOCK_MARKER}:end -->`));
    assert.match(result, /# AGENTS/);
  });

  test('appends the block below existing content without disturbing it', () => {
    const result = upsertManagedBlock('# My Agents\n\nKeep me.\n', inner);
    assert.match(result, /# My Agents\n\nKeep me\./);
    assert.match(result, /<!-- mwnn-kanban:skills:start -->\nGENERATED BODY\n<!-- mwnn-kanban:skills:end -->/);
  });

  test('replaces only the managed block on a re-run and is idempotent', () => {
    const first = upsertManagedBlock('# My Agents\n\nKeep me.\n', 'OLD');
    const second = upsertManagedBlock(first, inner);
    assert.match(second, /# My Agents\n\nKeep me\./);
    assert.match(second, /GENERATED BODY/);
    assert.doesNotMatch(second, /OLD/);
    // Applying the same content again changes nothing.
    assert.equal(upsertManagedBlock(second, inner), second);
  });
});

suite('install planning', () => {
  const skills = [parseSample(), parseSkillDocument('mwnn-card-authoring', '---\nname: "MWNN Card Authoring"\ndescription: "Card contract."\n---\n\nCard body.')];

  test('includes every supported provider environment', () => {
    assert.deepEqual([...AI_ENVIRONMENTS], ['copilot', 'codex', 'claude-code', 'cursor', 'antigravity']);
  });

  test('skillFilePath maps each environment to its native location', () => {
    assert.equal(skillFilePath('copilot', 'x'), '.github/instructions/x.instructions.md');
    assert.equal(skillFilePath('claude-code', 'x'), '.claude/skills/x/SKILL.md');
    assert.equal(skillFilePath('cursor', 'x'), '.cursor/rules/x.mdc');
    assert.equal(skillFilePath('codex', 'x'), '.agents/skills/x/SKILL.md');
    assert.equal(skillFilePath('antigravity', 'x'), '.agents/skills/x/SKILL.md');
  });

  test('Antigravity plans its workspace skills under .agents/skills without an AGENTS.md block', () => {
    const plan = planSkillInstallation(skills, ['antigravity'], '# Existing\n');
    assert.deepEqual(
      plan.writes.map((write) => write.path),
      ['.agents/skills/mwnn-plan-import/SKILL.md', '.agents/skills/mwnn-card-authoring/SKILL.md'],
    );
    assert.equal(plan.writes[0]?.content, renderAntigravitySkill(skills[0] as SkillSource));
    assert.deepEqual(plan.referencePathsByEnv.antigravity, plan.writes.map((write) => write.path));
  });

  test('Codex and Antigravity share one write per .agents/skills file', () => {
    const plan = planSkillInstallation(skills, ['antigravity', 'codex'], undefined);
    assert.deepEqual(plan.writes.map((write) => write.path), [
      '.agents/skills/mwnn-plan-import/SKILL.md',
      '.agents/skills/mwnn-card-authoring/SKILL.md',
      'AGENTS.md',
    ]);
    assert.deepEqual(plan.referencePathsByEnv.antigravity, plan.referencePathsByEnv.codex);
  });

  test('referencePathsForEnv lists per-skill files, including for Codex', () => {
    assert.deepEqual(referencePathsForEnv('copilot', ['a', 'b']), [
      '.github/instructions/a.instructions.md',
      '.github/instructions/b.instructions.md',
    ]);
    assert.deepEqual(referencePathsForEnv('codex', ['a', 'b']), ['.agents/skills/a/SKILL.md', '.agents/skills/b/SKILL.md']);
  });

  test('plans dedicated files per tool and a single AGENTS.md managed block', () => {
    const plan = planSkillInstallation(skills, ['copilot', 'claude-code', 'cursor', 'codex', 'copilot'], '# Existing\n');
    const paths = plan.writes.map((write) => write.path);

    // Two skills per tool, then the Codex pointer after its skill files, no duplicate copilot pass.
    assert.deepEqual(paths, [
      '.github/instructions/mwnn-plan-import.instructions.md',
      '.github/instructions/mwnn-card-authoring.instructions.md',
      '.claude/skills/mwnn-plan-import/SKILL.md',
      '.claude/skills/mwnn-card-authoring/SKILL.md',
      '.cursor/rules/mwnn-plan-import.mdc',
      '.cursor/rules/mwnn-card-authoring.mdc',
      '.agents/skills/mwnn-plan-import/SKILL.md',
      '.agents/skills/mwnn-card-authoring/SKILL.md',
      'AGENTS.md',
    ]);

    const agents = plan.writes.find((write) => write.path === 'AGENTS.md');
    assert.ok(agents);
    assert.match(agents.content, /# Existing/);
    assert.match(agents.content, /## MWNN Kanban skills/);
    assert.match(agents.content, /`\.agents\/skills\/mwnn-plan-import\/SKILL\.md`/);
    assert.match(agents.content, /`\.agents\/skills\/mwnn-card-authoring\/SKILL\.md`/);
    assert.doesNotMatch(agents.content, /Card body\./);

    assert.deepEqual(plan.referencePathsByEnv.codex, [
      '.agents/skills/mwnn-plan-import/SKILL.md',
      '.agents/skills/mwnn-card-authoring/SKILL.md',
    ]);
    assert.deepEqual(plan.referencePathsByEnv['claude-code'], [
      '.claude/skills/mwnn-plan-import/SKILL.md',
      '.claude/skills/mwnn-card-authoring/SKILL.md',
    ]);
  });
});

suite('user-level install planning', () => {
  const skills = [parseSample(), parseSkillDocument('mwnn-card-authoring', '---\nname: "MWNN Card Authoring"\ndescription: "Card contract."\n---\n\nCard body.')];
  const posix = { home: '/home/ada' };
  const windows = { home: 'C:\\Users\\ada' };

  test('maps Claude Code and Copilot to SKILL.md under the home folder', () => {
    assert.equal(userSkillFilePath('claude-code', 'x', posix), '/home/ada/.claude/skills/x/SKILL.md');
    assert.equal(userSkillFilePath('copilot', 'x', posix), '/home/ada/.copilot/skills/x/SKILL.md');
    assert.equal(userSkillFilePath('claude-code', 'x', windows), 'C:\\Users\\ada\\.claude\\skills\\x\\SKILL.md');
    assert.equal(userSkillFilePath('cursor', 'x', posix), undefined);
  });

  test('maps Antigravity to its global customization root ~/.gemini/config/skills', () => {
    assert.equal(userSkillFilePath('antigravity', 'x', posix), '/home/ada/.gemini/config/skills/x/SKILL.md');
    assert.equal(userSkillFilePath('antigravity', 'x', windows), 'C:\\Users\\ada\\.gemini\\config\\skills\\x\\SKILL.md');
    const plan = planUserSkillInstallation(skills, ['antigravity'], posix, undefined);
    assert.deepEqual(plan.writes.map((write) => write.path), [
      '/home/ada/.gemini/config/skills/mwnn-plan-import/SKILL.md',
      '/home/ada/.gemini/config/skills/mwnn-card-authoring/SKILL.md',
    ]);
    assert.deepEqual(plan.skippedEnvs, []);
    assert.deepEqual(userReferencePathsForEnv('antigravity', ['mwnn-plan-import', 'mwnn-card-authoring'], posix), plan.referencePathsByEnv.antigravity);
  });

  test('builds the Codex AGENTS.md path from CODEX_HOME, else ~/.codex', () => {
    assert.equal(userCodexAgentsPath(posix), '/home/ada/.codex/AGENTS.md');
    assert.equal(userCodexAgentsPath({ home: '/home/ada', codexHome: '/opt/codex/' }), '/opt/codex/AGENTS.md');
    assert.equal(userCodexAgentsPath({ home: '/home/ada', codexHome: '  ' }), '/home/ada/.codex/AGENTS.md');
    assert.equal(userSkillFilePath('codex', 'x', windows), 'C:\\Users\\ada\\.agents\\skills\\x\\SKILL.md');
    assert.equal(userSkillFilePath('codex', 'x', { home: '/home/ada', codexHome: '/opt/codex' }), '/home/ada/.agents/skills/x/SKILL.md');
  });

  test('plans Claude and Copilot SKILL.md files plus the Codex block, and skips Cursor', () => {
    const plan = planUserSkillInstallation(skills, ['claude-code', 'copilot', 'cursor', 'codex', 'claude-code'], posix, undefined);
    assert.deepEqual(
      plan.writes.map((write) => write.path),
      [
        '/home/ada/.claude/skills/mwnn-plan-import/SKILL.md',
        '/home/ada/.claude/skills/mwnn-card-authoring/SKILL.md',
        '/home/ada/.copilot/skills/mwnn-plan-import/SKILL.md',
        '/home/ada/.copilot/skills/mwnn-card-authoring/SKILL.md',
        '/home/ada/.agents/skills/mwnn-plan-import/SKILL.md',
        '/home/ada/.agents/skills/mwnn-card-authoring/SKILL.md',
        '/home/ada/.codex/AGENTS.md',
      ],
    );
    assert.deepEqual(plan.skippedEnvs, ['cursor']);
    assert.deepEqual(plan.referencePathsByEnv.cursor, []);
    assert.deepEqual(plan.referencePathsByEnv.codex, [
      '/home/ada/.agents/skills/mwnn-plan-import/SKILL.md',
      '/home/ada/.agents/skills/mwnn-card-authoring/SKILL.md',
    ]);
    assert.deepEqual(plan.referencePathsByEnv['claude-code'], [
      '/home/ada/.claude/skills/mwnn-plan-import/SKILL.md',
      '/home/ada/.claude/skills/mwnn-card-authoring/SKILL.md',
    ]);
    assert.deepEqual(plan.referencePathsByEnv.copilot, [
      '/home/ada/.copilot/skills/mwnn-plan-import/SKILL.md',
      '/home/ada/.copilot/skills/mwnn-card-authoring/SKILL.md',
    ]);
    assert.ok(plan.writes.every((write) => !write.path.includes('.cursor')));
  });

  test('renders Claude with renderClaudeSkill and Copilot in SKILL.md format', () => {
    const plan = planUserSkillInstallation(skills, ['claude-code', 'copilot'], posix, undefined);
    const [sample] = skills;
    assert.ok(sample);
    assert.equal(plan.writes[0]?.content, renderClaudeSkill(sample));
    const copilot = plan.writes[2]?.content ?? '';
    assert.equal(copilot, renderCopilotSkill(sample));
    assert.match(copilot, /^---\nname: mwnn-plan-import\ndescription: "Turn a plan into cards\."\n---\n\n# MWNN Plan Import/);
    assert.doesNotMatch(copilot, /applyTo/);
  });

  test('reference paths match the planned paths for each environment', () => {
    const plan = planUserSkillInstallation(skills, ['copilot', 'codex', 'claude-code'], windows, undefined);
    for (const env of ['copilot', 'codex', 'claude-code'] as const) {
      assert.deepEqual(userReferencePathsForEnv(env, ['mwnn-plan-import', 'mwnn-card-authoring'], windows), plan.referencePathsByEnv[env]);
    }
    assert.deepEqual(userReferencePathsForEnv('cursor', ['a'], windows), []);
  });

  test('upserts the Codex block preserving outside content byte for byte, idempotently', () => {
    const existing = '# Mine\r\n\r\nKeep   me.  \r\n';
    const plan = planUserSkillInstallation(skills, ['codex'], posix, existing);
    const first = plan.writes.at(-1)?.content ?? '';
    assert.ok(first.startsWith(existing));
    assert.match(first, /<!-- mwnn-kanban:skills:start -->\r\n## MWNN Kanban skills\r\n/);
    const second = planUserSkillInstallation(skills, ['codex'], posix, first).writes.at(-1)?.content;
    assert.equal(second, first);
  });

  test('preserving upsert replaces only the block and creates a minimal file when empty', () => {
    assert.equal(upsertManagedBlockPreserving('', 'BODY'), upsertManagedBlock('', 'BODY'));
    const before = 'top\n<!-- mwnn-kanban:skills:start -->\nOLD\n<!-- mwnn-kanban:skills:end -->\nbottom';
    assert.equal(
      upsertManagedBlockPreserving(before, 'NEW'),
      'top\n<!-- mwnn-kanban:skills:start -->\nNEW\n<!-- mwnn-kanban:skills:end -->\nbottom',
    );
    assert.equal(
      upsertManagedBlockPreserving('no newline', 'B'),
      'no newline\n\n<!-- mwnn-kanban:skills:start -->\nB\n<!-- mwnn-kanban:skills:end -->\n',
    );
  });

  test('a start marker left without its end never lets a later upsert eat user content', () => {
    const stale = 'top\n<!-- mwnn-kanban:skills:start -->\nUSER NOTES\n';
    for (const upsert of [upsertManagedBlockPreserving, upsertManagedBlock]) {
      const first = upsert(stale, 'ONE');
      const second = upsert(first, 'TWO');
      assert.match(second, /<!-- mwnn-kanban:skills:start -->\nUSER NOTES\n/);
      assert.match(second, /<!-- mwnn-kanban:skills:start -->\nTWO\n<!-- mwnn-kanban:skills:end -->\n$/);
      assert.doesNotMatch(second, /ONE/);
      assert.equal(upsert(second, 'TWO'), second);
    }
  });
});

suite('skillsInstallLocation setting resolution', () => {
  test('an unset value resolves to user', () => {
    assert.equal(resolveSkillsInstallLocation(undefined), 'user');
  });

  test('invalid values resolve to user', () => {
    for (const value of [null, '', 'Workspace', ' workspace', 'global', 42, true, {}, ['workspace']]) {
      assert.equal(resolveSkillsInstallLocation(value), 'user', `value ${JSON.stringify(value)}`);
    }
  });

  test('explicit user and workspace values resolve to their own scope', () => {
    assert.equal(resolveSkillsInstallLocation('user'), 'user');
    assert.equal(resolveSkillsInstallLocation('workspace'), 'workspace');
  });

  test('the manifest and runtime both default to user', () => {
    const manifest = JSON.parse(fs.readFileSync('package.json', 'utf8')) as {
      readonly contributes?: {
        readonly configuration?: {
          readonly properties?: Record<string, { readonly default?: unknown; readonly enum?: readonly unknown[] }>;
        };
      };
    };
    const setting = manifest.contributes?.configuration?.properties?.['mwnn-kanban.skillsInstallLocation'];
    assert.ok(setting, 'mwnn-kanban.skillsInstallLocation is contributed');
    assert.equal(setting.default, 'user');
    assert.deepEqual([...(setting.enum ?? [])].sort(), ['user', 'workspace']);
    assert.equal(DEFAULT_SKILLS_INSTALL_LOCATION, 'user');
    assert.equal(DEFAULT_SKILLS_INSTALL_LOCATION, setting.default);
    assert.equal(resolveSkillsInstallLocation(undefined), setting.default);
  });
});

suite('AGENTS.md pointer block', () => {
  const skills = ['mwnn-plan-import', 'mwnn-card-authoring'].map((slug) =>
    parseSkillDocument(slug, fs.readFileSync(`media/skills/${slug}.md`, 'utf8')),
  );

  for (const [location, root] of [['workspace', ''], ['user', '~/']] as const) {
    test(`stays within 1,500 characters and says when to read each ${location} skill file`, () => {
      const section = renderAgentsSection(skills, location);
      const block = upsertManagedBlock('', section).replace('# AGENTS\n\n', '').trimEnd();
      assert.ok(block.startsWith(`<!-- ${MANAGED_BLOCK_MARKER}:start -->`));
      // Measured with CRLF, the longest form the block is written in.
      const length = block.split('\n').join('\r\n').length;
      assert.ok(length <= 1500, `block is ${length} characters`);

      assert.match(section, /Before you create, move or edit an MWNN card file .*read the MWNN Card Authoring skill file in full/);
      for (const skill of skills) {
        const line = section.split('\n').find((candidate) => candidate.includes(`**${skill.name}**`)) ?? '';
        assert.ok(line.includes(`\`${root}.agents/skills/${skill.slug}/SKILL.md\``), line);
        assert.match(line, /: Use when .*\.$/);
        assert.ok(!section.includes(skill.body));
      }
      assert.match(section, /moving cards between columns/, 'the period in "e.g." does not cut the description short');
    });
  }
});

suite('bundled skill scheduling guidance', () => {
  const authoring = parseSkillDocument(
    'mwnn-card-authoring',
    fs.readFileSync('media/skills/mwnn-card-authoring.md', 'utf8'),
  );
  const planImport = parseSkillDocument(
    'mwnn-plan-import',
    fs.readFileSync('media/skills/mwnn-plan-import.md', 'utf8'),
  );

  test('card authoring description covers scheduling, dependencies, moving cards, and length limit', () => {
    const { description } = authoring;
    assert.match(description, /\bscheduledFor\b/);
    assert.match(description, /\bdependsOn\b/);
    assert.match(description, /moving cards/i);
    assert.ok(description.length <= 1024, `expected description length <= 1024, got ${description.length}`);
  });

  test('card authoring teaches scheduledFor format, judgment, and effects', () => {
    const body = authoring.body;
    assert.match(body, /### Scheduling a card/);
    assert.match(body, /scheduledFor: "YYYY-MM-DDTHH:mm"/);
    assert.match(body, /no UTC conversion/);
    assert.match(body, /local midnight \(`"2026-11-01T00:00"`\)/);
    assert.match(body, /delete the `scheduledFor` line entirely/);
    assert.match(body, /explicit start \/ not-before time/);
    assert.match(body, /\*\*Never set it\*\* from deadlines, due dates/);
    assert.match(body, /metadata timestamps/);
    assert.match(body, /does not count toward Ready reverse-WIP/);
    assert.match(body, /the AI Loop skips\s+it/);
    assert.match(body, /relocated back to Ready/);
    assert.match(body, /unfinished\s+dependencies still block the card/);
  });

  test('card authoring teaches Done moves land at the top of the column', () => {
    const body = authoring.body;
    assert.match(body, /role` is `done`/);
    assert.match(body, /place it at the \*\*top\*\*/);
    assert.match(body, /strictly less than every other card already in\s+that Done column/);
    assert.match(body, /Do not append after the maximum for Done moves/);
  });

  test('card authoring teaches human-gated criteria and timestamped Activity headings', () => {
    const body = authoring.body;
    assert.match(body, /### Criteria that need a human gate/);
    assert.match(body, /pushing, deploying, publishing, or making paid calls/);
    assert.match(body, /\*\*Split it out \(preferred\)\.\*\*/);
    assert.match(body, /`dependsOn: \[<implementation card id>\]`, assigned `\{ kind: human \}`/);
    assert.match(body, /\*\*Keep it, and plan the stop\.\*\*/);
    assert.match(body, /`STATUS: BLOCKED: awaiting push\s+approval`/);
    assert.match(body, /`### <ISO 8601 UTC timestamp> - <summary>`/);
    assert.match(body, /do not write date-only headings/);
  });

  test('card authoring forbids self-truncating rewrites and asks for a reparse', () => {
    const body = authoring.body;
    assert.match(body, /Change an existing card without emptying it/);
    assert.match(body, /`open\(path, 'a'\)`, `fs\.appendFileSync`/);
    assert.match(body, /`open\(path, 'w'\)\.write\(open\(path\)\.read\(\) \+ entry\)`/);
    assert.match(body, /empties the file before the read runs/);
    assert.match(body, /re-read every card you touched/);
  });

  test('plan import schedule rules stay consistent with card authoring', () => {
    const body = planImport.body;
    assert.match(body, /only explicit start\/not-before schedules/);
    assert.match(body, /never deadlines, due\/target dates/);
    assert.match(body, /JSON-quoted local `YYYY-MM-DDTHH:mm`/);
    assert.match(body, /date-only expands to `T00:00`/);
    assert.match(body, /Ready reverse-WIP/);
    assert.match(body, /relocate a blocked card beyond Ready back to Ready/);
    assert.match(body, /Scheduling a\s+card/);
  });

  test('every rendered install target carries the authoring schedule guidance', () => {
    const plan = planSkillInstallation([planImport, authoring], [...AI_ENVIRONMENTS], undefined);
    const authoringWrites = plan.writes.filter(
      (write) => write.path.includes('mwnn-card-authoring'),
    );
    // Codex and Antigravity share one `.agents/skills` file, so count distinct targets.
    const targets = new Set(AI_ENVIRONMENTS.map((env) => skillFilePath(env, 'mwnn-card-authoring')));
    assert.equal(authoringWrites.length, targets.size);
    for (const write of authoringWrites) {
      assert.match(write.content, /### Scheduling a card/, write.path);
    }
  });
});
