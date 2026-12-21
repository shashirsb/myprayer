// Pilgrim Amenities (module 14): footwear, baggage and phone deposits with claim tokens and check codes, return, wrong-code lock, lost tokens,
// custody and handover with blind counts, unclaimed items and disposal, phone seals, fees approved by a different person.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amenitiesWorld } from './amenities-world.ts';
import { upiPaid } from './upi-helper.ts';

const HOUR = 3_600_000;

test('deposit and reclaim: claim token and check code, rack and capacity, replay, the return frees the rack', async () => {
  const x = await amenitiesWorld();
  const { p, ok, req } = x;
  const pt = await x.point({ capacity: 2 });
  assert.equal(pt.status, 'open');
  // Custody first (AM-6): nobody holds the counter yet.
  const before = await x.deposit(pt);
  assert.equal(before.status, 403, before.text);
  await ok(x.charge(pt, p.attendant.a), 200);
  const second = await x.charge(pt, p.attendant2.a);
  assert.equal(second.status, 409, second.text);
  assert.equal(second.json().error, 'custody_already_held');
  const key = x.w.next('adp');
  const first = await ok(x.deposit(pt, p.attendant.a, { requestKey: key }));
  assert.match(first.deposit.token, /^FO\d+-0001$/);
  assert.match(first.checkCode, /^\d{4}$/);
  assert.equal(first.deposit.rack, 1);
  assert.ok(first.drawerUrl.includes('/issued?deposit='));
  // The check code is never stored on the record.
  assert.ok(!JSON.stringify(first.deposit).includes('"checkCode"'));
  const replay = await ok(x.deposit(pt, p.attendant.a, { requestKey: key }), 200);
  assert.equal(replay.deposit.id, first.deposit.id);
  assert.equal(replay.checkCode, first.checkCode);
  const reused = await x.deposit(pt, p.attendant.a, { requestKey: key, items: 3 });
  assert.equal(reused.status, 409);
  const two = await x.deposited(pt);
  assert.equal(two.deposit.rack, 2);
  const full = await x.deposit(pt);
  assert.equal(full.status, 409);
  assert.equal(full.json().error, 'point_full');
  // Another attendant at the same counter is not the custodian.
  const notCustodian = await x.deposit(pt, p.attendant2.a);
  assert.equal(notCustodian.status, 403);
  // Return on token and check code: rack 1 is free again and the next deposit takes it.
  const back = await ok(x.reclaim(first.deposit.token, first.checkCode), 200);
  assert.equal(back.deposit.status, 'returned');
  assert.equal(back.deposit.returned.via, 'token');
  const again = await x.reclaim(first.deposit.token, first.checkCode);
  assert.equal(again.status, 409);
  assert.equal(again.json().error, 'deposit_not_held');
  const third = await x.deposited(pt);
  assert.equal(third.deposit.rack, 1);
  const v = await x.view(pt);
  assert.equal(v.point.occupancy, 2);
  assert.equal(v.point.held, 2);
  // Readers see the audit lineage of the point and its deposits (allowed and refused).
  assert.ok(v.events.some((e: { action: string }) => e.action === 'amenity.deposit.create'));
  assert.ok(v.events.some((e: { action: string; outcome: string }) => e.action === 'amenity.deposit.return' && e.outcome === 'allowed'));
  // Evidence never names the check code.
  const evidence = JSON.stringify(await x.events());
  // Match the code as a whole JSON string value. A bare suffix match also hit hex digests and ids that happened to end in the same four digits.
  assert.ok(!evidence.includes('"' + first.checkCode + '"'), 'check code must not appear in evidence');
  assert.ok(!evidence.toLowerCase().includes('checkcode'));
  void req;
});

