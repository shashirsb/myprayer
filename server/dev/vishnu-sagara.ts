// Sri Vishnu Sagara Temple: the laptop stack's demonstration temple after the earlier temple and its staff were cleared (Shashi, 2026-12-15).
// The shape most temples have: an Executive Officer, ONE administrator below the EO who creates, modifies and sets up everything, and workers
// who each do their own job (counters, gate, priests, front desk, housekeeping and cleaning, sanitation, kitchen and prasada, stores,
// maintenance, help desk, accounts). Contract workers are engaged by the day from a contractor firm and are not part of the 20 staff.
// Devotees ("normal users") use the public pages and need no account.
//
// One approval line: the administrator does the work and the EO approves (temple setting approvalLine 'single', src/approval-line.ts).
// Every person, number and firm here is fictitious; every record is a synthetic fixture.
import type { Document } from 'mongodb';
import type { Dbish } from '../src/fixture.ts';
import type { Account, Assignment } from '../src/access.ts';
import { assignableRoles, isMinistryRole, isRetiredRole } from '../src/roles.ts';
import { registryCodeFor } from '../src/registry.ts';
import type { TempleRecord } from '../src/registry.ts';
import { assignmentFor, districts, fixtureId, state } from './roster.ts';

export const temple = { id: 'syn-sri-vishnu-sagara', name: 'Sri Vishnu Sagara Temple', jurisdiction: districts[0] };

type Seat = string | { role: string; station: string };
export type Member = { name: string; title: string; roles: Seat[]; contractor?: { firm: string; duties: string[] } };

// Roles only the EO holds at this temple (approvals). Kept off the administrator so the person who prepares never approves.
export const officer: Member = { name: 'Ramachandra Upadhyaya', title: 'Executive Officer', roles: ['executive-officer'] };

// Every create, modify and setup role of every module, in one person. At an EO-final temple none of these roles carries a temple decision
// (prices, policies, purchases, leases, refunds, adjustments, contract payments and staff grants are the EO's), so the administrator
// prepares and the EO approves. Under one approval line the administrator also evaluates tenders and records audit findings without a
// case binding; the EO signs awards and closes findings.
export const administrator: Member = { name: 'Lakshmi Narayan Rao', title: 'Temple administrator', roles: [
  'appointed-administrator', 'access-administrator', 'vendor-roster-sponsor', 'module-supervisor', 'ticketing-supervisor',
  'accommodation-supervisor', 'maintenance-supervisor', 'procurement-officer', 'finance-approver', 'works-certifier', 'asset-custodian',
  'asset-valuer', 'evaluation-panel-member', 'auditor',
] };

// Eighteen workers, each with the role of their own job only.
export const workers: Member[] = [
  { name: 'Anil Shenoy', title: 'Cashier, counter 1', roles: [{ role: 'cashier', station: 'syn-counter-01' }, 'hundi-counter'] },
  { name: 'Bhagya Kamath', title: 'Cashier, counter 2', roles: [{ role: 'cashier', station: 'syn-counter-02' }, 'hundi-counter'] },
  { name: 'Chandrika Pai', title: 'Accountant', roles: ['accountant', 'committee-member'] },
  { name: 'Dinesh Gowda', title: 'Gate staff, main gate', roles: [{ role: 'gate-verifier', station: 'syn-gate-01' }, 'crowd-worker'] },
  { name: 'Eshwari Naik', title: 'Gate staff, east gate', roles: [{ role: 'gate-verifier', station: 'syn-gate-02' }, 'crowd-worker'] },
  { name: 'Gopalakrishna Bhatta', title: 'Chief priest', roles: ['ritual-lead', 'ritual-worker', 'committee-chair'] },
  { name: 'Harish Adiga', title: 'Priest', roles: ['ritual-worker'] },
  { name: 'Ishwara Joshi', title: 'Priest', roles: ['ritual-worker'] },
  { name: 'Jayanthi Hegde', title: 'Guest house front desk', roles: ['accommodation-worker'] },
  { name: 'Kumar Poojary', title: 'Housekeeping', roles: ['housekeeper'] },
  { name: 'Lalitha Moolya', title: 'Housekeeping and cleaning', roles: ['housekeeper'] },
  { name: 'Mallesh Naika', title: 'Sanitation', roles: ['housekeeper', 'crowd-worker'] },
  { name: 'Nagaraj Achar', title: 'Kitchen lead', roles: ['kitchen-lead'] },
  { name: 'Padma Shetty', title: 'Prasada counter', roles: ['meal-worker'] },
  { name: 'Prasanna Karanth', title: 'Storekeeper', roles: ['asset-custodian'] },
  { name: 'Ravi Salian', title: 'Maintenance', roles: ['maintenance-worker'] },
  { name: 'Savitha Rai', title: 'Help desk', roles: ['helpdesk-operator', 'grievance-officer'] },
  { name: 'Umesh Devadiga', title: 'Volunteer coordinator', roles: ['volunteer', 'crowd-worker'] },
];

// Contract workers (not counted in the 20): engaged by the day at the agreed daily rate, paid from the temple's contract-labour budget.
export const contractFirm = 'Sri Durga Facility Services';
export const contractors: Member[] = [
  { name: 'Venkatesh Kotian', title: 'Contract cleaner', roles: ['housekeeper'], contractor: { firm: contractFirm, duties: ['Cleaning', 'Sanitation rounds'] } },
  { name: 'Yamuna Bangera', title: 'Contract cleaner', roles: ['housekeeper'], contractor: { firm: contractFirm, duties: ['Cleaning', 'Sanitation rounds'] } },
  { name: 'Zakir Hussain', title: 'Contract mason', roles: ['works-contractor'], contractor: { firm: 'Coastal Civil Works', duties: ['Repairs', 'Civil works'] } },
];

