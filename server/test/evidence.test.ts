import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { makeAccess } from '../src/access.ts';
import type { Account, Attempt, Audit, PhotoEvidence, Providers, Session, Store } from '../src/access.ts';
import { authorityAt, auditPack, auditRead, reconstruct } from '../src/audit.ts';
import { assertSafe, buildEvent, redactText, forwardOutbox, genesis, memoryEvidence, memoryMart, reconcileMart, verifyChain } from '../src/evidence.ts';
import type { EvidenceInput } from '../src/evidence.ts';
import { accessServer } from '../src/http.ts';

const base: EvidenceInput = { actor: 'p1', action: 'x', outcome: 'allowed', policyVersion: 'v', at: new Date('2026-01-01T00:00:00Z') };

test('evidence chain detects altered, deleted and reordered events', async () => {
  const log = memoryEvidence();
  for (let i = 0; i < 5; i++) await log.append({ ...base, action: 'a' + i });
  assert.deepEqual(verifyChain(log.events), { ok: true });
  assert.equal(log.events[0].prevHash, genesis);
  const tampered = structuredClone(log.events); tampered[2].outcome = 'denied';
  assert.deepEqual(verifyChain(tampered), { ok: false, brokenAt: 3, reason: 'content_altered' });
  assert.equal(verifyChain([...log.events.slice(0, 2), ...log.events.slice(3)]).reason, 'sequence_gap_or_reorder');
  assert.equal(verifyChain([log.events[1], log.events[0], ...log.events.slice(2)]).ok, false);
  const forged = structuredClone(log.events); forged[1] = buildEvent({ ...base, action: 'forged' }, 2, genesis);
  assert.equal(verifyChain(forged).ok, false);
});

test('credentials, government-ID values and biometric material are rejected from evidence', async () => {
  const log = memoryEvidence();
  for (const detail of [{ password: 'x' }, { otpCode: '123456' }, { photoFrame: 'a' }, { biometricTemplate: 'a' }, { enrollment: 'ref-1' }, { aadhaar: '1' }, { sessionCookie: 'c' },
    { note: '1234 5678 9012' }, { note: 'ABCDE1234F' }, { note: '/9j/' + 'A'.repeat(40) }, { nested: ['ok', '1234 5678 9012'] }]) {
    await assert.rejects(log.append({ ...base, detail }), /Evidence rejected/, JSON.stringify(detail));
  }
  await assert.rejects(log.append({ ...base, reason: '/9j/' + 'B'.repeat(40) }), /Evidence rejected/);
  assert.equal(log.events.length, 0);
});

test('chain verification survives a database round trip that turns undefined into null', async () => {
  const log = memoryEvidence();
  for (let i = 0; i < 3; i++) await log.append({ ...base, action: 'r' + i, detail: { a: 'x' } });
  // MongoDB's driver stores undefined as null by default; verification must not depend on that difference.
  const trip = log.events.map(e => ({ ...e, reason: null, role: null, detail: { ...e.detail, gone: null } }) as unknown as typeof e);
  assert.deepEqual(verifyChain(trip), { ok: true });
  trip[1].outcome = 'denied';
  assert.equal(verifyChain(trip).ok, false);
});

// Regression for the intermittent 503: a random UUID whose last group is 12 decimal digits (about 1 in 285) used to look like a
// government ID to the redaction guard, so a sign-in or authorization failed closed at random.
test('structured identifiers with long digit runs are accepted; lookalike IDs in free text are still rejected', async () => {
  const log = memoryEvidence();
  for (const correlation of ['5dde71f8-3ba3-4f50-916d-123456789012', '00000000-0000-4000-8000-000000000000', '123456789012', 'ABCDE1234F']) {
    await log.append({ ...base, correlation, record: correlation });
  }
  assert.equal(log.events.length, 4);
  const { randomUUID } = await import('node:crypto');
  for (let i = 0; i < 60000; i++) assertSafe({ ...base, correlation: randomUUID(), record: 'receipt-' + randomUUID() });   // ~200 of these end in 12 digits
  await assert.rejects(log.append({ ...base, reason: 'applicant 1234 5678 9012' }), /Evidence rejected/);
  await assert.rejects(log.append({ ...base, detail: { note: 'PAN ABCDE1234F' } }), /Evidence rejected/);
  await assert.rejects(log.append({ ...base, correlation: 'has space' }), /malformed identifier/);
  await assert.rejects(log.append({ ...base, actor: '/9j/' + 'A'.repeat(40) }), /malformed identifier/);
  assert.equal(redactText('1234 5678 9012'), '[redacted]');
  assert.equal(redactText('counter-01'), 'counter-01');
  assert.equal(redactText('x'.repeat(300)).length, 120);
});

