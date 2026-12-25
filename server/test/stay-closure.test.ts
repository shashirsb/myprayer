// Red Team Phase 5 round 2: emergency closure of a guest house. Asked, decided by the EO, then every affected stay is a case a person resolves; nothing is cancelled by itself. Synthetic data.
import assert from 'node:assert/strict';
import test from 'node:test';
import { hospitalityWorld } from './hospitality-world.ts';

let n = 0;
const rk = () => 'cl-' + (++n) + '-' + Date.now();

test('closure: ask, EO decides, affected stays listed, new sales refused, resolve by reassign / cancel / interrupt, notify, reopen', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const { h } = w;
  const r = await w.rooms('a', 3);
  // A second guest house with a room of the same price to move guests to.
  const other = (await w.ok(h.request('/v1/accommodation/facilities', w.officer.a, { name: 'Synthetic Annexe', location: 'South street' }))).facility;
  const alt = (await w.ok(h.request('/v1/accommodation/room-types', w.officer.a, { facility: other.id, name: 'Annexe double', units: 2, maxGuests: 3, charge: 'paid' }))).roomType;
  const rate = (await w.ok(w.proposeRate('a', 'accommodation', alt.id, '500'))).rate;
  await w.ok(w.approveRate('a', rate.id), 200);
  const id = (res: { json: () => Record<string, unknown> }) => ((res.json().booking ?? res.json()) as { id: string }).id;
  const from = w.day(3), to = w.day(6);
  const future = id(await w.book('a', r.paid.id, { checkIn: w.day(3), checkOut: w.day(5) }));
  const second = id(await w.book('a', r.paid.id, { checkIn: w.day(4), checkOut: w.day(5) }));
  const outside = id(await w.book('a', r.paid.id, { checkIn: w.day(8), checkOut: w.day(9) }));
  const inHouse = id(await w.book('a', r.paid.id, { checkIn: w.today, checkOut: w.day(4) }));
  const hasOnline = await w.book('a', r.paid.id, { checkIn: w.day(4), checkOut: w.day(5), payment: { mode: 'online' } });
  const hold = hasOnline.status === 201 ? id(hasOnline) : null;
  // Ask: the supervisor asks, cannot decide; the EO decides. Nothing is cancelled by the proposal or the decision.
  const ask = await h.request('/v1/accommodation/governance/propose', w.supervisor, { kind: 'closure', facility: r.facility.id, from, to, reason: 'Water tank collapse; building unsafe', requestKey: rk() });
  assert.equal(ask.status, 201, ask.text);
  const cid = ask.json().change.id;
  assert.equal((await h.request('/v1/accommodation/governance/decide', w.supervisor, { change: cid, decision: 'approve', reason: 'Own ask' })).status, 403);
  // Before approval sales still work.
  assert.equal((await w.book('a', r.paid.id, { checkIn: w.day(9), checkOut: w.day(10) })).status, 201);
  const dec = await h.request('/v1/accommodation/governance/decide', w.officer.a, { change: cid, decision: 'approve', reason: 'Safety first' });
  assert.equal(dec.status, 200, dec.text);
  assert.equal(dec.json().final, true, 'the EO decides a closure; the DC reads it in the trail');
  // New sales into the closed days are refused; other days still open; the alternative guest house is unaffected.
  assert.equal((await w.book('a', r.paid.id, { checkIn: w.day(4), checkOut: w.day(5) })).json().error, 'closed_for_dates');
  assert.equal((await w.book('a', r.paid.id, { checkIn: w.day(6), checkOut: w.day(7) })).status, 201);
  assert.equal((await w.book('a', alt.id, { checkIn: w.day(4), checkOut: w.day(5) })).status, 201);
  // The cases: every stay touching the closed days, nothing cancelled.
  const view = (await h.request('/v1/accommodation/closures/view', w.officer.a, { change: cid })).json();
  const ids = view.cases.map((c: { id: string }) => c.id);
  for (const x of [future, second, inHouse, ...(hold ? [hold] : [])]) assert.ok(ids.includes(x), 'affected: ' + x);
  assert.ok(!ids.includes(outside), 'a stay outside the closed days is not affected');
  assert.equal((await h.hospitalityStore.get('bookings', future))!.status, 'confirmed');
  const futureCase = view.cases.find((c: { id: string }) => c.id === future);
  assert.ok(futureCase.alternatives.some((a: { id: string; sameTotal: boolean }) => a.id === alt.id && a.sameTotal), 'the annexe room is offered at the same total');
  // Front desk cannot resolve (temple decision); the EO can.
  assert.equal((await h.request('/v1/accommodation/closures/resolve', w.desk.a, { change: cid, booking: future, action: 'cancel', reason: 'No' })).status, 403);
  // Notify the guests still affected (simulated), once each.
  const note = (await h.request('/v1/accommodation/closures/notify', w.officer.a, { change: cid })).json();
  assert.ok(note.notified >= 3);
  assert.equal((await h.request('/v1/accommodation/closures/notify', w.officer.a, { change: cid })).json().notified, 0, 'nobody is told twice');
  const events = JSON.stringify(await h.events());
  assert.ok(events.includes('sms-simulated') && !events.includes('9000012345'), 'the notice is recorded without the phone number');
  // Reassign one stay, cancel another (full refund), end the stay of the guest in the house (unused nights).
  const moved = await h.request('/v1/accommodation/closures/resolve', w.officer.a, { change: cid, booking: future, action: 'reassign', roomType: alt.id, reason: 'Moved to the annexe' });
  assert.equal(moved.status, 200, moved.text);
  assert.equal((await h.hospitalityStore.get('bookings', future))!.roomTypeId, alt.id);
  const cancelled = await h.request('/v1/accommodation/closures/resolve', w.officer.a, { change: cid, booking: second, action: 'cancel', reason: 'Guest prefers a refund' });
  assert.equal(cancelled.status, 200, cancelled.text);
  const secondRec = (await h.hospitalityStore.get('bookings', second))!;
  assert.deepEqual([secondRec.status, secondRec.cancelled?.kind, secondRec.cancelled?.refundDueMinor], ['cancelled', 'temple', secondRec.amountMinor]);
  assert.equal((await h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: inHouse, roomLabels: '101' })).status, 200);
  assert.equal((await h.request('/v1/accommodation/closures/resolve', w.officer.a, { change: cid, booking: inHouse, action: 'cancel', reason: 'Guest is in the house' })).json().error, 'use_interrupt_for_guest_in_house');
  const left = await h.request('/v1/accommodation/closures/resolve', w.officer.a, { change: cid, booking: inHouse, action: 'interrupt', reason: 'Guest leaves for safety' });
  assert.equal(left.status, 200, left.text);
  assert.equal((await h.hospitalityStore.get('bookings', inHouse))!.cancelled?.kind, 'interrupted');
  if (hold) {
    const rel = await h.request('/v1/accommodation/closures/resolve', w.officer.a, { change: cid, booking: hold, action: 'cancel', reason: 'Unpaid hold released' });
    assert.equal(rel.status, 200, rel.text);
    assert.equal((await h.hospitalityStore.get('bookings', hold))!.status, 'cancelled');
  }
  // What is left is tracked; reopening is the EO only and resumes sales.
  const after = (await h.request('/v1/accommodation/closures/view', w.officer.a, { change: cid })).json();
  assert.ok(!after.cases.some((c: { id: string }) => [future, second].includes(c.id)), 'resolved cases leave the list');
  assert.equal((await h.request('/v1/accommodation/closures/reopen', w.supervisor, { change: cid, reason: 'Building repaired' })).status, 403);
  assert.equal((await h.request('/v1/accommodation/closures/reopen', w.officer.a, { change: cid, reason: 'Building repaired and checked' })).status, 200);
  assert.equal((await w.book('a', r.paid.id, { checkIn: w.day(4), checkOut: w.day(5) })).status, 201);
});

