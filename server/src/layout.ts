import { directory, workspaceRoute } from './workspace.ts';
import { taskWords } from './workflow.ts';
// Shared page shell for every signed-in page (docs/design/LAYOUT.md §3): top bar, role-aware sidebar with expandable groups, page frame,
// footer, editorial hero, illustrated cards / work tiles, and the art registry. One stylesheet family (/staff/tokens.css, /staff/app.css).
import { escapeHtml } from './drawer.ts';
import { districtName } from './district-name.ts';

// ---- Art registry (§2): approved realistic grayscale editorial illustrations only. Served from /staff/art/<name>; decorative (alt="").
// The focal point of each image lives in app.css ([data-art=…]) so 3:1, 2:1 and 4:1 sources crop to their subject at 5:2.
export const art = {
  templeHero: 'temple-hero', ministryHero: 'ministry-hero', signIn: 'temple-login',
  eticketing: 'module-4', counter: 'print-counter', gate: 'ministry-performance', refunds: 'ministry-finance', audit: 'ministry-audit',
  registry: 'ministry-registry', inspections: 'ministry-inspections', governance: 'ministry-governance', performance: 'ministry-performance',
  finance: 'ministry-finance', catalogue: 'module-4',
} as const;

// ---- Functional icons (§2.3): stroke icons in currentColor, always paired with a text label.
const paths: Record<string, string> = {
  overview: 'M4 11 12 4l8 7M6 10v10h12V10M10 20v-5h4v5',
  ticketing: 'M4 8a2 2 0 0 0 0 4v0a2 2 0 0 1 0 4v2h16v-2a2 2 0 0 1 0-4 2 2 0 0 0 0-4V6H4zM14 6v12',
  counter: 'M3 10h18v10H3zM6 10V5h12v5M8 15h8',
  gate: 'M4 20V9a8 5 0 0 1 16 0v11M8 20v-8M16 20v-8M4 20h16',
  refunds: 'M4 12a8 8 0 1 0 3-6.2M4 4v5h5M10 9h5M10 12h5M12 12l-2 4',
  devices: 'M6 9V4h12v5M4 9h16v8H4zM7 17v3h10v-3M8 13h1',
  audit: 'M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM15 15l5 5M7 10h6',
  registry: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11M9 8h6',
  districts: 'M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11zM12 8v4',
  catalogue: 'M12 3c1.5 2 2 3.3 2 4.5a2 2 0 0 1-4 0C10 6.3 10.5 5 12 3zM6 14h12l-2 6H8zM12 10v4',
  help: 'M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12M9 9C9 5 16 5 15 9Q15 10 12 12V14M12 17H12.1',
  identity: 'M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 20a8 6 0 0 1 16 0',
  modules: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  menu: 'M4 6h16M4 12h16M4 18h16', close: 'M6 6l12 12M18 6 6 18', signout: 'M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10',
  finance: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
  chart: 'M4 20h16M6 16v-5M10 16V7M14 16v-7M18 16V5',
  policy: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9 12l2 2 4-4',
  bed: 'M3 18V7M3 13h18v5M21 18v-5a3 3 0 0 0-3-3h-7v3M7 11a1.5 1.5 0 1 0 0-.01',
  meal: 'M4 13h16a8 8 0 0 1-16 0zM12 5v3M8 6v2M16 6v2M3 21h18',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M8 14h2M14 14h2M8 17h2',
  clean: 'M14 3l-4 9M7 12h8l2 9H5zM9 16v5M13 16v5',
  clipboard: 'M8 4h8v3H8zM6 5H5v16h14V5h-1M8 11h8M8 15h5',
  box: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10',
  gem: 'M6 4h12l3 5-9 11L3 9zM3 9h18M9 4l3 5 3-5M12 9v11',
  people: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 5 0 0 1 12 0M16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 6',
  gavel: 'M13 4l7 7M10 7l7 7M12 5l-5 5 3 3 5-5M8 12l-5 5 3 3 5-5M4 21h9',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  lamp: 'M12 3c1.5 2 2 3 2 4a2 2 0 0 1-4 0c0-1 .5-2 2-4zM7 11h10l-2 4H9zM12 15v4M8 21h8',
  building: 'M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6M3 10h18',
  land: 'M3 18l5-6 4 4 3-3 6 5zM3 21h18M16 6a2 2 0 1 0 0-.01',
  chat: 'M4 5h16v11H9l-5 4zM8 9h8M8 12h5',
  hands: 'M12 21c-4-2-7-5-7-9V6l3 1v5M12 21c4-2 7-5 7-9V6l-3 1v5M12 4v10',
  water: 'M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11zM9 15a3 3 0 0 0 3 3',
  wrench: 'M15 4a5 5 0 0 0-5 6l-6 6 4 4 6-6a5 5 0 0 0 6-5l-3 3-3-1-1-3z',
  search: 'M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM15 15l5 5',
  bell: 'M4 17h16l-2-3V9a6 6 0 0 0-12 0v5zM10 20a2 2 0 0 0 4 0',
  history: 'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l4 2',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  refresh: 'M20 10a8 8 0 1 0 0 5M20 4v6h-6',
  keyboard: 'M3 7h18v10H3zM7 11h.01M11 11h.01M15 11h.01M7 14h10',
  chevron: 'M9 6l6 6-6 6',
  scene: 'M3 5h18v14H3zM3 15l5-5 4 4 3-3 6 6',
};
export const icon = (name: string, size = 20) => `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${paths[name] ?? paths.modules}"/></svg>`;

