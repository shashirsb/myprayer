// Temple registry, onboarding, ticketing module activation and two-temple isolation (synthetic data, in-memory demo stores).
import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createDemo, demoApprover, demoLogin, demoPerson, demoRegistryApprover, demoRegistryOperator } from '../dev/demo.ts';
import { verifyChain } from '../src/evidence.ts';
import { backfillEvent, backfillRecord, ticketingRefusal } from '../src/registry.ts';

const origin = 'http://localhost:8090';
async function harness() {
  const demo = await createDemo({ MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', MYPRAYER_DEMO_ROSTER: 'synthetic' }, origin);
  const request = async (url: string, cookie = '', body?: object) => {
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
      url, method: body ? 'POST' : 'GET', headers: { cookie, origin, 'content-type': 'application/json' },
    }) as IncomingMessage;
    return new Promise<{ status: number; cookie: string; text: string; json: () => Record<string, any> }>(resolve => {
      let status = 0, nextCookie = '';
      const res = {
        writeHead(code: number, headers: Record<string, string | string[]>) {
          status = code;
          const cookies = headers['set-cookie'];
          nextCookie = Array.isArray(cookies) ? cookies.find(v => v.startsWith('__Host-myp_session=') && !v.includes('Max-Age=0;'))?.split(';')[0] ?? '' : '';
        },
        end(content: string | Buffer) { const text = String(content); resolve({ status, cookie: nextCookie, text, json: () => JSON.parse(text) }); },
      } as unknown as ServerResponse;
      demo.server.emit('request', req, res);
    });
  };
  const signIn = async (login: string, assignment: string) => {
    const auth = await request('/v1/dev/sign-in', '', { login, password: demo.password });
    assert.equal(auth.status, 200, 'sign-in ' + login);
    const selected = await request('/v1/assignment', auth.cookie, { assignment });
    assert.equal(selected.status, 200, 'select ' + assignment);
    return selected.cookie;
  };
  const events = () => demo.evidence.all();
  const enable = async (temple: string, state: string, kinds: string[], approverAssignment = 'registry-approver@syn-state@syn-dist-1') => {
    const operator = await signIn(demoRegistryOperator, 'registry-operator@syn-state');
    const approver = await signIn(demoRegistryApprover, approverAssignment);
    const proposed = await request('/v1/registry/changes', operator, { temple, state, reason: 'Synthetic activation', ...Object.fromEntries(kinds.map(k => [k, 'on'])) });
    assert.equal(proposed.status, 201, proposed.text);
    const decided = await request('/v1/registry/changes/approve', approver, { change: proposed.json().change, reason: 'Synthetic decision' });
    assert.equal(decided.status, 200, decided.text);
    return proposed.json().change as string;
  };
  return { ...demo, request, signIn, events, enable };
}

