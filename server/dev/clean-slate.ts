// Clean-slate roster for the laptop stack after the Karnataka temples and Ministry users were removed: one Ministry person per
// Ministry role at the synthetic state, and one new temple with only its Executive Officer. Every record is a synthetic fixture.
import type { Document } from 'mongodb';
import type { Dbish } from '../src/fixture.ts';
import type { Account } from '../src/access.ts';
import { allRoles, isMinistryRole } from '../src/roles.ts';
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

export function cleanSlateRoster(now: Date) {
  const roles = allRoles().filter(isMinistryRole);
  const missing = roles.filter(r => !ministry.some(p => p.role === r)), extra = ministry.filter(p => !roles.includes(p.role));
  if (missing.length || extra.length || new Set(ministry.map(p => p.role)).size !== ministry.length) throw Error('Ministry roster must name each Ministry role once: ' + [...missing, ...extra.map(p => p.role)].join(' '));
  const start = now.getTime();
  const login = (p: Person) => 'syn-' + p.name.toLowerCase().replace(/[^a-z]+/g, '-');
  const person = (p: Person, place: { institution: string; jurisdiction?: string }, eoFinal = false): Account => {
    const staffLogin = login(p);
    const base = assignmentFor(p.role, place, start + 86_400_000, eoFinal);
    const assignments = jurisdictional(base) && place.institution === state
      // Rule SA-1 (proposed, awaiting the department): a district officer's synthetic first-hire instrument covers its own district only.
      ? districts.map(jurisdiction => ({ ...base, jurisdiction, id: base.id + '@' + jurisdiction,
          ...(base.authority ? { authority: base.authority.map(g => g.permission === 'staff.assignment.approve' ? { ...g, jurisdictions: [jurisdiction] } : g) } : {}) }))
      : [base];
    return { id: staffLogin, personId: staffLogin, staffLogin, displayName: p.name, enabled: true, synthetic: true, fixtureId, enrollment: null,
      contact: { mobile: p.mobile, email: p.email }, assignments: assignments.map(a => ({ ...a, validFrom: new Date(start) })) } as Account;
  };
  const users = [...ministry.map(p => person(p, { institution: state })), person(officer, { institution: temple.id, jurisdiction: temple.jurisdiction }, true)];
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
