// Red Team Phase 2 (IA-G3, IA-G6, IA-G7): who may reset a password, suspend or remove whom; delegation stays inside the temple.
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeAccess } from '../src/access.ts';
import type { Account, Assignment, Providers, Session, Store, Transfer } from '../src/access.ts';
import { memoryEvidence } from '../src/evidence.ts';
import { roleDecision } from '../src/roles.ts';

const t0 = new Date('2026-12-21T10:00:00Z'), day = 86400000;
function world(accounts: Account[]) {
  let now = new Date(t0);
  const byId = new Map(accounts.map(a => [a.id, a]));
  const sessions = new Map<string, Session>();
  const moves = new Map<string, Transfer>();
  const store: Store = {
    transfers: {
      async insert(t) { if ([...moves.values()].some(x => x.accountId === t.accountId && ['offered', 'accepting'].includes(x.state))) return false; moves.set(t.id, { ...t }); return true; },
      async get(id) { return moves.get(id) ?? null; }, async at(i) { return [...moves.values()].filter(x => x.fromInstitution === i || x.toInstitution === i); },
      async open(a) { return [...moves.values()].find(x => x.accountId === a && ['offered', 'accepting'].includes(x.state)) ?? null; },
      async move(id, from, patch) { const t = moves.get(id); if (!t || !from.includes(t.state)) return null; Object.assign(t, patch); return t; },
    },
    account: async id => byId.get(id) ?? null, async newAttempt() { return true; }, async consumeAttempt() { return null; },
    async newSession(s) { sessions.set(s.key, s); }, async session(k, d) { const v = sessions.get(k); return v && v.expiresAt > d ? v : null; },
    async rotateSession(k, s) { const v = sessions.get(k); if (!v) return false; sessions.delete(k); sessions.set(s.key, { ...v, ...s }); return true; },
    async deleteSession(k) { sessions.delete(k); }, async audit() {},
    async endSessions(id) { const a = byId.get(id); if (!a) return false; a.sessionEpoch = (a.sessionEpoch ?? 0) + 1; return true; },
    async addAssignment(id, assignment) { byId.get(id)?.assignments.push(assignment); return byId.has(id); },
    async revokeAssignment(id, aid) { const a = byId.get(id)?.assignments.find(x => x.id === aid); if (a) a.revoked = true; return !!a; },
    async setSeatSuspension(id, aid, s) { const a = byId.get(id)?.assignments.find(x => x.id === aid); if (!a) return false; if (s) a.suspended = s; else delete a.suspended; return true; },
    async setSuspension(id, s) { const a = byId.get(id); if (!a) return false; if (s) a.suspended = s; else delete a.suspended; return true; },
  };
  const evidence = memoryEvidence();
  let n = 0;
  const access = makeAccess(store, {} as Providers, true, () => now, evidence, { devShortcut: true, newId: () => 'id' + (++n), maxDelegationDays: 30, joinSeats: false });
  const signIn = async (accountId: string) => { const { session } = await access.devSession(async () => ({ accountId, method: 'password' as const, receipt: 'r' + n++, authenticatedAt: now })); return access.select(session, byId.get(accountId)!.assignments[0].id); };
  return { access, evidence, signIn, byId, now: () => now, advance: (ms: number) => { now = new Date(now.getTime() + ms); } };
}
const person = (id: string, ...assignments: Assignment[]): Account => ({ id, personId: id, enabled: true, enrollment: null, synthetic: true, homeInstitution: assignments[0]?.institution === 'ministry' ? undefined : assignments[0]?.institution, assignments });
const asg = (id: string, role: string, institution: string, permissions: string[], extra: Partial<Assignment> = {}): Assignment => ({ id, role, institution, permissions, validFrom: new Date(t0.getTime() - day), ...extra });
const cast = () => [
  person('dc', asg('dc@m', 'deputy-commissioner', 'ministry', ['staff.assignment.approve'], { jurisdiction: 'mysuru' })),
  person('eo', asg('eo@a', 'executive-officer', 'temple-a', ['staff.assignment.approve', 'staff.offboard', 'staff.account.create', 'staff.session.end'], { jurisdiction: 'mysuru', eoFinal: true })),
  person('acc', asg('acc@a', 'access-administrator', 'temple-a', ['staff.account.create', 'staff.offboard', 'staff.session.end'], { jurisdiction: 'mysuru' })),
  person('tix', asg('tix@a', 'ticketing-administrator', 'temple-a', ['ticket.lookup'], { jurisdiction: 'mysuru' })),
  person('cash', asg('cash@a', 'cashier', 'temple-a', ['ticket.lookup'], { jurisdiction: 'mysuru' })),
  person('other', asg('o@b', 'cashier', 'temple-b', ['ticket.lookup'], { jurisdiction: 'mysuru' })),
];
const applied: string[] = [];
const apply = async (t: Account) => { applied.push(t.id); return null; };