// ---- Navigation model.
// section: a small heading shown above this link in the menu (E-ticketing groups its pages under Set up, Counters and Every day).
export type NavLink = { label: string; href: string; match?: string[]; section?: string };
// closed: the module behind this group is not open at the temple. It shows as one line with a "Not open" tag and no pages under it.
export type NavGroup = { id: string; label: string; icon: string; href?: string; links?: NavLink[]; match?: string[]; exact?: boolean; closed?: boolean };
const matches = (current: string, prefixes: string[]) => prefixes.some(p => current === p || current.startsWith(p + '/') || current.startsWith(p + '?'));
// The module a page belongs to, by its most specific menu address, for the How it works button (assets/staff/how.js).
export type PageGuide = { id: string; label: string; page?: string };
export function guideFor(groups: NavGroup[], current: string): PageGuide | undefined {
  const path = current.split('?')[0];
  let best: PageGuide | undefined, length = 0;
  const consider = (prefix: string | undefined, guide: PageGuide) => {
    const p = prefix?.split('?')[0];
    if (p && p.length > length && (path === p || path.startsWith(p + '/'))) { best = guide; length = p.length; }
  };
  for (const g of groups) {
    if (g.id === 'overview') continue;
    for (const l of g.links ?? []) for (const p of [l.href, ...(l.match ?? [])]) consider(p, { id: g.id, label: g.label, page: l.label });
    for (const p of [g.href, ...(g.match ?? [])]) consider(p, { id: g.id, label: g.label, page: g.links ? undefined : g.label });
  }
  return best;
}
function sidebar(groups: NavGroup[], current: string, footer: NavGroup, context: ShellContext) {
  const route = workspaceRoute(current, context.workspace);
  const shortcuts = (context.workspace === 'temple' && context.role === 'Cashier' && context.issueTickets ?
    '<li class="nav-single"><a href="/temple/counter/work">'+icon('counter')+'<span>My work</span></a></li>' : '') + route.pages.map(p=>'<li class="nav-single"><a href="'+escapeHtml(p.href)+'"'+(p.active?' aria-current="page"':'')+'>'+icon(p.icon)+'<span>'+p.label+'</span></a></li>').join('');
  const menu = groups.filter(g => g.id !== 'overview' || route.selected);
  // A link is current on its own path, or under its match prefixes (its own path's prefix when it lists none).
  const linkHere = (l: NavLink) => l.href.startsWith('/ministry?manage=') ? current === l.href : current.split('?')[0] === l.href.split('?')[0] || matches(current, l.match ?? [l.href.split('?')[0]]);
  const linkHtml = (l: NavLink) => (l.section ? `<li class="nav-section" aria-hidden="true">${escapeHtml(l.section)}</li>` : '') +
    `<li><a href="${escapeHtml(l.href)}"${linkHere(l) ? ' aria-current="page"' : ''}>${escapeHtml(l.label)}</a></li>`;
  const group = (g: NavGroup) => {
    if (g.closed && g.href) {
      const here = matches(current, g.match ?? [g.href]);
      return `<li class="nav-single nav-closed" data-nav-closed="${escapeHtml(g.id)}"><a href="${escapeHtml(g.href)}"${here ? ' aria-current="page"' : ''}>${icon(g.icon)}<span>${escapeHtml(g.label)}</span><span class="nav-tag">Not open</span></a></li>`;
    }
    if (!g.links && g.id !== 'overview' && g.href) {
      // Keep the original destination first, including its matching rules.
      g = { ...g, links: [{ label: g.label, href: g.href, match: g.match }] };
    }
    if (!g.links) {
      const here = g.exact ? !current.startsWith('/ministry?manage=') && current.split('?')[0] === g.href : matches(current, g.match ?? [g.href!]);
      return `<li class="nav-single"><a href="${escapeHtml(g.href!)}"${here ? ' aria-current="page"' : ''}>${icon(g.icon)}<span>${escapeHtml(g.label)}</span></a></li>`;
    }
    const open = g.links.some(linkHere) || matches(current, g.match ?? []);
    return `<li><details class="nav-group" data-nav-group="${g.id}"${open ? ' open' : ''}><summary>${icon(g.icon)}<span>${escapeHtml(g.label)}</span></summary><ul data-label="${escapeHtml(g.label)}">${g.links.map(linkHtml).join('')}<li><a href="#how-${escapeHtml(g.id)}" data-how="${escapeHtml(g.id)}" aria-haspopup="dialog" aria-label="How it works · ${escapeHtml(g.label)}">How it works</a></li></ul></details></li>`;
  };
  return `<nav class="sidebar" id="sidebar" aria-label="Workspace">
    <div class="mobile-menu-head"><div><strong><img class="brand-logo" src="/staff/art/mytemple-logo" alt="" width="60" height="60">mytemple</strong><button type="button" data-nav-close aria-label="Close menu">${icon('close')}<span>Close</span></button></div>
    <label>${icon('search', 16)}<input type="search" autocomplete="off" data-nav-filter aria-label="Find a destination" placeholder="Find a destination" enterkeyhint="go"></label>
    <span role="status" data-nav-status></span></div><ul class="nav-list desk-nav">${shortcuts}</ul>
    <details class="desk-all" open><summary>All services</summary><ul class="nav-list">${menu.map(group).join('')}</ul></details>` +
    `<ul class="nav-list nav-footer">${group(footer)}</ul>` +
    // The red block of the side panel: the Org chart, How it works (assets/staff/how.js opens this page's guide, else the guides page), search
    // and Sign out stay in reach on every page. On a phone the same block closes the menu.
    `<div class="side-foot"><div class="side-help"><button type="button" data-org-chart-open aria-haspopup="dialog"><img src="/staff/art/ministry-governance" alt="" loading="lazy"><span>Org chart<small>Where do I fit?</small></span></button>` +
    `<a href="/${context.workspace}?desk=guides" data-side-guide><img src="/staff/art/scene-institutions" alt="" loading="lazy"><span>How it works<small>Your job, step by step</small></span></a></div>` +
    `<div class="side-find"><span aria-hidden="true">Find anything else</span><button type="button" class="search-trigger" data-palette-open aria-label="Search or jump to…" aria-keyshortcuts="Control+K Meta+K">${icon('search', 18)}<span class="search-label">Search tasks and help</span></button></div>` +
    `<a class="side-out" href="/staff/sign-in?signout">Sign out</a></div></nav>`;
}

