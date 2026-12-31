// Festival control (module 13): live operations on a festival of temple A: shifts and the person-day fence, check-in, counts and queue actions,
// incidents and their escalation, notices, sanitation requests, shuttle departures and the notification inbox.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoSanitationSupervisor } from '../dev/demo.ts';
import { festivalWorld } from './festival-world.ts';

const DAY = 86_400_000;
// 403 answers carry no reason (the answer must not tell a caller why); the reason is in the evidence event.
const deniedWhy = async (f: Awaited<ReturnType<typeof festivalWorld>>, r: { status: number }) => { assert.equal(r.status, 403); const ev = (await f.events()).filter(e => e.outcome !== 'allowed'); return ev[ev.length - 1].reason; };
const refusalOf = (r: { json: () => Record<string, any> }) => String(r.json().error ?? r.json().reason ?? '');

test('shifts: the control room rosters marshals; a person holds no overlapping or too-close shifts, at this temple or another', async () => {
  const f = await festivalWorld();
  const { ok, req, p } = f;
  const both = await f.both();
  const plan = both.a;
  const s1 = await f.shift(plan, { start: '07:00', end: '12:00', headcount: 1 });
  assert.equal((await ok(f.assign(s1, 'demo-marshal'), 200)).shift.assignees[0].personId, 'demo-marshal');
  // Headcount is full; the same person twice; a volunteer into a crowd-worker shift; the executive officer (not control room) cannot roster.
  assert.equal(refusalOf(await f.assign(s1, 'demo-second-marshal')), 'shift_full');
  const s2 = await f.shift(plan, { start: '09:00', end: '13:00', postRef: 'HALL1', headcount: 2 });
  assert.equal(refusalOf(await f.assign(s2, 'demo-marshal')), 'person_unavailable');
  const s3 = await f.shift(plan, { start: '14:00', end: '18:00', postRef: 'HALL1', headcount: 2 });
  assert.equal(refusalOf(await f.assign(s3, 'demo-marshal')), 'rest_period_too_short');
  assert.equal(refusalOf(await f.assign(s3, 'demo-volunteer')), 'person_not_eligible');
  assert.equal((await f.assign(s3, 'demo-second-marshal', p.officer.a)).status, 403);
  // The same person at temple B at the same time is refused without naming the other temple.
  const sa = await f.shift(both.a, { start: '07:00', end: '12:00', headcount: 1 });
  const sb = await f.shift(both.b, { start: '09:00', end: '13:00', headcount: 1 }, p.control.b);
  await ok(f.assign(sa, 'demo-second-marshal'), 200);
  const clash = await f.assign(sb, 'demo-second-marshal', p.control.b);
  assert.equal(clash.status, 409);
  assert.equal(refusalOf(clash), 'person_unavailable_elsewhere');
  assert.ok(!clash.text.includes('FSH') && !clash.text.includes(both.a.number), 'no detail of the other temple');
  // Unassigning frees the person.
  await ok(req('/v1/festival/shifts/unassign', p.control.a, { shift: sa.id, person: 'demo-second-marshal', reason: 'Swapped with temple B' }), 200);
  await ok(f.assign(sb, 'demo-second-marshal', p.control.b), 200);
});

