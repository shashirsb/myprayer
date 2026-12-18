import { counterReview, type Stamp, type ReviewStore } from './workflow-verification.ts';
// Versioned, effective-dated temple policies for refunds and supervised gate exceptions (docs/modules/policies.md).
//
// A policy version holds a small, validated parameter set. It is proposed by the temple's executive officer (`policy.propose`) and
// approved by an independent appointed administrator holding a current authority instrument (`policy.approve`, an authority action);
// a rejection needs a reason; a decided version cannot be decided twice. A version takes effect at its requested instant or at its
// approval, whichever is later (never retroactively). The version in effect at an instant is the approved version with the latest
// effective instant at or before it; otherwise the built-in pilot default below.
//
// Production safeguard: a version is production-eligible only with a production sign-off, which no role or endpoint can grant in this
// build (the sign-off process is pending authorized decision). In the production environment the pilot defaults and unsigned versions
// are never applied: new refund requests and exception requests fail closed with `policy_not_signed_off`.
//
// Decisions record the policy kind and version they were made under; an in-flight request keeps that version when it is decided later.
import { randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import type { makeAccess } from './access.ts';
import type { EvidenceInput } from './evidence.ts';
import { tenantEvent } from './registry.ts';
import { grantedPermissions, policyVersion as accessPolicyVersion, roleDecision } from './roles.ts';

export type PolicyKind = 'refund' | 'gate_exception' | 'counter_till';
export type RefundPolicy = {
  // Requests close this many minutes before the booked slot starts; a negative number allows requests until that many minutes after the
  // start; null = no window (refunds until a ticket is admitted, the carried-forward pilot rule).
  requestCutoffMinutesBeforeStart: number | null;
  // Refund requests and decisions continue while the temple's ticketing is suspended.
  allowDuringSuspension: boolean;
};
export type ExceptionPolicy = {
  // An undecided exception request expires after this many minutes.
  expiryMinutes: number;
  // Exceptions only on the ticket's booked IST day (checked at request and again at approval).
  bookedDayOnly: boolean;
};
// M04-02 (pre-GCP batch 2): ticket-counter cash tills. Proposed engineering values only; the temple's own approved version applies once
// decided, and production applies none until a sign-off exists (till writes then fail closed with policy_not_signed_off).
export type TillPolicy = {
  // Highest opening float a supervisor may issue to one counter (paise).
  maxFloatMinor: number;
  // A close whose counted cash differs from the expected cash by more than this (paise) goes to a finance approver.
  varianceToleranceMinor: number;
  // The cashier accepting a float, and the supervisor receiving the cash at close, count without seeing the expected figure.
  blindCount: boolean;
  // Cash bookings at a ticket counter need the cashier's open till there (refused with till_not_open otherwise). Where no applicable version
  // exists (production before sign-off) this is not enforced: cash is still taken, carries no till, and the day view flags it.
  requireOpenTillForCash: boolean;
};
export type PolicyParams = { refund: RefundPolicy; gate_exception: ExceptionPolicy; counter_till: TillPolicy };
export type PolicyVersion<K extends PolicyKind = PolicyKind> = {
  workflowCheck?:Stamp;
  id: string; key: string; institution: string; jurisdiction?: string; kind: K; version: number; parameters: PolicyParams[K];
  requestedEffectiveFrom: string; effectiveFrom?: string; reason: string;
  status: 'proposed' | 'approved' | 'rejected';
  proposedBy: string; proposedAt: string; decidedBy?: string; decidedAt?: string; note?: string; authorityReference?: string;
  // Never set by this build (pending authorized sign-off process); production applies only versions that carry it.
  productionSignOff?: { by: string; at: string; reference: string };
};
export type AppliedPolicy = { kind: PolicyKind; version: number; label: string; source: 'pilot_default' | 'temple_version'; id?: string };

// Built-in pilot defaults (version 0). Labelled; never production-eligible.
export const pilotDefaults: { [K in PolicyKind]: { parameters: PolicyParams[K]; label: string; basis: string } } = {
  refund: {
    parameters: { requestCutoffMinutesBeforeStart: null, allowDuringSuspension: true },
    label: 'Pilot default v0 (demo/pilot only)',
    basis: 'Refund defaults of 34f4db2 carried forward for local acceptance by the owner on 2026-12-04 (no request window; refunds continue during suspension).',
  },
  gate_exception: {
    parameters: { expiryMinutes: 30, bookedDayOnly: true },
    label: 'Pilot default v0 (demo/pilot only)',
    basis: '30-minute expiry kept for the pilot by the owner on 2026-12-05. Booked-day limit is an open decision: the conservative pilot default allows exceptions only on the booked IST day.',
  },
  counter_till: {
    // MA-1 (Shashi 2026-12-18): no till and no opening float; cash is counted when the cashier closes the counter (closeCounter).
    // MYPRAYER_COUNTER_TILLS=required restores the earlier pilot default (cash only into an open till), for the till tests.
    get parameters() { return { maxFloatMinor: 500_000, varianceToleranceMinor: 0, blindCount: true, requireOpenTillForCash: process.env.MYPRAYER_COUNTER_TILLS === 'required' }; },
    label: 'Pilot default v0 (demo/pilot only)',
    basis: 'Engineering proposal (pre-GCP batch 2, M04-02): float up to Rs 5,000 per counter, no tolerated variance, blind counts, cash only into an open till (pre-GCP batch 3). Not a departmental decision; the cash-handling rules need the department.',
  },
};
export const policyBounds = {
  refund: { cutoffMin: -10080, cutoffMax: 43200 },        // up to 7 days after the start, up to 30 days before it
  gate_exception: { expiryMin: 5, expiryMax: 120 },
  counter_till: { floatMax: 5_000_000, toleranceMax: 100_000 },   // float up to Rs 50,000; tolerance up to Rs 1,000
};

export interface PolicyStore extends ReviewStore {
  versions(institution: string, kind?: PolicyKind): Promise<PolicyVersion[]>;
  // Inserts with the next version number for (institution, kind); idempotent by key (returns the existing version for the same key).
  insert(version: Omit<PolicyVersion, 'version'>): Promise<{ version: PolicyVersion; created: boolean }>;
  // Compare-and-set on status 'proposed'.
  decide(id: string, patch: Partial<PolicyVersion>): Promise<PolicyVersion | null>;
  record(event: EvidenceInput): Promise<void>;
}

const IST_OFFSET = '+05:30';
const keyPattern = /^[A-Za-z0-9_.:-]{8,80}$/;
const text = (v: unknown, min: number, max: number) => typeof v === 'string' && v.trim().length >= min && v.trim().length <= max ? v.trim() : null;
const bool = (v: unknown) => v === true || v === 'true' || v === 'on' ? true : v === false || v === 'false' || v === '' || v === undefined ? false : null;
// "2026-12-06T09:00" (IST wall time, as an HTML datetime-local field) or a full ISO instant.
export function parseInstant(v: unknown): Date | null {
  if (typeof v !== 'string') return null;
  const s = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? v + ':00' + IST_OFFSET : v;
  const d = new Date(s);
  return Number.isFinite(d.getTime()) && /^\d{4}-\d{2}-\d{2}T/.test(v) ? d : null;
}
export function validParameters<K extends PolicyKind>(kind: K, raw: Record<string, unknown>): PolicyParams[K] | null {
  if (kind === 'refund') {
    const cut = raw.requestCutoffMinutesBeforeStart;
    const cutoff = cut === null || cut === undefined || cut === '' ? null : typeof cut === 'number' || (typeof cut === 'string' && /^-?\d{1,6}$/.test(cut)) ? Number(cut) : NaN;
    const allow = bool(raw.allowDuringSuspension);
    if ((cutoff !== null && (!Number.isInteger(cutoff) || cutoff < policyBounds.refund.cutoffMin || cutoff > policyBounds.refund.cutoffMax)) || allow === null) return null;
    return { requestCutoffMinutesBeforeStart: cutoff, allowDuringSuspension: allow } as PolicyParams[K];
  }
  if (kind === 'counter_till') {
    const int = (v: unknown) => typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,8}$/.test(v.trim()) ? Number(v.trim()) : NaN;
    const float = int(raw.maxFloatMinor), tolerance = int(raw.varianceToleranceMinor), blind = bool(raw.blindCount), requireTill = bool(raw.requireOpenTillForCash);
    if (!Number.isInteger(float) || float < 0 || float > policyBounds.counter_till.floatMax || !Number.isInteger(tolerance) || tolerance < 0
      || tolerance > policyBounds.counter_till.toleranceMax || blind === null || requireTill === null) return null;
    return { maxFloatMinor: float, varianceToleranceMinor: tolerance, blindCount: blind, requireOpenTillForCash: requireTill } as PolicyParams[K];
  }
  const expiry = typeof raw.expiryMinutes === 'number' ? raw.expiryMinutes : typeof raw.expiryMinutes === 'string' && /^\d{1,4}$/.test(raw.expiryMinutes) ? Number(raw.expiryMinutes) : NaN;
  const day = bool(raw.bookedDayOnly);
  if (!Number.isInteger(expiry) || expiry < policyBounds.gate_exception.expiryMin || expiry > policyBounds.gate_exception.expiryMax || day === null) return null;
  return { expiryMinutes: expiry, bookedDayOnly: day } as PolicyParams[K];
}

