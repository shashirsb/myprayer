// Clean-slate roster for the laptop stack after the Karnataka temples and Ministry users were removed: one Ministry person per
// Ministry role at the synthetic state, and one new temple with only its Executive Officer. Every record is a synthetic fixture.
import type { Document } from 'mongodb';
import type { Dbish } from '../src/fixture.ts';
import type { Account } from '../src/access.ts';
import { allRoles, assignableRoles, isMinistryRole, isRetiredRole } from '../src/roles.ts';
import { registryCodeFor } from '../src/registry.ts';
import type { TempleRecord } from '../src/registry.ts';
import { assignmentFor, districts, fixtureId, state } from './roster.ts';

export const temple = { id: 'syn-sri-vishnuvardhana', name: 'Sri Vishnuvardhana Temple', jurisdiction: districts[0] };
type Person = { name: string; role: string; mobile: string; email: string };
// Fictitious people; the mobile numbers are the unallocated 9000 0xxxxx range and the mail domain is reserved for examples.
const ministry: Person[] = [
  ['Anand Kumar', 'ministry-finance-reviewer'], ['Bhavana Rao', 'ministry-auditor'], ['Chetan Hegde', 'state-oversight-reader'],
  ['Divya Shetty', 'department-secretariat'], ['Eshwar Gowda', 'hrice-commissioner'], ['Farida Begum', 'state-parishat-member'],
  ['Girish Bhat', 'deputy-commissioner'], ['Hema Naik', 'assistant-commissioner'], ['Ishwar Patil', 'district-parishat-member'],
  ['Jyothi Kamat', 'jurisdiction-reviewer'], ['Kiran Murthy', 'sanctioner'], ['Latha Kulkarni', 'registry-operator'],
  ['Mahesh Shenoy', 'registry-approver'], ['Nalini Pai', 'catalogue-publisher'], ['Om Prakash', 'catalogue-reviewer'], ['Pavithra Nayak', 'inspector'],
].map(([name, role], i) => ({ name, role, mobile: '90000' + String(10001 + i).padStart(5, '0'), email: name.toLowerCase().replace(' ', '.') + '@example.org' }));
const officer: Person = { name: 'Rajesh Hebbar', role: 'executive-officer', mobile: '9000020001', email: 'rajesh.hebbar@example.org' };

const jurisdictional = (a: { role: string; permissions: string[] }) => a.permissions.includes('oversight.jurisdiction.read') ||
  ['registry-approver', 'catalogue-reviewer', 'jurisdiction-reviewer', 'district-parishat-member', 'sanctioner', 'inspector'].includes(a.role);

const login = (p: { name: string }) => 'syn-' + p.name.toLowerCase().replace(/[^a-z]+/g, '-');
function person(p: { name: string; mobile: string; email: string }, roles: string[], place: { institution: string; jurisdiction?: string }, start: number, eoFinal = false): Account {
  const staffLogin = login(p);
  const assignments = roles.flatMap(role => {
    const base = assignmentFor(role, place, start + 86_400_000, eoFinal);
    return jurisdictional(base) && place.institution === state
      // Rule SA-1 (proposed, awaiting the department): a district officer's synthetic first-hire instrument covers its own district only.
      ? districts.map(jurisdiction => ({ ...base, jurisdiction, id: base.id + '@' + jurisdiction,
          ...(base.authority ? { authority: base.authority.map(g => g.permission === 'staff.assignment.approve' ? { ...g, jurisdictions: [jurisdiction] } : g) } : {}) }))
      : [base];
  });
  return { id: staffLogin, personId: staffLogin, staffLogin, displayName: p.name, enabled: true, synthetic: true, fixtureId, enrollment: null,
    contact: { mobile: p.mobile, email: p.email }, assignments: assignments.map(a => ({ ...a, validFrom: new Date(start) })) } as Account;
}

export function cleanSlateRoster(now: Date) {
  // Retired roles (the jurisdiction reviewer, roles-simplify RS-6) need nobody; a holder already seeded keeps working.
  const roles = allRoles().filter(isMinistryRole);
  const missing = roles.filter(r => !isRetiredRole(r) && !ministry.some(p => p.role === r)), extra = ministry.filter(p => !roles.includes(p.role));
  if (missing.length || extra.length || new Set(ministry.map(p => p.role)).size !== ministry.length) throw Error('Ministry roster must name each Ministry role once: ' + [...missing, ...extra.map(p => p.role)].join(' '));
  const start = now.getTime();
  const users = [...ministry.map(p => person(p, [p.role], { institution: state }, start)), person(officer, [officer.role], { institution: temple.id, jurisdiction: temple.jurisdiction }, start, true)];
  if (new Set(users.map(u => u.id)).size !== users.length) throw Error('Duplicate login');
  const at = now.toISOString();
  const record = (seq: number): TempleRecord => ({
    id: temple.id, registryCode: registryCodeFor(state, seq), externalIds: [], name: temple.name, jurisdiction: temple.jurisdiction, stateScope: state,
    status: 'active', ticketing: { state: 'not_requested', kinds: [] }, version: 1, createdAt: at, updatedAt: at, origin: 'fixture',
    firstOfficer: users.at(-1)!.personId, synthetic: true, fixtureId,
  });
  return { users, officer: users.at(-1)!, record };
}

