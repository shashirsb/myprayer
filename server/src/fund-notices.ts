// Fund variance notices (M05-02, FX-2; pre-GCP batch 10). Fund alerts (src/fund-alerts.ts) live in the fund store; this sweep turns their changes
// into notices in the shared notification outbox of the hospitality store, so they reach people through the same inbox, delivery adapter, retries,
// backoff and delivery receipts as every other module (SMS only through the local simulator; no live channel is configured anywhere).
//
//   alert raised     → the temple's adjustment approvers and accountants (FX-2 templePermissions)
//   alert escalated  → the same people, and Ministry finance oversight whose state and district cover the temple (FX-2 ministryPermission)
//   alert resolved   → the temple people (closing the loop)
//
// Idempotent and safe to run concurrently: each notice has a unique dedupe key of alert, change, recipient and channel. Changes older than the
// policy's look-back are not notified (a first run never floods inboxes with history). Notices carry the alert's reference, kind, level and
// amount only, never donor details. Every sweep that queues notices appends one evidence event per alert change (`funds.notice.queue`).
import { randomUUID } from 'node:crypto';
import type { EvidenceInput } from './evidence.ts';
import type { FundAccess } from './fund-core.ts';
import { policyFor } from './fund-policy.ts';
import type { FundAlert, FundStore } from './funds-store.ts';
import { hospitalityCore, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityStore } from './hospitality-store.ts';
import { assignmentWorkspace, grantedPermissions, policyVersion } from './roles.ts';
import type { RitualDelivery } from './rituals.ts';
import { logRow, ministryHolders, queueStaffNotice, templeHolders } from './staff-notices.ts';
import type { Workforce } from './staff-notices.ts';

