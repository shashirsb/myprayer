import { homeAction } from './home-action.ts';
import type { HomeAction } from './home-action.ts';
// Role view (optional, per role): the same modules, permissions and server checks as the classic view, arranged as the person's work.
// The home page shows one thread per module this assignment can reach. A thread's lineage is built from records only:
//   - "waiting on you": live queues the person can decide (refunds, reprints, gate exceptions), the counter board for cashiers, and,
//     for Ministry officers, temples in their scope with open exceptions or an inspection due;
//   - "moving" and "closed": the evidence chain of this temple, limited to the person's own actions and later actions by others on
//     the same records (others are named by role, never by person);
//   - "your part": the next step this role takes in the module (a link; nothing is decided on this page).
// Classic view stays the default and is unchanged. The choice is remembered per role in a first-party cookie, not on the account.
import { escapeHtml } from './drawer.ts';
import type { EvidenceEvent } from './evidence.ts';
import { icon } from './layout.ts';
import type { NavGroup } from './layout.ts';
import { handoff, nextMilestone, moduleHome, readinessLine } from './module-milestones.ts';
import type { Readiness } from './module-milestones.ts';

export const viewCookie = '__Host-myp_view';
const roleId = /^[a-z0-9-]{1,60}$/;

// Roles with role view switched on (cookie value: role ids joined by '.').
export function viewRoles(header: string | undefined): Set<string> {
  const entries = (header ?? '').split(';').map(v => v.trim()).filter(v => v.startsWith(viewCookie + '='));
  if (entries.length !== 1) return new Set();
  return new Set(entries[0].slice(viewCookie.length + 1).split('.').filter(r => roleId.test(r)).slice(0, 80));
}
export function viewCookieHeader(roles: Set<string>) {
  const value = [...roles].filter(r => roleId.test(r)).slice(0, 80).join('.');
  return `${viewCookie}=${value}; Path=/; Max-Age=${value ? 31536000 : 0}; HttpOnly; Secure; SameSite=Strict`;
}

// The Classic / Role view switch in the top bar (two small forms; drawer.js posts them and opens the home page).
export function viewToggle(on: boolean) {
  const option = (view: 'classic' | 'role', label: string) => {
    const current = (view === 'role') === on;
    return `<form method="post" action="/v1/role-view" data-drawer-form data-form="role-view-${view}"><input type="hidden" name="view" value="${view}">` +
      `<button type="submit" class="view-option" aria-pressed="${current}"${current ? ' data-current' : ''}>${label}</button><span class="sr-only" data-form-error role="alert"></span></form>`;
  };
  return `<div class="view-toggle" role="group" aria-label="Page view" data-view-toggle="${on ? 'role' : 'classic'}">${option('classic', 'Classic view')}${option('role', 'Role view')}</div>`;
}

// ---- Threads -------------------------------------------------------------------------------------------------------------------------
export type StepState = 'waiting' | 'done' | 'refused' | 'next' | 'later' | 'others';
export type Step = { state: StepState; title: string; detail?: string; href?: string; at?: string; ref?: { seq: number; hash: string; href?: string }; badges?: string[] };
export type Thread = { id: string; title: string; href: string; art?: string; iconName: string; summary: string; steps: Step[]; deadline?: string; milestones?: boolean; line?: string };

