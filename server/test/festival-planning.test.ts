// Festival Control extensions (pre-GCP batch 9): calendar-version impact review (M13-02, FV-5), demand forecast from recorded history and
// simulated referrals of incidents to outside agencies (M13-03, FV-6, FV-7). Clock: Sunday 2027-01-10 10:00 IST. Synthetic data and simulators only.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { demoCatalogueReviewer } from '../dev/demo.ts';
import { utsavaProposal } from '../dev/rituals-fixtures.ts';
import { addDays } from '../src/hospitality-core.ts';
import { festivalWorld } from './festival-world.ts';
import type { FestivalWorld } from './festival-world.ts';

const DAY = 86_400_000;
const refusalOf = (r: { json: () => Record<string, any> }) => String(r.json().error ?? '');
const deniedWhy = async (f: FestivalWorld, r: { status: number }) => { assert.equal(r.status, 403); const ev = (await f.events()).filter(e => e.outcome !== 'allowed'); return ev[ev.length - 1].reason; };

// An approved temple utsava calendar (Brahmotsava on `offset` .. offset+2 days from today), proposed by the officer and approved by the reviewer.
async function utsava(f: FestivalWorld, offset: number) {
  const reviewer = await f.h.signIn(demoCatalogueReviewer, 'catalogue-reviewer@syn-state@syn-dist-1');
  const src = (await f.ok(f.req('/v1/rituals/sources', f.p.officer.a, { ...utsavaProposal(f.w.today, f.w.next('uts'), offset), edition: 'SYN-UTS-REV-' + offset }))).source;
  await f.ok(f.req('/v1/rituals/sources/decide', reviewer, { source: src.id, decision: 'approve', note: 'Synthetic decision on the fixture calendar' }), 200);
  f.minutes(1);
  return src as { id: string; number: string; entries: { ref: string; day: string; festival?: string }[] };
}

