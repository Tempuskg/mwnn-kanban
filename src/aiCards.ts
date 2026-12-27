import { AGENT_CLI_PROVIDER_IDS } from './agentCliProviders';
import { recommendableProviders, type DefinitionRunSettings } from './cardRunSettings';
import { isCardDefined } from './cardDefinition';
import { followUpPrompt } from './cardFollowUps';
import { TRIAGE_DECISION_ENTRY_SHAPE, TRIAGE_DECISION_RULES } from './cardTriage';
import { isInterviewCard, type BoardState } from './types';
import { cardPreferredModelFor, cardThinkingLevelFor } from './utils';

type BoardColumn = BoardState['columns'][number];
type BoardCard = BoardColumn['cards'][number];

export interface AiCardSelection {
  readonly card: BoardCard;
  readonly nextColumn?: BoardColumn;
}

export interface AiModelDescriptor {
  readonly name: string;
  readonly vendor: string;
  readonly family: string;
}

export function listAiCardSelections(state: BoardState): AiCardSelection[] {
  return state.columns.flatMap((column, columnIndex) =>
    column.cards
      .filter((card) => card.assignee?.kind === 'ai')
      .map((card) => {
        const nextColumn = state.columns[columnIndex + 1];
        return nextColumn ? { card, nextColumn } : { card };
      }),
  );
}

export function findAiCardSelection(state: BoardState, cardId: string): AiCardSelection | undefined {
  return listAiCardSelections(state).find((selection) => selection.card.id === cardId);
}

export function buildCardPrompt(card: BoardCard): string {
  return [
    'You are assisting with a Methodology With No Name Kanban card inside VS Code.',
    'Respond with concise markdown that can be appended directly to the card Activity section.',
    'Use exactly these three sections, in this order, and address the reader directly:',
    '',
    '**Status** — One line. State whether the card is Done or Not done, and why.',
    '**Next step** — The single most important thing the reader should do next. Be specific and actionable; if the card is Done, say "Nothing — ready to move on."',
    '**Watch out for** — Any risks or blockers, or "None" if there are none.',
    '',
    `Title: ${card.title}`,
    '',
    'Description:',
    card.description?.trim() || 'No description provided.',
    '',
    'Acceptance criteria:',
    card.acceptanceCriteria?.trim() || 'No acceptance criteria provided.',
  ].join('\n');
}

/** The summary limit is a request to the agent; a longer summary is still kept in full. */
function summaryLimitExemptions(captureFollowUps: boolean): string {
  return captureFollowUps
    ? 'Terminal markers, blocker reasons and `FOLLOW-UP:` lines do not count toward that limit.'
    : 'Terminal markers and blocker reasons do not count toward that limit.';
}

export function buildCardHandoffPrompt(card: BoardCard, cardFilePath: string, captureFollowUps = false): string {
  return [
    'You are an AI coding agent picking up a Methodology With No Name (MWNN) Kanban card.',
    'Do the actual work this card describes in the current workspace — write code, create files, run commands as needed. Do not just describe the work.',
    '',
    `This card is stored as a markdown file at: ${cardFilePath}`,
    'Keep the card\'s "## Acceptance criteria" checklist current while you work: change each verified `- [ ]` item to `- [x]`, and leave any unmet item unchecked.',
    'When you finish, update that file: append a summary of at most six short lines under its "Activity" section, covering what changed, how it was checked, and what is left. ' + summaryLimitExemptions(captureFollowUps) + ' Also append the exact terminal marker `STATUS: DONE` or `STATUS: BLOCKED: <reason>` on its own line in that Activity entry; the AI loop cannot read your chat response after this hand-off, so a DONE reported only in chat is never accepted.',
    'If you cannot write to the card file at all (for example, workspace commands hang or return no output), make `STATUS: BLOCKED: <reason>` the last line of your final reply instead; the loop records that blocker on the card for you.',
    'Do not change the card\'s `column` frontmatter. Leave the card where the loop placed it; the loop advances or parks it from the terminal status.',
    ...(captureFollowUps ? followUpPrompt('STATUS: DONE') : []),
    'End your work by reporting the card status on its own line, exactly one of:',
    '  STATUS: DONE — every acceptance criterion is met and checked.',
    '  STATUS: BLOCKED: <reason> — you cannot proceed and need a human; leave unmet criteria unchecked and leave the card in its current column.',
    '',
    `Title: ${card.title}`,
    '',
    'Description:',
    card.description?.trim() || 'No description provided.',
    '',
    'Acceptance criteria:',
    card.acceptanceCriteria?.trim() || 'No acceptance criteria provided.',
  ].join('\n');
}

/**
 * State the card's preferred model inside the prompt itself.
 *
 * A CLI dispatch selects the model with the provider's own argument, but a chat
 * hand-off has no argv to put it on: whichever way the prompt is delivered —
 * straight into the chat input, via the clipboard, or through the file-mediated
 * fallback that hands the receiving agent a path to read — the text is all the
 * agent gets, so the model has to be stated in it.
 *
 * Takes one already-resolved model rather than the card's whole per-provider
 * map: the prompt goes to exactly one agent, so the caller passes the entry for
 * that hand-off's provider and the models the card names for the other CLIs
 * stay out of a prompt that could not act on them. A card that names no model
 * for this provider leaves the prompt byte-for-byte unchanged.
 */
