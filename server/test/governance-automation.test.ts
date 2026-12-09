// M17-01..03 (pre-GCP batch 7): automatic budget actuals from posted journals, governance evidence ↔ mart reconciliation, payroll receiver
// reconciliation with independent exception resolution, and court-order holds on assets. Clock 2027-01-10 10:00 IST; synthetic data only.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { demoApprover, demoAssetCustodian, demoCleaner, demoCrewOne, demoGovAuditor, demoGovSecretariat, demoSanitationAccountant, demoSanitationSupervisor } from '../dev/demo.ts';
import { governanceAutomationRules } from '../src/governance-automation-policy.ts';
import type { HospitalityJournalEntry } from '../src/hospitality-store.ts';
import { hospitalityWorld } from './hospitality-world.ts';

async function world() {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [], governance: ['a', 'b'] } });
  const h = w.h;
  w.minute();
  const accountant = { a: await h.signIn(demoSanitationAccountant, 'accountant@temple-a'), b: await h.signIn(demoSanitationAccountant, 'accountant@temple-b') };
  const admin = { a: await h.signIn(demoApprover, 'appointed-administrator@temple-a'), b: await h.signIn(demoApprover, 'appointed-administrator@temple-b') };
  w.minute();
  const supervisor = await h.signIn(demoSanitationSupervisor, 'module-supervisor@temple-a');
  const auditor = await h.signIn(demoGovAuditor, 'auditor@temple-a');
  const secretariat = await h.signIn(demoGovSecretariat, 'department-secretariat@syn-state');
  const clerk = await h.signIn(demoAssetCustodian, 'asset-custodian@temple-a');
  w.minute();
  const staff = (path: string, who: string, body: Record<string, unknown> = {}) => h.request('/v1/staffing/' + path, who, { requestKey: w.next('k'), ...body });
  const ga = (path: string, who: string, body: Record<string, unknown> = {}) => h.request('/v1/governance-automation/' + path, who, body);
  const journal = async (kind: 'journal' | 'heritageJournal', institution: string, day: string, lines: [string, number, number][]) => {
    const e: HospitalityJournalEntry = { id: randomUUID(), institution, jurisdiction: 'syn-dist-1', sourceKey: 'synthetic:' + randomUUID(), kind: 'synthetic_expense', module: 'shared', businessDay: day, postedAt: day + 'T05:00:00.000Z',
      postedBy: 'system:test', lines: lines.map(([account, d, c]) => ({ account, name: 'Synthetic ' + account, debitMinor: d, creditMinor: c })), totalMinor: lines.reduce((n, l) => n + l[1], 0), refs: {}, memo: 'Synthetic fixture entry', mapVersion: 'test', synthetic: true };
    await h.hospitalityStore.transact(async tx => { await tx.insert(kind, e); });
    return e;
  };
  return { w, h, accountant, admin, supervisor, auditor, secretariat, clerk, staff, ga, journal };
}

test('M17-01: approved budget lines collect actuals from posted journals once, by account mapping, within the period and temple', async () => {
  const g = await world(), { w, h } = g;
  const b = (await w.ok(g.staff('budgets', w.officer.a, { period: 'FY2026-27-Q4', from: '2027-01-01', to: '2027-03-31', reason: 'Synthetic quarterly budget', lines: 'MNT|Maintenance|80000\nUTL|Utilities|20000' }))).budget;
  assert.equal((await g.ga('actuals/map', g.accountant.a, { budget: b.id, map: 'MNT=5110-DEMO' })).status, 409, 'only an approved budget');
  await w.ok(g.staff('budgets/decide', g.admin.a, { budget: b.id, decision: 'approve', note: 'Within the temple limit' }), 200);
  await g.journal('journal', 'syn-temple-a', '2027-01-05', [['5110-DEMO', 1_200_000, 0], ['1105-DEMO', 0, 1_200_000]]);
  await g.journal('journal', 'syn-temple-a', '2027-01-06', [['5120-DEMO', 350_000, 0], ['5110-DEMO', 0, 200_000], ['1105-DEMO', 0, 150_000]]);
  await g.journal('heritageJournal', 'syn-temple-a', '2027-01-07', [['5910-DEMO', 500_000, 0], ['1510-DEMO', 0, 500_000]]);
  await g.journal('journal', 'syn-temple-a', '2026-12-20', [['5110-DEMO', 999_900, 0], ['1105-DEMO', 0, 999_900]]);   // before the period
  await g.journal('journal', 'syn-temple-b', '2027-01-05', [['5110-DEMO', 777_700, 0], ['1105-DEMO', 0, 777_700]]);   // the other temple
  assert.equal((await g.ga('actuals/map', g.supervisor, { budget: b.id, map: 'MNT=5110-DEMO' })).status, 403, 'not the roster office');
  assert.equal((await g.ga('actuals/map', g.accountant.b, { budget: b.id, map: 'MNT=5110-DEMO' })).status, 404, 'not the other temple');
  assert.equal((await g.ga('actuals/map', g.accountant.a, { budget: b.id, map: 'XYZ=5110-DEMO' })).status, 400);
  assert.equal((await g.ga('actuals/map', g.accountant.a, { budget: b.id, map: 'MNT=5110-DEMO; UTL=5110-DEMO' })).status, 400, 'an account maps to one line');
  assert.equal((await g.ga('actuals/collect', g.accountant.a, { budget: b.id })).status, 409, 'a mapping first');
  await w.ok(g.ga('actuals/map', g.accountant.a, { budget: b.id, map: 'MNT=5110-DEMO,5910-DEMO\nUTL=5120-DEMO' }), 200);
  const first = await w.ok(g.ga('actuals/collect', g.accountant.a, { budget: b.id }), 200);
  assert.equal(first.added, 4);
  const view = await w.ok(h.request('/v1/staffing/budget?id=' + b.id, w.officer.a), 200);
  const line = (code: string) => view.lines.find((l: { code: string }) => l.code === code);
  assert.equal(line('MNT').actualMinor, 1_200_000 - 200_000 + 500_000, 'net debits of the mapped accounts, from both journals');
  assert.equal(line('UTL').actualMinor, 350_000);
  assert.equal((await w.ok(g.ga('actuals/collect', g.accountant.a, { budget: b.id }), 200)).added, 0, 'each entry once');
  await g.journal('journal', 'syn-temple-a', '2027-01-09', [['5120-DEMO', 50_000, 0], ['1105-DEMO', 0, 50_000]]);
  assert.deepEqual(await h.hospitality.governanceAutomation.sweep(), { actualsAdded: 1 });
  const overview = await w.ok(h.request('/v1/governance-automation', g.accountant.a), 200);
  assert.equal(overview.budgets[0].lines.find((l: { code: string }) => l.code === 'UTL').autoMinor, 400_000);
  const page = await h.request('/temple/governance-automation', g.accountant.a);
  assert.match(page.text, /data-auto-actual="[^"]+:UTL:400000"/);
});

