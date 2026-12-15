// Government oversight (module 18) as one guided path per red flag, in the pattern of the "Open e-ticketing" path (src/eticket-path.ts):
// six stops from "Flag raised" to "Officer closes it", the current stop open with "Your turn" or "Waiting on", the people who hold it as
// cards (name, role, Call and Copy), "While you wait" and "Need help?". Presentation only: the stops read the flag detail that
// src/oversight-views.ts already returns, and every form placed inside a stop is the same form, posting to the same endpoint, as before.
import { escapeHtml } from './drawer.ts';
import { personCard, roleEmptyCard } from './eticket-path.ts';
import type { People, Person } from './eticket-path.ts';
import { roleLabel } from './module-milestones.ts';
import { allRoles, isMinistryRole, roleTemplate } from './roles.ts';

const e = escapeHtml;
export type { People, Person };

// ---- Plain words for what the screens show. ----
// A short, plain title for each signal (the long label stays in "More details").
const shortTitles: Record<string, string> = {
  finding_overdue: 'Inspection or audit finding not answered', direction_overdue: 'Court or case direction not followed',
  inspection_stale: 'No inspection for a long time', committee_expired: 'Managing committee term has ended',
  grievance_overdue: 'Devotee complaints not answered', sanitation_action_overdue: 'Cleaning or sanitation fix overdue',
  maintenance_overdue: 'Repair work overdue', rent_overdue: 'Rent not paid', amenity_refund_overdue: 'Devotee refund not paid',
  works_milestone_overdue: 'Works milestone late', works_bill_unpaid: 'Contractor bill not paid',
  heritage_return_overdue: 'Temple valuable not returned', heritage_discrepancy_overdue: 'Valuables mismatch not answered',
  heritage_cover_lapsed: 'Valuables insurance has lapsed',
};
export const flagTitle = (kind: string) => shortTitles[kind] ?? kind.replaceAll('_', ' ');
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "2026-12-13" or an ISO time → "13 Dec" (IST for times); anything else unchanged.
export function niceDay(value?: string | null) {
  if (!value) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (m) return `${Number(m[3])} ${months[Number(m[2]) - 1]}`;
  const t = new Date(value);
  return Number.isNaN(t.getTime()) ? value : t.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
}
export const rupees = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 });
const factLabels: Record<string, string> = {
  dueOn: 'Was due', dueBy: 'Was due', dueBack: 'Was due back', daysOverdue: 'Days late', daysPastDue: 'Days late', daysSince: 'Days since',
  daysLapsed: 'Days without cover', daysUnpaid: 'Days unpaid', daysSinceApproval: 'Days since the bill was approved', outstandingMinor: 'Amount unpaid',
  amountMinor: 'Amount', netMinor: 'Bill amount', lease: 'Lease', period: 'For the month', category: 'Kind', severity: 'Seriousness', source: 'Raised by',
  owner: 'Owner', sourceNumber: 'Reference', lastVisitOrActivation: 'Last inspection or start', inspections: 'Inspections on record', termTo: 'Term ended',
  overdueCount: 'Complaints overdue', oldestHoursOverdue: 'Oldest one, hours late', urgent: 'Urgent ones', kind: 'Kind', round: 'Cleaning round', status: 'Status',
  asset: 'Asset', register: 'Register entry', issueStatus: 'Status', discrepancy: 'Mismatch', endedOn: 'Cover ended', insurer: 'Insurer',
  refundStatus: 'Refund status', service: 'Service', milestone: 'Milestone', progress: 'Progress', milestoneStatus: 'Status', vendor: 'Contractor',
  contract: 'Contract', billStatus: 'Bill status',
};
// The facts a flag rests on, in plain words: amounts in rupees, dates as "9 Nov".
export function factRows(facts: Record<string, unknown>): [string, string][] {
  return Object.entries(facts).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => {
    const label = factLabels[k] ?? k.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase());
    const value = /Minor$/.test(k) && typeof v === 'number' ? rupees(v) : typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? niceDay(v) : String(v).replaceAll('_', ' ');
    return [label, value];
  });
}
// One line that says what the flag is about, from its facts (temple and officer views only; lists use the title alone).
export function flagSummary(kind: string, facts: Record<string, unknown>) {
  const f = facts as Record<string, string | number | undefined>;
  const late = f.daysOverdue ?? f.daysPastDue ?? f.daysUnpaid ?? f.daysLapsed ?? f.daysSince ?? f.daysSinceApproval;
  const money = typeof f.outstandingMinor === 'number' ? rupees(f.outstandingMinor) : typeof f.amountMinor === 'number' ? rupees(f.amountMinor) : typeof f.netMinor === 'number' ? rupees(f.netMinor) : '';
  const what = f.lease ? 'Lease ' + f.lease + (f.period ? ' for ' + f.period : '') : f.asset ? 'Asset ' + f.asset : f.contract ? 'Contract ' + f.contract : f.register ? 'Register ' + f.register : f.milestone ? String(f.milestone) : f.service ? 'Service ' + f.service : '';
  return [what, money, late !== undefined ? `${late} days ${kind === 'inspection_stale' || kind === 'committee_expired' ? 'ago' : 'late'}` : ''].filter(Boolean).join(' · ');
}
export const statusWords: Record<string, string> = { open: 'Waiting for the temple’s answer', responded: 'Answered, with the officer', closed: 'Closed', dismissed: 'Dismissed' };
export const levelWords = ['With the temple', 'Raised to the district officers', 'Raised to the state officers'];