test('password reset follows the chain: administrator for workers, EO for administrators, DC for the EO, nobody for the DC or for oneself', async () => {
  const w = world(cast());
  const acc = await w.signIn('acc'), eo = await w.signIn('eo'), dc = await w.signIn('dc');
  await w.access.resetPassword(acc, 'cash', 'forgot it', apply);
  await assert.rejects(w.access.resetPassword(acc, 'tix', 'forgot it', apply), { status: 403 });
  assert.deepEqual(applied, ['cash']);                                                                       // the worker yes, the administrator no
  await assert.rejects(w.access.resetPassword(acc, 'eo', 'forgot it', apply), { status: 403 });                // administrator cannot reset the EO
  await assert.rejects(w.access.resetPassword(acc, 'other', 'forgot it', apply), { status: 403 });             // another temple's worker
  await assert.rejects(w.access.resetPassword(acc, 'acc', 'forgot it', apply), { status: 403, message: 'own_password_use_change' });
  await assert.rejects(w.access.resetPassword(acc, 'cash', 'no', apply), { status: 400, message: 'reason_required' });
  await w.access.resetPassword(eo, 'tix', 'forgot it', apply);                                              // EO resets the administrator
  await assert.rejects(w.access.resetPassword(eo, 'dc', 'forgot it', apply), { status: 403, message: 'recovery_code_required' });
  await assert.rejects(w.access.resetPassword(eo, 'eo', 'forgot it', apply), { status: 403 });
  await w.access.resetPassword(dc, 'eo', 'EO lost the phone', apply);                                        // DC resets the EO
  assert.deepEqual(applied, ['cash', 'tix', 'eo']);
  // the target's sessions ended and every reset is evidenced with the reason
  assert.equal(w.byId.get('eo')!.sessionEpoch, 1);
  const events = (await w.evidence.all()).filter(e => e.action === 'password_reset');
  assert.equal(events.filter(e => e.outcome === 'allowed').length, 3);
  assert.ok(events.some(e => e.outcome === 'denied'));
});

test('suspension is immediate and reversible: sessions end, sign-in is refused, roles stay; the same chain decides; reinstate restores', async () => {
  const w = world(cast());
  const cashSession = await w.signIn('cash');
  const acc = await w.signIn('acc');
  await w.access.authorize(cashSession, 'ticket.lookup', { institution: 'temple-a', jurisdiction: 'mysuru' });
  await w.access.suspend(acc, 'cash', 'Cash discrepancy, under review', true);
  await assert.rejects(w.access.authorize(cashSession, 'ticket.lookup', { institution: 'temple-a', jurisdiction: 'mysuru' }), { status: 401 });
  await assert.rejects(w.signIn('cash'));                                                                    // cannot sign in while suspended
  assert.equal(w.byId.get('cash')!.suspended?.removalRequested, true);
  assert.equal(w.byId.get('cash')!.assignments[0].revoked, undefined);                                       // roles and history stay
  await assert.rejects(w.access.suspend(acc, 'cash', 'again please', false), { status: 403 });               // already suspended: refused
  await assert.rejects(w.access.suspend(acc, 'tix', 'not mine to suspend', false), { status: 403 });         // an administrator is the EO's to suspend
  await assert.rejects(w.access.suspend(acc, 'acc', 'myself', false), { status: 403 });
  await w.access.reinstate(acc, 'cash', 'Cleared after review');
  assert.equal(w.byId.get('cash')!.suspended, undefined);
  await w.signIn('cash');
  const ev = (await w.evidence.all()).map(e => e.action);
  assert.ok(ev.includes('account_suspended') && ev.includes('account_reinstated'));
});