test('registry onboarding: a new temple gets a permanent unique ID only after an independent, in-scope approval [ENG-two-person-sensitive-changes]', async () => {
  const h = await harness();
  const operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const body = { id: 'syn-temple-d', name: 'Synthetic Temple D', jurisdiction: 'syn-dist-1', reason: 'Synthetic onboarding' };
  const proposed = await h.request('/v1/registry/temples', operator, body);
  assert.equal(proposed.status, 201);
  const change = proposed.json().change as string;
  assert.equal(h.registryStore.temples.has('syn-temple-d'), false, 'nothing is registered before approval');

  assert.equal((await h.request('/v1/registry/temples', operator, body)).status, 409, 'second pending onboarding of the same ID');
  assert.equal((await h.request('/v1/registry/temples', operator, { ...body, id: 'syn-temple-a' })).status, 409, 'existing ID is taken');
  assert.equal((await h.request('/v1/registry/temples', operator, { ...body, id: 'Bad ID!' })).status, 400);
  assert.equal((await h.request('/v1/registry/temples', operator, { ...body, id: 'syn-temple-e', jurisdiction: 'no-such-district' })).status, 400);
  const district2 = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state@syn-dist-2');
  assert.equal((await h.request('/v1/registry/temples', district2, { ...body, id: 'syn-temple-e' })).status, 403, 'operator outside the jurisdiction');
  const templeOfficer = await h.signIn(demoLogin, 'executive-officer@temple-a');
  assert.equal((await h.request('/v1/registry/temples', templeOfficer, { ...body, id: 'syn-temple-f' })).status, 403, 'temple staff cannot onboard');

  // The super test user holds both registry roles; it proposed nothing here, so propose as it and try to approve as it.
  const superOperator = await h.signIn(demoLogin, 'registry-operator@state');
  const own = await h.request('/v1/registry/temples', superOperator, { ...body, id: 'syn-temple-g', reason: 'Self approval probe' });
  assert.equal(own.status, 201);
  const superApprover = await h.signIn(demoLogin, 'registry-approver@state');
  assert.equal((await h.request('/v1/registry/changes/approve', superApprover, { change: own.json().change, reason: 'Self' })).status, 403);

  const wrongDistrict = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-2');
  assert.equal((await h.request('/v1/registry/changes/approve', wrongDistrict, { change, reason: 'Other district' })).status, 403);
  const approver = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  const decisions = await Promise.all([1, 2].map(() => h.request('/v1/registry/changes/approve', approver, { change, reason: 'Synthetic decision' })));
  assert.deepEqual(decisions.map(d => d.status).sort(), [200, 409]);
  const record = h.registryStore.temples.get('syn-temple-d')!;
  assert.deepEqual([record.ticketing.state, record.version, record.origin, record.stateScope], ['disabled', 1, 'onboarding', 'syn-state']);

  const all = await h.events();
  const proposal = all.find(e => e.action === 'registry.temple.onboard.propose' && e.record === change)!;
  const decided = all.filter(e => e.action === 'registry.temple.onboard.approve' && e.record === change);
  assert.deepEqual(decided.map(e => [e.outcome, e.reason ?? null, e.actor]).sort(), [
    ['allowed', null, demoRegistryApprover], ['denied', 'change_already_decided', demoRegistryApprover], ['denied', 'temple_scope_mismatch', demoRegistryApprover],
  ].sort());
  const allowed = decided.find(e => e.outcome === 'allowed')!;
  assert.deepEqual(allowed.approvals, [proposal.id]);
  assert.equal(allowed.institution, 'syn-temple-d');
  assert.deepEqual([allowed.detail?.beforeState, allowed.detail?.afterState, allowed.detail?.afterVersion], ['none', 'disabled', 1]);
  assert.match(String(allowed.detail?.authorityReference), /SYN-AUTH-registry-approver/);
  assert.ok(all.some(e => e.action === 'registry.temple.onboard.approve' && e.reason === 'self_approval' && e.actor === demoPerson));
  assert.ok(all.some(e => e.action === 'registry.temple.onboard.propose' && e.reason === 'temple_scope_mismatch' && e.detail?.assignmentJurisdiction === 'syn-dist-2'));
  assert.ok(all.some(e => e.action === 'registry.temple.onboard.propose' && e.reason === 'permission_denied' && e.actor === demoPerson));
  assert.equal(verifyChain(all).ok, true);
});

