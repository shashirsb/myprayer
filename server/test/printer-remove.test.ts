// PR-1 (Shashi 2026-12-19): the E-ticket administrator removes a printer for good, with a reason, from the Printers tab of Counters.
// Refused while tickets wait to print on it; a printer at a counter is taken off it. The Printers and Gate phones tabs replace the Devices page.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoLogin, demoTicketingSupervisor } from '../dev/demo.ts';
import { bookingWorld } from './booking-world.ts';

test('PR-1: remove printer, refused while tickets wait to print; Printers and Gate phones tabs', async () => {
  const w = await bookingWorld({ gate: true });
  const { h } = w;
  h.advance(61_000);
  const sup = await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
  const support = await h.signIn(demoLogin, 'device-support@temple-a');
  const printer = (id: string) => h.devices.printers.find(p => p.institution === 'syn-temple-a' && p.id === id)!;
  assert.equal((await h.request('/v1/devices/printers', support, { id: 'pr-test-01', name: 'Spare printer' })).status, 201);
  assert.equal((await h.request('/v1/devices/printers/assign', sup, { printer: 'pr-test-01', counter: 'syn-counter-01', reason: 'Spare for counter 1', version: 1 })).status, 200);

  // The tab lists it with its counter; its panel offers Remove and warns the counter loses its printer.
  const tab = (await h.request('/temple/counters?tab=printers&printer=pr-test-01', sup)).text;
  assert.match(tab, /data-printer="pr-test-01"[^>]*data-printer-counter="syn-counter-01"/);
  assert.match(tab, /data-printer-panel="pr-test-01"/);
  assert.match(tab, /data-printer-remove/);
  assert.match(tab, /data-printer-leaves/);

  // Tickets waiting to print: refused, and the button is greyed.
  await h.printAgentStore.enqueue({ id: 'job-pr-1', jobId: 'job-pr', attempt: 1, institution: 'syn-temple-a', printerId: 'pr-test-01', payload: '', bytes: 0, tickets: 1, status: 'queued', createdAt: h.clock().toISOString() } as never);
  const busy = await h.request('/v1/devices/printers/remove', sup, { printer: 'pr-test-01', reason: 'Not needed any more', version: 2, returnTo: 'printers' });
  assert.equal(busy.status, 409); assert.equal(busy.json().error, 'print_jobs_waiting');
  assert.match((await h.request('/temple/counters?tab=printers&printer=pr-test-01', sup)).text, /1 ticket is waiting to print/);
  h.printAgentStore.jobs.get('job-pr-1')!.status = 'printed';

  // A reason is needed; device support cannot remove; then it is removed and taken off the counter.
  assert.equal((await h.request('/v1/devices/printers/remove', sup, { printer: 'pr-test-01', reason: 'no' })).json().error, 'reason_required');
  assert.equal((await h.request('/v1/devices/printers/remove', support, { printer: 'pr-test-01', reason: 'Not needed any more' })).status, 403);
  const removed = await h.request('/v1/devices/printers/remove', sup, { printer: 'pr-test-01', reason: 'Not needed any more', version: 2, returnTo: 'printers' });
  assert.equal(removed.status, 200, removed.text); assert.equal(removed.json().drawerUrl, '/temple/counters?tab=printers');
  assert.ok(printer('pr-test-01').removedAt); assert.equal(printer('pr-test-01').counterId, undefined); assert.equal(printer('pr-test-01').status, 'disabled');
  const ov = (await h.request('/v1/devices', sup)).json();
  assert.ok(![...ov.unassigned, ...ov.counters.flatMap((c: { printers: unknown[] }) => c.printers)].some((p: { id: string }) => p.id === 'pr-test-01'));
  assert.equal(ov.removedPrinters, 1);
  // Gone for good: not re-enabled, not moved, not registered again, not removed twice.
  assert.equal((await h.request('/v1/devices/status', sup, { kind: 'printer', id: 'pr-test-01', status: 'active', reason: 'Bring it back' })).json().error, 'printer_removed');
  assert.equal((await h.request('/v1/devices/printers/assign', sup, { printer: 'pr-test-01', counter: 'syn-counter-02', reason: 'Move it back' })).json().error, 'printer_removed');
  assert.equal((await h.request('/v1/devices/printers', support, { id: 'pr-test-01', name: 'Spare again' })).json().error, 'device_exists');
  assert.equal((await h.request('/v1/devices/printers/remove', sup, { printer: 'pr-test-01', reason: 'Not needed any more' })).json().error, 'printer_removed');
  const events = (await h.events()).filter(e => e.action === 'ticketing.device.printer.remove');
  assert.deepEqual(events.map(e => e.outcome), ['denied', 'denied', 'denied', 'allowed', 'denied']);

  // Gate phones tab and the old address.
  const gates = (await h.request('/temple/counters?tab=gates&add=1', sup)).text;
  assert.match(gates, /data-gate-add-panel/); assert.match(gates, /data-gate-code-form/); assert.match(gates, /src="\/staff\/gate.js"/);
  const old = await h.raw('/temple/devices', sup);
  assert.equal(old.status, 302); assert.equal(old.headers.location, '/temple/counters?tab=printers');
  assert.equal((await h.request('/temple/counters?tab=printers', w.cashier.a)).status, 404);
});
