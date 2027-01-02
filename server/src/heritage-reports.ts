// Jewellery and heritage reports (Red Team Phase 9): twenty-three read-only reports built from the temple's own register, issues, inspections, discrepancies, cover, incidents, gifts and
// restorations, plus the Executive Officer and District Commissioner dashboards. Same shape as the ritual, food and stores reports (one page, one CSV, one A4 print).
// An unknown value is shown as "Not recorded", never as zero; the totals count known values only and say how many are unknown. Donor names are never in a report (a named gift shows
// "Named donor"); the District Commissioner sees counts, values and statuses, never descriptions (rule JH-9).
import { escapeHtml } from './drawer.ts';
import type { HeritageCoverage, HeritageDiscrepancy, HeritageGift, HeritageIncident, HeritageInspection, HeritageIssue, Valuable } from './funds-store.ts';
import type { HeritageContext } from './heritage.ts';
import { P, grams } from './heritage.ts';
import { conditionLabels, heritageKindLabels, intakeSourceLabels, materialLabels } from './heritage-policy.ts';
import { istDay } from './settlement.ts';
import { assignmentWorkspace, grantedPermissions } from './roles.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';

export const heritageReportKinds = [
  ['register', 'Master asset register'], ['category', 'Register by category'], ['deity', 'Register by deity or shrine'], ['acquisition', 'Gift and hundi acquisition register'], ['provenance', 'Asset provenance'],
  ['valuation', 'Current valuation register'], ['valuation-history', 'Valuation history'], ['awaiting-valuation', 'Assets awaiting valuation'], ['custody', 'Current custody register'], ['handovers', 'Custody handover history'],
  ['issues', 'Ritual issue register'], ['returns', 'Return register'], ['overdue', 'Outstanding and overdue returns'], ['utilisation', 'Ritual-wise utilisation'], ['inspections', 'Physical inspection register'],
  ['discrepancies', 'Inspection discrepancy register'], ['missing', 'Missing and damaged assets'], ['incidents', 'Incident and recovery status'], ['restoration', 'Restoration register'],
  ['insurance', 'Insurance coverage register'], ['renewals', 'Insurance renewal and expiry'], ['pending', 'Pending authorisations and exceptions'], ['audit', 'Asset transaction and audit history'],
] as const;
export type HeritageReportKind = typeof heritageReportKinds[number][0];
export const isHeritageReportKind = (k: string | null): k is HeritageReportKind => heritageReportKinds.some(x => x[0] === k);

export type HeritageReportData = {
  temple: { name: string; registryCode: string }; from: string; to: string; generatedAt: string; today: string;
  items: Valuable[]; issues: HeritageIssue[]; inspections: HeritageInspection[]; discrepancies: HeritageDiscrepancy[]; coverages: HeritageCoverage[]; incidents: HeritageIncident[]; gifts: HeritageGift[];
  occurrences: Record<string, { number: string; itemName: string; day: string; status: string }>; names: (id: string) => string; truncated?: boolean;
};
export type HeritageReport = { kind: HeritageReportKind; title: string; lead: string; columns: { label: string; num?: boolean }[]; rows: string[][]; total?: string[]; note: string; empty: string; links?: (string | undefined)[] };

