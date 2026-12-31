// Procurement (pre-GCP batch 4): M07-01 budget heads, multi-line indents, quotations, priced purchase orders under budget and authority with
// tender and rate-contract sourcing; M07-03 supplier invoices with a three-way match (order, goods receipt, invoice), exceptions, approval,
// simulated payment and journal postings; M12-02 sanitation consumables bought through the same path and contractor onboarding.
//
//   budget head (accountant) ─► approved by a different person with an authority instrument covering the allotment (PX-2)
//   indent (kitchen lead / EO, 1..n lines, budget head) ─► approved by a different person, authority covering the estimate (PX-1)
//   quotations from verified vendors (procurement officer)  │  awarded tender  │  active rate contract          (PX-3)
//   purchase order (procurement officer, priced, synthetic GST) ─► approved by a different person (not the preparer or raiser), authority covering
//       the value; the budget is committed; each ingredient or other-goods line opens an approved purchase request for the existing goods receipt path (PX-4)
//   goods receipt: ingredients and other goods (GK-1) through src/stores.ts; sanitation consumables here into the sanitation store (PX-13)
//   supplier invoice (accountant) ─► three-way match per line: rate = order rate, quantity ≤ accepted and not yet invoiced, tax = computed (PX-5)
//       matched ─► approved by a finance approver (not the recorder, authority covering the payable) ─► budget spent; journal (PX-6, PX-8)
//       exception ─► cannot be approved; rejected with a reason (the supplier issues a corrected invoice)
//   payment release (accountant) through the payment adapter (simulated, idempotent by invoice) ─► journal: payable against bank
//
// Every change runs in one transaction with its evidence (allowed and refused) on the shared chain; request keys make retries idempotent;
// records are fenced by version; another temple's record is refused like a missing one. Writes need the temple's 'procurement' module
// (separate Ministry activation) and, in production, every PX rule decided by the department (src/procurement-policy.ts).
import { createHash, randomUUID } from 'node:crypto';
import type { EvidenceEvent, EvidenceInput } from './evidence.ts';
import { redactNote, redactText } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import { Refusal, Retry, addDays, hospitalityCore, keyPattern, refPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HistoryEntry, HospitalityJournalEntry, Kinds, HospitalityStore, HospitalityTx, ProcBudget, ProcIndent, ProcInvoice, ProcLine, ProcOnboarding, ProcOrder, ProcOrderLine, ProcQuote,
  PurchaseRequest, SanitationMove, TenderVendor } from './hospitality-store.ts';
import { goodsKinds, goodsUnits, moduleKey } from './hospitality-store.ts';
import { gstPercentOf, pct, procurementAccounts, procurementMapVersion, procurementPending, procurementSettings } from './procurement-policy.ts';
import type { ProcurementAccount, ProcurementSettings } from './procurement-policy.ts';
import type { TempleRecord } from './registry.ts';
import { assignmentWorkspace, policyVersion } from './roles.ts';
import type { PayoutSeam } from './sanitation-simulators.ts';
import { istDay } from './settlement.ts';
import { goodsKey, isGoodsKind, isGoodsUnit } from './stores.ts';

const storesOwnsConsumables = true as boolean;
export type ProcurementOptions = HospitalityOptions & { payout?: PayoutSeam; evidenceLog?: { all(): Promise<EvidenceEvent[]> } };
export const procurementPermissions = {
  raise: 'purchase.request.raise', approve: 'purchase.request.approve', buyer: 'tender.draft', receive: 'stores.receipt.record',
  invoiceRecord: 'contract.invoice.record', invoiceApprove: 'contract.payment.approve', release: 'contract.payment.release',
  read: ['finance.review', 'procurement.review', 'purchase.request.raise', 'purchase.request.approve', 'tender.draft', 'tender.route', 'stores.receipt.record', 'contract.invoice.record', 'contract.payment.approve',
    'contract.payment.release', 'temple.operations.read', 'audit.read'],
} as const;
const P = procurementPermissions;
export const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
export const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>): HistoryEntry => ({ at, by, action, ...(detail ? { detail } : {}) });
const headPattern = /^[A-Z0-9][A-Z0-9.-]{1,15}$/;
export const intOf = (v: unknown, min = 1, max = 10_000_000) => { const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,10}$/.test(v.trim()) ? Number(v.trim()) : NaN; return Number.isInteger(n) && n >= min && n <= max ? n : null; };
export const keyOf = (body: Record<string, unknown>) => typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
export const idOf = (v: unknown) => typeof v === 'string' && uuidPattern.test(v) ? v : null;
export const refOf = (v: unknown) => typeof v === 'string' && refPattern.test(v.trim()) ? v.trim() : null;
// Financial year (April–March) of an IST day: '2026-27'.
export const fiscalYearOf = (day: string) => { const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7)); const s = m >= 4 ? y : y - 1; return `${s}-${String((s + 1) % 100).padStart(2, '0')}`; };
// Lines "n=VALUE" (one per line or comma separated) or an object { n: value }.
export const pairs = (v: unknown): [string, string][] => v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v as Record<string, unknown>).map(([k, x]) => [k.trim(), String(x).trim()])
  : (typeof v === 'string' ? v.split(/[\r\n,]+/) : Array.isArray(v) ? v.map(String) : []).map(x => x.trim()).filter(Boolean).map(x => { const [k, ...rest] = x.split('='); return [(k ?? '').trim(), rest.join('=').trim()] as [string, string]; });
export const debarred = (v: Pick<TenderVendor, 'debarment'>, day: string) => !!v.debarment && !v.debarment.liftedAt && v.debarment.from <= day && day <= v.debarment.until;
const systemActor = 'system:procurement';

// ---- Shared context for the batch-4 services (procurement, tender market, tender controls, maintenance bills) ----
export function makeProcurementContext(store: HospitalityStore, access: FundAccess, options: ProcurementOptions) {
  const core = hospitalityCore(store, access, options);
  const { refuse, can, readAs, reasonFor } = core;
  const production = !!options.production;
  const settingsOf = async (t: Pick<TempleRecord, 'stateScope' | 'jurisdiction'>) => {
    const approved = await store.find('rules', { scopeKey: t.stateScope + '|' + t.jurisdiction, status: 'approved' }, 500);
    return procurementSettings(approved.filter(v => v.rule.startsWith('PX-')), production);
  };
  const templeOf = async (institution: string) => (await options.registry.temple(institution))!;
  // Production gate: every write is refused until the department has decided every PX rule for this district.
  async function gate(op: Operation, temple: Pick<TempleRecord, 'id' | 'stateScope' | 'jurisdiction'>, place: Place) {
    const s = await settingsOf(temple);
    if (production && !s.productionReady) return refuse(op, 'procurement_rules_pending', 409, place, temple.id, { missing: s.missing.join(',') });
    return s;
  }
  const numberFor = async (tx: HospitalityTx, institution: string, series: string) => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'PROC-' + series);
    return { seq, number: `${temple?.registryCode ?? institution}/${series}/${String(seq).padStart(6, '0')}` };
  };
  // The active assignment's temple, for a temple-side reader or actor holding one of `permissions` (approval powers read as "someone else's").
  async function myTemple(op: Operation, permissions: readonly string[] = P.read) {
    const a = op.actor.assignment;
    const temple = a && assignmentWorkspace(a.role) === 'temple' ? await options.registry.temple(a.institution) : null;
    if (!temple) return refuse(op, a ? reasonFor(op, [...permissions]) : 'assignment_required', 403);
    const place = { id: temple.id, jurisdiction: temple.jurisdiction } as Place;
    if (!permissions.some(p => can(op, p, place, readAs(op)) || can(op, p, place))) return refuse(op, reasonFor(op, [...permissions], place), 403, place, temple.id);
    return { temple, place };
  }
  const systemEvent = (action: string, institution: string, jurisdiction: string | undefined, record: string, at: Date, detail: EvidenceInput['detail']): EvidenceInput =>
    ({ actor: systemActor, actorType: 'service', action, outcome: 'allowed', institution, jurisdiction, record, correlation: randomUUID(), at, policyVersion, detail } as EvidenceInput);
  // A balanced entry in the procurement journal (unique per temple and source key, so a retried change never posts twice) (PX-8).
  async function post(tx: HospitalityTx, src: { institution: string; jurisdiction?: string; id: string; number: string; synthetic?: boolean }, sourceKey: string, kind: string,
    legs: [ProcurementAccount, number, number][], by: string, at: Date, refs: Record<string, string> = {}): Promise<HospitalityJournalEntry | null> {
    const lines = legs.filter(([, d, c]) => d > 0 || c > 0).map(([a, d, c]) => ({ account: procurementAccounts[a].code, name: procurementAccounts[a].name, debitMinor: d, creditMinor: c }));
    const debit = lines.reduce((n, l) => n + l.debitMinor, 0), credit = lines.reduce((n, l) => n + l.creditMinor, 0);
    if (!lines.length || debit !== credit || lines.some(l => !Number.isSafeInteger(l.debitMinor) || !Number.isSafeInteger(l.creditMinor) || l.debitMinor < 0 || l.creditMinor < 0)) throw new Error('procurement_journal_unbalanced');
    const e: HospitalityJournalEntry = { id: randomUUID(), institution: src.institution, ...(src.jurisdiction ? { jurisdiction: src.jurisdiction } : {}), sourceKey, kind, module: 'procurement',
      businessDay: istDay(at), postedAt: at.toISOString(), postedBy: by, lines, totalMinor: debit, memo: kind.replaceAll('_', ' ') + ' ' + src.number, mapVersion: procurementMapVersion,
      refs: { source: src.id, number: src.number, ...refs }, ...(src.synthetic ? { synthetic: true } : {}) };
    if (await tx.insert('procJournal', e) === 'duplicate') throw new Retry();
    return e;
  }
  // Whether the batch-4 links (journal, tax, onboarding checks) apply at a temple: the procurement module is active there.
  const linked = async (reader: { get: HospitalityTx['get'] }, institution: string) => ((await reader.get('modules', moduleKey(institution, 'procurement')))?.state ?? 'not_requested') === 'active';
  const lineageEvents = async (institution: string, ids: Set<string>) => options.evidenceLog
    ? (await options.evidenceLog.all()).filter(e => e.institution === institution && e.record && ids.has(e.record))
      .map(e => ({ seq: e.seq, at: e.at, action: e.action, outcome: e.outcome, reason: e.reason ?? null, actor: e.actor, role: e.role ?? null, record: e.record!, detail: e.detail ?? {} }))
    : null;
  return { store, core, options, production, settingsOf, templeOf, gate, numberFor, myTemple, systemEvent, post, linked, lineageEvents };
}
export type ProcurementCtx = ReturnType<typeof makeProcurementContext>;