test('module activation: catalogue and tariff writes follow the temple ticketing state and enabled kinds; reads keep existing records', async () => {
  const h = await harness();
  const officerB = await h.signIn(demoLogin, 'executive-officer@temple-b');
  const create = (cookie: string, kind: string, name = 'Synthetic ' + kind) => h.request('/v1/ticketing/items', cookie, { name, kind });
  const disabled = await create(officerB, 'seva');
  assert.deepEqual([disabled.status, disabled.json().error], [409, 'ticketing_disabled']);

  await h.enable('syn-temple-b', 'setup', ['seva']);
  const item = await create(officerB, 'seva');
  assert.equal(item.status, 201);
  assert.deepEqual((await create(officerB, 'darshan')).json().error, 'service_kind_not_enabled');
  const effectiveOn = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);
  const proposed = await h.request('/v1/ticketing/tariffs', officerB, { item: item.json().item.id, amount: '51', effectiveOn, reason: 'Synthetic proposal' });
  assert.equal(proposed.status, 201);

  const operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const invalid = await h.request('/v1/registry/changes', operator, { temple: 'syn-temple-b', state: 'suspended', seva: 'on', reason: 'Skip live' });
  assert.deepEqual([invalid.status, invalid.json().error], [400, 'invalid_module_change']);
  const unchanged = await h.request('/v1/registry/changes', operator, { temple: 'syn-temple-b', state: 'setup', seva: 'on', reason: 'No change' });
  assert.equal(unchanged.status, 400);
  await h.enable('syn-temple-b', 'live', ['seva']);
  const pending = await h.request('/v1/registry/changes', operator, { temple: 'syn-temple-b', state: 'suspended', seva: 'on', reason: 'Synthetic court order' });
  assert.equal(pending.status, 201);
  assert.equal((await h.request('/v1/registry/changes', operator, { temple: 'syn-temple-b', state: 'live', seva: 'on', darshan: 'on', reason: 'Second' })).status, 409);
  const approver = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  assert.equal((await h.request('/v1/registry/changes/approve', approver, { change: pending.json().change, reason: 'Synthetic decision' })).status, 200);

  // Suspended: no item, proposal or approval; the catalogue and the pending tariff remain readable.
  assert.equal((await create(officerB, 'seva')).json().error, 'ticketing_suspended');
  assert.equal((await h.request('/v1/ticketing/tariffs', officerB, { item: item.json().item.id, amount: '60', effectiveOn, reason: 'Blocked' })).json().error, 'ticketing_suspended');
  const reviewer = await h.signIn(demoApprover, 'appointed-administrator@temple-b');
  const blocked = await h.request('/v1/ticketing/tariffs/approve', reviewer, { tariff: proposed.json().tariff.id, reason: 'Blocked decision' });
  assert.deepEqual([blocked.status, blocked.json().error], [409, 'ticketing_suspended']);
  const drawer = await h.request(item.json().drawerUrl, officerB);
  assert.match(drawer.text, /data-module-notice="ticketing_suspended"/);
  assert.match(drawer.text, /Awaiting approval/);
  assert.doesNotMatch(drawer.text, /Propose tariff|Approve tariff/);

  const record = h.registryStore.temples.get('syn-temple-b')!;
  assert.deepEqual([record.ticketing, record.version], [{ state: 'suspended', kinds: ['seva'] }, 4]);
  const all = await h.events();
  const applied = all.filter(e => e.action === 'registry.ticketing.approve' && e.outcome === 'allowed' && e.institution === 'syn-temple-b');
  assert.deepEqual(applied.map(e => [e.detail?.beforeState, e.detail?.afterState, e.detail?.afterVersion]),
    [['disabled', 'setup', 2], ['setup', 'live', 3], ['live', 'suspended', 4]]);
  assert.deepEqual(applied[0].detail?.afterKinds, ['seva']);
  const gateRefusals = all.filter(e => e.action.startsWith('ticketing.') && e.outcome === 'denied' && e.institution === 'syn-temple-b').map(e => e.reason);
  assert.deepEqual(gateRefusals, ['ticketing_disabled', 'service_kind_not_enabled', 'ticketing_suspended', 'ticketing_suspended', 'ticketing_suspended']);
  assert.ok(all.some(e => e.action === 'registry.ticketing.propose' && e.reason === 'invalid_module_change' && e.detail?.beforeState === 'setup' && e.detail?.requestedState === 'suspended'));
  assert.equal(verifyChain(all).ok, true);
});

