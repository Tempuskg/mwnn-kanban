import {
  AGENT_CLI_PROVIDER_IDS,
  BOARD_STATE_VERSION,
  type Assignee,
  type Card,
  type CardPreferredModels,
  type CardThinkingLevels,
  type Column,
  type ColumnRole,
  isAssignee,
} from './types';
import {
  normalizeCardPreferredModels,
  normalizeCardThinkingLevels,
  normalizePreferredModel,
  normalizeScheduledFor,
  normalizeThinkingLevel,
} from './utils';

/**
 * The frontmatter key prefix for a card's per-provider models.
 *
 * Shape decision: one scalar line per provider, `preferredModel.<provider>`,
 * rather than a nested block or an inline object. The card file is the board's
 * public integration surface and its parser is line-based with no nested
 * structure, so a flat repeated key needs no new parsing machinery, keeps every
 * value independently quotable under the one existing scalar rule, and stays
 * readable — and diffable — when only one provider's model changes. It is also
 * still valid YAML for anything else reading these files, as a key that happens
 * to contain a dot.
 */
const PREFERRED_MODEL_KEY_PREFIX = 'preferredModel.';

/**
 * The pre-scoping key: one bare `preferredModel` scalar for the whole card.
 *
 * Migration rule, implemented in {@link parseCard} and documented in the
 * card-file contract: a bare `preferredModel` is read as that card's model for
 * *every* provider that has no scoped key of its own, so an existing card keeps
 * dispatching exactly as it did. Nothing writes the bare key again, so the next
 * time the extension saves that card the file is migrated to the scoped keys.
 */
const LEGACY_PREFERRED_MODEL_KEY = 'preferredModel';

/**
 * The frontmatter key prefix for a card's per-provider thinking levels.
 *
 * Same flat repeated-scalar shape as {@link PREFERRED_MODEL_KEY_PREFIX}, and
 * for the same reasons: no new parsing machinery, one quoting rule per line,
 * and a one-line diff when a single provider's level changes. There is no
 * legacy bare `thinkingLevel` key to read - the level was per-provider from the
 * day it shipped - so a bare key is simply an unknown key and is ignored.
 */
const THINKING_LEVEL_KEY_PREFIX = 'thinkingLevel.';

export const BOARD_FILE_VERSION = BOARD_STATE_VERSION;

export type ColumnConfig = Pick<Column, 'id' | 'title' | 'role' | 'wipLimit' | 'reverseWip'>;

export interface ColumnsDocument {
  readonly version: typeof BOARD_FILE_VERSION;
  readonly columns: ColumnConfig[];
}

export interface CardDocument {
  readonly columnId: string;
  readonly position: number;
  readonly card: Card;
}

export function serializeCard(document: CardDocument): string {
  const scheduledFor = normalizeScheduledFor(document.card.scheduledFor);
  const lines = [
    '---',
    `id: ${serializeScalar(document.card.id)}`,
    `title: ${serializeScalar(document.card.title)}`,
    `column: ${serializeScalar(document.columnId)}`,
    `position: ${document.position}`,
    ...(document.card.assignee ? [`assignee: ${serializeAssignee(document.card.assignee)}`] : []),
    ...serializePreferredModels(document.card.preferredModels),
    ...serializeThinkingLevels(document.card.thinkingLevels),
    `createdAt: ${document.card.createdAt}`,
    ...(document.card.updatedAt !== undefined ? [`updatedAt: ${document.card.updatedAt}`] : []),
    ...(document.card.dependsOn && document.card.dependsOn.length > 0
      ? [`dependsOn: ${serializeStringArray(document.card.dependsOn)}`]
      : []),
    ...(scheduledFor ? [`scheduledFor: ${serializeScalar(scheduledFor)}`] : []),
    '---',
    '',
    '## Description',
    ...serializeSection(document.card.description),
    '',
    '## Acceptance criteria',
    ...serializeSection(document.card.acceptanceCriteria),
    '',
    '## Activity',
    ...serializeSection(document.card.activity),
    '',
  ];

  return lines.join('\n');
}