test('calendar-version review: a revised utsava calendar opens a review, blocks going live, and realigning moves every dated item back to approval', async () => {
  const f = await festivalWorld();
  const { ok, req, p, h } = f;
  const v1 = await utsava(f, 5);
  const entry = v1.entries.find(e => e.festival === 'Brahmotsava (synthetic)')!;
  const createPage = await req('/temple/festivals/new', p.officer.a);
  assert.ok(createPage.text.includes('select data-calendar-entry'));
  assert.ok(createPage.text.includes('data-source="' + v1.id + '" data-ref="' + entry.ref + '"'));
  assert.ok(!(await req('/temple/festivals/new', p.officer.b)).text.includes(v1.id));
  // A complete plan dated from the calendar, approved.
  const plan = await f.approved({ code: 'FES-BRAHMA-27', startDay: f.day(5), endDay: f.day(7), utsavaSource: v1.id, utsavaEntry: entry.ref });
  assert.equal(plan.status, 'approved');
  assert.equal((await ok(req('/v1/festival/calendar/scan', p.officer.a, { festival: plan.id }), 200)).findings, 0, 'nothing changed yet');
  // The temple's revised calendar moves the Brahmotsava two days later.
  const v2 = await utsava(f, 7);
  assert.equal((await req('/v1/festival/calendar/scan', p.marshal.a, { festival: plan.id })).status, 403);
  const scan = await ok(req('/v1/festival/calendar/scan', p.control.a, { festival: plan.id }), 200);
  const review = scan.review;
  assert.equal(scan.created, true); assert.equal(review.status, 'open'); assert.equal(review.suggestedShiftDays, 2); assert.equal(review.to.sourceNumber, v2.number);
  assert.equal(review.findings[0].kind, 'moved'); assert.deepEqual(review.findings[0].toDays, [f.day(7), f.day(8), f.day(9)]);
  assert.equal((await ok(req('/v1/festival/calendar/scan', p.officer.a, { festival: plan.id }), 200)).created, false, 'the same change is recorded once');
  // The sweep finds nothing new; the executive officer was notified of the control room's finding.
  assert.equal((await h.hospitality.sweep()).festival.planning.reviews, 0);
  assert.ok((await h.hospitalityStore.find('ritualNotifications', { subjectId: review.id }, 10)).length >= 1);
  // Going live is blocked while the review is open (FV-5).
  await f.jump(4 * DAY);
  const blocked = await req('/v1/festival/plans/live', p.control.a, { festival: plan.id });
  assert.equal(refusalOf(blocked), 'calendar_review_open');
  // Realign: out-of-range shifts are refused; the plan moves by two days with its processions and gates and returns to draft.
  const cur = (await f.detail(plan.id)).festival;
  assert.equal(refusalOf(await req('/v1/festival/calendar/resolve', p.officer.a, { review: review.id, action: 'realign', shiftDays: 30, reason: 'Following the revised calendar' })), 'invalid_shift');
  assert.equal((await req('/v1/festival/calendar/resolve', p.control.a, { review: review.id, action: 'realign', shiftDays: 2, reason: 'Following the revised calendar' })).status, 403);
  const done = await ok(req('/v1/festival/calendar/resolve', p.officer.a, { review: review.id, action: 'realign', shiftDays: '2', version: cur.version, reason: 'Following the revised calendar' }), 200);
  assert.equal(done.review.status, 'resolved'); assert.equal(done.festivalStatus, 'draft');
  const moved = (await f.detail(plan.id)).festival;
  assert.deepEqual([moved.startDay, moved.endDay], [addDays(cur.startDay, 2), addDays(cur.endDay, 2)]);
  assert.deepEqual(moved.processions.map((x: { day: string }) => x.day), cur.processions.map((x: { day: string }) => addDays(x.day, 2)));
  assert.deepEqual(moved.gates.map((g: { day: string }) => g.day), cur.gates.map((g: { day: string }) => addDays(g.day, 2)));
  assert.equal(moved.calendarRef.sourceId, v2.id); assert.equal(moved.status, 'draft');
  // A further scan finds the plan in line with the calendar; it is resubmitted, approved and goes live.
  assert.equal((await ok(req('/v1/festival/calendar/scan', p.officer.a, { festival: plan.id }), 200)).findings, 0);
  await ok(req('/v1/festival/plans/submit', p.officer.a, { festival: plan.id, version: moved.version }), 200);
  await ok(req('/v1/festival/plans/decide', p.approver.a, { festival: plan.id, decision: 'approve', note: 'Re-approved after realignment' }), 200);
  await f.jump(2 * DAY);
  await ok(req('/v1/festival/plans/live', p.control.a, { festival: plan.id }), 200);
  const page = await req('/temple/festival-extensions/' + plan.id, p.officer.a);
  assert.match(page.text, new RegExp(`data-calendar-review="[^"]+:resolved"`));
});

