import { homeAction } from './home-action.ts';
import type { HomeAction } from './home-action.ts';
// Today's work: the same modules, permissions and server checks as the service pages, arranged as the person's work.
// It keeps one thread per module this assignment can reach. A thread's lineage is built from records only:
//   - "waiting on you": live queues the person can decide (refunds, reprints, gate exceptions), the counter board for cashiers, and,
//     for Ministry officers, temples in their scope with open exceptions or an inspection due;
//   - "moving" and "closed": the evidence chain of this temple, limited to the person's own actions and later actions by others on
//     the same records (others are named by role, never by person);
//   - "your part": the next step this role takes in the module (a link; nothing is decided on this page).
import { escapeHtml } from './drawer.ts';
import type { EvidenceEvent } from './evidence.ts';
import { icon } from './layout.ts';
import type { NavGroup } from './layout.ts';
import { handoff, nextMilestone, moduleHome, readinessLine } from './module-milestones.ts';
import type { Readiness } from './module-milestones.ts';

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
  kitchen: 'Plan a slot, record batches from stock lots and reconcile served and wasted.', stores: 'Ask to buy anything the temple needs, receive the delivery, then hand it out or send it to the kitchen.',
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

// ---- Today (My tasks was merged into it; /temple?desk=tasks still opens it) --------------------------------------------------------------
// The page has one place for each thing: the job to do first, what else waits, the day's checklist, recent steps, services not open yet,
// and the service finder. The page head and first job are drawn here; temple.ts and ministry.ts add their own finder.
export type TodayWork = { threads: Thread[]; canSeeAudit: boolean };
export type SetupStep = { key: string; href: string; label: string; step: string; service: string };
export const todayDate = (now = new Date()) => now.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' });

