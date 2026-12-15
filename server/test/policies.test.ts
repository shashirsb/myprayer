// Versioned, effective-dated refund and gate-exception policies (docs/modules/policies.md): proposal by the executive officer, approval
// by an independent appointed administrator, scope, retries and races, effective-date boundaries, recorded versions on decisions,
// the booked-day limit at request and at approval, and the production fail-closed rule. Synthetic data, in-memory demo stores.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoLogin, demoFinanceApprover, demoTicketingSupervisor } from '../dev/demo.ts';
import { memoryPolicies } from '../dev/policies.ts';
import { makePolicies, pilotDefaults } from '../src/policy.ts';
import { localDay } from '../src/ticketing.ts';
import { bookingWorld } from './booking-world.ts';
import { checkTicketRefund } from './refund-steps.ts';

let n = 0;
const key = () => 'policy-key-' + String(++n).padStart(4, '0');
const istLocal = (ms: number) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 16);

test('policy versions: proposed by the EO, approved by an independent administrator of the same temple; retries, bounds, scope, self-approval and races are refused or idempotent; audited', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const at = (minutes: number) => istLocal(h.clock().getTime() + minutes * 60_000);
  const propose = (body: object, who = w.officer.a) => h.request('/v1/policies/propose', who, body);
  // Pilot defaults are in effect and labelled.
  const page = await h.request('/temple/policies', w.officer.a);
  assert.equal(page.status, 200);
  assert.match(page.text, /data-policy-current="refund"[^]*Pilot default v0[^]*Demo\/pilot only/);
  assert.match(page.text, /data-policy-current="gate_exception"[^]*30 min; only on the booked IST day/);

  const body = { key: key(), kind: 'gate_exception', effectiveFrom: at(60), reason: 'Busier festival gate', parameters: { expiryMinutes: '45', bookedDayOnly: 'true' } };
  const first = await propose(body);
  assert.equal(first.status, 201, first.text);
  assert.deepEqual([first.json().policy.version, first.json().policy.status, first.json().policy.parameters], [1, 'proposed', { expiryMinutes: 45, bookedDayOnly: true }]);
  const retry = await propose(body);
  assert.deepEqual([retry.status, retry.json().policy.id, retry.json().policy.replayed], [200, first.json().policy.id, true]);
  assert.equal((await propose({ ...body, parameters: { expiryMinutes: '50', bookedDayOnly: 'true' } })).json().error, 'request_key_reused');
  // Bounds, retroactive starts, roles and the production sign-off (never settable here).
  assert.equal((await propose({ ...body, key: key(), parameters: { expiryMinutes: '3', bookedDayOnly: 'true' } })).json().error, 'invalid_policy_parameters');
  assert.equal((await propose({ ...body, key: key(), kind: 'refund', parameters: { requestCutoffMinutesBeforeStart: '99999', allowDuringSuspension: 'true' } })).json().error, 'invalid_policy_parameters');
  assert.equal((await propose({ ...body, key: key(), effectiveFrom: at(-10) })).json().error, 'invalid_effective_from');
  assert.equal((await propose({ ...body, key: key() }, w.cashier.a)).status, 403);
  const signed = await propose({ ...body, key: key(), productionSignOff: { by: 'me', at: new Date().toISOString(), reference: 'X' } });
  assert.equal(signed.json().policy.productionSignOff, undefined, 'a production sign-off cannot be supplied');

  // Decisions: self-approval refused (the same person also holds an administrator assignment), another temple answers 404, reject needs a reason.
  const self = await h.signIn(demoLogin, 'appointed-administrator@temple-a');
  assert.equal((await h.request('/v1/policies/decide', self, { policy: first.json().policy.id, decision: 'approve' })).json().error, 'permission_denied');
  assert.equal((await h.request('/v1/policies/decide', w.admin.b, { policy: first.json().policy.id, decision: 'approve' })).status, 404);
  assert.equal((await h.request('/v1/policies/decide', w.admin.a, { policy: first.json().policy.id, decision: 'reject' })).json().error, 'reason_required');
  assert.equal((await h.request('/v1/policies/decide', w.cashier.a, { policy: first.json().policy.id, decision: 'approve' })).status, 403);
  // Two approvals race: exactly one decides.
  const both = await Promise.all([1, 2].map(() => h.request('/v1/policies/decide', w.admin.a, { policy: first.json().policy.id, decision: 'approve', note: 'Agreed' })));
  assert.deepEqual(both.map(r => r.status).sort(), [200, 409]);
  const approved = both.find(r => r.status === 200)!.json().policy;
  assert.equal(approved.effectiveFrom, approved.requestedEffectiveFrom, 'a future start is kept');
  // Not yet in effect: the pilot default still applies; from its start the version applies.
  assert.equal((await h.policies.resolve('syn-temple-a', 'gate_exception', h.clock()))!.applied.version, 0);
  assert.equal((await h.policies.resolve('syn-temple-a', 'gate_exception', new Date(Date.parse(approved.effectiveFrom) - 1)))!.applied.version, 0);
  assert.equal((await h.policies.resolve('syn-temple-a', 'gate_exception', new Date(approved.effectiveFrom)))!.applied.version, 1);
  assert.equal((await h.policies.resolve('syn-temple-b', 'gate_exception', new Date(approved.effectiveFrom)))!.applied.version, 0, 'temple B is untouched');
  // A proposal approved after its requested start takes effect at approval, never retroactively.
  const late = (await propose({ key: key(), kind: 'refund', effectiveFrom: at(1), reason: 'Close refunds an hour before', parameters: { requestCutoffMinutesBeforeStart: '60', allowDuringSuspension: 'true' } })).json().policy;
  h.advance(5 * 60_000);
  const decided = (await h.request('/v1/policies/decide', w.admin.a, { policy: late.id, decision: 'approve' })).json().policy;
  // Effective from the approval instant (the demo clock follows real time, so compare with the instants around the call).
  assert.equal(decided.effectiveFrom, decided.decidedAt);
  assert.ok(decided.effectiveFrom > decided.requestedEffectiveFrom && decided.effectiveFrom <= h.clock().toISOString());

  const events = await h.events();
  assert.equal(events.filter(e => e.action === 'policy.propose' && e.outcome === 'allowed').length, 3, 'retries write no second event');
  assert.ok(events.some(e => e.action === 'policy.decide' && e.outcome === 'allowed' && e.detail?.replaces === 'pilot_default:0'));
  for (const r of ['request_key_reused', 'invalid_policy_parameters', 'invalid_effective_from', 'reason_required', 'not_found', 'self_approval_refused', 'policy_already_decided']) {
    assert.ok(events.some(e => e.action.startsWith('policy.') && e.outcome === 'denied' && e.reason === r), r);
  }
  const versions = await h.request('/temple/policies', w.admin.a);
  assert.match(versions.text, /data-policy-versions/);
  assert.match(versions.text, /from approval \(requested earlier\)/);
});

