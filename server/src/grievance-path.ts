// "Answer a complaint": one guided path per devotee complaint, for the help desk, the grievance officer and the temple's oversight readers.
// Presentation only. The stops repeat what src/grievances.ts already decides (status, assignee, can.*); every form inside a stop posts to the
// same endpoint with the same fields as before. People are named from the roster (access.roleHolders) with their work mobile, using the
// person cards of the e-ticketing path (src/eticket-path.ts).
import { escapeHtml } from './drawer.ts';
import { personCard, phoneText, roleEmptyCard } from './eticket-path.ts';
import type { People, Person } from './eticket-path.ts';

const e = escapeHtml;
export type CaseStopId = 'record' | 'assign' | 'answer' | 'close';
export type CaseStopState = 'done' | 'now' | 'waiting' | 'later';
export type CaseStop = { id: CaseStopId; n: number; title: string; state: CaseStopState; mine: boolean; detail: string; status?: string; who: { role: string; person?: Person; login?: string }[] };
type Due = { overdue: boolean; escalated: boolean; hoursOverdue: number; hoursLeft: number | null; missedDeadline: boolean; status: string; responseDueAt: string };
export type CaseView = Due & {
  number: string; status: string; receivedAt: string; receivedBy: string; receivedRole?: string | null;
  assignee: { personId: string; role: string; assignedBy: string; assignedByRole: string; at: string } | null;
  response?: { at: string } | null; resolution?: { at: string } | null;
};
type Can = { assign: boolean; respond: boolean; resolve: boolean };

export const helpdeskRoles = ['helpdesk-operator'];
export const officerRoles = ['grievance-officer'];
export const grievanceRoles = [...helpdeskRoles, ...officerRoles, 'executive-officer', 'auditor', 'grievance-administrator'];

// Dates as people say them: "Fri 18 Dec, 12:09 am".
export const dayTime = (iso?: string | null) => iso ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)).replace(/ at /, ', ') : '';
const span = (hours: number) => hours >= 48 ? `${Math.floor(hours / 24)} days` : `${hours} hour${hours === 1 ? '' : 's'}`;
// The deadline in words, never a count of hours alone.
export function dueWords(c: Due) {
  if (c.status === 'responded' || c.status === 'resolved') return c.missedDeadline ? `Answered ${span(c.hoursOverdue)} late` : 'Answered in time';
  if (c.overdue) return `Late by ${span(c.hoursOverdue)}: was due ${dayTime(c.responseDueAt)}` + (c.escalated ? ' · the EO is told' : '');
  return `Answer by ${dayTime(c.responseDueAt)} (${span(c.hoursLeft ?? 0)} left)`;
}
export const statusWords: Record<string, string> = { new: 'Needs an officer', assigned: 'With the officer', responded: 'Answered, to close', resolved: 'Closed' };

// A login to a person, from the roster lookup (name and work mobile); a person not on the lookup keeps the login.
export function personOf(people: People, login?: string | null, role?: string): Person | undefined {
  if (!login) return undefined;
  const all = role ? [...(people[role] ?? []), ...Object.values(people).flat()] : Object.values(people).flat();
  return all.find(p => p.login === login) ?? undefined;
}
export const nameOf = (people: People, login?: string | null) => login ? personOf(people, login)?.name ?? login : '';