// ---- Who acts at each stop, read from the role catalogue (src/roles.ts), never hard-coded per person. ----
const ministryRolesWith = (permission: string, read: 'oversight.jurisdiction.read' | 'oversight.state.read' | null) =>
  allRoles().filter(r => isMinistryRole(r) && roleTemplate(r).includes(permission) && (!read || roleTemplate(r).includes(read)));
// District officers act on flags at the temple and district levels; state officers on flags raised to the state.
export const officerRoles = (level = 0) => ministryRolesWith('oversight.flag.act', level >= 2 ? 'oversight.state.read' : 'oversight.jurisdiction.read');
export const closerRoles = (level = 0) => ministryRolesWith('oversight.flag.close', level >= 2 ? 'oversight.state.read' : 'oversight.jurisdiction.read');
export const exportApproverRoles = () => ministryRolesWith('oversight.export.approve', null);
export const inspectorRoles = () => ministryRolesWith('inspection.record', null);
export const exportRequesterRoles = () => ministryRolesWith('oversight.export.request', null);
// Every role a flag page may name, so one roster lookup serves the whole page.
export const oversightMinistryRoles = () => [...new Set([...officerRoles(0), ...officerRoles(2), ...closerRoles(0), ...closerRoles(2), ...inspectorRoles(), ...exportApproverRoles(), ...exportRequesterRoles()])];

const phoneHref = (phone: string) => 'tel:' + (phone.startsWith('+') ? phone : '+91' + phone.replace(/\D/g, ''));
// Person cards for roles, at most two people a role; a role nobody holds says so.
export function peopleCards(roles: string[], people: People, heading?: string, limit = 2) {
  const cards = roles.flatMap(role => (people[role] ?? []).slice(0, limit).map(p => personCard(p, role, heading)));
  return cards.length ? cards.join('') : roleEmptyCard(roles[0] ?? 'executive-officer', heading);
}
export const whoGrid = (label: string, cards: string) => `<div class="path-who"><b>${e(label)}</b><div class="person-grid">${cards}</div></div>`;
// The person to call when something is stuck, with the number as a link.
export function callLine(roles: string[], people: People, when: string) {
  const p = roles.map(r => (people[r] ?? []).find(x => !x.you)).find(Boolean);
  return p ? `Call ${e(p.name)}${p.phone ? ` on <a href="${e(phoneHref(p.phone))}">${e(p.phone.replace(/^(\+91)?(\d{5})(\d{5})$/, '$2 $3'))}</a>` : ''} ${e(when)}`
    : 'Nobody holds this role on the roster yet. Ask the Ministry office for your district who to call.';
}
export const helpBox = (body: string) => `<details class="path-help"><summary>Need help?</summary><p>${body}</p><p>Say which temple and which red flag you are calling about. There is no ticket desk for staff yet; a phone call is the way.</p></details>`;