test('wrong check codes are counted, lock the deposit, and only a lost-token release by a supervisor returns it', async () => {
  const x = await amenitiesWorld();
  const { p, ok, req } = x;
  const pt = await x.point({ kind: 'baggage', capacity: 5 });
  await ok(x.charge(pt, p.attendant.a), 200);
  const { deposit: d, checkCode } = await x.deposited(pt, p.attendant.a, { items: 1, description: 'One blue suitcase' });
  const wrong = checkCode === '0000' ? '1111' : '0000';
  const r1 = await x.reclaim(d.token, wrong);
  assert.equal(r1.json().error, 'check_code_mismatch');
  await x.reclaim(d.token, wrong);
  const r3 = await x.reclaim(d.token, wrong);
  assert.equal(r3.status, 409);
  assert.equal(r3.json().error, 'deposit_locked');
  // Locked: even the right code is refused.
  const right = await x.reclaim(d.token, checkCode);
  assert.equal(right.json().error, 'deposit_locked');
  // The failures were committed (not rolled back with the refusal).
  const v = await x.view(pt);
  const rec = v.deposits.find((y: { id: string }) => y.id === d.id);
  assert.equal(rec.checkFailures, 3);
  assert.equal(rec.locked, true);
  // Lost token: the attendant records the claim; the attendant cannot decide it; the supervisor (a different person) releases it.
  const noIdNote = await req('/v1/amenities/deposits/lost', p.attendant.a, { deposit: d.id, description: 'Blue suitcase with a red tag' });
  assert.equal(noIdNote.status, 400);
  await ok(req('/v1/amenities/deposits/lost', p.attendant.a, { deposit: d.id, description: 'Blue suitcase with a red tag', idNote: 'Synthetic photo identity seen' }), 200);
  const attendantDecides = await req('/v1/amenities/deposits/lost/decide', p.attendant.a, { deposit: d.id, decision: 'approve', note: 'Looks right' });
  assert.equal(attendantDecides.status, 403);
  const released = await ok(req('/v1/amenities/deposits/lost/decide', p.supervisor.a, { deposit: d.id, decision: 'approve', note: 'Description matches the record' }), 200);
  assert.equal(released.deposit.status, 'released');
  assert.equal(released.deposit.returned.via, 'lost-token');
  assert.equal(released.deposit.returned.approvedBy, 'demo-amenity-supervisor');
  assert.equal((await x.view(pt)).point.occupancy, 0);
  const events = await x.events();
  assert.ok(events.some(e => e.action === 'amenity.deposit.return' && e.outcome !== 'allowed' && e.reason === 'deposit_locked'));
  assert.ok(events.some(e => e.action === 'amenity.deposit.lost.approve' && e.outcome === 'allowed'));
});

test('a lost-token claim is never decided by the person who recorded it', async () => {
  const x = await amenitiesWorld();
  const { p, ok, req, h } = x;
  // demo (the super test user) holds both the ticket-counter cashier role and the module-supervisor role at temple A.
  const pt = await x.point({ station: 'syn-counter-01', kind: 'baggage' });
  const cashier = p.cashier;
  await ok(x.charge(pt, cashier), 200);
  const { deposit: d } = await x.deposited(pt, cashier, { items: 1, description: 'Cloth bag' });
  await ok(req('/v1/amenities/deposits/lost', cashier, { deposit: d.id, description: 'Cloth bag, green', idNote: 'Synthetic identity seen' }), 200);
  const selfSupervisor = await h.signIn('demo', 'module-supervisor@temple-a');
  const self = await req('/v1/amenities/deposits/lost/decide', selfSupervisor, { deposit: d.id, decision: 'approve', note: 'Approving my own claim' });
  assert.equal(self.status, 403);
  assert.equal(self.json().error, 'self_review_refused');
  // While the claim is pending the token cannot be used.
  const r = await x.reclaim(d.token, '0000', cashier);
  assert.equal(r.json().error, 'lost_token_claim_pending');
  const rejected = await ok(req('/v1/amenities/deposits/lost/decide', p.supervisor.a, { deposit: d.id, decision: 'reject', note: 'Description does not match' }), 200);
  assert.equal(rejected.deposit.status, 'held');
  assert.equal(rejected.deposit.lostClaim.status, 'rejected');
});

test('phones: a seal number is required, the seal is checked on return, a broken seal needs a note and is recorded', async () => {
  const x = await amenitiesWorld();
  const { p, ok } = x;
  const pt = await x.point({ kind: 'phone', station: 'syn-amenity-02', capacity: 10 });
  await ok(x.charge(pt, p.attendantB2), 200);
  const noSeal = await x.deposit(pt, p.attendantB2, { items: 1, description: 'One phone' });
  assert.equal(noSeal.status, 400);
  assert.equal(noSeal.json().error, 'seal_required');
  // The same person at station 01 is not at this counter.
  const wrongStation = await x.deposit(pt, p.attendant.a, { items: 1, description: 'One phone', seal: 'SEAL-0001' });
  assert.equal(wrongStation.status, 403);
  const a = await x.deposited(pt, p.attendantB2, { items: 1, description: 'One phone, black', seal: 'seal-0001' });
  const b = await x.deposited(pt, p.attendantB2, { items: 2, description: 'Two phones', seal: 'SEAL-0002' });
  const unchecked = await x.reclaim(a.deposit.token, a.checkCode, p.attendantB2);
  assert.equal(unchecked.json().error, 'seal_check_required');
  const intact = await ok(x.reclaim(a.deposit.token, a.checkCode, p.attendantB2, { sealIntact: 'yes' }), 200);
  assert.equal(intact.deposit.returned.sealIntact, true);
  const brokenNoNote = await x.reclaim(b.deposit.token, b.checkCode, p.attendantB2, { sealIntact: 'no' });
  assert.equal(brokenNoNote.json().error, 'seal_note_required');
  const broken = await ok(x.reclaim(b.deposit.token, b.checkCode, p.attendantB2, { sealIntact: 'no', note: 'Seal torn at the flap, owner informed' }), 200);
  assert.equal(broken.deposit.sealBroken, true);
  const m = await ok(x.req('/v1/ministry/amenities', p.ministry1), 200);
  const rowA = m.rows.find((r: { temple: { id: string } }) => r.temple.id === 'syn-temple-a');
  assert.equal(rowA.sealsBroken, 1);
});