export type Seeded = { temple: TempleRecord; users: Account[] };
// Writes the roster into an empty people/temple space. Refuses if any account, credential, session or temple already exists.
export async function seedCleanSlate(db: Dbish, roster: ReturnType<typeof cleanSlateRoster>, passwordHash: string): Promise<Seeded> {
  for (const name of ['staff_accounts', 'staff_credentials', 'staff_sessions', 'temple_registry']) {
    if ((await db.collection(name).find({}).toArray()).length) throw Error('Existing data in ' + name + '. Nothing seeded.');
  }
  const counters = (await db.collection('temple_registry_counters').find({ _id: state }).toArray()) as (Document & { seq?: number })[];
  const seq = (counters[0]?.seq ?? 0) + 1;
  const record = roster.record(seq);
  if ((await db.collection('temple_registry').find({ registryCode: record.registryCode }).toArray()).length) throw Error('Registry code taken');
  if (counters.length) await db.collection('temple_registry_counters').updateMany({ _id: state }, { $set: { seq } });
  else await db.collection('temple_registry_counters').insertMany([{ _id: state, seq }]);
  await db.collection('temple_registry').insertMany([record as Document]);
  const summaries = await db.collection('ministry_temple_summary').find({ id: temple.id }).toArray();
  if (!summaries.length) await db.collection('ministry_temple_summary').insertMany([{ id: temple.id, institution: temple.id, name: temple.name,
    jurisdiction: temple.jurisdiction, stateScope: state, inspection: 'Current', exceptions: 0, synthetic: true, fixtureId }]);
  await db.collection('staff_accounts').insertMany(roster.users.map(u => ({ ...u })));
  await db.collection('staff_credentials').insertMany(roster.users.map(u => ({ accountId: u.id, login: u.staffLogin, passwordHash, synthetic: true })));
  return { temple: record, users: roster.users };
}

// Ten temple staff for Sri Vishnuvardhana Temple, added after the clean slate (Shashi, 2026-12-14). Together with the Executive Officer they
// hold every temple role, so each module has its people. Every grant is EO-final like the officer's: the EO decides, the others prepare.
// Requester and approver are always different people (access administrator vs EO and temple sponsor, accountant vs finance approver and
// auditor, procurement officer vs evaluation panel vs procurement sanctioner, works contractor vs works certifier, cashier vs ticketing supervisor).
export const templeStaff: { name: string; title: string; roles: string[] }[] = [
  { name: 'Sunil Acharya', title: 'Temple administrator', roles: ['appointed-administrator', 'grant-approver', 'procurement-sanctioner'] },
  { name: 'Vidya Rao', title: 'Operations supervisor', roles: ['ticketing-supervisor', 'module-supervisor', 'accommodation-supervisor', 'maintenance-supervisor'] },
  { name: 'Arun Poojary', title: 'Counter clerk', roles: ['cashier', 'helpdesk-operator'] },
  { name: 'Venkataramana Bhatta', title: 'Chief priest', roles: ['ritual-lead', 'ritual-worker', 'volunteer', 'committee-chair'] },
  { name: 'Shwetha Hegde', title: 'Accountant', roles: ['accountant', 'hundi-counter', 'committee-member'] },
  { name: 'Prakash Naik', title: 'Storekeeper and purchase officer', roles: ['asset-custodian', 'procurement-officer', 'vendor-roster-sponsor'] },
  { name: 'Kavya Gowda', title: 'Guest house and kitchen lead', roles: ['accommodation-worker', 'housekeeper', 'kitchen-lead', 'meal-worker'] },
  { name: 'Naveen Kamath', title: 'Staff access and grievances', roles: ['access-administrator', 'crowd-worker', 'gate-verifier', 'grievance-officer', 'auditor'] },
  { name: 'Sowmya Joshi', title: 'Finance approver and trustee', roles: ['finance-approver', 'works-certifier', 'asset-valuer', 'evaluation-panel-member', 'trustee'] },
  { name: 'Manoj Rai', title: 'Maintenance and works', roles: ['maintenance-worker', 'works-contractor', 'hundi-counter', 'evaluation-panel-member', 'gate-verifier', 'volunteer'] },
];

export function templeStaffRoster(now: Date): Account[] {
  const start = now.getTime(), place = { institution: temple.id, jurisdiction: temple.jurisdiction };
  const templeRoles = assignableRoles().filter(r => !isMinistryRole(r));
  const unknown = templeStaff.flatMap(p => p.roles).filter(r => !templeRoles.includes(r) || r === 'executive-officer');
  if (unknown.length) throw Error('Not a temple staff role: ' + unknown.join(' '));
  const held = new Set(['executive-officer', ...templeStaff.flatMap(p => p.roles)]);
  const missing = templeRoles.filter(r => !held.has(r));
  if (missing.length) throw Error('Temple roles with nobody: ' + missing.join(' '));
  return templeStaff.map((p, i) => person({ name: p.name, mobile: '90000' + String(20002 + i), email: p.name.toLowerCase().replace(/[^a-z]+/g, '.') + '@example.org' },
    p.roles, place, start, true));
}