test('calendar-version review: keeping the plan needs a different approver; a moved ritual occurrence is a finding; temple B sees nothing', async () => {
  const f = await festivalWorld();
  const { ok, req, p } = f;
  const v1 = await utsava(f, 5);
  const entry = v1.entries.find(e => e.festival === 'Brahmotsava (synthetic)')!;
  const plan = await f.create({ code: 'FES-KEEP-27', startDay: f.day(5), endDay: f.day(7), utsavaSource: v1.id, utsavaEntry: entry.ref });
  await utsava(f, 6);
  const review = (await ok(req('/v1/festival/calendar/scan', p.officer.a, { festival: plan.id }), 200)).review;
  assert.equal(review.suggestedShiftDays, 1);
  assert.equal((await req('/v1/festival/planning?id=' + plan.id, p.control.b)).status, 403);
  assert.equal((await req('/v1/festival/calendar/resolve', p.officer.b, { review: review.id, action: 'keep', reason: 'Cross-temple attempt' })).status, 403);
  const kept = await ok(req('/v1/festival/calendar/resolve', p.officer.a, { review: review.id, action: 'keep', reason: 'Our temple keeps the traditional dates this year' }), 200);
  assert.equal(kept.review.status, 'awaiting-confirmation');
  assert.equal(await deniedWhy(f, await req('/v1/festival/calendar/confirm', p.self, { review: review.id, decision: 'approve', note: 'Self confirmation attempt' })), 'self_review_refused');
  const back = await ok(req('/v1/festival/calendar/confirm', p.approver.a, { review: review.id, decision: 'reject', note: 'Discuss with the archakas first' }), 200);
  assert.equal(back.review.status, 'open');
  await ok(req('/v1/festival/calendar/resolve', p.officer.a, { review: review.id, action: 'keep', reason: 'Archakas confirmed the traditional dates' }), 200);
  assert.equal((await ok(req('/v1/festival/calendar/confirm', p.approver.a, { review: review.id, decision: 'approve', note: 'Confirmed with the archakas' }), 200)).review.status, 'resolved');
  const page = await ok(req('/v1/festival/planning?id=' + plan.id, p.officer.a), 200);
  assert.equal(page.reviews[0].status, 'resolved'); assert.equal(page.detected.recorded, true);
  // A procession tied to a scheduled ritual occurrence (Module 11): when the occurrence moves, a new review names it.
  const store = f.h.hospitalityStore, temple = (await f.detail(plan.id)).festival.institution;
  const occ = { id: crypto.randomUUID(), institution: temple, number: 'SYN/RIT/990001', seq: 990001, requestKey: 'synthetic-occurrence-1', seriesId: 's', seriesNumber: 'SYN/RSR/1', seriesIndex: 1, itemId: 'i', itemName: 'Ratha puja (synthetic)',
    itemSource: 'catalogue', day: f.day(6), start: '16:00', end: '17:00', durationMinutes: 60, startsAt: '', endsAt: '', slotKey: 'syn-slot-1', status: 'scheduled', scheduledBy: 'synthetic', scheduledRole: 'ritual-lead',
    scheduledAt: '', requests: [], version: 1, history: [], policy: { version: 'x', source: 'demo-default' }, synthetic: true };
  await store.transact(tx => tx.insert('ritualOccurrences', occ as never));
  const withProcession = (await f.detail(plan.id)).festival;
  await ok(f.amend('processions', { day: f.day(6), name: 'Ratha yatra', start: '16:00', end: '19:00', route: 'East gate\nCar street\nTemple', diversion: 'East gate\nService lane\nTemple', marshal: 'demo-marshal', occurrence: occ.number }, withProcession), 200);
  await store.transact(tx => tx.update('ritualOccurrences', occ.id, { version: 1 }, { day: f.day(7), version: 2 } as never));
  const second = (await ok(req('/v1/festival/calendar/scan', p.officer.a, { festival: plan.id }), 200)).review;
  assert.ok(second.findings.some((x: { kind: string; toDays?: string[] }) => x.kind === 'occurrence-moved' && x.toDays?.[0] === f.day(7)));
  assert.ok(second.findings.some((x: { kind: string }) => x.kind === 'moved'), 'the kept calendar difference is listed again with the new finding');
  assert.ok((await f.events()).some(e => e.action === 'festival.calendar.confirm' && e.outcome === 'allowed'));
});