export function todayHead(h: { art: string; title?: string; person?: string; lines: string[] }) {
  const name = h.person?.trim().split(/\s+/)[0];
  return `<header class="page-head has-art today-head"><img class="page-art" data-art="${h.art}" src="/staff/art/${h.art}" alt="" loading="eager" decoding="async"><div class="page-title"><div>` +
    `<p class="eyebrow">${name ? `<span data-greeting>${escapeHtml('Welcome, ' + name)}</span> · ` : ''}${escapeHtml(todayDate())}</p>` +
    `<h1 id="page-title" tabindex="-1">${escapeHtml(h.title ?? 'Today')}</h1><p class="subtitle">${h.lines.filter(Boolean).join(' · ')}</p></div></div></header>`;
}
// A request this person makes first reads as the job itself: "Ask to open E-tickets".
const asJob = (a: HomeAction): HomeAction => a.detail === 'Ask to open it' ? { ...a, label: 'Ask to open ' + a.label, detail: 'The approvals follow after you ask.' } : a;
export const todayFirst = (action: HomeAction | undefined, guide = '') => action
  ? `<section class="today-first" aria-label="Do this first"><p class="today-kicker">Do this first</p>${homeAction(asJob(action))}${guide}</section>` : '';

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
// A thread with steps waiting: the steps are in view, the rest of the thread (next, recent, escalation) is folded under it.
function waitingHtml(t: Thread, first?: string) {
  const own = t.steps.filter(s => s.state === 'waiting' && s.href !== first);
  const rest = [...t.steps.filter(s => s.state === 'waiting' && s.href === first), ...t.steps.filter(s => s.state !== 'waiting')];
  return `<article class="today-thread" data-thread="${escapeHtml(t.id)}" data-status="waiting"><h3><a href="${escapeHtml(t.href)}">${escapeHtml(t.title)}</a></h3>` +
    (own.length ? `<ol class="today-steps">${own.map(stepHtml).join('')}</ol>` : '') +
    (rest.length ? `<details class="today-fold"><summary>More in ${escapeHtml(t.title)}</summary><ol class="today-steps">${rest.map(stepHtml).join('')}</ol></details>` : '') + '</article>';
}
// The same step done several times in a row of records reads as one line ("Donation issue · 3 times").
function logHtml(threads: Thread[]) {
  const rows: { title: string; module: string; who: string; state: StepState; at?: string; n: number }[] = [];
  const steps = threads.flatMap(t => t.steps.filter(s => (s.state === 'done' || s.state === 'refused') && s.at).map(s => ({ s, module: t.title })))
    .sort((a, b) => b.s.at!.localeCompare(a.s.at!));
  for (const { s, module } of steps) {
    const who = s.detail?.split(' · ')[0] ?? 'You';
    const same = rows.find(r => r.title === s.title && r.module === module && r.who === who && r.state === s.state);
    if (same) same.n++; else rows.push({ title: s.title, module, who, state: s.state, at: s.at, n: 1 });
  }
  return rows.slice(0, 5).map(r => `<li><strong>${escapeHtml(r.title)}${r.n > 1 ? ` · ${r.n} times` : ''}${r.state === 'refused' ? ' · refused' : ''}</strong>` +
    `<span>${escapeHtml(r.module)}${r.who === 'You' ? '' : ' · ' + escapeHtml(r.who)} · ${when(r.at)}</span></li>`).join('');
}
// Services that share one activation (E-ticketing, Counter and Gate) are one entry, so the same steps never appear twice.
function closedServices(threads: Thread[]) {
  const out = new Map<string, { key: string; thread: Thread; titles: string[]; paths: string[] }>();
  for (const t of threads.filter(t => t.milestones)) {
    const key = threadModule[t.id] ?? t.id, item = out.get(key);
    if (item) { item.titles.push(t.title); item.paths.push(t.href); } else out.set(key, { key, thread: t, titles: [t.title], paths: [t.href] });
  }
  return [...out.values()];
}
function closedHtml(c: ReturnType<typeof closedServices>[number], mine?: SetupStep) {
  const { steps, id } = c.thread, done = steps.filter(s => s.state === 'done').length;
  return `<article data-thread="${escapeHtml(id)}" data-paths="${escapeHtml([...c.paths, ...(mine ? [mine.href] : [])].join(' '))}"><details><summary><span>${escapeHtml(c.titles.join(', '))}</span>` +
    `<span class="sr-only">Not open yet · ${done} of ${steps.length} milestones met</span><span class="today-dots" aria-hidden="true">${steps.map((_, i) => `<i${i < done ? ' data-on' : ''}></i>`).join('')}<small>${done} of ${steps.length} done</small></span></summary>` +
    `<ol class="today-steps">${steps.map(stepHtml).join('')}</ol>` +
    (mine ? `<a class="button today-go" href="${escapeHtml(mine.href)}">${escapeHtml(mine.label)} · ${escapeHtml(mine.step)}</a>` : `<a class="today-link" href="${escapeHtml(c.thread.href)}">Open ${escapeHtml(c.thread.title)}</a>`) + '</details></article>';
}

