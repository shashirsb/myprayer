import { administratorLabel } from './module-administrators.ts';
import type { HomeAction } from './home-action.ts';
import { threadModule, todayFirst, todayHead, todayWork } from './role-view.ts';
import type { SetupStep, TodayWork } from './role-view.ts';
import { matchesTask, taskWords } from './workflow.ts';
import { moduleForPath, nextMilestone } from './module-milestones.ts';
import { personCard, roleEmptyCard } from './eticket-path.ts';
import type { Person } from './eticket-path.ts';
import type { Readiness } from './module-milestones.ts';
import { readFile } from 'node:fs/promises';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { guideFor, identityGroup, art, hero, section, shell, stationLabel, table } from './layout.ts';
import type { Card, NavGroup, NavLink, ShellContext } from './layout.ts';
import { permissionConditions, holdsRole } from './roles.ts';
import type { makeAccess } from './access.ts';

type Profile = Awaited<ReturnType<ReturnType<typeof makeAccess>['profile']>>;
type Active = NonNullable<Profile['active']>;

// Approved art served from /staff/art/<name> (public, decorative). Ministry illustrations are reused on temple surfaces where the subject
// fits (docs/design/LAYOUT.md §2.1); they are stored base64 under assets/ministry.
const staffArt = new Set(['temple-login', 'temple-hero', 'drawer-rangoli', 'print-counter', 'module-1', 'module-2', 'module-3', 'module-4', 'module-5', 'module-6', 'accommodation', 'overview-scenes',
  // The approved pencil sketches of the public site (site/assets), reused so that each sub-page can carry its own picture.
  'temple-feature', 'overview-hero', ...[1, 2, 3, 4, 5, 6].flatMap(n => ['ticket-' + n, 'ticketing-' + n, 'stay-' + n]),
  ...['funds', 'accommodation', 'amenities', 'prasada', 'grievances', 'institutions', 'rituals', 'festivals', 'kitchen', 'stores', 'sanitation',
    'assets', 'heritage', 'staffing', 'estate', 'tenders', 'governance', 'oversight', 'housekeeping'].map(id => 'scene-' + id)]);
const ministryArt = new Set(['hero', 'registry', 'inspections', 'governance', 'performance', 'finance', 'audit']);
export async function staffImage(name: string): Promise<{ body: Buffer; type: string } | null> {
  if (name.startsWith('ministry-') && ministryArt.has(name.slice('ministry-'.length))) {
    return { body: Buffer.from(await readFile(new URL('../assets/ministry/' + name.slice('ministry-'.length) + '.jpg.b64', import.meta.url), 'utf8'), 'base64'), type: 'image/jpeg' };
  }
  // The mytemple logo (Karnataka map, temple tower and ribbon) has a clear background, so it is a PNG.
  if (name === 'mytemple-logo-large') return { body: await readFile(new URL('../assets/staff/art/mytemple-logo-large.png', import.meta.url)), type: 'image/png' };
  // The Government of Karnataka seal, cut from the department's own paper (Shashi, 2026-12-21), for the printed receipts.
  if (name === 'karnataka-emblem') return { body: await readFile(new URL('../assets/staff/art/karnataka-emblem.png', import.meta.url)), type: 'image/png' };
  // Fictional person avatars (SVG, black/white/red/yellow only): avatar-<slug> -> assets/staff/art/avatars/avatar-<slug>.svg.
  if (/^avatar-[a-z0-9-]{1,60}$/.test(name)) {
    const file = await readFile(new URL('../assets/staff/art/avatars/' + name + '.svg', import.meta.url)).catch(() => null);
    return file ? { body: file, type: 'image/svg+xml' } : null;
  }
  if (name === 'mytemple-logo') return { body: await readFile(new URL('../assets/staff/art/mytemple-logo.png', import.meta.url)), type: 'image/png' };
  return staffArt.has(name) ? { body: await readFile(new URL('../assets/staff/art/' + name + '.jpg', import.meta.url)), type: 'image/jpeg' } : null;
}
// A module administrator is named as the module calls it ("E-ticket administrator", not "Ticketing administrator").
export const title = (value: string) => value === 'deputy-commissioner' ? 'District Commissioner' : administratorLabel(value) ?? value.replace(/[._-]/g, ' ').replace(/^./, first => first.toUpperCase());

// What this assignment can reach (each flag mirrors the server-side check of its route in http.ts).
export type TempleCaps = { reports?: boolean; sevaList?: boolean; verification?:boolean; catalogue: boolean; addItem: boolean; statewide: boolean; registry: boolean; counter: boolean; reprints: boolean; gate: boolean; tills?: boolean;
  exceptions: boolean; refunds: boolean; finance: boolean; selling?: boolean; assignTickets?: boolean; devices: boolean; audit: boolean; users?: boolean; staff?: boolean; policies?: boolean; upi?: boolean;
  // Fund collection (donations counter, reconciliation, hundi).
  donations?: boolean; reconcile?: boolean; hundi?: boolean; fundsAudit?: boolean; valuables?: boolean; certificates?: boolean; ledger?: boolean; corrections?: boolean; fundHeads?: boolean;
  // Accommodation and food/prasada (module 6).
  accommodation?: boolean; prasada?: boolean; prasadaServe?: boolean; prasadaGive?: boolean; prasadaSetup?: boolean; foodCompliance?: boolean; prasadaTimes?: boolean; hospitalityAudit?: boolean; housekeeping?: boolean; kitchen?: boolean; hospitalityAccounts?: boolean;
  // Procurement and stores (module 7).
  stores?: boolean;
  // Temple asset register and maintenance (module 8).
  assets?: boolean; assetsRegister?: boolean; assetsReport?: boolean; assetsReporter?: boolean; assetsCheck?: boolean; assetsLifecycle?: boolean; assetsPlanned?: boolean; assetsTags?: boolean; assetsBooks?: boolean; assetsBills?: boolean;
  // Calendar and rituals sub-pages (menu only; each page and action is still authorized by src/rituals.ts).
  ritualsFull?: boolean; ritualsPlan?: boolean; ritualsSetup?: boolean; ritualsRefunds?: boolean;
  // Temple property and lease revenue (module 9).
  estate?: boolean; estateBank?: boolean;
  // Devotee support and grievances (module 10).
  grievances?: boolean; grievancesBoard?: boolean; grievancesRecord?: boolean; grievancesSupport?: boolean;
  // Calendar and ritual fulfilment (module 11).
  rituals?: boolean; sanitation?: boolean; sanitationBoard?: boolean; sanitationSchedule?: boolean; sanitationReport?: boolean; sanitationSetup?: boolean; sanitationDecisions?: boolean; sanitationContracts?: boolean; sanitationStock?: boolean;
  // Staff & Governance (module 17) and Festival control (module 13).
  governance?: boolean; staffing?: boolean; festivals?: boolean; festivalsFull?: boolean; festivalsPlan?: boolean;
  // Government oversight (module 18).
  oversight?: boolean;
  // Pilgrim amenities (module 14).
  amenities?: boolean; amenitiesBoard?: boolean; amenitiesPrices?: boolean; amenitiesClaims?: boolean; amenitiesCounter?: boolean; amenitiesChair?: boolean;
  // Jewellery & Heritage (module 15).
  heritage?: boolean; heritageRegister?: boolean; heritageBoard?: boolean; heritageIntake?: boolean; tenders?: boolean; tendersBoard?: boolean; tendersContractor?: boolean; institutions?: boolean; institutionsBoard?: boolean;
  // Pre-GCP batch 6: devotee services (public booking, entitlements, closures, waitlists, templates, giving, stays, amenity pre-booking).
  devotee?: boolean;
  // Modules not open at the temple (registry module keys, 'funds', 'ticketing'; 'ticketing-setup' while e-ticketing is not even in setup).
  closed?: string[];
  // The Modules page (/temple/modules): the EO, the appointed administrator and every module administrator (Shashi 2026-12-18).
  modules?: boolean };

export function groupsOf(active: Active) {
  const groups = new Map<string, string[]>();
  for (const permission of active.permissions) {
    const area = permission.split('.')[0];
    groups.set(area, [...(groups.get(area) ?? []), permission]);
  }
  return groups;
}

