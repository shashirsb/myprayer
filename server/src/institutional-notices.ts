// Institutional Extensions notices (Module 19, M19-02, rule IN-15; pre-GCP batch 10).
//
// A sweep derives notices from the state of the six capabilities' records and writes them to the shared notification outbox (one per record change,
// recipient and channel: unique dedupe key, so reruns and concurrent sweeps notify once):
//   - staff: work waiting for them (approvals, publishing, confirmations, awards and disbursements, reviews and permissions falling due, cards
//     withdrawn automatically), in the in-app inbox and, where IN-15 allows and an adapter exists, by SMS (local simulator only);
//   - devotees: an organiser, applicant's guardian or student's guardian is told about their own booking, application or certificate by SMS only if
//     they consented when the record was made (src/devotee-notices.ts: consent by temple and keyed number hash, unsubscribe link in every SMS,
//     consent re-checked at delivery). No consent, no SMS.
// Content is the record number, dates and amounts of the person's own award or refund; never income, documents, clinical or family details.
// Changes older than the IN-15 look-back are not notified, and records whose personal data was erased (IN-13) are skipped. Independence: an
// approval notice never goes to the person who initiated the record. Capabilities that are not active at the temple notify nothing; in production
// nothing is notified until every IN rule has a departmental decision (the same gate as every institutional write).
import { randomUUID } from 'node:crypto';
import type { DevoteeNotices } from './devotee-notices.ts';
import type { EvidenceInput } from './evidence.ts';
import type { Operation } from './fund-core.ts';
import { addDays, uuidPattern } from './hospitality-core.ts';
import type { HospitalityTx } from './hospitality-store.ts';
import { P } from './institutional.ts';
import type { Ctx } from './institutional.ts';
import type { Capability, InstitutionalSettings } from './institutional-policy.ts';
import type { TempleRecord } from './registry.ts';
import type { RitualDelivery } from './rituals.ts';
import { istDay } from './settlement.ts';
import { logRow, queueStaffNotice, templeHolders } from './staff-notices.ts';
import type { Workforce } from './staff-notices.ts';

export type InstitutionalNoticeLinks = { notices?: DevoteeNotices; delivery?: RitualDelivery; workforce?: Workforce };
const systemActor = 'system:institutional-notices';
const rupees = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
type Staff = { kind: string; capability: Capability; tag: string; at: string; permissions: string[]; exclude?: string[]; add?: string[]; subject: { id: string; number: string }; title: string; body: string; synthetic?: boolean };
type Devotee = { kind: string; capability: Capability; tag: string; at: string; consentKey: string; subject: { id: string; number: string }; title: string; body: string; synthetic?: boolean };

