// Remaining Identity & Access lifecycle: roster workflow (vendor sponsor -> temple sponsor -> grant approver), exception routing,
// idle session expiry, assignment-expiry evidence and roster-import evidence, including retries and duplicates. Synthetic, in-memory.
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeAccess } from '../src/access.ts';
import type { Account, Assignment, Providers, RosterRequest, Session, Store } from '../src/access.ts';
import { memoryEvidence } from '../src/evidence.ts';
import { recordRosterImport } from '../src/roster-import.ts';

const t0 = new Date('2026-11-30T10:00:00Z');
const day = 86400000;
const instrument = (permission: string, extra = {}) => ({ reference: 'ORDER-' + permission, permission, validFrom: new Date(t0.getTime() - day), validUntil: new Date(t0.getTime() + 60 * day), ...extra });
const person = (id: string, ...assignments: Assignment[]): Account => ({ id, personId: id, enabled: true, enrollment: null, synthetic: true, assignments });
const asg = (id: string, role: string, institution: string, permissions: string[], extra: Partial<Assignment> = {}): Assignment => ({ id, role, institution, permissions, validFrom: new Date(t0.getTime() - day), ...extra });
const vendorContract = (extra = {}) => ({ vendor: 'vendor-1', rosterRef: 'ROSTER-1', sponsorInstitution: 'temple-a', endsOn: new Date(t0.getTime() + 30 * day), rosterActive: true, duties: ['counter'], ...extra });

function world(accounts: Account[], options: { idleSeconds?: number } = {}, evidence = memoryEvidence()) {
  let now = new Date(t0);
  const byId = new Map(accounts.map(a => [a.id, a]));
  const sessions = new Map<string, Session>();
  const requests = new Map<string, RosterRequest>();
  const counts = { touches: 0 };
  const store: Store = {
    account: async id => byId.get(id) ?? null, async newAttempt() { return true; }, async consumeAttempt() { return null; },
    async newSession(s) { sessions.set(s.key, s); }, async session(k, d) { const v = sessions.get(k); return v && v.expiresAt > d ? v : null; },
    async rotateSession(k, s) { const v = sessions.get(k); if (!v) return false; sessions.delete(k); sessions.set(s.key, { ...v, ...s }); return true; },
    async deleteSession(k) { sessions.delete(k); }, async audit() {},
    async endSessions(id) { const a = byId.get(id); if (!a) return false; a.sessionEpoch = (a.sessionEpoch ?? 0) + 1; return true; },
    // idempotent by assignment id, like the Mongo store
    async addAssignment(id, assignment) { const a = byId.get(id); if (!a) return false; if (!a.assignments.some(x => x.id === assignment.id)) a.assignments.push(assignment); return true; },
    async revokeAssignment(id, aid) { const a = byId.get(id)?.assignments.find(x => x.id === aid); if (a) a.revoked = true; return !!a; },
    async touchSession(k, at) { counts.touches++; const v = sessions.get(k); if (v) v.lastSeen = at; },
    async expireSession(k) { return sessions.delete(k); },
    async expiredUnrecorded(d) { return [...byId.values()].filter(a => a.assignments.some(x => !x.revoked && !x.expiryRecorded && ((x.validUntil && x.validUntil <= d) || (x.contract && x.contract.endsOn <= d)))); },
    async markExpiryRecorded(id, aid, recorded) { const a = byId.get(id)?.assignments.find(x => x.id === aid); if (!a || !!a.expiryRecorded === recorded) return false; a.expiryRecorded = recorded; return true; },
    async putRequest(r) { const same = [...requests.values()].find(x => x.key === r.key); if (same) return same; requests.set(r.id, { ...r }); return r; },
    async request(id) { return requests.get(id) ?? null; },
    async moveRequest(id, from, patch) { const r = requests.get(id); if (!r || !from.includes(r.state)) return null; Object.assign(r, patch); return r; },
    async holders(permission) { return [...byId.values()].filter(a => a.enabled && a.assignments.some(x => x.permissions.includes(permission))); },
    async requestsAt(institution) { return [...requests.values()].filter(r => r.institution === institution); },
    async staffAt(institution) { return [...byId.values()].filter(a => a.assignments.some(x => x.institution === institution)); },
  };
  let n = 0;
  const access = makeAccess(store, {} as Providers, true, () => now, evidence, { devShortcut: true, newId: () => 'id' + (++n), ...options });
  const signIn = async (accountId: string, assignmentId?: string) => {
    let { session } = await access.devSession(async () => ({ accountId, method: 'password' as const, receipt: 'r' + n++, authenticatedAt: now }));
    if (assignmentId) session = await access.select(session, assignmentId);
    return session;
  };
  return { access, evidence, signIn, byId, requests, sessions, counts, advance: (ms: number) => { now = new Date(now.getTime() + ms); } };
}
const cast = () => ({
  vendor: person('vendor-sponsor', asg('vs@a', 'vendor-roster-sponsor', 'temple-a', ['roster.propose'], { contract: vendorContract() })),
  sponsor: person('temple-sponsor', asg('ts@a', 'temple-sponsor', 'temple-a', ['roster.confirm'])),
  approver: person('approver', asg('ga@a', 'executive-officer', 'temple-a', ['staff.assignment.approve'], { eoFinal:true, authority: [instrument('staff.assignment.approve')] })),
  worker: person('worker'),
  admin: person('admin', asg('aa@a', 'access-administrator', 'temple-a', ['staff.invite', 'staff.offboard'])),
  head: person('eo', asg('eo@a', 'executive-officer', 'temple-a', ['temple.operations.read'])),
});
const proposal = (extra = {}) => ({ key: 'request-key-1', subjectAccountId: 'worker', role: 'cashier', permissions: ['ticket.lookup'], validUntil: new Date(t0.getTime() + 20 * day), station: 'counter-1',
  contract: { rosterRef: 'ROSTER-1', duties: ['counter'], endsOn: new Date(t0.getTime() + 25 * day) }, ...extra });
