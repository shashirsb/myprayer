import { guide, resolution } from './workflow.ts';
// Module readiness milestones: what must happen before a module of a temple is open for work, and who acts at each step.
//
// Every milestone is a check the code already makes; nothing here decides or approves anything:
//   - activation (system block): the executive officer asks (registry.module.request), a Ministry registry operator forwards it as a module
//     change (registry.propose) and a different Ministry registry approver approves it (registry.approve; src/module-catalogue.ts);
//   - required modules (system block): only dependencies the department enforces (RG-1, src/registry-policy.ts);
//   - departmental rules (system block in production): every rule of the module's family has an approved version from a departmental order.
//     Synthetic (local) approvals and demo defaults never count (src/pilot-rules.ts, src/rule-family.ts);
//   - setup records, approved rates for paid rooms and offerings, and staff in the module's working roles: needed before the first
//     transaction. Setup and rates are refused or unsellable without them; staff is shown as needed to work, because no check blocks on it.
// "Open" means what the module gate means: the module's state is active. Until then the module's page shows only these milestones; the
// setup link opens the page in setup mode (the services still refuse every transaction while the module is not active).
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { assignableRoles, isMinistryRole, roleTemplate } from './roles.ts';

export type MilestoneState = 'done' | 'waiting' | 'todo';
export type Milestone = {
  id: string; title: string; who: string; roles: string[]; state: MilestoneState; status: string;
  // block: the module gate (or a production gate) refuses until this is met; false: needed to work, nothing refuses on it.
  block: boolean; note?: string; href?: string; action?: string;
};
// sole: the Ministry has one officer, the District Commissioner (ML-1, src/ministry-line.ts); the Ministry steps are his alone.
export type Readiness = { contact?: string; module: string; label: string; state: string; open: boolean; since?: string; milestones: Milestone[]; sole?: boolean };

// ML-1: with one Ministry officer, the "forward" step of a module request and the separate approver disappear. The District Commissioner
// decides in one step; e-ticketing keeps its two Ministry moments (open setup, switch on), both his.
const DC = 'District Commissioner';
export function soleOfficerReadiness(r: Readiness): Readiness {
  const approve = r.milestones.find(m => m.id === 'approve');
  const forward = r.milestones.find(m => m.id === 'forward');
  const ministryRoles = (roles: string[]) => roles.some(x => x === 'registry-operator' || x === 'registry-approver');
  let milestones = r.milestones;
  if (r.module !== 'ticketing' && approve && forward) {
    const asked = r.milestones.find(m => m.id === 'request');
    const waiting = approve.state === 'waiting' || forward.state === 'waiting' || (!!asked && asked.state === 'done' && approve.state !== 'done');
    const merged: Milestone = { ...approve, title: asked ? 'Approve activation' : `Switch ${r.label} on`, who: DC, roles: ['deputy-commissioner'], note: undefined,
      state: approve.state === 'done' ? 'done' : waiting ? 'waiting' : 'todo',
      status: approve.state === 'done' ? approve.status : waiting ? (forward.state === 'waiting' ? forward.status : approve.status) : asked ? 'After the request' : 'Not switched on yet' };
    milestones = r.milestones.filter(m => m !== forward).map(m => m === approve ? merged : m);
  }
  milestones = milestones.map(m => ministryRoles(m.roles) ? { ...m, roles: ['deputy-commissioner'], who: DC, note: m.note?.startsWith('A different officer') ? undefined : m.note } : m);
  return { ...r, milestones, sole: true };
}

const e = escapeHtml;
export const roleLabel = (role: string) => ({
  'executive-officer': 'Executive Officer', 'registry-operator': 'Ministry registry operator', 'registry-approver': 'Ministry registry approver',
  'appointed-administrator': 'Appointed administrator', 'access-administrator': 'Access administrator', 'grant-approver': 'Grant approver',
  'deputy-commissioner': 'District Commissioner',
} as Record<string, string>)[role] ?? (role[0].toUpperCase() + role.slice(1)).replace(/-/g, ' ');
// Temple roles whose permission template holds a permission (the people who can act on a step at the temple).
export const templeRolesWith = (permission: string, eoFinal=false) => assignableRoles().filter(r => !isMinistryRole(r) && roleTemplate(r,eoFinal).includes(permission));
export const list = (roles: string[]) => roles.map(roleLabel).join(' or ');

