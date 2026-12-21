import { todayFirst, todayHead, todayWork } from './role-view.ts';
import type { TodayWork } from './role-view.ts';
import type { HomeAction } from './home-action.ts';
import { taskWords } from './workflow.ts';
import type { WorkSummary } from './workload.ts';
import type { TempleSummary } from './oversight.ts';
import { readFile } from 'node:fs/promises';
import { drawer, escapeHtml } from './drawer.ts';
import { art, cardRow, chip, icon, section, shell, table } from './layout.ts';
import type { Card, NavGroup } from './layout.ts';
import { districtName } from './district-name.ts';

// Oversight modules (the approved reference surface). Each card has its own approved illustration; the catalogue card uses the seva
// illustration until its own is supplied (docs/design/LAYOUT.md §2.5 brief A4).
export const modules = [
  { id: 'registry', title: 'Temple registry', description: 'Review institutions and registry changes.', permission: /^(registry\.|oversight\.jurisdiction\.read$)/, art: art.registry, icon: 'registry', href: '/ministry/registry' },
  { id: 'inspections', title: 'Inspections', description: 'Review assigned inspections and follow-up.', permission: /^(inspection\.|government\.case\.review$)/, art: art.inspections, icon: 'audit', href: '/ministry/modules/inspections' },
  { id: 'finance', title: 'Finance oversight', description: 'Review authorized finance evidence.', permission: /^finance\./, art: art.finance, icon: 'finance', href: '/ministry/modules/finance' },
  { id: 'governance', title: 'Governance cases', description: 'Review assigned cases and decisions.', permission: /^(government\.case\.|governance\.case\.)/, art: art.governance, icon: 'modules', href: '/ministry/modules/governance' },
  { id: 'performance', title: 'Service performance', description: 'See service indicators for your scope.', permission: /^oversight\./, art: art.performance, icon: 'modules', href: '/ministry/modules/performance' },
  { id: 'audit', title: 'Reports & audit', description: 'Review authorized audit evidence.', permission: /^audit\./, art: art.audit, icon: 'audit', href: '/audit' },
  { id: 'catalogue', title: 'Darshan & seva catalogue', description: 'Publish statewide definitions or review temple offerings.', permission: /^catalogue\./, art: art.catalogue, icon: 'catalogue', href: '/ministry/catalogue' },
];
// Kept for compatibility with earlier links (/ministry/art/<id>); new pages use /staff/art/ministry-<id>.
export async function ministryImage(id: string) {
  if (id !== 'hero' && !modules.some(module => module.id === id)) return null;
  const file = id === 'catalogue' ? 'registry' : id;
  return Buffer.from(await readFile(new URL('../assets/ministry/' + file + '.jpg.b64', import.meta.url), 'utf8'), 'base64');
}

export type MinistryAssignment = { roles?: string[]; person?: string; avatar?: string; station?: string; shift?: string; caseId?: string; workOrderId?: string; role: string; institution: string; jurisdiction?: string; permissions: string[] };
const roleTitle = (value: string) => value === 'deputy-commissioner' ? 'District Commissioner' : value.replace(/[._-]/g, ' ').replace(/^./, first => first.toUpperCase());
export const allowedModules = (a: MinistryAssignment) => modules.filter(m => a.permissions.some(p => m.permission.test(p)));
export const scopeOf = (a: MinistryAssignment) => a.jurisdiction ?? a.institution;
const scopeName = (a: MinistryAssignment) => districtName(scopeOf(a));