const events = async (w: ReturnType<typeof world>, action: string) => (await w.evidence.all()).filter(e => e.action === action && e.outcome !== 'denied');   // refusals are separate events, checked where they matter

test('roster workflow: vendor proposes on its own contract, a different temple sponsor confirms, a different grant approver authorises; nothing is granted before that', async () => {
  const c = cast(); const w = world([c.vendor, c.sponsor, c.approver, c.worker, c.admin, c.head]);
  const vs = await w.signIn('vendor-sponsor', 'vs@a');
  // Refused proposals: privileged powers, no own contract data, bad dates, unknown subject, a key that is not usable.
  await assert.rejects(w.access.roster.propose(vs, proposal({ role: 'staff-administrator', permissions: ['staff.invite'] })), { status: 403 });
  await assert.rejects(w.access.roster.propose(vs, proposal({ contract: undefined })), { status: 403 });
  await assert.rejects(w.access.roster.propose(vs, proposal({ validUntil: new Date(t0.getTime() + 26 * day) })), { status: 400 });     // beyond the contract end
  // Phase 10 (red team): crew can only be nominated inside the sponsor's OWN contract (its end date and its duties), not just a later date of the crew's own.
  await assert.rejects(w.access.roster.propose(vs, proposal({ key: 'past-sponsor-end', validUntil: new Date(t0.getTime() + 20 * day), contract: { rosterRef: 'ROSTER-1', duties: ['counter'], endsOn: new Date(t0.getTime() + 40 * day) } })), { status: 400, message: /outside_sponsor_contract/ });
  await assert.rejects(w.access.roster.propose(vs, proposal({ key: 'other-duty', contract: { rosterRef: 'ROSTER-1', duties: ['cleaning'], endsOn: new Date(t0.getTime() + 25 * day) } })), { status: 400, message: /outside_sponsor_contract/ });
  await assert.rejects(w.access.roster.propose(vs, proposal({ subjectAccountId: 'nobody' })), { status: 403 });
  await assert.rejects(w.access.roster.propose(vs, proposal({ key: 'x' })), { status: 400 });
  await assert.rejects(w.access.roster.propose(vs, proposal({ permissions: ['ticket.print', 'not.a.permission'] })), { status: 400 });
  assert.equal(c.worker.assignments.length, 0);
  const first = await w.access.roster.propose(vs, proposal());
  const retry = await w.access.roster.propose(vs, proposal());                                                                        // a retry with the same key
  assert.equal(retry.requestId, first.requestId); assert.equal((await events(w, 'roster_proposed')).length, 1);
  assert.equal(c.worker.assignments.length, 0);                                                                                       // proposing grants nothing
  // Only the right people can move it.
  const approverSession = await w.signIn('approver', 'ga@a');
  await assert.rejects(w.access.roster.approve(approverSession, first.requestId), { status: 409 });                                  // not confirmed yet
  await assert.rejects(w.access.roster.confirm(vs, first.requestId), { status: 403 });                                               // the vendor cannot confirm duties
  const ts = await w.signIn('temple-sponsor', 'ts@a');
  const confirmed = await w.access.roster.confirm(ts, first.requestId);
  assert.equal(confirmed.state, 'confirmed');
  assert.equal((await w.access.roster.confirm(ts, first.requestId)).state, 'confirmed');                                              // retry: no second event
  assert.equal((await events(w, 'roster_confirmed')).length, 1);
  await assert.rejects(w.access.roster.approve(ts, first.requestId), { status: 403 });                                               // the sponsor holds no decision power
  const [one, two] = await Promise.all([w.access.roster.approve(approverSession, first.requestId), w.access.roster.approve(approverSession, first.requestId)]);
  assert.equal(one.assignmentId, two.assignmentId);
  assert.equal(c.worker.assignments.length, 1);                                                                                       // concurrent or repeated approval: one assignment
  assert.equal((await events(w, 'roster_approved')).length, 1);
  const granted = c.worker.assignments[0];
  assert.equal(granted.contract?.vendor, 'vendor-1'); assert.equal(granted.validUntil!.getTime(), t0.getTime() + 20 * day);
  const workerSession = await w.signIn('worker', granted.id);
  await w.access.authorize(workerSession, 'ticket.lookup', { institution: 'temple-a', station: 'counter-1' });
  await assert.rejects(w.access.authorize(workerSession, 'ticket.print', { institution: 'temple-a', station: 'counter-1' }), { status: 403 });   // not requested, not granted
  // The vendor sponsor can withdraw only its own contract's worker; sessions end at once.
  const other = person('vendor-2', asg('vs2@a', 'vendor-roster-sponsor', 'temple-a', ['roster.propose'], { contract: vendorContract({ vendor: 'vendor-2' }) })); w.byId.set('vendor-2', other);
  await assert.rejects(w.access.roster.withdraw(await w.signIn('vendor-2', 'vs2@a'), 'worker', granted.id), { status: 403 });
  await w.access.roster.withdraw(vs, 'worker', granted.id);
  await assert.rejects(w.access.authorize(workerSession, 'ticket.lookup', { institution: 'temple-a', station: 'counter-1' }), { status: 401 });
  assert.ok((await events(w, 'assignment_revoked')).some(e => e.reason === 'roster_change'));
});

