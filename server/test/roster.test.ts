// Synthetic roster evidence: the super test user exercises every role through explicit selection and normal RBAC (no bypass),
// individual personas hit role and tenant boundaries, and approvals need a separate allowed actor.
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeAccess } from '../src/access.ts';
import type { Account, Attempt, Audit, Providers, Session, Store } from '../src/access.ts';
import { memoryEvidence } from '../src/evidence.ts';
import { allRoles, isAuthorityPermission, roleTemplate } from '../src/roles.ts';
import type { Assignment, Resource } from '../src/roles.ts';
import { buildRoster, placesFor, superAccountId, temples as temples_ } from '../dev/roster.ts';
import { resetSynthetic, seedSynthetic } from '../dev/seed.ts';
import { looksSynthetic } from '../src/fixture.ts';
import { fakeDb } from './fake-db.ts';

const roster = buildRoster();
const accounts = new Map<string, Account>([[roster.superUser.id, roster.superUser], ...roster.personas.map(p => [p.account.id, p.account] as const)]);

function harness() {
  const sessions = new Map<string, Session>(); const attempts = new Map<string, Attempt>(); const audit: Audit[] = [];
  const store: Store = {
    account: async id => accounts.get(id) ?? null, async newAttempt(a) { attempts.set(a.key, a); return true; }, async consumeAttempt() { return null; },
    async newSession(s) { sessions.set(s.key, s); }, async session(k, d) { const v = sessions.get(k); return v && v.expiresAt > d ? v : null; },
    async rotateSession(k, s) { const v = sessions.get(k); if (!v) return false; sessions.delete(k); sessions.set(s.key, { ...v, ...s }); return true; },
    async deleteSession(k) { sessions.delete(k); }, async audit(e) { audit.push(e); },
  };
  const evidence = memoryEvidence();
  const providers = {} as Providers;
  const access = makeAccess(store, providers, true, () => new Date(), evidence, { devShortcut: true });
  let n = 0;
  const signIn = (accountId: string) => access.devSession(async () => ({ accountId, method: 'password' as const, receipt: 'r' + n++, authenticatedAt: new Date() })).then(r => r.session);
  return { access, evidence, signIn };
}
const resourceFor = (a: Assignment, extra: Partial<Resource> = {}): Resource => ({
  institution: a.institution, jurisdiction: a.jurisdiction, station: a.station, caseId: a.caseId, workOrderId: a.workOrderId, ...extra,
});
const outsideTenant = (a: Assignment): Resource => ({ ...resourceFor(a), institution: a.institution === 'syn-temple-c' ? 'syn-temple-a' : 'syn-temple-c', jurisdiction: a.jurisdiction === 'syn-dist-2' ? 'syn-dist-1' : 'syn-dist-2' });

test('the roster covers every supported role, with distinct requester personas for every approver role', () => {
  const roles = new Set(roster.personas.filter(p => p.kind === 'role').map(p => p.role));
  assert.deepEqual([...roles].sort(), allRoles().sort());
  const logins = roster.personas.map(p => p.login); assert.equal(new Set(logins).size, logins.length);
  const persons = new Set(roster.personas.map(p => p.account.personId)); assert.equal(persons.size, roster.personas.length);
  for (const p of roster.personas.filter(x => x.kind === 'role' && roleTemplate(x.role).some(isAuthorityPermission))) {
    const requester = roster.personas.find(r => r.kind === 'requester' && r.forRole === p.role);
    assert.ok(requester, p.role + ' has a requester persona'); assert.notEqual(requester.account.personId, p.account.personId);
  }
  for (const role of allRoles()) for (const place of placesFor(role)) assert.ok(roster.superUser.assignments.some(a => a.role === role && a.institution === place.institution && a.jurisdiction === place.jurisdiction), role);
  assert.ok(roster.personas.every(p => p.account.synthetic && !p.account.developmentTester && p.account.assignments.length === 1));
  assert.equal(roster.temples.length, temples_.length);
  assert.ok(roster.personas.every(p => looksSynthetic(p.account)) && looksSynthetic(roster.superUser));
});

