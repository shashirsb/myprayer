// M18-03 (pre-GCP batch 2): red-flag sources added after module 18: unpaid amenity refunds, overdue works milestones and unpaid approved works
// bills. Each signal reads the record its module keeps, respects its OV-1 threshold (proposed values, demo policy only), is raised once per
// subject (rescans do not duplicate), stays within the temple, and marks the critical cases (refund outcome unknown, payout failed) high.
// Clock: 2027-01-10 10:00 IST (test/hospitality-world.ts). Records are inserted directly as synthetic fixtures.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { demoOvDeputy } from '../dev/demo.ts';
import { addDays } from '../src/hospitality-core.ts';
import { oversightDefaults } from '../src/oversight-policy.ts';
import { hospitalityWorld } from './hospitality-world.ts';

test('new red-flag sources: amenity refunds, works milestones and works bills flag past their thresholds, once, per temple, critical cases high', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [], oversight: ['a', 'b'] } });
  const h = w.h;
  w.minute();
  const deputy = await h.signIn(demoOvDeputy, 'deputy-commissioner@syn-state@syn-dist-1');
  const at = (daysAgo: number) => new Date(h.clock().getTime() - daysAgo * 86_400_000).toISOString();
  let n = 0;
  const put = (kind: 'amenityServiceBookings' | 'worksContracts' | 'worksBills', doc: Record<string, unknown>) => h.hospitalityStore.transact(tx => tx.insert(kind, doc as never));
  const refund = (temple: string, daysAgo: number, status: string) => put('amenityServiceBookings', { id: randomUUID(), institution: temple, number: 'SYN/AVB/' + (++n), seq: n, serviceCode: 'VP1', serviceName: 'Vahana pooja',
    serviceId: 's', pointId: 'p', requestKey: 'k' + n, fingerprint: 'f', day: addDays(w.today, -daysAgo), vehicleClass: 'car', plateMasked: 'KA••••12', devoteeName: 'Synthetic', status: 'cancelled',
    refund: { status, amountMinor: 10100, dueAt: at(daysAgo), attempts: status === 'due' ? 0 : 1 }, bookedBy: 'x', bookedAt: at(daysAgo), version: 1, history: [], synthetic: true });
  const contract = (temple: string, milestones: { dueDay: string; status: string }[], status = 'active') => put('worksContracts', { id: randomUUID(), institution: temple, number: 'SYN/WC/' + (++n), seq: n,
    requestKey: 'k' + n, tenderId: 't', tenderNumber: 'T', workRef: 'W', vendorId: 'v', vendorName: 'Synthetic Works Co', vendorRef: 'V', title: 'Synthetic work', items: [], originalValueMinor: 1, valueMinor: 1,
    startDay: addDays(w.today, -90), endDay: addDays(w.today, 90), originalEndDay: addDays(w.today, 90), securityReference: 'S', securityMinor: 1,
    milestones: milestones.map((m, i) => ({ id: 'm' + i, name: 'Milestone ' + (i + 1), weight: 1, progress: 0, ...m })), status, draftedBy: 'x', draftedAt: at(90), version: 1, history: [], synthetic: true });
  const bill = (temple: string, approvedDaysAgo: number, status: string) => put('worksBills', { id: randomUUID(), institution: temple, contractId: 'c', contractNumber: 'SYN/WC/X', vendorName: 'Synthetic Works Co',
    number: 'SYN/WB/' + (++n), seq: n, requestKey: 'k' + n, kind: 'running', measurementIds: [], grossMinor: 100000, retentionMinor: 5000, netMinor: 95000, status, recordedBy: 'x', recordedAt: at(approvedDaysAgo + 1),
    decision: { by: 'y', at: at(approvedDaysAgo), outcome: 'approved', reason: 'Synthetic', authorityReference: 'SYN-AUTH' }, version: 1, history: [], synthetic: true });
  const A = w.temple('a'), B = w.temple('b');
  const d = oversightDefaults;
  // Amenity refunds (threshold 7 days): below, at, paid, outcome unknown (critical → high).
  await refund(A, d.amenityRefundOverdueDays - 1, 'due');
  await refund(A, d.amenityRefundOverdueDays, 'due');
  await refund(A, 40, 'paid');
  await refund(A, d.amenityRefundOverdueDays + 1, 'unknown');
  // Works milestones (threshold 14 days): one overdue open, one overdue but certified, one not yet due; a completed contract is not watched.
  await contract(A, [{ dueDay: addDays(w.today, -d.worksMilestoneOverdueDays), status: 'open' }, { dueDay: addDays(w.today, -60), status: 'certified' }, { dueDay: addDays(w.today, 5), status: 'open' }]);
  await contract(A, [{ dueDay: addDays(w.today, -60), status: 'claimed' }], 'completed');
  // Works bills (threshold 30 days): approved long ago, payout failed (critical), recently approved, already paid.
  await bill(A, d.worksBillUnpaidDays + 2, 'approved');
  await bill(A, d.worksBillUnpaidDays, 'payout_failed');
  await bill(A, 3, 'approved');
  await bill(A, 90, 'paid');
  // Temple B's own overdue refund flags temple B only.
  await refund(B, 30, 'failed');
  const first = await h.request('/v1/oversight/scan', deputy, {});
  assert.equal(first.status, 200, first.text);
  // The Ministry list (API) shows them; facts are read from the stored flags.
  const listed = (await h.request('/v1/oversight/flags', deputy)).json() as { flags: { institution: string; kind: string }[] };
  const list = { flags: await h.hospitalityStore.find('ovFlags', {}, 1000) };
  assert.deepEqual(listed.flags.map(f => f.kind).sort(), list.flags.map(f => f.kind).sort(), 'the district officer sees every flag raised in the district');
  const mine = (t: string, k: string) => list.flags.filter(f => f.institution === t && f.kind === k);
  assert.equal(mine(A, 'amenity_refund_overdue').length, 2);
  assert.deepEqual(mine(A, 'amenity_refund_overdue').map(f => [f.facts.refundStatus, f.severity]).sort(), [['due', 'medium'], ['unknown', 'high']]);
  assert.equal(mine(A, 'works_milestone_overdue').length, 1);
  assert.equal(mine(A, 'works_milestone_overdue')[0].facts.milestone, 'Milestone 1');
  assert.deepEqual(mine(A, 'works_bill_unpaid').map(f => [f.facts.billStatus, f.severity]).sort(), [['approved', 'medium'], ['payout_failed', 'high']]);
  assert.deepEqual(mine(B, 'amenity_refund_overdue').map(f => f.facts.refundStatus), ['failed']);
  assert.equal(list.flags.filter(f => f.institution === A).length, 5);
  // A second scan raises nothing new.
  const again = await h.request('/v1/oversight/scan', deputy, {});
  assert.equal(again.json().raised, 0, again.text);
  assert.equal((await h.hospitalityStore.find('ovFlags', {}, 1000)).length, list.flags.length);
});

