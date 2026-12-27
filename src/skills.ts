/**
 * Installable AI "skills" for MWNN Kanban.
 *
 * The extension ships two skill documents (plan-import and card-authoring) and,
 * when a plan is imported, installs them into whichever AI tools a workspace
 * uses so the guidance travels with the project — on any machine — or, when the
 * user prefers, into each tool's user-level folder under their home. This module is
 * pure (no `vscode`/Node fs): it parses a bundled skill document and renders it
 * into each tool's native format, and plans the set of files to write. The thin
 * filesystem/detection layer lives in the extension host.
 */

/** AI tools we can install skills for. */
export type AiEnvironment = 'copilot' | 'codex' | 'claude-code' | 'cursor' | 'antigravity';

export const AI_ENVIRONMENTS: readonly AiEnvironment[] = ['copilot', 'codex', 'claude-code', 'cursor', 'antigravity'];

/** A parsed skill document: metadata plus the markdown body (no frontmatter). */
export interface SkillSource {
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly applyTo: readonly string[];
  readonly body: string;
}

export interface SkillFileWrite {
  /** Workspace-relative path, forward slashes. */
  readonly path: string;
  readonly content: string;
}

export interface SkillInstallPlan {
  readonly writes: readonly SkillFileWrite[];
  /** Workspace-relative paths an agent for each environment should read. */
  readonly referencePathsByEnv: Readonly<Record<AiEnvironment, readonly string[]>>;
}

/** Delimiter used to manage our section inside a shared file (Codex AGENTS.md). */
export const MANAGED_BLOCK_MARKER = 'mwnn-kanban:skills';

