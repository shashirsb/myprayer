// Pre-GCP batch 8 (M11-02, M11-03): partial-day blackouts, synthetic priest remuneration, endowment sevas, seva materials and the
// promised-versus-performed report on the module 11 calendar. Clock: Sunday 2027-01-10 10:00 IST. Synthetic data, accounts and payouts only.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { demoAssetCustodian, demoFinanceApprover, demoLogin, demoPriest, demoSanitationAccountant, demoSecondPriest } from '../dev/demo.ts';
import { memoryHospitality } from '../dev/hospitality.ts';
import { fixtureTemples, memoryRegistry } from '../dev/registry.ts';
import { assignmentFor, temples } from '../dev/roster.ts';
import { memoryEvidence } from '../src/evidence.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import type { Endowment } from '../src/devotee-store.ts';
import type { StoresLot } from '../src/hospitality-store.ts';
import { obligationDays } from '../src/ritual-ops.ts';
import { ritualOpsFamily } from '../src/ritual-ops-policy.ts';
import { reconcileLot } from '../src/stores.ts';
import { ritualWorld } from './ritual-world.ts';

type Payout = import('../src/sanitation-simulators.ts').PayoutProvider;
async function world() {
  const x = await ritualWorld();
  const { h, w } = x;
  w.minute();
  const accountant = { a: await h.signIn(demoSanitationAccountant, 'accountant@temple-a'), b: await h.signIn(demoSanitationAccountant, 'accountant@temple-b') };
  const approver = await h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  const selfApprover = await h.signIn(demoLogin, 'finance-approver@temple-a');           // the same person as the executive officer
  const keeper = { a: await h.signIn(demoAssetCustodian, 'asset-custodian@temple-a'), b: await h.signIn(demoAssetCustodian, 'asset-custodian@temple-b') };
  w.minute();
  const req = (path: string, who: string, body?: Record<string, unknown>) => h.request(path, who, body);
  const ops = async (who: string) => (await req('/v1/ritual-ops', who)).json();
  const payout = (h as unknown as { payoutProvider: Payout }).payoutProvider;
  const store = h.hospitalityStore;
  return { ...x, accountant, approver, selfApprover, keeper, req, ops, payout, store };
}

