// Identity & Access lifecycle against the roles blueprint: counter handover and session invalidation, delegation and acting officers,
// and scoped remote approvals for small temples. Synthetic accounts, in-memory store.
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeAccess } from '../src/access.ts';
import type { Account, Assignment, Attempt, Audit, Providers, Session, Store } from '../src/access.ts';
import { memoryEvidence } from '../src/evidence.ts';

const t0 = new Date('2026-11-30T10:00:00Z');
const day = 86400000;
function world(accounts: Account[], options: { maxDelegationDays?: number } = {}) {
  let now = new Date(t0);
  const byId = new Map(accounts.map(a => [a.id, a]));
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
  const evidence = memoryEvidence();
  let n = 0;
  const access = makeAccess(store, {} as Providers, true, () => now, evidence, { devShortcut: true, newId: () => 'id' + (++n), ...options });
  const signIn = async (accountId: string, assignmentId?: string) => {
    let { session } = await access.devSession(async () => ({ accountId, method: 'password' as const, receipt: 'r' + n++, authenticatedAt: now }));
    if (assignmentId) session = await access.select(session, assignmentId);
    return session;
  };
  return { access, evidence, signIn, byId, advance: (ms: number) => { now = new Date(now.getTime() + ms); }, now: () => now };
}
const person = (id: string, ...assignments: Assignment[]): Account => ({ id, personId: id, enabled: true, enrollment: null, synthetic: true, assignments });
const asg = (id: string, role: string, institution: string, permissions: string[], extra: Partial<Assignment> = {}): Assignment => ({ id, role, institution, permissions, validFrom: new Date(t0.getTime() - day), ...extra });

test('counter handover: the supervisor ends the outgoing cashier\'s sessions; the incoming cashier works on a fresh session; scope and role are enforced', async () => {
  const out = person('cashier-out', asg('cashier@a', 'cashier', 'temple-a', ['ticket.issue'], { station: 'counter-1' }));
  const incoming = person('cashier-in', asg('cashier@a', 'cashier', 'temple-a', ['ticket.issue'], { station: 'counter-1' }));
  const sup = person('sup-a', asg('sup@a', 'ticketing-supervisor', 'temple-a', ['staff.session.end', 'ticket.lookup']));
  const supB = person('sup-b', asg('sup@b', 'ticketing-supervisor', 'temple-b', ['staff.session.end']));
  const w = world([out, incoming, sup, supB]);
  const issue = { institution: 'temple-a', station: 'counter-1' };
  const outSession = await w.signIn('cashier-out', 'cashier@a');
  await w.access.authorize(outSession, 'ticket.issue', issue);
  const handover = { reason: 'counter_handover' as const, institution: 'temple-a', station: 'counter-1' };
  // Not allowed: a cashier, a supervisor from another temple, yourself, a person with no assignment at that temple.
  await assert.rejects(w.access.endSessions(outSession, 'cashier-in', handover), { status: 403 });
  const supBSession = await w.signIn('sup-b', 'sup@b');
  await assert.rejects(w.access.endSessions(supBSession, 'cashier-out', handover), { status: 403 });
  const supSession = await w.signIn('sup-a', 'sup@a');
  await assert.rejects(w.access.endSessions(supSession, 'sup-a', handover), { status: 403 });
  await assert.rejects(w.access.endSessions(supSession, 'sup-b', handover), { status: 403 });
  await assert.rejects(w.access.endSessions(supSession, 'cashier-out', { ...handover, reason: 'because' as never }), { status: 400 });
  await w.access.authorize(outSession, 'ticket.issue', issue);                       // still valid: nothing was ended yet
  await w.access.endSessions(supSession, 'cashier-out', handover);
  await assert.rejects(w.access.authorize(outSession, 'ticket.issue', issue), { status: 401 });
  await assert.rejects(w.access.profile(outSession), { status: 401 });
  await assert.rejects(w.access.select(outSession, 'cashier@a'), { status: 401 });
  // The outgoing cashier can sign in again, but only as a new session, and the other cashier was never affected.
  const incomingSession = await w.signIn('cashier-in', 'cashier@a');
  await w.access.authorize(incomingSession, 'ticket.issue', issue);
  const again = await w.signIn('cashier-out', 'cashier@a');
  await w.access.authorize(again, 'ticket.issue', issue);
  const ended = (await w.evidence.all()).find(e => e.action === 'sessions_ended' && e.outcome === 'allowed');
  assert.equal((await w.evidence.all()).filter(e => e.action === 'sessions_ended' && e.outcome === 'denied').length, 2);   // out-of-scope target and self
  assert.equal((await w.evidence.all()).filter(e => e.action === 'authorize:staff.session.end' && e.outcome === 'denied').length, 2);   // cashier, other temple: every refusal is evidenced
  assert.ok(ended && ended.actor === 'sup-a' && ended.reason === 'counter_handover' && ended.detail?.subject === 'cashier-out' && ended.station === 'counter-1' && ended.role === 'ticketing-supervisor');
});

