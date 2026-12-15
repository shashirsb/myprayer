// One approval line (owner's decision, Shashi 2026-12-15): at most temples there is the Executive Officer, one administrator below the EO who
// creates, modifies and sets up everything, and workers. The administrator does the work and the EO approves. A second check by another
// person at the same level (a second reviewer, verifier, inspector, publisher, certifier, panel member or signer) is not required. Where
// a temple has several administrators the rule is the same: one line of review, ending with the EO, unless the EO hands one module's
// approvals to a named administrator (src/module-approvers.ts).
//
// A temple opts in with `approvalLine: 'single'` on its registry record; its staff grants carry `singleLine` (like `eoFinal`) so access
// checks that see only an assignment apply the same rule. Pilot rule AL-1, an owner decision: not confirmed by the department and not
// production policy.
//
// What does NOT change: the requester never approves their own request; every approval still needs the approver's current authority
// instrument; physical custody, cash counts and witnesses stay with different people (counting money or taking custody of valuables is
// not a review); committee votes and quorums stay with the committee; Ministry decisions stay with the Ministry.
export type ApprovalLine = 'single';
export const approvalLineRule = { id: 'AL-1', title: 'One approval line',
  rule: 'The administrator prepares, sets up and checks; the Executive Officer approves. No second check by another person at the same level.',
  status: 'Owner decision (2026-12-15); awaiting the department' } as const;

export const singleLine = (t: { approvalLine?: string } | null | undefined) => t?.approvalLine === 'single';
// Holder of a staff grant at a one-line temple (for checks that see only the acting assignment).
export const singleLineActor = (actor: { assignment?: { singleLine?: boolean } | null } | null | undefined) => !!actor?.assignment?.singleLine;

// Rule parameters that only ask for a second person at the same level. Committee quorums and advice quorums are bodies, not reviewers,
// and stay as decided.
const sameLevelKey = /(Independent|DiffersFrom|SecondPerson)/;
const panelKeys: Record<string, number> = { minPanelAtOpening: 1 };
export function sameLevelChecksOff(settings: Record<string, unknown>): string[] {
  const changed: string[] = [];
  for (const [k, v] of Object.entries(settings)) {
    if (sameLevelKey.test(k) && v === true) { settings[k] = false; changed.push(k); }
    else if (k in panelKeys && typeof v === 'number' && v > panelKeys[k]) { settings[k] = panelKeys[k]; changed.push(k); }
  }
  return changed;
}

// Applies the one-line rule to a module's effective settings for a temple (a copy; the stored rule versions are unchanged).
export function forLine<T extends { settings: object }>(effective: T, temple: { approvalLine?: string } | null | undefined): T & { approvalLine?: ApprovalLine; relaxed?: string[] } {
  if (!singleLine(temple)) return effective;
  const settings = { ...(effective.settings as Record<string, unknown>) };
  const relaxed = sameLevelChecksOff(settings);
  return { ...effective, settings: settings as T['settings'], approvalLine: 'single', relaxed };
}

// For a hard-coded independence check: true when the check stands (the actor is one of the people it excludes and the temple has not
// chosen one approval line). Pass `final` for an approval that ends the line (the EO's decision): those always stand.
export function sameLevelConflict(isSamePerson: boolean, line: boolean, final = false) {
  return isSamePerson && (final || !line);
}