// Approved art for each module (one picture per thread; a picture is never repeated on the page).
const moduleArt: Record<string, string> = {
  eticketing: 'ticketing-1', counter: 'print-counter', gate: 'ticket-3', refunds: 'ticketing-4', funds: 'scene-funds', accommodation: 'scene-accommodation',
  housekeeping: 'scene-housekeeping', prasada: 'scene-prasada', kitchen: 'scene-kitchen', stores: 'scene-stores', assets: 'scene-assets', estate: 'scene-estate',
  grievances: 'scene-grievances', rituals: 'scene-rituals', governance: 'scene-governance', staffing: 'scene-staffing', sanitation: 'scene-sanitation',
  festivals: 'scene-festivals', oversight: 'scene-oversight', tenders: 'scene-tenders', heritage: 'scene-heritage', amenities: 'scene-amenities',
  institutions: 'scene-institutions', devotee: 'stay-2', devices: 'ticket-2', policies: 'ticketing-3', 'upi-setup': 'stay-4', audit: 'ministry-audit', 'hospitality-accounts': 'stay-4',
  // Ministry surfaces.
  districts: 'ministry-inspections', registry: 'ministry-registry', catalogue: 'ticketing-2', hospitality: 'stay-3', modules: 'ministry-performance',
};
// The part this role plays in each module (the same wording as the classic overview's next steps, shortened).
const duty: Record<string, string> = {
  eticketing: 'Continue e-ticketing setup: module approval, tariffs, Ministry review or slots.', counter: 'Open a hold, take payment, issue the receipt and print the tickets.',
  gate: 'Admit one person per ticket inside its booked slot, and decide exceptions.', refunds: 'Approve, reject or retry refunds, and reconcile the day.',
  funds: 'Record donations, reconcile them with deposits and witness hundi counts.', accommodation: 'Today\'s arrivals, guests in house and departures.',
  housekeeping: 'Claim a room to clean, mark it cleaned and wait for inspection.', prasada: 'Issue coupons for a service slot and serve them at the counter.',
  kitchen: 'Plan a slot, record batches from stock lots and reconcile served and wasted.', stores: 'Raise a purchase request, receive the delivery by lot and issue it.',
  assets: 'Register, verify and look after assets; report faults for repair and sign-off.', estate: 'Propose leases for approval, raise demands and record receipts.',
  grievances: 'Triage new complaints, follow up overdue cases and record the response.', rituals: 'Schedule approved sevas, assign priests and record fulfilment.',
  governance: 'Propose resolutions, vote, sign independently and answer findings before their deadlines.', staffing: 'Roster workers into shifts, record attendance and propose the budget.',
  sanitation: 'Schedule rounds, inspect independently and close each failure with a corrective action.', festivals: 'Plan the festival, get it approved, roster shifts and run the control room.',
  oversight: 'Answer each red flag with what was done and a remediation plan.', tenders: 'Draft, sanction and publish tenders, evaluate bids and follow the works.',
  heritage: 'Value items, issue them for rituals with independent authorisation and keep them insured.', amenities: 'Staff the counters, take deposits against claim tokens and hand custody over.',
  institutions: 'Run the capabilities the Ministry has activated and publish approved cards.', devotee: 'Devotee bookings, entitlements, closures, waitlists and giving.',
  devices: 'Register, assign, disable and enroll devices.', policies: 'Propose and approve temple policy values.', 'upi-setup': 'Connect the temple\'s own Razorpay account for UPI, approve it and test it.', audit: 'Filter evidence, open an event or trace a receipt.',
  'hospitality-accounts': 'Payments, refunds, deposits and settlements; exceptions and exports.',
  districts: 'Temples in your scope: inspection status and open exceptions.', registry: 'Review institutions and registry changes.',
  catalogue: 'Publish statewide definitions or review temple offerings.',
};
// Where the escalation goes when this role does not act (shown as a dashed future step; the wording is the module's own rule).
const escalation: Record<string, string> = {
  oversight: 'An unanswered flag moves up to the district and state officers.',
  grievances: 'A case past its response deadline is followed up as overdue.',
  refunds: 'Refund decisions are independent: the person who requested a refund cannot decide it.',
};

// Which module an evidence action belongs to.
export function moduleOf(action: string): string | null {
  const [head, second = ''] = action.split('.');
  if (head === 'ticketing') return ['item', 'tariff', 'slot', 'offering', 'module'].includes(second) ? 'eticketing' : second === 'admission' ? 'gate' : 'counter';
  const map: Record<string, string> = {
    catalogue: 'eticketing', registry: 'eticketing', payment: 'counter', refund: 'refunds', finance: 'refunds', funds: 'funds', hundi: 'funds', giving: 'funds', bank: 'funds',
    accommodation: 'accommodation', housekeeping: 'housekeeping', prasada: 'prasada', kitchen: 'kitchen', procurement: 'stores', stores: 'stores', assets: 'assets',
    maintenance: 'assets', estate: 'estate', grievance: 'grievances', ritual: 'rituals', governance: 'governance', 'governance-automation': 'staffing', staffing: 'staffing',
    sanitation: 'sanitation', festival: 'festivals', oversight: 'oversight', tender: 'tenders', works: 'tenders', heritage: 'heritage', amenity: 'amenities',
    institutional: 'institutions', devotee: 'devotee', queue: 'devotee', device: 'devices', policy: 'policies',
  };
  if (head === 'hospitality') return ['accounts', 'payment'].includes(second) ? 'hospitality-accounts' : 'accommodation';
  return map[head] ?? null;
}
// Reads, boards and lists are evidenced too; they are not steps of a record's life.
const readOnly = /\.(read|overview|list|queue|board|dashboard|choices|lineage|oversight|hub|operations|people|records)$|\.read\.|^audit\./;
const verb = (action: string) => { const rest = action.split('.').slice(1).join(' ').replace(/[_-]/g, ' ').trim(); return rest ? rest[0].toUpperCase() + rest.slice(1) : action; };
const roleName = (role?: string) => role ? (role[0].toUpperCase() + role.slice(1)).replace(/[._-]/g, ' ') : 'Another person';
const outcomeState: Record<string, StepState> = { allowed: 'done', denied: 'refused', failed: 'refused', pending: 'waiting' };