export function ministryNav(a: MinistryAssignment, caps: { approvals?: boolean; reports?: boolean; upiReadiness?: boolean; firstHires?: boolean; institutions?: boolean; oversight?: boolean; heritage?: boolean; tenders?: boolean; amenities?: boolean; festivals?: boolean; governance?: boolean; districts: boolean; registry: boolean; onboard: boolean; catalogue: boolean; publish: boolean; review: boolean; funds?: boolean; hospitality?: boolean; stores?: boolean; assets?: boolean; estate?: boolean; grievances?: boolean; rituals?: boolean; sanitation?: boolean; devotee?: boolean }): NavGroup[] {
  const allowed = allowedModules(a);
  const nav: NavGroup[] = [{ id: 'overview', label: 'Overview', icon: 'overview', href: '/ministry', exact: true }];
  // ML-1: the sole Ministry officer's one list of decisions (src/ministry-approvals.ts).
  if (caps.approvals) nav.push({ id: 'approvals', label: 'Waiting for my approval', icon: 'bell', href: '/ministry/approvals' });
  if (caps.districts) nav.push({ id: 'districts', label: 'Districts', icon: 'districts', href: '/ministry/districts' });
  if (caps.firstHires) nav.push({ id: 'first-hires', label: 'Staff approvals', icon: 'people', href: '/ministry/first-hires' });
  if (caps.reports) nav.push({ id: 'reports', label: 'Reports and analytics', icon: 'chart', href: '/ministry/reports', match: ['/ministry/reports'] });
  if (caps.upiReadiness) nav.push({ id: 'upi-readiness', label: 'UPI readiness', icon: 'finance', href: '/ministry/upi-readiness' });
  if (caps.registry) nav.push({ id: 'registry', label: 'Temple registry', icon: 'registry', match: ['/ministry/registry'], links: [
    { label: 'Temples and changes', href: '/ministry/registry', match: ['/ministry/registry/temples', '/ministry/registry/changes'] },
    ...(caps.onboard ? [{ label: 'Onboard a temple', href: '/ministry/registry/onboard' }] : []),
  ] });
  if (caps.catalogue) nav.push({ id: 'catalogue', label: 'Catalogue', icon: 'catalogue', match: ['/ministry/catalogue'], links: [
    { label: caps.review && !caps.publish ? 'Review queue' : 'Definitions and reviews', href: '/ministry/catalogue', match: ['/ministry/catalogue/definitions', '/ministry/catalogue/offerings'] },
    ...(caps.publish ? [{ label: 'Publish a definition', href: '/ministry/catalogue/publish' }] : []),
  ] });
  if (caps.funds) nav.push({ id: 'funds', label: 'Fund collection', icon: 'finance', href: '/ministry/funds', match: ['/ministry/funds'] });
  if (caps.hospitality) nav.push({ id: 'hospitality', label: 'Accommodation and prasada', icon: 'bed', match: ['/ministry/hospitality'], links: [
    { label: 'Oversight', href: '/ministry/hospitality', match: [] }, { label: 'Pilot rules HX-1 to HX-8', href: '/ministry/hospitality/rules' } ] });
  if (caps.stores) nav.push({ id: 'stores', label: 'Procurement and stores', icon: 'box', href: '/ministry/stores', match: ['/ministry/stores'] });
  if (caps.rituals) nav.push({ id: 'rituals', label: 'Temple ritual calendars', icon: 'calendar', href: '/ministry/rituals', match: ['/ministry/rituals'] });
  if (caps.governance) nav.push({ id: 'governance', label: 'Governance and cases', icon: 'gavel', href: '/ministry/governance', match: ['/ministry/governance'] });
  if (caps.institutions) nav.push({ id: 'institutions', label: 'Temple institutions', icon: 'building', href: '/ministry/institutions', match: ['/ministry/institutions'] });
  if (caps.oversight) nav.push({ id: 'oversight', label: 'Government oversight', icon: 'flag', match: ['/ministry/oversight'], links: [
    { label: 'Today', href: '/ministry/oversight', match: [] }, { label: 'Red flags', href: '/ministry/oversight/flags' }, { label: 'Follow-up visits', href: '/ministry/oversight/visits' },
    { label: 'Evidence exports', href: '/ministry/oversight/exports' }, { label: 'Packs and disclosures', href: '/ministry/oversight/packs', match: ['/ministry/oversight/disclosures'] }, { label: 'Rules OV-1 to OV-10', href: '/ministry/oversight/rules' } ] });
  if (caps.tenders) nav.push({ id: 'tenders', label: 'Temple tenders', icon: 'clipboard', href: '/ministry/tenders', match: ['/ministry/tenders'] });
  if (caps.heritage) nav.push({ id: 'heritage', label: 'Temple jewellery and heritage', icon: 'gem', href: '/ministry/heritage', match: ['/ministry/heritage'] });
  if (caps.festivals) nav.push({ id: 'festivals', label: 'Temple festivals', icon: 'lamp', href: '/ministry/festivals', match: ['/ministry/festivals'] });
  if (caps.amenities) nav.push({ id: 'amenities', label: 'Pilgrim amenities', icon: 'water', href: '/ministry/amenities', match: ['/ministry/amenities'] });
  if (caps.sanitation) nav.push({ id: 'sanitation', label: 'Temple sanitation', icon: 'clean', href: '/ministry/sanitation', match: ['/ministry/sanitation'] });
  if (caps.estate) nav.push({ id: 'estate', label: 'Temple property and leases', icon: 'land', href: '/ministry/estate', match: ['/ministry/estate'] });
  if (caps.grievances) nav.push({ id: 'grievances', label: 'Devotee grievances', icon: 'chat', href: '/ministry/grievances', match: ['/ministry/grievances'] });
  if (caps.devotee) nav.push({ id: 'devotee', label: 'Devotee services', icon: 'hands', match: ['/ministry/devotee'], links: [
    ...(caps.review ? [{ label: 'Offering revisions', href: '/ministry/devotee/revisions' }] : []), { label: 'Rules DS-1 to DS-12', href: '/ministry/devotee/rules' } ] });
  if (caps.assets) nav.push({ id: 'assets', label: 'Assets', icon: 'wrench', href: '/ministry/assets', match: ['/ministry/assets'] });
  const others = allowed.filter(m => ['inspections', 'finance', 'governance', 'performance'].includes(m.id));
  if (others.length) nav.push({ id: 'modules', label: 'Oversight modules', icon: 'modules', links: others.map(m => ({ label: m.title, href: m.href })) });
  if (allowed.some(m => m.id === 'audit')) nav.push({ id: 'audit', label: 'Audit', icon: 'audit', href: '/audit', match: ['/audit'] });
  // Rules require an explicit district. Export-only staff cannot list red flags.
  const permits = (...keys: string[]) => keys.some(k => a.permissions.includes(k));
  const readable = permits('oversight.state.read','oversight.jurisdiction.read');
  const rules = readable || permits('registry.approve','registry.propose');
  return nav.flatMap(g => {
    if (g.id === 'governance' && !readable && !a.permissions.some(k => /^(government[.]case[.]|governance[.]case[.]|inspection[.]|audit[.])/.test(k))) return [];
    if (!g.links) return [g];
    const links = g.links.filter(l => {
      if (l.href.endsWith('/rules')) return rules;
      if (l.href === '/ministry/oversight/flags') return readable || permits('oversight.flag.act','oversight.flag.close');
      if (l.href === '/ministry/oversight/packs') return readable;
      return true;
    });
    return links.length ? [{ ...g, links }] : [];
  });
}
export function ministryShell(a: MinistryAssignment, nav: NavGroup[], current: string, pageTitle: string, main: string, options: { drawer?: string; workScope?: string; } = {}) {
  return shell({ title: pageTitle, context: { workspace: 'ministry', workspaceLabel: 'Ministry oversight', roleDesk: true, assignment: { jurisdiction: scopeOf(a), station: a.station, shift: a.shift, caseId: a.caseId, workOrderId: a.workOrderId }, place: 'Karnataka · HRI&CE', role: roleTitle(a.role) + ' · ' + scopeName(a), person: a.person, avatar: a.avatar, jobs: a.roles?.length },
    nav, current, main, ...options });
}

