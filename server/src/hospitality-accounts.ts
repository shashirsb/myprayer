// Accounting for accommodation and food/prasada (docs/modules/accommodation-prasada.md, workstream 4). Same double-entry seam as fund
// collection (src/fund-ledger.ts): integer paise, balanced entries merged per account, one entry per business event keyed by a source key that
// is unique per temple, posted inside the SAME transaction as the business change and its evidence, so a retry or a replayed callback never
// posts twice and a rolled-back change never leaves an entry behind.
//
// Account codes: the temple's approved account map (proposed by finance.reconcile, approved by a different adjustment.approve holder with an
// authority instrument), else the pilot codes in the policy (FX-1: the departmental chart of accounts has not been supplied).
// Export: entries are sent in idempotent batches through an AccountsDestination adapter. Only the local sandbox adapter exists; a departmental
// destination needs its interface, credentials and approved mapping before cutover (listed in the module documentation). No live posting.
import { createHash, randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { Refusal, Retry, hospitalityCore, keyPattern, refPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import type { HospitalityPolicy } from './hospitality-policy.ts';
import { hospitalityPolicy } from './hospitality-policy.ts';
import type { AccountsException, AccountsExport, AccountsMap, CashDeposit, HospitalityJournalEntry, HospitalityJournalLine, HospitalityModule, HospitalityStore, HospitalityTx,
  ProviderSettlement } from './hospitality-store.ts';
import { istDay } from './settlement.ts';

export type AccountKey = keyof HospitalityPolicy['accounts']['accounts'];
export const accountNames: Record<AccountKey, string> = {
  cashOnHand: 'Counter cash on hand', settlementReceivable: 'Card, UPI and gateway settlement receivable', bank: 'Bank', accommodationIncome: 'Accommodation income',
  prasadaIncome: 'Prasada and meals income', refundsPayable: 'Refunds payable', depositsHeld: 'Guest deposits held', gatewayFees: 'Gateway fees', suspense: 'Settlement suspense',
};
const accountKeys = Object.keys(accountNames) as AccountKey[];
export class LedgerInvariant extends Error {}

// ---- Destination adapter (export seam) ----
export type ExportBatch = { key: string; institution: string; mapVersion: number; journal?: 'amenity' | 'institutional' | 'funds' | 'estate'; entries: { sourceKey: string; businessDay: string; lines: HospitalityJournalLine[]; refs: Record<string, string> }[] };
export interface AccountsDestination { name: 'local-sandbox' | 'departmental'; send(batch: ExportBatch): Promise<{ ok: true; ref: string } | { ok: false; error: string; rejected?: true }> }
// In-memory sandbox: idempotent by batch key; can be told to fail (unavailable) or reject (content refused) the next sends. Like a ledger
// receiver, it rejects a batch with an unbalanced or empty entry and never accepts the same source key twice under different batches.
// `rejected: true` means the content was refused: retrying the same batch cannot help.
export function localAccountsSandbox() {
  const received = new Map<string, { ref: string; batch: ExportBatch }>();
  let failNext = 0, rejectNext = 0;
  const sources = new Map<string, string>();
  const destination: AccountsDestination & { received: typeof received; fail(n?: number): void; reject(n?: number): void } = {
    name: 'local-sandbox', received, fail(n = 1) { failNext += n; }, reject(n = 1) { rejectNext += n; },
    async send(batch) {
      const earlier = received.get(batch.key);
      if (earlier) return { ok: true, ref: earlier.ref };
      if (failNext > 0) { failNext--; return { ok: false, error: 'sandbox_unavailable' }; }
      if (rejectNext > 0) { rejectNext--; return { ok: false, error: 'sandbox_rejected', rejected: true }; }
      for (const e of batch.entries) {
        const dr = e.lines.reduce((s, l) => s + l.debitMinor, 0), cr = e.lines.reduce((s, l) => s + l.creditMinor, 0);
        if (!e.lines.length || dr !== cr || dr <= 0) return { ok: false, error: 'unbalanced_entry', rejected: true };
        const src = batch.institution + '|' + (batch.journal ?? 'hospitality') + '|' + e.sourceKey;
        if (sources.has(src) && sources.get(src) !== batch.key) return { ok: false, error: 'source_already_received', rejected: true };
      }
      for (const e of batch.entries) sources.set(batch.institution + '|' + (batch.journal ?? 'hospitality') + '|' + e.sourceKey, batch.key);
      const ref = 'SBX-' + createHash('sha256').update(batch.key).digest('hex').slice(0, 12).toUpperCase();
      received.set(batch.key, { ref, batch });
      return { ok: true, ref };
    },
  };
  return destination;
}

// ---- Posting inside a business transaction ----
type PostBase = { institution: string; jurisdiction?: string; module: HospitalityModule | 'shared'; sourceKey: string; kind: string; postedBy: string; at: Date;
  refs: Record<string, string>; memo: string; synthetic?: boolean };
async function accountsFor(tx: Pick<HospitalityTx, 'find'>, institution: string, policy: HospitalityPolicy) {
  const approved = (await tx.find('accountMaps', { institution, status: 'approved' })).sort((a, b) => b.version - a.version)[0];
  return approved ? { accounts: { ...policy.accounts.accounts, ...approved.accounts } as Record<AccountKey, string>, mapVersion: 'map-v' + approved.version } : { accounts: policy.accounts.accounts, mapVersion: 'pilot' };
}
export async function postEntry(tx: HospitalityTx, base: PostBase, lines: [AccountKey, number][], policy: HospitalityPolicy = hospitalityPolicy): Promise<HospitalityJournalEntry | 'duplicate' | null> {
  const { accounts, mapVersion } = await accountsFor(tx, base.institution, policy);
  const merged = new Map<AccountKey, number>();
  for (const [key, signed] of lines) {
    if (!Number.isSafeInteger(signed)) throw new LedgerInvariant('ledger_invalid_amount');
    merged.set(key, (merged.get(key) ?? 0) + signed);
  }
  const out: HospitalityJournalLine[] = [...merged.entries()].filter(([, v]) => v).map(([k, v]) => ({ account: accounts[k], name: accountNames[k], debitMinor: Math.max(v, 0), creditMinor: Math.max(-v, 0) }));
  const debit = out.reduce((s, l) => s + l.debitMinor, 0), credit = out.reduce((s, l) => s + l.creditMinor, 0);
  if (debit !== credit) throw new LedgerInvariant('ledger_unbalanced');
  if (!out.length) return null;
  const entry: HospitalityJournalEntry = { id: randomUUID(), institution: base.institution, ...(base.jurisdiction ? { jurisdiction: base.jurisdiction } : {}), sourceKey: base.sourceKey,
    kind: base.kind, module: base.module, businessDay: istDay(base.at), postedAt: base.at.toISOString(), postedBy: base.postedBy, lines: out, totalMinor: debit, refs: base.refs,
    memo: base.memo, mapVersion, ...(base.synthetic ? { synthetic: true } : {}) };
  return await tx.insert('journal', entry) === 'duplicate' ? 'duplicate' : entry;
}
const incomeOf = (module: HospitalityModule): AccountKey => module === 'accommodation' ? 'accommodationIncome' : 'prasadaIncome';
const holdingOf = (mode: string): AccountKey => mode === 'cash' ? 'cashOnHand' : 'settlementReceivable';
type Source = { institution: string; jurisdiction?: string; id: string; number: string; synthetic?: boolean };
// Payment taken (offline at the counter, or an online capture applied to its booking or coupon).
export const postPayment = (tx: HospitalityTx, module: HospitalityModule, src: Source, amountMinor: number, mode: string, by: string, at: Date) =>
  postEntry(tx, { institution: src.institution, jurisdiction: src.jurisdiction, module, sourceKey: 'payment|' + src.id, kind: 'payment', postedBy: by, at,
    refs: { source: src.id, number: src.number, mode }, memo: 'Payment ' + src.number, synthetic: src.synthetic }, [[holdingOf(mode), amountMinor], [incomeOf(module), -amountMinor]]);
// Refund due on a cancellation: income reversed into refunds payable.
export const postRefundDue = (tx: HospitalityTx, module: HospitalityModule, src: Source, amountMinor: number, by: string, at: Date) =>
  postEntry(tx, { institution: src.institution, jurisdiction: src.jurisdiction, module, sourceKey: 'refund-due|' + src.id, kind: 'refund_due', postedBy: by, at,
    refs: { source: src.id, number: src.number }, memo: 'Refund due ' + src.number, synthetic: src.synthetic }, [[incomeOf(module), amountMinor], ['refundsPayable', -amountMinor]]);
// Refund paid out (by the provider to the original instrument, or at the counter in cash).
export const postRefundPaid = (tx: HospitalityTx, module: HospitalityModule, src: Source, amountMinor: number, via: 'provider' | 'cash' | 'bank', by: string, at: Date) =>
  postEntry(tx, { institution: src.institution, jurisdiction: src.jurisdiction, module, sourceKey: 'refund-paid|' + src.id, kind: 'refund_paid', postedBy: by, at,
    refs: { source: src.id, number: src.number, via }, memo: 'Refund paid ' + src.number, synthetic: src.synthetic },
  [['refundsPayable', amountMinor], [via === 'cash' ? 'cashOnHand' : via === 'bank' ? 'bank' : 'settlementReceivable', -amountMinor]]);
// A capture that arrived after its order expired: the money is held as refundable, never as income.
export const postLateCapture = (tx: HospitalityTx, module: HospitalityModule, src: Source, amountMinor: number, at: Date) =>
  postEntry(tx, { institution: src.institution, jurisdiction: src.jurisdiction, module, sourceKey: 'late-capture|' + src.id, kind: 'late_capture', postedBy: 'payment:provider', at,
    refs: { source: src.id, number: src.number }, memo: 'Late capture ' + src.number, synthetic: src.synthetic }, [['settlementReceivable', amountMinor], ['refundsPayable', -amountMinor]]);

export function trialBalance(entries: HospitalityJournalEntry[]) {
  const by = new Map<string, { account: string; name: string; debitMinor: number; creditMinor: number }>();
  for (const e of entries) for (const l of e.lines) {
    const row = by.get(l.account) ?? { account: l.account, name: l.name, debitMinor: 0, creditMinor: 0 };
    row.debitMinor += l.debitMinor; row.creditMinor += l.creditMinor; by.set(l.account, row);
  }
  const rows = [...by.values()].sort((a, b) => a.account.localeCompare(b.account)).map(r => ({ ...r, balanceMinor: r.debitMinor - r.creditMinor }));
  return { rows, debitMinor: rows.reduce((s, r) => s + r.debitMinor, 0), creditMinor: rows.reduce((s, r) => s + r.creditMinor, 0), balanced: rows.reduce((s, r) => s + r.balanceMinor, 0) === 0 };
}

const journalKind = (journal: 'amenity' | 'institutional' | undefined) => journal === 'amenity' ? 'amenityJournal' as const : journal === 'institutional' ? 'instJournal' as const : 'journal' as const;
export function makeHospitalityAccounts(store: HospitalityStore, access: FundAccess, options: HospitalityOptions & { destination?: AccountsDestination }) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, ownTemple, guarded, can, readAs, synthetic } = core;
  const P = core.policy.permissions.accounts;
  const balanceOf = async (institution: string, key: AccountKey) => {
    const { accounts } = await accountsFor(store, institution, core.policy);
    return trialBalance(await store.find('journal', { institution }, 50000)).rows.find(r => r.account === accounts[key])?.balanceMinor ?? 0;
  };
  async function exceptionIn(op: Operation, id: unknown) {
    const ex = typeof id === 'string' && uuidPattern.test(id) ? await store.get('exceptions', id) : null;
    return { ex: ex!, place: ex ? core.placeOf(ex) : null };
  }

  return {
    async overview(session: string, query: { from?: string | null; to?: string | null } = {}) {
      const op = await operation(session, 'hospitality.accounts.read');
      const { temple, place } = await ownTemple(op, P.read, true);
      const today = istDay(op.at);
      const from = validDay(query.from) ? query.from : today.slice(0, 8) + '01';
      const to = validDay(query.to) && query.to >= from ? query.to : today;
      // Other temple journals kept in this store (pilgrim amenity fees, institutional extensions): shown read-only beside this one with their
      // own trial balances. They use demo-default codes and are not exported (pre-GCP batch 1, shared journal view).
      const [amenityJournal, instJournal, procJournal] = await Promise.all([store.find('amenityJournal', { institution: temple.id }, 50000), store.find('instJournal', { institution: temple.id }, 50000),
        store.find('procJournal', { institution: temple.id }, 50000)]);
      const inPeriod = (list: HospitalityJournalEntry[]) => list.filter(e => e.businessDay >= from && e.businessDay <= to).sort((a, b) => b.postedAt.localeCompare(a.postedAt));
      const otherJournals = [{ key: 'amenities', label: 'Pilgrim amenity fees', entries: inPeriod(amenityJournal) }, { key: 'institutional', label: 'Institutional extensions', entries: inPeriod(instJournal) },
        // Pre-GCP batch 4: procurement, works, maintenance and sanitation postings (src/procurement.ts, demo codes, PX-8 provisional).
        { key: 'procurement', label: 'Procurement, works and contractor payments', entries: inPeriod(procJournal) }]
        .map(j => ({ ...j, period: trialBalance(j.entries) }));
      // Amenity refunds not yet paid (M14-02): listed for the accounts holder who pays them (cash, bank or the refund provider).
      const amenityRefunds = (await store.find('amenityServiceBookings', { institution: temple.id }, 20000)).filter(b => b.refund && b.refund.status !== 'paid')
        .map(b => ({ id: b.id, number: b.number, amountMinor: b.refund!.amountMinor, status: b.refund!.status, cancelledBy: b.cancelled?.by ?? '', lastError: b.refund!.lastError ?? '' }));
      const [journal, exceptions, deposits, settlements, maps, exports, orders] = await Promise.all([store.find('journal', { institution: temple.id }, 50000),
        store.find('exceptions', { institution: temple.id }, 2000), store.find('deposits', { institution: temple.id }, 2000), store.find('settlements', { institution: temple.id }, 2000),
        store.find('accountMaps', { institution: temple.id }, 200), store.find('exports', { institution: temple.id }, 500), store.find('payments', { institution: temple.id }, 20000)]);
      const period = journal.filter(e => e.businessDay >= from && e.businessDay <= to).sort((a, b) => b.postedAt.localeCompare(a.postedAt));
      const unsettled = orders.filter(o => (o.status === 'captured' || o.status === 'refunded' || o.status === 'refund_pending' || o.status === 'refund_failed') && o.capturedAt && !o.settlementId);
      await store.record(event(op, 'allowed', place, temple.id, { from, to, entries: period.length, otherEntries: otherJournals.reduce((s, j) => s + j.entries.length, 0) }));
      const { accounts, mapVersion } = await accountsFor(store, temple.id, core.policy);
      return { temple, from, to, entries: period, period: trialBalance(period), cumulative: trialBalance(journal.filter(e => e.businessDay <= to)), accounts, mapVersion,
        exceptions: exceptions.sort((a, b) => b.raisedAt.localeCompare(a.raisedAt)), deposits, settlements, maps: maps.sort((a, b) => b.version - a.version),
        exports: exports.sort((a, b) => b.at.localeCompare(a.at)), unexported: journal.filter(e => !e.exportId).length, unsettled, destination: options.destination?.name ?? null,
        otherJournals, amenityRefunds, personId: op.actor.personId,
        gateApprovals: options.refundApprovals ? await options.refundApprovals.list(temple.id) : [],
        refundApprovals: orders.filter(o => o.approval && !o.approval.decided).sort((a, b) => a.approval!.requestedAt.localeCompare(b.approval!.requestedAt)),
        can: { record: can(op, P.record, place), approve: can(op, P.approve, place, readAs(op)),
          checkRefund: can(op, 'verify.refunds', place), decideRefund: can(op, 'refund.approve', place, readAs(op)) } };
    },
    // Counter cash (or card/UPI slips) deposited to the bank: never more than the holding balance.
    async recordDeposit(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hospitality.accounts.deposit');
      const { temple, place } = await ownTemple(op, [P.record]);
      const reference = typeof body.reference === 'string' && refPattern.test(body.reference.trim()) ? body.reference.trim() : null;
      const amountMinor = toPaise(body.amount);
      const holding: AccountKey = body.holding === 'settlementReceivable' ? 'settlementReceivable' : 'cashOnHand';
      const depositedOn = validDay(body.depositedOn) ? body.depositedOn : null;
      const invalid = !reference ? 'invalid_reference' : amountMinor === null || amountMinor <= 0 ? 'invalid_amount' : !depositedOn || depositedOn > istDay(op.at) ? 'invalid_date' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      const deposit: CashDeposit = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, reference: reference!, amountMinor: amountMinor!, depositedOn: depositedOn!,
        recordedBy: op.actor.personId, recordedAt: op.at.toISOString(), ...synthetic(op) };
      const available = await balanceOf(temple.id, holding);
      if (amountMinor! > available) return refuse(op, 'deposit_exceeds_holding', 409, place, undefined, { holding, availableMinor: available, amountMinor: amountMinor! });
      return guarded(op, place, deposit.id, async tx => {
        // Serialize deposits of one temple (a counter document both write, so concurrent deposits conflict and retry), then re-check the
        // holding against what is committed: two deposits can never both draw on the same cash.
        await tx.nextNumber(temple.id, 'HSP-DEPOSIT-SERIAL');
        const now = await balanceOf(temple.id, holding);
        if (amountMinor! > now) throw new Refusal('deposit_exceeds_holding', 409, { holding, availableMinor: now, amountMinor: amountMinor! });
        if (await tx.insert('deposits', deposit) === 'duplicate') throw new Refusal('reference_already_used', 409);
        await postEntry(tx, { institution: temple.id, jurisdiction: temple.jurisdiction, module: 'shared', sourceKey: 'deposit|' + deposit.id, kind: 'deposit', postedBy: op.actor.personId,
          at: tx.now(), refs: { deposit: deposit.id, reference: deposit.reference, holding }, memo: 'Bank deposit ' + deposit.reference, synthetic: deposit.synthetic },
        [['bank', amountMinor!], [holding, -amountMinor!]], core.policy);
        await tx.append(event(op, 'allowed', place, deposit.id, { reference: redactText(deposit.reference), amountMinor: deposit.amountMinor, holding, depositedOn: deposit.depositedOn }));
        return deposit;
      });
    },
    // Provider settlement for online orders: gross must equal the captured orders less their refunds; a difference goes to suspense and opens
    // an exception that a different adjustment.approve holder resolves.
    async recordSettlement(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hospitality.accounts.settlement');
      const { temple, place } = await ownTemple(op, [P.record]);
      const reference = typeof body.reference === 'string' && refPattern.test(body.reference.trim()) ? body.reference.trim() : null;
      const grossMinor = toPaise(body.gross), feesMinor = toPaise(body.fees ?? '0');
      const settledOn = validDay(body.settledOn) ? body.settledOn : null;
      const orderIds = Array.isArray(body.orders) ? [...new Set(body.orders.filter((x): x is string => typeof x === 'string' && uuidPattern.test(x)))]
        : typeof body.orders === 'string' ? [...new Set(body.orders.split(/[\s,]+/).filter(x => uuidPattern.test(x)))] : [];
      const invalid = !reference ? 'invalid_reference' : grossMinor === null || grossMinor < 0 ? 'invalid_amount' : feesMinor === null || feesMinor < 0 || feesMinor > grossMinor ? 'invalid_fees'
        : !settledOn || settledOn > istDay(op.at) ? 'invalid_date' : !orderIds.length ? 'orders_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      return guarded(op, place, reference!, async tx => {
        const orders = [] as Awaited<ReturnType<typeof tx.get<'payments'>>>[];
        for (const id of orderIds) orders.push(await tx.get('payments', id));
        if (orders.some(o => !o || o.institution !== temple.id || !o.capturedAt)) throw new Refusal('order_not_settleable', 409);
        if (orders.some(o => o!.settlementId)) throw new Refusal('order_already_settled', 409);
        const expectedMinor = orders.reduce((s, o) => s + o!.amountMinor - (o!.refund?.status === 'refunded' ? o!.refund.amountMinor : 0), 0);
        const at = tx.now();
        const settlement: ProviderSettlement = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, reference: reference!, settledOn: settledOn!, grossMinor: grossMinor!,
          feesMinor: feesMinor!, netMinor: grossMinor! - feesMinor!, orderIds, expectedMinor, status: grossMinor === expectedMinor ? 'matched' : 'exception', recordedBy: op.actor.personId,
          recordedAt: at.toISOString(), ...synthetic(op) };
        if (await tx.insert('settlements', settlement) === 'duplicate') throw new Refusal('reference_already_used', 409);
        for (const o of orders) if (!await tx.update('payments', o!.id, { version: o!.version }, { settlementId: settlement.id, version: o!.version + 1 })) throw new Retry();
        const difference = grossMinor! - expectedMinor;
        await postEntry(tx, { institution: temple.id, jurisdiction: temple.jurisdiction, module: 'shared', sourceKey: 'settlement|' + settlement.id, kind: 'settlement', postedBy: op.actor.personId,
          at, refs: { settlement: settlement.id, reference: settlement.reference }, memo: 'Provider settlement ' + settlement.reference, synthetic: settlement.synthetic },
        [['bank', settlement.netMinor], ['gatewayFees', feesMinor!], ['settlementReceivable', -expectedMinor], ['suspense', -difference]], core.policy);
        if (difference) {
          const ex: AccountsException = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, kind: 'settlement_mismatch', sourceId: settlement.id, amountMinor: difference,
            status: 'open', pending: true, raisedAt: at.toISOString(), raisedBy: op.actor.personId, detail: `Gross ${grossMinor} vs expected ${expectedMinor}`, ...synthetic(op) };
          await tx.insert('exceptions', ex);
        }
        await tx.append(event(op, settlement.status === 'matched' ? 'allowed' : 'allowed', place, settlement.id, { reference: redactText(settlement.reference), grossMinor: grossMinor!,
          feesMinor: feesMinor!, expectedMinor, differenceMinor: difference, orders: orderIds.length, status: settlement.status }));
        return settlement;
      });
    },
    // Resolution of an exception by an independent approver (authority instrument): the suspense balance is cleared to fees or to income.
    async resolveException(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hospitality.accounts.exception.resolve');
      const { ex, place } = await exceptionIn(op, body.exception);
      const extra = { initiatorPersonId: ex?.raisedBy, amountMinor: Math.abs(ex?.amountMinor ?? 0) };
      if (ex && ex.raisedBy === op.actor.personId && can(op, P.approve, place!, { ...extra, initiatorPersonId: ex.raisedBy + ':other' })) return refuse(op, 'self_review_refused', 403, place!, ex.id);
      await require(op, [P.approve], place, ex?.id, extra);
      const resolution = text(body.resolution, 5, 250);
      const target: AccountKey = body.clearTo === 'accommodationIncome' || body.clearTo === 'prasadaIncome' ? body.clearTo : 'gatewayFees';
      if (!resolution) return refuse(op, 'reason_required', 400, place!, ex!.id);
      return guarded(op, place!, ex!.id, async tx => {
        const at = tx.now();
        if (!await tx.update('exceptions', ex!.id, { status: 'open' }, { status: 'resolved', resolvedBy: op.actor.personId, resolvedAt: at.toISOString(), resolution: resolution! }, ['pending'])) {
          throw new Refusal('exception_already_resolved', 409);
        }
        if (ex!.kind === 'settlement_mismatch' && ex!.amountMinor) {
          await postEntry(tx, { institution: ex!.institution, jurisdiction: ex!.jurisdiction, module: 'shared', sourceKey: 'exception|' + ex!.id, kind: 'exception_resolution',
            postedBy: op.actor.personId, at, refs: { exception: ex!.id, source: ex!.sourceId }, memo: 'Settlement difference cleared', synthetic: ex!.synthetic },
          [['suspense', ex!.amountMinor], [target, -ex!.amountMinor]], core.policy);
        }
        await tx.append(event(op, 'allowed', place!, ex!.id, { kind: ex!.kind, amountMinor: ex!.amountMinor, clearTo: target, raisedBy: ex!.raisedBy, resolution: redactText(resolution!) }));
        return { ...ex!, status: 'resolved' as const };
      });
    },
    // Refund due paid at the counter or by bank transfer (offline payments). Online refunds are paid by the provider (payments module).
    async payRefund(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hospitality.accounts.refund.pay');
      const kind = body.kind === 'coupon' ? 'coupons' as const : 'bookings' as const;
      const reference = typeof body.target === 'string' ? body.target.trim() : '';
      let target = uuidPattern.test(reference) ? await store.get(kind, reference) : null;
      if (!target && reference.includes('/') && reference.length <= 64) {
        const { temple, place } = await ownTemple(op, [P.record]);
        target = (await store.find(kind, { institution: temple.id, number: reference }, 1))[0] ?? null;
        if (!target) return refuse(op, 'refund_reference_unknown', 404, place);
      }
      const place = target ? core.placeOf(target) : null;
      await require(op, [P.record], place, typeof body.target === 'string' ? body.target.slice(0, 64) : undefined);
      const via = body.via === 'bank' ? 'bank' as const : 'cash' as const;
      const due = target!.cancelled?.refundDueMinor ?? 0;
      if (!due || target!.payment?.mode === 'online') return refuse(op, 'no_offline_refund_due', 409, place!, target!.id);
      const gate = options.refundApprovals, twoLevel = !!gate && await gate.required(target!.institution);
      return guarded(op, place!, target!.id, async tx => {
        const g = gate ? await gate.take(tx, op.actor.personId, { module: kind === 'bookings' ? 'accommodation' : 'prasada', targetId: target!.id, number: target!.number,
          institution: target!.institution, jurisdiction: target!.jurisdiction, amountMinor: due }, twoLevel) : { proceed: true as const };
        if (!g.proceed) {
          await tx.append(event(op, 'allowed', place!, target!.id, { number: target!.number, amountMinor: due, stage: 'approval_requested' }));
          return { number: target!.number, amountMinor: due, via, awaitingApproval: true };
        }
        const posted = await postRefundPaid(tx, kind === 'bookings' ? 'accommodation' : 'prasada', target!, due, via, op.actor.personId, tx.now());
        if (posted === 'duplicate') throw new Refusal('refund_already_paid', 409);
        await tx.append(event(op, 'allowed', place!, target!.id, { number: target!.number, amountMinor: due, via }));
        return { number: target!.number, amountMinor: due, via };
      });
    },
    // Account map: codes per account key and the destination. Proposed by finance.reconcile; approved by a different adjustment.approve holder.
    async proposeMap(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hospitality.accounts.map.propose');
      const { temple, place } = await ownTemple(op, [P.record]);
      const raw = body.accounts && typeof body.accounts === 'object' && !Array.isArray(body.accounts) ? body.accounts as Record<string, unknown> : {};
      // A map proposed before the deposits account existed keeps working: the deposits account takes its default code.
      if (raw.depositsHeld === undefined) raw.depositsHeld = 'HSP-2200';
      const accounts = Object.fromEntries(accountKeys.map(k => [k, typeof raw[k] === 'string' && /^[A-Za-z0-9.-]{2,24}$/.test((raw[k] as string).trim()) ? (raw[k] as string).trim() : null]));
      const destination = body.destination === 'departmental' ? 'departmental' as const : 'local-sandbox' as const;
      const reason = text(body.reason, 5, 250);
      const invalid = Object.values(accounts).some(v => !v) ? 'invalid_account_code' : new Set(Object.values(accounts)).size !== accountKeys.length ? 'duplicate_account_code' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      return guarded(op, place, temple.id, async tx => {
        const version = (await tx.find('accountMaps', { institution: temple.id })).reduce((m, x) => Math.max(m, x.version), 0) + 1;
        const map: AccountsMap = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, version, accounts: accounts as Record<string, string>, destination,
          status: 'proposed', pending: true, proposedBy: op.actor.personId, proposedAt: tx.now().toISOString(), reason: reason!, ...synthetic(op) };
        if (await tx.insert('accountMaps', map) === 'duplicate') throw new Refusal('map_already_pending', 409);
        await tx.append(event(op, 'allowed', place, map.id, { version, destination, reason: redactText(reason!) }));
        return map;
      });
    },
    async decideMap(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hospitality.accounts.map.decide');
      const map = typeof body.map === 'string' && uuidPattern.test(body.map) ? await store.get('accountMaps', body.map) : null;
      const place: Place | null = map ? core.placeOf(map) : null;
      const extra = { initiatorPersonId: map?.proposedBy, amountMinor: 0 };
      if (map && map.proposedBy === op.actor.personId && can(op, P.approve, place!, { ...extra, initiatorPersonId: map.proposedBy + ':other' })) return refuse(op, 'self_review_refused', 403, place!, map.id);
      await require(op, [P.approve], place, map?.id, extra);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const reason = text(body.reason, 5, 250);
      if (!decision || !reason) return refuse(op, 'invalid_decision', 400, place!, map!.id);
      return guarded(op, place!, map!.id, async tx => {
        const set = { status: decision === 'approve' ? 'approved' as const : 'rejected' as const, decidedBy: op.actor.personId, decidedAt: tx.now().toISOString(), decisionReason: reason! };
        if (!await tx.update('accountMaps', map!.id, { status: 'proposed' }, set, ['pending'])) throw new Refusal('map_already_decided', 409);
        await tx.append({ ...event(op, 'allowed', place!, map!.id, { version: map!.version, decision, proposedBy: map!.proposedBy, reason: redactText(reason!) }), action: 'hospitality.accounts.map.' + decision });
        return { ...map!, ...set };
      });
    },
    // SH-02: reversal of a posted entry (any of the temple's journals). The entry is never edited (it may already be exported): a contra entry with
    // the debits and credits swapped is posted under `reversal|{sourceKey}` (unique, so an entry is reversed at most once) and goes out with the next
    // export. Needs adjustment approval power and a reason; the person who posted the entry cannot reverse it; a reversal is not itself reversed.
    async reverseEntry(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hospitality.accounts.reverse');
      const journal = body.journal === 'amenity' || body.journal === 'institutional' ? body.journal : body.journal === undefined || body.journal === 'hospitality' ? undefined : null;
      if (journal === null) return refuse(op, 'invalid_journal', 400);
      const kind = journalKind(journal);
      const reason = typeof body.reason === 'string' && body.reason.trim().length >= 5 ? body.reason.trim().slice(0, 200) : null;
      const id = typeof body.entry === 'string' && uuidPattern.test(body.entry) ? body.entry : null;
      const found = id ? await store.get(kind, id) : null;
      // Scope first: an entry of another temple is indistinguishable from a missing one.
      if (!found || found.institution !== op.actor.assignment?.institution) return refuse(op, 'entry_not_found', 404);
      const original = found, place = core.placeOf(original), temple = { id: original.institution };
      const extra = { initiatorPersonId: original.postedBy, amountMinor: original.totalMinor };
      if (original.kind === 'reversal') return refuse(op, 'reversal_not_reversible', 409, place, original.id);
      if (original.postedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, original.id);
      await require(op, [P.approve], place, original.id, extra);
      if (!reason) return refuse(op, 'reason_required', 400, place, original.id);
      return guarded(op, place, original.id, async tx => {
        const sourceKey = 'reversal|' + original.sourceKey;
        const [done] = await tx.find(kind, { institution: temple.id, sourceKey });
        if (done) return { entry: done, replayed: true };
        const at = tx.now().toISOString();
        const entry: HospitalityJournalEntry = { id: randomUUID(), institution: original.institution, ...(original.jurisdiction ? { jurisdiction: original.jurisdiction } : {}), sourceKey, kind: 'reversal',
          module: original.module, businessDay: istDay(new Date(at)), postedAt: at, postedBy: op.actor.personId, totalMinor: original.totalMinor,
          lines: original.lines.map(l => ({ ...l, debitMinor: l.creditMinor, creditMinor: l.debitMinor })), refs: { ...original.refs, reverses: original.id, reversesSourceKey: original.sourceKey },
          memo: 'Reversal of ' + original.memo + ': ' + reason, mapVersion: original.mapVersion, ...synthetic(op) };
        if (await tx.insert(kind, entry) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, entry.id, { reverses: original.id, journal: journal ?? 'hospitality', totalMinor: entry.totalMinor, wasExported: !!original.exportId, reason: redactText(reason) }));
        return { entry, replayed: false };
      });
    },
    // Export of unexported entries in one idempotent batch (request key). Needs an approved map naming the configured destination.
    async exportEntries(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hospitality.accounts.export');
      const { temple, place } = await ownTemple(op, [P.record]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      if (!requestKey) return refuse(op, 'request_key_required', 400, place);
      const destination = options.destination;
      if (!destination) return refuse(op, 'accounts_destination_not_configured', 409, place);
      const map = (await store.find('accountMaps', { institution: temple.id, status: 'approved' }, 200)).sort((a, b) => b.version - a.version)[0];
      if (!map || map.destination !== destination.name) return refuse(op, 'account_map_not_approved', 409, place, undefined, { destination: destination.name });
      // SH-02: one receiver for the temple's journals. The amenity and institutional journals carry demo account codes (no approved chart), so
      // they go only to the local sandbox; a departmental destination is refused until their codes are approved.
      const journal = body.journal === 'amenity' || body.journal === 'institutional' ? body.journal : undefined;
      if (body.journal !== undefined && body.journal !== 'hospitality' && !journal) return refuse(op, 'invalid_journal', 400, place);
      if (journal && destination.name !== 'local-sandbox') return refuse(op, 'journal_codes_not_approved', 409, place, undefined, { journal });
      const kind = journalKind(journal);
      const key = temple.id + '|' + (journal ? journal + '|' : '') + requestKey;
      // Entries are claimed for the batch (conditional on being unclaimed) before it is sent, so concurrent exports never send one entry twice.
      // A failed send keeps its entries for the retry under the same key; a send left unfinished for two minutes may be resent under that key
      // (the destination is idempotent by key); a rejected batch releases its entries for a corrected export under a new key.
      const claimed = await guarded(op, place, 'export:' + requestKey, async tx => {
        const [earlier] = await tx.find('exports', { institution: temple.id, key });
        const at = tx.now().toISOString();
        if (earlier && earlier.status === 'sent') return { done: earlier };
        if (earlier?.status === 'rejected') throw new Refusal('export_rejected_use_new_key', 409, { error: earlier.error ?? '' });
        if (earlier?.status === 'sending' && Date.parse(at) - Date.parse(earlier.at) < 120_000) throw new Refusal('export_in_progress', 409);
        if (earlier) {
          if (!await tx.update('exports', earlier.id, { status: earlier.status, at: earlier.at }, { status: 'sending', at })) throw new Retry();
          // A batch failed by the release before claims (pre-GCP batch 2) left its entries unclaimed: claim them now, so the retry and a later
          // export never both send one (found by the batch 3 migration rehearsal). An entry another batch already carries is refused.
          for (const id of earlier.entryIds) {
            if (await tx.update(kind, id, { exportId: null }, { exportId: earlier.id })) continue;
            if ((await tx.get(kind, id))?.exportId !== earlier.id) throw new Refusal('export_entry_claimed_elsewhere', 409, { entry: id });
          }
          return { record: { ...earlier, status: 'sending' as const, at } };
        }
        const entries = (await tx.find(kind, { institution: temple.id })).filter(e => !e.exportId).sort((a, b) => a.postedAt.localeCompare(b.postedAt)).slice(0, 500);
        if (!entries.length) throw new Refusal('nothing_to_export', 409);
        const record: AccountsExport = { id: randomUUID(), institution: temple.id, key, entryIds: entries.map(e => e.id), totalMinor: entries.reduce((t, e) => t + e.totalMinor, 0),
          mapVersion: map.version, destination: destination.name, ...(journal ? { journal } : {}), status: 'sending', by: op.actor.personId, at, ...synthetic(op) };
        if (await tx.insert('exports', record) === 'duplicate') throw new Retry();
        for (const e of entries) if (!await tx.update(kind, e.id, { exportId: null }, { exportId: record.id })) throw new Retry();
        return { record };
      });
      if (claimed.done) { await store.record(event(op, 'allowed', place, claimed.done.id, { replayed: true, entries: claimed.done.entryIds.length })); return { export: claimed.done, replayed: true }; }
      const record0 = claimed.record!;
      const entries = (await store.find(kind, { institution: temple.id }, 50000)).filter(e => record0.entryIds.includes(e.id)).sort((a, b) => a.postedAt.localeCompare(b.postedAt));
      // The journal keeps the codes it was posted with; the export states every line in the approved map's codes (pilot codes and earlier
      // map versions are translated through their account keys), so the destination never receives a placeholder code.
      const keyOf = new Map<string, string>(Object.entries(core.policy.accounts.accounts).map(([k, c]) => [c, k]));
      for (const m of (await store.find('accountMaps', { institution: temple.id, status: 'approved' }, 200)).sort((a, b) => a.version - b.version)) for (const [k, c] of Object.entries(m.accounts)) keyOf.set(c, k);
      const restate = (l: HospitalityJournalLine) => journal ? l : ({ ...l, account: map.accounts[keyOf.get(l.account) ?? ''] ?? l.account });
      const batch: ExportBatch = { key, institution: temple.id, mapVersion: map.version, ...(journal ? { journal } : {}), entries: entries.map(e => ({ sourceKey: e.sourceKey, businessDay: e.businessDay, lines: e.lines.map(restate), refs: e.refs })) };
      const result = await destination.send(batch);
      return guarded(op, place, 'export:' + requestKey, async tx => {
        const at = tx.now().toISOString();
        const status = result.ok ? 'sent' as const : 'rejected' in result && result.rejected ? 'rejected' as const : 'failed' as const;
        const set = { status, ...(result.ok ? { destinationRef: result.ref } : { error: result.error }) };
        if (!await tx.update('exports', record0.id, { status: 'sending', at: record0.at }, set, result.ok ? ['error'] : [])) throw new Refusal('export_changed', 409);
        if (status === 'rejected') for (const id of record0.entryIds) if (!await tx.update(kind, id, { exportId: record0.id }, {}, ['exportId'])) throw new Retry();
        const record: AccountsExport = { ...record0, ...set };
        if (!result.ok) {
          const rejected = status === 'rejected';
          await tx.insert('exceptions', { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, kind: rejected ? 'export_rejected' : 'export_failed', sourceId: record.id, amountMinor: 0, status: 'open',
            pending: true, raisedAt: at, raisedBy: op.actor.personId, detail: (rejected ? 'Export rejected by the destination (correct by reversal, then export under a new key): ' : 'Export failed: ') + result.error, ...synthetic(op) });
        }
        await tx.append({ ...event(op, result.ok ? 'allowed' : 'denied', place, record.id, { entries: entries.length, totalMinor: record.totalMinor, destination: destination.name,
          mapVersion: map.version, journal: journal ?? 'hospitality', ...(result.ok ? {} : { error: result.error }) }), ...(result.ok ? {} : { reason: status === 'rejected' ? 'export_rejected' : 'export_failed' }) });
        return { export: record, replayed: false };
      });
    },
  };
}
export type HospitalityAccounts = ReturnType<typeof makeHospitalityAccounts>;