test('M17-01: governance evidence is reconciled with the reporting mart; gaps and alterations are exceptions', async () => {
  const g = await world(), { w, h } = g;
  await w.ok(g.staff('org/units', w.officer.a, { code: 'ADM', name: 'Administration' }));
  assert.equal((await g.ga('mart/reconcile', g.supervisor)).status, 403);
  const before = (await w.ok(g.ga('mart/reconcile', g.auditor), 200)).run;
  assert.equal(before.status, 'exception', 'nothing forwarded to the mart yet');
  assert.ok(before.missing >= 1);
  await h.reporting.dev.forward();
  const after = (await w.ok(g.ga('mart/reconcile', g.auditor), 200)).run;
  assert.deepEqual([after.status, after.missing, after.altered], ['consistent', 0, 0], JSON.stringify(after));
  // Alter one governance row in the mart: detected.
  const events = (await h.events()).filter(e => e.institution === 'syn-temple-a' && e.action.startsWith('staffing.'));
  const row = h.mart.rows.get(events[0].id)!;
  row.hash = '0'.repeat(64);
  const altered = (await w.ok(g.ga('mart/reconcile', g.auditor), 200)).run;
  assert.equal(altered.status, 'exception');
  assert.equal(altered.altered, 1);
});

test('M17-03: payroll receiver: failure, partial acceptance and totals mismatch become exceptions resolved by a different approver', async () => {
  const g = await world(), { w, h } = g;
  const worker = async (code: string, category: string, fields: Record<string, unknown> = {}) => (await w.ok(g.staff('workers', w.officer.a, { code, name: 'Synthetic ' + code, category, ...fields }))).worker;
  const a1 = await worker('STF1', 'staff', { person: demoCleaner }), a2 = await worker('CRW1', 'contractor', { person: demoCrewOne }), a3 = await worker('VOL1', 'volunteer');
  const sh = (await w.ok(g.staff('shifts', g.supervisor, { date: w.today, start: '06:00', end: '10:00', post: 'Gate queue', capacity: 3 }))).shift;
  for (const x of [a1, a2, a3]) await w.ok(g.staff('shifts/assign', g.supervisor, { shift: sh.id, worker: x.id }), 200);
  await w.ok(g.staff('shifts/publish', g.supervisor, { shift: sh.id }), 200);
  for (const x of [a1, a2, a3]) await w.ok(g.staff('attendance', g.supervisor, { shift: sh.id, worker: x.id, status: 'present' }));
  h.advance(86_400_000 + 60_000);
  h.resetSessions();
  w.minute();
  const accountant = await h.signIn(demoSanitationAccountant, 'accountant@temple-a'), admin = await h.signIn(demoApprover, 'appointed-administrator@temple-a');
  const p = (await w.ok(g.staff('payroll', accountant, { from: w.today, to: w.today }))).payroll;
  assert.equal((await g.ga('payroll/send', accountant, { payroll: p.id })).status, 409, 'not issued yet');
  await w.ok(g.staff('payroll/decide', admin, { payroll: p.id, decision: 'approve', note: 'Totals checked against the roster' }), 200);
  const sim = h.hospitality.payrollReceiverSim!;
  sim.script('fail', 'next', 'reject:STF1', 'drop:VOL1', 'totals', 'next');
  const failed = (await w.ok(g.ga('payroll/send', accountant, { payroll: p.id }), 201)).transmission;
  assert.equal(failed.status, 'failed');
  const sent = (await w.ok(g.ga('payroll/send', accountant, { payroll: p.id }), 201)).transmission;
  assert.equal(sent.status, 'exception');
  assert.equal(sent.attempts, 2);
  assert.deepEqual(sent.mismatches.map((m: { kind: string; code?: string }) => m.kind + ':' + (m.code ?? '')).sort(), ['row_missing:VOL1', 'row_rejected:STF1', 'totals_mismatch:']);
  assert.equal((await w.ok(g.ga('payroll/send', accountant, { payroll: p.id }), 200)).replayed, true, 'an acknowledged file is not sent again');
  assert.equal((await g.ga('payroll/resolve', accountant, { transmission: sent.id, note: 'Self resolution attempt' })).status, 403);
  assert.equal((await g.ga('payroll/resolve', admin, { transmission: sent.id, note: 'short' })).status, 400);
  const resolved = (await w.ok(g.ga('payroll/resolve', admin, { transmission: sent.id, note: 'Receiver corrected the bank details; VOL1 resent in the next file' }), 200)).transmission;
  assert.equal(resolved.status, 'resolved');
  const page = await h.request('/temple/governance-automation', admin);
  assert.match(page.text, new RegExp(`data-transmission="${p.number.replace(/[/]/g, '\\/')}:resolved"`));
});

