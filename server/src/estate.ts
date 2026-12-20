import { itmsIdentity } from './temple-profile.ts';
// Temple property and lease revenue (module 9, first slice): a temple-owned property register, leases activated only by an independent
// authorised approver, monthly rent demands raised exactly once per lease and period, manual or synthetic rent receipts allocated to a demand
// (part payments allowed, never more than what is outstanding), and a reconciliation of amounts demanded, received, outstanding and overdue
// against the receipt trail and the journal:
//     property ──► lease proposed ──► lease approved (approver ≠ proposer, authority instrument) ──► demand per month ──► receipt(s) ──► reconciled
// Rules are enforced here, on the server, with the Identity & Access role decision on the record's own temple. Every allowed and refused
// action writes an evidence event on the shared chain (forwarded through the outbox to the reporting mart), carrying the property, lease,
// demand and receipt identifiers that link them. Each demand and receipt posts one balanced journal entry in the same transaction (demo
// account codes, FX-1). No live payment, auction, legal execution or eviction happens here.
import { createHash, randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import { estatePending, estatePolicy } from './estate-policy.ts';
import { estateFamily } from './estate-rules.ts';
import { redactText } from './evidence.ts';
import type { EvidenceEvent } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import { trialBalance } from './hospitality-accounts.ts';
import { Refusal, Retry, addDays, daysBetween, hospitalityCore, keyPattern, refPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { EstateProperty, EstateRecord, HospitalityJournalEntry, HospitalityTx, HospitalityStore, Lease, LeasePeriod, RentDemand, RentReceipt } from './hospitality-store.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions } from './roles.ts';
import { istDay } from './settlement.ts';
import { estateHold } from './court-holds.ts';
import { upiAmountCheck } from './upi-collect.ts';

export type EstateOptions = HospitalityOptions & { evidenceLog?: { all(): Promise<EvidenceEvent[]> } };
type AccountKey = keyof typeof estatePolicy.accounts;

const P = estatePolicy.permissions;
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const referencePattern = /^[A-Za-z0-9][A-Za-z0-9 /._#-]{1,39}$/;
const monthPattern = /^(\d{4})-(0[1-9]|1[0-2])$/;
const phonePattern = /^[6-9]\d{9}$/;
const kinds = new Map(estatePolicy.kinds);
const modes = new Map(estatePolicy.receiptModes);
const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
const policyRef = { version: estatePolicy.version, source: estatePolicy.source };
const intOf = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) ? v : typeof v === 'string' && /^\d{1,4}$/.test(v.trim()) ? Number(v.trim()) : null;

// Month arithmetic on 'YYYY-MM' strings.
export const addMonths = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String(total % 12 + 1).padStart(2, '0')}`;
};
export const monthOf = (day: string) => day.slice(0, 7);
export function leaseSchedule(startMonth: string, termMonths: number, dueDay: number): LeasePeriod[] {
  return Array.from({ length: termMonths }, (_, i) => { const period = addMonths(startMonth, i); return { period, dueOn: `${period}-${String(dueDay).padStart(2, '0')}` }; });
}

// Arrears state of one demand on an IST day: outstanding amount, overdue from the day after the due date (plus grace, LR-6), days past due.
export function demandState(d: Pick<RentDemand, 'amountMinor' | 'receivedMinor' | 'dueOn'>, today: string) {
  const outstandingMinor = d.amountMinor - d.receivedMinor;
  const daysPastDue = Math.max(0, daysBetween(addDays(d.dueOn, estatePolicy.graceDays), today));
  return { outstandingMinor, overdue: outstandingMinor > 0 && daysPastDue > 0, daysPastDue: outstandingMinor > 0 ? daysPastDue : 0 };
}

// Reconciliation of demands against the receipt trail and the journal (per temple, or per lease when given one lease's records).
// `extra` carries money that sits beside rent (pre-GCP batch 5): charges still receivable, and cash or bank movements that are not rent receipts
// (deposits held, charges paid, deposit refunds) less rent settled from a deposit rather than paid in cash. Callers compute it from src/estate-lifecycle.ts records.
export type ReconcileExtra = { receivableMinor: number; cashMinor: number; depositLiabilityMinor?: number };
export function reconcile(demands: RentDemand[], receipts: RentReceipt[], journal: HospitalityJournalEntry[], today: string, extra: ReconcileExtra = { receivableMinor: 0, cashMinor: 0 }) {
  const A = estatePolicy.accounts;
  const exceptions: { kind: string; ref: string; detail: string }[] = [];
  const byDemand = new Map<string, RentReceipt[]>();
  for (const r of receipts) byDemand.set(r.demandId, [...(byDemand.get(r.demandId) ?? []), r]);
  const demandIds = new Set(demands.map(d => d.id));
  for (const r of receipts) if (!demandIds.has(r.demandId)) exceptions.push({ kind: 'receipt_without_demand', ref: r.number, detail: 'Receipt allocated to a demand that is not in this set' });
  const ageing = estatePolicy.ageing.map(([from, to]) => ({ label: to === Infinity ? `over ${from - 1} days` : `${from}–${to} days`, from, to, amountMinor: 0, demands: 0 }));
  let demandedMinor = 0, allocatedMinor = 0, overdueMinor = 0, overdueDemands = 0, oldestDaysPastDue = 0;
  const journalKeys = new Set(journal.map(e => e.sourceKey));
  for (const d of demands) {
    const trail = (byDemand.get(d.id) ?? []).reduce((s, r) => s + r.amountMinor, 0);
    demandedMinor += d.amountMinor; allocatedMinor += d.receivedMinor;
    if (trail !== d.receivedMinor) exceptions.push({ kind: 'receipts_do_not_match_demand', ref: d.number, detail: `receipts ${trail} ≠ received ${d.receivedMinor} (paise)` });
    if (d.receivedMinor > d.amountMinor) exceptions.push({ kind: 'over_allocated', ref: d.number, detail: `received ${d.receivedMinor} > demanded ${d.amountMinor} (paise)` });
    const expected = d.receivedMinor === 0 ? 'open' : d.receivedMinor >= d.amountMinor ? 'paid' : 'part_paid';
    if (d.status !== expected) exceptions.push({ kind: 'status_mismatch', ref: d.number, detail: `${d.status} ≠ ${expected}` });
    if (!journalKeys.has('rent-demand|' + d.id)) exceptions.push({ kind: 'demand_not_posted', ref: d.number, detail: 'No journal entry for this demand' });
    const s = demandState(d, today);
    if (s.overdue) {
      overdueMinor += s.outstandingMinor; overdueDemands++; oldestDaysPastDue = Math.max(oldestDaysPastDue, s.daysPastDue);
      const bucket = ageing.find(b => s.daysPastDue >= b.from && s.daysPastDue <= b.to)!;
      bucket.amountMinor += s.outstandingMinor; bucket.demands++;
    }
  }
  for (const r of receipts) if (!journalKeys.has('rent-receipt|' + r.id)) exceptions.push({ kind: 'receipt_not_posted', ref: r.number, detail: 'No journal entry for this receipt' });
  const receivedMinor = receipts.reduce((s, r) => s + r.amountMinor, 0);
  const tb = trialBalance(journal);
  const balance = (code: string) => tb.rows.find(r => r.account === code)?.balanceMinor ?? 0;
  const books = { receivableMinor: balance(A.rentReceivable.code), incomeMinor: 0 - balance(A.rentIncome.code) || 0, cashAndBankMinor: balance(A.cashOnHand.code) + balance(A.bank.code), balanced: tb.balanced,
    depositsHeldMinor: 0 - balance(A.depositLiability.code) || 0, taxPayableMinor: 0 - balance(A.taxPayable.code) || 0, lateFeeIncomeMinor: 0 - balance(A.lateFeeIncome.code) || 0 };
  const outstandingMinor = demandedMinor - receivedMinor;
  if (allocatedMinor !== receivedMinor) exceptions.push({ kind: 'allocation_mismatch', ref: 'total', detail: `allocated ${allocatedMinor} ≠ receipts ${receivedMinor} (paise)` });
  if (books.receivableMinor !== outstandingMinor + extra.receivableMinor) exceptions.push({ kind: 'receivable_mismatch', ref: A.rentReceivable.code, detail: `journal ${books.receivableMinor} ≠ outstanding ${outstandingMinor + extra.receivableMinor} (paise)` });
  if (extra.depositLiabilityMinor !== undefined && books.depositsHeldMinor !== extra.depositLiabilityMinor) exceptions.push({ kind: 'deposit_mismatch', ref: A.depositLiability.code, detail: `journal ${books.depositsHeldMinor} ≠ deposits held ${extra.depositLiabilityMinor} (paise)` });
  if (books.incomeMinor !== demandedMinor) exceptions.push({ kind: 'income_mismatch', ref: A.rentIncome.code, detail: `journal ${books.incomeMinor} ≠ demanded ${demandedMinor} (paise)` });
  if (books.cashAndBankMinor !== receivedMinor + extra.cashMinor) exceptions.push({ kind: 'collection_mismatch', ref: A.cashOnHand.code + '+' + A.bank.code, detail: `journal ${books.cashAndBankMinor} ≠ receipts ${receivedMinor + extra.cashMinor} (paise)` });
  if (!books.balanced) exceptions.push({ kind: 'journal_unbalanced', ref: 'journal', detail: 'Debits and credits differ' });
  return { demands: demands.length, receipts: receipts.length, demandedMinor, receivedMinor, allocatedMinor, outstandingMinor, overdueMinor, overdueDemands, oldestDaysPastDue,
    ageing: ageing.map(({ label, amountMinor, demands }) => ({ label, amountMinor, demands })), books, exceptions, reconciled: exceptions.length === 0 };
}
export type Reconciliation = ReturnType<typeof reconcile>;
// Money beside rent, from the lifecycle records (pre-GCP batch 5): charges (late fees, sample taxes) and their payments, deposits received and
// refunded, and rent settled from a deposit at closure (deposit-adjustment receipts: rent received without cash).
export function reconcileExtra(records: EstateRecord[], receipts: RentReceipt[], leaseId?: string): ReconcileExtra {
  const mine = leaseId ? records.filter(r => r.leaseId === leaseId) : records;
  const adjusted = receipts.filter(r => r.mode === 'deposit-adjustment' && (!leaseId || r.leaseId === leaseId)).reduce((t, r) => t + r.amountMinor, 0);
  if (leaseId) return { receivableMinor: 0, cashMinor: -adjusted };
  const charges = mine.filter(r => r.type === 'charge'), deposits = mine.filter(r => r.type === 'deposit');
  const chargeDue = charges.reduce((t, c) => t + c.data.amountMinor - c.data.receivedMinor, 0), chargePaid = charges.reduce((t, c) => t + c.data.receivedMinor, 0);
  const received = deposits.reduce((t, d) => t + d.data.receivedMinor, 0), refunded = deposits.reduce((t, d) => t + d.data.refundedMinor, 0), offset = deposits.reduce((t, d) => t + d.data.adjustedMinor, 0);
  return { receivableMinor: chargeDue, cashMinor: chargePaid + received - refunded - adjusted, depositLiabilityMinor: received - refunded - offset };
}

// One balanced journal entry per business event, keyed by a source key unique per temple, in the SAME transaction as the business change.
export async function postEstateEntry(tx: HospitalityTx, base: { institution: string; jurisdiction?: string; sourceKey: string; kind: string; by: string; at: Date; refs: Record<string, string>; memo: string; synthetic?: boolean },
  lines: [AccountKey, number][]) {
  const out = lines.filter(([, v]) => v).map(([k, v]) => ({ account: estatePolicy.accounts[k].code, name: estatePolicy.accounts[k].name, debitMinor: Math.max(v, 0), creditMinor: Math.max(-v, 0) }));
  const debit = out.reduce((s, l) => s + l.debitMinor, 0), credit = out.reduce((s, l) => s + l.creditMinor, 0);
  if (debit !== credit || !debit) throw new Error('estate_ledger_unbalanced');
  const e: HospitalityJournalEntry = { id: randomUUID(), institution: base.institution, ...(base.jurisdiction ? { jurisdiction: base.jurisdiction } : {}), sourceKey: base.sourceKey, kind: base.kind,
    module: 'shared', businessDay: istDay(base.at), postedAt: base.at.toISOString(), postedBy: base.by, lines: out, totalMinor: debit, refs: base.refs, memo: base.memo,
    mapVersion: 'estate-demo-default', ...(base.synthetic ? { synthetic: true } : {}) };
  if (await tx.insert('estateJournal', e) === 'duplicate') throw new Retry();
  return e;
}

export function makeEstate(store: HospitalityStore, access: FundAccess, options: EstateOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, synthetic, readAs, reasonFor } = core;
  // M17-02 (GA-4, pre-GCP batch 11): a stayed court order linked to the property or lease holds it (src/court-holds.ts).
  async function courtHeld(op: Operation, place: Place, record: string, institution: string, refs: { property?: string[]; lease?: string[] }, facts: Record<string, string | number | boolean>) {
    const hold = await estateHold(store, await options.registry.temple(institution), !!options.production, refs);
    if (hold) return refuse(op, 'held_by_court_order', 409, place, record, { ...facts, courtOrder: hold.number, heldKind: hold.kind });
  }

  const numberFor = async (tx: HospitalityTx, institution: string, series: 'PRP' | 'LSE' | 'DMD' | 'RRC') => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'ESTATE-' + series);
    return { seq, number: `${temple?.registryCode ?? institution}/${series}/${String(seq).padStart(6, '0')}` };
  };
  const isReader = (op: Operation, place: Place) => P.read.some(p => can(op, p, place, readAs(op)));
  const approveExtra = (l: Pick<Lease, 'proposedBy' | 'rentMinor'>) => ({ initiatorPersonId: l.proposedBy, amountMinor: estatePolicy.permissions.approvalAmountLimit ? l.rentMinor : 0 });
  // The person holds lease approval and is not the proposer, but the monthly rent is above the limit on their authority order: they must be
  // shown that (and counted), not left with a card that names them and no button.
  const overLimit = (op: Operation, place: Place, l: Pick<Lease, 'status' | 'proposedBy' | 'rentMinor'>) => l.status === 'proposed' && l.proposedBy !== op.actor.personId &&
    !can(op, P.approve, place, approveExtra(l)) && can(op, P.approve, place, { initiatorPersonId: l.proposedBy, amountMinor: 0 });
  // The monthly limit on the viewer's current lease-approval order (minor units), when it has one.
  const limitOf = (op: Operation) => { const now = op.at.getTime(); const o = (op.actor.assignment?.authority ?? []).find(a => a.permission === P.approve && a.validFrom.getTime() <= now && a.validUntil.getTime() > now); return o?.maximumAmountMinor; };
  async function load<K extends 'properties' | 'leases' | 'rentDemands' | 'rentReceipts'>(kind: K, id: unknown) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get(kind, id) : null;
    return { doc, ref: typeof id === 'string' ? id.slice(0, 64) : undefined };
  }
  const propFacts = (p: Pick<EstateProperty, 'id' | 'number'>) => ({ property: p.id, propertyNumber: p.number });
  const leaseFacts = (l: Lease) => ({ lease: l.id, leaseNumber: l.number, property: l.propertyId, propertyNumber: l.propertyNumber });
  const demandFacts = (d: RentDemand) => ({ demand: d.id, demandNumber: d.number, lease: d.leaseId, leaseNumber: d.leaseNumber, property: d.propertyId, period: d.period });
  const lineageEvents = async (institution: string, ids: Set<string>) => options.evidenceLog
    ? (await options.evidenceLog.all()).filter(e => e.institution === institution && e.record && ids.has(e.record))
      .map(e => ({ seq: e.seq, at: e.at, action: e.action, outcome: e.outcome, reason: e.reason ?? null, actor: e.actor, role: e.role ?? null, record: e.record!, detail: e.detail ?? {} }))
    : null;
  const masked = (l: Lease) => ({ ...l, lessee: { ...l.lessee, ...(l.lessee.phone ? { phone: '••••••' + l.lessee.phone.slice(-4) } : {}) } });
  async function templeRecords(institution: string) {
    const [properties, leases, demands, receipts, journal, records] = await Promise.all([store.find('properties', { institution }, 20000), store.find('leases', { institution }, 20000),
      store.find('rentDemands', { institution }, 50000), store.find('rentReceipts', { institution }, 50000), store.find('estateJournal', { institution }, 100000),
      store.find('estateRecords', { institution }, 50000)]);
    return { properties, leases, demands, receipts, journal, records };
  }
  const leaseReconciliation = (l: Lease, r: Awaited<ReturnType<typeof templeRecords>>, today: string) => {
    const demands = r.demands.filter(d => d.leaseId === l.id), receipts = r.receipts.filter(x => x.leaseId === l.id);
    const keys = new Set([...demands.map(d => 'rent-demand|' + d.id), ...receipts.map(x => 'rent-receipt|' + x.id)]);
    return reconcile(demands, receipts, r.journal.filter(e => keys.has(e.sourceKey)), today, reconcileExtra(r.records, receipts, l.id));
  };
  const templeReconciliation = (r: Awaited<ReturnType<typeof templeRecords>>, today: string) => reconcile(r.demands, r.receipts, r.journal, today, reconcileExtra(r.records, r.receipts));
  const settingsOf = async (institution: string) => {
    const t = await options.registry.temple(institution);
    return estateFamily.forTemple(store as never, { stateScope: t?.stateScope ?? '', jurisdiction: t?.jurisdiction ?? '' }, !!options.production);
  };

  // Ministry read scope: the assignment's state and (when set) jurisdiction, for holders of an oversight permission.
  const ministryScope = (op: Operation): RegistryScope | null => {
    const a = op.actor.assignment;
    if (!a || assignmentWorkspace(a.role) !== 'ministry' || !grantedPermissions(a).some(p => P.ministry.includes(p))) return null;
    return { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) };
  };
  async function ministryTemples(op: Operation) {
    const scope = ministryScope(op);
    if (!scope || !options.registry.list) return refuse(op, 'permission_denied', 403);
    return { scope, temples: (await options.registry.list(scope)).filter(t => t.stateScope === scope.stateScope && (!scope.jurisdiction || scope.jurisdiction === t.jurisdiction)) };
  }
  async function oversightOf(t: TempleRecord, today: string) {
    const r = await templeRecords(t.id);
    const rec = templeReconciliation(r, today);
    return { r, rec, summary: { properties: r.properties.length, leased: r.properties.filter(p => p.status === 'leased').length, activeLeases: r.leases.filter(l => l.status === 'active').length,
      proposedLeases: r.leases.filter(l => l.status === 'proposed').length, demandedMinor: rec.demandedMinor, receivedMinor: rec.receivedMinor, outstandingMinor: rec.outstandingMinor,
      overdueMinor: rec.overdueMinor, overdueDemands: rec.overdueDemands, oldestDaysPastDue: rec.oldestDaysPastDue, reconciled: rec.reconciled, exceptions: rec.exceptions.length } };
  }

  return {
    policy: estatePolicy, pending: estatePending,

    // ---- Temple page: property register, leases, demands and the temple reconciliation (temple readers only, own temple). ----
    async overview(session: string) {
      const op = await operation(session, 'estate.register.read');
      const { temple, place } = await core.ownTemple(op, P.read, true);
      const today = istDay(op.at);
      const r = await templeRecords(temple.id);
      const rec = templeReconciliation(r, today);
      await store.record(event(op, 'allowed', place, temple.id, { properties: r.properties.length, leases: r.leases.length, demands: r.demands.length, reconciled: rec.reconciled }));
      const module = await core.moduleOf(temple.id, 'estate');
      const rules = await settingsOf(temple.id);
      return { temple, place, today, personId: op.actor.personId, module: module.state, rules: { sources: rules.sources, productionReady: rules.productionReady, source: rules.policy.source },
        properties: r.properties.sort((a, b) => a.seq - b.seq),
        leases: r.leases.sort((a, b) => b.seq - a.seq).map(masked),
        pendingDecisions: r.leases.filter(l => l.status === 'proposed' && l.proposedBy !== op.actor.personId &&
          can(op, P.approve, place, approveExtra(l))).map(l => l.id),
        demands: r.demands.sort((a, b) => b.seq - a.seq).map(d => ({ ...d, ...demandState(d, today) })),
        reconciliation: rec,
        overLimit: r.leases.filter(l => overLimit(op, place, l)).map(l => l.id), approvalLimitMinor: limitOf(op) ?? null,
        can: { register: can(op, P.register, place), propose: can(op, P.propose, place), demand: can(op, P.demand, place), receipt: can(op, P.receipt, place),
          approve: can(op, P.approve, place, readAs(op)) },
        pending: estatePending };
    },

    // ---- Property drawer: details, its leases and the linked audit trail. ----
    async property(session: string, id: string) {
      const op = await operation(session, 'estate.property.read');
      const { doc, ref } = await load('properties', id);
      await require(op, P.read, doc ? placeOf(doc) : null, ref, readAs(op));
      const p = doc!, place = placeOf(p);
      const leases = await store.find('leases', { propertyId: p.id }, 1000);
      await store.record(event(op, 'allowed', place, p.id, propFacts(p)));
      return { property: p, today: istDay(op.at), personId: op.actor.personId, leases: leases.sort((a, b) => b.seq - a.seq).map(masked),
        events: await lineageEvents(p.institution, new Set([p.id, ...leases.map(l => l.id)])),
        can: { propose: can(op, P.propose, place) && !leases.some(l => l.open), clerk: can(op, P.propose, place), openLease: leases.some(l => l.open) } };
    },

    // ---- Lease drawer: terms, schedule with each period's demand, decision, demands, receipts, reconciliation and trail. ----
    async lease(session: string, id: string) {
      const op = await operation(session, 'estate.lease.read');
      const { doc, ref } = await load('leases', id);
      await require(op, P.read, doc ? placeOf(doc) : null, ref, readAs(op));
      const l = doc!, place = placeOf(l), me = op.actor.personId, today = istDay(op.at);
      const r = await templeRecords(l.institution);
      const demands = r.demands.filter(d => d.leaseId === l.id).sort((a, b) => a.period.localeCompare(b.period));
      const receipts = r.receipts.filter(x => x.leaseId === l.id).sort((a, b) => a.seq - b.seq);
      await store.record(event(op, 'allowed', place, l.id, leaseFacts(l)));
      const raised = new Map(demands.map(d => [d.period, d]));
      const month = monthOf(today);
      return { lease: masked(l), today, personId: me,
        schedule: l.schedule.map(s => ({ ...s, demand: raised.get(s.period) ? { id: raised.get(s.period)!.id, number: raised.get(s.period)!.number, status: raised.get(s.period)!.status, ...demandState(raised.get(s.period)!, today) } : null,
          raisable: l.status === 'active' && !raised.has(s.period) && s.period <= month })),
        demands: demands.map(d => ({ ...d, ...demandState(d, today) })), receipts,
        reconciliation: leaseReconciliation(l, r, today),
        events: await lineageEvents(l.institution, new Set([l.id, l.propertyId, ...demands.map(d => d.id), ...receipts.map(x => x.id)])),
        can: { decide: l.status === 'proposed' && l.proposedBy !== me && can(op, P.approve, place, approveExtra(l)),
          decideHeld: l.status === 'proposed' && can(op, P.approve, place, readAs(op)), overLimit: overLimit(op, place, l), limitMinor: limitOf(op) ?? null, demand: l.status === 'active' && can(op, P.demand, place), clerk: can(op, P.propose, place) } };
    },

    // ---- Demand drawer: the demand, its receipts, what is outstanding and the trail. ----
    async demand(session: string, id: string) {
      const op = await operation(session, 'estate.demand.read');
      const { doc, ref } = await load('rentDemands', id);
      await require(op, P.read, doc ? placeOf(doc) : null, ref, readAs(op));
      const d = doc!, place = placeOf(d), today = istDay(op.at);
      const receipts = (await store.find('rentReceipts', { demandId: d.id }, 1000)).sort((a, b) => a.seq - b.seq);
      // Oversight imports can include a demand without its lease.
      const linked = await store.get('leases', d.leaseId);
      const lease = linked?.institution === d.institution && linked.propertyId === d.propertyId ? masked(linked) : null;
      await store.record(event(op, 'allowed', place, d.id, demandFacts(d)));
      return { demand: { ...d, ...demandState(d, today) }, lease, receipts, today, personId: op.actor.personId,
        events: await lineageEvents(d.institution, new Set([d.id, ...receipts.map(x => x.id)])),
        can: { receipt: !!lease && d.status !== 'paid' && can(op, P.receipt, place) } };
    },

    // ---- 1. Register a temple-owned property (estate clerk), idempotent by request key. ----
    async registerProperty(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'estate.property.register');
      const { temple, place } = await core.ownTemple(op, [P.register]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const name = text(body.name, 3, 80), location = text(body.location, 3, 160);
      const reference = typeof body.reference === 'string' && referencePattern.test(body.reference.trim()) ? body.reference.trim() : null;
      const kind = typeof body.kind === 'string' && kinds.has(body.kind) ? body.kind : null;
      const area = body.areaSqm === undefined || body.areaSqm === '' ? undefined : intOf(body.areaSqm);
      const invalid = !requestKey ? 'request_key_required' : !reference ? 'invalid_property_reference' : !name ? 'name_required' : !kind ? 'invalid_property_kind'
        : !location ? 'location_required' : area === null || (area !== undefined && (area < 1 || area > 1_000_000)) ? 'invalid_area' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      const print = fingerprint({ reference, name, kind, location, area: area ?? null });
      return guarded(op, place, requestKey!, async tx => {
        const [existing] = await tx.find('properties', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.registeredBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number });
          await tx.append(event(op, 'allowed', place, existing.id, { ...propFacts(existing), replayed: true }));
          return { property: existing, replayed: true };
        }
        const [taken] = await tx.find('properties', { institution: temple.id, reference });
        if (taken) throw new Refusal('property_reference_taken', 409, { number: taken.number });
        const at = op.at.toISOString();
        const { seq, number } = await numberFor(tx, temple.id, 'PRP');
        const property: EstateProperty = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print,
          reference: reference!, name: name!, kind: kind!, location: location!, ...(typeof area === 'number' ? { areaSqm: area } : {}), status: 'vacant', registeredBy: op.actor.personId, registeredAt: at,
          version: 1, history: [entry(op.actor.personId, at, 'registered', { kind: kind!, reference: reference! })], policy: policyRef, ...synthetic(op) };
        if (await tx.insert('properties', property) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, property.id, { ...propFacts(property), reference: redactText(reference!), kind: kind!, name: redactText(name!), location: redactText(location!, 160) }));
        return { property, replayed: false };
      });
    },

    // ---- 2. Propose a lease of a vacant property (estate clerk): lessee, monthly rent, term and due schedule. ----
    async proposeLease(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'estate.lease.propose');
      const { doc, ref } = await load('properties', body.property);
      await require(op, [P.propose], doc ? placeOf(doc) : null, ref);
      const p = doc!, place = placeOf(p), today = istDay(op.at), month = monthOf(today), T = estatePolicy.term;
      await courtHeld(op, place, p.id, p.institution, { property: [p.id, p.number] }, { property: p.id });
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const lesseeName = text(body.lesseeName, 3, 100);
      const lesseeKind = body.lesseeKind === 'organisation' ? 'organisation' as const : body.lesseeKind === undefined || body.lesseeKind === '' || body.lesseeKind === 'individual' ? 'individual' as const : null;
      const phone = body.lesseePhone === undefined || body.lesseePhone === '' ? undefined : typeof body.lesseePhone === 'string' && phonePattern.test(body.lesseePhone.trim()) ? body.lesseePhone.trim() : null;
      const rentMinor = toPaise(body.rent);
      const startMonth = typeof body.startMonth === 'string' && monthPattern.test(body.startMonth) ? body.startMonth : null;
      const termMonths = intOf(body.termMonths);
      const dueDay = body.dueDay === undefined || body.dueDay === '' ? estatePolicy.dueDay.default : intOf(body.dueDay);
      const purpose = text(body.purpose, 3, 120);
      const invalid = !requestKey ? 'request_key_required' : !lesseeName ? 'lessee_required' : !lesseeKind ? 'invalid_lessee_kind' : phone === null ? 'invalid_phone'
        : rentMinor === null || rentMinor < estatePolicy.rent.minimumMinor || rentMinor > estatePolicy.rent.maximumMinor ? 'invalid_rent'
        : !startMonth || startMonth < addMonths(month, -T.earliestStartMonthsBack) || startMonth > addMonths(month, T.latestStartMonthsAhead) ? 'invalid_start_month'
        : termMonths === null || termMonths < T.minimumMonths || termMonths > T.maximumMonths ? 'invalid_term'
        : dueDay === null || dueDay < estatePolicy.dueDay.minimum || dueDay > estatePolicy.dueDay.maximum ? 'invalid_due_day' : !purpose ? 'purpose_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, p.id, { ...propFacts(p), field: invalid });
      const print = fingerprint({ property: p.id, lesseeName, lesseeKind, phone: phone ?? null, rentMinor, startMonth, termMonths, dueDay, purpose });
      return guarded(op, place, p.id, async tx => {
        const [existing] = await tx.find('leases', { institution: p.institution, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.proposedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number });
          await tx.append(event(op, 'allowed', place, existing.id, { ...leaseFacts(existing), replayed: true }));
          return { lease: masked(existing), replayed: true };
        }
        const [open] = await tx.find('leases', { propertyId: p.id, open: true });
        if (open) throw new Refusal('property_has_open_lease', 409, { ...propFacts(p), leaseNumber: open.number, leaseStatus: open.status });
        // LR-9: while an auction is open no lease is proposed; an awarded auction is let only to its winner at no less than the winning bid.
        const [auction] = await tx.find('estateRecords', { institution: p.institution, openKey: 'auction|' + p.id });
        if (auction?.status === 'open') throw new Refusal('auction_open', 409, { ...propFacts(p), auctionNumber: auction.number ?? '' });
        if (auction?.status === 'awarded') {
          const winner = auction.data.winner as { name: string; amountMinor: number };
          if (body.auction !== auction.id) throw new Refusal('auction_award_pending', 409, { ...propFacts(p), auctionNumber: auction.number ?? '' });
          if (winner.name !== lesseeName) throw new Refusal('lessee_not_auction_winner', 409, { auctionNumber: auction.number ?? '' });
          if (rentMinor! < winner.amountMinor) throw new Refusal('rent_below_winning_bid', 409, { auctionNumber: auction.number ?? '', winningBidMinor: winner.amountMinor });
        } else if (body.auction !== undefined && body.auction !== '') throw new Refusal('auction_not_awarded', 409, propFacts(p));
        const at = op.at.toISOString();
        const { seq, number } = await numberFor(tx, p.institution, 'LSE');
        const lease: Lease = { id: randomUUID(), institution: p.institution, jurisdiction: p.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print,
          propertyId: p.id, propertyNumber: p.number, propertyReference: p.reference, propertyName: p.name, open: true,
          lessee: { name: lesseeName!, kind: lesseeKind!, ...(phone ? { phone } : {}) }, rentMinor: rentMinor!, startMonth: startMonth!, termMonths: termMonths!,
          endMonth: addMonths(startMonth!, termMonths! - 1), dueDay: dueDay!, schedule: leaseSchedule(startMonth!, termMonths!, dueDay!), purpose: purpose!,
          status: 'proposed', proposedBy: op.actor.personId, proposedRole: op.actor.assignment!.role, proposedAt: at, version: 1, ...(auction?.status === 'awarded' ? { auctionId: auction.id } : {}),
          history: [entry(op.actor.personId, at, 'proposed', { rentMinor: rentMinor!, startMonth: startMonth!, termMonths: termMonths! })], policy: policyRef, ...synthetic(op) };
        if (await tx.insert('leases', lease) === 'duplicate') throw new Retry();
        if (auction?.status === 'awarded' && !await tx.update('estateRecords', auction.id, { version: auction.version, status: 'awarded' }, { status: 'converted', version: auction.version + 1,
          data: { ...auction.data, leaseId: lease.id, leaseNumber: number }, history: [...auction.history, entry(op.actor.personId, at, 'lease proposed', { lease: number })] }, ['openKey'])) throw new Retry();
        await tx.append(event(op, 'allowed', place, lease.id, { ...leaseFacts(lease), lessee: redactText(lesseeName!), lesseeKind: lesseeKind!, rentMinor: rentMinor!, startMonth: startMonth!,
          termMonths: termMonths!, endMonth: lease.endMonth, dueDay: dueDay!, periods: lease.schedule.length }));
        return { lease: masked(lease), replayed: false };
      });
    },

    // ---- 3. Approve (activate) or reject a proposed lease: a different authorised approver with a current authority instrument. ----
    async decideLease(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'estate.lease.decide');
      const { doc, ref } = await load('leases', body.lease);
      const place = doc ? placeOf(doc) : null;
      const me = op.actor.personId;
      if (doc && doc.proposedBy === me && can(op, P.approve, place!, { ...approveExtra(doc), initiatorPersonId: doc.proposedBy + ':other' })) {
        return refuse(op, 'self_review_refused', 403, place!, doc.id, leaseFacts(doc));
      }
      if (doc && !can(op, P.approve, place!, approveExtra(doc)) && can(op, P.approve, place!, { ...approveExtra(doc), amountMinor: 0 })) {
        return refuse(op, 'authority_limit_exceeded', 403, place!, doc.id, { ...leaseFacts(doc), rentMinor: doc.rentMinor });
      }
      await require(op, [P.approve], place, ref, doc ? approveExtra(doc) : undefined);
      const l = doc!, authority = core.decide(op, P.approve, place!, approveExtra(l))!;
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const reason = text(body.reason, 5, 250);
      if (!decision || !reason) return refuse(op, !decision ? 'invalid_decision' : 'reason_required', 400, place!, l.id, leaseFacts(l));
      if (decision === 'approve') await courtHeld(op, place!, l.id, l.institution, { lease: [l.id, l.number], property: [l.propertyId, l.propertyNumber] }, leaseFacts(l));
      return guarded(op, place!, l.id, async tx => {
        await core.activeIn(tx, l.institution, 'estate');
        const fresh = (await tx.get('leases', l.id))!;
        if (fresh.status !== 'proposed') throw new Refusal('lease_already_decided', 409, { ...leaseFacts(fresh), status: fresh.status });
        const at = op.at.toISOString();
        const outcome = decision === 'approve' ? 'approved' as const : 'rejected' as const;
        const set = { status: decision === 'approve' ? 'active' as const : 'rejected' as const, version: fresh.version + 1,
          decision: { outcome, by: me, role: op.actor.assignment!.role, at, reason: reason!, authorityReference: authority.authorityReference ?? '' },
          history: [...fresh.history, entry(me, at, outcome, { reason: redactText(reason!, 200) })] };
        if (!await tx.update('leases', fresh.id, { version: fresh.version, status: 'proposed' }, set, decision === 'reject' ? ['open'] : [])) throw new Retry();
        if (decision === 'approve') {
          const prop = (await tx.get('properties', fresh.propertyId))!;
          if (prop.status !== 'vacant') throw new Refusal('property_not_vacant', 409, { propertyNumber: prop.number });
          if (!await tx.update('properties', prop.id, { version: prop.version, status: 'vacant' }, { status: 'leased', activeLeaseId: fresh.id, version: prop.version + 1,
            history: [...prop.history, entry(me, at, 'leased', { lease: fresh.number })] })) throw new Retry();
        }
        await tx.append({ ...event(op, 'allowed', place!, fresh.id, { ...leaseFacts(fresh), decision, proposedBy: fresh.proposedBy, rentMinor: fresh.rentMinor,
          authorityReference: redactText(authority.authorityReference ?? ''), decisionReason: redactText(reason!, 250) }), action: 'estate.lease.' + decision });
        const { open: _open, ...rest } = fresh;
        return { lease: masked({ ...(decision === 'reject' ? rest : fresh), ...set } as Lease) };
      });
    },

    // ---- 4. Raise the rent demand for one period of an active lease: exactly once per lease and period. ----
    async raiseDemand(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'estate.demand.raise');
      const { doc, ref } = await load('leases', body.lease);
      await require(op, [P.demand], doc ? placeOf(doc) : null, ref);
      const l = doc!, place = placeOf(l), month = monthOf(istDay(op.at));
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const slot = typeof body.period === 'string' ? l.schedule.find(s => s.period === body.period) : undefined;
      const invalid = !requestKey ? 'request_key_required' : !slot ? 'period_outside_term' : slot.period > month ? 'period_not_started' : null;
      if (invalid) return refuse(op, invalid, invalid === 'request_key_required' ? 400 : 409, place, l.id, { ...leaseFacts(l), period: String(body.period ?? '').slice(0, 7) });
      return guarded(op, place, l.id, async tx => {
        const [existing] = await tx.find('rentDemands', { institution: l.institution, requestKey });
        if (existing) {
          if (existing.leaseId !== l.id || existing.period !== slot!.period || existing.raisedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number });
          await tx.append(event(op, 'allowed', place, existing.id, { ...demandFacts(existing), replayed: true }));
          return { demand: existing, replayed: true };
        }
        await core.activeIn(tx, l.institution, 'estate');
        const fresh = (await tx.get('leases', l.id))!;
        if (fresh.status !== 'active') throw new Refusal('lease_not_active', 409, { ...leaseFacts(fresh), status: fresh.status });
        // The schedule read inside the transaction: a revision or renewal approved meanwhile sets the rent of the month (LR-14, LR-12).
        const period = fresh.schedule.find(x => x.period === slot!.period);
        if (!period) throw new Refusal('period_outside_term', 409, { ...leaseFacts(fresh), period: slot!.period });
        if (!fresh.deed && (await settingsOf(l.institution)).settings.deedBeforeFirstDemand) throw new Refusal('deed_not_recorded', 409, leaseFacts(fresh));
        const [raised] = await tx.find('rentDemands', { leaseId: l.id, period: slot!.period });
        if (raised) throw new Refusal('demand_already_raised', 409, { ...demandFacts(raised) });
        const at = op.at.toISOString();
        const { seq, number } = await numberFor(tx, l.institution, 'DMD');
        const d: RentDemand = { id: randomUUID(), institution: l.institution, jurisdiction: l.jurisdiction, number, seq, requestKey: requestKey!, leaseId: l.id, leaseNumber: l.number,
          propertyId: l.propertyId, propertyNumber: l.propertyNumber, period: slot!.period, dueOn: slot!.dueOn, amountMinor: period.rentMinor ?? fresh.rentMinor, receivedMinor: 0, receiptIds: [],
          status: 'open', raisedBy: op.actor.personId, raisedAt: at, version: 1, ...synthetic(op) };
        const posted = await postEstateEntry(tx, { institution: d.institution, jurisdiction: d.jurisdiction, sourceKey: 'rent-demand|' + d.id, kind: 'rent_demand', by: op.actor.personId, at: op.at,
          refs: { demand: d.id, number: d.number, lease: l.number, period: d.period }, memo: `Rent demand ${d.number} for ${d.period}`, synthetic: d.synthetic },
          [['rentReceivable', d.amountMinor], ['rentIncome', -d.amountMinor]]);
        d.journalEntryId = posted.id;
        if (await tx.insert('rentDemands', d) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, d.id, { ...demandFacts(d), amountMinor: d.amountMinor, dueOn: d.dueOn, journalEntry: posted.id }));
        return { demand: d, replayed: false };
      });
    },

    // ---- 5. Record a manual or synthetic rent receipt against a demand: part payment allowed, never more than what is outstanding. ----
    async recordReceipt(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'estate.receipt.record');
      const { doc, ref } = await load('rentDemands', body.demand);
      await require(op, [P.receipt], doc ? placeOf(doc) : null, ref);
      const d = doc!, place = placeOf(d), today = istDay(op.at), me = op.actor.personId;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const amountMinor = toPaise(body.amount);
      const mode = typeof body.mode === 'string' && modes.has(body.mode) ? body.mode : null;
      const reference = typeof body.reference === 'string' && body.reference.trim() ? body.reference.trim() : undefined;
      const receivedOn = body.receivedOn === undefined || body.receivedOn === '' ? today : validDay(body.receivedOn) ? body.receivedOn : null;
      const invalid = !requestKey ? 'request_key_required' : amountMinor === null || amountMinor <= 0 ? 'invalid_amount' : !mode ? 'invalid_mode'
        : mode === 'cash' && reference ? 'reference_not_expected_for_cash' : mode !== 'cash' && !(reference && refPattern.test(reference)) ? 'payment_reference_required'
        : !receivedOn || receivedOn > today ? 'invalid_received_date' : upiAmountCheck(body, amountMinor);
      if (invalid) return refuse(op, invalid, 400, place, d.id, { ...demandFacts(d), field: invalid });
      const print = fingerprint({ demand: d.id, amountMinor, mode, reference: reference ?? null, receivedOn });
      return guarded(op, place, d.id, async tx => {
        const [existing] = await tx.find('rentReceipts', { institution: d.institution, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.recordedBy !== me) throw new Refusal('request_key_reused', 409, { number: existing.number });
          await tx.append(event(op, 'allowed', place, existing.id, { ...demandFacts(d), receipt: existing.id, receiptNumber: existing.number, amountMinor: existing.amountMinor, replayed: true }));
          return { receipt: existing, demand: (await tx.get('rentDemands', d.id))!, replayed: true };
        }
        await core.activeIn(tx, d.institution, 'estate', ['suspended']);
        const fresh = (await tx.get('rentDemands', d.id))!;
        const outstanding = fresh.amountMinor - fresh.receivedMinor;
        if (outstanding <= 0) throw new Refusal('demand_already_paid', 409, { ...demandFacts(fresh), receivedMinor: fresh.receivedMinor });
        if (amountMinor! > outstanding) throw new Refusal('over_allocation', 409, { ...demandFacts(fresh), amountMinor: amountMinor!, outstandingMinor: outstanding });
        const at = op.at.toISOString();
        const { seq, number } = await numberFor(tx, d.institution, 'RRC');
        const id = randomUUID();
        const posted = await postEstateEntry(tx, { institution: d.institution, jurisdiction: d.jurisdiction, sourceKey: 'rent-receipt|' + id, kind: 'rent_receipt', by: me, at: op.at,
          refs: { receipt: id, number, demand: fresh.number, mode: mode! }, memo: `Rent receipt ${number} against ${fresh.number}`, synthetic: !!op.actor.synthetic },
          [[mode === 'cash' ? 'cashOnHand' : 'bank', amountMinor!], ['rentReceivable', -amountMinor!]]);
        const receipt: RentReceipt = { id, institution: d.institution, jurisdiction: d.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, demandId: d.id, demandNumber: fresh.number,
          leaseId: fresh.leaseId, leaseNumber: fresh.leaseNumber, propertyId: fresh.propertyId, period: fresh.period, amountMinor: amountMinor!, mode: mode!, ...(reference ? { reference } : {}),
          receivedOn: receivedOn!, source: op.actor.synthetic ? 'synthetic' : 'manual', outstandingBeforeMinor: outstanding, outstandingAfterMinor: outstanding - amountMinor!,
          recordedBy: me, recordedRole: op.actor.assignment!.role, recordedAt: at, journalEntryId: posted.id, ...synthetic(op) };
        if (await tx.insert('rentReceipts', receipt) === 'duplicate') throw new Retry();
        const receivedMinor = fresh.receivedMinor + amountMinor!;
        const set = { receivedMinor, receiptIds: [...fresh.receiptIds, id], status: receivedMinor >= fresh.amountMinor ? 'paid' as const : 'part_paid' as const, version: fresh.version + 1 };
        // Conditional on the version read here: two receipts racing on one demand never both allocate against the same outstanding amount.
        if (!await tx.update('rentDemands', fresh.id, { version: fresh.version, receivedMinor: fresh.receivedMinor }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, id, { ...demandFacts(fresh), receipt: id, receiptNumber: number, amountMinor: amountMinor!, mode: mode!,
          reference: reference ? redactText(reference) : 'none', receivedOn: receivedOn!, outstandingBeforeMinor: outstanding, outstandingAfterMinor: outstanding - amountMinor!, journalEntry: posted.id }));
        return { receipt, demand: { ...fresh, ...set }, replayed: false };
      });
    },

    // ---- Temple reconciliation (JSON): totals, ageing, per-lease figures and exceptions against the receipt trail and the journal. ----
    async reconciliation(session: string) {
      const op = await operation(session, 'estate.reconcile.read');
      const { temple, place } = await core.ownTemple(op, P.read, true);
      const today = istDay(op.at);
      const r = await templeRecords(temple.id);
      const rec = templeReconciliation(r, today);
      await store.record(event(op, 'allowed', place, temple.id, { demands: rec.demands, receipts: rec.receipts, outstandingMinor: rec.outstandingMinor, overdueMinor: rec.overdueMinor, reconciled: rec.reconciled }));
      return { temple: { id: temple.id, name: temple.name ?? temple.id }, today, ...rec,
        leases: r.leases.filter(l => l.status === 'active').sort((a, b) => a.seq - b.seq).map(l => ({ lease: l.number, id: l.id, property: l.propertyNumber, ...pick(leaseReconciliation(l, r, today)) })) };
    },

    // ---- Ministry oversight: arrears and reconciliation per temple in scope; a temple drill-down without lessee details. ----
    async ministryView(session: string) {
      const op = await operation(session, 'estate.oversight.read');
      const { scope, temples } = await ministryTemples(op);
      const today = istDay(op.at);
      const rows = await Promise.all(temples.map(async t => ({ temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, ...(await oversightOf(t, today)).summary })));
      await store.record(event(op, 'allowed', undefined, op.actor.assignment!.institution, { stateScope: scope.stateScope, ...(scope.jurisdiction ? { scopeJurisdiction: scope.jurisdiction } : {}), temples: rows.length }));
      return { scope, today, rows, pending: estatePending };
    },
    async ministryTemple(session: string, templeId: string) {
      const op = await operation(session, 'estate.oversight.temple.read');
      const { scope, temples } = await ministryTemples(op);
      const t = temples.find(x => x.id === templeId);
      if (!t) return refuse(op, 'permission_denied', 403, undefined, undefined, { scope: scope.stateScope + (scope.jurisdiction ? '|' + scope.jurisdiction : ''), refDigest: fingerprint({ templeId }).slice(0, 16) });
      const today = istDay(op.at);
      const o = await oversightOf(t, today);
      await store.record(event(op, 'allowed', { id: t.id, jurisdiction: t.jurisdiction }, t.id, { leases: o.r.leases.length, outstandingMinor: o.rec.outstandingMinor, overdueMinor: o.rec.overdueMinor }));
      return { temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, today, summary: o.summary, ageing: o.rec.ageing, books: o.rec.books,
        exceptions: o.rec.exceptions.map(x => ({ kind: x.kind, ref: x.ref })),
        properties: o.r.properties.sort((a, b) => a.seq - b.seq).map(p => ({ number: p.number, kind: p.kind, status: p.status })),
        leases: o.r.leases.filter(l => l.status !== 'rejected').sort((a, b) => a.seq - b.seq).map(l => ({ number: l.number, propertyNumber: l.propertyNumber, status: l.status,
          rentMinor: l.rentMinor, startMonth: l.startMonth, endMonth: l.endMonth, ...pick(leaseReconciliation(l, o.r, today)) })) };
    },
  };
}
const pick = (r: Reconciliation) => ({ demandedMinor: r.demandedMinor, receivedMinor: r.receivedMinor, outstandingMinor: r.outstandingMinor, overdueMinor: r.overdueMinor,
  overdueDemands: r.overdueDemands, oldestDaysPastDue: r.oldestDaysPastDue, reconciled: r.reconciled });
export type Estate = ReturnType<typeof makeEstate>;
export { AccessError };