// `hideClosed`: the sidebar (templeShell) leaves closed modules out; work lists (role view, workload, task search) keep one "Not open" line
// that leads to what the module still needs.
export function templeNav(caps: TempleCaps, hideClosed = false): NavGroup[] {
  const nav: NavGroup[] = [{ id: 'overview', label: 'Overview', icon: 'overview', href: '/temple', exact: true }];
  // One place for every module's status (Shashi 2026-12-18): open or not, who asks, who decides next. Closed modules are listed only there.
  // The temple's own particulars sit beside it: current record, documents, change requests and previous versions (src/temple-profile-view.ts).
  if (caps.modules) nav.push({ id: 'activation', label: 'Modules', icon: 'modules', match: ['/temple/modules', '/temple/profile'],
    links: [{ label: 'Module status', href: '/temple/modules' }, { label: 'Temple details', href: '/temple/profile' }] });
  // One E-ticketing menu (Shashi 2026-12-18: "counter is twice in the menu ... combine both"): setup, counters and daily work in one group,
  // under three small headings. A cashier without setup pages keeps the same group with only their own pages.
  const setup: NavLink[] = [
    ...(caps.catalogue ? [{ label: 'Tickets and prices', href: '/temple/catalogue', match: ['/temple/catalogue/items', '/temple/slots'] }] : []),
    ...(caps.addItem ? [{ label: 'Add a darshan or seva', href: '/temple/catalogue/new' }] : []),
    ...(caps.statewide ? [{ label: 'Statewide offerings', href: '/temple/catalogue/statewide' }] : []),
    ...(caps.registry ? [{ label: 'Open or close e-tickets', href: '/temple/settings' }] : []),
    ...(caps.policies ? [{ label: 'Ticket rules', href: '/temple/policies' }] : []),
  ];
  const counters: NavLink[] = [
    // CR-1 (mockup approved 2026-12-19): one Counters line. Its page opens each counter's worker, tickets, printer, pause and remove; printers and
    // gate phones are tabs on it (/temple/devices), and What each counter sells stays reachable from the counter panel and its old address.
    ...(caps.devices ? [{ label: 'Counters', href: '/temple/counters', match: ['/temple/devices', '/temple/counter/tickets'] }]
      : caps.assignTickets ? [{ label: 'What each counter sells', href: '/temple/counter/tickets' }] : []),
    ...(caps.tills ? [{ label: 'Cash handover', href: '/temple/counter/tills' }] : []),
  ];
  // Selling pages stay listed while e-tickets are not open yet; each shows what is still needed (module milestones).
  const daily: NavLink[] = [
    ...(caps.counter ? [{ label: caps.selling ? 'Sell tickets' : 'Find a sale', href: '/temple/counter', match: [] }] : []),
    ...(caps.reprints ? [{ label: 'Reprints', href: '/temple/reprints' }] : []),
    ...(caps.sevaList ? [{ label: 'Seva list', href: '/temple/seva-list' }] : []),
  ];
  const sections = ([['Set up', setup], ['Counters', counters], ['Every day', daily]] as const).filter(([, l]) => l.length);
  const ticketLinks = sections.flatMap(([title, l]) => l.map((link, i) => i === 0 && sections.length > 1 ? { ...link, section: title } : link));
  if (ticketLinks.length) nav.push({ id: caps.catalogue ? 'eticketing' : 'counter', label: caps.catalogue ? 'E-tickets' : 'Counter', icon: caps.catalogue ? 'ticketing' : 'counter',
    match: ['/temple/catalogue', '/temple/slots', '/temple/settings', '/temple/counter', '/temple/counters', '/temple/devices', '/temple/reprints', '/temple/policies'], links: ticketLinks });
  if (caps.gate || caps.exceptions) nav.push({ id: 'gate', label: 'Gate', icon: 'gate', links: [
    ...(caps.gate ? [{ label: 'Gate scanner', href: '/temple/gate', match: ['/temple/gate?'] }] : []),
    ...(caps.exceptions ? [{ label: 'Gate exceptions', href: '/temple/gate/exceptions' }] : []),
  ] });
  if (caps.refunds || caps.finance) nav.push({ id: 'refunds', label: 'Refunds and settlement', icon: 'refunds', links: [
    ...(caps.refunds ? [{ label: 'Refunds', href: '/temple/refunds' }] : []),
    ...(caps.finance ? [{ label: 'Settlement', href: '/temple/finance' }] : []),
  ] });
  if (caps.donations || caps.reconcile || caps.hundi || caps.valuables || caps.fundHeads) nav.push({ id: 'funds', label: 'Donations and hundi', icon: 'finance', match: ['/temple/donations', '/temple/hundi'], links: [
    ...(caps.donations ? [{ label: 'Donations', href: '/temple/donations', match: ['/temple/donations/new', '/temple/donations/receipts'] }] : []),
    ...(caps.reconcile ? [{ label: 'Bank deposits', href: '/temple/donations/reconcile', match: ['/temple/donations/remittances'] }] : []),
    ...(caps.corrections ? [{ label: 'Corrections', href: '/temple/donations/corrections' }] : []),
    ...(caps.certificates ? [{ label: 'Donor certificates', href: '/temple/donations/certificates' }] : []),
    ...(caps.ledger ? [{ label: 'Journal', href: '/temple/donations/ledger' }] : []),
    ...(caps.fundHeads ? [{ label: 'Funds', href: '/temple/donations/funds' }] : []),
    ...(caps.hundi ? [{ label: 'Hundi counting', href: '/temple/hundi', match: ['/temple/hundi/boxes', '/temple/hundi/openings'] }] : []),
    ...(caps.valuables ? [{ label: 'Valuables', href: '/temple/hundi/valuables' }] : []),
  ] });
  if (caps.accommodation || caps.housekeeping) nav.push({ id: 'accommodation', label: 'Accommodation', icon: 'bed', match: ['/temple/accommodation'], links: [
    ...(caps.accommodation ? [{ label: 'Front desk', href: '/temple/accommodation', match: ['/temple/accommodation/bookings', '/temple/accommodation/lookup'] },
      { label: 'Setup and rates', href: '/temple/accommodation/setup' }] : []),
    ...(caps.housekeeping ? [{ label: 'Housekeeping', href: '/temple/accommodation/housekeeping' }] : []),
  ] });
  if (caps.prasada || caps.kitchen) nav.push({ id: 'prasada', label: 'Prasada and meals', icon: 'meal', match: ['/temple/prasada', '/temple/kitchen'], links: [
    ...(caps.prasadaServe ? [{ label: 'Serve prasada', href: '/temple/prasada/serve' }] : []),
    ...(caps.prasadaServe ? [{ label: 'Count meals', href: '/temple/prasada/count' }] : []),
    ...(caps.prasadaGive ? [{ label: 'Give coupons', href: '/temple/prasada/give' }] : []),
    ...(caps.prasada ? [{ label: caps.prasadaSetup ? 'Today' : 'Coupons today', href: '/temple/prasada', match: ['/temple/prasada/coupons', '/temple/prasada/issue'] }] : []),
    ...(caps.prasadaSetup ? [{ label: 'Items and prices', href: '/temple/prasada/setup' }] : []),
    ...(caps.prasadaTimes ? [{ label: 'Serving times', href: '/temple/prasada/times' }] : []),
    ...(caps.kitchen ? [{ label: 'Kitchen', href: '/temple/kitchen' }] : []),
  ] });
  if (caps.stores) nav.push({ id: 'stores', label: 'Procurement and stores', icon: 'box', href: '/temple/stores', match: ['/temple/stores'] });
  // Accountants and finance staff without the register still reach depreciation and contractor bills (laptop audit 20 Dec).
  if (caps.assets || caps.assetsLifecycle || caps.assetsBills || caps.assetsReporter) nav.push({ id: 'assets', label: 'Assets and maintenance', icon: 'wrench', match: ['/temple/assets'], links: [
    ...(caps.assets ? [{ label: caps.assetsRegister ? 'Assets today' : 'My repairs', href: '/temple/assets', match: caps.assetsRegister ? [] : ['/temple/assets/work-orders'] }] : []),
    ...(caps.assetsRegister ? [{ label: 'Asset register', href: '/temple/assets/register', match: ['/temple/assets/items', '/temple/assets/new'] },
      { label: 'Repairs', href: '/temple/assets/repairs', match: ['/temple/assets/work-orders'] }] : []),
    ...(caps.assetsReport && caps.assetsRegister ? [{ label: 'Report a fault', href: '/temple/assets/report' }] : []),
    ...(caps.assetsReporter && !caps.assetsRegister ? [{ label: 'Report a fault', href: '/temple/assets/report' }, { label: 'Assets I look after', href: '/temple/assets/mine' }] : []),
    ...(caps.assetsCheck && caps.assetsRegister ? [{ label: 'Check assets', href: '/temple/assets/check' }] : []),
    ...(caps.assetsLifecycle && (caps.assetsRegister || !caps.assetsBooks) ? [{ label: 'Values and approvals', href: '/temple/assets/lifecycle', match: ['/temple/assets/lifecycle/assets', '/temple/assets/lifecycle/valuations', '/temple/assets/lifecycle/disposals', '/temple/assets/lifecycle/transfers'] }] : []),
    ...(caps.assetsLifecycle && caps.assetsPlanned ? [{ label: 'Planned work and spares', href: '/temple/assets/lifecycle/planned', match: ['/temple/assets/lifecycle/spares'] }] : []),
    ...(caps.assetsLifecycle && caps.assetsTags ? [{ label: 'QR tags', href: '/temple/assets/lifecycle/tags' }] : []),
    ...(caps.assetsLifecycle && caps.assetsBooks ? [{ label: caps.assetsRegister ? 'Yearly depreciation' : 'Depreciation', href: '/temple/assets/lifecycle/depreciation' }] : []),
    ...(caps.assetsBills ? [{ label: caps.assetsRegister || caps.assetsLifecycle ? 'Contractor bills' : 'My bills', href: '/temple/assets/bills' }] : []),
  ] });
  if (caps.rituals) nav.push({ id: 'rituals', label: 'Calendar & Rituals', icon: 'calendar', match: ['/temple/rituals', '/temple/ritual-operations', '/temple/ritual-day', '/temple/deity-visits'], links: [
    { label: caps.ritualsFull ? 'Ritual calendar today' : 'My rituals', href: '/temple/rituals', match: [] },
    { label: caps.ritualsFull ? 'Ritual day' : 'My rituals today', href: '/temple/ritual-day' },
    { label: 'Calendar', href: '/temple/rituals/calendar', match: ['/temple/rituals/occurrences', '/temple/rituals/series'] },
    ...(caps.ritualsPlan ? [{ label: 'Plan a ritual', href: '/temple/rituals/new' }] : []),
    ...(caps.ritualsFull ? [{ label: 'Closed days', href: '/temple/rituals/blackouts' }, { label: 'Festival dates', href: '/temple/rituals/sources' }] : []),
    ...(caps.ritualsFull || caps.ritualsSetup ? [{ label: 'Priests', href: '/temple/rituals/qualifications' }] : []),
    ...(caps.ritualsRefunds ? [{ label: 'Refunds after cancelling', href: '/temple/rituals/reconciliation' }] : []),
    { label: 'Notifications', href: '/temple/rituals/notifications' },
    { label: caps.ritualsFull ? 'Ritual operations' : 'My remuneration', href: '/temple/ritual-operations' },
    { label: 'Deity Home Booking', href: '/temple/deity-visits', match: ['/temple/deity-visits'] },
  ] });
  if (caps.governance) nav.push({ id: 'governance', label: 'Governance', icon: 'gavel', match: ['/temple/governance'], links: [
    { label: 'Governance', href: '/temple/governance', match: ['/temple/governance/cases', '/temple/governance/findings', '/temple/governance/directions'] },
    { label: 'Committee and meetings', href: '/temple/governance/committee', match: ['/temple/governance/meetings', '/temple/governance/resolutions'] },
    { label: 'Court orders and directions', href: '/temple/governance/orders' },
    { label: 'Cases and objections', href: '/temple/governance/objections' },
  ] });
  if (caps.verification) nav.push({id:'verification',label:'Verification queue',icon:'people',href:'/temple/verification'});
  if (caps.users) nav.push({ id: 'users', label: 'Users & Roles', icon: 'people', match: ['/temple/users', '/temple/people-reports', '/temple/transfers'], links: [
    { label: 'Users & Roles', href: '/temple/users' },
    { label: 'Transfers between temples', href: '/temple/transfers' },
    { label: 'People reports', href: '/temple/people-reports' },
  ] });
  if (caps.staffing) nav.push({ id: 'staffing', label: 'Staff and budgets', icon: 'people', match: ['/temple/staffing'], links: [
    { label: 'Staff and budgets', href: '/temple/staffing', match: ['/temple/staffing/delegations', '/temple/staffing/budgets', '/temple/staffing/payroll', '/temple/staffing/shifts', '/temple/staffing/workers', '/temple/staffing/org', '/temple/staffing/labour'] },
    { label: 'Contract workers', href: '/temple/staffing/contract' },
    { label: 'Temple staff', href: '/temple/staffing/team' },
    { label: 'Pay and attendance', href: '/temple/staffing/pay' },
    { label: 'History', href: '/temple/staffing/history' },
  ] });
  // One menu, every job's pages: Today (or My work for the people who teach, take money or take applications), then one page per service.
  if (caps.institutions) nav.push({ id: 'institutions', label: 'Temple institutions', icon: 'building', match: ['/temple/institutions', '/temple/notices/institutions'], links: [
    { label: caps.institutionsBoard ? 'Today' : 'My work', href: '/temple/institutions', match: [] },
    { label: 'Hall bookings', href: '/temple/institutions/mantapa', match: ['/temple/institutions/hall', '/temple/institutions/programme', '/temple/institutions/new-hall', '/temple/institutions/new-programme'] },
    { label: 'Books and media', href: '/temple/institutions/publications', match: ['/temple/institutions/publication', '/temple/institutions/new-publication'] },
    { label: 'Classes', href: '/temple/institutions/education', match: ['/temple/institutions/course', '/temple/institutions/new-course'] },
    { label: 'Goshala', href: '/temple/institutions/goshala', match: ['/temple/institutions/animal', '/temple/institutions/new-animal', '/temple/institutions/feed', '/temple/institutions/sponsor'] },
    { label: 'Scholarships', href: '/temple/institutions/scholarships', match: ['/temple/institutions/scheme', '/temple/institutions/application', '/temple/institutions/new-scheme'] },
    { label: 'Partner institutions', href: '/temple/institutions/affiliates', match: ['/temple/institutions/affiliate', '/temple/institutions/new-affiliate'] },
    { label: 'Public notices', href: '/temple/institutions/cards', match: ['/temple/institutions/card', '/temple/institutions/new-card'] },
    { label: 'Messages sent', href: '/temple/notices/institutions' },
  ] });
  // One menu, every job's pages: Today (the flags that wait for the person), every red flag, then the notifications.
  if (caps.oversight) nav.push({ id: 'oversight', label: 'Government oversight', icon: 'flag', match: ['/temple/oversight'], links: [
    { label: 'Today', href: '/temple/oversight', match: [] }, { label: 'Red flags', href: '/temple/oversight/flags' }, { label: 'Notifications', href: '/temple/oversight/inbox' },
  ] });
  // One menu, every job's pages: Today (or My contract, or My tender), then the short pages of the module.
  if (caps.tenders) nav.push({ id: 'tenders', label: 'Tenders and works', icon: 'clipboard', match: ['/temple/tenders', '/temple/tender-market'], links: [
    { label: caps.tendersBoard ? 'Today' : caps.tendersContractor ? 'My contract' : 'My tender', href: '/temple/tenders', match: [] },
    ...(caps.tendersBoard ? [{ label: 'Vendors', href: '/temple/tenders/vendors' }] : []),
    { label: 'Market and controls', href: '/temple/tender-market' },
  ] });
  // One menu, every job's pages: Today (or My work, or the ornaments given to a priest), then the short pages of the module.
  if (caps.heritage) nav.push(!caps.heritageRegister ? { id: 'heritage', label: 'Jewellery and heritage', icon: 'gem', href: '/temple/heritage', match: ['/temple/heritage'] }
    : { id: 'heritage', label: 'Jewellery and heritage', icon: 'gem', match: ['/temple/heritage'], links: [
      { label: caps.heritageBoard ? 'Today' : 'My work', href: '/temple/heritage', match: [] },
      ...(caps.heritageIntake ? [{ label: 'Record a new ornament', href: '/temple/heritage/new' }] : []),
      { label: 'Ornaments', href: '/temple/heritage/register' }, { label: 'Valuation', href: '/temple/heritage/valuation' }, { label: 'Rituals', href: '/temple/heritage/rituals' },
      { label: 'Inspections', href: '/temple/heritage/inspections', match: ['/temple/heritage/inspections/new'] }, { label: 'Insurance', href: '/temple/heritage/insurance', match: ['/temple/heritage/coverages'] },
      { label: 'Problems', href: '/temple/heritage/incidents' }, { label: 'History and records', href: '/temple/heritage/history', match: ['/temple/heritage-records'] },
    ] });
  if (caps.festivals) nav.push({ id: 'festivals', label: 'Festival control', icon: 'lamp', match: ['/temple/festivals', '/temple/festival-extensions'], links: [
    { label: caps.festivalsFull ? 'Festival control today' : 'My festival shifts', href: '/temple/festivals', match: [] },
    ...(caps.festivalsPlan ? [{ label: 'New festival plan', href: '/temple/festivals/new' }] : []),
    { label: 'Notifications', href: '/temple/festivals/notifications' },
  ] });
  // One menu, every job's pages: Today (or My counter, or People in my chair), then the short pages of the module.
  if (caps.amenities) nav.push({ id: 'amenities', label: 'Pilgrim amenities', icon: 'water', match: ['/temple/amenities'], links: [
    { label: caps.amenitiesBoard ? 'Today' : caps.amenitiesCounter ? 'My counter' : 'People in my chair', href: '/temple/amenities', match: [] },
    ...(caps.amenitiesBoard ? [{ label: 'Counters', href: '/temple/amenities/counters', match: ['/temple/amenities/new'] }] : []),
    ...(caps.amenitiesBoard && caps.amenitiesPrices ? [{ label: 'Prices', href: '/temple/amenities/prices' }] : []),
    ...(caps.amenitiesBoard && caps.amenitiesClaims ? [{ label: 'Claims and counts', href: '/temple/amenities/claims' }] : []),
    ...(caps.amenitiesBoard ? [{ label: 'Vehicle services', href: '/temple/amenities/services' }, { label: 'Routes and shuttles', href: '/temple/amenities/routes' }] : []),
    ...(caps.amenitiesChair && (caps.amenitiesBoard || caps.amenitiesCounter) ? [{ label: 'People in my chair', href: '/temple/amenities/work' }] : []),
  ] });
  if (caps.sanitation) nav.push({ id: 'sanitation', label: 'Cleanliness and sanitation', icon: 'clean', match: ['/temple/sanitation'], links: [
    { label: caps.sanitationBoard ? 'Today' : caps.sanitationContracts || caps.sanitationDecisions ? 'Payments and approvals' : caps.sanitationStock ? 'Supplies' : 'My cleaning work', href: '/temple/sanitation', match: [] },
    ...(caps.sanitationDecisions && caps.sanitationBoard ? [{ label: 'Decisions', href: '/temple/sanitation/decisions' }] : []),
    ...(caps.sanitationBoard ? [{ label: 'Rounds', href: '/temple/sanitation/rounds' }, { label: 'Fixes', href: '/temple/sanitation/actions' }, { label: 'Areas', href: '/temple/sanitation/areas', match: ['/temple/sanitation/areas/new'] }, { label: 'Checklists', href: '/temple/sanitation/checklists' }] : []),
    ...(caps.sanitationSchedule ? [{ label: 'Schedule rounds', href: '/temple/sanitation/schedule' }] : []),
    ...(caps.sanitationContracts && caps.sanitationBoard ? [{ label: 'Contractors and payments', href: '/temple/sanitation/contracts', match: ['/temple/sanitation/invoices'] }] : []),
    ...(caps.sanitationStock && (caps.sanitationBoard || caps.sanitationContracts) ? [{ label: 'Supplies', href: '/temple/sanitation/stock' }] : []),
    ...(caps.sanitationBoard ? [{ label: 'Messages', href: '/temple/sanitation/notifications' }] : []),
    ...(caps.sanitationReport ? [{ label: 'Report', href: '/temple/sanitation/report' }] : []),
  ] });
  if (caps.estate) nav.push({ id: 'estate', label: 'Property and leases', icon: 'land', match: ['/temple/estate'], links: [
    { label: 'Property today', href: '/temple/estate', match: [] },
    { label: 'Properties', href: '/temple/estate/properties', match: ['/temple/estate/new'] },
    { label: 'Leases', href: '/temple/estate/leases' },
    { label: 'Rent and payments', href: '/temple/estate/rent', match: ['/temple/estate/demands', '/temple/estate/receipts'] },
    ...(caps.estateBank ? [{ label: 'Bank and exports', href: '/temple/estate/bank' }] : []),
  ] });
  // One menu, every job's pages: Today (or My work for an officer), then the short pages of the module.
  if (caps.grievances) nav.push({ id: 'grievances', label: 'Devotee grievances', icon: 'chat', match: ['/temple/grievances'], links: [
    { label: caps.grievancesBoard ? 'Today' : 'My work', href: '/temple/grievances', match: [] },
    { label: 'Complaints', href: '/temple/grievances/cases' },
    ...(caps.grievancesRecord ? [{ label: 'Record a complaint', href: '/temple/grievances/new' }] : []),
    ...(caps.grievancesBoard ? [{ label: 'Decisions', href: '/temple/grievances/decisions' }] : []),
    ...(caps.grievancesSupport ? [{ label: 'Lost items and missing people', href: '/temple/grievances/support' }, { label: 'Missing people', href: '/temple/grievances/missing' },
      { label: 'Found and lost items', href: '/temple/grievances/found' }, { label: 'Helpline calls', href: '/temple/grievances/helpline' }, { label: 'Complaint lists', href: '/temple/grievances/lists' }] : []),
  ] });
  if (caps.devotee) nav.push({ id: 'devotee', label: 'Devotee services', icon: 'hands', href: '/temple/devotee', match: ['/temple/devotee'] });
  // One menu: Reports today, then the four short report pages (each runs the same reports as before).
  if (caps.reports) nav.push({ id: 'reports', label: 'Reports and analytics', icon: 'chart', match: ['/temple/reports'], links: [
    { label: 'Reports today', href: '/temple/reports', match: [] },
    { label: 'Collection register', href: '/temple/reports/register' },
    { label: 'Seva and darshan', href: '/temple/reports/tickets' },
    { label: 'Every transaction', href: '/temple/reports/transactions' },
    { label: 'Money out', href: '/temple/reports/payments' },
  ] });
  if (caps.hospitalityAccounts) nav.push({ id: 'hospitality-accounts', label: 'Hospitality accounts', icon: 'finance', href: '/temple/hospitality-accounts' });
  // Counters (MA-1) and ticket rules sit in the E-ticketing group above.
  if (caps.upi) nav.push({ id: 'upi-setup', label: 'UPI payments', icon: 'finance', href: '/temple/upi-setup' });
  if (caps.audit) nav.push({ id: 'audit', label: 'Audit', icon: 'audit', match: ['/audit'], links: [
    { label: 'Audit evidence', href: '/audit', match: ['/audit?'] }, { label: 'Lineage', href: '/audit/lineage' },
    ...(caps.fundsAudit ? [{ label: 'Funds lineage', href: '/audit/funds' }] : []),
    ...(caps.hospitalityAudit ? [{ label: 'Accommodation and prasada lineage', href: '/audit/hospitality' }] : []),
  ] });
  return caps.closed?.length ? closeModules(nav, new Set(caps.closed), hideClosed) : nav;
}