test('independence: the same person cannot confirm and approve, and an approver cannot approve what they proposed', async () => {
  const c = cast();
  const both = person('both', asg('ts@a', 'temple-sponsor', 'temple-a', ['roster.confirm']), asg('ga@a', 'executive-officer', 'temple-a', ['staff.assignment.approve'], { eoFinal:true, authority: [instrument('staff.assignment.approve')] }));
  const w = world([c.vendor, c.sponsor, both, c.approver, c.worker, c.head]);
  const vs = await w.signIn('vendor-sponsor', 'vs@a');
  const { requestId } = await w.access.roster.propose(vs, proposal());
  await w.access.roster.confirm(await w.signIn('both', 'ts@a'), requestId);
  await assert.rejects(w.access.roster.approve(await w.signIn('both', 'ga@a'), requestId), { status: 403 });                         // confirmer cannot also approve
  assert.equal(c.worker.assignments.length, 0);
  assert.ok((await events(w, 'roster_approved')).length === 0);
  assert.ok((await w.evidence.all()).some(e => e.action === 'roster_approved' && e.outcome === 'denied' && e.reason === 'independent_approver_required'));
  await w.access.roster.approve(await w.signIn('approver', 'ga@a'), requestId);                                                      // a different approver can
  assert.equal(c.worker.assignments.length, 1);
});