test('M11-02 partial-day blackouts: scheduling skips and refuses the window, overlaps refused, lift reopens; evidence; other temple and roles refused', async () => {
  const x = await world();
  const { w, h, req, officer, lead, priest } = x;
  const win = (fields: Record<string, unknown>, who = officer.a) => req('/v1/ritual-ops/windows', who, { requestKey: w.next('win'), day: '2027-01-12', from: '06:00', to: '09:00', category: 'grahana', reason: 'Grahana sparsha kala (synthetic)', ...fields });
  // Validation and roles.
  assert.equal((await win({ from: '06:00', to: '06:10' })).json().error, 'window_too_short');
  assert.equal((await win({ from: '09:00', to: '08:00' })).json().error, 'window_ends_before_start');
  assert.equal((await win({ day: '2027-01-09' })).json().error, 'window_in_past');
  assert.equal((await win({ category: 'festival-xyz' })).json().error, 'invalid_category');
  assert.equal((await win({}, priest.a)).status, 403);
  assert.equal((await win({}, lead.a)).status, 403);
  const key = w.next('win');
  const declared = await req('/v1/ritual-ops/windows', officer.a, { requestKey: key, day: '2027-01-12', from: '06:00', to: '09:00', category: 'grahana', reason: 'Grahana sparsha kala (synthetic)' });
  assert.equal(declared.status, 201, declared.text);
  const windowId = declared.json().window.id as string;
  // Retry replays; the same key with other content is refused.
  assert.equal((await req('/v1/ritual-ops/windows', officer.a, { requestKey: key, day: '2027-01-12', from: '06:00', to: '09:00', category: 'grahana', reason: 'Grahana sparsha kala (synthetic)' })).json().replayed, true);
  assert.equal((await req('/v1/ritual-ops/windows', officer.a, { requestKey: key, day: '2027-01-12', from: '06:00', to: '08:00', category: 'grahana', reason: 'Grahana sparsha kala (synthetic)' })).json().error, 'request_key_reused');
  // Scheduling: one ritual in the window is refused; a daily series skips that day only; a ritual after the window is fine.
  assert.equal((await x.schedule({ date: '2027-01-12', start: '07:00' })).json().error, 'blackout_window');
  assert.equal((await x.schedule({ date: '2027-01-12', start: '08:30', durationMinutes: '60' })).json().error, 'blackout_window', 'overlap at the end counts');
  const series = await w.ok(x.schedule({ repeat: 'daily', date: '2027-01-11', until: '2027-01-13', start: '07:00' }));
  assert.deepEqual(series.occurrences.map((o: { day: string }) => o.day), ['2027-01-11', '2027-01-13']);
  assert.deepEqual(series.series.skipped, [{ day: '2027-01-12', reason: 'blackout-window:grahana:06:00-09:00' }]);
  const later = await x.once({ date: '2027-01-12', start: '10:00' });
  // Rescheduling into the window is refused.
  assert.equal((await req('/v1/rituals/reschedule', lead.a, { occurrence: later.id, requestKey: w.next('rsc'), date: '2027-01-12', start: '08:00', reason: 'Moved earlier (synthetic)' })).json().error, 'blackout_window');
  // A window over a scheduled ritual is refused (cancel or move it first); overlapping windows are refused; the per-day limit holds.
  const over = await win({ from: '09:30', to: '11:00' });
  assert.equal(over.json().error, 'rituals_scheduled_in_window');
  assert.equal((await win({ from: '08:00', to: '09:30' })).json().error, 'window_overlaps_window');
  // Another temple's officer cannot lift it (not found there); lifting needs a reason; a lifted window frees the time.
  assert.equal((await req('/v1/ritual-ops/windows/lift', officer.b, { requestKey: w.next('wlf'), day: '2027-01-12', window: windowId, reason: 'Withdrawn (synthetic)' })).json().error, 'window_not_found');
  assert.equal((await req('/v1/ritual-ops/windows/lift', officer.a, { requestKey: w.next('wlf'), day: '2027-01-12', window: windowId, reason: '' })).json().error, 'reason_required');
  const lifted = await req('/v1/ritual-ops/windows/lift', officer.a, { requestKey: w.next('wlf'), day: '2027-01-12', window: windowId, reason: 'Eclipse timing corrected (synthetic)' });
  assert.equal(lifted.status, 200, lifted.text);
  assert.equal((await x.schedule({ date: '2027-01-12', start: '07:00' })).status, 201);
  // A whole-day blackout day takes no window; the overview lists the windows with their state.
  await w.ok(x.blackout('2027-01-20'));
  assert.equal((await win({ day: '2027-01-20' })).json().error, 'already_blacked_out');
  const ov = await x.ops(officer.a);
  assert.equal(ov.full, true);
  assert.deepEqual(ov.windows.map((d: { day: string; windows: { lifted?: unknown }[] }) => [d.day, d.windows.length, !!d.windows[0].lifted]), [['2027-01-12', 1, true]]);
  assert.equal(ov.rules['RX-1'].state, 'demo-default');
  const events = (await h.events()).filter(e => e.action.startsWith('ritual.window.'));
  assert.ok(events.some(e => e.action === 'ritual.window.declare' && e.outcome === 'allowed' && e.detail?.from === '06:00'));
  assert.ok(events.some(e => e.action === 'ritual.window.declare' && e.reason === 'rituals_scheduled_in_window'));
  assert.ok(events.some(e => e.action === 'ritual.window.lift' && e.outcome === 'allowed'));
  assert.ok(events.every(e => e.institution === w.temple('a') || e.reason === 'window_not_found' || e.outcome === 'denied'));
});