// A module that is not open is not in the sidebar at all (Shashi, 2026-12-18; replaces the 2026-12-15 "Not open" line there). The Modules
// page lists every module with its status. Work lists still show one "Not open" line that leads to the module's milestone page.
// Counter and Gate are e-ticketing's daily pages: closed until e-ticketing is open; the E-ticketing group keeps its setup pages while setup
// is in progress. Hospitality accounts belong to accommodation and prasada; housekeeping to accommodation; the kitchen to prasada; stores to
// prasada or procurement (kitchen and other goods, GK-1); assets to maintenance (these four only leave the sidebar).
const closedHome: Record<string, string> = { eticketing: '/temple/catalogue', counter: '/temple/counter', gate: '/temple/gate', funds: '/temple/donations', accommodation: '/temple/accommodation', prasada: '/temple/prasada',
  rituals: '/temple/rituals', governance: '/temple/governance', staffing: '/temple/staffing', institutions: '/temple/institutions', oversight: '/temple/oversight',
  tenders: '/temple/tenders', heritage: '/temple/heritage', festivals: '/temple/festivals', amenities: '/temple/amenities', sanitation: '/temple/sanitation',
  estate: '/temple/estate', grievances: '/temple/grievances' };
const sidebarOnly: Record<string, string[]> = { housekeeping: ['accommodation'], kitchen: ['prasada'], stores: ['prasada', 'procurement'], assets: ['maintenance'] };
export function closeModules(nav: NavGroup[], closed: Set<string>, hide = false): NavGroup[] {
  const isClosed = (id: string) => {
    if (id === 'eticketing') return closed.has('ticketing-setup');
    if (id === 'counter' || id === 'gate') return closed.has('ticketing');
    const modules = cardModules[id] ?? (hide ? sidebarOnly[id] : undefined);
    return !!modules?.length && modules.every(m => closed.has(m));
  };
  return nav.flatMap(g => {
    if (g.id === 'hospitality-accounts' && closed.has('accommodation') && closed.has('prasada')) return [];
    if (hide) return isClosed(g.id) ? [] : [g];
    if (!closedHome[g.id] || !isClosed(g.id)) return [g];
    // The line opens the person's own first page of the module (its milestone page while it is closed), so it never leads to a page they
    // cannot open (a hundi counter's Donations line opens Hundi counting).
    // The one e-ticketing group starts with its setup pages: while closed it opens the module's own home (catalogue or counter).
    const href = g.id === 'eticketing' || g.id === 'counter' ? closedHome[g.id] : g.href ?? g.links?.[0]?.href ?? closedHome[g.id];
    return [{ id: g.id, label: g.label, icon: g.icon, href, match: g.match ?? [href], closed: true }];
  });
}
// Frontline roles whose home is a single "My work" desk (assets/staff/journeys.js roleDesks). Classic view stays available.
export const roleDeskRoles = new Set(['gate-verifier', 'print-operator', 'housekeeper', 'cleaning-attendant', 'sanitation-supervisor', 'accommodation-worker', 'kitchen-lead', 'meal-worker', 'donation-counter-worker', 'hundi-counter',
  'ritual-lead', 'ritual-worker', 'helpdesk-operator', 'grievance-officer', 'crowd-worker', 'volunteer', 'maintenance-supervisor', 'maintenance-worker', 'works-contractor', 'accommodation-supervisor', 'asset-custodian',
  'accountant', 'finance-approver', 'procurement-officer', 'evaluation-panel-member', 'procurement-sanctioner', 'works-certifier', 'asset-valuer', 'access-administrator', 'grant-approver', 'photo-enrollment-operator', 'device-support', 'module-supervisor', 'vendor-roster-sponsor', 'temple-sponsor',
  'executive-officer', 'appointed-administrator', 'committee-member', 'committee-chair', 'trustee', 'auditor']);