test('heritage red flags (fund-collection store): valuables not returned, discrepancies unanswered, insurance lapsed; once, per temple', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [], oversight: ['a', 'b'] } });
  const h = w.h;
  w.minute();
  const deputy = await h.signIn(demoOvDeputy, 'deputy-commissioner@syn-state@syn-dist-1');
  const funds = (h as unknown as { fundStore: { transact<T>(run: (tx: { insert(kind: string, doc: unknown): Promise<string> }) => Promise<T>): Promise<T> } }).fundStore;
  const put = (kind: string, doc: Record<string, unknown>) => funds.transact(tx => tx.insert(kind, { synthetic: true, version: 1, history: [], ...doc }));
  const ago = (hours: number) => new Date(h.clock().getTime() - hours * 3_600_000).toISOString();
  const A = w.temple('a'), B = w.temple('b');
  let n = 0;
  const issue = (t: string, dueHoursAgo: number, status: string) => put('heritageIssues', { id: randomUUID(), institution: t, number: 'SYN/HI/' + (++n), requestKey: 'k' + n, valuableId: 'v' + n,
    registerNumber: 'SYN/VR/' + n, purpose: 'Utsava', occasion: 'Synthetic', recipient: 'p', requestedBy: 'x', requestedAt: ago(100), outAt: ago(90), dueBack: ago(dueHoursAgo), status, ...(status !== 'returned' ? { open: true } : {}) });
  const discrepancy = (t: string, dueDaysAgo: number, status: string, escalation?: string) => put('heritageDiscrepancies', { id: randomUUID(), institution: t, number: 'SYN/HD/' + (++n), sourceKey: 's' + n,
    source: { kind: 'inspection', id: 'i', number: 'I' }, valuableId: 'v', registerNumber: 'SYN/VR/' + n, kind: 'weight_mismatch', facts: {}, owner: 'o', raisedAt: ago(500), dueDay: addDays(w.today, -dueDaysAgo), status,
    ...(escalation ? { escalation } : {}) });
  const cover = (t: string, endDaysAgo: number, status = 'bound') => put('heritageCoverages', { id: randomUUID(), institution: t, number: 'SYN/HC/' + (++n), requestKey: 'k' + n, insurer: 'sim', insurerName: 'Synthetic Insurer',
    startDay: addDays(w.today, -365 - endDaysAgo), endDay: addDays(w.today, -endDaysAgo), sumInsuredMinor: 1, premiumMinor: 1, items: [], status, proposedBy: 'x', proposedAt: ago(9000) });
  await issue(A, 30, 'issued');                 // 1 day 6 h past due: flag (high)
  await issue(A, 10, 'issued');                 // within a day: no flag
  await issue(A, 200, 'returned');              // returned: no flag
  await discrepancy(A, 7, 'open');              // at the threshold: flag
  await discrepancy(A, 10, 'open', 'ministry'); // escalated to the Ministry: high
  await discrepancy(A, 30, 'closed');           // closed: no flag
  await cover(A, 3);                            // ended 3 days ago, nothing in force: flag
  await cover(B, -30);                          // B is covered (ends in 30 days): no flag
  await issue(B, 72, 'return_offered');         // B's own overdue return
  assert.equal((await h.request('/v1/oversight/scan', deputy, {})).status, 200);
  const flags = await h.hospitalityStore.find('ovFlags', {}, 1000);
  const of = (t: string, k: string) => flags.filter(f => f.institution === t && f.kind === k);
  assert.deepEqual(of(A, 'heritage_return_overdue').map(f => f.severity), ['high']);
  assert.deepEqual(of(A, 'heritage_discrepancy_overdue').map(f => f.severity).sort(), ['high', 'medium']);
  assert.equal(of(A, 'heritage_cover_lapsed').length, 1);
  assert.equal(of(B, 'heritage_cover_lapsed').length, 0);
  assert.equal(of(B, 'heritage_return_overdue').length, 1);
  assert.equal((await h.request('/v1/oversight/scan', deputy, {})).json().raised, 0, 'a rescan raises nothing new');
});