// Which module a temple page belongs to. Only modules with an activation gate are listed; the institutions landing page lists six modules
// and is not gated itself (each institution's own pages are).
const pagePrefixes: [string, string][] = [
  ['/temple/accommodation', 'accommodation'], ['/temple/prasada', 'prasada'], ['/temple/kitchen', 'prasada'], ['/temple/grievances', 'grievances'],
  ['/temple/rituals', 'rituals'], ['/temple/ritual-operations', 'rituals'], ['/temple/sanitation', 'sanitation'], ['/temple/sanitation-locations', 'sanitation'],
  ['/temple/festivals', 'festivals'], ['/temple/governance', 'governance'], ['/temple/governance-automation', 'governance'], ['/temple/staffing', 'governance'],
  ['/temple/amenities', 'amenities'], ['/temple/heritage', 'heritage'], ['/temple/heritage-records', 'heritage'], ['/temple/tenders', 'tenders'],
  ['/temple/tender-market', 'tenders'], ['/temple/oversight', 'oversight'], ['/temple/estate', 'estate'], ['/temple/procurement', 'procurement'],
  ['/temple/donations', 'funds'], ['/temple/hundi', 'funds'], ['/temple/counter', 'ticketing'], ['/temple/gate', 'ticketing'],
];
const institutionPages: Record<string, string> = {
  mantapa: 'mantapa', hall: 'mantapa', 'new-hall': 'mantapa', programme: 'mantapa', 'new-programme': 'mantapa',
  publications: 'publications', publication: 'publications', 'new-publication': 'publications',
  education: 'education', course: 'education', 'new-course': 'education', goshala: 'goshala', animal: 'goshala', 'new-animal': 'goshala', feed: 'goshala',
  scholarships: 'scholarships', scheme: 'scholarships', 'new-scheme': 'scholarships', application: 'scholarships',
  affiliates: 'affiliates', affiliate: 'affiliates', 'new-affiliate': 'affiliates', cards: 'affiliates', card: 'affiliates', 'new-card': 'affiliates',
};
export function moduleForPath(path: string): string | null {
  const [, , a, b] = path.split('?')[0].split('/');
  if (a === 'institutions') return b ? institutionPages[b] ?? null : null;
  for (const [prefix, module] of pagePrefixes) if (path === prefix || path.startsWith(prefix + '/') || path.startsWith(prefix + '?')) return module;
  return null;
}
// The landing page of a module (where the milestone list stands in for the module page).
export const moduleHome: Record<string, string> = {
  accommodation: '/temple/accommodation', prasada: '/temple/prasada', grievances: '/temple/grievances', rituals: '/temple/rituals', sanitation: '/temple/sanitation',
  festivals: '/temple/festivals', governance: '/temple/governance', amenities: '/temple/amenities', heritage: '/temple/heritage', tenders: '/temple/tenders',
  oversight: '/temple/oversight', estate: '/temple/estate', procurement: '/temple/procurement', mantapa: '/temple/institutions/mantapa',
  publications: '/temple/institutions/publications', education: '/temple/institutions/education', goshala: '/temple/institutions/goshala',
  scholarships: '/temple/institutions/scholarships', affiliates: '/temple/institutions/affiliates', funds: '/temple/donations', ticketing: '/temple/counter',
};

