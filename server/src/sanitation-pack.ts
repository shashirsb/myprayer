// Phase 10 (Red Team): the cleanliness reports, the Executive Officer's dashboard and the District Commissioner's counts. Read only; own temple only (a Ministry reader sees the
// temples of their district and only counts, never a person's name or a devotee's report text). Ten new reports sit beside the older rounds report (SN-9) and the places-that-keep-failing
// report (Phase insights): devotee reports, attendance, handovers, material requests, PPE by individual, waste streams, drinking water, pests, hazards, contractor payments.
// Every report has a period, a CSV and an A4 print in English or Kannada. Kannada text here is draft until the department confirms it.
import { assignmentWorkspace, grantedPermissions } from './roles.ts';
import { escapeHtml } from './drawer.ts';
import type { FundAccess } from './fund-core.ts';
import { addDays, hospitalityCore, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityStore, MaterialRequest, SanitationInvoice, SanitationRecord, SanitationReport, SanitationShift, SanitationRound, SanitationAction } from './hospitality-store.ts';
import { toCsv } from './ritual-ops.ts';
import { reportCategoryLabels, sanitationPolicy } from './sanitation-policy.ts';
import type { makeSanitation } from './sanitation.ts';
import { istDay } from './settlement.ts';

type Ctx = ReturnType<typeof makeSanitation>['ctx'];
const P = sanitationPolicy.permissions;
export const packKinds = [['dashboard', 'Cleanliness today'], ['rounds', 'Rounds and inspections'], ['public', 'Devotee reports'], ['attendance', 'Attendance and shifts'], ['handover', 'Handovers and absences'],
  ['materials', 'Cleaning material requests'], ['ppe', 'Protective equipment by person'], ['waste', 'Waste streams'], ['water', 'Drinking-water tests'], ['pest', 'Pest control'], ['hazard', 'Hazards'],
  ['contractors', 'Contractor invoices and payments']] as const;