// ---- The flag's six stops. ----
export type StopState = 'done' | 'now' | 'waiting' | 'later';
export type FlagStop = { id: 'raised' | 'answer' | 'check' | 'steps' | 'verify' | 'close'; n: number; title: string; state: StopState; who: string[]; mine: boolean; detail: string; status?: string };
type Step = { status: string; dueOn: string; number: string; text: string };
type Visit = { status: string; scheduledOn: string; inspector: string };
export type FlagView = {
  viewer: 'temple' | 'ministry' | 'inspector';
  flag: { kind: string; status: string; level?: number; detectedOn: string; responseDueOn: string; occurrences: number; responses: { at: string }[]; acknowledgements: { at: string }[];
    returns: { at: string; note: string }[]; closure?: { at: string; outcome: string } | null };
  today: string; overdueResponse: boolean; remediations: Step[]; visits: Visit[];
  can: { respond: boolean; report: boolean; act?: boolean; close: boolean; escalate?: boolean; return: boolean; schedule?: boolean; record: boolean };
};
export function flagStops(d: FlagView): FlagStop[] {
  const f = d.flag, level = f.level ?? 0, live = f.status === 'open' || f.status === 'responded', ended = !live;
  const lastAnswer = f.responses.at(-1);
  const accepted = !!lastAnswer && f.acknowledgements.some(a => a.at >= lastAnswer.at);
  const steps = d.remediations, open = steps.filter(s => s.status === 'open'), reported = steps.filter(s => s.status === 'reported'), verified = steps.filter(s => s.status === 'verified');
  const visit = d.visits.filter(v => v.status === 'scheduled').sort((a, b) => a.scheduledOn.localeCompare(b.scheduledOn))[0];
  const temple = d.viewer === 'temple', officers = officerRoles(level), closers = closerRoles(level);
  const returned = f.status === 'open' && f.returns.length > 0;
  const raised: FlagStop = { id: 'raised', n: 1, title: 'Flag raised', state: 'done', who: [], mine: false, detail: '', status: `${niceDay(f.detectedOn)}${f.occurrences > 1 ? ` · seen ${f.occurrences} times` : ''}` };
  const answer: FlagStop = { id: 'answer', n: 2, title: 'Temple answers', who: ['executive-officer'], mine: temple && d.can.respond, state: f.status === 'open' ? 'now' : 'done',
    detail: (returned ? `The officer sent the last answer back: “${f.returns.at(-1)!.note}”. ` : '') +
      (temple ? 'Say what was done, or what will be done and by when. If work is still needed, add corrective steps; an officer checks each one.'
        : 'The temple’s Executive Officer writes what was done and lists corrective steps.'),
    status: f.status === 'open' ? (d.overdueResponse ? `Answer was due ${niceDay(f.responseDueOn)}: overdue` : `Answer due by ${niceDay(f.responseDueOn)}`) : lastAnswer ? `Answered ${niceDay(lastAnswer.at)}` : 'Not answered' };
  const check: FlagStop = { id: 'check', n: 3, title: 'Officer checks the answer', who: officers, mine: !temple && !!d.can.act,
    state: ended || accepted ? 'done' : f.status === 'responded' ? 'now' : 'later',
    detail: temple ? 'A district officer reads your answer. They accept it, send it back with a note, set corrective steps or book a visit.'
      : 'Read the temple’s answer. Accept it if it is enough, or send it back with what is missing. Set corrective steps or book a visit when work must be checked.',
    status: accepted ? 'Accepted ' + niceDay(f.acknowledgements.at(-1)!.at) : ended ? 'Done' : undefined };
  const stepsStop: FlagStop = { id: 'steps', n: 4, title: 'Corrective steps done', who: ['executive-officer'], mine: temple && d.can.report,
    state: !steps.length ? (ended ? 'done' : 'later') : open.length ? (f.status === 'open' ? 'later' : 'now') : 'done',
    detail: temple ? 'Do each step, then press “Report done” and say what was done. Keep receipts or photos: the inspector checks them.'
      : 'The Executive Officer does each step and reports it done.',
    status: steps.length ? `${reported.length + verified.length} of ${steps.length} reported` + (open.some(s => s.dueOn < d.today) ? ' · some overdue' : '') : ended ? 'None needed' : 'No steps set yet' };
  const verify: FlagStop = { id: 'verify', n: 5, title: 'Inspector checks on site', who: inspectorRoles(), mine: d.viewer === 'inspector' && d.can.record,
    state: !steps.length ? (ended ? 'done' : 'later') : verified.length === steps.length ? 'done' : reported.length ? (visit ? 'waiting' : 'now') : 'later',
    detail: visit ? `An inspector visits on ${niceDay(visit.scheduledOn)} and marks each reported step verified or sends it back.`
      : 'An officer books a visit; the inspector checks each reported step on site.',
    status: steps.length ? `${verified.length} of ${steps.length} verified` + (visit ? ` · visit ${niceDay(visit.scheduledOn)}` : '') : 'Only when there are corrective steps' };
  const ready = f.status === 'responded' && (!steps.length || verified.length === steps.length);
  const close: FlagStop = { id: 'close', n: 6, title: 'Officer closes the flag', who: closers, mine: !temple && d.can.close,
    state: ended ? 'done' : ready ? 'now' : 'later',
    detail: 'An officer who did not write the answer closes the flag as resolved, or dismisses it as not a problem.',
    status: f.closure ? `${f.closure.outcome === 'dismissed' ? 'Dismissed' : 'Closed'} ${niceDay(f.closure.at)}` : undefined };
  return [raised, answer, check, stepsStop, verify, close];
}
export const currentFlagStop = (stops: FlagStop[]) => stops.find(s => s.state === 'now' || s.state === 'waiting') ?? stops[stops.length - 1];

