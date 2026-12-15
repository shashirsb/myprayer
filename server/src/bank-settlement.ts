// Shared bank-statement reconciliation across modules (SH-01, pre-GCP batch 11). One temple bank account receives money from every module:
// counter deposits and provider settlements (accommodation and prasada), amenity fees and refunds, rent, deposits and charges (estate),
// mantapa advances, sponsorships and scholarship payouts (institutional), supplier and contractor payments (procurement, maintenance), and
// heritage claims. Each of those already posts a balanced journal entry with a bank line in its own journal (SH-02). This module reads those
// bank lines as the book side and matches them to a synthetic bank statement:
//
//   import (accountant) ──► each line: duplicate? (bank txn id, else date+direction+amount+reference, once per temple)
//                          ──► reference on a movement and amount within tolerance → matched (claimed: a movement matches one line only)
//                          ──► reference on a movement, amount differs → amount_mismatch (nothing claimed)
//                          ──► one movement with the same amount within the date window → suggested (claimed; counts once a person confirms)
//                          ──► otherwise unmatched
//   rematch (late events: a settlement or payout recorded after the statement arrived) ──► open lines are tried again
//   review (another person, BK-2) ──► confirm / reject a suggestion; match by hand or exclude an unmatched, differing or duplicate line, with a reason
//   overview ──► by journal: book in/out, matched, unmatched; movements missing in the bank after BK-2 days; reversed pairs left out.
//
// Rules BK-1 … BK-3 (src/bank-settlement-policy.ts) are proposed values on the pilot-rule path. Every allowed and refused action writes an
// evidence event (identifiers, amounts, statuses; never narrations). No bank, aggregator or accounts system is contacted: statements are
// synthetic files typed or pasted by the accountant. The departmental chart of accounts (FX-1) and a live statement feed are out of scope.
import { forLine } from './approval-line.ts';
import { createHash, randomUUID } from 'node:crypto';
import { bankFamily } from './bank-settlement-policy.ts';
import type { BankSettings } from './bank-settlement-policy.ts';
import { redactText } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { toPaise } from './fund-policy.ts';
import { Refusal, Retry, addDays, daysBetween, hospitalityCore, keyPattern, refPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import { hospitalityPolicy } from './hospitality-policy.ts';
import type { BankLine, BankMovementRef, BankStatement, HospitalityJournalEntry, HospitalityStore, HospitalityTx, Kind } from './hospitality-store.ts';
import { istDay } from './settlement.ts';

const RECONCILE = 'finance.reconcile', APPROVE = 'adjustment.approve', READ = ['finance.reconcile', 'adjustment.approve', 'audit.read'];
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
const keyOf = (v: unknown) => typeof v === 'string' && keyPattern.test(v) ? v : null;
const txnPattern = /^[A-Za-z0-9][A-Za-z0-9/._-]{2,40}$/;
// Every module journal (demo codes): "1110-DEMO" is bank in clearing for amenities, estate, institutional, procurement and heritage.
const sharedBankCode = '1110-DEMO';
const open = (s: BankLine['status']) => s === 'unmatched' || s === 'amount_mismatch';
// An update that would take a claim another line committed meanwhile fails on the unique index: the transaction is retried and then sees it.
const updateLine = (tx: HospitalityTx, id: string, expect: Partial<BankLine>, set: Partial<BankLine>, unset: string[] = []) =>
  tx.update('bankLines', id, expect, set, unset).catch((e: { code?: number }) => { if (e?.code === 11000) throw new Retry(); throw e; });
export type BankMovement = BankMovementRef & { direction: 'credit' | 'debit'; refs: string[]; reversed: boolean };

export function makeBankSettlement(store: HospitalityStore, access: FundAccess, options: HospitalityOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, readAs, synthetic } = core;
  const production = !!options.production;
  const settingsOf = async (institution: string) => {
    const t = await options.registry.temple(institution);
    return forLine(await bankFamily.forDistrict(store as never, t?.stateScope ?? '', t?.jurisdiction ?? '', production), t);
  };
  async function gate(op: Operation, place: Place, record?: string) {
    const s = await settingsOf(place.id);
    if (production && !s.productionReady) return refuse(op, 'bank_rules_pending', 409, place, record, { missing: s.missing.join(',') });
    return s.settings as BankSettings;
  }
  const numberFor = async (tx: HospitalityTx, institution: string) => {
    const t = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'BANK-BST');
    return { seq, number: `${t?.registryCode ?? institution}/BST/${String(seq).padStart(6, '0')}` };
  };

  // ---- Book side: every posted bank line of the temple in the journals BK-3 lists. A reversal and the entry it reverses cancel out. ----
  async function movements(reader: Pick<HospitalityTx, 'find'>, institution: string, journals: string[]): Promise<BankMovement[]> {
    const codes = new Set([sharedBankCode, hospitalityPolicy.accounts.accounts.bank, ...(await reader.find('accountMaps', { institution })).map(m => (m.accounts as Record<string, string>).bank).filter(Boolean)]);
    const out: BankMovement[] = [];
    for (const journal of journals) {
      const entries = await reader.find(journal as Kind, { institution }) as unknown as HospitalityJournalEntry[];
      const reversedKeys = new Set(entries.filter(x => x.kind === 'reversal').map(x => x.sourceKey.replace(/^reversal\|/, '')));
      for (const x of entries) {
        const net = x.lines.filter(l => codes.has(l.account)).reduce((n, l) => n + l.debitMinor - l.creditMinor, 0);
        if (!net) continue;
        const reversed = x.kind === 'reversal' || reversedKeys.has(x.sourceKey);
        out.push({ journal, entryId: x.id, sourceKey: x.sourceKey, kind: x.kind, memo: x.memo, businessDay: x.businessDay, amountMinor: Math.abs(net), module: x.module,
          direction: net > 0 ? 'credit' : 'debit', refs: Object.values(x.refs ?? {}).filter(v => typeof v === 'string').map(v => v.toUpperCase()), reversed });
      }
    }
    return out.sort((a, b) => a.businessDay.localeCompare(b.businessDay) || a.entryId.localeCompare(b.entryId));
  }
  const claimOf = (institution: string, m: Pick<BankMovement, 'journal' | 'entryId'>) => institution + '|' + m.journal + '|' + m.entryId;
  const refOf = (m: BankMovement): BankMovementRef => ({ journal: m.journal, entryId: m.entryId, sourceKey: m.sourceKey, kind: m.kind, memo: m.memo, businessDay: m.businessDay, amountMinor: m.amountMinor, module: m.module });
  const mentions = (m: BankMovement, reference: string) => { const r = reference.toUpperCase(); return m.refs.includes(r) || m.memo.toUpperCase().split(/[\s,;:]+/).includes(r); };
  // BK-1 for one line against the unclaimed movements.
  function decide(l: Pick<BankLine, 'date' | 'direction' | 'amountMinor' | 'reference'>, free: BankMovement[], s: BankSettings) {
    const same = free.filter(m => m.direction === l.direction && !m.reversed);
    const byRef = same.filter(m => mentions(m, l.reference));
    const exact = byRef.find(m => Math.abs(m.amountMinor - l.amountMinor) <= s.matchToleranceMinor);
    if (exact) return { status: 'matched' as const, m: exact, how: 'reference' as const };
    if (byRef.length) return { status: 'amount_mismatch' as const, m: byRef[0] };
    if (s.suggestByAmountAndDate) {
      const near = same.filter(m => m.amountMinor === l.amountMinor && Math.abs(daysBetween(m.businessDay, l.date)) <= s.dateWindowDays);
      if (near.length === 1) return { status: 'suggested' as const, m: near[0], how: 'amount_date' as const };
    }
    return { status: 'unmatched' as const };
  }

  // ---- Import a synthetic statement: CSV "date,CR|DR,amount,reference,bank txn id,narration" or an array of the same fields. ----
  async function importStatement(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'bank.statement.import');
    const { temple, place } = await core.ownTemple(op, [RECONCILE]);
    const s = await gate(op, place);
    const me = op.actor.personId, today = istDay(op.at);
    const requestKey = keyOf(body.requestKey);
    const statementRef = typeof body.statementRef === 'string' && refPattern.test(body.statementRef.trim()) ? body.statementRef.trim() : null;
    const raw = Array.isArray(body.lines) ? body.lines as Record<string, unknown>[] : typeof body.lines === 'string' ? body.lines.split(/\r?\n/).filter(x => x.trim() && !/^date\s*,/i.test(x.trim())).map(x => {
      const [date, direction, amount, reference, txn, ...rest] = x.split(',').map(y => y.trim()); return { date, direction, amount, reference, txn, narration: rest.join(', ') }; }) : null;
    const lines = raw?.slice(0, 1001).map((o, i) => {
      const dir = typeof o.direction === 'string' ? o.direction.toUpperCase() : '';
      return { n: i + 1, date: validDay(o.date) ? o.date as string : null, direction: dir === 'CR' || dir === 'CREDIT' ? 'credit' as const : dir === 'DR' || dir === 'DEBIT' ? 'debit' as const : null,
        amountMinor: toPaise(o.amount), reference: typeof o.reference === 'string' && refPattern.test(o.reference.trim()) ? o.reference.trim() : null,
        bankTxnId: o.txn === undefined || o.txn === '' ? undefined : typeof o.txn === 'string' && txnPattern.test(o.txn) ? o.txn : null, narration: typeof o.narration === 'string' ? o.narration.slice(0, 80) : '' };
    });
    const bad = lines?.find(l => !l.date || l.date > today || !l.direction || l.amountMinor === null || l.amountMinor <= 0 || !l.reference || l.bankTxnId === null);
    const invalid = !requestKey ? 'request_key_required' : !statementRef ? 'statement_reference_required' : !lines || !lines.length || lines.length > 1000 ? 'invalid_lines' : bad ? 'invalid_line' : null;
    if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid, ...(bad ? { line: bad.n } : {}) });
    const print = fingerprint({ statementRef, lines });
    const days = lines!.map(l => l.date!).sort();
    const at = op.at.toISOString();
    return guarded(op, place, temple.id, async tx => {
      const [earlier] = await tx.find('bankStatements', { institution: temple.id, requestKey });
      if (earlier) {
        if (earlier.fingerprint !== print || earlier.by !== me) throw new Refusal('request_key_reused', 409, { number: earlier.number });
        await tx.append(event(op, 'allowed', place, earlier.id, { statement: earlier.id, replayed: true }));
        return { statement: earlier, lines: await tx.find('bankLines', { statementId: earlier.id }), replayed: true };
      }
      if ((await tx.find('bankStatements', { institution: temple.id, statementRef })).length) throw new Refusal('statement_already_imported', 409, { statementRef: redactText(statementRef!) });
      const { seq, number } = await numberFor(tx, temple.id);
      const st: BankStatement = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, statementRef: statementRef!,
        from: days[0], to: days.at(-1)!, lines: lines!.length, creditsMinor: lines!.filter(l => l.direction === 'credit').reduce((n, l) => n + l.amountMinor!, 0),
        debitsMinor: lines!.filter(l => l.direction === 'debit').reduce((n, l) => n + l.amountMinor!, 0), by: me, role: op.actor.assignment?.role, at, version: 1, history: [entry(me, at, 'imported')], ...synthetic(op) };
      if (await tx.insert('bankStatements', st) === 'duplicate') throw new Retry();
      const claimed = new Set((await tx.find('bankLines', { institution: temple.id })).map(x => x.claim).filter(Boolean) as string[]);
      const free = (await movements(tx, temple.id, s.journals)).filter(m => !claimed.has(claimOf(temple.id, m)));
      const counts: Record<string, number> = {};
      const made: BankLine[] = [];
      for (const l of lines!) {
        const txnKey = l.bankTxnId ? 'txn:' + l.bankTxnId.toUpperCase() : 'fp:' + fingerprint({ d: l.date, dir: l.direction, a: l.amountMinor, r: l.reference!.toUpperCase() });
        const seen = (await tx.find('bankLines', { institution: temple.id, txnKey }))[0] ?? made.find(x => x.txnKey === txnKey);
        const base = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, statementId: st.id, statementNumber: number, n: l.n, date: l.date!, direction: l.direction!,
          amountMinor: l.amountMinor!, reference: l.reference!, ...(l.bankTxnId ? { bankTxnId: l.bankTxnId } : {}), narration: l.narration, importedBy: me, version: 1, ...synthetic(op) };
        let line: BankLine;
        if (seen) line = { ...base, status: 'duplicate', duplicateOf: seen.id, history: [entry(me, at, 'duplicate', { of: seen.statementNumber + '#' + seen.n })] };
        else {
          const d = decide(base, free, s);
          line = { ...base, txnKey, status: d.status, history: [entry(me, at, d.status)],
            ...(d.status === 'matched' || d.status === 'suggested' ? { claim: claimOf(temple.id, d.m), match: { ...refOf(d.m), how: d.how, by: 'system', at } } : {}),
            ...(d.status === 'amount_mismatch' ? { candidate: refOf(d.m) } : {}) };
          if (d.status === 'matched' || d.status === 'suggested') free.splice(free.indexOf(d.m), 1);
        }
        // A concurrent statement may have taken the same transaction or movement: retry the whole import (it then sees them).
        if (await tx.insert('bankLines', line) === 'duplicate') throw new Retry();
        made.push(line);
        counts[line.status] = (counts[line.status] ?? 0) + 1;
      }
      await tx.append(event(op, 'allowed', place, st.id, { statement: st.id, statementNumber: number, lines: made.length, creditsMinor: st.creditsMinor, debitsMinor: st.debitsMinor, ...counts }));
      return { statement: st, lines: made, replayed: false };
    });
  }

  // ---- Late events: try the open lines of the temple again against movements posted since. ----
  async function rematch(session: string) {
    const op = await operation(session, 'bank.statement.rematch');
    const { temple, place } = await core.ownTemple(op, [RECONCILE]);
    const s = await gate(op, place);
    return guarded(op, place, temple.id, async tx => {
      const all = await tx.find('bankLines', { institution: temple.id });
      const claimed = new Set(all.map(x => x.claim).filter(Boolean) as string[]);
      const free = (await movements(tx, temple.id, s.journals)).filter(m => !claimed.has(claimOf(temple.id, m)));
      const at = tx.now().toISOString(), me = op.actor.personId;
      const changed: Record<string, number> = {};
      for (const l of all.filter(x => open(x.status)).sort((a, b) => a.date.localeCompare(b.date) || a.n - b.n)) {
        const d = decide(l, free, s);
        if (d.status === l.status && (d.status !== 'amount_mismatch' || d.m.entryId === l.candidate?.entryId)) continue;
        const set: Partial<BankLine> = { status: d.status, version: l.version + 1, history: [...l.history, entry(me, at, 'rematched', { to: d.status })],
          ...(d.status === 'matched' || d.status === 'suggested' ? { claim: claimOf(temple.id, d.m), match: { ...refOf(d.m), how: d.how, by: 'system', at } } : {}),
          ...(d.status === 'amount_mismatch' ? { candidate: refOf(d.m) } : {}) };
        if (!await updateLine(tx, l.id, { version: l.version }, set, d.status === 'amount_mismatch' ? [] : ['candidate'])) throw new Retry();
        if (d.status === 'matched' || d.status === 'suggested') free.splice(free.indexOf(d.m), 1);
        changed[d.status] = (changed[d.status] ?? 0) + 1;
      }
      await tx.append(event(op, 'allowed', place, temple.id, { rematched: Object.values(changed).reduce((n, x) => n + x, 0), ...changed }));
      return { changed };
    });
  }

  // ---- Review by another person (BK-2): confirm or reject a suggestion; match by hand or exclude an open or duplicate line. ----
  async function review(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'bank.line.review');
    const doc = typeof body.line === 'string' && uuidPattern.test(body.line) ? await store.get('bankLines', body.line) : null;
    const place: Place | null = doc ? { id: doc.institution, jurisdiction: doc.jurisdiction ?? '' } : null;
    await require(op, [RECONCILE, APPROVE], place, typeof body.line === 'string' ? body.line.slice(0, 64) : undefined, doc ? readAs(op) : undefined);
    const l = doc!, me = op.actor.personId;
    const s = await gate(op, place!, l.id);
    if (s.reviewerIndependent && l.importedBy === me) return refuse(op, 'self_review_refused', 403, place!, l.id, { statement: l.statementId });
    const action = ['confirm', 'reject', 'match', 'exclude'].includes(body.action as string) ? body.action as 'confirm' | 'reject' | 'match' | 'exclude' : null;
    const reason = text(body.reason, 5, 250);
    const target = typeof body.target === 'string' ? body.target.slice(0, 120) : '';
    const invalid = !action ? 'invalid_action' : !reason ? 'reason_required' : action === 'match' && !target ? 'match_target_required' : null;
    if (invalid) return refuse(op, invalid, 400, place!, l.id, { field: invalid });
    const allowed = action === 'confirm' || action === 'reject' ? l.status === 'suggested' : open(l.status) || l.status === 'duplicate';
    if (!allowed) return refuse(op, 'invalid_line_state', 409, place!, l.id, { status: l.status, action: action! });
    return guarded(op, place!, l.id, async tx => {
      const fresh = (await tx.get('bankLines', l.id))!;
      if (fresh.version !== l.version) throw new Refusal('line_changed', 409, { status: fresh.status });
      const at = tx.now().toISOString();
      const rev = { by: me, at, action: action!, reason: reason! };
      let set: Partial<BankLine>, unset: string[] = [];
      if (action === 'confirm') set = { status: 'matched', match: { ...fresh.match!, by: me, at } };
      else if (action === 'reject') { set = { status: 'unmatched' }; unset = ['claim', 'match']; }
      else if (action === 'exclude') { set = { status: 'excluded' }; unset = ['claim', 'candidate']; }
      else {
        const [journal, entryId] = target.split(':');
        const m = (await movements(tx, fresh.institution, s.journals)).find(x => x.journal === journal && x.entryId === entryId && x.direction === fresh.direction && !x.reversed);
        if (!m) throw new Refusal('match_target_not_found', 409, { line: fresh.n });
        const claim = claimOf(fresh.institution, m);
        if ((await tx.find('bankLines', { claim })).length) throw new Refusal('movement_already_matched', 409, { line: fresh.n });
        set = { status: 'matched', claim, match: { ...refOf(m), how: 'manual', by: me, at } };
        unset = ['candidate'];
      }
      set = { ...set, review: rev, version: fresh.version + 1, history: [...fresh.history, entry(me, at, action!)] };
      if (!await updateLine(tx, fresh.id, { version: fresh.version }, set, unset)) throw new Retry();
      const after = { ...fresh, ...set } as BankLine;
      await tx.append(event(op, 'allowed', place!, fresh.id, { statement: fresh.statementId, line: fresh.n, action: action!, from: fresh.status, to: after.status, importedBy: fresh.importedBy,
        amountMinor: fresh.amountMinor, ...(after.match ? { journal: after.match.journal, entry: after.match.entryId, differenceMinor: fresh.amountMinor - after.match.amountMinor } : {}), reason: redactText(reason!, 250) }));
      return { line: after };
    });
  }

  // ---- Overview: statements, lines, movements by journal, missing in the bank. ----
  async function overview(session: string, query: { statement?: string | null } = {}) {
    const op = await operation(session, 'bank.read');
    const { temple, place } = await core.ownTemple(op, READ, true);
    const eff = await settingsOf(temple.id);
    const s = eff.settings as BankSettings;
    const statements = (await store.find('bankStatements', { institution: temple.id }, 500)).sort((a, b) => b.seq - a.seq);
    const lines = await store.find('bankLines', { institution: temple.id }, 20000);
    const claimed = new Map(lines.filter(l => l.claim).map(l => [l.claim!, l]));
    const all = await movements(store, temple.id, s.journals);
    const latest = statements.reduce((d, x) => x.to > d ? x.to : d, '');
    const missing = latest ? all.filter(m => !m.reversed && !claimed.has(claimOf(temple.id, m)) && m.businessDay <= addDays(latest, -s.missingAfterDays)) : [];
    const byJournal = s.journals.map(j => {
      const ms = all.filter(m => m.journal === j && !m.reversed);
      const matched = ms.filter(m => claimed.get(claimOf(temple.id, m))?.status === 'matched');
      return { journal: j, inMinor: ms.filter(m => m.direction === 'credit').reduce((n, m) => n + m.amountMinor, 0), outMinor: ms.filter(m => m.direction === 'debit').reduce((n, m) => n + m.amountMinor, 0),
        movements: ms.length, matched: matched.length, matchedMinor: matched.reduce((n, m) => n + (m.direction === 'credit' ? m.amountMinor : -m.amountMinor), 0) };
    });
    const counts = lines.reduce((m, l) => ({ ...m, [l.status]: (m[l.status] ?? 0) + 1 }), {} as Record<string, number>);
    const shown = query.statement && uuidPattern.test(query.statement) ? statements.find(x => x.id === query.statement) ?? null : statements[0] ?? null;
    const view = {
      temple: { id: temple.id, name: temple.name, registryCode: temple.registryCode }, today: istDay(op.at), me: op.actor.personId,
      settings: s, sources: eff.sources, missing: eff.missing, productionReady: eff.productionReady,
      statements, statement: shown, lines: shown ? lines.filter(l => l.statementId === shown.id).sort((a, b) => a.n - b.n) : [], counts, byJournal,
      unmatchedMovements: all.filter(m => !m.reversed && !claimed.has(claimOf(temple.id, m))).map(m => ({ ...refOf(m), direction: m.direction, key: m.journal + ':' + m.entryId })),
      missingInBank: missing.map(m => ({ ...refOf(m), direction: m.direction })), reversedPairs: all.filter(m => m.reversed).length,
      can: { import: can(op, RECONCILE, place), review: can(op, RECONCILE, place) || can(op, APPROVE, place, readAs(op)) },
    };
    await store.record(event(op, 'allowed', place, temple.id, { statements: statements.length, lines: lines.length, missingInBank: missing.length }));
    return view;
  }
  return { importStatement, rematch, review, overview, movements };
}
export type BankSettlement = ReturnType<typeof makeBankSettlement>;
