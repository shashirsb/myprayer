// "Open e-ticketing": one guided path for the Executive Officer, read from the registry record and its changes (src/registry.ts).
// Presentation only. Every stop names the people who act next, from the roster, and every form posts to the same endpoint it did
// before (/v1/registry/module/request, /v1/registry/module/submit, /v1/registry/changes, /v1/registry/changes/approve|reject).
// Nothing here decides anything: the stops repeat the checks the registry already makes.
import { escapeHtml } from './drawer.ts';
import { legacyStates, serviceKinds } from './registry.ts';
import type { RegistryChange, TempleRecord } from './registry.ts';
import { roleLabel } from './module-milestones.ts';

export type Person = { name: string; phone?: string; login?: string; you?: boolean };
export type People = Record<string, Person[]>;
export type StopState = 'done' | 'now' | 'waiting' | 'later';
export type Stop = {
  id: 'ask' | 'open' | 'setup' | 'submit' | 'on' | 'staff'; n: number; title: string; state: StopState;
  // Roles that act on this stop, in order. `mine`: the viewer's own role acts here.
  who: string[]; mine: boolean; detail: string; status?: string; wait?: { text: string; href: string; label: string };
  form?: 'request' | 'submit'; action?: { label: string; href: string };
};
type Viewer = { role: string; eoFinal?: boolean };

const e = escapeHtml;
const day = (iso?: string) => iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }) : '';
export const phoneText = (phone?: string) => phone ? phone.replace(/^(\+91)?(\d{5})(\d{5})$/, '$2 $3') : '';
const phoneHref = (phone: string) => 'tel:' + (phone.startsWith('+') ? phone : '+91' + phone.replace(/\D/g, ''));
export const REQUEST_REASON = 'We want to sell darshan and seva tickets at the counter and gate.';
export const SUBMIT_REASON = 'Darshan and seva, prices and time slots are set up. Please switch e-ticketing on.';
export const FORWARD_REASON = 'Forwarding the temple’s request to open e-ticketing setup.';
export const APPROVE_REASON = 'Checked the temple and its request. Approved.';

export function ticketingStops(temple: TempleRecord, changes: RegistryChange[], viewer: Viewer, staff?: Record<string, number> | null): Stop[] {
  const state = legacyStates[temple.ticketing.state] ?? temple.ticketing.state;
  const pending = changes.find(c => c.status === 'pending' && (c.kind === 'ticketing' || c.kind === 'activation'));
  const toActive = pending && (pending.kind === 'activation' || pending.proposed.ticketing.state === 'active');
  const open = state === 'active';
  const setupOpen = open || state === 'configuring' || state === 'awaiting_approval';
  const eo = viewer.role === 'executive-officer';
  const supervisor = viewer.eoFinal ? 'ticketing-supervisor' : 'executive-officer';
  const closed = state === 'suspended' || state === 'retired';
  const asking = state === 'requested' || (!!pending && !toActive && !setupOpen);
  const ask: Stop = { id: 'ask', n: 1, title: closed ? 'Ask the Ministry to reopen e-ticketing' : 'Ask the Ministry', who: ['executive-officer'], mine: eo,
    state: setupOpen || asking ? 'done' : 'now',
    detail: 'Tell the Ministry which services you will sell. Darshan and seva are ticked for you; change them if needed.',
    status: setupOpen ? 'Done' : asking ? 'Sent ' + day(temple.updatedAt) : closed ? 'E-ticketing is ' + state : undefined, form: setupOpen || asking ? undefined : 'request' };
  const openStop: Stop = { id: 'open', n: 2, title: 'Ministry opens setup', who: pending && !toActive ? ['registry-approver'] : ['registry-operator', 'registry-approver'], mine: false,
    state: setupOpen ? 'done' : asking ? 'waiting' : 'later',
    detail: pending && !toActive ? 'The registry operator has forwarded your request. A registry approver now approves it.'
      : 'A registry operator forwards your request, then a different registry approver approves it. Setup opens as soon as it is approved.',
    status: setupOpen ? 'Done' : pending && !toActive ? 'Forwarded ' + day(pending.proposedAt) : asking ? 'With the Ministry' : undefined,
    wait: !setupOpen && eo ? { text: 'While you wait, get your ticketing supervisor on the roster.', href: '/temple/staff', label: 'Open staff and roster' } : undefined };
  const setup: Stop = { id: 'setup', n: 3, title: 'Set up tickets and prices', who: [supervisor], mine: viewer.role === supervisor || (eo && state === 'configuring'),
    state: open || state === 'awaiting_approval' ? 'done' : state === 'configuring' ? 'now' : 'later',
    detail: (viewer.eoFinal ? 'The ticketing supervisor adds each darshan and seva, proposes its price and opens time slots. ' : 'Add each darshan and seva, propose its price and open time slots. ') +
      (eo ? 'You approve each price.' : 'The Executive Officer approves each price.'),
    status: open || state === 'awaiting_approval' ? 'Done' : state === 'configuring' ? 'In progress' : undefined,
    action: state === 'configuring' ? { label: 'Open the catalogue', href: '/temple/catalogue' } : undefined };
  const submit: Stop = { id: 'submit', n: 4, title: 'Ask the Ministry to switch on', who: ['executive-officer'], mine: eo,
    state: open || state === 'awaiting_approval' ? 'done' : state === 'configuring' ? 'now' : 'later',
    detail: 'When the prices are approved and the first slots are open, send the temple for switch-on.',
    status: open ? 'Done' : state === 'awaiting_approval' ? 'Sent ' + day(pending?.proposedAt ?? temple.updatedAt) : undefined,
    form: state === 'configuring' ? 'submit' : undefined };
  const on: Stop = { id: 'on', n: 5, title: 'Ministry switches on', who: ['registry-approver'], mine: false,
    state: open ? 'done' : state === 'awaiting_approval' ? 'waiting' : 'later',
    detail: 'A registry approver checks the setup and switches e-ticketing on. Sales start the moment it is on.',
    status: open ? 'On' : state === 'awaiting_approval' ? 'With the Ministry' : undefined };
  const stops = [ask, openStop, setup, submit, on];
  if (open) {
    const roles = ['cashier', 'gate-verifier'];
    const missing = staff ? roles.filter(r => !staff[r]) : [];
    stops.push({ id: 'staff', n: 6, title: 'Assign a cashier and a gate verifier', who: ['access-administrator', 'executive-officer'], mine: eo || viewer.role === 'access-administrator',
      state: !staff || missing.length ? 'now' : 'done', detail: 'The access administrator proposes each person and their counter; you approve. Selling starts when a cashier signs in at a counter.',
      status: staff ? roles.map(r => roleLabel(r) + ' ' + (staff[r] ?? 0)).join(' · ') : undefined, action: { label: 'Open staff and roster', href: '/temple/staff' } });
  }
  return stops;
}

