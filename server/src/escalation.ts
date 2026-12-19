// Same-person escalation (owner's standing rule, Shashi 2026-12-14; recorded in docs/design/Temple-approval-routing.md):
// at an EO-final temple, when the person who raises a request also holds the supervisor-level power that decides it (a small temple
// where the counter clerk is also the ticketing supervisor, or the operations supervisor both requests and approves room blocks),
// the request skips their own level and goes straight to the Executive Officer. Nothing is approved at the skipped level: the record
// carries an `escalation` stamp and the evidence log an `approval.escalated` event, so the trail shows why the EO decided it.
// Separation of duties is unchanged: the requester never decides. ED-1 (Shashi 2026-12-19): at an EO-final temple the EO decides every
// reprint, gate exception and room block (escalated or not), and the supervisor none. Generalises the earlier "combined duties" rule (workflow verification and roster confirmation skip the
// requester's own check and go to the independent approver).
import type { Assignment } from './roles.ts';
import { grantedPermissions } from './roles.ts';

// Decisions a supervisor makes on staff work at an EO-final temple, and the level they escalate to.
export const supervisorDecisions = ['ticket.reprint.approve', 'admission.exception.approve', 'room.block.approve'] as const;
export const escalationTarget = 'executive-officer';
export type Escalation = { to: typeof escalationTarget; reason: 'requester_holds_approval'; permission: string; at: string };

const current = (x: Assignment, now: Date) => !x.revoked && !x.contract && !x.delegation && x.validFrom <= now && (!x.validUntil || x.validUntil > now);

// The supervisor decisions this person holds at the active assignment's temple, in any of their seats (EO-final temples only).
export function selfApprovals(assignments: Assignment[], active: Assignment | undefined, now: Date): string[] {
  if (!active?.eoFinal || active.contract || active.delegation || active.role === escalationTarget) return [];
  return supervisorDecisions.filter(p => assignments.some(x => x.institution === active.institution && current(x, now) && grantedPermissions(x).includes(p)));
}

// Stamp for a new request: present when the requester also holds the decision.
export function escalationFor(actor: { selfApprovals?: string[] }, permission: string, at: string): Escalation | undefined {
  return actor.selfApprovals?.includes(permission) ? { to: escalationTarget, reason: 'requester_holds_approval', permission, at } : undefined;
}

// Spread into a new request record: { escalation } when the requester also holds the decision, otherwise nothing.
export const withEscalation = (actor: { selfApprovals?: string[] }, permission: string, at: string) => {
  const escalation = escalationFor(actor, permission, at);
  return escalation ? { escalation } : {};
};

// Why this decider may not decide this record (null: they may, subject to the usual authority and self-approval checks).
// ED-1 (Shashi 2026-12-19): at an EO-final temple the EO decides every one of these requests, escalated or not; nobody else does.
export function escalationRefusal(decider: Assignment | undefined, record: { escalation?: Escalation }): 'escalated_to_eo' | null {
  const eo = decider?.role === escalationTarget;
  if (!eo && (record.escalation || decider?.eoFinal)) return 'escalated_to_eo';
  return null;
}
export const decidesHere = (decider: Assignment | undefined, record: { escalation?: Escalation }) => !escalationRefusal(decider, record);

// One line for pages and evidence.
export const escalationNote = 'Raised by someone who also approves this, so it went straight to the Executive Officer.';
