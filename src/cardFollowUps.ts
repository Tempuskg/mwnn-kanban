import type { BoardState, Card } from './types';
import { addCard } from './utils';

const PROPOSAL_PREFIX = 'FOLLOW-UP: ';
const SCOPE_PREFIX = 'Follow-up scope: ';

export interface CardFollowUp {
  readonly scope: string;
  readonly title: string;
  readonly description: string;
  readonly criteria: readonly string[];
  readonly assignee: 'ai' | 'human';
}

export function followUpPrompt(successMarker: 'STATUS: DONE' | 'VERIFY: PASS'): string[] {
  return [
    `If you can report ${successMarker}, identify concrete work discovered during this card that remains actionable and outside its scope. Keep all unmet source acceptance criteria on the source card.`,
    'Before proposing anything, inspect the card files in the source card’s board folder across every column, including Done. Compare titles, descriptions, and acceptance criteria for equivalent deliverables even when worded differently. Skip covered work and consolidate overlapping proposals.',
    ...(successMarker === 'VERIFY: PASS' ? [
      'Review earlier FOLLOW-UP proposals on this card alongside any new discoveries before reporting uncovered work.',
    ] : []),
    'For each uncovered item append one plain-text line in the same Activity entry, before the success marker, using this format:',
    'FOLLOW-UP: {"scope":"component and intended outcome","title":"Concise imperative","description":"What needs to change and why","criteria":["A testable outcome"],"assignee":"ai"}',
    'Use a stable scope phrase and single-line text values. Use "human" for manual work or work requiring human approval. Omit FOLLOW-UP lines if there are no qualifying items or the run did not succeed. The loop writes any follow-up cards.',
  ];
}

function isPlainLine(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && !/[\r\n\u2028\u2029]/u.test(value);
}

/** Read only proposals from this handoff, before its first success marker. */
export function readCardFollowUps(activity: string, baseline: number, success: RegExp): CardFollowUp[] {
  if (!Number.isInteger(baseline) || baseline < 0 || baseline > activity.length) {
    return [];
  }
  const result: CardFollowUp[] = [];
  for (const raw of activity.slice(baseline).split(/\r?\n/)) {
    const line = raw.trim();
    if (success.test(line)) {
      return result;
    }
    if (!line.startsWith(PROPOSAL_PREFIX)) {
      continue;
    }
    try {
      const proposal = JSON.parse(line.slice(PROPOSAL_PREFIX.length)) as Partial<CardFollowUp> | null;
      if (isPlainLine(proposal?.scope) && isPlainLine(proposal.title) && isPlainLine(proposal.description)
        && !/^#{1,6}\s/u.test(proposal.description.trim())
        && Array.isArray(proposal.criteria) && proposal.criteria.length > 0 && proposal.criteria.every(isPlainLine)
        && (proposal.assignee === 'ai' || proposal.assignee === 'human')) {
        result.push({
          scope: proposal.scope.trim(), title: proposal.title.trim(), description: proposal.description.trim(),
          criteria: proposal.criteria.map((criterion) => criterion.trim()), assignee: proposal.assignee,
        });
      }
    } catch {
      // Invalid proposals do not change the outcome of the source handoff.
    }
  }
  return [];
}

function normalizeScope(text: string): string {
  return text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';
}

/** Recheck the current board under the store's mutation queue before writing. */
export function addUncoveredFollowUps(state: BoardState, sourceId: string, proposals: readonly CardFollowUp[]): BoardState {
  const backlog = state.columns.find((column) => column.role === 'backlog') ?? state.columns[0];
  if (!backlog || backlog.role === 'done') {
    return state;
  }
  let next = state;
  const existing = state.columns.flatMap((column) => column.cards);
  for (const proposal of proposals) {
    const scope = normalizeScope(proposal.scope);
    const title = normalizeScope(proposal.title);
    const criteria = proposal.criteria.map((criterion) => `- [ ] ${criterion}`).join('\n');
    if (!scope || !title || existing.some((card) => covers(card, proposal, scope, title, criteria))) {
      continue;
    }
    const created = addCard(next, backlog.id, proposal.title, {
      description: proposal.description,
      acceptanceCriteria: criteria,
      assignee: { kind: proposal.assignee },
      activity: [
        `### ${new Date().toISOString()} - Discovered by the AI loop`,
        `Source card: [${sourceId}](./${encodeURIComponent(sourceId)}.md)`,
        `${SCOPE_PREFIX}${scope}`,
      ].join('\n'),
    });
    const card = created.columns.find((column) => column.id === backlog.id)?.cards.at(-1);
    if (card) {
      existing.push(card);
    }
    next = created;
  }
  return next;
}

function covers(card: Card, proposal: CardFollowUp, scope: string, title: string, criteria: string): boolean {
  return normalizeScope(card.title) === title
    || (card.activity ?? '').split(/\r?\n/).includes(`${SCOPE_PREFIX}${scope}`)
    || (normalizeScope(card.description ?? '') === normalizeScope(proposal.description)
      && normalizeScope((card.acceptanceCriteria ?? '').replace(/\[[ xX]\]/g, '')) === normalizeScope(criteria));
}
