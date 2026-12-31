// Org chart (Shashi 2026-12-18, thread "Add org chart and show chosen assignment"). One full-screen window, opened from the top bar by
// everyone, that shows the temple's whole line from the Ministry down: the District Commissioner, the Executive Officer, each module
// administrator (one branch per PERSON, holding only the modules they run) and, for every module, what its administrator creates, who does
// the work and what goes to the EO. Built from who actually holds each role today, so one administrator gives one branch and three give
// three. Names only: no phone numbers or sign-in names leave this endpoint.
import { moduleAdministrators, replacedByAdministrator } from './module-administrators.ts';

export type Holder = { name: string; personId?: string; you?: boolean };
export type Holders = Record<string, Holder[]>;

// What each module's administrator creates and sets up, what its workers do, and what goes up to the EO. Plain words for the chart; the
// rules themselves live in each module (this text never grants or refuses anything).
export type ModuleCard = { key: string; label: string; icon: string; adminRole: string; workerRoles: string[]; creates: string[]; does: string[]; eo: string[] };
export const orgModules: readonly ModuleCard[] = [
  { key: 'ticketing', label: 'E-tickets', icon: 'ticket', adminRole: 'ticketing-administrator', workerRoles: ['cashier', 'gate-verifier'],
    creates: ['Darshan and seva list', 'Prices and day limits', 'Counters, and who sits at each'], does: ['Sell tickets', 'Scan tickets at the gate', 'Hand over cash at day end'], eo: ['New prices', 'Refunds'] },
  { key: 'funds', label: 'Donations & Hundi', icon: 'coin', adminRole: 'hundi-administrator', workerRoles: ['hundi-counter'],
    creates: ['Hundis and count days', 'Donation receipt setup', 'Checks every count'], does: ['Count hundis', 'Issue donation receipts'], eo: ['Count corrections'] },
  { key: 'accommodation', label: 'Accommodation', icon: 'bed', adminRole: 'accommodation-administrator', workerRoles: ['accommodation-worker', 'housekeeper'],
    creates: ['Guest houses and rooms', 'Room prices', 'Room blocks'], does: ['Book, check in, check out', 'Clean rooms'], eo: ['Room prices', 'Blocks', 'Refunds'] },
  { key: 'prasada', label: 'Prasada', icon: 'bowl', adminRole: 'prasada-administrator', workerRoles: ['kitchen-lead', 'meal-worker'],
    creates: ['Menu and coupon types', 'Coupon prices', 'Kitchen stock'], does: ['Cook and record stock', 'Serve coupons'], eo: ['Prices', 'Purchase requests'] },
  { key: 'rituals', label: 'Rituals', icon: 'calendar', adminRole: 'rituals-administrator', workerRoles: ['ritual-worker'],
    creates: ['Ritual calendar', 'Seva slots', 'Deity home booking fees'], does: ['Perform rituals', 'Mark them done'], eo: ['Calendar', 'Fees'] },
  { key: 'sanitation', label: 'Sanitation', icon: 'spark', adminRole: 'sanitation-administrator', workerRoles: ['cleaning-attendant', 'sanitation-supervisor'],
    creates: ['Zones and cleaning rounds', 'Crews', 'Contractor rates'], does: ['Do rounds', 'Report issues'], eo: ['Contractor payments'] },
  { key: 'festivals', label: 'Festivals', icon: 'flag', adminRole: 'festival-administrator', workerRoles: ['volunteer', 'crowd-worker'],
    creates: ['Festival plans', 'Queues', 'Volunteer duties'], does: ['Manage queues', 'Report incidents'], eo: ['Festival plan'] },
  { key: 'amenities', label: 'Amenities', icon: 'car', adminRole: 'amenities-administrator', workerRoles: [],
    creates: ['Cloakroom, tonsure, parking', 'Their fees'], does: ['Run amenity counters'], eo: ['Fees'] },
  { key: 'grievances', label: 'Devotee support', icon: 'chat', adminRole: 'grievance-administrator', workerRoles: ['helpdesk-operator'],
    creates: ['Help desk topics', 'Routes and closes complaints'], does: ['Take and route complaints'], eo: ['Compensation', 'Serious cases'] },
  { key: 'procurement', label: 'Procurement', icon: 'cart', adminRole: 'procurement-administrator', workerRoles: ['asset-custodian'],
    creates: ['Purchase requests for any goods', 'Stock received and issued'], does: ['Receive and issue stock'], eo: ['Purchases'] },
  { key: 'maintenance', label: 'Maintenance', icon: 'wrench', adminRole: 'maintenance-administrator', workerRoles: ['maintenance-worker', 'works-contractor'],
    creates: ['Asset register', 'Work orders', 'Certifies finished work'], does: ['Do and submit work orders'], eo: ['Work above the limit'] },
  { key: 'tenders', label: 'Tenders', icon: 'doc', adminRole: 'tenders-administrator', workerRoles: ['works-contractor'],
    creates: ['Drafts tenders', 'Evaluates bids'], does: ['Carry out the works'], eo: ['Tender award'] },
  { key: 'estate', label: 'Property', icon: 'home', adminRole: 'property-administrator', workerRoles: ['accountant'],
    creates: ['Properties and leases', 'Rent due'], does: ['Collect rent'], eo: ['New leases'] },
  { key: 'heritage', label: 'Heritage', icon: 'gem', adminRole: 'heritage-administrator', workerRoles: ['asset-custodian'],
    creates: ['Ornament register and photos', 'Valuations', 'Ritual issue and return'], does: ['Issue and take back ornaments'], eo: ['Valuations', 'Issues outside the temple'] },
  { key: 'governance', label: 'Staff', icon: 'users', adminRole: 'staff-administrator', workerRoles: [],
    creates: ['Adds people', 'Gives and removes roles', 'Contract labour budget'], does: ['The administrator does this work'], eo: ['Every new role, even their own', 'Budgets'] },
  { key: 'institutions', label: 'Institutions', icon: 'book', adminRole: 'institutions-administrator', workerRoles: [],
    creates: ['Mantapa, publications, education', 'Goshala, scholarships'], does: ['Run each institution'], eo: ['Fees'] },
];