export function parseCard(text: string): CardDocument {
  const normalized = normalizeNewlines(text);
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) {
    throw new Error('Card markdown is missing frontmatter.');
  }

  const frontmatterText = match[1] ?? '';
  const bodyText = match[2] ?? '';
  const frontmatter = parseFrontmatter(frontmatterText);
  const body = parseBodySections(bodyText);

  const id = requireString(frontmatter, 'id');
  const title = requireString(frontmatter, 'title');
  const columnId = requireString(frontmatter, readColumnKey(frontmatter));
  const position = requireNumber(frontmatter, 'position');
  const createdAt = requireNumber(frontmatter, 'createdAt');
  const updatedAt = optionalNumber(frontmatter, 'updatedAt');
  const assignee = optionalAssignee(frontmatter, 'assignee');
  const dependsOn = optionalStringArray(frontmatter, 'dependsOn');
  const scheduledFor = optionalScheduledFor(frontmatter);
  const preferredModels = optionalPreferredModels(frontmatter);
  const thinkingLevels = optionalThinkingLevels(frontmatter);
  // A legacy `interview:` key (the retired AI-guided interview opt-in) is ignored
  // on read, so it drops out the next time the card is written.

  const card: Card = { id, title, createdAt };
  if (updatedAt !== undefined) {
    card.updatedAt = updatedAt;
  }
  if (body.description !== undefined) {
    card.description = body.description;
  }
  if (body.acceptanceCriteria !== undefined) {
    card.acceptanceCriteria = body.acceptanceCriteria;
  }
  if (body.activity !== undefined) {
    card.activity = body.activity;
  }
  if (assignee !== undefined) {
    card.assignee = assignee;
  }
  if (dependsOn !== undefined) {
    card.dependsOn = dependsOn;
  }
  if (scheduledFor !== undefined) {
    card.scheduledFor = scheduledFor;
  }
  if (preferredModels !== undefined) {
    card.preferredModels = preferredModels;
  }
  if (thinkingLevels !== undefined) {
    card.thinkingLevels = thinkingLevels;
  }

  return { columnId, position, card };
}

export interface CardRepairContext {
  /** The card file's name, e.g. `card-abc.md`; its base name supplies a missing `id`. */
  readonly fileName: string;
  /** The board's columns, to map a column title onto its id and to place a card with no column. */
  readonly columns: readonly Pick<ColumnConfig, 'id' | 'title' | 'role'>[];
  /** Epoch ms; fills a missing `createdAt` and a missing `position` (which sorts it last). */
  readonly now: number;
}

export type CardRepairResult =
  | { readonly ok: true; readonly text: string; readonly fixes: readonly string[] }
  | { readonly ok: false; readonly reason: string };

/**
 * Rewrite a card file that {@link parseCard} rejects into the canonical shape,
 * recovering what can be recovered without guessing at the user's intent:
 * a missing `id` comes from the file name, a column given by title maps onto
 * that column's id, a missing column falls back to the backlog (or first)
 * column, a missing or non-numeric `position` sorts the card last, a missing
 * `createdAt` is now (an ISO date is converted), and an unparseable optional
 * key (`assignee`, `dependsOn`, `updatedAt`) is dropped. Body text is kept.
 * A file with no frontmatter block at all is left alone.
 */