test('permanent removal is the EO\'s: the access administrator cannot remove a worker, an administrator or the EO; the EO removes workers and administrators; only the DC ends an EO seat path', async () => {
  const w = world(cast());
  const acc = await w.signIn('acc'), eo = await w.signIn('eo');
  await assert.rejects(w.access.revokeAssignment(acc, 'cash', 'cash@a', 'offboarding'), { status: 403, message: 'eo_approval_required' });
  await assert.rejects(w.access.revokeAssignment(acc, 'eo', 'eo@a', 'offboarding'), { status: 403, message: 'dc_approval_required' });
  await assert.rejects(w.access.revokeAssignment(eo, 'eo', 'eo@a', 'offboarding'), { status: 403 });
  await assert.rejects(w.access.revokeAssignment(eo, 'dc', 'dc@m', 'offboarding'), { status: 403 });
  await w.access.revokeAssignment(eo, 'cash', 'cash@a', 'offboarding');
  await w.access.revokeAssignment(eo, 'tix', 'tix@a', 'offboarding');
  assert.equal(w.byId.get('cash')!.assignments[0].revoked, true);
  assert.equal(w.byId.get('eo')!.assignments[0].revoked, undefined);
});

test('delegation: a reason is required and recorded, the delegate must work at the same temple, and a delegate cannot pass it on', async () => {
  const eoAuth = (permission: string) => ({ reference: 'ORDER-1', permission, validFrom: new Date(t0.getTime() - day), validUntil: new Date(t0.getTime() + 90 * day), delegable: true });
  const accounts = cast();
  accounts[1].assignments[0].permissions = ['refund.approve', 'staff.assignment.approve'];
  accounts[1].assignments[0].authority = [eoAuth('refund.approve')];
  const w = world(accounts);
  const eo = await w.signIn('eo');
  const ask = (extra = {}) => ({ toAccountId: 'tix', permissions: ['refund.approve'], validUntil: new Date(t0.getTime() + 10 * day), instrument: 'Order 5/2026', reason: 'EO on leave 22 to 31 December', ...extra });
  await assert.rejects(w.access.delegate(eo, ask({ reason: '' })), { status: 400, message: 'reason_required' });
  await assert.rejects(w.access.delegate(eo, ask({ toAccountId: 'other' })), { status: 403, message: 'invalid_delegate' });                 // another temple's person
  await assert.rejects(w.access.delegate(eo, ask({ validUntil: new Date(t0.getTime() + 31 * day) })), { status: 400 });                     // beyond 30 days
  await assert.rejects(w.access.delegate(eo, ask({ toAccountId: 'eo' })), { status: 403 });                                                // to oneself
  const granted = await w.access.delegate(eo, ask());
  const given = w.byId.get('tix')!.assignments.find(a => a.id === granted.assignmentId)!;
  assert.equal(given.delegation?.reason, 'EO on leave 22 to 31 December');
  const acting = await w.signIn('tix');
  await assert.rejects(w.access.delegate(acting, ask({ toAccountId: 'cash' })), { status: 403 });                                          // no chains
  const ev = (await w.evidence.all()).find(e => e.action === 'delegation_granted');
  assert.equal(ev?.reason, 'EO on leave 22 to 31 December');
});

