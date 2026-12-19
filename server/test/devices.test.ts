// Counter and printer administration (docs/modules/devices.md): registration, printer assignment and moves, disabling and
// re-enabling, cross-temple refusal, audit of every outcome, concurrency, and the print workflow on the local test adapter.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoLogin, demoSecondCounter, demoTicketingSupervisor } from '../dev/demo.ts';
import { bookingWorld } from './booking-world.ts';

async function world() {
  const w = await bookingWorld();
  const { h } = w;
  h.advance(61_000);
  const support = { a: await h.signIn(demoLogin, 'device-support@temple-a'), b: await h.signIn(demoLogin, 'device-support@temple-b') };
  const supervisor = { a: await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a'), b: await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-b') };
  const post = (url: string, session: string, body: object) => h.request(url, session, body);
  const audited = async (action: string) => (await h.events()).filter(e => e.action === action);
  const printerOf = (institution: string, id: string) => h.devices.printers.find(p => p.institution === institution && p.id === id);
  const counterOf = (institution: string, id: string) => h.devices.counters.find(c => c.institution === institution && c.id === id);
  return { w, h, support, supervisor, post, audited, printerOf, counterOf };
}

test('registration and assignment: device support registers, the ticketing supervisor assigns, moves, disables and re-enables; all audited', async () => {
  const { h, support, supervisor, post, audited, printerOf, counterOf } = await world();
  const counter = await post('/v1/devices/counters', support.a, { id: 'syn-counter-04', name: 'Counter 4 (east gate)' });
  assert.equal(counter.status, 201, counter.text);
  assert.equal((await post('/v1/devices/printers', support.a, { id: 'syn-printer-04', name: 'East test printer' })).status, 201);
  assert.equal(printerOf('syn-temple-a', 'syn-printer-04')!.counterId, undefined, 'registered printers start unassigned');
  const assign = await post('/v1/devices/printers/assign', supervisor.a, { printer: 'syn-printer-04', counter: 'syn-counter-04', reason: 'New east counter', version: 1 });
  assert.equal(assign.status, 200, assign.text);
  assert.equal(assign.json().drawerUrl, '/temple/devices');
  assert.equal(printerOf('syn-temple-a', 'syn-printer-04')!.counterId, 'syn-counter-04');
  assert.equal((await post('/v1/devices/printers/assign', supervisor.a, { printer: 'syn-printer-04', counter: 'syn-counter-03', reason: 'Counter 3 had none' })).status, 200);
  assert.equal(printerOf('syn-temple-a', 'syn-printer-04')!.counterId, 'syn-counter-03');
  const disable = await post('/v1/devices/status', supervisor.a, { kind: 'counter', id: 'syn-counter-04', status: 'disabled', reason: 'Counter closed for repairs' });
  assert.equal(disable.status, 200, disable.text);
  assert.deepEqual([counterOf('syn-temple-a', 'syn-counter-04')!.status, counterOf('syn-temple-a', 'syn-counter-04')!.disabledReason], ['disabled', 'Counter closed for repairs']);
  assert.equal((await post('/v1/devices/status', supervisor.a, { kind: 'counter', id: 'syn-counter-04', status: 'active', reason: 'Repairs done' })).status, 200);
  assert.equal(counterOf('syn-temple-a', 'syn-counter-04')!.disabledReason, undefined);
  const overview = (await h.request('/v1/devices', supervisor.a)).json();
  const c3 = overview.counters.find((c: { id: string }) => c.id === 'syn-counter-03');
  assert.deepEqual(c3.printers.map((p: { id: string }) => p.id), ['syn-printer-04']);
  assert.ok(overview.counters.find((c: { id: string }) => c.id === 'syn-counter-01').staff.some((s: { role: string }) => s.role === 'cashier'), 'stationed cashiers are shown');
  // Evidence: who, what, the reason and the move's origin.
  assert.deepEqual((await audited('ticketing.device.counter.register')).map(e => [e.outcome, e.record, e.institution]), [['allowed', 'syn-counter-04', 'syn-temple-a']]);
  assert.deepEqual((await audited('ticketing.device.printer.assign')).map(e => [e.detail?.from, e.detail?.counter, e.detail?.reason]),
    [['unassigned', 'syn-counter-04', 'New east counter'], ['syn-counter-04', 'syn-counter-03', 'Counter 3 had none']]);
  assert.deepEqual((await audited('ticketing.device.status')).map(e => [e.outcome, e.detail?.status, e.detail?.reason]),
    [['allowed', 'disabled', 'Counter closed for repairs'], ['allowed', 'active', 'Repairs done']]);
});

