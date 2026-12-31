// Phase 10 (Red Team) staff pages for the new cleaning work: /temple/sanitation/{reports|shifts|materials|registers}. Each page is one full page; the services authorise every
// read and write, this file decides only what to show. Colours: black, white, red and yellow only (the shared stylesheet).
import { AccessError } from './access.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { form, hidden, input, ist, key, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import { hazardKinds, pestKinds, wasteStreams } from './sanitation-registers.ts';
import { reportCategoryLabels } from './sanitation-policy.ts';

const e = escapeHtml;
const base = '/temple/sanitation';
export const deskPaths = ['reports', 'shifts', 'materials', 'registers'];
export const isDeskPath = (b?: string) => !!b && deskPaths.includes(b);
export const deskUrl = (b: string) => `${base}/${b}`;
type Hs = Pick<HospitalityServices, 'sanitation' | 'sanitationReports' | 'sanitationShifts' | 'sanitationMaterials' | 'sanitationRegisters' | 'storesLedger'> & { hospitalityStore?: unknown };
const label = (list: readonly (readonly string[])[], k: string) => list.find(x => x[0] === k)?.[1] ?? k;
const textarea = (name: string, l: string, attrs = '') => `<label>${e(l)} <textarea name="${e(name)}" ${attrs}></textarea></label>`;
const none = async <T>(run: () => Promise<T>): Promise<T | null> => { try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 403 || error.status === 404)) return null; throw error; } };
const page = (id: string, title: string, subtitle: string, body: string): Panel => drawer({ id, title, subtitle, close: base, back: base, backLabel: 'Cleaning', body, size: 'wide' });
const noAccess = (what: string) => `<p class="note" data-no-access>Your assignment does not show ${e(what)}.</p>`;

async function reportsPage(h: Hs, session: string) {
  const r = await none(() => h.sanitationReports.list(session));
  const rows = (r?.reports ?? []).map(x => [e(x.reference), e(x.area ?? ''), e(label(reportCategoryLabels as unknown as string[][], x.category ?? '')), e(x.description ?? ''), x.round ? `<a href="${base}/rounds/${encodeURIComponent(x.roundId!)}">${e(x.round)}</a>` : '—',
    x.joined ? chip('Joined an open inspection', 'warn') : chip('New inspection', 'ok'), e(ist(x.receivedAt))]);
  return page('sanitation-reports-title', 'Devotee reports', 'Unclean places reported through the temple\'s QR page',
    r ? section('Reports', table({ caption: 'Devotee reports', head: ['Reference', 'Area', 'What', 'Note', 'Inspection', 'Result', 'Received'], rows, attrs: 'data-public-reports', empty: 'No reports yet.' }) +
      '<p class="note">A report opens one inspection for the area; later reports for the same area join it. No devotee details are kept.</p>') : noAccess('devotee reports'));
}

async function shiftsPage(h: Hs, session: string, day?: string) {
  const r = await none(() => h.sanitationShifts.roster(session, day));
  if (!r) return page('sanitation-shifts-title', 'Shifts', 'Who is on duty', noAccess('shifts'));
  const choices = await none(() => h.sanitation.choices(session));
  const plan = choices && choices.cleaners.length ? form('/v1/sanitation/shifts/plan', 'shift-plan', hidden('requestKey', key('sft')) + input('day', 'Day (YYYY-MM-DD)', `required value="${e(r.day)}" pattern="\\d{4}-\\d{2}-\\d{2}"`) +
    input('start', 'Starts (IST)', 'required value="06:00" pattern="[0-2]\\d:[0-5]\\d"') + input('end', 'Ends (IST)', 'required value="14:00" pattern="[0-2]\\d:[0-5]\\d"') +
    select('worker', 'Attendant', choices.cleaners.map(c => [`${c.personId}|${c.assignmentId}`, c.personId] as [string, string])) + input('note', 'Note (optional)', 'maxlength="200"') +
    '<p class="consequence">An attendant cannot hold overlapping shifts, here or at another temple.</p>', 'Plan the shift') : '';
  const rows = r.shifts.map(s => {
    const mine = s.workerPersonId === r.personId;
    const acts = [
      mine && s.status === 'planned' ? form('/v1/sanitation/shifts/checkin', 'shift-checkin', hidden('shift', s.id), 'Check in') : '',
      mine && s.status === 'present' ? form('/v1/sanitation/shifts/checkout', 'shift-checkout', hidden('shift', s.id) + input('handoverTo', 'Hand unfinished rounds to (person|assignment, if any)', 'maxlength="160"') + input('note', 'Note', 'maxlength="200"'), 'Check out', true) : '',
      !mine && s.status === 'planned' ? form('/v1/sanitation/shifts/absent', 'shift-absent', hidden('shift', s.id) + input('reason', 'Reason', 'required minlength="5" maxlength="200"'), 'Mark absent', true) : '',
      !mine && s.status === 'completed' && !s.review ? form('/v1/sanitation/shifts/review', 'shift-review', hidden('shift', s.id) + input('note', 'Note (optional)', 'maxlength="300"'), 'Review', true) : '',
    ].join('');
    return [e(s.number), e(s.workerPersonId), `${e(s.start)} to ${e(s.end)}`, e(s.areaCodes.join(', ') || 'Any'),
      `<span data-shift-status="${e(s.number)}:${e(s.status)}">${chip(s.status, s.status === 'completed' || s.status === 'present' ? 'ok' : s.status === 'absent' ? 'danger' : 'neutral')}${s.late ? ' ' + chip('late', 'warn') : ''}</span>`, acts];
  });
  return page('sanitation-shifts-title', 'Shifts', `Who is on duty · ${r.day} (IST)`,
    section('Roster', table({ caption: 'Shifts', head: ['Shift', 'Attendant', 'Hours', 'Areas', 'Status', ''], rows, attrs: 'data-shifts', empty: 'No shifts for this day.' }) +
      (r.missingCheckIn.length ? `<p class="note" data-missing-checkin>${r.missingCheckIn.length} attendant(s) have not checked in.</p>` : '')) + (plan ? section('Plan a shift', plan) : ''));
}