test('exception routing: with no authorised approver the request stays pending with an owner, grants nothing, and resumes when an approver exists', async () => {
  const c = cast();
  const w = world([c.vendor, c.sponsor, c.worker, c.head]);                                                                         // no grant approver anywhere
  const vs = await w.signIn('vendor-sponsor', 'vs@a');
  const { requestId } = await w.access.roster.propose(vs, proposal());
  const ts = await w.signIn('temple-sponsor', 'ts@a');
  const result = await w.access.roster.confirm(ts, requestId);
  assert.equal(result.state, 'exception'); assert.equal(result.exceptionOwner, 'eo');                                                // the temple operating head owns it
  const exceptions = await events(w, 'approval_exception');
  assert.equal(exceptions.length, 1); assert.equal(exceptions[0].outcome, 'pending'); assert.equal(exceptions[0].detail?.subject, 'eo');
  assert.equal((await w.access.roster.reroute(ts, requestId)).state, 'exception');                                                    // still nobody
  assert.equal(c.worker.assignments.length, 0);
  // Without an operating head the owner is the department authority register.
  const bare = cast(); bare.head.assignments = [];
  const w2 = world([bare.vendor, bare.sponsor, bare.worker, bare.head]);
  const r2 = await w2.access.roster.propose(await w2.signIn('vendor-sponsor', 'vs@a'), proposal({ key: 'request-key-2' }));
  assert.equal((await w2.access.roster.confirm(await w2.signIn('temple-sponsor', 'ts@a'), r2.requestId)).exceptionOwner, 'department-authority-register');
  // An approver is appointed: re-route moves it on, and approval then works. An expired instrument would not count.
  w.byId.set('approver', c.approver);
  assert.equal((await w.access.roster.reroute(ts, requestId)).state, 'confirmed');
  await w.access.roster.approve(await w.signIn('approver', 'ga@a'), requestId);
  assert.equal(c.worker.assignments.length, 1);
  c.approver.assignments[0].authority![0].validUntil = new Date(t0.getTime() - 1);                                                  // lapsed instrument: no approver resolves
  const w3 = world([cast().vendor, cast().sponsor, c.approver, cast().worker, cast().head]);
  const r3 = await w3.access.roster.propose(await w3.signIn('vendor-sponsor', 'vs@a'), proposal({ key: 'request-key-3' }));
  assert.equal((await w3.access.roster.confirm(await w3.signIn('temple-sponsor', 'ts@a'), r3.requestId)).state, 'exception');
});

test('idle expiry: configurable, off by default, ends the session once, and activity inside the window keeps it', async () => {
  const mk = () => person('c', asg('c@a', 'cashier', 'temple-a', ['ticket.lookup']));
  const off = world([mk()]);
  const s0 = await off.signIn('c', 'c@a'); off.advance(3 * 3600000);
  await off.access.authorize(s0, 'ticket.lookup', { institution: 'temple-a' });                                                    // no idle limit configured
  const w = world([mk()], { idleSeconds: 600 });
  const s = await w.signIn('c', 'c@a');
  w.advance(500000); await w.access.authorize(s, 'ticket.lookup', { institution: 'temple-a' });                                      // within the window: kept, and lastSeen advances
  assert.ok(w.counts.touches >= 1);
  w.advance(500000); await w.access.authorize(s, 'ticket.lookup', { institution: 'temple-a' });
  w.advance(601000);
  await assert.rejects(w.access.authorize(s, 'ticket.lookup', { institution: 'temple-a' }), { status: 401 });
  await assert.rejects(w.access.authorize(s, 'ticket.lookup', { institution: 'temple-a' }), { status: 401 });                       // a retry: still 401, still one event
  assert.equal((await events(w, 'session_idle_expired')).length, 1);
  const again = await w.signIn('c', 'c@a'); await w.access.authorize(again, 'ticket.lookup', { institution: 'temple-a' });
  // Two concurrent requests on a stale session: exactly one event.
  w.advance(601000);
  await Promise.allSettled([w.access.authorize(again, 'ticket.lookup', { institution: 'temple-a' }), w.access.authorize(again, 'ticket.lookup', { institution: 'temple-a' })]);
  assert.equal((await events(w, 'session_idle_expired')).length, 2);
});

test('idle expiry with the launcher value (idleSessionSeconds, 15 minutes): kept at 14 minutes, ended after 16; reading the timing or a marked background refresh does not extend it', async () => {
  const { idleSessionSeconds } = await import('../src/access.ts');
  const w = world([person('c', asg('c@a', 'cashier', 'temple-a', ['ticket.lookup']))], { idleSeconds: idleSessionSeconds });
  const s = await w.signIn('c', 'c@a');
  w.advance(14 * 60000);
  const t = await w.access.sessionTiming(s);
  assert.ok(t.idleEnds && t.idleEnds.getTime() - t.now.getTime() <= 60000 + 1000 && t.warnSeconds === 120);
  const { sessionPoll } = await import('../src/access.ts');
  await sessionPoll.run(true, () => w.access.authorize(s, 'ticket.lookup', { institution: 'temple-a' }));   // a timed refresh: allowed, but it is not activity
  assert.equal(w.counts.touches, 0);
  w.advance(2 * 60000);
  await assert.rejects(w.access.authorize(s, 'ticket.lookup', { institution: 'temple-a' }), { status: 401 });
});

