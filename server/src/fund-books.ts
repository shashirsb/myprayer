// Fund books: the temple's journal and trial balance for finance users, reviewers and auditors, and the data migration that brings records
// created before the journal, the acknowledgement numbers and the valuables register (branch baseline fe3cb13) up to date.
// The migration is idempotent and safe to interrupt: each record is migrated in its own transaction; journal postings are unique per
// business event (temple + source key) and number assignments are conditional on the field being absent, so a re-run after a failure
// continues where it stopped and never posts or numbers anything twice.
import { randomUUID } from 'node:crypto';
import type { EvidenceInput } from './evidence.ts';
import { dayPattern, fundCore, newVerifyRef } from './fund-core.ts';
import type { FundAccess, FundOptions } from './fund-core.ts';
import { post, postings, reverse, trialBalance } from './fund-ledger.ts';
import type { FundLedgerExport, FundStore, FundTx, ValuableEvent } from './funds-store.ts';
import { FundRefusal, Retry } from './fund-core.ts';
import type { AccountsDestination } from './hospitality-accounts.ts';
import { policyFor } from './fund-policy.ts';
import { policyVersion } from './roles.ts';
import { istDay } from './settlement.ts';

export function makeFundBooks(store: FundStore, access: FundAccess, options: FundOptions & { destination?: AccountsDestination }) {
  const core = fundCore(store, access, options);
  const { operation, event, ownTemple, refuse, guarded } = core;
  return {
    async ledger(session: string, query: { from?: string | null; to?: string | null }) {
      const op = await operation(session, 'funds.ledger.read');
      const { temple, place } = await ownTemple(op, ['finance.reconcile', 'adjustment.approve', 'audit.read'], true);
      const today = istDay(op.at);
      const from = query.from && dayPattern.test(query.from) ? query.from : today.slice(0, 8) + '01';
      const to = query.to && dayPattern.test(query.to) && query.to >= from ? query.to : today;
      const all = await store.find('journal', { institution: temple.id }, 20000);
      const period = all.filter(e => e.businessDay >= from && e.businessDay <= to).sort((a, b) => a.postedAt.localeCompare(b.postedAt));
      const report = { temple, from, to, entries: period, period: trialBalance(period), cumulative: trialBalance(all.filter(e => e.businessDay <= to)), policy: core.policy(temple.id) };
      await store.record(event(op, 'allowed', place, temple.id, { from, to, entries: period.length, balanced: report.period.balanced && report.cumulative.balanced }));
      return report;
    },
    // SH-02 (pre-GCP batch 2): export of unexported fund journal entries in one idempotent batch (request key) to the accounts destination. The
    // fund ledger carries pilot codes (FC-1 / FX-1 pending), so only the local sandbox may receive it. A temporary failure is retried under the
    // same key; a content rejection is recorded as rejected and its key is not reused (entries stay unexported for a corrected export).
    async exportLedger(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.ledger.export');
      const { temple, place } = await ownTemple(op, ['finance.reconcile']);
      const requestKey = typeof body.requestKey === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(body.requestKey) ? body.requestKey : null;
      if (!requestKey) return refuse(op, 'request_key_required', 400, place);
      const destination = options.destination;
      if (!destination) return refuse(op, 'accounts_destination_not_configured', 409, place);
      if (destination.name !== 'local-sandbox') return refuse(op, 'fund_codes_not_approved', 409, place);
      const key = temple.id + '|funds|' + requestKey;
      // Entries are claimed for the batch (conditional on being unclaimed) before it is sent, so two concurrent exports never send one entry
      // twice; a send left unfinished for two minutes may be resent under the same key (the destination is idempotent by key).
      const claimed = await guarded(op, place, 'ledger-export:' + requestKey, async tx => {
        const [earlier] = await tx.find('ledgerExports', { institution: temple.id, key });
        const at = op.at.toISOString();
        if (earlier && earlier.status === 'sent') return { earlier: earlier as FundLedgerExport, replay: true as const };
        if (earlier?.status === 'rejected') throw new FundRefusal('export_rejected_use_new_key', 409, { error: earlier.error ?? '' });
        if (earlier?.status === 'sending' && op.at.getTime() - Date.parse(earlier.at) < 120_000) throw new FundRefusal('export_in_progress', 409);
        if (earlier) {
          if (!await tx.update('ledgerExports', earlier.id, { status: earlier.status, at: earlier.at }, { status: 'sending', at })) throw new Retry();
          return { record: { ...earlier, status: 'sending' as const, at } };
        }
        const entries = (await tx.find('journal', { institution: temple.id })).filter(e => !e.exportId).sort((a, b) => a.postedAt.localeCompare(b.postedAt)).slice(0, 500);
        if (!entries.length) throw new FundRefusal('nothing_to_export', 409);
        const record: FundLedgerExport = { id: randomUUID(), institution: temple.id, key, entryIds: entries.map(e => e.id), totalMinor: entries.reduce((t, e) => t + e.totalMinor, 0),
          destination: destination.name, policyVersion: String(core.policy(temple.id)?.version ?? 'invalid'), status: 'sending', by: op.actor.personId, at, ...(op.actor.synthetic ? { synthetic: true } : {}) };
        if (await tx.insert('ledgerExports', record) === 'duplicate') throw new Retry();
        for (const e of entries) if (!await tx.update('journal', e.id, { exportId: null }, { exportId: record.id })) throw new Retry();
        return { record };
      });
      if ('replay' in claimed && claimed.earlier) { const done = claimed.earlier; await store.record(event(op, 'allowed', place, done.id, { replayed: true, entries: done.entryIds.length })); return { export: done, replayed: true }; }
      if (!('record' in claimed) || !claimed.record) throw new Error('export_claim_missing');
      const record0 = claimed.record;
      const entries = (await store.find('journal', { institution: temple.id }, 50000)).filter(e => record0.entryIds.includes(e.id)).sort((a, b) => a.postedAt.localeCompare(b.postedAt));
      const result = await destination.send({ key, institution: temple.id, mapVersion: 0, journal: 'funds',
        entries: entries.map(e => ({ sourceKey: e.sourceKey, businessDay: e.businessDay, lines: e.lines, refs: { ...e.refs, ...(e.reversalOf ? { reversalOf: e.reversalOf } : {}) } })) });
      return guarded(op, place, 'ledger-export:' + requestKey, async tx => {
        const status = result.ok ? 'sent' as const : 'rejected' in result && result.rejected ? 'rejected' as const : 'failed' as const;
        const set = { status, ...(result.ok ? { destinationRef: result.ref } : { error: result.error }) };
        if (!await tx.update('ledgerExports', record0.id, { status: 'sending', at: record0.at }, set, result.ok ? ['error'] : [])) throw new FundRefusal('export_changed', 409);
        // A rejected batch releases its entries for a corrected export under a new key.
        if (status === 'rejected') for (const id of record0.entryIds) if (!await tx.update('journal', id, { exportId: record0.id }, {}, ['exportId'])) throw new Retry();
        const record = { ...record0, ...set };
        await tx.append({ ...event(op, result.ok ? 'allowed' : 'denied', place, record.id, { entries: record.entryIds.length, totalMinor: record.totalMinor, destination: destination.name, status,
          ...(result.ok ? {} : { error: result.error }) }), ...(result.ok ? {} : { reason: status === 'rejected' ? 'export_rejected' : 'export_failed' }) });
        return { export: record, replayed: false };
      });
    },
  };
}

