// Calendar, rituals and seva reports (Red Team Phase 8): twenty-two read-only reports built from the temple's own occurrences, series, booking outcomes, prasada entitlements,
// priest leave, complimentary and sponsored places, materials, deity visits and paid sales. Same shape as the food and stores reports (one page, one CSV, one A4 print).
// Sankalpa details (a devotee's name, gothra, nakshatra, rashi) are read ONLY for the priest's sankalpa list, only by a role that holds sankalpa.read, and are never in any other
// report, in the Ministry oversight counts or in a financial report. Beneficiary names of complimentary places are never carried either.
import { escapeHtml } from './drawer.ts';
import type { HomeDeity, DeityVisit } from './deity-visits.ts';
import type { RitualBookingOutcome, RitualConcession, RitualLeave, RitualOccurrence, RitualPrasadaEntitlement, RitualQualification, RitualSevaProfile, RitualSeries, RitualSubstitution } from './hospitality-store.ts';
import type { RitualMaterialIssue, RitualMaterialProfile } from './ritual-ops-store.ts';

export const ritualReportKinds = [
  ['calendar', 'Ritual calendar'], ['series', 'Recurring series'], ['deities', 'Deity register'], ['visits', 'Deity home visits'], ['assignment', 'Priest assignment'], ['qualification', 'Priest qualification'],
  ['leave', 'Priest leave and substitution'], ['reservation', 'Reservations'], ['completion', 'Completion'], ['unfulfilled', 'Unfulfilled and absent'], ['sponsored', 'Sponsored places'], ['complimentary', 'Complimentary places'],
  ['sankalpa', 'Sankalpa list'], ['requirements', 'Material requirements'], ['reconciliation', 'Material reconciliation'], ['prasada', 'Seva prasada'], ['exceptions', 'Exceptions'], ['revenue', 'Seva revenue'],
  ['refunds', 'Refunds after disruption'], ['cancellations', 'Cancelled rituals'], ['waiting', 'Decisions waiting'], ['ministry', 'Ministry oversight'],
] as const;
export type RitualReportKind = typeof ritualReportKinds[number][0];
export const isRitualReportKind = (k: string | null): k is RitualReportKind => ritualReportKinds.some(x => x[0] === k);

export type RitualOrderLine = { orderId: string; receiptNumber?: string; amountMinor: number; status: string; refundId?: string };
export type RitualReportData = {
  temple: { name: string; registryCode: string }; from: string; to: string; generatedAt: string; today: string;
  occurrences: RitualOccurrence[]; series: RitualSeries[]; outcomes: RitualBookingOutcome[]; entitlements: RitualPrasadaEntitlement[]; leaves: RitualLeave[]; substitutions: RitualSubstitution[];
  concessions: RitualConcession[]; qualifications: RitualQualification[]; profiles: RitualSevaProfile[]; deities: HomeDeity[]; visits: DeityVisit[]; materialProfiles: RitualMaterialProfile[];
  materialIssues: RitualMaterialIssue[]; orders: Record<string, RitualOrderLine[]>; refunds: { orderId: string; refundId: string; status: string; amountMinor: number }[];
  // Only filled for the sankalpa list and only for a role that holds sankalpa.read.
  sankalpa?: { receipt: string; day: string; offering: string; name?: string; gothra?: string; nakshatra?: string; rashi?: string; onBehalf?: boolean }[];
  sankalpaAllowed?: boolean; truncated?: boolean;
};
export type RitualReport = { kind: RitualReportKind; title: string; lead: string; columns: { label: string; num?: boolean }[]; rows: string[][]; total?: string[]; note: string; empty: string; links?: (string | undefined)[] };

const inr = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (label: string) => ({ label, num: true });
const txt = (label: string) => ({ label });
const sum = <T>(l: T[], f: (x: T) => number) => l.reduce((s, x) => s + f(x), 0);
const dayOf = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
const inPeriod = (d: Pick<RitualReportData, 'from' | 'to'>, iso: string) => { const x = dayOf(iso); return x >= d.from && x <= d.to; };
const words = (s: string) => s.replaceAll('_', ' ');
const n0 = (v: number) => String(v);
const when = (o: RitualOccurrence) => o.day + ' ' + o.start;
const stageOf = (o: RitualOccurrence) => o.status === 'cancelled' ? 'cancelled' : o.status === 'fulfilled' ? 'performed' : words(o.stage ?? 'scheduled');
const orderOf = (d: RitualReportData, o: RitualOccurrence) => d.orders[o.id] ?? [];
// A booking whose refund has been asked for is no longer counted as paid (it shows under refunds); a refund that is later rejected puts it back.
const paid = (d: RitualReportData, o: RitualOccurrence) => orderOf(d, o).filter(x => x.status === 'paid' && !x.refundId);
const inRange = (d: RitualReportData) => d.occurrences.filter(o => o.day >= d.from && o.day <= d.to).sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.number.localeCompare(b.number));
const numberOf = (d: RitualReportData, id: string) => d.occurrences.find(o => o.id === id)?.number ?? id;
const outcomesOf = (d: RitualReportData, o: RitualOccurrence) => d.outcomes.filter(x => x.occurrenceId === o.id);
const onlyRange = (d: RitualReportData) => new Set(inRange(d).map(o => o.id));

