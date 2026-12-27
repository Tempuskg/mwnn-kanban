/**
 * The AI-vs-Human decision rules, shared by the separate triage prompt and the
 * AI loop's definition prompt so both runs judge a card the same way. Free of
 * any `vscode` import.
 */

export const TRIAGE_DECISION_RULES: readonly string[] = [
  'Decide whether an AI coding agent working inside this repository could IMPLEMENT the card autonomously (writing code, files, tests, running commands).',
  'Judge the implementation only. Every card is verified in the Verify column before Done, so a need for manual verification, testing sign-off, or review is NOT a reason to assign the card to a human.',
  'Assign to human only when the implementation itself needs a person: product or design decisions the card leaves open, or manual/external steps an agent cannot perform (accounts, credentials, hardware, third-party approvals, physical actions). When genuinely unsure, prefer AI.',
];

/** The Activity entry both prompts ask the deciding agent to write. */
export const TRIAGE_DECISION_ENTRY_SHAPE: readonly string[] = [
  '      ### <current ISO timestamp> - Triage decision',
  '      <one or two sentences explaining the decision>',
];

/** True when an agent recorded its own triage decision in this Activity text. */
export function hasTriageDecisionEntry(activity: string): boolean {
  return /^\s*#{1,6}\s.*\btriage decision\b/im.test(activity);
}