// First sign-in on an empty registry: a legitimate empty dataset is not an error. Names the person, shows the true zeros and points at the one
// first action (Red Team RT0-D2). It disappears by itself once a temple is registered.
export function firstTempleWelcome(a: MinistryAssignment, pendingApprovals: number) {
  const zero = (label: string, value: number) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
  return `<section class="first-welcome" data-first-welcome aria-label="Welcome"><div class="first-welcome-head">${a.person ? `<h2>Welcome, ${escapeHtml(a.person)}</h2>` : '<h2>Welcome</h2>'}` +
    `<p>${escapeHtml(roleTitle(a.role))} · ${escapeHtml(scopeName(a))}, Karnataka</p></div>` +
    `<dl class="first-welcome-counts">${zero('Registered temples', 0)}${zero('Pending approvals', pendingApprovals)}${zero('Active temples', 0)}</dl>` +
    `<div class="first-welcome-next"><h3>Onboard your first temple</h3><p>Register a temple and appoint its Executive Officer to begin temple administration.</p>` +
    `<a class="button" href="/ministry/registry/onboard">Onboard a temple</a></div></section>`;
}

export function ministryOverview(a: MinistryAssignment, districts: boolean, nav: NavGroup[] = [], search = '', focus?: HomeAction, work?: TodayWork, fromTasks = false, between = '', firstTemple = false) {
  const terms = search.trim().toLowerCase().split(/\s+/);
  const matches = (text: string) => terms.every(term => text.toLowerCase().includes(term));
  const links = nav.filter(group => group.id !== 'overview').flatMap(group =>
    (group.links ?? (group.href ? [{ label: group.label, href: group.href }] : [])).map(link => ({ ...link, group })));
  // When a navigation model is supplied, use the same capability checks for the overview.
  const destinations = new Map(links.map(link => [link.href, link]));
  const cards: Card[] = allowedModules(a).filter(m => {
    const target = destinations.get(m.href);
    return (!nav.length || target) && matches([m.title, m.description, taskWords(m.href), target?.group.label, target?.label].join(' '));
  });
  const featured = new Set(cards.map(card => card.href));
  const directory = links.filter(l => !featured.has(l.href) && matches(l.group.label + ' ' + l.label + ' ' + taskWords(l.href)));
  const directoryHtml = directory.map(l => {
    const title = l.group.links ? l.group.label + ' · ' + l.label : l.label;
    return `<a href="${escapeHtml(l.href)}">${icon(l.group.icon, 18)}<span>${escapeHtml(title)}</span></a>`;
  }).join('');
  const first = links[0];
  const primary = search.trim() || firstTemple ? undefined : focus ?? (first ? { label: 'Start here', action: 'Open ' + first.label,
    detail: 'Review ' + first.group.label.toLowerCase() + ' for ' + scopeName(a) + '.', href: first.href } : undefined);
  const quick = links.filter(l => l.href !== primary?.href).filter(l => ['districts','registry','catalogue','oversight'].includes(l.group.id))
    .filter(l => !l.group.links || l.href === l.group.links[0]?.href)
    .map(l => `<a href="${escapeHtml(l.href)}">${escapeHtml(l.group.label)}</a>`).join('');
  const filter = `<form action="/ministry" role="search"><input type="search" name="q" aria-label="Search assigned pages" placeholder="Search assigned pages" value="${escapeHtml(search)}"><button type="submit">Search</button></form>`;
  const results = (cards.length ? cardRow(cards) : '') +
    (directoryHtml ? `<nav class="ministry-directory" aria-label="Assigned pages">${directoryHtml}</nav>` : '');
  const searching = !!search.trim();
  const head = todayHead({ art: art.ministryHero, title: searching ? 'Search results' : undefined, lines: ['Ministry oversight', escapeHtml(roleTitle(a.role)), escapeHtml(scopeName(a))] });
  const shortcuts = quick ? `<nav class="overview-actions" aria-label="Assigned work"><strong>Assigned work</strong>${quick}</nav>` : '';
  const pages = (districts && !nav.length ? '<p><a href="/ministry/districts">Temples in your scope</a></p>' : '') +
    (searching ? '<p class="search-reset"><a href="/ministry">Clear search</a></p>' : '') +
    (results || `<p class="empty">${searching ? 'No assigned pages match your search.' : 'No oversight modules are assigned.'}</p>`);
  if (searching) return `${head}${between}<div class="overview ministry-overview today">${shortcuts}${section('Oversight modules', pages, { id: 'modules', actions: filter })}</div>`;
  const parts = todayWork(work ?? { threads: [], canSeeAudit: false }, [], primary?.href);
  return `${head}${between}<div class="overview ministry-overview today"${fromTasks ? ' data-role-home' : ''}>${todayFirst(primary)}${parts.live}${parts.recent}${parts.closed}` +
    section('Find a service', shortcuts + `<details class="today-fold today-browse"><summary>Browse oversight modules</summary>${pages}</details>`, { id: 'modules', actions: filter }) + parts.parts + '</div>';
}