// Recent activity per module: the person's own actions in this scope, and later actions by others on the same records.
export function activityByModule(events: EvidenceEvent[], personId: string, institution: string | null, now: Date, days = 14, auditHref?: string) {
  const since = now.getTime() - days * 86400_000;
  const scoped = events.filter(e => (!institution || e.institution === institution) && !readOnly.test(e.action) && Date.parse(e.at) >= since && moduleOf(e.action));
  const mine = new Set(scoped.filter(e => e.actor === personId && e.record).map(e => e.record!));
  const out = new Map<string, Step[]>();
  for (const e of scoped) {
    if (e.actor !== personId && !(e.record && mine.has(e.record))) continue;
    const module = moduleOf(e.action)!;
    const who = e.actor === personId ? 'You' : roleName(e.role);
    const step: Step = { state: outcomeState[e.outcome] ?? 'done', title: verb(e.action), at: e.at,
      detail: `${who}${e.record ? ' · record ' + e.record.slice(0, 18) : ''}${e.reason ? ' · ' + e.reason.replace(/_/g, ' ') : ''}`,
      ref: { seq: e.seq, hash: e.hash.slice(0, 8), href: auditHref ? `${auditHref}?event=${e.seq}` : undefined } };
    out.set(module, [...(out.get(module) ?? []), step]);
  }
  for (const [k, list] of out) out.set(k, list.sort((a, b) => (b.at ?? '').localeCompare(a.at ?? '')));
  return out;
}

// One thread per reachable destination of the navigation (the same permission-gated list as the sidebar).
export function threadsFromNav(nav: NavGroup[], activity: Map<string, Step[]>, waiting: Map<string, Step[]>) {
  const threads: Thread[] = [];
  for (const g of nav) {
    if (g.id === 'overview') continue;
    const href = g.href ?? g.links?.[0]?.href ?? '#';
    const ids = g.id === 'prasada' ? ['prasada', 'kitchen'] : g.id === 'accommodation' ? ['accommodation', 'housekeeping'] : [g.id];
    const steps = [...ids.flatMap(id => waiting.get(id) ?? []), ...ids.flatMap(id => activity.get(id) ?? [])];
    const part = duty[g.id];
    if (part) steps.push({ state: 'next', title: 'Open ' + g.label, detail: part, href });
    if (escalation[g.id]) steps.push({ state: 'later', title: 'If it waits', detail: escalation[g.id] });
    const links = (g.links ?? []).filter(l => l.href !== href).map(l => l.label);
    threads.push({ id: g.id, title: g.label, href, art: moduleArt[g.id], iconName: g.icon, steps,
      summary: links.length ? 'Also here: ' + links.join(', ') + '.' : '' });
  }
  return threads;
}

export const statusOf = (t: Thread) => t.steps.some(s => s.state === 'waiting') ? 'waiting' : t.steps.some(s => s.state === 'done' || s.state === 'refused') ? 'moving' : 'quiet';
const rank = { waiting: 0, moving: 1, quiet: 2 } as const;
export function orderThreads(threads: Thread[], pinned: string[] = []) {
  const pin = (id: string) => { const i = pinned.indexOf(id); return i < 0 ? pinned.length : i; };
  return [...threads].sort((a, b) => rank[statusOf(a)] - rank[statusOf(b)] || pin(a.id) - pin(b.id));
}

