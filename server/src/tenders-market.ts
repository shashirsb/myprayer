// Tender market (pre-GCP batch 4, M16-01): vendor-side sealed bids, two-envelope opening, reverse auctions among qualified bidders, rate
// contracts concluded from awarded tenders (called off by purchase orders, src/procurement.ts) and concessions let by forward auction.
//
//   two-envelope: draft ─► envelopes 'two' ─► published ─► bids with a technical envelope ─► opened (technical only; quotes sealed)
//                 ─► panel's technical evaluation ─► financial opening (qualified bids' quotes only, panel quorum) ─► report ─► award
//   auction:      opened (and financially opened) with every bid evaluated ─► live auction among qualified bidders (vendor staff bid lower by
//                 at least the step; a late bid extends the close) ─► closed after the close time (final prices replace the sealed ones,
//                 which are kept) ─► report ─► award
//   rate contract: awarded tender ─► drafted with ceilings and validity (procurement officer) ─► executed by a sanctioner of the tender who did not
//                 draft it, authority covering the ceiling value ─► active: orders call off within validity and ceilings
//   concession:   opened by the officer (reserve fee, years, close time) ─► vendor staff bid upward by at least the step (late bids extend)
//                 ─► after the close a sanctioner bound to the concession (not the drafter) awards the highest bid at or above the reserve
//
// Same rules as the rest of Module 16: evidence for every allowed and refused action (quotes never in the evidence before they are opened),
// request keys, version fences, temple isolation, the tenders module gate and, in production, both the TW and PX rule gates.
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import type { Operation, Place } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import { Refusal, Retry, addDays, istInstant, text, timePattern, validDay } from './hospitality-core.ts';
import type { Concession, RateContract, Tender, TenderBid, TenderVendor } from './hospitality-store.ts';
import { debarred, entry, fingerprint, idOf, intOf, keyOf, pairs, refOf } from './procurement.ts';
import type { ProcurementCtx } from './procurement.ts';
import { istDay } from './settlement.ts';
import { lines, mask } from './tenders.ts';
import type { TenderCtx } from './tenders.ts';
import { challengeConflict } from './tenders-controls.ts';
import { tendersPolicy } from './tenders-policy.ts';
import { autoApprove, eoOwnReason, isEoOwn, ownMark } from './eo-own.ts';

const TP = tendersPolicy.permissions;
const codePattern = /^[A-Z0-9][A-Z0-9-]{1,23}$/;