export const templeContext = (active: Active, displayName: string): ShellContext => ({ workspace: 'temple', workspaceLabel: 'Temple workspace', supervisor: active.role === 'ticketing-supervisor', roleDesk: roleDeskRoles.has(active.role), assignment: { station: active.station, shift: active.shift, caseId: active.caseId, workOrderId: active.workOrderId, jurisdiction: active.jurisdiction }, issueTickets: active.permissions.includes('ticket.issue'), place: displayName, role: title(active.role), person: active.person, avatar: (active as { avatar?: string }).avatar, jobs: active.roles?.length });
// Pages of a module that live outside its menu address; their guide is the module's.
const modulePages: Record<string, string> = { 'bank-reconciliation': 'finance', 'festival-extensions': 'festivals', 'governance-automation': 'governance',
  'heritage-records': 'heritage', procurement: 'stores', 'sanitation-locations': 'sanitation', 'tender-market': 'tenders', 'identity-lifecycle': 'access' };
export function templeGuide(caps: TempleCaps, current: string, staff = !!caps.staff) {
  const [, , page] = current.split('?')[0].split('/');
  const path = Object.hasOwn(modulePages, page ?? '') ? '/temple/' + modulePages[page] : current;
  // A page can also be open to someone whose menu does not list its module: then the whole menu names it.
  return guideFor([...templeNav({ ...caps, closed: undefined }), identityGroup('temple', staff)], path) ?? guideFor(templeNav(everything), path);
}
const everything = new Proxy({}, { get: (_, name) => name === 'closed' ? undefined : true }) as TempleCaps;
export function templeShell(active: Active, caps: TempleCaps, displayName: string, current: string, pageTitle: string, main: string, options: { mainClass?: string; registryCode?: string; drawer?: string; scripts?: string[]; workScope?: string; } = {}) {
  const seen = { ...caps, selling: active.permissions.includes('ticket.issue') };
  // The guide is named from the full menu, so a module that is not open yet still offers How it works on its pages.
  return shell({ title: pageTitle, context: templeContext(active, displayName), nav: templeNav(seen, true), guide: templeGuide(seen, current), current, main, staff: !!caps.staff, ...options });
}

