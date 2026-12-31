// Hundi valuables register (gold, silver, jewellery, foreign currency, instruments found in a hundi). Each find becomes a register entry at
// finalization ({code}/VAL-{year}/{seq}) with an append-only custody history. Separation of duties:
//  - custody: an asset custodian other than the person who recorded the find receives it (src/hundi.ts `custody`);
//  - transfer: only the current custodian hands over, to a different named custodian, who must accept it (or decline it) themselves;
//  - valuation: a valuer (policy permission) who is neither the custodian nor the recorder;
//  - physical verification: a verifier who is not the custodian; "missing" raises an alert for the reviewer and Ministry;
//  - disposal (deposit to treasury, transfer to the department, return to owner, sanctioned auction): requested by the custodian, approved
//    by an independent approver (policy permission; never the requester, custodian or recorder).
// Every step is a conditional write on the entry's version, with its evidence. Departmental register rules are pending (FC-8).
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { FundRefusal, Retry, fundCore, text, uuidPattern } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import type { FundAccess, FundOptions, Operation, Place } from './fund-core.ts';
import type { FundPolicy } from './fund-policy.ts';
import type { FundStore, FundTx, Valuable, ValuableEvent } from './funds-store.ts';

const placeOf = (o: { institution: string; jurisdiction?: string }): Place => ({ id: o.institution, jurisdiction: o.jurisdiction });
export const registerViewers = ['asset.read', 'asset.custody.record', 'asset.valuation.record', 'hundi.count.record', 'temple.operations.read', 'finance.reconcile', 'adjustment.approve', 'audit.read'];
const personPattern = /^[A-Za-z0-9][A-Za-z0-9@._:-]{2,79}$/;