function fixture() {
  const now = new Date(Date.now() - 1000);
  const mk = (id: string, assignments: Account['assignments']): Account => ({ id, personId: 'person-' + id, enabled: true, enrollment: 'enr-' + id, assignments });
  const accounts: Record<string, Account> = {
    cashier: mk('cashier', [{ id: 'c1', role: 'cashier', institution: 'kabbalamma', station: 'counter-01', permissions: ['ticket.issue'], validFrom: now },
      { id: 'c2', role: 'cashier', institution: 'kabbalamma', station: 'counter-02', permissions: ['ticket.issue'], validFrom: now }]),
    other: mk('other', [{ id: 'o1', role: 'cashier', institution: 'elsewhere', station: 'counter-01', permissions: ['ticket.issue'], validFrom: now }]),
    auditor: mk('auditor', [{ id: 'a1', role: 'auditor', institution: 'kabbalamma', caseId: 'audit-1', permissions: ['audit.read', 'audit.export'], validFrom: now }]),
    state: mk('state', [{ id: 's1', role: 'ministry-auditor', institution: 'ka-state', caseId: 'audit-2', permissions: ['audit.read', 'audit.export'], validFrom: now }]),
  };
  const attempts = new Map<string, Attempt>(); const used = new Set<string>(); const sessions = new Map<string, Session>(); const audit: Audit[] = []; const photo = new Map<string, PhotoEvidence>();
  let photoOk = true;
  const store: Store = {
    account: async id => accounts[id] ?? null,
    async newAttempt(a) { attempts.set(a.key, a); return true; },
    async consumeAttempt(k, d) { const v = attempts.get(k); if (!v || v.expiresAt <= d || used.has(k)) return null; used.add(k); return v; },
    async newSession(s) { sessions.set(s.key, s); },
    async session(k, d) { const v = sessions.get(k); return v && v.expiresAt > d ? v : null; },
    async rotateSession(k, s) { sessions.delete(k); sessions.set(s.key, s); return true; },
    async deleteSession(k) { sessions.delete(k); }, async audit(e) { audit.push(e); },
  };
  let n = 0;
  const providers: Providers = {
    async primary(proof) { return { accountId: proof, receipt: proof + (n++), method: 'password', authenticatedAt: new Date() }; },
    async startPhoto(attemptId, enrollment) { const id = 'cap-' + attemptId; photo.set(id, { attemptId, photoId: id, enrollment, liveness: photoOk, match: photoOk }); return { id, captureUrl: '#' }; },
    async photoResult(id) { return photo.get(id)!; },
  };
  return { accounts, audit, providers, now, setPhoto: (ok: boolean) => { photoOk = ok; }, store };
}
async function setup(failOutboxFor?: (i: EvidenceInput) => boolean) {
  const fx = fixture();
  const evidence = memoryEvidence({ failOutboxFor });
  const access = makeAccess(fx.store, fx.providers, false, () => new Date(), evidence, { fullAuth: true });
  const login = async (who: string, assignment?: string) => {
    const { attempt } = await access.start(who);
    let { session } = await access.complete(attempt);
    if (assignment) session = await access.select(session, assignment);
    return session;
  };
  return { ...fx, evidence, access, login };
}

