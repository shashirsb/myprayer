// One approval line (AL-1) and module approvers (AL-2), owner's decisions 2026-12-15, and the Sri Vishnu Sagara laptop roster that uses them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { forLine, sameLevelChecksOff, singleLine } from '../src/approval-line.ts';
import { makeAccess } from '../src/access.ts';
import type { Account, Assignment, Providers, Session, Store } from '../src/access.ts';
import { memoryEvidence } from '../src/evidence.ts';
import { moduleFor, modulesOfAction } from '../src/module-approvers.ts';
import { grantedPermissions, roleDecision, roleTemplate } from '../src/roles.ts';
import { administrator, contractors, officer, seedVishnuSagara, temple, vishnuSagaraRoster, workers } from '../dev/vishnu-sagara.ts';
import { looksSynthetic } from '../src/fixture.ts';
import { fakeDb } from './fake-db.ts';

const now = new Date('2026-12-15T08:00:00Z');
const day = 86_400_000;

test('one approval line turns off same-level second checks only, on a copy, for opted-in temples', () => {
  const effective = { settings: { reviewerDiffersFromDrafter: true, verifierIndependent: true, closureSecondPerson: true, minPanelAtOpening: 3, adviceQuorum: 3, quorumPercent: 50, maxBids: 9 } };
  assert.equal(forLine(effective, { approvalLine: undefined }), effective, 'a temple that has not chosen it keeps every check');
  const line = forLine(effective, { approvalLine: 'single' });
  assert.deepEqual(line.settings, { reviewerDiffersFromDrafter: false, verifierIndependent: false, closureSecondPerson: false, minPanelAtOpening: 1, adviceQuorum: 3, quorumPercent: 50, maxBids: 9 });
  assert.deepEqual(line.relaxed?.sort(), ['closureSecondPerson', 'minPanelAtOpening', 'reviewerDiffersFromDrafter', 'verifierIndependent']);
  assert.equal(effective.settings.reviewerDiffersFromDrafter, true, 'the stored rule is unchanged');
  assert.deepEqual(sameLevelChecksOff({ noticeIndependentPublish: true, x: true }), ['noticeIndependentPublish']);
  assert.equal(singleLine({ approvalLine: 'single' }), true);
});

test('one approval line: the EO signs tender awards and closes audit findings; others lose those decisions; case work needs no case binding', () => {
  assert.ok(roleTemplate('executive-officer', true, true).includes('tender.award'));
  assert.ok(roleTemplate('executive-officer', true, true).includes('audit.finding.close'));
  assert.ok(!roleTemplate('executive-officer', true).includes('tender.award'), 'other EO-final temples are unchanged');
  assert.ok(!roleTemplate('procurement-sanctioner', true, true).includes('tender.award'));
  assert.ok(!roleTemplate('auditor', true, true).includes('audit.finding.close'));
  const asg = (role: string, singleLine: boolean): Assignment => ({ id: role, role, institution: 'syn-t', jurisdiction: 'syn-dist-1', eoFinal: true, singleLine,
    permissions: [...roleTemplate(role, true, singleLine)], validFrom: new Date(now.getTime() - day),
    authority: roleTemplate(role, true, singleLine).filter(p => ['tender.award', 'audit.finding.close'].includes(p)).map(permission => ({ permission, reference: 'SYN', validFrom: new Date(now.getTime() - day), validUntil: new Date(now.getTime() + day) })) });
  const place = { institution: 'syn-t', jurisdiction: 'syn-dist-1', caseId: 'TND-1', initiatorPersonId: 'admin', amountMinor: 0 };
  assert.ok(roleDecision(asg('executive-officer', true), 'tender.award', place, 'eo', now));
  assert.equal(roleDecision(asg('executive-officer', true), 'tender.award', { ...place, initiatorPersonId: 'eo' }, 'eo', now), null, 'never on their own request');
  assert.ok(roleDecision(asg('evaluation-panel-member', true), 'tender.evaluate', place, 'admin', now), 'no case binding needed at a one-line temple');
  assert.equal(roleDecision(asg('evaluation-panel-member', false), 'tender.evaluate', place, 'admin', now), null, 'elsewhere the panel is bound to its tender');
  assert.equal(roleDecision(asg('evaluation-panel-member', true), 'tender.evaluate', { ...place, institution: 'other' }, 'admin', now), null);
});

