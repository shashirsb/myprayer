// M04-02 (pre-GCP batch 2): ticket-counter cash tills: opening float, shift close, cash handover and variance.
//
// A ticketing supervisor (staff.session.end) issues an opening float to one cashier at one counter. The cashier (ticket.issue, bound to that
// counter) counts it, blind where the till policy says so, and the till opens only when the count matches; a mismatch is disputed and the
// supervisor cancels and issues again. While the till is open, cash orders of that cashier at that counter carry the till id (src/bookings.ts
// refuses cash without an open till), so every cash collection in the settlement ledger names its till.
// At the end of the shift the cashier counts the cash (optionally by denomination) and closes: expected cash = float + cash collections of the
// till - cash refunds of the till, and the variance is recorded. A different supervisor receives the cash and counts it (blind); a count that
// differs from the cashier's is a handover dispute. A variance beyond the tolerance, or a dispute, waits for a finance approver (adjustment.approve,
// authority instrument covering the amount, never the cashier or the receiver), who accepts it with a reason. The till is then finished.
// The day view recomputes each closed till's cash from the ledger and flags cash captured after the close (late cash), tills left open from
// earlier days and cash collections without a till.
//
// Policy: the counter_till kind of the versioned temple policies (src/policy.ts): float limit, tolerance, blind counts. The pilot default is an
// engineering proposal; production applies only a signed-off version and otherwise refuses every till write (policy_not_signed_off).
// Not built (departmental decisions): posting shortages and excesses to the journal (chart of accounts, FX-1), who bears a shortage, cash refunds
// at the ticket counter (refunds go back through the refund provider), bank deposit of the day's cash for tickets.
import { createHash, randomUUID } from 'node:crypto';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import { Refusal, hospitalityCore, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { CounterTill, HistoryEntry, HospitalityStore } from './hospitality-store.ts';
import type { PolicyParams, AppliedPolicy } from './policy.ts';
import type { LedgerEntry } from './settlement.ts';
import { istDay } from './settlement.ts';

export type CashCheck = { required: boolean; till: string | null; blocker?: {
  status: CounterTill['status'] | 'missing' | 'occupied' | 'other_counter'; counter: string; day?: string;
} };
export type TillOptions = HospitalityOptions & {
  policies?: { resolve(institution: string, kind: 'counter_till', at: Date): Promise<{ parameters: PolicyParams['counter_till']; applied: AppliedPolicy } | null> };
  ledger?: (institution: string, fromDay: string, toDay: string) => Promise<LedgerEntry[]>;
  quantities?: (orderIds: string[]) => Promise<Record<string, number>>;
};
// CR-2 (Shashi 2026-12-19): the cashier's own sales at their counter since they opened (their open till) or since their last close (no till),
// by ticket and by how the devotee paid, and the cash that should be in the drawer: the same ledger entries the close uses.
export type MySales = { counter: string; since: string | null; mode: 'till' | 'counter'; pending: boolean;
  tickets: { name: string; sales: number; people: number | null; amountMinor: number }[];
  refunds: { count: number; amountMinor: number }; tenders: { tender: 'cash' | 'upi' | 'card' | 'other'; sales: number; amountMinor: number }[];
  totalMinor: number; sales: number; people: number | null; drawer: { floatMinor: number; cashMinor: number; beforeTillMinor: number; beforeTillSales: number; cashRefundsMinor: number; expectedMinor: number }; tillOpenedAt: string | null };
const SUP = 'staff.session.end', CASH = 'ticket.issue', FIN = 'adjustment.approve', RECON = 'finance.reconcile';
const stationPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$/;
const personPattern = /^[A-Za-z0-9][A-Za-z0-9_.@:-]{1,127}$/;
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const live = ['issued', 'float_disputed', 'open', 'closing'];
const amountOf = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : toPaise(v);
const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>): HistoryEntry => ({ at, by, action, ...(detail ? { detail } : {}) });
// Indian currency notes and coins accepted in a denomination count (rupees).
const denominationValues = ['2000', '500', '200', '100', '50', '20', '10', '5', '2', '1'];

