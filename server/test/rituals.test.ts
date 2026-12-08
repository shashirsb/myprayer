// Calendar and ritual fulfilment (module 11): pick an approved temple seva → schedule dated occurrences (once, daily, weekly) in
// Asia/Kolkata → temple blackout days skipped or refused → assign an eligible priest without overlapping assignments → fulfilment by the
// priest (or the ritual lead on their behalf) or cancellation with a reason, with the audit trail; temple isolation, read-only Ministry scope,
// retries and races, and the existing seva catalogue unchanged.
// Clock: Sunday 2027-01-10 10:00 IST (test/hospitality-world.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoAssetCustodian, demoLogin, demoPerson, demoPriest, demoSecondPriest, demoVisitingPriest } from '../dev/demo.ts';
import { fixtureSevas } from '../dev/rituals-demo.ts';
import { seriesDays, weekdayOf } from '../src/rituals.ts';
import { hospitalityWorld } from './hospitality-world.ts';

async function ritualWorld() {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [] } });
  const h = w.h;
  w.minute();
  const lead = { a: await h.signIn(demoLogin, 'ritual-lead@temple-a'), b: await h.signIn(demoLogin, 'ritual-lead@temple-b') };
  const selfPriest = await h.signIn(demoLogin, 'ritual-worker@temple-a');           // demo-operator as a ritual worker (also the ritual lead)
  const officer = w.officer;                                                          // demo-operator as executive officer of A and B
  const priest = { a: await h.signIn(demoPriest, 'ritual-worker@temple-a'), b: await h.signIn(demoPriest, 'ritual-worker@temple-b') };
  const second = await h.signIn(demoSecondPriest, 'ritual-worker@temple-a');
  const visiting = await h.signIn(demoVisitingPriest, 'ritual-worker@temple-a');
  w.minute();
  const ministry1 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1');
  const ministry2 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-2');
  const state = await h.signIn(demoLogin, 'state-oversight-reader@state');
  const temples = ['a', 'b'].map(t => h.registryStore.temples.get(w.temple(t as 'a' | 'b'))!).map(t => ({ id: t.id, stateScope: t.stateScope, jurisdiction: t.jurisdiction }));
  const fx = fixtureSevas(h.ticketingStore.items, temples, h.clock().toISOString());
  const S = { rudra: fx[w.temple('a')]['Rudrabhisheka (synthetic)'], archane: fx[w.temple('a')]['Sahasranama archane (synthetic)'],
    draft: fx[w.temple('a')]['Kalyanotsava (synthetic, awaiting review)'], darshan: fx[w.temple('a')]['Special darshan (synthetic)'], kumkum: fx[w.temple('b')]['Kumkumarchane (synthetic)'] };
  const schedule = (fields: Record<string, unknown> = {}, who = lead.a) => h.request('/v1/rituals/occurrences', who, { requestKey: w.next('rit'), seva: S.rudra.id, date: '2027-01-11',
    start: '07:00', durationMinutes: '60', ...fields });
  const assign = (occurrence: string, priestId: string, fields: Record<string, unknown> = {}, who = lead.a) => h.request('/v1/rituals/assign', who, { occurrence, priest: priestId, requestKey: w.next('asg'), ...fields });
  const fulfil = (occurrence: string, fields: Record<string, unknown> = {}, who = priest.a) => h.request('/v1/rituals/fulfil', who, { occurrence, requestKey: w.next('ful'), ...fields });
  const cancel = (occurrence: string, fields: Record<string, unknown> = {}, who = lead.a) => h.request('/v1/rituals/cancel', who, { occurrence, requestKey: w.next('cnl'), category: 'scheduled-in-error', reason: 'Scheduled twice by mistake', ...fields });
  const blackout = (day: string, fields: Record<string, unknown> = {}, who = officer.a) => h.request('/v1/rituals/blackouts', who, { requestKey: w.next('blk'), day, category: 'grahana', reason: 'Grahana closure (synthetic)', ...fields });
  const lift = (day: string, fields: Record<string, unknown> = {}, who = officer.a) => h.request('/v1/rituals/blackouts/lift', who, { requestKey: w.next('lft'), day, reason: 'Closure withdrawn (synthetic)', ...fields });
  const events = async () => (await h.events()).filter(e => e.action.startsWith('ritual.'));
  const once = async (fields: Record<string, unknown> = {}, who = lead.a) => (await w.ok(schedule(fields, who))).occurrences[0];
  return { w, h, lead, selfPriest, officer, priest, second, visiting, ministry1, ministry2, state, S, schedule, assign, fulfil, cancel, blackout, lift, events, once };
}