function scopeLine(active: Active) {
  return [['Jurisdiction', active.jurisdiction], ['Station', active.station], ['Shift', active.shift], ['Case', active.caseId], ['Work order', active.workOrderId]]
    .filter(([, v]) => v).map(([k, v]) => `<span${scopeHelp[k!] ? ` title="${scopeHelp[k!]}" data-term-help` : ''}>${k}: <strong>${escapeHtml(v!)}</strong>${scopeHelp[k!] ? ` <small class="scope-note">(${scopeHelp[k!].replace(/\.$/, '').toLowerCase()})</small>` : ''}</span>`).join(' · ');
}
// Official words stay; each one says what it means where it is first met.
const scopeHelp: Record<string, string> = { Jurisdiction: 'The district whose officers oversee this temple.', Station: 'The counter or gate you work at today.', Shift: 'The part of the day you are on duty.' };

// Overview: hero, next steps for this role (links, no permission counts), and illustrated cards for the built modules it can reach.
const overviewGroups = [
  { title: 'Welcome and serve devotees', ids: ['eticketing', 'funds', 'accommodation', 'amenities', 'prasada', 'grievances', 'institutions', 'counter', 'gate'] },
  { title: 'Run the temple', ids: ['rituals', 'festivals', 'kitchen', 'stores', 'sanitation', 'assets', 'heritage', 'housekeeping', 'devices'] },
  { title: 'Manage people, property and oversight', ids: ['users', 'staffing', 'estate', 'tenders', 'governance', 'oversight', 'refunds', 'hospitality-accounts', 'audit'] },
];

// Module readiness on each overview card (src/module-milestones.ts): open with a tick, or not open yet (the institutions card counts its six).
export type CardStatus = { open: number; total: number };
export const cardModules: Record<string, string[]> = {
  eticketing: ['ticketing'], counter: ['ticketing'], gate: ['ticketing'], funds: ['funds'], accommodation: ['accommodation'], housekeeping: ['accommodation'],
  prasada: ['prasada'], kitchen: ['prasada'], amenities: ['amenities'], grievances: ['grievances'], rituals: ['rituals'], festivals: ['festivals'],
  sanitation: ['sanitation'], heritage: ['heritage'], staffing: ['governance'], governance: ['governance'], estate: ['estate'], tenders: ['tenders'], oversight: ['oversight'],
  institutions: ['mantapa', 'publications', 'education', 'goshala', 'scholarships', 'affiliates'],
};
function cardStatus(s?: CardStatus) {
  if (!s || !s.total) return '';
  if (s.open === s.total) return `<span class="card-state" data-card-state="open"><span class="module-tick" aria-hidden="true">✓</span>Open</span>`;
  return `<span class="card-state" data-card-state="not_open">${s.total > 1 ? `${s.open} of ${s.total} open` : 'Not open yet'}</span>`;
}
function overviewCard(card: Card, status?: CardStatus) {
  const image = card.art ?? ({ accommodation: 'accommodation', devices: 'ticket-2', 'hospitality-accounts': 'stay-4' } as Record<string, string>)[card.id!];
  const artwork = image
    ? `<img class="card-art" data-art="${image}" src="/staff/art/${image}" alt="">`
    : '<span class="overview-scene" aria-hidden="true"></span>';
  return `<a class="overview-module" href="${escapeHtml(card.href)}" data-card="${card.id}">${artwork}${cardStatus(status)}<strong>${escapeHtml(card.title)}</strong><span class="module-description">${escapeHtml(card.description)}</span></a>`;
}