// The card. `forms` holds the existing forms keyed by stop; `wait` the line shown while the viewer waits; `help` who to call.
export function flagPathCard(d: FlagView, stops: FlagStop[], people: People, options: { title: string; summary?: string; forms?: Partial<Record<FlagStop['id'], string>>; wait?: string; help?: string; more?: string }) {
  const current = currentFlagStop(stops), allDone = stops.every(s => s.state === 'done');
  const done = stops.filter(s => s.state === 'done').length;
  const temple = d.viewer === 'temple';
  const lead = allDone ? (d.flag.status === 'dismissed' ? 'This flag was dismissed. Nothing more to do.' : 'This flag is closed. Nothing more to do.')
    : current.mine ? `Step ${current.n} of 6 · your turn` : `Step ${current.n} of 6 · ${current.who.includes('executive-officer') ? (temple ? 'your temple’s turn' : 'with the temple') : current.id === 'verify' ? 'with the inspector' : 'with the Ministry'}`;
  const bar = `<div class="path-bar" role="progressbar" aria-valuemin="0" aria-valuemax="6" aria-valuenow="${done}" aria-label="${done} of 6 steps done">${stops.map(s => `<span data-mark="${s.state}"></span>`).join('')}</div>`;
  const items = stops.map(stop => {
    const here = stop === current || stop.state === 'now' || (stop.mine && stop.state !== 'done' && stop.state !== 'later');
    const mark = stop.state === 'done' ? '✓' : stop.state === 'waiting' ? '◷' : String(stop.n);
    const head = `<span class="path-mark" data-mark="${stop.state}" aria-hidden="true">${mark}</span>`;
    if (!here || stop.id === 'raised') return `<li data-stop="${stop.id}:${stop.state}">${head}<div class="path-row"><b>${e(stop.title)}</b><small>${e(stop.status ?? (stop.state === 'later' ? stop.who.map(r => roleLabel(r)).join(' or ') : ''))}</small></div></li>`;
    const eyebrow = stop.mine ? 'Your turn' : stop.who.includes('executive-officer') ? (temple ? 'Your temple’s turn' : 'Waiting on the temple') : 'Waiting on ' + (stop.id === 'verify' ? 'the inspector' : 'the Ministry');
    const body = [`<div class="path-head"><span class="path-eyebrow">${e(eyebrow)}</span><h3>${e(stop.title)}</h3>${stop.status ? `<p class="flag-stop-status">${e(stop.status)}</p>` : ''}<p>${e(stop.detail)}</p></div>`];
    if (!stop.mine) body.push(whoGrid(stop.state === 'waiting' ? 'Who has it now' : 'Whose turn', peopleCards(stop.who, people)));
    const formHtml = options.forms?.[stop.id];
    if (formHtml) body.push(`<div class="path-act">${formHtml}</div>`);
    if (!stop.mine && options.wait) body.push(`<p class="path-wait"><b>While you wait</b> ${options.wait}</p>`);
    if (options.help) body.push(helpBox(options.help));
    return `<li class="path-now" data-stop="${stop.id}:${stop.state}"${stop === current ? ' aria-current="step"' : ''}>${head}<div class="path-open">${body.join('')}</div></li>`;
  }).join('');
  const more = options.more ? `<details class="path-more" data-flag-more><summary>More details: facts, history and evidence</summary><div class="path-more-body">${options.more}</div></details>` : '';
  return `<section class="eticket-path oversight-path" data-flag-path="${current.id}:${current.state}">` +
    `<header class="path-top"><div><span class="path-kicker">Red flag · ${e(options.title)}</span><p class="path-lead">${e(lead)}</p>${options.summary ? `<p class="flag-summary">${e(options.summary)}</p>` : ''}</div><span class="path-count"><strong>${done}</strong>/6 done</span></header>${bar}` +
    `<ol class="path-stops">${items}</ol>${more}</section>`;
}