test('custody handover: blind count by the incoming attendant, deposits stop while it is open, a mismatch is disputed and resolved by a supervisor', async () => {
  const x = await amenitiesWorld();
  const { p, ok, req } = x;
  const pt = await x.point({ capacity: 10 });
  await ok(x.charge(pt, p.attendant.a), 200);
  for (let i = 0; i < 3; i++) await x.deposited(pt);
  // Not the custodian: cannot offer a handover.
  assert.equal((await req('/v1/amenities/handovers', p.attendant2.a, { point: pt.id, count: 3, requestKey: x.w.next('aho') })).status, 403);
  const ho = (await ok(req('/v1/amenities/handovers', p.attendant.a, { point: pt.id, count: 3, requestKey: x.w.next('aho') }))).handover;
  assert.equal(ho.status, 'pending');
  // While open, neither deposits nor returns.
  const blocked = await x.deposit(pt);
  assert.equal(blocked.json().error, 'handover_in_progress');
  // The incoming attendant's view is blind: no deposit list, no expected count.
  const blind = await x.view(pt, p.attendant2.a);
  assert.equal(blind.blind, true);
  assert.equal(blind.deposits.length, 0);
  assert.equal(blind.handovers[0].expected, -1);
  // The outgoing attendant cannot accept their own handover.
  const self = await req('/v1/amenities/handovers/accept', p.attendant.a, { handover: ho.id, count: 3 });
  assert.equal(self.json().error, 'handover_not_independent');
  const accepted = await ok(req('/v1/amenities/handovers/accept', p.attendant2.a, { handover: ho.id, count: 3 }), 200);
  assert.equal(accepted.handover.status, 'accepted');
  assert.equal(accepted.point.custodian.personId, 'demo-second-attendant');
  // The new custodian works; the old one no longer can.
  await x.deposited(pt, p.attendant2.a);
  assert.equal((await x.deposit(pt, p.attendant.a)).status, 403);
  // A mismatched count: disputed; the incoming attendant still takes custody; a supervisor who was neither side resolves it.
  const ho2 = (await ok(req('/v1/amenities/handovers', p.attendant2.a, { point: pt.id, count: 4, requestKey: x.w.next('aho') }))).handover;
  const disputed = await ok(req('/v1/amenities/handovers/accept', p.attendant.a, { handover: ho2.id, count: 3 }), 200);
  assert.equal(disputed.handover.status, 'disputed');
  const attendantResolves = await req('/v1/amenities/handovers/resolve', p.attendant.a, { handover: ho2.id, note: 'Counted again' });
  assert.equal(attendantResolves.status, 403);
  const resolved = await ok(req('/v1/amenities/handovers/resolve', p.supervisor.a, { handover: ho2.id, note: 'Recounted with both attendants: 4 items on the racks' }), 200);
  assert.equal(resolved.handover.status, 'resolved');
  // Takeover by the supervisor when the custodian is absent: to an attendant of this counter only.
  const choices = await ok(req('/v1/amenities/choices', p.supervisor.a), 200);
  const target = choices.attendants.find((a: { personId: string; station: string }) => a.personId === 'demo-second-attendant' && a.station === 'syn-amenity-01');
  const outsider = choices.attendants.find((a: { station: string }) => a.station === 'syn-parking-01');
  const refusedTarget = await req('/v1/amenities/handovers/takeover', p.supervisor.a, { point: pt.id, person: outsider.personId + '|' + outsider.assignmentId, count: 4, reason: 'Attendant absent', requestKey: x.w.next('aho') });
  assert.equal(refusedTarget.json().error, 'attendant_not_eligible');
  const taken = await ok(req('/v1/amenities/handovers/takeover', p.supervisor.a, { point: pt.id, person: target.personId + '|' + target.assignmentId, count: 4, reason: 'Attendant absent, recounted', requestKey: x.w.next('aho') }), 200);
  assert.equal(taken.handover.kind, 'takeover');
  assert.equal(taken.handover.status, 'accepted');
});