// The people who do the module's daily work (the staff milestone). Oversight is answered by the executive officer; it has none.
export const workingRoles: Record<string, string[]> = {
  accommodation: ['accommodation-worker', 'accommodation-supervisor', 'housekeeper'], prasada: ['kitchen-lead', 'meal-worker'],
  grievances: ['helpdesk-operator', 'grievance-officer'], rituals: ['ritual-lead', 'ritual-worker'], sanitation: ['module-supervisor'],
  festivals: ['module-supervisor', 'crowd-worker'], governance: ['committee-member', 'committee-chair'], amenities: ['module-supervisor'],
  heritage: ['asset-custodian', 'asset-valuer'], tenders: ['procurement-officer', 'evaluation-panel-member', 'procurement-sanctioner'],
  estate: ['asset-custodian', 'accountant'], procurement: ['accountant', 'finance-approver'], maintenance: ['maintenance-supervisor', 'works-contractor'],
  mantapa: ['module-supervisor'], publications: ['module-supervisor'], education: ['module-supervisor'], goshala: ['module-supervisor'],
  scholarships: ['module-supervisor'], affiliates: ['module-supervisor'], funds: ['cashier', 'hundi-counter', 'accountant'],
  ticketing: ['cashier', 'gate-verifier'],
};
// The permission that records each kind of setup record (the service checks it when the record is created).
export const setupPermission: Record<string, string | null> = {
  facilities: 'slot.configure', roomTypes: 'slot.configure', offerings: 'slot.configure', ingredients: 'slot.configure', sanitationAreas: 'slot.configure',
  sanitationChecklists: 'slot.configure', festivals: 'slot.configure', amenityPoints: 'slot.configure', amenityServices: 'slot.configure', instHalls: 'slot.configure',
  instPublications: 'slot.configure', instCourses: 'slot.configure', instSchemes: 'slot.configure', instAffiliates: 'slot.configure', instAnimals: 'module.tasks.assign',
  ritualSeries: 'ritual.schedule.propose', ritualQualifications: 'staff.assignment.propose', staffWorkers: 'staff.assignment.propose', tenderVendors: 'tender.draft',
  properties: 'estate.lease.record', procBudgets: 'contract.invoice.record', govCommittees: null,
};

const day = (iso?: string) => iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }) : '';
export const sinceLabel = day;

// The staff milestone from the number of current assignments per role at the temple (null: the roster store is not available).
export function staffMilestone(module: string, counts: Record<string, number> | null, eoFinal=false): Milestone | null {
  const roles = workingRoles[module];
  if (!roles?.length || !counts) return null;
  const missing = roles.filter(r => !counts[r]);
  return { id: 'staff', title: 'Assign staff to the working roles', who: eoFinal ? 'Access Administrator proposes, Executive Officer approves' : 'Access administrator or Executive Officer proposes, Grant approver approves',
    roles: eoFinal ? ['access-administrator','executive-officer'] : ['access-administrator', 'executive-officer', 'grant-approver'], state: missing.length ? 'todo' : 'done', block: false,
    status: roles.map(r => `${roleLabel(r)} ${counts[r] ?? 0}`).join(' · '), note: 'Needed to work; the system does not block on it', href: '/temple/staff', action: 'Staff roster' };
}

// Activation milestones from the module state, the latest request and the pending change (hospitality registry modules).
export function activationMilestones(state: string, request: { status: string; to: string; requestedAt: string; declined?: { note: string } } | null,
  pending: { proposedAt: string; to: string } | null, approvedAt?: string): Milestone[] {
  const open = state === 'active';
  const asking = request && request.to === 'active' && (request.status === 'requested' || request.status === 'forwarded');
  const verb = state === 'not_requested' ? 'activate' : 'reactivate';
  const ask: Milestone = { id: 'request', title: `Ask the Ministry to ${verb}`, who: 'Executive Officer', roles: ['executive-officer'], block: true,
    state: open || pending || asking ? 'done' : 'todo',
    status: open ? 'Done' : asking ? `Requested ${day(request!.requestedAt)}` : pending ? 'Proposed by the Ministry' : request?.status === 'declined' ? `Declined: ${request.declined?.note ?? ''}` : state === 'not_requested' ? 'Not requested yet' : `Module ${state}`,
    href: '/temple/modules', action: open || pending || asking ? undefined : 'Request' };
  const forward: Milestone = { id: 'forward', title: 'Forward as a module change', who: 'Ministry registry operator', roles: ['registry-operator'], block: true,
    state: open || pending ? 'done' : asking ? 'waiting' : 'todo', status: open ? 'Done' : pending ? `Proposed ${day(pending.proposedAt)}` : asking ? `Waiting since ${day(request!.requestedAt)}` : 'After the request' };
  const approve: Milestone = { id: 'approve', title: 'Approve activation', who: 'Ministry registry approver', roles: ['registry-approver'], block: true, note: 'A different officer from the one who forwarded it',
    state: open ? 'done' : pending ? 'waiting' : 'todo', status: open ? (approvedAt ? `Approved ${day(approvedAt)}` : 'Active') : pending ? `Waiting since ${day(pending.proposedAt)}` : 'After it is forwarded' };
  return [ask, forward, approve];
}