test('super test user: no role at all until explicit selection; then every role works in its own scope and is denied outside it', async () => {
  const h = harness();
  const first = await h.signIn(superAccountId);
  await assert.rejects(h.access.authorize(first, 'ticket.issue', { institution: 'syn-temple-a', jurisdiction: 'syn-dist-1', station: 'syn-counter-01' }), { status: 403 });
  assert.equal((await h.access.profile(first)).active, null);
  let exercised = 0;
  let current = first;
  for (const assignment of roster.superUser.assignments) {
    const session = current = await h.access.select(current, assignment.id);
    const inside = resourceFor(assignment);
    for (const permission of assignment.permissions) {
      if (isAuthorityPermission(permission)) {
        // Approving something the same person started is refused even for the super user: there is no bypass.
        await assert.rejects(h.access.authorize(session, permission, { ...inside, initiatorPersonId: superAccountId, amountMinor: 100 }), { status: 403 }, assignment.id + ' ' + permission);
        await h.access.authorize(session, permission, { ...inside, initiatorPersonId: 'someone-else', amountMinor: 100 });
      } else await h.access.authorize(session, permission, inside);
      exercised++;
      await assert.rejects(h.access.authorize(session, permission, { ...outsideTenant(assignment), initiatorPersonId: 'someone-else' }), { status: 403 }, assignment.id + ' outside tenant ' + permission);
    }
    // A permission the selected role does not hold is denied even though the same person holds it under another assignment.
    const foreign = allRoles().map(r => roleTemplate(r).find(p => !assignment.permissions.includes(p))).find(Boolean)!;
    await assert.rejects(h.access.authorize(session, foreign, inside), { status: 403 });
  }
  assert.ok(exercised > 150, 'exercised ' + exercised);
  // The synthetic actor is recorded separately from the selected role and scope.
  const events = await h.evidence.all();
  const allowed = events.filter(e => e.action.startsWith('authorize:') && e.outcome === 'allowed');
  assert.ok(allowed.length === exercised);
  assert.ok(allowed.every(e => e.actor === superAccountId && e.detail?.syntheticActor === true && e.role && e.assignmentId?.includes('@') && e.institution));
  assert.ok(new Set(allowed.map(e => e.role)).size === allRoles().length);
});

test('individual synthetic personas stay inside their own role and tenant', async () => {
  const h = harness();
  for (const persona of roster.personas) {
    const session = await h.signIn(persona.account.id);
    const [assignment] = persona.account.assignments;
    await assert.rejects(h.access.authorize(session, assignment.permissions[0], resourceFor(assignment)), { status: 403 });   // not selected yet
    const selected = await h.access.select(session, assignment.id);
    for (const permission of assignment.permissions) {
      if (isAuthorityPermission(permission)) {
        await h.access.authorize(selected, permission, { ...resourceFor(assignment), initiatorPersonId: 'another-person', amountMinor: 1000 });
        await assert.rejects(h.access.authorize(selected, permission, { ...resourceFor(assignment), initiatorPersonId: persona.account.personId, amountMinor: 1000 }), { status: 403 });   // own request
        await assert.rejects(h.access.authorize(selected, permission, { ...resourceFor(assignment), initiatorPersonId: 'another-person', amountMinor: 999_999_999 }), { status: 403 }); // over limit
      } else await h.access.authorize(selected, permission, resourceFor(assignment));
      await assert.rejects(h.access.authorize(selected, permission, { ...outsideTenant(assignment), initiatorPersonId: 'another-person' }), { status: 403 }, persona.login);
    }
    const other = allRoles().filter(r => r !== persona.role).flatMap(r => roleTemplate(r)).find(p => !assignment.permissions.includes(p))!;
    await assert.rejects(h.access.authorize(selected, other, resourceFor(assignment)), { status: 403 });
    await assert.rejects(h.access.select(selected, 'someone-elses-assignment'), { status: 403 });
  }
});

