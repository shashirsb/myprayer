// Temple registry, onboarding, module lifecycle, EO module selector and two-temple isolation (synthetic data, in-memory demo stores).
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoLogin, demoPerson, demoRegistryApprover, demoRegistryOperator } from '../dev/demo.ts';
import { harness } from './demo-harness.ts';
import { verifyChain } from '../src/evidence.ts';
import { backfillEvent, backfillRecord, digest, ticketingRefusal } from '../src/registry.ts';

test('registry onboarding: immutable internal ID, separate public registry code, external IDs kept; independent in-scope approval, reject and withdraw', async () => {
  const h = await harness();
  const operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const body = { id: 'syn-temple-d', name: 'Synthetic Temple D', jurisdiction: 'syn-dist-1', governmentCode: 'GOV-D-0001', reason: 'Synthetic onboarding' };
  const proposed = await h.request('/v1/registry/temples', operator, body);
  assert.equal(proposed.status, 201);
  const change = proposed.json().change as string;
  assert.equal(h.registryStore.temples.has('syn-temple-d'), false, 'nothing is registered before approval');
  assert.equal((await h.request('/v1/registry/temples', operator, body)).status, 409, 'second pending onboarding of the same ID');
  assert.equal((await h.request('/v1/registry/temples', operator, { ...body, id: 'syn-temple-a' })).status, 409, 'existing internal ID');
  assert.equal((await h.request('/v1/registry/temples', operator, { ...body, id: 'Bad ID!' })).status, 400);
  assert.equal((await h.request('/v1/registry/temples', operator, { ...body, id: 'syn-temple-e', jurisdiction: 'No Such <District>' })).status, 400);
  const district2 = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state@syn-dist-2');
  assert.equal((await h.request('/v1/registry/temples', district2, { ...body, id: 'syn-temple-e' })).status, 403, 'operator outside the jurisdiction');
  const templeOfficer = await h.signIn(demoLogin, 'executive-officer@temple-a');
  assert.equal((await h.request('/v1/registry/temples', templeOfficer, { ...body, id: 'syn-temple-f' })).status, 403, 'temple staff cannot onboard');

  const superOperator = await h.signIn(demoLogin, 'registry-operator@state');
  const own = await h.request('/v1/registry/temples', superOperator, { ...body, id: 'syn-temple-g', governmentCode: '', reason: 'Self approval probe' });
  assert.equal(own.status, 201);
  const superApprover = await h.signIn(demoLogin, 'registry-approver@state');
  assert.equal((await h.request('/v1/registry/changes/approve', superApprover, { change: own.json().change, reason: 'Self' })).status, 403);
  assert.equal((await h.request('/v1/registry/changes/reject', superApprover, { change: own.json().change, reason: 'Self' })).status, 403, 'self rejection is not a withdrawal');
  // Withdraw: only the proposer; it closes the change, keeps it in history and frees the lock for a new proposal.
  assert.equal((await h.request('/v1/registry/changes/withdraw', operator, { change: own.json().change, reason: 'Not mine' })).status, 403);
  assert.equal((await h.request('/v1/registry/changes/withdraw', superOperator, { change: own.json().change, reason: 'Proposed in error' })).status, 200);
  assert.equal((await h.request('/v1/registry/changes/withdraw', superOperator, { change: own.json().change, reason: 'Again' })).status, 409);
  const again = await h.request('/v1/registry/temples', operator, { ...body, id: 'syn-temple-g', governmentCode: '', reason: 'Fresh proposal' });
  assert.equal(again.status, 201, 'lock freed');
  assert.equal((await h.decide(again.json().change, 'reject')).status, 200);
  assert.equal(h.registryStore.temples.has('syn-temple-g'), false, 'rejected onboarding registers nothing');

  assert.equal((await h.decide(change, 'approve', 'registry-approver@syn-state@syn-dist-2')).status, 403);
  const decisions = await Promise.all([1, 2].map(() => h.decide(change)));
  assert.deepEqual(decisions.map(d => d.status).sort(), [200, 409]);
  const record = h.registryStore.temples.get('syn-temple-d')!;
  assert.deepEqual([record.id, record.ticketing.state, record.version, record.origin], ['syn-temple-d', 'not_requested', 1, 'onboarding']);
  assert.match(record.registryCode, /^TR-SYN-STATE-\d{6}$/);
  const detail = await h.request('/ministry/registry/temples/' + record.id, superApprover);
  assert.equal(detail.status, 200);
  assert.match(detail.text, /Download officer handoff/);
  const href = detail.text.match(/href="([^"]+\?download=officer-handoff)"/)![1];
  const download = await h.request(href, superApprover);
  assert.equal(download.status, 200);
  const note = download.text;
  assert.ok(note.includes('Registry code: ' + record.registryCode));
  assert.ok(note.includes('Internal temple ID: ' + record.id));
  assert.notEqual(record.registryCode, record.id);
  assert.equal(new Set([...h.registryStore.temples.values()].map(t => t.registryCode)).size, h.registryStore.temples.size, 'registry codes unique');
  assert.deepEqual(record.externalIds, [{ scheme: 'government', value: 'GOV-D-0001' }]);
  const dup = await h.request('/v1/registry/temples', operator, { ...body, id: 'syn-temple-h', reason: 'Same government code' });
  assert.deepEqual([dup.status, dup.json().error], [409, 'external_id_taken']);

  const all = await h.events();
  const allowed = all.find(e => e.action === 'registry.temple.onboard.approve' && e.record === change && e.outcome === 'allowed')!;
  assert.deepEqual(allowed.approvals, [all.find(e => e.action === 'registry.temple.onboard.propose' && e.record === change)!.id]);
  assert.deepEqual([allowed.detail?.beforeState, allowed.detail?.afterState, allowed.detail?.afterVersion], ['none', 'not_requested', 1]);
  assert.ok(all.some(e => e.action === 'registry.temple.onboard.reject' && e.outcome === 'allowed' && e.record === again.json().change));
  assert.ok(all.some(e => e.action === 'registry.change.withdraw' && e.outcome === 'allowed' && e.actor === demoPerson));
  assert.ok(all.some(e => e.action === 'registry.change.withdraw' && e.reason === 'not_the_proposer' && e.actor === demoRegistryOperator));
  assert.ok(all.some(e => e.action === 'registry.temple.onboard.approve' && e.reason === 'self_approval' && e.actor === demoPerson));
  assert.ok(all.some(e => e.action === 'registry.temple.onboard.reject' && e.reason === 'self_approval'));
  // Unvalidated input never reaches evidence.
  assert.ok(!JSON.stringify(all).includes('No Such') && !JSON.stringify(all).includes('Bad ID!'));
  assert.equal(verifyChain(all).ok, true);
});