const segments = (r: Readiness) => r.milestones.map(m => `<span data-segment="${m.state}"></span>`).join('');
export const metCount = (r: Readiness) => r.milestones.filter(m => m.state === 'done').length;
const mark = { done: '✓', waiting: '◷', todo: '○' } as const;
const markLabel = { done: 'Done', waiting: 'In progress', todo: 'Not started' } as const;

export function nextMilestone(r: Readiness) {
  const unfinished = r.milestones.filter(m => m.state !== 'done');
  if (r.module === 'ticketing' && r.state === 'awaiting_approval') return unfinished.find(m => m.id === 'approve');
  if (r.module === 'ticketing' && r.state === 'configuring') return unfinished.find(m => m.id === 'setup');
  return unfinished.find(m => m.id === 'dependencies') ?? unfinished[0];
}
export function handoff(r: Readiness, role: string) {
  const step = nextMilestone(r);
  if (!step) return '';
  if (step.roles.includes(role)) return step.title + '. ' + step.status;
  if (step.id === 'setup' && r.module === 'ticketing' && step.roles.includes('executive-officer')) {
    return (r.contact ? 'Contact ' + r.contact + ' first. ' : '') +
      'The Executive Officer needs to finish setting up darshan, seva, prices and time slots before sales can start.';
  }
  if (step.id === 'request' && step.roles.includes('executive-officer')) {
    return (r.contact ? 'Contact ' + r.contact + ' first. ' : '') +
      'The Executive Officer needs to request ' + (r.state === 'not_requested' ? 'activation' : 'reactivation') +
      ' of ' + r.label + ' from the Ministry.';
  }
  const contact = r.contact ? 'Contact ' + r.contact + ' first.' :
    'Reporting contact unavailable. ' + (role === 'executive-officer' || step.roles.includes('executive-officer')
      ? 'Follow up with the responsible role.' : 'Ask the Executive Officer to follow up.');
  return contact + ' ' + step.title + '. Responsible role — ' + step.who + '.';
}
function rows(r: Readiness, viewerRole: string, setupHref: string) {
  return r.milestones.map((m, i) => {
    const mine = m.state !== 'done' && m.roles.includes(viewerRole);
    const href = m.href === '' ? (r.open ? setupHref.replace(/\?setup=1$/, '') : setupHref) : m.href;
    const action = mine && href && m.action ? `<a class="button" href="${e(href)}">${e(m.action)}</a>` : m.state === 'waiting' && !mine ? '<span class="muted">Their turn</span>' : '';
    return `<tr data-milestone="${e(m.id)}:${m.state}"${mine ? ' data-mine' : ''}><td><span class="milestone-mark" data-mark="${m.state}" aria-label="${markLabel[m.state]}">${mark[m.state]}</span>` +
      `<strong>${i + 1}. ${e(m.title)}</strong><br><small>${m.block ? 'System block' : 'Needed to work'}${m.note ? ' · ' + e(m.note) : ''}</small></td>` +
      `<td>${e(m.who)}${mine ? ' <span class="chip chip-warn">Your part</span>' : ''}</td><td data-milestone-status>${e(m.status)}</td><td class="milestone-next">${action}</td></tr>`;
  }).join('');
}