// Use the same scoped rows as the Overview. Decisions remain on the source pages.
export function modulePanel(a: MinistryAssignment, id: string, data?: WorkSummary) {
  const m = allowedModules(a).find(x => x.id === id && ['inspections', 'finance', 'governance', 'performance'].includes(x.id));
  if (!m) return null;
  const has = (p: string) => a.permissions.includes(p);
  const [action, href] = id === 'governance' ? ['Open my case work', '/ministry/governance/cases']
    : id === 'finance' ? ['Review temple totals', '/ministry/funds']
    : id === 'inspections' ? (has('inspection.record') ? ['Record an inspection', '/ministry/governance/inspections/new'] : ['View inspection schedule', '/ministry/governance#inspection-schedule'])
    : has('oversight.state.read') || has('oversight.jurisdiction.read') ? ['View service indicators', '/ministry/oversight'] : ['Track evidence requests', '/ministry/oversight/exports'];
  const rows = data?.rows ?? [];
  const warning = !data || data.unavailable.length ? 'Some counts could not load. Open the source below or refresh this page.'
    : data.limited.length ? 'Some counts require a different assignment. Ask your Ministry supervisor to verify your jurisdiction.'
    : !rows.some(r => r.priority !== 'info') ? 'No pending items for this assignment.' : '';
  const links = rows.map(r => `<li><a href="${escapeHtml(r.href)}"><strong>${r.count} · ${escapeHtml(r.label)}</strong> — ${escapeHtml(r.action)}</a></li>`).join('');
  return drawer({ id: 'page-title', title: m.title, subtitle: scopeName(a), close: '/ministry', back: '/ministry', backLabel: 'Overview',
    body: `<div data-module-work="${id}">${warning ? '<p class="note">' + warning + '</p>' : ''}${links ? '<ul class="links">' + links + '</ul>' : ''}` +
      `<a class="button btn-secondary" href="${href}">${action}</a></div>` });
}