export function repairCardText(text: string, context: CardRepairContext): CardRepairResult {
  const normalized = normalizeNewlines(text);
  const match = normalized.match(/^\uFEFF?\s*---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) {
    return { ok: false, reason: 'the file has no --- frontmatter block' };
  }

  let frontmatter: Record<string, string>;
  try {
    frontmatter = parseLenientFrontmatter(match[1] ?? '');
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
  const body = match[2] ?? '';
  const fixes: string[] = [];

  if (frontmatter['id'] === undefined || parseScalarSafe(frontmatter['id']) === '') {
    frontmatter['id'] = context.fileName.replace(/\.md$/i, '');
    fixes.push('set id from the file name');
  }
  if (frontmatter['title'] === undefined || parseScalarSafe(frontmatter['title']) === '') {
    frontmatter['title'] = 'Untitled card';
    fixes.push('added a placeholder title');
  }

  const columnKey = readColumnKey(frontmatter);
  const rawColumn = frontmatter[columnKey] === undefined ? '' : parseScalarSafe(frontmatter[columnKey]);
  delete frontmatter['columnId'];
  const byId = context.columns.find((column) => column.id === rawColumn);
  const byTitle = context.columns.find((column) => column.title.toLowerCase() === rawColumn.toLowerCase());
  if (byId) {
    frontmatter['column'] = byId.id;
    if (columnKey !== 'column') {
      fixes.push('renamed columnId to column');
    }
  } else if (rawColumn !== '' && byTitle) {
    frontmatter['column'] = byTitle.id;
    fixes.push(`mapped column "${rawColumn}" to its id`);
  } else {
    const fallback = context.columns.find((column) => column.role === 'backlog') ?? context.columns[0];
    if (!fallback) {
      return { ok: false, reason: 'the board has no columns to place the card in' };
    }
    frontmatter['column'] = fallback.id;
    fixes.push(rawColumn === '' ? `placed in ${fallback.title}` : `unknown column "${rawColumn}"; placed in ${fallback.title}`);
  }

  if (!isFiniteNumberText(frontmatter['position'])) {
    frontmatter['position'] = String(context.now);
    fixes.push('placed at the end of its column');
  }

  if (!isFiniteNumberText(frontmatter['createdAt'])) {
    const parsedDate = frontmatter['createdAt'] === undefined ? NaN : Date.parse(parseScalarSafe(frontmatter['createdAt']));
    frontmatter['createdAt'] = String(Number.isFinite(parsedDate) ? parsedDate : context.now);
    fixes.push(Number.isFinite(parsedDate) ? 'converted createdAt to epoch ms' : 'set createdAt to now');
  }

  if (frontmatter['updatedAt'] !== undefined && !isFiniteNumberText(frontmatter['updatedAt'])) {
    delete frontmatter['updatedAt'];
    fixes.push('dropped an invalid updatedAt');
  }
  if (frontmatter['assignee'] !== undefined && !parsesWithout(() => optionalAssignee(frontmatter, 'assignee'))) {
    delete frontmatter['assignee'];
    fixes.push(`dropped an unrecognized assignee`);
  }
  if (frontmatter['dependsOn'] !== undefined && !parsesWithout(() => optionalStringArray(frontmatter, 'dependsOn'))) {
    delete frontmatter['dependsOn'];
    fixes.push('dropped an unparseable dependsOn');
  }

  const rebuilt = ['---', ...Object.entries(frontmatter).map(([key, value]) => `${key}: ${value}`), '---', body].join('\n');
  try {
    return { ok: true, text: serializeCard(parseCard(rebuilt)), fixes };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Drop an `assignee` value that is the only reason a card file does not parse,
 * noting the removed value in Activity. Undefined when the file parses already
 * or has another problem, so nothing else is ever rewritten.
 */
export function dropUnrecognizedAssignee(text: string, timestamp: Date = new Date()): string | undefined {
  if (parsesWithout(() => parseCard(text))) {
    return undefined;
  }
  const match = normalizeNewlines(text).match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  const line = match?.[1]?.split('\n').find((candidate) => /^\s*assignee\s*:/.test(candidate));
  if (line === undefined) {
    return undefined;
  }
  try {
    const document = parseCard(normalizeNewlines(text).replace(`${line}\n`, ''));
    const value = line.slice(line.indexOf(':') + 1).trim() || '(empty)';
    const entry = [
      `### ${timestamp.toISOString()} - AI loop removed an unrecognized assignee`,
      `While the card was being defined, its assignee was set to \`${value}\`, which is neither \`{ kind: ai }\` nor \`{ kind: human }\`.`,
    ].join('\n');
    document.card.activity = [document.card.activity, entry].filter(Boolean).join('\n\n');
    return serializeCard(document);
  } catch {
    return undefined;
  }
}

/**
 * {@link parseFrontmatter}, but a line with no `:` is skipped instead of
 * rejecting the whole block - repair keeps every key it can read.
 */
function parseLenientFrontmatter(text: string): Record<string, string> {
  const kept: string[] = [];
  let inDependsOnList = false;
  for (const line of normalizeNewlines(text).split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith('-')) {
      // Only `dependsOn` has a block-list form; items under any other key
      // (an agent's `tags:` list, say) are dropped with that key.
      if (inDependsOnList && trimmed.slice(1).trim() !== '') {
        kept.push(line);
      }
      continue;
    }
    if (!trimmed.includes(':')) {
      continue;
    }
    inDependsOnList = /^dependsOn\s*:\s*$/.test(trimmed);
    kept.push(line);
  }
  return parseFrontmatter(kept.join('\n'));
}

function parseScalarSafe(value: string | undefined): string {
  if (value === undefined) {
    return '';
  }
  try {
    return parseScalar(value);
  } catch {
    return value.trim();
  }
}

function isFiniteNumberText(value: string | undefined): boolean {
  return value !== undefined && value.trim() !== '' && Number.isFinite(Number(value));
}

function parsesWithout(read: () => unknown): boolean {
  try {
    read();
    return true;
  } catch {
    return false;
  }
}

export function serializeColumns(document: ColumnsDocument): string {
  return `${JSON.stringify(
    {
      version: document.version,
      columns: document.columns.map((column) => serializeColumnConfig(column)),
    },
    null,
    2,
  )}\n`;
}

export function parseColumns(text: string): ColumnsDocument {
  const parsed = JSON.parse(text) as unknown;
  if (!isRecord(parsed) || parsed['version'] !== BOARD_FILE_VERSION || !Array.isArray(parsed['columns'])) {
    throw new Error('Invalid columns document.');
  }

  const columns = parsed['columns'].map(parseColumnConfig);
  return {
    version: BOARD_FILE_VERSION,
    columns,
  };
}

function parseFrontmatter(text: string): Record<string, string> {
  const entries: Record<string, string> = {};
  let pendingListKey: string | undefined;
  let pendingListItems: string[] = [];

  const flushPendingList = (): void => {
    if (pendingListKey === undefined) {
      return;
    }

    entries[pendingListKey] = `[${pendingListItems.join(', ')}]`;
    pendingListKey = undefined;
    pendingListItems = [];
  };

  for (const rawLine of normalizeNewlines(text).split('\n')) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }

    if (pendingListKey === 'dependsOn' && line.startsWith('-')) {
      const item = line.slice(1).trim();
      if (item.length === 0) {
        throw new Error('Invalid array frontmatter for dependsOn.');
      }
      pendingListItems.push(item);
      continue;
    }

    flushPendingList();

    const separatorIndex = line.indexOf(':');
    if (separatorIndex === -1) {
      throw new Error(`Invalid frontmatter line: ${line}`);
    }

    const key = line.slice(0, separatorIndex).trim();
    const value = line.slice(separatorIndex + 1).trim();
    if (key === 'dependsOn' && value.length === 0) {
      pendingListKey = key;
      pendingListItems = [];
      continue;
    }
    entries[key] = value;
  }

  flushPendingList();
  return entries;
}