export const currentStop = (stops: Stop[]) => stops.find(s => s.state === 'now' || s.state === 'waiting') ?? stops.find(s => s.state === 'later') ?? stops[stops.length - 1];
export const doneCount = (stops: Stop[]) => stops.filter(s => s.state === 'done').length;

export function personLine(p: Person, role?: string) {
  const parts = [e(p.name) + (p.you ? ' (you)' : ''), role ? e(roleLabel(role)) : '',
    p.phone ? `<a class="path-phone" href="${e(phoneHref(p.phone))}">${e(phoneText(p.phone))}</a>` : ''].filter(Boolean);
  return `<span class="path-person">${parts.join(' · ')}</span>`;
}
// The people who act on a stop, by name and phone; a role with nobody on the roster says so instead of a login.
export function whoBlock(stop: Stop, people: People, heading = 'Who has this now') {
  const rows = stop.who.map(role => {
    const holders = people[role] ?? [];
    if (!holders.length) return `<li><span class="path-person">${e(roleLabel(role))} · nobody on the roster yet</span></li>`;
    return holders.slice(0, 3).map(p => `<li>${personLine(p, role)}</li>`).join('');
  }).join('');
  return `<div class="path-who"><b>${e(heading)}</b><ul>${rows}</ul></div>`;
}
function helpBlock(stop: Stop, people: People) {
  const first = stop.who.map(r => people[r]?.find(p => !p.you)).find(Boolean);
  const call = first ? `Call ${e(first.name)}${first.phone ? ` on <a href="${e(phoneHref(first.phone))}">${e(phoneText(first.phone))}</a>` : ''} if nothing has changed after a working day.`
    : 'Nobody holds this role yet. Ask the Ministry office for your district who to call.';
  return `<details class="path-help"><summary>Need help?</summary><p>${call}</p><p>Say which temple you are calling about and which step you are on. There is no ticket desk for staff yet; a phone call is the way.</p></details>`;
}