// The page a module shows until it is open (and, read only, from the "Milestones" link once it is open).
export function milestonesPanel(r: Readiness, templeName: string, viewerRole: string, setupHref: string): Panel {
  const body = milestonesBody(r, viewerRole, setupHref);
  const status = r.open ? '<span class="chip chip-ok">Module open</span>' : `<span class="chip chip-warn">Not open yet</span>`;
  return drawer({ id: 'page-title', title: r.label, subtitle: `${templeName} · module milestones`, status, close: '/temple', back: '/temple', backLabel: 'Overview', body });
}
// The milestone list on its own, so a module's guided path can keep it under "More details".
export function milestonesBody(r: Readiness, viewerRole: string, setupHref: string) {
  const met = metCount(r), total = r.milestones.length;
  const next = nextMilestone(r);
  const href = next?.href === '' ? (r.open ? setupHref.replace(/\?setup=1$/, '') : setupHref) : next?.href;
  const mine = next?.roles.includes(viewerRole);
  const intro = next ? guide(mine ? 'Your turn' : 'Who can help', handoff(r, viewerRole), [], 0,
    mine && href && next.action ? [href, next.action] : undefined) : '';
  const remaining = r.milestones.filter(m => m.state !== 'done' && m !== next);
  const plan = next ? resolution(next.status, [next, ...remaining].map(m =>
    (m.roles.includes(viewerRole) ? 'Your part' : m.who) + ' — ' + m.title + (m.note ? '. ' + m.note : ''))) : '';
  const body = intro + plan + `<section class="milestones" data-module-milestones="${e(r.module)}:${r.open ? 'open' : 'not_open'}" aria-labelledby="milestones-title">` +
    `<div class="milestones-head"><h3 id="milestones-title">${r.open ? 'Milestones met' : `Before ${e(r.label)} can start`}</h3><span><strong>${met} of ${total}</strong> milestones met</span></div>` +
    `<div class="milestones-bar" aria-hidden="true">${segments(r)}</div>` +
    `<p class="note">${r.open ? 'The module is open. Setup or staff steps still open are listed below.' : 'You can start work once the required steps are complete.'} Each step is a check the system already makes; development or demo values never count as a department decision.</p>` +
    `<div class="milestones-wrap"><table class="milestones-table"><caption class="sr-only">Milestones</caption><thead><tr><th scope="col">Milestone</th><th scope="col">Who acts</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Next</span></th></tr></thead>` +
    `<tbody>${rows(r, viewerRole, setupHref)}</tbody></table></div></section>`;
  return body;
}

// One line at the top of an open module's page; in setup mode, the reminder that the module is not open yet.
export function readinessLine(r: Readiness, milestonesHref: string) {
  if (r.open) {
    const left = r.milestones.filter(m => m.state !== 'done').length;
    return `<p class="module-line" role="status" data-module-readiness="${e(r.module)}:open"><span class="module-tick" aria-hidden="true">✓</span><strong>Module open</strong>` +
      `${r.since ? `<span>· since ${e(r.since)}</span>` : ''}${left ? `<span>· ${left} step${left === 1 ? '' : 's'} still open</span>` : ''}<a href="${e(milestonesHref)}">Milestones</a></p>`;
  }
  return `<p class="module-line" role="status" data-module-readiness="${e(r.module)}:setup" data-tone="warn"><strong>Not open yet</strong>` +
    `<span>· setup only, ${metCount(r)} of ${r.milestones.length} milestones met</span><a href="${e(milestonesHref)}">Milestones</a></p>`;
}