type AssignmentDetails = { station?: string; shift?: string; jurisdiction?: string; caseId?: string; workOrderId?: string };
export type ShellContext = { supervisor?: boolean; roleDesk?: boolean; assignment?: AssignmentDetails; issueTickets?: boolean; workspace: 'temple' | 'ministry'; workspaceLabel: string; place: string; role: string;
  // OM-1: the signed-in person and how many jobs they hold at this place (the top pill names the person, not one job, when there are several).
  person?: string; avatar?: string; jobs?: number };
export function identityGroup(workspace: 'temple' | 'ministry', staff = false): NavGroup {
  return { id: 'identity', label: 'Identity & Access', icon: 'identity', links: [
    { label: 'Your access', href: '/' + workspace + '/access' },
    ...(staff ? [{ label: 'Staff and roster', href: '/' + workspace + '/staff' }] : []),
    { label: 'My jobs', href: '/staff/sign-in?manage' },
    { label: 'My password and sign-in', href: '/staff/account' },
    { label: 'Sign out', href: '/staff/sign-in?signout' },
  ] };
}

// ---- Illustration (the main design pillar): every page and sub-page carries one approved pencil sketch in its head. The sketches are the
// crops of the approved overview sheet (assets/staff/art/overview-scenes.jpg → scene-<module>.jpg), the approved Ministry art and the
// approved pencil sketches of the public site (ticket-*, ticketing-*, stay-*); nothing is drawn by code. A sub-page gets a sketch of its
// own where one fits its subject, otherwise its module's scene. Drawers, modals and empty states carry no sketch, so no sketch repeats on
// a page. Longest prefix wins; a workspace root keeps its own hero and gets no banner.
const sceneIds = ['funds', 'accommodation', 'amenities', 'prasada', 'grievances', 'institutions', 'rituals', 'festivals', 'kitchen',
  'stores', 'sanitation', 'assets', 'heritage', 'staffing', 'estate', 'tenders', 'governance', 'oversight', 'housekeeping'] as const;
// A prefix ending in '/*' matches only pages below it (the module page itself keeps its own scene).
const scenePrefixes: [string, string][] = [
  // E-ticketing, counter, gate and refunds.
  ['/temple/catalogue', 'module-4'], ['/temple/catalogue/new', 'ticket-1'], ['/temple/catalogue/statewide', 'ministry-hero'], ['/temple/slots', 'ticketing-1'],
  ['/temple/settings', 'temple-feature'], ['/temple/counter', 'print-counter'], ['/temple/counter/tills', 'ticket-6'], ['/temple/reprints', 'ticketing-3'],
  ['/temple/devices', 'ticket-2'], ['/temple/counters', 'ticket-2'], ['/temple/gate', 'ministry-performance'], ['/temple/gate/exceptions', 'ticket-4'],
  ['/temple/refunds', 'ministry-finance'], ['/temple/refunds/*', 'ticketing-5'], ['/temple/finance', 'ministry-finance'],
  // Funds and hundi.
  ['/temple/donations', 'scene-funds'], ['/temple/donations/ledger', 'ticketing-6'], ['/temple/donations/certificates', 'ministry-registry'],
  ['/temple/donations/reconcile', 'ministry-audit'], ['/temple/hundi', 'module-2'], ['/temple/hundi/valuables', 'scene-heritage'],
  // Stays, prasada and kitchen.
  ['/temple/accommodation/setup', 'stay-1'], ['/temple/accommodation/bookings', 'stay-2'], ['/temple/accommodation/lookup', 'stay-3'],
  ['/temple/accommodation/housekeeping', 'scene-housekeeping'], ['/temple/hospitality-accounts', 'stay-4'], ['/temple/prasada/setup', 'module-5'],
  ['/temple/prasada/coupons', 'ticketing-2'], ['/temple/kitchen/stock', 'scene-stores'],
  // People, policy and access.
  ['/temple/users', 'scene-staffing'], ['/temple/staff', 'scene-staffing'], ['/temple/devotee', 'scene-grievances'], ['/temple/policies', 'ministry-governance'], ['/temple/upi-setup', 'stay-4'], ['/ministry/upi-readiness', 'ministry-audit'],
  ['/temple/access', 'temple-login'], ['/ministry/access', 'temple-login'],
  // Ministry and audit.
  ['/ministry/registry', 'ministry-registry'], ['/ministry/registry/onboard', 'temple-feature'], ['/ministry/districts', 'ministry-inspections'], ['/ministry/first-hires', 'scene-staffing'],
  ['/ministry/catalogue', 'module-4'], ['/ministry/catalogue/publish', 'ticket-1'], ['/ministry/hospitality', 'scene-accommodation'],
  ['/ministry/hospitality/rules', 'stay-1'], ['/ministry/devotee', 'scene-grievances'], ['/ministry/oversight/visits', 'ministry-inspections'],
  ['/ministry/oversight/exports', 'ministry-audit'], ['/ministry/modules/inspections', 'ministry-inspections'], ['/ministry/modules/finance', 'ministry-finance'],
  ['/ministry/modules/governance', 'ministry-governance'], ['/ministry/modules/performance', 'ministry-performance'],
  ['/audit', 'ministry-audit'], ['/audit/funds', 'scene-funds'], ['/audit/hospitality', 'scene-accommodation'], ['/audit/lineage', 'ticket-5'],
];
export function sceneFor(path: string): string | null {
  const clean = path.split('?')[0];
  const hit = scenePrefixes.filter(([p]) => p.endsWith('/*') ? clean.startsWith(p.slice(0, -1)) : clean === p || clean.startsWith(p + '/'))
    .sort((a, b) => b[0].replace('/*', '/').length - a[0].replace('/*', '/').length)[0];
  if (hit) return hit[1];
  const seg = clean.split('/')[2];
  return seg && (sceneIds as readonly string[]).includes(seg) ? 'scene-' + seg : null;
}
// The page head of every full page (Panel.page) gains the module scene on its right, fading into the title.
function illustrate(main: string, scene: string | null) {
  if (!scene || !main.includes('<header class="page-head">')) return main;
  return main.replace('<header class="page-head">', `<header class="page-head has-art"><img class="page-art" data-art="${scene}" src="/staff/art/${scene}" alt="" loading="eager" decoding="async">`);
}