export function makeTenderMarket(tctx: TenderCtx, pctx: ProcurementCtx) {
  const { store, core, people, contractorOf } = tctx;
  const { operation, event, refuse, require, guarded, can, decide, placeOf, synthetic, activeIn } = core;
  const reasonOf = (b: Record<string, unknown>) => text(b.reason, 5, 250);
  // A tender of this temple for an action needing one of `permissions`; both rule gates apply.
  async function tenderFor(op: Operation, id: unknown, permissions: string[], extra: (t: Tender) => Record<string, unknown> = () => ({})) {
    const t = idOf(id) ? await store.get('tenders', id as string) : null;
    const place = t ? placeOf(t) : null;
    await require(op, permissions, place, typeof id === 'string' ? id.slice(0, 64) : undefined, t ? { caseId: t.code, ...extra(t) } : undefined);
    const temple = await tctx.templeOf(t!.institution);
    const s = await tctx.gate(op, temple, place!);
    const px = await pctx.gate(op, temple, place!);
    return { t: t!, place: place!, s: s.settings, px: px.settings, temple };
  }
  // The vendor's own staff: a works-contractor bound to this tender (or concession) code and linked to a verified vendor of the temple.
  async function vendorStaff(op: Operation, code: string, place: Place, institution: string): Promise<TenderVendor> {
    await require(op, [TP.contractor], place, code, { workOrderId: code });
    const c = contractorOf(op);
    if (!c || c.workRef !== code) return refuse(op, 'not_bound_to_this_tender', 403, place, code);
    const [vendor] = await store.find('tenderVendors', { institution, registrationRef: c.vendorRef });
    if (!vendor) return refuse(op, 'vendor_not_linked', 403, place, code);
    return vendor;
  }
  const qualifiedOf = (t: Tender, bids: TenderBid[], minEvaluators: number) => {
    const recused = new Set(t.conflicts.filter(c => c.conflicted).map(c => c.personId));
    return bids.filter(b => { const v = t.evaluations.filter(e => e.bidId === b.id && !recused.has(e.personId)); return v.length >= minEvaluators && v.filter(e => e.qualified).length * 2 > v.length; });
  };
  const allEvaluated = (t: Tender, bids: TenderBid[], minEvaluators: number) => {
    const recused = new Set(t.conflicts.filter(c => c.conflicted).map(c => c.personId));
    return bids.filter(b => t.evaluations.filter(e => e.bidId === b.id && !recused.has(e.personId)).length < minEvaluators);
  };
  async function save(tx: Parameters<Parameters<typeof guarded>[3]>[0], t: Tender, set: Partial<Tender>, action: string, by: string, at: string, detail?: Record<string, string | number | boolean>) {
    const next = { ...set, version: t.version + 1, history: [...t.history, entry(by, at, action, detail)] };
    if (!await tx.update('tenders', t.id, { version: t.version }, next)) throw new Retry();
    return { ...t, ...next } as Tender;
  }
  const facts = (t: Pick<Tender, 'id' | 'number' | 'code'>) => ({ tender: t.id, tenderNumber: t.number, code: t.code });

  const market = {
    // ---- Two envelopes (PX-9): chosen before publication by the procurement officer. ----
    async setEnvelopes(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.envelopes.set');
      const { t, place } = await tenderFor(op, body.tender, [TP.draft]);
      const two = body.envelopes === 'two';
      return guarded(op, place, t.id, async tx => {
        await activeIn(tx, t.institution, 'tenders');
        const f = (await tx.get('tenders', t.id))!;
        if (!['draft', 'routed', 'sanctioned'].includes(f.status)) throw new Refusal('tender_already_published', 409, { status: f.status });
        const saved = await save(tx, f, two ? { envelopes: 'two' } : {}, two ? 'two_envelopes' : 'single_envelope', op.actor.personId, tx.now().toISOString());
        if (!two && f.envelopes) await tx.update('tenders', f.id, { version: saved.version }, { version: saved.version }, ['envelopes']);
        await tx.append(event(op, 'allowed', place, t.id, { ...facts(f), envelopes: two ? 'two' : 'single' }));
        return { tender: two ? saved : { ...saved, envelopes: undefined } };
      });
    },
    // ---- Vendor-side sealed bid (PX-9): the vendor's own staff, before the due time; one live bid per vendor. ----
    async submitBid(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.bid.submit');
      const pre = idOf(body.tender) ? await store.get('tenders', body.tender as string) : null;
      if (!pre) return refuse(op, 'tender_not_found', 404);
      const place = placeOf(pre);
      const vendor = await vendorStaff(op, pre.code, place, pre.institution);
      const temple = await tctx.templeOf(pre.institution);
      const s = (await tctx.gate(op, temple, place)).settings, px = (await pctx.gate(op, temple, place)).settings;
      if (!px.vendorSideBidding) return refuse(op, 'vendor_side_bidding_off', 409, place, pre.id);
      const requestKey = keyOf(body), today = istDay(op.at);
      const raw = body.rates && typeof body.rates === 'object' && !Array.isArray(body.rates) ? Object.entries(body.rates as Record<string, unknown>).map(([k, v]) => k + '=' + String(v)) : lines(body.rates, 60);
      const rates = raw.map(r => { const [k, v] = r.split('='); return { code: (k ?? '').trim().toUpperCase(), rateMinor: toPaise((v ?? '').trim()) }; });
      const emdReference = refOf(body.emdReference), emdMinor = toPaise(body.emdAmount);
      const technical = pre.envelopes === 'two' ? { reference: refOf(body.technicalRef), summary: text(body.technicalSummary, 10, 400) } : null;
      const invalid = !requestKey ? 'request_key_required'
        : rates.length !== pre.items.length || rates.some(r => r.rateMinor === null || r.rateMinor < 1 || r.rateMinor > 10_000_000_000) || pre.items.some(i => !rates.some(r => r.code === i.code)) ? 'rates_required_for_every_item'
        : !emdReference ? 'emd_reference_required' : emdMinor === null || emdMinor < pre.emdMinor ? 'emd_below_required' : technical && (!technical.reference || !technical.summary) ? 'technical_envelope_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, pre.id, { field: invalid });
      if (vendor.status !== 'verified') return refuse(op, 'vendor_not_verified', 409, place, pre.id);
      if (debarred(vendor, today)) return refuse(op, 'vendor_debarred', 409, place, pre.id);
      if (!vendor.categories.includes(pre.category)) return refuse(op, 'vendor_category_mismatch', 409, place, pre.id);
      void s;
      const ordered = pre.items.map(i => ({ code: i.code, rateMinor: rates.find(r => r.code === i.code)!.rateMinor! }));
      const total = pre.items.reduce((n, i) => n + i.quantity * ordered.find(r => r.code === i.code)!.rateMinor, 0);
      const print = fingerprint({ tender: pre.id, vendor: vendor.id, ordered, emdReference, emdMinor, technical });
      return guarded(op, place, pre.id, async tx => {
        await activeIn(tx, pre.institution, 'tenders');
        const [prior] = await tx.find('tenderBids', { institution: pre.institution, requestKey });
        if (prior) { if (prior.fingerprint !== print) throw new Refusal('request_key_reused', 409); return { bid: mask(prior), replayed: true }; }
        const f = (await tx.get('tenders', pre.id))!;
        if (f.status !== 'published') throw new Refusal('tender_not_open_for_bids', 409, { status: f.status });
        if (Date.parse(f.bidDueAt) <= tx.now().getTime()) throw new Refusal('bid_after_due_time', 409, { bidDueAt: f.bidDueAt });
        const at = tx.now().toISOString();
        const { seq, number } = await tctx.numberFor(tx, f.institution, 'BID');
        const bid: TenderBid = { id: randomUUID(), institution: f.institution, jurisdiction: f.jurisdiction, tenderId: f.id, tenderNumber: f.number, number, seq, requestKey: requestKey!, fingerprint: print,
          vendorId: vendor.id, vendorName: vendor.name, vendorRef: vendor.registrationRef, rates: ordered, totalMinor: total, emdReference: emdReference!, emdMinor: emdMinor!, receivedAt: at,
          receivedBy: op.actor.personId, status: 'received', live: true, version: 1, history: [entry(op.actor.personId, at, 'submitted_by_vendor')], submittedByVendor: true,
          ...(technical ? { technical: { reference: technical.reference!, summary: technical.summary! } } : {}), ...synthetic(op) };
        if (await tx.insert('tenderBids', bid) === 'duplicate') throw new Refusal('bid_already_received', 409, { vendor: vendor.number });
        await tx.append(event(op, 'allowed', place, bid.id, { ...facts(f), bid: bid.id, bidNumber: number, vendor: vendor.id, vendorNumber: vendor.number, sealed: true, byVendor: true, envelopes: f.envelopes ?? 'single' }));
        return { bid: mask(bid), replayed: false };
      });
    },
    // ---- Financial opening of a two-envelope tender (PX-9): every bid technically evaluated; panel quorum present; qualified quotes only. ----
    async openFinancial(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.financial.open');
      const { t, place, s, temple } = await tenderFor(op, body.tender, [TP.route]);
      const present = [...new Set(lines(body.present, 20).flatMap(x => x.split(',')).map(x => x.trim()).filter(Boolean))];
      const panel = (await people(temple, op.at, t.code)).panel;
      if (present.some(p => !panel.includes(p))) return refuse(op, 'not_on_panel', 409, place, t.id);
      if (present.length < s.minPanelAtOpening) return refuse(op, 'panel_quorum_not_met', 409, place, t.id, { present: present.length, required: s.minPanelAtOpening });
      return guarded(op, place, t.id, async tx => {
        await activeIn(tx, t.institution, 'tenders');
        const f = (await tx.get('tenders', t.id))!;
        if (f.envelopes !== 'two') throw new Refusal('not_a_two_envelope_tender', 409);
        if (f.status !== 'opened' || f.financialOpening) throw new Refusal('financial_opening_not_allowed', 409, { status: f.status });
        const bids = await tx.find('tenderBids', { tenderId: f.id, status: 'received' });
        const short = allEvaluated(f, bids, s.minEvaluators);
        if (short.length) throw new Refusal('technical_evaluation_incomplete', 409, { bids: short.map(b => b.number).join(',') });
        const qualified = qualifiedOf(f, bids, s.minEvaluators);
        const at = tx.now().toISOString();
        const saved = await save(tx, f, { financialOpening: { by: op.actor.personId, at, qualified: qualified.map(b => b.id) } }, 'financial_opened', op.actor.personId, at, { qualified: qualified.length });
        await tx.append(event(op, 'allowed', place, t.id, { ...facts(f), envelope: 'financial', bids: bids.length, qualified: qualified.length, present: present.length, quotesMinor: qualified.map(b => b.number + ':' + b.totalMinor).join(',') }));
        return { tender: saved, bids: qualified };
      });
    },
    // ---- Reverse auction among the technically qualified bids (PX-9). ----
    async startAuction(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.auction.start');
      const { t, place, s, px } = await tenderFor(op, body.tender, [TP.route]);
      const minutes = intOf(body.minutes, 10, 1440);
      if (!minutes) return refuse(op, 'invalid_duration', 400, place, t.id);
      return guarded(op, place, t.id, async tx => {
        await activeIn(tx, t.institution, 'tenders');
        const f = (await tx.get('tenders', t.id))!;
        if (f.status !== 'opened' || f.auction) throw new Refusal('auction_not_allowed', 409, { status: f.status, auction: f.auction?.status ?? 'none' });
        if (f.envelopes === 'two' && !f.financialOpening) throw new Refusal('financial_envelope_not_opened', 409);
        const bids = await tx.find('tenderBids', { tenderId: f.id, status: 'received' });
        if (allEvaluated(f, bids, s.minEvaluators).length) throw new Refusal('evaluations_incomplete', 409);
        const qualified = qualifiedOf(f, bids, s.minEvaluators);
        if (qualified.length < 2) throw new Refusal('auction_needs_two_qualified_bids', 409, { qualified: qualified.length });
        const at = tx.now().toISOString();
        const auction = { status: 'live' as const, startedBy: op.actor.personId, startedAt: at, closesAt: new Date(tx.now().getTime() + minutes! * 60_000).toISOString(), extensions: 0,
          stepPercent: px.auctionMinDecrementPercent, bids: [] };
        const saved = await save(tx, f, { auction }, 'auction_started', op.actor.personId, at, { closesAt: auction.closesAt, qualified: qualified.length });
        await tx.append(event(op, 'allowed', place, t.id, { ...facts(f), closesAt: auction.closesAt, stepPercent: auction.stepPercent, qualified: qualified.length, startingLowestMinor: Math.min(...qualified.map(b => b.totalMinor)) }));
        return { tender: saved };
      });
    },
    async auctionBid(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.auction.bid');
      const pre = idOf(body.tender) ? await store.get('tenders', body.tender as string) : null;
      if (!pre) return refuse(op, 'tender_not_found', 404);
      const place = placeOf(pre);
      const vendor = await vendorStaff(op, pre.code, place, pre.institution);
      const temple = await tctx.templeOf(pre.institution);
      const s = (await tctx.gate(op, temple, place)).settings, px = (await pctx.gate(op, temple, place)).settings;
      const total = toPaise(body.total);
      if (total === null || total < 1) return refuse(op, 'invalid_amount', 400, place, pre.id);
      return guarded(op, place, pre.id, async tx => {
        await activeIn(tx, pre.institution, 'tenders');
        const f = (await tx.get('tenders', pre.id))!;
        const now = tx.now();
        if (f.auction?.status !== 'live' || Date.parse(f.auction.closesAt) <= now.getTime()) throw new Refusal('auction_not_live', 409);
        const bids = await tx.find('tenderBids', { tenderId: f.id, status: 'received' });
        const mine = qualifiedOf(f, bids, s.minEvaluators).find(b => b.vendorId === vendor.id);
        if (!mine) throw new Refusal('not_a_qualified_bidder', 403);
        const current = (b: TenderBid) => [...f.auction!.bids].reverse().find(x => x.bidId === b.id)?.totalMinor ?? b.totalMinor;
        const lowest = Math.min(...qualifiedOf(f, bids, s.minEvaluators).map(current));
        const ceiling = Math.floor(lowest * (100 - f.auction.stepPercent) / 100);
        if (total! > ceiling) throw new Refusal('bid_not_below_lowest_by_step', 409, { lowestMinor: lowest, mustBeAtMostMinor: ceiling });
        const at = now.toISOString();
        const late = Date.parse(f.auction.closesAt) - now.getTime() <= px.auctionExtensionMinutes * 60_000 && f.auction.extensions < px.auctionMaxExtensions;
        const auction = { ...f.auction, bids: [...f.auction.bids, { bidId: mine.id, vendorId: vendor.id, totalMinor: total!, at, by: op.actor.personId }],
          ...(late ? { closesAt: new Date(Date.parse(f.auction.closesAt) + px.auctionExtensionMinutes * 60_000).toISOString(), extensions: f.auction.extensions + 1 } : {}) };
        const saved = await save(tx, f, { auction }, 'auction_bid', op.actor.personId, at, { bid: mine.number, totalMinor: total!, extended: late });
        await tx.append(event(op, 'allowed', place, f.id, { ...facts(f), bid: mine.id, bidNumber: mine.number, vendor: vendor.number, totalMinor: total!, previousLowestMinor: lowest, extended: late, closesAt: auction.closesAt }));
        return { tender: saved, lowestMinor: total!, extended: late };
      });
    },
    // After the close time: final prices replace the sealed ones (kept), rates scaled down so the total never exceeds the auction price.
    async closeAuction(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.auction.close');
      const { t, place } = await tenderFor(op, body.tender, [TP.route]);
      return guarded(op, place, t.id, async tx => {
        await activeIn(tx, t.institution, 'tenders');
        const f = (await tx.get('tenders', t.id))!;
        if (f.auction?.status !== 'live') throw new Refusal('auction_not_live', 409);
        if (Date.parse(f.auction.closesAt) > tx.now().getTime()) throw new Refusal('auction_still_open', 409, { closesAt: f.auction.closesAt });
        const at = tx.now().toISOString();
        let changed = 0;
        for (const b of await tx.find('tenderBids', { tenderId: f.id, status: 'received' })) {
          const last = [...f.auction.bids].reverse().find(x => x.bidId === b.id);
          if (!last) continue;
          const factor = last.totalMinor / b.totalMinor;
          const rates = b.rates.map(r => ({ code: r.code, rateMinor: Math.max(1, Math.floor(r.rateMinor * factor)) }));
          const totalMinor = f.items.reduce((n, i) => n + i.quantity * rates.find(r => r.code === i.code)!.rateMinor, 0);
          if (!await tx.update('tenderBids', b.id, { version: b.version }, { rates, totalMinor, sealedTotalMinor: b.totalMinor, sealedRates: b.rates, version: b.version + 1,
            history: [...b.history, entry(op.actor.personId, at, 'auction_price', { totalMinor, auctionMinor: last.totalMinor })] })) throw new Retry();
          changed++;
        }
        const saved = await save(tx, f, { auction: { ...f.auction, status: 'closed', closedBy: op.actor.personId, closedAt: at } }, 'auction_closed', op.actor.personId, at, { repriced: changed });
        await tx.append(event(op, 'allowed', place, f.id, { ...facts(f), auctionBids: f.auction.bids.length, repriced: changed, extensions: f.auction.extensions }));
        return { tender: saved };
      });
    },

    // ---- Rate contracts (PX-10) from an awarded tender at the award rates. Ceilings "CODE=quantity" (default: the tender quantity). ----
    async createRateContract(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.ratecontract.create');
      const { t, place, px } = await tenderFor(op, body.tender, [TP.draft]);
      const requestKey = keyOf(body), from = validDay(body.validFrom) ? body.validFrom : null, to = validDay(body.validTo) ? body.validTo : null;
      const ceilings = new Map(pairs(body.ceilings).map(([k, v]) => [k.toUpperCase(), intOf(v)]));
      const invalid = !requestKey ? 'request_key_required' : !from || !to || to < from || from < istDay(op.at) ? 'invalid_validity' : addDays(from, px.rateContractMaxDays) < to ? 'validity_too_long'
        : [...ceilings.values()].some(v => !v) || [...ceilings.keys()].some(k => !t.items.some(i => i.code === k)) ? 'invalid_ceilings' : null;
      if (invalid) return refuse(op, invalid, 400, place, t.id, { field: invalid });
      if (t.status !== 'awarded' || t.award?.status !== 'approved') return refuse(op, 'tender_not_awarded', 409, place, t.id);
      if (t.contractId) return refuse(op, 'works_contract_exists', 409, place, t.id);
      const bid = (await store.get('tenderBids', t.award!.bidId))!;
      const items = t.items.map(i => ({ code: i.code, description: i.description, unit: i.unit, rateMinor: bid.rates.find(r => r.code === i.code)!.rateMinor, ceilingQty: ceilings.get(i.code) ?? i.quantity, drawnQty: 0 }));
      return guarded(op, place, t.id, async tx => {
        await activeIn(tx, t.institution, 'tenders');
        const [seen] = await tx.find('rateContracts', { institution: t.institution, requestKey });
        if (seen) { if (seen.tenderId !== t.id || seen.draftedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409); return { rateContract: seen, replayed: true }; }
        const at = tx.now().toISOString(), { seq, number } = await pctx.numberFor(tx, t.institution, 'RC');
        const rc: RateContract = { id: randomUUID(), institution: t.institution, jurisdiction: t.jurisdiction, number, seq, requestKey: requestKey!, tenderId: t.id, tenderNumber: t.number, tenderCode: t.code,
          awardNumber: t.award!.number ?? '', vendorId: t.award!.vendorId, vendorName: t.award!.vendorName, vendorRef: bid.vendorRef, items, validFrom: from!, validTo: to!, status: 'draft',
          draftedBy: op.actor.personId, draftedAt: at, version: 1, history: [entry(op.actor.personId, at, 'drafted')], ...synthetic(op) };
        if (await tx.insert('rateContracts', rc) === 'duplicate') throw new Refusal('rate_contract_exists', 409);
        await tx.append(event(op, 'allowed', place, rc.id, { ...facts(t), rateContract: number, validFrom: from!, validTo: to!, items: items.length, ceilingValueMinor: items.reduce((n, i) => n + i.ceilingQty * i.rateMinor, 0) }));
        return { rateContract: rc, replayed: false };
      });
    },
    async executeRateContract(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.ratecontract.execute');
      const rc = idOf(body.rateContract) ? await store.get('rateContracts', body.rateContract as string) : null;
      const value = rc ? rc.items.reduce((n, i) => n + i.ceilingQty * i.rateMinor, 0) : 0;
      const own = isEoOwn(body, op.actor, rc?.institution, rc?.draftedBy);
      const { t, place } = await tenderFor(op, rc?.tenderId ?? body.rateContract, [TP.award], () => ({ initiatorPersonId: own ? ownMark(op) : rc?.draftedBy, amountMinor: value }));
      if (!own && rc!.draftedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, rc!.id);
      const reason = reasonOf(body) ?? (own ? eoOwnReason : null);
      if (!reason) return refuse(op, 'reason_required', 400, place, rc!.id);
      const authority = decide(op, TP.award, place, { caseId: t.code, initiatorPersonId: own ? ownMark(op) : rc!.draftedBy, amountMinor: value });
      return guarded(op, place, rc!.id, async tx => {
        await activeIn(tx, t.institution, 'tenders');
        const at = tx.now().toISOString(), execution = { by: op.actor.personId, at, reason: reason!, authorityReference: authority?.authorityReference ?? '' };
        if (!await tx.update('rateContracts', rc!.id, { status: 'draft', version: rc!.version }, { status: 'active', execution, version: rc!.version + 1, history: [...rc!.history, entry(op.actor.personId, at, 'executed')] })) throw new Refusal('rate_contract_already_executed', 409);
        await tx.append(event(op, 'allowed', place, rc!.id, { ...facts(t), rateContract: rc!.number, ceilingValueMinor: value, authorityReference: redactText(execution.authorityReference), reason: redactText(reason!) }));
        return { rateContract: { ...rc!, status: 'active', execution } as RateContract };
      });
    },

    // ---- Concessions (PX-10): forward auction from a reserve fee; awarded by a sanctioner bound to the concession code. ----
    async createConcession(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.concession.create');
      const { temple, place } = await core.ownTemple(op, [TP.draft]);
      await tctx.gate(op, temple, place);
      const px = (await pctx.gate(op, temple, place)).settings;
      const requestKey = keyOf(body), code = typeof body.code === 'string' && codePattern.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null;
      const title = text(body.title, 5, 120), space = text(body.space, 3, 120), estateRef = body.estateRef === undefined || body.estateRef === '' ? undefined : refOf(body.estateRef);
      const reserve = toPaise(body.reserveFee), years = intOf(body.years, 1, 50);
      const closes = validDay(body.closesDay) && typeof body.closesTime === 'string' && timePattern.test(body.closesTime) ? istInstant(body.closesDay, body.closesTime) : null;
      const invalid = !requestKey ? 'request_key_required' : !code ? 'invalid_code' : !title ? 'title_required' : !space ? 'space_required' : estateRef === null ? 'invalid_estate_reference'
        : reserve === null || reserve < 1 ? 'invalid_reserve_fee' : !years || years > px.concessionMaxYears ? 'invalid_years' : !closes || closes.getTime() <= op.at.getTime() ? 'invalid_close_time' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, temple.id, 'tenders');
        const [seen] = await tx.find('concessions', { institution: temple.id, requestKey });
        if (seen) { if (seen.code !== code || seen.draftedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409); return { concession: seen, replayed: true }; }
        const at = tx.now().toISOString(), { seq, number } = await pctx.numberFor(tx, temple.id, 'CON');
        const c: Concession = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey: requestKey!, code: code!, title: title!, space: space!, ...(estateRef ? { estateRef } : {}),
          reserveFeeMinor: reserve!, years: years!, opensAt: at, closesAt: closes!.toISOString(), extensions: 0, status: 'open', bids: [], draftedBy: op.actor.personId, draftedAt: at, version: 1,
          history: [entry(op.actor.personId, at, 'opened')], ...synthetic(op) };
        if (await tx.insert('concessions', c) === 'duplicate') throw new Refusal('concession_code_taken', 409, { code: code! });
        await tx.append(event(op, 'allowed', place, c.id, { concession: number, code: code!, reserveFeeMinor: reserve!, years: years!, closesAt: c.closesAt, estateRef: estateRef ?? 'none' }));
        return { concession: c, replayed: false };
      });
    },
    async concessionBid(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.concession.bid');
      const c = idOf(body.concession) ? await store.get('concessions', body.concession as string) : null;
      if (!c) return refuse(op, 'concession_not_found', 404);
      const place = placeOf(c);
      const vendor = await vendorStaff(op, c.code, place, c.institution);
      const temple = await tctx.templeOf(c.institution);
      await tctx.gate(op, temple, place);
      const px = (await pctx.gate(op, temple, place)).settings;
      const fee = toPaise(body.fee);
      if (fee === null || fee < 1) return refuse(op, 'invalid_amount', 400, place, c.id);
      if (vendor.status !== 'verified' || debarred(vendor, istDay(op.at))) return refuse(op, 'vendor_not_eligible', 409, place, c.id);
      return guarded(op, place, c.id, async tx => {
        await activeIn(tx, c.institution, 'tenders');
        const f = (await tx.get('concessions', c.id))!;
        const now = tx.now();
        if (f.status !== 'open' || Date.parse(f.closesAt) <= now.getTime()) throw new Refusal('concession_not_open', 409);
        const highest = f.bids.length ? Math.max(...f.bids.map(b => b.feeMinor)) : 0;
        const floor = highest ? Math.ceil(highest * (100 + px.concessionMinIncrementPercent) / 100) : f.reserveFeeMinor;
        if (fee! < floor) throw new Refusal(highest ? 'bid_not_above_highest_by_step' : 'bid_below_reserve', 409, { mustBeAtLeastMinor: floor });
        const at = now.toISOString();
        const late = Date.parse(f.closesAt) - now.getTime() <= px.auctionExtensionMinutes * 60_000 && f.extensions < px.auctionMaxExtensions;
        const set = { bids: [...f.bids, { vendorId: vendor.id, vendorName: vendor.name, feeMinor: fee!, at, by: op.actor.personId }],
          ...(late ? { closesAt: new Date(Date.parse(f.closesAt) + px.auctionExtensionMinutes * 60_000).toISOString(), extensions: f.extensions + 1 } : {}), version: f.version + 1,
          history: [...f.history, entry(op.actor.personId, at, 'bid', { feeMinor: fee!, extended: late })] };
        if (!await tx.update('concessions', f.id, { version: f.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, f.id, { concession: f.number, vendor: vendor.number, feeMinor: fee!, previousHighestMinor: highest, extended: late }));
        return { concession: { ...f, ...set } as Concession, extended: late };
      });
    },
    async awardConcession(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'tender.concession.award');
      const c = idOf(body.concession) ? await store.get('concessions', body.concession as string) : null;
      const place = c ? placeOf(c) : null;
      const top = c?.bids.length ? c.bids.reduce((a, b) => b.feeMinor > a.feeMinor ? b : a) : null;
      const own = isEoOwn(body, op.actor, c?.institution, c?.draftedBy);
      const extra = { caseId: c?.code, initiatorPersonId: own ? ownMark(op) : c?.draftedBy, amountMinor: top ? top.feeMinor : 0 };
      await require(op, [TP.award], place, typeof body.concession === 'string' ? body.concession.slice(0, 64) : undefined, extra);
      const temple = await tctx.templeOf(c!.institution);
      await tctx.gate(op, temple, place!);
      await pctx.gate(op, temple, place!);
      if (!own && c!.draftedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place!, c!.id);
      const reason = reasonOf(body) ?? (own ? eoOwnReason : null);
      if (!reason) return refuse(op, 'reason_required', 400, place!, c!.id);
      const authority = decide(op, TP.award, place!, extra);
      return guarded(op, place!, c!.id, async tx => {
        await activeIn(tx, c!.institution, 'tenders');
        const f = (await tx.get('concessions', c!.id))!;
        if (f.status !== 'open') throw new Refusal('concession_decided', 409, { status: f.status });
        if (Date.parse(f.closesAt) > tx.now().getTime()) throw new Refusal('concession_still_open', 409, { closesAt: f.closesAt });
        const at = tx.now().toISOString(), best = f.bids.length ? f.bids.reduce((a, b) => b.feeMinor > a.feeMinor ? b : a) : null;
        let set: Partial<Concession>;
        if (!best || best.feeMinor < f.reserveFeeMinor) set = { status: 'failed' };
        else {
          const from = addDays(istDay(tx.now()), 1);
          const { number } = await pctx.numberFor(tx, f.institution, 'LIC');
          set = { status: 'awarded', award: { number, vendorId: best.vendorId, vendorName: best.vendorName, feeMinor: best.feeMinor, by: op.actor.personId, at, reason: reason!, authorityReference: authority?.authorityReference ?? '',
            licenceFrom: from, licenceTo: addDays(addDays(from, 365 * f.years), -1) } };
        }
        const next = { ...set, version: f.version + 1, history: [...f.history, entry(op.actor.personId, at, set.status!)] };
        if (!await tx.update('concessions', f.id, { version: f.version }, next)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, f.id, { concession: f.number, outcome: set.status!, bids: f.bids.length, feeMinor: best?.feeMinor ?? 0, reserveFeeMinor: f.reserveFeeMinor,
          grant: set.award?.number ?? 'none', estateRef: f.estateRef ?? 'none', authorityReference: redactText(authority?.authorityReference ?? ''), reason: redactText(reason!) }));
        return { concession: { ...f, ...next } as Concession };
      });
    },

    // ---- Reads: the market view of one temple (auctions, rate contracts, concessions); bidders see the current lowest only. ----
    async view(session: string) {
      const op = await operation(session, 'tender.market.read');
      const { temple, place } = await tctx.myTemple(op);
      const [policy, tenders, rateContracts, concessions] = await Promise.all([pctx.settingsOf(temple), store.find('tenders', { institution: temple.id }, 2000), store.find('rateContracts', { institution: temple.id }, 500), store.find('concessions', { institution: temple.id }, 500)]);
      await store.record(event(op, 'allowed', place, temple.id, { rateContracts: rateContracts.length, concessions: concessions.length }));
      const auctions = tenders.filter(t => t.auction).map(t => ({ tender: { id: t.id, number: t.number, code: t.code, title: t.title }, status: t.auction!.status, closesAt: t.auction!.closesAt, extensions: t.auction!.extensions,
        bids: t.auction!.bids.length, lowestMinor: t.auction!.bids.length ? Math.min(...t.auction!.bids.map(b => b.totalMinor)) : null }));
      const openChallenges = await store.find('tenderChallenges', { institution: temple.id, status: 'open' }, 200);
      const contractor = contractorOf(op);
      const [linkedVendor] = contractor ? await store.find('tenderVendors', { institution: temple.id, registrationRef: contractor.vendorRef }) : [];
      const eligibleBidder = linkedVendor?.status === 'verified' && !debarred(linkedVendor, istDay(op.at));
      return { temple, rateContractMaxDays: policy.settings.rateContractMaxDays, concessionMinIncrementPercent: policy.settings.concessionMinIncrementPercent, concessionMaxYears: policy.settings.concessionMaxYears, today: istDay(op.at), personId: op.actor.personId, auctions, twoEnvelope: tenders.filter(t => t.envelopes === 'two').map(t => ({ id: t.id, number: t.number, status: t.status, financialOpened: !!t.financialOpening })),
        // A draft rate contract: this person executes it, or holds the power but not at this value (the Executive Officer decides it), or neither.
        rateContracts: rateContracts.sort((a, b) => b.seq - a.seq).map(rc => {
          const value = rc.items.reduce((n, i) => n + i.ceilingQty * i.rateMinor, 0), extra = { caseId: rc.tenderCode, workOrderId: rc.tenderCode, initiatorPersonId: rc.draftedBy };
          const open = rc.status === 'draft' && rc.draftedBy !== op.actor.personId;
          return { ...rc, valueMinor: value, canExecute: open && can(op, TP.award, place, { ...extra, amountMinor: value }), aboveLimit: open && !can(op, TP.award, place, { ...extra, amountMinor: value }) && can(op, TP.award, place, { ...extra, amountMinor: 0 }) };
        }),
        // Open challenges to an award, for the temple's own staff: this person decides one when they hold the award power and are not one of the people who prepared, sanctioned or signed the tender.
        challenges: contractor ? [] : openChallenges.flatMap(c => { const t = tenders.find(x => x.id === c.tenderId);
          return t ? [{ id: c.id, number: c.number, tenderId: t.id, tenderNumber: t.number, tenderTitle: t.title, vendorName: c.vendorName, grounds: c.grounds, filedAt: c.filedAt,
            canDecide: !challengeConflict(op.actor, t) && can(op, TP.award, place, { caseId: t.code, workOrderId: t.code, initiatorPersonId: c.filedBy, amountMinor: 0 }) }] : []; }),
        concessions: concessions.sort((a, b) => b.seq - a.seq).map(c => ({
          ...c,
          canBid: eligibleBidder && contractor?.workRef === c.code && Date.parse(c.closesAt) > op.at.getTime() && can(op, TP.contractor, place, { workOrderId: c.code }),
          canAward: can(op, TP.award, place, { caseId: c.code, initiatorPersonId: c.draftedBy, amountMinor: c.bids.reduce((highest, bid) => Math.max(highest, bid.feeMinor), 0) })
        })),
        awardedTenders: tenders.filter(t => t.status === 'awarded' && !t.contractId).map(t => ({ id: t.id, number: t.number, code: t.code, title: t.title })),
        can: { draft: can(op, TP.draft, place), route: can(op, TP.route, place) } };
    },
  };
  // EO's own request (src/eo-own.ts): a rate contract the Executive Officer drafts is executed at once, marked.
  return { ...market, async createRateContract(session: string, body: Record<string, unknown>) {
    const r = await market.createRateContract(session, body);
    const rc = (r as { rateContract?: { id: string; status: string; institution: string; draftedBy: string } }).rateContract;
    if (rc && rc.status === 'draft' && !(r as { replayed?: boolean }).replayed) {
      const actor = (await operation(session, 'tender.ratecontract.auto')).actor;
      const d = await autoApprove(isEoOwn({ auto: true }, actor, rc.institution, rc.draftedBy), () => market.executeRateContract(session, { rateContract: rc.id, auto: true }));
      if (d) return { ...r, ...d } as typeof r;
    }
    return r;
  } };
}
export type TenderMarket = ReturnType<typeof makeTenderMarket>;
