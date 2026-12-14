// Packaged-run check (disposable CI Mongo only, synthetic data): idempotency and atomicity of the lifecycle operations against a REAL MongoDB.
// Run inside the staff container by deploy/wave2/extended-checks.sh. Development only; never copied into the production image.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { makeAccess } from '../src/access.ts';
import type { Account, Assignment, Providers, RosterRequest } from '../src/access.ts';
import { mongoStore } from '../src/mongo.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { verifyChain } from '../src/evidence.ts';
import { recordRosterImport } from '../src/roster-import.ts';

if (process.env.MYPRAYER_ENVIRONMENT !== 'development') throw new Error('development only');
const client = new MongoClient(process.env.MONGODB_URI!, { serverSelectionTimeoutMS: 8000 });
await client.connect();
const db = client.db(process.env.MONGODB_DB!);
const run = randomBytes(3).toString('hex');
const id = (name: string) => 'plc-' + run + '-' + name;
const day = 86400000, now = new Date();
const asg = (name: string, role: string, institution: string, permissions: string[], extra: Partial<Assignment> = {}): Assignment => ({ id: id(name), role, institution, permissions, validFrom: new Date(now.getTime() - day), ...extra });
const person = (name: string, ...assignments: Assignment[]): Account => ({ id: id(name), personId: id(name), enabled: true, enrollment: null, synthetic: true, assignments });
const accounts = db.collection<Account>('staff_accounts');
const temple = id('temple'), small = id('small');
const approverAuthority = [{ reference: 'PLC-ORDER', permission: 'staff.assignment.approve', validFrom: new Date(now.getTime() - day), validUntil: new Date(now.getTime() + 30 * day) }];
const cast = {
  vendor: person('vendor', asg('vs', 'vendor-roster-sponsor', temple, ['roster.propose'], { contract: { vendor: 'plc-vendor', rosterRef: 'R1', sponsorInstitution: temple, endsOn: new Date(now.getTime() + 20 * day), rosterActive: true, duties: ['counter'] } })),
  sponsor: person('sponsor', asg('ts', 'temple-sponsor', temple, ['roster.confirm']), asg('ts-small', 'temple-sponsor', small, ['roster.confirm'])),
  approver: person('approver', asg('ga', 'executive-officer', temple, ['staff.assignment.approve'], { eoFinal: true, authority: approverAuthority })),
  worker: person('worker'),
  vendorSmall: person('vendor-small', asg('vs-small', 'vendor-roster-sponsor', small, ['roster.propose'], { contract: { vendor: 'plc-vendor', rosterRef: 'R2', sponsorInstitution: small, endsOn: new Date(now.getTime() + 20 * day), rosterActive: true, duties: ['counter'] } })),
  workerSmall: person('worker-small'),
  expiring: person('expiring', asg('gone', 'cashier', temple, ['ticket.lookup'], { validUntil: new Date(now.getTime() - 1000) })),
  idle: person('idle', asg('idle-a', 'cashier', temple, ['ticket.lookup'])),
};
const store = await mongoStore(db);
const evidence = await mongoEvidence(db);
await accounts.insertMany(Object.values(cast).map(a => ({ ...a })));
const access = makeAccess(store, {} as Providers, true, () => new Date(), evidence, { devShortcut: true });
const signIn = async (account: Account, assignmentId: string) => access.select((await access.devSession(async () => ({ accountId: account.id, method: 'password' as const, receipt: id('r' + Math.random()), authenticatedAt: new Date() }))).session, assignmentId);
const count = async (action: string, subject?: string) => (await evidence.all()).filter(e => e.action === action && e.outcome !== 'denied' && (!subject || e.detail?.subject === subject)).length;

// 1. Evidence append is atomic under contention: contiguous sequence, one linear chain, every event queued in the outbox.
const before = (await evidence.all()).length;
await Promise.all(Array.from({ length: 25 }, (_, i) => evidence.append({ actor: id('contender'), action: 'packaged.contention', outcome: 'allowed', correlation: id('c' + i), policyVersion: 'packaged-check', at: new Date() })));
const all = await evidence.all();
assert.equal(all.length, before + 25);
assert.deepEqual(all.map(e => e.seq), all.map((_, i) => i + 1));
assert.equal(verifyChain(all).ok, true);
console.log('evidence contention ok');

// 2. addAssignment is idempotent by assignment id, also when raced.
const extra = asg('extra', 'cashier', temple, ['ticket.lookup']);
assert.deepEqual(await Promise.all(Array.from({ length: 6 }, () => store.addAssignment!(cast.worker.id, extra))), Array(6).fill(true));
assert.equal(((await accounts.findOne({ id: cast.worker.id }))!.assignments).filter(a => a.id === extra.id).length, 1);
console.log('addAssignment idempotent ok');

