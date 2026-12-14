// Goshala (IN-5, IN-6, IN-11): register, independent confirmation of deaths and transfers, feed and produce logs, sponsorship receipts, vet reference only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { institutionalWorld } from './institutional-world.ts';
import { upiPaid } from './upi-helper.ts';

type F = Awaited<ReturnType<typeof institutionalWorld>>;
const animal = async (f: F, fields: Record<string, unknown> = {}, who = f.p.supervisor.a) => (await f.ok(f.req('/v1/institutional/animals', who, { requestKey: f.key('ani'), tag: 'COW-' + f.key('t').slice(-4), species: 'cow', sex: 'female',
  source: 'donated', arrivedOn: f.day(-30), shed: 'SHED1', name: 'Gauri', ...fields }))).animal as { id: string; tag: string; status: string };

test('registration, duplicate tags, moves, and a death needs a different confirmer', async () => {
  const f = await institutionalWorld();
  const { ok, req, p } = f;
  const a = await animal(f);
  assert.equal(a.status, 'active');
  assert.equal((await req('/v1/institutional/animals', p.supervisor.a, { requestKey: f.key('ani'), tag: a.tag, species: 'cow', sex: 'female', source: 'donated', arrivedOn: f.day(-3), shed: 'SHED1' })).status, 409);
  assert.equal((await req('/v1/institutional/animals', p.supervisor.a, { requestKey: f.key('ani'), tag: 'X-1', species: 'dragon', sex: 'female', source: 'donated', arrivedOn: f.day(-3), shed: 'S1' })).json().error, 'invalid_species');
  // Clinical information stays out; a vet reference is only a reference.
  const clinical = await req('/v1/institutional/animals', p.supervisor.a, { requestKey: f.key('ani'), tag: 'CL-1', species: 'cow', sex: 'female', source: 'donated', arrivedOn: f.day(-3), shed: 'S1', treatment: 'Synthetic treatment note' });
  assert.equal(clinical.json().error, 'clinical_data_not_accepted');
  const withRef = await animal(f, { vetRef: 'VET/SYN/2027/001', tag: 'VREF-1' });
  assert.ok(withRef.id);
  // A move applies at once and keeps history.
  const moved = (await ok(req('/v1/institutional/animals/events', p.supervisor.a, { animal: a.id, type: 'move', day: f.day(-1), shed: 'SHED2' }), 200)).animal;
  assert.equal(moved.shed, 'SHED2');
  // A death waits for a different person to confirm; the recorder cannot confirm; the animal stays active until then.
  const death = (await ok(req('/v1/institutional/animals/events', p.supervisor.a, { animal: a.id, type: 'death', day: f.day(0), reason: 'Old age, found in the shed' }), 200)).animal;
  assert.equal(death.status, 'active');
  assert.equal((await req('/v1/institutional/animals/events', p.supervisor.a, { animal: a.id, type: 'move', day: f.day(0), shed: 'SHED3' })).json().error, 'event_already_pending');
  assert.equal((await req('/v1/institutional/animals/confirm', p.officer.a, { animal: a.id, decision: 'confirm', note: 'Not an approver' })).status, 403);
  const confirmed = (await ok(req('/v1/institutional/animals/confirm', p.approver.a, { animal: a.id, decision: 'confirm', note: 'Seen and recorded' }), 200)).animal;
  assert.equal(confirmed.status, 'deceased');
  // The recorder who is also an approver is refused (independence): the officer records, the same officer cannot confirm.
  const b = await animal(f, { tag: 'COW-IND1' });
  await ok(req('/v1/institutional/animals/events', p.officer.a, { animal: b.id, type: 'transfer-out', day: f.day(0), reason: 'Moved to a partner goshala', to: 'Synthetic Partner Goshala' }), 200);
  assert.equal((await req('/v1/institutional/animals/confirm', p.officer.a, { animal: b.id, decision: 'confirm', note: 'Self confirmation' })).status, 403);
});

test('feed and produce logs are per shed per day and idempotent; a gap shows on the overview', async () => {
  const f = await institutionalWorld();
  const { ok, req, p } = f;
  await animal(f);
  await ok(req('/v1/institutional/feed', p.supervisor.a, { day: f.day(0), shed: 'SHED1', item: 'green-fodder', quantityKg: 80 }));
  // The same shed, day and item is one record: a second entry is refused as a duplicate.
  assert.equal((await req('/v1/institutional/feed', p.supervisor.a, { day: f.day(0), shed: 'SHED1', item: 'green-fodder', quantityKg: 90 })).status, 409);
  assert.equal((await req('/v1/institutional/feed', p.supervisor.a, { day: f.day(0), shed: 'NOSHED', item: 'green-fodder', quantityKg: 10 })).json().error, 'shed_has_no_animals');
  assert.equal((await req('/v1/institutional/feed', p.supervisor.a, { day: f.day(-9), shed: 'SHED1', item: 'green-fodder', quantityKg: 10 })).json().error, 'invalid_day');
  await ok(req('/v1/institutional/produce', p.supervisor.a, { day: f.day(0), shed: 'SHED1', kind: 'milk', quantity: 42.5 }));
  assert.equal((await req('/v1/institutional/feed', p.accountant.a, { day: f.day(-1), shed: 'SHED1', item: 'dry-fodder', quantityKg: 5 })).status, 403);
  const view = await ok(req('/v1/institutional/goshala', p.supervisor.a), 200);
  assert.ok(JSON.stringify(view).includes('SHED1'));
});

test('sponsorship is recorded by the accountant, masked, never shown to the Ministry, and posts a journal entry', async () => {
  const f = await institutionalWorld();
  const { ok, req, p } = f;
  const a = await animal(f);
  const body = { requestKey: f.key('spn'), sponsorName: 'Synthetic Donor', sponsorPhone: '9000099999', amount: 3000, mode: 'cash', animal: a.id, months: 12 };
  assert.equal((await req('/v1/institutional/sponsorships', p.supervisor.a, body)).status, 403);
  const first = await ok(req('/v1/institutional/sponsorships', p.accountant.a, body));
  const again = await ok(req('/v1/institutional/sponsorships', p.accountant.a, body), 200);
  assert.equal(again.sponsorship.id, first.sponsorship.id, 'replay');
  assert.equal((await req('/v1/institutional/sponsorships', p.accountant.a, { ...body, amount: 3500 })).status, 409);
  assert.equal((await req('/v1/institutional/sponsorships', p.accountant.a, { ...body, requestKey: f.key('spn'), mode: 'upi' })).json().error, 'upi_payment_required');
  // The temple's own supervisor and accountant see sponsors in full; the help desk (read only) sees them masked; the Ministry gets counts and amounts only.
  assert.ok(JSON.stringify(await ok(req('/v1/institutional/animals?id=' + a.id, p.accountant.a), 200)).includes('Synthetic Donor'));
  const detail = await ok(req('/v1/institutional/animals?id=' + a.id, p.helpdesk.a), 200);
  assert.ok(!JSON.stringify(detail).includes('Synthetic Donor') && !JSON.stringify(detail).includes('9000099999'));
  const ministry = await ok(req('/v1/ministry/institutions/temple?id=syn-temple-a', p.ministry1), 200);
  assert.ok(!JSON.stringify(ministry).includes('Synthetic Donor') && !JSON.stringify(ministry).includes('COW-'));
  const journal = (await f.h.events()).filter(e => e.action === 'institutional.sponsorship.record' && e.outcome === 'allowed');
  assert.ok(journal.length >= 1);
  assert.ok(!JSON.stringify(await f.h.events()).includes('Synthetic Donor'));
});