test('M11-02 priest remuneration: two-person rates, monthly statement from fulfilled rituals, one claim per ritual, independent approval, simulated payout with retry, journal', async () => {
  const x = await world();
  const { w, h, req, officer, lead, priest, accountant, approver, selfApprover, payout } = x;
  // Rituals on 11 January: Rudrabhisheka (fulfilled by the priest), archane (recorded on his behalf), a second Rudrabhisheka for the second priest.
  const r1 = await x.once({ date: '2027-01-11', start: '07:00' });
  const r2 = await x.once({ seva: x.S.archane.id, date: '2027-01-11', start: '09:00' });
  const r3 = await x.once({ date: '2027-01-11', start: '11:00' });
  for (const [o, p] of [[r1, demoPriest], [r2, demoPriest], [r3, demoSecondPriest]] as const) assert.equal((await x.assign(o.id, p)).status, 200);
  // Rates: proposed by the executive officer, decided by a different finance approver; the same person is refused by name.
  const propose = (seva: string, amount: string, effectiveFrom: string) => req('/v1/ritual-ops/rates', officer.a, { requestKey: w.next('rrt'), seva, amount, effectiveFrom, reason: 'Synthetic rate for local verification' });
  assert.equal((await propose(x.S.rudra.id, '6000', '2027-01-01')).json().error, 'rate_above_limit');
  assert.equal((await req('/v1/ritual-ops/rates', accountant.a, { requestKey: w.next('rrt'), seva: x.S.rudra.id, amount: '500', effectiveFrom: '2027-01-01', reason: 'Synthetic' })).status, 403);
  const rate1 = (await w.ok(propose(x.S.rudra.id, '501', '2027-01-01'))).rate;
  assert.equal((await propose(x.S.rudra.id, '600', '2027-01-01')).json().error, 'rate_proposal_open');
  assert.ok((await h.bell(approver)).some(i => i.href === '/temple/ritual-operations#approval-' + rate1.id), 'the bell tells the approver');
  assert.equal((await req('/v1/ritual-ops/rates/decide', selfApprover, { rate: rate1.id, outcome: 'approved', note: 'Synthetic decision' })).json().error, 'second_person_required');
  assert.equal((await req('/v1/ritual-ops/rates/decide', approver, { rate: rate1.id, outcome: 'approved', note: 'Synthetic decision' })).json().rate.status, 'approved');
  // Archane's rate starts after the ritual day, so it is not paid.
  const rate2 = (await w.ok(propose(x.S.archane.id, '251', '2027-01-15'))).rate;
  await w.ok(req('/v1/ritual-ops/rates/decide', approver, { rate: rate2.id, outcome: 'approved', note: 'Synthetic decision' }), 200);
  // Fulfilment on the day.
  h.advance(21 * 3_600_000 + 5 * 60_000); h.resetSessions(); w.minute();
  const fresh = async (person: string, login: string) => { h.resetSessions(); w.minute(); return h.signIn(person, login); };
  h.advance(2 * 3_600_000);
  assert.equal((await x.fulfil(r1.id, {}, await fresh(demoPriest, 'ritual-worker@temple-a'))).status, 200);
  h.advance(2 * 3_600_000);
  assert.equal((await x.fulfil(r2.id, { note: 'Priest has no device; recorded by the lead' }, await fresh(demoLogin, 'ritual-lead@temple-a'))).status, 200);
  h.advance(2 * 3_600_000);
  assert.equal((await x.fulfil(r3.id, {}, await fresh(demoSecondPriest, 'ritual-worker@temple-a'))).status, 200);
  // The month has not ended yet.
  const acc = await h.signIn(demoSanitationAccountant, 'accountant@temple-a');
  assert.equal((await req('/v1/ritual-ops/statements', acc, { requestKey: w.next('prm'), priest: demoPriest, month: '2027-01' })).json().error, 'month_not_ended');
  // February: the statement takes the fulfilled Rudrabhisheka at the rate in force; archane is excluded (no rate on its day).
  h.advance(22 * 86_400_000); h.resetSessions(); w.minute();
  const acc2 = await h.signIn(demoSanitationAccountant, 'accountant@temple-a'), fin = await h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  const accB = await h.signIn(demoSanitationAccountant, 'accountant@temple-b'), selfFin = await h.signIn(demoLogin, 'finance-approver@temple-a');
  const preview = (await req('/v1/ritual-ops/preview?priest=' + demoPriest + '&month=2027-01', acc2)).json();
  assert.equal(preview.amountMinor, 50100);
  const st = (await w.ok(req('/v1/ritual-ops/statements', acc2, { requestKey: w.next('prm'), priest: demoPriest, month: '2027-01' }))).statement;
  assert.deepEqual([st.lines.length, st.amountMinor, st.excluded.map((e: { reason: string }) => e.reason)], [1, 50100, ['no_rate']]);
  assert.match(st.number, /\/PRM\/000001$/);
  assert.equal((await req('/v1/ritual-ops/statements', acc2, { requestKey: w.next('prm'), priest: demoPriest, month: '2027-01' })).json().error, 'statement_already_open');
  assert.equal((await req('/v1/ritual-ops/statements', accB, { requestKey: w.next('prm'), priest: demoPriest, month: '2027-01' })).json().error, 'nothing_to_pay', 'temple B sees none of temple A\'s rituals');
  // Approval: never by the preparer; the executive officer (holding the power) may; temple B cannot see it; refused approvals are evidenced.
  assert.equal((await req('/v1/ritual-ops/statements/decide', acc2, { statement: st.id, outcome: 'approved', note: 'Synthetic' })).status, 403);
  assert.equal((await req('/v1/ritual-ops/statement?id=' + st.id, accB)).status, 403);
  // Release before approval is refused; a provider failure is retried with backoff; the payout is idempotent by statement.
  assert.equal((await req('/v1/ritual-ops/statements/release', acc2, { statement: st.id })).json().error, 'statement_not_approved');
  assert.ok((await h.bell(fin)).some(i => i.href === '/temple/ritual-operations/statements/' + st.id), 'the bell tells the approver');
  assert.equal((await req('/v1/ritual-ops/statements/decide', fin, { statement: st.id, outcome: 'approved', note: 'Checked against the fulfilment register' })).json().statement.status, 'approved');
  payout.script('transient');
  const first = (await w.ok(req('/v1/ritual-ops/statements/release', acc2, { statement: st.id }), 200)).statement;
  assert.deepEqual([first.status, first.payout.state, first.payout.attempts], ['approved', 'pending', 1]);
  h.advance(61_000);
  const services = (h as unknown as { hospitality: { ritualOps: { sweep(): Promise<{ payouts: { paid: number } }>; reconcile(i: string): Promise<Record<string, unknown>> } } }).hospitality.ritualOps;
  assert.equal((await services.sweep()).payouts.paid, 1);
  const paid = (await req('/v1/ritual-ops/statement?id=' + st.id, acc2)).json().statement;
  assert.deepEqual([paid.status, paid.payout.reference.startsWith('SIM-PAY-'), paid.payout.log.map((l: { outcome: string }) => l.outcome), !!paid.journalId], ['paid', true, ['retry', 'paid'], true]);
  assert.equal((await req('/v1/ritual-ops/statements/release', acc2, { statement: st.id })).json().replayed, true);
  assert.equal(payout.payments.get(st.id)?.amountMinor, 50100);
  // Paid: a second statement for the month has nothing (the ritual is claimed once); the journal balances; the ledger matches.
  assert.equal((await req('/v1/ritual-ops/statements', acc2, { requestKey: w.next('prm'), priest: demoPriest, month: '2027-01' })).json().error, 'nothing_to_pay');
  const recon = await services.reconcile(w.temple('a'));
  assert.deepEqual([recon.paid, recon.journalEqualsPaid, recon.claimsMatchLines, recon.providerLedgerEqualsPaid], [1, true, true, true]);
  const journal = await x.store.find('ritualJournal', { institution: w.temple('a') });
  assert.deepEqual(journal.map(j => [j.kind, j.totalMinor, j.lines[0].debitMinor, j.lines[1].creditMinor]), [['priest_remuneration', 50100, 50100, 50100]]);
  // A rejected statement releases its rituals for a corrected one.
  const st2 = (await w.ok(req('/v1/ritual-ops/statements', acc2, { requestKey: w.next('prm'), priest: demoSecondPriest, month: '2027-01' }))).statement;
  assert.equal((await req('/v1/ritual-ops/statements/decide', selfFin, { statement: st2.id, outcome: 'rejected', note: 'Wrong month on the register (synthetic)' })).json().statement.status, 'rejected');
  const st3 = (await w.ok(req('/v1/ritual-ops/statements', acc2, { requestKey: w.next('prm'), priest: demoSecondPriest, month: '2027-01' }))).statement;
  assert.equal(st3.lines[0].occurrenceId, r3.id);
  // The priest sees only their own statements; another priest sees none of them.
  const pv = await x.ops(await h.signIn(demoPriest, 'ritual-worker@temple-a'));
  assert.deepEqual([pv.full, pv.statements.map((s: { number: string }) => s.number)], [false, [st.number]]);
  assert.equal((await req('/v1/ritual-ops/statement?id=' + st.id, await h.signIn(demoSecondPriest, 'ritual-worker@temple-a'))).status, 403);
  const events = await h.events();
  assert.ok(events.some(e => e.action === 'ritual.rate.decide' && e.reason === 'second_person_required'));
  assert.ok(events.some(e => e.action === 'ritual.remuneration.payout.retry') && events.some(e => e.action === 'ritual.remuneration.payout.paid') && events.some(e => e.action === 'ritual.journal.post'));
  void lead; void priest; void accountant; void approver; void selfApprover; void officer;
});

