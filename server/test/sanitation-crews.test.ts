// Module 12 follow-up: contractor crews, invoices and simulated payouts (SN-13, SN-14). Synthetic contractors and fake payment references only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoCrewOne, demoCrewOutsider } from '../dev/demo.ts';
import { reconcileContracts } from '../src/sanitation-contracts.ts';
import { opsWorld } from './sanitation-ops-world.ts';

test('engagements: drafted by the officer, decided by a different approver; crews cannot be assigned before approval, outside their area or after suspension', async () => {
  const x = await opsWorld();
  const { w, h, ok } = x;
  await x.checklist('a');
  const a1 = await x.area('a'), a2 = await x.area('a');
  const draft = (await ok(h.request('/v1/sanitation/contracts', x.drafter.a, { requestKey: w.next('ctr'), code: x.crewEngagementCode, vendorName: 'Synthetic Cleaning Services', vendorRef: x.crewVendorRef,
    areas: [a1.id], ratePerRoundMinor: 25000, validFrom: '2027-01-09', validTo: '2027-03-01', reason: 'Synthetic engagement' }), 201)).contract;
  assert.equal(draft.status, 'pending');
  // Not assignable while pending.
  assert.ok(!(await x.choices(x.supervisor.a)).crew.some(c => c.personId === demoCrewOne));
  assert.equal((await x.schedule(a1.id, { assignee: demoCrewOne + '|works-contractor@temple-a' })).json().error, 'engagement_not_active');
  // The drafter cannot decide; a clerk cannot decide; the approver can; deciding twice is refused.
  assert.equal((await h.request('/v1/sanitation/contracts/decide', x.selfDraftApprover, { contract: draft.id, decision: 'approve', note: 'Own engagement (synthetic)' })).json().error, 'self_review_refused');
  assert.equal((await h.request('/v1/sanitation/contracts/decide', x.cleaner.a, { contract: draft.id, decision: 'approve', note: 'Not allowed (synthetic)' })).status, 403);
  const active = (await ok(h.request('/v1/sanitation/contracts/decide', x.approver.a, { contract: draft.id, decision: 'approve', note: 'Synthetic approval' }), 200)).contract;
  assert.deepEqual([active.status, active.decision.by], ['active', 'demo-tariff-approver']);
  assert.equal((await h.request('/v1/sanitation/contracts/decide', x.approver.a, { contract: draft.id, decision: 'reject', note: 'Too late (synthetic)' })).json().error, 'contract_already_decided');
  // Replays and key reuse.
  const body = { requestKey: 'ctr-fixed-key-0001', code: 'SYN-CREW-2', vendorName: 'Second vendor', vendorRef: 'SYN-VND-2', areas: [a2.id], ratePerRoundMinor: 10000, validFrom: '2027-01-09', validTo: '2027-02-01', reason: 'Synthetic second engagement' };
  assert.equal((await h.request('/v1/sanitation/contracts', x.drafter.a, body)).status, 201);
  assert.equal((await h.request('/v1/sanitation/contracts', x.drafter.a, body)).json().replayed, true);
  assert.equal((await h.request('/v1/sanitation/contracts', x.drafter.a, { ...body, ratePerRoundMinor: 10001 })).json().error, 'request_key_reused');
  assert.equal((await h.request('/v1/sanitation/contracts', x.drafter.a, { ...body, requestKey: w.next('ctr') })).json().error, 'engagement_code_taken');
  assert.equal((await h.request('/v1/sanitation/contracts', x.drafter.a, { ...body, requestKey: w.next('ctr'), code: 'SYN-CREW-3', ratePerRoundMinor: 99999999 })).json().error, 'invalid_rate');
  assert.equal((await h.request('/v1/sanitation/contracts', x.drafter.a, { ...body, requestKey: w.next('ctr'), code: 'SYN-CREW-3', validTo: '2029-01-01' })).json().error, 'engagement_too_long');
  // Rejection leaves the second engagement unusable.
  const second = (await w.ok(h.request('/v1/sanitation/contracts', x.drafter.a, { ...body, requestKey: w.next('ctr'), code: 'SYN-CREW-3', vendorRef: 'SYN-VND-3' }), 201)).contract;
  assert.equal((await ok(h.request('/v1/sanitation/contracts/decide', x.approver.a, { contract: second.id, decision: 'reject', note: 'Rate too high (synthetic)' }), 200)).contract.status, 'rejected');
  // Crew choices list the crew once the engagement is active; scope: area 1 only, never temple B's areas.
  const crew = await x.crewPick();
  assert.equal((await x.schedule(a2.id, { assignee: crew })).json().error, 'crew_not_scoped_to_area');
  const round = await x.once(a1.id, { assignee: crew });
  assert.equal(round.assignee.engagementCode, x.crewEngagementCode);
  assert.deepEqual([round.engagement.number.endsWith('/CTR/000001'), round.engagement.rateMinor], [true, 25000]);
  // The crew sees only its own rounds; the outsider (another contractor, no engagement) is refused at the temple; temple B's crew assignment has no engagement.
  const own = await ok(h.request('/v1/sanitation', x.crew.a), 200);
  assert.deepEqual(own.rounds.map((r: { id: string }) => r.id), [round.id]);
  assert.equal((await h.request('/v1/sanitation', x.outsider.a)).json().error, 'crew_not_engaged');
  assert.equal((await h.request('/v1/sanitation', x.crew.b)).json().error, 'crew_not_engaged');
  assert.equal((await h.request('/v1/sanitation/round?id=' + round.id, x.crew2.a)).status, 403, 'a second crew member of the same engagement cannot open the first one\'s round');
  assert.equal((await h.request('/v1/sanitation/contracts', x.crew.a)).status, 403, 'crew never see engagements or invoices');
  // Suspension cuts the crew\'s access at once and blocks new assignments; resuming restores it.
  await ok(h.request('/v1/sanitation/contracts/status', x.officer.a, { contract: draft.id, status: 'suspended', reason: 'Quality review (synthetic)' }), 200);
  assert.equal((await h.request('/v1/sanitation', x.crew.a)).json().error, 'crew_not_engaged');
  assert.equal((await x.schedule(a1.id, { assignee: crew, times: '12:00' })).json().error, 'engagement_not_active');
  await ok(h.request('/v1/sanitation/contracts/status', x.officer.a, { contract: draft.id, status: 'active', reason: 'Review done (synthetic)' }), 200);
  assert.equal((await h.request('/v1/sanitation', x.crew.a)).status, 200);
  // The audit chain holds every decision.
  const e = (await x.events()).map(y => y.action + ':' + y.outcome);
  assert.ok(e.includes('sanitation.contract.approve:allowed') && e.includes('sanitation.contract.reject:allowed') && e.includes('sanitation.contract.decide:denied'));
});

