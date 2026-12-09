// Pre-GCP batch 4, M16-01: vendor-side sealed bids, two-envelope opening (technical, then financial for the qualified only), a reverse auction
// with step and late-bid extension, rate contracts from an awarded tender, and a concession let by forward auction. RBAC, binding, sealing and
// evidence. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoTenderPanel } from '../dev/demo.ts';
import { addDays, istInstant } from '../src/hospitality-core.ts';
import { istDay } from '../src/settlement.ts';
import { tendersWorld } from './tenders-world.ts';

test('M16-01: two envelopes, vendor-side bids, financial opening for the qualified only, reverse auction, award and rate contract', async () => {
  const x = await tendersWorld();
  const { ok, req, who } = x;
  const t0 = await x.create();
  assert.equal((await req('/v1/tenders/envelopes', await who.vendor(0, t0.code), { tender: t0.id, envelopes: 'two' })).status, 403);
  await ok(req('/v1/tenders/envelopes', await who.officer(), { tender: t0.id, envelopes: 'two' }), 200);
  await ok(req('/v1/tenders/route', await who.officer(), { tender: t0.id }), 200);
  await ok(req('/v1/tenders/sanction', await who.sanction(), { tender: t0.id, decision: 'approve', reason: 'Synthetic sanction of the estimate' }), 200);
  await ok(req('/v1/tenders/publish', await who.officer(), { tender: t0.id }), 200);
  assert.equal((await req('/v1/tenders/envelopes', await who.officer(), { tender: t0.id, envelopes: 'single' })).json().error, 'tender_already_published');
  const t = await x.fresh(t0.id);
  const v = [await x.vendor(1), await x.vendor(2), await x.vendor(3)];
  const rates = (f: number) => ({ PLINTH: String(Math.round(2000 * f)), PAINT: String(Math.round(100 * f)) });
  const submit = async (i: number, f: number, fields: Record<string, unknown> = {}, code = t.code) => req('/v1/tenders/bids/submit', await who.vendor(i, code), { tender: t.id, requestKey: x.w.next('vbid'), rates: rates(f),
    emdReference: 'DD-' + x.w.next('emd').slice(-6), emdAmount: t.emdMinor / 100, technicalRef: 'TECH-SYN-' + i, technicalSummary: 'Synthetic technical envelope: experience and equipment list', ...fields });
  // Vendor's own staff: the technical envelope is required; staff bound to another tender are refused; the bid is sealed.
  assert.equal((await submit(0, 1, { technicalRef: '' })).json().error, 'technical_envelope_required');
  assert.equal((await submit(0, 1, {}, 'TND-2')).status, 403);
  const b1 = (await ok(submit(0, 1))).bid;
  assert.equal(b1.totalMinor, null);
  assert.equal(b1.sealed, true);
  await ok(submit(1, 0.9));
  // The officer records vendor 3's bid; the technical envelope is required there too.
  assert.equal((await x.bid(t as never, v[2]!, 1.1)).json().error, 'technical_envelope_required');
  const b3 = (await ok(x.bid(t as never, v[2]!, 1.1, { technicalRef: 'TECH-SYN-3', technicalSummary: 'Synthetic technical envelope of vendor three' }))).bid;
  // Technical opening: no quote in the evidence; quotes stay sealed in the reads.
  await ok(x.open(t as never), 200);
  const opened = (await x.events()).filter(e => e.action === 'tender.open').at(-1)!;
  assert.equal(opened.detail?.envelope, 'technical');
  assert.equal(opened.detail?.quotesMinor, undefined);
  let d = await x.detail(t.id, await who.officer());
  assert.equal(d.sealed, true);
  assert.ok(d.bids.every((b: { totalMinor: number | null }) => b.totalMinor === null));
  // Technical evaluation: vendor 3 does not qualify. The report cannot be finalised before the financial opening.
  await x.declare(t as never);
  const bids = d.bids as { id: string; vendorId: string }[];
  for (const b of bids) await x.evaluate(t as never, b.id, b.id !== b3.id);
  assert.equal((await req('/v1/tenders/evaluations/finalise', await who.panel(0, t.code), { tender: t.id })).json().error, 'financial_envelope_not_opened');
  assert.equal((await req('/v1/tenders/open-financial', await who.officer(), { tender: t.id, present: demoTenderPanel[0] })).json().error, 'panel_quorum_not_met');
  const fin = await ok(req('/v1/tenders/open-financial', await who.officer(), { tender: t.id, present: [demoTenderPanel[0], demoTenderPanel[1]].join('\n') }), 200);
  assert.equal(fin.bids.length, 2);
  const finEvent = (await x.events()).filter(e => e.action === 'tender.financial.open').at(-1)!;
  assert.equal(String(finEvent.detail?.quotesMinor).split(',').length, 2);
  d = await x.detail(t.id, await who.officer());
  assert.equal(d.bids.find((b: { id: string }) => b.id === b3.id).totalMinor, null, 'the unqualified bid stays sealed');
  assert.equal((await req('/v1/tenders/evaluations', await who.panel(0, t.code), { tender: t.id, bid: b3.id, qualified: 'true', reason: 'Change of mind' })).json().error, 'technical_evaluation_closed');

  // Reverse auction among the two qualified bidders (lowest ₹27,000): steps of at least 1 %; a late bid extends the close.
  const start = x.h.clock().getTime();
  await ok(req('/v1/tenders/auction/start', await who.officer(), { tender: t.id, minutes: 30 }), 200);
  assert.equal((await req('/v1/tenders/evaluations/finalise', await who.panel(0, t.code), { tender: t.id })).json().error, 'auction_in_progress');
  const bidAt = async (i: number, total: number) => req('/v1/tenders/auction/bid', await who.vendor(i, t.code), { tender: t.id, total });
  await ok(bidAt(0, 26500), 200);
  assert.equal((await bidAt(1, 26400)).json().error, 'bid_not_below_lowest_by_step');
  await ok(bidAt(1, 26000), 200);
  x.h.advance(start + 27 * 60_000 - x.h.clock().getTime());
  const late = await ok(bidAt(0, 25500), 200);
  assert.equal(late.extended, true);
  assert.equal((await req('/v1/tenders/auction/close', await who.officer(), { tender: t.id })).json().error, 'auction_still_open');
  await x.jump(10 * 60_000);
  await ok(req('/v1/tenders/auction/close', await who.officer(), { tender: t.id }), 200);
  d = await x.detail(t.id, await who.officer());
  const v1Bid = d.bids.find((b: { id: string }) => b.id === b1.id);
  assert.equal(v1Bid.sealedTotalMinor, 3000000);
  assert.ok(v1Bid.totalMinor <= 2550000 && v1Bid.totalMinor > 2540000, String(v1Bid.totalMinor));
  await ok(req('/v1/tenders/evaluations/finalise', await who.panel(0, t.code), { tender: t.id }), 200);
  const finalised = await x.fresh(t.id);
  assert.equal(finalised.report?.recommended?.bidId, b1.id);
  await ok(req('/v1/tenders/award', await who.signer(0, t.code), { tender: t.id, decision: 'approve', reason: 'Lowest after the reverse auction' }), 200);

  const now = (n: number) => addDays(istDay(x.h.clock()), n);
  // Rate contract at the award rates: drafted by the officer, executed by a sanctioner of the tender (never the drafter).
  assert.equal((await req('/v1/tenders/rate-contracts', await who.officer(), { tender: t.id, requestKey: x.w.next('rc'), validFrom: now(1), validTo: now(900) })).json().error, 'validity_too_long');
  const made = (await ok(req('/v1/tenders/rate-contracts', await who.officer(), { tender: t.id, requestKey: x.w.next('rc'), validFrom: now(1), validTo: now(180), ceilings: 'PLINTH=20\nPAINT=200' }))).rateContract;
  assert.equal(made.items.find((i: { code: string }) => i.code === 'PLINTH').rateMinor, v1Bid.rates.find((r: { code: string }) => r.code === 'PLINTH').rateMinor);
  assert.equal((await req('/v1/tenders/rate-contracts/execute', await who.officer(), { rateContract: made.id, reason: 'Self execution' })).status, 403);
  const exe = await ok(req('/v1/tenders/rate-contracts/execute', await who.signer(1, t.code), { rateContract: made.id, reason: 'Synthetic execution of the rate contract' }), 200);
  assert.equal(exe.rateContract.status, 'active');
  // Temple B sees none of it.
  const market = await ok(req('/v1/procurement/market', await who.officer('b')), 200);
  assert.equal(market.rateContracts.length, 0);
  const ev = await x.h.events();
  for (const a of ['tender.bid.submit', 'tender.financial.open', 'tender.auction.start', 'tender.auction.bid', 'tender.auction.close', 'tender.ratecontract.execute']) assert.ok(ev.some(e => e.action === a && e.outcome === 'allowed'), a);
  // Sealed: the vendor-side bid event carries no quote.
  assert.ok(ev.filter(e => e.action === 'tender.bid.submit' && e.outcome === 'allowed').every(e => e.detail?.totalMinor === undefined && e.detail?.sealed === true));
});

