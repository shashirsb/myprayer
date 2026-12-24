// Variance and exception alerts (local delivery only: the in-app queues, the evidence chain and a structured log line; no SMS or e-mail).
// A sweep (periodic, and after each fund write) raises one alert per open source: a donation remittance in variance review, an open hundi
// seal discrepancy, witness dispute or deposit variance (valuables found missing are raised by the verification itself). An alert starts
// with the temple's reviewers and is escalated to Ministry finance oversight when it stays open past the policy's hours, or at once when
// the amount reaches the policy's Ministry threshold. Acknowledging records who has seen it; it stays open until its source is decided,
// then the sweep resolves it. Alerts carry references and amounts only, never donor details.
import { randomUUID } from 'node:crypto';
import type { EvidenceInput } from './evidence.ts';
import { redactText } from './evidence.ts';
import { FundRefusal, fundCore, text, uuidPattern } from './fund-core.ts';
import type { FundAccess, FundOptions } from './fund-core.ts';
import type { FundAlert, FundStore, FundTx } from './funds-store.ts';
import { bankingOverdue, scheduleStatus, istDate } from './hundi-schedule.ts';
import { assignmentWorkspace, grantedPermissions, policyVersion } from './roles.ts';

type Source = Pick<FundAlert, 'institution' | 'jurisdiction' | 'sourceKey' | 'source' | 'amountMinor' | 'synthetic'> & { since: string };
const system = 'system:fund-alerts';