test('refusals: wrong role, invalid input, duplicates, disabled devices, missing reason, stale version — refused and audited, nothing changes', async () => {
  const { w, support, supervisor, post, audited, printerOf } = await world();
  const before = JSON.stringify(printerOf('syn-temple-a', 'syn-printer-01'));
  const cases: [string, string, object, number, string][] = [
    ['/v1/devices/counters', w.cashier.a, { id: 'syn-counter-09', name: 'Cashier counter' }, 403, 'permission_denied'],
    ['/v1/devices/printers/assign', support.a, { printer: 'syn-printer-01', counter: 'syn-counter-03', reason: 'Support tries' }, 403, 'permission_denied'],
    ['/v1/devices/counters', support.a, { id: 'Bad ID!', name: 'Bad' }, 400, 'invalid_id'],
    ['/v1/devices/counters', support.a, { id: 'syn-counter-01', name: 'Again' }, 409, 'device_exists'],
    ['/v1/devices/printers', support.a, { id: 'syn-printer-77', name: 'Thermal', adapter: 'escpos-usb' }, 400, 'adapter_not_supported'],
    ['/v1/devices/printers/assign', supervisor.a, { printer: 'syn-printer-01', counter: 'syn-counter-03' }, 400, 'reason_required'],
    ['/v1/devices/printers/assign', supervisor.a, { printer: 'syn-printer-01', counter: 'syn-counter-01', reason: 'Same counter' }, 409, 'already_assigned'],
    ['/v1/devices/printers/assign', supervisor.a, { printer: 'syn-printer-01', counter: 'syn-counter-03', reason: 'Old version', version: 7 }, 409, 'stale_version'],
    ['/v1/devices/status', supervisor.a, { kind: 'printer', id: 'syn-printer-01', status: 'active', reason: 'Already active' }, 409, 'no_change'],
    ['/v1/devices/status', supervisor.a, { kind: 'printer', id: 'syn-printer-01', status: 'disabled' }, 400, 'reason_required'],
  ];
  for (const [url, session, body, status, error] of cases) {
    const r = await post(url, session, body);
    assert.deepEqual([r.status, r.json().error], [status, error], url + ' ' + JSON.stringify(body));
  }
  assert.equal(JSON.stringify(printerOf('syn-temple-a', 'syn-printer-01')), before, 'nothing changed');
  // Disabled devices cannot take part in an assignment.
  await post('/v1/devices/status', supervisor.a, { kind: 'counter', id: 'syn-counter-03', status: 'disabled', reason: 'Closed today' });
  assert.equal((await post('/v1/devices/printers/assign', supervisor.a, { printer: 'syn-printer-01', counter: 'syn-counter-03', reason: 'Move it now' })).json().error, 'counter_disabled');
  await post('/v1/devices/status', supervisor.a, { kind: 'printer', id: 'syn-printer-02', status: 'disabled', reason: 'Paper jam' });
  assert.equal((await post('/v1/devices/printers/assign', supervisor.a, { printer: 'syn-printer-02', counter: 'syn-counter-01', reason: 'Move it now' })).json().error, 'printer_disabled');
  const denied = (await w.h.events()).filter(e => e.action.startsWith('ticketing.device.') && e.outcome === 'denied');
  assert.equal(denied.length, cases.length + 2, 'every refusal is evidenced');
  assert.ok(denied.every(e => e.institution === 'syn-temple-a'));
  assert.ok((await audited('ticketing.device.printer.register')).some(e => e.reason === 'adapter_not_supported' && e.detail?.adapter === 'escpos-usb'));
});