export type PathForms = { request?: string; submit?: string };
// The card: one stop open at a time, the rest as a short list. `more` holds everything that used to stand on the page (facts, history, forms).
export function pathCard(stops: Stop[], people: People, options: { forms?: PathForms; more?: string; moreLabel?: string }) {
  const current = currentStop(stops);
  const total = stops.filter(s => s.id !== 'staff').length;
  const lead = stops.every(s => s.state === 'done') ? 'E-ticketing is on. Tickets can be sold at the counter and checked at the gate.'
    : currentStop(stops).id === 'staff' ? 'E-ticketing is on. One more thing before selling starts.'
    : `Sell darshan and seva tickets at the counter and gate. <strong>${doneCount(stops)} of ${total} steps done.</strong>`;
  // Every stop the viewer can act on now is open (setup and switch-on come together); the first is the current one.
  const items = stops.map(stop => {
    const here = stop === current || (stop.state === 'now' && current.state === 'now');
    const mark = stop.state === 'done' ? '✓' : stop.state === 'waiting' ? '◷' : String(stop.n);
    const head = `<span class="path-mark" data-mark="${stop.state}" aria-hidden="true">${mark}</span>`;
    if (!here) return `<li data-stop="${stop.id}:${stop.state}">${head}<div><b>${e(stop.title)}</b>${stop.status ? `<small>${e(stop.status)}</small>` : ''}</div></li>`;
    const body = [`<h3>${e(stop.title)}</h3>`, `<p>${e(stop.detail)}</p>`];
    if (stop.state === 'waiting') body.push(whoBlock(stop, people));
    else if (!stop.mine) body.push(whoBlock(stop, people, 'Whose turn'));
    else if (stop.who.length > 1 || !stop.who.includes('executive-officer')) body.push(whoBlock(stop, people, 'Who acts'));
    if (stop.form && options.forms?.[stop.form]) body.push(options.forms[stop.form]!);
    if (stop.action) body.push(`<a class="button path-action" href="${e(stop.action.href)}">${e(stop.action.label)}</a>`);
    if (stop.wait) body.push(`<p class="path-wait">${e(stop.wait.text)} <a href="${e(stop.wait.href)}">${e(stop.wait.label)}</a></p>`);
    if (stop.state === 'waiting' || stop.id === 'open' || stop.id === 'on') body.push(helpBlock(stop, people));
    else if (stop.id !== 'ask') body.push(helpBlock(stop, people));
    return `<li class="path-now" data-stop="${stop.id}:${stop.state}"${stop === current ? ' aria-current="step"' : ''}>${head}<div>${body.join('')}</div></li>`;
  }).join('');
  const more = options.more ? `<details class="path-more"><summary>${e(options.moreLabel ?? 'More details')}</summary>${options.more}</details>` : '';
  return `<section class="eticket-path" data-eticket-path="${e(current.id)}:${e(current.state)}"><p class="path-lead">${lead}</p><ol class="path-stops">${items}</ol>${more}</section>`;
}

// What the Executive Officer's desk shows for the path: the current stop as the one thing to do, with the person who holds it.
export function pathStep(stops: Stop[], people: People) {
  const stop = currentStop(stops);
  const holder = stop.who.map(r => ({ role: r, person: people[r]?.find(p => !p.you) })).find(h => h.person);
  const person = holder?.person ? { name: holder.person.name, role: roleLabel(holder.role), phone: holder.person.phone, phoneText: phoneText(holder.person.phone) } : undefined;
  const done = doneCount(stops), total = stops.filter(s => s.id !== 'staff').length;
  const status = stop.state === 'waiting' ? 'With the Ministry' : stop.state === 'done' ? 'E-ticketing is on' : stop.mine ? 'Needs you to start' : 'Waiting on your team';
  const title = stop.state === 'done' ? 'E-ticketing is on' : stop.id === 'ask' ? 'Open e-ticketing: ask the Ministry' : 'Open e-ticketing: ' + stop.title;
  const detail = stop.state === 'waiting' ? `${stop.detail} Nothing for you to do until the Ministry answers${stop.status?.startsWith('Sent') || stop.status?.startsWith('Forwarded') ? ' (' + stop.status.charAt(0).toLowerCase() + stop.status.slice(1) + ')' : ''}.`
    : stop.state === 'done' ? 'Tickets can be sold at the counter and checked at the gate.' : stop.detail;
  const action = stop.state === 'waiting' ? 'See the steps' : stop.form === 'request' ? 'Send the request' : stop.form === 'submit' ? 'Send for switch-on' : stop.action?.label ?? 'See the steps';
  const href = stop.action && stop.id !== 'staff' ? stop.action.href : stop.id === 'staff' ? '/temple/staff' : '/temple/settings';
  return { status, title, detail, action, href, waiting: stop.state === 'waiting', done, total, person, module: 'E-ticketing' };
}
export type PathStep = ReturnType<typeof pathStep>;