const sys = (action: string, institution: string, at: Date, detail: EvidenceInput['detail']): EvidenceInput =>
  ({ actor: 'system:fund-migration', actorType: 'service', action, outcome: 'allowed', institution, record: institution, correlation: randomUUID(), at, policyVersion, detail });

// Migration of fund records written before this release. `stopAfter` (tests) aborts after that many record transactions to prove a clean retry.
export async function migrateFunds(store: FundStore, options: FundOptions, run: { stopAfter?: number } = {}) {
  const clock = options.clock ?? (() => new Date());
  const counts = { journal: 0, acknowledgements: 0, valuables: 0, alreadyDone: 0, verifyRefs: 0 };
  let steps = 0;
  const once = async (work: (tx: FundTx) => Promise<number>) => {
    if (run.stopAfter !== undefined && steps >= run.stopAfter) throw new Error('migration_interrupted');
    steps++;
    return store.transact(work);
  };
  const posted = (r: unknown) => r && r !== 'duplicate' ? 1 : 0;
  const temples = new Set<string>();
  // Receipts written before public verification existed get their reference (Red Team Phase 4).
  for (const r of await store.find('donations', { verifyRef: null }, 100000)) {
    counts.verifyRefs += await once(async tx => (await tx.update('donations', r.id, { verifyRef: null }, { verifyRef: newVerifyRef() })) ? 1 : 0);
  }
  // Donation receipts (issue, and the reversal of a voided one).
  for (const r of await store.find('donations', {}, 100000)) {
    const p = policyFor(r.institution, options.policies);
    if (!p) continue;
    temples.add(r.institution);
    const base = { institution: r.institution, jurisdiction: r.jurisdiction, postedAt: r.issuedAt, postedBy: r.cashier, businessDay: r.businessDay, synthetic: r.synthetic, migrated: true as const };
    const n = await once(async tx => posted(await post(tx, postings.donationIssue(p, r, base)))
      + (r.status === 'voided' ? posted(await reverse(tx, r.institution, `donation:${r.id}:issue`, { ...base, sourceKey: `donation:${r.id}:void`, kind: 'donation.void', refs: { receipt: r.id }, memo: `Receipt ${r.number} voided (reversal)` }, p)) : 0));
    if (n) counts.journal += n; else counts.alreadyDone++;
  }
  // Donation remittances (record, and an accepted variance or a rejection).
  for (const rem of await store.find('remittances', { source: null }, 100000)) {
    const p = policyFor(rem.institution, options.policies);
    if (!p) continue;
    const base = { institution: rem.institution, jurisdiction: rem.jurisdiction, postedAt: rem.createdAt, postedBy: rem.createdBy, businessDay: rem.depositedOn, synthetic: rem.synthetic, migrated: true as const };
    const n = await once(async tx => {
      const receipts = (await Promise.all(rem.receiptIds.map(id => tx.get('donations', id)))).filter(x => !!x).map(x => x!);
      let k = posted(await post(tx, postings.remittanceRecord(p, rem, receipts, base)));
      const at = rem.review?.at ?? rem.createdAt;
      if (rem.status === 'variance_accepted') k += posted(await post(tx, postings.varianceAccept(p, `remittance:${rem.id}:accept`, rem.varianceMinor, { remittance: rem.id }, `Variance accepted on ${rem.reference}`, { ...base, postedAt: at })));
      if (rem.status === 'rejected') k += posted(await reverse(tx, rem.institution, `remittance:${rem.id}:record`, { ...base, postedAt: at, sourceKey: `remittance:${rem.id}:reject`, kind: 'donation.remittance.reversal', refs: { remittance: rem.id }, memo: `Remittance ${rem.reference} rejected (reversal)` }, p));
      return k;
    });
    if (n) counts.journal += n; else counts.alreadyDone++;
  }
  // Hundi openings: finalization posting and acknowledgement number; deposit, accepted variance or rejected deposit entry.
  for (const o of await store.find('openings', { status: ['finalized', 'remitted'] }, 100000)) {
    const p = policyFor(o.institution, options.policies);
    if (!p) continue;
    temples.add(o.institution);
    const base = { institution: o.institution, jurisdiction: o.jurisdiction, postedAt: o.finalizedAt ?? o.openedAt, postedBy: o.finalizedBy ?? o.preparedBy, businessDay: istDay(new Date(o.finalizedAt ?? o.openedAt)), synthetic: o.synthetic, migrated: true as const };
    const n = await once(async tx => {
      let k = posted(await post(tx, postings.hundiFinalize(p, o, base)));
      for (const rem of await tx.find('remittances', { openingId: o.id })) {
        const b = { ...base, postedAt: rem.createdAt, businessDay: rem.depositedOn };
        k += posted(await post(tx, postings.hundiRemit(p, o, rem, rem.receiptsTotalMinor, b)));
        if (rem.status === 'rejected') k += posted(await reverse(tx, o.institution, `hundi:${o.id}:remit:${rem.id}`, { ...b, sourceKey: `hundi:${o.id}:remit-reject:${rem.id}`, kind: 'hundi.remittance.reversal', refs: { opening: o.id, remittance: rem.id }, memo: `Hundi deposit entry rejected for ${o.number} (reversal)` }, p));
      }
      // Approved count adjustments (a remittance already recorded at that time moves the difference to variance suspense, as live).
      const rems = await tx.find('remittances', { openingId: o.id });
      for (const a of o.adjustments ?? []) {
        const remitted = rems.some(r => r.createdAt <= a.at && !(r.status === 'rejected' && r.review && r.review.at <= a.at));
        k += posted(await post(tx, postings.hundiAdjust(p, o, a.deltaMinor, a.correctionId, remitted, { ...base, postedAt: a.at, postedBy: a.approvedBy, businessDay: istDay(new Date(a.at)) })));
      }
      for (const e of o.exceptions.filter(x => x.kind === 'remittance_variance' && x.status === 'accepted')) {
        k += posted(await post(tx, postings.varianceAccept(p, `hundi:${o.id}:variance:${e.id}`, e.amountMinor ?? 0, { opening: o.id }, `Hundi deposit variance accepted on ${o.number}`, { ...base, postedAt: e.decidedAt ?? base.postedAt })));
      }
      if (!o.acknowledgementNumber) {
        const at = new Date(o.finalizedAt ?? o.openedAt), year = istDay(at).slice(0, 4);
        const code = (await options.registry.temple(o.institution))?.registryCode ?? o.institution;
        const ack = `${code}/HCA-${year}/${String(await tx.nextNumber(o.institution, 'HCA-' + year)).padStart(6, '0')}`;
        if (await tx.update('openings', o.id, { acknowledgementNumber: null }, { acknowledgementNumber: ack })) { counts.acknowledgements++; k++; }
      }
      return k;
    });
    if (n) counts.journal += n; else counts.alreadyDone++;
  }
  counts.journal -= counts.acknowledgements;
  // Valuables recorded before the register: register number and a history reconstructed from the recorded fields.
  for (const v of await store.find('valuables', { registerNumber: null }, 100000)) {
    const n = await once(async tx => {
      const at = new Date(v.recordedAt), year = istDay(at).slice(0, 4);
      const code = (await options.registry.temple(v.institution))?.registryCode ?? v.institution;
      const number = `${code}/VAL-${year}/${String(await tx.nextNumber(v.institution, 'VAL-' + year)).padStart(6, '0')}`;
      const history: ValuableEvent[] = [{ at: v.recordedAt, by: v.recordedBy, action: 'recorded' as const, detail: { openingNumber: v.openingNumber, migrated: true } },
        ...(v.custodian ? [{ at: v.custodyAt ?? v.recordedAt, by: v.custodian, action: 'received' as const, detail: { custodyRef: v.custodyRef ?? '', migrated: true } }] : [])];
      return await tx.update('valuables', v.id, { registerNumber: null }, { registerNumber: number, history, version: 1, ...(v.custodian ? { location: 'Not recorded before the register' } : {}) }) ? 1 : 0;
    });
    if (n) counts.valuables++; else counts.alreadyDone++;
  }
  const at = clock();
  for (const t of temples) await store.record(sys('funds.migration.run', t, at, { ...counts, steps }));
  return { ...counts, steps };
}
