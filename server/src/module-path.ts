// "Open a module": one guided path for every module that opens through a Ministry decision, generalised from the "Open e-ticketing"
// path (src/eticket-path.ts). Presentation only. The stops are read from the module's readiness milestones (src/module-milestones.ts,
// src/module-catalogue.ts readiness), which repeat the checks the services already make; every form posts to the endpoint it did before:
//   temple:   POST /v1/modules/requests          (the Executive Officer asks; registry.module.request)
//   Ministry: POST /v1/modules/requests/handle   (a registry operator forwards or declines; registry.propose)
//             POST /v1/hospitality/module/decide (a different registry approver approves or rejects; registry.approve)
// Nothing here decides anything.
//
// Adapters: a module whose opening is not a hospitality module request (Fund Collection, src/funds.ts) builds its own Readiness, or its own
// Stop list, and passes it to modulePathCard / modulePathStep; the card, person cards, "While you wait" and "Need help?" are the same.
import { escapeHtml } from './drawer.ts';
import { personCard, phoneText, roleEmptyCard, whoBlock } from './eticket-path.ts';
import type { People, Person, Stop as TicketStop } from './eticket-path.ts';
import { roleLabel } from './module-milestones.ts';
import type { Milestone, Readiness } from './module-milestones.ts';

export type { People, Person };
export type StopState = 'done' | 'now' | 'waiting' | 'later';
export type ModuleStop = {
  id: string; n: number; title: string; state: StopState;
  // Roles that act on this stop. `mine`: the viewer's role acts here. `ministry`: the Ministry acts (the eyebrow says "Waiting on the Ministry").
  who: string[]; mine: boolean; ministry?: boolean; detail: string; status?: string;
  // `form`: a key into the card's forms (the request form); `action`: a link to where the work is done.
  form?: string; action?: { label: string; href: string }; wait?: { text: string; href?: string; label?: string };
  // Needed to work, but nothing refuses on it (setup, rates, staff): never counted as a block.
  soft?: boolean;
};
export type ModuleViewer = { role: string; eoFinal?: boolean };

const e = escapeHtml;
const day = (iso?: string) => iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }) : '';
const phoneHref = (phone: string) => 'tel:' + (phone.startsWith('+') ? phone : '+91' + phone.replace(/\D/g, ''));
// Prefilled, editable reasons (the services require 10 to 300 characters).
export const moduleRequestReason = (label: string) => `We are ready to start using ${label} at our temple. Please open it.`;
export const MODULE_FORWARD_NOTE = 'Checked the temple and its request. Forwarding for approval.';
export const MODULE_APPROVE_REASON = 'Checked the temple and its request. Approved.';

// Modules whose service refuses work until another module is open, beyond the registry's own dependency rules (src/heritage.ts re-checks the
// fund module inside each write). The page shows these as a first stop; the services still decide.
export const modulePrerequisites: Record<string, { module: string; label: string; href: string }[]> = {
  heritage: [{ module: 'funds', label: 'Donations and hundi', href: '/temple/donations' }],
};
// A "must be open first" milestone for a prerequisite the registry does not list (display only).
export function prerequisiteMilestone(prereqs: { label: string; href: string; open: boolean }[]): Milestone | null {
  if (!prereqs.length) return null;
  const missing = prereqs.filter(p => !p.open);
  return { id: 'dependencies', title: 'Open the modules it needs first', who: 'Ministry registry operator', roles: ['registry-operator'], block: true, state: missing.length ? 'todo' : 'done',
    status: missing.length ? 'Not open yet: ' + missing.map(p => p.label).join(', ') : prereqs.map(p => p.label).join(', ') + ' open', href: missing[0]?.href ?? prereqs[0].href, action: 'See ' + (missing[0] ?? prereqs[0]).label };
}