test('delegation: an acting officer gets a strict, time-boxed subset; decision powers need a delegable instrument; no re-delegation; expiry and revocation take effect immediately', async () => {
  const instrument = (extra = {}) => ({ reference: 'ORDER-1', permission: 'refund.approve', validFrom: new Date(t0.getTime() - day), validUntil: new Date(t0.getTime() + 30 * day), maximumAmountMinor: 5000, delegable: true, ...extra });
  const boss = person('boss', asg('eo@a', 'executive-officer', 'temple-a', ['refund.approve', 'adjustment.approve'], { validUntil: new Date(t0.getTime() + 300 * day), authority: [instrument(), { ...instrument({ permission: 'adjustment.approve', reference: 'ORDER-2', delegable: false }) }] }));
  const acting = person('acting', asg('desk@a', 'ticketing-supervisor', 'temple-a', ['ticket.lookup']));
  const other = person('other', asg('x@a', 'cashier', 'temple-a', ['ticket.lookup']));
  const admin = person('admin', asg('acc@a', 'access-administrator', 'temple-a', ['staff.offboard']));
  const w = world([boss, acting, other, admin]);
  const bossSession = await w.signIn('boss', 'eo@a');
  const ends = new Date(t0.getTime() + 7 * day);
  const refund = (initiator: string, amount = 1000) => ({ institution: 'temple-a', initiatorPersonId: initiator, amountMinor: amount });
  const req = (extra = {}) => ({ toAccountId: 'acting', permissions: ['refund.approve'], validUntil: ends, instrument: 'Order 14/2026 acting duties', reason: 'Acting while the officer is on leave', ...extra });
  // Refused: not held, non-delegable authority, bad dates, self, unknown, missing instrument, nothing at all.
  await assert.rejects(w.access.delegate(bossSession, req({ permissions: ['ticket.issue'] })), { status: 403 });
  await assert.rejects(w.access.delegate(bossSession, req({ permissions: ['adjustment.approve'] })), { status: 403 });
  await assert.rejects(w.access.delegate(bossSession, req({ permissions: [] })), { status: 403 });
  await assert.rejects(w.access.delegate(bossSession, req({ validUntil: new Date(t0.getTime() - 1) })), { status: 400 });
  await assert.rejects(w.access.delegate(bossSession, req({ validUntil: new Date(t0.getTime() + 400 * day) })), { status: 400 });   // beyond the delegator's own assignment end (set below)
  await assert.rejects(w.access.delegate(bossSession, req({ instrument: ' ' })), { status: 400 });
  await assert.rejects(w.access.delegate(bossSession, req({ reason: '' })), { status: 400, message: 'reason_required' });   // IA-G7: every delegation says why
  await assert.rejects(w.access.delegate(bossSession, req({ toAccountId: 'boss' })), { status: 403 });
  await assert.rejects(w.access.delegate(bossSession, req({ toAccountId: 'nobody' })), { status: 403 });
  assert.equal(acting.assignments.length, 1);
  const granted = await w.access.delegate(bossSession, req());
  const delegated = acting.assignments.find(a => a.id === granted.assignmentId)!;
  assert.deepEqual(delegated.permissions, ['refund.approve']); assert.equal(delegated.institution, 'temple-a');
  assert.equal(delegated.delegation?.fromPersonId, 'boss'); assert.equal(delegated.authority?.[0].delegable, false);
  const actingSession = await w.signIn('acting', granted.assignmentId);
  await w.access.authorize(actingSession, 'refund.approve', refund('someone-else'));
  await assert.rejects(w.access.authorize(actingSession, 'refund.approve', refund('acting')), { status: 403 });                 // own request
  await assert.rejects(w.access.authorize(actingSession, 'refund.approve', refund('someone-else', 5001)), { status: 403 });     // limit travels with the instrument
  await assert.rejects(w.access.authorize(actingSession, 'adjustment.approve', refund('someone-else')), { status: 403 });        // only the declared duties
  await assert.rejects(w.access.authorize(actingSession, 'refund.approve', { ...refund('someone-else'), institution: 'temple-b' }), { status: 403 });
  await assert.rejects(w.access.delegate(actingSession, { toAccountId: 'other', permissions: ['refund.approve'], validUntil: ends, instrument: 'sub-delegation', reason: 'Passing it on' }), { status: 403 });  // no chains
  // Expiry: the acting assignment stops working at its end date with no further action.
  w.advance(8 * day);
  await assert.rejects(w.signIn('acting', granted.assignmentId), { status: 403 });                                               // an expired acting assignment cannot even be selected
  w.advance(-8 * day);
  await w.access.authorize(actingSession, 'refund.approve', refund('someone-else'));
  // Revocation: only the delegator or an administrator at that temple; takes effect at once and ends the delegate's sessions.
  const otherSession = await w.signIn('other', 'x@a');
  await assert.rejects(w.access.revokeDelegation(otherSession, 'acting', granted.assignmentId), { status: 403 });
  const adminSession = await w.signIn('admin', 'acc@a');
  await w.access.revokeDelegation(adminSession, 'acting', granted.assignmentId);
  await assert.rejects(w.access.authorize(actingSession, 'refund.approve', refund('someone-else')), { status: 401 });
  await assert.rejects(w.access.select(await w.signIn('acting'), granted.assignmentId), { status: 403 });
  const second = await w.access.delegate(bossSession, req());
  await w.access.revokeDelegation(bossSession, 'acting', second.assignmentId);                                                    // the delegator can withdraw it
  const log = await w.evidence.all();
  for (const action of ['delegation_granted', 'delegation_revoked']) assert.ok(log.some(e => e.action === action && e.outcome === 'allowed' && e.detail?.subject === 'acting'), action);
  assert.ok(log.filter(e => e.action === 'delegation').every(e => e.outcome === 'denied'));
});