// ---- Rendering -----------------------------------------------------------------------------------------------------------------------
const stateLabel: Record<StepState, string> = { waiting: 'Waiting on you', done: 'Done', refused: 'Refused', next: 'Your part', later: 'Next if nothing happens', others: 'With another role' };
const when = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `<time datetime="${escapeHtml(iso)}">${escapeHtml(d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</time>`;
};
function stepHtml(s: Step) {
  const title = s.href ? `<a href="${escapeHtml(s.href)}">${escapeHtml(s.title)}</a>` : escapeHtml(s.title);
  const ref = s.ref ? (s.ref.href ? `<a class="thread-ref" href="${escapeHtml(s.ref.href)}">#${s.ref.seq} · ${escapeHtml(s.ref.hash)}</a>` : `<span class="thread-ref">#${s.ref.seq} · ${escapeHtml(s.ref.hash)}</span>`) : '';
  const badges = (s.badges ?? []).map(b => `<span class="thread-badge">${escapeHtml(b)}</span>`).join('');
  return `<li class="thread-step" data-step="${s.state}"><span class="thread-dot" aria-hidden="true"></span><div class="thread-body">` +
    `<p class="thread-line"><span class="thread-state">${stateLabel[s.state]}</span><strong>${title}</strong>${badges}${when(s.at)}</p>` +
    (s.detail || ref ? `<p class="thread-detail">${s.detail ? escapeHtml(s.detail) : ''}${ref}</p>` : '') + '</div></li>';
}
function threadHtml(t: Thread, used: Set<string>, open: boolean) {
  const status = statusOf(t);
  const picture = t.art && !used.has(t.art) ? t.art : undefined;
  if (picture) used.add(picture);
  const avatar = picture ? `<img class="thread-avatar" data-art="${picture}" src="/staff/art/${picture}" alt="">` : `<span class="thread-avatar thread-avatar-icon" aria-hidden="true">${icon(t.iconName, 22)}</span>`;
  const waiting = t.steps.filter(s => s.state === 'waiting').length;
  const recent = t.steps.filter(s => s.state === 'done' || s.state === 'refused');
  const visible = t.milestones ? t.steps : [...t.steps.filter(s => s.state === 'waiting'), ...recent.slice(0, 3), ...t.steps.filter(s => s.state === 'next' || s.state === 'later')];
  const earlierOf = t.milestones ? [] : recent.slice(3);
  const earlier = earlierOf;
  const label = t.milestones ? `Not open yet · ${t.steps.filter(s => s.state === 'done').length} of ${t.steps.length} milestones met${waiting ? ` · ${waiting} waiting on you` : ''}` : status === 'waiting' ? `${waiting} waiting on you` : status === 'moving' ? `${recent.length} recent step${recent.length === 1 ? '' : 's'}` : 'No individual steps';
  return `<article class="thread" data-thread="${escapeHtml(t.id)}" data-status="${status}"><header class="thread-head">${avatar}<div>` +
    `<h3><a href="${escapeHtml(t.href)}">${escapeHtml(t.title)}</a></h3>${t.line ?? ''}<p class="thread-meta"><span class="thread-status">${label}</span>${t.summary ? ' · ' + escapeHtml(t.summary) : ''}</p></div></header>` +
    `<details class="thread-steps"${open ? ' open' : ''}><summary>${open ? 'Steps' : 'Show steps'}</summary><ol>${visible.map(stepHtml).join('')}</ol>` +
    (earlier.length ? `<details class="thread-earlier"><summary>Show ${earlier.length} earlier step${earlier.length === 1 ? '' : 's'}</summary><ol>${earlier.map(stepHtml).join('')}</ol></details>` : '') +
    '</details></article>';
}