test('module approvers: a module-limited acting assignment decides only that module\'s operations', () => {
  assert.deepEqual(modulesOfAction('hospitality.rate.decide'), ['accommodation', 'prasada']);
  assert.equal(moduleFor('hospitality.rate.decide', { modules: ['prasada'] }), 'prasada');
  assert.equal(moduleFor('contract-labour.budget.decide'), 'governance');
  const handed: Assignment = { id: 'delegated:1', role: 'executive-officer', institution: 'syn-t', eoFinal: true, modules: ['accommodation'], permissions: ['tariff.approve'],
    validFrom: new Date(now.getTime() - day), authority: [{ permission: 'tariff.approve', reference: 'ORD', validFrom: new Date(now.getTime() - day), validUntil: new Date(now.getTime() + day) }] };
  const rate = { institution: 'syn-t', initiatorPersonId: 'admin', amountMinor: 100 };
  assert.ok(roleDecision(handed, 'tariff.approve', { ...rate, module: 'accommodation' }, 'acc-admin', now));
  assert.equal(roleDecision(handed, 'tariff.approve', { ...rate, module: 'ticketing' }, 'acc-admin', now), null, 'not another module');
  assert.equal(roleDecision(handed, 'tariff.approve', rate, 'acc-admin', now), null, 'a check that names no module is outside the handover');
  assert.ok(roleDecision({ ...handed, modules: undefined }, 'tariff.approve', rate, 'eo', now), 'the EO\'s own assignment is not limited');
});

test('module approvers: the EO hands one module\'s decisions to an administrator and can take them back; nothing else is handed over', async () => {
  const instrument = (permission: string) => ({ reference: 'ORDER-EO', permission, validFrom: new Date(now.getTime() - day), validUntil: new Date(now.getTime() + 300 * day), delegable: true });
  const eo: Account = { id: 'eo', personId: 'eo', enabled: true, enrollment: null, synthetic: true, assignments: [{ id: 'eo@t', role: 'executive-officer', institution: 't', eoFinal: true,
    permissions: ['tariff.approve', 'refund.approve', 'staff.assignment.approve'], validFrom: new Date(now.getTime() - day), validUntil: new Date(now.getTime() + 300 * day),
    authority: ['tariff.approve', 'refund.approve', 'staff.assignment.approve'].map(instrument) }] };
  const admin: Account = { id: 'adm', personId: 'adm', enabled: true, enrollment: null, synthetic: true, assignments: [{ id: 'adm@t', role: 'module-supervisor', institution: 't', permissions: ['module.tasks.read'], validFrom: new Date(now.getTime() - day) }] };
  const byId = new Map([eo, admin].map(a => [a.id, a]));
  const sessions = new Map<string, Session>();
  const store: Store = {
    account: async id => byId.get(id) ?? null, async newAttempt() { return true; }, async consumeAttempt() { return null; },
    async newSession(s) { sessions.set(s.key, s); }, async session(k, d) { const v = sessions.get(k); return v && v.expiresAt > d ? v : null; },
    async rotateSession(k, s) { const v = sessions.get(k); if (!v) return false; sessions.delete(k); sessions.set(s.key, { ...v, ...s }); return true; },
    async deleteSession(k) { sessions.delete(k); }, async audit() {},
    async endSessions(id) { const a = byId.get(id); if (!a) return false; a.sessionEpoch = (a.sessionEpoch ?? 0) + 1; return true; },
    async addAssignment(id, assignment) { byId.get(id)?.assignments.push(assignment); return byId.has(id); },
    async revokeAssignment(id, aid) { const a = byId.get(id)?.assignments.find(x => x.id === aid); if (a) a.revoked = true; return !!a; },
  };
  let n = 0;
  const access = makeAccess(store, {} as Providers, true, () => now, memoryEvidence(), { devShortcut: true, newId: () => 'id' + (++n) });
  const signIn = async (accountId: string, assignmentId: string) => {
    const { session } = await access.devSession(async () => ({ accountId, method: 'password' as const, receipt: 'r' + n++, authenticatedAt: now }));
    return access.select(session, assignmentId);
  };
  const eoSession = await signIn('eo', 'eo@t');
  const req = (extra: Record<string, unknown> = {}) => ({ toAccountId: 'adm', permissions: ['tariff.approve', 'refund.approve'], validUntil: new Date(now.getTime() + 30 * day), instrument: 'EO order 7/2026', reason: 'Covering the module while the EO is away', modules: ['accommodation'], ...extra });
  await assert.rejects(access.delegate(eoSession, req({ modules: ['nowhere'] })), { status: 400 });
  await assert.rejects(access.delegate(eoSession, req({ permissions: ['staff.assignment.approve'] })), { status: 403 }, 'staff grants stay with the EO');
  const { assignmentId } = await access.delegate(eoSession, req());
  const acting = byId.get('adm')!.assignments.find(a => a.id === assignmentId)!;
  assert.deepEqual(acting.modules, ['accommodation']);
  assert.deepEqual(grantedPermissions(acting).sort(), ['refund.approve', 'tariff.approve']);
  assert.ok(roleDecision(acting, 'tariff.approve', { institution: 't', module: 'accommodation', initiatorPersonId: 'x', amountMinor: 0 }, 'adm', now));
  assert.equal(roleDecision(acting, 'tariff.approve', { institution: 't', module: 'ticketing', initiatorPersonId: 'x', amountMinor: 0 }, 'adm', now), null);
  const adminSession = await signIn('adm', 'adm@t');
  await assert.rejects(access.delegate(adminSession, req({ toAccountId: 'eo' })), { status: 400 }, 'only the EO hands over a module');
});