test('demand forecast: from the peaks of earlier festivals of the family raised by growth; default share without history; accuracy after the event', async () => {
  const f = await festivalWorld();
  const { ok, req, p } = f;
  // An earlier festival of the family: live, counted (peak 400 at GATE1 on day one, 300 on day two), closed.
  const past = await f.live({ code: 'FES-RATH-26', startDay: f.day(4), endDay: f.day(5) });
  const pastForecast = (await ok(req('/v1/festival/forecasts', p.control.a, { festival: past.id, requestKey: f.w.next('ffc') }))).forecast;
  assert.equal(pastForecast.rows.find((r: { zone: string }) => r.zone === 'GATE1').expectedPeak, 360, 'no history: 60% of 600');
  await f.at(past.startDay, '09:00');
  await ok(f.count(past, 'GATE1', 400, p.control.a));
  f.minutes(5); await ok(f.count(past, 'GATE1', 250, p.control.a));
  await f.at(past.endDay, '09:00');
  await ok(f.count(past, 'GATE1', 300, p.control.a));
  await ok(req('/v1/festival/plans/close', p.control.a, { festival: past.id, note: 'Festival concluded (synthetic)' }), 200);
  // The new festival of the same family, with an extra zone that has no history.
  let next = await f.create({ code: 'FES-RATH-27', startDay: f.day(10), endDay: f.day(11) });
  next = await f.fill(next);
  next = (await ok(f.amend('zones', { code: 'PARK1', name: 'Parking bay', kind: 'parking', capacity: 500 }, next), 200)).festival;
  assert.equal((await req('/v1/festival/forecasts', p.marshal.a, { festival: next.id, requestKey: f.w.next('ffc') })).status, 403);
  const preview = await ok(req('/v1/festival/forecasts/preview?id=' + next.id, p.officer.a), 200);
  assert.equal(preview.history.length, 1);
  const fc = (await ok(req('/v1/festival/forecasts', p.officer.a, { festival: next.id, requestKey: f.w.next('ffc') }))).forecast;
  const row = (day: string, zone: string) => fc.rows.find((r: { day: string; zone: string }) => r.day === day && r.zone === zone);
  assert.equal(row(next.startDay, 'GATE1').expectedPeak, 440); assert.equal(row(next.startDay, 'GATE1').basis, 'history');
  assert.equal(row(next.endDay, 'GATE1').expectedPeak, 330, 'day two from day two of history');
  assert.equal(row(next.startDay, 'GATE1').level, 'amber', '440 of 600 is above the FE-6 amber share'); assert.equal(row(next.startDay, 'GATE1').recommendedMarshals, 3);
  assert.equal(row(next.startDay, 'PARK1').basis, 'default'); assert.equal(row(next.startDay, 'PARK1').expectedPeak, 300);
  assert.equal(row(next.startDay, 'Q1').basis, 'default', 'a zone that was never counted has no history');
  assert.match(fc.inputsChecksum, /^[0-9a-f]{64}$/); assert.equal(fc.revision, 1);
  // A new revision supersedes the first; FV-6 can require a forecast before going live.
  const fc2 = (await ok(req('/v1/festival/forecasts', p.control.a, { festival: next.id, requestKey: f.w.next('ffc'), note: 'After the parking survey' }))).forecast;
  assert.equal(fc2.revision, 2);
  const plan = await ok(req('/v1/festival/planning?id=' + next.id, p.officer.a), 200);
  assert.equal(plan.current.revision, 2); assert.equal(plan.forecasts.length, 2);
  // Accuracy: the earlier festival's own forecast (default basis) against what was counted.
  const fcPast = await req('/v1/festival/forecasts', p.officer.a, { festival: past.id, requestKey: f.w.next('ffc') });
  assert.equal(refusalOf(fcPast), 'festival_finished');
  const acc = (await ok(req('/v1/festival/planning?id=' + past.id, p.officer.a), 200)).accuracy;
  const day1 = acc.rows.find((r: { day: string; zone: string }) => r.day === past.startDay && r.zone === 'GATE1');
  assert.deepEqual([day1.forecast, day1.actual, day1.errorPercent], [360, 400, 11.1]);
  assert.equal(acc.rows.find((r: { zone: string }) => r.zone === 'HALL1').actual, null);
  const page = await req('/temple/festival-extensions/' + past.id, p.officer.a);
  assert.match(page.text, /data-forecast-actual="GATE1:400"/);
  void DAY;
});