// Optional guest deposit (Phase 5 round 2): held as a liability, never income; a deduction approved by the EO moves only that part to income; the rest goes back once.
export const postDepositHeld = (tx: HospitalityTx, src: Source, amountMinor: number, mode: string, by: string, at: Date) =>
  postEntry(tx, { institution: src.institution, jurisdiction: src.jurisdiction, module: 'accommodation', sourceKey: 'deposit|' + src.id, kind: 'deposit_held', postedBy: by, at,
    refs: { source: src.id, number: src.number, mode }, memo: 'Deposit held ' + src.number, synthetic: src.synthetic }, [[holdingOf(mode), amountMinor], ['depositsHeld', -amountMinor]]);
export const postDepositDeduction = (tx: HospitalityTx, src: Source, deductionId: string, amountMinor: number, by: string, at: Date) =>
  postEntry(tx, { institution: src.institution, jurisdiction: src.jurisdiction, module: 'accommodation', sourceKey: 'deposit-deduct|' + src.id + '|' + deductionId, kind: 'deposit_deduction', postedBy: by, at,
    refs: { source: src.id, number: src.number }, memo: 'Deposit deduction ' + src.number, synthetic: src.synthetic }, [['depositsHeld', amountMinor], ['accommodationIncome', -amountMinor]]);
export const postDepositReturned = (tx: HospitalityTx, src: Source, amountMinor: number, mode: string, by: string, at: Date) =>
  postEntry(tx, { institution: src.institution, jurisdiction: src.jurisdiction, module: 'accommodation', sourceKey: 'deposit-return|' + src.id, kind: 'deposit_returned', postedBy: by, at,
    refs: { source: src.id, number: src.number, mode }, memo: 'Deposit returned ' + src.number, synthetic: src.synthetic }, [['depositsHeld', amountMinor], [holdingOf(mode), -amountMinor]]);
