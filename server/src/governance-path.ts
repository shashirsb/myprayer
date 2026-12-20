// Staff and governance, person-first (UI only). Builds on the "Open e-ticketing" parts (src/eticket-path.ts): the same stepper, person
// cards with Call and Copy number, "While you wait" and "Need help?". Nothing here decides anything: every stop repeats what the
// governance and staffing overviews already return, and every form posts the same fields to the same endpoint as before.
import { escapeHtml } from './drawer.ts';
import { personCard, phoneText, roleEmptyCard } from './eticket-path.ts';
import type { People, Person } from './eticket-path.ts';
import { roleLabel as baseRoleLabel } from './module-milestones.ts';
import { roleTemplate } from './roles.ts';

const e = escapeHtml;
const labels: Record<string, string> = {
  'hrice-commissioner': 'HR&CE Commissioner', 'department-secretariat': 'Department secretariat', 'state-parishat-member': 'State parishat member',
  'district-parishat-member': 'District parishat member', 'jurisdiction-reviewer': 'Jurisdiction reviewer', 'deputy-commissioner': 'District Commissioner',
  'assistant-commissioner': 'Assistant Commissioner', 'appointed-administrator': 'Temple administrator', 'module-supervisor': 'Staff and shift supervisor',
  'executive-officer': 'Executive Officer', 'access-administrator': 'Staff records officer', 'committee-chair': 'Committee chairperson',
  'committee-member': 'Committee member', 'grant-approver': 'Delegation approver', 'accountant': 'Accountant', 'auditor': 'Auditor', 'trustee': 'Trustee',
  'sanctioner': 'Sanctioning officer', 'inspector': 'Inspector',
};
export const roleName = (role: string) => labels[role] ?? baseRoleLabel(role);
const phoneHref = (phone: string) => 'tel:' + (phone.startsWith('+') ? phone : '+91' + phone.replace(/\D/g, ''));

// ---------------------------------------------------------------- people
// People by role (from access.roleHolders) flattened into a lookup by login, which is the person id the records carry.
export type Directory = { byId: Map<string, Person & { role: string }>; people: People };
export function directory(...groups: People[]): Directory {
  const people: People = {};
  for (const g of groups) for (const [role, list] of Object.entries(g)) people[role] = [...(people[role] ?? []), ...list];
  const byId = new Map<string, Person & { role: string }>();
  for (const [role, list] of Object.entries(people)) for (const p of list) if (p.login && !byId.has(p.login)) byId.set(p.login, { ...p, role });
  return { byId, people };
}
// "Rajesh Hebbar" for a known person id, the id itself otherwise (records made before the roster knew them).
export const nameOf = (dir: Directory | undefined, id: string | undefined) => (id && dir?.byId.get(id)?.name) || id || '';
// A name with role and phone, for tables and history lines.
export function personInline(dir: Directory | undefined, id: string | undefined) {
  const p = id ? dir?.byId.get(id) : undefined;
  if (!p) return e(id ?? '');
  return `<span class="gp-person"><b>${e(p.name)}</b>${p.phone ? ` <a href="${e(phoneHref(p.phone))}">${e(phoneText(p.phone))}</a>` : ''}</span>`;
}
// The options of a person picker: everyone on the roster (or only the roles given), labelled "Name · role · phone", valued by person id.
export function personOptions(dir: Directory | undefined, roles?: string[], exclude: string[] = []): [string, string][] {
  if (!dir) return [];
  const seen = new Set<string>(exclude);
  const out: [string, string][] = [];
  for (const [role, list] of Object.entries(dir.people)) {
    if (roles && !roles.includes(role)) continue;
    for (const p of list) {
      if (!p.login || seen.has(p.login)) continue;
      seen.add(p.login);
      const roles = Object.entries(dir.people).filter(([, l]) => l.some(x => x.login === p.login)).map(([r]) => roleName(r));
      out.push([p.login, [p.name, roles.slice(0, 2).join(', '), phoneText(p.phone)].filter(Boolean).join(' · ')]);
    }
  }
  return out.sort((a, b) => a[1].localeCompare(b[1]));
}
// A <select> person picker that sends the same field as the text box it replaces; with nobody on the roster the old text box stays.
export function personPicker(name: string, label: string, options: [string, string][], fallback: string, extra: { required?: boolean; empty?: string; hint?: string } = {}) {
  if (!options.length) return fallback;
  const opts = [`<option value="">${e(extra.empty ?? 'Choose a person')}</option>`, ...options.map(([v, t]) => `<option value="${e(v)}">${e(t)}</option>`)].join('');
  return `<label>${e(label)}${extra.hint ? `<small class="gp-hint">${e(extra.hint)}</small>` : ''} <select name="${e(name)}" data-person-picker${extra.required === false ? '' : ' required'}>${opts}</select></label>`;
}