test('recurrence helper: Asia/Kolkata weekdays and bounded series', () => {
  assert.equal(weekdayOf('2027-01-10'), 0, 'Sunday'); assert.equal(weekdayOf('2027-01-11'), 1, 'Monday');
  assert.deepEqual(seriesDays('weekly', '2027-01-11', '2027-01-25', [1, 4]), ['2027-01-11', '2027-01-14', '2027-01-18', '2027-01-21', '2027-01-25']);
  assert.deepEqual(seriesDays('daily', '2027-01-30', '2027-02-02', []), ['2027-01-30', '2027-01-31', '2027-02-01', '2027-02-02']);
  assert.equal(seriesDays('daily', '2027-01-01', '2027-03-31', []).length, 32, 'stops one past the cap so the cap can be refused');
});

test('ritual journey: approved seva, dated occurrences and recurrences in IST, blackout days, priest assignment, fulfilment, cancellation and the audit trail', async () => {
  const x = await ritualWorld();
  const { w, h, S } = x;
  // 1. The calendar lists the temple's sevas: approved ones can be scheduled; a draft cannot; darshan is not listed.
  const cal = await w.ok(h.request('/v1/rituals', x.lead.a), 200);
  assert.deepEqual(cal.sevas.map((s: { name: string; eligible: boolean }) => s.name + ':' + s.eligible).sort(),
    ['Kalyanotsava (synthetic, awaiting review):false', 'Rudrabhisheka (synthetic):true', 'Sahasranama archane (synthetic):true']);
  assert.ok(cal.priests.some((p: { personId: string }) => p.personId === demoPriest) && !cal.priests.some((p: { personId: string }) => p.personId === demoAssetCustodian));
  // 2. One dated occurrence: Monday 07:00–08:00 IST is 01:30–02:30 UTC; permanent temple-scoped numbers; the same request replays.
  const body = { requestKey: 'rit-fixed-key-0001', seva: S.rudra.id, date: '2027-01-11', start: '07:00', durationMinutes: '60', location: 'Garbhagriha' };
  const created = await h.request('/v1/rituals/occurrences', x.lead.a, body);
  assert.equal(created.status, 201, created.text);
  const first = created.json().occurrences[0];
  assert.match(first.number, new RegExp('^' + w.code('a').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/RIT/000001$'));
  assert.match(created.json().series.number, /\/RSR\/000001$/);
  assert.equal(first.startsAt, '2027-01-11T01:30:00.000Z'); assert.equal(first.endsAt, '2027-01-11T02:30:00.000Z'); assert.equal(first.end, '08:00');
  assert.equal(first.status, 'scheduled'); assert.equal(first.priestId, undefined);
  assert.match(created.json().drawerUrl, /\/temple\/rituals\/occurrences\//);
  const again = await h.request('/v1/rituals/occurrences', x.lead.a, body);
  assert.equal(again.status, 200); assert.equal(again.json().replayed, true); assert.equal(again.json().occurrences[0].id, first.id);
  assert.equal((await h.request('/v1/rituals/occurrences', x.lead.a, { ...body, start: '07:15' })).json().error, 'request_key_reused');
  const dup = await x.schedule();
  assert.equal(dup.status, 409); assert.equal(dup.json().error, 'occurrence_exists');
  // 3. Validation (CR-2, CR-3) and seva eligibility (CR-1).
  for (const [fields, error] of [[{ date: '2027-01-10', start: '09:00' }, 'start_in_past'], [{ date: '2027-01-09' }, 'start_in_past'], [{ start: '07:03' }, 'invalid_start_time'],
    [{ start: '23:30' }, 'ends_after_midnight'], [{ durationMinutes: '5' }, 'invalid_duration'], [{ date: '2027-04-12' }, 'beyond_horizon'],
    [{ repeat: 'daily', date: '2027-01-12', until: '2027-02-20' }, 'too_many_occurrences'], [{ repeat: 'weekly', date: '2027-01-12', until: '2027-01-20' }, 'weekdays_required'],
    [{ repeat: 'daily', date: '2027-01-12', until: '2027-01-11' }, 'invalid_until'], [{ repeat: 'weekly', date: '2027-01-12', until: '2027-01-13', weekdays: ['5'] }, 'no_matching_days'],
    [{ repeat: 'monthly' }, 'invalid_repeat'], [{ seva: S.draft.id }, 'seva_not_approved'], [{ seva: S.darshan.id }, 'not_a_seva']] as const) {
    assert.equal((await x.schedule(fields)).json().error, error, JSON.stringify(fields));
  }
  assert.equal((await x.schedule({}, x.priest.a)).status, 403, 'a ritual worker does not schedule');
  assert.equal((await x.schedule({}, x.officer.a)).status, 403, 'the executive officer does not schedule');
  // 4. Blackout (CR-4): the executive officer declares Thursday 14 January; the ritual lead cannot; the same request replays.
  const blk = { requestKey: 'blk-fixed-key-0001', day: '2027-01-14', category: 'grahana', reason: 'Grahana closure (synthetic)' };
  assert.equal((await h.request('/v1/rituals/blackouts', x.officer.a, blk)).status, 201);
  assert.equal((await h.request('/v1/rituals/blackouts', x.officer.a, blk)).status, 200);
  assert.equal((await x.blackout('2027-01-14')).json().error, 'already_blacked_out');
  assert.equal((await x.blackout('2027-01-15', {}, x.lead.a)).status, 403);
  assert.equal((await x.blackout('2027-01-09')).json().error, 'blackout_in_past');
  assert.equal((await x.schedule({ date: '2027-01-14', start: '06:00' })).json().error, 'blackout_day');
  // 5. Daily recurrence 12–16 January at 18:00 skips the blackout day and lists it; weekly Monday and Thursday at 09:00 likewise.
  const daily = await w.ok(x.schedule({ seva: S.archane.id, repeat: 'daily', date: '2027-01-12', until: '2027-01-16', start: '18:00', durationMinutes: '30' }));
  assert.deepEqual(daily.occurrences.map((o: { day: string }) => o.day), ['2027-01-12', '2027-01-13', '2027-01-15', '2027-01-16']);
  assert.deepEqual(daily.series.skipped, [{ day: '2027-01-14', reason: 'blackout:grahana' }]);
  assert.match(daily.drawerUrl, /\/temple\/rituals\/series\//);
  const weekly = await w.ok(x.schedule({ repeat: 'weekly', date: '2027-01-11', until: '2027-01-25', weekdays: ['1', '4'], start: '09:00' }));
  assert.deepEqual(weekly.occurrences.map((o: { day: string }) => o.day), ['2027-01-11', '2027-01-18', '2027-01-21', '2027-01-25']);
  // A weekly series that clashes on one day with an existing occurrence of the same seva and start is refused as a whole.
  const clash = await x.schedule({ repeat: 'weekly', date: '2027-01-11', until: '2027-01-25', weekdays: ['1'], start: '07:00' });
  assert.equal(clash.json().error, 'occurrence_exists');
  assert.equal((await h.hospitalityStore.find('ritualOccurrences', { institution: w.temple('a'), start: '07:00' })).length, 1, 'nothing of the refused series was written');
  // A blackout on a day with scheduled rituals is refused; lifting the 14th lets that day be scheduled.
  const busy = await x.blackout('2027-01-12');
  assert.equal(busy.status, 409); assert.equal(busy.json().error, 'rituals_scheduled_on_day');
  await w.ok(x.lift('2027-01-14'), 200);
  assert.equal((await x.lift('2027-01-14')).json().error, 'no_blackout');
  await w.ok(x.schedule({ date: '2027-01-14', start: '06:00' }));
  // 6. Assignment (CR-5): an eligible priest; replay; ineligible people refused; reassignment needs a reason.
  const asgBody = { occurrence: first.id, priest: demoPriest, requestKey: 'asg-fixed-key-0001' };
  const assigned = await w.ok(h.request('/v1/rituals/assign', x.lead.a, asgBody), 200);
  assert.equal(assigned.occurrence.priestId, demoPriest); assert.equal(assigned.occurrence.assignment.priestRole, 'ritual-worker');
  assert.equal((await h.request('/v1/rituals/assign', x.lead.a, asgBody)).json().replayed, true);
  assert.equal((await x.assign(first.id, demoPriest)).json().error, 'priest_already_assigned');
  assert.equal((await x.assign(first.id, demoAssetCustodian)).json().error, 'priest_not_eligible', 'no ritual assignment');
  assert.equal((await x.assign(first.id, 'nobody-at-all')).json().error, 'priest_not_eligible');
  assert.equal((await x.assign(first.id, demoSecondPriest)).json().error, 'reassign_reason_required');
  assert.equal((await x.assign(first.id, demoSecondPriest, {}, x.priest.a)).status, 403, 'a ritual worker does not assign');
  // 7. Fulfilment (CR-7): a ritual today at 10:30–11:00; not before it starts; the assigned priest records it; once only.
  const today = await x.once({ seva: S.archane.id, date: '2027-01-10', start: '10:30', durationMinutes: '30' });
  await w.ok(x.assign(today.id, demoPriest), 200);
  assert.equal((await x.fulfil(today.id)).json().error, 'not_started');
  h.advance(35 * 60_000);
  assert.equal((await x.fulfil(today.id, {}, x.second)).json().error, 'not_assigned_priest', 'another ritual worker is not the assignee');
  const fulBody = { occurrence: today.id, requestKey: 'ful-fixed-key-0001', note: 'Performed with archane as usual' };
  const done = await w.ok(h.request('/v1/rituals/fulfil', x.priest.a, fulBody), 200);
  assert.equal(done.occurrence.status, 'fulfilled'); assert.equal(done.occurrence.fulfilment.by, demoPriest); assert.equal(done.occurrence.fulfilment.onBehalf, false);
  assert.equal((await h.request('/v1/rituals/fulfil', x.priest.a, fulBody)).json().replayed, true);
  assert.equal((await x.fulfil(today.id)).json().error, 'occurrence_not_scheduled');
  assert.equal((await x.cancel(today.id)).json().error, 'occurrence_not_scheduled', 'a performed ritual cannot be cancelled');
  // The ritual lead may record on behalf of the priest, with a note.
  const lead1 = await x.once({ seva: S.rudra.id, date: '2027-01-10', start: '11:00', durationMinutes: '15' });
  await w.ok(x.assign(lead1.id, demoSecondPriest), 200);
  h.advance(25 * 60_000);
  assert.equal((await x.fulfil(lead1.id, {}, x.lead.a)).json().error, 'note_required_on_behalf');
  const behalf = await w.ok(x.fulfil(lead1.id, { note: 'Priest recorded on the register; entered by the lead' }, x.lead.a), 200);
  assert.equal(behalf.occurrence.fulfilment.onBehalf, true); assert.equal(behalf.occurrence.fulfilment.by, demoPerson);
  // 8. Cancellation (CR-8): by the ritual lead with a category and reason; frees the seva time (it can be scheduled again).
  const cancelBody = { occurrence: weekly.occurrences[1].id, requestKey: 'cnl-fixed-key-0001', category: 'temple-closure', reason: 'Temple closed for local festival (synthetic)' };
  assert.equal((await x.cancel(weekly.occurrences[1].id, {}, x.priest.a)).status, 403, 'a ritual worker does not cancel');
  assert.equal((await x.cancel(weekly.occurrences[1].id, { category: 'whim' })).json().error, 'invalid_category');
  const cancelled = await w.ok(h.request('/v1/rituals/cancel', x.lead.a, cancelBody), 200);
  assert.equal(cancelled.occurrence.status, 'cancelled'); assert.equal(cancelled.occurrence.live, undefined);
  assert.equal((await h.request('/v1/rituals/cancel', x.lead.a, cancelBody)).json().replayed, true);
  await w.ok(x.schedule({ date: '2027-01-18', start: '09:00' }));
  // 9. Overdue: an assigned ritual past its end without an outcome is listed; after the 7-day window it can no longer be recorded.
  const late = await x.once({ seva: S.archane.id, date: '2027-01-10', start: '11:30', durationMinutes: '15' });
  await w.ok(x.assign(late.id, demoPriest), 200);
  h.advance(45 * 60_000);
  const view = await w.ok(h.request('/v1/rituals', x.lead.a), 200);
  assert.ok(view.overdue.some((o: { id: string; overdue: boolean }) => o.id === late.id && o.overdue));
  // 10. The ritual worker sees only the rituals assigned to them.
  const mine = await w.ok(h.request('/v1/rituals?from=2027-01-10&days=14', x.priest.a), 200);
  assert.equal(mine.full, false); assert.ok(mine.occurrences.length >= 2);
  assert.ok(mine.occurrences.every((o: { priestId: string }) => o.priestId === demoPriest));
  assert.equal(mine.sevas.length, 0);
  assert.equal((await h.request('/v1/rituals/occurrence?id=' + daily.occurrences[0].id, x.priest.a)).status, 403, 'not assigned to them');
  assert.equal((await h.request('/v1/rituals/occurrence?id=' + first.id, x.priest.a)).status, 200);
  // 11. Lineage: allowed and refused actions on the evidence chain, linked by record, shown in the drawer and forwarded to the mart.
  const ev = await x.events();
  const on = (action: string, record: string, outcome = 'allowed') => ev.filter(e => e.action === action && e.record === record && e.outcome === outcome);
  assert.equal(on('ritual.occurrence.schedule', first.id).length, 1);
  assert.equal(on('ritual.series.create', created.json().series.id).length, 1);
  assert.equal(on('ritual.priest.assign', first.id).length, 2, 'the assignment and its replay');
  assert.equal(on('ritual.priest.assign', first.id, 'denied').map(e => e.reason).sort().join(','), 'permission_denied,priest_already_assigned,priest_not_eligible,priest_not_eligible,reassign_reason_required');
  assert.equal(on('ritual.occurrence.fulfil', today.id, 'denied').map(e => e.reason).sort().join(','), 'not_assigned_priest,not_started,occurrence_not_scheduled');
  assert.equal(on('ritual.occurrence.fulfil', lead1.id)[0].detail?.onBehalf, true);
  assert.ok(ev.some(e => e.action === 'ritual.blackout.declare' && e.outcome === 'denied' && e.reason === 'rituals_scheduled_on_day'));
  assert.ok(ev.some(e => e.action === 'ritual.occurrence.schedule' && e.outcome === 'denied' && e.reason === 'occurrence_exists'));
  const drawer = await w.ok(h.request('/v1/rituals/occurrence?id=' + today.id, x.lead.a), 200);
  const actions = new Set(drawer.events.map((e: { action: string }) => e.action));
  for (const a of ['ritual.series.create', 'ritual.occurrence.schedule', 'ritual.priest.assign', 'ritual.occurrence.fulfil']) assert.ok(actions.has(a), a);
  assert.ok(drawer.events.some((e: { outcome: string; reason: string }) => e.outcome === 'denied' && e.reason === 'not_started'));
  const forwarded = await h.reporting.dev.forward();
  assert.equal(forwarded.pending, 0);
  const rows = await h.reporting.rows();
  for (const a of ['ritual.occurrence.schedule', 'ritual.priest.assign', 'ritual.occurrence.fulfil', 'ritual.occurrence.cancel', 'ritual.blackout.declare', 'ritual.blackout.lift']) assert.ok(rows.some(r => r.action === a), 'mart ' + a);
  // 12. Pages render with the right drawers.
  const page = await h.request('/temple/rituals', x.lead.a);
  assert.equal(page.status, 200); assert.match(page.text, /data-ritual-calendar/); assert.match(page.text, /data-rituals-pending/); assert.match(page.text, /data-ritual-overdue/);
  assert.match((await h.request('/temple/rituals/new', x.lead.a)).text, /data-form="ritual-schedule"/);
  assert.match((await h.request('/temple/rituals/blackouts', x.officer.a)).text, /data-form="blackout-declare"/);
  assert.match((await h.request('/temple/rituals/occurrences/' + first.id, x.lead.a)).text, /data-occurrence-detail="[^"]+:scheduled:demo-priest"/);
  assert.match((await h.request('/temple/rituals/series/' + daily.series.id, x.lead.a)).text, /data-series-detail="[^"]+:4:1"/);
  assert.equal((await h.request('/temple/rituals/blackouts', x.priest.a)).status, 404, 'a ritual worker has no blackout drawer');
});

test('priest overlap, eligibility window and reassignment', async () => {
  const x = await ritualWorld();
  const { w, S } = x;
  const morning = await x.once({ date: '2027-01-11', start: '07:00', durationMinutes: '60' });
  await w.ok(x.assign(morning.id, demoPriest), 200);
  // Overlapping 07:30–08:00 (different seva): refused for the same priest, with the conflicting ritual named; another priest is fine.
  const overlapping = await x.once({ seva: S.archane.id, date: '2027-01-11', start: '07:30', durationMinutes: '30' });
  const refused = await x.assign(overlapping.id, demoPriest);
  assert.equal(refused.status, 409); assert.equal(refused.json().error, 'priest_unavailable');
  await w.ok(x.assign(overlapping.id, demoSecondPriest), 200);
  // Back-to-back 08:00–08:30: no buffer (CR-6), allowed.
  const adjacent = await x.once({ seva: S.archane.id, date: '2027-01-11', start: '08:00', durationMinutes: '30' });
  await w.ok(x.assign(adjacent.id, demoPriest), 200);
  // Reassigning the overlapping ritual to the busy priest is refused; with a reason to a free priest it is accepted and recorded.
  assert.equal((await x.assign(overlapping.id, demoPriest, { reason: 'Swap priests' })).json().error, 'priest_unavailable');
  const swapped = await w.ok(x.assign(overlapping.id, demoPerson, { reason: 'Second priest unwell (synthetic)' }), 200);
  assert.equal(swapped.occurrence.priestId, demoPerson); assert.equal(swapped.occurrence.assignment.reason, 'Second priest unwell (synthetic)');
  assert.ok(swapped.occurrence.history.some((e: { action: string; detail?: { from?: string } }) => e.action === 'reassigned' && e.detail?.from === demoSecondPriest));
  // After cancelling the morning ritual its priest is free for the overlapping time again.
  await w.ok(x.cancel(morning.id), 200);
  const later = await x.once({ seva: S.rudra.id, date: '2027-01-11', start: '07:15', durationMinutes: '30' });
  await w.ok(x.assign(later.id, demoPriest), 200);
  // The same priest at another temple is not checked against this temple (CR-6), and the overlap check never reads the other temple.
  const atB = await x.once({ seva: S.kumkum.id, date: '2027-01-11', start: '07:00', durationMinutes: '60' }, x.lead.b);
  await w.ok(x.assign(atB.id, demoPriest, {}, x.lead.b), 200);
  // The visiting priest's assignment ends 13 January 10:00 IST: eligible for the 12th, not for the 18th.
  const soon = await x.once({ seva: S.archane.id, date: '2027-01-12', start: '18:00', durationMinutes: '30' });
  await w.ok(x.assign(soon.id, demoVisitingPriest), 200);
  const after = await x.once({ seva: S.archane.id, date: '2027-01-18', start: '18:00', durationMinutes: '30' });
  assert.equal((await x.assign(after.id, demoVisitingPriest)).json().error, 'priest_not_eligible');
  const lists = await w.ok(x.h.request('/v1/rituals/occurrence?id=' + after.id, x.lead.a), 200);
  assert.ok(!lists.priests.some((p: { personId: string }) => p.personId === demoVisitingPriest), 'not offered for a ritual after the assignment ends');
  // A ritual that has ended cannot get a new priest.
  const ended = await x.once({ seva: S.archane.id, date: '2027-01-10', start: '10:30', durationMinutes: '15' });
  x.h.advance(50 * 60_000);
  assert.equal((await x.assign(ended.id, demoPriest)).json().error, 'occurrence_ended');
});

test('temple isolation and read-only Ministry scope', async () => {
  const x = await ritualWorld();
  const { w, h, S } = x;
  const a = await x.once();
  await w.ok(x.assign(a.id, demoPriest), 200);
  const b = await x.once({ seva: S.kumkum.id }, x.lead.b);
  await w.ok(x.blackout('2027-01-20', {}, x.officer.b));
  // Temple B staff see only temple B and cannot act on temple A records (refused like missing ones), including A's sevas.
  const ownB = await w.ok(h.request('/v1/rituals?from=2027-01-10&days=14', x.lead.b), 200);
  assert.deepEqual(ownB.occurrences.map((o: { id: string }) => o.id), [b.id]);
  assert.ok(!JSON.stringify(ownB).includes(a.id) && !JSON.stringify(ownB).includes(S.rudra.id));
  assert.equal((await h.request('/v1/rituals/occurrence?id=' + a.id, x.lead.b)).status, 403);
  assert.equal((await h.request('/temple/rituals/occurrences/' + a.id, x.lead.b)).status, 403);
  assert.equal((await x.assign(a.id, demoPriest, { reason: 'Cross-temple attempt' }, x.lead.b)).status, 403);
  assert.equal((await x.cancel(a.id, {}, x.lead.b)).status, 403);
  assert.equal((await x.fulfil(a.id, {}, x.priest.b)).status, 403);
  const foreignSeva = await x.schedule({ seva: S.rudra.id }, x.lead.b);
  assert.equal(foreignSeva.status, 404); assert.equal(foreignSeva.json().error, 'seva_not_found');
  const series = (await h.hospitalityStore.get('ritualOccurrences', a.id))!.seriesId;
  assert.equal((await h.request('/v1/rituals/series?id=' + series, x.lead.b)).status, 403);
  // Temple B's blackout on the 20th does not affect temple A.
  await w.ok(x.schedule({ date: '2027-01-20', start: '06:00' }));
  const refused = (await x.events()).filter(e => e.outcome === 'denied' && e.institution === w.temple('b'));
  assert.ok(refused.length >= 6, 'cross-temple attempts are evidenced in the actor\'s own temple');
  assert.ok(refused.every(e => !JSON.stringify(e).includes(a.id)), 'without the other temple\'s record reference');
  // Staff without ritual permissions have no calendar.
  assert.equal((await h.request('/v1/rituals', w.gate)).status, 403);
  assert.equal((await h.request('/temple/rituals', w.gate)).status, 404);
  // Ministry: district 1 sees A and B; district 2 sees neither; the state reader sees both. Read only; no priest identities or reasons.
  const m1 = await w.ok(h.request('/v1/ministry/rituals', x.ministry1), 200);
  const rowA = m1.rows.find((r: { temple: { id: string } }) => r.temple.id === w.temple('a'));
  assert.equal(rowA.scheduledAhead, 2); assert.equal(rowA.unassignedAhead, 1);
  assert.equal(m1.rows.find((r: { temple: { id: string } }) => r.temple.id === w.temple('b')).blackoutDays, 1);
  const drill = await w.ok(h.request('/v1/ministry/rituals/temple?temple=' + w.temple('a'), x.ministry1), 200);
  assert.equal(drill.occurrences[0].number, a.number); assert.equal(drill.occurrences[0].assigned, true);
  assert.ok(!JSON.stringify(drill).includes(demoPriest) && !JSON.stringify(m1).includes(demoPriest), 'no priest identities for the Ministry');
  const drillB = await w.ok(h.request('/v1/ministry/rituals/temple?temple=' + w.temple('b'), x.ministry1), 200);
  assert.deepEqual(drillB.blackouts, [{ day: '2027-01-20', category: 'grahana' }]);
  assert.ok(!JSON.stringify(drillB).includes('Grahana closure (synthetic)'), 'no free-text reasons');
  const m2 = await w.ok(h.request('/v1/ministry/rituals', x.ministry2), 200);
  assert.ok(!m2.rows.some((r: { temple: { id: string } }) => r.temple.id === w.temple('a') || r.temple.id === w.temple('b')));
  assert.equal((await h.request('/v1/ministry/rituals/temple?temple=' + w.temple('a'), x.ministry2)).status, 403);
  const st = await w.ok(h.request('/v1/ministry/rituals', x.state), 200);
  assert.ok(st.rows.some((r: { temple: { id: string } }) => r.temple.id === w.temple('a')));
  assert.equal((await h.request('/v1/ministry/rituals', w.ministryFinance)).status, 403, 'finance oversight alone has no ritual view');
  // The Ministry cannot write anything in the calendar, and has no temple calendar.
  for (const [url, body] of [['/v1/rituals/occurrences', { requestKey: w.next('rit'), seva: S.rudra.id, date: '2027-01-12', start: '07:00' }],
    ['/v1/rituals/assign', { occurrence: a.id, priest: demoSecondPriest, requestKey: w.next('asg'), reason: 'Ministry attempt' }],
    ['/v1/rituals/cancel', { occurrence: a.id, requestKey: w.next('cnl'), category: 'other', reason: 'Ministry attempt' }],
    ['/v1/rituals/fulfil', { occurrence: a.id, requestKey: w.next('ful'), note: 'Ministry attempt' }],
    ['/v1/rituals/blackouts', { requestKey: w.next('blk'), day: '2027-01-21', category: 'other', reason: 'Ministry attempt' }]] as const) {
    assert.equal((await h.request(url, x.ministry1, body)).status, 403, url);
  }
  assert.equal((await h.request('/v1/rituals', x.ministry1)).status, 403);
  assert.equal((await h.request('/v1/ministry/rituals', x.lead.a)).status, 403, 'temple staff have no Ministry view');
  assert.ok((await x.events()).some(e => e.action === 'ritual.oversight.temple.read' && e.outcome === 'denied'));
  assert.match((await h.request('/ministry/rituals', x.ministry1)).text, /data-ministry-rituals-table/);
  assert.match((await h.request('/ministry/rituals/temples/' + w.temple('a'), x.ministry1)).text, /data-ministry-temple-rituals/);
  assert.doesNotMatch((await h.request('/ministry/rituals/temples/' + w.temple('a'), x.ministry1)).text, /data-form=/, 'no forms for the Ministry');
});

test('retries and concurrency: one series per key, one live occurrence per seva time, no double assignment of a priest, one outcome, blackout versus schedule', async () => {
  const x = await ritualWorld();
  const { w, h, S } = x;
  // The same scheduling request submitted twice at once: one series.
  const body = { requestKey: 'rit-race-key-0001', seva: S.rudra.id, date: '2027-01-12', start: '07:00', durationMinutes: '60' };
  const [r1, r2] = await Promise.all([h.request('/v1/rituals/occurrences', x.lead.a, body), h.request('/v1/rituals/occurrences', x.lead.a, body)]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 201]); assert.equal(r1.json().series.id, r2.json().series.id);
  // Different requests for the same seva and start: exactly one occurrence.
  const racing = await Promise.all([1, 2, 3].map(() => x.schedule({ date: '2027-01-13', start: '07:00' })));
  assert.deepEqual(racing.map(r => r.status).sort(), [201, 409, 409]);
  // Two rituals at the same time, the same priest assigned to both at once: one wins, the other is refused as overlapping.
  const o1 = await x.once({ date: '2027-01-15', start: '07:00' });
  const o2 = await x.once({ seva: S.archane.id, date: '2027-01-15', start: '07:00' });
  const both = await Promise.all([x.assign(o1.id, demoPriest), x.assign(o2.id, demoPriest)]);
  assert.deepEqual(both.map(r => r.status).sort(), [200, 409]);
  assert.equal(both.find(r => r.status === 409)!.json().error, 'priest_unavailable');
  // Two different priests assigned to the same ritual at once: one assignment; the other needs a reason to replace it.
  const o3 = await x.once({ date: '2027-01-16', start: '07:00' });
  const pair = await Promise.all([x.assign(o3.id, demoPriest), x.assign(o3.id, demoSecondPriest)]);
  assert.deepEqual(pair.map(r => r.status).sort(), [200, 409]);
  assert.equal(pair.find(r => r.status === 409)!.json().error, 'reassign_reason_required');
  // A blackout and a schedule for the same day at once: exactly one of them takes effect.
  const [bo, sc] = await Promise.all([x.blackout('2027-01-19'), x.schedule({ date: '2027-01-19', start: '07:00' })]);
  const day = await h.hospitalityStore.get('ritualDays', w.temple('a') + ':2027-01-19');
  const live = await h.hospitalityStore.find('ritualOccurrences', { institution: w.temple('a'), day: '2027-01-19', status: 'scheduled' });
  assert.ok((bo.status === 201 && sc.status === 409 && !!day?.blackout && live.length === 0) || (sc.status === 201 && bo.status === 409 && !day?.blackout && live.length === 1),
    `${bo.status} ${bo.json().error ?? ''} / ${sc.status} ${sc.json().error ?? ''}`);
  // Fulfilment and cancellation at once: one outcome.
  const o4 = await x.once({ seva: S.archane.id, date: '2027-01-10', start: '10:30', durationMinutes: '15' });
  await w.ok(x.assign(o4.id, demoPriest), 200);
  h.advance(31 * 60_000);
  const outcome = await Promise.all([x.fulfil(o4.id), x.cancel(o4.id)]);
  assert.deepEqual(outcome.map(r => r.status).sort(), [200, 409]);
  assert.equal(outcome.find(r => r.status === 409)!.json().error, 'occurrence_not_scheduled');
  // The same fulfilment submitted twice at once (same key): one outcome event plus a replay.
  const o5 = await x.once({ seva: S.rudra.id, date: '2027-01-10', start: '10:40', durationMinutes: '15' });
  await w.ok(x.assign(o5.id, demoSecondPriest), 200);
  h.advance(10 * 60_000);
  const fk = { occurrence: o5.id, requestKey: 'ful-race-key-0001' };
  const [f1, f2] = await Promise.all([h.request('/v1/rituals/fulfil', x.second, fk), h.request('/v1/rituals/fulfil', x.second, fk)]);
  assert.deepEqual([f1.status, f2.status], [200, 200]); assert.deepEqual([f1.json().replayed, f2.json().replayed].sort(), [false, true]);
  // The window: more than 7 days after the end, a ritual can no longer be recorded.
  const o6 = await x.once({ seva: S.archane.id, date: '2027-01-11', start: '07:00', durationMinutes: '15' });
  await w.ok(x.assign(o6.id, demoPriest), 200);
  h.advance(9 * 86_400_000); h.resetSessions(); w.minute();
  const priestAgain = await h.signIn(demoPriest, 'ritual-worker@temple-a');
  assert.equal((await x.fulfil(o6.id, {}, priestAgain)).json().error, 'fulfilment_window_closed');
  // The seva catalogue itself is untouched by the calendar (read only).
  assert.equal(h.ticketingStore.items.get(S.rudra.id)!.review!.status, 'approved');
});
