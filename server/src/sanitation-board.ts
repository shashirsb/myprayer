// Cleanliness and sanitation (module 12) pages in the E-tickets, Donations, Assets and Amenities look: the Today board for the people who run the
// module (the sanitation administrator, the EO, supervisors and approvers), the cleaner's own page, the decisions page, and the short list pages
// (Rounds, Fixes, Areas). Presentation only: every button opens a full page that holds the same form, and every form posts the same fields to the
// same endpoints (src/sanitation.ts and src/sanitation-contracts.ts authorize and decide everything). Nothing here decides.
//
// Approvals: whoever may decide an item (the EO of an EO-final temple, or the person holding the approval power) sees Approve and Send back on this
// page, on the item's own page and in the bell. The person who asked never decides their own request: they see who it is waiting for, by name.
import { escapeHtml } from './drawer.ts';
import { chip, scheduleNav, table } from './layout.ts';
import { addDays } from './hospitality-core.ts';
import type { Sanitation } from './sanitation.ts';
import type { makeSanitationContracts } from './sanitation-contracts.ts';
import { clockText, dayText, holders, istClock, nameOf, noPeople, roundWords } from './sanitation-guide.ts';
import type { SanitationPeople } from './sanitation-guide.ts';
import { roleLabel } from './module-milestones.ts';
import { personCard } from './eticket-path.ts';

const e = escapeHtml;
export type Overview = Awaited<ReturnType<Sanitation['overview']>>;
export type ContractsView = Awaited<ReturnType<ReturnType<typeof makeSanitationContracts>['overview']>>;
export const sanitationUrl = '/temple/sanitation';
export const roundsUrl = sanitationUrl + '/rounds';
export const fixesUrl = sanitationUrl + '/actions';
export const areasUrl = sanitationUrl + '/areas';
export const decisionsUrl = sanitationUrl + '/decisions';
export const contractsUrl = sanitationUrl + '/contracts';
export const contractUrl = (id: string) => contractsUrl + '/' + encodeURIComponent(id);
export const invoiceUrl = (id: string) => sanitationUrl + '/invoices/' + encodeURIComponent(id);
export const checklistsUrl = sanitationUrl + '/checklists';
export const checklistUrl = (id: string) => checklistsUrl + '/' + encodeURIComponent(id);
export const roundUrl = (id: string) => sanitationUrl + '/rounds/' + encodeURIComponent(id);
export const actionUrl = (id: string) => sanitationUrl + '/actions/' + encodeURIComponent(id);
export const areaUrl = (id: string) => areasUrl + '/' + encodeURIComponent(id);

// ---- Small building blocks shared by every sanitation page (the E-tickets, Assets and Amenities cards) ----
export const card = (title: string, body: string, attr = '') => `<div class="pa-card"${attr ? ' ' + attr : ''}>${title ? `<h2>${e(title)}</h2>` : ''}${body}</div>`;
export const btn = (label: string, href: string, primary = false, attr = '') => `<a class="button${primary ? '' : ' btn-secondary'}" href="${e(href)}"${attr ? ' ' + attr : ''}>${e(label)}</a>`;
export const dark = (label: string, href: string, attr = '') => `<a class="button am-dark" href="${e(href)}"${attr ? ' ' + attr : ''}>${e(label)}</a>`;
export const job = (title: string, text: string, action: string, attr = '') => `<div class="pa-job"${attr ? ' ' + attr : ''}><div><b>${e(title)}</b><span>${e(text)}</span></div><div>${action}</div></div>`;
export const tile = (label: string, value: number | string, note: string, href: string) => `<a class="pa-tile am-tile" href="${e(href)}"><small>${e(label)}</small><b>${e(String(value))}</b><span>${note ? e(note) : '&nbsp;'}</span></a>`;
export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const wrap = (kind: string, body: string, extra = '') => `<div class="pa-page" data-am-page="sanitation-${e(kind)}"${extra ? ' ' + extra : ''}>${body}</div>`;
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]!.toUpperCase()).join('');
const firstName = (name: string) => name.split(' ')[0] ?? name;

