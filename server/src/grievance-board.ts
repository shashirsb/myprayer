// Devotee support and grievances (module 10) pages in the E-tickets, Donations and Festival look: "Devotee support today" is a list of jobs for the
// person, the decisions that wait for them (with named approvers and their work mobiles), four numbers, and the people. The officer's own page is
// "My work": the complaints given to them to answer or close. Presentation only: every button opens a full page that holds the same form, and every form
// posts the same fields to the same endpoints (src/grievances.ts and src/grievance-support.ts authorize and decide everything). The same list feeds
// the bell (src/workload.ts), so the module page, the item page and the bell always agree on who must decide what.
//
// Approvals in this module: a valuable item is handed over by a second help-desk person, a public source is blocked on a second person's decision, and a
// list of complaints is approved by the EO or the auditor. Whoever may decide (the help desk's second person, the EO of an EO-final temple, or the person
// with oversight) sees the decision here, on the item's own page and in the bell. The person who asked never decides their own request: they see who it
// is waiting for, by name and work mobile.
import { escapeHtml } from './drawer.ts';
import { chip } from './layout.ts';
import { card, btn, dark, job, tile, plural } from './amenities-board.ts';
import type { People, Person } from './eticket-path.ts';
import { phoneText } from './eticket-path.ts';
import { dayTime, dueWords, personOf } from './grievance-path.ts';
import { categoryLabel } from './grievance-policy.ts';
import { itemCategories, personKinds } from './grievance-support.ts';
import type { Grievances } from './grievances.ts';
import type { GrievanceSupport } from './grievance-support.ts';
import { roleLabel } from './module-milestones.ts';

const e = escapeHtml;
export type CaseOverview = Awaited<ReturnType<Grievances['overview']>>;
export type SupportOverview = Awaited<ReturnType<GrievanceSupport['overview']>>;
export type CaseRow = CaseOverview['cases'][number];
export type Rec = { id: string; number?: string; status: string; at: string; by: string; restricted?: boolean; data: Record<string, any> };

// ---- Addresses (every page of the module; the original addresses stay valid) ----
export const grievancesUrl = '/temple/grievances';
export const newGrievanceUrl = grievancesUrl + '/new';
export const casesUrl = grievancesUrl + '/cases';
export const workUrl = grievancesUrl + '/work';
export const decisionsUrl = grievancesUrl + '/decisions';
export const supportUrl = grievancesUrl + '/support';
export const missingUrl = grievancesUrl + '/missing';
export const foundUrl = grievancesUrl + '/found';
export const helplineUrl = grievancesUrl + '/helpline';
export const listsUrl = grievancesUrl + '/lists';
export const grievanceUrl = (id: string, query = '') => casesUrl + '/' + encodeURIComponent(id) + (query ? '?' + query : '');
export const supportRecordUrl = (id: string) => supportUrl + '/' + encodeURIComponent(id);

export const itemLabel = (k: string) => itemCategories.find(([x]) => x === k)?.[1] ?? k;
export const personLabel = (k: string) => personKinds.find(([x]) => x === k)?.[1] ?? k;
export const shortNumber = (n: string) => n.split('/').slice(-2).join('/');

// ---- People: always by name, never a login ----
const named = (people: People, login?: string | null) => (login && personOf(people, login)?.name) || 'a colleague';
const eoOf = (people: People, me?: string) => (people['executive-officer'] ?? []).find(p => !p.you && p.login !== me);
export const phoneLine = (p: Person) => p.phone ? ` · ${phoneText(p.phone)}` : '';
const withPhone = (p: Person, role: string) => `${p.name} (${role === 'executive-officer' ? 'EO' : roleLabel(role)})${phoneLine(p)}`;
// Who can decide what the viewer asked for: the other help-desk people (and the EO when nobody else is on the desk), by name and work mobile.
export function secondPersonNames(people: People, me: string, not: (string | undefined)[] = []) {
  const others = (people['helpdesk-operator'] ?? []).filter(p => !p.you && p.login !== me && !not.includes(p.login));
  const list = others.length ? others.slice(0, 2).map(p => withPhone(p, 'helpdesk-operator')) : [eoOf(people, me)].filter((p): p is Person => !!p).map(p => withPhone(p, 'executive-officer'));
  return list.length ? list.join(' or ') : 'the Executive Officer';
}
// Who approves a complaint list: the EO or the auditor of the temple.
export function listApproverNames(people: People, me: string) {
  const list = [...(people['executive-officer'] ?? []).filter(p => !p.you && p.login !== me).slice(0, 1).map(p => withPhone(p, 'executive-officer')), ...(people['auditor'] ?? []).filter(p => !p.you && p.login !== me).slice(0, 1).map(p => withPhone(p, 'auditor'))];
  return list.length ? list.join(' or ') : 'the Executive Officer or the auditor';
}