test('unclaimed items: the sweep moves them off the rack, they can still be returned, disposal after retention needs a different approver', async () => {
  const x = await amenitiesWorld();
  const { p, ok, req, h } = x;
  const pt = await x.point({ kind: 'baggage', capacity: 5 });
  await ok(x.charge(pt, p.attendant.a), 200);
  const a = await x.deposited(pt, p.attendant.a, { items: 1, description: 'Trunk with brass lock' });
  const b = await x.deposited(pt, p.attendant.a, { items: 1, description: 'Rice sack' });
  h.advance(25 * HOUR);
  const swept = await h.hospitality.sweep();
  assert.equal(swept.amenities.unclaimed, 2);
  await x.jump(0);
  let v = await x.view(pt);
  assert.equal(v.point.occupancy, 0);
  assert.equal(v.point.unclaimed, 2);
  // Still returnable on token and code.
  const back = await ok(x.reclaim(a.deposit.token, a.checkCode), 200);
  assert.equal(back.deposit.status, 'returned');
  // Disposal before the retention period: refused.
  const early = await req('/v1/amenities/deposits/disposal', p.supervisor.a, { deposit: b.deposit.id, method: 'police', reason: 'Unclaimed beyond retention' });
  assert.equal(early.json().error, 'retention_not_over');
  await x.jump(31 * 24 * HOUR);
  const attendantProposes = await req('/v1/amenities/deposits/disposal', p.attendant.a, { deposit: b.deposit.id, method: 'police', reason: 'Unclaimed beyond retention' });
  assert.equal(attendantProposes.status, 403);
  await ok(req('/v1/amenities/deposits/disposal', p.supervisor.a, { deposit: b.deposit.id, method: 'police', reason: 'Unclaimed beyond retention' }), 200);
  // The supervisor holds no policy approval power; the approver decides.
  assert.equal((await req('/v1/amenities/deposits/disposal/decide', p.supervisor.a, { deposit: b.deposit.id, decision: 'approve', note: 'Hand over to police' })).status, 403);
  const done = await ok(req('/v1/amenities/deposits/disposal/decide', p.approver.a, { deposit: b.deposit.id, decision: 'approve', note: 'Hand over to the police station with the register' }), 200);
  assert.equal(done.deposit.status, 'disposed');
  assert.ok(done.deposit.disposal.authorityReference);
  v = await x.view(pt);
  assert.equal(v.point.unclaimed, 0);
  const events = await x.events();
  assert.ok(events.some(e => e.action === 'amenity.deposit.unclaimed' && e.actorType === 'service'));
  assert.ok(events.some(e => e.action === 'amenity.deposit.disposal.approve'));
});

test('fees: proposed by the officer, approved by a different person, charged on deposit with a recorded payment', async () => {
  const x = await amenitiesWorld();
  const { p, ok, req, h } = x;
  const pt = await x.point({ kind: 'baggage', capacity: 5 });
  await ok(req('/v1/amenities/fees', p.officer.a, { point: pt.id, unit: 'item', amount: '10', reason: 'Synthetic cloak-room fee' }), 200);
  // Approval by the proposer (the super test user also holds the approver role): refused as self-review.
  const self = await req('/v1/amenities/fees/decide', p.self, { point: pt.id, decision: 'approve', note: 'Approving my own fee' });
  assert.equal(self.status, 403);
  assert.equal(self.json().error, 'self_review_refused');
  const above = await req('/v1/amenities/fees', p.officer.a, { point: pt.id, unit: 'item', amount: '900', reason: 'Too high' });
  assert.equal(above.json().error, 'fee_above_limit');   // AM-1 ceiling (provisional ₹500)
  const pending = await req('/v1/amenities/fees', p.officer.a, { point: pt.id, unit: 'item', amount: '15', reason: 'A second proposal' });
  assert.equal(pending.json().error, 'fee_proposal_pending');
  await ok(req('/v1/amenities/fees/decide', p.approver.a, { point: pt.id, decision: 'approve', note: 'Synthetic approval' }), 200);
  await ok(x.charge(pt, p.attendant.a), 200);
  const unpaid = await x.deposit(pt, p.attendant.a, { items: 2 });
  assert.equal(unpaid.json().error, 'payment_mode_required');
  const changed = await x.deposit(pt, p.attendant.a, { items: 2, payment: { mode: 'cash', amount: '10' } });
  assert.equal(changed.json().error, 'charge_changed');
  const paid = await ok(x.deposit(pt, p.attendant.a, { items: 2, payment: { mode: 'cash', amount: '20' } }));
  assert.equal(paid.deposit.fee.amountMinor, 2000);
  assert.equal(paid.deposit.fee.mode, 'cash');
  const upiRef = await upiPaid(x.h, p.attendant.a, '10');
  const upi = await ok(x.deposit(pt, p.attendant.a, { items: 1, payment: { mode: 'upi', reference: upiRef } }));
  assert.equal(upi.deposit.fee.reference, upiRef);
  const v = await x.view(pt);
  assert.equal(v.collections.cash.amountMinor, 2000);
  assert.equal(v.collections.upi.amountMinor, 1000);
  void h;
});