test('cross-temple: the access administrator of one temple sees, suspends and reinstates nobody at another temple', async () => {
  const w = world(cast());
  const acc = await w.signIn('acc');
  await assert.rejects(w.access.suspend(acc, 'other', 'not my temple', false), { status: 403 });
  await w.access.suspend(await w.signIn('eo'), 'cash', 'Under review', false);
  const otherAcc = person('acc2', asg('acc2@b', 'access-administrator', 'temple-b', ['staff.account.create', 'staff.offboard', 'staff.session.end'], { jurisdiction: 'mysuru' }));
  w.byId.set('acc2', otherAcc);
  const acc2 = await w.signIn('acc2');
  await assert.rejects(w.access.reinstate(acc2, 'cash', 'trying another temple\'s worker'), { status: 403 });
  await assert.rejects(w.access.resetPassword(acc2, 'cash', 'trying another temple\'s worker', apply), { status: 403 });
});

test('an acting arrangement stops working the moment it expires, even for a session that is already open', async () => {
  const eoAuth = (permission: string) => ({ reference: 'ORDER-1', permission, validFrom: new Date(t0.getTime() - day), validUntil: new Date(t0.getTime() + 90 * day), delegable: true });
  const accounts = cast();
  accounts[1].assignments[0].permissions = ['refund.approve', 'staff.assignment.approve'];
  accounts[1].assignments[0].authority = [eoAuth('refund.approve')];
  const w = world(accounts);
  const eo = await w.signIn('eo');
  const granted = await w.access.delegate(eo, { toAccountId: 'tix', permissions: ['refund.approve'], validUntil: new Date(t0.getTime() + 3 * day), instrument: 'Order 5/2026', reason: 'EO on leave for three days' });
  const actingSession = await w.signIn('tix');
  await w.access.select(actingSession, granted.assignmentId);                                                   // while valid it can be chosen
  w.advance(4 * day);
  await assert.rejects(w.access.select(await w.signIn('tix'), granted.assignmentId), { status: 403 });          // after the end date it is gone
});

test('multi-temple people: a seat can be suspended or removed at one temple only; the account and reset need the District Commissioner', async () => {
  const w = world([...cast(),
    person('eob', asg('eo@b', 'executive-officer', 'temple-b', ['staff.assignment.propose', 'staff.assignment.approve', 'staff.offboard', 'staff.account.create', 'staff.session.end'], { jurisdiction: 'mysuru', eoFinal: true })),
    person('multi', asg('m@b', 'ticketing-administrator', 'temple-b', ['ticket.lookup'], { jurisdiction: 'mysuru' }), asg('m@a', 'cashier', 'temple-a', ['ticket.lookup'], { jurisdiction: 'mysuru' }))]);
  const acc = await w.signIn('acc'), eo = await w.signIn('eo'), eob = await w.signIn('eob'), dc = await w.signIn('dc');
  // temple A's staff administrator cannot reset or suspend the whole identity; nor can the EO of either temple
  for (const [who, name] of [[acc, 'administrator'], [eo, 'EO A'], [eob, 'EO B']] as const) {
    await assert.rejects(w.access.resetPassword(who, 'multi', 'forgot it', apply), { status: 403, message: 'identity_authority_required' }, name);
    await assert.rejects(w.access.suspend(who, 'multi', 'urgent review', false), { status: 403, message: 'identity_authority_required' }, name);
  }
  assert.ok(!applied.includes('multi'));
  await w.access.resetPassword(dc, 'multi', 'Phone lost, identity checked', apply);
  assert.ok(applied.includes('multi'));
  // suspending one seat acts on that seat only, and only for the temple's own officer
  await assert.rejects(w.access.suspendSeat(eob, 'multi', 'm@a', 'not your temple', false), { status: 403 });
  await w.access.suspendSeat(acc, 'multi', 'm@a', 'Cash difference, under review');
  assert.ok(w.byId.get('multi')!.assignments[1].suspended && !w.byId.get('multi')!.assignments[0].suspended);
  assert.equal(w.byId.get('multi')!.suspended, undefined, 'the account is not suspended');
  const epoch = w.byId.get('multi')!.sessionEpoch ?? 0;
  const atB = await w.signIn('multi');                                                  // the person still signs in; the suspended seat gives no access
  await w.access.authorize(atB, 'ticket.lookup', { institution: 'temple-b', jurisdiction: 'mysuru' });
  await assert.rejects(w.access.authorize(atB, 'ticket.lookup', { institution: 'temple-a', jurisdiction: 'mysuru' }));
  await assert.rejects(w.access.suspendSeat(acc, 'multi', 'm@a', 'twice over please'), { status: 409, message: 'already_suspended' });
  await w.access.suspendSeat(acc, 'multi', 'm@a', 'Reviewed and cleared', true);
  assert.equal(w.byId.get('multi')!.assignments[1].suspended, undefined);
  // removing the seat at A keeps the sessions and the seat at B
  await w.access.revokeAssignment(eo, 'multi', 'm@a', 'role_change');
  assert.equal(w.byId.get('multi')!.sessionEpoch ?? 0, epoch + 0, 'no sign-out');
  await w.access.authorize(atB, 'ticket.lookup', { institution: 'temple-b', jurisdiction: 'mysuru' });
  // looking a person up by sign-in name gives the name only, and only to people who may propose roles
  assert.deepEqual(await w.access.findPersonToBring(eob, 'cash'), { accountId: 'cash', name: 'cash' });
  await assert.rejects(w.access.findPersonToBring(eob, 'nobody-here'), { status: 403 });
  await assert.rejects(w.access.findPersonToBring(await w.signIn('cash'), 'multi'), { status: 403 });
});