export function makeFundAlerts(store: FundStore, access: FundAccess, options: FundOptions & { alertLog?: (line: Record<string, unknown>) => void }) {
  const core = fundCore(store, access, options);
  const { operation, event, refuse, can, require, guarded, ownTemple, readAs } = core;
  const systemEvent = (action: string, a: FundAlert, at: Date, detail: Record<string, string | number | boolean>): EvidenceInput => ({
    actor: system, actorType: 'service', action, outcome: 'allowed', institution: a.institution, jurisdiction: a.jurisdiction, record: a.id, correlation: randomUUID(),
    at, policyVersion, detail: { sourceKind: a.source.kind, ref: a.source.ref, level: a.level, ...(a.amountMinor !== undefined ? { amountMinor: a.amountMinor } : {}), ...detail } });
  const deliver = (line: Record<string, unknown>) => options.alertLog?.({ event: 'funds_alert', ...line });
  // Every source that should have an open alert now.
  async function openSources(): Promise<Source[]> {
    const [remittances, openings] = await Promise.all([store.find('remittances', { status: 'variance_review', source: null }, 5000),
      store.find('openings', { status: ['counting', 'awaiting_witness', 'ready', 'finalized'] }, 5000)]);
    // Receipt numbers: a missing number inside a series, or a number issued earlier than a lower one, is not explained by any void (a void keeps
    // its number on record). Counted per temple and year series.
    const donations = await store.find('donations', {}, 200000);
    const bySeries = new Map<string, typeof donations>();
    for (const d of donations) { const k = d.institution + '|' + d.series; (bySeries.get(k) ?? bySeries.set(k, []).get(k)!).push(d); }
    const numbers: Source[] = [];
    for (const list of bySeries.values()) {
      list.sort((a, b) => a.seq - b.seq);
      const first = list[0];
      const have = new Set(list.map(d => d.seq));
      const top = list[list.length - 1].seq;
      if (have.size !== top) {
        const gaps: number[] = [];
        for (let n = 1; n <= top && gaps.length < 50; n++) if (!have.has(n)) gaps.push(n);
        if (gaps.length) numbers.push({ institution: first.institution, jurisdiction: first.jurisdiction, sourceKey: `receipt-gap:${first.series}:${gaps[0]}`,
          source: { kind: 'receipt_sequence_gap' as const, id: first.series, ref: `${first.series} no. ${gaps[0]}${gaps.length > 1 ? ' and ' + (gaps.length - 1) + ' more' : ''}` }, since: first.issuedAt, synthetic: first.synthetic });
      }
      for (let i = 1; i < list.length; i++) {
        if (Date.parse(list[i].issuedAt) < Date.parse(list[i - 1].issuedAt) - 5 * 60_000 && list[i].seq === list[i - 1].seq + 1) {
          numbers.push({ institution: list[i].institution, jurisdiction: list[i].jurisdiction, sourceKey: `receipt-order:${list[i].id}`,
            source: { kind: 'receipt_out_of_sequence' as const, id: list[i].id, ref: list[i].number }, since: list[i].issuedAt, synthetic: list[i].synthetic });
        }
      }
    }
    // Money that waits too long: donation receipts with no bank deposit, and finalized hundi counts with no bank slip (FX-2: 72 hours is provisional until the department sets it).
    const now = core.clock();
    const settings = await store.find('fundSettings', {}, 5000);
    const banking = new Map(settings.filter(x => x.scope === 'banking').map(x => [x.institution, x]));
    const overdue: Source[] = [];
    const late = new Map<string, typeof donations>();
    for (const d of donations) if (d.status === 'issued' && !d.remittanceId && bankingOverdue(banking.get(d.institution), d.issuedAt, now)) (late.get(d.institution) ?? late.set(d.institution, []).get(d.institution)!).push(d);
    for (const [institution, list] of late) {
      const oldest = list.reduce((a, d) => d.issuedAt < a.issuedAt ? d : a);
      overdue.push({ institution, jurisdiction: oldest.jurisdiction, sourceKey: 'deposit-overdue:' + institution, source: { kind: 'deposit_overdue' as const, id: institution, ref: `${list.length} receipt${list.length > 1 ? 's' : ''} not banked since ${oldest.businessDay}` },
        since: oldest.issuedAt, synthetic: oldest.synthetic });
    }
    for (const o of openings) if (o.status === 'finalized' && !o.remittance && o.finalizedAt && bankingOverdue(banking.get(o.institution), o.finalizedAt, now)) overdue.push({ institution: o.institution, jurisdiction: o.jurisdiction, sourceKey: 'hundi-overdue:' + o.id,
      source: { kind: 'hundi_deposit_overdue' as const, id: o.id, ref: o.number }, since: o.finalizedAt, synthetic: o.synthetic });
    // A box with an approved opening schedule that has not been opened by its due date (the alert stays on record, resolved, when the box is opened).
    const [boxes, allOpenings] = await Promise.all([store.find('boxes', { status: 'active' }, 5000), store.find('openings', {}, 50000)]);
    const dueSources: Source[] = [];
    for (const setting of settings.filter(x => x.scope === 'hundi_schedule' && x.current?.enabled)) {
      const box = boxes.find(b => b.id === setting.boxId);
      if (!box) continue;
      const st = scheduleStatus(setting, box, allOpenings.filter(o => o.boxId === box.id), now);
      if (st.state === 'overdue' && st.nextDue) dueSources.push({ institution: box.institution, jurisdiction: box.jurisdiction, sourceKey: `hundi-due:${box.id}:${st.nextDue}`,
        source: { kind: 'hundi_opening_overdue' as const, id: box.id, ref: `Box ${box.code}, due ${st.nextDue}` }, since: new Date(Date.parse(st.nextDue + 'T00:00:00Z') - 5.5 * 3_600_000).toISOString(), synthetic: box.synthetic });
    }
    void istDate;
    return [
      ...numbers, ...overdue, ...dueSources,
      ...remittances.map(r => ({ institution: r.institution, jurisdiction: r.jurisdiction, sourceKey: 'remittance:' + r.id, source: { kind: 'remittance_variance' as const, id: r.id, ref: r.reference },
        amountMinor: r.varianceMinor, since: r.createdAt, synthetic: r.synthetic })),
      ...openings.flatMap(o => o.exceptions.filter(e => e.status === 'open').map(e => ({ institution: o.institution, jurisdiction: o.jurisdiction, sourceKey: `hundi:${o.id}:${e.id}`,
        source: { kind: e.kind === 'remittance_variance' ? 'hundi_remittance_variance' as const : e.kind, id: o.id, ref: o.number, exceptionId: e.id },
        ...(e.amountMinor !== undefined && e.kind === 'remittance_variance' ? { amountMinor: e.amountMinor } : {}), since: e.raisedAt, synthetic: o.synthetic }))),
    ];
  }
  async function change(run: (tx: FundTx) => Promise<boolean>) { return store.transact(run); }

  return {
    core,
    // Raise, escalate and resolve. Idempotent and safe to run concurrently (one open alert per source is a unique rule).
    async sweep() {
      const now = core.clock(), at = now.toISOString();
      const sources = await openSources();
      const wanted = new Map(sources.map(s => [s.institution + '|' + s.sourceKey, s]));
      const open = await store.find('alerts', { open: true }, 5000);
      const counts = { raised: 0, escalated: 0, resolved: 0 };
      for (const s of sources) {
        if (open.some(a => a.institution === s.institution && a.sourceKey === s.sourceKey)) continue;
        const policy = core.policy(s.institution);
        if (!policy) continue;
        const level = Math.abs(s.amountMinor ?? 0) >= policy.escalation.ministryAmountMinor ? 'ministry' as const : 'temple' as const;
        const alert: FundAlert = { id: randomUUID(), institution: s.institution, jurisdiction: s.jurisdiction, sourceKey: s.sourceKey, source: s.source,
          ...(s.amountMinor !== undefined ? { amountMinor: s.amountMinor } : {}), level, status: 'open', open: true, raisedAt: at, ...(level === 'ministry' ? { escalatedAt: at } : {}),
          ...(s.synthetic ? { synthetic: true } : {}) };
        if (await change(async tx => {
          if (await tx.insert('alerts', alert) === 'duplicate') return false;
          await tx.append(systemEvent('funds.alert.raise', alert, now, { since: s.since, ...(level === 'ministry' ? { escalatedOnAmount: true } : {}) }));
          return true;
        })) { counts.raised++; deliver({ action: 'raise', alert: alert.id, institution: alert.institution, kind: alert.source.kind, ref: alert.source.ref, level }); }
      }
      for (const a of open) {
        const s = wanted.get(a.institution + '|' + a.sourceKey);
        if (!s && a.source.kind !== 'valuable_missing') {
          if (await change(async tx => {
            if (!await tx.update('alerts', a.id, { open: true }, { status: 'resolved', resolvedAt: at }, ['open'])) return false;
            await tx.append(systemEvent('funds.alert.resolve', a, now, {}));
            return true;
          })) { counts.resolved++; deliver({ action: 'resolve', alert: a.id, institution: a.institution, ref: a.source.ref }); }
          continue;
        }
        const policy = core.policy(a.institution);
        const since = s?.since ?? a.raisedAt;
        if (a.level === 'temple' && policy && now.getTime() - new Date(since).getTime() >= policy.escalation.escalateAfterHours * 3_600_000) {
          if (await change(async tx => {
            if (!await tx.update('alerts', a.id, { open: true, level: 'temple' }, { level: 'ministry', escalatedAt: at })) return false;
            await tx.append(systemEvent('funds.alert.escalate', { ...a, level: 'ministry' }, now, { openHours: Math.floor((now.getTime() - new Date(since).getTime()) / 3_600_000) }));
            return true;
          })) { counts.escalated++; deliver({ action: 'escalate', alert: a.id, institution: a.institution, ref: a.source.ref, level: 'ministry' }); }
        }
      }
      return counts;
    },
    // Temple reviewers (and, for escalated alerts, Ministry finance oversight in scope) acknowledge with a note.
    async acknowledge(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'funds.alert.acknowledge');
      const alert = typeof body.alert === 'string' && uuidPattern.test(body.alert) ? await store.get('alerts', body.alert) : null;
      const temple = alert ? await options.registry.temple(alert.institution) : null;
      const a = op.actor.assignment;
      const ministry = !!alert && !!temple && !!a && alert.level === 'ministry' && assignmentWorkspace(a.role) === 'ministry' && grantedPermissions(a).includes('finance.oversight.read')
        && a.institution === temple.stateScope && (!a.jurisdiction || a.jurisdiction === temple.jurisdiction);
      if (!ministry) await require(op, ['adjustment.approve', 'finance.reconcile', 'asset.custody.record'], alert ? { id: alert.institution, jurisdiction: alert.jurisdiction } : null, alert?.id, readAs(op));
      const place = { id: alert!.institution, jurisdiction: alert!.jurisdiction };
      const note = text(body.note, 5, 300);
      if (!note) return refuse(op, 'acknowledgement_note_required', 400, ministry ? undefined : place, alert!.id);
      return guarded(op, ministry ? undefined : place, alert!.id, async tx => {
        const at = tx.now().toISOString();
        if (!await tx.update('alerts', alert!.id, { open: true, status: 'open' }, { status: 'acknowledged', acknowledged: { by: op.actor.personId, at, note: note! } })) {
          throw new FundRefusal('alert_not_open', 409);
        }
        await tx.append(event(op, 'allowed', ministry ? undefined : place, alert!.id, { ref: alert!.source.ref, sourceKind: alert!.source.kind, level: alert!.level, note: redactText(note!, 300),
          ...(ministry ? { alertInstitution: alert!.institution } : {}) }));
        return (await tx.get('alerts', alert!.id))!;
      });
    },
    // Open and recent alerts of the assignment's own temple (finance, reviewers, custodians, the counting team and operations heads).
    async forTemple(session: string) {
      const op = await operation(session, 'funds.alert.list');
      const { temple, place } = await ownTemple(op, ['finance.reconcile', 'adjustment.approve', 'hundi.count.record', 'temple.operations.read', 'asset.custody.record'], true);
      const all = (await store.find('alerts', { institution: temple.id }, 2000)).sort((x, y) => y.raisedAt.localeCompare(x.raisedAt));
      return { alerts: all.filter(x => x.status !== 'resolved').concat(all.filter(x => x.status === 'resolved').slice(0, 10)),
        canAcknowledge: can(op, 'adjustment.approve', place, readAs(op)) || can(op, 'finance.reconcile', place) || can(op, 'asset.custody.record', place) };
    },
    // Escalated alerts of temples in a Ministry scope (references and amounts only).
    escalated: (institution: string) => store.find('alerts', { institution, level: 'ministry', open: true }, 500),
  };
}
export type FundAlerts = ReturnType<typeof makeFundAlerts>;
