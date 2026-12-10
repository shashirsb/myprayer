// Pre-GCP batch 8 (M11-02): a partial-day blackout window of the module 11 calendar also blocks mantapa hall bookings (module 19) for the hours
// it covers; the rest of the day stays bookable. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { windowClash } from '../src/ritual-windows.ts';
import { festivalWorld } from './festival-world.ts';

test('a partial-day blackout window blocks overlapping hall bookings only; refusals are evidenced', async () => {
  const day = { windows: [{ id: 'w', from: '10:30', to: '11:00', category: 'grahana' }, { id: 'l', from: '14:00', to: '15:00', category: 'grahana', lifted: { by: 'x', at: 'x', reason: 'x' } }] } as never;
  assert.equal(windowClash(day, '10:00', '10:30'), null, 'touching is not overlapping');
  assert.equal(windowClash(day, '10:00', '10:31')?.id, 'w');
  assert.equal(windowClash(day, '14:00', '15:00'), null, 'a lifted window no longer blocks');
  const f = await festivalWorld();
  await f.w.setModule('a', 'rituals', 'active');
  await f.w.setModule('a', 'mantapa', 'active');
  const { ok, req, p } = f;
  const hall = (await ok(req('/v1/institutional/halls', p.officer.a, { requestKey: f.w.next('hal'), code: 'WIN', name: 'Window hall', capacity: 300, tariff: 10000 }))).hall;
  await ok(req('/v1/institutional/halls/decide', p.approver.a, { hall: hall.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  const body = (start: string, end: string) => ({ hall: hall.id, requestKey: f.w.next('prg'), kind: 'cultural', day: f.day(9), start, end, title: 'Synthetic programme', organiserName: 'Synthetic Organiser', organiserPhone: '9000012345', guests: 50 });
  await ok(req('/v1/ritual-ops/windows', p.officer.a, { requestKey: f.w.next('win'), day: f.day(9), from: '10:30', to: '11:00', category: 'grahana', reason: 'Grahana sparsha kala (synthetic)' }));
  const refused = await req('/v1/institutional/programmes', p.officer.a, body('10:00', '12:00'));
  assert.equal(refused.status, 409, refused.text);
  assert.deepEqual([refused.json().error], ['blackout_window']);
  await ok(req('/v1/institutional/programmes', p.officer.a, body('12:00', '14:00')));
  assert.ok((await f.h.events()).some(e => e.action === 'institutional.programme.book' && e.reason === 'blackout_window'));
  // A window over hours already booked for the hall is refused (RX-1 refuseWindowWhenScheduled), like one over scheduled rituals.
  const over = await req('/v1/ritual-ops/windows', p.officer.a, { requestKey: f.w.next('win'), day: f.day(9), from: '13:00', to: '13:30', category: 'grahana', reason: 'Grahana sparsha kala (synthetic)' });
  assert.equal(over.json().error, 'hall_programmes_in_window');
});