function parseBodySections(body: string): {
  readonly description?: string;
  readonly acceptanceCriteria?: string;
  readonly activity?: string;
} {
  const sections = splitSections(body);
  const parsedSections: {
    description?: string;
    acceptanceCriteria?: string;
    activity?: string;
  } = {};

  const description = normalizeSection(sections['Description']);
  if (description !== undefined) {
    parsedSections.description = description;
  }

  const acceptanceCriteria = normalizeSection(sections['Acceptance criteria']);
  if (acceptanceCriteria !== undefined) {
    parsedSections.acceptanceCriteria = acceptanceCriteria;
  }

  const activity = normalizeSection(sections['Activity']);
  if (activity !== undefined) {
    parsedSections.activity = activity;
  }

  return parsedSections;
}

function splitSections(body: string): Record<string, string> {
  const sections: Record<string, string> = {};
  const lines = normalizeNewlines(body).split('\n');
  let currentHeading: string | undefined;
  let currentLines: string[] = [];

  const flush = (): void => {
    if (currentHeading !== undefined) {
      sections[currentHeading] = currentLines.join('\n');
    }
  };

  for (const line of lines) {
    // Only the three contract headings delimit card sections. Other level-two
    // Markdown headings belong to the editable section content and must survive
    // a parse/serialize cycle (especially inside Activity).
    const heading = matchSectionHeading(line);
    if (heading !== undefined) {
      flush();
      currentHeading = heading;
      currentLines = [];
      continue;
    }

    currentLines.push(line);
  }

  flush();
  return sections;
}