test('small-temple remote approval: an explicit instrument covers named temples for decisions only, never operations, never one\'s own request', async () => {
  const remote = person('remote', asg('eo@a', 'executive-officer', 'temple-a', ['refund.approve'], { authority: [{ reference: 'ORDER-9', permission: 'refund.approve', validFrom: new Date(t0.getTime() - day), validUntil: new Date(t0.getTime() + day), maximumAmountMinor: 5000, institutions: ['temple-small'] }] }));
  const local = person('local', asg('eo@a', 'executive-officer', 'temple-a', ['refund.approve'], { authority: [{ reference: 'ORDER-10', permission: 'refund.approve', validFrom: new Date(t0.getTime() - day), validUntil: new Date(t0.getTime() + day) }] }));
  const w = world([remote, local]);
  const session = await w.signIn('remote', 'eo@a');
  const refund = (institution: string, initiator = 'clerk', amountMinor = 1000) => ({ institution, initiatorPersonId: initiator, amountMinor });
  await w.access.authorize(session, 'refund.approve', refund('temple-a'));                       // home temple still works
  await w.access.authorize(session, 'refund.approve', refund('temple-small'));                   // the named small temple
  await assert.rejects(w.access.authorize(session, 'refund.approve', refund('temple-small', 'remote')), { status: 403 });   // not their own request
  await assert.rejects(w.access.authorize(session, 'refund.approve', refund('temple-small', 'clerk', 5001)), { status: 403 });
  await assert.rejects(w.access.authorize(session, 'refund.approve', refund('temple-b')), { status: 403 });               // an unnamed temple
  await assert.rejects(w.access.authorize(session, 'ticket.lookup', { institution: 'temple-small' }), { status: 403 });     // no operations there
  // A holder of an ordinary same-temple instrument gains no remote reach; an expired remote instrument grants nothing.
  const localSession = await w.signIn('local', 'eo@a');
  await assert.rejects(w.access.authorize(localSession, 'refund.approve', refund('temple-small')), { status: 403 });
  w.advance(2 * day);
  const late = await w.signIn('remote', 'eo@a');
  await assert.rejects(w.access.authorize(late, 'refund.approve', refund('temple-small')), { status: 403 });

  const log = await w.evidence.all();
  const remoteAllowed = log.filter(e => e.action === 'authorize:refund.approve' && e.outcome === 'allowed');
  assert.equal(remoteAllowed.length, 2);
  assert.equal(remoteAllowed.filter(e => e.reason === 'remote_approval').length, 1);
  assert.equal(remoteAllowed.find(e => e.reason === 'remote_approval')!.detail?.requestedInstitution, 'temple-small');
});