export function makeCounterTills(store: HospitalityStore, access: FundAccess, options: TillOptions) {
  const core = hospitalityCore(store, access, options);
  const { refuse, can, reasonFor, placeOf, synthetic, guarded, event } = core;

  async function policyFor(op: Operation, place: Place) {
    const p = options.policies ? await options.policies.resolve(place.id, 'counter_till', op.at) : null;
    if (!p) return refuse(op, 'policy_not_signed_off', 409, place, place.id, { kind: 'counter_till' });
    return p;
  }
  async function load(op: Operation, id: unknown) {
    const till = typeof id === 'string' && uuidPattern.test(id) ? await store.get('counterTills', id) : null;
    // Another temple's till answers like a missing one.
    if (!till || till.institution !== op.actor.assignment?.institution) return refuse(op, 'till_not_found', 404, undefined, undefined, { ref: typeof id === 'string' ? id.slice(0, 64) : '' });
    return till;
  }
  // Cash counted: a total in rupees, or a denomination count (notes and coins); both must agree when both are given.
  function countOf(body: Record<string, unknown>): { minor: number; denominations?: Record<string, number> } | { invalid: string } {
    const raw = body.denominations && typeof body.denominations === 'object' && !Array.isArray(body.denominations) ? body.denominations as Record<string, unknown> : null;
    let denominations: Record<string, number> | undefined, fromNotes: number | null = null;
    if (raw) {
      denominations = {};
      for (const [k, v] of Object.entries(raw)) {
        const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,6}$/.test(v.trim()) ? Number(v.trim()) : v === '' ? 0 : NaN;
        if (!denominationValues.includes(k) || !Number.isInteger(n) || n < 0) return { invalid: 'invalid_denominations' };
        if (n) denominations[k] = n;
      }
      fromNotes = Object.entries(denominations).reduce((s, [k, n]) => s + Number(k) * 100 * n, 0);
    }
    const total = body.count === undefined || body.count === '' ? null : amountOf(body.count);
    if (body.count !== undefined && body.count !== '' && total === null) return { invalid: 'invalid_count' };
    if (total === null && fromNotes === null) return { invalid: 'count_required' };
    if (total !== null && fromNotes !== null && total !== fromNotes) return { invalid: 'count_mismatch_denominations' };
    return { minor: total ?? fromNotes!, ...(denominations ? { denominations } : {}) };
  }
  async function save(tx: Parameters<Parameters<typeof guarded>[3]>[0], t: CounterTill, from: CounterTill['status'][], set: Partial<CounterTill>, action: string, by: string, at: string,
    detail?: Record<string, string | number | boolean>, unset?: string[]) {
    const ok = await tx.update('counterTills', t.id, { version: t.version, status: from },
      { ...set, version: t.version + 1, history: [...t.history, entry(by, at, action, detail)].slice(-50) }, unset);
    if (!ok) throw new Refusal('till_changed_meanwhile', 409);
    return { ...t, ...set, version: t.version + 1 } as CounterTill;
  }
  // Cash of a till in the settlement ledger: collections taken into it and any cash refunds paid from it.
  async function cashOf(t: CounterTill, toDay: string) {
    const entries = options.ledger ? (await options.ledger(t.institution, t.businessDay, toDay < t.businessDay ? t.businessDay : toDay)).filter(e => e.till === t.id) : [];
    const collections = entries.filter(e => e.kind === 'collection'), refunds = entries.filter(e => e.kind === 'refund');
    const sum = (l: LedgerEntry[]) => l.reduce((s, e) => s + e.amountMinor, 0);
    return { collectionsMinor: sum(collections), collections: collections.length, refundsMinor: sum(refunds) };
  }
  const independentOfCashier = (op: Operation, t: CounterTill) => op.actor.personId !== t.cashier.personId;
  // CR-3 (Shashi 2026-12-19): cash the cashier took at this counter without a till (before their till was opened) since their last close goes
  // into the same drawer, so the till close expects it too. The close moves "last close" forward, so it is never counted twice.
  async function cashWithoutTill(institution: string, counter: string, personId: string, toDay: string, exceptTill?: string) {
    const mine = (await store.find('counterTills', { institution, counter } as never, 500)).filter(t => t.cashier.personId === personId && t.close && t.id !== exceptTill);
    const since = mine.map(t => t.close!.at).sort().at(-1) ?? '';
    const fromDay = since ? since.slice(0, 10) : toDay;
    const entries = options.ledger ? (await options.ledger(institution, fromDay < toDay ? fromDay : toDay, toDay))
      .filter(e => e.counter === counter && e.cashier === personId && e.tender === 'cash' && !e.till && e.at > since) : [];
    const sum = (kind: string) => entries.filter(e => e.kind === kind).reduce((n, e) => n + e.amountMinor, 0);
    return { since, minor: sum('collection') - sum('refund'), collections: entries.filter(e => e.kind === 'collection').length };
  }

  return {
    // What a cash booking needs (pre-GCP batch 3): whether the applicable counter_till version requires an open till, and the cashier's open
    // till if there is one. No applicable version (production before sign-off) means not required; an open till is still linked when present.
    async cashTill(institution: string, counter: string, personId: string, at: Date) {
      const p = options.policies ? await options.policies.resolve(institution, 'counter_till', at) : null;
      const required = p ? p.parameters.requireOpenTillForCash !== false : false;
      const live = (await store.find('counterTills', { institution, counter, open: true }))[0];
      const own = live?.cashier.personId === personId ? live : undefined;
      const till = own?.status === 'open' ? own.id : null;
      const other = required && !live && (await store.find('counterTills', { institution, cashierLive: personId }))[0];
      const blocker: CashCheck['blocker'] = !required || till ? undefined :
        own ? { status: own.status, counter, day: own.businessDay } :
        { status: live ? 'occupied' : other ? 'other_counter' : 'missing', counter };
      return { required, till, ...(blocker ? { blocker } : {}), applied: p?.applied ?? null };
    },

    // A request conveys no authority to issue money. Derive both parties' scope on the server.
    async requestFloat(session: string) {
      const op = await core.operation(session, 'ticketing.till.request');
      const { temple, place } = await core.ownTemple(op, [CASH]);
      const a = op.actor.assignment, counter = a?.station, person = op.actor.personId;
      if (!counter || a.role !== 'cashier' || !can(op, CASH, place, { station:counter }))
        return refuse(op, 'station_required', 403, place, temple.id);
      if (temple.ticketing.state !== 'active') return refuse(op, 'module_not_active', 409, place, temple.id);
      const pol = await policyFor(op, place);
      if (!pol.parameters.requireOpenTillForCash) return refuse(op, 'till_not_required', 409, place, temple.id);
      return guarded(op, place, temple.id, async tx => {
        const institution = temple.id, day = istDay(tx.now());
        if ((await tx.find('counterTills', { institution, open:true })).some(t => t.counter === counter || t.cashier.personId === person))
          throw new Refusal('till_already_live', 409);
        const shifts = (await tx.find('counterTills', { institution, businessDay:day, counter })).filter(t => t.cashier.personId === person).length;
        const id = createHash('sha256').update(JSON.stringify([institution,day,counter,person,shifts])).digest('hex');
        if (!(await tx.find('floatRequests', { id })).length) {
          await tx.insert('floatRequests', { id, institution, day, counter, person, pending:true });
          await tx.append(event(op, 'allowed', place, id, { counter, day }));
        }
        return { requested:true };
      });
    },

    // ---- Supervisor issues an opening float to a cashier at a counter. ----
    async issue(session: string, body: Record<string, unknown>) {
      const op = await core.operation(session, 'ticketing.till.issue');
      const { temple, place } = await core.ownTemple(op, [SUP]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const counter = typeof body.counter === 'string' && stationPattern.test(body.counter.trim()) ? body.counter.trim() : null;
      const cashier = typeof body.cashier === 'string' && personPattern.test(body.cashier.trim()) ? body.cashier.trim() : null;
      const floatMinor = amountOf(body.float);
      if (!requestKey || !counter || !cashier || floatMinor === null) return refuse(op, 'invalid_till', 400, place, temple.id, { field: !requestKey ? 'requestKey' : !counter ? 'counter' : !cashier ? 'cashier' : 'float' });
      if (cashier === op.actor.personId) return refuse(op, 'till_self_issue_refused', 403, place, temple.id);
      const pol = await policyFor(op, place);
      if (floatMinor > pol.parameters.maxFloatMinor) return refuse(op, 'float_over_limit', 409, place, temple.id, { floatMinor, maxFloatMinor: pol.parameters.maxFloatMinor });
      const prior = (await store.find('counterTills', { institution: temple.id, requestKey }))[0];
      if (prior) {
        if (prior.counter !== counter || prior.cashier.personId !== cashier || prior.floatMinor !== floatMinor || prior.issuedBy !== op.actor.personId) return refuse(op, 'request_key_reused', 409, place, prior.id);
        return { till: prior, replayed: true };
      }
      return guarded(op, place, temple.id, async tx => {
        const at = tx.now().toISOString();
        const seq = await tx.nextNumber(temple.id, 'TICKET-TILL');
        const till: CounterTill = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: `${temple.registryCode}/TILL/${String(seq).padStart(6, '0')}`,
          requestKey, counter, cashier: { personId: cashier }, status: 'issued', open: true, cashierLive: cashier, floatMinor, issuedBy: op.actor.personId, issuedAt: at,
          businessDay: istDay(new Date(at)), policy: { version: pol.applied.version, source: pol.applied.source, ...pol.parameters }, version: 1,
          history: [entry(op.actor.personId, at, 'float issued', { floatMinor })], ...synthetic(op) };
        if (await tx.insert('counterTills', till) === 'duplicate') {
          if ((await tx.find('counterTills', { institution: temple.id, requestKey })).length) throw new Refusal('request_key_reused', 409);
          throw new Refusal('till_already_live', 409, { counter });
        }
        for (const r of await tx.find('floatRequests', { institution:temple.id, day:till.businessDay, counter, person:cashier, pending:true }))
          await tx.update('floatRequests', r.id, { pending:true }, { pending:false });
        await tx.append(event(op, 'allowed', place, till.id, { till: till.number, counter, cashier, floatMinor, policyVersion: pol.applied.version, policySource: pol.applied.source }));
        return { till, replayed: false };
      });
    },

    // ---- Cashier counts the float (blind) and opens the till; a mismatch is disputed. ----
    async accept(session: string, body: Record<string, unknown>) {
      const op = await core.operation(session, 'ticketing.till.accept');
      const t0 = await load(op, body.till), place = placeOf(t0);
      if (t0.cashier.personId !== op.actor.personId) return refuse(op, 'not_till_cashier', 403, place, t0.id);
      if (!can(op, CASH, place, { station: t0.counter })) return refuse(op, op.actor.assignment?.station && op.actor.assignment.station !== t0.counter ? 'counter_mismatch' : reasonFor(op, [CASH], place), 403, place, t0.id);
      const count = countOf(body);
      if ('invalid' in count) return refuse(op, count.invalid, 400, place, t0.id);
      await policyFor(op, place);
      return guarded(op, place, t0.id, async tx => {
        const t = (await tx.get('counterTills', t0.id))!;
        if (t.status !== 'issued') throw new Refusal('till_not_issued', 409, { status: t.status });
        const at = tx.now().toISOString(), matches = count.minor === t.floatMinor;
        const saved = await save(tx, t, ['issued'], matches
          ? { status: 'open', openedAt: at, floatCount: { minor: count.minor, at }, cashier: { personId: t.cashier.personId, assignmentId: op.actor.assignment!.id } }
          : { status: 'float_disputed', floatCount: { minor: count.minor, at } }, matches ? 'float accepted' : 'float count disputed', op.actor.personId, at, { countedMinor: count.minor });
        await tx.append(event(op, 'allowed', place, t.id, { till: t.number, counter: t.counter, floatMinor: t.floatMinor, countedMinor: count.minor, matches }));
        return { till: saved, matches };
      });
    },

    // ---- Supervisor cancels a float not yet accepted (or disputed) and may issue again. ----
    async cancel(session: string, body: Record<string, unknown>) {
      const op = await core.operation(session, 'ticketing.till.cancel');
      const t0 = await load(op, body.till), place = placeOf(t0);
      await core.require(op, [SUP], place, t0.id);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, t0.id);
      return guarded(op, place, t0.id, async tx => {
        const t = (await tx.get('counterTills', t0.id))!;
        if (t.status !== 'issued' && t.status !== 'float_disputed') throw new Refusal('till_not_cancellable', 409, { status: t.status });
        const at = tx.now().toISOString();
        const saved = await save(tx, t, ['issued', 'float_disputed'], { status: 'cancelled', cancelled: { by: op.actor.personId, at, reason } }, 'float cancelled', op.actor.personId, at, undefined, ['open', 'cashierLive']);
        await tx.append(event(op, 'allowed', place, t.id, { till: t.number, counter: t.counter, was: t.status }));
        return { till: saved };
      });
    },

    // ---- Cashier closes the shift with a cash count: expected = float + cash collections - cash refunds. ----
    async close(session: string, body: Record<string, unknown>) {
      const op = await core.operation(session, 'ticketing.till.close');
      const t0 = await load(op, body.till), place = placeOf(t0);
      if (t0.cashier.personId !== op.actor.personId) return refuse(op, 'not_till_cashier', 403, place, t0.id);
      if (!can(op, CASH, place, { station: t0.counter })) return refuse(op, op.actor.assignment?.station && op.actor.assignment.station !== t0.counter ? 'counter_mismatch' : reasonFor(op, [CASH], place), 403, place, t0.id);
      const count = countOf(body);
      if ('invalid' in count) return refuse(op, count.invalid, 400, place, t0.id);
      await policyFor(op, place);
      if (t0.status !== 'open') return refuse(op, 'till_not_open', 409, place, t0.id, { status: t0.status });
      const cash = await cashOf(t0, istDay(op.at));
      const before = await cashWithoutTill(t0.institution, t0.counter, t0.cashier.personId, istDay(op.at), t0.id);
      return guarded(op, place, t0.id, async tx => {
        const t = (await tx.get('counterTills', t0.id))!;
        if (t.status !== 'open') throw new Refusal('till_not_open', 409, { status: t.status });
        const at = tx.now().toISOString();
        const expectedMinor = t.floatMinor + cash.collectionsMinor - cash.refundsMinor + before.minor, varianceMinor = count.minor - expectedMinor;
        const close = { at, countedMinor: count.minor, ...(count.denominations ? { denominations: count.denominations } : {}), cashCollectionsMinor: cash.collectionsMinor - cash.refundsMinor,
          cashCollections: cash.collections, ...(before.minor || before.collections ? { cashBeforeTillMinor: before.minor, cashBeforeTill: before.collections } : {}),
          expectedMinor, varianceMinor, withinTolerance: Math.abs(varianceMinor) <= t.policy.varianceToleranceMinor };
        const saved = await save(tx, t, ['open'], { status: 'closing', close }, 'shift closed', op.actor.personId, at, { countedMinor: count.minor, expectedMinor, varianceMinor });
        await tx.append(event(op, 'allowed', place, t.id, { till: t.number, counter: t.counter, floatMinor: t.floatMinor, cashCollectionsMinor: close.cashCollectionsMinor,
          cashCollections: cash.collections, cashBeforeTillMinor: before.minor, countedMinor: count.minor, expectedMinor, varianceMinor, withinTolerance: close.withinTolerance }));
        return { till: saved };
      });
    },

    // ---- MA-1 (Shashi 2026-12-18): no till, no float. At the end of the day the cashier closes the counter and counts the cash; expected =
    // the cashier's cash collections at this counter taken without a till since their last close, less cash refunds. The e-ticket administrator
    // then receives and counts it (receive); a count that differs goes to the Executive Officer (decide, adjustment.approve). ----
    async closeCounter(session: string, body: Record<string, unknown>) {
      const op = await core.operation(session, 'ticketing.counter.close');
      const a = op.actor.assignment, counter = a?.station;
      const temple = a ? await options.registry.temple(a.institution) : null;
      if (!a || !temple || !counter) return refuse(op, 'counter_assignment_required', 403);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction };
      if (!can(op, CASH, place, { station: counter })) return refuse(op, reasonFor(op, [CASH], place), 403, place, temple.id);
      const count = countOf(body);
      if ('invalid' in count) return refuse(op, count.invalid, 400, place, temple.id);
      const pol = await policyFor(op, place);
      const mine = await store.find('counterTills', { institution: temple.id, counter } as never, 500);
      const pendingClose = mine.find(t => t.cashier.personId === op.actor.personId && t.status === 'closing');
      if (pendingClose) return refuse(op, 'counter_close_pending', 409, place, pendingClose.id);
      const last = mine.filter(t => t.cashier.personId === op.actor.personId && t.close).map(t => t.close!.at).sort().at(-1);
      const today = istDay(op.at), since = last ?? '';
      const fromDay = last ? last.slice(0, 10) : today;
      const entries = options.ledger ? (await options.ledger(temple.id, fromDay < today ? fromDay : today, today))
        .filter(e => e.counter === counter && e.cashier === op.actor.personId && e.tender === 'cash' && !e.till && e.at > since) : [];
      const sum = (kind: string) => entries.filter(e => e.kind === kind).reduce((n, e) => n + e.amountMinor, 0);
      const cashMinor = sum('collection') - sum('refund'), collections = entries.filter(e => e.kind === 'collection').length;
      return guarded(op, place, temple.id, async tx => {
        const at = tx.now().toISOString();
        const seq = await tx.nextNumber(temple.id, 'TICKET-TILL');
        const varianceMinor = count.minor - cashMinor;
        const till: CounterTill = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: `${temple.registryCode}/TILL/${String(seq).padStart(6, '0')}`,
          requestKey: 'close-' + randomUUID(), counter, cashier: { personId: op.actor.personId, assignmentId: a.id }, status: 'closing', floatMinor: 0, issuedBy: op.actor.personId, issuedAt: at,
          businessDay: today, openedAt: since || at, policy: { version: pol.applied.version, source: pol.applied.source, ...pol.parameters },
          close: { at, countedMinor: count.minor, ...(count.denominations ? { denominations: count.denominations } : {}), cashCollectionsMinor: cashMinor, cashCollections: collections,
            expectedMinor: cashMinor, varianceMinor, withinTolerance: Math.abs(varianceMinor) <= pol.parameters.varianceToleranceMinor },
          version: 1, history: [entry(op.actor.personId, at, 'counter closed', { countedMinor: count.minor, expectedMinor: cashMinor })], ...synthetic(op) };
        if (await tx.insert('counterTills', till) === 'duplicate') throw new Refusal('till_changed_meanwhile', 409);
        await tx.append(event(op, 'allowed', place, till.id, { till: till.number, counter, countedMinor: count.minor, expectedMinor: cashMinor, varianceMinor, cashCollections: collections }));
        return { till };
      });
    },

    // CR-2: read-only. The cashier's own figures only (ticket.issue at their own counter). Shown to the cashier before they count (Shashi chose
    // this 2026-12-19: the receiver still counts blind). The window matches what the close will use: the open till, or since the last close.
    async mySales(session: string): Promise<MySales> {
      const op = await core.operation(session, 'ticketing.sales.summary');
      const a = op.actor.assignment, counter = a?.station;
      const temple = a ? await options.registry.temple(a.institution) : null;
      if (!a || !temple || !counter) return refuse(op, 'counter_assignment_required', 403);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction };
      if (!can(op, CASH, place, { station: counter })) return refuse(op, reasonFor(op, [CASH], place), 403, place, temple.id);
      const me = op.actor.personId, today = istDay(op.at);
      const mine = (await store.find('counterTills', { institution: temple.id, counter } as never, 500)).filter(t => t.cashier.personId === me);
      const till = mine.find(t => t.open && t.status === 'open');
      const pending = mine.some(t => t.status === 'closing');
      const last = mine.filter(t => t.close).map(t => t.close!.at).sort().at(-1);
      // CR-3: from the last close, so cash taken before the till opened (same drawer) is in the figures too.
      const since = last ?? null;
      const fromDay = last ? last.slice(0, 10) : till && till.businessDay < today ? till.businessDay : today;
      const entries = options.ledger ? (await options.ledger(temple.id, fromDay < today ? fromDay : today, today))
        .filter(e => e.counter === counter && e.cashier === me && (!since || e.at > since)) : [];
      const sales = entries.filter(e => e.kind === 'collection'), refunds = entries.filter(e => e.kind === 'refund');
      const qty = options.quantities && sales.length ? await options.quantities(sales.map(e => e.orderId)).catch(() => null) : null;
      const byName = new Map<string, { name: string; sales: number; people: number | null; amountMinor: number }>();
      for (const e of sales) {
        const row = byName.get(e.service) ?? { name: e.service || 'Ticket', sales: 0, people: qty ? 0 : null, amountMinor: 0 };
        row.sales++; row.amountMinor += e.amountMinor;
        if (row.people !== null) row.people += qty?.[e.orderId] ?? 0;
        byName.set(e.service, row);
      }
      const tenders = (['cash', 'upi', 'card', 'other'] as const).map(tender => {
        const of = sales.filter(e => (e.tender ?? 'other') === tender);
        return { tender, sales: of.length, amountMinor: of.reduce((n, e) => n + e.amountMinor, 0) };
      }).filter(t => t.sales || t.tender !== 'other');
      // The drawer: what the close will expect. With a till, its float plus the cash taken into it; without one, cash taken without a till.
      const inDrawer = (e: LedgerEntry) => e.tender === 'cash' && (till ? e.till === till.id : !e.till);
      const beforeTill = (e: LedgerEntry) => !!till && e.tender === 'cash' && !e.till;
      const cashMinor = sales.filter(inDrawer).reduce((n, e) => n + e.amountMinor, 0), cashRefundsMinor = [...refunds.filter(inDrawer), ...refunds.filter(beforeTill)].reduce((n, e) => n + e.amountMinor, 0);
      const beforeTillMinor = sales.filter(beforeTill).reduce((n, e) => n + e.amountMinor, 0), beforeTillSales = sales.filter(beforeTill).length;
      const floatMinor = till?.floatMinor ?? 0;
      const totalMinor = sales.reduce((n, e) => n + e.amountMinor, 0) - refunds.reduce((n, e) => n + e.amountMinor, 0);
      await store.record(event(op, 'allowed', place, temple.id, { counter, sales: sales.length, mode: till ? 'till' : 'counter' }));
      const tickets = [...byName.values()].sort((x, y) => y.amountMinor - x.amountMinor);
      return { counter, since, mode: till ? 'till' : 'counter', pending, tickets, refunds: { count: refunds.length, amountMinor: refunds.reduce((n, e) => n + e.amountMinor, 0) },
        tenders, totalMinor, sales: sales.length, people: qty ? tickets.reduce((n, t) => n + (t.people ?? 0), 0) : null,
        drawer: { floatMinor, cashMinor, beforeTillMinor, beforeTillSales, cashRefundsMinor, expectedMinor: floatMinor + cashMinor + beforeTillMinor - cashRefundsMinor }, tillOpenedAt: till ? (till.openedAt ?? till.issuedAt) : null };
    },

    // ---- A supervisor other than the cashier receives the cash and counts it (blind). ----
    async receive(session: string, body: Record<string, unknown>) {
      const op = await core.operation(session, 'ticketing.till.receive');
      const t0 = await load(op, body.till), place = placeOf(t0);
      await core.require(op, [SUP], place, t0.id);
      if (!independentOfCashier(op, t0)) return refuse(op, 'till_receiver_not_independent', 403, place, t0.id);
      const count = countOf(body);
      if ('invalid' in count) return refuse(op, count.invalid, 400, place, t0.id);
      await policyFor(op, place);
      return guarded(op, place, t0.id, async tx => {
        const t = (await tx.get('counterTills', t0.id))!;
        if (t.status !== 'closing' || !t.close) throw new Refusal('till_not_closing', 409, { status: t.status });
        const at = tx.now().toISOString(), matchesCashier = count.minor === t.close.countedMinor;
        const status: CounterTill['status'] = !matchesCashier ? 'handover_disputed' : t.close.withinTolerance ? 'closed' : 'variance_review';
        const saved = await save(tx, t, ['closing'], { status, receipt: { by: op.actor.personId, at, countedMinor: count.minor, matchesCashier } }, 'cash received', op.actor.personId, at,
          { countedMinor: count.minor, matchesCashier }, ['open', 'cashierLive']);
        await tx.append(event(op, 'allowed', place, t.id, { till: t.number, counter: t.counter, cashier: t.cashier.personId, cashierCountMinor: t.close.countedMinor,
          receivedCountMinor: count.minor, matchesCashier, varianceMinor: t.close.varianceMinor, status }));
        return { till: saved };
      });
    },

    // ---- A finance approver (not the cashier, not the receiver; authority instrument covering the amount) accepts a variance or dispute. ----
    async decide(session: string, body: Record<string, unknown>) {
      const op = await core.operation(session, 'ticketing.till.variance.decide');
      const t0 = await load(op, body.till), place = placeOf(t0);
      const amountMinor = Math.max(Math.abs(t0.close?.varianceMinor ?? 0), Math.abs((t0.receipt?.countedMinor ?? 0) - (t0.close?.countedMinor ?? 0)));
      const decision = core.decide(op, FIN, place, { initiatorPersonId: t0.cashier.personId, amountMinor });
      if (!decision) return refuse(op, op.actor.personId === t0.cashier.personId ? 'self_review_refused' : reasonFor(op, [FIN], place), 403, place, t0.id, { amountMinor });
      if (t0.receipt?.by === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, t0.id);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, t0.id);
      return guarded(op, place, t0.id, async tx => {
        const t = (await tx.get('counterTills', t0.id))!;
        if (t.status !== 'variance_review' && t.status !== 'handover_disputed') throw new Refusal('till_not_in_review', 409, { status: t.status });
        const at = tx.now().toISOString();
        const saved = await save(tx, t, ['variance_review', 'handover_disputed'], { status: 'variance_accepted', decision: { by: op.actor.personId, at, reason, authorityReference: decision.authorityReference ?? '' } },
          'variance accepted', op.actor.personId, at, { amountMinor });
        await tx.append(event(op, 'allowed', place, t.id, { till: t.number, counter: t.counter, was: t.status, varianceMinor: t.close?.varianceMinor ?? 0, amountMinor,
          authorityReference: decision.authorityReference ?? '' }));
        return { till: saved };
      });
    },

    // ---- Day view: tills of an IST day with late cash, plus tills still live from earlier days and cash collections without a till. ----
    async day(session: string, query: { day?: string | null }) {
      const op = await core.operation(session, 'ticketing.till.read');
      const a = op.actor.assignment;
      const temple = a ? await options.registry.temple(a.institution) : null;
      if (!temple) return refuse(op, a ? reasonFor(op, [SUP, RECON, CASH, FIN]) : 'assignment_required', 403);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction };
      const full = can(op, SUP, place) || can(op, RECON, place) || can(op, FIN, place, core.readAs(op));
      const cashierOnly = !full && can(op, CASH, place);
      if (!full && !cashierOnly) return refuse(op, reasonFor(op, [SUP, RECON, CASH, FIN], place), 403, place, temple.id);
      const today = istDay(op.at);
      const day = query.day && dayPattern.test(query.day) ? query.day : today;
      const ofDay = await store.find('counterTills', { institution: temple.id, businessDay: day });
      const stale = (await store.find('counterTills', { institution: temple.id, open: true })).filter(t => t.businessDay < day);
      const ledger = options.ledger ? await options.ledger(temple.id, day, day) : [];
      const tills = await Promise.all([...ofDay, ...stale].filter(t => !cashierOnly || t.cashier.personId === op.actor.personId).map(async t => {
        const late = t.close && live.indexOf(t.status) < 0 || t.status === 'closing' ? await cashOf(t, today) : null;
        const lateCashMinor = late && t.close ? (late.collectionsMinor - late.refundsMinor) - t.close.cashCollectionsMinor : 0;
        // Blind counts: the cashier does not see an unaccepted float; a supervisor does not see the cashier's count before receiving.
        const hideFloat = cashierOnly && t.status === 'issued' && t.policy.blindCount;
        const hideClose = !cashierOnly && t.status === 'closing' && t.policy.blindCount;
        const { close, ...rest } = t;
        const difference = Math.max(Math.abs(t.close?.varianceMinor ?? 0), Math.abs((t.receipt?.countedMinor ?? 0) - (t.close?.countedMinor ?? 0)));
        const canReview = (t.status === 'variance_review' || t.status === 'handover_disputed') &&
          t.receipt?.by !== op.actor.personId && t.cashier.personId !== op.actor.personId &&
          !!core.decide(op, FIN, place, { initiatorPersonId:t.cashier.personId, amountMinor:difference });
        // CR-1: cash taken so far on an open till, for the Cash handover card. Not shown where counts are blind (the receiver must not know
        // the expected amount before counting) and only to those who see every till.
        const now = full && t.status === 'open' && !t.policy.blindCount ? await cashOf(t, today) : null;
        const soFar = now ? { cashMinor: t.floatMinor + now.collectionsMinor - now.refundsMinor, sales: now.collections } : undefined;
        return { ...rest, canReview, floatMinor: hideFloat ? null : t.floatMinor, close: close && !hideClose ? close : close ? { at: close.at } : undefined, lateCashMinor, ...(soFar ? { soFar } : {}),
          stale: t.businessDay < day, canReceive: full && can(op, SUP, place) && t.status === 'closing' && t.cashier.personId !== op.actor.personId };
      }));
      const unattributedCash = full ? ledger.filter(e => e.kind === 'collection' && e.tender === 'cash' && !e.till).map(e => ({ orderId: e.orderId, amountMinor: e.amountMinor, counter: e.counter, cashier: e.cashier })) : [];
      const sum = (f: (t: typeof tills[number]) => number) => tills.reduce((s, t) => s + f(t), 0);
      await store.record(event(op, 'allowed', place, temple.id, { day, tills: tills.length, stale: stale.length, unattributedCash: unattributedCash.length }));
      return {
        requests: day !== today || !(cashierOnly || can(op, SUP, place)) ? [] :
          (await store.find('floatRequests', { institution:temple.id, day, pending:true })).filter(r =>
            (cashierOnly ? r.person === op.actor.personId && r.counter === a?.station : r.person !== op.actor.personId) &&
            ![...ofDay,...stale].some(t => t.open && (t.counter === r.counter || t.cashier.personId === r.person))),
        institution: temple.id, day, today, tills: tills.sort((x, y) => x.number.localeCompare(y.number)), unattributedCash,
        totals: full ? { floatMinor: sum(t => t.floatMinor ?? 0), varianceMinor: sum(t => t.close && 'varianceMinor' in t.close ? (t.close.varianceMinor as number) : 0), lateCashMinor: sum(t => t.lateCashMinor) } : null,
        exceptions: full ? { stale: stale.length, lateCash: tills.filter(t => t.lateCashMinor).length, inReview: tills.filter(t => t.status === 'variance_review' || t.status === 'handover_disputed').length,
          unattributedCash: unattributedCash.length } : null,
        canIssue: can(op, SUP, place), canDecide: can(op, FIN, place, core.readAs(op)), personId: op.actor.personId,
      };
    },
  };
}
export type CounterTills = ReturnType<typeof makeCounterTills>;