test('counts and queue actions: only a checked-in marshal counts at the zone; levels, red alert, hold and resume', async () => {
  const f = await festivalWorld();
  const { ok, req, p, h } = f;
  const plan = (await f.both()).a;
  const sh = await f.shift(plan, { start: '07:00', end: '12:00', headcount: 1 });
  await ok(f.assign(sh, 'demo-marshal'), 200);
  await f.at(plan.startDay, '06:55');
  // Not yet checked in: refused. A marshal who is not rostered: refused. A volunteer cannot count.
  assert.equal(await deniedWhy(f, await f.count(plan, 'GATE1', 100)), 'not_on_post');
  assert.equal(await deniedWhy(f, await f.count(plan, 'GATE1', 100, p.marshal2.a)), 'not_on_post');
  assert.equal((await f.count(plan, 'GATE1', 100, p.volunteer.a)).status, 403);
  await ok(req('/v1/festival/shifts/attend', p.marshal.a, { shift: sh.id, direction: 'in' }), 200);
  assert.equal(refusalOf(await req('/v1/festival/shifts/attend', p.marshal.a, { shift: sh.id, direction: 'in' })), 'already_checked_in');
  // A zone other than the post is refused; the post zone is accepted at each level.
  assert.equal(await deniedWhy(f, await f.count(plan, 'HALL1', 100)), 'not_on_post');
  assert.equal((await ok(f.count(plan, 'GATE1', 300, p.marshal.a))).count.level, 'green');
  f.minutes(5);
  assert.equal((await ok(f.count(plan, 'GATE1', 450))).count.level, 'amber');
  f.minutes(5);
  const red = (await ok(f.count(plan, 'GATE1', 560, p.marshal.a, { waitMinutes: 20 }))).count;
  assert.equal(red.level, 'red');
  assert.equal(red.percent, 93.3);
  // Replays are idempotent; a changed body under the same key is refused.
  const key = 'cnt-key-replay-0001';
  const first = await req('/v1/festival/counts', p.marshal.a, { festival: plan.id, requestKey: key, zone: 'GATE1', count: 100 });
  assert.equal(first.status, 201);
  assert.equal((await req('/v1/festival/counts', p.marshal.a, { festival: plan.id, requestKey: key, zone: 'GATE1', count: 100 })).status, 200);
  assert.equal(refusalOf(await req('/v1/festival/counts', p.marshal.a, { festival: plan.id, requestKey: key, zone: 'GATE1', count: 101 })), 'request_key_reused');
  // The control room was told when the zone turned red; the marshal sees the zone board but not the control room's actions list.
  const inbox = await ok(req('/v1/festival/notifications', p.control.a), 200);
  assert.ok(inbox.notifications.some((n: { kind: string }) => n.kind === 'zone_red'), JSON.stringify(inbox.notifications.map((n: { kind: string }) => n.kind)));
  // Queue actions: hold with a reason, no second hold, resume; a marshal cannot act.
  assert.equal((await req('/v1/festival/queue-actions', p.marshal.a, { festival: plan.id, requestKey: f.w.next('qa'), zone: 'GATE1', action: 'hold-entry', reason: 'Crowd pressure at the gate' })).status, 403);
  await ok(req('/v1/festival/queue-actions', p.control.a, { festival: plan.id, requestKey: f.w.next('qa'), zone: 'GATE1', action: 'hold-entry', reason: 'Crowd pressure at the gate' }));
  assert.equal(refusalOf(await req('/v1/festival/queue-actions', p.control.a, { festival: plan.id, requestKey: f.w.next('qa'), zone: 'GATE1', action: 'hold-entry', reason: 'Crowd pressure again' })), 'already_held');
  assert.equal(refusalOf(await req('/v1/festival/queue-actions', p.control.a, { festival: plan.id, requestKey: f.w.next('qa'), zone: 'GATE1', action: 'resume' })), 'reason_required');
  const board = (await ok(req('/v1/festival/detail?id=' + plan.id, p.control.a), 200)).board.find((z: { zone: { code: string } }) => z.zone.code === 'GATE1');
  assert.ok(board.held, 'held on the board');
  await ok(req('/v1/festival/queue-actions', p.control.a, { festival: plan.id, requestKey: f.w.next('qa'), zone: 'GATE1', action: 'resume', reason: 'Crowd eased, entry resumed' }));
  // Above the planned gate rate (1000 an hour plus 20%): flagged.
  f.minutes(5);
  const over = (await ok(f.count(plan, 'GATE1', 1300, p.marshal.a))).count;
  assert.equal(over.overPlan, true);
  // A marshal's own view carries no counts or actions of the control room.
  const mine = await ok(req('/v1/festival/detail?id=' + plan.id, p.marshal.a), 200);
  assert.equal(mine.mode, 'assigned'); assert.deepEqual(mine.counts, []); assert.deepEqual(mine.actions, []);
  assert.equal(mine.shifts.length, 1);
  void h;
});

