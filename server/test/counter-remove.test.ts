// CR-1 (Shashi 2026-12-19): the E-ticket administrator pauses or removes a counter. Pause is refused while a sale started there waits for
// payment; Remove is also refused until the cash is handed over and nobody works there. A removed counter leaves the lists for good.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoLogin, demoTicketingSupervisor } from '../dev/demo.ts';
import { counterInUse } from '../src/counter-in-use.ts';
import type { Hold } from '../src/slots.ts';
import { bookingWorld } from './booking-world.ts';

test('CR-1: pause and remove are refused while a sale waits; remove takes the worker off; a removed counter is gone for good', async () => {
  const w = await bookingWorld();
  const { h } = w;
  h.advance(61_000);
  const sup = await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
  const support = await h.signIn(demoLogin, 'device-support@temple-a');
  const counter = (id: string) => h.devices.counters.find(c => c.institution === 'syn-temple-a' && c.id === id)!;
  const overview = async () => (await h.request('/v1/devices', sup)).json();
  // The cashier at counter 1 starts a sale and has not taken the money yet.
  const station = (await overview()).counters.find((c: { staff: { role: string }[] }) => c.staff.some(s => s.role === 'cashier'));
  assert.ok(station, 'a counter with a cashier');
  const hold = await w.hold('a');
  const seen = (await overview()).counters.find((c: { id: string }) => c.id === station.id);
  assert.equal(seen.now.waiting.count, 1); assert.equal(seen.now.waiting.totalMinor, hold.totalMinor);
  const pause = await h.request('/v1/devices/status', sup, { kind: 'counter', id: station.id, status: 'disabled', reason: 'Renovation work', version: station.version });
  assert.equal(pause.status, 409); assert.equal(pause.json().error, 'sale_waiting');
  assert.equal(counter(station.id).status, 'active');
  const early = await h.request('/v1/devices/counters/remove', sup, { counter: station.id, reason: 'Not used any more', version: station.version });
  assert.equal(early.status, 409); assert.equal(early.json().error, 'sale_waiting');
  // Once the sale has expired, pausing is allowed (and undone), as before.
  h.advance(60 * 60_000);
  assert.equal((await h.request('/v1/devices/status', sup, { kind: 'counter', id: station.id, status: 'disabled', reason: 'Renovation work', version: station.version })).status, 200);
  assert.equal((await h.request('/v1/devices/status', sup, { kind: 'counter', id: station.id, status: 'active', reason: 'Renovation done', version: station.version + 1 })).status, 200);
  // CR-1b (Shashi 2026-12-19): with no sale waiting and no cash outstanding, Remove takes the cashier off the counter; they keep their role.
  const cashierPerson = seen.staff.find((s: { role: string }) => s.role === 'cashier').personId;
  const freed = await h.request('/v1/devices/counters/remove', sup, { counter: station.id, reason: 'Not used any more', version: station.version + 2, returnTo: 'counters' });
  assert.equal(freed.status, 200, freed.text);
  assert.ok(counter(station.id).removedAt);
  const account = [...h.accounts.values()].find((a: { personId: string }) => a.personId === cashierPerson) as { assignments: { role: string; station?: string; revoked?: boolean; institution: string }[] };
  const live = account.assignments.filter(x => !x.revoked && x.institution === 'syn-temple-a' && x.role === 'cashier');
  assert.ok(live.some(x => !x.station), 'still a cashier, on no counter');
  assert.ok(!live.some(x => x.station === station.id), 'no longer at the removed counter');
  // The worker was signed out so the change takes effect at once (the demo cashier is also the device-support person here).
  h.advance(61_000); h.resetSessions();
  const support2 = await h.signIn(demoLogin, 'device-support@temple-a');
  const cashierAgain = await h.signIn(demoLogin, live.find(x => !x.station) ? (live.find(x => !x.station) as unknown as { id: string }).id : 'cashier@temple-a');
  // An empty counter: a reason is needed, then it is removed and leaves the lists.
  assert.equal((await h.request('/v1/devices/counters', support2, { id: 'syn-counter-09', name: 'Counter 9' })).status, 201);
  assert.equal((await h.request('/v1/devices/counters/remove', sup, { counter: 'syn-counter-09', reason: 'no' })).json().error, 'reason_required');
  const cashier = await h.request('/v1/devices/counters/remove', cashierAgain, { counter: 'syn-counter-09', reason: 'Not used any more' });
  assert.equal(cashier.status, 403);
  const removed = await h.request('/v1/devices/counters/remove', sup, { counter: 'syn-counter-09', reason: 'Opened by mistake', version: 1, returnTo: 'counters' });
  assert.equal(removed.status, 200, removed.text); assert.equal(removed.json().drawerUrl, '/temple/counters');
  assert.equal(counter('syn-counter-09').status, 'disabled'); assert.ok(counter('syn-counter-09').removedAt);
  const after = await overview();
  assert.ok(!after.counters.some((c: { id: string }) => c.id === 'syn-counter-09')); assert.equal(after.removedCount, 2);
  // It cannot come back: not re-enabled, not given tickets, its ID not registered again, and removing twice is refused.
  assert.equal((await h.request('/v1/devices/status', sup, { kind: 'counter', id: 'syn-counter-09', status: 'active', reason: 'Bring it back' })).json().error, 'counter_removed');
  assert.equal((await h.request('/v1/devices/counters/offerings', sup, { counter: 'syn-counter-09', mode: 'all', reason: 'Sell all here', version: 2 })).json().error, 'counter_removed');
  assert.equal((await h.request('/v1/devices/counters', support2, { id: 'syn-counter-09', name: 'Counter 9 again' })).json().error, 'device_exists');
  assert.equal((await h.request('/v1/devices/counters/remove', sup, { counter: 'syn-counter-09', reason: 'Opened by mistake' })).json().error, 'counter_removed');
  // Every outcome is evidenced.
  const events = (await h.events()).filter(e => e.action === 'ticketing.device.counter.remove');
  assert.deepEqual(events.map(e => e.outcome), ['denied', 'allowed', 'denied', 'denied', 'allowed', 'denied']);
});

test('CR-1: a counter whose cash is not handed over cannot be removed (counterInUse)', async () => {
  const at = new Date('2026-12-19T10:00:00Z');
  const hold = (over: Partial<Hold>) => ({ status: 'active', createdBy: 'p1', createdAt: '2026-12-19T09:55:00Z', expiresAt: '2026-12-19T10:05:00Z', totalMinor: 20000, ...over }) as Hold;
  const inUse = counterInUse({
    holds: async () => [hold({}), hold({ createdBy: 'p2' }), hold({ status: 'converted' }), hold({ expiresAt: '2026-12-19T09:59:00Z' })],
    staffAt: async () => [{ personId: 'p1', role: 'cashier', station: 'c1' }, { personId: 'p2', role: 'cashier', station: 'c2' }],
    tills: async (_i, counter) => counter === 'c1' ? [{ status: 'closing', businessDay: '2026-12-19', number: 'T-1' }] : [],
  });
  assert.deepEqual(await inUse('t', 'c1', at), { waiting: { count: 1, totalMinor: 20000, since: '2026-12-19T09:55:00Z' }, till: { status: 'closing', businessDay: '2026-12-19', number: 'T-1' } });
  assert.deepEqual(await inUse('t', 'c3', at), { waiting: { count: 0, totalMinor: 0 } });
});