type Actor = Awaited<ReturnType<ReturnType<typeof makeAccess>['activeActor']>>;
type Operation = { actor: Actor; at: Date; action: string; correlation: string };

export function makePolicies(store: PolicyStore, access: Pick<ReturnType<typeof makeAccess>, 'activeActor'>,
  options: { clock?: () => Date; production?: boolean; registry?: { temple(id: string): Promise<{ jurisdiction?: string } | null> } } = {}) {
  const clock = options.clock ?? (() => new Date());
  const workflowReview=counterReview('policies',store,access,clock);
  const production = options.production === true;
  const operation = async (session: string, action: string): Promise<Operation> => ({ actor: await access.activeActor(session), at: clock(), action, correlation: randomUUID() });
  const own = (op: Operation) => op.actor.assignment ? { id: op.actor.assignment.institution, jurisdiction: op.actor.assignment.jurisdiction } : undefined;
  const event = (op: Operation, outcome: EvidenceInput['outcome'], record?: string, detail?: EvidenceInput['detail']): EvidenceInput =>
    tenantEvent(op.actor, { action: op.action, outcome, record, correlation: op.correlation, at: op.at, policyVersion: accessPolicyVersion, detail }, own(op));
  async function refuse(op: Operation, reason: string, status: number, record?: string, detail: EvidenceInput['detail'] = {}): Promise<never> {
    await store.record({ ...event(op, 'denied', record, detail), reason });
    throw new AccessError(status, status === 403 ? 'permission_denied' : reason);
  }
  const here = (op: Operation, permission: string, extra: Record<string, unknown> = {}) => {
    const { assignment, personId } = op.actor;
    return assignment ? roleDecision(assignment, permission, { institution: assignment.institution, jurisdiction: assignment.jurisdiction, ...extra }, personId, op.at) : null;
  };
  const effectiveOf = (v: PolicyVersion) => v.effectiveFrom ?? v.requestedEffectiveFrom;

  // The version in effect for a temple at an instant. Null only in production when nothing signed off is in effect.
  async function resolve<K extends PolicyKind>(institution: string, kind: K, at: Date): Promise<{ parameters: PolicyParams[K]; applied: AppliedPolicy } | null> {
    const iso = at.toISOString();
    const eligible = (await store.versions(institution, kind)).filter(v => v.status === 'approved' && effectiveOf(v) <= iso && (!production || v.productionSignOff))
      .sort((a, b) => effectiveOf(b).localeCompare(effectiveOf(a)) || b.version - a.version);
    const v = eligible[0] as PolicyVersion<K> | undefined;
    if (v) return { parameters: v.parameters, applied: { kind, version: v.version, label: `Temple version ${v.version}`, source: 'temple_version', id: v.id } };
    if (production) return null;
    return { parameters: pilotDefaults[kind].parameters as PolicyParams[K], applied: { kind, version: 0, label: pilotDefaults[kind].label, source: 'pilot_default' } };
  }
  // A recorded decision's own version (in-flight requests keep it).
  async function recorded<K extends PolicyKind>(institution: string, kind: K, applied: AppliedPolicy | undefined): Promise<PolicyParams[K] | null> {
    if (!applied || applied.source === 'pilot_default') return applied ? pilotDefaults[kind].parameters as PolicyParams[K] : null;
    const v = (await store.versions(institution, kind)).find(x => x.id === applied.id);
    return (v?.parameters as PolicyParams[K]) ?? null;
  }

  return {
    workflowReview,
    resolve, recorded, production,
    async view(session: string) {
      const op = await operation(session, 'policy.read');
      const { assignment } = op.actor;
      const perms = assignment ? grantedPermissions(assignment) : [];
      const readers = ['policy.propose', 'policy.approve', 'refund.approve', 'refund.request', 'admission.exception.approve', 'temple.operations.read', 'finance.reconcile'];
      if (!assignment || !readers.some(p => perms.includes(p))) return refuse(op, assignment ? 'permission_denied' : 'assignment_required', 403);
      const versions = (await store.versions(assignment.institution)).sort((a, b) => a.kind.localeCompare(b.kind) || b.version - a.version);
      const current = { refund: await resolve(assignment.institution, 'refund', op.at), gate_exception: await resolve(assignment.institution, 'gate_exception', op.at),
        counter_till: await resolve(assignment.institution, 'counter_till', op.at) };
      return { institution: assignment.institution, now: op.at.toISOString(), production, versions, current, personId: op.actor.personId,
        canPropose: !!here(op, 'policy.propose'), canApprove: perms.includes('policy.approve') };
    },
    async propose(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'policy.propose');
      const { assignment } = op.actor;
      if (!assignment || !here(op, 'policy.propose')) return refuse(op, assignment ? 'permission_denied' : 'assignment_required', 403);
      const kind = body.kind === 'refund' || body.kind === 'gate_exception' || body.kind === 'counter_till' ? body.kind : null;
      const key = typeof body.key === 'string' && keyPattern.test(body.key) ? body.key : null;
      const reason = text(body.reason, 5, 300);
      const from = parseInstant(body.effectiveFrom);
      if (!kind || !key) return refuse(op, 'invalid_policy', 400);
      const parameters = validParameters(kind, (body.parameters && typeof body.parameters === 'object' ? body.parameters : {}) as Record<string, unknown>);
      if (!parameters) return refuse(op, 'invalid_policy_parameters', 400, undefined, { kind });
      if (!reason) return refuse(op, 'reason_required', 400, undefined, { kind });
      // Not retroactive: the requested start may not be in the past (a minute of tolerance for form latency).
      if (!from || from.getTime() < op.at.getTime() - 60_000) return refuse(op, 'invalid_effective_from', 400, undefined, { kind });
      const proposal:Parameters<PolicyStore['insert']>[0]={ id: randomUUID(), key: op.actor.personId + ':' + key, institution: assignment.institution,
        jurisdiction: (await options.registry?.temple(assignment.institution))?.jurisdiction ?? assignment.jurisdiction, kind, parameters,
        requestedEffectiveFrom: from.toISOString(), reason, status: 'proposed', proposedBy: op.actor.personId, proposedAt: op.at.toISOString() };
      await workflowReview.prepare(proposal);
      const { version: saved, created } = await store.insert(proposal);
      if (!created) {
        // A retry with the same key: the same proposal is returned once more; a different payload under that key is refused.
        if (saved.kind !== kind || JSON.stringify(saved.parameters) !== JSON.stringify(parameters) || saved.requestedEffectiveFrom !== from.toISOString()) {
          return refuse(op, 'request_key_reused', 409, saved.id, { kind });
        }
        return { ...saved, replayed: true };
      }
      await store.record(event(op, 'allowed', saved.id, { kind, version: saved.version, parameters: JSON.stringify(parameters), requestedEffectiveFrom: saved.requestedEffectiveFrom, reason }));
      return saved;
    },
    async decide(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'policy.decide');
      const { assignment, personId } = op.actor;
      if (!assignment || !grantedPermissions(assignment).includes('policy.approve')) return refuse(op, assignment ? 'permission_denied' : 'assignment_required', 403);
      const id = typeof body.policy === 'string' ? body.policy.slice(0, 64) : '';
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : '';
      if (!decision) return refuse(op, 'invalid_decision', 400, id || undefined);
      if (decision === 'reject' && note.length < 5) return refuse(op, 'reason_required', 400, id || undefined);
      const v = (await store.versions(assignment.institution)).find(x => x.id === id);
      if (!v) return refuse(op, 'not_found', 404, undefined, { requested: id });     // another temple's version answers like a missing one
      const authority = roleDecision(assignment, 'policy.approve', { institution: v.institution, jurisdiction: v.jurisdiction, initiatorPersonId: v.proposedBy, amountMinor: 0 }, personId, op.at);
      if (!authority) return refuse(op, v.proposedBy === personId ? 'self_approval_refused' : 'permission_denied', 403, v.id, { kind: v.kind, version: v.version });
      workflowReview.guard(v,personId);
      if (v.status !== 'proposed') return refuse(op, 'policy_already_decided', 409, v.id, { status: v.status });
      const at = op.at.toISOString();
      const effectiveFrom = decision === 'approve' ? (v.requestedEffectiveFrom > at ? v.requestedEffectiveFrom : at) : undefined;
      const decided = await store.decide(v.id, { status: decision === 'approve' ? 'approved' : 'rejected', decidedBy: personId, decidedAt: at, note,
        authorityReference: authority.authorityReference ?? '', ...(effectiveFrom ? { effectiveFrom } : {}) });
      if (!decided) return refuse(op, 'policy_already_decided', 409, v.id);
      const before = await resolve(v.institution, v.kind, new Date(Date.parse(effectiveFrom ?? at) - 1));
      await store.record(event(op, 'allowed', v.id, { kind: v.kind, version: v.version, decision, note, effectiveFrom: effectiveFrom ?? '', authorityReference: authority.authorityReference ?? '',
        parameters: JSON.stringify(v.parameters), replaces: before ? `${before.applied.source}:${before.applied.version}` : 'none', proposedBy: v.proposedBy }));
      return decided;
    },
  };
}