// Delegable actions as plain words (the saved value stays the permission itself).
const verbs: Record<string, string> = { approve: 'Approve', propose: 'Propose', read: 'View', sign: 'Sign', vote: 'Vote on', issue: 'Issue', record: 'Record', reconcile: 'Reconcile',
  assign: 'Assign', request: 'Request', decide: 'Decide', respond: 'Answer', comply: 'Report compliance on', close: 'Close', export: 'Export', create: 'Create', act: 'Act on' };
export function permissionWords(permission: string) {
  const parts = permission.split('.');
  const verb = parts.at(-1)!, nouns = parts.slice(0, -1).join(' ').replace(/-/g, ' ');
  return (verbs[verb] ?? verb.charAt(0).toUpperCase() + verb.slice(1)) + ' ' + nouns;
}

// ---------------------------------------------------------------- the set-up path
export type StopState = 'done' | 'now' | 'waiting' | 'later';
export type Stop = { id: string; n: number; title: string; state: StopState; who: string[]; mine: boolean; detail: string; status?: string;
  wait?: { text: string; href?: string; label?: string }; action?: { label: string; href: string }; help?: string; person?: string };

type GovCaseLite = { kind: string; status: string; number: string; subject: string };
export type SetupInput = {
  committee: { live?: boolean; number?: string; members?: { personId: string; seat: string }[] } | null;
  appointment: { personId?: string } | null;
  cases: GovCaseLite[];
  staff: { positions: number; workers: number; shiftsPublished: number; shiftsDraft: number; budgetApproved: boolean; budgetProposed: boolean } | null;
};
const bodyCase = (c: GovCaseLite) => (c.kind === 'committee-constitution' || c.kind === 'administrator-appointment') && c.status !== 'withdrawn';
// Who holds an open case now, by its status (src/governance.ts: draft → routed → advice → reviewed → decided).
export function caseHolders(status: string): string[] {
  return status === 'draft' ? ['department-secretariat'] : status === 'routed' ? ['jurisdiction-reviewer']
    : status === 'advice' ? ['district-parishat-member', 'state-parishat-member']
    : status === 'reviewed' ? ['deputy-commissioner', 'hrice-commissioner'] : [];
}
const caseStage = (status: string) => status === 'draft' ? 'Drafted by the Department secretariat' : status === 'routed' ? 'With the reviewer'
  : status === 'advice' ? 'With the parishat for advice' : status === 'reviewed' ? 'Waiting for the decision' : status === 'decided' ? 'Decided' : status;