test('referrals: an incident is referred to an agency through the simulator; failures retry; unacknowledged referrals escalate; outcome closes it', async () => {
  const f = await festivalWorld();
  const { ok, req, p, h } = f;
  const plan = await f.live();
  const sim = h.hospitality.festivalAgencySim!;
  const incident = async (category: string) => (await ok(req('/v1/festival/incidents', p.control.a, { festival: plan.id, requestKey: f.w.next('inc'), category, severity: 'high', zone: 'GATE1', description: 'Synthetic incident for referral' }))).incident;
  const med = await incident('medical');
  const refer = (fields: Record<string, unknown> = {}, who = p.control.a) => req('/v1/festival/referrals', who, { incident: med.id, requestKey: f.w.next('frf'), agency: 'ambulance', ageBand: 'senior', summary: 'Elderly devotee fainted in the queue, conscious', ...fields });
  assert.equal((await refer({}, p.marshal.a)).status, 403);
  assert.equal(refusalOf(await refer({ summary: 'Call the son on 98765 43210' })), 'summary_has_personal_data');
  assert.equal(refusalOf(await refer({ agency: 'aliens' })), 'agency_not_allowed');
  const lost = await incident('lost-property');
  assert.equal(refusalOf(await req('/v1/festival/referrals', p.control.a, { incident: lost.id, requestKey: f.w.next('frf'), agency: 'police', summary: 'Bag left at the gate' })), 'category_not_referable');
  // Acknowledged at once by the simulated agency.
  sim.script('ack');
  const r1 = (await ok(refer())).referral;
  assert.equal(r1.status, 'acknowledged'); assert.match(r1.ref, /^SIM-AMBULANCE-/); assert.equal(r1.ack.via, 'agency');
  assert.equal(refusalOf(await refer()), 'referral_already_open');
  // A police referral: the channel fails, the control room retries; then nobody acknowledges and it escalates.
  sim.script('fail');
  const r2 = (await ok(refer({ agency: 'police', summary: 'Pickpocketing reported near the gate' }))).referral;
  assert.equal(r2.status, 'failed'); assert.equal(r2.lastError, 'simulated_agency_unreachable');
  const retried = (await ok(req('/v1/festival/referrals/retry', p.control.a, { referral: r2.id }), 200)).referral;
  assert.equal(retried.status, 'sent'); assert.equal(retried.attempts, 2);
  f.minutes(16);
  assert.equal((await h.hospitality.sweep()).festival.planning.escalated, 1);
  assert.equal((await h.hospitalityStore.get('festivalReferrals', r2.id))!.escalation?.level, 1);
  await ok(req('/v1/festival/referrals/simulate-ack', p.control.a, { referral: r2.id }), 200);
  // Outcome closes the referral; the record carries the age band but no name or number; the Ministry sees counts only.
  assert.equal(refusalOf(await req('/v1/festival/referrals/outcome', p.control.a, { referral: r1.id, outcome: 'nonsense', note: 'x' })), 'invalid_outcome');
  const closed = (await ok(req('/v1/festival/referrals/outcome', p.control.a, { referral: r1.id, outcome: 'taken-to-hospital', note: 'Taken to the district hospital for observation' }), 200)).referral;
  assert.equal(closed.status, 'closed');
  assert.ok(sim.sent.every(x => !/\d{6,}/.test(x.summary)));
  const ministry = await req('/ministry/festival-extensions', p.ministry1);
  assert.equal(ministry.status, 200); assert.ok(!ministry.text.includes('fainted'), 'no summaries for the Ministry');
  assert.match(ministry.text, /data-ministry-ext="[^"]+:0:0:0:2"/);
  assert.equal((await req('/ministry/festival-extensions', p.ministry2)).text.includes('data-ministry-ext="' + 'SYN'), false);
  const page = await req('/temple/festival-extensions/' + plan.id, p.control.a);
  assert.match(page.text, /data-referral="[^"]+:closed"/); assert.match(page.text, /data-referral="[^"]+:acknowledged"/);
});