export type RoleHome = {
  focus?: HomeAction; heading: string; eyebrow: string; roleLabel: string; place: string; scope: string; hero: string;
  threads: Thread[]; switcher: { id: string; label: string; current: boolean; samePlace: boolean }[]; canSeeAudit: boolean; now: Date;
};
export function roleHome(h: RoleHome) {
  const first = h.threads.find(t => !t.milestones && t.href !== '#');
  const focus = h.focus ?? (first ? { label: 'Start here', action: 'Open ' + first.title, href: first.href,
    detail: duty[first.id] ?? 'Check the work available to your current role.' } : undefined);
  const used = new Set<string>([h.hero]);
  const groups = { waiting: [] as Thread[], moving: [] as Thread[], quiet: [] as Thread[] };
  for (const t of h.threads) groups[statusOf(t)].push(t);
  const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  const today = h.now.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' });
  const strip = `<dl class="role-strip"><div><dt>Role</dt><dd>${escapeHtml(h.roleLabel)}</dd></div><div><dt>Place</dt><dd>${escapeHtml(h.place)}</dd></div>` +
    (h.scope ? `<div><dt>Scope</dt><dd>${h.scope}</dd></div>` : '') + `<div><dt>Today</dt><dd>${escapeHtml(today)}</dd></div>` +
    `<div><dt>Your assigned steps</dt><dd data-count="waiting">${groups.waiting.reduce((n, t) => n + t.steps.filter(s => s.state === 'waiting').length, 0)}</dd></div>` +
    `<div><dt>Moving</dt><dd data-count="moving">${groups.moving.length}</dd></div></dl>`;
  // Roles at the same place first (at most six chips); every role stays one step away on the assignment page.
  const chips = [...h.switcher.filter(r => r.current), ...h.switcher.filter(r => !r.current && r.samePlace)].slice(0, 6);
  const more = h.switcher.length - chips.length;
  const switcher = h.switcher.length > 1 ? `<nav class="role-switch" aria-label="Your roles"><strong>Your roles here</strong><ul>${chips.map(r => r.current
    ? `<li><span class="role-chip" aria-current="true">${escapeHtml(r.label)}</span></li>`
    : `<li><form method="post" action="/v1/assignment" data-drawer-form data-form="role-switch"><input type="hidden" name="assignment" value="${escapeHtml(r.id)}"><button type="submit" class="role-chip">${escapeHtml(r.label)}</button><span class="sr-only" data-form-error role="alert"></span></form></li>`).join('')}</ul>${more > 0 ? `<a href="/staff/sign-in?manage">All your roles (${h.switcher.length})</a>` : ''}</nav>` : '';
  const section = (key: keyof typeof groups, title: string, empty: string) => `<section class="thread-group" data-group="${key}"><h2>${title} <span class="thread-count">${groups[key].length}</span></h2>` +
    (groups[key].length ? groups[key].map(t => threadHtml(t, used, key !== 'quiet')).join('') : `<p class="empty">${empty}</p>`) + '</section>';
  return `<div class="role-home" data-role-home>` +
    `<section class="role-hero"><div class="hero-copy"><p class="eyebrow">${escapeHtml(h.eyebrow)}</p><h1 id="page-title" tabindex="-1">${escapeHtml(h.heading)}</h1>` +
    `<p class="hero-line">Your work as ${escapeHtml(h.roleLabel)}, at ${escapeHtml(h.place)}.</p>${homeAction(focus)}</div>` +
    `<img class="role-hero-art" data-art="${h.hero}" src="/staff/art/${h.hero}" alt=""></section>` + strip + switcher +
    section('waiting', 'Your assigned steps', 'No individual steps listed. Check the module queues above for team work.') +
    section('moving', 'Recent activity', 'No recent steps by you in the last 14 days.') +
    section('quiet', 'Your other modules', 'Every module you can reach has recent work above.') +
    `<aside class="role-note" aria-label="What this view can do"><h2>What this view can do</h2><p>It arranges the same work as the classic view. ` +
    `It uses the same permissions and server checks, and it decides nothing itself. Each step opens the module page where the work is done. ` +
    `Guidance may identify the person to contact for a blocked task. Recent steps come from the evidence log${h.canSeeAudit ? ', and each reference opens the event in Audit' : ''}.</p>` +
    `<p>Choose Today to return to the overview. Use My assignment to change your active role.</p></aside></div>`;
}

// Module readiness in the role view (src/module-milestones.ts). A module that is not open shows its milestones as the thread's steps: steps
// this role takes are "waiting on you", steps of other roles are named by role. An open module keeps its thread and gets the one-line status.
export const threadModule: Record<string, string> = {
  counter: 'ticketing', gate: 'ticketing', accommodation: 'accommodation', prasada: 'prasada', rituals: 'rituals', governance: 'governance', staffing: 'governance', oversight: 'oversight', tenders: 'tenders',
  heritage: 'heritage', festivals: 'festivals', amenities: 'amenities', sanitation: 'sanitation', estate: 'estate', grievances: 'grievances', funds: 'funds', eticketing: 'ticketing',
};
export function withReadiness(threads: Thread[], readiness: Map<string, Readiness>, role: string) {
  return threads.map(t => {
    const r = readiness.get(threadModule[t.id] ?? '');
    if (!r) return t;
    if (r.open) return { ...t, line: readinessLine(r, (moduleHome[r.module] ?? t.href) + '?milestones=1') };
    const next = nextMilestone(r);
    const steps: Step[] = r.milestones.map(m => ({ state: m.state === 'done' ? 'done' : m === next && m.roles.includes(role) ? 'waiting' : 'others',
      title: m.title, detail: m === next ? handoff(r, role) : `${m.roles.includes(role) && m.state !== 'done' ? 'Your part' : m.who} · ${m.status}`, href: m.roles.includes(role) ? m.href || undefined : undefined,
      badges: m.block ? [] : ['Needed to work'] }));
    return { ...t, steps, milestones: true, summary: '' };
  });
}