export function caseStops(c: CaseView, can: Can, me: string, people: People): CaseStop[] {
  const officer = c.assignee ? [{ role: c.assignee.role, person: personOf(people, c.assignee.personId, c.assignee.role), login: c.assignee.personId }] : officerRoles.map(role => ({ role }));
  const desk = helpdeskRoles.map(role => ({ role }));
  const assigned = !!c.assignee, answered = c.status === 'responded' || c.status === 'resolved', closed = c.status === 'resolved';
  const mineCase = c.assignee?.personId === me;
  const recorder = personOf(people, c.receivedBy);
  return [
    { id: 'record', n: 1, title: 'Write down the complaint', state: 'done', mine: c.receivedBy === me, who: c.receivedBy === 'public' ? [] : [{ role: c.receivedRole ?? 'helpdesk-operator', person: recorder, login: c.receivedBy }],
      detail: '', status: c.receivedBy === 'public' ? `Sent by the devotee from the temple page · ${dayTime(c.receivedAt)}` : `Written down by ${recorder?.name ?? c.receivedBy} · ${dayTime(c.receivedAt)}` },
    { id: 'assign', n: 2, title: 'Send it to an officer', state: assigned ? 'done' : can.assign ? 'now' : 'waiting', mine: can.assign && !assigned, who: assigned ? [{ role: c.assignee!.assignedByRole, person: personOf(people, c.assignee!.assignedBy), login: c.assignee!.assignedBy }] : desk,
      detail: 'Check what it is about and how urgent it is, then choose the grievance officer who will answer the devotee. The answer-by date is set from the priority.',
      status: assigned ? `Sent to ${nameOf(people, c.assignee!.personId)} by ${nameOf(people, c.assignee!.assignedBy)} · ${dayTime(c.assignee!.at)}` : undefined },
    { id: 'answer', n: 3, title: 'Answer the devotee', state: answered ? 'done' : !assigned ? 'later' : can.respond ? 'now' : 'waiting', mine: can.respond || (mineCase && !answered), who: officer,
      detail: 'Look into the complaint and write the answer the devotee will read on the temple page. It cannot be changed afterwards.',
      status: answered ? `Answered ${dayTime(c.response?.at)}` : assigned ? dueWords(c) : undefined },
    { id: 'close', n: 4, title: 'Close the complaint', state: closed ? 'done' : c.status === 'responded' ? (can.resolve ? 'now' : 'waiting') : 'later', mine: can.resolve, who: officer,
      detail: 'Record how it ended (resolved, not upheld or referred) with a short summary the devotee can read.',
      status: closed ? `Closed ${dayTime(c.resolution?.at)}` : undefined },
  ];
}
export const currentCaseStop = (stops: CaseStop[]) => stops.find(s => s.state === 'now' || s.state === 'waiting') ?? stops[stops.length - 1];

function cards(stop: CaseStop) {
  return stop.who.flatMap(w => w.person ? [personCard(w.person, w.role)] : w.login ? [`<div class="person-card" data-person-role="${e(w.role)}"><div class="person-row"><span class="person-avatar" aria-hidden="true">?</span><div><strong>${e(w.login)}</strong><small>Not on the roster lookup</small></div></div></div>`] : []).join('');
}
function roleCards(people: People, role: string, heading?: string) {
  const holders = (people[role] ?? []).filter(p => !p.you);
  return holders.length ? holders.slice(0, 3).map(p => personCard(p, role, heading)).join('') : roleEmptyCard(role, heading);
}
const callLine = (p: Person | undefined, when: string) => p ? `Call ${e(p.name)}${p.phone ? ` on <a href="tel:+91${e(p.phone.replace(/\D/g, '').slice(-10))}">${e(phoneText(p.phone))}</a>` : ''} ${when}` : '';

// The help line under the open stop: who to call, when, and what to say. There is no staff ticket desk, so a call is the way.
function help(stop: CaseStop, c: CaseView, people: People, viewerIsDesk: boolean) {
  const eo = (people['executive-officer'] ?? []).find(p => !p.you);
  const sender = c.assignee ? personOf(people, c.assignee.assignedBy) : undefined;
  const desk = (people['helpdesk-operator'] ?? []).find(p => !p.you);
  const officer = stop.who[0]?.person;
  const lines: string[] = [];
  if (stop.id === 'assign' && stop.state === 'now') lines.push(callLine(eo, 'if no officer can take this complaint, or it is about a staff member who should not answer it.') || 'Ask the Executive Officer if no officer can take it.');
  if ((stop.id === 'answer' || stop.id === 'close') && stop.state === 'now') lines.push(callLine(sender ?? desk, 'if this complaint is not yours to answer, or you need the devotee’s contact.') || 'Ask the help desk if this complaint is not yours to answer.');
  if (stop.state === 'waiting' && officer) lines.push(callLine(officer, c.overdue ? 'now: this complaint is late.' : 'if the devotee asks again before the answer-by date.'));
  if (stop.state === 'waiting' && !officer && viewerIsDesk === false) lines.push(callLine(desk, 'if the complaint has not gone to an officer by the end of the day.'));
  if (c.overdue && eo && stop.state !== 'now') lines.push(callLine(eo, 'if the officer cannot be reached. Late complaints are shown to the EO.'));
  const body = lines.filter(Boolean).map(l => `<p>${l}</p>`).join('');
  return body ? `<details class="path-help"><summary>Need help?</summary>${body}<p>Say the complaint reference (${e(c.number.split('/').slice(-2).join('/'))}) when you call. There is no ticket desk for staff yet; a phone call is the way.</p></details>` : '';
}