test('multi-person approvals: a request needs a different person holding the approver role, in scope, with a current instrument', async () => {
  const h = harness();
  let checked = 0;
  for (const approver of roster.personas.filter(p => p.kind === 'role' && roleTemplate(p.role).some(isAuthorityPermission))) {
    const requester = roster.personas.find(r => r.kind === 'requester' && r.forRole === approver.role)!;
    const [assignment] = approver.account.assignments;
    const permission = assignment.permissions.find(isAuthorityPermission)!;
    const resource = (initiator: string) => ({ ...resourceFor(assignment), initiatorPersonId: initiator, amountMinor: 500 });
    const a = await h.access.select(await h.signIn(approver.account.id), assignment.id);
    await h.access.authorize(a, permission, resource(requester.account.personId));                                                    // separate person: allowed
    await assert.rejects(h.access.authorize(a, permission, resource(approver.account.personId)), { status: 403 });                      // self-approval
    await assert.rejects(h.access.authorize(a, permission, { ...resource(requester.account.personId), institution: 'syn-temple-c', jurisdiction: 'syn-dist-2' }), { status: 403 }); // out of scope
    const r = await h.access.select(await h.signIn(requester.account.id), requester.account.assignments[0].id);
    // A requester whose role cannot approve is refused; same-role peers (e.g. two auditors) may approve each other's work, never their own.
    if (!requester.account.assignments[0].permissions.includes(permission)) await assert.rejects(h.access.authorize(r, permission, resource(approver.account.personId)), { status: 403 });
    else await assert.rejects(h.access.authorize(r, permission, resource(requester.account.personId)), { status: 403 });
    checked++;
  }
  assert.ok(checked >= 10, 'approver roles checked: ' + checked);
});

test('seeding is repeatable without duplicates, issues separate test-only credentials, and reset removes only synthetic data', async () => {
  const db = fakeDb();
  await db.collection('staff_accounts').replaceOne({ id: 'real-1' }, { id: 'real-1', personId: 'real-1', enabled: true, assignments: [] }, { upsert: true });
  await db.collection('ministry_temple_summary').replaceOne({ id: 'real-t' }, { id: 'real-t', name: 'Real', stateScope: 'ka' }, { upsert: true });
  const hash = async (p: string) => 'hash:' + p.length;
  const one = await seedSynthetic(db, { hash });
  const count = async (n: string) => (await db.collection(n).find({}).toArray()).length;
  const accountsAfter = await count('staff_accounts');
  assert.equal(accountsAfter, roster.personas.length + 1);
  const passwords = Object.values(one.issued);
  assert.equal(passwords.length, roster.personas.length); assert.equal(new Set(passwords).size, passwords.length);   // unique per persona
  assert.ok(passwords.every(p => p.length >= 15));
  const two = await seedSynthetic(db, { hash });
  assert.equal(Object.keys(two.issued).length, 0);                                    // existing credentials are kept, nothing duplicated
  assert.equal(await count('staff_accounts'), accountsAfter);
  assert.equal(await count('staff_credentials'), roster.personas.length);
  assert.equal(await count('ministry_temple_summary'), roster.temples.length + 1);
  const rotated = await seedSynthetic(db, { hash, rotate: true });
  assert.equal(Object.keys(rotated.issued).length, roster.personas.length);
  assert.notEqual(Object.values(rotated.issued)[0], passwords[0]);
  // Passwords are never stored in documents: only the (stubbed) hash.
  assert.ok(!JSON.stringify([...db.data.values()]).includes(passwords[0]));
  await resetSynthetic(db);
  assert.deepEqual((await db.collection('staff_accounts').find({}).toArray()).map(d => d.id), ['real-1']);
  assert.deepEqual((await db.collection('ministry_temple_summary').find({}).toArray()).map(d => d.id), ['real-t']);
  assert.equal(await count('staff_credentials'), 0);
  await resetSynthetic(db);                                                            // safe to repeat
});