test('incidents: reported by a marshal, the control room is told, unacknowledged incidents escalate, then are resolved', async () => {
  const f = await festivalWorld();
  const { ok, req, p, h } = f;
  const plan = (await f.both()).a;
  const body = { festival: plan.id, requestKey: f.w.next('inc'), category: 'medical', severity: 'critical', zone: 'GATE1', description: 'A devotee has fainted near the east gate (synthetic)' };
  // Any staff with the incident permission; a volunteer holds queue.task.read only and cannot report.
  assert.equal((await req('/v1/festival/incidents', p.volunteer.a, body)).status, 403);
  const inc = (await ok(req('/v1/festival/incidents', p.marshal.a, body))).incident;
  assert.equal(inc.status, 'open'); assert.equal(Date.parse(inc.ackDueAt) - Date.parse(inc.reportedAt), 5 * 60_000);
  assert.equal((await req('/v1/festival/incidents', p.marshal.a, body)).status, 200, 'replay');
  const control = await ok(req('/v1/festival/notifications', p.control.a), 200);
  assert.ok(control.notifications.some((n: { kind: string; subjectNumber?: string }) => n.kind === 'incident_reported' && n.subjectNumber === inc.number));
  // A marshal cannot acknowledge; nothing happens before the due time; level 1 after it; level 2 after the further interval.
  assert.equal((await req('/v1/festival/incidents/acknowledge', p.marshal.a, { incident: inc.id })).status, 403);
  await h.hospitality.sweep();
  assert.equal(await level(f, inc.id), 0);
  f.minutes(6); await h.hospitality.sweep();
  assert.equal(await level(f, inc.id), 1);
  f.minutes(31); await h.hospitality.sweep();
  assert.equal(await level(f, inc.id), 2);
  await h.hospitality.sweep();
  const officerInbox = await ok(req('/v1/festival/notifications', p.officer.a), 200);
  assert.ok(officerInbox.notifications.some((n: { kind: string }) => n.kind === 'incident_escalated'), 'the executive officer is told at level 2');
  // Acknowledged late, then resolved with an outcome; resolving needs a note.
  const acked = (await ok(req('/v1/festival/incidents/acknowledge', p.control.a, { incident: inc.id, version: undefined }), 200)).incident;
  assert.equal(acked.ack.late, true); assert.equal(acked.status, 'acknowledged');
  assert.equal(refusalOf(await req('/v1/festival/incidents/resolve', p.control.a, { incident: inc.id })), 'reason_required');
  const done = (await ok(req('/v1/festival/incidents/resolve', p.control.a, { incident: inc.id, note: 'Devotee attended by the first-aid post' }), 200)).incident;
  assert.equal(done.status, 'resolved');
  // A second incident acknowledged in time and escalated by hand.
  const second = (await ok(req('/v1/festival/incidents', p.control.a, { ...body, requestKey: f.w.next('inc'), severity: 'normal', category: 'lost-property', description: 'A bag was handed in at the east gate (synthetic)' }))).incident;
  const manual = (await ok(req('/v1/festival/incidents/escalate', p.control.a, { incident: second.id, note: 'Needs the executive officer' }), 200)).incident;
  assert.equal(manual.escalation.manual, true);
  const text = JSON.stringify(await f.events());
  assert.ok(text.includes('festival.incident.escalate') && text.includes('festival.incident.acknowledge') && text.includes('festival.incident.resolve'));
});
const level = async (f: Awaited<ReturnType<typeof festivalWorld>>, id: string) => {
  const d = await f.ok(f.req('/v1/festival/detail?id=' + (await incidentFestival(f, id)), f.p.control.a), 200);
  return (d.incidents.find((i: { id: string }) => i.id === id).escalation?.level ?? 0) as number;
};
const incidentFestival = async (f: Awaited<ReturnType<typeof festivalWorld>>, id: string) => (await f.h.hospitalityStore.get('festivalIncidents', id))!.festivalId;

