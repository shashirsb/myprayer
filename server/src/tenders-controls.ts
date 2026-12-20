// E-procurement controls (pre-GCP batch 4, M16-03). Verified first against Module 16: retender on low competition (a refusal, TW-3), the defect
// liability period before the final bill and closure (TW-12), the earnest money amount at bid time (TW-3) and the performance security amount at
// contract drafting (TW-7) already exist. Built here for the gaps (PX-11):
//   clarifications  bidders ask until a set number of days before the due time; the officer answers; every answer is published to all bidders
//                   and to the public notice without naming who asked (a scope change also needs a corrigendum, linked by the answer)
//   challenges      a bidder's own staff challenge the award within the standstill days; no contract is drafted while one is open; decided by a
//                   procurement sanctioner bound to the tender who neither drafted, sanctioned nor signed the award; upheld cancels the tender
//   securities      earnest money of the unsuccessful bidders released after the award (accountant); forfeited with a reason (sanctioner of the
//                   tender); the performance security recorded with a validity that must cover the defect liability period, released only
//                   after closure with no defect open
//   retender        a cancelled tender is re-issued as a new draft (new code) linked both ways
//   warranty        defects reported by the engineer during the defect liability period, rectified by the contractor's staff, verified by a
//                   works certifier (not the reporter); the final bill and the closure are refused while any defect is open (src/works.ts)
import { singleLineActor } from './approval-line.ts';
import { caseRefs } from './roles.ts';
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import type { Operation } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import { Refusal, Retry, addDays, istInstant, text, timePattern, validDay } from './hospitality-core.ts';
import type { Tender, TenderChallenge, TenderClarification, TenderSecurity, WorksDefect } from './hospitality-store.ts';
import { entry, fingerprint, idOf, keyOf, refOf } from './procurement.ts';
import type { ProcurementCtx } from './procurement.ts';
import { istDay } from './settlement.ts';
import type { TenderCtx } from './tenders.ts';
import { tendersPolicy } from './tenders-policy.ts';

const TP = tendersPolicy.permissions;
const codePattern = /^[A-Z0-9][A-Z0-9-]{1,23}$/;

// Who may not decide a challenge on a tender: the people who prepared it, and the people who sanctioned or signed it. At a one-line temple (rule AL-1, owner decision
// 2026-12-20) the Executive Officer who sanctioned or signed the tender may decide a challenge on it; everywhere else the independence rule is unchanged.
export function challengeConflict(actor: Operation['actor'], t: Pick<Tender, 'draftedBy' | 'routedBy' | 'sanction' | 'award'>) {
  const me = actor.personId;
  const prepared = [t.draftedBy, t.routedBy], signed = [t.sanction?.by, ...(t.award?.signatures ?? []).map(s => s.by)];
  return prepared.includes(me) || signed.includes(me) && !singleLineActor(actor);
}

