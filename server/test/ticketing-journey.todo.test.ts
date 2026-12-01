// Acceptance spec for the first temple ticketing release. Register IDs preserve the control trace for each scenario.
import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createDemo, demoApprover, demoLogin, demoPerson } from '../dev/demo.ts';
import { forwardOutbox, verifyChain } from '../src/evidence.ts';

const todo = (name: string, trace: string) => test.todo(name + ' [' + trace + ']');

async function journey() {
  const origin = 'http://localhost:8090';
  // Keep the test clock within the fixture assignment's validity and test the exact IST date boundary.
  let now = new Date();
  const effectiveOn = new Date(now.getTime() + 2 * 86400_000).toISOString().slice(0, 10);
  const boundary = Date.parse(effectiveOn + 'T00:00:00+05:30');
  const { server, password, evidence, mart } = await createDemo({
    MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', MYPRAYER_DEMO_ROSTER: 'synthetic',
  }, origin, () => now);

  // Use the real Node HTTP handler without binding a port so this acceptance test also runs in a restricted sandbox.
  const request = async (url: string, cookie = '', body?: object) => {
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
      url, method: body ? 'POST' : 'GET', headers: { cookie, origin, 'content-type': 'application/json' },
    }) as IncomingMessage;
    return new Promise<{ status: number; cookie: string; html: string }>(resolve => {
      let status = 0, nextCookie = '';
      const res = {
        writeHead(code: number, headers: Record<string, string | string[]>) {
          status = code;
          const cookies = headers['set-cookie'];
          nextCookie = Array.isArray(cookies) ? cookies.find(value => value.startsWith('__Host-myp_session=') && !value.includes('Max-Age=0;'))?.split(';')[0] ?? '' : '';
        },
        end(content: string | Buffer) { resolve({ status, cookie: nextCookie, html: String(content) }); },
      } as unknown as ServerResponse;
      server.emit('request', req, res);
    });
  };
  const signIn = async (login: string, assignment: string) => {
    const auth = await request('/v1/dev/sign-in', '', { login, password });
    assert.equal(auth.status, 200);
    const selected = await request('/v1/assignment', auth.cookie, { assignment });
    assert.equal(selected.status, 200);
    return selected.cookie;
  };
  const add = async (cookie: string, kind: 'darshan' | 'seva') => {
    const result = await request('/v1/ticketing/items', cookie, { name: 'Temple service <sample>', kind });
    assert.equal(result.status, 201);
    return JSON.parse(result.html) as { item: { id: string; kind: string }; drawerUrl: string };
  };
  const propose = async (cookie: string, id: string) => {
    const result = await request('/v1/ticketing/tariffs', cookie, { item: id, amount: '125.50', effectiveOn, reason: 'Fictitious proposal' });
    assert.equal(result.status, 201);
    return (JSON.parse(result.html) as { tariff: { id: string } }).tariff.id;
  };
  const approve = (cookie: string, tariff: string) => request('/v1/ticketing/tariffs/approve', cookie, { tariff, reason: 'Fictitious review' });
  return { request, signIn, add, propose, approve, evidence, mart, effectiveOn, setTime: (ms: number) => { now = new Date(boundary + ms); } };
}

test('tariff approval: a tariff change needs an approver other than its proposer and is effective-dated [RN-18.8-numbering; ENG-two-person-sensitive-changes]', async () => {
  const run = await journey();
  const proposer = await run.signIn(demoLogin, 'executive-officer@temple-a');
  const reviewer = await run.signIn(demoApprover, 'appointed-administrator@temple-a');
  const { item, drawerUrl } = await run.add(proposer, 'seva');
  assert.equal(item.kind, 'seva');
  const tariff = await run.propose(proposer, item.id);
  const duplicate = await run.request('/v1/ticketing/tariffs', proposer, {
    item: item.id, amount: '80', effectiveOn: run.effectiveOn, reason: 'Same effective date',
  });
  assert.equal(duplicate.status, 409);
  const invalid = await run.request('/v1/ticketing/tariffs', proposer, {
    item: item.id, amount: '80.001', effectiveOn: '2099-02-31', reason: 'Invalid calendar date',
  });
  assert.equal(invalid.status, 400);

  const pending = await run.request(drawerUrl, reviewer);
  assert.match(pending.html, /<aside data-drawer.*Awaiting approval/s);
  assert.match(pending.html, /Temple service &lt;sample&gt;/);
  const decisions = await Promise.all([run.approve(reviewer, tariff), run.approve(reviewer, tariff)]);
  assert.deepEqual(decisions.map(result => result.status).sort(), [200, 409]);
  const approved = await run.request(drawerUrl, proposer);
  assert.match(approved.html, /125\.50 · Approved/);
  assert.match(approved.html, new RegExp(run.effectiveOn));
  assert.doesNotMatch(approved.html, /125\.50 · Effective/);

  run.setTime(-1);
  assert.doesNotMatch((await run.request(drawerUrl, await run.signIn(demoLogin, 'executive-officer@temple-a'))).html, /125\.50 · Effective/);
  run.setTime(0);
  assert.match((await run.request(drawerUrl, await run.signIn(demoLogin, 'executive-officer@temple-a'))).html, /125\.50 · Effective/);

  const events = await run.evidence.all();
  const proposed = events.find(e => e.action === 'ticketing.tariff.propose' && e.record === tariff);
  assert.equal(proposed?.actor, demoPerson);
  assert.equal(proposed?.detail?.amountMinor, 12550);
  const approvals = events.filter(e => e.action === 'ticketing.tariff.approve' && e.outcome === 'allowed');
  assert.equal(approvals.length, 1);
  assert.equal(approvals[0].actor, demoApprover);
  assert.equal(approvals[0].institution, 'syn-temple-a');
  assert.deepEqual(approvals[0].approvals, [proposed?.id]);
  assert.match(String(approvals[0].detail?.authorityReference), /SYN-AUTH/);
  assert.equal(verifyChain(events).ok, true);
  await forwardOutbox(run.evidence, run.mart, 1000);
  assert.equal(run.mart.rows.get(approvals[0].id)?.outcome, 'allowed');
});