export const login = (name: string) => 'syn-' + name.toLowerCase().replace(/[^a-z]+/g, '-').replace(/-+$/, '');
const email = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, '.') + '@example.org';
const place = { institution: temple.id, jurisdiction: temple.jurisdiction };

function account(m: Member, mobile: string, start: number): Account {
  const id = login(m.name);
  const assignments: Assignment[] = m.roles.map(seat => {
    const role = typeof seat === 'string' ? seat : seat.role;
    const a = assignmentFor(role, place, start + 86_400_000, true, true);
    const station = typeof seat === 'string' ? undefined : seat.station;
    // The EO's instruments may be handed over for one module (module approvers, src/module-approvers.ts).
    const authority = a.authority && role === 'executive-officer' ? a.authority.map(g => ({ ...g, delegable: true })) : a.authority;
    return { ...a, id: a.id + (station ? '@' + station.replace('syn-', '') : ''), ...(station ? { station } : {}), ...(authority ? { authority } : {}), validFrom: new Date(start) };
  });
  return { id, personId: id, staffLogin: id, displayName: m.name, enabled: true, synthetic: true, fixtureId, enrollment: null,
    contact: { mobile, email: email(m.name) }, ...(m.contractor ? { contractor: m.contractor } : {}), assignments } as Account;
}

export function vishnuSagaraRoster(now: Date) {
  const start = now.getTime();
  const staff = [officer, administrator, ...workers];
  if (staff.length !== 20) throw Error('The temple has 20 staff, found ' + staff.length);
  const templeRoles = assignableRoles().filter(r => !isMinistryRole(r) && !isRetiredRole(r));
  const roleOf = (s: Seat) => typeof s === 'string' ? s : s.role;
  const unknown = [...staff, ...contractors].flatMap(p => p.roles.map(roleOf)).filter(r => !templeRoles.includes(r));
  if (unknown.length) throw Error('Not a temple role: ' + unknown.join(' '));
  if ([administrator, ...workers, ...contractors].some(p => p.roles.map(roleOf).includes('executive-officer'))) throw Error('Only the EO holds the EO role');
  const users = [...staff, ...contractors].map((m, i) => account(m, '90000' + String(30001 + i), start));
  if (new Set(users.map(u => u.id)).size !== users.length) throw Error('Duplicate login');
  const at = now.toISOString();
  const record = (seq: number): TempleRecord => ({
    id: temple.id, registryCode: registryCodeFor(state, seq), externalIds: [], name: temple.name, jurisdiction: temple.jurisdiction, stateScope: state,
    status: 'active', ticketing: { state: 'not_requested', kinds: [] }, version: 1, createdAt: at, updatedAt: at, origin: 'fixture',
    firstOfficer: users[0].personId, approvalLine: 'single', synthetic: true, fixtureId,
  });
  return { users, officer: users[0], administrator: users[1], record };
}

export type Seeded = { temple: TempleRecord; users: Account[] };
// Adds the temple and its people. Refuses if any temple is still registered (clear the old one first) or any of these logins exists;
// Ministry people and records are not touched.
export async function seedVishnuSagara(db: Dbish, roster: ReturnType<typeof vishnuSagaraRoster>, passwordHash: string): Promise<Seeded> {
  if ((await db.collection('temple_registry').find({}).toArray()).length) throw Error('A temple is still registered. Clear it first. Nothing seeded.');
  const existing = (await db.collection('staff_accounts').find({}).toArray()) as unknown as Account[];
  const taken = existing.filter(a => roster.users.some(u => u.id === a.id || u.staffLogin === a.staffLogin));
  if (taken.length) throw Error('Already exists: ' + taken.map(a => a.id).join(' ') + '. Nothing seeded.');
  const temples = existing.filter(a => a.assignments?.some(x => !isMinistryRole(x.role)));
  if (temples.length) throw Error('Temple staff still present: ' + temples.map(a => a.id).join(' ') + '. Nothing seeded.');
  const counters = (await db.collection('temple_registry_counters').find({ _id: state }).toArray()) as (Document & { seq?: number })[];
  const seq = (counters[0]?.seq ?? 0) + 1;
  const record = roster.record(seq);
  if (counters.length) await db.collection('temple_registry_counters').updateMany({ _id: state }, { $set: { seq } });
  else await db.collection('temple_registry_counters').insertMany([{ _id: state, seq }]);
  await db.collection('temple_registry').insertMany([record as Document]);
  if (!(await db.collection('ministry_temple_summary').find({ id: temple.id }).toArray()).length)
    await db.collection('ministry_temple_summary').insertMany([{ id: temple.id, institution: temple.id, name: temple.name,
      jurisdiction: temple.jurisdiction, stateScope: state, inspection: 'Current', exceptions: 0, synthetic: true, fixtureId }]);
  await db.collection('staff_accounts').insertMany(roster.users.map(u => ({ ...u })));
  await db.collection('staff_credentials').insertMany(roster.users.map(u => ({ accountId: u.id, login: u.staffLogin, passwordHash, synthetic: true })));
  return { temple: record, users: roster.users };
}
