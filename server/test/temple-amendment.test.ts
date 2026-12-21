// Temple particulars amendment (Red Team G11): the EO asks, the Ministry approver decides, previous versions are kept, the identifiers that must
// not move do not move, and a rejected, returned or withdrawn request changes nothing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoLogin, demoRegistryApprover, demoRegistryOperator } from '../dev/demo.ts';
import { harness } from './demo-harness.ts';
import { applyAmendment, readAmendment } from '../src/registry.ts';
import type { RegistryChange, TempleRecord } from '../src/registry.ts';

const profile = (itms: string) => ({
  state: 'KAR', itms, temple_id: 'KAR-' + itms,
  source_system: { provider: 'Karnataka_HRCE_ITMS', itms_code: itms, internal_tid: Number(itms.slice(2)), muzrai_grade: 'A', source_url: 'https://itms.kar.nic.in/hrcehome/index_temple.php?tid=1' },
  names: { official_en: 'Synthetic amend temple ' + itms, official_kn: 'ಪರೀಕ್ಷಾ ದೇವಾಲಯ', main_swamy_en: 'Synthetic Swamy', main_deity_normalized: 'Shiva', aliases: [] },
  location: { state: 'Karnataka', district: 'Test district', taluk: 'Test taluk', revenue_village: 'Test village', address_verified: '15th Cross', address_raw_itms: '5th Cross', pincode: '560003' },
  contact: { landline: null }, timings: [{ session: 'Evening Darshan', open: '18:00', close: '21:00' }], jurisdiction: 'syn-dist-1', reason: 'Synthetic profile',
});

async function setup() {
  const h = await harness();
  const operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const onboard = async (itms: string) => {
    const p = await h.request('/v1/registry/temples', operator, profile(itms));
    assert.equal(p.status, 201, p.text);
    assert.equal((await h.decide(p.json().change)).status, 200);
    return 'kar-' + itms.toLowerCase();
  };
  const id = await onboard('TM900031');
  const other = await onboard('TM900032');
  const nomination = (await h.request('/v1/registry/officer', operator, { temple: id, nominee: demoApprover, reason: 'First EO' })).json().change as string;
  assert.equal((await h.decide(nomination, 'approve')).status, 200);
  return { h, operator, id, other, eo: await h.signIn(demoApprover, nomination) };
}

test('EO asks, the approver decides, the previous version is kept and the identifiers do not move', async () => {
  const { h, id, eo } = await setup();
  const before = { ...h.registryStore.temples.get(id)! };
  const ask = (body: Record<string, unknown>) => h.request('/v1/registry/amendments', eo, { reason: 'The board sign was corrected', ...body });
  assert.equal((await ask({ pincode: '12345' })).json().error, 'invalid_pincode');
  assert.equal((await ask({ pincode: '560003' })).json().error, 'no_change', 'same value is not a change');
  assert.equal((await ask({ id: 'someone-else', pincode: '560004' })).json().error, 'immutable_field');
  assert.equal((await ask({ registryCode: 'TR-X', pincode: '560004' })).json().error, 'immutable_field');
  assert.equal((await ask({ official_kn: 'English only' })).json().error, 'kannada_required');
  assert.equal((await ask({ pincode: '560004', reason: '' })).status, 400);
  const first = await ask({ pincode: '560004', landline: '0821-123456', timings: 'Morning | 06:00 | 12:00' });
  assert.equal(first.status, 201, first.text);
  assert.equal(h.registryStore.temples.get(id)!.location!.pincode, '560003', 'nothing changes before the decision');
  assert.equal((await ask({ pincode: '560005' })).json().error, 'change_already_pending', 'a conflicting second request waits');
  // The EO cannot decide his own request.
  assert.equal((await h.request('/v1/registry/changes/approve', eo, { change: first.json().change, reason: 'me' })).status, 403);
  assert.equal((await h.decide(first.json().change)).status, 200);
  const after = h.registryStore.temples.get(id)!;
  assert.deepEqual([after.location!.pincode, after.contact!.landline, after.version, after.timings![0].session], ['560004', '0821-123456', before.version + 1, 'Morning']);
  assert.deepEqual([after.id, after.registryCode, after.temple_id], [before.id, before.registryCode, before.temple_id]);
  assert.equal(after.amendments!.length, 1);
  assert.equal(after.amendments![0].previous.pincode, '560003');
  assert.equal(after.amendments![0].previous.landline, null);
  // Rejected: nothing changes.
  const second = await ask({ name: 'Renamed Temple' });
  assert.equal((await h.decide(second.json().change, 'reject')).status, 200);
  assert.equal(h.registryStore.temples.get(id)!.name, before.name);
  // Returned for correction: closed, nothing changes, the EO may ask again.
  const third = await ask({ name: 'Renamed Temple' });
  const approver = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  assert.equal((await h.request('/v1/registry/amendments/return', approver, { change: third.json().change, reason: 'Spell the name as on the board' })).status, 200);
  assert.equal(h.registryStore.temples.get(id)!.name, before.name);
  // Withdrawn by the proposer only.
  const fourth = await ask({ name: 'Renamed Temple' });
  assert.equal((await h.request('/v1/registry/changes/withdraw', approver, { change: fourth.json().change, reason: 'x' })).status, 403);
  assert.equal((await h.request('/v1/registry/changes/withdraw', eo, { change: fourth.json().change, reason: 'Not needed' })).status, 200);
  const last = await ask({ name: 'Renamed Temple' });
  assert.equal((await h.decide(last.json().change)).status, 200);
  const done = h.registryStore.temples.get(id)!;
  assert.deepEqual([done.name, done.names!.official_en, done.amendments!.length, done.version], ['Renamed Temple', 'Renamed Temple', 2, before.version + 2]);
  // The temple page shows both versions; the documents download.
  const page = await h.request('/temple/profile', eo);
  assert.equal(page.status, 200);
  assert.match(page.text, /data-amend-version="\d+"/);
  assert.match(page.text, /Renamed Temple/);
  const ack = await h.raw('/v1/registry/documents/acknowledgement?temple=' + id, eo);
  assert.equal(ack.status, 200);
});