// The roles that count as a module's administrator: its administrator role, and the retired supervisor roles it replaced (grants already
// issued keep working until they end, so their holders still run the module).
// The generic module supervisor is left out: it was shared by several modules, so it names no one module's administrator.
export const adminRolesOf = (adminRole: string) => [adminRole, ...Object.entries(replacedByAdministrator).filter(([from, to]) => to === adminRole && from !== 'module-supervisor').map(([from]) => from)];

// Every temple role the chart reads.
export function orgChartRoles(): string[] {
  return [...new Set(['executive-officer', 'appointed-administrator', 'accountant',
    ...orgModules.flatMap(m => [...adminRolesOf(m.adminRole), ...m.workerRoles])])];
}

export type OrgChart = {
  temple: { id: string; name: string };
  ministry: { title: string; people: Holder[]; note: string };
  eo: Holder[];
  side: { title: string; people: Holder[] }[];
  administrators: { name: string; personId?: string; you?: boolean; modules: string[] }[];
  modules: (Omit<ModuleCard, 'workerRoles'> & { adminLabel: string; admins: Holder[]; workers: (Holder & { role: string })[] })[];
  you: { role: string; modules: string[] };
};

const key = (h: Holder) => h.personId ?? h.name;
const unique = <T extends Holder>(list: T[]) => [...new Map(list.map(h => [key(h), h])).values()];

export function buildOrgChart(o: { temple: { id: string; name: string }; ministry: Holders; local: Holders; activeRole: string; roleLabel: (role: string) => string }): OrgChart {
  const at = (role: string) => o.local[role] ?? [];
  const modules = orgModules.map(({ workerRoles, ...m }) => ({ ...m,
    adminLabel: moduleAdministrators[m.adminRole]?.label ?? o.roleLabel(m.adminRole),
    admins: unique(adminRolesOf(m.adminRole).flatMap(at)),
    workers: unique(workerRoles.flatMap(role => at(role).map(h => ({ ...h, role: o.roleLabel(role) })))) }));
  // One branch per administrator person, in the order their first module appears; modules nobody runs yet go to the EO's own branch.
  const branches = new Map<string, OrgChart['administrators'][number]>();
  for (const m of modules) for (const h of m.admins) {
    const b = branches.get(key(h)) ?? { name: h.name, personId: h.personId, ...(h.you ? { you: true } : {}), modules: [] };
    b.modules.push(m.key);
    branches.set(key(h), b);
  }
  const youModules = modules.filter(m => adminRolesOf(m.adminRole).includes(o.activeRole) || orgModules.find(x => x.key === m.key)!.workerRoles.includes(o.activeRole)).map(m => m.key);
  const dc = o.ministry['deputy-commissioner'] ?? [];
  return {
    temple: o.temple,
    ministry: { title: 'District Commissioner', people: dc, note: 'Opens and closes modules for the Ministry.' },
    eo: at('executive-officer'),
    side: [{ title: 'Appointed administrator', people: at('appointed-administrator') }, { title: 'Accountant', people: at('accountant') }].filter(s => s.people.length),
    administrators: [...branches.values()],
    modules,
    you: { role: o.roleLabel(o.activeRole), modules: youModules },
  };
}