test('tariff approval: self-approval and out-of-scope approvers are rejected and evidenced [ENG-two-person-sensitive-changes]', async () => {
  const run = await journey();
  const proposer = await run.signIn(demoLogin, 'executive-officer@temple-a');
  const { item, drawerUrl } = await run.add(proposer, 'darshan');
  assert.equal(item.kind, 'darshan');
  const tariff = await run.propose(proposer, item.id);

  const samePerson = await run.signIn(demoLogin, 'appointed-administrator@temple-a');
  const wrongTemple = await run.signIn(demoApprover, 'appointed-administrator@temple-b');
  const cashier = await run.signIn(demoLogin, 'cashier@temple-a');
  assert.equal((await run.approve(samePerson, tariff)).status, 403);
  const foreign = await run.approve(wrongTemple, tariff);
  assert.equal(foreign.status, 403);
  assert.deepEqual(foreign, await run.approve(wrongTemple, '00000000-0000-0000-0000-000000000000'));
  assert.equal((await run.approve(cashier, tariff)).status, 403);
  assert.equal((await run.request(drawerUrl, wrongTemple)).status, 404);
  assert.equal((await run.request(drawerUrl, cashier)).status, 403);
  assert.match((await run.request(drawerUrl, samePerson)).html, /Awaiting approval/);

  const all = await run.evidence.all();
  const decisions = all.filter(e => e.action === 'ticketing.tariff.approve' && e.record === tariff);
  assert.deepEqual(decisions.map(e => [e.outcome, e.reason, e.actor, e.detail?.assignmentInstitution]), [
    ['denied', 'self_approval', demoPerson, 'syn-temple-a'],
    ['denied', 'permission_denied', demoPerson, 'syn-temple-a'],
  ]);
  assert.ok(decisions.every(e => e.institution === 'syn-temple-a'));
  // Tenant boundary: the other temple's attempt is evidenced under its own temple, with only a digest of the reference it supplied.
  const foreignAttempt = all.filter(e => e.action === 'ticketing.tariff.approve' && e.actor === demoApprover && e.reason === 'temple_scope_mismatch');
  assert.equal(foreignAttempt.length, 1, 'the real tariff; the unknown ID is a plain permission_denied');
  assert.ok(foreignAttempt.every(e => e.institution === 'syn-temple-b' && !e.record && e.detail?.crossTenant === true && typeof e.detail?.referenceDigest === 'string'));
  assert.equal(verifyChain(all).ok, true);
  await forwardOutbox(run.evidence, run.mart, 1000);
  for (const event of [...decisions, ...foreignAttempt]) assert.equal(run.mart.rows.get(event.id)?.outcome, 'denied');
});

todo('booking/payment: a duplicate payment callback does not create a second ticket', 'RN-18.8-numbering; RN-18.16-18-reconciliation');
todo('booking/payment: a failed or late callback is retained and replayed idempotently', 'RN-18.10-tamper-evident-log');
todo('ticket/receipt: numbers are unique and sequential per series, and a duplicate number is blocked', 'RN-18.8-numbering');
todo('ticket/receipt: the QR verifies against the server and an altered or foreign QR fails', 'RN-18.9-qr');
todo('print: printing happens on a named counter and printer assigned to the cashier, with fresh face/liveness step-up', 'RN-18.11-identity');
todo('print: an out-of-scope counter or unassigned cashier cannot print', 'RN-18.11-identity');
todo('reprint: needs a recorded reason and independent supervisor approval, and carries a DUPLICATE/REPRINT mark', 'RN-18.8-numbering');
todo('reprint: the operator cannot approve their own reprint', 'RN-18.11-identity; ENG-two-person-sensitive-changes');
todo('gate verification: a valid ticket admits once; a reused, refunded or other-temple ticket is refused', 'RN-18.9-qr');
todo('gate verification: offline gate scans replay in order and are flagged for scrutiny', 'RN-18.10-tamper-evident-log');
todo('refund/settlement: a refund is approved independently and reconciles to the counter, shift and day statements', 'RN-18.16-18-reconciliation');
todo('lineage: every step above is reconstructable by an auditor from the evidence chain and reaches the mart without duplicates', 'RN-18.23-audit-trail; ENG-outbox-lineage');