test('module lifecycle (Ministry path): catalogue and tariff writes follow state and enabled kinds; reads keep existing records; inputs validated before evidence', async () => {
  const h = await harness();
  const officerB = await h.signIn(demoLogin, 'executive-officer@temple-b');
  const create = (cookie: string, kind: string, name = 'Synthetic ' + kind) => h.request('/v1/ticketing/items', cookie, { name, kind });
  assert.deepEqual((await create(officerB, 'seva')).json().error, 'ticketing_disabled');
  await h.enable('syn-temple-b', 'configuring', ['seva']);
  const item = await create(officerB, 'seva');
  assert.equal(item.status, 201);
  assert.deepEqual((await create(officerB, 'darshan')).json().error, 'service_kind_not_enabled');
  const effectiveOn = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);
  const proposed = await h.request('/v1/ticketing/tariffs', officerB, { item: item.json().item.id, amount: '51', effectiveOn, reason: 'Synthetic proposal' });
  assert.equal(proposed.status, 201);

  const operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const invalid = await h.request('/v1/registry/changes', operator, { temple: 'syn-temple-b', state: 'suspended', seva: 'on', reason: 'Skip active' });
  assert.deepEqual([invalid.status, invalid.json().error], [400, 'invalid_module_change']);
  const junk = await h.request('/v1/registry/changes', operator, { temple: 'syn-temple-b', state: '<script>x</script>', seva: 'on', reason: 'Junk state' });
  assert.equal(junk.status, 400);
  await h.enable('syn-temple-b', 'active', ['seva']);
  const pending = await h.request('/v1/registry/changes', operator, { temple: 'syn-temple-b', state: 'suspended', seva: 'on', reason: 'Synthetic court order' });
  assert.equal(pending.status, 201);
  assert.equal((await h.request('/v1/registry/changes', operator, { temple: 'syn-temple-b', state: 'retired', reason: 'Second' })).status, 409);
  assert.equal((await h.decide(pending.json().change)).status, 200);

  assert.equal((await create(officerB, 'seva')).json().error, 'ticketing_suspended');
  const reviewer = await h.signIn(demoApprover, 'appointed-administrator@temple-b');
  assert.deepEqual((await h.request('/v1/ticketing/tariffs/approve', reviewer, { tariff: proposed.json().tariff.id, reason: 'Blocked' })).json().error, 'ticketing_suspended');
  const drawer = await h.request(item.json().drawerUrl, officerB);
  assert.match(drawer.text, /data-module-notice="ticketing_suspended"/);
  assert.match(drawer.text, /Awaiting approval/);
  assert.doesNotMatch(drawer.text, /Propose tariff|Approve tariff/);
  await h.enable('syn-temple-b', 'retired', []);
  assert.equal((await create(officerB, 'seva')).json().error, 'ticketing_retired');

  const record = h.registryStore.temples.get('syn-temple-b')!;
  assert.deepEqual([record.ticketing, record.version], [{ state: 'retired', kinds: [] }, 5]);
  const all = await h.events();
  const applied = all.filter(e => e.action === 'registry.ticketing.approve' && e.outcome === 'allowed' && e.institution === 'syn-temple-b');
  assert.deepEqual(applied.map(e => [e.detail?.beforeState, e.detail?.afterState, e.detail?.afterVersion]),
    [['not_requested', 'configuring', 2], ['configuring', 'active', 3], ['active', 'suspended', 4], ['suspended', 'retired', 5]]);
  const refusedStates = all.filter(e => e.action === 'registry.ticketing.propose' && e.reason === 'invalid_module_change').map(e => e.detail?.requestedState);
  assert.deepEqual(refusedStates, ['suspended', 'invalid']);
  assert.ok(!JSON.stringify(all).includes('<script>'));
  assert.equal(verifyChain(all).ok, true);
});

