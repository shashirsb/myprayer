// Cleanliness and sanitation (module 12): the full lifecycle on the real demo handler with synthetic data only. Checklist versions with an
// independent approval; areas; one-off and recurring rounds with an assigned cleaner and due time; item-by-item record with photos; an
// independent inspection whose failures become corrective actions with owners and deadlines; a critical failure in an accommodation block
// holds its rooms (same-day sales refused) until closure; repairs go to a maintenance work order; independent reinspection closes the round
// or sends actions back; reopening needs a fresh independent inspection. Every allowed and refused step is on the evidence chain.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanitationWorld } from './sanitation-world.ts';

test('checklist versions: drafted by the sanitation administrator, self-approval refused, approved by another person; a new version supersedes; rounds keep their version', async () => {
  const x = await sanitationWorld();
  const { w, h } = x;
  const draft = (await w.ok(h.request('/v1/sanitation/checklists', x.selfDrafter.a, { requestKey: w.next('chk'), code: 'sanctum', title: 'Sanctum surrounds', items: 'Floor swept; photo\nDrains clear; critical', reason: 'First version' }))).checklist;
  assert.deepEqual([draft.code, draft.version, draft.status, draft.items.map((i: { ref: string; critical: boolean; photo: boolean }) => `${i.ref}:${i.critical}:${i.photo}`)], ['SANCTUM', 1, 'pending', ['i1:false:true', 'i2:true:false']]);
  // A second draft while one is pending is refused; invalid items are refused.
  assert.equal((await h.request('/v1/sanitation/checklists', x.selfDrafter.a, { requestKey: w.next('chk'), code: 'SANCTUM', title: 'Again', items: 'One item', reason: 'Second draft' })).json().error, 'checklist_draft_already_open');
  assert.equal((await h.request('/v1/sanitation/checklists', x.selfDrafter.a, { requestKey: w.next('chk'), code: 'DUP', title: 'Dup', items: 'Same\nsame', reason: 'Duplicates' })).json().error, 'duplicate_checklist_item');
  // Only someone with policy approval power decides, and never the drafter.
  const self = await h.request('/v1/sanitation/checklists/decide', x.selfDraftApprover, { checklist: draft.id, decision: 'approve', note: 'Approving my own draft' });
  assert.deepEqual([self.status, self.json().error], [403, 'self_review_refused']);
  assert.equal((await h.request('/v1/sanitation/checklists/decide', x.supervisor.a, { checklist: draft.id, decision: 'approve', note: 'Not my power' })).status, 403);
  // An area cannot take rounds until its checklist is approved.
  const a = await x.area('a', { checklistCode: 'SANCTUM', category: 'sanctum-surrounds' });
  assert.equal((await x.schedule(a.id)).json().error, 'checklist_not_approved');
  const approved = (await w.ok(h.request('/v1/sanitation/checklists/decide', x.approver.a, { checklist: draft.id, decision: 'approve', note: 'Matches the standard' }), 200)).checklist;
  assert.equal(approved.status, 'approved'); assert.match(approved.decision.authorityReference, /SYN-AUTH/);
  const r1 = await x.once(a.id);
  assert.deepEqual([r1.checklistCode, r1.checklistVersion, r1.checksum], ['SANCTUM', 1, draft.checksum]);
  // Version 2 approved: version 1 is superseded; the round already scheduled keeps version 1; new rounds take version 2.
  const v2 = (await w.ok(h.request('/v1/sanitation/checklists', x.drafter.a, { requestKey: w.next('chk'), code: 'SANCTUM', title: 'Sanctum surrounds v2', items: 'Floor swept; photo\nDrains clear; critical\nLamps wiped', reason: 'Add lamps' }))).checklist;
  await w.ok(h.request('/v1/sanitation/checklists/decide', x.approver.a, { checklist: v2.id, decision: 'approve', note: 'Adds lamps' }), 200);
  assert.equal((await h.hospitalityStore.get('sanitationChecklists', draft.id))!.status, 'superseded');
  assert.equal((await x.round(r1.id)).round.checklistVersion, 1);
  assert.equal((await x.once(a.id, { times: '11:00' })).checklistVersion, 2);
  const events = await x.events();
  assert.ok(events.some(e => e.action === 'sanitation.checklist.decide' && e.outcome === 'denied' && e.reason === 'self_review_refused'));
  assert.ok(events.some(e => e.action === 'sanitation.checklist.approve' && e.outcome === 'allowed'));
});