test('assignment expiry evidence: one event per ended assignment, safe to repeat and to run concurrently, retried after a failed write', async () => {
  const a = person('a', asg('x@a', 'cashier', 'temple-a', ['ticket.lookup'], { validUntil: new Date(t0.getTime() + day) }), asg('c@a', 'cashier', 'temple-a', ['ticket.lookup'], { contract: vendorContract({ endsOn: new Date(t0.getTime() + 2 * day) }) }),
    asg('live@a', 'cashier', 'temple-a', ['ticket.lookup']), asg('rev@a', 'cashier', 'temple-a', ['ticket.lookup'], { validUntil: new Date(t0.getTime() + day), revoked: true }));
  let failures = 1;
  const flaky = memoryEvidence({ failOutboxFor: input => input.action === 'assignment_expired' && failures-- > 0 });
  const w = world([a], {}, flaky);
  assert.deepEqual(await w.access.sweepExpired(), { recorded: 0 });                                                                   // nothing ended yet
  w.advance(3 * day);
  await assert.rejects(w.access.sweepExpired());                                                                                       // the evidence write fails: nothing is lost
  assert.ok(!a.assignments.some(x => x.expiryRecorded));                                                                               // the mark was released so the next run retries
  const results = await Promise.all([w.access.sweepExpired(), w.access.sweepExpired()]);                                               // concurrent runs
  assert.equal(results.reduce((n, r) => n + r.recorded, 0), 2);
  assert.deepEqual(await w.access.sweepExpired(), { recorded: 0 });                                                                   // repeat: nothing new
  const log = await events(w, 'assignment_expired');
  assert.deepEqual(log.map(e => e.assignmentId).sort(), ['c@a', 'x@a']);                                                               // not the live one, not the revoked one
  assert.ok(log.every(e => e.actor === 'system:lifecycle' && e.outcome === 'allowed' && e.detail?.subject === 'a'));
  assert.deepEqual(log.map(e => e.reason).sort(), ['contract_ended', 'validity_ended']);
});

test('roster import evidence: one event per assignment, written once even if the import is re-run or partly failed', async () => {
  const row = { personId: 'p1', assignments: [asg('a1', 'cashier', 'temple-a', ['ticket.lookup']), asg('a2', 'print-operator', 'temple-a', ['ticket.print'], { station: 'counter-1', validUntil: new Date(t0.getTime() + day) })] };
  let failing = true;
  const log = memoryEvidence({ failOutboxFor: input => failing && input.assignmentId === 'a2' });
  await assert.rejects(recordRosterImport(log, row, 'operator:roster-import', t0));                                                  // a2 fails after a1 was written
  failing = false;
  assert.deepEqual(await recordRosterImport(log, row, 'operator:roster-import', t0), { written: 1 });                                  // re-run writes only the missing one
  assert.deepEqual(await recordRosterImport(log, row, 'operator:roster-import', t0), { written: 0 });
  const events = (await log.all()).filter(e => e.action === 'roster_import');
  assert.equal(events.length, 2);
  assert.ok(events.every(e => e.actorType === 'service' && e.detail?.subject === 'p1'));
});

test('a missing approver, instrument or policy keeps the request pending and grants nothing', async () => {
  const c = cast();
  const noInstrument = person('weak', asg('ga@a', 'grant-approver', 'temple-a', ['staff.assignment.approve']));                          // approver role, but no authority instrument
  const w = world([c.vendor, c.sponsor, noInstrument, c.worker, c.head]);
  const { requestId } = await w.access.roster.propose(await w.signIn('vendor-sponsor', 'vs@a'), proposal());
  const state = await w.access.roster.confirm(await w.signIn('temple-sponsor', 'ts@a'), requestId);
  assert.equal(state.state, 'exception');                                                                                                // an approver without an instrument does not resolve
  await assert.rejects(w.access.roster.approve(await w.signIn('weak', 'ga@a'), requestId), { status: 403 });
  assert.equal(c.worker.assignments.length, 0);
  assert.equal(w.requests.get(requestId)!.state, 'exception');
  // Expired request: even a valid approver cannot grant it.
  const ok = cast(); const w2 = world([ok.vendor, ok.sponsor, ok.approver, ok.worker, ok.head]);
  const r2 = await w2.access.roster.propose(await w2.signIn('vendor-sponsor', 'vs@a'), proposal({ key: 'request-key-9', validUntil: new Date(t0.getTime() + day) }));
  await w2.access.roster.confirm(await w2.signIn('temple-sponsor', 'ts@a'), r2.requestId);
  const as = await w2.signIn('approver', 'ga@a');
  w2.advance(2 * day);
  await assert.rejects(w2.access.roster.approve(await w2.signIn('approver', 'ga@a'), r2.requestId), { status: 400 });
  void as;
  assert.equal(ok.worker.assignments.length, 0);
});