test('lifecycle operations fail closed when the store cannot perform them', async () => {
  const sup = person('sup-a', asg('sup@a', 'ticketing-supervisor', 'temple-a', ['staff.session.end']));
  const tgt = person('tgt', asg('c@a', 'cashier', 'temple-a', ['ticket.lookup']));
  const accounts = new Map([[sup.id, sup], [tgt.id, tgt]]); const sessions = new Map<string, Session>();
  const minimal: Store = { account: async id => accounts.get(id) ?? null, async newAttempt() { return true; }, async consumeAttempt() { return null; }, async newSession(s) { sessions.set(s.key, s); },
    async session(k, d) { const v = sessions.get(k); return v && v.expiresAt > d ? v : null; }, async rotateSession(k, s) { const v = sessions.get(k)!; sessions.delete(k); sessions.set(s.key, { ...v, ...s }); return true; }, async deleteSession() {}, async audit() {} };
  const access = makeAccess(minimal, {} as Providers, true, () => t0, undefined, { devShortcut: true });
  let s = (await access.devSession(async () => ({ accountId: 'sup-a', method: 'password' as const, receipt: 'r1', authenticatedAt: t0 }))).session;
  s = await access.select(s, 'sup@a');
  await assert.rejects(access.endSessions(s, 'tgt', { reason: 'offboarding', institution: 'temple-a' }), { status: 503 });
  await assert.rejects(access.delegate(s, { toAccountId: 'tgt', permissions: ['staff.session.end'], validUntil: new Date(t0.getTime() + day), instrument: 'Order 1', reason: 'Cover for leave' }), { status: 503 });
});

test('no delegation duration is assumed: only the delegator\'s own end date bounds it unless a cap is configured', async () => {
  const mk = () => person('boss', asg('sup@a', 'ticketing-supervisor', 'temple-a', ['ticket.lookup'], { validUntil: new Date(t0.getTime() + 500 * day) }));
  const acting = () => person('acting', asg('desk@a', 'cashier', 'temple-a', ['ticket.lookup']));
  const request = (days: number) => ({ toAccountId: 'acting', permissions: ['ticket.lookup'], validUntil: new Date(t0.getTime() + days * day), instrument: 'Order 1', reason: 'Cover for leave' });
  const open = world([mk(), acting()]);
  const s1 = await open.signIn('boss', 'sup@a');
  await open.access.delegate(s1, request(400));                                          // no cap configured: allowed
  await assert.rejects(open.access.delegate(s1, request(600)), { status: 400 });          // but never beyond the delegator's own end
  const capped = world([mk(), acting()], { maxDelegationDays: 30 });
  const s2 = await capped.signIn('boss', 'sup@a');
  await capped.access.delegate(s2, request(30));
  await assert.rejects(capped.access.delegate(s2, request(31)), { status: 400 });         // a configured cap is enforced
});