export type CasePathOptions = { forms: Partial<Record<CaseStopId, string>>; more?: string; viewerIsDesk: boolean; wait?: string };
// The case as a stepper: done stops in one line each, the open stop as a panel with who acts, the form, while-you-wait and need-help.
export function casePathCard(c: CaseView, stops: CaseStop[], people: People, o: CasePathOptions) {
  const current = currentCaseStop(stops);
  const total = stops.length, done = stops.filter(s => s.state === 'done').length;
  const allDone = done === total;
  const lead = allDone ? 'This complaint is closed. The devotee can read the answer and the outcome on the temple page.'
    : `Step ${current.n} of ${total} · ${current.state === 'waiting' ? 'waiting on ' + (current.who[0]?.person?.name ?? 'the ' + (current.id === 'assign' ? 'help desk' : 'officer')) : current.mine ? 'your turn' : 'next'}`;
  const bar = `<div class="path-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="${done} of ${total} steps done">` + stops.map(s => `<span data-mark="${s.state}"></span>`).join('') + '</div>';
  const items = stops.map(stop => {
    const mark = stop.state === 'done' ? '✓' : stop.state === 'waiting' ? '◷' : String(stop.n);
    const head = `<span class="path-mark" data-mark="${stop.state}" aria-hidden="true">${mark}</span>`;
    if (stop !== current || allDone) return `<li data-stop="${stop.id}:${stop.state}">${head}<div class="path-row"><b>${e(stop.title)}</b><small>${e(stop.status ?? (stop.state === 'later' ? 'After step ' + (stop.n - 1) : ''))}</small></div></li>`;
    const eyebrow = stop.state === 'waiting' ? 'Waiting on ' + (stop.who[0]?.person?.name ?? (stop.id === 'assign' ? 'the help desk' : 'the officer')) : stop.mine ? 'Your turn' : 'Next';
    const body = [`<div class="path-head"><span class="path-eyebrow">${e(eyebrow)}</span><h3>${e(stop.title)}</h3><p>${e(stop.detail)}</p>${stop.status && stop.id !== 'record' ? `<p class="grv-due" data-grv-due="${c.overdue ? 'late' : 'ok'}">${e(stop.status)}</p>` : ''}</div>`];
    const who = stop.who.some(w => w.person || w.login) ? cards(stop) : stop.who.map(w => roleCards(people, w.role)).join('');
    // Your own turn: show who it goes to next instead of yourself (the officers for "send", the devotee's page for "answer").
    const sender = c.assignee ? personOf(people, c.assignee.assignedBy) : undefined;
    if (stop.mine && (stop.id === 'answer' || stop.id === 'close') && c.assignee) body.push(`<div class="path-who"><b>Sent to you by</b><div class="person-grid">${sender ? personCard(sender, c.assignee.assignedByRole) : `<div class="person-card"><div class="person-row"><span class="person-avatar" aria-hidden="true">?</span><div><strong>${e(c.assignee.assignedBy)}</strong><small>Help desk</small></div></div></div>`}</div></div>`);
    else if (stop.mine && stop.id === 'assign') body.push(`<div class="path-who"><b>Goes to</b><div class="person-grid">${officerRoles.map(r => roleCards(people, r)).join('')}</div></div>`);
    else if (!(stop.mine && stop.who.every(w => w.person?.you || !w.person))) body.push(`<div class="path-who"><b>${stop.state === 'waiting' ? 'Who has it now' : stop.mine ? 'Who acts' : 'Whose turn'}</b><div class="person-grid">${who}</div></div>`);
    const f = o.forms[stop.id];
    if (f) body.push(`<div class="path-act">${f}</div>`);
    if (stop.state === 'waiting' && o.wait) body.push(`<p class="path-wait"><b>While you wait</b> ${o.wait}</p>`);
    body.push(help(stop, c, people, o.viewerIsDesk));
    return `<li class="path-now" data-stop="${stop.id}:${stop.state}" aria-current="step">${head}<div class="path-open">${body.join('')}</div></li>`;
  }).join('');
  const more = o.more ? `<details class="path-more" data-grv-more><summary>More details: notes, attachments, appeals and history</summary><div class="path-more-body">${o.more}</div></details>` : '';
  return `<section class="eticket-path grv-path" data-grievance-path="${e(current.id)}:${e(allDone ? 'done' : current.state)}">` +
    `<header class="path-top"><div><span class="path-kicker">Answer a complaint</span><p class="path-lead">${e(lead)}</p></div><span class="path-count"><strong>${done}</strong>/${total} done</span></header>${bar}` +
    `<ol class="path-stops">${items}</ol>${more}</section>`;
}