// Adds the staff to the seeded temple. Refuses unless the temple and its Executive Officer exist and none of these logins does.
export async function addTempleStaff(db: Dbish, users: Account[], passwordHash: string): Promise<Account[]> {
  if (!(await db.collection('temple_registry').find({ id: temple.id }).toArray()).length) throw Error('Temple ' + temple.id + ' not found. Nothing added.');
  const officers = (await db.collection('staff_accounts').find({}).toArray()) as unknown as Account[];
  if (!officers.some(a => a.assignments?.some(x => x.institution === temple.id && x.role === 'executive-officer'))) throw Error('Temple has no Executive Officer. Nothing added.');
  const taken = officers.filter(a => users.some(u => u.id === a.id || u.staffLogin === a.staffLogin));
  if (taken.length) throw Error('Already exists: ' + taken.map(a => a.id).join(' ') + '. Nothing added.');
  await db.collection('staff_accounts').insertMany(users.map(u => ({ ...u })));
  await db.collection('staff_credentials').insertMany(users.map(u => ({ accountId: u.id, login: u.staffLogin, passwordHash, synthetic: true })));
  return users;
}

// Second batch (Shashi, 2026-12-15: "add 5 more workers if that helps the testing"): people whose absence blocked a second-person step.
// A second auditor (one auditor's own objections are closed by another), a second asset custodian (heritage custody after intake),
// a second help-desk operator (lost-and-found second-person steps) and a third parishat member at the Ministry (advice quorum of 3).
export const moreStaff: { name: string; title: string; roles: string[]; ministry?: true; mobile: string }[] = [
  { name: 'Meera Kini', title: 'Internal auditor', roles: ['auditor', 'volunteer'], mobile: '9000020012' },
  { name: 'Ganesh Shanbhag', title: 'Assistant storekeeper', roles: ['asset-custodian', 'crowd-worker'], mobile: '9000020013' },
  { name: 'Usha Karanth', title: 'Help desk and lost-and-found', roles: ['helpdesk-operator', 'grievance-officer'], mobile: '9000020014' },
  { name: 'Raghu Desai', title: 'District parishat member (dist-1, dist-2)', roles: ['district-parishat-member'], ministry: true, mobile: '9000010017' },
];

export function moreStaffRoster(now: Date): Account[] {
  const start = now.getTime();
  return moreStaff.map(p => {
    if (p.roles.some(r => !allRoles().includes(r) || isMinistryRole(r) !== !!p.ministry || r === 'executive-officer')) throw Error('Wrong workspace for ' + p.name);
    const contact = { name: p.name, mobile: p.mobile, email: p.name.toLowerCase().replace(/[^a-z]+/g, '.') + '@example.org' };
    return p.ministry ? person(contact, p.roles, { institution: state }, start)
      : person(contact, p.roles, { institution: temple.id, jurisdiction: temple.jurisdiction }, start, true);
  });
}

// Roles and approvals simplification (Shashi, 2026-12-14): re-issues the temple assignments of the EO and every staff member above from the
// current templates (retired roles dropped, moved powers added, synthetic authority instruments for the decisions each now holds). Grants
// never widen by themselves, so a stack seeded before the change needs this once. Touches only this temple's assignments of these
// logins; Ministry seats, credentials and other temples are unchanged. Existing sessions of these people are ended.
export async function reissueTempleStaff(db: Dbish, now: Date): Promise<{ login: string; roles: string[] }[]> {
  const place = { institution: temple.id, jurisdiction: temple.jurisdiction }, start = now.getTime();
  const fresh = [person(officer, [officer.role], place, start, true), ...templeStaffRoster(now),
    ...moreStaffRoster(now).filter(u => u.assignments.every(a => a.institution === temple.id))];
  const accounts = db.collection('staff_accounts');
  const out: { login: string; roles: string[] }[] = [];
  for (const u of fresh) {
    const [current] = (await accounts.find({ id: u.id }).toArray()) as unknown as Account[];
    if (!current) throw Error(u.id + ' not found. Run add-temple-staff.command (and --second) first. Nothing else changed.');
  }
  for (const u of fresh) {
    const [current] = (await accounts.find({ id: u.id }).toArray()) as unknown as Account[];
    const assignments = [...current.assignments.filter(a => a.institution !== temple.id), ...u.assignments];
    // Bumping the session epoch ends this person's existing sessions (as src/mongo.ts endSessions does).
    await accounts.updateMany({ id: u.id }, { $set: { assignments }, $inc: { sessionEpoch: 1 } });
    out.push({ login: u.staffLogin!, roles: [...new Set(u.assignments.map(a => a.role))] });
  }
  return out;
}