test('go-live readiness: meals within approved slots and cleaning rounds per linked area; then sanitation requests link to a round', async () => {
  const f = await festivalWorld({ activate: { sanitation: ['a'] } });
  const { ok, req, p, h, w } = f;
  const ck = (await ok(req('/v1/sanitation/checklists', p.officer.a, { requestKey: w.next('chk'), code: 'TOILET', title: 'Synthetic toilet checklist', items: 'Floors clean; photo\nSoap available; critical', reason: 'Synthetic first version' }))).checklist;
  assert.equal(ck.status, 'approved');   // the Executive Officer's own draft is approved at once (Shashi, 2026-12-20)
  const area = (await ok(req('/v1/sanitation/areas', p.officer.a, { requestKey: w.next('area'), code: 'TOILET-N', name: 'North toilet block', category: 'toilets', location: 'North gate', checklistCode: 'TOILET' }))).area;
  const kitchen = await w.kitchenSetup('a', 10);
  // A plan with a zone linked to the area (a code that is not registered is refused) and a meal plan above the approved slots.
  let plan = await f.create({ code: 'FES-RDY' });
  plan = await f.fill(plan, p.officer.a, ['zones']);
  assert.equal(refusalOf(await f.amend('zones', { code: 'GATE1', name: 'East gate', kind: 'gate', capacity: 600, areaCode: 'NOPE' }, plan)), 'sanitation_area_not_found');
  for (const z of f.items.zones) plan = (await ok(f.amend('zones', { ...z, ...(z.code === 'HALL1' ? { areaCode: 'TOILET-N' } : {}) }, plan), 200)).festival;
  plan = await f.gates(plan); plan = await f.procession(plan);
  plan = (await ok(f.amend('meals', { offering: kitchen.free.id, day: plan.startDay, planned: 500 }, plan), 200)).festival;
  await ok(req('/v1/festival/plans/submit', p.officer.a, { festival: plan.id, version: plan.version }), 200);
  await ok(req('/v1/festival/plans/decide', p.approver.a, { festival: plan.id, decision: 'approve', note: 'Synthetic approval' }), 200);
  await f.jump(3 * DAY);
  assert.equal(refusalOf(await req('/v1/festival/plans/live', p.control.a, { festival: plan.id })), 'meal_over_capacity');
  await ok(req('/v1/prasada/slots', p.officer.a, { offering: kitchen.free.id, date: plan.startDay, start: '06:00', end: '22:00', capacity: 600 }));
  assert.equal(refusalOf(await req('/v1/festival/plans/live', p.control.a, { festival: plan.id })), 'sanitation_rounds');
  const cleaning = await f.h.signIn(demoSanitationSupervisor, 'sanitation-supervisor@temple-a');   // Phase 10: cleaning rounds are scheduled by the sanitation supervisor, not the control room
  const checklist = await ok(req('/v1/sanitation/choices', cleaning), 200);
  void checklist;
  for (const d of [plan.startDay, plan.endDay]) for (const t of ['08:00', '14:00']) {
    await ok(req('/v1/sanitation/rounds', cleaning, { requestKey: w.next('sch'), area: area.id, repeat: 'once', date: d, times: t, dueMinutes: '60' }));
  }
  await ok(req('/v1/festival/plans/live', p.control.a, { festival: plan.id }), 200);
  // Sanitation request for the area: needs a time in the festival; the control room links it to a scheduled round; the cleaner workflow stays in sanitation.
  await f.at(plan.startDay, '07:00');
  const request = (await ok(req('/v1/festival/sanitation', p.control.a, { festival: plan.id, requestKey: w.next('san'), area: area.id, day: plan.startDay, time: '13:00', reason: 'Extra cleaning after the procession' }))).request;
  assert.equal(request.status, 'open');
  assert.equal((await req('/v1/festival/sanitation', p.marshal.a, { festival: plan.id, requestKey: w.next('san'), area: area.id, day: plan.startDay, time: '13:00', reason: 'Marshals may not request cleaning' })).status, 403);
  const choices = await ok(req('/v1/festival/choices', p.control.a), 200);
  const round = choices.rounds.find((r: { areaId: string; day: string; start: string }) => r.areaId === area.id && r.day === plan.startDay && r.start === '08:00');
  assert.ok(round, 'a scheduled round to link');
  const linked = (await ok(req('/v1/festival/sanitation/link', p.control.a, { request: request.id, round: round.id }), 200)).request;
  assert.equal(linked.status, 'linked'); assert.equal(linked.roundNumber, round.number);
  // A round that starts after the time the request needs cleaning by is refused.
  const late = choices.rounds.find((r: { areaId: string; day: string; start: string }) => r.areaId === area.id && r.day === plan.startDay && r.start === '14:00');
  const early = (await ok(req('/v1/festival/sanitation', p.control.a, { festival: plan.id, requestKey: w.next('san'), area: area.id, day: plan.startDay, time: '12:00', reason: 'Cleaning wanted before noon' }))).request;
  assert.equal(refusalOf(await req('/v1/festival/sanitation/link', p.control.a, { request: early.id, round: late.id })), 'round_too_late');
  await ok(req('/v1/festival/sanitation/cancel', p.control.a, { request: early.id, reason: 'Duplicate request' }), 200);
  // An unlinked request escalates once its response time has passed.
  const second = (await ok(req('/v1/festival/sanitation', p.control.a, { festival: plan.id, requestKey: w.next('san'), area: area.id, day: plan.startDay, time: '18:00', reason: 'Second cleaning request' }))).request;
  f.minutes(61); await h.hospitality.sweep();
  const view = await ok(req('/v1/festival/detail?id=' + plan.id, p.control.a), 200);
  assert.equal(view.requests.find((r: { id: string }) => r.id === second.id).state, 'overdue');
  const cancelled = (await ok(req('/v1/festival/sanitation/cancel', p.control.a, { request: second.id, reason: 'No longer needed' }), 200)).request;
  assert.equal(cancelled.status, 'cancelled');
});