export function todayWork(work: TodayWork, setup: SetupStep[] = [], first?: string) {
  const open = work.threads.filter(t => !t.milestones);
  const waiting = open.filter(t => statusOf(t) === 'waiting'), moving = open.filter(t => statusOf(t) === 'moving'), quiet = open.filter(t => statusOf(t) === 'quiet');
  const closed = closedServices(work.threads), keys = new Set(closed.map(c => c.key));
  const mineOf = (key: string) => setup.find(s => s.key === key);
  const mine = closed.filter(c => mineOf(c.key)), others = closed.filter(c => !mineOf(c.key));
  // Modules that share one service page (Temple institutions) have no entry of their own; they are listed by name under that service.
  const extra = new Map<string, SetupStep[]>();
  for (const s of setup) if (!keys.has(s.key)) extra.set(s.service, [...(extra.get(s.service) ?? []), s]);
  const extraHtml = [...extra].map(([service, list]) => `<article data-paths="${escapeHtml([...new Set(list.map(s => s.href))].join(' '))}"><details><summary><span>${escapeHtml(service)}</span><span class="today-dots"><small>${plural(list.length, 'service')} to ask for</small></span></summary>` +
    `<ul class="today-links">${list.map(s => `<li><a href="${escapeHtml(s.href)}">${escapeHtml(s.label)} · ${escapeHtml(s.step)}</a></li>`).join('')}</ul></details></article>`).join('');
  const log = logHtml(open), used = new Set<string>();
  const total = closed.length + extra.size, yours = mine.length + extra.size;
  return {
    live: '<div class="today-cols" data-today-work><section class="today-waiting"><h2 data-work-title>Also waiting for you</h2>' +
      (yours ? `<p class="today-ask"><b>${yours}</b><span>${yours === 1 ? 'Service needs' : 'Services need'} your step to open</span><a href="#not-open">See ${yours === 1 ? 'it' : 'the list'} →</a></p>` : '') +
      (waiting.length ? `<div data-group="waiting">${waiting.map(t => waitingHtml(t, first)).join('')}</div>` : '') + '<div data-live="work"></div></section>' +
      '<section class="today-checks"><h2>Your checklist</h2><div data-live="day"></div></section></div>',
    recent: log ? `<section class="today-recent" data-group="moving"><h2>What you did lately</h2><ol class="today-log">${log}</ol>` +
      (moving.length ? `<details class="today-fold"><summary>See every step and its record</summary>${moving.map(t => threadHtml(t, used, true)).join('')}</details>` : '') + '</section>' : '',
    closed: total ? `<details class="today-closed" id="not-open" data-group="closed"><summary><h2>Services not open yet (${total})</h2></summary><p class="today-note">Not part of today's work. Press one to see its steps and who does each.</p>` +
      (yours ? `<h3>Your step is next (${yours})</h3><nav class="today-open" aria-label="Your setup tasks">${mine.map(c => closedHtml(c, mineOf(c.key))).join('')}${extraHtml}</nav>` : '') +
      (others.length ? `${yours ? `<h3>With someone else (${others.length})</h3>` : ''}<div class="today-open">${others.map(c => closedHtml(c)).join('')}</div>` : '') + '</details>' : '',
    parts: `<section class="today-parts" data-group="quiet"><details class="today-fold"><summary>What you do in each service${quiet.length ? ` (${quiet.length})` : ''}</summary>` +
      (quiet.length ? `<div class="today-quiet">${quiet.map(t => threadHtml(t, used, false)).join('')}</div>` : '') +
      `<p class="today-note"><strong>What this view can do</strong><br>Today arranges the work of your current assignment. It uses the same permissions and server checks, and it decides nothing itself. ` +
      `Each step opens the page where the work is done. Recent steps come from the evidence log${work.canSeeAudit ? ', and each reference opens the event in Audit' : ''}. Use My assignment to change your active role.</p></details></section>`,
  };
}

// Module readiness in the role view (src/module-milestones.ts). A module that is not open shows its milestones as the thread's steps: steps
// this role takes are "waiting on you", steps of other roles are named by role. An open module keeps its thread and gets the one-line status.
export const threadModule: Record<string, string> = {
  counter: 'ticketing', gate: 'ticketing', accommodation: 'accommodation', prasada: 'prasada', rituals: 'rituals', governance: 'governance', staffing: 'governance', oversight: 'oversight', tenders: 'tenders',
  heritage: 'heritage', festivals: 'festivals', amenities: 'amenities', sanitation: 'sanitation', estate: 'estate', grievances: 'grievances', funds: 'funds', eticketing: 'ticketing', procurement: 'procurement',
};
export function withReadiness(threads: Thread[], readiness: Map<string, Readiness>, role: string) {
  return threads.map(t => {
    const r = readiness.get(threadModule[t.id] ?? '');
    if (!r) return t;
    if (r.open) return { ...t, line: readinessLine(r, (['funds', 'accommodation'].includes(r.module) ? t.href : moduleHome[r.module] ?? t.href) + '?milestones=1') };
    const next = nextMilestone(r);
    const steps: Step[] = r.milestones.map(m => ({ state: m.state === 'done' ? 'done' : m === next && m.roles.includes(role) ? 'waiting' : 'others',
      title: m.title, detail: m === next ? handoff(r, role) : `${m.roles.includes(role) && m.state !== 'done' ? 'Your part' : m.who} · ${m.status}`, href: m.roles.includes(role) ? m.href || undefined : undefined,
      badges: m.block ? [] : ['Needed to work'] }));
    return { ...t, steps, milestones: true, summary: '' };
  });
}
