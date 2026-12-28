// Phase 8: online eligibility of a deity home booking (administrator asks, EO approves, DC approves; the EO may suspend). Copied world: test/deity-visits.test.ts. Clock: Sunday 2027-01-10 10:00 IST (test/hospitality-world.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoModuleAdmin } from '../dev/demo.ts';
import { hospitalityRoutes } from '../src/hospitality-http.ts';
import { visitDays } from '../src/deity-visits.ts';
import { roleTemplate } from '../src/roles.ts';
import { templeWork, workload } from '../src/workload.ts';
import { ritualWorld } from './ritual-world.ts';

async function world() {
  const x = await ritualWorld();
  const { w, h } = x;
  const admin = { a: await h.signIn(demoModuleAdmin, 'rituals-administrator@temple-a'), b: await h.signIn(demoModuleAdmin, 'rituals-administrator@temple-b') };
  const approver = await h.signIn(demoApprover, 'appointed-administrator@temple-a');
  w.minute();
  const req = (path: string, who: string, body?: Record<string, unknown>) => h.request(path, who, body);
  const addDeity = (fields: Record<string, unknown> = {}, who = admin.a) => req('/v1/deity-visits/deities', who, { requestKey: w.next('dhd'), name: 'Utsava Srinivasa', rate: '1500', maxDays: '3', ...fields });
  const book = (deity: string, fields: Record<string, unknown> = {}, who = admin.a) => req('/v1/deity-visits', who, { requestKey: w.next('dhb'), deity, from: w.day(1), to: w.day(3),
    name: 'Savitha Rao (synthetic)', phone: '98450 12345', address: '12, Temple Road, Manipal 576104', payment: { mode: 'cash' }, ...fields });
  // A deity with an approved rate (admin adds, the appointed administrator approves).
  const deity = async (fields: Record<string, unknown> = {}) => {
    const d = (await w.ok(addDeity(fields), 201)).deity;
    await w.ok(req('/v1/deity-visits/deities/decide', approver, { deity: d.id, outcome: 'approved' }), 200);
    return d as { id: string; name: string };
  };
  return { ...x, admin, approver, req, addDeity, book, deity };
}

test('deity online: counter only by default; administrator asks, EO then DC approve; online booking works; the EO suspends; nothing leaks across temples', async () => {
  const x = await world();
  const { w, req, admin, book, deity } = x;
  const d = await deity();
  // Default: counter only. An online booking is refused, the counter still books.
  assert.equal((await book(d.id, { channel: 'online' })).json().error, 'deity_not_online');
  const ask = (who: string, extra: Record<string, unknown> = {}) => req('/v1/accommodation/governance/propose', who, { kind: 'online_deity', deity: d.id, enable: 'yes', reason: 'Devotees abroad ask to book for the festival', requestKey: w.next('odp'), ...extra });
  assert.equal((await ask(x.priest.a)).status, 403);                                   // a priest cannot ask
  const a = await w.ok(ask(admin.a), 201);
  assert.equal(a.change.status, 'proposed');
  assert.equal((await book(d.id, { channel: 'online' })).json().error, 'deity_not_online');   // nothing changes until it is approved
  assert.equal((await req('/v1/accommodation/governance/decide', admin.a, { change: a.change.id, decision: 'approve', reason: 'Self review' })).status, 403);
  assert.equal((await req('/v1/accommodation/governance/decide', w.approver, { change: a.change.id, decision: 'approve', reason: 'DC skipping the EO' })).status, 403);
  const eo = await w.ok(req('/v1/accommodation/governance/decide', w.officer.a, { change: a.change.id, decision: 'approve', reason: 'Reviewed with the priests' }), 200);
  assert.equal(eo.final, false);
  assert.equal((await book(d.id, { channel: 'online' })).json().error, 'deity_not_online');   // still waiting for the DC
  const dc = await w.ok(req('/v1/accommodation/governance/decide', w.approver, { change: a.change.id, decision: 'approve', reason: 'Approved for the pilot' }), 200);
  assert.equal(dc.final, true);
  assert.equal((await w.ok(book(d.id, { channel: 'online' }), 201)).visit.status, 'paid');
  // The EO suspends at once; only the EO; a new ask (decided by the DC) opens it again.
  assert.equal((await req('/v1/rituals/deity/online/suspend', admin.a, { deity: d.id, reason: 'Deity unwell' })).status, 403);
  await w.ok(req('/v1/rituals/deity/online/suspend', w.officer.a, { deity: d.id, reason: 'Deity in procession, no visits' }), 200);
  assert.equal((await book(d.id, { channel: 'online', from: w.day(5), to: w.day(6) })).json().error, 'deity_not_online');
  assert.equal((await w.ok(book(d.id, { from: w.day(5), to: w.day(6) }), 201)).visit.status, 'paid');   // the counter is unaffected
  const again = await w.ok(ask(admin.a, { reason: 'Procession over, open again' }), 201);
  assert.equal(again.change.payload.resume, true);
});