test('refund policy: the version in effect at the request decides the window (boundary to the millisecond); the request records it and its approval keeps it after a newer version starts', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const slot = w.slotOf(w.slot.a);   // tomorrow 06:00–07:00 IST
  const start = Date.parse(slot.startsAt);
  const paid = async () => { const o = await w.order('a', (await w.hold('a', 1)).id); await w.capture('a', o); return o; };
  const one = await paid(), two = await paid(), three = await paid();
  // Version 1: requests close 120 minutes before the slot starts, effective from 3 hours before the start.
  const effectiveFrom = start - 3 * 3600_000;
  const v = (await h.request('/v1/policies/propose', w.officer.a, { key: key(), kind: 'refund', effectiveFrom: istLocal(effectiveFrom), reason: 'Pilot cut-off trial',
    parameters: { requestCutoffMinutesBeforeStart: '120', allowDuringSuspension: 'true' } })).json().policy;
  assert.equal((await h.request('/v1/policies/decide', w.admin.a, { policy: v.id, decision: 'approve' })).status, 200);
  const refund = (order: string) => h.request('/v1/refunds/request', w.cashier.a, { order, reason: 'Devotee cannot travel' });

  // 1 ms before the version starts: the pilot default (no window) applies and is recorded.
  h.freeze(effectiveFrom - 1);
  h.resetSessions();
  const cashier = await h.signIn(demoLogin, 'cashier@temple-a');
  const before = await h.request('/v1/refunds/request', cashier, { order: one.id, reason: 'Devotee cannot travel' });
  assert.equal(before.status, 201, before.text);
  assert.deepEqual([h.refundStore.refundsById.get(before.json().refund.id)!.policy!.version, h.refundStore.refundsById.get(before.json().refund.id)!.policy!.source], [0, 'pilot_default']);
  // At the start instant: version 1; the window is still open (closes 120 min before the slot start, i.e. 60 min later).
  h.freeze(effectiveFrom);
  const at = await h.request('/v1/refunds/request', cashier, { order: two.id, reason: 'Devotee cannot travel' });
  assert.equal(at.status, 201, at.text);
  assert.equal(h.refundStore.refundsById.get(at.json().refund.id)!.policy!.version, 1);
  // Exactly at the cut-off the window is closed; 1 ms before it is open (but this order is used above, so check the closed side).
  h.freeze(start - 120 * 60_000);
  const closed = await h.request('/v1/refunds/request', cashier, { order: three.id, reason: 'Devotee cannot travel' });
  assert.deepEqual([closed.status, closed.json().error], [409, 'refund_window_closed']);
  const denied = (await h.events()).find(e => e.action === 'refund.request' && e.reason === 'refund_window_closed')!;
  assert.deepEqual([denied.detail?.policyVersion, denied.detail?.policySource], [1, 'temple_version']);
  // The request made under v0 is approved after v1 started: it keeps v0 and is decided (an in-flight request is not re-judged).
  h.resetSessions();
  const approver = await checkTicketRefund(h, before.json().refund.id, 'syn-temple-a', { fresh: true });   // finance check, then the EO decides
  const decided = await h.request('/v1/refunds/decide', approver, { refund: before.json().refund.id, decision: 'approve' });
  assert.equal(decided.status, 200, decided.text);
  assert.equal(h.refundStore.refundsById.get(before.json().refund.id)!.policy!.version, 0);
  void refund;
});

