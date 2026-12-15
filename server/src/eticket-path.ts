// "Open e-ticketing": one guided path for the Executive Officer, read from the registry record and its changes (src/registry.ts).
// Presentation only. Every stop names the people who act next, from the roster, and every form posts to the same endpoint it did
// before (/v1/registry/module/request, /v1/registry/module/submit, /v1/registry/changes, /v1/registry/changes/approve|reject).
// Nothing here decides anything: the stops repeat the checks the registry already makes.
import { escapeHtml } from './drawer.ts';
import { legacyStates, serviceKinds } from './registry.ts';
import type { RegistryChange, TempleRecord } from './registry.ts';
import { roleLabel } from './module-milestones.ts';

// title: shown in place of the role's name (the District Commissioner standing in for every Ministry role, ML-1).
export type Person = { name: string; phone?: string; login?: string; personId?: string; you?: boolean; title?: string };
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
export const phoneHref = (phone: string) => 'tel:' + (phone.startsWith('+') ? phone : '+91' + phone.replace(/\D/g, ''));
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
    wait: !setupOpen && eo ? { text: 'Get your ticketing supervisor on the roster so prices can be set up the day setup opens.', href: '/temple/staff', label: 'Open staff and roster' } : undefined };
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
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('');
// A person as a card: initials, name, role, and the phone as Call and Copy buttons (tel: link; copy is a client-side nicety).
export function personCard(p: Person, role: string, heading?: string) {
  const phone = p.phone ? `<div class="person-actions"><a class="person-call" href="${e(phoneHref(p.phone))}"><span aria-hidden="true">☎</span> Call ${e(phoneText(p.phone))}</a>` +
    `<button type="button" class="person-copy" data-copy-text="${e(p.phone)}">Copy number</button></div>` : '<p class="person-nophone">No work mobile on the roster</p>';
  return `<div class="person-card" data-person-role="${e(role)}">${heading ? `<b class="person-heading">${e(heading)}</b>` : ''}` +
    `<div class="person-row"><span class="person-avatar" aria-hidden="true">${e(initials(p.name))}</span><div><strong>${e(p.name)}${p.you ? ' (you)' : ''}</strong><small>${e(p.title ?? roleLabel(role))}</small></div></div>${phone}</div>`;
}
export function roleEmptyCard(role: string, heading?: string) {
  return `<div class="person-card person-empty" data-person-role="${e(role)}">${heading ? `<b class="person-heading">${e(heading)}</b>` : ''}` +
    `<div class="person-row"><span class="person-avatar" aria-hidden="true">?</span><div><strong>Nobody yet</strong><small>${e(roleLabel(role))} · not on the roster</small></div></div></div>`;
}
// The people who act on a stop, as cards; a role with nobody on the roster says so instead of a login.
export function whoBlock(stop: Stop, people: People, heading = 'Who has this now') {
  const shown = new Set<string>();
  const cards = stop.who.flatMap(role => {
    // One person may stand in for several roles (ML-1): show them once.
    const holders = (people[role] ?? []).filter(p => !p.personId || !shown.has(p.personId) && !!shown.add(p.personId));
    if (!holders.length && people[role]?.length) return [];
    return holders.length ? holders.slice(0, 3).map(p => personCard(p, role)) : [roleEmptyCard(role)];
  }).join('');
  return `<div class="path-who"><b>${e(heading)}</b><div class="person-grid">${cards}</div></div>`;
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
  const done = doneCount(stops);
  const allDone = stops.every(s => s.state === 'done');
  const lead = allDone ? 'E-ticketing is on. Tickets can be sold at the counter and checked at the gate.'
    : current.id === 'staff' ? 'E-ticketing is on. One more thing before selling starts.'
    : current.state === 'waiting' ? `Step ${current.n} of ${total} · with the Ministry` : `Step ${current.n} of ${total} · ${current.mine ? 'your turn' : 'your team’s turn'}`;
  const bar = `<div class="path-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${Math.min(done, total)}" aria-label="${done} of ${total} steps done">` +
    stops.filter(s => s.id !== 'staff').map(s => `<span data-mark="${s.state}"></span>`).join('') + '</div>';
  const items = stops.map(stop => {
    const here = stop === current || (stop.state === 'now' && current.state === 'now');
    const mark = stop.state === 'done' ? '✓' : stop.state === 'waiting' ? '◷' : String(stop.n);
    const head = `<span class="path-mark" data-mark="${stop.state}" aria-hidden="true">${mark}</span>`;
    const whoLine = stop.who.map(r => roleLabel(r)).join(' or ');
    if (!here) return `<li data-stop="${stop.id}:${stop.state}">${head}<div class="path-row"><b>${e(stop.title)}</b><small>${e(stop.status ?? (stop.state === 'later' ? whoLine : ''))}</small></div></li>`;
    const body = [`<div class="path-head"><span class="path-eyebrow">${stop.state === 'waiting' ? 'Waiting on the Ministry' : stop.mine ? 'Your turn' : 'Your team’s turn'}</span><h3>${e(stop.title)}</h3><p>${e(stop.detail)}</p></div>`];
    if (stop.state === 'waiting') body.push(whoBlock(stop, people));
    else if (!stop.mine) body.push(whoBlock(stop, people, 'Whose turn'));
    else if (stop.who.length > 1 || !stop.who.includes('executive-officer')) body.push(whoBlock(stop, people, 'Who acts'));
    if (stop.form && options.forms?.[stop.form]) body.push(`<div class="path-act">${options.forms[stop.form]!}</div>`);
    if (stop.action) body.push(`<div class="path-act"><a class="button path-action" href="${e(stop.action.href)}">${e(stop.action.label)} →</a></div>`);
    if (stop.wait) body.push(`<p class="path-wait"><b>While you wait</b> ${e(stop.wait.text)} <a href="${e(stop.wait.href)}">${e(stop.wait.label)}</a></p>`);
    if (stop.id !== 'ask') body.push(helpBlock(stop, people));
    return `<li class="path-now" data-stop="${stop.id}:${stop.state}"${stop === current ? ' aria-current="step"' : ''}>${head}<div class="path-open">${body.join('')}</div></li>`;
  }).join('');
  const more = options.more ? `<details class="path-more"><summary>${e(options.moreLabel ?? 'More details')}</summary><div class="path-more-body">${options.more}</div></details>` : '';
  return `<section class="eticket-path" data-eticket-path="${e(current.id)}:${e(current.state)}">` +
    `<header class="path-top"><div><span class="path-kicker">Open e-ticketing</span><p class="path-lead">${lead}</p></div><span class="path-count"><strong>${Math.min(done, total)}</strong>/${total} done</span></header>${bar}` +
    `<ol class="path-stops">${items}</ol>${more}</section>`;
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
export function ministryTicketingCard(temple: TempleRecord, changes: RegistryChange[], people: People, viewer: { propose: boolean; decide: boolean; personId: string; sole?: boolean }) {
  const state = legacyStates[temple.ticketing.state] ?? temple.ticketing.state;
  const pending = changes.find(c => c.status === 'pending' && (c.kind === 'ticketing' || c.kind === 'activation'));
  const eo = people['executive-officer']?.[0];
  const askedBy = eo ? `Asked by ${personLine(eo, 'executive-officer')}` : 'Asked by the temple’s Executive Officer (nobody holds the role on the roster yet)';
  const askedCard = eo ? personCard(eo, 'executive-officer', 'Asked by') : roleEmptyCard('executive-officer', 'Asked by');
  const kinds = temple.ticketing.kinds.length ? temple.ticketing.kinds : [...serviceKinds];
  const boxes = serviceKinds.map(kind => `<label class="check"><input type="checkbox" name="${kind}"${kinds.includes(kind) ? ' checked' : ''}> ${kind === 'darshan' ? 'Darshan' : 'Seva'}</label>`).join('');
  const reason = (name: string, value: string) => `<label>Reason (you can change it) <textarea name="reason" maxlength="250" required>${e(value)}</textarea></label>`;
  const form = (action: string, name: string, fields: string, label: string) =>
    `<form data-drawer-form data-form="${name}" action="${action}" method="post">${fields}<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;
  const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${e(value)}">`;
  const nameOf = (login: string) => Object.values(people).flat().find(p => p.login === login || p.name === login);
  const wrap = (title: string, body: string, kind: string, eyebrow: string) => `<section class="eticket-path ministry-card" data-ministry-card="${kind}"><span class="path-kicker">${e(eyebrow)}</span><h2>${title}</h2>${body}</section>`;
  if (!pending && state === 'requested' && viewer.propose && viewer.decide && viewer.sole) {
    // ML-1: the sole Ministry officer opens setup (or switches e-ticketing on) in one step: his proposal and his approval are recorded together.
    const on = false;
    return wrap(`${e(temple.name)} asks to ${on ? 'switch e-ticketing on' : 'open e-ticketing'}`, `<div class="person-grid">${askedCard}</div>` +
      `<p class="ministry-facts">Asked on ${e(day(temple.updatedAt))} · Services: ${e(kinds.join(', '))}</p>` +
      `<p>${on ? 'Approving switches e-ticketing on: the temple can sell from that moment.' : 'Approving opens setup: the temple sets up tickets and prices, then asks again to switch on.'} You are the only Ministry officer, so your decision is final.</p>` +
      `<div class="path-act">${form('/v1/registry/changes', 'propose-approve', hidden('temple', temple.id) + hidden('state', on ? 'active' : 'configuring') + hidden('approveNow', 'yes') + (on ? '' : `<fieldset><legend>Services</legend>${boxes}</fieldset>`) + reason('reason', APPROVE_REASON), 'Approve')}</div>`,
      'decide', on ? 'E-ticketing switch-on · needs your decision' : 'E-ticketing request · needs your decision');
  }
  if (!pending && state === 'requested' && viewer.propose) {
    const approvers = people['registry-approver']?.length ? people['registry-approver'].slice(0, 2).map(p => personCard(p, 'registry-approver', 'Goes to')).join('') : roleEmptyCard('registry-approver', 'Goes to');
    return wrap(`${e(temple.name)} asks to open e-ticketing`, `<div class="person-grid">${askedCard}${approvers}</div>` +
      `<p class="ministry-facts">Asked on ${e(day(temple.updatedAt))} · Services: ${e(kinds.join(', '))}</p>` +
      '<p>Check the temple, then forward the request. A different registry approver opens setup; selling stays off until the temple is switched on later.</p>' +
      `<div class="path-act">${form('/v1/registry/changes', 'propose', hidden('temple', temple.id) + hidden('state', 'configuring') + `<fieldset><legend>Services</legend>${boxes}</fieldset>` + reason('reason', FORWARD_REASON), 'Forward for approval')}</div>`, 'forward', 'E-ticketing request · needs you to forward');
  }
  if (pending) {
    const switchOn = pending.kind === 'activation' || pending.proposed.ticketing.state === 'active';
    const toSetup = pending.kind === 'ticketing' && pending.proposed.ticketing.state === 'configuring';
    const title = switchOn ? `Switch e-ticketing on at ${e(temple.name)}` : toSetup ? `Open e-ticketing setup at ${e(temple.name)}` : `E-ticketing change at ${e(temple.name)}`;
    const by = nameOf(pending.proposedBy);
    const byRole = pending.kind === 'activation' ? 'executive-officer' : 'registry-operator';
    const byLabel = switchOn && pending.kind === 'activation' ? 'Sent by' : 'Forwarded by';
    const byCard = by ? personCard(by, byRole, byLabel) : `<div class="person-card person-empty"><b class="person-heading">${byLabel}</b><div class="person-row"><span class="person-avatar" aria-hidden="true">?</span><div><strong>${e(pending.proposedBy)}</strong><small>${e(roleLabel(byRole))}</small></div></div></div>`;
    const people2 = pending.kind === 'activation' ? byCard : askedCard + byCard;
    const quote = `<p class="ministry-facts">${e(byLabel.replace(' by', ''))} ${e(day(pending.proposedAt))} · “${e(pending.reason)}”</p>`;
    if (viewer.decide && (pending.proposedBy !== viewer.personId || viewer.sole)) {
      const after = switchOn ? 'Approving switches e-ticketing on: the temple can sell from that moment.' : 'Approving opens setup only. The temple sets up tickets and prices, then asks again to switch on.';
      return wrap(title, `<div class="person-grid">${people2}</div>${quote}<p>${after}</p>` +
        `<div class="path-act decide-act">${form('/v1/registry/changes/approve', 'approve', hidden('change', pending.id) + reason('reason', APPROVE_REASON), 'Approve')}` +
        `<details class="decide-back"><summary>Send it back instead</summary>${form('/v1/registry/changes/reject', 'reject', hidden('change', pending.id) + '<label>Why it goes back <textarea name="reason" maxlength="250" required placeholder="Tell the temple what to fix"></textarea></label>', 'Send back')}</details></div>`,
        'decide', switchOn ? 'E-ticketing switch-on · needs your decision' : 'E-ticketing setup · needs your decision');
    }
    const waitingOn = whoBlock({ who: ['registry-approver'] } as Stop, people, 'Waiting for');
    return wrap(title, `<div class="person-grid">${people2}</div>${quote}${waitingOn}`, 'waiting', 'E-ticketing · with the approver');
  }
  if (state === 'configuring') return wrap(`${e(temple.name)} is setting up e-ticketing`, `<div class="person-grid">${askedCard}</div><p>Setup is open. The temple adds tickets and prices, then asks to switch on; you will see that request here.</p>`, 'setup', 'E-ticketing · setup open');
  if (state === 'active') return wrap(`E-ticketing is on at ${e(temple.name)}`, `<div class="person-grid">${askedCard}</div><p>Services: ${e(kinds.join(', '))}.</p>`, 'on', 'E-ticketing · on');
  return '';
}