test('round lifecycle: record with photos, independent inspection, corrective actions, critical failure holds rooms, independent reinspection closes and releases, reopen and re-inspect', async () => {
  const x = await sanitationWorld();
  const { w, h } = x;
  await x.checklist('a', 'ROOMS', 'Corridors swept; photo\nNo pest activity; critical\nLinen store tidy');
  // One registered room in an accommodation room type, linked to the block area.
  const rt = await w.rooms('a', 1);
  const room = (await w.ok(h.request('/v1/accommodation/rooms', w.officer.a, { roomType: rt.paid.id, label: '201' }))).room;
  const block = await x.area('a', { code: 'BLOCK-A', name: 'Guest house block', category: 'accommodation', checklistCode: 'ROOMS', rooms: [room.id] });
  // Rooms may be linked only to accommodation areas (SN-1).
  assert.equal((await h.request('/v1/sanitation/areas', x.officer.a, { requestKey: w.next('area'), code: 'BAD', name: 'Toilets', category: 'toilets', location: 'North', checklistCode: 'ROOMS', rooms: [room.id] })).json().error, 'rooms_not_allowed_for_category');
  const round = await x.once(block.id, { assignee: await x.pick('demo-cleaner') });
  assert.equal(round.status, 'scheduled'); assert.equal(round.assignee.personId, 'demo-cleaner');
  // Before its start the cleaner cannot record; another cleaner never can; the photo item needs a photo.
  assert.deepEqual([(await x.submit(round)).status, (await x.submit(round)).json().error], [409, 'round_not_started']);
  x.minutes(35);
  assert.deepEqual([(await x.submit(round, x.second.a)).status, (await x.submit(round, x.second.a)).json().error], [403, 'not_round_assignee']);
  assert.equal((await x.submit(round)).json().error, 'photo_required');
  assert.equal((await x.submit(round, x.cleaner.a, { i3: '' })).status, 409, 'undone items need a reason (empty reason counts as done=missing)');
  assert.equal((await x.photo({ purpose: 'completion', round: round.id, item: 'i1' }, x.second.a)).status, 403);
  await w.ok(x.photo({ purpose: 'completion', round: round.id, item: 'i1' }, x.cleaner.a));
  const submitted = (await w.ok(x.submit(round, x.cleaner.a, { i3: 'Linen store locked, key with warden' }), 200)).round;
  assert.deepEqual([submitted.status, submitted.submission.late, submitted.submission.items.map((i: { done: boolean }) => i.done)], ['submitted', false, [true, true, false]]);
  // Inspection: the cleaner (even with a supervisor's power) is not independent; failures need an owner, and a note or photo.
  const choices = await x.choices();
  const ownerCleaner = choices.owners.find(o => o.personId === 'demo-cleaner')!;
  assert.equal((await x.inspect(round, { i2: { itemNote: 'Cockroaches in bathroom' } })).json().error, 'owner_required');
  assert.equal((await x.inspect(round, { i2: { owner: ownerCleaner.personId + '|' + ownerCleaner.assignmentId } })).json().error, 'evidence_or_note_required');
  const inspected = await w.ok(x.inspect(round, { i2: { owner: ownerCleaner.personId + '|' + ownerCleaner.assignmentId, itemNote: 'Cockroaches seen in the bathroom' },
    i3: { severity: 'minor', owner: ownerCleaner.personId + '|' + ownerCleaner.assignmentId, itemNote: 'Linen store not cleaned' } }), 200);
  assert.equal(inspected.round.status, 'action_required');
  const [critical, minor] = inspected.actions as { id: string; severity: string; dueAt: string; owner: { personId: string }; itemRef: string }[];
  assert.deepEqual([critical.severity, minor.severity], ['critical', 'minor']);
  assert.equal(Date.parse(critical.dueAt) - h.clock().getTime(), 4 * 3_600_000, 'critical: 4 hours (SN-6)');
  assert.equal(Date.parse(minor.dueAt) - h.clock().getTime(), 72 * 3_600_000, 'minor: 72 hours (SN-6)');
  // The critical failure holds the linked room: tonight is refused (rooms_not_ready) and the room cannot be released or checked into.
  assert.equal((await h.hospitalityStore.get('rooms', room.id))!.sanitationHold!.roundId, round.id);
  const booking = await w.book('a', rt.paid.id, { guests: 1 });
  assert.deepEqual([booking.status, booking.json().error], [409, 'rooms_not_ready']);
  assert.equal((await w.book('a', rt.paid.id, { guests: 1, checkIn: w.day(1), checkOut: w.day(2) })).status, 201, 'future nights are unaffected');
  // The owner completes with a photo (a cleaning action needs one); the round waits until every action is done.
  assert.equal((await x.complete(critical.id)).json().error, 'photo_required');
  assert.equal((await x.complete(critical.id, x.second.a)).status, 403);
  await w.ok(x.photo({ purpose: 'corrective', action: critical.id }, x.cleaner.a, 4));
  const done1 = await w.ok(x.complete(critical.id), 200);
  assert.equal(done1.roundStatus, 'action_required');
  await w.ok(x.photo({ purpose: 'corrective', action: minor.id }, x.cleaner.a, 5));
  assert.equal((await w.ok(x.complete(minor.id), 200)).roundStatus, 'reinspection_due');
  // Reinspection: the cleaner who owned and completed the actions cannot reinspect even as a supervisor; the critical item needs a photo.
  const selfSup = await h.signIn('demo', 'sanitation-supervisor@temple-a');
  assert.equal((await x.reinspect(round, { i2: 'pass', i3: 'pass' }, x.cleaner.a)).status, 403);
  assert.equal((await x.reinspect(round, { i2: 'pass', i3: 'pass' })).json().error, 'photo_required');
  // Sent back: one item not corrected → that action reopens with a new deadline; the round goes back to action_required.
  await w.ok(x.photo({ purpose: 'reinspection', round: round.id, item: 'i2' }, x.supervisor.a, 6));
  const partial = await w.ok(x.reinspect(round, { i2: 'pass', i3: 'fail' }), 200);
  assert.equal(partial.round.status, 'action_required');
  const after = await h.hospitalityStore.find('sanitationActions', { roundId: round.id });
  assert.deepEqual(after.map(a => a.itemRef + ':' + a.status).sort(), ['i2:verified', 'i3:open']);
  assert.equal(after.find(a => a.itemRef === 'i3')!.reworks.length, 1);
  assert.ok((await h.hospitalityStore.get('rooms', room.id))!.sanitationHold, 'the hold stays until the round closes');
  await w.ok(x.photo({ purpose: 'corrective', action: minor.id }, x.cleaner.a, 7));
  await w.ok(x.complete(minor.id, x.cleaner.a, 'Linen store swept and shelves wiped'), 200);
  const closed = await w.ok(x.reinspect(round, { i3: 'pass' }, selfSup), 200);
  assert.deepEqual([closed.round.status, closed.round.closed.via, closed.round.closed.by], ['closed', 'reinspection', 'demo-operator']);
  assert.equal((await h.hospitalityStore.get('rooms', room.id))!.sanitationHold, undefined, 'closure releases the room');
  assert.equal((await w.book('a', rt.paid.id, { guests: 1 })).status, 201, 'tonight is sellable again');
  // Reopen (devotee complaint): a fresh independent inspection is due; it passes and closes again.
  assert.equal((await h.request('/v1/sanitation/rounds/reopen', x.cleaner.a, { round: round.id, requestKey: w.next('reo'), category: 'devotee-complaint', reason: 'Guest reported a smell' })).status, 403);
  const reopened = (await w.ok(h.request('/v1/sanitation/rounds/reopen', x.supervisor.a, { round: round.id, requestKey: w.next('reo'), category: 'devotee-complaint', reason: 'Guest reported a smell in 201' }), 200)).round;
  assert.equal(reopened.status, 'reopened');
  assert.equal((await x.inspect(reopened, {}, x.cleaner.a)).status, 403);
  const again = await w.ok(x.inspect(reopened, {}, x.accSupervisor), 200);
  assert.equal(again.round.status, 'closed');
  assert.deepEqual(again.round.inspections.map((i: { kind: string; outcome: string }) => i.kind + ':' + i.outcome), ['inspection:fail', 'reinspection:fail', 'reinspection:pass', 'inspection:pass']);
  // The evidence chain holds every step, allowed and refused, without photos or free text.
  const ev = await x.events();
  for (const action of ['sanitation.round.schedule', 'sanitation.evidence.attach', 'sanitation.round.submit', 'sanitation.round.inspect', 'sanitation.action.open', 'sanitation.action.complete', 'sanitation.round.reinspect', 'sanitation.round.reopen']) {
    assert.ok(ev.some(e => e.action === action && e.outcome === 'allowed'), action);
  }
  for (const reason of ['round_not_started', 'not_round_assignee', 'photo_required', 'owner_required']) assert.ok(ev.some(e => e.outcome === 'denied' && e.reason === reason), reason);
  assert.ok(!JSON.stringify(ev).includes('Cockroaches'), 'inspection findings stay out of the chain');
  // Notifications: the cleaner was told of the assignment and the actions; supervisors of the inspection and reinspection due.
  const inbox = (await w.ok(h.request('/v1/sanitation/notifications', x.cleaner.a), 200)).notifications as { kind: string }[];
  assert.deepEqual([...new Set(inbox.map(n => n.kind))].sort(), ['action_assigned', 'round_assigned']);
  const supInbox = (await w.ok(h.request('/v1/sanitation/notifications', x.supervisor.a), 200)).notifications as { kind: string }[];
  assert.ok(['inspection_due', 'reinspection_due'].every(k => supInbox.some(n => n.kind === k)));
});