// Fund collection: the Ministry proposes and a different Ministry officer approves the fund module (src/funds.ts proposeModule/decideModule).
export function fundsReadiness(state: string, pending: { proposedAt: string } | null, staff: Record<string, number> | null, eoFinal=false): Readiness {
  const open = state === 'active';
  const milestones: Milestone[] = [
    { id: 'forward', title: 'Propose the fund module for this temple', who: 'Ministry registry operator', roles: ['registry-operator'], block: true,
      state: open || pending ? 'done' : 'todo', status: open ? 'Done' : pending ? `Proposed ${day(pending.proposedAt)}` : state === 'not_requested' ? 'Not proposed yet' : `Module ${state}` },
    { id: 'approve', title: 'Approve the fund module', who: 'Ministry registry approver', roles: ['registry-approver'], block: true, note: 'A different officer from the one who proposed it',
      state: open ? 'done' : pending ? 'waiting' : 'todo', status: open ? 'Active' : pending ? `Waiting since ${day(pending.proposedAt)}` : 'After it is proposed' },
  ];
  const people = staffMilestone('funds', staff,eoFinal);
  if (people) milestones.push(people);
  return { module: 'funds', label: 'Donations and hundi', state, open, milestones };
}

// E-ticketing: the Ministry opens setup (configuring), the temple sets up its catalogue, tariffs and slots, and the Ministry switches it on
// (src/registry.ts proposeTicketing and decide; the temple's sales are refused until the state is active).
export function ticketingReadiness(state: string, staff: Record<string, number> | null, eoFinal=false, devices?: { counters: number; printers: number } | null): Readiness {
  const open = state === 'active', past = (states: string[]) => open || states.includes(state);
  const milestones: Milestone[] = [
    { id: 'forward', title: 'Open e-ticketing setup for this temple', who: 'Ministry registry operator proposes, Ministry registry approver approves', roles: ['registry-operator', 'registry-approver'],
      block: true, state: past(['configuring', 'awaiting_approval']) ? 'done' : 'todo', status: past(['configuring', 'awaiting_approval']) ? 'Done' : state === 'not_requested' || state === 'requested' ? 'Not opened yet' : `Module ${state}` },
    { id: 'setup', title: 'Set up darshan and seva, tariffs and slots', who: eoFinal ? 'Ticketing Supervisor' : 'Executive Officer', roles: [eoFinal ? 'ticketing-supervisor' : 'executive-officer'], block: false,
      state: open ? 'done' : state === 'configuring' || state === 'awaiting_approval' ? 'waiting' : 'todo', status: open ? 'Done' : state === 'configuring' ? 'In progress' : state === 'awaiting_approval' ? 'Submitted' : 'After setup is opened',
      href: '/temple/catalogue', action: 'Continue setup' },
    { id: 'approve', title: 'Switch e-ticketing on', who: 'Ministry registry operator proposes, Ministry registry approver approves', roles: ['registry-operator', 'registry-approver'], block: true,
      state: open ? 'done' : state === 'configuring' || state === 'awaiting_approval' ? 'waiting' : 'todo', status: open ? 'Active' : state === 'suspended' || state === 'retired' ? `Module ${state}` : 'After setup' },
  ];
  // Counters and printers (src/device-admin.ts counts): the ticketing supervisor registers them during setup; a cashier is assigned to a
  // registered counter, so the staff milestone depends on it. Nothing refuses on it at switch-on, so it is not a block.
  if (devices) {
    const ready = devices.counters > 0 && devices.printers > 0;
    const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
    milestones.splice(2, 0, { id: 'devices', title: 'Register counters and printers', who: 'Ticketing Supervisor', roles: ['ticketing-supervisor'], block: false,
      state: ready ? 'done' : 'todo', status: !devices.counters ? 'No counter yet' : `${plural(devices.counters, 'counter')} · ${plural(devices.printers, 'printer')} assigned`,
      note: 'Needed before a cashier can be given a counter', href: '/temple/devices', action: ready ? undefined : devices.counters ? 'Add a printer' : 'Register a counter' });
  }
  const people = staffMilestone('ticketing', staff,eoFinal);
  if (people) milestones.push(people);
  return { module: 'ticketing', label: 'E-ticketing counter and gate', state, open, milestones };
}