test('M16-01: concession by forward auction from a reserve fee, awarded by a sanctioner bound to the concession', async () => {
  const x = await tendersWorld();
  const { ok, req, who } = x;
  await x.vendor(1); await x.vendor(2);
  const body = { requestKey: x.w.next('con'), code: 'TND-5', title: 'Flower stall licence near the east gate', space: 'East gate stall 3 (synthetic)', estateRef: 'PRP-SYN-7', reserveFee: 10000, years: 2,
    closesDay: x.w.today, closesTime: '18:00' };
  assert.equal((await req('/v1/tenders/concessions', await who.officer(), { ...body, years: 9 })).json().error, 'invalid_years');
  const c = (await ok(req('/v1/tenders/concessions', await who.officer(), body))).concession;
  const bid = async (i: number, fee: number) => req('/v1/tenders/concessions/bid', await who.vendor(i, 'TND-5'), { concession: c.id, fee });
  assert.equal((await bid(0, 9000)).json().error, 'bid_below_reserve');
  await ok(bid(0, 10000), 200);
  assert.equal((await bid(1, 10050)).json().error, 'bid_not_above_highest_by_step');
  await ok(bid(1, 10200), 200);
  assert.equal((await req('/v1/tenders/concessions/bid', await who.vendor(0, 'TND-4'), { concession: c.id, fee: 20000 })).status, 403);
  assert.equal((await req('/v1/tenders/concessions/award', await who.signer(0, 'TND-5'), { concession: c.id, reason: 'Too early' })).json().error, 'concession_still_open');
  await x.at(x.w.today, '18:30');
  assert.equal((await bid(0, 30000)).json().error, 'concession_not_open');
  assert.equal((await req('/v1/tenders/concessions/award', await who.officer(), { concession: c.id, reason: 'No power' })).status, 403);
  assert.equal((await req('/v1/tenders/concessions/award', await who.signer(0, 'TND-4'), { concession: c.id, reason: 'Wrong binding' })).status, 403);
  const awarded = (await ok(req('/v1/tenders/concessions/award', await who.signer(0, 'TND-5'), { concession: c.id, reason: 'Highest fee above the reserve' }), 200)).concession;
  assert.equal(awarded.status, 'awarded');
  assert.equal(awarded.award.feeMinor, 1020000);
  assert.equal(awarded.award.vendorName, 'Synthetic Builders 2');
  assert.ok(awarded.award.licenceTo > awarded.award.licenceFrom);
  void istInstant;
});
