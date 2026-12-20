// Tenders, Contracts & Works (Module 16), part 2: the works contract that follows an award (src/tenders.ts).
//
//   contract: draft (from the award: same vendor, items, rates, value; TW-7) ─► accepted by the vendor (simulated e-sign) ─► executed by a
//             sanctioner of the tender who did not draft it ─► active ─► completed (certificate; defect liability period) ─► closed (retention)
//   amendments (TW-8): extension of time, change of quantity, extra item; independent approval; cumulative limits; version the contract
//   milestones (TW-9): progress by the site engineer, claim by the contractor, certification by a works certifier other than the recorder
//   measurement book (TW-10): entries by the site engineer, acknowledgement by the contractor, check-measurement by a certifier other than the
//             recorder, within the contract quantity of the item
//   bills (TW-11): running bills from certified, unbilled measurements less retention; independent approval; simulated payment, idempotent by bill;
//             the final bill releases the retention after the defect liability period (TW-12)
// Every allowed and refused action writes an evidence event on the shared chain; money moves only through the payout seam (a local simulator).
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import type { Operation, Place } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import { Refusal, Retry, addDays, daysBetween, keyPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { Tender, WorksAmendment, WorksBill, WorksContract, WorksItem, WorksMeasurement, WorksMilestone } from './hospitality-store.ts';
import { grantedPermissions } from './roles.ts';
import { autoApprove, eoOwnReason, isEoOwn, ownMark } from './eo-own.ts';
import { istDay } from './settlement.ts';
import { P, current, entry, fingerprint, flag, intOf, itemCodePattern, lines, percentOf } from './tenders.ts';
import type { TenderCtx } from './tenders.ts';
import { unitLabels } from './tenders-policy.ts';
import { pct, procurementMapVersion } from './procurement-policy.ts';
import type { ProcurementCtx } from './procurement.ts';

export const contractValue = (items: Pick<WorksItem, 'quantity' | 'rateMinor'>[]) => items.reduce((n, i) => n + i.quantity * i.rateMinor, 0);
// Quantities measured so far per item (rejected entries do not count) and certified so far.
export const measuredBy = (list: WorksMeasurement[], code: string) => list.filter(m => m.itemCode === code && m.status !== 'rejected').reduce((n, m) => n + m.quantity, 0);
export const certifiedBy = (list: WorksMeasurement[], code: string) => list.filter(m => m.itemCode === code && (m.status === 'certified' || m.status === 'billed')).reduce((n, m) => n + (m.certifiedQuantity ?? 0), 0);
export const delayedMilestones = (c: Pick<WorksContract, 'milestones' | 'status'>, today: string, grace: number) => c.status === 'active' ? c.milestones.filter(m => m.status !== 'certified' && addDays(m.dueDay, grace) < today) : [];

// Reconciliation of one contract: pure, so tests and the Mongo check use it on stored records.
export function reconcileContract(c: WorksContract, measurements: WorksMeasurement[], bills: WorksBill[], amendments: WorksAmendment[], retentionPercent: number) {
  const approved = amendments.filter(a => a.status === 'approved');
  const live = bills.filter(b => b.status !== 'rejected');
  const billedIds = live.flatMap(b => b.measurementIds);
  const certifiedValue = measurements.filter(m => m.status === 'certified' || m.status === 'billed').reduce((n, m) => n + (m.certifiedQuantity ?? 0) * m.rateMinor, 0);
  const running = live.filter(b => b.kind === 'running');
  const checks = {
    valueEqualsItems: c.valueMinor === contractValue(c.items),
    valueEqualsOriginalPlusAmendments: c.valueMinor === c.originalValueMinor + approved.reduce((n, a) => n + a.deltaMinor, 0),
    noMeasurementOnTwoBills: new Set(billedIds).size === billedIds.length,
    billedAreCertified: billedIds.every(id => ['certified', 'billed'].includes(measurements.find(m => m.id === id)?.status ?? '')),
    certifiedWithinContractQuantity: c.items.every(i => certifiedBy(measurements, i.code) <= i.quantity),
    billsEqualCertified: running.reduce((n, b) => n + b.grossMinor, 0) + measurements.filter(m => m.status === 'certified').reduce((n, m) => n + (m.certifiedQuantity ?? 0) * m.rateMinor, 0) === certifiedValue,
    netEqualsGrossLessRetention: live.every(b => b.kind === 'final' ? b.netMinor === b.grossMinor : b.netMinor === b.grossMinor - b.retentionMinor && b.retentionMinor === percentOf(b.grossMinor, retentionPercent)),
    finalReleasesHeldRetention: live.filter(b => b.kind === 'final').every(b => b.grossMinor === running.reduce((n, x) => n + x.retentionMinor, 0)),
    paidHaveReference: bills.filter(b => b.status === 'paid').every(b => !!b.payout?.reference),
  };
  return { contract: c.number, valueMinor: c.valueMinor, certifiedMinor: certifiedValue, billedGrossMinor: running.reduce((n, b) => n + b.grossMinor, 0), retentionHeldMinor: running.reduce((n, b) => n + b.retentionMinor, 0),
    paidMinor: bills.filter(b => b.status === 'paid').reduce((n, b) => n + b.netMinor, 0), checks, ok: Object.values(checks).every(Boolean) };
}

export function makeWorks(ctx: TenderCtx, pctx?: ProcurementCtx) {
  const { store, core, options, numberFor, gate, myTemple, versionOf, tenderFacts, contractorOf, people } = ctx;
  const { operation, event, refuse, guarded, require, synthetic, placeOf, decide, can, activeIn } = core;
  const reasonOf = (body: Record<string, unknown>, key = 'reason') => text(body[key], 5, 250);
  const keyOf = (body: Record<string, unknown>) => typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
  const facts = (c: Pick<WorksContract, 'id' | 'number' | 'tenderNumber'>) => ({ contract: c.id, contractNumber: c.number, tenderNumber: c.tenderNumber });
  // Pre-GCP batch 4 (M16-02): when the temple's procurement module is active, running bills carry synthetic GST and TDS (PX-7) and approval and
  // payment post to the procurement journal (PX-8). Without it, bills behave exactly as in Module 16.
  async function procurementLink(tx: import('./hospitality-store.ts').HospitalityTx, institution: string) {
    if (!pctx || !await pctx.linked(tx, institution)) return null;
    return (await pctx.settingsOf(await ctx.templeOf(institution))).settings;
  }
  const payableOf = (b: WorksBill) => b.tax?.payableMinor ?? b.netMinor;

  // A contract loaded for an action needing one of `permissions` (the tender code is both the case and the work binding).
  async function contractFor(op: Operation, id: unknown, permissions: string[], extra: (c: WorksContract) => Record<string, unknown> = () => ({})) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('worksContracts', id) : null;
    const place = doc ? placeOf(doc) : null;
    const resource: Record<string, unknown> | undefined = doc ? { caseId: doc.workRef, workOrderId: doc.workRef, ...extra(doc) } : undefined;
    if (doc && resource!.initiatorPersonId === op.actor.personId && permissions.some(p => can(op, p, place!, { ...resource, initiatorPersonId: op.actor.personId + ':other' }))) {
      return refuse(op, 'self_review_refused', 403, place!, doc.id);
    }
    await require(op, permissions, place, typeof id === 'string' ? id.slice(0, 64) : undefined, resource);
    const temple = await ctx.templeOf(doc!.institution);
    const s = (await gate(op, temple, place!)).settings;
    return { c: doc!, place: place!, s, temple, resource: resource! };
  }
  // The contractor's own staff only: the assignment is bound to the tender code and linked to this vendor.
  const ours = (op: Operation, c: WorksContract) => {
    const me = contractorOf(op);
    return !!me && op.actor.assignment?.institution === c.institution && me.workRef === c.workRef && me.vendorRef === c.vendorRef;
  };
  async function fresh(tx: import('./hospitality-store.ts').HospitalityTx, id: string, expected?: number | null) {
    const c = await tx.get('worksContracts', id);
    if (!c) throw new Refusal('contract_not_found', 404);
    if (expected !== undefined && expected !== null && expected !== c.version) throw new Refusal('contract_changed_meanwhile', 409, { version: c.version });
    return c;
  }
  async function save(tx: import('./hospitality-store.ts').HospitalityTx, c: WorksContract, set: Partial<WorksContract>, action: string, by: string, at: string, detail?: Record<string, string | number | boolean>) {
    const next = { ...set, version: c.version + 1, history: [...c.history, entry(by, at, action, detail)] };
    if (!await tx.update('worksContracts', c.id, { version: c.version }, next)) throw new Retry();
    return { ...c, ...next } as WorksContract;
  }
  const active = (c: WorksContract) => { if (c.status !== 'active') throw new Refusal('contract_not_active', 409, { status: c.status }); };

  const works = {
    // ---- Contract (TW-7): from the award of a tender of this temple. ----
    async createContract(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.contract.create');
      const tender = typeof body.tender === 'string' && uuidPattern.test(body.tender) ? await store.get('tenders', body.tender) : null;
      const place = tender ? placeOf(tender) : null;
      await require(op, [P.draft], place, typeof body.tender === 'string' ? body.tender.slice(0, 64) : undefined, tender ? { caseId: tender.code } : undefined);
      const s = (await gate(op, await ctx.templeOf(tender!.institution), place!)).settings;
      const requestKey = keyOf(body);
      const today = istDay(op.at);
      const startDay = validDay(body.startDay) ? body.startDay : null, endDay = validDay(body.endDay) ? body.endDay : null;
      const securityReference = typeof body.securityReference === 'string' && /^[A-Za-z0-9][A-Za-z0-9/._-]{3,39}$/.test(body.securityReference.trim()) ? body.securityReference.trim() : null;
      const securityMinor = toPaise(body.securityAmount);
      const ms = lines(body.milestones, 21).map(row => { const [name, due, weight] = row.split(';').map(x => x.trim()); return { name: text(name, 3, 80), dueDay: due, weight: intOf(weight) }; });
      const award = tender?.award;
      // An exact replay of an earlier request answers with the contract it created (before the one-contract-per-tender check).
      const earlier = requestKey && tender ? (await store.find('worksContracts', { institution: tender.institution, requestKey }))[0] as (WorksContract & { fingerprintKey?: string }) | undefined : undefined;
      if (earlier) {
        if (earlier.fingerprintKey !== fingerprint({ tender: tender!.id, startDay, endDay, securityReference, securityMinor, ms })) return refuse(op, 'request_key_reused', 409, place!, tender!.id);
        return { contract: earlier, replayed: true };
      }
      const bad = !requestKey ? 'request_key_required' : !tender || tender.status !== 'awarded' || award?.status !== 'approved' ? 'tender_not_awarded' : tender.contractId ? 'contract_exists'
        : !startDay || !endDay || endDay <= startDay || startDay < today ? 'invalid_contract_period' : daysBetween(startDay, endDay) > s.maxContractDays ? 'contract_period_too_long'
        : !securityReference || securityMinor === null || securityMinor < percentOf(award!.valueMinor, s.performanceSecurityPercent) ? 'performance_security_below_required'
        : !ms.length || ms.length > 20 || ms.some(m => !m.name || !validDay(m.dueDay) || m.dueDay <= startDay! || m.dueDay > endDay! || m.weight === null || m.weight < 1 || m.weight > 100) ? 'invalid_milestones'
        : s.milestoneWeightsTotal && ms.reduce((n, m) => n + (m.weight ?? 0), 0) !== 100 ? 'milestone_weights_must_total_100' : null;
      if (bad) return refuse(op, bad, bad === 'tender_not_awarded' || bad === 'contract_exists' ? 409 : 400, place!, tender?.id, { field: bad, ...(bad === 'performance_security_below_required' && tender ? { requiredMinor: percentOf(award!.valueMinor, s.performanceSecurityPercent) } : {}) });
      const bid = await store.get('tenderBids', award!.bidId);
      if (!bid || bid.vendorId !== award!.vendorId) return refuse(op, 'award_bid_missing', 409, place!, tender!.id);
      const vendor = await store.get('tenderVendors', award!.vendorId);
      const items: WorksItem[] = tender!.items.map(i => ({ code: i.code, description: i.description, unit: i.unit, quantity: i.quantity, originalQuantity: i.quantity, rateMinor: bid.rates.find(r => r.code === i.code)!.rateMinor }));
      const value = contractValue(items);
      if (value !== award!.valueMinor) return refuse(op, 'contract_differs_from_award', 409, place!, tender!.id);
      const assetNumber = typeof body.assetNumber === 'string' && body.assetNumber.trim() ? body.assetNumber.trim() : undefined;
      if (assetNumber) { const [asset] = await store.find('assets', { institution: tender!.institution, number: assetNumber }); if (!asset) return refuse(op, 'asset_not_found', 409, place!, tender!.id); }
      const print = fingerprint({ tender: tender!.id, startDay, endDay, securityReference, securityMinor, ms });
      return guarded(op, place!, tender!.id, async tx => {
        await activeIn(tx, tender!.institution, 'tenders');
        const [prior] = await tx.find('worksContracts', { institution: tender!.institution, requestKey });
        if (prior) { if (prior.fingerprintKey !== print) throw new Refusal('request_key_reused', 409); return { contract: prior, replayed: true }; }
        const t = await tx.get('tenders', tender!.id);
        if (!t || t.status !== 'awarded' || t.contractId) throw new Refusal('contract_exists', 409);
        // Pre-GCP batch 4 (M16-03): no contract is drafted while an award challenge is open (src/tenders-controls.ts).
        if ((await tx.find('tenderChallenges', { tenderId: t.id })).some(x => x.status === 'open')) throw new Refusal('challenge_pending', 409);
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, t.institution, 'WC');
        const milestones: WorksMilestone[] = ms.map(m => ({ id: randomUUID(), name: m.name!, dueDay: m.dueDay, weight: m.weight!, status: 'open', progress: 0 }));
        const contract = { id: randomUUID(), institution: t.institution, jurisdiction: t.jurisdiction, number, seq, requestKey: requestKey!, fingerprintKey: print, tenderId: t.id, tenderNumber: t.number, workRef: t.code,
          vendorId: award!.vendorId, vendorName: award!.vendorName, vendorRef: vendor?.registrationRef ?? bid.vendorRef, title: t.title, items, originalValueMinor: value, valueMinor: value, startDay: startDay!, endDay: endDay!,
          originalEndDay: endDay!, securityReference: securityReference!, securityMinor: securityMinor!, milestones, ...(assetNumber ? { assetNumber } : {}), status: 'draft' as const, draftedBy: op.actor.personId,
          draftedAt: at, version: 1, history: [entry(op.actor.personId, at, 'drafted')], ...synthetic(op) } as WorksContract & { fingerprintKey: string };
        if (await tx.insert('worksContracts', contract) === 'duplicate') throw new Refusal('contract_exists', 409);
        if (!await tx.update('tenders', t.id, { version: t.version }, { contractId: contract.id, version: t.version + 1, history: [...t.history, entry(op.actor.personId, at, 'contract_drafted', { contract: number })] })) throw new Retry();
        await tx.append(event(op, 'allowed', place!, contract.id, { ...facts(contract), ...tenderFacts(t), valueMinor: value, startDay: startDay!, endDay: endDay!, securityMinor: securityMinor!, milestones: milestones.length, awardNumber: t.award?.number ?? '' }));
        return { contract, replayed: false };
      });
    },
    // The vendor's acceptance (simulated e-sign), by the contractor's own bound staff.
    async accept(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.contract.accept');
      const { c, place } = await contractFor(op, body.contract, [P.contractor]);
      if (!ours(op, c)) return refuse(op, 'not_the_contractor', 403, place, c.id);
      const signatory = text(body.signatory, 3, 80);
      const signRef = typeof body.signRef === 'string' && /^[A-Za-z0-9][A-Za-z0-9/._-]{5,39}$/.test(body.signRef.trim()) ? body.signRef.trim() : null;
      if (!signatory || !signRef) return refuse(op, 'invalid_acceptance', 400, place, c.id);
      return guarded(op, place, c.id, async tx => {
        const f = await fresh(tx, c.id, versionOf(body));
        if (f.status !== 'draft' || f.acceptance) throw new Refusal('contract_not_awaiting_acceptance', 409, { status: f.status });
        const at = tx.now().toISOString();
        const saved = await save(tx, f, { acceptance: { signatory: signatory!, signRef: signRef!, by: op.actor.personId, at } }, 'accepted', op.actor.personId, at);
        await tx.append(event(op, 'allowed', place, c.id, { ...facts(f), vendor: f.vendorId, signRef: redactText(signRef!) }));
        return { contract: saved };
      });
    },
    // Execution: a sanctioner bound to the tender who did not draft the contract (authority instrument covering the value).
    async execute(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.contract.execute');
      const pre = typeof body.contract === 'string' && uuidPattern.test(body.contract) ? await store.get('worksContracts', body.contract) : null;
      const own = isEoOwn(body, op.actor, pre?.institution, pre?.draftedBy);
      const { c, place } = await contractFor(op, body.contract, [P.award], x => ({ initiatorPersonId: own ? ownMark(op) : x.draftedBy, amountMinor: x.valueMinor }));
      const reason = reasonOf(body) ?? (own ? eoOwnReason : null);
      if (!reason) return refuse(op, 'reason_required', 400, place, c.id);
      const tender = await store.get('tenders', c.tenderId);
      if (tender?.award?.signatures.some(s => s.by === op.actor.personId) && false) return refuse(op, 'signed_award', 403, place, c.id);
      const authority = decide(op, P.award, place, { caseId: c.workRef, initiatorPersonId: own ? ownMark(op) : c.draftedBy, amountMinor: c.valueMinor });
      return guarded(op, place, c.id, async tx => {
        await activeIn(tx, c.institution, 'tenders');
        const f = await fresh(tx, c.id, versionOf(body));
        if (f.status !== 'draft') throw new Refusal('contract_not_draft', 409, { status: f.status });
        if (!f.acceptance) throw new Refusal('vendor_acceptance_required', 409);
        const at = tx.now().toISOString();
        const saved = await save(tx, f, { status: 'active', execution: { by: op.actor.personId, at, reason: reason!, authorityReference: authority?.authorityReference ?? '' } }, 'executed', op.actor.personId, at);
        await tx.append(event(op, 'allowed', place, c.id, { ...facts(f), valueMinor: f.valueMinor, draftedBy: f.draftedBy, authorityReference: redactText(authority?.authorityReference ?? ''), reason: redactText(reason!) }));
        return { contract: saved };
      });
    },

    // ---- Amendments (TW-8). ----
    async proposeAmendment(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.amendment.propose');
      const { c, place, s } = await contractFor(op, body.contract, [P.draft]);
      const requestKey = keyOf(body), reason = reasonOf(body);
      const kind = body.kind === 'time' || body.kind === 'quantity' || body.kind === 'item' ? body.kind : null;
      const code = typeof body.itemCode === 'string' ? body.itemCode.trim().toUpperCase() : '';
      const measurements = await store.find('worksMeasurements', { contractId: c.id }, 20000);
      const fields: Partial<WorksAmendment> = {};
      let bad: string | null = !requestKey ? 'request_key_required' : !kind ? 'invalid_kind' : !reason ? 'reason_required' : c.status !== 'active' ? 'contract_not_active' : null;
      if (!bad && kind === 'time') {
        const newEnd = validDay(body.newEndDay) ? body.newEndDay : null;
        if (!newEnd || newEnd <= c.endDay) bad = 'invalid_extension'; else { fields.newEndDay = newEnd; fields.extensionDays = daysBetween(c.endDay, newEnd); fields.deltaMinor = 0; }
      } else if (!bad && kind === 'quantity') {
        const item = c.items.find(i => i.code === code), q = intOf(body.quantity);
        if (!item || q === null || q < 1 || q > 1_000_000 || q === item.quantity) bad = 'invalid_quantity';
        else if (q < measuredBy(measurements, code)) bad = 'quantity_below_measured';
        else { fields.itemCode = code; fields.quantity = q; fields.deltaMinor = (q - item.quantity) * item.rateMinor; fields.extensionDays = 0; }
      } else if (!bad && kind === 'item') {
        const description = text(body.description, 3, 120), q = intOf(body.quantity), rate = toPaise(body.rate), unit = typeof body.unit === 'string' && unitLabels.some(([k]) => k === body.unit) ? body.unit : null;
        if (!itemCodePattern.test(code) || c.items.some(i => i.code === code) || !description || !unit || q === null || q < 1 || q > 1_000_000 || rate === null || rate < 1) bad = 'invalid_item';
        else { Object.assign(fields, { itemCode: code, description, unit, quantity: q, rateMinor: rate, deltaMinor: q * rate, extensionDays: 0 }); }
      }
      if (bad) return refuse(op, bad, bad === 'contract_not_active' ? 409 : 400, place, c.id, { field: bad });
      // Cumulative limits (TW-8) are checked at proposal against the approved amendments, and again at approval.
      const approved = (await store.find('worksAmendments', { contractId: c.id, status: 'approved' }, 500));
      const delta = approved.reduce((n, a) => n + a.deltaMinor, 0) + (fields.deltaMinor ?? 0), ext = approved.reduce((n, a) => n + a.extensionDays, 0) + (fields.extensionDays ?? 0);
      if (Math.abs(delta) * 100 > c.originalValueMinor * s.maxVariationPercent) return refuse(op, 'variation_limit_exceeded', 409, place, c.id, { limitPercent: s.maxVariationPercent });
      if (ext > s.maxExtensionDays) return refuse(op, 'extension_limit_exceeded', 409, place, c.id, { limitDays: s.maxExtensionDays });
      const print = fingerprint({ contract: c.id, kind, fields, reason });
      return guarded(op, place, c.id, async tx => {
        await activeIn(tx, c.institution, 'tenders');
        const [prior] = await tx.find('worksAmendments', { institution: c.institution, requestKey });
        if (prior) { if (fingerprint({ contract: prior.contractId, kind: prior.kind, fields: { ...fields }, reason: prior.reason }) !== print) throw new Refusal('request_key_reused', 409); return { amendment: prior, replayed: true }; }
        const f = await fresh(tx, c.id);
        active(f);
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, c.institution, 'AMD');
        const amendment: WorksAmendment = { id: randomUUID(), institution: c.institution, jurisdiction: c.jurisdiction, contractId: c.id, contractNumber: c.number, number, seq, requestKey: requestKey!, kind: kind!,
          deltaMinor: 0, extensionDays: 0, ...fields, reason: reason!, status: 'pending', pending: true, proposedBy: op.actor.personId, proposedAt: at, baseVersion: f.version, ...synthetic(op) };
        if (await tx.insert('worksAmendments', amendment) === 'duplicate') throw new Refusal('amendment_already_pending', 409);
        await tx.append(event(op, 'allowed', place, amendment.id, { ...facts(c), amendment: amendment.id, amendmentNumber: number, kind: kind!, deltaMinor: amendment.deltaMinor, extensionDays: amendment.extensionDays, reason: redactText(reason!) }));
        return { amendment, replayed: false };
      });
    },
    async decideAmendment(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.amendment.decide');
      const a = typeof body.amendment === 'string' && uuidPattern.test(body.amendment) ? await store.get('worksAmendments', body.amendment) : null;
      const own = isEoOwn(body, op.actor, a?.institution, a?.proposedBy);
      const { c, place, s } = await contractFor(op, a?.contractId ?? body.amendment, [P.award], () => ({ initiatorPersonId: own ? ownMark(op) : a?.proposedBy, amountMinor: (a ? 0 : 0) + (a?.deltaMinor ?? 0) + 0 }));
      void s;
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const reason = reasonOf(body) ?? (own ? eoOwnReason : null);
      if (!decision || !reason) return refuse(op, 'invalid_decision', 400, place, a!.id);
      // The sanctioner's instrument must cover the revised contract value (TW-8).
      const revised = c.valueMinor + a!.deltaMinor;
      const authority = decide(op, P.award, place, { caseId: c.workRef, initiatorPersonId: own ? ownMark(op) : a!.proposedBy, amountMinor: revised });
      if (!authority) return refuse(op, 'value_above_authority', 403, place, a!.id, { revisedMinor: revised });
      return guarded(op, place, a!.id, async tx => {
        await activeIn(tx, c.institution, 'tenders');
        const f = await fresh(tx, c.id);
        const settings = (await ctx.settingsOf(await ctx.templeOf(c.institution))).settings;
        const at = tx.now().toISOString();
        const decided = { status: decision === 'approve' ? 'approved' as const : 'rejected' as const, decision: { by: op.actor.personId, at, reason: reason!, authorityReference: authority.authorityReference ?? '' } };
        if (!await tx.update('worksAmendments', a!.id, { status: 'pending' }, decided, ['pending'])) throw new Refusal('amendment_already_decided', 409);
        let saved = f;
        if (decision === 'approve') {
          active(f);
          const earlier = await tx.find('worksAmendments', { contractId: c.id, status: 'approved' });
          const delta = earlier.reduce((n, x) => n + x.deltaMinor, 0) + a!.deltaMinor, ext = earlier.reduce((n, x) => n + x.extensionDays, 0) + a!.extensionDays;
          if (Math.abs(delta) * 100 > f.originalValueMinor * settings.maxVariationPercent) throw new Refusal('variation_limit_exceeded', 409, { limitPercent: settings.maxVariationPercent });
          if (ext > settings.maxExtensionDays) throw new Refusal('extension_limit_exceeded', 409, { limitDays: settings.maxExtensionDays });
          let items = f.items, endDay = f.endDay;
          if (a!.kind === 'time') endDay = a!.newEndDay!;
          else if (a!.kind === 'quantity') {
            const measured = measuredBy(await tx.find('worksMeasurements', { contractId: c.id }), a!.itemCode!);
            if (a!.quantity! < measured) throw new Refusal('quantity_below_measured', 409);
            items = f.items.map(i => i.code === a!.itemCode ? { ...i, quantity: a!.quantity! } : i);
          } else items = [...f.items, { code: a!.itemCode!, description: a!.description!, unit: a!.unit!, quantity: a!.quantity!, originalQuantity: 0, rateMinor: a!.rateMinor!, extra: true }];
          saved = await save(tx, f, { items, endDay, valueMinor: contractValue(items) }, 'amended', op.actor.personId, at, { amendment: a!.number });
        }
        await tx.append({ ...event(op, 'allowed', place, a!.id, { ...facts(c), amendment: a!.id, amendmentNumber: a!.number, kind: a!.kind, decision, deltaMinor: a!.deltaMinor, extensionDays: a!.extensionDays, proposedBy: a!.proposedBy,
          revisedMinor: revised, authorityReference: redactText(authority.authorityReference ?? ''), reason: redactText(reason!) }), action: 'works.amendment.' + decision });
        return { amendment: { ...a!, ...decided }, contract: saved };
      });
    },

    // ---- Milestones (TW-9). ----
    async progress(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.milestone.progress');
      const { c, place } = await contractFor(op, body.contract, [P.engineer]);
      const m = c.milestones.find(x => x.id === body.milestone), pct = intOf(body.progress), note = text(body.note, 5, 250);
      if (!m || pct === null || pct < 0 || pct > 100 || !note) return refuse(op, 'invalid_progress', 400, place, c.id);
      return guarded(op, place, c.id, async tx => {
        const f = await fresh(tx, c.id, versionOf(body));
        active(f);
        const cur = f.milestones.find(x => x.id === m.id)!;
        if (cur.status === 'certified') throw new Refusal('milestone_certified', 409);
        if (pct < cur.progress) throw new Refusal('progress_cannot_decrease', 409);
        const at = tx.now().toISOString();
        const saved = await save(tx, f, { milestones: f.milestones.map(x => x.id === m.id ? { ...x, progress: pct, progressBy: op.actor.personId, progressAt: at, progressNote: note! } : x) }, 'progress', op.actor.personId, at, { milestone: m.name, progress: pct });
        await tx.append(event(op, 'allowed', place, c.id, { ...facts(f), milestone: redactText(m.name), progress: pct, note: redactText(note!) }, 'works.milestone.progress'));
        return { contract: saved };
      });
    },
    async claim(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.milestone.claim');
      const { c, place } = await contractFor(op, body.contract, [P.contractor]);
      if (!ours(op, c)) return refuse(op, 'not_the_contractor', 403, place, c.id);
      const m = c.milestones.find(x => x.id === body.milestone);
      if (!m) return refuse(op, 'invalid_milestone', 400, place, c.id);
      return guarded(op, place, c.id, async tx => {
        const f = await fresh(tx, c.id, versionOf(body));
        active(f);
        const cur = f.milestones.find(x => x.id === m.id)!;
        if (cur.status !== 'open') throw new Refusal('milestone_not_open', 409, { status: cur.status });
        if (cur.progress < 100) throw new Refusal('progress_not_complete', 409, { progress: cur.progress });
        const at = tx.now().toISOString();
        const saved = await save(tx, f, { milestones: f.milestones.map(x => x.id === m.id ? { ...x, status: 'claimed' as const, claimedBy: op.actor.personId, claimedAt: at } : x) }, 'claimed', op.actor.personId, at, { milestone: m.name });
        await tx.append(event(op, 'allowed', place, c.id, { ...facts(f), milestone: redactText(m.name) }, 'works.milestone.claim'));
        return { contract: saved };
      });
    },
    async certifyMilestone(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.milestone.certify');
      const pre = typeof body.contract === 'string' && uuidPattern.test(body.contract) ? await store.get('worksContracts', body.contract) : null;
      const target = pre?.milestones.find(x => x.id === body.milestone);
      const own = isEoOwn(body, op.actor, pre?.institution, target?.progressBy);
      const { c, place } = await contractFor(op, body.contract, [P.certify], () => ({ initiatorPersonId: own ? ownMark(op) : target?.progressBy, amountMinor: Math.round((pre?.valueMinor ?? 0) * (target?.weight ?? 0) / 100) }));
      const m = c.milestones.find(x => x.id === body.milestone);
      const decision = body.decision === 'certify' || body.decision === 'return' ? body.decision : null, note = text(body.note, 5, 250) ?? (own ? eoOwnReason : null);
      if (!m || !decision || !note) return refuse(op, 'invalid_decision', 400, place, c.id);
      const authority = decide(op, P.certify, place, { caseId: c.workRef, initiatorPersonId: own ? ownMark(op) : m.progressBy, amountMinor: Math.round(c.valueMinor * m.weight / 100) });
      return guarded(op, place, c.id, async tx => {
        const f = await fresh(tx, c.id, versionOf(body));
        active(f);
        const cur = f.milestones.find(x => x.id === m.id)!;
        if (cur.status !== 'claimed') throw new Refusal('milestone_not_claimed', 409, { status: cur.status });
        const at = tx.now().toISOString();
        const next = decision === 'certify' ? { ...cur, status: 'certified' as const, certifiedBy: op.actor.personId, certifiedAt: at, authorityReference: authority?.authorityReference ?? '' }
          : { ...cur, status: 'open' as const, progress: Math.min(cur.progress, 90) };
        const saved = await save(tx, f, { milestones: f.milestones.map(x => x.id === m.id ? next : x) }, decision === 'certify' ? 'milestone_certified' : 'milestone_returned', op.actor.personId, at, { milestone: m.name });
        await tx.append(event(op, 'allowed', place, c.id, { ...facts(f), milestone: redactText(m.name), decision, weight: m.weight, progressBy: m.progressBy ?? '', authorityReference: redactText(authority?.authorityReference ?? ''), note: redactText(note!) },
          'works.milestone.' + (decision === 'certify' ? 'certify' : 'return')));
        return { contract: saved };
      });
    },

    // ---- Measurement book (TW-10). ----
    async measure(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.measurement.record');
      const { c, place } = await contractFor(op, body.contract, [P.engineer]);
      const requestKey = keyOf(body), item = c.items.find(i => i.code === String(body.itemCode ?? '').trim().toUpperCase());
      const q = intOf(body.quantity), day = validDay(body.day) ? body.day : null, location = text(body.location, 3, 100);
      const bad = !requestKey ? 'request_key_required' : !item ? 'invalid_item' : q === null || q < 1 ? 'invalid_quantity' : !day || day > istDay(op.at) || day < c.startDay ? 'invalid_day' : !location ? 'location_required' : null;
      if (bad) return refuse(op, bad, 400, place, c.id, { field: bad });
      const print = fingerprint({ c: c.id, code: item!.code, day, location, q });
      return guarded(op, place, c.id, async tx => {
        await activeIn(tx, c.institution, 'tenders');
        const [prior] = await tx.find('worksMeasurements', { institution: c.institution, requestKey });
        if (prior) { if (fingerprint({ c: prior.contractId, code: prior.itemCode, day: prior.day, location: prior.location, q: prior.quantity }) !== print) throw new Refusal('request_key_reused', 409); return { measurement: prior, replayed: true }; }
        const f = await fresh(tx, c.id);
        active(f);
        const fi = f.items.find(i => i.code === item!.code)!;
        const measured = measuredBy(await tx.find('worksMeasurements', { contractId: c.id }), fi.code);
        if (measured + q! > fi.quantity) throw new Refusal('exceeds_contract_quantity', 409, { item: fi.code, contractQuantity: fi.quantity, measured });
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, c.institution, 'MB');
        const m: WorksMeasurement = { id: randomUUID(), institution: c.institution, jurisdiction: c.jurisdiction, contractId: c.id, contractNumber: c.number, number, seq, requestKey: requestKey!, itemCode: fi.code,
          day: day!, location: location!, quantity: q!, rateMinor: fi.rateMinor, valueMinor: q! * fi.rateMinor, status: 'recorded', recordedBy: op.actor.personId, recordedAt: at, version: 1, history: [entry(op.actor.personId, at, 'recorded')], ...synthetic(op) };
        if (await tx.insert('worksMeasurements', m) === 'duplicate') throw new Refusal('request_key_reused', 409);
        await tx.append(event(op, 'allowed', place, m.id, { ...facts(c), measurement: m.id, measurementNumber: number, item: fi.code, quantity: q!, valueMinor: m.valueMinor, day: day! }, 'works.measurement.record'));
        return { measurement: m, replayed: false };
      });
    },
    async acknowledge(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.measurement.acknowledge');
      const m = typeof body.measurement === 'string' && uuidPattern.test(body.measurement) ? await store.get('worksMeasurements', body.measurement) : null;
      const { c, place } = await contractFor(op, m?.contractId ?? body.measurement, [P.contractor]);
      if (!ours(op, c)) return refuse(op, 'not_the_contractor', 403, place, c.id);
      return guarded(op, place, m!.id, async tx => {
        const at = tx.now().toISOString();
        const next = { status: 'acknowledged' as const, acknowledgedBy: op.actor.personId, acknowledgedAt: at, version: m!.version + 1, history: [...m!.history, entry(op.actor.personId, at, 'acknowledged')] };
        if (!await tx.update('worksMeasurements', m!.id, { status: 'recorded', version: m!.version }, next)) throw new Refusal('measurement_not_awaiting_acknowledgement', 409);
        await tx.append(event(op, 'allowed', place, m!.id, { ...facts(c), measurement: m!.id, measurementNumber: m!.number, quantity: m!.quantity }, 'works.measurement.acknowledge'));
        return { measurement: { ...m!, ...next } };
      });
    },
    async check(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.measurement.check');
      const m = typeof body.measurement === 'string' && uuidPattern.test(body.measurement) ? await store.get('worksMeasurements', body.measurement) : null;
      const own = isEoOwn(body, op.actor, m?.institution, m?.recordedBy);
      const { c, place, s } = await contractFor(op, m?.contractId ?? body.measurement, [P.certify], () => ({ initiatorPersonId: own ? ownMark(op) : m?.recordedBy, amountMinor: m?.valueMinor ?? 0 }));
      const outcome = body.outcome === 'certified' ? 'certified' as const : body.outcome === 'rejected' ? 'rejected' as const : null, note = text(body.note, 5, 250) ?? (own ? eoOwnReason : null);
      const certifiedQuantity = outcome === 'certified' ? (body.certifiedQuantity === undefined || body.certifiedQuantity === '' ? m!.quantity : intOf(body.certifiedQuantity)) : 0;
      if (!outcome || !note || certifiedQuantity === null || certifiedQuantity < 0 || certifiedQuantity > m!.quantity || (outcome === 'certified' && certifiedQuantity < 1)) return refuse(op, 'invalid_check', 400, place, m?.id);
      const authority = decide(op, P.certify, place, { caseId: c.workRef, initiatorPersonId: own ? ownMark(op) : m!.recordedBy, amountMinor: m!.valueMinor });
      return guarded(op, place, m!.id, async tx => {
        const f = await fresh(tx, c.id);
        active(f);
        const cur = await tx.get('worksMeasurements', m!.id);
        if (!cur) throw new Refusal('measurement_not_found', 404);
        if (s.contractorAcknowledges && cur.status !== 'acknowledged') throw new Refusal('acknowledgement_required', 409, { status: cur.status });
        if (!s.contractorAcknowledges && cur.status !== 'recorded' && cur.status !== 'acknowledged') throw new Refusal('measurement_already_checked', 409, { status: cur.status });
        const fi = f.items.find(i => i.code === cur.itemCode)!;
        const all = await tx.find('worksMeasurements', { contractId: c.id });
        if (outcome === 'certified' && certifiedBy(all, fi.code) + certifiedQuantity! > fi.quantity) throw new Refusal('exceeds_contract_quantity', 409, { item: fi.code, contractQuantity: fi.quantity });
        const at = tx.now().toISOString();
        const check = { by: op.actor.personId, at, outcome, note: note!, authorityReference: authority?.authorityReference ?? '' };
        const next = { status: outcome, certifiedQuantity: certifiedQuantity!, check, version: cur.version + 1, history: [...cur.history, entry(op.actor.personId, at, outcome)] };
        if (!await tx.update('worksMeasurements', cur.id, { status: cur.status, version: cur.version }, next)) throw new Retry();
        await tx.append(event(op, 'allowed', place, cur.id, { ...facts(c), measurement: cur.id, measurementNumber: cur.number, item: cur.itemCode, outcome, quantity: cur.quantity, certifiedQuantity: certifiedQuantity!,
          recordedBy: cur.recordedBy, authorityReference: redactText(authority?.authorityReference ?? ''), note: redactText(note!) }, 'works.measurement.' + (outcome === 'certified' ? 'certify' : 'reject')));
        return { measurement: { ...cur, ...next } as WorksMeasurement };
      });
    },

    // ---- Bills and payment (TW-11). ----
    async recordBill(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.bill.record');
      const { c, place, s } = await contractFor(op, body.contract, [P.billRecord]);
      const requestKey = keyOf(body), kind = body.kind === 'final' ? 'final' as const : 'running' as const;
      if (!requestKey) return refuse(op, 'request_key_required', 400, place, c.id);
      return guarded(op, place, c.id, async tx => {
        await activeIn(tx, c.institution, 'tenders');
        const [prior] = await tx.find('worksBills', { institution: c.institution, requestKey });
        if (prior) { if (prior.kind !== kind) throw new Refusal('request_key_reused', 409); return { bill: prior, replayed: true }; }
        const f = await fresh(tx, c.id);
        const all = await tx.find('worksMeasurements', { contractId: c.id });
        const bills = await tx.find('worksBills', { contractId: c.id });
        let measurementIds: string[] = [], gross = 0, retention = 0;
        if (kind === 'running') {
          active(f);
          const open = all.filter(m => m.status === 'certified');
          if (!open.length) throw new Refusal('nothing_to_bill', 409);
          measurementIds = open.map(m => m.id);
          gross = open.reduce((n, m) => n + (m.certifiedQuantity ?? 0) * m.rateMinor, 0);
          retention = percentOf(gross, s.retentionPercent);
        } else {
          if (f.status !== 'completed' || !f.completion) throw new Refusal('contract_not_completed', 409, { status: f.status });
          if (istDay(tx.now()) <= f.completion.dlpUntil) throw new Refusal('defect_liability_period_running', 409, { until: f.completion.dlpUntil });
          if (bills.some(b => b.kind === 'final' && b.status !== 'rejected')) throw new Refusal('final_bill_exists', 409);
          if ((await tx.find('worksDefects', { contractId: c.id })).some(d => d.status !== 'verified')) throw new Refusal('defects_open', 409);
          if (bills.some(b => b.kind === 'running' && !['paid', 'rejected'].includes(b.status))) throw new Refusal('running_bills_unsettled', 409);
          gross = bills.filter(b => b.kind === 'running' && b.status === 'paid').reduce((n, b) => n + b.retentionMinor, 0);
          if (gross <= 0) throw new Refusal('no_retention_held', 409);
        }
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, c.institution, 'WB');
        const px = kind === 'running' ? await procurementLink(tx, c.institution) : null;
        const tax = px?.worksTaxOnBills ? { gstPercent: px.gstWorksPercent, gstMinor: pct(gross, px.gstWorksPercent), tdsPercent: px.tdsWorksPercent, tdsMinor: pct(gross, px.tdsWorksPercent), payableMinor: 0, mapVersion: procurementMapVersion } : undefined;
        if (tax) tax.payableMinor = gross - retention + tax.gstMinor - tax.tdsMinor;
        const bill: WorksBill = { id: randomUUID(), institution: c.institution, jurisdiction: c.jurisdiction, contractId: c.id, contractNumber: c.number, vendorName: c.vendorName, number, seq, requestKey: requestKey!, kind,
          measurementIds, grossMinor: gross, retentionMinor: retention, netMinor: gross - retention, ...(tax ? { tax } : {}), status: 'recorded', recordedBy: op.actor.personId, recordedAt: at, version: 1, history: [entry(op.actor.personId, at, 'recorded')], ...synthetic(op) };
        if (await tx.insert('worksBills', bill) === 'duplicate') throw new Refusal('request_key_reused', 409);
        for (const id of measurementIds) {
          const m = all.find(x => x.id === id)!;
          if (!await tx.update('worksMeasurements', id, { status: 'certified', version: m.version }, { status: 'billed', billId: bill.id, version: m.version + 1, history: [...m.history, entry(op.actor.personId, at, 'billed', { bill: number })] })) throw new Retry();
        }
        await tx.append(event(op, 'allowed', place, bill.id, { ...facts(c), bill: bill.id, billNumber: number, kind, measurements: measurementIds.length, grossMinor: gross, retentionMinor: retention, netMinor: bill.netMinor,
          ...(tax ? { gstMinor: tax.gstMinor, tdsMinor: tax.tdsMinor, payableMinor: tax.payableMinor } : {}) }, 'works.bill.record'));
        return { bill, replayed: false };
      });
    },
    async decideBill(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.bill.decide');
      const b = typeof body.bill === 'string' && uuidPattern.test(body.bill) ? await store.get('worksBills', body.bill) : null;
      const own = isEoOwn(body, op.actor, b?.institution, b?.recordedBy);
      const { c, place, s } = await contractFor(op, b?.contractId ?? body.bill, [P.billApprove], () => ({ initiatorPersonId: own ? ownMark(op) : b?.recordedBy, amountMinor: b?.netMinor ?? 0 }));
      const decision = body.decision === 'approve' ? 'approve' as const : body.decision === 'reject' ? 'reject' as const : null, reason = reasonOf(body) ?? (own ? eoOwnReason : null);
      if (!decision || !reason) return refuse(op, 'invalid_decision', 400, place, b!.id);
      if (!own && s.billIndependentApproval && b!.recordedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, b!.id);
      const authority = decide(op, P.billApprove, place, { caseId: c.workRef, initiatorPersonId: own ? ownMark(op) : b!.recordedBy, amountMinor: b!.netMinor });
      return guarded(op, place, b!.id, async tx => {
        const at = tx.now().toISOString();
        const d = { by: op.actor.personId, at, outcome: decision === 'approve' ? 'approved' as const : 'rejected' as const, reason: reason!, authorityReference: authority?.authorityReference ?? '' };
        const next = { status: decision === 'approve' ? 'approved' as const : 'rejected' as const, decision: d, version: b!.version + 1, history: [...b!.history, entry(op.actor.personId, at, decision === 'approve' ? 'approved' : 'rejected')] };
        if (!await tx.update('worksBills', b!.id, { status: 'recorded', version: b!.version }, next)) throw new Refusal('bill_already_decided', 409);
        if (decision === 'approve' && pctx && (await procurementLink(tx, b!.institution))?.postToJournal) {
          const src = { institution: b!.institution, jurisdiction: b!.jurisdiction, id: b!.id, number: b!.number, synthetic: b!.synthetic };
          const refs = { contract: c.number, kind: b!.kind };
          if (b!.kind === 'final') await pctx.post(tx, src, 'works-bill|' + b!.id, 'works_retention_release', [['retention', b!.grossMinor, 0], ['payables', 0, b!.grossMinor]], op.actor.personId, tx.now(), refs);
          else await pctx.post(tx, src, 'works-bill|' + b!.id, 'works_bill', [['worksCapital', b!.grossMinor, 0], ['gstInput', b!.tax?.gstMinor ?? 0, 0], ['payables', 0, payableOf(b!)],
            ['retention', 0, b!.retentionMinor], ['tdsPayable', 0, b!.tax?.tdsMinor ?? 0]], op.actor.personId, tx.now(), refs);
        }
        if (decision === 'reject') for (const id of b!.measurementIds) {
          const m = await tx.get('worksMeasurements', id);
          if (m && m.billId === b!.id) await tx.update('worksMeasurements', id, { status: 'billed', version: m.version }, { status: 'certified', version: m.version + 1, history: [...m.history, entry(op.actor.personId, at, 'unbilled', { bill: b!.number })] }, ['billId']);
        }
        await tx.append(event(op, 'allowed', place, b!.id, { ...facts(c), bill: b!.id, billNumber: b!.number, decision, netMinor: b!.netMinor, recordedBy: b!.recordedBy, authorityReference: redactText(d.authorityReference), reason: redactText(reason!) },
          'works.bill.' + decision));
        return { bill: { ...b!, ...next } as WorksBill };
      });
    },
    // Payment release through the payout seam (a local simulator; idempotent by bill id). A failure leaves the bill approved for a retry.
    async release(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.bill.release');
      const b = typeof body.bill === 'string' && uuidPattern.test(body.bill) ? await store.get('worksBills', body.bill) : null;
      const { c, place } = await contractFor(op, b?.contractId ?? body.bill, [P.billRelease]);
      if (!options.payout) return refuse(op, 'payout_not_configured', 409, place, b!.id);
      if (!['approved', 'payout_failed'].includes(b!.status)) return refuse(op, 'bill_not_approved', 409, place, b!.id, { status: b!.status });
      let outcome: { ok: true; reference: string } | { ok: false; error: string };
      try { outcome = { ok: true, reference: (await options.payout.pay({ key: b!.id, amountMinor: payableOf(b!), currency: 'INR', payee: `${c.vendorName} (${c.number})`, narration: `Works bill ${b!.number}` })).reference }; }
      catch (e) { outcome = { ok: false, error: String((e as Error).message).slice(0, 80) }; }
      return guarded(op, place, b!.id, async tx => {
        const cur = await tx.get('worksBills', b!.id);
        if (!cur || !['approved', 'payout_failed'].includes(cur.status)) throw new Refusal('bill_not_approved', 409);
        const at = tx.now().toISOString();
        const attempts = (cur.payout?.attempts ?? 0) + 1;
        const next = outcome.ok ? { status: 'paid' as const, payout: { releasedBy: op.actor.personId, releasedAt: at, attempts, reference: outcome.reference, paidAt: at } }
          : { status: 'payout_failed' as const, payout: { releasedBy: op.actor.personId, releasedAt: at, attempts, lastError: outcome.error } };
        const set = { ...next, version: cur.version + 1, history: [...cur.history, entry(op.actor.personId, at, outcome.ok ? 'paid' : 'payout_failed')] };
        if (!await tx.update('worksBills', cur.id, { status: cur.status, version: cur.version }, set)) throw new Retry();
        if (outcome.ok && pctx && (await procurementLink(tx, cur.institution))?.postToJournal && (await tx.find('procJournal', { institution: cur.institution, sourceKey: 'works-bill|' + cur.id })).length)
          await pctx.post(tx, { institution: cur.institution, jurisdiction: cur.jurisdiction, id: cur.id, number: cur.number, synthetic: cur.synthetic }, 'works-payment|' + cur.id, 'works_payment',
            [['payables', payableOf(cur), 0], ['bank', 0, payableOf(cur)]], op.actor.personId, tx.now(), { contract: c.number, reference: outcome.reference });
        await tx.append(event(op, 'allowed', place, cur.id, { ...facts(c), bill: cur.id, billNumber: cur.number, netMinor: cur.netMinor, payableMinor: payableOf(cur), attempt: attempts, ...(outcome.ok ? { reference: outcome.reference } : { error: outcome.error }) },
          'works.bill.' + (outcome.ok ? 'pay' : 'payout_failed')));
        return { bill: { ...cur, ...set } as WorksBill };
      });
    },

    // ---- Completion, defect liability and closure (TW-12). ----
    async complete(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.contract.complete');
      const { c, place, s } = await contractFor(op, body.contract, [P.certify], () => ({ initiatorPersonId: 'completion', amountMinor: 0 }));
      const note = text(body.note, 5, 250);
      if (!note) return refuse(op, 'note_required', 400, place, c.id);
      const authority = decide(op, P.certify, place, { caseId: c.workRef, initiatorPersonId: 'completion', amountMinor: c.valueMinor });
      if (!authority) return refuse(op, 'value_above_authority', 403, place, c.id, { valueMinor: c.valueMinor });
      return guarded(op, place, c.id, async tx => {
        const f = await fresh(tx, c.id, versionOf(body));
        active(f);
        const open = f.milestones.filter(m => m.status !== 'certified');
        if (open.length) throw new Refusal('milestones_not_certified', 409, { open: open.length });
        const waiting = (await tx.find('worksMeasurements', { contractId: c.id })).filter(m => m.status === 'recorded' || m.status === 'acknowledged');
        if (waiting.length) throw new Refusal('measurements_awaiting_check', 409, { waiting: waiting.length });
        const at = tx.now().toISOString(), day = istDay(tx.now());
        const completion = { by: op.actor.personId, at, day, note: note!, authorityReference: authority.authorityReference ?? '', dlpUntil: addDays(day, s.dlpDays) };
        const saved = await save(tx, f, { status: 'completed', completion }, 'completed', op.actor.personId, at);
        await tx.append(event(op, 'allowed', place, c.id, { ...facts(f), valueMinor: f.valueMinor, dlpUntil: completion.dlpUntil, authorityReference: redactText(completion.authorityReference), note: redactText(note!) }, 'works.contract.complete'));
        return { contract: saved };
      });
    },
    async close(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.contract.close');
      const { c, place } = await contractFor(op, body.contract, [P.certify], () => ({ initiatorPersonId: 'closure', amountMinor: 0 }));
      const note = text(body.note, 5, 250);
      if (!note) return refuse(op, 'note_required', 400, place, c.id);
      return guarded(op, place, c.id, async tx => {
        const f = await fresh(tx, c.id, versionOf(body));
        if (f.status !== 'completed' || !f.completion) throw new Refusal('contract_not_completed', 409, { status: f.status });
        if (istDay(tx.now()) <= f.completion.dlpUntil) throw new Refusal('defect_liability_period_running', 409, { until: f.completion.dlpUntil });
        const bills = await tx.find('worksBills', { contractId: c.id });
        if ((await tx.find('worksDefects', { contractId: c.id })).some(d => d.status !== 'verified')) throw new Refusal('defects_open', 409);
        const held = bills.filter(b => b.kind === 'running' && b.status === 'paid').reduce((n, b) => n + b.retentionMinor, 0);
        if (bills.some(b => !['paid', 'rejected'].includes(b.status))) throw new Refusal('bills_unsettled', 409);
        if (held > 0 && !bills.some(b => b.kind === 'final' && b.status === 'paid')) throw new Refusal('retention_not_released', 409, { heldMinor: held });
        const at = tx.now().toISOString();
        const saved = await save(tx, f, { status: 'closed', closure: { by: op.actor.personId, at, note: note! } }, 'closed', op.actor.personId, at);
        await tx.append(event(op, 'allowed', place, c.id, { ...facts(f), retentionHeldMinor: held }, 'works.contract.close'));
        return { contract: saved };
      });
    },

    // ---- Reads. ----
    async contractView(session: string, id: string) {
      const op = await operation(session, 'works.contract.read');
      const c = uuidPattern.test(id) ? await store.get('worksContracts', id) : null;
      const place = c ? placeOf(c) : null;
      const readerOk = !!c && [P.draft, P.route, P.sanction, 'temple.operations.read', P.engineer, P.certify, P.billRecord, P.billApprove, P.billRelease].some(p => can(op, p, place!, { ...core.readAs(op), caseId: c.workRef }));
      const caseOk = !!c && [P.evaluate, P.award].some(p => can(op, p, place!, { caseId: c.workRef, ...core.readAs(op) }));
      const contractorOk = !!c && grantedPermissions(op.actor.assignment ?? { permissions: [], role: '' } as never).includes(P.contractor) && ours(op, c) && current(op.actor.assignment!, op.at);
      if (!c || !(readerOk || caseOk || contractorOk)) return refuse(op, 'permission_denied', 403, place ?? undefined, id.slice(0, 64));
      const temple = await ctx.templeOf(c.institution);
      const [eff, measurements, bills, amendments, tender] = await Promise.all([ctx.settingsOf(temple), store.find('worksMeasurements', { contractId: c.id }, 20000), store.find('worksBills', { contractId: c.id }, 2000),
        store.find('worksAmendments', { contractId: c.id }, 500), store.get('tenders', c.tenderId)]);
      const s = eff.settings;
      const ids = new Set([c.id, ...measurements.map(m => m.id), ...bills.map(b => b.id), ...amendments.map(a => a.id)]);
      const x = { caseId: c.workRef, workOrderId: c.workRef };
      // Records this person holds the power for but not at this amount (above their limit): the Executive Officer decides them. By record id.
      const over = (permission: string, initiatorPersonId: string | undefined, amountMinor: number) => !!initiatorPersonId && initiatorPersonId !== op.actor.personId
        && can(op, permission, place!, { ...x, initiatorPersonId, amountMinor: 0 }) && !can(op, permission, place!, { ...x, initiatorPersonId, amountMinor });
      const above = [
        ...c.milestones.filter(m => m.status === 'claimed' && over(P.certify, m.progressBy, Math.round(c.valueMinor * m.weight / 100))).map(m => m.id),
        ...measurements.filter(m => ['recorded', 'acknowledged'].includes(m.status) && over(P.certify, m.recordedBy, m.valueMinor)).map(m => m.id),
        ...bills.filter(b => b.status === 'recorded' && over(P.billApprove, b.recordedBy, b.netMinor)).map(b => b.id),
        ...amendments.filter(a => a.status === 'pending' && over(P.award, a.proposedBy, c.valueMinor + a.deltaMinor)).map(a => a.id),
        ...(c.status === 'draft' && over(P.award, c.draftedBy, c.valueMinor) ? ['execute:' + c.id] : []),
        ...(c.status === 'active' && over(P.certify, 'completion', c.valueMinor) ? ['complete:' + c.id] : []),
      ];
      await store.record(event(op, 'allowed', place!, c.id, { ...facts(c) }, 'works.contract.read'));
      return { contract: c, tender, measurements: measurements.sort((a, b) => a.seq - b.seq), bills: bills.sort((a, b) => a.seq - b.seq), amendments: amendments.sort((a, b) => a.seq - b.seq), settings: s, today: istDay(op.at), personId: op.actor.personId,
        delayed: delayedMilestones(c, istDay(op.at), s.delayGraceDays).map(m => m.id), mode: readerOk ? 'temple' as const : caseOk ? 'case' as const : 'contractor' as const,
        above, reconciliation: reconcileContract(c, measurements, bills, amendments, s.retentionPercent), roster: await people(temple, op.at, c.workRef),
        can: { draft: can(op, P.draft, place!), award: can(op, P.award, place!, { ...x, ...core.readAs(op) }), engineer: can(op, P.engineer, place!), certify: can(op, P.certify, place!, { ...x, ...core.readAs(op) }),
          billRecord: can(op, P.billRecord, place!), billApprove: can(op, P.billApprove, place!, core.readAs(op)), billRelease: can(op, P.billRelease, place!), contractor: contractorOk },
        events: readerOk ? await ctx.lineageEvents(c.institution, ids) : null };
    },
  };
  // EO's own request (src/eo-own.ts): a bill or a contract change the Executive Officer records or proposes is approved at once, marked.
  const own = async (session: string, institution: string, by: string | undefined) => {
    const actor = (await core.operation(session, 'works.auto')).actor;
    return isEoOwn({ auto: true }, actor, institution, by);
  };
  return { ...works,
    async recordBill(session: string, body: Record<string, unknown>) {
      const r = await works.recordBill(session, body);
      const b = (r as { bill?: { id: string; status: string; institution: string; recordedBy: string }; replayed?: boolean }).bill;
      if (b && b.status === 'recorded' && !(r as { replayed?: boolean }).replayed) { const d = await autoApprove(await own(session, b.institution, b.recordedBy), () => works.decideBill(session, { bill: b.id, decision: 'approve', auto: true })); if (d) return { ...r, ...d } as typeof r; }
      return r;
    },
    async proposeAmendment(session: string, body: Record<string, unknown>) {
      const r = await works.proposeAmendment(session, body);
      const a = (r as { amendment?: { id: string; status: string; institution: string; proposedBy: string } }).amendment;
      if (a && a.status === 'pending' && !(r as { replayed?: boolean }).replayed) { const d = await autoApprove(await own(session, a.institution, a.proposedBy), () => works.decideAmendment(session, { amendment: a.id, decision: 'approve', auto: true })); if (d) return { ...r, ...d } as typeof r; }
      return r;
    } };
}
export type Works = ReturnType<typeof makeWorks>;
export { flag };
void (null as unknown as Place);