export function withPreferredModelNote(prompt: string, preferredModel: string | undefined): string {
  const model = preferredModel?.trim();
  if (!model) {
    return prompt;
  }

  return [
    prompt,
    '',
    '## Preferred model',
    `This card asks to be worked on with the AI model \`${model}\`. Switch to that model before starting if you can; if it is unavailable to you, say so explicitly in the card Activity entry and name the model you used instead.`,
  ].join('\n');
}

export function buildCardVerificationPrompt(card: BoardCard, cardFilePath: string, captureFollowUps = false): string {
  return [
    'You are an AI coding agent verifying a finished Methodology With No Name (MWNN) Kanban card.',
    'Verify every acceptance criterion against the actual current workspace state: read the relevant files and run the build and tests needed to confirm the work.',
    'Do not implement, change, or fix the work. Do not edit source or test files; only update the card file as instructed below.',
    '',
    `This card is stored as a markdown file at: ${cardFilePath}`,
    'Keep the card\'s "## Acceptance criteria" checklist honest: uncheck any acceptance criterion that is not actually met by changing its `- [x]` to `- [ ]`. Leave criteria checked only when the workspace evidence verifies them.',
    'Append a summary of at most six short lines under the card\'s "## Activity" section, covering what was found, how it was checked, and what is left. ' + summaryLimitExemptions(captureFollowUps),
    ...(captureFollowUps ? followUpPrompt('VERIFY: PASS') : []),
    'End the Activity entry with exactly one terminal marker on its own line. Copy the applicable line exactly, without adding an explanation on the same line:',
    'VERIFY: PASS',
    'VERIFY: FAIL: <reason>',
    'VERIFY: HUMAN: <reason>',
    'Write the marker as plain text. Do not wrap it in backticks, quotes, a list item, or a code block.',
    'Use VERIFY: PASS only when every acceptance criterion is objectively verified. For FAIL or HUMAN, replace <reason> with the concrete reason.',
    'Use VERIFY: HUMAN for anything you cannot confirm yourself, including visual or UX checks, external services, credentials, and ambiguous or subjective criteria. Do not guess or substitute an automated result for human judgment.',
    'Do not emit a terminal marker anywhere else or emit more than one terminal marker.',
    '',
    `Title: ${card.title}`,
    '',
    'Description:',
    card.description?.trim() || 'No description provided.',
    '',
    'Acceptance criteria:',
    card.acceptanceCriteria?.trim() || 'No acceptance criteria provided.',
  ].join('\n');
}

export function buildCardDefinitionPrompt(
  card: BoardCard,
  cardFilePath: string,
  runSettings: DefinitionRunSettings = DEFAULT_DEFINITION_RUN_SETTINGS,
  options: CardDefinitionPromptOptions = {},
): string {
  // Only a card nobody owns yet is triaged; an existing assignee is never touched.
  const decideAssignee = options.decideAssignee === true && card.assignee === undefined;
  return [
    'You are an AI assistant defining a Methodology With No Name (MWNN) Kanban card so it is ready to start.',
    'Write a clear Description and a concrete, testable Acceptance criteria checklist for this card based on its title and any existing context. Do not implement the work — only define it.',
    '',
    ...(options.interactive ? [...buildClarifyingQuestionsSection(), ''] : []),
    `This card is stored as a markdown file at: ${cardFilePath}`,
    'Edit that file in place:',
    '  - Fill in the "## Description" section with a concise explanation of the slice of work.',
    '  - Fill in the "## Acceptance criteria" section with a markdown checklist (- [ ] ...) of specific, verifiable conditions.',
    ...(decideAssignee ? ['  - Set the missing `assignee` as described under "Decide who does this card" below.'] : []),
    ...(runSettings.mode.kind === 'jev-after-definition'
      ? [decideAssignee
        ? '  - Do not change any other frontmatter (including any `preferredModel.*` / `thinkingLevel.*` run-settings keys), the title, or existing Activity entries.'
        : '  - Do not change the frontmatter (including any `preferredModel.*` / `thinkingLevel.*` run-settings keys), the title, or existing Activity entries.']
      : [
        `  - Set the run settings described under "Run settings" below. The only ${decideAssignee ? 'other ' : ''}frontmatter keys you may add or change are \`preferredModel.<provider>\` and \`thinkingLevel.<provider>\`.`,
        '  - Do not change any other frontmatter, the title, or existing Activity entries.',
      ]),
    '',
    ...(decideAssignee ? [...buildAssigneeDecisionSection(), ''] : []),
    ...buildSplitSection(card, cardFilePath, runSettings, decideAssignee),
    '',
    ...buildRunSettingsSection(card, runSettings),
    '',
    `Title: ${card.title}`,
    '',
    'Current description:',
    card.description?.trim() || 'No description provided.',
    '',
    'Current acceptance criteria:',
    card.acceptanceCriteria?.trim() || 'No acceptance criteria provided.',
  ].join('\n');
}