test('crew work to payment: verified rounds only, matching invoice, a different approver, simulated payout with retry, reconciliation', async () => {
  const x = await opsWorld();
  const { w, h, ok } = x;
  await x.checklist('a');
  const a1 = await x.area('a');
  const contract = await x.engagement('a', [a1.id]);
  // A recorded-but-uninspected round is not billable; a crew round only closes through an independent inspection.
  const r1 = await x.once(a1.id, { assignee: await x.crewPick() });
  x.minutes(35);
  const rec = await x.record(r1, x.crew.a);
  assert.equal(rec.status, 'submitted');
  assert.equal((await x.invoice(contract.id, 25000, 'VND-INV-001')).json().error, 'no_verified_rounds');
  assert.equal((await h.request('/v1/sanitation/rounds/inspect', x.crew.a, x.inspectBody(rec))).status, 403, 'the crew cannot inspect its own round');
  await ok(x.inspect(rec), 200);
  const r2 = await x.closedCrewRound(a1.id);
  assert.equal(r2.status, 'closed');
  // Matching: wrong total, unknown round, and the real invoice.
  assert.equal((await x.invoice(contract.id, 40000, 'VND-INV-001')).json().error, 'invoice_amount_mismatch');
  assert.equal((await x.invoice(contract.id, 50000, 'VND-INV-001', x.cleaner.a)).status, 403, 'only accounts staff record invoices');
  assert.equal((await x.invoice(contract.id, 50000, 'VND-INV-001', x.financeApprover.a)).status, 403, 'the approver does not record invoices');
  const recorded = await ok(x.invoice(contract.id, 50000, 'VND-INV-001'), 201);
  assert.deepEqual([recorded.invoice.status, recorded.invoice.expectedMinor, recorded.invoice.roundIds.length], ['matched', 50000, 2]);
  // Duplicate vendor invoice number, retry replay, and no round on two invoices.
  assert.equal((await x.invoice(contract.id, 50000, 'VND-INV-001')).json().error, 'invoice_ref_taken');
  assert.equal((await x.invoice(contract.id, 25000, 'VND-INV-002')).json().error, 'no_verified_rounds');
  const key = w.next('inv');
  assert.equal((await h.request('/v1/sanitation/invoices', x.accountant.a, { requestKey: key, contract: contract.id, vendorInvoiceRef: 'VND-INV-001', amountMinor: 50000 })).json().error, 'invoice_ref_taken');
  // A matched invoice\'s rounds cannot be double-billed; the approver is a different person with an authority instrument and amount limit.
  assert.equal((await x.decideInvoice(recorded.invoice.id, 'approve', x.accountant.a)).status, 403);
  assert.equal((await x.release(recorded.invoice.id)).json().error, 'invoice_not_approved');
  assert.equal(await h.workCount(x.financeApprover.a, 'Cleaning invoices for review', '/temple'), 1);
  const approved = await ok(x.decideInvoice(recorded.invoice.id), 200);
  assert.equal(await h.workCount(x.financeApprover.a, 'Cleaning invoices for review', '/temple'), 0);
  assert.equal(await h.workCount(x.accountant.a, 'Cleaning payments ready for release', '/temple'), 1);
  assert.deepEqual([approved.invoice.status, approved.invoice.decision.by, approved.invoice.decision.authorityReference.startsWith('SYN-AUTH-')], ['approved', 'demo-finance-approver', true]);
  assert.equal((await x.decideInvoice(recorded.invoice.id)).json().error, 'invoice_already_decided');
  // A round on an approved invoice cannot be reopened.
  assert.equal((await h.request('/v1/sanitation/rounds/reopen', x.supervisor.a, { round: r2.id, requestKey: w.next('reo'), category: 'devotee-complaint', reason: 'Devotee complaint about the floor (synthetic)' })).json().error, 'round_invoice_in_payment');
  // Payout: transient failure then success after the backoff; the provider is called idempotently and the ledger equals the paid invoices.
  x.payout.script('transient');
  const released = await ok(x.release(recorded.invoice.id), 200);
  assert.equal(await h.workCount(x.accountant.a, 'Cleaning payments ready for release', '/temple'), 0);
  assert.deepEqual([released.invoice.status, released.invoice.payout.state, released.invoice.payout.attempts, released.invoice.payout.lastError], ['approved', 'pending', 1, 'payout_provider_unavailable']);
  assert.equal(x.payout.payments.size, 0);
  assert.deepEqual(await x.demo.hospitality.sanitationContracts.sweep(), { attempted: 0, paid: 0 }, 'not before the backoff');
  x.h.advance(61_000);
  assert.deepEqual(await x.demo.hospitality.sanitationContracts.sweep(), { attempted: 1, paid: 1 });
  const paid = (await ok(h.request('/v1/sanitation/invoice?id=' + recorded.invoice.id, x.accountant.a), 200)).invoice;
  assert.deepEqual([paid.status, paid.payout.state, paid.payout.reference.startsWith('SIM-PAY-'), paid.payout.log.map((l: { outcome: string }) => l.outcome)], ['paid', 'paid', true, ['failed', 'paid']]);
  assert.equal(x.payout.payments.size, 1); assert.equal(x.payout.totalMinor, 50000);
  const again = await ok(x.release(recorded.invoice.id), 200);
  assert.equal(again.replayed, true); assert.equal(x.payout.payments.size, 1);
  // Permanent failure stops, notifies finance and accounts; a manual retry after the problem is resolved pays once. A lost response replays the same payment.
  const r3 = await x.closedCrewRound(a1.id), r4 = await x.closedCrewRound(a1.id);
  assert.deepEqual([r3.status, r4.status], ['closed', 'closed']);
  const inv2 = (await ok(x.invoice(contract.id, 50000, 'VND-INV-002'), 201)).invoice;
  await ok(x.decideInvoice(inv2.id), 200);
  x.payout.script('permanent');
  const failed = await ok(x.release(inv2.id), 200);
  assert.deepEqual([failed.invoice.status, failed.invoice.payout.state, failed.invoice.payout.lastError], ['payout_failed', 'failed', 'payout_account_rejected']);
  const finance = await ok(h.request('/v1/sanitation/notifications', x.financeApprover.a), 200);
  assert.ok(finance.notifications.some((n: { kind: string }) => n.kind === 'payout_failed'));
  assert.equal(x.payout.payments.size, 1, 'nothing was paid');
  x.payout.script('lose_response');
  const retried = await ok(x.release(inv2.id), 200);
  assert.equal(retried.invoice.payout.state, 'pending', 'the response was lost: not recorded yet');
  assert.equal(x.payout.payments.size, 2, 'the provider did take the money once');
  x.h.advance(61_000);
  await x.demo.hospitality.sanitationContracts.sweep();
  assert.equal(x.payout.payments.size, 2, 'the replay did not pay twice');
  const done = (await ok(h.request('/v1/sanitation/invoice?id=' + inv2.id, x.accountant.a), 200)).invoice;
  assert.equal(done.status, 'paid');
  // Rejection frees the rounds for a corrected invoice.
  const r5 = await x.closedCrewRound(a1.id);
  const inv3 = (await ok(x.invoice(contract.id, 25000, 'VND-INV-003'), 201)).invoice;
  assert.equal((await ok(x.decideInvoice(inv3.id, 'reject'), 200)).invoice.status, 'rejected');
  assert.equal((await ok(x.invoice(contract.id, 25000, 'VND-INV-003B'), 201)).invoice.roundIds[0], r5.id);
  // Reconciliation: verified = invoiced; approved and paid cover the two paid invoices; the provider ledger equals them; no round is on two invoices.
  const view = await x.contracts();
  assert.equal(view.reconciliation.ok, true, JSON.stringify(view.reconciliation));
  assert.deepEqual([view.reconciliation.totals.verifiedMinor, view.reconciliation.totals.invoicedMinor, view.reconciliation.totals.approvedMinor, view.reconciliation.totals.paidMinor], [125000, 125000, 100000, 100000]);
  // The pure reconciliation catches a forged duplicate claim and a ledger mismatch.
  const stored = view.invoices.find((i: { vendorInvoiceRef: string }) => i.vendorInvoiceRef === 'VND-INV-001');
  const bad = reconcileContracts(view.contracts, [stored, { ...stored, id: 'x', vendorInvoiceRef: 'DUP' }], [], new Map());
  assert.equal(bad.ok, false);
  // Segregation of duties with one person holding both roles (the synthetic super user): recording and approving the same invoice is refused.
  const r6 = await x.closedCrewRound(a1.id);
  const mine = (await ok(x.invoice(contract.id, 25000, 'VND-INV-004', x.superAccountant), 201)).invoice;
  assert.equal(r6.status, 'closed');
  assert.equal((await x.decideInvoice(mine.id, 'approve', x.superFinance)).json().error, 'self_review_refused');
  assert.equal((await x.decideInvoice(mine.id, 'approve', x.financeApprover.a)).status, 200);
  // Isolation: temple B sees none of A's engagements, invoices or payments.
  assert.equal((await ok(h.request('/v1/sanitation/contracts', x.accountant.b), 200)).invoices.length, 0);
  assert.equal((await h.request('/v1/sanitation/invoice?id=' + inv2.id, x.accountant.b)).status, 403);
  assert.equal((await h.request('/v1/sanitation/invoices/decide', x.financeApprover.b, { invoice: inv2.id, decision: 'approve', note: 'Cross temple (synthetic)' })).status, 403);
  // Crew roster removal: the outsider\'s id never appears among payees.
  assert.ok(![...x.payout.payments.values()].some(p => p.payee.includes(demoCrewOutsider)));
});