test('two-temple isolation: identical names and direct references never cross temples, for staff, ministry scope and audit views [tenant boundary]', async () => {
  const h = await harness();
  await h.enable('syn-temple-b', 'setup', ['darshan', 'seva']);
  const officerA = await h.signIn(demoLogin, 'executive-officer@temple-a');
  const officerB = await h.signIn(demoLogin, 'executive-officer@temple-b');
  // Same display name, same kind, same tariff date in both temples.
  const itemA = (await h.request('/v1/ticketing/items', officerA, { name: 'Common Seva', kind: 'seva' })).json();
  const itemB = (await h.request('/v1/ticketing/items', officerB, { name: 'Common Seva', kind: 'seva' })).json();
  assert.notEqual(itemA.item.id, itemB.item.id);
  const effectiveOn = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);
  const tariffB = (await h.request('/v1/ticketing/tariffs', officerB, { item: itemB.item.id, amount: '99', effectiveOn, reason: 'Temple B rate' })).json();
  assert.equal((await h.request('/v1/ticketing/tariffs', officerA, { item: itemA.item.id, amount: '10', effectiveOn, reason: 'Temple A rate' })).status, 201,
    'the same date is free in temple A; uniqueness is per temple');

  // List and read: temple A sees one "Common Seva", its own.
  const listA = await h.request('/temple?area=tariff&view=catalogue', officerA);
  assert.equal(listA.text.match(/Common Seva/g)?.length, 1);
  assert.ok(listA.text.includes(itemA.item.id) && !listA.text.includes(itemB.item.id));
  assert.equal((await h.request('/temple?area=tariff&view=catalogue&item=' + itemB.item.id, officerA)).status, 404, 'direct reference to B item');
  // Mutate by reference: same response as a reference that does not exist.
  const foreignProposal = await h.request('/v1/ticketing/tariffs', officerA, { item: itemB.item.id, amount: '1', effectiveOn, reason: 'Cross temple' });
  const missingProposal = await h.request('/v1/ticketing/tariffs', officerA, { item: '00000000-0000-0000-0000-000000000000', amount: '1', effectiveOn, reason: 'Cross temple' });
  assert.deepEqual([foreignProposal.status, foreignProposal.text], [missingProposal.status, missingProposal.text]);
  const adminA = await h.signIn(demoApprover, 'appointed-administrator@temple-a');
  assert.equal((await h.request('/v1/ticketing/tariffs/approve', adminA, { tariff: tariffB.tariff.id, reason: 'Cross temple' })).status, 403);
  assert.equal(h.registryStore.temples.get('syn-temple-b')!.version, 2);

  // Registry and settings: temple staff see only their own temple and change nothing.
  assert.match((await h.request('/temple?area=tariff&view=settings', officerA)).text, /syn-temple-a/);
  assert.doesNotMatch((await h.request('/temple?area=tariff&view=settings', officerA)).text, /syn-temple-b/);
  assert.equal((await h.request('/ministry?module=registry&entry=syn-temple-b', officerA)).status, 403, 'temple staff have no ministry view');
  assert.equal((await h.request('/v1/registry/changes', officerA, { temple: 'syn-temple-a', state: 'disabled', reason: 'Own temple' })).status, 403);
  assert.equal((await h.request('/v1/registry/changes', officerA, { temple: 'syn-temple-b', state: 'disabled', reason: 'Other temple' })).status, 403);

  // Ministry scope: a district-2 approver sees no district-1 temple, and its registry view carries no catalogue or tariff data.
  const district2 = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-2');
  const overview2 = await h.request('/ministry?module=registry', district2);
  assert.ok(overview2.text.includes('Synthetic Temple C') && !overview2.text.includes('Synthetic Temple A'));
  assert.equal((await h.request('/ministry?module=registry&entry=syn-temple-a', district2)).status, 404);
  const district1 = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  const entryA = await h.request('/ministry?module=registry&entry=syn-temple-a', district1);
  assert.equal(entryA.status, 200);
  assert.doesNotMatch(entryA.text, /Common Seva|Temple A rate|10\.00/);

  // Audit views: each temple's auditor sees only its own temple's events.
  const auditorA = await h.signIn(demoLogin, 'auditor@temple-a');
  const seenA = (await h.request('/v1/audit/events', auditorA)).json().events as { institution?: string; record?: string }[];
  assert.ok(seenA.length > 0 && seenA.every(e => e.institution === 'syn-temple-a'));
  assert.ok(!seenA.some(e => e.record === itemB.item.id || e.record === tariffB.tariff.id));
  const auditorB = await h.signIn(demoLogin, 'auditor@temple-b');
  const seenB = (await h.request('/v1/audit/events', auditorB)).json().events as { institution?: string; record?: string }[];
  assert.ok(seenB.some(e => e.record === itemB.item.id) && seenB.every(e => e.institution === 'syn-temple-b'));

  // Every cross-temple attempt above is evidenced against the targeted temple with the actor's own temple recorded.
  const crossed = (await h.events()).filter(e => e.outcome === 'denied' && e.reason === 'temple_scope_mismatch' && e.detail?.assignmentInstitution === 'syn-temple-a');
  assert.deepEqual(crossed.map(e => e.action).sort(), ['ticketing.catalogue.read', 'ticketing.tariff.approve', 'ticketing.tariff.propose']);
  assert.ok(crossed.every(e => e.institution === 'syn-temple-b'));
});

test('compatibility: pre-registry temples are backfilled insert-only; existing catalogues keep set-up, others start disabled; nothing goes live', () => {
  const at = '2026-12-01T00:00:00.000Z';
  const withCatalogue = backfillRecord({ id: 'legacy-a', name: 'Legacy A', jurisdiction: 'd1', stateScope: 's', hasCatalogue: true }, at);
  const without = backfillRecord({ id: 'legacy-b', name: 'Legacy B', jurisdiction: 'd1', stateScope: 's', hasCatalogue: false }, at);
  assert.deepEqual([withCatalogue.ticketing.state, withCatalogue.origin, withCatalogue.version], ['setup', 'backfill', 1]);
  assert.deepEqual(without.ticketing, { state: 'disabled', kinds: [] });
  assert.equal(ticketingRefusal(without, 'seva'), 'ticketing_disabled');
  assert.equal(ticketingRefusal(null, 'seva'), 'ticketing_not_registered');
  assert.equal(ticketingRefusal(withCatalogue, 'seva'), null);
  const event = backfillEvent(withCatalogue, new Date(at));
  assert.deepEqual([event.actor, event.action, event.detail?.beforeState, event.detail?.afterState, event.detail?.rule],
    ['system:registry-backfill', 'registry.temple.backfill', 'none', 'setup', 'existing_catalogue_keeps_setup']);
});