/**
 * Map a body line to its contract section, or `undefined` when it is ordinary
 * content. Matching ignores case and also accepts `Activity log`, because
 * agents that author cards from memory routinely title-case the headings
 * (`## Acceptance Criteria`); a strict match silently folded every later
 * section into Description. The next write emits the canonical headings.
 */
function matchSectionHeading(line: string): 'Description' | 'Acceptance criteria' | 'Activity' | undefined {
  const match = line.match(/^##\s+(.+?)\s*$/);
  if (!match?.[1]) {
    return undefined;
  }
  switch (match[1].toLowerCase().replace(/\s+/g, ' ')) {
    case 'description':
      return 'Description';
    case 'acceptance criteria':
      return 'Acceptance criteria';
    case 'activity':
    case 'activity log':
      return 'Activity';
    default:
      return undefined;
  }
}

/**
 * The frontmatter key holding the card's column. `column` is canonical; an
 * agent-authored `columnId` (the in-memory field name) is accepted when
 * `column` is absent, and the next write migrates it to `column`.
 */
function readColumnKey(frontmatter: Record<string, string>): string {
  return frontmatter['column'] === undefined && frontmatter['columnId'] !== undefined ? 'columnId' : 'column';
}

function serializeSection(content: string | undefined): string[] {
  return normalizeSection(content)?.split('\n') ?? [];
}

function normalizeSection(content: string | undefined): string | undefined {
  if (content === undefined) {
    return undefined;
  }

  const trimmed = normalizeNewlines(content).replace(/^\s*\n+|\n+\s*$/g, '').trimEnd();
  return trimmed.length > 0 ? trimmed : undefined;
}

function requireString(frontmatter: Record<string, string>, key: string): string {
  const value = frontmatter[key];
  if (value === undefined) {
    throw new Error(`Missing required frontmatter key: ${key}`);
  }

  return parseScalar(value);
}

function requireNumber(frontmatter: Record<string, string>, key: string): number {
  const value = frontmatter[key];
  if (value === undefined) {
    throw new Error(`Missing required frontmatter key: ${key}`);
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid numeric frontmatter value for ${key}.`);
  }
  return parsed;
}

function optionalNumber(frontmatter: Record<string, string>, key: string): number | undefined {
  const value = frontmatter[key];
  if (value === undefined) {
    return undefined;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid numeric frontmatter value for ${key}.`);
  }
  return parsed;
}

/**
 * The interview flag is on only for an exact `true`. Any other value - `false`,
 * a typo, a quoted string - leaves it off rather than skipping the whole card,
 * so a hand-edited flag can never make a card unreadable.
 */
