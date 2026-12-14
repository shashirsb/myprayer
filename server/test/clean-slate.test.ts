import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fake-db.ts';
import { cleanSlateRoster, seedCleanSlate, temple } from '../dev/clean-slate.ts';
import { allRoles, assignableRoles, isMinistryRole, roleTemplate } from '../src/roles.ts';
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

test('templeStaffRoster adds ten people who, with the EO, hold every temple role with requester and approver apart', async () => {
  const { templeStaff, templeStaffRoster } = await import('../dev/clean-slate.ts');
  const staff = templeStaffRoster(now), { users } = cleanSlateRoster(now);
  assert.equal(staff.length, 10);
  assert.equal(new Set([...users, ...staff].map(u => u.staffLogin)).size, users.length + 10);
  const held = new Set(['executive-officer', ...staff.flatMap(u => u.assignments.map(a => a.role))]);
  // Every role still offered has someone; the retired ones (roles-simplify) need nobody.
  assert.deepEqual(assignableRoles().filter(r => !isMinistryRole(r) && !held.has(r)), []);
  assert.ok(allRoles().length > assignableRoles().length);
  for (const [i, u] of staff.entries()) {
    assert.match(u.staffLogin!, /^syn-[a-z-]+$/);
    assert.ok(looksSynthetic(u) && u.contact?.mobile?.match(/^9000020\d{3}$/) && u.contact.email?.endsWith('@example.org'), u.id);
    assert.deepEqual(u.assignments.map(a => a.role), templeStaff[i].roles);
    assert.ok(u.assignments.every(a => a.institution === temple.id && a.jurisdiction === temple.jurisdiction && a.eoFinal === true), u.id);
    assert.ok(!u.assignments.some(a => a.role === 'executive-officer'));
  }
  const who = (role: string) => staff.filter(u => u.assignments.some(a => a.role === role)).map(u => u.id);
  for (const [a, b] of [['accountant', 'finance-approver'], ['accountant', 'auditor'], ['cashier', 'ticketing-supervisor'],
    ['procurement-officer', 'evaluation-panel-member'], ['procurement-officer', 'procurement-sanctioner'], ['evaluation-panel-member', 'procurement-sanctioner'],
    ['works-contractor', 'works-certifier'], ['maintenance-worker', 'maintenance-supervisor'], ['accommodation-worker', 'accommodation-supervisor'],
    ['helpdesk-operator', 'grievance-officer'], ['committee-chair', 'committee-member'], ['committee-chair', 'trustee']])
    assert.ok(who(a).every(x => !who(b).includes(x)), a + ' / ' + b);
  assert.ok(who('hundi-counter').length >= 2 && who('evaluation-panel-member').length >= 2);
});

test('addTempleStaff needs the seeded temple and its EO, and refuses a second run', async () => {
  const { addTempleStaff, templeStaffRoster } = await import('../dev/clean-slate.ts');
  const empty = fakeDb();
  await assert.rejects(addTempleStaff(empty, templeStaffRoster(now), 'hash'), /not found/);
  const db = fakeDb();
  await seedCleanSlate(db, cleanSlateRoster(now), 'hash');
  const before = (await db.collection('staff_accounts').find({}).toArray()).length;
  await addTempleStaff(db, templeStaffRoster(now), 'hash');
  assert.equal((await db.collection('staff_accounts').find({}).toArray()).length, before + 10);
  assert.equal((await db.collection('staff_credentials').find({}).toArray()).length, before + 10);
  await assert.rejects(addTempleStaff(db, templeStaffRoster(now), 'hash'), /Already exists/);
  assert.equal((await db.collection('staff_accounts').find({}).toArray()).length, before + 10);
});