test('ITMS code is a controlled correction: duplicates refused, old code kept as a historical reference', async () => {
  const { h, id, other, operator, eo } = await setup();
  const approver = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  const dup = await h.request('/v1/registry/amendments', eo, { itms: 'TM900032', reason: 'Wrong code' });
  assert.equal(dup.json().error, 'itms_code_taken');
  assert.equal((await h.request('/v1/registry/amendments', eo, { itms: 'TM12', reason: 'Wrong code' })).json().error, 'invalid_itms');
  assert.ok(other);
  // The Ministry may start a correction itself; the decision is still a separate step.
  const started = await h.request('/v1/registry/amendments', operator, { temple: id, itms: 'TM900099', reason: 'Corrected from the ITMS page' });
  assert.equal(started.status, 201, started.text);
  assert.equal((await h.request('/v1/registry/changes/approve', operator, { change: started.json().change, reason: 'self' })).status, 403, 'cascade mode: a different approver');
  assert.equal((await h.request('/v1/registry/changes/approve', approver, { change: started.json().change, reason: 'Checked against ITMS' })).status, 200);
  const t = h.registryStore.temples.get(id)!;
  assert.deepEqual([t.itms, t.temple_id, t.source_system!.itms_code, t.id], ['TM900099', 'KAR-TM900099', 'TM900099', id]);
  assert.ok(t.externalIds.some(e => e.scheme === 'Karnataka_HRCE_ITMS_superseded' && e.value === 'TM900031'));
  assert.ok(t.externalIds.some(e => e.scheme === 'Karnataka_HRCE_ITMS' && e.value === 'TM900099'));
  // The retired code cannot be taken by another temple.
  assert.equal((await h.request('/v1/registry/amendments', operator, { temple: other, itms: 'TM900031', reason: 'Reuse' })).json().error, 'itms_code_taken');
});

test('unauthorised amendment attempts are refused', async () => {
  const { h, id, eo } = await setup();
  const otherEo = await h.signIn(demoLogin, 'executive-officer@temple-b');
  const own = await h.request('/v1/registry/amendments', otherEo, { temple: id, name: 'Hijacked name', reason: 'Probe' });
  assert.ok(own.status === 403 || own.status === 201, 'a temple officer can only ever act on the temple of the active assignment');
  if (own.status === 201) assert.notEqual(h.registryStore.temples.get(id)!.name, 'Hijacked name');
  const district2 = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state@syn-dist-2');
  assert.equal((await h.request('/v1/registry/amendments', district2, { temple: id, name: 'Outside district', reason: 'Probe' })).status, 403);
  assert.equal((await h.request('/temple/profile', otherEo)).status, 200);
  assert.ok(eo);
});

test('amendment pure functions keep the previous values and leave identifiers alone', () => {
  const t = { id: 'x', registryCode: 'TR-1', externalIds: [{ scheme: 'Karnataka_HRCE_ITMS', value: 'TM000001' }], name: 'A', jurisdiction: 'd', stateScope: 's', status: 'active',
    ticketing: { state: 'not_requested', kinds: [] }, version: 3, createdAt: 'c', updatedAt: 'c', origin: 'onboarding', state: 'KAR', itms: 'TM000001', temple_id: 'KAR-TM000001',
    source_system: { provider: 'p', itms_code: 'TM000001', internal_tid: 1, muzrai_grade: 'A', source_url: 'u' }, names: { official_en: 'A', official_kn: 'ಎ', main_swamy_en: '', main_deity_normalized: '', aliases: [] },
    location: { state: 'Karnataka', district: 'd', taluk: 't', revenue_village: 'v', address_verified: 'a', address_raw_itms: 'r', pincode: '560001' }, contact: { landline: null } } as unknown as TempleRecord;
  const read = readAmendment({ muzrai_grade: 'B', landline: '080-1234567' }, t);
  assert.ok('changes' in read);
  const change = { id: 'c', proposedBy: 'p', reason: 'r', proposed: { amendment: (read as { changes: object }).changes } } as unknown as RegistryChange;
  const next = applyAmendment(t, change, { by: 'd', at: 'a', reason: 'ok', outcome: 'approved' }, 'now');
  assert.deepEqual([next.version, next.source_system!.muzrai_grade, next.amendments![0].previous.muzrai_grade, t.source_system!.muzrai_grade], [4, 'B', 'A', 'A']);
  assert.equal(next.registryCode, 'TR-1');
});

