// Corrections in fund collection (docs/modules/fund-collection.md, "Corrections"). Nothing issued or finalized is edited in place:
//  - Donation receipt void, or void-and-reissue with corrected details: requested by counter or finance staff of the temple with a reason,
//    decided by an independent approver (the policy's authority permission; never the requester or the receipt's cashier). Approval marks
//    the original `voided` (kept, with its lineage) and issues a new numbered receipt that `replaces` it; the journal posts a reversal and,
//    for a reissue, a new issue entry. A remitted receipt keeps its remittance: only non-financial details may change (same amount and
//    mode), the replacement inherits the remittance link and the remittance records the substitution. A receipt in a remittance under
//    variance review, or covered by a sample certificate, cannot be corrected until that is decided or revoked.
//  - Hundi count adjustment after finalization: a corrected denomination count with a reason and evidence references, decided by an
//    independent approver who did not prepare, count or request it. The witnessed count stays as recorded; the adjustment is appended and
//    becomes the effective total. Allowed before remittance, or while the deposit variance is under review (the variance is recomputed and the
//    open variance exception superseded); never after the deposit is matched or accepted.
//  - Hundi box modification (location, fund for future openings, retirement) with a reason; previous values kept in the box history.
import { createHash, randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { FundRefusal, Retry, dayPattern, fundCore, maskName, newVerifyRef, refPattern, text, uuidPattern } from './fund-core.ts';
import type { FundAccess, FundOptions, Operation, Place } from './fund-core.ts';
import { post, postings, reverse } from './fund-ledger.ts';
import { denominations, rupees, toPaise } from './fund-policy.ts';
import type { FundPolicy } from './fund-policy.ts';
import { parseDonation } from './funds.ts';
import type { Correction, DonationReceipt, FundStore, FundTx, HundiException, HundiOpening, PaymentReturnType } from './funds-store.ts';
import { effectiveTotal } from './funds-store.ts';
import { parseCount } from './hundi.ts';
import { istDay } from './settlement.ts';

const fingerprintOf = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const placeOf = (o: { institution: string; jurisdiction?: string }): Place => ({ id: o.institution, jurisdiction: o.jurisdiction });
const evidenceList = (value: unknown) => (Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\s,]+/) : [])
  .filter((r): r is string => typeof r === 'string' && r.trim() !== '').map(r => r.trim());