test('cross-temple: temple A staff cannot see or change temple B devices; a B-only device answers like a missing one; B is untouched', async () => {
  const { h, support, supervisor, post, printerOf } = await world();
  assert.equal((await post('/v1/devices/printers', support.b, { id: 'syn-printer-bonly', name: 'B only' })).status, 201);
  assert.equal((await post('/v1/devices/counters', support.b, { id: 'syn-counter-bonly', name: 'B only counter' })).status, 201);
  const foreign = await post('/v1/devices/printers/assign', supervisor.a, { printer: 'syn-printer-bonly', counter: 'syn-counter-01', reason: 'Cross temple' });
  const missing = await post('/v1/devices/printers/assign', supervisor.a, { printer: 'syn-printer-nope', counter: 'syn-counter-01', reason: 'Cross temple' });
  assert.deepEqual([foreign.status, foreign.text], [missing.status, missing.text]);
  assert.equal(foreign.status, 404);
  const status = await post('/v1/devices/status', supervisor.a, { kind: 'counter', id: 'syn-counter-bonly', status: 'disabled', reason: 'Cross temple' });
  assert.equal(status.status, 404);
  // Same IDs exist in both temples: acting in A never touches B's record of that ID.
  await post('/v1/devices/status', supervisor.a, { kind: 'printer', id: 'syn-printer-01', status: 'disabled', reason: 'A only change' });
  assert.deepEqual([printerOf('syn-temple-a', 'syn-printer-01')!.status, printerOf('syn-temple-b', 'syn-printer-01')!.status], ['disabled', 'active']);
  assert.equal(printerOf('syn-temple-b', 'syn-printer-bonly')!.counterId, undefined);
  const overviewA = (await h.request('/v1/devices', supervisor.a)).text;
  assert.ok(!overviewA.includes('bonly') && !overviewA.includes('syn-temple-b'));
  const denials = (await h.events()).filter(e => e.action.startsWith('ticketing.device.') && e.outcome === 'denied');
  assert.deepEqual(denials.map(e => [e.institution, e.reason]), [['syn-temple-a', 'not_found'], ['syn-temple-a', 'not_found'], ['syn-temple-a', 'not_found']]);
  assert.ok(denials.every(e => !JSON.stringify(e).includes('syn-temple-b')));
});

test('concurrency: two supervisors moving the same printer from the same version — one wins; duplicate registrations — one wins', async () => {
  const { support, supervisor, post, audited, printerOf } = await world();
  const moves = await Promise.all([
    post('/v1/devices/printers/assign', supervisor.a, { printer: 'syn-printer-01', counter: 'syn-counter-02', reason: 'First move', version: 0 }),
    post('/v1/devices/printers/assign', supervisor.a, { printer: 'syn-printer-01', counter: 'syn-counter-03', reason: 'Second move', version: 0 }),
  ]);
  assert.deepEqual(moves.map(r => r.status).sort(), [200, 409]);
  assert.equal(moves.find(r => r.status === 409)!.json().error, 'stale_version');
  assert.equal(printerOf('syn-temple-a', 'syn-printer-01')!.version, 1);
  assert.equal((await audited('ticketing.device.printer.assign')).filter(e => e.outcome === 'allowed').length, 1);
  const regs = await Promise.all(Array.from({ length: 5 }, () => post('/v1/devices/counters', support.a, { id: 'syn-counter-race', name: 'Race counter' })));
  assert.deepEqual(regs.map(r => r.status).sort(), [201, 409, 409, 409, 409]);
});