test('refund policy: refunds paused during suspension when the approved version says so; a repeated request is still refused once open', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const o = await w.order('a', (await w.hold('a', 1)).id); await w.capture('a', o);
  const o2 = await w.order('a', (await w.hold('a', 1)).id); await w.capture('a', o2);
  const v = (await h.request('/v1/policies/propose', w.officer.a, { key: key(), kind: 'refund', effectiveFrom: istLocal(h.clock().getTime() + 60_000), reason: 'Pause refunds when suspended',
    parameters: { requestCutoffMinutesBeforeStart: '', allowDuringSuspension: '' } })).json().policy;
  assert.deepEqual(v.parameters, { requestCutoffMinutesBeforeStart: null, allowDuringSuspension: false });
  assert.equal((await h.request('/v1/policies/decide', w.admin.a, { policy: v.id, decision: 'approve' })).status, 200);
  h.advance(2 * 60_000);
  // Repeated requests while active: one refund, then refund_exists.
  const first = await h.request('/v1/refunds/request', w.cashier.a, { order: o.id, reason: 'Duplicate check' });
  assert.equal(first.status, 201, first.text);
  assert.equal((await h.request('/v1/refunds/request', w.cashier.a, { order: o.id, reason: 'Duplicate check' })).json().error, 'refund_exists');
  // Suspend ticketing at the temple: new requests and approvals under this version are paused.
  h.registryStore.temples.get('syn-temple-a')!.ticketing.state = 'suspended';
  assert.equal((await h.request('/v1/refunds/request', w.cashier.a, { order: o2.id, reason: 'While suspended' })).json().error, 'refunds_suspended_by_policy');
  h.registryStore.temples.get('syn-temple-a')!.ticketing.state = 'active';
  const approver = await checkTicketRefund(h, first.json().refund.id);   // finance check, then the EO decides
  h.registryStore.temples.get('syn-temple-a')!.ticketing.state = 'suspended';
  assert.equal((await h.request('/v1/refunds/decide', approver, { refund: first.json().refund.id, decision: 'approve' })).json().error, 'refunds_suspended_by_policy');
  h.registryStore.temples.get('syn-temple-a')!.ticketing.state = 'active';
  assert.equal((await h.request('/v1/refunds/decide', approver, { refund: first.json().refund.id, decision: 'approve' })).status, 200);
});