// Plain titles and one-line explanations for the readiness milestones, by milestone id. `label` is the module's name.
function words(m: Milestone, r: Readiness, viewer: ModuleViewer) {
  const eo = viewer.role === 'executive-officer';
  switch (m.id) {
    case 'request': if (r.milestones.some(x => x.id === 'eo')) return { title: r.state !== 'suspended' && r.state !== 'retired' ? 'Ask to open it' : 'Ask to open it again',
      detail: 'The module’s administrator (or the Executive Officer) sends a short request. The EO approves it, then the District Commissioner.' };
      if (r.sole) return { title: r.state === 'not_requested' ? 'Ask the District Commissioner to open it' : 'Ask the District Commissioner to open it again',
      detail: eo ? 'Send a short request. It goes straight to the District Commissioner (DC); nobody else in the Ministry checks it first.' : 'The Executive Officer sends a short request to the District Commissioner.' };
      return { title: r.state === 'not_requested' ? 'Ask the Ministry to open it' : 'Ask the Ministry to open it again',
      detail: eo ? `Send a short request. It goes to the Ministry registry operator for your district.` : `The Executive Officer sends a short request to the Ministry.` };
    case 'eo': return { title: 'Executive Officer approves', detail: eo ? 'Check the request. If you approve, it goes to the District Commissioner.' : 'The Executive Officer checks the request and sends it to the District Commissioner.' };
    // Modules with no temple request (Donations and hundi): the Ministry starts it, so the stop says the Ministry switches it on.
    case 'forward': return r.milestones.some(x => x.id === 'request') ? { title: 'Ministry checks the request', detail: 'A Ministry registry operator checks the temple and forwards the request for approval.' }
      : { title: 'Ministry switches it on', detail: `A Ministry registry operator proposes opening ${r.label} for this temple. The temple does not send a request for this module.` };
    case 'approve': if (r.milestones.some(x => x.id === 'eo')) return { title: 'District Commissioner approves', detail: `One decision. ${r.label} opens the moment the District Commissioner approves.` };
      if (r.sole) return r.milestones.some(x => x.id === 'request') ? { title: 'District Commissioner approves', detail: `One decision by the District Commissioner. ${r.label} opens the moment he approves.` }
      : { title: 'District Commissioner switches it on', detail: `The District Commissioner opens ${r.label} for this temple in one step. The temple does not send a request for this module.` };
      return { title: 'Ministry approves', detail: `A different Ministry officer, the registry approver, approves it. ${r.label} opens the moment it is approved.` };
    case 'dependencies': {
      const names = m.status.replace(/^Not open yet: /, '');
      if (m.state === 'done') return { title: 'Modules it needs are open', detail: m.status };
      // Donations and hundi opens by the Ministry's own proposal (no temple request), so the stop names the Ministry, not a request.
      return m.roles.includes('registry-operator') ? { title: `${names} must be open first`, detail: `${r.label} works only once ${names} is open. The Ministry switches it on for the temple; there is no request to send. Call the registry operator below.` }
        : { title: `${names} must be open first`, detail: `${r.label} works only once ${names} is open. Ask the Ministry for it first, the same way.` };
    }
    case 'setup': return { title: 'Set it up', detail: `Record the first ${m.status.replace(/ \d+/g, '').toLowerCase() || 'setup'} so work can start. Now: ${m.status}.` };
    case 'rates': return { title: 'Approve the prices', detail: `${m.status}. A paid item without an approved price cannot be sold.` };
    case 'staff': return { title: 'Put people on the roster', detail: `Add the people who will do the daily work. Now: ${m.status}.` };
    case 'rules': return { title: 'Department rules', detail: m.status };
    default: return { title: m.title, detail: m.status };
  }
}