export function buildRitualReport(kind: RitualReportKind, d: RitualReportData): RitualReport {
  const title = ritualReportKinds.find(k => k[0] === kind)![1];
  const base = { kind, title, note: 'Counts and amounts come from the temple\'s own records for the period shown. Complimentary and sponsored places are never income. No devotee\'s sankalpa details appear here.', empty: 'Nothing was recorded in this period.' };
  const rep = (lead: string, columns: RitualReport['columns'], rows: string[][], extra: Partial<RitualReport> = {}): RitualReport => ({ ...base, lead, columns, rows, ...extra });
  const occs = inRange(d), ids = onlyRange(d);
  switch (kind) {
    case 'calendar':
      return rep('Every ritual on the calendar in the period, with its stage, priest and whether devotee bookings are open.', [txt('Ritual'), txt('Seva'), txt('When'), txt('Stage'), txt('Priest'), txt('Bookings'), num('Paid bookings')],
        occs.map(o => [o.number, o.itemName, when(o), stageOf(o), o.priestId ?? 'not assigned', o.slotId ? 'open' : 'counter only', n0(paid(d, o).length)]));
    case 'series':
      return rep('Recurring and festival series, who asked for each, and the Executive Officer\'s decision.', [txt('Series'), txt('Seva'), txt('Repeats'), txt('From'), txt('To'), num('Rituals'), txt('Approval'), txt('Decided by'), txt('Reason')],
        d.series.filter(s => inPeriod(d, s.createdAt) || (s.startDay <= d.to && s.until >= d.from)).map(s => [s.number, s.itemName, s.repeat, s.startDay, s.until, n0(s.occurrenceIds.length), s.approval ? words(s.approval.status) + (s.approval.auto ? ' (own request)' : '') : 'not needed', s.approval?.by ?? '', s.approval?.reason ?? '']));
    case 'deities':
      return rep('Deities that can be sent to a devotee\'s house, their day rate and whether online booking is on.', [txt('Deity'), num('Rate per day'), num('Most days'), txt('Status'), txt('Online booking'), txt('Rate waiting')],
        d.deities.map(x => [x.name, x.rateMinor === undefined ? 'not set' : inr(x.rateMinor), x.maxDays === undefined ? '' : n0(x.maxDays), words(x.status), x.online?.enabled ? (x.online.suspended ? 'on, suspended' : 'on') : 'counter only', x.pending ? inr(x.pending.rateMinor) : '']));
    case 'visits': {
      const l = d.visits.filter(v => v.from <= d.to && v.to >= d.from);
      return rep('Deity home visits in the period. The devotee\'s name, phone and address are not shown here.', [txt('Visit'), txt('Deity'), txt('From'), txt('To'), num('Days'), num('Amount'), txt('Status'), txt('Paid')],
        l.map(v => [v.number, v.deityName, v.from, v.to, n0(v.days.length), inr(v.amountMinor), words(v.status), v.payment ? 'yes' : 'no']), { total: ['Total', '', '', '', n0(sum(l, v => v.days.length)), inr(sum(l.filter(v => v.status !== 'cancelled'), v => v.amountMinor)), '', ''] });
    }
    case 'assignment':
      return rep('Which priest holds each ritual, and every earlier priest it had before.', [txt('Ritual'), txt('When'), txt('Priest'), txt('Assigned by'), txt('Earlier priests')],
        occs.map(o => [o.number, when(o), o.priestId ?? 'not assigned', o.assignment?.by ?? '', (o.assignmentHistory ?? []).map(h => h.priestId).join(', ')]));
    case 'qualification':
      return rep('Qualifications recorded for each priest, who verified them and what each seva requires.', [txt('Priest'), txt('Qualification'), txt('Status'), txt('Valid until'), txt('Recorded by'), txt('Verified by'), txt('Seva that needs it')],
        d.qualifications.map(q => [q.personId, q.code, words(q.status), q.validUntil ?? '', q.recordedBy, q.verifiedBy ?? '', d.profiles.filter(p => p.required.includes(q.code)).map(p => p.itemName).join(', ')]));
    case 'leave': {
      const l = d.leaves.filter(x => x.fromDay <= d.to && x.toDay >= d.from), s = d.substitutions.filter(x => inPeriod(d, x.proposedAt));
      return rep('Priest leave in the period and the replacement asked for each affected ritual, with who decided.', [txt('Reference'), txt('Priest'), txt('From'), txt('To'), txt('What'), txt('Status'), txt('Decided by')],
        [...l.map(x => [x.number, x.personId, x.fromDay, x.toDay, 'Leave', words(x.status), '']),
          ...s.map(x => [x.number, x.originalId, '', '', 'Replacement for ' + x.occurrenceNumber + ': ' + x.replacementId + ' (' + x.confirmedBookings + ' confirmed booking(s))', words(x.status), x.approval.by ?? (x.approval.auto ? 'not needed' : '')])]);
    }
    case 'reservation':
      return rep('Places for each ritual: the limit, the places sold, those set aside without a charge and when online booking stops.', [txt('Ritual'), txt('When'), num('Limit'), num('Sold'), num('Set aside free'), txt('Online booking stops'), txt('Series approval')],
        occs.filter(o => o.slotId).map(o => [o.number, when(o), o.bookingCapacity === undefined ? 'no limit' : n0(o.bookingCapacity), n0(paid(d, o).length), n0(sum(d.concessions.filter(c => c.occurrenceId === o.id && c.reserved), c => c.quantity)),
          o.bookingCutoffMinutes ? o.bookingCutoffMinutes + ' minutes before the start' : 'at the start', d.series.find(s => s.id === o.seriesId)?.approval ? words(d.series.find(s => s.id === o.seriesId)!.approval!.status) : '']));
    case 'completion': {
      const rows = occs.filter(o => o.slotId).map(o => { const out = outcomesOf(d, o), t = (k: string) => sum(out.filter(x => x.outcome === k), x => x.quantity), booked = sum(out, x => x.quantity);
        return [o.number, when(o), stageOf(o), n0(t('fulfilled_in_person')), n0(t('fulfilled_proxy')), n0(t('absent')), n0(t('unfulfilled')), n0(Math.max(0, paid(d, o).length - out.length))]; });
      return rep('What happened to each booking of each ritual: performed with the devotee, performed on their behalf, absent, not performed, or not yet recorded.', [txt('Ritual'), txt('When'), txt('Stage'), num('Performed'), num('On behalf'), num('Absent'), num('Not performed'), num('Not recorded')], rows);
    }
    case 'unfulfilled': {
      const l = d.outcomes.filter(x => ids.has(x.occurrenceId) && (x.outcome === 'absent' || x.outcome === 'unfulfilled'));
      return rep('Bookings that were not performed or whose devotee did not come, and how each was settled.', [txt('Ritual'), txt('Receipt'), num('Places'), txt('What happened'), txt('Settled by'), txt('Note')],
        l.map(x => [x.occurrenceNumber, x.orderId.slice(0, 8), n0(x.quantity), words(x.outcome), x.resolution ? (x.resolution.kind === 'refund' ? 'refund ' + x.resolution.refundId.slice(0, 8) : 'moved to ' + x.resolution.occurrenceNumber + ' (' + x.resolution.agreement.how.replace('_', ' ') + ')') : 'not settled', x.note ?? '']));
    }
    case 'sponsored': case 'complimentary': {
      const l = d.concessions.filter(c => c.kind === kind && ids.has(c.occurrenceId));
      return rep(kind === 'sponsored' ? 'Places paid for by a donation (the donation stays in Fund Collection). The ticket value is shown for information only; no income is added.' : 'Places given without a charge, each authorised by the Executive Officer. The ticket value is shown for information only; no income is added.',
        [txt('Reference'), txt('Ritual'), num('Places'), num('Ticket value'), txt('Status'), txt('Authorised by'), txt('Donation receipt')],
        l.map(c => [c.number, c.occurrenceNumber, n0(c.quantity), inr(c.valueMinor * c.quantity), words(c.status), c.approval ? c.approval.by + (c.approval.auto ? ' (own request)' : '') : '', c.sponsor?.receiptNumber ?? '']),
        { total: ['Total', '', n0(sum(l.filter(c => ['approved', 'completed'].includes(c.status)), c => c.quantity)), inr(sum(l.filter(c => ['approved', 'completed'].includes(c.status)), c => c.valueMinor * c.quantity)), 'Income: ' + inr(0), '', ''] });
    }
    case 'sankalpa': {
      if (!d.sankalpaAllowed) return rep('The priest\'s list of sankalpa details is shown only to a role that holds the sankalpa permission.', [txt('Receipt')], []);
      return rep('The details a devotee gave for the sankalpa. This list is for the priest and the ritual lead only; it appears in no other report.', [txt('Receipt'), txt('Day'), txt('Seva'), txt('Name'), txt('Gothra'), txt('Nakshatra'), txt('Rashi'), txt('On behalf')],
        (d.sankalpa ?? []).map(s => [s.receipt, s.day, s.offering, s.name ?? '', s.gothra ?? '', s.nakshatra ?? '', s.rashi ?? '', s.onBehalf ? 'yes' : 'no']));
    }
    case 'requirements':
      return rep('The materials each seva needs for one performance, and the qualifications it requires of the priest.', [txt('Seva'), txt('Material'), txt('Unit'), num('For one performance'), txt('Qualification needed')],
        d.materialProfiles.flatMap(p => p.materials.length ? p.materials.map(m => [p.itemName, m.name, m.unit, n0(m.perPerformance), (d.profiles.find(x => x.itemId === p.itemId)?.required ?? []).join(', ')]) : [[p.itemName, '', '', '', (d.profiles.find(x => x.itemId === p.itemId)?.required ?? []).join(', ')]]));
    case 'reconciliation': {
      const l = d.materialIssues.filter(x => ids.has(x.occurrenceId) || inPeriod(d, x.issuedAt));
      return rep('Materials issued from stores to each ritual against the standard for that seva. A quantity over the standard is marked.', [txt('Issue'), txt('Ritual'), txt('Material'), txt('Unit'), num('Standard'), num('Issued'), txt('Over standard'), txt('Stock lot'), txt('Issued by')],
        l.map(x => [x.number, x.occurrenceNumber, x.name, x.unit, n0(x.standardQty), n0(x.quantity), x.overStandard ? 'yes' : 'no', x.supplierLot, x.issuedBy]));
    }
    case 'prasada': {
      const l = d.entitlements.filter(x => ids.has(x.occurrenceId));
      return rep('Prasada that goes with a seva booking: what was granted, whether it can be collected and how much was collected. It adds no income.', [txt('Entitlement'), txt('Ritual'), txt('Prasada'), num('Granted'), num('Collected'), txt('State'), txt('Released by'), txt('Reason')],
        l.map(x => [x.number, x.occurrenceNumber, x.offeringName, n0(x.quantity), n0(x.servedQty), words(x.state), x.release ? x.release.by + ' (' + words(x.release.basis) + ')' : '', x.release?.reason ?? x.cancelled?.reason ?? '']));
    }
    case 'exceptions': {
      const raised = (o: RitualOccurrence) => o.history.filter(h => h.action === 'stage_exception'), resolved = (o: RitualOccurrence) => o.history.filter(h => h.action === 'exception_resolved');
      const l = occs.filter(o => raised(o).length);
      return rep('Rituals that were stopped by an exception: why, who raised it, whether it was resolved and how each booking was settled.', [txt('Ritual'), txt('When'), txt('Why'), txt('Raised by'), txt('Resolved by'), txt('Open'), num('Bookings settled')],
        l.map(o => [o.number, when(o), String(raised(o).at(-1)?.detail?.note ?? o.exception?.reason ?? ''), raised(o).at(-1)?.by ?? '', resolved(o).at(-1)?.by ?? '', o.stage === 'exception' ? 'yes' : 'no', n0(d.outcomes.filter(x => x.occurrenceId === o.id && x.resolution).length)]));
    }
    case 'revenue': {
      const by = new Map<string, { seva: string; sales: number; amount: number; refunded: number }>();
      for (const o of occs) { const x = by.get(o.itemId) ?? { seva: o.itemName, sales: 0, amount: 0, refunded: 0 }; for (const s of orderOf(d, o)) { if (s.status === 'paid' && !s.refundId) { x.sales++; x.amount += s.amountMinor; } else if (s.status === 'refunded' || s.refundId) x.refunded += s.amountMinor; } by.set(o.itemId, x); }
      const l = [...by.values()].sort((a, b) => a.seva.localeCompare(b.seva));
      return rep('Money from paid seva bookings by seva. Places given without a charge or paid by a donation are not counted here.', [txt('Seva'), num('Paid bookings'), num('Amount'), num('Refunded')],
        l.map(x => [x.seva, n0(x.sales), inr(x.amount), inr(x.refunded)]), { total: ['Total', n0(sum(l, x => x.sales)), inr(sum(l, x => x.amount)), inr(sum(l, x => x.refunded))] });
    }
    case 'refunds': {
      const l = d.refunds.filter(r => occs.some(o => orderOf(d, o).some(s => s.orderId === r.orderId)));
      return rep('Refunds asked for bookings of rituals in the period, with the state each refund has reached.', [txt('Ritual'), txt('Refund'), num('Amount'), txt('State')],
        l.map(r => [occs.find(o => orderOf(d, o).some(s => s.orderId === r.orderId))?.number ?? '', r.refundId.slice(0, 8), inr(r.amountMinor), words(r.status)]), { total: ['Total', '', inr(sum(l, r => r.amountMinor)), ''] });
    }
    case 'cancellations': {
      const l = occs.filter(o => o.status === 'cancelled');
      return rep('Rituals that were cancelled, why, and what happened to the booked devotees.', [txt('Ritual'), txt('When'), txt('Reason'), txt('Cancelled by'), txt('Refunds asked'), txt('Settlement')],
        l.map(o => [o.number, when(o), o.cancellation?.reason ?? '', o.cancellation?.by ?? '', n0(o.impact?.orders.filter(x => x.refundId).length ?? 0), o.impact ? words(o.impact.state) : '']));
    }
    case 'waiting': {
      const s = d.series.filter(x => x.approval?.status === 'awaiting_eo'), b = d.substitutions.filter(x => x.status === 'awaiting_approval'), c = d.concessions.filter(x => x.status === 'awaiting_approval');
      return rep('Everything that waits for the Executive Officer: recurring series, replacement priests and places without a charge.', [txt('Reference'), txt('What'), txt('Asked by'), txt('Asked on')],
        [...s.map(x => [x.number, 'Recurring series ' + x.itemName + ' (' + x.occurrenceIds.length + ' rituals)', x.createdBy, dayOf(x.createdAt)]), ...b.map(x => [x.number, 'Another priest for ' + x.occurrenceNumber, x.proposedBy, dayOf(x.proposedAt)]),
          ...c.map(x => [x.number, (x.kind === 'sponsored' ? 'Sponsored ' : 'Complimentary ') + x.quantity + ' place(s) at ' + x.occurrenceNumber, x.proposedBy, dayOf(x.proposedAt)])]);
    }
    case 'ministry': {
      const rows: string[][] = [['Rituals in the period', n0(occs.length)], ['Performed', n0(occs.filter(o => o.status === 'fulfilled').length)], ['Cancelled', n0(occs.filter(o => o.status === 'cancelled').length)], ['Stopped by an exception', n0(occs.filter(o => o.stage === 'exception').length)],
        ['Paid bookings', n0(sum(occs, o => paid(d, o).length))], ['Money from paid bookings', inr(sum(occs, o => sum(paid(d, o), x => x.amountMinor)))], ['Places given free (complimentary)', n0(sum(d.concessions.filter(c => c.kind === 'complimentary' && ids.has(c.occurrenceId) && ['approved', 'completed'].includes(c.status)), c => c.quantity))],
        ['Places paid by a donation (sponsored)', n0(sum(d.concessions.filter(c => c.kind === 'sponsored' && ids.has(c.occurrenceId) && ['approved', 'completed'].includes(c.status)), c => c.quantity))], ['Bookings not performed or absent', n0(d.outcomes.filter(x => ids.has(x.occurrenceId) && (x.outcome === 'absent' || x.outcome === 'unfulfilled')).length)],
        ['Priest replacements', n0(d.substitutions.filter(x => inPeriod(d, x.proposedAt)).length)], ['Deity home visits', n0(d.visits.filter(v => v.from <= d.to && v.to >= d.from && v.status !== 'cancelled').length)], ['Decisions waiting for the Executive Officer', n0(buildRitualReport('waiting', d).rows.length)]];
      return rep('A summary for the district office: counts and amounts only. No devotee, beneficiary, sankalpa or staff name is carried.', [txt('Measure'), num('Value')], rows);
    }
  }
}