test('EO module selector: same-temple request, setup and submission; only an independent in-district Ministry approval activates; reject and withdraw return to configuring', async () => {
  const h = await harness();
  const officerB = await h.signIn(demoLogin, 'executive-officer@temple-b');
  const settings = () => h.registryStore.temples.get('syn-temple-b')!;
  const step = (cookie: string, name: string, body: object) => h.request('/v1/registry/module/' + name, cookie, { reason: 'Synthetic step', ...body });
  assert.equal((await step(officerB, 'submit', {})).status, 400, 'cannot submit before setup');
  assert.equal((await step(officerB, 'request', { seva: 'on' })).status, 200);
  assert.equal(settings().ticketing.state, 'requested');
  assert.equal((await h.request('/v1/ticketing/items', officerB, { name: 'Early', kind: 'seva' })).json().error, 'ticketing_not_configured');
  assert.equal((await step(officerB, 'setup', { seva: 'on', darshan: 'on', state: 'active' })).status, 200, 'a state field in the body is ignored');
  assert.deepEqual(settings().ticketing, { state: 'configuring', kinds: ['darshan', 'seva'] });
  assert.equal((await h.request('/v1/ticketing/items', officerB, { name: 'Draft seva', kind: 'seva' })).status, 201, 'drafting is allowed while configuring');

  // Other temple staff, a cashier, and an EO of another temple cannot move temple B.
  const cashierB = await h.signIn(demoLogin, 'cashier@temple-b');
  assert.equal((await step(cashierB, 'submit', {})).status, 403);
  const officerA = await h.signIn(demoLogin, 'executive-officer@temple-a');
  const versionA = h.registryStore.temples.get('syn-temple-a')!.version;
  await step(officerA, 'setup', { temple: 'syn-temple-b', seva: 'on' });
  assert.equal(settings().version, 3, 'a temple field in the body cannot redirect the step');
  assert.equal(h.registryStore.temples.get('syn-temple-a')!.version, versionA + 1, 'the step applied to the actor\'s own temple only');

  const submitted = await step(officerB, 'submit', {});
  assert.equal(submitted.status, 200);
  const first = submitted.json().change as string;
  assert.equal(settings().ticketing.state, 'awaiting_approval');
  const selfApprover = await h.signIn(demoLogin, 'registry-approver@state');
  assert.equal((await h.request('/v1/registry/changes/approve', selfApprover, { change: first, reason: 'Self' })).status, 403, 'the EO cannot approve its own request');
  assert.equal((await h.decide(first, 'approve', 'registry-approver@syn-state@syn-dist-2')).status, 403, 'other district');
  assert.equal((await h.decide(first, 'reject')).status, 200);
  assert.equal(settings().ticketing.state, 'configuring');
  const second = (await step(officerB, 'submit', {})).json().change as string;
  assert.equal((await h.request('/v1/registry/changes/withdraw', officerB, { change: second, reason: 'Fix setup' })).status, 200);
  assert.equal(settings().ticketing.state, 'configuring');
  const third = (await step(officerB, 'submit', {})).json().change as string;
  assert.equal((await h.decide(third)).status, 200);
  assert.deepEqual([settings().ticketing.state, settings().version], ['active', 9]);

  const history = await h.registryStore.changes('syn-temple-b');
  assert.deepEqual(history.map(c => [c.kind, c.status]).reverse(), [['activation', 'rejected'], ['activation', 'withdrawn'], ['activation', 'approved']]);
  const all = await h.events();
  const steps = all.filter(e => e.institution === 'syn-temple-b' && e.action.startsWith('registry.module.') && e.outcome === 'allowed').map(e => e.action);
  assert.deepEqual(steps, ['registry.module.request', 'registry.module.setup', 'registry.module.submit', 'registry.module.activation.reject',
    'registry.module.submit', 'registry.module.submit', 'registry.module.activation.approve']);
  assert.ok(all.some(e => e.action === 'registry.change.withdraw' && e.outcome === 'allowed' && e.institution === 'syn-temple-b'));
  assert.ok(all.some(e => e.action === 'registry.module.activation.approve' && e.reason === 'self_approval'));
  assert.equal(verifyChain(all).ok, true);
});