// ---- What waits for this person ----
export type GrvTodo = { kind: string; title: string; detail: string; href: string; action: string; urgent?: boolean; decide?: [string, string]; decision?: boolean; by?: string; count?: number; attr?: string; id?: string };
export type GrvWork = { decisions: GrvTodo[]; jobs: GrvTodo[]; waiting: [string, string][] };
const minutesText = (m: number) => m >= 120 ? `${Math.floor(m / 60)} hours` : `${m} min`;

export function grievanceWork(v: CaseOverview, s: SupportOverview | null, people: People): GrvWork {
  const out: GrvWork = { decisions: [], jobs: [], waiting: [] };
  const me = v.personId, desk = v.can.route, officer = v.can.officer, oversee = v.can.oversee;
  const cases = v.cases as CaseRow[];
  const open = cases.filter(c => c.status !== 'resolved');
  // The complaints the help desk and the officers act on.
  if (officer) for (const c of open.filter(r => r.mine && (r.status === 'assigned' || r.status === 'responded')).sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.responseDueAt.localeCompare(b.responseDueAt)).slice(0, 12)) {
    const answer = c.status === 'assigned';
    out.jobs.push({ kind: answer ? 'answer' : 'close', title: `${answer ? 'Answer' : 'Close'}: ${categoryLabel(c.category)} · ${shortNumber(c.number)}`, detail: answer ? dueWords(c) : 'You answered it. Record how it ended and give the devotee a short summary.',
      href: grievanceUrl(c.id), action: answer ? 'Answer the devotee' : 'Close the complaint', urgent: c.overdue, attr: `${answer ? 'answer' : 'close'}:${c.number}:${c.overdue ? 'late' : 'ok'}` });
  }
  if (desk) {
    const fresh = open.filter(c => c.status === 'new');
    if (fresh.length) out.jobs.push({ kind: 'needs-officer', title: `${plural(fresh.length, 'complaint')} need${fresh.length === 1 ? 's' : ''} an officer`, detail: 'Check what each one is about and how urgent it is, then send it to a grievance officer.', href: casesUrl + '#grv-needs-officer', action: 'Send to an officer', urgent: fresh.some(c => c.overdue), count: fresh.length });
  }
  if (desk || oversee) {
    const late = open.filter(c => c.overdue && !(officer && c.mine));
    if (late.length) out.jobs.push({ kind: 'late', title: `${plural(late.length, 'complaint')} ${late.length === 1 ? 'is' : 'are'} late`, detail: `Past the answer-by date and not answered.${late.some(c => c.escalated) ? ` ${late.filter(c => c.escalated).length} shown to the EO.` : ''} ${desk ? 'Call the officer who has it.' : 'The officer and the help desk follow these up.'}`,
      href: casesUrl + '#grv-late', action: 'See who has them', urgent: true, count: late.length });
  }
  if (!s) return finish(out);
  const sMe = s.personId, canDesk = s.can.desk, canDecide = s.can.decide, canOversee = s.can.oversee;
  const found = s.found as Rec[], lost = s.lost as Rec[], missing = s.missing as (Rec & { escalated: boolean; minutesOpen: number })[], blocks = s.blocks as Rec[], exportsList = s.exports as Rec[], calls = s.callbacks as Rec[];
  // Decisions: a second person hands over a valuable, a second person decides a block, the EO or the auditor approves a list.
  for (const r of found.filter(x => x.status === 'release_pending')) {
    const checker = r.data.claim?.by as string | undefined;
    if ((canDesk || canDecide) && checker !== sMe) out.decisions.push({ kind: 'release', by: named(people, checker), attr: 'release:' + (r.number ?? r.id), id: r.id, title: `Lost property to hand over · ${r.number ?? ''}`.trim(),
      detail: `${named(people, checker)} checked the owner of a ${itemLabel(r.data.category).toLowerCase()}. You are the second person: look at the owner once more, then hand it over.`, href: supportRecordUrl(r.id), action: 'Hand it over', decision: true });
    else if (checker === sMe) out.waiting.push([`Valuable ${r.number ?? ''}: ${itemLabel(r.data.category).toLowerCase()}`, `You checked the owner. A second person hands it over: ${secondPersonNames(people, sMe, [checker])}.`]);
  }
  for (const r of blocks.filter(x => x.status === 'proposed')) {
    if ((canDesk || canDecide) && r.by !== sMe) out.decisions.push({ kind: 'block', by: named(people, r.by), attr: 'block:' + (r.number ?? r.id), id: r.id, title: `Block a public source · ${r.data.caseNumber ?? r.number ?? ''}`,
      detail: `${named(people, r.by)} asks to stop one public source from sending more complaints. Approve only if it is abuse.`, href: supportRecordUrl(r.id), action: 'Decide', decide: ['Approve the block', 'Reject'], decision: true });
    else if (r.by === sMe) out.waiting.push([`Block a public source · ${r.data.caseNumber ?? ''}`, `Waiting for ${secondPersonNames(people, sMe, [r.by])} to decide it.`]);
  }
  for (const r of exportsList.filter(x => x.status === 'requested')) {
    if (canOversee && r.by !== sMe) out.decisions.push({ kind: 'list', by: named(people, r.by), attr: 'list:' + (r.number ?? r.id), id: r.id, title: `Complaint list ${r.data.from} to ${r.data.to}`,
      detail: `${named(people, r.by)} asked for it. It has dates, categories and status only, never complaint text or contacts.`, href: supportRecordUrl(r.id), action: 'Decide', decide: ['Approve the list', 'Reject'], decision: true });
    else if (r.by === sMe) out.waiting.push([`Complaint list ${r.data.from} to ${r.data.to}`, `Waiting for ${listApproverNames(people, sMe)} to approve it.`]);
  }
  // Jobs for the help desk: missing people first, then calls to return and the rest.
  if (canDesk) {
    for (const r of missing.filter(x => x.status === 'open')) out.jobs.push({ kind: 'missing', attr: 'missing:' + (r.number ?? r.id), title: `Missing: ${personLabel(r.data.kind)}${r.data.name ? ' · ' + r.data.name : ''}`,
      detail: `Open for ${minutesText(r.minutesOpen)}${r.escalated ? ' · sent to the control room' : ''}. Keep looking and tell the volunteers. Mark them found as soon as you know where.`, href: supportRecordUrl(r.id), action: 'Open the report', urgent: true });
    for (const r of missing.filter(x => x.status === 'found')) {
      if (r.restricted && r.data.found?.by === sMe) out.waiting.push([`Missing: ${personLabel(r.data.kind)}${r.data.name ? ' · ' + r.data.name : ''}`, `Found. A second person hands them back to the family: ${secondPersonNames(people, sMe, [r.data.found?.by])}.`]);
      else out.jobs.push({ kind: 'reunite', attr: 'reunite:' + (r.number ?? r.id), title: `Hand back to family: ${personLabel(r.data.kind)}${r.data.name ? ' · ' + r.data.name : ''}`, detail: 'Found. Check who the guardian or relative is before you hand the person over.', href: supportRecordUrl(r.id), action: 'Hand them back' });
    }
    const asked = calls.filter(x => x.status === 'requested');
    if (asked.length) out.jobs.push({ kind: 'call', attr: 'calls', title: `${plural(asked.length, 'call')} to return`, detail: 'Devotees pressed the helpline to ask for a call back. Open the number, call, then write what happened.', href: helplineUrl, action: 'Return the calls', count: asked.length });
    const toMatch = lost.filter(x => x.status === 'open');
    if (toMatch.length && found.some(x => x.status === 'stored')) out.jobs.push({ kind: 'match', attr: 'match', title: `${plural(toMatch.length, 'lost-item report')} to match`, detail: 'Look through the found items for something like each report, then match them.', href: foundUrl, action: 'Match them', count: toMatch.length });
  } else if (canOversee) {
    const open = missing.filter(x => x.status === 'open' || x.status === 'found');
    if (open.length) out.jobs.push({ kind: 'missing-seen', attr: 'missing-seen', title: `${plural(open.length, 'missing person')} not back with family yet`, detail: 'The help desk has the details. Children and vulnerable people are shown to the help desk only.', href: missingUrl, action: 'See the list', urgent: open.some(x => x.escalated), count: open.length });
  }
  return finish(out);
}
function finish(w: GrvWork) {
  const rank = (t: GrvTodo) => t.urgent ? 0 : 1;
  w.jobs.sort((a, b) => rank(a) - rank(b));
  return w;
}
export const workCount = (w: GrvWork) => w.decisions.length + w.jobs.length;