test('a delegated decision keeps the order\'s amount limit, never covers a request the delegate started, ends with the grant, and the officer keeps deciding', async () => {
  const eoAuth = (permission: string) => ({ reference: 'ORDER-1', permission, validFrom: new Date(t0.getTime() - day), validUntil: new Date(t0.getTime() + 90 * day), delegable: true, maximumAmountMinor: 500000 });
  const accounts = cast();
  accounts[1].assignments[0].permissions = ['refund.approve', 'staff.assignment.approve'];
  accounts[1].assignments[0].authority = [eoAuth('refund.approve')];
  const w = world(accounts);
  const eo = await w.signIn('eo');
  const granted = await w.access.delegate(eo, { toAccountId: 'tix', permissions: ['refund.approve'], validUntil: new Date(t0.getTime() + 3 * day), instrument: 'Order 5/2026', reason: 'EO on leave for three days' });
  const acting = w.byId.get('tix')!.assignments.find(a => a.id === granted.assignmentId)!;
  const ownSeat = w.byId.get('eo')!.assignments[0];
  const refund = (amountMinor: number, initiatorPersonId = 'clerk') => ({ institution: 'temple-a', jurisdiction: 'mysuru', initiatorPersonId, amountMinor });
  assert.ok(roleDecision(acting, 'refund.approve', refund(400000), 'tix', t0), 'inside the limit');
  assert.equal(roleDecision(acting, 'refund.approve', refund(600000), 'tix', t0), null, 'beyond the order\'s limit');
  assert.equal(roleDecision(acting, 'refund.approve', refund(100, 'tix'), 'tix', t0), null, 'not a request the delegate started');
  assert.equal(roleDecision(acting, 'staff.assignment.approve', refund(100), 'tix', t0), null, 'not a power that was not handed over');
  assert.equal(roleDecision(acting, 'refund.approve', refund(100), 'tix', new Date(t0.getTime() + 4 * day)), null, 'after the end');
  assert.equal(acting.authority?.[0].delegable, false, 'cannot be handed on');
  assert.ok(roleDecision(ownSeat, 'refund.approve', refund(400000), 'eo', t0), 'the officer still decides');
  await w.access.revokeDelegation(eo, 'tix', granted.assignmentId);
  await assert.rejects(w.access.select(await w.signIn('tix'), granted.assignmentId), { status: 403 });
});