// ---- Breadcrumbs from the navigation tree: workspace › module › page › record (the page title when it is deeper than the nav link).
type Crumb = { label: string; href?: string };
function activeDestination(nav: NavGroup[], current: string) {
  const path = current.split('?')[0];
  const here = (href: string, match?: string[]) => href.startsWith('/ministry?manage=') ? current === href : path === href.split('?')[0] || matches(current, match ?? [href.split('?')[0]]);
  const scored: { group: NavGroup; link?: NavLink; len: number }[] = [];
  for (const g of nav) {
    if (g.id === 'overview') continue;
    for (const l of g.links ?? []) if (here(l.href, l.match)) scored.push({ group: g, link: l, len: l.href.split('?')[0].length + 1 });
    if (!g.links && g.href && here(g.href, g.match)) scored.push({ group: g, len: g.href.length });
    else if (g.links && matches(current, g.match ?? [])) scored.push({ group: g, len: 0 });
  }
  return scored.sort((a,b)=>b.len-a.len)[0];
}

function crumbsFor(nav: NavGroup[], current: string, context: ShellContext, title: string): Crumb[] {
  const home = '/' + context.workspace;
  const trail: Crumb[] = [{ label: context.workspaceLabel, href: home }];
  const path = current.split('?')[0];
  const best = activeDestination(nav,current);
  if (best) {
    const groupHref = best.group.href ?? best.group.links?.[0]?.href;
    trail.push({ label: best.group.label, href: groupHref });
    if (best.link && best.link.label !== best.group.label && best.link.href !== groupHref) trail.push({ label: best.link.label, href: best.link.href });
  }
  const last = trail.at(-1)!;
  if (title && title !== last.label && path !== home) trail.push({ label: title });
  else if (path === (last.href ?? '').split('?')[0]) delete last.href;
  return trail;
}
const crumbHtml = (trail: Crumb[]) => `<nav class="crumbs" aria-label="Breadcrumb"><ol>${trail.map((c, i) => {
  const lastOne = i === trail.length - 1;
  return `<li>${c.href && !lastOne ? `<a href="${escapeHtml(c.href)}">${escapeHtml(c.label)}</a>` : `<span${lastOne ? ' aria-current="page"' : ''}>${escapeHtml(c.label)}</span>`}</li>`;
}).join('')}</ol></nav>`;

// ---- Command palette data: every destination this assignment can open (the same permission-gated nav), as inert JSON.
function commands(nav: NavGroup[], footer: NavGroup, context: ShellContext, current: string) {
  const list: { label: string; href: string; group: string; icon: string }[] = [];
  for (const page of workspaceRoute(current, context.workspace).pages)
    list.push({label:page.label,href:page.href,icon:page.icon,group:'Workspace'});
  for (const g of [...nav, footer]) {
    if (g.links) for (const l of g.links) list.push({ label: l.label, href: l.href, group: g.label, icon: g.icon });
    else if (g.href && !list.some(l => l.href === g.href)) list.push({ label: g.label, href: g.href, group: 'Go to', icon: g.icon });
  }
  return JSON.stringify(list.map(r => ({ ...r, keywords: taskWords(r.href, context.issueTickets) }))).replaceAll('<', '\\u003c');
}