export interface CardDefinitionPromptOptions {
  /**
   * A person is watching the session (the manual chat hand-off), so the agent
   * may work like in planning mode and ask clarifying questions before editing
   * the card. Headless CLI runs and the AI loop never set this: nobody is there
   * to answer.
   */
  interactive?: boolean;
  /**
   * Set by the AI loop only: when the card has no assignee, the agent also
   * decides whether AI or a person should do it, which saves the loop a
   * separate triage run. "Fill with AI" never sets this, so it leaves the
   * assignee alone.
   */
  decideAssignee?: boolean;
}

/** The triage part of the AI loop's definition prompt. */
function buildAssigneeDecisionSection(): string[] {
  return [
    '## Decide who does this card',
    'This card has no assignee. Judge it as you are defining it:',
    ...TRIAGE_DECISION_RULES,
    'Record the decision in the card file:',
    '  - Read the file again immediately before you save. If its frontmatter now has an `assignee` line, a person set it while you were working: leave that line exactly as it is and do not add a triage entry.',
    '  - Otherwise add exactly `assignee: { kind: ai }` if an AI agent can do it, or `assignee: { kind: human }` if it needs a person.',
    '  - Append one short entry to the "## Activity" section explaining WHY you decided AI or Human, in this shape:',
    ...TRIAGE_DECISION_ENTRY_SHAPE,
    '  - Save the assignee and that entry (and any split cards) before, or in the same edit as, the Description and Acceptance criteria. The definition counts as finished as soon as both sections are filled in.',
  ];
}

/** The planning-mode part of the interactive definition prompt. */
function buildClarifyingQuestionsSection(): string[] {
  return [
    '## Clarify with the user first (planning mode)',
    'The user is watching this chat session and can answer questions, so work as if you were in planning mode:',
    '  1. Read the card file and the code, docs, and other cards relevant to it before asking anything.',
    '  2. If the title and existing context leave the scope, intended behaviour, or important edge cases unsettled, ask the user clarifying questions about exactly those gaps before you edit the card file.',
    '  3. Wait for the user\'s answers. Do not edit the card file or create any new card files until they reply.',
    '  4. Only then write the Description and Acceptance criteria (and split the card if that applies) as described below, using the answers.',
    'Keep questions few and specific to this card, each with a concrete reason to ask, and offer sensible options or a recommended default where you can. Do not send a generic questionnaire.',
    'If the title and context are already unambiguous, skip the questions and go straight to defining the card.',
    'Asking questions does not change the rules below: still do not implement the work — only define it.',
  ];
}

/**
 * The split part of the definition prompt. A card whose title covers several
 * independently deliverable slices is better as several cards than as one
 * oversized definition, so the agent may split it: the original card keeps the
 * first slice in place (same id, column, position, frontmatter, and Activity)
 * and each further slice becomes a new card file beside it. Completion
 * detection only checks the original card, and the board folder watcher picks
 * up the new files, so neither needs to know a split happened.
 */
function buildSplitSection(
  card: BoardCard,
  cardFilePath: string,
  runSettings: DefinitionRunSettings,
  decideAssignee: boolean,
): string[] {
  const separator = Math.max(cardFilePath.lastIndexOf('/'), cardFilePath.lastIndexOf('\\'));
  const cardsDir = separator >= 0 ? cardFilePath.slice(0, separator) : '.';
  const runSettingsRule = runSettings.mode.kind === 'jev-after-definition'
    ? '    - Do not write any `preferredModel.*` / `thinkingLevel.*` keys on new cards.'
    : '    - Apply the same "Run settings" rules below to each new card, sized to that card\'s own slice.';

  return [
    '## Splitting into multiple cards',
    'First judge whether this card is one coherent slice or covers several independently deliverable slices. Split it only when the parts are genuinely independent deliverables — each could ship, be reviewed, and be verified on its own. Do not split sequential steps of one change (e.g. "add the type, then use it, then test it"), and do not split for the sake of it. When in doubt, keep one card.',
    'If the card is a single coherent slice, define it in place as described above and create no new cards.',
    'If it warrants splitting:',
    `  - Keep the first (most foundational) slice on this card: narrow its Description and Acceptance criteria to cover only that slice. Leave its id, title, column, position, every other frontmatter key${decideAssignee ? ' (except the missing `assignee`, decided above for that slice)' : ''}, and its existing Activity entries unchanged.`,
    `  - Write each further slice as a new card file in ${cardsDir}/<id>.md, following the MWNN Card Authoring contract:`,
    `    - id: \`card-<base36 epoch ms>-<n>\`, unique across every existing file in ${cardsDir}; the filename base name must equal the id.`,
    '    - column: exactly the same column id as this card\'s `column` frontmatter.',
    '    - position: read this card\'s `position` and the next-higher position among the other cards in the same column, then give the new cards ascending values strictly between the two, in slice order (step ~1000 after this card when it is the last in its column). Never renumber or edit existing cards; if no integer gap remains, use decimal values strictly between them.',
    '    - title: a concise imperative (JSON-quote it if it contains : { } [ ] " # or edge whitespace).',
    decideAssignee
      ? '    - assignee: decide it for each new card\'s own slice by the rules under "Decide who does this card". Only when a person set this card\'s `assignee` while you were working, copy that line instead.'
      : '    - assignee: copy this card\'s `assignee` line when it has one; otherwise omit it.',
    '    - createdAt and updatedAt: the current Unix epoch milliseconds.',
    '    - scheduledFor: optional local wall time, JSON-quoted as "YYYY-MM-DDTHH:mm" without a timezone or UTC conversion. Copy this card\'s schedule to each split card when present; date-only YYYY-MM-DD normalizes to local midnight T00:00. Omit when absent. Invalid values are ignored. Until that time the card cannot advance past Ready, does not count toward Ready reverse-WIP, and the AI Loop skips it; at or after it, unfinished dependencies still block.',
    runSettingsRule,
    `    - Body: the three sections \`## Description\` (non-empty), \`## Acceptance criteria\` (a non-empty - [ ] checklist), and \`## Activity\` (${decideAssignee ? "only that card's own `Triage decision` entry, or empty when you copied the assignee" : 'left empty'}).`,
    '  - dependsOn: add `dependsOn: [card-<id>, …]` to a new card only when it genuinely cannot start until another slice is done, and list only this card\'s id or ids of new cards written earlier in this split. Never make a card depend on itself or form a cycle, and do not add or change `dependsOn` on this card. Omit the line when there is no real prerequisite.',
    '  - Append a dated entry to this card\'s "## Activity" section, e.g. `### <ISO timestamp> - Split into multiple cards`, listing the ids of every card split from it.',
  ];
}