test('notices: drafted by one person, published by another; a revision supersedes; the public page shows published notices only', async () => {
  const f = await festivalWorld();
  const { ok, req, p, w, h } = f;
  const plan = (await f.both()).a;
  const draft = (fields: Record<string, unknown> = {}, who = p.control.a) => req('/v1/festival/notices', who, { festival: plan.id, requestKey: w.next('ntc'), topic: 'PARKING', title_kn: 'ಪಾರ್ಕಿಂಗ್ ಸ್ಥಳ', body_kn: 'ಪೂರ್ವ ದ್ವಾರದ ಬಳಿ ವಾಹನ ನಿಲುಗಡೆ ಲಭ್ಯವಿದೆ.', title_en: 'Parking', body_en: 'Parking is available near the east gate.', ...fields });
  assert.equal(refusalOf(await draft({ title_kn: undefined, body_kn: undefined })), 'language_missing');
  const one = (await ok(draft())).notice;
  assert.equal(one.status, 'draft'); assert.equal(one.revision, 1);
  const code = h.registryStore.temples.get('syn-temple-a')!.registryCode;
  assert.equal((await h.request('/v1/public/temples/' + code + '/festival')).json().festivals[0].notices.length, 0, 'drafts are not public');
  assert.equal((await req('/v1/festival/notices/publish', p.control.a, { notice: one.id })).status, 403, 'the drafter does not publish');
  const published = (await ok(req('/v1/festival/notices/publish', p.officer.a, { notice: one.id }), 200)).notice;
  assert.equal(published.status, 'published'); assert.equal(published.current, true);
  const two = (await ok(draft({ title_en: 'Parking moved', body_en: 'Parking has moved to the south field because of the procession.', reason: 'Procession route changed' }))).notice;
  assert.equal(two.revision, 2);
  await ok(req('/v1/festival/notices/publish', p.officer.a, { notice: two.id }), 200);
  const pub = (await ok(h.request('/v1/public/temples/' + code + '/festival'), 200)).festivals[0];
  assert.equal(pub.notices.length, 1); assert.equal(pub.notices[0].revision, 2); assert.equal(pub.notices[0].texts.en.title, 'Parking moved');
  assert.equal(pub.shuttles[0].accessible, true); assert.equal(pub.routes[0].stepFree, true);
  assert.ok(!JSON.stringify(pub).includes('9000010001'), 'no contact numbers on the public page');
  const view = await ok(req('/v1/festival/detail?id=' + plan.id, p.officer.a), 200);
  assert.deepEqual(view.notices.map((n: { revision: number; status: string }) => n.revision + ':' + n.status).sort(), ['1:superseded', '2:published']);
  // Staff on shift are told of the revision; the marshal's view lists only the current notice.
  const mine = await ok(req('/v1/festival/detail?id=' + plan.id, p.marshal.a), 200);
  assert.deepEqual(mine.notices.map((n: { revision: number }) => n.revision), [2]);
  // A temple that is not this festival's cannot publish or draft against it.
  assert.equal((await draft({}, p.control.b)).status, 403);
});