// ---- Small building blocks ----
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]!.toUpperCase()).join('');
const personTile = (p: Person, what: string, role: string) => `<div class="am-person" data-person-role="${e(role)}"><span aria-hidden="true">${e(initials(p.name))}</span><div><b>${e(p.name)}${p.you ? ' (you)' : ''}</b><small>${e(what)}${p.phone ? ' · ' + e(phoneText(p.phone)) : ''}</small></div></div>`;
export function whoDoesWhat(people: People) {
  const cards: string[] = [];
  const add = (role: string, what: string, max: number) => { for (const p of (people[role] ?? []).slice(0, max)) cards.push(personTile(p, what, role)); };
  add('helpdesk-operator', 'Help desk: writes down complaints, sends them to an officer, keeps lost property and missing-person reports', 3);
  add('grievance-officer', 'Grievance officer: answers and closes the complaints sent to them', 4);
  add('executive-officer', 'EO: sees late complaints, approves complaint lists; at a one-line temple also decides valuables and source blocks', 1);
  add('auditor', 'Auditor: sees late complaints and approves complaint lists', 1);
  add('grievance-administrator', 'Grievance administrator: runs the help desk and answers complaints', 2);
  return cards.length ? `<div class="am-people">${cards.join('')}</div>` : '<p class="pa-none">Nobody is on the roster for devotee support yet.</p>';
}
export const todoRow = (t: GrvTodo) => job(t.title, t.detail, t.decide ? `<span class="am-two-btn">${dark(t.decide[0], t.href)}${btn(t.decide[1], t.href)}</span>` : t.urgent || t.decision ? dark(t.action, t.href) : btn(t.action, t.href),
  `data-wait="${e(t.kind)}"${t.attr ? ` data-grievance-work="${e(t.attr)}"` : ''}${t.urgent ? ' data-urgent' : ''}${t.decision ? ' data-decide' : ''}`);
