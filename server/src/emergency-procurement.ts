// Phase 7 round 2: emergency procurement under a PROVISIONAL policy (ChatGPT: enabled only at a disposable temple until the department confirms thresholds; the golden temple keeps it disabled).
// This is not a statutory exemption. A temple has a policy record that is switched on only by a different, higher authority than the person who proposed it (the District Commissioner decides the
// temple's policy). With a policy on: a buyer raises an emergency purchase with a reason and a vendor; paper evidence (a file) must be attached before anyone decides; within the Executive Officer's
// limit the EO decides, above it (or when several purchases from the same vendor in the window add up past it, a split purchase) the District Commissioner decides; the raiser never decides; and a
// subsequent review by a finance reviewer who neither raised nor approved it is mandatory by a deadline. While a review is overdue the temple cannot raise another emergency purchase.
import { randomUUID } from 'node:crypto';
import type { FundAccess } from './fund-core.ts';
import { Refusal, Retry, hospitalityCore, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { EmergencyPolicy, EmergencyPurchase, HospitalityStore } from './hospitality-store.ts';
import { procurementPermissions } from './procurement.ts';
import { toPaise } from './fund-policy.ts';
import { istDay } from './settlement.ts';

const P = procurementPermissions;
const DC = 'registry.approve';
const day = (iso: string, plus: number) => istDay(new Date(new Date(iso).getTime() + plus * 86_400_000));

export function makeEmergencyProcurement(store: HospitalityStore, access: FundAccess, options: HospitalityOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, placeOf, synthetic, activeIn, decide, reasonFor } = core;
  const myTemple = async (op: Awaited<ReturnType<typeof operation>>) => {
    const institution = op.actor.assignment?.institution;
    return institution ? options.registry.temple(institution) : null;
  };
  const policyOf = async (institution: string): Promise<EmergencyPolicy | null> => (await store.find('emergencyPolicies', { institution }, 5)).find(p => p.status === 'approved') ?? null;
  return {
    // The EO (a holder of the approve permission) proposes the temple's emergency policy: limits and review days. It does nothing until the District Commissioner approves it.
    async proposePolicy(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.emergency.policy.propose');
      const temple = await myTemple(op); if (!temple) return refuse(op, 'assignment_required', 403);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction };
      await require(op, [P.approve], place, temple.id, core.readAs(op));
      const eoLimit = toPaise(body.eoLimit), dcLimit = toPaise(body.dcLimit), reviewDays = Number(body.reviewDays), windowDays = Number(body.splitWindowDays), reason = text(body.reason, 5, 250);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const invalid = !requestKey ? 'request_key_required' : eoLimit === null || eoLimit <= 0 ? 'invalid_limit' : dcLimit === null || dcLimit < eoLimit ? 'invalid_limit' : !Number.isInteger(reviewDays) || reviewDays < 0 || reviewDays > 60 ? 'invalid_review_days'
        : !Number.isInteger(windowDays) || windowDays < 1 || windowDays > 60 ? 'invalid_window' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      return guarded(op, place, temple.id, async tx => {
        await activeIn(tx, temple.id, 'procurement');
        const [again] = await tx.find('emergencyPolicies', { institution: temple.id, requestKey: requestKey! });
        if (again) { if (again.proposedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409); return { policy: again, replayed: true }; }
        if ((await tx.find('emergencyPolicies', { institution: temple.id })).some(p => p.status === 'proposed')) throw new Refusal('policy_already_proposed', 409);
        const at = tx.now().toISOString();
        const policy: EmergencyPolicy = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, requestKey: requestKey!, status: 'proposed', eoLimitMinor: eoLimit!, dcLimitMinor: dcLimit!, reviewDays, splitWindowDays: windowDays,
          provisional: true, reason: reason!, proposedBy: op.actor.personId, proposedAt: at, version: 1, ...synthetic(op) };
        if (await tx.insert('emergencyPolicies', policy) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, policy.id, { eoLimitMinor: eoLimit!, dcLimitMinor: dcLimit!, reviewDays, windowDays }));
        return { policy, replayed: false };
      });
    },
    // The District Commissioner approves or rejects the proposal (a different person from the proposer). Approving replaces any earlier approved policy.
    async decidePolicy(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.emergency.policy.decide');
      const pol0 = typeof body.policy === 'string' && uuidPattern.test(body.policy) ? await store.get('emergencyPolicies', body.policy) : null;
      const temple = pol0 ? await options.registry.temple(pol0.institution) : null;
      if (!pol0 || !temple) return refuse(op, 'not_found', 404);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction }, state = { id: temple.stateScope, jurisdiction: temple.jurisdiction };
      const authority = decide(op, DC, state, { initiatorPersonId: pol0.proposedBy, amountMinor: 0 });
      if (!authority) return refuse(op, pol0.proposedBy === op.actor.personId ? 'self_review_refused' : reasonFor(op, [DC], state), 403, place, pol0.id);
      const outcome = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null, reason = text(body.reason, 5, 250);
      if (!outcome || !reason) return refuse(op, !outcome ? 'invalid_decision' : 'reason_required', 400, place, pol0.id);
      return guarded(op, place, pol0.id, async tx => {
        const pol = (await tx.get('emergencyPolicies', pol0.id))!;
        if (pol.status !== 'proposed') throw new Refusal('policy_not_pending', 409);
        const at = tx.now().toISOString();
        if (outcome === 'approved') for (const old of (await tx.find('emergencyPolicies', { institution: pol.institution })).filter(p => p.status === 'approved')) await tx.update('emergencyPolicies', old.id, { version: old.version }, { status: 'superseded', version: old.version + 1 });
        if (!await tx.update('emergencyPolicies', pol.id, { version: pol.version }, { status: outcome, decidedBy: op.actor.personId, decidedAt: at, decisionReason: reason, authorityReference: authority.authorityReference ?? '', version: pol.version + 1 })) throw new Retry();
        await tx.append(event(op, 'allowed', place, pol.id, { outcome, reason, authorityReference: authority.authorityReference ?? '' }));
        return { policy: { ...pol, status: outcome } };
      });
    },
    async raise(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.emergency.raise');
      const temple = await myTemple(op); if (!temple) return refuse(op, 'assignment_required', 403);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction };
      const policy = await policyOf(temple.id);
      if (!policy) return refuse(op, 'emergency_procurement_disabled', 409, place, temple.id, { reason: 'No emergency procurement policy has been approved for this temple. Use the normal purchase request.' });
      await require(op, [P.buyer], place, temple.id);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const item = text(body.item, 3, 120), vendor = text(body.vendor, 3, 80), reason = text(body.reason, 10, 300), amount = toPaise(body.amount);
      const invalid = !requestKey ? 'request_key_required' : !item ? 'invalid_item' : !vendor ? 'vendor_required' : !reason ? 'reason_required' : amount === null || amount <= 0 ? 'invalid_amount' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      if (amount! > policy.dcLimitMinor) return refuse(op, 'above_emergency_ceiling', 409, place, temple.id, { ceilingMinor: policy.dcLimitMinor });
      return guarded(op, place, temple.id, async tx => {
        await activeIn(tx, temple.id, 'procurement');
        const [again] = await tx.find('emergencyPurchases', { institution: temple.id, requestKey: requestKey! });
        if (again) { if (again.raisedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409); return { purchase: again, replayed: true }; }
        const all = await tx.find('emergencyPurchases', { institution: temple.id }), today = istDay(tx.now());
        if (all.some(x => x.status === 'approved' && !x.review && x.reviewDueOn < today)) throw new Refusal('emergency_review_overdue', 409);
        const since = day(tx.now().toISOString(), -policy.splitWindowDays);
        const same = all.filter(x => x.status !== 'rejected' && x.vendor.toLowerCase() === vendor!.toLowerCase() && x.raisedAt.slice(0, 10) >= since);
        const aggregate = same.reduce((n, x) => n + x.amountMinor, 0) + amount!, split = aggregate > policy.eoLimitMinor && amount! <= policy.eoLimitMinor;
        const route = amount! > policy.eoLimitMinor || aggregate > policy.eoLimitMinor ? 'dc' as const : 'eo' as const;
        const seq = await tx.nextNumber(temple.id, 'EMERGENCY-PUR'), at = tx.now().toISOString();
        const purchase: EmergencyPurchase = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: `${temple.registryCode}/EMG/${String(seq).padStart(5, '0')}`, requestKey: requestKey!, policyId: policy.id,
          item: item!, vendor: vendor!, reason: reason!, amountMinor: amount!, aggregateMinor: aggregate, route, splitSuspected: split, status: 'pending', raisedBy: op.actor.personId, raisedAt: at, reviewDueOn: '', version: 1, ...synthetic(op) };
        if (await tx.insert('emergencyPurchases', purchase) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, purchase.id, { number: purchase.number, amountMinor: amount!, route, splitSuspected: split, aggregateMinor: aggregate }));
        return { purchase, replayed: false };
      });
    },
    async decide(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.emergency.decide');
      const p0 = typeof body.purchase === 'string' && uuidPattern.test(body.purchase) ? await store.get('emergencyPurchases', body.purchase) : null;
      const temple = p0 ? await options.registry.temple(p0.institution) : null;
      if (!p0 || !temple) return refuse(op, 'not_found', 404);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction }, state = { id: temple.stateScope, jurisdiction: temple.jurisdiction };
      if (p0.raisedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, p0.id);
      // within the EO's limit the temple's approver decides; above it only the District Commissioner does
      const authority = p0.route === 'dc' ? decide(op, DC, state, { initiatorPersonId: p0.raisedBy, amountMinor: 0 }) : decide(op, P.approve, place, { initiatorPersonId: p0.raisedBy, amountMinor: p0.amountMinor });
      if (!authority) return refuse(op, reasonFor(op, [p0.route === 'dc' ? DC : P.approve], p0.route === 'dc' ? state : place), 403, place, p0.id);
      const outcome = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null, reason = text(body.reason, 5, 250);
      if (!outcome || !reason) return refuse(op, !outcome ? 'invalid_decision' : 'reason_required', 400, place, p0.id);
      return guarded(op, place, p0.id, async tx => {
        const p = (await tx.get('emergencyPurchases', p0.id))!;
        if (p.status !== 'pending') throw new Refusal('emergency_not_pending', 409);
        if (outcome === 'approved' && !(await store.find('quotationFiles', { institution: p.institution, quoteId: p.id }, 5)).length) throw new Refusal('evidence_missing', 409);
        const policy = (await tx.get('emergencyPolicies', p.policyId))!, at = tx.now().toISOString();
        const set = { status: outcome, decidedBy: op.actor.personId, decidedAt: at, decisionReason: reason, authorityReference: authority.authorityReference ?? '', reviewDueOn: outcome === 'approved' ? day(at, policy.reviewDays) : '', version: p.version + 1 };
        if (!await tx.update('emergencyPurchases', p.id, { version: p.version }, set, ['pending'])) throw new Retry();
        await tx.append(event(op, 'allowed', place, p.id, { number: p.number, outcome, route: p.route, reviewDueOn: set.reviewDueOn, reason, authorityReference: set.authorityReference }));
        return { purchase: { ...p, ...set } };
      });
    },
    // The mandatory subsequent review: a second approver or finance reviewer (neither the buyer nor the one who decided it) says whether the purchase was justified.
    async review(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.emergency.review');
      const p0 = typeof body.purchase === 'string' && uuidPattern.test(body.purchase) ? await store.get('emergencyPurchases', body.purchase) : null;
      const temple = p0 ? await options.registry.temple(p0.institution) : null;
      if (!p0 || !temple) return refuse(op, 'not_found', 404);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction };
      // A second approver or finance reviewer of the temple; or the District Commissioner, who is outside the temple's own chain and can always review.
      const state = { id: temple.stateScope, jurisdiction: temple.jurisdiction };
      if (!decide(op, DC, state, { initiatorPersonId: p0.raisedBy, amountMinor: 0 })) await require(op, [P.invoiceApprove, P.approve], place, p0.id, core.readAs(op));
      if ([p0.raisedBy, p0.decidedBy].includes(op.actor.personId)) return refuse(op, 'self_review_refused', 403, place, p0.id);
      const finding = body.finding === 'justified' || body.finding === 'not_justified' ? body.finding : null, reason = text(body.reason, 5, 250);
      if (!finding || !reason) return refuse(op, !finding ? 'invalid_finding' : 'reason_required', 400, place, p0.id);
      return guarded(op, place, p0.id, async tx => {
        const p = (await tx.get('emergencyPurchases', p0.id))!;
        if (p.status !== 'approved') throw new Refusal('emergency_not_approved', 409);
        if (p.review) throw new Refusal('already_reviewed', 409);
        const at = tx.now().toISOString(), review = { by: op.actor.personId, at, finding: finding as 'justified' | 'not_justified', reason: reason!, late: istDay(tx.now()) > p.reviewDueOn };
        if (!await tx.update('emergencyPurchases', p.id, { version: p.version }, { review, version: p.version + 1 })) throw new Retry();
        await tx.append(event(op, 'allowed', place, p.id, { number: p.number, finding, late: review.late, reason }));
        return { purchase: { ...p, review } };
      });
    },
    // The District Commissioner's inbox: policies proposed and above-limit purchases waiting, only for temples this person has authority over.
    async ministryBoard(session: string) {
      const op = await operation(session, 'procurement.emergency.ministry.read');
      const today = istDay(op.at), out: { temple: string; templeId: string; policies: EmergencyPolicy[]; purchases: (EmergencyPurchase & { files: number; overdue: boolean })[] }[] = [];
      const [policies, purchases] = await Promise.all([store.find('emergencyPolicies', { status: 'proposed' }, 500), Promise.all([store.find('emergencyPurchases', { status: 'pending' }, 1000), store.find('emergencyPurchases', { status: 'approved' }, 2000)]).then(([a, b]) => [...a, ...b])]);
      for (const id of [...new Set([...policies.map(x => x.institution), ...purchases.map(x => x.institution)])]) {
        const t = await options.registry.temple(id); if (!t) continue;
        const state = { id: t.stateScope, jurisdiction: t.jurisdiction };
        if (!decide(op, DC, state, { initiatorPersonId: 'read-only:' + op.actor.personId, amountMinor: 0 })) continue;
        const mine = purchases.filter(x => x.institution === id && ((x.status === 'pending' && x.route === 'dc') || (x.status === 'approved' && !x.review)));
        out.push({ temple: t.name, templeId: id, policies: policies.filter(x => x.institution === id), purchases: await Promise.all(mine.map(async x => ({ ...x, files: (await store.find('quotationFiles', { institution: id, quoteId: x.id }, 10)).length, overdue: x.status === 'approved' && !x.review && x.reviewDueOn < today }))) });
      }
      await store.record(event(op, 'allowed', { id: op.actor.assignment?.institution ?? 'none' } as never, 'emergency-inbox', { temples: out.length }));
      return { temples: out, personId: op.actor.personId };
    },
    async board(institution: string, today: string) {
      const [policies, purchases] = await Promise.all([store.find('emergencyPolicies', { institution }, 50), store.find('emergencyPurchases', { institution }, 500)]);
      return { policies: policies.sort((a, b) => b.proposedAt.localeCompare(a.proposedAt)), purchases: purchases.sort((a, b) => b.raisedAt.localeCompare(a.raisedAt)).map(x => ({ ...x, overdue: x.status === 'approved' && !x.review && x.reviewDueOn < today })) };
    },
  };
}
export type EmergencyProcurement = ReturnType<typeof makeEmergencyProcurement>;