test('closure: the EO\'s own ask goes to the DC; isolation: another temple cannot see or resolve it', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a', 'b'], prasada: [] } });
  const { h } = w;
  const r = await w.rooms('a', 2);
  const ask = await h.request('/v1/accommodation/governance/propose', w.officer.a, { kind: 'closure', facility: r.facility.id, from: w.day(3), to: w.day(5), reason: 'Annual repainting of the building', requestKey: rk() });
  assert.equal(ask.status, 201, ask.text);
  assert.equal(ask.json().next, 'district-commissioner');
  const cid = ask.json().change.id;
  assert.equal((await h.request('/v1/accommodation/governance/decide', w.officer.a, { change: cid, decision: 'approve', reason: 'Own ask' })).status, 403);
  assert.equal((await h.request('/v1/accommodation/governance/decide', w.approver, { change: cid, decision: 'approve', reason: 'Approved for repainting' })).status, 200);
  assert.equal((await w.book('a', r.paid.id, { checkIn: w.day(3), checkOut: w.day(4) })).json().error, 'closed_for_dates');
  assert.equal((await h.request('/v1/accommodation/closures/view', w.officer.b, { change: cid })).status, 403);
  // A facility of another temple cannot be named.
  const rb = await w.rooms('b', 1);
  assert.equal((await h.request('/v1/accommodation/governance/propose', w.officer.a, { kind: 'closure', facility: rb.facility.id, from: w.day(3), to: w.day(5), reason: 'Other temple', requestKey: rk() })).json().error, 'facility_not_found');
});