export function templeOverview(active: Active, caps: TempleCaps, displayName: string, search = '', status: Record<string, CardStatus> = {}, readiness = new Map<string, Readiness>(), focus?: HomeAction, person?: string, work?: TodayWork, fromTasks = false) {
  const cards: Card[] = [];
  const steps: [string, string, string][] = [];
  if (caps.staff && active.permissions.includes('photo.enroll'))
    steps.push(['/temple/staff','Record photo enrollment','Match the staff sign-in name to the reference issued after photo capture.']);
  if (caps.verification && holdsRole(active, 'workflow-verifier'))
    steps.push(['/temple/verification','Verify requests','Check the evidence before the Executive Officer makes a decision.']);
  if (caps.staff && (holdsRole(active, 'temple-sponsor') || holdsRole(active, 'access-administrator') && active.permissions.includes('roster.confirm')))
    steps.push(['/temple/staff#roster-requests','Confirm contract workers','Check the contractor\'s worker, role and location before sending the request to the Executive Officer.']);
  if (caps.staff && holdsRole(active, 'access-administrator'))
    steps.push(['/temple/staff','Manage staff access','Add the person first, then propose a role and location.']);
  if (caps.catalogue) {
    cards.push({ id: 'eticketing', href: '/temple/catalogue', title: 'E-ticketing', description: 'Darshan and seva catalogue, tariffs, slots and module setup.', art: art.eticketing, icon: 'ticketing' });
    steps.push(readiness.get('ticketing')?.open
      ? ['/temple/catalogue', 'Review offerings and slots', 'Check the current price and available times for each darshan or seva.']
      : ['/temple/catalogue', 'Continue e-ticketing setup', 'See which step is next: module approval, tariffs, Ministry review or slots.']);
  }
  const issue = active.permissions.includes('ticket.issue');
  if (caps.counter || caps.reprints || caps.tills || caps.assignTickets) {
    cards.push({ id: 'counter', href: caps.assignTickets ? '/temple/counter/tickets' : caps.counter ? '/temple/counter' : caps.reprints ? '/temple/reprints' : '/temple/counter/tills', title: issue ? 'Sell tickets' : 'Counter', description: 'Find sales, check payments and print tickets.', art: art.counter, icon: 'counter' });
    if (caps.reprints) steps.push(['/temple/reprints', 'Review reprint requests', 'Approve or reject duplicates requested at the counters.']);
    if (caps.counter) steps.push(issue ? ['/temple/counter', 'Sell tickets', 'Choose a ticket or resume a pending sale.'] :
      ['/temple/counter', 'Find a booking', 'Enter a sale reference to see payment and ticket status.']);
    if (caps.assignTickets) steps.push(['/temple/counter/tickets', 'Assign tickets', 'Choose which darshan and seva tickets each counter can sell.']);
    if (caps.tills) steps.push(['/temple/counter/tills', 'Cash handover', 'Confirm the cash each worker hands over at day end.']);
  }
  if (caps.gate || caps.exceptions) {
    cards.push({ id: 'gate', href: caps.gate ? '/temple/gate' : '/temple/gate/exceptions', title: 'Gate and admission', description: 'Scan tickets, confirm offline scans and decide exceptions.', art: art.gate, icon: 'gate' });
    if (caps.gate) steps.push(['/temple/gate', 'Open the gate scanner', 'Admit one person per ticket, inside its booked slot.']);
    if (caps.exceptions) steps.push(['/temple/gate/exceptions', 'Check gate exceptions', 'Requests outside the booked slot and quarantined batches.']);
  }
  if (caps.refunds || caps.finance) {
    cards.push({ id: 'refunds', href: caps.refunds ? '/temple/refunds' : '/temple/finance', title: 'Refunds and settlement', description: 'Independent refund decisions and the daily settlement statement.', art: art.refunds, icon: 'refunds' });
    if (caps.finance) steps.push(['/temple/finance', 'Reconcile today', 'Compare payments and refunds for each counter against the daily total.']);
    if (caps.refunds) steps.push(active.permissions.includes('refund.approve')
      ? ['/temple/refunds', 'Review refunds', 'Check the original payment and reason before approving or rejecting a request.']
      : active.permissions.includes('ticket.lookup')
        ? ['/temple/refunds', 'Request a refund', 'Find the original payment and check for an existing request.']
        : ['/temple/refunds', 'Track refunds', 'Check pending requests and payouts before reconciling collections.']);
  }
  if (caps.donations || caps.reconcile || caps.hundi) {
    cards.push({ id: 'funds', href: caps.donations ? '/temple/donations' : caps.reconcile ? '/temple/donations/reconcile' : '/temple/hundi', title: 'Donations and hundi',
      description: 'Donation receipts, reconciliation against deposits, and witnessed hundi counts.', icon: 'finance' });
    if (caps.donations) steps.push(['/temple/donations', 'Record donations', 'Issue numbered donation receipts at your counter (no admission).']);
    if (caps.reconcile) steps.push(['/temple/donations/reconcile', 'Reconcile donations', 'Link receipts to bank deposits and settlements; review variances.']);
    if (caps.hundi) steps.push(['/temple/hundi', 'Hundi counts', 'Open sealed boxes, count by denomination, witness and remit.']);
  }
  if (caps.accommodation) {
    cards.push({ id: 'accommodation', href: '/temple/accommodation', title: 'Accommodation', description: 'Rooms by night, bookings, check-in, check-out and cancellations.', icon: 'bed' });
    steps.push(['/temple/accommodation', 'Open the front desk', 'Today\'s arrivals, guests in house and departures; book rooms by date.']);
  }
  if (caps.housekeeping && !caps.accommodation) {
    cards.push({ id: 'housekeeping', href: '/temple/accommodation/housekeeping', title: 'Housekeeping', description: 'Turnover and maintenance tasks, cleaning, inspection and room readiness.', icon: 'bed' });
    steps.push(['/temple/accommodation/housekeeping', 'Open the task queue', 'Claim a room to clean, mark it cleaned, and wait for inspection.']);
  }
  if (caps.kitchen) {
    cards.push({ id: 'kitchen', href: '/temple/kitchen', title: 'Kitchen', description: 'Ingredient lots, production plans and batches, best-before and wastage.', icon: 'meal' });
    steps.push(['/temple/kitchen', 'Plan production', 'Plan a slot, record batches from stock lots, and reconcile served and wasted.']);
  }
  if (caps.stores) {
    cards.push({ id: 'stores', href: '/temple/stores', title: 'Procurement and stores', description: 'Purchase requests for anything the temple needs, approvals, deliveries, issues to the kitchen and hand-outs of other goods.', icon: 'meal' });
    steps.push(['/temple/stores', 'Request and receive', 'Raise a purchase request, receive the delivery, then send ingredients to the kitchen or hand out other goods.']);
  }
  if (caps.assets) {
    cards.push({ id: 'assets', href: '/temple/assets', title: 'Assets and maintenance', description: 'Fixed asset register, custody, independent verification, faults, work orders and sign-off.', icon: 'devices' });
    steps.push(caps.assetsRegister ? ['/temple/assets', 'Look after assets', caps.assetsCheck ? 'Register an asset, choose who looks after it, have someone else check it, and report faults for repair.' : 'See the temple assets and report a fault when something breaks.']
      : ['/temple/assets', 'Do your repairs', 'Open a repair given to you, fix it, add a photo and say what you did.']);
  }
  if (caps.rituals) {
    cards.push({ id: 'rituals', href: '/temple/rituals', title: 'Ritual calendar', description: 'Seva occurrences and recurrences, temple blackout days, priest assignment without overlaps, fulfilment and cancellation.', icon: 'calendar' });
    steps.push(['/temple/rituals', 'Run the ritual calendar', 'Schedule an approved seva, assign a priest, and record it as performed or cancel it with a reason.']);
  }
  if (caps.governance) {
    cards.push({ id: 'governance', href: '/temple/governance', title: 'Governance', description: 'Committee or administrator, resolutions with voting and signing, court orders and directions with compliance, audit objections and government cases.', icon: 'overview' });
    steps.push(['/temple/governance', 'Run the governing body', 'Propose a resolution, vote, sign it independently, comply with orders and answer findings before their deadlines.']);
  }
  if (caps.users) {
    cards.push({ id: 'users', href: '/temple/users', title: 'Users & Roles', description: 'Find staff, roles and permissions at this temple.', art: 'scene-staffing', icon: 'people' });
  }
  if (caps.staffing) {
    cards.push({ id: 'staffing', href: '/temple/staffing', title: 'Staff and budgets', description: 'Organization and delegations, workers and volunteers, shifts and attendance, payroll export, and budgets.', icon: 'overview' });
    steps.push(['/temple/staffing', 'Manage staff and budgets', 'Record units and delegations, roster workers into shifts, record attendance and propose the budget for approval.']);
  }
  if (caps.sanitation) {
    cards.push({ id: 'sanitation', href: '/temple/sanitation', title: 'Cleanliness and sanitation', description: 'Cleaning areas and versioned checklists, scheduled rounds, independent inspection, corrective actions, reinspection and escalation.', icon: 'clean' });
    steps.push(['/temple/sanitation', 'Keep the temple clean', 'Schedule rounds, record them item by item, inspect independently and close every failure with a corrective action and a reinspection.']);
  }
  if (caps.institutions) {
    cards.push({ id: 'institutions', icon: 'overview', href: '/temple/institutions', title: 'Temple institutions', description: 'Opt-in kalyana mantapa and programmes, publications and media, religious education, goshala, scholarships and links to affiliated hospitals or charities, with independent public publishing.' });
    steps.push(['/temple/institutions', 'Run temple institutions', 'Set up the capabilities the Ministry has activated, record the work and publish approved public cards.']);
  }
  if (caps.oversight) {
    cards.push({ id: 'oversight', href: '/temple/oversight', title: 'Government oversight', description: 'Red flags the department has raised about the temple, your responses, remediation steps and follow-up visits.', icon: 'audit' });
    steps.push(['/temple/oversight', 'Answer a red flag', 'Respond to each flag with what was done and a remediation plan; an unanswered flag moves up to the district and state officers.']);
  }
  if (caps.tenders) {
    cards.push({ id: 'tenders', href: '/temple/tenders', title: 'Tenders and works', description: 'Tender publication, sealed bids, evaluation and documented award, works contracts, amendments, milestones, measurement book, bills and completion.', icon: 'clipboard' });
    steps.push(['/temple/tenders', 'Run a tender', 'Draft, sanction and publish the tender, open and evaluate bids, sign the award and follow the works to completion.']);
  }
  if (caps.heritage) {
    cards.push({ id: 'heritage', href: '/temple/heritage', title: 'Jewellery and heritage', description: 'Register of jewellery and heritage items with valuation history, authorised ritual issue and return, inspections, insurance cover and loss or damage incidents.', icon: 'finance' });
    steps.push(['/temple/heritage', 'Look after the jewellery', 'Take custody of intake, value items, issue them for rituals with independent authorisation, inspect them and keep them insured.']);
  }
  if (caps.festivals) {
    cards.push({ id: 'festivals', href: '/temple/festivals', title: 'Festival control', description: 'Festival plans and processions, gate and meal capacity, temporary counters, shifts, crowd and queue coordination, shuttles, notices, incidents and the after-action review.', icon: 'calendar' });
    steps.push(['/temple/festivals', 'Run a festival', 'Plan the festival, get it approved, roster shifts, run the control room live and review it afterwards.']);
  }
  if (caps.amenities) {
    cards.push({ id: 'amenities', href: '/temple/amenities', title: 'Pilgrim amenities', description: 'Footwear, baggage and phone deposits with claim tokens and audited handover, bathing and rest halls, tonsure appointments, parking, vehicle services and route information.', icon: 'bed' });
    steps.push(['/temple/amenities', 'Look after pilgrims', 'Register amenity points, approve fees, staff the counters, take deposits against claim tokens and hand custody over with a count.']);
  }
  if (caps.estate) {
    cards.push({ id: 'estate', href: '/temple/estate', title: 'Property and leases', description: 'Temple property register, leases with independent approval, monthly rent demands, receipts and arrears.', icon: 'finance' });
    steps.push(['/temple/estate', 'Collect lease rent', 'Register a property, propose its lease for approval, raise each month\'s demand and record receipts.']);
  }
  if (caps.grievances) {
    cards.push({ id: 'grievances', href: '/temple/grievances', title: 'Devotee grievances', description: 'Complaints from the public page and the help desk, triage and assignment, response deadlines, overdue follow-up and resolution.', icon: 'identity' });
    steps.push(['/temple/grievances', 'Answer devotees', 'Triage new complaints, assign a grievance officer, follow up overdue cases and record the response the devotee sees.']);
  }
  if (caps.hospitalityAccounts) {
    cards.push({ id: 'hospitality-accounts', href: '/temple/hospitality-accounts', title: 'Hospitality accounts', description: 'Journal of payments, refunds, deposits and settlements; exceptions and exports.', icon: 'finance' });
  }
  if (caps.prasada) {
    cards.push({ id: 'prasada', href: '/temple/prasada', title: 'Prasada and meals', description: 'Service slots, coupons and counter serving with quantity limits.', icon: 'meal' });
    steps.push(['/temple/prasada', 'Prasada counter', 'Issue coupons for a service slot and serve them at the counter.']);
  }
  if (caps.devices) {
    cards.push({ id: 'devices', href: '/temple/counters', title: 'Counters', description: 'Create a counter, put a worker on it and count the cash handed over.', icon: 'devices' });
    steps.push(['/temple/counters', 'Counters', 'Create a counter and put a worker on it; every change is audited.']);
  }
  if (caps.audit) {
    cards.push({ id: 'audit', href: '/audit', title: 'Audit and lineage', description: 'Evidence for this temple and the trace of any booking.', art: art.audit, icon: 'audit' });
    steps.push(['/audit', 'Review audit evidence', 'Filter events, open one, or trace a receipt.']);
  }
  steps.push(['/temple/access', 'Your access', 'Every permission of this assignment and its conditions.']);
  const scope = scopeLine({ ...active, jurisdiction: active.jurisdiction?.startsWith('syn-dist-') ? undefined : active.jurisdiction, station: active.station?.replace(/^syn-counter-0*/, 'Counter ') });
  const needle = search.trim().toLowerCase();
  const matches = steps.filter(([url, label, detail]) => matchesTask(needle, label, detail, taskWords(url, issue)));
  const visible = cards.filter(card => matchesTask(needle, card.title, taskWords(card.href, issue)) ||
    matches.some(([url]) => url === card.href));
  const groups = overviewGroups.map(group => {
    const members = group.ids.flatMap(id => visible.filter(card => card.id === id));
    return members.length ? `<section><h3>${group.title}</h3><div class="overview-grid">${members.map(card => overviewCard(card, status[card.id!])).join('')}</div></section>` : '';
  }).join('');
  // Use only cards in this assignment. A pending request belongs to the Ministry
  // after submission, so it must disappear from the officer's own list.
  const due = new Map<string, SetupStep>();
  const places = [...visible.map(card => ({ href: card.href, title: card.title, keys: cardModules[card.id!] ?? [] })),
    // Services with no card of their own (Procurement) still show their next step.
    ...(work?.threads ?? []).filter(t => t.milestones).map(t => ({ href: t.href, title: t.title, keys: [threadModule[t.id]].filter((k): k is string => !!k) }))];
  for (const card of places) {
    for (const key of card.keys) {
      const r = readiness.get(key);
      if (!r || r.open || due.has(key)) continue;
      const step = nextMilestone(r);
      if (!step?.roles.includes(active.role) || !step.action || !step.href) continue;
      if (step.id === 'request' && !active.permissions.includes('registry.module.request')) continue;
      due.set(key, { key, href: card.href, label: r.label, step: step.title, service: card.title });
    }
  }
  const preferred = issue ? ['/temple/counter', '/temple/counter/tills']
    : active.role === 'accountant' ? ['/temple/finance','/temple/refunds']
    : active.role === 'ticketing-supervisor' || active.role === 'ticketing-administrator' ? ['/temple/counters','/temple/counter/tickets']
    : ['/temple/catalogue', '/temple/donations', '/temple/accommodation'];
  const ordered = [...steps.filter(([url]) => preferred.includes(url)), ...steps.filter(([url]) => !preferred.includes(url))];
  const available = ordered.filter(([url]) => {
    const key = url === '/temple/catalogue' ? 'ticketing' : moduleForPath(url);
    return !key || readiness.get(key)?.open !== false;
  });
  const [href, action, detail] = available[0] ?? ['/temple/access','Check my assignment','Check your active role and what it can open.'];
  const primary = needle ? undefined : focus ?? { label: 'Start here', href, action, detail };
  const links = (needle ? matches : available.filter(([url]) => url !== primary?.href)).map(([url, label, detail]) =>
    `<a href="${escapeHtml(url)}">${escapeHtml(label)}${needle ? '<small>' + escapeHtml(detail) + '</small>' : ''}</a>`);
  const searchForm = `<form action="/temple" role="search"><input type="search" name="q" aria-label="Find a task or module" placeholder="Find a task or module" value="${escapeHtml(search)}"><button type="submit">Search</button></form>`;
  const service = templeNav(caps).find(g => g.id !== 'overview' && [g.href, ...(g.links ?? []).map(l => l.href)]
    .some(url => url && (primary?.href === url || primary?.href.startsWith(url + '/'))));
  const guide = service ? '<button type="button" class="desk-guide" data-open-guide="'+escapeHtml(service.id)+'">How it works</button>' : '';
  const image = issue && caps.tills ? art.counter : active.role === 'executive-officer' ? 'scene-staffing' : active.role === 'accommodation-worker' ? 'scene-accommodation' : art.templeHero;
  const head = todayHead({ art: image, title: needle ? 'Search results' : undefined, person: needle ? undefined : person,
    lines: [escapeHtml(displayName), escapeHtml(title(active.role)), scope] });
  const shortcuts = links.length ? `<nav class="overview-actions" aria-label="Next steps"><strong>${needle ? 'Matching tasks' : 'Quick actions'}</strong>${links.slice(0, 3).join('')}` +
    (links.length > 3 ? `<details><summary>More actions</summary><div>${links.slice(3).join('')}</div></details>` : '') + '</nav>' : '';
  const services = groups || (cards.length ? `<p>${links.length ? 'Use a matching task above.' : 'Try a shorter task or check your assignment.'} <a href="/temple">Clear search</a></p>` : '<p>No operational modules are available for this assignment. <a href="/temple/access">Your access</a></p>');
  if (needle) return `${head}<div class="overview temple-overview today">${shortcuts}${section(`Modules (${visible.length})`, services, { actions: searchForm })}</div>`;
  const parts = todayWork(work ?? { threads: [], canSeeAudit: false }, [...due.values()], primary?.href);
  return `${head}<div class="overview temple-overview today"${fromTasks ? ' data-role-home' : ''}>${todayFirst(primary, guide)}` +
    (issue && caps.tills && caps.counter && readiness.get('ticketing')?.open !== false ? shiftPlan(primary) : '') + parts.live + parts.recent + parts.closed +
    section('Find a service', shortcuts + `<details class="today-fold today-browse"><summary>Browse services with pictures (${visible.length})</summary>${services}</details>`, { actions: searchForm }) + parts.parts + '</div>';
}