// ---- Lists as cards: one flag per card with its status, who has it and one button. ----
export type FlagCard = { href: string; title: string; summary?: string; temple?: string; status: string; due?: string; overdue?: boolean; severity: string; who?: string; action: string; attrs?: string };
export function flagCards(cards: FlagCard[], empty: string) {
  if (!cards.length) return `<p class="empty flag-empty">${e(empty)}</p>`;
  return `<ul class="flag-cards">${cards.map(c => `<li class="flag-card${c.overdue ? ' is-overdue' : ''}"${c.attrs ? ' ' + c.attrs : ''}>` +
    `<div class="flag-card-main"><span class="flag-card-tag" data-severity="${e(c.severity)}">${c.severity === 'high' ? 'Serious' : 'Needs attention'}</span><b>${e(c.title)}</b>` +
    `${c.temple ? `<small>${e(c.temple)}</small>` : ''}${c.summary ? `<small>${e(c.summary)}</small>` : ''}<small class="flag-card-status">${e(c.status)}${c.due ? ' · ' + e(c.due) : ''}</small>${c.who ? `<small class="flag-card-who">${c.who}</small>` : ''}</div>` +
    `<a class="button flag-card-go" data-opens-drawer href="${e(c.href)}">${e(c.action)} →</a></li>`).join('')}</ul>`;
}
// "Girish Bhat · Deputy commissioner · 90000 10007" for the first holder of the first role that has one.
export function holderLine(roles: string[], people: People) {
  for (const r of roles) {
    const p = (people[r] ?? []).find(x => !x.you) ?? people[r]?.[0];
    if (p) return `${e(p.name)} · ${e(roleLabel(r))}${p.phone ? ` · <a href="${e(phoneHref(p.phone))}">${e(p.phone.replace(/^(\+91)?(\d{5})(\d{5})$/, '$2 $3'))}</a>` : ''}`;
  }
  return roles.length ? e(roleLabel(roles[0]!)) + ' (nobody on the roster yet)' : '';
}
// A short task intro: what this screen is for, in one sentence, and the one next step.
export const screenLead = (what: string, next?: string) => `<div class="oversight-lead"><p class="oversight-lead-what">${e(what)}</p>${next ? `<p class="oversight-lead-next">${next}</p>` : ''}</div>`;
export const moreDetails = (label: string, body: string, attr = '') => `<details class="path-more oversight-more"${attr ? ' ' + attr : ''}><summary>${e(label)}</summary><div class="path-more-body">${body}</div></details>`;