export function makeInstitutionalNotices(ctx: Ctx, links: InstitutionalNoticeLinks) {
  const { store, core, options, settingsOf, mine } = ctx;
  const { operation, event, refuse, can, readAs, placeOf } = core;
  const systemEvent = (action: string, institution: string, jurisdiction: string | undefined, record: string, at: Date, detail: EvidenceInput['detail']): EvidenceInput =>
    ({ actor: systemActor, actorType: 'service', action, outcome: 'allowed', institution, jurisdiction, record, correlation: randomUUID(), at, policyVersion: 'institutional-notices', detail } as EvidenceInput);

  // Every notice the records of one temple call for now (before the look-back and settings filters).
  async function wanted(temple: TempleRecord, s: InstitutionalSettings, today: string, nowIso: string) {
    const staff: Staff[] = [], devotee: Devotee[] = [];
    const id = temple.id;
    const [halls, schemes, cards, enrolments, animals, applications, affiliates, publications, programmes] = await Promise.all([
      store.find('instHalls', { institution: id }, 500), store.find('instSchemes', { institution: id }, 500), store.find('instCards', { institution: id }, 5000),
      store.find('instEnrolments', { institution: id }, 20000), store.find('instAnimals', { institution: id }, 20000), store.find('instApplications', { institution: id }, 20000),
      store.find('instAffiliates', { institution: id }, 500), store.find('instPublications', { institution: id }, 5000), store.find('instProgrammes', { institution: id }, 20000)]);
    for (const h of halls) {
      if (h.status === 'proposed') staff.push({ kind: 'hall_proposed', capability: 'mantapa', tag: h.id + ':proposed', at: h.proposedAt, permissions: [P.approve], exclude: [h.proposedBy], subject: { id: h.id, number: h.number },
        title: `Hall awaiting approval: ${h.code}`, body: `Hall ${h.code} (${h.name}) was proposed with a tariff of ${rupees(h.tariffMinor)} and awaits an independent approval.`, synthetic: h.synthetic });
      if (h.pendingTariff) staff.push({ kind: 'hall_proposed', capability: 'mantapa', tag: h.id + ':tariff:' + h.pendingTariff.proposedAt, at: h.pendingTariff.proposedAt, permissions: [P.approve], exclude: [h.pendingTariff.proposedBy],
        subject: { id: h.id, number: h.number }, title: `Tariff awaiting approval: ${h.code}`, body: `A new tariff of ${rupees(h.pendingTariff.amountMinor)} for hall ${h.code} awaits an independent approval.`, synthetic: h.synthetic });
    }
    for (const x of schemes) if (x.status === 'proposed') staff.push({ kind: 'scheme_proposed', capability: 'scholarships', tag: x.id + ':proposed', at: x.proposedAt, permissions: [P.approve], exclude: [x.proposedBy],
      subject: { id: x.id, number: x.number }, title: `Scheme awaiting approval: ${x.code}`, body: `Scholarship scheme ${x.code} with a budget of ${rupees(x.budgetMinor)} awaits approval.`, synthetic: x.synthetic });
    for (const c of cards) {
      if (c.status === 'draft') staff.push({ kind: 'card_draft', capability: c.capability as Capability, tag: c.id + ':draft', at: c.authoredAt, permissions: [P.approve], exclude: [c.authoredBy], subject: { id: c.id, number: c.number },
        title: `Public card awaiting publishing: ${c.number}`, body: `Public card ${c.number} (revision ${c.revision}) for ${c.sourceNumber} awaits publishing by a different person.`, synthetic: c.synthetic });
      if (c.status === 'withdrawn' && c.withdrawn?.automatic) staff.push({ kind: 'card_withdrawn', capability: c.capability as Capability, tag: c.id + ':withdrawn', at: c.withdrawn.at, permissions: [P.configure], add: [c.authoredBy],
        subject: { id: c.id, number: c.number }, title: `Public card withdrawn: ${c.number}`, body: `Public card ${c.number} for ${c.sourceNumber} was withdrawn automatically: ${c.withdrawn.reason}. Draft a new card if it should be shown again.`, synthetic: c.synthetic });
    }
    for (const e of enrolments) {
      if (e.erasedAt || !e.certificate) continue;
      const cert = e.certificate;
      if (cert.status === 'proposed') staff.push({ kind: 'certificate_proposed', capability: 'education', tag: e.id + ':cert:' + cert.number, at: cert.proposedAt, permissions: [P.approve], exclude: [cert.proposedBy],
        subject: { id: e.id, number: e.number }, title: `Certificate awaiting a decision: ${cert.number}`, body: `Certificate ${cert.number} for enrolment ${e.number} in ${e.courseCode} (attendance ${cert.attendancePercent}%) awaits a decision.`, synthetic: e.synthetic });
      if (cert.status === 'issued' && cert.decidedAt && e.consentKey) devotee.push({ kind: 'certificate_issued', capability: 'education', tag: e.id + ':cert:' + cert.number, at: cert.decidedAt, consentKey: e.consentKey,
        subject: { id: e.id, number: e.number }, title: `Certificate issued: ${cert.number}`, body: `${temple.name}: certificate ${cert.number} for course ${e.courseCode} has been issued and can be collected at the temple office.`, synthetic: e.synthetic });
    }
    for (const a of animals) for (const ev of a.events) {
      if (ev.status === 'recorded' && (ev.type === 'death' || ev.type === 'transfer-out')) staff.push({ kind: 'animal_event', capability: 'goshala', tag: a.id + ':' + ev.id, at: ev.at, permissions: [P.approve], exclude: [ev.by],
        subject: { id: a.id, number: a.number }, title: `Goshala ${ev.type === 'death' ? 'death' : 'transfer'} to confirm: ${a.tag}`, body: `A ${ev.type === 'death' ? 'death' : 'transfer'} of ${a.tag} on ${ev.day} was recorded and awaits independent confirmation.`, synthetic: a.synthetic });
    }
    for (const a of applications) {
      if (a.erasedAt) continue;
      const subject = { id: a.id, number: a.number };
      if (a.status === 'verified' && a.verification) staff.push({ kind: 'application_verified', capability: 'scholarships', tag: a.id + ':verified', at: a.verification.at, permissions: [P.approve], exclude: [a.verification.by, a.recordedBy],
        subject, title: `Application awaiting an award decision: ${a.number}`, body: `Scholarship application ${a.number} under ${a.schemeCode} was verified and awaits an award decision.`, synthetic: a.synthetic });
      if (a.status === 'awarded' && a.award && a.disbursedMinor < a.award.amountMinor) staff.push({ kind: 'award_disburse', capability: 'scholarships', tag: a.id + ':awarded', at: a.award.at, permissions: [P.account],
        subject, title: `Award awaiting disbursement: ${a.number}`, body: `Application ${a.number} under ${a.schemeCode} was awarded ${rupees(a.award.amountMinor)}; ${rupees(a.award.amountMinor - a.disbursedMinor)} remains to be disbursed.`, synthetic: a.synthetic });
      if (!a.consentKey) continue;
      const declinedAt = a.history.find(h => h.action === 'declined')?.at;
      const decided = a.status === 'awarded' && a.award ? { at: a.award.at, text: `has been awarded ${rupees(a.award.amountMinor)}. The temple will tell you when it is paid.` }
        : a.status === 'rejected' && a.verification ? { at: a.verification.at, text: 'could not be accepted after verification. Please contact the temple office for details.' }
        : a.status === 'declined' && declinedAt ? { at: declinedAt, text: 'was not selected for an award this time. Please contact the temple office for details.' } : null;
      if (decided) devotee.push({ kind: 'application_decided', capability: 'scholarships', tag: a.id + ':decided', at: decided.at, consentKey: a.consentKey, subject, title: `Scholarship application ${a.number}`,
        body: `${temple.name}: scholarship application ${a.number} (${a.schemeCode}) ${decided.text}`, synthetic: a.synthetic });
      for (const d of a.disbursements) devotee.push({ kind: 'disbursement', capability: 'scholarships', tag: a.id + ':' + d.id, at: d.at, consentKey: a.consentKey, subject, title: `Scholarship paid: ${d.number}`,
        body: `${temple.name}: ${rupees(d.amountMinor)} of scholarship ${a.number} was paid to ${d.payee === 'institution' ? 'the school or college' : 'the applicant or guardian'} (${d.number}).`, synthetic: a.synthetic });
    }
    for (const f of affiliates) {
      if (f.status === 'active' && f.reviewDue && f.reviewDue <= addDays(today, s.reviewWarnDays)) staff.push({ kind: 'affiliate_review', capability: 'affiliates', tag: f.id + ':review:' + f.reviewDue,
        at: nowIso, permissions: [P.configure], subject: { id: f.id, number: f.number }, title: `Affiliate review ${f.reviewDue < today ? 'overdue' : 'due'}: ${f.code}`,
        body: `${f.name} (${f.code}) is due for review on ${f.reviewDue}; its public card is withdrawn once the review is overdue.`, synthetic: f.synthetic });
    }
    for (const p of publications) {
      if (p.status === 'cleared' && p.rights && p.rights.expiresOn <= addDays(today, s.rightsWarnDays)) staff.push({ kind: 'rights_lapsing', capability: 'publications', tag: p.id + ':rights:' + p.rights.expiresOn,
        at: nowIso, permissions: [P.configure], subject: { id: p.id, number: p.number }, title: `Media permission ${p.rights.expiresOn < today ? 'lapsed' : 'lapsing'}: ${p.number}`,
        body: `The permission for "${p.title}" (${p.number}) from ${p.rights.holder} ends on ${p.rights.expiresOn}; the item leaves the public page when it lapses.`, synthetic: p.synthetic });
    }
    for (const p of programmes) {
      if (p.erasedAt || !p.consentKey) continue;
      const subject = { id: p.id, number: p.number }, base = { capability: 'mantapa' as const, consentKey: p.consentKey, subject, synthetic: p.synthetic };
      const confirmedAt = p.status === 'confirmed' || p.status === 'completed' || (p.status === 'cancelled' && p.receivedMinor >= p.advanceDueMinor && p.advanceDueMinor > 0)
        ? (p.advanceDueMinor === 0 ? p.requestedAt : p.history.find(h => h.action === 'advance_recorded' || h.action === 'balance_recorded')?.at) : undefined;
      if (confirmedAt) devotee.push({ ...base, kind: 'programme_confirmed', tag: p.id + ':confirmed', at: confirmedAt, title: `Booking confirmed: ${p.number}`,
        body: `${temple.name}: your booking ${p.number} of ${p.hallName} on ${p.day}, ${p.start} to ${p.end}, is confirmed.` });
      for (const h of p.history.filter(x => x.action === 'rescheduled')) devotee.push({ ...base, kind: 'programme_rescheduled', tag: p.id + ':rescheduled:' + h.at, at: h.at, title: `Booking changed: ${p.number}`,
        body: `${temple.name}: your booking ${p.number} of ${p.hallName} was moved. Please check the new date and time with the temple office.` });
      if (p.cancelled) devotee.push({ ...base, kind: 'programme_cancelled', tag: p.id + ':cancelled', at: p.cancelled.at, title: `Booking cancelled: ${p.number}`,
        body: `${temple.name}: booking ${p.number} on ${p.day} was cancelled.${p.cancelled.refundDueMinor > 0 ? ` A refund of ${rupees(p.cancelled.refundDueMinor)} is due to you.` : ''}` });
      for (const pay of p.payments.filter(x => x.kind === 'refund')) devotee.push({ ...base, kind: 'programme_refund', tag: p.id + ':' + pay.id, at: pay.at, title: `Refund paid: ${p.number}`,
        body: `${temple.name}: a refund of ${rupees(pay.amountMinor)} for booking ${p.number} was paid (${pay.number}).` });
    }
    return { staff, devotee };
  }

  return {
    // Queue every due notice. Returns counts. Safe to run concurrently and repeatedly.
    async sweep() {
      const now = core.clock(), today = istDay(now), counts = { staff: 0, devotee: 0, suppressed: 0 };
      const institutions = new Set((await store.find('modules', {}, 20000)).filter(m => (['mantapa', 'publications', 'education', 'goshala', 'scholarships', 'affiliates'] as string[]).includes(m.module) && m.state === 'active').map(m => m.templeId));
      for (const institution of institutions) {
        const temple = await options.registry.temple(institution);
        if (!temple) continue;
        const eff = await settingsOf(temple), s = eff.settings;
        if (ctx.production && !eff.productionReady) continue;
        const active = new Set<string>();
        for (const c of ['mantapa', 'publications', 'education', 'goshala', 'scholarships', 'affiliates'] as const) if ((await core.moduleOf(institution, c)).state === 'active') active.add(c);
        const cutoff = now.getTime() - s.noticeLookbackHours * 3_600_000;
        const { staff, devotee } = await wanted(temple, s, today, now.toISOString());
        const channels = (s.noticeChannels as ('in-app' | 'sms')[]).filter(c => c === 'in-app' || (c === 'sms' && !!links.delivery));
        const holders = new Map<string, string[]>();
        for (const n of staff) {
          if (!active.has(n.capability) || !s.staffNoticeEvents.includes(n.kind) || Date.parse(n.at) < cutoff) continue;
          const key = n.permissions.join(',');
          if (!holders.has(key)) holders.set(key, await templeHolders(links.workforce, temple, now, n.permissions));
          const recipients = [...holders.get(key)!, ...(n.add ?? [])].filter(r => !(n.exclude ?? []).includes(r));
          if (!recipients.length) continue;
          const made = await store.transact(async tx => {
            const created = await queueStaffNotice(tx, { module: 'institutional', kind: n.kind, tag: n.tag, institution, jurisdiction: temple.jurisdiction, recipients, channels, title: n.title, body: n.body, subject: n.subject, ...(n.synthetic ? { synthetic: true } : {}) });
            if (created) await tx.append(systemEvent('institutional.notice.queue', institution, temple.jurisdiction, n.subject.id, now, { kind: n.kind, subjectNumber: n.subject.number, notices: created, recipients: recipients.length, channels: channels.join(',') }));
            return created;
          });
          counts.staff += made;
        }
        if (!links.notices || !links.delivery) continue;
        for (const n of devotee) {
          if (!active.has(n.capability) || !s.devoteeNoticeEvents.includes(n.kind) || Date.parse(n.at) < cutoff) continue;
          const outcome = await store.transact(async tx => {
            const r = await links.notices!.queue(tx, { consentKey: n.consentKey, purpose: 'service-updates', module: 'institutional', kind: n.kind, tag: n.tag, title: n.title, body: n.body, subject: n.subject, ...(n.synthetic ? { synthetic: true } : {}) });
            if (r === 'queued') await tx.append(systemEvent('institutional.notice.devotee', institution, temple.jurisdiction, n.subject.id, now, { kind: n.kind, subjectNumber: n.subject.number, channel: 'sms' }));
            return r;
          });
          if (outcome === 'queued') counts.devotee++; else if (outcome === 'suppressed') counts.suppressed++;
        }
      }
      return counts;
    },

    // The person's own institutional notices; full readers of the temple also see the delivery log (devotee numbers masked, no message text).
    async inbox(session: string) {
      const op = await operation(session, 'institutional.notification.list');
      const { temple, place } = await mine(op, [...P.read], true);
      const me = op.actor.personId;
      const notifications = (await store.find('ritualNotifications', { institution: temple.id, recipient: me, channel: 'in-app', module: 'institutional' }, 500)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const log = ctx.full(op, place) ? (await store.find('ritualNotifications', { institution: temple.id, module: 'institutional' }, 2000)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 200).map(logRow) : null;
      await store.record(event(op, 'allowed', place, temple.id, { notifications: notifications.length, unread: notifications.filter(n => !n.readAt).length, log: !!log }));
      return { temple, personId: me, notifications, log, canSeeLog: !!log, approver: can(op, P.approve, place, readAs(op)) };
    },
    async markRead(session: string, body: Record<string, unknown>) {
      const op: Operation = await operation(session, 'institutional.notification.read');
      const n = typeof body.notification === 'string' && uuidPattern.test(body.notification) ? await store.get('ritualNotifications', body.notification) : null;
      if (!n || n.module !== 'institutional' || n.recipient !== op.actor.personId || op.actor.assignment?.institution !== n.institution) return refuse(op, 'notification_not_found', 404);
      if (n.readAt) return { notification: n };
      const readAt = op.at.toISOString();
      await store.transact(async tx => { await tx.update('ritualNotifications', n.id, { readAt: null }, { readAt }); await tx.append(event(op, 'allowed', placeOf(n), n.id, { notification: n.id, kind: n.kind })); });
      return { notification: { ...n, readAt } };
    },
  };
}
export type InstitutionalNotices = ReturnType<typeof makeInstitutionalNotices>;