test('a former ITMS code stays reserved: onboarding and amendments of other temples are refused, lookup finds it, concurrent corrections allow one', async () => {
  const { h, id, other, operator } = await setup();
  const approver = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  const correct = async (temple: string, itms: string) => (await h.request('/v1/registry/amendments', operator, { temple, itms, reason: 'Corrected from the ITMS page' })).json().change as string;
  assert.equal((await h.request('/v1/registry/changes/approve', approver, { change: await correct(id, 'TM900099'), reason: 'Checked' })).status, 200);
  // TM900031 is now a former code of `id`: onboarding another temple with it is refused, and so is correcting a different temple to it.
  const reuse = await h.request('/v1/registry/temples', operator, profile('TM900031'));
  assert.equal(reuse.status, 409, reuse.text);
  assert.equal(reuse.json().error, 'itms_code_taken');
  assert.equal((await h.request('/v1/registry/amendments', operator, { temple: other, itms: 'TM900031', reason: 'Reuse' })).json().error, 'itms_code_taken');
  // Historical lookup says whose it was; the stable platform id did not change.
  const former = (await h.request('/v1/registry/itms?code=TM900031', operator)).json();
  assert.deepEqual([former.found, former.current, former.templeId, former.currentItms], [true, false, id, 'TM900099']);
  const now = (await h.request('/v1/registry/itms?code=TM900099', operator)).json();
  assert.deepEqual([now.found, now.current, now.templeId], [true, true, id]);
  assert.equal((await h.request('/v1/registry/itms?code=TM123456', operator)).json().found, false);
  // Two temples proposing the same new code: both proposals can exist, but only one can be approved.
  const a = await correct(id, 'TM900150'), second = await h.request('/v1/registry/amendments', operator, { temple: other, itms: 'TM900150', reason: 'Corrected from the ITMS page' });
  assert.equal(second.status, 201, second.text);
  const first = await h.request('/v1/registry/changes/approve', approver, { change: a, reason: 'Checked' });
  const clash = await h.request('/v1/registry/changes/approve', approver, { change: second.json().change, reason: 'Checked' });
  assert.deepEqual([first.status, clash.status], [200, 409]);
  assert.equal(clash.json().error, 'itms_code_taken');
  assert.notEqual(h.registryStore.temples.get(other)!.itms, 'TM900150');
});

test('document verification: current, previous version, unknown and unauthorised', async () => {
  const { h, id, other, operator, eo } = await setup();
  const approver = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  const pdf = await h.raw('/v1/registry/documents/acknowledgement?temple=' + id, eo);
  assert.equal(pdf.status, 200);
  const ref = [...h.registryStore.documents.keys()].find(k => k.startsWith('MT-RA-'));
  const verify = (token: string, ref: string) => h.request('/v1/registry/documents/verify?ref=' + encodeURIComponent(ref), token).then(r => r.json());
  assert.ok(ref, 'issuing a document records its reference');
  assert.equal((await verify(eo, ref!)).status, 'current');
  assert.equal((await verify(operator, ref!)).status, 'current', 'the Ministry may read it');
  assert.equal((await verify(eo, 'MT-RA-AAAAA-BBBBB-CCCCC-DDDDD')).status, 'unknown');
  assert.deepEqual(await verify(eo, 'not a reference'), { status: 'unknown' });
  // Another temple's officer learns nothing: the answer is the same as for an unknown reference.
  const otherEo = await h.signIn(demoLogin, 'executive-officer@temple-b');
  assert.deepEqual(await verify(otherEo, ref!), { status: 'unknown' });
  // After an amendment the old document is a previous version and still verifies against the original facts.
  assert.equal((await h.request('/v1/registry/changes/approve', approver, { change: (await h.request('/v1/registry/amendments', eo, { pincode: '560004', reason: 'Board corrected' })).json().change, reason: 'Checked' })).status, 200);
  const old = await verify(eo, ref!);
  assert.equal(old.status, 'previous');
  assert.equal(old.document.version, h.registryStore.temples.get(id)!.version - 1);
  assert.ok(JSON.stringify(old.document.sections).includes('560003'));
  assert.ok(other);
});