test('M11-03 endowment sevas: obligation days scheduled through the calendar (blackout moves, clash reported), fulfilment becomes the endowment performance once', async () => {
  const x = await world();
  const { w, h, req, lead, officer, store } = x;
  const at = h.clock().toISOString();
  const endowment = (id: string, every: 'month' | 'year', status: Endowment['status'] = 'funded', institution = w.temple('a')): Endowment => ({ id, institution, jurisdiction: 'syn-dist-1', number: `SYN/END/${id.slice(0, 4)}`, requestKey: 'end-' + id.slice(0, 8),
    fingerprint: id, fund: 'general', corpusMinor: 5_000_000, donorMasked: 'S•••••• D••••', obligation: { text: 'Rudrabhisheka on the 15th (synthetic)', every, day: 15, ...(every === 'year' ? { month: 2 } : {}) },
    status, proposedBy: 'syn-clerk', proposedAt: at, performances: [], version: 1, history: [], policy: { version: 'ds', source: 'demo-default' }, synthetic: true });
  const e1 = endowment(randomUUID(), 'month'), eDraft = endowment(randomUUID(), 'month', 'accepted'), eB = endowment(randomUUID(), 'month', 'funded', w.temple('b'));
  await store.transact(async tx => { for (const e of [e1, eDraft, eB]) await tx.insert('endowments', e); });
  assert.deepEqual(obligationDays(e1.obligation, '2027-01-10', '2027-04-03'), ['2027-01-15', '2027-02-15', '2027-03-15']);
  const link = (endowmentId: string, fields: Record<string, unknown> = {}, who = lead.a) => req('/v1/ritual-ops/endowments', who, { requestKey: w.next('esv'), endowment: endowmentId, seva: x.S.rudra.id, start: '06:00', durationMinutes: '60', ...fields });
  assert.equal((await link(eDraft.id)).json().error, 'endowment_not_funded');
  assert.equal((await link(eB.id)).json().error, 'endowment_not_found');
  assert.equal((await link(e1.id, {}, officer.a)).status, 403);
  const l = (await w.ok(link(e1.id))).link;
  assert.equal((await link(e1.id)).json().error, 'endowment_already_linked');
  // 15 February is blacked out (moves to the 16th); 15 March already has this seva at 06:00 (the calendar refuses: reported, not hidden).
  await w.ok(x.blackout('2027-02-15'));
  await x.once({ date: '2027-03-15', start: '06:00' });
  const g = (await w.ok(req('/v1/ritual-ops/endowments/generate', lead.a, { link: l.id }), 200));
  assert.deepEqual(g.results.map((r: { due: string; day?: string; outcome: string; reason?: string }) => [r.due, r.day ?? null, r.outcome, r.reason ?? null]),
    [['2027-01-15', '2027-01-15', 'scheduled', null], ['2027-02-15', '2027-02-16', 'scheduled', 'moved_1_days'], ['2027-03-15', null, 'not_scheduled', 'occurrence_exists']]);
  // Generating again schedules nothing new (idempotent by due day and request key).
  const again = (await w.ok(req('/v1/ritual-ops/endowments/generate', lead.a, { link: l.id }), 200));
  assert.equal(again.results.filter((r: { outcome: string }) => r.outcome === 'scheduled').length, 0);
  assert.equal((await store.find('ritualOccurrences', { institution: w.temple('a'), day: '2027-01-15' })).length, 1);
  // Fulfilment on the 15th becomes the endowment's performance (once, also when recorded again).
  const occ = g.results[0].occurrenceId as string;
  assert.equal((await x.assign(occ, demoPriest)).status, 200);
  h.advance(4 * 86_400_000 + 20 * 3_600_000 + 20 * 60_000); h.resetSessions(); w.minute();
  const p = await h.signIn(demoPriest, 'ritual-worker@temple-a');
  assert.equal((await x.fulfil(occ, {}, p)).status, 200);
  const services = (h as unknown as { hospitality: { ritualOps: { sweep(): Promise<{ performances: { recorded: number } }> } } }).hospitality.ritualOps;
  assert.equal((await services.sweep()).performances.recorded, 1);
  const leadA = await h.signIn(demoLogin, 'ritual-lead@temple-a');
  assert.equal((await w.ok(req('/v1/ritual-ops/endowments/record', leadA, {}), 200)).recorded, 0);
  const after = (await store.get('endowments', e1.id))!;
  assert.deepEqual(after.performances.map(x2 => x2.on), ['2027-01-15']);
  assert.match(after.performances[0].note, /fulfilled/);
  // Ending the link needs a reason; the report shows the obligation days.
  assert.equal((await req('/v1/ritual-ops/endowments/end', leadA, { link: l.id, reason: 'short' })).json().error, 'reason_required');
  const r = (await req('/v1/ritual-ops/report?from=2027-01-10&to=2027-03-31', leadA)).json();
  const row = r.endowmentRows[0];
  assert.deepEqual(row.dues.map((d: { due: string; state: string }) => [d.due, d.state]), [['2027-01-15', 'fulfilled'], ['2027-02-15', 'upcoming'], ['2027-03-15', 'not_scheduled']]);
  assert.ok((await h.events()).some(e => e.action === 'ritual.endowment.performance' && e.detail?.day === '2027-01-15'));
});