test('M17-02: a stayed court order linked to an asset holds its valuation, disposal and transfer until the stay is lifted', async () => {
  const g = await world(), { w, h } = g;
  const asset = (await w.ok(h.request('/v1/assets/register', g.clerk, { requestKey: w.next('ast'), name: 'Synthetic chariot (ratha)', category: 'other', location: 'Ratha shed', condition: 'good' }))).asset;
  const order = (await w.ok(h.request('/v1/governance/court-orders', g.secretariat, { requestKey: w.next('co'), temple: w.temple('a'), court: 'Synthetic High Court', courtCaseNumber: 'WP 77/2026', kind: 'interim', orderDate: w.today,
    parties: 'Synthetic petitioner v. State', summary: 'Synthetic order concerning the temple chariot.' }))).order;
  await w.ok(h.request('/v1/governance/court-orders/link', g.secretariat, { order: order.id, kind: 'asset', ref: asset.number }), 200);
  const dispose = () => h.request('/v1/assets/disposals', g.clerk, { asset: asset.id, requestKey: w.next('dsp'), method: 'scrap', reason: 'Synthetic: beyond economic repair', proceeds: '100', proceedsReference: 'SYN-RCPT-1' });
  // In force (not stayed): nothing is held.
  const first = await dispose();
  assert.equal(first.status, 201, first.text);
  await w.ok(h.request('/v1/governance/court-orders/change', g.secretariat, { requestKey: w.next('st'), order: order.id, to: 'stayed', laterOrderRef: 'IA 9/2027', laterOrderDate: w.today, note: 'Synthetic status quo' }), 200);
  const held = await h.request('/v1/assets/transfers', g.clerk, { asset: asset.id, requestKey: w.next('trf'), type: 'location', toLocation: 'Main store', reason: 'Synthetic move' });
  assert.equal(held.status, 409);
  assert.equal(held.json().error, 'held_by_court_order');
  const ev = [...await h.events()].reverse().find(e => e.action === 'assets.transfer.propose');
  assert.equal(ev?.detail?.courtOrder, order.number);
  const view = await w.ok(h.request('/v1/governance-automation', g.accountant.a), 200);
  assert.deepEqual(view.holds.map((x: { kind: string; ref: string }) => x.kind + ':' + x.ref), ['asset:' + asset.number]);
  await w.ok(h.request('/v1/governance/court-orders/change', g.secretariat, { requestKey: w.next('st'), order: order.id, to: 'in-force', laterOrderRef: 'IA 12/2027', laterOrderDate: w.today, note: 'Synthetic stay lifted' }), 200);
  const moved = await h.request('/v1/assets/transfers', g.clerk, { asset: asset.id, requestKey: w.next('trf'), type: 'location', toLocation: 'Main store', reason: 'Synthetic move' });
  assert.notEqual(moved.json().error, 'held_by_court_order', moved.text);
});

test('M17 rules GA-1..GA-4 are proposed values with an approver', () => {
  assert.deepEqual(governanceAutomationRules.map(r => r.id), ['GA-1', 'GA-2', 'GA-3', 'GA-4']);
  for (const r of governanceAutomationRules) assert.ok(r.approver && r.rationale && Object.keys(r.parameters).length, r.id);
});