test('Sri Vishnu Sagara roster: 20 staff (EO, one administrator, 18 workers) plus contract workers; EO approves, the administrator prepares', () => {
  const r = vishnuSagaraRoster(now);
  assert.equal(r.users.length, 20 + contractors.length);
  assert.equal(workers.length, 18);
  const roles = (u: Account) => u.assignments.map(a => a.role);
  assert.deepEqual(roles(r.officer), ['executive-officer']);
  assert.ok(r.users.slice(1).every(u => !roles(u).includes('executive-officer')), 'only the EO holds the EO role');
  for (const u of r.users) {
    assert.match(u.staffLogin!, /^syn-[a-z-]+$/);
    assert.ok(looksSynthetic(u));
    assert.ok(u.assignments.every(a => a.institution === temple.id && a.eoFinal && a.singleLine), u.id);
  }
  // Nobody but the EO holds a temple decision; the administrator prepares in every module.
  const decisions = ['tariff.approve', 'policy.approve', 'purchase.request.approve', 'estate.lease.approve', 'refund.approve', 'adjustment.approve', 'contract.payment.approve', 'staff.assignment.approve', 'tender.award', 'audit.finding.close'];
  for (const u of r.users.slice(1)) assert.deepEqual(u.assignments.flatMap(grantedPermissions).filter(p => decisions.includes(p)), [], u.id);
  assert.deepEqual(decisions.filter(p => !grantedPermissions(r.officer.assignments[0]).includes(p)), []);
  assert.ok(r.officer.assignments[0].authority!.every(g => g.delegable), 'the EO can hand a module to an administrator');
  const adminPerms = new Set(r.administrator.assignments.flatMap(grantedPermissions));
  for (const p of ['policy.propose', 'tariff.propose', 'staff.invite', 'staff.account.create', 'staff.assignment.propose', 'purchase.request.raise', 'tender.draft', 'slot.configure', 'module.tasks.assign', 'device.register', 'room.task.assign', 'work.order.assign', 'verify.refunds'])
    assert.ok(adminPerms.has(p), p);
  assert.equal(r.administrator.displayName, administrator.name);
  assert.equal(r.officer.displayName, officer.name);
  const cashiers = r.users.flatMap(u => u.assignments.filter(a => a.role === 'cashier').map(a => a.station));
  assert.deepEqual(cashiers, ['syn-counter-01', 'syn-counter-02']);
  assert.ok(r.users.filter(u => u.contractor).length === contractors.length);
  assert.equal(r.record(4).approvalLine, 'single');
  assert.equal(r.record(4).registryCode, 'TR-SYN-STATE-000004');
});

test('seedVishnuSagara refuses while any temple or temple staff remains, and adds the temple and people to a cleared stack', async () => {
  const db = fakeDb();
  const roster = vishnuSagaraRoster(now);
  await db.collection('temple_registry').insertMany([{ id: 'syn-sri-vishnuvardhana', synthetic: true }]);
  await assert.rejects(seedVishnuSagara(db, roster, 'hash'), /still registered/);
  const clean = fakeDb();
  await clean.collection('staff_accounts').insertMany([{ id: 'syn-old', assignments: [{ role: 'cashier', institution: 'syn-x' }] }]);
  await assert.rejects(seedVishnuSagara(clean, roster, 'hash'), /Temple staff still present/);
  const ok = fakeDb();
  await ok.collection('temple_registry_counters').insertMany([{ _id: 'syn-state', seq: 3 }]);
  await ok.collection('staff_accounts').insertMany([{ id: 'syn-latha-kulkarni', assignments: [{ role: 'registry-operator', institution: 'syn-state' }] }]);
  const seeded = await seedVishnuSagara(ok, roster, 'hash');
  assert.equal(seeded.temple.registryCode, 'TR-SYN-STATE-000004');
  assert.equal((await ok.collection('staff_accounts').find({}).toArray()).length, 1 + roster.users.length, 'Ministry people stay');
  assert.equal((await ok.collection('staff_credentials').find({}).toArray()).length, roster.users.length);
});