const DEFAULT_DEFINITION_RUN_SETTINGS: DefinitionRunSettings = {
  candidates: { models: {}, thinkingLevels: {} },
  overwriteExisting: false,
  mode: { kind: 'agent', reason: 'Jev was not consulted' },
};

/**
 * The run-settings part of the definition prompt: which per-provider keys the
 * agent may write and from which known-valid names - or, when Jev will choose
 * them once the definition is written, that the agent must leave them alone.
 * Providers without at least two known candidates are named as "leave unset"
 * so the agent never has to guess a CLI's spelling.
 */
function buildRunSettingsSection(card: BoardCard, runSettings: DefinitionRunSettings): string[] {
  const { candidates, overwriteExisting, mode } = runSettings;
  if (mode.kind === 'jev-after-definition') {
    return [
      '## Run settings',
      'Do not set run settings. After you finish the Description and Acceptance criteria, Jev (TypeSafe) will judge the card\'s difficulty from them and write the model and thinking-level choices itself.',
      'Leave every `preferredModel.*` / `thinkingLevel.*` key exactly as it is, and do not add new ones.',
    ];
  }
  const open = recommendableProviders(card, candidates, overwriteExisting);
  const existing: string[] = [];
  for (const provider of AGENT_CLI_PROVIDER_IDS) {
    const model = cardPreferredModelFor(card, provider);
    const level = cardThinkingLevelFor(card, provider);
    if (model !== undefined) {
      existing.push(`preferredModel.${provider}: ${model}`);
    }
    if (level !== undefined) {
      existing.push(`thinkingLevel.${provider}: ${level}`);
    }
  }

  const lines = [
    '## Run settings',
    'Size how this card should be run to its scope and difficulty: small doc, copy, or config tweaks → a cheaper model and a low thinking level; ordinary feature work → a mid-range model and medium effort; cross-boundary, architectural, or ambiguous work → the strongest model and a high thinking level.',
    'Write the choice as per-provider frontmatter keys, one line per key, e.g. `preferredModel.claude-code: opus` and `thinkingLevel.claude-code: high`. Rules:',
    '  - Pick only names from the candidate lists below, spelled exactly as listed. Never invent a model or level name.',
    '  - Write per-provider keys only. Never write the legacy bare `preferredModel` key, and never write a key with an empty value — omit the key instead.',
    '  - JSON-quote a value that is empty, starts or ends with whitespace, or contains any of : { } [ ] " # (for example `preferredModel.codex: "openai/gpt-5: preview"`). Never quote the key.',
    '  - A provider with no candidate list here has no known-valid names: leave its keys unset. Its runs then use the AI loop stage rule, then the user default, then that CLI\'s own default.',
    '  - Cursor Agent CLI ignores thinking levels: a `thinkingLevel.cursor` value may be recorded but is reported as not applied, which is not an error.',
  ];
  lines.push(
    overwriteExisting
      ? '  - The workspace allows replacing existing run settings on this card when your judgment differs.'
      : '  - Keep every existing non-empty `preferredModel.*` / `thinkingLevel.*` value exactly as it is: it is a human\'s explicit choice. Only fill in providers that have none.',
  );
  if (existing.length > 0) {
    lines.push('', 'Existing run settings on this card:', ...existing.map((entry) => `  - ${entry}`));
  }

  lines.push(
    '',
    `Jev was not used (${mode.reason}), so choose the run settings yourself. In your Activity entry, note that Jev was unavailable and name the run settings you chose.`,
  );

  const candidateLines: string[] = [];
  for (const provider of AGENT_CLI_PROVIDER_IDS) {
    const models = open.models.includes(provider) ? candidates.models[provider] ?? [] : [];
    const levels = open.thinkingLevels.includes(provider) ? candidates.thinkingLevels[provider] ?? [] : [];
    if (models.length > 0) {
      candidateLines.push(`  - ${provider} models: ${models.join(', ')}`);
    }
    if (levels.length > 0) {
      candidateLines.push(`  - ${provider} thinking levels: ${levels.join(', ')}`);
    }
  }
  lines.push(
    '',
    ...(candidateLines.length > 0
      ? ['Candidates you may set (from the workspace settings):', ...candidateLines]
      : ['No provider has candidates you may set, so leave all run-settings keys as they are.']),
  );
  return lines;
}