export function ritualReportCsv(r: RitualReport, d: Pick<RitualReportData, 'temple' | 'from' | 'to'>) {
  const q = (v: string) => '"' + (/^[=+\-@\t\r]/.test(v) ? "'" + v : v).replaceAll('"', '""') + '"';
  const lines = [[r.title, d.temple.name, d.temple.registryCode, d.from + ' to ' + d.to], r.columns.map(c => c.label), ...r.rows, ...(r.total ? [r.total] : [])];
  return '\ufeff' + lines.map(l => l.map(q).join(',')).join('\r\n') + '\r\n';
}

export const ritualReportKn: Record<string, string> = {
  'Ritual calendar': 'ಪೂಜೆ ಕ್ಯಾಲೆಂಡರ್', 'Recurring series': 'ಪುನರಾವರ್ತಿತ ಸರಣಿ', 'Deity register': 'ದೇವತೆ ನೋಂದಣಿ', 'Deity home visits': 'ದೇವರ ಮನೆ ಭೇಟಿ', 'Priest assignment': 'ಅರ್ಚಕ ನಿಯೋಜನೆ', 'Priest qualification': 'ಅರ್ಚಕ ಅರ್ಹತೆ',
  'Priest leave and substitution': 'ಅರ್ಚಕ ರಜೆ ಮತ್ತು ಬದಲಿ', 'Reservations': 'ಕಾಯ್ದಿರಿಸುವಿಕೆ', 'Completion': 'ಪೂರ್ಣಗೊಳಿಸುವಿಕೆ', 'Unfulfilled and absent': 'ನಡೆಯದ ಮತ್ತು ಗೈರುಹಾಜರಿ', 'Sponsored places': 'ಪ್ರಾಯೋಜಿತ ಸ್ಥಾನಗಳು',
  'Complimentary places': 'ಉಚಿತ ಸ್ಥಾನಗಳು', 'Sankalpa list': 'ಸಂಕಲ್ಪ ಪಟ್ಟಿ', 'Material requirements': 'ಸಾಮಗ್ರಿ ಅಗತ್ಯ', 'Material reconciliation': 'ಸಾಮಗ್ರಿ ತಾಳೆ', 'Seva prasada': 'ಸೇವಾ ಪ್ರಸಾದ', 'Exceptions': 'ಅಡಚಣೆಗಳು',
  'Seva revenue': 'ಸೇವಾ ಆದಾಯ', 'Refunds after disruption': 'ಅಡಚಣೆಯ ನಂತರದ ಮರುಪಾವತಿ', 'Cancelled rituals': 'ರದ್ದಾದ ಪೂಜೆಗಳು', 'Decisions waiting': 'ಬಾಕಿ ನಿರ್ಧಾರಗಳು', 'Ministry oversight': 'ಸಚಿವಾಲಯ ಮೇಲ್ವಿಚಾರಣೆ',
  'Ritual': 'ಪೂಜೆ', 'Seva': 'ಸೇವೆ', 'When': 'ಯಾವಾಗ', 'Stage': 'ಹಂತ', 'Priest': 'ಅರ್ಚಕ', 'Bookings': 'ಬುಕಿಂಗ್', 'Booked places': 'ಕಾಯ್ದಿರಿಸಿದ ಸ್ಥಾನ', 'Series': 'ಸರಣಿ', 'Repeats': 'ಪುನರಾವರ್ತನೆ', 'From': 'ಇಂದ', 'To': 'ವರೆಗೆ',
  'Rituals': 'ಪೂಜೆಗಳು', 'Approval': 'ಅನುಮೋದನೆ', 'Decided by': 'ನಿರ್ಧರಿಸಿದವರು', 'Reason': 'ಕಾರಣ', 'Deity': 'ದೇವತೆ', 'Rate per day': 'ದಿನದ ದರ', 'Most days': 'ಗರಿಷ್ಠ ದಿನ', 'Status': 'ಸ್ಥಿತಿ', 'Online booking': 'ಆನ್‌ಲೈನ್ ಬುಕಿಂಗ್',
  'Rate waiting': 'ದರ ಬಾಕಿ', 'Visit': 'ಭೇಟಿ', 'Days': 'ದಿನಗಳು', 'Amount': 'ಮೊತ್ತ', 'Paid': 'ಪಾವತಿಸಿದ್ದು', 'Assigned by': 'ನಿಯೋಜಿಸಿದವರು', 'Earlier priests': 'ಹಿಂದಿನ ಅರ್ಚಕರು', 'Qualification': 'ಅರ್ಹತೆ', 'Valid until': 'ಮಾನ್ಯತೆ ಅವಧಿ',
  'Recorded by': 'ದಾಖಲಿಸಿದವರು', 'Verified by': 'ಪರಿಶೀಲಿಸಿದವರು', 'Seva that needs it': 'ಇದು ಬೇಕಾದ ಸೇವೆ', 'Reference': 'ಉಲ್ಲೇಖ', 'What': 'ಏನು', 'Limit': 'ಮಿತಿ', 'Sold': 'ಮಾರಾಟ', 'Set aside free': 'ಉಚಿತವಾಗಿ ಮೀಸಲು',
  'Online booking stops': 'ಆನ್‌ಲೈನ್ ಬುಕಿಂಗ್ ನಿಲ್ಲುತ್ತದೆ', 'Series approval': 'ಸರಣಿ ಅನುಮೋದನೆ', 'Performed': 'ನೆರವೇರಿತು', 'On behalf': 'ಪರವಾಗಿ', 'Absent': 'ಗೈರು', 'Not performed': 'ನಡೆಯಲಿಲ್ಲ', 'Not recorded': 'ದಾಖಲಾಗಿಲ್ಲ',
  'Receipt': 'ರಸೀದಿ', 'Places': 'ಸ್ಥಾನಗಳು', 'What happened': 'ಏನಾಯಿತು', 'Settled by': 'ಇತ್ಯರ್ಥ', 'Note': 'ಟಿಪ್ಪಣಿ', 'Ticket value': 'ಟಿಕೆಟ್ ಮೌಲ್ಯ', 'Authorised by': 'ಅಧಿಕೃತಗೊಳಿಸಿದವರು', 'Donation receipt': 'ದೇಣಿಗೆ ರಸೀದಿ',
  'Day': 'ದಿನ', 'Name': 'ಹೆಸರು', 'Gothra': 'ಗೋತ್ರ', 'Nakshatra': 'ನಕ್ಷತ್ರ', 'Rashi': 'ರಾಶಿ', 'On behalf ': 'ಪರವಾಗಿ', 'Material': 'ಸಾಮಗ್ರಿ', 'Unit': 'ಮಾನ', 'For one performance': 'ಒಂದು ಪೂಜೆಗೆ', 'Qualification needed': 'ಬೇಕಾದ ಅರ್ಹತೆ',
  'Issue': 'ವಿತರಣೆ', 'Standard': 'ಮಾನಕ', 'Issued': 'ವಿತರಿಸಿದ್ದು', 'Over standard': 'ಮಾನಕಕ್ಕಿಂತ ಹೆಚ್ಚು', 'Stock lot': 'ದಾಸ್ತಾನು ಲಾಟ್', 'Issued by': 'ವಿತರಿಸಿದವರು', 'Entitlement': 'ಹಕ್ಕು', 'Prasada': 'ಪ್ರಸಾದ', 'Granted': 'ನೀಡಿದ್ದು',
  'Collected': 'ಪಡೆದದ್ದು', 'State': 'ಸ್ಥಿತಿ', 'Released by': 'ಬಿಡುಗಡೆ ಮಾಡಿದವರು', 'Why': 'ಏಕೆ', 'Raised by': 'ಎತ್ತಿದವರು', 'Open': 'ಮುಕ್ತ', 'Paid bookings': 'ಪಾವತಿಸಿದ ಬುಕಿಂಗ್', 'Refunded': 'ಮರುಪಾವತಿಸಿದ್ದು',
  'Refund': 'ಮರುಪಾವತಿ', 'Cancelled by': 'ರದ್ದುಪಡಿಸಿದವರು', 'Refunds asked': 'ಕೋರಿದ ಮರುಪಾವತಿ', 'Settlement': 'ಇತ್ಯರ್ಥ', 'Asked by': 'ಕೋರಿದವರು', 'Asked on': 'ಕೋರಿದ ದಿನ', 'Measure': 'ಅಳತೆ', 'Value': 'ಮೌಲ್ಯ', 'Total': 'ಒಟ್ಟು',
  'yes': 'ಹೌದು', 'no': 'ಇಲ್ಲ', 'open': 'ಮುಕ್ತ', 'counter only': 'ಕೌಂಟರ್ ಮಾತ್ರ', 'not assigned': 'ನಿಯೋಜಿಸಿಲ್ಲ', 'scheduled': 'ನಿಗದಿ', 'performed': 'ನೆರವೇರಿತು', 'cancelled': 'ರದ್ದು', 'approved': 'ಅನುಮೋದಿತ', 'rejected': 'ತಿರಸ್ಕೃತ',
  'awaiting approval': 'ಅನುಮೋದನೆ ಬಾಕಿ', 'awaiting eo': 'ಅಧಿಕಾರಿಯ ಅನುಮೋದನೆ ಬಾಕಿ', 'completed': 'ಪೂರ್ಣ', 'recorded': 'ದಾಖಲಿತ', 'verified': 'ಪರಿಶೀಲಿತ', 'pending': 'ಬಾಕಿ', 'available': 'ಲಭ್ಯ', 'active': 'ಸಕ್ರಿಯ', 'paused': 'ವಿರಾಮ',
  'booked': 'ಕಾಯ್ದಿರಿಸಿದ', 'paid': 'ಪಾವತಿ', 'out': 'ಹೊರಗೆ', 'returned': 'ಹಿಂತಿರುಗಿದೆ', 'absent': 'ಗೈರು', 'unfulfilled': 'ನಡೆಯಲಿಲ್ಲ', 'exception': 'ಅಡಚಣೆ', 'ready': 'ಸಿದ್ಧ', 'in progress': 'ನಡೆಯುತ್ತಿದೆ', 'preparation required': 'ಸಿದ್ಧತೆ ಬೇಕು',
  'not set': 'ನಿಗದಿಯಾಗಿಲ್ಲ', 'on': 'ಆನ್', 'not needed': 'ಅಗತ್ಯವಿಲ್ಲ', 'not settled': 'ಇತ್ಯರ್ಥವಾಗಿಲ್ಲ', 'Leave': 'ರಜೆ', 'daily': 'ದಿನನಿತ್ಯ', 'weekly': 'ವಾರಕ್ಕೊಮ್ಮೆ', 'festival': 'ಹಬ್ಬ', 'once': 'ಒಮ್ಮೆ',
  'Rituals in the period': 'ಅವಧಿಯ ಪೂಜೆಗಳು', 'Cancelled': 'ರದ್ದಾದವು', 'Stopped by an exception': 'ಅಡಚಣೆಯಿಂದ ನಿಂತವು', 'Money from paid bookings': 'ಪಾವತಿಸಿದ ಬುಕಿಂಗ್‌ನಿಂದ ಹಣ', 'Places given free (complimentary)': 'ಉಚಿತ ಸ್ಥಾನಗಳು',
  'Places paid by a donation (sponsored)': 'ದೇಣಿಗೆಯಿಂದ ಪಾವತಿಸಿದ ಸ್ಥಾನಗಳು', 'Bookings not performed or absent': 'ನಡೆಯದ ಅಥವಾ ಗೈರು ಬುಕಿಂಗ್', 'Priest replacements': 'ಅರ್ಚಕ ಬದಲಿ', 'Decisions waiting for the Executive Officer': 'ಕಾರ್ಯನಿರ್ವಹಣಾಧಿಕಾರಿಯ ನಿರ್ಧಾರ ಬಾಕಿ',
};
const knOf = (s: string) => ritualReportKn[s] ?? s;
export function translateRitualReport(r: RitualReport): RitualReport {
  return { ...r, title: knOf(r.title), columns: r.columns.map(c => ({ ...c, label: knOf(c.label) })), rows: r.rows.map(row => row.map(knOf)), ...(r.total ? { total: r.total.map(knOf) } : {}),
    lead: 'ಈ ವರದಿಯು ದೇವಾಲಯದ ದಾಖಲೆಗಳಿಂದ ಮಾತ್ರ ತಯಾರಾಗಿದೆ. ಉಚಿತ ಮತ್ತು ಪ್ರಾಯೋಜಿತ ಸ್ಥಾನಗಳು ಆದಾಯವಲ್ಲ. ಭಕ್ತರ ಸಂಕಲ್ಪ ವಿವರಗಳು ಇಲ್ಲಿ ಇಲ್ಲ.', note: 'ಅಂಕಿಅಂಶಗಳು ದೇವಾಲಯದ ಸ್ವಂತ ದಾಖಲೆಗಳಿಂದ ಬಂದಿವೆ.', empty: 'ಈ ಅವಧಿಯಲ್ಲಿ ಏನೂ ದಾಖಲಾಗಿಲ್ಲ.' };
}

