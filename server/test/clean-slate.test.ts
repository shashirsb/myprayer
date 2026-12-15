import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fake-db.ts';
import { cleanSlateRoster, seedCleanSlate, temple } from '../dev/clean-slate.ts';
import { allRoles, isMinistryRole } from '../src/roles.ts';
import { looksSynthetic } from '../src/fixture.ts';

const now = new Date('2026-12-14T17:00:00Z');

test('cleanSlateRoster names one Ministry person per Ministry role and one Executive Officer', () => {
  const { users, officer } = cleanSlateRoster(now);
  const ministryRoles = allRoles().filter(isMinistryRole);
  assert.equal(users.length, ministryRoles.length + 1);
  for (const role of ministryRoles) assert.equal(users.filter(u => u.assignments.some(a => a.role === role)).length, 1, role);
  assert.deepEqual([...new Set(users.flatMap(u => u.assignments.map(a => a.role)))].sort(), [...ministryRoles, 'executive-officer'].sort());
  assert.equal(new Set(users.map(u => u.staffLogin)).size, users.length);
  for (const u of users) {
    assert.match(u.staffLogin!, /^syn-[a-z-]+$/);
    assert.ok(looksSynthetic(u), u.id);
    assert.ok(u.displayName && u.contact?.mobile && u.contact.email?.endsWith('@example.org'), u.id);
  }
  assert.equal(officer.assignments.length, 1);
  assert.equal(officer.assignments[0].institution, temple.id);
  assert.equal(officer.assignments[0].eoFinal, true);
  const approver = users.find(u => u.assignments.some(a => a.role === 'registry-approver'))!;
  assert.deepEqual(approver.assignments.map(a => a.jurisdiction), ['syn-dist-1', 'syn-dist-2']);
});

test('seedCleanSlate writes the temple, the people and their credentials, and refuses a second run', async () => {
  const db = fakeDb();
  await db.collection('temple_registry_counters').insertMany([{ _id: 'syn-state', seq: 2 }]);
  const roster = cleanSlateRoster(now);
  const seeded = await seedCleanSlate(db, roster, 'hash');
  assert.equal(seeded.temple.registryCode, 'TR-SYN-STATE-000003');
  assert.equal(seeded.temple.firstOfficer, roster.officer.personId);
  assert.equal(seeded.temple.ticketing.state, 'not_requested');
  assert.deepEqual(await db.collection('temple_registry_counters').find({}).toArray(), [{ _id: 'syn-state', seq: 3 }]);
  assert.equal((await db.collection('temple_registry').find({}).toArray()).length, 1);
  assert.equal((await db.collection('ministry_temple_summary').find({ id: temple.id }).toArray()).length, 1);
  assert.equal((await db.collection('staff_accounts').find({}).toArray()).length, roster.users.length);
  const credentials = await db.collection('staff_credentials').find({}).toArray() as { login: string; passwordHash: string }[];
  assert.deepEqual(credentials.map(c => c.login).sort(), roster.users.map(u => u.staffLogin).sort());
  assert.ok(credentials.every(c => c.passwordHash === 'hash'));
  await assert.rejects(seedCleanSlate(db, roster, 'hash'), /Existing data in staff_accounts/);
});

test('seedCleanSlate refuses while a temple still exists', async () => {
  const db = fakeDb();
  await db.collection('temple_registry').insertMany([{ id: 'syn-temple-a', synthetic: true }]);
  await assert.rejects(seedCleanSlate(db, cleanSlateRoster(now), 'hash'), /Existing data in temple_registry/);
  assert.equal((await db.collection('staff_accounts').find({}).toArray()).length, 0);
});