test('an auditor can reconstruct sign-in, verification, role selection, denials and authority at a point in time', async () => {
  const { access, evidence, login, setPhoto, accounts } = await setup();
  setPhoto(false);
  await assert.rejects(login('cashier'), { status: 403 });
  setPhoto(true);
  const session = await login('cashier');
  assert.equal((await access.profile(session)).active, null);          // two assignments: explicit selection required
  await new Promise(r => setTimeout(r, 5));
  const t0 = new Date();
  await new Promise(r => setTimeout(r, 5));
  const s1 = await access.select(session, 'c1');
  await access.authorize(s1, 'ticket.issue', { institution: 'kabbalamma', station: 'counter-01' });
  await assert.rejects(access.authorize(s1, 'ticket.issue', { institution: 'kabbalamma', station: 'counter-02' }), { status: 403 });
  await assert.rejects(access.authorize(s1, 'ticket.issue', { institution: 'elsewhere', station: 'counter-01' }), { status: 403 });
  await new Promise(r => setTimeout(r, 5));
  const t1 = new Date();
  await new Promise(r => setTimeout(r, 5));
  const s2 = await access.select(s1, 'c2');
  await access.authorize(s2, 'ticket.issue', { institution: 'kabbalamma', station: 'counter-02' });
  await assert.rejects(access.select(s2, 'ghost'), { status: 403 });

  const events = evidence.events;
  assert.deepEqual(verifyChain(events), { ok: true });
  const report = reconstruct(events, 'person-cashier');
  assert.deepEqual(report.signIn.map(s => [s.step, s.outcome, s.reason]), [
    ['first_factor', 'allowed', null], ['photo', 'pending', null], ['photo', 'denied', 'photo_verification_failed'],
    ['first_factor', 'allowed', null], ['photo', 'pending', null], ['photo', 'allowed', null], ['session', 'allowed', null]]);
  assert.deepEqual(report.roleSelections.map(r => [r.assignmentId, r.outcome, r.role]), [['c1', 'allowed', 'cashier'], ['c2', 'allowed', 'cashier'], [null, 'denied', null]]);
  assert.equal(report.denials.length, 2);
  assert.ok(report.denials.every(d => d.assignmentId === 'c1' && d.role === 'cashier'));
  assert.deepEqual(report.roleSelections[0].grantedPermissions, ['ticket.issue']);
  assert.equal(authorityAt(events, 'person-cashier', t0), null);                       // before any selection
  assert.equal(authorityAt(events, 'person-cashier', t1)?.assignmentId, 'c1');
  assert.equal(authorityAt(events, 'person-cashier', new Date(Date.now() + 1000))?.assignmentId, 'c2');
  assert.equal(authorityAt(events, 'person-cashier', t1)?.validFrom, accounts.cashier.assignments[0].validFrom.toISOString());
  // Gaps are explicit, not claimed.
  assert.deepEqual(report.delegationChanges, []);
  const gaps = report.notImplemented.map(g => g.action);
  assert.deepEqual(gaps, ['offboarding approval chain / delegation approval']);   // everything the blueprint defines is implemented; this one has no defined step
  // Nothing secret or biometric in the chain.
  assert.doesNotMatch(JSON.stringify(events), /enr-cashier|\/9j\/|"(password|otp|code|frames?)":/i);
  // Every event carries the policy version and a hash link.
  assert.ok(events.every(e => e.policyVersion && e.hash.length === 64));
});

test('if evidence cannot be written the sensitive action fails closed', async () => {
  const { access, login } = await setup(input => input.action.startsWith('authorize:'));
  const session = await login('other', 'o1');
  await assert.rejects(access.authorize(session, 'ticket.issue', { institution: 'elsewhere', station: 'counter-01' }), /Outbox unavailable/);
});

test('queued, duplicate and out-of-order delivery to the mart is retained and reconciled', async () => {
  const log = memoryEvidence();
  for (let i = 0; i < 6; i++) await log.append({ ...base, action: 'e' + i, institution: 'kabbalamma', jurisdiction: 'd1' });
  const mart = memoryMart();
  mart.failNext = 3;                                                                            // the batch and two single-row retries fail: an outage
  assert.deepEqual(await forwardOutbox(log.outbox, mart, 4), { sent: 0, failed: 4, error: 'Mart unavailable' });          // outage: nothing lost
  assert.ok(log.outbox.every(item => item.status === 'pending'));
  assert.deepEqual(await forwardOutbox(log.outbox, mart, 4), { sent: 4, failed: 0 });          // replay in sequence order
  assert.deepEqual(await forwardOutbox(log.outbox, mart, 4), { sent: 2, failed: 0 });
  assert.equal(mart.rows.size, 6);
  assert.equal(reconcileMart(log.events, mart.arrivals).consistent, true);
  // Duplicate callback and out-of-order redelivery are tolerated; the mart stays idempotent.
  await mart.write([log.outbox[3].row, log.outbox[1].row, log.outbox[1].row]);
  assert.equal(mart.rows.size, 6);
  const report = reconcileMart(log.events, mart.arrivals);
  assert.equal(report.outOfOrder, true);
  assert.equal(report.duplicates, 2);
  assert.equal(report.consistent, true);
  // Missing and altered rows are detected.
  const missing = [...mart.arrivals].filter(r => r.seq !== 3);
  assert.deepEqual(reconcileMart(log.events, missing).missing, [3]);
  const altered = mart.arrivals.map(r => r.seq === 2 ? { ...r, hash: 'f'.repeat(64) } : r);
  assert.deepEqual(reconcileMart(log.events, altered).altered, [2]);
  // Rows carry scope and lineage, and no secret fields.
  const row = log.outbox[0].row;
  for (const column of ['institution', 'jurisdiction', 'role', 'assignment_id', 'prev_hash', 'hash', 'corrects', 'approvals', 'policy_version']) assert.ok(column in row, column);
  assert.doesNotMatch(Object.keys(row).join(','), /password|otp|photo|enrol|token/i);
});