// Stops from readiness milestones. The department's rule decisions are not a stop: they block production only, so the card states them in one
// line (rulesLine) and the full milestone table stays under "More details".
export function readinessStops(r: Readiness, viewer: ModuleViewer, options: { setupHref?: string } = {}): ModuleStop[] {
  const list = r.milestones.filter(m => m.id !== 'rules');
  const order = ['dependencies', 'request', 'eo', 'forward', 'approve', 'setup', 'rates', 'staff'];
  list.sort((a, b) => (order.indexOf(a.id) + 100) % 100 - (order.indexOf(b.id) + 100) % 100);
  let first = true;
  return list.map((m, i) => {
    const w = words(m, r, viewer);
    const ministry = m.id === 'forward' || m.id === 'approve' || (m.id === 'dependencies' && (m.roles.includes('registry-operator') || m.roles.includes('deputy-commissioner')));
    // The first unfinished stop is "now" (or "waiting" when the milestone itself is waiting); setup, rates and staff can be worked on in any
    // order once the module is open, so they are "now" too then.
    let state: StopState = m.state === 'done' ? 'done' : m.state === 'waiting' ? 'waiting' : 'later';
    if (state !== 'done' && first) { first = false; if (state === 'later' || (m.id === 'eo' && viewer.role === 'executive-officer')) state = 'now'; }
    else if (state === 'later' && r.open && !m.block) state = 'now';
    const mine = m.roles.includes(viewer.role) || (m.id === 'setup' && viewer.role === 'executive-officer' && m.roles.length === 0);
    const href = m.href === '' ? options.setupHref : m.href;
    const stop: ModuleStop = { id: m.id, n: i + 1, title: w.title, state, who: m.roles.length ? m.roles : ['executive-officer'], mine, ministry, detail: w.detail,
      status: m.state === 'done' ? (m.id === 'approve' ? m.status.replace(/^Active$/, 'Done') : 'Done') : m.state === 'waiting' ? m.status : undefined, soft: !m.block };
    if (m.id === 'request' && state === 'now' && m.roles.includes(viewer.role)) stop.form = 'request';
    else if (m.id === 'eo' && m.state === 'waiting' && viewer.role === 'executive-officer') stop.action = { label: 'Approve or send back', href: '/temple/modules' };
    else if (href && m.action && state !== 'done' && state !== 'waiting' && (mine || m.id === 'dependencies')) stop.action = { label: m.id === 'setup' ? 'Start setting up' : m.id === 'staff' ? 'Open staff and roster' : m.action, href };
    if (state !== 'done' && state !== 'later' && ministry && viewer.role === 'executive-officer') {
      const setup = r.milestones.find(x => x.id === 'staff' && x.state !== 'done');
      stop.wait = setup ? { text: 'Get the people who will do this work onto the roster, so they can start the day it opens.', href: '/temple/staff', label: 'Open staff and roster' }
        : r.milestones.some(x => x.id === 'setup' && x.state !== 'done' && x.roles.length)
          ? { text: `Tell the ${r.milestones.find(x => x.id === 'setup')!.roles.map(roleLabel).join(' or ')} to be ready: they set it up the day it opens.` }
          : { text: 'Nothing to do until the Ministry answers. You will see the change here.' };
    }
    return stop;
  });
}
export const rulesLine = (r: Readiness) => {
  const m = r.milestones.find(x => x.id === 'rules');
  if (!m) return '';
  return `<p class="path-rules" data-module-rules-line="${e(m.state)}"><b>Department rules</b> ${e(m.status)}. ${m.state === 'done' ? 'Decided by the department.' : 'Live use needs the department’s order; the Ministry records it.'}</p>`;
};

export const currentModuleStop = (stops: ModuleStop[]) => stops.find(s => s.state === 'now' || s.state === 'waiting') ?? stops[stops.length - 1];
const hardStops = (stops: ModuleStop[]) => stops.filter(s => !s.soft);

function helpBlock(stop: ModuleStop, people: People, escalate?: Person & { role: string }) {
  const first = stop.who.map(r => ({ role: r, p: people[r]?.find(p => !p.you) })).find(x => x.p);
  const call = first?.p ? `Call ${e(first.p.name)} (${e(roleLabel(first.role))})${first.p.phone ? ` on <a href="${e(phoneHref(first.p.phone))}">${e(phoneText(first.p.phone))}</a>` : ''} if nothing has changed after a working day.`
    : 'Nobody holds this role yet. Ask the Ministry office for your district who to call.';
  const up = escalate ? `<p>Still stuck? Call ${e(escalate.name)} (${e(roleLabel(escalate.role))})${escalate.phone ? ` on <a href="${e(phoneHref(escalate.phone))}">${e(phoneText(escalate.phone))}</a>` : ''}.</p>` : '';
  return `<details class="path-help"><summary>Need help?</summary><p>${call}</p>${up}<p>Say which temple you are calling about and which step you are on. There is no ticket desk for staff yet; a phone call is the way.</p></details>`;
}

