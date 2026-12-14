// Two approvals before any counter, amenity, lease-deposit or hall refund is paid (Shashi, 2026-12-14: every refund needs two
// levels, the final one by the Executive Officer). Applies at every temple with an Executive Officer, whichever template it uses
// (refundsEndWithEo): any refund ends with the EO.
//
//   person who pays (or causes) the refund ─► request recorded, nothing paid
//   finance approver or workflow verifier (verify.refunds, not the requester) ─► step 1: finance check
//   Executive Officer (refund.approve, not the requester or the checker) ─► step 2: approve or reject
//   person who pays ─► pays exactly the approved amount once (the approval is then used)
import { randomUUID } from 'node:crypto';
import type { FundAccess } from './fund-core.ts';
import { Refusal, Retry, hospitalityCore, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityStore, HospitalityTx, RefundApproval } from './hospitality-store.ts';
import type { Workforce } from './assets.ts';
import { refundsEndWithEo, independentCheckers } from './workflow-verification.ts';
import { counterChecks } from './verification-rules.ts';

export type RefundSource = { module: RefundApproval['module']; targetId: string; number: string; institution: string; jurisdiction?: string; amountMinor: number };
export type GateResult = { proceed: true; approval?: RefundApproval } | { proceed: false; approval: RefundApproval };
const open: RefundApproval['status'][] = ['checking', 'awaiting_eo', 'approved'];

export function makeRefundApprovals(store: HospitalityStore, access: FundAccess, options: HospitalityOptions & { workforce?: Workforce }) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, placeOf } = core;
  // At every temple with an Executive Officer (refundsEndWithEo), whichever template it uses. With nobody but the requester or the EO able to give the
  // first-level check, the request passes straight to the EO (same-person rule, src/escalation.ts), recorded on the approval.
  const required = async (institution: string) => !!options.workforce &&
    refundsEndWithEo(await options.workforce(institution) as never, institution);
  const refundRule = counterChecks.find(c => c.kind === 'refunds')!;

  // Inside the paying transaction: pay only against an approved request for the same refund and amount, then mark it used.
  // With none, record a request (by the person paying) and pay nothing.
  async function take(tx: HospitalityTx, by: string, src: RefundSource, twoLevel: boolean): Promise<GateResult> {
    if (!twoLevel) return { proceed: true };
    const mine = (await tx.find('refundApprovals', { institution: src.institution, targetId: src.targetId }))
      .filter(a => a.module === src.module && open.includes(a.status));
    const approved = mine.find(a => a.status === 'approved' && a.amountMinor === src.amountMinor);
    if (approved) {
      const at = tx.now().toISOString();
      if (!await tx.update('refundApprovals', approved.id, { version: approved.version, status: 'approved' }, { status: 'used', usedAt: at, version: approved.version + 1 })) throw new Retry();
      return { proceed: true, approval: { ...approved, status: 'used', usedAt: at } };
    }
    const waiting = mine.find(a => a.status !== 'approved');
    if (waiting) throw new Refusal('refund_awaiting_approval', 409, { step: waiting.status === 'checking' ? 1 : 2 });
    const at = tx.now().toISOString();
    const checked = !options.workforce || (await independentCheckers(refundRule, src.institution, src.jurisdiction, by, options.workforce, tx.now())).length > 0;
    const approval: RefundApproval = { id: randomUUID(), institution: src.institution, ...(src.jurisdiction ? { jurisdiction: src.jurisdiction } : {}), module: src.module,
      targetId: src.targetId, number: src.number, amountMinor: src.amountMinor, requestedBy: by, requestedAt: at,
      ...(checked ? { status: 'checking' as const } : { status: 'awaiting_eo' as const, check: { by: 'escalation:no_independent_checker', at } }), version: 1 };
    await tx.insert('refundApprovals', approval);
    return { proceed: false, approval };
  }

  async function load(op: Awaited<ReturnType<typeof operation>>, permission: string, raw: unknown, extra?: (a: RefundApproval) => Record<string, unknown>) {
    const a = typeof raw === 'string' && uuidPattern.test(raw) ? await store.get('refundApprovals', raw) : null;
    await require(op, [permission], a ? placeOf(a) : null, typeof raw === 'string' ? raw.slice(0, 64) : undefined, a && extra ? extra(a) : undefined);
    return a!;
  }

  return {
    required, take,
    async check(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'refund.approval.check');
      const a = await load(op, 'verify.refunds', body.approval);
      const place = placeOf(a);
      if (a.status !== 'checking') return refuse(op, 'refund_not_awaiting_check', 409, place, a.id);
      if (a.requestedBy === op.actor.personId) return refuse(op, 'independent_checker_required', 403, place, a.id);
      return store.transact(async tx => {
        const at = tx.now().toISOString();
        const set = { status: 'awaiting_eo' as const, check: { by: op.actor.personId, at }, version: a.version + 1 };
        if (!await tx.update('refundApprovals', a.id, { version: a.version, status: 'checking' }, set)) throw new Refusal('refund_not_awaiting_check', 409);
        await tx.append(event(op, 'allowed', place, a.id, { module: a.module, number: a.number, amountMinor: a.amountMinor, level: 1 }));
        return { ...a, ...set };
      });
    },
    async decide(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'refund.approval.decide');
      const a = await load(op, 'refund.approve', body.approval, x => ({ initiatorPersonId: x.requestedBy, amountMinor: x.amountMinor }));
      const place = placeOf(a);
      if (a.status === 'checking') return refuse(op, 'workflow_verification_required', 409, place, a.id);
      if (a.status !== 'awaiting_eo') return refuse(op, 'refund_not_pending', 409, place, a.id);
      if (a.requestedBy === op.actor.personId || a.check?.by === op.actor.personId) return refuse(op, 'independent_approver_required', 403, place, a.id);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision as 'approve' | 'reject' : null;
      if (!decision) return refuse(op, 'invalid_decision', 400, place, a.id);
      const reason = text(body.reason, decision === 'reject' ? 5 : 0, 250) ?? (decision === 'approve' ? '' : null);
      if (reason === null) return refuse(op, 'reason_required', 400, place, a.id);
      return store.transact(async tx => {
        const at = tx.now().toISOString();
        const set = { status: decision === 'approve' ? 'approved' as const : 'rejected' as const, decided: { by: op.actor.personId, at, decision, reason }, version: a.version + 1 };
        if (!await tx.update('refundApprovals', a.id, { version: a.version, status: 'awaiting_eo' }, set)) throw new Refusal('refund_not_pending', 409);
        await tx.append(event(op, 'allowed', place, a.id, { module: a.module, number: a.number, amountMinor: a.amountMinor, level: 2, decision }));
        return { ...a, ...set };
      });
    },
    // Open requests of one temple (approved ones wait to be paid).
    async list(institution: string) {
      return (await store.find('refundApprovals', { institution }, 2000)).filter(a => open.includes(a.status)).sort((x, y) => x.requestedAt.localeCompare(y.requestedAt));
    },
  };
}
export type RefundApprovals = ReturnType<typeof makeRefundApprovals>;
export const refundModuleLabel: Record<RefundApproval['module'], string> = {
  accommodation: 'Room cancellation (counter)', prasada: 'Meal coupon cancellation (counter)', amenity: 'Pilgrim vehicle service', estate: 'Lease security deposit', hall: 'Hall hire',
};