function assignmentMenu(context: ShellContext) {
  const { station, shift, jurisdiction, caseId, workOrderId } = context.assignment ?? {};
  const ministry = context.workspace === 'ministry';
  const role = context.role.split(' · ')[0];
  const scene = /cashier|print|counter/i.test(role) ? art.counter :
    /ticket|catalogue/i.test(role) ? art.eticketing :
    /kitchen|meal|prasada/i.test(role) ? 'scene-kitchen' :
    /store|procurement/i.test(role) ? 'scene-stores' :
    /donation|hundi|finance/i.test(role) ? 'scene-funds' :
    /executive|governance/i.test(role) ? 'scene-governance' :
    /audit/i.test(role) ? art.audit :
    ministry ? 'scene-oversight' : 'scene-staffing';
  const fields = [
    [ministry ? 'Office' : 'Temple', context.place], ['Jurisdiction', ministry && jurisdiction ? districtName(jurisdiction) : jurisdiction],
    [/cashier|counter/i.test(role) ? 'Counter' : 'Station', station],
    ['Shift', shift], ['Case', caseId], ['Work order', workOrderId],
  ].map(([name, value]) => value ? '<dt>'+name+'</dt><dd>'+escapeHtml(value)+'</dd>' : '').join('');
  // The top bar names the job in use (Shashi 2026-12-18): role, then counter or station and the place, instead of "My assignment". The Org
  // chart button sits joined to it and opens the full-screen org chart (assets/staff/org-chart.js, GET /v1/org-chart).
  const roleName = ministry && jurisdiction ? role : context.role;
  const where = [station ? stationLabel(station) : '', context.place].filter(Boolean).join(' · ');
  // A generated counter id has no readable form here: the switcher script (workload.js) puts the counter's own name in its place.
  const rawStation = !!station && stationLabel(station) === station.replace(/^syn-/, '');
  const detail = [where, shift && 'Shift ' + shift, caseId && 'Case ' + caseId, workOrderId && 'Work order ' + workOrderId].filter(Boolean).join(' · ');
  // OM-1 (Shashi 2026-12-19): no switching between jobs. With several jobs here the pill names the person and counts the jobs; the card lists
  // them plainly (workload.js fills it from /v1/session). One job keeps its role name.
  const many = (context.jobs ?? 1) > 1;
  // The pill names the signed-in person whenever the server knows the name (Red Team RT0-D1), with the job beside the place; the role alone
  // is shown only for an account that has no display name.
  const named = !many && !!context.person;
  const who = many ? context.person || 'Your ' + context.jobs + ' jobs' : context.person || roleName;
  const pillWhere = many ? [where, context.jobs + ' jobs'].filter(Boolean).join(' · ') : named ? [roleName, where].filter(Boolean).join(' · ') : where;
  const avatarImg = context.avatar && /^avatar-[a-z0-9-]+$/.test(context.avatar) ? `<img src="/staff/art/${context.avatar}" alt="" width="42" height="42">` : '';
  const orgIcon = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="5" rx="1"/><rect x="2" y="17" width="6" height="5" rx="1"/><rect x="16" y="17" width="6" height="5" rx="1"/><path d="M12 7v5M5 17v-3h14v3"/></svg>';
  return `<div class="job-pill"><button type="button" class="assignment-trigger" popovertarget="assignment-card" aria-label="${escapeHtml((many ? who + ', ' + context.jobs + ' jobs' : (named ? who + ', ' : '') + 'Working as ' + roleName) + (where ? ', ' + where : '') + '. Show your jobs')}">` +
`<span class="job-avatar" aria-hidden="true"${avatarImg ? ' data-has-avatar' : ''}>${avatarImg || escapeHtml(initials(who))}</span><span class="job-text"><strong>${escapeHtml(who)}</strong>${pillWhere ? `<small${rawStation ? ` data-station-id="${escapeHtml(station!)}"` : ''}>${escapeHtml(pillWhere)}</small>` : ''}</span>` +
`<svg aria-hidden="true" class="job-caret" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg></button>` +
`<button type="button" class="org-chart-trigger" data-org-chart-open aria-haspopup="dialog">${orgIcon}<span>Org chart</span></button></div>
<section id="assignment-card" popover aria-label="Your jobs">
<img src="/staff/art/${scene}" loading="lazy" alt="">
<button type="button" popovertarget="assignment-card" popovertargetaction="hide" aria-label="Close">×</button>
<div class="job-who"><span class="job-avatar" aria-hidden="true" data-person-initials${avatarImg ? ' data-has-avatar' : ''}>${avatarImg || escapeHtml(initials(who))}</span><span><strong data-person-name>${escapeHtml(who)}</strong><small>${escapeHtml(context.place)}</small></span></div>
<p class="job-heading">Your jobs${many ? ' (' + context.jobs + ')' : ''}</p>
${many ? '<p class="job-note">Everything these jobs allow is already in your menu. There is nothing to switch.</p>' : `<div class="job-current"><span><strong>${escapeHtml(roleName)}</strong><small>${escapeHtml(detail)}</small></span></div>`}
<dl hidden>${fields}</dl>
<div class="assignment-options"><p role="status">${many ? 'Loading your jobs…' : ''}</p>
<input type="search" aria-label="Find a job" placeholder="Find a job" hidden>
<div data-assignment-list></div></div>
<div class="job-foot"><button type="button" data-org-chart-open>Where do I fit? Org chart</button></div></section>
<dialog id="org-chart" class="org-chart" aria-label="Org chart"></dialog>`;
}
export const stationLabel = (station: string) => station.replace(/^syn-/, '').replace(/^counter-0*(\d+)$/i, 'Counter $1').replace(/^gate-0*(\d+)$/i, 'Gate $1');
const initials = (text: string) => text.split(/[\s·-]+/).filter(w => /^[A-Za-z]/.test(w)).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '•';

