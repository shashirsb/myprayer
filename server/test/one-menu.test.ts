// OM-1 (Shashi 2026-12-19): no switching between jobs. A person's open seats at one place are joined: one menu, sign-in without a job
// picker, and each action is authorized as the one seat that may do it. Person checks, counters and other places stay apart. Synthetic, in-memory.
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeAccess, placePrimaries } from '../src/access.ts';
import type { Account, Assignment, Providers, Session, Store } from '../src/access.ts';
import { memoryEvidence } from '../src/evidence.ts';
import { roleDecision, withPlaceSeats, ownCase, caseRefs, grantedPermissions } from '../src/roles.ts';

const t0 = new Date('2026-12-19T10:00:00Z');
const day = 86_400_000;
const instrument = (permission: string) => ({ reference: 'ORDER-' + permission, permission, validFrom: new Date(t0.getTime() - day), validUntil: new Date(t0.getTime() + 60 * day) });
const asg = (id: string, role: string, institution: string, permissions: string[], extra: Partial<Assignment> = {}): Assignment =>
  ({ id, role, institution, jurisdiction: 'dist-1', permissions, validFrom: new Date(t0.getTime() - day), ...extra });
const person = (id: string, ...assignments: Assignment[]): Account => ({ id, personId: id, enabled: true, enrollment: null, synthetic: true, assignments });

function world(accounts: Account[], joinSeats?: boolean) {
  const byId = new Map(accounts.map(a => [a.id, a]));
  const sessions = new Map<string, Session>();
  const store: Store = {
    account: async id => byId.get(id) ?? null, async newAttempt() { return true; }, async consumeAttempt() { return null; },
    async newSession(s) { sessions.set(s.key, s); }, async session(k, d) { const v = sessions.get(k); return v && v.expiresAt > d ? v : null; },
    async rotateSession(k, s) { const v = sessions.get(k); if (!v) return false; sessions.delete(k); sessions.set(s.key, { ...v, ...s }); return true; },
    async deleteSession(k) { sessions.delete(k); }, async audit() {},
  };
  let n = 0;
  const evidence = memoryEvidence();
  const access = makeAccess(store, {} as Providers, true, () => t0, evidence, { devShortcut: true, newId: () => 'id' + (++n), ...(joinSeats === undefined ? {} : { joinSeats }) });
  const signIn = (accountId: string) => access.devSession(async () => ({ accountId, method: 'password' as const, receipt: 'r' + n++, authenticatedAt: t0 }));
  return { access, evidence, signIn };
}

// A cashier at counter 1 who also counts the hundi, and the temple administrator who also holds the finance approver job.
const cashier = () => person('anil', asg('c1', 'cashier', 'temple-a', ['ticket.issue', 'ticket.lookup'], { station: 'counter-1' }), asg('h1', 'hundi-counter', 'temple-a', ['hundi.count.record']));
const admin = () => person('lakshmi',
  asg('aa', 'appointed-administrator', 'temple-a', ['temple.operations.read']),
  asg('fa', 'finance-approver', 'temple-a', ['adjustment.approve', 'verify.refunds'], { authority: [instrument('adjustment.approve')] }),
  asg('au', 'auditor', 'temple-a', ['audit.read'], { caseId: 'case-1' }));

test('a person with several jobs at one temple signs in without a job picker and sees all of them joined', async () => {
  const w = world([cashier(), admin()]);
  const anil = await w.signIn('anil');
  assert.equal(anil.needsAssignment, false, 'one place: no picker');
  const p = await w.access.profile(anil.session);
  assert.equal(p.active?.id, 'c1', 'the counter seat is the main one, so the top bar names the counter');
  assert.deepEqual(p.active?.roles, ['cashier', 'hundi-counter']);
  assert.ok(p.active?.permissions.includes('ticket.issue') && p.active?.permissions.includes('hundi.count.record'), 'the menu is built from both jobs');
  assert.equal(p.joined, true);
  assert.equal(p.places.length, 1);
  const lakshmi = await w.access.profile((await w.signIn('lakshmi')).session);
  assert.equal(lakshmi.active?.id, 'aa', 'the appointed administrator seat leads when there is no EO or counter seat');
  assert.equal(lakshmi.active?.roles?.length, 3);
});

test('each action runs as the one seat that may do it; counters, temples and cases stay bound', async () => {
  const w = world([cashier(), admin()]);
  const { session } = await w.signIn('anil');
  assert.equal((await w.access.authorize(session, 'hundi.count.record', { institution: 'temple-a', jurisdiction: 'dist-1' })).assignment.role, 'hundi-counter');
  assert.equal((await w.access.authorize(session, 'ticket.issue', { institution: 'temple-a', jurisdiction: 'dist-1', station: 'counter-1' })).assignment.role, 'cashier');
  await assert.rejects(w.access.authorize(session, 'ticket.issue', { institution: 'temple-a', jurisdiction: 'dist-1', station: 'counter-2' }), { status: 403 });
  await assert.rejects(w.access.authorize(session, 'hundi.count.record', { institution: 'temple-b', jurisdiction: 'dist-1' }), { status: 403 });
  await assert.rejects(w.access.authorize(session, 'adjustment.approve', { institution: 'temple-a', jurisdiction: 'dist-1', initiatorPersonId: 'someone' }), { status: 403 }, 'a job the person does not hold');
  // The audit trail names the job that acted.
  const allowed = (await w.evidence.all()).filter(e => e.action === 'authorize:hundi.count.record' && e.outcome === 'allowed');
  assert.equal(allowed.at(-1)?.role, 'hundi-counter');
  const l = (await w.signIn('lakshmi')).session;
  assert.equal((await w.access.authorize(l, 'audit.read', { institution: 'temple-a', jurisdiction: 'dist-1', caseId: 'case-1' })).assignment.role, 'auditor');
  await assert.rejects(w.access.authorize(l, 'audit.read', { institution: 'temple-a', jurisdiction: 'dist-1', caseId: 'case-2' }), { status: 403 }, 'a case seat still acts only on its case');
});

