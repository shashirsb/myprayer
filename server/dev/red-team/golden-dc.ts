// Red Team Phase 0: the Golden DC. Exactly one Ministry person, the District Commissioner of Mysuru (the sole-officer seat,
// role "deputy-commissioner"), seeded straight into an EMPTY Red Team database. No temples, no Executive Officers, no workers,
// no demo fixtures: everything else must come through the product's own workflows in Phase 1.
// The person, mobile number and mail domain are fictitious (9000 0xxxxx is unallocated; example.org is reserved). The seat is a
// genuine business role under the normal authorisation engine, not a development superuser. The enrolment is an opaque synthetic
// reference (no face data exists in this stack; the local fixture verifier accepts a live camera session) so password sign-in works.
import type { Db } from 'mongodb';
import { hashStaffPassword, passwordMatches } from '../../src/credentials.ts';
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

// What the database holds, as far as the seed cares. Pure, so it can be tested without a database.
export type SeedState = { accounts: string[]; credentials: string[]; temples: number; seedEvent: boolean };
export type SeedPlan = 'initialise' | 'restart';
// Initialise: a genuinely empty environment gets the Golden DC. Restart: the Golden DC, his credential and the seed audit event are all
// there, so nothing is written (every other person, temple and record is kept). Anything else is partial or unrecognised: refuse and say what to do.
export function seedPlan(state: SeedState): SeedPlan {
  const empty = !state.accounts.length && !state.credentials.length && !state.temples && !state.seedEvent;
  if (empty) return 'initialise';
  const dc = goldenDc.login;
  if (state.accounts.includes(dc) && state.credentials.includes(dc) && state.seedEvent) return 'restart';
  const missing = [!state.accounts.includes(dc) && 'the Golden DC account', !state.credentials.includes(dc) && 'his credential', !state.seedEvent && 'the seed audit event'].filter(Boolean).join(', ');
  throw new Error('Red Team database is in an unrecognised or partial state (missing: ' + missing + '; accounts ' + state.accounts.length + ', temples ' + state.temples +
    '). Nothing was changed. If this data is disposable, run red-team/reset.sh and then red-team/start.sh; otherwise restore it from a backup.');
}

export async function seedGoldenDc(db: Db, _env: Record<string, string | undefined>, password: string) {
  const evidence = await mongoEvidence(db);
  const state: SeedState = {
    accounts: (await db.collection('staff_accounts').find({}, { projection: { id: 1 } }).toArray()).map(d => String(d.id)),
    credentials: (await db.collection('staff_credentials').find({}, { projection: { login: 1 } }).toArray()).map(d => String(d.login)),
    temples: await db.collection('temple_registry').countDocuments({}),
    seedEvent: !!(await evidence.has?.('redteam.golden_dc.seeded', goldenDc.login)),
  };
  const plan = seedPlan(state);
  if (plan === 'restart') {
    // Restart keeps everything as it is: no overwrite of the account, no new authority instruments, no second audit event.
    const stored = await db.collection('staff_credentials').findOne({ login: goldenDc.login }, { projection: { passwordHash: 1 } });
    if (!stored || !(await passwordMatches(password, String(stored.passwordHash)))) console.warn('Red Team: red-team/.local/login-password does not match the stored Golden DC password; the stored password was left unchanged.');
    return { plan, accounts: state.accounts.length, temples: state.temples };
  }
  const now = new Date();
  const account = goldenDcAccount(now);
  await db.collection('staff_accounts').insertOne({ ...account } as never);
  await db.collection('staff_credentials').insertOne({ accountId: account.id, login: goldenDc.login, passwordHash: await hashStaffPassword(password), synthetic: true } as never);
  await evidence.append({ actor: 'redteam-seed', actorType: 'service', action: 'redteam.golden_dc.seeded', outcome: 'allowed', role: goldenDc.role,
    institution: redTeamState, jurisdiction: redTeamDistrict, record: goldenDc.login, correlation: goldenDc.login, policyVersion: 'redteam-phase0', at: now,
    detail: { reason: 'Phase 0 backend seed of the only Ministry officer; synthetic', baseline: '31287e7' } });
  return { plan, accounts: 1, temples: 0 };
}