// Who can do a step comes from the role templates (read-only), so an EO-final temple shows the accountant and the access administrator
// where they prepare and the Executive Officer where they decide. Roles nobody holds at this temple are left out when someone else can.
export type SetupViewer = { role: string; permissions: string[]; eoFinal: boolean };
export function rolesWith(permission: string, people: People, eoFinal: boolean, fallback: string[]) {
  const all = Object.keys(people).filter(r => roleTemplate(r, eoFinal).includes(permission));
  const held = all.filter(r => (people[r] ?? []).length);
  return held.length ? held : all.length ? all : fallback;
}
// A case number without the institution id in front of it (syn-state/GC/000003 reads GC/000003).
export const caseNo = (n: string) => n.replace(/^[a-z][a-z0-9-]*\//, '');
export function setupStops(v: SetupInput, viewer: SetupViewer, people: People = {}): Stop[] {
  const can = (p: string) => viewer.permissions.includes(p);
  const orgWho = rolesWith('staff.assignment.propose', people, viewer.eoFinal, ['access-administrator']);
  const budgetWho = rolesWith('staff.budget.propose', people, viewer.eoFinal, ['appointed-administrator']);
  const approveWho = rolesWith('staff.budget.approve', people, viewer.eoFinal, ['executive-officer']);
  const governed = !!v.committee?.live || !!v.appointment;
  const open = v.cases.find(c => bodyCase(c) && c.status !== 'decided');
  const asked = governed || !!open;
  const eo = viewer.role === 'executive-officer';
  const ask: Stop = { id: 'ask', n: 1, title: 'Ask the Ministry for a managing committee', who: ['executive-officer'], mine: eo, state: asked ? 'done' : 'now',
    detail: 'Your temple has no committee yet. The Ministry’s Department secretariat opens a case to set one up (or to appoint an administrator). Call them and say which temple you are calling about.',
    status: governed ? 'Done' : open ? 'Case ' + caseNo(open.number) + ' opened' : undefined, person: 'department-secretariat',
    wait: asked ? undefined : { text: 'Set up the office meanwhile (step 3): it does not need the committee.', href: '/temple/staffing', label: 'Open staff and budgets' } };
  const constitute: Stop = { id: 'constitute', n: 2, title: 'Ministry sets up the committee', who: open ? caseHolders(open.status) : ['department-secretariat', 'jurisdiction-reviewer', 'deputy-commissioner'], mine: false,
    state: governed ? 'done' : open ? 'waiting' : 'later',
    detail: open ? `Case ${caseNo(open.number)}: ${caseStage(open.status)}. The case goes from the secretariat to a reviewer${open.status === 'advice' ? ', to the parishat for advice,' : ''} and then to the deciding officer, who names the chairperson, members and trustees.`
      : 'The secretariat drafts a case, a reviewer checks it, and a deciding officer names the chairperson, members and trustees.',
    status: governed ? (v.committee?.live ? 'Committee ' + (v.committee.number ?? '') + ' in force' : 'Administrator appointed') : open ? caseStage(open.status) : undefined,
    wait: open && eo ? { text: 'Nothing for you to do on the case. Set up the office and staff meanwhile.', href: '/temple/staffing', label: 'Open staff and budgets' } : undefined };
  const s = v.staff;
  const officeDone = !!s && s.positions > 0 && s.workers > 0;
  const office: Stop = { id: 'office', n: 3, title: 'Set up the office: positions and workers', who: orgWho, mine: can('staff.assignment.propose'),
    state: officeDone ? 'done' : 'now', detail: 'Add the positions your temple has (for example Superintendent, Clerk), then register each worker, picked by name and phone from your staff list.',
    status: s ? `${s.positions} position${s.positions === 1 ? '' : 's'} · ${s.workers} worker${s.workers === 1 ? '' : 's'}` : undefined,
    action: can('staff.assignment.propose') ? { label: s && s.positions ? 'Register a worker' : 'Add a position', href: s && s.positions ? '/temple/staffing/workers/new' : '/temple/staffing/org/new' } : undefined };
  const shift: Stop = { id: 'shift', n: 4, title: 'Publish the first shift', who: ['module-supervisor'], mine: viewer.role === 'module-supervisor',
    state: s?.shiftsPublished ? 'done' : officeDone ? 'now' : 'later', detail: 'The staff and shift supervisor creates a shift, assigns workers and publishes it. Attendance is marked on published shifts.',
    status: s ? (s.shiftsPublished ? `${s.shiftsPublished} published` : s.shiftsDraft ? `${s.shiftsDraft} draft, not published` : undefined) : undefined,
    action: officeDone && viewer.role === 'module-supervisor' ? { label: 'Create a shift', href: '/temple/staffing/shifts/new' } : undefined };
  const budget: Stop = { id: 'budget', n: 5, title: 'Get the first budget approved', who: s?.budgetProposed ? approveWho : budgetWho,
    mine: s?.budgetProposed ? can('staff.budget.approve') : can('staff.budget.propose'), state: s?.budgetApproved ? 'done' : s?.budgetProposed && !can('staff.budget.approve') ? 'waiting' : 'now',
    detail: s?.budgetProposed ? `The budget is proposed. ${approveWho.map(roleName).join(' or ')} approves it; a large budget also needs a committee resolution.`
      : `${budgetWho.map(roleName).join(' or ')} proposes the year’s budget, line by line. ${approveWho.map(roleName).join(' or ')} approves it.`,
    status: s?.budgetApproved ? 'Approved' : s?.budgetProposed ? 'Proposed, waiting for approval' : undefined,
    action: !s?.budgetApproved && !s?.budgetProposed && can('staff.budget.propose') ? { label: 'Propose a budget', href: '/temple/staffing/budgets/new' }
      : undefined,
    wait: s?.budgetProposed && can('staff.budget.approve') ? { text: 'It is waiting for you: open it from Your work today on Staff and budgets.' } : undefined };
  return [ask, constitute, office, shift, budget];
}
export const currentStop = (stops: Stop[]) => stops.find(s => s.state === 'now' && s.mine) ?? stops.find(s => s.state === 'now' || s.state === 'waiting') ?? stops[stops.length - 1];

function holderCards(roles: string[], people: People, heading?: string) {
  const shown = new Set<string>();   // one person who holds several of these jobs is shown once
  const cards = roles.flatMap(role => {
    const all = (people[role] ?? []).filter(p => !p.you);
    const holders = all.filter(p => !shown.has(p.login ?? p.name));
    for (const p of holders) shown.add(p.login ?? p.name);
    if (!holders.length && all.length) return [];
    return holders.length ? holders.slice(0, 2).map(p => personCard(p, role).replace(e(baseRoleLabel(role)), e(roleName(role)))) : [roleEmptyCard(role).replace(e(baseRoleLabel(role)), e(roleName(role)))];
  }).join('');
  return `<div class="path-who">${heading ? `<b>${e(heading)}</b>` : ''}<div class="person-grid">${cards}</div></div>`;
}
export function needHelp(roles: string[], people: People, what = 'step') {
  const first = roles.map(r => ({ role: r, p: people[r]?.find(p => !p.you) })).find(x => x.p);
  const call = first?.p ? `Call ${e(first.p.name)} (${e(roleName(first.role))})${first.p.phone ? ` on <a href="${e(phoneHref(first.p.phone))}">${e(phoneText(first.p.phone))}</a>` : ''} if nothing has moved after a working day.`
    : 'Nobody holds this role yet. Ask your Executive Officer, or the Ministry office for your district, who to call.';
  return `<details class="path-help"><summary>Need help?</summary><p>${call}</p><p>Say which temple you are calling about and which ${e(what)} you are on. There is no ticket desk for staff yet; a phone call is the way.</p></details>`;
}

// The card: one stop open at a time, the rest as a short list; `more` keeps everything the page showed before.
export function setupCard(stops: Stop[], people: People, options: { kicker: string; doneLead: string; more?: string; moreLabel?: string }) {
  const current = currentStop(stops);
  const total = stops.length, done = stops.filter(s => s.state === 'done').length, allDone = done === total;
  const lead = allDone ? options.doneLead : current.state === 'waiting' ? `Step ${current.n} of ${total} · ${current.id === 'constitute' ? 'with the Ministry' : 'waiting on ' + roleName(current.who[0])}` : `Step ${current.n} of ${total} · ${current.mine ? 'your turn' : 'your team’s turn'}`;
  const bar = `<div class="path-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="${done} of ${total} steps done">` +
    stops.map(s => `<span data-mark="${s.state}"></span>`).join('') + '</div>';
  const items = stops.map(stop => {
    const here = stop === current;
    const mark = stop.state === 'done' ? '✓' : stop.state === 'waiting' ? '◷' : String(stop.n);
    const head = `<span class="path-mark" data-mark="${stop.state}" aria-hidden="true">${mark}</span>`;
    if (!here || allDone) return `<li data-stop="${e(stop.id)}:${stop.state}">${head}<div class="path-row"><b>${e(stop.title)}</b><small>${e(stop.status ?? (stop.state === 'later' ? stop.who.map(roleName).join(' or ') : stop.state === 'now' ? (stop.mine ? 'You can do this now' : roleName(stop.who[0]) + ' can do this now') : ''))}</small></div></li>`;
    const eyebrow = stop.state === 'waiting' ? (stop.id === 'constitute' ? 'Waiting on the Ministry' : 'Waiting on ' + roleName(stop.who[0])) : stop.mine ? 'Your turn' : 'Your team’s turn';
    const body = [`<div class="path-head"><span class="path-eyebrow">${eyebrow}</span><h3>${e(stop.title)}</h3><p>${e(stop.detail)}</p></div>`];
    if (stop.person) body.push(holderCards([stop.person], people, 'Who to call'));
    else if (stop.state === 'waiting') body.push(holderCards(stop.who, people, 'Who has this now'));
    else if (!stop.mine) body.push(holderCards(stop.who, people, 'Whose turn'));
    if (stop.action) body.push(`<div class="path-act"><a class="button path-action" data-opens-drawer href="${e(stop.action.href)}">${e(stop.action.label)} →</a></div>`);
    if (stop.wait) body.push(`<p class="path-wait"><b>While you wait</b> ${e(stop.wait.text)}${stop.wait.href ? ` <a href="${e(stop.wait.href)}">${e(stop.wait.label ?? 'Open')}</a>` : ''}</p>`);
    body.push(needHelp(stop.person ? [stop.person] : stop.who, people));
    return `<li class="path-now" data-stop="${e(stop.id)}:${stop.state}" aria-current="step">${head}<div class="path-open">${body.join('')}</div></li>`;
  }).join('');
  const more = options.more ? `<details class="path-more"><summary>${e(options.moreLabel ?? 'More details')}</summary><div class="path-more-body">${options.more}</div></details>` : '';
  return `<section class="eticket-path gov-path" data-gov-path="${e(current.id)}:${current.state}"${allDone ? ' data-gov-path-done' : ''}>` +
    `<header class="path-top"><div><span class="path-kicker">${e(options.kicker)}</span><p class="path-lead">${e(lead)}</p></div><span class="path-count"><strong>${done}</strong>/${total} done</span></header>${bar}` +
    `<ol class="path-stops">${items}</ol>${more}</section>`;
}

// ---------------------------------------------------------------- task cards (any role)
// One piece of work as a card: what it is, who is involved (person cards), the one action, and what happens next.
export type TaskCard = { kind: string; eyebrow: string; title: string; text?: string; people?: string; action?: string; after?: string; help?: string; more?: string; tone?: 'now' | 'wait' | 'done' };
export function taskCard(c: TaskCard) {
  return `<section class="gov-card" data-gov-card="${e(c.kind)}" data-tone="${c.tone ?? 'now'}"><span class="path-eyebrow">${e(c.eyebrow)}</span><h3>${e(c.title)}</h3>` +
    (c.text ? `<p class="gov-text">${c.text}</p>` : '') + (c.people ?? '') + (c.action ? `<div class="path-act">${c.action}</div>` : '') +
    (c.after ? `<p class="path-wait"><b>What happens next</b> ${c.after}</p>` : '') + (c.help ?? '') +
    (c.more ? `<details class="path-more gov-card-more"><summary>More details</summary><div class="path-more-body">${c.more}</div></details>` : '') + '</section>';
}
export function cardList(title: string, lead: string, cards: string[], empty?: string, cap = 4) {
  if (!cards.length && !empty) return '';
  // A long list shows the first few cards; the rest are one tap away on the same page (every card and form stays in the page).
  const shown = cards.slice(0, cap), rest = cards.slice(cap);
  const list = cards.length ? shown.join('') + (rest.length ? `<details class="gov-rest" data-gov-rest><summary>Show ${rest.length} more</summary>${rest.join('')}</details>` : '') : `<p class="gov-empty">${e(empty!)}</p>`;
  return `<section class="gov-cards" data-gov-cards="${e(title)}"><header><h2>${e(title)}</h2><p>${e(lead)}</p></header>${list}</section>`;
}
// Person cards for ids (records carry person ids); unknown ids show as plain text.
export function peopleCards(dir: Directory | undefined, ids: { id?: string; role?: string; heading?: string }[]) {
  const cards = ids.map(({ id, role, heading }) => {
    const p = id ? dir?.byId.get(id) : undefined;
    if (p) return personCard(p, role ?? p.role, heading).replace(e(baseRoleLabel(role ?? p.role)), e(roleName(role ?? p.role)));
    if (!id && role) {
      const holder = dir?.people[role]?.find(x => !x.you);
      return holder ? personCard(holder, role, heading).replace(e(baseRoleLabel(role)), e(roleName(role))) : roleEmptyCard(role, heading).replace(e(baseRoleLabel(role)), e(roleName(role)));
    }
    return `<div class="person-card person-empty">${heading ? `<b class="person-heading">${e(heading)}</b>` : ''}<div class="person-row"><span class="person-avatar" aria-hidden="true">?</span><div><strong>${e(id ?? 'Nobody yet')}</strong><small>${e(role ? roleName(role) : '')}</small></div></div></div>`;
  }).join('');
  return cards ? `<div class="person-grid">${cards}</div>` : '';
}

// Plain words for the statuses the records carry.
const statusWords: Record<string, string> = {
  effective: 'In effect', 'in-force': 'In force', in_force: 'In force', answered: 'Answer sent', voting: 'Voting open', passed: 'Passed, to be signed', proposed: 'Waiting for approval',
  draft: 'Draft', routed: 'With the reviewer', advice: 'With the parishat', reviewed: 'Waiting for the decision', decided: 'Decided', withdrawn: 'Withdrawn', open: 'Open', overdue: 'Overdue',
  reported: 'Reported, to be checked', verified: 'Checked and closed', returned: 'Sent back', closed: 'Closed', scheduled: 'Scheduled', held: 'Held, minutes to sign', published: 'Published',
  cancelled: 'Cancelled', issued: 'Issued', approved: 'Approved', rejected: 'Rejected', active: 'In force', revoked: 'Revoked', stayed: 'Stayed by a later order', vacated: 'Set aside',
  disposed: 'Closed by the court', modified: 'Changed by a later order', present: 'Present', late: 'Late', absent: 'Absent', excused: 'Excused', inactive: 'Off the roster', done: 'Done',
};
export const statusText = (s: string) => statusWords[s] ?? s.replaceAll('_', ' ').replaceAll('-', ' ');