function shiftPlan(action?: HomeAction) {
  const steps = [
    ['Sell tickets', 'Choose tickets and confirm payment before printing. Resume an existing sale first.', '/temple/counter'],
    ['Close your counter', 'Count all the cash, close the counter and hand the cash to the e-ticket administrator, who counts it again.', '/temple/counter/work?close=1'],
  ];
  if (action?.href.startsWith('/temple/counter/holds/')) steps[0] = ['Resume sale', 'Check the payment status before collecting any money.', action.href];
  return '<section class="desk-steps"><h2>Your shift</h2>' + steps.map(([label, detail, href], index) =>
    '<a href="'+escapeHtml(href)+'"><span>'+ (index + 1) +'</span><div><b>'+label+'</b><small>'+detail+'</small></div><span aria-hidden="true">→</span></a>').join('') + '</section>';
}

// Identity & Access → Your access: every permission area of this assignment (built modules and areas without screens yet).
// Your access: what job you are doing and where, who to call to change it (named with a phone when the roster has one), and the areas
// of the app you can open. The full permission list by area is kept under "More details"; area and permission pages are unchanged.
export function accessPanel(active: Active, displayName: string, workspace: 'temple' | 'ministry' = 'temple', admins: Person[] = []) {
  const groups = groupsOf(active);
  const base = '/' + workspace + '/access';
  const rows = Array.from(groups, ([area, permissions]) => [`<a href="${escapeHtml(base + '/' + encodeURIComponent(area))}">${escapeHtml(title(area))}</a>`,
    permissions.map(p => escapeHtml(title(p))).join(', ')]);
  const scope = [['Institution', displayName], ['Jurisdiction', active.jurisdiction], ['Station', active.station], ['Shift', active.shift], ['Case', active.caseId], ['Work order', active.workOrderId]]
    .filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${escapeHtml(v!)}</dd>`).join('');
  const where = [active.station ? 'counter or gate ' + stationLabel(active.station) : '', active.shift ? 'shift ' + active.shift : ''].filter(Boolean).join(', ');
  const areas = `<ul class="links access-areas">${Array.from(groups.keys(), area => `<li><a href="${escapeHtml(base + '/' + encodeURIComponent(area))}">${escapeHtml(title(area))} ›</a></li>`).join('') || '<li>Nothing yet.</li>'}</ul>`;
  const change = workspace === 'temple'
    ? `<div class="access-change"><p class="ap-intro"><b>To change your job,</b> call the access administrator. They ask for the change and the Executive Officer approves it.</p><div class="path-people">${admins.length ? admins.slice(0, 2).map(p => personCard(p, 'access-administrator')).join('') : roleEmptyCard('access-administrator')}</div></div>`
    : '<p class="note">For role changes, ask the Ministry office that appointed you.</p>';
  return drawer({ id: 'page-title', title: 'Your access', subtitle: title(active.role), close: '/' + workspace, back: '/' + workspace, backLabel: 'Overview',
    body: `<div class="access-you"><p class="task-start">You work as <strong>${escapeHtml(title(active.role))}</strong> at ${escapeHtml(displayName)}${where ? ', ' + escapeHtml(where) : ''}.</p>` +
      change + `<p class="ap-intro"><b>Parts of the app you can open</b></p>${areas}` +
      `<details class="path-more"><summary>More details: your scope and every permission</summary><dl>${scope}</dl>` +
      table({ caption: 'Permissions by area', head: ['Area', 'Permissions'], rows, empty: 'No permissions.' }) + '</details></div>' });
}
export function areaPanel(active: Active, area: string, displayName: string, workspace: 'temple' | 'ministry' = 'temple'): Panel | null {
  const permissions = groupsOf(active).get(area);
  if (!permissions) return null;
  const base = '/' + workspace + '/access/' + encodeURIComponent(area);
  return drawer({ id: 'page-title', title: title(area), subtitle: displayName, close: '/' + workspace, back: '/' + workspace + '/access', backLabel: 'Your access',
    body: `<ul class="links">${permissions.map(p => `<li><a data-opens-drawer href="${escapeHtml(base + '?permission=' + encodeURIComponent(p))}">${escapeHtml(title(p))} ›</a></li>`).join('')}</ul>` +
      '<p class="note">Open a permission to see the conditions it is granted under.</p>' });
}
export function permissionPanel(active: Active, area: string, permission: string, workspace: 'temple' | 'ministry' = 'temple'): Panel | null {
  const permissions = groupsOf(active).get(area);
  if (!permissions?.includes(permission)) return null;
  const conditions = permissionConditions(permission);
  return drawer({ id: 'permission-title', title: title(permission), subtitle: title(area), close: '/' + workspace + '/access/' + encodeURIComponent(area), body:
    `<p>Granted by your <strong>${escapeHtml(title(active.role))}</strong> assignment.</p><h3>Conditions</h3>` +
    (conditions.length ? `<ul>${conditions.map(c => '<li>' + escapeHtml(c) + '</li>').join('')}</ul>` : '<p>Applies within your assigned institution.</p>') });
}