test('repairs go to a maintenance work order: the action is done only after the order is signed off, and the round then closes on reinspection', async () => {
  const x = await sanitationWorld();
  const { w, h } = x;
  await x.checklist();
  const asset = (await w.ok(h.request('/v1/assets/register', x.clerk, { requestKey: w.next('ast'), name: 'Water cooler', category: 'plumbing', location: 'North gate', condition: 'fair', serialNumber: 'SYN-WC-' + w.next('s').slice(-6) }))).asset;
  const { round } = await x.recorded({ assets: [asset.id] });
  const owner = await x.pick('demo-maintenance-supervisor', x.supervisor.a, 'owners');
  // A repair needs an asset of this area.
  assert.equal((await x.inspect(round, { i3: { severity: 'major', owner, kind: 'repair', itemNote: 'Tap leaking' } })).json().error, 'asset_required');
  const inspected = await w.ok(x.inspect(round, { i3: { severity: 'major', owner, kind: 'repair', asset: asset.id, itemNote: 'Cooler tap leaking' } }), 200);
  const action = inspected.actions[0];
  assert.equal(action.kind, 'repair'); assert.match(action.workOrderNumber, /ASSETS-WO|WO/);
  const order = (await h.hospitalityStore.get('workOrders', action.workOrderId))!;
  assert.deepEqual([order.assetId, order.source?.module, order.source?.actionNumber, order.fault.severity], [asset.id, 'sanitation', action.number, 'high']);
  assert.equal((await h.hospitalityStore.get('assets', asset.id))!.status, 'under_maintenance');
  // Before sign-off the owner cannot mark it done.
  assert.deepEqual([(await x.complete(action.id, x.maintenance)).status, (await x.complete(action.id, x.maintenance)).json().error], [409, 'work_order_open']);
  // The module 8 workflow, unchanged: assign, repair with a photo, independent sign-off.
  await w.ok(h.request('/v1/assets/work-orders/assign', x.maintenance, { workOrder: order.id, assignee: 'demo-operator|maintenance-worker@temple-a' }), 200);
  await w.ok(h.raw('/v1/assets/evidence?purpose=repair&workOrder=' + order.id, x.worker, (await import('../dev/sanitation-demo.ts')).syntheticPhoto(9)));
  await w.ok(h.request('/v1/assets/work-orders/repair', x.worker, { workOrder: order.id, summary: 'Replaced the tap washer', conditionAfter: 'good' }), 200);
  await w.ok(h.request('/v1/assets/work-orders/sign-off', x.certifier, { workOrder: order.id, decision: 'approve', note: 'No leak after 10 minutes' }), 200);
  const done = await w.ok(x.complete(action.id, x.maintenance, 'Work order signed off, tap replaced'), 200);
  assert.equal(done.roundStatus, 'reinspection_due');
  assert.equal((await w.ok(x.reinspect(round, { i3: 'pass' }), 200)).round.status, 'closed');
  // The work order links back to the round; a second failure while the order is open reuses it.
  const ev = (await h.events()).filter(e => e.record === order.id);
  assert.ok(ev.some(e => e.action === 'assets.fault.report' && (e.detail as Record<string, unknown>).source === 'sanitation'));
});