// Ministry side: the request as one card with the one action the viewer takes, people named and phones shown.
export function ministryTicketingCard(temple: TempleRecord, changes: RegistryChange[], people: People, viewer: { propose: boolean; decide: boolean; personId: string }) {
  const state = legacyStates[temple.ticketing.state] ?? temple.ticketing.state;
  const pending = changes.find(c => c.status === 'pending' && (c.kind === 'ticketing' || c.kind === 'activation'));
  const eo = people['executive-officer']?.[0];
  const askedBy = eo ? `Asked by ${personLine(eo, 'executive-officer')}` : 'Asked by the temple’s Executive Officer (nobody holds the role on the roster yet)';
  const kinds = temple.ticketing.kinds.length ? temple.ticketing.kinds : [...serviceKinds];
  const boxes = serviceKinds.map(kind => `<label class="check"><input type="checkbox" name="${kind}"${kinds.includes(kind) ? ' checked' : ''}> ${kind === 'darshan' ? 'Darshan' : 'Seva'}</label>`).join('');
  const reason = (name: string, value: string) => `<label>Reason (you can change it) <textarea name="reason" maxlength="250" required>${e(value)}</textarea></label>`;
  const form = (endpoint: string, name: string, fields: string, label: string) =>
    `<form data-drawer-form data-form="${name}" action="/v1/registry/${endpoint}" method="post">${fields}<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;
  const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${e(value)}">`;
  const nameOf = (login: string) => Object.values(people).flat().find(p => p.login === login || p.name === login);
  const wrap = (title: string, body: string, kind: string) => `<section class="eticket-path ministry-card" data-ministry-card="${kind}"><h2>${title}</h2>${body}</section>`;
  if (!pending && state === 'requested' && viewer.propose) {
    const goes = whoBlock({ who: ['registry-approver'] } as Stop, people, 'Goes to');
    return wrap(`${e(temple.name)} asks to open e-ticketing`, `<p>${askedBy} on ${e(day(temple.updatedAt))}. Services: ${e(kinds.join(', '))}.</p>` +
      '<p>Check the temple, then forward the request. A different registry approver opens setup; selling stays off until the temple is switched on later.</p>' +
      form('changes', 'propose', hidden('temple', temple.id) + hidden('state', 'configuring') + `<fieldset><legend>Services</legend>${boxes}</fieldset>` + reason('reason', FORWARD_REASON), 'Forward for approval') + goes, 'forward');
  }
  if (pending) {
    const switchOn = pending.kind === 'activation' || pending.proposed.ticketing.state === 'active';
    const toSetup = pending.kind === 'ticketing' && pending.proposed.ticketing.state === 'configuring';
    const title = switchOn ? `Switch e-ticketing on at ${e(temple.name)}` : toSetup ? `Open e-ticketing setup at ${e(temple.name)}` : `E-ticketing change at ${e(temple.name)}`;
    const by = nameOf(pending.proposedBy);
    const forwarded = `${switchOn && pending.kind === 'activation' ? 'Sent' : 'Forwarded'} by ${by ? personLine(by) : e(pending.proposedBy)} on ${e(day(pending.proposedAt))}: “${e(pending.reason)}”`;
    if (viewer.decide && pending.proposedBy !== viewer.personId) {
      const after = switchOn ? 'Approving switches e-ticketing on: the temple can sell from that moment.' : 'Approving opens setup only. The temple sets up tickets and prices, then asks again to switch on.';
      return wrap(title, `<p>${askedBy}. ${forwarded}</p><p>${after}</p>` +
        form('changes/approve', 'approve', hidden('change', pending.id) + reason('reason', APPROVE_REASON), 'Approve') +
        form('changes/reject', 'reject', hidden('change', pending.id) + '<label>Why it goes back <textarea name="reason" maxlength="250" required placeholder="Tell the temple what to fix"></textarea></label>', 'Send back'), 'decide');
    }
    const waitingOn = whoBlock({ who: ['registry-approver'] } as Stop, people, 'Waiting for');
    return wrap(title, `<p>${forwarded}.</p>${waitingOn}`, 'waiting');
  }
  if (state === 'configuring') return wrap(`${e(temple.name)} is setting up e-ticketing`, `<p>Setup is open. ${askedBy}. The temple adds tickets and prices, then asks to switch on; you will see that request here.</p>`, 'setup');
  if (state === 'active') return wrap(`E-ticketing is on at ${e(temple.name)}`, `<p>Services: ${e(kinds.join(', '))}. ${eo ? 'Executive Officer: ' + personLine(eo) + '.' : ''}</p>`, 'on');
  return '';
}