// Only link to tasks already granted in this assignment's navigation.
function workspaceTasks(nav:NavGroup[],current:string,context:ShellContext, route:ReturnType<typeof workspaceRoute>, dedicatedSale:boolean) {
  const path=current.split('?')[0];
  const labels:Record<string,string>={
    '/temple/catalogue':'Tickets and prices', '/temple/catalogue/new':'Add a darshan or seva',
    '/temple/catalogue/statewide':'Statewide offerings','/temple/settings':'Open or close e-tickets',
    '/temple/counter':context.issueTickets?'Sell tickets':'Find a sale',
    '/temple/counter/tickets':'What each counter sells','/temple/counter/tills':context.issueTickets?'My cash handover':'Cash handover',
    '/temple/counters':'Counters','/temple/devices':'Counters and printers','/temple/reprints':'Reprints',
    '/temple/gate':'Scan tickets','/temple/gate/exceptions':'Gate exceptions',
    '/temple/refunds':'Refunds','/temple/finance':'Reconcile collections',
    '/temple/verification':'Verification queue','/temple/policies':'Ticket rules','/ministry/catalogue':'Review offerings',
    '/ministry/catalogue/publish':'Publish a definition','/ministry/registry':'Temple requests'
  };
  // Three groups, each with its own heading (Shashi 2026-12-18: make the e-ticket functions visible).
  const sectionOf:Record<string,string>={
    '/temple/catalogue':'Set up','/temple/catalogue/new':'Set up','/temple/catalogue/statewide':'Set up','/temple/settings':'Set up','/temple/policies':'Set up',
    '/temple/counters':'Counters','/temple/devices':'Counters','/temple/counter/tickets':'Counters','/temple/counter/tills':'Counters',
  };
  const entries=nav.flatMap(g=>g.links ?? (g.href?[{href:g.href,label:g.label}]:[]))
    .filter(l=>Object.hasOwn(labels,l.href));
  const active=entries.filter(l=>matches(path,[l.href]) || l.href==='/temple/catalogue' && path.startsWith('/temple/slots'))
    .sort((a,b)=>b.href.length-a.href.length)[0];
  const link=(l:{href:string;label:string})=>'<a href="'+escapeHtml(l.href)+'"'+(l===active?' aria-current="page"':'')+'>'+
    escapeHtml(l.href==='/ministry/catalogue' ? l.label : labels[l.href])+'</a>';
  const links=entries.map(link);
  if (context.role === 'Cashier' && context.issueTickets && context.workspace === 'temple')
    links.unshift('<a href="/temple/counter/work">My work</a>');
  const grouped=context.workspace==='temple' && !(context.role === 'Cashier' && context.issueTickets) && entries.length>3;
  const groupHtml=['Set up','Counters','Every day'].map(title=>{
    const mine=entries.filter(l=>(sectionOf[l.href] ?? 'Every day')===title);
    return mine.length ? '<div class="ticket-task-group"><span>'+title+'</span>'+mine.map(link).join('')+'</div>' : '';
  }).join('');
  const classic = grouped ? '<nav class="ticket-tasks ticket-tasks-grouped" aria-label="E-ticketing tasks"><strong>E-ticketing</strong>'+groupHtml+'</nav>'
    : '<nav class="ticket-tasks" aria-label="E-ticketing tasks"><strong>E-ticketing</strong>'+links.join('')+'</nav>';
  if (dedicatedSale) return classic;
  const ticketBar = active && entries.length > 1 && !path.startsWith('/ministry/registry') ? classic : '';
  const here = activeDestination(nav,current);
  const group = here?.group;
  const related = group?.links ?? (group?.href ? [{href:group.href,label:group.label}] : []);
  const moduleMenu = !ticketBar && group && related.length
    ? '<nav class="module-tasks" aria-label="'+escapeHtml(group.label)+'"><strong>'+escapeHtml(group.label)+'</strong>'+
      related.map(link=>'<a href="'+escapeHtml(link.href)+'"'+(here.link===link || current===link.href?' aria-current="page"':'')+'>'+escapeHtml(link.label)+'</a>').join('')+'</nav>'
    : '';
  const shortcutArt: Record<string,string> = {
    '': context.workspace === 'ministry' ? art.ministryHero : 'overview-hero',
    services: 'temple-feature', guides: 'scene-institutions',
  };
  const destinations = route.pages.filter(page=>!page.active).map(page=>
    '<a href="'+escapeHtml(page.href)+'"><img loading="lazy" alt="" src="/staff/art/'+shortcutArt[page.id]+'">'+escapeHtml(page.id==='services'?'All services':page.label)+'</a>').join('');
  const toolbar = '<div class="task-layout" data-task-layout'+(context.supervisor?' data-ticket-supervisor':'')+(context.roleDesk?' data-role-desk':'')+' hidden>' +
    '<button type="button" data-task-menu aria-expanded="false" aria-controls="task-menu">My work &amp; help ▾</button>' +
    '<span>'+escapeHtml(context.place)+' · '+escapeHtml(context.role)+'</span>' +
    '<button type="button" data-toggle-task>Classic view</button></div>';
  const menu = '<div id="task-menu">'+ticketBar+moduleMenu+
    '<nav class="task-destinations" aria-label="Workspace shortcuts">'+destinations+'</nav></div>';
  return toolbar + menu;
}

// Page details in the top bar (Shashi 2026-12-18): the page's date line and its module status sit beside the job in use, not under the title.
// The temple's name is left off the line because the job button next to it already names it. A subtitle that is not about the temple and day
// stays under its title. The page keeps its own copy (.in-topbar) for widths and focused views where the top bar has no room (app.css).
export function topbarDetails(content: string, place: string) {
  let line = '', status = '';
  const name = escapeHtml(place);
  const main = content
    .replace(/^<p class="module-line"([^]*?)<\/p>/, (all, rest: string) => {
      status = '<p class="topbar-status"' + rest.replace(/ role="status"| data-module-readiness="[^"]*"/g, '') + '</p>';
      return all.replace('class="module-line"', 'class="module-line in-topbar"');
    })
    .replace(/(<header class="page-head">[^]*?)<p class="subtitle">([^<]*)<\/p>/, (all, before: string, text: string) => {
      if (before.includes('</header>') || (text !== name && !text.startsWith(name + ' · '))) return all;
      line = text.slice(name.length + 3);
      return before + '<p class="subtitle in-topbar">' + text + '</p>';
    });
  const html = line || status ? `<div class="topbar-details" role="group" aria-label="Page details">${line ? `<p class="topbar-line" title="${line}">${line}</p>` : ''}${status}</div>` : '';
  return { main: html ? main : content, html };
}

