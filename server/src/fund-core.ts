// Shared service core for fund collection (donations, reconciliation, hundi): server-side temple scoping through the Identity & Access role
// policy, evidence for every allowed and refused action (same tenant rule as every other module), the fund-module gate and transactions with
// bounded retry on optimistic-concurrency conflicts.
import { moduleFor } from './module-approvers.ts';
import { randomBytes, randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import type { makeAccess } from './access.ts';
import type { EvidenceInput } from './evidence.ts';
import type { FundPolicy } from './fund-policy.ts';
import { policyFor, validPolicy } from './fund-policy.ts';
import { cachedHeads, loadHeads, withHeads } from './fund-heads-cache.ts';
import type { FundStore, FundTx } from './funds-store.ts';
import { tenantEvent } from './registry.ts';
import type { TempleRecord } from './registry.ts';
import { grantedPermissions, policyVersion, roleDecision } from './roles.ts';

export type Actor = Awaited<ReturnType<ReturnType<typeof makeAccess>['activeActor']>>;
export type Operation = { actor: Actor; at: Date; action: string; correlation: string };
export type Place = { id: string; jurisdiction?: string };
export type FundAccess = Pick<ReturnType<typeof makeAccess>, 'activeActor'> & Partial<Pick<ReturnType<typeof makeAccess>, 'housekeepingWorkers' | 'roleHolders' | 'requireFreshVerification' | 'delegate' | 'endDelegatedAssignment' | 'endAssignmentByDecision' | 'grantAssignmentByDecision'>>;
export type FundOptions = {
  clock?: () => Date;
  registry: { temple(id: string): Promise<TempleRecord | null> };
  // Per-temple policy fixtures (project fixtures); temples without one use the pilot defaults.
  policies?: Record<string, Partial<FundPolicy>>;
};
// Refusal raised inside a transaction; recorded (denied) after the transaction rolled back.
export class FundRefusal extends Error {
  reason: string; status: number; detail: EvidenceInput['detail'];
  constructor(reason: string, status: number, detail: EvidenceInput['detail'] = {}) { super(reason); this.reason = reason; this.status = status; this.detail = detail; }
}
export class Retry extends Error {}
// Reasons returned as-is on 403 (none reveals another temple's data); other 403s are reported as permission_denied.
const explicit = new Set(['not_module_administrator', 'executive_officer_only', 'crew_not_engaged', 'not_round_assignee', 'inspector_not_independent', 'reinspector_not_independent', 'qc_by_receiver_refused', 'not_action_owner', 'round_not_assigned', 'self_witness_refused', 'self_review_refused', 'self_approval_refused', 'self_verification_refused', 'witness_not_eligible', 'witness_already_signed', 'fresh_verification_required', 'stale_verification',
  'donor_purpose_required', 'counter_assignment_required', 'self_custody_refused', 'not_current_custodian', 'self_transfer_refused', 'not_transfer_recipient',
  'self_valuation_refused', 'self_verification_refused', 'verifier_not_independent', 'self_assignment_refused',
  // RS-1 (Shashi 2026-12-20): the person who gave a repair out does not sign it off; the EO does.
  'assigner_sign_off_goes_to_eo',
  // Lease activation (module 9): the approver's authority instrument does not cover this rent.
  'authority_limit_exceeded',
  // Grievances (module 10): an officer of the same temple acting on a case assigned to someone else.
  'not_case_assignee',
  // Counter printing (hospitality slips): the counter and printer refusals name what to fix, as ticket printing does.
  'counter_not_assigned', 'counter_mismatch', 'printer_not_assigned',
  // Governance (module 13): docket binding, independence of reviewers, deciders, signers and closers, committee membership.
  'docket_not_assigned', 'reviewer_not_independent', 'decider_not_independent', 'not_assigned_reviewer', 'not_committee_member', 'signer_not_independent',
  'closer_not_independent', 'not_appointed_administrator', 'advice_already_given', 'vote_already_cast',
  // Institutional extensions (module 19): independence of publishers, verifiers, certifiers and confirmers; the teacher binding of attendance.
  'approver_not_independent', 'publisher_not_independent', 'certifier_not_independent', 'confirmer_not_independent', 'not_course_teacher',
  // Government oversight (module 18): independence of closers, verifiers and export approvers; exports are the requester's own.
  'visit_inspector_mismatch', 'approver_not_independent', 'export_not_yours',
  // Jewellery & Heritage (module 15): custody, issue, inspection and incident refusals that name what to fix (none reveals another temple's data).
  'revaluation_required', 'revaluation_pending', 'authoriser_not_independent', 'custodian_cannot_receive', 'self_issue_refused', 'not_issue_recipient', 'not_inspector', 'not_discrepancy_owner',
  'inspector_holds_items', 'recipient_not_eligible',
  // Pilgrim amenities (module 14): work given to another barber or priest, a counter of another point, an attendant receiving their own handover.
  'not_assigned_barber', 'handover_not_independent',
  // M04-02 ticket-counter tills: another cashier's till, a supervisor receiving their own till, a float issued to oneself.
  'not_till_cashier', 'till_receiver_not_independent', 'till_self_issue_refused']);
export const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
// The public verification reference of a receipt: 144 random bits, not derived from the number, never a sequence.
export const newVerifyRef = () => randomBytes(18).toString('base64url');
export const verifyRefPattern = /^[A-Za-z0-9_-]{24}$/;
export const keyPattern = /^[A-Za-z0-9_-]{8,80}$/;
export const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
export const text = (value: unknown, min: number, max: number) => typeof value === 'string' && value.trim().length >= min && value.trim().length <= max ? value.trim().replace(/\s+/g, ' ') : null;
export const refPattern = /^[A-Za-z0-9][A-Za-z0-9/._:-]{2,63}$/;

export function fundCore(store: FundStore, access: FundAccess, options: FundOptions) {
  const clock = options.clock ?? (() => new Date());
  async function operation(session: string, action: string): Promise<Operation> {
    return { actor: await access.activeActor(session), at: clock(), action, correlation: randomUUID() };
  }
  const event = (op: Operation, outcome: EvidenceInput['outcome'], place?: Place, record?: string, detail?: EvidenceInput['detail'], action = op.action): EvidenceInput =>
    tenantEvent(op.actor, { action, outcome, record, correlation: op.correlation, at: op.at, policyVersion, detail }, place);
  async function refuse(op: Operation, reason: string, status: number, place?: Place, record?: string, detail?: EvidenceInput['detail']): Promise<never> {
    await store.record({ ...event(op, 'denied', place, record, { assignmentInstitution: op.actor.assignment?.institution, ...detail }), reason });
    throw new AccessError(status, status === 403 && !explicit.has(reason) ? 'permission_denied' : reason);
  }
  // The role policy decision for this assignment on a temple-scoped resource (station from the assignment, as counters do elsewhere).
  const decide = (op: Operation, permission: string, place: Place, extra: Record<string, unknown> = {}) => {
    const { assignment, personId } = op.actor;
    return assignment ? roleDecision(assignment, permission, { institution: place.id, jurisdiction: place.jurisdiction,
      ...(assignment.station ? { station: assignment.station } : {}), module: moduleFor(op.action, assignment), ...extra }, personId, op.at) : null;
  };
  const can = (op: Operation, permission: string, place: Place, extra?: Record<string, unknown>) => !!decide(op, permission, place, extra);
  const reasonFor = (op: Operation, permissions: string[], place?: Place) => {
    const { assignment } = op.actor;
    return !assignment ? 'assignment_required' : !permissions.some(p => grantedPermissions(assignment).includes(p)) ? 'permission_denied' : place ? 'temple_scope_mismatch' : 'permission_denied';
  };
  // One of `permissions` on this temple, or a refusal (evidenced). A record of another temple is refused like a missing one.
  async function require(op: Operation, permissions: string[], place: Place | null, record?: string, extra?: Record<string, unknown>) {
    const granted = place ? permissions.find(p => can(op, p, place, extra)) : undefined;
    if (granted) return granted;
    return refuse(op, reasonFor(op, permissions, place ?? undefined), 403, place ?? undefined, place ? record : undefined);
  }
  // Read access for holders of an approval-type power (e.g. a variance reviewer): the role policy only grants those against an initiator,
  // so a read is checked as "could decide something prepared by someone else here" (same temple, current authority instrument).
  const readAs = (op: Operation) => ({ initiatorPersonId: 'read-only:' + op.actor.personId, amountMinor: 0 });
  // The active assignment's own temple (operations always act there). `read` uses the read rule above.
  async function ownTemple(op: Operation, permissions: string[], read = false) {
    const institution = op.actor.assignment?.institution;
    const temple = institution ? await options.registry.temple(institution) : null;
    if (!temple) return refuse(op, op.actor.assignment ? reasonFor(op, permissions) : 'assignment_required', 403);
    const place = { id: temple.id, jurisdiction: temple.jurisdiction };
    const granted = await require(op, permissions, place, temple.id, read ? readAs(op) : undefined);
    return { temple, place, granted };
  }
  // The temple's policy: its fixture or the pilot defaults, with the temple's own funds applied (TF-1, src/fund-heads.ts).
  function basePolicy(institution: string) {
    return policyFor(institution, options.policies);
  }
  function policy(institution: string) {
    const p = basePolicy(institution);
    if (!p) return null;
    const merged = withHeads(p, cachedHeads(store, institution));
    return merged === p || validPolicy(merged) ? merged : p;
  }
  async function policyOrRefuse(op: Operation, place: Place) {
    await loadHeads(store, place.id).catch(() => undefined);
    const p = policy(place.id);
    if (!p) return refuse(op, 'fund_policy_invalid', 409, place, place.id);
    return p;
  }
  // Fund-module gate, re-checked inside every write transaction (a suspension wins over a concurrent write).
  async function activeIn(tx: FundTx, templeId: string) {
    const module = await tx.get('modules', templeId);
    if (!module || module.state !== 'active') throw new FundRefusal('funds_module_not_active', 409, { moduleState: module?.state ?? 'not_requested' });
  }
  async function guarded<T>(op: Operation, place: Place | undefined, record: string | undefined, run: (tx: FundTx) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await store.transact(run);
      } catch (error) {
        if (error instanceof Retry && attempt < 4) continue;
        if (error instanceof Retry) return refuse(op, 'concurrent_change_retry', 409, place, record);
        if (error instanceof FundRefusal) return refuse(op, error.reason, error.status, place, record, error.detail);
        throw error;
      }
    }
  }
  return { clock, operation, event, refuse, decide, can, require, ownTemple, readAs, policy, basePolicy, policyOrRefuse, activeIn, guarded, reasonFor };
}
export type FundCore = ReturnType<typeof fundCore>;

// Masked display of a donor name for lists and receipts seen by roles without a donor-detail purpose: initials only.
export const maskName = (name: string) => name.split(/\s+/).filter(Boolean).map(part => part[0].toUpperCase() + '•••').join(' ') || '•••';
export const maskPhone = (phone: string) => phone.length > 2 ? '•'.repeat(Math.max(phone.length - 2, 0)) + phone.slice(-2) : '••';