export type PackKind = typeof packKinds[number][0];
export const isPackKind = (k: string | null): k is PackKind => packKinds.some(x => x[0] === k);
export const packKn: Record<string, string> = { 'Cleanliness today': 'ಇಂದಿನ ಸ್ವಚ್ಛತೆ', 'Rounds and inspections': 'ಸುತ್ತುಗಳು ಮತ್ತು ತಪಾಸಣೆ', 'Devotee reports': 'ಭಕ್ತರ ದೂರುಗಳು', 'Attendance and shifts': 'ಹಾಜರಾತಿ ಮತ್ತು ಪಾಳಿಗಳು',
  'Handovers and absences': 'ಹಸ್ತಾಂತರ ಮತ್ತು ಗೈರುಹಾಜರಿ', 'Cleaning material requests': 'ಸ್ವಚ್ಛತಾ ಸಾಮಗ್ರಿ ಕೋರಿಕೆಗಳು', 'Protective equipment by person': 'ವ್ಯಕ್ತಿಗೆ ರಕ್ಷಣಾ ಸಾಧನ', 'Waste streams': 'ತ್ಯಾಜ್ಯ ವರ್ಗಗಳು',
  'Drinking-water tests': 'ಕುಡಿಯುವ ನೀರಿನ ಪರೀಕ್ಷೆ', 'Pest control': 'ಕೀಟ ನಿಯಂತ್ರಣ', 'Hazards': 'ಅಪಾಯಗಳು', 'Contractor invoices and payments': 'ಗುತ್ತಿಗೆದಾರರ ಬಿಲ್ ಮತ್ತು ಪಾವತಿ',
  'Area': 'ಸ್ಥಳ', 'Rounds': 'ಸುತ್ತುಗಳು', 'Submitted': 'ಸಲ್ಲಿಸಿದ', 'Missed': 'ತಪ್ಪಿದ', 'Passed first time': 'ಮೊದಲ ಬಾರಿ ಉತ್ತೀರ್ಣ', 'Fixes open': 'ಬಾಕಿ ಸರಿಪಡಿಕೆ', 'Reference': 'ಉಲ್ಲೇಖ', 'What': 'ವಿಷಯ', 'Received': 'ಸ್ವೀಕೃತ',
  'Attendant': 'ಸಿಬ್ಬಂದಿ', 'Day': 'ದಿನ', 'Status': 'ಸ್ಥಿತಿ', 'Stream': 'ವರ್ಗ', 'Quantity (kg)': 'ಪ್ರಮಾಣ (ಕೆ.ಜಿ.)', 'Kind': 'ಪ್ರಕಾರ', 'Result': 'ಫಲಿತಾಂಶ', 'Item': 'ವಸ್ತು', 'Issued': 'ನೀಡಿದ', 'Used': 'ಬಳಸಿದ', 'Returned': 'ಹಿಂತಿರುಗಿಸಿದ',
  'Wasted': 'ವ್ಯರ್ಥ', 'Invoice': 'ಬಿಲ್', 'Amount (₹)': 'ಮೊತ್ತ (₹)', 'Count': 'ಸಂಖ್ಯೆ', 'Measure': 'ಅಳತೆ', 'Who acts': 'ಯಾರು ಕ್ರಮ ಕೈಗೊಳ್ಳುತ್ತಾರೆ', 'Sanitation supervisor': 'ಸ್ವಚ್ಛತಾ ಮೇಲ್ವಿಚಾರಕ', 'Storekeeper': 'ಭಂಡಾರ ಪಾಲಕ', 'Executive Officer': 'ಕಾರ್ಯನಿರ್ವಹಣಾಧಿಕಾರಿ',
  'Rounds today': 'ಇಂದಿನ ಸುತ್ತುಗಳು', 'Rounds submitted today': 'ಇಂದು ಸಲ್ಲಿಸಿದ ಸುತ್ತುಗಳು', 'Rounds overdue (not recorded)': 'ಮಿತಿ ಮೀರಿದ ಸುತ್ತುಗಳು (ದಾಖಲಾಗಿಲ್ಲ)', 'Inspections waiting': 'ಬಾಕಿ ಇರುವ ತಪಾಸಣೆಗಳು',
  'Unfinished shifts': 'ಮುಗಿಯದ ಪಾಳಿಗಳು', 'Absent attendants today': 'ಇಂದು ಗೈರುಹಾಜರಾದ ಸಿಬ್ಬಂದಿ', 'Devotee reports open': 'ಬಾಕಿ ಇರುವ ಭಕ್ತರ ವರದಿಗಳು',
  'Water points restricted': 'ನಿರ್ಬಂಧಿತ ನೀರಿನ ಸ್ಥಳಗಳು', 'Open pest problems': 'ಬಾಕಿ ಇರುವ ಕೀಟ ಸಮಸ್ಯೆಗಳು', 'Open hazards': 'ಬಾಕಿ ಇರುವ ಅಪಾಯಗಳು', 'Areas blocked for manual cleaning': 'ಕೈಯಿಂದ ಸ್ವಚ್ಛಗೊಳಿಸಲು ತಡೆಹಿಡಿದ ಸ್ಥಳಗಳು',
  'Material requests waiting for Stores': 'ಭಂಡಾರದ ನಿರೀಕ್ಷೆಯಲ್ಲಿರುವ ಸಾಮಗ್ರಿ ಕೋರಿಕೆಗಳು',
  'What the Executive Officer looks at today, with who acts on each line.': 'ಇಂದು ಕಾರ್ಯನಿರ್ವಹಣಾಧಿಕಾರಿ ನೋಡುವ ಅಂಶಗಳು, ಪ್ರತಿ ಸಾಲಿಗೂ ಕ್ರಮ ಕೈಗೊಳ್ಳುವವರೊಂದಿಗೆ.',
  'Each area: rounds scheduled, recorded, missed and passed at the first inspection, with fixes still open.': 'ಪ್ರತಿ ಸ್ಥಳ: ನಿಗದಿತ, ದಾಖಲಾದ, ತಪ್ಪಿದ ಮತ್ತು ಮೊದಲ ತಪಾಸಣೆಯಲ್ಲಿ ಉತ್ತೀರ್ಣವಾದ ಸುತ್ತುಗಳು, ಬಾಕಿ ಸರಿಪಡಿಸುವಿಕೆಗಳೊಂದಿಗೆ.',
  'Rounds in the period; cancelled rounds are not counted.': 'ಅವಧಿಯ ಸುತ್ತುಗಳು; ರದ್ದಾದ ಸುತ್ತುಗಳನ್ನು ಎಣಿಸಿಲ್ಲ.', 'Only the Executive Officer closes a hazard.': 'ಅಪಾಯವನ್ನು ಕಾರ್ಯನಿರ್ವಹಣಾಧಿಕಾರಿ ಮಾತ್ರ ಮುಚ್ಚುತ್ತಾರೆ.',
  'Payments are simulated; no money moves.': 'ಪಾವತಿಗಳು ಅನುಕರಣೆ; ಹಣ ಚಲಿಸುವುದಿಲ್ಲ.', 'Attendance only.': 'ಹಾಜರಾತಿ ಮಾತ್ರ.', 'Free text and photographs are not in this report.': 'ಈ ವರದಿಯಲ್ಲಿ ಮುಕ್ತ ಪಠ್ಯ ಮತ್ತು ಫೋಟೋಗಳಿಲ್ಲ.',
  'History of every reopening is kept on the record.': 'ಪ್ರತಿ ಮರುತೆರೆಯುವಿಕೆಯ ಇತಿಹಾಸವನ್ನು ದಾಖಲೆಯಲ್ಲಿ ಇಡಲಾಗಿದೆ.', 'No round is lost: each is moved to a named person.': 'ಯಾವುದೇ ಸುತ್ತು ಕಳೆದುಹೋಗುವುದಿಲ್ಲ: ಪ್ರತಿಯೊಂದನ್ನೂ ಹೆಸರಿಸಿದ ವ್ಯಕ್ತಿಗೆ ವರ್ಗಾಯಿಸಲಾಗುತ್ತದೆ.',
  'Only lines marked as protective equipment.': 'ರಕ್ಷಣಾ ಸಾಧನ ಎಂದು ಗುರುತಿಸಿದ ಸಾಲುಗಳು ಮಾತ್ರ.', 'No rounds in this period.': 'ಈ ಅವಧಿಯಲ್ಲಿ ಸುತ್ತುಗಳಿಲ್ಲ.', 'No devotee reports in this period.': 'ಈ ಅವಧಿಯಲ್ಲಿ ಭಕ್ತರ ವರದಿಗಳಿಲ್ಲ.',
  'No shifts in this period.': 'ಈ ಅವಧಿಯಲ್ಲಿ ಪಾಳಿಗಳಿಲ್ಲ.', 'No hazards in this period.': 'ಈ ಅವಧಿಯಲ್ಲಿ ಅಪಾಯಗಳಿಲ್ಲ.', 'No pest problems in this period.': 'ಈ ಅವಧಿಯಲ್ಲಿ ಕೀಟ ಸಮಸ್ಯೆಗಳಿಲ್ಲ.',
  'No water tests in this period.': 'ಈ ಅವಧಿಯಲ್ಲಿ ನೀರಿನ ಪರೀಕ್ಷೆಗಳಿಲ್ಲ.', 'No waste recorded in this period.': 'ಈ ಅವಧಿಯಲ್ಲಿ ತ್ಯಾಜ್ಯ ದಾಖಲಾಗಿಲ್ಲ.' };