// The Executive Officer by name: "Ramachandra Upadhyaya (EO)", or plain words when nobody holds the role yet.
export const eoName = (P: SanitationPeople) => (P.byRole['executive-officer'] ?? []).find(p => !p.you)?.name ?? (P.byRole['executive-officer'] ?? [])[0]?.name;
export const eoWords = (P: SanitationPeople) => { const n = eoName(P); return n ? `${n} (EO)` : 'the Executive Officer'; };
// Who approves, by name and role (the holders of an approval power, never the person who asked): "Name (EO) or Name (Approver)".
export function whoApproves(P: SanitationPeople, roles: string[], asker?: string | null, fallback = 'the approver') {
  const list = holders(P, roles, [asker ?? undefined]).filter(p => !p.name.endsWith('(you)'));
  return list.length ? list.slice(0, 2).map(p => `${p.name} (${p.role === 'executive-officer' ? 'EO' : roleLabel(p.role)})`).join(' or ') : fallback;
}

// ---- Status chips and the round and fix rows (moved here from the older drawers; the round and fix pages use them too) ----
export const statusLabels: Record<string, string> = { scheduled: 'Scheduled', submitted: 'Awaiting inspection', action_required: 'Corrective action', reinspection_due: 'Awaiting reinspection',
  closed: 'Closed', reopened: 'Reopened: inspection due', cancelled: 'Cancelled' };
export type Overdue = { kind: string } | null | false | undefined;
export function roundChip(r: { status: string; overdue?: Overdue; submission?: { late: boolean } | null }) {
  if (r.overdue) return chip(r.overdue.kind === 'completion' ? 'Overdue: not cleaned' : r.overdue.kind === 'inspection' ? 'Overdue: not inspected' : 'Overdue: not reinspected', 'danger');
  const tone = r.status === 'closed' ? 'ok' : r.status === 'cancelled' ? 'neutral' : r.status === 'action_required' || r.status === 'reopened' ? 'danger' : 'warn';
  return chip(statusLabels[r.status] ?? r.status, tone) + (r.submission?.late ? ' ' + chip('Recorded late', 'warn') : '');
}
export const severityChip = (s: string) => chip(s, s === 'critical' ? 'danger' : s === 'major' ? 'warn' : 'neutral');
export function actionChip(a: { status: string; overdue?: boolean; escalation?: { level: number } }) {
  if (a.status === 'verified') return chip('Verified', 'ok');
  if (a.status === 'done') return chip('Done: awaiting reinspection', 'warn');
  return a.overdue ? chip(`Overdue${a.escalation?.level ? ' · escalated L' + a.escalation.level : ''}`, 'danger') : chip('Open', 'warn');
}
type ShownRound = Omit<Overview['rounds'][number], 'overdue'> & { overdue?: Overdue };
type ShownAction = Overview['actions'][number];
export const roundRows = (list: ShownRound[], showCleaner = true, P: SanitationPeople = noPeople, today = '') => list.map(r => [`<span title="${e(r.day + ' ' + r.start)}">${e(today ? dayText(r.day, today) : r.day)} ${e(clockText(r.start))}</span><br><small>finish by ${e(istClock(r.dueAt))}</small>`,
  `<a href="${e(roundUrl(r.id))}" data-round="${e(r.number)}" title="${e(r.number + ' · ' + r.checklistCode + ' v' + r.checklistVersion)}">${e(r.areaName)}</a>`,
  ...(showCleaner ? [r.assignee ? `<span data-round-cleaner="${e(r.number)}:${e(r.assignee.personId)}">${e(nameOf(P, r.assignee.personId))}</span>` : '<span class="muted">Not assigned</span>'] : []),
  `<span data-round-status="${e(r.number)}:${r.status}${r.overdue ? ':overdue-' + r.overdue.kind : ''}">${roundChip(r)}</span>${r.escalation?.level ? ' <small data-round-escalation="' + e(r.number) + ':' + r.escalation.level + '">escalated L' + r.escalation.level + '</small>' : ''}`]);