test('counters, processions and shuttle departures are run live by the control room; the named marshal runs the procession', async () => {
  const f = await festivalWorld();
  const { ok, req, p } = f;
  const plan = (await f.both()).a;
  await f.at(plan.startDay, '06:00');
  const v = (id: string) => f.detail(id).then(d => d.festival as { version: number; counters: { sessions: { closedAt?: string }[] }[]; processions: { id: string; status: string }[] });
  assert.equal((await req('/v1/festival/counters', p.marshal.a, { festival: plan.id, counter: 'CTR1', direction: 'open' })).status, 403);
  await ok(req('/v1/festival/counters', p.control.a, { festival: plan.id, counter: 'CTR1', direction: 'open', version: (await v(plan.id)).version }), 200);
  assert.equal(refusalOf(await req('/v1/festival/counters', p.control.a, { festival: plan.id, counter: 'CTR1', direction: 'open' })), 'counter_already_open');
  await ok(req('/v1/festival/counters', p.control.a, { festival: plan.id, counter: 'CTR1', direction: 'close' }), 200);
  const proc = (await v(plan.id)).processions[0];
  // The procession belongs to the marshal named in the plan; another marshal cannot start it.
  await f.at(plan.startDay, '16:00');
  assert.equal((await req('/v1/festival/processions', p.marshal2.a, { festival: plan.id, procession: proc.id, action: 'start' })).status, 403);
  await ok(req('/v1/festival/processions', p.marshal.a, { festival: plan.id, procession: proc.id, action: 'start' }), 200);
  await ok(req('/v1/festival/processions', p.marshal.a, { festival: plan.id, procession: proc.id, action: 'complete', note: 'Completed on time' }), 200);
  assert.equal((await v(plan.id)).processions[0].status, 'completed');
  // Shuttle departures: a scheduled time only; run, delayed (with minutes) or cancelled.
  assert.equal(refusalOf(await req('/v1/festival/departures', p.control.a, { festival: plan.id, shuttle: 'SH1', day: plan.startDay, time: '07:30', status: 'run' })), 'departure_not_scheduled');
  await ok(req('/v1/festival/departures', p.control.a, { festival: plan.id, shuttle: 'SH1', day: plan.startDay, time: '09:00', status: 'delayed', delayMinutes: 20, note: 'Traffic at the parking' }), 200);
  const d = await f.detail(plan.id);
  assert.equal(d.departures[0].status, 'delayed'); assert.equal(d.departures[0].delayMinutes, 20);
});
