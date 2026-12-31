// Phase 8 (Red Team): the twenty-two Calendar, rituals and seva reports (src/ritual-reports.ts). Synthetic data only. (World copied from ritual-day-page.test.ts.)
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoFinanceApprover, demoLogin, demoPriest, demoRegistryApprover, demoSecondPriest, demoRegistryOperator } from '../dev/demo.ts';
import { fixtureSevas } from '../dev/rituals-demo.ts';
import { bookingWorld } from './booking-world.ts';
import { startAt } from './hospitality-world.ts';
import { buildRitualReport, ritualReportKinds, ritualReportCsv, translateRitualReport } from '../src/ritual-reports.ts';
import type { RitualReportData } from '../src/ritual-reports.ts';

async function world() {
  const w = await bookingWorld({ capacity: 10, startAt });
  const { h } = w;
  h.advance(61_000);
  const operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const approver = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  for (const [t, m] of [['a', 'rituals'], ['b', 'rituals'], ['a', 'prasada']]) {
    const p = await h.request('/v1/hospitality/module/propose', operator, { temple: 'syn-temple-' + t, module: m, state: 'active', reason: 'Synthetic module change' });
    assert.equal(p.status, 201, p.text);
    assert.equal((await h.request('/v1/hospitality/module/decide', approver, { change: p.json().change.id, decision: 'approve', reason: 'Synthetic approval' })).status, 200);
  }
  h.advance(61_000);
  const lead = { a: await h.signIn(demoLogin, 'ritual-lead@temple-a'), b: await h.signIn(demoLogin, 'ritual-lead@temple-b') };
  const priest = await h.signIn(demoPriest, 'ritual-worker@temple-a');
  const finance = await h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  const temples = ['a', 'b'].map(t => h.registryStore.temples.get('syn-temple-' + t)!).map(t => ({ id: t.id, stateScope: t.stateScope, jurisdiction: t.jurisdiction }));
  const fx = fixtureSevas(h.ticketingStore.items, temples, h.clock().toISOString());
  const rudra = fx['syn-temple-a']['Rudrabhisheka (synthetic)'];
  await w.price('a', rudra.id, '150');
  const slotAt = async (start: string, end: string) => {
    const r = await h.request('/v1/ticketing/slots', w.officer.a, { item: rudra.id, date: w.day(1), start, end, capacity: '10' });
    assert.equal(r.status, 201, r.text);
    return r.json().slot.id as string;
  };
  let k = 0;
  const paid = async (slot: string, quantity = 1) => {
    const held = await h.request('/v1/ticketing/holds', w.cashier.a, { slot, quantity, requestKey: 'rb-' + (++k) + '-hold-key' });
    assert.equal(held.status, 201, held.text);
    const order = (await h.request('/v1/ticketing/orders', w.cashier.a, { hold: held.json().hold.id })).json().order;
    assert.equal((await w.capture('a', order)).json().outcome, 'booked');
    return order as { id: string; amountMinor: number };
  };
  const schedule = async (start: string, durationMinutes: string) => {
    const r = await h.request('/v1/rituals/occurrences', lead.a, { requestKey: 'rit-' + (++k) + '-key-x', seva: rudra.id, date: w.day(1), start, durationMinutes });
    assert.equal(r.status, 201, r.text);
    return r.json().occurrences[0] as { id: string; number: string };
  };
  const refundsOf = (orderId: string) => [...h.refundStore.refundsById.values()].filter(r => r.orderId === orderId);
  return { ...w, lead, priest, finance, rudra, slotAt, paid, schedule, refundsOf, operator, approver };
}



const get = async (h: Awaited<ReturnType<typeof world>>['h'], who: string, kind: string, extra = '') => h.request(`/temple/ritual-reports?kind=${kind}${extra}`, who);
const rows = async (w: Awaited<ReturnType<typeof world>>, who: string, kind: string) => {
  const day = w.day(1);
  const r = await get(w.h, who, kind, `&from=${day}&to=${day}&format=csv`);
  assert.equal(r.status, 200, kind + ' ' + r.text.slice(0, 200));
  return r.text.replace(/^\ufeff/, '').trim().split(/\r\n/).slice(2);
};