// 3. Roster workflow, raced retries: same key => one request and one event; concurrent confirm and approve => one winner each, one assignment.
const vendorSession = await signIn(cast.vendor, id('vs'));
const proposal = { key: 'packaged-key-' + run, subjectAccountId: cast.worker.id, role: 'cashier', permissions: ['ticket.lookup'], validUntil: new Date(now.getTime() + 10 * day), station: 'counter-1', contract: { rosterRef: 'R1', duties: ['counter'], endsOn: new Date(now.getTime() + 15 * day) } };
const proposed = await Promise.all(Array.from({ length: 4 }, () => access.roster.propose(vendorSession, proposal)));
assert.equal(new Set(proposed.map(p => p.requestId)).size, 1);
assert.equal(await count('roster_proposed', cast.worker.personId), 1);
const requestId = proposed[0].requestId;
const sponsorSession = await signIn(cast.sponsor, id('ts'));
const confirmed = await Promise.all(Array.from({ length: 3 }, () => access.roster.confirm(sponsorSession, requestId)));
assert.ok(confirmed.every(c => c.state === 'confirmed'));
assert.equal(await count('roster_confirmed', cast.worker.personId), 1);
const approverSession = await signIn(cast.approver, id('ga'));
const approved = await Promise.all(Array.from({ length: 4 }, () => access.roster.approve(approverSession, requestId)));
assert.equal(new Set(approved.map(a => a.assignmentId)).size, 1);
assert.equal((await accounts.findOne({ id: cast.worker.id }))!.assignments.filter(a => a.id === approved[0].assignmentId).length, 1);
assert.equal(await count('roster_approved', cast.worker.personId), 1);
console.log('roster idempotency ok');

// 4. No authorised approver at the small temple: the request stays pending with an exception owner, grants nothing, and writes one event.
const smallSession = await signIn(cast.vendorSmall, id('vs-small'));
const pending = await access.roster.propose(smallSession, { ...proposal, key: 'packaged-small-' + run, subjectAccountId: cast.workerSmall.id, contract: { rosterRef: 'R2', duties: ['counter'], endsOn: new Date(now.getTime() + 15 * day) } });
const routed = await Promise.all([access.roster.confirm(await signIn(cast.sponsor, id('ts-small')), pending.requestId), access.roster.confirm(await signIn(cast.sponsor, id('ts-small')), pending.requestId)]);
assert.ok(routed.every(r => r.state === 'exception'));
assert.equal((await accounts.findOne({ id: cast.workerSmall.id }))!.assignments.length, 0);
assert.equal(await count('approval_exception'), 1);
assert.equal((await db.collection<RosterRequest>('staff_roster_requests').findOne({ id: pending.requestId }))!.state, 'exception');
console.log('exception routing ok');

// 5. Expiry evidence: the once-only mark lets exactly one of two concurrent sweeps write the event.
const sweeps = await Promise.all([access.sweepExpired(), access.sweepExpired()]);
assert.ok(sweeps.reduce((n, s) => n + s.recorded, 0) >= 1);
assert.equal(await count('assignment_expired', cast.expiring.personId), 1);
assert.deepEqual(await access.sweepExpired(), { recorded: 0 });
assert.deepEqual([await store.markExpiryRecorded!(cast.idle.id, id('idle-a'), true), await store.markExpiryRecorded!(cast.idle.id, id('idle-a'), true)], [true, false]);
await store.markExpiryRecorded!(cast.idle.id, id('idle-a'), false);
console.log('expiry evidence ok');

// 6. Idle expiry: only one of several concurrent requests deletes the session and records the event.
const idleSession = await signIn(cast.idle, id('idle-a'));
const later = makeAccess(store, {} as Providers, true, () => new Date(Date.now() + 60000), evidence, { devShortcut: true, idleSeconds: 30 });
const results = await Promise.allSettled(Array.from({ length: 3 }, () => later.authorize(idleSession, 'ticket.lookup', { institution: temple })));
assert.ok(results.every(r => r.status === 'rejected'));
assert.equal(await count('session_idle_expired'), 1);
console.log('idle expiry ok');

// 7. Roster import evidence: written once per assignment even when run twice.
const row = { personId: id('imported'), assignments: [asg('imp-1', 'cashier', temple, ['ticket.lookup']), asg('imp-2', 'cashier', temple, ['ticket.lookup'])] };
assert.deepEqual(await recordRosterImport(evidence, row, 'operator:roster-import', new Date()), { written: 2 });
assert.deepEqual(await recordRosterImport(evidence, row, 'operator:roster-import', new Date()), { written: 0 });
console.log('roster import evidence ok');

assert.equal(verifyChain(await evidence.all()).ok, true);
console.log('packaged lifecycle checks passed');
await client.close();