test('policy decisions are reported with their real state: unset, configured-not-approved, engineering default or awaiting a decision', async () => {
  const { policyDecisions } = await import('../src/audit.ts');
  const unset = policyDecisions({ exceptionOwnerPermission: 'temple.operations.read' });
  const idle = unset.find(p => p.id === 'idle-timeout')!;
  assert.equal(idle.state, 'unset'); assert.equal(idle.configuredValue, null); assert.equal(idle.proposedValue, '900 seconds'); assert.equal(idle.proposedApplied, false);
  const set = policyDecisions({ idleSeconds: 600, maxDelegationDays: 30, exceptionOwnerPermission: 'temple.operations.read' });
  assert.deepEqual([set.find(p => p.id === 'idle-timeout')!.state, set.find(p => p.id === 'idle-timeout')!.configuredValue], ['configured-not-approved', '600 seconds']);   // configured, not the proposed 900
  assert.equal(set.find(p => p.id === 'max-delegation-days')!.configuredValue, '30 days');
  assert.equal(set.find(p => p.id === 'exception-owner')!.state, 'engineering-default');
  assert.equal(set.find(p => p.id === 'offboarding approval chain / delegation approval')!.state, 'awaiting-governance-decision');
  assert.ok(set.every(p => p.proposedApplied === false));
  const w = world([person('x')], { idleSeconds: 600 });
  assert.equal(w.access.policy().idleSeconds, 600); assert.equal(w.access.policy().maxDelegationDays, undefined);
});

test('staff and roster page view: each role sees only its scope at its own temple; contract details only to roster readers and the owning vendor; reads are evidenced', async () => {
  const c = cast();
  const reader = person('reader', asg('rr@a', 'grant-approver', 'temple-a', ['staff.roster.read']));
  const supervisor = person('supervisor', asg('sup@a', 'ticketing-supervisor', 'temple-a', ['staff.session.end']));
  const cashierA = person('cashier-a', asg('cash@a', 'cashier', 'temple-a', ['ticket.issue'], { station: 'counter-1' }), asg('eo-like@b', 'executive-officer', 'temple-b', ['temple.operations.read']));
  const otherVendor = person('other-vendor', asg('ov@a', 'vendor-roster-sponsor', 'temple-a', ['roster.propose'], { contract: vendorContract({ vendor: 'vendor-2', rosterRef: 'ROSTER-2' }) }));
  const contractor = person('contractor', asg('ct@a', 'cashier', 'temple-a', ['ticket.lookup'], { station: 'counter-2', contract: vendorContract() }));
  const w = world([c.vendor, c.sponsor, c.approver, c.worker, c.admin, c.head, reader, supervisor, cashierA, otherVendor, contractor]);
  const vs = await w.signIn('vendor-sponsor', 'vs@a');
  const { requestId } = await w.access.roster.propose(vs, proposal());

  const full = await w.access.rosterView(await w.signIn('reader', 'rr@a'));
  assert.equal(full.caps.read, true);
  assert.ok(full.requests.some(r => r.id === requestId && r.contract?.rosterRef === 'ROSTER-1'));
  assert.ok(full.staff.some(s => s.person === 'cashier-a' && s.station === 'counter-1'));
  assert.ok(!full.staff.some(s => s.role === 'executive-officer' && s.person === 'cashier-a'), 'another temple\'s assignment of the same person is not shown');

  // Station staff only for a supervisor (counter handover), and no roster requests.
  const sup = await w.access.rosterView(await w.signIn('supervisor', 'sup@a'));
  assert.deepEqual(sup.staff.map(s => s.station).sort(), ['counter-1', 'counter-2']);
  assert.equal(sup.requests.length, 0);
  assert.ok(!sup.staff.some(s => s.contract), 'contract details are hidden from a supervisor');

  // A vendor sees its own workers and requests; another vendor sees neither.
  const own = await w.access.rosterView(vs);
  assert.deepEqual(own.staff.filter(s => !s.self).map(s => s.person), ['contractor']);
  assert.deepEqual(own.requests.map(r => r.id), [requestId]);
  const other = await w.access.rosterView(await w.signIn('other-vendor', 'ov@a'));
  assert.deepEqual([other.staff.filter(s => !s.self).length, other.requests.length], [0, 0]);

  // Deciders see what they can act on: the sponsor the proposed request, the approver nothing until it is confirmed.
  const sponsor = await w.signIn('temple-sponsor', 'ts@a');
  assert.deepEqual((await w.access.rosterView(sponsor)).requests.map(r => r.state), ['proposed']);
  const approver = await w.signIn('approver', 'ga@a');
  assert.equal((await w.access.rosterView(approver)).requests.length, 0);
  await w.access.roster.confirm(sponsor, requestId);
  assert.deepEqual((await w.access.rosterView(approver)).requests.map(r => r.state), ['confirmed']);
  assert.deepEqual((await w.access.rosterView(sponsor)).requests.map(r => r.state), ['confirmed'], 'the sponsor still sees what it decided');

  // No roster or lifecycle permission: refused and evidenced.
  await assert.rejects(w.access.rosterView(await w.signIn('cashier-a', 'cash@a')), { status: 403 });
  const all = await w.evidence.all();
  assert.ok(all.some(e => e.action === 'roster_read' && e.outcome === 'denied' && e.actor === 'cashier-a'));
  assert.ok(all.filter(e => e.action === 'roster_read' && e.outcome === 'allowed').length >= 6);
});