function optionalAssignee(frontmatter: Record<string, string>, key: string): Assignee | undefined {
  const value = frontmatter[key];
  if (value === undefined) {
    return undefined;
  }

  // A bare `AI` / `human` (any case) is the agent-authored shorthand for the
  // object form; read it as that kind with no name.
  const bareKind = parseScalar(value).toLowerCase();
  if (bareKind === 'ai' || bareKind === 'human') {
    return { kind: bareKind };
  }

  const match = value.match(/^\{\s*kind:\s*([^,}]+)(?:,\s*name:\s*(.+))?\s*\}$/);
  if (!match) {
    throw new Error('Invalid assignee frontmatter.');
  }

  const rawKind = match[1];
  if (rawKind === undefined) {
    throw new Error('Invalid assignee kind.');
  }

  const kind = parseScalar(rawKind);
  const name = match[2] ? parseScalar(match[2]) : undefined;
  const assignee = name ? { kind, name } : { kind };
  if (!isAssignee(assignee)) {
    throw new Error('Invalid assignee value.');
  }
  return assignee;
}

/**
 * One `preferredModel.<provider>` line per provider that names a model, in the
 * fixed provider order so the file is stable across writes. A card with no
 * entries writes no key at all.
 */
function serializePreferredModels(models: CardPreferredModels | undefined): string[] {
  const normalized = normalizeCardPreferredModels(models);
  if (normalized === undefined) {
    return [];
  }

  const lines: string[] = [];
  for (const provider of AGENT_CLI_PROVIDER_IDS) {
    const model = normalized[provider];
    if (model !== undefined) {
      lines.push(`${PREFERRED_MODEL_KEY_PREFIX}${provider}: ${serializeScalar(model)}`);
    }
  }
  return lines;
}

/**
 * The card's per-provider models, plus the pre-scoping bare key applied to
 * every provider it does not already name (see
 * {@link LEGACY_PREFERRED_MODEL_KEY}).
 *
 * A free-form model name that is blank, whitespace-only, or contains a control
 * character is unusable as a spawn argument, so it is treated as "no preferred
 * model for that provider" rather than thrown — and a key naming an unknown
 * provider is simply never read. An odd value must never make the whole card
 * file unreadable and drop the card off the board on reload.
 */
function optionalPreferredModels(
  frontmatter: Record<string, string>,
): CardPreferredModels | undefined {
  const legacy = readPreferredModelScalar(frontmatter[LEGACY_PREFERRED_MODEL_KEY]);
  const models: CardPreferredModels = {};
  for (const provider of AGENT_CLI_PROVIDER_IDS) {
    const scoped = readPreferredModelScalar(frontmatter[`${PREFERRED_MODEL_KEY_PREFIX}${provider}`]);
    const model = scoped ?? legacy;
    if (model !== undefined) {
      models[provider] = model;
    }
  }
  return normalizeCardPreferredModels(models);
}

/**
 * One `thinkingLevel.<provider>` line per provider that names a level, in the
 * fixed provider order so the file is stable across writes. A card with no
 * entries writes no key at all, which is what keeps a card that never used the
 * feature serializing byte-identically to before it existed.
 */
function serializeThinkingLevels(levels: CardThinkingLevels | undefined): string[] {
  const normalized = normalizeCardThinkingLevels(levels);
  if (normalized === undefined) {
    return [];
  }

  const lines: string[] = [];
  for (const provider of AGENT_CLI_PROVIDER_IDS) {
    const level = normalized[provider];
    if (level !== undefined) {
      lines.push(`${THINKING_LEVEL_KEY_PREFIX}${provider}: ${serializeScalar(level)}`);
    }
  }
  return lines;
}

/**
 * The card's per-provider thinking levels. A blank, whitespace-only, or
 * control-character value is treated as "no level for that provider" rather
 * than thrown, and a key naming an unknown provider is never read - an odd
 * value must never make the whole card file unreadable and drop the card off
 * the board on reload.
 */
function optionalThinkingLevels(
  frontmatter: Record<string, string>,
): CardThinkingLevels | undefined {
  const levels: CardThinkingLevels = {};
  for (const provider of AGENT_CLI_PROVIDER_IDS) {
    const level = readThinkingLevelScalar(
      frontmatter[`${THINKING_LEVEL_KEY_PREFIX}${provider}`],
    );
    if (level !== undefined) {
      levels[provider] = level;
    }
  }
  return normalizeCardThinkingLevels(levels);
}