// Order line totals with the synthetic GST of the line's category (PX-7).
export function priceLines(lines: ProcLine[], s: ProcurementSettings): ProcOrderLine[] {
  return lines.map(l => { const net = l.quantity * l.rateMinor, taxPercent = gstPercentOf(s, l.category); return { ...l, taxPercent, netMinor: net, taxMinor: pct(net, taxPercent), receivedQty: 0, acceptedQty: 0, invoicedQty: 0 }; });
}
// Three-way match of one invoice line against the order line and what was accepted at receipt and not yet invoiced (PX-5).
export function matchLine(line: ProcOrderLine | undefined, accepted: number, inv: { quantity: number; rateMinor: number; taxMinor: number }, s: ProcurementSettings) {
  if (!line) return { maxQty: 0, rateMinor: 0, taxMinor: 0, issues: ['line_not_on_order'] };
  const maxQty = Math.max(0, accepted - line.invoicedQty);
  const issues: string[] = [];
  if (inv.quantity * 100 > maxQty * (100 + s.quantityTolerancePercent)) issues.push(accepted - line.invoicedQty <= 0 ? 'nothing_left_to_invoice' : 'quantity_above_accepted');
  if (Math.abs(inv.rateMinor - line.rateMinor) * 100 > line.rateMinor * s.rateTolerancePercent) issues.push('rate_differs_from_order');
  const taxMinor = pct(inv.quantity * inv.rateMinor, line.taxPercent);
  if (Math.abs(inv.taxMinor - taxMinor) > s.taxToleranceMinor) issues.push('tax_differs_from_computed');
  return { maxQty, rateMinor: line.rateMinor, taxMinor, issues };
}

// Ingredient and other-goods lines are received in stores against the request the order opened; a reader sees those quantities on the order line
// (the stored line is only counted up for consumables, which are received on the order itself).
export const withReceipts = (o: ProcOrder, requests: PurchaseRequest[]): ProcOrder => ({ ...o, lines: o.lines.map(l => {
  const r = l.requestId ? requests.find(x => x.id === l.requestId) : undefined;
  return r ? { ...l, receivedQty: r.receivedQty, acceptedQty: r.acceptedQty } : l; }) });