export type ModulePathOptions = {
  label: string; forms?: Record<string, string>; more?: string; moreLabel?: string; rules?: string;
  // The Executive Officer, as the person other temple staff call when they are stuck.
  escalate?: Person & { role: string };
};
// The card: one stop open at a time, the rest as a short list. Same markup (and CSS) as the "Open e-ticketing" card.
export function modulePathCard(stops: ModuleStop[], people: People, o: ModulePathOptions) {
  const current = currentModuleStop(stops);
  const hard = hardStops(stops), total = hard.length, done = hard.filter(s => s.state === 'done').length;
  const allDone = stops.every(s => s.state === 'done');
  const open = total > 0 && done === total;
  const lead = allDone ? `${o.label} is open and ready to use.`
    : open ? `${o.label} is open. ${stops.filter(s => s.state !== 'done').length === 1 ? 'One more thing' : 'A few things'} before daily work starts.`
    : current.state === 'waiting' || current.ministry ? `Step ${current.n} of ${total} · with the ${current.ministry ? 'Ministry' : 'team'}`
    : `Step ${current.n} of ${total} · ${current.mine ? 'your turn' : 'your team’s turn'}`;
  const bar = `<div class="path-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="${done} of ${total} steps done">` +
    hard.map(s => `<span data-mark="${s.state}"></span>`).join('') + '</div>';
  const items = stops.map(stop => {
    const here = stop === current || (stop.state === 'now' && stop.mine && current.state !== 'waiting');
    const mark = stop.state === 'done' ? '✓' : stop.state === 'waiting' ? '◷' : String(stop.n);
    const head = `<span class="path-mark" data-mark="${stop.state}" aria-hidden="true">${mark}</span>`;
    const whoLine = stop.who.map(r => roleLabel(r)).join(' or ');
    if (!here) return `<li data-stop="${e(stop.id)}:${stop.state}">${head}<div class="path-row"><b>${e(stop.title)}</b><small>${e(stop.status ?? (stop.state === 'done' ? 'Done' : whoLine))}</small></div></li>`;
    const eyebrow = stop.ministry && !stop.mine ? 'Waiting on the Ministry' : stop.state === 'waiting' ? 'Waiting on your team' : stop.mine ? 'Your turn' : 'Your team’s turn';
    const body = [`<div class="path-head"><span class="path-eyebrow">${eyebrow}</span><h3>${e(stop.title)}</h3><p>${e(stop.detail)}</p></div>`];
    if (stop.state === 'waiting' || (stop.ministry && !stop.mine)) body.push(whoBlock(stop as unknown as TicketStop, people));
    else if (!stop.mine) body.push(whoBlock(stop as unknown as TicketStop, people, 'Whose turn'));
    else if (stop.who.some(r => r !== 'executive-officer')) body.push(whoBlock(stop as unknown as TicketStop, people, 'Who acts'));
    // The request names who receives it, so the Executive Officer knows whom to call later.
    const receiver = people['deputy-commissioner']?.some(p => p.title) ? 'deputy-commissioner' : 'registry-operator';
    if (stop.form === 'request' && people[receiver]?.length) body.push(whoBlock({ who: [receiver] } as TicketStop, people, 'Goes to'));
    if (stop.form && o.forms?.[stop.form]) body.push(`<div class="path-act">${o.forms[stop.form]!}</div>`);
    if (stop.action) body.push(`<div class="path-act"><a class="button path-action" href="${e(stop.action.href)}">${e(stop.action.label)} →</a></div>`);
    if (stop.wait) body.push(`<p class="path-wait"><b>While you wait</b> ${e(stop.wait.text)}${stop.wait.href ? ` <a href="${e(stop.wait.href)}">${e(stop.wait.label ?? 'Open')}</a>` : ''}</p>`);
    if (!stop.form) body.push(helpBlock(stop, people, o.escalate));
    return `<li class="path-now" data-stop="${e(stop.id)}:${stop.state}"${stop === current ? ' aria-current="step"' : ''}>${head}<div class="path-open">${body.join('')}</div></li>`;
  }).join('');
  const more = o.more ? `<details class="path-more"><summary>${e(o.moreLabel ?? 'More details')}</summary><div class="path-more-body">${o.more}</div></details>` : '';
  return `<section class="eticket-path module-path" data-module-path="${e(current.id)}:${e(current.state)}">` +
    `<header class="path-top"><div><span class="path-kicker">Open ${e(o.label)}</span><p class="path-lead">${e(lead)}</p></div><span class="path-count"><strong>${done}</strong>/${total} done</span></header>${bar}` +
    `<ol class="path-stops">${items}</ol>${o.rules ?? ''}${more}</section>`;
}