export type FundNoticeOptions = HospitalityOptions & { funds: FundStore; delivery?: RitualDelivery; workforce?: Workforce };
const systemActor = 'system:fund-notices';
export const alertKindLabels: Record<FundAlert['source']['kind'], string> = {
  remittance_variance: 'Remittance variance', hundi_remittance_variance: 'Hundi deposit variance', seal_discrepancy: 'Hundi seal discrepancy',
  witness_dispute: 'Hundi witness dispute', valuable_missing: 'Valuable not found at verification', receipt_sequence_gap: 'Receipt number missing from the series', deposit_overdue: 'Donations not banked in time', hundi_deposit_overdue: 'Hundi count not banked in time', receipt_out_of_sequence: 'Receipt number out of order', hundi_opening_overdue: 'Hundi opening overdue',
};
const rupees = (minor: number) => '₹' + (Math.abs(minor) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// The temple-side readers of fund notices (the people who can be recipients, plus operations heads who see the delivery log).
const readers = ['adjustment.approve', 'finance.reconcile', 'asset.custody.record', 'hundi.count.record', 'temple.operations.read'];
const logReaders = ['adjustment.approve', 'finance.reconcile'];

export function makeFundNotices(store: HospitalityStore, access: FundAccess, options: FundNoticeOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, can, readAs, placeOf } = core;
  const systemEvent = (a: FundAlert, change: string, at: Date, detail: EvidenceInput['detail']): EvidenceInput => ({ actor: systemActor, actorType: 'service', action: 'funds.notice.queue', outcome: 'allowed',
    institution: a.institution, jurisdiction: a.jurisdiction, record: a.id, correlation: randomUUID(), at, policyVersion, detail: { change, sourceKind: a.source.kind, ref: a.source.ref, level: a.level, ...detail } } as EvidenceInput);

  // The changes of one alert that should have been notified by now, with when each happened.
  const changesOf = (a: FundAlert) => [
    { change: 'raise' as const, at: a.raisedAt },
    ...(a.escalatedAt ? [{ change: 'escalate' as const, at: a.escalatedAt }] : []),
    ...(a.status === 'resolved' && a.resolvedAt ? [{ change: 'resolve' as const, at: a.resolvedAt }] : []),
  ];
  const content = (a: FundAlert, change: 'raise' | 'escalate' | 'resolve', templeName: string) => {
    const kind = alertKindLabels[a.source.kind] ?? 'Fund exception', amount = a.amountMinor !== undefined ? ` of ${a.amountMinor < 0 ? 'minus ' : ''}${rupees(a.amountMinor)}` : '';
    if (change === 'raise') return { title: `Fund alert: ${kind} ${a.source.ref}`, body: `${kind}${amount} at ${templeName} (${a.source.ref}) needs review.${a.level === 'ministry' ? ' Escalated to Ministry finance oversight at once.' : ''}` };
    if (change === 'escalate') return { title: `Fund alert escalated: ${a.source.ref}`, body: `${kind}${amount} at ${templeName} (${a.source.ref}) is escalated to Ministry finance oversight.` };
    return { title: `Fund alert resolved: ${a.source.ref}`, body: `${kind} at ${templeName} (${a.source.ref}) was decided and the alert is resolved.` };
  };

  return {
    // Queue the notices of every recent alert change. Returns counts.
    async sweep(limit = 2000) {
      const now = core.clock(), counts = { alerts: 0, queued: 0 };
      const all = await options.funds.find('alerts', {}, limit);
      const templeCache = new Map<string, Awaited<ReturnType<typeof options.registry.temple>>>();
      for (const a of all) {
        const policy = policyFor(a.institution);
        if (!policy) continue;
        const n = policy.notices, cutoff = now.getTime() - n.lookbackHours * 3_600_000;
        const due = changesOf(a).filter(c => n.events.includes(c.change) && Date.parse(c.at) >= cutoff);
        if (!due.length) continue;
        if (!templeCache.has(a.institution)) templeCache.set(a.institution, await options.registry.temple(a.institution));
        const temple = templeCache.get(a.institution);
        if (!temple) continue;
        const channels = n.channels.filter(c => c === 'in-app' || (c === 'sms' && !!options.delivery));
        for (const c of due) {
          const temples = await templeHolders(options.workforce, temple, now, n.templePermissions);
          const ministry = c.change === 'escalate' ? await ministryHolders(options.workforce, temple, now, n.ministryPermission) : [];
          const text = content(a, c.change, temple.name);
          const created = await store.transact(async tx => {
            const made = await queueStaffNotice(tx, { module: 'funds', kind: 'alert_' + c.change, tag: a.id + ':' + c.change, institution: a.institution, jurisdiction: a.jurisdiction, recipients: [...temples, ...ministry],
              channels, ...text, subject: { id: a.id, number: a.source.ref }, maxAttempts: n.maxAttempts, backoffSeconds: n.backoffSeconds, ...(a.synthetic ? { synthetic: true } : {}) });
            if (made) await tx.append(systemEvent(a, c.change, now, { notices: made, templeRecipients: temples.length, ministryRecipients: ministry.length, channels: channels.join(',') }));
            return made;
          });
          if (created) { counts.alerts++; counts.queued += created; }
        }
      }
      return counts;
    },

    // The person's own fund notices (temple staff of the temple, or Ministry finance oversight); temple finance also sees the delivery log.
    async inbox(session: string) {
      const op = await operation(session, 'funds.notification.list');
      const a = op.actor.assignment, me = op.actor.personId;
      const ministry = !!a && assignmentWorkspace(a.role) === 'ministry';
      if (ministry) {
        if (!grantedPermissions(a!).includes('finance.oversight.read')) return refuse(op, 'permission_denied', 403);
        // Only escalations reach the Ministry (the same person may also hold a temple role; those notices stay in the temple inbox).
        const mine = (await store.find('ritualNotifications', { recipient: me, channel: 'in-app', module: 'funds', kind: 'alert_escalate' }, 500)).sort((x, y) => y.createdAt.localeCompare(x.createdAt));
        await store.record(event(op, 'allowed', undefined, a!.institution, { notifications: mine.length, unread: mine.filter(n => !n.readAt).length }));
        return { workspace: 'ministry' as const, temple: null, personId: me, notifications: mine, log: null };
      }
      const { temple, place } = await core.ownTemple(op, readers, true);
      const mine = (await store.find('ritualNotifications', { institution: temple.id, recipient: me, channel: 'in-app', module: 'funds' }, 500)).sort((x, y) => y.createdAt.localeCompare(x.createdAt));
      const full = logReaders.some(p => can(op, p, place, readAs(op)));
      const log = full ? (await store.find('ritualNotifications', { institution: temple.id, module: 'funds' }, 2000)).sort((x, y) => y.createdAt.localeCompare(x.createdAt)).slice(0, 200).map(logRow) : null;
      await store.record(event(op, 'allowed', place, temple.id, { notifications: mine.length, unread: mine.filter(n => !n.readAt).length, log: !!log }));
      return { workspace: 'temple' as const, temple, personId: me, notifications: mine, log };
    },
    async markRead(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.notification.read');
      const n = typeof body.notification === 'string' && uuidPattern.test(body.notification) ? await store.get('ritualNotifications', body.notification) : null;
      const a = op.actor.assignment;
      const mineHere = !!n && n.module === 'funds' && n.recipient === op.actor.personId && !!a && (assignmentWorkspace(a.role) === 'ministry' || a.institution === n.institution);
      if (!mineHere) return refuse(op, 'notification_not_found', 404);
      if (n!.readAt) return { notification: n! };
      const readAt = op.at.toISOString();
      await store.transact(async tx => { await tx.update('ritualNotifications', n!.id, { readAt: null }, { readAt }); await tx.append(event(op, 'allowed', assignmentWorkspace(a!.role) === 'ministry' ? undefined : placeOf(n!), n!.id, { notification: n!.id, kind: n!.kind })); });
      return { notification: { ...n!, readAt } };
    },
  };
}
export type FundNotices = ReturnType<typeof makeFundNotices>;