async function materialsPage(h: Hs, session: string) {
  const r = await none(() => h.sanitationMaterials.list(session));
  if (!r) return page('sanitation-materials-title', 'Cleaning materials', 'Consumables and protective equipment', noAccess('cleaning materials'));
  const req = form('/v1/sanitation/materials/request', 'sanitation-material-request', hidden('requestKey', key('smr')) + input('purpose', 'What it is for', 'required minlength="5" maxlength="200"') +
    input('ingredient', 'Item id (from Stores)', 'required pattern="[0-9a-f-]{36}" spellcheck="false"') + input('quantity', 'Quantity', 'required inputmode="numeric" pattern="\\d{1,6}"') +
    '<label><input type="checkbox" name="ppe" value="true"> This is protective equipment (PPE)</label>' +
    '<p class="consequence">Stores sets it aside and the storekeeper hands it to you. You confirm what arrived.</p>', 'Ask Stores');
  const rows = r.requests.map(m => {
    const open = ['reserved', 'partly_issued', 'issued'].includes(m.status);
    const actions = (m.status === 'requested' ? form('/v1/sanitation/materials/reserve', 'sanitation-material-reserve', hidden('materialRequest', m.id), 'Reserve in Stores', true) : '') +
      (open ? form('/v1/sanitation/materials/close', 'sanitation-material-close', hidden('materialRequest', m.id), 'Close', true) : '');
    return [e(m.number), e(m.sanitation!.recipientId), m.lines.map(l => `${e(l.ingredientName)} ${l.issuedQty}/${l.required} ${e(l.unit)}${m.sanitation!.ppe.includes(l.n) ? ' (PPE)' : ''}`).join('<br>'),
      `<span data-material-status="${e(m.number)}:${e(m.status)}">${chip(m.status.replace('_', ' '), m.status === 'closed' ? 'ok' : 'warn')}</span>`, actions];
  });
  return page('sanitation-materials-title', 'Cleaning materials', 'Consumables and protective equipment, on the temple\'s one Stores ledger',
    section('Requests', table({ caption: 'Material requests', head: ['Request', 'Attendant', 'Lines (issued/required)', 'Status', ''], rows, attrs: 'data-materials', empty: 'No requests yet.' })) + section('Ask for materials', req));
}