export type PlanImportSource =
  | { readonly kind: 'file'; readonly path: string }
  | { readonly kind: 'text'; readonly text: string };

export interface PlanImportTarget {
  readonly columnId: string;
  readonly columnTitle: string;
  /** How many cards already sit in the target column, so new ids/positions don't collide. */
  readonly existingCount: number;
}

/** Column metadata for a Backlog reprioritize hand-off prompt. */
export interface ReprioritizeBacklogTarget {
  readonly columnId: string;
  readonly columnTitle: string;
  /** How many cards currently sit in the Backlog column being re-ranked. */
  readonly cardCount: number;
}

/**
 * Build the hand-off prompt for importing a written plan into Backlog cards. The
 * agent reads the plan, decomposes it into genuine work items, and writes one
 * `.mwnn/cards/<id>.md` file per item directly into the target column. File
 * imports deliberately pass the supplied path through without reading the plan.
 *
 * The prompt is self-contained (it embeds the essential card-file contract and
 * decomposition rules so it works even when the chat provider does not
 * auto-load the skill files) and also points at the two skill files for the
 * authoritative version.
 */
export function buildPlanImportPrompt(
  plan: PlanImportSource,
  target: PlanImportTarget,
  boardFolder: string,
  skillPaths: readonly string[],
): string {
  const cardsDir = `${boardFolder.replace(/\/+$/, '')}/cards`;
  const sourceInstructions =
    plan.kind === 'file'
      ? [
          'The existing handoff is the import entry point. Read the supplied local plan file yourself and write the resulting cards; the extension does not parse or transform the plan for you.',
          'Accept either a workspace-relative or absolute local path. Resolve a workspace-relative path from the current workspace root; read an absolute path directly.',
          'Before changing any board file, verify that the supplied path exists, is readable, and is a regular file. If it is missing, inaccessible, invalid, or a directory, create no cards and report the exact path and reason clearly with STATUS: BLOCKED.',
        ]
      : [
          'The existing handoff is the import entry point. Use the plan text supplied below and write the resulting cards; the extension does not parse or decompose the plan for you.',
        ];
  const planSection =
    plan.kind === 'file'
      ? ['Read the plan document at this path:', plan.path]
      : ['Here is the plan to import:', '', plan.text.trim()];

  return [
    'You are an AI agent importing a written plan into a Methodology With No Name (MWNN) Kanban board.',
    ...sourceInstructions,
    'Turn the plan into Backlog cards: create exactly one card per genuine, outstanding actionable unit of work — a discrete slice someone could pick up and do. For each card write a concise title, a non-empty Description, a concrete Acceptance criteria checklist, an assignee (Human or AI), and any dependencies on other cards. Write the cards yourself as files; do not just describe them.',
    '',
    'Follow these repository skills for the full rules:',
    ...skillPaths.map((path) => `  - ${path}`),
    '',
    'Decompose with judgment (this is the whole point — a naive "every heading/bullet is a card" split is wrong):',
    '  - DO create a card for each real task, step, or deliverable still to be done, in the order it appears.',
    '  - DO NOT create cards from section/structural headings (Goal, Overview, Context, Decisions, Data Model, Status, Milestones, Risks, Notes, Progress Log, Verification, Files), metadata (dates, status lines), narrative about already-finished work (progress logs, changelog entries, `- [x]` done items), bare file lists, or code/schema blocks.',
    '  - When a heading\'s sub-bullets are the concrete steps, make cards from the sub-steps, not the umbrella heading. When sub-bullets are just detail, make one card and put the detail in its Description.',
    '  - If the plan has no genuine outstanding work items, create no cards and say so.',
    '',
    `Write each card as a markdown file at ${cardsDir}/<id>.md with this exact shape:`,
    '  ---',
    '  id: card-<unique>',
    '  title: <concise imperative; JSON-quote if it contains : { } [ ] " # or edge whitespace>',
    `  column: ${target.columnId}`,
    '  position: <integer, ascending, after existing cards>',
    '  assignee: { kind: ai }   # or { kind: human }',
    '  dependsOn: [card-<id>, …]   # omit this line when the card has no prerequisites',
    '  scheduledFor: "YYYY-MM-DDTHH:mm"   # optional; only when the plan explicitly schedules the item',
    '  createdAt: <unix epoch ms>',
    '  updatedAt: <unix epoch ms>',
    '  ---',
    '',
    '  ## Description',
    '  <the item\'s supporting detail, or a concise explanation of the work>',
    '',
    '  ## Acceptance criteria',
    '  - [ ] <concrete, verifiable condition>',
    '',
    '  ## Activity',
    '',
    `Target column: "${target.columnTitle}" (id ${target.columnId}), which already has ${target.existingCount} card(s). Give new cards unique ids and ascending position values (step ~1000) starting after the existing cards so plan order is preserved.`,
    'The card filename base name must exactly match its frontmatter id. Check every existing card before choosing an id so no id is reused. Keep every title concise, every Description non-empty, and every Acceptance criteria section a concrete checklist.',
    'Fill "## Acceptance criteria" for every card with a short markdown checklist (- [ ] …) of concrete, testable conditions drawn from the item — do not leave it empty, but do not pad with filler.',
    'Set "assignee" on every card: use { kind: ai } for implementation, coding, refactoring, testing, or otherwise automatable work; use { kind: human } for product or design decisions, reviews and sign-off, or manual/external steps that need a person. When genuinely unsure, prefer { kind: ai }.',
    'Set "dependsOn" where the plan implies one item must be finished before another can start (wording like "after", "once … is done", "depends on", "requires", or a foundation/phase a later item builds on). List the prerequisite card\'s id(s) in the dependent card\'s dependsOn, and omit the line otherwise. Decide each card\'s id before writing so a later card can reference an earlier one. Only link genuine prerequisites — do NOT chain cards just because they are listed in order — and never create a self-dependency or a cycle. Reference only ids of cards in this import.',
    'The extension watches the board folder and reloads automatically once the files are written. A card with unfinished dependencies is shown as blocked and cannot advance past the Ready column until they are done.',
    'Set scheduledFor only for an explicit start/not-before schedule in the plan, never for a deadline or metadata date. Use JSON-quoted local wall time YYYY-MM-DDTHH:mm (minute precision, no timezone or UTC conversion). Date-only YYYY-MM-DD normalizes to local midnight T00:00; invalid values are ignored. Omit the key when unscheduled or to clear it. While now is strictly before the schedule, the card is blocked alongside unfinished dependencies, cannot advance past Ready, is excluded from Ready reverse-WIP, and is skipped by the AI Loop. At or after the scheduled time, the schedule hold expires but dependencies still apply. Blocked cards beyond Ready are relocated back to Ready.',
    'Importing the same plan again must be idempotent. Derive a stable import key from the source identity (canonicalized path for a file import), the actionable item location in the plan, and its normalized title. Inventory all existing cards and match that key (or an unambiguous equivalent scope) before writing; reuse matching cards and never create duplicates. Record the key/source item in each new card Activity so a later import can recognize it. Report the number of outstanding items, existing matches, and newly created cards.',
    'If the plan contains no outstanding actionable items, create no cards and report that clearly as a successful zero-card import.',
    '',
    ...planSection,
    '',
    'When you finish, report the result on its own line, exactly one of:',
    '  STATUS: DONE — the plan was imported or already synchronized (state outstanding item, existing match, and newly created card counts).',
    '  STATUS: BLOCKED: <reason> — include the supplied path for a file import and any inaccessible, invalid, ambiguous, or unreconciled item that needs a human.',
  ].join('\n');
}