export function makeTenderControls(tctx: TenderCtx, pctx: ProcurementCtx) {
  const { store, core, contractorOf } = tctx;
  const { operation, event, refuse, require, guarded, decide, placeOf, synthetic, activeIn, can } = core;
  const reasonOf = (b: Record<string, unknown>) => text(b.reason, 5, 300);
  async function tenderFor(op: Operation, id: unknown, permissions: string[], extra: (t: Tender) => Record<string, unknown> = () => ({})) {
    const t = idOf(id) ? await store.get('tenders', id as string) : null;
    const place = t ? placeOf(t) : null;
    await require(op, permissions, place, typeof id === 'string' ? id.slice(0, 64) : undefined, t ? { caseId: t.code, workOrderId: t.code, ...extra(t) } : undefined);
    const temple = await tctx.templeOf(t!.institution);
    const s = await tctx.gate(op, temple, place!), px = await pctx.gate(op, temple, place!);
    return { t: t!, place: place!, s: s.settings, px: px.settings, temple };
  }
  async function staffVendor(op: Operation, t: Tender) {
    const c = contractorOf(op);
    if (!c || c.workRef !== t.code) return refuse(op, 'not_bound_to_this_tender', 403, placeOf(t), t.id);
    const [v] = await store.find('tenderVendors', { institution: t.institution, registrationRef: c.vendorRef });
    if (!v) return refuse(op, 'vendor_not_linked', 403, placeOf(t), t.id);
    return v;
  }
  const facts = (t: Pick<Tender, 'id' | 'number' | 'code'>) => ({ tender: t.id, tenderNumber: t.number, code: t.code });

  return {
    // ---- Clarifications ----
    async ask(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.clarification.ask');
      const { t, place, px } = await tenderFor(op, body.tender, [TP.contractor]);
      const v = await staffVendor(op, t);
      const requestKey = keyOf(body), question = text(body.question, 10, 600);
      if (!requestKey || !question) return refuse(op, !requestKey ? 'request_key_required' : 'question_required', 400, place, t.id);
      return guarded(op, place, t.id, async tx => {
        await activeIn(tx, t.institution, 'tenders');
        const [seen] = await tx.find('tenderClarifications', { institution: t.institution, requestKey });
        if (seen) { if (seen.askedBy !== op.actor.personId || seen.question !== question) throw new Refusal('request_key_reused', 409); return { clarification: seen, replayed: true }; }
        const f = (await tx.get('tenders', t.id))!;
        if (f.status !== 'published') throw new Refusal('tender_not_open_for_bids', 409, { status: f.status });
        const closes = Date.parse(f.bidDueAt) - px.clarificationCloseDays * 86_400_000;
        if (tx.now().getTime() > closes) throw new Refusal('clarification_period_closed', 409, { closedAt: new Date(closes).toISOString() });
        const at = tx.now().toISOString(), { seq, number } = await pctx.numberFor(tx, t.institution, 'CLR');
        const c: TenderClarification = { id: randomUUID(), institution: t.institution, jurisdiction: t.jurisdiction, tenderId: t.id, tenderNumber: t.number, number, seq, requestKey: requestKey!, question: question!,
          askedBy: op.actor.personId, askedAt: at, vendorId: v.id, status: 'open', version: 1, ...synthetic(op) };
        if (await tx.insert('tenderClarifications', c) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, c.id, { ...facts(t), clarification: number }));
        return { clarification: c, replayed: false };
      });
    },
    async answer(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.clarification.answer');
      const c = idOf(body.clarification) ? await store.get('tenderClarifications', body.clarification as string) : null;
      const { t, place } = await tenderFor(op, c?.tenderId ?? body.clarification, [TP.draft]);
      const answer = text(body.answer, 10, 1000), corrigendum = body.corrigendum === true || body.corrigendum === 'true';
      if (!answer) return refuse(op, 'answer_required', 400, place, c!.id);
      return guarded(op, place, c!.id, async tx => {
        await activeIn(tx, t.institution, 'tenders');
        const f = (await tx.get('tenders', t.id))!;
        // A scope-changing answer is published only with a corrigendum already issued after the question (extending the due time, TW-1).
        if (corrigendum && !f.corrigenda.some(k => k.at >= c!.askedAt)) throw new Refusal('corrigendum_required_first', 409);
        const at = tx.now().toISOString(), set = { status: 'answered' as const, answer: { text: answer!, by: op.actor.personId, at, corrigendum }, version: c!.version + 1 };
        if (!await tx.update('tenderClarifications', c!.id, { status: 'open', version: c!.version }, set)) throw new Refusal('clarification_already_answered', 409);
        await tx.append(event(op, 'allowed', place, c!.id, { ...facts(t), clarification: c!.number, corrigendum, published: true }));
        return { clarification: { ...c!, ...set } };
      });
    },
    // Published answers of one tender (anyone who can see the tender, and the public notice): never who asked.
    async published(tenderId: string) {
      const list = await store.find('tenderClarifications', { tenderId, status: 'answered' }, 500);
      return list.sort((a, b) => a.seq - b.seq).map(c => ({ number: c.number, question: c.question, answer: c.answer!.text, answeredAt: c.answer!.at, corrigendum: c.answer!.corrigendum }));
    },

    // ---- Challenges ----
    async challenge(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.challenge.file');
      const { t, place, px } = await tenderFor(op, body.tender, [TP.contractor]);
      const v = await staffVendor(op, t);
      const requestKey = keyOf(body), grounds = text(body.grounds, 20, 1000);
      if (!requestKey || !grounds) return refuse(op, !requestKey ? 'request_key_required' : 'grounds_required', 400, place, t.id);
      return guarded(op, place, t.id, async tx => {
        await activeIn(tx, t.institution, 'tenders');
        const f = (await tx.get('tenders', t.id))!;
        if (f.status !== 'awarded' || !f.award?.decidedAt) throw new Refusal('nothing_to_challenge', 409, { status: f.status });
        if (f.contractId) throw new Refusal('contract_already_drafted', 409);
        const until = Date.parse(f.award.decidedAt) + px.standstillDays * 86_400_000;
        if (tx.now().getTime() > until) throw new Refusal('standstill_period_over', 409, { until: new Date(until).toISOString() });
        const bids = await tx.find('tenderBids', { tenderId: f.id, vendorId: v.id });
        if (!bids.length) throw new Refusal('not_a_bidder', 403);
        if (f.award.vendorId === v.id) throw new Refusal('award_holder_cannot_challenge', 409);
        const at = tx.now().toISOString(), { seq, number } = await pctx.numberFor(tx, t.institution, 'CHL');
        const c: TenderChallenge = { id: randomUUID(), institution: t.institution, jurisdiction: t.jurisdiction, tenderId: t.id, tenderNumber: t.number, number, seq, requestKey: requestKey!, vendorId: v.id, vendorName: v.name,
          grounds: grounds!, filedBy: op.actor.personId, filedAt: at, status: 'open', open: true, version: 1, ...synthetic(op) };
        if (await tx.insert('tenderChallenges', c) === 'duplicate') throw new Refusal('challenge_already_open', 409);
        await tx.append(event(op, 'allowed', place, c.id, { ...facts(t), challenge: number, vendor: v.number, grounds: redactText(grounds!) }));
        return { challenge: c };
      });
    },
    async decideChallenge(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.challenge.decide');
      const c = idOf(body.challenge) ? await store.get('tenderChallenges', body.challenge as string) : null;
      const { t, place } = await tenderFor(op, c?.tenderId ?? body.challenge, [TP.award], () => ({ initiatorPersonId: c?.filedBy, amountMinor: 0 }));
      if (challengeConflict(op.actor, t)) return refuse(op, 'decider_not_independent', 403, place, c!.id);
      const outcome: 'upheld' | 'dismissed' | null = body.outcome === 'upheld' || body.outcome === 'dismissed' ? body.outcome : null, reason = reasonOf(body);
      if (!outcome || !reason) return refuse(op, !reason ? 'reason_required' : 'invalid_outcome', 400, place, c!.id);
      const authority = decide(op, TP.award, place, { caseId: t.code, workOrderId: t.code, initiatorPersonId: c!.filedBy, amountMinor: 0 });
      return guarded(op, place, c!.id, async tx => {
        await activeIn(tx, t.institution, 'tenders');
        const at = tx.now().toISOString(), decision = { by: op.actor.personId, at, reason: reason!, authorityReference: authority?.authorityReference ?? '', outcome: outcome! };
        if (!await tx.update('tenderChallenges', c!.id, { status: 'open', version: c!.version }, { status: outcome!, decision, version: c!.version + 1 }, ['open'])) throw new Refusal('challenge_already_decided', 409);
        if (outcome === 'upheld') {
          const f = (await tx.get('tenders', t.id))!;
          if (f.contractId) throw new Refusal('contract_already_drafted', 409);
          if (!await tx.update('tenders', f.id, { version: f.version }, { status: 'cancelled', cancelled: { by: op.actor.personId, at, reason: 'Challenge upheld: ' + reason! }, version: f.version + 1,
            history: [...f.history, entry(op.actor.personId, at, 'cancelled_on_challenge', { challenge: c!.number })] })) throw new Retry();
        }
        await tx.append(event(op, 'allowed', place, c!.id, { ...facts(t), challenge: c!.number, outcome: outcome!, authorityReference: redactText(decision.authorityReference), reason: redactText(reason!) }));
        return { challenge: { ...c!, status: outcome!, decision } };
      });
    },

    // ---- Securities ----
    async releaseEmd(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.emd.release');
      const bid = idOf(body.bid) ? await store.get('tenderBids', body.bid as string) : null;
      const { t, place } = await tenderFor(op, bid?.tenderId ?? body.bid, [TP.billRelease]);
      const reference = refOf(body.reference);
      if (!reference) return refuse(op, 'reference_required', 400, place, bid!.id);
      return guarded(op, place, bid!.id, async tx => {
        const f = (await tx.get('tenders', t.id))!;
        if (f.status !== 'awarded' && f.status !== 'cancelled') throw new Refusal('tender_not_concluded', 409, { status: f.status });
        if (f.status === 'awarded' && f.award?.bidId === bid!.id) throw new Refusal('award_holder_emd_held', 409);
        if (await tx.find('tenderChallenges', { tenderId: f.id, open: true }).then(x => x.some(c => c.vendorId === bid!.vendorId))) throw new Refusal('challenge_pending', 409);
        const at = tx.now().toISOString();
        const sec: TenderSecurity = { id: randomUUID(), key: 'emd|' + bid!.id, institution: t.institution, jurisdiction: t.jurisdiction, tenderId: t.id, tenderNumber: t.number, kind: 'emd', bidId: bid!.id, vendorId: bid!.vendorId,
          vendorName: bid!.vendorName, reference: bid!.emdReference, amountMinor: bid!.emdMinor, status: 'released', action: { by: op.actor.personId, at, reason: 'Unsuccessful bid', reference: reference! }, version: 1, ...synthetic(op) };
        if (await tx.insert('tenderSecurities', sec) === 'duplicate') throw new Refusal('emd_already_settled', 409);
        await tx.append(event(op, 'allowed', place, sec.id, { ...facts(t), bid: bid!.number, vendor: bid!.vendorId, amountMinor: bid!.emdMinor, settlement: 'released' }));
        return { security: sec };
      });
    },
    async forfeitEmd(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.emd.forfeit');
      const bid = idOf(body.bid) ? await store.get('tenderBids', body.bid as string) : null;
      const { t, place } = await tenderFor(op, bid?.tenderId ?? body.bid, [TP.award], x => ({ initiatorPersonId: x.draftedBy, amountMinor: bid?.emdMinor ?? 0 }));
      const reason = reasonOf(body);
      if (!reason) return refuse(op, 'reason_required', 400, place, bid!.id);
      const authority = decide(op, TP.award, place, { caseId: t.code, initiatorPersonId: t.draftedBy, amountMinor: bid!.emdMinor });
      return guarded(op, place, bid!.id, async tx => {
        const at = tx.now().toISOString();
        const sec: TenderSecurity = { id: randomUUID(), key: 'emd|' + bid!.id, institution: t.institution, jurisdiction: t.jurisdiction, tenderId: t.id, tenderNumber: t.number, kind: 'emd', bidId: bid!.id, vendorId: bid!.vendorId,
          vendorName: bid!.vendorName, reference: bid!.emdReference, amountMinor: bid!.emdMinor, status: 'forfeited', action: { by: op.actor.personId, at, reason: reason!, authorityReference: authority?.authorityReference ?? '' }, version: 1, ...synthetic(op) };
        if (await tx.insert('tenderSecurities', sec) === 'duplicate') throw new Refusal('emd_already_settled', 409);
        await tx.append(event(op, 'allowed', place, sec.id, { ...facts(t), bid: bid!.number, vendor: bid!.vendorId, amountMinor: bid!.emdMinor, settlement: 'forfeited', reason: redactText(reason!) }));
        return { security: sec };
      });
    },
    async recordPerformanceSecurity(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.security.record');
      const c = idOf(body.contract) ? await store.get('worksContracts', body.contract as string) : null;
      const { t, place, s, px } = await tenderFor(op, c?.tenderId ?? body.contract, [TP.draft]);
      const reference = refOf(body.reference), amount = toPaise(body.amount), validUntil = validDay(body.validUntil) ? body.validUntil : null;
      const needed = addDays(c!.endDay, s.dlpDays);
      const invalid = !reference ? 'reference_required' : amount === null || amount < c!.securityMinor ? 'security_below_contract' : !validUntil ? 'invalid_validity'
        : px.securityCoversDlp && validUntil < needed ? 'security_expires_before_dlp_end' : null;
      if (invalid) return refuse(op, invalid, invalid === 'security_expires_before_dlp_end' ? 409 : 400, place, c!.id, { field: invalid, neededUntil: needed });
      return guarded(op, place, c!.id, async tx => {
        const at = tx.now().toISOString();
        const sec: TenderSecurity = { id: randomUUID(), key: 'performance|' + c!.id, institution: c!.institution, jurisdiction: c!.jurisdiction, tenderId: t.id, tenderNumber: t.number, kind: 'performance', contractId: c!.id,
          vendorId: c!.vendorId, vendorName: c!.vendorName, reference: reference!, amountMinor: amount!, validUntil: validUntil!, status: 'held', action: { by: op.actor.personId, at, reason: 'Recorded' }, version: 1, ...synthetic(op) };
        if (await tx.insert('tenderSecurities', sec) === 'duplicate') throw new Refusal('security_already_recorded', 409);
        await tx.append(event(op, 'allowed', place, sec.id, { ...facts(t), contract: c!.number, amountMinor: amount!, validUntil: validUntil!, neededUntil: needed }));
        return { security: sec };
      });
    },
    async releasePerformanceSecurity(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.security.release');
      const sec = idOf(body.security) ? await store.get('tenderSecurities', body.security as string) : null;
      const { t, place } = await tenderFor(op, sec?.tenderId ?? body.security, [TP.billRelease]);
      return guarded(op, place, sec!.id, async tx => {
        const c = sec!.contractId ? await tx.get('worksContracts', sec!.contractId) : null;
        if (!c || c.status !== 'closed') throw new Refusal('contract_not_closed', 409, { status: c?.status ?? 'none' });
        const open = (await tx.find('worksDefects', { contractId: c.id })).filter(d => d.status !== 'verified');
        if (open.length) throw new Refusal('defects_open', 409, { open: open.length });
        const at = tx.now().toISOString();
        if (!await tx.update('tenderSecurities', sec!.id, { status: 'held', version: sec!.version }, { status: 'released', action: { by: op.actor.personId, at, reason: 'Contract closed' }, version: sec!.version + 1 })) throw new Refusal('security_already_settled', 409);
        await tx.append(event(op, 'allowed', place, sec!.id, { ...facts(t), contract: c.number, amountMinor: sec!.amountMinor, settlement: 'released' }));
        return { security: { ...sec!, status: 'released' as const } };
      });
    },

    // ---- Retender: a cancelled tender re-issued as a new draft with a new code, linked both ways. ----
    async retender(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.retender');
      const { t, place, s } = await tenderFor(op, body.tender, [TP.draft]);
      const requestKey = keyOf(body), code = typeof body.code === 'string' && codePattern.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null;
      const dueAt = validDay(body.bidDueDay) && typeof body.bidDueTime === 'string' && timePattern.test(body.bidDueTime) ? istInstant(body.bidDueDay, body.bidDueTime).toISOString() : null;
      const invalid = !requestKey ? 'request_key_required' : !code ? 'invalid_tender_code' : !dueAt || Date.parse(dueAt) <= op.at.getTime() ? 'invalid_bid_due' : null;
      if (invalid) return refuse(op, invalid, 400, place, t.id, { field: invalid });
      return guarded(op, place, t.id, async tx => {
        await activeIn(tx, t.institution, 'tenders');
        const f = (await tx.get('tenders', t.id))!;
        if (f.status !== 'cancelled') throw new Refusal('tender_not_cancelled', 409, { status: f.status });
        if (f.retenderedAs) throw new Refusal('already_retendered', 409, { as: f.retenderedAs.number });
        const at = tx.now().toISOString(), { seq, number } = await tctx.numberFor(tx, t.institution, 'TND');
        const nt: Tender = { id: randomUUID(), institution: f.institution, jurisdiction: f.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: fingerprint({ retender: f.id, code, dueAt }), code: code!, title: f.title,
          category: f.category, scope: f.scope, items: f.items, estimateMinor: f.estimateMinor, emdMinor: Math.ceil(f.estimateMinor * s.emdPercent / 100), bidDueAt: dueAt!, status: 'draft', draftedBy: op.actor.personId,
          draftedAt: at, corrigenda: [], conflicts: [], evaluations: [], ...(f.envelopes ? { envelopes: f.envelopes } : {}), retenderOf: { id: f.id, number: f.number }, version: 1,
          history: [entry(op.actor.personId, at, 'drafted', { retenderOf: f.number })], ...synthetic(op) };
        if (await tx.insert('tenders', nt) === 'duplicate') throw new Refusal('tender_code_exists', 409);
        if (!await tx.update('tenders', f.id, { version: f.version }, { retenderedAs: { id: nt.id, number }, version: f.version + 1, history: [...f.history, entry(op.actor.personId, at, 'retendered', { as: number })] })) throw new Retry();
        await tx.append(event(op, 'allowed', place, nt.id, { tender: nt.id, tenderNumber: number, code: code!, retenderOf: f.number, estimateMinor: nt.estimateMinor }));
        return { tender: nt };
      });
    },

    // ---- Warranty: defects during the defect liability period. ----
    async reportDefect(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.defect.report');
      const c = idOf(body.contract) ? await store.get('worksContracts', body.contract as string) : null;
      const { t, place } = await tenderFor(op, c?.tenderId ?? body.contract, [TP.engineer]);
      const requestKey = keyOf(body), description = text(body.description, 10, 400), location = text(body.location, 3, 120), dueDay = validDay(body.dueDay) ? body.dueDay : null;
      const invalid = !requestKey ? 'request_key_required' : !description ? 'description_required' : !location ? 'location_required' : !dueDay || dueDay < istDay(op.at) ? 'invalid_due_day' : null;
      if (invalid) return refuse(op, invalid, 400, place, c!.id, { field: invalid });
      return guarded(op, place, c!.id, async tx => {
        const f = (await tx.get('worksContracts', c!.id))!;
        if (f.status !== 'completed' || !f.completion) throw new Refusal('contract_not_in_defect_liability', 409, { status: f.status });
        if (istDay(tx.now()) > f.completion.dlpUntil) throw new Refusal('defect_liability_period_over', 409, { until: f.completion.dlpUntil });
        const [seen] = await tx.find('worksDefects', { institution: f.institution, requestKey });
        if (seen) return { defect: seen, replayed: true };
        const at = tx.now().toISOString(), { seq, number } = await pctx.numberFor(tx, f.institution, 'DEF');
        const d: WorksDefect = { id: randomUUID(), institution: f.institution, jurisdiction: f.jurisdiction, contractId: f.id, contractNumber: f.number, number, seq, requestKey: requestKey!, description: description!, location: location!,
          reportedBy: op.actor.personId, reportedAt: at, dueDay: dueDay!, status: 'open', open: true, version: 1, history: [entry(op.actor.personId, at, 'reported')], ...synthetic(op) };
        if (await tx.insert('worksDefects', d) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, d.id, { ...facts(t), contract: f.number, defect: number, dueDay: dueDay!, description: redactText(description!) }));
        return { defect: d, replayed: false };
      });
    },
    async rectifyDefect(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.defect.rectify');
      const d = idOf(body.defect) ? await store.get('worksDefects', body.defect as string) : null;
      const c = d ? await store.get('worksContracts', d.contractId) : null;
      const { t, place } = await tenderFor(op, c?.tenderId ?? body.defect, [TP.contractor]);
      const v = await staffVendor(op, t);
      if (v.id !== c!.vendorId) return refuse(op, 'not_the_contractor', 403, place, d!.id);
      const note = text(body.note, 10, 300);
      if (!note) return refuse(op, 'note_required', 400, place, d!.id);
      return guarded(op, place, d!.id, async tx => {
        const at = tx.now().toISOString(), set = { status: 'rectified' as const, rectification: { by: op.actor.personId, at, note: note! }, version: d!.version + 1, history: [...d!.history, entry(op.actor.personId, at, 'rectified')] };
        if (!await tx.update('worksDefects', d!.id, { status: 'open', version: d!.version }, set)) throw new Refusal('defect_not_open', 409);
        await tx.append(event(op, 'allowed', place, d!.id, { ...facts(t), defect: d!.number, note: redactText(note!) }));
        return { defect: { ...d!, ...set } };
      });
    },
    async verifyDefect(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'works.defect.verify');
      const d = idOf(body.defect) ? await store.get('worksDefects', body.defect as string) : null;
      const c = d ? await store.get('worksContracts', d.contractId) : null;
      const { t, place } = await tenderFor(op, c?.tenderId ?? body.defect, [TP.certify], () => ({ initiatorPersonId: d?.reportedBy, amountMinor: 0 }));
      if (d!.reportedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, d!.id);
      const accepted = body.outcome !== 'reopen', note = text(body.note, 5, 300);
      if (!note) return refuse(op, 'note_required', 400, place, d!.id);
      return guarded(op, place, d!.id, async tx => {
        const at = tx.now().toISOString();
        const set = accepted ? { status: 'verified' as const, verification: { by: op.actor.personId, at, note: note! }, version: d!.version + 1, history: [...d!.history, entry(op.actor.personId, at, 'verified')] }
          : { status: 'open' as const, version: d!.version + 1, history: [...d!.history, entry(op.actor.personId, at, 'reopened', { note: redactText(note!) })] };
        if (!await tx.update('worksDefects', d!.id, { status: 'rectified', version: d!.version }, set, accepted ? ['open'] : [])) throw new Refusal('defect_not_rectified', 409);
        await tx.append(event(op, 'allowed', place, d!.id, { ...facts(t), defect: d!.number, outcome: accepted ? 'verified' : 'reopened' }));
        return { defect: { ...d!, ...set } };
      });
    },

    // ---- Read: controls of one tender (and its contract). Bidders' staff see published answers and their own challenges only. ----
    async view(session: string, tenderId: string) {
      const op = await operation(session, 'tender.controls.read');
      const t = idOf(tenderId) ? await store.get('tenders', tenderId) : null;
      const { temple, place, mode } = await tctx.myTemple(op);
      if (!t || t.institution !== temple.id) return refuse(op, 'not_found', 404, place);
      const staff = mode === 'contractor' ? contractorOf(op) : null;
      if (mode !== 'temple' && !(mode === 'case' && caseRefs(op.actor.assignment).includes(t.code)) && !(staff && staff.workRef === t.code)) return refuse(op, 'permission_denied', 403, place, t.id);
      const [clar, challenges, securities, defects, bids] = await Promise.all([store.find('tenderClarifications', { tenderId: t.id }, 500), store.find('tenderChallenges', { tenderId: t.id }, 100),
        store.find('tenderSecurities', { tenderId: t.id }, 500), t.contractId ? store.find('worksDefects', { contractId: t.contractId }, 500) : [], store.find('tenderBids', { tenderId: t.id }, 500)]);
      await store.record(event(op, 'allowed', place, t.id, { ...facts(t), mode }));
      const temple_ = mode === 'temple';
      return { tender: { id: t.id, number: t.number, code: t.code, title: t.title, status: t.status, contractId: t.contractId ?? null, retenderOf: t.retenderOf ?? null, retenderedAs: t.retenderedAs ?? null, award: t.award ?? null },
        published: await this.published(t.id), openQuestions: temple_ ? clar.filter(c => c.status === 'open').map(c => ({ id: c.id, number: c.number, question: c.question, askedAt: c.askedAt })) : [],
        challenges: temple_ ? challenges : challenges.filter(c => c.filedBy === op.actor.personId), securities: temple_ ? securities : [], defects,
        bids: temple_ ? bids.map(b => ({ id: b.id, number: b.number, vendorName: b.vendorName, emdMinor: b.emdMinor, status: b.status })) : [], mode,
        can: { answer: can(op, TP.draft, place), decide: can(op, TP.award, place, { caseId: t.code, initiatorPersonId: 'read-only', amountMinor: 0 }), release: can(op, TP.billRelease, place),
          engineer: can(op, TP.engineer, place), certify: can(op, TP.certify, place, { initiatorPersonId: 'read-only', amountMinor: 0 }) } };
    },
  };
}
export type TenderControls = ReturnType<typeof makeTenderControls>;
