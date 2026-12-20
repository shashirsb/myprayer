// Module 16: the Executive Officer's own requests are approved at once and marked (Shashi 2026-12-20: "auto approved for EO"); everyone else is
// unchanged: a requester never approves their own request, and a requester who holds an approving role (not the EO) leaves it for the EO.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoTenderAccountant, demoTenderOfficer } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { eoOwnReason } from '../src/eo-own.ts';
import { addDays } from '../src/hospitality-core.ts';
import { istDay } from '../src/settlement.ts';
import { tendersWorld } from './tenders-world.ts';

const BIG = 'PLINTH; Plinth repair; cum; 600; 2000\nPAINT; Wall painting; sqm; 100; 100';   // ₹12,10,000: above the lower roles' limit, within the EO's

// A person who holds the working seat AND the EO-final seat at temple A (a small temple where the officer is also the EO).
async function withEoSeat(x: Awaited<ReturnType<typeof tendersWorld>>, login: string) {
  const account = (x.h as unknown as { accounts: Map<string, { assignments: unknown[]; developmentTester?: boolean }> }).accounts.get(login);
  assert.ok(account, login + ' exists');
  account.developmentTester = false;   // a real person: their seats at one place are joined (a development tester keeps the one seat they picked)
  const own = account.assignments.find(a => (a as { institution: string }).institution === 'syn-temple-a') as { institution: string; jurisdiction?: string };
  account.assignments.push({ ...assignmentFor('executive-officer', { institution: own.institution, jurisdiction: own.jurisdiction } as never, x.h.clock().getTime(), true, true), id: 'executive-officer-final@temple-a' });
  x.h.resetSessions();
}

test('EO-own: the EO who raises a tender, a vendor or a rate contract has the approval done at once, marked; a normal officer still waits', async () => {
  const x = await tendersWorld({ env: { MYPRAYER_JOIN_SEATS: '1' }, activate: { tenders: ['a', 'b'] } });
  const { ok, req, who } = x;
  // Control: the ordinary officer's tender waits for the sanction, and the officer cannot sanction it.
  const plain = await x.create({ code: 'TND-1' });
  assert.equal((await ok(req('/v1/tenders/route', await who.officer(), { tender: plain.id }), 200)).tender.status, 'routed');
  assert.equal((await req('/v1/tenders/sanction', await who.officer(), { tender: plain.id, decision: 'approve', reason: 'My own request' })).status, 403);

  await withEoSeat(x, demoTenderOfficer);
  const officerEo = await x.as(demoTenderOfficer, 'procurement-officer');
  // Vendor: registered and verified at once.
  const vv = (await ok(req('/v1/tenders/vendors', officerEo, { requestKey: x.w.next('ven'), name: 'Own Builders', registrationRef: 'SYN-REG-7001', city: 'Mysuru', categories: 'works' }))).vendor;
  assert.equal(vv.status, 'verified');
  assert.equal(vv.verification.note, eoOwnReason);
  // Tender: sanctioned at once, small and large (the EO's limit covers it).
  for (const [code, fields] of [['TND-2', {}], ['TND-3', { items: BIG }]] as const) {
    const t = await x.create({ code, ...fields });
    const routed = await ok(req('/v1/tenders/route', officerEo, { tender: t.id }), 200);
    assert.equal(routed.tender.status, 'sanctioned', code + ' is sanctioned at once');
    assert.equal(routed.tender.sanction.reason, eoOwnReason);
  }
  // The trail names the automatic approval.
  assert.ok((await x.events()).some(e => e.action === 'tender.sanction.approve' && (e.detail as { autoApproved?: boolean })?.autoApproved === true));
});

test('EO-own: a contract change and a bill recorded by the EO are approved at once; a rate contract is executed at once', async () => {
  const x = await tendersWorld({ env: { MYPRAYER_JOIN_SEATS: '1' } });
  const { ok, req, who, day } = x;
  const a = await x.active();
  await withEoSeat(x, demoTenderOfficer);
  await withEoSeat(x, demoTenderAccountant);
  const officerEo = await x.as(demoTenderOfficer, 'procurement-officer');
  const c = a.contract;
  const amd = (await ok(req('/v1/works/amendments', officerEo, { contract: c.id, requestKey: x.w.next('amd'), kind: 'time', newEndDay: addDays(c.endDay, 10), reason: 'More days for the plinth' }))).amendment;
  const decided = (await x.contractView(c.id, officerEo)).amendments.find((m: { id: string }) => m.id === amd.id);
  assert.equal(decided.status, 'approved');
  assert.equal(decided.decision.reason, eoOwnReason);
  // A bill recorded by the EO (accountant seat): approved at once.
  await x.at(day(10), '11:00');
  const m = (await ok(req('/v1/works/measurements', await who.engineer(), { contract: c.id, requestKey: x.w.next('msr'), itemCode: 'PLINTH', quantity: 4, day: day(10), location: 'South wall' }))).measurement;
  await ok(req('/v1/works/measurements/acknowledge', await who.vendor(1, a.tender.code), { measurement: m.id }), 200);
  await ok(req('/v1/works/measurements/check', await who.certifier(), { measurement: m.id, outcome: 'certified', note: 'Synthetic check measurement' }), 200);
  const accountantEo = await x.as(demoTenderAccountant, 'accountant');
  const bill = (await ok(req('/v1/works/bills', accountantEo, { contract: c.id, requestKey: x.w.next('bil'), kind: 'running' }))).bill;
  const billAfter = (await x.contractView(c.id, accountantEo)).bills.find((b: { id: string }) => b.id === bill.id);
  assert.equal(billAfter.status, 'approved');
  assert.equal(billAfter.decision.reason, eoOwnReason);
});

test('EO-own: a rate contract the EO drafts is executed at once, marked; an ordinary officer\'s waits for the EO', async () => {
  const x = await tendersWorld({ env: { MYPRAYER_JOIN_SEATS: '1' } });
  const { ok, req, who, w } = x;
  const a = await x.awarded();
  const draft = (id: string, s: string) => req('/v1/tenders/rate-contracts', s, { tender: id, requestKey: w.next('rc'), validFrom: istDay(x.h.clock()), validTo: addDays(istDay(x.h.clock()), 180), ceilings: 'PLINTH=20\nPAINT=200' });
  const plain = (await ok(draft(a.tender.id, await who.officer()))).rateContract;
  assert.equal(plain.status, 'draft', 'the ordinary officer\'s rate contract waits');
  assert.equal((await req('/v1/tenders/rate-contracts/execute', await who.officer(), { rateContract: plain.id, reason: 'Self execution' })).status, 403);
  const a2 = await x.awarded({ code: 'TND-2' });
  await withEoSeat(x, demoTenderOfficer);
  const mine = (await ok(draft(a2.tender.id, await x.as(demoTenderOfficer, 'procurement-officer')))).rateContract;
  assert.equal(mine.status, 'active');
  assert.equal(mine.execution.reason, eoOwnReason);
});

test('EO-own: a person who holds an approving role but is not the EO cannot approve their own request', async () => {
  const x = await tendersWorld();
  const { ok, req, who } = x;
  const t = await x.create({ code: 'TND-1' });
  await ok(req('/v1/tenders/route', await who.officer(), { tender: t.id }), 200);
  const own = await req('/v1/tenders/sanction', await who.officer(), { tender: t.id, decision: 'approve', reason: 'My own request' });
  assert.equal(own.status, 403);
});