async function registersPage(h: Hs, session: string, kind?: string) {
  const r = await none(() => h.sanitationRegisters.list(session, kind));
  if (!r) return page('sanitation-registers-title', 'Registers', 'Waste, water, pests and hazards', noAccess('the registers'));
  const choices = await none(() => h.sanitation.overview(session));
  const areas = (choices?.areas ?? []).map(a => [a.id, `${a.code} ${a.name}`] as [string, string]);
  const area = areas.length ? select('area', 'Area', areas) : input('area', 'Area id', 'required');
  const rk = (p: string) => hidden('requestKey', key(p));
  const forms = [
    ['Record waste handed over', form('/v1/sanitation/registers/waste', 'register-waste', rk('rgw') + area + select('stream', 'Stream', wasteStreams) + input('quantityKg', 'Quantity (kg)', 'required inputmode="decimal" pattern="\\d{1,5}(\\.\\d)?"') +
      input('collector', 'Collector (required for hazardous, biomedical, electronic)', 'maxlength="80"') + input('manifest', 'Manifest reference (same)', 'maxlength="40"'), 'Record waste')],
    ['Record a drinking-water test', form('/v1/sanitation/registers/water', 'register-water', rk('rgq') + area + select('result', 'Result', [['pass', 'Passed'], ['fail', 'Failed']]) + input('parameter', 'What was tested', 'required minlength="3" maxlength="80"') +
      input('reference', 'Lab or report reference (optional)', 'maxlength="40"') + '<p class="consequence">A failed test restricts that water point until a different person records a passing retest.</p>', 'Record test')],
    ['Report a pest problem', form('/v1/sanitation/registers/pest', 'register-pest', rk('rgp') + area + select('pest', 'Kind', pestKinds) + select('severity', 'How serious', [['minor', 'Minor'], ['major', 'Major'], ['critical', 'Critical']]) +
      input('treatment', 'Treatment so far (optional)', 'maxlength="200"'), 'Report pest problem')],
    ['Report a hazard', form('/v1/sanitation/registers/hazard', 'register-hazard', rk('rgh') + area + select('hazard', 'Hazard', hazardKinds.map(k => [k[0], k[1]] as [string, string])) + textarea('description', 'What you saw', 'required minlength="5" maxlength="300"') +
      '<p class="consequence">Entering a septic tank, sewer, drain or other confined space is never assigned. The Executive Officer is told at once.</p>', 'Report hazard')],
  ];
  const rows = r.records.map(x => {
    const act = x.kind === 'water' && x.status === 'restricted' ? form('/v1/sanitation/registers/water/release', 'water-release', hidden('record', x.id) + input('note', 'Retest result', 'required minlength="5" maxlength="200"'), 'Release', true)
      : x.kind === 'pest' && (x.status === 'open' || x.status === 'reopened') ? form('/v1/sanitation/registers/pest/resolve', 'pest-resolve', hidden('record', x.id) + input('note', 'What was found', 'required minlength="5" maxlength="200"'), 'Resolve', true)
      : x.kind === 'pest' && x.status === 'resolved' ? form('/v1/sanitation/registers/pest/reopen', 'pest-reopen', hidden('record', x.id) + input('reason', 'Why it is back', 'required minlength="5" maxlength="200"'), 'Reopen', true)
      : x.kind === 'hazard' && x.status === 'open' ? form('/v1/sanitation/registers/hazard/close', 'hazard-close', hidden('record', x.id) + select('method', 'Method', [['mechanised', 'Mechanised cleaning'], ['licensed-contractor', 'Licensed contractor'], ['hazard-removed', 'Hazard removed']]) +
        input('note', 'What was arranged', 'required minlength="5" maxlength="300"'), 'Close', true) : '';
    return [e(x.number), e(x.kind), e(x.areaName), e(Object.entries(x.detail).filter(([k]) => !['note', 'description'].includes(k)).map(([k, v]) => `${k}: ${v}`).join(' · ')),
      `<span data-record-status="${e(x.number)}:${e(x.status)}">${chip(x.status, x.status === 'restricted' || x.status === 'open' || x.status === 'reopened' ? 'warn' : 'ok')}${x.reopens ? ' ' + chip(`reopened ${x.reopens}×`, 'neutral') : ''}</span>`, act];
  });
  const banners = (r.restrictedWaterPoints.length ? `<p class="note" data-water-restricted>${r.restrictedWaterPoints.length} drinking-water point(s) are restricted.</p>` : '') +
    (r.manualCleaningBlocked.length ? `<p class="note" data-manual-blocked>${r.manualCleaningBlocked.length} area(s) are blocked: manual entry is never assigned.</p>` : '');
  return page('sanitation-registers-title', 'Registers', 'Waste, drinking water, pests and hazards',
    banners + section('Register', table({ caption: 'Register', head: ['Number', 'Kind', 'Area', 'Details', 'Status', ''], rows, attrs: 'data-registers', empty: 'Nothing recorded yet.' })) + forms.map(([t, f]) => section(t, f)).join(''));
}

export async function sanitationDeskDrawer(h: Hs, session: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams()): Promise<Panel | null> {
  if (b === 'reports' && !c) return reportsPage(h, session);
  if (b === 'shifts' && !c) return shiftsPage(h, session, query.get('day') ?? undefined);
  if (b === 'materials' && !c) return materialsPage(h, session);
  if (b === 'registers' && !c) return registersPage(h, session, query.get('kind') ?? undefined);
  return null;
}