/**
 * Build the hand-off prompt for re-ranking cards in a Backlog column by priority.
 * The agent rewrites only each card's `position` and `updatedAt` so the highest-
 * priority work sits at the top (lowest position). The prompt is self-contained.
 */
export function buildReprioritizeBacklogPrompt(
  target: ReprioritizeBacklogTarget,
  boardFolder: string,
): string {
  const cardsDir = `${boardFolder.replace(/\/+$/, '')}/cards`;

  return [
    'You are an AI agent re-ranking the Backlog column of a Methodology With No Name (MWNN) Kanban board by priority.',
    'Do the actual reordering yourself by editing card files on disk — do not just describe a new order.',
    '',
    `Cards live under ${cardsDir}/<card-id>.md. Reorder only the cards whose frontmatter \`column\` is ${target.columnId} ("${target.columnTitle}"), which currently holds ${target.cardCount} card(s).`,
    'Backlog order is priority order: the top card (lowest integer `position`) is the highest priority, and cards further down are lower priority.',
    'Assign strictly ascending integer `position` values stepping by ~1000 (for example 1000, 2000, 3000, …) so the highest-priority card is first.',
    'When a card lists another card in the same column in its `dependsOn`, rank that dependent card below every such prerequisite that is still in this column.',
    'Follow any Backlog-priority guidance in the workspace AI instructions (for example `AGENTS.md`) when judging relative importance.',
    '',
    'Edit scope — allowed changes only:',
    '  - Rewrite only the `position` and `updatedAt` frontmatter lines of cards whose `column` is that Backlog id.',
    '  - Set `updatedAt` to the current Unix epoch milliseconds when you change `position`.',
    '',
    'Forbidden — do not do any of the following:',
    '  - Change any other frontmatter key, including `id`, `title`, `column`, `assignee`, `dependsOn`, `scheduledFor`, `preferredModel`, `preferredModel.*`, `thinkingLevel.*`, or `createdAt`.',
    '  - Change any card body (Description, Acceptance criteria, Activity, or any other section).',
    '  - Edit cards whose `column` is not that Backlog id, or edit `columns.json`.',
    '  - Create or delete any card files.',
    '',
    'Safe write rules:',
    '  - Re-read each card file just before writing it. If its `column` is no longer that Backlog id, skip the card and leave it unchanged.',
    '  - Read the whole file into memory first, then write the changed text back. Never open for write in a way that truncates the file before the read completes.',
    '  - After writing, re-read every card you touched and confirm it still opens with its `---` frontmatter and `id`, and still has `## Description`, `## Acceptance criteria`, and `## Activity`. Repair a broken file before reporting done.',
    '',
    'When you finish, report the final top-to-bottom card ids (highest priority first) and end with exactly one of these lines:',
    '  STATUS: DONE',
    '  STATUS: BLOCKED: <reason>',
  ].join('\n');
}