test('M11-03 seva materials and promised versus performed: issue from a stores lot (reconciled), forecast, over-standard note; report per seva with missed and cancelled; Ministry counts only', async () => {
  const x = await world();
  const { w, h, req, officer, lead, keeper, store } = x;
  const A = w.temple('a'), at = h.clock().toISOString();
  const ingredient = { id: randomUUID(), institution: A, jurisdiction: 'syn-dist-1', code: 'CAMPHOR', name: 'Camphor (synthetic)', unit: 'piece' as const, status: 'active' as const, createdBy: 'syn', createdAt: at, synthetic: true as const };
  const other = { ...ingredient, id: randomUUID(), code: 'GHEE', name: 'Ghee (synthetic)' };
  const lot = (ing: typeof ingredient, qty: number): StoresLot => ({ id: randomUUID(), institution: A, jurisdiction: 'syn-dist-1', ingredientId: ing.id, ingredientName: ing.name, unit: ing.unit, supplierLot: 'SYN-' + ing.code,
    supplier: 'Synthetic Pooja Stores', acceptedQty: qty, issuedQty: 0, onHand: qty, status: 'available', receipts: [{ receiptId: randomUUID(), number: 'SYN/GRN/1', requestId: randomUUID(), requestNumber: 'SYN/PR/1', supplierRef: 'SYN', quantity: qty, at }],
    issues: [], version: 1, createdAt: at, synthetic: true });
  const camphorLot = lot(ingredient, 10), gheeLot = lot(other, 1000);
  await store.transact(async tx => { await tx.insert('ingredients', ingredient); await tx.insert('ingredients', other); await tx.insert('storesLots', camphorLot); await tx.insert('storesLots', gheeLot); });
  // Profile (executive officer only).
  assert.equal((await req('/v1/ritual-ops/materials', lead.a, { seva: x.S.rudra.id, ingredient: ingredient.id, perPerformance: '2' })).status, 403);
  await w.ok(req('/v1/ritual-ops/materials', officer.a, { seva: x.S.rudra.id, ingredient: ingredient.id, perPerformance: '2' }), 200);
  const tomorrow = await x.once({ date: '2027-01-11', start: '07:00' });
  const nextWeek = await x.once({ date: '2027-01-17', start: '07:00' });
  const issue = (occurrence: string, fields: Record<string, unknown> = {}, who = keeper.a) => req('/v1/ritual-ops/materials/issue', who, { requestKey: w.next('rmi'), occurrence, ingredient: ingredient.id, storesLot: camphorLot.id, quantity: '2', ...fields });
  assert.equal((await issue(nextWeek.id)).json().error, 'too_early_to_issue');
  assert.equal((await issue(tomorrow.id, { ingredient: other.id, storesLot: gheeLot.id })).json().error, 'material_not_in_profile');
  assert.equal((await issue(tomorrow.id, { storesLot: gheeLot.id })).json().error, 'stores_lot_item_mismatch');
  assert.equal((await issue(tomorrow.id, {}, keeper.b)).status, 403);
  assert.equal((await issue(tomorrow.id, {}, lead.a)).status, 403);
  const first = (await w.ok(issue(tomorrow.id))).issue;
  assert.equal(first.overStandard, false);
  assert.equal((await issue(tomorrow.id, { quantity: '3' })).json().error, 'note_required_over_standard');
  const over = (await w.ok(issue(tomorrow.id, { quantity: '3', note: 'Extra camphor for the aarti (synthetic)' }))).issue;
  assert.equal(over.overStandard, true);
  assert.equal((await issue(tomorrow.id, { quantity: '9', note: 'Too much (synthetic)' })).json().error, 'insufficient_stores_stock');
  const l = (await store.get('storesLots', camphorLot.id))!;
  assert.deepEqual([l.onHand, l.issuedQty, l.ritualIssuedQty, l.ritualIssues!.length], [5, 0, 5, 2]);
  assert.equal(reconcileLot(l, null, []).ok, true, 'accepted = on hand + issued + ritual issued + returned');
  const ov = await x.ops(officer.a);
  const f = ov.forecast.find((r: { name: string }) => r.name === ingredient.name);
  assert.deepEqual([f.rituals, f.required, f.issued, f.onHand], [2, 4, 5, 5]);

  // Promised versus performed for 10 to 20 January: one fulfilled, one cancelled, one missed (past the CR-7 window), one upcoming.
  assert.equal((await x.assign(tomorrow.id, demoPriest)).status, 200);
  const cancelled = await x.once({ seva: x.S.archane.id, date: '2027-01-12', start: '09:00' });
  await w.ok(x.cancel(cancelled.id, { category: 'priest-unavailable', reason: 'Priest on leave (synthetic)' }), 200);
  const missed = await x.once({ seva: x.S.archane.id, date: '2027-01-11', start: '15:00' });
  h.advance(21 * 3_600_000 + 10 * 60_000); h.resetSessions(); w.minute();
  assert.equal((await x.fulfil(tomorrow.id, {}, await h.signIn(demoPriest, 'ritual-worker@temple-a'))).status, 200);
  h.advance(8 * 86_400_000); h.resetSessions(); w.minute();
  const leadA = await h.signIn(demoLogin, 'ritual-lead@temple-a');
  const r = (await req('/v1/ritual-ops/report?from=2027-01-10&to=2027-01-20', leadA)).json();
  const rudra = r.sevaRows.find((s: { itemName: string }) => s.itemName === x.S.rudra.name), archane = r.sevaRows.find((s: { itemName: string }) => s.itemName === x.S.archane.name);
  assert.deepEqual([rudra.promised, rudra.fulfilled, rudra.overdue, rudra.missed, rudra.upcoming], [2, 1, 1, 0, 0], 'the 17 January ritual is unrecorded but still inside the CR-7 recording window');
  assert.deepEqual([archane.promised, archane.cancelled, archane.missed, archane.cancelledBy], [2, 1, 1, { 'priest-unavailable': 1 }]);
  assert.equal(r.totals.rate, Math.round(1000 / 4) / 10);
  assert.match(r.csv, /^section,seva_or_endowment,promised/);
  assert.equal((await req('/v1/ritual-ops/report?from=2027-01-01&to=2027-12-31', leadA)).json().error, 'window_too_long');
  // The CSV download is an attachment; formula-like cells are neutralised.
  const csv = await h.raw('/temple/ritual-operations/report.csv?from=2027-01-10&to=2027-01-20', leadA);
  assert.equal(csv.status, 200);
  assert.match(String(csv.headers['content-disposition']), /attachment; filename="rituals-promised-performed-2027-01-10-2027-01-20.csv"/);
  // Ministry: counts per temple in scope, no priests or donors; a district-2 reader does not see temple A.
  const min1 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1'), min2 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-2');
  const m = (await req('/v1/ministry/ritual-ops?from=2027-01-10&to=2027-01-20', min1)).json();
  const rowA = m.rows.find((row: { temple: { id: string } }) => row.temple.id === A);
  assert.deepEqual([rowA.totals.promised, rowA.totals.fulfilled, rowA.totals.overdue, rowA.totals.missed], [4, 1, 1, 1]);
  assert.equal(JSON.stringify(m).includes(demoPriest), false);
  assert.equal((await req('/v1/ministry/ritual-ops', min2)).json().rows.some((row: { temple: { id: string } }) => row.temple.id === A), false);
  assert.equal((await req('/v1/ministry/ritual-ops', leadA)).status, 403);
  void missed;
});