// The worklist: one card per complaint, what needs doing first at the top. No complaint text (the list never carries it).
type Row = Due & { id: string; number: string; category: string; status: string; receivedAt: string; channel: string; mine: boolean; assignee: string | null };
export type WorkGroup = { id: string; title: string; hint: string; rows: Row[] };
export function workGroups(rows: Row[], viewer: { desk: boolean; officer: boolean }): WorkGroup[] {
  const open = rows.filter(r => r.status !== 'resolved');
  const late = open.filter(r => r.overdue);
  const lateIds = new Set(late.map(r => r.id));
  const groups: WorkGroup[] = [];
  if (viewer.officer) {
    groups.push({ id: 'to-answer', title: 'For you to answer', hint: 'Given to you by the help desk. Answer before the date shown.', rows: open.filter(r => r.mine && r.status === 'assigned') });
    groups.push({ id: 'to-close', title: 'For you to close', hint: 'You answered these. Record how each one ended.', rows: open.filter(r => r.mine && r.status === 'responded') });
  }
  if (viewer.desk) groups.push({ id: 'needs-officer', title: 'Needs an officer', hint: 'Written down but not yet sent to a grievance officer.', rows: open.filter(r => r.status === 'new' && !lateIds.has(r.id)) });
  groups.push({ id: 'late', title: 'Late', hint: 'Past the answer-by date and not answered yet.', rows: late.filter(r => !(viewer.officer && r.mine)) });
  groups.push({ id: 'with-officer', title: viewer.officer ? 'Other open complaints' : 'With an officer', hint: 'Being looked into. Nothing for you to do unless the devotee asks.', rows: open.filter(r => !lateIds.has(r.id) && r.status !== 'new' && !(viewer.officer && r.mine)) });
  if (!viewer.desk) groups.push({ id: 'needs-officer', title: 'Waiting for the help desk', hint: 'Not yet sent to an officer.', rows: open.filter(r => r.status === 'new' && !lateIds.has(r.id)) });
  return groups.filter(g => g.rows.length);
}
export function workCard(r: Row, href: string, label: (category: string) => string, people: People) {
  const who = r.status === 'new' ? 'Needs an officer' : r.assignee ? (r.mine ? 'With you' : 'With ' + nameOf(people, r.assignee)) : statusWords[r.status] ?? r.status;
  const tone = r.overdue ? 'late' : r.status === 'new' ? 'new' : 'ok';
  return `<a class="grv-card" data-grv-card="${e(r.number)}:${e(r.status)}:${tone}" href="${e(href)}"><span class="grv-card-main"><b>${e(label(r.category))}</b>` +
    `<small>${e(r.number.split('/').slice(-2).join('/'))} · received ${e(dayTime(r.receivedAt))}</small></span>` +
    `<span class="grv-card-who">${e(who)}</span><span class="grv-card-due" data-tone="${tone}">${e(dueWords(r))}</span><span class="grv-card-go" aria-hidden="true">›</span></a>`;
}