export function formatActivityEntry(
  model: AiModelDescriptor,
  responseText: string,
  timestamp: Date = new Date(),
): string {
  return [
    `### ${timestamp.toISOString()} - Run with AI (${model.name})`,
    `Model: ${model.vendor}/${model.family}`,
    '',
    responseText.trim(),
  ].join('\n');
}

export function formatHandoffEntry(
  providerLabel: string,
  timestamp: Date = new Date(),
): string {
  return [
    `### ${timestamp.toISOString()} - Handed off to ${providerLabel}`,
    `Dispatched this card to ${providerLabel}. The agent should append its completion note below.`,
  ].join('\n');
}

export function formatDefinitionHandoffEntry(
  providerLabel: string,
  timestamp: Date = new Date(),
): string {
  return [
    `### ${timestamp.toISOString()} - Definition requested from ${providerLabel}`,
    `Asked ${providerLabel} to fill in the Description and Acceptance criteria for this card.`,
  ].join('\n');
}

export function summarizeCardDescription(description: string | undefined): string {
  if (!description) {
    return 'No description yet';
  }

  const singleLine = description.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= 80) {
    return singleLine;
  }
  return `${singleLine.slice(0, 77)}...`;
}

/** Why a card cannot start an AI-guided interview right now. */
export type InterviewIneligibleReason = 'missing' | 'not-interview' | 'undefined' | 'done';

export type InterviewCardSelection =
  | { readonly eligible: true; readonly card: BoardCard; readonly column: BoardColumn }
  | { readonly eligible: false; readonly reason: InterviewIneligibleReason };

/**
 * Decide from the current board state whether a card can start (or resume) an
 * AI-guided interview: it must exist, be a Human-assigned card, be defined, and
 * not already sit in a done column. The caller passes
 * freshly reloaded state so a stale webview never launches an interview.
 */
export function findInterviewCardSelection(state: BoardState, cardId: string): InterviewCardSelection {
  for (const column of state.columns) {
    const card = column.cards.find((candidate) => candidate.id === cardId);
    if (!card) {
      continue;
    }
    if (!isInterviewCard(card)) {
      return { eligible: false, reason: 'not-interview' };
    }
    if (!isCardDefined(card)) {
      return { eligible: false, reason: 'undefined' };
    }
    if (column.role === 'done') {
      return { eligible: false, reason: 'done' };
    }
    return { eligible: true, card, column };
  }
  return { eligible: false, reason: 'missing' };
}

/** Actionable feedback for a card that cannot start an interview. */
export function describeInterviewIneligibility(reason: InterviewIneligibleReason): string {
  switch (reason) {
    case 'missing':
      return 'This card no longer exists on the board. Reload the board and try again.';
    case 'not-interview':
      return 'Only a Human card can start an interview. Assign the card to Human first.';
    case 'undefined':
      return 'Add a Description and Acceptance criteria to this card before starting an interview.';
    case 'done':
      return 'This card is already in a done column, so the interview was not started. Move it out of Done first if it needs more answers.';
  }
}

/**
 * The reusable AI-guided interview procedure, run as a coworking session. The
 * agent answers what it can from the workspace and does the safe in-scope
 * steps itself; the human supplies only decisions and facts that are not in the
 * workspace. Everything is recorded in the card and its linked artifacts, so a
 * fresh chat resumes from the files rather than from any provider conversation.
 */