test('print workflow on the local test adapter follows administration: new printer prints; disabled or moved printers and disabled counters refuse', async () => {
  const { w, h, support, supervisor, post } = await world();
  await w.capture('a', await w.order('a', (await w.hold('a', 4)).id));
  const [receipt] = w.receipts('a');
  let n = 0;
  const print = (session: string, printer: string) => h.request('/v1/ticketing/prints', session, { receipt: receipt.id, count: 1, requestKey: 'device-print-' + String(++n).padStart(4, '0'), printer });
  assert.equal((await h.stepUp(w.cashier.a, 'print:syn-counter-01')).status, 200);
  // Register and assign a new test printer to the cashier's counter, then print on it.
  await post('/v1/devices/printers', support.a, { id: 'syn-printer-09', name: 'Counter 1 spare test printer' });
  await post('/v1/devices/printers/assign', supervisor.a, { printer: 'syn-printer-09', counter: 'syn-counter-01', reason: 'Spare for counter 1' });
  const first = await print(w.cashier.a, 'syn-printer-09');
  assert.equal(first.status, 201, first.text);
  assert.deepEqual([first.json().job.printerId, first.json().job.status], ['syn-printer-09', 'printed']);
  // Disable it: refused; the counter's other printer still works.
  await post('/v1/devices/status', supervisor.a, { kind: 'printer', id: 'syn-printer-09', status: 'disabled', reason: 'Spare returned' });
  assert.equal((await print(w.cashier.a, 'syn-printer-09')).json().error, 'printer_not_assigned');
  assert.equal((await print(w.cashier.a, 'syn-printer-01')).status, 201);
  // Move counter 2's printer to counter 1: the counter-2 cashier can no longer print on it; the counter-1 cashier can.
  const second = await h.signIn(demoSecondCounter, 'cashier@temple-a@counter-02');
  assert.equal((await h.stepUp(second, 'print:syn-counter-02')).status, 200);
  await post('/v1/devices/printers/assign', supervisor.a, { printer: 'syn-printer-02', counter: 'syn-counter-01', reason: 'Counter 2 closing early' });
  assert.equal((await print(second, 'syn-printer-02')).json().error, 'printer_not_assigned');
  assert.equal((await print(w.cashier.a, 'syn-printer-02')).status, 201);
  // Disable the counter: nothing prints there; re-enable: printing resumes (face check still fresh within 2 minutes).
  await post('/v1/devices/status', supervisor.a, { kind: 'counter', id: 'syn-counter-01', status: 'disabled', reason: 'Cash audit at counter' });
  assert.equal((await print(w.cashier.a, 'syn-printer-01')).json().error, 'counter_not_assigned');
  const drawer = (await h.request('/temple?area=ticket&view=hold&hold=' + [...h.bookingStore.orders.values()].find(o => o.receiptId === receipt.id)!.holdId, w.cashier.a)).text;
  assert.ok(!drawer.includes('syn-printer-01'), 'no printer offered at a disabled counter');
  assert.match(drawer, /data-print-blocked="counter-disabled">Counter 1 is disabled\./, 'the cashier is told the counter itself is disabled');
  assert.doesNotMatch(drawer, /No active printer is assigned/);
  // An active counter with no printer keeps its own message (counter 3 has none).
  const third = await h.signIn(demoSecondCounter, 'cashier@temple-a@counter-03');
  const holdUrl = '/temple?area=ticket&view=hold&hold=' + [...h.bookingStore.orders.values()].find(o => o.receiptId === receipt.id)!.holdId;
  const noPrinter = (await h.request(holdUrl, third)).text;
  assert.match(noPrinter, /data-print-blocked="printer">No active printer is assigned to Counter 3\./);
  assert.doesNotMatch(noPrinter, /is disabled/);
  await post('/v1/devices/status', supervisor.a, { kind: 'counter', id: 'syn-counter-01', status: 'active', reason: 'Audit complete' });
  assert.equal((await print(w.cashier.a, 'syn-printer-01')).status, 201);
  const printDenials = (await h.events()).filter(e => e.action === 'ticketing.ticket.print' && e.outcome === 'denied').map(e => e.reason);
  assert.deepEqual(printDenials, ['printer_not_assigned', 'printer_not_assigned', 'counter_not_assigned']);
  assert.equal(h.printStore.ticketsById.size, 4, 'four originals, the paid quantity');
});

test('drawer: device support and the supervisor see the counters drawer; a cashier does not', async () => {
  // The ticketing supervisor registers devices too (the retired device support role, roles-simplify RS-1).
  const { w, h, support, supervisor } = await world();
  const page = (await h.request('/temple/devices?classic=1', supervisor.a)).text;
  assert.match(page, /data-devices data-can-register="true" data-can-manage="true"/);
  assert.match(page, /data-counter="syn-counter-01" data-counter-status="active"/);
  assert.match(page, /data-form="printer-assign"/);
  assert.match(page, /data-no-printer/, 'counter 3 has no printer');
  assert.match(page, /data-print-setup.*Printing is blocked.*Registers devices · E-ticket administrator.*Assigns printers · E-ticket administrator/);
  const reg = (await h.request('/temple/devices?classic=1', support.a)).text;
  assert.match(reg, /data-can-register="true" data-can-manage="false"/);
  assert.match(reg, /data-form="counter-register"/);
  assert.doesNotMatch(reg, /data-form="printer-assign"/);
  assert.equal((await h.request('/temple/devices?classic=1', w.cashier.a)).status, 404);
  assert.equal((await h.request('/v1/devices', w.cashier.a)).status, 403);
});

