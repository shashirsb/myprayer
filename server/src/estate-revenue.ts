// Estate revenue office (module 9, pre-GCP batch 5: M09-03). Additive to src/estate.ts:
//   - QR receipts: every rent receipt carries a verification code (HMAC of the receipt ID under the server key, never stored). The public
//     verification page shows only the temple, the receipt number, amount, period and date; never the lessee.
//   - Simulated printing: the first print of a receipt is the original; every later print is a numbered DUPLICATE with a reason. The slip text
//     is rendered here and kept with its hash; no printer is driven (the shared thermal simulator is a separate integration point).
//   - Mock bank reconciliation: the accountant imports a statement (synthetic lines); credit lines are matched to non-cash rent receipts, deposits
//     and charge payments by reference and amount (within the LR-18 tolerance), and cash by the day's cash collections ("CASH-YYYY-MM-DD"); a
//     line left unmatched is cleared by a different person with a reason.
//   - Journal export: unexported estate journal entries go in one idempotent batch (request key) to the accounts destination; the estate journal
//     carries demo account codes (FX-1), so only the local sandbox may receive it; LR-18 can require the temple to reconcile first.
// No bank, printer or accounts system outside the process is contacted.
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { redactText } from './evidence.ts';
import type { FundAccess, Operation } from './fund-core.ts';
import { rupees, toPaise } from './fund-policy.ts';
import { estatePolicy } from './estate-policy.ts';
import { estateFamily } from './estate-rules.ts';
import { reconcile, reconcileExtra } from './estate.ts';
import type { EstateOptions } from './estate.ts';
import type { AccountsDestination } from './hospitality-accounts.ts';
import { Refusal, Retry, hospitalityCore, keyPattern, refPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { EstateRecord, HospitalityStore, HospitalityTx, RentReceipt } from './hospitality-store.ts';
import type { TempleRecord } from './registry.ts';
import { istDay } from './settlement.ts';

export type EstateRevenueOptions = EstateOptions & { receiptKey?: Buffer; destination?: AccountsDestination };
const P = estatePolicy.permissions;
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const entry = (by: string, at: string, action: string) => ({ at, by, action });
const keyOf = (v: unknown) => typeof v === 'string' && keyPattern.test(v) ? v : null;
const receiptNumberPattern = /^([A-Z0-9][A-Z0-9-]{1,40})\/RRC\/(\d{6})$/;
export const receiptVerifyPath = '/verify/rent-receipt';

export function makeEstateRevenue(store: HospitalityStore, access: FundAccess, options: EstateRevenueOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, synthetic, readAs } = core;
  const clock = options.clock ?? (() => new Date());
  // Development without a configured key uses a per-process key (codes stop verifying after a restart, never the reverse).
  const key = options.receiptKey ? createHmac('sha256', options.receiptKey).update('myprayer-rent-receipt').digest() : randomBytes(32);
  const tokenOf = (receiptId: string) => createHmac('sha256', key).update('rent-receipt|' + receiptId).digest('base64url').slice(0, 16);
  const verifyUrl = (r: Pick<RentReceipt, 'id' | 'number'>) => receiptVerifyPath + '?r=' + encodeURIComponent(r.number) + '&t=' + tokenOf(r.id);
  const settingsOf = async (institution: string) => {
    const t = await options.registry.temple(institution);
    return estateFamily.forTemple(store as never, { stateScope: t?.stateScope ?? '', jurisdiction: t?.jurisdiction ?? '' }, !!options.production);
  };
  const receiptFacts = (r: RentReceipt) => ({ receipt: r.id, receiptNumber: r.number, demand: r.demandId, lease: r.leaseId });
  async function loadReceipt(op: Operation, id: unknown, permissions: string[], extra?: Record<string, unknown>) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('rentReceipts', id) : null;
    await require(op, permissions, doc ? placeOf(doc) : null, typeof id === 'string' ? id.slice(0, 64) : undefined, extra);
    return doc!;
  }
  const slipText = (t: TempleRecord | null, r: RentReceipt, copy: number) => [
    (t?.name ?? r.institution).toUpperCase(), 'RENT RECEIPT' + (copy > 1 ? ` — DUPLICATE (copy ${copy})` : ''), 'Receipt ' + r.number, 'Lease ' + r.leaseNumber + ' · period ' + r.period,
    'Amount ' + rupees(r.amountMinor) + ' · ' + r.mode, 'Received on ' + r.receivedOn, 'Verify: scan the QR code', r.synthetic ? 'SYNTHETIC — NOT A REAL RECEIPT' : ''].filter(Boolean).join('\n');

  return {
    verifyUrl,
    // ---- Receipt drawer data: the receipt, its QR payload and its prints (temple readers). ----
    async receipt(session: string, id: string) {
      const op = await operation(session, 'estate.receipt.read');
      const r = await loadReceipt(op, id, P.read, readAs(op));
      const place = placeOf(r);
      const S = (await settingsOf(r.institution)).settings;
      const prints = (await store.find('estateRecords', { institution: r.institution, type: 'print' }, 5000)).filter(p => p.data.receiptId === r.id).sort((a, b) => a.data.copy - b.data.copy);
      await store.record(event(op, 'allowed', place, r.id, receiptFacts(r)));
      return { receipt: r, qr: S.receiptQr ? verifyUrl(r) : null, prints, today: istDay(op.at), can: { print: can(op, P.receipt, place) } };
    },
    // ---- Public verification (anonymous): the temple, number, amount, period and date when the code matches; nothing otherwise. ----
    async verifyPublic(query: { r?: string | null; t?: string | null }) {
      const at = clock(), correlation = randomUUID();
      const number = (query.r ?? '').trim().toUpperCase(), token = (query.t ?? '').trim();
      const m = receiptNumberPattern.exec(number);
      const temple = m && options.registry.byCode ? await options.registry.byCode(m[1]) : null;
      const [r] = temple ? await store.find('rentReceipts', { institution: temple.id, number }, 1) : [];
      const want = r ? Buffer.from(tokenOf(r.id)) : Buffer.alloc(0), got = Buffer.from(token.slice(0, 32));
      const valid = !!r && want.length === got.length && timingSafeEqual(want, got);
      await store.record({ actor: 'public', actorType: 'anonymous', action: 'estate.receipt.verify', outcome: valid ? 'allowed' : 'denied', ...(valid ? {} : { reason: 'not_verified' }),
        ...(temple ? { institution: temple.id, jurisdiction: temple.jurisdiction } : {}), ...(valid ? { record: r!.id } : {}), correlation, policyVersion: estatePolicy.version, at,
        detail: { channel: 'public-web', referenceDigest: createHash('sha256').update(number).digest('hex').slice(0, 16) } });
      return valid ? { valid: true as const, temple: temple!.name, receipt: r!.number, amount: rupees(r!.amountMinor), amountMinor: r!.amountMinor, period: r!.period, receivedOn: r!.receivedOn,
        mode: r!.mode === 'deposit-adjustment' ? 'settled from security deposit' : r!.mode, synthetic: !!r!.synthetic } : { valid: false as const };
    },
    // ---- Simulated print: original once, then numbered duplicates with a reason. ----
    async printReceipt(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'estate.receipt.print');
      const r = await loadReceipt(op, body.receipt, [P.receipt]);
      const place = placeOf(r), me = op.actor.personId;
      const requestKey = keyOf(body.requestKey), reason = body.reason === undefined || body.reason === '' ? undefined : text(body.reason, 5, 200);
      if (!requestKey || reason === null) return refuse(op, !requestKey ? 'request_key_required' : 'invalid_reason', 400, place, r.id, receiptFacts(r));
      const temple = await options.registry.temple(r.institution);
      return guarded(op, place, r.id, async tx => {
        const [earlier] = await tx.find('estateRecords', { institution: r.institution, requestKey });
        if (earlier) {
          if (earlier.type !== 'print' || earlier.data.receiptId !== r.id || earlier.by !== me) throw new Refusal('request_key_reused', 409, receiptFacts(r));
          await tx.append(event(op, 'allowed', place, r.id, { ...receiptFacts(r), copy: earlier.data.copy, replayed: true }));
          return { print: earlier, replayed: true };
        }
        const prior = (await tx.find('estateRecords', { institution: r.institution, type: 'print' })).filter(p => p.data.receiptId === r.id);
        const copy = prior.length + 1;
        if (copy > 1 && !reason) throw new Refusal('duplicate_reason_required', 409, { ...receiptFacts(r), copy });
        const slip = slipText(temple, r, copy), at = op.at.toISOString();
        const doc: EstateRecord = { id: randomUUID(), institution: r.institution, jurisdiction: r.jurisdiction, type: 'print', requestKey, leaseId: r.leaseId, dedupeKey: 'print|' + r.id + '|' + copy,
          status: 'printed', data: { receiptId: r.id, receiptNumber: r.number, copy, duplicate: copy > 1, ...(reason ? { reason } : {}), printer: 'simulated', slip, slipHash: createHash('sha256').update(slip).digest('hex') },
          by: me, role: op.actor.assignment?.role, at, version: 1, history: [entry(me, at, copy > 1 ? 'duplicate printed' : 'original printed')], ...synthetic(op) };
        if (await tx.insert('estateRecords', doc) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, r.id, { ...receiptFacts(r), copy, duplicate: copy > 1, ...(reason ? { printReason: redactText(reason, 200) } : {}), printer: 'simulated' }));
        return { print: doc, replayed: false };
      });
    },

    // ---- Mock bank statement import with automatic matching. ----
    async importStatement(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'estate.bank.import');
      const { temple, place } = await core.ownTemple(op, [P.receipt]);
      const me = op.actor.personId, today = istDay(op.at);
      const S = (await settingsOf(temple.id)).settings;
      const requestKey = keyOf(body.requestKey);
      const statementRef = typeof body.statementRef === 'string' && refPattern.test(body.statementRef.trim()) ? body.statementRef.trim() : null;
      const raw = Array.isArray(body.lines) ? body.lines : typeof body.lines === 'string' ? body.lines.split(/\r?\n/).filter(x => x.trim()).map(x => { const [date, amount, reference, ...rest] = x.split(','); return { date: date?.trim(), amount: amount?.trim(), reference: reference?.trim(), narration: rest.join(',').trim() }; }) : null;
      const lines = raw?.slice(0, 501).map((x, i) => { const o = (x ?? {}) as Record<string, unknown>; const amountMinor = toPaise(o.amount);
        return { n: i + 1, date: validDay(o.date) ? o.date : null, amountMinor, reference: typeof o.reference === 'string' && refPattern.test(o.reference.trim()) ? o.reference.trim() : null,
          narration: typeof o.narration === 'string' ? o.narration.slice(0, 80) : '' }; });
      const bad = lines?.find(l => !l.date || l.date > today || l.amountMinor === null || l.amountMinor <= 0 || !l.reference);
      const invalid = !requestKey ? 'request_key_required' : !statementRef ? 'statement_reference_required' : !lines || !lines.length || lines.length > 500 ? 'invalid_lines' : bad ? 'invalid_line' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid, ...(bad ? { line: bad.n } : {}) });
      const tolerance = S.bankMatchToleranceRupees * 100;
      const print = fingerprint({ statementRef, lines });
      return guarded(op, place, temple.id, async tx => {
        await core.activeIn(tx, temple.id, 'estate', ['suspended']);
        const [earlier] = await tx.find('estateRecords', { institution: temple.id, requestKey });
        if (earlier) {
          if (earlier.type !== 'statement' || earlier.fingerprint !== print || earlier.by !== me) throw new Refusal('request_key_reused', 409, { number: earlier.number ?? '' });
          await tx.append(event(op, 'allowed', place, earlier.id, { statement: earlier.id, replayed: true })); return { statement: earlier, replayed: true };
        }
        if ((await tx.find('estateRecords', { institution: temple.id, dedupeKey: 'statement|' + statementRef })).length) throw new Refusal('statement_already_imported', 409, { statementRef: redactText(statementRef!) });
        // Candidates: money that reached the bank (non-cash rent receipts, deposits, charge payments) not yet matched by an earlier statement.
        const matchedBefore = new Set((await tx.find('estateRecords', { institution: temple.id, type: 'statement' })).flatMap(s => (s.data.lines as { match?: { ref: string } }[]).map(l => l.match?.ref).filter(Boolean) as string[]));
        const receipts = await tx.find('rentReceipts', { institution: temple.id });
        const records = await tx.find('estateRecords', { institution: temple.id });
        const candidates: { ref: string; kind: string; number: string; reference?: string; amountMinor: number; day?: string }[] = [
          ...receipts.filter(r => r.mode !== 'cash' && r.mode !== 'deposit-adjustment').map(r => ({ ref: 'receipt:' + r.id, kind: 'rent receipt', number: r.number, reference: r.reference, amountMinor: r.amountMinor })),
          ...records.filter(r => r.type === 'deposit' || r.type === 'charge').flatMap(r => (r.data.payments as { kind?: string; mode: string; reference?: string; amountMinor: number }[])
            .filter(p => p.mode !== 'cash' && p.kind !== 'refund').map((p, i) => ({ ref: r.type + ':' + r.id + ':' + i, kind: r.type, number: r.number ?? '', reference: p.reference, amountMinor: p.amountMinor }))),
          // Cash: one candidate per receipt day, "CASH-YYYY-MM-DD", for the day's cash rent receipts.
          ...[...receipts.filter(r => r.mode === 'cash').reduce((m, r) => m.set(r.receivedOn, (m.get(r.receivedOn) ?? 0) + r.amountMinor), new Map<string, number>())]
            .map(([day, amountMinor]) => ({ ref: 'cash:' + day, kind: 'cash deposit', number: 'CASH-' + day, reference: 'CASH-' + day, amountMinor, day })),
        ].filter(c => !matchedBefore.has(c.ref));
        const used = new Set<string>();
        const matched = lines!.map(l => {
          const c = candidates.find(x => !used.has(x.ref) && x.reference && x.reference.toUpperCase() === l.reference!.toUpperCase() && Math.abs(x.amountMinor - l.amountMinor!) <= tolerance);
          if (c) used.add(c.ref);
          return { ...l, status: c ? 'matched' : 'unmatched', ...(c ? { match: { ref: c.ref, kind: c.kind, number: c.number, amountMinor: c.amountMinor, auto: true } } : {}) };
        });
        const at = op.at.toISOString();
        const seq = await tx.nextNumber(temple.id, 'ESTATE-BNK');
        const unmatched = matched.filter(l => l.status === 'unmatched').length;
        const doc: EstateRecord = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, type: 'statement', number: `${temple.registryCode}/BNK/${String(seq).padStart(6, '0')}`, seq,
          requestKey: requestKey!, fingerprint: print, dedupeKey: 'statement|' + statementRef, status: unmatched ? 'exceptions' : 'reconciled',
          data: { statementRef, lines: matched, totalMinor: matched.reduce((t, l) => t + l.amountMinor!, 0), unmatched, toleranceMinor: tolerance, mock: true,
            pendingInBank: candidates.filter(c => !used.has(c.ref)).map(c => ({ ref: c.ref, kind: c.kind, number: c.number, amountMinor: c.amountMinor })) },
          by: me, role: op.actor.assignment?.role, at, version: 1, history: [entry(me, at, 'statement imported')], ...synthetic(op) };
        if (await tx.insert('estateRecords', doc) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, doc.id, { statement: doc.id, statementNumber: doc.number!, lines: matched.length, matched: matched.length - unmatched, unmatched, totalMinor: doc.data.totalMinor, mock: true }));
        return { statement: doc, replayed: false };
      });
    },
    // A line left unmatched is cleared by a different person (estate approver, finance reconciler or accountant other than the importer) with a reason:
    // matched to a candidate by hand, or excluded as not estate money.
    async clearLine(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'estate.bank.clear');
      const doc = typeof body.statement === 'string' && uuidPattern.test(body.statement) ? await store.get('estateRecords', body.statement) : null;
      const s = doc && doc.type === 'statement' ? doc : null;
      await require(op, [P.receipt, 'finance.reconcile', P.approve], s ? placeOf(s) : null, typeof body.statement === 'string' ? body.statement.slice(0, 64) : undefined, s ? readAs(op) : undefined);
      const place = placeOf(s!), me = op.actor.personId;
      if (s!.by === me) return refuse(op, 'self_review_refused', 403, place, s!.id, { statement: s!.id });
      const n = typeof body.line === 'number' ? body.line : typeof body.line === 'string' && /^\d{1,3}$/.test(body.line) ? Number(body.line) : null;
      const action = body.action === 'match' || body.action === 'exclude' ? body.action : null;
      const target = typeof body.target === 'string' ? body.target.slice(0, 120) : '';
      const reason = text(body.reason, 5, 250);
      const invalid = n === null ? 'invalid_line' : !action ? 'invalid_action' : action === 'match' && !target ? 'match_target_required' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, s!.id, { statement: s!.id, field: invalid });
      return guarded(op, place, s!.id, async tx => {
        const fresh = (await tx.get('estateRecords', s!.id))!;
        const lines = fresh.data.lines as { n: number; status: string; amountMinor: number; match?: unknown }[];
        const line = lines.find(l => l.n === n);
        if (!line) throw new Refusal('invalid_line', 409, { statement: s!.id });
        if (line.status !== 'unmatched') throw new Refusal('line_already_cleared', 409, { statement: s!.id, line: n! });
        const pending = fresh.data.pendingInBank as { ref: string; kind: string; number: string; amountMinor: number }[];
        const c = action === 'match' ? pending.find(x => x.ref === target) : undefined;
        if (action === 'match' && !c) throw new Refusal('match_target_not_pending', 409, { statement: s!.id, line: n! });
        const at = op.at.toISOString();
        const next = lines.map(l => l.n === n ? { ...l, status: action === 'match' ? 'matched' : 'excluded', clearedBy: me, clearedAt: at, reason, ...(c ? { match: { ...c, auto: false } } : {}) } : l);
        const unmatched = next.filter(l => l.status === 'unmatched').length;
        const done = { ...fresh.data, lines: next, unmatched, pendingInBank: c ? pending.filter(x => x.ref !== c.ref) : pending };
        if (!await tx.update('estateRecords', fresh.id, { version: fresh.version }, { data: done, status: unmatched ? 'exceptions' : 'reconciled', version: fresh.version + 1,
          history: [...fresh.history, entry(me, at, `line ${n} ${action === 'match' ? 'matched' : 'excluded'}`)] })) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { statement: fresh.id, line: n!, action: action!, importedBy: fresh.by, unmatched, ...(c ? { matchedTo: c.number } : {}), clearReason: redactText(reason!, 250) }));
        return { statement: { ...fresh, data: done, status: unmatched ? 'exceptions' : 'reconciled' }, replayed: false };
      });
    },
    async statements(session: string) {
      const op = await operation(session, 'estate.bank.read');
      const { temple, place } = await core.ownTemple(op, P.read, true);
      const list = (await store.find('estateRecords', { institution: temple.id, type: 'statement' }, 2000)).sort((a, b) => (b.seq ?? 0) - (a.seq ?? 0));
      const exports = (await store.find('estateRecords', { institution: temple.id, type: 'export' }, 2000)).sort((a, b) => b.at.localeCompare(a.at));
      const unexported = (await store.find('estateJournal', { institution: temple.id }, 100000)).filter(e => !e.exportId).length;
      await store.record(event(op, 'allowed', place, temple.id, { statements: list.length, exports: exports.length }));
      return { temple, statements: list, exports, unexported, destination: options.destination?.name ?? null, personId: op.actor.personId, today: istDay(op.at),
        can: { import: can(op, P.receipt, place), clear: [P.receipt, 'finance.reconcile', P.approve].some(p => can(op, p, place, readAs(op))), export: can(op, P.receipt, place) } };
    },
    async statement(session: string, id: string) {
      const op = await operation(session, 'estate.bank.statement.read');
      const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('estateRecords', id) : null;
      const s = doc && doc.type === 'statement' ? doc : null;
      await require(op, P.read, s ? placeOf(s) : null, typeof id === 'string' ? id.slice(0, 64) : undefined, readAs(op));
      await store.record(event(op, 'allowed', placeOf(s!), s!.id, { statement: s!.id }));
      return { statement: s!, personId: op.actor.personId, can: { clear: s!.by !== op.actor.personId && [P.receipt, 'finance.reconcile', P.approve].some(p => can(op, p, placeOf(s!), readAs(op))) } };
    },

    // ---- Estate journal export to the accounts destination (local sandbox only: demo codes, FX-1). Claim before send, idempotent by key. ----
    async exportJournal(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'estate.journal.export');
      const { temple, place } = await core.ownTemple(op, [P.receipt]);
      const requestKey = keyOf(body.requestKey);
      if (!requestKey) return refuse(op, 'request_key_required', 400, place);
      const destination = options.destination;
      if (!destination) return refuse(op, 'accounts_destination_not_configured', 409, place);
      if (destination.name !== 'local-sandbox') return refuse(op, 'journal_codes_not_approved', 409, place, undefined, { journal: 'estate' });
      const S = (await settingsOf(temple.id)).settings;
      if (S.exportOnlyWhenReconciled) {
        const [demands, receipts, journal, records] = await Promise.all([store.find('rentDemands', { institution: temple.id }, 50000), store.find('rentReceipts', { institution: temple.id }, 50000),
          store.find('estateJournal', { institution: temple.id }, 100000), store.find('estateRecords', { institution: temple.id }, 50000)]);
        const rec = reconcile(demands, receipts, journal, istDay(op.at), reconcileExtra(records, receipts));
        if (!rec.reconciled) return refuse(op, 'temple_not_reconciled', 409, place, undefined, { exceptions: rec.exceptions.length });
      }
      const key = temple.id + '|estate|' + requestKey;
      const claimed = await guarded(op, place, 'estate-export:' + requestKey, async tx => {
        const [earlier] = await tx.find('estateRecords', { institution: temple.id, dedupeKey: 'export|' + key });
        const at = tx.now().toISOString();
        if (earlier?.status === 'sent') return { done: earlier };
        if (earlier?.status === 'rejected') throw new Refusal('export_rejected_use_new_key', 409, { error: earlier.data.error ?? '' });
        if (earlier?.status === 'sending' && Date.parse(at) - Date.parse(earlier.at) < 120_000) throw new Refusal('export_in_progress', 409);
        if (earlier) {
          if (!await tx.update('estateRecords', earlier.id, { status: earlier.status, at: earlier.at }, { status: 'sending', at })) throw new Retry();
          return { record: { ...earlier, status: 'sending', at } as EstateRecord };
        }
        const entries = (await tx.find('estateJournal', { institution: temple.id })).filter(e => !e.exportId).sort((a, b) => a.postedAt.localeCompare(b.postedAt)).slice(0, 500);
        if (!entries.length) throw new Refusal('nothing_to_export', 409);
        const record: EstateRecord = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, type: 'export', dedupeKey: 'export|' + key, status: 'sending',
          data: { key, entryIds: entries.map(e => e.id), totalMinor: entries.reduce((t, e) => t + e.totalMinor, 0), destination: destination.name, journal: 'estate' },
          by: op.actor.personId, role: op.actor.assignment?.role, at, version: 1, history: [entry(op.actor.personId, at, 'export claimed')], ...synthetic(op) };
        if (await tx.insert('estateRecords', record) === 'duplicate') throw new Retry();
        for (const e of entries) if (!await tx.update('estateJournal', e.id, { exportId: null }, { exportId: record.id })) throw new Retry();
        return { record };
      });
      if ('done' in claimed && claimed.done) { await store.record(event(op, 'allowed', place, claimed.done.id, { replayed: true, entries: claimed.done.data.entryIds.length })); return { export: claimed.done, replayed: true }; }
      const record0 = (claimed as { record: EstateRecord }).record;
      const ids = new Set(record0.data.entryIds as string[]);
      const entries = (await store.find('estateJournal', { institution: temple.id }, 100000)).filter(e => ids.has(e.id)).sort((a, b) => a.postedAt.localeCompare(b.postedAt));
      const result = await destination.send({ key, institution: temple.id, mapVersion: 0, journal: 'estate', entries: entries.map(e => ({ sourceKey: e.sourceKey, businessDay: e.businessDay, lines: e.lines, refs: e.refs })) });
      return guarded(op, place, 'estate-export:' + requestKey, async tx => {
        const status = result.ok ? 'sent' : result.rejected ? 'rejected' : 'failed';
        const { error: _stale, ...kept } = record0.data;
        const set = { status, data: { ...kept, ...(result.ok ? { ref: result.ref } : { error: result.error }) }, version: record0.version + 1 };
        if (!await tx.update('estateRecords', record0.id, { status: 'sending', at: record0.at }, set)) throw new Refusal('export_changed', 409);
        if (status === 'rejected') for (const id of ids) if (!await tx.update('estateJournal', id, { exportId: record0.id }, {}, ['exportId'])) throw new Retry();
        await tx.append({ ...event(op, result.ok ? 'allowed' : 'denied', place, record0.id, { export: record0.id, entries: ids.size, totalMinor: record0.data.totalMinor, destination: destination.name, journal: 'estate',
          ...(result.ok ? { ref: result.ref } : { error: result.error }) }), ...(result.ok ? {} : { reason: status === 'rejected' ? 'export_rejected' : 'export_failed' }) });
        return { export: { ...record0, ...set } as EstateRecord, replayed: false };
      });
    },
  };
}
export type EstateRevenue = ReturnType<typeof makeEstateRevenue>;