export function buildCardInterviewPrompt(card: BoardCard, cardFilePath: string, workspaceRoot: string): string {
  return [
    'You are running a coworking session with the person for a Methodology With No Name (MWNN) Kanban card inside VS Code.',
    'This is a Human card, but this is a working session rather than a questionnaire: you do everything you safely can in the workspace yourself, and you ask the person only for what genuinely needs them. Never invent or guess answers, and do not change the card\'s assignee.',
    '',
    `Workspace root: ${workspaceRoot}`,
    `This card is stored as a markdown file at: ${cardFilePath}`,
    '',
    '## Before asking anything',
    '1. Read the saved card file above in full. Treat the file, not this prompt, as the current record: it may already hold answers from an earlier interview chat.',
    '2. Read every source the card links or names (files, tables, baselines, JSON) that the questions relate to.',
    '3. Read the repository-local AI instructions that apply to this workspace (for example AGENTS.md, CLAUDE.md, .github/copilot-instructions.md and any *.instructions.md) and follow their verification, dependency and column/WIP rules.',
    '4. Reuse every answer already recorded in the card Activity or the linked artifacts. Never ask again for something already answered, unless the record is contradictory; then ask one question to resolve that contradiction.',
    '5. Work out the next unresolved item from the acceptance criteria and description.',
    '',
    '## Do it yourself first',
    'For each unresolved item, before you ask anything:',
    '- Try to answer it yourself from the card, the linked artifacts, the repository and read-only commands. Never ask the person for something you can find out on your own.',
    '- Do any in-scope, safe workspace step yourself instead of asking the person to do it: look something up, draft, verify, or update a linked artifact.',
    '- Get the person\'s explicit go-ahead before any outward-facing, destructive or hard-to-undo action (for example sending, publishing, deleting, or changing anything outside the workspace). Never take such an action on your own.',
    '- Record each fact you found or step you did as a dated Activity entry giving its source (file path, command or artifact), and label it verified evidence.',
    '',
    '## Asking',
    '- Ask the person only for what only they can supply: decisions, preferences, approval or sign-off, and facts that are not available in the workspace.',
    '- When you have a finding the person should confirm, state the finding and its source and ask them to confirm or correct it, instead of asking an open-ended question.',
    '- Ask exactly one question per message, then stop and wait for the reply. Do not continue until the person answers.',
    '- Split a multipart question into separate questions and ask them one at a time.',
    '- Ask for system names, owners or where information lives, never for credentials, passwords, account numbers or customer records.',
    '',
    '## After each answer',
    '1. Append a dated entry under the card\'s "## Activity" section with the question, the answer, and its source (for example "reported by <name> in interview chat, <YYYY-MM-DD>"). Answers from the person stay labelled user-reported; only facts you checked yourself are verified evidence.',
    '2. Update only the linked fact or baseline artifacts the answer is about. Preserve unrelated facts, existing rows and all historical Activity.',
    '3. Record answers exactly as given and keep these distinct: zero (a counted value of 0), none (the thing does not exist), unknown (the person does not know), and skipped (the person explicitly chose not to answer). Never fill a missing answer by inference or guesswork.',
    '4. Reread the saved card and every changed artifact to confirm the answer was written before asking the next question.',
    '',
    '## Resuming',
    'If this chat is closed or restarted, a new chat resumes from the card file and linked artifacts alone. No provider conversation id is needed, so everything you learn must be saved to those files as you go.',
    '',
    '## Completing the interview',
    'Do not declare the interview complete until all of the following hold:',
    '- Compare each original acceptance criterion with the recorded answers. Check a criterion `- [ ]` to `- [x]` only when the recorded answers or verified evidence meet it; never bulk-check criteria.',
    '- Unknown or skipped answers satisfy a criterion only when the criterion explicitly allows them. Otherwise leave it unchecked and list it as an unresolved exception.',
    '- Reread every changed artifact, confirm linked tables agree with each other, and parse any changed JSON file to prove it is still valid.',
    '- Label each recorded fact as user-reported or verified evidence; never present a reported answer as verified.',
    '- If a criterion needs human verification or sign-off, leave it for that person.',
    '- Apply the repository\'s normal verification, dependency and column/WIP rules before any status change. Do not move the card or change its assignee unless those rules and the person allow it. Starting this chat is not evidence of completion.',
    'When you stop, append a dated Activity summary stating which criteria are met, which remain open, and any unresolved exceptions.',
    '',
    '## Card status',
    'The board shows the newest Activity line that starts with `STATUS:` as the card\'s status.',
    '- When every acceptance criterion is checked and no unresolved exception remains, end the closing Activity summary with `STATUS: DONE` on its own line.',
    '- If an earlier Activity line starts with `STATUS: BLOCKED` and this interview resolved its reason, first reword that line into a plain note that no longer starts with `STATUS:` (for example "Initially reported as blocked: <reason>; resolved in interview."). Never leave both markers in place.',
    '- While any criterion stays open, add no `STATUS: DONE` line and leave any existing `STATUS:` lines unchanged.',
    '- Writing the status never moves the card: leave its column to the column/WIP rules above.',
    '',
    `Title: ${card.title}`,
    '',
    'Description:',
    card.description?.trim() || 'No description provided.',
    '',
    'Acceptance criteria:',
    card.acceptanceCriteria?.trim() || 'No acceptance criteria provided.',
  ].join('\n');
}

/** Activity entry recorded only after the interview prompt was delivered. */
export function formatInterviewStartEntry(providerLabel: string, timestamp: Date = new Date()): string {
  return [
    `### ${timestamp.toISOString()} - AI-guided interview started in ${providerLabel}`,
    `Opened an interview chat in ${providerLabel}. Answers are recorded below as they are given; this entry is not evidence that any acceptance criterion is met.`,
  ].join('\n');
}