test('Ministry: counts only for engagements, invoices, consumables, sensors and SMS; no names, invoice numbers or readings; read only and jurisdiction scoped', async () => {
  const x = await opsWorld();
  const { w, h, ok } = x;
  await x.checklist('a');
  const a1 = await x.area('a');
  const contract = await x.engagement('a', [a1.id]);
  await x.closedCrewRound(a1.id);
  const inv = (await ok(x.invoice(contract.id, 25000, 'VND-MIN-001'), 201)).invoice;
  await ok(x.decideInvoice(inv.id), 200);
  await ok(x.release(inv.id), 200);
  await ok(h.request('/v1/sanitation/stock/items', x.storekeeper.a, { requestKey: w.next('itm'), code: 'PHENYL', name: 'Phenyl', unit: 'litre', lowStockAt: 5 }), 201);
  await x.demo.hospitality.rituals.deliver();
  const view = await ok(h.request('/v1/ministry/sanitation/temple?temple=' + x.t('a'), x.ministry1), 200);
  const o = view.operations;
  assert.deepEqual([o.contractsActive, o.crewRounds, o.crewRoundsInvoiced, o.invoices.paid, o.invoices.paidMinor, o.itemsActive, o.sensorsActive], [1, 1, 1, 1, 25000, 1, 0]);
  assert.ok(o.smsSent > 0 && o.smsFailed === 0);
  const text = JSON.stringify(view);
  for (const secret of ['Synthetic Cleaning Services', 'VND-MIN-001', 'SYN-VND-CLEAN', 'demo-crew-1', 'SIM-PAY-', 'SIM+000']) assert.ok(!text.includes(secret), 'no ' + secret + ' in the Ministry view');
  assert.equal((await h.request('/v1/ministry/sanitation/temple?temple=' + x.t('a'), x.ministry2)).status, 403, 'another district sees nothing');
  assert.equal((await h.request('/v1/sanitation/contracts', x.ministry1)).status, 403, 'the Ministry cannot open the temple\'s invoices');
  assert.equal((await h.request('/v1/sanitation/payouts', x.ministry1, { invoice: inv.id })).status, 403);
  const page = await h.request('/ministry/sanitation/temples/' + x.t('a'), x.ministry1);
  assert.equal(page.status, 200);
  assert.match(page.text, /data-ministry-sanitation-operations="1\|1\|0\|1\|0\|0"/);
});