test('moreStaffRoster adds a second auditor, custodian and help-desk operator, and a third parishat member', async () => {
  const { moreStaffRoster, templeStaffRoster, addTempleStaff } = await import('../dev/clean-slate.ts');
  const first = templeStaffRoster(now), more = moreStaffRoster(now), { users } = cleanSlateRoster(now);
  const all = [...users, ...first, ...more];
  assert.equal(new Set(all.map(u => u.staffLogin)).size, all.length);
  const count = (role: string) => all.filter(u => u.assignments.some(a => a.role === role)).length;
  for (const role of ['auditor', 'asset-custodian', 'helpdesk-operator']) assert.ok(count(role) >= 2, role);
  assert.equal(count('state-parishat-member') + count('district-parishat-member'), 3);
  const desai = more.find(u => u.staffLogin === 'syn-raghu-desai')!;
  assert.deepEqual(desai.assignments.map(a => [a.institution, a.jurisdiction, a.eoFinal]), [['syn-state', 'syn-dist-1', undefined], ['syn-state', 'syn-dist-2', undefined]]);
  for (const u of more.filter(u => u !== desai)) assert.ok(u.assignments.every(a => a.institution === temple.id && a.eoFinal === true), u.id);
  const db = fakeDb();
  await seedCleanSlate(db, cleanSlateRoster(now), 'hash');
  await addTempleStaff(db, first, 'hash');
  await addTempleStaff(db, more, 'hash');
  assert.equal((await db.collection('staff_accounts').find({}).toArray()).length, all.length);
  await assert.rejects(addTempleStaff(db, more, 'hash'), /Already exists/);
});

test('reissueTempleStaff replaces this temple\'s grants with the current templates and needs every person to exist', async () => {
  const { addTempleStaff, templeStaffRoster, moreStaffRoster, reissueTempleStaff } = await import('../dev/clean-slate.ts');
  const db = fakeDb();
  await seedCleanSlate(db, cleanSlateRoster(now), 'hash');
  await addTempleStaff(db, templeStaffRoster(now), 'hash');
  await assert.rejects(reissueTempleStaff(db, now), /not found/, 'the second batch is missing');
  await addTempleStaff(db, moreStaffRoster(now), 'hash');
  // Simulate a stack seeded before the change: Arun still holds the retired print operator role.
  const accounts = db.collection('staff_accounts');
  const [arun] = await accounts.find({ id: 'syn-arun-poojary' }).toArray() as unknown as { assignments: { role: string }[] }[];
  await accounts.updateMany({ id: 'syn-arun-poojary' }, { $set: { assignments: [...arun.assignments, { ...arun.assignments[0], id: 'old', role: 'print-operator' }] } });
  const done = await reissueTempleStaff(db, now);
  assert.equal(done.length, 14);
  const after = (id: string) => accounts.find({ id }).toArray().then(r => (r[0] as unknown as { assignments: { role: string; permissions: string[]; institution: string }[] }).assignments);
  assert.deepEqual((await after('syn-arun-poojary')).map(a => a.role), ['cashier', 'helpdesk-operator']);
  assert.ok((await after('syn-arun-poojary'))[0].permissions.includes('donation.receipt.issue'));
  assert.ok((await after('syn-vidya-rao')).find(a => a.role === 'ticketing-supervisor')!.permissions.includes('device.register'));
  assert.ok((await after('syn-naveen-kamath')).find(a => a.role === 'access-administrator')!.permissions.includes('roster.confirm'));
  assert.ok((await after('syn-sunil-acharya')).find(a => a.role === 'procurement-sanctioner')!.permissions.includes('tender.award'));
  assert.ok((await after('syn-sunil-acharya')).find(a => a.role === 'appointed-administrator')!.permissions.includes('verify.refunds'));
  assert.deepEqual([...(await after('syn-rajesh-hebbar'))[0].permissions].sort(), [...roleTemplate('executive-officer', true)].sort());
  // The Ministry parishat member of the second batch is not touched.
  assert.ok((await after('syn-raghu-desai')).every(a => a.institution !== temple.id));
});