test('transfer between temples: one reference, the origin offers, the destination accepts from the effective date, nobody decides their own, and the old seats end only on acceptance', async () => {
  const w = world([...cast(),
    person('eob', asg('eo@b', 'executive-officer', 'temple-b', ['staff.assignment.approve', 'staff.offboard'], { jurisdiction: 'mysuru', eoFinal: true }))]);
  let eo = await w.signIn('eo'), eob = await w.signIn('eob'); const acc = await w.signIn('acc');
  const date = (n: number) => new Date(t0.getTime() + n * day).toISOString().slice(0, 10);
  const offer = (extra = {}) => ({ accountId: 'tix', toInstitution: 'temple-b', roles: ['hundi-counter'], effectiveDate: date(2), reason: 'Posted to temple B', ...extra });
  await assert.rejects(w.access.transferOffer(acc, offer()), { status: 403 });                                     // not the officer
  await assert.rejects(w.access.transferOffer(eo, offer({ toInstitution: 'temple-a' })), { status: 400, message: 'same_temple' });
  await assert.rejects(w.access.transferOffer(eo, offer({ effectiveDate: date(-3) })), { message: 'invalid_effective_date' });
  await assert.rejects(w.access.transferOffer(eo, offer({ roles: ['executive-officer'] })), { status: 400 });          // the EO post is the DC's
  await assert.rejects(w.access.transferOffer(eo, offer({ accountId: 'other' })), { message: 'no_seat_here' });      // not a person of this temple
  const t = await w.access.transferOffer(eo, offer());
  assert.match(t.id, /^TR-[0-9A-Z]+$/); assert.equal(t.state, 'offered');
  await assert.rejects(w.access.transferOffer(eo, offer({ accountId: 'tix' })), { status: 409, message: 'transfer_already_open' });
  assert.ok(!w.byId.get('tix')!.assignments[0].revoked, 'nothing changes on the offer');
  await assert.rejects(w.access.transferDecide(eo, t.id, true, ''), { status: 404 });                              // the origin cannot accept its own offer
  await assert.rejects(w.access.transferDecide(eob, t.id, true, ''), { status: 409, message: 'not_yet_effective' });
  w.advance(2 * day); eo = await w.signIn('eo'); eob = await w.signIn('eob');
  const accepting = await w.access.transferDecide(eob, t.id, true, '');
  assert.equal(accepting.state, 'accepting');
  await w.access.grantAssignmentByDecision('tix', { ...asg('g@b', 'hundi-counter', 'temple-b', ['hundi.count.record'], { jurisdiction: 'mysuru' }), validFrom: new Date(w.now()) }, 'eob', 'transfer');
  const done = await w.access.transferFinish(eob, t.id, ['g@b']);
  assert.equal(done!.state, 'completed');
  const seats = w.byId.get('tix')!.assignments;
  assert.ok(seats.find(a => a.id === 'tix@a')!.revoked && seats.find(a => a.id === 'g@b') && !seats.find(a => a.id === 'g@b')!.revoked, 'old seat ended, new seat running');
  const mine = await w.access.transfersHere(eob); assert.deepEqual(mine.items.map(x => x.state), ['completed']);
  // rejection needs a reason; withdrawal belongs to the origin; a decided transfer cannot be decided again
  const t2 = await w.access.transferOffer(eo, offer({ accountId: 'cash', effectiveDate: date(2) }));
  await assert.rejects(w.access.transferDecide(eob, t2.id, false, ''), { message: 'reason_required' });
  assert.equal((await w.access.transferDecide(eob, t2.id, false, 'No vacancy at this temple')).state, 'rejected');
  await assert.rejects(w.access.transferDecide(eob, t2.id, true, ''), { status: 409 });
  const t3 = await w.access.transferOffer(eo, offer({ accountId: 'cash' }));
  assert.equal((await w.access.transferWithdraw(eo, t3.id)).state, 'withdrawn');
  assert.ok(!w.byId.get('cash')!.assignments[0].revoked, 'a rejected or withdrawn transfer changes nothing');
});