export const waitingCard = (waiting: [string, string][]) => waiting.length ? card('Waiting for someone else', waiting.map(([t, d]) => job(t, d, chip('Not yours to decide', 'neutral'))).join(''), 'data-pa="mine"') : '';
const firstName = (name: string) => name.split(' ')[0] ?? name;

// ---- Devotee support today (and "My work" for the officers) ----
export function todayCard(work: GrvWork, board: boolean, can: { officer: boolean; route: boolean }) {
  const { decisions, jobs } = work;
  const askers = [...new Set(decisions.map(d => d.by).filter((n): n is string => !!n && n !== 'a colleague'))].map(firstName);
  const lead = decisions.length ? `Each opens on its own page with a short note. ${askers.length ? askers.slice(0, 2).join(' and ') + ' asked, so' : 'You were not the one who asked, so'} the decision is yours.` : '';
  const items = [...decisions, ...jobs];
  const none = can.officer && !can.route ? 'Nothing is waiting for you. When the help desk sends you a complaint, it shows here.' : 'Nothing is waiting for you right now.';
  return card(decisions.length ? 'Decisions for you' : board ? 'Do these first' : 'My work', (lead ? `<p class="pa-lead">${e(lead)}</p>` : '') +
    (items.length ? items.map(todoRow).join('') : `<p class="pa-none" data-grievance-waiting="0">${e(none)}</p>`), `data-pa="first" data-grievance-waiting="${items.length}"`);
}
export function tilesOf(v: CaseOverview, s: SupportOverview | null, work: GrvWork) {
  const c = v.counts, miss = s ? (s.missing as Rec[]).filter(x => x.status === 'open' || x.status === 'found').length : 0, kept = s ? (s.found as Rec[]).filter(x => x.status === 'stored' || x.status === 'release_pending').length : 0;
  return `<div class="pa-tiles" data-pa="tiles" data-grievance-counts="${c.total}|${c.open}|${c.overdue}|${c.escalated}|${c.resolved}">${tile('Open complaints', c.open, c.new ? `${c.new} need an officer` : 'all with an officer', casesUrl)}` +
    `${tile('Late', c.overdue, c.overdue ? `${c.escalated} shown to the EO` : 'none late', casesUrl + '#grv-late')}${s ? tile('Missing people', miss, miss ? 'not back with family' : 'none open', missingUrl) : ''}` +
    `${s ? tile('Items kept', kept, kept ? 'for their owners' : 'none kept', foundUrl) : ''}${tile('Decisions', work.decisions.length, work.decisions.length ? 'waiting for you' : 'none waiting', decisionsUrl)}</div>`;
}
export function startCard(v: CaseOverview, s: SupportOverview | null) {
  const desk = v.can.route || !!s?.can.desk;
  const buttons = `<p class="pa-actions">${v.can.record ? btn('Record a complaint', newGrievanceUrl, true, 'data-new-grievance') : ''}${desk ? btn('Report a missing person', missingUrl + '#new', false, 'data-start="missing"') + btn('A found item', foundUrl + '#new-found') + btn('A lost item', foundUrl + '#new-lost') : ''}` +
    `${desk ? btn('Complaint lists', listsUrl) : ''}${btn('All complaints', casesUrl)}${s ? btn('Helpline calls', helplineUrl) : ''}</p>`;
  return card('Start something', buttons + `<p class="pa-lead">${desk ? 'Each of these opens its own short page.' : 'Open the list to see every complaint and who is answering it.'}</p>`, 'data-pa="jobs"');
}
export function todayPage(v: CaseOverview, s: SupportOverview | null, work: GrvWork, people: People, o: { board: boolean; moduleNote: string; rules: string; lead: string }) {
  const first = todayCard(work, o.board, v.can);
  const lines = o.board ? `${work.decisions.length ? 'The decisions above wait for you.' : 'You decide what others send up.'} The help desk writes complaints down and sends them to an officer; the officer answers and closes them.` : 'These are the complaints waiting on you. When you finish one, it leaves the list.';
  const who = card('Who does what in devotee support', `<p class="pa-lead">${e(lines)}</p>` + whoDoesWhat(people), 'data-pa="who"');
  const tiles = o.board ? tilesOf(v, s, work) : '';
  const start = o.board ? startCard(v, s) : card('', `<p class="pa-actions">${btn('All complaints', casesUrl)}</p>`);
  return `<div class="pa-page" data-am-page="grievance-${o.board ? 'today' : 'work'}" data-grievance-board>${o.moduleNote}<p class="grv-lead" data-grv-lead>${e(o.lead)}</p>${first}${waitingCard(work.waiting)}${tiles}<div class="pa-two">${start}${who}</div>${o.rules}</div>`;
}