test('audit reads and exports are scoped, access-controlled and themselves evidenced', async t => {
  const { access, evidence, login } = await setup();
  const origin = 'https://portal.example.test';
  const server = accessServer(access, origin, undefined, undefined, false, evidence).listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port;
  const get = (path: string, session: string) => fetch(base + path, { headers: { cookie: '__Host-myp_session=' + session } });

  const cashier = await login('cashier', 'c1');
  await access.authorize(cashier, 'ticket.issue', { institution: 'kabbalamma', station: 'counter-01' });
  const other = await login('other', 'o1');
  await access.authorize(other, 'ticket.issue', { institution: 'elsewhere', station: 'counter-01' });

  assert.equal((await get('/v1/audit/events', cashier)).status, 403);                 // a cashier cannot read evidence
  assert.equal((await get('/v1/audit/pack', other)).status, 403);
  assert.equal((await get('/v1/audit/events', 'x'.repeat(43))).status, 401);
  assert.ok(evidence.events.some(e => e.action === 'authorize:audit.read' && e.outcome === 'denied' && e.actor === 'person-cashier'));

  const auditor = await login('auditor', 'a1');
  const response = await get('/v1/audit/events', auditor);
  assert.equal(response.status, 200);
  const body = await response.json() as { chainOk: boolean; events: { institution?: string; actor: string }[] };
  assert.equal(body.chainOk, true);
  assert.ok(body.events.length > 0);
  assert.ok(body.events.every(e => e.institution === 'kabbalamma'));                   // no other temple, no unscoped sign-in events
  assert.ok(!body.events.some(e => e.actor === 'person-other'));

  const pack = await (await get('/v1/audit/pack', auditor)).json() as ReturnType<typeof auditPack>;
  assert.equal(pack.manifest.fullChainVerified, true);
  assert.equal(pack.manifest.scopedContentIntact, true);
  assert.ok(Array.isArray((pack as { policyDecisions?: unknown[] }).policyDecisions) && (pack as { policyDecisions: { proposedApplied: boolean }[] }).policyDecisions.every(p => p.proposedApplied === false));
  assert.ok(pack.lifecycleGaps.some(g => g.action === 'offboarding approval chain / delegation approval'));
  assert.doesNotMatch(JSON.stringify(pack), /enr-|password|\/9j\//);
  // The reads and the export are evidence.
  const reads = evidence.events.filter(e => e.action === 'audit.read' || e.action === 'audit.export');
  assert.deepEqual(reads.map(e => e.action), ['audit.read', 'audit.export']);
  assert.ok(reads.every(e => e.actor === 'person-auditor' && e.assignmentId === 'a1' && e.institution === 'kabbalamma' && e.detail?.chainOk === true));

  const state = await login('state', 's1');
  const statewide = await (await get('/v1/audit/events', state)).json() as { events: { institution?: string }[] };
  assert.ok(statewide.events.some(e => !e.institution));                                // statewide auditor also sees sign-in events
  const unscoped = await (await get('/v1/audit/events', state)).json() as { events: { institution?: string }[] };
  assert.ok(unscoped.events.every(e => !e.institution || e.institution === 'ka-state'));

  // Dashboard to evidence drawer with lineage drill-down.
  const page = await (await get('/audit', auditor)).text();
  const first = /href="\/audit\?event=(\d+)"/.exec(page)!;
  const drawerPage = await (await get('/audit?event=' + first[1], auditor)).text();
  assert.match(drawerPage, /role="dialog" aria-modal="true"[\s\S]+data-drawer-close[\s\S]+Lineage/);
  assert.equal((await get('/audit?event=999999', auditor)).status, 404);
  const raw = await auditRead(access, evidence, auditor, 'audit.read');
  assert.ok(raw.visible.length > 0);
});