export type PackData = {
  temple: { name: string; registryCode: string }; from: string; to: string; generatedAt: string; today: string; areas: { id: string; code: string; name: string }[];
  rounds: SanitationRound[]; actions: SanitationAction[]; reports: SanitationReport[]; shifts: SanitationShift[]; requests: MaterialRequest[]; records: SanitationRecord[]; invoices: SanitationInvoice[]; truncated: boolean;
};
export type Pack = { kind: PackKind; title: string; lead: string; columns: { label: string; num?: boolean }[]; rows: string[][]; note: string; empty: string };
const txt = (label: string) => ({ label }), num = (label: string) => ({ label, num: true });
const n0 = (v: number) => String(v);
const dayOf = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
const within = (d: Pick<PackData, 'from' | 'to'>, iso: string) => { const x = dayOf(iso); return x >= d.from && x <= d.to; };
const words = (s: string) => s.replaceAll('_', ' ').replaceAll('-', ' ');
const inr = (minor: number) => (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Who acts on each dashboard line (a role, never a person): shown to the Executive Officer and, as counts, to the District Commissioner.
export const dashboardActs: Record<string, string> = { 'Rounds today': 'Sanitation supervisor', 'Rounds submitted today': 'Sanitation supervisor', 'Rounds overdue (not recorded)': 'Sanitation supervisor', 'Inspections waiting': 'Sanitation supervisor',
  'Fixes open': 'Sanitation supervisor', 'Unfinished shifts': 'Sanitation supervisor', 'Absent attendants today': 'Sanitation supervisor', 'Devotee reports open': 'Sanitation supervisor', 'Water points restricted': 'Sanitation supervisor',
  'Open pest problems': 'Sanitation supervisor', 'Open hazards': 'Executive Officer', 'Areas blocked for manual cleaning': 'Executive Officer', 'Material requests waiting for Stores': 'Storekeeper' };
export function buildPack(kind: PackKind, d: PackData, who: (id: string) => string = id => id): Pack {
  const title = packKinds.find(k => k[0] === kind)![1];
  const live = d.rounds.filter(r => r.status !== 'cancelled');
  const base = { kind, title };
  switch (kind) {
    case 'dashboard': {
      const rounds = d.rounds.filter(r => r.day === d.today && r.status !== 'cancelled');
      const missed = d.rounds.filter(r => r.status === 'scheduled' && r.dueAt < d.generatedAt && r.day <= d.today).length;
      const openActions = d.actions.filter(a => a.status !== 'verified');
      const rows: string[][] = [['Rounds today', n0(rounds.length)], ['Rounds submitted today', n0(rounds.filter(r => r.submission).length)], ['Rounds overdue (not recorded)', n0(missed)],
        ['Inspections waiting', n0(d.rounds.filter(r => r.status === 'submitted').length)], ['Fixes open', n0(openActions.length)], ['Unfinished shifts', n0(d.shifts.filter(s => s.day === d.today && (s.status === 'planned' || s.status === 'present')).length)],
        ['Absent attendants today', n0(d.shifts.filter(s => s.day === d.today && s.status === 'absent').length)], ['Devotee reports open', n0(d.reports.filter(r => r.status !== 'closed' && within(d, r.createdAt)).length)],
        ['Water points restricted', n0(d.records.filter(r => r.kind === 'water' && r.status === 'restricted').length)], ['Open pest problems', n0(d.records.filter(r => r.kind === 'pest' && (r.status === 'open' || r.status === 'reopened')).length)],
        ['Open hazards', n0(d.records.filter(r => r.kind === 'hazard' && r.status === 'open').length)], ['Areas blocked for manual cleaning', n0(new Set(d.records.filter(r => r.kind === 'hazard' && r.status === 'open' && r.detail.manualEntry === true).map(r => r.areaId)).size)],
        ['Material requests waiting for Stores', n0(d.requests.filter(r => r.status === 'requested' || r.status === 'reserved').length)]];
      return { ...base, lead: 'What the Executive Officer looks at today, with who acts on each line.', columns: [txt('Measure'), num('Count'), txt('Who acts')], rows: rows.map(r => [...r, dashboardActs[r[0]!] ?? '']), note: 'Read only. Counts of the temple\'s own records.', empty: '' };
    }
    case 'rounds': {
      const rows = d.areas.map(a => { const rs = live.filter(r => r.areaId === a.id), firsts = rs.map(r => r.inspections.find(i => i.kind === 'inspection')).filter(Boolean);
        return [`${a.code} ${a.name}`, n0(rs.length), n0(rs.filter(r => r.submission).length), n0(rs.filter(r => r.status === 'scheduled' && r.dueAt < d.generatedAt).length), n0(firsts.filter(i => i!.outcome === 'pass').length),
          n0(d.actions.filter(x => x.areaId === a.id && x.status !== 'verified').length)]; }).filter(r => r[1] !== '0');
      return { ...base, lead: 'Each area: rounds scheduled, recorded, missed and passed at the first inspection, with fixes still open.', columns: [txt('Area'), num('Rounds'), num('Submitted'), num('Missed'), num('Passed first time'), num('Fixes open')], rows,
        note: 'Rounds in the period; cancelled rounds are not counted.', empty: 'No rounds in this period.' };
    }
    case 'public': {
      const rows = d.reports.filter(r => within(d, r.createdAt)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(r => [r.reference, r.areaName ?? '', reportCategoryLabels.find(c => c[0] === r.category)?.[1] ?? r.category ?? '', r.joined ? 'Joined an open inspection' : 'New inspection', dayOf(r.createdAt)]);
      return { ...base, lead: 'Reports devotees made through the temple\'s QR page. No devotee details are kept.', columns: [txt('Reference'), txt('Area'), txt('What'), txt('Status'), txt('Received')], rows, note: 'Free text and photographs are not in this report.', empty: 'No devotee reports in this period.' };
    }
    case 'attendance': {
      const rows = d.shifts.filter(s => s.day >= d.from && s.day <= d.to).sort((a, b) => a.day.localeCompare(b.day) || a.start.localeCompare(b.start)).map(s => [s.number, who(s.workerPersonId), s.day, `${s.start}-${s.end}`, s.status + (s.late ? ' (late)' : '')]);
      return { ...base, lead: 'Planned and actual attendance of cleaning staff. There are no wages or payroll in this module.', columns: [txt('Reference'), txt('Attendant'), txt('Day'), txt('Hours'), txt('Status')], rows, note: 'Attendance only.', empty: 'No shifts in this period.' };
    }
    case 'handover': {
      const rows = d.shifts.filter(s => s.day >= d.from && s.day <= d.to && (s.handover || s.status === 'absent' || s.status === 'replaced')).map(s => [s.number, who(s.workerPersonId), s.day, s.status, s.handover ? `${s.handover.rounds.length} round(s) to ${who(s.handover.to)}` : s.replacedBy ? 'Replaced' : s.absence?.reason ?? '']);
      return { ...base, lead: 'Unfinished work handed over, and absences with their replacement.', columns: [txt('Reference'), txt('Attendant'), txt('Day'), txt('Status'), txt('Item')], rows, note: 'No round is lost: each is moved to a named person.', empty: 'No handovers or absences in this period.' };
    }
    case 'materials': {
      const rows = d.requests.filter(r => within(d, r.requestedAt)).flatMap(r => r.lines.map(l => [r.number + (r.sanitation!.ppe.includes(l.n) ? ' (PPE)' : ''), l.ingredientName, n0(l.issuedQty), n0(l.consumedQty ?? 0), n0(l.returnedQty), n0(l.wasteQty)]));
      return { ...base, lead: 'Cleaning materials taken from the one Stores ledger: issued = used + returned + wasted + still held.', columns: [txt('Reference'), txt('Item'), num('Issued'), num('Used'), num('Returned'), num('Wasted')], rows, note: 'Quantities are in the item\'s Stores unit.', empty: 'No material requests in this period.' };
    }
    case 'ppe': {
      const rows = d.requests.filter(r => within(d, r.requestedAt)).flatMap(r => r.lines.filter(l => r.sanitation!.ppe.includes(l.n) && l.issuedQty > 0).map(l => [who(r.sanitation!.recipientId), l.ingredientName, n0(l.issuedQty), n0(l.consumedQty ?? 0), n0(l.returnedQty), n0(l.wasteQty)]));
      return { ...base, lead: 'Protective equipment issued, traceable to the person who received it.', columns: [txt('Attendant'), txt('Item'), num('Issued'), num('Used'), num('Returned'), num('Wasted')], rows, note: 'Only lines marked as protective equipment.', empty: 'No protective equipment was issued in this period.' };
    }
    case 'waste': {
      const rows = d.records.filter(r => r.kind === 'waste' && within(d, r.at)).map(r => [r.number, r.areaName, words(String(r.detail.stream)), String(r.detail.quantityKg), r.day]);
      return { ...base, lead: 'Waste streams handed over by area. Hazardous, biomedical and electronic streams name the licensed collector in the register.', columns: [txt('Reference'), txt('Area'), txt('Stream'), num('Quantity (kg)'), txt('Day')], rows, note: 'No limits or conversion factors are assumed.', empty: 'No waste recorded in this period.' };
    }
    case 'water': {
      const rows = d.records.filter(r => r.kind === 'water' && within(d, r.at)).map(r => [r.number, r.areaName, String(r.detail.parameter), String(r.detail.result), r.status]);
      return { ...base, lead: 'Drinking-water tests. A failed test restricts the water point until a different person records a passing retest.', columns: [txt('Reference'), txt('Area'), txt('What'), txt('Result'), txt('Status')], rows, note: 'The standard applied is the department\'s; the system records the result and the restriction.', empty: 'No water tests in this period.' };
    }
    case 'pest': {
      const rows = d.records.filter(r => r.kind === 'pest' && within(d, r.at)).map(r => [r.number, r.areaName, words(String(r.detail.pest)), String(r.detail.severity), `${r.status}${r.reopens ? ` (reopened ${r.reopens}×)` : ''}`]);
      return { ...base, lead: 'Pest problems by area, with how often each came back.', columns: [txt('Reference'), txt('Area'), txt('Kind'), txt('What'), txt('Status')], rows, note: 'History of every reopening is kept on the record.', empty: 'No pest problems in this period.' };
    }
    case 'hazard': {
      const rows = d.records.filter(r => r.kind === 'hazard' && within(d, r.at)).map(r => [r.number, r.areaName, words(String(r.detail.hazard)), r.detail.manualEntry ? 'Manual entry never assigned' : 'Reported', r.status + (r.detail.closedBy ? ` (${words(String(r.detail.closedBy))})` : '')]);
      return { ...base, lead: 'Hazards reported, and how each was closed. Manual entry into septic tanks, sewers and confined spaces is never assigned to cleaning staff.', columns: [txt('Reference'), txt('Area'), txt('Kind'), txt('What'), txt('Status')], rows, note: 'Only the Executive Officer closes a hazard.', empty: 'No hazards in this period.' };
    }
    case 'contractors': {
      const rows = d.invoices.filter(i => within(d, i.recordedAt)).map(i => [i.number, i.vendorName, i.contractCode, inr(i.amountMinor), i.status]);
      return { ...base, lead: 'Contractor bills for verified cleaning rounds, and their simulated payments.', columns: [txt('Invoice'), txt('Contractor'), txt('Item'), num('Amount (₹)'), txt('Status')], rows, note: 'Payments are simulated; no money moves.', empty: 'No contractor invoices in this period.' };
    }
  }
}

export const packCsv = (p: Pack) => toCsv([p.columns.map(c => c.label), ...p.rows]);
// Kannada: the title, column names, labels in the first and role columns, the lead, the note and the empty message when the translation is known; anything not translated stays in English rather than being guessed.
export const translatePack = (p: Pack): Pack => ({ ...p, title: packKn[p.title] ?? p.title, columns: p.columns.map(c => ({ ...c, label: packKn[c.label] ?? c.label })), lead: packKn[p.lead] ?? p.lead, note: packKn[p.note] ?? p.note, empty: packKn[p.empty] ?? p.empty,
  rows: p.rows.map(r => r.map(v => packKn[v] ?? v)) });
export function packTable(p: Pack, attr: string) {
  const cell = (v: string, num?: boolean) => `<td${num ? ' class="n"' : ''}>${escapeHtml(v)}</td>`;
  return p.rows.length ? `<div class="table-wrap"><table class="report-table" ${attr}><thead><tr>${p.columns.map(c => `<th scope="col"${c.num ? ' class="n"' : ''}>${escapeHtml(c.label)}</th>`).join('')}</tr></thead><tbody>` +
    p.rows.map(r => `<tr>${r.map((v, i) => i === 0 ? `<th scope="row">${escapeHtml(v)}</th>` : cell(v, p.columns[i]?.num)).join('')}</tr>`).join('') + '</tbody></table></div>' : `<p class="muted" data-sanitation-report-empty>${escapeHtml(p.empty)}</p>`;
}

export function makeSanitationPack(store: HospitalityStore, access: FundAccess, options: HospitalityOptions, ctx: Ctx) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse } = core;
  async function load(t: { id: string; name: string; registryCode: string }, at: Date, from: string, to: string): Promise<PackData> {
    const inst = { institution: t.id }, cap = 5000;
    const [areas, rounds, actions, reports, shifts, requests, records, invoices] = await Promise.all([store.find('sanitationAreas', inst, cap), store.find('sanitationRounds', inst, 20000), store.find('sanitationActions', inst, 20000),
      store.find('sanitationReports', { ...inst, kind: 'report' }, cap), store.find('sanitationShifts', inst, cap), store.find('materialRequests', inst, cap), store.find('sanitationRecords', inst, cap), store.find('sanitationInvoices', inst, cap)]);
    return { temple: { name: t.name, registryCode: t.registryCode }, from, to, generatedAt: at.toISOString(), today: istDay(at), areas: areas.map(a => ({ id: a.id, code: a.code, name: a.name })).sort((a, b) => a.code.localeCompare(b.code)),
      rounds: rounds.filter(r => r.day >= from && r.day <= to), actions, reports, shifts, requests: requests.filter(r => r.sanitation), records, invoices, truncated: rounds.length >= 20000 };
  }
  const window = (q: { from?: string | null; to?: string | null }, today: string) => { const to = validDay(q.to) ? q.to : today, from = validDay(q.from) ? q.from : to.slice(0, 8) + '01'; return { from, to, bad: from > to || addDays(from, 366) < to }; };

  return {
    kinds: packKinds,
    async report(session: string, kind: PackKind, q: { from?: string | null; to?: string | null } = {}) {
      const op = await operation(session, 'sanitation.pack.read');
      const { temple, place } = await core.ownTemple(op, P.read, true);
      const today = istDay(op.at), w = window(q, today);
      if (w.bad) return refuse(op, 'invalid_period', 400, place, temple.id);
      const data = await load(temple, op.at, w.from, w.to);
      await store.record(event(op, 'allowed', place, temple.id, { kind, from: w.from, to: w.to }));
      return { report: buildPack(kind, data), data };
    },
    // The Executive Officer sees the temple; the District Commissioner sees one line of counts per temple (never a name or a devotee's text). Read only.
    async dashboard(session: string): Promise<{ level: 'temple' | 'jurisdiction'; today: string; temples: { id: string; name: string; registryCode: string; counts: Record<string, number> }[] }> {
      const op = await operation(session, 'sanitation.pack.dashboard');
      const a = op.actor.assignment, today = istDay(op.at);
      const counts = (d: PackData) => Object.fromEntries(buildPack('dashboard', d).rows.map(r => [r[0]!, Number(r[1])]));
      if (a && assignmentWorkspace(a.role) === 'ministry') {
        if (!grantedPermissions(a).some(p => P.ministry.includes(p)) || !options.registry.list) return refuse(op, 'permission_denied', 403);
        const scope = { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) };
        const temples = (await options.registry.list(scope)).filter(t => t.stateScope === scope.stateScope && (!scope.jurisdiction || scope.jurisdiction === t.jurisdiction));
        const lines = [];
        for (const t of temples) if ((await core.moduleOf(t.id, 'sanitation')).state === 'active') lines.push({ id: t.id, name: t.name, registryCode: t.registryCode, counts: counts(await load(t, op.at, today, today)) });
        await store.record(event(op, 'allowed', { id: a.institution ?? 'ministry', jurisdiction: a.jurisdiction } as never, a.institution ?? 'ministry', { dashboard: 'jurisdiction', temples: lines.length }));
        return { level: 'jurisdiction', today, temples: lines };
      }
      const { temple, place } = await core.ownTemple(op, P.read, true);
      await store.record(event(op, 'allowed', place, temple.id, { dashboard: 'temple' }));
      return { level: 'temple', today, temples: [{ id: temple.id, name: temple.name, registryCode: temple.registryCode, counts: counts(await load(temple, op.at, today, today)) }] };
    },
  };
}
