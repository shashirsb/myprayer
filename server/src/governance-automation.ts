// Governance automation (Module 17, pre-GCP batch 7):
//   M17-01  automatic budget actuals: the accountant maps each line of an approved budget to account codes; posted journal entries of the temple
//           within the budget period then become actuals on that line (net debits), once per entry and line, by the sweep or on request.
//           Governance evidence-to-mart reconciliation: the temple's governance and staffing events are compared with the reporting mart
//           (ClickHouse in deployment, the local mart in development) and each run is kept with its result.
//   M17-02  court-order holds (GA-4): a stayed court order linked to a record holds it in the module where it is changed (src/court-holds.ts).
//   M17-03  payroll receiver reconciliation: an issued payroll export is sent to the receiver (a local simulator; none in production), its
//           acknowledgement is reconciled row by row and in total, and exceptions are resolved by a finance approver other than the sender.
// Rules GA-1 … GA-4 (src/governance-automation-policy.ts) are proposed values; production refuses these writes until the department decides.
import { ownCase } from './roles.ts';
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import type { EvidenceEvent } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { heldRecords } from './court-holds.ts';
import { governanceAutomationFamily } from './governance-automation-policy.ts';
import type { GovernanceAutomationSettings } from './governance-automation-policy.ts';
import { Refusal, hospitalityCore, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { GovActualMap, GovMartRun, HospitalityJournalEntry, HospitalityStore, HospitalityTx, PayrollTransmission, StaffBudget, StaffPayrollExport } from './hospitality-store.ts';
import { staffingPermissions as SP } from './staffing.ts';
import { istDay } from './settlement.ts';

export type MartRowLike = Record<string, string | number | null>;
export type PayrollAck = { receiverRef: string; accepted: string[]; rejected: { code: string; reason: string }[]; totals: { workers: number; minutes: number } };
export type PayrollReceiver = { simulated: true; send(file: { number: string; fingerprint: string; csv: string }): Promise<PayrollAck> };
// Local payroll receiver: parses the synthetic CSV and acknowledges it. Scriptable: 'fail' (transient error), 'reject:<code>' (rejects a row),
// 'drop:<code>' (omits a row from the acknowledgement), 'totals' (reports wrong totals).
export function payrollReceiverSimulator() {
  const script: string[] = [];
  let seq = 0;
  const received: { number: string; receiverRef: string }[] = [];
  return {
    simulated: true as const, received,
    script(...steps: string[]) { script.push(...steps); },
    async send(file: { number: string; fingerprint: string; csv: string }): Promise<PayrollAck> {
      const steps: string[] = [];
      while (script.length && script[0] !== 'next') steps.push(script.shift()!);
      if (script[0] === 'next') script.shift();
      if (steps.includes('fail')) { const rest = steps.filter(s => s !== 'fail'); if (rest.length) script.unshift(...rest, 'next'); throw new Error('receiver_unavailable'); }
      const rows = file.csv.split('\n').filter(l => l && !l.startsWith('#') && !l.startsWith('code,') && !l.startsWith('TOTAL'));
      const codes = rows.map(l => l.split(',')[0]);
      const minutesOf = (l: string) => { const m = /,(\d+),"[^"]*"$/.exec(l); return m ? Number(m[1]) : 0; };
      const rejected = steps.filter(s => s.startsWith('reject:')).map(s => ({ code: s.slice(7), reason: 'synthetic_bank_account_invalid' }));
      const dropped = new Set(steps.filter(s => s.startsWith('drop:')).map(s => s.slice(5)));
      const accepted = codes.filter(c => !rejected.some(r => r.code === c) && !dropped.has(c));
      const totals = { workers: accepted.length + rejected.length, minutes: rows.filter(l => accepted.includes(l.split(',')[0])).reduce((n, l) => n + minutesOf(l), 0) + (steps.includes('totals') ? 60 : 0) };
      const receiverRef = 'SIM-PAY-' + String(++seq).padStart(5, '0');
      received.push({ number: file.number, receiverRef });
      return { receiverRef, accepted, rejected, totals };
    },
  };
}

const journalKinds = ['journal', 'amenityJournal', 'estateJournal', 'instJournal', 'heritageJournal'] as const;
const accountPattern = /^[0-9A-Z][0-9A-Z-]{2,23}$/;
const govAction = (a: string) => a.startsWith('governance.') || a.startsWith('staffing.') || a.startsWith('governance-automation.');

export function makeGovernanceAutomation(store: HospitalityStore, access: FundAccess, options: HospitalityOptions & {
  evidenceLog?: { all(): Promise<EvidenceEvent[]> }; mart?: { rows(): Promise<MartRowLike[]> }; receiver?: PayrollReceiver;
}) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, readAs, synthetic } = core;
  const production = !!options.production;
  const receiver = production ? undefined : options.receiver;
  const templeOf = async (op: Operation) => {
    const id = op.actor.assignment?.institution;
    const t = id ? await options.registry.temple(id) : null;
    if (!t) return refuse(op, op.actor.assignment ? 'permission_denied' : 'assignment_required', 403);
    return t;
  };
  const settingsOf = async (institution: string) => {
    const t = await options.registry.temple(institution);
    return governanceAutomationFamily.forDistrict(store, t?.stateScope ?? '', t?.jurisdiction ?? '', production);
  };
  async function gate(op: Operation, place: Place, record?: string) {
    const s = await settingsOf(place.id);
    if (production && !s.productionReady) return refuse(op, 'governance_automation_rules_pending', 409, place, record, { missing: s.missing.join(',') });
    return s.settings as GovernanceAutomationSettings;
  }
  const placeOfT = (t: { id: string; jurisdiction: string }): Place => ({ id: t.id, jurisdiction: t.jurisdiction });
  const readExtra = (op: Operation) => ({ ...readAs(op), ...ownCase(op.actor.assignment) });
  const readers = [...SP.read, 'audit.read'];
  const isReader = (op: Operation, place: Place) => readers.some(p => can(op, p, place, readExtra(op)));
  const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });

  // ---- M17-01 automatic actuals. ----
  // Map: "LINE=ACC1,ACC2; LINE2=ACC3" (or lines of the same form). Only lines of the approved budget; account codes as in the journals.
  async function setActualMap(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'governance-automation.actuals.map');
    const temple = await templeOf(op);
    const place = placeOfT(temple);
    await require(op, [SP.payroll], place, temple.id);
    await gate(op, place, temple.id);
    const b = typeof body.budget === 'string' && uuidPattern.test(body.budget) ? await store.get('staffBudgets', body.budget) : null;
    if (!b || b.institution !== temple.id) return refuse(op, 'budget_not_found', 404, place);
    if (b.status !== 'approved') return refuse(op, 'budget_not_approved', 409, place, b.id, { status: b.status });
    const map: GovActualMap['map'] = [];
    for (const part of String(body.map ?? '').split(/[;\n]/).map(x => x.trim()).filter(Boolean)) {
      const [code, accts] = part.split('=').map(x => x.trim());
      const accounts = (accts ?? '').split(',').map(x => x.trim().toUpperCase()).filter(Boolean);
      if (!b.lines.some(l => l.code === code?.toUpperCase()) || !accounts.length || accounts.some(a => !accountPattern.test(a)) || map.some(m => m.code === code.toUpperCase())) return refuse(op, 'invalid_actual_map', 400, place, b.id);
      map.push({ code: code.toUpperCase(), accounts });
    }
    if (!map.length) return refuse(op, 'invalid_actual_map', 400, place, b.id);
    const claimed = new Map<string, string>();
    for (const m of map) for (const a of m.accounts) { if (claimed.has(a)) return refuse(op, 'account_mapped_twice', 400, place, b.id, { account: a }); claimed.set(a, m.code); }
    return guarded(op, place, b.id, async tx => {
      const at = tx.now().toISOString();
      const prev = await tx.get('govActualMaps', b.id);
      const doc: GovActualMap = { key: b.id, budgetId: b.id, budgetNumber: b.number, institution: b.institution, jurisdiction: b.jurisdiction, map, setBy: op.actor.personId, setAt: at, version: (prev?.version ?? 0) + 1, ...synthetic(op) };
      if (prev) { if (!await tx.update('govActualMaps', b.id, { version: prev.version }, doc)) throw new Refusal('map_changed', 409); }
      else if (await tx.insert('govActualMaps', doc) === 'duplicate') throw new Refusal('map_changed', 409);
      await tx.append(event(op, 'allowed', place, b.id, { budget: b.id, budgetNumber: b.number, lines: map.length, accounts: map.reduce((n, m) => n + m.accounts.length, 0), version: doc.version }));
      return { map: doc };
    });
  }
  // Collects the journal actuals of one budget (system work; idempotent). Returns the actuals added.
  async function collect(budgetId: string, by = 'system:governance-automation') {
    const b = await store.get('staffBudgets', budgetId);
    const m = await store.get('govActualMaps', budgetId);
    if (!b || !m || b.status !== 'approved') return 0;
    const s = (await settingsOf(b.institution)).settings as GovernanceAutomationSettings;
    if (!s.autoActuals) return 0;
    const byAccount = new Map(m.map.flatMap(x => x.accounts.map(a => [a, x.code] as const)));
    const found: { code: string; amountMinor: number; reference: string }[] = [];
    for (const kind of journalKinds.filter(k => s.actualJournals.includes(k))) {
      for (const e of await store.find(kind, { institution: b.institution }, 20000) as HospitalityJournalEntry[]) {
        if (e.businessDay < b.periodFrom || e.businessDay > b.periodTo) continue;
        const perLine = new Map<string, number>();
        for (const l of e.lines) { const code = byAccount.get(l.account.toUpperCase()); if (code) perLine.set(code, (perLine.get(code) ?? 0) + l.debitMinor - l.creditMinor); }
        for (const [code, amount] of perLine) if (amount !== 0) found.push({ code, amountMinor: amount, reference: kind + ':' + e.id });
      }
    }
    if (!found.length) return 0;
    return store.transact(async tx => {
      const fresh = (await tx.get('staffBudgets', b.id))!;
      const add = found.filter(f => !fresh.actuals.some(a => a.source === 'journal-auto' && a.reference === f.reference && a.code === f.code));
      if (!add.length || fresh.status !== 'approved') return 0;
      const at = tx.now().toISOString();
      const actuals = [...fresh.actuals, ...add.map(f => ({ code: f.code, amountMinor: f.amountMinor, source: 'journal-auto', reference: f.reference, by, at }))];
      if (!await tx.update('staffBudgets', b.id, { version: fresh.version }, { actuals, version: fresh.version + 1, history: [...fresh.history, entry(by, at, 'actuals_collected', { added: add.length })] })) return 0;
      await tx.append({ actor: by, actorType: 'service', action: 'governance-automation.actuals.collect', outcome: 'allowed', institution: b.institution, jurisdiction: b.jurisdiction, record: b.id, correlation: randomUUID(), at: tx.now(),
        policyVersion: 'governance-ga-v1', detail: { budgetNumber: b.number, added: add.length, amountMinor: add.reduce((n, f) => n + f.amountMinor, 0) } } as never);
      return add.length;
    });
  }
  async function collectNow(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'governance-automation.actuals.collect');
    const temple = await templeOf(op);
    const place = placeOfT(temple);
    await require(op, [SP.payroll], place, temple.id);
    await gate(op, place, temple.id);
    const b = typeof body.budget === 'string' && uuidPattern.test(body.budget) ? await store.get('staffBudgets', body.budget) : null;
    if (!b || b.institution !== temple.id) return refuse(op, 'budget_not_found', 404, place);
    if (!await store.get('govActualMaps', b.id)) return refuse(op, 'actual_map_required', 409, place, b.id);
    const added = await collect(b.id, op.actor.personId);
    await store.record(event(op, 'allowed', place, b.id, { budgetNumber: b.number, added }));
    return { added, budget: (await store.get('staffBudgets', b.id))! };
  }

  // ---- M17-01 governance evidence ↔ mart reconciliation. ----
  async function reconcileMart(session: string) {
    const op = await operation(session, 'governance-automation.mart.reconcile');
    const temple = await templeOf(op);
    const place = placeOfT(temple);
    if (!['audit.read', SP.payrollApprove, SP.payroll].some(p => can(op, p, place, readExtra(op)))) return refuse(op, 'permission_denied', 403, place, temple.id);
    const s = await gate(op, place, temple.id);
    if (!options.evidenceLog || !options.mart) return refuse(op, 'mart_unavailable', 503, place, temple.id);
    let rows: MartRowLike[];
    try { rows = await options.mart.rows(); } catch { return refuse(op, 'mart_unavailable', 503, place, temple.id); }
    const events = (await options.evidenceLog.all()).filter(e => e.institution === temple.id && govAction(e.action));
    const byId = new Map(rows.map(r => [String(r.event_id), String(r.hash)]));
    const missing = events.filter(e => !byId.has(e.id)).map(e => e.seq);
    const altered = events.filter(e => byId.has(e.id) && byId.get(e.id) !== e.hash).map(e => e.seq);
    const run: GovMartRun = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, at: op.at.toISOString(), by: op.actor.personId, events: events.length, missing: missing.length, altered: altered.length,
      missingSeqs: missing.slice(0, 50), alteredSeqs: altered.slice(0, 50), status: missing.length + altered.length > s.martToleranceEvents ? 'exception' : 'consistent', ...synthetic(op) };
    await guarded(op, place, temple.id, async tx => {
      await tx.insert('govMartRuns', run);
      await tx.append(event(op, run.status === 'consistent' ? 'allowed' : 'denied', place, run.id, { events: run.events, missing: run.missing, altered: run.altered, status: run.status }));
    });
    return { run };
  }

  // ---- M17-03 payroll receiver reconciliation. ----
  function reconcileAck(p: StaffPayrollExport, ack: PayrollAck, s: GovernanceAutomationSettings) {
    const codes = new Set(p.rows.map(r => r.code));
    const mismatches: PayrollTransmission['mismatches'] = [];
    for (const r of ack.rejected) mismatches.push({ kind: 'row_rejected', code: r.code, detail: r.reason.slice(0, 80) });
    for (const r of p.rows) if (!ack.accepted.includes(r.code) && !ack.rejected.some(x => x.code === r.code)) mismatches.push({ kind: 'row_missing', code: r.code, detail: 'not in acknowledgement' });
    for (const c of [...ack.accepted, ...ack.rejected.map(r => r.code)]) if (!codes.has(c)) mismatches.push({ kind: 'row_unknown', code: c.slice(0, 32), detail: 'not in export' });
    const acceptedMinutes = p.rows.filter(r => ack.accepted.includes(r.code)).reduce((n, r) => n + r.minutes, 0);
    if (s.receiverTotalsMustMatch && (ack.totals.minutes !== acceptedMinutes || ack.totals.workers !== ack.accepted.length + ack.rejected.length))
      mismatches.push({ kind: 'totals_mismatch', detail: `receiver ${ack.totals.workers} workers / ${ack.totals.minutes} min; export accepted ${acceptedMinutes} min` });
    return mismatches;
  }
  async function sendPayroll(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'governance-automation.payroll.send');
    const temple = await templeOf(op);
    const place = placeOfT(temple);
    await require(op, [SP.payroll], place, temple.id);
    const s = await gate(op, place, temple.id);
    const p = typeof body.payroll === 'string' && uuidPattern.test(body.payroll) ? await store.get('staffPayroll', body.payroll) : null;
    if (!p || p.institution !== temple.id) return refuse(op, 'payroll_not_found', 404, place);
    if (p.status !== 'issued' || !p.csv) return refuse(op, 'payroll_not_issued', 409, place, p.id);
    if (!receiver) return refuse(op, 'payroll_receiver_not_configured', 409, place, p.id);
    const prior = (await store.find('payrollTransmissions', { payrollId: p.id }, 1))[0];
    if (prior && prior.status !== 'failed') return { transmission: prior, replayed: true };
    if (prior && prior.attempts >= s.receiverMaxAttempts) return refuse(op, 'receiver_attempts_exhausted', 409, place, p.id, { attempts: prior.attempts });
    let ack: PayrollAck | null = null, error = '';
    try { ack = await receiver.send({ number: p.number, fingerprint: p.fingerprint, csv: p.csv }); } catch (e) { error = (e as Error).message.slice(0, 80); }
    const mismatches = ack ? reconcileAck(p, ack, s) : [];
    return guarded(op, place, p.id, async tx => {
      const at = tx.now().toISOString();
      const fresh = (await tx.find('payrollTransmissions', { payrollId: p.id }))[0];
      const base: PayrollTransmission = fresh ?? { id: randomUUID(), institution: p.institution, jurisdiction: p.jurisdiction, payrollId: p.id, payrollNumber: p.number, fingerprint: p.fingerprint, status: 'failed', attempts: 0,
        sentBy: op.actor.personId, sentAt: at, mismatches: [], simulated: true, ...synthetic(op) };
      const next: PayrollTransmission = { ...base, attempts: base.attempts + 1, sentBy: op.actor.personId, sentAt: at,
        ...(ack ? { status: mismatches.length ? 'exception' as const : 'reconciled' as const, receiverRef: ack.receiverRef, ack: { accepted: ack.accepted.length, rejected: ack.rejected.length, workers: ack.totals.workers, minutes: ack.totals.minutes }, mismatches } : { status: 'failed' as const, lastError: error }) };
      if (fresh) { if (!await tx.update('payrollTransmissions', fresh.id, { attempts: fresh.attempts, status: 'failed' }, next)) throw new Refusal('transmission_changed', 409); }
      else if (await tx.insert('payrollTransmissions', next) === 'duplicate') throw new Refusal('transmission_changed', 409);
      await tx.append(event(op, ack ? 'allowed' : 'denied', place, p.id, { payrollNumber: p.number, attempt: next.attempts, status: next.status, ...(ack ? { receiverRef: ack.receiverRef, accepted: ack.accepted.length, rejected: ack.rejected.length, mismatches: mismatches.length } : { error }), simulated: true }));
      return { transmission: next, replayed: false };
    });
  }
  async function resolvePayroll(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'governance-automation.payroll.resolve');
    const t = typeof body.transmission === 'string' && uuidPattern.test(body.transmission) ? await store.get('payrollTransmissions', body.transmission) : null;
    const place = t ? { id: t.institution, jurisdiction: t.jurisdiction } : undefined;
    const s = t ? (await settingsOf(t.institution)).settings as GovernanceAutomationSettings : null;
    await require(op, [SP.payrollApprove], place ?? null, t?.id, t && s?.rejectedRowsNeedApprover ? { initiatorPersonId: t.sentBy, amountMinor: 0 } : { amountMinor: 0 });
    await gate(op, place!, t!.id);
    if (s!.rejectedRowsNeedApprover && t!.sentBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, t!.id);
    const note = text(body.note, 10, 500);
    if (!note) return refuse(op, 'note_required', 400, place, t!.id);
    if (t!.status !== 'exception') return refuse(op, 'invalid_transmission_state', 409, place, t!.id, { status: t!.status });
    return guarded(op, place, t!.id, async tx => {
      const resolution = { by: op.actor.personId, at: tx.now().toISOString(), note: note! };
      if (!await tx.update('payrollTransmissions', t!.id, { status: 'exception' }, { status: 'resolved', resolution })) throw new Refusal('invalid_transmission_state', 409);
      await tx.append(event(op, 'allowed', place, t!.id, { payrollNumber: t!.payrollNumber, mismatches: t!.mismatches.length, sentBy: t!.sentBy, note: redactText(note!, 300) }));
      return { transmission: { ...t!, status: 'resolved' as const, resolution } };
    });
  }

  async function overview(session: string) {
    const op = await operation(session, 'governance-automation.read');
    const temple = await templeOf(op);
    const place = placeOfT(temple);
    if (!isReader(op, place)) return refuse(op, 'permission_denied', 403, place, temple.id);
    const eff = await settingsOf(temple.id);
    const budgets = (await store.find('staffBudgets', { institution: temple.id }, 500)).filter((b: StaffBudget) => b.status === 'approved');
    const maps = await store.find('govActualMaps', { institution: temple.id }, 500);
    const finance = can(op, SP.payroll, place) || can(op, SP.payrollApprove, place, readAs(op));
    const view = {
      temple: { id: temple.id, name: temple.name }, today: istDay(op.at), settings: eff.settings as GovernanceAutomationSettings, sources: eff.sources, missing: eff.missing, productionReady: eff.productionReady, me: op.actor.personId,
      budgets: budgets.map(b => {
        const auto = b.actuals.filter(a => a.source === 'journal-auto');
        return { id: b.id, number: b.number, period: b.period, from: b.periodFrom, to: b.periodTo, totalMinor: b.totalMinor, map: maps.find(m => m.budgetId === b.id)?.map ?? null,
          lines: b.lines.map(l => ({ ...l, autoMinor: auto.filter(a => a.code === l.code).reduce((n, a) => n + a.amountMinor, 0), actualMinor: b.actuals.filter(a => a.code === l.code).reduce((n, a) => n + a.amountMinor, 0) })), autoEntries: auto.length };
      }),
      martRuns: (await store.find('govMartRuns', { institution: temple.id }, 500)).sort((x, y) => y.at.localeCompare(x.at)).slice(0, 20),
      payroll: finance ? (await store.find('staffPayroll', { institution: temple.id }, 500)).filter(p => p.status === 'issued').map(({ csv: _c, rows: _r, ...p }) => { void _c; void _r; return p; }) : [],
      transmissions: finance ? await store.find('payrollTransmissions', { institution: temple.id }, 500) : [],
      can: { map: can(op, SP.payroll, place), send: can(op, SP.payroll, place) && !!receiver, resolve: can(op, SP.payrollApprove, place, readAs(op)), reconcile: ['audit.read', 'policy.approve', SP.payroll].some(p => can(op, p, place, readExtra(op))) },
      holds: await heldRecords(store, temple.id),
      receiver: receiver ? 'simulator' : 'none', mart: options.mart ? 'configured' : 'none',
    };
    await store.record(event(op, 'allowed', place, temple.id, { budgets: view.budgets.length, martRuns: view.martRuns.length }));
    return view;
  }
  async function sweep() {
    let added = 0;
    for (const m of await store.find('govActualMaps', {}, 5000)) added += await collect(m.budgetId);
    return { actualsAdded: added };
  }
  return { setActualMap, collectNow, collect, reconcileMart, sendPayroll, resolvePayroll, overview, sweep };
}
export type GovernanceAutomation = ReturnType<typeof makeGovernanceAutomation>;