export const actionRows = (list: ShownAction[], P: SanitationPeople = noPeople, opens: (a: ShownAction) => boolean = () => true) => list.map(a => [opens(a) ? `<a href="${e(actionUrl(a.id))}" data-action="${e(a.number)}" title="${e(a.number + ' · ' + a.roundNumber)}">Fix at ${e(a.areaCode)}</a>` : `<span data-action="${e(a.number)}">Fix at ${e(a.areaCode)}</span>`,
  `${severityChip(a.severity)} ${e(a.itemText)}${a.kind === 'repair' ? `<br><small>Repair through a work order</small>` : ''}`, e(nameOf(P, a.owner.personId)), e(new Date(a.dueAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }) + ', ' + istClock(a.dueAt)),
  `<span data-action-status="${e(a.number)}:${a.status}${a.overdue ? ':overdue' : ''}">${actionChip(a)}</span>`]);

// ---- What waits for this person ----
export type Todo = { kind: string; title: string; detail: string; href: string; action: string; urgent?: boolean; decide?: [string, string] };
const when = (v: Overview, r: Overview['rounds'][number]) => `${dayText(r.day, v.today)} ${clockText(r.start)}, finish by ${istClock(r.dueAt)}`;

// Decisions: the checklist versions, engagements and bills this person may decide (never their own), each with the page that holds the form.
export function decisionsOf(v: Overview | null, c: ContractsView | null, P: SanitationPeople): Todo[] {
  const out: Todo[] = [];
  if (v?.can.approve) for (const x of v.checklists.filter(x => x.status === 'pending' && x.draftedBy !== v.personId))
    out.push({ kind: 'checklist', title: `Checklist to approve: ${x.title}`, detail: `Written by ${nameOf(P, x.draftedBy)}, ${plural(x.items.length, 'item')} for cleaners to tick. Cleaning rounds use it only after you approve.`, href: checklistUrl(x.id), action: 'Check and approve', decide: ['Approve', 'Send back'] });
  if (c) {
    for (const x of c.contracts.filter(x => x.can.decide)) out.push({ kind: 'engagement', title: `Cleaning contractor to approve: ${x.vendorName}`, detail: `${x.number} · ${x.code} · ${rupeesIn(x.ratePerRoundMinor)} for each round that passes. No crew member can be given a round until you approve.`, href: contractUrl(x.id), action: 'Check and approve', decide: ['Approve', 'Send back'] });
    for (const x of c.invoices.filter(x => x.can.decide)) out.push({ kind: 'invoice', title: `Contractor bill to approve: ${x.number}`, detail: `${x.vendorName} · ${rupeesIn(x.amountMinor)} for ${plural(x.roundIds.length, 'passed round')}. It matches the rounds; check it and approve for payment.`, href: invoiceUrl(x.id), action: 'Check and approve', decide: ['Approve', 'Send back'] });
    for (const x of c.invoices.filter(x => x.can.release)) out.push({ kind: 'payout', title: `Bill ready to pay: ${x.number}`, detail: `${x.vendorName} · ${rupeesIn(x.amountMinor)}${x.status === 'payout_failed' ? '. The last payment did not go through; try again.' : '. It was approved. Release the payment.'}`, href: invoiceUrl(x.id), action: x.status === 'payout_failed' ? 'Try the payment again' : 'Pay now' });
  }
  return out;
}
const rupeesIn = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
// What this person asked for and is waiting on someone else to decide: the same items, from the asker's side (named approver, never a code).
export function waitingOn(v: Overview | null, c: ContractsView | null, P: SanitationPeople): [string, string][] {
  const out: [string, string][] = [];
  if (v) for (const x of v.checklists.filter(x => x.status === 'pending' && x.draftedBy === v.personId)) out.push([`Checklist: ${x.title}`, `Waiting for ${whoApproves(P, P.roles.approve, v.personId)} to approve it. You wrote it, so you cannot approve it yourself.`]);
  if (c) {
    for (const x of c.contracts.filter(x => x.status === 'pending' && !x.can.decide)) out.push([`Cleaning contractor: ${x.vendorName}`, `Waiting for ${whoApproves(P, P.roles.approve, null)} to approve it. No crew member can be given a round before that.`]);
    for (const x of c.invoices.filter(x => x.status === 'matched' && !x.can.decide)) out.push([`Contractor bill: ${x.number}`, `Waiting for ${whoApproves(P, P.roles.payment, null, 'the finance approver')} to approve it for payment.`]);
  }
  return out;
}
export const todoRow = (t: Todo) => job(t.title, t.detail, t.decide ? `<span class="am-two-btn">${dark(t.decide[0], t.href)}${btn(t.decide[1], t.href)}</span>` : t.urgent ? dark(t.action, t.href) : btn(t.action, t.href), `data-wait="${e(t.kind)}"${t.urgent ? ' data-urgent' : ''}${t.decide ? ' data-decide' : ''}`);