test('recurring rounds: daily and weekly series within limits, one live round per area and time, cancellation, assignment and late records', async () => {
  const x = await sanitationWorld();
  const { w, h } = x;
  await x.checklist();
  const a = await x.area();
  const cleanerA = await x.pick('demo-cleaner');
  const daily = await w.ok(x.schedule(a.id, { repeat: 'daily', date: w.day(1), until: w.day(7), times: '06:00, 14:00', dueMinutes: '45', assignee: cleanerA }));
  assert.equal(daily.rounds.length, 14); assert.equal(daily.series.repeat, 'daily');
  assert.deepEqual(daily.rounds.slice(0, 2).map((r: { day: string; start: string }) => r.day + ' ' + r.start), [w.day(1) + ' 06:00', w.day(1) + ' 14:00']);
  // Weekly on Mon and Thu for three weeks (2027-01-11 is a Monday).
  const weekly = await w.ok(x.schedule(a.id, { repeat: 'weekly', date: w.day(1), until: w.day(21), weekdays: ['1', '4'], times: '09:00' }));
  assert.deepEqual(weekly.rounds.map((r: { day: string }) => new Date(r.day + 'T12:00:00Z').getUTCDay()), [1, 4, 1, 4, 1, 4]);
  // The same area and start is refused (one live round), past times and too-large requests are refused.
  assert.deepEqual([(await x.schedule(a.id, { date: w.day(1), times: '06:00' })).status, (await x.schedule(a.id, { date: w.day(1), times: '06:00' })).json().error], [409, 'round_exists']);
  assert.equal((await x.schedule(a.id, { date: w.day(-1) })).json().error, 'outside_scheduling_window');
  assert.equal((await x.schedule(a.id, { times: '10:10' })).json().error, 'invalid_times');
  assert.equal((await x.schedule(a.id, { dueMinutes: '5' })).json().error, 'invalid_due_minutes');
  assert.equal((await x.schedule(a.id, { repeat: 'daily', date: w.day(1), until: w.day(59), times: '06:00,07:00' })).json().error, 'too_many_rounds');
  assert.equal((await x.schedule(a.id, { repeat: 'weekly', date: w.day(1), until: w.day(14) })).json().error, 'weekdays_required');
  // Cancel one (category and reason); the slot is free again.
  const first = daily.rounds[0];
  await w.ok(h.request('/v1/sanitation/rounds/cancel', x.supervisor.a, { round: first.id, category: 'festival-change', reason: 'Crowd plan changed for the festival' }), 200);
  await w.ok(x.schedule(a.id, { date: w.day(1), times: '06:00' }));
  // Reassign the second round to the second cleaner: the first cleaner loses access; the new one is notified.
  const r2 = daily.rounds[1];
  await w.ok(h.request('/v1/sanitation/rounds/assign', x.supervisor.a, { round: r2.id, assignee: await x.pick('demo-second-cleaner') }), 200);
  assert.deepEqual([(await h.request('/v1/sanitation/round?id=' + r2.id, x.cleaner.a)).status, (await h.request('/v1/sanitation/round?id=' + r2.id, x.cleaner.a)).json().error], [403, 'round_not_assigned']);
  assert.equal((await h.request('/v1/sanitation/round?id=' + r2.id, x.second.a)).status, 200);
  // Only cleaning staff (Phase 10: the cleaning-attendant and sanitation-supervisor roles; a maintenance supervisor is not eligible) can be assigned; a cleaner cannot schedule or assign.
  assert.equal((await h.request('/v1/sanitation/rounds/assign', x.supervisor.a, { round: r2.id, assignee: 'demo-maintenance-supervisor' })).json().error, 'cleaner_not_eligible');
  assert.equal((await x.schedule(a.id, { times: '11:00' }, x.cleaner.a)).status, 403);
  // Late record: a round today at 10:30 due in 15 minutes, with a 30-minute grace (SN-4): recorded at 11:20 it is accepted and marked late.
  const today = await x.once(a.id, { dueMinutes: '15', assignee: await x.pick('demo-second-cleaner') });
  x.minutes(80);
  const late = await x.record(today, x.second.a);
  assert.equal(late.submission.late, true);
});