test('dashboards: the EO sees the temple, the DC sees every temple in the jurisdiction with the next action for each exception; a worker and another temple see nothing', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a', 'b'], prasada: [] } });
  const { h } = w;
  const r = await w.rooms('a', 2);
  const booked = (await w.book('a', r.paid.id, { checkIn: w.today, checkOut: w.day(2) })).json();
  assert.ok((booked.booking ?? booked).id);
  // An ask waiting for the EO, a closure ask, and a free stay above the limits that reaches the DC.
  await w.ok(h.request('/v1/accommodation/governance/propose', w.supervisor, { kind: 'closure', facility: r.facility.id, from: w.day(5), to: w.day(6), reason: 'Water tank repair', requestKey: rk() }), 201);
  const eoPage = await h.request('/temple/accommodation/dashboard', w.officer.a);
  assert.equal(eoPage.status, 200, eoPage.text.slice(0, 300));
  assert.match(eoPage.text, /data-dash="occupancy"/);
  assert.match(eoPage.text, /data-exception="waiting_eo"/);
  assert.match(eoPage.text, /Executive Officer: Open Online rooms and rules and decide/);
  assert.match(eoPage.text, /data-exception="closure_cases"|data-exception="waiting_eo"/);
  const dcPage = await h.request('/ministry/hospitality', w.approver);
  assert.equal(dcPage.status, 200);
  assert.match(dcPage.text, /data-dc-dashboard/);
  assert.match(dcPage.text, /data-dash-temple="syn-temple-a"/);
  assert.equal((await h.request('/temple/accommodation/dashboard', w.cashier)).status === 200 && /data-dash=/.test((await h.request('/temple/accommodation/dashboard', w.cashier)).text), false, 'a cashier sees no dashboard');
  assert.equal(/data-dash=/.test((await h.request('/temple/accommodation/dashboard', w.officer.b)).text) && /syn-temple-a/.test((await h.request('/temple/accommodation/dashboard', w.officer.b)).text), false, 'another temple never sees these figures');
});

test('Kannada: the staff script is served, accommodation pages load it, and every report prints in Kannada with the same figures', async () => {
  const { stayReportKinds, stayReportKn } = await import('../src/stay-reports.ts');
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const { h } = w;
  const r = await w.rooms('a', 2);
  assert.equal((await w.book('a', r.paid.id, { checkIn: w.today, checkOut: w.day(2) })).status, 201);
  const js = await h.request('/staff/accommodation-kn.js', w.officer.a);
  assert.equal(js.status, 200);
  assert.match(js.text, /ಸ್ವಾಗತ ಕೌಂಟರ್/);
  const desk = await h.request('/temple/accommodation', w.officer.a);
  assert.match(desk.text, /accommodation-kn\.js/);
  for (const [kind, english] of stayReportKinds) {
    const en = await h.request(`/temple/stay-reports?kind=${kind}&from=${w.today}&to=${w.day(5)}`, w.officer.a);
    const kn = await h.request(`/temple/stay-reports?kind=${kind}&from=${w.today}&to=${w.day(5)}&lang=kn`, w.officer.a);
    assert.equal(kn.status, 200, kind);
    assert.ok(stayReportKn[english], 'a Kannada title for ' + english);
    assert.ok(kn.text.includes(stayReportKn[english]), 'the title is in Kannada: ' + kind);
    const printKn = await h.request(`/temple/stay-reports?kind=${kind}&from=${w.today}&to=${w.day(5)}&lang=kn&format=print`, w.officer.a);
    assert.match(printKn.text, /<html lang="kn">/);
    // The same numbers appear in both languages.
    const nums = (t: string) => (t.match(/₹[\d,]+\.\d\d/g) ?? []).join('|');
    assert.equal(nums(kn.text), nums(en.text), 'same amounts: ' + kind);
  }
});