export function districtsPanel(a: MinistryAssignment, temples: TempleSummary[], filter = '') {
  const due = temples.filter(t => t.inspection === 'Due');
  const exceptions = temples.filter(t => t.exceptions > 0);
  const choices = [
    { key: '', label: 'All temples', records: temples },
    { key: 'due', label: 'Inspection due', records: due },
    { key: 'exceptions', label: 'Temples with exceptions', records: exceptions },
  ];
  const selected = choices.find(choice => choice.key === filter) ?? choices[0];
  const filters = choices.map(choice => `<a href="/ministry/districts${choice.key ? '?status=' + choice.key : ''}"${choice === selected ? ' aria-current="page"' : ''}><strong>${choice.records.length}</strong> ${choice.label}</a>`).join('');
  const rows = selected.records.map(t => [`<a data-opens-drawer href="/ministry/districts/${encodeURIComponent(t.id)}">${escapeHtml(t.name)}</a>`, escapeHtml(districtName(t.jurisdiction)),
    chip(t.inspection, t.inspection === 'Due' ? 'warn' : 'ok'), String(t.exceptions)]);
  return drawer({ id: 'page-title', title: 'District oversight', subtitle: 'Temples in scope · ' + scopeName(a), close: '/ministry', back: '/ministry', backLabel: 'Overview',
    body: `<nav class="count-links" aria-label="Filter temples">${filters}</nav>` +
      table({ caption: selected.label, head: ['Temple', 'Jurisdiction', 'Inspection', 'Exceptions'], rows, numeric: [3],
        empty: temples.length ? 'No temples match this filter.' : 'No temples are available in this assignment.' }) });
}
// Quick read-only view of one temple (drawer over the districts table).
export function templeDrawer(temple: TempleSummary, detail: string | null) {
  const base = '/ministry/districts';
  const own = base + '/' + encodeURIComponent(temple.id);
  if (detail) {
    const text = detail === 'inspection' ? 'Inspection status: ' + temple.inspection : 'Open exceptions: ' + temple.exceptions;
    return drawer({ id: 'temple-detail-title', title: detail === 'inspection' ? 'Inspection' : 'Exceptions', subtitle: temple.name, close: base, back: own,
      body: `<p>${escapeHtml(text)}</p><p class="note">Inspection and exception records appear here when the registry feed is connected.</p>` });
  }
  return drawer({ id: 'temple-title', title: temple.name, subtitle: temple.jurisdiction, close: base,
    body: `<ul class="links"><li><a data-drawer-link href="${escapeHtml(own + '?detail=inspection')}">Inspection status: ${escapeHtml(temple.inspection)} ›</a></li>` +
      `<li><a data-drawer-link href="${escapeHtml(own + '?detail=exceptions')}">Open exceptions: ${escapeHtml(String(temple.exceptions))} ›</a></li></ul>` });
}