test('person checks are unchanged: holding the approving job never lets someone decide their own request', async () => {
  const w = world([admin()]);
  const { session } = await w.signIn('lakshmi');
  const place = { institution: 'temple-a', jurisdiction: 'dist-1', amountMinor: 100 };
  assert.equal((await w.access.authorize(session, 'adjustment.approve', { ...place, initiatorPersonId: 'someone-else' })).assignment.role, 'finance-approver');
  await assert.rejects(w.access.authorize(session, 'adjustment.approve', { ...place, initiatorPersonId: 'lakshmi' }), { status: 403 });
  // Services check the working seat with roleDecision; it carries the other seats, under the same person rule.
  const { assignment } = await w.access.activeActor(session);
  assert.ok(roleDecision(assignment!, 'adjustment.approve', { ...place, initiatorPersonId: 'someone-else' }, 'lakshmi', t0));
  assert.equal(roleDecision(assignment!, 'adjustment.approve', { ...place, initiatorPersonId: 'lakshmi' }, 'lakshmi', t0), null);
  assert.equal(roleDecision(assignment!, 'adjustment.approve', { ...place, institution: 'temple-b', initiatorPersonId: 'someone-else' }, 'lakshmi', t0), null);
});

test('two counters, or a temple and the Ministry, are separate places: the person picks one and works there only', async () => {
  const twoCounters = person('bhagya', asg('b1', 'cashier', 'temple-a', ['ticket.issue'], { station: 'counter-1' }), asg('b2', 'cashier', 'temple-a', ['ticket.issue'], { station: 'counter-2' }),
    asg('bh', 'hundi-counter', 'temple-a', ['hundi.count.record']));
  const twoPlaces = person('girish', asg('g1', 'executive-officer', 'temple-a', ['temple.operations.read']), asg('g2', 'deputy-commissioner', 'state', ['oversight.jurisdiction.read']));
  assert.deepEqual(placePrimaries(twoCounters.assignments).map(a => a.id), ['b1', 'b2']);
  const w = world([twoCounters, twoPlaces]);
  const b = await w.signIn('bhagya');
  assert.equal(b.needsAssignment, true);
  const at1 = await w.access.select(b.session, 'b1');
  const p = await w.access.profile(at1);
  assert.deepEqual(p.seatIds, ['b1', 'bh'], 'the hundi job joins; the other counter does not');
  await assert.rejects(w.access.authorize(at1, 'ticket.issue', { institution: 'temple-a', jurisdiction: 'dist-1', station: 'counter-2' }), { status: 403 });
  assert.ok(await w.access.authorize(at1, 'hundi.count.record', { institution: 'temple-a', jurisdiction: 'dist-1' }));
  const g = await w.signIn('girish');
  assert.equal(g.needsAssignment, true);
  assert.equal((await w.access.profile(g.session)).active, null);
  await assert.rejects(w.access.authorize(g.session, 'temple.operations.read', { institution: 'temple-a', jurisdiction: 'dist-1' }), { status: 403 }, 'nothing before the place is chosen');
  const eo = await w.access.select(g.session, 'g1');
  assert.deepEqual((await w.access.profile(eo)).active?.roles, ['executive-officer'], 'the Ministry seat is another place');
});

test('test personas that stand for several people keep acting as one seat when joining is off', async () => {
  const w = world([cashier()], false);
  const { session, needsAssignment } = await w.signIn('anil');
  assert.equal(needsAssignment, true);
  const c1 = await w.access.select(session, 'c1');
  await assert.rejects(w.access.authorize(c1, 'hundi.count.record', { institution: 'temple-a', jurisdiction: 'dist-1' }), { status: 403 });
  assert.equal((await w.access.profile(c1)).joined, false);
});

test('a case seat keeps its own case when another job is the main one (committee chair next to a ritual job)', () => {
  const ritual = asg('rl', 'ritual-lead', 'temple-a', ['ritual.schedule.read']);
  const chair = asg('cc', 'committee-chair', 'temple-a', ['governance.case.read'], { caseId: 'GOV-1' });
  const joined = withPlaceSeats(ritual, [ritual, chair]);
  const place = { institution: 'temple-a', jurisdiction: 'dist-1' };
  assert.deepEqual(caseRefs(joined), ['GOV-1']);
  assert.equal(roleDecision(joined, 'governance.case.read', { ...place, caseId: joined.caseId }, 'gopal', t0), null, 'the main job carries no case: a plain read stays refused');
  assert.ok(roleDecision(joined, 'governance.case.read', { ...place, ...ownCase(joined) }, 'gopal', t0), 'read with my own case: the chair seat uses its docket');
  assert.equal(roleDecision(joined, 'governance.case.read', { ...place, caseId: 'GOV-2' }, 'gopal', t0), null, 'another docket stays refused');
  assert.equal(roleDecision(chair, 'governance.case.read', { ...place, ...ownCase(chair) }, 'gopal', t0) !== null, true, 'the chair alone: unchanged');
  assert.ok(grantedPermissions(joined).includes('governance.case.read'));
});