// Dashboard line for one temple: what the Executive Officer (or the District Commissioner, one line per temple) must look at. Every exception names who acts.
export type RitualDash = { id: string; name: string; today: number; inException: number; noPriest: number; seriesWaiting: number; substitutionsWaiting: number; concessionsWaiting: number; unrecorded: number; onLeave: number;
  exceptions: { text: string; who: string; next: string; link?: string }[] };
export function buildRitualDash(d: RitualReportData): RitualDash {
  const today = d.occurrences.filter(o => o.day === d.today && o.status === 'scheduled'), upcoming = d.occurrences.filter(o => o.status === 'scheduled' && o.day >= d.today && o.day <= new Date(Date.parse(d.today) + 7 * 86400e3).toISOString().slice(0, 10));
  const inException = d.occurrences.filter(o => o.status === 'scheduled' && o.stage === 'exception').length, noPriest = upcoming.filter(o => !o.priestId).length;
  const seriesWaiting = d.series.filter(s => s.approval?.status === 'awaiting_eo').length, substitutionsWaiting = d.substitutions.filter(s => s.status === 'awaiting_approval').length, concessionsWaiting = d.concessions.filter(c => c.status === 'awaiting_approval').length;
  const past = d.occurrences.filter(o => o.status === 'fulfilled' && o.day >= d.today.slice(0, 8) + '01');
  const unrecorded = sum(past, o => Math.max(0, (d.orders[o.id] ?? []).filter(x => x.status === 'paid' && !x.refundId).length - d.outcomes.filter(x => x.occurrenceId === o.id).length));
  const onLeave = d.leaves.filter(l => l.status === 'recorded' && l.fromDay <= d.today && l.toDay >= d.today).length;
  const ex: RitualDash['exceptions'] = [];
  if (inException) ex.push({ text: `${inException} ritual(s) are stopped by an exception`, who: 'Ritual lead', next: 'Settle each booking, then resolve the exception', link: '/temple/ritual-day' });
  if (seriesWaiting) ex.push({ text: `${seriesWaiting} recurring series wait for approval`, who: 'Executive Officer', next: 'Decide on the Ritual day page', link: '/temple/ritual-day' });
  if (substitutionsWaiting) ex.push({ text: `${substitutionsWaiting} replacement priest(s) wait for approval`, who: 'Executive Officer', next: 'Decide on the Ritual day page', link: '/temple/ritual-day' });
  if (concessionsWaiting) ex.push({ text: `${concessionsWaiting} request(s) for places without a charge wait for approval`, who: 'Executive Officer', next: 'Decide on the Ritual day page', link: '/temple/ritual-day' });
  if (noPriest) ex.push({ text: `${noPriest} ritual(s) in the next seven days have no priest`, who: 'Ritual lead', next: 'Assign a priest', link: '/temple/ritual-day' });
  if (unrecorded) ex.push({ text: `${unrecorded} booking(s) of performed rituals have no recorded outcome`, who: 'Ritual lead', next: 'Record what happened to each booking', link: '/temple/ritual-day' });
  return { id: d.temple.registryCode, name: d.temple.name, today: today.length, inException, noPriest, seriesWaiting, substitutionsWaiting, concessionsWaiting, unrecorded, onLeave, exceptions: ex };
}
export function ritualDashHtml(temples: RitualDash[]): string {
  return temples.map(t => `<section class="card" data-ritual-dash="${escapeHtml(t.id)}"><h2>${escapeHtml(t.name)}</h2><dl class="facts"><dt>Rituals today</dt><dd data-ritual-today>${t.today}</dd><dt>Stopped by an exception</dt><dd>${t.inException}</dd>` +
    `<dt>No priest in the next seven days</dt><dd>${t.noPriest}</dd><dt>Waiting for the Executive Officer</dt><dd data-ritual-waiting>${t.seriesWaiting + t.substitutionsWaiting + t.concessionsWaiting}</dd><dt>Priests on leave today</dt><dd>${t.onLeave}</dd><dt>Bookings with no outcome</dt><dd>${t.unrecorded}</dd></dl>` +
    (t.exceptions.length ? `<h3>Needs a person</h3><ul data-ritual-exceptions>${t.exceptions.map(x => `<li>${x.link ? `<a href="${escapeHtml(x.link)}">${escapeHtml(x.text)}</a>` : escapeHtml(x.text)} <span class="muted">Who: ${escapeHtml(x.who)}. Next: ${escapeHtml(x.next)}.</span></li>`).join('')}</ul>` : '<p class="muted">Nothing needs a person today.</p>') + '</section>').join('');
}
