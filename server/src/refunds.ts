import { counterWait, counterReview, type Stamp, type ReviewStore } from './workflow-verification.ts';
// Refunds and settlement reconciliation (docs/modules/refunds.md). Synthetic payments only. Authority rules are illustrative.
//
// A refund is requested with a reason for a whole paid order (a booking) or a captured-but-unfulfilled payment, and decided by an
// independent authorized approver of the same temple (refund.approve is an authority action: never the requester). Approval, in one
// transaction, revokes the receipt and every ticket of the booking (none may have been admitted: whichever of admission and approval
// commits first wins), returns the places to the slot and moves the refund to processing. Processing asks the refund provider with the
// refund ID as idempotency key; completion is a conditional state change that writes the payout to the settlement ledger once, so
// retries and concurrent requests never pay out or record twice. Every refused action is evidenced.
// Policy defaults (flagged, not settled by the blueprint): full refunds only; no refund once any ticket of the order was admitted; no
// refund window; places return to sale; a refund counts on the IST day it is paid out, against the original counter, cashier and shift.
import { moduleFor } from './module-approvers.ts';
import { randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import type { makeAccess } from './access.ts';
import type { Order, PaymentEvent, Receipt } from './bookings.ts';
import type { EvidenceInput } from './evidence.ts';
import type { Ticket } from './printing.ts';
import type { AppliedPolicy, makePolicies } from './policy.ts';
import { startInstant } from './slots.ts';
import { tenantEvent } from './registry.ts';
import type { RefundProvider } from './refund-provider.ts';
import { grantedPermissions, policyVersion, roleDecision } from './roles.ts';
import { istDay } from './settlement.ts';
import type { LedgerEntry } from './settlement.ts';

export type RefundStatus = 'pending' | 'processing' | 'refunded' | 'failed' | 'rejected';
export type RefundAttempt = { n: number; at: string; by: string; outcome: 'sent' | 'refunded' | 'declined' | 'no_response'; error?: string; providerRef?: string };
export type Refund = {
  workflowCheck?:Stamp;
  id: string; institution: string; jurisdiction?: string; orderId: string; kind: 'booking' | 'unfulfilled'; amountMinor: number; currency: 'INR';
  receiptId?: string; receiptNumber?: string; slotId?: string; quantity?: number; reason: string; requestedBy: string; requestedAt: string; status: RefundStatus;
  open?: true; decidedBy?: string; decidedAt?: string; note?: string; authorityReference?: string; attempts: RefundAttempt[]; providerRef?: string; refundedAt?: string;
  counter: string; cashier: string; shift: string; service: string;
  // The refund policy version the request was made under (src/policy.ts); a later decision keeps it.
  policy?: AppliedPolicy;
};
type GateTicket = Ticket & { admittedAt?: string; status?: 'refunded' };

export interface RefundTx {
  now(): Date;
  order(id: string): Promise<Order | null>;
  refund(id: string): Promise<Refund | null>;
  insertRefund(refund: Refund): Promise<'saved' | 'open_exists'>;   // at most one open refund per order
  setRefund(id: string, from: RefundStatus[], patch: Partial<Refund>, attempt?: RefundAttempt, close?: boolean): Promise<boolean>;
  tickets(receiptId: string): Promise<GateTicket[]>;
  revokeTickets(receiptId: string, at: string): Promise<number>;   // not admitted, not refunded -> refunded; returns how many changed
  revokeReceipt(receiptId: string, at: string): Promise<boolean>;   // not refunded -> refunded
  releaseCapacity(slotId: string, quantity: number): Promise<boolean>;   // booked >= quantity -> booked -= quantity
  setOrder(id: string, from: Order['status'][], patch: Partial<Order>): Promise<boolean>;
  insertLedger(entry: LedgerEntry): Promise<void>;
  append(event: EvidenceInput): Promise<void>;
}
export interface RefundStore extends ReviewStore {
  transact<T>(run: (tx: RefundTx) => Promise<T>): Promise<T>;
  order(id: string): Promise<Order | null>;
  receipt(id: string): Promise<Receipt | null>;
  refund(id: string): Promise<Refund | null>;
  refunds(filter: { institution?: string; orderId?: string }): Promise<Refund[]>;
  ledger(institution: string, fromDay: string, toDay: string): Promise<LedgerEntry[]>;
  capturedEvents(institution: string): Promise<PaymentEvent[]>;
  unfulfilledOrders(institution: string): Promise<Order[]>;
  record(event: EvidenceInput): Promise<void>;
}

const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const text = (value: unknown, min: number, max: number) => typeof value === 'string' && value.trim().length >= min && value.trim().length <= max ? value.trim() : null;
type Actor = Awaited<ReturnType<ReturnType<typeof makeAccess>['activeActor']>>;
type Operation = { actor: Actor; at: Date; action: string; correlation: string };
export class RefundRefusal extends Error {
  reason: string; status: number; detail: EvidenceInput['detail'];
  constructor(reason: string, status: number, detail: EvidenceInput['detail'] = {}) { super(reason); this.reason = reason; this.status = status; this.detail = detail; }
}
class Retry extends Error {}
// Reasons returned as-is (none reveals another temple); other 403s are reported as permission_denied.
const explicit = new Set(['self_approval_refused']);

export function makeRefunds(store: RefundStore, access: Pick<ReturnType<typeof makeAccess>, 'activeActor'>, provider: RefundProvider, options: { policies?: Pick<ReturnType<typeof makePolicies>, 'resolve' | 'recorded'>; registry?: { temple(id: string): Promise<{ ticketing: { state: string } } | null> }; clock?: () => Date } = {}) {
  const clock = options.clock ?? (() => new Date());
  // Two levels for every refund at an EO-final temple (Shashi, 2026-12-14): a finance check by someone other than the requester,
  // then the Executive Officer's final decision. No refund is sent before the final approval.
  const workflowReview=counterReview('refunds',store,access,clock,{mandatory:true});
  async function operation(session: string, action: string): Promise<Operation> {
    return { actor: await access.activeActor(session), at: clock(), action, correlation: randomUUID() };
  }
  const event = (op: Operation, outcome: EvidenceInput['outcome'], place?: { id?: string; jurisdiction?: string }, record?: string, detail?: EvidenceInput['detail']): EvidenceInput =>
    tenantEvent(op.actor, { action: op.action, outcome, record, correlation: op.correlation, at: op.at, policyVersion, detail }, place);
  async function refuse(op: Operation, reason: string, status: number, place?: { id?: string; jurisdiction?: string }, record?: string, detail?: EvidenceInput['detail']): Promise<never> {
    await store.record({ ...event(op, 'denied', place, record, { assignmentInstitution: op.actor.assignment?.institution, ...detail }), reason });
    throw new AccessError(status, status === 403 && !explicit.has(reason) ? 'permission_denied' : reason);
  }
  const scope = (op: Operation, permission: string, record: { institution: string; jurisdiction?: string }, extra: Record<string, unknown> = {}) => {
    const { assignment, personId } = op.actor;
    return assignment ? roleDecision(assignment, permission, { institution: record.institution, jurisdiction: record.jurisdiction,
      ...(assignment.station ? { station: assignment.station } : {}), module: moduleFor(op.action, assignment), ...extra }, personId, op.at) : null;
  };
  async function own<T extends { institution: string; jurisdiction?: string }>(op: Operation, permission: string, record: T | null, ref?: string, extra: Record<string, unknown> = {}) {
    if (record && scope(op, permission, record, extra)) return record;
    const { assignment } = op.actor;
    const reason = !assignment ? 'assignment_required' : !grantedPermissions(assignment).includes(permission) ? 'permission_denied' : record ? 'temple_scope_mismatch' : 'permission_denied';
    return refuse(op, reason, 403, record ? { id: record.institution, jurisdiction: record.jurisdiction } : undefined, record ? ref : undefined);
  }
  // Approval-type checks: an authority instrument covering the amount, and never the requester.
  async function approver(op: Operation, refund: Refund | null, ref?: string) {
    const personId = op.actor.personId;
    if (refund && refund.requestedBy === personId && scope(op, 'refund.approve', refund, { initiatorPersonId: refund.requestedBy + ':other', amountMinor: refund.amountMinor })) {
      return refuse(op, 'self_approval_refused', 403, { id: refund.institution, jurisdiction: refund.jurisdiction }, refund.id, { amountMinor: refund.amountMinor });
    }
    const decision = refund ? scope(op, 'refund.approve', refund, { initiatorPersonId: refund.requestedBy, amountMinor: refund.amountMinor }) : null;
    if (!refund || !decision) {
      const { assignment } = op.actor;
      const reason = !assignment ? 'assignment_required' : !grantedPermissions(assignment).includes('refund.approve') ? 'permission_denied' : refund ? 'temple_scope_mismatch' : 'permission_denied';
      return refuse(op, reason, 403, refund ? { id: refund.institution, jurisdiction: refund.jurisdiction } : undefined, refund ? ref : undefined);
    }
    return { refund, authorityReference: decision.authorityReference ?? '' };
  }
  async function guarded<T>(op: Operation, place: { id?: string; jurisdiction?: string }, record: string, run: (tx: RefundTx) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await store.transact(run);
      } catch (error) {
        if (error instanceof Retry && attempt < 3) continue;
        if (error instanceof RefundRefusal) return refuse(op, error.reason, error.status, place, record, error.detail);
        throw error;
      }
    }
  }

  // Asks the provider (idempotent by refund ID) and records the outcome; only one completion writes the payout to the ledger.
  async function process(op: Operation, refund: Refund) {
    const place = { id: refund.institution, jurisdiction: refund.jurisdiction };
    const n = refund.attempts.filter(a => a.outcome === 'sent').length;
    let result: Awaited<ReturnType<RefundProvider['refund']>> | { status: 'no_response'; error: string };
    try { result = await provider.refund({ key: refund.id, orderId: refund.orderId, institution: refund.institution, amountMinor: refund.amountMinor, currency: refund.currency }); }
    catch { result = { status: 'no_response', error: 'provider_no_response' }; }
    return store.transact(async tx => {
      const now = tx.now(), at = now.toISOString();
      if (result.status === 'refunded') {
        if (!await tx.setRefund(refund.id, ['processing'], { status: 'refunded', providerRef: result.providerRef, refundedAt: at }, { n, at, by: op.actor.personId, outcome: 'refunded', providerRef: result.providerRef }, true)) {
          return (await tx.refund(refund.id))!;   // another request completed it: nothing more to record
        }
        await tx.insertLedger({ id: randomUUID(), institution: refund.institution, jurisdiction: refund.jurisdiction, kind: 'refund', amountMinor: refund.amountMinor, currency: 'INR',
          orderId: refund.orderId, refundId: refund.id, ...(refund.receiptNumber ? { receiptNumber: refund.receiptNumber } : {}), fulfilment: refund.kind === 'booking' ? 'booked' : 'unfulfilled',
          counter: refund.counter, cashier: refund.cashier, shift: refund.shift, service: refund.service, businessDay: istDay(now), at, source: 'refund:simulator' });
        await tx.setOrder(refund.orderId, ['refunding'], { status: 'refunded', updatedAt: at });
        await tx.append({ ...event(op, 'allowed', place, refund.id, { orderId: refund.orderId, amountMinor: refund.amountMinor, attempt: n, kind: refund.kind }), action: 'refund.process' });
      } else {
        const outcome = result.status === 'declined' ? 'declined' as const : 'no_response' as const;
        if (!await tx.setRefund(refund.id, ['processing'], { status: 'failed' }, { n, at, by: op.actor.personId, outcome, error: result.error })) return (await tx.refund(refund.id))!;
        await tx.append({ ...event(op, 'denied', place, refund.id, { orderId: refund.orderId, amountMinor: refund.amountMinor, attempt: n }), action: 'refund.process', reason: result.error });
      }
      return (await tx.refund(refund.id))!;
    });
  }

  return {
    workflowReview,
    // ---- Request: a reason, own temple, a paid order or a captured-but-unfulfilled payment, nothing admitted, no open refund. ----
    async request(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'refund.request');
      const orderId = typeof body.order === 'string' && idPattern.test(body.order) ? body.order : undefined;
      const order = await own(op, 'refund.request', orderId ? await store.order(orderId) : null, orderId);
      const place = { id: order.institution, jurisdiction: order.jurisdiction };
      const reason = text(body.reason, 5, 300);
      if (!reason) return refuse(op, 'reason_required', 400, place, order.id);
      const receipt = order.receiptId ? await store.receipt(order.receiptId) : null;
      // The refund policy in effect now (versioned, effective-dated; pilot default when the temple has none). Fails closed in production
      // when no signed-off version is in effect.
      const policy = options.policies ? await options.policies.resolve(order.institution, 'refund', op.at) : null;
      if (options.policies && !policy) return refuse(op, 'policy_not_signed_off', 409, place, order.id, { kind: 'refund' });
      const policyDetail = policy ? { policyKind: 'refund', policyVersion: policy.applied.version, policySource: policy.applied.source } : {};
      if (policy && !policy.parameters.allowDuringSuspension && (await options.registry?.temple(order.institution))?.ticketing.state === 'suspended') {
        return refuse(op, 'refunds_suspended_by_policy', 409, place, order.id, policyDetail);
      }
      if (policy && receipt && policy.parameters.requestCutoffMinutesBeforeStart !== null) {
        const closesAt = startInstant(receipt.slot.date, receipt.slot.start).getTime() - policy.parameters.requestCutoffMinutesBeforeStart * 60_000;
        if (op.at.getTime() >= closesAt) return refuse(op, 'refund_window_closed', 409, place, order.id, { ...policyDetail, closesAt: new Date(closesAt).toISOString() });
      }
      return guarded(op, place, order.id, async tx => {
        const at = tx.now().toISOString();
        const current = (await tx.order(order.id))!;
        if (current.status !== 'paid' && current.status !== 'captured_unfulfilled') throw new RefundRefusal(current.status === 'refunding' || current.status === 'refunded' ? 'refund_exists' : 'order_not_refundable', 409, { status: current.status });
        const kind = current.status === 'paid' ? 'booking' as const : 'unfulfilled' as const;
        if (kind === 'booking' && (await tx.tickets(receipt!.id)).some(t => t.admittedAt)) throw new RefundRefusal('ticket_already_admitted', 409, { policy: 'no_refund_after_admission' });
        const refund: Refund = { id: randomUUID(), institution: order.institution, jurisdiction: order.jurisdiction, orderId: order.id, kind, amountMinor: current.amountMinor, currency: 'INR',
          ...(kind === 'booking' ? { receiptId: receipt!.id, receiptNumber: receipt!.number, slotId: current.slotId, quantity: receipt!.quantity } : {}),
          reason, requestedBy: op.actor.personId, requestedAt: at, status: 'pending', open: true, attempts: [],
          counter: current.counter ?? 'unassigned', cashier: current.createdBy, shift: current.shift ?? 'unassigned', service: current.service ?? '', ...(policy ? { policy: policy.applied } : {}) };
        await workflowReview.prepare(refund);
        if (await tx.insertRefund(refund) === 'open_exists') throw new RefundRefusal('refund_exists', 409);
        await tx.append(event(op, 'allowed', place, refund.id, { orderId: order.id, kind, amountMinor: refund.amountMinor, reason, ...policyDetail }));
        return refund;
      });
    },

    // ---- Temple-initiated request (calendar and ritual fulfilment, module 11): when the ritual lead cancels a ritual, every paid booking of
    // its booking slot gets a full refund request here, on the lead's behalf. No refund window applies (the temple cancelled, CR-8); the
    // decision stays with an independent refund approver (never the lead) and the payout with the provider, exactly as for any request.
    // Idempotent: an order already refunding or refunded, or with an open refund, returns that refund. Synthetic payments only. ----
    async requestForTempleCancellation(input: { orderId: string; institution: string; reason: string; requestedBy: string; requestedRole: string; assignmentId?: string; synthetic?: boolean; source: string;
      // Pre-GCP batch 6: the cancelling workflow (default the ritual calendar; 'devotee.closure' for an emergency closure, DS-4).
      origin?: 'ritual.cancellation' | 'devotee.closure' }):
      Promise<{ refundId: string; created: boolean } | { error: string }> {
      const actor = { personId: input.requestedBy, assignment: { id: input.assignmentId ?? input.requestedRole + '@' + input.institution, role: input.requestedRole, institution: input.institution },
        ...(input.synthetic ? { synthetic: true } : {}) } as unknown as Operation['actor'];
      const op: Operation = { actor, at: clock(), action: 'refund.request', correlation: randomUUID() };
      const order = await store.order(input.orderId);
      if (!order || order.institution !== input.institution) return { error: 'order_not_found' };
      const place = { id: order.institution, jurisdiction: order.jurisdiction };
      const existing = (await store.refunds({ orderId: order.id })).find(r => r.open || r.status === 'processing' || r.status === 'refunded');
      if (existing) return { refundId: existing.id, created: false };
      const receipt = order.receiptId ? await store.receipt(order.receiptId) : null;
      const policy = options.policies ? await options.policies.resolve(order.institution, 'refund', op.at) : null;
      if (options.policies && !policy) {
        await store.record({ ...event(op, 'denied', place, order.id, { kind: 'refund', source: input.origin ?? 'ritual.cancellation', ritual: input.source }), reason: 'policy_not_signed_off' });
        return { error: 'policy_not_signed_off' };
      }
      try {
        const refund = await store.transact(async tx => {
          const at = tx.now().toISOString();
          const current = (await tx.order(order.id))!;
          if (current.status === 'refunding' || current.status === 'refunded') return { id: current.refundId ?? '', created: false };
          if (current.status !== 'paid' || !receipt) throw new RefundRefusal('order_not_refundable', 409, { status: current.status });
          if ((await tx.tickets(receipt.id)).some(t => t.admittedAt)) throw new RefundRefusal('ticket_already_admitted', 409, { policy: 'no_refund_after_admission' });
          const r: Refund = { id: randomUUID(), institution: order.institution, jurisdiction: order.jurisdiction, orderId: order.id, kind: 'booking', amountMinor: current.amountMinor, currency: 'INR',
            receiptId: receipt.id, receiptNumber: receipt.number, slotId: current.slotId, quantity: receipt.quantity, reason: input.reason.slice(0, 300), requestedBy: input.requestedBy, requestedAt: at,
            status: 'pending', open: true, attempts: [], counter: current.counter ?? 'unassigned', cashier: current.createdBy, shift: current.shift ?? 'unassigned', service: current.service ?? '',
            ...(policy ? { policy: policy.applied } : {}) };
          await workflowReview.prepare(r);
          if (await tx.insertRefund(r) === 'open_exists') return { id: (await store.refunds({ orderId: order.id })).find(x => x.open)?.id ?? '', created: false };
          await tx.append(event(op, 'allowed', place, r.id, { orderId: order.id, kind: 'booking', amountMinor: r.amountMinor, reason: r.reason, source: input.origin ?? 'ritual.cancellation', ritual: input.source,
            ...(policy ? { policyKind: 'refund', policyVersion: policy.applied.version, policySource: policy.applied.source } : {}), refundWindow: 'not_applied_temple_cancellation' }));
          return { id: r.id, created: true };
        });
        return { refundId: refund.id, created: refund.created };
      } catch (error) {
        if (error instanceof RefundRefusal) {
          await store.record({ ...event(op, 'denied', place, order.id, { source: input.origin ?? 'ritual.cancellation', ritual: input.source, ...error.detail }), reason: error.reason });
          return { error: error.reason };
        }
        throw error;
      }
    },

    // ---- Decide: independent approver of the same temple. Approve revokes tickets atomically, then processes; reject needs a reason. ----
    async decide(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'refund.decide');
      const refundId = typeof body.refund === 'string' && idPattern.test(body.refund) ? body.refund : undefined;
      const { refund, authorityReference } = await approver(op, refundId ? await store.refund(refundId) : null, refundId);
      const place = { id: refund.institution, jurisdiction: refund.jurisdiction };
      workflowReview.guard(refund,op.actor.personId);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      if (!decision) return refuse(op, 'invalid_decision', 400, place, refund.id);
      const note = text(body.note, decision === 'reject' ? 5 : 0, 300) ?? (decision === 'approve' && (body.note === undefined || body.note === '') ? '' : null);
      if (note === null) return refuse(op, 'reason_required', 400, place, refund.id, { decision });
      // An approval keeps the policy version the request was made under (an in-flight request is not re-judged by a newer version).
      if (decision === 'approve' && options.policies && refund.policy) {
        const params = await options.policies.recorded(refund.institution, 'refund', refund.policy);
        if (params && !params.allowDuringSuspension && (await options.registry?.temple(refund.institution))?.ticketing.state === 'suspended') {
          return refuse(op, 'refunds_suspended_by_policy', 409, place, refund.id, { policyKind: 'refund', policyVersion: refund.policy.version });
        }
      }
      const decided = await guarded(op, place, refund.id, async tx => {
        const at = tx.now().toISOString();
        const current = await tx.refund(refund.id);
        if (!current || current.status !== 'pending') throw new RefundRefusal('refund_not_pending', 409, { status: current?.status ?? '' });
        if (decision === 'reject') {
          await tx.setRefund(refund.id, ['pending'], { status: 'rejected', decidedBy: op.actor.personId, decidedAt: at, note, authorityReference }, undefined, true);
          await tx.append({ ...event(op, 'allowed', place, refund.id, { decision, note, orderId: refund.orderId, amountMinor: refund.amountMinor, authorityReference }), action: 'refund.reject' });
          return { ...current, status: 'rejected' as const, decidedBy: op.actor.personId, decidedAt: at, note };
        }
        if (refund.kind === 'booking') {
          // Whichever commits first wins: an admission makes this fail (and abort); this makes a later admission refuse the ticket.
          const tickets = await tx.tickets(refund.receiptId!);
          if (tickets.some(t => t.admittedAt)) throw new RefundRefusal('ticket_already_admitted', 409, { policy: 'no_refund_after_admission' });
          const revoked = await tx.revokeTickets(refund.receiptId!, at);
          if (revoked !== tickets.filter(t => t.status !== 'refunded').length) throw new Retry();
          if (!await tx.revokeReceipt(refund.receiptId!, at)) throw new RefundRefusal('refund_exists', 409);
          if (!await tx.releaseCapacity(refund.slotId!, refund.quantity!)) throw new Error('slot_booked_invariant');
          if (!await tx.setOrder(refund.orderId, ['paid'], { status: 'refunding', updatedAt: at, refundId: refund.id })) throw new RefundRefusal('order_not_refundable', 409);
        } else if (!await tx.setOrder(refund.orderId, ['captured_unfulfilled'], { status: 'refunding', updatedAt: at, refundId: refund.id })) {
          throw new RefundRefusal('order_not_refundable', 409);
        }
        if (!await tx.setRefund(refund.id, ['pending'], { status: 'processing', decidedBy: op.actor.personId, decidedAt: at, note, authorityReference },
          { n: 1, at, by: op.actor.personId, outcome: 'sent' })) throw new RefundRefusal('refund_not_pending', 409);
        await tx.append({ ...event(op, 'allowed', place, refund.id, { decision, orderId: refund.orderId, kind: refund.kind, amountMinor: refund.amountMinor, reason: refund.reason,
          requestedBy: refund.requestedBy, note, authorityReference, ticketsRevoked: refund.kind === 'booking' ? (await tx.tickets(refund.receiptId!)).length : 0 }), action: 'refund.approve' });
        return (await tx.refund(refund.id))!;
      });
      return decision === 'approve' ? process(op, decided) : decided;
    },

    // ---- Retry processing of an approved refund that failed or is still processing (the provider deduplicates by refund ID). ----
    async retry(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'refund.process');
      const refundId = typeof body.refund === 'string' && idPattern.test(body.refund) ? body.refund : undefined;
      const { refund } = await approver(op, refundId ? await store.refund(refundId) : null, refundId);
      const place = { id: refund.institution, jurisdiction: refund.jurisdiction };
      if (refund.status !== 'failed' && refund.status !== 'processing') return refuse(op, refund.status === 'refunded' ? 'refund_already_completed' : 'refund_not_approved', 409, place, refund.id, { status: refund.status });
      const claimed = await guarded(op, place, refund.id, async tx => {
        const at = tx.now().toISOString();
        const current = (await tx.refund(refund.id))!;
        const n = current.attempts.filter(a => a.outcome === 'sent').length + 1;
        if (!await tx.setRefund(refund.id, ['failed', 'processing'], { status: 'processing' }, { n, at, by: op.actor.personId, outcome: 'sent' })) {
          throw new RefundRefusal(current.status === 'refunded' ? 'refund_already_completed' : 'refund_not_approved', 409);
        }
        return (await tx.refund(refund.id))!;
      });
      return process(op, claimed);
    },

    // ---- Views ----
    async forOrder(session: string, order: Order) {
      const op = await operation(session, 'refund.read');
      if (!scope(op, 'refund.request', order) && !scope(op, 'ticket.lookup', order)) return null;
      return { refunds: await store.refunds({ orderId: order.id }), canRequest: !!scope(op, 'refund.request', order) };
    },
    async queue(session: string) {
      const op = await operation(session, 'refund.queue');
      const assignment = op.actor.assignment;
      const permissions = assignment ? grantedPermissions(assignment) : [];
      // verify.refunds: the first-level checker (finance approver or appointed administrator) sees the queue it checks.
      if (!assignment || !permissions.some(p => p === 'refund.approve' || p === 'refund.request' || p === 'verify.refunds')) return refuse(op, 'permission_denied', 403);
      const list = await store.refunds({ institution: assignment.institution });
      const refunds = list.map(r => ({ ...r, waitingFor:counterWait(r,op.actor.personId,
        !!scope(op,'refund.approve',r,{initiatorPersonId:r.requestedBy,amountMinor:r.amountMinor})) }));
      return { refunds, canApprove: permissions.includes('refund.approve'), personId: op.actor.personId };
    },

    // ---- Settlement reconciliation for the own temple: gross collections, refunds and net by IST day, counter, shift, cashier and service,
    // cross-checked against payment events and completed refunds, with exception reports. ----
    async reconcile(session: string, query: { from?: string | null; to?: string | null }) {
      const op = await operation(session, 'finance.reconcile');
      const assignment = op.actor.assignment;
      const place = assignment ? { institution: assignment.institution, jurisdiction: assignment.jurisdiction } : null;
      if (!place || !scope(op, 'finance.reconcile', place)) return refuse(op, 'permission_denied', 403);
      const today = istDay(op.at);
      const from = query.from && dayPattern.test(query.from) ? query.from : today;
      const to = query.to && dayPattern.test(query.to) && query.to >= from ? query.to : from;
      const [entries, events, refunds, unfulfilled] = await Promise.all([store.ledger(place.institution, from, to), store.capturedEvents(place.institution),
        store.refunds({ institution: place.institution }), store.unfulfilledOrders(place.institution)]);
      const sum = (list: LedgerEntry[], kind: LedgerEntry['kind']) => list.filter(e => e.kind === kind).reduce((s, e) => s + e.amountMinor, 0);
      const group = (key: (e: LedgerEntry) => string) => {
        const map = new Map<string, LedgerEntry[]>();
        for (const e of entries) map.set(key(e), [...(map.get(key(e)) ?? []), e]);
        return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, list]) => ({ key: k, gross: sum(list, 'collection'), refunds: sum(list, 'refund'),
          net: sum(list, 'collection') - sum(list, 'refund'), collections: list.filter(e => e.kind === 'collection').length, payouts: list.filter(e => e.kind === 'refund').length }));
      };
      const inRange = (iso?: string) => !!iso && istDay(new Date(iso)) >= from && istDay(new Date(iso)) <= to;
      const capturedTotal = events.filter(e => inRange(e.receivedAt)).reduce((s, e) => s + (e.amountMinor ?? 0), 0);
      const refundedTotal = refunds.filter(r => r.status === 'refunded' && inRange(r.refundedAt)).reduce((s, r) => s + r.amountMinor, 0);
      const totals = { gross: sum(entries, 'collection'), refunds: sum(entries, 'refund'), net: sum(entries, 'collection') - sum(entries, 'refund') };
      const report = {
        institution: place.institution, from, to, totals,
        byDayCounterShift: group(e => `${e.businessDay}|${e.counter}|${e.shift}`), byCashier: group(e => e.cashier), byService: group(e => e.service),
        checks: { collectionsMatchPayments: capturedTotal === totals.gross, capturedTotal, refundsMatchPayouts: refundedTotal === totals.refunds, refundedTotal },
        exceptions: {
          unfulfilledNotRefunded: unfulfilled.filter(o => o.status === 'captured_unfulfilled' || o.status === 'refunding').map(o => ({ hasRequest: refunds.some(r => r.orderId === o.id && r.open), orderId: o.id, amountMinor: o.amountMinor, reason: o.reason, status: o.status })),
          refundsOpen: refunds.filter(r => r.status === 'pending' || r.status === 'processing' || r.status === 'failed').map(r => ({ id: r.id, status: r.status, amountMinor: r.amountMinor, kind: r.kind })),
          refundsCompleted: refunds.filter(r => r.status === 'refunded' && inRange(r.refundedAt)).map(r => ({ id: r.id, amountMinor: r.amountMinor, kind: r.kind, receiptNumber: r.receiptNumber, reason: r.reason })),
          refundsRejected: refunds.filter(r => r.status === 'rejected' && inRange(r.decidedAt)).map(r => ({ id: r.id, amountMinor: r.amountMinor, reason: r.reason, note: r.note })),
        },
      };
      await store.record(event(op, 'allowed', { id: place.institution, jurisdiction: place.jurisdiction }, place.institution, { from, to, gross: totals.gross, refunds: totals.refunds,
        net: totals.net, balanced: report.checks.collectionsMatchPayments && report.checks.refundsMatchPayouts }));
      return report;
    },
  };
}