// ---- Decisions ----
export function decisionsPage(work: GrvWork, people: People, canDecide: boolean) {
  const { decisions, waiting } = work;
  const askers = [...new Set(decisions.map(d => d.by).filter((n): n is string => !!n && n !== 'a colleague'))].map(firstName);
  const first = card('Decisions for you', decisions.length ? `<p class="pa-lead">${e(`${askers.length ? askers.slice(0, 2).join(' and ') + ' asked, so' : 'You were not the one who asked, so'} the decision is yours. Each opens on its own page.`)}</p>` + decisions.map(todoRow).join('')
    : `<p class="pa-none" data-grievance-waiting="0">${canDecide ? 'Nothing is waiting for your decision.' : 'No decision in this module is yours to make. A second help-desk person hands over valuables and decides blocks; the EO or the auditor approves complaint lists.'}</p>`, `data-pa="first" data-grievance-decisions="${decisions.length}"`);
  const rules = card('Who decides what', `<p class="pa-lead">A valuable item is handed over by a second help-desk person. A public source is blocked only when a second person agrees. A list of complaints for the office is approved by the EO or the auditor. Nobody decides their own request.</p>` + whoDoesWhat(people), 'data-pa="who"');
  return `<div class="pa-page" data-am-page="grievance-decisions">${first}${waitingCard(waiting)}${rules}</div>`;
}
export { dayTime };