export function makeProcurement(ctx: ProcurementCtx) {
  const { store, core, options, gate, numberFor, myTemple, post, settingsOf, templeOf } = ctx;
  const { operation, event, refuse, require, guarded, can, decide, placeOf, synthetic, activeIn, readAs, moduleOf } = core;
  async function load<K extends 'procBudgets' | 'procIndents' | 'procOrders' | 'procInvoices' | 'procOnboarding'>(op: Operation, kind: K, id: unknown, permissions: string[], extra?: (d: Kinds[K]) => Record<string, unknown>) {
    const doc = idOf(id) ? await store.get(kind, id as string) : null;
    await require(op, permissions, doc ? placeOf(doc) : null, typeof id === 'string' ? id.slice(0, 64) : undefined, doc && extra ? extra(doc) : undefined);
    const temple = await templeOf(doc!.institution);
    const s = await gate(op, temple, placeOf(doc!));
    return { doc: doc!, place: placeOf(doc!), temple, s: s.settings, policy: s.policy };
  }
  const reasonOf = (b: Record<string, unknown>) => text(b.reason, 5, 300);
  const replayed = async <T extends { id: string; number: string }>(tx: HospitalityTx, op: Operation, place: Place, found: T | undefined, same: (x: T) => boolean) => {
    if (!found) return null;
    if (!same(found)) throw new Refusal('request_key_reused', 409, { number: found.number });
    await tx.append(event(op, 'allowed', place, found.id, { number: found.number, replayed: true }));
    return found;
  };
  async function vendorOk(tx: { get: HospitalityTx['get'] }, institution: string, vendorId: string, day: string) {
    const v = await tx.get('tenderVendors', vendorId);
    if (!v || v.institution !== institution) throw new Refusal('vendor_not_found', 404);
    if (v.status !== 'verified') throw new Refusal('vendor_not_verified', 409, { vendor: v.number });
    if (debarred(v, day)) throw new Refusal('vendor_debarred', 409, { vendor: v.number, until: v.debarment!.until });
    return v;
  }

  // Approve (matched only) or reject (matched or exception; a matched rejection frees the reserved quantities). Approval spends the budget and posts.
  // `exceptionMode` (invoice exceptions): the invoice must be an exception; approving accepts the exception, and the quantities are reserved on the order now, as a matched invoice does when recorded.
  async function decideInvoiceAs(session: string, body: Record<string, unknown>, exceptionMode: boolean) {
    const op = await operation(session, exceptionMode ? 'procurement.invoice.exception.decide' : 'procurement.invoice.decide');
    const { doc: inv, place, s } = await load(op, 'procInvoices', body.invoice, [P.invoiceApprove], x => ({ initiatorPersonId: x.recordedBy, amountMinor: x.payableMinor }));
    if ((s.paymentApproverNotRecorder || exceptionMode) && inv.recordedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, inv.id);
    if (exceptionMode && inv.status !== 'exception') return refuse(op, inv.status === 'matched' ? 'invoice_not_an_exception' : 'invoice_already_decided', 409, place, inv.id, { status: inv.status });
    const decision = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null, reason = reasonOf(body);
    if (!decision || !reason) return refuse(op, !reason ? 'reason_required' : 'invalid_decision', 400, place, inv.id);
    if (decision === 'approved' && inv.status === 'exception' && !exceptionMode) return refuse(op, 'invoice_has_exceptions', 409, place, inv.id, { exceptions: inv.exceptions.join(',') });
    const authority = decide(op, P.invoiceApprove, place, { initiatorPersonId: inv.recordedBy, amountMinor: inv.payableMinor });
    return guarded(op, place, inv.id, async tx => {
      await activeIn(tx, inv.institution, 'procurement');
      const f = (await tx.get('procInvoices', inv.id))!;
      if (f.status !== 'matched' && f.status !== 'exception') throw new Refusal('invoice_already_decided', 409, { status: f.status });
      if (decision === 'approved' && f.status !== 'matched' && !exceptionMode) throw new Refusal('invoice_has_exceptions', 409);
      if (exceptionMode && f.status !== 'exception') throw new Refusal('invoice_not_an_exception', 409, { status: f.status });
      const at = tx.now().toISOString(), dec = { by: op.actor.personId, at, outcome: decision!, reason: reason!, authorityReference: authority?.authorityReference ?? '', ...(exceptionMode && decision === 'approved' ? { acceptedExceptions: f.exceptions } : {}) };
      const o = (await tx.get('procOrders', f.orderId))!;
      let journal: HospitalityJournalEntry | null = null;
      if (decision === 'approved') {
        const b = (await tx.get('procBudgets', o.budgetId))!;
        if (!await tx.update('procBudgets', b.id, { version: b.version }, { spentMinor: b.spentMinor + f.grossMinor, committedMinor: Math.max(0, b.committedMinor - f.grossMinor), version: b.version + 1,
          history: [...b.history, entry(op.actor.personId, at, 'spent', { invoice: f.number, amountMinor: f.grossMinor })] })) throw new Retry();
        // An accepted exception was not reserved when it was recorded: the invoiced quantities are taken on the order now.
        const reserved = exceptionMode ? { lines: o.lines.map(l => { const x = f.lines.find(y => y.n === l.n); return x ? { ...l, invoicedQty: l.invoicedQty + x.quantity } : l; }) } : {};
        if (!await tx.update('procOrders', o.id, { version: o.version }, { invoicedMinor: o.invoicedMinor + f.grossMinor, ...reserved, version: o.version + 1 })) throw new Retry();
        if (s.postToJournal) {
          // Ingredients and other goods are both stock held in stores; only sanitation consumables post to their own expense account.
          const net = (consumable: boolean) => f.lines.filter(l => (o.lines.find(x => x.n === l.n)?.kind === 'consumable') === consumable).reduce((n, l) => n + l.netMinor, 0);
          journal = await post(tx, f, 'proc-invoice|' + f.id, 'supplier_invoice', [['inventory', net(false), 0], ['consumables', net(true), 0], ['gstInput', f.taxMinor, 0],
            ['payables', 0, f.payableMinor], ['tdsPayable', 0, f.tdsMinor]], op.actor.personId, tx.now(), { order: o.number, vendor: f.vendorName });
        }
      } else if (f.status === 'matched') {
        const lines = o.lines.map(l => { const x = f.lines.find(y => y.n === l.n); return x ? { ...l, invoicedQty: Math.max(0, l.invoicedQty - x.quantity) } : l; });
        if (!await tx.update('procOrders', o.id, { version: o.version }, { lines, version: o.version + 1 })) throw new Retry();
      }
      if (!await tx.update('procInvoices', f.id, { version: f.version }, { status: decision!, decision: dec, version: f.version + 1, history: [...f.history, entry(op.actor.personId, at, decision!)] })) throw new Retry();
      await tx.append({ ...event(op, 'allowed', place, f.id, { number: f.number, order: f.orderNumber, decision: decision!, payableMinor: f.payableMinor, recordedBy: f.recordedBy, exceptions: f.exceptions.join(',') || 'none',
        journal: journal?.id ?? 'none', authorityReference: redactText(dec.authorityReference), reason: redactText(reason!), ...(exceptionMode ? { exceptionAccepted: decision === 'approved' } : {}) }), action: 'procurement.invoice.' + (exceptionMode ? 'exception.' : '') + (decision === 'approved' ? 'approve' : 'reject') });
      return { invoice: { ...f, status: decision!, decision: dec } as ProcInvoice, journal };
    });
  }

  return {
    pending: procurementPending,
    // ---- Budget heads (PX-2): recorded by the accountant, approved by a different person with an authority instrument covering the allotment. ----
    async recordBudget(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.budget.record');
      const { temple, place } = await core.ownTemple(op, [P.invoiceRecord]);
      await gate(op, temple, place);
      const requestKey = keyOf(body), head = typeof body.head === 'string' && headPattern.test(body.head.trim().toUpperCase()) ? body.head.trim().toUpperCase() : null;
      const name = text(body.name, 3, 80), allotted = toPaise(body.amount), fiscalYear = typeof body.fiscalYear === 'string' && /^\d{4}-\d{2}$/.test(body.fiscalYear) ? body.fiscalYear : fiscalYearOf(istDay(op.at));
      const invalid = !requestKey ? 'request_key_required' : !head ? 'invalid_budget_head' : !name ? 'name_required' : allotted === null || allotted <= 0 ? 'invalid_amount' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, temple.id, 'procurement');
        const [seen] = await tx.find('procBudgets', { institution: temple.id, requestKey });
        const again = await replayed(tx, op, place, seen, x => x.head === head && x.allottedMinor === allotted && x.recordedBy === op.actor.personId);
        if (again) return { budget: again, replayed: true };
        const at = tx.now().toISOString(), { seq, number } = await numberFor(tx, temple.id, 'BGT');
        const budget: ProcBudget = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey: requestKey!, head: head!, name: name!, fiscalYear,
          allottedMinor: allotted!, committedMinor: 0, spentMinor: 0, status: 'pending', recordedBy: op.actor.personId, recordedAt: at, version: 1, history: [entry(op.actor.personId, at, 'recorded')], ...synthetic(op) };
        if (await tx.insert('procBudgets', budget) === 'duplicate') throw new Refusal('budget_head_exists', 409, { head: head!, fiscalYear });
        await tx.append(event(op, 'allowed', place, budget.id, { number, head: head!, fiscalYear, allottedMinor: allotted! }));
        return { budget, replayed: false };
      });
    },
    async decideBudget(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.budget.decide');
      const pre = idOf(body.budget) ? await store.get('procBudgets', body.budget as string) : null;
      const { doc: b, place, s } = await load(op, 'procBudgets', body.budget, [P.approve], d => ({ initiatorPersonId: d.recordedBy, amountMinor: d.allottedMinor }));
      void pre;
      if (s.budgetIndependentApproval && b.recordedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, b.id);
      const decision = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null, reason = reasonOf(body);
      if (!decision || !reason) return refuse(op, !reason ? 'reason_required' : 'invalid_decision', 400, place, b.id);
      const authority = decide(op, P.approve, place, { initiatorPersonId: b.recordedBy, amountMinor: b.allottedMinor });
      return guarded(op, place, b.id, async tx => {
        await activeIn(tx, b.institution, 'procurement');
        const at = tx.now().toISOString();
        const d = { by: op.actor.personId, at, outcome: decision!, reason: reason!, authorityReference: authority?.authorityReference ?? '' };
        if (!await tx.update('procBudgets', b.id, { status: 'pending', version: b.version }, { status: decision!, decision: d, version: b.version + 1, history: [...b.history, entry(op.actor.personId, at, decision!)] })) throw new Refusal('budget_already_decided', 409);
        await tx.append({ ...event(op, 'allowed', place, b.id, { number: b.number, head: b.head, allottedMinor: b.allottedMinor, decision: decision!, recordedBy: b.recordedBy, authorityReference: redactText(d.authorityReference), reason: redactText(reason!) }),
          action: 'procurement.budget.' + (decision === 'approved' ? 'approve' : 'reject') });
        return { budget: { ...b, status: decision!, decision: d } as ProcBudget };
      });
    },

    // ---- M07-01 indents: one or more lines (ingredient, sanitation consumable or other goods), each with quantity and estimated rate, charged to an approved head. ----
    async raiseIndent(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.indent.raise');
      const { temple, place } = await core.ownTemple(op, [P.raise]);
      const s = (await gate(op, temple, place)).settings;
      const requestKey = keyOf(body), purpose = text(body.purpose, 5, 200), today = istDay(op.at);
      const requiredBy = validDay(body.requiredBy) ? body.requiredBy : null;
      const budget = idOf(body.budget) ? await store.get('procBudgets', body.budget as string) : null;
      // Lines: "ingredient:<id> | consumable:<id>; quantity; estimated rate (rupees)" per line, or an array of { kind, item, quantity, rate }.
      // GK-1, other goods: "goods:<goods kind>; quantity; estimated rate (rupees); name; unit" ({ kind: 'goods', item: <goods kind>, quantity, rate, name, unit }).
      const raw = Array.isArray(body.lines) ? body.lines as Record<string, unknown>[] : typeof body.lines === 'string' ? body.lines.split(/\r?\n/).map(x => x.trim()).filter(Boolean).map(x => {
        const [ref, quantity, rate, name, unit] = x.split(';').map(y => y.trim()); const [kind, item] = (ref ?? '').split(':'); return { kind, item, quantity, rate, name, unit }; }) : [];
      const lines: ProcLine[] = [];
      let invalid: string | null = !requestKey ? 'request_key_required' : !purpose ? 'purpose_required' : !requiredBy || requiredBy < today ? 'invalid_required_date'
        : !budget || budget.institution !== temple.id ? 'budget_not_found' : budget.status !== 'approved' ? 'budget_not_approved' : budget.fiscalYear !== fiscalYearOf(today) ? 'budget_not_current'
        : !raw.length ? 'lines_required' : raw.length > s.maxIndentLines ? 'too_many_lines' : null;
      for (const [i, r] of raw.entries()) {
        if (invalid) break;
        if (r.kind === 'goods') {
          const name = text(r.name, 2, 80), quantity = intOf(r.quantity), rate = toPaise(r.rate);
          if (!isGoodsKind(r.item)) { invalid = 'invalid_kind'; break; }
          if (!name) { invalid = 'goods_name_required'; break; }
          if (!isGoodsUnit(r.unit)) { invalid = 'invalid_unit'; break; }
          if (!quantity || rate === null || rate < 1) { invalid = 'invalid_line'; break; }
          const itemId = goodsKey(r.item, name, r.unit);
          if (lines.some(l => l.itemId === itemId)) { invalid = 'duplicate_line'; break; }
          lines.push({ n: i + 1, kind: 'goods', goods: { kind: r.item }, itemId, name, unit: r.unit, quantity, rateMinor: rate, category: 'goods' });
          continue;
        }
        const kind = r.kind === 'ingredient' || r.kind === 'consumable' ? r.kind : null, itemId = idOf(r.item);
        const quantity = intOf(r.quantity), rate = toPaise(r.rate);
        const item = !kind || !itemId ? null : kind === 'ingredient' ? await store.get('ingredients', itemId) : await store.get('sanitationItems', itemId);
        if (!item || item.institution !== temple.id || item.status !== 'active') { invalid = 'item_not_found'; break; }
        if (!quantity || rate === null || rate < 1) { invalid = 'invalid_line'; break; }
        if (lines.some(l => l.kind === kind && l.itemId === itemId)) { invalid = 'duplicate_line'; break; }
        lines.push({ n: i + 1, kind: kind!, itemId: itemId!, name: item.name, unit: item.unit, quantity, rateMinor: rate, category: 'goods' });
      }
      if (invalid) return refuse(op, invalid, invalid.endsWith('not_found') ? 404 : invalid === 'budget_not_approved' || invalid === 'budget_not_current' ? 409 : 400, place, undefined, { field: invalid });
      const estimate = lines.reduce((n, l) => n + l.quantity * l.rateMinor, 0);
      const print = fingerprint({ purpose, requiredBy, budget: budget!.id, lines });
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, temple.id, 'procurement');
        const [seen] = await tx.find('procIndents', { institution: temple.id, requestKey });
        const again = await replayed(tx, op, place, seen, x => x.fingerprint === print && x.raisedBy === op.actor.personId);
        if (again) return { indent: again, replayed: true };
        const at = tx.now().toISOString(), { seq, number } = await numberFor(tx, temple.id, 'IND');
        const indent: ProcIndent = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, purpose: purpose!, requiredBy: requiredBy!,
          budgetId: budget!.id, budgetHead: budget!.head, lines, estimateMinor: estimate, status: 'pending', raisedBy: op.actor.personId, raisedAt: at, version: 1,
          history: [entry(op.actor.personId, at, 'raised', { lines: lines.length, estimateMinor: estimate })], ...synthetic(op) };
        if (await tx.insert('procIndents', indent) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, indent.id, { number, lines: lines.length, estimateMinor: estimate, budgetHead: budget!.head, requiredBy: requiredBy!, purpose: redactText(purpose!) }));
        return { indent, replayed: false };
      });
    },
    async decideIndent(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.indent.decide');
      const pre = idOf(body.indent) ? await store.get('procIndents', body.indent as string) : null;
      if (pre && pre.raisedBy === op.actor.personId && can(op, P.approve, placeOf(pre), { initiatorPersonId: pre.raisedBy + ':other', amountMinor: pre.estimateMinor })) return refuse(op, 'self_review_refused', 403, placeOf(pre), pre.id);
      const { doc: d, place } = await load(op, 'procIndents', body.indent, [P.approve], x => ({ initiatorPersonId: x.raisedBy, amountMinor: x.estimateMinor }));
      const decision = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null, reason = reasonOf(body);
      if (!decision || !reason) return refuse(op, !reason ? 'reason_required' : 'invalid_decision', 400, place, d.id);
      const authority = decide(op, P.approve, place, { initiatorPersonId: d.raisedBy, amountMinor: d.estimateMinor });
      return guarded(op, place, d.id, async tx => {
        await activeIn(tx, d.institution, 'procurement');
        const at = tx.now().toISOString(), dec = { by: op.actor.personId, at, outcome: decision!, reason: reason!, authorityReference: authority?.authorityReference ?? '' };
        if (!await tx.update('procIndents', d.id, { status: 'pending', version: d.version }, { status: decision!, decision: dec, version: d.version + 1, history: [...d.history, entry(op.actor.personId, at, decision!)] })) throw new Refusal('indent_already_decided', 409);
        await tx.append({ ...event(op, 'allowed', place, d.id, { number: d.number, estimateMinor: d.estimateMinor, decision: decision!, raisedBy: d.raisedBy, authorityReference: redactText(dec.authorityReference), reason: redactText(reason!) }),
          action: 'procurement.indent.' + (decision === 'approved' ? 'approve' : 'reject') });
        return { indent: { ...d, status: decision!, decision: dec } as ProcIndent };
      });
    },

    // ---- Quotations (PX-3) from verified, non-debarred vendors of the temple register, one per vendor per indent. Rates per line in rupees. ----
    async recordQuote(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.quote.record');
      const { doc: d, place } = await load(op, 'procIndents', body.indent, [P.buyer]);
      const requestKey = keyOf(body), vendorId = idOf(body.vendor), quoteRef = refOf(body.quoteRef), today = istDay(op.at);
      const validUntil = validDay(body.validUntil) ? body.validUntil : null;
      const rates = pairs(body.rates).map(([k, v]) => ({ n: Number(k), rateMinor: toPaise(v) }));
      const conflictRaw = body.conflict === '' ? body.conflictNote : body.conflict;
      const conflictText = conflictRaw === 'none' ? null : typeof conflictRaw === 'string' && conflictRaw.trim().length >= 10 && conflictRaw.length <= 300 ? conflictRaw.trim() : undefined;
      const documentRef = typeof body.documentRef === 'string' && /^[A-Za-z0-9 ._\/-]{3,60}$/.test(body.documentRef) ? body.documentRef : undefined;
      const invalid = !requestKey ? 'request_key_required' : !vendorId ? 'vendor_not_found' : !quoteRef ? 'quote_reference_required' : conflictText === undefined ? 'conflict_declaration_required' : !validUntil || validUntil < today ? 'invalid_validity'
        : rates.length !== d.lines.length || d.lines.some(l => !rates.some(r => r.n === l.n && r.rateMinor !== null && r.rateMinor > 0)) ? 'rates_required_for_every_line' : null;
      if (invalid) return refuse(op, invalid, invalid === 'vendor_not_found' ? 404 : 400, place, d.id, { field: invalid });
      const ordered = d.lines.map(l => ({ n: l.n, rateMinor: rates.find(r => r.n === l.n)!.rateMinor! }));
      return guarded(op, place, d.id, async tx => {
        await activeIn(tx, d.institution, 'procurement');
        const [seen] = await tx.find('procQuotes', { institution: d.institution, requestKey });
        const again = await replayed(tx, op, place, seen, x => x.vendorId === vendorId && x.recordedBy === op.actor.personId && JSON.stringify(x.rates) === JSON.stringify(ordered));
        if (again) return { quote: again, replayed: true };
        const f = (await tx.get('procIndents', d.id))!;
        if (f.status !== 'approved') throw new Refusal('indent_not_approved', 409, { status: f.status });
        const v = await vendorOk(tx, d.institution, vendorId!, today);
        if (!v.categories.includes('goods')) throw new Refusal('vendor_category_mismatch', 409, { vendor: v.number });
        const at = tx.now().toISOString(), { seq, number } = await numberFor(tx, d.institution, 'QOT');
        const quote: ProcQuote = { id: randomUUID(), institution: d.institution, jurisdiction: d.jurisdiction, indentId: d.id, indentNumber: d.number, number, seq, requestKey: requestKey!,
          vendorId: v.id, vendorName: v.name, vendorNumber: v.number, quoteRef: quoteRef!, validUntil: validUntil!, rates: ordered, netMinor: d.lines.reduce((n, l) => n + l.quantity * ordered.find(r => r.n === l.n)!.rateMinor, 0),
          conflict: { declared: conflictText !== null, ...(conflictText ? { note: redactNote(conflictText, 250) } : {}) }, ...(documentRef ? { documentRef } : {}),
          recordedBy: op.actor.personId, recordedAt: at, ...synthetic(op) };
        if (await tx.insert('procQuotes', quote) === 'duplicate') throw new Refusal('vendor_already_quoted', 409, { vendor: v.number });
        await tx.append(event(op, 'allowed', place, quote.id, { number, indent: d.number, vendor: v.number, netMinor: quote.netMinor, validUntil: validUntil!, quoteRef: redactText(quoteRef!) }));
        return { quote, replayed: false };
      });
    },

    // ---- Purchase order (PX-3, PX-4): from the chosen quotation, an awarded tender or an active rate contract; priced with synthetic GST. ----
    async prepareOrder(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.order.prepare');
      const { doc: d, place, s } = await load(op, 'procIndents', body.indent, [P.buyer]);
      const requestKey = keyOf(body), today = istDay(op.at), kind = body.source === 'tender' || body.source === 'rate_contract' ? body.source : 'quotes';
      const justification = body.justification === undefined || body.justification === '' ? null : text(body.justification, 10, 400);
      if (!requestKey) return refuse(op, 'request_key_required', 400, place, d.id);
      if (d.status !== 'approved') return refuse(op, 'indent_not_approved', 409, place, d.id, { status: d.status });
      // Each indent line names the tender item or rate-contract item it is bought under ("n=CODE").
      const map = new Map(pairs(body.items).map(([k, v]) => [Number(k), v.toUpperCase()]));
      let source: ProcOrder['source'], vendorId: string, rates: Map<number, number>, rcItems = new Map<number, string>();
      if (kind === 'quotes') {
        const quotes = (await store.find('procQuotes', { indentId: d.id }, 100)).filter(q => q.validUntil >= today);
        const chosen = quotes.find(q => q.id === body.quote);
        if (!chosen) return refuse(op, 'quote_not_found', 404, place, d.id);
        const net = chosen.netMinor, gross = priceLines(d.lines.map(l => ({ ...l, rateMinor: chosen.rates.find(r => r.n === l.n)!.rateMinor })), s).reduce((n, l) => n + l.netMinor + l.taxMinor, 0);
        if (gross > s.quoteCeilingMinor) return refuse(op, 'tender_or_rate_contract_required', 409, place, d.id, { grossMinor: gross, ceilingMinor: s.quoteCeilingMinor });
        const shortReason = typeof body.exception === 'string' && body.exception.trim().length >= 10 && body.exception.length <= 300 ? body.exception.trim() : null;
        if (quotes.length < s.minQuotes && net >= s.singleQuoteBelowMinor && !shortReason) return refuse(op, 'not_enough_quotes', 409, place, d.id, { quotes: quotes.length, required: s.minQuotes });
        if (chosen.conflict?.declared && !justification) return refuse(op, 'conflict_needs_justification', 400, place, d.id, { vendor: chosen.vendorNumber });
        const lowest = quotes.every(q => q.netMinor >= net);
        if (!lowest && s.lowestUnlessJustified && !justification) return refuse(op, 'justification_required', 400, place, d.id, { lowestMinor: Math.min(...quotes.map(q => q.netMinor)) });
        source = { kind: 'quotes', quoteId: chosen.id, quotes: quotes.length, lowest, ...(justification && (!lowest || chosen.conflict?.declared) ? { justification } : {}),
          ...(quotes.length < s.minQuotes && net >= s.singleQuoteBelowMinor && shortReason ? { exception: { reason: redactNote(shortReason, 250), by: op.actor.personId } } : {}),
          ...(typeof body.tenderReference === 'string' && /^[A-Za-z0-9 ._\/-]{3,60}$/.test(body.tenderReference) ? { tenderReference: body.tenderReference } : {}) };
        vendorId = chosen.vendorId; rates = new Map(chosen.rates.map(r => [r.n, r.rateMinor]));
      } else if (kind === 'tender') {
        const t = idOf(body.tender) ? await store.get('tenders', body.tender as string) : null;
        if (!t || t.institution !== d.institution) return refuse(op, 'tender_not_found', 404, place, d.id);
        if (t.status !== 'awarded' || t.award?.status !== 'approved') return refuse(op, 'tender_not_awarded', 409, place, d.id, { status: t.status });
        const bid = await store.get('tenderBids', t.award.bidId);
        if (d.lines.some(l => !t.items.some(i => i.code === map.get(l.n)))) return refuse(op, 'items_must_map_to_tender', 400, place, d.id);
        source = { kind: 'tender', tenderId: t.id, tenderNumber: t.number, awardNumber: t.award.number ?? '' };
        vendorId = t.award.vendorId; rates = new Map(d.lines.map(l => [l.n, bid!.rates.find(r => r.code === map.get(l.n))!.rateMinor])); rcItems = map;
      } else {
        const rc = idOf(body.rateContract) ? await store.get('rateContracts', body.rateContract as string) : null;
        if (!rc || rc.institution !== d.institution) return refuse(op, 'rate_contract_not_found', 404, place, d.id);
        if (rc.status !== 'active' || today < rc.validFrom || today > rc.validTo) return refuse(op, 'rate_contract_not_current', 409, place, d.id, { status: rc.status, validTo: rc.validTo });
        if (d.lines.some(l => !rc.items.some(i => i.code === map.get(l.n)))) return refuse(op, 'items_must_map_to_rate_contract', 400, place, d.id);
        const over = d.lines.find(l => { const i = rc.items.find(x => x.code === map.get(l.n))!; return i.drawnQty + l.quantity > i.ceilingQty; });
        if (over) return refuse(op, 'rate_contract_ceiling_exceeded', 409, place, d.id, { item: map.get(over.n)! });
        source = { kind: 'rate_contract', rateContractId: rc.id, rateContractNumber: rc.number };
        vendorId = rc.vendorId; rates = new Map(d.lines.map(l => [l.n, rc.items.find(i => i.code === map.get(l.n))!.rateMinor])); rcItems = map;
      }
      const lines = priceLines(d.lines.map(l => ({ ...l, rateMinor: rates.get(l.n)!, ...(rcItems.get(l.n) ? { rcItem: rcItems.get(l.n) } : {}) })), s);
      const net = lines.reduce((n, l) => n + l.netMinor, 0), tax = lines.reduce((n, l) => n + l.taxMinor, 0);
      const print = fingerprint({ indent: d.id, source, lines });
      return guarded(op, place, d.id, async tx => {
        await activeIn(tx, d.institution, 'procurement');
        const [seen] = await tx.find('procOrders', { institution: d.institution, requestKey });
        const again = await replayed(tx, op, place, seen, x => x.fingerprint === print && x.preparedBy === op.actor.personId);
        if (again) return { order: again, replayed: true };
        const v = await vendorOk(tx, d.institution, vendorId, today);
        const at = tx.now().toISOString(), { seq, number } = await numberFor(tx, d.institution, 'PO');
        const order: ProcOrder = { id: randomUUID(), institution: d.institution, jurisdiction: d.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, indentId: d.id, indentNumber: d.number,
          budgetId: d.budgetId, budgetHead: d.budgetHead, vendorId: v.id, vendorName: v.name, vendorRef: v.registrationRef, source, lines, netMinor: net, taxMinor: tax, grossMinor: net + tax,
          status: 'pending', live: true, preparedBy: op.actor.personId, preparedAt: at, invoicedMinor: 0, paidMinor: 0, version: 1, history: [entry(op.actor.personId, at, 'prepared', { grossMinor: net + tax })], ...synthetic(op) };
        if (await tx.insert('procOrders', order) === 'duplicate') throw new Refusal('order_already_open_for_indent', 409, { indent: d.number });
        await tx.append(event(op, 'allowed', place, order.id, { number, indent: d.number, vendor: v.number, source: source.kind, netMinor: net, taxMinor: tax, grossMinor: net + tax,
          ...(source.kind === 'quotes' ? { quotes: source.quotes, lowest: source.lowest } : source.kind === 'tender' ? { tender: source.tenderNumber } : { rateContract: source.rateContractNumber }) }));
        return { order, replayed: false };
      });
    },
    // Approval commits the budget (hard stop) and opens an approved purchase request for each ingredient and other-goods line (the existing receipt path).
    async decideOrder(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.order.decide');
      const pre = idOf(body.order) ? await store.get('procOrders', body.order as string) : null;
      const indent = pre ? await store.get('procIndents', pre.indentId) : null;
      const { doc: o, place, s } = await load(op, 'procOrders', body.order, [P.approve], x => ({ initiatorPersonId: x.preparedBy, amountMinor: x.grossMinor }));
      if (s.poApproverNotPreparer && (o.preparedBy === op.actor.personId || indent?.raisedBy === op.actor.personId)) return refuse(op, 'self_review_refused', 403, place, o.id);
      const decision = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null, reason = reasonOf(body);
      if (!decision || !reason) return refuse(op, !reason ? 'reason_required' : 'invalid_decision', 400, place, o.id);
      const authority = decide(op, P.approve, place, { initiatorPersonId: o.preparedBy, amountMinor: o.grossMinor });
      return guarded(op, place, o.id, async tx => {
        await activeIn(tx, o.institution, 'procurement');
        const f = (await tx.get('procOrders', o.id))!;
        if (f.status !== 'pending') throw new Refusal('order_already_decided', 409, { status: f.status });
        const at = tx.now().toISOString(), dec = { by: op.actor.personId, at, outcome: decision!, reason: reason!, authorityReference: authority?.authorityReference ?? '' };
        let lines = f.lines;
        if (decision === 'approved') {
          const b = await tx.get('procBudgets', f.budgetId);
          if (!b || b.status !== 'approved') throw new Refusal('budget_not_approved', 409);
          const available = b.allottedMinor - b.committedMinor - b.spentMinor;
          if (s.budgetHardStop && f.grossMinor > available) throw new Refusal('budget_exceeded', 409, { head: b.head, availableMinor: available, grossMinor: f.grossMinor });
          if (!await tx.update('procBudgets', b.id, { version: b.version }, { committedMinor: b.committedMinor + f.grossMinor, version: b.version + 1,
            history: [...b.history, entry(op.actor.personId, at, 'committed', { order: f.number, amountMinor: f.grossMinor })] })) throw new Retry();
          await vendorOk(tx, f.institution, f.vendorId, istDay(tx.now()));
          if (f.source.kind === 'rate_contract') {
            const rc = (await tx.get('rateContracts', f.source.rateContractId))!;
            const items = rc.items.map(i => ({ ...i, drawnQty: i.drawnQty + f.lines.filter(l => l.rcItem === i.code).reduce((n, l) => n + l.quantity, 0) }));
            if (items.some(i => i.drawnQty > i.ceilingQty)) throw new Refusal('rate_contract_ceiling_exceeded', 409);
            if (!await tx.update('rateContracts', rc.id, { version: rc.version }, { items, version: rc.version + 1, history: [...rc.history, entry(op.actor.personId, at, 'called_off', { order: f.number })] })) throw new Retry();
          }
          const ind = (await tx.get('procIndents', f.indentId))!;
          if (!await tx.update('procIndents', ind.id, { version: ind.version, status: 'approved' }, { status: 'ordered', orderId: f.id, version: ind.version + 1, history: [...ind.history, entry(op.actor.personId, at, 'ordered', { order: f.number })] })) throw new Refusal('indent_changed_meanwhile', 409);
          lines = [];
          for (const l of f.lines) {
            if (l.kind === 'consumable') { lines.push(l); continue; }
            const temple = await options.registry.temple(f.institution);
            const pseq = await tx.nextNumber(f.institution, 'STORES-PR');
            const prNumber = `${temple?.registryCode ?? f.institution}/PR/${String(pseq).padStart(6, '0')}`;
            const request: PurchaseRequest = { id: randomUUID(), institution: f.institution, jurisdiction: f.jurisdiction, number: prNumber, seq: pseq, requestKey: 'po-' + f.id.slice(0, 8) + '-' + l.n,
              fingerprint: fingerprint({ order: f.id, line: l.n }), ingredientId: l.itemId, ingredientName: l.name, unit: l.unit as PurchaseRequest['unit'], ...(l.goods ? { goods: l.goods } : {}), quantity: l.quantity,
              purpose: `Purchase order ${f.number} line ${l.n}`, requiredBy: ind.requiredBy, status: 'approved', requestedBy: ind.raisedBy, requestedAt: ind.raisedAt,
              decision: { outcome: 'approved', by: op.actor.personId, at, reason: 'Purchase order ' + f.number + ' approved: ' + reason!, authorityReference: dec.authorityReference },
              receivedQty: 0, acceptedQty: 0, rejectedQty: 0, receiptIds: [], version: 1, history: [entry(op.actor.personId, at, 'approved', { order: f.number, line: l.n })],
              policy: { version: 'procurement-px-v1', source: 'purchase-order' }, order: { id: f.id, number: f.number, line: l.n, rateMinor: l.rateMinor }, ...synthetic(op) };
            if (await tx.insert('purchaseRequests', request) === 'duplicate') throw new Retry();
            lines.push({ ...l, requestId: request.id });
          }
        }
        const set = { status: decision!, decision: dec, lines, version: f.version + 1, history: [...f.history, entry(op.actor.personId, at, decision!)] };
        if (!await tx.update('procOrders', f.id, { version: f.version }, set, decision === 'rejected' ? ['live'] : [])) throw new Retry();
        await tx.append({ ...event(op, 'allowed', place, f.id, { number: f.number, grossMinor: f.grossMinor, decision: decision!, preparedBy: f.preparedBy, budgetHead: f.budgetHead,
          authorityReference: redactText(dec.authorityReference), reason: redactText(reason!), requests: lines.filter(l => l.requestId).length }), action: 'procurement.order.' + (decision === 'approved' ? 'approve' : 'reject') });
        return { order: { ...f, ...set } as ProcOrder };
      });
    },

    // ---- M12-02: receipt of sanitation consumables on an approved order line into the sanitation store (storekeeper). ----
    // Phase 7: amend an approved order by reducing the quantity of one line (short-close). The buyer proposes; a different approver decides; the order gets a new revision, the budget
    // commitment is released by the difference and the linked purchase request is reduced. Quantity can never go below what has already been received or invoiced.
    async proposeAmendment(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.order.amend');
      const { doc: o, place, s } = await load(op, 'procOrders', body.order, [P.buyer]);
      const line = intOf(body.line, 1, 50), toQty = intOf(body.quantity, 0, 10_000_000), reason = reasonOf(body);
      const rateGiven = body.rate !== undefined && body.rate !== '', toRate = rateGiven ? toPaise(body.rate) : undefined;
      if (!line || toQty === null || !reason || (rateGiven && (toRate === null || toRate === undefined || toRate <= 0))) return refuse(op, !reason ? 'reason_required' : 'invalid_amendment', 400, place, o.id);
      return guarded(op, place, o.id, async tx => {
        await activeIn(tx, o.institution, 'procurement');
        const f = (await tx.get('procOrders', o.id))!;
        if (f.status !== 'approved') throw new Refusal('order_not_approved', 409, { status: f.status });
        if ((f.amendments ?? []).some(a => a.status === 'pending')) throw new Refusal('amendment_already_pending', 409);
        const l = f.lines.find(x => x.n === line);
        if (!l) throw new Refusal('line_not_found', 404);
        const newRate = toRate ?? l.rateMinor;
        if (toQty === l.quantity && newRate === l.rateMinor) throw new Refusal('amendment_changes_nothing', 409, { quantity: l.quantity });
        const linked = l.requestId ? await tx.get('purchaseRequests', l.requestId) : undefined, got = Math.max(l.receivedQty, linked?.receivedQty ?? 0);
        if (newRate !== l.rateMinor && (l.invoicedQty > 0 || got > 0)) throw new Refusal('rate_locked_after_receipt', 409, { received: got, invoiced: l.invoicedQty });
        if (toQty < Math.max(got, l.invoicedQty)) throw new Refusal('below_received_or_invoiced', 409, { received: got, invoiced: l.invoicedQty });
        const priced = priceLines([{ ...l, quantity: toQty, rateMinor: newRate }], s)[0]!, delta = (priced.netMinor + priced.taxMinor) - (l.netMinor + l.taxMinor);
        if (delta > 0) { // an increase must fit the budget head: what is still free after commitments and spend
          const b = await tx.get('procBudgets', f.budgetId);
          if (!b || b.allottedMinor - b.committedMinor - b.spentMinor < delta) throw new Refusal('budget_exceeded', 409, { needed: delta, available: b ? b.allottedMinor - b.committedMinor - b.spentMinor : 0 });
        }
        const at = tx.now().toISOString();
        const a = { n: (f.amendments?.length ?? 0) + 1, line, fromQty: l.quantity, toQty, ...(newRate !== l.rateMinor ? { fromRateMinor: l.rateMinor, toRateMinor: newRate } : {}), reason: reason!, proposedBy: op.actor.personId, proposedAt: at, status: 'pending' as const, deltaGrossMinor: delta };
        if (!await tx.update('procOrders', f.id, { version: f.version }, { amendments: [...(f.amendments ?? []), a], version: f.version + 1, history: [...f.history, entry(op.actor.personId, at, 'amendment_proposed', { line, toQty, ...(newRate !== l.rateMinor ? { rateMinor: newRate } : {}) })] })) throw new Retry();
        await tx.append(event(op, 'allowed', place, f.id, { number: f.number, line, fromQty: l.quantity, toQty, deltaGrossMinor: delta, reason: redactText(reason!) }));
        return { order: (await tx.get('procOrders', f.id))! };
      });
    },
    async decideAmendment(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.order.amend.decide');
      const pre = idOf(body.order) ? await store.get('procOrders', body.order as string) : null;
      const pend = pre?.amendments?.find(a => a.status === 'pending');
      const { doc: o, place } = await load(op, 'procOrders', body.order, [P.approve], x => ({ initiatorPersonId: x.amendments?.find(a => a.status === 'pending')?.proposedBy ?? x.preparedBy, amountMinor: Math.abs(pend?.deltaGrossMinor ?? 0) }));
      const decision = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null, reason = reasonOf(body);
      if (!decision || !reason) return refuse(op, !reason ? 'reason_required' : 'invalid_decision', 400, place, o.id);
      if (!pend) return refuse(op, 'no_pending_amendment', 409, place, o.id);
      if (pend.proposedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, o.id);
      const authority = decide(op, P.approve, place, { initiatorPersonId: pend.proposedBy, amountMinor: Math.abs(pend.deltaGrossMinor) });
      return guarded(op, place, o.id, async tx => {
        await activeIn(tx, o.institution, 'procurement');
        const f = (await tx.get('procOrders', o.id))!;
        const a = f.amendments?.find(x => x.status === 'pending');
        if (!a) throw new Refusal('no_pending_amendment', 409);
        const at = tx.now().toISOString(), dec = { by: op.actor.personId, at, outcome: decision!, reason: reason!, authorityReference: authority?.authorityReference ?? '' };
        const amendments = f.amendments!.map(x => x === a ? { ...x, status: decision!, decision: dec } : x);
        if (decision === 'rejected') {
          if (!await tx.update('procOrders', f.id, { version: f.version }, { amendments, version: f.version + 1, history: [...f.history, entry(op.actor.personId, at, 'amendment_rejected', { line: a.line })] })) throw new Retry();
          return { order: (await tx.get('procOrders', f.id))! };
        }
        const l = f.lines.find(x => x.n === a.line)!;
        const lr = l.requestId ? await tx.get('purchaseRequests', l.requestId) : undefined;
        if (a.toQty < Math.max(l.receivedQty, lr?.receivedQty ?? 0, l.invoicedQty)) throw new Refusal('below_received_or_invoiced', 409);
        const s = (await gate(op, await templeOf(f.institution), place)).settings;
        const rate = a.toRateMinor ?? l.rateMinor;
        if (a.toRateMinor !== undefined && (l.receivedQty > 0 || (lr?.receivedQty ?? 0) > 0 || l.invoicedQty > 0)) throw new Refusal('rate_locked_after_receipt', 409);
        const priced = priceLines([{ ...l, quantity: a.toQty, rateMinor: rate }], s)[0]!;
        const lines = f.lines.map(x => x.n === l.n ? { ...x, quantity: a.toQty, rateMinor: rate, netMinor: priced.netMinor, taxMinor: priced.taxMinor } : x);
        const nowDelta = (priced.netMinor + priced.taxMinor) - (l.netMinor + l.taxMinor);
        const net = lines.reduce((n, x) => n + x.netMinor, 0), tax = lines.reduce((n, x) => n + x.taxMinor, 0);
        const b = await tx.get('procBudgets', f.budgetId);
        if (nowDelta > 0 && (!b || b.allottedMinor - b.committedMinor - b.spentMinor < nowDelta)) throw new Refusal('budget_exceeded', 409, { needed: nowDelta, available: b ? b.allottedMinor - b.committedMinor - b.spentMinor : 0 });
        if (b && !await tx.update('procBudgets', b.id, { version: b.version }, { committedMinor: Math.max(0, b.committedMinor + nowDelta), version: b.version + 1, history: [...b.history, entry(op.actor.personId, at, nowDelta >= 0 ? 'commitment_increased' : 'commitment_reduced', { order: f.number, amountMinor: nowDelta })] })) throw new Retry();
        if (l.requestId) {
          const r = await tx.get('purchaseRequests', l.requestId);
          if (r && !await tx.update('purchaseRequests', r.id, { version: r.version }, { quantity: a.toQty, ...(r.receivedQty >= a.toQty && r.receivedQty > 0 ? { status: 'received' as const } : {}), version: r.version + 1, history: [...r.history, entry(op.actor.personId, at, 'order_amended', { order: f.number, quantity: a.toQty })] })) throw new Retry();
        }
        const snapshot = { revision: f.revision ?? 1, at, by: op.actor.personId, netMinor: f.netMinor, taxMinor: f.taxMinor, grossMinor: f.grossMinor, lines: f.lines.map(x => ({ n: x.n, quantity: x.quantity, rateMinor: x.rateMinor, netMinor: x.netMinor, taxMinor: x.taxMinor })) };
        const set = { lines, netMinor: net, taxMinor: tax, grossMinor: net + tax, versions: [...(f.versions ?? []), snapshot], amendments, revision: (f.revision ?? 1) + 1, version: f.version + 1, history: [...f.history, entry(op.actor.personId, at, 'amended', { line: a.line, toQty: a.toQty, revision: (f.revision ?? 1) + 1 })] };
        if (!await tx.update('procOrders', f.id, { version: f.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, f.id, { number: f.number, line: a.line, toQty: a.toQty, deltaGrossMinor: nowDelta, revision: set.revision, authorityReference: redactText(dec.authorityReference), reason: redactText(reason!) }));
        return { order: { ...f, ...set } as ProcOrder };
      });
    },
    async receiveConsumables(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.consumables.receive');
      const { doc: o, place } = await load(op, 'procOrders', body.order, [P.receive]);
      const requestKey = keyOf(body), n = intOf(body.line, 1, 100), received = intOf(body.receivedQty), accepted = intOf(body.acceptedQty ?? body.receivedQty, 0), supplierRef = refOf(body.supplierRef);
      const supplierLot = typeof body.supplierLot === 'string' && /^[A-Za-z0-9][A-Za-z0-9/._-]{1,31}$/.test(body.supplierLot.trim()) ? body.supplierLot.trim() : null;
      const line = o.lines.find(l => l.n === n && l.kind === 'consumable');
      const invalid = !requestKey ? 'request_key_required' : !line ? 'line_not_found' : !received || accepted === null || accepted > received ? 'invalid_quantity' : !supplierRef ? 'supplier_reference_required' : !supplierLot ? 'invalid_supplier_lot' : null;
      if (invalid) return refuse(op, invalid, invalid === 'line_not_found' ? 404 : 400, place, o.id, { field: invalid });
      const print = fingerprint({ order: o.id, n, received, accepted, supplierRef, supplierLot });
      return guarded(op, place, o.id, async tx => {
        await activeIn(tx, o.institution, 'procurement');
        const [seen] = await tx.find('sanitationMoves', { institution: o.institution, requestKey });
        if (seen) { if (seen.fingerprint !== print || seen.by !== op.actor.personId) throw new Refusal('request_key_reused', 409); return { move: seen, order: (await tx.get('procOrders', o.id))!, replayed: true }; }
        // Phase 10: with Procurement and Stores active, cleaning consumables are goods held on the one Stores ledger (received through the goods receipt), not in the older sanitation store.
        if (storesOwnsConsumables) throw new Refusal('stores_ledger_in_use', 409, { use: 'goods receipt into Stores, then a cleaning material request' });
        const f = (await tx.get('procOrders', o.id))!;
        if (f.status !== 'approved') throw new Refusal('order_not_approved', 409, { status: f.status });
        const l = f.lines.find(x => x.n === n)!;
        if (l.receivedQty + received! > l.quantity) throw new Refusal('over_receipt', 409, { ordered: l.quantity, alreadyReceived: l.receivedQty, receiving: received! });
        const item = await tx.get('sanitationItems', l.itemId);
        if (!item || item.institution !== f.institution || item.status !== 'active') throw new Refusal('item_not_found', 404);
        const at = tx.now().toISOString(), temple = await options.registry.temple(f.institution);
        const seq = await tx.nextNumber(f.institution, 'SANITATION-STK');
        const onHand = item.onHand + accepted!;
        if (!await tx.update('sanitationItems', item.id, { version: item.version }, { onHand, receivedQty: item.receivedQty + accepted!, low: onHand <= item.lowStockAt, version: item.version + 1,
          history: [...item.history, entry(op.actor.personId, at, 'received', { quantity: accepted!, order: f.number })] })) throw new Retry();
        const move: SanitationMove = { id: randomUUID(), institution: f.institution, jurisdiction: f.jurisdiction, number: `${temple?.registryCode ?? f.institution}/STK/${String(seq).padStart(6, '0')}`, seq,
          itemId: item.id, itemCode: item.code, type: 'receipt', quantity: accepted!, supplierLot: supplierLot!, reason: `Purchase order ${f.number} line ${n} (${supplierRef})`, requestKey: requestKey!, fingerprint: print,
          by: op.actor.personId, role: op.actor.assignment!.role, at, onHandAfter: onHand, ...synthetic(op) };
        if (accepted! > 0 && await tx.insert('sanitationMoves', move) === 'duplicate') throw new Retry();
        const lines = f.lines.map(x => x.n === n ? { ...x, receivedQty: x.receivedQty + received!, acceptedQty: x.acceptedQty + accepted! } : x);
        if (!await tx.update('procOrders', f.id, { version: f.version }, { lines, version: f.version + 1, history: [...f.history, entry(op.actor.personId, at, 'consumables_received', { line: n!, received: received!, accepted: accepted! })] })) throw new Retry();
        await tx.append(event(op, 'allowed', place, f.id, { number: f.number, line: n!, item: item.code, received: received!, accepted: accepted!, rejected: received! - accepted!, move: move.number, onHand, supplierLot: supplierLot!, supplierRef: redactText(supplierRef!) }));
        return { move, order: { ...f, lines }, replayed: false };
      });
    },

    // ---- M07-03: supplier invoice with the three-way match (PX-5). Lines "n=quantity@rate+tax" (rupees) or [{ n, quantity, rate, tax }]. ----
    async recordInvoice(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.invoice.record');
      const { doc: o, place, s } = await load(op, 'procOrders', body.order, [P.invoiceRecord]);
      const requestKey = keyOf(body), ref = refOf(body.vendorInvoiceRef), invoiceDay = validDay(body.invoiceDay) ? body.invoiceDay : null;
      const raw = Array.isArray(body.lines) ? (body.lines as Record<string, unknown>[]).map(l => ({ n: Number(l.n), quantity: intOf(l.quantity), rateMinor: toPaise(l.rate), taxMinor: toPaise(l.tax ?? 0) }))
        : pairs(body.lines).map(([k, v]) => { const m = /^(\d+)\s*@\s*([\d.]+)\s*(?:\+\s*([\d.]+))?$/.exec(v); return { n: Number(k), quantity: m ? intOf(m[1]) : null, rateMinor: m ? toPaise(m[2]) : null, taxMinor: m ? toPaise(m[3] ?? '0') : null }; });
      const invalid = !requestKey ? 'request_key_required' : !ref ? 'vendor_invoice_reference_required' : !invoiceDay || invoiceDay > istDay(op.at) ? 'invalid_invoice_day'
        : !raw.length || raw.some(l => !l.quantity || l.rateMinor === null || l.rateMinor < 1 || l.taxMinor === null) || new Set(raw.map(l => l.n)).size !== raw.length ? 'invalid_lines' : null;
      if (invalid) return refuse(op, invalid, 400, place, o.id, { field: invalid });
      const print = fingerprint({ order: o.id, ref, invoiceDay, raw });
      return guarded(op, place, o.id, async tx => {
        await activeIn(tx, o.institution, 'procurement');
        const [seen] = await tx.find('procInvoices', { institution: o.institution, requestKey });
        const again = await replayed(tx, op, place, seen, x => x.fingerprint === print && x.recordedBy === op.actor.personId);
        if (again) return { invoice: again, replayed: true };
        const f = (await tx.get('procOrders', o.id))!;
        if (f.status !== 'approved') throw new Refusal('order_not_approved', 409, { status: f.status });
        const lines = [] as ProcInvoice['lines'];
        for (const r of raw) {
          const line = f.lines.find(l => l.n === r.n);
          const accepted = !line ? 0 : line.kind !== 'consumable' ? ((line.requestId ? await tx.get('purchaseRequests', line.requestId) : null)?.acceptedQty ?? 0) : line.acceptedQty;
          const m = matchLine(line, accepted, { quantity: r.quantity!, rateMinor: r.rateMinor!, taxMinor: r.taxMinor! }, s);
          lines.push({ n: r.n, quantity: r.quantity!, rateMinor: r.rateMinor!, taxMinor: r.taxMinor!, netMinor: r.quantity! * r.rateMinor!, expected: { maxQty: m.maxQty, rateMinor: m.rateMinor, taxMinor: m.taxMinor }, issues: m.issues });
        }
        const exceptions = [...new Set(lines.flatMap(l => l.issues))];
        // Phase 7: the invoice keeps the supplier payment-detail version that was approved when it was recorded (a later change never rewrites it).
        const payDetail = (await tx.find('vendorPayments', { vendorId: f.vendorId })).filter(x => x.status === 'approved').sort((a, b) => b.version - a.version)[0];
        const net = lines.reduce((n, l) => n + l.netMinor, 0), tax = lines.reduce((n, l) => n + l.taxMinor, 0), tds = pct(net, s.tdsSuppliesPercent);
        const at = tx.now().toISOString(), { seq, number } = await numberFor(tx, o.institution, 'INV');
        const status = exceptions.length ? 'exception' as const : 'matched' as const;
        const invoice: ProcInvoice = { id: randomUUID(), institution: o.institution, jurisdiction: o.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, orderId: f.id, orderNumber: f.number,
          vendorId: f.vendorId, vendorName: f.vendorName, vendorInvoiceRef: ref!, invoiceDay: invoiceDay!, lines, netMinor: net, taxMinor: tax, grossMinor: net + tax, tdsMinor: tds, payableMinor: net + tax - tds,
          exceptions, ...(payDetail ? { paymentDetail: { version: payDetail.version, last4: payDetail.accountLast4 } } : {}), status, recordedBy: op.actor.personId, recordedAt: at, version: 1, history: [entry(op.actor.personId, at, status, { exceptions: exceptions.join(',') || 'none' })], ...synthetic(op) };
        if (await tx.insert('procInvoices', invoice) === 'duplicate') throw new Refusal('duplicate_invoice', 409, { vendorInvoiceRef: ref! });
        // A matched invoice reserves its quantities on the order (a second invoice for the same goods then fails the match).
        if (status === 'matched') {
          const next = f.lines.map(l => { const x = lines.find(y => y.n === l.n); return x ? { ...l, invoicedQty: l.invoicedQty + x.quantity } : l; });
          if (!await tx.update('procOrders', f.id, { version: f.version }, { lines: next, version: f.version + 1, history: [...f.history, entry(op.actor.personId, at, 'invoiced', { invoice: number })] })) throw new Retry();
        }
        await tx.append({ ...event(op, 'allowed', place, invoice.id, { number, order: f.number, status, exceptions: exceptions.join(',') || 'none', netMinor: net, taxMinor: tax, tdsMinor: tds, payableMinor: invoice.payableMinor,
          vendorInvoiceRef: redactText(ref!) }), action: 'procurement.invoice.' + (status === 'matched' ? 'match' : 'exception') });
        return { invoice, replayed: false };
      });
    },
    // Approve (matched only) or reject (matched or exception; a matched rejection frees the reserved quantities). Approval spends the budget and posts.
    async decideInvoice(session: string, body: Record<string, unknown>) { return decideInvoiceAs(session, body, false); },
    // An invoice that does not match its order or delivery (status "exception"): approving it accepts the exception, with a reason, and it is then paid like a matched invoice
    // (the Executive Officer decides it at an EO-final temple); rejecting it sends it back to the supplier. Same limit and same-person checks as a matched invoice; the recorder never decides.
    async decideException(session: string, body: Record<string, unknown>) { return decideInvoiceAs(session, body, true); },
    // Payment release (PX-6) through the payout adapter (simulated; idempotent by invoice id). A failure leaves the invoice for a retry.
    async releasePayment(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.invoice.release');
      const { doc: inv, place, s } = await load(op, 'procInvoices', body.invoice, [P.release]);
      if (!options.payout) return refuse(op, 'payout_not_configured', 409, place, inv.id);
      if (!['approved', 'payout_failed'].includes(inv.status)) return refuse(op, 'invoice_not_approved', 409, place, inv.id, { status: inv.status });
      if (inv.decision?.by === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, inv.id);
      let outcome: { ok: true; reference: string } | { ok: false; error: string };
      try { outcome = { ok: true, reference: (await options.payout.pay({ key: 'proc-invoice:' + inv.id, amountMinor: inv.payableMinor, currency: 'INR', payee: `${inv.vendorName} (${inv.orderNumber})`, narration: `Supplier invoice ${inv.number}` })).reference }; }
      catch (e) { outcome = { ok: false, error: String((e as Error).message).slice(0, 80) }; }
      return guarded(op, place, inv.id, async tx => {
        const f = await tx.get('procInvoices', inv.id);
        if (!f || !['approved', 'payout_failed'].includes(f.status)) throw new Refusal('invoice_not_approved', 409);
        // Phase 7: no release while a change of the supplier's payment destination is waiting for its independent approval.
        if ((await tx.find('vendorPayments', { vendorId: f.vendorId })).some(x => x.status === 'pending')) throw new Refusal('vendor_payment_change_pending', 409, { vendor: f.vendorName });
        const at = tx.now().toISOString(), attempts = (f.payout?.attempts ?? 0) + 1;
        const payout = outcome.ok ? { releasedBy: op.actor.personId, releasedAt: at, attempts, reference: outcome.reference, paidAt: at } : { releasedBy: op.actor.personId, releasedAt: at, attempts, lastError: outcome.error };
        const status = outcome.ok ? 'paid' as const : 'payout_failed' as const;
        if (!await tx.update('procInvoices', f.id, { version: f.version }, { status, payout, version: f.version + 1, history: [...f.history, entry(op.actor.personId, at, status)] })) throw new Retry();
        let journal: HospitalityJournalEntry | null = null;
        if (outcome.ok) {
          const o = (await tx.get('procOrders', f.orderId))!;
          const others = (await tx.find('procInvoices', { orderId: o.id })).filter(x => x.id !== f.id);
          const done = o.lines.every(l => l.invoicedQty >= l.quantity) && others.every(x => ['paid', 'rejected'].includes(x.status));
          if (!await tx.update('procOrders', o.id, { version: o.version }, { paidMinor: o.paidMinor + f.payableMinor, ...(done ? { status: 'closed' as const } : {}), version: o.version + 1 }, done ? ['live'] : [])) throw new Retry();
          if (s.postToJournal) journal = await post(tx, f, 'proc-payment|' + f.id, 'supplier_payment', [['payables', f.payableMinor, 0], ['bank', 0, f.payableMinor]], op.actor.personId, tx.now(), { reference: outcome.reference });
        }
        await tx.append({ ...event(op, 'allowed', place, f.id, { number: f.number, payableMinor: f.payableMinor, attempt: attempts, ...(outcome.ok ? { reference: outcome.reference, journal: journal?.id ?? 'none' } : { error: outcome.error }) }),
          action: 'procurement.invoice.' + (outcome.ok ? 'pay' : 'payout_failed') });
        return { invoice: { ...f, status, payout } as ProcInvoice, journal };
      });
    },

    // ---- M12-02 contractor onboarding (PX-13): synthetic identity formats, licence and insurance validity, simulated bank penny-drop. ----
    async recordOnboarding(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.onboarding.record');
      const { temple, place } = await core.ownTemple(op, [P.buyer]);
      await gate(op, temple, place);
      const requestKey = keyOf(body), vendorId = idOf(body.vendor), today = istDay(op.at);
      const pan = typeof body.pan === 'string' && /^[A-Z]{5}\d{4}[A-Z]$/.test(body.pan.trim()) ? body.pan.trim() : null;
      const gstin = typeof body.gstin === 'string' && /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(body.gstin.trim()) ? body.gstin.trim() : null;
      const licence = refOf(body.labourLicenceRef), insurance = refOf(body.insuranceRef);
      const licenceUntil = validDay(body.labourLicenceUntil) ? body.labourLicenceUntil : null, insuranceUntil = validDay(body.insuranceUntil) ? body.insuranceUntil : null;
      const account = typeof body.bankAccount === 'string' && /^\d{9,18}$/.test(body.bankAccount.trim()) ? body.bankAccount.trim() : null;
      const ifsc = typeof body.ifsc === 'string' && /^[A-Z]{4}0[A-Z0-9]{6}$/.test(body.ifsc.trim()) ? body.ifsc.trim() : null;
      const invalid = !requestKey ? 'request_key_required' : !vendorId ? 'vendor_not_found' : !pan ? 'invalid_pan_format' : !gstin ? 'invalid_gstin_format' : !licence || !licenceUntil ? 'labour_licence_required'
        : licenceUntil < today ? 'labour_licence_expired' : !insurance || !insuranceUntil ? 'insurance_required' : insuranceUntil < today ? 'insurance_expired' : !account || !ifsc ? 'invalid_bank_details' : null;
      if (invalid) return refuse(op, invalid, invalid === 'vendor_not_found' ? 404 : 400, place, undefined, { field: invalid });
      // Simulated penny-drop: a synthetic account ending 0000 is "not found" at the bank; otherwise the name matches. No bank is contacted.
      if (account!.endsWith('0000')) return refuse(op, 'bank_verification_failed', 409, place, undefined, { last4: account!.slice(-4) });
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, temple.id, 'procurement');
        const [seen] = await tx.find('procOnboarding', { institution: temple.id, requestKey });
        const again = await replayed(tx, op, place, seen, x => x.vendorId === vendorId && x.recordedBy === op.actor.personId);
        if (again) return { onboarding: again, replayed: true };
        const v = await vendorOk(tx, temple.id, vendorId!, today);
        const at = tx.now().toISOString(), { seq, number } = await numberFor(tx, temple.id, 'ONB');
        const o: ProcOnboarding = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey: requestKey!, vendorId: v.id, vendorName: v.name, vendorRef: v.registrationRef,
          panRef: pan!.slice(0, 2) + '***' + pan!.slice(-2), gstin: gstin!.slice(0, 2) + '…' + gstin!.slice(-3), labourLicenceRef: licence!, labourLicenceUntil: licenceUntil!, insuranceRef: insurance!, insuranceUntil: insuranceUntil!,
          bank: { accountLast4: account!.slice(-4), ifsc: ifsc!, verifiedRef: 'PD-SIM-' + fingerprint({ account, ifsc }).slice(0, 10).toUpperCase(), nameMatch: true }, status: 'pending', open: true,
          recordedBy: op.actor.personId, recordedAt: at, version: 1, history: [entry(op.actor.personId, at, 'recorded')], ...synthetic(op) };
        if (await tx.insert('procOnboarding', o) === 'duplicate') throw new Refusal('onboarding_already_open', 409, { vendor: v.number });
        await tx.append(event(op, 'allowed', place, o.id, { number, vendor: v.number, labourPermitUntil: licenceUntil!, insuranceUntil: insuranceUntil!, bankVerified: true, bankRef: o.bank.verifiedRef }));
        return { onboarding: o, replayed: false };
      });
    },
    async decideOnboarding(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'procurement.onboarding.decide');
      const { doc: o, place } = await load(op, 'procOnboarding', body.onboarding, [P.approve], x => ({ initiatorPersonId: x.recordedBy, amountMinor: 0 }));
      if (o.recordedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, o.id);
      const decision = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null, reason = reasonOf(body);
      if (!decision || !reason) return refuse(op, !reason ? 'reason_required' : 'invalid_decision', 400, place, o.id);
      const today = istDay(op.at);
      if (decision === 'approved' && (o.labourLicenceUntil < today || o.insuranceUntil < today)) return refuse(op, 'onboarding_documents_expired', 409, place, o.id);
      const authority = decide(op, P.approve, place, { initiatorPersonId: o.recordedBy, amountMinor: 0 });
      return guarded(op, place, o.id, async tx => {
        await activeIn(tx, o.institution, 'procurement');
        const at = tx.now().toISOString(), dec = { by: op.actor.personId, at, outcome: decision!, reason: reason!, authorityReference: authority?.authorityReference ?? '' };
        if (!await tx.update('procOnboarding', o.id, { status: 'pending', version: o.version }, { status: decision!, decision: dec, version: o.version + 1, history: [...o.history, entry(op.actor.personId, at, decision!)] }, decision === 'rejected' ? ['open'] : [])) throw new Refusal('onboarding_already_decided', 409);
        await tx.append({ ...event(op, 'allowed', place, o.id, { number: o.number, vendorRef: o.vendorRef, decision: decision!, recordedBy: o.recordedBy, reason: redactText(reason!) }), action: 'procurement.onboarding.' + (decision === 'approved' ? 'approve' : 'reject') });
        return { onboarding: { ...o, status: decision!, decision: dec } as ProcOnboarding };
      });
    },

    // ---- Reads: the temple procurement board (this temple's records only) and one order with its lineage. ----
    async overview(session: string) {
      const op = await operation(session, 'procurement.overview.read');
      const { temple, place } = await myTemple(op);
      const institution = temple.id;
      const [budgets, indents, quotes, orders, invoices, journal, onboarding, vendors, ingredients, items, rateContracts, storesRequests] = await Promise.all([store.find('procBudgets', { institution }, 500), store.find('procIndents', { institution }, 5000),
        store.find('procQuotes', { institution }, 10000), store.find('procOrders', { institution }, 5000), store.find('procInvoices', { institution }, 10000), store.find('procJournal', { institution }, 50000),
        store.find('procOnboarding', { institution }, 1000), store.find('tenderVendors', { institution }, 2000), store.find('ingredients', { institution }, 1000), store.find('sanitationItems', { institution }, 1000),
        store.find('rateContracts', { institution }, 500), store.find('purchaseRequests', { institution }, 5000)]);
      const awarded = can(op, P.buyer, place)
        ? (await store.find('tenders', { institution, status: 'awarded' }, 2000))
          .filter(t => t.award?.status === 'approved')
          .map(t => ({ id: t.id, title: t.title, number: t.number, items: t.items.map(({ code, description, unit }) => ({ code, description, unit })) }))
        : [];
      const eff = await settingsOf(temple);
      await store.record(event(op, 'allowed', place, temple.id, { indents: indents.length, orders: orders.length, invoices: invoices.length }));
      const desc = <T extends { seq: number }>(l: T[]) => l.sort((a, b) => b.seq - a.seq);
      const debit = journal.reduce((n, e) => n + e.lines.reduce((m, l) => m + l.debitMinor, 0), 0), credit = journal.reduce((n, e) => n + e.lines.reduce((m, l) => m + l.creditMinor, 0), 0);
      const approvals: {id:string; page:string; label:string}[] = [];
      // Records this person holds the power for but not at this amount (above their limit): the Executive Officer decides them.
      const above: string[] = [];
      const pending = (record: {id:string}, page:string, label:string, initiatorPersonId:string, amountMinor:number, permission:string = P.approve) => {
        const stamp = (record as {workflowCheck?: {state:string; by?:string}}).workflowCheck;
        if (stamp?.state === 'waiting' || stamp?.by === op.actor.personId || initiatorPersonId === op.actor.personId) return;
        if (can(op,permission,place,{initiatorPersonId,amountMinor})) approvals.push({id:record.id,page,label});
        else if (amountMinor > 0 && can(op,permission,place,{initiatorPersonId,amountMinor:0})) above.push(record.id);
      };
      for (const b of budgets) if (b.status === 'pending') pending(b,'budgets','Budget · ' + b.head,b.recordedBy,b.allottedMinor);
      for (const i of indents) if (i.status === 'pending') pending(i,'indents','Indent · ' + i.number,i.raisedBy,i.estimateMinor);
      for (const o of orders) if (o.status === 'pending') pending(o,'indents','Purchase order · ' + o.number,o.preparedBy,o.grossMinor);
      for (const i of invoices) if (i.status === 'matched') pending(i,'invoices','Invoice · ' + i.number,i.recordedBy,i.payableMinor,P.invoiceApprove);
      for (const i of invoices) if (i.status === 'exception') pending(i,'invoices','Invoice exception · ' + i.number,i.recordedBy,i.payableMinor,P.invoiceApprove);
      for (const o of onboarding) if (o.status === 'pending') pending(o,'onboarding','Vendor onboarding · ' + o.number,o.recordedBy,0);
      const quotationFiles = (await store.find('quotationFiles', { institution }, 2000)).map(({ key: _k, ...meta }) => { void _k; return meta; });
      return { approvals, above, temple, quotationFiles, today: istDay(op.at), personId: op.actor.personId, settings: eff.settings, sources: eff.sources, policy: eff.policy, pending: procurementPending,
        moduleState: (await moduleOf(temple.id, 'procurement')).state, budgets: desc(budgets), indents: desc(indents), quotes: desc(quotes), orders: desc(orders).map(o => withReceipts(o, storesRequests)), invoices: desc(invoices),
        journal: journal.sort((a, b) => b.postedAt.localeCompare(a.postedAt)), journalBalanced: debit === credit, onboarding: desc(onboarding),
        vendors: vendors.filter(v => v.status === 'verified'), ingredients: ingredients.filter(i => i.status === 'active'), consumables: items.filter(i => i.status === 'active'), goodsKinds, goodsUnits, rateContracts, awarded,
        exceptions: { invoiceExceptions: invoices.filter(i => i.status === 'exception').length, payoutFailed: invoices.filter(i => i.status === 'payout_failed').length, ordersAwaiting: orders.filter(o => o.status === 'pending').length },
        can: { budget: can(op, P.invoiceRecord, place), approve: can(op, P.approve, place, readAs(op)), raise: can(op, P.raise, place), buyer: can(op, P.buyer, place), receive: can(op, P.receive, place),
          invoice: can(op, P.invoiceRecord, place), pay: can(op, P.invoiceApprove, place, readAs(op)), release: can(op, P.release, place) } };
    },
    async order(session: string, id: string) {
      const op = await operation(session, 'procurement.order.read');
      const o = idOf(id) ? await store.get('procOrders', id) : null;
      const { temple, place } = await myTemple(op);
      if (!o || o.institution !== temple.id) return refuse(op, 'not_found', 404, place, undefined);
      const [indent, invoices, requests, journal] = await Promise.all([store.get('procIndents', o.indentId), store.find('procInvoices', { orderId: o.id }, 500),
        Promise.all(o.lines.filter(l => l.requestId).map(l => store.get('purchaseRequests', l.requestId!))), store.find('procJournal', { institution: temple.id }, 50000)]);
      const receipts = (await Promise.all(requests.filter(Boolean).map(r => store.find('goodsReceipts', { requestId: r!.id }, 500)))).flat();
      const ids = new Set([o.id, o.indentId, ...invoices.map(i => i.id), ...requests.filter(Boolean).map(r => r!.id), ...receipts.map(r => r.id)]);
      await store.record(event(op, 'allowed', place, o.id, { number: o.number }));
      return { temple, order: withReceipts(o, requests.filter(r => !!r)), indent, invoices, requests: requests.filter(Boolean), receipts, journal: journal.filter(e => e.refs.order === o.number || invoices.some(i => e.refs.source === i.id)),
        events: await ctx.lineageEvents(temple.id, ids) };
    },
  };
}
export type Procurement = ReturnType<typeof makeProcurement>;
export { addDays };