// Phase 9 (DD-139): the heritage module registers, per store, whether disposal is permitted for a temple (rule JH-14). Without the module, nothing changes.
export const disposalGates = new WeakMap<object, (institution: string) => Promise<boolean>>();
export function makeFundValuables(store: FundStore, access: FundAccess, options: FundOptions) {
  const core = fundCore(store, access, options);
  const { operation, event, refuse, can, require, policyOrRefuse, guarded, decide, ownTemple, readAs } = core;
  async function load(op: Operation, id: unknown, permissions: string[], extra?: Record<string, unknown>) {
    const v = typeof id === 'string' && uuidPattern.test(id) ? await store.get('valuables', id) : null;
    await require(op, permissions, v ? placeOf(v) : null, v?.id, extra);
    return v!;
  }
  // Conditional write on the entry's version (or its absence for entries recorded before the register existed) with one history event.
  async function step(tx: FundTx, op: Operation, v: Valuable, states: Valuable['status'][], set: Partial<Valuable>, action: ValuableEvent['action'], detail: ValuableEvent['detail'], unset: string[] = []) {
    const fresh = await tx.get('valuables', v.id);
    if (!fresh || !states.includes(fresh.status)) throw new FundRefusal('invalid_valuable_state', 409, { status: fresh?.status ?? 'missing' });
    const at = tx.now().toISOString();
    const history = [...(fresh.history ?? []), { at, by: op.actor.personId, action, detail }];
    if (!await tx.update('valuables', v.id, { version: fresh.version ?? null, status: fresh.status }, { ...set, history, version: (fresh.version ?? 0) + 1 }, unset)) throw new Retry();
    return { ...fresh, ...set, history, version: (fresh.version ?? 0) + 1 };
  }
  const facts = (v: Valuable) => ({ registerNumber: v.registerNumber ?? v.id, openingNumber: v.openingNumber, category: v.category, quantity: v.quantity });
  const dueFor = (v: Valuable, p: FundPolicy, now: Date) => v.status !== 'disposed' && v.status !== 'awaiting_custody'
    && (!v.lastVerifiedAt || now.getTime() - new Date(v.lastVerifiedAt).getTime() > p.valuables.verificationIntervalDays * 86_400_000);

  return {
    core,
    async register(session: string) {
      const op = await operation(session, 'hundi.valuables.read');
      const { temple, place } = await ownTemple(op, registerViewers, true);
      const policy = await policyOrRefuse(op, place);
      const items = (await store.find('valuables', { institution: temple.id }, 5000)).sort((a, b) => (a.registerNumber ?? a.id).localeCompare(b.registerNumber ?? b.id));
      await store.record(event(op, 'allowed', place, temple.id, { items: items.length }));
      const me = op.actor.personId;
      // The same rule as item().can.decideDisposal, for the approval bell.
      const disposalToDecide = (v: Valuable) => v.status === 'disposal_pending' && ![v.pendingDisposal?.requestedBy, v.custodian, v.recordedBy].includes(me)
        && can(op, policy.valuables.dispositionApproverPermission, place, { initiatorPersonId: v.pendingDisposal?.requestedBy ?? v.custodian ?? v.recordedBy, amountMinor: v.valuation?.valueMinor ?? 0 });
      return { temple, policy, items: items.map(v => ({ ...v, verificationDue: dueFor(v, policy, op.at), disposalToDecide: disposalToDecide(v) })), personId: me };
    },
    async item(session: string, id: string) {
      const op = await operation(session, 'hundi.valuable.read');
      const v = await load(op, id, registerViewers, readAs(op));
      const place = placeOf(v);
      const policy = await policyOrRefuse(op, place);
      const me = op.actor.personId;
      const approver = can(op, policy.valuables.dispositionApproverPermission, place, { initiatorPersonId: v.pendingDisposal?.requestedBy ?? v.custodian ?? v.recordedBy, amountMinor: v.valuation?.valueMinor ?? 0 });
      return { valuable: v, policy, personId: me, verificationDue: dueFor(v, policy, op.at), can: {
        receive: v.status === 'awaiting_custody' && can(op, 'asset.custody.record', place) && v.recordedBy !== me,
        transfer: v.status === 'in_custody' && v.custodian === me && can(op, 'asset.custody.record', place),
        accept: v.status === 'transfer_pending' && v.pendingTransfer?.to === me && can(op, 'asset.custody.record', place),
        value: v.status !== 'disposed' && v.custodian !== me && v.recordedBy !== me && can(op, policy.valuables.valuerPermission, place),
        verify: v.status !== 'disposed' && v.status !== 'awaiting_custody' && v.custodian !== me && policy.valuables.verifierPermissions.some(p => can(op, p, place, readAs(op))),
        requestDisposal: v.status === 'in_custody' && v.custodian === me && can(op, 'asset.custody.record', place),
        decideDisposal: v.status === 'disposal_pending' && approver && ![v.pendingDisposal?.requestedBy, v.custodian, v.recordedBy].includes(me),
      } };
    },
    async transfer(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hundi.valuable.transfer');
      const v = await load(op, body.valuable, ['asset.custody.record']);
      const place = placeOf(v);
      if (v.custodian !== op.actor.personId) return refuse(op, 'not_current_custodian', 403, place, v.id, facts(v));
      const to = typeof body.to === 'string' && personPattern.test(body.to.trim()) ? body.to.trim() : null;
      const location = text(body.location, 3, 120), reason = text(body.reason, 10, 300);
      if (!to || !location || !reason) return refuse(op, 'invalid_transfer', 400, place, v.id, facts(v));
      if (to === op.actor.personId) return refuse(op, 'self_transfer_refused', 403, place, v.id, facts(v));
      // The person who recorded the find never holds it (same rule as the first custody).
      if (to === v.recordedBy) return refuse(op, 'self_custody_refused', 403, place, v.id, facts(v));
      // Phase 9 (DD-135): temporary custody. The sender names the day it ends; the original custodian stays on record and the exception shows as overdue after that day.
      const untilRaw = typeof body.until === 'string' ? body.until.trim() : '';
      const until = untilRaw ? untilRaw : undefined;
      const today = new Date(op.at.getTime() + 330 * 60000).toISOString().slice(0, 10);
      if (until !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(until) || until < today || until > new Date(op.at.getTime() + (330 + 90 * 1440) * 60000).toISOString().slice(0, 10))) return refuse(op, 'invalid_temporary_until', 400, place, v.id, facts(v));
      if (v.hold) return refuse(op, 'item_on_hold', 409, place, v.id, { ...facts(v), hold: v.hold.kind });
      return guarded(op, place, v.id, async tx => {
        const at = tx.now().toISOString();
        const next = await step(tx, op, v, ['in_custody'], { status: 'transfer_pending', pendingTransfer: { to, location: location!, requestedBy: op.actor.personId, at, reason: reason!, ...(until ? { until } : {}) } },
          'transfer_requested', { to, location: location!, reason: reason!, ...(until ? { temporaryUntil: until } : {}) });
        await tx.append(event(op, 'allowed', place, v.id, { ...facts(v), to, location: redactText(location!), reason: redactText(reason!, 300) }));
        return next;
      });
    },
    // The receiving custodian accepts (custody moves) or declines (custody stays with the sender).
    async acceptTransfer(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hundi.valuable.transfer.accept');
      const v = await load(op, body.valuable, ['asset.custody.record']);
      const place = placeOf(v);
      if (v.status !== 'transfer_pending' || v.pendingTransfer?.to !== op.actor.personId) return refuse(op, 'not_transfer_recipient', 403, place, v.id, facts(v));
      const decision = body.decision === 'decline' ? 'decline' : 'accept';
      const t = v.pendingTransfer;
      return guarded(op, place, v.id, async tx => {
        const at = tx.now().toISOString();
        const next = decision === 'accept'
          ? await step(tx, op, v, ['transfer_pending'], { status: 'in_custody', custodian: op.actor.personId, custodyAt: at, location: t.location, ...(t.until ? { tempCustody: { from: t.requestedBy, until: t.until, reason: t.reason, at } } : {}) },
            'transferred', { from: t.requestedBy, to: t.to, location: t.location, ...(t.until ? { temporaryUntil: t.until } : {}) }, ['pendingTransfer', ...(!t.until ? ['tempCustody'] : [])])
          : await step(tx, op, v, ['transfer_pending'], { status: 'in_custody' }, 'transfer_cancelled', { from: t.requestedBy, to: t.to, declinedBy: op.actor.personId }, ['pendingTransfer']);
        await tx.append({ ...event(op, 'allowed', place, v.id, { ...facts(v), from: t.requestedBy, decision }), action: 'hundi.valuable.transfer.' + decision });
        return next;
      });
    },
    async value(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hundi.valuable.value');
      const probe = typeof body.valuable === 'string' && uuidPattern.test(body.valuable) ? await store.get('valuables', body.valuable) : null;
      const policy = probe ? await policyOrRefuse(op, placeOf(probe)) : null;
      const v = await load(op, body.valuable, [policy?.valuables.valuerPermission ?? 'asset.valuation.record']);
      const place = placeOf(v);
      if (v.custodian === op.actor.personId || v.recordedBy === op.actor.personId) return refuse(op, 'self_valuation_refused', 403, place, v.id, facts(v));
      const valueMinor = toPaise(body.value), basis = text(body.basis, 5, 200);
      if (valueMinor === null || !basis) return refuse(op, 'invalid_valuation', 400, place, v.id, facts(v));
      // Module 15: a value already on record changes only through the revaluation workflow (history, independent approval of large changes).
      if (v.valuation) return refuse(op, 'revaluation_required', 409, place, v.id, facts(v));
      return guarded(op, place, v.id, async tx => {
        const at = tx.now().toISOString();
        const next = await step(tx, op, v, ['awaiting_custody', 'in_custody', 'transfer_pending', 'disposal_pending'], { valuation: { valueMinor, basis: basis!, by: op.actor.personId, at },
          valuations: [...(v.valuations ?? []), { valueMinor, basis: basis!, by: op.actor.personId, at, kind: 'initial' as const, status: 'applied' as const }] },
          'valued', { valueMinor, basis: basis! });
        await tx.append(event(op, 'allowed', place, v.id, { ...facts(v), valueMinor, basis: redactText(basis!, 200) }));
        return next;
      });
    },
    async verify(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hundi.valuable.verify');
      const probe = typeof body.valuable === 'string' && uuidPattern.test(body.valuable) ? await store.get('valuables', body.valuable) : null;
      const policy = probe ? await policyOrRefuse(op, placeOf(probe)) : null;
      const v = await load(op, body.valuable, policy?.valuables.verifierPermissions ?? ['asset.custody.record'], readAs(op));
      const place = placeOf(v);
      if (v.custodian === op.actor.personId) return refuse(op, 'self_verification_refused', 403, place, v.id, facts(v));
      const outcome = body.outcome === 'present' || body.outcome === 'missing' ? body.outcome : null;
      const note = text(body.note, 5, 300);
      if (!outcome || !note) return refuse(op, 'invalid_verification', 400, place, v.id, facts(v));
      return guarded(op, place, v.id, async tx => {
        const at = tx.now().toISOString();
        const next = await step(tx, op, v, ['in_custody', 'transfer_pending', 'disposal_pending'], { lastVerifiedAt: at }, 'verified', { outcome, note: note! });
        // A missing item is an alert for the temple reviewer, escalated like a variance (src/fund-alerts.ts); it resolves on a later "present".
        const sourceKey = 'valuable:' + v.id;
        const [open] = await tx.find('alerts', { institution: v.institution, sourceKey, open: true });
        // Escalated at once when the recorded valuation reaches the policy's Ministry threshold.
        const level = (v.valuation?.valueMinor ?? 0) >= policy!.escalation.ministryAmountMinor ? 'ministry' as const : 'temple' as const;
        if (outcome === 'missing' && !open) {
          await tx.insert('alerts', { id: randomUUID(), institution: v.institution, jurisdiction: v.jurisdiction, sourceKey, source: { kind: 'valuable_missing', id: v.id, ref: v.registerNumber ?? v.id },
            ...(v.valuation ? { amountMinor: v.valuation.valueMinor } : {}), level, status: 'open', open: true, raisedAt: at, ...(level === 'ministry' ? { escalatedAt: at } : {}), ...(v.synthetic ? { synthetic: true } : {}) });
        }
        if (outcome === 'present' && open) await tx.update('alerts', open.id, { open: true }, { status: 'resolved', resolvedAt: at }, ['open']);
        await tx.append(event(op, 'allowed', place, v.id, { ...facts(v), outcome, custodian: v.custodian ?? '', note: redactText(note!, 300) }));
        return next;
      });
    },
    async requestDisposal(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hundi.valuable.disposal.request');
      const v = await load(op, body.valuable, ['asset.custody.record']);
      const place = placeOf(v);
      const policy = await policyOrRefuse(op, place);
      if (v.custodian !== op.actor.personId) return refuse(op, 'not_current_custodian', 403, place, v.id, facts(v));
      const gate = disposalGates.get(store);
      if (gate && !await gate(v.institution)) return refuse(op, 'disposal_not_authorised', 409, place, v.id, facts(v));
      const method = typeof body.method === 'string' && policy.valuables.dispositionMethods.includes(body.method) ? body.method : null;
      const reason = text(body.reason, 10, 300);
      if (!method || !reason) return refuse(op, 'invalid_disposal', 400, place, v.id, facts(v));
      return guarded(op, place, v.id, async tx => {
        const at = tx.now().toISOString();
        const next = await step(tx, op, v, ['in_custody'], { status: 'disposal_pending', pendingDisposal: { method: method!, requestedBy: op.actor.personId, at, reason: reason! } },
          'disposal_requested', { method: method!, reason: reason! });
        await tx.append(event(op, 'allowed', place, v.id, { ...facts(v), method: method!, reason: redactText(reason!, 300) }));
        return next;
      });
    },
    async decideDisposal(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hundi.valuable.disposal.decide');
      const probe = typeof body.valuable === 'string' && uuidPattern.test(body.valuable) ? await store.get('valuables', body.valuable) : null;
      const place = probe ? placeOf(probe) : null;
      const policy = place ? await policyOrRefuse(op, place) : null;
      const permission = policy?.valuables.dispositionApproverPermission ?? 'adjustment.approve';
      const extra = { initiatorPersonId: probe?.pendingDisposal?.requestedBy ?? probe?.custodian, amountMinor: probe?.valuation?.valueMinor ?? 0 };
      const involved = probe ? [probe.pendingDisposal?.requestedBy, probe.custodian, probe.recordedBy] : [];
      if (probe && involved.includes(op.actor.personId) && can(op, permission, place!, { ...extra, initiatorPersonId: op.actor.personId + ':other' })) return refuse(op, 'self_review_refused', 403, place!, probe.id);
      const v = await load(op, body.valuable, [permission], extra);
      const authority = decide(op, permission, place!, extra);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const reason = text(body.reason, 5, 300);
      if (!decision || !reason) return refuse(op, 'invalid_decision', 400, place!, v.id, facts(v));
      if (!v.pendingDisposal) return refuse(op, 'invalid_valuable_state', 409, place!, v.id, facts(v));
      const pending = v.pendingDisposal;
      return guarded(op, place!, v.id, async tx => {
        const at = tx.now().toISOString();
        const next = decision === 'approve'
          ? await step(tx, op, v, ['disposal_pending'], { status: 'disposed', disposal: { method: pending.method, approvedBy: op.actor.personId, at, reason: reason! } }, 'disposed',
            { method: pending.method, requestedBy: pending.requestedBy, reason: reason!, authorityReference: authority?.authorityReference ?? '' }, ['pendingDisposal'])
          : await step(tx, op, v, ['disposal_pending'], { status: 'in_custody' }, 'disposal_rejected', { method: pending.method, reason: reason! }, ['pendingDisposal']);
        if (decision === 'approve') {
          const [open] = await tx.find('alerts', { institution: v.institution, sourceKey: 'valuable:' + v.id, open: true });
          if (open) await tx.update('alerts', open.id, { open: true }, { status: 'resolved', resolvedAt: at }, ['open']);
        }
        await tx.append({ ...event(op, 'allowed', place!, v.id, { ...facts(v), method: pending.method, requestedBy: pending.requestedBy, decision, reason: redactText(reason!, 300),
          authorityReference: redactText(authority?.authorityReference ?? '') }), action: 'hundi.valuable.disposal.' + decision });
        return next;
      });
    },
  };
}
export type FundValuables = ReturnType<typeof makeFundValuables>;