/** Parse a bundled skill markdown document into metadata + body. */
export function parseSkillDocument(slug: string, raw: string): SkillSource {
  const normalized = raw.replace(/\r\n?/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const frontmatter = match ? (match[1] ?? '') : '';
  const body = (match ? (match[2] ?? '') : normalized).trim();

  return {
    slug,
    name: frontScalar(frontmatter, 'name') ?? slug,
    description: frontScalar(frontmatter, 'description') ?? '',
    applyTo: frontList(frontmatter, 'applyTo'),
    body,
  };
}

/**
 * Where a skill file lives in the workspace for a given environment. Antigravity
 * reads the same `.agents/skills` customization root as Codex, so both share one file.
 */
export function skillFilePath(env: AiEnvironment, slug: string): string {
  switch (env) {
    case 'copilot':
      return `.github/instructions/${slug}.instructions.md`;
    case 'claude-code':
      return `.claude/skills/${slug}/SKILL.md`;
    case 'cursor':
      return `.cursor/rules/${slug}.mdc`;
    case 'codex':
    case 'antigravity':
      return `.agents/skills/${slug}/SKILL.md`;
  }
}

/** The paths an agent working in `env` should read to find the installed skills. */
export function referencePathsForEnv(env: AiEnvironment, slugs: readonly string[]): string[] {
  return slugs.map((slug) => skillFilePath(env, slug));
}

/** GitHub Copilot `.github/instructions/<slug>.instructions.md`. */
export function renderCopilotInstruction(skill: SkillSource): string {
  const lines = ['---', `name: ${quote(skill.name)}`, `description: ${quote(skill.description)}`];
  if (skill.applyTo.length > 0) {
    lines.push('applyTo:');
    for (const glob of skill.applyTo) {
      lines.push(`  - ${quote(glob)}`);
    }
  }
  lines.push('---', '', skill.body, '');
  return lines.join('\n');
}

/** Claude Code `.claude/skills/<slug>/SKILL.md`. */
export function renderClaudeSkill(skill: SkillSource): string {
  return ['---', `name: ${skill.slug}`, `description: ${quote(skill.description)}`, '---', '', skill.body, ''].join('\n');
}

/** Cursor `.cursor/rules/<slug>.mdc`. */
export function renderCursorRule(skill: SkillSource): string {
  return [
    '---',
    `description: ${quote(skill.description)}`,
    `globs: ${skill.applyTo.join(', ')}`,
    'alwaysApply: false',
    '---',
    '',
    skill.body,
    '',
  ].join('\n');
}

/** Codex `.agents/skills/<slug>/SKILL.md`, at either scope. */
export function renderCodexSkill(skill: SkillSource): string {
  return renderClaudeSkill(skill);
}

/** Antigravity `skills/<slug>/SKILL.md`, in `.agents/` or the user's `~/.gemini/config/`. */
export function renderAntigravitySkill(skill: SkillSource): string {
  return renderClaudeSkill(skill);
}

/**
 * The body of our managed section for Codex AGENTS.md. AGENTS.md is loaded into
 * every run, so this only points at the skill files. Codex may list skills by
 * name and location alone, so the pointer also says when to read each one.
 */
export function renderAgentsSection(skills: readonly SkillSource[], location: SkillsInstallLocation): string {
  const root = location === 'user' ? '~/' : '';
  return [
    '## MWNN Kanban skills',
    '',
    'Before you create, move or edit an MWNN card file (`.mwnn/cards/*.md`, or the configured board folder), read the MWNN Card Authoring skill file in full. Open these files only when they apply:',
    '',
    ...skills.map(
      (skill) => `- **${skill.name}** (\`${root}${skillFilePath('codex', skill.slug)}\`): ${firstSentence(skill.description)}`,
    ),
  ].join('\n');
}

/** The leading sentence; a period before a lowercase word (`e.g. this`) does not end it. */
function firstSentence(text: string): string {
  return text.match(/^.*?\.(?=\s+[A-Z]|$)/)?.[0] ?? text;
}

/**
 * Insert or refresh a delimited managed block inside `existing`, leaving the
 * rest of the file untouched. Creates a minimal file when `existing` is empty.
 * Idempotent: running it again with the same `inner` yields the same output.
 */
export function upsertManagedBlock(existing: string, inner: string, marker: string = MANAGED_BLOCK_MARKER): string {
  const start = `<!-- ${marker}:start -->`;
  const end = `<!-- ${marker}:end -->`;
  const block = `${start}\n${inner}\n${end}`;
  const base = existing.replace(/\r\n?/g, '\n');

  const region = findManagedRegion(base, start, end);
  if (region) {
    const replaced = `${base.slice(0, region.from)}${block}${base.slice(region.to)}`;
    return `${replaced.trimEnd()}\n`;
  }

  const trimmed = base.trimEnd();
  if (trimmed.length === 0) {
    return `# AGENTS\n\n${block}\n`;
  }
  return `${trimmed}\n\n${block}\n`;
}

/**
 * Plan every file write needed to install `skills` for the given `envs`.
 * Per-tool files are rendered outright, once per path (Codex and Antigravity
 * share `.agents/skills`). Codex also gets a managed pointer block folded into
 * `existingAgentsMd` (its current content, if any), planned after the skill files
 * so a failed write never leaves a pointer to a missing file.
 */
export function planSkillInstallation(
  skills: readonly SkillSource[],
  envs: readonly AiEnvironment[],
  existingAgentsMd: string | undefined,
): SkillInstallPlan {
  const writes: SkillFileWrite[] = [];
  const referencePathsByEnv: Record<AiEnvironment, string[]> = {
    copilot: [],
    codex: [],
    'claude-code': [],
    cursor: [],
    antigravity: [],
  };

  for (const env of dedupe(envs)) {
    for (const skill of skills) {
      const path = skillFilePath(env, skill.slug);
      if (!writes.some((write) => write.path === path)) {
        writes.push({ path, content: renderWorkspaceSkill(env, skill) });
      }
      referencePathsByEnv[env].push(path);
    }
    if (env === 'codex') {
      writes.push({
        path: 'AGENTS.md',
        content: upsertManagedBlock(existingAgentsMd ?? '', renderAgentsSection(skills, 'workspace')),
      });
    }
  }

  return { writes, referencePathsByEnv };
}

/** Where `Import Plan` installs the skills: into the workspace, or the user's home folder. */
export type SkillsInstallLocation = 'workspace' | 'user';

/** The contributed default for `mwnn-kanban.skillsInstallLocation`. */
export const DEFAULT_SKILLS_INSTALL_LOCATION: SkillsInstallLocation = 'user';

/**
 * Resolves the raw `mwnn-kanban.skillsInstallLocation` value. Only an explicit
 * `workspace` opts in to workspace installation; a missing or invalid value falls
 * back to the user-level default.
 */
export function resolveSkillsInstallLocation(value: unknown): SkillsInstallLocation {
  return value === 'workspace' ? 'workspace' : DEFAULT_SKILLS_INSTALL_LOCATION;
}

/** Absolute user-level folders, resolved by the extension host. */
export interface UserSkillFolders {
  /** The user's home folder. */
  readonly home: string;
  /** `CODEX_HOME`, when set; otherwise Codex uses `<home>/.codex`. */
  readonly codexHome?: string;
}

export interface UserSkillInstallPlan {
  /** Absolute paths, joined with the separator the supplied folders use. */
  readonly writes: readonly SkillFileWrite[];
  /** Absolute paths an agent for each environment should read. */
  readonly referencePathsByEnv: Readonly<Record<AiEnvironment, readonly string[]>>;
  /** Environments with no file-based user-level location (Cursor), so nothing was planned. */
  readonly skippedEnvs: readonly AiEnvironment[];
}

/** The Codex user-level `AGENTS.md`: `$CODEX_HOME/AGENTS.md`, else `~/.codex/AGENTS.md`. */
export function userCodexAgentsPath(folders: UserSkillFolders): string {
  const codexHome = folders.codexHome?.trim();
  return codexHome ? joinPath(codexHome, 'AGENTS.md') : joinPath(folders.home, '.codex', 'AGENTS.md');
}

/**
 * Where a skill lives at user level for `env`, or `undefined` when the tool has
 * no file-based user location (Cursor keeps user rules in its settings UI).
 */
export function userSkillFilePath(env: Exclude<AiEnvironment, 'cursor'>, slug: string, folders: UserSkillFolders): string;
export function userSkillFilePath(env: AiEnvironment, slug: string, folders: UserSkillFolders): string | undefined;
export function userSkillFilePath(env: AiEnvironment, slug: string, folders: UserSkillFolders): string | undefined {
  switch (env) {
    case 'copilot':
    case 'claude-code':
    case 'codex':
    case 'antigravity':
      return userSkillMdPath(env, slug, folders);
    case 'cursor':
      return undefined;
  }
}

/** The absolute user-level paths an agent working in `env` should read (none for Cursor). */
export function userReferencePathsForEnv(
  env: AiEnvironment,
  slugs: readonly string[],
  folders: UserSkillFolders,
): string[] {
  if (env === 'cursor') {
    return [];
  }
  return slugs.map((slug) => userSkillMdPath(env, slug, folders));
}

/** GitHub Copilot user-level `~/.copilot/skills/<slug>/SKILL.md`. */
export function renderCopilotSkill(skill: SkillSource): string {
  return renderClaudeSkill(skill);
}

/**
 * Like `upsertManagedBlock`, but for a file the user owns: every byte outside
 * the managed block is kept exactly as it was (line endings and trailing
 * whitespace included), and the block follows the file's line endings.
 * Idempotent: running it again with the same `inner` yields the same output.
 */
export function upsertManagedBlockPreserving(
  existing: string,
  inner: string,
  marker: string = MANAGED_BLOCK_MARKER,
): string {
  if (existing.trim().length === 0) {
    return upsertManagedBlock('', inner, marker);
  }

  const eol = existing.includes('\r\n') ? '\r\n' : '\n';
  const start = `<!-- ${marker}:start -->`;
  const end = `<!-- ${marker}:end -->`;
  const block = [start, inner, end].join('\n').replace(/\r\n?/g, '\n').split('\n').join(eol);

  const region = findManagedRegion(existing, start, end);
  if (region) {
    return `${existing.slice(0, region.from)}${block}${existing.slice(region.to)}`;
  }

  const separator = existing.endsWith('\n') ? eol : `${eol}${eol}`;
  return `${existing}${separator}${block}${eol}`;
}

/**
 * Refresh an existing delimited managed block in place while keeping every byte
 * outside the block unchanged. Returns `undefined` when no managed block exists.
 */
export function refreshManagedBlock(
  existing: string,
  inner: string,
  marker: string = MANAGED_BLOCK_MARKER,
): string | undefined {
  const start = `<!-- ${marker}:start -->`;
  const end = `<!-- ${marker}:end -->`;
  const region = findManagedRegion(existing, start, end);
  if (!region) {
    return undefined;
  }

  const eol = existing.includes('\r\n') ? '\r\n' : '\n';
  const block = [start, inner, end].join('\n').replace(/\r\n?/g, '\n').split('\n').join(eol);
  return `${existing.slice(0, region.from)}${block}${existing.slice(region.to)}`;
}

/**
 * Plan every user-level file write needed to install `skills` for `envs`.
 * Mirrors `planSkillInstallation`, but targets the user's home folder: Codex
 * also gets a managed pointer block folded into `existingCodexAgentsMd` (planned
 * after its skill files), and Cursor is reported as skipped because it has no file-based user rules.
 */
export function planUserSkillInstallation(
  skills: readonly SkillSource[],
  envs: readonly AiEnvironment[],
  folders: UserSkillFolders,
  existingCodexAgentsMd: string | undefined,
): UserSkillInstallPlan {
  const writes: SkillFileWrite[] = [];
  const skippedEnvs: AiEnvironment[] = [];
  const referencePathsByEnv: Record<AiEnvironment, string[]> = {
    copilot: [],
    codex: [],
    'claude-code': [],
    cursor: [],
    antigravity: [],
  };

  for (const env of dedupe(envs)) {
    if (env === 'cursor') {
      skippedEnvs.push(env);
      continue;
    }

    for (const skill of skills) {
      const path = userSkillMdPath(env, skill.slug, folders);
      writes.push({ path, content: renderUserSkill(env, skill) });
      referencePathsByEnv[env].push(path);
    }
    if (env === 'codex') {
      writes.push({
        path: userCodexAgentsPath(folders),
        content: upsertManagedBlockPreserving(existingCodexAgentsMd ?? '', renderAgentsSection(skills, 'user')),
      });
    }
  }

  return { writes, referencePathsByEnv, skippedEnvs };
}

/**
 * Home-relative folder segments holding each SKILL.md-format tool's user-level
 * skills. Codex reads `~/.agents/skills`, which `CODEX_HOME` does not move, and
 * Antigravity reads its global customization root `~/.gemini/config/skills`.
 */
const USER_SKILL_ROOTS = {
  copilot: ['.copilot'],
  codex: ['.agents'],
  'claude-code': ['.claude'],
  antigravity: ['.gemini', 'config'],
} as const;

function userSkillMdPath(env: keyof typeof USER_SKILL_ROOTS, slug: string, folders: UserSkillFolders): string {
  return joinPath(folders.home, ...USER_SKILL_ROOTS[env], 'skills', slug, 'SKILL.md');
}

/** Join path segments onto `base` with the separator `base` already uses (`\` on Windows homes). */
function joinPath(base: string, ...segments: string[]): string {
  const separator = base.includes('\\') && !base.includes('/') ? '\\' : '/';
  return [base.replace(/[\\/]+$/, ''), ...segments].join(separator);
}

/** A skill in the format `env` reads from the workspace. */
export function renderWorkspaceSkill(env: AiEnvironment, skill: SkillSource): string {
  switch (env) {
    case 'copilot':
      return renderCopilotInstruction(skill);
    case 'claude-code':
      return renderClaudeSkill(skill);
    case 'cursor':
      return renderCursorRule(skill);
    case 'codex':
      return renderCodexSkill(skill);
    case 'antigravity':
      return renderAntigravitySkill(skill);
  }
}

/** A skill in the format `env` reads from the user's home folder. */
export function renderUserSkill(env: Exclude<AiEnvironment, 'cursor'>, skill: SkillSource): string {
  switch (env) {
    case 'copilot':
      return renderCopilotSkill(skill);
    case 'claude-code':
      return renderClaudeSkill(skill);
    case 'codex':
      return renderCodexSkill(skill);
    case 'antigravity':
      return renderAntigravitySkill(skill);
  }
}

function dedupe(envs: readonly AiEnvironment[]): AiEnvironment[] {
  return [...new Set(envs)];
}

function frontScalar(frontmatter: string, key: string): string | undefined {
  for (const line of frontmatter.split('\n')) {
    const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (match && match[1] === key) {
      const value = (match[2] ?? '').trim();
      return value.length > 0 ? unquote(value) : undefined;
    }
  }
  return undefined;
}

function frontList(frontmatter: string, key: string): string[] {
  const lines = frontmatter.split('\n');
  const values: string[] = [];
  let collecting = false;
  for (const line of lines) {
    if (!collecting) {
      if (line.match(new RegExp(`^${escapeRegExp(key)}:\\s*$`))) {
        collecting = true;
      }
      continue;
    }
    const item = line.match(/^\s+-\s*(.+)$/);
    if (item) {
      values.push(unquote((item[1] ?? '').trim()));
    } else if (line.trim().length > 0) {
      break;
    }
  }
  return values;
}

function unquote(value: string): string {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value) as string;
    } catch {
      return value.slice(1, -1);
    }
  }
  return value;
}

function quote(value: string): string {
  return JSON.stringify(value);
}

/**
 * Locate the managed block: the first end marker, paired with the nearest start
 * marker before it. A start marker left without its end (a hand-edited file) is
 * then plain text, so a block appended after it never swallows the user content
 * in between on the next upsert.
 */
function findManagedRegion(text: string, start: string, end: string): { from: number; to: number } | undefined {
  for (let endAt = text.indexOf(end); endAt !== -1; endAt = text.indexOf(end, endAt + end.length)) {
    const startAt = text.lastIndexOf(start, endAt);
    if (startAt !== -1) {
      return { from: startAt, to: endAt + end.length };
    }
  }
  return undefined;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