// The work in hand for a supervisor, the EO or the administrator: rounds to inspect or recheck, late rounds, open fixes.
export function jobsOf(v: Overview, P: SanitationPeople): Todo[] {
  const live = v.rounds.filter(r => r.status !== 'closed' && r.status !== 'cancelled');
  const out: Todo[] = [];
  const toInspect = v.can.inspect ? live.filter(r => r.status === 'submitted' || r.status === 'reopened' || r.status === 'reinspection_due') : [];
  for (const r of toInspect) out.push({ kind: r.status === 'reinspection_due' ? 'recheck' : 'inspect', title: (r.status === 'reinspection_due' ? 'Recheck ' : 'Inspect ') + r.areaName, detail: `Cleaned by ${nameOf(P, r.submission?.by ?? r.assignee?.personId)} · ${when(v, r)}. ${roundWords(r)}.`,
    href: roundUrl(r.id), action: r.status === 'reinspection_due' ? 'Recheck now' : 'Inspect now', urgent: !!r.overdue });
  for (const r of live.filter(r => r.overdue && !toInspect.includes(r))) out.push({ kind: 'late', title: `${r.areaName} is running late`, detail: `${r.assignee ? nameOf(P, r.assignee.personId) : 'Nobody assigned'} · ${when(v, r)}. ${roundWords(r)}.`, href: roundUrl(r.id), action: 'Open the round', urgent: true });
  for (const r of live.filter(r => !r.assignee && r.status === 'scheduled' && !r.overdue && v.can.schedule)) out.push({ kind: 'unassigned', title: `Nobody has the round at ${r.areaName}`, detail: `${when(v, r)}. Give it to a cleaner.`, href: roundUrl(r.id), action: 'Give it to a cleaner' });
  for (const a of v.actions.filter(a => a.status === 'open').slice(0, 6)) out.push({ kind: 'fix', title: 'Fix: ' + a.itemText, detail: `${nameOf(P, a.owner.personId)} · ${a.areaCode} · by ${istClock(a.dueAt)}. ${a.overdue ? 'Running late' : 'Waiting for the fix'}.`, href: actionUrl(a.id), action: 'Open the fix', urgent: !!a.overdue });
  return out.sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent));
}

// ---- Who does what, as named people ----
const personTile = (name: string, what: string, role: string) => `<div class="am-person" data-person-role="${e(role)}"><span aria-hidden="true">${e(initials(name))}</span><div><b>${e(name)}</b><small>${e(what)}</small></div></div>`;
export function whoDoesWhat(P: SanitationPeople) {
  const seen = new Set<string>(), cards: string[] = [];
  const add = (roles: string[], what: string, max = 3) => { for (const role of roles) for (const p of (P.byRole[role] ?? []).slice(0, max)) { const id = p.id ?? p.login ?? p.name; if (seen.has(id) || p.you) continue; seen.add(id); cards.push(personTile(p.name, what, role)); } };
  add(['sanitation-administrator'], 'Sanitation administrator: adds areas, writes checklists, schedules rounds, adds contractors');
  add(['executive-officer'], 'EO: approves checklists, contractors, bills and payments; hears about late work', 1);
  add(['module-supervisor', 'accommodation-supervisor'], 'Supervisor: gives rounds to cleaners and inspects what they cleaned');
  add(['appointed-administrator'], 'Approver: approves cleaning checklists and contractors');
  add(['housekeeper'], 'Cleaner: cleans a round and ticks each item with photos', 4);
  add(['works-contractor'], 'Contract crew: cleans the rounds given to the crew', 3);
  add(['accountant'], 'Accounts: records contractor bills and pays them', 2);
  add(['finance-approver'], 'Finance approver: approves contractor bills for payment', 2);
  add(['asset-custodian'], 'Storekeeper: keeps the cleaning supplies', 2);
  return cards.length ? `<div class="am-people">${cards.join('')}</div>` : '<p class="pa-none">Nobody is on the roster for cleaning yet.</p>';
}
export const peopleBlock = (list: ReturnType<typeof holders>, heading: string) => list.length ? `<p><b>${e(heading)}</b></p><div class="person-grid">${list.slice(0, 3).map(p => personCard(p, p.role)).join('')}</div>` : '';