test('RX rules: validation, synthetic fixtures labelled and never production policy; production refuses every ritual-operations write', async () => {
  assert.ok('error' in ritualOpsFamily.validate('RX-1', { windowMinMinutes: 3 }));
  assert.ok('error' in ritualOpsFamily.validate('RX-1', { windowMinMinutes: 17 }), 'five-minute steps');
  assert.ok('error' in ritualOpsFamily.validate('RX-2', { maxRateRupees: 0 }));
  const synthetic = ritualOpsFamily.settings([{ rule: 'RX-1', version: 1, status: 'approved', synthetic: true, parameters: { windowsAllowed: false } }], true);
  assert.equal(synthetic.settings.windowsAllowed, true, 'production ignores synthetic approvals');
  assert.equal(synthetic.productionReady, false);
  // Through the Ministry approval path (synthetic fixture): RX-1 turns windows off for district 1.
  const x = await world();
  await x.rule('RX-1', { windowsAllowed: false });
  const r = await x.req('/v1/ritual-ops/windows', x.officer.a, { requestKey: x.w.next('win'), day: '2027-01-12', from: '06:00', to: '09:00', category: 'grahana', reason: 'Grahana (synthetic)' });
  assert.equal(r.json().error, 'windows_not_allowed');
  assert.equal((await x.ops(x.officer.a)).rules['RX-1'].state, 'approved-synthetic-fixture');
  // Production: refused while any RX rule is undecided by the department.
  const evidence = memoryEvidence();
  const registry = memoryRegistry(evidence, fixtureTemples());
  const store = memoryHospitality(evidence, registry.serial);
  const [A] = temples;
  const actors: Record<string, unknown> = { officer: { personId: 'syn-officer', assignment: assignmentFor('executive-officer', A), synthetic: true } };
  const prod = makeHospitalityServices(store, { activeActor: async (s: string) => actors[s] as never }, { registry, production: true });
  await assert.rejects(prod.ritualOps.declareWindow('officer', { requestKey: 'prod-gate-key-0001', day: '2027-01-12', from: '06:00', to: '09:00', category: 'grahana', reason: 'Synthetic production check' }),
    (e: Error) => e.message === 'ritual_ops_rules_pending');
  assert.ok((await evidence.all()).some(e => e.reason === 'ritual_ops_rules_pending'));
});