test('every one of the twenty-two reports opens, and the numbers reconcile to the records', async () => {
  const w = await world();
  const { h } = w;
  assert.equal(ritualReportKinds.length, 22);
  const mine = await w.schedule('07:00', '60'), other = await w.schedule('10:00', '60');
  const slotId = (await h.request('/v1/rituals/bookings/open', w.lead.a, { occurrence: mine.id, capacity: '5', requestKey: 'opn-rr-00001' })).json().slotId as string;
  const o1 = await w.paid(slotId, 1), o2 = await w.paid(slotId, 1);
  // Two places given without a charge: never income.
  const asked = await h.request('/v1/rituals/concession', w.lead.a, { occurrence: mine.id, kind: 'complimentary', quantity: 2, valueMinor: 15000, beneficiary: 'Private Guest Name', reason: 'Temple guest, Executive Officer order', requestKey: 'cn-rr-000001' });
  assert.equal(asked.status, 201, asked.text);
  assert.equal((await h.request('/v1/rituals/concession/decide', w.officer.a, { concession: asked.json().concession.id, decision: 'approve', reason: 'Within the guest policy', requestKey: 'cd-rr-000001' })).status, 200);
  for (const [kind] of ritualReportKinds) {
    const page = await get(h, w.officer.a, kind === 'sankalpa' ? 'calendar' : kind, `&from=${w.day(1)}&to=${w.day(1)}`);
    assert.equal(page.status, 200, kind);
    assert.ok(page.text.includes('data-ritual-report="' + (kind === 'sankalpa' ? 'calendar' : kind) + '"'));
  }
  // Calendar = the two occurrences; reservation = the sold places and the two set aside; revenue = the money actually paid.
  const cal = await rows(w, w.officer.a, 'calendar');
  assert.equal(cal.length, 2);
  assert.ok(cal.some(r => r.includes(mine.number)) && cal.some(r => r.includes(other.number)));
  const res = await rows(w, w.officer.a, 'reservation');
  assert.equal(res.length, 1);
  assert.ok(res[0]!.includes('"5"') && res[0]!.includes('"2"'), res[0]);
  const rev = await rows(w, w.officer.a, 'revenue');
  const expected = ((o1.amountMinor + o2.amountMinor) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  assert.ok(rev.at(-1)!.includes('₹' + expected), rev.at(-1) + ' vs ' + expected);
  const comp = await rows(w, w.officer.a, 'complimentary');
  assert.equal(comp.length, 2);
  assert.ok(comp.at(-1)!.includes('Income: ₹0.00'), String(comp.at(-1)));
  assert.ok(!comp.join('').includes('Private Guest Name'), 'the beneficiary is private');
  const min = (await rows(w, w.officer.a, 'ministry')).join('|');
  assert.ok(min.includes('Rituals in the period') && min.includes('Places given free (complimentary)","2"'), min);
  // The period filter: a day with no ritual is empty and a bad period is refused.
  assert.equal((await rows(w, w.officer.a, 'calendar')).length, 2);
  const none = await get(h, w.officer.a, 'calendar', `&from=${w.day(5)}&to=${w.day(5)}&format=csv`);
  assert.equal(none.text.replace(/^\ufeff/, '').trim().split(/\r\n/).length, 2);
  assert.equal((await get(h, w.officer.a, 'calendar', '&from=2027-01-10&to=2025-01-01')).status, 400);
});

test('reports: access, other temple, language, print, and the sankalpa list stays private', async () => {
  const w = await world();
  const { h } = w;
  const mine = await w.schedule('07:00', '60');
  assert.equal((await get(h, w.priest, 'calendar')).status === 200, false, 'a priest does not read temple reports');
  assert.ok(!(await get(h, w.lead.b, 'calendar', `&from=${w.day(1)}&to=${w.day(1)}`)).text.includes(mine.number), 'another temple sees none of it');
  assert.equal((await get(h, w.approver, 'calendar')).status === 200, false, 'the Ministry reads aggregates on the dashboard, not temple reports');
  assert.equal((await get(h, w.finance, 'sankalpa')).status === 200, false, 'a role without the sankalpa permission is refused');
  assert.equal((await get(h, w.officer.a, 'sankalpa', `&from=${w.day(1)}&to=${w.day(1)}`)).status, 200, 'the Executive Officer holds the sankalpa permission');
  const kn = await get(h, w.officer.a, 'calendar', `&from=${w.day(1)}&to=${w.day(1)}&lang=kn`);
  assert.ok(kn.text.includes('ಪೂಜೆ ಕ್ಯಾಲೆಂಡರ್'));
  const print = await get(h, w.officer.a, 'calendar', `&from=${w.day(1)}&to=${w.day(1)}&format=print`);
  assert.equal(print.status, 200);
  assert.ok(print.text.includes('/temple/logo') && print.text.includes('report-print.css'));
  const dash = await h.request('/temple/ritual-dashboard', w.officer.a);
  assert.equal(dash.status, 200);
  assert.ok(dash.text.includes('data-ritual-dash'));
});

test('sankalpa details exist only in the sankalpa list: no other report and no Ministry count can carry them', () => {
  const data = { temple: { name: 'T', registryCode: 'X' }, from: '2027-01-01', to: '2027-01-31', generatedAt: '2027-01-10T00:00:00Z', today: '2027-01-10', occurrences: [], series: [], outcomes: [], entitlements: [], leaves: [], substitutions: [], concessions: [],
    qualifications: [], profiles: [], deities: [], visits: [], materialProfiles: [], materialIssues: [], orders: {}, refunds: [], sankalpaAllowed: true,
    sankalpa: [{ receipt: 'R1', day: '2027-01-10', offering: 'Rudrabhisheka', name: 'Lakshmi Hegde', gothra: 'Kashyapa', nakshatra: 'Rohini', rashi: 'Vrishabha' }] } as RitualReportData;
  for (const [kind] of ritualReportKinds) {
    const text = JSON.stringify(buildRitualReport(kind, data));
    assert.equal(/Lakshmi Hegde|Kashyapa|Rohini|Vrishabha/.test(text), kind === 'sankalpa', kind);
  }
  assert.ok(!JSON.stringify(buildRitualReport('sankalpa', { ...data, sankalpaAllowed: false })).includes('Lakshmi'));
  const csv = ritualReportCsv(translateRitualReport(buildRitualReport('ministry', data)), data);
  assert.ok(csv.startsWith('\ufeff') && csv.includes('ಅಳತೆ'));
});