export function makeFundCorrections(store: FundStore, access: FundAccess, options: FundOptions) {
  const core = fundCore(store, access, options);
  const { operation, event, refuse, can, require, policyOrRefuse, activeIn, guarded, decide, ownTemple } = core;
  const ledgerBase = (op: Operation, rec: { institution: string; jurisdiction?: string; synthetic?: boolean }, now: Date) =>
    ({ institution: rec.institution, jurisdiction: rec.jurisdiction, postedAt: now.toISOString(), postedBy: op.actor.personId, businessDay: istDay(now), synthetic: rec.synthetic });
  // Permissions that may request a correction of this kind (the policy list, narrowed to the area).
  const requesters = (p: FundPolicy, area: 'donation' | 'hundi') => p.corrections.requestPermissions.filter(x => area === 'donation' ? x !== 'hundi.count.record' : x !== 'donation.receipt.issue');
  // Everyone who must not decide a correction: the requester and the people who made the record being corrected.
  async function involvedIn(c: Correction) {
    const people = new Set([c.requestedBy]);
    if (c.kind === 'hundi_adjustment') { const o = await store.get('openings', c.target); if (o) { people.add(o.preparedBy); if (o.count) people.add(o.count.countedBy); } }
    else { const r = await store.get('donations', c.target); if (r) people.add(r.cashier); }
    return people;
  }

  return {
    core,
    // ---- Donation: request void or void-and-reissue ----
    async requestDonation(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.correction.request');
      const receipt = typeof body.receipt === 'string' && uuidPattern.test(body.receipt) ? await store.get('donations', body.receipt) : null;
      const place = receipt ? placeOf(receipt) : null;
      const policy = place ? await policyOrRefuse(op, place) : null;
      await require(op, policy ? requesters(policy, 'donation') : ['donation.receipt.issue', 'finance.reconcile'], place, receipt?.id);
      const r = receipt!, p = policy!;
      const action = body.action === 'void' || body.action === 'reissue' ? body.action : null;
      const reason = text(body.reason, 10, 300);
      if (!action || !reason) return refuse(op, 'correction_reason_required', 400, place!, r.id, { number: r.number });
      const state = r.status === 'voided' ? 'receipt_voided' : r.returnedMinor ? 'receipt_has_returns' : r.certificateId ? 'certificate_issued' : r.remittanceId && !r.reconciledAt ? 'receipt_in_review'
        : action === 'void' && r.remittanceId ? 'receipt_already_remitted' : null;
      if (state) return refuse(op, state, 409, place!, r.id, { number: r.number });
      let proposal: Correction['donation'], donor: { name?: string; phone?: string; address?: string } | undefined, changed: string[] = ['status'];
      if (action === 'reissue') {
        const parsed = parseDonation(p, body);
        if ('invalid' in parsed) return refuse(op, parsed.invalid!, 400, place!, r.id, { field: parsed.invalid! });
        if (r.remittanceId && (parsed.amountMinor !== r.amountMinor || parsed.mode !== r.mode)) return refuse(op, 'remitted_receipt_amount_locked', 409, place!, r.id, { number: r.number });
        const before = r.donorId ? await store.get('donors', r.donorId) : null;
        changed = [
          ...(parsed.fund.id !== r.fund.id ? ['fund'] : []), ...(parsed.amountMinor !== r.amountMinor ? ['amount'] : []), ...(parsed.mode !== r.mode ? ['mode'] : []),
          ...((parsed.reference ?? '') !== (r.paymentReference ?? '') ? ['paymentReference'] : []), ...(parsed.donorKind !== r.donorKind ? ['donorKind'] : []),
          ...(parsed.donorKind === 'named' && ((parsed.name ?? '') !== (before?.name ?? '') || (parsed.phone ?? '') !== (before?.phone ?? '') || (parsed.address ?? '') !== (before?.address ?? '')) ? ['donorDetails'] : []),
        ];
        if (!changed.length) return refuse(op, 'no_change', 400, place!, r.id, { number: r.number });
        proposal = { fund: parsed.fund, amountMinor: parsed.amountMinor, mode: parsed.mode, ...(parsed.reference ? { paymentReference: parsed.reference } : {}), donorKind: parsed.donorKind,
          donorDisplay: parsed.donorKind === 'named' ? maskName(parsed.name!) : 'Anonymous' };
        if (parsed.donorKind === 'named') donor = { name: parsed.name, phone: parsed.phone, address: parsed.address };
      }
      const id = randomUUID();
      const correction: Correction = { id, institution: r.institution, jurisdiction: r.jurisdiction, kind: action === 'void' ? 'donation_void' : 'donation_reissue', target: r.id,
        targetNumber: r.number, status: 'pending', pending: true, requestedBy: op.actor.personId, requestedRole: op.actor.assignment!.role, requestedAt: op.at.toISOString(), reason: reason!,
        changedFields: changed, ...(proposal ? { donation: proposal } : {}), ...(donor ? { donorId: randomUUID() } : {}), ...(op.actor.synthetic ? { synthetic: true } : {}) };
      return guarded(op, place!, r.id, async tx => {
        await activeIn(tx, r.institution);
        if (await tx.insert('corrections', correction) === 'duplicate') throw new FundRefusal('correction_already_pending', 409, { number: r.number });
        // Proposed donor details wait apart from any receipt (never in the correction, evidence or logs) until the decision.
        if (donor) await tx.insert('donors', { id: correction.donorId!, institution: r.institution, receiptId: 'correction:' + id, name: donor.name!, ...(donor.phone ? { phone: donor.phone } : {}),
          ...(donor.address ? { address: donor.address } : {}), createdAt: op.at.toISOString(), ...(op.actor.synthetic ? { synthetic: true } : {}) });
        await tx.append(event(op, 'allowed', place!, r.id, { number: r.number, correction: id, kind: correction.kind, changedFields: changed, reason: redactText(reason!, 300),
          ...(proposal ? { proposedAmountMinor: proposal.amountMinor, proposedFund: proposal.fund.id, proposedMode: proposal.mode } : {}) }));
        return correction;
      });
    },


    // ---- Donation: a payment that came back after banking or confirmation (returned cheque, reversed payment, chargeback; whole or part) ----
    async requestReturn(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.correction.request');
      const receipt = typeof body.receipt === 'string' && uuidPattern.test(body.receipt) ? await store.get('donations', body.receipt) : null;
      const place = receipt ? placeOf(receipt) : null;
      const policy = place ? await policyOrRefuse(op, place) : null;
      await require(op, policy ? requesters(policy, 'donation') : ['donation.receipt.issue', 'finance.reconcile'], place, receipt?.id);
      const r = receipt!;
      const base = { number: r.number };
      const allowedTypes: Record<string, PaymentReturnType[]> = { cheque: ['returned_cheque'], demand_draft: ['returned_cheque'], card: ['chargeback'], upi: ['payment_reversal'], bank_transfer: ['payment_reversal'] };
      const type = typeof body.type === 'string' ? body.type as PaymentReturnType : null;
      const reason = text(body.reason, 10, 300), reference = typeof body.reference === 'string' ? body.reference.trim() : '', evidenceRef = typeof body.evidenceRef === 'string' ? body.evidenceRef.trim() : '';
      const effectiveOn = typeof body.effectiveOn === 'string' ? body.effectiveOn.trim() : '';
      if (r.mode === 'cash') return refuse(op, 'return_not_for_cash', 409, place!, r.id, base);
      if (!type || !(allowedTypes[r.mode] ?? []).includes(type)) return refuse(op, 'return_type_not_for_payment', 400, place!, r.id, { ...base, mode: r.mode });
      if (!reason) return refuse(op, 'correction_reason_required', 400, place!, r.id, base);
      if (!refPattern.test(reference)) return refuse(op, 'bank_reference_required', 400, place!, r.id, base);
      if (!refPattern.test(evidenceRef)) return refuse(op, 'evidence_required', 400, place!, r.id, base);
      if (!dayPattern.test(effectiveOn) || effectiveOn > istDay(op.at) || effectiveOn < r.businessDay) return refuse(op, 'invalid_effective_date', 400, place!, r.id, { ...base, businessDay: r.businessDay });
      const left = r.amountMinor - (r.returnedMinor ?? 0);
      const amountMinor = body.amount === undefined || body.amount === '' ? left : toPaise(body.amount);
      if (!amountMinor || amountMinor < 1) return refuse(op, 'invalid_amount', 400, place!, r.id, base);
      if (r.status === 'voided') return refuse(op, 'receipt_voided', 409, place!, r.id, base);
      if (r.certificateId) return refuse(op, 'certificate_issued', 409, place!, r.id, base);
      if (amountMinor > left) return refuse(op, 'exceeds_reversible_amount', 409, place!, r.id, { ...base, remainingMinor: left });
      const earlier = await store.find('corrections', { target: r.id }, 100);
      if (earlier.some(c => c.payment && c.status !== 'rejected' && c.payment.reference.toLowerCase() === reference.toLowerCase())) return refuse(op, 'duplicate_return_reference', 409, place!, r.id, base);
      const id = randomUUID();
      const correction: Correction = { id, institution: r.institution, jurisdiction: r.jurisdiction, kind: 'payment_return', target: r.id, targetNumber: r.number, status: 'pending', pending: true,
        requestedBy: op.actor.personId, requestedRole: op.actor.assignment!.role, requestedAt: op.at.toISOString(), reason: reason!, changedFields: ['returnedAmount'],
        payment: { type, amountMinor, reference, evidenceRef, effectiveOn, ...(r.remittanceId ? { remittanceId: r.remittanceId } : {}) }, ...(op.actor.synthetic ? { synthetic: true } : {}) };
      return guarded(op, place!, r.id, async tx => {
        await activeIn(tx, r.institution);
        const fresh = await tx.get('donations', r.id);
        if (!fresh || fresh.status !== 'issued' || amountMinor > fresh.amountMinor - (fresh.returnedMinor ?? 0)) throw new FundRefusal('exceeds_reversible_amount', 409, base);
        if (await tx.insert('corrections', correction) === 'duplicate') throw new FundRefusal('correction_already_pending', 409, base);
        await tx.append(event(op, 'allowed', place!, r.id, { ...base, correction: id, kind: 'payment_return', type, amountMinor, effectiveOn, evidenceRefCount: 1, reason: redactText(reason!, 300) }));
        return correction;
      });
    },

    // ---- Link the replacement payment's new receipt to an approved return (the donor paid again) ----
    async linkReplacement(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.correction.request');
      const c = typeof body.correction === 'string' && uuidPattern.test(body.correction) ? await store.get('corrections', body.correction) : null;
      const place = c ? placeOf(c) : null;
      const policy = place ? await policyOrRefuse(op, place) : null;
      await require(op, policy ? requesters(policy, 'donation') : ['donation.receipt.issue', 'finance.reconcile'], place, c?.target);
      const k = c!, number = typeof body.number === 'string' ? body.number.trim() : '';
      if (k.kind !== 'payment_return' || k.status !== 'approved') return refuse(op, 'return_not_approved', 409, place!, k.target, { number: k.targetNumber });
      if (k.payment!.replacement) return refuse(op, 'replacement_already_linked', 409, place!, k.target, { number: k.targetNumber });
      const [fresh] = number ? await store.find('donations', { institution: k.institution, number }, 1) : [];
      if (!fresh || fresh.id === k.target || fresh.status !== 'issued' || fresh.afterReturn) return refuse(op, 'replacement_receipt_not_found', 404, place!, k.target, { number: k.targetNumber });
      return guarded(op, place!, k.target, async tx => {
        await activeIn(tx, k.institution);
        const at = tx.now().toISOString();
        if (!await tx.update('donations', fresh.id, { status: 'issued', afterReturn: null }, { afterReturn: { correctionId: k.id, originalNumber: k.targetNumber } })) throw new Retry();
        if (!await tx.update('corrections', k.id, { status: 'approved' }, { payment: { ...k.payment!, replacement: { id: fresh.id, number: fresh.number, by: op.actor.personId, at } } })) throw new Retry();
        await tx.append(event(op, 'allowed', place!, k.target, { number: k.targetNumber, correction: k.id, replacement: fresh.number }));
        return { ...k, payment: { ...k.payment!, replacement: { id: fresh.id, number: fresh.number, by: op.actor.personId, at } } };
      });
    },

    // ---- Hundi: request a count adjustment of a finalized opening ----
    async requestAdjustment(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hundi.adjustment.request');
      const opening = typeof body.opening === 'string' && uuidPattern.test(body.opening) ? await store.get('openings', body.opening) : null;
      const place = opening ? placeOf(opening) : null;
      const policy = place ? await policyOrRefuse(op, place) : null;
      await require(op, policy ? requesters(policy, 'hundi') : ['hundi.count.record', 'finance.reconcile'], place, opening?.id);
      const o = opening!;
      const base = { openingNumber: o.number, boxCode: o.boxCode };
      if (o.status !== 'finalized' || (o.remittance && o.remittance.status !== 'variance_review')) {
        return refuse(op, o.status === 'remitted' || o.remittance ? 'remitted_opening_locked' : 'adjustment_not_allowed', 409, place!, o.id, { ...base, status: o.status });
      }
      const reason = text(body.reason, 10, 300);
      const refs = evidenceList(body.evidenceRefs);
      const { lines, bad } = parseCount({ lines: body.lines });
      if (!reason) return refuse(op, 'correction_reason_required', 400, place!, o.id, base);
      if (bad || refs.length > 10 || refs.some(x => !refPattern.test(x))) return refuse(op, bad ? 'invalid_denomination_count' : 'invalid_evidence_reference', 400, place!, o.id, base);
      const totalMinor = denominations.reduce((s, d) => s + (lines[d.key] ?? 0) * d.paise, 0);
      const deltaMinor = totalMinor - effectiveTotal(o);
      if (!deltaMinor) return refuse(op, 'no_change', 400, place!, o.id, base);
      const correction: Correction = { id: randomUUID(), institution: o.institution, jurisdiction: o.jurisdiction, kind: 'hundi_adjustment', target: o.id, targetNumber: o.number,
        status: 'pending', pending: true, requestedBy: op.actor.personId, requestedRole: op.actor.assignment!.role, requestedAt: op.at.toISOString(), reason: reason!,
        changedFields: ['count'], hundi: { lines, totalMinor, deltaMinor, evidenceRefs: refs }, ...(op.actor.synthetic ? { synthetic: true } : {}) };
      return guarded(op, place!, o.id, async tx => {
        await activeIn(tx, o.institution);
        if (await tx.insert('corrections', correction) === 'duplicate') throw new FundRefusal('correction_already_pending', 409, base);
        await tx.append(event(op, 'allowed', place!, o.id, { ...base, correction: correction.id, kind: 'hundi_adjustment', totalMinor, deltaMinor, previousTotalMinor: effectiveTotal(o),
          evidenceRefCount: refs.length, reason: redactText(reason!, 300) }));
        return correction;
      });
    },

    // ---- Independent decision on any correction ----
    async decide(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.correction.decide');
      const probe = typeof body.correction === 'string' && uuidPattern.test(body.correction) ? await store.get('corrections', body.correction) : null;
      const place = probe ? placeOf(probe) : null;
      const policy = place ? await policyOrRefuse(op, place) : null;
      const permission = policy?.corrections.approverPermission ?? 'adjustment.approve';
      const amountMinor = Math.abs(probe?.hundi?.deltaMinor ?? probe?.payment?.amountMinor ?? probe?.donation?.amountMinor ?? 0);
      const extra = { initiatorPersonId: probe?.requestedBy, amountMinor };
      if (probe && (await involvedIn(probe)).has(op.actor.personId) && can(op, permission, place!, { ...extra, initiatorPersonId: op.actor.personId + ':other' })) {
        return refuse(op, 'self_review_refused', 403, place!, probe.target, { correction: probe.id });
      }
      await require(op, [permission], place, probe?.target, extra);
      const c = probe!, p = policy!;
      const authority = decide(op, permission, place!, extra);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const reason = text(body.reason, 5, 300);
      if (!decision || !reason) return refuse(op, 'invalid_decision', 400, place!, c.target, { correction: c.id });
      const action = c.kind === 'hundi_adjustment' ? 'hundi.adjustment.' : 'funds.correction.';
      return guarded(op, place!, c.target, async tx => {
        await activeIn(tx, c.institution);
        const now = tx.now(), at = now.toISOString();
        const decided = { decidedBy: op.actor.personId, decidedAt: at, decisionReason: reason!, authorityReference: authority?.authorityReference ?? '' };
        if (!await tx.update('corrections', c.id, { status: 'pending' }, { status: decision === 'approve' ? 'approved' : 'rejected', ...decided }, ['pending'])) {
          throw new FundRefusal('correction_already_decided', 409);
        }
        let result: { id: string; number: string } | undefined;
        if (decision === 'reject') {
          // The proposed donor details are no longer needed: strip them (the placeholder row keeps no personal data).
          if (c.donorId) await tx.update('donors', c.donorId, { receiptId: 'correction:' + c.id }, { name: '[withdrawn]' }, ['phone', 'address']);
        } else if (c.kind === 'hundi_adjustment') {
          result = await applyAdjustment(tx, op, c, p, now);
        } else if (c.kind === 'payment_return') {
          result = await applyReturn(tx, op, c, p, now);
        } else {
          result = await applyDonation(tx, op, c, p, now);
        }
        await tx.append({ ...event(op, 'allowed', place!, c.target, { correction: c.id, kind: c.kind, decision, requestedBy: c.requestedBy, targetNumber: c.targetNumber,
          ...(result ? { resultNumber: result.number, result: result.id } : {}), ...(c.kind === 'hundi_adjustment' ? { openingNumber: c.targetNumber, deltaMinor: c.hundi!.deltaMinor } : { number: c.targetNumber }),
          reason: redactText(reason!, 300), authorityReference: redactText(decided.authorityReference) }), action: action + decision });
        return { ...c, status: decision === 'approve' ? 'approved' as const : 'rejected' as const, ...decided, ...(result ? { result } : {}), pending: undefined };
      });
    },

    // Corrections of this temple (pending first) for the reconciliation and hundi pages; who may decide which.
    async list(session: string) {
      const op = await operation(session, 'funds.correction.list');
      const { temple, place } = await ownTemple(op, ['donation.receipt.issue', 'finance.reconcile', 'adjustment.approve', 'hundi.count.record', 'temple.operations.read'], true);
      const policy = await policyOrRefuse(op, place);
      const all = await store.find('corrections', { institution: temple.id }, 500);
      const me = op.actor.personId;
      const decidable = await Promise.all(all.map(async c => c.status === 'pending' && !(await involvedIn(c)).has(me)
        && can(op, policy.corrections.approverPermission, place, { initiatorPersonId: c.requestedBy, amountMinor: Math.abs(c.hundi?.deltaMinor ?? c.payment?.amountMinor ?? c.donation?.amountMinor ?? 0) })));
      return { corrections: all.map((c, i) => ({ ...c, canDecide: decidable[i] })).sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || b.requestedAt.localeCompare(a.requestedAt)), personId: me };
    },
    async forTarget(target: string) { return (await store.find('corrections', { target }, 50)).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)); },

    // ---- Hundi box modification ----
    async updateBox(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hundi.box.update');
      const box = typeof body.box === 'string' && uuidPattern.test(body.box) ? await store.get('boxes', body.box) : null;
      const place = box ? placeOf(box) : null;
      await require(op, ['hundi.count.record'], place, box?.id);
      const b = box!;
      const policy = await policyOrRefuse(op, place!);
      const reason = text(body.reason, 10, 300);
      const location = typeof body.location === 'string' && body.location.trim() ? text(body.location, 3, 120) : b.location;
      const fund = typeof body.fund === 'string' && body.fund ? policy.funds.find(f => f.id === body.fund) : b.fund;
      const status = body.status === 'retired' ? 'retired' as const : b.status;
      const invalid = !reason ? 'correction_reason_required' : !location ? 'location_required' : !fund ? 'invalid_fund' : b.status === 'retired' ? 'box_not_active' : null;
      if (invalid) return refuse(op, invalid, invalid === 'box_not_active' ? 409 : 400, place!, b.id, { boxCode: b.code });
      if (location === b.location && fund!.id === b.fund.id && status === b.status) return refuse(op, 'no_change', 400, place!, b.id, { boxCode: b.code });
      return guarded(op, place!, b.id, async tx => {
        await activeIn(tx, b.institution);
        const fresh = await tx.get('boxes', b.id);
        if (!fresh || fresh.openOpeningId) throw new FundRefusal('box_already_open', 409, { boxCode: b.code });
        const at = tx.now().toISOString();
        const entry = { at, by: op.actor.personId, reason: reason!, from: { location: fresh.location, fund: fresh.fund.id, status: fresh.status }, to: { location: location!, fund: fund!.id, status } };
        if (!await tx.update('boxes', b.id, { version: fresh.version, openOpeningId: null }, { location: location!, fund: { ...fund! }, status, history: [...(fresh.history ?? []), entry], version: fresh.version + 1 })) throw new Retry();
        await tx.append(event(op, 'allowed', place!, b.id, { boxCode: b.code, changed: [...(location !== fresh.location ? ['location'] : []), ...(fund!.id !== fresh.fund.id ? ['fund'] : []),
          ...(status !== fresh.status ? ['status'] : [])], fund: fund!.id, status, reason: redactText(reason!, 300) }));
        return (await tx.get('boxes', b.id))!;
      });
    },
  };

  // Void, or void-and-reissue, inside the decision transaction.
  async function applyDonation(tx: FundTx, op: Operation, c: Correction, p: FundPolicy, now: Date) {
    const r = await tx.get('donations', c.target);
    if (!r || r.status !== 'issued') throw new FundRefusal('receipt_voided', 409);
    if (r.certificateId) throw new FundRefusal('certificate_issued', 409);
    if (r.returnedMinor) throw new FundRefusal('receipt_has_returns', 409);
    if (r.remittanceId && !r.reconciledAt) throw new FundRefusal('receipt_in_review', 409);
    if (c.kind === 'donation_void' && r.remittanceId) throw new FundRefusal('receipt_already_remitted', 409);
    const at = now.toISOString();
    const voided = { at, by: op.actor.personId, correctionId: c.id, reason: c.reason };
    const base = ledgerBase(op, r, now);
    if (c.kind === 'donation_void') {
      if (!await tx.update('donations', r.id, { status: 'issued', remittanceId: null, certificateId: null }, { status: 'voided', voided })) throw new Retry();
      await reverse(tx, r.institution, `donation:${r.id}:issue`, { ...base, sourceKey: `donation:${r.id}:void`, kind: 'donation.void', refs: { receipt: r.id, number: r.number, correction: c.id },
        memo: `Receipt ${r.number} voided (reversal)` }, p);
      return undefined;
    }
    const d = c.donation!;
    if (r.remittanceId && (d.amountMinor !== r.amountMinor || d.mode !== r.mode)) throw new FundRefusal('remitted_receipt_amount_locked', 409);
    const temple = await options.registry.temple(r.institution);
    const year = istDay(now).slice(0, 4), series = 'DON-' + year;
    const seq = await tx.nextNumber(r.institution, series);
    const id = randomUUID();
    const number = `${temple?.registryCode ?? r.registryCode}/${series}/${String(seq).padStart(6, '0')}`;
    const replacement: DonationReceipt = {
      id, institution: r.institution, jurisdiction: r.jurisdiction, registryCode: r.registryCode, templeName: r.templeName, series, seq, number, requestKey: 'correction-' + c.id, verifyRef: newVerifyRef(),
      fingerprint: fingerprintOf({ correction: c.id, ...d }), fund: { ...d.fund }, amountMinor: d.amountMinor, currency: 'INR', mode: d.mode,
      ...(d.paymentReference ? { paymentReference: d.paymentReference } : {}), paymentSource: r.paymentSource, donorKind: d.donorKind, donorDisplay: d.donorDisplay,
      ...(c.donorId ? { donorId: c.donorId } : {}),
      // The money was received when the original was issued: same counter, cashier, shift and business day.
      counter: r.counter, cashier: r.cashier, shift: r.shift, businessDay: r.businessDay, issuedAt: at, admission: 'none', status: 'issued',
      ...(r.remittanceId ? { remittanceId: r.remittanceId } : {}), ...(r.reconciledAt ? { reconciledAt: r.reconciledAt } : {}),
      replaces: { id: r.id, number: r.number }, reissuedBy: op.actor.personId, correctionId: c.id, policy: { version: p.version, source: p.source }, ...(r.synthetic ? { synthetic: true } : {}),
    };
    if (await tx.insert('donations', replacement) === 'duplicate') throw new Retry();
    if (!await tx.update('donations', r.id, { status: 'issued', remittanceId: r.remittanceId ?? null, certificateId: null }, { status: 'voided', voided, replacedBy: { id, number } })) throw new Retry();
    if (c.donorId && !await tx.update('donors', c.donorId, { receiptId: 'correction:' + c.id }, { receiptId: id })) throw new Retry();
    if (r.remittanceId) {
      const rem = await tx.get('remittances', r.remittanceId);
      if (!rem || !await tx.update('remittances', rem.id, { status: rem.status }, { substitutions: [...(rem.substitutions ?? []), { from: r.id, fromNumber: r.number, to: id, toNumber: number, at, correctionId: c.id }] })) throw new Retry();
    }
    await reverse(tx, r.institution, `donation:${r.id}:issue`, { ...base, sourceKey: `donation:${r.id}:void`, kind: 'donation.void', refs: { receipt: r.id, number: r.number, correction: c.id },
      memo: `Receipt ${r.number} replaced by ${number} (reversal)` }, p);
    await post(tx, postings.donationIssue(p, replacement, base));
    return { id, number };
  }


  // An approved return or reversal inside the decision transaction: the receipt keeps its number and facts and gains an append-only return record; the bank deposit is
  // not touched (the adjustment is linked to it); the journal posts a new reversing entry for exactly the returned amount, once.
  async function applyReturn(tx: FundTx, op: Operation, c: Correction, p: FundPolicy, now: Date) {
    const r = await tx.get('donations', c.target), pay = c.payment!;
    if (!r || r.status !== 'issued') throw new FundRefusal('receipt_voided', 409);
    if (r.certificateId) throw new FundRefusal('certificate_issued', 409);
    const done = r.returnedMinor ?? 0;
    if (done + pay.amountMinor > r.amountMinor) throw new FundRefusal('exceeds_reversible_amount', 409, { remainingMinor: r.amountMinor - done });
    const at = now.toISOString(), banked = !!r.remittanceId;
    const entry = { correctionId: c.id, type: pay.type, amountMinor: pay.amountMinor, reference: pay.reference, effectiveOn: pay.effectiveOn, at, approvedBy: op.actor.personId, afterBanking: banked };
    if (!await tx.update('donations', r.id, { status: 'issued', returnedMinor: r.returnedMinor ?? null }, { returnedMinor: done + pay.amountMinor, returns: [...(r.returns ?? []), entry] })) throw new Retry();
    if (r.remittanceId) {
      const rem = await tx.get('remittances', r.remittanceId);
      if (rem && !await tx.update('remittances', rem.id, { status: rem.status }, { adjustments: [...(rem.adjustments ?? []), { correctionId: c.id, receiptId: r.id, receiptNumber: r.number, type: pay.type, amountMinor: pay.amountMinor, reference: pay.reference, at }] })) throw new Retry();
    }
    await post(tx, postings.paymentReturn(p, r, pay.amountMinor, c.id, banked, { ...ledgerBase(op, r, now), businessDay: pay.effectiveOn }));
    return { id: c.id, number: r.number };
  }

  // Approved count adjustment inside the decision transaction.
  async function applyAdjustment(tx: FundTx, op: Operation, c: Correction, p: FundPolicy, now: Date) {
    const o = await tx.get('openings', c.target);
    if (!o || o.status !== 'finalized' || (o.remittance && o.remittance.status !== 'variance_review')) throw new FundRefusal('remitted_opening_locked', 409, { status: o?.status ?? 'missing' });
    const h = c.hundi!;
    if (effectiveTotal(o) + h.deltaMinor !== h.totalMinor) throw new FundRefusal('opening_changed_since_request', 409);
    const at = now.toISOString();
    const adjustment = { id: randomUUID(), correctionId: c.id, lines: h.lines, totalMinor: h.totalMinor, deltaMinor: h.deltaMinor, requestedBy: c.requestedBy, approvedBy: op.actor.personId,
      at, reason: c.reason, evidenceRefs: h.evidenceRefs };
    const set: Partial<HundiOpening> = { adjustments: [...(o.adjustments ?? []), adjustment] };
    if (o.remittance) {
      // The deposit variance is recomputed against the adjusted count: the open variance exception is superseded; a remaining difference
      // beyond the tolerance becomes a new exception, otherwise the deposit is matched.
      const variance = o.remittance.amountMinor - h.totalMinor;
      const matched = Math.abs(variance) <= p.hundi.varianceToleranceMinor;
      const exceptions: HundiException[] = o.exceptions.map(e => e.kind === 'remittance_variance' && e.status === 'open'
        ? { ...e, status: 'superseded', decidedBy: op.actor.personId, decidedAt: at, decisionReason: 'Superseded by approved count adjustment ' + c.id } : e);
      if (!matched) exceptions.push({ id: randomUUID(), kind: 'remittance_variance', status: 'open', raisedBy: op.actor.personId, raisedAt: at, amountMinor: variance,
        detail: `Adjusted count ${rupees(h.totalMinor)}, deposited ${rupees(o.remittance.amountMinor)}` });
      Object.assign(set, { exceptions, remittance: { ...o.remittance, varianceMinor: variance, status: matched ? 'matched' : 'variance_review' }, ...(matched ? { status: 'remitted' } : {}) });
      const [rem] = await tx.find('remittances', { openingId: o.id, active: true });
      if (rem && !await tx.update('remittances', rem.id, { status: 'variance_review' }, matched
        ? { status: 'matched', review: { by: op.actor.personId, at, decision: 'accept', reason: 'Resolved by approved count adjustment ' + c.id } } : {})) throw new Retry();
    }
    if (!await tx.update('openings', o.id, { version: o.version, status: o.status }, { ...set, version: o.version + 1 })) throw new Retry();
    await post(tx, postings.hundiAdjust(p, o, h.deltaMinor, c.id, !!o.remittance, ledgerBase(op, o, now)));
    return { id: adjustment.id, number: o.number };
  }
}
export type FundCorrections = ReturnType<typeof makeFundCorrections>;