test('gate-exception policy: the pilot default refuses an exception outside the booked IST day at request and voids it at approval after midnight; an approved version changes expiry and the limit', async () => {
  const w = await bookingWorld({ capacity: 20, gate: true });
  const { h } = w;
  const slot = w.slotOf(w.slot.a);    // D 06:00–07:00 IST; clock frozen at D 04:00
  const D = slot.date;
  const midnight = Date.parse(localDay(new Date(Date.parse(D + 'T12:00:00+05:30') + 86400_000)) + 'T00:00:00+05:30');
  let k = 0;
  const ticket = async () => {
    const order = await w.order('a', (await w.hold('a', 1)).id);
    await w.capture('a', order);
    const receipt = [...h.bookingStore.receiptsById.values()].find(r => r.orderId === order.id)!;
    assert.equal((await h.stepUp(w.cashier.a, 'print:syn-counter-01')).status, 200);
    assert.equal((await h.request('/v1/ticketing/prints', w.cashier.a, { receipt: receipt.id, count: 1, requestKey: 'pol-' + (++k) + '-print', printer: 'syn-printer-01' })).status, 201);
    return [...h.printStore.ticketsById.values()].find(x => x.receiptId === receipt.id)!;
  };
  const t1 = await ticket(), t2 = await ticket(), t3 = await ticket();
  const fresh = async (at: number) => {
    h.freeze(at); h.resetSessions();
    const gate = await h.signIn(demoLogin, 'gate-verifier@temple-a');
    h.advance(61_000);
    const approver = await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
    return { gate, approver };
  };
  const ask = (gate: string, qr: string) => h.request('/v1/admission/exceptions', gate, { qr, reason: 'Devotee missed the slot' });
  // D 23:50: too late, booked day → allowed under the pilot default (30-minute expiry recorded with v0).
  let s = await fresh(midnight - 10 * 60_000);
  const lateSameDay = await ask(s.gate, t1.qr);
  assert.equal(lateSameDay.status, 201, lateSameDay.text);
  const e1 = lateSameDay.json().exception;
  assert.deepEqual([e1.policy.version, e1.policy.bookedDayOnly, Date.parse(e1.expiresAt) - Date.parse(e1.requestedAt)], [0, true, 30 * 60_000]);
  // Approved after midnight IST (still inside the 30 minutes): void, outside the booked day; nothing admitted.
  h.freeze(midnight + 5 * 60_000);
  const voided = await h.request('/v1/admission/exceptions/decide', s.approver, { exception: e1.id, decision: 'approve' });
  assert.deepEqual([voided.status, voided.json().error], [409, 'outside_booked_day']);
  assert.equal((h.printStore.ticketsById.get(t1.id) as { admittedAt?: string }).admittedAt, undefined);
  assert.equal([...h.admissionStore.exceptionsById.values()].find(x => x.id === e1.id)!.status, 'void');
  // D+1 00:30: a new request is refused at once.
  s = await fresh(midnight + 30 * 60_000);
  const nextDay = await ask(s.gate, t2.qr);
  assert.deepEqual([nextDay.status, nextDay.json().error], [409, 'outside_booked_day']);
  // The temple approves a version allowing any day with a 10-minute expiry; from its start the same request is accepted.
  h.resetSessions();
  const officer = await h.signIn(demoLogin, 'executive-officer@temple-a');
  const admin = await h.signIn(demoApprover, 'appointed-administrator@temple-a');
  const from = h.clock().getTime() + 60_000;
  const v = (await h.request('/v1/policies/propose', officer, { key: key(), kind: 'gate_exception', effectiveFrom: istLocal(from), reason: 'Late arrivals after festival night',
    parameters: { expiryMinutes: '10', bookedDayOnly: '' } })).json().policy;
  assert.equal((await h.request('/v1/policies/decide', admin, { policy: v.id, decision: 'approve' })).status, 200);
  s = await fresh(Math.ceil(from / 60_000) * 60_000 + 60_000);
  const allowed = await ask(s.gate, t2.qr);
  assert.equal(allowed.status, 201, allowed.text);
  assert.deepEqual([allowed.json().exception.policy.version, allowed.json().exception.policy.bookedDayOnly, Date.parse(allowed.json().exception.expiresAt) - Date.parse(allowed.json().exception.requestedAt)], [1, false, 10 * 60_000]);
  const ok = await h.request('/v1/admission/exceptions/decide', s.approver, { exception: allowed.json().exception.id, decision: 'approve' });
  assert.equal(ok.status, 200, ok.text);
  assert.ok((h.printStore.ticketsById.get(t2.id) as { admittedAt?: string }).admittedAt);
  // Expiry follows the version: 11 minutes later an undecided request has expired.
  const pending = (await ask(s.gate, t3.qr)).json().exception;
  h.advance(11 * 60_000);
  assert.equal((await h.request('/v1/admission/exceptions/decide', s.approver, { exception: pending.id, decision: 'approve' })).json().error, 'exception_expired');
});

test('production: pilot defaults and unsigned versions are never applied; with nothing signed off, requests fail closed', async () => {
  const store = memoryPolicies();
  const access = { activeActor: async () => { throw new Error('unused'); } } as never;
  const production = makePolicies(store, access, { production: true });
  const pilot = makePolicies(store, access, { production: false });
  assert.equal(await production.resolve('syn-temple-a', 'refund', new Date()), null);
  assert.deepEqual((await pilot.resolve('syn-temple-a', 'refund', new Date()))!.parameters, pilotDefaults.refund.parameters);
  // An approved but unsigned version: applied in the pilot, never in production.
  const { version } = await store.insert({ id: 'p1', key: 'k:1', institution: 'syn-temple-a', kind: 'refund', parameters: { requestCutoffMinutesBeforeStart: 60, allowDuringSuspension: true },
    requestedEffectiveFrom: '2026-01-01T00:00:00.000Z', reason: 'test', status: 'proposed', proposedBy: 'eo', proposedAt: '2026-01-01T00:00:00.000Z' });
  await store.decide(version.id, { status: 'approved', decidedBy: 'admin', decidedAt: '2026-01-01T00:00:00.000Z', effectiveFrom: '2026-01-01T00:00:00.000Z' });
  assert.equal((await pilot.resolve('syn-temple-a', 'refund', new Date()))!.applied.version, 1);
  assert.equal(await production.resolve('syn-temple-a', 'refund', new Date()), null);
});