test('linearized writes (in-memory): a write racing a suspension or a kind removal either commits before it or is refused', async () => {
  const h = await harness();
  const officerA = await h.signIn(demoLogin, 'executive-officer@temple-a');
  await h.enable('syn-temple-a', 'active', ['darshan', 'seva']);
  const operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const change = (await h.request('/v1/registry/changes', operator, { temple: 'syn-temple-a', state: 'active', seva: 'on', reason: 'Remove darshan' })).json().change;
  const writes = Array.from({ length: 12 }, (_, i) => h.request('/v1/ticketing/items', officerA, { name: 'Race ' + i, kind: 'darshan' }));
  const decision = h.decide(change);
  const results = await Promise.all([...writes, decision]);
  assert.equal(results.at(-1)!.status, 200);
  const all = await h.events();
  const removal = all.find(e => e.action === 'registry.ticketing.approve' && e.outcome === 'allowed' && e.record === change)!;
  const committed = all.filter(e => e.action === 'ticketing.item.create' && e.outcome === 'allowed' && e.detail?.kind === 'darshan');
  assert.ok(committed.every(e => e.seq < removal.seq), 'no darshan item committed after the removal');
  assert.equal(committed.length + results.slice(0, -1).filter(r => r.status === 409).length, 12);
});

test('two-temple isolation: identical names and direct references never cross temples; audit views and exports carry no other-temple field, even in denials', async () => {
  const h = await harness();
  await h.enable('syn-temple-b', 'configuring', ['darshan', 'seva']);
  const officerA = await h.signIn(demoLogin, 'executive-officer@temple-a');
  const officerB = await h.signIn(demoLogin, 'executive-officer@temple-b');
  const itemA = (await h.request('/v1/ticketing/items', officerA, { name: 'Common Seva', kind: 'seva' })).json();
  const itemB = (await h.request('/v1/ticketing/items', officerB, { name: 'Common Seva', kind: 'seva' })).json();
  const effectiveOn = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);
  const tariffA = (await h.request('/v1/ticketing/tariffs', officerA, { item: itemA.item.id, amount: '10', effectiveOn, reason: 'Temple A rate' })).json();
  const tariffB = (await h.request('/v1/ticketing/tariffs', officerB, { item: itemB.item.id, amount: '99', effectiveOn, reason: 'Temple B rate' })).json();

  const listA = await h.request('/temple?area=tariff&view=catalogue', officerA);
  // The guide card above the table names the temple's own item once more; the items table itself lists only this temple's.
  assert.equal(listA.text.split('data-catalogue-items')[1].match(/Common Seva/g)?.length, 1);
  assert.ok(listA.text.includes(itemA.item.id) && !listA.text.includes(itemB.item.id));
  assert.equal((await h.request('/temple?area=tariff&view=catalogue&item=' + itemB.item.id, officerA)).status, 404);
  const foreign = await h.request('/v1/ticketing/tariffs', officerA, { item: itemB.item.id, amount: '1', effectiveOn, reason: 'Cross temple' });
  const missing = await h.request('/v1/ticketing/tariffs', officerA, { item: '00000000-0000-0000-0000-000000000000', amount: '1', effectiveOn, reason: 'Cross temple' });
  assert.deepEqual([foreign.status, foreign.text], [missing.status, missing.text]);
  const adminA = await h.signIn(demoApprover, 'appointed-administrator@temple-a');
  const adminB = await h.signIn(demoApprover, 'appointed-administrator@temple-b');
  assert.equal((await h.request('/v1/ticketing/tariffs/approve', adminA, { tariff: tariffB.tariff.id, reason: 'Cross temple' })).status, 403);
  assert.equal((await h.request('/v1/ticketing/tariffs/approve', adminB, { tariff: tariffA.tariff.id, reason: 'Cross temple' })).status, 403);
  assert.equal((await h.request('/temple?area=tariff&view=catalogue&item=' + itemA.item.id, officerB)).status, 404);

  assert.doesNotMatch((await h.request('/temple?area=tariff&view=settings', officerA)).text, /syn-temple-b/);
  assert.equal((await h.request('/ministry?module=registry&entry=syn-temple-b', officerA)).status, 403);
  assert.equal((await h.request('/v1/registry/changes', officerA, { temple: 'syn-temple-b', state: 'retired', reason: 'Other temple' })).status, 403);
  const district2 = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-2');
  const overview2 = await h.request('/ministry?module=registry', district2);
  assert.ok(overview2.text.includes('Synthetic Temple C') && !overview2.text.includes('Synthetic Temple A'));
  assert.equal((await h.request('/ministry?module=registry&entry=syn-temple-a', district2)).status, 404);
  assert.doesNotMatch((await h.request('/ministry?module=registry&entry=syn-temple-a', await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1'))).text, /Common Seva|Temple A rate/);

  // Audit views and exports: each temple sees its own staff's cross-tenant attempts (digest only) and nothing of the other temple.
  const secretsOf = (temple: 'a' | 'b') => temple === 'a'
    // Prices are matched as the structured evidence field: bare digits also occur inside random IDs and hashes.
    ? ['syn-temple-a', itemA.item.id, tariffA.tariff.id, 'Temple A rate', '"amountMinor":1000'] : ['syn-temple-b', itemB.item.id, tariffB.tariff.id, 'Temple B rate', '"amountMinor":9900'];
  for (const [mine, theirs] of [['a', 'b'], ['b', 'a']] as const) {
    const auditor = await h.signIn(demoLogin, 'auditor@temple-' + mine);
    const view = await h.request('/v1/audit/events', auditor);
    const pack = await h.request('/v1/audit/pack', auditor);
    assert.equal(pack.status, 200);
    for (const text of [view.text, pack.text]) for (const secret of secretsOf(theirs)) assert.ok(!text.includes(secret), `temple ${mine} audit exposes ${secret}`);
    const events = view.json().events as { institution?: string; detail?: Record<string, unknown>; record?: string }[];
    assert.ok(events.every(e => e.institution === 'syn-temple-' + mine));
    const crossed = events.filter(e => e.detail?.crossTenant);
    assert.ok(crossed.length >= 2, mine + ': ' + crossed.length);
    assert.ok(crossed.every(e => !e.record && typeof e.detail?.referenceDigest === 'string'));
  }
  const all = await h.events();
  assert.ok(all.some(e => e.detail?.referenceDigest === digest(itemB.item.id) && e.institution === 'syn-temple-a'));
});

test('compatibility: pre-registry temples backfilled insert-only with a registry code; existing catalogues keep configuring; nothing becomes active', () => {
  const at = '2026-12-01T00:00:00.000Z';
  const withCatalogue = backfillRecord({ id: 'legacy-a', name: 'Legacy A', jurisdiction: 'd1', stateScope: 's', hasCatalogue: true, externalIds: [{ scheme: 'oversight-summary', value: 'x1' }] }, at, 'TR-S-000001');
  const without = backfillRecord({ id: 'legacy-b', name: 'Legacy B', jurisdiction: 'd1', stateScope: 's', hasCatalogue: false, externalIds: [] }, at, 'TR-S-000002');
  assert.deepEqual([withCatalogue.ticketing.state, withCatalogue.origin, withCatalogue.registryCode, withCatalogue.id], ['configuring', 'backfill', 'TR-S-000001', 'legacy-a']);
  assert.deepEqual(without.ticketing, { state: 'not_requested', kinds: [] });
  assert.equal(ticketingRefusal(without, 'seva'), 'ticketing_disabled');
  assert.equal(ticketingRefusal(null, 'seva'), 'ticketing_not_registered');
  assert.equal(ticketingRefusal({ ticketing: { state: 'setup' as never, kinds: ['seva'] } }, 'seva'), null, 'earlier state names are read as their equivalents');
  const event = backfillEvent(withCatalogue, new Date(at));
  assert.deepEqual([event.actor, event.detail?.afterState, event.detail?.registryCode, event.detail?.rule],
    ['system:registry-backfill', 'configuring', 'TR-S-000001', 'existing_catalogue_keeps_configuring']);
});

test('first officer can select the new temple and request ticketing only after independent approval', async () => {
  const h = await harness();
  const operator = await h.signIn(demoLogin, 'registry-operator@state');
  const temple = 'lotus';
  const proposal = await h.request('/v1/registry/temples', operator, { id: temple, name: 'Lotus', jurisdiction: 'syn-dist-1', reason: 'Pilot' });
  assert.equal((await h.decide(proposal.json().change)).status, 200);
  const nominate = (nominee: string) => h.request('/v1/registry/officer', operator, { temple, nominee, reason: 'Pilot officer appointment' });
  assert.equal((await nominate('missing-staff')).status, 409);
  const request = await nominate(demoApprover);
  assert.equal(request.status, 201);
  const change = request.json().change;
  const own = await h.signIn(demoLogin, 'registry-approver@state');
  assert.equal((await h.request('/v1/registry/changes/approve', own, { change, reason: 'Self' })).status, 403);
  assert.equal((await h.decide(change, 'approve', 'registry-approver@syn-state@syn-dist-2')).status, 403);
  assert.equal((await h.decide(change)).status, 200);
  assert.equal((await nominate(demoApprover)).status, 409);
  const officer = await h.signIn(demoApprover, change);
  const submitted = await h.request('/v1/registry/module/request', officer, { darshan: 'on', reason: 'Start darshan ticketing' });
  assert.equal(submitted.status, 200);
  assert.equal(h.registryStore.temples.get(temple)?.ticketing.state, 'requested');
  const nomination = await h.request('/v1/registry/administrator', operator, {
    temple, nominee: demoRegistryOperator, until: '2027-12-31', reason: 'Pilot tariff authority',
  });
  assert.equal(nomination.status, 201);
  const nominationId = nomination.json().change;
  assert.equal((await h.decide(nominationId)).status, 200);
  const admin = await h.signIn(demoRegistryOperator, nominationId);
  assert.equal((await h.request('/v1/registry/module/setup', officer, { darshan: 'on', seva: 'on', reason: 'Configure pilot catalogue' })).status, 200);
  // A newly appointed EO is the final approver (EO-final model): setup such as catalogue items is prepared by temple staff, never by the EO.
  assert.equal((await h.request('/v1/ticketing/items', officer, { kind: 'darshan', name: 'Lotus darshan' })).status, 403);
  assert.ok(admin);
});

test('ITMS onboarding stores canonical IDs, bilingual names, addresses and optional hours on the approved temple', async () => {
  const h = await harness();
  const operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const body = {
    state: 'KAR', itms: 'TM900020', temple_id: 'KAR-TM900020',
    source_system: { provider: 'Karnataka_HRCE_ITMS', itms_code: 'TM900020', internal_tid: 900020, muzrai_grade: 'A',
      source_url: 'https://itms.kar.nic.in/hrcehome/index_temple.php?tid=900020' },
    names: { official_en: 'Synthetic temple', official_kn: 'ಪರೀಕ್ಷಾ ದೇವಾಲಯ', main_swamy_en: 'Synthetic Swamy', main_deity_normalized: 'Shiva', aliases: ['Test alias'] },
    location: { state: 'Karnataka', district: 'Test district', taluk: 'Test taluk', revenue_village: 'Test village', address_verified: '15th Cross', address_raw_itms: '5th Cross', pincode: '560003' },
    contact: { landline: null }, timings: [{ session: 'Evening Darshan', open: '18:00', close: '21:00' }],
    jurisdiction: 'syn-dist-1', reason: 'Synthetic profile validation'
  };
  assert.equal((await h.request('/v1/registry/temples', operator, { ...body, itms: 'TM900021' })).status, 400);
  const proposal = await h.request('/v1/registry/temples', operator, body);
  assert.equal(proposal.status, 201, proposal.text);
  assert.equal((await h.decide(proposal.json().change)).status, 200);
  const temple = h.registryStore.temples.get('kar-tm900020')!;
  const { jurisdiction, reason, ...expected } = body;
  for (const field of Object.keys(expected) as (keyof typeof expected)[]) assert.deepEqual(temple[field], expected[field]);
  assert.equal((await h.request('/v1/registry/temples', operator, { ...body, id: 'another-internal-id' })).status, 409);
});

test('a new EO is the final approver; the department order recorded on approval gives the decisions their authority', async () => {
  const h = await harness();
  const operator = await h.signIn(demoLogin, 'registry-operator@state');
  const temple = 'lotus-order';
  assert.equal((await h.decide((await h.request('/v1/registry/temples', operator, { id: temple, name: 'Lotus order', jurisdiction: 'syn-dist-1', reason: 'Pilot' })).json().change)).status, 200);
  const change = (await h.request('/v1/registry/officer', operator, { temple, nominee: demoApprover, reason: 'Pilot officer appointment' })).json().change;
  const approver = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  const approve = (extra: Record<string, string>) => h.request('/v1/registry/changes/approve', approver, { change, reason: 'Appoint the EO', ...extra });
  assert.equal((await approve({ orderReference: 'x', orderUntil: '2030-03-31' })).json().error, 'invalid_authority_order');
  assert.equal((await approve({ orderReference: 'GO RD 45 MUZRAI 2026', orderUntil: '2020-01-01' })).json().error, 'invalid_authority_order_end');
  assert.equal((await approve({ orderReference: 'GO RD 45 MUZRAI 2026', orderUntil: '2030-03-31', orderLimit: 'lots' })).json().error, 'invalid_authority_order_limit');
  assert.equal((await approve({ orderReference: 'GO RD 45 MUZRAI 2026', orderUntil: '2030-03-31', orderLimit: '50000' })).status, 200);
  const officer = await h.signIn(demoApprover, change);
  const session = (await h.request('/v1/session', officer)).json();
  assert.equal(session.active.eoFinal, true);
  assert.ok(session.active.permissions.includes('tariff.approve') && session.active.permissions.includes('staff.assignment.approve'));
  assert.ok(!session.active.permissions.includes('slot.configure'), 'setup is prepared by staff, not the EO');
});