test('roster workflow with jurisdiction-bound assignments and amount-limited instruments: confirm, approve and end sessions succeed in scope, and stay refused in another jurisdiction', async () => {
  const j = { jurisdiction: 'dist-1' };
  const admin = person('admin-j', asg('aa@a', 'access-administrator', 'temple-a', ['staff.invite', 'staff.session.end', 'staff.roster.read'], j));
  const sponsor = person('sponsor-j', asg('ts@a', 'temple-sponsor', 'temple-a', ['roster.confirm'], j));
  const approver = person('approver-j', asg('ga@a', 'executive-officer', 'temple-a', ['staff.assignment.approve'], { eoFinal:true, ...j, authority: [instrument('staff.assignment.approve', { maximumAmountMinor: 5_000_000 })] }));
  const elsewhere = person('sponsor-other', asg('ts@a2', 'temple-sponsor', 'temple-a', ['roster.confirm'], { jurisdiction: 'dist-2' }));
  const worker = person('worker-j', asg('w@a', 'cashier', 'temple-a', ['ticket.lookup'], { ...j, station: 'counter-1' }));
  const w = world([admin, sponsor, approver, elsewhere, worker]);
  const a = await w.signIn('admin-j', 'aa@a');
  const { requestId } = await w.access.roster.propose(a, proposal({ subjectAccountId: 'worker-j', contract: undefined, key: 'jurisdiction-key-1' }));
  await assert.rejects(w.access.roster.confirm(await w.signIn('sponsor-other', 'ts@a2'), requestId), { status: 403 });
  assert.equal((await w.access.roster.confirm(await w.signIn('sponsor-j', 'ts@a'), requestId)).state, 'confirmed');
  assert.equal((await w.access.roster.approve(await w.signIn('approver-j', 'ga@a'), requestId)).state, 'approved');
  assert.deepEqual(await w.access.endSessions(a, 'worker-j', { reason: 'counter_handover', institution: 'temple-a', station: 'counter-1' }), { ended: true });
});

test('combined internal duties go straight to a separate EO and retain evidence on retry', async () => {
  const c = cast();
  const eo = asg('eo','executive-officer','temple-a',['staff.assignment.approve'],{eoFinal:true,authority:[instrument('staff.assignment.approve')]});
  c.head.assignments = [eo];
  c.admin.assignments[0].eoFinal = true;
  c.admin.assignments.push(...c.sponsor.assignments, {...eo,id:'also-eo'});
  const w = world([c.admin,c.worker,c.head]);
  const maker = await w.signIn('admin','aa@a');
  const input = proposal({contract:undefined});
  const r = await w.access.roster.propose(maker,input);
  assert.equal(r.state,'confirmed');
  assert.equal(w.requests.get(r.requestId)?.verificationSkipped,'ts@a');
  assert.equal(w.requests.get(r.requestId)?.confirmedBy,undefined);
  assert.deepEqual(await w.access.roster.propose(maker,input),r);
  assert.equal(c.worker.assignments.length,0);
  await assert.rejects(w.access.roster.approve(await w.signIn('admin','also-eo'),r.requestId),{status:403});
  assert.equal((await w.access.roster.approve(await w.signIn('eo','eo'),r.requestId)).state,'approved');
  assert.equal(c.worker.assignments.length,1);
});