// ---- Rounds today, in one compact table ----
export function roundsToday(v: Overview, P: SanitationPeople) {
  const list = v.rounds.filter(r => r.day === v.today && r.status !== 'cancelled');
  const rows = list.map(r => `<tr data-round-today="${e(r.number)}"><td><a class="am-name" href="${e(roundUrl(r.id))}"><b>${e(r.areaName)}</b></a><br><small>${e(clockText(r.start))}, finish by ${e(istClock(r.dueAt))}</small></td><td>${r.assignee ? e(nameOf(P, r.assignee.personId)) : '<small>Nobody yet</small>'}</td><td>${roundChip(r)}</td><td>${btn('Open', roundUrl(r.id))}</td></tr>`).join('');
  return rows ? `<table class="am-plain" data-rounds-today="${list.length}"><thead><tr><th>Where</th><th>Cleaner</th><th>Now</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="pa-none">No rounds today.</p>';
}

// ---- Today, for the people who run the module (administrator, EO, supervisor, approver) ----
export function todayPage(v: Overview, c: ContractsView | null, P: SanitationPeople, setup: string) {
  const decisions = decisionsOf(v, c, P), jobs = jobsOf(v, P), items = [...decisions, ...jobs];
  const mine = waitingOn(v, c, P);
  const eo = eoWords(P);
  const askers = [...new Set(decisions.map(d => /Written by ([^,.]+?)[,.]/.exec(d.detail)?.[1]).filter((n): n is string => !!n))].map(firstName);
  const lead = decisions.length ? `Each needs a short note on its own page. ${askers.length ? askers.join(' and ') + ' asked, so' : 'You were not the one who asked, so'} the decision is yours.` : 'Nothing is waiting for your decision.';
  const first = card(decisions.length ? 'Decisions for you' : 'Do these first', (decisions.length ? `<p class="pa-lead">${e(lead)}</p>` : '') + (items.length ? [...decisions, ...jobs].map(todoRow).join('') : '<p class="pa-none" data-sanitation-waiting="0">Nothing is waiting for you right now. All rounds are on time.</p>'),
    'data-pa="first" data-sanitation-waiting="' + items.length + '"');
  const waitingCard = mine.length ? card('Waiting for someone else', mine.map(([t, d]) => job(t, d, chip('Not yours to decide', 'neutral'))).join(''), 'data-pa="mine"') : '';
  const live = v.rounds.filter(r => r.status !== 'cancelled');
  const todays = live.filter(r => r.day === v.today), done = todays.filter(r => r.status === 'closed').length;
  const toCheck = v.rounds.filter(r => ['submitted', 'reopened', 'reinspection_due'].includes(r.status)).length;
  const late = v.rounds.filter(r => r.overdue).length, fixes = v.actions.filter(a => a.status === 'open').length;
  const tiles = `<div class="pa-tiles" data-pa="tiles">${tile('Rounds today', `${done} of ${todays.length}`, 'done and passed', roundsUrl)}${tile('To inspect', toCheck, toCheck ? 'waiting for a supervisor' : 'none waiting', roundsUrl)}` +
    `${tile('Running late', late, late ? 'not done in time' : 'all on time', roundsUrl)}${tile('Open fixes', fixes, fixes ? 'waiting for the owner' : 'none open', fixesUrl)}${tile('Decisions', decisions.length, decisions.length ? 'waiting for you' : 'none waiting', decisionsUrl)}</div>`;
  const buttons = `<p class="pa-actions">${v.can.schedule ? btn('Schedule rounds', sanitationUrl + '/schedule', true, 'data-schedule-rounds') : ''}${v.can.configure ? btn('Add an area', areasUrl + '/new', !v.can.schedule, 'data-new-area') : ''}${btn('All rounds', roundsUrl)}</p>`;
  const todayCard = card('Rounds today', roundsToday(v, P) + buttons, 'data-pa="rounds"');
  const lines = v.can.configure ? `You add the cleaning areas, write the checklists and schedule the rounds. ${eo} approves what you ask for.`
    : v.can.schedule ? `You give rounds to cleaners and inspect what they cleaned. ${eo} approves checklists, contractors and bills.`
    : v.can.approve ? `You approve checklists and contractors. Supervisors give the rounds to cleaners.` : `${eo} approves checklists, contractors, bills and payments. Supervisors give rounds to cleaners and inspect them.`;
  const who = card('Who does what in cleaning', `<p class="pa-lead">${e(lines)}</p>` + whoDoesWhat(P), 'data-pa="who"');
  return wrap('today', `${setup}${first}${waitingCard}${tiles}<div class="pa-two">${todayCard}${who}</div>`, 'data-sanitation-board');
}

// ---- The cleaner's and the crew's own page ----
export function workPage(v: Overview, P: SanitationPeople) {
  const live = v.rounds.filter(r => r.status !== 'closed' && r.status !== 'cancelled');
  const fixes = v.actions.filter(a => a.status === 'open' && a.owner.personId === v.personId);
  const mine = live.filter(r => r.assignee?.personId === v.personId).sort((a, b) => a.day.localeCompare(b.day) || a.start.localeCompare(b.start));
  const rows = [
    ...fixes.map(a => job('Fix: ' + a.itemText, `${a.areaCode} · by ${dayText(new Date(Date.parse(a.dueAt) + 19_800_000).toISOString().slice(0, 10), v.today)} ${istClock(a.dueAt)} · ${a.overdue ? 'Running late' : 'Fix needed'}`, dark('Open the fix', actionUrl(a.id)), `data-san-fix="${e(a.number)}"${a.overdue ? ' data-urgent' : ''}`)),
    ...mine.map(r => job(r.areaName, `${when(v, r)} · ${roundWords(r)}`, r.status === 'scheduled' ? dark('Open this round', roundUrl(r.id)) : btn('See the round', roundUrl(r.id)), `data-san-mine="${e(r.number)}"${r.overdue ? ' data-urgent' : ''}`))];
  const boss = holders(P, P.roles.inspect);
  const first = card(rows.length ? 'Your rounds and fixes' : 'Nothing given to you right now', `<p class="pa-lead">${rows.length ? 'Open a round when it starts, tick each item and send it for inspection. A fix comes first.' : 'When your supervisor gives you a round, it appears here and on your desk.'}</p>` + rows.join(''), 'data-pa="first"');
  const who = boss.length ? card('Who to call', peopleBlock(boss, 'Your supervisor') + '<p class="pa-lead">Call if a round looks wrong or you cannot finish it in time.</p>', 'data-pa="who"') : '';
  return wrap('work', first + who, 'data-sanitation-work');
}

// ---- Setup stops sit above the cards until the first round is scheduled (see setupPath in src/sanitation-guide.ts) ----

// ---- Rounds: the window with the schedule navigation, what needs attention first ----
export function roundsPage(v: Overview, P: SanitationPeople) {
  const full = v.mode === 'temple';
  const prev = addDays(v.from, -v.days), next = addDays(v.from, v.days);
  const nav = scheduleNav(roundsUrl, 'sanitation', v.from, v.to, prev, next);
  const inWindow = v.rounds.filter(r => r.day >= v.from);
  const attention = v.rounds.filter(r => r.overdue || (r.day < v.from && r.status !== 'closed' && r.status !== 'cancelled'));
  const head = ['When', 'Area', ...(full ? ['Cleaner'] : []), 'Status'];
  const attn = attention.length ? card('Needs attention: overdue or still open from earlier days', table({ caption: 'Rounds needing attention', head, attrs: 'data-sanitation-attention', rows: roundRows(attention, full, P, v.today), empty: '' }), 'data-pa="attention"') : '';
  const all = card(`Rounds ${v.from} to ${v.to}`, nav + table({ caption: `Rounds ${v.from} to ${v.to}`, head, attrs: 'data-sanitation-rounds', rows: roundRows(inWindow, full, P, v.today), empty: full ? 'No rounds in these days.' : 'No rounds assigned to you in these days.' }), 'data-pa="rounds" id="rounds"');
  const buttons = v.can.schedule ? `<p class="pa-actions">${btn('Schedule rounds', sanitationUrl + '/schedule', true, 'data-schedule-rounds')}</p>` : '';
  return wrap('rounds', buttons + attn + all, 'data-sanitation-rounds-page');
}
// ---- Fixes ----
export function fixesPage(v: Overview, P: SanitationPeople) {
  const full = v.mode === 'temple';
  return wrap('fixes', card(full ? 'Fixes not yet rechecked' : 'Your fixes', table({ caption: 'Corrective actions', head: ['Fix', 'Item', 'Who fixes it', 'Due', 'Status'], attrs: 'data-sanitation-actions', rows: actionRows(v.actions, P), empty: 'No open fixes.' }), 'data-pa="fixes"'), 'data-sanitation-fixes-page');
}
// ---- Areas ----
export function areasPage(v: Overview, label: (v: string) => string) {
  const rows = v.areas.map(a => [e(a.code), `<a href="${e(areaUrl(a.id))}" data-area="${e(a.code)}">${e(a.name)}</a><br><small>${e(a.location)}</small>`, e(label(a.category)),
    v.approvedChecklists.some(c => c.code === a.checklistCode) ? `${e(a.checklistCode)} v${v.approvedChecklists.find(c => c.code === a.checklistCode)!.version}` : `${e(a.checklistCode)} ${chip('No approved version', 'warn')}`,
    `${a.roomIds.length} room(s) · ${a.assetIds.length} asset(s)`, a.status === 'active' ? chip('Active', 'ok') : chip('Retired', 'neutral')]);
  const buttons = `<p class="pa-actions">${v.can.configure ? btn('Add an area', areasUrl + '/new', true, 'data-new-area') : ''}${v.can.schedule ? btn('Schedule rounds', sanitationUrl + '/schedule', false, 'data-schedule-rounds') : ''}</p>`;
  return wrap('areas', buttons + card('', table({ caption: 'Cleaning areas', head: ['Code', 'Area', 'Category', 'Checklist', 'Links', 'Status'], attrs: 'data-sanitation-areas', rows, empty: v.can.configure ? 'No areas registered yet. Press “Add an area” to register the first one.' : 'No areas registered yet.' }), 'data-pa="areas"'), 'data-sanitation-areas-page');
}
// ---- Decisions: every approval and payment that waits for this person, with the page that holds each form ----
export function decisionsPage(v: Overview | null, c: ContractsView | null, P: SanitationPeople) {
  const items = decisionsOf(v, c, P);
  const mine = waitingOn(v, c, P);
  const eo = eoWords(P);
  const who = items.length ? 'You decide these.' : `${eo} approves checklists, contractors and bills, with the approver.`;
  const first = card('Waiting for your decision', `<p class="pa-lead">Checklists, cleaning contractors, contractor bills and payments. ${e(who)}</p>` + (items.length ? items.map(todoRow).join('') : '<p class="pa-none" data-sanitation-waiting="0">Nothing is waiting for your decision.</p>'), 'data-pa="first" data-sanitation-waiting="' + items.length + '"');
  const waitingCard = mine.length ? card('Waiting for someone else', mine.map(([t, d]) => job(t, d, chip('Not yours to decide', 'neutral'))).join(''), 'data-pa="mine"') : '';
  return wrap('decisions', first + waitingCard, 'data-sanitation-decisions');
}