const inr = (minor?: number) => minor === undefined ? 'Not recorded' : '₹' + (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const txt = (label: string) => ({ label }), num = (label: string) => ({ label, num: true });
const words = (s: string) => s.replaceAll('_', ' ').replaceAll('-', ' ');
// Hundi finds carry the count's own category (gold, foreign currency ...), not a heritage kind: named in words here so no report shows a raw code (DD-153).
const hundiFindLabels: [string, string][] = [['gold', 'Gold (hundi find)'], ['silver', 'Silver (hundi find)'], ['jewellery', 'Jewellery (hundi find)'], ['foreign_currency', 'Foreign currency (hundi find)'], ['cheque_or_instrument', 'Cheque or instrument (hundi find)'], ['other', 'Other hundi find']];
const kindWords: [string, string][] = [...heritageKindLabels, ...hundiFindLabels];
const label = (pairs: readonly (readonly [string, string])[], v?: string) => v === undefined ? 'Not recorded' : pairs.find(([k]) => k === v)?.[1] ?? words(v);
const dayOf = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
const inPeriod = (d: Pick<HeritageReportData, 'from' | 'to'>, iso?: string) => !!iso && dayOf(iso) >= d.from && dayOf(iso) <= d.to;
const regNo = (v: Valuable) => v.registerNumber ?? v.id;
const nameOfItem = (v: Valuable) => (v.heritage?.nameEn ? v.heritage.nameEn + ' · ' : '') + v.description;
const link = (v: Valuable) => '/temple/heritage/items/' + encodeURIComponent(v.id);
const known = (v: Valuable) => v.valuation?.valueMinor;
const cond = (c?: string) => c ? label(conditionLabels, c) : 'Not recorded';

export function buildHeritageReport(kind: HeritageReportKind, d: HeritageReportData): HeritageReport {
  const title = heritageReportKinds.find(k => k[0] === kind)![1];
  const base = { kind, title, note: 'Taken from the temple\'s own register. A value that has not been recorded shows as "Not recorded" and is left out of every total. Donor names and personal details do not appear. Values are the temple\'s own estimates and are never income.', empty: 'Nothing was recorded in this period.' };
  const rep = (lead: string, columns: HeritageReport['columns'], rows: string[][], extra: Partial<HeritageReport> = {}): HeritageReport => ({ ...base, lead, columns, rows, ...extra });
  const byId = new Map(d.items.map(v => [v.id, v]));
  const items = [...d.items].sort((a, b) => regNo(a).localeCompare(regNo(b)));
  const total = (list: Valuable[]) => { const vals = list.filter(v => known(v) !== undefined); return [`Total (${vals.length} valued, ${list.length - vals.length} not valued)`, '', '', '', inr(vals.reduce((s, v) => s + known(v)!, 0))]; };
  const itemLinks = (list: Valuable[]) => list.map(link);
  switch (kind) {
    case 'register':
      return rep('Every item in the register with its kind, status, custodian and recorded value.', [txt('Register number'), txt('Item'), txt('Kind'), txt('Status'), txt('Custodian'), num('Recorded value')],
        items.map(v => [regNo(v), nameOfItem(v), label(kindWords, v.heritage?.kind), words(v.status) + (v.hold ? ' (' + v.hold.kind + ')' : ''), v.custodian ? d.names(v.custodian) : 'Not recorded', inr(known(v))]),
        { links: itemLinks(items), total: ['Total of recorded values', '', '', '', '', inr(items.reduce((s, v) => s + (known(v) ?? 0), 0)) + ` (${items.filter(v => known(v) === undefined).length} not valued)`] });
    case 'category': {
      const kinds = [...new Set(items.map(v => v.heritage?.kind ?? v.category))].sort();
      return rep('The register grouped by kind, with how many items have a recorded value.', [txt('Kind'), num('Items'), num('Valued'), num('Not valued'), num('Recorded value')],
        kinds.map(k => { const l = items.filter(v => (v.heritage?.kind ?? v.category) === k); const vs = l.filter(v => known(v) !== undefined); return [label(kindWords, k), String(l.length), String(vs.length), String(l.length - vs.length), inr(vs.reduce((s, v) => s + known(v)!, 0))]; }));
    }
    case 'deity': {
      const places = [...new Set(items.map(v => v.heritage?.deity ?? 'Not recorded'))].sort();
      return rep('Items by the deity or shrine they belong to.', [txt('Deity or shrine'), txt('Item'), txt('Register number'), txt('Status')],
        places.flatMap(p => items.filter(v => (v.heritage?.deity ?? 'Not recorded') === p).map(v => [p, nameOfItem(v), regNo(v), words(v.status)])));
    }
    case 'acquisition': {
      const rows = items.filter(v => v.source || v.openingNumber).filter(v => inPeriod(d, v.recordedAt));
      return rep('How each item came into the register in the period: hundi opening, gift lot or other intake, with the receipt reference where one exists.', [txt('Register number'), txt('Item'), txt('Source'), txt('Reference'), txt('Donor'), txt('Recorded on')],
        rows.map(v => { const g = d.gifts.find(x => x.id === v.giftLine?.split(':')[0]); return [regNo(v), nameOfItem(v), v.source ? label(intakeSourceLabels, v.source.kind) : 'Hundi find', v.source?.reference ?? v.openingNumber, g ? (g.donorKind === 'anonymous' ? 'Anonymous donor' : 'Named donor') + (g.receiptRef ? ' · receipt ' + g.receiptRef : '') : 'Not recorded', dayOf(v.recordedAt)]; }), { links: itemLinks(rows) });
    }
    case 'provenance':
      return rep('Where each item came from and the first steps of its history.', [txt('Register number'), txt('Item'), txt('Origin'), txt('Recorded by'), txt('Acquired on'), num('Events')],
        items.map(v => [regNo(v), nameOfItem(v), v.source ? `${label(intakeSourceLabels, v.source.kind)} ${v.source.reference}` : `Hundi opening ${v.openingNumber}`, d.names(v.recordedBy), v.heritage?.acquiredOn ?? 'Not recorded', String((v.history ?? []).length)]), { links: itemLinks(items) });
    case 'valuation':
      return rep('The value in force for every item. Items that have not been valued are listed and left out of the total.', [txt('Register number'), txt('Item'), txt('Basis'), txt('Valued on'), txt('Valued by'), num('Value')],
        items.map(v => [regNo(v), nameOfItem(v), v.valuation?.basis ?? 'Not valued', v.valuation ? dayOf(v.valuation.at) : 'Not recorded', v.valuation ? d.names(v.valuation.by) : 'Not recorded', inr(known(v))]),
        { links: itemLinks(items), total: ['Total of recorded values', '', '', '', '', inr(items.reduce((s, v) => s + (known(v) ?? 0), 0)) + ` (${items.filter(v => known(v) === undefined).length} not valued)`] });
    case 'valuation-history': {
      const rows = items.flatMap(v => (v.valuations ?? []).filter(x => inPeriod(d, x.at)).map(x => ({ v, x })));
      return rep('Every valuation and revaluation in the period, including those that were rejected or are waiting.', [txt('Register number'), txt('Item'), txt('Kind'), txt('Status'), num('Value'), num('Previous'), txt('By'), txt('Decided by')],
        rows.map(({ v, x }) => [regNo(v), nameOfItem(v), x.kind, x.status, inr(x.valueMinor), inr(x.previousMinor), d.names(x.by), x.decidedBy ? d.names(x.decidedBy) : '—']), { links: rows.map(r => link(r.v)) });
    }
    case 'awaiting-valuation': {
      const rows = items.filter(v => !v.valuation && !['written_off', 'disposed'].includes(v.status));
      return rep('Items that have no recorded value yet.', [txt('Register number'), txt('Item'), txt('Status'), txt('Recorded on'), num('Days waiting')],
        rows.map(v => [regNo(v), nameOfItem(v), words(v.status), dayOf(v.recordedAt), String(Math.max(0, Math.round((Date.parse(d.today) - Date.parse(dayOf(v.recordedAt))) / 86400e3)))]), { links: itemLinks(rows) });
    }
    case 'custody':
      return rep('Who is accountable for every item now, and where it is.', [txt('Register number'), txt('Item'), txt('Custodian'), txt('Location'), txt('Since'), txt('Temporary custody')],
        items.filter(v => !['written_off', 'disposed'].includes(v.status)).map(v => [regNo(v), nameOfItem(v), v.custodian ? d.names(v.custodian) : 'Not yet in custody', v.location ?? 'Not recorded', v.custodyAt ? dayOf(v.custodyAt) : 'Not recorded',
          v.tempCustody ? `until ${v.tempCustody.until} (from ${d.names(v.tempCustody.from)})${v.tempCustody.until < d.today ? ' OVERDUE' : ''}` : 'No']));
    case 'handovers': {
      const rows = items.flatMap(v => (v.history ?? []).filter(e => ['received', 'transfer_requested', 'transferred', 'transfer_cancelled'].includes(e.action) && inPeriod(d, e.at)).map(e => ({ v, e })));
      return rep('Every custody step in the period: taken into custody, handed over, accepted or declined.', [txt('When'), txt('Register number'), txt('Item'), txt('Step'), txt('By'), txt('To')],
        rows.map(({ v, e }) => [dayOf(e.at), regNo(v), nameOfItem(v), words(e.action), d.names(e.by), typeof e.detail?.to === 'string' ? d.names(e.detail.to) : '—']), { links: rows.map(r => link(r.v)) });
    }
    case 'issues': {
      const rows = d.issues.filter(i => inPeriod(d, i.requestedAt));
      return rep('Ritual issues requested in the period, each tied to its scheduled ritual.', [txt('Issue'), txt('Item'), txt('Ritual'), txt('Priest'), txt('Out'), txt('Due back'), txt('Status')],
        rows.map(i => [i.number, i.registerNumber, i.occurrenceRef ? `${i.occurrenceRef} · ${d.occurrences[i.occurrenceRef]?.itemName ?? ''}` : 'Exception: ' + (i.nonRitualReason ?? 'not a ritual'), d.names(i.recipient), i.outAt.slice(0, 16).replace('T', ' '), i.dueBack.slice(0, 16).replace('T', ' '), words(i.status)]),
        { links: rows.map(i => '/temple/heritage/issues/' + i.id) });
    }
    case 'returns': {
      const rows = d.issues.filter(i => i.receipt && inPeriod(d, i.receipt.at));
      return rep('Returns received in the period, with the weight and condition recorded and any discrepancy.', [txt('Issue'), txt('Item'), txt('Received'), txt('Received by'), txt('Condition'), txt('Weight'), num('Discrepancies')],
        rows.map(i => [i.number, i.registerNumber, dayOf(i.receipt!.at), d.names(i.receipt!.by), cond(i.receipt!.condition), grams(i.receipt!.weightMilligrams), String(i.receipt!.discrepancyIds.length)]), { links: rows.map(i => '/temple/heritage/issues/' + i.id) });
    }
    case 'overdue': {
      const now = Date.parse(d.generatedAt);
      const rows = d.issues.filter(i => ['handed_over', 'issued', 'return_offered', 'lost'].includes(i.status));
      return rep('Items that are out of custody now and not yet returned. A ritual cancelled after the item went out stays here until the item is back.', [txt('Issue'), txt('Item'), txt('Priest'), txt('Due back'), txt('Status'), txt('Overdue'), txt('Ritual')],
        rows.map(i => { const o = i.occurrenceRef ? d.occurrences[i.occurrenceRef] : undefined; return [i.number, i.registerNumber, d.names(i.recipient), i.dueBack.slice(0, 16).replace('T', ' '), words(i.status), Date.parse(i.dueBack) < now ? 'Overdue' : 'No', o ? `${o.number} ${o.status === 'cancelled' ? '(ritual cancelled)' : ''}` : 'Exception']; }),
        { links: rows.map(i => '/temple/heritage/issues/' + i.id) });
    }
    case 'utilisation': {
      const groups = new Map<string, HeritageIssue[]>();
      for (const i of d.issues.filter(x => inPeriod(d, x.requestedAt))) { const k = i.occurrenceRef ? `${i.occurrenceRef} · ${d.occurrences[i.occurrenceRef]?.itemName ?? ''}` : 'Not tied to a ritual'; groups.set(k, [...(groups.get(k) ?? []), i]); }
      return rep('How many items each ritual used and how many came back.', [txt('Ritual'), num('Issues'), num('Returned'), num('Still out'), num('Rejected or cancelled')],
        [...groups].map(([k, l]) => [k, String(l.length), String(l.filter(i => i.status === 'returned').length), String(l.filter(i => ['handed_over', 'issued', 'return_offered', 'lost'].includes(i.status)).length), String(l.filter(i => ['rejected', 'cancelled'].includes(i.status)).length)]));
    }
    case 'inspections': {
      const rows = d.inspections.filter(i => inPeriod(d, i.startedAt));
      return rep('Physical inspections in the period and how far each got.', [txt('Inspection'), txt('Inspector'), txt('Started'), num('Items'), num('Present'), num('Missing'), num('Out on issue'), txt('Status')],
        rows.map(i => [i.number, d.names(i.inspector), dayOf(i.startedAt), String(i.lines.length), String(i.lines.filter(l => l.outcome === 'present').length), String(i.lines.filter(l => l.outcome === 'missing').length), String(i.lines.filter(l => l.outcome === 'out_on_issue').length), words(i.status)]),
        { links: rows.map(i => '/temple/heritage/inspections/' + i.id) });
    }
    case 'discrepancies': {
      const rows = d.discrepancies.filter(x => inPeriod(d, x.raisedAt) || x.status !== 'closed');
      return rep('Discrepancies raised in the period and every one still open, with who answers and the due day.', [txt('Discrepancy'), txt('Item'), txt('Kind'), txt('Owner'), txt('Due'), txt('Status'), txt('Escalation')],
        rows.map(x => [x.number, x.registerNumber, words(x.kind), d.names(x.owner), x.dueDay, words(x.status), x.escalation ?? '—']), { links: rows.map(x => '/temple/heritage/discrepancies/' + x.id) });
    }
    case 'missing': {
      const rows = d.incidents.filter(i => ['loss', 'theft', 'damage'].includes(i.kind));
      return rep('Items reported lost, stolen or damaged, and where each report stands. A missing item stays in the register.', [txt('Report'), txt('Item'), txt('Kind'), txt('Reported'), txt('Status'), txt('Item status now')],
        rows.map(i => [i.number, i.registerNumber, words(i.kind), dayOf(i.reportedAt) + (i.lateReport ? ' (late)' : ''), words(i.status), words(byId.get(i.valuableId)?.status ?? 'unknown')]), { links: rows.map(i => '/temple/heritage/incidents/' + i.id) });
    }
    case 'incidents': {
      const rows = d.incidents.filter(i => inPeriod(d, i.reportedAt) || i.open);
      return rep('Incident reports in the period and every one still open, with recovery and closure.', [txt('Report'), txt('Item'), txt('Kind'), txt('Status'), txt('Recovery'), txt('Closure'), txt('Police reference')],
        rows.map(i => [i.number, i.registerNumber, words(i.kind), words(i.status), i.recovery ? dayOf(i.recovery.at) + ' ' + cond(i.recovery.condition) : '—', i.closure ? words(i.closure.outcome) + ' ' + dayOf(i.closure.at) : '—', i.policeReference ?? '—']), { links: rows.map(i => '/temple/heritage/incidents/' + i.id) });
    }
    case 'restoration': {
      const rows = items.flatMap(v => (v.restorations ?? []).map(r => ({ v, r })));
      return rep('Every restoration, who authorised it, where the item is and what was done.', [txt('Restoration'), txt('Item'), txt('Kind'), txt('Status'), txt('Authorised by'), txt('Conservator'), txt('Procurement'), txt('Condition before and after')],
        rows.map(({ v, r }) => [r.number, regNo(v), r.kind, words(r.status), r.authorisation ? d.names(r.authorisation.by) : '—', r.conservator ?? 'Temple', r.procurementRef ?? '—', `${cond(r.started?.condition ?? r.conditionBefore)} → ${r.completed ? cond(r.completed.condition) : '—'}`]), { links: rows.map(x => link(x.v)) });
    }
    case 'insurance': {
      const live = new Map<string, HeritageCoverage>();
      for (const c of d.coverages.filter(c => ['bound', 'renewed'].includes(c.status) && c.endDay >= d.today)) for (const id of c.items) live.set(id, c);
      return rep('Which items are insured, under which policy and for how much, and which are not insured.', [txt('Register number'), txt('Item'), txt('Cover'), txt('Policy'), txt('Ends'), num('Recorded value')],
        items.filter(v => !['written_off', 'disposed'].includes(v.status)).map(v => { const c = live.get(v.id); return [regNo(v), nameOfItem(v), c ? c.number : 'Not insured', c?.binding?.policyReference ?? '—', c?.endDay ?? '—', inr(known(v))]; }), { links: itemLinks(items) });
    }
    case 'renewals': {
      const rows = d.coverages.filter(c => ['bound', 'renewed'].includes(c.status)).sort((a, b) => a.endDay.localeCompare(b.endDay));
      return rep('Cover that ends soon or has ended.', [txt('Cover'), txt('Insurer'), txt('Ends'), num('Days left'), num('Items'), num('Sum insured'), txt('State')],
        rows.map(c => { const left = Math.round((Date.parse(c.endDay) - Date.parse(d.today)) / 86400e3); return [c.number, c.insurerName, c.endDay, String(left), String(c.items.length), inr(c.sumInsuredMinor), left < 0 ? 'Expired' : left <= 30 ? (d.coverages.some(x => x.renewalOf === c.id && ['approved', 'bound', 'renewed'].includes(x.status)) ? 'Renewed' : 'Renewal due') : 'In force']; }), { links: rows.map(c => '/temple/heritage/coverages/' + c.id) });
    }
    case 'pending': {
      const rows: string[][] = [], links: (string | undefined)[] = [];
      for (const i of d.issues.filter(x => x.status === 'requested')) { rows.push(['Ritual issue to authorise', i.number, i.registerNumber, d.names(i.requestedBy), dayOf(i.requestedAt)]); links.push('/temple/heritage/issues/' + i.id); }
      for (const v of items.filter(x => x.pendingRevaluation)) { rows.push(['Revaluation to decide', regNo(v), nameOfItem(v), d.names((v.valuations ?? []).at(-1)?.by ?? ''), '']); links.push(link(v)); }
      for (const v of items.filter(x => x.status === 'transfer_pending')) { rows.push(['Custody transfer to accept', regNo(v), nameOfItem(v), v.pendingTransfer ? d.names(v.pendingTransfer.requestedBy) + ' → ' + d.names(v.pendingTransfer.to) : '', v.pendingTransfer ? dayOf(v.pendingTransfer.at) : '']); links.push(link(v)); }
      for (const v of items.filter(x => x.status === 'awaiting_custody')) { rows.push(['Item awaiting custody', regNo(v), nameOfItem(v), d.names(v.recordedBy), dayOf(v.recordedAt)]); links.push(link(v)); }
      for (const v of items) for (const r of v.restorations ?? []) if (r.status === 'proposed' || r.status === 'returned') { rows.push([r.status === 'proposed' ? 'Restoration to authorise' : 'Restoration to verify', r.number, nameOfItem(v), d.names(r.proposedBy), dayOf(r.proposedAt)]); links.push(link(v)); }
      for (const v of items.filter(x => x.hold?.kind === 'suspended')) { rows.push(['Suspended item to reinstate or keep', regNo(v), nameOfItem(v), d.names(v.hold!.by), dayOf(v.hold!.at)]); links.push(link(v)); }
      for (const x of d.discrepancies.filter(x => x.status !== 'closed')) { rows.push(['Discrepancy open', x.number, x.registerNumber, d.names(x.owner), x.dueDay]); links.push('/temple/heritage/discrepancies/' + x.id); }
      for (const c of d.coverages.filter(x => x.status === 'proposed')) { rows.push(['Insurance cover to approve', c.number, c.insurerName, d.names(c.proposedBy), dayOf(c.proposedAt)]); links.push('/temple/heritage/coverages/' + c.id); }
      for (const i of d.incidents.filter(x => x.open)) { rows.push(['Incident open', i.number, i.registerNumber, d.names(i.reportedBy), dayOf(i.reportedAt)]); links.push('/temple/heritage/incidents/' + i.id); }
      for (const g of d.gifts.filter(x => x.status === 'recorded')) rows.push(['Gift recorded, not yet transferred', g.number, g.lines.length + ' item(s)', d.names(g.recordedBy), dayOf(g.recordedAt)]), links.push('/temple/heritage/gifts');
      for (const i of d.issues.filter(x => x.nonRitualReason && ['requested', 'authorised', 'handed_over', 'issued'].includes(x.status))) { rows.push(['Exception: issue not tied to a ritual', i.number, i.registerNumber, d.names(i.requestedBy), i.nonRitualReason!]); links.push('/temple/heritage/issues/' + i.id); }
      return rep('Everything that waits for a person, with who raised it. Each line opens the record.', [txt('What waits'), txt('Number'), txt('Item'), txt('Raised by'), txt('Since or detail')], rows, { links });
    }
    case 'audit': {
      const rows = items.flatMap(v => (v.history ?? []).filter(e => inPeriod(d, e.at)).map(e => ({ v, e }))).sort((a, b) => a.e.at.localeCompare(b.e.at));
      return rep('Every recorded step of every item in the period, in order: who did what and when.', [txt('When'), txt('Register number'), txt('Item'), txt('Step'), txt('By')], rows.map(({ v, e }) => [e.at.slice(0, 16).replace('T', ' '), regNo(v), nameOfItem(v), words(e.action), d.names(e.by)]),
        { links: rows.map(r => link(r.v)) });
    }
  }
}

export function heritageReportCsv(r: HeritageReport, d: Pick<HeritageReportData, 'temple' | 'from' | 'to'>) {
  const q = (v: string) => '"' + (/^[=+\-@\t\r]/.test(v) ? "'" + v : v).replaceAll('"', '""') + '"';
  const lines = [[r.title, d.temple.name, d.temple.registryCode, d.from + ' to ' + d.to], r.columns.map(c => c.label), ...r.rows, ...(r.total ? [r.total] : [])];
  return '\ufeff' + lines.map(l => l.map(q).join(',')).join('\r\n') + '\r\n';
}

// Kannada titles, column heads and common words (full report names and column labels; item descriptions stay as the temple typed them).
export const heritageReportKn: Record<string, string> = {
  'Master asset register': 'ಮುಖ್ಯ ಆಸ್ತಿ ನೋಂದಣಿ', 'Register by category': 'ವರ್ಗವಾರು ನೋಂದಣಿ', 'Register by deity or shrine': 'ದೇವತೆ ಅಥವಾ ಗುಡಿಯ ಪ್ರಕಾರ ನೋಂದಣಿ', 'Gift and hundi acquisition register': 'ಕಾಣಿಕೆ ಮತ್ತು ಹುಂಡಿ ಸ್ವೀಕೃತಿ ನೋಂದಣಿ',
  'Asset provenance': 'ಆಸ್ತಿಯ ಮೂಲ', 'Current valuation register': 'ಪ್ರಸ್ತುತ ಮೌಲ್ಯ ನೋಂದಣಿ', 'Valuation history': 'ಮೌಲ್ಯಮಾಪನ ಇತಿಹಾಸ', 'Assets awaiting valuation': 'ಮೌಲ್ಯಮಾಪನ ಬಾಕಿ ಇರುವ ಆಸ್ತಿಗಳು', 'Current custody register': 'ಪ್ರಸ್ತುತ ಸುಪರ್ದಿ ನೋಂದಣಿ',
  'Custody handover history': 'ಸುಪರ್ದಿ ಹಸ್ತಾಂತರ ಇತಿಹಾಸ', 'Ritual issue register': 'ಪೂಜೆಗೆ ನೀಡಿಕೆ ನೋಂದಣಿ', 'Return register': 'ಹಿಂದಿರುಗಿಸುವಿಕೆ ನೋಂದಣಿ', 'Outstanding and overdue returns': 'ಬಾಕಿ ಮತ್ತು ತಡವಾದ ವಾಪಸಾತಿ', 'Ritual-wise utilisation': 'ಪೂಜೆವಾರು ಬಳಕೆ',
  'Physical inspection register': 'ಭೌತಿಕ ತಪಾಸಣೆ ನೋಂದಣಿ', 'Inspection discrepancy register': 'ತಪಾಸಣೆ ವ್ಯತ್ಯಾಸ ನೋಂದಣಿ', 'Missing and damaged assets': 'ಕಾಣೆಯಾದ ಮತ್ತು ಹಾನಿಗೊಂಡ ಆಸ್ತಿಗಳು', 'Incident and recovery status': 'ಘಟನೆ ಮತ್ತು ಮರುಪಡೆಯುವಿಕೆ ಸ್ಥಿತಿ',
  'Restoration register': 'ಪುನಶ್ಚೇತನ ನೋಂದಣಿ', 'Insurance coverage register': 'ವಿಮೆ ರಕ್ಷಣೆ ನೋಂದಣಿ', 'Insurance renewal and expiry': 'ವಿಮೆ ನವೀಕರಣ ಮತ್ತು ಮುಕ್ತಾಯ', 'Pending authorisations and exceptions': 'ಬಾಕಿ ಅನುಮೋದನೆಗಳು ಮತ್ತು ವಿನಾಯಿತಿಗಳು', 'Asset transaction and audit history': 'ಆಸ್ತಿ ವಹಿವಾಟು ಮತ್ತು ಲೆಕ್ಕಪರಿಶೋಧನೆ ಇತಿಹಾಸ',
  'Register number': 'ನೋಂದಣಿ ಸಂಖ್ಯೆ', 'Item': 'ವಸ್ತು', 'Kind': 'ವಿಧ', 'Status': 'ಸ್ಥಿತಿ', 'Custodian': 'ಸುಪರ್ದಿದಾರ', 'Recorded value': 'ದಾಖಲಾದ ಮೌಲ್ಯ', 'Items': 'ವಸ್ತುಗಳು', 'Valued': 'ಮೌಲ್ಯಮಾಪನವಾದವು', 'Not valued': 'ಮೌಲ್ಯಮಾಪನವಾಗಿಲ್ಲ',
  'Deity or shrine': 'ದೇವತೆ ಅಥವಾ ಗುಡಿ', 'Source': 'ಮೂಲ', 'Reference': 'ಉಲ್ಲೇಖ', 'Donor': 'ದಾನಿ', 'Recorded on': 'ದಾಖಲಾದ ದಿನ', 'Origin': 'ಮೂಲ', 'Recorded by': 'ದಾಖಲಿಸಿದವರು', 'Acquired on': 'ಪಡೆದ ದಿನ', 'Events': 'ಘಟನೆಗಳು',
  'Basis': 'ಆಧಾರ', 'Valued on': 'ಮೌಲ್ಯಮಾಪನ ದಿನ', 'Valued by': 'ಮೌಲ್ಯಮಾಪಕ', 'Value': 'ಮೌಲ್ಯ', 'Previous': 'ಹಿಂದಿನದು', 'By': 'ಮಾಡಿದವರು', 'Decided by': 'ನಿರ್ಧರಿಸಿದವರು', 'Days waiting': 'ಕಾಯುತ್ತಿರುವ ದಿನಗಳು', 'Location': 'ಸ್ಥಳ', 'Since': 'ಇಂದಿನಿಂದ',
  'Temporary custody': 'ತಾತ್ಕಾಲಿಕ ಸುಪರ್ದಿ', 'When': 'ಯಾವಾಗ', 'Step': 'ಹಂತ', 'To': 'ಇವರಿಗೆ', 'Issue': 'ನೀಡಿಕೆ', 'Ritual': 'ಪೂಜೆ', 'Priest': 'ಅರ್ಚಕ', 'Out': 'ಹೊರಗೆ', 'Due back': 'ವಾಪಸ್ ಬರಬೇಕು', 'Received': 'ಸ್ವೀಕರಿಸಿದ್ದು',
  'Received by': 'ಸ್ವೀಕರಿಸಿದವರು', 'Condition': 'ಸ್ಥಿತಿ', 'Weight': 'ತೂಕ', 'Discrepancies': 'ವ್ಯತ್ಯಾಸಗಳು', 'Overdue': 'ತಡವಾಗಿದೆ', 'Issues': 'ನೀಡಿಕೆಗಳು', 'Returned': 'ಹಿಂದಿರುಗಿದ್ದು', 'Still out': 'ಇನ್ನೂ ಹೊರಗೆ', 'Rejected or cancelled': 'ತಿರಸ್ಕೃತ ಅಥವಾ ರದ್ದು',
  'Inspection': 'ತಪಾಸಣೆ', 'Inspector': 'ತಪಾಸಕ', 'Started': 'ಆರಂಭ', 'Present': 'ಇದೆ', 'Missing': 'ಕಾಣೆ', 'Out on issue': 'ನೀಡಿಕೆಯಲ್ಲಿ', 'Discrepancy': 'ವ್ಯತ್ಯಾಸ', 'Owner': 'ಜವಾಬ್ದಾರರು', 'Due': 'ಗಡುವು', 'Escalation': 'ಮೇಲ್ಮಟ್ಟಕ್ಕೆ',
  'Report': 'ವರದಿ', 'Reported': 'ವರದಿಯಾದದ್ದು', 'Item status now': 'ವಸ್ತುವಿನ ಈಗಿನ ಸ್ಥಿತಿ', 'Recovery': 'ಮರುಪಡೆಯುವಿಕೆ', 'Closure': 'ಮುಕ್ತಾಯ', 'Police reference': 'ಪೊಲೀಸ್ ಉಲ್ಲೇಖ', 'Restoration': 'ಪುನಶ್ಚೇತನ', 'Authorised by': 'ಅನುಮೋದಿಸಿದವರು',
  'Conservator': 'ಸಂರಕ್ಷಕ', 'Procurement': 'ಖರೀದಿ', 'Condition before and after': 'ಮೊದಲು ಮತ್ತು ನಂತರದ ಸ್ಥಿತಿ', 'Cover': 'ವಿಮೆ', 'Policy': 'ಪಾಲಿಸಿ', 'Ends': 'ಮುಕ್ತಾಯ', 'Insurer': 'ವಿಮಾದಾರ', 'Days left': 'ಉಳಿದ ದಿನಗಳು', 'Sum insured': 'ವಿಮಾ ಮೊತ್ತ', 'State': 'ಸ್ಥಿತಿ',
  'What waits': 'ಬಾಕಿ ಇರುವುದು', 'Number': 'ಸಂಖ್ಯೆ', 'Raised by': 'ಎತ್ತಿದವರು', 'Since or detail': 'ಇಂದಿನಿಂದ ಅಥವಾ ವಿವರ', 'Not recorded': 'ದಾಖಲಾಗಿಲ್ಲ', 'Not insured': 'ವಿಮೆ ಇಲ್ಲ', 'Not valued yet': 'ಇನ್ನೂ ಮೌಲ್ಯಮಾಪನವಾಗಿಲ್ಲ', 'Anonymous donor': 'ಅನಾಮಧೇಯ ದಾನಿ', 'Named donor': 'ಹೆಸರಿಸಿದ ದಾನಿ',
  'in custody': 'ಸುಪರ್ದಿಯಲ್ಲಿ', 'awaiting custody': 'ಸುಪರ್ದಿ ಬಾಕಿ', 'issued': 'ನೀಡಲಾಗಿದೆ', 'lost': 'ಕಾಣೆ', 'written off': 'ಬರೆದು ತೆಗೆಯಲಾಗಿದೆ', 'transfer pending': 'ವರ್ಗಾವಣೆ ಬಾಕಿ', 'returned': 'ಹಿಂದಿರುಗಿದೆ', 'requested': 'ಕೋರಲಾಗಿದೆ', 'authorised': 'ಅನುಮೋದಿತ',
  'open': 'ಮುಕ್ತ', 'closed': 'ಮುಚ್ಚಲಾಗಿದೆ', 'Overdue ': 'ತಡ', 'No': 'ಇಲ್ಲ', 'Expired': 'ಮುಕ್ತಾಯವಾಗಿದೆ', 'Renewal due': 'ನವೀಕರಣ ಬಾಕಿ', 'Renewed': 'ನವೀಕರಿಸಲಾಗಿದೆ', 'In force': 'ಜಾರಿಯಲ್ಲಿದೆ', 'Not yet in custody': 'ಇನ್ನೂ ಸುಪರ್ದಿಯಲ್ಲಿಲ್ಲ',
  // Common status words in the rows (DD-152), so a Kannada report does not show English status words beside Kannada headings. Free text (places, names, item descriptions) stays as entered.
  'received': 'ಸ್ವೀಕರಿಸಲಾಗಿದೆ', 'recovered': 'ಮರುಪಡೆಯಲಾಗಿದೆ', 'loss': 'ನಷ್ಟ', 'theft': 'ಕಳ್ಳತನ', 'damage': 'ಹಾನಿ', 'proposed': 'ಪ್ರಸ್ತಾಪಿಸಲಾಗಿದೆ', 'approved': 'ಅನುಮೋದಿಸಲಾಗಿದೆ', 'bound': 'ಜಾರಿಗೆ ಬಂದಿದೆ', 'renewed': 'ನವೀಕರಿಸಲಾಗಿದೆ',
  'verified': 'ಪರಿಶೀಲಿಸಲಾಗಿದೆ', 'in progress': 'ಪ್ರಗತಿಯಲ್ಲಿದೆ', 'suspended': 'ತಡೆಹಿಡಿಯಲಾಗಿದೆ', 'reinstated': 'ಮರುಸ್ಥಾಪಿಸಲಾಗಿದೆ', 'handed over': 'ಹಸ್ತಾಂತರಿಸಲಾಗಿದೆ', 'acknowledged': 'ಒಪ್ಪಿಕೊಳ್ಳಲಾಗಿದೆ', 'rejected': 'ತಿರಸ್ಕರಿಸಲಾಗಿದೆ', 'cancelled': 'ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ',
  'external': 'ಹೊರಗಿನ', 'internal': 'ಒಳಗಿನ', 'reported': 'ವರದಿಯಾಗಿದೆ', 'investigating': 'ತನಿಖೆಯಲ್ಲಿದೆ', 'repaired': 'ದುರಸ್ತಿಯಾಗಿದೆ',
  'Gold (hundi find)': 'ಚಿನ್ನ (ಹುಂಡಿಯಲ್ಲಿ ಸಿಕ್ಕಿದ್ದು)', 'Silver (hundi find)': 'ಬೆಳ್ಳಿ (ಹುಂಡಿಯಲ್ಲಿ ಸಿಕ್ಕಿದ್ದು)', 'Jewellery (hundi find)': 'ಆಭರಣ (ಹುಂಡಿಯಲ್ಲಿ ಸಿಕ್ಕಿದ್ದು)', 'Foreign currency (hundi find)': 'ವಿದೇಶಿ ಕರೆನ್ಸಿ (ಹುಂಡಿಯಲ್ಲಿ ಸಿಕ್ಕಿದ್ದು)', 'Cheque or instrument (hundi find)': 'ಚೆಕ್ ಅಥವಾ ಪತ್ರ (ಹುಂಡಿಯಲ್ಲಿ ಸಿಕ್ಕಿದ್ದು)', 'Other hundi find': 'ಹುಂಡಿಯಲ್ಲಿ ಸಿಕ್ಕ ಇತರ ವಸ್ತು',
  'transfer requested': 'ವರ್ಗಾವಣೆ ಕೋರಲಾಗಿದೆ', 'transferred': 'ವರ್ಗಾಯಿಸಲಾಗಿದೆ', 'intake recorded': 'ದಾಖಲಿಸಲಾಗಿದೆ', 'valued': 'ಮೌಲ್ಯಮಾಪನ ಮಾಡಲಾಗಿದೆ', 'issue handed over': 'ನೀಡಿಕೆ ಹಸ್ತಾಂತರಿಸಲಾಗಿದೆ', 'issue acknowledged': 'ನೀಡಿಕೆ ಒಪ್ಪಿಕೊಳ್ಳಲಾಗಿದೆ',
  'issue return offered': 'ಹಿಂದಿರುಗಿಸಲು ಮುಂದಾಗಲಾಗಿದೆ', 'issue returned': 'ನೀಡಿಕೆ ಹಿಂದಿರುಗಿದೆ', 'asset suspended': 'ವಸ್ತು ತಡೆಹಿಡಿಯಲಾಗಿದೆ', 'asset reinstated': 'ವಸ್ತು ಮರುಸ್ಥಾಪಿಸಲಾಗಿದೆ', 'incident reported': 'ಘಟನೆ ವರದಿಯಾಗಿದೆ', 'incident recovered': 'ಘಟನೆ: ಮರುಪಡೆಯಲಾಗಿದೆ',
  'restoration proposed': 'ಪುನಶ್ಚೇತನ ಪ್ರಸ್ತಾಪ', 'restoration authorised': 'ಪುನಶ್ಚೇತನ ಅನುಮೋದನೆ', 'restoration in progress': 'ಪುನಶ್ಚೇತನ ಪ್ರಗತಿಯಲ್ಲಿದೆ', 'restoration returned': 'ಪುನಶ್ಚೇತನದ ನಂತರ ಹಿಂದಿರುಗಿದೆ', 'restoration verified': 'ಪುನಶ್ಚೇತನ ಪರಿಶೀಲನೆ',
  // Kind and material labels (DD-149): the register's own category names, so a Kannada report is not half English.
  'Deity ornament (abharana)': 'ದೇವರ ಆಭರಣ', 'Ritual vessel or lamp': 'ಪೂಜಾ ಪಾತ್ರೆ ಅಥವಾ ದೀಪ', 'Crown, kavacha or armour': 'ಕಿರೀಟ, ಕವಚ ಅಥವಾ ಕವಚಾಭರಣ', 'Coin or medal': 'ನಾಣ್ಯ ಅಥವಾ ಪದಕ', 'Heritage artefact': 'ಪಾರಂಪರಿಕ ವಸ್ತು',
  'Heritage textile': 'ಪಾರಂಪರಿಕ ವಸ್ತ್ರ', 'Idol or heritage sculpture': 'ವಿಗ್ರಹ ಅಥವಾ ಪಾರಂಪರಿಕ ಶಿಲ್ಪ', 'Historical manuscript': 'ಐತಿಹಾಸಿಕ ಹಸ್ತಪ್ರತಿ', 'Historical document or record': 'ಐತಿಹಾಸಿಕ ದಾಖಲೆ', 'Other valuable': 'ಇತರ ಮೌಲ್ಯಯುತ ವಸ್ತು',
  'Item awaiting custody': 'ಸುಪರ್ದಿ ಬಾಕಿ ಇರುವ ವಸ್ತು', 'Incident open': 'ಘಟನೆ ಮುಕ್ತ', 'Ritual issue to authorise': 'ಅನುಮತಿ ಬೇಕಾದ ಪೂಜಾ ನೀಡಿಕೆ', 'Restoration to authorise': 'ಅನುಮತಿ ಬೇಕಾದ ಪುನಶ್ಚೇತನ', 'Restoration to verify': 'ಪರಿಶೀಲನೆ ಬೇಕಾದ ಪುನಶ್ಚೇತನ',
  'Revaluation to decide': 'ತೀರ್ಮಾನಿಸಬೇಕಾದ ಮರುಮೌಲ್ಯಮಾಪನ', 'Custody transfer to accept': 'ಸ್ವೀಕರಿಸಬೇಕಾದ ಸುಪರ್ದಿ ವರ್ಗಾವಣೆ', 'Discrepancy open': 'ವ್ಯತ್ಯಾಸ ಮುಕ್ತ', 'Exception: issue not tied to a ritual': 'ವಿನಾಯಿತಿ: ಪೂಜೆಗೆ ಸಂಬಂಧಿಸದ ನೀಡಿಕೆ',
  'Suspended item to reinstate or keep': 'ಮರುಸ್ಥಾಪಿಸಬೇಕಾದ ಅಥವಾ ತಡೆಹಿಡಿದ ವಸ್ತು', 'Insurance cover to approve': 'ಅನುಮೋದಿಸಬೇಕಾದ ವಿಮೆ', 'Gift recorded, not yet transferred': 'ದಾಖಲಾದ ಕೊಡುಗೆ, ಇನ್ನೂ ವರ್ಗಾವಣೆಯಾಗಿಲ್ಲ', 'A staff member': 'ಒಬ್ಬ ಸಿಬ್ಬಂದಿ',
};
const knOf = (s: string) => heritageReportKn[s] ?? s;
export function translateHeritageReport(r: HeritageReport): HeritageReport {
  return { ...r, title: knOf(r.title), columns: r.columns.map(c => ({ ...c, label: knOf(c.label) })), rows: r.rows.map(row => row.map(knOf)), ...(r.total ? { total: r.total.map(knOf) } : {}),
    lead: 'ಈ ವರದಿಯು ದೇವಾಲಯದ ಸ್ವಂತ ನೋಂದಣಿ ಮತ್ತು ದಾಖಲೆಗಳಿಂದ ತಯಾರಾಗಿದೆ.', note: 'ದಾಖಲಾಗದ ಮೌಲ್ಯವನ್ನು "ದಾಖಲಾಗಿಲ್ಲ" ಎಂದು ತೋರಿಸಲಾಗಿದೆ ಮತ್ತು ಒಟ್ಟು ಮೊತ್ತಗಳಲ್ಲಿ ಸೇರಿಸಿಲ್ಲ. ದಾನಿಗಳ ಹೆಸರುಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುವುದಿಲ್ಲ. ಮೌಲ್ಯಗಳು ದೇವಾಲಯದ ಅಂದಾಜು ಮಾತ್ರ; ಅವು ಆದಾಯವಲ್ಲ.', empty: 'ಈ ಅವಧಿಯಲ್ಲಿ ಏನೂ ದಾಖಲಾಗಿಲ್ಲ.' };
}

// ---- dashboards ----------------------------------------------------------------------------------------------------------------------------
export type HeritageDash = { id: string; name: string; total: number; valuedMinor: number; notValued: number; issuedOut: number; overdueReturns: number; pendingHandovers: number; unresolvedDiscrepancies: number; upcomingInspections: number;
  insuranceExpiring: number; pendingApprovals: number; overdueInspections: number; seriousIncidents: number; escalated: number; onHold: number; inRestoration: number;
  exceptions: { text: string; who: string; next: string; link?: string }[] };
export function buildHeritageDash(d: HeritageReportData, inspectionIntervalDays = 90): HeritageDash {
  const live = d.items.filter(v => !['written_off', 'disposed'].includes(v.status));
  const now = Date.parse(d.generatedAt);
  const outIssues = d.issues.filter(i => ['handed_over', 'issued', 'return_offered', 'lost'].includes(i.status));
  const overdue = outIssues.filter(i => Date.parse(i.dueBack) < now).length;
  const handovers = live.filter(v => v.status === 'transfer_pending' || v.status === 'awaiting_custody').length;
  const openDisc = d.discrepancies.filter(x => x.status !== 'closed').length;
  const lastInspected = (v: Valuable) => v.lastInspectedAt ? dayOf(v.lastInspectedAt) : dayOf(v.recordedAt);
  const dueFor = (v: Valuable) => new Date(Date.parse(lastInspected(v)) + inspectionIntervalDays * 86400e3).toISOString().slice(0, 10);
  const overdueInsp = live.filter(v => v.status !== 'awaiting_custody' && dueFor(v) < d.today).length;
  const upcomingInsp = live.filter(v => v.status !== 'awaiting_custody' && dueFor(v) >= d.today && dueFor(v) <= new Date(Date.parse(d.today) + 30 * 86400e3).toISOString().slice(0, 10)).length;
  const expiring = d.coverages.filter(c => ['bound', 'renewed'].includes(c.status) && c.endDay <= new Date(Date.parse(d.today) + 30 * 86400e3).toISOString().slice(0, 10)).length;
  const approvals = d.issues.filter(i => i.status === 'requested').length + live.filter(v => v.pendingRevaluation).length + d.coverages.filter(c => c.status === 'proposed').length
    + live.reduce((s, v) => s + (v.restorations ?? []).filter(r => r.status === 'proposed').length, 0);
  const serious = d.incidents.filter(i => i.open && ['loss', 'theft'].includes(i.kind)).length;
  const escalated = d.discrepancies.filter(x => x.status !== 'closed' && x.escalation).length;
  const ex: HeritageDash['exceptions'] = [];
  if (overdue) ex.push({ text: `${overdue} item(s) are overdue for return`, who: 'Custodian', next: 'Chase the priest and record the return', link: '/temple/heritage/rituals' });
  const tempOverdue = live.filter(v => v.tempCustody && v.tempCustody.until < d.today).length;   // DD-150: a temporary custody past its end day is a visible exception
  if (tempOverdue) ex.push({ text: `${tempOverdue} item(s) are in temporary custody past their end day`, who: 'Custodian', next: 'Return the item to its custodian by a governed transfer', link: '/temple/heritage/custody' });
  if (approvals) ex.push({ text: `${approvals} decision(s) wait for the Executive Officer or the authoriser`, who: 'Authoriser', next: 'Decide on the Today page', link: '/temple/heritage' });
  if (serious) ex.push({ text: `${serious} loss or theft report(s) are open`, who: 'Executive Officer', next: 'Investigate and close or escalate', link: '/temple/heritage/incidents' });
  if (openDisc) ex.push({ text: `${openDisc} inspection discrepancy(ies) are unresolved`, who: 'Discrepancy owner', next: 'Respond and decide', link: '/temple/heritage/incidents' });
  if (d.items.filter(v => !v.valuation && !['written_off', 'disposed'].includes(v.status)).length) ex.push({ text: `${d.items.filter(v => !v.valuation).length} item(s) have no recorded value`, who: 'Asset valuer', next: 'Record a value', link: '/temple/heritage/valuation' });
  if (overdueInsp) ex.push({ text: `${overdueInsp} item(s) are overdue for inspection`, who: 'Inspector', next: 'Start an inspection', link: '/temple/heritage/inspections' });
  if (expiring) ex.push({ text: `${expiring} insurance cover(s) end within 30 days`, who: 'Accountant', next: 'Renew the cover', link: '/temple/heritage/insurance' });
  return { id: d.temple.registryCode, name: d.temple.name, total: live.length, valuedMinor: live.reduce((s, v) => s + (known(v) ?? 0), 0), notValued: live.filter(v => known(v) === undefined).length, issuedOut: outIssues.length, overdueReturns: overdue,
    pendingHandovers: handovers, unresolvedDiscrepancies: openDisc, upcomingInspections: upcomingInsp, insuranceExpiring: expiring, pendingApprovals: approvals, overdueInspections: overdueInsp, seriousIncidents: serious, escalated,
    onHold: live.filter(v => v.hold?.kind === 'suspended').length, inRestoration: live.filter(v => v.hold?.kind === 'restoration').length, exceptions: ex };
}
export function heritageDashHtml(temples: HeritageDash[], level: 'temple' | 'jurisdiction'): string {
  return temples.map(t => `<section class="card" data-heritage-dash="${escapeHtml(t.id)}"><h2>${escapeHtml(t.name)}</h2><dl class="facts"><dt>Registered items</dt><dd data-heritage-total>${t.total}</dd>` +
    `<dt>Recorded value (known values only)</dt><dd data-heritage-value>${escapeHtml(inr(t.valuedMinor))}</dd><dt>Items with no recorded value</dt><dd data-heritage-unvalued>${t.notValued}</dd>` +
    `<dt>Out for rituals</dt><dd data-heritage-out>${t.issuedOut}</dd><dt>Overdue returns</dt><dd data-heritage-overdue>${t.overdueReturns}</dd><dt>Pending handovers</dt><dd>${t.pendingHandovers}</dd>` +
    `<dt>Unresolved discrepancies</dt><dd data-heritage-discrepancies>${t.unresolvedDiscrepancies}</dd><dt>Overdue inspections</dt><dd>${t.overdueInspections}</dd><dt>Inspections due in 30 days</dt><dd>${t.upcomingInspections}</dd>` +
    `<dt>Insurance ending in 30 days</dt><dd>${t.insuranceExpiring}</dd><dt>Decisions waiting</dt><dd data-heritage-waiting>${t.pendingApprovals}</dd><dt>Open loss or theft reports</dt><dd data-heritage-serious>${t.seriousIncidents}</dd>` +
    `<dt>Escalated discrepancies</dt><dd>${t.escalated}</dd><dt>Suspended or in restoration</dt><dd>${t.onHold} / ${t.inRestoration}</dd></dl>` +
    (t.exceptions.length ? `<h3>Needs a person</h3><ul data-heritage-exceptions>${t.exceptions.map(x => `<li>${x.link && level === 'temple' ? `<a href="${escapeHtml(x.link)}">${escapeHtml(x.text)}</a>` : escapeHtml(x.text)} <span class="muted">· ${escapeHtml(x.who)}: ${escapeHtml(x.next)}</span></li>`).join('')}</ul>` : '<p class="muted">Nothing needs attention.</p>') +
    '</section>').join('');
}

// ---- the service: temple staff read their own temple; the District Commissioner reads dashboards for temples in the district (counts and values only) ----
export function makeHeritageReports(ctx: HeritageContext) {
  const { store, hosp, operation, event, refuse, gate } = ctx;
  async function load(t: TempleRecord, at: Date, from: string, to: string, names: (id: string) => string): Promise<HeritageReportData> {
    const [items, issues, inspections, discrepancies, coverages, incidents, gifts] = await Promise.all([store.find('valuables', { institution: t.id }, 20000), store.find('heritageIssues', { institution: t.id }, 20000),
      store.find('heritageInspections', { institution: t.id }, 5000), store.find('heritageDiscrepancies', { institution: t.id }, 20000), store.find('heritageCoverages', { institution: t.id }, 5000),
      store.find('heritageIncidents', { institution: t.id }, 5000), store.find('heritageGifts', { institution: t.id }, 5000)]);
    const occurrences: HeritageReportData['occurrences'] = {};
    for (const n of new Set(issues.map(i => i.occurrenceRef).filter((x): x is string => !!x))) { const o = (await hosp.find('ritualOccurrences', { institution: t.id, number: n }, 1))[0]; if (o) occurrences[n] = { number: o.number, itemName: o.itemName, day: o.day, status: o.status }; }
    return { temple: { name: t.name, registryCode: t.registryCode }, from, to, generatedAt: at.toISOString(), today: istDay(at), items, issues, inspections, discrepancies, coverages, incidents, gifts, occurrences, names, truncated: items.length >= 20000 };
  }
  async function ownTemple(op: Parameters<typeof operation>[1] extends never ? never : Awaited<ReturnType<typeof operation>>) {
    const a = op.actor.assignment;
    const temple = a?.institution && assignmentWorkspace(a.role) === 'temple' ? await ctx.options.registry.temple(a.institution) : null;
    if (!temple) return refuse(op, a ? 'temple_only' : 'assignment_required', 403);
    const place = { id: temple.id, jurisdiction: temple.jurisdiction };
    if (!ctx.reader(op, place)) return refuse(op, 'permission_denied', 403, place, temple.id);
    return { temple, place };
  }
  const nameMap = async (session: string, institution: string) => {
    const holders = await ctx.access.roleHolders?.(session, institution, ['executive-officer', 'asset-custodian', 'asset-valuer', 'finance-approver', 'appointed-administrator', 'heritage-administrator', 'ritual-worker', 'ritual-lead', 'module-supervisor', 'accountant']).catch(() => undefined);
    const people = new Map<string, string>();
    for (const list of Object.values(holders ?? {})) for (const h of list) { if (h.personId) people.set(h.personId, h.name); if (h.login) people.set(h.login, h.name); }
    return (id: string) => people.get(id) ?? (id.startsWith('system:') ? 'System' : id ? 'A staff member' : '—');
  };
  return {
    async report(session: string, kind: HeritageReportKind, from: string, to: string) {
      const op = await operation(session, 'reports.heritage.read');
      const own = await ownTemple(op);
      const names = await nameMap(session, own.temple.id);
      const data = await load(own.temple, op.at, from, to, names);
      const report = buildHeritageReport(kind, data);
      await store.record(event(op, 'allowed', own.place, own.temple.id, { module: 'heritage', kind, from, to, rows: report.rows.length }));
      return { report, data, by: names(op.actor.personId) };
    },
    async dashboard(session: string) {
      const op = await operation(session, 'reports.heritage.dashboard');
      const a = op.actor.assignment, today = istDay(op.at);
      if (a && assignmentWorkspace(a.role) === 'ministry') {
        const perms = grantedPermissions(a);
        if (!perms.some(p => ['oversight.state.read', 'oversight.jurisdiction.read', 'finance.oversight.read', 'registry.approve'].includes(p)) || !ctx.options.registry.list) return refuse(op, 'permission_denied', 403);
        const scope: RegistryScope = { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) };
        const lines: HeritageDash[] = [];
        for (const t of (await ctx.options.registry.list(scope)).filter(t => t.stateScope === scope.stateScope && (!scope.jurisdiction || scope.jurisdiction === t.jurisdiction))) {
          if (await ctx.moduleState(t.id) !== 'active') continue;
          lines.push(buildHeritageDash(await load(t, op.at, today, today, id => id ? 'A staff member' : '—'), (await ctx.settingsOf(t)).settings.inspectionIntervalDays));
        }
        await store.record(event(op, 'allowed', { id: a.institution ?? 'ministry', jurisdiction: a.jurisdiction } as never, a.institution ?? 'ministry', { module: 'heritage', dashboard: 'jurisdiction', temples: lines.length }));
        return { level: 'jurisdiction' as const, today, generatedAt: op.at.toISOString(), temples: lines.map(l => ({ ...l, exceptions: l.exceptions.map(x => ({ ...x, link: undefined })) })) };
      }
      const own = await ownTemple(op);
      await gate(op, own.temple.id).catch(() => undefined);
      await store.record(event(op, 'allowed', own.place, own.temple.id, { module: 'heritage', dashboard: 'temple' }));
      return { level: 'temple' as const, today, generatedAt: op.at.toISOString(), temples: [buildHeritageDash(await load(own.temple, op.at, today, today, await nameMap(session, own.temple.id)), (await ctx.settingsOf(own.temple)).settings.inspectionIntervalDays)] };
    },
  };
}
export type HeritageReports = ReturnType<typeof makeHeritageReports>;