function readThinkingLevelScalar(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  let parsed: string;
  try {
    parsed = parseScalar(value);
  } catch {
    return undefined;
  }
  return normalizeThinkingLevel(parsed);
}

function readPreferredModelScalar(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  let parsed: string;
  try {
    parsed = parseScalar(value);
  } catch {
    return undefined;
  }
  return normalizePreferredModel(parsed);
}

/**
 * Read `scheduledFor` from frontmatter. Date-only values expand to local
 * `T00:00`; invalid values are ignored so a typo never drops the whole card.
 */
function optionalScheduledFor(frontmatter: Record<string, string>): string | undefined {
  const value = frontmatter['scheduledFor'];
  if (value === undefined) {
    return undefined;
  }

  let parsed: string;
  try {
    parsed = parseScalar(value);
  } catch {
    return undefined;
  }
  return normalizeScheduledFor(parsed);
}

function optionalStringArray(frontmatter: Record<string, string>, key: string): string[] | undefined {
  const value = frontmatter[key];
  if (value === undefined) {
    return undefined;
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) {
    throw new Error(`Invalid array frontmatter for ${key}.`);
  }

  const inner = trimmed.slice(1, -1).trim();
  if (inner.length === 0) {
    return undefined;
  }

  return inner.split(',').map((part) => parseScalar(part));
}

function serializeStringArray(values: readonly string[]): string {
  return `[${values.map((value) => serializeInlineScalar(value)).join(', ')}]`;
}

function serializeAssignee(assignee: Assignee): string {
  return assignee.name
    ? `{ kind: ${serializeInlineScalar(assignee.kind)}, name: ${serializeInlineScalar(assignee.name)} }`
    : `{ kind: ${serializeInlineScalar(assignee.kind)} }`;
}

function serializeColumnConfig(column: ColumnConfig): ColumnConfig {
  const serialized: ColumnConfig = { id: column.id, title: column.title };
  if (column.role !== undefined) {
    serialized.role = column.role;
  }
  if (column.wipLimit !== undefined) {
    serialized.wipLimit = column.wipLimit;
  }
  if (column.reverseWip !== undefined) {
    serialized.reverseWip = column.reverseWip;
  }
  return serialized;
}

function parseColumnConfig(value: unknown): ColumnConfig {
  if (!isRecord(value) || typeof value['id'] !== 'string' || typeof value['title'] !== 'string') {
    throw new Error('Invalid column entry.');
  }

  const column: ColumnConfig = {
    id: value['id'],
    title: value['title'],
  };

  if (value['role'] !== undefined) {
    if (!isColumnRole(value['role'])) {
      throw new Error('Invalid column role.');
    }
    column.role = value['role'];
  }
  if (value['wipLimit'] !== undefined) {
    if (!isLimit(value['wipLimit'])) {
      throw new Error('Invalid WIP limit.');
    }
    column.wipLimit = value['wipLimit'];
  }
  if (value['reverseWip'] !== undefined) {
    if (!isLimit(value['reverseWip'])) {
      throw new Error('Invalid reverse WIP limit.');
    }
    column.reverseWip = value['reverseWip'];
  }

  return column;
}

function serializeScalar(value: string): string {
  return needsQuotes(value) ? JSON.stringify(value) : value;
}

function serializeInlineScalar(value: string): string {
  return needsQuotes(value) ? JSON.stringify(value) : value;
}

function parseScalar(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return JSON.parse(trimmed) as string;
  }
  return trimmed;
}

function needsQuotes(value: string): boolean {
  return value.length === 0 || /[:{}[\]",#]|^\s|\s$/.test(value);
}

function normalizeNewlines(value: string): string {
  return value.replace(/\r\n?/g, '\n');
}

function isColumnRole(value: unknown): value is ColumnRole {
  return (
    value === 'backlog' ||
    value === 'ready' ||
    value === 'in-progress' ||
    value === 'verify' ||
    value === 'done' ||
    value === 'custom'
  );
}

function isLimit(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 0);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