test('assignment revocation and contract linkage: evidenced, immediate, and the reason is recorded when a closed assignment is used', async () => {
  const contract = (extra = {}) => ({ vendor: 'vendor-x', rosterRef: 'ROSTER-7', sponsorInstitution: 'temple-a', endsOn: new Date(t0.getTime() + 10 * day), rosterActive: true, duties: ['clean'], ...extra });
  const worker = person('worker', asg('c@a', 'cashier', 'temple-a', ['ticket.lookup'], { contract: contract() }));
  const expiring = person('worker2', asg('c@a', 'cashier', 'temple-a', ['ticket.lookup'], { validUntil: new Date(t0.getTime() + day) }));
  const admin = person('admin', asg('acc@a', 'access-administrator', 'temple-a', ['staff.offboard']));
  const w = world([worker, expiring, admin]);
  const ws = await w.signIn('worker', 'c@a');
  await w.access.authorize(ws, 'ticket.lookup', { institution: 'temple-a' });
  // Roster eligibility withdrawn (vendor roster entry inactive) => the assignment stops being usable at once.
  worker.assignments[0].contract!.rosterActive = false;
  await assert.rejects(w.access.authorize(ws, 'ticket.lookup', { institution: 'temple-a' }), { status: 403 });
  await assert.rejects(w.signIn('worker', 'c@a'), { status: 403 });
  worker.assignments[0].contract!.rosterActive = true;
  await w.access.authorize(ws, 'ticket.lookup', { institution: 'temple-a' });
  w.advance(11 * day);                                                                      // contract end date passes
  await assert.rejects(w.access.authorize(ws, 'ticket.lookup', { institution: 'temple-a' }), { status: 401 });   // 4h session already over; fresh sign-in below
  await assert.rejects(w.signIn('worker', 'c@a'), { status: 403 });
  w.advance(-11 * day);
  const es = await w.signIn('worker2', 'c@a');
  w.advance(2 * day);
  await assert.rejects(w.signIn('worker2', 'c@a'), { status: 403 });
  w.advance(-2 * day);
  // Explicit revocation by an access administrator ends sessions and is evidenced with the reason and subject.
  const as = await w.signIn('admin', 'acc@a');
  await assert.rejects(w.access.revokeAssignment(as, 'admin', 'acc@a', 'offboarding'), { status: 403 });   // not yourself
  await assert.rejects(w.access.revokeAssignment(as, 'worker2', 'c@a', 'because' as never), { status: 400 });
  await assert.rejects(w.access.revokeAssignment(as, 'worker2', 'c@a', 'offboarding'), { status: 403, message: 'eo_approval_required' });   // IA-G6: removal is the EO's
  w.byId.get('admin')!.assignments.push(asg('eo@a', 'executive-officer', 'temple-a', ['staff.assignment.approve'], { eoFinal: true }));
  const eoSession = await w.signIn('admin', 'eo@a');
  await w.access.revokeAssignment(eoSession, 'worker2', 'c@a', 'offboarding');
  await assert.rejects(w.access.authorize(es, 'ticket.lookup', { institution: 'temple-a' }), { status: 401 });
  const log = await w.evidence.all();
  const done = log.find(e => e.action === 'assignment_revoked' && e.outcome === 'allowed');
  assert.ok(done && done.actor === 'admin' && done.reason === 'offboarding' && done.detail?.subject === 'worker2' && done.assignmentId === 'c@a');
  assert.ok(log.some(e => e.action === 'authorize:ticket.lookup' && e.outcome === 'denied' && e.reason === 'contract_ended'));
});

test('print verification is bound to the worker, the counter and the session', async () => {
  const printer = person('printer', asg('p@a', 'print-operator', 'temple-a', ['ticket.print'], { station: 'counter-1' }));
  const sessions = new Map<string, Session>();
  const store: Store = {
    account: async id => id === 'printer' ? printer : null, async newAttempt() { return true; }, async consumeAttempt() { return null; },
    async newSession(s) { sessions.set(s.key, s); }, async session(k) { return sessions.get(k) ?? null; }, async rotateSession() { return true; }, async deleteSession() {}, async audit() {},
  };
  let now = new Date(t0);
  const access = makeAccess(store, {} as Providers, true, () => now, memoryEvidence(), { devShortcut: false });
  const raw = 'raw-token';
  const { createHash } = await import('node:crypto');
  const key = createHash('sha256').update(raw).digest('hex');
  sessions.set(key, { key, attemptId: 'a1', accountId: 'printer', assignmentId: 'p@a', enrollment: '', expiresAt: new Date(t0.getTime() + 3600000), epoch: 0 });
  await assert.rejects(access.requirePrintVerification(raw, 'counter-1'), { status: 403 });                    // nothing verified yet
  sessions.get(key)!.verified = { purpose: 'print:counter-1', at: now };
  assert.deepEqual(await access.requirePrintVerification(raw, 'counter-1'), { actor: 'printer', bypass: false, verifiedAt: now.toISOString() });
  await assert.rejects(access.requirePrintVerification(raw, 'counter-2'), { status: 403 });                    // another counter
  sessions.get(key)!.verified = { purpose: 'print:counter-2', at: now };
  await assert.rejects(access.requirePrintVerification(raw, 'counter-1'), { status: 403 });                    // verification for a different counter
  sessions.get(key)!.verified = { purpose: 'print:counter-1', at: now };
  now = new Date(now.getTime() + 121000);
  await assert.rejects(access.requirePrintVerification(raw, 'counter-1'), { status: 403 });                    // stale: fresh challenge needed
  // A development shortcut session never skips the print step-up (other purposes keep the development bypass).
  sessions.get(key)!.devShortcut = true;
  sessions.get(key)!.verified = undefined;
  await assert.rejects(access.requirePrintVerification(raw, 'counter-1'), { status: 403 });
  assert.equal((await access.requireFreshVerification(raw, 'refund.approve')).bypass, true);
});
