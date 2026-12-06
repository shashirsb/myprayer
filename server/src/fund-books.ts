// Fund books: the temple's journal and trial balance for finance users, reviewers and auditors, and the data migration that brings records
// created before the journal, the acknowledgement numbers and the valuables register (branch baseline fe3cb13) up to date.
// The migration is idempotent and safe to interrupt: each record is migrated in its own transaction; journal postings are unique per
// business event (temple + source key) and number assignments are conditional on the field being absent, so a re-run after a failure
// continues where it stopped and never posts or numbers anything twice.
import { randomUUID } from 'node:crypto';
import type { EvidenceInput } from './evidence.ts';
import { dayPattern, fundCore } from './fund-core.ts';
import type { FundAccess, FundOptions } from './fund-core.ts';
import { post, postings, reverse, trialBalance } from './fund-ledger.ts';
import type { FundStore, FundTx, ValuableEvent } from './funds-store.ts';
import { policyFor } from './fund-policy.ts';
import { policyVersion } from './roles.ts';
import { istDay } from './settlement.ts';

export function makeFundBooks(store: FundStore, access: FundAccess, options: FundOptions) {
  const core = fundCore(store, access, options);
  const { operation, event, ownTemple } = core;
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
  };
}

const sys = (action: string, institution: string, at: Date, detail: EvidenceInput['detail']): EvidenceInput =>
  ({ actor: 'system:fund-migration', actorType: 'service', action, outcome: 'allowed', institution, record: institution, correlation: randomUUID(), at, policyVersion, detail });

// Migration of fund records written before this release. `stopAfter` (tests) aborts after that many record transactions to prove a clean retry.
export async function migrateFunds(store: FundStore, options: FundOptions, run: { stopAfter?: number } = {}) {
  const clock = options.clock ?? (() => new Date());
  const counts = { journal: 0, acknowledgements: 0, valuables: 0, alreadyDone: 0 };
  let steps = 0;
  const once = async (work: (tx: FundTx) => Promise<number>) => {
    if (run.stopAfter !== undefined && steps >= run.stopAfter) throw new Error('migration_interrupted');
    steps++;
    return store.transact(work);
  };
  const posted = (r: unknown) => r && r !== 'duplicate' ? 1 : 0;
  const temples = new Set<string>();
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
