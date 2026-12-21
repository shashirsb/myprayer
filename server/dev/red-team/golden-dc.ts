// Red Team Phase 0: the Golden DC. Exactly one Ministry person, the District Commissioner of Mysuru (the sole-officer seat,
// role "deputy-commissioner"), seeded straight into an EMPTY Red Team database. No temples, no Executive Officers, no workers,
// no demo fixtures: everything else must come through the product's own workflows in Phase 1.
// The person, mobile number and mail domain are fictitious (9000 0xxxxx is unallocated; example.org is reserved). The seat is a
// genuine business role under the normal authorisation engine, not a development superuser. The enrolment is an opaque synthetic
// reference (no face data exists in this stack; the local fixture verifier accepts a live camera session) so password sign-in works.
import type { Db } from 'mongodb';
import { hashStaffPassword } from '../../src/credentials.ts';
import { mongoEvidence } from '../../src/evidence-mongo.ts';
import type { Account } from '../../src/access.ts';
import { assignmentFor, fixtureId } from '../roster.ts';

export const redTeamState = 'karnataka';
export const redTeamDistrict = 'mysuru';
export const goldenDc = { name: 'Girish Bhat', login: 'syn-girish-bhat', role: 'deputy-commissioner', mobile: '9000010099', email: 'girish.bhat@example.org' } as const;

export function goldenDcAccount(now: Date): Account {
  const start = now.getTime();
  // Authority instrument: explicitly synthetic (reference SYN-AUTH-...), five-year validity, decision limit from the roster's synthetic default.
  const assignment = { ...assignmentFor(goldenDc.role, { institution: redTeamState, jurisdiction: redTeamDistrict }, start), id: goldenDc.role + '@' + redTeamState + '@' + redTeamDistrict };
  return { id: goldenDc.login, personId: goldenDc.login, staffLogin: goldenDc.login, displayName: goldenDc.name, enabled: true, synthetic: true, fixtureId,
    enrollment: 'syn-enrollment-' + goldenDc.login, contact: { mobile: goldenDc.mobile, email: goldenDc.email }, designation: 'District Commissioner (DC)',
    avatar: 'avatar-girish-bhat', assignments: [{ ...assignment, validFrom: new Date(start) }] } as unknown as Account;
}

// Refuses to run unless the database holds no people and no temples at all, then writes the one account, its credential and one audit event.
export async function seedGoldenDc(db: Db, _env: Record<string, string | undefined>, password: string) {
  // A restart keeps the Golden DC and his sessions; anything else (another person, any temple) means the database is not clean.
  const other = { staff_accounts: { id: { $ne: goldenDc.login } }, staff_credentials: { login: { $ne: goldenDc.login } }, temple_registry: {}, ministry_temple_summary: {} } as const;
  for (const [name, filter] of Object.entries(other)) {
    if (await db.collection(name).countDocuments(filter, { limit: 1 })) throw new Error('Red Team database is not clean (' + name + '). Run the reset procedure in red-team/README.md.');
  }
  const now = new Date();
  const account = goldenDcAccount(now);
  const passwordHash = await hashStaffPassword(password);
  await db.collection('staff_accounts').replaceOne({ id: account.id }, { ...account } as never, { upsert: true });
  await db.collection('staff_credentials').replaceOne({ login: goldenDc.login }, { accountId: account.id, login: goldenDc.login, passwordHash, synthetic: true } as never, { upsert: true });
  const evidence = await mongoEvidence(db);
  if (!(await evidence.has?.('redteam.golden_dc.seeded', goldenDc.login))) {
    await evidence.append({ actor: 'redteam-seed', actorType: 'service', action: 'redteam.golden_dc.seeded', outcome: 'allowed', role: goldenDc.role,
      institution: redTeamState, jurisdiction: redTeamDistrict, record: goldenDc.login, correlation: goldenDc.login, policyVersion: 'redteam-phase0', at: now,
      detail: { reason: 'Phase 0 backend seed of the only Ministry officer; synthetic', baseline: '31287e7' } });
  }
  return { accounts: 1, temples: 0 };
}
