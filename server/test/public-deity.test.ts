// Phase 8: the public deity home booking page (EN/KN, item-level online eligibility, hold and sweep, own-booking check, isolation). World copied from test/deity-online.test.ts. Clock: Sunday 2027-01-10 10:00 IST (test/hospitality-world.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoApprover, demoLogin, demoModuleAdmin } from '../dev/demo.ts';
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


test('public deity booking: only approved deities are offered; books through the counter rules; own booking needs number and mobile; unpaid hold is swept; suspension and isolation', async () => {
  const x = await world();
  const { w, h, req, admin, deity } = x;
  const code = w.code('a'), codeB = w.code('b');
  const d = await deity();
  const pub = (verb: string, fields: object, c = code) => h.request(`/v1/public/temples/${c}/deity-visits/${verb}`, '', fields);
  const info = async (c = code) => (await h.request(`/v1/public/temples/${c}/deity-visits`)).json();
  const guest = { name: 'Savitha Rao (synthetic)', phone: '9845012345', address: '12, Temple Road, Manipal 576104' };
  const asked = (extra: object = {}) => ({ deity: d.id, from: w.day(1), to: w.day(2), ...guest, requestKey: w.next('pdb') + '-web', ...extra });
  // Not approved for online: not listed, and a booking is refused.
  assert.equal((await info()).deities.length, 0);
  assert.match((await h.request(`/temples/${code}/deity-visits`)).text, /data-deity-closed/);
  assert.equal((await pub('book', asked())).json().error, 'deity_not_online');
  // The staff page offers the ask to the administrator, the decision to the EO, the pause to the EO.
  const staffPage = async (who: string) => (await h.request('/temple/deity-visits/deities', who)).text;
  assert.match(await staffPage(admin.a), /data-form="deity-online-open"/);
  // Approved (administrator, EO, DC).
  const a = await w.ok(req('/v1/accommodation/governance/propose', admin.a, { kind: 'online_deity', deity: d.id, enable: 'yes', reason: 'Devotees abroad ask to book', requestKey: w.next('onl') }), 201);
  assert.match(await staffPage(w.officer.a), /data-form="deity-online-approve"/);
  assert.doesNotMatch(await staffPage(admin.a), /data-form="deity-online-approve"/);   // the person who asked cannot decide
  await w.ok(req('/v1/accommodation/governance/decide', w.officer.a, { change: a.change.id, decision: 'approve', reason: 'Reviewed with the priests' }), 200);
  await w.ok(req('/v1/accommodation/governance/decide', w.approver, { change: a.change.id, decision: 'approve', reason: 'Approved for the pilot' }), 200);
  assert.match(await staffPage(w.officer.a), /data-form="deity-online-suspend"/);
  const i = await info();
  assert.deepEqual(i.deities.map((x: { name: string; rateMinor: number; maxDays: number }) => [x.name, x.rateMinor, x.maxDays]), [['Utsava Srinivasa', 150000, 3]]);
  const page = (await h.request(`/temples/${code}/deity-visits`)).text;
  assert.match(page, /data-form="deity-book"/); assert.match(page, /name="address"/); assert.match(page, /viewport/);
  assert.doesNotMatch(page, /name="(aadhaar|idNumber|email|dob)"/);   // nothing beyond name, mobile, address, occasion
  assert.match((await h.request(`/temples/${code}/deity-visits?lang=kn`)).text, /ಕನ್ನಡ/);
  // Validation uses the counter's rules.
  assert.equal((await pub('book', asked({ phone: '12345' }))).json().error, 'invalid_devotee_phone');
  assert.equal((await pub('book', asked({ address: '' }))).json().error, 'invalid_address');
  assert.equal((await pub('book', asked({ from: w.day(1), to: w.day(6) }))).json().error, 'too_many_days');
  assert.equal((await pub('book', asked({ requestKey: 'x' }))).json().error, 'request_key_required');
  // A booking: unpaid, held, priced from the approved rate, the address never comes back.
  const key = w.next('pdb') + '-web';
  const b = await pub('book', asked({ requestKey: key }));
  assert.equal(b.status, 201, b.text);
  const v = b.json();
  assert.equal(v.status, 'booked'); assert.equal(v.amountMinor, 300000); assert.ok(v.holdUntil); assert.equal(JSON.stringify(v).includes('Temple Road'), false);
  assert.equal((await pub('book', asked({ requestKey: key }))).json().replayed, true);   // same request again: same booking
  assert.equal((await pub('book', asked({ requestKey: key, name: 'Someone Else' }))).json().error, 'request_key_reused');
  assert.equal((await pub('book', asked())).json().error, 'deity_already_booked');   // the days are taken
  assert.deepEqual((await info()).deities[0].takenDays, [w.day(1), w.day(2)]);
  // Own booking: number and the same mobile number.
  assert.equal((await pub('status', { number: v.number, phone: '9876500000' })).status, 404);
  const s = await pub('status', { number: v.number, phone: guest.phone });
  assert.equal(s.status, 200); assert.equal(s.json().status, 'booked');
  // A held visit is a reservation, never shown as paid: the devotee sees what is outstanding.
  assert.equal(s.json().paymentStatus, 'due_at_temple'); assert.equal(s.json().amountDueMinor, 300000); assert.match(s.json().paymentNote, /Not paid yet/);
  assert.equal(v.paymentStatus, 'due_at_temple'); assert.equal(JSON.stringify(s.json()).includes('Temple Road'), false);
  assert.equal((await pub('status', { number: v.number, phone: guest.phone }, codeB)).status, 404);   // another temple cannot see it
  // The staff see it as an online booking; paid at the counter within the hold it is kept.
  await w.ok(req('/v1/deity-visits/pay', admin.a, { visit: v.id, payment: { mode: 'cash' } }), 200);
  h.advance(25 * 3_600_000); h.resetSessions(); h.advance(61_000);
  await h.hospitality.sweep();
  assert.equal((await pub('status', { number: v.number, phone: guest.phone })).json().status, 'paid');   // paid: not released
  const paidView = (await pub('status', { number: v.number, phone: guest.phone })).json();
  assert.equal(paidView.paymentStatus, 'paid'); assert.equal(paidView.amountDueMinor, undefined);
  // An unpaid one is released after the hold and the days are free again.
  const u = (await pub('book', asked({ from: w.day(5), to: w.day(5), phone: '9845099999' }))).json();
  assert.equal(u.status, 'booked');
  h.advance(25 * 3_600_000);
  await h.hospitality.sweep();
  assert.equal((await pub('status', { number: u.number, phone: '9845099999' })).json().status, 'cancelled');
  assert.equal((await pub('status', { number: u.number, phone: '9845099999' })).json().paymentStatus, 'released_unpaid');   // no fictitious refund
  assert.equal((await info()).deities[0].takenDays.includes(w.day(5)), false);
  // The EO suspends: it disappears from the page and bookings are refused.
  h.resetSessions(); h.advance(61_000);
  const eo = await h.signIn(demoLogin, 'executive-officer@temple-a');
  await w.ok(req('/v1/rituals/deity/online/suspend', eo, { deity: d.id, reason: 'Deity in procession, no visits' }), 200);
  assert.equal((await info()).deities.length, 0);
  assert.equal((await pub('book', asked({ from: w.day(8), to: w.day(8) }))).json().error, 'deity_not_online');
  // Temple B has nothing; the module switch of temple B does not matter to temple A.
  assert.equal((await info(codeB)).deities.length, 0);
  assert.equal((await pub('book', asked({ from: w.day(8), to: w.day(8) }), codeB)).status >= 400, true);
});