test('many verifiers share one request and only one confirmation is committed',async()=>{
  const c = cast();
  const peers = Array.from({length:25},(_,i)=>person('peer'+i,{...c.sponsor.assignments[0],id:'seat'+i}));
  c.admin.assignments.push(...[{revoked:true},{institution:'temple-b'},{validUntil:t0},{jurisdiction:'elsewhere'},{permissions:[]}].map((x,i)=>({...c.sponsor.assignments[0],id:'invalid'+i,...x})));
  const w = world([c.admin,c.worker,c.approver,...peers]);
  const r = await w.access.roster.propose(await w.signIn('admin','aa@a'),proposal({contract:undefined}));
  assert.equal(r.state,'proposed');
  const sessions = await Promise.all(peers.map((p,i)=>w.signIn(p.id,'seat'+i)));
  await Promise.all(sessions.map(s=>w.access.roster.confirm(s,r.requestId)));
  assert.equal(w.requests.get(r.requestId)?.state,'confirmed');
  assert.equal((await events(w,'roster_confirmed')).length,1);
});

test('a combined maker without an independent decision maker waits for intervention',async()=>{
  const c=cast();
  c.admin.assignments.push(...c.sponsor.assignments);
  const w=world([c.admin,c.worker,c.head]);
  const r=await w.access.roster.propose(await w.signIn('admin','aa@a'),proposal({contract:undefined}));
  assert.equal(r.state,'exception');
  assert.equal(w.requests.get(r.requestId)?.exceptionOwner,'eo');
  assert.equal(c.worker.assignments.length,0);
  assert.equal((await events(w,'roster_proposed'))[0].reason,'verification_skipped_combined_roles');
});

test('a vendor sponsor cannot bypass local confirmation even with a second seat',async()=>{
  const c=cast();
  c.vendor.assignments.push(...c.sponsor.assignments);
  const w=world([c.vendor,c.worker,c.approver]);
  const r=await w.access.roster.propose(await w.signIn(c.vendor.id,'vs@a'),proposal());
  assert.equal(r.state,'proposed');
  await assert.rejects(w.access.roster.confirm(await w.signIn(c.vendor.id,'ts@a'),r.requestId),{status:403});
});

test('a scholarship verifier assignment is scoped to the maker and never adds operating permissions',async()=>{
  const c=cast();
  const verifier=asg('module','module-supervisor','temple-a',['module.tasks.assign']);
  c.admin.assignments.push(verifier);
  const w=world([c.admin,c.worker]);
  const session=await w.signIn('admin','aa@a');
  assert.equal((await w.access.activeActor(session)).scholarshipVerifier,'module');
  // OM-1 (Shashi 2026-12-19): the person's other seat at the same temple may act, and the action is recorded as that seat; the verifier
  // marker itself grants nothing.
  assert.equal((await w.access.authorize(session,'module.tasks.assign',{institution:'temple-a'})).assignment.id,'module');
  await assert.rejects(w.access.authorize(session,'module.tasks.assign',{institution:'temple-b'}),{status:403});
  verifier.revoked=true;
  assert.equal((await w.access.activeActor(session)).scholarshipVerifier,undefined);
});

test('OM-1: a staff administrator who also sponsors a vendor roster manages staff as temple staff, not as the vendor', async () => {
  const c = cast();
  const lakshmi = person('lakshmi', asg('sa@a', 'staff-administrator', 'temple-a', ['staff.roster.read', 'staff.invite', 'staff.account.create', 'staff.assignment.propose', 'staff.offboard', 'roster.confirm']),
    asg('vr@a', 'vendor-roster-sponsor', 'temple-a', ['roster.propose'], { contract: vendorContract() }));
  lakshmi.assignments.reverse();   // the vendor seat comes first in the account, as on the laptop
  const w = world([lakshmi, c.approver, c.worker]);
  const session = await w.signIn('lakshmi', 'vr@a');
  const view = await w.access.rosterView(session);
  assert.equal(view.caps.propose, true);
  assert.equal(view.caps.vendor, false, 'the edit form is shown (Shashi 2026-12-19: Lakshmi could not edit Users & Roles)');
  const r = await w.access.roster.propose(session, proposal({ contract: undefined, station: undefined }));
  assert.ok(r.requestId);
  assert.equal(w.requests.get(r.requestId)!.contract, undefined, 'proposed as temple staff, not on the vendor contract');
});