// The temple's request form (the same fields the module catalogue posts), with the reason prefilled and editable. `data-stay-here` keeps the
// person on the path after sending (assets/staff/drawer.js) instead of jumping to the module catalogue.
export function moduleRequestForm(module: string, label: string, requestKey: string) {
  return `<form data-drawer-form data-stay-here data-form="module-request" action="/v1/modules/requests" method="post">` +
    `<input type="hidden" name="requestKey" value="${e(requestKey)}"><input type="hidden" name="module" value="${e(module)}"><input type="hidden" name="to" value="active">` +
    `<label>Why (you can change it) <textarea name="reason" rows="2" required minlength="10" maxlength="300">${e(moduleRequestReason(label))}</textarea></label>` +
    `<button type="submit">Send the request</button><p role="alert" data-form-error></p></form>`;
}

// What a desk shows for the path: the current stop as the one thing to do, with the person who holds it (same shape as eticket pathStep).
export function modulePathStep(stops: ModuleStop[], people: People, label: string, href: string) {
  const stop = currentModuleStop(stops);
  const holder = stop.who.map(r => ({ role: r, person: people[r]?.find(p => !p.you) })).find(h => h.person);
  const person = holder?.person ? { name: holder.person.name, role: roleLabel(holder.role), phone: holder.person.phone, phoneText: phoneText(holder.person.phone) } : undefined;
  const hard = hardStops(stops), done = hard.filter(s => s.state === 'done').length, total = hard.length;
  const status = stop.state === 'waiting' || (stop.ministry && !stop.mine && stop.state !== 'done') ? (stop.ministry ? 'With the Ministry' : 'Waiting on your team') : stop.state === 'done' ? `${label} is open` : stop.mine ? 'Needs you to start' : 'Waiting on your team';
  const title = stop.state === 'done' ? `${label} is open` : `Open ${label}: ${stop.title.charAt(0).toLowerCase() + stop.title.slice(1)}`;
  const detail = stop.state === 'waiting' ? `${stop.detail} Nothing for you to do until they answer${stop.status ? ' (' + stop.status.charAt(0).toLowerCase() + stop.status.slice(1) + ')' : ''}.` : stop.detail;
  const action = stop.state === 'waiting' ? 'See the steps' : stop.form === 'request' ? 'Send the request' : stop.action?.label ?? 'See the steps';
  return { status, title, detail, action, href: stop.action?.href ?? href, waiting: stop.state === 'waiting', done: Math.min(done, total), total, person, module: label };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Ministry: one card per open request or pending change, with the one action the viewer takes and the people named.
type QueueRequest = { id: string; institution: string; module: string; to: string; reason: string; requestedAt: string; requestedBy: string; requestedRole?: string; eoApproved?: { by: string; at: string; note: string };
  preview: { missingDependencies: string[]; commitments: number; rulesReady: boolean } };
type QueueChange = { id: string; templeId: string; module: string; from: string; to: string; proposedBy: string; proposedAt: string; reason?: string; needsImpact?: boolean };
export type MinistryCardContext = { templeName: string; label: string; people: People; personId: string; canForward: boolean; canDecide: boolean; nameOf: (personId: string) => Person | undefined;
  // ML-1: the viewer is the sole Ministry officer (District Commissioner): one step, no forwarding.
  sole?: boolean };
const verbOf = (to: string) => to === 'active' ? 'open' : to === 'suspended' ? 'pause' : 'close for good';
const wrap = (title: string, body: string, kind: string, eyebrow: string) =>
  `<section class="eticket-path ministry-card" data-ministry-card="${e(kind)}"><span class="path-kicker">${e(eyebrow)}</span><h2>${title}</h2>${body}</section>`;
const reasonField = (name: string, value: string, label = 'Reason (you can change it)') => `<label>${e(label)} <textarea name="${e(name)}" maxlength="250" minlength="5" required>${e(value)}</textarea></label>`;
const postForm = (action: string, name: string, fields: string, label: string) =>
  `<form data-drawer-form data-stay-here data-form="${e(name)}" action="${e(action)}" method="post">${fields}<button type="submit">${e(label)}</button><p role="alert" data-form-error></p></form>`;
const hidden = (name: string, value: string) => `<input type="hidden" name="${e(name)}" value="${e(value)}">`;

export function ministryRequestCard(r: QueueRequest, c: MinistryCardContext) {
  const eo = c.nameOf(r.requestedBy), askRole = r.requestedRole ?? 'executive-officer';
  // MA-1: the module's administrator asked and the Executive Officer approved; both are named.
  const approver = r.eoApproved && r.eoApproved.by !== r.requestedBy ? c.nameOf(r.eoApproved.by) : undefined;
  const asked = (eo ? personCard(eo, askRole, 'Asked by') : roleEmptyCard(askRole, 'Asked by')) + (approver ? personCard(approver, 'executive-officer', 'Approved by the EO') : '');
  const approvers = c.people['registry-approver']?.filter(p => !p.you).slice(0, 2).map(p => personCard(p, 'registry-approver', 'Goes to')).join('') || roleEmptyCard('registry-approver', 'Goes to');
  const facts = [`Asked ${day(r.requestedAt)}`, r.preview.missingDependencies.length ? `Needs first: ${r.preview.missingDependencies.join(', ')}` : '',
    r.preview.commitments ? `${r.preview.commitments} booking(s) or plans already dated` : ''].filter(Boolean).join(' · ');
  const body = `<div class="person-grid">${asked}${c.canForward ? approvers : ''}</div><p class="ministry-facts">${e(facts)} · “${e(r.reason)}”</p>`;
  if (c.sole && c.canForward && c.canDecide) {
    const after = r.to === 'active' ? `Approving opens ${c.label} at the temple at once.` : r.to === 'suspended' ? 'Approving pauses the module at once.' : 'Approving closes the module for good.';
    return wrap(`${e(c.templeName)} asks to ${verbOf(r.to)} ${e(c.label)}`, `<div class="person-grid">${asked}</div><p class="ministry-facts">${e(facts)} · “${e(r.reason)}”</p>` +
      `<p>${e(after)} You are the only Ministry officer, so your decision is final.</p>` +
      `<div class="path-act decide-act">${postForm('/v1/modules/requests/handle', 'module-request-approve', hidden('request', r.id) + hidden('outcome', 'approve') + hidden('returnTo', 'approvals') + reasonField('note', MODULE_APPROVE_REASON, 'Reason (you can change it)'), 'Approve')}` +
      `<details class="decide-back"><summary>Decline instead</summary>${postForm('/v1/modules/requests/handle', 'module-request-decline', hidden('request', r.id) + hidden('outcome', 'decline') +
        '<label>Why it is declined <textarea name="note" maxlength="300" minlength="5" required placeholder="Tell the temple what to fix"></textarea></label>', 'Decline')}</details></div>`,
      'decide', `${c.label} request · needs your decision`);
  }
  if (!c.canForward) return wrap(`${e(c.templeName)} asks to ${verbOf(r.to)} ${e(c.label)}`, body + whoBlock({ who: ['registry-operator'] } as TicketStop, c.people, 'Waiting for'), 'request-waiting', `${c.label} · with the registry operator`);
  return wrap(`${e(c.templeName)} asks to ${verbOf(r.to)} ${e(c.label)}`, body +
    `<p>Check the temple, then forward the request. A different registry approver decides; nothing changes at the temple until then.</p>` +
    `<div class="path-act decide-act">${postForm('/v1/modules/requests/handle', 'module-request-forward', hidden('request', r.id) + hidden('outcome', 'forward') + reasonField('note', MODULE_FORWARD_NOTE, 'Note (you can change it)'), 'Forward for approval')}` +
    `<details class="decide-back"><summary>Decline instead</summary>${postForm('/v1/modules/requests/handle', 'module-request-decline', hidden('request', r.id) + hidden('outcome', 'decline') +
      '<label>Why it is declined <textarea name="note" maxlength="300" minlength="5" required placeholder="Tell the temple what to fix"></textarea></label>', 'Decline')}</details></div>`,
    'forward', `${c.label} request · needs you to forward`);
}

export function ministryChangeCard(ch: QueueChange, c: MinistryCardContext) {
  const by = c.nameOf(ch.proposedBy);
  const byCard = by ? personCard(by, 'registry-operator', 'Forwarded by') : `<div class="person-card person-empty"><b class="person-heading">Forwarded by</b><div class="person-row"><span class="person-avatar" aria-hidden="true">?</span><div><strong>${e(ch.proposedBy)}</strong><small>Ministry</small></div></div></div>`;
  const eo = c.people['executive-officer']?.[0];
  const temple = eo ? personCard(eo, 'executive-officer', 'Temple contact') : '';
  const title = `${ch.to === 'active' ? (ch.from === 'not_requested' ? 'Open' : 'Reopen') : ch.to === 'suspended' ? 'Pause' : 'Close'} ${e(c.label)} at ${e(c.templeName)}`;
  // The forwarded reason starts with the request's internal number (src/module-catalogue.ts handleRequest); people read only the words.
  const said = ch.reason?.replace(/^[A-Z0-9-]+\/MR\/\d+:\s*/, '');
  const quote = `<p class="ministry-facts">Forwarded ${e(day(ch.proposedAt))}${said ? ` · “${e(said)}”` : ''}</p>`;
  const after = ch.to === 'active' ? `Approving opens ${c.label} at the temple from that moment.` : ch.to === 'suspended' ? 'Approving pauses the module: the temple cannot record new work until it is reopened.' : 'Approving closes the module for good.';
  if (c.canDecide && (ch.proposedBy !== c.personId || c.sole) && !ch.needsImpact) {
    return wrap(title, `<div class="person-grid">${byCard}${temple}</div>${quote}<p>${e(after)}</p>` +
      `<div class="path-act decide-act">${postForm('/v1/hospitality/module/decide', 'module-change-approve', hidden('change', ch.id) + hidden('decision', 'approve') + hidden('returnTo', 'module-catalogue') + reasonField('reason', MODULE_APPROVE_REASON), 'Approve')}` +
      `<details class="decide-back"><summary>Send it back instead</summary>${postForm('/v1/hospitality/module/decide', 'module-change-reject', hidden('change', ch.id) + hidden('decision', 'reject') + hidden('returnTo', 'module-catalogue') +
        '<label>Why it goes back <textarea name="reason" maxlength="250" minlength="5" required placeholder="Tell the temple what to fix"></textarea></label>', 'Send back')}</details></div>`,
      'decide', `${c.label} · needs your decision`);
  }
  const why = ch.proposedBy === c.personId ? '<p>You forwarded this. A different registry approver decides.</p>' : ch.needsImpact ? '<p>Check the dated commitments in the table below before deciding.</p>' : '';
  return wrap(title, `<div class="person-grid">${byCard}${temple}</div>${quote}${why}${whoBlock({ who: ['registry-approver'] } as TicketStop, c.people, 'Waiting for')}`, 'waiting', `${c.label} · with the approver`);
}
