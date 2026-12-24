// One administrator per module (owner's decision MA-1, Shashi 2026-12-18). Each module of a temple has ONE administrator role. The
// administrator creates, changes, removes and sets up everything in the module, assigns its workers, and asks for the module to be opened
// or closed. Workers only carry out the work. The Executive Officer approves what the administrator sends up; when the Ministry must
// decide (opening or closing a module), the EO sends it to the District Commissioner.
//
// An administrator role holds the powers of the supervisor and officer roles it replaces (listed in `from`, plus `add`), so every service
// keeps checking the same permission names it always did. The replaced roles are retired (src/roles.ts retiredRoles): they are no longer
// offered, and grants already issued keep working until they end.
//
// Opening and closing a module (src/module-catalogue.ts): the module's administrator asks, the EO approves, the District Commissioner
// approves, and the module is open (or closed) at once. No other approval, no separate setup stage, no switch. Work inside a module keeps
// its own approvals (hundi counts and corrections, prices, refunds, purchases, cash handover).
// Pilot rule MA-1, an owner decision: not confirmed by the department and not production policy.

export type ModuleAdministrator = { module: string; label: string; from: string[]; add?: string[] };

// Opening and closing modules: `registry.module.request`. Every administrator holds it, limited to its own module (moduleOfAdministrator).
export const MODULE_REQUEST = 'registry.module.request';

export const moduleAdministrators: Readonly<Record<string, ModuleAdministrator>> = Object.freeze({
  'ticketing-administrator': { module: 'ticketing', label: 'E-ticket administrator', from: ['ticketing-supervisor', 'device-support'],
    // tariff.read and tariff.propose: the administrator sets up tickets, asks for prices and adds days (Shashi 2026-12-19, decision card in
    // "Redesign E-tickets"); the price itself is still approved by someone else (tariff.approve, never the requester).
    add: ['slot.configure', 'ticket.slot.configure', 'catalogue.offering.submit', 'counter.manage', 'tariff.read', 'tariff.propose', 'sankalpa.read'] },
  'hundi-administrator': { module: 'funds', label: 'Hundi administrator', from: ['finance-approver'], add: ['finance.reconcile', 'asset.read', 'asset.custody.record'] },
  'accommodation-administrator': { module: 'accommodation', label: 'Accommodation administrator', from: ['accommodation-supervisor', 'module-supervisor'],
    add: ['room.booking.write', 'room.checkin', 'room.checkout', 'room.task.read'] },
  'prasada-administrator': { module: 'prasada', label: 'Prasada administrator', from: ['module-supervisor', 'kitchen-lead'] },
  'rituals-administrator': { module: 'rituals', label: 'Rituals administrator', from: ['ritual-lead'], add: ['slot.configure', 'module.tasks.read', 'module.tasks.assign'] },
  'sanitation-administrator': { module: 'sanitation', label: 'Sanitation administrator', from: ['module-supervisor'], add: ['room.task.assign', 'room.task.read'] },
  'festival-administrator': { module: 'festivals', label: 'Festival administrator', from: ['module-supervisor'], add: ['queue.task.read', 'incident.report'] },
  'amenities-administrator': { module: 'amenities', label: 'Amenities administrator', from: ['module-supervisor'] },
  'grievance-administrator': { module: 'grievances', label: 'Grievance administrator', from: ['grievance-officer', 'helpdesk-operator'] },
  'procurement-administrator': { module: 'procurement', label: 'Procurement administrator', from: ['procurement-officer'],
    add: ['asset.read', 'stores.receipt.record', 'stores.issue.record', 'contract.invoice.record'] },
  'maintenance-administrator': { module: 'maintenance', label: 'Maintenance administrator', from: ['maintenance-supervisor', 'asset-valuer', 'works-certifier'],
    add: ['asset.read', 'asset.custody.record'] },
  'tenders-administrator': { module: 'tenders', label: 'Tenders administrator', from: ['procurement-officer', 'evaluation-panel-member', 'works-certifier'] },
  'property-administrator': { module: 'estate', label: 'Property administrator', from: [], add: ['asset.read', 'estate.lease.record', 'estate.rent.collect'] },
  'heritage-administrator': { module: 'heritage', label: 'Heritage administrator', from: ['asset-valuer'], add: ['asset.read', 'asset.custody.record'] },
  'staff-administrator': { module: 'governance', label: 'Staff administrator', from: ['access-administrator'], add: ['module.tasks.read', 'module.tasks.assign'] },
  'institutions-administrator': { module: 'institutions', label: 'Institutions administrator', from: ['module-supervisor'] },
});

// Retired by MA-1: the supervisor-type roles that created, changed and set things up (value: the role their work moved to). Roles that
// review, certify, value or approve inside a module (finance approver, works certifier, asset valuer, evaluation panel) stay: workflows
// inside a module keep their own approvals.
export const replacedByAdministrator: Readonly<Record<string, string>> = Object.freeze({
  'ticketing-supervisor': 'ticketing-administrator',
  'accommodation-supervisor': 'accommodation-administrator',
  'module-supervisor': 'accommodation-administrator',
  'maintenance-supervisor': 'maintenance-administrator',
  'ritual-lead': 'rituals-administrator',
  'grievance-officer': 'grievance-administrator',
  'procurement-officer': 'procurement-administrator',
  'access-administrator': 'staff-administrator',
});

// The registry modules each administrator opens and closes. Temple institutions are six modules opened one by one by one administrator.
const institutionModules = ['mantapa', 'publications', 'education', 'goshala', 'scholarships', 'affiliates'];
export function modulesOfAdministrator(role: string): string[] {
  const m = moduleAdministrators[role]?.module;
  return !m ? [] : m === 'institutions' ? institutionModules : m === 'procurement' ? ['procurement'] : [m];
}
export const isModuleAdministrator = (role: string) => Object.hasOwn(moduleAdministrators, role);
// The administrator role of a module (registry module key, 'ticketing' or 'funds').
export function administratorOf(module: string): string | undefined {
  return Object.keys(moduleAdministrators).find(role => modulesOfAdministrator(role).includes(module));
}
export const administratorLabel = (role: string) => moduleAdministrators[role]?.label;

export const moduleAdministratorRule = { id: 'MA-1', title: 'One administrator per module',
  rule: 'Each module has one administrator who sets it up and asks to open or close it; workers do the work. Opening or closing: administrator asks, EO approves, District Commissioner approves.',
  status: 'Owner decision (2026-12-18); awaiting the department' } as const;