// The page frame. `main` is already-rendered content; `drawer` an optional aside rendered after it (deep link).
export function shell(options: { registryCode?: string; title: string; context: ShellContext; nav: NavGroup[]; current: string; main: string; drawer?: string; scripts?: string[]; mainClass?: string; staff?: boolean; workScope?: string; guide?: PageGuide }) {
  const { title, context, nav, current, main, drawer, scripts = [], mainClass, staff = false } = options;
  const home = '/' + context.workspace;
  const footer = identityGroup(context.workspace, staff);
  if (context.role.toLowerCase() === 'photo enrollment operator') {
    const photo = footer.links?.find(link => link.href === '/temple/staff');
    if (photo) photo.label = 'Photo enrollment';
  }
  const scene = sceneFor(current);
  const guide = options.guide ?? guideFor([...nav, footer], current);
  const route = workspaceRoute(current, context.workspace);
  const listing = directory(current, context, [...nav, footer], sceneFor);
  const deskTitle = route.pages.find(p=>p.active && p.id)?.label;
  const details = topbarDetails(listing ? (route.selected ? main : '') + listing : main, context.place);
  const content = details.main;
  const crumbs = crumbHtml(deskTitle ? [{label:context.workspaceLabel, href:route.home},{label:deskTitle}] : crumbsFor(nav, current, context, title));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${context.workspace === 'temple' && options.registryCode ? '<meta name="temple-registry-code" content="' + escapeHtml(options.registryCode) + '">' : ''}
${options.workScope ? '<meta name="work-scope" content="' + escapeHtml(options.workScope) + '">' : ''}
<title>${escapeHtml(deskTitle ?? title)} · ${escapeHtml(context.workspaceLabel)} · mytemple</title>
<link rel="stylesheet" href="/staff/tokens.css"><link rel="stylesheet" href="/staff/app.css"><link rel="stylesheet" href="/staff/mytemple.css"><script type="module" blocking="render" src="/staff/menu.js"></script><script defer src="/staff/session-guard.js"></script><script type="module" src="/staff/drawer.js"></script><script type="module" src="/staff/palette.js"></script><script type="module" src="/staff/section-tabs.js"></script><script type="module" src="/staff/workload.js"></script><script type="module" src="/staff/how.js"></script><script type="module" src="/staff/org-chart.js"></script><script type="module" src="/staff/work.js"></script>${scripts.map(s => `<script type="module" src="${s}"></script>`).join('')}</head>
<body class="app" data-workspace="${context.workspace}"${scene ? ` data-scene="${scene}"` : ''}${guide ? ` data-guide="${escapeHtml(guide.id)}" data-guide-label="${escapeHtml(guide.label)}"${guide.page ? ` data-guide-page="${escapeHtml(guide.page)}"` : ''}` : ''}><a class="skip" href="#main">Skip to content</a>
<header class="topbar"><button type="button" class="menu-button" data-menu-button aria-controls="sidebar" aria-expanded="false" title="Toggle sidebar ( [ )">${icon('menu')}<span class="menu-word">Menu</span></button>
<a class="brand" href="${home}"><img class="brand-logo" src="/staff/art/mytemple-logo" alt="" width="48" height="48">mytemple</a><span class="topbar-title" aria-hidden="true">${escapeHtml(route.pages.find(p=>p.active)?.label ?? title)}</span>${mainClass === 'cashier-home' ? '<a class="cw-services" href="/temple?desk=services">All services</a>' : ''}<span class="topbar-workspace">${escapeHtml(context.workspaceLabel)}</span>
<p class="topbar-context"><span class="topbar-place">${escapeHtml(context.place)}</span><span class="topbar-role">${escapeHtml(context.role)}</span></p>
${details.html}<nav class="topbar-account" aria-label="Account">${assignmentMenu(context)}${options.workScope ? `
<button type="button" class="approval-bell" popovertarget="approval-center" aria-label="Pending approvals" title="Pending approvals">${icon('bell', 19)}<span hidden></span></button>
<div id="approval-center" role="region" popover aria-label="Pending approvals">
<div class="approval-heading"><strong>Pending approvals</strong><button type="button" aria-label="Close approvals" popovertarget="approval-center" popovertargetaction="hide">×</button></div>
<p role="status">Checking your assignment…</p><div class="approval-items"></div>
</div>` : ''}<a href="/staff/sign-in?signout">Sign out</a></nav></header>
<div class="frame">${sidebar(nav, current, footer, context)}<div class="scrim" data-scrim hidden></div>
<main id="main" class="workspace${mainClass ? ' ' + mainClass : ''}" tabindex="-1">${crumbs}${mainClass === 'cashier-home' ? '' : workspaceTasks(nav,current,context,route,content.includes('data-sale-layout'))}${illustrate(content, scene)}</main></div>
<footer class="footer"><p>mytemple · Karnataka HRI&amp;CE · local synthetic build</p><p class="footer-keys"><kbd data-mod-key>Ctrl K</kbd> search · <kbd>?</kbd> shortcuts</p></footer>
<div class="toasts" data-toasts role="status" aria-live="polite"></div>
<script type="application/json" id="app-commands">${commands(nav, footer, context, current)}</script>
${drawer ?? ''}</body></html>`;
}

// Illustrated empty state (actionable): why it is empty, and the one thing that resolves it.
export function emptyState(options: { title: string; why: string; action?: { label: string; href: string } }) {
  return `<div class="empty-state"><p class="empty-title">${escapeHtml(options.title)}</p>` +
    `<p class="empty">${escapeHtml(options.why)}</p>${options.action ? `<a class="btn" href="${escapeHtml(options.action.href)}">${escapeHtml(options.action.label)}</a>` : ''}</div>`;
}

// Editorial hero (landing surfaces only, §2.2).
export function hero(options: { eyebrow: string; title: string; lines?: string[]; image: string; id?: string; afterLines?: string }) {
  return `<section class="hero"><div class="hero-copy"><p class="eyebrow">${escapeHtml(options.eyebrow)}</p><h1${options.id ? ` id="${options.id}"` : ''} tabindex="-1">${escapeHtml(options.title)}</h1>` +
    `${(options.lines ?? []).map(l => `<p class="hero-line">${l}</p>`).join('')}${options.afterLines ?? ''}</div><img class="hero-art" data-art="${options.image}" src="/staff/art/${options.image}" alt=""></section>`;
}
// Overview card: approved art, or the work tile when no approved art exists (§2.4). A row is all art or all tiles (cardRow decides).
export type Card = { href: string; title: string; description: string; art?: string; icon: string; id?: string };
const cardHtml = (c: Card, tiles: boolean) => `<a class="card" href="${escapeHtml(c.href)}"${c.id ? ` data-card="${c.id}"` : ''}>` +
  (tiles || !c.art ? `<span class="card-tile" aria-hidden="true">${icon(c.icon, 40)}</span>` : `<img class="card-art" data-art="${c.art}" src="/staff/art/${c.art}" alt="">`) +
  `<span class="card-title">${escapeHtml(c.title)}</span><span class="card-text">${escapeHtml(c.description)}</span></a>`;
export function cardRow(cards: Card[]) {
  // Illustrated cards first, work tiles after them; both share the 5:2 frame so rows stay aligned at every width.
  const ordered = [...cards.filter(c => c.art), ...cards.filter(c => !c.art)];
  return `<div class="cards">${ordered.map(c => cardHtml(c, !c.art)).join('')}</div>`;
}
// Both schedules use inclusive date windows and keep their own navigation hooks.
export function scheduleNav(path: string, kind: 'calendar' | 'sanitation', from: string, to: string, prev: string, next: string) {
  const url = escapeHtml(path);
  const day = (value: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
    .format(new Date(value + 'T00:00:00+05:30'));
  return `<div class="schedule-tools"><nav aria-label="Schedule dates"><a href="${url}?from=${escapeHtml(prev)}" data-${kind}-prev>← Earlier</a>` +
    `<a href="${url}" data-${kind}-today>From today</a><a href="${url}?from=${escapeHtml(next)}" data-${kind}-next>Later →</a></nav>` +
    `<strong>${day(from)} – ${day(to)}</strong><form method="get" action="${url}">` +
    `<label><span class="sr-only">Start date (IST)</span><input type="date" name="from" required value="${escapeHtml(from)}"></label>` +
    '<button type="submit" class="btn-secondary">Go to date</button></form></div>';
}

// Use only counts already visible to the assigned role and link directly to the matching list.
export function countLinks(name: string, items: [number, string, string][]) {
  return `<nav class="count-links" aria-label="${escapeHtml(name)}">${items.map(([value, label, id]) =>
    `<a href="#${escapeHtml(id)}"><strong>${value}</strong> ${escapeHtml(label)}</a>`).join('')}</nav>`;
}
export const section = (title: string, body: string, options: { id?: string; actions?: string } = {}) =>
  `<section class="section"${/^Audit trail/i.test(title) ? ' data-keep-references' : ''}${options.id ? ` id="${options.id}"` : ''}><div class="section-head"><h2>${escapeHtml(title)}</h2>${options.actions ?? ''}</div>${body}</section>`;
export const chip = (text: string, tone: 'ok' | 'warn' | 'danger' | 'neutral' = 'neutral') => `<span class="chip chip-${tone}">${escapeHtml(text)}</span>`;
export function table(options: { caption: string; head: string[]; rows: string[][]; numeric?: number[]; empty: string; attrs?: string; stackActions?: boolean }) {
  if (!options.rows.length) return `<p class="empty">${escapeHtml(options.empty)}</p>`;
  const num = new Set(options.numeric ?? []);
  // Only opt in to stacking forms when the page supplies a full-width action row.
  const stack = options.head.length >= 4 && options.rows.every(row =>
    row.length === options.head.length && (options.stackActions || !row.some(cell => /<(?:form|input|select|textarea|table)\b/i.test(cell))));
  const toggle = stack ? `<button type="button" hidden class="record-toggle btn-secondary" aria-pressed="false">Table view<span class="sr-only"> for ${escapeHtml(options.caption)}</span></button>` : '';
  const field = (i: number) => stack ? ` data-field="${escapeHtml(options.head[i] || 'Actions')}"` : '';
  return `<div class="table-wrap">${toggle}<table${options.attrs ? ' ' + options.attrs : ''}><caption class="sr-only">${escapeHtml(options.caption)}</caption><thead><tr>${options.head.map((h, i) => `<th scope="col"${num.has(i) ? ' class="num"' : ''}>${escapeHtml(h)}</th>`).join('')}</tr></thead>` +
    `<tbody>${options.rows.map(r => `<tr>${r.map((cell, i) => `<td${num.has(i) ? ' class="num"' : ''}${field(i)}>${stack && cell ? `<div class="field-value">${cell}</div>` : cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