test('devices page: Counters and Printers tabs, a Register disclosure in each, one collapsed row per device', async () => {
  const { h, supervisor } = await world();
  const page = (await h.request('/temple/devices?classic=1', supervisor.a)).text;  // PR-1: the old list stays behind ?classic=1
  assert.match(page, /<section class="section device-tab" id="counters"[^>]*><div class="section-head"><h2>Counters \(3\)<\/h2>/);
  assert.match(page, /<section class="section device-tab" id="printers"[^>]*><div class="section-head"><h2>Printers \(\d+\)<\/h2>/);
  assert.match(page, /<details class="device-new"[^>]*><summary>\+ Register a counter<\/summary><form data-drawer-form data-form="counter-register"/);
  // Counter 3 has no printer: the guide card leads with Register printer, and the emptied disclosure in the Printers tab is dropped.
  assert.match(page, /<div class="path-act"><form data-drawer-form data-form="printer-register"/);
  assert.doesNotMatch(page, /<summary>\+ Register a printer<\/summary><\/details>/);
  // Each counter is a closed row with its name, state and printer; counter 3 has no printer and is flagged.
  assert.match(page, /<details class="device-item" data-device-item data-attention="false" id="station-syn-counter-01" data-counter="syn-counter-01" data-counter-status="active"><summary>/);
  assert.match(page, /<details class="device-item" data-device-item data-attention="true" id="station-syn-counter-03"[^>]*><summary>[^]*?No active printer/);
  // Printer forms live once, in the Printers tab; a counter only lists its printers and links there.
  const counters = page.slice(page.indexOf('id="counters"'), page.indexOf('id="printers"'));
  assert.doesNotMatch(counters, /data-form="printer-assign"/);
  assert.match(counters, /href="#printers"/);
  assert.match(page.slice(page.indexOf('id="printers"')), /data-form="printer-assign"/);
  // Shown in place under the guide card, not folded under "More details"; the row script is loaded.
  assert.doesNotMatch(page, /All counters, printers, gate devices and registration/);
  assert.match(page, /<div class="guide-rest"><div data-devices /);
  assert.match(page, /src="\/staff\/devices.js"/);
  assert.equal((await h.request('/staff/devices.js', supervisor.a)).status, 200);
});

test('counter ticket assignments are scoped, versioned and checked again before payment', async () => {
  const w = await bookingWorld({ gate: true });
  const { h, cashier, item, slot } = w;
  h.advance(61000);
  const supervisor = await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
  const editor = '/temple/counter/tickets?counter=syn-counter-01';
  const assignments = async () => (await h.request(editor, supervisor)).text;
  assert.equal((await h.request(editor,cashier.a)).status,404);
  assert.match((await h.request('/temple/counter',supervisor)).text,/href="\/temple\/counter\/tickets">Assign tickets/);
  const initial = await assignments();
  assert.equal(initial.match(/href="\/temple\/counter\/tickets\?counter=syn-counter-01"/g)?.length,1,
    'the station appears only once even if two demo rosters include the same temple');
  assert.match(initial,/data-form="counter-offerings"/);
  assert.match(initial,/name="offerings\[\]"/);
  assert.doesNotMatch(initial,/name="offerings\[\]" value="[^"]+" checked/);
  assert.match(initial,/Pause sales/);
  const url = '/v1/devices/counters/offerings';
  const data = { mode: 'selected', counter: 'syn-counter-01', version: 0, reason: 'Darshan counter test', offerings: [] as string[] };
  const page = async () => (await h.request('/temple/counter', cashier.a)).text;
  assert.match(await page(), /data-selling/);
  assert.doesNotMatch(await page(),/data-quick-open|Quick Print/);
  assert.match(await page(), /data-form="hold-create"/);
  const hold = await w.hold('a');
  assert.equal((await h.request(url, cashier.a, data)).status, 403);
  assert.equal((await h.request(url, supervisor, { ...data, offerings: [item.b] })).status, 400);
  const pause = await h.request(url, supervisor, data);
  assert.equal(pause.status, 200, pause.text);
  assert.doesNotMatch(await page(), /data-form="hold-create"/);
  assert.equal((await h.request(url, supervisor, data)).status, 409);
  assert.equal((await h.request('/v1/ticketing/holds', cashier.a, { slot:slot.a, quantity:1, requestKey:'qp-test-hold' })).json().error, 'counter_ticket_unavailable');
  assert.equal((await h.request('/v1/ticketing/orders', cashier.a, { hold:hold.id, tender:'upi' })).json().error, 'counter_ticket_unavailable');
  assert.match((await h.request('/temple/counter', cashier.b)).text, /data-form="hold-create"/);
  const save = await h.request(url, supervisor, { ...data, version:1, offerings:[item.a] });
  assert.equal(save.status,200);
  assert.equal(save.json().drawerUrl,editor);
  const checks = [...(await assignments()).matchAll(/name="offerings\[\]" value="([^"]+)" checked/g)];
  assert.deepEqual(checks.map(m=>m[1]),[item.a]);
  assert.match(await page(), /data-form="hold-create"/);
  await w.order('a',hold.id);
  assert.equal((await h.request(url, supervisor, { ...data, version:2, mode:'all' })).status, 200);
  assert.ok((await h.events()).some(e => e.action === 'ticketing.device.counter.offerings' && e.outcome === 'allowed'));
});
